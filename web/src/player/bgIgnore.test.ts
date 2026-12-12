import { afterEach, expect, it, vi } from 'vitest'
import { isBgIgnored } from './bgIgnore'

// # ponytail: Node 用最小 Element 替身；完整 DOM 互動留給瀏覽器驗證。
class TestElement extends EventTarget {
  constructor(private ignored = false, private parent?: TestElement) { super() }
  closest(selector: string): TestElement | null {
    if (selector !== '[data-bg-ignore]') throw new Error(selector)
    return this.ignored ? this : this.parent?.closest(selector) ?? null
  }
}
afterEach(() => vi.unstubAllGlobals())
it('ignores marked roots and descendants, but accepts other event targets', () => {
  vi.stubGlobal('Element', TestElement)
  const panel = new TestElement(true)
  expect(isBgIgnored(panel)).toBe(true)
  expect(isBgIgnored(new TestElement(false, panel))).toBe(true)
  expect(isBgIgnored(new TestElement())).toBe(false)
  expect(isBgIgnored(new EventTarget())).toBe(false)
  expect(isBgIgnored(null)).toBe(false)
})
