import { afterEach, beforeEach, expect, test } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { injectVr180 } from './spatial-metadata.mjs'

const box = (type, ...payload) => {
  const body = Buffer.concat(payload)
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length + 8)
  head.write(type, 4, 'latin1')
  return Buffer.concat([head, body])
}
const track = (entry) =>
  box(
    'trak',
    box('mdia', box('minf', box('stbl', box('stsd', Buffer.alloc(8), entry)))),
  )
const audio = track(box('mp4a', Buffer.alloc(28)))
const video = (...extra) =>
  track(
    box(
      'hvc1',
      Buffer.alloc(78, 7),
      box('hvcC', Buffer.from('conf')),
      ...extra,
    ),
  )
const mdat = box('mdat', Buffer.from('media data'))

/** Box types and sizes, nested; throws when sizes do not add up. */
const HEADERS = { stsd: 8, hvc1: 78 }
const PARENTS = [
  'moov',
  'trak',
  'mdia',
  'minf',
  'stbl',
  'stsd',
  'hvc1',
  'sv3d',
  'proj',
]
function tree(buffer) {
  const out = []
  let at = 0
  while (at < buffer.length) {
    const size = buffer.readUInt32BE(at)
    const type = buffer.toString('latin1', at + 4, at + 8)
    if (size < 8 || at + size > buffer.length) throw new Error(`bad ${type}`)
    const body = buffer.subarray(at + 8, at + size)
    out.push([
      type,
      PARENTS.includes(type)
        ? tree(body.subarray(HEADERS[type] ?? 0))
        : body.toString('hex'),
    ])
    at += size
  }
  return out
}

let file
beforeEach(() => {
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vr180-')), 'a.mp4')
})
afterEach(() => fs.rmSync(path.dirname(file), { recursive: true }))

const EXPECTED = [
  ['hvcC', Buffer.from('conf').toString('hex')],
  ['st3d', '0000000002'],
  [
    'sv3d',
    [
      ['svhd', '0000000000'],
      [
        'proj',
        [
          ['prhd', '00000000'.repeat(4)],
          ['equi', '00000000'.repeat(3) + '4000000040000000'],
        ],
      ],
    ],
  ],
]
const entryOf = (moov) => {
  const [, trak] = moov[1]
  const [[, [[, [[, [[, [[, entry]]]]]]]]]] = trak[1]
  return entry
}

test('adds the boxes to the video track and keeps every size consistent', async () => {
  fs.writeFileSync(
    file,
    Buffer.concat([mdat, box('moov', audio, video(), box('udta'))]),
  )
  await injectVr180(file)
  const [media, moov] = tree(fs.readFileSync(file))
  expect(media).toEqual(['mdat', Buffer.from('media data').toString('hex')])
  expect(entryOf(moov)).toEqual(EXPECTED)
  expect(moov[1].at(-1)[0]).toBe('udta')
})

test('replaces boxes that are already there', async () => {
  fs.writeFileSync(
    file,
    Buffer.concat([
      mdat,
      box('moov', audio, video(box('st3d', Buffer.alloc(5)))),
    ]),
  )
  await injectVr180(file)
  await injectVr180(file)
  expect(entryOf(tree(fs.readFileSync(file))[1])).toEqual(EXPECTED)
})

test('refuses a file whose index comes before the media, leaving it unchanged', async () => {
  const before = Buffer.concat([box('moov', video()), mdat])
  fs.writeFileSync(file, before)
  await expect(injectVr180(file)).rejects.toThrow('end of the file')
  expect(fs.readFileSync(file).equals(before)).toBe(true)
})
