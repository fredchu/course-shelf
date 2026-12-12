import { FileDown, FileText, SkipForward, Star } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, media, type VideoDetail, type VideoOut } from '../api'
import { Label, Stamps } from '../components/Marks'
import { hasLocalCard, useNotes } from '../notes'
import { CardPanel } from '../components/CardPanel'
import { NotesPanel } from '../components/Notes'
import { SaveButton } from '../components/SaveButton'
import { clock, dayOf } from '../format'
import { flushProgress, localMeta, pendingFavorite, queueFavorite, localSrc, localSub, queueProgress, withLocalProgress } from '../offline'
import { BackgroundLog, Player } from '../player/Player'
import { href, onLink } from '../router'
import { useT, t } from '../i18n'

export function Watch({ vid }: { vid: string }) {
  const messages = useT()
  const [data, setData] = useState<{ video: VideoDetail; src: string; sub: string | null } | null>(null)
  const [error, setError] = useState('')
  const [ended, setEnded] = useState(false)
  useEffect(() => {
    let live = true
    setData(null); setError(''); setEnded(false)
    void (async () => {
      try {
        let video: VideoDetail
        const online = api.video(vid)
        // 存在手機裡的影片不等網路：1.2 秒沒回就先用手機裡的資料開播（進度以本機最新為準）
        const local = localMeta(vid)
        const quick = await Promise.race([
          online.then(v => v, () => null),
          new Promise<null>(resolve => setTimeout(() => resolve(null), 1200)),
        ])
        const stored = quick ? null : await local
        if (quick) video = quick
        else if (stored) { video = stored; online.catch(() => undefined) }
        else video = await online
        video = withLocalProgress(video)
        // 從備註頁點時間進來（/v/x?t=秒）：這次從那一刻開始播，網址拿掉 t，重新整理就回到平常的續播點
        const startAt = Number(new URLSearchParams(location.search).get('t'))
        if (startAt > 0) {
          video = { ...video, position: startAt }
          history.replaceState(history.state, '', location.pathname)
        }
        const src = await localSrc(vid)
        const sub = video.has_sub ? (src ? await localSub(vid) : media.sub(vid)) : null
        // 有小檔就播小檔（手機、電腦都一樣）：課程影片畫面看不出差別，資料量只有四分之一，跳轉重新下載也快
        const online_src = video.has_small ? media.small(vid) : media.video(vid)
        if (live) setData({ video, src: src ?? online_src, sub })
      } catch (e) { if (live) setError(e instanceof Error ? e.message : t().videoDataFailed) }
    })()
    return () => { live = false }
  }, [vid])
  const video = data?.video
  // 上一堂／下一堂的標題與日期章從課程清單拿；離線拿不到就只顯示連結
  const [neighbors, setNeighbors] = useState<{ prev: VideoOut | null; next: VideoOut | null }>({ prev: null, next: null })
  const course = video?.course
  useEffect(() => {
    if (!course) return
    // 後台已附上前後兩堂就直接用；存在手機裡的舊資料沒有，才去抓整門課
    if (video?.prev_video !== undefined || video?.next_video !== undefined) {
      setNeighbors({ prev: video.prev_video ?? null, next: video.next_video ?? null })
      return
    }
    let live = true
    setNeighbors({ prev: null, next: null })
    api.course(course).then(c => {
      const all = c.chapters.flatMap(ch => ch.videos)
      const i = all.findIndex(v => v.id === vid)
      if (live && i >= 0) setNeighbors({ prev: all[i - 1] ?? null, next: all[i + 1] ?? null })
    }).catch(() => undefined)
    return () => { live = false }
  }, [course, vid, video])
  const progress = useCallback((position: number, length: number) => {
    if (!video) return
    if (position >= length) setEnded(true)
    const p = { position, length, watched_at: Date.now() / 1000 }
    // 先持久化再送出，pagehide／離線也不會丟失最後一段進度。
    // flushProgress 透過 api.saveProgress 送出，失敗保留佇列。
    try { queueProgress(video.id, p); void flushProgress() }
    catch { void api.saveProgress(video.id, p).catch(() => {}) }
  }, [video])
  if (error) return <article className="page watch"><p className="notice" role="alert">{error}{messages.period}<a href={href.saved()} onClick={onLink}>{messages.watchSaved}</a></p></article>
  if (!data || !video || video.id !== vid) return <div className="page"><p className="loading" role="status">{messages.loadingVideo}</p></div>
  const today = dayOf(Date.now() / 1000)
  return (
    <article className={`page watch${video.parts?.length ? ' has-parts' : ''}`}>
      <header className="watch-head">
        <a className="crumb" href={href.course(video.course)} onClick={onLink}>
          <Label course={video.course} title={video.course_title} size="sm" />{video.course_title}
        </a>
        <h1>{video.title}</h1>
      </header>
      <section className="watch-stage" aria-label={messages.player}>
        <Player key={`${vid}:${data.src}`} video={video} src={data.src} subSrc={data.sub} onProgress={progress} />
      </section>
      <WatchPanels key={video.id} video={video} />
      {ended && video.next && (
        <a className="btn btn-primary watch-next" href={href.watch(video.next)} onClick={onLink}>
          <SkipForward size={16} aria-hidden />{messages.playNext}{neighbors.next ? `${messages.colon}${neighbors.next.title}` : ''}
        </a>
      )}
      <div className="watch-below">
        <article className="card watch-card">
          <table className="ledger">
            <thead><tr><th scope="col">{messages.lesson}</th><th scope="col" className="r">{messages.duration}</th><th scope="col">{messages.watchedDate}</th></tr></thead>
            <tbody>
              <Neighbor label={messages.previous} id={video.prev} video={neighbors.prev} today={today} />
              <tr className="is-current">
                <th scope="row"><span className="tag">{messages.current}</span>{video.title}</th>
                <td className="r num">{video.length ? clock(video.length) : ''}</td>
                <td><Stamps vid={video.id} days={video.stamps} today={today} /></td>
              </tr>
              <Neighbor label={messages.next} id={video.next} video={neighbors.next} today={today} />
            </tbody>
          </table>
          <footer className="pocket">
            <p className="pocket-note">{video.has_sub ? messages.subtitlesOn : messages.lessonNoSub}</p>
            <div className="pocket-actions">
              <SaveButton video={video} />
              <FavButton key={video.id} vid={video.id} initial={!!video.fav} />
              <a className="btn btn-ghost" href={video.has_small ? media.small(vid) : media.video(vid)} download><FileDown size={16} aria-hidden />{messages.saveFile}</a>
              {video.has_handout && <a className="btn btn-ghost" href={media.handout(vid)} target="_blank" rel="noreferrer"><FileText size={16} aria-hidden />{messages.handout}</a>}
            </div>
          </footer>
        </article>
        <aside className="keys" aria-labelledby="h-keys">
          <h2 id="h-keys">{messages.hotkeys}</h2>
          <dl>
            <div><dt><kbd>⌘</kbd> <kbd>]</kbd></dt><dd>{messages.doubleSpeed}</dd></div>
            <div><dt><kbd>⌘</kbd> <kbd>[</kbd></dt><dd>{messages.halveSpeed}</dd></div>
            <div><dt><kbd>Backspace</kbd></dt><dd>{messages.normalSpeed}</dd></div>
            <div><dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>{messages.seek15}</dd></div>
            <div><dt><kbd>Shift</kbd> <kbd>←</kbd> <kbd>→</kbd></dt><dd>{messages.seek60}</dd></div>
            <div><dt><kbd>B</kbd></dt><dd>{messages.addBookmark}</dd></div>
            <div><dt><kbd>T</kbd></dt><dd>{messages.theaterHelp}</dd></div>
            <div><dt>{messages.hold}</dt><dd>{messages.holdHelp}</dd></div>
          </dl>
          <BackgroundLogToggle />
        </aside>
      </div>
    </article>
  )
}

function WatchPanels({ video }: { video: VideoDetail }) {
  const messages = useT()
  const hasCard = video.has_card || hasLocalCard(video.id)
  const noteCount = useNotes(video.id).length
  const tabs = [
    ...(video.parts?.length ? [{ id: 'parts', label: messages.parts }] : []),
    { id: 'notes', label: noteCount ? `${messages.notes} ${noteCount}` : messages.notes },
    ...(hasCard ? [{ id: 'card', label: messages.learningCard }] : []),
  ]
  const [active, setActive] = useState(tabs[0].id)
  const hasTabs = tabs.length > 1
  const panelProps = (id: string) => hasTabs ? { role: 'tabpanel' as const, 'aria-labelledby': `tab-${id}` } : {}
  return <div className="watch-panels">
    {hasTabs && <div className="watch-tabs" data-bg-ignore role="tablist" aria-label={messages.lesson}>
      {tabs.map(tab => <button key={tab.id} type="button" role="tab" id={`tab-${tab.id}`} aria-controls={`panel-${tab.id}`}
        aria-selected={active === tab.id} tabIndex={active === tab.id ? 0 : -1} onClick={() => setActive(tab.id)} onKeyDown={e => {
          const index = tabs.findIndex(item => item.id === tab.id)
          const next = e.key === 'ArrowRight' ? (index + 1) % tabs.length : e.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
            : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1
          if (next < 0) return
          e.preventDefault(); e.stopPropagation()
          setActive(tabs[next].id)
          document.getElementById(`tab-${tabs[next].id}`)?.focus()
        }}>{tab.label}</button>)}
    </div>}
    {video.parts?.length ? <div id="panel-parts" {...panelProps('parts')} className={`watch-panel${active === 'parts' ? ' is-active' : ''}`}><Parts parts={video.parts} /></div> : null}
    <div id="panel-notes" {...panelProps('notes')} className={`watch-panel${active === 'notes' ? ' is-active' : ''}`}><NotesPanel video={video} /></div>
    {hasCard && <div id="panel-card" {...panelProps('card')} className={`watch-panel${active === 'card' ? ' is-active' : ''}`} data-card-slot data-bg-ignore><CardPanel video={video} /></div>}
  </div>
}

// 收藏：按了先改畫面，存不到就改回來並說明
function FavButton({ vid, initial }: { vid: string; initial: boolean }) {
  const messages = useT()
  // 手機裡還有沒送出的選擇時，以那個為準
  const [on, setOn] = useState(() => pendingFavorite(vid) ?? initial)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const toggle = () => {
    const next = !on
    setOn(next)
    setNote(null); setError(null)
    api.favorite(vid, next).catch(e => {
      if (e instanceof TypeError) { queueFavorite(vid, next); setNote(t().favoriteQueued); return }
      setOn(!next); setError(t().favoriteRejected)
    })
  }
  return (
    <>
      <button type="button" className={`btn btn-ghost fav-btn${on ? ' is-on' : ''}`} aria-pressed={on} onClick={toggle}>
        <Star size={16} aria-hidden fill={on ? 'currentColor' : 'none'} />{on ? messages.favorited : messages.favorites}
      </button>
      {note && <span className="save-note" role="status">{note}</span>}
      {error && <span className="save-error" role="alert">{error}</span>}
    </>
  )
}

// 影片裡的段落：點一行就跳到那裡開始播（像 YouTube 說明欄的章節）。
// 寬螢幕排在影片右邊、跟影片一樣高（見 player.css），正在播的那段會亮起來並捲到看得見的地方
const SIDE_PARTS = '(min-width: 1200px) and (pointer: fine)'

function Parts({ parts }: { parts: { start: number; title: string }[] }) {
  const messages = useT()
  const [now, setNow] = useState(-1)
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState(() => matchMedia(SIDE_PARTS).matches && !document.documentElement.classList.contains('theater'))
  useEffect(() => {
    const check = () => setSide(matchMedia(SIDE_PARTS).matches && !document.documentElement.classList.contains('theater'))
    const mq = matchMedia(SIDE_PARTS)
    mq.addEventListener('change', check)
    const watcher = new MutationObserver(check)
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => { mq.removeEventListener('change', check); watcher.disconnect() }
  }, [])
  // 收起時列 5 段：正在播的那段前 1 段、後 3 段
  const folded = !side && !open && parts.length > 6
  const from = folded ? Math.max(0, Math.min(now - 1, parts.length - 5)) : 0
  const shown = folded ? parts.slice(from, from + 5) : parts
  const listRef = useRef<HTMLElement>(null)
  useEffect(() => {
    // timeupdate 不會冒泡，在 document 用捕獲階段才收得到
    const tick = (e: Event) => {
      const v = e.target as HTMLVideoElement
      if (!v.closest?.('.watch-stage')) return
      let i = -1
      while (i + 1 < parts.length && parts[i + 1].start <= v.currentTime + 0.5) i++
      setNow(i)
    }
    document.addEventListener('timeupdate', tick, true)
    return () => document.removeEventListener('timeupdate', tick, true)
  }, [parts])
  useEffect(() => {
    const box = listRef.current, row = box?.querySelector<HTMLElement>('.is-now')
    // 只在段落區自己能捲動時（寬螢幕的右欄）才捲，不去動整頁
    if (!box || !row || box.scrollHeight <= box.clientHeight) return
    const top = row.offsetTop - box.clientHeight / 3
    box.scrollTo({ top, behavior: 'smooth' })
  }, [now])
  const jump = (start: number) => {
    const v = document.querySelector<HTMLVideoElement>('.watch-stage video')
    if (!v) return
    v.currentTime = start
    void v.play().catch(() => undefined)
    // 手機上段落在播放器下方，跳轉後把播放器捲回畫面裡
    const stage = document.querySelector('.watch-stage')
    if (stage && stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return (
    <aside ref={listRef} className="card parts" aria-labelledby="h-parts">
      <h2 id="h-parts">{messages.parts}<span className="parts-count num">{parts.length}</span></h2>
      <ol start={from + 1}>
        {shown.map((p, k) => (
          <li key={p.start} className={from + k === now ? 'is-now' : undefined}>
            <button type="button" onClick={() => jump(p.start)} aria-current={from + k === now ? 'true' : undefined}>
              <span className="part-time num">{clock(p.start)}</span>
              <span className="part-title">{p.title}</span>
            </button>
          </li>
        ))}
      </ol>
      {folded && <button type="button" className="parts-more" onClick={() => setOpen(true)}>{messages.expandParts(parts.length)}</button>}
    </aside>
  )
}

// 除錯用：看 iPhone 鎖定畫面時背景播放實際發生了什麼。主畫面 App 沒有網址列，所以做成頁面上的開關
function BackgroundLogToggle() {
  const messages = useT()
  const [show, setShow] = useState(() => localStorage.getItem('bglog.show') === '1')
  const toggle = () => { localStorage.setItem('bglog.show', show ? '0' : '1'); setShow(!show) }
  return (
    <>
      <button type="button" className="btn btn-ghost bglog-toggle" onClick={toggle}>{show ? messages.hideBackgroundLog : messages.backgroundLog}</button>
      {show && <BackgroundLog />}
    </>
  )
}

function Neighbor({ label, id, video, today }: { label: string; id: string | null; video: VideoOut | null; today: string }) {
  if (!id) return null
  return (
    <tr>
      <th scope="row"><span className="tag">{label}</span><a href={href.watch(id)} onClick={onLink}>{video?.title ?? label}</a></th>
      <td className="r num">{video?.length ? clock(video.length) : ''}</td>
      <td>{video && <Stamps vid={video.id} days={video.stamps} today={today} />}</td>
    </tr>
  )
}
