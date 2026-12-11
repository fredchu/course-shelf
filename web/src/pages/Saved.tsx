import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatBytes } from '../App'
import { Label } from '../components/Marks'
import { keepStorage, offlineSupported, realFree, removeVideo, type Saved as SavedItem } from '../offline'
import { href, onLink } from '../router'
import { applyUpdate, checkUpdate, currentScript } from '../update'

export function Saved({ saved }: { saved: Record<string, SavedItem> }) {
  const items = Object.values(saved).sort((a, b) => b.savedAt - a.savedAt)
  const total = items.reduce((n, s) => n + s.bytes, 0)
  const [free, setFree] = useState<number | null>(null)
  const [kept, setKept] = useState<boolean | null>(null)
  useEffect(() => {
    navigator.storage?.estimate?.().then(e => setFree(realFree(e.usage ?? 0, e.quota ?? 0))).catch(() => undefined)
    if (items.length) void keepStorage().then(setKept)
  }, [items.length])

  return (
    <div className="page saved">
      <div className="section-head">
        <h1>已下載</h1>
        <p className="section-meta num">{items.length} 支・{formatBytes(total)}{free !== null ? `・還能放 ${formatBytes(free)}` : ''}</p>
      </div>
      {kept === false && <p className="notice">瀏覽器沒答應長期保存：磁碟快滿時，這裡的影片可能被自動清掉。常用一陣子、或把課架安裝成 app 後會再申請一次。</p>}
      {!offlineSupported && <p className="notice">這個瀏覽器不能下載影片。iPhone 請從主畫面上的「課架」打開。</p>}
      {items.length === 0 ? (
        <div className="card empty-card">
          <p className="card-title">還沒有下載任何影片。</p>
          <p>在影片頁或「接著看」按「下載」，沒有網路時也能看，看到哪裡會在連上網後同步回去。</p>
        </div>
      ) : (
        <table className="loans">
          <thead><tr><th scope="col" className="c-label">書標</th><th scope="col">影片</th><th scope="col" className="r">大小</th><th scope="col" className="r"><span className="sr-only">刪除</span></th></tr></thead>
          <tbody>
            {items.map(s => (
              <tr key={s.id}>
                <td className="c-label"><Label course={s.course} title={s.course_title} /></td>
                <th scope="row">
                  <a href={href.watch(s.id)} onClick={onLink}>{s.title}</a>
                  <span className="sub-line">{s.course_title}{s.hasSub ? '' : '・無字幕'}</span>
                </th>
                <td className="r num">{formatBytes(s.bytes)}</td>
                <td className="r">
                  <button type="button" className="btn btn-icon" onClick={() => removeVideo(s.id)} aria-label={`刪除下載的 ${s.title}`}>
                    <Trash2 size={16} aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Version />
    </div>
  )
}

function Version() {
  const fingerprint = currentScript()?.match(/\/assets\/index-([^/]+)\.js$/)?.[1] ?? '開發版'
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const update = async () => { if (!(await applyUpdate())) setNote('連不上伺服器，稍後再試') }
  const check = async () => {
    if (busy) return
    setBusy(true)
    try {
      const result = await checkUpdate()
      if (result === 'new') { setNote('找到新版，更新中…'); await update() }
      else setNote(result === 'same' ? '已經是最新版' : '連不上伺服器，稍後再試')
    } finally { setBusy(false) }
  }
  return (
    <section className="version" aria-labelledby="version-title">
      <h2 id="version-title">版本</h2>
      <div className="version-row">
        <span>課架<small className="num">{fingerprint}</small></span>
        <button type="button" className="btn btn-ghost" onClick={check} disabled={busy}>檢查更新</button>
      </div>
      <div className="version-row">
        <span className="hint">檢查後沒換成新版時</span>
        <button type="button" className="btn btn-ghost" onClick={update}>強制重新載入</button>
      </div>
      <p className="version-note" role="status">{note}</p>
    </section>
  )
}
