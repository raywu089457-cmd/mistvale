// hd2d-full/meshes3d.js — 真 3D 低多邊形建築與地圖物件(模型仍由 hd2d-meshes.js 產生),畫進 G-Buffer 與陰影圖。
// meshRect / meshAnchor(點擊框、名牌、煙囪位置)的算法跟舊管線一樣。
import { buildModel, bakeStatic, MESH_DECOR, BUILDING_KINDS } from '../hd2d-meshes.js';
import { interleaveMesh, decorHash, DECOR_SCALE, FACE_CAMERA, MESH_STRIDE, MAP_MIN_X, MAP_MIN_Z, TEXEL_WORLD } from '../hd2d-webgl2.js';
import { bakeVertexGradient } from './bake-gradient.js';
import { PX } from './pixel-tex.js';
import { VS_HEAD, FS_HEAD, GOUT_GLSL } from './glsl-common.js';
import { MAT_COMMON, MAT_MESH, WIND_GLSL } from './glsl-materials.js';

const XF_GLSL = `
uniform vec4 uXf;
vec3 meshWorld(vec3 p) { return p * uXf.w + uXf.xyz; }
`;
const VS = VS_HEAD + WIND_GLSL + XF_GLSL + `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aNrm;
layout(location = 2) in vec4 aCol;   // rgb + 部件位元組(高 3 位 = 材質)
layout(location = 3) in vec4 aSurf;  // 層*16, 粗糙, 擺動, 自發光
layout(location = 5) in vec4 aBake;  // T27 頂點漸層:凹角遮蔽、高度/簷下、地面反光
out vec3 vWP; out vec3 vRest; out vec3 vN; out vec3 vCol; flat out float vPart; out vec4 vSurf; out vec4 vBake;
void main() {
  vec3 wp = meshWorld(aPos);
  if (aSurf.z > 0.001) wp += windOffset(wp, aSurf.z);
  vWP = wp; vRest = aPos * uXf.w; vN = aNrm.xyz; vCol = aCol.rgb; vPart = aCol.a; vSurf = aSurf; vBake = aBake;
  gl_Position = projectWorld(wp);
}`;
const FS = FS_HEAD + GOUT_GLSL + MAT_COMMON + MAT_MESH + `
in vec3 vWP; in vec3 vRest; in vec3 vN; in vec3 vCol; flat in float vPart; in vec4 vSurf; in vec4 vBake;
uniform float uGhost;
void main() {
  int mat = int(vPart * 255.0 + 0.5) >> 5;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec2 t = (vWP.xz - vec2(${MAP_MIN_X.toFixed(4)}, ${MAP_MIN_Z.toFixed(4)})) / ${TEXEL_WORLD.toFixed(4)};
  Surf s = shadeMesh(vWP, vRest, N, vCol, vSurf, vBake, mat, t, length(vWP - CAM));
  float id = mat == 1 ? 2.0 : (mat == 2 || mat == 3 ? 3.0 : (vSurf.z > 0.05 ? 5.0 : 1.0));
  if (mat == 3) s.emis = max(s.emis, 0.30);
  if (uGhost > 0.5) { s.alb = mix(s.alb, vec3(0.55, 0.85, 0.30), 0.6); s.emis = 0.55; id = 2.0; }   // 擺放預覽:均勻的綠色,不用網點
  writeG(s.alb, id, s.N, s.rough, s.emis, s.ao, s.wet, (id == 5.0 ? 10.0 : 2.0) + floor(s.micro * 15.0 + 0.5) * 16.0);
}`;
const SH_VS = VS_HEAD + WIND_GLSL + XF_GLSL + `
layout(location = 0) in vec3 aPos;
layout(location = 3) in vec4 aSurf;
uniform mat4 uLight; uniform float uSway;
void main() {
  vec3 wp = meshWorld(aPos);
  if (uSway > 0.5 && aSurf.z > 0.001) wp += windOffset(wp, aSurf.z);   // T07:陰影頂點跑同一個風函式
  vec4 p = uLight * vec4(wp, 1.0);
  gl_Position = vec4(p.xyz * 2.0 - 1.0, 1.0);
}`;
export const MESH_PROGRAMS = [['mesh', VS, FS], ['meshShadow', SH_VS, '#version 300 es\nprecision mediump float;\nvoid main() {}']];

// ── 材質層:cw-materials 的分類 → pixel-tex 的層 ─────────────────────────────
const TREES = new Set(['oak', 'autumnOak', 'birch', 'pine', 'snowpine']), ROCKS = new Set(['boulders', 'outcrop', 'mossRock', 'cliffLedge', 'cave', 'ruins', 'stump', 'fallenLog', 'fenceRail', 'crates']);
export function pxLayer(cw, kind, part) {
  switch (cw) {
    case 0: return TREES.has(kind) ? (kind === 'pine' || kind === 'snowpine' ? PX.NEEDLE : PX.LEAF) : kind === 'cave' && part === 4 ? PX.LITTER : ROCKS.has(kind) ? PX.GRASS : kind === 'plot' ? PX.LITTER : kind === 'cactus' ? PX.NEEDLE : PX.LEAF;
    case 1: return PX.ROCK;
    case 2: return PX.MASON;
    case 3: return TREES.has(kind) || kind === 'stump' || kind === 'fallenLog' ? PX.BARK : PX.WOOD;
    case 4: return PX.COBBLE;
    case 5: return PX.METAL;
    case 6: return PX.SLATE;
    case 7: return PX.CLOTH;
    case 8: return kind === 'snowDrift' || kind === 'iceRocks' || kind === 'snowpine' || ROCKS.has(kind) ? PX.SNOW : kind === 'mushroom' ? PX.CLOTH : PX.PLASTER;
    case 10: return PX.THATCH;
    default: return PX.PLASTER;
  }
}
const bakeCache = new WeakMap();
const bakeOf = m => { let b = bakeCache.get(m); if (!b) bakeCache.set(m, b = bakeVertexGradient(m).ao); return b; };
// 把「會擺的三角形」排到後面(T07:靜態陰影只畫前段,後段進動態陰影層)。回傳 [位元組, 烘焙, 靜態頂點數]
export function packMesh(buf, bake, spans) {
  const n = buf.byteLength / MESH_STRIDE, u = new Uint8Array(buf), o8 = new Uint8Array(u.length), ob = new Uint8Array(n * 4);
  for (const sp of spans) for (let i = sp.first; i < sp.first + sp.count; i++) { const k = i * MESH_STRIDE; u[k + 20] = pxLayer(u[k + 20] >> 4, sp.kind, u[k + 19] & 31) * 16; }
  let w = 0, nStatic = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let t = 0; t < n; t += 3) {
      const sway = u[t * MESH_STRIDE + 22] | u[(t + 1) * MESH_STRIDE + 22] | u[(t + 2) * MESH_STRIDE + 22];
      if ((sway > 0) !== (pass === 1)) continue;
      o8.set(u.subarray(t * MESH_STRIDE, (t + 3) * MESH_STRIDE), w * MESH_STRIDE); ob.set(bake.subarray(t * 4, (t + 3) * 4), w * 4); w += 3;
    }
    if (!pass) nStatic = w;
  }
  return [o8, ob, nStatic];
}

const UPGRADE_MODELS = new Set(['hall', 'restaurant', 'forge']);

// pixel-world supplies one [level, state, position] entry per building, in scene order.
// Read the numeric prefix only when the scene changes. Unknown keys keep the base model.
export function buildingModelKey(kind, entry) {
  if (!UPGRADE_MODELS.has(kind)) return kind;
  const match = /^\[(\d+),/.exec(entry);
  return match && Number(match[1]) >= 2 ? kind + ':2' : kind;
}

export function createMeshes(gl, cam, terrainHeight) {
  const protos = new Map(), bldById = new Map(), rectCache = new Map();
  let protoVao = null, protoBuf = null, protoBake = null, decorVao = null, decorBuf = null, decorBake = null, decorCount = 0;
  let bldList = [], bldKey = null, decorItems = [], decorKeySeen = null, ghost = null, ready = false, on = true, version = 0;
  const stat = { protos: 0, protoVerts: 0, decor: 0, decorVerts: 0, buildings: 0, smapRenders: 0, rebuilds: 0 };
  const lamps = [];   // 燈籠燈頭的世界座標(點光源用)
  const decorChunks = [];

  function mkVao() {
    const vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, MESH_STRIDE, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, MESH_STRIDE, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, MESH_STRIDE, 16);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, MESH_STRIDE, 20);
    const bake = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bake);
    gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, 4, 0);
    gl.bindVertexArray(null);
    return [vao, buf, bake];
  }
  function init() {
    ready = false;
    [protoVao, protoBuf, protoBake] = mkVao(); [decorVao, decorBuf, decorBake] = mkVao();
    decorCount = 0; bldKey = null; decorKeySeen = null;
    protos.clear();
    const models = [...BUILDING_KINDS].map(k => [k, buildModel(k), k]).filter(([, m]) => m && m.count);
    for (const k of UPGRADE_MODELS) models.push([k, buildModel(k, 1), k + ':2']);
    let total = 0;
    for (const [, m] of models) total += m.count;
    const buf = new ArrayBuffer(total * MESH_STRIDE), u8 = new Uint8Array(buf), b8 = new Uint8Array(total * 4);
    let o = 0;
    for (const [k, m, key] of models) {
      const [a, b, ns] = packMesh(interleaveMesh(m, k), bakeOf(m), [{ kind: k, first: 0, count: m.count }]);
      u8.set(a, o * MESH_STRIDE); b8.set(b, o * 4);
      protos.set(key, { first: o, count: m.count, nStatic: ns, min: m.min, max: m.max, hull: m.hull, anchors: m.anchors || {}, r: Math.hypot(m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2]) * 0.5 });
      o += m.count;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, protoBuf); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, protoBake); gl.bufferData(gl.ARRAY_BUFFER, b8, gl.STATIC_DRAW);
    stat.protos = protos.size; stat.protoVerts = total;
    ready = true;
  }
  // 地圖物件:依 32×32 世界格分組烘成一個 VBO,畫的時候逐格視錐剔除
  function uploadDecor() {
    const cells = new Map();
    lamps.length = 0;
    for (const d of decorItems) {
      const kind = d.type, k = (DECOR_SCALE[kind] || 1) * (kind === 'fenceRail' ? 1 : (d.size || 1)), h = decorHash(d.x, d.z);
      let yaw = h * Math.PI * 2;
      if (kind === 'fenceRail') yaw = (d.variant || 0) ? 0 : Math.PI / 2;
      else if (FACE_CAMERA.has(kind)) yaw = -Math.PI / 4 + (h - 0.5) * 0.5;
      else if (kind === 'monument') yaw = 0;
      const y = terrainHeight(d.x, d.z);
      const key = Math.floor(d.x / 32) * 1000 + Math.floor(d.z / 32);
      let c = cells.get(key); if (!c) cells.set(key, c = []);
      c.push({ kind, x: d.x, y, z: d.z, yaw, scale: k, variant: kind === 'fenceRail' ? 0 : ((d.variant | 0) + Math.floor(h * 3)) % 3, size: d.size || 1 });
      if (kind === 'lantern') lamps.push({ x: d.x + Math.cos(yaw) * 0.5 * k, y: y + 1.5 * k, z: d.z + Math.sin(yaw) * 0.5 * k, onset: 0.04 + 0.20 * h });
    }
    const bakes = [];
    let total = 0, n = 0;
    for (const items of cells.values()) {
      const b = bakeStatic(items); if (!b.count) continue;
      b.ao = new Uint8Array(b.count * 4); let k = 0;
      for (const it of items) { const m = buildModel(it.kind, it.variant, it.size); if (!m || !m.count) continue; b.ao.set(bakeOf(m), k * 4); k += m.count; }
      bakes.push(b); total += b.count; n += b.n;
    }
    const u8 = new Uint8Array(Math.max(1, total) * MESH_STRIDE), b8 = new Uint8Array(Math.max(1, total) * 4);
    decorChunks.length = 0;
    let o = 0;
    for (const b of bakes) {
      const [a, ao, ns] = packMesh(interleaveMesh(b), b.ao, b.spans);
      u8.set(a, o * MESH_STRIDE); b8.set(ao, o * 4);
      const r = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) * 0.5 + 0.3;
      decorChunks.push({ first: o, count: b.count, nStatic: ns, x: (b.min[0] + b.max[0]) / 2, y: (b.min[1] + b.max[1]) / 2, z: (b.min[2] + b.max[2]) / 2, r });
      o += b.count;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, decorBuf); gl.bufferData(gl.ARRAY_BUFFER, u8, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, decorBake); gl.bufferData(gl.ARRAY_BUFFER, b8, gl.STATIC_DRAW);
    decorCount = total; stat.decor = n; stat.decorVerts = total;
  }
  function setScene(bKey, bFn, dKey, dFn, worldKey) {
    if (!ready) return;
    if (bKey + '#' + worldKey !== bldKey) {
      bldKey = bKey + '#' + worldKey;
      const entries = String(bKey).split('|');
      bldList = [];
      for (const [i, b] of (bFn() || []).entries()) {
        if (!BUILDING_KINDS.has(b.kind)) continue;
        const model = buildingModelKey(b.kind, entries[i]);
        bldList.push({ ...b, model, y: terrainHeight(b.x, b.z), s: b.s || 1 });
      }
      bldById.clear();
      for (const b of bldList) bldById.set(b.id, b);
      version++; stat.rebuilds++;
    }
    const dk = dKey + '#' + worldKey;
    if (dk !== decorKeySeen) {
      decorKeySeen = dk;
      decorItems = (dFn() || []).filter(d => MESH_DECOR.has(d.type) && !d.walk && !d.regionSign);
      uploadDecor(); version++; stat.rebuilds++;
    }
    stat.buildings = bldList.length;
  }
  // cull(x,y,z,r) → false 就跳過。part:'' 全部、'static' 不會擺的、'sway' 會擺的(T07)
  function draw(U, cull, withGhost, part = '') {
    if (!on || !ready) return 0;
    let n = 0;
    const run = c => { const a = part === 'sway' ? c.nStatic : 0, e = part === 'static' ? c.nStatic : c.count; if (e > a) { gl.drawArrays(gl.TRIANGLES, c.first + a, e - a); n++; } };
    if (decorCount) {
      gl.bindVertexArray(decorVao);
      gl.uniform4f(U.uXf, 0, 0, 0, 1);
      for (let i = 0; i < decorChunks.length; i++) { const c = decorChunks[i]; if (cull && !cull(c.x, c.y, c.z, c.r)) continue; run(c); }
    }
    gl.bindVertexArray(protoVao);
    for (let i = 0; i < bldList.length; i++) {
      const b = bldList[i], P = protos.get(b.model);
      if (!P || (cull && !cull(b.x, b.y + (P.min[1] + P.max[1]) * 0.5 * b.s, b.z, P.r * b.s * 1.3))) continue;
      gl.uniform4f(U.uXf, b.x, b.y, b.z, b.s);
      run(P);
    }
    if (withGhost && ghost) {
      const current = bldById.get(ghost.kind);
      const P = protos.get(current?.kind === ghost.kind ? current.model : ghost.kind);
      if (P) { gl.uniform1f(U.uGhost, 1); gl.uniform4f(U.uXf, ghost.x, ghost.y, ghost.z, ghost.s); gl.drawArrays(gl.TRIANGLES, P.first, P.count); gl.uniform1f(U.uGhost, 0); n++; }
    }
    gl.bindVertexArray(null);
    return n;
  }
  function meshRect(id) {
    if (!on || !ready) return null;
    if (rectCache.has(id)) return rectCache.get(id);
    const b = bldById.get(id), P = b && protos.get(b.model);
    let out = null;
    if (P) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
      const H = P.hull;
      for (let i = 0; i < H.length; i += 3) {
        const q = cam.project3D(b.x + H[i] * b.s, b.y + H[i + 1] * b.s, b.z + H[i + 2] * b.s, true);
        if (q.behind) continue;
        n++;
        if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
      }
      if (n) out = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    rectCache.set(id, out);
    return out;
  }
  return {
    init, setScene, draw, meshRect, lamps, stat,
    meshAnchor(id, name) { const b = bldById.get(id), P = b && protos.get(b.model), a = P && P.anchors[name]; return a ? cam.project3D(b.x + a[0] * b.s, b.y + a[1] * b.s, b.z + a[2] * b.s, true) : null; },
    setGhost(kind, x, z, s = 1) { ghost = on && ready && BUILDING_KINDS.has(kind) ? { kind, x, z, y: terrainHeight(x, z), s } : null; },
    beginFrame() { rectCache.clear(); ghost = null; },
    isDecor: d => on && ready && !!d && MESH_DECOR.has(d.type) && !d.walk && !d.regionSign,
    get live() { return on && ready; }, get ready() { return ready; }, get version() { return version; }, get decorCount() { return decorCount; },
    setOn(v) { on = !!v; version++; return on && ready; },
    lose() { ready = false; },
  };
}
