// cw-materials.js — Cinderwatch 風格程序化 11 層細節材質（TEXTURE_2D_ARRAY）與 3D 表面材質分類
// 純 JS、不依賴 WebGL／DOM，可供 Node 單元測試（test-cw-materials.mjs）與 hd2d-webgl2.js 共用。
// 移植自 Cinderwatch 10-gfx.js：11 層 64×64 可無縫平鋪的 RGBA 材質（RGB = 以 127.5 為 1.0 的反照率微調，A = 微高度圖供 Mikkelsen 螢幕空間凹凸用）。

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
};
const dist2 = (ax, ay, bx, by) => {
  const dx = ax - bx, dy = ay - by;
  return dx * dx + dy * dy;
};

export const L_DIRT = 0;
export const L_ROCK = 1;
export const L_MASON = 2;
export const L_WOOD = 3;
export const L_COBBLE = 4;
export const L_METAL = 5;
export const L_SLATE = 6;
export const L_CLOTH = 7;
export const L_PLAIN = 8;
export const L_BONE = 9;
export const L_THATCH = 10;

export const CW_TEX_LAYERS = 11;
export const CW_TEX_N = 64;
export const CW_LAYER_NAMES = Object.freeze([
  'dirt', 'rock', 'mason', 'wood', 'cobble', 'metal', 'slate', 'cloth', 'plain', 'bone', 'thatch',
]);

// 決定性整數雜湊（與 Cinderwatch 00-util.js 一致）
export function h2(x, y, s = 0) {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function pnoise(x, y, per, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = k => ((k % per) + per) % per;
  const a = h2(m(xi), m(yi), s);
  const b = h2(m(xi + 1), m(yi), s);
  const c = h2(m(xi), m(yi + 1), s);
  const d = h2(m(xi + 1), m(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function pnoise2(x, y, perX, perY, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const mx = k => ((k % perX) + perX) % perX;
  const my = k => ((k % perY) + perY) % perY;
  const a = h2(mx(xi), my(yi), s);
  const b = h2(mx(xi + 1), my(yi), s);
  const c = h2(mx(xi), my(yi + 1), s);
  const d = h2(mx(xi + 1), my(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function pfbm(x, y, per, s = 0, oct = 3) {
  let a = 0.5, f = 1, sum = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    sum += a * pnoise(x * f, y * f, per * f, s + i * 31);
    n += a;
    a *= 0.5;
    f *= 2;
  }
  return sum / n;
}

// 產生 11 層 64×64 RGBA 程序化材質（2D Texture Array 資料）
let cachedDetail = null;
export function makeCwDetailTextures() {
  if (cachedDetail) return cachedDetail;
  const N = CW_TEX_N;
  const data = new Uint8Array(N * N * 4 * CW_TEX_LAYERS);
  const put = (layer, x, y, r, g, b, h) => {
    const i = ((layer * N + y) * N + x) * 4;
    data[i] = Math.round(clamp(r * 127.5, 0, 255));
    data[i + 1] = Math.round(clamp(g * 127.5, 0, 255));
    data[i + 2] = Math.round(clamp(b * 127.5, 0, 255));
    data[i + 3] = Math.round(clamp(h * 255, 0, 255));
  };

  // L_COBBLE Voronoi 種子點（週期平鋪）
  const CG = 8, CS = N / CG, sites = [];
  for (let j = 0; j < CG; j++) {
    for (let i = 0; i < CG; i++) {
      sites.push([
        (i + 0.2 + 0.6 * h2(i, j, 11)) * CS,
        (j + 0.2 + 0.6 * h2(i, j, 12)) * CS,
        h2(i, j, 13),
        h2(i, j, 14),
      ]);
    }
  }

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      // 0: L_DIRT — 泥土、樹葉斑駁、苔蘚與沙地微粒
      {
        const n = pfbm(x / 8, y / 8, 8, 1, 4), sp = h2(x, y, 3), n2 = pfbm(x / 16, y / 16, 4, 5, 2);
        let m = 0.78 + 0.34 * n + (n2 - 0.5) * 0.2;
        let h = 0.35 + 0.35 * n;
        if (sp > 0.985) { m += 0.14; h += 0.4; }
        else if (sp < 0.03) { m -= 0.1; h -= 0.12; }
        put(L_DIRT, x, y, m * 1.02, m, m * 0.97, h);
      }
      // 1: L_ROCK — 岩層條紋、雙頻細裂縫與顆粒起伏
      {
        const n = pfbm(x / 8, y / 8, 8, 21, 4);
        const n2 = pfbm(x / 16, y / 16, 4, 23, 3);
        const n3 = pfbm(x / 16 + 9, y / 16 + 3, 4, 27, 3);
        const crack = (Math.abs(n2 - 0.5) < 0.022 || Math.abs(n3 - 0.52) < 0.016) ? 1 : 0;
        const strata = Math.sin((y + n2 * 26) * TAU / 16) * 0.05;
        const m = 0.74 + 0.42 * n + strata - crack * 0.34 + (h2(x, y, 29) - 0.5) * 0.08;
        const h = 0.3 + 0.6 * n - crack * 0.4;
        put(L_ROCK, x, y, m, m, m * 1.03, h);
      }
      // 2: L_MASON — 交錯石砌方塊、灰漿溝縫與倒角明暗
      {
        const row = Math.floor(y / 8), ox = (row & 1) ? 8 : 0;
        const bx = Math.floor((x + ox) / 16), lx = (x + ox) % 16, ly = y % 8;
        const id = h2(bx % 4, row, 31), id2 = h2(bx % 4, row, 32);
        const mortar = (ly === 0 || lx === 0);
        const n = pnoise2(x / 2, y / 2, 32, 32, 33) - 0.5;
        let m = 0.8 + 0.32 * id + n * 0.2, h = 0.66 + 0.2 * id2 + n * 0.15;
        if (id2 > 0.86) { m -= 0.12; h -= 0.22; }
        if (ly === 1 || lx === 1) m += 0.09;
        if (ly === 7 || lx === 15) m -= 0.1;
        let r = m * (1 + (id - 0.5) * 0.06), g = m, b = m * (1 - (id - 0.5) * 0.08);
        if (mortar) { r = g = b = 0.46 + n * 0.1; h = 0.12; }
        put(L_MASON, x, y, r, g, b, h);
      }
      // 3: L_WOOD — 木板條、木紋年輪、接縫、鉚釘與木節
      {
        const pl = Math.floor(x / 8), lx = x % 8, id = h2(pl, 0, 41);
        const grain = pnoise2(x * 1.25, y / 7, 80, 9, 42 + pl);
        const g2 = pnoise2(x * 2.5, y / 3, 160, 21, 44);
        let m = 0.8 + 0.28 * id + (grain - 0.5) * 0.34 + (g2 - 0.5) * 0.12;
        let h = 0.55 + grain * 0.25;
        const joint = Math.floor(8 + id * 48);
        if (lx === 0 || y === joint) { m = 0.42; h = 0.1; }
        else if (lx === 1) m += 0.06;
        else if (lx === 7) m -= 0.08;
        if ((y === (joint + 3) % N || y === (joint + N - 3) % N) && (lx === 2 || lx === 6)) { m = 0.38; h = 0.8; }
        const knot = dist2(lx, y, 4, (joint + 29) % N);
        if (knot < 5 && id > 0.5) m -= 0.2 * (1 - knot / 5);
        put(L_WOOD, x, y, m * 1.03, m, m * 0.95, h);
      }
      // 4: L_COBBLE — Voronoi 圓潤鵝卵石鋪面
      {
        let d1 = 1e9, d2 = 1e9, s1 = null;
        for (const s of sites) {
          let dx = Math.abs(x + 0.5 - s[0]), dy = Math.abs(y + 0.5 - s[1]);
          if (dx > N / 2) dx = N - dx;
          if (dy > N / 2) dy = N - dy;
          const d = Math.sqrt(dx * dx * 0.85 + dy * dy * 1.15);
          if (d < d1) { d2 = d1; d1 = d; s1 = s; }
          else if (d < d2) d2 = d;
        }
        const edge = d2 - d1, n = pnoise2(x / 2, y / 2, 32, 32, 51) - 0.5;
        let m, h, r, g, b;
        if (edge < 1.15) {
          m = 0.36 + n * 0.1; h = 0.04;
          r = m * 1.04; g = m; b = m * 0.95;
        } else {
          const dome = smooth(1.15, 4.2, edge);
          m = 0.7 + 0.42 * s1[2] + n * 0.16 + dome * 0.1;
          h = 0.25 + 0.7 * dome + n * 0.1;
          const warm = (s1[3] - 0.5) * 0.12;
          r = m * (1 + warm); g = m; b = m * (1 - warm);
          if (s1[2] > 0.9) { r *= 0.8; g *= 0.8; b *= 0.82; h *= 0.7; }
        }
        put(L_COBBLE, x, y, r, g, b, h);
      }
      // 5: L_METAL — 拉絲金屬、局部鏽斑、凹痕與鉚釘
      {
        const st = pnoise2(x / 3, y * 1.5, 21, 96, 61) - 0.5;
        const rust = pfbm(x / 16, y / 16, 4, 63, 3);
        const pit = h2(x, y, 65);
        let m = 0.92 + st * 0.22, r = m, g = m, b = m * 1.03, h = 0.5 + st * 0.12;
        if (rust > 0.58) {
          const k = smooth(0.58, 0.72, rust);
          r = lerp(r, m * 1.05, k);
          g = lerp(g, m * 0.74, k);
          b = lerp(b, m * 0.55, k);
          h -= 0.08 * k;
        }
        if (pit < 0.03) { r *= 0.7; g *= 0.7; b *= 0.7; h -= 0.2; }
        if ((x % 16 === 2 || x % 16 === 13) && (y % 16 === 2 || y % 16 === 13)) {
          r *= 1.25; g *= 1.25; b *= 1.25; h = 1;
        }
        put(L_METAL, x, y, r, g, b, h);
      }
      // 6: L_SLATE — 疊瓦石板屋頂
      {
        const row = Math.floor(y / 8), ox = (row & 1) ? 4 : 0;
        const bx = Math.floor((x + ox) / 8), lx = (x + ox) % 8, ly = y % 8;
        const id = h2(bx % 8, row, 71), n = pnoise2(x / 2, y / 2, 32, 32, 73) - 0.5;
        let m = 0.78 + 0.34 * id + n * 0.14, h = 0.3 + 0.55 * (ly / 7);
        if (ly === 7) m += 0.1;
        if (ly === 0) { m -= 0.3; h = 0.1; }
        if (lx === 0) { m -= 0.2; h -= 0.2; }
        put(L_SLATE, x, y, m * 0.98, m, m * 1.05, h);
      }
      // 7: L_CLOTH — 經緯織布、褶皺與布紋陰影
      {
        const w = ((x + y) & 1) ? 1.05 : 0.95;
        const n = pfbm(x / 16, y / 16, 4, 81, 3);
        const st = pfbm(x / 8 + 3, y / 8, 8, 83, 2);
        let m = w * (0.84 + 0.3 * n);
        if (st > 0.66) m *= 0.78;
        put(L_CLOTH, x, y, m, m, m, 0.5 + (w - 1) * 0.8);
      }
      // 8: L_PLAIN — 灰泥白牆、雪面、水晶與素面微粒
      {
        const n = pnoise2(x / 2, y / 2, 32, 32, 91) - 0.5;
        put(L_PLAIN, x, y, 1 + n * 0.07, 1 + n * 0.07, 1 + n * 0.07, 0.5 + n * 0.1);
      }
      // 9: L_BONE — 骨角縱向紋理與微孔
      {
        const st = pnoise2(x / 2, y / 6, 32, 11, 95) - 0.5, pit = h2(x, y, 97);
        let m = 0.96 + st * 0.2;
        if (pit < 0.04) m -= 0.22;
        put(L_BONE, x, y, m * 1.02, m, m * 0.94, 0.5 + st * 0.25);
      }
      // 10: L_THATCH — 成束茅草屋頂與層疊草簾
      {
        const st = pnoise2(x * 1.6, y / 5, 103, 13, 101), row = y % 16;
        let m = 0.76 + 0.42 * st;
        if (row === 0) m -= 0.3;
        if (row === 1) m += 0.08;
        put(L_THATCH, x, y, m * 1.04, m, m * 0.88, 0.3 + st * 0.5 + (row / 16) * 0.2);
      }
    }
  }

  cachedDetail = { width: N, height: N, layers: CW_TEX_LAYERS, data };
  return cachedDetail;
}

// ── 依建築／物件類型、部件位元組與顏色推導 Cinderwatch 表面材質參數 ──
const TREE_KINDS = new Set(['oak', 'autumnOak', 'birch', 'pine', 'snowpine']);
const ROCK_KINDS = new Set(['boulders', 'outcrop', 'mossRock', 'cliffLedge', 'cave']);
const WOOD_PROP_KINDS = new Set(['stump', 'fallenLog', 'fenceRail', 'crates']);

function isNeutralStone(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return (mx - mn) < 28 && r < 195;
}
function isSnowCol(r, g, b) {
  return r > 196 && g > 205 && b > 210;
}
function isGreenish(r, g, b) {
  return g > r * 1.06 && g > b * 1.12;
}
function isWoodBrown(r, g, b) {
  return r > g && g > b && r >= 55 && r <= 185 && b <= 115 && (r - b) >= 24;
}
function isGoldMetal(r, g, b) {
  return r > 205 && g > 165 && b < 115 && (r - b) > 95;
}
function isIronMetal(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return (mx - mn) < 30 && b >= r - 2 && r >= 50 && r <= 188;
}

// 回傳 { layer: 0..10, rough: 0..1, sway: 0..1, emis: 0..1, uvs: number }
export function classifySurface(kind, partByte, r, g, b, nx, ny, nz, ly = 0, maxY = 4) {
  const part = partByte & 31;
  const mat = (partByte >> 5) & 3;

  // 自發光（窗戶、爐火、燈籠、火把、蠟燭）：HDR 輝光主力
  if (mat === 1) {
    const isFire = r > 235 && g < 185;
    const isLamp = part === 10 || part === 15;
    const emis = isFire ? 0.72 : isLamp ? 0.56 : 0.36;
    return { layer: L_PLAIN, rough: 0.28, sway: 0, emis, uvs: 0.45 };
  }
  // 水晶與冰岩：低粗糙度鏡面＋聖所水晶微自發光
  if (mat === 2) {
    const emis = kind === 'sanctuary' ? 0.34 : 0.08;
    return { layer: L_PLAIN, rough: 0.14, sway: 0, emis, uvs: 0.5 };
  }
  // 不受光暗洞
  if (mat === 3) {
    return { layer: L_PLAIN, rough: 1.0, sway: 0, emis: 0, uvs: 0.4 };
  }

  // ── 地圖物件（樹木、岩石、遺跡、柵欄等）──
  if (TREE_KINDS.has(kind)) {
    if (part === 1) return { layer: L_WOOD, rough: 0.90, sway: 0, emis: 0, uvs: 0.58 };
    // 橡樹主枝條（棕色）保留木紋、不動
    if ((kind === 'oak' || kind === 'autumnOak') && isWoodBrown(r, g, b) && r < 145) {
      return { layer: L_WOOD, rough: 0.90, sway: 0, emis: 0, uvs: 0.58 };
    }
    const hFrac = clamp((ly - 0.9) / Math.max(1.2, maxY - 0.8), 0, 1);
    if (kind === 'snowpine' && isSnowCol(r, g, b)) {
      return { layer: L_PLAIN, rough: 0.74, sway: hFrac * 0.52, emis: 0, uvs: 0.48 };
    }
    return { layer: L_DIRT, rough: 0.90, sway: hFrac * 0.78, emis: 0, uvs: 0.52 };
  }
  if (kind === 'cactus') {
    const hFrac = clamp((ly - 0.4) / Math.max(1.2, maxY), 0, 1);
    return { layer: L_DIRT, rough: 0.84, sway: hFrac * 0.16, emis: 0, uvs: 0.65 };
  }
  if (kind === 'mushroom') {
    const stem = r > 210 && g > 195 && b > 165;
    return { layer: stem ? L_BONE : L_PLAIN, rough: stem ? 0.82 : 0.68, sway: 0.08, emis: 0, uvs: 0.65 };
  }
  if (ROCK_KINDS.has(kind)) {
    if (isGreenish(r, g, b)) return { layer: L_DIRT, rough: 0.94, sway: 0, emis: 0, uvs: 0.55 };
    if (isSnowCol(r, g, b)) return { layer: L_PLAIN, rough: 0.72, sway: 0, emis: 0, uvs: 0.45 };
    if (kind === 'cave' && part === 4) return { layer: L_DIRT, rough: 0.95, sway: 0, emis: 0, uvs: 0.5 };
    return { layer: L_ROCK, rough: 0.90, sway: 0, emis: 0, uvs: 0.48 };
  }
  if (kind === 'snowDrift') {
    return { layer: L_PLAIN, rough: 0.70, sway: 0, emis: 0, uvs: 0.42 };
  }
  if (kind === 'iceRocks') {
    return { layer: L_PLAIN, rough: 0.65, sway: 0, emis: 0, uvs: 0.48 };
  }
  if (kind === 'ruins') {
    if (part === 2 || isGreenish(r, g, b)) return { layer: L_DIRT, rough: 0.94, sway: 0, emis: 0, uvs: 0.55 };
    return { layer: L_MASON, rough: 0.88, sway: 0, emis: 0, uvs: 0.45 };
  }
  if (WOOD_PROP_KINDS.has(kind)) {
    if (isGreenish(r, g, b)) return { layer: L_DIRT, rough: 0.94, sway: 0, emis: 0, uvs: 0.55 };
    return { layer: L_WOOD, rough: 0.88, sway: 0, emis: 0, uvs: 0.56 };
  }
  if (kind === 'barrels' || kind === 'barrel') {
    if (isIronMetal(r, g, b) && r < 115) return { layer: L_METAL, rough: 0.36, sway: 0, emis: 0, uvs: 0.65 };
    return { layer: L_WOOD, rough: 0.86, sway: 0, emis: 0, uvs: 0.65 };
  }
  if (kind === 'well') {
    if (part === 1 && ly < 1.2) return { layer: L_MASON, rough: 0.88, sway: 0, emis: 0, uvs: 0.52 };
    if (part === 2) return { layer: L_WOOD, rough: 0.86, sway: 0, emis: 0, uvs: 0.58 };
    return { layer: L_THATCH, rough: 0.94, sway: 0, emis: 0, uvs: 0.52 };
  }
  if (kind === 'lantern') {
    if (part === 9) return { layer: L_METAL, rough: 0.36, sway: 0, emis: 0, uvs: 0.7 };
    return { layer: L_WOOD, rough: 0.88, sway: 0, emis: 0, uvs: 0.65 };
  }
  if (kind === 'monument') {
    if (part === 1 || part === 17 || part === 18) return { layer: L_THATCH, rough: 0.94, sway: 0, emis: 0, uvs: 0.48 };
    if (part === 3) return { layer: L_MASON, rough: 0.86, sway: 0, emis: 0, uvs: 0.48 };
    if (part === 8) return { layer: L_CLOTH, rough: 0.90, sway: 0.36, emis: 0, uvs: 0.6 };
    if (part === 12) return { layer: L_METAL, rough: 0.30, sway: 0, emis: 0, uvs: 0.58 };
    if (part === 6) return { layer: L_DIRT, rough: 0.88, sway: 0.14, emis: 0, uvs: 0.65 };
    return { layer: L_WOOD, rough: 0.88, sway: 0, emis: 0, uvs: 0.55 };
  }

  // ── 村莊建築（15 棟 + plot 空地）──
  // 屋頂茅草與草帶
  if (part === 1 || part === 17 || part === 18) {
    if (b > r + 8 && r < 120) return { layer: L_SLATE, rough: 0.72, sway: 0, emis: 0, uvs: 0.45 };
    return { layer: L_THATCH, rough: 0.95, sway: 0, emis: 0, uvs: 0.44 };
  }
  // 塔頂尖屋頂
  if (part === 14) {
    if (isGoldMetal(r, g, b)) return { layer: L_METAL, rough: 0.26, sway: 0, emis: 0, uvs: 0.6 };
    if (kind === 'academy' || (b > r + 6 && r < 120)) return { layer: L_SLATE, rough: 0.70, sway: 0, emis: 0, uvs: 0.48 };
    if (isWoodBrown(r, g, b) && r < 115) return { layer: L_WOOD, rough: 0.86, sway: 0, emis: 0, uvs: 0.5 };
    return { layer: L_THATCH, rough: 0.94, sway: 0, emis: 0, uvs: 0.48 };
  }
  // 基座／岩丘／空地泥土
  if (part === 3) {
    if (kind === 'plot') {
      return isWoodBrown(r, g, b) && r < 130
        ? { layer: L_WOOD, rough: 0.88, sway: 0, emis: 0, uvs: 0.55 }
        : { layer: L_DIRT, rough: 0.95, sway: 0, emis: 0, uvs: 0.45 };
    }
    if (kind === 'dungeon') return { layer: L_ROCK, rough: 0.92, sway: 0, emis: 0, uvs: 0.45 };
    return { layer: L_MASON, rough: 0.88, sway: 0, emis: 0, uvs: 0.44 };
  }
  // 煙囪與高塔石造結構
  if (part === 7 || part === 12) {
    if (isNeutralStone(r, g, b)) return { layer: L_MASON, rough: 0.88, sway: 0, emis: 0, uvs: 0.46 };
    if (isWoodBrown(r, g, b) && r < 155) return { layer: L_WOOD, rough: 0.86, sway: 0, emis: 0, uvs: 0.52 };
    return { layer: L_PLAIN, rough: 0.84, sway: 0, emis: 0, uvs: 0.42 };
  }
  // 旗幟與垂幅（隨風擺動！）
  if (part === 8) {
    if (isGoldMetal(r, g, b)) return { layer: L_METAL, rough: 0.28, sway: 0.12, emis: 0, uvs: 0.6 };
    if (isWoodBrown(r, g, b) && r < 110) return { layer: L_WOOD, rough: 0.88, sway: 0, emis: 0, uvs: 0.58 };
    return { layer: L_CLOTH, rough: 0.90, sway: 0.46, emis: 0, uvs: 0.58 };
  }
  // 燈籠／火把鐵架
  if (part === 9) {
    if (isWoodBrown(r, g, b)) return { layer: L_WOOD, rough: 0.86, sway: 0, emis: 0, uvs: 0.6 };
    return { layer: L_METAL, rough: 0.36, sway: 0, emis: 0, uvs: 0.65 };
  }
  // 鐘面
  if (part === 13) {
    if (r > 210 && g > 205 && b > 195) return { layer: L_PLAIN, rough: 0.68, sway: 0, emis: 0, uvs: 0.5 };
    return { layer: L_METAL, rough: 0.34, sway: 0, emis: 0, uvs: 0.6 };
  }
  // 門框、窗框、門板
  if (part === 4 || part === 5) {
    if (isNeutralStone(r, g, b)) return { layer: L_MASON, rough: 0.86, sway: 0, emis: 0, uvs: 0.48 };
    return { layer: L_WOOD, rough: 0.84, sway: 0, emis: 0, uvs: 0.55 };
  }
  // 吊牌、台階、花箱、布告紙、鹿角
  if (part === 6) {
    if (kind === 'house' && r > 215 && g > 205 && b > 175) return { layer: L_BONE, rough: 0.78, sway: 0, emis: 0, uvs: 0.6 };
    if (isGoldMetal(r, g, b) || (isIronMetal(r, g, b) && r < 110)) return { layer: L_METAL, rough: 0.34, sway: 0, emis: 0, uvs: 0.6 };
    if (isNeutralStone(r, g, b)) return { layer: L_MASON, rough: 0.86, sway: 0, emis: 0, uvs: 0.48 };
    if (isGreenish(r, g, b)) return { layer: L_DIRT, rough: 0.88, sway: 0.15, emis: 0, uvs: 0.6 };
    if (r > 215 && g > 195 && b > 150) return { layer: L_CLOTH, rough: 0.88, sway: 0, emis: 0, uvs: 0.55 };
    return { layer: L_WOOD, rough: 0.86, sway: 0, emis: 0, uvs: 0.56 };
  }
  // 建築周邊道具（鐵砧、武器架、酒桶、木箱、麻袋、稻草人、磨刀輪、花盆）
  if (part === 11) {
    if (kind === 'training' && r > 175 && g > 135 && b < 115) return { layer: L_THATCH, rough: 0.94, sway: 0, emis: 0, uvs: 0.55 };
    if (isIronMetal(r, g, b) || (b > r + 25 && r < 110)) return { layer: L_METAL, rough: 0.34, sway: 0, emis: 0, uvs: 0.6 };
    if (isGreenish(r, g, b)) return { layer: L_DIRT, rough: 0.90, sway: 0.14, emis: 0, uvs: 0.6 };
    if (r > 170 && g > 145 && b > 105 && r < 225) return { layer: L_CLOTH, rough: 0.92, sway: 0, emis: 0, uvs: 0.55 };
    return { layer: L_WOOD, rough: 0.86, sway: 0, emis: 0, uvs: 0.58 };
  }
  // 主牆面（part === 2 及其他）：區分木構架、石牆、石板裙腳、灰泥粉牆
  if (b > r + 6 && r < 115) return { layer: L_SLATE, rough: 0.74, sway: 0, emis: 0, uvs: 0.45 };
  if (isNeutralStone(r, g, b)) return { layer: L_MASON, rough: 0.88, sway: 0, emis: 0, uvs: 0.44 };
  if (isWoodBrown(r, g, b) && r < 168) return { layer: L_WOOD, rough: 0.86, sway: 0, emis: 0, uvs: 0.52 };
  return { layer: L_PLAIN, rough: 0.84, sway: 0, emis: 0, uvs: 0.42 };
}

// ── 依三角形主軸法向量計算三平面（Triplanar）UV（回傳 Int16 編碼 ×512，保證不溢位）──
export function computeTriangleTriplanarUV(ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, uvs = 0.45) {
  const anx = Math.abs(nx), any = Math.abs(ny), anz = Math.abs(nz);
  const mode = (any >= anx && any >= anz) ? 0 : (anx >= anz ? 1 : 2);
  let u0, v0, u1, v1, u2, v2;
  if (mode === 0) {
    u0 = ax * uvs; v0 = az * uvs;
    u1 = bx * uvs; v1 = bz * uvs;
    u2 = cx * uvs; v2 = cz * uvs;
  } else if (mode === 1) {
    u0 = az * uvs; v0 = ay * uvs;
    u1 = bz * uvs; v1 = by * uvs;
    u2 = cz * uvs; v2 = cy * uvs;
  } else {
    u0 = ax * uvs; v0 = ay * uvs;
    u1 = bx * uvs; v1 = by * uvs;
    u2 = cx * uvs; v2 = cy * uvs;
  }
  // 每個三角形平移整數倍週期 16，保留三角形內部連續性同時確保 Int16（×512）永不溢位
  const su = Math.floor(u0 / 16) * 16;
  const sv = Math.floor(v0 / 16) * 16;
  const q = x => clamp(Math.round(x * 512), -32767, 32767);
  return [q(u0 - su), q(v0 - sv), q(u1 - su), q(v1 - sv), q(u2 - su), q(v2 - sv)];
}

// ── 依生態區與降雨狀態產生 GPU 3D 天氣參數（對齊 Cinderwatch 41-weather.js）──
export function cwWeatherPreset(biome, rainOn) {
  if (rainOn) {
    return {
      n: [0.38, 0.08],
      velA: [1.8, -14.0, 0.9], swayA: [0.04, 1.4], sizeA: [0.016, 0.026],
      colA: [0.84, 0.92, 1.05, 0.85], alA: [0.52, 0.0, 1.15], yA: [-1.0, 18.0],
      velB: [0.55, -2.4, 0.35], swayB: [0.35, 0.9], sizeB: [0.036, 0.062],
      colB: [0.76, 0.84, 0.96, 1.0], alB: [0.24, 0.0, 0.14], yB: [-0.5, 11.0],
      amb: [0.34, 0.40, 0.56],
    };
  }
  switch (biome) {
    case 'snow':
      return {
        n: [0.52, 0.15],
        velA: [0.65, -1.55, 0.35], swayA: [0.32, 1.1], sizeA: [0.06, 0.11],
        colA: [1.0, 1.05, 1.15, 0.95], alA: [0.85, 0.0, 0.12], yA: [-1.0, 16.0],
        velB: [2.5, -1.0, 1.2], swayB: [0.45, 1.5], sizeB: [0.04, 0.068],
        colB: [0.95, 1.0, 1.12, 1.0], alB: [0.52, 0.0, 0.42], yB: [-0.5, 10.0],
        amb: [0.45, 0.54, 0.72],
      };
    case 'desert':
      return {
        n: [0.12, 0.22],
        velA: [0.65, -0.08, 0.35], swayA: [0.55, 0.5], sizeA: [0.04, 0.07],
        colA: [1.05, 0.86, 0.62, 0.9], alA: [0.48, 0.0, 0.0], yA: [0.0, 9.0],
        velB: [4.0, -0.14, 1.85], swayB: [0.25, 1.1], sizeB: [0.032, 0.055],
        colB: [0.98, 0.78, 0.56, 1.0], alB: [0.40, 0.0, 0.78], yB: [0.0, 5.0],
        amb: [0.46, 0.36, 0.30],
      };
    case 'forest':
    case 'birch':
    case 'taiga':
      return {
        n: [0.06, 0.10],
        velA: [0.16, 0.06, 0.10], swayA: [1.15, 0.55], sizeA: [0.065, 0.105],
        colA: [1.7, 2.2, 0.55, 0.0], alA: [0.92, 1.5, 0.0], yA: [0.4, 5.2],
        velB: [0.35, -0.18, 0.20], swayB: [0.65, 0.48], sizeB: [0.042, 0.072],
        colB: [0.96, 0.94, 0.70, 0.92], alB: [0.52, 0.0, 0.0], yB: [0.0, 9.5],
        amb: [0.32, 0.44, 0.36],
      };
    case 'mountain':
      return {
        n: [0.14, 0.07],
        velA: [2.1, -0.45, 1.05], swayA: [0.42, 0.85], sizeA: [0.04, 0.075],
        colA: [0.85, 0.86, 0.98, 1.0], alA: [0.50, 0.0, 0.22], yA: [0.0, 14.0],
        velB: [0.22, 0.75, 0.12], swayB: [0.68, 0.85], sizeB: [0.045, 0.075],
        colB: [2.4, 1.05, 0.28, 0.0], alB: [0.90, 2.1, 0.18], yB: [0.2, 9.5],
        amb: [0.44, 0.38, 0.50],
      };
    default: // village, meadow
      return {
        n: [0.055, 0.09],
        velA: [0.14, 0.08, 0.10], swayA: [1.05, 0.52], sizeA: [0.062, 0.10],
        colA: [2.2, 1.55, 0.48, 0.0], alA: [0.88, 1.4, 0.0], yA: [0.3, 5.0],
        velB: [0.32, -0.10, 0.18], swayB: [0.58, 0.45], sizeB: [0.04, 0.068],
        colB: [1.0, 0.93, 0.76, 0.90], alB: [0.52, 0.0, 0.0], yB: [0.2, 9.0],
        amb: [0.45, 0.42, 0.50],
      };
  }
}

// ── 世界空間生態區覆蓋層設定（對齊 Cinderwatch 29-biome.js uCover）──
// 回傳 { cover: [strength, minNy, noiseSpan, cobbleMul], col: [r, g, b] linear, p: [rough, flatNorm, bumpH, ripple] }
export function cwBiomeCover(biome) {
  switch (biome) {
    case 'snow':
      return { cover: [0.82, 0.52, 0.34, 0.75], col: [0.66, 0.74, 0.88], p: [0.72, 0.78, 0.26, 0.0] };
    case 'forest':
    case 'taiga':
      return { cover: [0.52, 0.72, 0.85, 0.55], col: [0.10, 0.18, 0.07], p: [0.92, 0.30, 0.32, 0.0] };
    case 'desert':
      return { cover: [0.58, 0.70, 0.80, 0.55], col: [0.52, 0.39, 0.22], p: [0.94, 0.48, 0.22, 0.04] };
    default:
      return { cover: [0.0, 0.55, 0.30, 0.50], col: [0.75, 0.78, 0.85], p: [0.72, 0.60, 0.0, 0.0] };
  }
}
