import { expect, test } from 'vitest'
import { migrate as addLibraryRoot } from './1-to-2.mjs'

test('1 → 2 adds libraryRoot, keeps a set one, and is safe to repeat', () => {
  const once = addLibraryRoot({ serverPort: 3180 })
  expect(once).toEqual({ serverPort: 3180, libraryRoot: '' })
  expect(addLibraryRoot({ ...once })).toEqual(once)
  expect(addLibraryRoot({ libraryRoot: 'D:\\x' }).libraryRoot).toBe('D:\\x')
})
