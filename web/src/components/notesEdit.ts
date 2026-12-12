import type { Note } from '../api'

export type NotePart = { start: number; title: string }

export function applyDraft(note: Note, draft: string | null): Note | null {
  if (draft === null || note.deleted || draft === note.text) return null
  return { ...note, text: draft }
}

export function toggleNoteScope(note: Note, part: NotePart, draft: string | null = null, previousAt?: number): Note {
  const base = applyDraft(note, draft) ?? note
  return {
    ...base,
    ...(base.scope === 'part'
      ? { scope: 'time', at: previousAt ?? base.at }
      : { scope: 'part', at: part.start, part_title: part.title }),
  }
}

export function moveNoteToTime(note: Note, at: number, parts: NotePart[]): Note {
  if (!Number.isFinite(at) || at < 0) throw new RangeError('at')
  const part = parts.filter(part => part.start <= at).sort((a, b) => b.start - a.start)[0]
  return { ...note, at, scope: 'time', part_title: part?.title ?? '' }
}
