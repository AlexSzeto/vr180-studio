import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'

import {
  DATABASE_DIR,
  LOGS_DIR,
  PUBLIC_DIR,
  resolveLibraryRoot,
} from './core/paths.mjs'
import { loadConfig } from './core/config.mjs'
import { log } from './core/logger.mjs'
import { migrateAll } from './core/migrator.mjs'
import eventsRouter from './features/events/router.mjs'
import fsRouter from './features/fs/router.mjs'
import jobsRouter from './features/jobs/router.mjs'
import { jobService } from './features/jobs/service.mjs'
import { hasEncoder, runFfmpeg } from './features/media/ffmpeg.mjs'
import { mediaProbe } from './features/media/probe.mjs'
import { createPreviewsService } from './features/projects/previews.mjs'
import { createProjectsRepository } from './features/projects/repository.mjs'
import { createProjectsRouter } from './features/projects/router.mjs'
import { createProjectsService } from './features/projects/service.mjs'
import { createQoocamRouter } from './features/qoocam/router.mjs'
import { createQoocamConverter } from './features/qoocam/service.mjs'
import { createRenderRouter } from './features/render/router.mjs'
import { createRenderService } from './features/render/service.mjs'

const app = express()

// ---------------------------------------------------------------------------
// Ensure required runtime directories exist on fresh install
// ---------------------------------------------------------------------------
for (const dir of [DATABASE_DIR, LOGS_DIR]) {
  fs.mkdirSync(dir, { recursive: true })
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
try {
  await migrateAll()
} catch (error) {
  log('server', 'error', `Failed to run migrations: ${error}`)
  process.exit(1)
}

let config
try {
  config = loadConfig()
  log('server', 'info', `Configuration loaded: ${JSON.stringify(config)}`)
} catch (error) {
  log('server', 'error', `Failed to load configuration files: ${error}`)
  process.exit(1)
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

// 301 canonical redirect: /*.html → /* (preserves query string)
app.use((req, res, next) => {
  if (!req.path.endsWith('.html')) return next()
  const cleanPath = req.path === '/index.html' ? '/' : req.path.slice(0, -5)
  if (!fs.existsSync(path.join(PUBLIC_DIR, req.path))) return next()
  const qs = req.url.slice(req.path.length)
  return res.redirect(301, cleanPath + qs)
})

app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }))
app.use(express.json())

// Expose shared dependencies to feature routers via app.locals
app.locals.config = config

// ---------------------------------------------------------------------------
// Mount feature routers
// ---------------------------------------------------------------------------
// Feature domains live in server/features/<domain>/router.mjs and are mounted
// here as they are added.
app.use(eventsRouter)
app.use(jobsRouter)
app.use(fsRouter)

const qoocamConverter = createQoocamConverter({
  media: mediaProbe,
  getSettings: () => config.qoocam,
})
app.use(createQoocamRouter({ converter: qoocamConverter }))

const projectsService = createProjectsService({
  repository: createProjectsRepository(),
  jobs: jobService,
  media: mediaProbe,
  converter: qoocamConverter,
  getLibraryRoot: () => resolveLibraryRoot(config),
  getTrimToMiddleSec: () => config.trimToMiddleSec,
})
const previewsService = createPreviewsService({
  projects: projectsService,
  jobs: jobService,
  media: mediaProbe,
  runFfmpeg,
  hasEncoder,
})
app.use(
  createProjectsRouter({
    service: projectsService,
    previews: previewsService,
  }),
)
const renderService = createRenderService({
  projects: projectsService,
  jobs: jobService,
  media: mediaProbe,
  runFfmpeg,
  hasEncoder,
  getSettings: () => config.render,
})
app.use(createRenderRouter({ service: renderService }))

// ---------------------------------------------------------------------------
// Routes that remain in server.mjs (not yet migrated to a feature domain)
// ---------------------------------------------------------------------------

// ffprobe reads clip properties and ffmpeg renders; both must be on PATH.
const [ffprobe, ffmpeg] = await Promise.all(
  ['ffprobe', 'ffmpeg'].map((tool) => mediaProbe.hasTool(tool)),
)
if (!ffprobe || !ffmpeg)
  log(
    'server',
    'warn',
    'ffmpeg and ffprobe must be on PATH to import and render clips',
  )

// Health/readiness endpoint — used by the restart-server and debug-server skills.
app.get('/status', (req, res) => {
  res.json({ ok: true, uptime: process.uptime(), ffprobe, ffmpeg })
})

// ---------------------------------------------------------------------------
// Server startup
// ---------------------------------------------------------------------------
async function startServer() {
  const port = config.serverPort || 3180
  app.listen(port, () => {
    const nets = os.networkInterfaces()
    const localIp =
      Object.values(nets)
        .flat()
        .find((n) => n.family === 'IPv4' && !n.internal)?.address ?? 'localhost'
    log('server', 'info', `🌐 Server running at http://${localIp}:${port}`)
  })
}

startServer().catch((error) => {
  log('server', 'error', `Failed to start server: ${error}`)
  process.exit(1)
})
