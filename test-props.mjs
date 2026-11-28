// 2026-11-28 地圖物件碰撞(world-props.js)。使用者:「地圖物件都要有hitbox，大小你自己調整到正常合理範圍能夠讓怪物腳色正常走動」
//  ① 單一來源:擺放固定(每次呼叫、每局都一樣),外框大小在合理範圍(取樹幹/底座,不是樹冠)
//  ② 外框不擋路:出村口外、狩獵區中央戰場、地區立牌周圍是空的;每個狩獵區的可走地面(扣掉物件外框)連成一片、接得到出村口
//  ③ 模擬:幾個 seed 各跑幾分鐘,沒有任何角色/魔物疊在物件外框裡;有移動目標的角色不會卡在原地
//  ④ 疊在外框裡的單位(舊存檔、傳送)下一幀被推出來
import assert from 'node:assert/strict';
import { createGame } from './src/pixel-game.js';
import { wildProps, signProps, villageProps, createPropIndex, hitboxOf, PROP_HITBOX, UNIT_R } from './src/world-props.js';
import { WORLD, REGIONS, walkable, inVillage, regionAt, regionContains } from './src/overworld.js';
import { EXITS, VILLAGE_BOUNDS } from './src/village-grid.js';

const MINUTES = Number(process.env.PROP_MINUTES || 6), SEEDS = (process.env.PROP_SEEDS || '1,2,3,4').split(',').map(Number);

// ① 擺放與外框
const wild = wildProps();
assert.equal(wildProps(), wild, 'wildProps is cached (one list for the renderer and the sim)');
assert.ok(wild.length >= 150 && wild.length <= 235, `wild props are placed (${wild.length})`);
assert.ok(Object.isFrozen(wild) && Object.isFrozen(wild[0]), 'the shared prop list cannot be mutated by a renderer');
for (const p of wild) {
  assert.ok(walkable(p.x, p.z) && !inVillage(p.x, p.z), `${p.id} stands on land outside the village`);
  const hb = hitboxOf(p);
  if (PROP_HITBOX[p.type] === null) { assert.equal(hb, null, `${p.type} is ground cover (no hitbox)`); continue; }
  assert.ok(hb, `${p.type} has a hitbox`);
  const reach = hb.r + Math.hypot(hb.bx - hb.ax, hb.bz - hb.az) / 2;
  assert.ok(hb.r >= 0.18 && reach <= 2.6, `${p.id} ${p.type} hitbox is a sane size (r ${hb.r.toFixed(2)}, reach ${reach.toFixed(2)})`);
}
const types = new Set(wild.map(p => p.type));
for (const t of ['oak', 'pine', 'cactus', 'boulders', 'outcrop']) assert.ok(types.has(t), `${t} appears in the wild`);
const all = [...wild, ...signProps()], index = createPropIndex(all);
// 每個出村口外 3 格內、狩獵區中央 3.5 格內沒有任何外框(物件中心離中央 ≥ 6.2);地區立牌本身不會被別的物件包住
for (const e of EXITS) for (let a = 0; a < 16; a++) for (const r of [0.5, 1.5, 3]) {
  const x = e.out.x + Math.cos(a * Math.PI / 8) * r, z = e.out.z + Math.sin(a * Math.PI / 8) * r;
  if (walkable(x, z) && !inVillage(x, z)) assert.equal(index.hit(x, z), null, `${e.id} gate apron is free of props (${x.toFixed(1)},${z.toFixed(1)})`);
}
for (const r of REGIONS) if (r.id !== 'village') for (let a = 0; a < 16; a++) for (const d of [0, 2, 3.5]) {
  const x = r.x + Math.cos(a * Math.PI / 8) * d, z = r.z + Math.sin(a * Math.PI / 8) * d;
  assert.equal(index.hit(x, z), null, `${r.id} battle clearing is free of props`);
}
// ② 連通:0.25 格的格子上,能走(陸地、不在村裡、不在任何外框 + 角色半徑內)的格子從四個出村口外 flood fill,
//    每個狩獵區 ≥ 99% 的可走格都連得到(剩下的是海岸/區界邊緣零碎的一兩格)。
{
  const S = 0.25, x0 = WORLD.minX, z0 = WORLD.minZ, W = Math.ceil(WORLD.width / S), H = Math.ceil(WORLD.height / S);
  const open = new Uint8Array(W * H), seen = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = x0 + (i + .5) * S, z = z0 + (j + .5) * S; if (walkable(x, z) && !inVillage(x, z) && !index.hit(x, z)) open[j * W + i] = 1; }
  const stack = [];
  for (const e of EXITS) { const i = Math.floor((e.out.x - x0) / S), j = Math.floor((e.out.z - z0) / S); if (open[j * W + i]) { seen[j * W + i] = 1; stack.push(j * W + i); } }
  assert.ok(stack.length >= 3, 'gate outsides are open');
  while (stack.length) { const k = stack.pop(), i = k % W, j = (k - i) / W;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= W || b >= H) continue; const n = b * W + a; if (open[n] && !seen[n]) { seen[n] = 1; stack.push(n); } } }
  const per = {};
  for (let k = 0; k < W * H; k++) if (open[k]) { const i = k % W, j = (k - i) / W, rid = regionAt(x0 + (i + .5) * S, z0 + (j + .5) * S).id; const c = per[rid] ??= { open: 0, reached: 0 }; c.open++; if (seen[k]) c.reached++; }
  for (const r of REGIONS) if (r.id !== 'village') { const c = per[r.id]; assert.ok(c && c.reached / c.open > 0.99, `${r.id}: walkable ground is one connected area with the gates (${c ? (c.reached / c.open * 100).toFixed(2) : 0}%)`); }
}

// ③ 模擬:沒有人疊在外框裡、不會卡住
const report = [];
for (const seed of SEEDS) {
  const g = createGame(); g.state.seed = seed;
  const town = () => createPropIndex(villageProps(g.state.layout, g.state.buildings));
  let townIdx = town(), overlaps = [], samples = 0, nearProp = 0;
  const track = new Map();   // unit → { x, z, t, key }
  let stuck = [], freezes = 0;
  const live = () => [...g.state.hunters.map(u => ['hunter', u]), ...(g.state.wanderers || []).map(u => ['wanderer', u]), ...g.state.enemies.map(u => ['enemy', u])]
    .filter(([, u]) => u.hp > 0 && u.task !== 'dungeon' && u.task !== 'arena');
  for (let t = 0, k = 0; t < MINUTES * 60; t += 0.1, k++) {
    g.tick(0.1);
    if (k % 5) continue;
    if (k % 600 === 0) townIdx = town();   // 版面可能被模擬改動(不會,但保險)
    for (const [kind, u] of live()) {
      samples++;
      const hb = index.hit(u.x, u.z, -0.02) || townIdx.hit(u.x, u.z, -0.02);
      if (hb) overlaps.push(`${kind} ${u.name || u.type} at ${u.x.toFixed(2)},${u.z.toFixed(2)} in ${hb.type}`);
      if (index.hit(u.x, u.z, 0.4) || townIdx.hit(u.x, u.z, 0.4)) nearProp++;
      // 有移動目標:獵人/流浪英雄有路線、狀態是在路上;魔物在閒晃(沒有目標:facingAt 沒在更新;遠程魔物有目標時本來就站著射)而且離閒晃點還遠
      let key = null;
      if (kind !== 'enemy') { if (u.route?.length && /返村中|出征中|^前往/.test(u.status)) key = `${u.status}:${u.route.at(-1).x.toFixed(1)},${u.route.at(-1).z.toFixed(1)}`; }
      else if (!u.engaged && !(g.state.time - (u.facingAt ?? -99) < 0.6) && u.wanderX != null && u.wanderUntil > g.state.time && Math.hypot(u.wanderX - u.x, u.wanderZ - u.z) > 1) key = `w:${u.wanderX.toFixed(2)},${u.wanderZ.toFixed(2)}`;
      const prev = track.get(u);
      if (!key) { track.delete(u); continue; }
      if (!prev || prev.key !== key || Math.hypot(prev.x - u.x, prev.z - u.z) > 0.35) { track.set(u, { x: u.x, z: u.z, t, key }); continue; }
      if (t - prev.t > 8 && !prev.reported) { prev.reported = true;
        const msg = `${kind} ${u.name || u.type} ${u.status || ''} stuck ${(t - prev.t).toFixed(0)}s at ${u.x.toFixed(2)},${u.z.toFixed(2)} → ${key}`;
        // 魔物閒晃「走不動就原地等」是 2026-11-28 以前就有的行為(貼著區界、目標點要繞出區外時;wanderUntil 每格重設,見回報):
        // (原因是 moveEnemy 的防抖:這一步跟上一步方向相反就不走,而且不更新上一步 → 閒晃點在背後就一直不走。)
        // 貼著物件外框(外框 + 角色半徑 + 0.06 以內)停住才算物件造成的卡住;其餘另外計數。獵人/流浪英雄不管在哪停住都算。
        if (kind === 'enemy' && !index.hit(u.x, u.z, 0.06) && !townIdx.hit(u.x, u.z, 0.06)) freezes++; else stuck.push(msg); }
    }
  }
  report.push(`seed ${seed}: ${samples} samples, ${nearProp} next to a prop, ${overlaps.length} overlaps, ${stuck.length} stuck (${freezes} monster wander pauses away from props)`);
  assert.equal(overlaps.length, 0, `seed ${seed}: nobody stands inside a prop hitbox:\n${overlaps.slice(0, 8).join('\n')}`);
  assert.equal(stuck.length, 0, `seed ${seed}: nobody with a move target stays put for > 8 s (monsters: pinned against a prop):\n${stuck.slice(0, 8).join('\n')}`);
  assert.ok(nearProp > 0, `seed ${seed}: units do walk next to props (the test would catch an overlap)`);
}

// ④ 疊在外框裡的單位(例如舊存檔讀進來剛好站在樹上)一幀內被推出來,而且還在自己的狩獵區裡
{
  const g = createGame(), tree = wild.find(p => p.type === 'oak' || p.type === 'pine' || p.type === 'boulders');
  const rid = regionAt(tree.x, tree.z).id, e = g.state.enemies.find(q => q.regionId === rid) || g.state.enemies[0];
  Object.assign(e, { x: tree.x + 0.05, z: tree.z, regionId: rid });
  g.tick(0.1);
  assert.equal(index.hit(e.x, e.z, -0.02), null, `a monster placed on a ${tree.type} is pushed out (${e.x.toFixed(2)},${e.z.toFixed(2)})`);
  assert.ok(regionContains(rid, e.x, e.z), 'and stays in its region');
  const h = g.state.hunters[0]; Object.assign(h, { x: tree.x, z: tree.z + 0.05, inTown: false, huntRegion: rid, status: '出征中', route: [] });
  g.tick(0.1);
  assert.equal(index.hit(h.x, h.z, -0.02), null, 'a hunter placed on a prop is pushed out');
}

console.log(`PASS: ${wild.length} wild props + ${signProps().length} region signs + ${villageProps().length} village props share one list (renderer and sim); hitboxes sane (unit radius ${UNIT_R}); gate aprons and battle clearings free; every region's walkable ground connected to the gates; ${MINUTES} min × ${SEEDS.length} seeds: ${report.join(' | ')}; overlapping units are pushed out.`);
