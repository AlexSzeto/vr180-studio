/**
 * Clip previews: small H.264 copies a browser can play and scrub, made from
 * the 8K originals. They can be deleted at any time and are made again.
 *
 * @module features/projects/previews
 */
import fs from 'fs'
import fsp from 'fs/promises'
import path from 'path'
import { HttpError } from '../../core/request-validation.mjs'

const PREVIEW_DIR = '.previews'
const PREVIEW_WIDTH = 1920
/** Frames between keyframes: small, so scrubbing lands quickly. */
const KEYFRAME_INTERVAL = 15

const previewPath = (folder, clipId) =>
  path.join(folder, PREVIEW_DIR, `${clipId}.mp4`)

/** A preview is current while it is at least as new as its clip. */
function isCurrent(folder, clip) {
  const [preview, source] = [
    previewPath(folder, clip.id),
    path.join(folder, clip.file),
  ].map((file) => fs.statSync(file, { throwIfNoEntry: false }))
  return Boolean(preview && source && preview.mtimeMs >= source.mtimeMs)
}

/**
 * @param {object} deps
 * @param {Object} deps.projects - the projects service
 * @param {Object} deps.jobs
 * @param {{ probe: Function }} deps.media
 * @param {Function} deps.runFfmpeg
 * @param {(name: string) => Promise<boolean>} deps.hasEncoder
 */
export function createPreviewsService({
  projects,
  jobs,
  media,
  runFfmpeg,
  hasEncoder,
}) {
  const activeJob = (projectId) =>
    jobs
      .listActive()
      .find(
        (job) =>
          job.entityType === 'preview' && job.context.projectId === projectId,
      )

  async function encode(folder, clips, job) {
    await fsp.mkdir(path.join(folder, PREVIEW_DIR), { recursive: true })
    const encoder = (await hasEncoder('h264_nvenc'))
      ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '26']
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24']
    const frames = await Promise.all(
      clips.map(async (clip) => {
        const probe = await media.probe(path.join(folder, clip.file))
        return Math.round(probe.durationSec * probe.fps)
      }),
    )
    const total = frames.reduce((sum, n) => sum + n, 0)
    let before = 0
    for (const [index, clip] of clips.entries()) {
      const target = previewPath(folder, clip.id)
      const partial = `${target}.part`
      const report = (frame) =>
        jobs.progress(job.id, {
          step: `preparing preview ${index + 1} of ${clips.length}`,
          current: index,
          total: clips.length,
          percentage: ((before + frame) / total) * 100,
        })
      report(0)
      try {
        await runFfmpeg({
          args: [
            '-y',
            ...['-hwaccel', 'auto', '-i', path.join(folder, clip.file)],
            ...['-map', '0:v:0', '-map', '0:a:0?'],
            ...['-vf', `scale=${PREVIEW_WIDTH}:-2,format=yuv420p`],
            ...encoder,
            ...['-g', String(KEYFRAME_INTERVAL)],
            ...['-c:a', 'aac', '-ac', '2', '-b:a', '128k'],
            ...['-movflags', '+faststart', '-f', 'mp4', partial],
          ],
          signal: job.signal,
          onFrame: report,
        })
        await fsp.rename(partial, target)
      } catch (error) {
        await fsp.rm(partial, { force: true, maxRetries: 5 })
        throw error
      }
      before += frames[index]
    }
    return { projectId: job.context.projectId }
  }

  /**
   * Start making whatever previews are missing.
   * @returns {Promise<string|null>} the job id, or null when all are ready
   */
  async function ensure(projectId) {
    const { folder, project } = await projects.read(projectId)
    const running = activeJob(projectId)
    if (running) return running.taskId
    const wanted = project.clips.filter(
      (clip) =>
        fs.existsSync(path.join(folder, clip.file)) && !isCurrent(folder, clip),
    )
    if (!wanted.length) return null
    const job = jobs.create({
      type: 'preview',
      title: 'Preparing previews',
      context: { projectId },
    })
    jobs.run(job, () => encode(folder, wanted, job))
    return job.id
  }

  /** The preview file of one clip; 404 until it has been made. */
  async function file(projectId, clipId) {
    const { folder, project } = await projects.read(projectId)
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip || !isCurrent(folder, clip))
      throw new HttpError(404, 'Preview not ready')
    return previewPath(folder, clipId)
  }

  return { ensure, file }
}
