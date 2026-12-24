import { expect, test } from 'vitest'
import express from 'express'
import request from 'supertest'
import { createJobService } from './service.mjs'
import { createJobsRouter } from './router.mjs'

const jobs = createJobService({ publish: () => {} })
const app = express().use(createJobsRouter({ jobs }))

test('lists a running job, cancels it, and rejects unknown ids', async () => {
  const job = jobs.create({ type: 'render', title: 'Render' })
  const list = await request(app).get('/api/jobs')
  expect(list.body.map((j) => j.taskId)).toEqual([job.id])

  expect((await request(app).post(`/api/jobs/${job.id}/cancel`)).status).toBe(
    202,
  )
  expect(jobs.isCancelled(job.id)).toBe(true)

  expect((await request(app).post('/api/jobs/nope/cancel')).status).toBe(404)
  expect((await request(app).get('/api/jobs/nope')).status).toBe(404)
})
