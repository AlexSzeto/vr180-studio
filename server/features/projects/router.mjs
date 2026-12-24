/**
 * Projects router.
 *
 *   GET  /api/projects         – registered projects
 *   GET  /api/projects/:id     – one project with live clip properties
 *   POST /api/projects/import  – `{ files, name }`, answers 202 `{ jobId }`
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

export function createProjectsRouter({ service }) {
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

  return router
}
