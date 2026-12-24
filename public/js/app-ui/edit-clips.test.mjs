import { expect, test } from 'vitest'
import { toEditBody, toRows, usedSeconds, withTrim } from './edit-clips.mjs'

const project = {
  clips: [
    { id: 'a', file: 'a.mp4', probe: { durationSec: 22.63 } },
    { id: 'b', file: 'b.mp4', missing: true, annotations: { notes: 'hi' } },
  ],
  edit: {
    clips: [
      { clipId: 'b', keep: false, start: 0, end: null },
      { clipId: 'a', keep: true, start: 2, end: null },
    ],
  },
}

test('rows follow the edit order and survive a round trip to the server', () => {
  const rows = toRows(project)
  expect(rows.map((r) => r.file)).toEqual(['b.mp4', 'a.mp4'])
  expect(rows[0]).toMatchObject({ missing: true, duration: null })
  const { clips } = toEditBody(rows)
  expect(clips[0].annotations.notes).toBe('hi')
  expect(clips[1]).toMatchObject(project.edit.clips[1])
})

test('dragging the end to its limit uses the clip to its very end', () => {
  const row = toRows(project)[1]
  expect(withTrim(row, { end: 22.6 }).end).toBeNull()
  expect(usedSeconds(withTrim(row, { end: 22.6 }))).toBeCloseTo(20.63)
})

test('trims are kept in tenths', () => {
  const row = withTrim(toRows(project)[1], { start: 3.04, end: 10.2999 })
  expect([row.start, row.end]).toEqual([3, 10.3])
})
