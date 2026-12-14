# Mistvale 檔案地圖（給新 session 先讀，省去重新探索）

> 2026-12 大掃除後重寫。上一版列了一堆早就不存在的檔案（`src/game.js`、`world.js`、`main.js`、`data.js`、
> `concept-props.js`、`heroloom-lab.js`、`paperdoll-lab.js`、`src/pixel-ui-canvas/`、`assets/monsterdoll/`、
> `assets/paperdoll-classes/`、`pipeline/scripts/dv2fmt/`、`pipeline/scripts/pixelfx/character/`），全部已移除。

規則：`pixel-game.js`、`pixel-world.js`、`pixel-ui.js` 都是幾十萬字元的大檔，**不要整檔 Read**，先 Grep 函式名再用 offset/limit 讀。

## 遊戲本體（`src/`）

| 檔案 | 角色 |
|---|---|
| `src/pixel-ui.js` | 進入點（build 的 entry）：介面、HUD、彈窗、讀取畫面、所有 DOM 事件 |
| `src/pixel-game.js` | 模擬核心：`createGame`、獵人 AI、戰鬥、委託、存檔、離線結算（**高風險**） |
| `src/pixel-world.js` | 世界繪製與動畫狀態機：`createPixelWorld`、地面/建築/角色、`drawPortrait`、地圖（**高風險**） |
| `src/pixel-data.js` | 資料表：`BUILDINGS`、`CLASSES`、`RARITIES`、`TRAITS`、`RECIPES`、`DIFFICULTIES`、`SKILLS`、`EQUIPMENT`、`MERCHANT`、`SAVE_KEY` |
| `src/pixel-skills.js` | 技能數值與效果 |
| `src/pixel-index.html` / `pixel-style.css` | HTML 模板與基礎樣式（build 把 CSS 串進單檔） |
| `src/pixel-icons.js` | 圖示 canvas（`iconsReady`，吃 `PIXEL_ASSETS.iconsAtlas2x`） |
| `src/ui-icons.js` / `z2a-hunter.js` / `ui-tip.js` | UI 圖示表、獵人卡（`hc`/`HC_TABS`）、tooltip |
| `src/sfx.js` / `real-clock.js` / `asset-loading.js` | 音效、真實時間小工具、`trackImage`（新增任何 `new Image` 都要包它） |

### 繪製後端（三層，都會出貨）
| 檔案 | 角色 |
|---|---|
| `src/hd2d-full/*` | **預設**：HD-2D 全套管線（3D 地形＋2D 像素看板、FXAA、分層景深、Bloom、LUT、天氣粒子） |
| `src/hd2d-webgl2.js` | 舊 Octopath 管線，**同時是新管線的共用數學／工具庫**（`hd2d-full/camera.js`、`meshes3d.js`、`sprites.js`、`terrain-mesh.js`、`glsl-lighting.js`、`index.js` 都 import 它）。`?renderer=hd2d1` 走舊路，沒有浮點 render target 時也自動退回這條 |
| `src/hd2d-meshes.js` / `src/gl-renderer.js` | 建築/道具 mesh；平面 GL（`?renderer=gl2d`）。兩者都被 `hd2d-full` import |
| `src/octopath-render.js` / `src/cw-materials.js` | 只給 `hd2d-webgl2.js` 用的常數表與程序化材質（`?cw=1` Cinderwatch 路徑） |
| `src/pixelfx-runtime.js` + `src/pixelfx/**` | 即時技能特效引擎（`registry.js` 由 `pipeline/scripts/pixelfx/sync-runtime.mjs` 產生）。`src/pixelfx-local/**` 是本地新增的 7 支特效，也被 registry import |
| Canvas 2D 退路 | 沒有 WebGL2 時由 `pixel-world.js` 自己用 2D context 畫（最後一道退路，不依賴上面任何檔案） |

### 英雄與魔物
| 檔案 | 角色 |
|---|---|
| `src/heroloom.js` | HeroLoom 紙娃娃引擎本體（`HEROLOOM_SLOTS`/`HEROLOOM_LAYERS`，吃 `assets/heroloom/character.json`） |
| `src/heroloom-hero.js` | 英雄紙娃娃組裝／繪製（預設英雄渲染器） |
| `src/heroloom-outfits.js` | 弓手換裝 sheet（`?outfit=a\|b\|c`） |
| `src/heroloom-monsters.js` | HeroLoom 風格魔物 meta（`?lmob=1` 實驗包，預設走 `heroloom-monsters3`） |
| `src/heroloom-buildings.js` | 建築／地形素材的驗證器與 URL 規則（**遊戲不 import**，`test-heroloom-monsters.mjs`、`tools/checks/heroloom-ext-assets.mjs` 在用） |
| `src/paperdoll.js` | 分層紙娃娃引擎的共用件：騎乘（`rideDepth`/`mountMotion`）、方向索引、單層魔物組裝（`computeMonsterParts`/`monsterFrameTick`/`drawParts`） |
| `src/paperdoll-hero.js` | DV2 英雄紙娃娃（`?doll=dv2`）。**美術包 `assets/paperdoll-dv2` 已移除，這條路實際上畫不出東西**，只剩退路 |

### 世界與導航（單一來源）
| 檔案 | 角色 |
|---|---|
| `src/village-grid.js` | 村莊十字大街版面、4 象限建地、村界、出入口（改版面只改這裡） |
| `src/world-props.js` | 野外物件／區域立牌／村裡路燈等擺放與碰撞（畫面與模擬共用） |
| `src/landscape-layout.js` | 道路、柵欄、池塘、碰撞（`buildingSolid`、`onPaved`、`doorStand`） |
| `src/village-nav.js` | 村內 8 方向 A* |
| `src/overworld.js` | 世界 94×89、七個狩獵區、生態域、區域立牌位置 |
| `src/concept-ground.js` | 概念圖對齊的地面材質取樣 |
| `src/lore.js` / `hero-chatter.js` / `map-labels.js` | 魔物名稱與設定、英雄台詞、地圖名牌排版 |
| `src/dir4.js` | 動畫 4 方向規則（`quantize4`、`facingOk`、`dirSuffix`、`leftRow`） |

### 素材（`assets/`，build 只讀這裡）
| 路徑 | 內容 |
|---|---|
| `assets/heroloom/` | 英雄紙娃娃包：`character.json` + `parts/`（226 張 512×448）+ `icons/`（23 張）+ 授權檔 + `runtime/js/paperdoll.js`（廠商 runtime，只保留）。`maker.html` 授權不准散布，**不出貨** |
| `assets/heroloom-{outfits,monsters,monsters3,buildings,scene}/` | 英雄換裝、魔物（`?lmob` 實驗包）、22 隻魔物正式包、建築 15 張、場景重製圖（有同名檔就蓋掉 `assets/` 根目錄的原版） |
| `assets/ui/` | UI 九宮格零件（`px-*`，build 全部內嵌成 `PIXEL_ASSETS.ui`，`pixel-ui.js` 轉成 `--ui-px-*` CSS 變數） |
| `assets/heroes/*.json` | 英雄 sheet 的**動作時間表**（圖已不出貨，`heroSheets[id].meta` 仍被紙娃娃／立繪／地下城條讀） |
| `assets/gear-icons/` | 裝備縮圖 32×32（`pipeline/scripts/heroloom/gear-icons.mjs` 產生） |
| `assets/fonts/` | Ark Pixel 12px（OFL） |
| `assets/vfx-sheets/` | 弓箭手箭矢三張表（`arrow-bare`、`gale-arrow-bare`、`hit-spark-iso`），其餘特效走 pixelfx 即時繪製 |
| `assets/mounts.json` | 坐騎表（build 內嵌成 `PIXEL_ASSETS.mounts`） |
| `assets/*.manifest.json` | 圖集 frame 契約（build 內嵌） |

## 建置、測試、部署
- `npm run build`：esbuild 打包 `src/pixel-ui.js` → 單檔 `../../outputs/暮影村.html` + `outputs/media/`
- `npm test`：15 個 node 套件（含 `test-pixel-game.mjs`、`test-paperdoll.mjs`、`test-heroloom*.mjs`、`test-hd2d-full.mjs`）
- `npm run verify` / `verify:quick`：`tools/verify.mjs`，一鍵跑 build＋test＋瀏覽器檢查（需要本機 `node server.mjs`）
- 截圖：`node pipeline/scripts/ui-audit/shots-all.mjs desktop|phone` → `output/ui-audit/shots/`
- 按鈕巡檢：`node pipeline/scripts/ui-audit/buttons.mjs desktop|phone`
- 單一檢查：`node tools/checks/<name>.mjs`（`tools/checks/map-labels.mjs`、`fix-c.mjs`、`z2a-hunter.mjs`… 都是獨立腳本）
- 沒有 playwright 的機器：`node tools/cdp-run.mjs <劇本.json>`（範例 `tools/checks/building-upgrade.cdp.json`）
- CI：`.github/workflows/pages.yml` push main → 跑 `npm test` → build → 部署 Pages（會把 `ota/` 一起複製到站台根目錄）

## 素材管線（`pipeline/scripts/`）
`heroloom/`（當前主力：紙娃娃、建築、場景、魔物重繪）、`pixelfx/`（特效生成 → `src/pixelfx`）、`l0veyou/`（免費圖片生成，優先使用）、`blender/`、`ui-audit/`（截圖與巡檢）、`check/`、`build/`。
2026-12 已移除：`sprites/`、`heroes/`、`xilurus/`、`align/`、`pixellab/`、`pixelfx/character/`（來源資料或輸出已不在 repo，腳本跑不動；要復原用 `git log`）。

## 已知的死路徑（不要照著用）
- `?doll=dv2` / `?dv2lab=1`：DV2 包已移除
- `?mdoll=1`：monsterdoll 包已移除
- `?doll=0|off|sheet`：英雄 sheet 圖不再出貨，只剩 meta
- `?lmob=1`：素材仍在，但 `heroloom-monsters3` 才是正式包
- `?renderer=2d` / `gl2d` / `hd2d1`：退路，不是預設
