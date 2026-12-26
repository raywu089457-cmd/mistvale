// hd2d-full/index.js — HD-2D 全套渲染管線(規格:docs/HD2D-FULL.md)。
// createHD2DFullRenderer 回傳的 API 與 hd2d-webgl2.js 的 createHD2DRenderer 同名同義;拿不到浮點渲染目標就回 null(由 pixel-world 退回舊管線)。
// 幀流程:陰影(靜態 CSM＋動態代理)→ G-Buffer(地形→網格→sprite)→ SSAO → 延遲光照(含 SSCS)→ 水/天空/霧
//        → 景深前特效＋天氣 → 景深 → 景深後特效 → 輝光 → 調色 → FXAA → 超解析 → 介面層
import {
  buildWorldData, DEFAULT_PITCH, DOF_MAX, VILLAGE_H, MAP_RES, TEXEL_WORLD, MAP_MIN_X, MAP_MIN_Z,
  WORLD_TO_LOGICAL, VC_X, VC_Z,
} from '../hd2d-webgl2.js';
import { buildFlowMap } from './flow-map.js';
import { makePixelTextures, PX_LAYERS, PX_N } from './pixel-tex.js';
import { FEATURE_BITS } from './glsl-materials.js';
import { createCamera } from './camera.js';
import { compileBatch, bindTex, mkTex2D, mkTarget, freeTarget, createFrameBlock, createPgBlock, createGpuTimer, MAX_LIGHTS } from './glutil.js';
import { lookAt } from './atmosphere.js';
import { createParams, SLOT_NAMES } from './params.js';
import { lutFor } from './lut.js';
import { createGovernor } from './governor.js';
import { createSceneDirector } from './scene-director.js';
import { paintIndoorTone } from './indoor-tone.js';
import { createProbe, PROBE_PROGRAMS } from './probe.js';
import { createFlares, FLARE_PROGRAMS, flareIntensity, KIND as FLARE_KIND } from './flares.js';
import { createTerrain, TERRAIN_PROGRAMS, LOD_HALF } from './terrain-mesh.js';
import { createMeshes, MESH_PROGRAMS } from './meshes3d.js';
import { createShadows, SHADOW_PROGRAMS } from './shadows.js';
import { createSprites, SPRITE_PROGRAMS } from './sprites.js';
import { createWeather, WEATHER_PROGRAMS, WEATHER_N } from './weather.js';
import { LIGHT_PROGRAMS } from './glsl-lighting.js';
import { POST_PROGRAMS, DEBUG_VIEWS } from './glsl-post.js';

// 品質分級(規格第 4 節)。cap = 內部像素上限
export const TIERS = {
  high: { name: 'high', scale: 1.0, cap: 1920 * 1080, ao: 12, dof: 48, bloom: 5, pom: 14, lodPx: 7, fxaa: true, sscs: 1 },
  mid: { name: 'mid', scale: 0.75, cap: 1600 * 900, ao: 10, dof: 32, bloom: 5, pom: 8, lodPx: 9, fxaa: true, sscs: 1 },
  low: { name: 'low', scale: 0.6, cap: 1280 * 720, ao: 8, dof: 20, bloom: 4, pom: 0, lodPx: 12, fxaa: true, sscs: 1 },
};
// params.js 的光照單位 → ACES 輸入的總增益(跟 exposure 相乘)
const EXPOSURE = 1.9;
const REGION_OF = { meadow: 'plain', peak: 'mountain' };
const NIGHT_MUL_RGB = [0x3d / 255, 0x4f / 255, 0x8a / 255], NIGHT_MUL_MAX = 0.95;
const LAMP_MAX = 1.60;
const clamp01 = v => Math.max(0, Math.min(1, v));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function createHD2DFullRenderer(canvas, { onLost = () => {}, onRestored = () => {}, budgetMB = 256 } = {}) {
  let gl = null;
  try { gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' }); } catch { gl = null; }
  if (!gl) return null;
  const getFloatExt = () => gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
  const QS = globalThis.location?.search || '', qsVal = k => (new RegExp('[?&]' + k + '=([^&]+)').exec(QS) || [])[1] || '';
  if (!getFloatExt() || qsVal('hd2dnofloat') === '1') return null;

  let world = buildWorldData([]), pondSig = '';
  function terrainHeight(wx, wz) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return VILLAGE_H;
    const tx = (wx - MAP_MIN_X) / TEXEL_WORLD - 0.5, tz = (wz - MAP_MIN_Z) / TEXEL_WORLD - 0.5;
    if (tx < 0 || tx >= MAP_RES - 1 || tz < 0 || tz >= MAP_RES - 1) return 0;
    const i = tx | 0, j = tz | 0, fx = tx - i, fz = tz - j, H = world.heights, o = j * MAP_RES + i;
    const h = (H[o] + (H[o + 1] - H[o]) * fx) * (1 - fz) + (H[o + MAP_RES] + (H[o + MAP_RES + 1] - H[o + MAP_RES]) * fx) * fz;
    return Math.max(0, h);
  }

  const cam = createCamera(terrainHeight);
  const FB = createFrameBlock(gl), PGB = createPgBlock(gl), PG = createParams({ lampBrightness: 0.35 });
  let timer = null;
  const flares = createFlares(gl), probe = createProbe(gl);
  const terrain = createTerrain(gl), meshes = createMeshes(gl, cam, terrainHeight), shadows = createShadows(gl), weather = createWeather(gl);
  const sprites = createSprites(gl, cam, terrainHeight, { budgetMB, onProxy: (k, x, y, z, r, h) => shadows.addProxy(k, x, y, z, r, h) });

  const coarse = !!globalThis.matchMedia?.('(pointer: coarse)')?.matches;
  let rendererName = '';
  let wantTier = 'auto', tier = TIERS.high, highQ = true;
  // ?cw=0 = 開場效果強度 0(舊管線的「關」),玩家在設定頁拉過就蓋過網址
  let strength = /[?&]cw=0\b/.test(QS) ? 0 : 1, dof = 1, night = 0, nightT = 0, nightBright = 0.35, ditherOn = false, flareOn = true;
  let lost = false, W = 800, H = 500, elapsed = 0, frame = 0, lastT = 0;
  let iw = 0, ih = 0, T = null, P = {}, variants = new Map(), emptyVao = null;
  let groundTex = null, villageTex = null, hasGround = false, hasVillage = false, groundBox = [0, 0, 1, 1], villageBox = [0, 0, 1, 1];
  let cloudTex = null, flowTex = null, pxTex = null, black = null;
  // 開/關對照截圖:?hd2doff=pom,tex … 或 setFeaturesOff(['pom'])
  // 後處理逐項開/關對照(找靜止畫面網點來源用):?hd2dpost=fxaa,rcas,tpdf 或 setPostOff(['fxaa'])
  let postOff = new Set(qsVal('hd2dpost').split(',').filter(Boolean));
  let offBits = qsVal('hd2doff').split(',').reduce((a, k) => a | (FEATURE_BITS[k] || 0), 0);
  let debugView = Math.max(0, DEBUG_VIEWS.indexOf(qsVal('hd2dview')));
  // 畫面色調疊層(原 DOM 的 #screen-grade / #rain-tint)改在調色 pass 內算:瀏覽器的 CSS 漸層 dither 會在靜止畫面留下固定在螢幕格的網點
  const scrMql = globalThis.matchMedia ? { mob: matchMedia('(max-width:760px)'), hc: matchMedia('(prefers-contrast:more)') } : null;
  let rainTarget = 0, rainTint = 0;
  const setScrClass = on => { try { document.documentElement.classList.toggle('hd2d-grade', !!on); } catch { /* 無 DOM */ } };
  const passDraws = {}, opt = { exposure: 1, sat: 1, vignette: 1, ao: 1, mist: 1, bloom: 1, bump: 1 };
  const pinned = /[?&]cw=[01]\b/.test(QS);
  let pts = [], avgMs = 0, wet = 0;
  const nightMul = [1, 1, 1];
  // 3D LUT(T21):目前地區四張(白/昏/夜/深,在 GPU 混相鄰兩張);換地區時一幀做一張,四張到齊才換,並跟舊地區淡入淡出
  let lutCur = { biome: 'village', tex: [null, null, null, null] }, lutPrev = null, lutNext = null, lutFade = 1;
  // T22:緩動過的 PG 狀態(地區切換是跳的,這裡補一層短時間常數)
  let st = null, hasPhase = false;
  // 對焦掛點(T13):setFocus({dist, range, tilt, k}) 覆寫對焦;null = 對焦在鏡頭目標
  let focusOverride = null, lastCamScale = 0;
  // T13/T41:選取/首領/大招的對焦演出與 FOV 微調(scene-director.js)。減少動態偏好時關閉
  const director = createSceneDirector({ reduced: !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches });

  // T40:動態解析度。有 GPU 計時就看 GPU 毫秒(跟垂直同步無關,升降都可靠);沒有就看幀距,拿遊戲自己的幀率上限當目標
  let frameTarget = 33.3;
  const gov = createGovernor({ tiers: [1, 0.85, 0.72, 0.6], targetMs: 14 });
  function governorStep(dt) {
    if (TIERS[qsVal('hd2dtier')]) return;      // 指定了品質就不自動調
    const gap = dt * 1000;
    gov.sample(timer.ok ? timer.total() : gap <= frameTarget * 1.25 ? 9 : gap / frameTarget * 14);
  }

  // ── 初始化 ────────────────────────────────────────────────────────────
  function tex3D(size, data) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, t);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, size, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return t;
  }
  const LUT_N = 32, mkLut = (biome, i) => tex3D(LUT_N, lutFor(biome, SLOT_NAMES[i], LUT_N));
  const freeLut = L => { if (L) for (const t of L.tex) if (t) gl.deleteTexture(t); };
  function stepLut(dt) {
    const want = PG.region();
    if (lutNext && lutNext.biome !== want) { freeLut(lutNext); lutNext = null; }
    if (!lutNext && lutCur.biome !== want && !lutPrev) lutNext = { biome: want, tex: [] };
    if (lutNext) {
      lutNext.tex.push(mkLut(want, lutNext.tex.length));
      if (lutNext.tex.length === 4) { lutPrev = lutCur; lutCur = lutNext; lutNext = null; lutFade = 0; }
    }
    if (lutPrev) { lutFade = Math.min(1, lutFade + dt / 1.4); if (lutFade >= 1) { freeLut(lutPrev); lutPrev = null; } }
  }
  const SNAP = { time: 1, windTime: 1, timeOfDay: 1, region: 1, lutSlotA: 1, lutSlotB: 1, lutBlend: 1 };
  function stepState(dt) {
    PG.step(dt);
    const s = PG.state(), k = st ? 1 - Math.exp(-dt / 0.22) : 1;
    if (!st) st = {};
    for (const n in s) {
      const v = s[n];
      if (Array.isArray(v)) { if (!st[n]) st[n] = v.slice(); else for (let i = 0; i < v.length; i++) st[n][i] += (v[i] - st[n][i]) * k; }
      else st[n] = st[n] === undefined || SNAP[n] || Math.abs(v - st[n]) < 1e-4 ? v : st[n] + (v - st[n]) * k;
    }
    for (const n of ['keyDir', 'sunDir', 'moonDir']) { const d = st[n], l = Math.hypot(d[0], d[1], d[2]) || 1; d[0] /= l; d[1] /= l; d[2] /= l; }
    night = st.nightAmount; wet = st.rain;
  }
  function uploadWorld() {
    terrain.upload(world);
    let mx = 0, n = 0, sx = 0, sz = 0;
    for (const c of terrain.chunks) if (!c.skip && c.mx > 0.2) { sx += c.x + 8; sz += c.z + 8; n++; mx = Math.max(mx, c.mx); }
    shadows.setIsland(n ? sx / n : VC_X, 2, n ? sz / n : VC_Z);
    if (flowTex) gl.deleteTexture(flowTex);
    flowTex = mkTex2D(gl, MAP_RES, MAP_RES, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, { data: shoreFlow(world.heights), linear: true });
    if (cloudTex) gl.deleteTexture(cloudTex);
    cloudTex = mkTex2D(gl, world.CLOUD_RES, world.CLOUD_RES, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, { data: world.cloudRGBA, linear: true, wrap: gl.REPEAT });
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.generateMipmap(gl.TEXTURE_2D);
  }
  // T36/T37:RG = 流向(flow-map.js),B = 到岸的距離(0..8 世界單位;岸很陡,只看水深泡沫會細到看不見)
  function shoreFlow(H) {
    const n = MAP_RES, fl = buildFlowMap(H, n, 0, { shore: 10, blur: 4 }), d = new Float32Array(n * n), out = new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; i++) d[i] = H[i] < 0 ? 1e6 : 0;
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) { const i = y * n + x; d[i] = Math.min(d[i], d[i - 1] + 1, d[i - n] + 1, d[i - n - 1] + 1.414, d[i - n + 1] + 1.414); }
    for (let y = n - 2; y > 0; y--) for (let x = n - 2; x > 0; x--) { const i = y * n + x; d[i] = Math.min(d[i], d[i + 1] + 1, d[i + n] + 1, d[i + n + 1] + 1.414, d[i + n - 1] + 1.414); }
    for (let i = 0; i < n * n; i++) { out[i * 4] = fl[i * 2]; out[i * 4 + 1] = fl[i * 2 + 1]; out[i * 4 + 2] = Math.min(255, d[i] * TEXEL_WORLD / 8 * 255); }
    return out;
  }
  function pxArray(det) {
    const t = gl.createTexture(), A = gl.TEXTURE_2D_ARRAY;
    gl.bindTexture(A, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(A, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(A, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(A, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(A, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage3D(A, 0, gl.RGBA8, det.width, det.height, det.layers, 0, gl.RGBA, gl.UNSIGNED_BYTE, det.data);
    gl.generateMipmap(A); aniso(A);
    return t;
  }
  function aniso(target) { const e = gl.getExtension('EXT_texture_filter_anisotropic'); if (e) gl.texParameterf(target, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT))); }
  function init() {
    if (!getFloatExt()) throw new Error('no float render target');
    gl.getExtension('OES_texture_float_linear');
    timer = createGpuTimer(gl); timer.enable(true); timer.setDetail(qsVal('hd2dtimer') === '1');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    rendererName = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    pickTier();
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    emptyVao = gl.createVertexArray();
    FB.init(); PGB.init();
    variants = new Map(); T = null; iw = ih = 0;
    P = compileBatch(gl, [...TERRAIN_PROGRAMS, ...MESH_PROGRAMS, ...SHADOW_PROGRAMS, ...SPRITE_PROGRAMS, ...WEATHER_PROGRAMS, ...FLARE_PROGRAMS, ...PROBE_PROGRAMS,
      ...LIGHT_PROGRAMS(tier.ao), ...POST_PROGRAMS(tier.dof)]);
    variants.set('ssao' + tier.ao, P.ssao); variants.set('dofGather' + tier.dof, P.dofGather);
    black = mkTex2D(gl, 1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, { data: new Uint8Array([0, 0, 0, 0]) });
    terrain.init(); meshes.init(); shadows.setTier(tier.name); shadows.init(); sprites.init(); weather.init(); flares.init(); probe.init();
    pxTex = pxArray(makePixelTextures());
    cloudTex = flowTex = null; uploadWorld();
    groundTex = villageTex = null; hasGround = hasVillage = false;
    lutPrev = lutNext = null; lutFade = 1; lutCur = { biome: PG.region(), tex: [0, 1, 2, 3].map(i => mkLut(PG.region(), i)) };
    ensureTargets(Math.max(8, W), Math.max(8, H));
    if (!gl.isContextLost() && T.bad) throw new Error('HD2D-full FBO incomplete: ' + T.bad);
  }
  function pickTier() {
    const q = qsVal('hd2dtier'), soft = /swiftshader|llvmpipe|software|basic render/i.test(rendererName);
    let name = TIERS[q] ? q : TIERS[wantTier] ? wantTier : (coarse || soft ? 'low' : 'high');
    if (!highQ) name = 'low';
    const changed = tier !== TIERS[name];
    tier = TIERS[name];
    return changed;
  }
  function variant(name, taps) {   // 取樣數不同的程式:用到才編譯
    const k = name + taps;
    if (!variants.has(k)) { const def = [...LIGHT_PROGRAMS(taps), ...POST_PROGRAMS(taps)].find(d => d[0] === name); variants.set(k, compileBatch(gl, [def])[name]); }
    return variants.get(k);
  }
  function mkGBuffer(w, h) {
    const g0 = mkTex2D(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE), g1 = mkTex2D(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT), g2 = mkTex2D(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
    const depth = mkTex2D(gl, w, h, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT), fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    [g0, g1, g2].forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { g0, g1, g2, depth, fbo, ok: st === gl.FRAMEBUFFER_COMPLETE, st };
  }
  function freeTargets() {
    if (!T) return;
    for (const k of ['g0', 'g1', 'g2', 'depth']) gl.deleteTexture(T.G[k]);
    gl.deleteFramebuffer(T.G.fbo);
    for (const k of ['ao', 'ao2', 'hdrA', 'hdrB', 'half', 'halfB', 'halfC', 'ldr', 'ldr2', 'up']) freeTarget(gl, T[k]);
    for (const b of T.bloom) freeTarget(gl, b);
    T = null;
  }
  function internalSize(w, h) {
    // 小畫布(手機直向)不必再縮:至少留 0.55 MPix,小 sprite 才不會糊
    const k = Math.max(0.45, Math.min(Math.max(tier.scale, Math.min(1, Math.sqrt(0.55e6 / (w * h)))), Math.sqrt(tier.cap / (w * h))) * gov.scale());
    return [Math.max(8, Math.round(w * k / 2) * 2), Math.max(8, Math.round(h * k / 2) * 2)];
  }
  function ensureTargets(w, h) {
    const [a, b] = internalSize(w, h);
    if (T && a === iw && b === ih && T.W === w && T.H === h) return;
    freeTargets();
    iw = a; ih = b;
    const hw = Math.max(4, iw >> 1), hh = Math.max(4, ih >> 1);
    T = { W: w, H: h, G: mkGBuffer(iw, ih), ao: mkTarget(gl, hw, hh, 'r8'), ao2: mkTarget(gl, hw, hh, 'r8'), hdrA: mkTarget(gl, iw, ih, 'rgba16f'), hdrB: mkTarget(gl, iw, ih, 'rgba16f'),
      half: mkTarget(gl, hw, hh, 'rgba16f'), halfB: mkTarget(gl, hw, hh, 'rgba16f'), halfC: mkTarget(gl, hw, hh, 'rgba16f'),
      ldr: mkTarget(gl, iw, ih, 'rgba8'), ldr2: mkTarget(gl, iw, ih, 'rgba8'), up: w > iw || h > ih ? mkTarget(gl, w, h, 'rgba8') : null, bloom: [] };
    let bw = hw, bh = hh;
    for (let i = 0; i < 5 && bw >= 4 && bh >= 4; i++) { T.bloom.push(mkTarget(gl, bw, bh, 'rgba16f')); bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.hdrA.fbo);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) T.bad = 'hdr';
    if (!T.G.ok) T.bad = 'gbuffer ' + T.G.st;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ── 地表畫布 ──────────────────────────────────────────────────────────
  function uploadGround(old, src, premult) {
    const cap = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) | 0, coarse ? 4096 : 8192);
    let s = src;
    if (s.width > cap || s.height > cap) {
      const k = Math.min(cap / s.width, cap / s.height), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(s.width * k)); c.height = Math.max(1, Math.round(s.height * k));
      const cx = c.getContext('2d'); cx.imageSmoothingEnabled = true; cx.drawImage(s, 0, 0, c.width, c.height); s = c;
    }
    if (old) gl.deleteTexture(old);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premult); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s);
    gl.generateMipmap(gl.TEXTURE_2D); aniso(gl.TEXTURE_2D);
    if (s !== src) s.width = s.height = 0;
    return t;
  }
  function syncGroundCanvases(groundCanvas, gBox, villageCanvas, vBox, ponds = []) {
    if (lost) return;
    const sig = JSON.stringify(ponds || []);
    if (sig !== pondSig) { pondSig = sig; world = buildWorldData(ponds); uploadWorld(); }
    groundBox = gBox; villageBox = vBox;
    if (groundCanvas?.width > 0 && groundCanvas.height > 0) { groundTex = uploadGround(groundTex, groundCanvas, false); hasGround = true; }
    if (villageCanvas?.width > 0 && villageCanvas.height > 0) { villageTex = uploadGround(villageTex, villageCanvas, true); hasVillage = true; }
  }

  // ── 夜間與燈光 ─────────────────────────────────────────────────────────
  function lampGain() { const n = clamp01(nightT), k = 0.62 + (LAMP_MAX - 0.62) * clamp01(nightBright); return 0.62 + (k - 0.62) * n; }
  // 陰影圖用的主光方向:太陽慢慢走時不必每幀重畫,差超過約 0.4 度才跟上
  const sdir = [0, 1, 0];
  function shadowDir() { const k = st.keyDir; if (k[0] * sdir[0] + k[1] * sdir[1] + k[2] * sdir[2] < 0.999975) { sdir[0] = k[0]; sdir[1] = k[1]; sdir[2] = k[2]; } return sdir; }
  function setNightBright(v) { nightBright = Number.isFinite(v) ? clamp01(v) : 0.35; PG.setLampBrightness(nightBright); return nightBright; }
  // 時間軸 p 與 pixel-ui 的 nightPhaseNow() 同軸。沒有人餵 p 的時候,由 setNightAmount 的夜色值反推
  function setTimeOfDay(p) { if (Number.isFinite(p)) { hasPhase = true; PG.setTimeOfDay(p); } }
  function setNightAmount(v) {
    const n = Number.isFinite(v) ? clamp01(v) : 0;
    nightT = n;
    if (!hasPhase) PG.setTimeOfDay(n > 0 ? 0.5 + Math.asin(n) / (2 * Math.PI) : 0);
    for (let i = 0; i < 3; i++) nightMul[i] = 1 + (NIGHT_MUL_RGB[i] - 1) * clamp01(n * NIGHT_MUL_MAX);
    return nightT;
  }
  function setPointLights(list) { pts = Array.isArray(list) ? list.slice(0, 12) : []; }
  const lampPick = [];
  function fillLights() {
    const D = FB.data, po = FB.off.uPtPos, co = FB.off.uPtCol, day = 0.22 + 0.78 * sstep(0.02, 0.45, night), g = lampGain() * day * 1.35;
    let n = 0;
    const put = (x, y, z, r, cr, cg, cb, k) => {
      if (n >= MAX_LIGHTS) return;
      const i = n++ * 4;
      D[po + i] = x; D[po + i + 1] = y; D[po + i + 2] = z; D[po + i + 3] = r;
      D[co + i] = Math.pow(Math.max(0, cr), 1.6) * k; D[co + i + 1] = Math.pow(Math.max(0, cg), 1.6) * k; D[co + i + 2] = Math.pow(Math.max(0, cb), 1.6) * k; D[co + i + 3] = 0;
    };
    for (const L of pts) put(L.x, terrainHeight(L.x, L.z) + (L.lift ?? 1.45), L.z, (L.r || 6) * 1.35, L.cr ?? 1, (L.cg ?? 0.78) * 0.94, (L.cb ?? 0.42) * (L.cb > 0.8 ? 1 : 0.82), g * 1.35);
    // 路燈:離鏡頭目標最近的幾盞
    const c = cam.targetXZ(), lamps = meshes.lamps;
    lampPick.length = 0;
    for (let i = 0; i < lamps.length; i++) { const l = lamps[i], d = (l.x - c.x) ** 2 + (l.z - c.z) ** 2; if (d < 70 * 70) { l._d = d; lampPick.push(l); } }
    if (lampPick.length > MAX_LIGHTS - n) lampPick.sort((a, b) => a._d - b._d);
    // Lanterns come up in small groups at twilight, independently of camera distance.
    const lk = lampGain() * 0.95;
    if (night > 0.04) for (let i = 0; i < lampPick.length && n < MAX_LIGHTS; i++) {
      const l = lampPick[i], rise = sstep(l.onset, l.onset + 0.24, night);
      if (rise < 0.01) continue;
      put(l.x, l.y, l.z, 7.4, 1.0, 0.62, 0.25, 2.0 * lk * rise * (0.97 + 0.03 * Math.sin(elapsed * 7 + l.x * 3)));
    }
    return n;
  }

  // ── 每幀 ──────────────────────────────────────────────────────────────
  function begin(w, h, t = 0, hq = true) {
    W = Math.max(1, w | 0); H = Math.max(1, h | 0);
    elapsed = t;
    if (hq !== highQ) { highQ = hq; }
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    frame++;
    sprites.begin(W, H); meshes.beginFrame(); shadows.beginFrame();
    if (!lost) {
      if (pickTier()) shadows.setTier(tier.name);
      ensureTargets(W, H);
      clearHdrTargets();
    }
  }
  // 2026-12-04(Android 夜間爆光):每個 HDR/中間目標每幀先清空。WebGL 的 render target 在寫滿之前內容是
  // 未定義的,而這條管線有幾個 pass 只以很低的 alpha 寫入(例如 sprite 層),靠「反正下一幀會被整個蓋
  // 過去」在桌機(ANGLE/D3D11 新配置的貼圖是 0)可以,但 ANGLE/GLES 上會留著前幾幀的內容,而光暈是
  // (ONE,ONE) 加法疊上去的 → 亮點每幀 +固定量,夜裡約 30 秒就爆成一片白。先清最便宜也最安全。
  function clearHdrTargets() {
    if (!T) return;
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    for (const t of [T.hdrA, T.hdrB, T.half, T.halfB, T.halfC, T.ldr, T.ldr2, ...T.bloom]) {
      if (!t) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function cullCam(x, y, z, r) {
    const dx = x - cam.pos[0], dy = y - cam.pos[1], dz = z - cam.pos[2], R = cam.right, U = cam.up, B = cam.back;
    const vz = -(dx * B[0] + dy * B[1] + dz * B[2]);
    if (vz < -r) return false;
    const vx = dx * R[0] + dz * R[2], vy = dx * U[0] + dy * U[1] + dz * U[2], f = cam.focalPx, d = Math.max(0, vz), m = r * 1.35;
    return vx > -cam.prinX / f * d - m && vx < (cam.cssW - cam.prinX) / f * d + m && vy < cam.prinY / f * d + m && vy > -(cam.cssH - cam.prinY) / f * d - m;
  }
  function lodCam(x, y, z, r) {
    const d = Math.max(2, Math.hypot(x - cam.pos[0], y - cam.pos[1], z - cam.pos[2]) - r), ppu = cam.focalPx / d * (ih / cam.cssH);
    // 有人走動的島面固定用 .5 格(拉近時 .25)，高度誤差才不會讓腳底浮空或陷下去；遠山、海岸外圍才降 LOD
    const play = Math.hypot(x + 15, z) < 62, top = play ? LOD_HALF : terrain.LODS.length - 1;
    let l = tier === TIERS.high && 0.5 * ppu > 16 ? LOD_HALF - 1 : LOD_HALF;
    while (l < top && l < terrain.LODS.length - 1 && terrain.LODS[l + 1] * ppu < tier.lodPx) l++;
    return l;
  }
  function tri(prog) { void prog; gl.drawArrays(gl.TRIANGLES, 0, 3); }
  function pass(prog, target, w, h) { gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, w, h); gl.useProgram(prog.p); gl.bindVertexArray(emptyVao); return prog.u; }
  // 跟 glsl-common.js 的 projectWorld 同一個投影,寫成矩陣(天氣粒子模組要的)
  const vpM = new Float32Array(16);
  function viewProj() {
    const f = cam.focalPx, sx = 2 * f / cam.cssW, sy = 2 * f / cam.cssH, ox = 2 * cam.prinX / cam.cssW - 1, oy = 1 - 2 * cam.prinY / cam.cssH, n = cam.near, F = cam.far, zz = (F + n) / (F - n), zw = -2 * F * n / (F - n);
    const R = cam.right, U = cam.up, B = cam.back, p = cam.pos;
    for (let i = 0; i < 4; i++) {
      const d = (a, s = 1) => s * (i < 3 ? a[i] : -(a[0] * p[0] + a[1] * p[1] + a[2] * p[2])), vz = d(B, -1);
      vpM[i * 4] = d(R) * sx + vz * ox; vpM[i * 4 + 1] = d(U) * sy + vz * oy; vpM[i * 4 + 2] = vz * zz + (i === 3 ? zw : 0); vpM[i * 4 + 3] = vz;
    }
    return vpM;
  }
  function drawShadowStatic(mat, cull, texel, whole) {
    const pt = P.terrainShadow;
    gl.useProgram(pt.p); gl.uniformMatrix4fv(pt.u.uLight, false, mat); bindTex(gl, pt, 'uHeight', terrain.heightTex);
    terrain.fill(() => LOD_HALF + (texel < 0.05 ? 0 : texel < 0.12 ? 1 : 2), cull);
    let d = terrain.drawLods();
    const pm = P.meshShadow;
    gl.useProgram(pm.p); gl.uniformMatrix4fv(pm.u.uLight, false, mat); gl.uniform1f(pm.u.uSway, 0);
    // T07:會擺的三角形不進靜態快取(最外一級整座島例外:那裡不在動態層範圍內,畫靜止的)
    d += meshes.draw(pm.u, cull, false, whole || offBits & FEATURE_BITS.sway ? '' : 'static');
    passDraws.shadow += d;
  }
  function drawShadowSway(mat, cull) {
    if (offBits & FEATURE_BITS.sway) return;
    const pm = P.meshShadow;
    gl.useProgram(pm.p); gl.uniformMatrix4fv(pm.u.uLight, false, mat); gl.uniform1f(pm.u.uSway, 1);
    passDraws.proxy += meshes.draw(pm.u, cull, false, 'sway');
  }

  function fillFrame(L) {
    const k = strength, c = cam;
    FB.set3('uCamPos', c.pos, c.focalPx); FB.set3('uCamR', c.right, c.prinX); FB.set3('uCamU', c.up, c.prinY); FB.set3('uCamB', c.back, c.near);
    FB.set('uView', c.cssW, c.cssH, iw, ih);
    FB.set('uTimeP', elapsed % 3600, weather.reduced ? 0 : weather.rain ? 1.45 : 1, wet, ditherOn ? 1 : 0);
    const tint = st.fogColor, sky = st.skyUp, rw = 1 - 0.45 * wet;
    FB.set('uZenith', ...mixV(L.zen, tint, wet * 0.55), sstep(0.45, 0.9, night) * (1 - wet));
    FB.set('uHorizon', ...mixV(L.hor, tint, 0.25 + wet * 0.4), L.glowK * rw);
    FB.set('uGlow', ...L.glow, (0.10 + 0.22 * st.cloudCover) * (1 - 0.6 * night));
    FB.set('uAmbSky', sky[0], sky[1], sky[2], Math.min(1, 0.9 * st.aoStrength * opt.ao));
    FB.set('uAmbGnd', st.skyDown[0], st.skyDown[1], st.skyDown[2], (0.05 + 0.10 * opt.bump) * st.normalIntensity);
    FB.set('uFill', st.fillColor[0] * st.fillIntensity, st.fillColor[1] * st.fillIntensity, st.fillColor[2] * st.fillIntensity, tier.sscs * (0.25 + 0.6 * k));
    FB.set('uFog', ...tint, st.fogDensity * 1.2 * opt.mist);
    FB.set('uFogP', c.dist + 35, 1 / 30, c.dist, c.far);
    FB.set('uNight', night, nightBright, 0, 0);
    FB.set('uFx', strength, offBits, tier.pom, 0);
    // 拉近時死區收窄(前後景有散景);平常視角只糊上下兩帶,村莊與角色清楚(T18)
    const half = cam.cssH / (2 * WORLD_TO_LOGICAL * cam.scale), near = 1 - sstep(8, 22, half);
    const defF = { range: 0.17 - 0.11 * near, tilt: 1.7, k: 12 + 10 * near };
    const f = focusOverride || director.focus(cam, defF);   // 演出中:以預設值為底只動對焦距離、移軸帶、光圈(T13),沒演出時 null
    FB.set('uFocus', f?.dist ?? c.dist, f?.range ?? defF.range, offBits & FEATURE_BITS.tilt ? 0 : f?.tilt ?? defF.tilt, (f?.k ?? defF.k) * dof * (0.25 + 0.75 * k));
    FB.set3('uSun', st.keyDir, 0);
    const n = fillLights(), kc = st.keyColor, ki = st.keyIntensity;
    FB.set('uSunCol', kc[0] * ki, kc[1] * ki, kc[2] * ki, n);
    FB.set('uCsmInfo', shadows.n, shadows.dynSize, 1, shadows.dynTexel);
    FB.arr('uCsm', shadows.mats); FB.arr('uDyn', shadows.dynMat); FB.arr('uCsmP', shadows.params);
  }
  const mixV = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const timed = name => timer.begin(name);

  function present() {
    if (lost || gl.isContextLost() || !T) return;
    const t0 = performance.now(), now = t0, dt = Math.min(0.25, lastT ? (now - lastT) / 1000 : 0.016);
    lastT = now;
    stepState(dt); stepLut(dt); governorStep(dt);
    rainTint += (rainTarget - rainTint) * (1 - Math.exp(-dt / 0.4));
    for (const k of ['shadow', 'proxy', 'gbuffer', 'sprites', 'light', 'fx', 'post', 'ui']) passDraws[k] = 0;
    timer.poll();
    const L = lookAt(night), tgt = cam.targetXZ();

    // 1. 陰影
    timed('shadow');
    const halfW = cam.cssW / (2 * WORLD_TO_LOGICAL * cam.scale), halfH = cam.cssH / (2 * WORLD_TO_LOGICAL * cam.scale * Math.max(0.3, Math.sin(cam.pitch())));
    shadows.update(shadowDir(), tgt.x, cam.targetY, tgt.z, Math.min(75, Math.hypot(halfW, halfH)), terrain.version + ':' + meshes.version);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.clearDepth(1); gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
    passDraws.shadowCascades = shadows.renderStatic(drawShadowStatic);
    fillFrame(L);
    FB.upload(); PGB.upload(st);
    passDraws.proxy += shadows.renderDynamic(P.proxy, drawShadowSway);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // 2. G-Buffer
    timed('gbuffer');
    const G = T.G;
    gl.bindFramebuffer(gl.FRAMEBUFFER, G.fbo); gl.viewport(0, 0, iw, ih);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.depthFunc(gl.LESS);
    const pm = P.mesh;
    gl.useProgram(pm.p); gl.uniform1f(pm.u.uGhost, 0);
    bindTex(gl, pm, 'uPx', pxTex); bindTex(gl, pm, 'uCodes', terrain.codeTex);
    // Inspect the complete terrain surface, including the ground normally hidden by props.
    const terrainOnly = DEBUG_VIEWS[debugView] === 'terrain';
    if (!terrainOnly) passDraws.gbuffer += meshes.draw(pm.u, cullCam, true);
    const pt = P.terrain;
    gl.useProgram(pt.p);
    bindTex(gl, pt, 'uHeight', terrain.heightTex); bindTex(gl, pt, 'uAttr', terrain.attrTex); bindTex(gl, pt, 'uCodes', terrain.codeTex); bindTex(gl, pt, 'uPx', pxTex);
    bindTex(gl, pt, 'uVillage', hasVillage ? villageTex : black);
    gl.uniform4fv(pt.u.uVillageBox, villageBox); gl.uniform2f(pt.u.uHas, hasGround ? 1 : 0, hasVillage ? 1 : 0);
    terrain.fill(lodCam, cullCam, tier === TIERS.low ? 1 : 0);   // 低級最細到 .25(誤差 < .1)
    passDraws.gbuffer += terrain.drawLods();
    // sprite:直立平面。俯角很大時平面微微後仰,看起來不會被壓扁進地面
    timed('sprites');
    gl.depthFunc(gl.LEQUAL);
    const al = Math.max(0, cam.pitch() - 0.84), pn = [cam.toCam[0] * Math.cos(al), Math.sin(al), cam.toCam[1] * Math.cos(al)];
    if (!terrainOnly) sprites.drawList('lit', P.spriteLit, sprites.LIT_UNITS, true, u => { gl.uniform2f(u.uInv, 1 / iw, 1 / ih); gl.uniform3fv(u.uPlaneN, pn); gl.uniform1f(u.uNorm, 0.35 + 0.65 * strength); });
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);

    // 3. SSAO
    timed('ssao');
    if (strength * opt.ao > 0.01) {
      const pa = variant('ssao', tier.ao);
      let u = pass(pa, T.ao.fbo, T.ao.w, T.ao.h);
      bindTex(gl, pa, 'uDepth', G.depth); bindTex(gl, pa, 'uG1', G.g1); bindTex(gl, pa, 'uG2', G.g2); tri();
      u = pass(P.ssaoBlur, T.ao2.fbo, T.ao2.w, T.ao2.h);
      bindTex(gl, P.ssaoBlur, 'uTex', T.ao.tex); bindTex(gl, P.ssaoBlur, 'uDepth', G.depth); gl.uniform2f(u.uPx, 1 / T.ao.w, 1 / T.ao.h); tri();
    } else { gl.bindFramebuffer(gl.FRAMEBUFFER, T.ao2.fbo); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT); }

    // 4. 光照 → 5. 天空/水/霧
    timed('light');
    lightPass(0, T.hdrA.fbo);
    timed('atmo');
    let u = pass(P.atmo, T.hdrB.fbo, iw, ih);
    bindTex(gl, P.atmo, 'uScene', T.hdrA.tex); bindTex(gl, P.atmo, 'uDepth', G.depth); bindTex(gl, P.atmo, 'uCloud', cloudTex); bindTex(gl, P.atmo, 'uFlow', flowTex); tri();
    passDraws.light = 4;

    // 6. 景深前特效＋天氣
    timed('fx');
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.hdrB.fbo); gl.viewport(0, 0, iw, ih);
    sprites.drawDecals(P.spriteDecal, emptyVao, 1 / iw, 1 / ih, 1.10, () => {
      bindTex(gl, P.spriteDecal, 'uDepth', G.depth); bindTex(gl, P.spriteDecal, 'uG2', G.g2);
    });
    const fwd = (name, invW, invH, ui) => sprites.drawList(name, P.spriteFwd, sprites.FWD_UNITS, false, v => {
      gl.uniform2f(v.uInv, invW, invH); gl.uniform3fv(v.uPlaneN, pn); gl.uniform1i(v.uUi, ui); gl.uniform2f(v.uGainP, 1.10, 1.7);
      bindTex(gl, P.spriteFwd, 'uDepth', G.depth); bindTex(gl, P.spriteFwd, 'uG2', G.g2);
    });
    fwd('fx', 1 / iw, 1 / ih, 0);
    sprites.drawDepthFx(P.spriteDepthFx, emptyVao, 1 / iw, 1 / ih, 1.10, () => {
      bindTex(gl, P.spriteDepthFx, 'uDepth', G.depth); bindTex(gl, P.spriteDepthFx, 'uG2', G.g2);
    });
    if (highQ && !(offBits & FEATURE_BITS.weather)) {
      const a = st.skyUp, kc = st.keyColor, ki = st.keyIntensity;
      passDraws.fx += weather.draw(P.weather, { dt, night, time: elapsed % 3600, center: [tgt.x, terrainHeight(tgt.x, tgt.z), tgt.z], camPos: cam.pos, camRight: cam.right, camUp: cam.up, viewProj: viewProj(),
        ambient: [0, 1, 2].map(i => a[i] * 0.42 + kc[i] * ki * 0.10), wind: [st.windDir[0] * st.wind * 1.2, st.windDir[1] * st.wind * 1.2], nearFar: [cam.near, cam.far], invSize: [1 / iw, 1 / ih], seaMap: [MAP_MIN_X, MAP_MIN_Z, 1 / (MAP_RES * TEXEL_WORLD)],
        foot: cam.dist / cam.focalPx * (cam.cssH / ih), radius: Math.min(60, Math.hypot(halfW, halfH)), quality: tier === TIERS.high ? 2 : tier === TIERS.mid ? 1 : 0 }, () => { bindTex(gl, P.weather, 'uDepth', G.depth); bindTex(gl, P.weather, 'uFlow', flowTex); });
    }
    gl.disable(gl.BLEND);

    // 7. 景深
    timed('dof');
    let hdr = T.hdrB;
    const dofK = FB.data[FB.off.uFocus + 3], k1080 = ih / 1080, dofMax = Math.min(11, 4 + dofK * 0.4);
    if (dofK > 0.3) {
      const pre = P.dofPre;
      u = pass(pre, T.half.fbo, T.half.w, T.half.h);
      bindTex(gl, pre, 'uTex', hdr.tex); bindTex(gl, pre, 'uDepth', G.depth); gl.uniform2f(u.uPx, 1 / iw, 1 / ih); gl.uniform2f(u.uDofP, k1080, dofMax); tri();
      const ga = variant('dofGather', tier.dof);
      u = pass(ga, T.halfB.fbo, T.half.w, T.half.h);
      bindTex(gl, ga, 'uTex', T.half.tex); gl.uniform2f(u.uPx, 1 / iw, 1 / ih); gl.uniform1f(u.uMax, Math.max(1.5, dofMax * k1080)); tri();
      u = pass(P.dofBlur, T.halfC.fbo, T.half.w, T.half.h);
      bindTex(gl, P.dofBlur, 'uTex', T.halfB.tex); gl.uniform2f(u.uPx, 1 / T.half.w, 1 / T.half.h); tri();
      u = pass(P.dofComp, T.hdrA.fbo, iw, ih);
      bindTex(gl, P.dofComp, 'uTex', hdr.tex); bindTex(gl, P.dofComp, 'uBlur', T.halfC.tex); bindTex(gl, P.dofComp, 'uDepth', G.depth); gl.uniform2f(u.uDofP, k1080, dofMax); tri();
      hdr = T.hdrA; passDraws.post += 4;
    }
    // 8. 景深後特效
    if (sprites.lists.late.n) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindFramebuffer(gl.FRAMEBUFFER, hdr.fbo); gl.viewport(0, 0, iw, ih);
      fwd('late', 1 / iw, 1 / ih, 0);
      gl.disable(gl.BLEND);
    }
    // 8b. 光暈(T15,NotDOF):燈籠、爐火、水晶、街燈、太陽;自己查遮擋、緩動淡入淡出
    timed('flares');
    passDraws.fx += drawFlares(hdr, dt);
    // 9. 輝光
    timed('bloom');
    const bloomK = 0.052 * (1 + 4.6 * night) * st.bloomStrength * opt.bloom, levels = Math.min(tier.bloom, T.bloom.length);
    if (bloomK > 0.001) {
      u = pass(P.bloomPre, T.bloom[0].fbo, T.bloom[0].w, T.bloom[0].h);
      bindTex(gl, P.bloomPre, 'uTex', hdr.tex); gl.uniform2f(u.uPx, 1 / iw, 1 / ih); gl.uniform2f(u.uThr, st.bloomThreshold, 0.35); tri();
      for (let i = 1; i < levels; i++) { u = pass(P.bloomDown, T.bloom[i].fbo, T.bloom[i].w, T.bloom[i].h); bindTex(gl, P.bloomDown, 'uTex', T.bloom[i - 1].tex); gl.uniform2f(u.uPx, 1 / T.bloom[i - 1].w, 1 / T.bloom[i - 1].h); tri(); }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = levels - 1; i > 0; i--) { u = pass(P.bloomUp, T.bloom[i - 1].fbo, T.bloom[i - 1].w, T.bloom[i - 1].h); bindTex(gl, P.bloomUp, 'uTex', T.bloom[i].tex); gl.uniform2f(u.uPx, 1 / T.bloom[i].w, 1 / T.bloom[i].h); gl.uniform1f(u.uK, 0.85 + 0.95 * night); tri(); }
      gl.disable(gl.BLEND);
      passDraws.post += levels * 2;
    }
    // 10. 調色 → FXAA → 超解析 → 輸出
    timed('grade');
    u = pass(P.grade, T.ldr.fbo, iw, ih);
    bindTex(gl, P.grade, 'uTex', hdr.tex); bindTex(gl, P.grade, 'uBloom', bloomK > 0.001 ? T.bloom[0].tex : black); bindTex(gl, P.grade, 'uG2', G.g2);
    const ls = PG.lutSlots(), ia = SLOT_NAMES.indexOf(ls.a), ib = SLOT_NAMES.indexOf(ls.b), prev = lutPrev || lutCur;
    bindTex(gl, P.grade, 'uLutA', lutCur.tex[ia]); bindTex(gl, P.grade, 'uLutB', lutCur.tex[ib]);
    bindTex(gl, P.grade, 'uLutC', prev.tex[ia]); bindTex(gl, P.grade, 'uLutD', prev.tex[ib]);
    gl.uniform4f(u.uLutP, st.gradeMix, ls.t, LUT_N, lutPrev ? 1 - sstep(0, 1, lutFade) : 0);
    gl.uniform4f(u.uPost, st.exposure * EXPOSURE * opt.exposure, bloomK, st.vignette * opt.vignette, 1.13 * opt.sat);
    gl.uniform4f(u.uScr, scrMql?.mob.matches ? 1 : 0, postOff.has('scr') ? 0 : rainTint, scrMql?.hc.matches || postOff.has('scr') ? 0 : 1, 0); tri();
    timed('aa');
    let out = T.ldr;
    if (tier.fxaa && !postOff.has('fxaa')) { u = pass(P.fxaa, T.ldr2.fbo, iw, ih); bindTex(gl, P.fxaa, 'uTex', T.ldr.tex); gl.uniform2f(u.uPx, 1 / iw, 1 / ih); tri(); out = T.ldr2; }
    const scaled = !!T.up;
    if (scaled) { u = pass(P.easu, T.up.fbo, W, H); bindTex(gl, P.easu, 'uTex', out.tex); gl.uniform2f(u.uSrc, iw, ih); tri(); out = T.up; }
    u = pass(P.rcas, null, W, H);
    bindTex(gl, P.rcas, 'uTex', out.tex); gl.uniform2f(u.uPx, 1 / out.w, 1 / out.h); gl.uniform1f(u.uSharp, postOff.has('rcas') ? 0 : scaled ? 0.80 : 0.25); gl.uniform1f(u.uNoTpdf, postOff.has('tpdf') ? 1 : 0); gl.uniform3f(u.uRetro, ditherOn ? 1 : 0, Math.min(640, iw), Math.min(640, iw) * ih / iw); tri();
    passDraws.post += 4;
    if (debugView) drawDebug();
    else {
      // 12. 介面層:血條、圈、覆蓋層。不吃任何後處理
      timed('ui');
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
      fwd('ui', 1 / W, 1 / H, 1);
      gl.disable(gl.BLEND);
    }
    timer.end();
    gl.bindVertexArray(null);
    sprites.evict();
    avgMs = avgMs * 0.95 + (performance.now() - t0) * 0.05;
  }
  // T15:光暈來源 = 點光源清單(爐火/燈籠/水晶/首領)+ 離鏡頭近的街燈 + 太陽。強度曲線在 flares.js:flareIntensity
  const flarePick = [];
  function drawFlares(hdr, dt) {
    if (strength < 0.01 || debugView || !flareOn) return 0;
    flares.begin();
    const base = { night, wet, sunY: st.sunDir[1], strength };
    for (const L of pts) {
      const kind = L.cb > L.cr ? FLARE_KIND.crystal : L.cg < 0.7 && L.cb < 0.35 ? FLARE_KIND.fire : FLARE_KIND.lantern;
      const m = kind === FLARE_KIND.fire ? 1.0 : kind === FLARE_KIND.crystal ? 1.0 : 0.9, y = terrainHeight(L.x, L.z) + (L.lift ?? 1.45);
      flares.add({ key: 'p' + L.x.toFixed(1) + ',' + L.z.toFixed(1), x: L.x, y, z: L.z, r: L.cr ?? 1, g: L.cg ?? 0.78, b: L.cb ?? 0.42, intensity: flareIntensity(kind, base) * m,
        kind, radius: kind === FLARE_KIND.fire ? 2.6 : 1.9, minPx: 14, maxPx: 120, tol: kind === FLARE_KIND.crystal ? 2.5 : 3.5 });
    }
    const c = cam.targetXZ(), lamps = meshes.lamps, lk = flareIntensity(FLARE_KIND.lamp, base);
    if (lk > 0.002) {
      flarePick.length = 0;
      for (let i = 0; i < lamps.length; i++) { const l = lamps[i], d = (l.x - c.x) ** 2 + (l.z - c.z) ** 2; if (d < 45 * 45) { l._d = d; flarePick.push(l); } }
      flarePick.sort((a, b) => a._d - b._d);
      for (let i = 0; i < flarePick.length && i < 10; i++) { const l = flarePick[i]; flares.add({ key: 'l' + l.x.toFixed(1) + ',' + l.z.toFixed(1), x: l.x, y: l.y, z: l.z, r: 1.0, g: 0.74, b: 0.40, intensity: lk * 1.0, kind: FLARE_KIND.lamp, radius: 1.2, minPx: 9, maxPx: 80, tol: 1.0 }); }
    }
    const sk = flareIntensity(FLARE_KIND.sun, base), sd = st.sunDir, far = cam.far * 0.8;
    if (sk > 0.002) flares.add({ key: 'sun', x: cam.pos[0] + sd[0] * far, y: cam.pos[1] + sd[1] * far, z: cam.pos[2] + sd[2] * far, r: 1.0, g: 0.86, b: 0.62, intensity: sk, kind: FLARE_KIND.sun, radius: 0, minPx: 240, maxPx: 240, tol: cam.far * 0.08 });
    return flares.draw({ P, fbo: hdr.fbo, w: iw, h: ih, depth: T.G.depth, dt, strength: 1, time: elapsed, depthW: iw, depthH: ih, cssH: cam.cssH });
  }
  function lightPass(mode, target) {
    const p = P.lighting, G = T.G, u = pass(p, target, iw, ih);
    bindTex(gl, p, 'uG0', G.g0); bindTex(gl, p, 'uG1', G.g1); bindTex(gl, p, 'uG2', G.g2); bindTex(gl, p, 'uDepth', G.depth);
    bindTex(gl, p, 'uAO', T.ao2.tex); bindTex(gl, p, 'uCloud', cloudTex); bindTex(gl, p, 'uCsmTex', shadows.tex); bindTex(gl, p, 'uDynTex', shadows.dynTex);
    gl.uniform1i(u.uMode, mode); tri();
    // 陰影圖解除綁定:下一幀要當渲染目標
    bindTex(gl, p, 'uCsmTex', null); bindTex(gl, p, 'uDynTex', null);
  }
  function drawDebug() {
    const G = T.G, name = DEBUG_VIEWS[debugView];
    if (name === 'shadow') lightPass(1, T.hdrA.fbo);
    const p = P.debug, u = pass(p, null, W, H);
    bindTex(gl, p, 'uG0', G.g0); bindTex(gl, p, 'uG1', G.g1); bindTex(gl, p, 'uG2', G.g2); bindTex(gl, p, 'uDepth', G.depth); bindTex(gl, p, 'uAO', T.ao2.tex);
    bindTex(gl, p, 'uTex', name === 'bloom' ? T.bloom[0].tex : T.hdrA.tex);
    gl.uniform2f(u.uDofP, ih / 1080, 11); gl.uniform1i(u.uMode, name === 'terrain' ? DEBUG_VIEWS.indexOf('albedo') : debugView); tri();
  }

  canvas.addEventListener('webglcontextlost', e => {
    if (dead) return;
    setScrClass(false); e.preventDefault(); lost = true; hasGround = hasVillage = false; sprites.lose(); meshes.lose(); flares.lose();
    try { onLost(); } catch (err) { console.error(err); }
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (dead) return;
    T = null;
    try { init(); lost = false; setScrClass(true); onRestored(); } catch (err) { console.error('[hd2d-full]', err); }
  });
  let dead = false;
  try { init(); setScrClass(true); } catch (err) { dead = true; console.error('[hd2d-full]', err); try { freeTargets(); } catch { /* 已失效 */ } return null; }

  // ── API(與 hd2d-webgl2 同名同義)────────────────────────────────────────
  function setCwStrength(s, { fromSettings = false, userIntent = false } = {}) {
    if (fromSettings && !userIntent && pinned) return strength;
    strength = Number.isFinite(Number(s)) ? clamp01(Number(s)) : 1;
    PG.setEffectStrength(strength);
    return strength;
  }
  function setCwOptions(o = {}) {
    if (!o || typeof o !== 'object') return cwStats();
    if (typeof o.quant === 'boolean') ditherOn = o.quant;
    if (typeof o.weather === 'boolean') weather.setOn(o.weather);
    if (typeof o.flares === 'boolean') flareOn = o.flares;   // 驗收/截圖對照用
    if (typeof o.particles === 'boolean' || typeof o.seaMask === 'boolean') weather.setDebug(o);   // 驗收用:只關新管線粒子 / 關水面遮罩
    const R = { exposure: [0.2, 2.5], sat: [0.4, 1.8], vignette: [0, 2.5], ao: [0, 2.5], mist: [0, 2.5], bloom: [0, 2.5], bump: [0, 2.5] };
    for (const key in R) if (Number.isFinite(o[key])) opt[key] = Math.max(R[key][0], Math.min(R[key][1], o[key]));
    return cwStats();
  }
  function cwStats() {
    return {
      on: true, ready: !lost, hdr: true, quant: ditherOn, weather: weather.on, snap: true, quality: tier.scale, lite: tier.name === 'low', strength, ...opt, grain: 0,
      texLayers: PX_LAYERS.length, texSize: PX_N, weatherCount: WEATHER_N, sceneRes: [iw, ih], outRes: [W, H], sub: [0, 0], ditherOfs: [0, 0],
      biome: weather.biome, rainOn: weather.rain, pinned, avgRenderMs: +avgMs.toFixed(2), night: +nightT.toFixed(3), nightUniformOk: true, lampGain: +lampGain().toFixed(3),
      nightBright: +nightBright.toFixed(3), nightMul: nightMul.map(v => +v.toFixed(3)), nightMulOk: true, nightBoostOk: true,
    };
  }
  const deg = r => Math.round(r * 180 / Math.PI);
  return {
    isHD2D: true, isFull: true,
    gl, canvas, ctx: sprites.ctx, begin, present, release: sprites.release, invalidate: sprites.invalidate,
    makeFloorProject: sprites.makeFloorProject, shiftFloorXZ: sprites.shiftFloorXZ, camSig: sprites.camSig, drawGroundDecal3D: sprites.drawGroundDecal3D, drawDepthSprite3D: sprites.drawDepthSprite3D,
    composite() {},   // 影子改由陰影圖處理,不再有影子 FBO 要壓上去
    setCinderwatch: () => true, setCwStrength, getCwStrength: () => strength,
    isCinderwatchOn: () => !lost,
    isCwWeatherOn: () => !lost && weather.on && highQ && !weather.reduced,
    isCwPinned: () => pinned, setCwOptions, cwStats,
    setWeatherState: (b, r, red = false) => { weather.setState(b, r, red); rainTarget = r ? 1 : 0; PG.setWeather({ biome: REGION_OF[b] || b, rain: r ? 1 : 0, snow: b === 'snow' ? 0.5 : 0, wind: r ? 0.6 : 0.3 }); },
    setTimeOfDay, params: PG,                                          // T22/T23:params.js
    setNightAmount, getNightAmount: () => nightT, setNightBright, getNightBright: () => nightBright,
    get has3D() { return meshes.live; },
    setMeshScene: (bk, bf, dk, df) => meshes.setScene(bk, bf, dk, df, pondSig),
    setGhost: meshes.setGhost, meshRect: meshes.meshRect, meshAnchor: meshes.meshAnchor, isMeshDecor: meshes.isDecor, setMesh3D: meshes.setOn,
    meshStats: () => ({ ...meshes.stat, on: meshes.live, ready: meshes.ready, smapSize: shadows.size, smapRenders: shadows.stat.redraws, decorCount: meshes.decorCount }),
    get lost() { return lost || gl.isContextLost(); },
    terrainHeight, syncGroundCanvases,
    updateCameraBasis: (scale, ...r) => { if (Math.abs(scale - lastCamScale) > 1e-4) { if (lastCamScale) director.manual(); lastCamScale = scale; } return cam.update(scale, ...r); },
    stepCamera: cam.stepCamera, project3D: cam.project3D, isOccluded3D: cam.isOccluded3D, screenPoint: cam.screenPoint, unproject: cam.unproject,
    // 玩家手動平移/縮放/俯仰 → 鏡頭微調立刻讓位(T41)
    panByScreen: (...a) => { director.manual(); return cam.panByScreen(...a); }, shiftTarget: (...a) => { director.manual(); return cam.shiftTarget(...a); },
    setTarget: cam.setTarget, setPitch: (...a) => { director.manual(); return cam.setPitch(...a); }, tiltBy: (...a) => { director.manual(); return cam.tiltBy(...a); }, resetAngle: () => { director.manual(); cam.resetAngle(); },
    camPos: () => cam.pos.slice(),   // 驗收用(點擊稽核判斷射線與地面的夾角)
    rotDir: cam.rotDir, dirFromScreen: cam.dirFromScreen, screenVec: cam.screenVec, targetXZ: cam.targetXZ, yaw: cam.yaw, pitch: cam.pitch,
    camForwardXZ: () => ({ x: -cam.toCam[0], z: -cam.toCam[1], toCamX: cam.toCam[0], toCamZ: cam.toCam[1] }),
    angleState: () => ({ yawDeg: ((deg(cam.yaw()) % 360) + 360) % 360, pitchDeg: deg(cam.pitch()), target: [+cam.targetXZ().x.toFixed(2), +cam.targetXZ().z.toFixed(2)], sceneRes: [iw, ih] }),
    setEntity3D: sprites.setEntity3D, setOverlay2D: sprites.setOverlay2D, getDepthTag: sprites.getDepthTag, restoreDepthTag: sprites.restoreDepthTag,
    castShadow3D: sprites.castShadow3D, setPointLights,
    setSceneBoost() {}, setDither: on => { ditherOn = !!on; }, isDitherOn: () => ditherOn,
    setDof: v => { const n = Number(v); dof = Number.isFinite(n) ? Math.max(0, Math.min(DOF_MAX, n)) : 1; return dof; }, getDof: () => dof,
    degenStat: () => sprites.degen, setShadowClip() {},
    // ── 新管線才有 ──
    setLayer: sprites.setLayer,
    setNormals: sprites.setNormals,                                   // T03:sprite-normals.js(關掉 = 一律用著色器梯度)
    setProxyMesh: shadows.setProxyMesh,                               // T06:shadow-proxy.js
    setFocus: f => { focusOverride = f || null; },                    // T13:dof-director.js
    // 每幀在 updateCameraBasis 之前呼叫:snap = {selected, hunters, enemies, effects, buildingPos(id), terrainHeight}。只讀遊戲狀態
    observeScene: snap => { director.observe({ terrainHeight, ...snap }, performance.now() / 1000); cam.setFovMul(director.fovMul()); },
    setFocusDirector: on => { director.setEnabled(on !== false); if (!director.isEnabled()) cam.setFovMul(1); return director.isEnabled(); },
    paintIndoorTone: (ctx, w, h) => paintIndoorTone(ctx, w, h, strength),   // T23:地下城條(另一張 2D canvas)的室內色調
    directorState: () => director.state(), flareStats: () => flares.stats(),
    probeAt: (sx, sy) => (T && !lost ? probe.read(P, T.G, sx / cam.cssW, 1 - sy / cam.cssH, emptyVao) : null),   // 驗收用:讀回該螢幕點上一幀實際畫出來的表面(視深 vz、材質 id)
    setFrameTarget: ms => { if (ms > 4) frameTarget = ms; }, governor: () => ({ tier: gov.tier(), scale: gov.scale(), avg: +gov.avgMs().toFixed(2) }), setGovTier: i => { gov.reset(i); return gov.scale(); },   // 驗收用(搭配 ?hd2dtier= 固定,governor 不再自己動)
    // QA 診斷(2026-12-04 Android 夜間爆光):列出每個 render target 與讀回中心亮度
    // QA:每個 program 的 sampler 名稱/型別/指到的貼圖單元(查「採樣器型別被驅動程式報錯」用)
    qaPrograms: () => {
      const names = { [gl.SAMPLER_2D]: '2D', [gl.SAMPLER_2D_SHADOW]: '2DShadow', [gl.SAMPLER_2D_ARRAY]: '2DArray', [gl.SAMPLER_2D_ARRAY_SHADOW]: '2DArrayShadow', [gl.SAMPLER_3D]: '3D' };
      const out = {};
      for (const [n, pr] of Object.entries(P)) {
        const list = [];
        const cnt = gl.getProgramParameter(pr.p, gl.ACTIVE_UNIFORMS) | 0;
        gl.useProgram(pr.p);
        for (let i = 0; i < cnt; i++) {
          const a = gl.getActiveUniform(pr.p, i); if (!a || !names[a.type]) continue;
          const loc = pr.u[a.name.replace(/\[0\]$/, '')];
          let val = null;
          try { val = loc ? gl.getUniform(pr.p, loc) : null; } catch (e) { val = 'ERR'; }
          list.push({ name: a.name, type: names[a.type], hasLoc: !!loc, unit: pr.units[a.name.replace(/\[0\]$/, '')]?.unit ?? null, val });
        }
        out[n] = list;
      }
      return out;
    },
    qaTargets: () => {
      if (!T) return null; const o = {};
      for (const k of ['hdrA', 'hdrB', 'half', 'halfB', 'halfC', 'ldr', 'ldr2', 'up']) if (T[k]) o[k] = { w: T[k].w, h: T[k].h, fmt: T[k].fmt, tex: T[k].tex };
      T.bloom.forEach((b, i) => { o['bloom' + i] = { w: b.w, h: b.h, fmt: b.fmt, tex: b.tex }; });
      const ids = new Map(); let n = 0; for (const k in o) { const t = o[k].tex; if (!ids.has(t)) ids.set(t, ++n); o[k].id = ids.get(t); delete o[k].tex; }
      return o;
    },
    qaFull: (k) => {
      if (!T || lost) return null;
      const t = /^bloom\d$/.test(k) ? T.bloom[+k.slice(5)] : T[k];
      if (!t) return null;
      const buf = new Float32Array(t.w * t.h * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      let out = null;
      try {
        gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.FLOAT, buf);
        const n = t.w * t.h, lum = new Float32Array(n); let s = 0, mx = 0, over = 0, mi = 0;
        for (let i = 0; i < n; i++) { const v = buf[i * 4] + buf[i * 4 + 1] + buf[i * 4 + 2]; lum[i] = v; s += v; if (v > mx) { mx = v; mi = i; } if (v > 4) over++; }
        lum.sort();
        out = { mean: +(s / n).toFixed(3), max: +mx.toFixed(2), p99: +lum[Math.floor(n * 0.99)].toFixed(2), over4: +(100 * over / n).toFixed(2), at: [mi % t.w, (mi / t.w) | 0], rgb: [+buf[mi * 4].toFixed(2), +buf[mi * 4 + 1].toFixed(2), +buf[mi * 4 + 2].toFixed(2)] };
      } catch { out = null; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return out;
    },

      // T40
    setTier: name => { wantTier = TIERS[name] ? name : 'auto'; return pickTier(); },   // T40:governor.js(begin() 會重配目標)
    getTier: () => tier.name,
    setDebugView: name => { debugView = Math.max(0, DEBUG_VIEWS.indexOf(name || '')); return DEBUG_VIEWS[debugView]; },
    setPostOff: names => { postOff = new Set(names || []); return [...postOff]; },
    setFeaturesOff: names => { offBits = (names || []).reduce((a, k) => a | (FEATURE_BITS[k] || 0), 0); return offBits; },   // 開/關對照
    setGpuTimer: on => timer.setDetail(on),
    stats: () => {
      const s = sprites.stats();
      return { mode: 'hd2d-full', lost, tier: tier.name, sceneRes: [iw, ih], outRes: [W, H], draws: s.draws + Object.values(passDraws).reduce((a, b) => a + b, 0), passDraws: { ...passDraws, spriteBatches: s.draws },
        instances: s.inst, shadows3D: shadows.stat.proxies, shadowRedraws: shadows.stat.redraws, lists: { lit: s.lit, fx: s.fx, late: s.late, ui: s.ui }, groundDecals: s.groundDecals, depthSprites: s.depthSprites, textures: s.textures, mb: s.mb, uploads: s.uploads, misses: s.uns,
        lights: FB.data[FB.off.uSunCol + 3], yawDeg: deg(cam.yaw()), pitchDeg: deg(cam.pitch()), mesh3D: meshes.live, cw: true, hdr: true, debugView: DEBUG_VIEWS[debugView], cpuMs: +avgMs.toFixed(2),
        gpu: timer.ok ? { ...Object.fromEntries(Object.entries(timer.ms).map(([a, b]) => [a, +b.toFixed(2)])), total: +timer.total().toFixed(2) } : null, renderer: rendererName, defaultPitch: DEFAULT_PITCH };
    },
    resetStats: sprites.resetStats,
  };
}
