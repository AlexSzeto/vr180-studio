/**
 * Media probe — reads a video file's properties with `ffprobe` and decides
 * whether it is VR180 side-by-side.
 *
 * Results are cached in memory by path, size and modified time, so an edited
 * file is probed again.
 *
 * @module features/media/probe
 */
import fs from 'fs/promises'
import { promisify } from 'util'
import { execFile } from '../../core/child-process.mjs'

const execFileAsync = promisify(execFile)

const PROBE_ARGS = [
  '-v',
  'error',
  '-show_entries',
  'format=duration,bit_rate:format_tags=creation_time:stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,color_range,bit_rate,channels,sample_rate:stream_side_data',
  '-of',
  'json',
]

/**
 * @typedef {{ ok: true } | { ok: false, reason: string }} Vr180Check
 */

/**
 * VR180 side-by-side needs both the stereo flag and a half-sphere
 * equirectangular crop.
 *
 * @param {Object[]} sideData - ffprobe `side_data_list` of the video stream
 * @returns {Vr180Check}
 */
export function checkVr180(sideData = []) {
  const stereo = sideData.find((d) => d.side_data_type === 'Stereo 3D')
  const spherical = sideData.find(
    (d) => d.side_data_type === 'Spherical Mapping',
  )
  if (!stereo && !spherical)
    return { ok: false, reason: 'no stereo/spherical metadata' }
  if (stereo?.type !== 'side by side')
    return { ok: false, reason: 'not side-by-side stereo' }
  if (!spherical?.projection?.includes('equirectangular'))
    return { ok: false, reason: 'not equirectangular' }
  if (!spherical.bound_left || !spherical.bound_right)
    return { ok: false, reason: '360 video, not VR180' }
  return { ok: true }
}

/**
 * Whether a file is a QooCam 3 clip straight from the camera: two unstitched
 * fisheye pictures, one above the other, with no VR180 metadata.
 *
 * @param {string} name - file name
 * @param {Object} probe
 */
export function isQoocamRaw(name, probe) {
  return (
    /^Q360_.*\.mp4$/i.test(name) &&
    !probe.vr180.ok &&
    probe.width > 0 &&
    probe.height === probe.width * 2
  )
}

function parseRate(rate) {
  const [num, den = 1] = String(rate ?? '')
    .split('/')
    .map(Number)
  return num && den ? num / den : 0
}

/** Turn ffprobe's JSON into the shape the app uses. */
export function parseProbe(json) {
  const streams = json.streams ?? []
  const video = streams.find((s) => s.codec_type === 'video')
  if (!video) throw new Error('no video stream')
  const audio = streams.find((s) => s.codec_type === 'audio')
  return {
    durationSec: Number(json.format?.duration) || 0,
    width: video.width,
    height: video.height,
    fps: parseRate(video.r_frame_rate),
    frameRate: video.r_frame_rate,
    codec: video.codec_name,
    pixelFormat: video.pix_fmt ?? null,
    fullRange: video.color_range === 'pc',
    bitrate: Number(video.bit_rate ?? json.format?.bit_rate) || 0,
    audio: audio
      ? {
          codec: audio.codec_name,
          channels: audio.channels,
          sampleRate: Number(audio.sample_rate),
        }
      : null,
    creationTime: json.format?.tags?.creation_time ?? null,
    vr180: checkVr180(video.side_data_list),
  }
}

/**
 * @param {object} [deps]
 * @param {(file: string, args: string[]) => Promise<{ stdout: string }>} [deps.exec]
 * @param {(file: string) => Promise<{ size: number, mtimeMs: number }>} [deps.stat]
 */
export function createProbe({ exec = execFileAsync, stat = fs.stat } = {}) {
  const cache = new Map()

  /**
   * @param {string} file - absolute path
   * @returns {Promise<Object>} rejects when the file is missing or unreadable
   */
  async function probe(file) {
    const { size, mtimeMs } = await stat(file)
    const key = `${size}:${mtimeMs}`
    const cached = cache.get(file)
    if (cached?.key === key) return cached.result
    const { stdout } = await exec('ffprobe', [...PROBE_ARGS, file])
    const result = parseProbe(JSON.parse(stdout))
    cache.set(file, { key, result })
    return result
  }

  /** `probe`, but a failure becomes a not-VR180 result instead of a rejection. */
  async function tryProbe(file) {
    try {
      return await probe(file)
    } catch {
      return { vr180: { ok: false, reason: 'unreadable video' } }
    }
  }

  /** Whether a command-line tool such as `ffprobe` can be started. */
  async function hasTool(name) {
    try {
      await exec(name, ['-version'])
      return true
    } catch {
      return false
    }
  }

  return { probe, tryProbe, hasTool }
}

/** The server's shared probe, so every feature uses one cache. */
export const mediaProbe = createProbe()
