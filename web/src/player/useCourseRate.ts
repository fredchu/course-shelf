import { useEffect, type RefObject } from 'react'
import { loadCourseRate, RateTally, saveCourseRate } from './speed'

// 打開影片時套用這門課慣用的速度；看的過程記下各速度播了多久，存看最久的那個
export function useCourseRate(ref: RefObject<HTMLVideoElement | null>, course: string) {
  useEffect(() => {
    const v = ref.current
    if (!v) return
    const saved = loadCourseRate(course)
    const apply = () => { if (saved) { v.defaultPlaybackRate = saved; v.playbackRate = saved } }
    if (v.readyState >= 1) apply()
    const tally = new RateTally()
    let rate = v.playbackRate, since = v.paused ? 0 : performance.now()
    const settle = () => {
      if (since) tally.add(rate, (performance.now() - since) / 1000)
      rate = v.playbackRate
      since = v.paused || v.ended ? 0 : performance.now()
      const best = tally.best()
      if (best !== null) saveCourseRate(course, best)
    }
    const timer = window.setInterval(settle, 5000)
    v.addEventListener('loadedmetadata', apply)
    for (const name of ['play', 'pause', 'ended', 'ratechange']) v.addEventListener(name, settle)
    return () => {
      settle()
      clearInterval(timer)
      v.removeEventListener('loadedmetadata', apply)
      for (const name of ['play', 'pause', 'ended', 'ratechange']) v.removeEventListener(name, settle)
    }
  }, [ref, course])
}
