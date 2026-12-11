import { Check, FileText, Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, media, type CourseDetail, type CourseOut, type VideoOut } from '../api'
import { Label, Stamps } from '../components/Marks'
import { clock, dayOf, percent } from '../format'
import type { Saved } from '../offline'
import { href, onLink } from '../router'

export function Course({ cid, saved, courses }: { cid: string; saved: Record<string, Saved>; courses: CourseOut[] }) {
  const [data, setData] = useState<CourseDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setData(null)
    api.course(cid).then(d => { if (live) { setData(d); setError(null) } })
      .catch(e => { if (live) setError(String(e.message || e)) })
    return () => { live = false }
  }, [cid])

  const known = courses.find(c => c.id === cid)
  if (error) return <div className="page"><p className="notice" role="alert">打不開這門課：{error}。<a href={href.home()} onClick={onLink}>回首頁</a></p></div>
  if (!data) return <div className="page"><p className="loading">{known ? `打開「${known.title}」…` : '載入中…'}</p></div>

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
          <p className="num">{c.total} {c.unit ?? '集'}・看完 {c.done}{named ? `・${data.chapters.length} 章` : ''}</p>
        </div>
        {next && (
          <a className="btn btn-primary" href={href.watch(next.id)} onClick={onLink}>
            <Play size={16} fill="currentColor" aria-hidden /><span className="btn-text">{next.position > 15 ? '接著看' : '開始看'}：{next.title}</span>
          </a>
        )}
      </header>

      {data.chapters.map((ch, i) => (
        <section key={i} className="chapter" aria-label={ch.title || c.title}>
          {ch.title && <h2>{ch.title}</h2>}
          <table className="ledger ledger-wide">
            <thead>
              <tr>
                <th scope="col">堂次</th>
                <th scope="col" className="r">長度</th>
                <th scope="col">觀看日期</th>
                <th scope="col" className="r">狀態</th>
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
  const length = video.length ? clock(video.length) : video.duration_hint?.replace(/^00:/, '').replace(/^0(?=\d:)/, '') ?? ''
  return (
    <tr className={current ? 'is-current' : video.done ? 'is-done' : undefined}>
      <th scope="row"><div className="row-title">
        <a href={href.watch(video.id)} onClick={onLink}>{video.title}</a>
        <span className="row-tags">
          {current && <span className="tag">{video.position > 15 ? '看到這裡' : '下一堂'}</span>}
          {!video.has_sub && <span className="tag tag-warn">無字幕</span>}
          {saved && <span className="tag tag-quiet">已下載</span>}
          {video.has_handout && <a className="tag tag-link" href={media.handout(video.id)} target="_blank" rel="noreferrer"><FileText size={12} aria-hidden />講義</a>}
        </span>
      </div></th>
      <td className="r num">{length}</td>
      <td><Stamps vid={video.id} days={video.stamps} today={today} /></td>
      <td className="r num status">
        {video.done ? <span className="done"><Check size={16} aria-hidden />看完</span>
          : video.position > 15 ? `${percent(video.position, video.length)}%` : ''}
      </td>
    </tr>
  )
}
