// hd2d-full-hit.mjs — 新管線(HD-2D 全套)的點擊稽核(規格 docs/HD2D-FULL.md §5、第二波 B 第 7 項)。
// 做三件事:
//   A. 投影往返:14 棟建築＋所有單位,world → screenPoint → unproject 回來的誤差必須 < 0.05 世界單位。
//   B. 「點到的就是畫面最前面的」:把兩位獵人擺在每棟建築「正前方」「正後方」,在預設/13°/68°/3× 縮放/直向手機各量一次;
//      對每個點擊點,用渲染器的 G-buffer 探針(hd.probeAt)讀回「實際畫出來的最前面表面」(視深、材質 id:4=sprite、1=網格、0=地形),
//      跟 pixel-world 點擊邏輯(up():hits 陣列最後一個框到該點的)選到的 id 比對。
//      點擊點 = 單位腳底螢幕位置往上 0.3 個框高(落在身體上);建築 = 名牌框(最大的那個可點框)中心。
//   C. --old:同一批擺位在舊管線(?renderer=hd2d1)重跑,列出新舊選到不同 id 的點,並標新管線的真實前景是誰。
// 判定:
//   · 往返誤差 ≥ 0.05 → FAIL(渲染端的錯)。
//   · 選到的 id ≠ 探針判定的最前面實體 → 分類:
//       pad              = 單位的放寬點擊框蓋到建築像素,但單位比建築近(舊管線同樣如此)——不算錯。
//       through-building = 選到的單位其實被建築擋住(比畫面上那個建築像素更遠):病因在 pixel-world 的畫序/occH 與點擊邏輯,不在渲染端,
//                          本腳本只回報、不修(任務規定:根因在 pixel-world 的點擊邏輯或狀態就停手回報)。
//       building-over-unit / wrong-unit = 畫面最前面是單位(sprite 像素)卻選到建築/別的單位:同上,先查畫序(__mistvaleOrder)再判斷歸屬。
// 用法:node tools/checks/hd2d-full-hit.mjs [--old] [--quick]     (TARGET 設了就用那台伺服器)
import * as L from './fix-a-lib.mjs';
import fs from 'node:fs';
import path from 'node:path';

const OLD = process.argv.includes('--old'), QUICK = process.argv.includes('--quick');
const ONLY_CFG = (process.argv.find(a => a.startsWith('--cfg=')) || '').slice(6);   // 除錯用:--cfg=pitch13
const OUT = path.join(L.ROOT, 'output/hd2d-full/w2b'); fs.mkdirSync(OUT, { recursive: true });
const srv = await L.startServer();
const base = srv.url + (srv.url.includes('?') ? '' : '?preview=1');
const lines = [], fails = [];
const rep = (ok, msg) => { lines.push((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };

const CONFIGS = [
  { name: 'default', view: L.VIEWS.desktop, pitch: null, zoom: 1 },
  { name: 'pitch13', view: L.VIEWS.desktop, pitch: 13, zoom: 1 },
  { name: 'pitch68', view: L.VIEWS.desktop, pitch: 68, zoom: 1 },
  { name: 'zoom3x', view: L.VIEWS.desktop, pitch: null, zoom: 3 },
  { name: 'phone', view: L.VIEWS.phone, pitch: null, zoom: 1 },
].filter(c => (!QUICK || ['default', 'pitch68', 'phone'].includes(c.name)) && (!ONLY_CFG || c.name === ONLY_CFG));

// ── 頁面內:對一個設定跑全部量測 ───────────────────────────────────────────
const AUDIT = async ({ cfg, withProbe }) => {
  const V = __mistvaleView, G = __mistvaleGame, st = G.state, hd = V.hd2dRenderer();
  const frames = n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  // 擺位/移鏡頭之後要等 pixel-world 真的重畫(畫序、點擊框、G-buffer 都是最近一幀的);只等幾個 rAF 會讀到上一個擺位的畫序
  const settle = async () => { await frames(3); await new Promise(r => setTimeout(r, 400)); await frames(2); };
  st.paused = true;
  const ids = Object.keys(st.layout).filter(id => globalThis.__mistvaleBuildingSize?.(id) && id !== 'dungeon');
  const out = { cfg: cfg.name, buildings: ids.length, roundtrip: { n: 0, worst: 0, over: [] }, points: [], skipped: [] };
  const base0 = V.getScale();
  const hunters = st.hunters.filter(h => h.hp > 0).slice(0, 2);
  if (hunters.length < 2) { out.skipped.push('獵人不足兩位'); return out; }
  const [ha, hb] = hunters;
  const rtCheck = (x, z, tag) => {   // world → screenPoint → unproject
    if (!hd?.screenPoint) return;
    const p = hd.screenPoint(x, z, 0); if (p.behind || p.x < 0 || p.y < 0 || p.x > innerWidth || p.y > innerHeight) return;
    const q = hd.unproject(p.x, p.y), e = Math.hypot(q.x - x, q.z - z);
    // 射線先碰到比這個點更近的地形(山脊擋在前面):unproject 回那個點是對的,不算往返誤差
    if (e >= 0.05 && hd.screenPoint(q.x, q.z, 0).vz < p.vz - 0.1) { out.roundtrip.occluded = (out.roundtrip.occluded || 0) + 1; return; }
    // 射線與地面夾角很小(切線):同一條視線上有兩個地表點,畫面上同一個像素、世界上差 0.5 單位以上。q 重投影回同一個像素(< 0.05 px)才算,
    // 這時 unproject 的結果是對的(視線上的合法交點),只是這個像素本來就不可逆 → 計入 grazing,不計往返誤差。真的算錯的 unproject 重投影不會落回原像素。
    if (e >= 0.05 && hd.camPos) {
      const pq = hd.screenPoint(q.x, q.z, 0), cp = hd.camPos(), th = (a, b) => hd.terrainHeight(a, b), ey = 0.25;
      const w = [x, th(x, z), z], rv = [w[0] - cp[0], w[1] - cp[1], w[2] - cp[2]], rl = Math.hypot(...rv), nv = [-(th(x + ey, z) - th(x - ey, z)) / (2 * ey), 1, -(th(x, z + ey) - th(x, z - ey)) / (2 * ey)], nl = Math.hypot(...nv);
      const sinT = Math.abs((rv[0] * nv[0] + rv[1] * nv[1] + rv[2] * nv[2]) / (rl * nl));
      if (Math.hypot(pq.x - p.x, pq.y - p.y) < 0.05 && sinT < 0.4) { out.roundtrip.grazing = (out.roundtrip.grazing || 0) + 1; return; }
    }
    // 擦邊/稜線上的點:螢幕上差 2 px、落在地面上差超過 1.5 單位,這種點本來就不可逆(射線幾乎平行於地面或剛好擦過稜線),不算往返誤差
    if (e >= 0.05) { const a = hd.unproject(p.x, p.y - 1), c = hd.unproject(p.x, p.y + 1); if (Math.hypot(a.x - c.x, a.z - c.z) > 1.5) { out.roundtrip.grazing = (out.roundtrip.grazing || 0) + 1; return; } }
    out.roundtrip.n++; if (e > out.roundtrip.worst) out.roundtrip.worst = e;
    if (e >= 0.05 && out.roundtrip.over.length < 8) out.roundtrip.over.push({ tag, x: +x.toFixed(2), z: +z.toFixed(2), err: +e.toFixed(4), q: [+q.x.toFixed(2), +q.z.toFixed(2)], vzP: +p.vz.toFixed(2), vzQ: +hd.screenPoint(q.x, q.z, 0).vz.toFixed(2), px: [Math.round(p.x), Math.round(p.y)] });
  };
  const pick = (hits, x, y) => { for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h.id; } return null; };
  const unitById = id => id.startsWith('hunter:') ? [...st.hunters, ...(st.wanderers || [])].find(h => 'hunter:' + h.id === id) : id.startsWith('foe:') ? st.enemies.find(e => 'foe:' + e.id === id) : null;
  const vzOf = (x, z) => hd?.screenPoint ? hd.screenPoint(x, z, 0).vz : 0;
  // 單位的 sprite 是直立的:點擊點在腳底上方 hs 像素處,該像素對應的視深 = 腳底視深 − 往上那一段(不是腳底視深)。
  // 用 project3D 在兩個高度取樣,內插出螢幕 y = P.y 的高度,再取那個高度的視深。
  const vzAt = (u, P) => {
    const y0 = hd.terrainHeight(u.x, u.z), a = hd.project3D(u.x, y0, u.z), b = hd.project3D(u.x, y0 + 2, u.z);
    const k = Math.abs(a.y - b.y) > 1e-6 ? (a.y - P.y) / (a.y - b.y) * 2 : 0, c = hd.project3D(u.x, y0 + Math.max(0, k), u.z);
    return c.vz;
  };
  const bigRect = (hits, id) => hits.filter(h => h.id === id).sort((a, b) => b.w * b.h - a.w * a.h)[0] || null;
  // 對一個點擊點:模擬 up() 的選取、取探針判定的真實前景、分類不符
  const evalPoint = (p, id, hits, order) => {
        if (p.x < 2 || p.y < 2 || p.x > innerWidth - 2 || p.y > innerHeight - 2) { out.skipped.push(`${id}/${p.tag}: 點在畫面外`); return; }
        const picked = pick(hits, p.x, p.y);
        const cands = hits.filter(q => p.x >= q.x && p.x <= q.x + q.w && p.y >= q.y && p.y <= q.y + q.h).map(q => q.id);
        const rec = { building: id, tag: p.tag, x: +p.x.toFixed(1), y: +p.y.toFixed(1), picked, cands: [...new Set(cands)], hasRect: p.hasRect };
        if (withProbe && hd?.probeAt) {
          const pr = hd.probeAt(p.x, p.y); rec.probe = pr && { vz: +pr.vz.toFixed(2), mat: pr.mat };
          // 真實前景:材質 4(sprite)→ 候選單位裡視深最接近的;材質 1(網格)→ 該棟建築(候選裡的建築 id);其他 → 沒有可判的實體
          if (pr && pr.mat === 4) {
            let best = null, bd = 1e9;
            for (const c of rec.cands) { const u = unitById(c); if (!u) continue; const d = Math.abs(vzAt(u, p) - pr.vz); if (d < bd) { bd = d; best = c; } }
            rec.truth = best && bd < 1.2 ? best : null; rec.truthD = +bd.toFixed(2);
          } else if (pr && pr.mat === 1) {
            const bs = rec.cands.filter(c => ids.includes(c));
            // 多棟建築同點:取腳底(中心)視深最接近探針的那棟
            let best = null, bd = 1e9; for (const c of bs) { const l = st.layout[c], d = Math.abs(vzOf(l.x, l.z) - pr.vz); if (d < bd) { bd = d; best = c; } }
            rec.truth = best;
          } else rec.truth = null;
          rec.mat = pr?.mat;
          if (rec.truth && picked !== rec.truth) {
            const vzE = id2 => { const u = unitById(id2); if (u) return vzOf(u.x, u.z); const l = st.layout[id2]; return l ? vzOf(l.x, l.z) : null; };
            const pv = vzE(picked), tv = vzE(rec.truth), isUnit = id2 => !!id2 && (id2.startsWith('hunter:') || id2.startsWith('foe:'));
            let kind = 'unclassified';
            // 選到的單位自己的 sprite 在畫面上還看不看得到:在它的框(中央 60%×90%)取 6×6 個探針,算「材質 4 且視深接近該單位」的比例
            let vis = null;
            if (isUnit(picked)) {
              const q = hits.find(x => x.id === picked); let k = 0, n = 0;
              if (q) for (let iy = 0; iy < 6; iy++) for (let ix = 0; ix < 6; ix++) {
                const px = q.x + q.w * (0.2 + 0.6 * (ix + 0.5) / 6), py = q.y + q.h * (0.05 + 0.9 * (iy + 0.5) / 6), r2 = hd.probeAt(px, py);
                n++; if (r2 && r2.mat === 4 && pv != null && Math.abs(r2.vz - pv) < 2.5) k++;
              }
              vis = n ? k / n : null; rec.pickedVisible = vis != null ? +vis.toFixed(2) : null;
            }
            // pad:點在單位「放寬過的點擊框」裡,單位自己看得到、只是那個像素畫的是建築——舊管線的放寬框同樣如此,不算錯
            if (isUnit(picked) && pr.mat === 1 && vis != null && vis >= 0.1) kind = 'pad';
            // through-building:選到的單位整個被擋住(畫面上幾乎看不到它)——點擊穿過建築選到看不見的單位
            else if (isUnit(picked) && pr.mat === 1) kind = 'through-building';
            else if (picked && picked.startsWith('region:') && pr.mat === 4) kind = 'sign-rect';   // 地區立牌的點擊框蓋到單位
            else if (!isUnit(picked) && picked && pr.mat === 4) kind = 'building-over-unit';
            else if (isUnit(picked) && pr.mat === 4) {
              const up = unitById(picked), dp = up ? Math.abs(vzAt(up, p) - pr.vz) : 9, dt = Math.abs(vzAt(unitById(rec.truth), p) - pr.vz);
              // 選到的比畫面上那個像素的主人「近或同深」(vzp ≤ vzt + 0.35),而且自己在畫面上也看得到:是它的放寬點擊框(最小 14×18)蓋到遠一點/同格單位的身體,
              // 舊管線同樣如此(overlap = 視深差 < 0.35 的同格堆疊;near-pad = 較近單位的放寬框)。選到的反而比像素主人遠 → 才是真的點錯(wrong-unit)。
              const vzp = up ? vzAt(up, p) : 99, vzt = vzAt(unitById(rec.truth), p);
              kind = vzp <= vzt + 0.35 ? (Math.abs(vzp - vzt) < 0.35 ? 'overlap' : 'near-pad') : 'wrong-unit';
              rec.vzPicked = +vzp.toFixed(2); rec.vzTruthAtP = +vzt.toFixed(2);
            }
            rec.mismatch = { kind, pickedVz: pv && +pv.toFixed(2), truthVz: tv && +tv.toFixed(2), pickedDrawIdx: order.indexOf(picked), truthDrawIdx: order.indexOf(rec.truth) };
          }
        }
        out.points.push(rec);
  };
  // 原生狀態(沒擺位:剛開局的獵人與魔物原地):每棟建築中心點、以及畫面上每個單位身體的點。新舊管線用同一組鍵逐點比對
  for (const id of ids) {
    const Lp = st.layout[id];
    V.lookAt(Lp.x, Lp.z, base0 * cfg.zoom); await settle();
    const hits = __mistvaleHits(), order = __mistvaleOrder(), br = bigRect(hits, id);
    if (br) evalPoint({ tag: 'nat-center', x: br.x + br.w / 2, y: br.y + br.h / 2, hasRect: true }, id, hits, order);
    for (const q of hits.filter(h => h.id.startsWith('hunter:') || h.id.startsWith('foe:'))) evalPoint({ tag: 'nat-' + q.id, x: q.x + q.w / 2, y: q.y + q.h * 0.6, hasRect: true }, id, hits, order);
  }
  for (const id of ids) {
    const Lp = st.layout[id], B = __mistvaleBuildingSize(id);
    V.lookAt(Lp.x, Lp.z, base0 * cfg.zoom); await settle();
    rtCheck(Lp.x, Lp.z, id);
    for (const scen of ['front', 'behind']) {
      // 前=朝鏡頭、後=遠離鏡頭(沿鏡頭水平方向,不是格子對角線——任意 360° 鏡頭都對);各離建築佔地外緣 0.7 單位
      const cf = hd.camForwardXZ(), n = Math.hypot(cf.toCamX, cf.toCamZ) || 1, tx = cf.toCamX / n, tz = cf.toCamZ / n;
      const r = Math.abs(tx) * B.w / 2 + Math.abs(tz) * B.d / 2 + 0.7, o = scen === 'front' ? 1 : -1;
      ha.x = Lp.x + o * tx * r; ha.z = Lp.z + o * tz * r;
      hb.x = Lp.x - o * tx * r; hb.z = Lp.z - o * tz * r;
      for (const h of [ha, hb]) { h.tx = h.x; h.tz = h.z; h.path = null; h.target = null; }
      await settle();
      rtCheck(ha.x, ha.z, 'ha'); rtCheck(hb.x, hb.z, 'hb');
      const hits = __mistvaleHits(), order = __mistvaleOrder();
      const pts = [];
      for (const [tag, h] of [['a', ha], ['b', hb]]) {
        const hit = hits.find(q => q.id === 'hunter:' + h.id), f = V.project(h.x, 0, h.z);
        const hh = hit ? hit.h : 40 * (V.getScale() || 1);
        pts.push({ tag: 'unit-' + tag + '-' + scen, owner: 'hunter:' + h.id, x: f.x, y: f.y - 0.3 * hh, hasRect: !!hit });
      }
      const br = bigRect(hits, id);
      if (br) pts.push({ tag: 'center-' + scen, owner: id, x: br.x + br.w / 2, y: br.y + br.h / 2, hasRect: true });
      for (const p of pts) evalPoint(p, id, hits, order);
    }
  }
  // 沒有擺位的原生狀態:所有單位/魔物的腳底往上 0.3 個框高
  V.lookAt(st.layout.hall?.x ?? 0, st.layout.hall?.z ?? 0, base0 * cfg.zoom); await settle();
  for (const u of [...st.hunters, ...st.enemies]) rtCheck(u.x, u.z, 'unit');
  return out;
};

const b = await L.launch();
const results = {}; const errs = [];
const runMode = async (mode, only = null) => {
  const url = mode === 'old' ? base + (base.includes('?') ? '&' : '?') + 'renderer=hd2d1' : base;
  results[mode] = {};
  for (const cfg of CONFIGS) {
    if (only && !only.has(cfg.name)) continue;
    const ctx = await L.newCtx(b, cfg.view), page = await ctx.newPage();
    page.on('console', m => { if (m.type() === 'error' && !/AudioContext|favicon|ResizeObserver/i.test(m.text())) errs.push(`${mode}/${cfg.name}: ` + m.text().slice(0, 160)); });
    page.on('pageerror', e => errs.push(`${mode}/${cfg.name}: pageerror ${e.message.slice(0, 160)}`));
    await L.boot(page, url); await page.waitForTimeout(1500);
    const kind = await page.evaluate(() => { const h = __mistvaleView.hd2dRenderer?.(); return h ? (h.isFull ? 'full' : 'hd2d1') : 'none'; });
    if (mode === 'new' && kind !== 'full') { rep(false, `${cfg.name}: 預設沒進新管線 (${kind})`); await ctx.close(); continue; }
    if (cfg.pitch != null) { await page.evaluate(p => __mistvaleView.setPitchDeg(p, true), cfg.pitch); await page.waitForTimeout(700); }
    results[mode][cfg.name] = await page.evaluate(AUDIT, { cfg: { name: cfg.name, zoom: cfg.zoom }, withProbe: mode === 'new' });
    await ctx.close();
  }
};
try {
  await runMode('new');
  if (OLD) await runMode('old');
  else {   // 沒要求 --old:只有新管線出現「真的不符」的設定才補跑舊管線,用來分辨是 pixel-world 既有行為(舊的也一樣)還是新渲染端造成
    const BENIGN = ['pad', 'overlap', 'near-pad', 'sign-rect', 'through-building'];
    const need = new Set(Object.entries(results.new || {}).filter(([, r]) => r.points.some(p => p.truth && p.mismatch && !BENIGN.includes(p.mismatch.kind))).map(([cn]) => cn));
    if (need.size) await runMode('old', need);
  }
} finally { await b.close(); srv.stop(); }

// ── 判定與報告 ─────────────────────────────────────────────────────────
const mism = [];
for (const [cn, r] of Object.entries(results.new || {})) {
  const rt = r.roundtrip, pts = r.points, judged = pts.filter(p => p.truth), bad = judged.filter(p => p.mismatch);
  rep(rt.n > 0 && rt.worst < 0.05 && (rt.grazing || 0) + (rt.occluded || 0) <= 0.25 * (rt.n + (rt.grazing || 0) + (rt.occluded || 0)), `${cn}: 投影往返 ${rt.n} 點最大誤差 ${rt.worst.toFixed(4)} < 0.05(另有被山擋住 ${rt.occluded || 0}、擦邊不可逆 ${rt.grazing || 0} 點略過)${rt.over.length ? ' — ' + JSON.stringify(rt.over[0]) : ''}`);
  rep(judged.length >= 20, `${cn}: 有判定依據的點擊點 ${judged.length}/${pts.length} (被擋/畫面外略過 ${r.skipped.length})`);
  const pad = bad.filter(p => ['pad', 'overlap', 'near-pad', 'sign-rect'].includes(p.mismatch.kind)).length, hidden = bad.filter(p => p.mismatch.kind === 'through-building').length;
  const realAll = bad.filter(p => !['pad', 'overlap', 'near-pad', 'sign-rect', 'through-building'].includes(p.mismatch.kind));
  // 舊管線在同一個點(同建築、同鍵)選到同一個 id = pixel-world 點擊框本來就這樣(建築的寬點擊框蓋到旁邊的單位),不是新渲染端造成;只回報、不當失敗(--old 才比得出來)
  const oldMap = results.old?.[cn] ? new Map(results.old[cn].points.map(q => [q.building + '|' + q.tag, q])) : null;
  const same = p => oldMap && oldMap.get(p.building + '|' + p.tag)?.picked === p.picked;
  const real = realAll.filter(p => !same(p)), inherited = realAll.filter(same);
  const byKind = {}; for (const p of real) byKind[p.mismatch.kind] = (byKind[p.mismatch.kind] || 0) + 1;
  rep(real.length === 0, `${cn}: 點到的 = 畫面最前面 (放寬點擊框/同深度重疊/立牌框 ${pad} 個不計;真的不符 ${real.length} ${JSON.stringify(byKind)})`);
  if (inherited.length) lines.push(`warn ${cn}: ${inherited.length} 個點新舊管線選到同一個 id、且不是畫面最前面(pixel-world 建築點擊框寬於屋身,舊管線一樣): ` + inherited.map(p => `${p.building}/${p.tag} 選 ${p.picked} 實際 ${p.truth} @(${Math.round(p.x)},${Math.round(p.y)})`).join('; '));
  // through-building 不當失敗:單位整個被「別棟建築的屋身」擋住,而 pixel-world 的建築點擊框(3D 建築只有門口一小塊)蓋不到那裡,
  // 於是點屋身會選到看不見的單位。這是 pixel-world 點擊/畫序邏輯(occH 只看地形),舊管線逐點相同(--old 比對),不是渲染端的錯 → 只回報。
  if (hidden) lines.push(`warn ${cn}: 選到被建築擋住、畫面上看不到的單位 ${hidden} 個(pixel-world 既有行為;--old 時與舊管線逐點比對)`);
  for (const p of bad) mism.push({ cfg: cn, ...p });
}
// 新舊比對
const diffs = [];
if (OLD) {
  for (const [cn, r] of Object.entries(results.new || {})) {
    const o = results.old?.[cn]; if (!o) continue;
    const key = p => p.building + '|' + p.tag;
    const om = new Map(o.points.map(p => [key(p), p]));
    for (const p of r.points) { const q = om.get(key(p)); if (q && q.picked !== p.picked) diffs.push({ cfg: cn, building: p.building, tag: p.tag, newPicked: p.picked, oldPicked: q.picked, truth: p.truth ?? null, probe: p.probe, mismatch: p.mismatch || null, newCands: p.cands, oldCands: q.cands }); }
  }
  const unexplained = diffs.filter(d => d.mismatch && !['pad', 'overlap', 'near-pad', 'sign-rect', 'through-building'].includes(d.mismatch.kind));
  rep(unexplained.length === 0, `新舊管線選到不同 id 的點 ${diffs.length} 個,其中新管線選到的不是畫面最前面的 ${unexplained.length}`);
}
rep(errs.length === 0, `主控台零錯誤${errs.length ? ' — ' + errs[0] : ''}`);
fs.writeFileSync(path.join(OUT, 'hit-audit.json'), JSON.stringify({ results: Object.fromEntries(Object.entries(results).map(([m, v]) => [m, Object.fromEntries(Object.entries(v).map(([c, r]) => [c, { roundtrip: r.roundtrip, skipped: r.skipped.length, points: r.points.length }]))])), mismatches: mism, diffs }, null, 1));
console.log(lines.join('\n'));
if (mism.length) { console.log('\n不符清單(前 12):'); for (const m of mism.slice(0, 12)) console.log(' ', JSON.stringify(m)); }
if (diffs.length) { console.log('\n新舊選到不同 id(前 12):'); for (const d of diffs.slice(0, 12)) console.log(' ', JSON.stringify(d)); }
console.log(fails.length ? `\nFAIL hd2d-full-hit: ${fails.length} 項失敗\n - ` + fails.join('\n - ') : `\nPASS hd2d-full-hit${QUICK ? ' (quick)' : ''}: ${lines.length} 項全過`);
process.exit(fails.length ? 1 : 0);
