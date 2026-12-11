import { afterEach, expect, test, vi } from 'vitest'
import { detectLocale, getLocale, LOCALES, setLocale, t, unitFor } from './index'
import zhTW from './zh-TW'
import en from './en'

afterEach(() => { setLocale('zh-TW'); vi.unstubAllGlobals() })

test('stored choice takes precedence; invalid choices use browser preferences', () => {
  expect(detectLocale('zh-TW', ['en-US'])).toBe('zh-TW')
  expect(detectLocale('en', ['zh-TW'])).toBe('en')
  expect(detectLocale('unknown', ['zh-HK', 'en'])).toBe('zh-TW')
})

test('browser preferences are matched in order by prefix, with English fallback', () => {
  expect(detectLocale(null, ['fr', 'zh-CN', 'en-US'])).toBe('zh-TW')
  expect(detectLocale(null, ['en-GB', 'zh-TW'])).toBe('en')
  expect(detectLocale(null, ['fr', 'ja'])).toBe('en')
  expect(detectLocale(null, [])).toBe('en')
  expect(detectLocale(null, ['ZH-hk'])).toBe('zh-TW')
})

test('units support legacy strings, locale maps and missing translations', () => {
  expect(unitFor('堂', 'zh-TW')).toBe('堂')
  expect(unitFor('堂', 'en')).toBe('videos')
  expect(unitFor({ 'zh-TW': '集', en: 'episodes' }, 'en')).toBe('episodes')
  expect(unitFor({ en: 'episodes' }, 'zh-TW')).toBe('支')
  expect(unitFor({ 'zh-TW': '集' }, 'en')).toBe('videos')
  expect(unitFor(undefined, 'zh-TW')).toBe('支')
  expect(unitFor(undefined, 'en')).toBe('videos')
})

test('English count messages handle singular and plural', () => {
  expect(en.videos(0)).toBe('0 videos')
  expect(en.videos(1)).toBe('1 video')
  expect(en.videos(2)).toBe('2 videos')
  expect(Object.keys(en).sort()).toEqual(Object.keys(zhTW).sort())
  expect(LOCALES.map(l => l.code)).toEqual(['zh-TW', 'en'])
})

test('switching persists only lang, updates HTML and non-component translations', () => {
  const setItem = vi.fn()
  vi.stubGlobal('localStorage', { setItem })
  vi.stubGlobal('document', { documentElement: { lang: '' } })
  setLocale('en')
  expect(getLocale()).toBe('en')
  expect(t().download).toBe('Download')
  expect(document.documentElement.lang).toBe('en')
  expect(setItem).toHaveBeenCalledWith('lang', 'en')
  setLocale('unknown')
  expect(getLocale()).toBe('en')
  setLocale('zh-TW')
  expect(t().download).toBe('下載')
})

test('unavailable storage does not prevent language switching', () => {
  vi.stubGlobal('localStorage', { setItem() { throw new Error('blocked') } })
  expect(() => setLocale('en')).not.toThrow()
  expect(t().videos(1)).toBe('1 video')
})
