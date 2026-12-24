/**
 * The edit screen's rows: a project's saved edit joined with its clip pool.
 *
 * @module app-ui/edit-clips
 */

/** Trims move in tenths of a second. */
export const TRIM_STEP = 0.1

const roundToStep = (seconds) => Math.round(seconds * 10) / 10

/** The last trim position of a clip: its length rounded down to a tenth. */
export const trimLimit = (duration) => Math.floor(duration * 10) / 10

/**
 * @param {Object} project - as returned by `GET /api/projects/:id`
 * @returns {Object[]} rows in playing order; `uid` is the clip id
 */
export function toRows(project) {
  const pool = new Map(project.clips.map((clip) => [clip.id, clip]))
  return project.edit.clips.map(({ clipId, keep, start, end }) => {
    const { file, missing, probe, annotations } = pool.get(clipId)
    return {
      uid: clipId,
      file,
      missing: Boolean(missing),
      duration: probe?.durationSec ?? null,
      keep,
      start,
      end,
      annotations: {
        description: '',
        motion: '',
        family: false,
        notes: '',
        ...annotations,
      },
    }
  })
}

/** Rows as the body of `PUT /api/projects/:id/edit`. */
export const toEditBody = (rows) => ({
  clips: rows.map(({ uid, keep, start, end, annotations }) => ({
    clipId: uid,
    keep,
    start,
    end,
    annotations,
  })),
})

/**
 * A row with a new trim. An end at the last position means "to the clip's
 * end", so the final partial tenth is not cut off.
 */
export function withTrim(row, { start = row.start, end = row.end }) {
  const limit = trimLimit(row.duration)
  const until = end === null || end >= limit ? null : roundToStep(end)
  return { ...row, start: roundToStep(start), end: until }
}

/** The shortest trim the server accepts. */
const MIN_TRIM_SEC = 0.5

/** `length` seconds from the middle of the clip, or all of a shorter one. */
export function middleTrim(row, length) {
  const limit = trimLimit(row.duration)
  const used = Math.min(length, limit)
  const middle = roundToStep((row.duration - used) / 2)
  const start = Math.max(0, Math.min(middle, limit - used))
  return withTrim(row, { start, end: start + used })
}

/** The trim at its current length, moved to the middle of the clip. */
export const centerTrim = (row) =>
  middleTrim(row, (row.end ?? trimLimit(row.duration)) - row.start)

/** Keep `length` seconds from the start position, or what is left of the clip. */
export const fixedTrim = (row, length) =>
  withTrim(row, {
    end: Math.min(trimLimit(row.duration), row.start + length),
  })

/**
 * Move one end of the trim and take the other along, so the length stays the
 * same. At the clip's edge the other end stops, which shortens the trim; the
 * shorter length is then the one that later moves keep.
 *
 * @param {Object} row
 * @param {{ start?: number, end?: number }} to - the end that differs from the
 *   row's is the one that moved
 */
export function slideTrim(row, { start, end }) {
  const limit = trimLimit(row.duration)
  const currentEnd = row.end ?? limit
  // A trim squeezed against the edge must be able to grow back.
  const length = Math.max(MIN_TRIM_SEC, currentEnd - row.start)
  if (start !== undefined && roundToStep(start) !== row.start)
    return withTrim(row, { start, end: Math.min(limit, start + length) })
  if (end !== undefined && roundToStep(end) !== currentEnd)
    return withTrim(row, { start: Math.max(0, end - length), end })
  return row
}

/** Seconds of the clip that are used. */
export const usedSeconds = ({ start, end, duration }) =>
  Math.max(0, (end ?? duration ?? 0) - start)
