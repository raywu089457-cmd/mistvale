// 2026-11-15 裝備物品化測試:目錄完整性、初始套裝、卸下/出售/分解/倉庫、外觀連動、存檔遷移。
import assert from 'node:assert/strict';
import { createGame } from './src/pixel-game.js';
import { EQUIPMENT, CLASS_STARTER, EQUIP_SLOTS, GEAR_SLOTS, CLASSES, MATERIALS, RECIPES, GEAR_DROP, GEAR_SELL_RATE, GEAR_CRAFT_POOL, GEAR_STARTER_POOL, craftWeaponFor, CRAFT_WEAPON_ITEMS, LEGACY_CRAFT_WEAPON, GEAR_SETS, GEAR_AFFIXES, GEAR_SUFFIXES, GEAR_QUALITIES, GEAR_BY_RARITY, ADVANCED_CRAFT_SERIES, advancedCraftCost, CONSUMABLES, CONSUMABLE_KEYS, gearItemView, canWield } from './src/pixel-data.js';
import { skillSlotCd } from './src/pixel-skills.js';
import { heroloomLook, CLASS_LOOK } from './src/heroloom.js';

let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); passed++; };
const sumStats = (gear, slot) => {
  const item = gear[slot] && EQUIPMENT[gear[slot].itemId];
  return item ? item.stats : { atk: 0, hp: 0, def: 0 };
};

// ── 1. 物品目錄完整性 ──
for (const [id, item] of Object.entries(EQUIPMENT)) {
  eq(item.id, id, `${id} id matches`);
  ok(EQUIP_SLOTS.includes(item.slot), `${id} slot is a real equipment slot`);
  ok(item.stats && Number.isFinite(item.stats.atk) && Number.isFinite(item.stats.hp) && Number.isFinite(item.stats.def), `${id} stats are numbers`);
  ok(item.price > 0 && item.sell > 0 && item.sell < item.price, `${id} price/sell sane`);
  for (const key of Object.keys(item.salvage || {})) ok(!!MATERIALS[key], `${id} salvage material ${key} exists`);
  for (const key of ['back', 'hat', 'top', 'bottom', 'shoes', 'cape', 'weapon', 'shield']) {
    if (item.look && item.look[key] !== undefined) eq(typeof item.look[key], 'string', `${id} look.${key} is a part id`);
  }
}
ok(Object.keys(EQUIPMENT).length >= 49, 'at least 49 equipment items (7 classes × 7 starter + craft upgrades)');

// ── 2. 每職業初始七件套都存在、穿在招募進來的獵人身上 ──
const g = createGame();
ok(g.state.hunters.length === CLASSES.length, 'fresh game has one hunter per class');
ok(typeof g.state.gearSeq === 'number' && g.state.gearSeq > 0, 'gear instance counter exists');
ok(Array.isArray(g.state.gearStorage) && g.state.gearStorage.length === 0, 'warehouse starts empty');
for (const c of CLASSES) {
  const set = CLASS_STARTER[c.id];
  ok(!!set, `${c.id} has a starter set`);
  for (const slot of EQUIP_SLOTS) {
    ok(!!EQUIPMENT[set[slot]], `${c.id}.${slot} starter item exists`);
    eq(EQUIPMENT[set[slot]].slot, slot, `${c.id}.${slot} item is for that slot`);
    eq(EQUIPMENT[set[slot]].classId, c.id, `${c.id}.${slot} belongs to the class`);
  }
  let hp = 0, def = 0, atk = 0;
  for (const slot of EQUIP_SLOTS) { const s = EQUIPMENT[set[slot]].stats; hp += s.hp; def += s.def; atk += s.atk; }
  // 2026-11-16 併入 5024(存檔 v4):初始套裝 0 數值 → 開局數值跟 5024「沒有裝備」一樣,數值只來自鐵匠鋪升級件
  eq({ hp, def, atk }, { hp: 0, def: 0, atk: 0 }, `${c.id} starter set adds no stats (opening stats unchanged)`);
}
for (const h of g.state.hunters) {
  const set = CLASS_STARTER[h.classId];
  for (const slot of EQUIP_SLOTS) {
    ok(!!(h.gear && h.gear[slot]), `${h.classId}.${slot} is equipped on the rolled hunter`);
    eq(h.gear[slot].itemId, set[slot], `${h.classId}.${slot} is the starter item`);
  }
  // h.equipment = 「這格是鐵匠鋪升級件」;初始套裝全 false(DV2 外觀/強化門檻跟 v3 新獵人一樣)
  ok(EQUIP_SLOTS.every(slot => h.equipment[slot] === false), `${h.classId} starter set leaves the craft flags false`);
  eq(h.equipment.armor, undefined, `${h.classId} no legacy armor flag`);
}
{ // 脫光初始套裝,數值完全不變 = 初始套裝沒有灌水
  const gs = createGame();
  for (const h of gs.state.hunters) {
    const before = [h.maxHp, h.attack, h.defense];
    for (const slot of EQUIP_SLOTS) ok(gs.unequipGear(h.id, slot).ok, `${h.classId} unequip ${slot}`);
    eq([h.maxHp, h.attack, h.defense], before, `${h.classId} stripping the starter set changes no stat`);
  }
}

// ── 3. 卸下 / 存放 / 出售 / 分解 / 從倉庫穿上 ──
const hero = g.state.hunters.find(h => h.classId === 'archer');
const helmItem = EQUIPMENT[hero.gear.helm.itemId];
const hpWithHelm = hero.maxHp;
const r1 = g.unequipGear(hero.id, 'helm');
ok(r1.ok, 'unequip helm succeeds');
eq(hero.gear.helm, null, 'helm slot is empty after unequip');
eq(g.state.gearStorage.at(-1).itemId, helmItem.id, 'unequipped item went to the warehouse');
eq(hero.maxHp, hpWithHelm, 'unequipping a 0-stat starter helm leaves maxHp unchanged');
const storedUid = g.state.gearStorage.at(-1).uid;
const r2 = g.equipFromStorage(hero.id, storedUid);
ok(r2.ok, 'equip from warehouse succeeds');
eq(hero.gear.helm.itemId, helmItem.id, 'helm is worn again');
eq(g.state.gearStorage.length, 0, 'warehouse is empty again after equipping');
eq(hero.maxHp, hpWithHelm, 'stats return after re-equipping');

const chestItem = EQUIPMENT[hero.gear.chest.itemId];
const r3 = g.storeGear(hero.id, 'chest');
ok(r3.ok, 'store chest succeeds');
eq(hero.gear.chest, null, 'chest slot empty after storing');
eq(g.state.gearStorage.at(-1).itemId, chestItem.id, 'chest is in the warehouse');
const lookNoChest = heroloomLook(hero);
ok(!lookNoChest.parts.top, 'heroloom doll has no top part without a chest item');
const chestUid = g.state.gearStorage.at(-1).uid;
ok(g.equipFromStorage(hero.id, chestUid).ok, 'chest can be put back on');
eq(heroloomLook(hero).parts.top, 'novice_archer_vest', 'heroloom doll wears the humble novice archer vest again with the chest item');

const glovesItem = EQUIPMENT[hero.gear.gloves.itemId];
const goldBeforeSell = hero.gold;
ok(g.sellGear(hero.id, 'gloves').ok, 'sell equipped gloves succeeds');
eq(hero.gold, goldBeforeSell + glovesItem.sell, 'selling pays the item sell price to the hunter');
eq(hero.gear.gloves, null, 'sold slot is empty');
for (const [key, qty] of Object.entries(glovesItem.salvage)) hero.inventory[key] = 0;

const legsItem = EQUIPMENT[hero.gear.legs.itemId];
const invBeforeSalvage = { ...hero.inventory };
ok(g.salvageGear(hero.id, 'legs').ok, 'salvage equipped legs succeeds');
eq(hero.gear.legs, null, 'salvaged slot is empty');
for (const [key, qty] of Object.entries(legsItem.salvage)) eq(hero.inventory[key], (invBeforeSalvage[key] || 0) + qty, `salvage returns ${key}`);

// ── 4. 倉庫物品:出售 / 分解 ──
g.unequipGear(hero.id, 'boots');
const bootsUid = g.state.gearStorage.at(-1).uid;
const villageGold = g.state.gold;
ok(g.sellStoredGear(bootsUid).ok, 'sell from warehouse succeeds');
ok(g.state.gold > villageGold, 'selling stored gear pays the village');
g.unequipGear(hero.id, 'belt');
const beltUid = g.state.gearStorage.at(-1).uid;
const woodBefore = g.state.wood;
ok(g.salvageStoredGear(beltUid).ok, 'salvage from warehouse succeeds');
ok(g.state.wood >= woodBefore, 'salvaging stored gear refunds materials to the village');

// ── 5. 外觀:穿齊初始套裝 = 職業樸素預設外觀，且六職業各有專屬輪廓 ──
const gFresh = createGame();
const starterTops = new Set(), starterHats = new Set(), starterWeapons = new Set();
for (const h of gFresh.state.hunters) {
  const preset = CLASS_LOOK[h.classId];
  const look = heroloomLook({ ...h, gender: 'm' });   // 5024 性別跟名字走:女性會把短髮換長髮,預設比對用男性頭
  for (const slot of Object.keys(preset.parts)) eq(look.parts[slot], preset.parts[slot], `${h.classId} preset part ${slot} is reproduced by its starter gear`);
  ok(look.parts.top.startsWith('novice_'), `${h.classId} starter top uses humble novice set`);
  ok(look.parts.hat.startsWith('novice_'), `${h.classId} starter hat uses humble novice set`);
  ok(look.parts.weapon.startsWith('novice_'), `${h.classId} starter weapon uses humble novice set`);
  starterTops.add(look.parts.top);
  starterHats.add(look.parts.hat);
  starterWeapons.add(look.parts.weapon);
}
eq(starterTops.size, 6, 'all 6 classes have distinct humble novice top silhouettes');
eq(starterHats.size, 6, 'all 6 classes have distinct humble novice hat silhouettes');
eq(starterWeapons.size, 6, 'all 6 classes have distinct humble novice weapon silhouettes');
const legacy = heroloomLook({ classId: 'archer', equipment: { weapon: true, armor: true } });
eq(legacy.parts.top, 'armor', 'hunters without h.gear still use the legacy equipment booleans');

// ── 6. 存檔往返 ──
const snapshot = g.serialize();
const g2 = createGame(snapshot);
const h2 = g2.state.hunters.find(h => h.id === hero.id);
ok(!!h2, 'hunter survives save/load');
eq(h2.gear.chest.itemId, chestItem.id, 'equipped item survives save/load');
eq(g2.state.gearStorage.length, g.state.gearStorage.length, 'warehouse survives save/load');
eq(h2.maxHp, hero.maxHp, 'stats survive save/load');
const uids = new Set(g2.state.hunters.flatMap(h => Object.values(h.gear || {}).filter(Boolean).map(g => g.uid)).concat(g2.state.gearStorage.map(g => g.uid)));
eq(uids.size, g2.state.hunters.reduce((n, h) => n + Object.values(h.gear || {}).filter(Boolean).length, 0) + g2.state.gearStorage.length, 'gear uids are unique after reload');

// ── 7. 舊存檔遷移:沒有 gear 欄位 → 自動補初始套裝,舊 weapon=true 升級成精鐵武器 ──
const oldSave = JSON.parse(JSON.stringify(snapshot));
for (const h of oldSave.hunters) { delete h.gear; h.equipment = { weapon: true, armor: true }; }
const g3 = createGame(oldSave);
for (const h of g3.state.hunters) {
  ok(!!h.gear, `${h.classId} migrated hunter has gear`);
  for (const slot of EQUIP_SLOTS) ok(!!h.gear[slot], `${h.classId}.${slot} migrated starter gear exists`);
  eq(h.gear.weapon.itemId, craftWeaponFor(h.classId), 'old equipment.weapon=true migrates to the crafted weapon of the class type (same +7 atk)');
  for (const slot of GEAR_SLOTS) eq(h.gear[slot].itemId, 'craft_' + slot, `old armor=true → craft ${slot} (v2 rule: all six armour pieces)`);
  ok(EQUIP_SLOTS.every(slot => h.equipment[slot] === true), 'migrated hunter has every craft flag');
}

// ── 8. 精鐵升級件可以穿上,替換下來的初始件會回倉庫,數值比初始件強 ──
const g4 = createGame();
const paladin = g4.state.hunters.find(h => h.classId === 'paladin');
const beforeHp = paladin.maxHp;
g4.state.gearStorage.push({ uid: 'gtest1', itemId: 'craft_chest' });
ok(g4.equipFromStorage(paladin.id, 'gtest1').ok, 'crafted chest equips from the warehouse');
eq(paladin.gear.chest.itemId, 'craft_chest', 'crafted chest occupies the chest slot');
ok(paladin.maxHp > beforeHp, 'crafted chest raises maxHp above the starter chest');
eq(g4.state.gearStorage.at(-1).itemId, 'paladin_plate', 'the replaced starter chest goes back to the warehouse');

// ── 8b. 各職業穿上同款精鐵件時，各自呈現該職業專屬的精鐵剪影（不再全體變騎士盔甲）──
{
  const expected = {
    paladin: { hat: 'craft_helm', top: 'craft_armor', shield: 'paladin_shield', bottom: 'craft_greaves', shoes: 'craft_boots', weapon: 'craft_hammer' },
    archer: { hat: 'craft_archer_hood', top: 'craft_archer_vest', back: 'craft_archer_quiver', bottom: 'craft_archer_legs', shoes: 'craft_archer_boots', weapon: 'craft_bow' },
    sorcerer: { hat: 'craft_sorc_hat', top: 'craft_sorc_robe', bottom: undefined, shoes: 'craft_sorc_boots', weapon: 'craft_staff' },
    priest: { hat: 'craft_priest_veil', top: 'craft_priest_robe', bottom: undefined, shoes: 'craft_priest_boots', weapon: 'craft_priest_staff' },
    berserker: { hat: 'craft_berserk_helm', top: 'craft_berserk_armor', bottom: 'craft_berserk_legs', shoes: 'craft_berserk_boots', weapon: 'craft_sword' },
    assassin: { hat: 'craft_assn_mask', top: 'craft_assn_garb', cape: 'craft_assn_scarf', bottom: 'craft_assn_legs', shoes: 'craft_assn_boots', weapon: 'craft_dagger' },
  };
  const gCraft = createGame();
  const tops = new Set(), hats = new Set();
  for (const h of gCraft.state.hunters) {
    for (const slot of GEAR_SLOTS) h.gear[slot] = { uid: `c_${h.classId}_${slot}`, itemId: 'craft_' + slot };
    h.gear.weapon = { uid: `c_${h.classId}_w`, itemId: craftWeaponFor(h.classId) };
    const look = heroloomLook({ ...h, gender: 'm' });
    const want = expected[h.classId];
    for (const [k, v] of Object.entries(want)) eq(look.parts[k], v, `${h.classId} full 精鐵 ${k}`);
    tops.add(look.parts.top);
    hats.add(look.parts.hat);
  }
  eq(tops.size, 6, 'all 6 classes have distinct 精鐵 chest/robe silhouettes');
  eq(hats.size, 6, 'all 6 classes have distinct 精鐵 hat/helm silhouettes');
}

// ── 9. 裝備縮圖(使用者 m03470):每個裝備都要有一張 32×32 PNG,而且 build.mjs 要把圖表塞進 PIXEL_ASSETS.gearIcons ──
{
  const fs = await import('node:fs');
  const path = await import('node:path');
  const iconDir = path.join(process.cwd(), 'assets/gear-icons');
  ok(fs.existsSync(iconDir), 'assets/gear-icons/ exists');
  const pngIds = new Set(fs.readdirSync(iconDir).filter(f => f.endsWith('.png')).map(f => f.replace(/\.png$/, '')));
  for (const id of Object.keys(EQUIPMENT)) {
    ok(pngIds.has(id), `${id} has a gear icon png`);
    const buf = fs.readFileSync(path.join(iconDir, `${id}.png`));
    ok(buf.length > 80 && buf[0] === 0x89 && buf[1] === 0x50, `${id} icon is a real png`);
    eq(buf.readUInt32BE(16), 32, `${id} icon width 32`);
    eq(buf.readUInt32BE(20), 32, `${id} icon height 32`);
  }
  eq(pngIds.size, Object.keys(EQUIPMENT).length, 'gear-icons dir has no stray/extra item pngs');
  const buildSrc = fs.readFileSync(path.join(process.cwd(), 'build.mjs'), 'utf8');
  ok(buildSrc.includes('assets/gear-icons') && buildSrc.includes('PIXEL_ASSETS.gearIcons'), 'build.mjs wires assets/gear-icons into PIXEL_ASSETS.gearIcons');
  const uiSrc = fs.readFileSync(path.join(process.cwd(), 'src/z2a-hunter.js'), 'utf8');
  const ui2 = fs.readFileSync(path.join(process.cwd(), 'src/pixel-ui.js'), 'utf8');
  ok(uiSrc.includes('gearIcons') && ui2.includes('gearIcons'), 'gear tab and warehouse read PIXEL_ASSETS.gearIcons');
}

// ── 10. 裝備經濟(使用者 m03713):售價/分解/數值公式,取得管道,掉落表 ──
{
  const materialValue = cost => Object.entries(cost).reduce((n, [k, q]) => n + q * MATERIALS[k].price, 0);
  const recipes = Object.fromEntries(RECIPES.map(r => [r.id, r]));
  eq(GEAR_SELL_RATE, 0.4, 'sell rate is 40%');
  for (const it of Object.values(EQUIPMENT)) {
    ok(it.sell > 0 && it.sell < it.price, `${it.id} sell is between 0 and price`);
    if (it.tier === 'starter') {
      eq(it.sell, Math.round(it.price * GEAR_SELL_RATE), `${it.id} starter sell = round(price*0.4)`);
    } else if (it.tier === 'unique') {
      ok(typeof it.rarity === 'string' && it.rarity.length > 0, `${it.id} unique has rarity`);
      if (it.setId) ok(!!GEAR_SETS[it.setId], `${it.id} setId ${it.setId} exists in GEAR_SETS`);
      if (it.slot === 'weapon') ok(typeof it.wtype === 'string' && it.wtype.length > 0, `${it.id} unique weapon has wtype`);
      ok(it.sell > materialValue(it.salvage) * 0.75, `${it.id} selling beats salvaging for unique gear`);
    } else {
      const recipe = recipes[it.recipe || it.slot];   // 2026-11-24 精鐵武器五種類型各有自己的配方(it.recipe)
      const value = materialValue(recipe.cost);
      eq(it.sell, Math.round(value * 0.8), `${it.id} craft sell = round(materialValue*0.8)`);
      const want = {};
      for (const [k, q] of Object.entries(recipe.cost)) want[k] = Math.ceil(q / 2);
      eq(it.salvage, want, `${it.id} craft salvage = ceil(cost/2)`);
      ok(it.sell > materialValue(it.salvage) * 0.75, `${it.id} selling beats salvaging for crafted gear`);
    }
    ok(Object.values(it.salvage).every(n => Number.isInteger(n) && n > 0), `${it.id} salvage yields whole positive quantities`);
  }
  // 每個部位的 craft 件都要比 starter 強(武器看攻擊,防具看 hp+def)
  const strength = st => st.atk * 2 + st.hp + st.def * 4;
  for (const cls of Object.keys(CLASS_STARTER)) {
    for (const slot of EQUIP_SLOTS) {
      const starter = EQUIPMENT[CLASS_STARTER[cls][slot]], craft = EQUIPMENT[slot === 'weapon' ? craftWeaponFor(cls) : 'craft_' + slot];
      ok(strength(craft.stats) > strength(starter.stats), `${slot}: craft gear beats ${cls} starter`);
    }
  }
  // 取得管道:pools 的 id 都存在、分級正確;任務指定件存在;掉落機率合理
  // 2026-11-24 'craft_weapon' 是「某一把精鐵武器」的記號(掉落/委託時換成五種類型之一),其餘是真的物品
  const isCraft = id => id === LEGACY_CRAFT_WEAPON ? Object.values(CRAFT_WEAPON_ITEMS).every(w => EQUIPMENT[w] && EQUIPMENT[w].tier === 'craft') : !!(EQUIPMENT[id] && EQUIPMENT[id].tier === 'craft');
  eq(GEAR_CRAFT_POOL.length, 7, 'seven crafted pieces in the craft pool');
  ok(GEAR_CRAFT_POOL.every(isCraft), 'craft pool only holds crafted items (or the any-craft-weapon marker)');
  eq(EQUIPMENT[LEGACY_CRAFT_WEAPON], undefined, 'the marker is not an item');
  eq(GEAR_STARTER_POOL.length, Object.keys(CLASS_STARTER).length * 7, 'starter pool has every starter piece');
  ok(GEAR_STARTER_POOL.every(id => EQUIPMENT[id] && EQUIPMENT[id].tier === 'starter'), 'starter pool only holds starter items');
  for (const [kind, rule] of Object.entries(GEAR_DROP)) {
    if (rule.pool) ok(rule.pool.every(id => EQUIPMENT[id] || id === LEGACY_CRAFT_WEAPON), `${kind} drop pool ids all exist`);
    if (rule.chance != null) ok(rule.chance > 0 && rule.chance < 1, `${kind} drop chance is a real probability`);
  }
  eq(GEAR_DROP.dungeon.every, 2, 'dungeon chest every 2 floors');
  for (const [idx, id] of Object.entries(GEAR_DROP.quest)) {
    ok(isCraft(id), `quest #${idx} rewards an existing crafted item`);
  }
  // 遊戲端確實在對應時機發裝備(原始碼檢查):掉落→倉庫、首領/地下城/委託三個鉤子
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('./src/pixel-game.js', import.meta.url), 'utf8');
  ok(src.includes('function grantGear(') && src.includes('state.gearStorage.push(inst)'), 'grantGear puts drops into the village gear warehouse');
  ok(src.includes("rollGearDrop('boss')") && src.includes("rollGearDrop('monster')") && src.includes("rollGearDrop('dungeon')"), 'boss/monster/dungeon drop hooks exist');
  ok(src.includes('GEAR_DROP.quest[state.quest.index]'), 'chapter quests grant their assigned gear');
}

// ── 11. 2026-12-25 全職業專屬套裝＋原創高自由度散裝＋完整六階金字塔：382 件裝備、42 套裝、18×18 雙詞綴與 5 大進階詞條 ──
{
  const uniques = Object.values(EQUIPMENT).filter(it => it.tier === 'unique');
  ok(Object.keys(EQUIPMENT).length >= 382, `at least 382 total equipment items (got ${Object.keys(EQUIPMENT).length})`);
  ok(uniques.length >= 329, `at least 329 non-starter non-iron items (got ${uniques.length})`);
  const iconicStandalones = uniques.filter(it => it.iconic && !it.setId);
  const allStandalones = uniques.filter(it => !it.setId);
  ok(iconicStandalones.length >= 30, `at least 30 original iconic standalone pieces (got ${iconicStandalones.length})`);
  ok(allStandalones.length >= 130, `at least 130 standalone non-set pieces (got ${allStandalones.length})`);
  // 確保每一件非初始裝備都有實際正向用途（沒有 0 數值廢裝）
  for (const it of uniques) {
    const s = it.stats || {};
    const posPower = (s.atk || 0) + (s.hp || 0) + (s.def || 0)
      + Object.entries(s).filter(([k, v]) => !['atk', 'hp', 'def'].includes(k) && v > 0).length * 10;
    ok(posPower > 0, `${it.id} has meaningful positive stats (not junk)`);
  }
  ok(Object.keys(GEAR_SETS).length === 42, '42 themed & class gear sets defined');
  ok(Object.keys(GEAR_AFFIXES).length === 18, '18 gear prefixes defined');
  ok(Object.keys(GEAR_SUFFIXES).length === 18, '18 gear suffixes defined');
  ok(Object.keys(GEAR_QUALITIES).length === 6, '6 gear quality tiers defined');
  ok(ADVANCED_CRAFT_SERIES.length === 5, '5 advanced craft series (bronze/runesteel/mithril/dragonscale/celestial)');
  eq(advancedCraftCost('nonexistent_item'), null, 'advancedCraftCost returns null for unknown item');
  eq(advancedCraftCost('archer_bow'), null, 'advancedCraftCost returns null for non-advanced starter item');
  const matCostVal = c => Object.entries(c).reduce((n, [k, v]) => n + (MATERIALS[k] ? v * MATERIALS[k].price : 0), 0);
  const validCostKey = k => !!MATERIALS[k] || k === 'gold' || k === 'gems';
  for (const ser of ADVANCED_CRAFT_SERIES) {
    const bySlot = {};
    for (const iid of ser.items) {
      const it = EQUIPMENT[iid], cost = advancedCraftCost(iid);
      ok(!!cost && Object.keys(cost).length >= 3, `${iid} has advancedCraftCost`);
      for (const [k, v] of Object.entries(cost)) {
        ok(validCostKey(k), `${iid} cost key ${k} is valid`);
        ok(Number.isInteger(v) && v > 0, `${iid} cost ${k}=${v} is positive integer (no 0-value keys)`);
      }
      if (ser.budget.gems === 0) eq(cost.gems, undefined, `${iid} omits gems when budget.gems=0`);
      const craftMatVal = matCostVal(cost);
      const salMatVal = matCostVal(it.salvage);
      ok(it.sell < cost.gold + craftMatVal, `${iid} sell (${it.sell}) < craft gold+mats (${cost.gold + craftMatVal})`);
      ok(salMatVal < craftMatVal * 0.65, `${iid} salvage (${salMatVal}) < 65% of craft mats (${craftMatVal})`);
      // 分解返還的材料種類與實際鍛造材料一致
      const craftMatKeys = Object.keys(cost).filter(k => !!MATERIALS[k]).sort();
      const salMatKeys = Object.keys(it.salvage).sort();
      eq(salMatKeys, craftMatKeys, `${iid} salvage material keys match craft material keys`);
      if (it.slot !== 'weapon') bySlot[it.slot] = { gold: cost.gold, matVal: craftMatVal, gems: cost.gems || 0 };
    }
    // 防具部位權重拉開：胸甲 > 腿甲 > 頭盔 > 靴／腰帶／手套
    ok(bySlot.chest.gold > bySlot.legs.gold && bySlot.legs.gold > bySlot.helm.gold && bySlot.helm.gold > bySlot.boots.gold,
      `${ser.id} armor gold order chest > legs > helm > small`);
    ok(bySlot.chest.matVal > bySlot.legs.matVal && bySlot.legs.matVal > bySlot.helm.matVal && bySlot.helm.matVal > bySlot.belt.matVal,
      `${ser.id} armor material value order chest > legs > helm > small`);
    ok(bySlot.chest.gems >= bySlot.legs.gems && bySlot.legs.gems >= bySlot.helm.gems && bySlot.helm.gems >= bySlot.boots.gems,
      `${ser.id} armor gems order chest >= legs >= helm >= small`);
  }
  ok(CONSUMABLE_KEYS.length === 16, '16 usable consumable items defined');
  for (const rKey of ['common', 'uncommon', 'rare', 'heroic', 'legendary', 'mythic']) {
    ok((GEAR_BY_RARITY[rKey] || []).length >= 6, `rarity pool ${rKey} has items (${(GEAR_BY_RARITY[rKey] || []).length})`);
  }
  // 每個職業都必須有初階(uncommon)→中階(rare)→高階(heroic)→神話(mythic)四階專屬裝備
  for (const c of CLASSES) {
    for (const rar of ['uncommon', 'rare', 'heroic', 'mythic']) {
      const clsItems = uniques.filter(it => it.classId === c.id && it.rarity === rar);
      ok(clsItems.length >= 4, `${c.id} has 4+ class-exclusive ${rar} pieces (got ${clsItems.length})`);
    }
  }

  const gx = createGame();
  const berserker = gx.state.hunters.find(h => h.classId === 'berserker');
  const baseAtk = berserker.attack, baseHp = berserker.maxHp;

  // 穿上神話終極武器（帶品質+星級+雙詞綴）+ 4 件混沌神域套裝 → 驗證所有層次正確疊加
  gx.state.gearStorage.push(
    { uid: 'u1', itemId: 'mythic_excalibur', affix: 'fierce', suffix: 'eclipse', quality: 'mythic', stars: 3 },
    { uid: 'u2', itemId: 'chaos_helm' },
    { uid: 'u3', itemId: 'chaos_chest' },
    { uid: 'u4', itemId: 'chaos_legs' },
    { uid: 'u5', itemId: 'chaos_gloves' },
  );
  for (const uid of ['u1', 'u2', 'u3', 'u4', 'u5']) ok(gx.equipFromStorage(berserker.id, uid).ok, `equip unique ${uid}`);
  ok(berserker.equipment.weapon === true, 'mythic weapon enables enhancement flag');
  ok(berserker.attack > baseAtk * 3, 'mythic weapon + quality + stars + dual affixes + chaos 4pc boosts attack significantly');
  ok(berserker.maxHp > baseHp, 'chaos armor raises maxHp');
  const sets = gx.activeSetsOf(berserker.id);
  eq(sets.length, 1, '1 active set');
  eq(sets[0].setId, 'chaos', 'chaos set detected');
  eq(sets[0].count, 4, '4 pieces worn');
  eq(sets[0].active.length, 2, 'both 2pc and 4pc bonuses active');
  const wv = gearItemView(berserker.gear.weapon);
  eq(wv.affix, 'fierce', 'gearItemView resolves prefix on unique item');
  eq(wv.suffix, 'eclipse', 'gearItemView resolves suffix on unique item');
  eq(wv.quality, 'mythic', 'gearItemView resolves quality on unique item');
  eq(wv.stars, 3, 'gearItemView resolves stars on unique item');

  // 道具製作、全村增益藥劑、星輝磨刀石、升星結晶、鍛造秘石、後綴銘刻卷軸、秘傳鍛造、神話寶箱與圖鑑收集
  gx.cheat('resources');
  gx.cheat('buildings');
  gx.state.dungeon.bestFloor = 50;
  ok(gx.craftAdvancedGear('celestial_sword').ok, 'craftAdvancedGear unlocks and forges celestial_sword');
  ok(gx.gearCodexSummary().count >= 1, 'craftAdvancedGear records item in gearCodex');

  ok(gx.craftItem('atk_elixir', 2).ok, 'craft atk_elixir');
  eq(gx.state.items.atk_elixir, 2, 'atk_elixir stored in state.items');
  const atkBeforeBuff = berserker.attack;
  ok(gx.useItem('atk_elixir').ok, 'use atk_elixir activates village buff');
  ok(gx.state.villageBuffs.atk && gx.state.villageBuffs.atk.left > 0, 'villageBuffs.atk active');
  ok(berserker.attack > atkBeforeBuff, 'atk_elixir raises hunter attack');

  ok(gx.craftItem('whetstone', 1).ok, 'craft whetstone');
  ok(gx.useItem('whetstone', berserker.id).ok, 'whetstone enhances mythic weapon');
  eq(berserker.weaponLevel, 1, 'weaponLevel incremented to +1');

  ok(gx.craftItem('star_stone', 1).ok, 'craft star_stone');
  ok(gx.starUpGear({ hunterId: berserker.id, slot: 'weapon' }).ok, 'starUpGear raises weapon stars');
  eq(berserker.gear.weapon.stars, 4, 'weapon stars incremented 3 -> 4');

  ok(gx.craftItem('reforge_stone', 1).ok, 'craft reforge_stone');
  const rf = gx.reforgeGear({ hunterId: berserker.id, slot: 'helm' });
  ok(rf.ok && !!berserker.gear.helm.affix, 'reforge_stone assigns prefix to equipped helm');

  ok(gx.craftItem('suffix_scroll', 1).ok, 'craft suffix_scroll');
  const sf = gx.engraveSuffix({ hunterId: berserker.id, slot: 'helm' });
  ok(sf.ok && !!berserker.gear.helm.suffix, 'suffix_scroll engraves suffix onto equipped helm');

  ok(gx.craftItem('mythic_chest', 1).ok, 'craft mythic_chest');
  const beforeStorage = gx.state.gearStorage.length;
  const openRes = gx.useItem('mythic_chest');
  ok(openRes.ok && gx.state.gearStorage.length === beforeStorage + 1, 'opening mythic_chest adds gear to warehouse');
  const dropped = gx.state.gearStorage.at(-1);
  ok(!!dropped.affix && !!dropped.suffix && !!dropped.quality, 'mythic_chest gear rolls quality + dual affixes');

  ok(gx.craftItem('traveler_chest', 1).ok, 'craft traveler_chest');
  ok(gx.useItem('traveler_chest').ok, 'open traveler_chest succeeds');

  // 白裝可正常裝備並提供基礎數值（高於 0 數值初始裝），但不會計入稀有圖鑑加成
  const codexBeforeWhite = gx.gearCodexSummary().count;
  const archer = gx.state.hunters.find(h => h.classId === 'archer');
  const archerBaseAtk = archer.attack;
  gx.state.gearStorage.push({ uid: 'w1', itemId: 'white_bow' });
  ok(gx.equipFromStorage(archer.id, 'w1').ok, 'equip white_bow');
  ok(archer.attack > archerBaseAtk, 'white_bow increases archer attack above starter');
  eq(gx.gearCodexSummary().count, codexBeforeWhite, 'common white gear does not inflate rare gearCodex');

  // 職業專屬防具限制與 5 大進階詞條屬性（cdr, dmgRed, thorns, bossDmg, xpPct）驗證
  const pal = gx.state.hunters.find(h => h.classId === 'paladin');
  const sor = gx.state.hunters.find(h => h.classId === 'sorcerer');
  ok(canWield('cls_pal_4_chest', 'paladin'), 'paladin can wield paladin-exclusive mythic chest');
  ok(!canWield('cls_pal_4_chest', 'sorcerer'), 'sorcerer cannot wield paladin-exclusive chest');
  gx.state.gearStorage.push(
    { uid: 'cp1', itemId: 'cls_pal_4_weapon', affix: 'slayer', suffix: 'chronos' },
    { uid: 'cp2', itemId: 'cls_pal_4_helm', affix: 'aegis', suffix: 'sage' },
    { uid: 'cp3', itemId: 'cls_pal_4_chest' },
    { uid: 'cp4', itemId: 'cls_pal_4_legs' },
  );
  ok(!gx.equipFromStorage(sor.id, 'cp3').ok, 'equipFromStorage rejects cross-class exclusive armor');
  const cdBefore = skillSlotCd(pal, { slot: 0, cd: 12 });
  for (const uid of ['cp1', 'cp2', 'cp3', 'cp4']) ok(gx.equipFromStorage(pal.id, uid).ok, `paladin equips ${uid}`);
  ok(pal.cdr > 0.25, 'paladin mythic set + chronos grants high CDR');
  ok(skillSlotCd(pal, { slot: 0, cd: 12 }) < cdBefore, 'CDR actively reduces skillSlotCd');
  ok(pal.dmgRed > 0.25, 'paladin mythic set + aegis grants dmgRed');
  ok(pal.thorns > 0.5, 'paladin mythic set grants thorns');
  ok(pal.bossDmg > 0.3, 'paladin weapon + slayer grants bossDmg');
  ok(pal.xpPct >= 0.22, 'sage suffix grants xpPct');

  // Save/load preserves quality, stars, prefix, suffix, items, villageBuffs, and gearCodex
  const snap = gx.serialize();
  const gx2 = createGame(snap);
  const b2 = gx2.state.hunters.find(h => h.id === berserker.id);
  eq(b2.gear.weapon.affix, 'fierce', 'equipped weapon prefix survives save/load');
  eq(b2.gear.weapon.suffix, 'eclipse', 'equipped weapon suffix survives save/load');
  eq(b2.gear.weapon.quality, 'mythic', 'equipped weapon quality survives save/load');
  eq(b2.gear.weapon.stars, 4, 'equipped weapon stars survive save/load');
  eq(b2.gear.helm.affix, berserker.gear.helm.affix, 'reforged helm prefix survives save/load');
  eq(b2.gear.helm.suffix, berserker.gear.helm.suffix, 'engraved helm suffix survives save/load');
  eq(gx2.state.items.atk_elixir, 1, 'state.items survives save/load');
  ok(gx2.state.villageBuffs.atk && gx2.state.villageBuffs.atk.left > 0, 'state.villageBuffs survives save/load');
  ok(gx2.gearCodexSummary().count >= 5, 'gearCodex survives save/load and backfills equipped unique gear');
}

console.log(`test-gear: ${passed} passed`);
