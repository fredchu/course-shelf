import { expect, test, vi } from 'vitest'
import { loadCourseRate, nextRate, RateTally, saveCourseRate } from './speed'

test('倍速乘除二並限制在 1 到 8', () => {
  expect(nextRate(1, 1)).toBe(2)
  expect(nextRate(4, 1)).toBe(8)
  expect(nextRate(8, 1)).toBe(8)
  expect(nextRate(8, -1)).toBe(4)
  expect(nextRate(1, -1)).toBe(1)
  expect(nextRate(1.5, 1)).toBe(3)
  expect(nextRate(1.25, -1)).toBe(1)
})

test('記住看最久的速度，短暫切 8 倍不影響', () => {
  const t = new RateTally()
  t.add(2, 900)
  t.add(8, 60)
  expect(t.best()).toBe(2)
  t.add(8, 900)
  expect(t.best()).toBe(8)
})

test('看不到 10 秒不算數', () => {
  const t = new RateTally()
  expect(t.best()).toBeNull()
  t.add(4, 9)
  expect(t.best()).toBeNull()
  t.add(4, 1)
  expect(t.best()).toBe(4)
})

test('每門課分開存，讀到壞值就當沒有', () => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) })
  saveCourseRate('甲', 2)
  saveCourseRate('乙', 1.5)
  expect(loadCourseRate('甲')).toBe(2)
  expect(loadCourseRate('乙')).toBe(1.5)
  expect(loadCourseRate('丙')).toBeNull()
  localStorage.setItem('rate:丁', 'abc')
  expect(loadCourseRate('丁')).toBeNull()
  localStorage.setItem('rate:丁', '99')
  expect(loadCourseRate('丁')).toBeNull()
})
