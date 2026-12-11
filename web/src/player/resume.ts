import type { Progress } from '../api'

export function pickLatest<T extends Progress>(base: T, ...sources: (Progress | null | undefined)[]): T & { done: boolean } {
  let latest: Progress = base
  for (const source of sources) {
    if (source && source.watched_at > latest.watched_at) latest = source
  }
  return { ...base, position: latest.position, length: latest.length, watched_at: latest.watched_at,
    done: latest.length > 0 && latest.position >= latest.length * 0.97 }
}

type Media = Pick<HTMLVideoElement, 'currentTime' | 'duration' | 'seeking' | 'paused'>

// Keep automatic seeks separate from user seeks: metadata alone never counts as watching.
export class ResumeState {
  armed = false
  pendingTarget: number | null = null
  private initialized = false
  private automaticTarget: number | null = null
  private hasPlayed = false

  constructor(private position: number) {}

  retry(v: Media) {
    if (!this.initialized) {
      if (!Number.isFinite(v.duration) || v.duration <= 0) return
      this.initialized = true
      if (this.position > 0 && this.position < v.duration - 5) this.pendingTarget = this.position
    }
    if (this.pendingTarget === null) return
    if (Math.abs(v.currentTime - this.pendingTarget) <= 2) {
      this.pendingTarget = null
    } else {
      this.automaticTarget = this.pendingTarget
      try { v.currentTime = this.pendingTarget } catch {
        this.automaticTarget = null // No seek was started; retry on the next media event.
      }
    }
  }

  playing(v: Media) {
    this.hasPlayed = true
    this.retry(v)
    if (this.initialized && this.pendingTarget === null && !v.seeking) this.armed = true
  }

  seeked(v: Media) {
    const automatic = this.automaticTarget !== null && Math.abs(v.currentTime - this.automaticTarget) <= 2
    this.automaticTarget = null
    if (!automatic) {
      // An intentional seek supersedes the original resume target.
      this.pendingTarget = null
      this.armed = true
    } else {
      this.retry(v)
      if (this.hasPlayed && !v.paused && this.pendingTarget === null) this.armed = true
    }
  }

  canSend(v: Media) {
    return this.armed && this.pendingTarget === null && Number.isFinite(v.duration) && v.duration > 0
  }
}

// 進度的時間戳記是「送出那一刻」：位置沒變還送，等於拿舊位置配新時間，會蓋掉別台裝置剛存的進度。
// 只有位置真的動了（播放、跳轉）才送。
export class SendGate {
  constructor(private last: number) {}
  take(position: number): boolean {
    if (Math.abs(position - this.last) < 1) return false
    this.last = position
    return true
  }
}

// 頁面回到前景時，後台的進度若比這台最後一次存的新、位置又不一樣，回傳要跳去的位置
export function newerElsewhere(local: { position: number; at: number }, remote: Progress): number | null {
  return remote.watched_at > local.at && Math.abs(remote.position - local.position) > 2 ? remote.position : null
}
