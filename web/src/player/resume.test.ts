import { expect, test } from 'vitest'
import { pickLatest, ResumeState, newerElsewhere, SendGate } from './resume'

const progress = (watched_at: number, position = 50) => ({ watched_at, position, length: 100 })
test.each([0, 1, 2])('三種來源各自最新時選對進度：%i', newest => {
  const sources = [progress(1), progress(2), progress(3)]
  sources[newest] = progress(10, 97)
  expect(pickLatest({ ...sources[0], title: '課程', done: false }, sources[1], sources[2]))
    .toEqual({ ...progress(10, 97), title: '課程', done: true })
})
test('done 依 97% 重算，而不是沿用舊旗標', () => {
  expect(pickLatest({ ...progress(1, 99), done: true }, progress(2, 96.9)).done).toBe(false)
  expect(pickLatest(progress(1, 97)).done).toBe(true)
  expect(pickLatest({ ...progress(1, 0), length: 0 }).done).toBe(false)
})

const media = () => ({ currentTime: 0, duration: 100, seeking: false, paused: true })
test('只載入已看完影片的 metadata，不會回報零進度', () => {
  const state = new ResumeState(99), v = media()
  state.retry(v)
  expect(state.pendingTarget).toBeNull()
  expect(state.canSend(v)).toBe(false)
  v.paused = false
  state.playing(v)
  expect(state.canSend(v)).toBe(true)
})
test('iPhone 忽略跳轉時重試，playing 但尚未到續播位置不送出', () => {
  const state = new ResumeState(50), v = media()
  let attempts = 0, time = 0
  Object.defineProperty(v, 'currentTime', { get: () => time, set: () => { attempts++ } })
  state.retry(v) // loadedmetadata
  state.retry(v) // loadeddata
  state.retry(v) // canplay
  state.retry(v) // play
  v.paused = false
  state.playing(v)
  expect(attempts).toBe(5)
  expect(state.pendingTarget).toBe(50)
  expect(state.canSend(v)).toBe(false)
  time = 50
  state.seeked(v)
  expect(state.pendingTarget).toBeNull()
  expect(state.canSend(v)).toBe(true)
})
test('自動跳轉的 seeked 不代表使用者已觀看', () => {
  const state = new ResumeState(50), v = media()
  state.retry(v)
  state.seeked(v)
  expect(state.pendingTarget).toBeNull()
  expect(state.canSend(v)).toBe(false)
  v.currentTime = 60
  state.seeked(v)
  expect(state.canSend(v)).toBe(true)
})
test('playing 發生時仍在 seeking，等 seeked 完成才 armed', () => {
  const state = new ResumeState(50), v = media()
  state.retry(v)
  v.paused = false; v.seeking = true
  state.playing(v)
  expect(state.canSend(v)).toBe(false)
  v.seeking = false
  state.seeked(v)
  expect(state.canSend(v)).toBe(true)
})
test('使用者在續播跳轉完成前選擇別的位置，尊重使用者並允許回報', () => {
  const state = new ResumeState(50), v = media()
  state.retry(v)
  v.currentTime = 75
  state.seeked(v)
  expect(state.pendingTarget).toBeNull()
  expect(v.currentTime).toBe(75)
  expect(state.canSend(v)).toBe(true)
})
test('currentTime 設定拋錯仍保留目標等待重試', () => {
  const state = new ResumeState(50), v = media()
  Object.defineProperty(v, 'currentTime', { get: () => 0, set: () => { throw new Error('not ready') } })
  expect(() => state.retry(v)).not.toThrow()
  expect(state.pendingTarget).toBe(50)
  expect(state.canSend(v)).toBe(false)
})

test('位置沒變就不送：開著沒播的舊頁面不會用新時間蓋掉別台的進度', () => {
  const gate = new SendGate(3100)
  expect(gate.take(3100)).toBe(false)
  expect(gate.take(3100.4)).toBe(false)
  expect(gate.take(3105)).toBe(true)
  expect(gate.take(3105)).toBe(false)
  expect(gate.take(3000)).toBe(true)
})

test('回到前景時別台看得比較新才跳過去', () => {
  expect(newerElsewhere({ position: 3100, at: 100 }, { position: 2900, length: 6000, watched_at: 200 })).toBe(2900)
  expect(newerElsewhere({ position: 3100, at: 300 }, { position: 2900, length: 6000, watched_at: 200 })).toBeNull()
  expect(newerElsewhere({ position: 3100, at: 100 }, { position: 3101, length: 6000, watched_at: 200 })).toBeNull()
})
