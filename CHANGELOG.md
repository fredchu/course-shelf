# 更新紀錄 Changelog

## 未發布 Unreleased

- 修正：手機用耳機快轉、倒轉後，聲音和畫面常差零點幾秒。畫面開著時耳機跳轉改走畫面按鈕同一條路；一秒內的落差改成微調聲音速度慢慢追上。
  Fix: after skipping with headphones on a phone, sound and picture often drifted a few tenths of a second apart. With the screen on, headphone skips now take the same path as the on-screen buttons, and drifts under a second are closed by nudging the audio speed.
- 修正：上一項的速度微調在 iPhone 上讓聲音斷斷續續。現在落差要持續約一秒、超過 0.2 秒才調，一次落差只改兩次速度。
  Fix: the speed nudging above made audio choppy on iPhone. It now waits for a drift over 0.2 s lasting about a second, and changes speed only twice per drift.
- 修正：從背景切回來後，iPhone 影片一直追聲音、不停跳轉，聲音和畫面完全對不上。現在影片只往聲音的位置跳一次，跳完由聲音對齊影片。
  Fix: after returning from the background, the iPhone video kept seeking after the audio and never caught up. The video now seeks to the audio once, then the audio aligns to the video.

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
