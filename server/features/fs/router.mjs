/**
 * File-system router.
 *
 *   GET /api/fs/list?path=<abs>  – folders and videos; no path lists the drives
 *
 * @module features/fs/router
 */
import { Router } from 'express'
import { createFsService } from './service.mjs'

export function createFsRouter({ service = createFsService() } = {}) {
  const router = Router()

  router.get('/api/fs/list', async (req, res) => {
    const dir = typeof req.query.path === 'string' ? req.query.path : ''
    try {
      res.json(await service.list(dir))
    } catch (error) {
      const reason = { ENOENT: 'Folder not found', EPERM: 'Access denied' }
      res.status(400).json({
        error: reason[error.code] ?? `Cannot open folder: ${error.message}`,
      })
    }
  })

  return router
}

export default createFsRouter()
