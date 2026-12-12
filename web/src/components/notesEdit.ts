import type { Note } from '../api'

export type NotePart = { start: number; title: string }

export function applyDraft(note: Note, draft: string | null): Note | null {
  if (draft === null || note.deleted || draft === note.text) return null
  return { ...note, text: draft }
}

export function toggleNoteScope(note: Note, part: NotePart, draft: string | null = null): Note {
  const base = applyDraft(note, draft) ?? note
  return {
    ...base,
    ...(base.scope === 'part'
      ? { scope: 'time' }
      : { scope: 'part', at: part.start, part_title: part.title }),
  }
}
