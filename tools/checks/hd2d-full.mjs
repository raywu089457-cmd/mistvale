// hd2d-full.mjs — HD-2D 全套管線的畫面驗收(規格 docs/HD2D-FULL.md 第 5 節)。
// 用法:node tools/checks/hd2d-full.mjs [--quick]        (TARGET 設了就用那台伺服器,否則自己開臨時伺服器)
//   --quick:精簡版(桌機四時段、靜止無網點、強度連續、debug view、退路),給 verify:quick 用;完整版再加直向/橫向、天空海色帶、
//           UI 文字一致、地形無裂縫、context lost/restored、幀時間、光暈與對焦演出。
// 全部用截圖像素分析(在頁面內解 PNG),截圖放 output/hd2d-full/w2b/shots/。結束碼 0 = 全過。
import * as L from './fix-a-lib.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { DEBUG_VIEWS } from '../../src/hd2d-full/glsl-post.js';

const QUICK = process.argv.includes('--quick');
const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);   // 除錯用:--only=6,7 只跑指定段落
const sec = n => !ONLY.length || ONLY.includes(String(n));
const OUT = path.join(L.ROOT, 'output/hd2d-full/w2b/shots'); fs.mkdirSync(OUT, { recursive: true });
const srv = await L.startServer();
const base = srv.url + (srv.url.includes('?') ? '' : '?preview=1');
const withQ = q => base + (base.includes('?') ? '&' : '?') + q;
const fails = [], lines = [];
const rep = (ok, msg) => { lines.push((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };
const num = v => (Number.isFinite(v) ? +v.toFixed(3) : v);

// ── 頁面內的像素分析(傳入 PNG base64)────────────────────────────────────
const ANALYZE = async ([b64, ops]) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const W = img.naturalWidth, H = img.naturalHeight, cv = new OffscreenCanvas(W, H), cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0); const D = cx.getImageData(0, 0, W, H).data;
  const lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lum[i] = 0.2126 * D[i * 4] + 0.7152 * D[i * 4 + 1] + 0.0722 * D[i * 4 + 2];
  const R = r => ({ x0: Math.max(0, Math.round(r[0])), y0: Math.max(0, Math.round(r[1])), x1: Math.min(W, Math.round(r[2])), y1: Math.min(H, Math.round(r[3])) });
  const median = a => { if (!a.length) return 0; const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };
  const out = { W, H };
  for (const [name, op] of Object.entries(ops)) {
    const r = R(op.rect || [0, 0, W, H]);
    if (op.type === 'mean') { let s = 0, n = 0, s2 = 0; for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) { const v = lum[y * W + x]; s += v; s2 += v * v; n++; } const m = s / Math.max(1, n); out[name] = { mean: m, std: Math.sqrt(Math.max(0, s2 / Math.max(1, n) - m * m)) }; }
    else if (op.type === 'dither') {   // 平坦區塊的 2×2 / 4×4 週期高頻棋盤能量(中位數,孤立的 sprite 邊緣不算)
      const e2 = [], e4 = [], c2 = [], c4 = [], B = 16; const gs = new Float64Array(16), gn = new Float64Array(16), hs = new Float64Array(16), hn = new Float64Array(16), G = op.grid;
      for (let by = r.y0; by + B + 2 < r.y1; by += B) for (let bx = r.x0; bx + B + 2 < r.x1; bx += B) {
        if (op.mask && op.mask.some(m => bx - 2 < m[2] && bx + B + 4 > m[0] && by - 2 < m[3] && by + B + 4 > m[1])) continue;   // 壓在 DOM 介面(任務鈕、面板)上的區塊不算:量的是世界畫面,不是 HUD
        let a = 0, b = 0, n = 0, gm = 0, sa = 0, sb = 0; const cs = new Float64Array(16), cn = new Float64Array(16), rs = new Float64Array(16), rn = new Float64Array(16); let tot = 0;
        // 先擬合整塊的平面(平均 + x/y 斜率)再扣掉:天空/海面的緩慢漸層不是網點,不能算進相位偏差(網點是零均值的週期圖樣,不受扣平面影響)
        let pm = 0, px = 0, py = 0; for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) { const v = lum[y * W + x]; pm += v; px += (x - bx - 7.5) * v; py += (y - by - 7.5) * v; }
        pm /= B * B; px /= B * B * 21.25; py /= B * B * 21.25;   // Σ(x-7.5)² 每格平均 = 21.25
        for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) {
          const i = y * W + x, lv = lum[i] - (pm + px * (x - bx - 7.5) + py * (y - by - 7.5)); { const k = (y & 3) * 4 + (x & 3); cs[k] += lv; cn[k]++; tot += lv; if (G) { const k2 = (Math.floor((1 - (y + 0.5) / H) * G[1]) & 3) * 4 + (Math.floor((x + 0.5) / W * G[0]) & 3); rs[k2] += lv; rn[k2]++; } }
          const ca = lum[i] - lum[i + 1] - lum[i + W] + lum[i + W + 1], cb = lum[i] - lum[i + 2] - lum[i + 2 * W] + lum[i + 2 * W + 2];
          a += Math.abs(ca); b += Math.abs(cb);
          sa += ((x + y) & 1) ? -ca : ca;                          // 同相位累加:棋盤網點會同號相加,自然紋理會互相抵消
          sb += (((x >> 1) + (y >> 1)) & 1) ? -cb : cb;
          gm += Math.abs(lum[i] - lum[i + 1]) + Math.abs(lum[i] - lum[i + W]); n++;
        }
        if (gm / n < 6) { e2.push(a / n); e4.push(b / n); c2.push(Math.abs(sa) / n); c4.push(Math.abs(sb) / n); for (let k = 0; k < 16; k++) { gs[k] += cs[k] - cn[k] * (tot / n); gn[k] += cn[k]; if (G) { hs[k] += rs[k] - rn[k] * (tot / n); hn[k] += rn[k]; } } }      // 只看平坦(梯度小)的區塊
      }
      out[name] = { e2: median(e2), e4: median(e4), c2: median(c2), c4: median(c4), ph: (() => { let q = 0; for (let k = 0; k < 16; k++) { const d = gn[k] ? gs[k] / gn[k] : 0; q += d * d; } return Math.sqrt(q / 16); })(), phR: (() => { let q = 0; for (let k = 0; k < 16; k++) { const d = hn[k] ? hs[k] / hn[k] : 0; q += d * d; } return Math.sqrt(q / 16); })(), blocks: e2.length };
    } else if (op.type === 'bands') {   // 逐列/逐行掃梯度跳變:一階差分突然比鄰近大很多,而且同一條線上大多數掃描線都在同一處跳 = 色帶硬邊
      const T = op.T || 9, water = (x, y) => { const i = (y * W + x) * 4; return D[i + 2] - D[i] >= 10 && D[i + 2] >= D[i + 1] - 4; };
      const stat = { col: { hit: new Map(), cov: new Map(), scans: 0 }, row: { hit: new Map(), cov: new Map(), scans: 0 } };
      // px(i) = 第 i 格在整張圖的索引;pos(i) = 沿掃描方向的絕對座標
      const scan = (n, get, tag, pos) => {
        const S = stat[tag]; S.scans++;
        const d = new Float32Array(n - 1); for (let i = 0; i < n - 1; i++) d[i] = get(i + 1) - get(i);
        const ad = Array.from(d, Math.abs), med = median(ad);
        for (let i = 0; i < n; i++) S.cov.set(pos(i), (S.cov.get(pos(i)) || 0) + 1);
        for (let i = 0; i < n - 1; i++) {
          const v = ad[i]; if (v < T) continue;
          let nb = 0; for (let j = Math.max(0, i - 3); j <= Math.min(n - 2, i + 3); j++) if (j !== i) nb = Math.max(nb, ad[j]);
          if (v > 3 * nb + 2 && v > 4 * med + 2) { const q = pos(i); const e = S.hit.get(q) || { n: 0, max: 0 }; e.n++; e.max = Math.max(e.max, v); S.hit.set(q, e); }
        }
      };
      const runs = (n, px, tag, pos) => {   // op.water:只掃連續的水色像素
        if (!op.water) return scan(n, i => lum[px(i)], tag, pos);
        let a = 0;
        for (let i = 0; i <= n; i++) {
          const ok = i < n && water(px(i) % W, Math.floor(px(i) / W));
          if (!ok) { if (i - a >= 24) { const a0 = a; scan(i - a, j => lum[px(a0 + j)], tag, j => pos(a0 + j)); } a = i + 1; }
        }
      };
      if (op.axis !== 'x') for (let x = r.x0; x < r.x1; x += 4) runs(r.y1 - r.y0, i => (r.y0 + i) * W + x, 'col', i => r.y0 + i);
      if (op.axis !== 'y') for (let y = r.y0; y < r.y1; y += 4) runs(r.x1 - r.x0, i => y * W + r.x0 + i, 'row', i => r.x0 + i);
      let flagged = 0, worst = null, lines = stat.col.scans + stat.row.scans;
      for (const tag of ['col', 'row']) {
        const S = stat[tag];
        for (const [q, e] of S.hit) {
          const n3 = e.n + (S.hit.get(q - 1)?.n || 0) + (S.hit.get(q + 1)?.n || 0), cov = S.cov.get(q) || 0;
          if (cov >= 8 && n3 >= 0.5 * cov) { flagged++; if (!worst || e.max > worst.v) worst = { tag, at: q, v: +e.max.toFixed(1), hits: n3, cov }; }
        }
      }
      out[name] = { flagged, lines, worst };
    } else if (op.type === 'color') {   // 指定顏色(±tol)的像素數與平均色(量 UI 文字像素有沒有被調色)
      const res = [];
      for (const rr of op.rects) {
        const q = R(rr); let n = 0, sr = 0, sg = 0, sb = 0;
        for (let y = q.y0; y < q.y1; y++) for (let x = q.x0; x < q.x1; x++) { const i = (y * W + x) * 4; if (Math.abs(D[i] - op.c[0]) <= op.tol && Math.abs(D[i + 1] - op.c[1]) <= op.tol && Math.abs(D[i + 2] - op.c[2]) <= op.tol) { n++; sr += D[i]; sg += D[i + 1]; sb += D[i + 2]; } }
        res.push({ n, avg: n ? [sr / n, sg / n, sb / n] : null });
      }
      out[name] = res;
    } else if (op.type === 'holes') {   // 地形裂縫:albedo 檢視裡,四周都有內容、自己卻是純黑的孤立像素
      let cnt = 0; const pts = [];
      for (let y = r.y0 + 3; y < r.y1 - 3; y += 1) for (let x = r.x0 + 3; x < r.x1 - 3; x += 1) {
        if (lum[y * W + x] > 3) continue;
        const nb = [lum[y * W + x - 3], lum[y * W + x + 3], lum[(y - 3) * W + x], lum[(y + 3) * W + x]];
        if (nb.every(v => v > 24)) { cnt++; if (pts.length < 20000) pts.push(y * W + x); }
      }
      out[name] = { holes: cnt, pts };
    }
  }
  return out;
};
const an = async (page, buf, ops) => page.evaluate(ANALYZE, [buf.toString('base64'), ops]);
const shot = async (page, name, opts = {}) => { const buf = await page.screenshot(opts); fs.writeFileSync(path.join(OUT, name + '.png'), buf); return buf; };

const ERR_IGNORE = /AudioContext|CONTEXT_LOST|WebGL: INVALID_OPERATION: (?:uniform|bindTexture)|favicon|ResizeObserver/i;
function watch(page, store) {
  page.on('console', m => { if (m.type() === 'error' && !ERR_IGNORE.test(m.text())) store.push(m.text().slice(0, 200)); });
  page.on('pageerror', e => store.push('pageerror: ' + e.message.slice(0, 200)));
}
const slotClick = (page, slot) => page.evaluate(s => document.querySelector(`#hd2d-cam [data-action=nightSlot][data-slot=${s}]`)?.click(), slot);
const retroGrid = async page => { const [iw, ih] = await hd(page, 'stats').then(x => x.sceneRes); const wi = Math.min(640, iw); return [wi, wi * ih / iw]; };
const hd = (page, fn, ...a) => page.evaluate(([fn, a]) => { const h = __mistvaleView.hd2dRenderer(), v = h?.[fn]; return typeof v === 'function' ? v.apply(h, a) : v; }, [fn, a]);
// 內容區裡被 DOM 介面蓋住的範圍(任務鈕、面板、按鈕…):在區域內取樣,最上層元素不是世界畫布就記下它的外框。
// 橫向小視窗(844×390)裡 #hv-quest 比 20% 寬,會伸進內容區;它是 DOM 面板(有自己的漸層底),不是 HD-2D 渲染的輸出
const hudMask = (page, r) => page.evaluate(([x0, y0, x1, y1]) => {
  const seen = new Map(), cv = document.querySelector('canvas#world');
  for (let y = y0; y < y1; y += 6) for (let x = x0; x < x1; x += 6) {
    const e = document.elementFromPoint(x, y); if (!e || e === cv || e === document.body || e === document.documentElement || e.tagName === 'CANVAS') continue;
    const b = e.getBoundingClientRect(); seen.set(e, [b.left, b.top, b.right, b.bottom]);
  }
  return [...seen.values()];
}, r);
const SLOTS = ['day', 'dusk', 'night', 'late'];
const VIEW_LIST = QUICK ? { desktop: L.VIEWS.desktop } : { desktop: L.VIEWS.desktop, phone: L.VIEWS.phone, land: L.VIEWS.land };
// 內容區(排掉左上資源、右上按鈕、底欄):用比例算,各視窗通用
const content = (w, h) => [w * 0.2, h * 0.14, w * 0.8, h * 0.86];

const b = await L.launch();
const base0 = {};
try {
  // ═════ 1. 四時段 × 視窗:主控台零錯誤、非空白、時段亮度順序、靜止無網點 ═════
  for (const [vname, v] of sec(1) ? Object.entries(VIEW_LIST) : []) {
    const ctx = await L.newCtx(b, v), page = await ctx.newPage(), errs = [];
    watch(page, errs);
    await L.boot(page, base); await page.waitForTimeout(1500);
    const isFull = await hd(page, 'isFull');
    rep(!!isFull, `${vname}: 預設用新管線 (isFull)`);
    {   // 畫面色調/雨濕氣疊層改在調色 pass 內算:DOM 的 CSS 漸層會被瀏覽器加固定在螢幕格的 ordered dither(手機上 2×2/4×4 網點的來源)
      const ov = await page.evaluate(() => ({ cls: document.documentElement.classList.contains('hd2d-grade'), sg: getComputedStyle(document.querySelector('#screen-grade')).display, rt: getComputedStyle(document.querySelector('#rain-tint')).display }));
      rep(ov.cls && ov.sg === 'none' && ov.rt === 'none', `${vname}: DOM 漸層疊層(#screen-grade/#rain-tint)讓位給調色 pass (class ${ov.cls}, ${ov.sg}/${ov.rt})`);
    }
    const means = {}, dith = {};
    for (const s of SLOTS) {
      await slotClick(page, s); await page.waitForTimeout(vname === 'desktop' ? 2800 : 2200);
      const buf = await shot(page, `${s}-${vname}`); const grid = await retroGrid(page);
      const mask = await hudMask(page, content(v.w, v.h));
      let r = await an(page, buf, { all: { type: 'mean', rect: content(v.w, v.h) }, d: { type: 'dither', rect: content(v.w, v.h), grid, mask } });
      // 網點是靜止的,每一張都量得到;雨絲、走動的單位不是。不合格就再拍,連三張都不合格才算(正對照:故意加的網點 12 個畫面 ×3 張全不合格)
      const clean = d => d.blocks >= 4 && d.ph < 0.6 && d.phR < 0.3 && d.c2 < 0.6 && d.c4 < 0.6; let tries = 1;
      while (!clean(r.d) && tries < 3) { tries++; await page.waitForTimeout(900); r = { all: r.all, d: (await an(page, await shot(page, `${s}-${vname}`), { d: { type: 'dither', rect: content(v.w, v.h), grid, mask: await hudMask(page, content(v.w, v.h)) } })).d }; }
      means[s] = r.all.mean; dith[s] = r.d;
      rep(r.all.std > 6, `${vname}/${s}: 非空白 (亮度標準差 ${num(r.all.std)})`);
      const dg = await page.evaluate(() => { const h = __mistvaleView.hd2dRenderer(), g = h.governor?.(); return `${h.isFull ? 'full' : 'old'} gov${g ? g.tier : '?'} ${h.stats().sceneRes.join('x')} ${h.cwStats().rainOn ? 'rain' : 'clear'} ${document.documentElement.classList.contains('hd2d-grade') ? 'grade-in-shader' : 'DOM-overlay'}`; });   // 失敗時要看得出是不是降級/掉 context/雨
      // 正對照(2026-12-01):輸出端故意加 ±1 階 2×2 → c2≈4;加 ±1.5 階 4×4 → c2≈3.1、ph .76–.92(只看 ph<.9 會漏掉一半)。乾淨畫面 c2 ≤ .29、c4 ≤ .39、ph ≤ .38。平坦區塊太少 = 量不到,不算過
      rep(clean(r.d), `${vname}/${s}: 靜止畫面無 2×2/4×4 網點 (4×4 全域相位偏差 螢幕格 ${num(r.d.ph)} / 內部格 ${num(r.d.phR)}; c2 ${num(r.d.c2)}, c4 ${num(r.d.c4)}; 能量 e2 ${num(r.d.e2)}, e4 ${num(r.d.e4)}, ${r.d.blocks} 平坦區塊; ${dg}; 第 ${tries} 張)`);
    }
    rep(means.day > means.night + 12 && means.dusk > means.late && means.day > means.dusk, `${vname}: 時段亮度 白 ${num(means.day)} > 昏 ${num(means.dusk)}, 夜 ${num(means.night)} / 深 ${num(means.late)}`);
    if (vname === 'desktop') {
      {   // 深要比夜暗(2026-12-01 量到過反過來:夜 61.8、深 67.0)。固定晴天,不然雨會改曝光
        // 2026-12-04:2026-12-04 的 verify:quick 在這裡偶發失敗(夜 56.19 → 深 57.86),單獨重跑 4 次都是 0.90–0.91。
        // 原因是只拍一張:時段切換後參數還在緩動,機器忙的時候會拍到偏亮的過渡幀。改成等穩下來再拍三張取中位數。
        const lum = {};
        for (const q of ['night', 'late']) {
          await page.evaluate(() => { __mistvaleGame.state.time = 60; }); await slotClick(page, q); await page.waitForTimeout(6000);
          const picks = [];
          for (let k = 0; k < 3; k++) { picks.push((await an(page, await shot(page, `clear-${q}-desktop`), { m: { type: 'mean', rect: content(v.w, v.h) } })).m.mean); await page.waitForTimeout(1500); }
          picks.sort((a, b) => a - b); lum[q] = picks[1];
        }
        rep(lum.late < lum.night * 0.96, `desktop: 晴天「深」比「夜」暗 (夜 ${num(lum.night)} → 深 ${num(lum.late)},各取三張中位數)`);
      }
      // 正對照:「像素顆粒」(quant)開啟時,同一個偵測器要抓得到
      await slotClick(page, 'day'); await page.waitForTimeout(1500);
      await page.evaluate(() => __mistvaleView.hd2dRenderer().setCwOptions({ quant: true })); await page.waitForTimeout(1200);
      const on = await an(page, await shot(page, 'quant-on-desktop'), { d: { type: 'dither', rect: content(v.w, v.h), grid: await retroGrid(page), mask: await hudMask(page, content(v.w, v.h)) } });
      await page.evaluate(() => __mistvaleView.hd2dRenderer().setCwOptions({ quant: false })); await page.waitForTimeout(800);
      rep(on.d.phR > 3 * dith.day.phR + 0.6, `desktop: 像素顆粒開啟時偵測器有反應 (內部格相位偏差 開 ${num(on.d.phR)} vs 關 ${num(dith.day.phR)})`);
      base0.dither = dith;
    }
    rep(errs.length === 0, `${vname}: 主控台零錯誤${errs.length ? ' — ' + errs[0] : ''}`);
    await ctx.close();
  }

  // ═════ 2. 效果強度 0→100(每 10)平均亮度連續 ═════
  if (sec(2)) {
    const ctx = await L.newCtx(b, L.VIEWS.desktop), page = await ctx.newPage(), errs = []; watch(page, errs);
    await L.boot(page, base); await page.waitForTimeout(1200);
    // 暫停並固定晴天:開機約 24 秒(遊戲時間)雨會停,那一刻亮度自己掉 5 階再回升,會被誤當成強度跳變(2026-12-01 查到)。再等 12 秒讓地面乾得差不多
    await page.evaluate(() => { __mistvaleGame.state.paused = true; __mistvaleGame.state.time = 60; });
    await slotClick(page, 'dusk'); await page.waitForTimeout(12000);
    const seq = [], r0 = content(1440, 900);
    for (let s = 0; s <= 100; s += (QUICK ? 20 : 10)) {
      await hd(page, 'setCwStrength', s / 100, { userIntent: true }); await page.waitForTimeout(900);
      const ms = [];   // 雨絲/動物走動會讓單張亮度抖 ±2:每個強度取三張的中位數
      for (let k = 0; k < 3; k++) { const r = await an(page, await shot(page, `strength-${String(s).padStart(3, '0')}`), { m: { type: 'mean', rect: r0 } }); ms.push(r.m.mean); if (k < 2) await page.waitForTimeout(350); }
      seq.push(ms.sort((a, c) => a - c)[1]);
    }
    const steps = seq.slice(1).map((v, i) => Math.abs(v - seq[i])), range = Math.max(...seq) - Math.min(...seq);
    rep(Math.max(...steps) <= 3.5, `強度 0→100 平均亮度連續:${seq.map(v => v.toFixed(1)).join(' → ')} (最大一步 ${num(Math.max(...steps))}, 範圍 ${num(range)})`);
    rep(errs.length === 0, `強度掃描: 主控台零錯誤${errs.length ? ' — ' + errs[0] : ''}`);
    await hd(page, 'setCwStrength', 1, { userIntent: true });
    await ctx.close();
  }

  // ═════ 3. debug view 都能出圖且非空白 ═════
  if (sec(3)) {
    const ctx = await L.newCtx(b, L.VIEWS.desktop), page = await ctx.newPage(), errs = []; watch(page, errs);
    await L.boot(page, base); await page.waitForTimeout(1500);
    const views = DEBUG_VIEWS.filter(Boolean), res = [];
    for (const name of views) {
      await hd(page, 'setDebugView', name); await page.waitForTimeout(900);
      const r = await an(page, await shot(page, `view-${name}`), { m: { type: 'mean', rect: content(1440, 900) } });
      res.push(`${name}:${r.m.std.toFixed(0)}`);
      rep(r.m.std > 2, `hd2dview=${name} 出圖非空白 (σ ${num(r.m.std)})`);
    }
    await hd(page, 'setDebugView', '');
    rep(errs.length === 0, `debug view 主控台零錯誤${errs.length ? ' — ' + errs[0] : ''}`);
    await ctx.close();
  }

  if (!QUICK) {
    // ═════ 4. 天空/海無硬邊色帶(低俯角看得到天空與海)＋ UI 文字一致 ═════
    if (sec(4)) {
      {   // 偵測器自測(正對照):人工做一張漸層圖,有/沒有一道 12 階的硬邊;偵測器要分得出來
        const ctx0 = await L.newCtx(b, { w: 400, h: 300 }), pg = await ctx0.newPage();
        const mk = step => pg.evaluate(st => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); for (let y = 0; y < 300; y++) { const v = 60 + y * 0.3 + (st && y >= 150 ? 12 : 0); x.fillStyle = `rgb(${v},${v + 10},${v + 40})`; x.fillRect(0, y, 400, 1); } return c.toDataURL('image/png').split(',')[1]; }, step);
        const smooth = await an(pg, Buffer.from(await mk(false), 'base64'), { v: { type: 'bands', rect: [0, 0, 400, 300], axis: 'y', T: 7 } });
        const hard = await an(pg, Buffer.from(await mk(true), 'base64'), { v: { type: 'bands', rect: [0, 0, 400, 300], axis: 'y', T: 7 } });
        rep(smooth.v.flagged === 0 && hard.v.flagged >= 1, `色帶偵測器自測: 平滑漸層 ${smooth.v.flagged} 條、含 12 階硬邊 ${hard.v.flagged} 條`);
        await ctx0.close();
      }
      const ctx = await L.newCtx(b, L.VIEWS.desktop), page = await ctx.newPage(), errs = []; watch(page, errs);
      await L.boot(page, base); await page.waitForTimeout(1500);
      await page.evaluate(() => __mistvaleView.setPitchDeg(14, true));
      for (const s of SLOTS) {
        await slotClick(page, s); await page.waitForTimeout(2600);
        const r = await an(page, await shot(page, `lowpitch-${s}`), {
          skyV: { type: 'bands', rect: [380, 8, 1240, 112], axis: 'y', T: 7 }, skyH: { type: 'bands', rect: [380, 8, 1240, 112], axis: 'x', T: 7 },
          seaV: { type: 'bands', rect: [0, 290, 1440, 520], axis: 'y', T: 9, water: true }, seaH: { type: 'bands', rect: [0, 290, 1440, 520], axis: 'x', T: 9, water: true },
        });
        rep(r.skyV.flagged === 0 && r.skyH.flagged === 0, `天空無硬邊色帶 (${s}): 直 ${r.skyV.flagged} 橫 ${r.skyH.flagged} 條線 ${JSON.stringify(r.skyV.worst || r.skyH.worst || '')}`);
        rep(r.seaV.lines + r.seaH.lines > 0 && r.seaV.flagged === 0 && r.seaH.flagged === 0, `海面無硬邊色帶 (${s}): 水面段 ${r.seaV.lines + r.seaH.lines} 條, 直 ${r.seaV.flagged} 橫 ${r.seaH.flagged} 條線 ${JSON.stringify(r.seaV.worst || r.seaH.worst || '')}`);
      }
      // UI 文字像素:地名牌(canvas 內、在所有後處理之後)與 HUD(DOM)在 強度 0/100、日/夜 都一致
      // 暫停模擬：HUD 資源數字在遊戲進行中會一直變（採集／消費），會讓 DOM 文字像素數在四組之間自然浮動
      await page.evaluate(() => { __mistvaleView.setPitchDeg(32.1, true); if (globalThis.__mistvaleGame) globalThis.__mistvaleGame.state.paused = true; });
      const grab = async tag => {
        await page.waitForTimeout(1500);
        const labels = await page.evaluate(() => (globalThis.__mistvaleMapLabels?.().labels || []).filter(l => l.built).slice(0, 12).map(l => [l.x, l.y, l.x + l.w, l.y + l.h]));
        const buf = await shot(page, 'ui-' + tag);
        return { buf, labels };
      };
      const sets = [];
      for (const [tag, slot, st] of [['day-100', 'day', 1], ['day-0', 'day', 0], ['night-100', 'night', 1], ['night-0', 'night', 0]]) {
        await slotClick(page, slot); await hd(page, 'setCwStrength', st, { userIntent: true }); await page.waitForTimeout(2200);
        const g = await grab(tag); sets.push({ tag, ...g });
      }
      // 以第一組的地名牌位置量其它組(同一視角,位置相同)
      const rects = sets[0].labels;
      const cols = [];
      // HUD sample: inside the opaque top resource plate, so the world behind cannot leak into the count
      const hudRect = await page.evaluate(() => {
        const r = document.querySelector('#topbar .treasury')?.getBoundingClientRect();
        return r && r.width > 20 && r.height > 12 ? [Math.round(r.left + 4), Math.round(r.top + 4), Math.round(r.right - 4), Math.round(r.bottom - 4)] : [80, 16, 156, 100];
      });
      for (const s of sets) { const r = await an(page, s.buf, { t: { type: 'color', rects, c: [244, 236, 214], tol: 5 }, hud: { type: 'color', rects: [hudRect], c: [255, 240, 200], tol: 40 } }); cols.push(r); }
      const tot = r => r.t.reduce((a, q) => a + q.n, 0), avg = r => { let n = 0, sr = 0; for (const q of r.t) if (q.avg) { n += q.n; sr += q.avg[0] * q.n; } return n ? sr / n : 0; };
      const t0 = tot(cols[0]);
      rep(t0 > 150, `地名牌文字像素在場 (${t0} 個)`);
      for (let i = 1; i < cols.length; i++) rep(Math.abs(tot(cols[i]) - t0) <= t0 * 0.10 && Math.abs(avg(cols[i]) - avg(cols[0])) <= 3, `地名牌文字像素一致 ${sets[0].tag} vs ${sets[i].tag}: ${t0} → ${tot(cols[i])}, R ${num(avg(cols[0]))} → ${num(avg(cols[i]))}`);
      const hudN = cols.map(c => c.hud[0].n);
      rep(Math.max(...hudN) - Math.min(...hudN) <= Math.max(6, Math.max(...hudN) * 0.05), `HUD 文字像素一致 (${hudN.join('/')})`);
      await hd(page, 'setCwStrength', 1, { userIntent: true });
      rep(errs.length === 0, `色帶/UI 文字: 主控台零錯誤${errs.length ? ' — ' + errs[0] : ''}`);
      await ctx.close();
    }

    // ═════ 5. 地形無裂縫(albedo 檢視、三個俯角、兩個位置)═════
    if (sec(5)) {
      const ctx = await L.newCtx(b, L.VIEWS.desktop), page = await ctx.newPage(), errs = []; watch(page, errs);
      await L.boot(page, base); await page.waitForTimeout(1500);
      // The sky between branches is also black in albedo. Inspect the ground under the trees.
      await hd(page, 'setDebugView', 'terrain');
      rep((await hd(page, 'stats')).debugView === 'terrain', 'Terrain-only debug view enabled');
      for (const pitch of [13, 32, 68]) for (const where of ['village', 'meadow']) {
        await page.evaluate(([p, w]) => { const v = __mistvaleView; v.setPitchDeg(p, true); v.focus(w === 'village' ? 'hall' : 'forge'); if (w === 'meadow') v.zoomTo(1.2); }, [pitch, where]);
        await page.waitForTimeout(1800);
        // Check repeatable gaps in two nonblank frames, at the same coordinates.
        const rect = [380, 130, 1240, 780], ops = { h: { type: 'holes', rect }, m: { type: 'mean', rect } };
        const r1 = await an(page, await shot(page, `terrain-${pitch}-${where}`), ops);
        await page.waitForTimeout(700);
        const r2 = await an(page, await shot(page, `terrain-${pitch}-${where}-b`), ops);
        rep(r1.m.std > 6 && r2.m.std > 6, `Terrain visible in both frames at ${pitch}° ${where}`);
        const first = new Set(r1.h.pts), still = r2.h.pts.filter(q => first.has(q)).length;
        rep(still <= 6, `地形無裂縫 俯角 ${pitch}° ${where}: 孤立黑洞 ${still} (兩張都在同一格;單張 ${r1.h.holes}/${r2.h.holes})`);
      }
      await hd(page, 'setDebugView', '');
      // 與 terrainHeight 的誤差由單元測試與 core 報告把關;這裡只看畫面
      rep(errs.length === 0, `地形: 主控台零錯誤${errs.length ? ' — ' + errs[0] : ''}`);
      await ctx.close();
    }

    // ═════ 6. context lost / restored ═════
    if (sec(6)) {
      const ctx = await L.newCtx(b, L.VIEWS.desktop), page = await ctx.newPage(), errs = []; watch(page, errs);
      await L.boot(page, base); await page.waitForTimeout(1500);
      const r1 = await an(page, await shot(page, 'ctx-before'), { m: { type: 'mean', rect: content(1440, 900) } });
      const lost = await page.evaluate(async () => { const h = __mistvaleView.hd2dRenderer(), ext = h.gl.getExtension('WEBGL_lose_context'); if (!ext) return 'noext'; globalThis.__hdKeep = h; globalThis.__hdExt = ext; ext.loseContext(); await new Promise(r => setTimeout(r, 600)); return h.lost || !__mistvaleView.hd2dRenderer(); });
      rep(lost === true, `context lost 被偵測到 (lost=${lost})`);
      await page.evaluate(() => globalThis.__hdExt.restoreContext());
      let back = false;
      for (let i = 0; i < 30 && !back; i++) { await page.waitForTimeout(500); back = await page.evaluate(() => { const h = __mistvaleView.hd2dRenderer(); return !!h && !h.lost; }); }
      await page.waitForTimeout(2500);
      const r2 = await an(page, await shot(page, 'ctx-after'), { m: { type: 'mean', rect: content(1440, 900) } });
      rep(back, 'context restored 後渲染器恢復');
      rep(r2.m.std > 6 && Math.abs(r2.m.mean - r1.m.mean) < 40, `restored 後畫面正常 (均亮 ${num(r1.m.mean)} → ${num(r2.m.mean)}, σ ${num(r2.m.std)})`);
      rep(errs.length === 0, `lost/restored: 主控台零錯誤${errs.length ? ' — ' + errs[0] : ''}`);
      await ctx.close();
    }

    // ═════ 7. 光暈與對焦演出(夜間):可見度 0..1、逐幀連續;選取後對焦演出啟動 ═════
    if (sec(7)) {
      const ctx = await L.newCtx(b, L.VIEWS.desktop), page = await ctx.newPage(), errs = []; watch(page, errs);
      await L.boot(page, base); await page.waitForTimeout(1500);
      await slotClick(page, 'night'); await page.waitForTimeout(3500);
      const seq = [];
      for (let i = 0; i < 12; i++) { seq.push(await hd(page, 'flareStats')); await page.waitForTimeout(120); }
      const all = seq.flat(), keys = [...new Set(all.map(f => f.key))];
      rep(keys.length >= 4, `夜間光暈數量 ${keys.length}`);
      rep(all.every(f => f.vis >= -0.001 && f.vis <= 1.001), '光暈可見度都在 0..1');
      let maxStep = 0; for (const k of keys) { const v = seq.map(s => s.find(f => f.key === k)?.vis).filter(x => x !== undefined); for (let i = 1; i < v.length; i++) maxStep = Math.max(maxStep, Math.abs(v[i] - v[i - 1])); }
      rep(maxStep < 0.45, `光暈可見度逐幀連續 (每 120ms 最大變化 ${num(maxStep)})`);
      rep(all.some(f => f.vis > 0.5), '至少有光暈明顯可見');
      await slotClick(page, 'day'); await page.waitForTimeout(3500);
      const dayF = await hd(page, 'flareStats'); rep(dayF.every(f => f.i < 0.3), `白天光暈強度克制 (最大 ${num(Math.max(0, ...dayF.map(f => f.i)))})`);
      // 對焦演出:選取獵人 → active;取消 → 收回;設定關閉 → 不觸發
      await page.evaluate(() => __mistvaleSelect('hunter:h1')); await page.waitForTimeout(1500);
      const s1 = await hd(page, 'directorState'); rep(s1.active && s1.name === 'select' && s1.apertureMul > 1, `選取獵人 → 對焦演出 (${s1.name}, 光圈 ×${num(s1.apertureMul)})`);
      await page.evaluate(() => __mistvaleSelect(null)); await page.waitForTimeout(1800);
      rep(!(await hd(page, 'directorState')).active, '取消選取 → 演出收回');
      await hd(page, 'setFocusDirector', false); await page.evaluate(() => __mistvaleSelect('hunter:h1')); await page.waitForTimeout(1200);
      rep(!(await hd(page, 'directorState')).active, '設定關閉 → 不觸發');
      rep(errs.length === 0, `光暈/對焦: 主控台零錯誤${errs.length ? ' — ' + errs[0] : ''}`);
      await ctx.close();
    }
  }

  // ═════ 8. 退路:hd2dnofloat、renderer=hd2d1 / gl2d / 2d ═════
  for (const [q, want, label] of sec(8) ? [['hd2dnofloat=1', 'hd2d1', 'hd2dnofloat=1 → 舊 HD-2D'], ['renderer=hd2d1', 'hd2d1', 'renderer=hd2d1'], ...(QUICK ? [] : [['renderer=gl2d', 'gl2d', 'renderer=gl2d'], ['renderer=2d', '2d', 'renderer=2d']])] : []) {
    const ctx = await L.newCtx(b, L.VIEWS.desktop), page = await ctx.newPage(), errs = []; watch(page, errs);
    await L.boot(page, withQ(q)); await page.waitForTimeout(1800);
    const info = await page.evaluate(() => { const st = globalThis.__mistvaleHD2D?.() || {}; const h = __mistvaleView.hd2dRenderer?.(); return { mode: st.mode, isFull: !!h?.isFull, isHD2D: !!h }; });
    const okMode = want === 'hd2d1' ? info.isHD2D && !info.isFull : want === 'gl2d' ? !info.isHD2D && info.mode === 'gl2d' : !info.isHD2D && info.mode === '2d';
    rep(okMode, `${label}: 模式 ${JSON.stringify(info)}`);
    const r = await an(page, await shot(page, 'fallback-' + q.replace(/[^a-z0-9]+/gi, '_')), { m: { type: 'mean', rect: content(1440, 900) } });
    rep(r.m.std > 6, `${label}: 畫面非空白 (σ ${num(r.m.std)})`);
    // 設定頁在舊管線也要有合理狀態(不報錯)
    await L.act(page, 'settings'); await page.waitForTimeout(300); await L.act(page, 'toggleQuality'); await page.waitForTimeout(300);
    const row = await page.evaluate(() => { const t = document.querySelector('#modal-content')?.textContent || ''; return { full: /HD-2D 渲染品質/.test(t), cw: /HD-2D 渲染（相容模式）/.test(t), none: /傳統繪圖/.test(t) }; });
    rep(want === 'hd2d1' ? row.cw && !row.full : want === 'gl2d' || want === '2d' ? row.none : false, `${label}: 設定頁狀態 ${JSON.stringify(row)}`);
    rep(errs.length === 0, `${label}: 主控台零錯誤${errs.length ? ' — ' + errs[0] : ''}`);
    await ctx.close();
  }

  // ═════ 9. 設定頁:新管線的各個控制逐一有效(品質、效果強度、對焦、既有的俯仰/景深/亮度、白昏夜深)═════
  if (sec(9)) {
    const ctx = await L.newCtx(b, L.VIEWS.desktop), page = await ctx.newPage(), errs = []; watch(page, errs);
    await L.boot(page, base); await page.waitForTimeout(1500);
    await L.act(page, 'settings'); await page.waitForTimeout(300); await L.act(page, 'toggleQuality'); await page.waitForTimeout(300);
    const txt = await page.evaluate(() => document.querySelector('#modal-content')?.textContent || '');
    rep(/HD-2D 渲染品質/.test(txt) && /效果強度/.test(txt) && /鏡頭對焦演出/.test(txt) && !/Cinderwatch 渲染/.test(txt), '設定頁有 HD-2D 渲染品質／效果強度／鏡頭對焦演出，沒有 Cinderwatch');
    for (const t of ['low', 'mid', 'high', 'auto']) {
      await page.evaluate(t => document.querySelector(`#modal-content [data-key=hd2dTier][data-value=${t}]`)?.click(), t); await page.waitForTimeout(700);
      const got = await hd(page, 'getTier'); rep(t === 'auto' || got === t, `渲染品質 ${t} → 實際 ${got}`);
    }
    await page.evaluate(() => { const el = document.querySelector('#modal-content #cw-strength'); el.value = '40'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForTimeout(300);
    rep(Math.abs((await hd(page, 'getCwStrength')) - 0.4) < 0.001 && (await page.evaluate(() => localStorage.getItem('mistvale-hd2d-strength'))) === '40', '效果強度滑桿 → 40');
    await page.evaluate(() => document.querySelector('#modal-content [data-key=hd2dFocus][data-value="0"]')?.click()); await page.waitForTimeout(400);
    rep((await page.evaluate(() => localStorage.getItem('mistvale-hd2d-focus'))) === '0', '對焦演出開關存起來');
    await page.evaluate(() => document.querySelector('#modal-content [data-key=hd2dFocus][data-value="1"]')?.click());
    await page.evaluate(() => document.querySelector('#modal [data-action=close],#modal-backdrop [data-action=close]')?.click());
    // 既有拉桿:俯仰、景深、亮度、白昏夜深
    await page.evaluate(() => document.querySelector('#hd2d-cam [data-action=camMenu]')?.click()); await page.waitForTimeout(300);
    await page.evaluate(() => { const el = document.querySelector('#cam-pitch'); el.value = '50'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(900);
    rep(Math.abs((await hd(page, 'pitch')) * 180 / Math.PI - 50) < 1.5, '俯仰拉桿 → 50°');
    await page.evaluate(() => { const el = document.querySelector('#cam-dof'); el.value = '0'; el.dispatchEvent(new Event('input', { bubbles: true })); }); await page.waitForTimeout(300);
    const dof0 = await hd(page, 'getDof');
    await page.evaluate(() => { const el = document.querySelector('#cam-dof'); el.value = '100'; el.dispatchEvent(new Event('input', { bubbles: true })); }); await page.waitForTimeout(300);
    rep(dof0 < 0.05 && Math.abs((await hd(page, 'getDof')) - 1) < 0.05, `景深拉桿 0 → ${num(dof0)}, 100 → ${num(await hd(page, 'getDof'))}`);
    await page.evaluate(() => { const el = document.querySelector('#cam-night'); if (el) { el.value = '80'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } });   // 真拖曳會連發 input 與 change(change 才寫進偏好) await page.waitForTimeout(300);
    rep(Math.abs((await hd(page, 'getNightBright')) - 0.8) < 0.05, `亮度拉桿 → ${num(await hd(page, 'getNightBright'))}`);
    await slotClick(page, 'day'); await page.waitForTimeout(800);   // 起點固定成白天:不然「夜色」起點跟真實時鐘走(晚上八點跑就是 .55),n1 > n0 + 0.5 會因時間而誤判
    const n0 = await hd(page, 'getNightAmount'); await slotClick(page, 'late'); await page.waitForTimeout(800);
    const n1 = await hd(page, 'getNightAmount'); await slotClick(page, 'day'); await page.waitForTimeout(800);
    rep(n0 < 0.2 && n1 > n0 + 0.5 && (await hd(page, 'getNightAmount')) < 0.2, `白昏夜深鈕有效 (夜色 ${num(n0)} → ${num(n1)} → 白天回 ${num(await hd(page, 'getNightAmount'))})`);
    // 像素顆粒(復古抖動):設定頁的開關已移除,API(setDither / setCwOptions.quant)在新管線仍要有效
    await hd(page, 'setDither', true); await page.waitForTimeout(500);
    rep((await hd(page, 'isDitherOn')) === true && (await hd(page, 'cwStats')).quant === true, '像素顆粒 API 在新管線有效 (setDither)');
    await hd(page, 'setDither', false);
    rep(errs.length === 0, `設定頁: 主控台零錯誤${errs.length ? ' — ' + errs[0] : ''}`);
    await ctx.close();
  }

  // ═════ 10. 幀時間(軟體 GL 的數字只當回歸參考)═════
  if (!QUICK && sec(10)) {
    const ctx = await L.newCtx(b, L.VIEWS.desktop), page = await ctx.newPage();
    await L.boot(page, base); await page.waitForTimeout(2000);
    const ft = await page.evaluate(ms => new Promise(res => { const ts = []; let last = performance.now(), t0 = last; const f = t => { ts.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res({ n: ts.length, p50: ts[ts.length >> 1], p95: ts[Math.floor(ts.length * 0.95)] }); } }; requestAnimationFrame(f); }), 4000);
    const st = await hd(page, 'stats');
    rep(ft.p95 < 400, `幀間隔 p50 ${num(ft.p50)} ms / p95 ${num(ft.p95)} ms (${ft.n} 幀); CPU ${st.cpuMs} ms; GPU ${st.gpu ? st.gpu.total : 'n/a'}; 內部解析度 ${st.sceneRes}; renderer ${String(st.renderer).slice(0, 40)}`);
    await ctx.close();
  }

  // ═════ 11. 晴天粒子不上海面:沙漠海岸暫停(時鐘不動,畫面完全靜止),開/關天氣各拍一張,海面矩形的差 = 0,沙地矩形的差 > 0 ═════
  if (sec(11)) {
    const ctx = await L.newCtx(b, L.VIEWS.desktop), page = await ctx.newPage(), errs = []; watch(page, errs);
    await L.boot(page, base); await page.waitForTimeout(1500);
    const biome = await page.evaluate(async () => {
      const V = __mistvaleView; __mistvaleGame.state.paused = true;
      V.lookAt(-20, 40, V.getScale());   // 沙漠區南岸:右邊是沙地,左邊是一大片海
      await new Promise(r => setTimeout(r, 1500));
      V.hd2dRenderer().setFocusDirector(false);                // 鏡頭微調/對焦演出走真實時間,關掉
      const t = performance.now(); performance.now = () => t;  // 其餘用 performance.now 的計時也凍住:畫面完全靜止才比得出粒子
      await new Promise(r => setTimeout(r, 600));
      return V.hd2dRenderer().cwStats().biome;
    });
    // A = 預設(粒子開、水面遮罩開);B = 新管線粒子全不畫;C = 粒子開、遮罩關。pixel-world 的 2D 後備天氣不受這三個開關影響,所以 A/B 的差只剩新管線粒子
    const snap = async (name, o) => { await hd(page, 'setCwOptions', o); await page.waitForTimeout(700); return shot(page, `weather-sea-${name}`); };
    const diffIn = (X, Y, rects) => page.evaluate(async ([a, b, rects]) => {
      const ld = async u => { const im = new Image(); im.src = 'data:image/png;base64,' + u; await im.decode(); const c = new OffscreenCanvas(im.naturalWidth, im.naturalHeight), x = c.getContext('2d'); x.drawImage(im, 0, 0); return { d: x.getImageData(0, 0, c.width, c.height).data, w: c.width }; };
      const P = await ld(a), Q = await ld(b); return rects.map(r => { let n = 0; for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) { const i = (y * P.w + x) * 4; if (Math.abs(P.d[i] - Q.d[i]) + Math.abs(P.d[i + 1] - Q.d[i + 1]) + Math.abs(P.d[i + 2] - Q.d[i + 2]) > 9) n++; } return n; });
    }, [X.toString('base64'), Y.toString('base64'), rects]);
    const SEA = [0, 170, 240, 560], LAND = [560, 330, 1000, 560];
    // 治療/技能特效走自己的計時,暫停後還會播完(2026-12-01 有一次第一張拍到治療光圈,沙地差 505 像素):等連續兩張真的一樣再開始比
    for (let i = 0, p = null; i < 12; i++) { const q = await snap('settle', { particles: true, seaMask: true }); if (p) { const [a, b] = await diffIn(p, q, [SEA, LAND]); if (a <= 60 && b <= 60) break; } p = q; }
    const A = await snap('A-mask', { particles: true, seaMask: true }), B = await snap('B-none', { particles: false }), C = await snap('C-nomask', { particles: true, seaMask: false }), A2 = await snap('A2-mask', { particles: true, seaMask: true });
    const [seaA, landA] = await diffIn(A, B, [SEA, LAND]), [seaC] = await diffIn(C, B, [SEA, LAND]), [seaS, landS] = await diffIn(A, A2, [SEA, LAND]);
    rep(biome === 'desert', `晴天海面粒子: 視角在沙漠區 (${biome})`);
    rep(seaS <= 60 && landS <= 60, `晴天海面粒子: 計時凍住後畫面靜止(同設定兩張的差 海 ${seaS} / 沙 ${landS} 像素,底噪 <= 60)`);
    rep(landA > 30, `晴天海面粒子: 沙地矩形有灰塵(粒子開/關差 ${landA} 像素,量測有效)`);
    rep(seaC > 20, `晴天海面粒子: 關掉遮罩時海面矩形看得到灰塵(差 ${seaC} 像素,量測有效)`);
    rep(seaA <= Math.max(8, seaS), `晴天海面粒子: 預設海面矩形粒子開/關差 ${seaA} 像素(底噪 ${seaS};灰塵不上海面)`);
    rep(errs.length === 0, `晴天海面粒子: 主控台零錯誤${errs.length ? ' — ' + errs[0] : ''}`);
    await ctx.close();
  }
} finally {
  await b.close(); srv.stop();
}
console.log(lines.join('\n'));
if (fails.length) { console.log(`\nFAIL hd2d-full: ${fails.length} 項失敗`); for (const f of fails.slice(0, 12)) console.log(' - ' + f); process.exit(1); }
console.log(`\nPASS hd2d-full${QUICK ? ' (quick)' : ''}: ${lines.length} 項全過 (截圖 output/hd2d-full/w2b/shots/)`);
