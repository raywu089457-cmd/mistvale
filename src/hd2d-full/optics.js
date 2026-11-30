// optics.js — 薄透鏡景深光學（T16 / T17 / T18 / T42）。純 JS。
//
// 薄透鏡 CoC（感測器上的彌散圓直徑，單位與 A、f、P、z 相同）：
//     c = A · f · |P − z| / ( z · (P − f) )
//   A = 光圈直徑（= f / N，N 為 f 值）、f = 焦距、P = 對焦距離、z = 物距（都從鏡頭算，同單位，P > f、z > 0）。
// signed：z > P（遠景）為正、z < P（近景）為負；signedCoc 的正負決定前景/背景分層散景。
// 轉像素：cocPx(…, pxPerUnit) 乘上「感測器單位 → 螢幕像素」比例（見 sensorToPx）。
//
// 推薦用法（renderer）：
//   const L = lensFromFov(vfovRad, 2.8);                    // {f, A, sensorH}
//   const px = sensorToPx(L.sensorH, screenHeightPx);       // 每感測器單位幾像素
//   const c = signedCocPx(zView, focusDist, L.f, L.A, px);  // 近負遠正
//   const c2 = clampCoc(combineSignedCoc(c, tiltCoc), maxCocPx);

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const DEG = Math.PI / 180;

export function cocPx(z, P, f, A, pxPerUnit = 1) {
  if (z <= 1e-6 || P <= f) return 0;
  return Math.abs(A * f * (P - z) / (z * (P - f))) * pxPerUnit;
}
export function signedCoc(z, P, f, A, pxPerUnit = 1) {
  return (z >= P ? 1 : -1) * cocPx(z, P, f, A, pxPerUnit);
}
export const signedCocPx = signedCoc;
// 垂直 FOV（弧度）→ 焦距與光圈（感測器高度固定 24 mm，單位公尺；f值 N 越小景深越淺）
export function lensFromFov(vfov, fNumber = 2.8, sensorH = 0.024) {
  const f = sensorH / (2 * Math.tan(vfov / 2));
  return { f, A: f / fNumber, sensorH, fNumber };
}
export const sensorToPx = (sensorH, screenHeightPx) => screenHeightPx / sensorH;
// 對焦距離換算：物距（世界單位，場景尺度）→ 公尺。renderer 用 worldToMeters 把世界單位縮成鏡頭公尺，P 與 z 同一把尺
export function clampCoc(c, maxPx) { return clamp(c, -maxPx, maxPx); }
// 解析式：給定螢幕高度與 f 值，場景某深度 z 的 CoC 像素（一站式，測試與 DOF debug 用）
export function cocForScene({ z, P, vfov, fNumber = 2.8, screenH = 900, maxPx = 24 }) {
  const L = lensFromFov(vfov, fNumber);
  return clampCoc(signedCoc(z, P, L.f, L.A, sensorToPx(L.sensorH, screenH)), maxPx);
}
// 近景 CoC 在無限遠的極限：c∞ = A·f/(P−f)（遠景永遠有上限，不會爆）
export function farLimitCoc(P, f, A, pxPerUnit = 1) { return (A * f / (P - f)) * pxPerUnit; }

// ── 移軸（tilt-shift）帶 ─────────────────────────────────────────────────
// y01：螢幕縱向 0（上）..1（下）。回傳 signed 像素 CoC 加成：帶內 0、帶外隨距離平滑上升到 maxPx。
// 畫面上方是遠景（正）、下方是近景（負），與深度 CoC 同號所以可以直接相加。
export function tiltBand(y01, center = 0.55, halfWidth = 0.16, soft = 0.28, maxPx = 8) {
  const d = y01 - center, a = Math.abs(d) - halfWidth;
  if (a <= 0) return 0;
  const t = clamp(a / soft, 0, 1), s = t * t * (3 - 2 * t);
  return (d < 0 ? 1 : -1) * s * maxPx;
}
// 移軸併進同一個 signed CoC：深度 CoC 與移軸 CoC 相加後夾住（同號相加、異號互抵，帶內角色維持清楚）
export function combineSignedCoc(depthCoc, tiltCoc, maxPx = Infinity) { return clamp(depthCoc + tiltCoc, -maxPx, maxPx); }

// ── 黃金角螺旋（散景取樣盤）─────────────────────────────────────────────
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));   // ≈ 2.39996 rad
// n 個點，單位圓盤，面積均勻：r = sqrt((i + 0.5)/n)，θ = i·黃金角。回傳 Float32Array(2n)（x,y）
export function goldenSpiral(n, rotate = 0) {
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n), a = i * GOLDEN_ANGLE + rotate;
    out[i * 2] = Math.cos(a) * r; out[i * 2 + 1] = Math.sin(a) * r;
  }
  return out;
}

// ── 小 FOV 透視（T42）──────────────────────────────────────────────────
// 以「對角」FOV 為基準換算，因此桌機橫向約 30–35°、手機直向垂直 ≤ 45°（量過：16:9 → 水平 32.9°、直向 9:19.5 → 垂直約 34°）。
export const DIAGONAL_FOV_DEG = 37.4;
export const DEFAULT_PITCH_DEG = 32;
export function fovFor(w, h, dfovDeg = DIAGONAL_FOV_DEG) {
  const td = Math.tan(dfovDeg * DEG / 2), a = w / h;
  const tv = td / Math.sqrt(1 + a * a), th = tv * a;
  const vfov = 2 * Math.atan(tv), hfov = 2 * Math.atan(th), dfov = dfovDeg * DEG;
  return { vfov, hfov, dfov, vfovDeg: vfov / DEG, hfovDeg: hfov / DEG, dfovDeg, aspect: a };
}
// 焦距（像素）：用於投影矩陣之外的螢幕空間換算
export const focalPx = (w, h, dfovDeg = DIAGONAL_FOV_DEG) => (h / 2) / Math.tan(fovFor(w, h, dfovDeg).vfov / 2);

// ── 同一份公式的 GLSL（給核心的 DOF pass 用，避免兩邊對不上）─────────────────
export const COC_GLSL = `
// 薄透鏡 signed CoC（像素）：z 物距、P 對焦距、f 焦距、A 光圈直徑，pxPerUnit 感測器單位→像素
float thinLensCoc(float z, float P, float f, float A, float pxPerUnit) {
  float s = (z >= P) ? 1.0 : -1.0;
  return s * abs(A * f * (P - z) / (max(z, 1e-4) * max(P - f, 1e-5))) * pxPerUnit;
}
float tiltBandCoc(float y01, float center, float halfWidth, float soft, float maxPx) {
  float d = y01 - center, a = abs(d) - halfWidth;
  float t = clamp(a / soft, 0.0, 1.0);
  return (a <= 0.0 ? 0.0 : (d < 0.0 ? 1.0 : -1.0)) * t * t * (3.0 - 2.0 * t) * maxPx;
}
const float GOLDEN_ANGLE = 2.39996323;
vec2 goldenTap(int i, int n, float rotate) {
  float r = sqrt((float(i) + 0.5) / float(n)), a = float(i) * GOLDEN_ANGLE + rotate;
  return vec2(cos(a), sin(a)) * r;
}
`;
