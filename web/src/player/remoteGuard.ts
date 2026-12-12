// iPhone 的瀏覽器在頁面開著時 AirPods 切換過來，下一次播放會把影片的投放狀態標成「連線中」
// 而且再也不恢復（實際並沒有在投放：webkitCurrentPlaybackTargetIsWireless 是 false）。
// 播放器只要看到「連線中」就一直顯示工具列，所以這種假的「連線中」改報成「沒在投放」。
// 真正投放時會回報無線播放，狀態照原樣給。
type Remote = { state: string }

export function maskStuckRemote(video: HTMLVideoElement) {
  const v = video as HTMLVideoElement & { remote?: Remote; webkitCurrentPlaybackTargetIsWireless?: boolean }
  const real = v.remote
  if (!real) return
  const seen = new Proxy(real, {
    get(target, key) {
      if (key === 'state') return target.state === 'connecting' && !v.webkitCurrentPlaybackTargetIsWireless ? 'disconnected' : target.state
      const value = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  Object.defineProperty(v, 'remote', { get: () => seen, configurable: true })
}
