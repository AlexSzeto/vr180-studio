/**
 * Jobs router.
 *
 *   GET  /api/jobs             – running jobs
 *   GET  /api/jobs/:id         – one job, running or recently finished
 *   POST /api/jobs/:id/cancel  – request cancellation
 *
 * @module features/jobs/router
 */
import { Router } from 'express'
import { jobService } from './service.mjs'

export function createJobsRouter({ jobs = jobService } = {}) {
  const router = Router()

  router.get('/api/jobs', (req, res) => res.json(jobs.listActive()))

  router.get('/api/jobs/:id', (req, res) => {
    const job = jobs.get(req.params.id)
    if (!job) return res.status(404).json({ error: 'Unknown job' })
    res.json(job)
  })

  router.post('/api/jobs/:id/cancel', (req, res) => {
    if (!jobs.cancel(req.params.id))
      return res.status(404).json({ error: 'No running job with that id' })
    res.status(202).json({ ok: true })
  })

  return router
}

export default createJobsRouter()
