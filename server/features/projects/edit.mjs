/**
 * The edit of a project: which clips are in the video, in what order, and the
 * part of each that is used.
 *
 * @module features/projects/edit
 */
import { HttpError } from '../../core/request-validation.mjs'

export const MIN_CLIP_SEC = 0.5
/** Containers round durations, so allow a trim to sit just past the end. */
const END_TOLERANCE_SEC = 0.1

/**
 * The saved edit matched to the clip pool: entries for clips no longer in the
 * pool are dropped, and clips the edit has never seen are appended, kept and
 * untrimmed.
 *
 * @param {Object} project
 * @returns {{ clips: Array<{ clipId: string, keep: boolean, start: number, end: number|null }> }}
 */
export function readEdit(project) {
  const pool = new Set(project.clips.map((clip) => clip.id))
  const known = (project.edit?.clips ?? []).filter((c) => pool.has(c.clipId))
  const seen = new Set(known.map((c) => c.clipId))
  const added = project.clips
    .filter((clip) => !seen.has(clip.id))
    .map((clip) => ({ clipId: clip.id, keep: true, start: 0, end: null }))
  return { clips: [...known, ...added] }
}

/**
 * Check and store an edit, and each clip's annotations.
 *
 * @param {Object} project - changed in place
 * @param {Object[]} items - every pool clip once, in playing order
 * @param {Map<string, number>} durations - clip id → seconds; a clip whose file
 *   is missing has none and its range is not checked against it
 */
export function applyEdit(project, items, durations) {
  const byId = new Map(project.clips.map((clip) => [clip.id, clip]))
  const ids = new Set(items.map((item) => item.clipId))
  if (
    ids.size !== items.length ||
    ids.size !== byId.size ||
    items.some((item) => !byId.has(item.clipId))
  )
    throw new HttpError(400, 'The edit must list every clip exactly once')

  const problems = []
  for (const { clipId, start, end } of items) {
    const { file } = byId.get(clipId)
    const duration = durations.get(clipId)
    const until = end ?? duration
    if (until === undefined) continue
    if (duration !== undefined && until > duration + END_TOLERANCE_SEC)
      problems.push(`${file}: the end is past the end of the clip`)
    else if (until - start < Math.min(MIN_CLIP_SEC, duration ?? MIN_CLIP_SEC))
      problems.push(`${file}: must be at least ${MIN_CLIP_SEC} s long`)
  }
  if (problems.length)
    throw new HttpError(400, 'Some trims are not valid', problems)

  for (const { clipId, annotations } of items) {
    const clip = byId.get(clipId)
    clip.annotations = { ...clip.annotations, ...annotations }
  }
  project.edit = {
    clips: items.map(({ clipId, keep, start, end }) => ({
      clipId,
      keep,
      start,
      end,
    })),
  }
}
