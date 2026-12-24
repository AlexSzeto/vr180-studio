import { expect, test } from 'vitest'
import { migrate as addLibraryRoot } from './1-to-2.mjs'
import { migrate as addRender } from './2-to-3.mjs'
import { migrate as addQoocam } from './3-to-4.mjs'
import { migrate as addTrimToMiddle } from './4-to-5.mjs'

test('1 → 2 adds libraryRoot, keeps a set one, and is safe to repeat', () => {
  const once = addLibraryRoot({ serverPort: 3180 })
  expect(once).toEqual({ serverPort: 3180, libraryRoot: '' })
  expect(addLibraryRoot({ ...once })).toEqual(once)
  expect(addLibraryRoot({ libraryRoot: 'D:\\x' }).libraryRoot).toBe('D:\\x')
})

test('2 → 3 fills missing render settings, keeps set ones, and is safe to repeat', () => {
  const once = addRender({ render: { crossfadeSec: 0 } })
  expect(once.render).toEqual({
    crossfadeSec: 0,
    fadeOutSec: 1,
    vignetteMask: '',
  })
  expect(addRender(structuredClone(once))).toEqual(once)
})

test('3 → 4 fills missing QooCam settings at every level, and is safe to repeat', () => {
  const once = addQoocam({
    qoocam: { projectsRoot: 'D:\\q', settings: { color: { temp: 5 } } },
  })
  expect(once.qoocam.projectsRoot).toBe('D:\\q')
  expect(once.qoocam.settings.convergence).toBe(-1)
  expect(once.qoocam.settings.color).toMatchObject({ temp: 5, contrast: -10 })
  expect(addQoocam(structuredClone(once))).toEqual(once)
})

test('4 → 5 adds trimToMiddleSec, keeps a set one, and is safe to repeat', () => {
  const once = addTrimToMiddle({ serverPort: 3180 })
  expect(once).toEqual({ serverPort: 3180, trimToMiddleSec: 10 })
  expect(addTrimToMiddle({ ...once })).toEqual(once)
  expect(addTrimToMiddle({ trimToMiddleSec: 7 }).trimToMiddleSec).toBe(7)
})
