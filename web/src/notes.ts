import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { api, HttpError, type Card, type CardAnswers, type CardData, type Note, type VideoOut } from './api'

type LocalAnswer = CardAnswers[string] & { pending?: boolean }
type LocalCardEntry = { version?: number; answers: Record<string, LocalAnswer> }

const SEP = '\x1f'
const listeners = new Set<() => void>()
const parseCache = new Map<string, { raw: string | null; value: unknown }>()
// localStorage 寫入失敗時的記憶體後備，確保這輪不丟資料且仍可送出。
const memNotes: Record<string, Note> = Object.create(null)
const memQueue: Record<string, Note> = Object.create(null)
const memShots = new Set<string>()
const droppedShots = new Set<string>()
const memAnswers: Record<string, LocalCardEntry> = Object.create(null)
const memCardBodies: Record<string, Card> = Object.create(null)
let lastWriteSucceeded = true
let memRev = 0

function readRaw(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function readCached<T>(key: string, fallback: T, nullProto = false): T {
  const raw = readRaw(key)
  const hit = parseCache.get(key)
  if (hit && hit.raw === raw) return hit.value as T
  let parsed: unknown
  try { parsed = JSON.parse(raw || 'null') ?? fallback } catch { parsed = fallback }
  const value = nullProto && parsed && typeof parsed === 'object'
    ? Object.assign(Object.create(null), parsed)
    : parsed
  parseCache.set(key, { raw, value })
  return value as T
}
function cloneRecord<T>(src: Record<string, T>): Record<string, T> {
  return Object.assign(Object.create(null), src)
}
function clearRecord(obj: Record<string, unknown>) {
  for (const key of Object.keys(obj)) delete obj[key]
}
function hasKeys(obj: Record<string, unknown>): boolean {
  for (const _ in obj) return true
  return false
}
function notify() { listeners.forEach(listener => listener()) }
function store(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    lastWriteSucceeded = true
    queueMicrotask(notify)
    return true
  } catch {
    lastWriteSucceeded = false
    memRev += 1
    notify()
    return false
  }
}

function mergeNoteRecord(target: Record<string, Note>, note: Note) {
  const cur = target[note.id]
  if (!cur) { target[note.id] = note; return }
  // 伺服器採刪除優先：任一端已刪除就不再復活。
  if (note.deleted && (!cur.deleted || note.updated_at >= cur.updated_at)) target[note.id] = note
  else if (cur.deleted) return
  else if (note.updated_at > cur.updated_at) target[note.id] = note
  // 截圖由伺服器更新，不改使用者編輯時間。
  else if (note.updated_at === cur.updated_at) {
    target[note.id] = { ...cur, shot: note.shot, shot_error: note.shot_error, orphan: note.orphan }
  }
}
function notes(): Record<string, Note> {
  const base = readCached<Record<string, Note>>('notes.v1', {}, true)
  if (!hasKeys(memNotes) && !hasKeys(memQueue)) return base
  const merged = cloneRecord(base)
  for (const note of Object.values(memNotes)) mergeNoteRecord(merged, note)
  for (const note of Object.values(memQueue)) mergeNoteRecord(merged, note)
  return merged
}
function queue(): Record<string, Note> {
  const base = readCached<Record<string, Note>>('notes.queue', {}, true)
  if (!hasKeys(memQueue)) return base
  const merged = cloneRecord(base)
  for (const note of Object.values(memQueue)) {
    if (!merged[note.id] || note.updated_at >= merged[note.id].updated_at) merged[note.id] = note
  }
  return merged
}
function shots(): string[] {
  const base = readCached<string[]>('notes.shots', [])
  return [...new Set([...base, ...memShots])].filter(id => !droppedShots.has(id))
}
function cards(): Record<string, LocalCardEntry> {
  const base = readCached<Record<string, LocalCardEntry>>('answers.v1', {}, true)
  if (!hasKeys(memAnswers)) return base
  const merged = cloneRecord(base)
  Object.assign(merged, memAnswers)
  return merged
}
function cardBody(video: string): Card | undefined {
  return memCardBodies[video] ?? readCached<Card | null>(`card.${video}`, null) ?? undefined
}

export function hasLocalCard(video: string): boolean {
  return !!cardBody(video)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => { listeners.delete(listener); window.removeEventListener('storage', listener) }
}
function snapshot() {
  // # ponytail: 四個小型 JSON 副本足夠；資料量大時再改 IndexedDB。
  return `${readRaw('notes.v1') ?? ''}${SEP}${readRaw('notes.queue') ?? ''}${SEP}${readRaw('notes.shots') ?? ''}${SEP}${readRaw('answers.v1') ?? ''}${SEP}${memRev}`
}
function useLocal() { useSyncExternalStore(subscribe, snapshot) }
export function useStorageFailed(): boolean {
  return useSyncExternalStore(subscribe, () => !lastWriteSucceeded || hasKeys(memNotes) || hasKeys(memQueue)
    || memShots.size > 0 || hasKeys(memAnswers) || hasKeys(memCardBodies))
}

function mergeNotes(incoming: Note[]) {
  const local = cloneRecord(notes())
  for (const note of incoming) mergeNoteRecord(local, note)
  if (store('notes.v1', local)) {
    clearRecord(memNotes)
  } else {
    for (const note of incoming) memNotes[note.id] = local[note.id]
  }
}
export function newId(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}
export function addBookmark(video: VideoOut, currentTime: number, parts: { start: number; title: string }[] = []): Note {
  if (!Number.isFinite(currentTime)) throw new RangeError('currentTime')
  const at = Math.max(0, Math.round((currentTime - 3) * 10) / 10)
  const part = parts.filter(part => part.start <= at).sort((a, b) => b.start - a.start)[0]
  const note: Note = {
    id: newId(), video: video.id, course: video.course, scope: 'time', at,
    part_title: part?.title ?? '', text: '', shot: 'none', shot_error: '',
    created_at: Date.now(), updated_at: Date.now(), deleted: false,
    video_title: video.title, course_title: video.course_title,
  }
  saveNote(note)
  return notes()[note.id]
}
export function saveNote(note: Note): void {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(note.id) || !Number.isFinite(note.at) || note.at < 0) throw new RangeError('note')
  const local = notes()
  const existing = local[note.id]
  const next: Note = {
    ...note,
    // 截圖狀態由伺服器維護，不讓舊的呼叫端物件蓋掉。
    ...(existing ? existing.at !== note.at || existing.video !== note.video
      ? { shot: 'none', shot_error: '' }
      : { shot: existing.shot, shot_error: existing.shot_error } : {}),
    updated_at: Math.max(Date.now(), note.updated_at, (existing?.updated_at ?? -1) + 1),
  }
  const nextQueue = cloneRecord(queue())
  nextQueue[next.id] = next
  // 先留待送副本；主副本寫入失敗時仍可在下次補送復原。
  if (store('notes.queue', nextQueue)) clearRecord(memQueue)
  else memQueue[next.id] = next
  const nextLocal = cloneRecord(local)
  nextLocal[next.id] = next
  if (store('notes.v1', nextLocal)) clearRecord(memNotes)
  else memNotes[next.id] = next
  void flushNotes()
}
export function removeNote(note: Note): void { saveNote({ ...note, deleted: true }) }
export function requestShot(id: string): void {
  const note = notes()[id]
  if (!note || note.deleted) return
  droppedShots.delete(id)
  const nextShots = [...new Set([...shots(), id])]
  if (store('notes.shots', nextShots)) memShots.clear()
  else memShots.add(id)
  void flushNotes()
}
export function useNotes(video: string): Note[] {
  useLocal()
  useEffect(() => {
    return void api.notes(video ? { video, limit: 1000, includeDeleted: true } : { limit: 1000, includeDeleted: true })
      .then(data => mergeNotes(data.notes)).catch(() => {})
  }, [video])
  const notesRaw = readRaw('notes.v1')
  return useMemo(
    () => Object.values(notes()).filter(note => !note.deleted && (!video || note.video === video))
      .sort((a, b) => b.created_at - a.created_at),
    [notesRaw, video, memRev],
  )
}
export function usePendingCount(): number {
  useLocal()
  const q = queue()
  return Object.keys(q).length
    + shots().filter(id => !q[id]).length
    + Object.values(cards()).reduce((count, card) => count + Object.values(card.answers).filter(answer => answer.pending).length, 0)
}
export function saveAnswer(video: string, prompt: string, text: string): void {
  if (!video || !/^[A-Za-z0-9_-]{1,32}$/.test(prompt)) throw new RangeError('prompt')
  const local = cloneRecord(cards())
  const prevCard = local[video]
  const old = prevCard && Object.hasOwn(prevCard.answers, prompt) ? prevCard.answers[prompt] : undefined
  const entry: LocalAnswer = {
    answer: text, answer_at: Math.max(Date.now(), (old?.answer_at ?? -1) + 1),
    grade: old?.grade ?? '', grade_at: old?.grade_at ?? 0, stale: old?.stale ?? false, pending: true,
  }
  const nextAnswers: Record<string, LocalAnswer> = Object.assign(Object.create(null), prevCard?.answers)
  nextAnswers[prompt] = entry
  local[video] = { ...(prevCard?.version !== undefined ? { version: prevCard.version } : {}), answers: nextAnswers }
  if (store('answers.v1', local)) {
    clearRecord(memAnswers)
  } else {
    memAnswers[video] = local[video]
  }
  void flushNotes()
}
function mergeCard(video: string, data: CardData) {
  const local = cloneRecord(cards())
  const old = local[video]
  const answers: Record<string, LocalAnswer> = Object.assign(Object.create(null), data.answers)
  for (const [id, answer] of Object.entries(old?.answers ?? {})) {
    const server = answers[id]
    answers[id] = {
      ...(!server || answer.answer_at >= server.answer_at ? answer : server),
      ...(answer.grade_at > (server?.grade_at ?? -1)
        ? { grade: answer.grade, grade_at: answer.grade_at }
        : { grade: server.grade, grade_at: server.grade_at }),
      pending: !server || answer.answer_at > server.answer_at ? answer.pending : undefined,
    }
  }
  const ids = new Set([...data.card.segments, ...(data.card.exercises ?? [])].map(item => item.id))
  for (const [id, answer] of Object.entries(answers)) answers[id] = { ...answer, stale: !ids.has(id) }
  // # ponytail: 卡片本體獨立快取；容量不足先留記憶體，需跨重啟保存時再改 IndexedDB。
  if (store(`card.${video}`, data.card)) delete memCardBodies[video]
  else memCardBodies[video] = data.card
  local[video] = { version: data.version, answers }
  if (store('answers.v1', local)) clearRecord(memAnswers)
  else memAnswers[video] = local[video]
  memRev += 1
  notify()
}
const cardFailures = new Set<string>()
export function cardFailed(video: string): boolean { return cardFailures.has(video) }
export function useCard(video: string): CardData | null {
  useSyncExternalStore(subscribe, () => `${readRaw('answers.v1') ?? ''}${SEP}${readRaw(`card.${video}`) ?? ''}${SEP}${memRev}`)
  useEffect(() => {
    return void api.card(video).then(data => { cardFailures.delete(video); mergeCard(video, data) })
      .catch(() => { cardFailures.add(video); memRev += 1; notify() })
  }, [video])
  const answersRaw = readRaw('answers.v1')
  const cardRaw = readRaw(`card.${video}`)
  return useMemo(() => {
    const entry = cards()[video]
    const body = cardBody(video)
    return body && entry?.version !== undefined ? { card: body, version: entry.version, answers: entry.answers } : null
  }, [answersRaw, cardRaw, video, memRev])
}
function isNetworkError(error: unknown): boolean {
  if (error instanceof HttpError) return false
  if (error instanceof TypeError) return true
  const name = (error as { name?: string } | null)?.name
  return name === 'AbortError' || name === 'TimeoutError'
}
function dropShot(id: string) {
  memShots.delete(id)
  droppedShots.add(id)
  if (store('notes.shots', shots())) {
    memShots.clear()
    droppedShots.clear()
  }
  memRev += 1
}
let flushing: Promise<void> | null = null
export function flushNotes(): Promise<void> {
  if (flushing) return flushing
  flushing = (async () => {
    const attempted = new Set<string>()
    while (true) {
      const note = Object.values(queue()).find(note => !attempted.has(`n:${note.id}:${note.updated_at}`))
      if (note) {
        attempted.add(`n:${note.id}:${note.updated_at}`)
        try {
          const result = await api.putNote(note)
          mergeNotes([result.note])
          if (note.deleted && !result.note.deleted) continue
          if (memQueue[note.id] && memQueue[note.id].updated_at <= note.updated_at) {
            delete memQueue[note.id]
            memRev += 1
          }
          const current = cloneRecord(queue())
          if (current[note.id] && current[note.id].updated_at <= note.updated_at) {
            delete current[note.id]
            if (store('notes.queue', current)) clearRecord(memQueue)
          } else {
            notify()
          }
        } catch (error) {
          if (isNetworkError(error)) break
        }
        continue
      }
      const shot = shots().find(id => !queue()[id] && !attempted.has(`s:${id}`))
      if (shot) {
        attempted.add(`s:${shot}`)
        try {
          const requested = notes()[shot]
          if (requested && !requested.deleted) {
            const result = await api.requestShot(shot)
            const local = cloneRecord(notes())
            if (local[shot] && !local[shot].deleted && local[shot].at === requested.at && local[shot].video === requested.video) {
              const updated = { ...local[shot], ...result }
              local[shot] = updated
              if (store('notes.v1', local)) clearRecord(memNotes)
              else memNotes[shot] = updated
            }
          }
          dropShot(shot)
        } catch (error) {
          if (error instanceof HttpError && (error.status === 404 || error.status === 409)) dropShot(shot)
          else if (isNetworkError(error)) break
        }
        continue
      }
      const answer = Object.entries(cards()).flatMap(([video, card]) => Object.entries(card.answers)
        .filter(([prompt, answer]) => answer.pending && !attempted.has(JSON.stringify([video, prompt, answer.answer_at])))
        .map(([prompt, answer]) => ({ video, prompt, ...answer })))[0]
      if (!answer) break
      attempted.add(JSON.stringify([answer.video, answer.prompt, answer.answer_at]))
      try {
        await api.saveAnswer(answer.video, answer.prompt, answer.answer, answer.answer_at)
        const memEntry = memAnswers[answer.video]?.answers[answer.prompt]
        if (memEntry?.answer_at === answer.answer_at) {
          const { pending: _p, ...rest } = memEntry
          memAnswers[answer.video].answers[answer.prompt] = rest
          memRev += 1
        }
        const local = cloneRecord(cards())
        const card = local[answer.video]
        const current = card?.answers[answer.prompt]
        if (current?.answer_at === answer.answer_at) {
          const nextAnswers: Record<string, LocalAnswer> = Object.assign(Object.create(null), card.answers)
          const { pending: _p, ...rest } = current
          nextAnswers[answer.prompt] = rest
          local[answer.video] = { ...card, answers: nextAnswers }
          if (store('answers.v1', local)) clearRecord(memAnswers)
          else memAnswers[answer.video] = local[answer.video]
        } else {
          notify()
        }
      } catch (error) {
        if (isNetworkError(error)) break
      }
    }
  })().finally(() => { flushing = null; notify() })
  return flushing
}
