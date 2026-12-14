import { Star } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { HttpError } from '../api'
import { useT } from '../i18n'
import { pendingFavorite, saveFavorite } from '../offline'

export function useFavorite(vid: string, initial?: boolean) {
  const messages = useT()
  const [on, setOn] = useState(() => pendingFavorite(vid) ?? !!initial)
  const [status, setStatus] = useState<'queued' | 'rejected' | null>(null)
  const sequence = useRef(0)
  const toggle = async () => {
    const id = ++sequence.current
    const next = !on
    setOn(next)
    setStatus(null)
    try {
      await saveFavorite(vid, next)
    } catch (e) {
      if (id !== sequence.current) return
      if (e instanceof HttpError) {
        setOn(!next)
        setStatus('rejected')
      } else {
        setStatus('queued')
      }
    }
  }
  return {
    on, toggle,
    note: status === 'queued' ? messages.favoriteQueued : null,
    error: status === 'rejected' ? messages.favoriteRejected : null,
  }
}

type Props = { vid: string; initial?: boolean; title: string; children: ReactNode }

export function FavStar({ vid, initial, title, children }: Props) {
  const messages = useT()
  const { on, toggle, note, error } = useFavorite(vid, initial)
  return (
    <div className="row-main">
      <button type="button" className="fav-star" aria-pressed={on}
        aria-label={messages.favoriteLesson(title)} title={on ? messages.favorited : messages.favorite}
        onClick={e => { e.preventDefault(); e.stopPropagation(); void toggle() }}>
        <Star size={18} aria-hidden fill={on ? 'currentColor' : 'none'} />
      </button>
      <div className="row-body">
        <div className="row-title">{children}</div>
        {note && <small className="fav-message" role="status">{note}</small>}
        {error && <small className="fav-message" role="alert">{error}</small>}
      </div>
    </div>
  )
}
