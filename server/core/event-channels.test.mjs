import { describe, test, expect, vi } from 'vitest'

vi.mock('./logger.mjs', () => ({ log: vi.fn() }))

const { createEventChannels } = await import('./event-channels.mjs')
const { log } = await import('./logger.mjs')

/** A connection that records the envelopes written to it. */
function recorder() {
  const frames = []
  return {
    frames,
    write: (frame) => frames.push(frame),
    envelopes: () =>
      frames.map((f) => JSON.parse(f.replace(/^data: /, '').trim())),
  }
}

describe('createEventChannels', () => {
  test('a subscribed connection receives the snapshot, then a published event', () => {
    const registry = createEventChannels()
    registry.registerChannel('queue', {
      snapshot: () => [{ event: 'queue:updated', data: { state: 'idle' } }],
    })
    const conn = recorder()
    registry.addConnection('c1', conn)

    registry.subscribe('c1', ['queue'])
    registry.publish('queue', 'queue:task-started', { taskId: 't1' })

    expect(conn.envelopes()).toEqual([
      { channel: 'queue', event: 'queue:updated', data: { state: 'idle' } },
      { channel: 'queue', event: 'queue:task-started', data: { taskId: 't1' } },
    ])
  })

  test('a connection not subscribed to the channel receives neither snapshot nor events', () => {
    const registry = createEventChannels()
    registry.registerChannel('queue', {
      snapshot: () => [{ event: 'queue:updated', data: {} }],
    })
    registry.registerChannel('memory', { snapshot: () => [] })
    const conn = recorder()
    registry.addConnection('c1', conn)
    registry.subscribe('c1', ['memory'])

    registry.publish('queue', 'queue:updated', { state: 'running' })

    expect(conn.frames).toEqual([])
  })

  test('resend writes the snapshot again for a subscribed channel and skips an unsubscribed one', () => {
    const registry = createEventChannels()
    let state = 'idle'
    registry.registerChannel('queue', {
      snapshot: () => [{ event: 'queue:updated', data: { state } }],
    })
    registry.registerChannel('memory', {
      snapshot: () => [{ event: 'memory', data: { total: 1 } }],
    })
    const conn = recorder()
    registry.addConnection('c1', conn)
    registry.subscribe('c1', ['queue'])
    state = 'running'

    registry.resend('c1', ['queue', 'memory'])

    expect(conn.envelopes()).toEqual([
      { channel: 'queue', event: 'queue:updated', data: { state: 'idle' } },
      { channel: 'queue', event: 'queue:updated', data: { state: 'running' } },
    ])
  })

  test('an unsubscribed connection stops receiving events', () => {
    const registry = createEventChannels()
    registry.registerChannel('memory', { snapshot: () => [] })
    const conn = recorder()
    registry.addConnection('c1', conn)
    registry.subscribe('c1', ['memory'])
    registry.publish('memory', 'memory', { n: 1 })
    registry.unsubscribe('c1', ['memory'])
    registry.publish('memory', 'memory', { n: 2 })

    expect(conn.envelopes().map((e) => e.data)).toEqual([{ n: 1 }])
  })

  test('a prefix channel resolves its snapshot by the full name', () => {
    const registry = createEventChannels()
    const snapshot = vi.fn((name) => [
      { event: 'complete', data: { taskId: name.slice('progress:'.length) } },
    ])
    registry.registerChannelPrefix('progress:', { snapshot })
    const conn = recorder()
    registry.addConnection('c1', conn)

    registry.subscribe('c1', ['progress:abc'])
    registry.publish('progress:abc', 'progress', { percentage: 50 })
    registry.publish('progress:other', 'progress', { percentage: 10 })

    expect(snapshot).toHaveBeenCalledWith('progress:abc')
    expect(conn.envelopes()).toEqual([
      { channel: 'progress:abc', event: 'complete', data: { taskId: 'abc' } },
      { channel: 'progress:abc', event: 'progress', data: { percentage: 50 } },
    ])
  })

  test('an unknown channel is ignored with a warning', () => {
    const registry = createEventChannels()
    const conn = recorder()
    registry.addConnection('c1', conn)

    expect(registry.subscribe('c1', ['nope'])).toEqual([])
    expect(registry.getChannels('c1')).toEqual([])
    expect(log).toHaveBeenCalledWith(
      'events',
      'warn',
      expect.stringContaining('nope'),
    )
  })

  test('a write that throws drops that connection without throwing out of publish', () => {
    const registry = createEventChannels()
    registry.registerChannel('memory', { snapshot: () => [] })
    const good = recorder()
    registry.addConnection('broken', {
      write: () => {
        throw new Error('socket closed')
      },
    })
    registry.addConnection('good', good)
    registry.subscribe('broken', ['memory'])
    registry.subscribe('good', ['memory'])

    expect(() => registry.publish('memory', 'memory', { n: 1 })).not.toThrow()
    expect(registry.hasConnection('broken')).toBe(false)
    expect(good.envelopes()).toHaveLength(1)
  })
})
