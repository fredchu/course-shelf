import { useEffect, useSyncExternalStore } from 'react'
import { api, type CardData, type CardAnswers, type Note, type VideoOut } from './api'

type LocalCard = Partial<Pick<CardData, 'card' | 'version'>> & {
  answers: Record<string, CardAnswers[string] & { pending?: boolean }>
}
const listeners = new Set<() => void>()
function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback } catch { return fallback }
}
const notes = (): Record<string, Note> => Object.assign(Object.create(null), read('notes.v1', {}))
const queue = (): Record<string, Note> => Object.assign(Object.create(null), read('notes.queue', {}))
const shots = () => read<string[]>('notes.shots', [])
const cards = (): Record<string, LocalCard> => Object.assign(Object.create(null), read('answers.v1', {}))
function store(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value))
  listeners.forEach(listener => listener())
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => { listeners.delete(listener); window.removeEventListener('storage', listener) }
}
function snapshot() {
  // # ponytail: 四個小型 JSON 副本足夠；資料量大時再改 IndexedDB。
  return JSON.stringify(['notes.v1', 'notes.queue', 'notes.shots', 'answers.v1'].map(key => {
    try { return localStorage.getItem(key) } catch { return null }
  }))
}
function useLocal() { useSyncExternalStore(subscribe, snapshot) }
function mergeNotes(incoming: Note[]) {
  const local = notes()
  for (const note of incoming) {
    if (!local[note.id] || note.updated_at > local[note.id].updated_at) local[note.id] = note
    // 截圖由伺服器更新，不改使用者編輯時間。
    else if (note.updated_at === local[note.id].updated_at) {
      local[note.id] = { ...local[note.id], shot: note.shot, shot_error: note.shot_error, orphan: note.orphan }
    }
  }
  store('notes.v1', local)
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
  const next = { ...note, updated_at: Math.max(Date.now(), note.updated_at, (local[note.id]?.updated_at ?? -1) + 1) }
  // 先留待送副本；主副本寫入失敗時仍可在下次補送復原。
  store('notes.queue', { ...queue(), [next.id]: next })
  store('notes.v1', { ...local, [next.id]: next })
  void flushNotes()
}
export function removeNote(note: Note): void { saveNote({ ...note, deleted: true }) }
export function requestShot(id: string): void {
  const note = notes()[id]
  if (!note || note.deleted) return
  // 即使重新開頁，也要確認 PUT 成功才可送截圖。
  if (!queue()[id]) store('notes.queue', { ...queue(), [id]: note })
  store('notes.shots', [...new Set([...shots(), id])])
  void flushNotes()
}
export function useNotes(video: string): Note[] {
  useLocal()
  useEffect(() => {
    return void api.notes(video ? { video, limit: 1000 } : { limit: 1000 })
      .then(data => mergeNotes(data.notes)).catch(() => {})
  }, [video])
  return Object.values(notes()).filter(note => !note.deleted && (!video || note.video === video))
    .sort((a, b) => b.created_at - a.created_at)
}
export function usePendingCount(): number {
  useLocal()
  return Object.keys(queue()).length + shots().length + Object.values(cards())
    .reduce((count, card) => count + Object.values(card.answers).filter(answer => answer.pending).length, 0)
}
export function saveAnswer(video: string, prompt: string, text: string): void {
  if (!video || !/^[A-Za-z0-9_-]{1,32}$/.test(prompt)) throw new RangeError('prompt')
  const local = cards()
  const card = local[video] ?? { answers: {} }
  const old = Object.hasOwn(card.answers, prompt) ? card.answers[prompt] : undefined
  card.answers = { ...card.answers, [prompt]: {
    answer: text, answer_at: Math.max(Date.now(), (old?.answer_at ?? -1) + 1),
    grade: old?.grade ?? '', grade_at: old?.grade_at ?? 0, stale: old?.stale ?? false, pending: true,
  } }
  store('answers.v1', { ...local, [video]: card })
  void flushNotes()
}
function mergeCard(video: string, data: CardData) {
  const local = cards()
  const old = local[video]
  const answers: LocalCard['answers'] = Object.assign(Object.create(null), data.answers)
  for (const [id, answer] of Object.entries(old?.answers ?? {})) {
    const server = answers[id]
    answers[id] = {
      ...(!server || answer.answer_at >= server.answer_at ? answer : server),
      ...(answer.grade_at > (server?.grade_at ?? -1) ? { grade: answer.grade, grade_at: answer.grade_at } : { grade: server.grade, grade_at: server.grade_at }),
      pending: answer.pending,
    }
  }
  const ids = new Set([...data.card.segments, ...(data.card.exercises ?? [])].map(item => item.id))
  for (const [id, answer] of Object.entries(answers)) answer.stale = !ids.has(id)
  store('answers.v1', { ...local, [video]: { ...data, answers } })
}
export function useCard(video: string): CardData | null {
  useLocal()
  useEffect(() => {
    return void api.card(video).then(data => mergeCard(video, data)).catch(() => {})
  }, [video])
  const card = cards()[video]
  return card?.card && card.version !== undefined ? { card: card.card, version: card.version, answers: card.answers } : null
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
          const current = queue()
          if (current[note.id]?.updated_at === note.updated_at) { delete current[note.id]; store('notes.queue', current) }
        } catch { /* 連線失敗或伺服器拒絕都留到下次 */ }
        continue
      }
      const shot = shots().find(id => !queue()[id] && !attempted.has(`s:${id}`))
      if (shot) {
        attempted.add(`s:${shot}`)
        try {
          if (!notes()[shot]?.deleted) {
            const result = await api.requestShot(shot)
            const local = notes()
            if (local[shot]) store('notes.v1', { ...local, [shot]: { ...local[shot], ...result } })
          }
          store('notes.shots', shots().filter(id => id !== shot))
        } catch { /* 保留截圖請求 */ }
        continue
      }
      const answer = Object.entries(cards()).flatMap(([video, card]) => Object.entries(card.answers)
        .filter(([prompt, answer]) => answer.pending && !attempted.has(JSON.stringify([video, prompt, answer.answer_at])))
        .map(([prompt, answer]) => ({ video, prompt, ...answer })))[0]
      if (!answer) break
      attempted.add(JSON.stringify([answer.video, answer.prompt, answer.answer_at]))
      try {
        await api.saveAnswer(answer.video, answer.prompt, answer.answer, answer.answer_at)
        const local = cards()
        const current = local[answer.video]?.answers[answer.prompt]
        if (current?.answer_at === answer.answer_at) { delete current.pending; store('answers.v1', local) }
      } catch { /* 保留答案與待送狀態 */ }
    }
  })().finally(() => { flushing = null })
  return flushing
}
