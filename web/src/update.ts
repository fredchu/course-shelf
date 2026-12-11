// 版本檢查更新（仿並讀 Tandem）：主畫面 app 切回前景常只是恢復、不重新載入，可能一直停在舊版。
// 做法：跳過快取重抓首頁，比對主程式帶指紋的檔名；有新版就清掉網頁外殼的快取再重新整理。
// 存進手機的影片（offline-media）、播放資料快取與 localStorage 都不動。

// 主程式檔名帶指紋（例：/assets/index-AbC123.js），換版就會變
export function scriptFromHtml(html: string): string | null {
  for (const tag of html.matchAll(/<script\b[^>]*>/gi)) {
    const attrs = new Map<string, string>()
    for (const attr of tag[0].matchAll(/\s([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      attrs.set(attr[1].toLowerCase(), attr[2] ?? attr[3] ?? attr[4])
    }
    const src = attrs.get('src')
    if (attrs.get('type') === 'module' && src && /^\/assets\/.+\.js$/.test(src)) return src
  }
  return null
}

export function isNewer(current: string | null, remote: string | null): boolean {
  return current !== null && remote !== null && current !== remote
}

export const currentScript = () =>
  document.querySelector('script[type="module"][src^="/assets/"]')?.getAttribute('src') ?? null

// fresh 參數讓離線程式直接放行、不給存著的版本
const freshIndex = () => fetch('/index.html?fresh=' + Date.now(), { cache: 'no-store' })

export async function checkUpdate(): Promise<'new' | 'same' | 'offline'> {
  try {
    const res = await freshIndex()
    if (res.status !== 200) return 'offline'
    return isNewer(currentScript(), scriptFromHtml(await res.text())) ? 'new' : 'same'
  } catch {
    return 'offline'
  }
}

// 回傳 false＝連不上伺服器，什麼都沒動（先清掉外殼再抓不到，離線就打不開了）
export async function applyUpdate(): Promise<boolean> {
  const now = Date.now()
  const previous = Number(sessionStorage.getItem('shelf-updating'))
  if (previous && now - previous < 20_000) return true
  const probe = await freshIndex().catch(() => null)
  if (!probe?.ok) return false
  sessionStorage.setItem('shelf-updating', String(now))

  const workers = navigator.serviceWorker
  const reg = await workers?.getRegistration().catch(() => undefined)
  if (reg) {
    let changed = false
    let finish = () => {}
    const onChange = () => { changed = true; finish() }
    workers.addEventListener('controllerchange', onChange)
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await reg.update().catch(() => {})
      if (!changed && (reg.installing || reg.waiting)) {
        await new Promise<void>(resolve => {
          finish = resolve
          timer = setTimeout(resolve, 5000)
        })
      }
    } finally {
      clearTimeout(timer)
      workers.removeEventListener('controllerchange', onChange)
    }
  }

  const keys = await caches.keys()
  await Promise.all(keys.filter(key => key.startsWith('course-shell')).map(key => caches.delete(key)))
  location.reload()
  return true
}
