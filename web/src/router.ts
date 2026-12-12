import { useMemo, useSyncExternalStore } from 'react'

export type Route =
  | { page: 'home' }
  | { page: 'course'; cid: string }
  | { page: 'watch'; vid: string }
  | { page: 'saved' }
  | { page: 'favs' }
  | { page: 'notes' }

export function parse(path: string): Route {
  const [, a, b] = path.split('/').map(decodeURIComponent)
  if (a === 'c' && b) return { page: 'course', cid: b }
  if (a === 'v' && b) return { page: 'watch', vid: b }
  if (a === 'saved') return { page: 'saved' }
  if (a === 'favs') return { page: 'favs' }
  if (a === 'notes') return { page: 'notes' }
  return { page: 'home' }
}

export const href = {
  home: () => '/',
  course: (cid: string) => `/c/${encodeURIComponent(cid)}`,
  watch: (vid: string, at?: number) => `/v/${encodeURIComponent(vid)}${at === undefined ? '' : `?t=${Math.floor(at)}`}`,
  saved: () => '/saved',
  favs: () => '/favs',
  notes: () => '/notes',
}

const listeners = new Set<() => void>()
if (typeof window !== 'undefined') window.addEventListener('popstate', () => listeners.forEach(fn => fn()))

export function navigate(to: string) {
  if (to === location.pathname) return
  history.pushState(null, '', to)
  window.scrollTo(0, 0)
  listeners.forEach(fn => fn())
}

export function useRoute(): Route {
  const path = useSyncExternalStore(
    fn => { listeners.add(fn); return () => listeners.delete(fn) },
    () => location.pathname,
  )
  // 同一個網址回傳同一個物件：拿 route 當 effect 依賴時才不會每次畫面更新都重跑
  return useMemo(() => parse(path), [path])
}

// 一般左鍵點連結走前台路由；⌘／中鍵照瀏覽器預設開新分頁
export function onLink(e: React.MouseEvent<HTMLAnchorElement>) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  navigate(e.currentTarget.getAttribute('href') || '/')
}
