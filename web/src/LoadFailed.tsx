import { Component, type ReactNode } from 'react'
import { useT } from './i18n'

// 播放頁的檔載不到（離線又沒存到、或換版後舊分頁）時給一句話和按鈕，不讓整頁空白
export class LoadFailed extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <FailureMessage />
  }
}

function FailureMessage() {
  const messages = useT()
  return (
    <div className="page">
      <p className="notice" role="alert">
        {messages.watchLoadFailed(!navigator.onLine)}
        <button type="button" className="btn btn-ghost" onClick={() => location.reload()}>{messages.refresh}</button>
      </p>
    </div>
  )
}
