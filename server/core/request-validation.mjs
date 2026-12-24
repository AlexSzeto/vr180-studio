import path from 'path'
import { RESOURCE_DIR } from './paths.mjs'
import { readJsonFile } from './json-file.mjs'
import { validate } from './sanitizer.mjs'
import { log } from './logger.mjs'

/** An error whose status, message and details are safe to send to the client. */
export class HttpError extends Error {
  constructor(status, message, details = []) {
    super(message)
    this.status = status
    this.details = details
  }
}

/** Load `server/resource/schemas/<name>.schema.json`. */
export function loadSchema(name) {
  return readJsonFile(path.join(RESOURCE_DIR, 'schemas', `${name}.schema.json`))
}

/** Throw a 400 with the validation errors unless `body` matches `schema`. */
export function requireValid(body, schema) {
  const { valid, errors } = validate(body ?? {}, schema)
  if (!valid) throw new HttpError(400, 'Invalid request body', errors)
}

/**
 * Wrap an async route handler: an `HttpError` becomes its status and message,
 * anything else is logged and answered with 500.
 */
export function route(source, handler) {
  return async (req, res) => {
    try {
      await handler(req, res)
    } catch (error) {
      if (res.headersSent) return
      if (error instanceof HttpError)
        return res
          .status(error.status)
          .json({ error: error.message, details: error.details })
      log(source, 'error', `${req.method} ${req.path}: ${error.stack}`)
      res.status(500).json({ error: error.message, details: [] })
    }
  }
}
