---
name: game-ui-design
description: 重做或檢查遊戲 UI/HUD 時使用：用 OpenGame Game UI Database 抓參考畫面（API，免 key），套 gamedev-skills 的 game-ui-ux 規則（縮放、safe area、focus、畫面堆疊、事件驅動 HUD）。當使用者說「重做 UI」「改 HUD」「設計背包/選單/結算畫面」「找遊戲 UI 參考」「這個畫面怎麼排」時使用。
---

# Game UI Design（參考 + 規則）

兩個來源，各管一件事：
- **參考圖庫** = OpenGame Game UI Database（opengamehq/game-ui-database），153 個 set 帶 6 秒 gameplay 影片，原創圖、可拿來當 mood board / prompt / 成品參考。
- **規則檢查表** = gamedev-skills `game-ui-ux`（本地副本 `references/game-ui-ux-upstream.md`、`references/layout-and-flow.md`）。上游是 Godot/Unity 寫的，概念照用，API 換成 DOM/CSS。
- **AI 生成 UI 的流程/提示詞/避坑** → 見 `ai-game-ui` skill（mockup 挑版型、拆元件、截圖回饋循環、去 AI 味清單）。

## 1. 抓參考（game-ui-database API，免 key）

兩個坑：
- 寫檔再用 node 讀，不要 `curl | node` 或 `require('/tmp/...')` —— git bash 的 `/tmp` node 看不到（會變 `C:\tmp`），rtk 也會把管線裡的 JSON 弄壞。
- 存到**專案目錄下的 `.tmp-ref/`**（用完刪掉），例如：

```bash
mkdir -p .tmp-ref
curl -s "https://gui.opengame.io/v1/search?q=pixel&type=inventory&style=pixel-art&limit=6" -o .tmp-ref/ref.json
node -e "const a=require('./.tmp-ref/ref.json');for(const r of a.results)console.log(r.title,'|',r.inspired_by,'|',r.style,'|',r.image)"
curl -sL -o .tmp-ref/ref1.webp "<上一步印出的 image>"
```

然後 `read` 那個 webp 看圖（pi 讀得到 webp）。測過可用（2026-12，query `inventory` + `pixel-art` 回 Undertale/OneShot/Fez 類原創畫面，圖 100–350KB）。

篩選值（以 `/v1/types` 為準）：
- `type`: title, main-menu, save, loading, gameplay, hud, dialogue, pause, mode-select, character-select, lobby, briefing, loadout, inventory, garage, shop, customization, skills, party, progression, maps, quests, journal, results, leaderboards, replay, settings, tutorial, editors
- `style`: pixel-art 等 10 種；`era`: 1990s…；`genre`、`platform`、`view`
- 其他端點：`/v1/sets?style=pixel-art`、`/v1/sets/<set>`（整套所有畫面）、`/v1/sets/<set>/<screen>`、`/v1/types`
- 圖片：結果裡的 `image`（1920 webp）直接 curl 下來再 `read` 看圖；同一張有 960 / 480 版
- CLI（不想手刻 curl 時）：`npx @opengamehq/cli gui search inventory --style pixel-art`、`npx @opengamehq/cli gui sets <關鍵字>`、`npx @opengamehq/cli gui get <set> --out refs --video`
- MCP（可選）：`https://gui.opengame.io/mcp`，免 key。沒特別需求就別加，省 prompt。
- 授權：可自由參考/當 prompt/成品參考，**不可**轉賣圖片或打包成素材包。

用法：要重做哪個畫面，就抓 3–5 張同類型、同風格（pixel-art / HD-2D）的參考，只抄「資訊層級、排版密度、動線」，不要照抄美術。

## 2. 規則檢查表（做之前看一次，做完對一次）

本地完整版在 `references/game-ui-ux-upstream.md`，重點翻成我們（單檔 HTML、DOM UI、桌面+手機）的講法：

1. **先看現況**：改之前先 grep `pixel-ui.js` / `pixel-style.css` 的現有切版方式（flex/grid、固定 px、media query），不要另開一套。
2. **用 flex/grid + 邊緣貼齊**，別到處寫死 `(x, y)`；固定座標只在一個解析度對。
3. **全 UI 一套縮放政策**：一個基準尺寸 + 依視窗縮放（`clamp()` / CSS 變數 / `--ui-scale`），別每個元素各自 scale。
4. **重要 HUD 避開 safe area**：手機瀏海/底部手勢條。`env(safe-area-inset-*)`，resize / 轉向要重算。
5. **鍵盤/手把 focus**：畫面打開時 focus 一個元素；modal 開著時 focus 關在裡面（背景 `inert`）；關掉後把 focus 還回去。focus 樣式要跟 hover 不同。
6. **畫面當 stack 管**：overlay 用 push、返回用 pop；只有最上層吃輸入。不要用一堆 `isPaused / isSettingsOpen / isConfirmOpen` 布林。
7. **HUD 由事件驅動**：狀態變了才更新，不要每幀輪詢；接上去時先寫入一次初始值（事件不會重播）。我們目前多半是 re-render，改的時候留意別每個 tick 重畫整個 DOM。
8. **可及性**：文字 1080p 至少 18px（手機別小於 12px 實際像素）；文字對比 4.5:1；不要只靠顏色傳達狀態（加圖示/文字）；預留文字變長的空間。
9. **像素 UI 不要小數縮放**：會糊/閃。盡量整數倍或固定像素字體。
10. **不要用 `setTimeout` 做關閉動畫去鎖輸入**；暫停中選單動畫要用不受時間縮放影響的時鐘。

## 3. 驗證（Mistvale）

改完 UI 一定跑：
```bash
npm run verify:quick          # 至少
npm run verify                # 動到 UI/按鈕時
node pipeline/scripts/ui-audit/shots-all.mjs desktop
node pipeline/scripts/ui-audit/shots-all.mjs phone
```
截圖在 `output/ui-audit/shots/`，打開看有沒有被切、重疊、手機上文字太小。至少試 1280x720、2560x1080(或 21:9)、1080x2340 三種尺寸。

## 4. 延伸（需要才挖）

- **Roobyx/awesome-game-design**：HUD 規格 / UI flow 文件
  - Destiny & Halo UX/UI Designs（David Candland）https://gamedocs.org/destiny-and-halo-ux-ui-designs/
  - Celia Hodent 玩家心理 https://celiahodent.com/
  - Game UI Database（另一站）https://www.gameuidatabase.com/
  - Game Accessibility Guidelines https://gameaccessibilityguidelines.com/
  - Game Feel https://www.game-feel.com/
- **FronkonGames/Awesome-Gamedev**：雜訊高，找 Unity/Godot 實作時再翻。
- 不要用：GravelCanary/Adobe-Xd-Game-UI-Kit、Stanestane/game-design-skills-bundle（像導流/AI 灌水）。
