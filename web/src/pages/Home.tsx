import { Headphones, Play, RotateCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, media, type CourseOut, type Home as HomeData, type VideoOut } from '../api'
import { Label, Stamp, Stamps } from '../components/Marks'
import { SaveButton } from '../components/SaveButton'
import { clock, dayOf, lastSeen, percent, remaining } from '../format'
import { latestProgress, type Saved } from '../offline'
import { href, onLink } from '../router'

export function Home({ data, fresh, error, saved, loading = false, loadedAt = null, onRefresh }: {
  data: HomeData | null; fresh: boolean; error: string | null; saved: Record<string, Saved>
  loading?: boolean; loadedAt?: number | null; onRefresh?: () => void
}) {
  // 還沒拿到伺服器的新資料：第一屏先列手機裡存好的影片，不必等網路也能馬上點開看
  const onDevice = fresh ? [] : Object.values(saved)
  const offline = !fresh && error !== null
  if (!data || (offline && onDevice.length)) {
    return (
      <div className="page home">
        {offline ? <p className="notice" role="alert">連不上伺服器（{error}），{onDevice.length ? '只列出已下載的影片。' : '也還沒有下載任何影片。'}</p>
          : <p className="loading" role="status">連線中…</p>}
        {onDevice.length > 0 && <OnDevice items={onDevice} first />}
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
            {loadedAt && !loading && <span className="refresh-at num">{clockOf(loadedAt)} 更新</span>}
            <button type="button" className="btn btn-ghost refresh-btn" onClick={onRefresh} disabled={loading}>
              <RotateCw size={16} aria-hidden className={loading ? 'spin' : undefined} />{loading ? '更新中…' : '重新整理'}
            </button>
          </div>
        )}
      </header>
      {!fresh && <p className="notice" role="status">{offline ? `連不上伺服器（${error}），以下是上次的清單。` : '連線中，先顯示已下載的影片和上次的清單。'}</p>}
      {fresh && !data.ok && <p className="notice" role="alert">讀不到影片資料夾（NAS 沒連上或資料夾不見了），先顯示上次的清單：{data.problem}</p>}
      {onDevice.length > 0 && <OnDevice items={onDevice} />}

      <section aria-labelledby="h-resume">
        <div className="section-head">
          <h1 id="h-resume">接著看</h1>
          {data.resume && <p className="section-meta">上次 {lastSeen(data.resume.watched_at)}</p>}
        </div>
        {data.resume ? <ResumeCard video={data.resume} /> : <FirstVisit courses={courses} />}
      </section>

      {(data.favorites?.length ?? 0) > 0 && (
        <section aria-labelledby="h-favs">
          <div className="section-head">
            <h2 id="h-favs">收藏</h2>
            <a className="section-meta" href={href.favs()} onClick={onLink}>{data.favorites!.length > 4 ? `全部 ${data.favorites!.length} 支` : `${data.favorites!.length} 支`}</a>
          </div>
          <ul className="half-grid">
            {data.favorites!.slice(0, 4).map(v => <li key={v.id}><ShelfCard video={v} saved={!!saved[v.id]} /></li>)}
          </ul>
        </section>
      )}

      {others.length > 0 && (
        <section aria-labelledby="h-half">
          <div className="section-head">
            <h2 id="h-half">看到一半</h2>
            <p className="section-meta">{others.length} 堂</p>
          </div>
          <ul className="half-grid">
            {others.map(v => <li key={v.id}><HalfCard video={v} saved={!!saved[v.id]} /></li>)}
          </ul>
        </section>
      )}

      <Fresh videos={data.fresh ?? []} saved={saved} />

      <section id="courses" aria-labelledby="h-courses">
        <div className="section-head">
          <h2 id="h-courses">全部課程</h2>
          <p className="section-meta">{courses.length} 門</p>
        </div>
        <CourseTable courses={courses} />
      </section>
    </div>
  )
}

// 手機裡的影片：最近看過的排前面，沒看過的照存進來的時間
function OnDevice({ items, first = false }: { items: Saved[]; first?: boolean }) {
  const list = items.map(s => ({ s, p: latestProgress(s.id) }))
    .sort((a, b) => (b.p?.watched_at ?? 0) - (a.p?.watched_at ?? 0) || b.s.savedAt - a.s.savedAt)
  return (
    <section aria-labelledby="h-device">
      <div className="section-head">
        {first ? <h1 id="h-device">已下載</h1> : <h2 id="h-device">已下載</h2>}
        <p className="section-meta">{list.length} 支・沒網路也能看</p>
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
                {p ? <><span>{clock(p.position)} / {clock(p.length)}</span><span>剩 {remaining(p.position, p.length)}</span></>
                  : <span>還沒看{s.hasSub ? '' : '・無字幕'}</span>}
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
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} 週${'日一二三四五六'[d.getDay()]}`
}

// 接著看：左邊是影片畫面，右邊是抽出一半的借書卡
function ResumeCard({ video }: { video: VideoOut }) {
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
      <a className="resume-frame" href={href.watch(video.id)} onClick={onLink} aria-label={`繼續播放 ${video.title}`}>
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
          <thead><tr><th scope="col">堂次</th><th scope="col" className="r">長度</th><th scope="col">觀看日期</th></tr></thead>
          <tbody>
            {around.prev && <LedgerRow video={around.prev} today={today} />}
            <LedgerRow video={video} today={today} current />
            {around.next && <LedgerRow video={around.next} today={today} next />}
          </tbody>
        </table>
        <footer className="pocket">
          <p className="pocket-note">剩 <span className="num">{remaining(video.position, video.length)}</span>{video.has_sub ? '' : '・無字幕'}</p>
          <div className="pocket-actions">
            <a className="btn btn-primary" href={href.watch(video.id)} onClick={onLink}><Play size={16} fill="currentColor" aria-hidden />繼續播放</a>
            <SaveButton video={video} />
          </div>
        </footer>
      </article>
    </div>
  )
}

function LedgerRow({ video, today, current = false, next = false }: { video: VideoOut; today: string; current?: boolean; next?: boolean }) {
  return (
    <tr className={current ? 'is-current' : undefined}>
      <th scope="row">
        {next && <span className="tag">下一堂</span>}
        <a href={href.watch(video.id)} onClick={onLink}>{video.title}</a>
        {current && <span className="sr-only">（這一堂）</span>}
      </th>
      <td className="r num">{video.length ? clock(video.length) : video.duration_hint?.replace(/^00:/, '').replace(/^0(?=\d:)/, '') ?? ''}</td>
      <td><Stamps vid={video.id} days={video.stamps} today={today} /></td>
    </tr>
  )
}

function HalfCard({ video, saved }: { video: VideoOut; saved: boolean }) {
  const pct = percent(video.position, video.length)
  return (
    <a className="half" href={href.watch(video.id)} onClick={onLink}>
      <span className="half-top">
        <Label course={video.course} title={video.course_title} size="sm" />
        <span className="half-course">{video.course_title}</span>
        {saved && <span className="tag tag-quiet">已下載</span>}
      </span>
      <span className="half-title">{video.title}</span>
      <span className="meter" aria-hidden><span style={{ width: `${pct}%` }} /></span>
      <span className="half-foot num">
        <span>{clock(video.position)} / {clock(video.length)}</span>
        <span>剩 {remaining(video.position, video.length)}</span>
      </span>
    </a>
  )
}

// 新上架：最近 14 天放上來、還沒開始看的。先列 4 支（手機上一支一行，太多會把下面擠到很遠），其他按一下才展開
function Fresh({ videos, saved }: { videos: VideoOut[]; saved: Record<string, Saved> }) {
  const [all, setAll] = useState(false)
  if (!videos.length) return null
  const shown = all ? videos : videos.slice(0, 4)
  return (
    <section aria-labelledby="h-fresh">
      <div className="section-head">
        <h2 id="h-fresh">新上架</h2>
        <p className="section-meta">最近 14 天・{videos.length} 支還沒看</p>
      </div>
      <ul className="half-grid">
        {shown.map(v => <li key={v.id}><ShelfCard video={v} saved={!!saved[v.id]} fresh /></li>)}
      </ul>
      {videos.length > shown.length && (
        <button type="button" className="btn btn-ghost more-btn" onClick={() => setAll(true)}>再顯示 {videos.length - shown.length} 支</button>
      )}
    </section>
  )
}

// 新上架與收藏用的卡片：看過的顯示進度，沒看過的顯示長度
export function ShelfCard({ video, saved, fresh = false }: { video: VideoOut; saved: boolean; fresh?: boolean }) {
  const started = video.position > 0 && video.length > 0
  const day = video.shelved_at ? new Date(video.shelved_at * 1000) : null
  return (
    <a className="half" href={href.watch(video.id)} onClick={onLink}>
      <span className="half-top">
        <Label course={video.course} title={video.course_title} size="sm" />
        <span className="half-course">{video.course_title}</span>
        {saved && <span className="tag tag-quiet">已下載</span>}
      </span>
      <span className="half-title">{video.title}</span>
      {started && <span className="meter" aria-hidden><span style={{ width: `${percent(video.position, video.length)}%` }} /></span>}
      <span className="half-foot num">
        {started ? <><span>{clock(video.position)} / {clock(video.length)}</span><span>{video.done ? '看完了' : `剩 ${remaining(video.position, video.length)}`}</span></>
          : <><span>{video.duration_hint ? video.duration_hint.replace(/^00:/, '') : '還沒看'}</span>
            {fresh && day && <span>{String(day.getMonth() + 1).padStart(2, '0')}-{String(day.getDate()).padStart(2, '0')} 上架</span>}</>}
      </span>
    </a>
  )
}

function FirstVisit({ courses }: { courses: CourseOut[] }) {
  const first = courses[0]
  return (
    <div className="card empty-card">
      <p className="card-title">還沒開始看任何一堂。</p>
      <p>從課程挑一堂開始，看過的地方會蓋上日期章，下次打開就從這裡接著看。</p>
      {first && <a className="btn btn-primary" href={href.course(first.id)} onClick={onLink}>打開「{first.title}」</a>}
    </div>
  )
}

function CourseTable({ courses }: { courses: CourseOut[] }) {
  if (!courses.length) return <p className="notice">還沒有任何課程。把影片放進課架讀的資料夾後就會出現。</p>
  return (
    <table className="loans">
      <thead>
        <tr>
          <th scope="col" className="c-label">書標</th>
          <th scope="col">課程</th>
          <th scope="col" className="r">單元</th>
          <th scope="col" className="r">看完</th>
          <th scope="col" className="c-meter">進度</th>
          <th scope="col">最近借閱</th>
        </tr>
      </thead>
      <tbody>
        {courses.map(c => (
          <tr key={c.id}>
            <td className="c-label"><Label course={c.id} title={c.title} /></td>
            <th scope="row"><a href={href.course(c.id)} onClick={onLink}>{c.title}</a></th>
            <td className="r num">{c.total}</td>
            <td className="r num">{c.done}</td>
            <td className="c-meter"><span className="meter" aria-label={`看完 ${c.done} / ${c.total}`}><span style={{ width: `${c.total ? (c.done / c.total) * 100 : 0}%` }} /></span></td>
            <td>{c.last_watched_at ? <Stamp day={dayOf(c.last_watched_at)} /> : <span className="muted">未借閱</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
