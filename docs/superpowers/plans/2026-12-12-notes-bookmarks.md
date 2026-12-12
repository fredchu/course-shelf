# 影片書籤、備註與學習卡作答 實作計畫

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 課架加上影片書籤、備註、伺服器截圖、匯出（Markdown 壓縮檔與可列印 HTML）、學習卡作答與批改，並讓 AI 助手讀得到、寫得進批改。

**Architecture:** 後台 FastAPI＋SQLite 新增三張表與一組介面；網頁以本機副本為準、離線排隊補送；助手技能加只讀指令，另開一個寫入技能放卡與寫批改。

**Tech Stack:** Python 3.12、FastAPI、SQLite、ffmpeg；React 19、TypeScript、Vite、vitest；POSIX sh＋curl。

**Spec:** `docs/superpowers/specs/2026-12-12-notes-bookmarks-design.md`

## Global Constraints

- 公開開源 repo：程式、文件、範例不得出現使用者本機路徑、私人網址、私人課程內容。
- 網頁所有文字走 i18n，`web/src/i18n/zh-TW.ts` 與 `en.ts` 兩份都要加（規則見 `docs/i18n.md`）。
- 視覺照 `DESIGN.md`；圖示用 `lucide-react`。
- 後台測試：`cd server && python3 -m pytest -q`；網頁：`cd web && npx vitest run && npx tsc -b && npm run build`。
- 不加新的 Python 或 npm 套件。
- 不動 `web/src/player/useBackgroundPlay.ts` 的同步邏輯，只允許 Task 5 說明的那一處改動。
- 代號格式：備註 `^[A-Za-z0-9_-]{8,64}$`；作答區 `^[A-Za-z0-9_-]{1,32}$`。
- 時間戳：備註與作答由網頁給毫秒整數（`Date.now()`）。

## Review Focus

1. 離線時新增、修改、刪除，恢復網路後全部送達；伺服器拒絕（4xx）的項目留在本機並計入「未同步」，不丟。
2. 同一則備註新舊兩版先後到達（舊的晚到），資料庫保留新的；已刪的不會被舊版救回。
3. iPhone 背景播放：按書籤鈕、在備註或作答區打字後一秒內鎖定，聲音不停。
4. 匯出 zip 解開後，`.md` 的圖片相對路徑打得開；HTML 單檔離線打得開、圖片內嵌。
5. 換新版學習卡後，舊答案全數保留；不在新版的作答區標示出來。

## 共用介面合約（所有任務以此為準）

**備註 JSON（網路上傳的形狀）**

```ts
type Note = {
  id: string; video: string; course: string
  scope: 'time' | 'part'; at: number; part_title: string
  text: string
  shot: 'none' | 'ok' | 'failed'; shot_error: string   // 只由伺服器設定
  created_at: number; updated_at: number               // 毫秒
  deleted: boolean
  video_title: string; course_title: string
  orphan?: boolean                                     // GET 才有：影片已不在目錄
}
```

- `GET /api/notes?video=&course=&limit=`（`limit` 1–1000，預設 500；不給 video／course 就是全部；不含已刪；依 `created_at` 新到舊）→ `{notes: Note[]}`
- `PUT /api/notes/{id}`，body＝Note 去掉 `shot`、`shot_error`、`orphan` → `{applied: boolean, note: Note}`。`updated_at` 不比資料庫新就不寫（`applied:false`，回資料庫版本）。不檢查影片存不存在。刪除＝送 `deleted:true`。代號格式錯回 422。
- `POST /api/notes/{id}/shot` → `{shot: 'ok'|'failed', shot_error: ''|'audio'|'no_video'|'beyond_end'|'ffmpeg'}`；備註不存在 404。
- `GET /api/notes/shot/{id}.jpg`
- `GET /api/notes/export.zip?video=|course=&subs=0|1&card=0|1`、`GET /api/notes/export.html?...`（兩者擇一給 video 或 course，都沒給回 422）
- `GET /api/videos/{vid}` 多回 `has_card: boolean`。
- `GET /api/cards/{vid}` → `{card: Card, version: number, answers: Record<string, {answer: string, answer_at: number, grade: string, grade_at: number, stale: boolean}>}`；沒卡 404。`stale`＝作答區已不在目前版本。
- `PUT /api/cards/{vid}/answers/{prompt}`，body `{answer: string, answer_at: number}` → `{applied: boolean}`；沒卡 404；較新才寫。
- 助手只讀：`GET /api/agent/notes?video=&course=&limit=`（預設 10，最多 200）、`GET /api/agent/card/{vid}`。
- 助手寫入：`PUT /api/agent-write/cards/{vid}`（body＝Card，影片要存在）→ `{version}`；`PUT /api/agent-write/cards/{vid}/grades/{prompt}`（body `{grade: string}`，作答區要在目前版本）→ `{ok: true}`。

**學習卡 Card**：照設計文件「學習卡通用格式」。驗證規則：`format == "course-shelf-card/1"`；`title` 非空字串；`segments` 非空；每段 `id` 合格且全卡（含 exercises）唯一、`start ≥ 0`、`end > start`、`title` 非空、`questions` 字串陣列、`beats` 選填 `{at ≥ 0, text}`、`hint` 選填字串；`exercises` 選填，每個 `id`、`title`、`body`、`questions`；`notes_md` 選填字串；整份 JSON 不超過 1 MB。不合格回 422，訊息寫出第一個錯在哪。

---

### Task 1：資料表與備註介面（後台）

**Files:**
- Modify: `server/shelf/store.py`
- Create: `server/shelf/notes.py`（`add_note_routes(app, *, require_video, read_parts, state)`）
- Modify: `server/shelf/app.py`（掛上 `add_note_routes`；`video_detail` 加 `has_card`）
- Test: `server/tests/test_notes.py`

**Interfaces:**
- Produces（`Store`）：`migrate()` 以 `PRAGMA user_version` 套用版本 1（建 `notes`、`cards`、`card_answers`）；`put_note(note: dict) -> tuple[bool, dict]`；`notes(video: str|None, course: str|None, limit: int) -> list[dict]`；`note(id) -> dict|None`；`set_shot(id, shot, error)`；`purge_deleted(before_ms: int) -> list[str]`（回被清掉的代號，供刪截圖）；`card(video) -> dict|None`；`put_card(video, title, data_json) -> int`（回新版本號）；`answers(video) -> dict`；`put_answer(video, prompt, answer, at_ms) -> bool`；`put_grade(video, prompt, grade, at_ms)`。
- 開機時（`lifespan`）呼叫 `purge_deleted(now-30天)` 並刪對應 `state/shots/<id>.jpg`。

- [ ] 寫測試 `test_notes.py`：`test_put_and_list`、`test_older_update_ignored`、`test_deleted_not_revived`、`test_bad_id_422`、`test_orphan_kept_and_flagged`（video 不在目錄仍收下，GET 帶 `orphan: true`）、`test_filter_by_course`、`test_migration_idempotent`（建兩次 app 不出錯，`user_version == 1`）、`test_purge_deleted_after_30_days`、`test_video_detail_has_card_false`。
- [ ] 跑 `cd server && python3 -m pytest -q tests/test_notes.py`，確認失敗。
- [ ] 實作。
- [ ] 跑 `cd server && python3 -m pytest -q`，全綠。
- [ ] Commit `feat(server): 備註資料表與介面`。

### Task 2：截圖與匯出（後台）

**Files:**
- Create: `server/shelf/export.py`（純函式：`notes_markdown(groups, *, subs, card, shot_path) -> str`、`notes_html(groups, *, subs, card, shot_bytes) -> str`）
- Modify: `server/shelf/notes.py`（截圖與兩個匯出路由）
- Test: `server/tests/test_notes_export.py`

**Interfaces:**
- Consumes：Task 1 的 `Store`。
- 截圖：`['ffmpeg','-y','-ss',f'{at:.2f}','-i',str(video.file),'-frames:v','1','-vf','scale=1280:-2',tmp]`，timeout 60 秒，跟縮圖一樣用暫存檔加空檔檢查；聲音類回 `audio`；影片不在目錄或檔案不在回 `no_video`；跑完沒檔或空檔回 `beyond_end`；ffmpeg 失敗回 `ffmpeg`。
- 匯出分組：影片匯出＝一組；課程匯出＝依課程裡的順序，每支有備註的影片一組，孤兒備註（`course` 相符但影片不在目錄）最後一組，標題用快照名稱加「（找不到原影片）」。
- 每則：`### H:MM:SS · 段落標題`（`scope=part` 寫「整段：標題」）；文字（空的寫「（書籤）」）；有截圖附圖；`subs=1` 且有字幕時附前 60 秒到後 30 秒字幕（用 `transcript.merge_lines`），以引言區塊呈現。
- `card=1` 且影片有卡：該組末尾加「學習卡」段，每個作答區列題目、我的答案、批改。
- zip：`notes.md`＋`shots/<id>.jpg`；檔名 `<影片或課程名>-備註.zip`（`Content-Disposition` 用 RFC 5987 編碼）。HTML：單檔、圖片 base64 內嵌、含 `@media print` 排版、`<meta charset="utf-8">`。
- 匯出的文字不受 i18n 影響，用繁體中文標頭（⚑ 匯出是給人看的文件，跟網頁語言無關；之後要英文再加 `lang` 參數）。

- [ ] 寫測試：`test_shot_ok`（用 conftest 的假影片時改用 ffmpeg 產 2 秒測試片；沒有 ffmpeg 就 `pytest.skip`）、`test_shot_audio_fails`、`test_shot_beyond_end`、`test_export_zip_relative_images`（解壓後 `.md` 內每個 `![](shots/...)` 都有檔）、`test_export_html_inline_images`、`test_export_subs_off_by_default`、`test_export_course_orphans_last`、`test_export_needs_video_or_course`。
- [ ] 跑測試確認失敗 → 實作 → `cd server && python3 -m pytest -q` 全綠。
- [ ] Commit `feat(server): 備註截圖與匯出`。

### Task 3：學習卡與助手介面（後台）

**Files:**
- Create: `server/shelf/cards.py`（`validate_card(data) -> str|None` 回第一個錯誤；`add_card_routes(app, *, require_video)`）
- Modify: `server/shelf/agent.py`（`/api/agent/notes`、`/api/agent/card/{vid}`、兩個助手寫入路由）
- Create: `docs/examples/sample-card.json`（通用範例，內容虛構，三段、一個練習）
- Test: `server/tests/test_cards.py`、`server/tests/test_agent_notes.py`

**Interfaces:**
- Consumes：Task 1 的 `Store` 方法。
- `/api/agent/notes` 每則：`id, video, video_title, course, course_title, clock, at, scope, part {number,title}|null, text, is_bookmark, shot_url|null, context, context_note ('no_sub'|'orphan'|null), created_at（ISO 本地時間）`；回應 `{notes, help}`。同一支影片的字幕只解析一次。`course` 參數比對規則照 `/api/agent/course`（先完全相符、再包含；不唯一回 404 並列出所有課程）；孤兒備註以儲存的 `course` 代號比對。
- `GET /api/agent/card/{vid}` 與網頁的 `GET /api/cards/{vid}` 同形狀。

- [ ] 寫測試：`test_validate_card_sample_ok`（`docs/examples/sample-card.json` 通過）、`test_validate_card_errors`（重複 id、end≤start、缺 format 各一）、`test_put_card_versions`、`test_answer_newer_wins`、`test_answers_survive_new_version_and_stale_flag`、`test_grade_requires_prompt_in_card`、`test_agent_notes_latest_with_context`、`test_agent_notes_no_sub_note`、`test_agent_notes_course_ambiguous_404`。
- [ ] 跑測試確認失敗 → 實作 → 全綠。
- [ ] Commit `feat(server): 學習卡作答與助手讀寫介面`。

### Task 4：網頁的備註資料層

**Files:**
- Create: `web/src/notes.ts`
- Modify: `web/src/api.ts`（型別 `Note`、`Card`、`CardData` 與呼叫）
- Test: `web/src/notes.test.ts`

**Interfaces:**
- Produces：
  - `newId(): string`（`crypto.getRandomValues`，22 字元 base64url）
  - `addBookmark(video: VideoOut, currentTime: number, parts): Note`（`at = max(0, round1(currentTime - 3))`）
  - `saveNote(note: Note): void`（寫本機、排隊、觸發送出）
  - `removeNote(note: Note): void`（`deleted:true`、新的 `updated_at`）
  - `requestShot(id: string): void`（排在該備註送達之後）
  - `useNotes(video: string): Note[]`（本機副本為準，掛載時抓伺服器再合併，各則比 `updated_at`）
  - `usePendingCount(): number`
  - `flushNotes(): Promise<void>`（網路錯誤保留；4xx 也保留並記在「未同步」；2xx 才移出佇列）
  - 學習卡答案同樣模式：`saveAnswer(video, prompt, text)`、`useCard(video)`
- 本機存法：`localStorage` 鍵 `notes.v1`（id→Note）、`notes.queue`、`notes.shots`、`answers.v1`。
- `App.tsx` 的上線事件與既有 `flushProgress`／`flushFavorites` 放在一起呼叫 `flushNotes()`。

- [ ] 寫測試：`test newer wins on merge`、`test offline add then flush`、`test 4xx kept as pending`、`test delete not revived by older server copy`、`test bookmark time minus 3 clamps at 0`、`test shot waits for note`。
- [ ] `cd web && npx vitest run src/notes.test.ts` 確認失敗 → 實作 → `npx vitest run && npx tsc -b` 全綠。
- [ ] Commit `feat(web): 備註本機資料層與離線補送`。

### Task 5：觀看頁的書籤鈕與備註列表

**Files:**
- Create: `web/src/components/Notes.tsx`（`NotesPanel`、`BookmarkButton`）
- Modify: `web/src/pages/Watch.tsx`、`web/src/player/Player.tsx`、`web/src/player/useHotkeys.ts`、`web/src/player/player.css`、`web/src/styles.css`、`web/src/i18n/zh-TW.ts`、`web/src/i18n/en.ts`
- Modify（唯一允許的一處）：`web/src/player/useBackgroundPlay.ts` 的 `touched`：`(e.target as Element)?.closest?.('[data-bg-ignore]')` 為真就不記 `userAt`。
- Test: `web/src/player/bgIgnore.test.ts`（把判斷抽成 `isBgIgnored(target): boolean` 放在 `remoteGuard.ts` 旁的新檔 `bgIgnore.ts` 再測）

**行為：**
- 播放器控制列加書籤鈕；手機另在播放器正下方放常駐書籤鈕。按下呼叫 `addBookmark`，提示「已加書籤 12:31」約 2 秒（`notify` 加可選時長參數），不暫停。
- 快捷鍵 `B`（`KeyB`，無修飾鍵）；先確認 `useHotkeys` 與 video.js 都沒用到 B。
- 寬螢幕（`SIDE_PARTS` 條件）：右欄段落卡下方放備註卡。手機：播放器下方用標籤切換「段落｜備註｜學習卡」（沒段落或沒卡就不出現那個標籤；只有備註時不顯示標籤列）。
- 備註列表每則：時間（點了跳過去並播放，同 `Parts.jump`）、段落名、文字（點開編輯，`textarea` 失焦或停打 800 毫秒自動存）、截圖縮圖或「截圖」鈕、改成「掛整段」（有段落才出現）、刪除。
- 頂部顯示「N 則未同步」（`usePendingCount() > 0`）。
- 書籤鈕、備註卡、作答卡的根元素加 `data-bg-ignore`。

- [ ] 寫 `bgIgnore.test.ts` → 確認失敗 → 實作 `bgIgnore.ts` → 通過。
- [ ] 實作畫面；`cd web && npx vitest run && npx tsc -b && npm run build` 全綠。
- [ ] Commit `feat(web): 書籤鈕與備註列表`。

### Task 6：全部備註頁與匯出

**Files:**
- Create: `web/src/pages/Notes.tsx`
- Modify: `web/src/router.ts`（`{ page: 'notes' }`，路徑 `/notes`，`href.notes()`）、`web/src/App.tsx`（電腦頂欄連結、手機選單項）、i18n 兩份、`styles.css`
- Test: `web/src/router.test.ts`（若不存在就建立：`parse('/notes')`）

**行為：** 跨影片列表、最新在上、依課程篩（下拉）、孤兒標「找不到原影片」。每門課與每支影片有「匯出」：小對話框兩個勾選「附字幕原文」（預設不勾）、「附學習卡」（預設勾），兩個按鈕「Markdown 壓縮檔」「網頁（可列印成 PDF）」，直接開對應網址。

- [ ] 測試 → 實作 → 全綠 → Commit `feat(web): 全部備註頁與匯出`。

### Task 7：學習卡作答區

**Files:**
- Create: `web/src/components/CardPanel.tsx`
- Modify: `web/src/pages/Watch.tsx`、i18n 兩份、`styles.css`

**行為：** `video.has_card` 才抓卡。顯示目前播放段落（依 `timeupdate` 與段的 start/end）的標題、重點時間（可點跳轉）、提示、題目、作答 `textarea`（自動存，走 `saveAnswer`）、批改（Markdown 以純文字段落顯示，不渲染 HTML）。可展開看全部段落與練習。`stale` 的答案列在最後「此題已不在新版卡」。根元素 `data-bg-ignore`。

- [ ] 實作 → `cd web && npx vitest run && npx tsc -b && npm run build` 全綠 → Commit `feat(web): 學習卡作答區`。

### Task 8：助手技能

**Files:**
- Modify: `skills/course-shelf/bin/course-shelf`、`skills/course-shelf/SKILL.md`
- Create: `skills/course-shelf-cards/SKILL.md`、`skills/course-shelf-cards/bin/course-shelf-cards`
- Test: `server/tests/test_cli.py`（沿用既有對 `bin/course-shelf` 的測法）

**Interfaces:**
- `course-shelf notes [N]`、`course-shelf notes --video <id>`、`course-shelf notes --course <id或名稱>`、`course-shelf shot <備註代號> <存檔路徑>`、`course-shelf card <影片代號>`。`notes` 後面接非數字也非旗標 → exit 64。
- `course-shelf-cards import <影片代號> <卡片.json>`、`course-shelf-cards grade <影片代號> <作答區代號> <批改.md>`；設定檔與錯誤碼規則同 `course-shelf`。
- `course-shelf` 的 `SKILL.md`：觸發詞加「影片書籤」「剛剛的書籤」「課上的備註」「學習卡答案」；寫明只說「書籤」且可能指書時先問；仍只讀。
- `course-shelf-cards` 的 `SKILL.md`：只在使用者要求放卡或批改時用；批改流程（讀答案 → 用 `course-shelf text` 對照原文 → 每條附時間 → 寫回）。

- [ ] 測試 → 實作 → `cd server && python3 -m pytest -q` 全綠 → Commit `feat(skills): 影片書籤讀取與學習卡寫入技能`。

### Task 9：文件與範例

**Files:**
- Create: `docs/notes-and-cards.md`（中英，照 `docs/i18n.md` 慣例）
- Modify: `scripts/make_sample.py`（加 `--seed <網址>`：對已啟動的課架送三則範例備註與 `docs/examples/sample-card.json`）、`README.md`、`CHANGELOG.md`（「未發布」段加功能）
- Test: `server/tests/test_sample_seed.py`（用 TestClient 當目標，或把送資料的部分抽成函式測）

- [ ] 測試 → 實作 → 全綠 → Commit `docs: 備註與學習卡說明、範例資料`。

### Task 10：使用者自己的卡片轉換（私人，不進這個 repo）

**Files:** 在 `~/dev/study-card`（私人學習卡工具）加 `scripts/to_course_shelf.py`：把學習卡 Markdown（`### S1｜00:00–06:00｜…`、時間重點、「觀察提示」、「憑記憶寫」、遷移練習）轉成 `course-shelf-card/1`。由主 session 自己做，用 113 張既有卡回歸：全部轉得過驗證，或列出轉不過的原因。

### Task 11：整合驗收、上線、審查

- [ ] 第二審查（不同模型家族）：整個分支的差異。
- [ ] push、`course-shelf-deploy` 上線。
- [ ] 線上冒煙：建書籤、截圖、匯出兩種、助手讀取、放一張真卡、作答、批改。
- [ ] iPhone 實機：按書籤後立刻鎖定聲音不停；離線新增後恢復網路補送。
- [ ] impeccable 審查網頁，修 issue，再上線。
