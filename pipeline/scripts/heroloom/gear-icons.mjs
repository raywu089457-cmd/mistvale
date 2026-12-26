// Gear item icons (32x32) for the warehouse + equip UI + hunter ring.
// Deterministic pixel art, pure Node (no image libs): every EQUIPMENT item gets a
// distinct silhouette per slot/visual variant, tinted by its class, with a 1px
// #150d1b ink outline like the HeroLoom art. Craft-tier (精鐵) items reuse the vendor
// silhouettes (look ids craft_* map back via baseLook) and are then recoloured to the
// anime mithril set (白銀鋼 + 青藍能量光 + 亮金) of make_craft_gear.py, plus cyan accents.
//
// Usage: node pipeline/scripts/heroloom/gear-icons.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeRgba } from './png.mjs';
import { EQUIPMENT } from '../../../src/pixel-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const OUT = path.join(ROOT, 'assets/gear-icons');
const S = 32;
const INK = [21, 13, 27];

const CLASS_COLORS = {
  archer: { main: [79, 123, 58], light: [107, 155, 74], dark: [53, 85, 42], trim: [176, 124, 70] },
  sorcerer: { main: [108, 75, 143], light: [138, 99, 176], dark: [74, 49, 99], trim: [201, 162, 74] },
  priest: { main: [232, 226, 208], light: [251, 247, 234], dark: [191, 182, 159], trim: [201, 162, 74] },
  paladin: { main: [63, 95, 168], light: [91, 127, 199], dark: [42, 65, 118], trim: [201, 162, 74] },
  berserker: { main: [138, 90, 51], light: [176, 124, 70], dark: [92, 58, 30], trim: [140, 44, 44] },
  assassin: { main: [43, 43, 51], light: [68, 68, 79], dark: [23, 23, 28], trim: [120, 120, 132] },
  traveler: { main: [145, 96, 55], light: [176, 124, 70], dark: [95, 63, 34], trim: [120, 90, 60] },
  // 2026-12-02 精鐵改動漫風:深藍漆底 + 青藍光邊(對應 make_craft_gear.py 的 LACQUER / ENERGY)
  craft: { main: [42, 58, 110], light: [79, 111, 176], dark: [20, 26, 51], trim: [46, 224, 255] },
};
// 2026-12-25 Theme palettes for the 6 unique sets + 5 legendary relics
const UNIQUE_SET_COLORS = {
  verdant: { main: [46, 134, 72], light: [98, 204, 116], dark: [24, 76, 42], trim: [194, 242, 112], glow: [134, 246, 152] },
  treant: { main: [118, 78, 44], light: [168, 118, 66], dark: [66, 42, 24], trim: [112, 198, 86], glow: [174, 238, 112] },
  frost: { main: [72, 138, 206], light: [152, 214, 252], dark: [36, 74, 128], trim: [224, 248, 255], glow: [130, 228, 255] },
  sunfire: { main: [208, 92, 34], light: [252, 168, 62], dark: [122, 42, 18], trim: [255, 228, 116], glow: [255, 198, 72] },
  starforged: { main: [98, 108, 184], light: [172, 188, 248], dark: [46, 52, 108], trim: [255, 218, 96], glow: [255, 242, 164] },
  abyssal: { main: [96, 48, 148], light: [164, 98, 232], dark: [44, 20, 74], trim: [232, 108, 255], glow: [206, 122, 255] },
  relic_greatsword: { main: [176, 36, 46], light: [244, 96, 86], dark: [92, 18, 26], trim: [255, 206, 88], glow: [255, 132, 82] },
  relic_warhammer: { main: [214, 168, 56], light: [255, 236, 146], dark: [128, 88, 24], trim: [255, 250, 210], glow: [255, 228, 110] },
  relic_longbow: { main: [46, 164, 178], light: [132, 238, 248], dark: [22, 84, 104], trim: [255, 220, 108], glow: [168, 248, 255] },
  relic_staff: { main: [124, 72, 206], light: [198, 148, 255], dark: [58, 30, 112], trim: [255, 218, 104], glow: [216, 172, 255] },
  relic_dagger: { main: [78, 38, 118], light: [158, 86, 222], dark: [32, 16, 52], trim: [84, 244, 202], glow: [112, 255, 218] },
  // 2026-12-25 v2: 3 advanced craft series + 6 new sets + 10 heroic/mythic weapons
  mithril: { main: [128, 178, 214], light: [214, 240, 255], dark: [56, 94, 134], trim: [118, 238, 255], glow: [192, 250, 255] },
  dragonscale: { main: [158, 42, 36], light: [232, 92, 68], dark: [82, 20, 18], trim: [248, 198, 72], glow: [255, 136, 76] },
  celestial: { main: [66, 84, 178], light: [164, 188, 255], dark: [28, 36, 94], trim: [255, 232, 112], glow: [255, 246, 176] },
  wolfpack: { main: [122, 126, 136], light: [194, 198, 210], dark: [64, 68, 76], trim: [212, 74, 68], glow: [240, 128, 118] },
  pharaoh: { main: [196, 152, 52], light: [250, 218, 108], dark: [112, 78, 24], trim: [56, 194, 198], glow: [118, 242, 244] },
  titan: { main: [128, 116, 102], light: [192, 178, 158], dark: [68, 60, 52], trim: [236, 162, 62], glow: [255, 204, 108] },
  bloodmoon: { main: [148, 24, 46], light: [224, 62, 86], dark: [72, 12, 24], trim: [255, 168, 182], glow: [255, 96, 126] },
  sacred: { main: [228, 218, 188], light: [255, 250, 232], dark: [148, 136, 104], trim: [248, 204, 64], glow: [255, 242, 166] },
  chaos: { main: [168, 36, 112], light: [246, 86, 168], dark: [62, 14, 54], trim: [255, 208, 72], glow: [255, 118, 196] },
  wild_claymore: { main: [152, 104, 54], light: [218, 164, 96], dark: [82, 52, 24], trim: [226, 94, 62], glow: [255, 142, 92] },
  oak_maul: { main: [116, 84, 46], light: [174, 132, 78], dark: [62, 42, 22], trim: [118, 208, 92], glow: [168, 242, 128] },
  wind_recurve: { main: [62, 152, 128], light: [132, 224, 196], dark: [28, 82, 68], trim: [226, 248, 162], glow: [176, 255, 218] },
  frost_scepter: { main: [68, 146, 218], light: [166, 224, 255], dark: [32, 76, 136], trim: [232, 250, 255], glow: [154, 238, 255] },
  venom_fang: { main: [56, 138, 62], light: [128, 226, 104], dark: [24, 72, 32], trim: [204, 255, 96], glow: [162, 255, 112] },
  mythic_excalibur: { main: [212, 48, 52], light: [255, 132, 92], dark: [108, 18, 24], trim: [255, 232, 104], glow: [255, 196, 84] },
  mythic_mjolnir: { main: [98, 146, 226], light: [206, 232, 255], dark: [42, 68, 134], trim: [255, 234, 92], glow: [255, 248, 158] },
  mythic_artemis: { main: [118, 92, 204], light: [204, 184, 255], dark: [52, 36, 114], trim: [255, 238, 136], glow: [224, 210, 255] },
  mythic_astrum: { main: [78, 62, 188], light: [174, 162, 255], dark: [32, 24, 98], trim: [255, 222, 96], glow: [212, 198, 255] },
  mythic_eclipse: { main: [132, 28, 96], light: [232, 86, 164], dark: [48, 10, 42], trim: [255, 108, 92], glow: [255, 152, 196] },
  // 2026-12-25 v3: White/Green/Blue/Purple/Gold/Red full pyramid palettes
  _common: { main: [158, 152, 142], light: [204, 198, 188], dark: [98, 94, 86], trim: [176, 142, 98] },
  _uncommon: { main: [78, 148, 92], light: [138, 212, 146], dark: [42, 86, 52], trim: [194, 216, 128] },
  bronze: { main: [176, 118, 64], light: [228, 174, 108], dark: [104, 66, 34], trim: [118, 206, 134] },
  runesteel: { main: [78, 126, 192], light: [148, 198, 248], dark: [38, 68, 118], trim: [122, 232, 255] },
  novice_set: { main: [86, 146, 82], light: [144, 208, 132], dark: [46, 84, 44], trim: [216, 176, 88] },
  oakguard: { main: [122, 92, 54], light: [174, 138, 86], dark: [68, 50, 28], trim: [116, 194, 96] },
  stormrunner: { main: [66, 146, 176], light: [136, 218, 242], dark: [32, 82, 108], trim: [224, 248, 255] },
  darkmoon: { main: [84, 52, 138], light: [154, 112, 218], dark: [38, 22, 72], trim: [212, 186, 255], glow: [184, 146, 255] },
  dragonlord: { main: [182, 52, 42], light: [246, 116, 82], dark: [92, 22, 20], trim: [255, 216, 84], glow: [255, 198, 76] },
  eternity: { main: [214, 196, 238], light: [252, 244, 255], dark: [122, 98, 158], trim: [255, 218, 92], glow: [255, 136, 152] },
  vamp_chest: { main: [142, 26, 48], light: [214, 68, 92], dark: [66, 12, 26], trim: [232, 196, 112], glow: [255, 92, 118] },
  berserk_gloves_epic: { main: [174, 68, 38], light: [242, 128, 76], dark: [94, 34, 18], trim: [255, 212, 92], glow: [255, 148, 72] },
  phoenix_belt: { main: [222, 98, 34], light: [255, 184, 72], dark: [126, 44, 16], trim: [255, 242, 146], glow: [255, 212, 82] },
  shadow_gloves_leg: { main: [68, 44, 108], light: [142, 96, 206], dark: [28, 18, 52], trim: [248, 196, 78], glow: [204, 142, 255] },
  god_gloves: { main: [198, 46, 72], light: [255, 124, 132], dark: [96, 18, 36], trim: [255, 232, 104], glow: [255, 164, 112] },
  void_legs: { main: [92, 34, 136], light: [184, 96, 246], dark: [36, 12, 64], trim: [255, 116, 162], glow: [232, 136, 255] },
  // 2026-12-25 v4: 6 classes × 4 tiers class-exclusive palettes
  _cls_berserker: { main: [164, 48, 42], light: [236, 108, 86], dark: [82, 22, 20], trim: [248, 198, 82], glow: [255, 128, 82] },
  _cls_paladin: { main: [86, 124, 196], light: [176, 208, 252], dark: [42, 62, 118], trim: [252, 214, 88], glow: [255, 242, 164] },
  _cls_sorcerer: { main: [112, 68, 176], light: [186, 136, 248], dark: [52, 28, 96], trim: [118, 234, 255], glow: [204, 168, 255] },
  _cls_archer: { main: [52, 146, 118], light: [122, 218, 186], dark: [24, 78, 62], trim: [236, 224, 116], glow: [168, 252, 218] },
  _cls_assassin: { main: [72, 48, 102], light: [148, 106, 196], dark: [28, 18, 46], trim: [232, 86, 142], glow: [255, 126, 178] },
  _cls_priest: { main: [222, 214, 192], light: [255, 252, 238], dark: [148, 138, 112], trim: [248, 204, 76], glow: [255, 246, 188] },
  // 2026-12-25 v5: PoE iconic unique (classic burnt copper-gold) & rarity fallback palettes
  _iconic: { main: [184, 98, 42], light: [248, 168, 86], dark: [94, 44, 18], trim: [255, 224, 116], glow: [255, 194, 92] },
  _rare: { main: [66, 128, 198], light: [142, 198, 252], dark: [32, 66, 118], trim: [186, 232, 255] },
  _heroic: { main: [132, 74, 188], light: [204, 146, 252], dark: [62, 30, 102], trim: [242, 198, 255], glow: [216, 152, 255] },
  _legendary: { main: [208, 148, 46], light: [255, 218, 104], dark: [112, 72, 18], trim: [255, 244, 176], glow: [255, 224, 108] },
  _mythic: { main: [198, 44, 68], light: [255, 118, 128], dark: [96, 16, 32], trim: [255, 226, 98], glow: [255, 148, 148] },
};
const LEATHER = { main: [138, 90, 51], light: [176, 124, 70], dark: [92, 58, 30] };
const STEEL = { main: [150, 156, 164], light: [196, 203, 211], dark: [96, 101, 108] };
const WOOD = { main: [140, 92, 48], light: [176, 124, 70], dark: [96, 62, 32] };
const GOLD = [201, 162, 74];

// ---------- craft tier (精鐵): anime mithril recolour, same hexes as make_craft_gear.py
const CYAN = [46, 224, 255], CYAN_HI = [192, 251, 255], CYAN_LO = [20, 120, 212];
const MITHRIL = { main: [143, 176, 230], light: [210, 226, 251], dark: [79, 111, 176] };
const NAVY = { main: [42, 58, 110], light: [79, 111, 176], dark: [20, 26, 51] };
const BRIGHT_GOLD = [242, 180, 58], GOLD_HI = [255, 240, 160];
const CRAFT_REMAP = new Map([
  [STEEL.main, MITHRIL.main], [STEEL.light, MITHRIL.light], [STEEL.dark, MITHRIL.dark],
  [GOLD, BRIGHT_GOLD],
  [LEATHER.main, NAVY.main], [LEATHER.light, NAVY.light], [LEATHER.dark, NAVY.dark],
  [WOOD.main, NAVY.main], [WOOD.dark, NAVY.dark], [[120, 90, 60], NAVY.main],
].map(([a, b]) => [a.join(','), b]));
// craft_* / paladin_* / 六職業原創動漫初始裝 look ids map back to their base slot silhouette where needed
const PART_BASE = {
  craft_helm: 'helmet', craft_armor: 'armor', craft_greaves: 'pants', craft_boots: 'boots',
  paladin_helm: 'helmet', paladin_armor: 'armor', paladin_greaves: 'pants', paladin_legs: 'pants', paladin_boots: 'boots',
  paladin_cape: 'cape', paladin_shield: 'buckler', paladin_hammer: 'hammer',
  archer_hood: 'hood', archer_vest: 'tunic', archer_legs: 'pants', archer_boots: 'boots', archer_cape: 'cape', archer_quiver: 'backpack', archer_bow: 'bow',
  sorc_hat: 'wizard', sorc_robe: 'robe', sorc_boots: 'boots', sorc_cape: 'cape', sorc_staff: 'staff',
  priest_veil: 'band', priest_robe: 'robe', priest_boots: 'boots', priest_cape: 'cape', priest_staff: 'staff',
  berserk_helm: 'band', berserk_armor: 'armor', berserk_legs: 'pants', berserk_boots: 'boots', berserk_cape: 'cape', berserk_sword: 'sword',
  assn_mask: 'band', assn_garb: 'tunic', assn_legs: 'pants', assn_boots: 'sandals', assn_scarf: 'cape', assn_dagger: 'dagger',
};
const baseId = id => {
  if (typeof id !== 'string') return id;
  const s = id.startsWith('novice_') ? id.slice(7) : id;
  return PART_BASE[s] || (s.startsWith('craft_') ? s.slice(6) : s);
};
const baseLook = look => Object.fromEntries(Object.entries(look).map(([k, v]) => [k, baseId(v)]));

const PEARL = { main: [180, 204, 230], light: [232, 242, 252], dark: [98, 128, 171], white: [255, 255, 255] };
const HOLY_GOLD = [244, 204, 80], HOLY_GOLD_HI = [255, 246, 184], HOLY_GOLD_LO = [216, 144, 32];
const PALADIN_REMAP = new Map([
  [STEEL.main, PEARL.main], [STEEL.light, PEARL.light], [STEEL.dark, PEARL.dark],
  [GOLD, HOLY_GOLD],
].map(([a, b]) => [a.join(','), b]));

function makeCtx() {
  const rgba = new Uint8ClampedArray(S * S * 4);
  const px = (x, y, c) => {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= S || y >= S || !c) return;
    const i = (y * S + x) * 4;
    rgba[i] = c[0]; rgba[i + 1] = c[1]; rgba[i + 2] = c[2]; rgba[i + 3] = 255;
  };
  const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(x, y, c); };
  const line = (x0, y0, x1, y1, c) => {
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    for (;;) {
      px(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
  };
  return { rgba, px, rect, line };
}

// ---------- slot / variant shapes (32x32 canvas, slightly bottom-heavy like RPG icons)
function weapon(ctx, look, col) {
  const { rect, line, px } = ctx;
  const w = look.weapon;
  if (w === 'bow') {
    for (let y = 4; y <= 27; y++) {
      const x = 9 + Math.round(6 * Math.sin(((y - 4) / 23) * Math.PI));
      line(x, y, x + 1, y, WOOD.main); px(x, y, WOOD.light);
    }
    line(16, 4, 16, 27, GOLD);
  } else if (w === 'staff') {
    rect(14, 8, 16, 28, WOOD.main); line(15, 9, 15, 27, WOOD.light);
    for (let y = 4; y <= 10; y++) for (let x = 11; x <= 19; x++) {
      if ((x - 15) ** 2 + (y - 7) ** 2 <= 9) px(x, y, (x - 15) ** 2 + (y - 7) ** 2 <= 4 ? col.light : col.main);
    }
    px(13, 5, [255, 255, 255]);
  } else if (w === 'dagger') {
    line(8, 24, 22, 10, STEEL.main); line(9, 25, 23, 11, STEEL.light);
    line(9, 25, 23, 11, INK);
    line(8, 20, 14, 26, [120, 90, 60]);
  } else if (w === 'hammer') {
    // 2026-11-24 war hammer (paladin 戰錘 / 精鐵戰錘): wooden haft down-left, a steel head across its top, class-colour band
    line(8, 27, 19, 16, WOOD.dark); line(9, 27, 20, 16, WOOD.main); line(9, 26, 19, 16, WOOD.light);
    for (let i = -6; i <= 6; i++) for (let j = -2; j <= 2; j++) {
      const x = 21 + Math.round((i + j) * 0.7071), y = 13 + Math.round((i - j) * 0.7071);
      px(x, y, j <= -1 ? STEEL.light : j >= 2 ? STEEL.dark : STEEL.main);
      px(x + 1, y, j <= -1 ? STEEL.light : j >= 2 ? STEEL.dark : STEEL.main);
    }
    line(19, 15, 22, 12, col.trim);   // band where haft meets head
    px(17, 9, [255, 255, 255]);
  } else if (w === 'none') {
    // cloth wraps around a fist
    rect(10, 12, 21, 22, col.dark);
    for (let i = 0; i < 4; i++) line(10, 13 + i * 3, 21, 13 + i * 3, col.light);
    rect(12, 20, 19, 23, LEATHER.main);
  } else {
    // sword: blade up-left to hilt down-right
    line(9, 26, 21, 12, STEEL.dark);
    line(10, 25, 22, 11, STEEL.main);
    line(11, 24, 23, 10, STEEL.light);
    px(23, 9, [255, 255, 255]);
    line(7, 21, 14, 28, GOLD);          // guard
    line(13, 26, 19, 30, LEATHER.main); // grip
    px(20, 30, GOLD);                    // pommel
  }
}

function helm(ctx, look, col, item) {
  const { rect, px, line } = ctx;
  const hat = look.hat;
  if (hat === 'wizard') {
    for (let y = 5; y <= 17; y++) {
      const half = Math.round((y - 4) * 0.85);
      for (let x = 16 - half; x <= 16 + half; x++) px(x, y, y > 12 ? col.main : col.light);
    }
    rect(5, 18, 27, 21, col.main);
    for (let x = 6; x <= 26; x++) px(x, 22, col.dark);
    rect(8, 19, 10, 20, GOLD);
  } else if (hat === 'helmet') {
    for (let y = 8; y <= 18; y++) for (let x = 8; x <= 24; x++) {
      const dy = y - 8;
      if (x >= 8 + Math.max(0, 3 - dy) && x <= 24 - Math.max(0, 3 - dy)) px(x, y, y < 12 ? STEEL.light : STEEL.main);
    }
    rect(9, 19, 23, 21, STEEL.dark);
    rect(14, 10, 18, 14, INK);      // visor slit
    px(10, 9, [255, 255, 255]);
  } else if (hat === 'band') {
    rect(6, 14, 26, 17, col.main);
    for (let x = 7; x <= 25; x++) px(x, 18, col.dark);
    rect(12, 12, 20, 13, col.light);
    line(24, 15, 28, 20, col.dark);
  } else {
    // hood
    for (let y = 6; y <= 24; y++) for (let x = 7; x <= 25; x++) {
      const k = (x - 16) ** 2 / 90 + (y - 14) ** 2 / 120;
      if (k <= 1 && !(y > 14 && x > 11 && x < 21 && y < 22)) px(x, y, y < 12 ? col.light : col.main);
    }
    rect(11, 22, 21, 24, col.dark);
  }
}

function chest(ctx, look, col) {
  const { rect, px, line } = ctx;
  const top = look.top;
  if (top === 'robe') {
    for (let y = 5; y <= 28; y++) {
      const half = Math.round(5 + (y - 5) * 0.75);
      for (let x = 16 - half; x <= 16 + half; x++) px(x, y, y < 10 ? col.light : col.main);
    }
    line(10, 8, 16, 14, GOLD); line(22, 8, 16, 14, GOLD);
    rect(6, 26, 26, 28, col.dark);
  } else if (top === 'armor') {
    for (let y = 8; y <= 24; y++) for (let x = 9; x <= 23; x++) px(x, y, y < 12 ? STEEL.light : STEEL.main);
    rect(5, 8, 9, 13, STEEL.dark); rect(23, 8, 27, 13, STEEL.dark); // pauldrons
    line(16, 12, 16, 22, STEEL.dark);
    rect(13, 16, 19, 20, GOLD);
  } else {
    // tunic / vest
    rect(11, 9, 21, 20, col.main);
    rect(8, 10, 10, 18, col.main); rect(22, 10, 24, 18, col.main); // sleeves
    line(11, 9, 16, 14, col.light); line(21, 9, 16, 14, col.light);
    rect(14, 15, 18, 18, LEATHER.dark);
    for (let x = 12; x <= 20; x += 2) px(x, 21, col.dark);
  }
}

function belt(ctx, look, col, item) {
  const { rect, px } = ctx;
  rect(5, 15, 27, 20, LEATHER.main);
  for (let x = 6; x <= 26; x++) px(x, 21, LEATHER.dark);
  rect(13, 13, 19, 22, GOLD);
  rect(15, 15, 17, 20, LEATHER.dark);
  // class-coloured pouch
  rect(20, 16, 25, 23, col.main);
  px(21, 17, col.light);
}

function legs(ctx, look, col) {
  const { rect, px } = ctx;
  rect(11, 6, 21, 10, col.main);
  rect(11, 11, 15, 27, col.main);
  rect(17, 11, 21, 27, col.main);
  for (let y = 12; y <= 26; y++) { px(12, y, col.light); px(18, y, col.light); }
  rect(11, 26, 15, 28, LEATHER.dark); rect(17, 26, 21, 28, LEATHER.dark);
}

function boots(ctx, look, col) {
  const { rect, px } = ctx;
  if (look.shoes === 'sandals') {
    rect(9, 22, 23, 26, LEATHER.main);
    rect(9, 21, 23, 21, LEATHER.dark);
    for (let x = 11; x <= 21; x += 4) px(x, 24, GOLD);
    rect(12, 16, 13, 21, LEATHER.dark); rect(19, 16, 20, 21, LEATHER.dark);
  } else {
    rect(8, 9, 14, 23, LEATHER.main); rect(18, 9, 24, 23, LEATHER.main);
    rect(8, 23, 16, 27, LEATHER.dark); rect(18, 23, 26, 27, LEATHER.dark);
    for (let y = 10; y <= 21; y++) { px(9, y, LEATHER.light); px(19, y, LEATHER.light); }
    rect(8, 8, 14, 9, col.main); rect(18, 8, 24, 9, col.main);
  }
}

function gloves(ctx, look, col) {
  const { rect, px } = ctx;
  rect(9, 11, 22, 21, col.main);
  rect(9, 21, 22, 25, col.dark);
  for (let x = 10; x <= 21; x += 3) px(x, 23, col.light);
  rect(23, 13, 26, 17, col.main);   // thumb
  rect(9, 9, 22, 10, col.dark);     // cuff
  px(11, 13, col.light);
}

// paladin starter anime upgrade: pearl-white & gold winged seraph knight icons
function paladinize(ctx, item) {
  const { rgba, px, rect, line } = ctx;
  for (let i = 0; i < rgba.length; i += 4) {
    if (!rgba[i + 3]) continue;
    const to = PALADIN_REMAP.get(`${rgba[i]},${rgba[i + 1]},${rgba[i + 2]}`);
    if (to) { rgba[i] = to[0]; rgba[i + 1] = to[1]; rgba[i + 2] = to[2]; }
  }
  if (item.slot === 'helm') {
    rect(14, 10, 18, 14, PEARL.light);
    line(9, 14, 23, 14, HOLY_GOLD); line(15, 13, 17, 13, CYAN); px(16, 13, CYAN_HI);
    // feathered angel wings sweeping up from sides
    line(8, 12, 4, 6, PEARL.white); line(9, 13, 5, 8, PEARL.light); line(7, 12, 5, 10, HOLY_GOLD);
    line(24, 12, 28, 6, PEARL.white); line(23, 13, 27, 8, PEARL.light); line(25, 12, 27, 10, HOLY_GOLD);
  } else if (item.slot === 'chest') {
    // winged white-gold pauldrons + radiant holy cross on chest
    line(5, 9, 3, 6, PEARL.white); line(6, 9, 4, 7, HOLY_GOLD);
    line(27, 9, 29, 6, PEARL.white); line(26, 9, 28, 7, HOLY_GOLD);
    rect(15, 11, 17, 22, HOLY_GOLD); rect(12, 14, 20, 16, HOLY_GOLD);
    px(16, 15, HOLY_GOLD_HI);
  } else if (item.slot === 'weapon') {
    // golden angel-wing flanges & glowing cross crystal on hammerhead
    line(16, 17, 15, 13, HOLY_GOLD); line(20, 21, 24, 20, HOLY_GOLD);
    px(21, 13, CYAN_HI); px(22, 13, HOLY_GOLD_HI); px(21, 12, HOLY_GOLD); px(21, 14, HOLY_GOLD);
  } else if (item.slot === 'legs') {
    rect(11, 16, 15, 18, PEARL.light); rect(17, 16, 21, 18, PEARL.light);
    line(12, 17, 14, 17, HOLY_GOLD); line(18, 17, 20, 17, HOLY_GOLD);
  } else if (item.slot === 'boots') {
    rect(8, 9, 14, 23, PEARL.main); rect(18, 9, 24, 23, PEARL.main);
    rect(9, 10, 11, 21, PEARL.light); rect(19, 10, 21, 21, PEARL.light);
    rect(8, 8, 14, 9, HOLY_GOLD); rect(18, 8, 24, 9, HOLY_GOLD);
    rect(13, 24, 16, 26, HOLY_GOLD); rect(23, 24, 26, 26, HOLY_GOLD);
  }
}

// craft tier: recolour & sculpt anime astral-mithril silhouettes + glowing cyan energy
function craftize(ctx, item, look) {
  const { rgba, px, rect, line } = ctx;
  for (let i = 0; i < rgba.length; i += 4) {
    if (!rgba[i + 3]) continue;
    const to = CRAFT_REMAP.get(`${rgba[i]},${rgba[i + 1]},${rgba[i + 2]}`);
    if (to) { rgba[i] = to[0]; rgba[i + 1] = to[1]; rgba[i + 2] = to[2]; }
  }
  const w = look.weapon;
  if (item.slot === 'weapon' && w === 'bow') {
    line(16, 5, 16, 26, CYAN); px(16, 4, CYAN_HI); px(16, 27, CYAN_HI);
    line(9, 4, 7, 2, BRIGHT_GOLD); line(9, 27, 7, 29, BRIGHT_GOLD);       // swept recurve wingtips
    line(10, 15, 24, 15, CYAN); px(24, 15, CYAN_HI); px(22, 14, CYAN_HI); px(22, 16, CYAN_HI); // energy arrow
  } else if (item.slot === 'weapon' && w === 'staff') {
    // crescent moon gold wings embracing floating cyan star-crystal orb
    line(10, 9, 8, 4, BRIGHT_GOLD); line(11, 10, 9, 6, GOLD_HI);
    line(20, 9, 22, 4, BRIGHT_GOLD); line(19, 10, 21, 6, GOLD_HI);
    for (let y = 3; y <= 11; y++) for (let x = 10; x <= 20; x++) {
      const d = (x - 15) ** 2 + (y - 7) ** 2;
      if (d <= 10) px(x, y, d <= 2 ? CYAN_HI : d <= 5 ? CYAN : CYAN_LO);
    }
    px(14, 6, [255, 255, 255]);
    line(12, 11, 14, 13, BRIGHT_GOLD); line(18, 11, 16, 13, BRIGHT_GOLD);
  } else if (item.slot === 'weapon' && w === 'dagger') {
    line(10, 22, 22, 10, CYAN); px(23, 9, CYAN_HI);
    line(8, 19, 15, 26, BRIGHT_GOLD); px(11, 22, CYAN_HI);
  } else if (item.slot === 'weapon' && w === 'hammer') {
    line(16, 17, 14, 13, BRIGHT_GOLD); line(20, 21, 24, 19, BRIGHT_GOLD); // winged collar
    px(21, 13, CYAN); px(22, 13, CYAN); px(21, 12, CYAN_HI); px(22, 14, CYAN);
    px(24, 10, GOLD_HI);
  } else if (item.slot === 'weapon') {
    line(11, 24, 23, 12, CYAN); px(24, 11, CYAN_HI);                     // glowing fuller + long anime tip
    line(6, 19, 15, 28, BRIGHT_GOLD); line(7, 18, 9, 17, GOLD_HI);       // swept winged crossguard
    px(10, 24, CYAN_HI);
  } else if (item.slot === 'helm') {
    rect(14, 10, 18, 14, MITHRIL.main);
    line(9, 13, 23, 13, CYAN); line(9, 14, 23, 14, CYAN_LO); px(16, 13, CYAN_HI); px(17, 13, CYAN_HI);
    // twin swept golden-cyan valkyrie dragon-wings!
    line(9, 10, 4, 4, BRIGHT_GOLD); line(10, 10, 5, 5, GOLD_HI); line(8, 11, 5, 8, CYAN);
    line(23, 10, 28, 4, BRIGHT_GOLD); line(22, 10, 27, 5, GOLD_HI); line(24, 11, 27, 8, CYAN);
    line(15, 8, 16, 4, GOLD_HI); px(16, 9, CYAN_HI);
  } else if (item.slot === 'chest') {
    // twin pointed winged pauldrons + diamond cyan chest reactor + cyan belt
    line(6, 9, 3, 5, BRIGHT_GOLD); line(6, 10, 4, 7, CYAN);
    line(26, 9, 29, 5, BRIGHT_GOLD); line(26, 10, 28, 7, CYAN);
    rect(14, 16, 18, 19, CYAN); px(16, 17, CYAN_HI); px(15, 17, [255, 255, 255]);
    line(10, 23, 22, 23, CYAN);
  } else if (item.slot === 'legs') {
    for (let y = 12; y <= 25; y++) { px(12, y, CYAN); px(18, y, CYAN); }
    rect(11, 16, 15, 18, MITHRIL.light); rect(17, 16, 21, 18, MITHRIL.light);
    px(13, 16, BRIGHT_GOLD); px(19, 16, BRIGHT_GOLD);
    px(13, 17, CYAN_HI); px(19, 17, CYAN_HI);
  } else if (item.slot === 'boots') {
    rect(8, 9, 14, 9, CYAN); rect(18, 9, 24, 9, CYAN);
    rect(14, 23, 16, 26, BRIGHT_GOLD); rect(24, 23, 26, 26, BRIGHT_GOLD);
  } else if (item.slot === 'gloves') {
    for (let x = 10; x <= 21; x += 3) { px(x, 22, MITHRIL.main); px(x, 23, MITHRIL.light); }
    rect(15, 15, 16, 16, CYAN); px(15, 15, CYAN_HI);
  } else if (item.slot === 'belt') {
    px(16, 17, CYAN); px(16, 18, CYAN_HI);
  }
}

// Five newly remade classes' anime starter icon flourishes (matching PixelForge starter_templates.py)
const CRIMSON = [228, 56, 72], CRIMSON_HI = [255, 118, 128], CRIMSON_LO = [150, 26, 40];
const EMERALD = [64, 216, 124], EMERALD_HI = [168, 255, 198], EMERALD_LO = [28, 134, 72];
const AMETHYST = [196, 86, 255], AMETHYST_HI = [244, 196, 255], AMETHYST_LO = [118, 42, 186];
const SKY = [92, 188, 255], SKY_HI = [192, 236, 255];
const IVORY = [244, 238, 224], IVORY_SH = [204, 194, 174];
const OBSIDIAN = { main: [48, 52, 66], light: [96, 104, 128], dark: [22, 24, 34] };

function starterAnimeize(ctx, item) {
  const { rgba, px, rect, line } = ctx;
  const clear = () => rgba.fill(0);
  if (item.classId === 'archer') {
    if (item.slot === 'helm') {
      // sleek pointed Robin-Hood emerald ranger cap + angled leather cuff + scarlet falcon feather!
      clear();
      line(11, 13, 4, 4, CRIMSON); line(12, 13, 6, 5, CRIMSON_HI); px(7, 7, HOLY_GOLD_HI);
      for (let y = 10; y <= 19; y++) {
        const x0 = Math.max(5, 17 - (y - 10) * 2), x1 = Math.min(26, 19 + Math.round((y - 10) * 0.9));
        for (let x = x0; x <= x1; x++) px(x, y, y < 13 ? [107, 168, 82] : y < 17 ? [66, 122, 54] : [42, 82, 38]);
      }
      rect(10, 18, 26, 21, LEATHER.main); line(11, 18, 25, 18, LEATHER.light);
      rect(16, 18, 19, 20, HOLY_GOLD); px(17, 18, HOLY_GOLD_HI);
    } else if (item.slot === 'chest') {
      // diagonal quiver bandolier + brass buckle + white-fletched arrow tips peeking over shoulder
      line(6, 5, 9, 10, IVORY); line(8, 4, 11, 9, IVORY); px(6, 5, [255, 255, 255]); px(8, 4, [255, 255, 255]);
      line(10, 9, 21, 20, LEATHER.main); line(11, 9, 21, 19, LEATHER.light);
      rect(15, 13, 17, 15, HOLY_GOLD); px(16, 14, HOLY_GOLD_HI);
    } else if (item.slot === 'weapon') {
      // Elven leaf-wing recurve bow + bright gold hunting arrow!
      line(9, 5, 6, 3, EMERALD); line(9, 26, 6, 28, EMERALD);
      px(10, 6, HOLY_GOLD); px(10, 25, HOLY_GOLD);
      line(16, 5, 16, 26, IVORY);
      line(8, 15, 25, 15, HOLY_GOLD); px(26, 15, [255, 255, 255]); px(24, 14, HOLY_GOLD_HI); px(24, 16, HOLY_GOLD_HI);
      px(8, 14, IVORY); px(8, 16, IVORY);
    }
  } else if (item.classId === 'sorcerer') {
    if (item.slot === 'helm') {
      // tall slender S-curved anime archmage witch hat + sweeping wide brim + subtle golden star twinkle!
      clear();
      for (let y = 6; y <= 19; y++) {
        const half = Math.round((y - 5) * 0.52);
        for (let x = 16 - half; x <= 16 + half; x++) px(x, y, y < 12 ? [132, 98, 188] : [86, 58, 134]);
      }
      line(15, 6, 8, 7, [132, 98, 188]); line(14, 7, 7, 10, [86, 58, 134]); line(13, 8, 8, 11, [58, 36, 94]);
      // delicate golden star sparkle at curled tip
      px(6, 12, HOLY_GOLD_HI); px(5, 13, HOLY_GOLD); px(6, 13, [255, 255, 255]); px(7, 13, HOLY_GOLD); px(6, 14, HOLY_GOLD);
      rect(10, 18, 22, 19, HOLY_GOLD); rect(15, 18, 17, 19, AMETHYST); px(16, 18, AMETHYST_HI);
      rect(4, 20, 28, 22, [86, 58, 134]); line(5, 20, 27, 20, [132, 98, 188]); line(6, 23, 26, 23, [52, 32, 84]);
    } else if (item.slot === 'chest') {
      line(16, 13, 16, 27, HOLY_GOLD); px(16, 14, AMETHYST); px(16, 15, AMETHYST_HI);
      rect(6, 26, 26, 27, HOLY_GOLD); px(10, 24, HOLY_GOLD_HI); px(22, 24, HOLY_GOLD_HI);
    } else if (item.slot === 'weapon') {
      // golden astral star-ring staff + glowing amethyst orb!
      clear();
      line(15, 13, 15, 28, WOOD.main); line(16, 13, 16, 28, WOOD.dark);
      for (let y = 4; y <= 14; y++) for (let x = 10; x <= 21; x++) {
        const d = Math.hypot(x - 15.5, y - 9);
        if (d >= 3.6 && d <= 5.2) px(x, y, y < 8 ? HOLY_GOLD_HI : HOLY_GOLD);
        else if (d <= 2.6) px(x, y, d < 1.2 ? AMETHYST_HI : AMETHYST);
      }
      px(14, 7, [255, 255, 255]); px(15, 3, HOLY_GOLD_HI); px(16, 3, HOLY_GOLD_HI);
    }
  } else if (item.classId === 'priest') {
    if (item.slot === 'helm') {
      // floating golden angelic halo + sapphire tiara + flowing ivory sanctuary veil!
      clear();
      for (let x = 9; x <= 22; x++) {
        px(x, 6, HOLY_GOLD_HI); px(x, 9, HOLY_GOLD);
      }
      px(8, 7, HOLY_GOLD); px(8, 8, HOLY_GOLD); px(23, 7, HOLY_GOLD); px(23, 8, HOLY_GOLD);
      rect(10, 12, 21, 15, HOLY_GOLD); rect(14, 13, 17, 15, SKY); px(15, 13, SKY_HI);
      for (let y = 14; y <= 26; y++) for (let x = 6; x <= 11; x++) px(x, y, x < 9 ? IVORY : IVORY_SH);
      rect(6, 25, 11, 26, HOLY_GOLD);
    } else if (item.slot === 'chest') {
      rect(15, 9, 17, 26, HOLY_GOLD); rect(11, 13, 21, 15, HOLY_GOLD); px(16, 14, HOLY_GOLD_HI);
      rect(7, 24, 25, 25, SKY); rect(6, 26, 26, 27, HOLY_GOLD);
    } else if (item.slot === 'weapon') {
      // winged sun-cross holy crozier!
      clear();
      line(15, 14, 15, 28, IVORY); line(16, 14, 16, 28, IVORY_SH);
      rect(14, 4, 17, 15, HOLY_GOLD); rect(10, 8, 21, 11, HOLY_GOLD);
      rect(15, 8, 16, 11, SKY); px(15, 9, [255, 255, 255]);
      line(9, 9, 5, 5, IVORY); line(10, 10, 6, 7, [255, 255, 255]);
      line(22, 9, 26, 5, IVORY); line(21, 10, 25, 7, [255, 255, 255]);
    }
  } else if (item.classId === 'berserker') {
    if (item.slot === 'helm') {
      // bold sculpted dark-iron horned Viking war-crown + curved ivory beast horns + crimson brow gem!
      clear();
      line(8, 15, 4, 6, IVORY); line(9, 15, 5, 6, [255, 255, 255]); line(10, 15, 6, 8, IVORY_SH);
      line(23, 15, 27, 6, IVORY); line(22, 15, 26, 6, [255, 255, 255]); line(21, 15, 25, 8, IVORY_SH);
      rect(8, 15, 23, 20, OBSIDIAN.main); line(9, 16, 22, 16, STEEL.light);
      rect(15, 21, 16, 23, OBSIDIAN.dark);
      rect(14, 16, 17, 19, CRIMSON); px(15, 17, CRIMSON_HI);
      line(23, 18, 28, 23, CRIMSON); line(24, 18, 29, 21, CRIMSON_LO);
    } else if (item.slot === 'chest') {
      // dark-iron battle harness + fluffy ivory wolf-pelt shoulders + crimson rage sash!
      clear();
      rect(9, 10, 22, 23, OBSIDIAN.main);
      rect(5, 8, 11, 14, IVORY); rect(20, 8, 26, 14, IVORY);
      line(6, 7, 7, 4, STEEL.light); line(25, 7, 24, 4, STEEL.light);
      line(10, 11, 21, 20, LEATHER.light); line(21, 11, 10, 20, LEATHER.light);
      rect(9, 20, 22, 23, CRIMSON); rect(14, 20, 17, 23, HOLY_GOLD);
    } else if (item.slot === 'weapon') {
      // gigantic notched Crimson-Fang Buster Greatsword!
      clear();
      for (let d = 0; d <= 16; d++) {
        const x = 9 + d, y = 22 - d;
        rect(x - 1, y - 2, x + 2, y + 1, OBSIDIAN.light);
      }
      for (let d = 1; d <= 15; d++) {
        const x = 9 + d, y = 22 - d;
        px(x, y, CRIMSON); px(x + 1, y - 1, CRIMSON_HI);
      }
      px(26, 5, [255, 255, 255]);
      line(5, 19, 14, 28, OBSIDIAN.dark); line(6, 18, 15, 27, STEEL.light);
      line(8, 24, 4, 28, CRIMSON); px(4, 28, CRIMSON_HI);
    }
  } else if (item.classId === 'assassin') {
    if (item.slot === 'helm') {
      // shinobi forehead steel plate (額當) + obsidian face mask + crimson scarf tails!
      clear();
      rect(7, 8, 24, 13, OBSIDIAN.main); rect(11, 9, 20, 12, STEEL.light); px(14, 10, [255, 255, 255]);
      rect(9, 17, 22, 23, OBSIDIAN.dark); line(10, 18, 21, 18, OBSIDIAN.main);
      rect(10, 23, 21, 25, CRIMSON); line(22, 23, 28, 26, CRIMSON); line(23, 24, 27, 28, CRIMSON_LO);
    } else if (item.slot === 'chest') {
      // obsidian stealth vest + bold crimson ninja scarf collar + silver kunai chest straps!
      rect(9, 8, 23, 12, CRIMSON); line(10, 9, 22, 9, CRIMSON_HI);
      line(12, 13, 19, 19, STEEL.light); line(19, 13, 12, 19, STEEL.light);
      rect(10, 20, 22, 22, CRIMSON);
    } else if (item.slot === 'weapon') {
      // curved obsidian-emerald Shadow Kunai + crimson ring tassel!
      clear();
      for (let d = 0; d <= 14; d++) {
        const x = 11 + d, y = 20 - d;
        px(x - 1, y - 1, OBSIDIAN.light); px(x, y, EMERALD); px(x + 1, y, EMERALD_HI);
      }
      px(26, 5, [255, 255, 255]);
      line(9, 18, 14, 23, STEEL.light);
      line(11, 20, 5, 26, OBSIDIAN.light);
      line(5, 26, 3, 24, CRIMSON); line(5, 27, 4, 29, CRIMSON_HI);
    }
  }
}

// ---------- per-item render
function uniqueize(ctx, item, pal) {
  const { rgba, px } = ctx;
  // Remap generic steel/leather/wood tones into the set's metallic/accent theme and add subtle rarity corner glints
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    if (rgba[i + 3] === 0) continue;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (r === STEEL.light[0] && g === STEEL.light[1] && b === STEEL.light[2]) { rgba[i] = pal.light[0]; rgba[i + 1] = pal.light[1]; rgba[i + 2] = pal.light[2]; }
    else if (r === STEEL.main[0] && g === STEEL.main[1] && b === STEEL.main[2]) { rgba[i] = pal.main[0]; rgba[i + 1] = pal.main[1]; rgba[i + 2] = pal.main[2]; }
    else if (r === STEEL.dark[0] && g === STEEL.dark[1] && b === STEEL.dark[2]) { rgba[i] = pal.dark[0]; rgba[i + 1] = pal.dark[1]; rgba[i + 2] = pal.dark[2]; }
    else if (r === GOLD[0] && g === GOLD[1] && b === GOLD[2]) { rgba[i] = pal.trim[0]; rgba[i + 1] = pal.trim[1]; rgba[i + 2] = pal.trim[2]; }
  }
  // Subtle magical sparkle for heroic/legendary/mythic items
  if (item.rarity === 'heroic' || item.rarity === 'legendary' || item.rarity === 'mythic') {
    const g = pal.glow || pal.trim;
    px(5, 5, g); px(4, 5, pal.light); px(6, 5, pal.light); px(5, 4, pal.light); px(5, 6, pal.light);
    if (item.rarity === 'legendary' || item.rarity === 'mythic') {
      px(26, 25, g); px(25, 25, pal.light); px(27, 25, pal.light); px(26, 24, pal.light); px(26, 26, pal.light);
    }
    if (item.rarity === 'mythic') {
      px(26, 5, g); px(25, 5, [255, 255, 255]); px(27, 5, pal.trim); px(26, 4, pal.trim); px(26, 6, pal.trim);
    }
  }
}

function render(item) {
  const ctx = makeCtx();
  const uniquePal = item.tier === 'unique' ? (UNIQUE_SET_COLORS[item.setId] || UNIQUE_SET_COLORS[item.craftSeries] || UNIQUE_SET_COLORS[item.id] || (item.iconic && UNIQUE_SET_COLORS._iconic) || (item.classId && UNIQUE_SET_COLORS['_cls_' + item.classId]) || UNIQUE_SET_COLORS['_' + item.rarity] || CLASS_COLORS.craft) : null;
  const col = uniquePal || CLASS_COLORS[item.classId] || CLASS_COLORS.craft;
  const look = baseLook(item.look || {});
  if (item.slot === 'weapon') weapon(ctx, look, col, item);
  else if (item.slot === 'helm') helm(ctx, look, col, item);
  else if (item.slot === 'chest') chest(ctx, look, col, item);
  else if (item.slot === 'belt') belt(ctx, look, col, item);
  else if (item.slot === 'legs') legs(ctx, look, col);
  else if (item.slot === 'boots') boots(ctx, look, col);
  else if (item.slot === 'gloves') gloves(ctx, look, col);
  const isPaladinAnime = item.classId === 'paladin' && item.tier === 'starter' && ['helm', 'chest', 'weapon', 'legs', 'boots'].includes(item.slot);
  const isStarterAnime = item.tier === 'starter' && ['archer', 'sorcerer', 'priest', 'berserker', 'assassin'].includes(item.classId) && ['helm', 'chest', 'weapon'].includes(item.slot);
  if (item.tier === 'craft') craftize(ctx, item, look);
  else if (uniquePal) uniqueize(ctx, item, uniquePal);
  else if (isPaladinAnime) paladinize(ctx, item);
  else if (isStarterAnime) starterAnimeize(ctx, item);
  // 1px ink outline on the outer alpha edge. Vendor icons ink their own edge pixels; anime icons
  // ink the ring just outside instead, so 1-2px wings / blades / strings keep their colours crisp.
  const { rgba } = ctx;
  const op = (x, y) => x >= 0 && y >= 0 && x < S && y < S && rgba[(y * S + x) * 4 + 3] > 0;
  const adds = [];
  if (item.tier === 'craft' || isPaladinAnime || isStarterAnime) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      if (!op(x, y) && (op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1))) adds.push([x, y]);
    }
  } else for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (!op(x, y)) continue;
    const i = (y * S + x) * 4;
    const isInk = rgba[i] < 40 && rgba[i + 1] < 32 && rgba[i + 2] < 44;
    if (!isInk && (!op(x - 1, y) || !op(x + 1, y) || !op(x, y - 1) || !op(x, y + 1))) adds.push([x, y]);
  }
  for (const [x, y] of adds) {
    const i = (y * S + x) * 4;
    rgba[i] = INK[0]; rgba[i + 1] = INK[1]; rgba[i + 2] = INK[2]; rgba[i + 3] = 255;
  }
  return rgba;
}

const check = process.argv.includes('--check');
if (!check) fs.mkdirSync(OUT, { recursive: true });
let n = 0, missing = [], bad = [];
for (const id of Object.keys(EQUIPMENT)) {
  const file = path.join(OUT, `${id}.png`);
  if (check) {
    if (!fs.existsSync(file)) { missing.push(id); continue; }
    const st = fs.statSync(file);
    if (st.size < 80) bad.push(id);
    n++;
    continue;
  }
  fs.writeFileSync(file, encodeRgba(S, S, render(EQUIPMENT[id])));
  n++;
}
if (check) {
  console.log(`gear-icons: ${n}/${Object.keys(EQUIPMENT).length} icons present`);
  if (missing.length) { console.log('missing:', missing.join(',')); process.exit(1); }
  if (bad.length) { console.log('suspiciously small:', bad.join(',')); process.exit(1); }
  console.log('gear-icons: PASS');
} else {
  console.log(`wrote ${n} icons to assets/gear-icons/ (32x32)`);
}
