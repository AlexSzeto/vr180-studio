import { log } from '../custom-ui/logger.mjs'
import { eventHub } from './event-hub.mjs'

/** Event names on a `progress:<taskId>` channel, mapped to the dispatch type. */
const TASK_EVENTS = [
  ['progress', 'progress'],
  ['complete', 'complete'],
  ['error-event', 'error'],
  ['cancelled', 'cancelled'],
]

/**
 * SSEManager - Manages task progress subscriptions
 *
 * This class provides a centralized way to subscribe to task progress updates from the server.
 * Each task is followed on the event hub's `progress:<taskId>` channel (one shared `/api/events`
 * stream per tab); the hub owns the connection and its reconnects, while this class handles
 * message routing, coalescing, the inactivity timeout, and automatic cleanup.
 */
class SSEManager {
  constructor() {
    // Map of taskId -> { unsubscribers, callbacks, timeoutTimer, timeoutMs, pendingEvents, flushTimer }
    this.activeConnections = new Map()
    // Cached result from the last fetchActiveTasks() call
    this._activeTasksCache = null
  }

  /**
   * Subscribe to progress updates for a specific task
   * @param {string} taskId - Unique identifier for the task
   * @param {Object} callbacks - Callback functions for different events
   * @param {Function} callbacks.onProgress - Called with progress data
   * @param {Function} callbacks.onComplete - Called with completion data
   * @param {Function} callbacks.onError - Called with error data
   * @param {number} timeoutMs - Optional timeout in milliseconds (default: 2 minutes, 4x server's heartbeat response time)
   * @returns {boolean} - True if subscription was successful, false if already subscribed
   */
  subscribe(taskId, callbacks, timeoutMs = 2 * 60 * 1000) {
    // Don't create duplicate subscriptions
    if (this.activeConnections.has(taskId)) {
      log('sse', 'warn', `subscribe: already subscribed to ${taskId}`)
      return false
    }

    // Validate callbacks
    if (!callbacks || typeof callbacks !== 'object') {
      log('sse', 'error', 'subscribe: callbacks object is required')
      return false
    }

    log('sse', 'info', `subscribe: following progress:${taskId}`)

    const unsubscribers = []
    const connection = {
      unsubscribers,
      callbacks: {
        onProgress: callbacks.onProgress || (() => {}),
        onComplete: callbacks.onComplete || (() => {}),
        onError: callbacks.onError || (() => {}),
        onCancelled: callbacks.onCancelled || (() => {}),
      },
      timeoutTimer: null,
      timeoutMs,
      pendingEvents: [],
      flushTimer: null,
    }
    this.activeConnections.set(taskId, connection)

    // Each handler is bound to this subscription's connection object, so a
    // late event for an earlier, already-cleaned-up subscription to the same
    // taskId cannot reach a newer one.
    const channel = `progress:${taskId}`
    for (const [event, type] of TASK_EVENTS) {
      unsubscribers.push(
        eventHub.subscribe(channel, event, (data) => {
          if (this.activeConnections.get(taskId) !== connection) return
          this._handleMessage(taskId, data, type)
        }),
      )
    }

    // Stream liveness heartbeat (every 30s): resets the inactivity timeout so
    // slow-but-alive generations (e.g. long video renders with minutes between
    // progress events) aren't killed by the 2-minute timeout. Not dispatched
    // to callbacks — the timeout only fires on a genuinely dead stream.
    unsubscribers.push(
      eventHub.onHeartbeat(() => {
        if (this.activeConnections.get(taskId) !== connection) return
        this._clearTimeout(taskId)
        this._startTimeout(taskId)
      }),
    )

    // Start timeout timer
    this._startTimeout(taskId)

    return true
  }

  /**
   * Unsubscribe from a task and leave its channel
   * @param {string} taskId - Unique identifier for the task
   */
  unsubscribe(taskId, reason = 'manual') {
    const connection = this.activeConnections.get(taskId)
    if (!connection) {
      return
    }

    log('sse', 'info', `unsubscribe: ${taskId} (reason: ${reason})`)

    // Remove from active connections (which also leaves the hub channel)
    this._cleanup(taskId)
  }

  /**
   * Receive an incoming SSE message, manage the timeout, and queue for coalesced dispatch.
   * @private
   */
  _handleMessage(taskId, data, type) {
    const connection = this.activeConnections.get(taskId)
    if (!connection) {
      log(
        'sse',
        'warn',
        `_handleMessage: connection not in map for ${taskId} (type=${type}) — event dropped`,
      )
      return
    }

    // Clear and restart timeout on each message arrival
    this._clearTimeout(taskId)
    if (type !== 'complete' && type !== 'error' && type !== 'cancelled') {
      this._startTimeout(taskId)
    }

    this._queueEvent(taskId, data, type)
  }

  /**
   * Push an event onto the pending queue and schedule a flush.
   * @private
   */
  _queueEvent(taskId, data, type) {
    const connection = this.activeConnections.get(taskId)
    if (!connection) return
    connection.pendingEvents.push({ type, data })
    this._scheduleFlush(taskId)
  }

  /**
   * Schedule a flush for the next macro-task, if one isn't already pending.
   * @private
   */
  _scheduleFlush(taskId) {
    const connection = this.activeConnections.get(taskId)
    if (!connection || connection.flushTimer !== null) return
    connection.flushTimer = setTimeout(() => this._flushEvents(taskId), 0)
  }

  /**
   * Apply the terminal-pruning rule to pendingEvents and dispatch the survivors.
   *
   * Pruning rule:
   *   - If a terminal (complete/error/cancelled) is present: discard all progress events,
   *     dispatch only the terminal.
   *   - If no terminal: discard all progress events except the last, dispatch that one.
   * @private
   */
  _flushEvents(taskId) {
    const connection = this.activeConnections.get(taskId)
    if (!connection) return

    connection.flushTimer = null
    const events = connection.pendingEvents.splice(0)

    const TERMINALS = new Set(['complete', 'error', 'cancelled'])
    const lastTerminalIdx = events.reduce(
      (acc, e, i) => (TERMINALS.has(e.type) ? i : acc),
      -1,
    )

    if (lastTerminalIdx !== -1) {
      // Terminal found: skip all progress, dispatch the terminal only
      const { data, type } = events[lastTerminalIdx]
      this._dispatch(taskId, data, type)
    } else {
      // No terminal: dispatch last progress only
      const lastProgress = [...events]
        .reverse()
        .find((e) => e.type === 'progress')
      if (lastProgress) {
        this._dispatch(taskId, lastProgress.data, lastProgress.type)
      }
    }
  }

  /**
   * Route a single event to its callback and clean up on terminal types.
   * @private
   */
  _dispatch(taskId, data, type) {
    const connection = this.activeConnections.get(taskId)
    if (!connection) return

    try {
      if (type === 'complete') {
        log(
          'sse',
          'info',
          `_dispatch: routing 'complete' to onComplete callback for ${taskId}`,
        )
      }

      switch (type) {
        case 'progress':
          connection.callbacks.onProgress(data)
          break

        case 'complete':
          connection.callbacks.onComplete(data)
          this.unsubscribe(taskId, 'complete-event')
          break

        case 'error':
          connection.callbacks.onError(data)
          this.unsubscribe(taskId, 'error-event')
          break

        case 'cancelled':
          connection.callbacks.onCancelled(data)
          this.unsubscribe(taskId, 'cancelled-event')
          break

        default:
          log('sse', 'warn', `_dispatch: unknown type '${type}' for ${taskId}`)
      }
    } catch (error) {
      log('sse', 'error', `_dispatch: callback error for ${taskId}: ${error}`)
      connection.callbacks.onError({
        taskId,
        status: 'error',
        error: {
          message: 'Failed to handle server message',
          details: error.message,
        },
      })
    }
  }

  /**
   * Start timeout timer for a task
   * @private
   * @param {string} taskId - Task identifier
   */
  _startTimeout(taskId) {
    const connection = this.activeConnections.get(taskId)
    if (!connection) {
      return
    }

    connection.timeoutTimer = setTimeout(() => {
      log('sse', 'warn', `timeout for ${taskId}`)
      connection.callbacks.onError({
        taskId,
        status: 'error',
        error: {
          message: 'Request timeout',
          details: 'No response from server within the expected time',
        },
      })
      this.unsubscribe(taskId, 'timeout')
    }, connection.timeoutMs)
  }

  /**
   * Clear timeout timer for a task
   * @private
   * @param {string} taskId - Task identifier
   */
  _clearTimeout(taskId) {
    const connection = this.activeConnections.get(taskId)
    if (!connection || !connection.timeoutTimer) {
      return
    }

    clearTimeout(connection.timeoutTimer)
    connection.timeoutTimer = null
  }

  /**
   * Clean up connection data for a task
   * @private
   * @param {string} taskId - Task identifier
   */
  _cleanup(taskId) {
    log('sse', 'info', `_cleanup: removing ${taskId} from map`)
    this._clearTimeout(taskId)
    const connection = this.activeConnections.get(taskId)
    if (connection && connection.flushTimer !== null) {
      clearTimeout(connection.flushTimer)
    }
    this.activeConnections.delete(taskId)
    // Leave the hub channel; the last subscriber of `progress:<taskId>`
    // removes it from the stream.
    for (const off of connection?.unsubscribers.splice(0) ?? []) off()
  }

  /**
   * Fetch the list of in-progress server tasks and cache the result.
   * @returns {Promise<Array>}
   */
  async fetchActiveTasks() {
    const res = await fetch('/api/jobs')
    if (!res.ok) throw new Error(`fetchActiveTasks: HTTP ${res.status}`)
    this._activeTasksCache = await res.json()
    return this._activeTasksCache
  }

  /**
   * Return cached active tasks, optionally filtered by entityType.
   * Returns an empty array if fetchActiveTasks() has not been called yet.
   * @param {string} [entityType]
   * @returns {Array}
   */
  getActiveTasks(entityType) {
    const cache = this._activeTasksCache || []
    if (!entityType) return cache
    return cache.filter((t) => t.entityType === entityType)
  }

  /**
   * Get the current number of active subscriptions
   * @returns {number} - Number of active connections
   */
  getActiveConnectionCount() {
    return this.activeConnections.size
  }

  /**
   * Unsubscribe from all active tasks
   */
  unsubscribeAll() {
    const taskIds = Array.from(this.activeConnections.keys())
    taskIds.forEach((taskId) => this.unsubscribe(taskId, 'unsubscribeAll'))
  }
}

// Export a singleton instance
export const sseManager = new SSEManager()
