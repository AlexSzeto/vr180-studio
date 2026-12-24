import { useCallback, useEffect, useState } from 'preact/hooks'
import { api } from './api.mjs'

/**
 * Load a JSON resource when the component mounts.
 *
 * @param {string} url
 * @returns {{ data: *, error: string|null, reload: () => Promise<void> }}
 */
export function useApi(url) {
  const [state, setState] = useState({ data: null, error: null })
  const reload = useCallback(async () => {
    try {
      setState({ data: await api(url), error: null })
    } catch (err) {
      setState((prev) => ({ ...prev, error: err.message }))
    }
  }, [url])
  useEffect(() => {
    reload()
  }, [reload])
  return { ...state, reload }
}
