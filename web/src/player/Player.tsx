import { selectError, usePlayer } from '@videojs/react'
import { I18nProvider } from '@videojs/react/i18n'
import { NeutralVideoSkin, VideoPlayer, Video } from '@videojs/react/video'
import '@videojs/react/video/neutral-skin.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { RotateCcw, RotateCw } from 'lucide-react'
import { api, media, type VideoDetail } from '../api'
import { BookmarkButton } from '../components/Notes'
import { addBookmark, removeNote } from '../notes'
import { clock } from '../format'
import { RATES_MENU } from './speed'
import { maskStuckRemote } from './remoteGuard'
import { newerElsewhere, ResumeState, SendGate } from './resume'
import { BGLOG_KEY, useBackgroundPlay } from './useBackgroundPlay'
import { useCourseRate } from './useCourseRate'
import { useHoldBoost } from './useHoldBoost'
import { useHotkeys } from './useHotkeys'
import { useTheater } from './useTheater'
import './player.css'
import { useLocale, useT, t } from '../i18n'

function FatalReporter({ onFatal }: { onFatal: (message: string) => void }) {
  const error = usePlayer(selectError)?.error
  useEffect(() => {
    if (error) onFatal(error.code === 4 ? t().unsupportedVideo : t().videoFailed)
  }, [error, onFatal])
  return null
}

// 背景播放紀錄：每兩秒重讀一次，可清空（開關在播放頁的快捷鍵說明下面）
export function BackgroundLog() {
  const messages = useT()
  const read = () => { try { return JSON.parse(localStorage.getItem(BGLOG_KEY) || '[]') as string[] } catch { return [] } }
  const [lines, setLines] = useState(read)
  useEffect(() => {
    const timer = window.setInterval(() => setLines(read()), 2000)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="bglog">
      <button type="button" className="btn btn-ghost" onClick={() => { localStorage.removeItem(BGLOG_KEY); setLines([]) }}>{messages.clearLog}</button>
      <pre>{lines.slice().reverse().join('\n') || messages.noLog}</pre>
    </div>
  )
}

export function Player({ video, src, subSrc, onProgress }: {
  video: VideoDetail
  src: string
  subSrc: string | null
  onProgress: (pos: number, len: number) => void
}) {
  const messages = useT()
  const locale = useLocale()
  const ref = useRef<HTMLVideoElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const progressRef = useRef(onProgress)
  progressRef.current = onProgress
  // 所有進度都經過這裡：位置沒變不送；記下這台最後一次存的時間，回前景時拿來跟後台比
  const gate = useRef(new SendGate(video.position))
  const lastAt = useRef(video.watched_at)
  const send = useCallback((position: number, length: number) => {
    if (!gate.current.take(position)) return
    lastAt.current = Date.now() / 1000
    progressRef.current(position, length)
  }, [])
  const resume = useRef(new ResumeState(video.position))
  const retryResume = useCallback(() => {
    if (ref.current) resume.current.retry(ref.current)
  }, [])
  const [error, setError] = useState('')
  const [fakeFs, setFakeFs] = useState(false)
  const [flash, setFlash] = useState<{ text: string; n: number; duration: number; undo?: () => void } | null>(null)
  const notify = useCallback((text: string, duration = 700, undo?: () => void) => setFlash(f => ({ text, duration, undo, n: (f?.n ?? 0) + 1 })), [])
  const bookmark = useCallback(() => {
    if (!ref.current) return
    const note = addBookmark(video, ref.current.currentTime, video.parts)
    notify(t().bookmarkAdded(clock(note.at)), 4000, () => { removeNote(note); setFlash(null) })
  }, [video, notify])
  useHotkeys(ref, notify, bookmark)
  const [theater, toggleTheater] = useTheater()
  // 劇院按鈕插進播放器自己的工具列（全螢幕鍵左邊），工具列是播放器畫出來的，掛載後才找得到
  const [barEnd, setBarEnd] = useState<Element | null>(null)
  const [slider, setSlider] = useState<HTMLElement | null>(null)
  useEffect(() => {
    let frame = 0
    const find = () => {
      const end = stageRef.current?.querySelector('.video-controls-trailing')
      const bar = stageRef.current?.querySelector<HTMLElement>('.media-time-slider')
      if (end && bar) { setBarEnd(end); setSlider(bar) } else frame = requestAnimationFrame(find)
    }
    find()
    return () => cancelAnimationFrame(frame)
  }, [])
  // 假的「連線投放中」會讓工具列永遠不收（iPhone 上 AirPods 切換後），見 remoteGuard.ts
  useEffect(() => { if (ref.current) maskStuckRemote(ref.current) }, [])
  const boost = useHoldBoost(ref)
  useCourseRate(ref, video.course)
  const jump = useCallback((seconds: number) => {
    const v = ref.current
    if (!v || !Number.isFinite(v.duration)) return
    v.currentTime = Math.min(Math.max(0, v.currentTime + seconds), Math.max(0, v.duration - 0.5))
    notify(t().seekSeconds(seconds))
  }, [notify])
  const poster = src.startsWith('/offline/') ? `/offline/${encodeURIComponent(video.id)}/poster.jpg` : media.poster(video.id)
  // 背景改用聲音播放時，進度由聲音播放器回報（影片那時是暫停的）
  const reportBackground = useCallback((position: number) => {
    const v = ref.current
    if (v && resume.current.armed && Number.isFinite(v.duration) && v.duration > 0) send(position, v.duration)
  }, [send])
  // 線上看時聲音播放器抓純聲音小檔，不必再下載一次整支影片；存在手機裡的影片直接讀手機裡的檔案
  const soundSrc = !src.startsWith('/offline/') && video.has_sound ? media.sound(video.id) : src
  useBackgroundPlay(ref, video, soundSrc, poster, jump, reportBackground)
  useEffect(() => {
    if (!flash) return
    const timer = window.setTimeout(() => setFlash(null), flash.duration)
    return () => clearTimeout(timer)
  }, [flash])
  const save = useCallback(() => {
    const v = ref.current
    if (v && resume.current.canSend(v)) send(v.currentTime, v.duration)
  }, [send])
  useEffect(() => {
    // 捕捉 DOM 節點，卸載時 ref 可能已被 React 清空。
    const v = ref.current
    const flush = () => {
      if (v && resume.current.canSend(v)) send(v.currentTime, v.duration)
    }
    // 回到前景且暫停中：別台裝置看得比較新，就跳到那裡（手機頁面一直開著、改用電腦看完再回來的情況）
    const sync = () => {
      if (!v || !v.paused) return
      const here = { position: v.currentTime, at: lastAt.current }
      void api.video(video.id).then(remote => {
        const to = newerElsewhere(here, remote)
        if (to === null || !v.paused || v.currentTime !== here.position) return
        gate.current = new SendGate(to)
        lastAt.current = remote.watched_at
        v.currentTime = to
      }, () => {})
    }
    const visibility = () => { if (document.visibilityState === 'hidden') flush(); else sync() }
    const timer = window.setInterval(() => { if (v && !v.paused) flush() }, 5000)
    window.addEventListener('pagehide', flush)
    window.addEventListener('pageshow', sync)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('pageshow', sync)
      document.removeEventListener('visibilitychange', visibility)
      flush()
      // 離開播放頁要明確停掉影片：iPhone Safari 對已移除的影片元素常會繼續讀取，
      // 播手機裡的影片時這些讀取全卡在背景程式，排在後面的清單讀取就一直等
      if (v) { v.pause(); v.removeAttribute('src'); v.load() }
    }
  }, [])
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const d = document as Document & { webkitFullscreenEnabled?: boolean }
    const click = (e: MouseEvent) => {
      if (d.fullscreenEnabled || d.webkitFullscreenEnabled) return
      if (!(e.target instanceof Element) || !e.target.closest('.video-controls-fullscreen-button')) return
      e.preventDefault(); e.stopPropagation(); setFakeFs(f => !f)
    }
    stage.addEventListener('click', click, true)
    return () => stage.removeEventListener('click', click, true)
  }, [])
  // 手機打橫自動進全螢幕（高度限 500 以下，iPad 打橫不算）；轉回直的時，只有打橫自動進去的才自動離開
  useEffect(() => {
    const landscape = matchMedia('(orientation: landscape) and (pointer: coarse) and (max-height: 500px)')
    let auto = false
    const change = () => {
      if (landscape.matches) { auto = true; setFakeFs(true) }
      else if (auto) { auto = false; setFakeFs(false) }
    }
    change()
    landscape.addEventListener('change', change)
    return () => landscape.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    if (!fakeFs) return
    const previous = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setFakeFs(false) }
    window.addEventListener('keydown', escape)
    return () => { document.documentElement.style.overflow = previous; window.removeEventListener('keydown', escape) }
  }, [fakeFs])
  const chapters = useChapters(video.parts)
  return (
    <>
    <div ref={stageRef} className={`stage${fakeFs ? ' is-fs' : ''}`}>
      <I18nProvider locale={locale}>
        {/* 10.7.1 的 VideoPlayer 本身就是 provider，沒有 .Provider 靜態成員。 */}
        <VideoPlayer defaultPlaybackRates={RATES_MENU}>
          <FatalReporter onFatal={setError} />
          <NeutralVideoSkin className="vjs-skin">
            <Video ref={ref} src={src} poster={poster}
              playsInline preload="metadata"
              onLoadedMetadata={retryResume} onLoadedData={retryResume} onCanPlay={retryResume} onPlay={retryResume}
              onPlaying={() => { if (ref.current) resume.current.playing(ref.current) }}
              onSeeked={() => { if (ref.current) resume.current.seeked(ref.current) }}
              onRateChange={() => { if (ref.current) notify(`${ref.current.playbackRate}×`) }}
              onPause={save} onEnded={save}
              onError={() => setError(ref.current?.error?.code === 4 ? t().unsupportedVideo : t().videoFailed)}>
              {video.has_sub && subSrc && <track kind="subtitles" srcLang="zh-TW" label={messages.chinese} src={subSrc} default />}
              {chapters && <track kind="chapters" srcLang="zh-TW" label={messages.parts} src={chapters} default />}
            </Video>
            {/* 手機版仿 YouTube：中央大播放鍵兩旁倒轉／快轉 15 秒（樣式見 player.css）。
                放在播放器裡面：按它才算「有在操作」，按鈕不會在連按時自己收起來 */}
            <button type="button" className="skip skip-prev" onClick={() => jump(-15)} aria-label={messages.rewind15}><RotateCcw size={30} aria-hidden /><span>15</span></button>
            <button type="button" className="skip skip-next" onClick={() => jump(15)} aria-label={messages.forward15}><RotateCw size={30} aria-hidden /><span>15</span></button>
            {barEnd && createPortal(
              <><BookmarkButton onClick={bookmark} />
              <button type="button" className="media-button theater-button" onClick={toggleTheater} aria-pressed={theater}
                aria-label={theater ? messages.exitTheater : messages.theater} title={theater ? messages.exitTheaterTitle : messages.theaterTitle}>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  {theater ? <rect x="5" y="7" width="14" height="10" rx="1.5" /> : <rect x="2" y="6" width="20" height="12" rx="1.5" />}
                </svg>
              </button></>, barEnd)}
            {slider && video.parts?.length ? createPortal(<PausedPart video={ref} parts={video.parts} bar={slider} />, slider) : null}
          </NeutralVideoSkin>
        </VideoPlayer>
      </I18nProvider>
      {boost ? <div className="player-flash" role="status">{messages.boosting}</div>
        : flash && <div className="player-flash" role="status">{flash.text}
          {flash.undo && <button type="button" className="player-flash-undo" onClick={flash.undo}>{messages.undo}</button>}</div>}
      {error && <p className="player-error" role="alert">{error}</p>}
      {fakeFs && (
        <button className="player-exit" type="button" onClick={() => setFakeFs(false)} aria-label={messages.exitFullscreen} title={messages.exitFullscreen}>
          {/* 跟並讀 Tandem 同一個圖示：四個角往內收 */}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true">
            <path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" />
          </svg>
        </button>
      )}
    </div>
    <BookmarkButton onClick={bookmark} persistent />
    </>
  )
}

// 段落轉成章節軌：播放器的進度條會照段落切開，滑過顯示段落標題。在本機產生，離線也有
function useChapters(parts: VideoDetail['parts']) {
  const url = useMemo(() => {
    if (!parts?.length) return null
    const t = (sec: number) => new Date(sec * 1000).toISOString().slice(11, 23)
    const cues = parts.map((p, i) => `${t(p.start)} --> ${t(parts[i + 1]?.start ?? 86399)}\n${p.title}`)
    return URL.createObjectURL(new Blob([`WEBVTT\n\n${cues.join('\n\n')}\n`], { type: 'text/vtt' }))
  }, [parts])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  return url
}

// 工具列出現時（播放或暫停都算），在進度條目前位置上方標出所在段落：劇院、全螢幕、手機都沒有段落欄可看
function PausedPart({ video, parts, bar }: { video: React.RefObject<HTMLVideoElement | null>; parts: { start: number; title: string }[]; bar: HTMLElement }) {
  const [at, setAt] = useState<{ index: number; ratio: number } | null>(null)
  const label = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const v = video.current
    if (!v) return
    const update = () => {
      if (!(v.currentTime > 0) || !Number.isFinite(v.duration) || v.duration <= 0) { setAt(null); return }
      let index = 0
      while (index + 1 < parts.length && parts[index + 1].start <= v.currentTime + 0.5) index++
      setAt({ index, ratio: Math.min(1, v.currentTime / v.duration) })
    }
    update()
    const events = ['pause', 'play', 'seeked', 'timeupdate', 'loadedmetadata', 'durationchange']
    events.forEach(e => v.addEventListener(e, update))
    return () => events.forEach(e => v.removeEventListener(e, update))
  }, [video, parts])
  // 標籤中心對準目前位置，碰到進度條兩端就停住，不超出畫面
  useLayoutEffect(() => {
    const el = label.current
    if (!el || !at) return
    const width = bar.clientWidth
    const half = el.offsetWidth / 2
    el.style.left = `${Math.min(Math.max(at.ratio * width, half), Math.max(half, width - half))}px`
  }, [at, bar])
  if (!at) return null
  return <div ref={label} className="paused-part" aria-hidden>{parts[at.index].title}</div>
}
