import { expect, test } from 'vitest'
import { isNewer, scriptFromHtml } from './update'

test('從首頁 HTML 找出帶指紋的主程式檔名', () => {
  const html = `<link rel="modulepreload" href="/assets/x.js"><script type="module" crossorigin src="/assets/index-AbC123.js"></script>`
  expect(scriptFromHtml(html)).toBe('/assets/index-AbC123.js')
  expect(scriptFromHtml(`<script src="/assets/index-a.js"></script>`)).toBeNull()
  expect(scriptFromHtml('<p>維護中</p>')).toBeNull()
})

test('兩邊都認得出來、檔名不同才算有新版', () => {
  expect(isNewer('/assets/index-a.js', '/assets/index-b.js')).toBe(true)
  expect(isNewer('/assets/index-a.js', '/assets/index-a.js')).toBe(false)
  expect(isNewer(null, '/assets/index-b.js')).toBe(false)
  expect(isNewer('/assets/index-a.js', null)).toBe(false)
})
