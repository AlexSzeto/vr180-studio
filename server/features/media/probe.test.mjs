import { describe, expect, test, vi } from 'vitest'
import { createProbe, isQoocamRaw } from './probe.mjs'

const stereo = { side_data_type: 'Stereo 3D', type: 'side by side' }
const vr180 = {
  side_data_type: 'Spherical Mapping',
  projection: 'tiled equirectangular',
  bound_left: 3840,
  bound_right: 3839,
}
const file = (video, format = {}) => ({
  streams: [
    {
      codec_type: 'video',
      codec_name: 'hevc',
      width: 7680,
      height: 3840,
      r_frame_rate: '30/1',
      ...video,
    },
  ],
  format: { duration: '22.633333', ...format },
})

function probeOf(json, stat = async () => ({ size: 1, mtimeMs: 1 })) {
  const exec = vi.fn(async () => ({ stdout: JSON.stringify(json) }))
  return { exec, ...createProbe({ exec, stat }) }
}

describe('probe', () => {
  test('a QooCam export is VR180 and keeps its properties', async () => {
    const { probe } = probeOf(
      file(
        { side_data_list: [stereo, vr180] },
        { tags: { creation_time: '2025-09-07T15:55:18.000000Z' } },
      ),
    )
    const result = await probe('a.mp4')
    expect(result.vr180).toEqual({ ok: true })
    expect(result).toMatchObject({
      durationSec: 22.633333,
      fps: 30,
      width: 7680,
      codec: 'hevc',
      creationTime: '2025-09-07T15:55:18.000000Z',
      audio: null,
    })
  })

  test.each([
    ['a raw Q360 file', undefined, 'no stereo/spherical metadata'],
    [
      'a 360 file',
      [stereo, { ...vr180, bound_left: 0, bound_right: 0 }],
      '360 video, not VR180',
    ],
    ['a mono file', [vr180], 'not side-by-side stereo'],
  ])('%s is rejected with a reason', async (_name, side_data_list, reason) => {
    const { probe } = probeOf(file({ side_data_list }))
    expect((await probe('a.mp4')).vr180).toEqual({ ok: false, reason })
  })

  test('caches until the file changes', async () => {
    let mtimeMs = 1
    const { probe, exec } = probeOf(file({}), async () => ({
      size: 1,
      mtimeMs,
    }))
    await probe('a.mp4')
    await probe('a.mp4')
    expect(exec).toHaveBeenCalledTimes(1)
    mtimeMs = 2
    await probe('a.mp4')
    expect(exec).toHaveBeenCalledTimes(2)
  })

  test('tryProbe reports an unreadable file; hasTool reports a missing tool', async () => {
    const { tryProbe, hasTool } = createProbe({
      exec: async () => {
        throw new Error('ENOENT')
      },
      stat: async () => ({ size: 1, mtimeMs: 1 }),
    })
    expect((await tryProbe('x.mp4')).vr180.reason).toBe('unreadable video')
    expect(await hasTool('ffprobe')).toBe(false)
  })
})

test('a QooCam raw is known by its name, shape and lack of metadata', () => {
  const raw = { vr180: { ok: false }, width: 3840, height: 7680 }
  const name = 'Q360_20250907_155518_000001.MP4'
  expect(isQoocamRaw(name, raw)).toBe(true)
  expect(isQoocamRaw('GX010001.MP4', raw)).toBe(false)
  expect(isQoocamRaw(name, { ...raw, height: 1920 })).toBe(false)
  expect(isQoocamRaw(name, { ...raw, vr180: { ok: true } })).toBe(false)
  expect(isQoocamRaw(name, { vr180: { ok: false } })).toBe(false)
})
