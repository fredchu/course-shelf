import { useEffect, useState, type RefObject } from 'react'

export function useHoldBoost(ref: RefObject<HTMLVideoElement | null>) {
  const [boost, setBoost] = useState(false)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    const skin = v.closest('.vjs-skin') ?? v
    let timer = 0, prev = 1, on = false, pending = false, x = 0, y = 0
    const start = (e: PointerEvent) => {
      if ((e.target !== v && e.target !== skin) || e.button !== 0 || !e.isPrimary || v.paused) return
      x = e.clientX; y = e.clientY; pending = true
      timer = window.setTimeout(() => {
        pending = false; prev = v.playbackRate; v.playbackRate = 2; on = true; setBoost(true)
      }, 400)
    }
    const stop = () => {
      clearTimeout(timer); pending = false
      if (!on) return
      v.playbackRate = prev; on = false; setBoost(false)
    }
    const move = (e: PointerEvent) => { if (pending && Math.hypot(e.clientX - x, e.clientY - y) > 10) stop() }
    const touchMove = (e: TouchEvent) => { if (on) e.preventDefault() }
    const cancel = (e: PointerEvent) => { if (e.pointerType !== 'touch' || !on) stop() }
    const menu = (e: Event) => { if (pending || on) e.preventDefault() }
    skin.addEventListener('pointerdown', start as EventListener)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('touchend', stop)
    window.addEventListener('touchcancel', stop)
    window.addEventListener('touchmove', touchMove, { passive: false })
    window.addEventListener('contextmenu', menu)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', stop)
    return () => {
      stop()
      skin.removeEventListener('pointerdown', start as EventListener)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('touchend', stop)
      window.removeEventListener('touchcancel', stop)
      window.removeEventListener('touchmove', touchMove)
      window.removeEventListener('contextmenu', menu)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [ref])
  return boost
}
