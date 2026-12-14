import { t } from './i18n'

export interface VideoOut {
  id: string
  kind: 'video' | 'audio'
  title: string
  course: string
  course_title: string
  chapter: string | null
  date: string | null
  has_sub: boolean
  has_small: boolean
  has_sound: boolean
  has_handout: boolean
  position: number
  length: number
  watched_at: number
  done: boolean
  stamps: string[]
  duration_hint: string | null
  // 舊版後台與存在手機裡的影片資料沒有這兩欄
  fav?: boolean
  shelved_at?: number
}

export interface VideoDetail extends VideoOut {
  has_card?: boolean
  prev: string | null
  next: string | null
  // 舊版後台或存在手機裡的影片資料沒有這兩欄
  prev_video?: VideoOut | null
  // 影片裡的段落（點時間跳轉）；已下載的舊資料沒有這欄
  parts?: { start: number; title: string }[]
  next_video?: VideoOut | null
}

export interface CourseOut {
  id: string
  title: string
  group: string
  // 舊版後台與存在手機裡的首頁資料沒有這三欄
  rank?: number
  unit?: string | Record<string, string>
  label?: { color: string; mark: string } | null
  total: number
  done: number
  last_watched_at: number
}

export interface Home {
  ok: boolean
  problem: string | null
  resume: VideoOut | null
  continuing: VideoOut[]
  // 首頁存在手機裡的上次清單可能沒有這兩欄
  fresh?: VideoOut[]
  favorites?: VideoOut[]
  courses: CourseOut[]
}

export interface CourseDetail {
  course: CourseOut
  chapters: { title: string; videos: VideoOut[] }[]
}

export interface Progress {
  position: number
  length: number
  watched_at: number
}

async function get<T>(path: string): Promise<T> {
  // 最多等 15 秒：卡住時要看到錯誤和重試的機會，不是永遠停在「載入中」
  const res = await fetch(path, { signal: AbortSignal.timeout(15000) }).catch(e => {
    throw new Error(e?.name === 'TimeoutError' ? t().timeout : t().unreachable)
  })
  if (!res.ok) throw new Error(res.status === 404 ? t().notFound : t().serverStatus(res.status))
  return res.json()
}

export interface Note {
  id: string; video: string; course: string
  scope: 'time' | 'part'; at: number; part_title: string; text: string
  shot: 'none' | 'ok' | 'failed'; shot_error: string
  created_at: number; updated_at: number; deleted: boolean
  video_title: string; course_title: string; orphan?: boolean
}
export interface Card {
  format: 'course-shelf-card/1'
  title: string
  segments: { id: string; start: number; end: number; title: string; questions: string[]; beats?: { at: number; text: string }[]; hint?: string }[]
  exercises?: { id: string; title: string; body: string; questions: string[] }[]
  notes_md?: string
}
export type CardAnswers = Record<string, { answer: string; answer_at: number; grade: string; grade_at: number; stale: boolean }>
export interface CardData { card: Card; version: number; answers: CardAnswers }

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function write<T>(path: string, method: string, body?: unknown, timeout = 15000): Promise<T> {
  const res = await fetch(path, {
    method, signal: AbortSignal.timeout(timeout),
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new HttpError(res.status, t().serverStatus(res.status))
  return res.json()
}

export const api = {
  notes: (filters: { video?: string; course?: string; limit?: number; include_deleted?: boolean | number; includeDeleted?: boolean } = {}) => {
    const query = new URLSearchParams()
    const { includeDeleted, include_deleted, ...rest } = filters
    for (const [key, value] of Object.entries(rest)) if (value !== undefined) query.set(key, String(value))
    if (include_deleted ?? includeDeleted) query.set('include_deleted', '1')
    return get<{ notes: Note[] }>(`/api/notes?${query}`)
  },
  putNote: (note: Note) => {
    const { shot, shot_error, orphan, ...body } = note
    return write<{ applied: boolean; note: Note }>(`/api/notes/${encodeURIComponent(note.id)}`, 'PUT', body)
  },
  requestShot: (id: string) => write<Pick<Note, 'shot' | 'shot_error'>>(`/api/notes/${encodeURIComponent(id)}/shot`, 'POST', undefined, 70000),
  card: (video: string) => get<CardData>(`/api/cards/${encodeURIComponent(video)}`),
  saveAnswer: (video: string, prompt: string, answer: string, answer_at: number) =>
    write<{ applied: boolean }>(`/api/cards/${encodeURIComponent(video)}/answers/${encodeURIComponent(prompt)}`, 'PUT', { answer, answer_at }),
  home: () => get<Home>('/api/home'),
  course: (cid: string) => get<CourseDetail>(`/api/courses/${encodeURIComponent(cid)}`),
  video: (vid: string) => get<VideoDetail>(`/api/videos/${encodeURIComponent(vid)}`),
  saveProgress: async (vid: string, p: Progress): Promise<boolean> => {
    const res = await fetch(`/api/progress/${encodeURIComponent(vid)}`, {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(p),
    })
    if (!res.ok) throw new Error(t().progressFailed(res.status))
    return (await res.json()).applied
  },
  favorite: async (vid: string, on: boolean): Promise<void> => {
    const res = await fetch(`/api/favorites/${encodeURIComponent(vid)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ on }),
      keepalive: true,
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) throw new HttpError(res.status, t().favoriteFailed(res.status))
  },
}

export const media = {
  video: (vid: string) => `/api/media/${encodeURIComponent(vid)}/video`,
  small: (vid: string) => `/api/media/${encodeURIComponent(vid)}/small`,
  sound: (vid: string) => `/api/media/${encodeURIComponent(vid)}/sound`,
  sub: (vid: string) => `/api/media/${encodeURIComponent(vid)}/sub.vtt`,
  poster: (vid: string) => `/api/media/${encodeURIComponent(vid)}/poster.jpg`,
  handout: (vid: string) => `/api/media/${encodeURIComponent(vid)}/handout.pdf`,
}
