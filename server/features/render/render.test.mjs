import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import request from 'supertest'

vi.mock('../../core/logger.mjs', () => ({ log: vi.fn() }))
const { createJobService } = await import('../jobs/service.mjs')
const { audioArgs, outputFormat, segmentArgs } =
  await import('./render-job.mjs')
const { createRenderRouter } = await import('./router.mjs')
const { createRenderService } = await import('./service.mjs')
const { planTimeline } = await import('./timeline.mjs')

const probe = (rest) => ({
  durationSec: 10,
  width: 7680,
  height: 3840,
  fps: 30,
  frameRate: '30/1',
  bitrate: 100,
  audio: { channels: 2 },
  vr180: { ok: true },
  ...rest,
})
const after = (args, flag) => args[args.indexOf(flag) + 1]

describe('ffmpeg arguments', () => {
  const format = outputFormat([
    { probe: probe({ width: 5760, height: 2880, bitrate: 900 }) },
    { probe: probe() },
  ])
  const clips = [
    { path: 'a.mp4', startFrame: 60, frames: 90, probe: probe() },
    { path: 'b.mp4', startFrame: 0, frames: 90, probe: probe({ audio: null }) },
  ]

  test('the output takes the largest picture and the highest bitrate', () => {
    expect(format).toMatchObject({ width: 7680, height: 3840, bitrate: 900 })
  })

  test('a part starts half a frame before its first frame', () => {
    const body = { kind: 'body', clip: 0, offset: 30, frames: 30, fadeOut: 0 }
    const args = segmentArgs(body, clips, format, '')
    expect(Number(after(args, '-ss'))).toBeCloseTo(89.5 / 30, 5)
    expect(after(args, '-frames:v')).toBe('30')
  })

  test('the vignette is laid over a crossfade as the third input', () => {
    const part = { kind: 'transition', clip: 0, offset: 60, frames: 30 }
    const args = segmentArgs(part, clips, format, 'mask.png')
    const inputs = args.filter((_, i) => args[i - 1] === '-i')
    expect(inputs).toEqual(['a.mp4', 'b.mp4', 'mask.png'])
    expect(after(args, '-filter_complex')).toContain('[2:v:0]scale=7680:3840')
  })

  test('sound is as long as the picture, and a silent clip gets silence', () => {
    const plan = planTimeline([90, 90], {
      fps: 30,
      crossfadeSec: 1,
      fadeOutSec: 1,
    })
    const args = audioArgs(clips, plan, 30)
    const graph = after(args, '-filter_complex')
    expect(args).toContain('anullsrc=r=48000:cl=stereo')
    expect(graph).toContain('atrim=end_sample=144000')
    expect(graph).toContain('acrossfade=ns=48000')
    // 150 frames in total: the last second starts at frame 120.
    expect(graph).toContain('afade=t=out:ss=192000:ns=48000')
  })
})

/** The smallest MP4 that has a video track. */
const box = (type, ...payload) => {
  const body = Buffer.concat(payload)
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length + 8)
  head.write(type, 4, 'latin1')
  return Buffer.concat([head, body])
}
const nest = (types, inner) =>
  types.reduceRight((child, type) => box(type, child), inner)
const mp4 = Buffer.concat([
  box('mdat', Buffer.from('media')),
  nest(
    ['moov', 'trak', 'mdia', 'minf', 'stbl'],
    box('stsd', Buffer.alloc(8), box('hvc1', Buffer.alloc(78))),
  ),
])

describe('render endpoint', () => {
  let folder
  let jobs
  let app
  let project
  let settings
  let ran
  let onRun
  let joinedDuration
  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'vr180-render-'))
    ran = []
    onRun = () => {}
    joinedDuration = 19
    settings = { crossfadeSec: 1, fadeOutSec: 1, vignetteMask: '' }
    project = {
      name: 'Trip',
      date: '2025-09-07',
      folder,
      clips: ['a', 'b'].map((id) => ({
        id,
        file: `${id}.mp4`,
        missing: false,
        probe: probe(),
      })),
      edit: {
        clips: ['b', 'a'].map((clipId) => ({
          clipId,
          keep: true,
          start: 0,
          end: null,
        })),
      },
      outputs: [],
    }
    jobs = createJobService({ publish: () => {} })
    const service = createRenderService({
      projects: {
        get: async () => project,
        read: async () => ({ folder, project }),
        update: async (_id, change) => change(project),
      },
      jobs,
      media: {
        probe: async () => probe({ durationSec: joinedDuration }),
      },
      hasEncoder: async () => true,
      runFfmpeg: async ({ args }) => {
        ran.push(args)
        await onRun(args)
        fs.writeFileSync(args.at(-1), mp4)
      },
      getSettings: () => settings,
    })
    app = express().use(createRenderRouter({ service }))
  })
  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }))

  const start = () => request(app).post('/api/projects/p/render')
  async function finished(jobId) {
    await vi.waitFor(() => expect(jobs.get(jobId).status).not.toBe('running'))
    return jobs.get(jobId)
  }

  test('renders in edit order, records the video, serves it and cleans up', async () => {
    const job = await finished((await start()).body.jobId)
    expect(job.error).toBeNull()
    // Two bodies, one crossfade, the sound, and the join.
    expect(ran).toHaveLength(5)
    expect(after(ran[0], '-i')).toBe(path.join(folder, 'b.mp4'))
    expect(project.outputs).toMatchObject([
      { file: 'output/2025-09-07 Trip.mp4', durationSec: 19 },
    ])
    expect(fs.existsSync(path.join(folder, '.render'))).toBe(false)
    const url = `/api/projects/p/outputs/${project.outputs[0].id}/video`
    expect((await request(app).get(url)).headers['content-type']).toBe(
      'video/mp4',
    )
  })

  test('a second render does not overwrite the first', async () => {
    await finished((await start()).body.jobId)
    await finished((await start()).body.jobId)
    expect(project.outputs.map((o) => o.file)).toEqual([
      'output/2025-09-07 Trip.mp4',
      'output/2025-09-07 Trip (2).mp4',
    ])
  })

  test('a result of the wrong length fails and leaves no video', async () => {
    joinedDuration = 15
    const job = await finished((await start()).body.jobId)
    expect(job.error).toContain('instead of 19 s')
    expect(project.outputs).toEqual([])
    expect(fs.existsSync(path.join(folder, 'output'))).toBe(false)
  })

  test('cancelling stops the render and cleans up; one runs at a time', async () => {
    let release
    onRun = () => new Promise((resolve) => (release = resolve))
    const { jobId } = (await start()).body
    await vi.waitFor(() => expect(release).toBeDefined())
    expect((await start()).status).toBe(409)
    jobs.cancel(jobId)
    onRun = () => {}
    release()
    expect((await finished(jobId)).status).toBe('cancelled')
    expect(fs.existsSync(path.join(folder, '.render'))).toBe(false)
    expect(project.outputs).toEqual([])
  })

  test.each([
    [
      'nothing is kept',
      () => project.edit.clips.forEach((c) => (c.keep = false)),
      'Keep at least one',
    ],
    [
      'a kept clip is missing',
      () => (project.clips[0].missing = true),
      'missing or unreadable',
    ],
    [
      'the vignette mask is gone',
      () => (settings.vignetteMask = '/nope.png'),
      'vignette',
    ],
  ])('answers 400 when %s', async (_name, breakIt, message) => {
    breakIt()
    const res = await start()
    expect(res.status).toBe(400)
    expect(res.body.error).toContain(message)
    expect(ran).toEqual([])
  })

  test('a dropped clip may be missing', async () => {
    project.clips[0].missing = true
    project.edit.clips[1].keep = false
    joinedDuration = 10
    expect((await finished((await start()).body.jobId)).status).toBe('complete')
  })
})
