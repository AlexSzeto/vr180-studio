/**
 * Plans a video in whole frames.
 *
 * Each clip contributes a body, and each pair of neighbours a transition in
 * which both are visible. Encoding these one by one and joining them gives the
 * video without a repeated or skipped frame.
 *
 * @module features/render/timeline
 */

/**
 * @typedef {{ kind: 'body', clip: number, offset: number, frames: number, fadeOut: number }} Body
 *   `offset` counts from the clip's first used frame; `fadeOut` is how many of
 *   the last frames fade to black
 * @typedef {{ kind: 'transition', clip: number, offset: number, frames: number }} Transition
 *   from `offset` in clip `clip` to the start of clip `clip + 1`
 */

/**
 * @param {number[]} lengths - used frames of each clip, in playing order
 * @param {{ fps: number, crossfadeSec: number, fadeOutSec: number }} options
 * @returns {{ segments: Array<Body|Transition>, crossfades: number[], fadeOut: number, totalFrames: number }}
 *   `crossfades[i]` is the overlap of clips `i` and `i + 1`
 */
export function planTimeline(lengths, { fps, crossfadeSec, fadeOutSec }) {
  // At most half of each clip, so a clip's two crossfades never meet.
  const crossfades = lengths
    .slice(1)
    .map((next, i) =>
      Math.min(
        Math.round(crossfadeSec * fps),
        Math.floor(lengths[i] / 2),
        Math.floor(next / 2),
      ),
    )
  const segments = []
  let fadeOut = 0
  lengths.forEach((length, clip) => {
    const isLast = clip === lengths.length - 1
    const offset = crossfades[clip - 1] ?? 0
    const overlap = crossfades[clip] ?? 0
    const frames = length - offset - overlap
    if (isLast) fadeOut = Math.min(Math.round(fadeOutSec * fps), frames)
    if (frames > 0)
      segments.push({
        kind: 'body',
        clip,
        offset,
        frames,
        fadeOut: isLast ? fadeOut : 0,
      })
    if (overlap > 0)
      segments.push({
        kind: 'transition',
        clip,
        offset: length - overlap,
        frames: overlap,
      })
  })
  const totalFrames = segments.reduce((sum, s) => sum + s.frames, 0)
  return { segments, crossfades, fadeOut, totalFrames }
}
