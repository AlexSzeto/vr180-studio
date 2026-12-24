/**
 * event-hub.mjs – the browser's single `/api/events` stream.
 *
 * Browsers cap HTTP/1.1 at six connections per host, shared by every tab,
 * and each long-lived SSE stream holds one. So every live-update stream
 * goes through this hub instead of its own
 * `EventSource`: features subscribe to a **channel** (`jobs`,
 * `progress:<taskId>`) and an event name, and
 * the hub delivers matching events.
 *
 * Wire format: every frame is a default SSE `message` whose data is the
 * **envelope** `{ channel, event, data }`. The first frame of every
 * (re)connect is `{ channel: 'events', event: 'hello', data: { connectionId } }`,
 * followed by each subscribed channel's snapshot, so a reconnect re-syncs
 * every subscriber with no REST re-fetch. The heartbeat is a named
 * `heartbeat` event.
 *
 * **Leader mode** (where `navigator.locks` and `BroadcastChannel` exist):
 * one stream for the whole browser. Every tab that subscribes requests the
 * `vr180-events` Web Lock; the holder is the **leader**, which opens the
 * one `EventSource('/api/events?channels=…')` for the union of what every tab
 * needs and relays each envelope to the others over
 * `BroadcastChannel('vr180-events')` (`{ type: 'event', envelope }`, plus
 * `connected` on each hello and `heartbeat`). Every other tab is a
 * **follower**: it opens no stream and tells the leader which channels it
 * needs with a **needs announcement** (`{ type: 'needs', tabId, channels }`)
 * on every change, every `needsIntervalMs`, and in answer to a new leader's
 * `who`; it says `bye` on `pagehide`. The leader drops a tab silent for
 * `needsTimeoutMs`. When the leader tab goes away the lock passes to a
 * waiting tab, which opens the stream for the union it has collected; the
 * snapshot-first rule re-syncs every tab.
 *
 * **Per-tab mode** (the fallback where either API is missing, e.g. an
 * insecure context such as a phone on a LAN IP): each tab opens its own
 * stream for its own subscribers.
 *
 * In both modes the stream is lazy — nothing opens until the first
 * subscribe — and closes when nothing is needed. A channel needed after the
 * stream is open is added with `POST /api/events/:connectionId/channels { add }`,
 * and one no longer needed is removed the same way. A subscriber joining a
 * channel that is already open gets its snapshot through `{ resend }`.
 *
 * @module app-ui/event-hub
 */
import { log } from '../custom-ui/logger.mjs'
import { getClientId } from './client-id.mjs'

const EVENTS_URL = '/api/events'
const RECONNECT_DELAY_MS = 5000
const HELLO_CHANNEL = 'events'
const LOCK_NAME = 'vr180-events'
const BROADCAST_NAME = 'vr180-events'
const NEEDS_INTERVAL_MS = 5000
// A closing tab says `bye` on `pagehide`, so this is only the backstop for a
// tab that vanished without one. It must outlast Chrome's intensive throttling
// of background tabs, which runs a hidden tab's timers about once a minute:
// any shorter and a background Editor would lose its `progress:<taskId>`
// subscription between two announcements and miss its task's completion.
const NEEDS_TIMEOUT_MS = 180000

/**
 * Build an event hub. The app uses the `eventHub` singleton below; tests
 * build their own with fakes.
 *
 * @param {object} [deps]
 * @param {Function} [deps.EventSourceImpl] - defaults to the global `EventSource`, read at open time
 * @param {Function} [deps.fetchImpl] - defaults to the global `fetch`, read at call time
 * @param {number} [deps.reconnectDelayMs] - delay before reopening a CLOSED stream
 * @param {{ request: Function }|null} [deps.locks] - defaults to `navigator.locks`, read at the first subscribe; `null` forces per-tab mode
 * @param {Function|null} [deps.BroadcastChannelImpl] - defaults to the global `BroadcastChannel`, read at the first subscribe; `null` forces per-tab mode
 * @param {string} [deps.tabId] - this tab's id in needs announcements; defaults to `getClientId()` plus a per-page suffix
 * @param {EventTarget} [deps.pageTarget] - where `pagehide`/`pageshow` are heard; defaults to `globalThis`
 * @param {number} [deps.needsIntervalMs] - how often a follower repeats its needs announcement
 * @param {number} [deps.needsTimeoutMs] - how long the leader keeps a silent tab's needs
 */
export function createEventHub({
  EventSourceImpl,
  fetchImpl,
  reconnectDelayMs = RECONNECT_DELAY_MS,
  locks,
  BroadcastChannelImpl,
  tabId,
  pageTarget,
  needsIntervalMs = NEEDS_INTERVAL_MS,
  needsTimeoutMs = NEEDS_TIMEOUT_MS,
} = {}) {
  /** @type {Map<string, Set<{ event: string, handler: Function }>>} channel → this tab's subscriptions */
  const subscriptions = new Map()
  const connectListeners = new Set()
  const heartbeatListeners = new Set()

  // ── Stream state (per-tab mode, or the leader) ──────────────────────────
  let source = null
  /** Channels named in the open stream's URL; the server re-subscribes these on every browser auto-reconnect. */
  let sourceChannels = []
  let connectionId = null
  /** What we believe the server connection is subscribed to. */
  let serverChannels = new Set()
  let connected = false
  let reconnectTimer = null
  /** POSTs run one at a time so an add and a later remove cannot cross. */
  let postChain = Promise.resolve()
  /**
   * Channels opened in the current task. A manager subscribing several events
   * on one channel in a row gets the single snapshot its add brings, not a
   * resend per event.
   */
  const openedThisTick = new Set()
  /** Already-open channels a newcomer joined; resent together once per task. */
  const pendingResend = new Set()
  let warnedNoEventSource = false

  // ── Cross-tab state (leader mode) ───────────────────────────────────────
  /** null until the first subscribe decides; then 'per-tab' or 'cross-tab'. */
  let mode = null
  let isLeader = false
  let channel = null
  let myTabId = null
  /** @type {Map<string, { channels: string[], lastSeen: number }>} other tabs' needs */
  const followers = new Map()
  let needsTimer = null
  let needsScheduled = false
  let releaseLock = null
  let lockAbort = null
  /** Channels a follower's newcomer joined; the leader is asked to resend them. */
  const pendingFollowerResend = new Set()
  let pageListenersAttached = false
  let loggedFallback = false

  const getEventSource = () => EventSourceImpl ?? globalThis.EventSource
  const getFetch = () => fetchImpl ?? globalThis.fetch
  const getLocks = () =>
    locks === undefined ? globalThis.navigator?.locks : locks
  const getBroadcastChannel = () =>
    BroadcastChannelImpl === undefined
      ? globalThis.BroadcastChannel
      : BroadcastChannelImpl
  const getPageTarget = () => pageTarget ?? globalThis

  /** Whether this tab owns a stream: always in per-tab mode, only as leader in leader mode. */
  const ownsStream = () => mode === 'per-tab' || isLeader

  /** The channels the stream must carry: this tab's, plus every live follower's when leading. */
  function neededChannels() {
    const needed = new Set(subscriptions.keys())
    if (isLeader) {
      for (const { channels } of followers.values())
        for (const c of channels) needed.add(c)
    }
    return [...needed]
  }

  function safeCall(fn, label) {
    try {
      fn()
    } catch (err) {
      log('event-hub', 'error', `Error in ${label} listener: ${err}`)
    }
  }

  function fireConnect() {
    for (const fn of [...connectListeners]) safeCall(fn, 'onConnect')
  }

  function fireHeartbeat() {
    for (const fn of [...heartbeatListeners]) safeCall(fn, 'onHeartbeat')
  }

  function post(message) {
    if (!channel) return
    try {
      channel.postMessage(message)
    } catch (err) {
      log('event-hub', 'warn', `Relay post failed: ${err}`)
    }
  }

  // ── Stream ──────────────────────────────────────────────────────────────

  function open() {
    const ES = getEventSource()
    if (typeof ES !== 'function') {
      if (!warnedNoEventSource) {
        warnedNoEventSource = true
        log('event-hub', 'warn', 'EventSource unavailable — no live updates')
      }
      return
    }
    sourceChannels = neededChannels()
    const url = `${EVENTS_URL}?channels=${sourceChannels.map(encodeURIComponent).join(',')}`
    log('event-hub', 'info', `Opening ${url}`)
    const es = new ES(url)
    source = es

    es.addEventListener('message', (e) => {
      if (source !== es) return
      handleMessage(e)
    })
    es.addEventListener('heartbeat', () => {
      if (source !== es) return
      fireHeartbeat()
      if (isLeader) post({ type: 'heartbeat' })
    })
    es.onerror = () => {
      if (source !== es) return
      handleError(es, ES)
    }
  }

  function close() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    if (source) {
      log('event-hub', 'info', 'Nothing needed any more — closing /events')
      source.close()
      source = null
    }
    connectionId = null
    serverChannels = new Set()
    sourceChannels = []
    connected = false
  }

  function handleError(es, ES) {
    connected = false
    if (isLeader) post({ type: 'disconnected' })
    const CONNECTING = ES.CONNECTING ?? 0
    if (es.readyState === CONNECTING) {
      // The browser is retrying on its own; the server sends a fresh hello
      // (and the URL's snapshots) when it reconnects.
      log('event-hub', 'info', 'Stream interrupted — browser is reconnecting')
      return
    }
    log('event-hub', 'warn', 'Stream closed — reopening shortly')
    es.close()
    source = null
    connectionId = null
    serverChannels = new Set()
    if (neededChannels().length > 0 && !reconnectTimer) {
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null
        if (!source && ownsStream() && neededChannels().length > 0) open()
      }, reconnectDelayMs)
    }
  }

  function handleMessage(e) {
    let envelope
    try {
      envelope = JSON.parse(e.data)
    } catch (err) {
      log('event-hub', 'error', `Bad envelope: ${err}`)
      return
    }
    const { channel: name, event, data } = envelope ?? {}
    if (name === HELLO_CHANNEL && event === 'hello') {
      handleHello(data?.connectionId)
      return
    }
    if (isLeader) post({ type: 'event', envelope })
    dispatch(envelope)
  }

  /** Hand an envelope to this tab's subscribers of its channel and event. */
  function dispatch(envelope) {
    const { channel: name, event, data } = envelope ?? {}
    const subs = subscriptions.get(name)
    if (!subs) return
    for (const sub of [...subs]) {
      if (sub.event !== event) continue
      try {
        sub.handler(data)
      } catch (err) {
        log(
          'event-hub',
          'error',
          `Error in handler for ${name}/${event}: ${err}`,
        )
      }
    }
  }

  function handleHello(id) {
    connectionId = id ?? null
    connected = true
    // A (re)connect subscribes exactly the URL's channels; anything added or
    // dropped since is reconciled below.
    serverChannels = new Set(sourceChannels)
    reconcile()
    if (isLeader) post({ type: 'connected' })
    fireConnect()
  }

  /** Bring the server connection's channels in line with what is needed. */
  function reconcile() {
    if (!source || !connectionId) return // the hello will reconcile
    const needed = new Set(neededChannels())
    const add = [...needed].filter((c) => !serverChannels.has(c))
    const remove = [...serverChannels].filter((c) => !needed.has(c))
    if (add.length === 0 && remove.length === 0) return
    serverChannels = needed
    const body = {}
    if (add.length) body.add = add
    if (remove.length) body.remove = remove
    const id = connectionId
    postChain = postChain.then(() => postChannels(id, body))
  }

  /** Open, reconcile or close the stream after the needed set changed. */
  function streamNeedsChanged() {
    if (!ownsStream()) return
    if (neededChannels().length === 0) close()
    else if (!source && !reconnectTimer) open()
    else reconcile()
  }

  function markOpened(name) {
    if (openedThisTick.size === 0) queueMicrotask(() => openedThisTick.clear())
    openedThisTick.add(name)
  }

  /**
   * A newcomer joined a channel the stream already carries: ask the server to
   * write its snapshot again, so the newcomer is not left waiting for the next
   * event (or, on `progress:<taskId>`, missing a completion already replayed).
   * Existing subscribers see the snapshot twice, which is harmless — every
   * snapshot is full state or a replay the receivers already coalesce.
   * Before the hello there is nothing to do: the snapshots are still coming.
   * A follower cannot POST (it holds no connection), so it asks the leader.
   */
  function requestResend(name) {
    if (mode === 'cross-tab' && !isLeader) {
      if (pendingFollowerResend.size === 0) {
        queueMicrotask(() => {
          const channels = [...pendingFollowerResend]
          pendingFollowerResend.clear()
          if (channels.length && !isLeader)
            post({ type: 'resend', tabId: myTabId, channels })
        })
      }
      pendingFollowerResend.add(name)
      return
    }
    if (!source || !connectionId || !serverChannels.has(name)) return
    if (pendingResend.size === 0) {
      queueMicrotask(() => {
        const resend = [...pendingResend].filter((c) => serverChannels.has(c))
        pendingResend.clear()
        if (!resend.length || !connectionId) return
        const id = connectionId
        postChain = postChain.then(() => postChannels(id, { resend }))
      })
    }
    pendingResend.add(name)
  }

  async function postChannels(id, body) {
    try {
      const res = await getFetch()(
        `${EVENTS_URL}/${encodeURIComponent(id)}/channels`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      )
      if (!res?.ok) {
        // A 404 means the connection is gone; the next hello reconciles.
        log(
          'event-hub',
          'warn',
          `Channel change ${JSON.stringify(body)} failed: ${res?.status}`,
        )
      }
    } catch (err) {
      log(
        'event-hub',
        'warn',
        `Channel change ${JSON.stringify(body)} failed: ${err}`,
      )
    }
  }

  // ── Leader mode ─────────────────────────────────────────────────────────

  /** Decide the mode at the first subscribe, and (re)join the election. */
  function start() {
    if (mode === 'per-tab') return
    if (mode === 'cross-tab' && channel) return
    const lockManager = getLocks()
    const BC = getBroadcastChannel()
    if (
      typeof lockManager?.request !== 'function' ||
      typeof BC !== 'function'
    ) {
      mode = 'per-tab'
      if (!loggedFallback) {
        loggedFallback = true
        log(
          'event-hub',
          'info',
          'navigator.locks unavailable — one stream per tab',
        )
      }
      return
    }
    mode = 'cross-tab'
    myTabId ??=
      tabId ?? `${getClientId()}:${Math.random().toString(36).slice(2, 10)}`
    channel = new BC(BROADCAST_NAME)
    channel.onmessage = (e) => handleRelay(e.data)
    attachPageListeners()
    needsTimer = setInterval(onNeedsTick, needsIntervalMs)
    // Until the lock is granted this tab is a follower, so it announces now:
    // a leader may already be open.
    scheduleNeeds()

    const abort =
      typeof AbortController === 'function' ? new AbortController() : null
    lockAbort = abort
    const options = abort ? { signal: abort.signal } : {}
    Promise.resolve()
      .then(() =>
        lockManager.request(LOCK_NAME, options, () => {
          if (lockAbort !== abort) return undefined // torn down while waiting
          return new Promise((resolve) => {
            releaseLock = resolve
            becomeLeader()
          })
        }),
      )
      .catch((err) => {
        if (err?.name !== 'AbortError')
          log('event-hub', 'warn', `Leader election failed: ${err}`)
      })
  }

  function becomeLeader() {
    log('event-hub', 'info', 'This tab now leads the /events stream')
    isLeader = true
    connected = false
    pendingFollowerResend.clear()
    sweepFollowers()
    post({ type: 'who' })
    streamNeedsChanged()
  }

  /** Leave the election and drop the stream; on `pagehide`. */
  function stop() {
    if (mode !== 'cross-tab' || !channel) return
    post({ type: 'bye', tabId: myTabId })
    if (isLeader) {
      post({ type: 'disconnected' })
      close()
    }
    isLeader = false
    connected = false
    if (needsTimer) {
      clearInterval(needsTimer)
      needsTimer = null
    }
    lockAbort?.abort()
    lockAbort = null
    releaseLock?.()
    releaseLock = null
    try {
      channel.close()
    } catch {
      // already closed
    }
    channel = null
    followers.clear()
  }

  function attachPageListeners() {
    if (pageListenersAttached) return
    const target = getPageTarget()
    if (typeof target?.addEventListener !== 'function') return
    pageListenersAttached = true
    target.addEventListener('pagehide', () => stop())
    // A page restored from the back/forward cache rejoins the election.
    target.addEventListener('pageshow', (e) => {
      if (e?.persisted && subscriptions.size > 0) start()
    })
  }

  function onNeedsTick() {
    if (isLeader) sweepFollowers()
    else postNeeds()
  }

  function postNeeds() {
    post({ type: 'needs', tabId: myTabId, channels: [...subscriptions.keys()] })
  }

  /** Announce once per task, however many subscriptions changed in it. */
  function scheduleNeeds() {
    if (needsScheduled) return
    needsScheduled = true
    queueMicrotask(() => {
      needsScheduled = false
      if (mode === 'cross-tab' && !isLeader) postNeeds()
    })
  }

  /** Drop tabs not heard from within `needsTimeoutMs`. */
  function sweepFollowers() {
    const cutoff = Date.now() - needsTimeoutMs
    let dropped = false
    for (const [id, entry] of followers) {
      if (entry.lastSeen < cutoff) {
        followers.delete(id)
        dropped = true
      }
    }
    if (dropped && isLeader) streamNeedsChanged()
  }

  function handleRelay(message) {
    if (!message || typeof message !== 'object') return
    switch (message.type) {
      case 'event':
        if (!isLeader) dispatch(message.envelope)
        break
      case 'connected':
        if (!isLeader) {
          connected = true
          fireConnect()
        }
        break
      case 'disconnected':
        if (!isLeader) connected = false
        break
      case 'heartbeat':
        if (!isLeader) fireHeartbeat()
        break
      case 'who':
        if (!isLeader) postNeeds()
        break
      case 'needs':
        handleNeeds(message)
        break
      case 'bye':
        if (followers.delete(message.tabId) && isLeader) streamNeedsChanged()
        break
      case 'resend':
        if (isLeader)
          for (const name of message.channels ?? []) requestResend(name)
        break
    }
  }

  function handleNeeds({ tabId: id, channels }) {
    if (typeof id !== 'string' || !Array.isArray(channels)) return
    const previous = new Set(followers.get(id)?.channels ?? [])
    followers.set(id, { channels: [...channels], lastSeen: Date.now() })
    if (!isLeader) return
    // A tab newly needing a channel the stream already carries gets its
    // snapshot by a resend; one the stream lacks gets it from the add.
    for (const name of channels) {
      if (!previous.has(name) && serverChannels.has(name)) requestResend(name)
    }
    streamNeedsChanged()
  }

  // ── Public API ──────────────────────────────────────────────────────────

  /**
   * Receive `event` on `channel`. Opens the stream (or joins the leader's)
   * on the first subscribe.
   *
   * @param {string} name - e.g. `'queue'`
   * @param {string} event - the event name inside the envelope, e.g. `'queue:updated'`
   * @param {(data: *) => void} handler
   * @returns {() => void} unsubscribe; the last subscriber of a channel stops needing it
   */
  function subscribe(name, event, handler) {
    const entry = { event, handler }
    const isNewChannel = !subscriptions.has(name)
    if (isNewChannel) subscriptions.set(name, new Set())
    subscriptions.get(name).add(entry)
    start()
    if (isNewChannel) {
      markOpened(name)
      if (ownsStream()) {
        // Another tab may already have it open on the leader's stream.
        if (serverChannels.has(name)) requestResend(name)
        streamNeedsChanged()
      } else {
        scheduleNeeds()
      }
    } else if (!openedThisTick.has(name)) {
      requestResend(name)
    }

    let active = true
    return () => {
      if (!active) return
      active = false
      const subs = subscriptions.get(name)
      if (!subs) return
      subs.delete(entry)
      if (subs.size > 0) return
      subscriptions.delete(name)
      if (ownsStream()) streamNeedsChanged()
      else if (mode === 'cross-tab') scheduleNeeds()
    }
  }

  /**
   * Fire `fn` on every (re)connect, when the server's hello arrives (relayed
   * by the leader in leader mode).
   * @param {Function} fn
   * @returns {() => void} unregister
   */
  function onConnect(fn) {
    connectListeners.add(fn)
    return () => connectListeners.delete(fn)
  }

  /**
   * Fire `fn` on every stream heartbeat.
   * @param {Function} fn
   * @returns {() => void} unregister
   */
  function onHeartbeat(fn) {
    heartbeatListeners.add(fn)
    return () => heartbeatListeners.delete(fn)
  }

  /** @returns {boolean} whether the stream is open and has said hello */
  function isConnected() {
    return connected
  }

  return { subscribe, onConnect, onHeartbeat, isConnected }
}

/** The tab's shared hub. */
export const eventHub = createEventHub()
