import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatBytes } from '../App'
import { Label } from '../components/Marks'
import { keepStorage, offlineSupported, realFree, removeVideo, type Saved as SavedItem } from '../offline'
import { href, onLink } from '../router'
import { applyUpdate, checkUpdate, currentScript } from '../update'
import { useT, t } from '../i18n'

export function Saved({ saved }: { saved: Record<string, SavedItem> }) {
  const messages = useT()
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
        <h1>{messages.saved}</h1>
        <p className="section-meta num">{messages.videos(items.length)}・{formatBytes(total)}{free !== null ? messages.freeSpace(formatBytes(free)) : ''}</p>
      </div>
      {kept === false && <p className="notice">{messages.persistenceDenied}</p>}
      {!offlineSupported && <p className="notice">{messages.downloadUnsupportedHelp}</p>}
      {items.length === 0 ? (
        <div className="card empty-card">
          <p className="card-title">{messages.noSaved}</p>
          <p>{messages.savedHelp}</p>
        </div>
      ) : (
        <table className="loans">
          <thead><tr><th scope="col" className="c-label">{messages.label}</th><th scope="col">{messages.video}</th><th scope="col" className="r">{messages.size}</th><th scope="col" className="r"><span className="sr-only">{messages.delete}</span></th></tr></thead>
          <tbody>
            {items.map(s => (
              <tr key={s.id}>
                <td className="c-label"><Label course={s.course} title={s.course_title} /></td>
                <th scope="row">
                  <a href={href.watch(s.id)} onClick={onLink}>{s.title}</a>
                  <span className="sub-line">{s.course_title}{s.hasSub ? '' : messages.noSubSuffix}</span>
                </th>
                <td className="r num">{formatBytes(s.bytes)}</td>
                <td className="r">
                  <button type="button" className="btn btn-icon" onClick={() => removeVideo(s.id)} aria-label={messages.deleteSaved(s.title)}>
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
  const messages = useT()
  const fingerprint = currentScript()?.match(/\/assets\/index-([^/]+)\.js$/)?.[1] ?? messages.development
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const update = async () => { if (!(await applyUpdate())) setNote(t().retryLater) }
  const check = async () => {
    if (busy) return
    setBusy(true)
    try {
      const result = await checkUpdate()
      if (result === 'new') { setNote(t().foundUpdate); await update() }
      else setNote(result === 'same' ? t().upToDate : t().retryLater)
    } finally { setBusy(false) }
  }
  return (
    <section className="version" aria-labelledby="version-title">
      <h2 id="version-title">{messages.version}</h2>
      <div className="version-row">
        <span>課架<small className="num">{fingerprint}</small></span>
        <button type="button" className="btn btn-ghost" onClick={check} disabled={busy}>{messages.checkUpdate}</button>
      </div>
      <div className="version-row">
        <span className="hint">{messages.updateHelp}</span>
        <button type="button" className="btn btn-ghost" onClick={update}>{messages.forceReload}</button>
      </div>
      <p className="version-note" role="status">{note}</p>
    </section>
  )
}
