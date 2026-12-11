import { useEffect, type RefObject } from 'react'
import type { VideoDetail } from '../api'
import { t } from '../i18n'

// 背景播放紀錄：播放頁快捷鍵說明下面的開關打開後顯示，用來看 iPhone 鎖定時實際發生的事件順序
export const BGLOG_KEY = 'bglog'
// 只在播放頁打開「背景播放紀錄」時才記：每記一筆都要同步讀寫 localStorage
const logging = () => { try { return localStorage.getItem('bglog.show') === '1' } catch { return false } }
function log(event: string, v: HTMLVideoElement, audio: HTMLAudioElement) {
  if (!logging()) return
  try {
    const now = new Date()
    const stamp = `${now.toTimeString().slice(0, 8)}.${String(now.getMilliseconds()).padStart(3, '0')}`
    const line = `${stamp} ${event}｜${t().logState(document.visibilityState === 'hidden', v.paused, v.currentTime.toFixed(1), audio.paused, audio.currentTime.toFixed(1))}`
    const lines = JSON.parse(localStorage.getItem(BGLOG_KEY) || '[]') as string[]
    localStorage.setItem(BGLOG_KEY, JSON.stringify([...lines, line].slice(-80)))
  } catch { /* 紀錄失敗不影響播放 */ }
}

// 背景播放：iPhone 鎖定畫面時會停掉網頁裡的影片，也不准網頁在背景「開始」播任何聲音，
// 但「本來就在播的聲音播放器」可以繼續播。所以在觸控裝置上，聲音一開始就交給一個看不到的聲音播放器，
// 影片靜音只負責畫面，兩邊保持同步；鎖定畫面時聲音照播，回到畫面影片再跳到聲音播到的位置。
// iPhone 只准使用者親手點過的播放器發聲：第一次點畫面時順便替聲音播放器「解鎖」。
// 鎖定畫面／控制中心顯示課名與封面，可以播放、暫停、倒轉 15 秒／快轉 30 秒（耳機點三下／兩下也是）。
// 電腦不需要：桌面瀏覽器本來就會在背景繼續播，也不必多下載一份。
export function useBackgroundPlay(
  ref: RefObject<HTMLVideoElement | null>,
  video: VideoDetail,
  src: string,
  poster: string,
  jump: (seconds: number) => void,
  report: (position: number) => void,
) {
  useEffect(() => {
    const v = ref.current
    if (!v) return
    const dual = matchMedia('(pointer: coarse)').matches
    const audio = new Audio()
    audio.preload = 'auto'
    let unlocked = false
    let reportedAt = 0
    // 最近一次使用者親手操作的時間：只有這種暫停才連聲音一起停。
    // iPhone 鎖定時會先暫停影片，「頁面藏起來」的通知可能晚將近一秒才到，不能靠它判斷
    let userAt = 0
    const touched = () => { userAt = Date.now() }
    const hidden = () => document.visibilityState === 'hidden'
    // 聲音真的在播才把影片靜音；聲音播不起來就照舊由影片發聲
    const syncMute = () => { if (dual && !hidden()) v.muted = unlocked && !audio.paused }
    const follow = () => {
      if (Math.abs(audio.currentTime - v.currentTime) > 0.3) audio.currentTime = v.currentTime
      audio.playbackRate = v.playbackRate
    }

    const unlock = () => {
      if (unlocked || !dual) return
      unlocked = true
      audio.src = src
      audio.currentTime = v.currentTime
      void audio.play().then(() => { if (v.paused) audio.pause(); else follow() }, () => { unlocked = false })
    }
    // 跳轉時聲音先走、影片再追一次。iPhone 每次跳轉只留跳到的點之後的資料，倒轉跨過上次跳轉點就要重新下載；
    // 影片還要從前一張關鍵畫面解起，實機要 0.8～1 秒，聲音只要 0.05 秒。
    // leading：使用者跳轉、聲音已先跳過去在播；chasing：影片正在追聲音（或其他程式自己發動的跳轉）
    let leading = false
    let chasing = false
    const onPlaying = () => {
      if (!unlocked || hidden()) return
      if (!leading && !chasing) follow()
      void audio.play().catch(() => {})
    }
    // 鎖定畫面時 iPhone 會暫停影片，可能比「畫面藏起來」的通知早一點到：等一下再決定要不要跟著停聲音
    const onPause = () => {
      log(t().logVideoPause, v, audio)
      if (unlocked && Date.now() - userAt < 1000) audio.pause()
    }
    const onEnded = () => { audio.pause() }
    const onSeeking = () => {
      if (!unlocked || hidden() || chasing || audio.paused) return
      leading = true
      audio.currentTime = v.currentTime
    }
    // 影片跳好時聲音已往前播了一段：影片再往前追到聲音的位置，只追這一次。
    // 那一段剛下載好，追只要約 0.2 秒，所以多追 0.2 秒。剩下的小落差交給 onDrift
    const onSeeked = () => {
      if (!unlocked || hidden()) return
      if (chasing) { chasing = false; return }
      const ahead = audio.currentTime - v.currentTime
      const lead = leading && !audio.paused
      leading = false
      if (lead && ahead > 0.3 && ahead < 5) { chasing = true; v.currentTime = audio.currentTime + 0.2; return }
      audio.currentTime = v.currentTime
    }
    const onRate = () => { if (unlocked) audio.playbackRate = v.playbackRate }
    // 影片正在跳轉或還在等資料時不校正：回前景時影片剛跳到聲音的位置、還沒追上，拉回聲音會讓同一段重播
    const onDrift = () => {
      // 跳轉中不校正：影片跳好時，瀏覽器先發 timeupdate 才發 seeked，這裡會搶先把先走的聲音拉回去（實機量過）
      if (!unlocked || hidden() || leading || chasing || v.paused || audio.paused || v.seeking || v.readyState < 3) return
      if (Math.abs(audio.currentTime - v.currentTime) > 0.5) audio.currentTime = v.currentTime
    }
    const visibility = () => {
      log(hidden() ? t().logHidden : t().logVisible, v, audio)
      // 跳轉到一半進背景，影片不會跳完：清掉跳轉狀態
      if (hidden()) { leading = false; chasing = false }
      if (!unlocked || hidden()) return
      // 回到畫面：影片跳到聲音播到的位置。這是程式自己的跳轉，不讓聲音跟著跳
      chasing = true
      v.currentTime = audio.currentTime
      if (!audio.paused) void v.play().catch(() => {})
      syncMute()
    }
    const onAudioTime = () => {
      if (!hidden() || Date.now() - reportedAt < 5000) return
      reportedAt = Date.now()
      report(audio.currentTime)
    }
    const onAudioPause = () => { log(t().logAudioPause, v, audio); if (hidden()) report(audio.currentTime) }
    const onAudioPlaying = () => log(t().logAudioPlaying, v, audio)
    const onAudioError = () => log(t().logAudioError(audio.error?.code ?? ''), v, audio)
    const onPageHide = () => log('pagehide', v, audio)
    const onBlur = () => log(t().logBlur, v, audio)

    // 工具列卡住查原因用：記下工具列顯示／收起的時刻，與當時兩個播放器的狀態
    const skin = v.closest('.vjs-skin')
    const bar = new MutationObserver(() => {
      const open = document.querySelector('.media-popup:popover-open, .media-popup[data-open]')
      log(`${skin?.hasAttribute('data-controls-visible') ? t().logControlsVisible : t().logControlsHidden}${open ? t().logMenuOpen : ''}`, v, audio)
    })
    // 一直掛著，看到一半才打開紀錄也記得到；沒開時 log() 第一行就返回
    if (skin) bar.observe(skin, { attributes: true, attributeFilter: ['data-controls-visible'] })
    document.addEventListener('pointerup', unlock, true)
    document.addEventListener('pointerup', touched, true)
    document.addEventListener('keydown', touched, true)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('blur', onBlur)
    audio.addEventListener('playing', onAudioPlaying)
    audio.addEventListener('error', onAudioError)
    document.addEventListener('visibilitychange', visibility)
    v.addEventListener('playing', onPlaying)
    v.addEventListener('pause', onPause)
    v.addEventListener('ended', onEnded)
    v.addEventListener('seeking', onSeeking)
    v.addEventListener('seeked', onSeeked)
    v.addEventListener('ratechange', onRate)
    v.addEventListener('timeupdate', onDrift)
    audio.addEventListener('timeupdate', onAudioTime)
    audio.addEventListener('pause', onAudioPause)
    audio.addEventListener('playing', syncMute)
    audio.addEventListener('pause', syncMute)

    const session = 'mediaSession' in navigator ? navigator.mediaSession : null
    const clamp = (t: number) => Math.min(Math.max(0, t), Number.isFinite(v.duration) ? v.duration - 0.5 : t)
    const seekBoth = (t: number) => { const to = clamp(t); audio.currentTime = to; v.currentTime = to }
    const now = () => (unlocked && hidden() ? audio.currentTime : v.currentTime)
    if (session) {
      session.metadata = new MediaMetadata({
        title: video.title, artist: video.course_title, album: '課架',
        artwork: [{ src: poster, sizes: '640x360', type: 'image/jpeg' }],
      })
      const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
        ['play', () => { log(t().logLockPlay, v, audio); if (unlocked) void audio.play().catch(() => {}); if (!unlocked || !hidden()) void v.play().catch(() => {}) }],
        ['pause', () => { log(t().logLockPause, v, audio); touched(); audio.pause(); v.pause() }],
        // AirPods 點兩下／三下只送「下一首／上一首」，照並讀 Tandem 改成快轉 30／倒轉 15 秒
        ['previoustrack', () => unlocked ? seekBoth(now() - 15) : jump(-15)],
        ['nexttrack', () => unlocked ? seekBoth(now() + 30) : jump(30)],
        ['seekto', d => { if (d.seekTime != null) seekBoth(d.seekTime) }],
      ]
      for (const [action, handler] of handlers) {
        try { session.setActionHandler(action, handler) } catch { /* 這個瀏覽器不支援這個動作 */ }
      }
    }
    return () => {
      bar.disconnect()
      document.removeEventListener('pointerup', unlock, true)
      document.removeEventListener('pointerup', touched, true)
      document.removeEventListener('keydown', touched, true)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('blur', onBlur)
      audio.removeEventListener('playing', onAudioPlaying)
      audio.removeEventListener('error', onAudioError)
      document.removeEventListener('visibilitychange', visibility)
      v.removeEventListener('playing', onPlaying)
      v.removeEventListener('pause', onPause)
      v.removeEventListener('ended', onEnded)
      v.removeEventListener('seeking', onSeeking)
      v.removeEventListener('seeked', onSeeked)
      v.removeEventListener('ratechange', onRate)
      v.removeEventListener('timeupdate', onDrift)
      audio.removeEventListener('timeupdate', onAudioTime)
      audio.removeEventListener('pause', onAudioPause)
      audio.removeEventListener('playing', syncMute)
      audio.removeEventListener('pause', syncMute)
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      if (dual) v.muted = false
      if (session) {
        for (const action of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto'] as MediaSessionAction[]) {
          try { session.setActionHandler(action, null) } catch { /* 同上 */ }
        }
        session.metadata = null
      }
    }
  }, [ref, video.id, video.title, video.course_title, src, poster, jump, report])
}
