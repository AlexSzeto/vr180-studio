import { expect, test } from 'vitest'
import { migrate as addLibraryRoot } from './1-to-2.mjs'
import { migrate as addRender } from './2-to-3.mjs'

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
