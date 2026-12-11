import { useEffect, useRef, useState } from 'react'
import { applyUpdate, checkUpdate } from './update'
import { useT, t } from './i18n'

// 切回前景時查一次有沒有新版（十分鐘內不重查）；關掉後這次開著的期間不再提示
export function UpdateBanner() {
  const messages = useT()
  const [show, setShow] = useState(false)
  const [note, setNote] = useState('')
  const dismissed = useRef(false)
  const last = useRef(0)
  useEffect(() => {
    async function check() {
      if (document.visibilityState !== 'visible' || dismissed.current) return
      const now = Date.now()
      if (now - last.current < 10 * 60_000) return
      last.current = now
      if (await checkUpdate() === 'new' && !dismissed.current) setShow(true)
    }
    void check()
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [])
  if (!show) return null
  return (
    <div className="update-banner" role="status">
      <button type="button" className="update-action" onClick={async () => { if (!(await applyUpdate())) setNote(t().retryLater) }}>
        {note || messages.updateAvailable}
      </button>
      <button type="button" className="update-close" onClick={() => { dismissed.current = true; setShow(false) }} aria-label={messages.closeUpdate}>×</button>
    </div>
  )
}
