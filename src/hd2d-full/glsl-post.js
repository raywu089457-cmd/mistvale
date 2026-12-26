// hd2d-full/glsl-post.js — CoC、黃金角散景、輝光、調色(含 3D LUT)、ACES、FXAA、EASU、RCAS、最後輸出。
import { FS_HEAD, FS_BARE, QUAD_VS, NOISE_GLSL } from './glsl-common.js';

// ── 景深 ──────────────────────────────────────────────────────────────
// signed CoC:uFocus = (對焦視深 P, 死區, 移軸強度, K 像素@1080p)。近景負、遠景正;水面用水面的深度。
const COC_GLSL = `
uniform sampler2D uDepth; uniform vec2 uDofP;   // x = 這張圖的高度/1080, y = 最大 CoC(像素@1080p)
float sceneVz(vec2 uv) {
  float d = texture(uDepth, uv).r; vec3 r = viewRay(uv);
  float vz = d >= 1.0 ? FAR_Z : depthToVz(d), tw = r.y < -1e-5 ? -CAM.y / r.y : FAR_Z;
  return min(min(vz, tw), FAR_Z);
}
float cocAt(vec2 uv, float vz) {
  float s = (vz - uFocus.x) / max(vz, 0.1);
  s = sign(s) * max(0.0, abs(s) - uFocus.y);
  float t = uv.y * uView.y - (uView.y - uCamU.w);            // 離對焦水平線的距離(css px,上正下負)
  float band = max(0.0, abs(t) / uView.y - 0.29) * uFocus.z; // T18:移軸併進同一個 CoC
  s *= s > 0.0 ? 0.62 : 1.0;                                 // 遠景糊少一點,看得出是什麼
  s += (t > 0.0 ? band : -band) * smoothstep(0.0, 0.05, abs(s) + band * 0.5);
  return clamp(s * uFocus.w, -uDofP.y, uDofP.y) * uDofP.x;
}`;
export const DOF_PRE_FS = FS_HEAD + COC_GLSL + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx;
void main() {
  vec3 c = vec3(0.0); float w = 0.0, coc = 0.0, mx = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUV + (vec2(i & 1, i >> 1) - 0.5) * uPx; float z = sceneVz(uv), k = cocAt(uv, z);
    vec3 s = min(textureLod(uTex, uv, 0.0).rgb, vec3(24.0)); float q = 1.0 / (1.0 + max(s.r, max(s.g, s.b)) * 0.25);
    c += s * q; w += q;
    if (abs(k) > mx) { mx = abs(k); coc = k; }
  }
  o = vec4(c / w, coc);   // alpha = 全解析像素的 CoC
}`;
export const DOF_GATHER_FS = n => FS_HEAD + NOISE_GLSL + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform float uMax;
void main() {
  vec4 c0 = texture(uTex, vUV); float cen = abs(c0.a);
  vec3 col = c0.rgb; float tot = 1.0, nearW = 0.0;
  float a0 = ign(gl_FragCoord.xy) * 6.2831853;
  const int NS = ${n};
  for (int i = 0; i < NS; i++) {
    float t = (float(i) + 0.5) / float(NS), r = sqrt(t) * uMax, an = float(i) * 2.3999632 + a0;
    vec4 s = textureLod(uTex, vUV + vec2(cos(an), sin(an)) * r * uPx, 0.0);
    float sz = abs(s.a);
    if (s.a > c0.a) sz = min(sz, cen * 2.0);                 // 後面的東西不會糊到前面清楚的東西上
    float m = smoothstep(r - 1.0, r + 1.0, sz);
    col += mix(col / tot, s.rgb, m); tot += 1.0;
    if (s.a < -0.5) nearW += smoothstep(r - 1.0, r + 1.0, -s.a);
  }
  o = vec4(col / tot, clamp(nearW / float(NS) * 2.2, 0.0, 1.0));
}`;
export const DOF_BLUR_FS = FS_BARE + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx;
void main() {
  vec4 s = texture(uTex, vUV) * 4.0;
  s += (texture(uTex, vUV + vec2(uPx.x, 0)) + texture(uTex, vUV - vec2(uPx.x, 0)) + texture(uTex, vUV + vec2(0, uPx.y)) + texture(uTex, vUV - vec2(0, uPx.y))) * 2.0;
  s += texture(uTex, vUV + uPx) + texture(uTex, vUV - uPx) + texture(uTex, vUV + vec2(uPx.x, -uPx.y)) + texture(uTex, vUV + vec2(-uPx.x, uPx.y));
  o = s / 16.0;
}`;
export const DOF_COMP_FS = FS_HEAD + COC_GLSL + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform sampler2D uBlur;
void main() {
  vec3 s = texture(uTex, vUV).rgb; vec4 b = texture(uBlur, vUV);
  float c = cocAt(vUV, sceneVz(vUV));
  float k = max(smoothstep(0.5, 2.2, abs(c)), c < 0.5 ? b.a * smoothstep(0.02, 0.4, b.a) : 0.0);
  o = vec4(mix(s, b.rgb, k), 1.0);
}`;

// ── 輝光 ──────────────────────────────────────────────────────────────
export const BLOOM_PRE_FS = FS_BARE + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform vec2 uThr;   // 門檻, 軟膝
vec3 pick(vec2 uv) {
  vec3 c = min(texture(uTex, uv).rgb, vec3(30.0)); float l = max(c.r, max(c.g, c.b));
  float s = clamp(l - uThr.x + uThr.y, 0.0, 2.0 * uThr.y); s = s * s / (4.0 * uThr.y + 1e-4);
  return c * max(s, l - uThr.x) / max(l, 1e-4);
}
void main() {   // Karis 平均:單顆超亮像素不會閃
  vec3 s = vec3(0.0); float w = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 c = pick(vUV + vec2(x, y) * uPx); float k = (2.0 - abs(float(x))) * (2.0 - abs(float(y))) / (1.0 + max(c.r, max(c.g, c.b)));
    s += c * k; w += k;
  }
  o = vec4(s / w, 1.0);
}`;
export const BLOOM_DOWN_FS = FS_BARE + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx;
vec3 T(float x, float y) { return texture(uTex, vUV + vec2(x, y) * uPx).rgb; }
void main() {   // 13-tap
  vec3 a = T(-2., 2.), b = T(0., 2.), c = T(2., 2.), d = T(-2., 0.), e = T(0., 0.), f = T(2., 0.), g = T(-2., -2.), h = T(0., -2.), i = T(2., -2.);
  vec3 j = T(-1., 1.), k = T(1., 1.), l = T(-1., -1.), m = T(1., -1.);
  o = vec4(e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125, 1.0);
}`;
export const BLOOM_UP_FS = FS_BARE + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform float uK;
void main() {
  vec3 s = texture(uTex, vUV).rgb * 4.0;
  for (int i = 0; i < 4; i++) { vec2 d = vec2(i < 2 ? 1.0 : -1.0, (i & 1) == 0 ? 1.0 : -1.0); s += texture(uTex, vUV + d * uPx).rgb; s += texture(uTex, vUV + (i < 2 ? vec2(d.x, 0.0) * d.y : vec2(0.0, d.y) ) * uPx).rgb * 2.0; }
  o = vec4(s / 16.0 * uK, 1.0);
}`;

// ── 調色:曝光 → 輝光合成 → ACES → sRGB OETF → 3D LUT(顯示域)→ 暗角 ───────────────
export const GRADE_FS = FS_HEAD + `
in vec2 vUV; out vec4 o;
uniform sampler2D uTex; uniform sampler2D uBloom; uniform sampler2D uG2;
uniform vec4 uPost;   // (曝光, 輝光, 暗角, 飽和)
uniform vec4 uScr;    // (手機組 0/1, 雨濕氣 0..1, 畫面色調開 0/1, 保留)
uniform sampler3D uLutA; uniform sampler3D uLutB; uniform sampler3D uLutC; uniform sampler3D uLutD; uniform vec4 uLutP;   // x = 強度, y = A→B 混合, z = 格數, w = 上一個地區(C、D)的份量
vec3 aces(vec3 c) {
  const mat3 I = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 O = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  c = I * c; c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(O * c, 0.0, 1.0);
}
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 lut(sampler3D t, vec3 c) { return textureLod(t, c * ((uLutP.z - 1.0) / uLutP.z) + 0.5 / uLutP.z, 0.0).rgb; }
// 畫面色調疊層(原本是 DOM 的 CSS 漸層 #screen-grade 與 #rain-tint;瀏覽器會替 CSS 漸層加一層固定在螢幕格的 ordered dither,
// 靜止畫面會多出 ±0.5 階的 2×2/4×4 網點)。改在這裡用同樣的色標、同樣的預乘 alpha 內插算,最後只剩輸出端那一層 TPDF。
vec4 pmA(vec3 rgb, float a) { return vec4(rgb / 255.0 * a, a); }
vec3 screenOverlay(vec3 c, vec2 top) {     // top = 左上為原點的 0..1 座標
  bool mob = uScr.x > 0.5; float y = top.y;
  if (uScr.z > 0.5) {
    vec4 Ly = y < 0.22 ? mix(pmA(vec3(255.0, 206.0, 140.0), mob ? 0.06 : 0.07), vec4(0.0), y / 0.22)
            : y < (mob ? 0.66 : 0.64) ? vec4(0.0)
            : mix(vec4(0.0), vec4(0.0, 0.0, 0.0, mob ? 0.22 : 0.26), (y - (mob ? 0.66 : 0.64)) / (1.0 - (mob ? 0.66 : 0.64)));
    c = Ly.rgb + c * (1.0 - Ly.a);
    vec2 rr = mob ? vec2(1.04, 0.82) : vec2(0.96, 0.78);
    float d = length(vec2((top.x - 0.5) / rr.x, (y - 0.44) / rr.y));
    float s0 = mob ? 0.42 : 0.38, s1 = mob ? 0.74 : 0.70;
    vec4 m1 = pmA(vec3(12.0, 8.0, 3.0), mob ? 0.18 : 0.20), m2 = pmA(vec3(6.0, 4.0, 2.0), mob ? 0.44 : 0.50);
    vec4 Rd = d < s0 ? vec4(0.0) : d < s1 ? mix(vec4(0.0), m1, (d - s0) / (s1 - s0)) : d < 1.0 ? mix(m1, m2, (d - s1) / (1.0 - s1)) : m2;
    c = Rd.rgb + c * (1.0 - Rd.a);
  }
  if (uScr.y > 0.002) {
    vec4 Tt = mix(pmA(vec3(122.0, 152.0, 176.0), 0.10), pmA(vec3(78.0, 100.0, 122.0), 0.17), y) * uScr.y;
    c = Tt.rgb + c * (1.0 - Tt.a);
  }
  return c;
}
void main() {
  vec3 c = texture(uTex, vUV).rgb + texture(uBloom, vUV).rgb * uPost.y;
  vec2 q = (vUV - 0.5) * vec2(min(uView.x / uView.y, 1.6), 1.0);
  c *= uPost.x;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(vec3(0.0), mix(vec3(l), c, uPost.w));
  c = toSrgb(aces(c));
  if (uLutP.x > 0.001) {
    vec3 t = mix(lut(uLutA, c), lut(uLutB, c), uLutP.y);
    if (uLutP.w > 0.001) t = mix(t, mix(lut(uLutC, c), lut(uLutD, c), uLutP.y), uLutP.w);
    c = mix(c, t, uLutP.x);
  }
  c *= 1.0 - uPost.z * smoothstep(0.35, 1.05, length(q));
  c = screenOverlay(c, vec2(vUV.x, 1.0 - vUV.y));
  o = vec4(c, (int(texture(uG2, vUV).a * 255.0 + 0.5) & 1) != 0 ? 0.0 : 1.0);   // alpha = FXAA 可不可以動這個像素
}`;

// ── FXAA(略過 sprite)──────────────────────────────────────────────────
export const FXAA_FS = FS_BARE + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx;
float L(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec4 m = texture(uTex, vUV); o = vec4(m.rgb, 1.0);
  if (m.a < 0.5) return;
  float lm = L(m.rgb), n = L(textureOffset(uTex, vUV, ivec2(0, 1)).rgb), s = L(textureOffset(uTex, vUV, ivec2(0, -1)).rgb), e = L(textureOffset(uTex, vUV, ivec2(1, 0)).rgb), w = L(textureOffset(uTex, vUV, ivec2(-1, 0)).rgb);
  float mx = max(lm, max(max(n, s), max(e, w))), mn = min(lm, min(min(n, s), min(e, w))), rng = mx - mn;
  if (rng < max(0.035, mx * 0.10)) return;
  float nw = L(textureOffset(uTex, vUV, ivec2(-1, 1)).rgb), ne = L(textureOffset(uTex, vUV, ivec2(1, 1)).rgb), sw = L(textureOffset(uTex, vUV, ivec2(-1, -1)).rgb), se = L(textureOffset(uTex, vUV, ivec2(1, -1)).rgb);
  float hE = abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * lm) + abs(sw + se - 2.0 * s), vE = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * lm) + abs(ne + se - 2.0 * e);
  bool hor = hE >= vE; float a = hor ? n : e, b = hor ? s : w, ga = abs(a - lm), gb = abs(b - lm);
  vec2 stepN = hor ? vec2(0.0, uPx.y) : vec2(uPx.x, 0.0), dir = hor ? vec2(uPx.x, 0.0) : vec2(0.0, uPx.y);
  if (ga < gb) stepN = -stepN;
  float avg = 0.5 * (lm + (ga >= gb ? a : b)), g = max(ga, gb) * 0.25;
  vec2 uv = vUV + stepN * 0.5, p1 = uv - dir, p2 = uv + dir; float e1 = L(texture(uTex, p1).rgb) - avg, e2 = L(texture(uTex, p2).rgb) - avg;
  bool d1 = abs(e1) >= g, d2 = abs(e2) >= g;
  for (int i = 0; i < 6 && !(d1 && d2); i++) {
    float st = i < 3 ? 1.0 : 2.0;
    if (!d1) { p1 -= dir * st; e1 = L(texture(uTex, p1).rgb) - avg; d1 = abs(e1) >= g; }
    if (!d2) { p2 += dir * st; e2 = L(texture(uTex, p2).rgb) - avg; d2 = abs(e2) >= g; }
  }
  float l1 = hor ? vUV.x - p1.x : vUV.y - p1.y, l2 = hor ? p2.x - vUV.x : p2.y - vUV.y, dm = min(l1, l2);
  bool ok = ((l1 < l2 ? e1 : e2) < 0.0) != (lm - avg < 0.0);
  float off = ok ? 0.5 - dm / (l1 + l2) : 0.0;
  float sub = clamp(abs(((n + s + e + w) * 2.0 + nw + ne + sw + se) / 12.0 - lm) / rng, 0.0, 1.0); sub = sub * sub * (3.0 - 2.0 * sub); off = max(off, sub * sub * 0.45);
  o = vec4(texture(uTex, vUV + stepN * off).rgb, 1.0);
}`;

// ── 超解析放大(T39):沿邊緣方向拉長的 12 次取樣核＋去振鈴夾制 ────────────────────
export const EASU_FS = FS_BARE + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uSrc;
vec3 F(ivec2 p) { return texelFetch(uTex, clamp(p, ivec2(0), ivec2(uSrc) - 1), 0).rgb; }
float L(vec3 c) { return c.g + 0.5 * (c.r + c.b); }
void main() {
  vec2 pp = vUV * uSrc - 0.5, f = fract(pp); ivec2 b = ivec2(floor(pp));
  vec3 c[12]; ivec2 k[12] = ivec2[12](ivec2(0, -1), ivec2(1, -1), ivec2(-1, 0), ivec2(0, 0), ivec2(1, 0), ivec2(2, 0), ivec2(-1, 1), ivec2(0, 1), ivec2(1, 1), ivec2(2, 1), ivec2(0, 2), ivec2(1, 2));
  float l[12];
  for (int i = 0; i < 12; i++) { c[i] = F(b + k[i]); l[i] = L(c[i]); }
  // 四個角各估一次梯度,依位置雙線性加權
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  vec2 d = vec2(0.0); float len = 0.0;
  vec2 g; float mx;
  g = vec2(l[4] - l[2], l[7] - l[0]); mx = max(max(abs(l[4] - l[3]), abs(l[3] - l[2])), max(abs(l[7] - l[3]), abs(l[3] - l[0]))); d += g * w.x; len += w.x * clamp(max(abs(g.x), abs(g.y)) / max(mx, 1e-3), 0.0, 1.0);
  g = vec2(l[5] - l[3], l[8] - l[1]); mx = max(max(abs(l[5] - l[4]), abs(l[4] - l[3])), max(abs(l[8] - l[4]), abs(l[4] - l[1]))); d += g * w.y; len += w.y * clamp(max(abs(g.x), abs(g.y)) / max(mx, 1e-3), 0.0, 1.0);
  g = vec2(l[8] - l[6], l[10] - l[3]); mx = max(max(abs(l[8] - l[7]), abs(l[7] - l[6])), max(abs(l[10] - l[7]), abs(l[7] - l[3]))); d += g * w.z; len += w.z * clamp(max(abs(g.x), abs(g.y)) / max(mx, 1e-3), 0.0, 1.0);
  g = vec2(l[9] - l[7], l[11] - l[4]); mx = max(max(abs(l[9] - l[8]), abs(l[8] - l[7])), max(abs(l[11] - l[8]), abs(l[8] - l[4]))); d += g * w.w; len += w.w * clamp(max(abs(g.x), abs(g.y)) / max(mx, 1e-3), 0.0, 1.0);
  float dl = dot(d, d); d = dl < 1e-5 ? vec2(1.0, 0.0) : d * inversesqrt(dl);
  len *= len;
  float st = 1.0 / max(abs(d.x), abs(d.y)); vec2 sc = vec2(1.0 + (st - 1.0) * len, 1.0 - 0.5 * len); float lob = 0.5 - 0.29 * len;
  vec3 s = vec3(0.0), mn = min(min(c[3], c[4]), min(c[7], c[8])), mxc = max(max(c[3], c[4]), max(c[7], c[8])); float tw = 0.0;
  for (int i = 0; i < 12; i++) {
    vec2 v = vec2(k[i]) - f; v = vec2(dot(v, d), dot(v, vec2(-d.y, d.x))) * sc;
    float r2 = min(dot(v, v), 1.0 / lob), a = 0.4 * r2 - 1.0, q = lob * r2 - 1.0;
    float wt = (1.5625 * a * a - 0.5625) * q * q; s += c[i] * wt; tw += wt;
  }
  o = vec4(clamp(s / tw, mn, mxc), 1.0);
}`;
export const RCAS_FS = FS_BARE + NOISE_GLSL + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform float uSharp; uniform float uNoTpdf; uniform vec3 uRetro;   // retro: x = 開, yz = 內部解析度
void main() {
  vec3 e = texture(uTex, vUV).rgb, r = e;
  if (uSharp > 0.001) {
    vec3 b = texture(uTex, vUV + vec2(0, uPx.y)).rgb, d = texture(uTex, vUV - vec2(uPx.x, 0)).rgb, f = texture(uTex, vUV + vec2(uPx.x, 0)).rgb, h = texture(uTex, vUV - vec2(0, uPx.y)).rgb;
    vec3 mn = min(min(b, d), min(f, h)), mx = max(max(b, d), max(f, h));
    vec3 hMin = min(mn, e) / (4.0 * mx + 1e-4), hMax = (1.0 - max(mx, e)) / (4.0 * mn - 4.0 - 1e-4);
    vec3 lo = max(-hMin, hMax); float lobe = max(-0.1875, min(max(lo.r, max(lo.g, lo.b)), 0.0)) * uSharp;
    r = (lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0);
  }
  if (uRetro.x > 0.5) {   // 「像素顆粒(復古抖動)」設定開啟時才有
    ivec2 q = ivec2(vUV * uRetro.yz) & 3; const int B[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
    r = floor(r * 24.0 + (float(B[q.y * 4 + q.x]) + 0.5) / 16.0) / 24.0;
  }
  // 8-bit 輸出前的 TPDF ±0.5 LSB 去色帶(肉眼看不見)
  float t = hash12(gl_FragCoord.xy) + hash12(gl_FragCoord.xy + 61.7) - 1.0;
  o = vec4(r + t * 0.5 / 255.0 * (1.0 - uNoTpdf), 1.0);
}`;

// ── 除錯檢視 ───────────────────────────────────────────────────────────
export const DEBUG_VIEWS = ['', 'albedo', 'normal', 'depth', 'rough', 'ao', 'shadow', 'coc', 'bloom', 'emis', 'flags', 'lit', 'terrain'];
export const DEBUG_FS = FS_HEAD + COC_GLSL + `
in vec2 vUV; out vec4 o; uniform int uMode; uniform sampler2D uTex; uniform sampler2D uG0; uniform sampler2D uG1; uniform sampler2D uG2; uniform sampler2D uAO;
void main() {
  vec3 c = vec3(0.0);
  if (uMode == 1) c = texture(uG0, vUV).rgb;
  else if (uMode == 2) c = texture(uG1, vUV).xyz * 0.5 + 0.5;
  else if (uMode == 3) c = vec3(pow(clamp(depthToVz(texture(uDepth, vUV).r) / (uFocus.x * 2.5), 0.0, 1.0), 0.8));
  else if (uMode == 4) c = vec3(texture(uG1, vUV).w);
  else if (uMode == 5) c = vec3(texture(uAO, vUV).r * texture(uG2, vUV).g);
  else if (uMode == 6) c = texture(uTex, vUV).rgb;
  else if (uMode == 7) { float k = cocAt(vUV, sceneVz(vUV)) / (uDofP.y * uDofP.x); c = k > 0.0 ? vec3(0.1, 0.3, 1.0) * k : vec3(1.0, 0.35, 0.1) * -k; }
  else if (uMode == 8 || uMode == 11) c = texture(uTex, vUV).rgb;
  else if (uMode == 9) c = vec3(texture(uG2, vUV).r);
  else { int f = int(texture(uG2, vUV).a * 255.0 + 0.5); vec3 wp = worldAt(vUV, depthToVz(texture(uDepth, vUV).r)); c = vec3((f & 1) != 0, (f & 2) != 0, (f & 4) != 0 ? (wp.y > -0.02 ? 1.0 : 0.5) : 0.0); }
  o = vec4(c, 1.0);
}`;

export const POST_PROGRAMS = tap => [
  ['dofPre', QUAD_VS, DOF_PRE_FS], ['dofGather', QUAD_VS, DOF_GATHER_FS(tap)], ['dofBlur', QUAD_VS, DOF_BLUR_FS], ['dofComp', QUAD_VS, DOF_COMP_FS],
  ['bloomPre', QUAD_VS, BLOOM_PRE_FS], ['bloomDown', QUAD_VS, BLOOM_DOWN_FS], ['bloomUp', QUAD_VS, BLOOM_UP_FS],
  ['grade', QUAD_VS, GRADE_FS], ['fxaa', QUAD_VS, FXAA_FS], ['easu', QUAD_VS, EASU_FS], ['rcas', QUAD_VS, RCAS_FS], ['debug', QUAD_VS, DEBUG_FS],
];
