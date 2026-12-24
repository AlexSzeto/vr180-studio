import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import express from 'express'
import http from 'http'
import request from 'supertest'

vi.mock('../../core/logger.mjs', () => ({ log: vi.fn() }))

const { createEventsRouter } = await import('./router.mjs')
const { createEventChannels } = await import('../../core/event-channels.mjs')

let registry
let app
let server
let port
let streams

beforeEach(async () => {
  registry = createEventChannels()
  registry.registerChannel('queue', {
    snapshot: () => [{ event: 'queue:updated', data: { state: 'idle' } }],
  })
  registry.registerChannel('memory', {
    snapshot: () => [{ event: 'memory', data: { total: 1 } }],
  })
  app = express()
  app.use(express.json())
  app.use(createEventsRouter({ channels: registry }))
  server = app.listen(0)
  port = server.address().port
  streams = []
})

afterEach(async () => {
  for (const s of streams) s.close()
  await new Promise((resolve) => server.close(resolve))
})

/**
 * Open `/api/events` and collect its envelope frames as they arrive.
 * @returns {Promise<{ envelopes: Object[], raw: () => string, waitFor: Function, close: Function }>}
 */
function openStream(query) {
  return new Promise((resolve, reject) => {
    let raw = ''
    const envelopes = []
    const waiters = []
    const req = http.get(`http://127.0.0.1:${port}/api/events?${query}`)
    const stream = {
      envelopes,
      raw: () => raw,
      headers: null,
      close: () => req.destroy(),
      waitFor: (predicate) =>
        new Promise((res) => {
          if (predicate(envelopes)) return res()
          waiters.push({ predicate, res })
        }),
    }
    streams.push(stream)
    req.on('error', () => {})
    req.on('response', (res) => {
      stream.headers = res.headers
      res.on('error', () => {})
      res.on('data', (chunk) => {
        raw += chunk.toString()
        const frames = raw.split('\n\n')
        envelopes.length = 0
        for (const frame of frames) {
          if (frame.startsWith('data: '))
            envelopes.push(JSON.parse(frame.slice('data: '.length)))
        }
        for (const w of [...waiters]) {
          if (w.predicate(envelopes)) {
            waiters.splice(waiters.indexOf(w), 1)
            w.res()
          }
        }
      })
      resolve(stream)
    })
    req.on('error', reject)
  })
}

describe('GET /api/events', () => {
  test('writes hello, then the requested channel snapshot as an envelope', async () => {
    const stream = await openStream('channels=queue')
    await stream.waitFor((e) => e.length >= 2)

    expect(stream.headers['content-type']).toMatch(/text\/event-stream/)
    expect(stream.envelopes[0].channel).toBe('events')
    expect(stream.envelopes[0].event).toBe('hello')
    expect(typeof stream.envelopes[0].data.connectionId).toBe('string')
    expect(stream.envelopes[1]).toEqual({
      channel: 'queue',
      event: 'queue:updated',
      data: { state: 'idle' },
    })
  })

  test('delivers live events published to a subscribed channel', async () => {
    const stream = await openStream('channels=queue')
    await stream.waitFor((e) => e.length >= 2)
    registry.publish('queue', 'queue:task-started', { taskId: 't1' })
    registry.publish('memory', 'memory', { total: 2 })
    await stream.waitFor((e) => e.length >= 3)

    expect(stream.envelopes.slice(2)).toEqual([
      { channel: 'queue', event: 'queue:task-started', data: { taskId: 't1' } },
    ])
  })

  test('sends a named heartbeat event', async () => {
    await new Promise((resolve) => server.close(resolve))
    app = express()
    app.use(createEventsRouter({ channels: registry, heartbeatMs: 10 }))
    server = app.listen(0)
    port = server.address().port

    const stream = await openStream('channels=queue')
    await new Promise((resolve) => {
      const timer = setInterval(() => {
        if (stream.raw().includes('event: heartbeat\ndata: {}\n\n')) {
          clearInterval(timer)
          resolve()
        }
      }, 5)
    })
    expect(stream.raw()).toContain('event: heartbeat\ndata: {}\n\n')
  })
})

describe('POST /api/events/:connectionId/channels', () => {
  test('add writes the snapshot onto the open stream; remove stops later events', async () => {
    const stream = await openStream('channels=queue')
    await stream.waitFor((e) => e.length >= 2)
    const { connectionId } = stream.envelopes[0].data

    const added = await request(app)
      .post(`/api/events/${connectionId}/channels`)
      .send({ add: ['memory'] })
    expect(added.status).toBe(200)
    expect(added.body).toEqual({ channels: ['queue', 'memory'] })
    await stream.waitFor((e) => e.length >= 3)
    expect(stream.envelopes[2]).toEqual({
      channel: 'memory',
      event: 'memory',
      data: { total: 1 },
    })

    const removed = await request(app)
      .post(`/api/events/${connectionId}/channels`)
      .send({ remove: ['memory'] })
    expect(removed.body).toEqual({ channels: ['queue'] })

    registry.publish('memory', 'memory', { total: 99 })
    registry.publish('queue', 'queue:updated', { state: 'running' })
    await stream.waitFor((e) => e.length >= 4)
    expect(stream.envelopes.slice(3)).toEqual([
      { channel: 'queue', event: 'queue:updated', data: { state: 'running' } },
    ])
  })

  test("resend writes an already-subscribed channel's snapshot again", async () => {
    const stream = await openStream('channels=memory')
    await stream.waitFor((e) => e.length >= 2)
    const { connectionId } = stream.envelopes[0].data

    const res = await request(app)
      .post(`/api/events/${connectionId}/channels`)
      .send({ resend: ['memory'] })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ channels: ['memory'] })
    await stream.waitFor((e) => e.length >= 3)
    expect(stream.envelopes[2]).toEqual({
      channel: 'memory',
      event: 'memory',
      data: { total: 1 },
    })
  })

  test('answers 404 for an unknown connection id', async () => {
    const res = await request(app)
      .post('/api/events/no-such-connection/channels')
      .send({ add: ['memory'] })
    expect(res.status).toBe(404)
  })

  test('answers 400 for an invalid body', async () => {
    const stream = await openStream('channels=queue')
    await stream.waitFor((e) => e.length >= 1)
    const { connectionId } = stream.envelopes[0].data

    const res = await request(app)
      .post(`/api/events/${connectionId}/channels`)
      .send({ add: 'memory', extra: true })
    expect(res.status).toBe(400)
    expect(res.body.error).toBeTruthy()
    expect(Array.isArray(res.body.details)).toBe(true)
  })

  test('a closed stream unsubscribes its connection', async () => {
    const stream = await openStream('channels=queue')
    await stream.waitFor((e) => e.length >= 1)
    const { connectionId } = stream.envelopes[0].data
    stream.close()
    await vi.waitFor(() =>
      expect(registry.hasConnection(connectionId)).toBe(false),
    )
  })
})
