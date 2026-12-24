/**
 * The render job: turn an edit into one finished VR180 MP4.
 *
 * Every part of the timeline is encoded on its own, then the parts are joined
 * without encoding again. At most two 8K clips are open at a time, however
 * long the video is.
 *
 * @module features/render/render-job
 */
import fs from 'fs'
import fsp from 'fs/promises'
import path from 'path'
import { sanitizeFolderName, uniqueName } from '../projects/import-job.mjs'
import { injectVr180 } from './spatial-metadata.mjs'
import { planTimeline } from './timeline.mjs'

export const WORK_DIR = '.render'
export const OUTPUT_DIR = 'output'
const AUDIO_RATE = 48000
const AUDIO_BITRATE = '320k'
/** Used when no clip reports a bitrate. */
const DEFAULT_BITRATE = 140_000_000
/** Share of the progress bar for encoding; joining and checking take the rest. */
const ENCODE_PERCENT = 95
const DURATION_TOLERANCE_SEC = 0.1

/**
 * What every part has in common, so the parts can be joined as they are.
 *
 * @param {Array<{ probe: Object }>} clips
 */
export function outputFormat(clips) {
  const largest = clips.reduce((a, b) =>
    b.probe.width * b.probe.height > a.probe.width * a.probe.height ? b : a,
  )
  const [first] = clips
  return {
    width: largest.probe.width,
    height: largest.probe.height,
    fps: first.probe.fps,
    frameRate: first.probe.frameRate,
    bitrate:
      Math.max(...clips.map(({ probe }) => probe.bitrate)) || DEFAULT_BITRATE,
  }
}

function encoderArgs({ bitrate, fps }, nvenc) {
  const rate = [
    ...['-b:v', String(bitrate)],
    ...['-maxrate', String(Math.round(bitrate * 1.5))],
    ...['-bufsize', String(bitrate * 2)],
    ...['-g', String(Math.round(fps))],
  ]
  // No B-frames: parts then start and end exactly on their own frames.
  return nvenc
    ? [
        ...['-c:v', 'hevc_nvenc', '-preset', 'p5', '-rc', 'vbr'],
        ...['-bf', '0', ...rate],
      ]
    : [
        ...['-c:v', 'libx265', '-preset', 'medium'],
        ...['-x265-params', 'bframes=0:log-level=error', ...rate],
      ]
}

const COLOR_ARGS = [
  ...['-pix_fmt', 'yuv420p', '-color_range', 'tv'],
  ...['-colorspace', 'bt709', '-color_primaries', 'bt709'],
  ...['-color_trc', 'bt709'],
]

/**
 * ffmpeg arguments for one part of the video.
 *
 * @param {Object} segment - see `planTimeline`
 * @param {Array<{ path: string, startFrame: number }>} clips
 * @param {Object} format - see `outputFormat`
 * @param {string} vignetteMask - path, or empty
 */
export function segmentArgs(segment, clips, format, vignetteMask) {
  const { width, height, fps, frameRate } = format
  const input = (clip, offset) => {
    // Half a frame early, so rounding can never skip the wanted frame.
    const seconds = Math.max(0, (clip.startFrame + offset - 0.5) / fps)
    return ['-hwaccel', 'auto', '-ss', seconds.toFixed(6), '-i', clip.path]
  }
  // The last frame is held if a clip turns out a frame shorter than probed.
  const prepare =
    `setpts=PTS-STARTPTS,fps=${frameRate},` +
    `scale=${width}:${height}:out_range=tv:out_color_matrix=bt709,` +
    'format=yuv420p,setsar=1,tpad=stop=-1:stop_mode=clone'

  const inputs = input(clips[segment.clip], segment.offset)
  const graph = []
  if (segment.kind === 'transition') {
    inputs.push(...input(clips[segment.clip + 1], 0))
    graph.push(
      `[0:v:0]${prepare}[a]`,
      `[1:v:0]${prepare}[b]`,
      `[a][b]xfade=transition=fade:duration=${segment.frames / fps}:offset=0[v]`,
    )
  } else graph.push(`[0:v:0]${prepare}[v]`)

  let last = 'v'
  if (vignetteMask) {
    const mask = segment.kind === 'transition' ? 2 : 1
    inputs.push('-i', vignetteMask)
    graph.push(
      `[${mask}:v:0]scale=${width}:${height},format=yuva420p[mask]`,
      `[v][mask]overlay=format=yuv420:eof_action=repeat[masked]`,
    )
    last = 'masked'
  }
  if (segment.fadeOut) {
    const start = segment.frames - segment.fadeOut
    graph.push(
      `[${last}]fade=t=out:start_frame=${start}:nb_frames=${segment.fadeOut}[faded]`,
    )
    last = 'faded'
  }
  return [
    ...inputs,
    ...['-filter_complex', graph.join(';'), '-map', `[${last}]`],
    ...['-frames:v', String(segment.frames)],
  ]
}

/**
 * ffmpeg arguments for the whole soundtrack, crossfaded like the picture. A
 * clip without sound is silent.
 */
export function audioArgs(clips, { crossfades, fadeOut, totalFrames }, fps) {
  const samples = (frames) => Math.round((frames * AUDIO_RATE) / fps)
  const layout = `aformat=sample_fmts=fltp:sample_rates=${AUDIO_RATE}:channel_layouts=stereo`
  const inputs = []
  const graph = clips.map((clip, i) => {
    if (clip.probe.audio)
      inputs.push(
        ...['-ss', (clip.startFrame / fps).toFixed(6)],
        ...['-t', (clip.frames / fps).toFixed(6)],
        ...['-vn', '-i', clip.path],
      )
    else inputs.push('-f', 'lavfi', '-i', `anullsrc=r=${AUDIO_RATE}:cl=stereo`)
    return `[${i}:a:0]aresample=async=1:first_pts=0,${layout},apad,atrim=end_sample=${samples(clip.frames)}[a${i}]`
  })
  let last = 'a0'
  crossfades.forEach((frames, i) => {
    const join = frames
      ? `acrossfade=ns=${samples(frames)}:c1=qsin:c2=qsin`
      : 'concat=n=2:v=0:a=1'
    graph.push(`[${last}][a${i + 1}]${join}[m${i}]`)
    last = `m${i}`
  })
  const fadeSamples = samples(fadeOut)
  const fade = fadeSamples
    ? `afade=t=out:ss=${samples(totalFrames) - fadeSamples}:ns=${fadeSamples}`
    : 'anull'
  graph.push(`[${last}]${fade}[out]`)
  return [
    ...inputs,
    ...['-filter_complex', graph.join(';'), '-map', '[out]'],
    ...['-c:a', 'aac', '-b:a', AUDIO_BITRATE],
  ]
}

/**
 * @param {object} deps
 * @param {{ id: string, signal: AbortSignal }} deps.job
 * @param {(update: Object) => void} deps.onProgress
 * @param {string} deps.folder - the project folder
 * @param {{ name: string, date: string }} deps.project
 * @param {Array<{ clipId: string, path: string, start: number, end: number|null, probe: Object }>} deps.clips -
 *   the kept clips in playing order
 * @param {{ crossfadeSec: number, fadeOutSec: number, vignetteMask: string }} deps.settings
 * @param {Function} deps.runFfmpeg
 * @param {(name: string) => Promise<boolean>} deps.hasEncoder
 * @param {{ probe: Function }} deps.media
 * @returns {Promise<Object>} the entry for `project.outputs`
 */
export async function runRender({
  job,
  onProgress,
  folder,
  project,
  clips: chosen,
  settings,
  runFfmpeg,
  hasEncoder,
  media,
}) {
  const { signal } = job
  const format = outputFormat(chosen)
  const { fps } = format
  const clips = chosen.map((clip) => {
    const startFrame = Math.round(clip.start * fps)
    const endFrame = Math.round((clip.end ?? clip.probe.durationSec) * fps)
    return { ...clip, startFrame, frames: Math.max(1, endFrame - startFrame) }
  })
  const plan = planTimeline(
    clips.map((clip) => clip.frames),
    { fps, ...settings },
  )
  const { segments, totalFrames } = plan
  const seconds = totalFrames / fps

  // Only one render runs at a time, so anything here is left from a crash.
  await fsp.rm(path.join(folder, WORK_DIR), { recursive: true, force: true })
  const work = path.join(folder, WORK_DIR, job.id)
  await fsp.mkdir(work, { recursive: true })
  try {
    // The parts and the joined file exist side by side before the parts go.
    const { bavail, bsize } = await fsp.statfs(folder)
    if (bavail * bsize < 2.2 * seconds * (format.bitrate / 8))
      throw new Error(`Not enough free space in ${folder}`)

    const encoder = encoderArgs(format, await hasEncoder('hevc_nvenc'))
    let framesDone = 0
    for (const [index, segment] of segments.entries()) {
      const report = (frame) =>
        onProgress({
          step: `rendering part ${index + 1} of ${segments.length}`,
          current: index,
          total: segments.length,
          percentage: ((framesDone + frame) / totalFrames) * ENCODE_PERCENT,
        })
      report(0)
      await runFfmpeg({
        args: [
          '-y',
          ...segmentArgs(segment, clips, format, settings.vignetteMask),
          ...encoder,
          ...COLOR_ARGS,
          path.join(work, `${index}.mp4`),
        ],
        signal,
        onFrame: report,
      })
      framesDone += segment.frames
    }

    const finishing = (step, percentage) =>
      onProgress({
        step,
        current: segments.length,
        total: segments.length,
        percentage,
      })
    finishing('mixing sound', ENCODE_PERCENT)
    const sound = path.join(work, 'sound.m4a')
    await runFfmpeg({
      args: ['-y', ...audioArgs(clips, plan, fps), sound],
      signal,
    })

    finishing('joining parts', ENCODE_PERCENT + 1)
    const list = path.join(work, 'parts.txt')
    await fsp.writeFile(
      list,
      segments.map((_, i) => `file ${i}.mp4\n`).join(''),
    )
    const joined = path.join(work, 'joined.mp4')
    await runFfmpeg({
      args: [
        ...['-y', '-f', 'concat', '-i', list, '-i', sound],
        ...['-map', '0:v:0', '-map', '1:a:0', '-c', 'copy'],
        ...['-tag:v', 'hvc1', joined],
      ],
      signal,
    })

    finishing('checking the result', ENCODE_PERCENT + 4)
    await injectVr180(joined)
    const result = await media.probe(joined)
    if (!result.vr180.ok)
      throw new Error(`The finished video is not VR180: ${result.vr180.reason}`)
    if (Math.abs(result.durationSec - seconds) > DURATION_TOLERANCE_SEC)
      throw new Error(
        `The finished video is ${result.durationSec} s long instead of ${seconds} s`,
      )

    signal.throwIfAborted()
    const outputDir = path.join(folder, OUTPUT_DIR)
    await fsp.mkdir(outputDir, { recursive: true })
    const name = uniqueName(
      `${project.date} ${sanitizeFolderName(project.name)}`,
      (n) => fs.existsSync(path.join(outputDir, n)),
      '.mp4',
    )
    await fsp.rename(joined, path.join(outputDir, name))
    return {
      id: crypto.randomUUID(),
      file: `${OUTPUT_DIR}/${name}`,
      createdAt: new Date().toISOString(),
      durationSec: seconds,
      clips: chosen.map(({ clipId, start, end }) => ({ clipId, start, end })),
    }
  } finally {
    await fsp.rm(path.join(folder, WORK_DIR), {
      recursive: true,
      force: true,
      maxRetries: 5,
    })
  }
}
