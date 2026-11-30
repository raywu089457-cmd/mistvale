// glsl-library.js — HD-2D 材質函式庫（T24–T38 ＋ 光學/PG/sprite 法線）。GLSL ES 3.00。
//
// 每一段是獨立的 `export const XXX_GLSL` 字串（不含 #version、不含 precision），並在 SECTIONS 登記相依。
//   glslLib(['pom', 'wind'])  → 依相依順序組裝、去重後的字串（common 會自動排在最前面）。
//   glslHeader('fs'|'vs')     → `#version 300 es` ＋ precision 宣告（sampler2DArray 在 ES 3.00 沒有預設精度，必須宣告）。
//   完整著色器：glslHeader('fs') + PG_GLSL(選用) + glslLib([...]) + 你的 main。
// 所有 helper 的名稱都帶 hd 前綴或是規格函式名（windOffset、sharpUV…），不會跟一般變數撞名；全域常數 HD_PX_PER_UNIT = 12.73。
// stage：'fs' 只能放在 fragment shader（用到 fwidth/dFdx）；'both' 兩邊都能編；'vs' 只給頂點。
// 單元測試 tools/checks/hd2d-full-glsl.mjs 在真的 WebGL2（Chrome）把每一段都編譯、連結過。
//
// ── POM 用法（T25）──────────────────────────────────────────────────────────
//   fragment 內，TBN 世界→切線：
//     vec3 viewTS  = normalize(transpose(mat3(T, B, N)) * (camPos - worldPos));
//     vec3 lightTS = normalize(transpose(mat3(T, B, N)) * sunDir);
//     float fade   = pomFade(distance(camPos, worldPos), 10.0, 26.0);       // 遠處淡出（POM 在遠處無意義又貴）
//     float hSurf; vec2 uvP = pomUV(uMat, layer, uv, viewTS, steps, 0.06 * fade, hSurf);  // 回傳位移後 uv 與該點高度
//     vec3 alb = texture(uMat, vec3(uvP, layer)).rgb * 2.0;                  // cw-materials：rgb 以 0.5 為 1.0
//     float sh = pomSelfShadow(uMat, layer, uvP, lightTS, hSurf, 0.06 * fade, 8);   // 縫隙內自陰影 0..1（1 = 受光）
//   steps：品質 高 16／中 8／低 關（steps<=0 或 fade≈0 時直接回傳原 uv，不花取樣）。注意：POM 後別在邊緣做 discard。
//   自陰影只需要太陽在正面（lightTS.z > 0）；背光面直接回 1。必須在「一致控制流」中呼叫（用到 dFdx/dFdy）。

// ── 0 common ─────────────────────────────────────────────────────────────
export const COMMON_GLSL = `
#define HD_PI 3.14159265359
#define HD_TAU 6.28318530718
const float HD_PX_PER_UNIT = 12.73;   // 地形/建築貼圖密度：每世界單位 12.73 個 texel
float hdSat(float x) { return clamp(x, 0.0, 1.0); }
vec3 hdSat3(vec3 x) { return clamp(x, 0.0, 1.0); }
float hdLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hdHash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hdHash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float hdHash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float hdNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hdHash12(i), hdHash12(i + vec2(1.0, 0.0)), u.x), mix(hdHash12(i + vec2(0.0, 1.0)), hdHash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float hdFbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * hdNoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s / 0.9375; }
mat2 hdRot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
`;

// ── T24 銳利雙線性像素抗鋸齒＋距離像素對齊 ───────────────────────────────────
// sharpUV：texel 內部保持最近點的銳利，只在 texel 邊界用「一個螢幕像素寬」的雙線性過渡 → 放大看是乾淨像素格、沒有鋸齒也沒有糊。
// 縮小（一個螢幕像素 ≥ 一個 texel）自動退化成一般雙線性＋mip，所以遠處不會摩爾紋。
// 用 textureGrad + 原本的導數取 mip，避免 uv 被改寫後 LOD 跳動。
export const PIXEL_AA_GLSL = `
vec2 sharpUV(vec2 uv, vec2 texSize) {
  vec2 p = uv * texSize;
  vec2 fw = max(fwidth(p), vec2(1e-4));
  vec2 f = fract(p);
  vec2 d = clamp((f - 1.0) / fw + 0.5, 0.0, 0.5) - clamp(0.5 - f / fw, 0.0, 0.5);
  return (floor(p) + 0.5 + d) / texSize;
}
vec4 sharpTex(sampler2D t, vec2 uv, vec2 texSize) { return textureGrad(t, sharpUV(uv, texSize), dFdx(uv), dFdy(uv)); }
vec4 sharpTexArray(sampler2DArray t, vec2 uv, float layer, vec2 texSize) { return textureGrad(t, vec3(sharpUV(uv, texSize), layer), dFdx(uv), dFdy(uv)); }
// 依距離放大像素格：dist ≤ nearDist 用原 texel；越遠格子以 2 的次方變大（1,2,4），讓遠處的像素密度跟畫面一致，不出現亞像素閃爍
float pixelCellForDistance(float dist, float nearDist) { return clamp(exp2(floor(log2(max(dist / nearDist, 1.0)))), 1.0, 4.0); }
vec2 sharpUVDist(vec2 uv, vec2 texSize, float dist, float nearDist) { return sharpUV(uv, texSize / pixelCellForDistance(dist, nearDist)); }
// 硬對齊（不做過渡，適合 sprite 的「世界 texel 吸附」）
vec2 texelSnapUV(vec2 uv, vec2 texSize) { return (floor(uv * texSize) + 0.5) / texSize; }
`;

// ── T26 Dither（只准用在「過渡」）──────────────────────────────────────────
// 規則（HD2D-FULL 原則 3）：靜止畫面不得有網點。所以：
//   transitionKeep(t, fragCoord)：t ≥ 0.999 恆為 true、t ≤ 0.001 恆為 false —— 過渡結束的瞬間圖樣完全消失，不會留網點。
//   過渡用途：淡入淡出、貼近鏡頭的建築/樹裁切、LOD 切換；每次 ≤ 0.5 秒。
//   ditherHalf：固定 50% 棋盤（半透明的「switch」過場一幀用），ditherKeep(alpha)：alpha 對應覆蓋率。
export const DITHER_GLSL = `
const float HD_BAYER4[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
float bayer4(vec2 fc) { ivec2 p = ivec2(mod(fc, 4.0)); return (HD_BAYER4[p.y * 4 + p.x] + 0.5) / 16.0; }
float bayer8(vec2 fc) {
  ivec2 p = ivec2(mod(fc, 8.0));
  int v = 0;
  for (int i = 0; i < 3; i++) { int bx = (p.x >> i) & 1, by = (p.y >> i) & 1; v = (v << 2) | (((bx ^ by) << 1) | by); }
  return (float(v) + 0.5) / 64.0;
}
float ign(vec2 fc) { return fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715)))); }
bool ditherKeep(float alpha, vec2 fc) { return alpha > bayer8(fc); }
bool ditherKeepIGN(float alpha, vec2 fc) { return alpha > ign(fc); }
bool ditherHalf(vec2 fc) { return mod(floor(fc.x) + floor(fc.y), 2.0) < 0.5; }
bool transitionKeep(float t, vec2 fc) {
  if (t >= 0.999) return true;
  if (t <= 0.001) return false;
  return t > bayer8(fc);
}
// 「像素顆粒（復古抖動）」設定開啟時才用：全畫面量化抖動（輸出前，量化到 levels 階）
vec3 retroQuantize(vec3 c, vec2 fc, float levels) { float th = bayer4(fc) - 0.5; return floor(c * levels + 0.5 + th) / levels; }
// 去色帶：±0.5 LSB 的 TPDF（輸出 8-bit 前加；肉眼不可見，不算顆粒）
vec3 tpdfDebanding(vec3 c, vec2 fc) {
  float a = ign(fc), b = ign(fc + vec2(5.588238, 17.35));
  return c + vec3((a + b - 1.0) / 255.0);
}
`;

// ── T28 三軸投影 ──────────────────────────────────────────────────────────
// triplanarWeights → 三個軸的混合權重；triplanarArray 取材質（cw-materials 的 2D array，alpha = 高度）；
// triplanarReorient 把三個軸向的「切線空間法線」用 whiteout 混回世界空間，不會拉伸也不會在接縫突然變亮。
export const TRIPLANAR_GLSL = `
vec3 triplanarWeights(vec3 n, float sharp) { vec3 w = pow(abs(n), vec3(sharp)); return w / (w.x + w.y + w.z + 1e-5); }
vec4 triplanarArray(sampler2DArray t, float layer, vec3 pos, vec3 n, float scale, float sharp) {
  vec3 w = triplanarWeights(n, sharp);
  return texture(t, vec3(pos.zy * scale, layer)) * w.x + texture(t, vec3(pos.xz * scale, layer)) * w.y + texture(t, vec3(pos.xy * scale, layer)) * w.z;
}
// tx/ty/tz：三個投影各自的切線空間法線（-1..1）。回傳世界法線（whiteout blend）
vec3 triplanarReorient(vec3 tx, vec3 ty, vec3 tz, vec3 nW, float sharp) {
  vec3 w = triplanarWeights(nW, sharp), sg = sign(nW + vec3(1e-6));
  tx = vec3(tx.xy * vec2(sg.x, 1.0) + nW.zy, abs(tx.z) * nW.x);
  ty = vec3(ty.xy * vec2(sg.y, 1.0) + nW.xz, abs(ty.z) * nW.y);
  tz = vec3(tz.xy * vec2(-sg.z, 1.0) + nW.xy, abs(tz.z) * nW.z);
  return normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
}
vec3 hdHeightToNormal(float hL, float hR, float hD, float hU, float strength) { return normalize(vec3((hL - hR) * strength, (hD - hU) * strength, 1.0)); }
// 直接由 2D array 的高度（alpha）算三軸法線；texel = 1/64。每軸 4 tap，共 12 tap
vec3 triplanarNormalFromHeight(sampler2DArray t, float layer, vec3 pos, vec3 nW, float scale, float sharp, float strength) {
  const float e = 1.0 / 64.0;
  vec2 ux = pos.zy * scale, uy = pos.xz * scale, uz = pos.xy * scale;
  vec3 nx = hdHeightToNormal(texture(t, vec3(ux - vec2(e, 0.0), layer)).a, texture(t, vec3(ux + vec2(e, 0.0), layer)).a, texture(t, vec3(ux - vec2(0.0, e), layer)).a, texture(t, vec3(ux + vec2(0.0, e), layer)).a, strength);
  vec3 ny = hdHeightToNormal(texture(t, vec3(uy - vec2(e, 0.0), layer)).a, texture(t, vec3(uy + vec2(e, 0.0), layer)).a, texture(t, vec3(uy - vec2(0.0, e), layer)).a, texture(t, vec3(uy + vec2(0.0, e), layer)).a, strength);
  vec3 nz = hdHeightToNormal(texture(t, vec3(uz - vec2(e, 0.0), layer)).a, texture(t, vec3(uz + vec2(e, 0.0), layer)).a, texture(t, vec3(uz - vec2(0.0, e), layer)).a, texture(t, vec3(uz + vec2(0.0, e), layer)).a, strength);
  return triplanarReorient(nx, ny, nz, nW, sharp);
}
`;

// ── T29 世界座標 UV／Z 平面投影 ────────────────────────────────────────────
// 不管建築多大、貼圖密度都是 HD_PX_PER_UNIT（12.73 texel／世界單位）→ 不同大小建築的磚一樣大。
// 鏡頭方位 45°（在 +x+z 看向 −x−z）：畫面右 = (+x, −z)/√2，所以 +x 面的 u 取 −z、+z 面的 u 取 +x，貼圖不會鏡像。
export const WORLD_UV_GLSL = `
vec2 worldUV(vec3 pos, vec3 n, float texSize) {
  vec3 a = abs(n);
  float k = HD_PX_PER_UNIT / texSize;
  if (a.y >= a.x && a.y >= a.z) return vec2(pos.x, pos.z) * k;       // 頂面
  if (a.x >= a.z) return vec2(-pos.z * sign(n.x), pos.y) * k;        // ±x 面
  return vec2(pos.x * sign(n.z), pos.y) * k;                         // ±z 面
}
// Z 平面投影：沿 z 軸看過去的 (x, y) 平面，用於貼地前緣、岸邊垂直面、焦散
vec2 zPlanarUV(vec3 pos, float texSize) { return vec2(pos.x, pos.y) * (HD_PX_PER_UNIT / texSize); }
// 把 uv 吸附到 texel 格（鏡頭 texel snap 搭配：慢速平移不閃）
vec2 worldTexelSnap(vec2 uv, float texSize) { return (floor(uv * texSize) + 0.5) / texSize; }
`;

// ── T25 POM（含自陰影與距離淡出）──────────────────────────────────────────
// 高度取 2D array 的 alpha（cw-materials：A = 微高度圖）。陡峭視差 + 線性插值精修。用法見檔頭。
export const POM_GLSL = `
float pomFade(float dist, float startD, float endD) { return 1.0 - smoothstep(startD, endD, dist); }
vec2 pomUV(sampler2DArray t, float layer, vec2 uv, vec3 viewTS, int steps, float scale, out float hOut) {
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  float h0 = textureGrad(t, vec3(uv, layer), dx, dy).a;
  hOut = h0;
  if (steps <= 0 || scale < 1e-4) return uv;
  float vz = max(viewTS.z, 0.18);
  vec2 P = viewTS.xy / vz * scale;           // 整段深度的最大位移
  float n = float(steps);
  float layerD = 1.0 / n, curD = 0.0;
  vec2 dUV = P / n, cur = uv;
  float h = h0, prevH = h0, prevD = 0.0;
  for (int i = 0; i < 32; i++) {
    if (i >= steps || curD >= 1.0 - h) break;
    prevH = h; prevD = curD;
    cur -= dUV; curD += layerD;
    h = textureGrad(t, vec3(cur, layer), dx, dy).a;
  }
  float after = (1.0 - h) - curD, before = (1.0 - prevH) - prevD;
  float w = clamp(after / (after - before + 1e-5), 0.0, 1.0);
  vec2 res = cur + dUV * w;
  hOut = mix(h, prevH, w);
  return res;
}
// 往光源方向在高度場裡走，被擋住的比例（軟）。h0 = 目前點高度（pomUV 的 hOut）
float pomSelfShadow(sampler2DArray t, float layer, vec2 uv, vec3 lightTS, float h0, float scale, int steps) {
  if (steps <= 0 || lightTS.z <= 0.05 || scale < 1e-4) return 1.0;
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  vec2 dUV = lightTS.xy / lightTS.z * scale / float(steps);
  float dH = 1.0 / float(steps) * 0.9;
  float sh = 1.0, hr = h0;
  vec2 cur = uv;
  for (int i = 0; i < 16; i++) {
    if (i >= steps) break;
    cur += dUV; hr += dH;
    float hs = textureGrad(t, vec3(cur, layer), dx, dy).a;
    sh = min(sh, clamp(1.0 - (hs - hr) * 6.0, 0.0, 1.0));
  }
  return mix(0.35, 1.0, sh);
}
`;

// ── T31 法線強度統一控制 ───────────────────────────────────────────────────
// 全部法線貼圖共用 pg_normalIntensity（0..2；1 = 原樣，0 = 完全平面）。
export const NORMAL_INTENSITY_GLSL = `
vec3 normalIntensityTS(vec3 nTS, float k) { return normalize(vec3(nTS.xy * k, max(nTS.z, 1e-3))); }
vec3 normalIntensityWorld(vec3 nGeom, vec3 nMapped, float k) { return normalize(mix(nGeom, nMapped, k)); }
// 螢幕空間凹凸：由高度 h 與世界位置 pos、幾何法線 n 擾動法線（不需要切線）
vec3 bumpFromHeight(vec3 pos, vec3 n, float h, float k) {
  vec3 dpx = dFdx(pos), dpy = dFdy(pos);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * n - k * grad);
}
`;

// ── T32 高度混合分層（草／土／石／雪、室內外可見）─────────────────────────────
export const HEIGHT_BLEND_GLSL = `
// 兩層：回傳第二層的權重。h1/h2 兩層高度，t 是基礎混合量（0..1），depth 是過渡寬度（0.05–0.3）。邊界跟著高度走，不是一條直線
float heightBlend(float h1, float h2, float t, float depth) {
  float a = h1 + (1.0 - t), b = h2 + t, m = max(a, b) - depth;
  float wa = max(a - m, 0.0), wb = max(b - m, 0.0);
  return wb / (wa + wb + 1e-5);
}
// 四層：h = 各層高度、w = 各層基礎權重（和不必為 1），回傳正規化權重
vec4 heightBlend4(vec4 h, vec4 w, float depth) {
  vec4 s = h + w;
  float m = max(max(s.x, s.y), max(s.z, s.w)) - depth;
  vec4 b = max(s - m, 0.0);
  return b / (b.x + b.y + b.z + b.w + 1e-5);
}
// 積雪覆蓋量：朝上的面、被噪聲打散、隨 snowCover 增長
float snowCoverMask(vec3 n, vec2 xz, float cover) {
  float up = smoothstep(0.35, 0.8, n.y);
  float nz = hdFbm(xz * 0.6);
  return clamp((up * cover * 1.6 - (1.0 - cover) * 0.3) + (nz - 0.5) * 0.5 * cover, 0.0, 1.0) * step(0.001, cover);
}
`;

// ── T33 風：角色以外所有擺動共用一個函式 ────────────────────────────────────
// wind = vec4(dir.x, dir.z, strength 0..1, gustFreq 預設 1)；weight = 頂點擺動權重（hd2d-meshes 樹冠/草尖/布幔、shadow-proxy 的 sway）。
// 畫面本體與陰影代理一律呼叫同一個 windOffset（輸入的 pos 是「未擺動前的世界座標」），陰影才會與樹冠同相（T07）。
export const WIND_GLSL = `
vec3 windOffset(vec3 pos, float weight, float time, vec4 wind) {
  vec2 dir = wind.xy;
  float s = wind.z, f = max(wind.w, 0.01);
  float travel = dot(pos.xz, dir) * 0.32 * f - time * 1.15 * f;
  float gust = 0.5 + 0.3 * sin(travel) + 0.2 * sin(travel * 2.3 + 1.7);
  float flutter = 0.5 * sin(time * 3.1 + pos.x * 1.9 + pos.z * 1.3) + 0.5 * sin(time * 5.3 + pos.z * 2.7 - pos.x * 0.9);
  float bend = weight * weight;
  float amp = s * (0.12 + 0.28 * gust) * bend;
  vec3 o;
  o.xz = dir * amp + vec2(-dir.y, dir.x) * flutter * 0.035 * s * weight;
  o.y = -amp * 0.3;
  return o;
}
`;
// 與 GLSL 同式的 JS 版（單元測試與 CPU 端陰影剔除用）。pos = [x,y,z]，wind = [dx, dz, strength, gustFreq]
export function windOffsetJS(pos, weight, time, wind) {
  const dx = wind[0], dz = wind[1], s = wind[2], f = Math.max(wind[3] ?? 1, 0.01);
  const travel = (pos[0] * dx + pos[2] * dz) * 0.32 * f - time * 1.15 * f;
  const gust = 0.5 + 0.3 * Math.sin(travel) + 0.2 * Math.sin(travel * 2.3 + 1.7);
  const flutter = 0.5 * Math.sin(time * 3.1 + pos[0] * 1.9 + pos[2] * 1.3) + 0.5 * Math.sin(time * 5.3 + pos[2] * 2.7 - pos[0] * 0.9);
  const bend = weight * weight, amp = s * (0.12 + 0.28 * gust) * bend;
  return [dx * amp + -dz * flutter * 0.035 * s * weight, -amp * 0.3, dz * amp + dx * flutter * 0.035 * s * weight];
}

// ── T34 閃砂（沙地／雪地）──────────────────────────────────────────────────
// 不是顆粒：每個亮點是「世界格子」裡的一顆圓形柔邊光斑（不隨時間、不隨螢幕像素隨機），只有零星幾顆（density 建議 ≈0.05）。
// 亮度隨視角用很寬的 smoothstep 緩慢明滅（鏡頭小幅移動只會漸變、不爆閃）；光斑小於約半個像素時（fwidth 足跡）整個淡出，
// 只留極微弱的平均光澤，遠處不會變成閃爍的雜點。twinkle 預設 0（靜止時完全不動）；> 0 時是很慢的呼吸（弧度/秒）。
export const SPARKLE_GLSL = `
float sandSparkle(vec3 worldPos, vec3 N, vec3 V, vec3 L, float cellsPerUnit, float density, float twinkle, float time) {
  vec2 g = worldPos.xz * cellsPerUnit;
  vec2 cell = floor(g);
  float present = step(hdHash12(cell), density);
  vec2 jit = (hdHash22(cell + 7.31) - 0.5) * 0.44;                 // 光斑中心在格內抖動
  float d = length(fract(g) - 0.5 - jit);
  float disc = 1.0 - smoothstep(0.0, 0.36, d); disc *= disc;       // 圓形柔邊（中心亮、平滑衰減到 0）
  vec2 r = hdHash22(cell + 13.7) - 0.5;
  vec3 gn = normalize(N + vec3(r.x, 0.0, r.y) * 1.1);
  vec3 H = normalize(L + V);
  float view = smoothstep(0.62, 0.99, dot(gn, H));                 // 寬斜坡：視角變化時亮度緩慢漸變
  float grain = fwidth(g.x) + fwidth(g.y);                         // 每像素跨幾個格子
  float aa = 1.0 - smoothstep(0.22, 0.6, grain);                   // 光斑直徑 < 約 1 像素 → 淡出
  float tw = twinkle > 0.0 ? 0.75 + 0.25 * sin(time * twinkle + hdHash12(cell + 3.7) * HD_TAU) : 1.0;
  float avg = density * 0.015 * smoothstep(0.22, 0.6, grain);      // 遠處只剩極淡的平均光澤
  return (present * disc * view * aa * tw * (0.6 + 0.4 * hdHash12(cell + 1.3)) + avg) * step(0.0, dot(N, L));
}
`;

// ── T35 雨天濕潤 ──────────────────────────────────────────────────────────
// 反照率乘性變暗（pow：暗處（石縫）變得更暗，亮處只略暗 → 對比保留、不變平灰）、粗糙度下降、漣漪法線。
// 積水只出現在「高度圖的谷」（height 0..1，石縫／低窪），且只在有水塘的區塊（低頻遮罩）內；水面法線拉平朝上、粗糙度趨近 0，
// 所以呼叫端的高光／天空反射有清楚的方向性。濕度越高水位越高（谷被淹得越多），石面頂部永遠是乾的濕石。
// applyWetness 回傳積水遮罩 0..1（可用來混天空/環境反射）。height 沒有高度圖時傳 0.5。
export const WET_GLSL = `
vec3 rippleNormal(vec2 xz, float time, float rain) {
  vec2 acc = vec2(0.0);
  for (int l = 0; l < 2; l++) {
    vec2 p = xz * (3.0 + float(l) * 1.7) + float(l) * 17.3;
    vec2 cell = floor(p), f = fract(p) - 0.5;
    float ph = fract(time * (0.55 + 0.2 * float(l)) + hdHash12(cell));
    vec2 c = (hdHash22(cell + float(l)) - 0.5) * 0.5;
    vec2 d = f - c;
    float dist = length(d);
    float ring = sin((dist - ph * 0.55) * 38.0);
    float env = smoothstep(0.0, 0.08, ph * 0.55 - dist + 0.05) * (1.0 - smoothstep(0.0, 0.55, dist)) * (1.0 - ph) * (1.0 - ph);
    acc += normalize(d + 1e-5) * ring * env * step(hdHash12(cell + 9.1), rain);
  }
  return vec3(acc * 0.35 * rain, 0.0);
}
float applyWetness(inout vec3 albedo, inout float rough, inout vec3 n, vec3 worldPos, float height, float wetness, float rain, float time, float porosity) {
  float up = smoothstep(0.3, 0.75, n.y);
  float wetAmt = wetness * porosity;
  albedo = pow(max(albedo, vec3(0.0)), vec3(1.0 + 0.8 * wetAmt));           // 乘性（pow）變暗，保留明暗對比
  rough = mix(rough, rough * 0.6, wetAmt);
  float level = 0.50 * smoothstep(0.25, 1.0, wetness);                        // 水位：濕度越高越高
  float valley = 1.0 - smoothstep(level - 0.07, level + 0.03, height);        // 只有低於水位的谷
  float pond = smoothstep(0.44, 0.60, hdFbm(worldPos.xz * 0.55 + 3.1));       // 只在水塘區塊
  float mask = valley * pond * up * smoothstep(0.2, 0.5, wetness);
  albedo *= mix(1.0, 0.8, mask);                                              // 水下略暗（乘性）
  rough = mix(rough, 0.04, mask);
  vec3 rip = rippleNormal(worldPos.xz, time, rain) * mask;
  n = normalize(mix(n, vec3(0.0, 1.0, 0.0), mask * 0.95) + rip);              // 水面拉平，乾濕石面的凹凸保留
  return mask;
}
`;

// ── T30 焦散 ──────────────────────────────────────────────────────────────
export const CAUSTICS_GLSL = `
float caustics(vec2 p, float time) {
  vec2 q = p + 0.55 * vec2(sin(p.y * 1.7 + time * 0.8), cos(p.x * 1.4 + time * 0.95));
  float a = 1.0 - abs(2.0 * hdNoise(q * 2.1 + vec2(time * 0.35, 0.0)) - 1.0);
  float b = 1.0 - abs(2.0 * hdNoise(q * 3.3 - vec2(0.0, time * 0.42) + 9.7) - 1.0);
  return pow(clamp(a * b, 0.0, 1.0), 3.0) * 2.4;
}
// 沿光線方向投影到水面（給水底/岸邊地面）：pos 在水面下，lightDir 指向光源
float causticsProjected(vec3 pos, vec3 lightDir, float waterY, float time, float scale) {
  float t = (waterY - pos.y) / max(lightDir.y, 0.2);
  return caustics((pos.xz + lightDir.xz * t) * scale, time);
}
// Z 平面投影：沿 z 軸看的 (x,y) 平面，給垂直的岸壁
float causticsZ(vec3 pos, float time, float scale) { return caustics(pos.xy * scale + vec2(0.0, pos.z * 0.3), time); }
// 水深淡出：貼岸最亮，深處消失；水面以上（depth<0）不出現
float causticsDepthFade(float depth) { return smoothstep(0.0, 0.12, depth) * (1.0 - smoothstep(0.3, 3.2, depth)); }
`;

// ── T36 海水沉入：吸收、泡沫、折射 ─────────────────────────────────────────
export const WATER_GLSL = `
// Beer–Lambert 吸收：absorb（每單位水深各通道吸收，紅最快），scatter 是水柱本身的散射色
vec3 waterColumn(vec3 sceneColor, float depth, vec3 absorb, vec3 scatter) {
  vec3 tr = exp(-absorb * max(depth, 0.0));
  return sceneColor * tr + scatter * (1.0 - exp(-max(depth, 0.0) * 0.55));
}
// 岸邊泡沫：連續的帶（沒有硬邊），隨潮汐前後、被噪聲打散
float shoreFoam(float depth, vec2 xz, float time, float width) {
  float wave = 0.5 + 0.5 * sin(time * 0.9 + hdNoise(xz * 0.8) * 6.0);
  float w = width * (0.55 + 0.45 * wave);
  float band = (1.0 - smoothstep(w * 0.25, w, depth)) * smoothstep(-0.02, 0.03, depth);
  float lace = smoothstep(0.35, 0.75, hdFbm(xz * 3.2 + vec2(time * 0.2, 0.0)));
  return band * (0.45 + 0.55 * lace);
}
// 折射偏移：回傳 UV 偏移（螢幕 0..1）。越深偏越多，近岸=0，且限制最大值避免撕裂
vec2 refractOffset(vec3 nWater, float depth, float strength) {
  vec2 o = nWater.xz * strength * smoothstep(0.0, 0.8, depth);
  return clamp(o, vec2(-0.03), vec2(0.03));
}
`;

// ── T37 流向圖法線 ────────────────────────────────────────────────────────
// 兩相位流動混合（相位差半個週期，權重三角波）：沒有重置跳動。flow 由 flow-map.js 的 RG8 解碼。
export const FLOW_GLSL = `
vec2 decodeFlow(vec2 rg) { return (rg * 255.0 - 127.5) / 127.5; }
// 順流向拉長的高度場：沿流向頻率低、橫向頻率高 → 高光是順流的柔長條，不是方塊。dir = 正規化流向。
float hdStreakH(vec2 a_c, float time) {
  return hdNoise(a_c * vec2(0.4, 1.25) + vec2(-time * 0.3, 0.0)) + 0.5 * hdNoise(a_c * vec2(0.8, 2.7) + vec2(-time * 0.5, 7.7));
}
vec3 hdProcWaterNormal(vec2 p, vec2 dir, float time) {
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 ac = vec2(dot(p, dir), dot(p, perp));
  float e = 0.06;
  float h0 = hdStreakH(ac, time);
  float ga = (hdStreakH(ac + vec2(e, 0.0), time) - h0) / e;
  float gc = (hdStreakH(ac + vec2(0.0, e), time) - h0) / e;
  vec2 g = (dir * ga + perp * gc) * 0.28;
  return normalize(vec3(-g.x, 1.0, -g.y));
}
// 程序版（沒有法線貼圖）：xz 世界座標、flow 為 -1..1、speed 世界單位/秒
vec3 flowNormalProc(vec2 xz, vec2 flow, float time, float speed) {
  float fl = length(flow);
  vec2 dir = fl > 1e-3 ? flow / fl : vec2(1.0, 0.0);
  float t0 = fract(time * 0.5), t1 = fract(time * 0.5 + 0.5);
  float w = abs(1.0 - 2.0 * t0);
  vec3 n0 = hdProcWaterNormal(xz - flow * speed * (t0 - 0.5) * 2.0, dir, time);
  vec3 n1 = hdProcWaterNormal(xz - flow * speed * (t1 - 0.5) * 2.0 + 5.3, dir, time);
  return normalize(mix(n1, n0, w));
}
// 貼圖版：nrm = 切線空間水面法線貼圖（rgb 編碼）
vec3 flowNormalTex(sampler2D nrm, vec2 uv, vec2 flow, float time, float speed) {
  float t0 = fract(time * 0.5), t1 = fract(time * 0.5 + 0.5);
  float w = abs(1.0 - 2.0 * t0);
  vec3 n0 = texture(nrm, uv - flow * speed * (t0 - 0.5)).xyz * 2.0 - 1.0;
  vec3 n1 = texture(nrm, uv - flow * speed * (t1 - 0.5) + 0.37).xyz * 2.0 - 1.0;
  return normalize(mix(n1, n0, w));
}
`;

// ── T38 發光／焦散疊加、夜間窗光 ────────────────────────────────────────────
// 自發光以 hdr 編碼存進 RGBA8（e/(1+e)），解碼 e'/(1-e')，上限約 ×190。
export const EMISSIVE_GLSL = `
vec3 encodeEmissive(vec3 e) { return e / (1.0 + e); }
vec3 decodeEmissive(vec3 q) { q = min(q, vec3(0.995)); return q / (1.0 - q); }
// 窗戶是否點燈：以窗格世界座標雜湊，litFraction 比例的窗會亮（部分不點燈）；nightAmount 0..1、lampK = pg_lampK
float windowLit(vec3 cellPos, float nightAmount, float lampK, float litFraction) {
  float r = hdHash13(floor(cellPos * 2.0));
  float on = (1.0 - smoothstep(litFraction - 0.06, litFraction + 0.06, r));
  float flicker = 0.92 + 0.08 * sin(r * 40.0);
  return on * smoothstep(0.08, 0.5, nightAmount) * min(lampK * 2.2, 1.6) * flicker;
}
// 材質自發光與焦散可疊加：焦散在水下地面把顏色加上去（用的是光的顏色，不是 albedo）
vec3 emissiveCompose(vec3 emissive, float causticsAmt, vec3 causticsCol, vec3 albedo) { return emissive + causticsCol * albedo * causticsAmt; }
`;

// ── 光學 / PG / sprite 法線（從各自模組帶進來，統一由 glslLib 組裝）─────────────
import { COC_GLSL } from './optics.js';
import { PG_GLSL } from './params.js';
import { SPRITE_NORMAL_GLSL } from './sprite-normals.js';
export { COC_GLSL, PG_GLSL, SPRITE_NORMAL_GLSL };

// ── 登記表 ───────────────────────────────────────────────────────────────
export const SECTIONS = {
  common: { src: COMMON_GLSL, deps: [], stage: 'both' },
  pixelAA: { src: PIXEL_AA_GLSL, deps: ['common'], stage: 'fs' },
  dither: { src: DITHER_GLSL, deps: ['common'], stage: 'both' },
  triplanar: { src: TRIPLANAR_GLSL, deps: ['common'], stage: 'both' },
  worldUV: { src: WORLD_UV_GLSL, deps: ['common'], stage: 'both' },
  pom: { src: POM_GLSL, deps: ['common'], stage: 'fs' },
  normalIntensity: { src: NORMAL_INTENSITY_GLSL, deps: ['common'], stage: 'fs' },
  heightBlend: { src: HEIGHT_BLEND_GLSL, deps: ['common'], stage: 'both' },
  wind: { src: WIND_GLSL, deps: ['common'], stage: 'both' },
  sparkle: { src: SPARKLE_GLSL, deps: ['common'], stage: 'fs' },
  wet: { src: WET_GLSL, deps: ['common'], stage: 'both' },
  caustics: { src: CAUSTICS_GLSL, deps: ['common'], stage: 'both' },
  water: { src: WATER_GLSL, deps: ['common'], stage: 'both' },
  flow: { src: FLOW_GLSL, deps: ['common'], stage: 'both' },
  emissive: { src: EMISSIVE_GLSL, deps: ['common'], stage: 'both' },
  coc: { src: COC_GLSL, deps: [], stage: 'both' },
  pg: { src: PG_GLSL, deps: [], stage: 'both' },
  spriteNormal: { src: SPRITE_NORMAL_GLSL, deps: [], stage: 'fs' },
};
export const SECTION_NAMES = Object.keys(SECTIONS);

// 依相依順序組裝（深度優先、去重）。未知名稱丟錯。
export function glslLib(names) {
  const seen = new Set(), out = [];
  const visit = n => {
    if (seen.has(n)) return;
    const s = SECTIONS[n];
    if (!s) throw new Error('glslLib: unknown section "' + n + '"');
    seen.add(n);
    for (const d of s.deps) visit(d);
    out.push(`// ── ${n} ──\n${s.src}`);
  };
  for (const n of names) visit(n);
  return out.join('\n');
}
export function glslOrder(names) {
  const seen = new Set(), out = [];
  const visit = n => { if (seen.has(n)) return; seen.add(n); for (const d of SECTIONS[n].deps) visit(d); out.push(n); };
  for (const n of names) visit(n);
  return out;
}
export function glslHeader(stage = 'fs') {
  void stage;   // vs / fs 同一份：sampler2DArray 兩個 stage 都沒有預設精度
  return '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp sampler2DArray;\nprecision highp sampler3D;\n';
}
