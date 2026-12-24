/**
 * Projects: a dated folder of VR180 clips plus the videos made from them.
 *
 * @module features/projects/service
 */
import fs from 'fs'
import path from 'path'
import { HttpError } from '../../core/request-validation.mjs'
import { log } from '../../core/logger.mjs'
import { mapLimit } from '../fs/service.mjs'
import { isQoocamRaw } from '../media/probe.mjs'
import { applyEdit, readEdit } from './edit.mjs'
import { runImport, sanitizeFolderName, splitTypedDate } from './import-job.mjs'
import { PROJECT_FILE } from './repository.mjs'

const PROBE_CONCURRENCY = 6

/**
 * @param {object} deps
 * @param {Object} deps.repository
 * @param {Object} deps.jobs
 * @param {{ tryProbe: (file: string) => Promise<Object> }} deps.media
 * @param {{ status: Function, convert: Function }} deps.converter - for QooCam raws
 * @param {() => string} deps.getLibraryRoot
 * @param {() => number} deps.getTrimToMiddleSec - length of a clip's default trim
 */
export function createProjectsService({
  repository,
  jobs,
  media,
  converter,
  getLibraryRoot,
  getTrimToMiddleSec,
}) {
  function findEntry(id) {
    const entry = repository.find(id)
    if (!entry) throw new HttpError(404, 'Unknown project')
    return entry
  }

  async function read(id) {
    const { folder } = findEntry(id)
    if (!fs.existsSync(path.join(folder, PROJECT_FILE)))
      throw new HttpError(404, `Project folder not found: ${folder}`)
    return { folder, project: await repository.readProjectFile(folder) }
  }

  /** Read, change and write one project file. `change` may return a result. */
  async function update(id, change) {
    const { folder, project } = await read(id)
    const result = change(project)
    repository.writeProjectFile(folder, project)
    return result
  }

  async function list() {
    return Promise.all(
      repository.list().map(async (entry) => {
        const folderExists = fs.existsSync(
          path.join(entry.folder, PROJECT_FILE),
        )
        let clipCount = 0
        if (folderExists) {
          try {
            const project = await repository.readProjectFile(entry.folder)
            clipCount = project.clips.length
          } catch (error) {
            log('projects', 'warn', `${entry.folder}: ${error.message}`)
          }
        }
        return { ...entry, folderExists, clipCount }
      }),
    )
  }

  /** The project file plus what is on disk: clips are probed on demand. */
  async function get(id) {
    const { folder, project } = await read(id)
    const clips = await mapLimit(
      project.clips,
      PROBE_CONCURRENCY,
      async (clip) => {
        const file = path.join(folder, clip.file)
        const missing = !fs.existsSync(file)
        return {
          ...clip,
          missing,
          probe: missing ? null : await media.tryProbe(file),
        }
      },
    )
    const outputs = project.outputs.map((output) => ({
      ...output,
      missing: !fs.existsSync(path.join(folder, output.file)),
    }))
    return {
      ...project,
      folder,
      clips,
      outputs,
      edit: readEdit(project),
      trimToMiddleSec: getTrimToMiddleSec(),
    }
  }

  /** Save the edit; see `applyEdit` for the checks. */
  async function saveEdit(id, items) {
    const { clips } = await get(id)
    const durations = new Map(
      clips
        .filter((clip) => clip.probe?.durationSec)
        .map((clip) => [clip.id, clip.probe.durationSec]),
    )
    await update(id, (project) => applyEdit(project, items, durations))
  }

  /**
   * Check the files and start copying them into a new project.
   * @returns {Promise<string>} the job id
   */
  async function startImport({ files, name: typed }) {
    const { date: typedDate, name } = splitTypedDate(typed)
    if (typedDate && !name)
      throw new HttpError(400, 'Type a project name after the date')
    if (!sanitizeFolderName(name))
      throw new HttpError(400, 'The project name has no usable characters')
    if (jobs.hasActive('import'))
      throw new HttpError(409, 'Another import is still running')
    const sources = await mapLimit(files, PROBE_CONCURRENCY, async (file) => ({
      path: file,
      probe: path.isAbsolute(file)
        ? await media.tryProbe(file)
        : { vr180: { ok: false, reason: 'not an absolute path' } },
    }))
    const isRaw = (source) =>
      isQoocamRaw(path.basename(source.path), source.probe)
    const rejected = sources.filter(
      (source) => !source.probe.vr180.ok && !isRaw(source),
    )
    if (rejected.length)
      throw new HttpError(
        400,
        'Some files cannot be imported',
        rejected.map(
          ({ path: file, probe }) => `${file}: ${probe.vr180.reason}`,
        ),
      )
    if (sources.some(isRaw)) {
      const { available, reason } = await converter.status()
      if (!available)
        throw new HttpError(400, 'QooCam raws cannot be converted', [reason])
    }
    // Checked again: another request may have started while this one probed.
    if (jobs.hasActive('import'))
      throw new HttpError(409, 'Another import is still running')

    const job = jobs.create({ type: 'import', title: `Importing ${name}` })
    jobs.run(job, () =>
      runImport({
        job,
        onProgress: (update) => jobs.progress(job.id, update),
        libraryRoot: getLibraryRoot(),
        name,
        typedDate,
        sources: sources.map((source) => ({
          path: source.path,
          creationTime: source.probe.creationTime ?? null,
          convert: isRaw(source),
        })),
        convert: converter.convert,
        repository,
      }),
    )
    return job.id
  }

  return { list, get, read, update, saveEdit, startImport }
}
