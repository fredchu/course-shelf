import { Download, ExternalLink, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Note } from '../api'
import { Label } from '../components/Marks'
import { clock } from '../format'
import { useT } from '../i18n'
import { removeNote, useNotes, usePendingCount, useStorageFailed } from '../notes'
import { href, onLink } from '../router'

type ExportTarget = { kind: 'course' | 'video'; id: string; title: string }
type VideoGroup = { id: string; title: string; orphan: boolean; notes: Note[] }
type CourseGroup = { id: string; title: string; count: number; videos: VideoGroup[] }

export function Notes() {
  const messages = useT()
  const notes = useNotes('')
  const pending = usePendingCount()
  const storageFailed = useStorageFailed()
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [selectedCourse, setSelectedCourse] = useState('')
  const [exportTarget, setExportTarget] = useState<ExportTarget | null>(null)
  const [subs, setSubs] = useState(false)
  const [card, setCard] = useState(true)
  const dialogRef = useRef<HTMLDialogElement>(null)

  const courses = useMemo(() => {
    const map = new Map<string, string>()
    for (const note of notes) {
      const existing = map.get(note.course)
      if (!existing) map.set(note.course, note.course_title || note.course)
    }
    return [...map.entries()].map(([id, title]) => ({ id, title }))
  }, [notes])

  const activeCourse = courses.some(c => c.id === selectedCourse) ? selectedCourse : ''

  const filtered = useMemo(
    () => (activeCourse ? notes.filter(n => n.course === activeCourse) : notes),
    [notes, activeCourse],
  )

  const groups = useMemo<CourseGroup[]>(() => {
    const courseMap = new Map<string, { group: CourseGroup; videos: Map<string, VideoGroup> }>()
    for (const note of filtered) {
      let courseEntry = courseMap.get(note.course)
      if (!courseEntry) {
        courseEntry = {
          group: { id: note.course, title: note.course_title || note.course, count: 0, videos: [] },
          videos: new Map(),
        }
        courseMap.set(note.course, courseEntry)
      }
      courseEntry.group.count += 1
      let videoGroup = courseEntry.videos.get(note.video)
      if (!videoGroup) {
        videoGroup = {
          id: note.video,
          title: note.video_title || note.video,
          orphan: Boolean(note.orphan),
          notes: [],
        }
        courseEntry.videos.set(note.video, videoGroup)
        courseEntry.group.videos.push(videoGroup)
      } else if (note.orphan) {
        videoGroup.orphan = true
      }
      videoGroup.notes.push(note)
    }
    return [...courseMap.values()].map(entry => entry.group)
  }, [filtered])

  const openExport = (target: ExportTarget) => {
    setSubs(false)
    setCard(true)
    setExportTarget(target)
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (exportTarget && !dialog.open) dialog.showModal()
    else if (!exportTarget && dialog.open) dialog.close()
  }, [exportTarget])

  const exportQuery = exportTarget
    ? new URLSearchParams({
        [exportTarget.kind]: exportTarget.id,
        subs: subs ? '1' : '0',
        card: card ? '1' : '0',
      }).toString()
    : ''

  return (
    <div className="page notes-page">
      <div className="section-head">
        <h1>{messages.allNotes}</h1>
        <p className="section-meta num">
          {messages.notesCount(filtered.length)}
          {pending > 0 && <span className="notes-pending" role="status">・{messages.notesPending(pending)}</span>}
        </p>
      </div>

      {storageFailed && <p className="notice notes-warning" role="alert">{messages.notesStorageFailed}</p>}

      {notes.length > 0 && (
        <div className="notes-toolbar">
          <label className="notes-filter">
            <span className="notes-filter-label">{messages.filterByCourse}</span>
            <select value={activeCourse} onChange={e => setSelectedCourse(e.target.value)}>
              <option value="">{messages.allCourses}</option>
              {courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>
        </div>
      )}

      {notes.length === 0 ? (
        <div className="card empty-card">
          <p className="card-title">{messages.noNotes}</p>
          <p>{messages.allNotesHelp}</p>
        </div>
      ) : (
        <div className="notes-groups">
          {groups.map(course => (
            <section key={course.id} className="notes-course" aria-label={course.title}>
              <header className="notes-course-head">
                <div className="notes-course-title">
                  <Label course={course.id} title={course.title} size="sm" />
                  <h2>{course.title}</h2>
                  <span className="section-meta num">{messages.notesCount(course.count)}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost notes-export-btn"
                  aria-label={messages.exportNotesFor(course.title)}
                  onClick={() => openExport({ kind: 'course', id: course.id, title: course.title })}
                >
                  <Download size={16} aria-hidden />{messages.exportNotes}
                </button>
              </header>

              <div className="notes-videos">
                {course.videos.map(video => (
                  <article key={video.id} className="notes-video">
                    <header className="notes-video-head">
                      <div className="notes-video-title">
                        <h3>
                          {video.orphan
                            ? <span>{video.title}</span>
                            : <a href={href.watch(video.id)} onClick={onLink}>{video.title}</a>}
                        </h3>
                        {video.orphan && <span className="tag tag-warn">{messages.noteOrphan}</span>}
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost notes-export-btn"
                        aria-label={messages.exportNotesFor(video.title)}
                        onClick={() => openExport({ kind: 'video', id: video.id, title: video.title })}
                      >
                        <Download size={16} aria-hidden />{messages.exportNotes}
                      </button>
                    </header>

                    <ol className="notes-list">
                      {video.notes.map(note => (
                        <li key={note.id} className="notes-item">
                          <div className="notes-item-head">
                            {note.orphan
                              ? <span className="note-time num">{clock(note.at)}</span>
                              : <a className="note-time num" href={href.watch(note.video, note.at)} onClick={onLink}>{clock(note.at)}</a>}
                            {note.part_title && <span className="note-part">{note.part_title}</span>}
                          </div>
                          <p className={`note-body${note.text ? '' : ' is-empty'}`}>
                            {note.text || messages.bookmark}
                          </p>
                          {note.shot === 'ok' && (
                            <img
                              className="note-shot"
                              loading="lazy"
                              src={`/api/notes/shot/${encodeURIComponent(note.id)}.jpg?v=${note.updated_at}`}
                              alt={messages.noteShotAlt(clock(note.at))}
                            />
                          )}
                          {note.orphan && <div className="note-actions" data-bg-ignore>
                            {deleteId === note.id ? <div className="note-confirm"><span>{messages.noteDeleteConfirm}</span>
                              <button type="button" className="note-delete" onClick={() => { removeNote(note); setDeleteId(null) }}>{messages.delete}</button>
                              <button type="button" onClick={() => setDeleteId(null)}>{messages.noteCancel}</button></div>
                              : <button type="button" className="note-delete" onClick={() => setDeleteId(note.id)}>{messages.delete}</button>}
                          </div>}
                        </li>
                      ))}
                    </ol>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <dialog
        ref={dialogRef}
        className="export-dialog"
        aria-labelledby="export-dialog-title"
        onClose={() => setExportTarget(null)}
        onClick={e => { if (e.target === e.currentTarget) setExportTarget(null) }}
      >
        {exportTarget && (
          <div className="export-dialog-body">
            <header className="export-dialog-head">
              <div>
                <h2 id="export-dialog-title">{messages.exportNotes}</h2>
                <p className="export-dialog-target">{exportTarget.title}</p>
              </div>
              <button
                type="button"
                className="btn btn-icon export-dialog-close"
                aria-label={messages.close}
                onClick={() => setExportTarget(null)}
              >
                <X size={18} aria-hidden />
              </button>
            </header>

            <div className="export-options">
              <label className="export-option">
                <input type="checkbox" checked={subs} onChange={e => setSubs(e.target.checked)} />
                <span>{messages.exportSubs}</span>
              </label>
              <label className="export-option">
                <input type="checkbox" checked={card} onChange={e => setCard(e.target.checked)} />
                <span>{messages.exportCard}</span>
              </label>
            </div>

            <div className="export-actions">
              <a className="btn btn-primary" href={`/api/notes/export.zip?${exportQuery}`} download="">
                <Download size={16} aria-hidden />{messages.exportZip}
              </a>
              <a className="btn btn-ghost" href={`/api/notes/export.html?${exportQuery}`} target="_blank" rel="noreferrer">
                <ExternalLink size={16} aria-hidden />{messages.exportHtml}
              </a>
            </div>

            <p className="export-hint">{messages.exportPrintHint}</p>
          </div>
        )}
      </dialog>
    </div>
  )
}
