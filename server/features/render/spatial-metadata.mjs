/**
 * Marks an MP4 as VR180 side-by-side.
 *
 * Players and YouTube read two boxes inside the video's sample entry: `st3d`
 * (stereo layout) and `sv3d` (projection). Defined by Google's Spherical Video
 * V2 RFC: https://github.com/google/spatial-media
 *
 * @module features/render/spatial-metadata
 */
import fsp from 'fs/promises'

const STEREO_LEFT_RIGHT = 2
/** A quarter cropped from each side leaves the front half sphere (0.32 fixed point). */
const HALF_SPHERE_CROP = 0x40000000
/** Fixed fields of a video sample entry, before its child boxes. */
const VISUAL_ENTRY_HEADER = 8 + 78
const VIDEO_ENTRIES = ['hvc1', 'hev1', 'avc1', 'avc3', 'av01', 'vp09']

function box(type, ...payload) {
  const body = Buffer.concat(payload)
  const header = Buffer.alloc(8)
  header.writeUInt32BE(body.length + 8, 0)
  header.write(type, 4, 'latin1')
  return Buffer.concat([header, body])
}

const uint32s = (...values) => {
  const buffer = Buffer.alloc(values.length * 4)
  values.forEach((value, i) => buffer.writeUInt32BE(value, i * 4))
  return buffer
}
const VERSION_AND_FLAGS = uint32s(0)

/** The `st3d` and `sv3d` boxes for VR180 side-by-side. */
export function vr180Boxes() {
  return Buffer.concat([
    box('st3d', VERSION_AND_FLAGS, Buffer.from([STEREO_LEFT_RIGHT])),
    box(
      'sv3d',
      box('svhd', VERSION_AND_FLAGS, Buffer.from([0])),
      box(
        'proj',
        // yaw, pitch, roll
        box('prhd', VERSION_AND_FLAGS, uint32s(0, 0, 0)),
        // crop from the top, bottom, left, right
        box(
          'equi',
          VERSION_AND_FLAGS,
          uint32s(0, 0, HALF_SPHERE_CROP, HALF_SPHERE_CROP),
        ),
      ),
    ),
  ])
}

/** The child boxes in `buffer` between two offsets. */
function children(buffer, start, end) {
  const found = []
  for (let at = start; at + 8 <= end;) {
    const size = buffer.readUInt32BE(at)
    if (size < 8 || at + size > end) throw new Error('Damaged MP4 structure')
    found.push({ type: buffer.toString('latin1', at + 4, at + 8), at, size })
    at += size
  }
  return found
}

const inside = (buffer, parent, header = 8) =>
  children(buffer, parent.at + header, parent.at + parent.size)

/** The boxes from `moov` down to the video's sample entry. */
function videoEntryPath(moov) {
  const root = { type: 'moov', at: 0, size: moov.length }
  for (const trak of inside(moov, root).filter((b) => b.type === 'trak')) {
    const path = [root, trak]
    for (const type of ['mdia', 'minf', 'stbl', 'stsd']) {
      const next = inside(moov, path.at(-1)).find((b) => b.type === type)
      if (!next) break
      path.push(next)
    }
    if (path.at(-1).type !== 'stsd') continue
    // stsd: version/flags and an entry count come before its entries.
    const entry = inside(moov, path.at(-1), 16).find((b) =>
      VIDEO_ENTRIES.includes(b.type),
    )
    if (entry) return [...path, entry]
  }
  throw new Error('No video track to mark as VR180')
}

/** `moov` with the VR180 boxes in place, replacing any that were there. */
export function addVr180(moov) {
  const path = videoEntryPath(moov)
  const entry = path.at(-1)
  const kept = inside(moov, entry, VISUAL_ENTRY_HEADER)
    .filter((b) => b.type !== 'st3d' && b.type !== 'sv3d')
    .map((b) => moov.subarray(b.at, b.at + b.size))
  const result = Buffer.concat([
    moov.subarray(0, entry.at + VISUAL_ENTRY_HEADER),
    ...kept,
    vr180Boxes(),
    moov.subarray(entry.at + entry.size),
  ])
  const growth = result.length - moov.length
  for (const { at, size } of path) result.writeUInt32BE(size + growth, at)
  return result
}

/** Where the file's top-level boxes are. */
async function topLevelBoxes(handle, fileSize) {
  const found = []
  const header = Buffer.alloc(16)
  for (let at = 0; at + 8 <= fileSize;) {
    await handle.read(header, 0, 16, at)
    let size = header.readUInt32BE(0)
    if (size === 1) size = Number(header.readBigUInt64BE(8))
    if (size === 0) size = fileSize - at
    if (size < 8 || at + size > fileSize)
      throw new Error('Damaged MP4 structure')
    found.push({ type: header.toString('latin1', 4, 8), at, size })
    at += size
  }
  return found
}

/**
 * Mark a file as VR180, in place. The index (`moov`) must be the last box, as
 * ffmpeg writes it by default: then it can grow without moving the video data
 * its offsets point at.
 *
 * @param {string} file
 */
export async function injectVr180(file) {
  const handle = await fsp.open(file, 'r+')
  try {
    const { size: fileSize } = await handle.stat()
    const boxes = await topLevelBoxes(handle, fileSize)
    const index = boxes.at(-1)
    if (index?.type !== 'moov')
      throw new Error('The MP4 index must be at the end of the file')
    const moov = Buffer.alloc(index.size)
    await handle.read(moov, 0, index.size, index.at)
    const marked = addVr180(moov)
    await handle.write(marked, 0, marked.length, index.at)
    await handle.truncate(index.at + marked.length)
  } finally {
    await handle.close()
  }
}
