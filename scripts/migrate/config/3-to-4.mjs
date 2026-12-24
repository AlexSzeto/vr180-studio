import { readDefaultConfig } from './defaults.mjs'

export const fromVersion = 3
export const toVersion = 4

/**
 * Add the `qoocam` settings, filling only what is missing. Conversion stays
 * off until the user sets `projectsRoot`.
 *
 * @param {Object} data - Parsed JSON data (the migrator sets data.version)
 * @returns {Object} The migrated data object
 */
export function migrate(data) {
  const defaults = readDefaultConfig().qoocam ?? {}
  const current = data.qoocam ?? {}
  data.qoocam = {
    ...defaults,
    ...current,
    settings: {
      ...defaults.settings,
      ...current.settings,
      color: { ...defaults.settings?.color, ...current.settings?.color },
    },
  }
  return data
}
