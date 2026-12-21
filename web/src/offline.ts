import { useSyncExternalStore } from 'react'
import { api, HttpError, media, type Progress, type VideoDetail, type VideoOut } from './api'
import { pickLatest } from './player/resume'
import { t } from './i18n'

export type Saved = { id: string; title: string; course: string; course_title: string; bytes: number; savedAt: number; hasSub: boolean }
export type QueuedProgress = Progress & { id: string }
export const offlineSupported = typeof window !== 'undefined' && globalThis.isSecureContext === true && 'caches' in window && 'serviceWorker' in navigator
const CACHE = 'offline-media'
// 影片切成每塊 4MB 存：iPhone 上把整支影片（數百 MB）讀進記憶體會讓分頁當掉，
// 背景程式播放時只讀需要的那一兩塊。index 記總大小與塊數，見 public/sw.js
export const CHUNK = 4 * 1024 * 1024
const listeners = new Set<() => void>()
const empty: Record<string, Saved> = {}
let savedRaw: string | null | undefined
let savedSnapshot = empty
function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback } catch { return fallback }
}
declare global {
  interface Window {
    __shelfNativeSaved?: unknown
    __shelfSetNativeSaved?: (list: unknown) => void
    __shelfRefresh?: () => void
  }
}

export function nativeSaved(list: unknown): Record<string, Saved> | null {
  if (!Array.isArray(list)) return null
  const result: Record<string, Saved> = {}
  for (const item of list) {
    if (item === null || typeof item !== 'object') continue
    const { id, title, course, course_title, bytes, savedAt, hasSub } = item
    if (typeof id !== 'string' || !id || id === '__proto__' ||
        typeof title !== 'string' || typeof course !== 'string' || typeof course_title !== 'string' ||
        !Number.isFinite(bytes) || bytes < 0 || !Number.isFinite(savedAt) || typeof hasSub !== 'boolean') continue
    result[id] = { id, title, course, course_title, bytes, savedAt, hasSub }
  }
  return result
}

export function isNative(): boolean {
  return typeof window !== 'undefined' && Array.isArray(window.__shelfNativeSaved)
}

let nativeRaw: unknown[] | undefined
let nativeSnapshot = empty
function snapshot(): Record<string, Saved> {
  const raw = typeof window !== 'undefined' ? window.__shelfNativeSaved : undefined
  if (!Array.isArray(raw)) return localSnapshot()
  if (raw !== nativeRaw) {
    nativeRaw = raw
    nativeSnapshot = nativeSaved(raw) ?? empty
  }
  return nativeSnapshot
}

function localSnapshot(): Record<string, Saved> {
  let raw: string | null = null
  try { raw = localStorage.getItem('offline.videos') } catch { /* 不可用 */ }
  if (raw !== savedRaw) {
    savedRaw = raw
    try { savedSnapshot = raw ? JSON.parse(raw) : empty } catch { savedSnapshot = empty }
  }
  return savedSnapshot
}
function publish(value: Record<string, Saved>) {
  localStorage.setItem('offline.videos', JSON.stringify(value))
  listeners.forEach(fn => fn())
}
if (typeof window !== 'undefined') {
  window.__shelfSetNativeSaved = list => {
    if (!Array.isArray(list)) return
    window.__shelfNativeSaved = list
    listeners.forEach(fn => fn())
  }
  window.addEventListener('storage', e => { if (e.key === 'offline.videos' || e.key === null) listeners.forEach(fn => fn()) })
}
export function useSaved(): Record<string, Saved> {
  return useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } }, snapshot, () => empty)
}
const path = (id: string, asset: string) => `/offline/${encodeURIComponent(id)}/${asset}`
const operations = new Map<string, Promise<void>>()
function exclusive(id: string, work: () => Promise<void>): Promise<void> {
  const next = (operations.get(id) ?? Promise.resolve()).catch(() => {}).then(work)
  operations.set(id, next)
  void next.finally(() => { if (operations.get(id) === next) operations.delete(id) }).catch(() => {})
  return next
}
async function clearVideo(id: string) {
  const cache = await caches.open(CACHE)
  const prefix = new URL(path(id, ''), location.origin).href
  await Promise.all((await cache.keys()).filter(k => k.url.startsWith(prefix)).map(k => cache.delete(k)))
  const next = { ...localSnapshot() }; delete next[id]; publish(next)
}
function spaceError(free: number, size: number) {
  return new Error(t().spaceNeeded(Math.max(1, Math.ceil((size * 1.1 - free) / 1e6))))
}
export async function saveVideo(v: VideoOut, onProgress: (done: number, total: number) => void): Promise<void> {
  if (!offlineSupported) throw new Error(t().downloadUnsupported)
  return exclusive(v.id, async () => {
    if (localSnapshot()[v.id] && await localSrc(v.id)) return
    await clearVideo(v.id) // 舊格式（整支一份）或存到一半的殘留先清掉
    const controller = new AbortController()
    try {
      let readyTimer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<never>((_, reject) => {
            readyTimer = setTimeout(() => reject(new Error(t().offlineNotReady)), 10000)
          }),
        ])
      } finally { clearTimeout(readyTimer) }
      const estimate = await navigator.storage.estimate()
      const free = Math.max(0, (estimate.quota ?? 0) - (estimate.usage ?? 0))
      const assets = [
        { name: 'video', url: v.has_small ? media.small(v.id) : media.video(v.id) },
        ...(v.has_sub ? [{ name: 'sub.vtt', url: media.sub(v.id) }] : []),
        { name: 'poster.jpg', url: media.poster(v.id) },
      ]
      const sizes = await Promise.all(assets.map(async a => {
        if (a.name === 'poster.jpg') return 0 // Optional artwork must not reserve space needed by the video.
        try {
          const res = await fetch(a.url, { method: 'HEAD', signal: controller.signal })
          return res.ok ? Number(res.headers.get('content-length')) || 0 : 0
        } catch { return 0 }
      }))
      let total = sizes.reduce((a, b) => a + b, 0), done = 0
      if (estimate.quota !== undefined && !needsSpace(free, total)) throw spaceError(free, total)
      await navigator.storage.persist?.().catch(() => false)
      const cache = await caches.open(CACHE)
      onProgress(0, total)
      for (const [i, asset] of assets.entries()) {
        const beforeDone = done, beforeTotal = total
        try {
          const res = await fetch(asset.url, { signal: controller.signal })
          if (!res.ok || !res.body) throw new Error(t().downloadFailed(res.status))
          // fetch 會自動解壓；壓縮回應的 Content-Length 不是讀到的位元組數。
          const encoded = res.headers.has('content-encoding')
          const length = encoded ? 0 : Number(res.headers.get('content-length')) || 0
          total += Math.max(0, length - sizes[i])
          if (estimate.quota !== undefined && !needsSpace(free, total)) throw spaceError(free, total)
          const reader = res.body.getReader()
          let assetBytes = 0
          const stream = new ReadableStream<Uint8Array>({
            async pull(output) {
              try {
                const chunk = await reader.read()
                if (chunk.done) { output.close(); return }
                assetBytes += chunk.value.byteLength
                done += chunk.value.byteLength
                if (done > total) total = done
                if (estimate.quota !== undefined && !needsSpace(free, total)) throw spaceError(free, total)
                onProgress(done, total)
                output.enqueue(chunk.value)
              } catch (error) { output.error(error); if (asset.name !== 'poster.jpg') controller.abort() }
            },
            cancel(reason) { return reader.cancel(reason) },
          })
          const headers = new Headers(res.headers)
          headers.delete('content-encoding')
          if (encoded) headers.delete('content-length')
          if (asset.name === 'video') {
            const type = res.headers.get('content-type') || 'video/mp4'
            const count = await putChunks(cache, v.id, stream, type)
            await cache.put(path(v.id, 'video.index'), new Response(JSON.stringify({ size: assetBytes, chunk: CHUNK, count, type }),
              { headers: { 'content-type': 'application/json' } }))
          } else {
            await cache.put(path(v.id, asset.name), new Response(stream, { headers }))
          }
          if (length && assetBytes !== length) throw new Error(t().downloadInterrupted)
        } catch (error) {
          if (asset.name !== 'poster.jpg') throw error
          await cache.delete(path(v.id, asset.name)).catch(() => false)
          done = beforeDone; total = beforeTotal
          onProgress(done, total)
        }
      }
      let detail: VideoDetail = { ...v, prev: null, next: null }
      try { detail = await api.video(v.id) } catch { /* 清單上的資料也足夠離線播放 */ }
      await cache.put(path(v.id, 'meta'), new Response(JSON.stringify(detail), { headers: { 'content-type': 'application/json' } }))
      publish({ ...localSnapshot(), [v.id]: { id: v.id, title: v.title, course: v.course, course_title: v.course_title, bytes: done, savedAt: Date.now(), hasSub: v.has_sub } })
      void keepStorage()
      onProgress(done, done)
    } catch (error) {
      controller.abort()
      await clearVideo(v.id)
      throw error
    }
  })
}
async function putChunks(cache: Cache, id: string, stream: ReadableStream<Uint8Array>, type: string): Promise<number> {
  const reader = stream.getReader()
  let parts: Uint8Array[] = [], filled = 0, n = 0
  const flush = async () => {
    await cache.put(path(id, `video/${n}`), new Response(new Blob(parts as BlobPart[], { type })))
    n += 1; parts = []; filled = 0
  }
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    let offset = 0
    while (offset < value.byteLength) {
      const take = Math.min(CHUNK - filled, value.byteLength - offset)
      parts.push(value.subarray(offset, offset + take))
      filled += take; offset += take
      if (filled === CHUNK) await flush()
    }
  }
  if (filled) await flush()
  return n
}
// 12-11 以前存的是整支一份，在 iPhone 上播會當掉：打開時清掉，空間一起還回來，清單也不再標「手機裡」
export async function pruneLegacy(): Promise<void> {
  if (isNative()) return
  if (!offlineSupported) return
  const cache = await caches.open(CACHE)
  for (const id of Object.keys(localSnapshot())) {
    if (operations.has(id) || await cache.match(path(id, 'video.index'))) continue
    await exclusive(id, () => clearVideo(id))
  }
}
// 請瀏覽器別在磁碟快滿時自動清掉存好的影片。Chromium 不會跳詢問，常用的網站（互動分數到中等）或
// 已安裝的網頁 app 直接核准；沒核准不記錄，之後再申請還有機會。使用者自己清除網站資料時仍會被清
export async function keepStorage(): Promise<boolean> {
  try { return await navigator.storage.persisted() || await navigator.storage.persist() } catch { return false }
}
// 新版 Chrome 回報的上限固定是「已用量 + 10GiB」，不是真的剩餘空間：這種時候不顯示
export function realFree(usage: number, quota: number): number | null {
  const free = Math.max(0, quota - usage)
  return Math.abs(free - 10 * 2 ** 30) < 2 ** 20 ? null : free
}
export async function removeVideo(id: string): Promise<void> {
  return exclusive(id, () => clearVideo(id))
}
export async function localSrc(id: string): Promise<string | null> {
  if (!offlineSupported || !navigator.serviceWorker.controller || !localSnapshot()[id]) return null
  // 只認切塊的新格式；舊的整支一份會讓 iPhone 當掉，要刪掉重存
  return await (await caches.open(CACHE)).match(path(id, 'video.index')) ? path(id, 'video') : null
}
export async function localSub(id: string): Promise<string | null> {
  if (!offlineSupported || !navigator.serviceWorker.controller || !localSnapshot()[id]?.hasSub) return null
  return await (await caches.open(CACHE)).match(path(id, 'sub.vtt')) ? path(id, 'sub.vtt') : null
}
export async function localMeta(id: string): Promise<VideoDetail | null> {
  if (!offlineSupported || !localSnapshot()[id]) return null
  const hit = await (await caches.open(CACHE)).match(path(id, 'meta'))
  if (!hit) return null
  const v: VideoDetail = await hit.json()
  return withLocalProgress(v)
}
export function latestProgress(id: string): Progress | null {
  return read<Record<string, Progress>>('offline.latest', {})[id] ?? null
}
export function withLocalProgress<T extends VideoOut>(v: T): T {
  const queued = read<QueuedProgress[]>('offline.progress', []).filter(q => q.id === v.id)
  return pickLatest(v, latestProgress(v.id), ...queued)
}
export function queueProgress(id: string, p: Progress): void {
  const latest = read<Record<string, Progress>>('offline.latest', {})
  if (!latest[id] || p.watched_at >= latest[id].watched_at) {
    latest[id] = { position: p.position, length: p.length, watched_at: p.watched_at }
    localStorage.setItem('offline.latest', JSON.stringify(latest))
  }
  localStorage.setItem('offline.progress', JSON.stringify(mergeQueue(read<QueuedProgress[]>('offline.progress', []), { ...p, id })))
}
let flushing: Promise<void> | null = null
export async function flushProgress(): Promise<void> {
  if (flushing) return flushing
  flushing = (async () => {
    const attempted = new Set<string>()
    while (true) {
      const p = read<QueuedProgress[]>('offline.progress', []).find(q => !attempted.has(JSON.stringify([q.id, q.watched_at])))
      if (!p) break
      attempted.add(JSON.stringify([p.id, p.watched_at]))
      try {
        const { id, ...progress } = p
        await api.saveProgress(id, progress)
        const current = read<QueuedProgress[]>('offline.progress', [])
        // 送出途中可能又收到新進度，不能一起刪掉。
        localStorage.setItem('offline.progress', JSON.stringify(current.filter(q => q.id !== p.id || q.watched_at !== p.watched_at)))
      } catch { /* 留到下次連線再送 */ }
    }
  })().finally(() => { flushing = null })
  return flushing
}
// 收藏：沒網路時先記在手機裡（同一支只留最後一次的選擇），連上後再送
export function queueFavorite(vid: string, on: boolean): void {
  const pending = read<Record<string, boolean>>('offline.favs', {})
  pending[vid] = on
  writeFavorites(pending)
}
export function clearPendingFavorite(vid: string): void {
  const pending = read<Record<string, boolean>>('offline.favs', {})
  delete pending[vid]
  writeFavorites(pending)
}
function writeFavorites(pending: Record<string, boolean>) {
  try { localStorage.setItem('offline.favs', JSON.stringify(pending)) } catch { /* 儲存空間不足仍可線上送出 */ }
}
export function pendingFavorite(vid: string): boolean | undefined {
  return read<Record<string, boolean>>('offline.favs', {})[vid]
}
export function saveFavorite(vid: string, on: boolean): Promise<void> {
  queueFavorite(vid, on)
  return sendFavorite(vid, on)
}
async function sendFavorite(vid: string, on: boolean): Promise<void> {
  try {
    await api.favorite(vid, on)
  } catch (e) {
    if (e instanceof HttpError && pendingFavorite(vid) === on) clearPendingFavorite(vid)
    throw e
  }
  // 送出途中又按了一次、改成另一個選擇：留著下次送
  if (pendingFavorite(vid) === on) clearPendingFavorite(vid)
}
let flushingFavs: Promise<void> | null = null
export async function flushFavorites(): Promise<void> {
  if (flushingFavs) return flushingFavs
  flushingFavs = (async () => {
    for (const [vid, on] of Object.entries(read<Record<string, boolean>>('offline.favs', {}))) {
      if (pendingFavorite(vid) !== on) continue
      try { await sendFavorite(vid, on) } catch { /* 非 HttpError 仍在佇列中 */ }
    }
  })().finally(() => { flushingFavs = null })
  return flushingFavs
}

export function mergeQueue(queue: QueuedProgress[], next: QueuedProgress): QueuedProgress[] {
  const result = new Map<string, QueuedProgress>()
  for (const p of [...queue, next]) {
    const old = result.get(p.id)
    if (!old || p.watched_at >= old.watched_at) { result.delete(p.id); result.set(p.id, p) }
  }
  return [...result.values()]
}
export function needsSpace(free: number, size: number): boolean {
  return free >= size * 1.1
}
