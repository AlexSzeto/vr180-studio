/**
 * File-system listing behind the clip picker. Read-only.
 *
 * @module features/fs/service
 */
import fs from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'
import { isQoocamRaw, mediaProbe } from '../media/probe.mjs'

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov'])
/** ffprobe processes started at once while listing one folder. */
const PROBE_CONCURRENCY = 6

const byName = (a, b) =>
  a.name.localeCompare(b.name, undefined, { numeric: true })

/** Node cannot read the Windows hidden attribute, so go by the usual names. */
const isHidden = (name) =>
  /^[.$]/.test(name) || name === 'System Volume Information'

/** Map with at most `limit` calls in flight, keeping order. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: limit }, worker))
  return results
}

/**
 * @param {object} [deps]
 * @param {(file: string) => Promise<Object>} [deps.tryProbe]
 * @param {string} [deps.platform]
 * @param {(p: string) => boolean} [deps.exists]
 */
export function createFsService({
  tryProbe = mediaProbe.tryProbe,
  platform = process.platform,
  exists = existsSync,
} = {}) {
  function listRoots() {
    if (platform !== 'win32')
      return { path: null, parent: null, folders: [{ name: '/', path: '/' }] }
    const folders = []
    for (let c = 'C'.charCodeAt(0); c <= 'Z'.charCodeAt(0); c++) {
      const drive = `${String.fromCharCode(c)}:\\`
      if (exists(drive)) folders.push({ name: drive, path: drive })
    }
    return { path: null, parent: null, folders }
  }

  /**
   * @param {string} [dir] - absolute folder; omitted lists the drives
   * @returns {Promise<{ path: string|null, parent: string|null, folders: Object[], files: Object[] }>}
   */
  async function list(dir) {
    if (!dir) return { ...listRoots(), files: [] }
    if (!path.isAbsolute(dir)) throw new Error('Path must be absolute')
    const folder = path.resolve(dir)
    const entries = (await fs.readdir(folder, { withFileTypes: true })).filter(
      (entry) => !isHidden(entry.name),
    )
    const folders = entries
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => ({ name, path: path.join(folder, name) }))
      .sort(byName)
    const videos = entries
      .filter(
        (entry) =>
          entry.isFile() &&
          VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase()),
      )
      .sort(byName)
    const files = await mapLimit(videos, PROBE_CONCURRENCY, async (entry) => {
      const file = path.join(folder, entry.name)
      const size = await fs.stat(file).then(
        (s) => s.size,
        () => 0,
      )
      const probe = await tryProbe(file)
      return {
        name: entry.name,
        path: file,
        size,
        probe,
        conversion: isQoocamRaw(entry.name, probe) ? 'qoocam' : null,
      }
    })
    const parent = path.dirname(folder)
    return {
      path: folder,
      parent: parent === folder ? null : parent,
      folders,
      files,
    }
  }

  return { list }
}
