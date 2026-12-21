import { Check, FileText, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, media, type CourseDetail, type CourseOut, type VideoOut } from '../api'
import { FavStar } from '../components/FavStar'
import { Label, Stamps } from '../components/Marks'
import { clock, dayOf, percent } from '../format'
import type { Saved } from '../offline'
import { href, onLink } from '../router'
import { useT, unitFor } from '../i18n'

export function Course({ cid, saved, courses, tick = 0 }: { cid: string; saved: Record<string, Saved>; courses: CourseOut[]; tick?: number }) {
  const messages = useT()
  const [data, setData] = useState<CourseDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const shown = useRef<string | null>(null)
  useEffect(() => {
    let live = true
    // 換課程才清空；同一門課重抓（tick 加一）時舊內容留著，換新資料時畫面不會閃
    if (shown.current !== cid) setData(null)
    shown.current = cid
    api.course(cid).then(d => { if (live) { setData(d); setError(null) } })
      .catch(e => { if (live) setError(String(e.message || e)) })
    return () => { live = false }
  }, [cid, tick])

  const known = courses.find(c => c.id === cid)
  if (error) return <div className="page"><p className="notice" role="alert">{messages.courseFailed}{error}{messages.period}<a href={href.home()} onClick={onLink}>{messages.home}</a></p></div>
  if (!data) return <div className="page"><p className="loading">{known ? messages.openingCourse(known.title) : messages.loading}</p></div>

  const all = data.chapters.flatMap(c => c.videos)
  const next = all.find(v => v.position > 15 && !v.done) ?? all.find(v => !v.done) ?? all[0]
  const today = dayOf(Date.now() / 1000)
  const c = data.course
  const named = data.chapters.some(ch => ch.title)

  return (
    <div className="page course">
      <article className="card course-sheet">
      <header className="course-card">
        <Label course={c.id} title={c.title} size="lg" />
        <div className="course-headline">
          <h1>{c.title}</h1>
          <p className="num">{c.total} {unitFor(c.unit)}・{messages.completedCount(c.done)}{named ? messages.chapters(data.chapters.length) : ''}</p>
        </div>
        {next && (
          <a className="btn btn-primary" href={href.watch(next.id)} onClick={onLink}>
            <Play size={16} fill="currentColor" aria-hidden /><span className="btn-text">{next.position > 15 ? messages.resume : messages.start}{messages.colon}{next.title}</span>
          </a>
        )}
      </header>

      {data.chapters.map((ch, i) => (
        <section key={i} className="chapter" aria-label={ch.title || c.title}>
          {ch.title && <h2>{ch.title}</h2>}
          <table className="ledger ledger-wide">
            <thead>
              <tr>
                <th scope="col">{messages.lesson}</th>
                <th scope="col" className="r">{messages.duration}</th>
                <th scope="col">{messages.watchedDate}</th>
                <th scope="col" className="r">{messages.status}</th>
              </tr>
            </thead>
            <tbody>
              {ch.videos.map(v => <Row key={v.id} video={v} today={today} saved={!!saved[v.id]} current={v.id === next?.id} />)}
            </tbody>
          </table>
        </section>
      ))}
      </article>
    </div>
  )
}

function Row({ video, today, saved, current }: { video: VideoOut; today: string; saved: boolean; current: boolean }) {
  const messages = useT()
  const length = video.length ? clock(video.length) : video.duration_hint?.replace(/^00:/, '').replace(/^0(?=\d:)/, '') ?? ''
  return (
    <tr className={current ? 'is-current' : video.done ? 'is-done' : undefined}>
      <th scope="row">
        <FavStar vid={video.id} initial={video.fav} title={video.title}>
          <a href={href.watch(video.id)} onClick={onLink}>{video.title}</a>
          <span className="row-tags">
            {current && <span className="tag">{video.position > 15 ? messages.upToHere : messages.next}</span>}
            {!video.has_sub && <span className="tag tag-warn">{messages.noSub}</span>}
            {saved && <span className="tag tag-quiet">{messages.saved}</span>}
            {video.has_handout && <a className="tag tag-link" href={media.handout(video.id)} target="_blank" rel="noreferrer"><FileText size={12} aria-hidden />{messages.handout}</a>}
          </span>
        </FavStar>
      </th>
      <td className="r num">{length}</td>
      <td><Stamps vid={video.id} days={video.stamps} today={today} /></td>
      <td className="r num status">
        {video.done ? <span className="done"><Check size={16} aria-hidden />{messages.completed}</span>
          : video.position > 15 ? `${percent(video.position, video.length)}%` : ''}
      </td>
    </tr>
  )
}
