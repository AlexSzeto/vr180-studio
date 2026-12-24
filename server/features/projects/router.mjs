/**
 * Projects router.
 *
 *   GET  /api/projects         – registered projects
 *   GET  /api/projects/:id     – one project with live clip properties
 *   POST /api/projects/import  – `{ files, name }`, answers 202 `{ jobId }`
 *   PUT  /api/projects/:id/edit      – save the edit
 *   POST /api/projects/:id/previews  – make missing previews, `{ jobId|null }`
 *   GET  /api/projects/:id/clips/:clipId/preview  – one preview video
 *
 * @module features/projects/router
 */
import { Router } from 'express'
import {
  loadSchema,
  requireValid,
  route,
} from '../../core/request-validation.mjs'

const importSchema = loadSchema('project-import')
const editSchema = loadSchema('project-edit')

export function createProjectsRouter({ service, previews }) {
  const router = Router()

  router.get(
    '/api/projects',
    route('projects', async (req, res) => res.json(await service.list())),
  )

  router.get(
    '/api/projects/:id',
    route('projects', async (req, res) =>
      res.json(await service.get(req.params.id)),
    ),
  )

  router.post(
    '/api/projects/import',
    route('projects', async (req, res) => {
      requireValid(req.body, importSchema)
      res.status(202).json({ jobId: await service.startImport(req.body) })
    }),
  )

  router.put(
    '/api/projects/:id/edit',
    route('projects', async (req, res) => {
      requireValid(req.body, editSchema)
      await service.saveEdit(req.params.id, req.body.clips)
      res.json({ ok: true })
    }),
  )

  router.post(
    '/api/projects/:id/previews',
    route('projects', async (req, res) => {
      res.status(202).json({ jobId: await previews.ensure(req.params.id) })
    }),
  )

  router.get(
    '/api/projects/:id/clips/:clipId/preview',
    route('projects', async (req, res) => {
      const file = await previews.file(req.params.id, req.params.clipId)
      // The folder name starts with a dot, which sendFile refuses by default.
      res.sendFile(file, { dotfiles: 'allow' })
    }),
  )

  return router
}
