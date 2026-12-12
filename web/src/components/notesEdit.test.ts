import { afterEach, expect, it, vi } from 'vitest'
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import zhTW from '../i18n/zh-TW'
import { Notes as AllNotes } from '../pages/Notes'
import { NotesPanel } from './Notes'
import type { VideoDetail } from '../api'
import type { Note } from '../api'
import { applyDraft, moveNoteToTime, toggleNoteScope } from './notesEdit'

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note_001',
    video: 'v1',
    course: 'c1',
    scope: 'time',
    at: 42,
    part_title: 'Part 1',
    text: 'old text',
    shot: 'none',
    shot_error: '',
    created_at: 1000,
    updated_at: 1000,
    deleted: false,
    video_title: 'Video 1',
    course_title: 'Course 1',
    ...overrides,
  }
}

it('applyDraft returns updated note only when draft changed on a live note', () => {
  const note = makeNote()
  expect(applyDraft(note, null)).toBeNull()
  expect(applyDraft(note, 'old text')).toBeNull()
  expect(applyDraft(makeNote({ deleted: true }), 'new text')).toBeNull()
  expect(applyDraft(note, 'new text')).toEqual({ ...note, text: 'new text' })
})

it('toggleNoteScope keeps flushed draft text when switching to whole part and back', () => {
  const note = makeNote({ scope: 'time', at: 42, part_title: 'Intro', text: 'old' })
  const part = { start: 30, title: 'Main' }
  const flushed = applyDraft(note, 'typed before debounce')!
  const whole = toggleNoteScope(flushed, part)
  expect(whole.text).toBe('typed before debounce')
  expect(whole.scope).toBe('part')
  expect(whole.at).toBe(30)
  expect(whole.part_title).toBe('Main')

  const backToTime = toggleNoteScope(whole, part, 'edited again')
  expect(backToTime.text).toBe('edited again')
  expect(backToTime.scope).toBe('time')
  expect(backToTime.at).toBe(30)
})

it('whole-part round trip restores a remembered timestamp and keeps the latest text', () => {
  const note = makeNote()
  const part = { start: 30, title: 'Part 1' }
  const whole = toggleNoteScope(note, part)
  expect(toggleNoteScope(whole, part, 'latest draft', note.at)).toMatchObject({
    scope: 'time', at: 42, text: 'latest draft',
  })
})

it('move to now uses the exact video time, matching part title, and time scope', () => {
  const parts = [{ start: 60, title: 'Second' }, { start: 10, title: 'First' }]
  const note = makeNote({ scope: 'part', text: 'draft saved' })
  expect(moveNoteToTime(note, 65.25, parts)).toMatchObject({ at: 65.25, scope: 'time', part_title: 'Second', text: 'draft saved' })
  expect(moveNoteToTime(note, 30, parts).part_title).toBe('First')
  expect(moveNoteToTime(note, 0, parts).part_title).toBe('')
  expect(moveNoteToTime(note, 12, []).part_title).toBe('')
  for (const at of [NaN, Infinity, -1]) expect(() => moveNoteToTime(note, at, parts)).toThrow(RangeError)
})

const ui = vi.hoisted(() => ({ states: [] as unknown[], cursor: 0, notes: [] as Note[], remove: vi.fn(), save: vi.fn() }))
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useState: (initial: unknown) => {
    const i = ui.cursor++
    if (!(i in ui.states)) ui.states[i] = typeof initial === 'function' ? initial() : initial
    return [ui.states[i], (value: unknown) => { ui.states[i] = value }]
  },
  useEffect: () => {},
  useMemo: (fn: () => unknown) => fn(),
  useRef: (current: unknown) => ({ current }),
}))
vi.mock('../notes', () => ({ useNotes: () => ui.notes, usePendingCount: () => 0, useStorageFailed: () => false,
  removeNote: ui.remove, saveNote: ui.save, requestShot: vi.fn() }))
vi.mock('../i18n', () => ({ useT: () => zhTW }))
function nodes(tree: ReactNode): ReactElement<any>[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes)
  if (!isValidElement<{ children?: ReactNode }>(tree)) return []
  return [tree, ...nodes(tree.props.children)]
}
afterEach(() => vi.unstubAllGlobals())

it('orphan delete requires confirmation, supports cancel, and leaves live notes without a delete action', () => {
  const orphan = makeNote({ orphan: true })
  ui.notes = [orphan, makeNote({ id: 'live_001', orphan: false })]
  ui.states = []
  ui.remove.mockClear()
  const render = () => { ui.cursor = 0; return AllNotes() }
  const deleteButton = () => nodes(render()).filter(node => node.props.className === 'note-delete')
  expect(deleteButton()).toHaveLength(1)
  deleteButton()[0].props.onClick()
  expect(ui.remove).not.toHaveBeenCalled()
  expect(nodes(render()).some(node => node.props.children === zhTW.noteDeleteConfirm)).toBe(true)
  nodes(render()).find(node => node.type === 'button' && node.props.children === zhTW.noteCancel)!.props.onClick()
  expect(ui.remove).not.toHaveBeenCalled()
  expect(nodes(render()).some(node => node.props.children === zhTW.noteDeleteConfirm)).toBe(false)
  deleteButton()[0].props.onClick()
  deleteButton()[0].props.onClick()
  expect(ui.remove).toHaveBeenCalledExactlyOnceWith(orphan)
})

it('move-to-now button reads the watch video and saves time scope and the matching title', () => {
  ui.notes = [makeNote({ scope: 'part' })]
  ui.states = []
  ui.cursor = 0
  ui.save.mockClear()
  vi.stubGlobal('document', { querySelector: (selector: string) => selector === '.watch-stage video' ? { currentTime: 65.25 } : null })
  const panel = NotesPanel({ video: { id: 'v1', parts: [{ start: 0, title: 'First' }, { start: 60, title: 'Second' }] } as VideoDetail })
  const row = nodes(panel).find(node => node.props.note?.id === 'note_001')!
  ui.cursor = 0
  const tree = (row.type as Function)(row.props)
  nodes(tree).find(node => node.type === 'button' && node.props.children === zhTW.noteMoveToNow)!.props.onClick()
  expect(ui.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ at: 65.25, scope: 'time', part_title: 'Second' }))
})
