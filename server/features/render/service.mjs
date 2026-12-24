/**
 * Renders a project's saved edit and serves the finished videos.
 *
 * @module features/render/service
 */
import fs from 'fs'
import path from 'path'
import { HttpError } from '../../core/request-validation.mjs'
import { runRender } from './render-job.mjs'

/**
 * @param {object} deps
 * @param {Object} deps.projects - the projects service
 * @param {Object} deps.jobs
 * @param {{ probe: Function }} deps.media
 * @param {Function} deps.runFfmpeg
 * @param {(name: string) => Promise<boolean>} deps.hasEncoder
 * @param {() => { crossfadeSec: number, fadeOutSec: number, vignetteMask: string }} deps.getSettings
 */
export function createRenderService({
  projects,
  jobs,
  media,
  runFfmpeg,
  hasEncoder,
  getSettings,
}) {
  function requireIdle() {
    if (jobs.hasActive('render'))
      throw new HttpError(409, 'Another render is still running')
  }

  /**
   * Check the saved edit and start rendering it.
   * @returns {Promise<string>} the job id
   */
  async function start(projectId) {
    requireIdle()
    const project = await projects.get(projectId)
    const pool = new Map(project.clips.map((clip) => [clip.id, clip]))
    const kept = project.edit.clips.filter((item) => item.keep)
    if (!kept.length) throw new HttpError(400, 'Keep at least one clip')
    const unusable = kept
      .map(({ clipId }) => pool.get(clipId))
      .filter((clip) => clip.missing || !clip.probe?.durationSec)
    if (unusable.length)
      throw new HttpError(
        400,
        'Some kept clips are missing or unreadable',
        unusable.map((clip) => clip.file),
      )
    const settings = getSettings()
    if (settings.vignetteMask && !fs.existsSync(settings.vignetteMask))
      throw new HttpError(
        400,
        `The vignette mask in the settings does not exist: ${settings.vignetteMask}`,
      )
    // Checked again: another request may have started while this one probed.
    requireIdle()

    const job = jobs.create({
      type: 'render',
      title: `Rendering ${project.name}`,
      context: { projectId },
    })
    jobs.run(job, async () => {
      const output = await runRender({
        job,
        onProgress: (update) => jobs.progress(job.id, update),
        folder: project.folder,
        project,
        clips: kept.map((item) => {
          const { file, probe } = pool.get(item.clipId)
          return { ...item, probe, path: path.join(project.folder, file) }
        }),
        settings,
        runFfmpeg,
        hasEncoder,
        media,
      })
      await projects.update(projectId, (saved) => {
        saved.outputs.push(output)
      })
      return { projectId, output }
    })
    return job.id
  }

  /** Absolute path of a finished video. */
  async function outputFile(projectId, outputId) {
    const { folder, project } = await projects.read(projectId)
    const output = project.outputs.find((o) => o.id === outputId)
    const file = output && path.join(folder, output.file)
    if (!file || !fs.existsSync(file))
      throw new HttpError(404, 'Finished video not found')
    return file
  }

  return { start, outputFile }
}
