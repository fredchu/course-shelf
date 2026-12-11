const SHELL = 'course-shell-v1'
const DATA = 'course-video-v1'
const MEDIA = 'offline-media'
const messages = {
  zh: {
    noData: '目前沒有網路，也沒有離線資料',
    redownload: '這支影片要刪掉重新下載',
    incomplete: '影片資料不完整，請刪掉重新下載',
    notSaved: '這支影片還沒下載',
  },
  en: {
    noData: 'Offline, with no saved data available',
    redownload: 'Delete this video and download it again',
    incomplete: 'Video data is incomplete. Delete it and download again.',
    notSaved: 'This video has not been downloaded',
  },
}
const swT = () => messages[typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en']

self.addEventListener('install', event => {
  event.waitUntil(precacheShell().catch(() => undefined).then(() => self.skipWaiting()))
})
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', event => {
  const req = event.request
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || req.method !== 'GET') return
  if (url.pathname.startsWith('/offline/')) {
    event.respondWith(offline(req)); return
  }
  if (/^\/api\/videos\/[^/]+$/.test(url.pathname)) {
    event.respondWith(networkFirst(event, DATA)); return
  }
  // 頁面本身：網路最多等 1.5 秒，訊號差時改給存著的外殼，不讓主畫面 app 白畫面
  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(event, SHELL, '/', 1500)); return
  }
  // 帶指紋的檔案內容永遠不變：有存就直接給，不必問網路
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(event, SHELL)); return
  }
  if (url.pathname === '/manifest.webmanifest' || /\.(png|ico|svg)$/.test(url.pathname) && !url.pathname.startsWith('/api/')) {
    event.respondWith(networkFirst(event, SHELL))
  }
})
async function precacheShell() {
  const cache = await caches.open(SHELL)
  const res = await fetch('/', { cache: 'reload' })
  if (!res.ok) return
  const html = await res.clone().text()
  const paths = new Set(['/manifest.webmanifest', ...[...html.matchAll(/(?:src|href)="(\/assets\/[^"?]+)[^"]*"/g)].map(m => m[1])])
  // locale 與 VTT parser 是延後載入的 JS；尚未播放也要能離線首次開啟。
  const visited = new Set()
  let complete = true
  async function asset(p) {
    if (visited.has(p)) return
    visited.add(p)
    try {
      const response = await fetch(p)
      if (!response.ok) { complete = false; return }
      const text = p.endsWith('.js') ? await response.clone().text() : ''
      await cache.put(p, response)
      // 延後載入的檔有三種寫法：./x.js、/assets/x.js，以及打包工具記樣式用的 assets/x.css
      const imports = [...text.matchAll(/["'`]((?:\.\/|\/?assets\/)[^"'`]+\.(?:js|css))["'`]/g)]
      await Promise.all(imports.map(m => asset(m[1].startsWith('assets/') ? '/' + m[1]
        : new URL(m[1], new URL(p, self.location.origin)).pathname)))
    } catch { complete = false /* 已有的外殼仍可使用 */ }
  }
  await Promise.all([...paths].map(asset))
  await cache.put('/', res)
  // 換版後舊的程式檔、樣式檔用不到了，刪掉；字型只在用到時才存，不在清單裡，保留。
  // 有任何一個檔沒抓到就不清：它引用的檔沒被記進清單，清了會誤刪這一版還要用的檔
  if (complete) for (const old of await cache.keys()) {
    const path = new URL(old.url).pathname
    if (/^\/assets\/.+\.(js|css)$/.test(path) && !visited.has(path)) await cache.delete(old)
  }
}
async function cacheFirst(event, name) {
  const cache = await caches.open(name)
  const hit = await cache.match(event.request)
  if (hit) return hit
  const res = await fetch(event.request)
  if (res.ok) event.waitUntil(cache.put(event.request, res.clone()))
  return res
}
// 網路等太久先給存著的版本，但請求不中斷：晚到的新版照樣在背景寫進快取，下次打開就是新的
async function networkFirst(event, name, key = event.request, wait = 6000) {
  const cache = await caches.open(name)
  const fresh = fetch(event.request)
  event.waitUntil(fresh.then(res => res.ok ? cache.put(key, res.clone()) : undefined).catch(() => undefined))
  let timer
  const late = new Promise(resolve => { timer = setTimeout(() => resolve(null), wait) })
  try {
    const res = await Promise.race([fresh, late])
    if (res && res.ok) return res
    return await cache.match(key) || res || await fresh
  } catch {
    return await cache.match(key) || new Response(swT().noData, { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  } finally { clearTimeout(timer) }
}
// 影片存成每塊 4MB（見 src/offline.ts）。播放器每要一段，只讀涵蓋那段的一兩塊：
// 把整支影片讀進記憶體，iPhone 會讓分頁當掉（「重複發生問題」）
const MAX_PART = 8 * 1024 * 1024
async function chunked(req, cache) {
  const indexHit = await cache.match(req.url + '.index')
  if (!indexHit) return new Response(swT().redownload, { status: 404 })
  const { size, chunk, type } = await indexHit.json()
  const piece = async n => (await cache.match(`${req.url}/${n}`))?.blob()
  const range = req.headers.get('range')
  if (!range) {
    let n = 0
    const body = new ReadableStream({ async pull(out) {
      const blob = n * chunk < size ? await piece(n++) : null
      if (!blob) { out.close(); return }
      out.enqueue(new Uint8Array(await blob.arrayBuffer()))
    } })
    return new Response(body, { headers: { 'content-type': type, 'content-length': String(size), 'accept-ranges': 'bytes' } })
  }
  const span = parseRange(range, size)
  if (!span) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' } })
  const start = span[0]
  const end = Math.min(span[1], start + MAX_PART - 1) // 開放式要求（bytes=N-）只回一段，播放器會接著要
  const parts = []
  for (let n = Math.floor(start / chunk); n <= Math.floor(end / chunk); n++) {
    const blob = await piece(n)
    if (!blob) return new Response(swT().incomplete, { status: 404 })
    parts.push(blob.slice(Math.max(0, start - n * chunk), Math.min(chunk, end - n * chunk + 1)))
  }
  return new Response(new Blob(parts, { type }), { status: 206, headers: {
    'content-type': type,
    'content-length': String(end - start + 1),
    'content-range': `bytes ${start}-${end}/${size}`,
    'accept-ranges': 'bytes',
  } })
}
function parseRange(range, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!match || (!match[1] && !match[2]) || !size) return null
  if (!match[1]) {
    const suffix = Number(match[2])
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null
    return [Math.max(0, size - suffix), size - 1]
  }
  const start = Number(match[1]), end = match[2] ? Number(match[2]) : size - 1
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return null
  return [start, Math.min(end, size - 1)]
}
async function offline(req) {
  const cache = await caches.open(MEDIA)
  if (/\/video$/.test(new URL(req.url).pathname)) return chunked(req, cache)
  const hit = await cache.match(req.url)
  if (!hit) return new Response(swT().notSaved, { status: 404 })
  const range = req.headers.get('range')
  if (!range) {
    const headers = new Headers(hit.headers)
    headers.set('accept-ranges', 'bytes')
    return new Response(hit.body, { headers })
  }
  // 字幕、封面都很小，整份讀進來切沒關係
  const blob = await hit.blob()
  const span = parseRange(range, blob.size)
  if (!span) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${blob.size}`, 'accept-ranges': 'bytes' } })
  const [start, end] = span
  return new Response(blob.slice(start, end + 1), { status: 206, headers: {
    'content-type': hit.headers.get('content-type') || 'application/octet-stream',
    'content-length': String(end - start + 1),
    'content-range': `bytes ${start}-${end}/${blob.size}`,
    'accept-ranges': 'bytes',
  } })
}
