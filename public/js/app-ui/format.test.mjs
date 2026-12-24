import { expect, test } from 'vitest'
import { formatDuration, formatFps, formatResolution } from './format.mjs'

test('formatDuration', () => {
  expect(formatDuration(65)).toBe('1:05')
  expect(formatDuration(3725)).toBe('1:02:05')
  expect(formatDuration(59.96, { tenths: true })).toBe('1:00.0')
  expect(formatDuration(22.63, { tenths: true })).toBe('0:22.6')
  expect(formatDuration(undefined)).toBe('–')
})

test('formatResolution and formatFps', () => {
  expect(formatResolution({ width: 7680, height: 3840 })).toBe('7680×3840')
  expect(formatResolution(null)).toBe('–')
  expect(formatFps(30000 / 1001)).toBe('29.97')
})
