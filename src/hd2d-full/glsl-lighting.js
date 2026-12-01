// hd2d-full/glsl-lighting.js — BRDF、CSM 取樣、SSAO、SSCS、點光源、霧、天空/雲/水面合成。
import { FS_HEAD, GIN_GLSL, SKY_GLSL, NOISE_GLSL, QUAD_VS } from './glsl-common.js';
import { MAX_LIGHTS } from './glutil.js';
import { glslLib } from './glsl-library.js';
import { OFF_GLSL } from './glsl-materials.js';
import { MAP_MIN_X, MAP_MIN_Z, MAP_WORLD } from '../hd2d-webgl2.js';

// ── CSM:硬體比較＋9 次取樣的 5×5 tent PCF(沒有旋轉雜訊,所以沒有顆粒)───────
export const CSM_GLSL = `
uniform sampler2DArrayShadow uCsmTex; uniform sampler2DShadow uDynTex;
float tentA(vec3 p, float layer, float size) {
  vec2 uv = p.xy * size, b = floor(uv + 0.5); float s = uv.x + 0.5 - b.x, t = uv.y + 0.5 - b.y;
  b -= 0.5;
  vec3 uw = vec3(4.0 - 3.0 * s, 7.0, 1.0 + 3.0 * s), vw = vec3(4.0 - 3.0 * t, 7.0, 1.0 + 3.0 * t);
  vec3 u = vec3((3.0 - 2.0 * s) / uw.x - 2.0, (3.0 + s) / uw.y, s / uw.z + 2.0);
  vec3 v = vec3((3.0 - 2.0 * t) / vw.x - 2.0, (3.0 + t) / vw.y, t / vw.z + 2.0);
  float r = 0.0;
  for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++)
    r += uw[x] * vw[y] * textureGrad(uCsmTex, vec4((b + vec2(u[x], v[y])) / size, layer, p.z), vec2(0.0), vec2(0.0));
  return r / 144.0;
}
float tentD(vec3 p, float size) {
  vec2 o = vec2(1.0 / size); float r = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
    r += (2.0 - abs(float(x))) * (2.0 - abs(float(y))) * textureLod(uDynTex, vec3(p.xy + vec2(x, y) * o * 1.1, p.z), 0.0);
  return r / 16.0;
}
float csmLevel(int i, vec3 wp, vec3 N, float ndl) {
  float texel = uCsmP[i].x, off = texel * (1.4 + 2.2 * (1.0 - ndl));
  vec3 p = (uCsm[i] * vec4(wp + N * off, 1.0)).xyz;
  p.z -= (0.05 + texel * 0.9) * uCsmP[i].z;
  return tentA(p, float(i), 1.0 / uCsmP[i].y);
}
// 太陽可見度。靜態(CSM)跟角色代理分開取樣再相乘
float sunVis(vec3 wp, vec3 N, float ndl, bool sprite, bool plant) {
  int n = int(uCsmInfo.x + 0.5); float vis = 1.0;
  for (int i = 0; i < n; i++) {
    vec3 p = (uCsm[i] * vec4(wp, 1.0)).xyz;
    vec2 e = abs(p.xy - 0.5) * 2.0; float m = max(e.x, e.y);
    if (m >= 0.97 || p.z >= 1.0) continue;
    float a = csmLevel(i, wp, N, ndl), w = smoothstep(0.97, 0.80, m);      // 級與級之間連續混合
    if (w < 0.999) {
      float b = 1.0;
      if (i + 1 < n) { vec3 p2 = (uCsm[i + 1] * vec4(wp, 1.0)).xyz; vec2 e2 = abs(p2.xy - 0.5) * 2.0; if (max(e2.x, e2.y) < 0.97) b = csmLevel(i + 1, wp, N, ndl); }
      a = mix(b, a, w);
    }
    vis = a; break;
  }
  vec3 d = (uDyn * vec4(wp + N * uCsmInfo.w * 1.5 + (sprite ? uSun.xyz * 0.85 : plant ? uSun.xyz * 0.22 : vec3(0.0)), 1.0)).xyz;
  vec2 e = abs(d.xy - 0.5) * 2.0; float m = max(e.x, e.y);
  if (m < 0.98 && d.z < 1.0) { d.z -= 0.0006; vis = min(vis, mix(1.0, tentD(d, uCsmInfo.y), smoothstep(0.98, 0.85, m))); }
  return vis;
}`;

export const BRDF_GLSL = `
float ggx(vec3 N, vec3 V, vec3 L, float rough) {
  vec3 H = normalize(V + L); float a = max(rough * rough, 0.02), a2 = a * a;
  float nh = max(dot(N, H), 0.0), nl = max(dot(N, L), 0.0), nv = max(dot(N, V), 0.05), lh = max(dot(L, H), 0.0);
  float d = nh * nh * (a2 - 1.0) + 1.0, k = (rough + 1.0); k = k * k * 0.125;
  float F = 0.04 + 0.96 * pow(1.0 - lh, 5.0);
  return min(F * a2 / (3.14159 * d * d) / (4.0 * mix(nl, 1.0, k) * mix(nv, 1.0, k)), 6.0);
}
vec3 hemiAmbient(vec3 N) { return mix(uAmbGnd.rgb, uAmbSky.rgb, smoothstep(-1.0, 1.0, N.y)); }
vec3 pointLights(vec3 P, vec3 N, vec3 V, vec3 alb, float rough, float wrap, float ao) {
  vec3 o = vec3(0.0); int n = int(uSunCol.w + 0.5);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= n) break;
    vec3 d = uPtPos[i].xyz - P; float r = uPtPos[i].w, d2 = dot(d, d), m2 = r * r;
    if (d2 >= m2) continue;
    float w = 1.0 - d2 / m2, dl = sqrt(d2); vec3 L = d / max(dl, 0.05);
    float ndl = dot(N, L), dif = max(0.0, (ndl + wrap) / (1.0 + wrap));
    float att = w * w * 1.9 / (d2 + 1.2);
    o += uPtCol[i].rgb * att * (alb * dif * mix(1.0, ao, 0.5) + vec3(ggx(N, V, L, rough) * max(ndl, 0.0) * 0.6));
  }
  return o;
}`;

// ── 主光照 pass ────────────────────────────────────────────────────────
export const LIGHTING_FS = FS_HEAD + GIN_GLSL + SKY_GLSL + CSM_GLSL + BRDF_GLSL + glslLib(['caustics']) + OFF_GLSL + `
in vec2 vUV; out vec4 o;
uniform sampler2D uAO; uniform sampler2D uCloud; uniform int uMode;   // uMode 1 = 只輸出陰影(除錯)
// T09:螢幕空間接觸陰影。只走很短一段,管腳下與牆角
float sscs(vec3 P, vec3 N, float vz) {
  vec3 st = P + N * (0.03 + vz * 0.0006); float len = 0.62, occ = 0.0;
  const int STEPS = 10;
  for (int i = 1; i <= STEPS; i++) {
    float t = float(i) / float(STEPS);
    vec3 v = toView(st + uSun.xyz * len * t); vec4 c = projectView(v); vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) break;
    float sz = depthToVz(textureLod(uDepth, uv, 0.0).r), dz = v.z - sz;
    if (dz > 0.035 + vz * 0.0008 && dz < 0.55) occ = max(occ, (1.0 - t) * smoothstep(0.0, 0.10, dz));
  }
  return 1.0 - min(1.0, occ * 1.35);
}
float cloudShadow(vec3 wp) {
  vec2 p = wp.xz + uSun.xz / max(uSun.y, 0.2) * (40.0 - wp.y);
  float c = texture(uCloud, p * 0.0056 + vec2(0.0021, 0.0013) * uTimeP.x).r;
  return 1.0 - smoothstep(0.08, 0.72, c) * uGlow.w;
}
void main() {
  float dz = texture(uDepth, vUV).r;
  if (dz >= 1.0) { o = vec4(0.0); return; }
  vec4 a = texture(uG0, vUV), b = texture(uG1, vUV), c = texture(uG2, vUV);
  int flags = int(c.a * 255.0 + 0.5), id = int(a.a * 255.0 + 0.5);
  bool sprite = (flags & 1) != 0, plant = (flags & 8) != 0;
  float vz = depthToVz(dz); vec3 P = worldAt(vUV, vz), V = normalize(CAM - P), N = normalize(b.xyz);
  vec3 alb = pow(a.rgb, vec3(2.2));
  float rough = clamp(b.w, 0.08, 1.0);
  float wet = c.b, micro = sprite ? 0.0 : float(flags >> 4) / 15.0;   // T35 濕面反光量(積水、水膜、濕沙)、T25 材質縫隙自陰影
  float ao = c.g, ss = sprite ? 1.0 : mix(1.0, texture(uAO, vUV).r, uAmbSky.w);
  float ndl = dot(N, uSun.xyz), wrap = sprite ? 0.42 : (plant ? 0.34 : 0.0);
  float dif = max(0.0, (ndl + wrap) / (1.0 + wrap));
  float vis = 1.0;
  vec3 gN = sprite ? normalize(vec3(uCamB.x, 0.35, uCamB.z)) : N;
  if (dif > 0.0 || sprite) {
    vis = sunVis(P, gN, clamp(dot(gN, uSun.xyz), 0.0, 1.0), sprite, plant);
    if (!sprite && uFill.w > 0.01 && vis > 0.02) vis *= mix(1.0, sscs(P, N, vz), uFill.w);
    vis *= cloudShadow(P);
  }
  vis = mix(1.0, vis, uCsmInfo.z) * (1.0 - micro);
  if (uMode == 1) { o = vec4(vec3(vis), 1.0); return; }
  // 影子裡的暖反光:受光的地面把太陽色彈回來,白天影子才不會一片硬藍
  vec3 amb = hemiAmbient(N) * ao * ss + uSunCol.rgb * vec3(1.0, 0.80, 0.56) * (max(uSun.y, 0.0) * 0.5 + 0.10) * (1.0 - uNight.x * 0.85) * (0.140 - 0.06 * N.y) * mix(0.35, 1.0, ao * ss);
  // T11:冷色前景補光,從鏡頭方向來,背光面不死黑
  float fill = max(0.0, dot(N, uCamB.xyz) * 0.75 + 0.25);
  vec3 lit = alb * (amb + uFill.rgb * fill * mix(1.0, ss, 0.6) + uSunCol.rgb * dif * vis);
  lit = mix(lit, dot(lit, vec3(0.2126, 0.7152, 0.0722)) * vec3(0.72, 0.92, 1.30), 0.34 * uNight.x);   // 夜裡的月光偏藍、顏色收斂;燈光與窗光不受影響
  lit += uSunCol.rgb * ggx(N, V, uSun.xyz, rough) * max(ndl, 0.0) * vis * (sprite ? 0.0 : 0.55);
  if (id == 3) { float fr = pow(1.0 - max(dot(N, V), 0.0), 3.0); lit += skyBase(reflect(-V, N)) * (0.06 + 0.5 * fr); }
  lit += pointLights(P, N, V, alb, rough, sprite ? 0.5 : (plant ? 0.4 : 0.12), ss);
  if (wet > 0.01 && !sprite) {   // T35:積水與水膜反映天空(越斜越亮),燈光在濕地上拉出倒影
    float fr = 0.05 + 0.85 * pow(1.0 - max(dot(N, V), 0.0), 3.0); vec3 R = reflect(-V, N); R.y = max(R.y, 0.05);
    vec3 rs = skyBase(normalize(R)); rs = mix(vec3(dot(rs, vec3(0.2126, 0.7152, 0.0722))), rs, 0.45) * ao * mix(1.0, 0.75, uNight.x); lit = mix(lit, rs, clamp(fr * wet * 1.4, 0.0, 0.70));
    int nl = int(uSunCol.w + 0.5);
    for (int i = 0; i < ${MAX_LIGHTS}; i++) { if (i >= nl) break; vec3 q = uPtPos[i].xyz - P; float d2 = dot(q, q); if (d2 > uPtPos[i].w * uPtPos[i].w * 2.0) continue;
      lit += uPtCol[i].rgb * pow(max(dot(normalize(R), normalize(q)), 0.0), 24.0) * wet * 0.9 / (1.0 + d2 * 0.12); }
  }
  // T30 焦散:水底的地形(y < 0)沿光線投影到水面,深處與夜裡淡出
  if (id == 0 && P.y < 0.0 && !off(64)) {
    float cz = causticsProjected(P, uSun.xyz, 0.0, TIME, 0.62) * causticsDepthFade(-P.y) * smoothstep(140.0, 60.0, vz);
    lit += alb * (uSunCol.rgb * vis * 1.05 + uAmbSky.rgb * 0.25) * cz;
  }
  lit += alb * emisOf(c.r) * 0.62;
  o = vec4(lit, 1.0);
}`;

// ── SSAO(半解析,4×4 交錯旋轉;後面的 4×4 雙邊模糊剛好把旋轉圖樣平均掉,沒有殘留顆粒)──
export const SSAO_FS = n => FS_HEAD + GIN_GLSL + `
in vec2 vUV; out vec4 o; uniform vec2 uRes;
void main() {
  float dz = texture(uDepth, vUV).r;
  if (dz >= 1.0) { o = vec4(1.0); return; }
  float vz = depthToVz(dz); vec3 P = worldAt(vUV, vz), N = normalize(texture(uG1, vUV).xyz);
  ivec2 q = ivec2(gl_FragCoord.xy) & 3; const int B[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5); float rot = float(B[q.y * 4 + q.x]) / 16.0;
  const float R = 1.15; float rad = min(R * uCamPos.w / vz / uView.y, 0.14);
  float occ = 0.0; const int NS = ${n};
  for (int i = 0; i < NS; i++) {
    float t = (float(i) + 0.5 + rot * 0.5) / float(NS), an = (float(i) + rot) * 2.39996 + rot * 6.2832;
    vec2 uv = vUV + vec2(cos(an), sin(an)) * rad * sqrt(t) * vec2(uView.y / uView.x, 1.0);
    float sd = texture(uDepth, uv).r;
    if (sd >= 1.0) continue;
    float sv = depthToVz(sd); vec3 d = worldAt(uv, sv) - P; float l2 = dot(d, d), l = sqrt(l2);
    if ((int(texture(uG2, uv).a * 255.0 + 0.5) & 1) != 0) continue;      // sprite 是薄板,不拿來當遮蔽物
    float h = max(0.0, dot(N, d) / max(l, 0.02) - 0.10);
    occ += h * smoothstep(R * 1.35, R * 0.35, l);
  }
  o = vec4(vec3(clamp(1.0 - occ / float(NS) * 2.1, 0.0, 1.0)), 1.0);
}`;
export const SSAO_BLUR_FS = FS_HEAD + `
in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform sampler2D uDepth; uniform vec2 uPx;
void main() {
  float c = depthToVz(texture(uDepth, vUV).r), s = 0.0, w = 0.0;
  for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
    vec2 uv = vUV + (vec2(x, y) + 0.5) * uPx;
    float k = exp(-abs(depthToVz(texture(uDepth, uv).r) - c) * 4.0 / (1.0 + c * 0.02)) + 1e-4;
    s += texture(uTex, uv).r * k; w += k;
  }
  o = vec4(vec3(s / w), 1.0);
}`;

// ── 天空、雲、水面、霧(讀光照結果與深度,寫另一張 HDR)────────────────────
export const ATMO_FS = FS_HEAD + SKY_GLSL + NOISE_GLSL + glslLib(['flow', 'water']) + OFF_GLSL + `
in vec2 vUV; out vec4 o;
uniform sampler2D uScene; uniform sampler2D uDepth; uniform sampler2D uCloud; uniform sampler2D uHeightAttr;
float cloudTex(vec2 p) { return texture(uCloud, p).r; }
vec3 cloudLayer(vec3 col, vec3 rd, float h, float scale, vec2 wind, float amt) {
  if (rd.y < 0.004) return col;
  vec2 p = (CAM.xz + rd.xz / rd.y * h) * scale + wind * TIME;
  float d = cloudTex(p) * 0.7 + cloudTex(p * 2.3 + 0.37) * 0.3;
  float m = smoothstep(0.16, 0.62, d) * smoothstep(0.004, 0.10, rd.y) * amt;
  float lit = 0.5 + 0.5 * smoothstep(-0.12, 0.16, d - (cloudTex(p + uSun.xz * 0.02) * 0.7 + cloudTex(p * 2.3 + 0.37 + uSun.xz * 0.03) * 0.3));
  vec3 cc = mix(uHorizon.rgb * 0.85 + uAmbSky.rgb * 0.25, uHorizon.rgb * 0.65 + uSunCol.rgb * 0.22 + uAmbSky.rgb * 0.2, lit);
  return mix(col, cc, m);
}
vec3 skyFull(vec3 rd) {
  vec3 c = skyBase(rd);
  // 星星:柔邊小點,只有夜裡、離地平線有一段距離
  if (uZenith.w > 0.01 && rd.y > 0.02) {
    vec2 sp = rd.xz / (rd.y + 0.35) * 95.0, id = floor(sp), f = fract(sp) - 0.5; float h = hash12(id + 7.0);
    vec2 of = vec2(hash12(id + 3.1), hash12(id + 9.7)) * 0.5 - 0.25;
    c += vec3(0.75, 0.85, 1.0) * smoothstep(0.16, 0.0, length(f - of)) * step(0.93, h) * (h - 0.90) * 6.0 * uZenith.w * smoothstep(0.02, 0.2, rd.y);
  }
  c = cloudLayer(c, rd, 230.0, 0.00085, vec2(0.0016, 0.0009), 0.55);
  c = cloudLayer(c, rd, 130.0, 0.0017, vec2(0.0030, 0.0016), 0.72);
  return c;
}
uniform sampler2D uFlow;
// T37 流向圖:岸邊與池塘沿岸流,外海往固定方向慢慢漂。細波 = 沿流向拉長的兩相位雜訊;大湧浪 = 兩層轉過角度的雜訊梯度(不會有重複的格子)
vec4 flowTex(vec2 xz) { return texture(uFlow, (xz - vec2(${MAP_MIN_X.toFixed(3)}, ${MAP_MIN_Z.toFixed(3)})) / ${MAP_WORLD.toFixed(1)}); }
vec2 flowAt(vec4 t) {
  vec2 fl = off(512) ? vec2(0.0) : decodeFlow(t.rg);
  return mix(vec2(0.30, 0.16), fl, smoothstep(0.16, 0.5, length(fl)));
}
const mat2 WA = mat2(0.80, 0.60, -0.60, 0.80), WB = mat2(0.36, 0.93, -0.93, 0.36), WC = mat2(0.97, -0.26, 0.26, 0.97);
vec2 ngrad(vec2 p) { const float e = 0.35; return vec2(vnoise(p + vec2(e, 0)) - vnoise(p - vec2(e, 0)), vnoise(p + vec2(0, e)) - vnoise(p - vec2(0, e))); }
vec2 swell(vec2 p) { return ngrad(WA * p * 0.17 + vec2(0.11, 0.05) * TIME) * WA * 0.16 + ngrad(WB * p * 0.41 - vec2(0.09, -0.13) * TIME) * WB * 0.15; }
// 細波:兩層轉過角度的雜訊,沿流向平移;兩個相位輪流重置、三角波加權,所以看不到跳動
vec2 ripples(vec2 p) {
  vec2 a = WC * p; return ngrad(a * vec2(0.9, 1.5)) * WC * 0.20 + ngrad(WB * p * 2.1 + 3.7) * WB * 0.10;
}
vec2 flowRipple(vec2 p, vec2 fl) {
  float t0 = fract(TIME * 0.32), t1 = fract(TIME * 0.32 + 0.5);
  return mix(ripples(p - fl * (t1 - 0.5) * 2.6 + 5.3), ripples(p - fl * (t0 - 0.5) * 2.6), 1.0 - abs(1.0 - 2.0 * t0));
}
void main() {
  float dz = texture(uDepth, vUV).r; vec3 ray = viewRay(vUV); float rl = length(ray); vec3 rd = ray / rl;
  bool sky = dz >= 1.0; float vz = sky ? 1e6 : depthToVz(dz);
  float tw = ray.y < -1e-5 ? -CAM.y / ray.y : 1e9;
  if (tw < vz) {
    // 水面(T36):深度吸收＋折射＋岸邊泡沫＋菲涅耳天空反射
    vec3 W = CAM + ray * tw; float dist = tw * rl, near = smoothstep(190.0, 30.0, dist);
    float foot = dist / uCamPos.w * uView.y / uView.w / max(0.12, -rd.y);                  // 一個螢幕像素蓋住多少世界單位
    vec4 ft = flowTex(W.xz); vec2 fl = flowAt(ft); float fine = smoothstep(0.55, 0.12, foot);
    vec2 g = swell(W.xz) * mix(0.25, 1.0, near) * smoothstep(3.0, 0.8, foot) + (fine > 0.01 ? flowRipple(W.xz, fl) * fine : vec2(0.0));
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float depth0 = sky ? 60.0 : (vz - tw) * (-ray.y);
    vec2 uvR = vUV + (off(256) ? vec2(0.0) : refractOffset(vec3(dot(N, uCamR.xyz), 0.0, dot(N, uCamU.xyz) - dot(vec3(0, 1, 0), uCamU.xyz)), depth0, 0.16 * (uCamPos.w / uView.y) * (12.0 / max(12.0, tw))));
    float dR = texture(uDepth, uvR).r, vzR = dR >= 1.0 ? 1e6 : depthToVz(dR);
    vec3 rr = viewRay(uvR); float twR = -CAM.y / min(rr.y, -1e-5);
    if (vzR < twR) { uvR = vUV; vzR = vz; twR = tw; rr = ray; dR = dz; }
    float depth = dR >= 1.0 ? 60.0 : max(0.0, (vzR - twR) * (-rr.y));
    vec3 T = exp(-depth * vec3(1.25, 0.50, 0.36));
    vec3 light = uAmbSky.rgb * 0.62 + uAmbGnd.rgb * 0.15 + uSunCol.rgb * max(uSun.y, 0.0) * 0.34;
    vec3 scatter = light * mix(vec3(0.10, 0.34, 0.36), vec3(0.016, 0.085, 0.145), smoothstep(0.2, 4.5, depth));
    vec3 under = dR >= 1.0 ? vec3(0.0) : texture(uScene, uvR).rgb;
    vec3 col = under * T + scatter * (1.0 - T);
    float ndv = max(dot(N, -rd), 0.0), F = 0.02 + 0.72 * pow(1.0 - ndv, 5.0);
    vec3 R = reflect(rd, N); R.y = abs(R.y);
    col = mix(col, skyBase(normalize(R)), F);
    // 高光:放得很寬、壓得很淡的一片閃光,不會出現細白線(T37)
    vec3 H = normalize(uSun.xyz - rd); float gl = pow(max(dot(normalize(vec3(N.x * 0.7, 1.0, N.z * 0.7)), H), 0.0), 48.0);
    col += uSunCol.rgb * min(gl * 0.34, 0.30) * mix(0.35, 1.0, near) * (0.55 + 0.45 * fine);
    col *= 1.0 + (vnoise(W.xz * 0.045 + TIME * 0.02) - 0.5) * 0.16;                            // 大塊深淺:外海不會一片死平
    // T36 岸邊泡沫:貼著像素格的蕾絲帶＋一道慢慢推上岸的浪線
    if (!off(128) && !sky) {
      float pw = foot * 12.73; vec2 fp = mix((floor(W.xz * 12.73) + 0.5) / 12.73, W.xz, smoothstep(0.6, 1.3, pw));
      float n1 = vnoise(fp * 0.9 + TIME * 0.10), n2 = vnoise(fp * 2.6 - TIME * 0.18);
      float sd = min(ft.b * 8.0, depth0 * 3.0 + 0.4);
      float band = shoreFoam(sd * 0.55, fp, TIME, 0.72) * smoothstep(0.18, 0.62, n1 * 0.45 + n2 * 0.55 + smoothstep(0.9, 0.0, sd) * 0.35) + smoothstep(0.26, 0.04, depth0) * 0.45;   // 邊緣打碎,不要一條實心白帶
      float ph = fract(sd * 0.36 + TIME * 0.09 + n1 * 0.45), lineW = smoothstep(0.0, 0.10, ph) * smoothstep(0.30, 0.10, ph) * smoothstep(3.2, 0.8, sd) * smoothstep(0.35, 0.65, n2 * 0.6 + n1 * 0.4);
      float foam = clamp(band + lineW * 0.60, 0.0, 1.0) * mix(0.15, 1.0, near);
      col = mix(col, light * vec3(1.02, 1.08, 1.08) + uSunCol.rgb * 0.12, foam * 0.82);
    }
    o = vec4(mix(col, fogColor(rd), fogAmount(dist, 0.0)), 1.0);
    return;
  }
  if (sky) { o = vec4(skyFull(rd), 1.0); return; }
  vec3 P = CAM + ray * vz; vec3 c = texture(uScene, vUV).rgb;
  o = vec4(mix(c, fogColor(rd), fogAmount(vz * rl, P.y)), 1.0);
}`;

export const LIGHT_PROGRAMS = (aoTaps) => [
  ['lighting', QUAD_VS, LIGHTING_FS], ['ssao', QUAD_VS, SSAO_FS(aoTaps)], ['ssaoBlur', QUAD_VS, SSAO_BLUR_FS], ['atmo', QUAD_VS, ATMO_FS],
];
