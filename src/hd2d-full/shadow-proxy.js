// shadow-proxy.js — 陰影代理低模（T06 / T07）。只進陰影圖，不進畫面。純 JS，不碰 GL。
//
// unitProxy(kind) / propProxy(type, size?) → { pos: Float32Array(xyz), idx: Uint16Array, sway: Float32Array(每頂點 0..1),
//                                             tris, min:[x,y,z], max:[x,y,z], kind }
//   - 每個代理 ≤ 120 三角形；逆時針（CCW）為正面，三角形法線朝外；最低點 y = 0（貼地）。
//   - 單位代理（人形/四足/首領/漂浮/團塊）高度正規化為 1，腳在 y=0、原點在腳底中心；用 PROXY_FOR(kind, heightWorld) 取縮放。
//     漂浮類 y=0 是「機身最低點」，實際離地高度由 renderer 的 hover 位移決定。
//   - 道具代理用 hd2d-meshes 的本地座標尺寸（樹高 ~4.3、仙人掌 ~2.5…），原點在地面中心。
//   - sway：搖擺權重。樹冠/灌木/招牌隨風，幹與底部為 0。renderer 在陰影 pass 對這些頂點呼叫與畫面本體「同一個」
//     windOffset(pos, weight, time, wind)（glsl-library.js T33），陰影才會跟樹冠同相。角色代理不搖（sway = 0）。
//
// 常用：
//   const p = propProxy('oak');   // 道具
//   const k = unitKindFor('boar'); const u = unitProxy(k); const s = PROXY_FOR(k, 1.1); // → {sx,sy,sz}
//   世界頂點 = (u.pos * [sx,sy,sz]) 旋轉 yaw 後加位置。

const TAU = Math.PI * 2;

class Soup {
  constructor() { this.P = []; this.S = []; this.I = []; this.sw = () => 0; }
  vert(x, y, z) { this.P.push(x, y, z); this.S.push(this.sw(y)); return this.P.length / 3 - 1; }
  // 三角形（給凸體：以 c 為內部點自動翻成朝外）
  tri(a, b, c, inside) {
    const P = this.P;
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az;
    const vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const cx = (ax + P[b * 3] + P[c * 3]) / 3 - inside[0], cy = (ay + P[b * 3 + 1] + P[c * 3 + 1]) / 3 - inside[1], cz = (az + P[b * 3 + 2] + P[c * 3 + 2]) / 3 - inside[2];
    if (nx * nx + ny * ny + nz * nz < 1e-14) return;   // 退化（錐頂）
    if (nx * cx + ny * cy + nz * cz < 0) this.I.push(a, c, b); else this.I.push(a, b, c);
  }
  box(x0, y0, z0, x1, y1, z1, sw) {
    if (sw) this.sw = sw;
    const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].map(p => this.vert(...p));
    for (const q of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 2, 6, 5]]) { this.tri(v[q[0]], v[q[1]], v[q[2]], c); this.tri(v[q[0]], v[q[2]], v[q[3]], c); }
    this.sw = () => 0;
  }
  // n 角錐台，底 r0（y0）頂 r1（y0+h），r1=0 為錐。可 rx/rz 不等比。
  frustum(cx, y0, cz, r0, r1, h, n, sw, rzK = 1) {
    if (sw) this.sw = sw;
    const c = [cx, y0 + h / 2, cz];
    const A = [], B = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + 0.31;
      A.push(this.vert(cx + Math.cos(a) * r0, y0, cz + Math.sin(a) * r0 * rzK));
      if (r1 > 1e-4) B.push(this.vert(cx + Math.cos(a) * r1, y0 + h, cz + Math.sin(a) * r1 * rzK));
    }
    const apex = r1 > 1e-4 ? -1 : this.vert(cx, y0 + h, cz);
    const ctr0 = this.vert(cx, y0, cz), ctr1 = r1 > 1e-4 ? this.vert(cx, y0 + h, cz) : -1;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.tri(A[i], A[j], ctr0, c);
      if (r1 > 1e-4) { this.tri(A[i], A[j], B[j], c); this.tri(A[i], B[j], B[i], c); this.tri(B[i], B[j], ctr1, c); }
      else this.tri(A[i], A[j], apex, c);
    }
    this.sw = () => 0;
  }
  // 低多邊形橢球：n 經線、m 緯帶（m≥2）。底點在 cy − ry
  ellipsoid(cx, cy, cz, rx, ry, rz, n, m, sw) {
    if (sw) this.sw = sw;
    const c = [cx, cy, cz];
    const top = this.vert(cx, cy + ry, cz), bot = this.vert(cx, cy - ry, cz);
    const rings = [];
    for (let k = 1; k < m; k++) {
      const t = (k / m) * Math.PI, y = Math.cos(t) * ry, rr = Math.sin(t);
      const ring = [];
      for (let i = 0; i < n; i++) { const a = (i / n) * TAU + 0.2 + k * 0.1; ring.push(this.vert(cx + Math.cos(a) * rx * rr, cy + y, cz + Math.sin(a) * rz * rr)); }
      rings.push(ring);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.tri(top, rings[0][i], rings[0][j], c);
      for (let k = 0; k < rings.length - 1; k++) { this.tri(rings[k][i], rings[k + 1][i], rings[k + 1][j], c); this.tri(rings[k][i], rings[k + 1][j], rings[k][j], c); }
      this.tri(bot, rings[rings.length - 1][j], rings[rings.length - 1][i], c);
    }
    this.sw = () => 0;
  }
  finish(kind) {
    const pos = new Float32Array(this.P), idx = new Uint16Array(this.I), sway = new Float32Array(this.S);
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { if (pos[i + k] < mn[k]) mn[k] = pos[i + k]; if (pos[i + k] > mx[k]) mx[k] = pos[i + k]; }
    // 全體平移讓最低點貼 y = 0
    const dy = -mn[1];
    if (Math.abs(dy) > 1e-6) { for (let i = 1; i < pos.length; i += 3) pos[i] += dy; mn[1] = 0; mx[1] += dy; }
    return { pos, idx, sway, tris: idx.length / 3, min: mn, max: mx, kind };
  }
}
const ramp = (y0, y1, k = 1) => y => { const t = Math.max(0, Math.min(1, (y - y0) / (y1 - y0))); return t * t * (3 - 2 * t) * k; };

// ── 單位代理（高度 1）──────────────────────────────────────────────────────
export const UNIT_KINDS = ['humanoid', 'quadruped', 'boss', 'floater', 'blob'];
const UNIT_BUILD = {
  humanoid(s) {   // 腿+軀幹八角柱、頭一個方塊、兩條手臂窄柱
    s.frustum(0, 0, 0, 0.17, 0.15, 0.7, 8);
    s.box(-0.14, 0.68, -0.12, 0.14, 1.0, 0.12);
    s.box(-0.27, 0.34, -0.06, -0.19, 0.7, 0.06); s.box(0.19, 0.34, -0.06, 0.27, 0.7, 0.06);
  },
  quadruped(s) {  // 身體橢球（沿 z）、頭、四條腿
    s.ellipsoid(0, 0.55, 0, 0.26, 0.24, 0.52, 8, 4);
    s.box(-0.1, 0.58, 0.46, 0.1, 0.86, 0.78);
    for (const [x, z] of [[-0.16, 0.3], [0.16, 0.3], [-0.16, -0.3], [0.16, -0.3]]) s.box(x - 0.05, 0.0, z - 0.05, x + 0.05, 0.45, z + 0.05);
  },
  boss(s) {       // 寬肩大軀幹 + 頭 + 雙臂
    s.frustum(0, 0, 0, 0.28, 0.34, 0.62, 10);
    s.box(-0.36, 0.55, -0.2, 0.36, 0.86, 0.2);
    s.box(-0.16, 0.84, -0.14, 0.16, 1.0, 0.14);
    s.box(-0.5, 0.2, -0.1, -0.36, 0.78, 0.1); s.box(0.36, 0.2, -0.1, 0.5, 0.78, 0.1);
  },
  floater(s) {    // 漂浮：橢球本體 + 下垂尾錐
    s.ellipsoid(0, 0.55, 0, 0.3, 0.3, 0.3, 8, 4);
    s.frustum(0, 0.0, 0, 0.08, 0.0, 0.32, 6);
    // 尾錐頂在 0.32、本體底在 0.25：相交處對陰影無影響
  },
  blob(s) {       // 團塊（史萊姆、岩怪）：扁橢球
    s.ellipsoid(0, 0.4, 0, 0.42, 0.4, 0.42, 8, 4);
  },
};
const UNIT_WIDTH = { humanoid: 1, quadruped: 1, boss: 1.25, floater: 1, blob: 1 };
const unitCache = new Map();
export function unitProxy(kind) {
  const k = UNIT_BUILD[kind] ? kind : 'humanoid';
  let p = unitCache.get(k);
  if (!p) {
    const s = new Soup(); UNIT_BUILD[k](s); p = s.finish(k);
    const inv = 1 / p.max[1];   // 高度正規化為 1
    for (let i = 0; i < p.pos.length; i++) p.pos[i] *= inv;
    p.min = p.min.map(v => v * inv); p.max = p.max.map(v => v * inv);
    unitCache.set(k, p);
  }
  return p;
}
// 縮放：size = 該單位在世界裡的高度。回 {sx,sy,sz}
export function PROXY_FOR(kind, size = 1) {
  const w = UNIT_WIDTH[kind] || 1;
  return { sx: size * w, sy: size, sz: size * w };
}
// 魔物／角色 id → 代理種類（assets/heroloom-monsters3 的全部名稱）
const UNIT_ALIAS = {
  hero: 'humanoid', human: 'humanoid', kobold: 'humanoid', mummy: 'humanoid', wolfman: 'humanoid', cactus: 'humanoid', shroom: 'humanoid', sprout: 'humanoid', birchling: 'humanoid', snowman: 'humanoid', vine: 'humanoid',
  boar: 'quadruped', goat: 'quadruped', ram: 'quadruped', stag: 'quadruped', mole: 'quadruped', snowhare: 'quadruped', scorpion: 'quadruped', icebeetle: 'quadruped', wolf: 'quadruped',
  treant: 'boss', yeti: 'boss', boss: 'boss',
  floraspirit: 'floater', ghost: 'floater', wisp: 'floater', bat: 'floater',
  moss: 'blob', boulder: 'blob', slime: 'blob',
};
export const unitKindFor = id => UNIT_ALIAS[id] || 'humanoid';

// ── 道具代理 ───────────────────────────────────────────────────────────────
const treeSway = (yTrunk, yTop) => ramp(yTrunk, yTop);
const PROP_BUILD = {
  oak(s) { s.frustum(0, 0, 0, 0.3, 0.22, 1.7, 6); s.ellipsoid(0, 2.85, 0, 1.45, 1.1, 1.4, 8, 4, treeSway(1.7, 4.0)); },
  birch(s) { s.frustum(0, 0, 0, 0.2, 0.14, 3.0, 6); s.ellipsoid(0, 3.5, 0, 0.95, 1.1, 0.95, 8, 4, treeSway(2.2, 4.8)); },
  pine(s) { s.frustum(0, 0, 0, 0.22, 0.16, 1.1, 5); s.frustum(0, 0.75, 0, 1.3, 0.0, 1.6, 8, treeSway(0.9, 4.3)); s.frustum(0, 1.9, 0, 0.9, 0.0, 1.5, 8, treeSway(0.9, 4.3)); s.frustum(0, 2.9, 0, 0.6, 0.0, 1.4, 8, treeSway(0.9, 4.3)); },
  bush(s) { s.ellipsoid(0, 0.4, 0, 0.7, 0.4, 0.62, 7, 3, ramp(0.1, 0.8, 0.8)); s.ellipsoid(0.45, 0.28, 0.2, 0.4, 0.28, 0.36, 6, 3, ramp(0.1, 0.55, 0.8)); },
  rock(s) { s.ellipsoid(0, 0.45, 0, 0.8, 0.5, 0.7, 7, 3); s.ellipsoid(0.55, 0.24, 0.35, 0.4, 0.26, 0.36, 6, 3); },
  bigrock(s) { s.frustum(0, 0, 0, 1.5, 0.9, 1.6, 7, null, 0.8); s.ellipsoid(-0.2, 1.5, -0.1, 1.0, 0.7, 0.8, 7, 3); },
  fence(s, size) { const L = Math.max(0.6, 2 * size); s.box(-L / 2, 0, -0.13, -L / 2 + 0.26, 1.35, 0.13); s.box(L / 2 - 0.26, 0, -0.13, L / 2, 1.35, 0.13); s.box(-L / 2, 0.45, -0.07, L / 2, 0.68, 0.07); s.box(-L / 2, 0.95, -0.07, L / 2, 1.18, 0.07); },
  sign(s) { s.box(-0.09, 0, -0.09, 0.09, 1.9, 0.09); s.box(-0.62, 1.15, -0.05, 0.62, 1.8, 0.05, ramp(1.1, 1.8, 0.35)); },
  cactus(s) { s.frustum(0, 0, 0, 0.32, 0.3, 2.4, 8); s.box(0.2, 0.85, -0.14, 0.72, 1.12, 0.14); s.box(0.55, 0.85, -0.14, 0.88, 1.8, 0.14); s.box(-0.62, 1.3, -0.12, -0.2, 1.56, 0.12); s.box(-0.8, 1.3, -0.12, -0.5, 2.0, 0.12); },
  crystal(s) { s.frustum(0, 0, 0, 0.36, 0.3, 1.4, 6); s.frustum(0, 1.4, 0, 0.3, 0.0, 0.8, 6); s.frustum(0.55, 0, 0.2, 0.22, 0.18, 0.8, 5); s.frustum(0.55, 0.8, 0.2, 0.18, 0.0, 0.45, 5); s.frustum(-0.5, 0, -0.2, 0.2, 0.16, 0.6, 5); s.frustum(-0.5, 0.6, -0.2, 0.16, 0.0, 0.4, 5); },
  barrel(s) { s.frustum(0, 0, 0, 0.3, 0.3, 0.7, 8); },
  barrels(s) { s.frustum(-0.3, 0, 0, 0.3, 0.3, 0.7, 7); s.frustum(0.35, 0, 0.15, 0.28, 0.28, 0.68, 7); },
  crates(s) { s.box(-0.31, 0, -0.31, 0.31, 0.62, 0.31); s.box(-0.25, 0.62, -0.2, 0.2, 1.1, 0.26); },
  well(s) { s.frustum(0, 0, 0, 0.92, 0.92, 0.95, 10); s.box(-0.85, 0.9, -0.08, -0.7, 2.3, 0.08); s.box(0.7, 0.9, -0.08, 0.85, 2.3, 0.08); s.box(-0.95, 2.3, -0.6, 0.95, 2.95, 0.6); },
  lantern(s) { s.box(-0.08, 0, -0.08, 0.08, 2.0, 0.08); s.box(-0.08, 1.85, -0.08, 0.55, 1.97, 0.08); s.box(0.4, 1.1, -0.1, 0.6, 1.6, 0.1, ramp(1.0, 1.6, 0.25)); },
  stump(s) { s.frustum(0, 0, 0, 0.5, 0.44, 0.85, 7); },
  log(s) { s.box(-1.2, 0, -0.38, 1.2, 0.76, 0.38); },
  mushroom(s) { s.frustum(0, 0, 0, 0.1, 0.08, 0.5, 6); s.frustum(0, 0.4, 0, 0.36, 0.0, 0.28, 7); },
  ruins(s) { s.box(-1.35, 0, -0.35, -0.75, 2.65, 0.25); s.box(-0.1, 0, -0.22, 0.25, 1.3, 0.22); s.box(1.05, 0, -0.22, 1.4, 1.1, 0.22); s.box(-0.1, 1.1, -0.22, 1.4, 1.6, 0.22); s.box(-0.35, 0, 0.55, 0.35, 0.28, 0.95); },
  monument(s) { s.box(-1.25, 0, -1.0, 1.25, 0.55, 1.0); s.box(-0.75, 0.55, -0.6, 0.75, 1.85, 0.6); s.box(-0.3, 1.85, -0.2, 0.3, 3.3, 0.2); s.box(-1.2, 3.3, -0.95, 1.2, 4.6, 0.95); },
  drift(s) { s.ellipsoid(0, 0.3, 0, 1.25, 0.32, 0.95, 8, 3); },
  ledge(s) { s.frustum(0, 0, 0, 2.2, 1.4, 1.7, 8, null, 0.6); },
  cave(s) { s.ellipsoid(0, 0.9, -0.2, 1.8, 1.4, 1.4, 8, 4); },
};
const PROP_ALIAS = {
  oak: 'oak', autumnOak: 'oak', tree: 'oak', birch: 'birch', pine: 'pine', snowpine: 'pine', fir: 'pine',
  bush: 'bush', shrub: 'bush', flower: 'bush', fern: 'bush', grass: 'bush',
  boulders: 'rock', boulder: 'rock', mossRock: 'rock', rock: 'rock', iceRocks: 'rock', outcrop: 'bigrock', bigrock: 'bigrock',
  fenceRail: 'fence', fence: 'fence', signpost: 'sign', sign: 'sign', regionSign: 'sign',
  cactus: 'cactus', crystal: 'crystal', barrel: 'barrel', barrels: 'barrels', crates: 'crates', crate: 'crates', well: 'well', lantern: 'lantern',
  stump: 'stump', fallenLog: 'log', log: 'log', mushroom: 'mushroom', ruins: 'ruins', monument: 'monument',
  snowDrift: 'drift', cliffLedge: 'ledge', cave: 'cave',
};
export const PROP_TYPES = Object.keys(PROP_ALIAS);
const propCache = new Map();
export function propProxy(type, size = 1) {
  const key = PROP_ALIAS[type] || 'rock';
  const ck = key === 'fence' ? `fence|${size.toFixed(2)}` : key;
  let p = propCache.get(ck);
  if (!p) { const s = new Soup(); PROP_BUILD[key](s, size); p = s.finish(key); propCache.set(ck, p); }
  return p;
}
