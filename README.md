# 課架 course-shelf

![課架 course-shelf](docs/brand/banner.png)

自己架的課程影片站：把你存下來的課程、講座影片放上架，在電腦和 iPhone 接著看同一堂，下載到手機離線也能看。

A self-hosted shelf for the course and lecture videos you already own: pick up where you left off on any device, and download lessons to your iPhone to watch offline.

| 電腦 Desktop | 手機 iPhone |
|---|---|
| ![首頁](docs/screenshots/desktop-home.png) | ![手機首頁](docs/screenshots/phone-home.png) |
| ![播放頁](docs/screenshots/desktop-watch.png) | ![手機播放頁](docs/screenshots/phone-watch.png) |

> 截圖用的是 `scripts/make_sample.py` 產生的彩條範例片。
> Screenshots use the colour-bar sample videos from `scripts/make_sample.py`.

## 能做什麼 Features

- **跨裝置接著看**：進度記在伺服器上，換台裝置打開就從上次的地方開始。
  **Resume anywhere** — progress lives on the server.
- **下載到手機離線看**：影片切塊存在瀏覽器裡，沒網路也能播；連上網後進度自動同步回去。
  **Offline downloads** — stored in the browser in chunks; progress syncs back when you reconnect.
- **鎖定畫面繼續聽**（iPhone）：關掉螢幕後聲音照常播放，適合用聽的上課。AirPods 點兩下快轉 30 秒、點三下倒轉 15 秒。
  **Lock-screen audio** on iPhone (see the caveat below). Double-press AirPods to skip ahead 30 s, triple-press to go back 15 s.
- **日期章**：每天看過的堂次蓋一個紫色日期章，一眼看出哪天看了什麼。
  **Date stamps** — each day you watch a lesson leaves a stamp.
- **段落**：影片資料夾放 `parts.json` 就能點時間跳轉，進度條也會分段。
  **Chapters** — drop a `parts.json` next to a video for clickable sections.
- **繁體中文與英文介面**：跟著瀏覽器語言，也可以在選單切換。加語言只要多一個字典檔，見 [docs/i18n.md](docs/i18n.md)。
  **Traditional Chinese and English UI** — follows the browser language, switchable from a menu. Adding a language takes one dictionary file; see [docs/i18n.md](docs/i18n.md).
- **深色模式**：跟著系統的淺色／深色設定，也可以在語言旁的「外觀」選單固定成淺色或深色。
  **Dark mode** — follows the system setting, or pick Light or Dark from the Appearance menu next to the language menu.
- **給 AI 助手**：唯讀介面加一個技能（`skills/course-shelf`），讓 AI 助手看得到你看到哪、在哪個段落、前後講了什麼，也能拿整堂字幕整理重點。見下方〈給 AI 助手〉。
  **For AI agents** — a read-only API and an agent skill (`skills/course-shelf`) so your assistant can see where you stopped, which part you are in, what was just said, and fetch a whole lesson's subtitles to summarise it.
- **收藏、新上架、倍速快捷鍵、每門課記住慣用速度。**
  **Favourites, “new on the shelf”, speed shortcuts, per-course remembered speed.**

## ⚠️ 先讀這兩點 Read this first

1. **這個網站沒有登入。** 打得開網址的人就能看全部影片、改進度。只能放在自己的家用網路，或 [Tailscale](https://tailscale.com) 這類只有你的裝置連得到的私人網路裡。**不要直接開到公開網路上。**
   **There is no login.** Anyone who can reach the URL can watch everything. Keep it on your home network or a private network such as Tailscale. **Do not expose it to the public internet.**
2. **鎖定畫面續播是利用 iPhone 瀏覽器目前的行為做的**，在 iPhone 16 Plus、iOS 27.2.1 實測可用。之後的 iOS 更新可能讓它失效。
   **Lock-screen playback relies on current iOS Safari behaviour** (tested on iPhone 16 Plus, iOS 27.2.1). A future iOS update may break it.
   想要穩定的背景播放，可以改用 iPhone App（見下一節）。
   For reliable background playback, use the iPhone app below.

## iPhone App

[course-shelf-ios](https://github.com/fredchu/course-shelf-ios)：連到你自己的課架伺服器的 iPhone 原生 App。用系統播放器，鎖定畫面、背景播放、AirPods 快轉倒轉都穩定；也有離線下載（單集、整章、整門課）、按住兩倍速、段落清單、書籤與備註。不在 App Store 上，要用 Xcode 自己裝。

[course-shelf-ios](https://github.com/fredchu/course-shelf-ios) is a native iPhone app for your own course-shelf server: system-player background and lock-screen playback, offline downloads (a lesson, a chapter or a whole course), hold for 2×, parts and notes. Not on the App Store; build it with Xcode.

## 快速開始 Quick start

需要 Docker（伺服器），以及 ffmpeg（產生範例片、同步工具用）。
Requires Docker for the server, and ffmpeg for the sample videos and the sync tool.

```bash
git clone https://github.com/fredchu/course-shelf.git
cd course-shelf
python3 scripts/make_sample.py      # 產生範例片到 ./media  / sample videos into ./media
docker compose up -d --build
python3 scripts/make_sample.py --seed http://127.0.0.1:8850 --seed-only  # 選用：灌入範例備註與學習卡 / optional: seed sample notes & card
```

打開 <http://127.0.0.1:8850>。
Open <http://127.0.0.1:8850>.

`compose.yml` 用 host 網路、只綁 `127.0.0.1:8850`（在 Linux 上測過；Mac、Windows 的 Docker Desktop 要先在設定裡打開 host 網路）。要從手機看，用 Tailscale 轉過來，例如在伺服器上：
The container uses host networking and binds only `127.0.0.1:8850` (tested on Linux; Docker Desktop on Mac/Windows needs host networking enabled in its settings). To reach it from your phone, forward it over Tailscale, e.g.:

```bash
tailscale serve --bg --https=8453 http://127.0.0.1:8850
```

iPhone 上用 Safari 打開，再「加入主畫面」。離線下載要從主畫面上的課架打開才能用。
On iPhone, open it in Safari and choose “Add to Home Screen”; offline downloads only work from the home-screen app.

### 不用 Docker Without Docker

```bash
cd web && npm ci && npm run build && cd ..
pip install -r server/requirements.txt
cd server && SHELF_DIR=../media/shelf COURSES_DIR=../media/courses SHELF_STATE=../state \
  uvicorn shelf.app:app --host 127.0.0.1 --port 8850
```

## 影片怎麼放 Folder layout

伺服器讀兩個資料夾，都只讀不寫：
The server reads two folders, read-only:

### 一、每支影片一個資料夾 One folder per video（`/shelf`）

```
shelf/
  talk-opening/
    meta.json     必要 required
    video.mp4     影片（或只有聲音時放 audio.m4a）/ video, or audio.m4a for audio-only
    sub.vtt       字幕，可省略 / subtitles, optional
    sound.m4a     純聲音檔，給手機背景播放用，可省略 / audio track for background play, optional
    parts.json    段落，可省略 / chapters, optional
```

`meta.json`：

```json
{
  "id": "talk-opening",
  "kind": "video",
  "title": "範例講座：開場",
  "course": "talks",
  "course_title": "講座",
  "sort": [1],
  "date": "2026-10-01",
  "duration": 75.0
}
```

- `id` 只能用英數字、底線、連字號。`id` may only contain letters, digits, `_` and `-`.
- `course` 相同的影片歸成同一門課，照 `sort` 排序。Videos sharing a `course` form one course, ordered by `sort`.
- `kind` 是 `video` 或 `audio`。`kind` is `video` or `audio`.

`parts.json`：`[{"start": 0, "title": "開場"}, {"start": 300, "title": "重點"}]`（`start` 是整數秒 / whole seconds）。

### 二、一門課一個資料夾 One folder per course（`/courses`）

適合買來的線上課程：用一份章節清單列出每一堂。預設認 `sat-` 開頭的資料夾，可以在設定檔改。
For purchased courses with a lesson list. By default folders starting with `sat-` are read; change it in the settings file.

```
courses/
  sat-範例課程/
    章節清單.md
    影片/1-1.mp4
    影片-小/1-1.mp4         小畫質版，可省略 / smaller copy, optional
    字幕/1-1.zh.vtt
    講義/1-1 課程講義.pdf
    聲音/1-1.m4a
    段落/1-1.json
```

`章節清單.md`（`00:00:00` 表示還沒上架，會跳過 / means “not released yet”, skipped）：

```markdown
## 第一章 開始
- 1-1 認識介面｜00:12:30
- 1-2 第一次播放｜00:00:00
```

## 設定檔 Settings

不給設定檔也能跑。要改書標顏色、課程分類或第二種排法的資料夾名，複製 `shelf.example.json` 成 `shelf.json`，再用 `SHELF_CONFIG` 指給伺服器（見 `compose.override.example.yml`）。只寫想改的項目就好。設定檔讀不到或有打錯的項目，伺服器會直接啟動失敗，不會默默改用預設。

Optional. Copy `shelf.example.json` to `shelf.json` and point `SHELF_CONFIG` at it (see `compose.override.example.yml`). Include only what you want to change. An unreadable file or an unknown key stops the server from starting.

- `labels`：指定某門課的書標顏色與字；沒列的課自動配色。Per-course label colour and character.
- `groups`：課程分類，順序就是首頁排序；`prefix`／`ids` 決定哪些課歸這類，`default` 收其他的課，`unit` 是單位字，可以按語言寫，例如 `{"zh-TW": "堂", "en": "lessons"}`。Course groups and their order on the home page; `unit` can be a per-language map.
- `chapter_layout`：第二種排法的前綴與各檔案位置（`{n}` 是堂號）；設成 `null` 就不讀。Paths for the per-course layout; `null` disables it.
  `prefix` 可填單一字串或字串陣列（例如 `["sat-", "class-"]`），課程名稱只移除匹配的前綴。`prefix` accepts a string or a list of strings; only the matching prefix is removed from the course title.

## 同步工具 Sync tool（選用 optional）

`sync/course_sync.py` 把一個雜亂的來源資料夾（例如下載下來的影片、字幕）整理成第一種排法：換殼成 mp4、字幕轉成 VTT、抽出純聲音檔、寫好 `meta.json`。iPhone 播不了的 VP9／AV1 會轉成 HEVC。

Turns a messy source folder into layout 1: remuxes to mp4, converts subtitles to VTT, extracts an audio track and writes `meta.json`. VP9/AV1 is transcoded to HEVC for iPhone.

```bash
python3 sync/course_sync.py --src ~/Videos/source --dest /path/to/shelf --dry-run
```

- `--dry-run`：只列出計畫不寫入。Plan only.
- `--courses DIR`：替第二種排法的課補純聲音檔。Also extract audio for layout-2 courses.
- `--config shelf.json`：跟伺服器同一份設定（用到 `chapter_layout`）。Same settings file as the server.
- `--rules rules.py`：自己的檔名規則，見 `sync/rules.example.py`。沒給時：名稱裡有日期的當「講座」；同名加 `-1`、`-2` 的資料夾歸成一門課。Your own filename rules; see `sync/rules.example.py`.

macOS 每天自動跑：改好 `deploy/course-sync.plist.example` 再用 `launchctl bootstrap` 安裝。
To run daily on macOS, edit `deploy/course-sync.plist.example` and install it with `launchctl bootstrap`.

## 備註、書籤與學習卡 Notes, bookmarks and learning cards

看課時可以一鍵加書籤（時間自動往前推 3 秒、不暫停播放、不中斷 iPhone 背景聲音）、補文字與伺服器截圖、離線新增後自動補送，並在「全部備註」頁依課程篩選、匯出 Markdown 壓縮檔或可列印 HTML。影片若匯入了學習卡，播放頁會依段落顯示題目、自動儲存作答並顯示批改。完整格式、匯出選項與介面見 [docs/notes-and-cards.md](docs/notes-and-cards.md)。

Drop a bookmark while watching (recorded 3 s earlier, without pausing or interrupting iPhone background audio), add text and server-side screenshots, edit offline with automatic sync, and filter or export from the All Notes page as a Markdown zip or printable HTML. Videos with a learning card show per-segment prompts, auto-saved answers, and grades on the watch page. See [docs/notes-and-cards.md](docs/notes-and-cards.md) for the full format, export options, and HTTP endpoints.

## 給 AI 助手 For AI agents

`skills/course-shelf` 是唯讀的 AI 助手技能：`SKILL.md` 告訴助手什麼時候、怎麼查，`bin/course-shelf` 只讀不寫，只需要 `sh` 和 `curl`，透過伺服器的唯讀介面 `/api/agent/` 讀取播放進度、字幕、影片書籤／備註與學習卡，不會改動進度、收藏或卡片。若要讓助手匯入學習卡或寫回批改，另外安裝寫入技能 `skills/course-shelf-cards`（透過獨立的 `/api/agent-write/` 介面）。

`skills/course-shelf` is a read-only Agent Skill (the folder format Claude Code and other agents load): `SKILL.md` tells the assistant when and how to look, and `bin/course-shelf` needs only `sh` and `curl`, reading playback position, subtitles, video bookmarks/notes, and learning cards via the read-only `/api/agent/` endpoints without changing anything. To let an assistant import learning cards or write grades, install the separate `skills/course-shelf-cards` skill, which writes via `/api/agent-write/`.

裝到 Claude Code ／ Install for Claude Code：

```sh
ln -s "$PWD/skills/course-shelf" ~/.claude/skills/course-shelf
ln -s "$PWD/skills/course-shelf-cards" ~/.claude/skills/course-shelf-cards   # 選用，寫入學習卡與批改 / optional, writes cards & grades
```

其他支援這種技能格式的助手：把同一個資料夾連到它們的技能目錄。／ Other agents that read Agent Skills: link the same folder into their skills directory.

在 `~/.config/course-shelf/agent.env`（或環境變數）寫伺服器在哪 ／ Tell it where your server is in `~/.config/course-shelf/agent.env` (or the environment variable)：

```
COURSE_SHELF_URL=https://shelf.example.ts.net   # 預設 default http://127.0.0.1:8850
```

⚠️ 這些網址跟網站一樣沒有登入，伺服器只該開在私人網路上。／ Like the rest of the site these endpoints have no login; keep the server on a private network.

## 開發 Development

```bash
cd server && python3 -m pytest      # 伺服器 server
python3 -m pytest sync              # 同步工具 sync tool
cd web && npm test                  # 前台 web
```

技術：FastAPI、SQLite、Vite、React、Video.js。
Built with FastAPI, SQLite, Vite, React and Video.js.

## 授權 License

[MIT](LICENSE)
