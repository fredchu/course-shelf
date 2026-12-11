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
    const onPlaying = () => {
      if (!unlocked || hidden()) return
      follow()
      void audio.play().catch(() => {})
    }
    // 鎖定畫面時 iPhone 會暫停影片，可能比「畫面藏起來」的通知早一點到：等一下再決定要不要跟著停聲音
    const onPause = () => {
      log(t().logVideoPause, v, audio)
      if (unlocked && Date.now() - userAt < 1000) audio.pause()
    }
    const onEnded = () => { audio.pause() }
    // 影片跳轉時先把聲音靜音：iPhone 影片倒轉可能要一兩秒才跳好，聲音照播會先在新位置播一段、
    // 影片跳好後又被拉回重播。不能暫停聲音：iPhone 只准在手指點下去那一刻開始播，跳好後叫不動（實機量過）
    // 聲音跳到還沒載入的地方要約 0.4 秒，跳好時已落後影片那麼多：跳好後在已載入的範圍再對一次（實機 1～2 毫秒），
    // 對好才開聲音。只補這一次，不會一直重跳
    let realign = false
    const onSeeking = () => { if (unlocked && !hidden() && !audio.paused) audio.muted = true }
    const onSeeked = () => {
      if (!unlocked || hidden()) return
      realign = true
      audio.currentTime = v.currentTime
    }
    const onAudioSeeked = () => {
      if (!realign) return
      realign = false
      if (!hidden() && Math.abs(audio.currentTime - v.currentTime) > 0.1) audio.currentTime = v.currentTime
      audio.muted = false
    }
    const onRate = () => { if (unlocked) audio.playbackRate = v.playbackRate }
    // 影片正在跳轉或還在等資料時不校正：回前景時影片剛跳到聲音的位置、還沒追上，拉回聲音會讓同一段重播
    const onDrift = () => {
      if (!unlocked || hidden() || v.paused || audio.paused || v.seeking || v.readyState < 3) return
      if (Math.abs(audio.currentTime - v.currentTime) > 0.5) audio.currentTime = v.currentTime
    }
    const visibility = () => {
      log(hidden() ? t().logHidden : t().logVisible, v, audio)
      // 跳轉到一半進背景，影片不會跳完：聲音不能一直靜音
      if (hidden()) audio.muted = false
      if (!unlocked || hidden()) return
      // 回到畫面：影片跳到聲音播到的位置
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
    audio.addEventListener('seeked', onAudioSeeked)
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
      audio.removeEventListener('seeked', onAudioSeeked)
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
