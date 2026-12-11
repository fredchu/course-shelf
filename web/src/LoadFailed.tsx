import { Component, type ReactNode } from 'react'

// 播放頁的檔載不到（離線又沒存到、或換版後舊分頁）時給一句話和按鈕，不讓整頁空白
export class LoadFailed extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="page">
        <p className="notice" role="alert">
          播放頁載入失敗{navigator.onLine ? '' : '（目前沒有網路）'}。
          <button type="button" className="btn btn-ghost" onClick={() => location.reload()}>重新整理</button>
        </p>
      </div>
    )
  }
}
