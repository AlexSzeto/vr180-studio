/**
 * Call the server's JSON API.
 *
 * @param {string} url
 * @param {{ method?: string, body?: Object }} [options]
 * @returns {Promise<*>} the parsed response
 * @throws {Error} carrying the server's message, plus its `details` array
 */
export async function api(url, { method = 'GET', body } = {}) {
  const response = await fetch(url, {
    method,
    ...(body && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(
      data?.error ?? `Request failed (${response.status})`,
    )
    error.details = data?.details ?? []
    throw error
  }
  return data
}

/** An error's message followed by its text details, one line each. */
export function errorLines(error) {
  const details = (error.details ?? []).filter((d) => typeof d === 'string')
  return [error.message, ...details]
}
