/**
 * The import job: copy clips into a new project folder, converting camera raws
 * on the way, and register it.
 *
 * @module features/projects/import-job
 */
import fs from 'fs'
import fsp from 'fs/promises'
import path from 'path'
import { Transform } from 'stream'
import { pipeline } from 'stream/promises'

const PROGRESS_INTERVAL_MS = 250
/** Where a clip is converted before it takes its place in the project folder. */
const CONVERT_DIR = 'converting'

/** Camera names carrying the local capture time, e.g. `Q360_20250907_155518_…`. */
const NAME_TIMESTAMP =
  /(?:^|\D)(20\d\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[_-]?([01]\d|2[0-3])([0-5]\d)([0-5]\d)(?:\D|$)/

/**
 * When a clip was recorded, in local time. The file name comes first because
 * cameras often write local time into `creation_time` while labelling it UTC,
 * which would move an evening clip to another day.
 */
export function captureDate(name, creationTime, mtimeMs) {
  const match = name.match(NAME_TIMESTAMP)
  if (match) {
    const [, y, mo, d, h, mi, s] = match.map(Number)
    return new Date(y, mo - 1, d, h, mi, s)
  }
  const recorded = creationTime ? new Date(creationTime) : null
  return recorded && !Number.isNaN(recorded.getTime())
    ? recorded
    : new Date(mtimeMs)
}

export function formatDate(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * Split a date typed in front of the project name, `2026-05-16 Garden`. It wins
 * over the clips' own dates, which are wrong when the camera's clock was not set.
 *
 * @returns {{ date: string|null, name: string }}
 */
export function splitTypedDate(typed) {
  const text = typed.trim()
  const [, date, name = ''] =
    text.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(.*))?$/) ?? []
  const parsed = date ? new Date(`${date}T00:00:00Z`) : null
  // An impossible date such as 2026-02-31 fails to parse or rolls over.
  const real =
    parsed &&
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().startsWith(date)
  return real ? { date, name } : { date: null, name: text }
}

/** Drop what Windows does not allow in a folder name. */
export function sanitizeFolderName(name) {
  return name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .trim()
    .replace(/[. ]+$/, '')
}

/** `base`, then `base (2)`, `base (3)`, … until `taken` says it is free. */
export function uniqueName(base, taken, extension = '') {
  let name = `${base}${extension}`
  for (let n = 2; taken(name); n++) name = `${base} (${n})${extension}`
  return name
}

/** Create `<root>/<name>`, numbering it when it exists. Never reuses a folder. */
async function createFolder(root, name) {
  await fsp.mkdir(root, { recursive: true })
  const folder = path.join(
    root,
    uniqueName(name, (n) => fs.existsSync(path.join(root, n))),
  )
  await fsp.mkdir(folder)
  return folder
}

/**
 * @param {object} deps
 * @param {{ id: string, signal: AbortSignal }} deps.job
 * @param {(update: Object) => void} deps.onProgress
 * @param {string} deps.libraryRoot
 * @param {string} deps.name - as typed by the user, without its date
 * @param {string|null} [deps.typedDate] - `YYYY-MM-DD`; null uses the earliest clip's
 * @param {Array<{ path: string, creationTime: string|null, convert: boolean }>} deps.sources -
 *   `convert` marks a camera raw that must be converted instead of copied
 * @param {Function} deps.convert - `convert({ input, outputDir, onProgress })`
 *   resolves with the path of the converted file
 * @param {Object} deps.repository
 * @returns {Promise<{ projectId: string }>}
 */
export async function runImport({
  job,
  onProgress,
  libraryRoot,
  name,
  typedDate = null,
  sources,
  convert,
  repository,
}) {
  const files = await Promise.all(
    sources.map(async (source) => {
      const { size, mtimeMs } = await fsp.stat(source.path)
      const base = path.basename(source.path)
      const recorded = captureDate(base, source.creationTime, mtimeMs)
      return {
        source: source.path,
        base,
        size,
        recorded,
        convert: source.convert,
      }
    }),
  )
  files.sort((a, b) => a.recorded - b.recorded)
  const date = typedDate ?? formatDate(files[0].recorded)
  const bytesTotal = files.reduce((sum, file) => sum + file.size, 0)

  const folder = await createFolder(
    libraryRoot,
    `${date} ${sanitizeFolderName(name)}`,
  )
  try {
    const { bavail, bsize } = await fsp.statfs(folder)
    if (bavail * bsize < bytesTotal)
      throw new Error(`Not enough free space in ${libraryRoot}`)

    let bytesDone = 0
    let lastReport = 0
    const used = new Set()
    const clips = []
    for (const [index, file] of files.entries()) {
      const before = bytesDone
      const report = () => {
        lastReport = Date.now()
        onProgress({
          step: `${file.convert ? 'converting' : 'copying'} ${file.base}`,
          current: index,
          total: files.length,
          bytesDone,
          bytesTotal,
        })
      }
      const claimName = (base) => {
        const { name: stem, ext } = path.parse(base)
        const target = uniqueName(stem, (n) => used.has(n.toLowerCase()), ext)
        used.add(target.toLowerCase())
        return target
      }
      job.signal.throwIfAborted()
      report()
      let target
      if (file.convert) {
        // Not cancellable halfway, see the converter; checked between clips.
        const outputDir = path.join(folder, CONVERT_DIR)
        const converted = await convert({
          input: file.source,
          outputDir,
          onProgress: (fraction) => {
            bytesDone = before + fraction * file.size
            report()
          },
        })
        target = claimName(path.basename(converted))
        await fsp.rename(converted, path.join(folder, target))
        await fsp.rm(outputDir, { recursive: true, force: true })
        bytesDone = before + file.size
      } else {
        target = claimName(file.base)
        const count = new Transform({
          transform(chunk, _encoding, done) {
            bytesDone += chunk.length
            if (Date.now() - lastReport >= PROGRESS_INTERVAL_MS) report()
            done(null, chunk)
          },
        })
        await pipeline(
          fs.createReadStream(file.source, { highWaterMark: 1 << 20 }),
          count,
          fs.createWriteStream(path.join(folder, target), { flags: 'wx' }),
          { signal: job.signal },
        )
      }
      clips.push({
        id: crypto.randomUUID(),
        file: target,
        sourcePath: file.source.replaceAll('\\', '/'),
      })
    }

    const project = {
      id: crypto.randomUUID(),
      name: name.trim(),
      date,
      createdAt: new Date().toISOString(),
      clips,
      outputs: [],
    }
    job.signal.throwIfAborted()
    repository.writeProjectFile(folder, project)
    repository.register({
      id: project.id,
      name: project.name,
      date,
      folder,
      createdAt: project.createdAt,
    })
    return { projectId: project.id }
  } catch (error) {
    // The folder was created by this job, so everything in it is ours.
    await fsp.rm(folder, { recursive: true, force: true, maxRetries: 5 })
    throw error
  }
}
