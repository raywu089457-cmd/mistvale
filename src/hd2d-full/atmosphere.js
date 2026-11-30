// hd2d-full/atmosphere.js — 時段(白/昏/夜/深)→ 太陽、天光、霧、調色。純資料,node 可測。
// 輸入是 nightAmount(0 = 白天、0.31 = 黃昏、0.84 = 夜、1 = 深夜),中間連續內插。
// 掛點:params.js 寫好之後,由它提供同樣欄位的物件,取代 lookAt() 的結果(index.js 的 fillFrame 只讀這些欄位)。
// 太陽方向用「畫面座標」描述:[往右, 朝鏡頭, 往上],再換成世界座標(鏡頭方位角鎖死 45°)。
const K = [
  { n: 0.00, sun: [0.74, 0.34, 0.76], col: [1.00, 0.92, 0.78], i: 3.25, zen: [0.060, 0.205, 0.580], hor: [0.270, 0.460, 0.680], glow: [1.00, 0.86, 0.62], glowK: 0.30,
    sky: [0.50, 0.66, 0.95], skyI: 0.92, gnd: [0.50, 0.43, 0.32], gndI: 0.50, fill: [0.62, 0.72, 0.95], fillI: 0.22, fog: [0.56, 0.70, 0.84],
    exp: 0.92, lift: [0.006, 0.006, 0.014], gain: [1.02, 1.00, 0.97], sat: 1.08, con: 1.04 },
  { n: 0.31, sun: [0.90, 0.16, 0.40], col: [1.00, 0.56, 0.27], i: 3.30, zen: [0.070, 0.085, 0.260], hor: [0.560, 0.260, 0.180], glow: [1.00, 0.55, 0.24], glowK: 0.85,
    sky: [0.48, 0.44, 0.78], skyI: 0.66, gnd: [0.46, 0.28, 0.24], gndI: 0.40, fill: [0.46, 0.46, 0.86], fillI: 0.26, fog: [0.62, 0.40, 0.44],
    exp: 1.00, lift: [0.016, 0.008, 0.024], gain: [1.05, 0.99, 0.92], sat: 1.10, con: 1.05 },
  { n: 0.84, sun: [-0.42, 0.52, 0.74], col: [0.50, 0.64, 1.00], i: 0.66, zen: [0.012, 0.024, 0.085], hor: [0.052, 0.085, 0.200], glow: [0.30, 0.42, 0.80], glowK: 0.22,
    sky: [0.20, 0.30, 0.66], skyI: 0.46, gnd: [0.13, 0.14, 0.28], gndI: 0.34, fill: [0.26, 0.36, 0.78], fillI: 0.20, fog: [0.045, 0.072, 0.170],
    exp: 1.12, lift: [0.004, 0.006, 0.018], gain: [0.98, 1.00, 1.05], sat: 1.06, con: 1.04 },
  { n: 1.00, sun: [-0.52, 0.44, 0.80], col: [0.42, 0.56, 1.00], i: 0.42, zen: [0.006, 0.012, 0.050], hor: [0.026, 0.044, 0.120], glow: [0.22, 0.32, 0.70], glowK: 0.16,
    sky: [0.15, 0.24, 0.60], skyI: 0.36, gnd: [0.10, 0.11, 0.24], gndI: 0.26, fill: [0.20, 0.30, 0.72], fillI: 0.16, fog: [0.024, 0.040, 0.110],
    exp: 1.12, lift: [0.003, 0.005, 0.018], gain: [0.96, 1.00, 1.07], sat: 1.04, con: 1.05 },
];
const S = Math.SQRT1_2;
const toWorld = v => { const x = v[0] * S + v[1] * S, z = -v[0] * S + v[1] * S, l = Math.hypot(x, v[2], z) || 1; return [x / l, v[2] / l, z / l]; };
const mix = (a, b, t) => a + (b - a) * t;
const seg = n => { const x = Math.max(0, Math.min(1, n)); let i = 0; while (i < K.length - 2 && x > K[i + 1].n) i++; return [i, Math.max(0, Math.min(1, (x - K[i].n) / (K[i + 1].n - K[i].n)))]; };

export function lookAt(n) {
  const [i, t0] = seg(n), A = K[i], B = K[i + 1], t = t0 * t0 * (3 - 2 * t0), out = {};
  for (const k in A) if (k !== 'n') out[k] = Array.isArray(A[k]) ? A[k].map((v, j) => mix(v, B[k][j], t)) : mix(A[k], B[k], t);
  out.sunW = toWorld(out.sun);
  return out;
}
// 調色 LUT 的混合:[白, 昏, 夜, 深] 四張表的權重(LUT 掛點用,見 index.js 的 setLut)
export function slotWeights(n) {
  const w = [0, 0, 0, 0], [i, t] = seg(n);
  w[i] = 1 - t; w[i + 1] = t;
  return w;
}
