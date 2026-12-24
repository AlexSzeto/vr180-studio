/**
 * Data access for projects: the registry of known project folders, and the
 * `project.json` inside each folder.
 *
 * @module features/projects/repository
 */
import fs from 'fs'
import path from 'path'
import { getCurrentVersion } from '../../core/data-versions.mjs'
import { readJsonFile, writeJsonFile } from '../../core/json-file.mjs'
import { migrateData } from '../../core/migrator.mjs'
import { PROJECTS_DATA_PATH } from '../../core/paths.mjs'
import { sanitizeProject, sanitizeRegistry } from './sanitizer.mjs'

/** Version of `project.json`; migrations live in `scripts/migrate/project/`. */
export const PROJECT_FILE_VERSION = 1
export const PROJECT_FILE = 'project.json'

/**
 * @param {{ registryPath?: string, migrationsRoot?: string, fileVersion?: number }} [options]
 */
export function createProjectsRepository({
  registryPath = PROJECTS_DATA_PATH,
  migrationsRoot,
  fileVersion = PROJECT_FILE_VERSION,
} = {}) {
  function readRegistry() {
    if (!fs.existsSync(registryPath)) return { projects: [] }
    return sanitizeRegistry(readJsonFile(registryPath))
  }

  function writeRegistry(registry) {
    registry.version = getCurrentVersion('projects')
    writeJsonFile(registryPath, sanitizeRegistry(registry))
  }

  const list = () => readRegistry().projects
  const find = (id) => list().find((project) => project.id === id) ?? null

  function register(entry) {
    const registry = readRegistry()
    registry.projects.push(entry)
    writeRegistry(registry)
  }

  function writeProjectFile(folder, data) {
    data.version = fileVersion
    writeJsonFile(path.join(folder, PROJECT_FILE), sanitizeProject(data))
  }

  /** Read a folder's project file, migrating an older one after a backup. */
  async function readProjectFile(folder) {
    const file = path.join(folder, PROJECT_FILE)
    const data = readJsonFile(file)
    const version = data.version ?? 0
    if (version > fileVersion)
      throw new Error(
        `project.json is version ${version}, newer than this app supports (${fileVersion})`,
      )
    if (version === fileVersion) return sanitizeProject(data)
    fs.copyFileSync(file, `${file}.bak`)
    const migrated = await migrateData('project', data, fileVersion, {
      ...(migrationsRoot && { migrationsRoot }),
    })
    writeProjectFile(folder, migrated)
    return migrated
  }

  return { list, find, register, readProjectFile, writeProjectFile }
}
