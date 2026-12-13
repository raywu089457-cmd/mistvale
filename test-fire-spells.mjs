import assert from 'node:assert/strict';
import {createGame} from './src/pixel-game.js';
import {SPEC_BY_ID} from './src/pixel-skills.js';
import {fireFxKey, PIXEL_FIRE} from './src/pixelfx-local/fire-spells.js';
import {clearFrame, createFrame, createFx} from './src/pixelfx/core/index.js';

const game = createGame();
const {state} = game;
state.enemies = [];

function cast(specId, slot, rebirths = 0) {
  const spec = SPEC_BY_ID[specId];
  const hero = state.hunters.find(h => h.classId === spec.classId);
  Object.assign(hero, {spec:specId, skillLevel:5, skillCds:[0,0,0,0], skillCd:0, rebirths});
  state.effects = [];
  assert.ok(game.pilotStart(hero.id).ok);
  assert.ok(game.pilotCastSlot(slot).ok);
  const events = state.effects.filter(e => e.type === 'livefx');
  const keys = events.map(e => fireFxKey(e, state.hunters.find(h => h.id === e.casterId)));
  const skill = spec.skills[slot];
  const primary = events.find(e => e.fxId === skill.fxId || e.fxId === skill.nukeFxId);
  assert.equal(primary.x, hero.x + (skill.kind === 'selfAoe' ? 0 : 4));
  assert.equal(primary.z, hero.z);
  return keys;
}

assert.deepEqual(cast('sorcerer_fire',0), ['fire_invocation','cinder_cyclone']);
assert.deepEqual(cast('sorcerer_fire',1), ['fire_blast']);
assert.deepEqual(cast('sorcerer_fire',2), ['mage_fire_ring']);
assert.deepEqual(cast('berserker_quake',2), ['berserk_fire_ring']);
assert.deepEqual(cast('sorcerer_fire',3), ['fire_invocation','meteor','skip']);
const variants = new Set(Array.from({length:100}, () => cast('sorcerer_fire',3,1)[1]));
assert.deepEqual(variants, new Set(['meteor','nuke']));
assert.equal(SPEC_BY_ID.sorcerer_fire.skills[3].nukeChance, .2);
assert.equal(fireFxKey({school:'lightning',fxId:'impacts/finisher-crash-iso'}), null);
assert.equal(fireFxKey({school:'frost',fxId:'arcane/magic-circle-cast-iso'}), null);
assert.equal(fireFxKey({school:'fire',fxId:'impacts/hit-spark-iso'}), null);

assert.equal(fireFxKey({school:'frost',fxId:'explosions/ground-blast'}), null);
const [, bolt, repel, fall] = SPEC_BY_ID.sorcerer_fire.skills;
const pixelCues = {
  cinder_cyclone: [[.68, true, true]],
  fire_blast: [[bolt.delay * .5, false, true], [bolt.delay + .09, true, true]],
  mage_fire_ring: [[repel.delay + .05, true, true]],
  berserk_fire_ring: [[repel.delay + .05, true, true]],
  meteor: [[fall.delay * .5, true, true], [fall.delay + .12, true, true]],
  nuke: [[fall.delay * .5, true, true], [fall.delay + .46, true, true]],
  fire_invocation: [[.3, true, true]],
};
assert.deepEqual(Object.keys(PIXEL_FIRE).sort(), Object.keys(pixelCues).sort());
const airFrames = new Map();
for (const [key, cues] of Object.entries(pixelCues)) {
  const {mod, ppw} = PIXEL_FIRE[key];
  const [w, h] = mod.meta.size;
  const [x, y] = mod.meta.origin;
  const frame = createFrame(w, h);
  frame.depth = new Uint8Array(w * h);
  const fx = createFx(mod, {x, y, ppw, source: {x: -4 * ppw, z: ppw}, seed: 7});
  const project = (fx, fz) => ({x: fx, y: fz * .5, dvz: fz / ppw});
  const parts = ['floor-decal', 'air-3d'];
  for (const [time, ...expected] of cues) {
    fx.update(time - fx.t);
    for (const [i, part] of parts.entries()) {
      clearFrame(frame);
      Object.assign(fx.options, {part, floorProject: i ? project : null});
      fx.draw(frame, 'front');
      const visible = frame.color.some(Boolean) || frame.light.some(Boolean);
      assert.equal(visible, expected[i], `${key} ${part} at ${time}s`);
      if (i && key.endsWith('_ring')) airFrames.set(key, frame.color.slice());
    }
  }
  assert.equal(fx.done(), false, key);
  fx.update(mod.meta.duration - fx.t + .001);
  assert.equal(fx.done(), true, key);
}
assert.notDeepEqual(airFrames.get('mage_fire_ring'), airFrames.get('berserk_fire_ring'));
console.log('PASS PixelFX fire VFX: six casts, warning and impact phases, floor and air passes, and expiry.');
