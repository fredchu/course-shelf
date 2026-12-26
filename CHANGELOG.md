# 更新紀錄 Changelog

## 未發布 Unreleased

### 修正 Fixes

- 同步工具挑字幕時，定稿（`_2c_final`）一律先於原始聽寫：資料夾只有一支影片時，就算定稿檔名跟影片不同名也會先用定稿。
  The sync tool now always prefers final subtitles (`_2c_final`) over the raw transcript: in a single-video folder, the final file is used even when its name does not match the video's.

## 0.7.0 - 2026-12-13

### 新增 Features

- 深色模式：跟著系統的淺色／深色設定自動切換。借書卡換成深牛皮紙色、墨水換成米色、日期章紫調亮，書架欄維持深綠；所有文字對比都在 5:1 以上。
  Dark mode that follows the system setting: loan cards turn dark kraft, ink turns cream, date stamps brighten, and the green shelf rail stays; all text contrast is at least 5:1.
- 語言選單旁加「外觀」選單：跟著系統／淺色／深色，選擇記在這台裝置，重新打開時第一個畫面就是選好的顏色。
  An Appearance menu next to the language menu (System / Light / Dark), remembered on this device and applied before the first paint.

### 修正 Fixes

- 手機英文介面頂端只留書本圖示，五顆分頁鈕不再被擠出畫面；章節清單「目前這段」拿掉左側粗線，只靠底色與粗體標示。
  On phones in English the header keeps only the book icon so all five tabs fit; the current chapter drops its thick left stripe and is marked by background and bold text.

## 0.6.0 - 2026-12-12

### 新增 Features

- 播放頁加入書籤鈕（播放器下方的「書籤」鈕、電腦快捷鍵 `B`；全螢幕與劇院模式在控制列），按下自動往前推 3 秒記錄，不暫停影片也不中斷背景播放，4 秒內可復原。
  Bookmark button on the watch page (labelled button below the player, `B` on desktop, player controls in fullscreen and theater mode) that records 3 s earlier without pausing playback or interrupting background audio, with a 4-second Undo.
- 播放頁備註面板：可編輯文字、時間改成現在、套用整段、刪除，並可由伺服器用 `ffmpeg` 從原始影片擷取該秒截圖。
  Notes panel on the watch page with editing, set-time-to-now, apply-to-whole-part, deletion, and server-side `ffmpeg` screenshots from the original video.
- 備註與學習卡作答採本機優先與離線排隊補送，頂部顯示「N 則未同步」，被伺服器拒絕的項目不會靜默丟棄。
  Offline-first storage and sync queue for notes and card answers with an unsynced count in the header; server-rejected items stay on the device instead of being dropped.
- 新增「全部備註」頁（`/notes`），跨影片列出最新備註，支援依課程篩選。
  New All Notes page (`/notes`) listing notes across all videos (newest first) with a course filter.
- 備註匯出支援整門課或全部，提供 Markdown 壓縮檔（含 `shots/`）與圖片內嵌的可列印單檔 HTML；「附字幕原文」預設關閉，並可選擇附上學習卡。
  Export notes for a whole course or everything as a Markdown zip (with `shots/`) or a printable single-file HTML with embedded images; attaching subtitles is off by default, with an option to include learning cards.
- 學習卡支援通用 JSON 格式（`course-shelf-card/1`），播放頁依段落顯示題目、自動儲存作答並顯示批改；詳見 [docs/notes-and-cards.md](docs/notes-and-cards.md)。
  Learning cards using a generic JSON format (`course-shelf-card/1`) with per-segment prompts, auto-saved answers, and grades shown on the watch page; see [docs/notes-and-cards.md](docs/notes-and-cards.md).
- 唯讀助手技能 `skills/course-shelf` 新增讀取影片書籤、備註、截圖與學習卡指令；另新增寫入技能 `skills/course-shelf-cards`，透過 `/api/agent-write/` 匯入卡片與寫回批改。
  The read-only `skills/course-shelf` skill now reads video bookmarks, notes, screenshots, and cards; a new `skills/course-shelf-cards` skill imports cards and writes grades via `/api/agent-write/`.

### 修正 Fixes

- 書籤可以「復原」：按下後播放器左上角的提示留 4 秒，旁邊有「復原」鈕。書籤鈕平常只留播放器下方有字的大鈕（電腦版也是），全螢幕和劇院模式才用控制列上的小鈕，不再同時出現兩顆。學習卡「載入中」和「拿不到」分開說。備註頁改成標題列一顆「全部匯出」加每門課一顆，不再每支影片各一顆；伺服器匯出多了 `all=1`。
  Bookmarks can be undone from the 4-second notice. The labelled bookmark button under the player is now the only one outside fullscreen and theater mode (desktop included). The learning card tells "loading" apart from "unavailable". The notes page has one "Export all" button plus one per course instead of one per video; the export API accepts `all=1`.
- 介面審查後的修正：備註頁點時間會從那一刻開始播；學習卡把題目和作答框放在最前面，碰過卡就固定在那一段，影片播到下一段只出一行「換過去」；「備註」分頁標示幾則；備註按鈕改名為「時間改成現在」「套用整段」並改成較輕的文字鈕；黃卡上的灰字改深色以符合對比標準；備註頁失聯備註的刪除鈕補上樣式。
  Fixes from the UI review: times on the notes page now start playback at that moment; the learning card puts questions and the answer box first, stays on the segment you touched and only offers a "switch" line when the video moves on; the Notes tab shows a count; note actions are renamed and lighter; grey text on manila cards now meets contrast; delete buttons for orphaned notes on the notes page are styled.
- iPhone 倒轉後畫面有時停在同一格不動，聲音和字幕照走（實機重現，H.264、HEVC 都會）：現在連續 2 秒沒畫出新畫面，就自動讓影片原地重跳，還不行就讓影片停一下再播，聲音不受影響。背景播放紀錄也會記下每秒畫出幾格。
  On iPhone the picture sometimes froze on one frame after rewinding while sound and subtitles kept going (reproduced on device with both H.264 and HEVC). If no new frame is shown for 2 seconds, the video now re-seeks in place, then pauses and resumes it if needed, without touching the sound. The background-play log also records frames shown per second.
- 手機一打開播放頁就按播放，聲音先從續播點出來，接著又被拉回影片開頭，等畫面跳到續播點才再跳回去：影片在 0 秒開始播時，聲音被拉去對齊 0 秒。現在等到續播跳轉之前，都不讓 0 秒的影片拉動聲音。
  Pressing play right after opening a video on a phone started the sound at the resume point, then pulled it back to the start, then forward again once the picture reached the resume point: the video starting at 0 s pulled the audio along. Until the resume seek happens, the video at 0 s no longer moves the audio.
- 手機剛開始播時影片要等十幾秒才載好，畫面跳到續播點後聲音被拉回去重播，之後一直慢畫面約 0.25 秒：現在畫面往前追聲音；平常差超過 0.2 秒（原本 0.5 秒）就讓畫面追聲音，不再移動聲音。畫面跳好後要等播穩 1 秒再量差多少，並用量到的差修正下次要跳到聲音前面多少（記在這支手機上）；自動校正一分鐘最多三次，畫面不會一直斷斷續續地追。
  On phones, when the video took over ten seconds to load, the sound was pulled back and replayed once the picture reached the resume point, then stayed about 0.25 s behind. The picture now catches up with the sound, and any gap over 0.2 s (was 0.5 s) is fixed by moving the picture, not the sound. The gap is measured one second after the picture has settled, and that measurement corrects how far ahead of the sound the picture jumps next time (remembered on the device); automatic correction runs at most three times a minute, so the picture no longer stutters chasing the sound.

- 手機第一次打開播放頁時，聲音從頭播、畫面在續播點，之後怎麼調都對不回來：聲音還沒載到長度就先設了位置。現在等聲音載到長度才跳過去。
  On a phone's first open of the watch page, the sound played from the start while the picture was at the resume point and never lined up: the audio position was set before the audio had loaded its duration. The audio now jumps once its duration is known.
- 手機上快轉、倒轉或拖進度條後，畫面會停住一陣子才追上聲音：影片先跳到同一點，跳好再追聲音，等於跳兩次。現在影片直接跳到聲音播穩時會到的位置，只跳一次。
  On phones, after skipping or dragging the progress bar the picture froze for a while before catching up with the sound, because the video seeked to the same point and then chased the sound, seeking twice. The video now seeks once, straight to where the sound will be when it settles.

## 0.5.0 - 2026-12-12

### 新增 Features

- 播放頁的「背景播放紀錄」打開時，紀錄也會送回伺服器（`/api/bglog`，留最新 5000 行），並每秒記一次聲音和影片差幾秒：在外面測完回家再讀，不必接線。
  When the watch page's background-play log is on, it is also sent to the server (`/api/bglog`, newest 5,000 lines kept), with the audio/video gap recorded every second, so a test done away from home can be read later without a cable.

### 修正 Fixes

- 手機第一次按播放時聲音晚約 0.4 秒才出來：聲音預載的是檔案開頭。現在影片跳到續播點時，聲音也先跳過去預載。
  On phones, sound came about 0.4 s late on the first play because the audio preloaded the start of the file. The audio now jumps to the resume point with the video and preloads there.
- 手機一打開播放頁就馬上按播放，會先聽到影片開頭幾秒才跳到續播點：影片還沒套上續播點時，聲音從 0 秒開始播。現在聲音直接從續播點播，畫面再追過來。
  Pressing play right after opening a video on a phone first played a few seconds from the very start before jumping to the resume point, because the audio started at 0 s before the video had applied it. The audio now starts at the resume point and the picture catches up.

## 0.4.0 - 2026-12-12

### 新增 Features

- 給 AI 助手的唯讀介面 `/api/agent/`（看到哪與前後字幕、整支或單段字幕、影片資訊、找影片、整門課）與技能 `skills/course-shelf`。
  A read-only API for AI agents under `/api/agent/` (current position with surrounding subtitles, whole-video or per-part subtitles, video details, search, whole course) and the agent skill `skills/course-shelf`.
- 有段落的影片，只要工具列出現（播放或暫停都算），進度條目前位置上方就會標出所在段落的標題；滑過或拖動進度條時讓給原本的預覽，手機上排在時間上面。
  For videos with parts, whenever the controls are showing (playing or paused), the current part's title is shown above the progress bar at the playhead. It gives way to the hover preview while pointing at or dragging the bar, and sits above the time on phones.
- 電腦的劇院模式和全螢幕時，段落標籤的字放大（視窗越寬越大，最大 24 像素）。
  In theater mode and fullscreen on desktop, the part label uses a larger font that scales with the window, up to 24px.

### 修正 Fixes

- iPhone 上頁面開著時 AirPods 切換過來，之後播放時工具列就一直不收：瀏覽器把影片誤標成「連線投放中」，播放器因此一直顯示工具列。現在「連線中但其實沒有無線播放」會當成沒在投放。
  On iPhone, after AirPods switched over while the page was open, the controls never hid during playback: the browser wrongly marked the video as "connecting" to a remote target, which keeps the controls up. A "connecting" state with no wireless playback is now treated as disconnected.
- iPhone 上鎖定畫面後聲音常常停掉：按播放時影片還沒靜音就開始播，iPhone 把剛起步的背景聲音中止了，背景聲音因此從沒播起來。現在先把影片靜音再叫背景聲音播，聲音檔也在進頁面時就先載入。
  On iPhone, sound often stopped once the screen locked: the video started playing unmuted and iOS aborted the background audio that had just started, so it never played. The video is now muted before the background audio starts, and the audio file is loaded as soon as the page opens.

## 0.3.2 - 2026-12-11

### 修正 Fixes

- 手機倒轉反應比快轉慢很多：有小檔就播小檔（手機、電腦都一樣），資料量約四分之一。
  Rewinding on a phone was much slower than skipping ahead: the small file is now played whenever it exists (phone and desktop), about a quarter of the data.
- 跳轉時聲音先到新位置播，影片跳好後再往前追上聲音，聲音不再被拉回重播。追的提前量取最近三次最短的耗時，最多追三次。
  When seeking, audio plays at the new position right away and the video catches up to it, so audio is no longer pulled back and replayed. The catch-up lead uses the shortest of the last three catch-up times, up to three tries.
- 影音自動對齊加上冷卻與跳轉中保護，不會無限重跳。
  Automatic audio/video re-alignment now has a cooldown and skips while either side is seeking, so it can no longer re-seek endlessly.

## 0.3.1 - 2026-12-11

### 修正 Fixes

- iPhone 上聲音不停重跳、斷斷續續、跟不上畫面：0.3.0 的「背景切回來」修正會讓聲音和影片互相追趕。改成切回來時影片直接跳到聲音的位置，只跳一次。
  On iPhone the audio kept re-seeking, stuttered and fell behind the picture: the 0.3.0 background-return fix made audio and video chase each other. Returning now moves the video to the audio position once.
- 手機倒轉、快轉時，聲音會先在新位置跑一段、再被拉回重播：影片跳轉中先把聲音靜音，跳好後對齊一次才開聲音。
  When seeking on a phone, audio ran ahead at the new position and then replayed: audio is now muted while the video seeks and unmuted once both are aligned.

## 0.3.0 - 2026-12-11

### 新功能 Features

- AirPods 點兩下快轉 30 秒、點三下倒轉 15 秒；鎖定畫面的按鈕也一樣。
  AirPods double-press skips ahead 30 s and triple-press goes back 15 s; the lock-screen buttons match.

### 修正 Fixes

- iPhone 在背景聽完一段再切回來，會跳回進入背景的位置。
  On iPhone, returning to the app after listening in the background jumped back to where it went into the background.

## 0.2.0 - 2026-12-11

### 新功能 Features

- 介面有繁體中文與英文兩種。預設跟著瀏覽器語言，也可以在左欄（手機在首頁最下面）的選單切換，選了會記在這台裝置。
  The UI is available in Traditional Chinese and English. It follows the browser language by default and can be switched from the menu at the bottom of the sidebar (bottom of the home page on phones); the choice is remembered on that device.
- 語言集中在一份清單，加一種語言只要多一個字典檔；字典少一句或多一句，編譯就會失敗。見 [docs/i18n.md](docs/i18n.md)。
  Languages live in one registry; adding one takes a single dictionary file, and the build fails if any entry is missing. See [docs/i18n.md](docs/i18n.md).
- 設定檔的單位字可以按語言寫，例如 `{"zh-TW": "堂", "en": "lessons"}`；舊的字串寫法照樣能用。
  Group units in `shelf.json` can be per-language maps such as `{"zh-TW": "堂", "en": "lessons"}`; plain strings still work.

### 其他 Other

- 伺服器的錯誤訊息改成英文。Server error messages are now in English.

## 0.1.0 - 2026-12-11

第一版公開。Initial public release.
