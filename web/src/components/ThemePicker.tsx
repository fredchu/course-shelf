import { useT } from '../i18n'
import { setTheme, THEMES, useTheme } from '../theme'

export function ThemePicker() {
  const theme = useTheme()
  const messages = useT()
  const names = { system: messages.themeSystem, light: messages.themeLight, dark: messages.themeDark }
  return (
    <label className="theme-picker">
      <span className="sr-only">{messages.theme}</span>
      <select aria-label={messages.theme} value={theme} onChange={e => setTheme(e.target.value)}>
        {THEMES.map(t => <option key={t} value={t}>{names[t]}</option>)}
      </select>
    </label>
  )
}
