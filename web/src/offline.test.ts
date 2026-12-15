import { afterEach, expect, test, vi } from 'vitest'
import swSource from '../public/sw.js?raw'
import type { VideoOut } from './api'
import { mergeQueue, nativeSaved, needsSpace } from './offline'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetModules() })

const p = (id: string, watched_at: number) => ({ id, watched_at, position: watched_at, length: 100 })
test('同支影片只留最新進度，不同影片都留', () => {
  expect(mergeQueue([p('a', 20)], p('a', 10))).toEqual([p('a', 20)])
  expect(mergeQueue([p('a', 10), p('b', 15)], p('a', 20))).toEqual([p('b', 15), p('a', 20)])
})
test('預留百分之十空間', () => {
  expect(needsSpace(100e6, 95e6)).toBe(false)
  expect(needsSpace(200e6, 95e6)).toBe(true)
})

function browser() {
  const storage = new Map<string, string>()
  const entries = new Map<string, Response>()
  const url = (key: string | Request) => new URL(typeof key === 'string' ? key : key.url, 'https://shelf.test').href
  const cache = {
    match: async (key: string | Request) => entries.get(url(key))?.clone(),
    put: async (key: string | Request, res: Response) => {
      const bytes = await res.arrayBuffer() // 真正消耗下載串流，包含串流錯誤。
      entries.set(url(key), new Response(bytes, { headers: res.headers }))
    },
    keys: async () => [...entries.keys()].map(k => new Request(k)),
    delete: async (key: string | Request) => entries.delete(url(key)),
  }
  vi.stubGlobal('window', { addEventListener() {}, caches: {}, isSecureContext: true })
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('location', { origin: 'https://shelf.test' })
  vi.stubGlobal('navigator', { languages: ['zh-TW'], language: 'zh-TW', serviceWorker: { ready: Promise.resolve(), controller: {} }, storage: {
    estimate: async () => ({ quota: 200e6, usage: 0 }), persist: async () => true,
  } })
  vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) })
  vi.stubGlobal('caches', { open: async () => cache })
  return { storage, entries, cache }
}
const a = { id: 'a', title: '第一集', course: 'c', course_title: '課程', bytes: 0, savedAt: 100, hasSub: false }
const b = { ...a, id: 'b', bytes: 42, hasSub: true }

test('原生清單區分非陣列、空清單與有效影片', () => {
  expect(nativeSaved({ a })).toBeNull()
  expect(nativeSaved([])).toEqual({})
  expect(nativeSaved([a, b])).toEqual({ a, b })
})
test('逐筆略過不合法的原生影片，不污染原型', () => {
  const bad = [{ id: '' }, { id: 1 }, { id: '__proto__' }, { title: null }, { course: 1 },
    { course_title: false }, { bytes: -1 }, { bytes: Infinity }, { savedAt: NaN }, { hasSub: 0 }]
  const result = nativeSaved([null, 123, ...bad.map(fields => ({ ...a, ...fields })), b])
  expect(result).toEqual({ b })
  expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
})

// 擷取 useSaved 實際傳給 React 的訂閱與快照函式。
async function savedStore() {
  const hook = vi.fn<typeof import('react').useSyncExternalStore>((_, get) => get())
  vi.doMock('react', async importOriginal => ({ ...await importOriginal<typeof import('react')>(), useSyncExternalStore: hook }))
  const offline = await import('./offline')
  vi.doUnmock('react')
  offline.useSaved()
  const [subscribe, snapshot] = hook.mock.calls[0]
  return { subscribe, snapshot, offline }
}
test('原生快照依陣列參考固定，只有有效推送才通知並更新', async () => {
  const { storage } = browser()
  storage.set('offline.videos', JSON.stringify({ b }))
  window.__shelfNativeSaved = []
  const { subscribe, snapshot, offline } = await savedStore()
  expect(offline.isNative()).toBe(true)
  const empty = snapshot()
  expect(empty).toEqual({})
  expect(snapshot()).toBe(empty)
  const listener = vi.fn(snapshot)
  const unsubscribe = subscribe(listener)
  window.__shelfSetNativeSaved!([a])
  const current = snapshot()
  expect(current).toEqual({ a })
  expect(snapshot()).toBe(current)
  expect(listener).toHaveReturnedWith(current)
  window.__shelfSetNativeSaved!(null)
  expect(snapshot()).toBe(current)
  expect(listener).toHaveBeenCalledTimes(1)
  unsubscribe()
  window.__shelfSetNativeSaved!([])
  expect(snapshot()).toEqual({})
  expect(listener).toHaveBeenCalledTimes(1)
  await offline.pruneLegacy()
  expect(storage.get('offline.videos')).toBe(JSON.stringify({ b }))
})
test('沒有原生陣列時使用瀏覽器帳本', async () => {
  const { storage } = browser()
  storage.set('offline.videos', JSON.stringify({ a }))
  const { snapshot, offline } = await savedStore()
  expect(snapshot()).toEqual({ a })
  window.__shelfNativeSaved = { b }
  expect(offline.isNative()).toBe(false)
  expect(snapshot()).toEqual({ a })
})

const video = { id: 'a', title: '測試', course: 'c', course_title: '課程', has_sub: true, has_small: true, position: 0, length: 100, watched_at: 0 } as VideoOut
function downloads(failSub = false) {
  return vi.fn(async (input: string, options?: RequestInit) => {
    if (input.startsWith('/api/videos/')) return Response.json({ ...video, prev: null, next: 'b' })
    if (options?.method === 'HEAD') return new Response(null, { headers: { 'content-length': '4' } })
    if (failSub && input.endsWith('sub.vtt')) return new Response(new ReadableStream({ start(c) { c.error(new Error('中斷')) } }))
    return new Response('abcd', { headers: { 'content-length': '4', 'content-type': input.endsWith('sub.vtt') ? 'text/vtt' : 'video/mp4' } })
  })
}
test('下載小檔、字幕、封面與 metadata，讀取本機來源並能完全刪除', async () => {
  const { entries, storage } = browser()
  const fetcher = downloads(); vi.stubGlobal('fetch', fetcher)
  const offline = await import('./offline')
  const progress = vi.fn()
  await offline.saveVideo(video, progress)
  expect(fetcher.mock.calls.some(([url, opts]) => url.endsWith('/small') && !opts?.method)).toBe(true)
  expect(entries.size).toBe(5) // 影片一塊＋影片索引＋字幕＋封面＋metadata
  expect(await (await entries.get('https://shelf.test/offline/a/video/0')!.clone()).text()).toBe('abcd')
  expect(await entries.get('https://shelf.test/offline/a/video.index')!.clone().json()).toMatchObject({ size: 4, count: 1 })
  expect(progress).toHaveBeenLastCalledWith(12, 12)
  expect(await offline.localSrc('a')).toBe('/offline/a/video')
  expect(await offline.localSub('a')).toBe('/offline/a/sub.vtt')
  expect((await offline.localMeta('a'))?.next).toBe('b')
  expect(JSON.parse(storage.get('offline.videos')!).a.bytes).toBe(12)
  await offline.removeVideo('a')
  expect(entries.size).toBe(0)
  expect(await offline.localSrc('a')).toBeNull()
})
test('串流中斷清掉所有已存片段，不發布壞項目', async () => {
  const { entries, storage } = browser()
  vi.stubGlobal('fetch', downloads(true))
  const offline = await import('./offline')
  await expect(offline.saveVideo(video, () => {})).rejects.toThrow('中斷')
  expect(entries.size).toBe(0)
  expect(JSON.parse(storage.get('offline.videos')!)).toEqual({})
})
test('空間不足時在下載 body 前拒絕', async () => {
  browser()
  vi.stubGlobal('navigator', { languages: ['zh-TW'], serviceWorker: { ready: Promise.resolve() }, storage: { estimate: async () => ({ quota: 8, usage: 0 }) } })
  const fetcher = downloads(); vi.stubGlobal('fetch', fetcher)
  const offline = await import('./offline')
  await expect(offline.saveVideo(video, () => {})).rejects.toThrow('空間不夠：還要')
  expect(fetcher.mock.calls.every(([, opts]) => opts?.method === 'HEAD')).toBe(true)
})
test('同步失敗不在同一輪重試，送出途中新增的進度也會送出', async () => {
  const { storage } = browser()
  const offline = await import('./offline')
  offline.queueProgress('a', p('a', 10))
  const failed = vi.fn().mockRejectedValue(new Error('離線'))
  vi.stubGlobal('fetch', failed)
  await offline.flushProgress()
  expect(failed).toHaveBeenCalledTimes(1)
  expect(JSON.parse(storage.get('offline.progress')!)).toEqual([p('a', 10)])
  const { api } = await import('./api')
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const save = vi.spyOn(api, 'saveProgress').mockImplementationOnce(async () => { await gate; return true }).mockResolvedValue(false)
  const flushing = offline.flushProgress()
  expect(save).toHaveBeenCalledTimes(1)
  offline.queueProgress('a', p('a', 20))
  offline.queueProgress('b', p('b', 30))
  release()
  await flushing
  expect(save.mock.calls.map(([id, progress]) => [id, progress.watched_at])).toEqual([['a', 10], ['a', 20], ['b', 30]])
  expect(JSON.parse(storage.get('offline.progress')!)).toEqual([])
})
test('latestProgress 保留最新資料，成功同步後仍可續播未下載的影片', async () => {
  const { storage } = browser()
  const offline = await import('./offline')
  expect(offline.latestProgress('a')).toBeNull()
  offline.queueProgress('a', p('a', 98))
  offline.queueProgress('a', p('a', 20))
  expect(offline.latestProgress('a')).toEqual({ position: 98, length: 100, watched_at: 98 })
  vi.stubGlobal('fetch', async () => Response.json({ applied: true }))
  await offline.flushProgress()
  expect(JSON.parse(storage.get('offline.progress')!)).toEqual([])
  expect(offline.withLocalProgress(video)).toMatchObject({ position: 98, watched_at: 98, done: true })
  expect(offline.latestProgress('a')?.watched_at).toBe(98)
})
test('未下載影片也合併舊版佇列，並保留 API 的其他欄位', async () => {
  const { storage } = browser()
  storage.set('offline.progress', JSON.stringify([p('a', 97)]))
  const offline = await import('./offline')
  expect(offline.withLocalProgress(video)).toMatchObject({ id: 'a', title: video.title, position: 97, done: true })
})
test('沒有 service worker controller 時不提供本機媒體路徑', async () => {
  browser()
  vi.stubGlobal('fetch', downloads())
  const offline = await import('./offline')
  await offline.saveVideo(video, () => {})
  Object.assign(navigator.serviceWorker, { controller: null })
  expect(await offline.localSrc('a')).toBeNull()
  expect(await offline.localSub('a')).toBeNull()
  expect(await offline.localMeta('a')).not.toBeNull()
})
test.each(['http', 'network', 'stream', 'length'])('封面失敗（%s）仍完成影片下載與進度', async failure => {
  const { storage, entries } = browser()
  const fetcher = downloads()
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (url.endsWith('poster.jpg') && options?.method !== 'HEAD') {
      if (failure === 'network') throw new Error('離線')
      if (failure === 'http') return new Response(null, { status: 404 })
      if (failure === 'stream') return new Response(new ReadableStream({ start(c) { c.error(new Error('中斷')) } }))
      return new Response('ab', { headers: { 'content-length': '4' } })
    }
    return fetcher(url, options)
  })
  const offline = await import('./offline')
  const progress = vi.fn()
  await offline.saveVideo(video, progress)
  expect(entries.size).toBe(4)
  expect(await offline.localSrc('a')).toBe('/offline/a/video')
  expect(JSON.parse(storage.get('offline.videos')!).a.bytes).toBe(8)
  expect(progress).toHaveBeenLastCalledWith(8, 8)
})
test('service worker ready 十秒逾時，且不下載影片', async () => {
  browser()
  vi.useFakeTimers()
  Object.assign(navigator.serviceWorker, { ready: new Promise(() => {}) })
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher)
  const offline = await import('./offline')
  const result = expect(offline.saveVideo(video, () => {})).rejects.toThrow('離線功能還沒準備好，請重新整理頁面再試')
  await vi.advanceTimersByTimeAsync(10000)
  await result
  expect(fetcher).not.toHaveBeenCalled()
})
test('service worker 預存外殼及延後載入的字幕 parser／語系', async () => {
  const { cache, entries } = browser()
  const files: Record<string, string> = {
    '/': '<script src="/assets/app.js"></script><link href="/assets/app.css">',
    '/assets/app.js': 'import(`./parser.js`); import("./zh-TW.js")',
    '/assets/parser.js': 'export const parser = true',
    '/assets/zh-TW.js': 'export const locale = true',
    '/assets/app.css': 'body {}',
    '/manifest.webmanifest': '{}',
  }
  vi.stubGlobal('fetch', async (url: string) => new Response(files[url] ?? '', { status: url in files ? 200 : 404 }))
  const self = { location: { origin: 'https://shelf.test' }, addEventListener() {} }
  const precache = new Function('self', 'caches', `${swSource}; return precacheShell`)(self, { open: async () => cache })
  await precache()
  expect(entries.has('https://shelf.test/')).toBe(true)
  expect(entries.has('https://shelf.test/assets/parser.js')).toBe(true)
  expect(entries.has('https://shelf.test/assets/zh-TW.js')).toBe(true)
})
test('大影片切成每塊 4MB 存，最後一塊是剩下的', async () => {
  const { entries } = browser()
  const size = 9 * 1024 * 1024
  const fetcher = downloads()
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => url.endsWith('/small') && !options?.method
    ? new Response(new Uint8Array(size), { headers: { 'content-length': String(size), 'content-type': 'video/mp4' } })
    : fetcher(url, options))
  const offline = await import('./offline')
  await offline.saveVideo(video, () => {})
  expect(await entries.get('https://shelf.test/offline/a/video.index')!.clone().json()).toMatchObject({ size, count: 3, chunk: offline.CHUNK })
  const sizes = await Promise.all([0, 1, 2].map(async n => (await entries.get(`https://shelf.test/offline/a/video/${n}`)!.clone().arrayBuffer()).byteLength))
  expect(sizes).toEqual([offline.CHUNK, offline.CHUNK, size - 2 * offline.CHUNK])
})
test('舊格式（整支一份、沒有索引）不當成已存，要重存', async () => {
  const { cache, storage } = browser()
  storage.set('offline.videos', JSON.stringify({ a: { id: 'a' } }))
  await cache.put('/offline/a/video', new Response('0123'))
  const offline = await import('./offline')
  expect(await offline.localSrc('a')).toBeNull()
  await offline.pruneLegacy()
  expect(await cache.match('/offline/a/video')).toBeUndefined()
  expect(JSON.parse(storage.get('offline.videos')!)).toEqual({})
})
test('真正的 service worker 支援完整、開放、suffix、越界 Range（跨塊）', async () => {
  const { cache } = browser()
  await cache.put('/offline/a/video.index', Response.json({ size: 10, chunk: 4, count: 3, type: 'video/mp4' }))
  for (const [n, text] of ['0123', '4567', '89'].entries()) await cache.put(`/offline/a/video/${n}`, new Response(text))
  const handlers: Record<string, (event: unknown) => void> = {}
  const self = { location: { origin: 'https://shelf.test' }, addEventListener: (name: string, handler: (event: unknown) => void) => { handlers[name] = handler } }
  new Function('self', 'caches', swSource)(self, { open: async () => cache })
  async function request(range?: string) {
    let result: Promise<Response> | undefined
    handlers.fetch({ request: new Request('https://shelf.test/offline/a/video', { headers: range ? { range } : {} }), respondWith: (response: Promise<Response>) => { result = response } })
    return (await result)!
  }
  expect(await (await request()).text()).toBe('0123456789')
  const part = await request('bytes=2-5')
  expect(part.status).toBe(206)
  expect(part.headers.get('content-range')).toBe('bytes 2-5/10')
  expect(part.headers.get('content-length')).toBe('4')
  expect(await part.text()).toBe('2345')
  expect(await (await request('bytes=8-')).text()).toBe('89')
  expect(await (await request('bytes=-3')).text()).toBe('789')
  expect(await (await request('bytes=8-99')).text()).toBe('89')
  for (const range of ['bytes=10-', 'bytes=4-2', 'bytes=-0', 'bytes=0-1,4-5']) {
    const res = await request(range)
    expect(res.status).toBe(416)
    expect(res.headers.get('content-range')).toBe('bytes */10')
  }
})

test('新版 Chrome 回報的「已用量 + 10GiB」不當成真的剩餘空間', async () => {
  const { realFree } = await import('./offline')
  expect(realFree(7e6, 7e6 + 10 * 2 ** 30)).toBeNull()
  expect(realFree(2e9, 12e9)).toBe(10e9)
  expect(realFree(5e9, 3e9)).toBe(0)
})

test('收藏沒網路時排隊：同一支只留最後一次，連上後送出就清掉；伺服器拒絕也不再重送', async () => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) })
  const { queueFavorite, pendingFavorite, flushFavorites } = await import('./offline')
  queueFavorite('a', true); queueFavorite('a', false); queueFavorite('b', true); queueFavorite('gone', true)
  expect(pendingFavorite('a')).toBe(false)
  const sent: string[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.includes('/b')) throw new TypeError('offline')
    sent.push(`${url} ${init.body}`)
    return new Response('{}', { status: url.includes('gone') ? 404 : 200 })
  })
  await flushFavorites()
  expect(sent).toEqual(['/api/favorites/a {"on":false}', '/api/favorites/gone {"on":true}'])
  expect(pendingFavorite('a')).toBeUndefined()
  expect(pendingFavorite('gone')).toBeUndefined()
  expect(pendingFavorite('b')).toBe(true)
})

test('收藏送出前先排隊，成功後清掉，但保留途中變更的選擇', async () => {
  browser()
  const { saveFavorite, pendingFavorite, queueFavorite } = await import('./offline')
  vi.stubGlobal('fetch', async () => {
    expect(pendingFavorite('a')).toBe(true)
    return new Response(null, { status: 204 })
  })
  await saveFavorite('a', true)
  expect(pendingFavorite('a')).toBeUndefined()
  const sending = saveFavorite('a', true)
  queueFavorite('a', false)
  await sending
  expect(pendingFavorite('a')).toBe(false)
})

test('收藏與補送只有 HttpError 才算拒絕，逾時和其他錯誤保留待送', async () => {
  browser()
  const { saveFavorite, pendingFavorite, flushFavorites } = await import('./offline')
  const { HttpError } = await import('./api')
  const timeout = new DOMException('timeout', 'TimeoutError')
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(timeout).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(new Response(null, { status: 403 })))
  await expect(saveFavorite('a', false)).rejects.toBe(timeout)
  expect(pendingFavorite('a')).toBe(false)
  await flushFavorites()
  expect(pendingFavorite('a')).toBe(false)
  await expect(saveFavorite('a', true)).rejects.toBeInstanceOf(HttpError)
  expect(pendingFavorite('a')).toBeUndefined()
})
