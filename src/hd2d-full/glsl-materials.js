// hd2d-full/glsl-materials.js — 材質函式庫(T24–T38 的掛點都在這)。
// 每個函式一段、可單獨編譯。第 1 波先把既有的地表/建築材質搬過來;第 2 波在標了「掛點」的函式裡補。
// 貼圖約定:uCwA = 11 層細節反照率(NEAREST 放大),uCwH = 同一份的高度(LINEAR,alpha = 高度)。
import { NOISE_GLSL, SHARP_GLSL } from './glsl-common.js';
import { L_ROCK, L_MASON, L_COBBLE, L_DIRT } from '../cw-materials.js';

export const MAT_COMMON = NOISE_GLSL + SHARP_GLSL + `
uniform sampler2DArray uCwA; uniform sampler2DArray uCwH;
// 掛點 T31:全場法線強度(uAmbGnd.w)
#define BUMP uAmbGnd.w
struct Surf { vec3 alb; vec3 N; float rough; float emis; float ao; float wet; };
vec3 toLin(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
vec3 detailMul(vec4 d, float k, float gamma) { return mix(vec3(1.0), pow(max(d.rgb * 2.0, vec3(0.04)), vec3(gamma)), k); }
vec3 bumpN(vec3 dPx, vec3 dPy, vec3 N, float dx, float dy, float sc) {
  vec3 R1 = cross(dPy, N), R2 = cross(N, dPx);
  float det = dot(dPx, R1);
  if (abs(det) < 1e-12) return N;
  return normalize(abs(det) * N - sc * sign(det) * (dx * R1 + dy * R2));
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
export const MAT_GROUND = `
uniform sampler2D uGround; uniform sampler2D uVillage; uniform sampler2D uCodes;
uniform vec4 uGroundBox; uniform vec4 uVillageBox; uniform vec2 uHas;   // x = 有地表畫布, y = 有村莊畫布
// 生態區權重:雙線性,邊界不會有 0.5 單位的階梯。回傳 (村莊, 沙漠, 雪/山頂/外島, 外島)
vec4 biomeW(int c) { return vec4(c == 1 ? 1.0 : 0.0, c == 6 ? 1.0 : 0.0, (c == 7 || c == 8 || c == 10) ? 1.0 : 0.0, c == 10 ? 1.0 : 0.0); }
int codeAt(ivec2 i) { return int(texelFetch(uCodes, clamp(i, ivec2(0), textureSize(uCodes, 0) - 1), 0).a * 255.0 + 0.5); }
vec4 biomeWeights(vec2 t, out float snowLand) {
  vec2 p = t - 0.5; ivec2 i = ivec2(floor(p)); vec2 f = p - vec2(i);
  int a = codeAt(i), b = codeAt(i + ivec2(1, 0)), c = codeAt(i + ivec2(0, 1)), d = codeAt(i + ivec2(1, 1));
  float w00 = (1.0 - f.x) * (1.0 - f.y), w10 = f.x * (1.0 - f.y), w01 = (1.0 - f.x) * f.y, w11 = f.x * f.y;
  snowLand = (a == 7 ? w00 : 0.0) + (b == 7 ? w10 : 0.0) + (c == 7 ? w01 : 0.0) + (d == 7 ? w11 : 0.0);
  return biomeW(a) * w00 + biomeW(b) * w10 + biomeW(c) * w01 + biomeW(d) * w11;
}
// 掛點 T32(草/土/石/雪高度混合)、T25(石板路 POM)、T34(閃砂)、T30(焦散)、T35(濕潤)
vec3 groundAlbedo(vec3 wp, vec4 bw, float ny) {
  vec2 iso = vec2((wp.x - wp.z) * 9.0, (wp.x + wp.z) * 4.5);
  float n = vnoise(wp.xz * 0.9) * 0.6 + vnoise(wp.xz * 2.7) * 0.4;
  vec3 col = mix(vec3(0.30, 0.46, 0.24), vec3(0.38, 0.54, 0.26), n);
  col = mix(col, vec3(0.84, 0.68, 0.42), bw.y);
  col = mix(col, mix(vec3(0.36, 0.42, 0.36), vec3(0.46, 0.48, 0.44), n), bw.w);
  if (uHas.x > 0.5) {
    vec2 g = (iso - uGroundBox.xy) / uGroundBox.zw;
    vec2 e = smoothstep(vec2(0.0), vec2(0.03), g) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - g);
    vec4 t = texSharp(uGround, g);
    col = mix(col, t.rgb, e.x * e.y);
  }
  if (uHas.y > 0.5) {
    vec2 v = (iso - uVillageBox.xy) / uVillageBox.zw;
    vec4 t = texSharp(uVillage, v);
    float inside = (v.x > 0.0 && v.x < 1.0 && v.y > 0.0 && v.y < 1.0) ? 1.0 : 0.0;
    col = mix(col, t.rgb / max(t.a, 0.02), smoothstep(0.3, 0.7, t.a) * inside * smoothstep(0.80, 0.93, ny));   // 村莊圖層的草邊不要流到斜坡上
  }
  return col;
}
vec3 groundBlur(vec3 wp, vec3 colLin) {
  if (uHas.x < 0.5) return pow(colLin, vec3(1.0 / 2.2));
  vec2 g = (vec2((wp.x - wp.z) * 9.0, (wp.x + wp.z) * 4.5) - uGroundBox.xy) / uGroundBox.zw;
  vec2 e = smoothstep(vec2(0.0), vec2(0.06), g) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - g);
  return mix(pow(colLin, vec3(1.0 / 2.2)), textureLod(uGround, clamp(g, 0.0, 1.0), 4.5).rgb, e.x * e.y);
}
// 掛點 T28:三軸投影(懸崖、岩石)
vec4 triDetail(vec3 wp, vec3 N, float layer, float s) {
  vec3 w = pow(abs(N), vec3(5.0)); w /= w.x + w.y + w.z;
  return texture(uCwA, vec3(wp.zy * s, layer)) * w.x + texture(uCwA, vec3(wp.xz * s, layer)) * w.y + texture(uCwA, vec3(wp.xy * s, layer)) * w.z;
}
float triHeight(vec3 wp, vec3 N, float layer, float s) {
  vec3 w = pow(abs(N), vec3(5.0)); w /= w.x + w.y + w.z;
  return texture(uCwH, vec3(wp.zy * s, layer)).a * w.x + texture(uCwH, vec3(wp.xz * s, layer)).a * w.y + texture(uCwH, vec3(wp.xy * s, layer)).a * w.z;
}
Surf shadeGround(vec3 wp, vec3 N, float ao, vec2 texel, float dist) {
  Surf s; float snowLand;
  vec4 bw = biomeWeights(texel, snowLand);
  vec3 col = toLin(groundAlbedo(wp, bw, N.y)), gN = N;
  col *= mix(1.9, 1.0, smoothstep(0.0, 0.075, dot(col, vec3(0.30, 0.59, 0.11))));   // 密林底色太黑，抬暗部免得夜裡整片死黑
  col = mix(vec3(dot(col, vec3(0.30, 0.59, 0.11))), col, mix(0.84, 1.0, smoothstep(0.35, 0.8, bw.x)));   // 野外底色原圖偏螢光，收一點
  float near = smoothstep(150.0, 45.0, dist);
  float n1 = vnoise(wp.xz * 0.55 + 3.0), n2 = vnoise(wp.xz * 2.3 - 9.0);
  float cliff = smoothstep(0.90, 0.70, N.y + (n2 - 0.5) * 0.08);
  float layer = bw.x > 0.5 ? float(${L_MASON}) : float(${L_ROCK}), sc = bw.x > 0.5 ? 0.40 : 0.34;
  vec3 rock = mix(vec3(0.245, 0.215, 0.205), vec3(0.335, 0.300, 0.275), n1);
  rock = mix(rock, mix(vec3(0.40, 0.235, 0.115), vec3(0.56, 0.36, 0.18), n1), bw.y);
  rock = mix(rock, mix(vec3(0.27, 0.32, 0.42), vec3(0.40, 0.46, 0.56), n1), snowLand);
  rock = mix(rock, vec3(0.315, 0.275, 0.235), bw.x);
  rock = mix(rock, toLin(groundBlur(wp, col)) * 0.92, 0.88 * (1.0 - bw.x) * (1.0 - bw.w) * smoothstep(0.50, 0.78, gN.y) * smoothstep(7.0, 4.0, wp.y));   // 緩坡用周圍地面的平均色＋三軸細節:不會突然變灰,也沒有拉長的紋理
  rock *= 0.90 + 0.20 * smoothstep(0.35, 0.65, vnoise(vec2(wp.y * 1.5 + n2 * 0.5, n1 * 2.0)));   // 柔和的岩層
  rock *= detailMul(triDetail(wp, N, layer, sc), 0.80 * smoothstep(105.0, 40.0, dist), 1.35);
  float h = triHeight(wp, N, layer, sc);
  N = normalize(mix(N, bumpN(dFdx(wp), dFdy(wp), N, dFdx(h), dFdy(h), BUMP * 1.6 * smoothstep(105.0, 40.0, dist)), cliff));
  // 平地的微細節:很輕,只給近景一點質地
  vec4 d = texture(uCwA, vec3(wp.xz * (bw.x > 0.5 ? 0.46 : 0.32), bw.x > 0.5 ? float(${L_COBBLE}) : float(${L_DIRT})));
  col *= detailMul(d, (bw.x > 0.5 ? 0.16 : 0.12) * near, 1.2);
  col *= 0.94 + 0.12 * n1;      // 大尺度明暗,避免整片一樣平
  col = mix(col, rock, cliff);
  // 高山積雪
  float line = mix(9.8 + (n1 - 0.5) * 2.4, 5.2 + (n1 - 0.5) * 1.2, snowLand);
  float snow = smoothstep(0.0, 2.2, wp.y - line) * smoothstep(0.50, 0.66, gN.y) * clamp(bw.z, 0.0, 1.0);
  col = mix(col, vec3(0.80, 0.84, 0.90), snow);
  // 水線附近:濕沙變暗
  float shore = smoothstep(0.75, 0.05, wp.y) * (1.0 - bw.x);
  col *= mix(1.0, 0.72, shore);
  s.alb = col; s.N = N; s.emis = 0.0; s.ao = ao;
  s.rough = mix(mix(0.92, 0.82, cliff), 0.65, max(snow * 0.6, shore * 0.8));
  s.wet = shore;
  return s;
}`;

// ── 建築/物件網格 ──────────────────────────────────────────────────────
export const MAT_MESH = `
uniform sampler2D uCodes;
float winHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
// 夜間窗光(T38):白天壓到 10%,入夜才亮;約三成的窗不點燈。亮度拉桿 = uNight.y
float windowGain(vec3 wp) {
  float wn = smoothstep(0.10, 0.55, uNight.x);
  float litOn = mix(1.15, 3.20, uNight.y), litOff = mix(0.72, 1.20, uNight.y) * 0.35;
  float lit = mix(litOff, litOn, step(0.30, winHash(floor(wp.xz * 1.1 + 0.5))));
  float fl = 0.95 + 0.05 * sin(uTimeP.x * 4.5 + wp.x * 2.1 + wp.z * 1.7);
  return mix(0.10, lit, wn) * fl;
}
int biomeAtXZ(vec2 t) { return int(texelFetch(uCodes, clamp(ivec2(t), ivec2(0), textureSize(uCodes, 0) - 1), 0).a * 255.0 + 0.5); }
// 生態區覆蓋(積雪/青苔/風沙)
void biomeCover(inout vec3 alb, inout float rough, inout vec3 N, vec3 gN, vec3 wp, int code, float emis) {
  if (code != 7 && code != 4 && code != 5 && code != 6) return;
  float str = code == 7 ? 0.80 : (code == 6 ? 0.45 : 0.36), mn = code == 7 ? 0.52 : 0.70, span = code == 7 ? 0.34 : 0.70;
  vec3 c = code == 7 ? vec3(0.74, 0.80, 0.90) : (code == 6 ? vec3(0.54, 0.41, 0.24) : vec3(0.11, 0.20, 0.07));
  float n1 = vnoise(wp.xz * 0.8 + 17.0), n2 = vnoise(wp.xz * 3.4 + wp.y * 1.3), nn = n1 * 0.62 + n2 * 0.38;
  float k = smoothstep(mn, mn + 0.2, N.y + (nn - 0.5) * span) * str * (1.0 - clamp(emis * 20.0, 0.0, 1.0));
  alb = mix(alb, c * (0.9 + 0.2 * n1), k); rough = mix(rough, code == 7 ? 0.72 : 0.92, k);
  N = normalize(mix(N, gN, k * (code == 7 ? 0.75 : 0.35)));
}
// 掛點 T25(木板/石牆 POM)、T27(頂點色漸層假 GI,目前用離地高度近似)、T35(濕潤)
Surf shadeMesh(vec3 wp, vec3 N, vec3 col, vec4 surf, vec2 uv, int mat, vec2 texel, float h0, float dist) {
  Surf s; vec3 gN = N;
  float layer = floor(surf.x * (255.0 / 16.0) + 0.5), near = smoothstep(120.0, 40.0, dist);
  vec4 d = texture(uCwA, vec3(uv, layer));
  s.alb = toLin(col) * detailMul(d, mix(0.30, 0.52, near), 1.05);
  s.rough = clamp(surf.y * (1.15 - 0.30 * d.a), 0.12, 1.0);
  float hC = texture(uCwH, vec3(uv, layer)).a;
  N = bumpN(dFdx(wp), dFdy(wp), N, dFdx(hC), dFdy(hC), BUMP * 0.55 * near);
  if (mat != 1 && mat != 3) biomeCover(s.alb, s.rough, N, gN, wp, biomeAtXZ(texel), surf.w);
  s.N = N; s.emis = 0.0; s.wet = 0.0;
  s.ao = mix(0.62, 1.0, smoothstep(-0.1, 1.3, wp.y - h0)) * mix(0.86, 1.0, smoothstep(-0.6, 0.2, gN.y));
  if (mat == 1) { float wn = smoothstep(0.10, 0.55, uNight.x), mx = max(s.alb.r, max(s.alb.g, s.alb.b));
    s.alb = mix(s.alb, mx * vec3(1.0, 0.40, 0.085), wn * smoothstep(-0.12, 0.04, s.alb.r - s.alb.b) * 0.92);   // 無色的玻璃點燈後是燭黃色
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
