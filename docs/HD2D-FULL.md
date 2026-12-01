# HD-2D 全套渲染管線（分支 exp/hd2d-full，2026-12-01 起）

使用者要求：重開新分支，把 `RENDER_TECH_OCTOPATH_TRAVELER_0.md` 整理的 HD-2D 技術**全部**套到暮影村。
起點 c947bcf；不沿用 `exp/octopath-render` 那批未提交的改動。

## 0. 原則

1. **用技術，不抄作品。** 光照、陰影、景深、材質函式都自己實作；調色、LUT、參數、美術全部用暮影村自己的。
   不放那款遊戲的名稱、LUT、後處理預設數值、素材。介面文字一律寫「HD-2D 渲染」。
2. **新管線放 `src/hd2d-full/`**，匯出 `createHD2DFullRenderer(canvas, opts)`，回傳的 API 與 `createHD2DRenderer` 同名同義
   （`pixel-world.js`、`pixel-ui.js` 只改最少的呼叫）。預設用新管線；`?renderer=hd2d1` 回舊的 hd2d-webgl2、
   `gl2d`、`2d` 照舊。WebGL2 沒有 `EXT_color_buffer_float` 又沒有 half-float 時自動退回舊管線。
3. **不准有恆常顆粒。** 使用者明講過要消除顆粒。網點（dither）只准出現在「過渡」：淡入淡出、貼近鏡頭裁切、LOD 切換，
   每次 ≤ 0.5 秒；靜止畫面不得有網點。「像素顆粒（復古抖動）」設定開啟時才准全畫面量化抖動。
   散景用的 IGN 旋轉，噪點要被取樣數／模糊壓到看不見。
4. **不准有硬邊色塊、色帶、直線接縫**（天空、海、地平線、雲、影子四邊形）。天空一律連續漸層，8-bit 輸出前加 ±0.5 LSB 的 TPDF 去色帶
   （肉眼看不見，不算顆粒）。
5. **互動不變**：點擊、hitbox、`project3D`/`unproject`/`screenPoint`、`rotDir` 方向、存檔、遊戲模擬一律不動。
   鏡頭方位角維持鎖死 45°，俯仰與景深拉桿、白昏夜深四鈕、亮度拉桿照舊能用。
6. 名牌、血條、飄字、選取圈等介面元素**在所有後處理之後**畫，不吃 FXAA／調色／景深／輝光。
7. 手機直向視角要正常：FOV 以「對角」為準換算，直向垂直視角 ≤ 45°，村莊大小跟舊版差不多。
8. 建築只有朝鏡頭的 +x／+z 兩面有細節；背面素面（既有規則，別加回去）。

## 1. 幀流程

```
0  參數集合 PG（時段／天氣／濕度／室內／地區）→ 一個 UBO
1  陰影：靜態 CSM（地形＋建築＋物件，太陽或鏡頭格子變了才重畫）＋動態代理層（角色／魔物隱形 3D 代理，每幀）
2  G-Buffer（MRT＋硬體深度）：
     RT0 RGBA8   albedo.rgb, 材質 id
     RT1 RGBA16F 世界法線.xyz, 粗糙度
     RT2 RGBA8   自發光 hdr 編碼, AO/頂點漸層, 濕度, 旗標（sprite／mesh／地形／植物）
     Depth24
   內容：光柵化地形網格 → 建築/物件網格 → 受光 sprite（alpha test，直立平面深度，Y 軸 billboard）
3  SSAO（半解析＋雙邊模糊）＋螢幕空間接觸陰影 SSCS
4  延遲光照 → HDR RGBA16F：太陽（CSM）＋天光＋冷色前景補光＋點光源池（燈籠、爐火、窗）＋自發光＋高度霧
5  水面／半透明水（前向，讀場景色＋深度）、天空、雲
6  半透明「景深前」pass（_DOF 特效：煙、霧、粒子，軟粒子深度淡出）
7  景深：signed CoC（薄透鏡公式＋移軸併進同一個 CoC）→ 黃金角散景，近景／遠景分層
8  半透明「景深後」pass（_NotDOF：光暈、技能高光、選取特效）
9  輝光：門檻＋多層 mip 金字塔
10 調色：曝光 → 輝光合成 → ACES → sRGB → 3D LUT（顯示域）→ 暗角 → TPDF 去色帶
11 FXAA（略過 sprite 與介面遮罩）→ 超解析放大（EASU 邊緣自適應＋RCAS 銳化，內部解析度 < 輸出時）
12 介面層（名牌、血條、飄字、圈）原解析度直接畫
```

## 2. 技術清單（每一項都要做；完成時在這張表補「檔案:函式」與證據）

| ID | 文件章節 | 技術 | 暮影村做法 | 驗收 |
|---|---|---|---|---|
| T01 | §1 §2.2 | 延遲渲染 G-Buffer | 上面第 2、4 步 | `?hd2dview=albedo\|normal\|depth\|rough\|ao\|shadow\|coc\|bloom` 除錯檢視都出圖 |
| T02 | §4.1 | 全 3D 場景 | 地形由光線步進改成光柵化網格（分塊＋LOD＋裙邊），與建築共用深度 | 地形高度與 `terrainHeight()` 誤差 < 0.05；無裂縫 |
| T03 | §4.1 §6.2 | 受光 sprite＋法線貼圖＋TBN | 角色、魔物、道具立牌從 alpha＋明度即時產生法線圖（快取，跟貼圖同生命週期），進 G-Buffer 受光 | 同一張圖，左右兩邊各放一盞燈，亮面換邊 |
| T04 | §6.1 | Y 軸 billboard | 直立平面，只繞 Y 朝鏡頭；像素深度用直立平面算 | 俯仰 13°→68° 掃描，sprite 不切進地面、不穿牆 |
| T05 | §4.1 | 部位拆分角色 | HeroLoom 既有分層；法線在合成後的整張圖上產生，換裝自動更新 | 換裝後法線跟著變 |
| T06 | §4.2 | 陰影代理幾何 | 角色／魔物膠囊＋頭部塊、道具低模代理，只進陰影圖不進畫面 | 腳下影子有體積輪廓；角色本身畫面上看不到代理 |
| T07 | §4.2 | 影子跟風擺動 | 樹／布幔的陰影頂點跑同一個風函式 | 兩幀相差，影子位移與樹冠同相 |
| T08 | §2.2 | CSM | 2–3 級串接，texel snap，PCF 5×5／旋轉 Poisson | 平移鏡頭影子不閃、級間無接縫 |
| T09 | §6.3 | 接觸陰影 SSCS | 深度緩衝短射線 8–12 步，只管腳下／牆角 | 開關差異圖只在接觸處 |
| T10 | §4.1 | 角色接收場景陰影 | sprite 在光照 pass 取 CSM，取樣點用腳底錨點＋高度 | 站進建築陰影會變暗 |
| T11 | §6.5 | 冷色前景補光 | 半球環境光＋鏡頭方向補光，時段驅動 | 背光時角色不死黑 |
| T12 | §4.3 | DOF／NotDOF 分流 | 半透明分兩個 pass，資料表指定特效屬於哪邊 | 遠景煙被模糊、選取光暈銳利 |
| T13 | §4.3 | 特效景深演出 | DOF director：選取單位／首領登場／大招時對焦拉近，結束收回（緩動） | 腳本觸發時 CoC 曲線正確；可在設定關閉 |
| T14 | §4.3 | 軟粒子深度淡出 | 特效與地形相交處淡出 | 交線無硬邊 |
| T15 | §4.3 | GPU 光暈（Flare） | 燈籠、太陽、水晶的螢幕空間光暈（NotDOF） | 被建築擋住時消失 |
| T16 | §6.4 | 薄透鏡 CoC | `A·f·abs(P−z)/(z·(P−f))`，signed | 單元測試 |
| T17 | §6.4 | 黃金角散景＋IGN | 近／遠分層，前景不漏到清楚背景 | 無環狀、無顆粒 |
| T18 | §6.4 | 移軸併入 signed CoC | 水平對焦帶 | 上下帶外模糊、角色帶內銳利 |
| T19 | §6.5 | HDR 輝光 | 13-tap 降採樣／帳篷升採樣金字塔 5 層 | 只有燈火、窗、魔法開花；白天草地不泛白 |
| T20 | §6.5 | ACES | 光照全程線性 HDR | 亮部不硬切 |
| T21 | §4.4 | LUT 調色＋暗角 | 每個時段×地區一張 32³ 程序 LUT，切換時混合 | 單元測試＋截圖 |
| T22 | §4.4 | 全域參數集合 | `params.js` 一份參數控全場（時段、天氣、濕度、室內、霧、風、法線強度） | 改一個參數全場一起變 |
| T23 | §4.4 | 時間帶／室內色調 | 白昏夜深四時段的太陽方向、色溫、天光、霧；地下城條走「室內」參數 | 四時段截圖 |
| T24 | §5 | 距離像素對齊 | 地形／網格貼圖用「銳利雙線性」（fwidth 像素邊抗鋸齒）＋鏡頭 texel snap＋依距離調像素格 | 慢速平移不閃、無摩爾紋、近看像素格銳利 |
| T25 | §5 | POM | 石板路、石牆、木板的視差＋自陰影，遠處淡出 | 開關對照看得出縫隙深度 |
| T26 | §5 | Dither 遮罩 | 只用於過渡（見原則 3）；Bayer／IGN 兩種 | 靜止畫面自動檢查無網點 |
| T27 | §5 | 頂點色漸層假 GI | 建築網格烘：底部暗、簷下暗、地面反光色、凹角 AO | 開關對照 |
| T28 | §5 | 三軸投影 | 懸崖、岩石 | 無拉伸 |
| T29 | §5 | 世界座標 UV／Z 平面投影 | texel 密度一致（12.73 px／世界單位） | 不同大小建築的磚一樣大 |
| T30 | §5 | 焦散 | 淺水與岸邊 Z 平面投影焦散 | 截圖 |
| T31 | §5 | 法線強度統一控制 | PG 參數 `normalIntensity` | 0→1 掃描 |
| T32 | §5 | 室內可見／分層混合 | 地表分層混合（草／土／石／雪，高度混合）；室內參數控制特效可見 | 邊界自然 |
| T33 | §5 | 風擺動 | 草、樹、布、旗、招牌；風場隨時間飄 | 影片或兩幀差 |
| T34 | §5 | 閃砂 | 沙地／雪地視角相依亮點，低頻不閃爍 | 靜止時柔和 |
| T35 | §5 | 雨天濕潤 | 雨→粗糙度下降、反照率變暗、積水倒影、漣漪 | 雨天截圖 |
| T36 | §5 | 海水沉入 | 深度吸收、岸邊泡沫、折射 | 無硬帶 |
| T37 | §3 | 河流／水流工具 | 池塘與海岸流向圖驅動法線流動 | 有流向 |
| T38 | §5 | 發光／焦散混合 | 材質自發光＋焦散可疊加；夜間窗光（部分不點燈）照舊 | 夜間窗亮、有輝光 |
| T39 | §2.3 | 超解析 | 內部解析度＋EASU＋RCAS（瀏覽器沒有 DLSS） | 0.67× 放大後邊緣銳利 |
| T40 | §2.3 | 動態解析度 | 幀時間調節器，解析度級距切換，帶遲滯 | 壓力下掉級、恢復後升級 |
| T41 | §3 | 資料驅動鏡頭 | 鏡頭行為資料表（自由、聚焦建築、首領、開場），只調對焦／FOV 微調，不轉方位角 | 單元測試 |
| T42 | §6.1 | 小 FOV 透視 | 水平 30–35° 等效、預設俯角 32°，直向見原則 7 | 各視窗換算測試 |

### 2.1 完成狀況（檔案:函式；第一波截圖在 output/hd2d-full/core/，第二波 A 在 output/hd2d-full/w2a/）

材質開關對照：`?hd2doff=tex,pom,bake,blend,sparkle,wet,caustic,foam,refract,flow,sway,tilt,weather,micro`（glsl-materials.js:FEATURE_BITS）或 `hd2dRenderer().setFeaturesOff([...])`；w2a/onoff-*.png 左開右關。

狀態：完成＝照驗收看過；部分＝能用但少了右欄寫的東西；未接＝模組或規格有、場景還沒用到。

| ID | 狀態 | 檔案:函式 | 證據／還缺什麼 |
|---|---|---|---|
| T01 | 完成 | index.js:present、mkGBuffer；glsl-common.js:GOUT_GLSL；glsl-post.js:DEBUG_FS | dbg-*.png 八個檢視 |
| T02 | 完成 | terrain-mesh.js:createTerrain（chunk.need、skirtDepth）；index.js:lodCam；glsl-lighting.js:ATMO_FS | 陡坡塊加密到 .25／.125 格；tools/checks/hd2d-full-cracks.mjs：島面最大高度誤差 .0408、LOD 接縫最多佔裙邊 90%、54 個角度 0 個穿透像素（變異測試：塊位移 .12 ＋拿掉裙邊 → 抓到 40,781 px）。低級（手機）最細 .25 格 |
| T03 | 完成 | sprites.js（每格法線、2.5 ms／幀預算）；sprite-normals.js | dbg-normal.png |
| T04 | 完成 | sprites.js 立牌頂點與 gl_FragDepth | d-p13、d-day、d-p68 |
| T05 | 完成 | sprites.js:cellHint；pixel-world.js:drawBodySliced 的 frameCell | 合成後整格算法線 |
| T06 | 完成 | shadows.js:addProxy；sprites.js:castShadow3D | 代理只進陰影圖 |
| T07 | 完成 | meshes3d.js:packMesh、draw(part)；shadows.js 動態層 | 會擺的三角形排後段、每幀只進動態層，靜態級不重畫；w2a/onoff-sway.png；單元測試 packMesh |
| T08 | 完成 | shadows.js；glsl-lighting.js:sunVis、csmLevel | 靜止時 0 次重畫 |
| T09 | 完成 | glsl-lighting.js:sscs | |
| T10 | 完成 | glsl-lighting.js:sunVis(sprite) | 腳底錨點＋高度 |
| T11 | 完成 | glsl-lighting.js:hemiAmbient；params.js fill | |
| T12 | 完成 | index.js:present 的 fx 前後兩段；fx-table.js:fxPass | |
| T13 | 完成（第二波 B） | scene-director.js:createSceneDirector（用 dof-director.js）；index.js:observeScene → uFocus 的 `director.focus(cam, 預設移軸值)`(以 A 加強後的預設值為底,只動對焦距離、移軸帶、光圈)；pixel-world.js render() 前一行 `hd2d.observeScene` | 選取獵人／魔物／建築（持續到取消）、首領登場、大招（livefx.finisher）；設定「鏡頭對焦演出」可關、`prefers-reduced-motion` 自動關；只讀既有狀態。證據 test-hd2d-full.mjs scene-director 段、hd2d-full.mjs 第 7 段、output/hd2d-full/w2b/dir-*.png |
| T14 | 完成 | sprites.js 特效著色器的深度淡出；weather.js＋weather-particles.js（取代舊天氣粒子）；晴天灰塵/落葉用深度還原背後地面,背後是水面就淡掉(靜止畫面海上無顆粒) | w2a/onoff-weather.png;tools/checks/hd2d-full.mjs 第 11 段(海面開/關粒子差 0 像素,關遮罩 > 20) |
| T15 | 完成（第二波 B） | flares.js:createFlares／flareIntensity；index.js:drawFlares（bloom 之前、DOF 之後） | 燈籠／爐火／水晶／太陽／路燈；5×5 深度取樣的遮擋查詢、可見度 ping-pong 緩動（入 0.2 s／出 0.1 s）；夜晚明顯、白天克制。證據 hd2d-full.mjs 第 7 段（可見度 0..1、逐幀連續）、flare-*.png |
| T16–T18 | 完成 | glsl-post.js:cocAt、DOF_*；optics.js | dbg-coc.png；w2a/onoff-tilt.png、d-3x |
| T19、T20 | 完成 | glsl-post.js:BLOOM_*、GRADE_FS | 白天草地不泛白 |
| T21 | 完成 | index.js:stepLut；lut.js；glsl-post.js:lut | 時段與地區都混合 |
| T22、T23 | 完成 | params.js；glutil.js:createPgBlock；index.js:setTimeOfDay；indoor-tone.js:paintIndoorTone（地下城條）；pixel-world.js drawDungeonStrip 一行 `hd2d?.paintIndoorTone` | 地下城條是另一張 2D canvas:以同一組 LUT(mountain/dusk)擬合 a·in+b,multiply＋lighter＋暗角,每幀 < 0.2 ms,跟效果強度連動、文字之前貼。證據 indoor-on/off.png |
| T24 | 完成 | pixel-tex.js（16 層 128²）；glsl-materials.js:pxTap、tapOf、texMul | 地形／建築／樹／岩石／屋頂全走 12.73 px/單位；w2a/onoff-tex.png |
| T25 | 完成 | glsl-materials.js:pomWalk、pomShade；villageGround；shadeMesh | 石板路高度由畫布明度＋石縫推；自陰影；距離淡出；低級 0 步；w2a/onoff-pom.png |
| T26 | 完成 | 只用在過渡 | 見原則 3 |
| T27 | 完成 | meshes3d.js:bakeOf；bake-gradient.js；shadeMesh 的 bake | w2a/onoff-bake.png（17% 像素有可見差異） |
| T28、T29、T31、T33、T38 | 完成 | glsl-materials.js:triRock、tapOf、pxNormal、WIND_GLSL、windowGain | w2a/onoff-micro.png、d-night、d-late |
| T30 | 完成 | glsl-lighting.js 焦散；glsl-library caustic | w2a/onoff-caustic.png |
| T32 | 完成 | glsl-materials.js:wildGround、biomeGround、heightBlend | 八區交界、村外坡、崖腳、沙灘、積雪都照高度咬合；w2a/onoff-blend.png |
| T34 | 完成 | glsl-materials.js:groundSurf 的 sandSparkle | 沙、雪；陰影裡不亮；w2a/onoff-sparkle.png |
| T35 | 完成 | applyWetness、rippleNormal；g2.b 水膜 → glsl-lighting.js 天光／燈反射 | 積水、漣漪、反光含屋頂；w2a/onoff-wet.png、d-rain、d-rain-night |
| T36 | 完成 | glsl-lighting.js:refractOffset、shoreFoam | 折射＋碎泡沫＋深度吸收；w2a/onoff-refract.png、onoff-foam.png |
| T37 | 完成 | flow-map.js → flowTex；glsl-lighting.js:flowRipple | 柔和寬高光、兩相位混合；w2a/onoff-flow.png |
| T39 | 完成 | glsl-post.js:EASU_FS、RCAS_FS | d-phone.png（0.6×） |
| T40 | 完成 | index.js:governorStep；governor.js | 級距 1／.85／.72／.6 |
| T41 | 完成（第二波 B） | scene-director.js（focusBuilding／boss 行為）；camera.js:setFovMul（±15%、緩動）；index.js 的鏡頭包裝在手動平移／縮放／傾斜時 `director.manual()` 立刻讓出 | 只動對焦與 FOV 微調,方位角不動;FOV 微調同一幀內 project3D／unproject 一致(單元測試往返 < 0.05、hd2d-full-hit.mjs)。開場行為沒有接(沒有開場鏡頭可掛) |
| 設定頁 | 完成（第二波 B） | pixel-ui.js:設定 > 畫面與效能（HD-2D 渲染品質、效果強度、鏡頭對焦演出） | localStorage `mistvale-hd2d-tier`／`mistvale-cw-strength`／`mistvale-hd2d-focus`,不動存檔格式;舊管線顯示舊 Cinderwatch 列;舊 key 忽略不報錯 |
| T42 | 完成 | camera.js；optics.js:fovFor | 直向垂直 FOV 上限 45° |

明確不適用（不做，原因寫在這）：引擎版本辨識、pak／加密、DLSS 二進位、Steam、CRI 音訊、Aftermath、OIDN（文件自己標「用途未證實」）。

## 3. 模組與介面（純 JS 模組不碰 GL，可用 node 測）

| 檔案 | 匯出 |
|---|---|
| `src/hd2d-full/params.js` | `createParams()` → `{set(name,v), setTimeOfDay(h01), setWeather({biome,rain,snow}), setIndoor(k), setLampBrightness(k), step(dt), pack(Float32Array)}`；`PG_LAYOUT`（UBO 欄位順序）、`PG_GLSL`（uniform block 宣告字串） |
| `src/hd2d-full/lut.js` | `buildLUT(profile, size=32)` → `Uint8Array(size³·4)`；`PROFILES[biome][slot]` |
| `src/hd2d-full/sprite-normals.js` | `buildSpriteNormal(rgba, w, h, opts)` → `Uint8Array(w·h·4)`（xyz＋高度）；透明邊外擴 1px；格子圖（atlas）以 `cell` 參數避免跨格滲色 |
| `src/hd2d-full/shadow-proxy.js` | `unitProxy(kind)`、`propProxy(type)` → `{pos, idx}` 低模；`PROXY_FOR(kind,size)` 回縮放 |
| `src/hd2d-full/optics.js` | `cocPx(z,P,f,A)`、`signedCoc`、`tiltBand`、`fovFor(w,h)`、`goldenSpiral(n)` |
| `src/hd2d-full/dof-director.js` | `createDofDirector(table)` → `{trigger(name,target), release(), step(dt), state()}` |
| `src/hd2d-full/governor.js` | `createGovernor({tiers,targetMs})` → `{sample(ms), tier()}` |
| `src/hd2d-full/cameras.js` | `CAMERA_BEHAVIORS`、`resolveCamera(name, ctx)` |
| `src/hd2d-full/bake-gradient.js` | `bakeVertexGradient(mesh, opts)` → 每頂點 AO／反光色 |
| `src/hd2d-full/flow-map.js` | `buildFlowMap(heights, res, waterLevel)` → `Uint8Array` RG 流向 |
| `src/hd2d-full/glsl-materials.js` | 材質函式庫 GLSL 字串（T24–T38），每個函式一段、可單獨編譯 |
| `src/hd2d-full/glsl-lighting.js` | BRDF、CSM 取樣、SSAO、SSCS、點光、霧 |
| `src/hd2d-full/glsl-post.js` | CoC、散景、輝光、LUT、ACES、FXAA、EASU、RCAS |
| `src/hd2d-full/index.js` | 渲染器本體與 API |

## 4. 品質分級

| 級 | 內部解析度 | CSM | SSAO/SSCS | DOF 取樣 | POM |
|---|---|---|---|---|---|
| 高（桌機預設） | 1.0×（上限 1080p） | 3×2048 | 開 | 48 | 16 層 |
| 中 | 0.75×＋超解析 | 2×1536 | 開 | 32 | 8 層 |
| 低（手機預設） | 0.6×＋超解析 | 1×1024 | SSAO 8 tap／SSCS 開 | 20 | 關 |

設定頁：「HD-2D 渲染品質」自動／高／中／低；「效果強度」0–100 要**連續**（AO、輝光、調色、暗角、散景一起內插到中性，不能 0→1 跳一大段）。

## 5. 驗證

- `npm test`（含新的 `test-hd2d-full.mjs`）；`check_facing`、`check_anim`；`npm run verify:quick`。
- `tools/checks/hd2d-full.mjs`：四時段×桌機／直向／橫向截圖、主控台零錯誤、靜止畫面無網點、天空無硬邊、介面文字未被調色、
  效果強度 0→100 平均亮度連續、`?hd2dview=` 全部能出圖、幀時間。實作:截圖在頁面內解 PNG 分析;網點偵測器看「平坦區塊的 4×4 全域相位偏差」
  (同相位累加,自然紋理會抵消,以「像素顆粒」開啟當正對照:內部格偏差 1.69 vs 關 0.12);色帶偵測看「同一條線上多數掃描線在同一處跳變」並有人工漸層自測;
  地形無裂縫 = albedo 檢視裡的孤立黑洞;另有 context lost/restored、hd2dnofloat／renderer=hd2d1／gl2d／2d 退路、設定頁每個控制逐一驗證。
- `tools/checks/hd2d-full-hit.mjs`（點擊稽核,`--old` 與舊管線逐點比對）:14 棟建築＋所有單位在預設／13°／68°／3× 縮放／直向手機;
  投影往返 < 0.05 世界單位(往返誤差曾因 unproject 的步長/二分次數不足,在低俯角遠處到 0.2~11 單位,已在 camera.js 改為步長 ≤ 0.8 與 16 次二分);
  點擊點的「畫面最前面」用渲染器的 G-buffer 探針 `hd.probeAt(sx, sy)`（probe.js,讀回視深與材質 id）判定。已知(pixel-world 既有、新舊管線逐點相同):
  3D 建築的點擊框只有門口一小塊,單位整個被別棟屋身擋住時,點屋身會選到看不見的單位(occH 只看地形)。
- 既有失敗清單（不是這個分支造成的）：touch-targets 7、stock-panel 9、panel-mobile 2、scroll-hint 6、pilot-hud 13、
  building-upgrade、build-grid、vfx-draw-order、heroloom-terrain-fence 134/136、audit_hero_sheet（walkLeft 鏡像）。
