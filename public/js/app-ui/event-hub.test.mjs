import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { BroadcastChannel as NodeBroadcastChannel } from 'node:worker_threads'
import { createEventHub } from './event-hub.mjs'

/** EventSource stand-in: tests drive frames, errors and readyState by hand. */
class FakeEventSource {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSED = 2
  static instances = []
  constructor(url) {
    this.url = url
    this.readyState = FakeEventSource.OPEN
    this.listeners = {}
    this.onerror = null
    this.closed = false
    FakeEventSource.instances.push(this)
  }
  addEventListener(type, fn) {
    ;(this.listeners[type] ||= []).push(fn)
  }
  close() {
    this.closed = true
    this.readyState = FakeEventSource.CLOSED
  }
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
  fail(readyState) {
    this.readyState = readyState
    this.onerror?.({})
  }
}

let fetchImpl
let hub

/** The JSON bodies POSTed so far, in order. */
const postedBodies = () =>
  fetchImpl.mock.calls.map(([url, init]) => ({
    url,
    body: JSON.parse(init.body),
  }))

/** Let the hub's serialized POST chain run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  FakeEventSource.instances = []
  fetchImpl = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({}),
  }))
  // Per-tab mode: no Web Locks.
  hub = createEventHub({
    EventSourceImpl: FakeEventSource,
    fetchImpl,
    reconnectDelayMs: 1000,
    locks: null,
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('createEventHub (per-tab mode)', () => {
  test('opens nothing until the first subscribe', () => {
    expect(FakeEventSource.instances).toHaveLength(0)
    hub.subscribe('queue', 'queue:updated', () => {})
    expect(FakeEventSource.instances).toHaveLength(1)
    expect(FakeEventSource.instances[0].url).toBe('/api/events?channels=queue')
  })

  test('two subscribers to different channels share exactly one EventSource', async () => {
    hub.subscribe('queue', 'queue:updated', () => {})
    const es = FakeEventSource.instances[0]
    es.hello('conn-1')
    hub.subscribe('memory', 'memory', () => {})
    await flush()

    expect(FakeEventSource.instances).toHaveLength(1)
    expect(postedBodies()).toEqual([
      { url: '/api/events/conn-1/channels', body: { add: ['memory'] } },
    ])
  })

  test('a channel added before the hello is POSTed once the connection id arrives', async () => {
    hub.subscribe('queue', 'queue:updated', () => {})
    hub.subscribe('memory', 'memory', () => {})
    expect(fetchImpl).not.toHaveBeenCalled()

    FakeEventSource.instances[0].hello('conn-1')
    await flush()
    expect(postedBodies()).toEqual([
      { url: '/api/events/conn-1/channels', body: { add: ['memory'] } },
    ])
  })

  test('a newcomer on an already-open channel asks the server to resend its snapshot', async () => {
    hub.subscribe('progress:t1', 'progress', () => {})
    FakeEventSource.instances[0].hello('conn-1')
    await flush()

    hub.subscribe('progress:t1', 'complete', () => {})
    await flush()

    expect(postedBodies()).toEqual([
      { url: '/api/events/conn-1/channels', body: { resend: ['progress:t1'] } },
    ])
  })

  test('several events subscribed on a new channel in one go cause no resend', async () => {
    hub.subscribe('queue', 'queue:updated', () => {})
    const es = FakeEventSource.instances[0]
    es.hello('conn-1')
    await flush()

    hub.subscribe('memory', 'memory', () => {})
    hub.subscribe('memory', 'memory:peak', () => {})
    await flush()

    expect(postedBodies()).toEqual([
      { url: '/api/events/conn-1/channels', body: { add: ['memory'] } },
    ])
  })

  test('a handler receives only its own channel and event', () => {
    const onUpdated = vi.fn()
    const onMemory = vi.fn()
    hub.subscribe('queue', 'queue:updated', onUpdated)
    hub.subscribe('memory', 'memory', onMemory)
    const es = FakeEventSource.instances[0]
    es.hello('conn-1')

    es.envelope('queue', 'queue:updated', { state: 'idle' })
    es.envelope('queue', 'queue:task-started', { taskId: 't1' })
    es.envelope('memory', 'queue:updated', { wrong: true })

    expect(onUpdated).toHaveBeenCalledTimes(1)
    expect(onUpdated).toHaveBeenCalledWith({ state: 'idle' })
    expect(onMemory).not.toHaveBeenCalled()
  })

  test("the last unsubscribe of a channel POSTs remove; another channel's subscriber keeps the stream open", async () => {
    hub.subscribe('queue', 'queue:updated', () => {})
    const offA = hub.subscribe('memory', 'memory', () => {})
    const offB = hub.subscribe('memory', 'memory', () => {})
    const es = FakeEventSource.instances[0]
    es.hello('conn-1')
    await flush()
    fetchImpl.mockClear() // the hello's add of `memory`

    offA()
    await flush()
    expect(fetchImpl).not.toHaveBeenCalled()

    offB()
    await flush()
    expect(postedBodies()).toEqual([
      { url: '/api/events/conn-1/channels', body: { remove: ['memory'] } },
    ])
    expect(es.closed).toBe(false)
  })

  test('the stream closes when no subscribers are left', () => {
    const off = hub.subscribe('queue', 'queue:updated', () => {})
    const es = FakeEventSource.instances[0]
    es.hello('conn-1')
    off()
    expect(es.closed).toBe(true)
    expect(hub.isConnected()).toBe(false)
  })

  test('onConnect fires on open and on a browser auto-reconnect', () => {
    const onConnect = vi.fn()
    hub.onConnect(onConnect)
    hub.subscribe('queue', 'queue:updated', () => {})
    const es = FakeEventSource.instances[0]

    es.hello('conn-1')
    expect(onConnect).toHaveBeenCalledTimes(1)
    expect(hub.isConnected()).toBe(true)

    es.fail(FakeEventSource.CONNECTING)
    expect(hub.isConnected()).toBe(false)
    expect(es.closed).toBe(false)
    es.readyState = FakeEventSource.OPEN
    es.hello('conn-2')

    expect(onConnect).toHaveBeenCalledTimes(2)
    expect(FakeEventSource.instances).toHaveLength(1)
  })

  test('after CLOSED it reopens with the full channel union and fires onConnect again', async () => {
    vi.useFakeTimers()
    const onConnect = vi.fn()
    hub.onConnect(onConnect)
    hub.subscribe('queue', 'queue:updated', () => {})
    const first = FakeEventSource.instances[0]
    first.hello('conn-1')
    hub.subscribe('memory', 'memory', () => {})

    first.fail(FakeEventSource.CLOSED)
    expect(first.closed).toBe(true)
    vi.advanceTimersByTime(1000)

    expect(FakeEventSource.instances).toHaveLength(2)
    const second = FakeEventSource.instances[1]
    expect(second.url).toBe('/api/events?channels=queue,memory')
    second.hello('conn-2')
    expect(onConnect).toHaveBeenCalledTimes(2)
  })

  test('after an auto-reconnect, channels added since the stream opened are POSTed to the new connection', async () => {
    hub.subscribe('queue', 'queue:updated', () => {})
    const es = FakeEventSource.instances[0]
    es.hello('conn-1')
    hub.subscribe('memory', 'memory', () => {})
    await flush()

    es.fail(FakeEventSource.CONNECTING)
    es.readyState = FakeEventSource.OPEN
    es.hello('conn-2')
    await flush()

    expect(postedBodies()).toEqual([
      { url: '/api/events/conn-1/channels', body: { add: ['memory'] } },
      { url: '/api/events/conn-2/channels', body: { add: ['memory'] } },
    ])
  })

  test('onHeartbeat fires on each stream heartbeat', () => {
    const onHeartbeat = vi.fn()
    hub.onHeartbeat(onHeartbeat)
    hub.subscribe('queue', 'queue:updated', () => {})
    FakeEventSource.instances[0].heartbeat()
    expect(onHeartbeat).toHaveBeenCalledTimes(1)
  })
})

/**
 * Web Locks stand-in: one holder at a time, waiters queued in request order,
 * the lock released when the holder's callback promise settles. A waiter's
 * `signal` aborts it with an AbortError.
 */
class FakeLocks {
  constructor() {
    this.held = false
    this.queue = []
  }
  request(name, options, callback) {
    if (typeof options === 'function') {
      callback = options
      options = {}
    }
    return new Promise((resolve, reject) => {
      const waiter = { name, callback, resolve, reject }
      options.signal?.addEventListener('abort', () => {
        const i = this.queue.indexOf(waiter)
        if (i === -1) return
        this.queue.splice(i, 1)
        const err = new Error('aborted')
        err.name = 'AbortError'
        reject(err)
      })
      this.queue.push(waiter)
      this.pump()
    })
  }
  pump() {
    if (this.held || this.queue.length === 0) return
    const waiter = this.queue.shift()
    this.held = true
    Promise.resolve()
      .then(() => waiter.callback({ name: waiter.name }))
      .then(waiter.resolve, waiter.reject)
      .finally(() => {
        this.held = false
        this.pump()
      })
  }
}

describe('createEventHub (leader mode)', () => {
  let locks
  let BroadcastChannelImpl
  let pages
  let channelSeq = 0

  /** A hub standing in for one browser tab; `close()` fires its pagehide. */
  function tab(tabId) {
    const page = new EventTarget()
    pages.push(page)
    const tabHub = createEventHub({
      EventSourceImpl: FakeEventSource,
      fetchImpl,
      reconnectDelayMs: 1000,
      locks,
      BroadcastChannelImpl,
      tabId,
      pageTarget: page,
      needsIntervalMs: 60000,
      needsTimeoutMs: 180000,
    })
    return {
      ...tabHub,
      close: () => page.dispatchEvent(new Event('pagehide')),
    }
  }

  /** Let lock grants and BroadcastChannel deliveries settle. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30))

  beforeEach(() => {
    locks = new FakeLocks()
    // Node's real BroadcastChannel, on a name private to this test.
    const name = `vr180-events-test-${process.pid}-${++channelSeq}`
    BroadcastChannelImpl = class extends NodeBroadcastChannel {
      constructor() {
        super(name)
      }
    }
    pages = []
  })

  afterEach(() => {
    for (const page of pages) page.dispatchEvent(new Event('pagehide'))
  })

  test('two tabs sharing one lock open exactly one EventSource', async () => {
    const a = tab('tab-a')
    const b = tab('tab-b')
    a.subscribe('queue', 'queue:updated', () => {})
    b.subscribe('queue', 'queue:updated', () => {})

    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    await settle()
    expect(FakeEventSource.instances).toHaveLength(1)
    expect(FakeEventSource.instances[0].url).toBe('/api/events?channels=queue')
  })

  test('when the leader tab goes away, the other tab takes over with the union it needs', async () => {
    const a = tab('tab-a')
    const b = tab('tab-b')
    a.subscribe('queue', 'queue:updated', () => {})
    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    const onConnect = vi.fn()
    b.onConnect(onConnect)
    b.subscribe('memory', 'memory', () => {})
    await settle()

    a.close()
    expect(FakeEventSource.instances[0].closed).toBe(true)
    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(2))
    const second = FakeEventSource.instances[1]
    expect(second.url).toBe('/api/events?channels=memory')
    second.hello('conn-2')
    expect(onConnect).toHaveBeenCalledTimes(1)
    expect(b.isConnected()).toBe(true)
  })

  test('without navigator.locks each tab opens its own stream', () => {
    const deps = {
      EventSourceImpl: FakeEventSource,
      fetchImpl,
      locks: null,
      BroadcastChannelImpl,
    }
    createEventHub(deps).subscribe('queue', 'queue:updated', () => {})
    createEventHub(deps).subscribe('queue', 'queue:updated', () => {})
    expect(FakeEventSource.instances).toHaveLength(2)
  })

  test("a follower's needs add its channel to the leader's stream, and its bye removes it", async () => {
    const a = tab('tab-a')
    const b = tab('tab-b')
    a.subscribe('queue', 'queue:updated', () => {})
    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    FakeEventSource.instances[0].hello('conn-1')

    b.subscribe('memory', 'memory', () => {})
    await vi.waitFor(() =>
      expect(postedBodies()).toEqual([
        { url: '/api/events/conn-1/channels', body: { add: ['memory'] } },
      ]),
    )

    b.close()
    await vi.waitFor(() =>
      expect(postedBodies()).toEqual([
        { url: '/api/events/conn-1/channels', body: { add: ['memory'] } },
        { url: '/api/events/conn-1/channels', body: { remove: ['memory'] } },
      ]),
    )
  })

  test("a follower's handler receives an event the leader's stream delivered, and its onConnect fires on the leader's hello", async () => {
    const a = tab('tab-a')
    const b = tab('tab-b')
    const onLeader = vi.fn()
    const onFollower = vi.fn()
    const onFollowerConnect = vi.fn()
    a.subscribe('queue', 'queue:updated', onLeader)
    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    b.onConnect(onFollowerConnect)
    b.subscribe('queue', 'queue:updated', onFollower)
    await settle()

    const es = FakeEventSource.instances[0]
    es.hello('conn-1')
    es.envelope('queue', 'queue:updated', { state: 'running' })
    es.envelope('queue', 'queue:task-started', { taskId: 't1' })

    expect(onLeader).toHaveBeenCalledWith({ state: 'running' })
    await vi.waitFor(() =>
      expect(onFollower).toHaveBeenCalledWith({ state: 'running' }),
    )
    expect(onFollower).toHaveBeenCalledTimes(1)
    expect(onFollowerConnect).toHaveBeenCalledTimes(1)
    expect(b.isConnected()).toBe(true)
  })

  test('a follower newly needing a channel the leader already has open makes the leader POST resend', async () => {
    const a = tab('tab-a')
    const b = tab('tab-b')
    a.subscribe('memory', 'memory', () => {})
    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    FakeEventSource.instances[0].hello('conn-1')
    await settle()

    b.subscribe('memory', 'memory', () => {})
    await vi.waitFor(() =>
      expect(postedBodies()).toEqual([
        { url: '/api/events/conn-1/channels', body: { resend: ['memory'] } },
      ]),
    )
  })

  test("a follower's own late subscriber on an open channel makes the leader POST resend", async () => {
    const a = tab('tab-a')
    const b = tab('tab-b')
    a.subscribe('queue', 'queue:updated', () => {})
    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    FakeEventSource.instances[0].hello('conn-1')
    b.subscribe('progress:t1', 'progress', () => {})
    await vi.waitFor(() =>
      expect(postedBodies()).toEqual([
        { url: '/api/events/conn-1/channels', body: { add: ['progress:t1'] } },
      ]),
    )

    b.subscribe('progress:t1', 'complete', () => {})
    await vi.waitFor(() =>
      expect(postedBodies()).toEqual([
        { url: '/api/events/conn-1/channels', body: { add: ['progress:t1'] } },
        {
          url: '/api/events/conn-1/channels',
          body: { resend: ['progress:t1'] },
        },
      ]),
    )
  })

  test('a leader subscriber joining a channel only a follower had open gets a resend', async () => {
    const a = tab('tab-a')
    const b = tab('tab-b')
    a.subscribe('queue', 'queue:updated', () => {})
    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    FakeEventSource.instances[0].hello('conn-1')
    b.subscribe('memory', 'memory', () => {})
    await vi.waitFor(() => expect(postedBodies()).toHaveLength(1))

    a.subscribe('memory', 'memory', () => {})
    await vi.waitFor(() =>
      expect(postedBodies()).toEqual([
        { url: '/api/events/conn-1/channels', body: { add: ['memory'] } },
        { url: '/api/events/conn-1/channels', body: { resend: ['memory'] } },
      ]),
    )
  })

  test('a tab silent for longer than the needs timeout is dropped by the leader', async () => {
    const page = new EventTarget()
    pages.push(page)
    const leader = createEventHub({
      EventSourceImpl: FakeEventSource,
      fetchImpl,
      locks,
      BroadcastChannelImpl,
      tabId: 'tab-a',
      pageTarget: page,
      needsIntervalMs: 20,
      needsTimeoutMs: 60,
    })
    leader.subscribe('queue', 'queue:updated', () => {})
    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1))
    FakeEventSource.instances[0].hello('conn-1')

    // A tab that announced once and then went quiet without a bye.
    const ghost = new BroadcastChannelImpl()
    ghost.postMessage({ type: 'needs', tabId: 'ghost', channels: ['memory'] })
    ghost.close()

    await vi.waitFor(() =>
      expect(postedBodies()).toEqual([
        { url: '/api/events/conn-1/channels', body: { add: ['memory'] } },
        { url: '/api/events/conn-1/channels', body: { remove: ['memory'] } },
      ]),
    )
  })
})
