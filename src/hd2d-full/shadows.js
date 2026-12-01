// hd2d-full/shadows.js — 靜態 CSM(T08,地形＋建築＋物件;太陽、鏡頭格子或場景變了才重畫)
// ＋動態代理層(T06,角色/魔物的膠囊＋頭部塊,只進陰影圖、每幀畫)。
// 代理形狀來自 shadow-proxy.js 的 unitProxy(人形/四足/首領/漂浮/團塊);'prop' 是給還沒有 3D 網格的立牌用的車削體。
import { unitProxy, UNIT_KINDS } from './shadow-proxy.js';
const TAU = Math.PI * 2;
const DEPTH_HALF = 95;      // 光方向的深度範圍(± 世界單位),含最高的山
export const SHADOW_TIERS = { high: { n: 3, size: 2048, dyn: 2048 }, mid: { n: 2, size: 1536, dyn: 1536 }, low: { n: 1, size: 1024, dyn: 1024 } };

const DYN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;     // 單位代理:半徑 1、高 1
layout(location = 1) in vec4 aBase;    // 腳底世界座標, 半徑
layout(location = 2) in float aH;      // 高
uniform mat4 uLight;
void main() {
  vec4 p = uLight * vec4(aBase.xyz + vec3(aPos.x * aBase.w, aPos.y * aH, aPos.z * aBase.w), 1.0);
  gl_Position = vec4(p.xyz * 2.0 - 1.0, 1.0);
}`;
export const SHADOW_PROGRAMS = [['proxy', DYN_VS, '#version 300 es\nprecision mediump float;\nvoid main() {}']];

// 車削體:腿→軀幹→肩→脖子→頭。半徑 1 = 身體寬的一半,高 1 = 身高
function lathe(profile, seg = 10) {
  const pos = [], idx = [];
  for (const [r, y] of profile) for (let i = 0; i < seg; i++) { const a = i / seg * TAU; pos.push(Math.cos(a) * r, y, Math.sin(a) * r); }
  for (let k = 0; k < profile.length - 1; k++) for (let i = 0; i < seg; i++) {
    const a = k * seg + i, b = k * seg + (i + 1) % seg, c = a + seg, d = b + seg;
    idx.push(a, c, b, b, c, d);
  }
  return { pos: new Float32Array(pos), idx: new Uint16Array(idx) };
}
const PROP = lathe([[0.10, 0], [0.55, 0.03], [0.60, 0.45], [0.55, 0.85], [0.05, 1.0]], 8);
// 單位代理:高 1;xz 正規化成「最寬處 = 1」,寬度由 sprite 的不透明外框決定
function unitGeo(kind) {
  const u = unitProxy(kind), pos = Float32Array.from(u.pos), mx = Math.max(u.max[0], -u.min[0]), mz = Math.max(u.max[2], -u.min[2]);
  for (let i = 0; i < pos.length; i += 3) { pos[i] /= mx; pos[i + 2] /= Math.max(mx, mz * 0.8); }
  return { pos, idx: u.idx };
}
const KINDS = [...UNIT_KINDS, 'prop'];
const MAX_PROXY = 512;

export function createShadows(gl) {
  let tier = SHADOW_TIERS.high, tex = null, fbos = [], dynTex = null, dynFbo = null;
  const geo = {}, inst = {};
  const mats = new Float32Array(48), dynMat = new Float32Array(16), params = new Float32Array(12);
  const casc = [{ key: '' }, { key: '' }, { key: '' }];
  const basis = { r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, -1] };
  let sunKey = '';
  const stat = { redraws: 0, proxies: 0 };

  function mkShadowTex(target, size, layers) {
    const t = gl.createTexture();
    gl.bindTexture(target, t);
    if (layers) gl.texStorage3D(target, 1, gl.DEPTH_COMPONENT24, size, size, layers);
    else gl.texStorage2D(target, 1, gl.DEPTH_COMPONENT24, size, size);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(target, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(target, p, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    return t;
  }
  function mkFbo(attach) {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    attach();
    gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok && !gl.isContextLost()) throw new Error('HD2D-full shadow FBO incomplete');
    return f;
  }
  function alloc() {
    if (tex) gl.deleteTexture(tex); if (dynTex) gl.deleteTexture(dynTex);
    for (const f of fbos) gl.deleteFramebuffer(f); if (dynFbo) gl.deleteFramebuffer(dynFbo);
    tex = mkShadowTex(gl.TEXTURE_2D_ARRAY, tier.size, tier.n);
    fbos = [];
    for (let i = 0; i < tier.n; i++) fbos.push(mkFbo(() => gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, tex, 0, i)));
    dynTex = mkShadowTex(gl.TEXTURE_2D, tier.dyn, 0);
    dynFbo = mkFbo(() => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dynTex, 0));
    for (const c of casc) c.key = '';
  }
  function setProxyMesh(kind, m) {
    const g = geo[kind];
    if (!g || !m?.pos || !m?.idx) return false;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.vb); gl.bufferData(gl.ARRAY_BUFFER, m.pos, gl.STATIC_DRAW);
    gl.bindVertexArray(g.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(m.idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    g.n = m.idx.length;
    return true;
  }
  function init() {
    tex = dynTex = dynFbo = null; fbos = [];
    for (const k of KINDS) {
      const vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer(), xb = gl.createBuffer();
      geo[k] = { vao, vb, ib, xb, n: 0 };
      inst[k] = { d: new Float32Array(MAX_PROXY * 5), n: 0 };
      setProxyMesh(k, k === 'prop' ? PROP : unitGeo(k));
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, xb); gl.bufferData(gl.ARRAY_BUFFER, inst[k].d.byteLength, gl.STREAM_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 20, 0); gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16); gl.vertexAttribDivisor(2, 1);
      gl.bindVertexArray(null);
    }
    alloc();
  }
  function setTier(name) {
    const t = SHADOW_TIERS[name] || SHADOW_TIERS.high;
    if (t === tier) return;
    tier = t;
    if (tex) alloc();
  }
  function addProxy(kind, x, y, z, r, h) {
    const k = inst[kind] ? kind : 'prop', I = inst[k];
    if (!I || I.n >= MAX_PROXY) return;
    const o = I.n++ * 5, D = I.d;
    D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = r; D[o + 4] = h;
  }
  const dot = (a, x, y, z) => a[0] * x + a[1] * y + a[2] * z;
  function ortho(out, o, cx, cy, cz, R) {
    const { r, u, f } = basis, s = 0.5 / R, sz = 0.5 / DEPTH_HALF;
    out[o] = r[0] * s; out[o + 1] = u[0] * s; out[o + 2] = f[0] * sz; out[o + 3] = 0;
    out[o + 4] = r[1] * s; out[o + 5] = u[1] * s; out[o + 6] = f[1] * sz; out[o + 7] = 0;
    out[o + 8] = r[2] * s; out[o + 9] = u[2] * s; out[o + 10] = f[2] * sz; out[o + 11] = 0;
    out[o + 12] = 0.5 - cx * s; out[o + 13] = 0.5 - cy * s; out[o + 14] = 0.5 - cz * sz; out[o + 15] = 1;
  }
  // 每幀:算各級的格子對齊中心,鍵值變了就要求重畫。visR = 目標點附近看得到的半徑
  function update(sunW, tx, ty, tz, visR, sceneKey) {
    const f = [-sunW[0], -sunW[1], -sunW[2]], rl = Math.hypot(f[2], f[0]) || 1;
    const r = [f[2] / rl, 0, -f[0] / rl], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    basis.r = r; basis.u = u; basis.f = f;
    sunKey = `${sunW[0].toFixed(3)},${sunW[1].toFixed(3)},${sunW[2].toFixed(3)}`;
    const q = v => Math.pow(1.35, Math.ceil(Math.log(v) / Math.log(1.35)));      // 半徑量化:縮放時不會每一格都重畫
    const R0 = q(Math.max(6, visR * 0.5)), R1 = q(Math.max(14, visR * 1.25));
    const radii = tier.n === 1 ? [Math.min(72, q(Math.max(12, visR * 1.15)))] : tier.n === 2 ? [Math.min(60, q(Math.max(8, visR * 0.75))), 92] : [R0, Math.min(R1, 70), 92];
    const lx = dot(r, tx, ty, tz), ly = dot(u, tx, ty, tz), lz = dot(f, tx, ty, tz);
    for (let i = 0; i < tier.n; i++) {
      const cov = radii[i], R = i === tier.n - 1 && tier.n > 1 ? cov : cov * 1.22, texel = 2 * R / tier.size;
      const step = Math.max(texel, Math.round(cov * 0.2 / texel) * texel);       // 粗格子對齊 + texel 對齊 → 平移時影子不閃
      let cx, cy, cz;
      if (i === tier.n - 1 && tier.n > 1) { cx = islandC(r); cy = islandC(u); cz = islandC(f); }
      else { cx = Math.round(lx / step) * step; cy = Math.round(ly / step) * step; cz = Math.round(lz / 8) * 8; }
      const key = `${cx.toFixed(3)}|${cy.toFixed(3)}|${cz}|${R.toFixed(3)}|${sunKey}|${sceneKey}`;
      const c = casc[i];
      c.dirty = c.key !== key; c.next = key;
      c.cx = cx; c.cy = cy; c.cz = cz; c.R = R;
      ortho(mats, i * 16, cx, cy, cz, R);
      params[i * 4] = texel; params[i * 4 + 1] = 1 / tier.size; params[i * 4 + 2] = 1 / (2 * DEPTH_HALF); params[i * 4 + 3] = R;
    }
    const dr = Math.min(64, q(Math.max(8, visR * 1.05))), dt = 2 * dr / tier.dyn;
    stat.dyn = dt; casc.dx = Math.round(lx / dt) * dt; casc.dy = Math.round(ly / dt) * dt; casc.dz = Math.round(lz); casc.dr = dr;
    ortho(dynMat, 0, casc.dx, casc.dy, casc.dz, dr);
  }
  let island = [0, 0, 0];
  const islandC = a => dot(a, island[0], island[1], island[2]);
  // drawStatic(matrix, cull) 由 index.js 提供(地形＋網格)
  function renderStatic(drawStatic, budget = 2) {
    let n = 0;
    for (let i = 0; i < tier.n; i++) {
      const c = casc[i];
      if (!c.dirty) continue;
      // 一幀最多重畫 budget 級;但內容還沒畫過(key 空)一定要畫
      if (n >= budget && c.key) { restore(i); continue; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbos[i]);
      gl.viewport(0, 0, tier.size, tier.size);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const { r, u } = basis, R = c.R;
      drawStatic(mats.subarray(i * 16, i * 16 + 16), (x, y, z, rad) => Math.abs(dot(r, x, y, z) - c.cx) < R + rad && Math.abs(dot(u, x, y, z) - c.cy) < R + rad, 2 * R / tier.size, i === tier.n - 1 && tier.n > 1);
      c.key = c.next; c.mat = mats.slice(i * 16, i * 16 + 16); c.par = params.slice(i * 4, i * 4 + 4);
      n++; stat.redraws++;
    }
    return n;
  }
  function restore(i) { const c = casc[i]; if (c.mat) { mats.set(c.mat, i * 16); params.set(c.par, i * 4); } }
  // drawSway(矩陣, cull):會跟風擺的網格,跟角色代理一起每幀重畫(T07)
  function renderDynamic(prog, drawSway) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dynFbo);
    gl.viewport(0, 0, tier.dyn, tier.dyn);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(prog.u.uLight, false, dynMat);
    let d = 0; stat.proxies = 0;
    for (const k of KINDS) {
      const I = inst[k], g = geo[k];
      stat.proxies += I.n;
      if (!I.n) continue;
      gl.bindVertexArray(g.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.xb);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, I.d, 0, I.n * 5);
      gl.drawElementsInstanced(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0, I.n);
      d++;
    }
    gl.bindVertexArray(null);
    const { r, u } = basis;
    drawSway?.(dynMat, (x, y, z, rad) => Math.abs(dot(r, x, y, z) - casc.dx) < casc.dr + rad && Math.abs(dot(u, x, y, z) - casc.dy) < casc.dr + rad);
    return d;
  }
  return {
    init, setTier, update, renderStatic, renderDynamic, addProxy, setProxyMesh, mats, dynMat, params, stat,
    beginFrame() { for (const k of KINDS) if (inst[k]) inst[k].n = 0; },
    setIsland(x, y, z) { island = [x, y, z]; },
    get tex() { return tex; }, get dynTex() { return dynTex; }, get n() { return tier.n; }, get size() { return tier.size; }, get dynSize() { return tier.dyn; },
    get dynTexel() { return stat.dyn || 0.02; },
  };
}
