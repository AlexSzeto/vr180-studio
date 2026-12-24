import { readDefaultConfig } from './defaults.mjs'

export const fromVersion = 1
export const toVersion = 2

/**
 * Add `libraryRoot`, the folder new projects are created in.
 *
 * @param {Object} data - Parsed JSON data (the migrator sets data.version)
 * @returns {Object} The migrated data object
 */
export function migrate(data) {
  if (data.libraryRoot === undefined)
    data.libraryRoot = readDefaultConfig().libraryRoot ?? ''
  return data
}
