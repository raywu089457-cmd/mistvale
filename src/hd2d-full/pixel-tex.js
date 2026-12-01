// hd2d-full/pixel-tex.js — 世界座標像素貼圖(T24):16 層 128×128、可無縫平鋪,12.73 texel／世界單位。純 JS,node 可測。
// RGB = 反照率倍率(127.5 = 1.0;每層只有 4–6 階色調,暗階偏冷、亮階偏暖),A = 高度(POM、法線、高度混合用)。
// v 軸往下(列 0 在上):牆與屋頂的「上」就是貼圖的上。
export const PX_N = 128;
export const PX_LAYERS = ['grass', 'litter', 'sand', 'snow', 'rock', 'mason', 'cobble', 'wood', 'thatch', 'slate', 'plaster', 'leaf', 'needle', 'bark', 'cloth', 'metal'];
export const PX = Object.freeze(Object.fromEntries(PX_LAYERS.map((n, i) => [n.toUpperCase(), i])));
const N = PX_N, TAU = Math.PI * 2;
const wrap = v => ((v % N) + N) % N;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
function hash(x, y, s) {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const rngOf = seed => { let i = 0; return () => hash(i++, seed * 7 + 3, seed); };
// 週期雜訊:cx、cy = 整張圖橫、直切幾格
function pn(x, y, cx, s, cy = cx) {
  const fx = x * cx / N, fy = y * cy / N, xi = Math.floor(fx), yi = Math.floor(fy), u0 = fx - xi, v0 = fy - yi, u = u0 * u0 * (3 - 2 * u0), v = v0 * v0 * (3 - 2 * v0);
  const h = (i, j) => hash(((i % cx) + cx) % cx, ((j % cy) + cy) % cy, s);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y, cells, s) => pn(x, y, cells, s) * 0.55 + pn(x, y, cells * 2, s + 1) * 0.3 + pn(x, y, cells * 4, s + 2) * 0.15;
// 週期 Voronoi:回傳 [最近點 id, 到邊界的距離, dx, dy, 到點的距離]
function voronoi(g, seed, squash = 1) {
  const cs = N / g, pts = [];
  for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) pts.push([(i + 0.18 + 0.64 * hash(i, j, seed)) * cs, (j + 0.18 + 0.64 * hash(i, j, seed + 1)) * cs, j * g + i]);
  return (x, y) => {
    let d1 = 1e9, d2 = 1e9, id = 0, ox = 0, oy = 0;
    const ci = Math.floor(x / cs), cj = Math.floor(y / cs);
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const p = pts[(((cj + dj) % g) + g) % g * g + (((ci + di) % g) + g) % g];
      let dx = x + 0.5 - p[0], dy = y + 0.5 - p[1];
      dx -= Math.round(dx / N) * N; dy -= Math.round(dy / N) * N;
      const d = Math.hypot(dx, dy * squash);
      if (d < d1) { d2 = d1; d1 = d; id = p[2]; ox = dx; oy = dy; } else if (d < d2) d2 = d;
    }
    return [id, d2 - d1, ox, oy, d1];
  };
}
// 色階:明度倍率 → RGB(暗部偏冷、亮部偏暖)
const ramp = (tones, tint = 0.06) => tones.map(t => { const k = clamp((t - 1) * 2, -1, 1) * tint; return [t * (1 + k), t * (1 + k * 0.25), t * (1 - k)]; });

let cached = null;
export function makePixelTextures() {
  if (cached) return cached;
  const L = PX_LAYERS.length, data = new Uint8Array(N * N * 4 * L), tone = new Int8Array(N * N), hgt = new Float32Array(N * N);
  const at = (x, y) => wrap(y) * N + wrap(x);
  const set = (x, y, t, h) => { const i = at(x, y); tone[i] = t; if (h !== undefined) hgt[i] = h; };
  const each = f => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const r = f(x, y), i = y * N + x; tone[i] = r[0]; hgt[i] = r[1]; } };
  const commit = (layer, R) => {
    for (let i = 0; i < N * N; i++) {
      const c = R[clamp(tone[i], 0, R.length - 1)], o = (layer * N * N + i) * 4;
      for (let k = 0; k < 3; k++) data[o + k] = Math.round(clamp(c[k] * 127.5, 0, 255));
      data[o + 3] = Math.round(clamp(hgt[i], 0, 1) * 255);
    }
  };

  // 草:大塊明暗 + 一叢一叢的草葉(暗根、亮尖)
  each((x, y) => { const n = fbm(x, y, 6, 11); return [n > 0.56 ? 3 : n < 0.40 ? 1 : 2, 0.30 + n * 0.12]; });
  { const r = rngOf(5);
    for (let k = 0; k < 430; k++) {
      const x = Math.floor(r() * N), y = Math.floor(r() * N), t = r(), l = 2 + Math.floor(r() * 2), b = tone[at(x, y)], hi = Math.min(4, b + 1);
      set(x, y, Math.max(0, b - 1), 0.4); set(x - 1, y - 1, b, 0.55); set(x + 1, y - 1, b, 0.55);
      for (let j = 1; j <= l; j++) set(x, y - j, hi, 0.6 + 0.08 * j);
      if (t > 0.35) set(x - 1, y - 2, hi, 0.7);
      if (t > 0.7) set(x + 2, y - 1, hi, 0.66);
      if (t > 0.82) set(x, y - l - 1, 4, 0.9);
    } }
  commit(PX.GRASS, ramp([0.66, 0.84, 0.99, 1.14, 1.32], 0.10));

  // 林地:腐土 + 落葉、細枝
  each((x, y) => { const n = fbm(x, y, 8, 21); return [n > 0.58 ? 2 : n < 0.42 ? 0 : 1, 0.25 + n * 0.2]; });
  { const r = rngOf(7);
    for (let k = 0; k < 360; k++) {
      const x = Math.floor(r() * N), y = Math.floor(r() * N), c = 2 + Math.floor(r() * 3), d = r() > 0.5 ? 1 : -1;
      set(x, y, c, 0.6); set(x + 1, y, c, 0.62); set(x + d, y - 1, Math.min(4, c + 1), 0.7); set(x + 1 + d, y - 1, c, 0.64); set(x, y + 1, 0, 0.2); set(x + 1, y + 1, 0, 0.2);
    }
    for (let k = 0; k < 22; k++) {
      let x = r() * N, y = r() * N; const a = r() * TAU, l = 5 + r() * 8;
      for (let j = 0; j < l; j++) { set(Math.floor(x), Math.floor(y), 3, 0.75); set(Math.floor(x), Math.floor(y) + 1, 0, 0.2); x += Math.cos(a); y += Math.sin(a) * 0.7; }
    } }
  commit(PX.LITTER, ramp([0.62, 0.84, 1.0, 1.20, 1.42], 0.16));

  // 沙:風紋(一道亮一道暗)+ 稀疏碎粒
  each((x, y) => {
    const n = fbm(x, y, 4, 31), w = (y + 5.5 * Math.sin(x * TAU / N * 2 + n * 5) + n * 16) / 8, f = w - Math.floor(w), br = pn(x, y, 14, 37);
    return [br < 0.40 ? 2 : f < 0.16 ? 3 : f > 0.84 ? 1 : 2, 0.35 + 0.3 * (1 - Math.abs(f - 0.12)) * (br < 0.40 ? 0.4 : 1) + n * 0.1];
  });
  { const r = rngOf(9); for (let k = 0; k < 150; k++) { const x = Math.floor(r() * N), y = Math.floor(r() * N), t = r(); set(x, y, t > 0.55 ? 4 : 0, 0.6); if (t < 0.25) set(x + 1, y, 1, 0.5); } }
  commit(PX.SAND, ramp([0.78, 0.89, 1.0, 1.09, 1.18], 0.08));

  // 雪:大片平、柔和雪痕
  each((x, y) => { const n = fbm(x, y, 5, 41), e = fbm(x, y - 2, 5, 41); return [n > 0.60 ? 3 : n < 0.36 ? 1 : (e - n > 0.035 ? 1 : 2), 0.4 + n * 0.4]; });
  { const r = rngOf(11);
    for (let k = 0; k < 46; k++) { const x = Math.floor(r() * N), y = Math.floor(r() * N), l = 2 + Math.floor(r() * 4); for (let j = 0; j < l; j++) set(x + j, y - (j >> 1), 0, 0.3); }
    for (let k = 0; k < 60; k++) set(Math.floor(r() * N), Math.floor(r() * N), 4, 0.8); }
  commit(PX.SNOW, ramp([0.80, 0.92, 1.0, 1.06, 1.12], 0.10));

  // 岩:塊狀切面,左上受光、右下暗、細裂縫
  { const V = voronoi(9, 51, 1.25), W = voronoi(26, 53, 1.1);
    each((x, y) => {
      const [id, e, dx, dy] = V(x, y), [id2, e2, ux, uy] = W(x, y), h0 = hash(id, 1, 55);
      let t = 2 + (h0 > 0.66 ? 1 : h0 < 0.3 ? -1 : 0);
      if (hash(id2, 2, 56) > 0.74) t += dy + dx < 0 ? 1 : -1;
      if (e < 1.1) t = 0; else if (e < 3.0) t += dx + dy * 1.4 < 0 ? 1 : -1;
      else if (e2 < 0.75 && hash(id2, 5, 57) > 0.45) t -= 1;
      return [clamp(t, 0, 4), e < 1.1 ? 0.08 : clamp(0.4 + h0 * 0.3 + Math.min(e, 5) * 0.04 - (ux + uy) * 0.004, 0, 1)];
    });
    commit(PX.ROCK, ramp([0.56, 0.80, 0.98, 1.15, 1.32], 0.07)); }

  // 石砌:交錯磚,每塊一個底色,上緣亮、下緣暗
  each((x, y) => {
    const row = Math.floor(y / 8), X = wrap(x + (row & 1) * 8 + Math.floor(hash(row, 0, 60) * 3)), bi = Math.floor(X / 16), lx = X % 16, ly = y % 8, h = hash(bi, row, 61), n = pn(x, y, 32, 63);
    if (ly === 7 || lx === 15 || (hash(bi, row, 64) > 0.72 && lx === 8)) return [0, 0.06];
    let t = h > 0.72 ? 3 : h < 0.26 ? 1 : 2;
    if (ly === 0 || lx === 0) t++; else if (ly === 6 || lx === 14) t--; else if (n > 0.72) t--; else if (n < 0.2 && h > 0.4) t++;
    return [clamp(t, 1, 5), 0.6 + h * 0.3 - (ly === 0 || ly === 6 || lx === 0 || lx === 14 ? 0.14 : 0) + (n - 0.5) * 0.12];
  });
  commit(PX.MASON, ramp([0.50, 0.78, 0.95, 1.08, 1.22, 1.32], 0.06));

  // 鵝卵石
  { const V = voronoi(14, 71);
    each((x, y) => {
      const [id, e, dx, dy] = V(x, y), h = hash(id, 1, 73);
      if (e < 1.35) return [0, 0.06];
      let t = h > 0.7 ? 3 : h < 0.25 ? 1 : 2;
      if (e < 3.2) t += dx + dy < -0.5 ? 1 : -1;
      return [clamp(t, 1, 5), 0.35 + Math.min(e, 5) * 0.11];
    });
    commit(PX.COBBLE, ramp([0.50, 0.78, 0.95, 1.07, 1.20, 1.32], 0.06)); }

  // 木板:直紋
  each((x, y) => {
    const pl = Math.floor(x / 8), lx = x % 8, h = hash(pl, 0, 81), j = Math.floor(h * 100) + 12, jy = wrap(y - j) % 64, g = pn(x, y + pl * 17, 64, 82, 8), kx = lx - 4, k0 = wrap(y - j - 29) % 64, kd = Math.hypot(kx * 1.2, k0 > 32 ? k0 - 64 : k0);
    if (lx === 7) return [0, 0.06];
    if (jy === 0) return [0, 0.1];
    let t = h > 0.6 ? 3 : h < 0.25 ? 1 : 2;
    if (g > 0.66) t++; else if (g < 0.32) t--;
    if (lx === 0) t++; else if (lx === 6) t--;
    if (hash(pl, 3, 84) > 0.55 && kd < 2.4) t = kd < 1.2 ? 0 : 1;
    if ((jy === 3 || jy === 61) && (lx === 2 || lx === 5)) t = 0;
    return [clamp(t, 0, 4), 0.62 + (g - 0.5) * 0.25 - (lx === 0 || lx === 6 ? 0.12 : 0)];
  });
  commit(PX.WOOD, ramp([0.56, 0.82, 0.98, 1.12, 1.24], 0.07));

  // 茅草:16 列一層,草束下緣參差、壓著下一層的影子
  each((x, y) => {
    const r0 = Math.floor(y / 16), rag = r => Math.floor(hash(Math.floor(x / 2), ((r % 8) + 8) % 8, 91) * 5), ly0 = y % 16, over = ly0 < rag(r0) ? 1 : 0, row = (r0 - over + 8) % 8, ly = ly0 + over * 16;
    const b = hash(Math.floor(wrap(x + row * 5) / 3), row, 92), s = hash(x, row * 2 + (ly > 8 ? 1 : 0), 93), under = ly0 - rag(r0);
    let t = b > 0.68 ? 3 : b < 0.28 ? 1 : 2;
    if (s > 0.84) t++; else if (s < 0.14) t--;
    if (!over && under < 2) t = under < 1 ? 0 : Math.min(t, 1);
    else if (over && under >= -2) t = Math.min(4, t + 1);
    return [clamp(t, 0, 4), clamp(0.18 + 0.62 * (ly / 20) + (b - 0.5) * 0.16 + (s - 0.5) * 0.1, 0, 1)];
  });
  commit(PX.THATCH, ramp([0.66, 0.87, 0.99, 1.09, 1.19], 0.10));

  // 瓦／石板:交錯圓角瓦
  each((x, y) => {
    const row = Math.floor(y / 8), X = wrap(x + (row & 1) * 4), bi = Math.floor(X / 8), lx = X % 8, ly = y % 8, h = hash(bi, row, 101);
    if (lx === 7 || (ly === 7 && lx === 0) || (ly >= 6 && lx === 6 && ly === 7)) return [0, 0.1];
    let t = h > 0.7 ? 3 : h < 0.3 ? 1 : 2;
    if (ly === 0) t = 0; else if (ly === 7) t++; else if (lx === 0) t++;
    return [clamp(t, 0, 4), 0.2 + 0.7 * ly / 7];
  });
  commit(PX.SLATE, ramp([0.58, 0.84, 0.97, 1.10, 1.24], 0.05));

  // 灰泥:大塊淡斑 + 幾道裂紋
  each((x, y) => { const n = fbm(x, y, 7, 111), m = pn(x, y, 40, 113); return [n > 0.60 ? 3 : n < 0.38 ? 1 : 2 + (m > 0.86 ? 1 : m < 0.12 ? -1 : 0), 0.45 + n * 0.2 + (m - 0.5) * 0.1]; });
  { const r = rngOf(13); for (let k = 0; k < 12; k++) { let x = r() * N, y = r() * N; const l = 6 + r() * 12; for (let j = 0; j < l; j++) { set(Math.floor(x), Math.floor(y), 0, 0.2); x += r() * 2 - 1; y += 0.4 + r() * 0.8; } } }
  commit(PX.PLASTER, ramp([0.86, 0.94, 1.0, 1.05, 1.1], 0.06));

  // 葉叢:一團一團的葉球,左上亮、右下暗邊
  { const V = voronoi(11, 121), W = voronoi(34, 123);
    each((x, y) => {
      const [id, e, dx, dy, d] = V(x, y), [i2, e2, ux, uy] = W(x, y), h = hash(id, 1, 124), q = hash(i2, 1, 125);
      const s = -(dx * 0.6 + dy) / 6.5 + (h - 0.5) * 0.5 + (q - 0.5) * 0.9;
      let t = s > 0.62 ? 4 : s > 0.18 ? 3 : s > -0.32 ? 2 : s > -0.75 ? 1 : 0;
      if (e < 1.2 && dx * 0.6 + dy > 0) t = 0; else if (e2 < 0.9 && ux + uy > 0.4) t = Math.max(0, t - 1);
      return [t, clamp(0.75 - d * 0.055 + (q - 0.5) * 0.2, 0, 1)];
    });
    commit(PX.LEAF, ramp([0.60, 0.80, 0.98, 1.18, 1.38], 0.12)); }

  // 針葉:一排排往下垂的尖
  each((x, y) => {
    const row = Math.floor(y / 8), X = wrap(x + (row & 1) * 4 + Math.floor(hash(row, 1, 131) * 5)), bi = Math.floor(X / 8), lx = X % 8, ly = y % 8, h = hash(bi, row, 133), c = Math.abs(lx - 3.5), half = 4 - ly * 0.5;
    if (c > half) return [ly < 2 ? 1 : 0, 0.15];
    let t = h > 0.65 ? 3 : 2;
    if (lx < 3 && ly < 4) t++;
    if (c > half - 1) t--;
    if (ly >= 6) t++;
    return [clamp(t, 0, 4), 0.35 + 0.5 * (1 - c / 4)];
  });
  commit(PX.NEEDLE, ramp([0.62, 0.82, 0.98, 1.14, 1.32], 0.10));

  // 樹皮
  each((x, y) => { const n = pn(x, y, 48, 141, 10), m = pn(x, y, 24, 143); return [clamp((n > 0.66 ? 3 : n < 0.30 ? 0 : n < 0.45 ? 1 : 2) + (m > 0.8 ? 1 : 0), 0, 4), n]; });
  commit(PX.BARK, ramp([0.60, 0.82, 1.0, 1.15, 1.28], 0.06));
  // 布
  each((x, y) => { const w = (x + y) & 1, n = fbm(x, y, 8, 151), f = pn(x, y, 16, 153, 4); return [clamp(2 + (f > 0.66 ? 1 : f < 0.32 ? -1 : 0) + (n > 0.7 && w ? 1 : 0), 0, 4), 0.5 + (f - 0.5) * 0.3]; });
  commit(PX.CLOTH, ramp([0.78, 0.89, 1.0, 1.09, 1.16], 0.05));
  // 金屬:拉絲 + 鉚釘
  each((x, y) => {
    if (x % 16 === 3 && y % 16 === 3) return [4, 1];
    if (x % 16 === 4 && y % 16 === 4) return [0, 0.2];
    const n = pn(x, y, 16, 161, 64);
    return [hash(x, y, 163) < 0.02 ? 0 : n > 0.66 ? 3 : n < 0.34 ? 1 : 2, 0.5 + (n - 0.5) * 0.2];
  });
  commit(PX.METAL, ramp([0.70, 0.88, 1.0, 1.12, 1.34], 0.04));

  cached = { width: N, height: N, layers: L, data };
  return cached;
}
