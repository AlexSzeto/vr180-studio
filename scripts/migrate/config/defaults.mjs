import fs from 'fs'
import { DEFAULT_CONFIG_PATH } from '../../../server/core/paths.mjs'

/** The authoritative defaults that config migrations fill blanks from. */
export function readDefaultConfig() {
  return JSON.parse(fs.readFileSync(DEFAULT_CONFIG_PATH, 'utf8'))
}
