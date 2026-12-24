import { readDefaultConfig } from './defaults.mjs'

export const fromVersion = 2
export const toVersion = 3

const FALLBACK = { crossfadeSec: 1, fadeOutSec: 1, vignetteMask: '' }

/**
 * Add the `render` settings.
 *
 * @param {Object} data - Parsed JSON data (the migrator sets data.version)
 * @returns {Object} The migrated data object
 */
export function migrate(data) {
  data.render = { ...FALLBACK, ...readDefaultConfig().render, ...data.render }
  return data
}
