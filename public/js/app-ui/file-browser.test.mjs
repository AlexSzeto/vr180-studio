import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { html } from 'htm/preact'
import { useState } from 'preact/hooks'
import { breadcrumbs, FileBrowser } from './file-browser.mjs'

const listings = {
  '': {
    path: null,
    folders: [{ name: 'F:\\', path: 'F:\\' }],
    files: [],
  },
  'F:\\': {
    path: 'F:\\',
    folders: [{ name: 'more', path: 'F:\\more' }],
    files: [
      {
        name: 'good.mp4',
        path: 'F:\\good.mp4',
        size: 1,
        probe: { durationSec: 65, width: 8, height: 4, vr180: { ok: true } },
      },
      {
        name: 'raw.mp4',
        path: 'F:\\raw.mp4',
        size: 1,
        probe: { vr180: { ok: false, reason: '360 video, not VR180' } },
      },
    ],
  },
  'F:\\more': { path: 'F:\\more', folders: [], files: [] },
}
let picked
function Host({ startPath }) {
  const [selected, setSelected] = useState([])
  picked = selected.map((f) => f.path)
  return html`<${FileBrowser}
    selected=${selected}
    onSelectedChange=${setSelected}
    startPath=${startPath}
  />`
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      const folder = new URL(url, 'http://x').searchParams.get('path') ?? ''
      const body = listings[folder]
      return body
        ? { ok: true, json: async () => body }
        : { ok: false, status: 400, json: async () => ({ error: 'gone' }) }
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('breadcrumbs open each ancestor', () => {
  expect(breadcrumbs('F:\\a\\b')).toEqual([
    { name: 'F:\\', path: 'F:\\' },
    { name: 'a', path: 'F:\\a' },
    { name: 'b', path: 'F:\\a\\b' },
  ])
  expect(breadcrumbs('F:\\')).toEqual([{ name: 'F:\\', path: 'F:\\' }])
})

test('a pick survives moving to another folder; a rejected file shows why and cannot be picked', async () => {
  render(html`<${Host} startPath=${'F:\\'} />`)
  fireEvent.click(await screen.findByLabelText('good.mp4'))
  expect(picked).toEqual(['F:\\good.mp4'])
  expect(screen.getByText('360 video, not VR180')).toBeTruthy()
  expect(screen.getByLabelText('raw.mp4').disabled).toBe(true)

  fireEvent.click(screen.getByText('more'))
  await screen.findByText('No videos in this folder.')
  expect(picked).toEqual(['F:\\good.mp4'])
})

test('falls back to the drives when the remembered folder is gone', async () => {
  render(html`<${Host} startPath=${'Z:\\ejected'} />`)
  expect(await screen.findByText('F:\\')).toBeTruthy()
})

test('a camera raw can be picked only while it can be converted', async () => {
  const camera = {
    name: 'Q360_1.MP4',
    path: '/Q360_1.MP4',
    size: 1,
    conversion: 'qoocam',
    probe: { durationSec: 5, vr180: { ok: false, reason: 'no metadata' } },
  }
  vi.stubGlobal('fetch', async () => ({
    ok: true,
    json: async () => ({ path: '/', folders: [], files: [camera] }),
  }))
  const onSelectedChange = vi.fn()
  const browser = (rawsReason) => html`
    <${FileBrowser}
      selected=${[]}
      startPath="/"
      onSelectedChange=${onSelectedChange}
      rawsReason=${rawsReason}
    />
  `
  const { rerender } = render(browser('no QooCam'))
  expect(await screen.findByText(/cannot be converted: no QooCam/)).toBeTruthy()
  expect(screen.getByLabelText('Q360_1.MP4').disabled).toBe(true)
  rerender(browser(null))
  fireEvent.click(screen.getByLabelText('Q360_1.MP4'))
  expect(onSelectedChange).toHaveBeenCalledWith([camera])
})
