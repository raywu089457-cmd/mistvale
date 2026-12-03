// hd2d-full/sprites.js — Canvas2D 相容的繪圖介面 → 四條清單:
//   lit  受光 sprite(角色/魔物/立牌),進 G-Buffer,直立平面深度(T03/T04)
//   fx   半透明「景深前」(煙、霧、打擊特效),軟粒子深度淡出(T14)
//   late 半透明「景深後」(光暈、技能高光、殘影)(T12)
//   ui   血條、圈、覆蓋層:所有後處理之後,輸出解析度直接畫
// 呼叫端用 setLayer('sprite'|'fx'|'late'|'ui') 標記;沒標記的依圖元判斷(描邊=圈→ui、實心橢圓=接觸陰影→fx)。
import { WORLD_TO_LOGICAL, TAU } from '../hd2d-webgl2.js';
import { parseColorForGL } from '../gl-renderer.js';
import { VS_HEAD, FS_HEAD, GOUT_GLSL, SHARP_GLSL } from './glsl-common.js';
import { bindTex } from './glutil.js';
import { MAT_SPRITE } from './glsl-materials.js';
import { fxPass } from './fx-table.js';
import { buildSpriteNormal } from './sprite-normals.js';

export const SPRITE_FL = 24;
export const LIT_UNITS = 7;
const F_WORLD = 1, F_GROUND = 2, F_ADD = 4, F_LIT = 8, F_NTEX = 16;

const VS = VS_HEAD + `
layout(location = 0) in vec4 a0; layout(location = 1) in vec4 a1; layout(location = 2) in vec4 a2;
layout(location = 3) in vec4 a3; layout(location = 4) in vec4 a4; layout(location = 5) in vec4 a5;
uniform vec2 uOut;   // 裝置像素尺寸(ctx 座標的單位)
out vec2 vUv; out vec2 vC; out vec4 vCol; flat out vec4 vRect; flat out vec3 vA; flat out vec4 vP; flat out ivec3 vI; flat out vec4 vAxis;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  if (a1.z > 0.5 && a1.z < 1.5 && gl_VertexID == 3) c = vec2(0.0, 1.0);
  vec2 p = a1.xy + a0.xy * c.x + a0.zw * c.y;
  vC = c; vUv = mix(a2.xy, a2.zw, c); vRect = vec4(min(a2.xy, a2.zw), max(a2.xy, a2.zw));
  vCol = a3; vA = a4.xyz; vP = vec4(a5.xy, a4.w, 0.0);
  vI = ivec3(int(a1.z + 0.5), int(a1.w + 0.5), int(a5.z + 0.5));
  vec2 su = a0.xy, sv = a0.zw; float lu = length(su), lv = length(sv);
  vAxis = vec4(lu > 1e-4 ? su / lu : vec2(1, 0), lv > 1e-4 ? sv / lv : vec2(0, 1)) * vec4(vec2(a2.z < a2.x ? -1.0 : 1.0), vec2(a2.w < a2.y ? -1.0 : 1.0));
  gl_Position = vec4(p.x / uOut.x * 2.0 - 1.0, 1.0 - p.y / uOut.y * 2.0, 0.0, 1.0);
}`;
const FS_IN = `
in vec2 vUv; in vec2 vC; in vec4 vCol; flat in vec4 vRect; flat in vec3 vA; flat in vec4 vP; flat in ivec3 vI; flat in vec4 vAxis;
uniform vec2 uInv; uniform vec3 uPlaneN;
// T04:直立平面(只繞 Y 朝鏡頭)。腳底以下的像素改用地面平面的深度,所以不會切進地裡;俯角很大時平面微微後仰。
float planeVz(vec3 ray) {
  float g = ray.y < -1e-4 ? (vA.y - CAM.y) / ray.y : 1e6;
  if ((vI.z & ${F_GROUND}) != 0) return clamp(g, vP.x * 0.5, vP.x * 2.0);
  float dn = dot(ray, uPlaneN), v = dn < -1e-3 ? dot(vA - CAM, uPlaneN) / dn : vP.x;
  return clamp(min(v, g), vP.x * 0.4, vP.x * 2.5);
}`;
const samplerGlsl = (name, fn, n, body) => `uniform sampler2D ${name}[${n}];\nvec4 ${fn}(int u, vec2 uv) {\n${Array.from({ length: n }, (_, i) => `  ${i === n - 1 ? 'return' : `if (u == ${i}) return`} ${body(`${name}[${i}]`)};`).join('\n')}\n}\n`;
const SPR_SAMPLE = `
vec4 sprTex(sampler2D t, vec2 uv) {   // 銳利雙線性,夾在來源格子裡,不會取到隔壁格
  vec2 size = vec2(textureSize(t, 0)), h = 0.5 / size;
  vec2 lo = vRect.xy + h, hi = vRect.zw - h, dx = dFdx(uv), dy = dFdy(uv);
  if (max(length(dx * size), length(dy * size)) < 1.3) return textureLod(t, clamp(sharpUv(uv, size), lo, hi), 0.0);
  // 縮小時(手機低檔、拉遠)用旋轉網格四點平均,像素角色不會碎掉
  return (textureLod(t, clamp(uv + dx * 0.125 + dy * 0.375, lo, hi), 0.0) + textureLod(t, clamp(uv - dx * 0.125 - dy * 0.375, lo, hi), 0.0)
        + textureLod(t, clamp(uv + dx * 0.375 - dy * 0.125, lo, hi), 0.0) + textureLod(t, clamp(uv - dx * 0.375 + dy * 0.125, lo, hi), 0.0)) * 0.25;
}`;
const LIT_FS = FS_HEAD + GOUT_GLSL + SHARP_GLSL + MAT_SPRITE + FS_IN + SPR_SAMPLE
  + samplerGlsl('uTex', 'tex', LIT_UNITS, s => `sprTex(${s}, uv)`)
  + samplerGlsl('uTex2', 'raw', LIT_UNITS, s => `textureLod(${s}, uv, 0.0)`).replace(/uniform sampler2D uTex2\[\d+\];\n/, '').replace(/uTex2/g, 'uTex')
  + samplerGlsl('uNrm', 'nrm', LIT_UNITS, s => `sprTex(${s}, uv)`)
  + `vec2 tsize(int u) { ${Array.from({ length: LIT_UNITS }, (_, i) => `if (u == ${i}) return vec2(textureSize(uTex[${i}], 0));`).join(' ')} return vec2(64.0); }
uniform float uNorm;   // 法線強度(T31 掛點)
void main() {
  vec4 c = (vI.x == 0 ? tex(vI.y, vUv) : vec4(1.0)) * vCol;
  if (c.a < 0.5) discard;
  vec3 alb = c.rgb / c.a;                       // 先除回 alpha 再寫 G-Buffer
  vec2 uv = gl_FragCoord.xy * uInv; vec3 ray = viewRay(uv);
  float vz = max(planeVz(ray) - 0.25 - vP.z, NEAR_Z * 1.01);
  vec3 n = vec3(0.0, 0.0, 1.0);
  if (vI.x == 0) {
    if ((vI.z & ${F_NTEX}) != 0) { n = nrm(vI.y, vUv).xyz * 2.0 - 1.0; n.y = -n.y; }
    else {
      vec2 ts = tsize(vI.y), px = 1.0 / ts, lo = vRect.xy + px * 0.5, hi = vRect.zw - px * 0.5;
      float wd = clamp((vRect.w - vRect.y) * ts.y * 0.035, 2.0, 7.0);
      vec4 L = raw(vI.y, clamp(vUv - vec2(px.x, 0.0), lo, hi)), R = raw(vI.y, clamp(vUv + vec2(px.x, 0.0), lo, hi));
      vec4 U = raw(vI.y, clamp(vUv - vec2(0.0, px.y), lo, hi)), D = raw(vI.y, clamp(vUv + vec2(0.0, px.y), lo, hi));
      vec2 wa = vec2(raw(vI.y, clamp(vUv - vec2(px.x * wd, 0.0), lo, hi)).a - raw(vI.y, clamp(vUv + vec2(px.x * wd, 0.0), lo, hi)).a,
                     raw(vI.y, clamp(vUv - vec2(0.0, px.y * wd), lo, hi)).a - raw(vI.y, clamp(vUv + vec2(0.0, px.y * wd), lo, hi)).a);
      const vec3 LW = vec3(0.30, 0.59, 0.11);
      n = gradNormal(wa, vec2(L.a - R.a, U.a - D.a), vec2(dot(L.rgb, LW) - dot(R.rgb, LW), dot(U.rgb, LW) - dot(D.rgb, LW)));
    }
    n.xy *= uNorm;
  }
  vec2 s = vAxis.xy * n.x + vAxis.zw * n.y;     // 貼圖軸 → 畫面軸(翻面、旋轉都對)
  vec3 Fw = normalize(vec3(uCamB.x, 0.28 * length(uCamB.xz), uCamB.z)), Up = normalize(vec3(0, 1, 0) - Fw * Fw.y);
  vec3 N = normalize(uCamR.xyz * s.x - Up * s.y + Fw * max(n.z, 0.15));
  writeG(pow(max(alb, 0.0), vec3(2.2)), 4.0, N, 0.82, 0.0, 1.0, 0.0, 1.0);
  gl_FragDepth = clamp(vzToDepth(vz), 0.0, 0.99999);
}`;
const FWD_UNITS = 12;
const FWD_FS = FS_HEAD + SHARP_GLSL + FS_IN + SPR_SAMPLE + samplerGlsl('uTex', 'tex', FWD_UNITS, s => `sprTex(${s}, uv)`) + `
out vec4 o; uniform sampler2D uDepth; uniform sampler2D uG2; uniform int uUi; uniform vec2 uGainP;   // gain: 一般, 加亮
void main() {
  vec4 c = vCol;
  if (vI.x == 0) c *= tex(vI.y, vUv);
  else if (vI.x == 2) c *= smoothstep(1.0, 0.25, length(vC * 2.0 - 1.0));      // 柔邊橢圓(接觸陰影)
  if (c.a < 0.003 && max(c.r, max(c.g, c.b)) < 0.003) discard;
  float k = 1.0;
  if ((vI.z & ${F_WORLD}) != 0) {
    vec2 uv = gl_FragCoord.xy * uInv; float d = textureLod(uDepth, uv, 0.0).r;
    float vz = planeVz(viewRay(uv)) - 0.25, sv = d >= 1.0 ? 1e6 : depthToVz(d);
    bool spr = (int(textureLod(uG2, uv, 0.0).a * 255.0 + 0.5) & 1) != 0;
    if (uUi == 1) k = (vI.z & ${F_GROUND}) != 0 ? step(vz, sv + (spr ? 0.0 : 0.8)) : (spr ? 1.0 : step(vz, sv + vP.y));   // 地上的圈:身後那半被角色遮住
    else k = clamp((sv + vP.y + (spr ? 0.6 : 0.0) - vz) / 0.55 + 0.5, 0.0, 1.0);   // T14 軟粒子
    if ((vI.z & ${F_GROUND}) != 0) k *= spr ? 0.0 : 1.0;
  }
  bool add = (vI.z & ${F_ADD}) != 0;
  if (uUi == 1) { o = vec4(c.rgb, add ? 0.0 : c.a) * k; return; }
  float a = max(c.a, 1e-4); vec3 lin = pow(max(c.rgb / a, 0.0), vec3(2.2));
  if ((vI.z & ${F_LIT}) != 0) lin *= uAmbSky.rgb * 0.60 + uAmbGnd.rgb * 0.30 + uFill.rgb * 0.8 + uSunCol.rgb * 0.40;
  else if ((vI.z & ${F_GROUND}) != 0) lin *= uAmbSky.rgb * 0.6;
  else lin *= add ? uGainP.y : uGainP.x;
  o = vec4(lin * c.a, add ? 0.0 : c.a) * k;
}`;
const DECAL_VS = VS_HEAD + `
uniform vec4 uRectNdc;
void main() {
  float x = ((gl_VertexID & 1) == 0) ? uRectNdc.x : uRectNdc.z;
  float y = ((gl_VertexID >> 1) == 0) ? uRectNdc.y : uRectNdc.w;
  gl_Position = vec4(x, y, 0.0, 1.0);
}`;
const DECAL_FS = FS_HEAD + SHARP_GLSL + `
uniform sampler2D uDecalTex;
uniform sampler2D uDepth;
uniform sampler2D uG2;
uniform vec2 uInv;
uniform vec3 uCenter;
uniform vec4 uOriginSize; // (ox, oy, texW, texH)
uniform vec4 uBox;        // (x0, y0, x1+1, y1+1)
uniform vec4 uParams;     // (pxPerWorld, alpha, floorSquash, maxHeightFade)
uniform float uGain;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy * uInv;
  float d = textureLod(uDepth, uv, 0.0).r;
  if (d >= 1.0) discard;
  int flags = int(textureLod(uG2, uv, 0.0).a * 255.0 + 0.5);
  // 只貼在真實 3D 地形(flag 4)：自動避開 3D 建築/樹木(flag 2)與英雄/魔物(flag 1)
  if ((flags & 4) == 0) discard;
  float vz = depthToVz(d);
  vec3 wp = worldAt(uv, vz);
  if (wp.y <= 0.04) discard;
  vec2 dXZ = wp.xz - uCenter.xz;
  float dy = wp.y - uCenter.y;
  float hFade = 1.0 - smoothstep(3.8, uParams.w, abs(dy));
  if (hFade <= 0.004) discard;
  vec2 backXZ = normalize(vec2(uCamB.x, uCamB.z));
  float localRight = dot(dXZ, uCamR.xz);
  float localFront = dot(dXZ, backXZ);
  vec2 texPx = uOriginSize.xy + vec2(localRight * uParams.x, localFront * uParams.x * uParams.z);
  if (texPx.x < uBox.x || texPx.x > uBox.z || texPx.y < uBox.y || texPx.y > uBox.w) discard;
  vec2 sz = uOriginSize.zw, tuv = texPx / sz;
  vec2 lo = (uBox.xy + 0.5) / sz, hi = (uBox.zw - 0.5) / sz;
  vec4 c = textureLod(uDecalTex, clamp(sharpUv(tuv, sz), lo, hi), 0.0);
  float a = c.a * uParams.y * hFade;
  if (a < 0.004) discard;
  vec3 lin = pow(max(c.rgb / max(c.a, 1e-4), 0.0), vec3(2.2)) * uGain;
  o = vec4(lin * a, a);
}`;
const DEPTH_FX_VS = VS_HEAD + `
uniform vec4 uRectCss;
uniform vec4 uUV;
out vec2 vUv;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 p = uRectCss.xy + uRectCss.zw * q;
  gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
  vUv = mix(uUV.xy, uUV.zw, q);
}`;
const DEPTH_FX_FS = FS_HEAD + SHARP_GLSL + `
uniform sampler2D uTex;
uniform sampler2D uDepthMap;
uniform sampler2D uDepth;
uniform sampler2D uG2;
uniform vec2 uInv;
uniform vec4 uRectUv;    // (u0, v0, u1, v1)
uniform vec4 uDepthInfo; // (centerViewZ, depthTol, gain, alpha)
in vec2 vUv;
out vec4 o;
void main() {
  vec2 sz = vec2(textureSize(uTex, 0)), h = 0.5 / sz;
  vec4 c = textureLod(uTex, clamp(sharpUv(vUv, sz), uRectUv.xy + h, uRectUv.zw - h), 0.0) * uDepthInfo.w;
  if (c.a < 0.004) discard;
  float dRaw = textureLod(uDepthMap, vUv, 0.0).r;
  float dvz = (dRaw > 0.002) ? ((dRaw * 255.0 - 128.0) / 20.0) : 0.0;
  float vz = max(NEAR_Z, uDepthInfo.x + dvz) - 0.25;
  vec2 uv = gl_FragCoord.xy * uInv;
  float d = textureLod(uDepth, uv, 0.0).r;
  float sv = d >= 1.0 ? 1e6 : depthToVz(d);
  bool spr = (int(textureLod(uG2, uv, 0.0).a * 255.0 + 0.5) & 1) != 0;
  float k = clamp((sv + (spr ? 0.22 : uDepthInfo.y) - vz) / 0.55 + 0.5, 0.0, 1.0);
  if (k <= 0.003) discard;
  vec3 lin = pow(max(c.rgb / max(c.a, 1e-4), 0.0), vec3(2.2)) * uDepthInfo.z;
  o = vec4(lin * c.a, c.a) * k;
}`;
export const SPRITE_PROGRAMS = [['spriteLit', VS, LIT_FS], ['spriteFwd', VS, FWD_FS], ['spriteDecal', DECAL_VS, DECAL_FS], ['spriteDepthFx', DEPTH_FX_VS, DEPTH_FX_FS]];

export function createSprites(gl, cam, terrainHeight, { budgetMB = 256, onProxy = () => {} } = {}) {
  let MAXT = 4096, lost = false, W = 800, H = 500, texMap = new WeakMap(), rgbaTexMap = new WeakMap(), depthTexMap = new WeakMap(), bytes = 0, frame = 0, uploads = 0, draws = 0, inst = 0, stamp = 1;
  const reg = new Set(), BUDGET = budgetMB * 1048576, uns = {}, miss = k => { uns[k] = (uns[k] || 0) + 1; };
  let vao = null, buf = null, white = null, whiteTex = null, blackTex = null, normalsOn = true, normalMs = 0, nrmCells = 0;
  const mkList = n => ({ f: new Float32Array(SPRITE_FL * n), t: [], n: 0 });
  const lists = { lit: mkList(2048), fx: mkList(1024), late: mkList(512), ui: mkList(512) };
  const decals = [], depthFxList = [];
  let lastDecalN = 0, lastDepthFxN = 0;
  let layer = 'sprite', tagLayer = null;
  // 目前的深度標籤
  let vzT = 1, tolT = 1.2, world = 0, ax = 0, ay = 0, az = 0, order = 0;
  const degen = { sprites: 0, last: null, shadows: 0, lastShadow: null, shadowsClipped: 0, shadowsSkipped: 0 };

  function init() {
    MAXT = gl.getParameter(gl.MAX_TEXTURE_SIZE) | 0;
    texMap = new WeakMap(); rgbaTexMap = new WeakMap(); depthTexMap = new WeakMap(); reg.clear(); bytes = 0; lost = false;
    vao = gl.createVertexArray(); buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (let i = 0; i < 6; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, SPRITE_FL * 4, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    whiteTex = mkTex(new Uint8Array([255, 255, 255, 255]), 0, 0, 1, 1, 1, 1, false);
    blackTex = mkTex(new Uint8Array([128, 128, 255, 255]), 0, 0, 1, 1, 1, 1, false);
    white = { tex: whiteTex, w: 1, h: 1, used: 0, stamp: 0, unit: 0, nrm: null };
  }
  function mkTex(src, x, y, w, h, fw, fh, repeat, premult = true) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premult && !(src instanceof Uint8Array)); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (src instanceof Uint8Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else if (x || y || w !== fw || h !== fh) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(src, x, y, w, h, 0, 0, w, h);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      c.width = c.height = 0;
    } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    uploads++;
    return t;
  }
  const srcSize = s => [s.naturalWidth ?? s.width ?? 0, s.naturalHeight ?? s.height ?? 0];
  function entry(src) {
    if (!src || lost || src.complete === false) return null;
    const [w, h] = srcSize(src);
    if (!(w > 0 && h > 0)) return null;
    let e = texMap.get(src);
    if (e && !e.dead && e.w === w && e.h === h) {
      if (e.stale) {   // 內容變了(即時特效每幀重畫):同尺寸直接重傳,不重建貼圖
        e.stale = false; e.box = null; e.reup++;
        if (e.tiles) { free(e); e = null; } else {
          dropNormal(e);
          gl.bindTexture(gl.TEXTURE_2D, e.tex);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          try { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src); uploads++; } catch { free(e); e = null; }
        }
      }
      if (e) { e.used = frame; return e; }
    }
    if (e) free(e);
    e = { w, h, used: frame, bytes: w * h * 4, tex: null, tiles: null, dead: false, stamp: 0, unit: 0, nrm: null, cells: null, reup: 0, box: null, stale: false };
    try {
      if (w <= MAXT && h <= MAXT) e.tex = mkTex(src, 0, 0, w, h, w, h, false);
      else {
        e.tiles = [];
        const TS = Math.min(MAXT, 4096);
        for (let y = 0; y < h; y += TS) for (let x = 0; x < w; x += TS) {
          const tw = Math.min(TS, w - x), th = Math.min(TS, h - y);
          e.tiles.push({ x, y, w: tw, h: th, used: frame, stamp: 0, unit: 0, nrm: null, tex: mkTex(src, x, y, tw, th, w, h, false) });
        }
      }
    } catch (err) { miss('upload:' + (err?.name || 'error')); return null; }
    texMap.set(src, e); reg.add(e); bytes += e.bytes;
    return e;
  }
  // T03:法線圖(sprite-normals.js)。以「畫到的來源格子」為單位,按毫秒預算分批算;沒算好的格子由著色器用梯度即時算。
  // 一直重傳的圖(即時特效)跟太大的格子不算。
  let hasN = false, nCv = null, nCx = null, cellHint = null;
  const N_MAX = 384;
  function dropNormal(e) { if (!e.nrm) return; gl.deleteTexture(e.nrm); e.nrm = null; e.cells = null; e.bytes -= e.w * e.h * 4; bytes -= e.w * e.h * 4; }
  function cellNormal(e, img, sx, sy, sw, sh) {
    if (cellHint) [sx, sy, sw, sh] = cellHint;
    sx = Math.round(sx); sy = Math.round(sy); sw = Math.round(sw); sh = Math.round(sh);
    const k = sy * 16384 + sx;
    if (e.cells?.has(k)) return true;
    if (normalMs <= 0 || e.reup > 3 || sw > N_MAX || sh > N_MAX || sw < 4 || sh < 4 || sx < 0 || sy < 0 || sx + sw > e.w || sy + sh > e.h || e.w * e.h > 4096 * 2048) return false;
    const t0 = performance.now();
    try {
      if (!nCv) { nCv = document.createElement('canvas'); nCx = nCv.getContext('2d', { willReadFrequently: true }); }
      if (nCv.width < sw) nCv.width = sw; if (nCv.height < sh) nCv.height = sh;
      nCx.clearRect(0, 0, sw, sh); nCx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      const nrm = buildSpriteNormal(nCx.getImageData(0, 0, sw, sh).data, sw, sh, { strength: 1 });
      if (!e.nrm) {
        e.nrm = mkTex(new Uint8Array(e.w * e.h * 4).fill(128), 0, 0, e.w, e.h, e.w, e.h, false, false); e.cells = new Set();
        e.bytes += e.w * e.h * 4; bytes += e.w * e.h * 4;
      }
      gl.bindTexture(gl.TEXTURE_2D, e.nrm);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, sx, sy, sw, sh, gl.RGBA, gl.UNSIGNED_BYTE, nrm);
      e.cells.add(k); nrmCells++;
    } catch (err) { e.reup = 99; miss('normal:' + (err?.name || 'error')); return false; }
    normalMs -= performance.now() - t0;
    return true;
  }
  function free(e) {
    if (e.dead) return;
    e.dead = true;
    if (e.tex) gl.deleteTexture(e.tex);
    if (e.nrm) gl.deleteTexture(e.nrm);
    if (e.tiles) for (const t of e.tiles) gl.deleteTexture(t.tex);
    reg.delete(e); bytes -= e.bytes;
  }
  function ensureRgbaTex(src, rgbaU8, w, h, gen, dirtyRect) {
    let rec = rgbaTexMap.get(src);
    if (!rec) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      rec = { tex, w: 0, h: 0, gen: -1, bytes: 0 };
      rgbaTexMap.set(src, rec);
    }
    if (rec.gen !== gen || rec.w !== w || rec.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, rec.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      if (rec.w === w && rec.h === h) {
        if (dirtyRect && dirtyRect.x1 >= dirtyRect.x0 && dirtyRect.y1 >= dirtyRect.y0) {
          const x0 = Math.max(0, dirtyRect.x0 | 0), y0 = Math.max(0, dirtyRect.y0 | 0);
          const x1 = Math.min(w - 1, dirtyRect.x1 | 0), y1 = Math.min(h - 1, dirtyRect.y1 | 0);
          const rw = x1 - x0 + 1, rh = y1 - y0 + 1;
          if (rw === w && rh === h) {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaU8);
          } else {
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, w);
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, rw, rh, gl.RGBA, gl.UNSIGNED_BYTE, rgbaU8);
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
          }
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaU8);
        }
      } else {
        bytes += w * h * 4 - rec.bytes;
        rec.bytes = w * h * 4;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgbaU8);
        rec.w = w; rec.h = h;
      }
      rec.gen = gen; uploads++;
    }
    return rec;
  }
  function ensureDepthTex(src, depthBytes, w, h, gen, dirtyRect) {
    let rec = depthTexMap.get(src);
    if (!rec) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      rec = { tex, w: 0, h: 0, gen: -1, bytes: 0 };
      depthTexMap.set(src, rec);
    }
    if (rec.gen !== gen || rec.w !== w || rec.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, rec.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (rec.w === w && rec.h === h) {
        if (dirtyRect && dirtyRect.x1 >= dirtyRect.x0 && dirtyRect.y1 >= dirtyRect.y0) {
          const x0 = Math.max(0, dirtyRect.x0 | 0), y0 = Math.max(0, dirtyRect.y0 | 0);
          const x1 = Math.min(w - 1, dirtyRect.x1 | 0), y1 = Math.min(h - 1, dirtyRect.y1 | 0);
          const rw = x1 - x0 + 1, rh = y1 - y0 + 1;
          if (rw === w && rh === h) {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.UNSIGNED_BYTE, depthBytes);
          } else {
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, w);
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, rw, rh, gl.RED, gl.UNSIGNED_BYTE, depthBytes);
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
          }
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.UNSIGNED_BYTE, depthBytes);
        }
      } else {
        bytes += w * h - rec.bytes;
        rec.bytes = w * h;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, depthBytes);
        rec.w = w; rec.h = h;
      }
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      rec.gen = gen; uploads++;
    }
    return rec.tex;
  }
  function invalidate(src) { const e = src && texMap.get(src); if (e) e.stale = true; }
  function release(src) {
    const e = src && texMap.get(src);
    if (e) { free(e); texMap.delete(src); }
    const rr = src && rgbaTexMap.get(src);
    if (rr) { if (rr.tex) gl.deleteTexture(rr.tex); bytes -= rr.bytes || 0; rgbaTexMap.delete(src); }
    const dr = src && depthTexMap.get(src);
    if (dr) { if (dr.tex) gl.deleteTexture(dr.tex); bytes -= dr.bytes || 0; depthTexMap.delete(src); }
  }
  function evict() {
    if (frame % 60 === 0) for (const e of reg) if (e.stale && frame - e.used > 60) free(e);
    if (bytes <= BUDGET || frame % 30) return;
    const old = [...reg].filter(e => frame - e.used > 90).sort((a, b) => a.used - b.used);
    for (const e of old) { if (bytes <= BUDGET * 0.8) break; free(e); }
  }

  function begin(w, h) {
    W = w; H = h; frame++; draws = inst = 0; layer = 'sprite'; tagLayer = null; world = 0; order = 0; normalMs = 2.5; boxBudget = 10;
    for (const k in lists) { lists[k].n = 0; lists[k].t.length = 0; }
    decals.length = 0; depthFxList.length = 0;
  }

  function makeFloorProject(cx, cz, pxPerWorld, artScale) {
    if (lost || !Number.isFinite(cx) || !Number.isFinite(cz) || !(pxPerWorld > 0) || !(artScale > 0)) return null;
    const cy0 = terrainHeight(cx, cz);
    const p0 = cam.project3D(cx, cy0, cz, true);
    if (p0.behind) return null;
    const k = artScale * p0.s;
    if (!(k > 1e-4)) return null;
    const invK = 1 / k, invPpw = 1 / pxPerWorld;
    const rx = cam.right[0], rz = cam.right[2], bx = cam.toCam[0], bz = cam.toCam[1];
    const p0x = p0.x, p0y = p0.y, p0vz = p0.vz;
    return (fx, fz) => {
      const wr = fx * invPpw, wf = fz * invPpw;
      const wx = cx + rx * wr + bx * wf, wz = cz + rz * wr + bz * wf;
      const wy = terrainHeight(wx, wz);
      if (wy <= 0.05 || Math.abs(wy - cy0) > 4.8) return null;
      const pr = cam.project3D(wx, wy, wz, true);
      if (pr.behind) return null;
      return { x: (pr.x - p0x) * invK, y: (pr.y - p0y) * invK, dvz: pr.vz - p0vz };
    };
  }
  function shiftFloorXZ(wx, wz, fx, fz, pxPerWorld) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || !(pxPerWorld > 0)) return { x: wx, z: wz };
    const inv = 1 / pxPerWorld;
    return {
      x: wx + cam.right[0] * (fx * inv) + cam.toCam[0] * (fz * inv),
      z: wz + cam.right[2] * (fx * inv) + cam.toCam[1] * (fz * inv),
    };
  }
  function camSig() {
    return cam.pitch().toFixed(2);
  }
  function drawGroundDecal3D(img, wx, wz, ox, oy, bb, pxPerWorld, alpha = 1, raw = null) {
    if (!img || lost || !bb || !(pxPerWorld > 0) || !(alpha > 0)) return false;
    const cy = terrainHeight(wx, wz);
    const rMin = (bb.x0 - ox - 1) / pxPerWorld, rMax = (bb.x1 - ox + 2) / pxPerWorld;
    const fMin = ((bb.y0 - oy - 1) * 2) / pxPerWorld, fMax = ((bb.y1 - oy + 2) * 2) / pxPerWorld;
    const rx = cam.right[0], rz = cam.right[2], bx = cam.toCam[0], bz = cam.toCam[1];
    let minH = cy, maxH = cy;
    for (let j = 0; j < 5; j++) {
      const f = fMin + (fMax - fMin) * (j / 4);
      for (let i = 0; i < 5; i++) {
        const r = rMin + (rMax - rMin) * (i / 4);
        const h = terrainHeight(wx + rx * r + bx * f, wz + rz * r + bz * f);
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
    }
    minH = Math.max(0, minH - 0.5); maxH = maxH + 0.5;
    let sx0 = Infinity, sy0 = Infinity, sx1 = -Infinity, sy1 = -Infinity;
    let anyBehind = false, behindCnt = 0;
    for (let cr = 0; cr < 2; cr++) {
      const r = cr ? rMax : rMin;
      for (let cf = 0; cf < 2; cf++) {
        const f = cf ? fMax : fMin;
        const px = wx + rx * r + bx * f, pz = wz + rz * r + bz * f;
        for (let ch = 0; ch < 2; ch++) {
          const pr = cam.project3D(px, ch ? maxH : minH, pz, true);
          if (pr.behind) { anyBehind = true; behindCnt++; continue; }
          if (pr.x < sx0) sx0 = pr.x;
          if (pr.x > sx1) sx1 = pr.x;
          if (pr.y < sy0) sy0 = pr.y;
          if (pr.y > sy1) sy1 = pr.y;
        }
      }
    }
    if (behindCnt >= 8) return false;
    let nx0, ny0, nx1, ny1;
    if (anyBehind) { nx0 = -1; ny0 = -1; nx1 = 1; ny1 = 1; }
    else {
      const pad = 6, x0 = Math.max(0, sx0 - pad), x1 = Math.min(cam.cssW, sx1 + pad);
      const y0 = Math.max(0, sy0 - pad), y1 = Math.min(cam.cssH, sy1 + pad);
      if (x1 <= x0 || y1 <= y0) return false;
      nx0 = (x0 / cam.cssW) * 2 - 1; nx1 = (x1 / cam.cssW) * 2 - 1;
      ny0 = 1 - (y1 / cam.cssH) * 2; ny1 = 1 - (y0 / cam.cssH) * 2;
    }
    const e = raw?.bytes ? ensureRgbaTex(img, raw.bytes, raw.w, raw.h, raw.gen, raw.dirty) : entry(img);
    if (!e || e.tiles) return false;
    decals.push({ e, wx, wy: cy, wz, ox, oy, bx0: bb.x0, by0: bb.y0, bx1: bb.x1 + 1, by1: bb.y1 + 1, pxPerWorld, alpha, nx0, ny0, nx1, ny1 });
    return true;
  }
  function drawDepthSprite3D(img, depthBytes, w, h, depthGen, sx, sy, sw, sh, dxCss, dyCss, dwCss, dhCss, centerViewZ, depthTol = 1.05, alpha = 1, raw = null) {
    if (!img || !depthBytes || lost || !(sw > 0 && sh > 0 && dwCss > 0 && dhCss > 0) || !(alpha > 0)) return false;
    if (dxCss + dwCss < -4 || dxCss > cam.cssW + 4 || dyCss + dhCss < -4 || dyCss > cam.cssH + 4) return false;
    const e = raw?.bytes ? ensureRgbaTex(img, raw.bytes, raw.w, raw.h, raw.gen, raw.dirty) : entry(img);
    if (!e || e.tiles) return false;
    const depthTex = ensureDepthTex(img, depthBytes, w, h, depthGen, raw?.dirty || null);
    depthFxList.push({
      e, depthTex, dxCss, dyCss, dwCss, dhCss,
      u0: sx / e.w, v0: sy / e.h, u1: (sx + sw) / e.w, v1: (sy + sh) / e.h,
      vz: Math.max(0.25, centerViewZ || 1), depthTol, alpha,
    });
    return true;
  }
  function drawDecals(prog, emptyVao, invW, invH, gain, bindExtra) {
    lastDecalN = decals.length;
    if (!decals.length) return;
    gl.useProgram(prog.p);
    gl.bindVertexArray(emptyVao);
    gl.uniform2f(prog.u.uInv, invW, invH);
    gl.uniform1f(prog.u.uGain, gain);
    bindExtra(prog.u);
    for (const d of decals) {
      gl.uniform4f(prog.u.uRectNdc, d.nx0, d.ny0, d.nx1, d.ny1);
      gl.uniform3f(prog.u.uCenter, d.wx, d.wy, d.wz);
      gl.uniform4f(prog.u.uOriginSize, d.ox, d.oy, d.e.w, d.e.h);
      gl.uniform4f(prog.u.uBox, d.bx0, d.by0, d.bx1, d.by1);
      gl.uniform4f(prog.u.uParams, d.pxPerWorld, d.alpha, 0.5, 5.4);
      bindTex(gl, prog, 'uDecalTex', d.e.tex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      draws++; inst++;
    }
    gl.bindVertexArray(null);
  }
  function drawDepthFx(prog, emptyVao, invW, invH, gain, bindExtra) {
    lastDepthFxN = depthFxList.length;
    if (!depthFxList.length) return;
    gl.useProgram(prog.p);
    gl.bindVertexArray(emptyVao);
    gl.uniform2f(prog.u.uInv, invW, invH);
    bindExtra(prog.u);
    for (const d of depthFxList) {
      gl.uniform4f(prog.u.uRectCss, d.dxCss, d.dyCss, d.dwCss, d.dhCss);
      gl.uniform4f(prog.u.uUV, d.u0, d.v0, d.u1, d.v1);
      gl.uniform4f(prog.u.uRectUv, d.u0, d.v0, d.u1, d.v1);
      gl.uniform4f(prog.u.uDepthInfo, d.vz, d.depthTol, gain, d.alpha);
      bindTex(gl, prog, 'uTex', d.e.tex);
      bindTex(gl, prog, 'uDepthMap', d.depthTex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      draws++; inst++;
    }
    gl.bindVertexArray(null);
  }
  function setEntity3D(wx, wz, liftLogical = 0, tol = 0.85) {
    const wy = terrainHeight(wx, wz) + (liftLogical * 8) / WORLD_TO_LOGICAL, pr = cam.project3D(wx, wy, wz, true);
    ax = wx; ay = wy; az = wz; vzT = Math.max(0.1, pr.vz); tolT = tol; world = 1; order = 0;
    return pr;
  }
  const setOverlay2D = () => { world = 0; };
  const getDepthTag = () => ({ vz: vzT, tol: tolT, w: world, m: 0, ax, ay, az, o: order, layer });
  function restoreDepthTag(t) { if (!t) return; vzT = t.vz; tolT = t.tol; world = t.w; ax = t.ax; ay = t.ay; az = t.az; order = t.o || 0; }

  // kind: 'img' 圖 | 'rect' 實心矩形 | 'fill' 路徑填色 | 'stroke' 描邊 | 'soft' 柔邊橢圓
  function route(kind, alpha, add) {
    const L = tagLayer || layer;
    if (L === 'ui') return 'ui';
    if (add) return L === 'late' ? 'late' : 'fx';
    if (L === 'fx' || L === 'late') return L;
    if (!world) return 'ui';
    if (kind === 'stroke') return 'ui';
    if (kind === 'fill' || kind === 'soft') return 'fx';
    return alpha >= 0.97 ? 'lit' : 'fx';
  }
  function put(kind, t, a, b, c, d, e, f, u0, v0, u1, v1, cr, cg, cb, ca, mode, add) {
    const name = route(kind, ca, add), L = lists[name];
    if ((L.n + 1) * SPRITE_FL > L.f.length) { const nf = new Float32Array(L.f.length * 2); nf.set(L.f); L.f = nf; }
    const big = 4 * Math.max(W, H);
    if (!Number.isFinite(a + b + c + d + e + f) || Math.abs(a) > big || Math.abs(b) > big || Math.abs(c) > big || Math.abs(d) > big) { degen.sprites++; degen.last = { a, b, c, d, e, f, vz: vzT, world }; if (!Number.isFinite(a + b + c + d + e + f)) return; }
    const i = L.n * SPRITE_FL, F = L.f, spr = (tagLayer || layer) === 'sprite';
    const ground = spr && world && (kind === 'fill' || kind === 'soft' || kind === 'stroke');
    L.t[L.n++] = t;
    F[i] = a; F[i + 1] = b; F[i + 2] = c; F[i + 3] = d; F[i + 4] = e; F[i + 5] = f; F[i + 6] = mode; F[i + 7] = 0;
    F[i + 8] = u0; F[i + 9] = v0; F[i + 10] = u1; F[i + 11] = v1;
    F[i + 12] = cr; F[i + 13] = cg; F[i + 14] = cb; F[i + 15] = ca;
    F[i + 16] = ax; F[i + 17] = ay; F[i + 18] = az; F[i + 19] = Math.min(order++, 60) * 0.0025;
    F[i + 20] = vzT; F[i + 21] = tolT;
    F[i + 22] = (world ? F_WORLD : 0) | (ground ? F_GROUND : 0) | (add ? F_ADD : 0) | (name === 'fx' && spr && !ground && !add ? F_LIT : 0) | (name === 'lit' && hasN ? F_NTEX : 0);
    F[i + 23] = 0;
  }

  // ── 陰影代理登記(T06):大小取來源格子的不透明外框 ──
  let boxCv = null, boxCx = null, boxBudget = 0;
  function alphaBox(e, img, sx, sy, sw, sh) {
    if (!e.box) e.box = new Map();
    const k = `${sx | 0},${sy | 0},${sw | 0},${sh | 0}`, got = e.box.get(k);
    if (got) return got;
    if (boxBudget-- <= 0) return null;
    const N = 24;
    if (!boxCv) { boxCv = document.createElement('canvas'); boxCv.width = boxCv.height = N; boxCx = boxCv.getContext('2d', { willReadFrequently: true }); }
    let r = [0.22, 0.12, 0.78, 1];
    try {
      boxCx.clearRect(0, 0, N, N); boxCx.drawImage(img, sx, sy, sw, sh, 0, 0, N, N);
      const D = boxCx.getImageData(0, 0, N, N).data; let x0 = N, y0 = N, x1 = -1, y1 = -1;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (D[(y * N + x) * 4 + 3] > 90) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 >= x0) r = [x0 / N, y0 / N, (x1 + 1) / N, (y1 + 1) / N];
    } catch { /* 跨來源圖:用預設外框 */ }
    if (e.box.size > 400) e.box.clear();
    e.box.set(k, r);
    return r;
  }
  function castShadow3D(img, sx, sy, sw, sh, dwCss, dhCss, localScale, flip = false, kind = 'prop') {
    if (!img || lost || !world || sw < 2 || sh < 2 || dwCss < 2 || dhCss < 2) return;
    const e = entry(img);
    if (!e || e.tiles) return;
    const b = alphaBox(e, img, sx, sy, sw, sh) || [0.25, 0.15, 0.75, 1], k = 1 / (Math.max(0.2, localScale || cam.scale) * WORLD_TO_LOGICAL);
    const w = (b[2] - b[0]) * dwCss * k, h = (b[3] - b[1]) * dhCss * k;
    if (h < 0.5 || w < 0.15) return;
    const fx = (flip ? 1 - (b[0] + b[2]) / 2 : (b[0] + b[2]) / 2) - 0.5, ox = Math.max(-0.6, Math.min(0.6, fx * dwCss * k * 0.5));
    const unit = kind === 'char' || kind === 'hunter' || kind === 'enemy' || kind === 'monster';
    onProxy(unit ? (h > 4.2 ? 'boss' : w > h * 1.15 ? 'quadruped' : w > h * 0.9 ? 'blob' : 'humanoid') : 'prop', ax + cam.right[0] * ox, ay, az + cam.right[2] * ox, Math.min(w * 0.5 * (unit ? 0.85 : 0.9), 3.2), Math.min(h, 6.5));
  }

  // ── Canvas2D 相容介面 ──
  const NOOP = { save() {}, restore() {}, setTransform() {}, resetTransform() {}, translate() {}, scale() {}, rotate() {}, transform() {}, drawImage() {}, fillRect() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, rect() {}, ellipse() {}, arc() {}, fill() {}, stroke() {}, setLineDash() {}, getLineDash() { return []; }, canvas: { width: 1, height: 1 }, globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, imageSmoothingEnabled: false };
  function ctx(name) {
    if (name === 'shadow') return { ...NOOP };
    let s = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, alpha: 1, fill: '#000000', fillC: [0, 0, 0, 1], stroke: '#000000', strokeC: [0, 0, 0, 1], lw: 1, dash: [], dashOff: 0, op: 'source-over', smooth: false };
    const stack = [];
    let path = [], cur = null, ell = null;
    const ok = (...v) => v.every(Number.isFinite), add = () => s.op === 'lighter' || s.op === 'screen' || s.op === 'plus-lighter';
    const X = (x, y) => s.a * x + s.c * y + s.e, Y = (x, y) => s.b * x + s.d * y + s.f;
    function quad(kind, t, dx, dy, dw, dh, u0, v0, u1, v1, cr, cg, cb, ca) {
      put(kind, t, s.a * dw, s.b * dw, s.c * dh, s.d * dh, s.a * dx + s.c * dy + s.e, s.b * dx + s.d * dy + s.f, u0, v0, u1, v1, cr, cg, cb, ca, kind === 'img' ? 0 : 3, add());
    }
    function image(img, sx, sy, sw, sh, dx, dy, dw, dh) {
      if (!ok(sx, sy, sw, sh, dx, dy, dw, dh)) return;
      if (sw < 0) { sx += sw; sw = -sw; } if (sh < 0) { sy += sh; sh = -sh; }
      if (dw < 0) { dx += dw; dw = -dw; } if (dh < 0) { dy += dh; dh = -dh; }
      if (!sw || !sh || !dw || !dh) return;
      const e = entry(img), al = s.alpha;
      if (!e || al <= 0) return;
      const kx = dw / sw, ky = dh / sh, x0 = Math.max(sx, 0), y0 = Math.max(sy, 0), x1 = Math.min(sx + sw, e.w), y1 = Math.min(sy + sh, e.h);
      if (x1 <= x0 || y1 <= y0) return;
      if (!e.tiles) { hasN = normalsOn && route('img', al, add()) === 'lit' && cellNormal(e, img, sx, sy, sw, sh); quad('img', e, dx + (x0 - sx) * kx, dy + (y0 - sy) * ky, (x1 - x0) * kx, (y1 - y0) * ky, x0 / e.w, y0 / e.h, x1 / e.w, y1 / e.h, al, al, al, al); hasN = false; return; }
      for (const t of e.tiles) {
        const a0 = Math.max(x0, t.x), b0 = Math.max(y0, t.y), a1 = Math.min(x1, t.x + t.w), b1 = Math.min(y1, t.y + t.h);
        if (a1 <= a0 || b1 <= b0) continue;
        quad('img', t, dx + (a0 - sx) * kx, dy + (b0 - sy) * ky, (a1 - a0) * kx, (b1 - b0) * ky, (a0 - t.x) / t.w, (b0 - t.y) / t.h, (a1 - t.x) / t.w, (b1 - t.y) / t.h, al, al, al, al);
      }
    }
    const solid = c => { const a = c[3] * s.alpha; return a > 0 ? [c[0] * a, c[1] * a, c[2] * a, a] : null; };
    function tri(c, x0, y0, x1, y1, x2, y2) { put('fill', white, x1 - x0, y1 - y0, x2 - x0, y2 - y0, x0, y0, 0.5, 0.5, 0.5, 0.5, c[0], c[1], c[2], c[3], 1, add()); }
    function seg(c, x0, y0, x1, y1, w) {
      const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy);
      if (!l) return;
      const nx = (-dy / l) * w * 0.5, ny = (dx / l) * w * 0.5;
      put('stroke', white, dx, dy, 2 * nx, 2 * ny, x0 - nx, y0 - ny, 0.5, 0.5, 0.5, 0.5, c[0], c[1], c[2], c[3], 3, add());
    }
    function fillPoly(c, p) {
      let n = p.length / 2;
      if (n > 2 && p[0] === p[2 * n - 2] && p[1] === p[2 * n - 1]) n--;
      for (let i = 1; i < n - 1; i++) tri(c, p[0], p[1], p[2 * i], p[2 * i + 1], p[2 * i + 2], p[2 * i + 3]);
    }
    function newSub(x, y) { cur = { p: [x, y], closed: false }; path.push(cur); }
    const g = {
      get canvas() { return { width: W, height: H }; },
      get globalAlpha() { return s.alpha; }, set globalAlpha(v) { v = +v; if (v >= 0 && v <= 1) s.alpha = v; },
      get fillStyle() { return s.fill; },
      set fillStyle(v) { if (typeof v === 'string') { const c = parseColorForGL(v); if (c) { s.fill = v; s.fillC = c; } } else if (v && typeof v === 'object') s.fill = v; },
      get strokeStyle() { return s.stroke; },
      set strokeStyle(v) { if (typeof v === 'string') { const c = parseColorForGL(v); if (c) { s.stroke = v; s.strokeC = c; } } },
      get lineWidth() { return s.lw; }, set lineWidth(v) { v = +v; if (v > 0 && Number.isFinite(v)) s.lw = v; },
      get lineDashOffset() { return s.dashOff; }, set lineDashOffset(v) { v = +v; if (Number.isFinite(v)) s.dashOff = v; },
      get globalCompositeOperation() { return s.op; }, set globalCompositeOperation(v) { s.op = String(v); },
      get imageSmoothingEnabled() { return s.smooth; }, set imageSmoothingEnabled(v) { s.smooth = !!v; },
      save() { stack.push({ ...s, dash: s.dash.slice() }); },
      restore() { if (stack.length) s = stack.pop(); },
      setTransform(a, b, c, d, e, f) {
        if (a && typeof a === 'object') ({ a, b, c, d, e, f } = a);
        else if (a === undefined) { a = d = 1; b = c = e = f = 0; }
        if (ok(a, b, c, d, e, f)) { s.a = a; s.b = b; s.c = c; s.d = d; s.e = e; s.f = f; }
      },
      resetTransform() { s.a = s.d = 1; s.b = s.c = s.e = s.f = 0; },
      getTransform() { return new DOMMatrix([s.a, s.b, s.c, s.d, s.e, s.f]); },
      translate(x, y) { if (ok(x, y)) { s.e += s.a * x + s.c * y; s.f += s.b * x + s.d * y; } },
      scale(x, y) { if (ok(x, y)) { s.a *= x; s.b *= x; s.c *= y; s.d *= y; } },
      rotate(r) { if (!ok(r)) return; const co = Math.cos(r), si = Math.sin(r), { a, b, c, d } = s; s.a = a * co + c * si; s.b = b * co + d * si; s.c = c * co - a * si; s.d = d * co - b * si; },
      transform(A, B, C, D, E, F) { if (!ok(A, B, C, D, E, F)) return; const { a, b, c, d, e, f } = s; s.a = a * A + c * B; s.b = b * A + d * B; s.c = a * C + c * D; s.d = b * C + d * D; s.e = a * E + c * F + e; s.f = b * E + d * F + f; },
      drawImage(img, a1, a2, a3, a4, a5, a6, a7, a8) {
        const n = arguments.length, [iw, ih] = img ? srcSize(img) : [0, 0];
        if (n === 3) image(img, 0, 0, iw, ih, a1, a2, iw, ih); else if (n === 5) image(img, 0, 0, iw, ih, a1, a2, a3, a4); else if (n === 9) image(img, a1, a2, a3, a4, a5, a6, a7, a8);
      },
      fillRect(x, y, w, h) {
        if (!ok(x, y, w, h) || !w || !h) return;
        if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
        const c = solid(s.fillC);
        if (c) quad('rect', white, x, y, w, h, 0.5, 0.5, 0.5, 0.5, c[0], c[1], c[2], c[3]);
      },
      clearRect() {},
      beginPath() { path = []; cur = null; ell = null; },
      moveTo(x, y) { if (ok(x, y)) newSub(X(x, y), Y(x, y)); },
      lineTo(x, y) { if (!ok(x, y)) return; if (!cur) newSub(X(x, y), Y(x, y)); else cur.p.push(X(x, y), Y(x, y)); },
      closePath() { if (cur && cur.p.length) { cur.closed = true; newSub(cur.p[0], cur.p[1]); } },
      rect(x, y, w, h) {
        if (!ok(x, y, w, h)) return;
        newSub(X(x, y), Y(x, y));
        cur.p.push(X(x + w, y), Y(x + w, y), X(x + w, y + h), Y(x + w, y + h), X(x, y + h), Y(x, y + h));
        cur.closed = true; newSub(X(x, y), Y(x, y));
      },
      ellipse(x, y, rx, ry, rot, a0, a1, ccw = false) {
        if (!ok(x, y, rx, ry, rot, a0, a1) || rx < 0 || ry < 0) return;
        let sw = a1 - a0;
        if (!ccw) { if (sw >= TAU) sw = TAU; else { sw %= TAU; if (sw < 0) sw += TAU; } } else if (-sw >= TAU) sw = -TAU; else { sw %= TAU; if (sw > 0) sw -= TAU; }
        const r = Math.max(rx, ry) * Math.sqrt(Math.abs(s.a * s.d - s.b * s.c)), n = Math.max(4, Math.ceil((Math.abs(sw) / TAU) * Math.max(12, Math.min(96, r * 1.1))));
        ell = !path.length && rot === 0 && Math.abs(sw) >= TAU - 1e-6 ? [x, y, rx, ry] : null;
        const co = Math.cos(rot), si = Math.sin(rot);
        for (let i = 0; i <= n; i++) {
          const t = a0 + (sw * i) / n, ex = rx * Math.cos(t), ey = ry * Math.sin(t), px = x + co * ex - si * ey, py = y + si * ex + co * ey;
          if (i === 0 && !(cur && cur.p.length)) newSub(X(px, py), Y(px, py)); else cur.p.push(X(px, py), Y(px, py));
        }
      },
      arc(x, y, r, a0, a1, ccw = false) { g.ellipse(x, y, r, r, 0, a0, a1, ccw); },
      fill() {
        const c = solid(s.fillC);
        if (!c) return;
        if (ell && path.length === 1 && layer === 'sprite' && !tagLayer && world) {
          const [x, y, rx, ry] = ell, k = 1.22;   // 柔邊:外擴一點,中心濃、邊緣淡
          put('soft', white, s.a * 2 * rx * k, s.b * 2 * rx * k, s.c * 2 * ry * k, s.d * 2 * ry * k, X(x - rx * k, y - ry * k), Y(x - rx * k, y - ry * k), 0.5, 0.5, 0.5, 0.5, c[0], c[1], c[2], c[3], 2, false);
          return;
        }
        for (const sp of path) if (sp.p.length >= 6) fillPoly(c, sp.p);
      },
      stroke() {
        const c = solid(s.strokeC); if (!c) return;
        const k = Math.sqrt(Math.abs(s.a * s.d - s.b * s.c)), w = s.lw * k, dash = s.dash.length ? s.dash.map(v => v * k) : null, dl = dash ? dash.reduce((q, v) => q + v, 0) : 0;
        for (const sp of path) {
          const p = sp.p.slice();
          if (sp.closed && p.length >= 4) p.push(p[0], p[1]);
          if (p.length < 4) continue;
          if (!dash || !(dl > 0)) { for (let i = 0; i + 3 < p.length; i += 2) seg(c, p[i], p[i + 1], p[i + 2], p[i + 3], w); continue; }
          let di = 0, left = dash[0], on = true, off = ((s.dashOff * k) % dl + dl) % dl;
          while (off > 0) { if (off >= left) { off -= left; di = (di + 1) % dash.length; left = dash[di]; on = !on; } else { left -= off; off = 0; } }
          for (let i = 0; i + 3 < p.length; i += 2) {
            let x0 = p[i], y0 = p[i + 1]; const x1 = p[i + 2], y1 = p[i + 3];
            let L0 = Math.hypot(x1 - x0, y1 - y0); if (!L0) continue;
            const ux = (x1 - x0) / L0, uy = (y1 - y0) / L0;
            while (L0 > 0) {
              const st = Math.min(left, L0), nx = x0 + ux * st, ny = y0 + uy * st;
              if (on) seg(c, x0, y0, nx, ny, w);
              x0 = nx; y0 = ny; L0 -= st; left -= st;
              if (left <= 1e-6) { di = (di + 1) % dash.length; left = dash[di]; on = !on; }
            }
          }
        }
      },
      setLineDash(a) { if (Array.isArray(a)) s.dash = a.length % 2 ? [...a, ...a] : a.slice(); },
      getLineDash() { return s.dash.slice(); },
      clip() {}, fillText() {}, strokeText() {}, measureText() { return { width: 0 }; },
      // 特效 id → 景深前/後(fx-table.js 的資料表);fxTag(null) 還原
      frameCell(x, y, w, h) { cellHint = x === null ? null : [x, y, w, h]; },   // 一格分幾段畫時,先講整格在哪
      fxTag(id) { tagLayer = id ? { dof: 'fx', notdof: 'late', ui: 'ui' }[fxPass(id)] : null; },
    };
    return g;
  }

  // ── 分批畫 ──
  function drawList(name, prog, maxU, hasNormals, bindExtra) {
    const L = lists[name], F = L.f, T = L.t;
    if (!L.n) return;
    gl.useProgram(prog.p);
    gl.uniform2f(prog.u.uOut, W, H);
    bindExtra(prog.u);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    // 先決定每個實例的貼圖單元與批次邊界
    const starts = batchStarts, ends = batchEnds;
    let nb = 0, start = 0, nu = 0;
    stamp++;
    for (let i = 0; i < L.n; i++) {
      const t = T[i];
      if (t.stamp !== stamp) {
        if (nu === maxU) { starts[nb] = start; ends[nb++] = i; start = i; nu = 0; stamp++; }
        t.stamp = stamp; t.unit = nu++;
      }
      F[i * SPRITE_FL + 7] = t.unit;
    }
    starts[nb] = start; ends[nb++] = L.n;
    gl.bufferData(gl.ARRAY_BUFFER, F, gl.STREAM_DRAW, 0, L.n * SPRITE_FL);
    for (let k = 0; k < nb; k++) {
      const s0 = starts[k], s1 = ends[k];
      stamp++;
      let used = 0;
      for (let i = s0; i < s1; i++) {
        const t = T[i];
        if (t.stamp === stamp) continue;
        const unit = F[i * SPRITE_FL + 7];   // 同一張圖可能出現在好幾批,單元以實例資料為準
        t.stamp = stamp; used++;
        gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t.tex || whiteTex);
        if (hasNormals) { gl.activeTexture(gl.TEXTURE0 + maxU + unit); gl.bindTexture(gl.TEXTURE_2D, t.nrm || blackTex); }
      }
      for (let u = used; u < maxU; u++) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, whiteTex); if (hasNormals) { gl.activeTexture(gl.TEXTURE0 + maxU + u); gl.bindTexture(gl.TEXTURE_2D, blackTex); } }
      for (let i = 0; i < 6; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, SPRITE_FL * 4, s0 * SPRITE_FL * 4 + i * 16);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, s1 - s0);
      draws++; inst += s1 - s0;
    }
    gl.bindVertexArray(null);
  }
  const batchStarts = [], batchEnds = [];
  return {
    init, begin, ctx, entry, release, invalidate, evict, castShadow3D, setEntity3D, setOverlay2D, getDepthTag, restoreDepthTag, degen, lists, drawList,
    makeFloorProject, shiftFloorXZ, camSig, drawGroundDecal3D, drawDepthSprite3D, drawDecals, drawDepthFx,
    setLayer(v) { const p = layer; layer = lists[v] || v === 'sprite' ? v : 'sprite'; return p; },
    setNormals(on) { normalsOn = !!on; },
    FWD_UNITS, LIT_UNITS,
    lose() { lost = true; },
    stats: () => ({ draws, inst, textures: reg.size, mb: +(bytes / 1048576).toFixed(1), uploads, normalCells: nrmCells, lit: lists.lit.n, fx: lists.fx.n, late: lists.late.n, ui: lists.ui.n, groundDecals: lastDecalN, depthSprites: lastDepthFxN, uns }),
    resetStats() { for (const k in uns) delete uns[k]; uploads = 0; },
  };
}
