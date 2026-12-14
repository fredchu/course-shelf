import { useEffect, type RefObject } from 'react'
import { isBgIgnored } from './bgIgnore'
import type { VideoDetail } from '../api'
import { t } from '../i18n'

// 背景播放紀錄：播放頁快捷鍵說明下面的開關打開後顯示，用來看 iPhone 鎖定時實際發生的事件順序
export const BGLOG_KEY = 'bglog'
const LEAD_KEY = 'bg.lead'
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
    outbox.push(line)
    if (outbox.length > 2000) outbox.splice(0, outbox.length - 2000)
  } catch { /* 紀錄失敗不影響播放 */ }
}
// 紀錄也送回伺服器（/api/bglog），在外面測完回家再讀，不必接線。送不出去就留著下次再送
const outbox: string[] = []
function sendLog(leaving: boolean) {
  if (!outbox.length) return
  const lines = outbox.splice(0, 500)
  const body = JSON.stringify({ lines })
  if (leaving && navigator.sendBeacon?.('/api/bglog', new Blob([body], { type: 'application/json' }))) return
  void fetch('/api/bglog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true })
    .then(r => { if (!r.ok) throw new Error(String(r.status)) })
    .catch(() => { outbox.unshift(...lines) })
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
    const touched = (e?: Event) => {
      if (isBgIgnored(e?.target ?? null)) return
      userAt = Date.now()
    }
    const hidden = () => document.visibilityState === 'hidden'
    // 聲音真的在播才把影片靜音；聲音播不起來就照舊由影片發聲
    const syncMute = () => { if (dual && !hidden()) v.muted = unlocked && !audio.paused }
    const follow = () => {
      if (starting) return
      if (Math.abs(audio.currentTime - v.currentTime) > 0.3 * (v.playbackRate || 1)) audio.currentTime = v.currentTime
      audio.playbackRate = v.playbackRate
    }

    // 一進頁面就先載入聲音，而且直接從續播點載，第一次按播放時聲音才不會晚好幾秒才出來
    // 聲音還沒拿到長度前不直接設位置，先記著，拿到長度再跳：iPhone 第一次打開時聲音位置停在設的值不動、
    // 實際卻從頭播（12-12 實機紀錄，⚠️ 原因還沒確定）
    let audioTo: number | null = null
    const seekAudio = (to: number) => {
      if (audio.readyState >= 1) { audioTo = null; audio.currentTime = to } else audioTo = to
    }
    const audioPos = () => audioTo ?? audio.currentTime
    const onAudioMeta = () => { if (audioTo !== null) { const to = audioTo; audioTo = null; audio.currentTime = to } }
    audio.addEventListener('loadedmetadata', onAudioMeta)
    if (dual) { audio.src = src; if (video.position > 0) seekAudio(video.position) }
    // 影片還沒拿到長度前，續播點還沒套上、影片停在 0 秒：這時按播放，聲音從續播點開始，
    // 等續播的跳轉發生時不拉聲音，改讓畫面追過來（實機量過：否則先聽到開頭幾秒才跳走）。
    // 續播跳轉之前，影片在 0 秒開始播、或先跳一次 0 秒，都不能把聲音拉回 0 秒（實機量過：聲音先在續播點、
    // 被拉回開頭，影片跳到續播點又拉回去）。拿到長度後 5 秒還沒等到續播跳轉就放掉，照一般同步
    // 影片拿到資料可能要等十幾秒，聲音這段時間一直往前播，所以認續播跳轉要看「跳到續播點」，不看離聲音多近。
    // 跳到後畫面不管差多遠都往前追聲音（far），不把聲音拉回去重播
    let starting = false
    let far = false
    let startTimer = 0
    const onMeta = () => {
      if (!starting) return
      clearTimeout(startTimer)
      startTimer = window.setTimeout(() => { starting = false }, 5000)
    }
    // iPhone 同時只讓一個有聲音的播放器播：影片沒靜音就開始播，會把剛起步的聲音中止（AbortError，實機量過），
    // 所以叫聲音播之前先把影片靜音；聲音播不起來再讓影片出聲
    const unlock = () => {
      if (unlocked || !dual) return
      unlocked = true
      log(t().logUnlock, v, audio)
      starting = v.readyState < 1 && video.position > 0
      const from = starting ? video.position : v.currentTime
      if (Math.abs(audioPos() - from) > 0.3) seekAudio(from)
      v.muted = true
      void audio.play().then(() => { if (v.paused) audio.pause(); else follow() }, () => { unlocked = false; v.muted = false })
    }
    // 跳轉時聲音先走、影片再追。iPhone 每次跳轉只留跳到的點之後的資料，倒轉跨過上次跳轉點就要重新下載；
    // 影片還要從前一張關鍵畫面解起，實機要 0.5～2.4 秒，聲音只要 0.05 秒。
    // leading：使用者跳轉、聲音已先跳過去在播。chaseTo：影片正在追的目標時間（程式自己發動的跳轉），
    // 用目標時間認自己的跳轉，使用者在追的途中再跳也分得出來。兩者 5 秒沒動靜一定清掉，不會卡住
    let leading = false
    let chaseTo: number | null = null
    let tries = 0
    // 提前量：畫面要跳到聲音前面多少秒，跳完、播穩了剛好對上。實機量到影片跳好（seeked）後還會再停約 0.3 秒，
    // 所以不能用「跳好那一刻」的差距判斷，要等播穩 1 秒再量（checkAt），用量到的差修正提前量，記在這支手機上。
    // 以前用跳好那一刻量、差 0.2 秒又再追，結果每 3 秒追一次、每次都差 0.3～0.45 秒，畫面一直斷斷續續（實機量過）
    let lead = Math.min(1.5, Math.max(0.05, Number(localStorage.getItem(LEAD_KEY)) || 0.15))
    let usedLead = lead
    let checkAt = 0
    // 平常自動校正一分鐘最多三次，追不准也不會一直跳
    const driftChases: number[] = []
    let settleTimer = 0
    let driftAt = 0
    const rate = () => v.playbackRate || 1
    const busy = () => starting || leading || chaseTo !== null || checkAt !== 0
    const settle = () => {
      clearTimeout(settleTimer)
      settleTimer = window.setTimeout(() => { leading = false; chaseTo = null; checkAt = 0 }, 5000)
    }
    const chase = (by: number) => {
      const to = audio.currentTime + by * rate()
      const target = Number.isFinite(v.duration) ? Math.min(to, v.duration - 0.5) : to
      usedLead = by
      chaseTo = target
      checkAt = 0
      log(t().logChase(target.toFixed(2)), v, audio)
      tries += 1
      settle()
      v.currentTime = target
    }
    const onPlaying = () => {
      if (!unlocked || hidden()) return
      // 聲音本來就在播（例如鎖定時一直播、解鎖時 iPhone 自己把影片播起來，可能比「頁面回來」的通知早到）：
      // 聲音為準，畫面追過去；拉聲音回影片的位置會整段倒回鎖定那一刻（12-14 實機紀錄）
      if (!audio.paused) {
        if (!busy() && Math.abs(audio.currentTime - v.currentTime) > 0.2 * rate()) { tries = 0; chase(lead) }
        return
      }
      if (!busy()) follow()
      void audio.play().catch(() => {})
    }
    // 鎖定畫面時 iPhone 會暫停影片，可能比「畫面藏起來」的通知早一點到：等一下再決定要不要跟著停聲音
    const onPause = () => {
      log(t().logVideoPause, v, audio)
      if (reviving) { reviving = false; return }
      if (unlocked && Date.now() - userAt < 1000) audio.pause()
    }
    const onEnded = () => { audio.pause() }
    const onSeeking = () => {
      if (!unlocked || hidden()) return
      if (chaseTo !== null && Math.abs(v.currentTime - chaseTo) < 0.1) return
      chaseTo = null
      if (audio.paused) return
      // 只認跳到續播點的那一次；在那之前的其他跳轉不動聲音
      if (starting) {
        if (Math.abs(video.position - v.currentTime) >= 1) return
        starting = false
        clearTimeout(startTimer)
        far = true
        leading = true
        settle()
        return
      }
      // 使用者跳轉：聲音跳到使用者要的點，影片直接改跳到「聲音播穩時會到的位置」，只跳一次。
      // 以前影片先跳到同一點、跳好再追聲音，等於跳兩次，畫面停住兩次（實機紀錄：跳一次要停 0.5～1.5 秒）
      audio.currentTime = v.currentTime
      tries = 0
      chase(lead)
    }
    // 影片跳好時聲音已往前播了一段：影片往前追到聲音的位置，盡量不動聲音（動了就會重播或漏聽）。
    // 跳好後等播穩 1 秒再量（見 onDrift 的 checkAt），還差超過 0.12 秒就再追一次
    const onSeeked = () => {
      // 還沒開始播：聲音先跳到影片的位置預載（例如續播點），第一次按播放才不會等聲音去抓資料
      if (!unlocked) { if (dual && !v.seeking && Math.abs(audioPos() - v.currentTime) > 0.3) seekAudio(v.currentTime); return }
      if (hidden() || v.seeking || starting) return
      const ahead = audio.currentTime - v.currentTime
      if (chaseTo !== null) {
        log(t().logChased(ahead.toFixed(3)), v, audio)
        chaseTo = null
        if (audio.paused) return
        // 差太多（例如畫面跳到檔尾）才把聲音對到畫面；其他等播穩再量
        if (ahead >= 5 * rate() || ahead <= -2 * rate()) { audio.currentTime = v.currentTime; return }
        checkAt = Date.now() + 1000
        settle()
        return
      }
      if (leading && !audio.paused) {
        leading = false
        tries = 0
        const limit = far ? Infinity : 5 * rate()
        far = false
        if (ahead > 0.12 * rate() && ahead < limit) chase(lead)
        return
      }
      leading = false
      audio.currentTime = v.currentTime
    }
    const onRate = () => { if (unlocked) audio.playbackRate = v.playbackRate }
    // 差超過 0.2 秒就讓畫面去追聲音（聲音落後也一樣，畫面倒回一點點），不動聲音：動聲音會重播或漏聽，
    // 而且聲音跳過去還要等資料，實機量到跳完反而落後 0.25 秒、又不到門檻，就一直差著。
    // 跳轉中不校正：影片跳好時，瀏覽器先發 timeupdate 才發 seeked，這裡會搶先把先走的聲音拉回去（實機量過）。
    // 聲音還在跳或在等資料時也不動，校正過一次就等 3 秒：否則聲音跳一次的時間又超過門檻，會無限重跳
    const onDrift = () => {
      if (!unlocked || hidden() || v.paused || audio.paused || v.seeking || audio.seeking) return
      if (v.readyState < 3 || audio.readyState < 3) return
      const gap = audio.currentTime - v.currentTime
      if (checkAt) {
        if (Date.now() < checkAt) return
        checkAt = 0
        // 跟舊值各取一半：剛跳過沒下載的地方會特別慢，別讓一次就把提前量拉偏
        lead = Math.min(1.5, Math.max(0.05, (lead + usedLead + gap / rate()) / 2))
        try { localStorage.setItem(LEAD_KEY, lead.toFixed(3)) } catch { /* 記不住就下次重學 */ }
        log(t().logSettled(gap.toFixed(3), lead.toFixed(2)), v, audio)
        if (Math.abs(gap) > 0.12 * rate() && tries < 2) chase(lead)
        driftAt = Date.now()
        return
      }
      if (busy() || Date.now() - driftAt < 3000) return
      if (Math.abs(gap) <= 0.2 * rate()) return
      const now = Date.now()
      while (driftChases.length && now - driftChases[0] > 60000) driftChases.shift()
      if (driftChases.length >= 3) return
      driftChases.push(now)
      driftAt = now
      tries = 0
      chase(lead)
    }
    const visibility = () => {
      log(hidden() ? t().logHidden : t().logVisible, v, audio)
      if (hidden()) sendLog(true)
      // 跳轉到一半進背景，影片不會跳完：清掉跳轉狀態
      if (hidden()) { leading = false; chaseTo = null; checkAt = 0 }
      if (!unlocked || hidden()) return
      // 回到畫面：影片追到聲音播到的位置，跟跳轉時同一套追法
      // 影片先播起來時 onPlaying 已經發動追趕，不再跳第二次
      tries = 0
      if (chaseTo === null) chase(audio.paused ? 0 : lead)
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
    // 查第一次打開聲音不對的原因：聲音播放器載入過程的事件與狀態（readyState、networkState、seeking）
    const audioEvents = ['loadstart', 'loadedmetadata', 'canplay', 'waiting', 'stalled', 'seeking', 'seeked', 'emptied', 'abort']
    const onAudioEvent = (e: Event) => log(`audio ${e.type} rs${audio.readyState} ns${audio.networkState}${audio.seeking ? ' seeking' : ''}`, v, audio)
    for (const name of audioEvents) audio.addEventListener(name, onAudioEvent)

    // 量影音差：紀錄打開時，兩邊都在播就每秒記一次「聲音減影片」幾秒，另外每 5 秒把紀錄送回伺服器
    // 播放位置是播放器自己報的，畫面有沒有真的換格要另外數：每秒實際畫出幾格、最後一格是影片第幾秒
    let frames = 0, lastFrame = -1, frameHandle = 0
    const countFrame = (_: number, meta: VideoFrameCallbackMetadata) => {
      frames++; lastFrame = meta.mediaTime
      frameHandle = v.requestVideoFrameCallback(countFrame)
    }
    if ('requestVideoFrameCallback' in v) frameHandle = v.requestVideoFrameCallback(countFrame)
    // iPhone 倒轉後有時畫面停在某一格不再更新，播放位置和聲音照走（實機重現：H.264、HEVC 都會）。
    // 連續 2 秒沒畫出新的一格就算卡住：先原地重跳一次，還不行就讓影片停一下再播；每段卡住最多救兩次
    let still = 0, revives = 0, reviving = false
    const videoState = () => {
      const b = v.buffered
      let range = 'none'
      for (let i = 0; i < b.length; i++) if (b.start(i) <= v.currentTime && v.currentTime <= b.end(i)) range = `${b.start(i).toFixed(1)}-${b.end(i).toFixed(1)}`
      return ` rs${v.readyState} ns${v.networkState} buf${range}`
    }
    const revive = () => {
      revives += 1
      if (revives === 1) {
        log(`${t().logFrozenReseek}${videoState()}`, v, audio)
        usedLead = 0
        settle()
        chaseTo = audio.currentTime
        v.currentTime = audio.currentTime
      } else {
        log(`${t().logFrozenRestart}${videoState()}`, v, audio)
        reviving = true
        v.pause()
        void v.play().catch(() => {}).finally(() => { reviving = false })
      }
    }
    const meter = window.setInterval(() => {
      const shown = frames
      frames = 0
      const playing = unlocked && !hidden() && !v.paused && !audio.paused && !v.seeking && !audio.seeking
      if (!playing || v.readyState < 3) still = 0
      else if ('requestVideoFrameCallback' in v) {
        if (shown > 0) { if (revives) log(t().logFrozenRecovered(revives), v, audio); still = 0; revives = 0 }
        else if (++still >= 2 && revives < 2) { still = 0; revive() }
      }
      if (!logging() || !playing) return
      const frameNote = 'requestVideoFrameCallback' in v ? ` ▣${shown}@${lastFrame.toFixed(1)}${shown ? '' : videoState()}` : ''
      log(t().logGap((audio.currentTime - v.currentTime).toFixed(3)) + frameNote, v, audio)
    }, 1000)
    const sender = window.setInterval(() => sendLog(false), 5000)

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
    v.addEventListener('loadedmetadata', onMeta)
    v.addEventListener('seeked', onSeeked)
    v.addEventListener('ratechange', onRate)
    v.addEventListener('timeupdate', onDrift)
    audio.addEventListener('timeupdate', onAudioTime)
    audio.addEventListener('pause', onAudioPause)
    audio.addEventListener('playing', syncMute)
    audio.addEventListener('pause', syncMute)

    const session = 'mediaSession' in navigator ? navigator.mediaSession : null
    const clamp = (t: number) => Math.min(Math.max(0, t), Number.isFinite(v.duration) ? v.duration - 0.5 : t)
    const seekBoth = (t: number) => { const to = clamp(t); seekAudio(to); v.currentTime = to }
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
      clearTimeout(settleTimer)
      clearTimeout(startTimer)
      clearInterval(meter)
      if (frameHandle && 'cancelVideoFrameCallback' in v) v.cancelVideoFrameCallback(frameHandle)
      clearInterval(sender)
      sendLog(true)
      bar.disconnect()
      document.removeEventListener('pointerup', unlock, true)
      document.removeEventListener('pointerup', touched, true)
      document.removeEventListener('keydown', touched, true)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('blur', onBlur)
      for (const name of audioEvents) audio.removeEventListener(name, onAudioEvent)
      audio.removeEventListener('loadedmetadata', onAudioMeta)
      audio.removeEventListener('playing', onAudioPlaying)
      audio.removeEventListener('error', onAudioError)
      document.removeEventListener('visibilitychange', visibility)
      v.removeEventListener('playing', onPlaying)
      v.removeEventListener('pause', onPause)
      v.removeEventListener('ended', onEnded)
      v.removeEventListener('seeking', onSeeking)
      v.removeEventListener('loadedmetadata', onMeta)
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
