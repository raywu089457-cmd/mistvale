// flow-map.js — 河流／池塘／海岸流向圖（T37）。純 JS。
//
// buildFlowMap(heights, res, waterLevel, opts) → Uint8Array(res·res·2)（RG8，R = vx、G = vy）
//   heights：Float32Array(res·res)，列主序，與世界地形高度圖同一個格子（x 向右、z 向下，index = z·res + x）。
//   水格 = heights < waterLevel。編碼 v = (byte − 127.5)/127.5 ∈ [−1,1]；陸地 = (128,128)（近 0）。
//   向量是「圖面 x/z 方向」的水流方向，長度 ≤ 1（越靠岸越快、中間深處慢）。
// 流向 = 沿岸切線（繞池塘轉）＋ 岸邊往內的坡降流入 ＋ 可選整體海流 opts.current = [cx, cz]（海岸漂移）。
//   opts：{ swirl=0.75（沿岸切線比重）, inflow=0.45（坡降流入比重）, current=[0,0], shore=6（離岸多少格內流速逐漸減弱）, blur=2 }
//
// 著色器用法（glsl-library 的 flowNormal 系列）：flow = texture(uFlow, uv).rg*2-1（已含 127.5 偏置，用 decodeFlow）。

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export function buildFlowMap(heights, res, waterLevel, opts = {}) {
  const o = { swirl: 0.75, inflow: 0.45, current: [0, 0], shore: 6, blur: 2, ...opts };
  const N = res * res, water = new Uint8Array(N);
  for (let i = 0; i < N; i++) water[i] = heights[i] < waterLevel ? 1 : 0;
  // 到岸距離（水內）：兩遍 chamfer（3-4 距離，/3 換成格）
  const INF = 1e9, d = new Float32Array(N);
  for (let i = 0; i < N; i++) d[i] = water[i] ? INF : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= res || y >= res ? 0 : d[y * res + x]);
  for (let y = 0; y < res; y++) for (let x = 0; x < res; x++) {
    const i = y * res + x; if (!water[i]) continue;
    d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
  }
  for (let y = res - 1; y >= 0; y--) for (let x = res - 1; x >= 0; x--) {
    const i = y * res + x; if (!water[i]) continue;
    d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
  }
  for (let i = 0; i < N; i++) d[i] = d[i] >= INF * 0.5 ? res : d[i] / 3;   // 邊界外視為遠
  // 平滑高度（陸＋水）算坡降
  const H = new Float32Array(N);
  for (let y = 0; y < res; y++) for (let x = 0; x < res; x++) {
    let s = 0, c = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = clamp(x + dx, 0, res - 1), yy = clamp(y + dy, 0, res - 1); s += heights[yy * res + xx]; c++; }
    H[y * res + x] = s / c;
  }
  const vx = new Float32Array(N), vz = new Float32Array(N);
  const D = (x, y) => d[clamp(y, 0, res - 1) * res + clamp(x, 0, res - 1)];
  const HH = (x, y) => H[clamp(y, 0, res - 1) * res + clamp(x, 0, res - 1)];
  for (let y = 0; y < res; y++) for (let x = 0; x < res; x++) {
    const i = y * res + x; if (!water[i]) continue;
    // 距離場梯度（指向水中心）→ 沿岸切線 = 梯度旋轉 90°
    let gx = D(x + 1, y) - D(x - 1, y), gz = D(x, y + 1) - D(x, y - 1);
    const gl = Math.hypot(gx, gz);
    let tx = 0, tz = 0;
    if (gl > 1e-4) { gx /= gl; gz /= gl; tx = -gz; tz = gx; }
    // 坡降（往低處流）
    let sx = -(HH(x + 1, y) - HH(x - 1, y)), sz = -(HH(x, y + 1) - HH(x, y - 1));
    const sl = Math.hypot(sx, sz); if (sl > 1e-5) { sx /= sl; sz /= sl; } else { sx = 0; sz = 0; }
    const near = clamp(1 - d[i] / o.shore, 0, 1), speed = 0.25 + 0.75 * near;   // 岸邊快、中央慢
    let fx = (tx * o.swirl + sx * o.inflow) * speed + o.current[0];
    let fz = (tz * o.swirl + sz * o.inflow) * speed + o.current[1];
    const fl = Math.hypot(fx, fz); if (fl > 1) { fx /= fl; fz /= fl; }
    vx[i] = fx; vz[i] = fz;
  }
  // 水內平滑（流向不要抖）
  for (let pass = 0; pass < o.blur; pass++) {
    const nx = new Float32Array(vx), nz = new Float32Array(vz);
    for (let y = 1; y < res - 1; y++) for (let x = 1; x < res - 1; x++) {
      const i = y * res + x; if (!water[i]) continue;
      let sx = 0, sz = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = i + dy * res + dx; if (water[j]) { sx += vx[j]; sz += vz[j]; c++; } }
      nx[i] = sx / c; nz[i] = sz / c;
    }
    vx.set(nx); vz.set(nz);
  }
  const out = new Uint8Array(N * 2);
  for (let i = 0; i < N; i++) {
    out[i * 2] = Math.round(clamp(vx[i], -1, 1) * 127.5 + 127.5);
    out[i * 2 + 1] = Math.round(clamp(vz[i], -1, 1) * 127.5 + 127.5);
  }
  return out;
}
export const decodeFlow = (buf, i) => [(buf[i * 2] - 127.5) / 127.5, (buf[i * 2 + 1] - 127.5) / 127.5];
