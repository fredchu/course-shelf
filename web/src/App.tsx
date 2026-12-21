import { CirclePlay, Download, Library, NotebookPen, Star } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { api, type CourseOut, type Home as HomeData } from './api'
import { labelFor, rememberLabels } from './labels'
import { Course } from './pages/Course'
import { Home } from './pages/Home'
import { Saved } from './pages/Saved'
import { Favorites } from './pages/Favorites'
import { Notes } from './pages/Notes'
import { href, onLink, useRoute } from './router'
import { useSaved } from './offline'
import { reloadOnce } from './reloadOnce'
import { UpdateBanner } from './UpdateBanner'
import { LoadFailed } from './LoadFailed'
import { useT, t } from './i18n'
import { LanguagePicker } from './components/LanguagePicker'
import { ThemePicker } from './components/ThemePicker'

// 播放頁連同播放器整包延後載入，首頁不必先下載播放器
// 載入失敗（換版後舊分頁）就重整一次拿新版；React 會把這種失敗當畫面錯誤，不會走到 main.tsx 的監聽
const Watch = lazy(() => import('./pages/Watch').then(m => ({ default: m.Watch }), error => { reloadOnce(); throw error }))

function lastHome(): HomeData | null {
  try { return JSON.parse(localStorage.getItem('home.last') || 'null') } catch { return null }
}

export function App() {
  const messages = useT()
  const route = useRoute()
  // 離線優先（仿並讀 Tandem）：先拿手機裡上次的首頁資料馬上顯示，網路回來再換成新的
  const [home, setHome] = useState<HomeData | null>(lastHome)
  const [fresh, setFresh] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saved = useSaved()
  // 手動重新整理與「從背景切回來」都靠這個數字加一來重抓（主畫面的網頁 app 沒有重新整理按鈕）
  const [tick, setTick] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadedAt, setLoadedAt] = useState<number | null>(null)
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') setTick(t => t + 1) }
    document.addEventListener('visibilitychange', back)
    // iOS App 關掉播放畫面後呼叫這個重抓進度，不用重新載入整頁（整頁重載會閃一下）
    window.__shelfRefresh = () => setTick(t => t + 1)
    return () => { document.removeEventListener('visibilitychange', back); delete window.__shelfRefresh }
  }, [])

  // 每次回到首頁或課程頁就重抓，進度與日期章才會是最新的；播放頁只在還沒有資料時抓一次（左欄要用）
  const needHome = route.page !== 'watch' || home === null
  useEffect(() => {
    if (!needHome) return
    let live = true
    setLoading(true)
    api.home().then(h => {
      if (!live) return
      setHome(h); setFresh(true); setError(null); setLoadedAt(Date.now())
      try { localStorage.setItem('home.last', JSON.stringify(h)) } catch { /* 空間不夠就算了 */ }
    }).catch(e => { if (live) { setFresh(false); setError(navigator.onLine ? String(e.message || e) : t().noNetwork) } })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [route, needHome, tick])

  const savedList = Object.values(saved)
  const savedBytes = savedList.reduce((n, s) => n + s.bytes, 0)
  const courses = home?.courses ?? []
  rememberLabels(courses)
  const favCount = home?.favorites?.length ?? 0

  return (
    <div className={`shell is-${route.page}`}>
      <nav className="rail" aria-label={messages.mainMenu}>
        <a className="mark" href={href.home()} onClick={onLink} aria-label="課架"><img src="/logo-96.png" alt="" width="48" height="48" /><span className="mark-text">課架</span></a>
        <ul className="rail-nav">
          <li><a href={href.home()} onClick={onLink} aria-current={route.page === 'home' ? 'page' : undefined}><RailLabel icon={<CirclePlay />}>{messages.navResume}</RailLabel></a></li>
          <li>
            <a href={href.favs()} onClick={onLink} aria-current={route.page === 'favs' ? 'page' : undefined}>
              <RailLabel icon={<Star />}>{messages.favorites}</RailLabel>{favCount > 0 && <span className="rail-meta"><span className="sr-only">{messages.separator}</span>{messages.videos(favCount)}</span>}
            </a>
          </li>
          <li>
            <a href={href.notes()} onClick={onLink} aria-current={route.page === 'notes' ? 'page' : undefined}>
              <RailLabel icon={<NotebookPen />}>{messages.notes}</RailLabel>
            </a>
          </li>
          <li><a href={`${href.home()}#courses`} onClick={e => { onLink(e); requestAnimationFrame(() => document.getElementById('courses')?.scrollIntoView()) }}><RailLabel icon={<Library />}>{messages.allCourses}</RailLabel></a></li>
          <li>
            <a href={href.saved()} onClick={onLink} aria-current={route.page === 'saved' ? 'page' : undefined}>
              <RailLabel icon={<Download />}>{messages.saved}</RailLabel><span className="rail-meta"><span className="sr-only">{messages.separator}</span>{savedList.length ? `${messages.videos(savedList.length)}・${formatBytes(savedBytes)}` : messages.empty}</span>
            </a>
          </li>
        </ul>
        {courses.length > 0 && (
          <div className="rail-courses">
            <h2>{messages.course}</h2>
            <ul>
              {courses.map(c => <RailCourse key={c.id} course={c} current={route.page === 'course' && route.cid === c.id} />)}
            </ul>
          </div>
        )}
        <div className="prefs language-rail"><LanguagePicker /><ThemePicker /></div>
      </nav>
      <main className="main">
        {route.page === 'home' && <Home data={home} fresh={fresh} error={error} saved={saved}
          loading={loading} loadedAt={loadedAt} onRefresh={() => setTick(t => t + 1)} />}
        {route.page === 'course' && <Course cid={route.cid} saved={saved} courses={courses} tick={tick} />}
        {route.page === 'watch' && (
          <LoadFailed key={route.vid}>
            <Suspense fallback={<div className="page"><p className="loading" role="status">{messages.loadingVideo}</p></div>}>
              <Watch vid={route.vid} />
            </Suspense>
          </LoadFailed>
        )}
        {route.page === 'saved' && <Saved saved={saved} />}
        {route.page === 'favs' && <Favorites data={home} fresh={fresh} error={error} saved={saved} />}
        {route.page === 'notes' && <Notes />}
      </main>
      <UpdateBanner />
    </div>
  )
}

// 左欄與手機頂端列的項目：電腦版圖示加字，手機版只留圖示（字留給讀螢幕軟體）
function RailLabel({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <span className="rail-label"><span className="rail-icon" aria-hidden>{icon}</span><span className="rail-text">{children}</span></span>
}

function RailCourse({ course, current }: { course: CourseOut; current: boolean }) {
  const label = labelFor(course.id)
  return (
    <li>
      <a href={href.course(course.id)} onClick={onLink} aria-current={current ? 'page' : undefined}>
        <span className="chip" style={{ background: label.color }} aria-hidden />
        {course.title}
      </a>
    </li>
  )
}

export function formatBytes(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`
  return n > 0 ? `${Math.max(1, Math.round(n / 1e3))} KB` : '0 MB'
}
