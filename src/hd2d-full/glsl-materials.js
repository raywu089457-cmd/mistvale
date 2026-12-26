// hd2d-full/glsl-materials.js — 材質函式庫:世界座標像素貼圖(T24)、POM(T25)、頂點漸層假 GI(T27)、地表高度混合(T32)、閃砂(T34)、雨濕(T35)。
// 貼圖:uPx = pixel-tex.js 的 16 層 128×128(RGB = 反照率倍率,127.5 = 1.0;A = 高度),密度固定 12.73 texel／世界單位。
// 座標一律用「texel」(世界單位 × 12.73):texel 內部是純色、邊界只有一個螢幕像素的過渡;一個像素跨超過一個 texel 就走 mip,遠處不閃。
import { NOISE_GLSL, SHARP_GLSL } from './glsl-common.js';
import { glslLib } from './glsl-library.js';
import { PX, PX_N } from './pixel-tex.js';
import { VILLAGE_BOUNDS as VB, EXIT_GAP, EXITS } from '../village-grid.js';

// 開/關對照用的位元(index.js 的 ?hd2doff=tex,pom,…;uFx.y)
export const FEATURE_BITS = { tex: 1, pom: 2, bake: 4, blend: 8, sparkle: 16, wet: 32, caustic: 64, foam: 128, refract: 256, flow: 512, sway: 1024, tilt: 2048, weather: 4096, micro: 8192 };
export const OFF_GLSL = `bool off(int b) { return (int(uFx.y + 0.5) & b) != 0; }
`;
const f = v => Number(v).toFixed(4);

export const MAT_COMMON = NOISE_GLSL + SHARP_GLSL + glslLib(['wet', 'sparkle', 'heightBlend']) + OFF_GLSL + `
uniform sampler2DArray uPx;
const float PXD = 12.73; const float PXN = ${PX_N.toFixed(1)};
// 掛點 T31:全場法線強度(uAmbGnd.w)
#define BUMP uAmbGnd.w
struct Surf { vec3 alb; vec3 N; float rough; float emis; float ao; float wet; float micro; };   // micro = 材質縫隙擋住的直射光 0..1
vec3 texMul(vec4 t) { return pow(max(t.rgb * 2.0, vec3(0.0)), vec3(1.55)); }
vec3 toLin(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
// 一個取樣座標:p = texel 座標,dx/dy = 螢幕導數,w = 一個螢幕像素跨幾個 texel
struct Tap { vec2 p; vec2 dx; vec2 dy; float w; };
Tap tapD(vec2 p, vec2 a, vec2 b) { vec2 fw = abs(a) + abs(b); return Tap(p, a, b, max(min(fw.x, fw.y), 0.35 * max(fw.x, fw.y))); }
Tap tapOf(vec2 p) { return tapD(p, dFdx(p), dFdy(p)); }
vec2 snapTexel(Tap t) { return mix(floor(t.p) + 0.5, t.p, smoothstep(0.6, 1.3, t.w)); }   // 雜訊對齊 texel 格,遠處改成連續
vec4 pxTap(Tap t, float layer) {
  vec2 fw = clamp(abs(t.dx) + abs(t.dy), vec2(1e-4), vec2(1.0)), s = floor(t.p + 0.5);
  vec2 q = s + clamp((t.p - s) / fw, -0.5, 0.5);
  return textureGrad(uPx, vec3(q / PXN, layer), t.dx * (0.8 / PXN), t.dy * (0.8 / PXN));
}
float pxH(vec2 p, float layer, vec2 dx, vec2 dy) { return textureGrad(uPx, vec3(p / PXN, layer), dx / PXN, dy / PXN).a; }
// 每個 texel 一個朝向的法線(像素畫的明暗),一個像素跨過一個 texel 之後淡出
vec3 pxNormal(Tap t, float layer, vec3 N, vec3 T, vec3 B, float k) {
  float fade = 1.0 - smoothstep(0.7, 1.6, t.w);
  if (fade < 0.02) return N;
  vec2 c = floor(t.p) + 0.5;
  float dx = pxH(c + vec2(1.0, 0.0), layer, t.dx, t.dy) - pxH(c - vec2(1.0, 0.0), layer, t.dx, t.dy);
  float dy = pxH(c + vec2(0.0, 1.0), layer, t.dx, t.dy) - pxH(c - vec2(0.0, 1.0), layer, t.dx, t.dy);
  return normalize(N - (T * dx - B * dy) * k * fade);    // v 往下,所以 B(往上)取負
}
// T25 POM:在 texel 座標裡走。depth = 整段深度(texel)。Vts = 視線的切線空間(x 右、y 下、z 外)
vec2 pomWalk(vec2 p, float layer, vec3 Vts, float depth, int steps, vec2 dx, vec2 dy, out float hOut) {
  float h = pxH(p, layer, dx, dy); hOut = h;
  if (steps <= 0 || depth < 0.02) return p;
  vec2 P = -Vts.xy / max(Vts.z, 0.28) * depth, d = P / float(steps), c = p; float st = 1.0 / float(steps), cur = 0.0, ph = h, pd = 0.0;
  for (int i = 0; i < 16; i++) {
    if (i >= steps || cur >= 1.0 - h) break;
    ph = h; pd = cur; c += d; cur += st; h = pxH(c, layer, dx, dy);
  }
  float a = (1.0 - h) - cur, b = (1.0 - ph) - pd, w = clamp(a / (a - b - 1e-5), 0.0, 1.0);
  hOut = mix(h, ph, w);
  return c - d * w;
}
float pomShade(vec2 p, float layer, vec3 Lts, float h0, float depth, int steps, vec2 dx, vec2 dy) {
  if (steps <= 0 || Lts.z <= 0.04 || depth < 0.02) return 0.0;
  vec2 d = Lts.xy / max(Lts.z, 0.22) * depth * 0.8 / float(steps); float o = 0.0, hr = h0;
  for (int i = 1; i <= 8; i++) { if (i > steps) break; hr += 0.8 / float(steps); o = max(o, pxH(p + d * float(i), layer, dx, dy) - hr); }
  return clamp(o * 2.6, 0.0, 0.85);
}
`;

// 風(T33):網格頂點與陰影頂點都跑這一份,影子才會跟樹冠同相(T07)
export const WIND_GLSL = `
vec3 windOffset(vec3 wp, float sway) {
  float ph = uTimeP.x * 1.65 + wp.x * 0.85 + wp.z * 0.72;
  float g = sin(ph) * 0.6 + sin(ph * 2.3 + 1.7) * 0.4;
  return vec3(g * 0.095, sin(ph * 1.9) * 0.025, cos(ph * 0.8) * 0.065) * sway * uTimeP.y;
}`;

// ── 地表 ──────────────────────────────────────────────────────────────
// 每個生態區 = 兩層像素貼圖(雜訊分塊,依高度咬合)＋崖面色。欄位:層 A、sRGB、層 B、sRGB、崖面 sRGB、B 的量
const BIOMES = [
  /* 0 海底 */ ['SAND', [196, 178, 132], 'SAND', [164, 158, 128], [120, 112, 98], 0.35],
  /* 1 村莊 */ ['GRASS', [112, 136, 70], 'LITTER', [142, 112, 74], [150, 138, 126], 0.16],
  /* 2 草原 */ ['GRASS', [136, 154, 72], 'LITTER', [184, 153, 85], [153, 125, 95], 0.17],
  /* 3 白樺 */ ['GRASS', [163, 165, 84], 'LITTER', [192, 150, 88], [158, 145, 121], 0.31],
  /* 4 密林 */ ['GRASS', [68, 107, 68], 'LITTER', [104, 83, 60], [93, 100, 82], 0.43],
  /* 5 針林 */ ['GRASS', [77, 110, 100], 'LITTER', [119, 114, 101], [104, 118, 128], 0.38],
  /* 6 沙漠 */ ['SAND', [226, 175, 94], 'SAND', [190, 120, 65], [181, 102, 66], 0.44],
  /* 7 雪原 */ ['SNOW', [202, 218, 234], 'SNOW', [144, 179, 215], [110, 140, 174], 0.37],
  /* 8 高山 */ ['GRASS', [106, 116, 90], 'ROCK', [126, 120, 125], [121, 111, 108], 0.68],
  /* 9 池塘 */ ['GRASS', [92, 126, 62], 'LITTER', [112, 98, 72], [120, 110, 96], 0.40],
  /* 10 外島 */ ['GRASS', [104, 122, 84], 'ROCK', [128, 124, 118], [124, 118, 114], 0.50],
];
const v3 = a => `vec3(${a.map(x => (x / 255).toFixed(4)).join(', ')})`;
const BIOME_GLSL = `
const vec4 BA[11] = vec4[11](${BIOMES.map(b => `vec4(${v3(b[1])}, ${PX[b[0]].toFixed(1)})`).join(',\n  ')});
const vec4 BB[11] = vec4[11](${BIOMES.map(b => `vec4(${v3(b[3])}, ${PX[b[2]].toFixed(1)})`).join(',\n  ')});
const vec4 BR[11] = vec4[11](${BIOMES.map(b => `vec4(${v3(b[4])}, ${b[5].toFixed(2)})`).join(',\n  ')});
`;
const exitX = EXITS.find(e => e.side === 'north').x, exitZ = EXITS.find(e => e.side === 'east').z;

export const MAT_GROUND = BIOME_GLSL + `
uniform sampler2D uVillage; uniform sampler2D uCodes;
uniform vec4 uVillageBox; uniform vec2 uHas;   // y = 有村莊畫布
int codeAt(ivec2 i) { return clamp(int(texelFetch(uCodes, clamp(i, ivec2(0), textureSize(uCodes, 0) - 1), 0).a * 255.0 + 0.5), 0, 10); }
struct Gnd { vec3 col; float h; float rough; float sand; float snow; float layer; };   // layer = 主要的層(算法線)
// 一個生態區的地面:A、B 兩層高度混合
Gnd biomeGround(int c, Tap t, vec2 ns) {
  vec4 A = BA[c], B = BB[c];
  float n = vnoise(ns * 0.34 + float(c) * 3.7) * 0.62 + vnoise(ns * 1.15 - 7.0) * 0.38, w = smoothstep(-0.16, 0.16, n - 1.0 + BR[c].w + 0.08);
  vec4 a = pxTap(t, A.w);
  vec3 ca = toLin(A.rgb) * texMul(a);
  Gnd g; g.h = a.a; g.col = ca; g.layer = A.w;
  if (w > 0.004) {
    vec4 b = pxTap(t, B.w); vec3 cb = toLin(B.rgb) * texMul(b);
    float k = off(8) ? w : heightBlend(a.a * 0.8, b.a * 0.8, w, 0.22);
    g.col = mix(ca, cb, k); g.h = mix(a.a, b.a, k); if (k > 0.5) g.layer = B.w;
  }
  // Keep surface marks anchored to the same world texels as the ground material.
  if (c == 2 || c == 6) {
    // Windrows in the meadow, narrower lee-side ripples on red sand.
    float band = dot(ns, c == 2 ? vec2(0.42, 1.35) : vec2(-0.74, 2.65)) + n * 4.5;
    float crest = smoothstep(0.32, 0.94, sin(band)) * (1.0 - w * 0.65);
    g.col *= mix(vec3(1.0), c == 2 ? vec3(1.24, 1.11, 0.93) : vec3(1.10, 1.17, 1.15), crest);
  } else if (c == 3) {
    // Small pink and cream flower clusters, interrupted by bare soil.
    float petal = smoothstep(0.65, 0.78, a.a) * smoothstep(0.38, 0.60, n) * (1.0 - w);
    vec3 bloom = mix(vec3(0.94, 0.39, 0.54), vec3(1.0, 0.89, 0.64), step(0.51, n));
    g.col = mix(g.col, bloom, petal * 0.88);
  } else if (c == 4) {
    g.col *= mix(vec3(0.72, 0.86, 0.91), vec3(1.22, 1.11, 0.88), smoothstep(0.21, 0.64, n));
  } else if (c == 5 || c == 7) {
    // Frost collects on high tufts. Blue pockets break up open snow.
    float frost = smoothstep(0.54, 0.80, n) * smoothstep(0.36, 0.72, g.h);
    g.col = mix(g.col, c == 5 ? vec3(0.36, 0.52, 0.51) : vec3(0.20, 0.39, 0.64), frost * 0.65);
  } else if (c == 8) {
    float vein = 1.0 - smoothstep(0.03, 0.18, abs(sin(dot(ns, vec2(1.25, -0.74)) + n * 3.2)));
    g.col = mix(g.col, vec3(0.44, 0.16, 0.065), vein * w * 0.66);
  }
  g.col *= 0.88 + 0.24 * vnoise(ns * 0.11 + 20.0);                 // 大塊明暗,整片地才不會一樣平
  g.sand = (c == 6 || c == 0) ? 1.0 : 0.0; g.snow = c == 7 ? 1.0 : 0.0; g.rough = c == 7 ? 0.72 : 0.94;
  return g;
}
// T32:四個角的生態區 → 合併同類 → 依高度咬合。邊界先用對齊 texel 的雜訊扭曲,不會有直線或 0.5 格的階梯
Gnd wildGround(vec2 texel, Tap t, vec2 ns, out vec4 rock, out float outer) {
  vec2 wb = off(8) ? vec2(0.0) : vec2(vnoise(ns * 0.8) + 0.6 * vnoise(ns * 2.6 + 5.0) - 0.8, vnoise(ns * 0.8 + 31.0) + 0.6 * vnoise(ns * 2.6 - 9.0) - 0.8) * 2.4;
  vec2 p = texel - 0.5 + wb; ivec2 i = ivec2(floor(p)); vec2 fr = p - vec2(i);
  int c[4] = int[4](codeAt(i), codeAt(i + ivec2(1, 0)), codeAt(i + ivec2(0, 1)), codeAt(i + ivec2(1, 1)));
  vec4 w = vec4((1.0 - fr.x) * (1.0 - fr.y), fr.x * (1.0 - fr.y), (1.0 - fr.x) * fr.y, fr.x * fr.y);
  for (int a = 0; a < 4; a++) if (c[a] == 1) c[a] = 2;              // 村界外一律草原
  rock = BR[c[0]] * w.x + BR[c[1]] * w.y + BR[c[2]] * w.z + BR[c[3]] * w.w;
  outer = (c[0] == 10 ? w.x : 0.0) + (c[1] == 10 ? w.y : 0.0) + (c[2] == 10 ? w.z : 0.0) + (c[3] == 10 ? w.w : 0.0);
  if (c[0] == c[1] && c[0] == c[2] && c[0] == c[3]) return biomeGround(c[0], t, ns);
  Gnd g = Gnd(vec3(0.0), 0.0, 0.0, 0.0, 0.0, 0.0); float best = -1.0, sum = 0.0, top = 0.0; Gnd q[4]; float ww[4] = float[4](w.x, w.y, w.z, w.w); float s[4];
  for (int a = 0; a < 4; a++) { s[a] = -9.0; for (int b = 0; b < a; b++) if (c[b] == c[a]) { ww[b] += ww[a]; ww[a] = 0.0; break; } }
  for (int a = 0; a < 4; a++) if (ww[a] > 0.0) { q[a] = biomeGround(c[a], t, ns); s[a] = (off(8) ? 0.0 : q[a].h * 0.5) + ww[a]; top = max(top, s[a]); }
  for (int a = 0; a < 4; a++) if (ww[a] > 0.0) {
    float k = off(8) ? ww[a] : max(s[a] - top + 0.20, 0.0);
    g.col += q[a].col * k; g.h += q[a].h * k; g.rough += q[a].rough * k; g.sand += q[a].sand * k; g.snow += q[a].snow * k; sum += k;
    if (k > best) { best = k; g.layer = q[a].layer; }
  }
  g.col /= sum; g.h /= sum; g.rough /= sum; g.sand /= sum; g.snow /= sum;
  return g;
}
// 崖面(T28):主軸投影,權重很利,不會糊成一片
vec4 triRock(vec3 wp, vec3 dX, vec3 dY, vec3 N, float layer, float scale, out float h) {
  vec3 w = pow(abs(N), vec3(9.0)); w /= w.x + w.y + w.z; vec4 s = vec4(0.0);
  vec2 px = vec2(wp.z, -wp.y) * scale, py = wp.xz * scale, pz = vec2(wp.x, -wp.y) * scale;
  Tap tx = tapD(px, vec2(dX.z, -dX.y) * scale, vec2(dY.z, -dY.y) * scale), ty = tapD(py, dX.xz * scale, dY.xz * scale), tz = tapD(pz, vec2(dX.x, -dX.y) * scale, vec2(dY.x, -dY.y) * scale);
  if (w.x > 0.02) s += pxTap(tx, layer) * w.x; if (w.y > 0.02) s += pxTap(ty, layer) * w.y; if (w.z > 0.02) s += pxTap(tz, layer) * w.z;
  s /= (w.x > 0.02 ? w.x : 0.0) + (w.y > 0.02 ? w.y : 0.0) + (w.z > 0.02 ? w.z : 0.0);
  h = s.a; return s;
}
float villLum(vec2 uv, vec2 dx, vec2 dy) { return smoothstep(0.16, 0.62, dot(textureGrad(uVillage, uv, dx, dy).rgb, vec3(0.30, 0.59, 0.11))); }
// 村莊地面(T25):石板由畫布明度＋石縫推高度,POM＋自陰影
void villageGround(inout Surf s, vec3 wp, vec3 dX, vec3 dY, vec3 V, float dist, Tap t) {
  vec2 k = vec2(9.0, 4.5) / uVillageBox.zw, uv = (vec2(wp.x - wp.z, wp.x + wp.z) * vec2(9.0, 4.5) - uVillageBox.xy) / uVillageBox.zw;
  vec2 dx = vec2(dX.x - dX.z, dX.x + dX.z) * k, dy = vec2(dY.x - dY.z, dY.x + dY.z) * k, size = vec2(textureSize(uVillage, 0)), duv = uv; float occ = 0.0, hS = 0.0;
  int steps = int(uFx.z + 0.5); float fade = smoothstep(95.0, 50.0, dist) * (off(2) ? 0.0 : 1.0), depth = 0.085 * fade;
  if (steps > 0 && fade > 0.02) {
    vec2 P = -V.xz / max(V.y, 0.30) * depth, dW = P / float(steps), o = vec2(0.0); float st = 1.0 / float(steps), cur = 0.0, h = villLum(uv, dx, dy), ph = h, pd = 0.0;
    for (int i = 0; i < 16; i++) { if (i >= steps || cur >= 1.0 - h) break; ph = h; pd = cur; o += dW; cur += st; duv = uv + vec2(o.x - o.y, o.x + o.y) * k; h = villLum(duv, dx, dy); }
    float a = (1.0 - h) - cur, b = (1.0 - ph) - pd, w = clamp(a / (a - b - 1e-5), 0.0, 1.0); o -= dW * w; duv = uv + vec2(o.x - o.y, o.x + o.y) * k; hS = mix(h, ph, w);
    if (uSun.y > 0.04) { vec2 l = uSun.xz / max(uSun.y, 0.30) * depth * 0.8; for (int i = 1; i <= 4; i++) { vec2 q = l * float(i) * 0.25; occ = max(occ, villLum(duv + vec2(q.x - q.y, q.x + q.y) * k, dx, dy) - hS - 0.2 * float(i)); } }
  } else hS = villLum(uv, dx, dy);
  vec2 pxc = duv * size, sw = clamp((abs(dx) + abs(dy)) * size, vec2(1e-4), vec2(1.0)), sb = floor(pxc + 0.5), sp = (sb + clamp((pxc - sb) / sw, -0.5, 0.5)) / size; vec4 c = textureGrad(uVillage, sp, dx, dy);
  vec3 col = toLin(c.rgb / max(c.a, 0.02));
  // 法線:畫布明度的梯度換回世界 xz
  float bf = smoothstep(110.0, 45.0, dist); vec2 e = 1.5 / size;
  float hu = villLum(duv + vec2(e.x, 0.0), dx, dy) - villLum(duv - vec2(e.x, 0.0), dx, dy), hv = villLum(duv + vec2(0.0, e.y), dx, dy) - villLum(duv - vec2(0.0, e.y), dx, dy);
  vec2 g = vec2(hu * k.x / e.x + hv * k.y / e.y, -hu * k.x / e.x + hv * k.y / e.y) * 0.5;
  s.N = normalize(s.N - vec3(g.x, 0.0, g.y) * 0.055 * BUMP / 0.15 * bf);
  // 石面的像素微紋理:畫布上一塊石頭是平塗的,補上石粒
  vec4 m = pxTap(t, float(${PX.ROCK})); col *= mix(vec3(1.0), m.rgb * 2.0, off(1) ? 0.0 : 0.26 * smoothstep(120.0, 60.0, dist));
  s.alb = mix(s.alb, col, smoothstep(0.35, 0.65, c.a)); s.rough = mix(0.90, 0.74, hS); s.micro = clamp(occ * 2.4, 0.0, 0.8); s.ao *= mix(0.80, 1.0, smoothstep(0.0, 0.45, hS)); s.wet = hS;
}
Surf shadeGround(vec3 wp, vec3 N, float ao, vec2 texel, float dist) {
  Surf s; vec3 gN = N, V = normalize(CAM - wp), dX = dFdx(wp), dY = dFdy(wp); vec4 rk; float outer;
  Tap t = tapD(wp.xz * PXD, dX.xz * PXD, dY.xz * PXD); vec2 ns = snapTexel(t) / PXD;
  vec2 dv2 = vec2(max(${f(VB.minX)} - wp.x, wp.x - ${f(VB.maxX)}), max(${f(VB.minZ)} - wp.z, wp.z - ${f(VB.maxZ)}));
  float dv = max(dv2.x, dv2.y);                                                  // 村界外的距離(裡面是負的)
  float lat = dv2.x > dv2.y ? abs(wp.z - ${f(exitZ)}) : abs(wp.x - ${f(exitX)});
  Gnd g = wildGround(texel, t, ns, rk, outer);
  float far = smoothstep(120.0, 200.0, dist);
  s.N = N; s.emis = 0.0; s.ao = ao; s.micro = 0.0; s.alb = g.col; s.rough = g.rough; s.wet = 0.0;
  float hTop = g.h; bool village = dv < 0.0 && uHas.y > 0.5;
  if (village) { hTop = 0.0; villageGround(s, wp, dX, dY, V, dist, t); hTop = s.wet; s.wet = 0.0; }
  else {
    s.N = pxNormal(t, g.layer, N, vec3(1.0, 0.0, 0.0), vec3(0.0, 0.0, -1.0), off(8192) ? 0.0 : BUMP * 5.0);
    // 出村的路:石板往外散成土路,邊緣跟著高度咬合
    float road = smoothstep(0.55, -0.35, lat - ${f(EXIT_GAP)} + (vnoise(ns * 2.2) - 0.5) * 0.9 + max(dv - 2.0, 0.0) * 0.22) * smoothstep(5.2, 2.4, dv) * step(dv, 6.0);
    if (road > 0.003) {
      vec4 rd = pxTap(t, float(${PX.COBBLE})), dt = pxTap(t, float(${PX.LITTER})); float cb = heightBlend(dt.a * 0.8, rd.a, smoothstep(3.4, 0.8, dv + (vnoise(ns * 1.7 + 9.0) - 0.5) * 1.6), 0.25);
      vec3 rc = mix(toLin(vec3(0.60, 0.47, 0.32)) * texMul(dt), toLin(vec3(0.62, 0.57, 0.51)) * texMul(rd), cb); float rh = mix(dt.a, rd.a, cb);
      float k = heightBlend(g.h * 0.7, rh * 0.7, road, 0.22); s.alb = mix(s.alb, rc, k); s.rough = mix(s.rough, 0.86, k); hTop = mix(hTop, rh, k);
      if (k > 0.5) s.N = pxNormal(t, cb > 0.5 ? float(${PX.COBBLE}) : float(${PX.LITTER}), N, vec3(1.0, 0.0, 0.0), vec3(0.0, 0.0, -1.0), off(8192) ? 0.0 : BUMP * 5.0);
      g.sand *= 1.0 - k; g.snow *= 1.0 - k;
    }
  }
  if (off(1)) { if (!village) { int c0 = codeAt(ivec2(texel)); s.alb = toLin(BA[c0 == 1 ? 2 : c0].rgb); } s.N = N; }
  // 村莊台基的石砌擋土牆:沿牆面攤平的石磚,不做三軸混合
  bool bastion = dv > -0.03 && dv < 1.35 && lat > ${f(EXIT_GAP + 0.9)} && gN.y < 0.94;
  float cliff = village ? 0.0 : smoothstep(0.80, 0.67, gN.y + (hTop - 0.5) * 0.14);
  if (bastion) {
    bool bx = dv2.x > dv2.y; Tap bt = tapD(vec2(bx ? wp.z : wp.x, -wp.y * 1.15) * PXD, vec2(bx ? dX.z : dX.x, -dX.y * 1.15) * PXD, vec2(bx ? dY.z : dY.x, -dY.y * 1.15) * PXD); vec4 m = pxTap(bt, float(${PX.MASON}));
    vec3 oN = dv2.x > dv2.y ? vec3(wp.x > ${f((VB.minX + VB.maxX) / 2)} ? 1.0 : -1.0, 0.0, 0.0) : vec3(0.0, 0.0, wp.z > ${f((VB.minZ + VB.maxZ) / 2)} ? 1.0 : -1.0);
    vec3 mc = toLin(vec3(0.585, 0.540, 0.490)) * texMul(m) * mix(0.72, 1.0, smoothstep(0.35, 1.7, wp.y));
    float k = smoothstep(0.94, 0.89, gN.y);
    s.alb = mix(s.alb, mc, k); s.rough = mix(s.rough, 0.84, k); cliff *= 1.0 - k; hTop = mix(hTop, m.a, k);
    vec3 T = vec3(oN.z, 0.0, -oN.x); s.N = normalize(mix(s.N, pxNormal(bt, float(${PX.MASON}), normalize(gN + oN * 0.6), abs(T), vec3(0.0, 1.0, 0.0), BUMP * 6.0), k));
  }
  // 緣石:村界一圈收邊
  float kerb = smoothstep(0.20, 0.15, abs(dv + 0.10)) * step(${f(EXIT_GAP)}, lat);
  if (kerb > 0.01 && uHas.y > 0.5) {
    bool bx = dv2.x > dv2.y; float sg = bx ? sign(wp.x - ${f((VB.minX + VB.maxX) / 2)}) : sign(wp.z - ${f((VB.minZ + VB.maxZ) / 2)});
    vec4 m = pxTap(tapD(vec2(bx ? wp.z : wp.x, dv + 0.10) * PXD, (bx ? vec2(dX.z, dX.x * sg) : vec2(dX.x, dX.z * sg)) * PXD, (bx ? vec2(dY.z, dY.x * sg) : vec2(dY.x, dY.z * sg)) * PXD), float(${PX.MASON}));
    s.alb = mix(s.alb, toLin(vec3(0.66, 0.62, 0.56)) * texMul(m), kerb); cliff *= 1.0 - kerb;
  }
  float ck = 0.0;   // 崖面實際蓋掉的量(咬合後)
  if (cliff > 0.003) {
    float hR; vec4 r = triRock(wp, dX, dY, gN, float(${PX.ROCK}), PXD, hR);
    if (far > 0.0 || outer > 0.01 || wp.y > 6.0) { float h2; vec4 r2 = triRock(wp, dX, dY, gN, float(${PX.ROCK}), PXD * 0.21, h2); r2 = mix(vec4(0.5), r2, 0.62); r = mix(r, r * 0.55 + r2 * 0.45 * (0.5 + r.r), smoothstep(5.0, 9.0, wp.y) * 0.9); hR = mix(hR, h2, 0.5); }
    vec3 rc = off(1) ? toLin(rk.rgb) : toLin(rk.rgb) * texMul(r);
    rc = mix(rc, rc * vec3(0.92, 1.06, 0.80), smoothstep(0.45, 0.8, vnoise(ns * 0.7 + 4.0)) * (1.0 - g.sand) * (1.0 - g.snow) * 0.7);   // 苔
    float k = off(8) ? cliff : smoothstep(0.28, 0.72, heightBlend(hTop * 0.6, hR * 0.6, cliff, 0.20));   // 再收緊一次:遠處高度被 mip 抹平,不收會剩半透明的灰塊
    ck = k; s.alb = mix(s.alb, rc, k); s.rough = mix(s.rough, 0.86, k); s.N = normalize(mix(s.N, gN, k));
    if (!off(8192)) { vec3 an = abs(gN); bool ax = an.x > an.z; vec2 q = vec2(ax ? wp.z : wp.x, -wp.y) * PXD;
      Tap ct = tapD(q, vec2(ax ? dX.z : dX.x, -dX.y) * PXD, vec2(ax ? dY.z : dY.x, -dY.y) * PXD);
      s.N = pxNormal(ct, float(${PX.ROCK}), s.N, ax ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), BUMP * 6.0 * k); }
    g.sand *= 1.0 - k; g.snow *= 1.0 - k;
  }
  // 高山積雪:邊緣沿貼圖高度咬合
  float n1 = vnoise(ns * 0.4 + 3.0), line = mix(9.6, 5.0, g.snow) + (n1 - 0.5) * 2.6;
  float sn = smoothstep(-0.4, 1.6, wp.y - line) * smoothstep(0.46, 0.66, gN.y) * clamp(outer + g.snow + step(7.5, wp.y), 0.0, 1.0);
  if (sn > 0.003) { vec4 m = pxTap(t, float(${PX.SNOW})); float k = off(8) ? sn : heightBlend(hTop * 0.7, m.a * 0.7, sn, 0.2); s.alb = mix(s.alb, toLin(vec3(0.80, 0.85, 0.92)) * texMul(m), k); s.rough = mix(s.rough, 0.7, k); g.snow = max(g.snow, k); }
  // 海灘:水線以上一小段換成沙,再往下是濕沙
  if (!village && wp.y < 1.4 && g.snow < 0.9) {
    vec4 m = pxTap(t, float(${PX.SAND})); float b = smoothstep(1.05, 0.25, wp.y + (vnoise(ns * 1.3) - 0.5) * 0.7), k = off(8) ? b : smoothstep(0.25, 0.75, heightBlend(hTop * 0.7, m.a * 0.7, b * (1.0 - g.snow) * (1.0 - 0.85 * cliff), 0.22)) * (1.0 - ck);
    s.alb = mix(s.alb, toLin(mix(vec3(0.80, 0.70, 0.49), vec3(0.64, 0.60, 0.46), smoothstep(0.0, -2.5, wp.y))) * texMul(m), k); g.sand = max(g.sand, k);
    float ws = smoothstep(0.42, 0.05, wp.y); s.alb *= mix(1.0, 0.62, ws); s.rough = mix(s.rough, 0.42, ws * 0.8); s.wet = ws * 0.30 * step(0.0, wp.y);
  }
  // T34 閃砂:固定在世界格子上的零星亮點,做成朝向半角向量的低粗糙度小面 → 由主光照算高光,影子裡不會亮
  float spk = max(g.sand, g.snow * 0.9) * step(0.25, wp.y) * (1.0 - ck);
  if (spk > 0.02 && dist < 120.0 && !off(16)) {
    float sp = clamp(sandSparkle(wp, gN, V, uSun.xyz, 5.2, 0.085, 0.0, TIME) * 1.6, 0.0, 1.0) * spk;
    s.N = normalize(mix(s.N, normalize(V + uSun.xyz), sp)); s.rough = mix(s.rough, 0.10, sp); s.alb *= 1.0 + 0.5 * sp;
  }
  // T35 雨濕:變暗、變亮滑、石縫與低窪積水、漣漪
  if (pg_wetness > 0.01 && !off(32) && wp.y > 0.02) {
    float pd = applyWetness(s.alb, s.rough, s.N, wp, mix(1.0, village ? hTop * 0.62 : hTop * 0.75 + 0.20, smoothstep(0.955, 0.992, gN.y)), pg_wetness, pg_rain, TIME, village ? 0.85 : 0.6);
    s.wet = max(s.wet, max(village ? pd : pd * 0.6, 0.22 * pg_wetness * smoothstep(0.5, 0.95, gN.y))); s.micro *= 1.0 - pd;
  }
  return s;
}`;

// ── 建築/物件網格 ──────────────────────────────────────────────────────
// 每層:反照率紋理強度、法線強度、POM 深度(texel;0 = 不做)
const LP = { GRASS: [0.9, 5, 0], LITTER: [0.9, 5, 0], SAND: [0.9, 3, 0], SNOW: [0.8, 3, 0], ROCK: [0.95, 6, 0.9], MASON: [0.95, 6, 1.2], COBBLE: [0.95, 6, 1.2], WOOD: [0.9, 5, 0.8], THATCH: [0.70, 4, 1.0], SLATE: [0.9, 5, 0.9], PLASTER: [0.85, 2.5, 0], LEAF: [1.0, 5, 0], NEEDLE: [0.95, 4, 0], BARK: [0.95, 6, 0], CLOTH: [0.7, 2, 0], METAL: [0.6, 2, 0] };
const LPG = `const vec3 LP[16] = vec3[16](${Object.keys(PX).map(k => `vec3(${LP[k].map(v => v.toFixed(2)).join(', ')})`).join(', ')});\n`;
export const MAT_MESH = LPG + `
uniform sampler2D uCodes;
float winHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
// 夜間窗光(T38):白天壓到 10%,入夜才亮;約三成的窗不點燈。亮度拉桿 = uNight.y
float windowGain(vec3 wp) {
  float house = winHash(floor(wp.xz * 1.1 + 0.5));
  float start = 0.04 + 0.22 * house;
  float wn = smoothstep(start, start + 0.32, uNight.x);
  float litOn = mix(1.60, 4.00, uNight.y), litOff = mix(0.72, 1.20, uNight.y) * 0.35;
  // Toward midnight only the last few rooms and public lights stay bright.
  float activeRoom = step(0.30, house) * (1.0 - 0.62 * smoothstep(0.85, 1.0, uNight.x) * step(house, 0.68));
  float lit = mix(litOff, litOn, activeRoom);
  float fl = 0.95 + 0.05 * sin(uTimeP.x * 4.5 + wp.x * 2.1 + wp.z * 1.7);
  return mix(0.10, lit, wn) * fl;
}
int biomeAtXZ(vec2 t) { return int(texelFetch(uCodes, clamp(ivec2(t), ivec2(0), textureSize(uCodes, 0) - 1), 0).a * 255.0 + 0.5); }
// 生態區覆蓋(積雪/青苔/風沙):對齊 texel 的雜訊,邊緣是像素階,不是柔霧
void biomeCover(inout Surf s, vec3 gN, vec3 wp, vec3 rp, Tap t, int code, float h) {
  if (code != 7 && code != 4 && code != 5 && code != 6) return;
  float str = code == 7 ? 0.85 : (code == 6 ? 0.45 : 0.40), mn = code == 7 ? 0.52 : 0.70, span = code == 7 ? 0.34 : 0.70;
  float n1 = vnoise(rp.xz * 0.8 + 17.0), n2 = vnoise(rp.xz * 3.4 + rp.y * 1.3), nn = n1 * 0.62 + n2 * 0.38;
  float k = smoothstep(mn, mn + 0.2, gN.y + (nn - 0.5) * span + (0.5 - h) * 0.25) * str;
  if (k < 0.004) return;
  vec4 m = pxTap(t, code == 7 ? float(${PX.SNOW}) : code == 6 ? float(${PX.SAND}) : float(${PX.GRASS}));
  vec3 c = (code == 7 ? vec3(0.74, 0.80, 0.90) : (code == 6 ? vec3(0.54, 0.41, 0.24) : vec3(0.11, 0.20, 0.07))) * texMul(m);
  s.alb = mix(s.alb, c, k); s.rough = mix(s.rough, code == 7 ? 0.72 : 0.92, k); s.N = normalize(mix(s.N, gN, k * (code == 7 ? 0.6 : 0.3)));
}
// rest = 沒有被風吹動的座標(建築用本地座標 × 縮放,物件用世界座標):貼圖跟著葉子走,不會在樹冠上滑動
Surf shadeMesh(vec3 wp, vec3 rest, vec3 N, vec3 col, vec4 surf, vec4 bake, int mat, vec2 texel, float dist) {
  Surf s; vec3 gN = N, V = normalize(CAM - wp);
  int layer = clamp(int(surf.x * (255.0 / 16.0) + 0.5), 0, 15); float fl = float(layer);
  vec3 T = abs(N.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(N.z, 0.0, -N.x)), B = cross(N, T);   // B 沿坡面往上
  Tap t = tapOf(vec2(dot(rest, T), -dot(rest, B)) * PXD);
  vec3 lp = LP[layer]; bool plain = mat != 0; float hh = 0.5; s.micro = 0.0; s.N = N;
  vec4 d = vec4(0.5, 0.5, 0.5, 0.5);
  if (!plain && !off(1)) {
    int steps = off(2) ? 0 : int(uFx.z + 0.5); float fade = smoothstep(1.5, 0.75, t.w) * smoothstep(120.0, 55.0, dist), depth = lp.z * fade;
    if (steps > 0 && depth > 0.05) {
      vec3 Vt = vec3(dot(V, T), -dot(V, B), dot(V, N)), Lt = vec3(dot(uSun.xyz, T), -dot(uSun.xyz, B), dot(uSun.xyz, N));
      t.p = pomWalk(t.p, fl, Vt, depth, steps, t.dx, t.dy, hh);
      s.micro = pomShade(t.p, fl, Lt, hh, depth, steps > 8 ? 5 : 3, t.dx, t.dy) * fade;
    }
    d = pxTap(t, fl); hh = d.a;
    s.N = pxNormal(t, fl, N, T, B, off(8192) ? 0.0 : BUMP * lp.y);
  }
  s.alb = toLin(col) * mix(vec3(1.0), texMul(d), plain ? 0.0 : lp.x);
  if (layer == ${PX.MASON} || layer == ${PX.COBBLE} || layer == ${PX.SLATE}) { float l = dot(s.alb, vec3(0.3, 0.59, 0.11)); s.alb = mix(vec3(l) * vec3(1.06, 1.0, 0.92), s.alb, layer == ${PX.SLATE} ? 0.75 : 0.35); }   // 灰藍石在月光下不要變成寶藍
  if (layer == ${PX.THATCH}) { float l = dot(s.alb, vec3(0.3, 0.59, 0.11)); s.alb = mix(vec3(l), s.alb, 0.88) * vec3(0.90, 0.83, 0.80); }   // 茅草別太螢光
  s.rough = clamp(surf.y * (1.15 - 0.30 * hh), 0.12, 1.0);
  if (!plain) biomeCover(s, gN, wp, floor(rest * PXD + 0.5) / PXD, t, biomeAtXZ(texel), hh);
  s.emis = 0.0; s.wet = 0.0;
  // T27:頂點漸層假 GI。r = 凹角遮蔽、g = 高度/簷下漸層、b = 地面反光
  float occ = off(4) ? 1.0 : bake.r * bake.g;
  s.ao = mix(1.0, occ, 0.95) * mix(0.82, 1.0, smoothstep(0.0, 0.35, hh));
  s.alb *= mix(1.0, occ, 0.58); s.alb += s.alb * vec3(0.95, 0.66, 0.38) * (off(4) ? 0.0 : bake.b) * 0.85;
  if (pg_wetness > 0.01 && !off(32) && mat == 0) {
    float up = smoothstep(0.15, 0.8, gN.y);
    applyWetness(s.alb, s.rough, s.N, wp, 1.0, pg_wetness * mix(0.45, 1.0, up), pg_rain, TIME, fl == float(${PX.METAL}) || fl == float(${PX.SLATE}) ? 0.4 : 0.8);
    vec3 rip = rippleNormal(wp.xz * 1.3, TIME, pg_rain) * up * smoothstep(60.0, 30.0, dist); s.N = normalize(s.N + rip * 0.5);
    s.rough = mix(s.rough, 0.34, up * pg_wetness * 0.7); s.wet = up * pg_wetness * (surf.z > 0.05 ? 0.10 : 0.30) * mix(0.6, 1.0, hh);   // 屋頂、台階的水膜反光
  }
  if (mat == 1) { float wn = smoothstep(0.10, 0.55, uNight.x), mx = max(s.alb.r, max(s.alb.g, s.alb.b));
    s.alb = mix(s.alb, mx * vec3(1.0, 0.31, 0.050), wn * smoothstep(-0.12, 0.04, s.alb.r - s.alb.b) * 0.92);   // 無色的玻璃點燈後是燭黃色
    s.emis = (0.62 + surf.w * 0.45) * windowGain(wp); s.ao = 1.0; }
  else if (mat == 2) { s.emis = surf.w * 2.4; s.rough = min(s.rough, 0.25); }
  return s;
}`;

// ── sprite ────────────────────────────────────────────────────────────
// 掛點 T03:有法線貼圖(setNormalProvider)就用貼圖;沒有就從 alpha＋明度梯度即時算。
// 大尺度 alpha 梯度給體積(從輪廓鼓起來),小尺度明度梯度給衣褶。
export const MAT_SPRITE = `
vec3 gradNormal(vec2 aWide, vec2 aNear, vec2 lum) { return normalize(vec3(aWide * 0.95 + aNear * 0.35 + lum * 0.55, 1.0)); }
`;
