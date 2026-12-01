// hd2d-full-cracks.mjs — 地形無裂縫(T02)自動檢查。失敗 exit 1。
// (a) 純計算:相鄰兩塊用不同 LOD 時,共用邊上的高度差一定小於裙邊深度;島面(可走)三角形內插的高度誤差 < .05。
// (b) 實機:三種俯角 × 三種縮放 × 六個位置,用 flags 除錯檢視數「被地形／物件包圍、卻露出背景」的孤立像素。
// 用法:node tools/checks/hd2d-full-cracks.mjs(TARGET=網址 可指定已開的伺服器)
import { startServer, boot, chromium, newCtx } from './fix-a-lib.mjs';
import { buildWorldData, MAP_RES, TEXEL_WORLD, MAP_MIN_X, MAP_MIN_Z } from '../../src/hd2d-webgl2.js';
import { LODS, LOD_HALF, CHUNKS, CHUNK_W, skirtDepth } from '../../src/hd2d-full/terrain-mesh.js';

let bad = 0;
const fail = m => { bad++; console.error('FAIL: ' + m); };

// ── (a) ──
const H = buildWorldData([]).heights, X0 = MAP_MIN_X + TEXEL_WORLD / 2, Z0 = MAP_MIN_Z + TEXEL_WORLD / 2;
const th = (x, z) => {
  const tx = (x - MAP_MIN_X) / TEXEL_WORLD - 0.5, tz = (z - MAP_MIN_Z) / TEXEL_WORLD - 0.5, q = (a, b) => H[Math.max(0, Math.min(MAP_RES - 1, b)) * MAP_RES + Math.max(0, Math.min(MAP_RES - 1, a))];
  const i = Math.floor(tx), j = Math.floor(tz), u = tx - i, v = tz - j;
  return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v;
};
const twistOf = (cx, cz) => {
  let tw = 0; const n = CHUNK_W / TEXEL_WORLD, q = (x, z) => H[z * MAP_RES + x];
  for (let z = cz * n; z < Math.min(MAP_RES - 1, (cz + 1) * n); z++) for (let x = cx * n; x < Math.min(MAP_RES - 1, (cx + 1) * n); x++)
    if (Math.max(q(x, z), q(x + 1, z), q(x, z + 1), q(x + 1, z + 1)) > 0) tw = Math.max(tw, Math.abs(q(x, z) + q(x + 1, z + 1) - q(x + 1, z) - q(x, z + 1)));
  return tw;
};
const reliefOf = (cx, cz) => {
  if (twistOf(cx, cz) <= 0.8) return 0;
  const n = CHUNK_W / TEXEL_WORLD; let mn = Infinity, mx = -Infinity;
  for (let z = cz * n; z <= Math.min(MAP_RES - 1, (cz + 1) * n); z++) for (let x = cx * n; x <= Math.min(MAP_RES - 1, (cx + 1) * n); x++) { const h = H[z * MAP_RES + x]; mn = Math.min(mn, h); mx = Math.max(mx, h); }
  return mx - mn;
};
let worstGap = 0, worstRatio = 0;
for (let cz = 0; cz < CHUNKS; cz++) for (let cx = 0; cx < CHUNKS; cx++) for (const axis of [0, 1]) {   // 每塊的右邊與下邊
  const ox = X0 + cx * CHUNK_W, oz = Z0 + cz * CHUNK_W, at = t => (axis ? th(ox + t, oz + CHUNK_W) : th(ox + CHUNK_W, oz + t));
  let vis = false;
  for (let t = 0; t <= CHUNK_W; t += 0.5) if (at(t) > -0.05) { vis = true; break; }
  if (!vis) continue;
  const tw = reliefOf(cx, cz), tw2 = reliefOf(Math.min(CHUNKS - 1, cx + (axis ? 0 : 1)), Math.min(CHUNKS - 1, cz + axis));                                          // 整條邊都在水面下很深:看不到
  for (let a = LOD_HALF; a < LODS.length; a++) {
    const s = LODS[a];
    for (let t = 0; t < CHUNK_W; t += 0.25) {
      const k = Math.floor(t / s) * s, u = (t - k) / s, coarse = at(k) * (1 - u) + at(k + s) * u, g = Math.abs(coarse - at(t));
      if (at(t) < -0.5 && coarse < -0.5) continue;
      // 島面(半徑 62)固定 .5 以內,沒有更粗的級
      const px = axis ? ox + t : ox + CHUNK_W, pz = axis ? oz + CHUNK_W : oz + t;
      if (a > LOD_HALF && Math.hypot(px + 15, pz) < 62) continue;
      const lim = coarse > at(t) ? Math.min(skirtDepth(s, tw), skirtDepth(s, tw2)) : Math.min(skirtDepth(LODS[0], tw), skirtDepth(LODS[0], tw2));   // 高的那一側的裙邊要蓋得到低的那一側
      worstGap = Math.max(worstGap, g); worstRatio = Math.max(worstRatio, g / lim);
    }
  }
}
console.log(`LOD 接縫:最大高度差 ${worstGap.toFixed(3)},佔兩側裙邊 ${(worstRatio * 100).toFixed(0)}%`);
if (worstRatio > 1) fail('裙邊蓋不住 LOD 接縫');
const need = (cx, cz) => { const tw = twistOf(cx, cz); return tw <= 0.2 ? LOD_HALF : tw <= 0.8 ? 1 : 0; };
let maxErr = 0, over = 0, n = 0, seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), memo = new Map();
for (let k = 0; k < 200000; k++) {
  const x = -15 + (rnd() - 0.5) * 80, z = (rnd() - 0.5) * 80;
  if (Math.hypot(x + 15, z) > 40) continue;
  const cx = Math.floor((x - X0) / CHUNK_W), cz = Math.floor((z - Z0) / CHUNK_W), key = cx * 99 + cz;
  if (!memo.has(key)) memo.set(key, LODS[need(cx, cz)]);
  const s = memo.get(key), i = Math.floor((x - X0) / s), j = Math.floor((z - Z0) / s), u = (x - X0) / s - i, v = (z - Z0) / s - j, p = (a, b) => th(X0 + (i + a) * s, Z0 + (j + b) * s);
  const a = p(0, 0), b = p(1, 0), c = p(0, 1), d = p(1, 1), t1 = u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v), t0 = th(x, z);
  if (t0 <= 0.02) continue;
  n++; const e = Math.abs(t1 - t0); maxErr = Math.max(maxErr, e); if (e > 0.05) over++;
}
console.log(`島面高度誤差:最大 ${maxErr.toFixed(4)},> .05 的比例 ${(over / n * 100).toFixed(3)}%(${n} 點)`);
if (maxErr > 0.05) fail('島面高度誤差超過 .05');

// ── (b) ──
const srv = await startServer(), browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--headless=new', '--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
let total = 0, shots = 0, bg = 0;
try {
  const ctx = await newCtx(browser, { w: 1280, h: 800 }), page = await ctx.newPage();
  await boot(page, srv.url + (srv.url.includes('?') ? '&' : '?') + 'hd2dview=flags');
  await page.waitForTimeout(1500);
  if (!await page.evaluate(() => globalThis.__mistvaleView.hd2dRenderer()?.isFull)) throw new Error('不是 hd2d-full');
  // 直接在 present() 之後讀 GL 畫布(不受 DOM 名牌與按鈕影響)
  await page.evaluate(() => {
    const hd = globalThis.__mistvaleView.hd2dRenderer(), gl = hd.gl, present = hd.present;
    hd.present = () => {
      present(); if (!globalThis.__want) return; globalThis.__want = false;
      const W = hd.canvas.width, H = hd.canvas.height, d = new Uint8Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, d);
      globalThis.__px = { d, W, H };
    };
  });
  const spots = [[-9, 5], [-9, -14], [8, 5], [-26, 5], [-9, 22], [4, -30]];
  for (const pitch of [14, 32, 66]) for (const zoom of [0, 4, 10]) for (const [x, z] of spots) {
    await page.evaluate(([x, z, p, zoom]) => {
      const w = globalThis.__mistvaleView, hd = w.hd2dRenderer(), c = [...document.querySelectorAll('canvas')].find(c => c.style.cursor === 'grab') || document.querySelector('#world');
      w.focus('home'); for (let i = 0; i < zoom; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: 640, clientY: 440, bubbles: true, cancelable: true }));
      hd.setTarget(x, z, 0, true); w.setPitchDeg(p, true);
    }, [x, z, pitch, zoom]);
    await page.waitForTimeout(350);
    const r = await page.evaluate(async () => {
      globalThis.__px = null; globalThis.__want = true;
      for (let i = 0; i < 60 && !globalThis.__px; i++) await new Promise(r => setTimeout(r, 25));
      const { d, W, H } = globalThis.__px, solid = (x, y) => d[(y * W + x) * 4] + d[(y * W + x) * 4 + 1] + d[(y * W + x) * 4 + 2] > 90;
      let n = 0, sky = 0; const at = [];
      for (let y = 4; y < H - 4; y++) for (let x = 4; x < W - 4; x++) {
        if (solid(x, y)) continue;
        sky++;
        // 左右與上下 4 px 內兩側都是地形/物件 → 針孔;單向兩側 2 px 內都是 → 細縫
        const L = solid(x - 4, y) || solid(x - 3, y), R = solid(x + 4, y) || solid(x + 3, y), U = solid(x, y - 4) || solid(x, y - 3), D = solid(x, y + 4) || solid(x, y + 3);
        // 只看水面上的地形(亮藍;水下的地形是暗藍,看不到):樹枝、欄杆、角色輪廓之間本來就會露出天空
        const T = (a, b) => d[(b * W + a) * 4 + 2] > 200 && d[(b * W + a) * 4] < 90 && d[(b * W + a) * 4 + 1] < 90;
        if (L && R && U && D && (T(x - 4, y) || T(x - 3, y)) && (T(x + 4, y) || T(x + 3, y)) && (T(x, y - 4) || T(x, y - 3)) && (T(x, y + 4) || T(x, y + 3))) { n++; if (at.length < 4) at.push([x, H - 1 - y]); }
      }
      return { n, sky, at };
    });
    shots++; total += r.n; bg += r.sky;
    if (r.n) console.log(`  俯角 ${pitch} 縮放 ${zoom} 位置 ${x},${z}:${r.n} 個穿透像素 ${JSON.stringify(r.at)}`);
  }
  await ctx.close();
} finally { await browser.close(); srv.stop(); }
console.log(`裂縫:${shots} 個角度,穿透像素 ${total}(背景像素 ${bg})`);
if (total) fail('有穿透像素');
console.log(bad ? `FAIL ${bad}` : 'PASS: hd2d-full 地形無裂縫、島面高度誤差 < .05');
process.exit(bad ? 1 : 0);
