import { Bookmark } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Note, VideoDetail } from '../api'
import { clock } from '../format'
import { useT } from '../i18n'
import { removeNote, requestShot, saveNote, useNotes, usePendingCount, useStorageFailed } from '../notes'
import { applyDraft, moveNoteToTime, toggleNoteScope } from './notesEdit'

export function BookmarkButton({ onClick, persistent = false }: { onClick: () => void; persistent?: boolean }) {
  const messages = useT()
  return <button type="button" data-bg-ignore className={persistent ? 'btn btn-ghost bookmark-persistent' : 'media-button bookmark-button'}
    onClick={onClick} aria-label={messages.addBookmark} title={messages.addBookmark}>
    <Bookmark size={20} aria-hidden />{persistent && messages.bookmark}
  </button>
}

export function NotesPanel({ video }: { video: VideoDetail }) {
  const messages = useT()
  const notes = useNotes(video.id)
  const pending = usePendingCount()
  const storageFailed = useStorageFailed()
  return <aside className="card notes-panel" data-bg-ignore aria-labelledby="h-notes">
    <header><h2 id="h-notes">{messages.notes}</h2>{pending > 0 && <span className="num" role="status">{messages.notesPending(pending)}</span>}</header>
    {storageFailed && <p className="notes-warning" role="alert">{messages.notesStorageFailed}</p>}
    {notes.length ? <ol>{notes.map(note => <NoteRow key={note.id} note={note} parts={video.parts} />)}</ol> : <p className="notes-empty">{messages.notesEmpty}</p>}
  </aside>
}

function NoteRow({ note, parts = [] }: { note: Note; parts: VideoDetail['parts'] }) {
  const messages = useT()
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [text, setText] = useState(note.text)
  const previousAt = useRef<number | undefined>(undefined)
  const latest = useRef(note)
  latest.current = note
  const draft = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const flush = (): Note => {
    clearTimeout(timer.current)
    const value = draft.current
    draft.current = null
    const updated = applyDraft(latest.current, value)
    if (updated) {
      latest.current = updated
      saveNote(updated)
    }
    return latest.current
  }
  // # ponytail: 單欄 800 ms 防抖即可；離線排隊與衝突合併沿用 notes.ts。
  useEffect(() => () => { flush() }, [])
  const part = parts.filter(p => p.start <= note.at).at(-1) ?? parts[0]
  const jump = () => {
    const v = document.querySelector<HTMLVideoElement>('.watch-stage video')
    if (!v) return
    v.currentTime = note.at
    void v.play().catch(() => undefined)
    const stage = document.querySelector('.watch-stage')
    if (stage && stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const shotReason = ({ audio: messages.noteShotAudio, no_video: messages.noteShotNoVideo,
    beyond_end: messages.noteShotBeyondEnd, ffmpeg: messages.noteShotFfmpeg } as Record<string, string>)[note.shot_error] ?? messages.noteShotUnknown
  return <li className="note-row">
    <div className="note-heading"><button type="button" className="note-time num" onClick={jump}>{clock(note.at)}</button><span>{note.part_title}</span></div>
    {editing ? <textarea autoFocus aria-label={messages.editNote} value={text}
      onFocus={e => { const len = e.currentTarget.value.length; e.currentTarget.setSelectionRange(len, len) }}
      onChange={e => {
        setText(e.target.value)
        draft.current = e.target.value
        clearTimeout(timer.current)
        timer.current = setTimeout(flush, 800)
      }} onBlur={() => { flush(); setEditing(false) }} />
      : <button type="button" className={`note-text${note.text ? '' : ' is-empty'}`} aria-label={messages.editNoteText(note.text || messages.bookmark)}
        onClick={() => { setText(note.text); setEditing(true) }}>{note.text || messages.bookmark}</button>}
    {note.shot === 'ok' && <img className="note-shot" loading="lazy" src={`/api/notes/shot/${encodeURIComponent(note.id)}.jpg?v=${note.updated_at}`} alt={messages.noteShotAlt(clock(note.at))} />}
    {note.shot === 'failed' && <p className="notes-warning">{messages.noteShotFailed(shotReason)}</p>}
    <div className="note-actions">
      {note.shot !== 'ok' && <button type="button" onClick={() => requestShot(note.id)}>{note.shot === 'failed' ? messages.noteRetry : messages.noteShot}</button>}
      <button type="button" onClick={() => {
        const player = document.querySelector<HTMLVideoElement>('.watch-stage video')
        if (!player) return
        const next = moveNoteToTime(flush(), player.currentTime, parts)
        previousAt.current = undefined
        latest.current = next
        saveNote(next)
      }}>{messages.noteMoveToNow}</button>
      {part && <button type="button" aria-pressed={note.scope === 'part'} onClick={() => {
        const current = flush()
        if (current.scope === 'time') previousAt.current = current.at
        const next = toggleNoteScope(current, part, null, previousAt.current)
        latest.current = next
        saveNote(next)
      }}>{messages.noteWholePart}</button>}
      {confirm ? <div className="note-confirm"><span>{messages.noteDeleteConfirm}</span>
        <button type="button" className="note-delete" onClick={() => { clearTimeout(timer.current); draft.current = null; removeNote(latest.current) }}>{messages.delete}</button>
        <button type="button" onClick={() => setConfirm(false)}>{messages.noteCancel}</button></div>
        : <button type="button" className="note-delete" onClick={() => setConfirm(true)}>{messages.delete}</button>}
    </div>
  </li>
}
