import { useSyncExternalStore } from 'react'

// 外觀：跟著系統、固定淺色、固定深色。選擇存在這台裝置；index.html 開頭也讀同一個值，畫面出來前就套好，不會先閃另一種顏色
export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = typeof THEMES[number]

function initialTheme(): Theme {
  let stored = null
  try { stored = localStorage.getItem('theme') } catch { /* 儲存空間不可用 */ }
  return THEMES.find(t => t === stored) ?? 'system'
}

let theme = initialTheme()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

export function setTheme(value: string) {
  const next = THEMES.find(t => t === value)
  if (!next) return
  theme = next
  try { localStorage.setItem('theme', theme) } catch { /* 儲存空間不可用 */ }
  if (theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
  listeners.forEach(listener => listener())
}

export function useTheme() {
  return useSyncExternalStore(subscribe, () => theme)
}
