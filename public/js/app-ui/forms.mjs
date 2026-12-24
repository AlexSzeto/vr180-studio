/**
 * Dirty tracking for forms that save explicitly.
 *
 * @module app-ui/forms
 */
import { useCallback, useEffect, useState } from 'preact/hooks'

/**
 * @template T
 * @param {T} initial - the saved data, as plain JSON
 * @returns {{ form: T, setForm: Function, dirty: boolean, markSaved: (data: T) => void, revert: () => void }}
 */
export function useFormRecord(initial) {
  const [saved, setSaved] = useState(initial)
  const [form, setForm] = useState(initial)
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)

  const revert = useCallback(() => setForm(saved), [saved])

  // The browser asks before leaving a page with unsaved changes.
  useEffect(() => {
    if (!dirty) return
    const warn = (e) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  return { form, setForm, dirty, markSaved: setSaved, revert }
}

/**
 * @param {boolean} recorded - whether the record exists on the server
 * @param {boolean} dirty
 */
export function formButtonStates(recorded, dirty) {
  return {
    saveEnabled: dirty || !recorded,
    revertEnabled: recorded && dirty,
    deleteEnabled: recorded,
  }
}
