// flares.js — GPU 光暈(T15):燈籠、爐火、水晶、街燈、太陽。畫在「景深後」(NotDOF),所以不會被景深糊掉。
// 流程(每幀,畫在 hdr 上、輝光之前,所以光暈會自己開花):
//   1. 遮擋查詢 flareVis:每個光暈一個像素(Nx1 目標)。在光源投影點周圍取 5×5 個場景深度(一小塊平均),
//      看有幾成「光源在場景前面或貼著場景」→ 可見比例 0..1;再跟上一幀的值做指數緩動(淡入慢、淡出較快),所以不會硬切、不會閃。
//   2. 繪製 flareDraw:實例化四邊形,加法混合。軟邊(高斯＋長尾,全部在 r=1 前收成 0),只有很淡的十字星芒,沒有硬邊。
// 白天克制(街燈關著、燈火只剩 10%、太陽只留一圈暖暈),夜間才明顯。純 JS 的部分(slot 配置、強度曲線)可以用 node 測。
import { VS_HEAD, FS_HEAD, QUAD_VS } from './glsl-common.js';
import { bindTex, mkTarget, freeTarget } from './glutil.js';

export const MAX_FLARES = 24;
export const KIND = { lamp: 0, fire: 1, crystal: 2, sun: 3, lantern: 4 };
const clamp01 = v => Math.max(0, Math.min(1, v));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ── 純 JS ─────────────────────────────────────────────────────────────
// 光暈強度曲線。night 0..1(夜色)、wet 0..1(雨)、sunY 太陽仰角 sin、strength 效果強度 0..1
export function flareIntensity(kind, { night = 0, wet = 0, sunY = 1, strength = 1 } = {}) {
  let k;
  if (kind === KIND.lamp) k = sstep(0.04, 0.40, night);                                        // 街燈:白天關著
  else if (kind === KIND.sun) k = sstep(0.0, 0.12, sunY) * (1 - sstep(0.1, 0.6, night)) * (1 - 0.85 * wet) * 0.55;
  else k = 0.10 + 0.90 * sstep(0.02, 0.45, night);                                              // 燈火:白天只剩 10%
  return k * clamp01(strength);
}
// 穩定 slot:同一個 key 永遠拿同一格(不然光暈換格時會閃一下);新 key 回報 fresh = true(該格可見度從 0 起算)
export function assignSlots(prev, keys, max = MAX_FLARES) {
  const next = new Map(), used = new Set(), fresh = new Set();
  for (const k of keys) { if (next.size >= max) break; if (prev.has(k)) { const s = prev.get(k); if (!used.has(s)) { next.set(k, s); used.add(s); } } }
  let free = 0;
  for (const k of keys) {
    if (next.size >= max) break;
    if (next.has(k)) continue;
    while (used.has(free)) free++;
    next.set(k, free); used.add(free); fresh.add(k);
  }
  return { map: next, fresh };
}
// 可見度緩動:亮起 τ=0.20s、熄滅 τ=0.10s(單一指數,沒有跳變)
export function stepVis(prev, now, dt) { const tau = now > prev ? 0.20 : 0.10; return prev + (now - prev) * (1 - Math.exp(-Math.max(0, dt) / tau)); }

// ── 著色器 ────────────────────────────────────────────────────────────
const N = MAX_FLARES;
const DECL = `
uniform vec4 uFlP[${N}];   // xyz = 世界座標, w = 遮擋容差(世界單位)
uniform vec4 uFlC[${N}];   // rgb = 顏色, a = 強度(0 = 這格沒用)
uniform vec4 uFlS[${N}];   // x = 世界半徑, y = 最小 css px, z = 最大 css px, w = 種類
`;
const VIS_FS = FS_HEAD + DECL + `
uniform sampler2D uDepth, uPrev; uniform float uDt; uniform float uReset[${N}]; uniform vec3 uDepthPx;   // 1/iw, 1/ih, 內部像素 / css 像素
in vec2 vUV; out vec4 o;
void main() {
  int i = int(gl_FragCoord.x);
  float prev = texelFetch(uPrev, ivec2(i, 0), 0).r;
  if (uFlC[i].a <= 0.0) { o = vec4(0.0); return; }
  if (uReset[i] > 0.5) prev = 0.0;
  vec3 pos = uFlP[i].xyz;
  vec3 v = toView(pos);
  float now = 0.0;
  if (v.z > NEAR_Z) {
    vec4 c = projectView(v);
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    float rad = max(uFlS[i].x, 0.0) * uCamPos.w / v.z;                    // 光源半徑(css px)
    float spread = clamp(rad * 0.6, 2.0, 14.0) * uDepthPx.z;              // 取樣半徑(內部像素)
    float acc = 0.0, wsum = 0.0;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      vec2 off = vec2(float(x), float(y)) * 0.5 * spread;
      vec2 suv = uv + off * uDepthPx.xy;
      float w = 1.0 - 0.12 * float(x * x + y * y);                        // 中心權重大一點
      float inside = step(0.0, suv.x) * step(suv.x, 1.0) * step(0.0, suv.y) * step(suv.y, 1.0);
      float sz = depthToVz(texture(uDepth, clamp(suv, 0.0, 1.0)).r);
      // 場景在光源後面(或貼著光源)= 看得到;離開畫面的取樣當成「看得到」,光暈靠近邊緣由繪製時的邊緣淡出處理
      float vis = mix(1.0, 1.0 - smoothstep(uFlP[i].w, uFlP[i].w * 1.6 + 0.3, v.z - sz), inside);
      acc += w * vis; wsum += w;
    }
    now = acc / wsum;
  }
  float tau = now > prev ? 0.20 : 0.10;
  o = vec4(prev + (now - prev) * (1.0 - exp(-uDt / tau)), 0.0, 0.0, 1.0);
}`;

const DRAW_VS = VS_HEAD + DECL + `
uniform sampler2D uVis; uniform vec2 uK;   // x = 全域強度, y = 時間(平滑呼吸用)
out vec2 vUv; out vec4 vCol; out float vKind; out float vPx;
void main() {
  int i = gl_InstanceID;
  vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID >> 1) == 0 ? -1.0 : 1.0);
  vUv = corner; vCol = vec4(0.0); vKind = uFlS[i].w;
  float vis = texelFetch(uVis, ivec2(i, 0), 0).r;
  float a = uFlC[i].a * vis * uK.x;
  vec3 v = toView(uFlP[i].xyz);
  if (a < 0.002 || v.z <= NEAR_Z) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 c = projectView(v);
  vec2 ndc = c.xy / c.w, uv = ndc * 0.5 + 0.5;
  float edge = smoothstep(-0.04, 0.10, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));   // 靠近畫面邊緣緩慢淡出
  float kScale = uView.y / 900.0;
  float px = clamp(uFlS[i].x * uCamPos.w / v.z, uFlS[i].y, uFlS[i].z) * kScale;
  float breathe = vKind == 1.0 ? 1.0 + 0.035 * sin(uK.y * 4.1 + float(i) * 1.7) + 0.02 * sin(uK.y * 2.3 + float(i)) : 1.0;   // 爐火:很慢的呼吸,不是閃爍
  vCol = vec4(uFlC[i].rgb * a * edge * breathe, 1.0); vPx = px;
  gl_Position = vec4(ndc + corner * px * 2.0 / uView.xy, 0.0, 1.0);
}`;
const DRAW_FS = FS_HEAD + `
in vec2 vUv; in vec4 vCol; in float vKind; in float vPx; out vec4 o;
uniform float uCoreScale;   // css px → 內部像素的比例(核心大小用 css px 算,跟解析度無關)
void main() {
  float r = length(vUv);
  if (r >= 1.0) discard;
  float edge = 1.0 - smoothstep(0.55, 1.0, r);                       // 全部在 r=1 前收成 0:沒有硬邊
  float g, star = 0.0;
  if (vKind == 3.0) {   // 太陽:大圈暈
    g = (exp(-r * r * 5.0) * 0.7 + 0.25 / (1.0 + r * r * 8.0)) * edge;
    star = 0.06 * exp(-pow(abs(r - 0.62) * 7.0, 2.0)) * edge;     // 極淡的外環
  } else {
    // 核心:跟燈具本體差不多大(高斯 σ 約 3.5–5 css px,可見半徑約 6–12 px);外暈:淡而寬,跟著光源色。
    float sigma = (vKind == 1.0 ? 5.5 : vKind == 2.0 ? 5.0 : 3.8) * uCoreScale;
    float rp = r * vPx;
    float core = exp(-rp * rp / (sigma * sigma));
    float halo = 0.16 * pow(1.0 - smoothstep(0.0, 1.0, r), 2.2);
    g = (core * 0.34 + halo) * edge;
    // 十字星芒只留在街燈(0)與水晶(2),很淡很細
    if (vKind == 0.0 || vKind == 2.0) {
      vec2 q = abs(vUv);
      star = (exp(-q.y * 40.0) * exp(-q.x * 3.2) + exp(-q.x * 40.0) * exp(-q.y * 3.2)) * (1.0 - smoothstep(0.30, 0.9, r)) * 0.07;
    }
  }
  vec3 col = vCol.rgb * (g + star);
  o = vec4(col, 0.0);
}`;

export const FLARE_PROGRAMS = [['flareVis', QUAD_VS, VIS_FS], ['flareDraw', DRAW_VS, DRAW_FS]];

// ── GL 端 ─────────────────────────────────────────────────────────────
export function createFlares(gl) {
  let vis = [null, null], cur = 0, slots = new Map();
  const P4 = new Float32Array(N * 4), C4 = new Float32Array(N * 4), S4 = new Float32Array(N * 4), R1 = new Float32Array(N);
  let count = 0, emptyVao = null;
  const list = [];
  const api = {
    get count() { return count; },
    init() {
      if (vis[0]) { freeTarget(gl, vis[0]); freeTarget(gl, vis[1]); }
      vis = [mkTarget(gl, N, 1, 'rgba16f', false), mkTarget(gl, N, 1, 'rgba16f', false)]; slots = new Map(); cur = 0;
      for (const t of vis) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      emptyVao = gl.createVertexArray();
    },
    // 每幀先清單,再逐一 add({key, x,y,z, r,g,b, intensity, kind, radius, minPx, maxPx, tol})
    begin() { list.length = 0; },
    add(f) { if (f.intensity > 0.002) list.push(f); },
    // hdr 目標上畫光暈;回傳 draw call 數。ctx = {P, fbo, w, h, depth, dt, strength, time, depthW, depthH, cssH}
    draw(ctx) {
      const { P, fbo, w, h, depth, dt, strength, time } = ctx;
      list.sort((a, b) => b.intensity - a.intensity);
      const top = list.slice(0, N), a = assignSlots(slots, top.map(f => f.key));
      slots = a.map;
      P4.fill(0); C4.fill(0); S4.fill(0); R1.fill(0);
      for (const f of top) {
        const s = slots.get(f.key); if (s === undefined) continue;
        P4.set([f.x, f.y, f.z, f.tol ?? 1.2], s * 4); C4.set([f.r, f.g, f.b, f.intensity], s * 4);
        S4.set([f.radius ?? 0.6, f.minPx ?? 6, f.maxPx ?? 70, f.kind ?? 0], s * 4);
        if (a.fresh.has(f.key)) R1[s] = 1;
      }
      count = top.length;
      if (!count) return 0;
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      const prev = vis[cur], next = vis[1 - cur];
      // 1. 可見度
      let pv = P.flareVis; gl.useProgram(pv.p); gl.bindVertexArray(emptyVao);
      gl.bindFramebuffer(gl.FRAMEBUFFER, next.fbo); gl.viewport(0, 0, N, 1);
      gl.uniform4fv(pv.u.uFlP, P4); gl.uniform4fv(pv.u.uFlC, C4); gl.uniform4fv(pv.u.uFlS, S4); gl.uniform1fv(pv.u.uReset, R1);
      gl.uniform1f(pv.u.uDt, Math.min(0.1, dt)); gl.uniform3f(pv.u.uDepthPx, 1 / ctx.depthW, 1 / ctx.depthH, ctx.depthH / ctx.cssH);
      bindTex(gl, pv, 'uDepth', depth); bindTex(gl, pv, 'uPrev', prev.tex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // 2. 繪製(加法)
      const pd = P.flareDraw; gl.useProgram(pd.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, w, h);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.uniform4fv(pd.u.uFlP, P4); gl.uniform4fv(pd.u.uFlC, C4); gl.uniform4fv(pd.u.uFlS, S4); gl.uniform2f(pd.u.uK, strength, time % 600); gl.uniform1f(pd.u.uCoreScale, (ctx.cssH || 900) / 900);
      bindTex(gl, pd, 'uVis', next.tex);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, N);
      gl.disable(gl.BLEND);
      // 2026-12-04:光暈用空的 VAO 畫(只靠 gl_VertexID／gl_InstanceID,不需要任何屬性)。
      // 之前沒有把 VAO 還原,後面的全螢幕 pass 就全都在這個空 VAO 上跑。桌機 ANGLE/D3D11 無所謂,
      // 但 ANGLE/GLES(Android 實機與模擬器)會把整個畫面畫成一團溢出白光。畫完還原成預設 VAO。
      gl.bindVertexArray(null);
      cur = 1 - cur;
      return 2;
    },
    // 驗收用:讀回每個光暈目前的可見度(很少呼叫,readPixels 會同步)
    stats() {
      if (!count || !vis[cur]) return [];
      const buf = new Float32Array(N * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, vis[cur].fbo);
      try { gl.readPixels(0, 0, N, 1, gl.RGBA, gl.FLOAT, buf); } catch { return []; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return [...slots].map(([key, s]) => ({ key, vis: +buf[s * 4].toFixed(3), i: C4[s * 4 + 3] }));
    },
    lose() { vis = [null, null]; },
  };
  return api;
}
