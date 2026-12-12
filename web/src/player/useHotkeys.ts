import { useEffect, type RefObject } from 'react'
import { nextRate } from './speed'
import { t } from '../i18n'

export function useHotkeys(ref: RefObject<HTMLVideoElement | null>, notify: (text: string) => void, bookmark: () => void) {
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      // Cmd 只用在 Cmd+[ ／ Cmd+] 改速度，其他 Cmd 組合鍵留給瀏覽器
      const speedKey = e.metaKey && !e.shiftKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')
      if ((e.metaKey && !speedKey) || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target?.isContentEditable || target?.closest('input, textarea, select, [role="tablist"], [contenteditable]:not([contenteditable="false"])')) return
      const v = ref.current
      if (!v) return
      let rate: number | undefined
      if (e.code === 'KeyB' && !e.shiftKey && !e.metaKey) {
        if (e.repeat || e.isComposing) return
        bookmark()
      } else if (e.code === 'BracketRight' && speedKey) rate = nextRate(v.playbackRate, 1)
      else if (e.code === 'BracketLeft' && speedKey) rate = nextRate(v.playbackRate, -1)
      else if (e.code === 'Backspace') rate = 1
      else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        if (!Number.isFinite(v.duration)) return
        let step = e.shiftKey ? 60 : 15
        try {
          const stored = Number(localStorage.getItem(e.shiftKey ? 'seekBig' : 'seekStep'))
          if (Number.isFinite(stored) && stored > 0) step = stored
        } catch { /* 使用預設值 */ }
        const dir = e.code === 'ArrowRight' ? 1 : -1
        v.currentTime = Math.min(Math.max(0, v.currentTime + dir * step), Math.max(0, v.duration - 0.5))
        notify(t().seekSeconds(dir * step))
      } else return
      e.preventDefault()
      e.stopPropagation()
      if (rate !== undefined) { v.playbackRate = rate; notify(`${rate}×`) }
    }
    window.addEventListener('keydown', keydown, true)
    return () => window.removeEventListener('keydown', keydown, true)
  }, [ref, notify, bookmark])
}
