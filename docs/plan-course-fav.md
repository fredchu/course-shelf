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

## 第 2 版：吸收 agy 審查（以本節為準，與上面衝突時照這裡）

1. 版面（P1）：`<th>` 裡改成兩層，不新增 `<td>`（窄螢幕 grid 靠 nth-child）。
   - 外層 `.row-main`：`display:flex; flex-wrap:nowrap; align-items:flex-start; gap:6px`。不可設 `position`，會截斷 `a::after`。
   - 左：`FavStar`，`flex:none`。
   - 右：`.row-body`（`flex:1; min-width:0`），裡面放原本的 `.row-title`；排隊／被拒小字放在 `.row-body` 裡、標題下方另起一行。
   - `@media (max-width:900px)` 把 `.course-sheet` 左右 padding 縮到 16px。
2. 深色模式（P1）：開啟時顏色用 `var(--tab-mark)`（淺色深綠、深色亮黃），不用 `--green`。
3. 共用 hook `useFavorite(vid, initial)`（放 `web/src/components/FavStar.tsx` 並匯出），`FavStar` 與播放頁 `FavButton` 都改用它（`FavButton` 外觀不變）：
   - 按下：序號 +1、改畫面、**先 `queueFavorite(vid, next)` 再送**（這樣送出途中切到播放頁，`pendingFavorite` 也拿到新值）。
   - 成功：若 `pendingFavorite(vid) === next` 就 `clearPendingFavorite(vid)`；清掉提示。
   - 伺服器拒絕（`HttpError`）：同上清掉待送；序號仍是最新才改回原狀並顯示 `favoriteRejected`。
   - 其他錯誤（連不上、逾時）：留著待送；序號仍是最新才顯示 `favoriteQueued`。
   - 過期的回應（序號不是最新）不動畫面。
   - 初始值 `pendingFavorite(vid) ?? !!initial`。
4. `offline.ts`：新增 `clearPendingFavorite(vid)`；`queueFavorite`／`clearPendingFavorite` 的 `localStorage.setItem` 包 try/catch。`flushFavorites` 判斷改成「`HttpError` 才算拒絕，其他都留著下次送」。補 `offline.test.ts` 測試。
5. `api.favorite`：非 2xx 丟既有的 `HttpError`；加 `keepalive: true` 與 `AbortSignal.timeout(15000)`。
6. 無障礙：`aria-label` 固定為新字串 `favoriteLesson(title)`（中文「收藏「標題」」、英文 `Favorite “title”`），狀態只靠 `aria-pressed`。`title` 屬性用 `favorited`／`favorite`（英文單數）。
7. 點擊範圍 44×44，用負邊距吸收，不把列撐高。按鈕重設：`display:inline-flex; align-items:center; justify-content:center; padding:0; border:0; background:transparent; cursor:pointer; user-select:none`。
8. 滑過／按住星星時，整列不出現底線與按下底色：用 `:has()` 排除 `.fav-star:hover`／`:active`。
9. 提示小字：`.ledger-wide` 裡顏色用 `--manila-ink`；`position:relative; z-index:1`，點到不會開影片。
10. 收藏頁空白說明 `favoritesHelp` 改成提到「課程頁的星星或影片頁的『收藏』」（中英文都改）。

**第 2 版不做（已知限制）**：背景補送完成後提示字不會自動消失；左欄「收藏 N 支」要換頁才更新；別的分頁改了收藏，這頁要重新整理才更新；已下載影片的離線資料裡的收藏狀態不更新。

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
