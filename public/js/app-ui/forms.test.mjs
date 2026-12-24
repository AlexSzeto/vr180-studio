import { afterEach, expect, test } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/preact'
import { formButtonStates, useFormRecord } from './forms.mjs'

afterEach(cleanup)

const leaving = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

test('an edit is dirty until saved, and warns before leaving', () => {
  const { result } = renderHook(() => useFormRecord({ a: 1 }))
  expect(leaving()).toBe(false)
  act(() => result.current.setForm({ a: 2 }))
  expect(result.current.dirty).toBe(true)
  expect(leaving()).toBe(true)
  act(() => result.current.markSaved({ a: 2 }))
  expect(result.current.dirty).toBe(false)
  expect(leaving()).toBe(false)
})

test('revert goes back to the last save, not to the first value', () => {
  const { result } = renderHook(() => useFormRecord({ a: 1 }))
  act(() => result.current.setForm({ a: 2 }))
  act(() => result.current.markSaved({ a: 2 }))
  act(() => result.current.setForm({ a: 3 }))
  act(() => result.current.revert())
  expect(result.current.form).toEqual({ a: 2 })
})

test('a new record can be saved but not reverted or deleted', () => {
  expect(formButtonStates(false, true)).toEqual({
    saveEnabled: true,
    revertEnabled: false,
    deleteEnabled: false,
  })
})
