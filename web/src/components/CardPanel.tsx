import { useEffect, useRef, useState } from 'react'
import type { Card, CardAnswers, VideoDetail } from '../api'
import { clock } from '../format'
import { useT } from '../i18n'
import { cardFailed, saveAnswer, useCard, usePendingCount, useStorageFailed } from '../notes'

export function currentSegment(segments: Card['segments'], time: number, editing: string | null = null) {
  // # ponytail: 編輯期間固定一段，失焦才跟隨播放；需要多人草稿時再加入獨立編輯工作階段。
  return segments.find(segment => segment.id === editing)
    ?? segments.filter(segment => segment.start <= time + 0.5).at(-1) ?? segments[0]
}

export function CardPanel({ video }: { video: VideoDetail }) {
  const messages = useT()
  const data = useCard(video.id)
  const pending = usePendingCount()
  const storageFailed = useStorageFailed()
  const [editing, setEditing] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [time, setTime] = useState(() => document.querySelector<HTMLVideoElement>('.watch-stage video')?.currentTime ?? 0)
  const [viewId, setViewId] = useState<string | null>(null)
  useEffect(() => {
    const tick = (event: Event) => {
      const player = event.target as HTMLVideoElement
      if (player.closest?.('.watch-stage')) setTime(player.currentTime)
    }
    document.addEventListener('timeupdate', tick, true)
    return () => document.removeEventListener('timeupdate', tick, true)
  }, [])
  const playing = data && currentSegment(data.card.segments, time)
  // 碰過學習卡就固定在那一段，免得讀題讀到一半被換掉；播到下一段只出一行提示，按了才換
  const segment = data && currentSegment(data.card.segments, time, editing ?? viewId)
  const pin = () => { if (!viewId && segment) setViewId(segment.id) }
  const jump = (at: number) => {
    const player = document.querySelector<HTMLVideoElement>('.watch-stage video')
    if (!player) return
    player.currentTime = at
    void player.play().catch(() => undefined)
    const stage = document.querySelector('.watch-stage')
    if (stage && stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return <aside className="card learning-card" data-bg-ignore aria-labelledby="h-card" onPointerDown={pin} onFocus={pin}>
    <header><h2 id="h-card">{messages.learningCard}</h2>
      {pending > 0 && <span className="num" role="status">{messages.notesPending(pending)}</span>}
    </header>
    {storageFailed && <p className="notes-warning" role="alert">{messages.notesStorageFailed}</p>}
    {!data ? <p className="notes-empty" role="status">{cardFailed(video.id) ? messages.cardUnavailable : messages.cardEmpty}</p> : <>
      <button type="button" className="card-toggle" aria-expanded={all} onClick={() => setAll(!all)}>{all ? messages.cardCurrentOnly : messages.cardShowAll}</button>
      {!all && playing && segment && playing.id !== segment.id && <button type="button" className="card-next" onClick={() => setViewId(playing.id)}>
        {messages.cardNextSegment(playing.title)} →</button>}
      {(all ? data.card.segments : segment ? [segment] : []).map(item => <section className="card-prompt" key={item.id}>
        <h3>{item.title} <span className="num card-range">{clock(item.start)}–{clock(item.end)}</span></h3>
        <ol>{item.questions.map((question, index) => <li key={index}>{question}</li>)}</ol>
        <AnswerBox onEditing={setEditing} video={video.id} prompt={item.id} answer={data.answers[item.id]} />
        {item.hint && <p className="card-hint">{item.hint}</p>}
        {item.beats?.map((beat, index) => <button type="button" className="card-beat" key={index} onClick={() => jump(beat.at)}>
          <span className="num">{clock(beat.at)}</span><span>{beat.text}</span>
        </button>)}
      </section>)}
      {all && data.card.exercises?.map(item => <section className="card-prompt" key={item.id}>
        <h3>{item.title}</h3><Paragraphs text={item.body} />
        <ol>{item.questions.map((question, index) => <li key={index}>{question}</li>)}</ol>
        <AnswerBox onEditing={setEditing} video={video.id} prompt={item.id} answer={data.answers[item.id]} />
      </section>)}
      {Object.values(data.answers).some(answer => answer.stale) && <section className="card-stale">
        <h3>{messages.cardStale}</h3>
        {Object.entries(data.answers).filter(([, answer]) => answer.stale).map(([id, answer]) => <section className="card-prompt" key={id}>
          <p>{messages.cardAnswer}</p><Paragraphs text={answer.answer} />
          <Grade answer={answer} />
        </section>)}
      </section>}
      {all && data.card.notes_md && <Paragraphs text={data.card.notes_md} />}
    </>}
  </aside>
}

function Paragraphs({ text }: { text: string }) {
  return <div className="card-prose">{text.split(/\r?\n\s*\r?\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>
}

function Grade({ answer }: { answer?: CardAnswers[string] }) {
  const messages = useT()
  return answer?.grade ? <div className="card-grade"><h4>{messages.cardGrade}</h4><Paragraphs text={answer.grade} />
    {answer.grade_at < answer.answer_at && <small className="card-hint">{messages.cardGradeOlder}</small>}
  </div> : null
}

function AnswerBox({ video, prompt, answer, onEditing }: { video: string; prompt: string; answer?: CardAnswers[string]; onEditing: (prompt: string | null) => void }) {
  const messages = useT()
  const [draft, setDraft] = useState<string | null>(null)
  const pending = useRef<string | null>(null)
  const latest = useRef(answer)
  latest.current = answer
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const flush = () => {
    clearTimeout(timer.current)
    const text = pending.current
    pending.current = null
    if (text !== null && !latest.current?.stale && text !== (latest.current?.answer ?? '')) saveAnswer(video, prompt, text)
  }
  // # ponytail: 沿用單欄 800 ms 防抖；多人即時編輯需求出現時再升級草稿合併。
  useEffect(() => () => flush(), [video, prompt])
  return <div className="card-answer"><label>{messages.cardAnswer}
    <textarea value={draft ?? answer?.answer ?? ''} onFocus={() => onEditing(prompt)} onChange={event => {
      onEditing(prompt)
      setDraft(event.target.value)
      pending.current = event.target.value
      clearTimeout(timer.current)
      timer.current = setTimeout(() => { flush(); setDraft(null) }, 800)
    }} onBlur={() => { flush(); setDraft(null); onEditing(null) }} />
  </label><Grade answer={answer} /></div>
}
