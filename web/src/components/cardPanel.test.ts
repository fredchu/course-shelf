import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { isValidElement, type ReactNode, type ReactElement } from 'react'
import type { CardData, VideoDetail } from '../api'
import zhTW from '../i18n/zh-TW'
import { CardPanel, currentSegment } from './CardPanel'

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

test('single segment stays pinned while focused or dirty, then follows playback after blur', () => {
  expect(currentSegment(segments, 40, 's0')).toBe(segments[0])
  expect(currentSegment(segments, 100, 's0')).toBe(segments[0])
  expect(currentSegment(segments, 100, null)).toBe(segments[2])
  expect(currentSegment(segments, 40, 'removed')).toBe(segments[1])
})

// 不加 DOM 套件：執行元件產生的事件處理器，保留 hook 狀態以重繪檢查。
const ui = vi.hoisted(() => ({ states: [] as unknown[], cursor: 0, data: null as CardData | null, save: vi.fn() }))
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useState: (initial: unknown) => {
    const i = ui.cursor++
    if (!(i in ui.states)) ui.states[i] = typeof initial === 'function' ? initial() : initial
    return [ui.states[i], (value: unknown) => { ui.states[i] = value }]
  },
  useEffect: () => {},
  useRef: (current: unknown) => ({ current }),
}))
vi.mock('../notes', () => ({ useCard: () => ui.data, usePendingCount: () => 0, useStorageFailed: () => false, saveAnswer: ui.save }))
vi.mock('../i18n', () => ({ useT: () => zhTW }))

function nodes(tree: ReactNode): ReactElement<any>[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes)
  if (!isValidElement<{ children?: ReactNode }>(tree)) return []
  return [tree, ...nodes(tree.props.children)]
}
const renderPanel = () => { ui.cursor = 0; return CardPanel({ video: { id: 'v' } as VideoDetail }) }
beforeEach(() => {
  ui.states = []
  ui.save.mockClear()
  ui.data = { card: { format: 'course-shelf-card/1', title: 'Card', segments,
    exercises: [{ id: 'exercise', title: 'Exercise', body: 'Exercise body', questions: [] }], notes_md: 'First paragraph\n\n<script>plain text</script>' }, version: 1, answers: {} }
  vi.stubGlobal('document', { querySelector: () => ({ currentTime: 10 }) })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

test('textarea focus and unsaved typing pin the segment through debounce until blur', () => {
  vi.useFakeTimers()
  let tree = renderPanel()
  const box = nodes(tree).find(node => node.props.prompt === 's0')!
  const textarea = nodes((box.type as Function)(box.props)).find(node => node.type === 'textarea')!
  textarea.props.onFocus()
  ui.states[2] = 70
  expect(nodes(renderPanel()).some(node => node.props.prompt === 's0')).toBe(true)
  textarea.props.onChange({ target: { value: 'typed answer' } })
  vi.advanceTimersByTime(800)
  expect(ui.save).toHaveBeenCalledWith('v', 's0', 'typed answer')
  expect(nodes(renderPanel()).some(node => node.props.prompt === 's0')).toBe(true)
  textarea.props.onBlur()
  tree = renderPanel()
  expect(nodes(tree).some(node => node.props.prompt === 's2')).toBe(true)
  expect(nodes(tree).some(node => node.props.prompt === 's0')).toBe(false)
})

test('all-segments view ends with plain text notes and retains exercise body', () => {
  let tree = renderPanel()
  expect(nodes(tree).some(node => node.props.text === ui.data!.card.notes_md)).toBe(false)
  nodes(tree).find(node => node.props.className === 'card-toggle')!.props.onClick()
  tree = renderPanel()
  expect(nodes(tree).some(node => node.props.text === 'Exercise body')).toBe(true)
  const prose = nodes(tree).filter(node => node.props.text).at(-1)!
  expect(prose.props.text).toBe(ui.data!.card.notes_md)
  const paragraphs = nodes((prose.type as Function)(prose.props)).filter(node => node.type === 'p')
  expect(paragraphs.map(node => node.props.children)).toEqual(['First paragraph', '<script>plain text</script>'])
  expect(nodes((prose.type as Function)(prose.props)).some(node => node.props.dangerouslySetInnerHTML)).toBe(false)
})

test('touching the card pins its segment; moving on only offers a switch button', () => {
  let tree = renderPanel()
  tree.props.onPointerDown()
  ui.states[2] = 70
  tree = renderPanel()
  expect(nodes(tree).some(node => node.props.prompt === 's0')).toBe(true)
  const next = nodes(tree).find(node => node.props.className === 'card-next')!
  next.props.onClick()
  tree = renderPanel()
  expect(nodes(tree).some(node => node.props.prompt === 's2')).toBe(true)
  expect(nodes(tree).some(node => node.props.className === 'card-next')).toBe(false)
})
