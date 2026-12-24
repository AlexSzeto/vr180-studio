/**
 * Converts QooCam raws to side-by-side VR180 by operating QooCam Studio
 * through `tools/qoocam-driver`.
 *
 * QooCam Studio takes over the mouse and focus while this runs. How it works
 * and what can break: docs/research/qoocam-conversion-spike.md.
 *
 * @module features/qoocam/service
 */
import fs from 'fs'
import fsp from 'fs/promises'
import os from 'os'
import path from 'path'
import { spawn as spawnChild } from '../../core/child-process.mjs'
import { log } from '../../core/logger.mjs'
import { PROJECT_ROOT, RESOURCE_DIR } from '../../core/paths.mjs'

const DRIVER_PATH = path.join(
  PROJECT_ROOT,
  'tools/qoocam-driver/bin/Release/net8.0-windows/qoocam-driver.exe',
)
const TEMPLATE_PATH = path.join(
  RESOURCE_DIR,
  'qoocam/renderconfig.template.json',
)
const LUT_FILE = 'Luts/ShadowBoost.cube'
const STDERR_KEPT = 2000

/** QooCam reads its own files with forward slashes on every platform. */
const toQoocamPath = (file) => file.replaceAll('\\', '/')

/**
 * @param {object} deps
 * @param {{ probe: Function }} deps.media
 * @param {() => { exePath: string, projectsRoot: string, calibrationFile: string, settings: Object }} deps.getSettings
 * @param {Function} [deps.spawn]
 * @param {string} [deps.driverPath]
 * @param {string} [deps.dataDir] - QooCam Studio's own data folder
 * @param {string} [deps.platform]
 */
export function createQoocamConverter({
  media,
  getSettings,
  spawn = spawnChild,
  driverPath = DRIVER_PATH,
  dataDir = path.join(process.env.APPDATA ?? '', 'QooCamStudio'),
  platform = process.platform,
}) {
  /** The camera's calibration file: the configured one, else the only one. */
  async function findCalibration({ calibrationFile }) {
    if (calibrationFile) {
      if (fs.existsSync(calibrationFile)) return calibrationFile
      throw new Error(`The calibration file does not exist: ${calibrationFile}`)
    }
    const root = path.join(dataDir, 'calibration')
    const cameras = await fsp.readdir(root).catch(() => [])
    const files = cameras
      .map((camera) => path.join(root, camera, `${camera}_refined.xml`))
      .filter((file) => fs.existsSync(file))
    if (files.length === 1) return files[0]
    throw new Error(
      files.length
        ? 'QooCam Studio knows several cameras: set qoocam.calibrationFile in server/config.json'
        : 'Open a clip in QooCam Studio once, so it stores the camera calibration',
    )
  }

  /** Throws the first reason conversion cannot work; else what a run needs. */
  async function requireReady() {
    const settings = getSettings()
    const { exePath, projectsRoot } = settings
    if (platform !== 'win32')
      throw new Error('QooCam conversion only works on Windows')
    if (!projectsRoot)
      throw new Error(
        "Set qoocam.projectsRoot in server/config.json to QooCam Studio's projects folder",
      )
    if (!fs.existsSync(projectsRoot))
      throw new Error(`QooCam projects folder not found: ${projectsRoot}`)
    if (!fs.existsSync(exePath))
      throw new Error(`QooCam Studio not found: ${exePath}`)
    if (!fs.existsSync(driverPath))
      throw new Error('Run "npm run build:qoocam-driver" first')
    return { settings, calibration: await findCalibration(settings) }
  }

  /** @returns {Promise<{ available: boolean, reason: string|null }>} */
  async function status() {
    try {
      await requireReady()
      return { available: true, reason: null }
    } catch (error) {
      return { available: false, reason: error.message }
    }
  }

  /** Run the driver, following the JSON line it writes per event. */
  function runDriver(args, onProgress) {
    return new Promise((resolve, reject) => {
      const child = spawn(driverPath, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let output = null
      let failure = null
      let step = 'start'
      let pending = ''
      let stderr = ''
      const handle = (line) => {
        let event
        try {
          event = JSON.parse(line)
        } catch {
          return log('qoocam', 'warn', `unexpected driver output: ${line}`)
        }
        if (event.event === 'step') step = event.name
        else if (event.event === 'progress')
          onProgress(event.frame / event.total)
        else if (event.event === 'done') output = event.output
        else if (event.event === 'error')
          failure = `${event.message} (${event.code})`
        else if (event.event === 'warning')
          log('qoocam', 'warn', `${event.code}: ${event.message}`)
      }
      child.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk).slice(-STDERR_KEPT)
      })
      child.stdout.on('data', (chunk) => {
        const lines = (pending + chunk).split(/\r?\n/)
        pending = lines.pop()
        lines.filter(Boolean).forEach(handle)
      })
      child.on('error', (error) =>
        reject(
          new Error(`Could not start the QooCam driver: ${error.message}`),
        ),
      )
      child.on('close', (code) => {
        if (pending.trim()) handle(pending)
        if (code === 0 && output) return resolve(output)
        if (stderr) log('qoocam', 'error', stderr.trim())
        reject(
          new Error(
            `QooCam conversion failed: ${failure ?? `the driver stopped at "${step}" (exit code ${code})`}`,
          ),
        )
      })
    })
  }

  /**
   * Convert one raw clip. It cannot be cancelled halfway: stopping the driver
   * would leave QooCam exporting and its temporary project behind.
   *
   * @param {object} options
   * @param {string} options.input
   * @param {string} options.outputDir
   * @param {(fraction: number) => void} options.onProgress
   * @returns {Promise<string>} path of the VR180 file
   */
  async function convert({ input, outputDir, onProgress }) {
    const { settings, calibration } = await requireReady()
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'vr180-qoocam-'))
    try {
      const template = {
        ...JSON.parse(await fsp.readFile(TEMPLATE_PATH, 'utf8')),
        rig_fn: toQoocamPath(calibration),
        cur_LUT: toQoocamPath(path.join(dataDir, LUT_FILE)),
      }
      const templateFile = path.join(work, 'template.json')
      const settingsFile = path.join(work, 'settings.json')
      await fsp.writeFile(templateFile, JSON.stringify(template))
      await fsp.writeFile(settingsFile, JSON.stringify(settings.settings))
      const output = await runDriver(
        [
          ...['convert', input, outputDir],
          ...['--settings', settingsFile, '--template', templateFile],
          ...['--projects-root', settings.projectsRoot],
          ...['--exe', settings.exePath],
        ],
        onProgress,
      )
      const { vr180 } = await media.probe(output)
      if (!vr180.ok)
        throw new Error(
          `QooCam's export is not VR180 (${vr180.reason}): check its export settings`,
        )
      return output
    } finally {
      await fsp.rm(work, { recursive: true, force: true })
    }
  }

  return { status, convert }
}
