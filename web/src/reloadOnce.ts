// 換版後舊分頁要的延後載入檔可能已被換掉：自動重整一次拿新版，一分鐘內不重複，避免重整迴圈
export function reloadOnce() {
  try {
    const key = 'player.chunk-reload'
    if (Date.now() - Number(sessionStorage.getItem(key) || 0) < 60000 || !navigator.onLine) return
    sessionStorage.setItem(key, String(Date.now()))
    location.reload()
  } catch { /* 無法使用 sessionStorage 時避免重整迴圈 */ }
}
