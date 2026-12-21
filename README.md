# 詐賭巫師 Online

2–4 人瀏覽器連線桌遊：秘密下注鬥士，輪流施法暗中操盤，三場後比金幣。線上版：https://ws.yanchen.app

瀏覽器（React）⇄ WebSocket `/ws/<房號>` ⇄ Cloudflare Worker ⇄ Durable Object `GameRoom`（每房一個，SQLite 保存狀態）

![四人牌桌：自己在下，對手在左、上、右](docs/images/immersive-betting-1440.png)

| 拖牌時對手看到牌背移動 | 施法後鬥士咒語區 | 玩家咒語區 | 手機寬度二人局 |
|---|---|---|---|
| ![拖牌提示](docs/images/table-drag-hint.png) | ![施法](docs/images/table-casting.png) | ![玩家咒語](docs/images/player-spells.png) | ![手機](docs/images/mobile-table.png) |

## 影片

播放頁：https://html.yanchen.app/cheaty-mages-videos/

| 影片 | 長度 | 內容 |
|---|---|---|
| [宣傳片](https://ws.yanchen.app/media/cheaty-mages-promo.mp4) | 53 秒 | 正式站真實對局剪輯，片頭片尾卡與字幕 |
| [驗收片](https://ws.yanchen.app/media/cheaty-mages-acceptance.mp4) | 1 分 48 秒 | 正式站雙視角：大廳登入 → 同桌 → 三場 → 最終排名，第 2 場起 1.5× 快轉 |

重錄：

1. `VDD_MODE=acceptance VDD_OUT=vdd-out/run1 VDD_ACCOUNTS=<大廳帳號 JSON> npx playwright test -c scripts/vdd/vdd.config.ts`（宣傳片用 `VDD_MODE=promo`）
2. `node scripts/vdd/compose-acceptance.mjs vdd-out/run1 vdd-out/run1/acceptance.mp4`，或 `node scripts/vdd/compose-promo.mjs vdd-out/run1 vdd-out/run1/promo.mp4`（需 PATH 上有 ffmpeg）

錄影時帳號欄位遮蓋；`vdd-out/` 不進 git。

## 規則來源與限制

- 規則依 [AEG 英文規則書](https://tesera.ru/images/items/330114/CM-Rulebook.pdf)，細節與待查事項見 `cheaty-mages-spec.md`。
- **牌表為原創試作**（`src/shared/cards.ts`）：張數與原版相同（咒語 72／鬥士 10／裁判 8），但名稱、數值與文字並非原版。英文規則書第 17–18 頁只對部分卡牌做規則補充，沒有逐卡名稱、張數與數值；第 19 頁載明「© 2013 Alderac Entertainment Group … All rights reserved」。原版逐卡資料與素材授權均未取得。
- 2 人局標示為實驗模式。

## 本機執行

1. `npm ci`（npm 11.6.2 會因 `@types/node` 的 peer 版本失敗；改用 `npx -y npm@11.19.1 ci`）
2. `npm run build`
3. `npm run serve:local`，開啟 http://127.0.0.1:8787

## 測試

| 指令 | 內容 |
|---|---|
| `npm run typecheck` | 前端與 Worker 兩份 tsconfig |
| `npm test` | 規則引擎與房間協定（vitest） |
| `npm run e2e` | 自動 build 並啟動本機 wrangler dev，跑四人完整局、三人窺視／多咒語／裁判目標局、手機寬度二人局、二人鍵盤／觸控局、電腦玩家局、桌邊擺設、牌面詳情、已打出咒語詳情、沉浸式牌桌四種視窗、首頁與每場結算、全員退場結算畫面、動畫與音效偏好 |
| `E2E_BASE_URL=https://ws.yanchen.app npm run e2e` | 同一組 E2E 打線上站 |
| `npx vitest run tests/rule-matrix.test.ts tests/selfplay.test.ts` | 規則矩陣、步驟不變量、bot 自對打代理指標；`SELFPLAY_REPORT=<檔案>` 另輸出指標 JSON |
| `LIVE_ACCOUNTS_FILE=<大廳帳號 JSON> node scripts/live-play.mjs --out <資料夾> [--engines chromium,firefox,webkit]` | 正式站：從 game.yanchen.app 大廳卡片進入，每個引擎打一局線上局（1440 建房、390 加入、加一台電腦）與一局電腦局到最終排名；記 console、失敗請求、白畫面、390 溢出，截圖遮帳號，輸出 `report.json` |

## 部署

| 項目 | 設定 |
|---|---|
| 網域 | `ws.yanchen.app`，Worker custom domain（`wrangler.toml`） |
| CI | `.github/workflows/ci.yml`：PR 與 push main 跑 typecheck、test、build、E2E |
| CD | `.github/workflows/deploy.yml`：main 的 CI 成功後 `npm run deploy`，再對線上站跑 health 與 E2E |
| Secrets | `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID` |

手動部署：`CLOUDFLARE_API_TOKEN=<token> npm run deploy`

## 遊戲王大廳帳號

可選：玩家可用遊戲王大廳（game.yanchen.app）帳號入座；不登入仍以暱稱遊玩。

```
大廳 session cookie → SDK 取 5 分鐘 ES256 票證（aud=cheaty-mages）→ WebSocket join 帶票證 → GameRoom 以大廳 JWKS 驗章、驗 iss/aud/exp → 以帳號名稱入座並回傳 identity
```

| 項目 | 設定 |
|---|---|
| 大廳來源 | `wrangler.toml` 的 `LOBBY_ORIGIN`（伺服器驗 iss、抓 JWKS）；前端 build 時 `VITE_LOBBY_ORIGIN`，預設 `https://game.yanchen.app` |
| 驗證 API | `GET /api/lobby/me`，`Authorization: Bearer <票證>` → `{user, issuer}` 或 401 |
| 本機實測 | 大廳 `npm run dev`（8787）；本專案 `VITE_LOBBY_ORIGIN=http://localhost:8787 npx vite build`、`npx wrangler dev --port 8788 --local --var LOBBY_ORIGIN:http://localhost:8787`；`node scripts/lobby-sso-roundtrip.mjs` |

實測紀錄與截圖：`docs/lobby-sso.md`。

## 程式位置

| 路徑 | 內容 |
|---|---|
| `src/shared/engine.ts` | 規則引擎（純函式） |
| `src/shared/view.ts` | 依座位產生各自可見的狀態，隱藏他人下注號碼與覆蓋牌 |
| `src/server/room.ts` | 房間協定：入座、重連、重送去重、拖牌提示轉送、電腦玩家排程 |
| `src/shared/bot.ts` | 電腦玩家決策：只讀自己座位的可見視圖，輸出合法行動 |
| `src/server/worker.ts` | Worker 路由與 Durable Object `GameRoom`（SQLite 保存、無連線 24 小時後清除） |
| `src/server/lobby-auth.ts` | 驗大廳 ES256 票證（JWKS 快取 10 分鐘） |
| `src/client/lobbyAccount.ts`、`components/AccountBar.tsx` | 載入大廳 SDK、向伺服器確認身分、登入／登出列 |
| `src/client/` | React 介面 |
| `tests/` | 單元測試 |
| `e2e/` | Playwright 多連線測試（`game.e2e.ts` 四人局、`three.e2e.ts` 三人窺視與多咒語、`phases.e2e.ts` 各階段斷線與鍵盤觸控、`ai.e2e.ts` 電腦玩家、`props.e2e.ts` 插畫與桌邊擺設、`card-detail.e2e.ts` 牌面詳情、`placed-detail.e2e.ts` 已打出咒語詳情、`immersive.e2e.ts` 沉浸式牌桌版面、`settlement.e2e.ts` 首頁與每場結算、`all-ejected.e2e.ts` 全員退場結算畫面、`prefs.e2e.ts` 動畫與音效偏好） |
| `public/art/` | 原創插畫 WebP（`fighters/`、`judges/`、`spells/` 依卡牌 id 命名，`back`、`felt`、`table`、`props/`、`avatars/`） |

## 驗收狀態（對照 `cheaty-mages-spec.md` 第 6 節）

| # | 條件 | 狀態 | 證據 |
|---|---|---|---|
| 1 | 四人座位左上右、2–4 人開局、第五人拒絕 | ✅ | E2E 四瀏覽器座位與座標斷言；`tests/engine.test.ts` 2/3/4 人開局 |
| 2 | 匿名拖牌提示、下注只公開數量、手牌上限 8 | ✅ | E2E 檢查其他玩家畫面與 WebSocket frames；單元測試 |
| 3 | 下注順序、未全員下注不得施法、賠率 | ✅ | 單元測試 |
| 4 | 非法行動拒絕、重送只生效一次、第三場付費禁咒 | ✅ | 單元測試 |
| 5 | 窺視與重連只得到自己有權看的資訊 | ✅ | 單元測試；`e2e/three.e2e.ts` 三瀏覽器：窺視者畫面列出該鬥士覆蓋牌名（該局施放者沒有可合法施放的賦予咒語時，例如裁判「坦率仲裁」禁止賦予，改驗「沒有覆蓋牌」並在測試報告加註），另兩人畫面無窺視結果、收到的 state 皆無 `myPeeks`，截圖 `three-peek.png` |
| 6 | PASS、翻牌、魔力邊界、解除、退場、平手、排名 | ✅ | 單元測試（固定牌組）；`e2e/three.e2e.ts` 每次 PASS 後三人畫面皆顯示 PASS，全員 PASS 後最新 state 無覆蓋牌，截圖 `three-reveal.png`、`three-ranking.png` |
| 7 | 下注、施法、結算時各斷線重連 | ✅ | `e2e/game.e2e.ts` 施法階段關分頁重開與 reload；`e2e/phases.e2e.ts` 下注階段（選號未確認即斷線、確認後 reload）與結算後補牌階段斷線，重開回原座位、手牌數與可行動按鈕不變 |
| 8 | 真實瀏覽器完整局截圖、長暱稱、小螢幕、觸控與鍵盤、二人試玩 | ⚠️ 部分 | 完整局、長暱稱、390px 寬已截圖；`e2e/phases.e2e.ts` 一位玩家全程鍵盤（聚焦＋Enter 選牌、選目標、確認）、一位玩家全程觸控（Chromium `hasTouch` 與 CDP 觸控事件拖牌、tap）跑完二人局；拖牌落點取目標區域在畫面上 `elementFromPoint` 命中該區域的點，不取元素框中心（框中心可能捲到頂部固定標題列底下）。觸控為模擬，未在實體手機驗；二人局未經真人試玩 |
| 9 | 號碼卡對齊鬥士、多張咒語可辨識、玩家咒語區 | ✅ | 鬥士多張咒語見 `table-casting.png`；`e2e/three.e2e.ts` 兩張咒語疊在同一鬥士（有可施放的賦予咒語時優先用賦予咒語，`three-multi.png`）並施放一張到裁判；玩家咒語區見 `player-spells.png`，由 `e2e/phases.e2e.ts` 把玩家咒語施放到對手後在對手畫面截圖 |
| 10 | 電腦玩家大廳：房主才能加減、滿 4 席、需真人且準備、真人離座清除 | ✅ | `tests/bot.test.ts`、`tests/room.test.ts`；`e2e/ai.e2e.ts` 等候室案例，截圖 `ai-lobby.png` |
| 11 | 電腦玩家對局：1+1、2+1、1+3 打完三場；行動皆被引擎接受；只讀自身視圖 | ✅ | `e2e/ai.e2e.ts` 三種組合打到排名；`tests/bot.test.ts` 200 局種子自動對打零拒絕、改動他人隱藏資料決策不變。策略強度見第 23 項 |
| 12 | 電腦玩家呈現與保密：思考中與拿牌提示、訊息不含電腦隱藏資料、真人斷線暫停 | ✅ | `e2e/ai.e2e.ts` 檢查 state／drag frames 鍵名、截圖 `ai-table-thinking.png`、`ai-table-dragging.png`、`ai-paused.png`；`tests/room.test.ts` |
| 13 | 全員鬥士退場不計入場次（尊上裁定的產品規則），後續照常進行 | ✅ | `tests/engine.test.ts`：第 1 場與第 3 場全員退場後場次不變、第 3 場不結束遊戲，下一場換新鬥士與裁判、下注與 PASS 重置，連續兩次後一般結算的第 3 場正常結束；`tests/room.test.ts`：新房間預設 `allEjectedCountsAsRound: false`；畫面結果顯示「不計場次」 |
| 14 | 原創插畫（鬥士 10、裁判 8、咒語 20 種、卡背、桌面、桌景）與可點擊桌邊擺設，卡片尺寸不變、只在本機作用 | ✅ | `e2e/props.e2e.ts`：插畫全部載入、號碼卡與鬥士卡等尺寸且為 88:124；油燈／水晶／規則書以鍵盤（Enter、Space、Tab、Escape）與觸控（`hasTouch` tap）操作；發聲 3 次、靜音後 0 次；減少動畫時水晶動畫為 none；操作期間 WebSocket 送出 0 筆、另一位玩家畫面不變。截圖 `props-desktop.png`、`props-mobile.png`。插畫為 Codex 生成之原創圖，非原版素材 |
| 15 | 牌面詳情：鬥士與手牌右上角「i」開啟完整牌面，長能力文字在手機可完整閱讀；觸控與鍵盤可開關，關閉後不選牌、不出牌、不送連線訊息 | ✅ | `e2e/card-detail.e2e.ts`：390×844（`hasTouch`）挑能力最長的鬥士並逐張開啟全部手牌，文字與牌表一致、字級 ≥ 15px、無截斷、整段在視窗內；關閉鈕、點背景、Escape 皆可關閉，焦點回到詳情鈕；1440×960 以 Enter／Space 開啟、Escape／Enter 關閉；開關期間兩位玩家 WebSocket 送出 0 筆，無選中手牌、無確認施法鈕、手牌數不變；之後點手牌仍可選取、PASS 正常。截圖 `card-detail-mobile.png`、`card-detail-mobile-spell.png`、`card-detail-desktop.png`。觸控為 Chromium 模擬，未在實體手機驗；未經真人試玩。已打出咒語的詳情見第 16 項 |
| 16 | 已打出咒語詳情：鬥士區與玩家咒語區的每張咒語右上角「i」可開啟詳情；正面牌顯示完整內容與施放者，他人的覆蓋牌只顯示牌背與施放者、不帶牌的 id；施放者看自己的覆蓋牌顯示內容並註明他人看不到 | ✅ | `e2e/placed-detail.e2e.ts`：一位玩家 390×844 觸控、一位 1440×960 鍵盤實際對局施放；補牌階段棄非玩家咒語換牌以提高玩家區命中。每張新施放的牌在雙方畫面各開關一次：牌名、施放者、內容與牌表一致，字級 ≥ 15px、無截斷、對話框在視窗內；覆蓋牌在對手畫面的格子與對話框 HTML 皆不含牌名、內容與 id；開啟時焦點在關閉鈕，觸控以關閉鈕與點背景關閉、鍵盤以 Escape／Space／Enter 開關，焦點回到詳情鈕；開關期間 WebSocket 送出 0 筆，選中手牌數、手牌數不變，無確認施法鈕與目標提示。本機 6 次重跑皆過，鬥士區正面與覆蓋牌每次命中，玩家區 5 次命中；未抽到玩家咒語的局只標註、不算通過。截圖 `placed-detail-mobile.png`、`placed-detail-hidden.png`、`placed-detail-desktop.png`。觸控為 Chromium 模擬，未在實體手機驗；未經真人試玩 |
| 17 | 沉浸式牌桌：牌桌置中、對手有頭像與手牌扇形、桌邊擺設放大、三種卡同尺寸隨視窗縮放 | ✅ | `e2e/immersive.e2e.ts`：四人真實對局（1440×900、1280×720、1920×1080、390×844 觸控），下注兩輪、施法八手後逐一斷言：無橫向捲動；每位對手頭像載入成功、牌背數 = min(手牌數, 8)；≥ 1080px 戰場中線偏差 ≤ 2%、寬度 ≥ 55%，油燈／水晶／規則書 ≥ 72px，裝飾圖 ≥ 3，號碼卡、鬥士卡、手牌同寬同高；手機戰場在視窗內。之後打到排名。截圖 `immersive-*.png`，改版前線上站截圖 `before-*.png`。頭像與裝飾為 Codex 生成之原創圖；未經真人試玩、未在實體手機驗 |
| 18 | 牌桌與行動面板：號碼卡在鬥士卡上方、點號碼卡可選該鬥士為目標、PASS 與窺視大按鈕、場次圓點、桌面無杯具 | ✅ | `e2e/immersive.e2e.ts` 四種視窗逐欄斷言號碼卡下緣 ≤ 鬥士卡上緣（把號碼卡移回下方時此斷言失敗），並斷言桌邊裝飾恰為燭台、天球儀、金幣、花四件；`e2e/three.e2e.ts` 窺視改走「窺視」按鈕（`aria-pressed=true`）→ 點手牌 → 點 `number-1` → 確認，窺視者看到結果、另兩人看不到。截圖 `immersive-*.png`、`three-peek.png`。未經真人試玩、未在實體手機驗 |
| 19 | 首頁：開新房間與加入房間兩個入口、電腦玩家補位說明、一局流程三步驟；房號格式錯誤有提示 | ✅ | `e2e/settlement.e2e.ts` 1440×960 與 390×844（`hasTouch`）：兩個入口標題、電腦玩家說明、三步驟可見，無橫向捲動；輸入 `AB0` 顯示錯誤且不換頁；建立房間後等候室顯示同一房號，回首頁輸入小寫房號可進入該房。截圖 `home-1440.png`、`home-390.png`。觸控為 Chromium 模擬，未在實體手機驗 |
| 20 | 每場結算畫面：裁判與魔力上限、各鬥士戰力計算（基礎＋每張咒語＝最終或退場）、勝者、每位玩家下注與賞金、下一場或最終排名，內容以引擎 `lastResult` 為準 | ✅ | `e2e/settlement.e2e.ts`：1 真人（20 字長暱稱）＋2 電腦實際對局，每場結算框逐項對照收到的 `lastResult`（裁判名、基礎上限、每位鬥士基礎與最終戰力、勝者戰力、每位玩家押注號碼、賞金與目前金幣），第 1 場顯示下一場、最後一場顯示排名並無「下一場」；開啟時焦點在關閉鈕、捲動在頂端，Escape 關閉後可由「查看第 N 場結算」重開；1440 與 390 寬皆無橫向溢出。`tests/engine.test.ts`「settlement breakdown」驗：每張咒語戰力加總等於最終戰力（亡靈反轉）、解除與退場的咒語記 0、`goldAfter` 等於結算後金幣、最高戰力同分時 `tie` 為真、全員退場無勝者且金幣不變。截圖 `settlement-1440.png`、`settlement-390.png`、`settlement-390-bottom.png`、`settlement-final-1440.png`。平手在實際對局無法指定牌組，只由單元測試驗；全員退場另由 `e2e/all-ejected.e2e.ts` 以引擎產生的狀態驗畫面（連線為模擬）；未經真人試玩、未在實體手機驗 |
| 21 | 規則矩陣：規格第 4 節每條規則對到自動測試或列為偏差（D1–D7 附依據） | ✅ | `tests/rule-matrix.test.ts`：R01–R23 各對到測試檔與測試名稱，測試改名或刪除即失敗；偏差 D1–D7 都被矩陣引用 |
| 22 | 規則不變量：bot 自對打每一步檢查牌數守恆、手牌 ≤ 8、金幣 ≥ 0、5 鬥士 1 裁判、視圖不洩漏他人手牌／押注號碼／未窺視覆蓋牌、同種子可重現 | ✅ | `tests/rule-matrix.test.ts` L1-1～L1-5：2／3／4 人各 30 局；視圖檢查涵蓋 100 張以上他人隱藏牌 |
| 23 | 自對打遊戲性：局長、強弱、座位與先手公平、押注與咒語多樣性、爆冷率，合格區間與理由見規格第 6 節第 23 項 | ✅ | `tests/selfplay.test.ts` 各 1000 局固定種子：行動數中位 42、最長 76；smart 對隨機 91%（2 人）／81%（1 對 3）；座位勝分皆在 1/n ± 5pp；押 1／2／3 隻 49.9%／35.2%／14.9%；20 種咒語皆出現、熵 0.896；爆冷 31.9%。押注比例由 0% 押 3 隻調為 50／35／15%，理由：原本押 3 隻從未出現 |
| 24 | UIUX 完整走查：1440 與 390 各走大廳登入 → 開局 → 結算 → 再玩／回大廳，附 /pixel-match 目標圖與對齊截圖 | ✅ | `e2e/walk.e2e.ts` 兩種寬度各走完一局到「同桌再來一局」回準備室，9 個檢查點等動畫結束後量：無橫向溢出、按鈕短邊 ≥ 44px（`.placed-info` 30px 例外，見規格 §6-24）；「回遊戲大廳」連到 game.yanchen.app。目標圖 `target-final-settle-1440.png`／`-390.png`，對齊截圖 `walk-desktop-08-ranking.png`／`walk-mobile-08-ranking.png`；2026-12-09 逐塊量 10 個區塊，1440 與 390 位置差皆 ≤ 4px，差異表見規格 §6-24，只有對局資料不同；三欄對照圖 `docs/images/pixel-match/compare-1440.png`、`compare-390.png`。下注中牌桌 2026-12-21 補目標圖 `target-table-1440.png`／`-390.png` 與對照圖 `pixel-match/compare-table-{1440,390}.webp`：像素差 1440 為 11.3%、390 為 44.1%（390 是版面結構不同，見規格 §6-24）；手機 4 項已修：自己座位併入底部托盤第一屏可見、鬥士名一行、號碼卡維持與鬥士卡同尺寸、對手名完整，`e2e/mobile-fit.e2e.ts` chromium 與 webkit 皆過。截圖 `walk-{desktop,mobile}-01…09-*.png`。大廳登入那段由第 25 項在正式站驗 |
| 25 | 正式站往返：game.yanchen.app 兩個既有帳號統一登入、同房對局到結算 | ✅ | 2026-12-08 對 e2d0b58 部署版本實跑 10/10：兩帳號 `/api/lobby/me` 200（issuer 為正式大廳）、無票證 401；同房加一台電腦打完 3 場，兩邊都看到 3 列最終排名，房主有「同桌再來一局」、非房主顯示等待，「回遊戲大廳」指向 https://game.yanchen.app。帳號與截圖不進 repo |
| 26 | 尊上原始需求逐條驗收：電腦陪玩、手牌上限 8、押注只公開數量、號碼卡在鬥士上方同尺寸、一位鬥士多張咒語、玩家咒語區 | ✅ | `e2e/requirements.e2e.ts` 2026-12-09 對正式站 https://ws.yanchen.app 跑 1 passed（1.1 分）：雙人＋2 電腦打完 3 場，1440 與 390 量號碼卡位置與尺寸，雙方視角核對押注只露數量，狀態封包不含他人押注號碼。截圖 `docs/images/req-01`～`req-10` |
| 27 | 正式站可玩性：從大廳卡片進入，三引擎各打線上局與電腦局到最終排名 | ✅ | `scripts/live-play.mjs` 2026-12-21 對部署版 b991019（與 main 相同）實跑：chromium、firefox、webkit 各 2 局共 6 局全過，console 錯誤 0、失敗請求 0、無白畫面、390 無溢出。截圖（帳號已遮）`docs/images/live/<引擎>/`。#35 部署後對 785bcc3 重跑 chromium、webkit 4 局全過，錯誤皆 0（`report-785bcc3.json`） |

規則書相關的未確認事項（不影響第 13 項）：英文規則書第 16 頁原文「Move to the next round normally. The overall round count doesn’t increase.」沒逐項寫明「normally」包含哪些步驟（實作照常補牌、換裁判）；日文版未核對；此設定改動前建立的房間保留建立時的選項值。

## 未完成

- 原版逐卡資料與素材授權：未取得，`src/shared/cards.ts` 為原創試作。
- 二人局真人試玩；實體觸控裝置驗證。
- 延遲目標（SLO）未訂。
- 上表 ⚠️ 項目。

## 量測紀錄（2026-12-01）

- **動畫與音效**：`e2e/prefs.e2e.ts` 驗證系統偏好減少動態時預設開啟、手動切換即時停用動畫、重新整理後保留；音效開啟時輪到自己會發聲，關閉後不再發聲。截圖 `prefs-system-reduce.png`、`prefs-manual-reduce.png`、`prefs-sound-off.png`。
- **電腦玩家自動對打**（引擎直接跑，2／3／4 人各 300 局）：全部打完、0 次被拒，平均 28／42／56 步，每次決策平均 7–11 µs。對「隨機押一位、永遠 PASS」的基準：二人局押中率 90% 對 21%、勝或平手 92% 對 10%；四人局 81% 對 19%、51% 對 7%。只檢查合理性，不代表策略強度。
- **正式站延遲**（開發用 Windows 電腦、20 間房）：

| 步驟 | p50 | p95 |
|---|---|---|
| `GET /api/health` | 32 ms | 70 ms |
| 建房 `POST /api/rooms` | 420 ms | 617 ms |
| WebSocket 連線 | 123 ms | 137 ms |
| hello → 收到狀態 | 55 ms | 68 ms |
| 入座／加電腦／開局 → 收到狀態 | 62–65 ms | 99–104 ms |
| 下注 → ack | 56 ms | 70 ms |
| 斷線後同 token 重連 → 收到狀態 | 145 ms | 183 ms |

20 次重連皆回原座位、0 錯誤。單一地點與網路，不代表其他地區。
