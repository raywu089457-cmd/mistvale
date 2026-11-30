// hd2d-full/meshes3d.js — 真 3D 低多邊形建築與地圖物件(模型仍由 hd2d-meshes.js 產生),畫進 G-Buffer 與陰影圖。
// meshRect / meshAnchor(點擊框、名牌、煙囪位置)的算法跟舊管線一樣。
import { buildModel, bakeStatic, MESH_DECOR, BUILDING_KINDS } from '../hd2d-meshes.js';
import { interleaveMesh, decorHash, DECOR_SCALE, FACE_CAMERA, MESH_STRIDE, MAP_MIN_X, MAP_MIN_Z, TEXEL_WORLD, MAP_RES } from '../hd2d-webgl2.js';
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
layout(location = 4) in vec2 aUv;
out vec3 vWP; out vec3 vN; out vec3 vCol; flat out float vPart; out vec4 vSurf; out vec2 vUv;
void main() {
  vec3 wp = meshWorld(aPos);
  if (aSurf.z > 0.001) wp += windOffset(wp, aSurf.z);
  vWP = wp; vN = aNrm.xyz; vCol = aCol.rgb; vPart = aCol.a; vSurf = aSurf; vUv = aUv / 512.0;
  gl_Position = projectWorld(wp);
}`;
const FS = FS_HEAD + GOUT_GLSL + MAT_COMMON + MAT_MESH + `
in vec3 vWP; in vec3 vN; in vec3 vCol; flat in float vPart; in vec4 vSurf; in vec2 vUv;
uniform sampler2D uAttr; uniform float uGhost;
void main() {
  int mat = int(vPart * 255.0 + 0.5) >> 5;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec2 t = (vWP.xz - vec2(${MAP_MIN_X.toFixed(4)}, ${MAP_MIN_Z.toFixed(4)})) / ${TEXEL_WORLD.toFixed(4)};
  float h0 = texture(uAttr, t / ${MAP_RES.toFixed(1)}).b;
  Surf s = shadeMesh(vWP, N, vCol, vSurf, vUv, mat, t, h0, length(vWP - CAM));
  float id = mat == 1 ? 2.0 : (mat == 2 || mat == 3 ? 3.0 : (vSurf.z > 0.05 ? 5.0 : 1.0));
  if (mat == 3) s.emis = max(s.emis, 0.30);
  if (uGhost > 0.5) { s.alb = mix(s.alb, vec3(0.55, 0.85, 0.30), 0.6); s.emis = 0.55; id = 2.0; }   // 擺放預覽:均勻的綠色,不用網點
  writeG(s.alb, id, s.N, s.rough, s.emis, s.ao, s.wet, id == 5.0 ? 10.0 : 2.0);
}`;
const SH_VS = VS_HEAD + WIND_GLSL + XF_GLSL + `
layout(location = 0) in vec3 aPos;
layout(location = 3) in vec4 aSurf;
uniform mat4 uLight; uniform float uSway;
void main() {
  vec3 wp = meshWorld(aPos);
  if (uSway > 0.5 && aSurf.z > 0.001) wp += windOffset(wp, aSurf.z);   // T07 掛點:陰影頂點跑同一個風函式
  vec4 p = uLight * vec4(wp, 1.0);
  gl_Position = vec4(p.xyz * 2.0 - 1.0, 1.0);
}`;
export const MESH_PROGRAMS = [['mesh', VS, FS], ['meshShadow', SH_VS, '#version 300 es\nprecision mediump float;\nvoid main() {}']];

export function createMeshes(gl, cam, terrainHeight) {
  const protos = new Map(), bldById = new Map(), rectCache = new Map();
  let protoVao = null, protoBuf = null, decorVao = null, decorBuf = null, decorCount = 0;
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
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 2, gl.SHORT, false, MESH_STRIDE, 24);
    gl.bindVertexArray(null);
    return [vao, buf];
  }
  function init() {
    ready = false;
    [protoVao, protoBuf] = mkVao(); [decorVao, decorBuf] = mkVao();
    decorCount = 0; bldKey = null; decorKeySeen = null;
    protos.clear();
    const models = [...BUILDING_KINDS].map(k => [k, buildModel(k, 0)]).filter(([, m]) => m && m.count);
    let total = 0;
    for (const [, m] of models) total += m.count;
    const buf = new ArrayBuffer(total * MESH_STRIDE), u8 = new Uint8Array(buf);
    let o = 0;
    for (const [k, m] of models) {
      u8.set(new Uint8Array(interleaveMesh(m, k)), o * MESH_STRIDE);
      protos.set(k, { first: o, count: m.count, min: m.min, max: m.max, hull: m.hull, anchors: m.anchors || {}, r: Math.hypot(m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2]) * 0.5 });
      o += m.count;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, protoBuf); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW);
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
      if (kind === 'lantern') lamps.push({ x: d.x + Math.cos(yaw) * 0.5 * k, y: y + 1.5 * k, z: d.z + Math.sin(yaw) * 0.5 * k });
    }
    const bakes = [];
    let total = 0, n = 0;
    for (const items of cells.values()) { const b = bakeStatic(items); if (!b.count) continue; bakes.push(b); total += b.count; n += b.n; }
    const u8 = new Uint8Array(Math.max(1, total) * MESH_STRIDE);
    decorChunks.length = 0;
    let o = 0;
    for (const b of bakes) {
      u8.set(new Uint8Array(interleaveMesh(b)), o * MESH_STRIDE);
      const r = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) * 0.5 + 0.3;
      decorChunks.push({ first: o, count: b.count, x: (b.min[0] + b.max[0]) / 2, y: (b.min[1] + b.max[1]) / 2, z: (b.min[2] + b.max[2]) / 2, r });
      o += b.count;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, decorBuf); gl.bufferData(gl.ARRAY_BUFFER, u8, gl.STATIC_DRAW);
    decorCount = total; stat.decor = n; stat.decorVerts = total;
  }
  function setScene(bKey, bFn, dKey, dFn, worldKey) {
    if (!ready) return;
    if (bKey + '#' + worldKey !== bldKey) {
      bldKey = bKey + '#' + worldKey;
      bldList = (bFn() || []).filter(b => BUILDING_KINDS.has(b.kind)).map(b => ({ ...b, y: terrainHeight(b.x, b.z), s: b.s || 1 }));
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
  // cull(x,y,z,r) → false 就跳過
  function draw(U, cull, withGhost) {
    if (!on || !ready) return 0;
    let n = 0;
    if (decorCount) {
      gl.bindVertexArray(decorVao);
      gl.uniform4f(U.uXf, 0, 0, 0, 1);
      for (let i = 0; i < decorChunks.length; i++) { const c = decorChunks[i]; if (cull && !cull(c.x, c.y, c.z, c.r)) continue; gl.drawArrays(gl.TRIANGLES, c.first, c.count); n++; }
    }
    gl.bindVertexArray(protoVao);
    for (let i = 0; i < bldList.length; i++) {
      const b = bldList[i], P = protos.get(b.kind);
      if (!P || (cull && !cull(b.x, b.y + (P.min[1] + P.max[1]) * 0.5 * b.s, b.z, P.r * b.s * 1.3))) continue;
      gl.uniform4f(U.uXf, b.x, b.y, b.z, b.s);
      gl.drawArrays(gl.TRIANGLES, P.first, P.count); n++;
    }
    if (withGhost && ghost) {
      const P = protos.get(ghost.kind);
      if (P) { gl.uniform1f(U.uGhost, 1); gl.uniform4f(U.uXf, ghost.x, ghost.y, ghost.z, ghost.s); gl.drawArrays(gl.TRIANGLES, P.first, P.count); gl.uniform1f(U.uGhost, 0); n++; }
    }
    gl.bindVertexArray(null);
    return n;
  }
  function meshRect(id) {
    if (!on || !ready) return null;
    if (rectCache.has(id)) return rectCache.get(id);
    const b = bldById.get(id), P = b && protos.get(b.kind);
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
    meshAnchor(id, name) { const b = bldById.get(id), P = b && protos.get(b.kind), a = P && P.anchors[name]; return a ? cam.project3D(b.x + a[0] * b.s, b.y + a[1] * b.s, b.z + a[2] * b.s, true) : null; },
    setGhost(kind, x, z, s = 1) { ghost = on && ready && BUILDING_KINDS.has(kind) ? { kind, x, z, y: terrainHeight(x, z), s } : null; },
    beginFrame() { rectCache.clear(); ghost = null; },
    isDecor: d => on && ready && !!d && MESH_DECOR.has(d.type) && !d.walk && !d.regionSign,
    get live() { return on && ready; }, get ready() { return ready; }, get version() { return version; }, get decorCount() { return decorCount; },
    setOn(v) { on = !!v; version++; return on && ready; },
    lose() { ready = false; },
  };
}
