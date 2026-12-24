import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest'

// ── Fake EventSource for the event hub's /events stream ──────────────────────

class FakeEventSource {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSED = 2

  constructor(url) {
    this.url = url
    this.readyState = FakeEventSource.OPEN
    this.listeners = {}
    this.onerror = null
    FakeEventSource.instances.push(this)
  }

  addEventListener(type, fn) {
    ;(this.listeners[type] ||= []).push(fn)
  }

  /** Deliver one envelope frame. */
  envelope(channel, event, data) {
    for (const fn of this.listeners.message || [])
      fn({ data: JSON.stringify({ channel, event, data }) })
  }

  hello(connectionId) {
    this.envelope('events', 'hello', { connectionId })
  }

  heartbeat() {
    for (const fn of this.listeners.heartbeat || []) fn({ data: '{}' })
  }

  close() {
    this.readyState = FakeEventSource.CLOSED
  }
}
FakeEventSource.instances = []

const fetchMock = vi.fn(async () => ({ ok: true, status: 200 }))

vi.stubGlobal('EventSource', FakeEventSource)
vi.stubGlobal('fetch', fetchMock)

const { sseManager } = await import('./sse-manager.mjs')

// Coalesced dispatch flushes on a setTimeout(0) macro-task.
const flush = () => new Promise((r) => setTimeout(r, 5))

/** The hub's single open stream. */
const stream = () => FakeEventSource.instances.at(-1)

/** Channel-change bodies the hub POSTed. */
const postedBodies = () =>
  fetchMock.mock.calls
    .filter(([url]) => String(url).startsWith('/api/events/'))
    .map(([url, init]) => ({ url, body: JSON.parse(init.body) }))

describe('SSEManager over the event hub', () => {
  beforeEach(() => {
    FakeEventSource.instances.length = 0
    fetchMock.mockClear()
  })

  afterEach(() => {
    sseManager.unsubscribeAll()
  })

  test('follows the task on its progress:<taskId> channel', async () => {
    const onProgress = vi.fn()
    sseManager.subscribe('task-route', { onProgress })

    expect(FakeEventSource.instances).toHaveLength(1)
    expect(stream().url).toBe('/api/events?channels=progress%3Atask-route')

    stream().hello('conn-1')
    stream().envelope('progress:task-route', 'progress', { percentage: 30 })
    // Another task's channel never reaches this subscription.
    stream().envelope('progress:other', 'progress', { percentage: 99 })
    await flush()

    expect(onProgress).toHaveBeenCalledTimes(1)
    expect(onProgress).toHaveBeenCalledWith({ percentage: 30 })
  })

  test('terminal event prunes earlier progress events in the same batch', async () => {
    const onProgress = vi.fn()
    const onComplete = vi.fn()
    sseManager.subscribe('task-batch', { onProgress, onComplete })
    stream().hello('conn-1')

    stream().envelope('progress:task-batch', 'progress', { percentage: 50 })
    stream().envelope('progress:task-batch', 'complete', {
      taskId: 'task-batch',
      result: { ok: true },
    })
    await flush()

    expect(onProgress).not.toHaveBeenCalled()
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ result: { ok: true } }),
    )
    expect(sseManager.getActiveConnectionCount()).toBe(0)
  })

  test('maps error-event to onError and cancelled to onCancelled', async () => {
    const onError = vi.fn()
    const onCancelled = vi.fn()
    sseManager.subscribe('task-err', { onError })
    sseManager.subscribe('task-cancel', { onCancelled })
    stream().hello('conn-1')

    stream().envelope('progress:task-err', 'error-event', {
      error: { message: 'boom' },
    })
    stream().envelope('progress:task-cancel', 'cancelled', { status: 'x' })
    await flush()

    expect(onError).toHaveBeenCalledWith({ error: { message: 'boom' } })
    expect(onCancelled).toHaveBeenCalledWith({ status: 'x' })
    expect(sseManager.getActiveConnectionCount()).toBe(0)
  })

  test('unsubscribing after completion POSTs remove for progress:<id>', async () => {
    sseManager.subscribe('task-a', { onComplete: vi.fn() })
    stream().hello('conn-1')
    // A second task keeps the stream open, so leaving task-a is a remove
    // rather than closing the whole stream.
    sseManager.subscribe('task-b', {})
    await flush()

    stream().envelope('progress:task-a', 'complete', { result: {} })
    await flush()

    expect(postedBodies()).toEqual([
      {
        url: '/api/events/conn-1/channels',
        body: { add: ['progress:task-b'] },
      },
      {
        url: '/api/events/conn-1/channels',
        body: { remove: ['progress:task-a'] },
      },
    ])
    expect(sseManager.getActiveConnectionCount()).toBe(1)
  })

  test('the last task leaving closes the stream', async () => {
    sseManager.subscribe('task-only', { onComplete: vi.fn() })
    const es = stream()
    es.hello('conn-1')

    es.envelope('progress:task-only', 'complete', { result: {} })
    await flush()

    expect(es.readyState).toBe(FakeEventSource.CLOSED)
  })

  test('keeps the subscription alive through a transient stream error', async () => {
    const onComplete = vi.fn()
    const onError = vi.fn()
    sseManager.subscribe('task-transient', { onComplete, onError })
    const es = stream()
    es.hello('conn-1')

    // Browser auto-reconnect in progress: the hub keeps the stream.
    es.readyState = FakeEventSource.CONNECTING
    es.onerror({})
    await flush()

    expect(onError).not.toHaveBeenCalled()
    expect(sseManager.getActiveConnectionCount()).toBe(1)

    // The reconnect's snapshot replays the buffered terminal event.
    es.readyState = FakeEventSource.OPEN
    es.hello('conn-2')
    es.envelope('progress:task-transient', 'complete', { result: { ok: 1 } })
    await flush()

    expect(onComplete).toHaveBeenCalledWith({ result: { ok: 1 } })
    expect(sseManager.getActiveConnectionCount()).toBe(0)
  })

  test('stream heartbeats reset the inactivity timeout without dispatching to callbacks', async () => {
    vi.useFakeTimers()
    try {
      const onProgress = vi.fn()
      const onComplete = vi.fn()
      const onError = vi.fn()
      // Short timeout so the test exercises expiry without waiting 2 minutes
      sseManager.subscribe(
        'task-heartbeat',
        { onProgress, onComplete, onError },
        1000,
      )
      const es = stream()
      es.hello('conn-1')

      // Heartbeats arrive every 600ms — each inside the 1000ms timeout window,
      // but cumulatively far past it. Without the reset, the timeout would
      // fire and kill the subscription.
      for (let i = 0; i < 5; i++) {
        await vi.advanceTimersByTimeAsync(600)
        es.heartbeat()
      }

      expect(onError).not.toHaveBeenCalled()
      expect(onProgress).not.toHaveBeenCalled() // heartbeat never dispatches
      expect(sseManager.getActiveConnectionCount()).toBe(1)

      // Completion still arrives and dispatches normally after the quiet stretch
      es.envelope('progress:task-heartbeat', 'complete', { result: {} })
      await vi.advanceTimersByTimeAsync(10)
      expect(onComplete).toHaveBeenCalledTimes(1)
      expect(sseManager.getActiveConnectionCount()).toBe(0)

      // Sanity: with no heartbeats, the timeout still fires and errors out
      const onError2 = vi.fn()
      sseManager.subscribe('task-timeout', { onError: onError2 }, 1000)
      await vi.advanceTimersByTimeAsync(1100)
      expect(onError2).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({ message: 'Request timeout' }),
        }),
      )
      expect(sseManager.getActiveConnectionCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
