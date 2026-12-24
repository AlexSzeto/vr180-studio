import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { html } from 'htm/preact'
import { FinishedVideos } from './finished-videos.mjs'

afterEach(cleanup)

const output = (id, rest) => ({
  id,
  file: `output/${id}.mp4`,
  durationSec: 65,
  createdAt: '2026-12-24T00:00:00Z',
  missing: false,
  ...rest,
})

test('lists the newest video first and opens the one clicked', () => {
  const open = vi.spyOn(window, 'open').mockImplementation(() => null)
  const { container } = render(html`
    <${FinishedVideos}
      projectUrl="/api/projects/p"
      outputs=${[output('old', { missing: true }), output('new')]}
    />
  `)
  const rows = [...container.querySelectorAll('tbody tr')]
  expect(rows[0].textContent).toContain('new.mp4')
  expect(rows[1].textContent).toContain('missing')
  fireEvent.click(screen.getByText('Open'))
  expect(open.mock.lastCall[0]).toBe('/api/projects/p/outputs/new/video')
})
