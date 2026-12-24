import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../core/logger.mjs', () => ({ log: vi.fn() }))
const { createJobService } = await import('./service.mjs')

let events
let clock
let jobs
beforeEach(() => {
  events = []
  clock = 0
  jobs = createJobService({
    publish: (channel, event, data) => events.push({ channel, event, data }),
    now: () => clock,
  })
})
const names = () => events.map((e) => e.event)

describe('createJobService', () => {
  test('a worker that resolves publishes progress then complete with its result', async () => {
    const job = jobs.create({ type: 'import', title: 'Import' })
    await jobs.run(job, async () => {
      jobs.progress(job.id, { step: 'copying a', current: 1, total: 4 })
      return { projectId: 'p1' }
    })
    expect(names()).toEqual(['progress', 'progress', 'complete'])
    expect(events[1].channel).toBe(`progress:${job.id}`)
    expect(events[1].data.progress).toMatchObject({
      currentStep: 'copying a',
      percentage: 25,
    })
    expect(events[2].data.result).toEqual({ projectId: 'p1' })
    expect(jobs.listActive()).toEqual([])
  })

  test('a worker that throws publishes the error message', async () => {
    const job = jobs.create({ type: 'import', title: 'Import' })
    await jobs.run(job, async () => {
      throw new Error('disk full')
    })
    expect(names()).toEqual(['progress', 'error-event'])
    expect(events[1].data.error.message).toBe('disk full')
    expect(jobs.listActive()).toEqual([])
  })

  test('cancelling publishes only after the worker has stopped', async () => {
    const job = jobs.create({ type: 'import', title: 'Import' })
    const running = jobs.run(
      job,
      () =>
        new Promise((_, reject) =>
          job.signal.addEventListener('abort', () =>
            reject(new Error('stopped')),
          ),
        ),
    )
    expect(jobs.cancel(job.id)).toBe(true)
    expect(jobs.isCancelled(job.id)).toBe(true)
    expect(names()).toEqual(['progress'])
    await running
    expect(names()).toEqual(['progress', 'cancelled'])
    expect(jobs.cancel(job.id)).toBe(false)
  })

  test('bytes drive the percentage, and time left follows from it', () => {
    const job = jobs.create({ type: 'import', title: 'Import' })
    clock = 10000
    jobs.progress(job.id, {
      step: 'x',
      current: 0,
      total: 2,
      bytesDone: 25,
      bytesTotal: 100,
    })
    expect(events[1].data.progress.percentage).toBe(25)
    expect(events[1].data.remainingSeconds).toBe(30)
  })

  test('a late subscriber is sent the last event', () => {
    const job = jobs.create({ type: 'import', title: 'Import' })
    jobs.complete(job.id, { n: 1 })
    const [replay] = jobs.snapshot(`progress:${job.id}`)
    expect(replay.event).toBe('complete')
    expect(replay.data.result).toEqual({ n: 1 })
    expect(jobs.snapshot('progress:unknown')).toEqual([])
  })
})
