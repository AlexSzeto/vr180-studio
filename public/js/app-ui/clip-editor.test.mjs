import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { html } from 'htm/preact'
import { ClipEditor } from './clip-editor.mjs'

afterEach(cleanup)

const row = {
  uid: 'a',
  file: 'a.mp4',
  missing: false,
  duration: 10.05,
  keep: true,
  start: 0,
  end: null,
  annotations: { description: '', motion: '', family: false, notes: '' },
}
const editor = (props) => html`
  <${ClipEditor}
    row=${row}
    previewUrl="/p"
    previewsMade=${0}
    onChange=${() => {}}
    ...${props}
  />
`

test('waits for a preview that is not made yet, then loads it', () => {
  const { container, rerender } = render(editor())
  fireEvent.error(container.querySelector('video'))
  expect(container.querySelector('video')).toBeNull()
  expect(screen.getByText(/still being made/)).toBeTruthy()
  rerender(editor({ previewsMade: 1 }))
  expect(container.querySelector('video')).not.toBeNull()
})

test('Start here and End here take the current time of the video', () => {
  const onChange = vi.fn()
  const { container } = render(editor({ onChange }))
  Object.defineProperty(container.querySelector('video'), 'currentTime', {
    value: 4.26,
    writable: true,
  })
  fireEvent.click(screen.getByText('Start here'))
  expect(onChange.mock.lastCall[0]).toMatchObject({ start: 4.3, end: null })
  fireEvent.click(screen.getByText('End here'))
  expect(onChange.mock.lastCall[0]).toMatchObject({ start: 0, end: 4.3 })
})

test('a clip without a file offers no controls', () => {
  render(editor({ row: { ...row, missing: true, duration: null } }))
  expect(screen.getByText(/missing or unreadable/)).toBeTruthy()
  expect(screen.queryByText('Start here')).toBeNull()
})
