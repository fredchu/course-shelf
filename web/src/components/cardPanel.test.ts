import { expect, test } from 'vitest'
import { currentSegment } from './CardPanel'

const segments = [10, 30, 60].map((start, i) => ({
  id: `s${i}`, start, end: start + 20, title: `Segment ${i}`, questions: [],
}))

test('selects the first segment before playback reaches it, and follows later starts', () => {
  expect(currentSegment(segments, 0)).toBe(segments[0])
  expect(currentSegment(segments, 40)).toBe(segments[1])
  expect(currentSegment(segments, 100)).toBe(segments[2])
  expect(currentSegment(segments, 29.49)).toBe(segments[0])
  expect(currentSegment(segments, 29.5)).toBe(segments[1])
  expect(currentSegment([], 0)).toBeUndefined()
})
