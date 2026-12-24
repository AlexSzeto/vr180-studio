/**
 * Jobs — long-running server operations with an id, published progress, and a
 * complete / fail / cancel outcome.
 *
 * Every change is published on the `progress:<jobId>` event channel under the
 * event names `public/js/app-ui/sse-manager.mjs` listens for. Jobs live in
 * memory only: a server restart forgets them.
 *
 * @module features/jobs/service
 */
import { log } from '../../core/logger.mjs'
import { eventChannels } from '../../core/event-channels.mjs'

const CHANNEL_PREFIX = 'progress:'
/** Finished jobs kept so a late subscriber still receives the outcome. */
const FINISHED_KEPT = 50
/** Below this percentage a time-left estimate is too noisy to show. */
const MIN_ESTIMATE_PERCENT = 5

/** Thrown by a worker that stopped because its job was cancelled. */
export class JobCancelledError extends Error {
  constructor() {
    super('Job cancelled')
    this.name = 'JobCancelledError'
  }
}

/** Reject work with a client-facing status, e.g. 409 while a job is running. */
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message)
    this.status = status
    this.details = details
  }
}

/**
 * @param {object} deps
 * @param {(channel: string, event: string, data: *) => void} deps.publish
 * @param {() => number} [deps.now]
 */
export function createJobService({ publish, now = Date.now }) {
  const jobs = new Map()

  function emit(job, event, data) {
    job.lastEvent = { event, data }
    publish(`${CHANNEL_PREFIX}${job.id}`, event, data)
  }

  function requireJob(jobId) {
    const job = jobs.get(jobId)
    if (!job) throw new Error(`Unknown job ${jobId}`)
    return job
  }

  /** Move a job to a terminal state once; later outcomes are ignored. */
  function finish(jobId, status, event, data) {
    const job = requireJob(jobId)
    if (job.status !== 'running') return
    job.status = status
    job.result = data.result ?? null
    job.error = data.error?.message ?? null
    emit(job, event, { taskId: jobId, status, ...data })
    const finished = [...jobs.values()].filter((j) => j.status !== 'running')
    for (const old of finished.slice(0, -FINISHED_KEPT)) jobs.delete(old.id)
  }

  /**
   * @param {{ type: string, title: string, context?: Object }} options -
   *   `context` travels with the job so a page can recognise its own work
   */
  function create({ type, title, context = {} }) {
    const controller = new AbortController()
    const job = {
      id: crypto.randomUUID(),
      type,
      title,
      context,
      status: 'running',
      startedAt: now(),
      controller,
      signal: controller.signal,
      progress: null,
      lastEvent: null,
      result: null,
      error: null,
    }
    jobs.set(job.id, job)
    progress(job.id, { step: title })
    return job
  }

  /**
   * @param {string} jobId
   * @param {{ step: string, current?: number, total?: number, bytesDone?: number, bytesTotal?: number, percentage?: number }} update -
   *   the percentage comes from `percentage`, else bytes, else current/total
   */
  function progress(jobId, update) {
    const job = requireJob(jobId)
    if (job.status !== 'running') return
    const { step, current = 0, total = 0, bytesDone, bytesTotal } = update
    let percentage = update.percentage
    if (percentage === undefined && bytesTotal)
      percentage = (bytesDone / bytesTotal) * 100
    if (percentage === undefined && total) percentage = (current / total) * 100
    percentage = Math.min(100, Math.max(0, percentage ?? 0))
    job.progress = {
      currentStep: step,
      currentValue: current,
      maxValue: total,
      percentage,
      ...(bytesTotal ? { bytesDone, bytesTotal } : {}),
    }
    const data = { taskId: jobId, progress: job.progress }
    if (percentage >= MIN_ESTIMATE_PERCENT) {
      const elapsed = (now() - job.startedAt) / 1000
      data.remainingSeconds = (elapsed * (100 - percentage)) / percentage
    }
    emit(job, 'progress', data)
  }

  function complete(jobId, result = {}) {
    finish(jobId, 'complete', 'complete', {
      result,
      progress: { ...requireJob(jobId).progress, percentage: 100 },
    })
  }

  function fail(jobId, error) {
    finish(jobId, 'error', 'error-event', {
      error: { message: error?.message ?? String(error) },
    })
  }

  /** Request cancellation. The outcome is published by `markCancelled`, once the worker has cleaned up. */
  function cancel(jobId) {
    const job = jobs.get(jobId)
    if (!job || job.status !== 'running') return false
    job.controller.abort()
    return true
  }

  function markCancelled(jobId) {
    finish(jobId, 'cancelled', 'cancelled', {})
  }

  function isCancelled(jobId) {
    return jobs.get(jobId)?.signal.aborted ?? false
  }

  /**
   * Run `worker(job)` in the background and publish its outcome: the resolved
   * value completes the job, a rejection fails it, and any rejection after a
   * cancel request counts as cancelled.
   *
   * @returns {Promise<void>} settles when the job has finished; never rejects
   */
  async function run(job, worker) {
    try {
      const result = await worker(job)
      complete(job.id, result)
    } catch (error) {
      if (job.signal.aborted) markCancelled(job.id)
      else {
        log('jobs', 'error', `${job.type} job ${job.id} failed: ${error}`)
        fail(job.id, error)
      }
    }
  }

  function describe(job) {
    return {
      taskId: job.id,
      entityType: job.type,
      title: job.title,
      context: job.context,
      status: job.status,
      progress: job.progress,
      result: job.result,
      error: job.error,
    }
  }

  function listActive() {
    return [...jobs.values()]
      .filter((job) => job.status === 'running')
      .map(describe)
  }

  /** Whether a job of this type is running. */
  function hasActive(type) {
    return listActive().some((job) => job.entityType === type)
  }

  function get(jobId) {
    const job = jobs.get(jobId)
    return job ? describe(job) : null
  }

  /** The replay for a client that subscribes after events were published. */
  function snapshot(channelName) {
    const last = jobs.get(channelName.slice(CHANNEL_PREFIX.length))?.lastEvent
    return last ? [last] : []
  }

  return {
    create,
    progress,
    complete,
    fail,
    cancel,
    markCancelled,
    isCancelled,
    run,
    listActive,
    hasActive,
    get,
    snapshot,
  }
}

/** The server's shared job service, publishing into `/api/events`. */
export const jobService = createJobService({ publish: eventChannels.publish })
eventChannels.registerChannelPrefix(CHANNEL_PREFIX, {
  snapshot: jobService.snapshot,
})
