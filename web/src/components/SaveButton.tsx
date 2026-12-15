import { Check, Download, LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import type { VideoOut } from '../api'
import { isNative, offlineSupported, saveVideo, useSaved } from '../offline'
import { useT } from '../i18n'

export function SaveButton({ video, className = 'btn btn-ghost' }: { video: VideoOut; className?: string }) {
  const messages = useT()
  const saved = useSaved()[video.id]
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (saved) {
    return <span className={`${className} is-saved`} aria-disabled><Check size={16} aria-hidden />{messages.saved}</span>
  }
  if (isNative() || !offlineSupported) return null
  const start = async () => {
    setError(null)
    setBusy({ done: 0, total: 1 })
    try {
      await saveVideo(video, (done, total) => setBusy({ done, total }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  const pct = busy && busy.total ? Math.round((busy.done / busy.total) * 100) : 0
  return (
    <span className="save">
      <button type="button" className={className} onClick={start} disabled={!!busy}>
        {busy ? <LoaderCircle size={16} className="spin" aria-hidden /> : <Download size={16} aria-hidden />}
        {busy ? messages.downloading(pct) : messages.download}
      </button>
      {error && <span className="save-error" role="alert">{error}</span>}
    </span>
  )
}
