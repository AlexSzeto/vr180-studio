import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, render } from '@testing-library/preact'
import { act } from 'preact/test-utils'
import { html } from 'htm/preact'
import { FlatView, turnView } from './flat-view.mjs'

let setOnScreen
beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback) {
        setOnScreen = (isIntersecting) =>
          act(() => callback([{ isIntersecting }]))
      }
      observe() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('turning stops where the recording ends', () => {
  const view = turnView({ yaw: 0, pitch: 0 }, 20, -10)
  expect(view).toEqual({ yaw: 20, pitch: -10 })
  expect(turnView(view, 90, -90)).toEqual({ yaw: 45, pitch: -60 })
  expect(turnView(view, -90, 90)).toEqual({ yaw: -45, pitch: 60 })
})

test('there is a canvas only while the view is on screen, and a browser without WebGL is reported', async () => {
  const getContext = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(null)
  const onUnavailable = vi.fn()
  const { container } = render(html`
    <${FlatView}
      videoRef=${{ current: document.createElement('video') }}
      onUnavailable=${onUnavailable}
    />
  `)
  expect(container.querySelector('canvas')).toBeNull()
  await setOnScreen(true)
  expect(container.querySelector('canvas')).not.toBeNull()
  expect(onUnavailable).toHaveBeenCalledOnce()
  await setOnScreen(false)
  expect(container.querySelector('canvas')).toBeNull()
  getContext.mockRestore()
})
