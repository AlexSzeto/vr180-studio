/**
 * Event channels — the channel registry behind `GET /api/events`.
 *
 * A **channel** is a named stream of server events with a `snapshot()` first
 * push (e.g. the dynamic
 * `progress:<jobId>` family). Features register their channel once and publish
 * into it; connections (one per open `/api/events` stream) subscribe to the
 * channels they need. This module is the only place that writes SSE frames
 * for these channels.
 *
 * Every frame on `/api/events` is an **envelope**: a default (unnamed) SSE
 * message whose data is `{ channel, event, data }`.
 *
 * @module core/event-channels
 */
import { log } from './logger.mjs'

/**
 * The default frame for an `/api/events` connection: an unnamed SSE message
 * carrying the envelope.
 *
 * @param {string} channel
 * @param {string} event
 * @param {*} data
 * @returns {string}
 */
export function envelopeFrame(channel, event, data) {
  return `data: ${JSON.stringify({ channel, event, data })}\n\n`
}

/**
 * @typedef {{ event: string, data: * }} ChannelEvent
 * @typedef {{ snapshot?: (name: string) => ChannelEvent[] }} ChannelDefinition
 * @typedef {{
 *   write: (frame: string) => void,
 *   channels: Set<string>,
 * }} Connection
 */

/**
 * Build an isolated channel registry. The server uses the shared
 * `eventChannels` instance below; tests build their own.
 */
export function createEventChannels() {
  /** @type {Map<string, ChannelDefinition>} */
  const channels = new Map()
  /** @type {Map<string, ChannelDefinition>} */
  const prefixes = new Map()
  /** @type {Map<string, Connection>} */
  const connections = new Map()

  /**
   * Register (or replace) a fixed channel.
   *
   * @param {string} name
   * @param {ChannelDefinition} [definition]
   */
  function registerChannel(name, { snapshot } = {}) {
    channels.set(name, { snapshot })
  }

  /**
   * Register a dynamic channel family: every name starting with `prefix`
   * (e.g. `progress:` → `progress:<taskId>`) resolves to this definition,
   * whose `snapshot(name)` receives the full channel name.
   *
   * @param {string} prefix
   * @param {ChannelDefinition} [definition]
   */
  function registerChannelPrefix(prefix, { snapshot } = {}) {
    prefixes.set(prefix, { snapshot })
  }

  /** @param {string} name @returns {ChannelDefinition|null} */
  function resolve(name) {
    if (channels.has(name)) return channels.get(name)
    for (const [prefix, definition] of prefixes) {
      if (name.startsWith(prefix) && name.length > prefix.length)
        return definition
    }
    return null
  }

  /** @param {string} name */
  function hasChannel(name) {
    return resolve(name) !== null
  }

  /**
   * Write one frame to a connection; a closed or broken response drops the
   * connection instead of throwing out to the publisher.
   *
   * @returns {boolean} whether the write succeeded
   */
  function writeTo(connectionId, conn, channel, event, data) {
    try {
      conn.write(envelopeFrame(channel, event, data))
      return true
    } catch (err) {
      log(
        'events',
        'warn',
        `Dropping connection ${connectionId}: write failed (${err?.message ?? err})`,
      )
      connections.delete(connectionId)
      return false
    }
  }

  /**
   * Track a connection. Nothing is written until it subscribes.
   *
   * @param {string} connectionId
   * @param {{ write: (frame: string) => void }} target
   */
  function addConnection(connectionId, { write }) {
    connections.set(connectionId, { write, channels: new Set() })
  }

  /** @param {string} connectionId */
  function removeConnection(connectionId) {
    connections.delete(connectionId)
  }

  /** @param {string} connectionId */
  function hasConnection(connectionId) {
    return connections.has(connectionId)
  }

  /**
   * The connection's current channel set, in subscription order.
   *
   * @param {string} connectionId
   * @returns {string[]}
   */
  function getChannels(connectionId) {
    const conn = connections.get(connectionId)
    return conn ? [...conn.channels] : []
  }

  /**
   * Subscribe a connection to channels, writing each newly added channel's
   * snapshot onto it in the order given. Unknown names are ignored with a
   * warning; names already subscribed are left alone (no second snapshot).
   *
   * @param {string} connectionId
   * @param {string[]} names
   * @returns {string[]} the channels newly subscribed
   */
  function subscribe(connectionId, names) {
    const conn = connections.get(connectionId)
    if (!conn) return []
    const added = []
    for (const name of names) {
      const definition = resolve(name)
      if (!definition) {
        log('events', 'warn', `Ignoring unknown channel "${name}"`)
        continue
      }
      if (conn.channels.has(name)) continue
      conn.channels.add(name)
      added.push(name)
      if (!writeSnapshot(connectionId, conn, name, definition)) return added
    }
    return added
  }

  /**
   * Write a channel's snapshot onto the connection again, for channels it is
   * already subscribed to. A client asks for this when a second subscriber in
   * the tab joins a channel that is already open, so the newcomer gets the
   * current state (or, for `progress:<taskId>`, the replay) instead of waiting
   * for the next event. Unsubscribed or unknown names are skipped.
   *
   * @param {string} connectionId
   * @param {string[]} names
   */
  function resend(connectionId, names) {
    const conn = connections.get(connectionId)
    if (!conn) return
    for (const name of names) {
      if (!conn.channels.has(name)) continue
      const definition = resolve(name)
      if (!definition) continue
      if (!writeSnapshot(connectionId, conn, name, definition)) return
    }
  }

  /** @returns {boolean} false when the connection broke and was dropped */
  function writeSnapshot(connectionId, conn, name, definition) {
    let events = []
    try {
      events = definition.snapshot?.(name) ?? []
    } catch (err) {
      log(
        'events',
        'error',
        `Snapshot for channel "${name}" threw: ${err?.message ?? err}`,
      )
    }
    for (const { event, data } of events) {
      if (!writeTo(connectionId, conn, name, event, data)) return false
    }
    return true
  }

  /**
   * @param {string} connectionId
   * @param {string[]} names
   */
  function unsubscribe(connectionId, names) {
    const conn = connections.get(connectionId)
    if (!conn) return
    for (const name of names) conn.channels.delete(name)
  }

  /**
   * Write an event to every connection subscribed to `name`. With no
   * subscribers this is a no-op.
   *
   * @param {string} name
   * @param {string} event
   * @param {*} data
   */
  function publish(name, event, data) {
    for (const [connectionId, conn] of [...connections]) {
      if (conn.channels.has(name))
        writeTo(connectionId, conn, name, event, data)
    }
  }

  return {
    registerChannel,
    registerChannelPrefix,
    hasChannel,
    addConnection,
    removeConnection,
    hasConnection,
    getChannels,
    subscribe,
    resend,
    unsubscribe,
    publish,
  }
}

/** The server's shared registry; feature routers register their channels here. */
export const eventChannels = createEventChannels()

/**
 * Write to an SSE response, throwing when it can no longer be written so the
 * registry drops the connection.
 *
 * @param {import('express').Response} res
 * @param {string} frame
 */
export function writeResponse(res, frame) {
  if (res.writableEnded || res.destroyed) throw new Error('response closed')
  res.write(frame)
}
