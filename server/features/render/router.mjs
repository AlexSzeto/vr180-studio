/**
 * Render feature router.
 *
 * Endpoints:
 *   POST /api/projects/:id/render  – render the saved edit, 202 `{ jobId }`
 *   GET  /api/projects/:id/outputs/:outputId/video  – one finished video
 *
 * @module features/render/router
 */
import express from 'express'
import { route } from '../../core/request-validation.mjs'

export function createRenderRouter({ service }) {
  const router = express.Router()

  router.post(
    '/api/projects/:id/render',
    route('render', async (req, res) => {
      res.status(202).json({ jobId: await service.start(req.params.id) })
    }),
  )

  router.get(
    '/api/projects/:id/outputs/:outputId/video',
    route('render', async (req, res) => {
      const { id, outputId } = req.params
      // The library may sit under a folder whose name starts with a dot.
      res.sendFile(await service.outputFile(id, outputId), {
        dotfiles: 'allow',
      })
    }),
  )

  return router
}
