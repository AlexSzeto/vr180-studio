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

/** Seconds of the clip that are used. */
export const usedSeconds = ({ start, end, duration }) =>
  Math.max(0, (end ?? duration ?? 0) - start)
