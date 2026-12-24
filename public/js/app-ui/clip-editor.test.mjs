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
    trimToMiddleSec=${4}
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

test('the playhead buttons take the current time of the video', () => {
  const onChange = vi.fn()
  const { container } = render(editor({ onChange }))
  Object.defineProperty(container.querySelector('video'), 'currentTime', {
    value: 4.26,
    writable: true,
  })
  fireEvent.click(screen.getByText('Trim Start to Playhead'))
  expect(onChange.mock.lastCall[0]).toMatchObject({ start: 4.3, end: null })
  fireEvent.click(screen.getByText('Trim End to Playhead'))
  expect(onChange.mock.lastCall[0]).toMatchObject({ start: 0, end: 4.3 })
})

test('a clip without a file offers no controls', () => {
  render(editor({ row: { ...row, missing: true, duration: null } }))
  expect(screen.getByText(/missing or unreadable/)).toBeTruthy()
  expect(screen.queryByText('Trim Start to Playhead')).toBeNull()
})

test('the label tells the length; the trim tools use the default length', () => {
  const onChange = vi.fn()
  render(editor({ onChange, row: { ...row, start: 1, end: 3.5 } }))
  expect(screen.getByText('Trim (currently 2.5 seconds)')).toBeTruthy()
  fireEvent.click(screen.getByText('Reset to Default Trim'))
  expect(onChange.mock.lastCall[0]).toMatchObject({ start: 3, end: 7 })
  fireEvent.click(screen.getByText('Center Trim'))
  expect(onChange.mock.lastCall[0]).toMatchObject({ start: 3.8, end: 6.3 })
})

test('with a fixed length, both handles move together', () => {
  let current = { ...row, start: 1, end: 9 }
  const props = () => ({ row: current, onChange: (next) => (current = next) })
  const { container, rerender } = render(editor(props()))
  fireEvent.click(screen.getByLabelText('Use Fixed Length'))
  expect(current).toMatchObject({ start: 1, end: 5 })
  rerender(editor(props()))
  const [startHandle] = container.querySelectorAll('input[type="range"]')
  fireEvent.input(startHandle, { target: { value: '3' } })
  expect(current).toMatchObject({ start: 3, end: 7 })
})

test('the annotations open under Additional Details', () => {
  const { container } = render(editor())
  expect(screen.queryByText('Notes')).toBeNull()
  expect(screen.getByText('Additional Details')).toBeTruthy()
  fireEvent.click([...container.querySelectorAll('button')].at(-1))
  expect(screen.getByText('Notes')).toBeTruthy()
  expect(screen.getByLabelText('Family is in this clip')).toBeTruthy()
})

test('letting go of a handle leaves the preview where that handle is', () => {
  let current = row
  const props = () => ({ row: current, onChange: (next) => (current = next) })
  const { container, rerender } = render(editor(props()))
  const video = container.querySelector('video')
  Object.defineProperty(video, 'currentTime', { value: 0, writable: true })
  const [startHandle] = container.querySelectorAll('input[type="range"]')
  fireEvent.input(startHandle, { target: { value: '3' } })
  rerender(editor(props()))
  fireEvent.change(startHandle, { target: { value: '3' } })
  expect(video.currentTime).toBe(3)
})

test('the flat view is a switch, and keeps the same video element', () => {
  const onFlatChange = vi.fn()
  const { container, rerender } = render(editor({ flat: false, onFlatChange }))
  const video = container.querySelector('video')
  expect(video.style.opacity).toBe('')
  fireEvent.click(screen.getByLabelText(/Flat 2D view/))
  expect(onFlatChange).toHaveBeenCalledWith(true)
  rerender(editor({ flat: true, onFlatChange }))
  expect(container.querySelector('video')).toBe(video)
  expect(video.style.opacity).toBe('0')
})
