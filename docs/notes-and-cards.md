# 備註、書籤與學習卡 / Notes, bookmarks and learning cards

看課時隨手記下時間點、補上文字與截圖、匯出分享，或搭配學習卡在播放頁直接作答與批改。

Mark moments while watching, add text and screenshots, export to share, or answer learning-card prompts right on the watch page and review grades.

## 書籤與備註 / Bookmarks and notes

**書籤就是文字為空的備註**，兩者存在同一張資料表裡，不是分開的兩種資料。

**A bookmark is a note with empty text**; both live in the same table rather than being separate record types.

- **往前推 3 秒**：按下書籤鈕（播放器下方的「書籤」鈕；全螢幕與劇院模式改用控制列上的書籤圖示；電腦也可按 `B`）時，記錄的時間會自動往前推 3 秒（最小為 0 秒），因為通常聽到重點才會按下。按下時不會暫停播放，也不會打斷 iPhone 背景播放。播放器左上角的提示會停 4 秒，按「復原」可以取消這個書籤。
  **3 seconds earlier** — pressing the bookmark button (the labelled button below the player; the icon in the player controls in fullscreen and theater mode; or `B` on desktop) records the timestamp 3 seconds before the press (clamped at 0 s), since you usually press after hearing something important. Playback does not pause, and iPhone background audio is not interrupted. A 4-second notice in the player offers Undo.
- **兩種位置**：可掛在特定秒數（`time`），或是掛在整個段落（`part`，限影片有段落檔時）。
  **Two scopes** — a note can attach to a timestamp (`time`) or to a whole part (`part`, when the video has a `parts.json` file).
- **管理與整理**：在播放頁的備註列表點時間即可跳轉播放，也可編輯文字、「時間改成現在」、「套用整段」、補截圖或刪除。「全部備註」頁（`/notes`）集中顯示所有影片的備註（最新在上），並可依課程篩選；點備註的時間會從那一刻開始播。
  **Managing notes** — click any timestamp in the watch page's notes panel to jump there, or edit text, set its time to now, apply it to the whole part, capture a screenshot, or delete it. The All Notes page (`/notes`) lists notes across all videos (newest first) with a course filter; clicking a note's time starts playback at that moment.

## 儲存位置與離線同步 / Storage and offline sync

備註與學習卡答案存在伺服器的 SQLite 資料庫裡，但網頁採用**本機優先（local-first）**：

Notes and learning-card answers are stored in the server's SQLite database, while the web app works **local-first**:

- **離線可用**：每台裝置都在本機（`localStorage`）保存一份副本與離線佇列。沒網路時仍可新增、修改、刪除備註或作答，連上網後自動補送回伺服器。
  **Works offline** — each device keeps a local copy and an offline queue in `localStorage`. You can add, edit, or delete notes and save answers offline; changes sync automatically when you reconnect.
- **未同步提示**：尚未送達或被伺服器拒絕（4xx）的項目會留在本機，不會默默丟棄，畫面上方會顯示「N 則未同步」。
  **Unsynced indicator** — items waiting to sync or rejected by the server (4xx) stay on the device instead of being dropped silently, and the header shows “N 則未同步” (“N unsynced”).
- **衝突與刪除**：跨裝置合併時以較新的 `updated_at` 為準；刪除會留下記錄（30 天後開機時連同截圖一併清除），舊版資料不會把已刪的備註救回來。
  **Conflicts and deletion** — merging across devices keeps the newer `updated_at`. Deletions leave a tombstone (purged along with screenshots on startup after 30 days) so an older copy cannot revive a deleted note.
- **找不到原影片的備註**：即使影片在離線期間被改名或移出目錄，伺服器仍會收下備註，並在列表標示「找不到原影片」（`orphan: true`）；依課程篩選與匯出仍看得到。
  **Orphan notes** — if a video is renamed or removed while you are offline, the server still accepts the note and flags it as missing (`orphan: true`). It remains visible when filtering or exporting by course.

## 截圖 / Screenshots

截圖由伺服器使用 `ffmpeg` 從原始影片檔的該秒位置擷取（寬度縮放至 1280px，存放在 `state/shots/<id>.jpg`）。

Screenshots are captured on the server with `ffmpeg` from the original video file at the note's timestamp (scaled to 1280 px wide and stored under `state/shots/<id>.jpg`).

- **純聲音項目無法截圖**：`kind` 為 `audio` 的項目無法截圖（回傳 `shot_error: "audio"`）。
  **Audio-only entries cannot be captured** (`shot_error: "audio"`).
- **其他失敗原因**：原影片不在目錄（`no_video`）、時間超過片長（`beyond_end`）或 `ffmpeg` 執行失敗（`ffmpeg`）都會回報原因，但備註本身仍照常保留。
  **Other failures** — missing video (`no_video`), timestamp past the end (`beyond_end`), or an `ffmpeg` error (`ffmpeg`) are reported clearly while keeping the note intact.

## 匯出 / Export

可從「全部備註」頁匯出整門課或全部的備註，提供兩種格式：

Export notes for an entire course or for everything from the All Notes page in two formats:

- **Markdown 壓縮檔（`.zip`）**：內含 `notes.md` 與 `shots/` 資料夾，圖片以相對路徑連結，解開即可在任何 Markdown 編輯器打開。
  **Markdown zip (`.zip`)** — contains `notes.md` and a `shots/` folder with relative image links that work as soon as you unzip it.
- **可列印 HTML（`.html`）**：單一檔案，圖片以 base64 內嵌並附 `@media print` 列印樣式。在瀏覽器打開後按「列印 → 存成 PDF」即可產出 PDF，也可直接傳給朋友離線閱讀。
  **Printable HTML (`.html`)** — a single self-contained file with base64-embedded images and `@media print` styles. Open it in a browser and choose **Print → Save as PDF** for a PDF, or share the HTML file directly.

匯出選項：
Export options:

- **附字幕原文（預設關閉）**：課程字幕多屬付費內容，預設不勾選以免隨手外流。勾選（`subs=1`）後，每則備註會附上該時間前 60 秒到後 30 秒的字幕。
  **Attach subtitles (off by default)** — course subtitles may be paid content, so this is off by default to avoid accidental sharing. When enabled (`subs=1`), each note includes subtitles from 60 s before to 30 s after its timestamp.
- **附學習卡（預設勾選）**：勾選（`card=1`）且該影片有學習卡時，會在該影片區塊末尾附上各作答區的題目、我的答案與批改。
  **Attach learning card (on by default)** — when enabled (`card=1`) and the video has a card, appends each prompt's questions, your answers, and grades at the end of that video's section.

## 缺少段落、字幕或學習卡時 / Without parts, subtitles, or cards

這些附屬資料全部都是選填，沒有時系統會自動隱藏對應功能：

All of these extras are optional; the shelf degrades gracefully when they are absent:

- **沒有段落檔（`parts.json`）**：備註只能掛在時間點上，不會顯示「套用整段」選項。
  **No `parts.json`** — notes attach to timestamps only; the “whole part” option is hidden.
- **沒有字幕**：匯出時不會附上字幕；AI 助手讀取備註時會收到 `context_note: "no_sub"`，明確知道沒有字幕可對照。
  **No subtitles** — exports omit subtitles, and the AI assistant receives `context_note: "no_sub"` instead of guessing.
- **沒有學習卡**：播放頁不會出現學習卡區塊或分頁，其他功能不受影響。
  **No learning card** — the learning-card panel/tab is hidden on the watch page while everything else works normally.

## 學習卡格式 `course-shelf-card/1` / Learning card format

學習卡是一份通用 JSON，用來把影片切段、附上觀看提示與回想題。每個 `segment` 和每個 `exercise` 都對應一個作答區，代號即為其 `id`。

A learning card is a generic JSON document that splits a video into segments with viewing hints and recall questions. Each `segment` and each `exercise` is one answer prompt, identified by its `id`.

### 欄位與驗證規則 / Fields and validation rules

伺服器在匯入時會驗證整份卡片；不合格回傳 HTTP `422`，並在訊息指出第一個錯誤位置，不會存半份。整份 JSON 不得超過 **1 MB**。

The server validates the card on import; invalid cards return HTTP `422` with the first error and are not saved. The JSON body must not exceed **1 MB**.

| 欄位 Field | 必填 Required | 驗證規則 Validation rules |
|---|---|---|
| `format` | 是 Yes | 必須等於 `"course-shelf-card/1"`。Must equal `"course-shelf-card/1"`. |
| `title` | 是 Yes | 非空字串。Non-empty string. |
| `segments` | 是 Yes | 非空陣列。Non-empty array. |
| `segments[].id` | 是 Yes | 符合 `^[A-Za-z0-9_-]{1,32}$`，且全卡（含 `exercises`）唯一。Matches `^[A-Za-z0-9_-]{1,32}$`, unique across the whole card (including `exercises`). |
| `segments[].start` | 是 Yes | 有限數值且 `>= 0`（秒）。Finite number `>= 0` (seconds). |
| `segments[].end` | 是 Yes | 有限數值且 `> start`（秒）。Finite number `> start` (seconds). |
| `segments[].title` | 是 Yes | 非空字串。Non-empty string. |
| `segments[].questions` | 是 Yes | 字串陣列。Array of strings. |
| `segments[].beats` | 否 Optional | 陣列，每項為 `{"at": 有限數值 >= 0, "text": 字串}`。Array of `{"at": finite number >= 0, "text": string}`. |
| `segments[].hint` | 否 Optional | 字串。String. |
| `exercises` | 否 Optional | 陣列，每項須含 `id`（同上規則且全卡唯一）、`title`（非空字串）、`body`（字串，Markdown）、`questions`（字串陣列）。Array of objects with unique `id`, non-empty `title`, Markdown `body` string, and `questions` string array. |
| `notes_md` | 否 Optional | 字串（Markdown）。String (Markdown). |

### 精簡範例 / Minimal example

完整範例（含多段與練習）見 [docs/examples/sample-card.json](examples/sample-card.json)。

See [docs/examples/sample-card.json](examples/sample-card.json) for the full multi-segment example with an exercise.

```json
{
  "format": "course-shelf-card/1",
  "title": "認識色條測試圖",
  "segments": [
    {
      "id": "s1",
      "start": 0,
      "end": 25,
      "title": "觀察色條順序",
      "beats": [{"at": 5, "text": "從左到右觀察顏色"}],
      "hint": "先看整張圖，再看每一格。",
      "questions": ["你看到了哪些顏色？"]
    }
  ],
  "exercises": [
    {
      "id": "practice",
      "title": "換一張圖試試",
      "body": "找一張不同排列的色條圖，記錄兩張圖的差異。",
      "questions": ["哪些觀察方式仍然適用？"]
    }
  ]
}
```

更換新版學習卡時，舊答案會全數保留；若某個作答區的 `id` 已不在新版卡片裡，該筆答案會標示為 `stale: true`（「此題已不在新版卡」），不會默默消失。

When you upload a new version of a card, all existing answers are preserved; any answer whose prompt `id` is no longer in the new version is flagged `stale: true` (“Prompt no longer in current card”) rather than disappearing.

## 如何將學習卡放進課架 / Putting a card on the shelf

使用 `skills/course-shelf-cards` 技能隨附的指令：

Using the command shipped with `skills/course-shelf-cards`:

```sh
course-shelf-cards import <video id> card.json
```

或直接用 `curl` 送出：

Or directly with `curl`:

```sh
curl -X PUT http://127.0.0.1:8850/api/agent-write/cards/<video id> \
  --data-binary @card.json \
  -H 'content-type: application/json'
```

成功時回傳 `{"version": 1}`（再次匯入同支影片會遞增版本號）。原影片必須存在於目錄中。

On success the server returns `{"version": 1}` (incrementing on each replacement). The target video must exist in the catalog.

## 批改流程 / How grading works

1. **在播放頁作答**：有學習卡的影片會依播放進度顯示目前段落的題目，作答內容會自動儲存並同步到伺服器。
   **Answer on the watch page** — videos with a card show the current segment's prompts as you watch; answers auto-save and sync to the server.
2. **請 AI 助手讀取並對照原文批改**：助手先用唯讀技能 `course-shelf card <video id>` 讀出卡片與你的答案，再用 `course-shelf text <video id> [part]` 對照原始字幕，逐題寫出附時間碼的批改。
   **Ask your AI assistant to grade** — the assistant reads the card and your answers via the read-only `course-shelf card <video id>`, checks them against the original subtitles via `course-shelf text <video id> [part]`, and writes timestamped feedback per prompt.
3. **寫回批改**：助手透過寫入技能 `course-shelf-cards grade <video id> <prompt id> <grade.md>`（或 `PUT /api/agent-write/cards/<video id>/grades/<prompt id>`，內容 `{"grade": "..."}`）寫回，網頁就會在該作答區下方顯示批改結果。批改不會覆蓋你的原始答案，且只接受存在於目前卡片版本中的 `prompt id`。
   **Save grades back** — the assistant writes each prompt's Markdown feedback via `course-shelf-cards grade <video id> <prompt id> <grade.md>` (or `PUT /api/agent-write/cards/<video id>/grades/<prompt id>` with `{"grade": "..."}`). Grades appear under each prompt on the watch page, never overwrite your answers, and are only accepted for prompts present in the current card version.

## HTTP 介面總覽 / HTTP endpoints

### 網頁用 / Browser endpoints

| 方法與路徑 Method & path | 說明 Description |
|---|---|
| `GET /api/notes?video=&course=&limit=&include_deleted=` | 列出備註（`limit` 1–1000，預設 500，最新在上）。List notes (`limit` 1–1000, default 500, newest first). |
| `PUT /api/notes/{id}` | 新增、更新或標記刪除（`deleted: true`）；`updated_at` 較新才寫入。Create, update, or tombstone-delete; writes only when `updated_at` is newer. |
| `POST /api/notes/{id}/shot` | 用 `ffmpeg` 擷取該備註時間點的畫面。Capture a frame at the note's timestamp with `ffmpeg`. |
| `GET /api/notes/shot/{id}.jpg` | 取得已擷取的 JPEG 截圖。Fetch the captured JPEG screenshot. |
| `GET /api/notes/export.zip?video=\|course=\|all=1&subs=0\|1&card=0\|1` | 匯出 Markdown 壓縮檔（`video`、`course`、`all=1` 三選一）。Export Markdown zip (specify exactly one of `video`, `course`, or `all=1`). |
| `GET /api/notes/export.html?video=\|course=\|all=1&subs=0\|1&card=0\|1` | 匯出可列印單檔 HTML（`video`、`course`、`all=1` 三選一）。Export printable single-file HTML (specify exactly one of `video`, `course`, or `all=1`). |
| `GET /api/cards/{vid}` | 取得影片的學習卡、版本號、答案與批改。Get a video's learning card, version, answers, and grades. |
| `PUT /api/cards/{vid}/answers/{prompt}` | 儲存單一作答區的答案（`answer_at` 較新才寫入）。Save one prompt's answer (writes only when `answer_at` is newer). |

### AI 助手唯讀 / AI assistant read-only (`/api/agent/*`)

| 方法與路徑 Method & path | 說明 Description |
|---|---|
| `GET /api/agent/notes?video=&course=&limit=` | 讀取備註與前後字幕（前 60 秒到後 30 秒，`limit` 1–200，預設 10）。Read notes with surrounding subtitles (60 s before to 30 s after; `limit` 1–200, default 10). |
| `GET /api/agent/shot/{id}.jpg` | 取得已擷取的 JPEG 截圖（給唯讀助手使用）。Fetch the captured JPEG screenshot (for read-only assistants). |
| `GET /api/agent/card/{vid}` | 讀取學習卡、答案與批改。Read learning card, answers, and grades. |

（原本的 `/api/agent/now`、`/api/agent/text/{vid}`、`/api/agent/video/{vid}`、`/api/agent/search`、`/api/agent/course` 同樣屬於 `/api/agent/*` 唯讀介面。）
(The existing `/api/agent/now`, `/api/agent/text/{vid}`, `/api/agent/video/{vid}`, `/api/agent/search`, and `/api/agent/course` endpoints also live under read-only `/api/agent/*`.)

### AI 助手寫入 / AI assistant write (`/api/agent-write/*`)

| 方法與路徑 Method & path | 說明 Description |
|---|---|
| `PUT /api/agent-write/cards/{vid}` | 匯入或更換影片的學習卡，回傳 `{"version": N}`。Import or replace a video's learning card; returns `{"version": N}`. |
| `PUT /api/agent-write/cards/{vid}/grades/{prompt}` | 寫入單一作答區的批改（`{"grade": "..."}`）。Write Markdown grade feedback for one prompt (`{"grade": "..."}`). |

> ⚠️ **安全提醒 / Security note**
>
> 課架伺服器沒有登入驗證。唯讀技能 `skills/course-shelf` 只需要 `/api/agent/*`；如果你透過反向代理把唯讀技能開放給外部或沙盒裡的 AI 助手，只要放行 `/api/agent/*` 即可，不必開放 `/api/notes/*`，**除非你明確需要寫入能力，否則也不要一併開放 `/api/agent-write/*`**。
>
> The server has no authentication. The read-only `skills/course-shelf` skill only needs `/api/agent/*`; if you expose it to an assistant through a reverse proxy, allow only `/api/agent/*` (no need to expose `/api/notes/*`), and **do not expose `/api/agent-write/*` unless you explicitly intend to allow writes**.
