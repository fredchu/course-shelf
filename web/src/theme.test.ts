import { beforeEach, expect, test, vi } from 'vitest'
import { setTheme } from './theme'

let html: { dataset: Record<string, string> }
let stored: Record<string, string>
beforeEach(() => {
  html = { dataset: {} }
  stored = {}
  vi.stubGlobal('document', { documentElement: html })
  vi.stubGlobal('localStorage', { setItem: (k: string, v: string) => { stored[k] = v } })
})

test('fixed themes set the html attribute and are remembered; system clears it', () => {
  setTheme('dark')
  expect(html.dataset.theme).toBe('dark')
  expect(stored.theme).toBe('dark')
  setTheme('light')
  expect(html.dataset.theme).toBe('light')
  setTheme('system')
  expect(html.dataset.theme).toBeUndefined()
  expect(stored.theme).toBe('system')
})

test('unknown values are ignored', () => {
  setTheme('dark')
  setTheme('sepia')
  expect(html.dataset.theme).toBe('dark')
  expect(stored.theme).toBe('dark')
})
