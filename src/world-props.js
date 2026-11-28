// world-props.js — 地圖物件(樹、岩石、遺跡、雪堆、山崖、洞穴、村裡的井/木桶/木箱/路燈、地區立牌)的**單一來源**。
// 2026-11-28 使用者:「地圖物件都要有hitbox，大小你自己調整到正常合理範圍能夠讓怪物腳色正常走動」
//   以前野外物件只在畫面(pixel-world 的 generateGround,而且只有 HD-2D 才擺)用 pr() 亂數擺,模擬(pixel-game)不知道它們,
//   角色會直接穿過樹幹與岩石。現在擺放、碰撞外框都在這裡:
//     - wildProps():野外物件清單(固定亂數種子 77123、不看存檔 → 每局、每個繪製器都一樣),畫面照這份畫,模擬照這份擋人
//     - villageProps(layout, levels):村裡的路燈(十字路口四角、四個出村口兩側)與市集空地的井、木桶、木箱
//     - hitboxOf(prop):碰撞外框 = 「膠囊」(線段 + 半徑;圓就是長度 0 的膠囊),大小取樹幹/底座,不是樹冠
//     - createPropIndex(list):空間格索引 + 推出、繞行(沿外框切線滑過去)用的幾何
// 碰撞的人:獵人、流浪英雄、手動操控、魔物都當成半徑 UNIT_R 的圓;外框 + UNIT_R 以內就算撞到。
// 花叢(flowers)與蕨類(ferns)是貼地的地被,不擋人(踩得過去)。
import { WORLD, REGIONS, inWorld, inVillage, biomeAt, regionSignSpot } from './overworld.js';
import { VILLAGE_BOUNDS, ROAD, FENCE, FENCE_T, EXIT_GAP, blockCenter, blockAt } from './village-grid.js';
import { BUILDINGS } from './pixel-data.js';

export const UNIT_R = 0.28;           // 角色的碰撞半徑(世界單位;一格地磚 0.5)
export const PROP_SEED = 77123;        // 野外物件的亂數種子(跟 2026-11-27 以前畫面上的擺放完全一樣)
// 跟 pixel-world 的 rnd 同一個 LCG
function rnd(seed) { let a = seed >>> 0; return () => { a = (1664525 * a + 1013904223) >>> 0; return a / 4294967296; }; }

// 各生態域會出現的物件 [種類, 大小倍率]
export const BIOME_PROPS = {
  meadow: [['flowers', 1], ['flowers', 1], ['bush', .95], ['oak', .92]],
  birch: [['birch', 1], ['birch', .92], ['autumnOak', .95], ['flowers', 1], ['flowerBush', 1]],
  forest: [['oak', 1.05], ['autumnOak', 1], ['oak', .9], ['fallenLog', .95], ['stump', .9], ['mushroom', 1], ['ferns', 1]],
  taiga: [['pine', 1.08], ['pine', .94], ['mossRock', 1], ['ferns', .95], ['boulders', .95]],
  desert: [['cactus', 1.05], ['cactus', .88], ['ruins', .82], ['outcrop', .75], ['boulders', .9]],
  snow: [['snowpine', 1.06], ['snowpine', .92], ['snowDrift', .9], ['iceRocks', .95]],
  mountain: [['outcrop', .88], ['boulders', 1.05], ['cliffLedge', .82], ['cave', .78], ['pine', .85]],
};
const SMALL = new Set(['flowers', 'mushroom', 'ferns', 'bush', 'flowerBush', 'stump']);

// ── 碰撞外框(世界單位,size = 1 時;實際 × 物件的 size)。
//   r = 半徑;len = 膠囊沿物件本地 x 軸的半長(0 = 圓);ox/oz = 中心在本地座標的偏移(會跟著物件轉)。
//   取樹幹/底座的大小(3D 模型 × hd2d 的 DECOR_SCALE 量出來),不是樹冠 —— 角色可以走到樹冠底下,不會被一大片看不見的牆擋住。
//   null = 不擋人(貼地的花叢、蕨類)。
export const PROP_HITBOX = {
  oak: { r: .34 }, autumnOak: { r: .34 }, birch: { r: .26 }, pine: { r: .32 }, snowpine: { r: .32 },
  cactus: { r: .36 }, mushroom: { r: .3 }, bush: { r: .3 }, flowerBush: { r: .3 },
  boulders: { r: .7 }, outcrop: { r: .95 }, mossRock: { r: .65 }, iceRocks: { r: .5 },
  ruins: { r: .3, len: 1.74, ox: .24 }, stump: { r: .45 }, fallenLog: { r: .32, len: .96 },
  snowDrift: { r: .75, len: .4 }, cliffLedge: { r: .9, len: .85 }, cave: { r: .95, len: 1.5, oz: -.12 },
  signpost: { r: .22 }, lantern: { r: .2 }, well: { r: .82 }, barrels: { r: .55 }, barrel: { r: .32 }, crates: { r: .5 },
  flowers: null, ferns: null,
};

// 物件的朝向(弧度)。**跟 hd2d-webgl2.js 的 uploadDecor 同一個公式**(decorHash + FACE_CAMERA 規則):
// 3D 模型轉到哪,長條外框(倒木、山崖、遺跡、洞穴、雪堆)就轉到哪。改那邊的公式要一起改這裡。
function decorHash(x, z) {
  let h = Math.imul(Math.round(x * 16) | 0, 73856093) ^ Math.imul(Math.round(z * 16) | 0, 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const FACE_CAMERA = new Set(['cave', 'ruins']);
export function propYaw(type, x, z) {
  const h = decorHash(x, z);
  if (FACE_CAMERA.has(type)) return -Math.PI / 4 + (h - 0.5) * 0.5;
  return h * Math.PI * 2;
}
// 本地 (lx, lz) → 世界偏移。跟 hd2d-meshes bakeStatic 的旋轉一致:X = x·cos − z·sin, Z = x·sin + z·cos
const rot = (lx, lz, yaw) => { const c = Math.cos(yaw), s = Math.sin(yaw); return { x: lx * c - lz * s, z: lx * s + lz * c }; };

// 物件 → 碰撞外框 {id,type,ax,az,bx,bz,r}(沒有外框回 null)
export function hitboxOf(p) {
  const spec = PROP_HITBOX[p.type];
  if (!spec) return null;
  const k = p.size || 1, yaw = propYaw(p.type, p.x, p.z), len = (spec.len || 0) * k;
  const c = rot((spec.ox || 0) * k, (spec.oz || 0) * k, yaw), d = rot(len, 0, yaw);
  const cx = p.x + c.x, cz = p.z + c.z;
  return { id: p.id, type: p.type, ax: cx - d.x, az: cz - d.z, bx: cx + d.x, bz: cz + d.z, r: spec.r * k };
}

// ── 野外物件(固定;跟 2026-11-27 以前 pixel-world 在 HD-2D 模式擺的一模一樣,包含亂數呼叫順序):
// 避開村界外一圈 5.4 格(魔物可遊蕩到門口的空地、出村口)、狩獵區中央 6.2 格內的戰鬥空地、地區立牌 2.6 格。
let wildCache = null;
export function wildProps() {
  if (wildCache) return wildCache;
  const pr = rnd(PROP_SEED), placed = [], out = [];
  const VB = VILLAGE_BOUNDS, fields = REGIONS.filter(r => r.id !== 'village'), signSpots = fields.map(r => regionSignSpot(r.id)).filter(Boolean);
  for (let i = 0; i < 950 && placed.length < 235; i++) {
    const x = WORLD.minX + 2.5 + pr() * (WORLD.width - 5), z = WORLD.minZ + 2.5 + pr() * (WORLD.height - 5);
    if (!inWorld(x, z) || inVillage(x, z)) continue;
    if (x > VB.minX - 5.4 && x < VB.maxX + 5.4 && z > VB.minZ - 5.4 && z < VB.maxZ + 5.4) continue;
    if (fields.some(s => Math.hypot(x - s.x, z - s.z) < 6.2) || signSpots.some(s => Math.hypot(x - s.x, z - s.z) < 2.6)) continue;
    const b = biomeAt(x, z), table = BIOME_PROPS[b]; if (!table) continue;
    const pick = table[Math.floor(pr() * table.length)], type = pick[0], size = pick[1] * (.9 + pr() * .22);
    const big = !SMALL.has(type), minD = big ? 3.7 : 2.3;
    if (placed.some(q => Math.hypot(x - q.x, z - q.z) < (big || q.big ? minD : 2.1))) continue;
    placed.push({ x, z, big });
    out.push(Object.freeze({ id: `wild-${out.length}`, type, x, z, size, variant: Math.floor(pr() * 8), hd2dProp: true, biome: b }));
  }
  wildCache = Object.freeze(out);
  return wildCache;
}

// 地區立牌(圍籬外,每區一支):也是地圖物件,有一個細細的柱子外框。
export function signProps() {
  return REGIONS.filter(r => r.id !== 'village').map(r => { const q = regionSignSpot(r.id) || { x: r.x, z: r.z }; return { id: `sign-${r.id}`, type: 'signpost', regionSign: true, regionId: r.id, x: q.x, z: q.z, size: 1 }; });
}

// ── 村裡的物件:路燈固定在十字大街兩側的路肩(不在大街上、不在建地上);市集空地(market 街區)沒有建築時擺井、木桶、木箱。
// 擺放都離門口與巷子 ≥ 1 格,彼此外框間距 ≥ 角色直徑,不會圍出卡人的凹角。
const LAMP_OFF = ROAD.half + 0.42;   // 路燈離大街中線(在路肩上:大街邊 1.5 ～ 建地 2.5 之間)
export function villageProps(layout = {}, levels = {}) {
  const out = [], X = ROAD.x, Z = ROAD.z;
  // 十字路口四角
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push({ id: `lamp-x${sx}${sz}`, type: 'lantern', x: X + sx * LAMP_OFF, z: Z + sz * LAMP_OFF, size: 1 });
  // 四個出村口**外側**兩旁(像門口的火把):放在柵欄外 0.55 格,不佔村內沿柵欄的人行道(放在裡面會把人行道切斷)
  const gateOut = 0.55, side = EXIT_GAP + 0.7, VB = VILLAGE_BOUNDS;
  for (const s of [-1, 1]) {
    out.push({ id: `lamp-n${s}`, type: 'lantern', x: X + s * side, z: VB.minZ - gateOut, size: 1 });
    out.push({ id: `lamp-s${s}`, type: 'lantern', x: X + s * side, z: VB.maxZ + gateOut, size: 1 });
    out.push({ id: `lamp-w${s}`, type: 'lantern', x: VB.minX - gateOut, z: Z + s * side, size: 1 });
    out.push({ id: `lamp-e${s}`, type: 'lantern', x: VB.maxX + gateOut, z: Z + s * side, size: 1 });
  }
  // 市集空地:沒有建築搬進來時才擺(建築搬進市集街區,這些物件就收起來)
  const market = blockCenter(-2, 0);
  const taken = BUILDINGS.some(b => b.id !== 'dungeon' && levels[b.id] !== 0 && blockAt((layout[b.id] || b).x, (layout[b.id] || b).z)?.use === 'market');
  if (!taken) {
    out.push({ id: 'market-well', type: 'well', x: market.x, z: market.z - .2, size: 1 });
    out.push({ id: 'market-barrels', type: 'barrels', x: market.x - 1.75, z: market.z + 1.05, size: 1 });
    out.push({ id: 'market-crates', type: 'crates', x: market.x + 1.75, z: market.z + 1.05, size: 1 });
    out.push({ id: 'market-barrel', type: 'barrel', x: market.x + 1.8, z: market.z - 1.2, size: 1 });
  }
  return out;
}

// ── 幾何:點到線段的最近點
function closest(hb, x, z) {
  const dx = hb.bx - hb.ax, dz = hb.bz - hb.az, l = dx * dx + dz * dz;
  const t = l > 1e-12 ? Math.max(0, Math.min(1, ((x - hb.ax) * dx + (z - hb.az) * dz) / l)) : 0;
  return { x: hb.ax + dx * t, z: hb.az + dz * t };
}
export function hitDistance(hb, x, z) { const c = closest(hb, x, z); return Math.hypot(x - c.x, z - c.z) - hb.r; }

// 空間格索引:每個外框(外擴 unitR)登記到它碰到的每一格(邊長 CELL)。查一點只看一格的清單。
const CELL = 2;
export function createPropIndex(props, unitR = UNIT_R) {
  const boxes = [], grid = new Map();
  for (const p of props) { const hb = hitboxOf(p); if (hb) boxes.push(hb); }
  const key = (i, j) => i * 100003 + j;
  for (const hb of boxes) {
    const R = hb.r + unitR;
    const i0 = Math.floor((Math.min(hb.ax, hb.bx) - R) / CELL), i1 = Math.floor((Math.max(hb.ax, hb.bx) + R) / CELL);
    const j0 = Math.floor((Math.min(hb.az, hb.bz) - R) / CELL), j1 = Math.floor((Math.max(hb.az, hb.bz) + R) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(hb); }
  }
  const near = (x, z) => grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  // (x,z) 撞到的外框(角色半徑 unitR + pad);沒撞到回 null
  function hit(x, z, pad = 0) {
    const list = near(x, z); if (!list) return null;
    for (const hb of list) if (hitDistance(hb, x, z) < unitR + pad) return hb;
    return null;
  }
  // 線段 a→b 上第一個撞到的外框(每 0.2 格取樣;起點已經在外框裡的那個不算,讓角色能往外走)
  function hitAlong(a, b) {
    const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / 0.2));
    const inside = hit(a.x, a.z);
    for (let k = 1; k <= n; k++) {
      const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n, hb = hit(x, z);
      if (hb && hb !== inside) return hb;
      if (hb && hb === inside && hitDistance(hb, x, z) < hitDistance(hb, a.x, a.z) - 1e-9) return hb;   // 在外框裡又往裡走
    }
    return null;
  }
  // 把 (x,z) 推到外框外(外框 + unitR + eps);dirs 個方向備案由呼叫者用 ok 檢查
  function pushOut(hb, x, z, eps = 0.02) {
    const c = closest(hb, x, z), dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), R = hb.r + unitR + eps;
    if (d > 1e-6) return { x: c.x + dx / d * R, z: c.z + dz / d * R };
    // 剛好在中心線上:往外框的法線方向推
    const sx = hb.bx - hb.ax, sz = hb.bz - hb.az, sl = Math.hypot(sx, sz);
    return sl > 1e-6 ? { x: c.x - sz / sl * R, z: c.z + sx / sl * R } : { x: c.x + R, z: c.z };
  }
  // 沿外框切線滑一步:從 from 朝 (ux,uz) 想走 step,被 hb 擋住 → 走切線方向(side=+1/−1),並保持在外框外。
  function slide(hb, from, ux, uz, step, side) {
    const c = closest(hb, from.x, from.z);
    let nx = from.x - c.x, nz = from.z - c.z; const d = Math.hypot(nx, nz);
    if (d < 1e-6) { nx = -ux; nz = -uz; } else { nx /= d; nz /= d; }
    const tx = side > 0 ? -nz : nz, tz = side > 0 ? nx : -nx;
    let qx = from.x + tx * step, qz = from.z + tz * step;
    const c2 = closest(hb, qx, qz), ex = qx - c2.x, ez = qz - c2.z, e = Math.hypot(ex, ez), R = hb.r + unitR + 0.02;
    if (e < R) { if (e > 1e-6) { qx = c2.x + ex / e * R; qz = c2.z + ez / e * R; } else { qx = c2.x + nx * R; qz = c2.z + nz * R; } }
    return { x: qx, z: qz };
  }
  // 切線(+1 那一側)跟想走的方向的內積:> 0 表示 +1 側比較順,< 0 表示 −1 側比較順,≈ 0 是正面撞上
  function sideDot(hb, from, ux, uz) {
    const c = closest(hb, from.x, from.z); let nx = from.x - c.x, nz = from.z - c.z; const d = Math.hypot(nx, nz);
    if (d < 1e-6) return 0; nx /= d; nz /= d;
    return -nz * ux + nx * uz;   // 切線(+1) = (−nz, nx)
  }
  // 兩個切線方向裡,哪一邊比較順著想走的方向(+1 / −1);一樣順(正面撞上)取 +1
  function preferSide(hb, from, ux, uz) { return sideDot(hb, from, ux, uz) >= -1e-9 ? 1 : -1; }
  return { boxes, hit, hitAlong, pushOut, slide, preferSide, sideDot, unitR };
}
