import { useSyncExternalStore } from 'react'
import zhTW, { type Messages } from './zh-TW'
import en from './en'

export const LOCALES = [
  { code: 'zh-TW', name: '繁體中文', match: ['zh'], messages: zhTW },
  { code: 'en', name: 'English', match: ['en'], messages: en },
] as const

export type Locale = typeof LOCALES[number]['code']

export function detectLocale(stored: string | null, languages: readonly string[]): Locale {
  const saved = LOCALES.find(l => l.code === stored)
  if (saved) return saved.code
  for (const language of languages) {
    const match = LOCALES.find(l => l.match.some(prefix => language.toLowerCase().startsWith(prefix.toLowerCase())))
    if (match) return match.code
  }
  return 'en'
}

function initialLocale(): Locale {
  let stored = null
  try { stored = localStorage.getItem('lang') } catch { /* 儲存空間不可用 */ }
  return detectLocale(stored, typeof navigator === 'undefined' ? [] : navigator.languages ?? (navigator.language ? [navigator.language] : []))
}

let locale = initialLocale()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const getLocale = () => locale

function updateHtmlLang() {
  if (typeof document !== 'undefined') document.documentElement.lang = locale
}
updateHtmlLang()

export function setLocale(code: string) {
  if (!LOCALES.some(l => l.code === code)) return
  locale = code as Locale
  try { localStorage.setItem('lang', locale) } catch { /* 儲存空間不可用 */ }
  updateHtmlLang()
  listeners.forEach(listener => listener())
}

export function useLocale() {
  return useSyncExternalStore(subscribe, getLocale)
}

export function t(): Messages {
  return LOCALES.find(l => l.code === locale)!.messages
}

export function useT(): Messages {
  useLocale()
  return t()
}

export function unitFor(unit?: string | Record<string, string>, code: Locale = locale): string {
  const fallback = LOCALES.find(l => l.code === code)!.messages.genericUnit
  return (typeof unit === 'string' ? (code === 'zh-TW' ? unit : undefined) : unit?.[code]) || fallback
}
