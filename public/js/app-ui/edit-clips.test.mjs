import { expect, test } from 'vitest'
import {
  centerTrim,
  fixedTrim,
  middleTrim,
  slideTrim,
  toEditBody,
  toRows,
  usedSeconds,
  withTrim,
} from './edit-clips.mjs'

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

const clip = (start, end, duration = 20) => ({ start, end, duration })
const ends = ({ start, end }) => [start, end]

test('the default trim is the middle of the clip, or all of a short one', () => {
  expect(ends(middleTrim(clip(0, null), 10))).toEqual([5, 15])
  expect(ends(middleTrim(clip(0, null, 22.63), 10))).toEqual([6.3, 16.3])
  expect(ends(middleTrim(clip(2, 5, 8.05), 10))).toEqual([0, null])
})

test('centring keeps the length', () => {
  expect(ends(centerTrim(clip(0, 4)))).toEqual([8, 12])
  expect(ends(centerTrim(clip(6, null)))).toEqual([3, 17])
  expect(ends(centerTrim(clip(0, null)))).toEqual([0, null])
})

test('fixing the length stops at the end of the clip', () => {
  expect(ends(fixedTrim(clip(3, null), 10))).toEqual([3, 13])
  expect(ends(fixedTrim(clip(15, 16), 10))).toEqual([15, null])
})

test('a fixed-length trim slides from either end', () => {
  expect(ends(slideTrim(clip(2, 12), { start: 4, end: 12 }))).toEqual([4, 14])
  expect(ends(slideTrim(clip(2, 12), { start: 2, end: 11 }))).toEqual([1, 11])
  const still = clip(2, 12)
  expect(slideTrim(still, { start: 2, end: 12 })).toBe(still)
})

test('hitting an edge shortens the fixed length for good', () => {
  const atEnd = slideTrim(clip(2, 12), { start: 14 })
  expect(ends(atEnd)).toEqual([14, null])
  expect(ends(slideTrim(atEnd, { start: 5 }))).toEqual([5, 11])
  const atStart = slideTrim(clip(2, 12), { end: 6 })
  expect(ends(atStart)).toEqual([0, 6])
  expect(ends(slideTrim(atStart, { end: 10 }))).toEqual([4, 10])
})

test('a trim squeezed to nothing at the edge can grow back', () => {
  const squeezed = slideTrim(clip(2, 12), { start: 20 })
  expect(ends(slideTrim(squeezed, { start: 10 }))).toEqual([10, 10.5])
})
