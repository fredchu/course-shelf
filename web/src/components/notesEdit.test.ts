import { expect, it } from 'vitest'
import type { Note } from '../api'
import { applyDraft, toggleNoteScope } from './notesEdit'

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
