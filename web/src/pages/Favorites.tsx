import { useState } from 'react'
import { type Home as HomeData, type VideoOut } from '../api'
import { type Saved } from '../offline'
import { href, onLink } from '../router'
import { ShelfCard } from './Home'
import { useT } from '../i18n'

// 收藏頁：清單跟著首頁資料一起抓，沒網路時顯示上次抓到的
export function Favorites({ data, fresh, error, saved }: { data: HomeData | null; fresh: boolean; error: string | null; saved: Record<string, Saved> }) {
  const messages = useT()
  const items = data?.favorites ?? []
  // 兩種排法，記住上次選的：最新收藏的在前，或照課程分組（組的順序看那門課最近一次收藏）
  const [mode, setMode] = useState<'recent' | 'course'>(() => localStorage.getItem('favs.mode') === 'course' ? 'course' : 'recent')
  const choose = (m: 'recent' | 'course') => { setMode(m); localStorage.setItem('favs.mode', m) }
  const groups = new Map<string, VideoOut[]>()
  for (const v of items) groups.set(v.course, [...(groups.get(v.course) ?? []), v])
  return (
    <div className="page favs">
      <div className="section-head">
        <h1>{messages.favorites}</h1>
        <p className="section-meta">{messages.videos(items.length)}</p>
      </div>
      {items.length > 1 && (
        <div className="seg" role="group" aria-label={messages.sort}>
          <button type="button" aria-pressed={mode === 'recent'} onClick={() => choose('recent')}>{messages.recentFavorites}</button>
          <button type="button" aria-pressed={mode === 'course'} onClick={() => choose('course')}>{messages.byCourse}</button>
        </div>
      )}
      {!fresh && error && <p className="notice" role="status">{messages.serverPrefix(error)}{data ? messages.previousList : messages.noFavoritesEither}{!data && <>{messages.seeFirst}<a href={href.saved()} onClick={onLink}>{messages.saved}</a>{messages.savedVideosSuffix}</>}</p>}
      {!data ? (!error && <p className="loading" role="status">{messages.connecting}</p>)
        : items.length === 0 ? (
          <div className="card empty-card">
            <p className="card-title">{messages.noFavorites}</p>
            <p>{messages.favoritesHelp}</p>
          </div>
        ) : mode === 'recent' ? (
          <ul className="half-grid">
            {items.map(v => <li key={v.id}><ShelfCard video={v} saved={!!saved[v.id]} /></li>)}
          </ul>
        ) : (
          [...groups.values()].map(list => (
            <section key={list[0].course} className="fav-group" aria-label={list[0].course_title}>
              <h2 className="fav-group-head">{list[0].course_title}<span className="section-meta">{messages.videos(list.length)}</span></h2>
              <ul className="half-grid">
                {list.map(v => <li key={v.id}><ShelfCard video={v} saved={!!saved[v.id]} /></li>)}
              </ul>
            </section>
          ))
        )}
    </div>
  )
}
