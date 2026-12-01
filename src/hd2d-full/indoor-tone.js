// indoor-tone.js — 室內色調(T23):地下城條(drawDungeonStrip)是另外一張 2D canvas,不走 WebGL 管線,
// 所以用「跟主場景同一組 3D LUT」擬合出一組等效色調,再用兩次 canvas 合成(multiply + lighter)＋一層淡暗角貼上去:
//   · 每個通道擬合 out ≈ a·in + b(取 LUT 在 5³ 格點上的取樣,最小平方);a>1 時改成 a=1、b 補差(multiply 只會變暗)。
//   · 色調 = lutFor('mountain','dusk')(暖色火把光、偏灰)再乘一個 dim(室內沒有太陽,整體稍暗)。
//   · 強度 s(效果強度 0..1)對單位色調線性內插:s=0 完全不動,所以跟主場景的「效果強度」一致。
//   · 只在單位與背景畫完之後、文字之前呼叫:名字、傷害數字不吃色調(跟主場景的 UI 文字原則一致)。
// 成本:兩次 fillRect＋一次漸層 fillRect,每幀 < 0.2 ms,沒有讀回像素。純 JS,不碰 GL。
import { lutFor, sampleLUT } from './lut.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const INDOOR_DIM = [0.90, 0.86, 0.82];

let cache = null;
export function fitIndoorTone({ biome = 'mountain', slot = 'dusk', dim = INDOOR_DIM, size = 17, grid = 5 } = {}) {
  const key = biome + '|' + slot + '|' + dim.join(',');
  if (cache && cache.key === key) return cache.tone;
  const lut = lutFor(biome, slot, size), o = [0, 0, 0];
  const mul = [1, 1, 1], add = [0, 0, 0];
  // 每個通道:以 grid³ 個取樣點對「同一通道的輸入」做線性迴歸
  for (let ch = 0; ch < 3; ch++) {
    let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0;
    for (let r = 0; r < grid; r++) for (let g = 0; g < grid; g++) for (let b = 0; b < grid; b++) {
      const c = [r / (grid - 1), g / (grid - 1), b / (grid - 1)];
      sampleLUT(lut, size, c[0], c[1], c[2], o);
      const x = c[ch], y = o[ch] * dim[ch];
      sx += x; sy += y; sxx += x * x; sxy += x * y; n++;
    }
    let a = (n * sxy - sx * sy) / Math.max(1e-9, n * sxx - sx * sx), bb = (sy - a * sx) / n;
    if (a > 1) { bb += (a - 1) * (sx / n); a = 1; }        // multiply 不能放大
    mul[ch] = clamp(a, 0.2, 1); add[ch] = clamp(bb, 0, 0.3);
  }
  const tone = { mul, add, vignette: 0.30, biome, slot };
  cache = { key, tone };
  return tone;
}
// 強度內插:s=0 → 單位(mul=1、add=0、vignette=0)
export function indoorToneAt(strength, base = fitIndoorTone()) {
  const s = clamp(Number.isFinite(strength) ? strength : 1, 0, 1);
  return { mul: base.mul.map(a => 1 + (a - 1) * s), add: base.add.map(b => b * s), vignette: base.vignette * s, strength: s };
}
const to255 = v => Math.round(clamp(v, 0, 1) * 255);
const vigCache = new Map();
// 貼到 ctx 上(整個 canvas 範圍)。strength<=0.003 什麼都不做。
export function paintIndoorTone(ctx, W, H, strength = 1) {
  const t = indoorToneAt(strength);
  if (t.strength <= 0.003) return false;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = `rgb(${to255(t.mul[0])},${to255(t.mul[1])},${to255(t.mul[2])})`;
  ctx.fillRect(0, 0, W, H);
  if (t.add[0] + t.add[1] + t.add[2] > 0.004) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgb(${to255(t.add[0])},${to255(t.add[1])},${to255(t.add[2])})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (t.vignette > 0.004 && ctx.createRadialGradient) {
    ctx.globalCompositeOperation = 'multiply';
    const k = W + 'x' + H + ':' + t.vignette.toFixed(3);
    let g = vigCache.get(k);
    if (!g || g.ctx !== ctx) {
      const gr = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.hypot(W, H) * 0.55), v = 1 - t.vignette;
      gr.addColorStop(0, 'rgb(255,255,255)'); gr.addColorStop(0.55, 'rgb(255,255,255)'); gr.addColorStop(1, `rgb(${to255(v)},${to255(v)},${to255(v)})`);
      g = { gr, ctx }; vigCache.clear(); vigCache.set(k, g);
    }
    ctx.fillStyle = g.gr; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
  return true;
}
