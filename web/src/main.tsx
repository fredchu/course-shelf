import '@fontsource/noto-sans-tc/400.css'
import '@fontsource/noto-sans-tc/500.css'
import '@fontsource/noto-sans-tc/700.css'
import '@fontsource/noto-serif-tc/900.css'
import '@fontsource/courier-prime/400.css'
import '@fontsource/courier-prime/700.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { flushFavorites, flushProgress, pruneLegacy } from './offline'
import { flushNotes } from './notes'
import { reloadOnce } from './reloadOnce'
import './styles.css'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

// 換版時舊分頁可能還在要求已被替換的延後載入 chunk；最多自動重整一次。
window.addEventListener('unhandledrejection', event => {
  const message = String(event.reason?.message ?? event.reason)
  if (!/Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i.test(message)) return
  reloadOnce()
})

const flushAll = () => { void flushProgress(); void flushFavorites(); void flushNotes() }
flushAll()
void pruneLegacy().catch(() => {})
window.addEventListener('online', flushAll)
window.addEventListener('pageshow', flushAll)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') flushAll()
})

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('/sw.js').catch(() => undefined)
}
