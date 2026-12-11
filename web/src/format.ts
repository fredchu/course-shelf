import { t } from './i18n'

// 秒數 → 1:09:57／42:13
export function clock(sec: number): string {
  if (!isFinite(sec) || sec <= 0) return '0:00'
  const s = Math.floor(sec % 60), m = Math.floor(sec / 60) % 60, h = Math.floor(sec / 3600)
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}

// 剩下幾分鐘，給「剩 27 分」用
export function remaining(position: number, length: number): string {
  const left = Math.max(0, length - position)
  if (left >= 3600) return t().hoursMinutes(Math.floor(left / 3600), Math.round((left % 3600) / 60))
  return t().minutes(Math.max(1, Math.round(left / 60)))
}

export function percent(position: number, length: number): number {
  return length > 0 ? Math.min(100, Math.round((position / length) * 100)) : 0
}

// 2026-12-10 → 12-10；跨年才寫年份
export function stampLabel(day: string): string {
  const year = String(new Date().getFullYear())
  return day.startsWith(year) ? day.slice(5) : day
}

export function lastSeen(watchedAt: number): string {
  if (!watchedAt) return ''
  const d = new Date(watchedAt * 1000)
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${stampLabel(day)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function dayOf(watchedAt: number): string {
  const d = new Date(watchedAt * 1000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
