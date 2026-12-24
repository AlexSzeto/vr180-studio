import fs from 'fs'

/**
 * Write JSON through a temporary file, so a crash mid-write cannot leave a
 * half-written data file behind.
 *
 * @param {string} filePath
 * @param {Object} data
 */
export function writeJsonFile(filePath, data) {
  const temporary = `${filePath}.tmp`
  fs.writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  fs.renameSync(temporary, filePath)
}

/** @param {string} filePath */
export function readJsonFile(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}
