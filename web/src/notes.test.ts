import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Note, VideoOut } from './api'

// 不新增 DOM 套件；直接執行資料 hook 的 effect，訂閱快照照 React 的呼叫方式讀取。
const hooks = vi.hoisted(() => ({ effects: [] as (() => unknown)[] }))
vi.mock('react', () => ({
  useEffect: (effect: () => unknown) => { hooks.effects.push(effect) },
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
}))
let storage: Map<string, string>
beforeEach(() => {
  storage = new Map()
  hooks.effects = []
  vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) })
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
  vi.spyOn(Date, 'now').mockReturnValue(100)
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetModules() })
const note = (updated_at = 10, extra: Partial<Note> = {}): Note => ({
  id: 'note_1234', video: 'v', course: 'c', scope: 'time', at: 4, part_title: '', text: '',
  shot: 'none', shot_error: '', created_at: 1, updated_at, deleted: false, video_title: 'Video', course_title: 'Course', ...extra,
})
const read = (key: string) => JSON.parse(storage.get(key) || '{}')
async function mountNotes() {
  const notes = await import('./notes')
  notes.useNotes('v')
  await Promise.all(hooks.effects.splice(0).map(effect => effect()))
  return notes
}

test('newer wins on merge, local copy remains the display source', async () => {
  storage.set('notes.v1', JSON.stringify({ note_1234: note(20, { text: 'local' }) }))
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ notes: [note(10)] })))
  const notes = await mountNotes()
  expect(notes.useNotes('v')[0].text).toBe('local')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ notes: [note(30, { text: 'server' })] })))
  await mountNotes()
  await vi.waitFor(() => expect(notes.useNotes('v')[0].text).toBe('server'))
})
test('offline add then flush sends contract body and keeps local copy', async () => {
  const notes = await import('./notes')
  notes.saveNote(note())
  await notes.flushNotes()
  expect(notes.useNotes('v')).toHaveLength(1)
  expect(notes.usePendingCount()).toBe(1)
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => Response.json({ applied: true, note: { ...JSON.parse(String(init.body)), shot: 'none', shot_error: '' } }))
  vi.stubGlobal('fetch', fetcher)
  await notes.flushNotes()
  expect(fetcher.mock.calls[0][0]).toBe('/api/notes/note_1234')
  expect(fetcher.mock.calls[0][1].method).toBe('PUT')
  expect(JSON.parse(String(fetcher.mock.calls[0][1].body))).not.toHaveProperty('shot')
  expect(notes.usePendingCount()).toBe(0)
  expect(notes.useNotes('v')).toHaveLength(1)
})
test.each([400, 404, 422, 500])('%s kept as pending', async status => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status })))
  const notes = await import('./notes')
  notes.saveNote(note())
  await notes.flushNotes()
  expect(notes.usePendingCount()).toBe(1)
})
test('delete not revived by older server copy, including same millisecond edits', async () => {
  const notes = await import('./notes')
  notes.saveNote(note())
  notes.removeNote(notes.useNotes('v')[0])
  await notes.flushNotes()
  expect(read('notes.v1').note_1234).toMatchObject({ deleted: true, updated_at: 101 })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ notes: [note(100)] })))
  await mountNotes()
  expect(notes.useNotes('v')).toEqual([])
})
test('bookmark time minus 3 clamps at 0; IDs work without randomUUID', async () => {
  vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(255) })
  const notes = await import('./notes')
  const video = { id: 'v', title: 'Video', course: 'c', course_title: 'Course' } as VideoOut
  expect(notes.newId()).toMatch(/^[A-Za-z0-9_-]{22}$/)
  expect(notes.addBookmark(video, 2, []).at).toBe(0)
  expect(notes.addBookmark(video, 12.36, [{ start: 5, title: 'Part' }])).toMatchObject({ at: 9.4, part_title: 'Part', scope: 'time' })
  await notes.flushNotes()
})
test('shot waits for note and survives a reload and a rejected PUT', async () => {
  const notes = await import('./notes')
  notes.saveNote(note())
  notes.requestShot('note_1234')
  await notes.flushNotes()
  vi.resetModules()
  const reloaded = await import('./notes')
  const fetcher = vi.fn().mockResolvedValue(new Response('{}', { status: 422 }))
  vi.stubGlobal('fetch', fetcher)
  await reloaded.flushNotes()
  expect(fetcher.mock.calls.map(call => call[0])).toEqual(['/api/notes/note_1234'])
  expect(reloaded.usePendingCount()).toBe(2)
  fetcher.mockImplementation(async (url: string) => Response.json(url.endsWith('/shot') ? { shot: 'failed', shot_error: 'audio' } : { applied: true, note: read('notes.v1').note_1234 }))
  await reloaded.flushNotes()
  expect(fetcher.mock.calls.slice(1).map(call => call[0])).toEqual(['/api/notes/note_1234', '/api/notes/note_1234/shot'])
  expect(read('notes.v1').note_1234).toMatchObject({ shot: 'failed', shot_error: 'audio' })
  expect(reloaded.usePendingCount()).toBe(0)
})
test('edits made during a PUT are sent next, never removed by the old response', async () => {
  const notes = await import('./notes')
  let release!: (res: Response) => void
  const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve }))
    .mockImplementation(async (_url: string, init: RequestInit) => Response.json({ applied: true, note: { ...JSON.parse(String(init.body)), shot: 'none', shot_error: '' } }))
  vi.stubGlobal('fetch', fetcher)
  notes.saveNote(note())
  notes.saveNote({ ...read('notes.v1').note_1234, text: 'new' })
  release(Response.json({ applied: true, note: note(100) }))
  await notes.flushNotes()
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(notes.useNotes('v')[0].text).toBe('new')
  expect(notes.usePendingCount()).toBe(0)
})
test('answers survive offline reload, rejection, card revisions and older server answers', async () => {
  let notes = await import('./notes')
  notes.saveAnswer('v', 'old', 'local answer')
  await notes.flushNotes()
  vi.resetModules()
  notes = await import('./notes')
  expect(notes.usePendingCount()).toBe(1)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ card: { format: 'course-shelf-card/1', title: 'Card', segments: [{ id: 'new', start: 0, end: 10, title: 'New', questions: [] }] }, version: 2, answers: { old: { answer: 'older', answer_at: 1, grade: 'Feedback', grade_at: 20, stale: true } } })))
  notes.useCard('v')
  await Promise.all(hooks.effects.splice(0).map(effect => effect()))
  await vi.waitFor(() => expect(notes.useCard('v')?.answers.old).toMatchObject({ answer: 'local answer', grade: 'Feedback', stale: true }))
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })))
  await notes.flushNotes()
  expect(notes.usePendingCount()).toBe(1)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ applied: false })))
  await notes.flushNotes()
  expect(notes.usePendingCount()).toBe(0)
  expect(notes.useCard('v')?.answers.old.answer).toBe('local answer')
})

test('new card preserves local-only answers and merges grades independently of answer age', async () => {
  storage.set('answers.v1', JSON.stringify({ v: { answers: {
    old: { answer: 'local only', answer_at: 5, grade: '', grade_at: 0, stale: false },
    new: { answer: 'old', answer_at: 5, grade: 'newer local grade', grade_at: 30, stale: false },
  } } }))
  const data = { card: { format: 'course-shelf-card/1', title: 'Card', segments: [{ id: 'new', start: 0, end: 1, title: 'Part', questions: [] }] }, version: 1, answers: {
    new: { answer: 'server answer', answer_at: 20, grade: 'older grade', grade_at: 10, stale: false },
  } }
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(data)))
  const notes = await import('./notes')
  notes.useCard('v')
  hooks.effects.splice(0).forEach(effect => effect())
  await vi.waitFor(() => expect(notes.useCard('v')?.answers.old).toMatchObject({ answer: 'local only', stale: true }))
  expect(notes.useCard('v')?.answers.new).toMatchObject({ answer: 'server answer', grade: 'newer local grade', stale: false })
})
test('rejected shots remain pending and retry without another note edit', async () => {
  const notes = await import('./notes')
  notes.saveNote(note())
  await notes.flushNotes()
  notes.requestShot('note_1234')
  await notes.flushNotes()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/shot')
    ? new Response('{}', { status: 404 })
    : Response.json({ applied: false, note: read('notes.v1').note_1234 })))
  await notes.flushNotes()
  expect(notes.usePendingCount()).toBe(1)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ shot: 'ok', shot_error: '' })))
  await notes.flushNotes()
  expect(notes.usePendingCount()).toBe(0)
  expect(notes.useNotes('v')[0].shot).toBe('ok')
})
test('answer edits during upload are sent with distinct millisecond versions', async () => {
  const notes = await import('./notes')
  let release!: (response: Response) => void
  const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve }))
    .mockResolvedValue(Response.json({ applied: true }))
  vi.stubGlobal('fetch', fetcher)
  notes.saveAnswer('v', 'p1', 'first')
  notes.saveAnswer('v', 'p1', 'second')
  release(Response.json({ applied: true }))
  await notes.flushNotes()
  expect(fetcher.mock.calls.map(([url, init]) => [url, JSON.parse(init.body)])).toEqual([
    ['/api/cards/v/answers/p1', { answer: 'first', answer_at: 100 }],
    ['/api/cards/v/answers/p1', { answer: 'second', answer_at: 101 }],
  ])
  expect(notes.usePendingCount()).toBe(0)
})

test('contract-valid prototype names are ordinary note and answer IDs', async () => {
  const notes = await import('./notes')
  notes.saveNote(note(10, { id: '__proto__' }))
  notes.saveAnswer('__proto__', '__proto__', 'answer')
  await notes.flushNotes()
  expect(notes.usePendingCount()).toBe(2)
  expect(notes.useNotes('v')[0].id).toBe('__proto__')
  expect(read('answers.v1')['__proto__'].answers['__proto__'].answer).toBe('answer')
})

test('server-owned shot status refreshes even when note timestamp is unchanged', async () => {
  storage.set('notes.v1', JSON.stringify({ note_1234: note(20, { text: 'local' }) }))
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ notes: [note(20, { shot: 'ok', text: 'other' })] })))
  const notes = await mountNotes()
  await vi.waitFor(() => expect(notes.useNotes('v')[0]).toMatchObject({ shot: 'ok', text: 'local' }))
})
