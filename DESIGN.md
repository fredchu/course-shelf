---
name: 課架
description: 自用課程影片庫：每門課是一張圖書館借書卡，每看一次蓋一個紫色日期章
colors:
  green: "#1F5B4A"
  green-deep: "#174536"
  green-ink: "#D6E4DC"
  manila: "#E3BF5E"
  manila-deep: "#CFA746"
  manila-ink: "#3D2F0C"
  manila-line: "rgba(61, 47, 12, 0.28)"
  ground: "#F4F1EA"
  paper: "#FBF9F4"
  ink: "#1B1B1B"
  ink-soft: "#57524A"
  line: "rgba(27, 27, 27, 0.16)"
  violet: "#46308A"
  violet-on-dark: "#8E78D6"
  warn: "#6E1F14"
  screen: "#1C1D1F"
  label-brick: "#B23A2A"
  label-indigo: "#2B579A"
  label-ochre: "#A85A14"
  label-teal: "#17766E"
  label-plum: "#A23668"
  label-umber: "#6E5129"
  label-olive: "#5C6E22"
  label-slate: "#44526E"
typography:
  wordmark:
    fontFamily: "'Noto Serif TC', 'Songti TC', serif"
    fontSize: "34px"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "0.04em"
  display:
    fontFamily: "'Noto Serif TC', 'Songti TC', serif"
    fontSize: "32px"
    fontWeight: 900
    lineHeight: 1.25
  headline:
    fontFamily: "'Noto Serif TC', 'Songti TC', serif"
    fontSize: "30px"
    fontWeight: 900
    lineHeight: 1.25
  title:
    fontFamily: "'Noto Sans TC', -apple-system, 'PingFang TC', sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.3
  title-sm:
    fontFamily: "'Noto Sans TC', -apple-system, 'PingFang TC', sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1.4
  body:
    fontFamily: "'Noto Sans TC', -apple-system, 'PingFang TC', sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  body-sm:
    fontFamily: "'Noto Sans TC', -apple-system, 'PingFang TC', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.35
  label:
    fontFamily: "'Noto Sans TC', -apple-system, 'PingFang TC', sans-serif"
    fontSize: "12px"
    fontWeight: 500
  numeric:
    fontFamily: "'Courier Prime', ui-monospace, monospace"
    fontSize: "15px"
    fontWeight: 400
    letterSpacing: "0"
    fontFeature: "tnum"
  stamp:
    fontFamily: "'Courier Prime', ui-monospace, monospace"
    fontSize: "12.5px"
    fontWeight: 700
    lineHeight: 1.4
    letterSpacing: "0.02em"
rounded:
  xs: "2px"
  sm: "3px"
  md: "4px"
  card: "6px"
  icon: "10px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "28px"
  xxl: "32px"
  rail: "240px"
components:
  button-primary:
    backgroundColor: "{colors.green}"
    textColor: "#FFFFFF"
    typography: "{typography.body}"
    rounded: "{rounded.card}"
    padding: "0 18px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.green-deep}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.manila-ink}"
    rounded: "{rounded.card}"
    padding: "0 18px"
    height: "44px"
  button-icon:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    size: "40px"
  tag:
    textColor: "{colors.manila-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "4px 6px"
  call-number-label:
    textColor: "#FFFFFF"
    rounded: "{rounded.sm}"
    width: "30px"
    height: "24px"
  call-number-label-lg:
    textColor: "#FFFFFF"
    typography: "{typography.wordmark}"
    rounded: "{rounded.md}"
    size: "64px"
  date-stamp:
    textColor: "{colors.violet}"
    typography: "{typography.stamp}"
    rounded: "{rounded.md}"
    padding: "1px 6px"
  loan-card:
    backgroundColor: "{colors.manila}"
    textColor: "{colors.manila-ink}"
    rounded: "{rounded.card}"
    padding: "22px 24px 0"
  loan-card-pocket:
    backgroundColor: "{colors.manila-deep}"
    padding: "12px 24px"
  half-card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "14px 16px"
  rail:
    backgroundColor: "{colors.green}"
    textColor: "#FFFFFF"
    width: "{spacing.rail}"
    padding: "28px 20px 32px"
  rail-item-current:
    backgroundColor: "{colors.manila}"
    textColor: "{colors.manila-ink}"
    rounded: "{rounded.card}"
    padding: "9px 12px"
  meter:
    backgroundColor: "rgba(27, 27, 27, 0.12)"
    rounded: "{rounded.xs}"
    height: "4px"
---

# Design System: 課架

## Overview

**Creative North Star: "借書卡與日期章"**

課架是一座只屬於一個人的課程書架。每門課是一張圖書館借書卡，每看一次就在那一堂的欄位裡蓋一個略微歪斜的紫色日期章；打開首頁，上次那堂的借書卡從書袋抽出一半，等你按「繼續播放」。整個系統的材質是紙：深綠書架欄當外殼、牛皮紙黃的卡、米白的底、打字機印的數字、紫色印泥。它刻意遠離影音平台那種深色縮圖牆與紅色進度條，也要跟同一台機器上的「片架」（DVD 外盒側標）一眼分得出來。

密度屬於「操作型」：一個人反覆回來接著看，所以資訊直接攤開成表格欄位，而不是藏在卡片牆裡。借書卡的固定欄位（堂次、長度、觀看日期、狀態）在首頁、課程頁、播放頁共用同一套格線，讀者學一次就會。裝飾全部來自借書卡本身的構件：書袋缺口、索書號色貼、斷續的印泥邊、打字機數字；沒有漸層，也不靠陰影疊出層次。

**Key Characteristics:**
- 紙張世界：深綠書架欄、牛皮紙黃借書卡、米白底、打字黑
- 紫色是「看過／看到這裡」的印泥，不是通用強調色
- 標題用宋體粗字，數字與日期一律用打字機等寬字
- 借書卡欄位格線跨頁共用；手機上欄位重排但日期章不藏
- 平面材質，深度靠色塊與分隔線，不靠陰影

## Colors

一組借自圖書館實物的紙張色：書架綠、牛皮紙黃、米白、打字黑，加上一種紫色印泥。

### Primary
- **書架深綠** (green)：左側書架欄底色、主要動作按鈕、瀏覽器 theme-color 與網頁 app 狀態列。滑過時沉到 **書架暗綠** (green-deep)，也是書架欄內項目的滑過底色。
- **書架淡綠字** (green-ink)：書架欄上的次要文字（「課程」小標、手機裡的支數與容量）。

### Secondary
- **牛皮紙黃** (manila)：借書卡本體（接著看卡、課程整張卡、播放頁的卡）、書架欄目前所在頁、影片畫面上的播放圓鈕、倍速提示。它是「卡」的顏色，不是頁面底色。
- **書袋黃** (manila-deep)：書袋（卡片底部放按鈕的那一條）與課程頁「看到這裡」那一列的底色。
- **卡上墨** (manila-ink)：牛皮紙黃上的內文、欄位表頭、表頭下 1.5px 的粗線；**卡上格線** (manila-line) 是卡內各列之間的細線。

### Tertiary
- **日期章紫** (violet)：唯一表示「看過／看到這裡」的顏色。日期章、進度條填色、目前這一堂的標題、百分比、「看完」勾勾都用它。12-11 由原本較淺的紫加深，讓它印在牛皮紙黃上也達到 4.5:1。
- **暗底日期章紫** (violet-on-dark)：同一個紫在深色影片框上的提亮版，只用於影片畫面下方的進度條。

### Neutral
- **米白底** (ground)：整頁底色，也是網頁 app 的啟動底色。
- **紙白** (paper)：「看到一半」小卡、提示框、快捷鍵說明框、借閱表滑過列的底色。
- **打字黑** (ink)：主要文字、卡上的堂次大標題、借閱表表頭下的粗線。
- **鉛筆灰** (ink-soft)：次要文字（日期列、區塊右側計數、時間、未借閱）。
- **細線** (line)：紙白小卡的邊框、借閱表的列分隔線、圖示按鈕外框。
- **螢幕黑** (screen)：影片畫面與播放器舞台的底色，只出現在承載影片的框裡。
- **警示紅** (warn)：錯誤訊息、「無字幕」標籤、刪除按鈕的滑過狀態。

### 索書號色貼
八個平塗色，每門課固定一個，配一個白色漢字當索書號：**磚紅** (label-brick)、**靛藍** (label-indigo)、**赭黃** (label-ochre)、**青綠** (label-teal)、**梅紫** (label-plum)、**焦褐** (label-umber)、**橄欖** (label-olive)、**石板藍** (label-slate)。已知課程有指定色，新課程依課程 id 雜湊取色。每個色都壓到能放白字（白字對比皆 ≥ 5:1）。

### Named Rules
**The 印泥只有一種顏色 Rule.** 紫色只代表「看過／看到這裡」：日期章、進度、目前這一堂、看完。它同時是鍵盤焦點框、選取反白與提示框內連結的顏色，但絕不當按鈕底色、裝飾色塊或分類色。

**The 卡才是黃的 Rule.** 牛皮紙黃只屬於借書卡與「你在這裡」的標記（書架欄目前頁、播放圓鈕、倍速提示）。頁面底永遠是米白，小卡永遠是紙白。

### 深色模式
預設跟著系統；語言選單旁的「外觀」選單可固定成淺色或深色（存在這台裝置）。每個顏色在樣式裡寫成 `light-dark(淺色, 深色)`，只寫一次。

夜裡桌燈下的借書卡：不是把淺色反過來，是同一套材質換成晚上的光線。
- 頁面底換成溫暖的近黑 `#15130F`，小卡 `#1E1B16`，滑過浮起 `#26221B`；墨水換成帶黃的米色 `#ECE5D6`、次要字 `#ABA290`。
- 借書卡（manila 系列）換成深牛皮紙 `#2E2719`／`#3D3320`，卡上的字是牛皮紙黃 `#E2CB8C`；大片亮黃在晚上太刺眼。
- 「你在這裡」的小記號（書架欄名字與目前頁、播放圓鈕、倍速提示、收藏頁排法切換）改用 `manila-lit`，兩種模式都維持亮黃 `#E3BF5E`。
- 日期章紫調亮成 `#AE9CF0`（在深牛皮紙上 ≥ 5:1）；警示字 `#F09A86`。
- 書架欄深綠不變，所以手機狀態列顏色兩種模式一樣。選中分頁、按下的按鈕的記號色 `tab-mark`：淺色是深綠，深色改亮黃（深綠疊在深棕上看不見）。

## Typography

**Display Font:** Noto Serif TC 900（備援 Songti TC、serif）
**Body Font:** Noto Sans TC 400／500／700（備援 -apple-system、PingFang TC）
**Label/Mono Font:** Courier Prime 400／700（備援 ui-monospace），開 tabular-nums

**Character:** 宋體粗字像印在卡頭的書名，有份量又帶書卷氣；黑體負責所有介面文字；打字機等寬字讓時間、日期、集數像借書卡上用打字機打上去的記錄。三種字體都由 @fontsource 隨網站載入，不依賴系統字。

### Hierarchy
- **Wordmark**（900，34px，行高 1，字距 0.04em）：書架欄的「課架」字標，牛皮紙黃；手機頂欄縮為 24px。也用在 64px 大索書號色貼裡的那個字。
- **Display**（900，32px，1.25）：課程頁卡頭的課名；播放頁標題用 clamp(24px, 2.6vw, 34px)；手機 24px。
- **Headline**（900，30px，1.25）：接著看卡上的堂次大標；影片畫面下方片名帶用 clamp(22px, 2vw, 30px)；手機 24px。
- **Title**（700，19px，1.3）：區塊標題（接著看、看到一半、全部課程）。**Title-sm**（700，17px，1.4）是課程頁的章名。
- **Body**（400，15px，1.6）：預設內文、借閱表、按鈕文字（按鈕為 700）。**Body-sm**（14px）用在借書卡欄位、書架欄課程清單。
- **Label**（500，12px）：表格欄位表頭、標籤；區塊右側計數為 13px 鉛筆灰。
- **Numeric**：所有時間、日期、集數、百分比、容量，Courier Prime 等寬數字。
- **Stamp**（700，12.5px，1.4，字距 0.02em）：日期章上的「12-11」。

### Named Rules
**The 打字機數字 Rule.** 只要是數字、時間或日期，就用 Courier Prime 等寬數字，讓欄位上下對齊；中文單位（分、堂、支）跟著同一行。

**The 宋體只給書名 Rule.** 宋體 900 只用在字標、課名、堂次標題與索書號字；按鈕、導覽、表頭、說明一律黑體。

## Layout

桌面是兩欄外殼：左側固定 240px 深綠書架欄（黏在視窗頂、自己捲動），右側主區最寬 1240px，內距 24px／32px，區塊間距 28px。首頁第一屏是「影片畫面＋借書卡」並排（0.82fr：1fr，間距 24px），下面是「看到一半」小卡格（每張最小 230px，自動填滿，間距 16px），再下面是全寬的「全部課程」借閱表。播放頁是影片全寬，下方「借書卡＋340px 快捷鍵說明」兩欄。

借書卡欄位是全站共用的格線：堂次、長度（右對齊、等寬數字）、觀看日期（左側一條直線隔開），課程頁再加「狀態」。區塊標題一律左邊標題、右邊鉛筆灰計數，底線對齊。

斷點只有一個：900px 以下書架欄變成黏在頂部的橫向深綠欄（避開瀏海安全區），只留字標、「接著看」與「手機裡」，課程清單與容量隱藏；接著看改成畫面在上、卡在下接成一張；借書卡欄位改成兩行格線（標題、長度、狀態一行，日期章排到第二行，不藏）；借閱表隱藏進度條與「看完」欄；播放器貼齊螢幕左右邊。主要按鈕在手機上撐滿書袋寬度，觸控高度至少 44px。

### Named Rules
**The 同一張卡 Rule.** 任何列出堂次的地方都用同一套借書卡欄位（堂次／長度／觀看日期／狀態），不另做清單樣式。

## Elevation & Depth

平面紙張。層次靠色塊（米白底 → 紙白小卡 → 牛皮紙黃卡 → 書袋黃）與分隔線（細線、1.5px 粗表頭線）建立，不用陰影。box-shadow 只當「不佔位的邊框」使用：書架欄索書號色塊外的 1px 白色細圈、書架欄目前課程的 1px 牛皮紙黃內框。唯一的真陰影是浮在任意影片截圖上的播放圓鈕，讓它在亮暗不一的畫面上都看得到。

### Shadow Vocabulary
- **色塊細圈** (`box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35)`)：深綠欄上的索書號小色塊。
- **目前課程內框** (`box-shadow: inset 0 0 0 1px rgba(227, 191, 94, 0.6)`)：書架欄裡正在看的那門課。
- **浮在畫面上** (`box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35)`)：只給疊在影片截圖上的播放圓鈕。

### Named Rules
**The 平放的紙 Rule.** 卡片、表格、按鈕在靜止時都是平的；不疊陰影、不用漸層。只有壓在照片上的控制項可以有一層柔和陰影。

## Shapes

小圓角、方正的紙。容器與按鈕 6px；標籤、索書號色貼、鍵帽 3px；日期章與大索書號 4px；書架欄小色塊 2px；logo 圖 10px（手機 8px）。唯一的正圓是影片上的播放鈕。兩個借書卡專屬造形：書袋頂端正中的半月缺口（64×18px，牛皮紙黃，下緣 32px 圓角），表示卡是從這裡抽出來的；日期章依日期雜湊旋轉 −3.2° 到 +3.2°，同一天永遠同一個角度。

虛線是系統裡的「印出來的痕跡／安靜狀態」：日期章底邊斷續像印泥沒吃滿、「已存進手機」按鈕、「手機裡」標籤都用虛線框。

### Named Rules
**The 小圓角 Rule.** 容器圓角不超過 6px；除了播放鈕，不做膠囊形或大圓角卡。

## Components

### Buttons
厚實、像蓋在書袋上的按鈕，最少 44px 高。
- **Shape:** 6px 圓角，1.5px 透明框，內距左右 18px，字重 700、15px，圖示（Lucide，16px）在字前，間距 8px。
- **Primary:** 書架深綠底、白字（「繼續播放」「接著看：…」「下一堂」）。一張卡只有一個。
- **Hover / Focus:** 滑過沉到書架暗綠；按下往下 1px；過渡 120ms ease-out。焦點是 2px 日期章紫外框、外推 2px。
- **Ghost:** 透明底、1.5px 跟字同色的框（在卡上就是卡上墨），滑過鋪 6% 黑。用於「存進手機」「存到檔案」「講義」。已存好時變虛線框、不可點。下載中圖示旋轉（900ms）並顯示百分比。
- **Icon:** 40×40px，細線外框；刪除鈕滑過時框與圖示變警示紅。

### Chips
- **標籤：** 12px 700，1.5px 實線框、3px 圓角、內距 4px 6px，顏色跟所在的紙走（卡上用卡上墨）。用於「下一堂」「這一堂」「看到這裡」。
- **安靜標籤：** 虛線框、鉛筆灰、500 字重（「手機裡」）。**連結標籤：** 帶檔案圖示的「講義」，滑過變紫。**警示標籤：** 警示紅（「無字幕」）。

### Cards / Containers
- **借書卡：** 牛皮紙黃底、卡上墨字、6px 圓角、內距 22px 24px 0；卡頭是索書號色貼＋課名，下接宋體堂次標題、等寬時間與紫色百分比、欄位表，底部是書袋。
- **看到一半小卡：** 紙白底、1px 細線框、6px 圓角、內距 14px 16px；滑過框變書架深綠、底變純白（120ms）。內容：小色貼＋課名、兩行截斷的堂次標題、4px 紫色進度條、等寬時間與剩餘。
- **提示框：** 紙白底、細線框、內距 12px 16px，連結用紫色底線。
- **Shadow Strategy:** 全部平放，見 Elevation & Depth。

### Navigation
- **書架欄：** 深綠底、白字。字標（48px logo＋34px 宋體牛皮紙黃「課架」）在頂；主項目 16px 700，內距 9px 12px，滑過鋪書架暗綠，目前頁是牛皮紙黃底、卡上墨字。「手機裡」右側用等寬字顯示支數與容量。下方「課程」清單每列是 12px 索書號小色塊＋課名（14px），目前課程有牛皮紙黃 1px 內框。
- **手機：** 變成頂部橫欄，字標縮小，只留「接著看」與「手機裡」，課程清單隱藏。

### 日期章 (Signature Component)
不填底的紫色印泥框：2px 日期章紫邊、底邊虛線、4px 圓角、內距 1px 6px、Courier Prime 700 12.5px，不透明（印在深黃列上也要 4.5:1），依日期旋轉。每列最多顯示最近 3 個，更早的用「＋N」紫色等寬字表示。今天第一次看到新章時「蓋下去」一次：從 1.6 倍、模糊、透明縮回原樣，180ms，cubic-bezier(0.16, 1, 0.3, 1)；之後回到頁面就是蓋好的；減少動態設定時直接出現。

### 借書卡欄位與書袋 (Signature Component)
欄位表頭 12px 500 卡上墨、下接 1.5px 卡上墨粗線，各列 1px 卡上格線，「觀看日期」欄左側一條直線。目前這一堂的標題變紫、700；課程頁的目前列鋪書袋黃，看完的列標題退成 400 卡上墨。書袋是卡底的書袋黃長條，左右撐到卡邊，左邊放剩餘時間或字幕狀態，右邊放按鈕，頂端正中有半月缺口。

### 索書號色貼
平塗色塊＋一個白色漢字（13px 700），30×24px、3px 圓角；小號 22×20px；課程頁卡頭大號 64×64px、宋體 900 34px、4px 圓角。

### 進度條
4px 高、12% 黑底、2px 圓角，日期章紫填色。影片畫面下的版本 5px、20% 白底、暗底日期章紫填色。

## Do's and Don'ts

### Do:
- **Do** 把每次觀看記成日期章：日期章紫、底邊虛線、依日期旋轉 −3.2° 到 +3.2°，同一天永遠同一個角度。
- **Do** 所有數字、時間、日期用 Courier Prime 等寬數字（tabular-nums）。
- **Do** 任何列出堂次的地方沿用借書卡欄位：堂次／長度（右對齊）／觀看日期（左側直線隔開）／狀態。
- **Do** 每門課配一個固定的索書號色貼（八色之一＋一個白字），在書架欄、借閱表、小卡、卡頭都用同一個。
- **Do** 一張卡只放一個書架深綠主要按鈕，其他動作用透明框按鈕；觸控高度至少 44px。
- **Do** 確認文字在它實際的底色上達到 4.5:1，包括書袋黃列與疊了透明度之後的日期章。
- **Do** 在深色影片框上改用暗底日期章紫 (violet-on-dark)。

### Don't:
- **Don't** 做影音平台的深色縮圖牆，也不要用紅色進度條；進度一律是日期章紫。
- **Don't** 把紫色當按鈕底色、分類色或裝飾色塊；它只代表「看過／看到這裡」與焦點。
- **Don't** 用漸層或疊多層陰影做層次；只有壓在影片截圖上的控制項可以有一層柔和陰影。
- **Don't** 把頁面底色換成牛皮紙黃；黃色只屬於借書卡與「你在這裡」的標記。
- **Don't** 沿用片架的 DVD 外盒側標視覺。
- **Don't** 用超過 6px 的容器圓角或膠囊形按鈕。
- **Don't** 用淺於 #6E1F14 的紅色當黃底上的警示小字（舊的 #A23A2A 只有 3.74:1）。
