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
const { createPreviewsService } = await import('./previews.mjs')
const { createProjectsRouter } = await import('./router.mjs')
const { captureDate, formatDate, sanitizeFolderName, splitTypedDate } =
  await import('./import-job.mjs')

let root
let library
let app
let jobs
let events
let repository
let encoded
let converter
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
      path.basename(file).startsWith('Q360_') && file.endsWith('.raw.mp4')
        ? {
            vr180: { ok: false, reason: 'no stereo/spherical metadata' },
            width: 3840,
            height: 7680,
          }
        : file.includes('flat') || !fs.existsSync(file)
          ? { vr180: { ok: false, reason: 'no stereo/spherical metadata' } }
          : { vr180: { ok: true }, durationSec: 5, creationTime: null },
  }
  media.probe = async () => ({ durationSec: 5, fps: 30 })
  encoded = []
  converter = {
    status: async () => ({ available: true, reason: null }),
    convert: vi.fn(async ({ input, outputDir, onProgress }) => {
      onProgress(0.5)
      fs.mkdirSync(outputDir, { recursive: true })
      const { name } = path.parse(input)
      const output = path.join(outputDir, `${name}_qoocam.mp4`)
      fs.writeFileSync(output, 'converted')
      return output
    }),
  }
  const service = createProjectsService({
    repository,
    jobs,
    media,
    converter,
    getLibraryRoot: () => library,
    getTrimToMiddleSec: () => 7,
  })
  const previews = createPreviewsService({
    projects: service,
    jobs,
    media,
    hasEncoder: async () => false,
    runFfmpeg: async ({ args }) => {
      encoded.push(args[args.indexOf('-i') + 1])
      fs.writeFileSync(args.at(-1), 'small copy')
    },
  })
  app = express().use(
    express.json(),
    createProjectsRouter({ service, previews }),
  )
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

  test('a typed date wins over the date of the clips', async () => {
    const files = [clip('a/Q360_19700102_051934_1.mp4')]
    const { result } = await finished(
      (await start({ files, name: '2026-05-16 Garden' })).body.jobId,
    )
    expect(fs.readdirSync(library)).toEqual(['2026-05-16 Garden'])
    const [entry] = (await request(app).get('/api/projects')).body
    expect(entry).toMatchObject({
      id: result.projectId,
      name: 'Garden',
      date: '2026-05-16',
    })
    expect((await start({ files, name: '2026-05-16' })).status).toBe(400)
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

describe('importing QooCam raws', () => {
  const RAW = 'a/Q360_20250907_120000_1.raw.mp4'

  test('raws are converted, other clips copied, in capture order', async () => {
    const raw = clip(RAW, 'raw video')
    const files = [clip('a/Q360_20250907_130000_1.mp4'), raw]
    const { jobId } = (await start({ files, name: 'Mixed' })).body
    const { result, error } = await finished(jobId)
    expect(error).toBeNull()
    const project = (
      await request(app).get(`/api/projects/${result.projectId}`)
    ).body
    expect(project.clips.map((c) => c.file)).toEqual([
      'Q360_20250907_120000_1.raw_qoocam.mp4',
      'Q360_20250907_130000_1.mp4',
    ])
    expect(fs.readdirSync(project.folder).sort()).toEqual([
      ...project.clips.map((c) => c.file),
      'project.json',
    ])
    expect(fs.readFileSync(raw, 'utf8')).toBe('raw video')
    const halfway = events.find(
      (e) => e.data.progress?.bytesDone === 'raw video'.length / 2,
    )
    expect(halfway.data.progress.currentStep).toContain('converting Q360_')
  })

  test('are refused with the reason when conversion is unavailable', async () => {
    converter.status = async () => ({ available: false, reason: 'no QooCam' })
    const res = await start({ files: [clip(RAW)], name: 'P' })
    expect(res.status).toBe(400)
    expect(res.body.details).toEqual(['no QooCam'])
    expect(fs.existsSync(library)).toBe(false)
  })

  test('a failed conversion leaves no project', async () => {
    converter.convert.mockRejectedValueOnce(new Error('wrong mode'))
    const { jobId } = (await start({ files: [clip(RAW)], name: 'P' })).body
    expect((await finished(jobId)).error).toBe('wrong mode')
    expect(fs.readdirSync(library)).toEqual([])
    expect(repository.list()).toEqual([])
  })
})

describe('editing', () => {
  let url
  let clips
  beforeEach(async () => {
    const files = [
      clip('a/Q360_20250907_100000_1.mp4'),
      clip('a/Q360_20250907_110000_1.mp4'),
    ]
    const { jobId } = (await start({ files, name: 'P' })).body
    url = `/api/projects/${(await finished(jobId)).result.projectId}`
    clips = (await request(app).get(url)).body.clips
  })

  test('a saved edit is returned as saved; a new project keeps every clip', async () => {
    const [a, b] = clips.map((c) => c.id)
    const fresh = (await request(app).get(url)).body.edit
    expect(fresh.clips).toEqual([
      { clipId: a, keep: true, start: 0, end: null },
      { clipId: b, keep: true, start: 0, end: null },
    ])
    const items = [
      { clipId: b, keep: true, start: 1, end: 4 },
      { clipId: a, keep: false, start: 0, end: null },
    ]
    const save = await request(app)
      .put(`${url}/edit`)
      .send({
        clips: [{ ...items[0], annotations: { notes: 'sunset' } }, items[1]],
      })
    expect(save.status).toBe(200)
    const { body } = await request(app).get(url)
    expect(body.edit.clips).toEqual(items)
    expect(body.clips[1].annotations.notes).toBe('sunset')
  })

  test('rejects a trim past the end of the probed clip', async () => {
    const res = await request(app)
      .put(`${url}/edit`)
      .send({
        clips: clips.map((c) => ({
          clipId: c.id,
          keep: true,
          start: 0,
          end: 9,
        })),
      })
    expect(res.status).toBe(400)
    expect(res.body.details).toHaveLength(2)
  })

  test('previews are made once, served, and made again when a clip changes', async () => {
    const preview = `${url}/clips/${clips[0].id}/preview`
    expect((await request(app).get(preview)).status).toBe(404)
    const { jobId } = (await request(app).post(`${url}/previews`)).body
    expect((await finished(jobId)).status).toBe('complete')
    expect(encoded).toHaveLength(2)
    const served = await request(app).get(preview).set('Range', 'bytes=0-4')
    expect(served.status).toBe(206)
    expect(served.headers['content-type']).toBe('video/mp4')
    expect((await request(app).post(`${url}/previews`)).body.jobId).toBeNull()

    const { folder } = (await request(app).get(url)).body
    const future = new Date(Date.now() + 60000)
    fs.utimesSync(path.join(folder, clips[0].file), future, future)
    const again = (await request(app).post(`${url}/previews`)).body.jobId
    await finished(again)
    expect(encoded.slice(2)).toEqual([path.join(folder, clips[0].file)])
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

  test('splitTypedDate takes only a real date at the start', () => {
    expect(splitTypedDate(' 2026-05-16  Garden ')).toEqual({
      date: '2026-05-16',
      name: 'Garden',
    })
    for (const name of ['Garden 2026-05-16', '2026-02-31 X', '2026-13-01 X'])
      expect(splitTypedDate(name)).toEqual({ date: null, name })
  })

  test('sanitizeFolderName', () => {
    expect(sanitizeFolderName(' a<b>:"c/\\|?* .. ')).toBe('abc')
  })
})
