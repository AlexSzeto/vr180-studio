import { uuid } from '../custom-ui/util.mjs'

const KEY = 'clientId'

/**
 * Returns a stable UUID for this browser tab, persisted in sessionStorage.
 * Survives page refreshes within the same tab; each new tab gets a fresh UUID.
 */
export function getClientId() {
  let id = sessionStorage.getItem(KEY)
  if (!id) {
    id = uuid()
    sessionStorage.setItem(KEY, id)
  }
  return id
}
