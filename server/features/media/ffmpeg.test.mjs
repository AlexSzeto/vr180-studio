import { expect, test, vi } from 'vitest'
import { EventEmitter } from 'events'

const spawn = vi.fn()
vi.mock('../../core/child-process.mjs', () => ({ spawn, execFile: vi.fn() }))
const { createEncoderCheck, runFfmpeg } = await import('./ffmpeg.mjs')

function fakeChild() {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.kill = vi.fn(() => child.emit('close', null))
  spawn.mockReturnValueOnce(child)
  return child
}

test('reports frames, including a line split across chunks', async () => {
  const child = fakeChild()
  const frames = []
  const done = runFfmpeg({ args: ['x'], onFrame: (n) => frames.push(n) })
  child.stdout.emit('data', 'frame=10\nfps=3\nfra')
  child.stdout.emit('data', 'me=25\nprogress=end\n')
  child.emit('close', 0)
  await done
  expect(frames).toEqual([10, 25])
})

test('rejects with the last error lines', async () => {
  const child = fakeChild()
  const done = runFfmpeg({ args: ['x'] })
  child.stderr.emit('data', 'No space left on device\n')
  child.emit('close', 1)
  await expect(done).rejects.toThrow('No space left on device')
})

test('an abort kills ffmpeg and rejects', async () => {
  const child = fakeChild()
  const controller = new AbortController()
  const done = runFfmpeg({ args: ['x'], signal: controller.signal })
  controller.abort()
  await expect(done).rejects.toThrow()
  expect(child.kill).toHaveBeenCalled()
})

test('an encoder is tried once, and a failed try means it is unavailable', async () => {
  const run = vi.fn(async () => {
    throw new Error('no device')
  })
  const hasEncoder = createEncoderCheck({ run })
  expect(await hasEncoder('hevc_nvenc')).toBe(false)
  expect(await hasEncoder('hevc_nvenc')).toBe(false)
  expect(run).toHaveBeenCalledTimes(1)
})
