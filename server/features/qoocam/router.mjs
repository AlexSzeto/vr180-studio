/**
 * QooCam feature router.
 *
 *   GET /api/qoocam  – `{ available, reason }`: whether raws can be converted
 *
 * @module features/qoocam/router
 */
import express from 'express'
import { route } from '../../core/request-validation.mjs'

export function createQoocamRouter({ converter }) {
  const router = express.Router()
  router.get(
    '/api/qoocam',
    route('qoocam', async (_req, res) => {
      res.json(await converter.status())
    }),
  )
  return router
}
