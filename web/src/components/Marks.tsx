import { useState } from 'react'
import { labelFor } from '../labels'
import { stampLabel } from '../format'
import { useT } from '../i18n'

// 紫色日期章：角度由日期決定，同一天每次看都一樣歪
export function Stamp({ day, fresh = false }: { day: string; fresh?: boolean }) {
  let h = 0
  for (const ch of day) h = (h * 17 + ch.charCodeAt(0)) % 997
  const tilt = ((h % 9) - 4) * 0.8
  return (
    <span className={`stamp${fresh ? ' is-fresh' : ''}`} style={{ '--tilt': `${tilt}deg` } as React.CSSProperties}>
      <time dateTime={day}>{stampLabel(day)}</time>
    </span>
  )
}

// 今天的章只在第一次看到時蓋下去；之後回到頁面就直接是蓋好的
function useFreshOnce(vid: string, day: string | undefined): boolean {
  const [fresh] = useState(() => {
    if (!day) return false
    const key = `stamp.seen:${vid}:${day}`
    try {
      if (localStorage.getItem(key)) return false
      localStorage.setItem(key, '1')
      return true
    } catch { return false }
  })
  return fresh
}

export function Stamps({ vid, days, max = 3, today }: { vid: string; days: string[]; max?: number; today?: string }) {
  const messages = useT()
  const fresh = useFreshOnce(vid, today && days.includes(today) ? today : undefined)
  if (!days.length) return null
  const shown = days.slice(-max)
  return (
    <span className="stamps" aria-label={messages.watchedDays(days.length, days[days.length - 1])}>
      {days.length > max && <span className="stamps-more">＋{days.length - max}</span>}
      {shown.map(d => <Stamp key={d} day={d} fresh={fresh && d === today} />)}
    </span>
  )
}

// 書標：平塗色塊＋一個字
export function Label({ course, title, size = 'md' }: { course: string; title?: string; size?: 'sm' | 'md' | 'lg' }) {
  const l = labelFor(course, title)
  return <span className={`label label-${size}`} style={{ background: l.color }} aria-hidden>{l.mark}</span>
}
