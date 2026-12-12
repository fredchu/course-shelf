import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Note, VideoOut } from './api'
import appSrc from './App.tsx?raw'
import mainSrc from './main.tsx?raw'

// 不新增 DOM 套件；直接執行資料 hook 的 effect，訂閱快照照 React 的呼叫方式讀取。
const hooks = vi.hoisted(() => ({
  effects: [] as (() => unknown)[],
  memos: new Map<string, { deps: unknown[]; value: unknown }>(),
  lastSnapshot: undefined as unknown,
}))
vi.mock('react', () => ({
  useEffect: (effect: () => unknown) => { hooks.effects.push(effect) },
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => (hooks.lastSnapshot = snapshot()),
  useMemo: <T>(fn: () => T, deps: unknown[]) => {
    const key = fn.toString()
    const hit = hooks.memos.get(key)
    if (hit && hit.deps.length === deps.length && hit.deps.every((d, i) => Object.is(d, deps[i]))) return hit.value as T
    const value = fn()
    hooks.memos.set(key, { deps, value })
    return value
  },
}))
let storage: Map<string, string>
beforeEach(() => {
  storage = new Map()
  hooks.effects = []
  hooks.memos.clear()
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
  expect(reloaded.usePendingCount()).toBe(1)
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
test.each([400, 422, 500])('retryable shot HTTP %s remains pending without another note edit', async status => {
  const notes = await import('./notes')
  notes.saveNote(note())
  await notes.flushNotes()
  notes.requestShot('note_1234')
  await notes.flushNotes()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/shot')
    ? new Response('{}', { status })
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

test('1. useNotes fetches include_deleted=1 and applies server tombstones (newer or equal)', async () => {
  storage.set('notes.v1', JSON.stringify({ note_1234: note(20, { text: 'local' }) }))
  const fetcher = vi.fn(async (_url: string) => Response.json({ notes: [note(20, { deleted: true })] }))
  vi.stubGlobal('fetch', fetcher)
  const notes = await mountNotes()
  expect(fetcher.mock.calls[0][0]).toContain('include_deleted=1')
  await vi.waitFor(() => expect(notes.useNotes('v')).toEqual([]))
  expect(read('notes.v1').note_1234.deleted).toBe(true)
})

test('2. QuotaExceededError keeps pending edits in memory, exposes useStorageFailed, and separates card body', async () => {
  const quotaError = () => { throw new DOMException('quota', 'QuotaExceededError') }
  let failStorage = true
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { if (failStorage) quotaError(); storage.set(k, v) },
  })
  const notes = await import('./notes')
  expect(notes.useStorageFailed()).toBe(false)
  expect(() => notes.saveNote(note(10, { text: 'offline-mem' }))).not.toThrow()
  expect(() => notes.saveAnswer('v', 'p1', 'mem-ans')).not.toThrow()
  await notes.flushNotes()
  expect(notes.useStorageFailed()).toBe(true)
  expect(notes.useNotes('v')).toHaveLength(1)
  expect(notes.usePendingCount()).toBe(2)

  const fetcher = vi.fn(async (url: string, init: RequestInit) => url.includes('/answers/')
    ? Response.json({ applied: true })
    : Response.json({ applied: true, note: { ...JSON.parse(String(init.body)), shot: 'none', shot_error: '' } }))
  vi.stubGlobal('fetch', fetcher)
  await notes.flushNotes()
  expect(fetcher.mock.calls.map(c => c[0])).toEqual(['/api/notes/note_1234', '/api/cards/v/answers/p1'])
  expect(notes.usePendingCount()).toBe(0)

  // 之後寫入成功時，useStorageFailed 應恢復為 false。
  failStorage = false
  notes.saveNote(note(200, { text: 'recovered' }))
  expect(notes.useStorageFailed()).toBe(true) // 答案後備尚未寫回。
  notes.saveAnswer('v', 'p1', 'recovered answer')
  await notes.flushNotes()
  expect(notes.useStorageFailed()).toBe(false)

  // 卡片本體應存在 card.<video>；放不下時靜默略過，answers.v1 只留答案與版本。
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { if (k.startsWith('card.')) quotaError(); storage.set(k, v) },
  })
  const cardPayload = {
    card: { format: 'course-shelf-card/1', title: 'Big Card', segments: [{ id: 'p1', start: 0, end: 10, title: 'S1', questions: [] }] },
    version: 3,
    answers: { p1: { answer: 'srv', answer_at: 50, grade: '', grade_at: 0, stale: false } },
  }
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(cardPayload)))
  notes.useCard('v')
  await Promise.all(hooks.effects.splice(0).map(effect => effect()))
  await vi.waitFor(() => expect(read('answers.v1').v?.version).toBe(3))
  expect(storage.has('card.v')).toBe(false)
  expect(notes.useStorageFailed()).toBe(true)
  expect(read('answers.v1').v).not.toHaveProperty('card')
})

test('3. flushNotes runs from main.tsx flushAll instead of App.tsx', () => {
  expect(appSrc).not.toContain('flushNotes')
  expect(mainSrc).toMatch(/flushAll\s*=.*flushNotes\(\)/)
})

test('4. useNotes and useCard return stable references when raw storage strings are unchanged', async () => {
  storage.set('notes.v1', JSON.stringify({ note_1234: note(20, { text: 'a' }) }))
  storage.set('card.v', JSON.stringify({ format: 'course-shelf-card/1', title: 'Card', segments: [] }))
  storage.set('answers.v1', JSON.stringify({ v: { version: 1, answers: {} } }))
  const notes = await import('./notes')
  const firstNotes = notes.useNotes('v')
  expect(typeof hooks.lastSnapshot).toBe('string')
  expect(String(hooks.lastSnapshot).startsWith('[')).toBe(false)
  const secondNotes = notes.useNotes('v')
  expect(firstNotes).toBe(secondNotes)
  const firstCard = notes.useCard('v')
  const secondCard = notes.useCard('v')
  expect(firstCard).toBe(secondCard)
})

test('5. saveNote preserves local server-owned shot and shot_error over stale caller fields', async () => {
  storage.set('notes.v1', JSON.stringify({ note_1234: note(20, { text: 'old', shot: 'ok', shot_error: 'warn' }) }))
  const notes = await import('./notes')
  notes.saveNote(note(20, { text: 'edited', shot: 'none', shot_error: '' }))
  await notes.flushNotes()
  expect(read('notes.v1').note_1234).toMatchObject({ text: 'edited', shot: 'ok', shot_error: 'warn' })
})

test('6. usePendingCount does not double-count queued note shot; requestShot does not re-queue synced note', async () => {
  const notes = await import('./notes')
  notes.saveNote(note())
  notes.requestShot('note_1234')
  await notes.flushNotes()
  expect(notes.usePendingCount()).toBe(1)

  // 已同步筆記再要求截圖時，不應重新放進 notes.queue，只送 /shot。
  storage.set('notes.queue', JSON.stringify({}))
  storage.set('notes.shots', JSON.stringify([]))
  const fetcher = vi.fn(async (_url: string) => Response.json({ shot: 'ok', shot_error: '' }))
  vi.stubGlobal('fetch', fetcher)
  notes.requestShot('note_1234')
  expect(read('notes.queue')).toEqual({})
  expect(notes.usePendingCount()).toBe(1)
  await notes.flushNotes()
  expect(fetcher.mock.calls.map(c => c[0])).toEqual(['/api/notes/note_1234/shot'])
  expect(notes.usePendingCount()).toBe(0)
})

test('7. flushNotes stops the round on network error but continues past HTTP status errors', async () => {
  storage.set('notes.queue', JSON.stringify({
    note_1111: note(10, { id: 'note_1111' }),
    note_2222: note(10, { id: 'note_2222' }),
  }))
  const netFetcher = vi.fn().mockRejectedValue(new TypeError('offline'))
  vi.stubGlobal('fetch', netFetcher)
  const notes = await import('./notes')
  await notes.flushNotes()
  expect(netFetcher).toHaveBeenCalledTimes(1)

  const abortFetcher = vi.fn().mockRejectedValue(new DOMException('timeout', 'TimeoutError'))
  vi.stubGlobal('fetch', abortFetcher)
  await notes.flushNotes()
  expect(abortFetcher).toHaveBeenCalledTimes(1)

  const httpFetcher = vi.fn(async (url: string, init: RequestInit) => url.endsWith('note_1111')
    ? new Response('{}', { status: 500 })
    : Response.json({ applied: true, note: { ...JSON.parse(String(init.body)), shot: 'none', shot_error: '' } }))
  vi.stubGlobal('fetch', httpFetcher)
  await notes.flushNotes()
  expect(httpFetcher).toHaveBeenCalledTimes(2)
  expect(notes.usePendingCount()).toBe(1)
})

test('8. requestShot uses a 70s timeout while other writes keep 15s', async () => {
  const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ applied: true, note: note(), shot: 'ok', shot_error: '' })))
  const { api } = await import('./api')
  await api.putNote(note())
  await api.saveAnswer('v', 'p1', 'ans', 10)
  await api.requestShot('note_1234')
  expect(timeoutSpy.mock.calls.map(c => c[0])).toEqual([15000, 15000, 70000])
})

test('pending delete survives a live PUT response until a tombstone is acknowledged', async () => {
  const notes = await import('./notes')
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ applied: false, note: note(500) })))
  notes.removeNote(note())
  await notes.flushNotes()
  expect(notes.useNotes('v')).toEqual([])
  expect(notes.usePendingCount()).toBe(1)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ applied: true, note: note(10, { deleted: true }) })))
  await notes.flushNotes()
  expect(notes.usePendingCount()).toBe(0)
  expect(notes.useNotes('v')).toEqual([])
})

test.each([{ at: 9 }, { video: 'other' }])('moving a note resets its screenshot: %j', async change => {
  storage.set('notes.v1', JSON.stringify({ note_1234: note(20, { shot: 'ok', shot_error: 'old' }) }))
  const notes = await import('./notes')
  notes.saveNote(note(20, change))
  await notes.flushNotes()
  expect(read('notes.v1').note_1234).toMatchObject({ ...change, shot: 'none', shot_error: '' })
})

test.each([{ at: 9 }, { video: 'other' }, { deleted: true }])('late screenshot does not overwrite a changed note: %j', async change => {
  storage.set('notes.v1', JSON.stringify({ note_1234: note() }))
  let release!: (response: Response) => void
  const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve }))
    .mockRejectedValue(new TypeError('offline'))
  vi.stubGlobal('fetch', fetcher)
  const notes = await import('./notes')
  notes.requestShot('note_1234')
  notes.saveNote(note(10, change))
  release(Response.json({ shot: 'ok', shot_error: '' }))
  await notes.flushNotes()
  expect(read('notes.v1').note_1234).toMatchObject({ ...change, shot: 'none' })
  expect(read('notes.shots')).toEqual([])
})

test.each([404, 409])('shot HTTP %s drops only the screenshot request', async status => {
  storage.set('notes.v1', JSON.stringify({ note_1234: note() }))
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })))
  const notes = await import('./notes')
  notes.requestShot('note_1234')
  await notes.flushNotes()
  expect(notes.usePendingCount()).toBe(0)
  expect(notes.useNotes('v')).toHaveLength(1)
  expect(read('notes.shots')).toEqual([])
})

const cardPayload = (answer_at = 20) => ({
  card: { format: 'course-shelf-card/1', title: 'Card', segments: [{ id: 'p1', start: 0, end: 10, title: 'Part', questions: [] }] },
  version: 3, answers: { p1: { answer: 'server', answer_at, grade: 'feedback', grade_at: 200, stale: false } },
})
async function fetchCard(notes: typeof import('./notes'), payload = cardPayload()) {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(payload)))
  notes.useCard('v')
  hooks.effects.splice(0).forEach(effect => effect())
  await vi.waitFor(() => expect(notes.useCard('v')?.version).toBe(3))
}

test.each([true, false])('failed answer storage preserves card version, answer and grades (body failure: %s)', async failBody => {
  const notes = await import('./notes')
  notes.saveAnswer('v', 'p1', 'local')
  await notes.flushNotes()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (key === 'answers.v1' || failBody) throw new DOMException('quota', 'QuotaExceededError')
      storage.set(key, value)
    },
  })
  await fetchCard(notes)
  expect(notes.useCard('v')?.answers.p1).toMatchObject({ answer: 'local', grade: 'feedback' })
  expect(notes.useStorageFailed()).toBe(true)
  expect(notes.hasLocalCard('v')).toBe(true)
  expect(notes.hasLocalCard('missing')).toBe(false)
})

test.each([100, 101])('server answer timestamp %s clears obsolete local pending status', async timestamp => {
  const notes = await import('./notes')
  notes.saveAnswer('v', 'p1', 'local')
  await notes.flushNotes()
  await fetchCard(notes, cardPayload(timestamp))
  expect(notes.usePendingCount()).toBe(0)
  expect(notes.useCard('v')?.answers.p1.grade).toBe('feedback')
})

test('cache flag detects persisted cards before fetching', async () => {
  storage.set('card.v', JSON.stringify(cardPayload().card))
  const notes = await import('./notes')
  expect(notes.hasLocalCard('v')).toBe(true)
})

test('successful unrelated writes do not hide unsaved note fallbacks', async () => {
  const notes = await import('./notes')
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (key.startsWith('notes.')) throw new DOMException('quota', 'QuotaExceededError')
      storage.set(key, value)
    },
  })
  notes.saveNote(note())
  await notes.flushNotes()
  notes.saveAnswer('v', 'p1', 'stored')
  await notes.flushNotes()
  expect(notes.useStorageFailed()).toBe(true)
  expect(notes.useNotes('v')).toHaveLength(1)
})

test('acknowledged memory queue entry also removes an older persisted copy', async () => {
  storage.set('notes.queue', JSON.stringify({ note_1234: note(10) }))
  const notes = await import('./notes')
  let failQueue = true
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (key === 'notes.queue' && failQueue) throw new DOMException('quota', 'QuotaExceededError')
      storage.set(key, value)
    },
  })
  notes.saveNote(note(20, { text: 'latest' }))
  await notes.flushNotes()
  failQueue = false
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => Response.json({
    applied: true, note: { ...JSON.parse(String(init.body)), shot: 'none', shot_error: '' },
  })))
  await notes.flushNotes()
  expect(read('notes.queue')).toEqual({})
  expect(notes.usePendingCount()).toBe(0)
  expect(notes.useStorageFailed()).toBe(false)
})

test('new card body in memory takes priority over an older persisted body', async () => {
  storage.set('card.v', JSON.stringify({ ...cardPayload().card, title: 'Old' }))
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (key === 'card.v') throw new DOMException('quota', 'QuotaExceededError')
      storage.set(key, value)
    },
  })
  const notes = await import('./notes')
  await fetchCard(notes)
  expect(notes.useCard('v')?.card.title).toBe('Card')
  expect(notes.useStorageFailed()).toBe(true)
})
