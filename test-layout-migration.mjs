// 2026-11-28 十字大街版面的存檔遷移(layoutRevision 3 → 4)。
// 舊棋盤存檔:每棟建築照「舊街區編號 (i,j)」搬到新版面同編號的建地;玩家搬過、互換過的排列與大小(s)保留,
// 等級與狀態不動;沒有建築壓到大街;每扇門都走得到;遷移只做一次(存回去再讀不會再變)。
import assert from 'node:assert/strict';
import { createGame, LAYOUT_REVISION } from './src/pixel-game.js';
import { BUILDINGS } from './src/pixel-data.js';
import { legacyBlockCenter, blockCenter, blockAt, rectOnMainRoad, ROAD, BUILDING_SLOTS } from './src/village-grid.js';
import { buildingSolid, doorStand } from './src/landscape-layout.js';

assert.equal(LAYOUT_REVISION, 5);
const fresh = createGame();
assert.equal(fresh.serialize().layoutRevision, LAYOUT_REVISION, 'new saves carry the cross-road layout revision');

// 舊棋盤的位置:同一個街區編號,舊座標 = legacyBlockCenter(i,j)
const oldAt = (i, j, dx = 0, dz = 0) => { const c = legacyBlockCenter(i, j); return { x: c.x + dx, z: c.z + dz }; };
const oldDefault = Object.fromEntries(BUILDINGS.map(b => { const s = BUILDING_SLOTS[b.id]; return [b.id, b.id === 'dungeon' ? { x: b.x, z: b.z } : oldAt(s.i, s.j)]; }));
const legacySave = (layout, buildings = {}) => { const s = fresh.serialize(); s.layoutRevision = 3; s.layout = structuredClone(layout); Object.assign(s.buildings, buildings); return s; };

const solids = g => BUILDINGS.map(b => buildingSolid(b, g.state.layout[b.id]));
function checkVillage(g, label) {
  const sol = solids(g);
  for (const b of BUILDINGS) {
    const r = buildingSolid(b, g.state.layout[b.id]);
    assert.ok(!rectOnMainRoad(r), `${label}: ${b.name} is not on the cross road`);
    for (const o of sol) if (o.id !== b.id) assert.ok(!(r.minX < o.maxX && r.maxX > o.minX && r.minZ < o.maxZ && r.maxZ > o.minZ), `${label}: ${b.name} does not overlap ${o.id}`);
    if (b.id === 'dungeon') continue;
    const blk = blockAt(g.state.layout[b.id].x, g.state.layout[b.id].z);
    assert.ok(blk && blk.use !== 'plaza' && Math.abs(blk.x - g.state.layout[b.id].x) < 1e-9 && Math.abs(blk.z - g.state.layout[b.id].z) < 1e-9, `${label}: ${b.name} sits in the middle of a plot`);
  }
  // 每扇門都走得到(從十字路口出發,村內導航)
  const nav = g.villageNav(), from = nav.nearestOpen(ROAD.x, ROAD.z);
  for (const b of BUILDINGS.filter(b => b.id !== 'dungeon')) {
    const d = doorStand(b, g.state.layout[b.id]), at = nav.nearestOpen(d.x, d.z);
    assert.ok(at && Math.hypot(at.x - d.x, at.z - d.z) < 0.6, `${label}: ${b.name}'s door stands on open ground`);
    assert.ok(nav.path(from, at), `${label}: ${b.name}'s door is reachable from the crossing`);
  }
}

// ① 舊預設版面 → 新預設版面
{
  const g = createGame(legacySave(oldDefault));
  assert.deepEqual(g.state.layout, fresh.state.layout, 'an untouched rev-3 village becomes the new default layout');
  checkVillage(g, 'old default');
}

// ② 玩家搬過的舊村莊:大廳與鐵匠鋪互換、委託所搬到市集空地、旅館放大 1.3 倍、學院沒蓋、訓練場 Lv.2、鐵匠 Lv.4、旅館 Lv.3
{
  const layout = structuredClone(oldDefault);
  const hallSlot = BUILDING_SLOTS.hall, forgeSlot = BUILDING_SLOTS.forge;
  layout.hall = oldAt(forgeSlot.i, forgeSlot.j); layout.forge = oldAt(hallSlot.i, hallSlot.j);
  layout.bounty = oldAt(-2, 0, 0.7, -0.4);          // 舊版搬家沒有吸附到正中也一樣認得街區
  layout.inn = { ...layout.inn, s: 1.3 };
  const levels = { hall: 4, forge: 4, inn: 3, academy: 0, training: 2, clinic: 2 };
  const save = legacySave(layout, levels);
  const g = createGame(save);
  const at = id => g.state.layout[id], c = (i, j) => blockCenter(i, j);
  assert.deepEqual([at('hall').x, at('hall').z], [c(forgeSlot.i, forgeSlot.j).x, c(forgeSlot.i, forgeSlot.j).z], 'swapped hall keeps its block number');
  assert.deepEqual([at('forge').x, at('forge').z], [c(hallSlot.i, hallSlot.j).x, c(hallSlot.i, hallSlot.j).z], 'swapped forge keeps its block number');
  assert.deepEqual([at('bounty').x, at('bounty').z], [c(-2, 0).x, c(-2, 0).z], 'bounty stays in the market block');
  assert.equal(at('inn').s, 1.3, 'building size survives the migration');
  for (const b of BUILDINGS) assert.equal(g.state.buildings[b.id], save.buildings[b.id], `${b.name} keeps its level (${save.buildings[b.id]})`);
  assert.equal(Object.keys(g.state.layout).length, BUILDINGS.length, 'every building survives');
  checkVillage(g, 'moved village');
  // 只遷移一次:存回去再讀,版面不再變
  const again = createGame(g.serialize());
  assert.equal(g.serialize().layoutRevision, LAYOUT_REVISION);
  assert.deepEqual(again.state.layout, g.state.layout, 'the migration happens once (reload is stable)');
}

// ③ 壞掉/重疊的舊版面:兩棟擠在同一個舊街區、一棟在舊廣場、一棟在村外 → 都放到空的建地,沒有一棟消失
{
  const layout = structuredClone(oldDefault);
  layout.inn = oldAt(-1, 1); layout.restaurant = oldAt(-1, 1, 0.3, 0.2);   // 擠在同一格
  layout.tavern = oldAt(0, 0);                                         // 舊廣場(不能蓋)
  layout.house = { x: 40, z: 40 };                                     // 村外
  const g = createGame(legacySave(layout));
  checkVillage(g, 'crowded village');
  const keys = new Set(BUILDINGS.filter(b => b.id !== 'dungeon').map(b => { const k = blockAt(g.state.layout[b.id].x, g.state.layout[b.id].z); return `${k.i},${k.j}`; }));
  assert.equal(keys.size, BUILDINGS.length - 1, 'every building gets its own plot');
}

// ④ 新版存檔裡壓到大街的位置(手改或舊 bug)也會被放回建地;正常的新版存檔原樣保留;rev-4 十字大街存檔遷移到 rev-5 保留互換與搬家
{
  const s = fresh.serialize(); s.layout.clinic = { x: ROAD.x, z: ROAD.z + 6 };
  const g = createGame(s); checkVillage(g, 'clinic on the road');
  const n = fresh.serialize(), mk = blockCenter(-2, 0); n.layout.bounty = { x: mk.x, z: mk.z };
  assert.deepEqual(createGame(n).state.layout.bounty, { x: mk.x, z: mk.z }, 'a valid rev-5 layout is kept as saved');
  // rev-4 存檔（外擴前的十字大街座標）→ 照街區編號無損搬到 rev-5
  const rev4X = { '-2': -20.95, '-1': -14.75, '0': -5.15, '1': 1.05 }, rev4Z = { '-2': -7.95, '-1': -2.45, '0': 6.35, '1': 11.85 };
  const s4 = fresh.serialize(); s4.layoutRevision = 4;
  s4.layout = Object.fromEntries(BUILDINGS.map(b => { const sl = BUILDING_SLOTS[b.id]; return [b.id, b.id === 'dungeon' ? { x: rev4X[1], z: rev4Z[1] } : { x: rev4X[sl.i], z: rev4Z[sl.j] }]; }));
  const hs = BUILDING_SLOTS.hall, fs = BUILDING_SLOTS.forge;
  s4.layout.hall = { x: rev4X[fs.i], z: rev4Z[fs.j] }; s4.layout.forge = { x: rev4X[hs.i], z: rev4Z[hs.j] };
  const g4 = createGame(s4); checkVillage(g4, 'rev-4 migrated village');
  assert.deepEqual(g4.state.layout.hall, { x: blockCenter(fs.i, fs.j).x, z: blockCenter(fs.i, fs.j).z }, 'rev-4 swapped hall keeps its plot');
  assert.deepEqual(g4.state.layout.forge, { x: blockCenter(hs.i, hs.j).x, z: blockCenter(hs.i, hs.j).z }, 'rev-4 swapped forge keeps its plot');
}

console.log('PASS: layout migration rev 3/4 → 5 (old default → new default; swapped/moved buildings keep their block, size and level; crowded/plaza/outside placements get free plots; nothing on the cross road; every door reachable; migration runs once).');
