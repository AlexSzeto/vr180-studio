import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import request from 'supertest'

vi.mock('../../core/logger.mjs', () => ({ log: vi.fn() }))
const { createJobService } = await import('../jobs/service.mjs')
const { createProjectsRepository } = await import('./repository.mjs')
const { createProjectsService } = await import('./service.mjs')
const { createProjectsRouter } = await import('./router.mjs')
const { captureDate, formatDate, sanitizeFolderName } =
  await import('./import-job.mjs')

let root
let library
let app
let jobs
let events
let repository
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'vr180-projects-'))
  library = path.join(root, 'library')
  for (const dir of ['a', 'b']) fs.mkdirSync(path.join(root, dir))
  events = []
  jobs = createJobService({
    publish: (_channel, event, data) => events.push({ event, data }),
  })
  repository = createProjectsRepository({
    registryPath: path.join(root, 'projects-data.json'),
  })
  const media = {
    tryProbe: async (file) =>
      file.includes('flat') || !fs.existsSync(file)
        ? { vr180: { ok: false, reason: 'no stereo/spherical metadata' } }
        : { vr180: { ok: true }, durationSec: 5, creationTime: null },
  }
  const service = createProjectsService({
    repository,
    jobs,
    media,
    getLibraryRoot: () => library,
  })
  app = express().use(express.json(), createProjectsRouter({ service }))
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

function clip(name, content = 'video') {
  const file = path.join(root, name)
  fs.writeFileSync(file, content)
  return file
}
const start = (body) => request(app).post('/api/projects/import').send(body)
async function finished(jobId) {
  await vi.waitFor(() => expect(jobs.get(jobId).status).not.toBe('running'))
  return jobs.get(jobId)
}

describe('import', () => {
  test('copies clips in capture order into a dated folder and registers the project', async () => {
    const later = clip('a/Q360_20250908_090000_1.mp4', 'later')
    const earlier = clip('b/Q360_20250907_235000_1.mp4', 'earlier')
    const res = await start({ files: [later, earlier], name: 'Trip: day 1? ' })
    expect(res.status).toBe(202)
    const { result } = await finished(res.body.jobId)

    const folder = path.join(library, '2025-09-07 Trip day 1')
    const file = JSON.parse(
      fs.readFileSync(path.join(folder, 'project.json'), 'utf8'),
    )
    expect(file).toMatchObject({
      version: 1,
      id: result.projectId,
      name: 'Trip: day 1?',
      date: '2025-09-07',
      outputs: [],
    })
    expect(
      file.clips.map((c) => fs.readFileSync(path.join(folder, c.file), 'utf8')),
    ).toEqual(['earlier', 'later'])
    expect(fs.existsSync(later)).toBe(true)

    const [entry] = (await request(app).get('/api/projects')).body
    expect(entry).toMatchObject({ folder, folderExists: true, clipCount: 2 })
    expect(events.at(-1).event).toBe('complete')
  })

  test('numbers a clashing folder and clashing file names', async () => {
    const files = [
      clip('a/Q360_20250907_100000_1.mp4', 'one'),
      clip('b/Q360_20250907_100000_1.MP4', 'two'),
    ]
    await finished((await start({ files, name: 'Same' })).body.jobId)
    await finished((await start({ files, name: 'Same' })).body.jobId)
    expect(fs.readdirSync(library).sort()).toEqual([
      '2025-09-07 Same',
      '2025-09-07 Same (2)',
    ])
    expect(
      fs.readdirSync(path.join(library, '2025-09-07 Same')).sort(),
    ).toEqual(
      [
        'project.json',
        'Q360_20250907_100000_1 (2).MP4',
        'Q360_20250907_100000_1.mp4',
      ].sort(),
    )
  })

  test('cancelling removes the partial folder and registers nothing', async () => {
    const file = clip('a/clip.mp4', Buffer.alloc(8 << 20))
    const { jobId } = (await start({ files: [file], name: 'X' })).body
    jobs.cancel(jobId)
    expect((await finished(jobId)).status).toBe('cancelled')
    expect(fs.readdirSync(library)).toEqual([])
    expect(repository.list()).toEqual([])
  })

  test('rejects files that are not VR180 or are missing, naming each', async () => {
    const good = clip('a/good.mp4')
    const flat = clip('a/flat.mp4')
    const gone = path.join(root, 'gone.mp4')
    const res = await start({ files: [good, flat, gone], name: 'X' })
    expect(res.status).toBe(400)
    expect(res.body.details).toHaveLength(2)
    expect(res.body.details.join()).toContain('flat.mp4')
    expect(res.body.details.join()).toContain('gone.mp4')
    expect((await start({ files: [], name: 'X' })).status).toBe(400)
    expect((await start({ files: [good], name: ' ' })).status).toBe(400)
    expect((await start({ files: [good], name: '???' })).status).toBe(400)
  })

  test('answers 409 while another import runs', async () => {
    jobs.create({ type: 'import', title: 'busy' })
    const res = await start({ files: [clip('a/good.mp4')], name: 'X' })
    expect(res.status).toBe(409)
  })
})

describe('reading a project', () => {
  test('marks a clip whose file is gone, and a project whose folder is gone', async () => {
    const files = [
      clip('a/Q360_20250907_100000_1.mp4'),
      clip('a/Q360_20250907_110000_1.mp4'),
    ]
    const { jobId } = (await start({ files, name: 'P' })).body
    const { projectId } = (await finished(jobId)).result
    const { folder } = repository.find(projectId)
    fs.rmSync(path.join(folder, 'Q360_20250907_100000_1.mp4'))
    const project = (await request(app).get(`/api/projects/${projectId}`)).body
    expect(project.clips.map((c) => [c.missing, c.probe?.durationSec])).toEqual(
      [
        [true, undefined],
        [false, 5],
      ],
    )
    fs.rmSync(folder, { recursive: true })
    expect((await request(app).get('/api/projects')).body[0].folderExists).toBe(
      false,
    )
    expect((await request(app).get(`/api/projects/${projectId}`)).status).toBe(
      404,
    )
  })

  test('migrates an older project file after backing it up', async () => {
    const migrationsRoot = path.join(root, 'migrate')
    fs.mkdirSync(path.join(migrationsRoot, 'project'), { recursive: true })
    fs.writeFileSync(
      path.join(migrationsRoot, 'project', '1-to-2.mjs'),
      'export const fromVersion = 1\nexport const toVersion = 2\nexport const migrate = (d) => ({ ...d, name: d.name + "!" })\n',
    )
    const repo = createProjectsRepository({ migrationsRoot, fileVersion: 2 })
    const old = {
      version: 1,
      id: 'x',
      name: 'Old',
      date: '2025-01-01',
      clips: [],
    }
    fs.writeFileSync(path.join(root, 'project.json'), JSON.stringify(old))
    expect(await repo.readProjectFile(root)).toMatchObject({
      version: 2,
      name: 'Old!',
    })
    expect(
      JSON.parse(fs.readFileSync(path.join(root, 'project.json.bak'), 'utf8')),
    ).toEqual(old)
  })
})

describe('dates and names', () => {
  test('the file name wins over creation_time, then creation_time, then modified time', () => {
    const mtime = new Date(2024, 0, 2, 12).getTime()
    const date = (...args) => formatDate(captureDate(...args))
    expect(
      date('Q360_20250907_233000_1.mp4', '2020-01-01T12:00:00Z', mtime),
    ).toBe('2025-09-07')
    expect(date('clip.mp4', '2020-01-01T12:00:00Z', mtime)).toBe('2020-01-01')
    expect(date('clip.mp4', null, mtime)).toBe('2024-01-02')
    expect(date('IMG_99999999_999999.mp4', null, mtime)).toBe('2024-01-02')
  })

  test('sanitizeFolderName', () => {
    expect(sanitizeFolderName(' a<b>:"c/\\|?* .. ')).toBe('abc')
  })
})
