import { Headphones, Play, RotateCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, media, type CourseOut, type Home as HomeData, type VideoOut } from '../api'
import { Label, Stamp, Stamps } from '../components/Marks'
import { SaveButton } from '../components/SaveButton'
import { clock, dayOf, lastSeen, percent, remaining } from '../format'
import { isNative, latestProgress, type Saved } from '../offline'
import { href, onLink } from '../router'
import { useT, t } from '../i18n'
import { LanguagePicker } from '../components/LanguagePicker'
import { ThemePicker } from '../components/ThemePicker'

export function Home({ data, fresh, error, saved, loading = false, loadedAt = null, onRefresh }: {
  data: HomeData | null; fresh: boolean; error: string | null; saved: Record<string, Saved>
  loading?: boolean; loadedAt?: number | null; onRefresh?: () => void
}) {
  const messages = useT()
  // 還沒拿到伺服器的新資料：第一屏先列手機裡存好的影片，不必等網路也能馬上點開看
  const onDevice = fresh || isNative() ? [] : Object.values(saved)
  const offline = !fresh && error !== null
  if (!data || (offline && onDevice.length)) {
    return (
      <div className="page home">
        {offline ? <p className="notice" role="alert">{messages.serverPrefix(error)}{onDevice.length ? messages.onlySaved : messages.noSavedEither}</p>
          : <p className="loading" role="status">{messages.connecting}</p>}
        {onDevice.length > 0 && <OnDevice items={onDevice} first />}
        <div className="prefs language-home"><LanguagePicker /><ThemePicker /></div>
      </div>
    )
  }
  const others = data.continuing.filter(v => v.id !== data.resume?.id).slice(0, 4)
  const courses = [...data.courses].sort((a, b) =>
    (a.rank ?? 0) - (b.rank ?? 0) || (b.last_watched_at - a.last_watched_at))

  return (
    <div className="page home">
      <header className="page-head">
        <p className="today">{todayLine()}</p>
        {onRefresh && (
          <div className="refresh">
            {loadedAt && !loading && <span className="refresh-at num">{messages.updated(clockOf(loadedAt))}</span>}
            <button type="button" className="btn btn-ghost refresh-btn" onClick={onRefresh} disabled={loading}>
              <RotateCw size={16} aria-hidden className={loading ? 'spin' : undefined} />{loading ? messages.refreshing : messages.refresh}
            </button>
          </div>
        )}
      </header>
      {!fresh && <p className="notice" role="status">{offline ? messages.serverPrefix(error) + messages.previousList : messages.cachedList}</p>}
      {fresh && !data.ok && <p className="notice" role="alert">{messages.folderUnavailable}{messages.folderProblem(data.problem)}</p>}
      {onDevice.length > 0 && <OnDevice items={onDevice} />}

      <section aria-labelledby="h-resume">
        <div className="section-head">
          <h1 id="h-resume">{messages.resume}</h1>
          {data.resume && <p className="section-meta">{messages.last(lastSeen(data.resume.watched_at))}</p>}
        </div>
        {data.resume ? <ResumeCard video={data.resume} /> : <FirstVisit courses={courses} />}
      </section>

      {(data.favorites?.length ?? 0) > 0 && (
        <section aria-labelledby="h-favs">
          <div className="section-head">
            <h2 id="h-favs">{messages.favorites}</h2>
            <a className="section-meta" href={href.favs()} onClick={onLink}>{data.favorites!.length > 4 ? messages.allVideos(data.favorites!.length) : messages.videos(data.favorites!.length)}</a>
          </div>
          <ul className="half-grid">
            {data.favorites!.slice(0, 4).map(v => <li key={v.id}><ShelfCard video={v} saved={!!saved[v.id]} /></li>)}
          </ul>
        </section>
      )}

      {others.length > 0 && (
        <section aria-labelledby="h-half">
          <div className="section-head">
            <h2 id="h-half">{messages.continuing}</h2>
            <p className="section-meta">{messages.lessons(others.length)}</p>
          </div>
          <ul className="half-grid">
            {others.map(v => <li key={v.id}><HalfCard video={v} saved={!!saved[v.id]} /></li>)}
          </ul>
        </section>
      )}

      <Fresh videos={data.fresh ?? []} saved={saved} />

      <section id="courses" aria-labelledby="h-courses">
        <div className="section-head">
          <h2 id="h-courses">{messages.allCourses}</h2>
          <p className="section-meta">{messages.courses(courses.length)}</p>
        </div>
        <CourseTable courses={courses} />
      </section>
      <div className="prefs language-home"><LanguagePicker /><ThemePicker /></div>
    </div>
  )
}

// 手機裡的影片：最近看過的排前面，沒看過的照存進來的時間
function OnDevice({ items, first = false }: { items: Saved[]; first?: boolean }) {
  const messages = useT()
  const list = items.map(s => ({ s, p: latestProgress(s.id) }))
    .sort((a, b) => (b.p?.watched_at ?? 0) - (a.p?.watched_at ?? 0) || b.s.savedAt - a.s.savedAt)
  return (
    <section aria-labelledby="h-device">
      <div className="section-head">
        {first ? <h1 id="h-device">{messages.saved}</h1> : <h2 id="h-device">{messages.saved}</h2>}
        <p className="section-meta">{messages.offlineCount(list.length)}</p>
      </div>
      <ul className="half-grid">
        {list.map(({ s, p }) => (
          <li key={s.id}>
            <a className="half" href={href.watch(s.id)} onClick={onLink}>
              <span className="half-top">
                <Label course={s.course} title={s.course_title} size="sm" />
                <span className="half-course">{s.course_title}</span>
              </span>
              <span className="half-title">{s.title}</span>
              <span className="meter" aria-hidden><span style={{ width: `${p ? percent(p.position, p.length) : 0}%` }} /></span>
              <span className="half-foot num">
                {p ? <><span>{clock(p.position)} / {clock(p.length)}</span><span>{messages.left(remaining(p.position, p.length))}</span></>
                  : <span>{messages.unwatched}{s.hasSub ? '' : messages.noSubSuffix}</span>}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

function clockOf(ms: number) {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function todayLine() {
  const d = new Date()
  return t().today(dayOf(d.getTime() / 1000), d.getDay())
}

// 接著看：左邊是影片畫面，右邊是抽出一半的借書卡
function ResumeCard({ video }: { video: VideoOut }) {
  const messages = useT()
  const [around, setAround] = useState<{ prev: VideoOut | null; next: VideoOut | null }>({ prev: null, next: null })
  useEffect(() => {
    let live = true
    api.course(video.course).then(c => {
      const all = c.chapters.flatMap(ch => ch.videos)
      const i = all.findIndex(v => v.id === video.id)
      if (live && i >= 0) setAround({ prev: all[i - 1] ?? null, next: all[i + 1] ?? null })
    }).catch(() => undefined)
    return () => { live = false }
  }, [video.course, video.id])
  const today = dayOf(Date.now() / 1000)
  const pct = percent(video.position, video.length)

  return (
    <div className="resume">
      <a className="resume-frame" href={href.watch(video.id)} onClick={onLink} aria-label={messages.continueTitle(video.title)}>
        {/* 純聲音沒有畫面可當封面；封面抓不到也要真的藏起來（樣式的 display:block 會蓋過 hidden 屬性，iPhone 上會變破圖問號） */}
        {video.kind === 'audio'
          ? <span className="frame-audio" aria-hidden><Headphones size={56} strokeWidth={1.5} /></span>
          : <img src={media.poster(video.id)} alt="" loading="eager" onError={e => { e.currentTarget.style.display = 'none' }} />}
        <span className="frame-play" aria-hidden><Play size={28} fill="currentColor" /></span>
        <span className="frame-caption">
          <span className="frame-title">{video.title}</span>
          <span className="frame-bar" aria-hidden><span style={{ width: `${pct}%` }} /></span>
        </span>
      </a>
      <article className="card resume-card">
        <header className="card-head">
          <Label course={video.course} title={video.course_title} />
          <a className="card-course" href={href.course(video.course)} onClick={onLink}>{video.course_title}</a>
        </header>
        <h2 className="card-title">{video.title}</h2>
        <p className="card-time">
          <span className="num">{clock(video.position)} / {clock(video.length)}</span>
          <span className="num ink">{pct}%</span>
        </p>
        <table className="ledger">
          <thead><tr><th scope="col">{messages.lesson}</th><th scope="col" className="r">{messages.duration}</th><th scope="col">{messages.watchedDate}</th></tr></thead>
          <tbody>
            {around.prev && <LedgerRow video={around.prev} today={today} />}
            <LedgerRow video={video} today={today} current />
            {around.next && <LedgerRow video={around.next} today={today} next />}
          </tbody>
        </table>
        <footer className="pocket">
          <p className="pocket-note">{messages.leftPrefix}<span className="num">{remaining(video.position, video.length)}</span>{video.has_sub ? '' : messages.noSubSuffix}</p>
          <div className="pocket-actions">
            <a className="btn btn-primary" href={href.watch(video.id)} onClick={onLink}><Play size={16} fill="currentColor" aria-hidden />{messages.continuePlay}</a>
            <SaveButton video={video} />
          </div>
        </footer>
      </article>
    </div>
  )
}

function LedgerRow({ video, today, current = false, next = false }: { video: VideoOut; today: string; current?: boolean; next?: boolean }) {
  const messages = useT()
  return (
    <tr className={current ? 'is-current' : undefined}>
      <th scope="row">
        {next && <span className="tag">{messages.next}</span>}
        <a href={href.watch(video.id)} onClick={onLink}>{video.title}</a>
        {current && <span className="sr-only">{messages.currentAside}</span>}
      </th>
      <td className="r num">{video.length ? clock(video.length) : video.duration_hint?.replace(/^00:/, '').replace(/^0(?=\d:)/, '') ?? ''}</td>
      <td><Stamps vid={video.id} days={video.stamps} today={today} /></td>
    </tr>
  )
}

function HalfCard({ video, saved }: { video: VideoOut; saved: boolean }) {
  const messages = useT()
  const pct = percent(video.position, video.length)
  return (
    <a className="half" href={href.watch(video.id)} onClick={onLink}>
      <span className="half-top">
        <Label course={video.course} title={video.course_title} size="sm" />
        <span className="half-course">{video.course_title}</span>
        {saved && <span className="tag tag-quiet">{messages.saved}</span>}
      </span>
      <span className="half-title">{video.title}</span>
      <span className="meter" aria-hidden><span style={{ width: `${pct}%` }} /></span>
      <span className="half-foot num">
        <span>{clock(video.position)} / {clock(video.length)}</span>
        <span>{messages.left(remaining(video.position, video.length))}</span>
      </span>
    </a>
  )
}

// 新上架：最近 14 天放上來、還沒開始看的。先列 4 支（手機上一支一行，太多會把下面擠到很遠），其他按一下才展開
function Fresh({ videos, saved }: { videos: VideoOut[]; saved: Record<string, Saved> }) {
  const messages = useT()
  const [all, setAll] = useState(false)
  if (!videos.length) return null
  const shown = all ? videos : videos.slice(0, 4)
  return (
    <section aria-labelledby="h-fresh">
      <div className="section-head">
        <h2 id="h-fresh">{messages.fresh}</h2>
        <p className="section-meta">{messages.freshCount(videos.length)}</p>
      </div>
      <ul className="half-grid">
        {shown.map(v => <li key={v.id}><ShelfCard video={v} saved={!!saved[v.id]} fresh /></li>)}
      </ul>
      {videos.length > shown.length && (
        <button type="button" className="btn btn-ghost more-btn" onClick={() => setAll(true)}>{messages.showMore(videos.length - shown.length)}</button>
      )}
    </section>
  )
}

// 新上架與收藏用的卡片：看過的顯示進度，沒看過的顯示長度
export function ShelfCard({ video, saved, fresh = false }: { video: VideoOut; saved: boolean; fresh?: boolean }) {
  const messages = useT()
  const started = video.position > 0 && video.length > 0
  const day = video.shelved_at ? new Date(video.shelved_at * 1000) : null
  return (
    <a className="half" href={href.watch(video.id)} onClick={onLink}>
      <span className="half-top">
        <Label course={video.course} title={video.course_title} size="sm" />
        <span className="half-course">{video.course_title}</span>
        {saved && <span className="tag tag-quiet">{messages.saved}</span>}
      </span>
      <span className="half-title">{video.title}</span>
      {started && <span className="meter" aria-hidden><span style={{ width: `${percent(video.position, video.length)}%` }} /></span>}
      <span className="half-foot num">
        {started ? <><span>{clock(video.position)} / {clock(video.length)}</span><span>{video.done ? messages.finished : messages.left(remaining(video.position, video.length))}</span></>
          : <><span>{video.duration_hint ? video.duration_hint.replace(/^00:/, '') : messages.unwatched}</span>
            {fresh && day && <span>{messages.shelved(`${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`)}</span>}</>}
      </span>
    </a>
  )
}

function FirstVisit({ courses }: { courses: CourseOut[] }) {
  const messages = useT()
  const first = courses[0]
  return (
    <div className="card empty-card">
      <p className="card-title">{messages.firstVisit}</p>
      <p>{messages.firstVisitHelp}</p>
      {first && <a className="btn btn-primary" href={href.course(first.id)} onClick={onLink}>{messages.openCourse(first.title)}</a>}
    </div>
  )
}

function CourseTable({ courses }: { courses: CourseOut[] }) {
  const messages = useT()
  if (!courses.length) return <p className="notice">{messages.noCourses}</p>
  return (
    <table className="loans">
      <thead>
        <tr>
          <th scope="col" className="c-label">{messages.label}</th>
          <th scope="col">{messages.course}</th>
          <th scope="col" className="r">{messages.units}</th>
          <th scope="col" className="r">{messages.completed}</th>
          <th scope="col" className="c-meter">{messages.progress}</th>
          <th scope="col">{messages.lastBorrowed}</th>
        </tr>
      </thead>
      <tbody>
        {courses.map(c => (
          <tr key={c.id}>
            <td className="c-label"><Label course={c.id} title={c.title} /></td>
            <th scope="row"><a href={href.course(c.id)} onClick={onLink}>{c.title}</a></th>
            <td className="r num">{c.total}</td>
            <td className="r num">{c.done}</td>
            <td className="c-meter"><span className="meter" aria-label={messages.completedOf(c.done, c.total)}><span style={{ width: `${c.total ? (c.done / c.total) * 100 : 0}%` }} /></span></td>
            <td>{c.last_watched_at ? <Stamp day={dayOf(c.last_watched_at)} /> : <span className="muted">{messages.neverBorrowed}</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
