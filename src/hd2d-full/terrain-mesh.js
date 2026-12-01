// hd2d-full/terrain-mesh.js — 光柵化地形(T02):256×256 世界單位切成 16×16 塊,每塊依距離選 LOD(間距 .125/.25/.5/1/2/4),
// 塊邊有裙邊遮住 LOD 交界的細縫。高度取自 R32F 高度圖(跟 terrainHeight() 同一份資料、同樣的雙線性)。
import { MAP_RES, MAP_WORLD, TEXEL_WORLD, MAP_MIN_X, MAP_MIN_Z } from '../hd2d-webgl2.js';
import { VS_HEAD, FS_HEAD, GOUT_GLSL } from './glsl-common.js';
import { MAT_COMMON, MAT_GROUND } from './glsl-materials.js';
import { mkTex2D } from './glutil.js';

export const CHUNKS = 16, CHUNK_W = MAP_WORLD / CHUNKS;
export const LODS = [0.125, 0.25, 0.5, 1, 2, 4], LOD_HALF = 2;   // LOD_HALF:間距 .5(= 高度圖的格距)那一級
const TEX_PER_CHUNK = CHUNK_W / TEXEL_WORLD;
// 裙邊深度:要蓋得住鄰塊換成別級 LOD 時的高度差(海崖那一格落差可達 25)
export const skirtDepth = (spacing, relief) => 1.0 + spacing * 0.8 + relief;
// 格點對齊高度圖的 texel 中心,間距 0.5 時頂點高度是精確值
const ORG_X = MAP_MIN_X + TEXEL_WORLD * 0.5, ORG_Z = MAP_MIN_Z + TEXEL_WORLD * 0.5;

const HEIGHT_GLSL = `
uniform sampler2D uHeight;
const vec2 MAP_MIN = vec2(${MAP_MIN_X.toFixed(4)}, ${MAP_MIN_Z.toFixed(4)});
const float TEXEL_W = ${TEXEL_WORLD.toFixed(4)};
float rawHeight(vec2 xz) {
  vec2 p = (xz - MAP_MIN) / TEXEL_W - 0.5; ivec2 i = ivec2(floor(p)); vec2 f = p - vec2(i); ivec2 m = ivec2(${MAP_RES - 1});
  float a = texelFetch(uHeight, clamp(i, ivec2(0), m), 0).r, b = texelFetch(uHeight, clamp(i + ivec2(1, 0), ivec2(0), m), 0).r;
  float c = texelFetch(uHeight, clamp(i + ivec2(0, 1), ivec2(0), m), 0).r, d = texelFetch(uHeight, clamp(i + ivec2(1, 1), ivec2(0), m), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}`;
const VS_BODY = `
layout(location = 0) in vec3 aG;      // 塊內座標 0..1, 裙邊旗標
layout(location = 1) in vec4 aI;      // 塊原點 xz, 裙邊深度, LOD 間距
${HEIGHT_GLSL}`;
const VS = VS_HEAD + VS_BODY + `
out vec3 vWP;
void main() {
  vec2 xz = aI.xy + aG.xy * ${CHUNK_W.toFixed(1)};
  float y = rawHeight(xz) - aG.z * aI.z;
  vWP = vec3(xz.x, y, xz.y);
  gl_Position = projectWorld(vWP);
}`;
export const TERRAIN_SHADOW_VS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform mat4 uLight;
` + VS_BODY + `
void main() {
  vec2 xz = aI.xy + aG.xy * ${CHUNK_W.toFixed(1)};
  vec4 p = uLight * vec4(xz.x, rawHeight(xz) - aG.z * aI.z, xz.y, 1.0);
  gl_Position = vec4(p.xyz * 2.0 - 1.0, 1.0);
}`;
const FS = FS_HEAD + GOUT_GLSL + MAT_COMMON + MAT_GROUND + `
in vec3 vWP;
uniform sampler2D uAttr;
void main() {
  vec2 t = (vWP.xz - vec2(${MAP_MIN_X.toFixed(4)}, ${MAP_MIN_Z.toFixed(4)})) / ${TEXEL_WORLD.toFixed(4)};
  vec4 at = texture(uAttr, t / ${MAP_RES.toFixed(1)});
  vec3 N = normalize(vec3(at.x, sqrt(max(0.02, 1.0 - dot(at.xy, at.xy))), at.y));
  Surf s = shadeGround(vWP, N, at.w, t, length(vWP - CAM));
  writeG(s.alb, 0.0, s.N, s.rough, s.emis, s.ao, s.wet, 4.0 + floor(s.micro * 15.0 + 0.5) * 16.0);
}`;
export const TERRAIN_PROGRAMS = [['terrain', VS, FS], ['terrainShadow', TERRAIN_SHADOW_VS, '#version 300 es\nprecision mediump float;\nvoid main() {}']];

// 法線＋環境遮蔽(CPU 烘一次;池塘改變才重烘)
function bakeAttr(H) {
  const R = MAP_RES, out = new Float32Array(R * R * 4);
  const at = (x, z) => H[Math.max(0, Math.min(R - 1, z)) * R + Math.max(0, Math.min(R - 1, x))];
  const dirs = [];
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; for (const r of [2, 5, 11]) dirs.push([Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r), r * TEXEL_WORLD]); }
  for (let z = 0; z < R; z++) for (let x = 0; x < R; x++) {
    const i = z * R + x, h = H[i];
    // Sobel(3×3);高處再混一個半徑 3 的大尺度坡度,遠山才不會看到高度圖的格子
    let nx = ((at(x - 1, z - 1) - at(x + 1, z - 1)) + 2 * (at(x - 1, z) - at(x + 1, z)) + (at(x - 1, z + 1) - at(x + 1, z + 1))) / 4;
    let nz = ((at(x - 1, z - 1) - at(x - 1, z + 1)) + 2 * (at(x, z - 1) - at(x, z + 1)) + (at(x + 1, z - 1) - at(x + 1, z + 1))) / 4;
    const big = Math.max(0, Math.min(0.75, (h - 6) / 8));
    if (big > 0) { nx += ((at(x - 3, z) - at(x + 3, z)) / 3 - nx) * big; nz += ((at(x, z - 3) - at(x, z + 3)) / 3 - nz) * big; }
    const l = Math.hypot(nx, 4 * TEXEL_WORLD * 0.5, nz) || 1;
    let occ = 0;
    if (h > -4) { for (let k = 0; k < dirs.length; k++) { const d = dirs[k], s = (at(x + d[0], z + d[1]) - h) / d[2]; if (s > 0) occ += Math.min(1, s * 0.75); } occ /= dirs.length; }
    const j = i * 4;
    out[j] = nx / l; out[j + 1] = nz / l; out[j + 2] = h; out[j + 3] = Math.max(0.35, 1 - occ * 1.25);
  }
  return out;
}

export function createTerrain(gl) {
  let heightTex = null, attrTex = null, codeTex = null, instBuf = null;
  const lods = [], chunks = [], ring = new Float32Array(CHUNKS * CHUNKS * 4);
  const counts = new Int32Array(LODS.length), starts = new Int32Array(LODS.length);
  const pick = new Int8Array(CHUNKS * CHUNKS);
  let version = 0;

  function buildGrid(spacing) {
    const n = Math.round(CHUNK_W / spacing), v = [], idx = [];
    for (let z = 0; z <= n; z++) for (let x = 0; x <= n; x++) v.push(x / n, z / n, 0);
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) { const a = z * (n + 1) + x, b = a + 1, c = a + n + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const edge = (pts) => {
      const base = v.length / 3;
      for (const [x, z] of pts) v.push(x / n, z / n, 0, x / n, z / n, 1);
      for (let i = 0; i < pts.length - 1; i++) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    };
    const seq = Array.from({ length: n + 1 }, (_, i) => i);
    edge(seq.map(i => [i, 0])); edge(seq.map(i => [i, n])); edge(seq.map(i => [0, i])); edge(seq.map(i => [n, i]));
    const vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    gl.enableVertexAttribArray(1); gl.vertexAttribDivisor(1, 1);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, n: idx.length, spacing };
  }
  function init() {
    instBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, ring.byteLength, gl.DYNAMIC_DRAW);
    lods.length = 0;
    for (const s of LODS) lods.push(buildGrid(s));
    heightTex = attrTex = codeTex = null;
  }
  function upload(world) {
    for (const t of [heightTex, attrTex, codeTex]) if (t) gl.deleteTexture(t);
    const H = world.heights instanceof Float32Array ? world.heights : new Float32Array(world.heights);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    heightTex = mkTex2D(gl, MAP_RES, MAP_RES, gl.R32F, gl.RED, gl.FLOAT, { data: H });
    attrTex = mkTex2D(gl, MAP_RES, MAP_RES, gl.RGBA16F, gl.RGBA, gl.FLOAT, { data: bakeAttr(H), linear: true });
    codeTex = mkTex2D(gl, MAP_RES, MAP_RES, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, { data: world.terrainRGBA });
    chunks.length = 0;
    for (let cz = 0; cz < CHUNKS; cz++) for (let cx = 0; cx < CHUNKS; cx++) {
      let mn = Infinity, mx = -Infinity, twist = 0;   // twist = 一格裡雙線性曲面跟平面差多少;三角形內插的最大誤差 = twist/4(間距 .5)、/16(.25)、/64(.125)
      const x0 = cx * TEX_PER_CHUNK, z0 = cz * TEX_PER_CHUNK;
      for (let z = z0; z <= Math.min(MAP_RES - 1, z0 + TEX_PER_CHUNK); z++) for (let x = x0; x <= Math.min(MAP_RES - 1, x0 + TEX_PER_CHUNK); x++) {
        const h = H[z * MAP_RES + x];
        if (h < mn) mn = h; if (h > mx) mx = h;
        if (x < MAP_RES - 1 && z < MAP_RES - 1 && Math.max(h, H[z * MAP_RES + x + 1], H[(z + 1) * MAP_RES + x], H[(z + 1) * MAP_RES + x + 1]) > 0) { const t = Math.abs(h + H[(z + 1) * MAP_RES + x + 1] - H[z * MAP_RES + x + 1] - H[(z + 1) * MAP_RES + x]); if (t > twist) twist = t; }
      }
      chunks.push({ x: ORG_X + cx * CHUNK_W, z: ORG_Z + cz * CHUNK_W, mn, mx, twist, need: twist <= 0.2 ? LOD_HALF : twist <= 0.8 ? 1 : 0, skip: mx < -5 });
    }
    version++;
  }
  // 選 LOD、視錐剔除,寫實例資料。cull(x,y,z,r) 回傳 false = 不畫
  function fill(lodOf, cull, minLod = LODS.length) {
    counts.fill(0);
    let total = 0;
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      pick[i] = -1;
      if (c.skip) continue;
      const cx = c.x + CHUNK_W / 2, cz = c.z + CHUNK_W / 2, cy = (c.mn + c.mx) / 2, r = Math.hypot(CHUNK_W * 0.71, (c.mx - c.mn) / 2 + 1);
      if (cull && !cull(cx, cy, cz, r)) continue;
      let l = lodOf(cx, cy, cz, r);
      if (l <= LOD_HALF) l = Math.min(l, minLod >= LODS.length ? l : Math.max(c.need, minLod));   // 陡的塊(村莊台基、出村坡道)局部加密,高度誤差 < .05
      pick[i] = l; counts[l]++; total++;
    }
    let o = 0;
    for (let l = 0; l < LODS.length; l++) {
      starts[l] = o;
      for (let i = 0; i < chunks.length; i++) if (pick[i] === l) { const c = chunks[i]; ring[o * 4] = c.x; ring[o * 4 + 1] = c.z; ring[o * 4 + 2] = skirtDepth(LODS[l], c.twist > 0.8 ? c.mx - c.mn : 0); ring[o * 4 + 3] = LODS[l]; o++; }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, ring, gl.STREAM_DRAW, 0, Math.max(4, o * 4));
    return total;
  }
  function drawLods() {
    let d = 0;
    for (let l = 0; l < LODS.length; l++) {
      if (!counts[l]) continue;
      gl.bindVertexArray(lods[l].vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, starts[l] * 16);
      gl.drawElementsInstanced(gl.TRIANGLES, lods[l].n, gl.UNSIGNED_INT, 0, counts[l]);
      d++;
    }
    gl.bindVertexArray(null);
    return d;
  }
  return {
    init, upload, fill, drawLods, chunks, LODS,
    get heightTex() { return heightTex; }, get attrTex() { return attrTex; }, get codeTex() { return codeTex; }, get version() { return version; },
  };
}
