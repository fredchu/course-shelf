# 課程頁每一堂加收藏星星

## 為什麼

Fred 的話：點進影片頁就會自動播放，只是想收藏也會改掉「接著看」。
要能在課程頁直接收藏，點進影片頁照樣自動播放。

## 現況

- `GET /api/courses/{cid}` 每支影片已經有 `fav`（`server/shelf/app.py` `video_out`）。後台不用改。
- 播放頁 `web/src/pages/Watch.tsx` 的 `FavButton` 已有收藏邏輯：
  - 先改畫面，`api.favorite` 送出。
  - 連不上（`TypeError`）→ `queueFavorite` 記在手機，顯示 `favoriteQueued`。
  - 伺服器拒絕 → 改回原狀，顯示 `favoriteRejected`。
  - 初始值先看 `pendingFavorite(vid)`，沒有才用伺服器的 `fav`。
- 課程頁 `web/src/pages/Course.tsx` 的 `Row` 整列是一個連結（`a::after` 蓋滿整列），
  列裡的 `button` 已有 `position:relative; z-index:1`（styles.css 267 行），按鈕點得到、不會觸發連結。
- iPhone／Vision Pro App 的課程頁就是這個網頁；關掉原生播放器後 App 會重新載入網頁，星星會跟上。

## 要做的

1. 抽出共用元件 `web/src/components/FavStar.tsx`：
   - 只有星星圖示的按鈕（lucide `Star`，開啟時實心）。
   - 收藏邏輯照搬 `FavButton`（樂觀更新、離線排隊、被拒改回）。
   - `aria-pressed`、`aria-label` 用 `messages.favorites`／`messages.favorited`。
   - `title` 同 aria-label。
   - 點擊要 `e.preventDefault(); e.stopPropagation()`，不可以開影片頁。
   - 排隊或被拒的提示：用 `role="status"`／`role="alert"` 的小字，放在星星旁邊。
2. `Course.tsx` 的 `Row`：在 `.row-title` 最前面、標題連結之前放 `FavStar`，初始值 `video.fav`。
   每列星星都在同一個水平位置，好掃。
3. 樣式（styles.css）：
   - `.fav-star`：無邊框、透明底、`color: var(--manila-ink)`；開啟時 `color: var(--green)`。
   - 點擊範圍至少 32×32（`min-width/min-height`），圖示 18px；不可以把列撐高太多。
   - 有 `:focus-visible` 外框。
4. 播放頁的 `FavButton` 不動（它有文字，樣式不同）。邏輯可以共用一個小函式，但不強求。

## 不做的

- 不改後台、不改 API。
- 不改首頁、收藏頁、播放頁的外觀。
- 不改 App（Swift）程式。

## 驗收

- `cd web && npx tsc --noEmit` 通過。
- `cd web && npx vitest run` 全過。
- `cd web && npm run build` 通過。
- 主 session 自己用示範伺服器開課程頁：按星星→ `GET /api/videos/<id>` 的 `fav` 變 true；
  網址沒變（沒進播放頁）；再按一次變 false。iPhone 模擬器 App 裡同樣按一次。
