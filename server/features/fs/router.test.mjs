import { afterAll, beforeAll, expect, test } from 'vitest'
import express from 'express'
import fs from 'fs'
import os from 'os'
import path from 'path'
import request from 'supertest'
import { createFsService } from './service.mjs'
import { createFsRouter } from './router.mjs'

let root
let app
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'vr180-fs-'))
  for (const dir of ['b-dir', 'a-dir', '.hidden', '$RECYCLE.BIN'])
    fs.mkdirSync(path.join(root, dir))
  for (const file of ['clip10.MP4', 'clip2.mov', 'notes.txt'])
    fs.writeFileSync(path.join(root, file), 'abc')
  const service = createFsService({
    tryProbe: async (file) => ({ probed: path.basename(file) }),
    platform: 'win32',
    exists: (p) => p === 'C:\\' || p === 'F:\\',
  })
  app = express().use(createFsRouter({ service }))
})
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

test('lists visible folders and videos in natural order, with probe data', async () => {
  const { body } = await request(app).get('/api/fs/list').query({ path: root })
  expect(body.folders.map((f) => f.name)).toEqual(['a-dir', 'b-dir'])
  expect(body.files).toEqual([
    {
      name: 'clip2.mov',
      conversion: null,
      path: path.join(root, 'clip2.mov'),
      size: 3,
      probe: { probed: 'clip2.mov' },
    },
    {
      name: 'clip10.MP4',
      conversion: null,
      path: path.join(root, 'clip10.MP4'),
      size: 3,
      probe: { probed: 'clip10.MP4' },
    },
  ])
  expect(body.parent).toBe(path.dirname(root))
})

test('with no path, lists the drives that exist', async () => {
  const { body } = await request(app).get('/api/fs/list')
  expect(body.folders.map((f) => f.path)).toEqual(['C:\\', 'F:\\'])
})

test('a missing or relative path answers 400 with a message', async () => {
  const missing = await request(app)
    .get('/api/fs/list')
    .query({ path: path.join(root, 'nope') })
  expect(missing.status).toBe(400)
  expect(missing.body.error).toBe('Folder not found')
  const relative = await request(app).get('/api/fs/list?path=some/dir')
  expect(relative.status).toBe(400)
})
