/** Seconds as `m:ss` (or `h:mm:ss`), with tenths when `tenths` is set. */
export function formatDuration(seconds, { tenths = false } = {}) {
  if (!Number.isFinite(seconds) || seconds < 0) return '–'
  const scale = tenths ? 10 : 1
  const units = Math.round(seconds * scale)
  const whole = Math.floor(units / scale)
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = String(whole % 60).padStart(2, '0')
  const base = h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
  return tenths ? `${base}.${units % 10}` : base
}

/** `7680×3840`, or a dash when the size is unknown. */
export function formatResolution(probe) {
  return probe?.width ? `${probe.width}×${probe.height}` : '–'
}

/** Frame rate with at most two decimals: `30`, `29.97`. */
export function formatFps(fps) {
  return fps ? String(Math.round(fps * 100) / 100) : '–'
}
