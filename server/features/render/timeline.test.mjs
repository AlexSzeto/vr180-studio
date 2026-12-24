import { expect, test } from 'vitest'
import { planTimeline } from './timeline.mjs'

const options = { fps: 30, crossfadeSec: 1, fadeOutSec: 1 }

test('bodies and transitions cover every clip frame once, in order', () => {
  const lengths = [300, 200, 150]
  const plan = planTimeline(lengths, options)
  expect(
    plan.segments.map((s) => [s.kind, s.clip, s.offset, s.frames]),
  ).toEqual([
    ['body', 0, 0, 270],
    ['transition', 0, 270, 30],
    ['body', 1, 30, 140],
    ['transition', 1, 170, 30],
    ['body', 2, 30, 120],
  ])
  expect(plan.totalFrames).toBe(300 + 200 + 150 - 2 * 30)
  expect(plan.segments.map((s) => s.fadeOut)).toEqual([
    0,
    undefined,
    0,
    undefined,
    30,
  ])
})

test('a crossfade shrinks to half of a short clip', () => {
  const { crossfades, segments, totalFrames } = planTimeline(
    [300, 20, 300],
    options,
  )
  expect(crossfades).toEqual([10, 10])
  // The short clip is all crossfade, so it has no body of its own.
  expect(segments.map((s) => s.kind)).toEqual([
    'body',
    'transition',
    'transition',
    'body',
  ])
  expect(totalFrames).toBe(600)
})

test('one clip is a single body with a fade-out', () => {
  expect(planTimeline([90], options)).toEqual({
    segments: [{ kind: 'body', clip: 0, offset: 0, frames: 90, fadeOut: 30 }],
    crossfades: [],
    fadeOut: 30,
    totalFrames: 90,
  })
})

test('without crossfades the clips are cut together', () => {
  const plan = planTimeline([60, 60], { ...options, crossfadeSec: 0 })
  expect(plan.segments.map((s) => s.kind)).toEqual(['body', 'body'])
  expect(plan.totalFrames).toBe(120)
})
