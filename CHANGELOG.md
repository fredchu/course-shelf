# 更新紀錄 Changelog

## 未發布 Unreleased

- 撤回 0.3.0 的「背景切回來跳回原位」修正，以及之後幾次影音對齊的調整：在 iPhone 實機上讓聲音不停重跳、斷斷續續。聲音與畫面的對齊回到 0.2.0 的做法，AirPods 點兩下／三下保留。
  Reverted the 0.3.0 fix for jumping back after returning from the background, and the later audio/video alignment changes: on a real iPhone they made the audio re-seek constantly and stutter. Alignment is back to the 0.2.0 behaviour; the AirPods double/triple-press mapping stays.
- 修正手機倒轉、快轉時聲音先在新位置跑一段、再被拉回重播：影片跳轉中先把聲音靜音，跳好後對齊一次才開聲音。
  Fixed audio running ahead at the new position and then replaying when seeking on a phone: audio is muted while the video seeks and unmuted once both are aligned.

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
