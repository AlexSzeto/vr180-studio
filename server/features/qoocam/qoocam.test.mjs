import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { EventEmitter } from 'events'
import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import request from 'supertest'

vi.mock('../../core/logger.mjs', () => ({ log: vi.fn() }))
const { createQoocamRouter } = await import('./router.mjs')
const { createQoocamConverter } = await import('./service.mjs')

let root
let settings
let vr180
let driver
let runs
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'vr180-qoocam-test-'))
  touch('QooCamStudio.exe')
  touch('driver.exe')
  touch('data/calibration/CAM1/CAM1_refined.xml')
  fs.mkdirSync(path.join(root, 'projects'))
  settings = {
    exePath: path.join(root, 'QooCamStudio.exe'),
    projectsRoot: path.join(root, 'projects'),
    calibrationFile: '',
    settings: { convergence: -1 },
  }
  vr180 = { ok: true }
  runs = []
  driver = () => ({ lines: [], code: 0 })
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

function touch(name) {
  const file = path.join(root, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '')
  return file
}
const after = (args, flag) => args[args.indexOf(flag) + 1]

const converter = (options) =>
  createQoocamConverter({
    media: { probe: async () => ({ vr180 }) },
    getSettings: () => settings,
    driverPath: path.join(root, 'driver.exe'),
    dataDir: path.join(root, 'data'),
    platform: 'win32',
    spawn: (_command, args) => {
      const child = new EventEmitter()
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      const read = (flag) =>
        JSON.parse(fs.readFileSync(after(args, flag), 'utf8'))
      runs.push({
        args,
        settings: read('--settings'),
        template: read('--template'),
      })
      const { lines, code } = driver()
      queueMicrotask(() => {
        // Split mid-line, as a pipe may.
        const text = lines.map((l) => `${JSON.stringify(l)}\r\n`).join('')
        child.stdout.emit('data', text.slice(0, 10))
        child.stdout.emit('data', text.slice(10))
        child.emit('close', code)
      })
      return child
    },
    ...options,
  })

describe('convert', () => {
  const run = (onProgress = () => {}) =>
    converter().convert({ input: 'raw.mp4', outputDir: 'out', onProgress })

  test('passes the settings and this machine’s paths, reports progress, returns the file', async () => {
    driver = () => ({
      lines: [
        { event: 'step', name: 'export' },
        { event: 'progress', frame: 30, total: 120 },
        { event: 'progress', frame: 120, total: 120 },
        { event: 'done', output: 'out/raw_qoocam.mp4' },
      ],
      code: 0,
    })
    const progress = []
    expect(await run((f) => progress.push(f))).toBe('out/raw_qoocam.mp4')
    expect(progress).toEqual([0.25, 1])
    const [{ args, settings: sent, template }] = runs
    expect(args.slice(0, 3)).toEqual(['convert', 'raw.mp4', 'out'])
    expect(after(args, '--exe')).toBe(settings.exePath)
    expect(sent).toEqual({ convergence: -1 })
    expect(template.rig_fn).toMatch(/\/calibration\/CAM1\/CAM1_refined\.xml$/)
    expect(template.cur_LUT).toMatch(/\/Luts\/ShadowBoost\.cube$/)
    // The temporary settings are gone again.
    expect(fs.existsSync(after(args, '--settings'))).toBe(false)
  })

  test('fails with the driver’s own message', async () => {
    driver = () => ({
      lines: [{ event: 'error', code: 'wrong-mode', message: 'Not in 180 3D' }],
      code: 3,
    })
    await expect(run()).rejects.toThrow('Not in 180 3D (wrong-mode)')
  })

  test('names the step when the driver dies without a word', async () => {
    driver = () => ({ lines: [{ event: 'step', name: 'launch' }], code: 1 })
    await expect(run()).rejects.toThrow('stopped at "launch"')
  })

  test('refuses an export that is not VR180', async () => {
    vr180 = { ok: false, reason: 'not side-by-side stereo' }
    driver = () => ({ lines: [{ event: 'done', output: 'x.mp4' }], code: 0 })
    await expect(run()).rejects.toThrow('not side-by-side stereo')
  })
})

describe('GET /api/qoocam', () => {
  const status = async (options) => {
    const app = express().use(
      createQoocamRouter({ converter: converter(options) }),
    )
    return (await request(app).get('/api/qoocam')).body
  }

  test('is available when everything is in place', async () => {
    expect(await status()).toEqual({ available: true, reason: null })
  })

  test.each([
    [
      'another platform',
      () => ({ platform: 'linux' }),
      'only works on Windows',
    ],
    [
      'no projects folder set',
      () => void (settings.projectsRoot = ''),
      'qoocam.projectsRoot',
    ],
    [
      'a projects folder that is gone',
      () => void (settings.projectsRoot = '/nope'),
      'not found: /nope',
    ],
    [
      'no QooCam Studio',
      () => void (settings.exePath = '/no.exe'),
      'not found: /no.exe',
    ],
    [
      'a driver that is not built',
      () => ({ driverPath: '/no.exe' }),
      'build:qoocam-driver',
    ],
    ['no calibration', () => ({ dataDir: '/nope' }), 'camera calibration'],
    [
      'several cameras',
      () => void touch('data/calibration/CAM2/CAM2_refined.xml'),
      'several cameras',
    ],
  ])('explains %s', async (_name, breakIt, reason) => {
    const result = await status(breakIt())
    expect(result.available).toBe(false)
    expect(result.reason).toContain(reason)
  })

  test('a configured calibration file settles which camera', async () => {
    settings.calibrationFile = touch('data/calibration/CAM2/CAM2_refined.xml')
    expect((await status()).available).toBe(true)
  })
})
