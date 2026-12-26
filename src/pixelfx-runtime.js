// Live procedural pixelfx runtime for Mistvale (Phase 2A+).
// Mirrors sprites.html#playground: CQ FX look single-pass repaint (compositeCq),
// dirty-rect blitBox rendering, dual back/front layering, real unit actor silhouettes,
// directional ahead-offset compensation, and 3-tier priority capping.
import { core, CQ_LOOK, compositeCq, LIVE_FX_MODS } from './pixelfx/registry.js';
import { PIXEL_FIRE } from './pixelfx-local/fire-spells.js';

export const ISO_PX = 21 / 67;   // 1 pixelfx art px = 21/67 Mistvale world units (67px hero = 21u)
export const LIVE_FX_IDS = Object.freeze(Object.keys(LIVE_FX_MODS));

// Per-effect scale tune so thin slashes/sparks read crisply on bright grass/snow while big AoEs stay balanced.
const LIVE_TUNE = Object.freeze({
  'impacts/hit-spark-iso': 1.55,
  'impacts/blade-hit-iso': 1.6,
  'impacts/void-hit-iso': 1.45,
  'impacts/nature-hit-iso': 1.45,
  'impacts/finisher-crash-iso': 1.15,
  'impacts/ground-slam-iso': 1.1,
  'melee/sword-slash-iso': 1.45,
  'melee/whirlwind-iso': 1.35,
  'melee/heavy-cleave-iso': 1.4,
  'melee/thrust-iso': 1.45,
  'melee/claw-swipe-iso': 1.45,
  'melee/double-slash-iso': 1.45,
  'melee/uppercut-iso': 1.45,
  'melee/dagger-flurry-iso': 1.5,
  'melee/spear-sweep-iso': 1.4,
  'melee/whip-crack-iso': 1.35,
  'melee/hammer-smash-iso': 1.25,
  'melee/scythe-reap-iso': 1.4,
  'ice/ice-spikes-iso': 1.15,
  'nature/earth-spike-iso': 1.15,
  'nature/leaf-storm-iso': 1.25,
  'nature/tornado-iso': 1.15,
  'scifi/warp-iso': 1.15,
  'holy/divine-shield-iso': 1.15,
  'holy/heal-aoe-iso': 1.15,
  'holy/holy-pillar-iso': 1.15,
  'holy/smite-iso': 1.35,
  'holy/resurrection-iso': 1.2,
  'arcane/magic-circle-cast-iso': 1.15,
  'fire/cinder-cyclone-iso': 1.05,
  'spawn/soul-rise-iso': 1.3,
  // Mistvale-local modules (src/pixelfx-local)
  'holy/divine-shield-aura-iso': 1.15,      // same size as the one-shot divine shield
  'nature/thorn-aegis-iso': 1.15,
  'nature/thorn-aegis-burst-iso': 1.25,
  'melee/judgment-hammer-iso': 2.5,         // 審判巨錘:hammer-smash 的 1.25 × 2(2026-11-23 使用者:「特效整體大小放大一倍」)
  'melee/holy-arc-iso': 1.4,
  'melee/iron-sweep-iso': 1.4,
  'melee/steel-arc-iso': 1.4,               // 同 holy-arc(同一個模組換色)
});

// One world unit across the floor is this many effect px at tune 1 (|worldToFxRel(1, 0)|): used to turn a skill's
// radius (world units) into a module's `reach` (px) so the drawn area IS the hit area.
export const FX_PX_PER_WORLD = 9 * Math.SQRT2 / ISO_PX;
export function worldToFxPx(d, tune = 1) {
  return d * FX_PX_PER_WORLD / (tune || 1);
}

export function liveTuneOf(fxId) {
  return LIVE_TUNE[fxId] || 1;
}

// Convert a Mistvale world delta (dx, dz) to pixelfx 2:1 floor space (fx, fz, aim, dir).
// Mistvale iso: ix = (dx - dz) * 9, iy = (dx + dz) * 4.5. Pixelfx floor projects (fx, fz) -> (fx, fz * 0.5).
// Dividing by (ISO_PX * tune) guarantees screen-pixel exact target/warp alignment at any tune!
export function worldToFxRel(dx, dz, tune = 1) {
  const k = 9 / (ISO_PX * (tune || 1));
  const x = (dx - dz) * k;
  const z = (dx + dz) * k;
  const aim = (dx === 0 && dz === 0) ? 0 : Math.atan2(z, x);
  const dir = ((Math.round(aim / (Math.PI / 4)) % 8) + 8) % 8;
  return { x, z, aim, dir };
}

// Built-in forward floor offset (art px along `aim`) for target-anchored effects whose module places
// the impact ADV/REACH px ahead of its own origin. Shifting the blit origin backward by this amount
// lands the visual impact dead-center on the target at ANY cast range!
const AHEAD_PX = Object.freeze({
  'melee/judgment-hammer-iso': 24,   // the hammer head lands REACH (24 px) ahead of its origin → land it on the target
  'nature/boulder-iso': 92,
  'shadow/life-steal-iso': 64,
  'shadow/dark-explosion-iso': 54,
  'shadow/soul-drain-iso': 52,
  'shadow/shadow-flames-iso': 50,
  'shadow/eclipse-iso': 30,
  'shadow/black-hole-iso': 26,
  'shadow/void-orb-iso': 21,
  'shadow/hex-sigil-iso': 18,
  'shadow/grasping-hands-iso': 18,
  'shadow/shadow-tendrils-iso': 18,
  'shadow/necro-skulls-iso': 15,
});

// Effects whose art always lashes to +x regardless of o.aim; mirror horizontally when aiming left.
// (nature/vine-whip-iso now natively mirrors via SX in both 2D and 3D terrain modes.)
const FLIP_BY_AIM = new Set();

// Valid humanoid fallback silhouette (18x34, feet at (0,0)) so actor-based FX never crash or collapse to floor.
const DEFAULT_ACTOR = (() => {
  const w = 18, h = 34;
  const data = new Uint8Array(w * h);
  const pixels = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const head = Math.hypot((x - w / 2 + 0.5) / 5.2, (y - 7) / 6.2) <= 1;
      const torso = Math.hypot((x - w / 2 + 0.5) / 6.8, (y - 22) / 12.2) <= 1 && y >= 11;
      if (head || torso) {
        data[y * w + x] = 1;
        pixels[y * w + x] = 0xff78869a;
      }
    }
  }
  return Object.freeze({ x: -Math.round(w / 2), y: -h, w, h, mask: Object.freeze({ w, h, data }), pixels });
})();

const LOOK_FULL = Object.freeze({ ...CQ_LOOK, block: 1 });
const LOOK_FAST = Object.freeze({ ...CQ_LOOK, block: 1, clean: 0 });
const LOOK_RAW  = Object.freeze({ style: false });

// Effects whose pixelfx source expects an actor silhouette (mask + pixels, feet at origin).
const NEEDS_ACTOR = new Set([
  'scifi/warp-iso', 'ice/freeze-iso', 'holy/divine-shield-iso', 'holy/holy-pillar-iso', 'holy/smite-iso',
  'holy/resurrection-iso', 'spawn/soul-rise-iso', 'lightning/charge-up-iso', 'nature/healing-bloom-iso',
  'nature/leaf-storm-iso', 'nature/root-snare-iso', 'holy/divine-shield-aura-iso', 'nature/thorn-aegis-iso',
  'status/bleeding', 'status/burning', 'status/charmed', 'status/confused', 'status/cursed',
  'status/frozen', 'status/petrified', 'status/poisoned', 'status/sleep', 'status/slowed', 'status/stunned',
]);

// Looping effects get an explicit fade-out duration when cast as one-shot skills.
const DEFAULT_LIFE = Object.freeze({
  'nature/leaf-storm-iso': 2.2,
  'nature/poison-cloud-iso': 3.8,
  'nature/tornado-iso': 2.0,
  'nature/toxic-puddle-iso': 3.8,
  'scifi/force-field-iso': 3.6,
});

// 3D 地形貼合特效組態（全數 87 個註冊技能與狀態）：底層走延遲地形貼花(floor-decal)，直立/空中層走逐像素深度圖(air-3d)並預留斜坡高度留白，以 60 FPS 繪製
const TERRAIN_3D_FX = Object.freeze({
  // Impacts (6)
  'impacts/hit-spark-iso':         { padL: 16, padR: 16, padT: 24, padB: 68,  depthTol: 0.85 },
  'impacts/blade-hit-iso':         { padL: 16, padR: 16, padT: 24, padB: 68,  depthTol: 0.85 },
  'impacts/finisher-crash-iso':    { padL: 24, padR: 24, padT: 24, padB: 88,  depthTol: 0.90 },
  'impacts/void-hit-iso':          { padL: 16, padR: 16, padT: 24, padB: 68,  depthTol: 0.85 },
  'impacts/nature-hit-iso':        { padL: 16, padR: 16, padT: 24, padB: 68,  depthTol: 0.85 },
  'impacts/ground-slam-iso':       { padL: 28, padR: 28, padT: 24, padB: 108, depthTol: 1.00 },
  // Melee (12) + Mistvale-local melee (4)
  'melee/sword-slash-iso':         { padL: 20, padR: 20, padT: 24, padB: 80,  depthTol: 0.85 },
  'melee/whirlwind-iso':           { padL: 20, padR: 20, padT: 24, padB: 80,  depthTol: 0.85 },
  'melee/heavy-cleave-iso':        { padL: 24, padR: 24, padT: 24, padB: 92,  depthTol: 0.95 },
  'melee/thrust-iso':              { padL: 20, padR: 20, padT: 24, padB: 80,  depthTol: 0.85 },
  'melee/claw-swipe-iso':          { padL: 20, padR: 20, padT: 24, padB: 80,  depthTol: 0.85 },
  'melee/double-slash-iso':        { padL: 20, padR: 20, padT: 24, padB: 80,  depthTol: 0.85 },
  'melee/uppercut-iso':            { padL: 20, padR: 20, padT: 24, padB: 80,  depthTol: 0.85 },
  'melee/dagger-flurry-iso':       { padL: 20, padR: 20, padT: 24, padB: 80,  depthTol: 0.85 },
  'melee/spear-sweep-iso':         { padL: 20, padR: 20, padT: 24, padB: 80,  depthTol: 0.85 },
  'melee/whip-crack-iso':          { padL: 20, padR: 20, padT: 24, padB: 80,  depthTol: 0.85 },
  'melee/hammer-smash-iso':        { padL: 24, padR: 24, padT: 24, padB: 92,  depthTol: 0.95 },
  'melee/scythe-reap-iso':         { padL: 24, padR: 24, padT: 24, padB: 92,  depthTol: 0.95 },
  'melee/judgment-hammer-iso':     { padL: 28, padR: 28, padT: 24, padB: 104, depthTol: 1.00 },
  'melee/holy-arc-iso':            { padL: 24, padR: 24, padT: 28, padB: 88,  depthTol: 0.90 },
  'melee/iron-sweep-iso':          { padL: 24, padR: 24, padT: 28, padB: 88,  depthTol: 0.90 },
  'melee/steel-arc-iso':           { padL: 24, padR: 24, padT: 28, padB: 88,  depthTol: 0.90 },
  // Explosions & Fire (5)
  'explosions/ground-blast':       { padL: 20, padR: 20, padT: 24, padB: 84,  depthTol: 0.90 },
  'fire/cinder-cyclone-iso':       { padL: 34, padR: 34, padT: 12, padB: 128, depthTol: 1.05, fallbackPartB: 'floor', fallbackPartF: 'air' },
  'fire/fire-ring-iso':            { padL: 24, padR: 24, padT: 32, padB: 92,  depthTol: 0.90 },
  'fire/meteor-iso':               { padL: 28, padR: 28, padT: 24, padB: 104, depthTol: 1.05 },
  'explosions/nuke-iso':           { padL: 28, padR: 28, padT: 16, padB: 108, depthTol: 1.15 },
  // Ice (5)
  'ice/blizzard-vortex-iso':       { padL: 34, padR: 34, padT: 16, padB: 120, depthTol: 1.05 },
  'ice/freeze-iso':                { padL: 20, padR: 20, padT: 28, padB: 84,  depthTol: 0.85 },
  'ice/frost-nova-iso':            { padL: 24, padR: 24, padT: 32, padB: 92,  depthTol: 0.85 },
  'ice/ice-spikes-iso':            { padL: 24, padR: 24, padT: 48, padB: 108, depthTol: 0.90 },
  'ice/icicle-fall-iso':           { padL: 16, padR: 16, padT: 20, padB: 68,  depthTol: 0.85 },
  // Lightning (3)
  'lightning/chain-lightning-iso': { padL: 28, padR: 28, padT: 28, padB: 108, depthTol: 0.95 },
  'lightning/lightning-strike-iso':{ padL: 24, padR: 24, padT: 24, padB: 104, depthTol: 0.95 },
  'lightning/charge-up-iso':       { padL: 20, padR: 20, padT: 24, padB: 80,  depthTol: 0.85 },
  // Projectiles, Arcane & Sci-Fi (8)
  'projectiles/magic-missile-iso': { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.90 },
  'arcane/arcane-missiles-iso':    { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.90 },
  'scifi/force-field-iso':         { padL: 24, padR: 24, padT: 24, padB: 88,  depthTol: 0.90 },
  'arcane/magic-circle-cast-iso':  { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'arcane/star-fall-iso':          { padL: 28, padR: 28, padT: 24, padB: 108, depthTol: 1.00 },
  'arcane/time-stop-iso':          { padL: 28, padR: 28, padT: 24, padB: 108, depthTol: 1.00 },
  'arcane/mana-burst-iso':         { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'scifi/warp-iso':                { padL: 24, padR: 24, padT: 24, padB: 88,  depthTol: 0.90 },
  // Holy & Spawn (7)
  'holy/heal-aoe-iso':             { padL: 24, padR: 24, padT: 28, padB: 92,  depthTol: 0.90 },
  'holy/divine-shield-iso':        { padL: 24, padR: 24, padT: 28, padB: 92,  depthTol: 0.90 },
  'holy/divine-shield-aura-iso':   { padL: 24, padR: 24, padT: 28, padB: 92,  depthTol: 0.90 },
  'holy/holy-pillar-iso':          { padL: 28, padR: 28, padT: 24, padB: 104, depthTol: 0.95 },
  'holy/smite-iso':                { padL: 28, padR: 28, padT: 24, padB: 104, depthTol: 0.95 },
  'holy/resurrection-iso':         { padL: 28, padR: 28, padT: 24, padB: 104, depthTol: 0.95 },
  'spawn/soul-rise-iso':           { padL: 24, padR: 24, padT: 28, padB: 92,  depthTol: 0.90 },
  // Shadow (11)
  'shadow/black-hole-iso':         { padL: 28, padR: 28, padT: 28, padB: 108, depthTol: 1.00 },
  'shadow/void-orb-iso':           { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'shadow/eclipse-iso':            { padL: 28, padR: 28, padT: 28, padB: 108, depthTol: 1.00 },
  'shadow/dark-explosion-iso':     { padL: 28, padR: 28, padT: 28, padB: 108, depthTol: 1.00 },
  'shadow/shadow-flames-iso':      { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'shadow/soul-drain-iso':         { padL: 28, padR: 28, padT: 28, padB: 108, depthTol: 1.00 },
  'shadow/life-steal-iso':         { padL: 28, padR: 28, padT: 28, padB: 108, depthTol: 1.00 },
  'shadow/hex-sigil-iso':          { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'shadow/grasping-hands-iso':     { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'shadow/shadow-tendrils-iso':    { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'shadow/necro-skulls-iso':       { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  // Nature (13) + Mistvale-local nature (2)
  'nature/acid-splash-iso':        { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'nature/boulder-iso':            { padL: 28, padR: 28, padT: 28, padB: 108, depthTol: 1.00 },
  'nature/earth-spike-iso':        { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'nature/healing-bloom-iso':      { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'nature/leaf-storm-iso':         { padL: 28, padR: 28, padT: 28, padB: 108, depthTol: 1.00 },
  'nature/poison-cloud-iso':       { padL: 28, padR: 28, padT: 28, padB: 108, depthTol: 1.00 },
  'nature/quake-iso':              { padL: 28, padR: 28, padT: 28, padB: 108, depthTol: 1.00 },
  'nature/root-snare-iso':         { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'nature/spore-burst-iso':        { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'nature/thorns-iso':             { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'nature/tornado-iso':            { padL: 28, padR: 28, padT: 28, padB: 108, depthTol: 1.00 },
  'nature/toxic-puddle-iso':       { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'nature/vine-whip-iso':          { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'nature/thorn-aegis-iso':        { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  'nature/thorn-aegis-burst-iso':  { padL: 24, padR: 24, padT: 28, padB: 96,  depthTol: 0.95 },
  // Status (11)
  'status/bleeding':               { padL: 16, padR: 16, padT: 24, padB: 56,  depthTol: 0.90 },
  'status/burning':                { padL: 16, padR: 16, padT: 24, padB: 56,  depthTol: 0.90 },
  'status/charmed':                { padL: 16, padR: 16, padT: 24, padB: 56,  depthTol: 0.90, airOnly: true },
  'status/confused':               { padL: 16, padR: 16, padT: 24, padB: 56,  depthTol: 0.90, airOnly: true },
  'status/cursed':                 { padL: 16, padR: 16, padT: 24, padB: 56,  depthTol: 0.90 },
  'status/frozen':                 { padL: 16, padR: 16, padT: 24, padB: 56,  depthTol: 0.90 },
  'status/petrified':              { padL: 16, padR: 16, padT: 24, padB: 56,  depthTol: 0.90, airOnly: true },
  'status/poisoned':               { padL: 16, padR: 16, padT: 24, padB: 56,  depthTol: 0.90 },
  'status/sleep':                  { padL: 16, padR: 16, padT: 24, padB: 56,  depthTol: 0.90, airOnly: true },
  'status/slowed':                 { padL: 16, padR: 16, padT: 24, padB: 56,  depthTol: 0.90 },
  'status/stunned':                { padL: 16, padR: 16, padT: 24, padB: 56,  depthTol: 0.90, airOnly: true },
});

function padRect(bb, w, h, pad = 1) {
  if (!bb) return null;
  return {
    x0: Math.max(0, (bb.x0 | 0) - pad),
    y0: Math.max(0, (bb.y0 | 0) - pad),
    x1: Math.min(w - 1, (bb.x1 | 0) + pad),
    y1: Math.min(h - 1, (bb.y1 | 0) + pad),
  };
}

function dirtyUnion(a, b, w, h) {
  if (!a && !b) return null;
  if (!a) return padRect(b, w, h, 1);
  if (!b) return padRect(a, w, h, 1);
  return {
    x0: Math.max(0, Math.min(a.x0, b.x0) - 1),
    y0: Math.max(0, Math.min(a.y0, b.y0) - 1),
    x1: Math.min(w - 1, Math.max(a.x1, b.x1) + 1),
    y1: Math.min(h - 1, Math.max(a.y1, b.y1) + 1),
  };
}

// 預先在 JS 端只對有效區域做 premultiply alpha，讓 WebGL2 直接以 UNPACK_PREMULTIPLY_ALPHA_WEBGL=false 上傳局部 Uint8Array（避開 Safari/Canvas2D 同步停頓）
function premultiplyRect(out, w, bb) {
  if (!bb) return;
  for (let y = bb.y0; y <= bb.y1; y++) {
    let j = (y * w + bb.x0) * 4;
    const jEnd = (y * w + bb.x1 + 1) * 4;
    for (; j < jEnd; j += 4) {
      const a = out[j + 3];
      if (a === 255) continue;
      if (a === 0) { out[j] = out[j + 1] = out[j + 2] = 0; continue; }
      out[j] = ((out[j] * a + 127) / 255) | 0;
      out[j + 1] = ((out[j + 1] * a + 127) / 255) | 0;
      out[j + 2] = ((out[j + 2] * a + 127) / 255) | 0;
    }
  }
}

export function hasLiveFx(id) {
  return !!LIVE_FX_MODS[id];
}

// Per-class basic-attack VFX replacing the removed static sprite smears.
// Melee classes use full-360° 3D-sorted blade crescent arcs (melee/steel-arc-iso & melee/holy-arc-iso);
// Sorcerer & Priest use homing 3D magic orbs (projectiles/magic-missile-iso).
const CRAFT_CYAN_ARC_PAL = Object.freeze(['#0c224c', '#14488c', '#1c80cc', '#2eb8f0', '#6ce0ff', '#b4f4ff', '#e8fdff', '#ffffff']);
const CRAFT_CYAN_STREAK = Object.freeze(['#10306e', '#1478d4', '#2ee0ff', '#b4f4ff']);
const CRAFT_CYAN_ORB_PAL = Object.freeze(['#081632', '#10306e', '#145ea8', '#1c9ae0', '#2ee0ff', '#8ff4ff', '#e0fdff', '#ffffff']);
const CRAFT_SILVER_ORB_PAL = Object.freeze(['#10203a', '#1e3c68', '#3c6ca8', '#6ca8dc', '#9cd4f4', '#ccf0ff', '#eefaff', '#ffffff']);

const BASIC_ATTACK_FX = Object.freeze({
  berserker: Object.freeze({
    fxId: 'melee/steel-arc-iso',
    scale: 1.0,
    critScale: 1.15,
    reach: 44,
    critReach: 50,
    span: 155,
    critSpan: 170,
    life: 0.52,
    palette: Object.freeze(['#2a1416', '#5a1e1a', '#a8301e', '#e0482a', '#ff7a3c', '#e8ecf2', '#f6f8fc', '#ffffff']),
    streak: Object.freeze(['#4a1a16', '#a8301e', '#ff7a3c', '#ffd0a0']),
    shed: 'spark',
    craftPalette: CRAFT_CYAN_ARC_PAL,
    craftStreak: CRAFT_CYAN_STREAK,
  }),
  paladin: Object.freeze({
    fxId: 'melee/holy-arc-iso',
    scale: 1.0,
    critScale: 1.15,
    reach: 44,
    critReach: 50,
    span: 155,
    critSpan: 170,
    life: 0.52,
    palette: Object.freeze(['#4a2408', '#7a3e10', '#b86818', '#e09a24', '#f6c844', '#ffe680', '#fff7cc', '#ffffff']),
    streak: Object.freeze(['#7a3a2c', '#c4652e', '#ffd25e', '#fff0a0']),
    shed: 'star',
    // Keep the starsteel rim, with gold in the blade and its floor trail.
    craftPalette: Object.freeze(['#192537', '#584128', '#8a632b', '#c6903e', '#e3a954', '#ffdb89', '#ddf5ff', '#ffffff']),
    craftStreak: Object.freeze(['#463460', '#a77336', '#ffca68', '#fff0ba']),
  }),
  assassin: Object.freeze({
    fxId: 'melee/steel-arc-iso',
    scale: 0.92,
    critScale: 1.08,
    reach: 36,
    critReach: 42,
    span: 130,
    critSpan: 150,
    life: 0.45,
    palette: Object.freeze(['#0c1824', '#163042', '#1e5e56', '#2ea47a', '#5ce0a4', '#a8f8d0', '#e4fff2', '#ffffff']),
    streak: Object.freeze(['#12302e', '#1e6e58', '#4ad49a', '#c8ffe6']),
    shed: 'spark',
    craftPalette: Object.freeze(['#10263b', '#144951', '#237267', '#37a886', '#58d1a3', '#91ecc2', '#dffaff', '#ffffff']),
    craftStreak: Object.freeze(['#16355a', '#2a7c75', '#61dfae', '#d5fff0']),
  }),
  sorcerer: Object.freeze({
    fxId: 'projectiles/magic-missile-iso',
    projectile: true,
    scale: 0.92,
    critScale: 1.08,
    palette: Object.freeze(['#140a26', '#2b1252', '#481c88', '#6b2cc0', '#9a48ec', '#c684ff', '#ecc8ff', '#ffffff']),
    craftPalette: CRAFT_CYAN_ORB_PAL,
  }),
  priest: Object.freeze({
    fxId: 'projectiles/magic-missile-iso',
    projectile: true,
    scale: 0.92,
    critScale: 1.08,
    palette: Object.freeze(['#2c1406', '#5c2e0c', '#985816', '#d08a22', '#f2be44', '#ffe480', '#fff7d4', '#ffffff']),
    craftPalette: CRAFT_SILVER_ORB_PAL,
  }),
  warrior: Object.freeze({
    fxId: 'melee/steel-arc-iso', scale: 1.0, critScale: 1.15, reach: 42, critReach: 48, span: 150, critSpan: 165, life: 0.5,
    palette: Object.freeze(['#0b1420', '#16273a', '#26405c', '#3e6084', '#648cb4', '#9cc0e0', '#d8ecfa', '#ffffff']),
    streak: Object.freeze(['#16273a', '#365a80', '#7aa8d0', '#dcefff']),
    shed: 'spark',
    craftPalette: CRAFT_CYAN_ARC_PAL,
    craftStreak: CRAFT_CYAN_STREAK,
  }),
  darkknight: Object.freeze({
    fxId: 'melee/steel-arc-iso', scale: 1.0, critScale: 1.15, reach: 44, critReach: 50, span: 155, critSpan: 170, life: 0.52,
    palette: Object.freeze(['#140c18', '#281430', '#401f44', '#5a2a52', '#7a3a66', '#a65c76', '#e0a488', '#ffffff']),
    streak: Object.freeze(['#1e1024', '#402040', '#7a3a66', '#e0a488']),
    shed: 'spark',
    craftPalette: CRAFT_CYAN_ARC_PAL,
    craftStreak: CRAFT_CYAN_STREAK,
  }),
});

export function basicAttackFxSpec(cls, { craft = false, crit = false } = {}) {
  const cfg = BASIC_ATTACK_FX[cls];
  if (!cfg || !LIVE_FX_MODS[cfg.fxId]) return null;
  const fxOpts = {};
  const pal = craft && cfg.craftPalette ? cfg.craftPalette : cfg.palette;
  const stk = craft && cfg.craftStreak ? cfg.craftStreak : cfg.streak;
  if (pal) fxOpts.palette = pal;
  if (stk) fxOpts.streak = stk;
  if (cfg.shed) fxOpts.shed = cfg.shed;
  if (cfg.reach) fxOpts.reach = crit && cfg.critReach ? cfg.critReach : cfg.reach;
  if (cfg.span) fxOpts.span = crit && cfg.critSpan ? cfg.critSpan : cfg.span;
  return { fxId: cfg.fxId, projectile: !!cfg.projectile, life: cfg.life || 0, fxScale: crit ? cfg.critScale : cfg.scale, fxOpts };
}

// Per-species ranged monster projectile VFX (replaces legacy fx-mshots.png; syncs impact burst with landHits()).
const MONSTER_SHOT_PAL = Object.freeze({
  sprout: Object.freeze(['#0d2612', '#1e5224', '#388436', '#62b848', '#98df68', '#ccf49a', '#e8fcd0', '#ffffff']),
  shroom: Object.freeze(['#1e0a2c', '#421660', '#70269c', '#a23ed0', '#c86ef0', '#e4a6ff', '#f4d8ff', '#ffffff']),
  moss: Object.freeze(['#182210', '#344820', '#567032', '#7e9c46', '#a8c264', '#cde092', '#e8f2c4', '#ffffff']),
  snowman: Object.freeze(['#0e2240', '#1c4478', '#3474b4', '#5ca6dc', '#92d2f4', '#c6ecff', '#eaf8ff', '#ffffff']),
  kobold: Object.freeze(['#26180c', '#52341a', '#82562c', '#b47c42', '#dca664', '#f2cca0', '#fae6cc', '#ffffff']),
  cactus: Object.freeze(['#102814', '#225626', '#3c8c38', '#68c24e', '#9ee674', '#cef6a6', '#eafcd8', '#ffffff']),
  floraspirit: Object.freeze(['#2c0e22', '#642048', '#a03870', '#d46098', '#f490bc', '#fcc0dc', '#fee4f0', '#ffffff']),
});

export function monsterShotFxSpec(enemyType) {
  const fxId = 'projectiles/magic-missile-iso';
  if (!LIVE_FX_MODS[fxId]) return null;
  const palette = MONSTER_SHOT_PAL[enemyType] || MONSTER_SHOT_PAL.sprout;
  return { fxId, fxScale: 0.72, fxOpts: { palette } };
}

export function createLiveFxPool({ mobile = false, onDirty = null, onRelease = null, terrain = null } = {}) {
  const blasts = [];
  const statusAnchors = new Map();   // unitKey -> { b, fxId, seenTick, stamp, doneOnce }
  const buffAnchors = new Map();     // unitKey:buff -> { b, fxId, seenTick, stamp }  (effects that follow a unit for a buff's life)
  const BUFF_CAP = mobile ? 4 : 8;   // rank 3: never trimmed by the other caps; a new one is simply not spawned past this
  const BLAST_CAP = mobile ? 8 : 12;
  const SPARK_CAP = mobile ? 5 : 8;
  const STATUS_CAP = mobile ? 6 : 10;
  const MAIN_CAP = mobile ? 6 : 10;

  let frameParity = 0;
  let quality = mobile ? 1 : 0;   // 0=CQ full 60fps, 1=CQ fast 60fps, 2=CQ fast 60fps air / 30fps floor, 3=raw 30-45fps
  let slowStreak = 0;
  let fastStreak = 0;
  let lookOn = true;
  let drawnCount = 0;
  let rasterFloorCount = 0;
  let rasterAirCount = 0;
  let lastDraw = null;
  let lastCamSig = '';
  const seenIds = new Set();

  const rankOf = b => (b.rank ?? (b.spark ? 0 : b.isStatus ? 1 : 2));
  const dropAt = idx => {
    const rem = blasts.splice(idx, 1)[0];
    if (!rem) return null;
    if (rem.unitKey) {
      const entry = statusAnchors.get(rem.unitKey);
      if (entry && entry.b === rem) {
        if (!rem.loop) entry.b = null, entry.doneOnce = true;
        else statusAnchors.delete(rem.unitKey);
      }
    }
    if (rem.buffKey && buffAnchors.get(rem.buffKey)?.b === rem) buffAnchors.delete(rem.buffKey);
    if (onRelease) { onRelease(rem.cvB); onRelease(rem.cvF); }
    return rem;
  };

  function blit(fr, data) {
    if (fr.keepPalette || !lookOn || quality >= 3) return compositeCq(fr, data, LOOK_RAW);
    return compositeCq(fr, data, quality === 0 ? LOOK_FULL : LOOK_FAST);
  }

  function trim() {
    let sp = 0, st = 0;
    for (const b of blasts) { if (b.spark) sp++; else if (b.isStatus) st++; }
    while (sp > SPARK_CAP) {
      const i = blasts.findIndex(b => b.spark); if (i < 0) break;
      dropAt(i); sp--;
    }
    while (st > STATUS_CAP) {
      const i = blasts.findIndex(b => b.isStatus); if (i < 0) break;
      dropAt(i); st--;
    }
    while (blasts.filter(b => rankOf(b) < 3).length > BLAST_CAP + STATUS_CAP) {
      const i = blasts.findIndex(b => rankOf(b) < 2); if (i < 0) break;
      dropAt(i);
    }
    let mains = 0;
    for (const b of blasts) if (rankOf(b) === 2) mains++;
    while (mains > MAIN_CAP) {
      const i = blasts.findIndex(b => rankOf(b) === 2); if (i < 0) break;
      dropAt(i); mains--;
    }
  }

  function spawn(fxId, x, z, opts = {}) {
    if (typeof document === 'undefined') return null;
    const fire = PIXEL_FIRE[opts.fireKey];
    const mod = fire?.mod ?? LIVE_FX_MODS[fxId];
    const tune = fire ? FX_PX_PER_WORLD / fire.ppw : (LIVE_TUNE[fxId] || 1) * (opts.tune || 1);
    if (!mod?.meta) return null;
    const [w, h] = mod.meta.size, [ox, oy] = mod.meta.origin;
    const terrainCfg = TERRAIN_3D_FX[fxId] || null;
    // 3D 地形貼合特效需要額外上下左右留白，才能容納斜坡落差與高俯角下貼合地表的直立特效
    const wB = w, hB = h, oxB = ox, oyB = oy;
    const wF = terrainCfg ? w + terrainCfg.padL + terrainCfg.padR : w;
    const hF = terrainCfg ? h + terrainCfg.padT + terrainCfg.padB : h;
    const oxF = terrainCfg ? ox + terrainCfg.padL : ox;
    const oyF = terrainCfg ? oy + terrainCfg.padT : oy;
    const cvF = document.createElement('canvas'), cvB = document.createElement('canvas');
    cvB.width = wB; cvB.height = hB;
    cvF.width = wF; cvF.height = hF;
    const cF = cvF.getContext('2d'), cB = cvB.getContext('2d');
    if (!cF || !cB) return null;

    const actorObj = opts.actor || (NEEDS_ACTOR.has(fxId) ? DEFAULT_ACTOR : undefined);
    const fxOpts = {
      x: ox, y: oy,
      seed: opts.seed ?? (1 + (Math.abs(Math.round(x * 13 + z * 7)) % 11)),
      ...(actorObj ? { actor: actorObj } : {}),
      ...(opts.fxOpts || {}),
    };
    let fx;
    if (fire) {
      fxOpts.ppw = fire.ppw;
      fxOpts.light = fire.light ?? .4;
      const source = fxOpts.source;
      if (source) fxOpts.source = { x: source.x / tune, z: source.z / tune };
    }
    try { fx = core.createFx(mod, fxOpts); } catch { return null; }

    const frameF = core.createFrame(wF, hF);
    const frameB = core.createFrame(wB, hB);
    // Keep the fire ramp intact through the HD-2D bloom pass.
    if (fire) frameF.keepPalette = frameB.keepPalette = true;
    if (terrainCfg) {
      frameF.depth = new Uint8Array(wF * hF);
      frameF.tracked = true; frameF.dx0 = wF; frameF.dy0 = hF; frameF.dx1 = -1; frameF.dy1 = -1;
      frameB.tracked = true; frameB.dx0 = wB; frameB.dy0 = hB; frameB.dx1 = -1; frameB.dy1 = -1;
    }
    const dataF = cF.createImageData(wF, hF), dataB = cB.createImageData(wB, hB);
    const u8F = new Uint8Array(dataF.data.buffer, dataF.data.byteOffset, dataF.data.byteLength);
    const u8B = new Uint8Array(dataB.data.buffer, dataB.data.byteOffset, dataB.data.byteLength);

    const isStatus = fxId.startsWith('status/') || !!opts.isStatus;
    const life = opts.life ?? (isStatus ? Infinity : (DEFAULT_LIFE[fxId] ?? 0));
    const aim = typeof fxOpts.aim === 'number' ? fxOpts.aim : 0;
    const aheadPx = opts.aheadPx ?? (opts.casterAnchored ? 0 : (AHEAD_PX[fxId] || 0));
    const flipX = opts.flipX ?? (FLIP_BY_AIM.has(fxId) && Math.cos(aim) < 0);
    const b = {
      id: fxId, x, z, ox, oy, w, h,
      oxB, oyB, wB, hB, oxF, oyF, wF, hF,
      cvF, cF, frameF, dataF, u8F, bbF: null, lastUpBbF: null,
      cvB, cB, frameB, dataB, u8B, bbB: null, lastUpBbB: null,
      fx, delay: Math.max(0, opts.delay || 0), until: life || Infinity,
      spark: !!opts.spark, isStatus, loop: !!mod.meta.loop,
      rank: opts.rank ?? (opts.spark ? 0 : isStatus ? 1 : 2),
      tune,
      dy: opts.dy || 0, over: !!mod.meta.over,
      aim, aheadPx, flipX,
      terrainCfg,
      use3DFloor: false,
      rgbaGenB: 0, rgbaGenF: 0, depthGen: 0,
      drawAcc: 999,
      floorAcc: 999,
      airAcc: 999,
      needAirPitch: false,
      firstRaster: true,
      unitKey: opts.unitKey || null,
      seenFrame: frameParity,
    };
    blasts.push(b);
    trim();
    return b;
  }

  // Buff effects that follow a unit (2026-11-23: 聖盾祈禱 / 荊棘聖甲). One looping effect per unit+buff, moved with the
  // unit every frame; `stamp` changing (the buff was cast again) re-strikes it through its `pulse` option; when the
  // unit stops reporting it (buff over, unit down or off screen) it is RELEASED: the module plays its own ending
  // (meta.release seconds, e.g. the bubble bursting) and is then stopped. Rank 3, capped separately (BUFF_CAP).
  function syncUnitBuff(unitKey, fxId, x, z, opts = {}) {
    const mod = LIVE_FX_MODS[fxId];
    if (!mod) return null;
    const key = `${unitKey}>${fxId}`, stamp = opts.stamp ?? 0;
    const e = buffAnchors.get(key);
    if (e && e.b && blasts.includes(e.b) && !e.b.fx.options.release) {
      e.b.x = x; e.b.z = z; e.seenTick = syncTick;
      if (e.stamp !== stamp) { e.stamp = stamp; e.b.fx.options.pulse = (e.b.fx.options.pulse || 0) + 1; }
      return e.b;
    }
    if (blasts.filter(q => q.rank === 3).length >= BUFF_CAP) return null;
    const b = spawn(fxId, x, z, { rank: 3, life: Infinity, tune: opts.tune || 1, dy: opts.dy || 0, actor: opts.actor, casterAnchored: true, fxOpts: { release: false, pulse: 0, ...(opts.fxOpts || {}) } });
    if (b) { b.buffKey = key; buffAnchors.set(key, { b, fxId, seenTick: syncTick, stamp }); }
    return b;
  }
  function releaseBuff(entry) {
    const b = entry.b;
    if (!b || !blasts.includes(b) || b.fx.options.release) return;
    b.fx.options.release = true;
    const tail = LIVE_FX_MODS[b.id]?.meta?.release ?? 0.15;
    b.until = Math.min(b.until, b.fx.t + tail);
  }

  // Keep status/* marks synced on active units without respawning every frame.
  // Non-looping statuses (e.g. status/petrified) play once per `stamp` and do not restart mid-buff.
  let syncTick = 0;
  function syncUnitStatus(unitKey, statusId, x, z, opts = {}) {
    const fxId = `status/${statusId}`;
    const mod = LIVE_FX_MODS[fxId];
    if (!mod) return;
    const key = `${unitKey}:${statusId}`;
    const stamp = opts.stamp ?? 0;
    const existing = statusAnchors.get(key);
    if (existing) {
      if (existing.b && blasts.includes(existing.b)) {
        existing.b.x = x; existing.b.z = z; existing.seenTick = syncTick;
        return;
      }
      if (existing.doneOnce && existing.stamp === stamp) {
        existing.seenTick = syncTick;
        return;
      }
    }
    const b = spawn(fxId, x, z, {
      isStatus: true, rank: 1,
      tune: opts.tune || 1.45,
      dy: opts.dy ?? 0,
      actor: opts.actor || DEFAULT_ACTOR,
      unitKey: key,
    });
    if (b) statusAnchors.set(key, { b, fxId, seenTick: syncTick, stamp, doneOnce: false });
  }

  function beginStatusSync() { syncTick++; }
  function endStatusSync() {
    for (const [key, entry] of statusAnchors) {
      if (entry.seenTick !== syncTick) {
        if (entry.b && blasts.includes(entry.b)) {
          entry.b.fx.stop();
          entry.b.until = Math.min(entry.b.until, entry.b.fx.t + 0.15);
        }
        statusAnchors.delete(key);
      }
    }
    for (const [key, entry] of buffAnchors) {
      if (entry.seenTick !== syncTick) { releaseBuff(entry); buffAnchors.delete(key); }
    }
  }

  function anchorXZ(b) {
    if (!b.aheadPx || !terrain?.shiftFloorXZ) return { x: b.x, z: b.z };
    const ppw = FX_PX_PER_WORLD / b.tune;
    return terrain.shiftFloorXZ(b.x, b.z, -Math.cos(b.aim) * b.aheadPx, -Math.sin(b.aim) * b.aheadPx, ppw);
  }

  function step(dt) {
    if (!blasts.length) return;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    frameParity ^= 1;
    const cDt = Math.min(0.05, Math.max(0.001, dt || 1 / 30));
    const terrainOn = !!terrain?.isActive?.();
    const camSig = terrainOn && terrain.camSig ? terrain.camSig() : '';
    const pitchChanged = lastCamSig !== '' && camSig !== lastCamSig;
    lastCamSig = camSig;

    // 所有 3D 地形貼合技能目標 60 FPS（用 1/64 門檻避免 60Hz 螢幕 16.4ms 抖動掉回 30fps，120Hz 手機也能穩定對齊 60fps）
    // quality=2 時先將地板貼花與狀態圖降為 30fps、技能直立體維持 60fps；僅在 quality=3 極端過載才微降直立體幀率
    const floorMinDt = quality >= 2 ? 1 / 32 : 1 / 64;
    const airMinDt = quality >= 3 ? (mobile ? 1 / 36 : 1 / 48) : 1 / 64;
    const statusMinDt = quality >= 2 ? 1 / 24 : (mobile ? 1 / 32 : 1 / 64);
    const heavyDue = [];
    const normalDue = [];
    for (let i = blasts.length - 1; i >= 0; i--) {
      const b = blasts[i];
      if (b.delay > 0) { b.delay -= cDt; continue; }
      try { b.fx.update(cDt); } catch { dropAt(i); continue; }
      if (b.until !== Infinity && b.fx.t > b.until) b.fx.stop();
      if (b.fx.done()) {
        dropAt(i);
        continue;
      }
      if (b.terrainCfg) {
        const cfg = b.terrainCfg;
        b.floorAcc += cDt;
        b.airAcc += cDt;
        if (pitchChanged && terrainOn && !cfg.floorOnly) b.needAirPitch = true;
        const fMin = b.isStatus ? statusMinDt : floorMinDt;
        const aMin = b.isStatus ? statusMinDt : airMinDt;
        const dueFloor = !cfg.airOnly && (b.firstRaster || b.floorAcc >= fMin);
        const dueAir = !cfg.floorOnly && (b.firstRaster || b.airAcc >= aMin || b.needAirPitch);
        if (dueFloor || dueAir) heavyDue.push({ b, dueFloor, dueAir, score: Math.max(b.floorAcc, b.airAcc) });
      } else {
        b.drawAcc += cDt;
        const minDt = mobile ? (quality >= 2 ? 1 / 16 : 1 / 24) : (quality >= 2 ? 1 / 22 : 1 / 30);
        if (b.firstRaster || b.drawAcc >= minDt) normalDue.push(b);
      }
    }

    const layerCost = (w, h) => {
      const area = w * h;
      return area > 36000 ? 1 : area > 14000 ? 0.5 : 0.25;
    };
    let rasterized = 0;
    if (heavyDue.length) {
      // 依面積加權排程：單發或多發中小技能全速 60 FPS；多發超大型終結技同時炸開時才交錯補畫避免掉幀
      heavyDue.sort((a, q) => (q.b.firstRaster - a.b.firstRaster) || ((a.b.isStatus ? 1 : 0) - (q.b.isStatus ? 1 : 0)) || (q.score - a.score));
      const maxJobs = mobile ? (quality >= 2 ? 3 : 5) : (quality >= 2 ? 5 : 9);
      let doneJobs = 0;
      for (const item of heavyDue) {
        const b = item.b;
        if (doneJobs >= maxJobs && !b.firstRaster) break;
        const cfg = b.terrainCfg;
        const anc = anchorXZ(b);
        const fp = terrainOn && terrain.makeFloorProject
          ? terrain.makeFloorProject(anc.x, anc.z, FX_PX_PER_WORLD / b.tune, ISO_PX * b.tune)
          : null;
        const want3D = !!fp;
        const modeSwitched = want3D !== b.use3DFloor;
        if (modeSwitched) {
          b.lastUpBbB = { x0: 0, y0: 0, x1: b.wB - 1, y1: b.hB - 1 };
          b.lastUpBbF = { x0: 0, y0: 0, x1: b.wF - 1, y1: b.hF - 1 };
        }
        let doFloor = !cfg.airOnly && (item.dueFloor || modeSwitched || b.firstRaster);
        let doAir = !cfg.floorOnly && (item.dueAir || modeSwitched || b.firstRaster);
        const cB = layerCost(b.wB, b.hB), cF = layerCost(b.wF, b.hF);
        // 僅在多發大型特效疊加、剩餘額度只夠畫一層時才拆成相鄰兩幀，單發永遠雙層同步 60 FPS
        if (want3D && !b.firstRaster && !modeSwitched && doFloor && doAir && doneJobs + cB + cF > maxJobs) {
          if (b.needAirPitch || b.airAcc >= b.floorAcc) doFloor = false;
          else doAir = false;
        }
        const prevPart = b.fx.options.part, prevX = b.fx.options.x, prevY = b.fx.options.y, prevFp = b.fx.options.floorProject;
        let ok = true;
        try {
          if (want3D) {
            if (cfg.airOnly) b.bbB = null;
            else if (doFloor) {
              core.clearFrameRect(b.frameB);
              b.fx.options.x = b.oxB; b.fx.options.y = b.oyB;
              b.fx.options.part = 'floor-decal'; b.fx.options.floorProject = null;
              b.fx.draw(b.frameB, 'front');
            }
            if (cfg.floorOnly) b.bbF = null;
            else if (doAir) {
              core.clearFrameRect(b.frameF);
              b.fx.options.x = b.oxF; b.fx.options.y = b.oyF;
              b.fx.options.part = 'air-3d'; b.fx.options.floorProject = fp;
              b.fx.draw(b.frameF, 'front');
            }
          } else {
            core.clearFrameRect(b.frameB);
            core.clearFrameRect(b.frameF);
            if (cfg.fallbackPartB) {
              b.fx.options.x = b.oxB; b.fx.options.y = b.oyB;
              b.fx.options.part = cfg.fallbackPartB; b.fx.options.floorProject = null;
              b.fx.draw(b.frameB, 'front');
              b.fx.options.x = b.oxF; b.fx.options.y = b.oyF;
              b.fx.options.part = cfg.fallbackPartF;
              b.fx.draw(b.frameF, 'front');
            } else {
              b.fx.options.x = b.oxB; b.fx.options.y = b.oyB;
              b.fx.options.part = undefined; b.fx.options.floorProject = null;
              b.fx.draw(b.frameB, 'back');
              b.fx.options.x = b.oxF; b.fx.options.y = b.oyF;
              b.fx.options.part = undefined;
              b.fx.draw(b.frameF, 'front');
            }
          }
        } catch {
          ok = false;
        }
        b.fx.options.part = prevPart; b.fx.options.x = prevX; b.fx.options.y = prevY; b.fx.options.floorProject = prevFp;
        if (!ok) {
          const idx = blasts.indexOf(b);
          if (idx >= 0) dropAt(idx);
          continue;
        }
        b.use3DFloor = want3D;
        if (want3D) {
          if (doFloor) {
            b.bbB = blit(b.frameB, b.dataB.data);
            if (b.bbB) {
              premultiplyRect(b.dataB.data, b.wB, b.bbB);
              b.rgbaGenB = (b.rgbaGenB | 0) + 1;
            }
            b.floorAcc = 0;
            rasterFloorCount++;
            doneJobs += cB;
          }
          if (doAir) {
            b.bbF = blit(b.frameF, b.dataF.data);
            if (b.bbF) {
              premultiplyRect(b.dataF.data, b.wF, b.bbF);
              b.rgbaGenF = (b.rgbaGenF | 0) + 1;
              b.depthGen = (b.depthGen | 0) + 1;
            }
            b.airAcc = 0;
            b.needAirPitch = false;
            rasterAirCount++;
            doneJobs += cF;
          }
        } else {
          b.bbB = blit(b.frameB, b.dataB.data);
          if (b.bbB) {
            const uB = dirtyUnion(b.lastUpBbB, b.bbB, b.wB, b.hB);
            b.cB.putImageData(b.dataB, 0, 0, uB.x0, uB.y0, uB.x1 - uB.x0 + 1, uB.y1 - uB.y0 + 1);
            b.lastUpBbB = b.bbB;
            if (onDirty) onDirty(b.cvB);
          }
          b.bbF = blit(b.frameF, b.dataF.data);
          if (b.bbF) {
            const uF = dirtyUnion(b.lastUpBbF, b.bbF, b.wF, b.hF);
            b.cF.putImageData(b.dataF, 0, 0, uF.x0, uF.y0, uF.x1 - uF.x0 + 1, uF.y1 - uF.y0 + 1);
            b.lastUpBbF = b.bbF;
            if (onDirty) onDirty(b.cvF);
          }
          b.floorAcc = 0;
          b.airAcc = 0;
          b.needAirPitch = false;
          doneJobs += cB + cF;
        }
        b.firstRaster = false;
        rasterized++;
      }
    }

    for (const b of normalDue) {
      core.clearFrameRect(b.frameB, b.frameB._rawBb);
      core.clearFrameRect(b.frameF, b.frameF._rawBb);
      try {
        b.fx.draw(b.frameB, 'back');
        b.fx.draw(b.frameF, 'front');
      } catch {
        const idx = blasts.indexOf(b);
        if (idx >= 0) dropAt(idx);
        continue;
      }
      b.bbB = blit(b.frameB, b.dataB.data);
      if (b.bbB) {
        const uB = dirtyUnion(b.lastUpBbB, b.bbB, b.wB, b.hB);
        b.cB.putImageData(b.dataB, 0, 0, uB.x0, uB.y0, uB.x1 - uB.x0 + 1, uB.y1 - uB.y0 + 1);
        b.lastUpBbB = b.bbB;
        if (onDirty) onDirty(b.cvB);
      }
      b.bbF = blit(b.frameF, b.dataF.data);
      if (b.bbF) {
        const uF = dirtyUnion(b.lastUpBbF, b.bbF, b.wF, b.hF);
        b.cF.putImageData(b.dataF, 0, 0, uF.x0, uF.y0, uF.x1 - uF.x0 + 1, uF.y1 - uF.y0 + 1);
        b.lastUpBbF = b.bbF;
        if (onDirty) onDirty(b.cvF);
      }
      b.drawAcc = 0;
      b.firstRaster = false;
      rasterized++;
    }

    if (t0) {
      const ms = performance.now() - t0;
      if (rasterized > 0 && ms > 15.5) {
        slowStreak++;
        fastStreak = 0;
        if (slowStreak >= 4 && quality < 3) { quality++; slowStreak = 0; }
      } else {
        slowStreak = 0;
        if (ms < 10 && quality > (mobile ? 1 : 0)) {
          fastStreak++;
          if (fastStreak >= 12) { quality--; fastStreak = 0; }
        } else {
          fastStreak = 0;
        }
      }
    }
  }

  function blitLayer(ctx, b, back, p, scale) {
    const bb = back ? b.bbB : b.bbF;
    if (!bb) return false;
    const cvs = back ? b.cvB : b.cvF;
    const ox = back ? b.oxB : b.oxF, oy = back ? b.oyB : b.oyF;
    const sc = Number.isFinite(p?.s) ? p.s : scale;
    const k = ISO_PX * sc * b.tune;
    const shiftX = b.aheadPx ? -Math.cos(b.aim) * b.aheadPx * k : 0;
    const shiftY = b.aheadPx ? -Math.sin(b.aim) * 0.5 * b.aheadPx * k : 0;
    const ax = Math.round(p.x + shiftX);
    const ay = Math.round(p.y - b.dy * sc + shiftY);
    const bw = bb.x1 - bb.x0 + 1, bh = bb.y1 - bb.y0 + 1;
    if (b.flipX) {
      ctx.save();
      ctx.translate(ax, ay);
      ctx.scale(-1, 1);
      ctx.drawImage(cvs, bb.x0, bb.y0, bw, bh, (bb.x0 - ox) * k, (bb.y0 - oy) * k, bw * k, bh * k);
      ctx.restore();
    } else {
      ctx.drawImage(cvs, bb.x0, bb.y0, bw, bh, ax + (bb.x0 - ox) * k, ay + (bb.y0 - oy) * k, bw * k, bh * k);
    }
    return true;
  }

  function drawBack(ctx, worldToScreen, scale) {
    if (!blasts.length) return;
    const terrainOn = !!terrain?.isActive?.();
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (const b of blasts) {
      if (b.delay > 0 || !b.bbB) continue;
      if (b.use3DFloor && terrainOn && terrain.drawDecal3D) {
        const anc = anchorXZ(b);
        const dirty = dirtyUnion(b.lastUpBbB, b.bbB, b.wB, b.hB);
        if (terrain.drawDecal3D(b.cvB, anc.x, anc.z, b.oxB, b.oyB, b.bbB, FX_PX_PER_WORLD / b.tune, 1,
          { bytes: b.u8B, w: b.wB, h: b.hB, gen: b.rgbaGenB, dirty })) {
          b.lastUpBbB = b.bbB;
          drawnCount++; seenIds.add(b.id);
          const p = worldToScreen(anc.x, anc.z);
          lastDraw = { id: b.id, layer: 'back-3d', x: Math.round(p.x), y: Math.round(p.y), t: +b.fx.t.toFixed(2) };
        }
        continue;
      }
      const p = worldToScreen(b.x, b.z);
      ctx.fxTag?.(b.id);   // HD-2D 全套管線:特效 id 決定畫在景深前或景深後(fx-layers.js);其他畫布沒有這個函式
      if (blitLayer(ctx, b, true, p, scale)) {
        drawnCount++; seenIds.add(b.id);
        lastDraw = { id: b.id, layer: 'back', x: Math.round(p.x), y: Math.round(p.y), t: +b.fx.t.toFixed(2) };
      }
    }
    ctx.fxTag?.(null);
    ctx.restore();
  }

  function drawFront(ctx, worldToScreen, scale) {
    if (!blasts.length) return;
    const terrainOn = !!terrain?.isActive?.();
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    // Depth sort front layers back-to-front by 3D viewZ (or x+z in 2D), with `over` effects always on top.
    const items = [];
    for (const b of blasts) {
      if (b.delay > 0 || !b.bbF) continue;
      const anc = b.use3DFloor && b.aheadPx ? anchorXZ(b) : { x: b.x, z: b.z };
      const p = worldToScreen(anc.x, anc.z);
      items.push({ b, p, anc, sort: Number.isFinite(p?.vz) ? -p.vz : (anc.x + anc.z) });
    }
    items.sort((a, q) => (a.b.over - q.b.over) || (a.sort - q.sort));
    for (const it of items) {
      const b = it.b;
      const p = it.p;
      if (b.use3DFloor && b.frameF.depth && terrainOn && terrain.drawDepthSprite3D && !p.behind) {
        const bb = b.bbF;
        const sc = Number.isFinite(p?.s) ? p.s : scale;
        const k = ISO_PX * sc * b.tune;
        const ax = Math.round(p.x), ay = Math.round(p.y - b.dy * sc);
        const bw = bb.x1 - bb.x0 + 1, bh = bb.y1 - bb.y0 + 1;
        const dx = ax + (bb.x0 - b.oxF) * k, dy = ay + (bb.y0 - b.oyF) * k;
        const dirty = dirtyUnion(b.lastUpBbF, bb, b.wF, b.hF);
        const tol = b.terrainCfg?.depthTol ?? 1.05;
        if (terrain.drawDepthSprite3D(b.cvF, b.frameF.depth, b.wF, b.hF, b.depthGen, bb.x0, bb.y0, bw, bh, dx, dy, bw * k, bh * k, p.vz, tol, 1,
          { bytes: b.u8F, w: b.wF, h: b.hF, gen: b.rgbaGenF, dirty })) {
          b.lastUpBbF = bb;
          drawnCount++; seenIds.add(b.id);
          lastDraw = { id: b.id, layer: 'front-3d', x: Math.round(p.x), y: Math.round(p.y), t: +b.fx.t.toFixed(2) };
        }
        continue;
      }
      ctx.fxTag?.(b.id);
      if (blitLayer(ctx, b, false, p, scale)) {
        drawnCount++; seenIds.add(b.id);
        lastDraw = { id: b.id, layer: 'front', x: Math.round(p.x), y: Math.round(p.y), t: +b.fx.t.toFixed(2) };
      }
    }
    ctx.fxTag?.(null);
    ctx.restore();
  }

  function clear() {
    while (blasts.length) dropAt(blasts.length - 1);
    statusAnchors.clear();
    buffAnchors.clear();
  }

  return {
    spawn, step, drawBack, drawFront, clear,
    beginStatusSync, syncUnitStatus, syncUnitBuff, endStatusSync,
    buffs: () => [...buffAnchors.entries()].map(([key, e]) => ({ key, id: e.fxId, x: e.b?.x, z: e.b?.z, t: e.b ? +e.b.fx.t.toFixed(2) : null, released: !!e.b?.fx.options.release })),
    hasBack: () => blasts.some(b => b.delay <= 0 && b.bbB),
    hasAny: () => blasts.length > 0,
    hasHighFpsFx: () => blasts.some(b => b.delay <= 0 && !!b.terrainCfg && !b.isStatus),
    setLook(on) { lookOn = !!on; },
    stats: () => ({ active: blasts.length, drawn: drawnCount, rasterFloor: rasterFloorCount, rasterAir: rasterAirCount, quality, seen: [...seenIds], last: lastDraw }),
    clearStats: () => { drawnCount = 0; rasterFloorCount = 0; rasterAirCount = 0; lastDraw = null; seenIds.clear(); },
  };
}
