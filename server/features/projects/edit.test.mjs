import { describe, expect, test } from 'vitest'
import { applyEdit, readEdit } from './edit.mjs'

const project = (edit) => ({
  clips: [
    { id: 'a', file: 'a.mp4', annotations: { notes: 'old', motion: 'pan' } },
    { id: 'b', file: 'b.mp4' },
  ],
  edit,
})
const item = (clipId, rest) => ({
  clipId,
  keep: true,
  start: 0,
  end: null,
  ...rest,
})
const durations = new Map([
  ['a', 10],
  ['b', 0.3],
])
const problem = (items) => {
  try {
    applyEdit(project(), items, durations)
    return null
  } catch (error) {
    return error
  }
}

describe('readEdit', () => {
  test('keeps saved order, drops unknown clips and appends new ones', () => {
    const saved = item('b', { keep: false, start: 1 })
    expect(readEdit(project({ clips: [item('gone'), saved] })).clips).toEqual([
      saved,
      item('a'),
    ])
  })
})

describe('applyEdit', () => {
  test('stores order and trims, and merges annotations onto the pool clip', () => {
    const p = project()
    applyEdit(
      p,
      [item('b'), item('a', { start: 2, end: 5, annotations: { notes: 'n' } })],
      durations,
    )
    expect(p.edit.clips).toEqual([item('b'), item('a', { start: 2, end: 5 })])
    expect(p.clips[0].annotations).toEqual({ notes: 'n', motion: 'pan' })
  })

  test.each([
    ['a missing clip', [item('a')]],
    ['a repeated clip', [item('a'), item('a')]],
    ['an unknown clip', [item('a'), item('x')]],
  ])('rejects %s', (_name, items) => {
    expect(problem(items).status).toBe(400)
  })

  test.each([
    ['end before start', { start: 5, end: 4 }, 'at least'],
    ['a range that is too short', { start: 5, end: 5.2 }, 'at least'],
    ['a range past the end', { end: 11 }, 'past the end'],
    ['a start past the end', { start: 12 }, 'at least'],
  ])('rejects %s, naming the clip', (_name, trim, text) => {
    const { details } = problem([item('a', trim), item('b')])
    expect(details).toHaveLength(1)
    expect(details[0]).toContain('a.mp4')
    expect(details[0]).toContain(text)
  })

  test('a clip shorter than the minimum may be used whole', () => {
    expect(problem([item('a'), item('b')])).toBeNull()
  })
})
