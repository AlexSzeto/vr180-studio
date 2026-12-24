import { readDefaultConfig } from './defaults.mjs'

export const fromVersion = 4
export const toVersion = 5

/**
 * Add `trimToMiddleSec`, the length of a clip's default trim.
 *
 * @param {Object} data - Parsed JSON data (the migrator sets data.version)
 * @returns {Object} The migrated data object
 */
export function migrate(data) {
  data.trimToMiddleSec ??= readDefaultConfig().trimToMiddleSec ?? 10
  return data
}
