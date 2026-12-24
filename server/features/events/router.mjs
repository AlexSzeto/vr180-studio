/**
 * Events Router — the one long-lived SSE stream a tab holds.
 *
 * Routes:
 *   GET  /api/events?channels=a,b                – SSE stream of envelope frames
 *                                              (`data: {"channel","event","data"}`):
 *                                              a `hello` carrying the connection id,
 *                                              each requested channel's snapshot,
 *                                              then live events; a named `heartbeat`
 *                                              event every 30 s
 *   POST /api/events/:connectionId/channels      – `{ add?, remove?, resend? }` changes an open
 *                                              stream's channels (`resend` re-writes the
 *                                              snapshot of channels already subscribed);
 *                                              answers `{ channels }`
 *
 * Browsers cap HTTP/1.1 at six connections per host, shared by every tab, so
 * features publish into a channel of `core/event-channels.mjs` rather than
 * opening an SSE route of their own.
 *
 * It carries state only: the work itself runs in `features/jobs`.
 *
 * @module features/events/router
 */
import { Router } from 'express'
import fs from 'fs'
import path from 'path'
import { validate } from '../../core/sanitizer.mjs'
import { RESOURCE_DIR } from '../../core/paths.mjs'
import {
  eventChannels,
  envelopeFrame,
  writeResponse,
} from '../../core/event-channels.mjs'

export const EVENTS_SSE_HEARTBEAT_MS = 30000

// Request-body schema, not a persisted-domain schema, so it is loaded here
// rather than through a sanitizer.
const channelsSchema = JSON.parse(
  fs.readFileSync(
    path.join(RESOURCE_DIR, 'schemas', 'events-channels.schema.json'),
    'utf8',
  ),
)

/** `?channels=a,b` → `['a', 'b']`, blanks and duplicates dropped. */
function parseChannels(raw) {
  const names = String(raw ?? '')
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean)
  return [...new Set(names)]
}

/**
 * @param {object} [deps]
 * @param {ReturnType<typeof import('../../core/event-channels.mjs').createEventChannels>} [deps.channels]
 * @param {number} [deps.heartbeatMs]
 * @param {() => string} [deps.createId] - connection id factory
 */
export function createEventsRouter({
  channels = eventChannels,
  heartbeatMs = EVENTS_SSE_HEARTBEAT_MS,
  createId = () => crypto.randomUUID(),
} = {}) {
  const router = Router()

  router.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.flushHeaders()

    const connectionId = createId()
    const write = (frame) => writeResponse(res, frame)
    channels.addConnection(connectionId, { write })

    try {
      write(envelopeFrame('events', 'hello', { connectionId }))
    } catch {
      channels.removeConnection(connectionId)
      return
    }
    channels.subscribe(connectionId, parseChannels(req.query.channels))

    // Named heartbeat event — an SSE comment never reaches EventSource JS
    // listeners.
    const heartbeat = setInterval(() => {
      try {
        write('event: heartbeat\ndata: {}\n\n')
      } catch {
        clearInterval(heartbeat)
      }
    }, heartbeatMs)

    req.on('close', () => {
      channels.removeConnection(connectionId)
      clearInterval(heartbeat)
    })
  })

  router.post('/api/events/:connectionId/channels', (req, res) => {
    const body = req.body ?? {}
    const { valid, errors } = validate(body, channelsSchema)
    if (!valid) {
      return res
        .status(400)
        .json({ error: 'Invalid request body', details: errors })
    }
    const { connectionId } = req.params
    if (!channels.hasConnection(connectionId)) {
      return res.status(404).json({ error: 'Unknown connection' })
    }
    if (body.remove?.length) channels.unsubscribe(connectionId, body.remove)
    if (body.add?.length) channels.subscribe(connectionId, body.add)
    if (body.resend?.length) channels.resend(connectionId, body.resend)
    res.json({ channels: channels.getChannels(connectionId) })
  })

  return router
}

export default createEventsRouter()
