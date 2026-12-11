import { LOCALES, setLocale, useLocale, useT } from '../i18n'

export function LanguagePicker({ className = '' }: { className?: string }) {
  const locale = useLocale()
  const messages = useT()
  if (LOCALES.length < 2) return null
  return (
    <label className={`language-picker ${className}`}>
      <span className="sr-only">{messages.language}</span>
      <select aria-label={messages.language} value={locale} onChange={e => setLocale(e.target.value)}>
        {LOCALES.map(l => <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>)}
      </select>
    </label>
  )
}
