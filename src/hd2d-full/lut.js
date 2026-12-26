// lut.js — 程序產生的 3D 調色 LUT（T21）。暮影村自己的色調：溫暖、乾淨、不過曝、不死黑、膚色不偏綠。
// 純 JS。buildLUT(profile, size=32) → Uint8Array(size³·4)，RGBA8，排列 index = ((b·size + g)·size + r)·4（r 最快），
// 可直接 texImage3D(RGBA8, size,size,size)。
//
// 輸入/輸出域：LUT 吃「顯示端 sRGB 編碼」的 0..1 顏色（ACES 與 sRGB OETF 之後取樣）。
//   取樣座標：uvw = (c·(size−1) + 0.5) / size（c 為 0..1 的顏色）。
// 恆等性：profile.strength = 0（或 IDENTITY_PROFILE）時，每個格點輸出 = round(格點座標·255)，與輸入完全相同。
// 效果強度（連續內插）不在這裡做：著色器用 mix(c, lut(c), gradeMix)，gradeMix 來自 params 的 effectStrength。
//
// profile 欄位（全部都可省略 → 中性）：
//   strength 0..1 整張 LUT 與恆等內插；temp −1..1（暖+）；tint −1..1（洋紅+）；sat 飽和度倍率；vibrance 低飽和色多推；
//   contrast 以 pivot（0.5 顯示灰）為中心的 S 曲線；shadow/mid/high = [r,g,b] 三段色調加減（顯示域，小量）；
//   floor 黑位抬升（避免死黑，並帶 floorTint）；roll 高光軟收（避免白爆）；skin 膚色保護 0..1。

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const IDENTITY_PROFILE = Object.freeze({ strength: 0 });
export const LUT_SLOTS = ['day', 'dusk', 'night', 'late'];
export const LUT_BIOMES = ['village', 'forest', 'taiga', 'desert', 'plain', 'snow', 'sea', 'mountain', 'heaven', 'hell', 'birch'];

const DEF = {
  strength: 1, temp: 0, tint: 0, sat: 1, vibrance: 0, contrast: 1, pivot: 0.5,
  shadow: [0, 0, 0], mid: [0, 0, 0], high: [0, 0, 0],
  floor: 0, floorTint: [0, 0, 0], roll: 0, skin: 0.8,
};

// ── 單一顏色（顯示域 0..1）過一次調色 ────────────────────────────────────────
function hueOf(r, g, b) {   // 度，0..360
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 1e-6) return 0;
  let h;
  if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
  h *= 60; return h < 0 ? h + 360 : h;
}
export function gradeColor(p, r, g, b, out) {
  const s = p.strength;
  if (s <= 0) { out[0] = r; out[1] = g; out[2] = b; return out; }
  const L0 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // 1) 色溫／色調：乘法，並用最大分量正規化，白色不會被推到 >1（不過曝）
  let wr = 1 + 0.16 * p.temp + 0.04 * p.tint, wg = 1 - 0.08 * p.tint + 0.02 * p.temp, wb = 1 - 0.18 * p.temp + 0.04 * p.tint;
  const wm = Math.max(wr, wg, wb); wr /= wm; wg /= wm; wb /= wm;
  const R0 = r * wr, G0 = g * wg, B0 = b * wb;
  let R = R0, G = G0, B = B0;
  // 2) 三段色調：以亮度為權重（陰影 / 中間 / 高光）
  const ws = 1 - sstep(0.05, 0.55, L0), wh = sstep(0.45, 0.95, L0), wmid = 1 - ws - wh;
  R += p.shadow[0] * ws + p.mid[0] * wmid + p.high[0] * wh;
  G += p.shadow[1] * ws + p.mid[1] * wmid + p.high[1] * wh;
  B += p.shadow[2] * ws + p.mid[2] * wmid + p.high[2] * wh;
  // 3) 飽和度（含 vibrance：越灰越推；膚色色相區間降低推力，避免偏綠偏橘）
  let L1 = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const mx = Math.max(R, G, B), mn = Math.min(R, G, B), chroma = mx > 1e-5 ? (mx - mn) / mx : 0;
  let sat = p.sat + p.vibrance * (1 - chroma);
  const hue = hueOf(clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1));
  const skinW = chroma > 0.12 && chroma < 0.75 ? sstep(8, 22, hue) * (1 - sstep(48, 62, hue)) * sstep(0.2, 0.5, L0) : 0;
  sat = lerp(sat, 1 + (sat - 1) * 0.25, skinW * p.skin);
  R = L1 + (R - L1) * sat; G = L1 + (G - L1) * sat; B = L1 + (B - L1) * sat;
  // 4) 對比：單調 S 曲線（pivot 以上推高、以下壓低），c=1 為恆等
  if (p.contrast !== 1) {
    const k = p.contrast, pv = p.pivot;
    const f = x => { x = clamp(x, 0, 1); return x < pv ? pv * Math.pow(x / pv, k) : 1 - (1 - pv) * Math.pow((1 - x) / (1 - pv), k); };
    R = f(R); G = f(G); B = f(B);
  }
  // 5) 黑位抬升（帶一點色）與高光軟收
  if (p.floor > 0) {
    R = p.floor * (1 + p.floorTint[0]) + (1 - p.floor) * R;
    G = p.floor * (1 + p.floorTint[1]) + (1 - p.floor) * G;
    B = p.floor * (1 + p.floorTint[2]) + (1 - p.floor) * B;
  }
  if (p.roll > 0) {   // 0.86 以上輕輕往下收一點弧度（單調、端點 0.86 與 1.0 不動），讓亮部不要貼平
    const t0 = 0.86, f = x => (x <= t0 ? x : x - p.roll * 0.03 * Math.sin(Math.PI * (x - t0) / (1 - t0)));
    R = f(R); G = f(G); B = f(B);
  }
  R = clamp(R, 0, 1); G = clamp(G, 0, 1); B = clamp(B, 0, 1);
  out[0] = lerp(r, R, s); out[1] = lerp(g, G, s); out[2] = lerp(b, B, s);
  return out;
}

export function buildLUT(profile = {}, size = 32) {
  const p = { ...DEF, ...profile };
  const out = new Uint8Array(size * size * size * 4);
  const tmp = [0, 0, 0], inv = 1 / (size - 1);
  let o = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        gradeColor(p, r * inv, g * inv, b * inv, tmp);
        out[o++] = Math.round(clamp(tmp[0], 0, 1) * 255);
        out[o++] = Math.round(clamp(tmp[1], 0, 1) * 255);
        out[o++] = Math.round(clamp(tmp[2], 0, 1) * 255);
        out[o++] = 255;
      }
    }
  }
  return out;
}
// CPU 端的 LUT 取樣（單元測試／預覽用；最近格點三線性）
export function sampleLUT(lut, size, r, g, b, out = [0, 0, 0]) {
  const f = c => clamp(c, 0, 1) * (size - 1);
  const fr = f(r), fg = f(g), fb = f(b);
  const r0 = Math.min(size - 2, Math.floor(fr)), g0 = Math.min(size - 2, Math.floor(fg)), b0 = Math.min(size - 2, Math.floor(fb));
  const tr = fr - r0, tg = fg - g0, tb = fb - b0;
  out[0] = out[1] = out[2] = 0;
  for (let k = 0; k < 8; k++) {
    const dr = k & 1, dg = (k >> 1) & 1, db = (k >> 2) & 1;
    const w = (dr ? tr : 1 - tr) * (dg ? tg : 1 - tg) * (db ? tb : 1 - tb);
    const i = (((b0 + db) * size + (g0 + dg)) * size + (r0 + dr)) * 4;
    out[0] += lut[i] / 255 * w; out[1] += lut[i + 1] / 255 * w; out[2] += lut[i + 2] / 255 * w;
  }
  return out;
}
// 兩張 LUT 的 CPU 混合（renderer 在 GPU 做；這個給預覽與測試）
export function mixLUT(a, b, t, out = new Uint8Array(a.length)) {
  for (let i = 0; i < a.length; i++) out[i] = Math.round(a[i] + (b[i] - a[i]) * t);
  return out;
}

// ── 暮影村色調：四時段基底 × 十個地區偏移 ────────────────────────────────────
// 基底：白天乾淨偏暖、黃昏橘紫、夜晚冷藍但燈火保留暖色、深夜更靜。陰影一律往藍紫偏（不往青綠偏，膚色才不會發綠）。
const BASE = {
  day: { temp: 0.05, tint: 0.00, sat: 1.07, vibrance: 0.10, contrast: 1.06, shadow: [0.004, 0.004, 0.016], mid: [0.004, 0.002, -0.002], high: [0.006, 0.003, -0.004], floor: 0.012, floorTint: [0.0, 0.0, 0.6], roll: 0.30 },
  dusk: { temp: 0.22, tint: 0.08, sat: 1.08, vibrance: 0.10, contrast: 1.06, shadow: [0.012, 0.004, 0.030], mid: [0.010, 0.000, -0.006], high: [0.016, 0.006, -0.010], floor: 0.016, floorTint: [0.2, 0.0, 0.8], roll: 0.32 },
  night: { temp: -0.20, tint: 0.04, sat: 1.1, vibrance: 0.14, contrast: 1.05, shadow: [-0.004, 0.004, 0.034], mid: [-0.004, 0.000, 0.014], high: [0.010, 0.004, -0.006], floor: 0.016, floorTint: [0.0, 0.1, 0.9], roll: 0.30 },
  late: { temp: -0.26, tint: 0.06, sat: 1.04, vibrance: 0.12, contrast: 1.05, shadow: [-0.006, 0.002, 0.040], mid: [-0.006, 0.000, 0.018], high: [0.008, 0.002, -0.004], floor: 0.02, floorTint: [0.0, 0.1, 1.0], roll: 0.30 },
};
// 地區偏移：加在基底上（數值欄位相加，陣列逐項相加，sat/contrast 相乘）
const BIOME_DELTA = {
  village: {},
  birch: { temp: 0.055, tint: 0.015, contrast: 0.98, mid: [0.008, 0.004, -0.002], floor: 0.003 },
  forest: { temp: -0.04, tint: -0.03, sat: 1.04, vibrance: 0.04, mid: [-0.002, 0.004, 0.0] },
  taiga: { temp: -0.12, sat: 0.94, contrast: 0.99, mid: [-0.002, 0.002, 0.008] },
  desert: { temp: 0.10, tint: 0.02, sat: 1.02, contrast: 1.04, high: [0.008, 0.002, -0.010], roll: 0.06 },
  plain: { temp: 0.04, sat: 1.04, contrast: 0.98, floor: 0.004 },
  snow: { temp: -0.10, sat: 0.9, contrast: 0.97, shadow: [-0.004, 0.0, 0.020], floor: 0.006 },
  sea: { temp: -0.10, tint: -0.04, sat: 1.04, high: [-0.004, 0.004, 0.010], mid: [-0.004, 0.002, 0.008] },
  mountain: { temp: -0.08, sat: 0.92, contrast: 1.05, shadow: [-0.002, 0.0, 0.014] },
  heaven: { temp: 0.14, tint: 0.02, sat: 1.0, contrast: 0.92, vibrance: 0.04, floor: 0.004, high: [0.012, 0.010, -0.002], roll: 0.12 },
  hell: { temp: 0.16, tint: 0.10, sat: 1.1, contrast: 1.12, shadow: [0.020, -0.004, -0.006], mid: [0.014, -0.004, -0.008], high: [0.014, 0.0, -0.010], floor: 0.0 },
};
function compose(base, d) {
  const o = { ...DEF, ...base };
  for (const [k, v] of Object.entries(d)) {
    if (Array.isArray(v)) o[k] = o[k].map((x, i) => x + v[i]);
    else if (k === 'sat' || k === 'contrast') o[k] = o[k] * v;
    else o[k] = o[k] + v;
  }
  o.floor = Math.max(0, o.floor);
  return o;
}
const profileTable = {};
for (const biome of LUT_BIOMES) {
  profileTable[biome] = {};
  for (const slot of LUT_SLOTS) profileTable[biome][slot] = Object.freeze(compose(BASE[slot], BIOME_DELTA[biome]));
}
// 缺的地區一律回 village（Proxy：PROFILES.unknownBiome → village）
export const PROFILES = new Proxy(profileTable, { get: (t, k) => (k in t ? t[k] : t.village) });
export function getProfile(biome, slot) {
  const b = profileTable[biome] || profileTable.village;
  return b[slot] || b.day;
}
const lutCache = new Map();
export function lutFor(biome, slot, size = 32) {
  const key = `${profileTable[biome] ? biome : 'village'}|${slot}|${size}`;
  let l = lutCache.get(key);
  if (!l) { l = buildLUT(getProfile(biome, slot), size); lutCache.set(key, l); }
  return l;
}
