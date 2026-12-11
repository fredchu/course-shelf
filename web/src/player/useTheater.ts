import { useCallback, useEffect, useState } from 'react'

// 劇院模式（電腦）：影片撐滿整個瀏覽器寬度、側欄收起。按 T 或工具列的按鈕切換，記住上次的選擇
export function useTheater() {
  const [on, setOn] = useState(() => localStorage.getItem('theater') === '1')
  const toggle = useCallback(() => setOn(v => !v), [])
  useEffect(() => {
    localStorage.setItem('theater', on ? '1' : '0')
    document.documentElement.classList.toggle('theater', on)
    return () => document.documentElement.classList.remove('theater')
  }, [on])
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (e.code !== 'KeyT' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return
      const target = e.target as HTMLElement | null
      if (target?.isContentEditable || target?.closest('input, textarea, select')) return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [toggle])
  return [on, toggle] as const
}
