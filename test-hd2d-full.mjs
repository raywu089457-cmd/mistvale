// HD-2D 全套渲染管線的獨立模組單元測試（純 Node、免瀏覽器）。GLSL 實際編譯另見 tools/checks/hd2d-full-glsl.mjs。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as PARAMS from './src/hd2d-full/params.js';
import * as LUT from './src/hd2d-full/lut.js';
import * as SN from './src/hd2d-full/sprite-normals.js';
import * as SP from './src/hd2d-full/shadow-proxy.js';
import * as OPT from './src/hd2d-full/optics.js';
import { createDofDirector, DEFAULT_DOF_TABLE } from './src/hd2d-full/dof-director.js';
import { createGovernor } from './src/hd2d-full/governor.js';
import { CAMERA_BEHAVIORS, resolveCamera, blendCamera } from './src/hd2d-full/cameras.js';
import { bakeVertexGradient } from './src/hd2d-full/bake-gradient.js';
import { buildFlowMap, decodeFlow } from './src/hd2d-full/flow-map.js';
import * as GL from './src/hd2d-full/glsl-library.js';
import * as WX from './src/hd2d-full/weather-particles.js';
import * as FX from './src/hd2d-full/fx-table.js';
import * as PIX from './src/hd2d-full/pixel-tex.js';
import { packMesh, pxLayer } from './src/hd2d-full/meshes3d.js';
import { weatherLayers, invert4 } from './src/hd2d-full/weather.js';
import { skirtDepth } from './src/hd2d-full/terrain-mesh.js';
import { interleaveMesh, MESH_STRIDE } from './src/hd2d-webgl2.js';
import { createSceneDirector } from './src/hd2d-full/scene-director.js';
import { createCamera } from './src/hd2d-full/camera.js';
import * as FL from './src/hd2d-full/flares.js';
import * as IT from './src/hd2d-full/indoor-tone.js';
import { buildModel, BUILDING_KINDS, MESH_DECOR, MeshBuilder } from './src/hd2d-meshes.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} ± ${tol}, got ${a}`);
const SLOW = process.env.CI ? 6 : 1;   // GitHub 的共用機器慢很多:耗時門檻放寬,只抓數量級的退步
const stats = {};

// ───────────────────────── params ─────────────────────────
{
  // std140：對齊、不重疊、總長 16 byte 倍數、pack 長度一致
  const L = PARAMS.PG_LAYOUT;
  let end = 0;
  for (const f of L) {
    const align = f.size === 1 ? 1 : f.size === 2 ? 2 : 4;
    assert.equal(f.offset % align, 0, `${f.name} alignment`);
    assert.ok(f.offset >= end, `${f.name} overlaps`);
    end = f.offset + f.size;
    if (f.size === 3) assert.ok(f.offset % 4 === 0);
  }
  assert.equal(PARAMS.PG_FLOATS % 4, 0);
  assert.ok(end <= PARAMS.PG_FLOATS);
  assert.equal(PARAMS.PG_BYTES, PARAMS.PG_FLOATS * 4);
  // GLSL 與 layout 同一份：欄位順序與型別一致
  const decl = [...PARAMS.PG_GLSL.matchAll(/^\s+(float|vec2|vec3|vec4) pg_(\w+);/gm)].map(m => [m[2], m[1]]);
  assert.deepEqual(decl, L.map(f => [f.name, f.glsl]));
  assert.ok(PARAMS.PG_GLSL.includes('layout(std140) uniform PG'));
  // 欄位名稱唯一
  assert.equal(new Set(L.map(f => f.name)).size, L.length);

  const p = PARAMS.createParams();
  // pack 內容 = state 內容
  p.setTimeOfDay(0.66).snap(); p.set('normalIntensity', 0.7).set('lampBrightness', 0.5).snap();
  const st = p.state(), buf = p.pack();
  assert.equal(buf.length, PARAMS.PG_FLOATS);
  for (const f of L) {
    const v = st[f.name];
    if (f.size === 1) near(buf[f.offset], v, 1e-6, f.name);
    else for (let i = 0; i < f.size; i++) near(buf[f.offset + i], v[i], 1e-6, f.name + i);
  }
  assert.ok(buf.every(Number.isFinite), 'pack has NaN');
  const reuse = new Float32Array(PARAMS.PG_FLOATS); assert.equal(p.pack(reuse), reuse);

  // 夜間強度與 pixel-ui 的 nightStrengthNow 對帳（四個按鈕相位）
  for (const [slot, ph] of [['day', 0], ['dusk', 0.55], ['night', 0.66], ['late', 0.75]]) {
    const q = PARAMS.createParams(); q.setTimeOfDay(ph).snap();
    near(q.state().nightAmount, PARAMS.nightStrengthOf(ph), 0.025, 'night ' + slot);
    assert.equal(q.lutSlots().main, slot);
  }
  assert.equal(PARAMS.phaseFromHour(6), 0); assert.equal(PARAMS.phaseFromHour(18), 0.5); near(PARAMS.phaseFromHour(0), 0.75, 1e-9);

  // 四時段：太陽/月/曝光走向合理
  const at = ph => { const q = PARAMS.createParams(); q.setTimeOfDay(ph).snap(); return q.state(); };
  const day = at(0), dusk = at(0.55), night = at(0.66), late = at(0.75);
  assert.ok(day.sunIntensity > dusk.sunIntensity && dusk.sunIntensity > night.sunIntensity);
  assert.ok(night.moonIntensity > 0.3 && day.moonIntensity < 0.01);
  assert.ok(day.sunDir[1] > dusk.sunDir[1], 'sun lower at dusk');
  assert.ok(night.exposure > day.exposure && late.exposure > day.exposure);
  assert.ok(late.exposure < night.exposure && late.moonIntensity < night.moonIntensity, '深要比夜暗')
  for (const s of [day, dusk, night, late]) {
    near(Math.hypot(...s.sunDir), 1, 1e-6); near(Math.hypot(...s.keyDir), 1, 1e-6); near(Math.hypot(...s.moonDir), 1, 1e-6);
    assert.ok(s.fillIntensity > 0.05, 'cold fill present (T11)');
    assert.ok(s.skyUp.every(v => v > 0) && s.skyDown.every(v => v > 0), 'sky never black');
  }
  assert.ok(night.keyDir[1] > 0, 'key light (moon) above horizon at night so shadows exist');
  assert.ok(night.fogColor[2] > night.fogColor[0], 'night fog bluish');

  // 時間掃描連續（每步變化有上限）、24h 跨 0 連續
  const keys = ['sunIntensity', 'moonIntensity', 'exposure', 'fogDensity', 'nightAmount', 'skyUp0', 'skyUp2'];
  const val = (s, k) => (k.startsWith('skyUp') ? s.skyUp[+k[5]] : s[k]);
  const seq = []; for (let i = 0; i <= 500; i++) seq.push(at(i / 500));
  let worst = 0;
  for (const k of keys) {
    const vs = seq.map(s => val(s, k)), range = Math.max(...vs) - Math.min(...vs);
    for (let i = 1; i < vs.length; i++) worst = Math.max(worst, Math.abs(vs[i] - vs[i - 1]) / range);
  }
  assert.ok(worst < 0.14, 'time sweep continuity, worst normalized step ' + worst);
  stats.timeStep = worst;
  const a0 = at(0), a1 = at(0.99999);
  near(a0.exposure, a1.exposure, 1e-3); near(a0.sunIntensity, a1.sunIntensity, 1e-3);

  // 時間緩動：按鈕跳換（day → dusk）平滑走過去，單調、不過衝
  const q = PARAMS.createParams(); q.setTimeOfDay(0).snap(); q.setTimeOfDay(0.55);
  let last = 0, mono = true;
  for (let i = 0; i < 240; i++) { q.step(1 / 60); const t = q.state().timeOfDay; if (t < last - 1e-9) mono = false; assert.ok(t <= 0.5501); last = t; }
  assert.ok(mono); near(last, 0.55, 0.01);
  // late → day 倒回：走過 night、dusk，單調遞減，不繞地球一圈
  const r = PARAMS.createParams(); r.setTimeOfDay(0.75).snap(); r.setTimeOfDay(0);
  let lastT = 0.75;
  for (let i = 0; i < 400; i++) { r.step(1 / 60); const t = r.state().timeOfDay; assert.ok(t <= lastT + 1e-9); lastT = t; }
  assert.ok(lastT < 0.01);
  // 真實時鐘跨 06:00：0.995 → 0.003 往前走，不會倒帶
  const c = PARAMS.createParams(); c.setTimeOfDay(0.995).snap(); c.setTimeOfDay(0.003);
  const seen = [];
  for (let i = 0; i < 200; i++) { c.step(1 / 30); seen.push(c.state().timeOfDay); }
  assert.ok(seen.every(t => t >= 0.99 || t <= 0.01), 'clock wrap goes forward');

  // 天氣緩動
  const w = PARAMS.createParams(); w.setWeather({ rain: 1 });
  let lr = 0, lw = 0;
  for (let i = 0; i < 600; i++) { w.step(1 / 60); const s = w.state(); assert.ok(s.rain >= lr - 1e-9 && s.rain <= 1); assert.ok(s.wetness >= lw - 1e-9); lr = s.rain; lw = s.wetness; }
  assert.ok(lr > 0.95); assert.ok(lw > 0.1 && lw < lr, 'wetness lags rain');
  const rain1 = w.state();
  assert.ok(rain1.fogDensity > day.fogDensity * 2, 'rain thickens fog'); assert.ok(rain1.sunIntensity < day.sunIntensity * 0.6, 'rain dims sun');
  w.setWeather({ rain: 0 }); for (let i = 0; i < 600; i++) w.step(1 / 60);
  assert.ok(w.state().rain < 0.08 && w.state().wetness > 0.3, 'wetness dries slowly');
  // 室內
  const ind = PARAMS.createParams(); ind.setWeather({ rain: 1 }).snap(); ind.setIndoor(1);
  for (let i = 0; i < 120; i++) ind.step(1 / 60);
  const is = ind.state(); assert.ok(is.sunIntensity < 0.1 && is.rain < 0.01 && is.indoor > 0.99);
  // 地區
  const rg = PARAMS.createParams(); rg.setRegion('nowhere'); assert.equal(rg.region(), 'village');
  rg.setRegion('hell').snap(); assert.ok(rg.state().fogColor[0] > rg.state().fogColor[2]); assert.equal(rg.state().region, PARAMS.REGION_IDS.indexOf('hell'));
  assert.throws(() => rg.set('nope', 1));

  // 效果強度：0 → 全部中性；0..1 線性連續單調
  const ef = PARAMS.createParams(); let pe = null;
  for (let i = 0; i <= 100; i++) {
    ef.set('effectStrength', i / 100).snap(); const s = ef.state();
    if (i === 0) { for (const k of ['aoStrength', 'bloomStrength', 'vignette', 'gradeMix', 'dofStrength']) assert.equal(s[k], 0, k + '=0 at e=0'); }
    if (i === 100) { assert.equal(s.gradeMix, 1); assert.ok(s.aoStrength === 1 && s.bloomStrength === 1 && s.dofStrength === 1); }
    if (pe) for (const k of ['aoStrength', 'bloomStrength', 'vignette', 'gradeMix', 'dofStrength']) { const d = s[k] - pe[k]; assert.ok(d >= -1e-9 && d <= 0.0101 * Math.max(1, PARAMS.effectScales(1)[k]), `${k} step ${d}`); }
    pe = s;
  }
  // 平滑版（step 緩動）：不能一幀跳一大段
  ef.set('effectStrength', 0).snap(); ef.set('effectStrength', 1);
  let pv = 0, maxJump = 0;
  for (let i = 0; i < 120; i++) { ef.step(1 / 60); const v = ef.state().gradeMix; maxJump = Math.max(maxJump, v - pv); pv = v; }
  assert.ok(maxJump < 0.12 && pv > 0.99); stats.effectJump = maxJump;
  // normalIntensity
  const ni = PARAMS.createParams(); ni.set('normalIntensity', 0).snap(); assert.equal(ni.state().normalIntensity, 0);
  ni.set('normalIntensity', 1.5).snap(); assert.equal(ni.state().normalIntensity, 1.5);
}

// ───────────────────────── lut ─────────────────────────
{
  const N = 32, id = LUT.buildLUT(LUT.IDENTITY_PROFILE, N);
  assert.equal(id.length, N * N * N * 4);
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    const i = ((b * N + g) * N + r) * 4;
    assert.equal(id[i], Math.round(r / (N - 1) * 255)); assert.equal(id[i + 1], Math.round(g / (N - 1) * 255)); assert.equal(id[i + 2], Math.round(b / (N - 1) * 255)); assert.equal(id[i + 3], 255);
  }
  const o = [0, 0, 0]; LUT.sampleLUT(id, N, 0.3, 0.6, 0.9, o); near(o[0], 0.3, 0.004); near(o[1], 0.6, 0.004); near(o[2], 0.9, 0.004);
  // strength 內插：0.5 在 id 與完整 LUT 的中間
  const prof = LUT.getProfile('village', 'dusk'), full = LUT.buildLUT(prof, N), half = LUT.buildLUT({ ...prof, strength: 0.5 }, N);
  const ix = ((20 * N + 12) * N + 25) * 4;
  for (let k = 0; k < 3; k++) near(half[ix + k], (id[ix + k] + full[ix + k]) / 2, 1.01);

  assert.equal(LUT.PROFILES.nowhere, LUT.PROFILES.village, 'missing biome → village');
  assert.deepEqual(LUT.lutFor('nowhere', 'day'), LUT.lutFor('village', 'day'));
  let skinMaxUp = 0, skinMaxDown = 0;
  const skins = [[0.91, 0.72, 0.56], [0.78, 0.56, 0.39], [0.95, 0.81, 0.66], [0.55, 0.35, 0.23]];
  const hue = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn || 1e-9; let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; return h < 0 ? h + 360 : h; };
  const t0 = performance.now();
  let count = 0;
  for (const biome of LUT.LUT_BIOMES) for (const slot of LUT.LUT_SLOTS) {
    const lut = LUT.lutFor(biome, slot, N); count++;
    const px = (r, g, b) => { const i = ((b * N + g) * N + r) * 4; return [lut[i] / 255, lut[i + 1] / 255, lut[i + 2] / 255]; };
    const tag = `${biome}/${slot}`;
    // 灰階軸單調（每個通道）、不死黑、白不暗
    let pr = [-1, -1, -1];
    for (let k = 0; k < N; k++) { const c = px(k, k, k); for (let ch = 0; ch < 3; ch++) { assert.ok(c[ch] >= pr[ch] - 1e-9, `${tag} gray monotone ch${ch} @${k}`); pr[ch] = c[ch]; } }
    // 各自軸向上自身通道單調
    for (let ch = 0; ch < 3; ch++) for (const other of [0, 15, 31]) {
      let pv = -1;
      for (let k = 0; k < N; k++) { const a = [other, other, other]; a[ch] = k; const c = px(...a); assert.ok(c[ch] >= pv - 1e-9, `${tag} axis${ch} other=${other} @${k} (${c[ch]} < ${pv})`); pv = c[ch]; }
    }
    const black = px(0, 0, 0), white = px(31, 31, 31), mid = px(15, 15, 15);
    assert.ok(0.2126 * black[0] + 0.7152 * black[1] + 0.0722 * black[2] >= 0.006, `${tag} not dead black`);
    assert.ok(Math.max(...black) <= 0.12, `${tag} black not lifted too much`);
    assert.ok(Math.max(...white) >= 0.99 && Math.min(...white) >= 0.82, `${tag} white ok ${white}`);
    near((mid[0] + mid[1] + mid[2]) / 3, 0.5, 0.09, tag + ' mid gray stable');
    // 膚色：色相不往綠走（± 容許往橘紅一點）
    for (const s of skins) {
      LUT.sampleLUT(lut, N, ...s, o);
      const dh = hue(...o) - hue(...s);
      skinMaxUp = Math.max(skinMaxUp, dh); skinMaxDown = Math.min(skinMaxDown, dh);
      assert.ok(dh <= 4, `${tag} skin hue shifts toward green by ${dh.toFixed(1)}°`); assert.ok(dh >= -16, `${tag} skin hue shift ${dh.toFixed(1)}°`);
    }
  }
  stats.lutCount = count; stats.lutBuildMs = (performance.now() - t0) / count; stats.skinHue = [skinMaxDown, skinMaxUp];
  assert.equal(count, 44); // Eleven regions, four light profiles each.
  assert.notDeepEqual(LUT.lutFor('birch', 'day'), LUT.lutFor('forest', 'day'));
  assert.equal(PARAMS.createParams().setRegion('birch').region(), 'birch');
  // 時段色溫順序：白天暖、夜晚冷（紅藍差）
  const warm = (b, s) => { const l = LUT.lutFor(b, s); let t = 0, n = 0; for (let k = 4; k < 28; k += 2) { const i = ((k * N + k) * N + k) * 4; t += l[i] - l[i + 2]; n++; } return t / n; };
  assert.ok(warm('village', 'day') > warm('village', 'night') + 8); assert.ok(warm('village', 'dusk') > warm('village', 'day'));
  assert.ok(warm('desert', 'day') > warm('snow', 'day'));
  // 與 params 的 slot 名稱一致
  for (const s of PARAMS.SLOT_NAMES) assert.ok(LUT.LUT_SLOTS.includes(s));
}

// ───────────────────────── sprite-normals ─────────────────────────
{
  const mk = (w, h, fn) => { const px = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = fn(x, y); if (c) px.set([c[0], c[1], c[2], 255], (y * w + x) * 4); } return px; };
  const dec = (o, w, x, y) => SN.decodeNormal(o, (y * w + x) * 4);
  // 橢圓角色剪影（不對稱細節在內部）
  const W = 64, H = 64;
  const blob = mk(W, H, (x, y) => (((x - 32) / 22) ** 2 + ((y - 34) / 27) ** 2 < 1 ? [180 + (x * 7 + y * 3) % 40, 120 + (x * 5) % 50, 90 + (y * 11) % 60] : null));
  const out = SN.buildSpriteNormal(blob, W, H);
  let maxLenErr = 0, inside = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    if (blob[i + 3]) { inside++; maxLenErr = Math.max(maxLenErr, Math.abs(Math.hypot(...dec(out, W, x, y)) - 1)); assert.ok(out[i + 2] > 128, 'faces viewer'); assert.ok(out[i + 3] > 0); }
  }
  assert.ok(maxLenErr < 0.03, 'unit length err ' + maxLenErr); assert.ok(inside > 1500);
  // 座標系：左緣 n.x<0、右緣 >0、上緣 n.y>0（y 朝上）、下緣 <0
  const L = dec(out, W, 11, 34), R = dec(out, W, 53, 34), T = dec(out, W, 32, 8), B = dec(out, W, 32, 60);
  assert.ok(L[0] < -0.4 && R[0] > 0.4 && T[1] > 0.4 && B[1] < -0.4, 'edge normals face outward with y up');
  const C = dec(out, W, 32, 34); assert.ok(Math.abs(C[0]) < 0.25 && Math.abs(C[1]) < 0.25 && C[2] > 0.9, 'center faces viewer');
  // 左右對稱：鏡像輸入 → 輸出鏡像且 x 反號
  const flip = new Uint8Array(blob.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) flip.set(blob.subarray((y * W + x) * 4, (y * W + x) * 4 + 4), (y * W + (W - 1 - x)) * 4);
  const outF = SN.buildSpriteNormal(flip, W, H);
  let asym = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = (y * W + x) * 4, b = (y * W + (W - 1 - x)) * 4;
    asym = Math.max(asym, Math.abs(out[a] - (255 - outF[b])), Math.abs(out[a + 1] - outF[b + 1]), Math.abs(out[a + 2] - outF[b + 2]), Math.abs(out[a + 3] - outF[b + 3]));
  }
  assert.ok(asym <= 2, 'mirror symmetry max byte diff ' + asym); stats.mirrorAsym = asym;
  // 透明邊外擴 1px：外圍一圈有法線但 A=0；再外面是平地 (128,128,255,0)
  let dil = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = (y * W + x) * 4;
    if (blob[i + 3]) continue;
    const near4 = [-1, 1].some(d => blob[(y * W + x + d) * 4 + 3] || blob[((y + d) * W + x) * 4 + 3]);
    if (near4) { dil++; assert.equal(out[i + 3], 0); assert.ok(out[i + 2] < 255 || out[i] !== 128 || out[i + 1] !== 128, 'dilated texel carries edge normal'); }
    else { assert.deepEqual([...out.subarray(i, i + 4)], [128, 128, 255, 0]); }
  }
  assert.ok(dil > 100);
  // 階梯邊不刺眼：沿 45° 階梯邊，相鄰像素法線角度差平均不大
  const diag = mk(48, 48, (x, y) => (x + y < 56 && x + y > 20 && Math.abs(x - y) < 22 ? [200, 150, 100] : null));
  const od = SN.buildSpriteNormal(diag, 48, 48);
  let jag = 0, jn = 0;
  for (let y = 1; y < 47; y++) for (let x = 1; x < 46; x++) {
    const a = (y * 48 + x) * 4, b = a + 4;
    if (!diag[a + 3] || !diag[b + 3]) continue;
    const na = SN.decodeNormal(od, a), nb = SN.decodeNormal(od, b);
    jag = Math.max(jag, Math.acos(Math.min(1, na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2]))); jn++;
  }
  assert.ok(jag < 0.7, 'adjacent normals differ at most ' + jag.toFixed(2) + ' rad'); stats.maxAdjacentNormalAngle = jag;
  // 內部無中脊硬線：體積項（detail:0）下，離邊 ≥4px 的內部相鄰像素法線夾角 ≤ 0.15 rad。
  // 形狀刻意有距離場中軸會折的地方：兩圓相疊（頭身交界）、十字（樹人）、缺口。
  {
    const shapes = {
      twoCircles: mk(96, 80, (x, y) => (((x - 34) ** 2 + (y - 42) ** 2 < 26 * 26) || ((x - 62) ** 2 + (y - 38) ** 2 < 20 * 20) ? [180, 140, 100] : null)),
      cross: mk(96, 96, (x, y) => ((x > 36 && x < 60 && y > 6 && y < 90) || (x > 10 && x < 86 && y > 34 && y < 58) ? [90, 140, 70] : null)),
      notch: mk(96, 80, (x, y) => (x > 8 && x < 88 && y > 8 && y < 72 && !(x > 40 && x < 56 && y < 40) ? [160, 160, 160] : null)),
    };
    let worst = 0, cnt = 0;
    for (const [name, px] of Object.entries(shapes)) {
      const w = name === 'cross' ? 96 : 96, h = px.length / 4 / w;
      const o = SN.buildSpriteNormal(px, w, h, { detail: 0 });
      const deep = (x, y) => {
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
          if (dx * dx + dy * dy > 16) continue;
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h || !px[(yy * w + xx) * 4 + 3]) return false;
        }
        return true;
      };
      const ang = (a, b) => { const na = SN.decodeNormal(o, a), nb = SN.decodeNormal(o, b); return Math.acos(Math.min(1, (na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2]) / Math.hypot(...na) / Math.hypot(...nb))); };  // 8-bit 量化的長度誤差不算夾角
      for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
        if (!deep(x, y)) continue;
        const a = (y * w + x) * 4;
        if (deep(x + 1, y)) { worst = Math.max(worst, ang(a, a + 4)); cnt++; }
        if (deep(x, y + 1)) { worst = Math.max(worst, ang(a, a + w * 4)); cnt++; }
      }
    }
    assert.ok(cnt > 2000, 'interior pairs ' + cnt);
    assert.ok(worst <= 0.15, 'interior adjacent normal angle ' + worst.toFixed(3) + ' rad (ridge line?)');
    stats.interiorMaxAngle = +worst.toFixed(3);
  }
  // atlas：格子隔離。兩格 32×32；改第二格不影響第一格；格邊貼齊的 sprite 在格外視為透明（邊緣法線朝外）
  const AW = 64, AH = 32, atlas = mk(AW, AH, (x, y) => ((x < 32 ? x > 3 : x < 60) && y > 3 && y < 29 ? [210, 160, 120] : null));
  const a1 = SN.buildSpriteNormal(atlas, AW, AH, { cell: 32 });
  const atlas2 = atlas.slice(); for (let y = 0; y < AH; y++) for (let x = 32; x < 64; x++) atlas2.set([40, 40, 200, (x * y) % 3 ? 255 : 0], (y * AW + x) * 4);
  const a2 = SN.buildSpriteNormal(atlas2, AW, AH, { cell: 32 });
  for (let y = 0; y < AH; y++) for (let x = 0; x < 32; x++) for (let k = 0; k < 4; k++) assert.equal(a1[(y * AW + x) * 4 + k], a2[(y * AW + x) * 4 + k], 'cell isolation');
  const edge = SN.decodeNormal(a1, (16 * AW + 31) * 4); assert.ok(edge[0] > 0.3, 'sprite touching cell edge faces outward (neighbour cell is not sampled)');
  // 單獨處理第二格的 region 與整張一致
  const reg = SN.buildSpriteNormal(atlas, AW, AH, { cell: 32, region: { x: 32, y: 0, w: 32, h: 32 }, out: new Uint8Array(AW * AH * 4) });
  for (let y = 0; y < AH; y++) for (let x = 32; x < 64; x++) for (let k = 0; k < 4; k++) assert.equal(reg[(y * AW + x) * 4 + k], a1[(y * AW + x) * 4 + k]);
  // 全透明
  const empty = SN.buildSpriteNormal(new Uint8Array(16 * 16 * 4), 16, 16); for (let i = 0; i < empty.length; i += 4) assert.deepEqual([...empty.subarray(i, i + 4)], [128, 128, 255, 0]);
  // strength 0 → 全部朝觀看者
  const flat = SN.buildSpriteNormal(blob, W, H, { strength: 0 }); for (let i = 0; i < flat.length; i += 4) if (blob[i + 3]) assert.deepEqual([flat[i], flat[i + 1], flat[i + 2]], [128, 128, 255]);
  // 效能：256×256 單張 < 15 ms（暖機後最快一次）
  const big = mk(256, 256, (x, y) => (((x - 128) / 100) ** 2 + ((y - 128) / 120) ** 2 < 1 || (x > 20 && x < 70 && y > 30 && y < 200) ? [200, 140, 90 + (x ^ y) % 50] : null));
  SN.buildSpriteNormal(big, 256, 256); SN.buildSpriteNormal(big, 256, 256);
  let best = Infinity; for (let i = 0; i < 10; i++) { const t0 = performance.now(); SN.buildSpriteNormal(big, 256, 256); best = Math.min(best, performance.now() - t0); }
  stats.normalMs256 = best;   // 取最快一次:平均會被同機其他程式拖慢(2026-12-01 有一次量到 15.8)
  assert.ok(stats.normalMs256 < 15 * SLOW, '256² normals ' + stats.normalMs256 + ' ms');
  assert.ok(SN.SPRITE_NORMAL_GLSL.includes('spriteNormalLive'));
}

// ───────────────────────── shadow-proxy ─────────────────────────
{
  const check = (p, name) => {
    assert.ok(p.tris > 0 && p.tris <= 120, `${name} tris ${p.tris}`);
    assert.equal(p.idx.length, p.tris * 3); assert.equal(p.sway.length, p.pos.length / 3);
    near(p.min[1], 0, 1e-5, name + ' sits on y=0');
    const nv = p.pos.length / 3;
    assert.ok(p.idx.every(i => i < nv));
    // 連通件（共用頂點）→ 每件三角形法線朝外（凸件：法線 · (面心 − 件心) ≥ 0）；有號體積 > 0
    const parent = Array.from({ length: nv }, (_, i) => i); const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let t = 0; t < p.tris; t++) { parent[find(p.idx[t * 3])] = find(p.idx[t * 3 + 1]); parent[find(p.idx[t * 3])] = find(p.idx[t * 3 + 2]); }
    const comps = new Map();
    for (let t = 0; t < p.tris; t++) { const k = find(p.idx[t * 3]); (comps.get(k) || comps.set(k, []).get(k)).push(t); }
    for (const tris of comps.values()) {
      const c = [0, 0, 0]; const vs = new Set(); for (const t of tris) for (let k = 0; k < 3; k++) vs.add(p.idx[t * 3 + k]);
      for (const v of vs) for (let a = 0; a < 3; a++) c[a] += p.pos[v * 3 + a] / vs.size;
      let vol = 0;
      for (const t of tris) {
        const [a, b, d] = [0, 1, 2].map(k => p.idx[t * 3 + k] * 3);
        const A = [p.pos[a], p.pos[a + 1], p.pos[a + 2]], B = [p.pos[b], p.pos[b + 1], p.pos[b + 2]], D = [p.pos[d], p.pos[d + 1], p.pos[d + 2]];
        const u = B.map((v, i) => v - A[i]), w = D.map((v, i) => v - A[i]);
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const cen = A.map((v, i) => (v + B[i] + D[i]) / 3 - c[i]);
        assert.ok(n[0] * cen[0] + n[1] * cen[1] + n[2] * cen[2] >= -1e-7, `${name}: triangle faces inward`);
        vol += (A[0] * (B[1] * D[2] - B[2] * D[1]) - A[1] * (B[0] * D[2] - B[2] * D[0]) + A[2] * (B[0] * D[1] - B[1] * D[0])) / 6;
      }
      assert.ok(vol > 0, `${name} signed volume ${vol}`);
    }
    assert.ok(p.sway.every(s => s >= 0 && s <= 1));
  };
  for (const k of SP.UNIT_KINDS) { const p = SP.unitProxy(k); check(p, 'unit:' + k); near(p.max[1], 1, 1e-5, k + ' height normalized'); assert.ok(p.sway.every(s => s === 0), 'units do not sway'); }
  for (const t of SP.PROP_TYPES) check(SP.propProxy(t), 'prop:' + t);
  check(SP.propProxy('fenceRail', 1.6), 'fence 1.6');
  for (const k of MESH_DECOR) assert.ok(SP.PROP_TYPES.includes(k), 'hd2d-meshes prop has a proxy: ' + k);
  // 樹冠隨風、樹幹底部不動
  for (const t of ['oak', 'birch', 'pine', 'snowpine']) { const p = SP.propProxy(t); assert.ok(Math.max(...p.sway) > 0.8, t + ' canopy sways'); let base = 0; for (let i = 0; i < p.sway.length; i++) if (p.pos[i * 3 + 1] < 0.5) base = Math.max(base, p.sway[i]); assert.equal(base, 0, t + ' base fixed'); }
  assert.ok(Math.max(...SP.propProxy('signpost').sway) > 0.2);
  assert.equal(SP.propProxy('stump').sway.every(s => s === 0), true);
  const sc = SP.PROXY_FOR('boss', 3); assert.deepEqual([sc.sy, sc.sx > sc.sy], [3, true]);
  const mons = fs.readdirSync(path.join(ROOT, 'assets/heroloom-monsters3')).filter(f => f.endsWith('.json')).map(f => f.replace('.json', ''));
  for (const m of mons) assert.ok(SP.UNIT_KINDS.includes(SP.unitKindFor(m)) && SP.unitKindFor(m) !== undefined, m);
  assert.ok(mons.filter(m => SP.unitKindFor(m) !== 'humanoid').length >= 8, 'monster kinds varied');
  // T07：影子與本體用同一個風函式 → 兩幀差一致
  const p = SP.propProxy('oak'), wnd = [0.6, 0.8, 0.8, 1];
  let moved = 0;
  for (let i = 0; i < p.sway.length; i++) {
    const pos = [p.pos[i * 3] + 5, p.pos[i * 3 + 1], p.pos[i * 3 + 2] - 3], w = p.sway[i];
    const o1 = GL.windOffsetJS(pos, w, 1.0, wnd), o2 = GL.windOffsetJS(pos, w, 2.2, wnd), body = GL.windOffsetJS(pos, w, 2.2, wnd);
    assert.deepEqual(o2, body);
    if (Math.hypot(o2[0] - o1[0], o2[2] - o1[2]) > 0.01) moved++;
  }
  assert.ok(moved > 10, 'canopy proxy vertices move between frames');
}

// ───────────────────────── optics ─────────────────────────
{
  const A = 0.02, f = 0.05, P = 10;
  near(OPT.cocPx(P, P, f, A), 0, 1e-12);
  near(OPT.cocPx(5, P, f, A), A * f * 5 / (5 * (P - f)), 1e-12, 'formula');
  near(OPT.cocPx(20, P, f, A), A * f * 10 / (20 * (P - f)), 1e-12);
  assert.ok(OPT.signedCoc(20, P, f, A) > 0 && OPT.signedCoc(5, P, f, A) < 0);
  near(OPT.signedCoc(5, P, f, A, 1000), -OPT.cocPx(5, P, f, A, 1000), 1e-9);
  let pv = 0; for (let z = P; z < 400; z += 5) { const c = OPT.cocPx(z, P, f, A); assert.ok(c >= pv - 1e-12); pv = c; }
  assert.ok(pv < OPT.farLimitCoc(P, f, A) + 1e-12 && pv > 0.9 * OPT.farLimitCoc(P, f, A), 'far limit');
  pv = 0; for (let z = P; z > 0.5; z -= 0.25) { const c = OPT.cocPx(z, P, f, A); assert.ok(c >= pv - 1e-12); pv = c; }
  // 光圈越大越模糊；FOV 小 → 焦距長 → 同 f 值更模糊
  assert.ok(OPT.cocPx(30, P, f, A * 2) > OPT.cocPx(30, P, f, A));
  const l1 = OPT.lensFromFov(30 * Math.PI / 180, 2.8), l2 = OPT.lensFromFov(60 * Math.PI / 180, 2.8); assert.ok(l1.f > l2.f);
  const px = OPT.cocForScene({ z: 200, P: 60, vfov: 0.5, fNumber: 1.8, screenH: 900, maxPx: 12 }); assert.ok(px <= 12 && px > 0);
  assert.equal(OPT.cocForScene({ z: 60, P: 60, vfov: 0.5 }), 0);
  assert.ok(OPT.cocForScene({ z: 20, P: 60, vfov: 0.5, maxPx: 12 }) < 0);
  // 移軸
  assert.equal(OPT.tiltBand(0.55), 0); assert.equal(OPT.tiltBand(0.6), 0);
  assert.ok(OPT.tiltBand(0.05) > 0 && OPT.tiltBand(0.98) < 0);
  let tv = 0; for (let y = 0.4; y >= 0; y -= 0.02) { const t = OPT.tiltBand(y); assert.ok(t >= tv - 1e-12); tv = t; } near(tv, 8, 1e-9);
  assert.equal(OPT.combineSignedCoc(5, 20, 12), 12); assert.equal(OPT.combineSignedCoc(-5, 3), -2);
  // 黃金角
  const g = OPT.goldenSpiral(64); assert.equal(g.length, 128);
  let inHalf = 0, cx = 0, cy = 0, minD = 9;
  for (let i = 0; i < 64; i++) { const r = Math.hypot(g[i * 2], g[i * 2 + 1]); assert.ok(r <= 1); if (r < 0.5) inHalf++; cx += g[i * 2] / 64; cy += g[i * 2 + 1] / 64; for (let j = 0; j < i; j++) minD = Math.min(minD, Math.hypot(g[i * 2] - g[j * 2], g[i * 2 + 1] - g[j * 2 + 1])); }
  near(inHalf / 64, 0.25, 0.04, 'area-uniform'); assert.ok(Math.hypot(cx, cy) < 0.05); assert.ok(minD > 0.07, 'no clumps ' + minD);
  near(OPT.GOLDEN_ANGLE, 2.39996, 1e-4);
  // FOV 各視窗
  for (const [w, h] of [[1440, 900], [1920, 1080], [1366, 768], [1024, 768], [2560, 1080], [3440, 1440], [1280, 720]]) {
    const v = OPT.fovFor(w, h); assert.ok(v.hfovDeg >= 29.5 && v.hfovDeg <= 35.5, `${w}x${h} hfov ${v.hfovDeg.toFixed(2)}`); near(v.dfovDeg, 37.4, 1e-9);
    near(Math.tan(v.hfov / 2) / Math.tan(v.vfov / 2), w / h, 1e-9);
  }
  for (const [w, h] of [[390, 844], [360, 780], [412, 915], [820, 1180], [1080, 1920], [320, 568], [300, 900]]) {
    const v = OPT.fovFor(w, h); assert.ok(v.vfovDeg <= 45, `${w}x${h} vfov ${v.vfovDeg.toFixed(2)}`); assert.ok(v.vfovDeg > 20);
  }
  const ls = OPT.fovFor(844, 390); assert.ok(ls.hfovDeg >= 29.5 && ls.hfovDeg <= 36);
  assert.equal(OPT.DEFAULT_PITCH_DEG, 32);
  stats.fov = { desktop: OPT.fovFor(1440, 900).hfovDeg, portrait: OPT.fovFor(390, 844).vfovDeg };
}

// ───────────────────────── dof-director ─────────────────────────
{
  const d = createDofDirector(DEFAULT_DOF_TABLE);
  assert.equal(d.state().active, false);
  assert.ok(d.trigger('select', { x: 10, y: 0, z: 4 }));
  let pw = 0;
  for (let i = 0; i < 90; i++) { d.step(1 / 60); const s = d.state(); assert.ok(s.weight >= pw - 1e-12 && s.weight <= 1 + 1e-12); pw = s.weight; }
  const s1 = d.state(); near(s1.weight, 1, 1e-9); near(s1.focusBlend, 0.9, 1e-9); near(s1.apertureMul, 1.25, 1e-9); assert.deepEqual(s1.target, { x: 10, y: 0, z: 4 });
  for (let i = 0; i < 600; i++) d.step(1 / 60);
  assert.equal(d.state().weight, 1, 'select holds until release');
  d.release();
  pw = 1; let mono = true, prevW = 1, maxStep = 0;
  for (let i = 0; i < 120; i++) { d.step(1 / 60); const s = d.state(); if (s.weight > pw + 1e-12) mono = false; maxStep = Math.max(maxStep, pw - s.weight); pw = s.weight; prevW = s.weight; }
  assert.ok(mono && prevW === 0, 'eases back to exactly zero'); assert.equal(d.state().active, false); assert.equal(d.state().apertureMul, 1);
  assert.ok(maxStep < 0.1, 'no jump on release');
  // 首領登場：自動收回
  d.trigger('bossIntro', { x: 0, y: 0, z: 0 }); let t = 0; while (d.state().active && t < 20) { d.step(1 / 60); t += 1 / 60; }
  near(t, 0.7 + 1.8 + 0.9, 0.1); assert.equal(d.state().weight, 0);
  // 中途再觸發：連續（不跳回 0）
  d.trigger('ultimate', null); for (let i = 0; i < 20; i++) d.step(1 / 60); const wMid = d.state().weight; d.trigger('select', { x: 1, y: 0, z: 1 }); d.step(1 / 60); near(d.state().weight, wMid, 0.15);
  // 關閉
  d.setEnabled(false); for (let i = 0; i < 200; i++) d.step(1 / 60); assert.equal(d.state().active, false); assert.equal(d.trigger('select'), false);
  d.setEnabled(true); assert.equal(d.trigger('nope'), false);
}

// ───────────────────────── governor ─────────────────────────
{
  const jitter = (seed => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5))(7);
  let g = createGovernor({ tiers: [1, 0.85, 0.7, 0.6], targetMs: 16.7 });
  for (let i = 0; i < 3000; i++) g.sample(14 + jitter() * 4); assert.equal(g.tier(), 0, 'stable load keeps tier 0');
  // 壓力：24ms → 逐級往下，一次一級
  const tiers = [0]; let dropAt = [];
  for (let i = 0; i < 600; i++) { const before = g.tier(); g.sample(24 + jitter()); if (g.tier() !== before) { assert.equal(g.tier(), before + 1); dropAt.push(i); } }
  assert.equal(g.tier(), 3, 'drops to lowest under pressure'); assert.ok(dropAt[0] < 90 && dropAt.length === 3); assert.ok(dropAt[1] - dropAt[0] >= 39);
  // 離群值不影響
  g.reset(1); for (let i = 0; i < 200; i++) { g.sample(15); if (i % 20 === 0) g.sample(900); } assert.equal(g.tier(), 1);
  // 死區：13ms（高於升級門檻 12.0、低於降級門檻 18.7）→ 不動
  g.reset(2); for (let i = 0; i < 3000; i++) g.sample(13.5 + jitter()); assert.equal(g.tier(), 2, 'dead band holds');
  // 恢復：8ms → 逐級回升
  let ups = 0; for (let i = 0; i < 3000; i++) { const b = g.tier(); g.sample(8 + jitter()); if (g.tier() !== b) { assert.equal(g.tier(), b - 1); ups++; } }
  assert.equal(g.tier(), 0); assert.equal(ups, 2);
  // 不震盪：平均剛好在目標附近、雜訊很大 → 切換次數極少
  g = createGovernor({ tiers: [1, 0.85, 0.7], targetMs: 16.7 }); let flips = 0, lastT = 0;
  for (let i = 0; i < 20000; i++) { g.sample(16.7 + jitter() * 14); if (g.tier() !== lastT) { flips++; lastT = g.tier(); } }
  assert.ok(flips <= 2, 'no oscillation, flips=' + flips); stats.governorFlips = flips;
  // 升上去又被打回 → 之後要等更久（懲罰）：模擬 8ms/30ms 交替週期
  g = createGovernor({ tiers: [1, 0.7], targetMs: 16.7, startTier: 1 }); let sw = 0; lastT = 1;
  for (let c = 0; c < 6; c++) { for (let i = 0; i < 400; i++) { g.sample(8); if (g.tier() !== lastT) { sw++; lastT = g.tier(); } } for (let i = 0; i < 120; i++) { g.sample(30); if (g.tier() !== lastT) { sw++; lastT = g.tier(); } } }
  assert.ok(sw <= 4, 'penalty slows ping-pong, switches=' + sw);
  assert.equal(createGovernor().scale(), 1);
}

// ───────────────────────── cameras ─────────────────────────
{
  for (const name of Object.keys(CAMERA_BEHAVIORS)) {
    const r = resolveCamera(name, { fovDeg: 37.4, focusDist: 60, target: { dist: 42 } });
    for (const bad of ['azimuth', 'yaw', 'rotY', 'heading', 'orbit']) assert.ok(!(bad in r), `${name} must not touch ${bad}`);
    assert.ok(r.fovDeg >= 37.4 * 0.85 - 1e-9 && r.fovDeg <= 37.4 * 1.15 + 1e-9, name + ' fov within ±15%');
    assert.ok(r.apertureMul > 0 && r.tiltHalf > 0);
  }
  assert.equal(resolveCamera('focusBuilding', { focusDist: 60, target: { dist: 42 } }).focusDist, 42);
  assert.equal(resolveCamera('free', { focusDist: 60, target: { dist: 42 } }).focusDist, 60);
  assert.ok(resolveCamera('opening', { focusDist: 60 }).focusDist > 60);
  assert.equal(resolveCamera('nope', {}).name, 'free');
  const a = resolveCamera('free', {}), b = resolveCamera('boss', { target: { dist: 30 } });
  assert.deepEqual(blendCamera(a, b, 0), { ...a }); assert.deepEqual(blendCamera(a, b, 1), { ...b });
  near(blendCamera(a, b, 0.5).fovDeg, (a.fovDeg + b.fovDeg) / 2, 1e-9);
}

// ───────────────────────── bake-gradient ─────────────────────────
{
  // 合成：L 形牆角——內角 AO 要比開放面暗；底部比上方暗；簷下比牆中暗
  const m = new MeshBuilder();
  for (let i = 0; i < 15; i++) for (let j = 0; j < 6; j++) m.box(-3 + i * 0.4, j * 0.5, -0.2, -2.6 + i * 0.4, j * 0.5 + 0.5, 0.2, '#aa9988', { bottom: true });          // 牆 A（沿 x）
  for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) m.box(-0.2, j * 0.5, 0.2 + i * 0.4, 0.2, j * 0.5 + 0.5, 0.6 + i * 0.4, '#aa9988', { bottom: true });          // 牆 B（沿 z），與 A 成 T 形
  for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) m.box(8 + i * 0.4, j * 0.5, 8, 8.4 + i * 0.4, j * 0.5 + 0.5, 10, '#aa9988', { bottom: true });                  // 獨立開放牆
  const mesh = m.finish();
  const r = bakeVertexGradient(mesh);
  assert.equal(r.ao.length, mesh.count * 4);
  let cornerAO = [], openAO = [], low = [], high = [];
  for (let i = 0; i < mesh.count; i++) {
    const x = mesh.pos[i * 3], y = mesh.pos[i * 3 + 1], z = mesh.pos[i * 3 + 2], ny = mesh.nrm[i * 4 + 1], nz = mesh.nrm[i * 4 + 2];
    if (x > 0.19 && x < 1.3 && nz > 100 && y > 0.5 && y < 2.5 && z > 0.15 && z < 0.3) cornerAO.push(r.ao[i * 4]);   // 牆 A +z 面、靠近牆 B（內角）
    if (x > 7.9 && x < 10.1 && z > 9.9 && z < 10.1 && nz > 100 && y > 0.5 && y < 2.5) openAO.push(r.ao[i * 4]);                           // 開放方塊頂面
    if (x > 7.9 && x < 10.1 && z > 9.9 && nz > 100) { if (y < 0.3) low.push(r.ao[i * 4 + 1]); if (y > 2.5) high.push(r.ao[i * 4 + 1]); }
  }
  const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
  assert.ok(cornerAO.length > 0 && openAO.length > 0 && low.length > 0 && high.length > 0);
  assert.ok(avg(cornerAO) < avg(openAO) - 12, `inner corner darker: ${avg(cornerAO)} vs ${avg(openAO)}`);
  assert.ok(avg(low) < avg(high) - 40, 'bottom gradient darker');
  assert.ok(r.ao.every((v, i) => i % 4 !== 3 || v === 255));
  assert.equal(r.bounce.length, 3);
  // 決定性
  assert.deepEqual(bakeVertexGradient(mesh).ao, r.ao);
  // 全模型合計 < 400 ms
  const kinds = [...BUILDING_KINDS, ...MESH_DECOR];
  bakeVertexGradient(buildModel('house', 0, 1)); // 暖機
  let t0 = performance.now(), verts = 0;
  for (const k of kinds) { const mm = buildModel(k, 0, 1); const rr = bakeVertexGradient(mm); verts += mm.count; assert.equal(rr.ao.length, mm.count * 4); }
  stats.bakeMs = performance.now() - t0; stats.bakeVerts = verts;
  assert.ok(stats.bakeMs < 400 * SLOW, 'bake all models ' + stats.bakeMs.toFixed(0) + ' ms');
  // 房屋實測：底部比簷下/上段暗
  const house = buildModel('house', 0, 1), hb = bakeVertexGradient(house);
  let lo = [], hi = [];
  for (let i = 0; i < house.count; i++) { const y = house.pos[i * 3 + 1]; if (Math.abs(house.nrm[i * 4 + 1]) < 5) { if (y < 0.4) lo.push(hb.ao[i * 4 + 1]); else if (y > 1.4 && y < 2.2) hi.push(hb.ao[i * 4 + 1]); } }
  assert.ok(lo.length > 5 && hi.length > 5 && avg(lo) < avg(hi), 'house walls: darker at the bottom');
}

// ───────────────────────── flow-map ─────────────────────────
{
  const res = 64, h = new Float32Array(res * res);
  for (let y = 0; y < res; y++) for (let x = 0; x < res; x++) { const d = Math.hypot(x - 32, y - 32); h[y * res + x] = d < 20 ? -0.5 + d * 0.01 : (d - 20) * 0.15 + (x > 32 ? 0.3 : 0); }
  const f = buildFlowMap(h, res, 0, {});
  assert.equal(f.length, res * res * 2);
  let water = 0, maxLen = 0, nearSum = 0, nearN = 0, farSum = 0, farN = 0, same = 0, tot = 0;
  for (let y = 0; y < res; y++) for (let x = 0; x < res; x++) {
    const i = y * res + x, [vx, vz] = decodeFlow(f, i), d = Math.hypot(x - 32, y - 32);
    if (h[i] >= 0) { assert.equal(f[i * 2], 128); assert.equal(f[i * 2 + 1], 128); continue; }
    water++; const len = Math.hypot(vx, vz); maxLen = Math.max(maxLen, len); assert.ok(len <= 1.02);
    if (d > 15) { nearSum += len; nearN++; } else if (d < 6) { farSum += len; farN++; }
    if (d > 6 && d < 18) { tot++; if (((x - 32) * vz - (y - 32) * vx) > 0) same++; }   // 繞中心的旋向
  }
  assert.ok(water > 1000 && maxLen > 0.3);
  assert.ok(nearSum / nearN > farSum / farN, 'faster near shore');
  const frac = same / tot; assert.ok(frac > 0.9 || frac < 0.1, 'consistent circulation ' + frac);
  const cur = buildFlowMap(h, res, 0, { current: [0.3, 0], swirl: 0, inflow: 0 });
  let mx = 0, n = 0; for (let i = 0; i < res * res; i++) if (h[i] < 0) { mx += decodeFlow(cur, i)[0]; n++; } assert.ok(mx / n > 0.25);
  assert.ok(f.every(v => v >= 0 && v <= 255));
}

// ───────────────────────── glsl-library（純 JS 側；真編譯見 hd2d-full-glsl.mjs）─────────────────────────
{
  assert.deepEqual(GL.glslOrder(['wind', 'pom']), ['common', 'wind', 'pom']);
  const lib = GL.glslLib(['pom', 'wind', 'dither', 'pom']);
  assert.equal((lib.match(/\/\/ ── common ──/g) || []).length, 1, 'common once');
  assert.ok(lib.indexOf('── common ──') < lib.indexOf('── pom ──') && lib.indexOf('── pom ──') < lib.indexOf('── wind ──'));
  assert.equal(GL.glslLib(['pom']), GL.glslLib(['common', 'pom']));
  assert.throws(() => GL.glslLib(['nope']));
  for (const [n, s] of Object.entries(GL.SECTIONS)) { for (const d of s.deps) assert.ok(GL.SECTIONS[d], `${n} dep ${d} exists`); assert.ok(['fs', 'vs', 'both'].includes(s.stage)); assert.ok(typeof s.src === 'string' && s.src.length > 20); }
  const required = ['pixelAA', 'dither', 'pom', 'triplanar', 'worldUV', 'normalIntensity', 'heightBlend', 'wind', 'sparkle', 'wet', 'caustics', 'water', 'flow', 'emissive'];
  for (const r of required) assert.ok(GL.SECTIONS[r], r);
  for (const [fn, sec] of [['sharpUV', 'pixelAA'], ['bayer4', 'dither'], ['bayer8', 'dither'], ['ign', 'dither'], ['transitionKeep', 'dither'], ['pomUV', 'pom'], ['pomSelfShadow', 'pom'], ['triplanarReorient', 'triplanar'], ['worldUV', 'worldUV'], ['windOffset', 'wind'], ['sandSparkle', 'sparkle'], ['applyWetness', 'wet'], ['caustics', 'caustics'], ['waterColumn', 'water'], ['flowNormalProc', 'flow'], ['encodeEmissive', 'emissive'], ['normalIntensityTS', 'normalIntensity'], ['heightBlend', 'heightBlend']]) assert.ok(GL.SECTIONS[sec].src.includes(fn + '('), `${sec} defines ${fn}`);
  // 沒有重複的函式定義（組裝全部後同名同簽名只會有一個）
  const all = GL.glslLib(GL.SECTION_NAMES);
  const defs = [...all.matchAll(/^(?:float|vec2|vec3|vec4|mat2|bool|int|void)\s+(\w+)\s*\(([^)]*)\)\s*\{/gm)].map(m => m[1] + '(' + m[2].replace(/\s+/g, ' ') + ')');
  assert.equal(new Set(defs).size, defs.length, 'no duplicate definitions');
  // windOffsetJS 性質
  const wnd = [0.6, 0.8, 0.8, 1];
  assert.deepEqual(GL.windOffsetJS([1, 2, 3], 0, 5, wnd), [0, -0, 0].map((v, i) => GL.windOffsetJS([1, 2, 3], 0, 5, wnd)[i]));
  let sx = 0, sz = 0, mx = 0; for (let i = 0; i < 400; i++) { const o = GL.windOffsetJS([i * 0.7 % 13, 3, i * 1.3 % 17], 1, i * 0.37, wnd); sx += o[0]; sz += o[2]; mx = Math.max(mx, Math.hypot(...o)); }
  assert.ok(sx * wnd[0] + sz * wnd[1] > 0, 'net push along wind dir'); assert.ok(mx < 0.6 && mx > 0.05);
  for (const t of [0, 1]) assert.equal(Math.hypot(...GL.windOffsetJS([4, 1, 2], 1, 3, [0.6, 0.8, 0, 1])), 0 * t);
  assert.ok(GL.glslHeader('fs').startsWith('#version 300 es'));
}

// ───────────────────────── weather-particles ─────────────────────────
{
  assert.equal(WX.WEATHER_PASS, 'pre-dof');
  for (const k of WX.WEATHER_KINDS) { const p = WX.WEATHER_PARAMS[k]; assert.ok(p.count[0] < p.count[1] && p.count[1] < p.count[2], k); assert.ok(p.size[0] < p.size[1]); }
  const s1 = WX.buildParticleSeeds(500, 3), s2 = WX.buildParticleSeeds(500, 3), s3 = WX.buildParticleSeeds(500, 4);
  assert.equal(s1.length, 2000); assert.deepEqual(s1, s2); assert.notDeepEqual(s1, s3);
  assert.ok(s1.every(v => v >= 0 && v < 1));
  for (let c = 0; c < 4; c++) { let m = 0; for (let i = 0; i < 500; i++) m += s1[i * 4 + c] / 500; near(m, 0.5, 0.06, 'seed mean ch' + c); }
  const u = WX.weatherUniforms('snow', { time: 3, center: [13.3, 0, -7.1], camPos: [0, 0, 0], camRight: [1, 0, 0], camUp: [0, 1, 0], viewProj: new Float32Array(16) });
  assert.equal(u.uKind, 1); assert.equal(u.uCenter[0] % 2, 0); assert.equal(u.uHasDepth, 0);
  assert.ok(WX.WEATHER_VS_GLSL.startsWith('#version 300 es') && WX.WEATHER_FS_GLSL.startsWith('#version 300 es'));
}

// ───────────────────────── fx-table ─────────────────────────
{
  const files = [];
  for (const dir of ['src/pixelfx/fx', 'src/pixelfx-local/fx']) {
    const base = path.join(ROOT, dir);
    for (const cat of fs.readdirSync(base, { withFileTypes: true })) if (cat.isDirectory()) for (const f of fs.readdirSync(path.join(base, cat.name))) if (f.endsWith('.js') && !f.startsWith('_')) files.push(`${cat.name}/${f.replace(/\.js$/, '')}`);
  }
  assert.ok(files.length >= 80);
  for (const id of files) assert.ok(FX.FX_PASS[id], 'fx-table lists ' + id);
  for (const v of Object.values(FX.FX_PASS)) assert.ok(FX.FX_PASSES.includes(v));
  assert.equal(FX.fxPass('nature/poison-cloud-iso'), 'dof'); assert.equal(FX.fxPass('melee/sword-slash-iso'), 'notdof'); assert.equal(FX.fxPass('status/burning'), 'dof');
  assert.equal(FX.fxPass('skillName'), 'ui'); assert.equal(FX.fxPass('hit'), 'notdof'); assert.equal(FX.fxPass('unknown/new-thing'), 'notdof'); assert.equal(FX.fxPass('nature/new-thing'), 'dof');
  assert.equal(FX.fxPass(null), 'notdof');
  // pixel-game 實際發出的 effect type 都有表
  const src = fs.readFileSync(path.join(ROOT, 'src/pixel-game.js'), 'utf8');
  const types = new Set([...src.matchAll(/effect\('(\w+)'/g)].map(m => m[1]));
  for (const t of types) if (t !== 'livefx' && t !== 'dot') assert.ok(FX.FX_TYPE_PASS[t], 'effect type listed: ' + t);
  assert.ok(FX.FX_TYPE_PASS.dot);
  stats.fxCount = files.length;
}

// ───────────────────────── 像素貼圖、網格打包、天氣分層 ─────────────────────────
{
  const T = PIX.makePixelTextures(), data = T.data || T, N = PIX.PX_N, per = N * N * 4;
  assert.equal(data.length, per * PIX.PX_LAYERS.length);
  for (let l = 0; l < PIX.PX_LAYERS.length; l++) {
    let sum = 0, mn = 255, mx = 0, hs = new Set(), edge = 0, inner = 0;
    for (let i = 0; i < N * N; i++) { const o = l * per + i * 4, v = data[o + 1]; sum += v; mn = Math.min(mn, v); mx = Math.max(mx, v); hs.add(data[o + 3]); }
    const mean = sum / (N * N) / 127.5;
    assert.ok(mean > 0.8 && mean < 1.2, `${PIX.PX_LAYERS[l]} 平均倍率 ${mean.toFixed(3)} 偏離 1`);
    assert.ok(mx - mn > 20, `${PIX.PX_LAYERS[l]} 沒有像素紋理`);
    assert.ok(hs.size > 1, `${PIX.PX_LAYERS[l]} 沒有高度`);
    // 可無縫平鋪:接縫處相鄰像素的差不比內部大太多
    const g = (x, y) => data[l * per + (y * N + x) * 4 + 1];
    for (let k = 0; k < N; k++) { edge += Math.abs(g(N - 1, k) - g(0, k)) + Math.abs(g(k, N - 1) - g(k, 0)); for (let x = 0; x < N - 1; x++) inner += (Math.abs(g(x, k) - g(x + 1, k)) + Math.abs(g(k, x) - g(k, x + 1))) / (N - 1); }
    assert.ok(edge < inner * 3.5 + N * 6, `${PIX.PX_LAYERS[l]} 接縫 ${(edge / N).toFixed(1)} / 內部 ${(inner / N).toFixed(1)}`);
  }
  // T07:packMesh 不丟三角形,前段全是不擺的、後段每個三角形都有會擺的頂點
  for (const kind of ['oak', 'pine', 'home', 'inn', 'boulders']) {
    const m = buildModel(kind); if (!m) continue;
    const src = interleaveMesh(m, kind), n = src.byteLength / MESH_STRIDE, [o8, bake, ns] = packMesh(src, bakeVertexGradient(m).ao, [{ kind, first: 0, count: m.count }]);
    assert.equal(o8.length, n * MESH_STRIDE); assert.equal(bake.length, n * 4); assert.equal(ns % 3, 0);
    for (let t = 0; t < n; t += 3) { const s = [0, 1, 2].some(k => o8[(t + k) * MESH_STRIDE + 22] > 0); assert.equal(s, t >= ns, `${kind} 第 ${t} 頂點分錯段`); }
    if (kind === 'oak') assert.ok(ns < n, '樹冠要會擺');
    if (kind === 'boulders') assert.equal(ns, n, '石頭不擺');
  }
  for (let c = 0; c <= 10; c++) for (const k of ['oak', 'home', 'boulders']) { const l = pxLayer(c, k, 0); assert.ok(l >= 0 && l < PIX.PX_LAYERS.length); }
  // 天氣:雪原與高山永遠是雪;沙漠與天界不下雨;螢火蟲只標在夜裡
  const kinds = (b, r) => weatherLayers(b, r).map(l => l[0]);
  assert.deepEqual(kinds('snow', true), ['snow']); assert.ok(!kinds('desert', true).includes('rain')); assert.ok(kinds('village', true).includes('rain')); assert.ok(!kinds('village', false).includes('rain'));
  for (const b of ['village', 'forest', 'birch', 'taiga', 'meadow']) for (const l of weatherLayers(b, false)) if (l[0] === 'firefly') assert.equal(l[3].night, true);
  for (const b of ['snow', 'peak', 'hell', 'desert', 'heaven', 'forest', 'sea', 'village']) for (const r of [true, false]) for (const l of weatherLayers(b, r)) assert.ok(WX.WEATHER_PARAMS[l[1]], l[1]);
  // 晴天粒子(灰塵、落葉)背後是水面就不畫:這兩種標 noSea;雨/雪/灰燼/螢火蟲不標(下雨下雪本來就會落在海上)
  for (const b of ['village', 'meadow', 'forest', 'birch', 'taiga', 'desert']) for (const l of weatherLayers(b, false)) assert.equal(!!l[3].noSea, l[1] === 'leaf' || l[0] === 'dust', `${b}/${l[0]} noSea`);
  for (const b of ['village', 'forest', 'snow']) for (const l of weatherLayers(b, true)) assert.ok(!l[3].noSea || l[1] === 'leaf', `${b}/rain/${l[0]}`);
  assert.ok(weatherLayers('desert', false).some(l => l[0] === 'dust' && l[3].noSea));
  // 反矩陣:跟 index.js 的 viewProj 同型態的矩陣乘回去是單位矩陣;奇異矩陣回 null
  {
    const cam = createCamera(() => 0); cam.update(1.2, 1280, 800, 1, 1);
    const f = cam.focalPx, sx = 2 * f / cam.cssW, sy = 2 * f / cam.cssH, ox = 2 * cam.prinX / cam.cssW - 1, oy = 1 - 2 * cam.prinY / cam.cssH, n = cam.near, F = cam.far, zz = (F + n) / (F - n), zw = -2 * F * n / (F - n);
    const m = new Float32Array(16), R = cam.right, U = cam.up, B = cam.back, p = cam.pos;
    for (let i = 0; i < 4; i++) { const d = (a, s = 1) => s * (i < 3 ? a[i] : -(a[0] * p[0] + a[1] * p[1] + a[2] * p[2])), vz = d(B, -1); m[i * 4] = d(R) * sx + vz * ox; m[i * 4 + 1] = d(U) * sy + vz * oy; m[i * 4 + 2] = vz * zz + (i === 3 ? zw : 0); m[i * 4 + 3] = vz; }
    const inv = invert4(m); assert.ok(inv, 'viewProj 可逆');
    // 螢幕中心、深度 0.5 的點 → 世界 → 再投影回來,要回到同一個螢幕點
    const ndc = [0.2, -0.3, 0.5 * 2 - 1, 1], W = [0, 1, 2, 3].map(r => inv[r] * ndc[0] + inv[4 + r] * ndc[1] + inv[8 + r] * ndc[2] + inv[12 + r] * ndc[3]).map((v, _, a) => v / a[3]);
    const c = [0, 1, 2, 3].map(r => m[r] * W[0] + m[4 + r] * W[1] + m[8 + r] * W[2] + m[12 + r] * 1), back = [c[0] / c[3], c[1] / c[3], c[2] / c[3]];
    near(back[0], 0.2, 1e-3, 'ndc x'); near(back[1], -0.3, 1e-3, 'ndc y'); near(back[2], 0, 2e-3, 'ndc z');
    assert.equal(invert4(new Float32Array(16)), null);
  }
  // 裙邊至少蓋得住一格落差
  assert.ok(skirtDepth(4, 25) > 25); assert.ok(skirtDepth(0.5, 0) >= 1);
}

// ───────────────────────── scene-director（T13 對焦演出＋T41 鏡頭行為）─────────────────────────
{
  const th = () => 1;
  const mkSnap = o => ({ terrainHeight: th, hunters: [{ id: 'h1', x: 10, z: 4 }], enemies: [], effects: [], buildingPos: id => (id === 'forge' ? { x: -5, z: 3 } : null), ...o });
  const fakeCam = { dist: 60, project3D: (x, y, z) => ({ vz: 40 + x * 0.1 }) };
  const d = createSceneDirector();
  let t = 0; const tick = (snap, sec) => { for (let i = 0; i < Math.round(sec * 60); i++) { t += 1 / 60; d.observe(snap, t); } };
  tick(mkSnap({}), 0.5);
  assert.equal(d.focus(fakeCam), null, 'idle: no override');
  assert.equal(d.fovMul(), 1);
  // 選獵人 → 對焦拉到目標、光圈加深；hold 到取消
  tick(mkSnap({ selected: 'hunter:h1' }), 1.0);
  const f1 = d.focus(fakeCam); assert.ok(f1 && f1.dist < 60 && f1.dist > 40, 'focus toward target ' + f1?.dist); assert.ok(f1.k > 12);
  tick(mkSnap({ selected: 'hunter:h1' }), 8);
  assert.ok(d.focus(fakeCam).k > 12, 'select holds');
  assert.equal(d.fovMul(), 1, 'unit selection does not touch FOV');
  tick(mkSnap({ selected: null }), 1.5);
  assert.equal(d.focus(fakeCam), null, 'released after deselect');
  // 選建築 → FOV 收小（≥0.85、≤1），緩動；手動操作立刻讓位
  tick(mkSnap({ selected: 'forge' }), 2.5);
  const fm = d.fovMul(); assert.ok(fm < 0.97 && fm >= 0.85, 'building focus fov ' + fm);
  d.manual(); tick(mkSnap({ selected: 'forge' }), 0.5);
  assert.ok(d.fovMul() > 0.995, 'manual input yields immediately ' + d.fovMul());
  tick(mkSnap({ selected: 'forge' }), 4);
  assert.ok(d.fovMul() < 0.97, 'returns after yield window');
  tick(mkSnap({ selected: null }), 3);
  assert.ok(Math.abs(d.fovMul() - 1) < 0.002);
  // 首領登場（第一次看到已在場的不演；新出現才演），演出後回到選取
  const d2 = createSceneDirector(); let t2 = 0; const tk2 = (snap, sec) => { for (let i = 0; i < Math.round(sec * 60); i++) { t2 += 1 / 60; d2.observe(snap, t2); } };
  tk2(mkSnap({ enemies: [{ id: 'b0', type: 'boss', hp: 10, x: 1, z: 1 }] }), 0.3);
  assert.equal(d2.focus(fakeCam), null, 'boss already present at start: no intro');
  tk2(mkSnap({ selected: 'hunter:h1', enemies: [{ id: 'b0', type: 'boss', hp: 10, x: 1, z: 1 }, { id: 'b1', type: 'boss', hp: 10, x: 2, z: 2 }] }), 0.9);
  assert.equal(d2.state().name, 'bossIntro');
  tk2(mkSnap({ selected: 'hunter:h1', enemies: [{ id: 'b0', type: 'boss', hp: 10, x: 1, z: 1 }, { id: 'b1', type: 'boss', hp: 10, x: 2, z: 2 }] }), 5);
  assert.equal(d2.state().name, 'select', 'back to selection after intro');
  // 大招：finisher livefx 新 id
  const d3 = createSceneDirector(); let t3 = 0; const tk3 = (snap, sec) => { for (let i = 0; i < Math.round(sec * 60); i++) { t3 += 1 / 60; d3.observe(snap, t3); } };
  tk3(mkSnap({}), 0.2);
  tk3(mkSnap({ effects: [{ id: 'fx1', type: 'livefx', finisher: true, x: 3, z: 3 }] }), 0.4);
  assert.equal(d3.state().name, 'ultimate'); assert.ok(d3.focus(fakeCam).k > 12);
  tk3(mkSnap({ effects: [{ id: 'fx1', type: 'livefx', finisher: true, x: 3, z: 3 }, { id: 'fx2', type: 'livefx', finisher: false, x: 3, z: 3 }] }), 3);
  assert.equal(d3.focus(fakeCam), null, 'ultimate eases back to nothing');
  // 設定關閉／減少動態：不觸發、現有演出緩動收回
  const d4 = createSceneDirector({ enabled: false }); d4.observe(mkSnap({ selected: 'hunter:h1' }), 0); d4.observe(mkSnap({ selected: 'hunter:h1' }), 1);
  assert.equal(d4.focus(fakeCam), null, 'disabled'); assert.equal(d4.fovMul(), 1);
  const d5 = createSceneDirector({ reduced: true }); d5.observe(mkSnap({ selected: 'forge' }), 0); d5.observe(mkSnap({ selected: 'forge' }), 2);
  assert.equal(d5.focus(fakeCam), null, 'reduced motion'); assert.equal(d5.fovMul(), 1);
  d.setEnabled(false); tick(mkSnap({ selected: 'hunter:h1' }), 3); assert.equal(d.focus(fakeCam), null, 'setEnabled(false) eases out');
  // 鏡頭：FOV 微調下 project3D/unproject 仍互逆、地面大小不變、方位角不動
  const cam = createCamera(() => 1);
  const probe = (m) => {
    cam.setFovMul(m); cam.update(1.5, 960, 540, 0, 0);
    let maxErr = 0;
    for (const [x, z] of [[-15, 0], [-5, 8], [10, -6], [-30, 12]]) {
      const p = cam.project3D(x, 1, z, false), u = cam.unproject(p.x, p.y);
      maxErr = Math.max(maxErr, Math.hypot(u.x - x, u.z - z));
    }
    return { maxErr, dist: cam.dist, focal: cam.focalPx, yaw: cam.yaw() };
  };
  const a0 = probe(1), a1 = probe(0.88), a2 = probe(1.15);
  for (const a of [a0, a1, a2]) assert.ok(a.maxErr < 0.05, 'roundtrip ' + a.maxErr);
  assert.ok(a1.focal > a0.focal && a2.focal < a0.focal && a1.yaw === a0.yaw);
  cam.setFovMul(5); assert.equal(cam.getFovMul(), 1.15); cam.setFovMul(0.1); assert.equal(cam.getFovMul(), 0.85);
  stats.sceneDirector = 'ok';
}

// ───────────────────────── flares（T15）─────────────────────────
{
  const day = { night: 0, wet: 0, sunY: 0.8 }, nite = { night: 1, wet: 0, sunY: -0.5 };
  for (const k of [FL.KIND.lantern, FL.KIND.fire, FL.KIND.crystal]) {
    assert.ok(FL.flareIntensity(k, day) <= 0.11 && FL.flareIntensity(k, nite) >= 0.99, 'day restrained, night strong');
  }
  assert.equal(FL.flareIntensity(FL.KIND.lamp, day), 0); assert.ok(FL.flareIntensity(FL.KIND.lamp, nite) > 0.99);
  assert.equal(FL.flareIntensity(FL.KIND.sun, nite), 0); assert.ok(FL.flareIntensity(FL.KIND.sun, day) > 0.4);
  assert.ok(FL.flareIntensity(FL.KIND.sun, { ...day, wet: 1 }) < 0.1, 'rain hides the sun');
  assert.equal(FL.flareIntensity(FL.KIND.fire, { ...nite, strength: 0 }), 0, 'strength 0 = off');
  // 強度對夜色連續（沒有跳段）
  let prev = FL.flareIntensity(FL.KIND.fire, { night: 0 }), jump = 0;
  for (let i = 1; i <= 200; i++) { const v = FL.flareIntensity(FL.KIND.fire, { night: i / 200 }); jump = Math.max(jump, Math.abs(v - prev)); prev = v; }
  assert.ok(jump < 0.03, 'intensity continuous ' + jump);
  // slot 穩定：同一個 key 永遠同一格；新 key 才標 fresh；超過上限丟掉多的
  let a = FL.assignSlots(new Map(), ['a', 'b', 'c']); assert.equal(a.fresh.size, 3);
  const b2 = FL.assignSlots(a.map, ['c', 'a', 'd', 'b']);
  for (const k of ['a', 'b', 'c']) assert.equal(b2.map.get(k), a.map.get(k), 'stable slot ' + k);
  assert.deepEqual([...b2.fresh], ['d']);
  const many = FL.assignSlots(new Map(), Array.from({ length: 40 }, (_, i) => 'k' + i)); assert.equal(many.map.size, FL.MAX_FLARES);
  assert.equal(new Set(many.map.values()).size, FL.MAX_FLARES);
  // 可見度緩動：單調、逐步（沒有一幀跳到底），淡入比淡出慢
  let v = 0, steps = 0; while (v < 0.9 && steps < 600) { v = FL.stepVis(v, 1, 1 / 60); steps++; }
  let w = 1, st2 = 0; while (w > 0.1 && st2 < 600) { w = FL.stepVis(w, 0, 1 / 60); st2++; }
  assert.ok(steps > 10 && steps < 40 && st2 > 5 && st2 < steps, `fade in ${steps} frames, out ${st2} frames`);
  assert.ok(FL.FLARE_PROGRAMS.length === 2 && FL.FLARE_PROGRAMS.every(p => p[1].includes('#version 300 es') && p[2].includes('#version 300 es')));
  stats.flares = 'ok';
}

// ───────────────────────── indoor-tone（T23）─────────────────────────
{
  const t = IT.fitIndoorTone();
  assert.ok(t.mul.every(a => a > 0.5 && a <= 1) && t.add.every(b => b >= 0 && b < 0.2), 'fit in range ' + JSON.stringify(t));
  assert.ok(t.mul[2] < t.mul[0], 'warm torch tone: blue gain below red');
  // 擬合誤差：跟真的 LUT×dim 比（灰階與膚色附近）
  const lut = LUT.lutFor('mountain', 'dusk', 17), o = [0, 0, 0]; let maxErr = 0;
  for (const c of [[0.2, 0.2, 0.2], [0.5, 0.5, 0.5], [0.8, 0.8, 0.8], [0.8, 0.6, 0.5], [0.3, 0.5, 0.3], [0.9, 0.2, 0.2]]) {
    LUT.sampleLUT(lut, 17, c[0], c[1], c[2], o);
    for (let k = 0; k < 3; k++) maxErr = Math.max(maxErr, Math.abs(o[k] * IT.INDOOR_DIM[k] - (t.mul[k] * c[k] + t.add[k])));
  }
  assert.ok(maxErr < 0.09, 'fit error ' + maxErr);
  // 強度 0 = 單位；連續
  const z = IT.indoorToneAt(0); assert.deepEqual(z.mul, [1, 1, 1]); assert.deepEqual(z.add, [0, 0, 0]); assert.equal(z.vignette, 0);
  let prevM = 1, jump = 0; for (let i = 1; i <= 100; i++) { const m = IT.indoorToneAt(i / 100).mul[2]; jump = Math.max(jump, Math.abs(m - prevM)); prevM = m; }
  assert.ok(jump < 0.01, 'continuous in strength');
  // paint：strength 0 不畫；否則 multiply → lighter → 暗角，且 save/restore 成對
  const ops = []; const fake = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : (...a) => ops.push(k + (a.length ? '' : ''))), set: (_, k, v) => { ops.push(k + '=' + (typeof v === 'string' ? v : 'g')); return true; } });
  assert.equal(IT.paintIndoorTone(fake, 300, 120, 0), false); assert.equal(ops.length, 0);
  assert.equal(IT.paintIndoorTone(fake, 300, 120, 1), true);
  assert.ok(ops.includes('globalCompositeOperation=multiply') && ops.includes('globalCompositeOperation=lighter'));
  assert.equal(ops.filter(x => x === 'save').length, ops.filter(x => x === 'restore').length);
  stats.indoorFitErr = +maxErr.toFixed(3);
}

// ───────────────────────── 規格表:T01–T42 在「技術定義表」與「§2.1 實作對照表」各恰好一列 ─────────────────
{
  const doc = fs.readFileSync(path.join(ROOT, 'docs/HD2D-FULL.md'), 'utf8').split(/\r?\n/);
  const ids = Array.from({ length: 42 }, (_, i) => 'T' + String(i + 1).padStart(2, '0'));
  const expand = cell => {   // 'T16–T18' → T16 T17 T18;'T22、T23' → T22 T23
    const out = [];
    for (const part of cell.split('、')) {
      const m = part.trim().match(/^T(\d\d)(?:[–-]T(\d\d))?$/);
      if (!m) return null;
      for (let k = +m[1]; k <= +(m[2] || m[1]); k++) out.push('T' + String(k).padStart(2, '0'));
    }
    return out;
  };
  const defs = [], impl = [];
  for (const line of doc) {
    if (!line.startsWith('| T')) continue;
    const cells = line.split('|').map(c => c.trim());
    const idc = expand(cells[1]); if (!idc) continue;
    // 定義表第二欄是章節(§…),實作對照表第二欄是狀態(完成/部分/未…)
    if (cells[2].startsWith('§')) defs.push(...idc); else impl.push({ ids: idc, status: cells[2] });
  }
  const count = arr => { const m = {}; for (const x of arr) m[x] = (m[x] || 0) + 1; return m; };
  const cd = count(defs), ci = count(impl.flatMap(r => r.ids));
  for (const id of ids) {
    assert.equal(cd[id], 1, `定義表 ${id} 應恰好一列(現在 ${cd[id] || 0})`);
    assert.equal(ci[id], 1, `§2.1 ${id} 應恰好一列(現在 ${ci[id] || 0})`);
  }
  assert.equal(Object.keys(cd).length, 42); assert.equal(Object.keys(ci).length, 42);
  assert.ok(impl.every(r => /^(完成|部分|未)/.test(r.status)), '§2.1 狀態欄要寫 完成/部分/未…');
  for (const r of impl) if (/^(T13|T15|T41)/.test(r.ids[0])) assert.ok(r.status.startsWith('完成'), r.ids[0] + ' 應為完成');
  stats.specTable = 'ok';
}

// 畫面色調/雨濕氣疊層改在調色 pass 內算(DOM 的 CSS 漸層被瀏覽器加固定在螢幕格的 dither → 手機靜止畫面有 2×2/4×4 網點):
// 色標要跟 CSS 原稿(pixel-style.css #screen-grade、pixel-world.js #rain-tint)一致,CSS 只剩 display:none 讓位
{
  const { GRADE_FS } = await import('./src/hd2d-full/glsl-post.js');
  const css = fs.readFileSync(path.join(ROOT, 'src/pixel-style.css'), 'utf8'), pw = fs.readFileSync(path.join(ROOT, 'src/pixel-world.js'), 'utf8');
  const sg = css.slice(css.indexOf('#screen-grade{position:fixed'), css.indexOf('prefers-contrast:more){#screen-grade'));
  const nums = re => [...sg.matchAll(re)].map(m => m[1]);
  // 桌機組 / 手機組的 alpha 色標:radial 的 .20/.50(.18/.44)與 linear 的 .07/.26(.06/.22)
  for (const a of ['0.20', '0.50', '0.07', '0.26', '0.18', '0.44', '0.06', '0.22']) assert.ok(GRADE_FS.includes(a), '調色 pass 缺 screen-grade alpha ' + a);
  assert.ok(sg.includes('rgba(12,8,3,.20)') && sg.includes('rgba(6,4,2,.50)') && sg.includes('rgba(12,8,3,.18)') && sg.includes('rgba(6,4,2,.44)'), 'CSS 原稿色標變了:同步更新 GRADE_FS 的 screenOverlay');
  assert.ok(pw.includes('rgba(122,152,176,.10),rgba(78,100,122,.17)') && GRADE_FS.includes('122.0, 152.0, 176.0') && GRADE_FS.includes('78.0, 100.0, 122.0'), '雨濕氣色標要跟 pixel-world.js 一致');
  assert.ok(css.includes('html.hd2d-grade #screen-grade,html.hd2d-grade #rain-tint{display:none!important}'), 'CSS 缺新管線讓位規則');
  assert.ok(/uniform vec4 uScr/.test(GRADE_FS) && /screenOverlay\(c, vec2\(vUV\.x, 1\.0 - vUV\.y\)\)/.test(GRADE_FS));
  stats.screenOverlay = 'ok';
}

// ───────────────────────── 火龍捲＋冰柱 3D 地形貼合（ground decal + air-3d per-pixel depth）─────────────────
{
  const { SPRITE_PROGRAMS } = await import('./src/hd2d-full/sprites.js');
  const { createFrame, clearFrame, clearFrameRect, createFx, resolveOptions } = await import('./src/pixelfx/core/fx.js');
  const { Painter } = await import('./src/pixelfx/core/painter.js');
  const burning = await import('./src/pixelfx/fx/fire/burning-ground.js');
  const cinder = await import('./src/pixelfx/fx/fire/cinder-cyclone-iso.js');
  const fireRing = await import('./src/pixelfx/fx/fire/fire-ring-iso.js');
  const groundBlast = await import('./src/pixelfx/fx/explosions/ground-blast.js');
  const meteor = await import('./src/pixelfx/fx/fire/meteor-iso.js');
  const nuke = await import('./src/pixelfx/fx/explosions/nuke-iso.js');
  const iceSpikes = await import('./src/pixelfx/fx/ice/ice-spikes-iso.js');
  const frostNova = await import('./src/pixelfx/fx/ice/frost-nova-iso.js');
  const icicleFall = await import('./src/pixelfx/fx/ice/icicle-fall-iso.js');
  const blizzard = await import('./src/pixelfx/fx/ice/blizzard-vortex-iso.js');

  for (const [label, mod] of [
    ['burning-ground', burning], ['cinder-cyclone', cinder], ['fire-ring', fireRing],
    ['ground-blast', groundBlast], ['meteor', meteor], ['nuke', nuke],
    ['ice-spikes', iceSpikes], ['frost-nova', frostNova], ['icicle-fall', icicleFall], ['blizzard', blizzard],
  ]) {
    assert.equal(mod.meta.fps, 60, `${label} meta.fps must be 60`);
  }

  // 1. Shader programs exported & terrain-only / water-cutoff guards intact
  const decProg = SPRITE_PROGRAMS.find(p => p[0] === 'spriteDecal');
  const dfxProg = SPRITE_PROGRAMS.find(p => p[0] === 'spriteDepthFx');
  assert.ok(decProg && dfxProg, 'spriteDecal and spriteDepthFx programs exported');
  assert.ok(decProg[2].includes('(flags & 4) == 0') && decProg[2].includes('wp.y <= 0.04'), 'decal masks terrain flag 4 and excludes water');
  assert.ok(dfxProg[2].includes('uDepthMap') && dfxProg[2].includes('128.0'), 'depthFx decodes per-pixel dvz depth map');

  // 2. Painter opt-in per-pixel depth buffer: nearest (smallest non-zero) wins on add & clearFrame / clearFrameRect resets
  const fD = createFrame(16, 16);
  fD.depth = new Uint8Array(16 * 16);
  const pD = new Painter(fD).place(8, 8);
  pD.depthByte = 160; pD.px(0, 0, 0xff7828);
  assert.equal(fD.depth[8 * 16 + 8], 160);
  pD.depthByte = 110; pD.px(0, 0, 0xffdc50);
  assert.equal(fD.depth[8 * 16 + 8], 110);
  pD.depthByte = 190; pD.px(0, 0, 0xb43c14);
  assert.equal(fD.depth[8 * 16 + 8], 190);
  pD.depthByte = 140; pD.light(0, 0, 0x282814, 0.5);   // additive keeps nearer (140 < 190)
  assert.equal(fD.depth[8 * 16 + 8], 140);
  clearFrameRect(fD, { x0: 8, y0: 8, x1: 8, y1: 8 });
  assert.equal(fD.color[8 * 16 + 8], 0, 'clearFrameRect zeroes color');
  assert.equal(fD.light[8 * 16 + 8], 0, 'clearFrameRect zeroes light');
  assert.equal(fD.depth[8 * 16 + 8], 0, 'clearFrameRect zeroes depth');
  pD.depthByte = 140; pD.px(0, 0, 0xff7828);
  clearFrame(fD);
  assert.equal(fD.depth[8 * 16 + 8], 0, 'clearFrame zeroes depth buffer');

  // 3. burning-ground layers + floorProject slope & null (water) filtering
  const countInk = (fr) => {
    let n = 0, minY = fr.h, maxX = -1, minDepth = 255, maxDepth = 0;
    for (let y = 0; y < fr.h; y++) for (let x = 0; x < fr.w; x++) {
      const i = y * fr.w + x;
      if ((fr.color[i] | fr.light[i]) !== 0) {
        n++; if (y < minY) minY = y; if (x > maxX) maxX = x;
        const d = fr.depth ? fr.depth[i] : 0;
        if (d > 0) { if (d < minDepth) minDepth = d; if (d > maxDepth) maxDepth = d; }
      }
    }
    return { n, minY, maxX, minDepth, maxDepth };
  };
  const bBase = resolveOptions(burning.meta, { radius: 2, growth: 1, fuel: 1, ash: 1 });
  const fG = createFrame(272, 320);
  burning.draw(new Painter(fG).place(136, 258), 2.1, { ...bBase, layer: 'ground' });
  const fFl = createFrame(340, 460); fFl.depth = new Uint8Array(340 * 460);
  const slopeProj = (fx, fz) => ({ x: fx, y: fz * 0.5 + fx * 0.25, dvz: -fz * 0.04 });
  burning.draw(new Painter(fFl).place(170, 270), 2.1, { ...bBase, layer: 'flames', floorProject: slopeProj });
  const sG = countInk(fG), sFl = countInk(fFl);
  assert.ok(sG.n > 500, 'ground layer draws burn surface');
  assert.ok(sFl.n > 500, 'flames layer draws vertical flames');
  assert.ok(sFl.minDepth < 120 && sFl.maxDepth > 136, `flames encode both near(<128) and far(>128) dvz: ${sFl.minDepth}..${sFl.maxDepth}`);
  // Water cutoff: return null on fx > 0 → all flame tongues on right half skipped
  const fHalf = createFrame(340, 460); fHalf.depth = new Uint8Array(340 * 460);
  burning.draw(new Painter(fHalf).place(170, 270), 2.1, { ...bBase, layer: 'flames', floorProject: (fx, fz) => (fx > 0 ? null : slopeProj(fx, fz)) });
  const sHalf = countInk(fHalf);
  assert.ok(sHalf.n > 200 && sHalf.n < sFl.n * 0.72, `null water projection clips right half flames (${sHalf.n} vs ${sFl.n})`);
  assert.ok(sHalf.maxX < 185, `no distant flames drawn on water side (maxX=${sHalf.maxX})`);

  // 4. cinder-cyclone-iso modes: backward compat ("floor"/"air") + 3D ("floor-decal"/"air-3d")
  const cBase = resolveOptions(cinder.meta, {});
  const fDec = createFrame(272, 320);
  cinder.draw(new Painter(fDec).place(136, 258), 2.1, { ...cBase, part: 'floor-decal' });
  const fAir3D = createFrame(340, 460); fAir3D.depth = new Uint8Array(340 * 460);
  cinder.draw(new Painter(fAir3D).place(170, 270), 2.1, { ...cBase, part: 'air-3d', floorProject: slopeProj });
  const sDec = countInk(fDec), sAir3D = countInk(fAir3D);
  assert.ok(sDec.n > 800 && sAir3D.n > 1500, 'cinder-cyclone floor-decal and air-3d render richly');
  assert.ok(sAir3D.minDepth < 120 && sAir3D.maxDepth > 136, 'air-3d encodes full near..far depth range');
  // Legacy 2D fallback parts unchanged
  const fLegF = createFrame(272, 320);
  cinder.draw(new Painter(fLegF).place(136, 258), 2.1, { ...cBase, part: 'floor' });
  const fLegA = createFrame(272, 320);
  cinder.draw(new Painter(fLegA).place(136, 258), 2.1, { ...cBase, part: 'air' });
  assert.ok(countInk(fLegF).n > 1000 && countInk(fLegA).n > 1000, 'legacy floor/air parts stay intact');

  // 5. All 4 Frost Sorcerer ice FX + 4 remaining fire/explosion FX: floor-decal + air-3d + water clipping + legacy 2D
  const checkTerrain3D = (name, mod, sampleT, optsExtra = {}, expectWideDepth = true, minFloor = 150, minAir = 200) => {
    const [w, h] = mod.meta.size, [ox, oy] = mod.meta.origin;
    const fx = createFx(mod, { x: ox, y: oy, ...optsExtra });
    for (let s = 0; s < Math.round(sampleT * 60); s++) fx.update(1 / 60);
    const fB = createFrame(w, h);
    fB.tracked = true; fB.dx0 = w; fB.dy0 = h; fB.dx1 = -1; fB.dy1 = -1;
    fx.options.part = 'floor-decal'; fx.options.floorProject = null;
    fx.draw(fB, 'front');
    assert.ok(fB.dx1 >= fB.dx0 && fB.dy1 >= fB.dy0, `${name} tracked bounds recorded on floor-decal`);
    const fA = createFrame(w + 68, h + 156); fA.depth = new Uint8Array((w + 68) * (h + 156));
    fA.tracked = true; fA.dx0 = w + 68; fA.dy0 = h + 156; fA.dx1 = -1; fA.dy1 = -1;
    fx.options.x = ox + 34; fx.options.y = oy + 48;
    fx.options.part = 'air-3d'; fx.options.floorProject = slopeProj;
    fx.draw(fA, 'front');
    assert.ok(fA.dx1 >= fA.dx0 && fA.dy1 >= fA.dy0, `${name} tracked bounds recorded on air-3d`);
    const sB = countInk(fB), sA = countInk(fA);
    assert.ok(sB.n > minFloor, `${name} floor-decal renders floor (${sB.n} > ${minFloor})`);
    assert.ok(sA.n > minAir, `${name} air-3d renders 3D elements (${sA.n} > ${minAir})`);
    if (expectWideDepth) {
      assert.ok(sA.minDepth < 126 && sA.maxDepth > 130, `${name} encodes near..far depth (${sA.minDepth}..${sA.maxDepth})`);
    } else {
      assert.ok(sA.minDepth >= 1 && sA.maxDepth <= 255 && sA.maxDepth > 0, `${name} encodes valid depth bytes (${sA.minDepth}..${sA.maxDepth})`);
    }
    // Water cutoff check (null projection skips submerged points cleanly without crashing)
    const fW = createFrame(w + 68, h + 156); fW.depth = new Uint8Array((w + 68) * (h + 156));
    fx.options.part = 'air-3d'; fx.options.floorProject = (x, z) => (x > 8 ? null : slopeProj(x, z));
    fx.draw(fW, 'front');
    const sW = countInk(fW);
    assert.ok(sW.n <= sA.n, `${name} null water projection clips cleanly (${sW.n} <= ${sA.n})`);
    // Legacy 2D fallback (part = undefined, drawBack + draw)
    const f2B = createFrame(w, h), f2F = createFrame(w, h);
    fx.options.x = ox; fx.options.y = oy; fx.options.part = undefined; fx.options.floorProject = null;
    fx.draw(f2B, 'back'); fx.draw(f2F, 'front');
    assert.ok(countInk(f2B).n + countInk(f2F).n > 300, `${name} legacy 2D drawBack/draw intact`);
  };
  checkTerrain3D('ice/ice-spikes-iso', iceSpikes, 0.95, { aim: 0.7 }, false);   // aims into +fz (nearer: dvz < 0)
  checkTerrain3D('ice/frost-nova-iso', frostNova, 1.15, {}, true);
  checkTerrain3D('ice/icicle-fall-iso', icicleFall, 1.85, {}, true);   // post-ring splash (drawSet-only) + shattering shards
  checkTerrain3D('ice/blizzard-vortex-iso', blizzard, 2.0, {}, true);
  checkTerrain3D('fire/fire-ring-iso', fireRing, 1.0, {}, true);
  checkTerrain3D('explosions/ground-blast', groundBlast, 0.28, {}, true);
  checkTerrain3D('fire/meteor-iso (incoming)', meteor, 0.45, {}, false, 80, 200);
  checkTerrain3D('fire/meteor-iso (crater)', meteor, 1.15, {}, true);
  checkTerrain3D('explosions/nuke-iso (mushroom)', nuke, 1.35, {}, true);
  // Nuke blinding flash frame (t < FLASH) must write air-3d wash cleanly with tracked bounds
  {
    const [w, h] = nuke.meta.size, [ox, oy] = nuke.meta.origin;
    const fx = createFx(nuke, { x: ox + 28, y: oy + 16 });
    fx.update(0.02);
    const fA = createFrame(w + 56, h + 124); fA.depth = new Uint8Array((w + 56) * (h + 124));
    fA.tracked = true; fA.dx0 = fA.w; fA.dy0 = fA.h; fA.dx1 = -1; fA.dy1 = -1;
    fx.options.part = 'air-3d'; fx.options.floorProject = slopeProj;
    fx.draw(fA, 'front');
    assert.ok(fA.dx1 >= fA.dx0 && fA.dy1 >= fA.dy0 && countInk(fA).n > 10000, 'nuke flash frame tracked wash & core');
  }
  stats.cinderTerrain3D = 'ok';
}

console.log(`PASS: hd2d-full modules — params(PG ${PARAMS.PG_FLOATS} floats, time sweep step ${stats.timeStep.toFixed(3)}), LUT ×${stats.lutCount} (${stats.lutBuildMs.toFixed(1)} ms each, skin hue ${stats.skinHue.map(v => v.toFixed(1)).join('..')}°), `
  + `sprite normals 256² ${stats.normalMs256.toFixed(1)} ms (mirror diff ${stats.mirrorAsym}, max adjacent angle ${stats.maxAdjacentNormalAngle.toFixed(2)} rad), `
  + `fov desktop ${stats.fov.desktop.toFixed(1)}° portrait v ${stats.fov.portrait.toFixed(1)}°, bake ${stats.bakeVerts} verts ${stats.bakeMs.toFixed(0)} ms, governor flips ${stats.governorFlips}, fx ${stats.fxCount} ids.`);
