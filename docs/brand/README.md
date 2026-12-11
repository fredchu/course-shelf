# 課架 logo

- `logo-flow.jpg`：2026-12-11 用 Google Flow（flowcli，Nano Banana 3）畫的 4 張之一，2048×2048。另外 3 張沒有採用。
- 選這張的理由：「課」字最大、置中，縮到主畫面圖示仍認得出；借書卡從書袋抽出一半加紫色日期章，跟網站外觀一致。
- 由它切出 `web/public/` 的 icon-512／192／180、favicon-64、logo-96（左欄字標）。

提示詞：

> Generate exactly 4 different square app icon logos for a personal course-video library website named 課架 (Traditional Chinese, means 'course shelf'). Concept: an old library loan card pulled halfway out of its card pocket, with a purple rubber date stamp. Flat vector style, no gradients, no 3D, no text other than the single Traditional Chinese character 課 set in a bold Song/Ming serif typeface. Strict palette: deep bookshelf green #1F5B4A background, saturated manila yellow #E3BF5E card, ink black #1B1B1B, violet stamp ink #46308A. Bold simple shapes that stay readable at 60 pixels as an iPhone home-screen icon. Each of the 4 should vary the composition (card angle, stamp position, character placement).

# README 橫幅

- `banner.png`：2026-12-11 用 Google Flow（flowcli，Nano Banana 3，參考圖 `logo-flow.jpg`）畫 2 張選 1 張，1600×900。另一張收件盒上畫了假字，不用。
- 左側標題是事後用 Pillow 合成的：「課架」宋體 TC 粗體（macOS `Songti.ttc` 第 2 個）、`course-shelf` Courier New Bold。
- flowcli 這次在下載時卡住（等不到「在編輯器中開啟圖像」），改用 Playwright 接同一個無頭瀏覽器，從專案頁抓 `img[alt='顯示使用者圖像的圖塊']` 的前兩張。

提示詞：

> Generate exactly 2 different wide 16:9 banner illustrations for the GitHub README of an open-source, self-hosted course-video library app named 課架 ('course shelf'). Match the style of the attached logo: flat vector, no gradients, no 3D, bold simple shapes. Scene idea: a calm library bookshelf in deep bookshelf green #1F5B4A, a row of book spines with flat colour labels, a manila yellow #E3BF5E library loan card pulled halfway out of its card pocket with a violet #46308A rubber date stamp, plus a small laptop and a phone each showing a video play button, suggesting watching the same lesson across devices and offline. Ink black #1B1B1B outlines. Leave calm empty space on the left third for a title to be added later. Absolutely no text, letters or numbers anywhere in the image.
