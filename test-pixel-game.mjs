import { vdir4, dirSuffix, leftRow, rows4, fromScreen, toScreen, quantize4, quantize4Stable, facingOk, screenAngle, DIR4_CENTER_DEG, QUADRANT_OFFSET_DEG, FACING_HYSTERESIS_DEG } from './src/dir4.js';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createGame, inspectSave, OFFLINE, AUTO_TRAIN, ENEMIES, MOUNT_SPEED_MULT, isRideable, hunterGender, GENDERS, nameGender, NAME_GENDER, affinityNeed, recruitChance, affinityStart } from './src/pixel-game.js';
import { doorStand, buildingSolid } from './src/landscape-layout.js';
import { blockCenter, VILLAGE_BOUNDS } from './src/village-grid.js';
import { AFFINITY, BUILDINGS, CLASSES, CLASS_ARMOR_WEIGHT, MATERIALS, MERCHANT, PROMOTE, PRODUCTS, RECIPES, RARITIES, PILOT_ATTACK, AI_ATTACK_LOCK, KITE, GEAR_TIER_MAX, gearAt, EQUIPMENT, CLASS_STARTER, EQUIP_SLOTS, GEAR_SLOTS, gearItemView, dungeonGearGrade, GEAR_DROP, craftWeaponFor, recipeItemId } from './src/pixel-data.js';
// 2026-11-24 鍛造武器分類型:某職業能買/能拿的武器配方 id(sword/hammer/bow/staff/dagger)
const wRecipe = classId => RECIPES.find(r => r.item === craftWeaponFor(classId)).id;
import { WORLD, REGIONS, regionAt, regionEdge, regionCenter, regionContains, walkable, VILLAGE_LOOP, inVillage, randomRegionPoint } from './src/overworld.js';
import { EXITS } from './src/village-grid.js';
import { MONSTER_RANGED, MONSTER_SPEED_MULT, MONSTER_ATTACK_RATE, REGION_DENSITY, DIFFICULTIES } from './src/pixel-data.js';
import { pickHeroLine, CHATTER_LINES } from './src/hero-chatter.js';
import { REALTIME } from './src/pixel-data.js';
import { isRealNight, localDayIndex, agoText, waitText, playTimeText } from './src/real-clock.js';
// 2026-11-26 拿掉日夜:「隔天」類規則看真實時間 → 測試一律注入時鐘(不看 Date.now,結果可重現)
const T0 = Date.UTC(2026, 10, 26, 4, 0, 0);   // 固定起點(毫秒)
function fakeClock(start = T0) { const c = { t: start, now: () => c.t, add: ms => { c.t += ms; } }; return c; }
import { REGION_MONSTERS, MONSTER_NAME, MONSTER_LORE } from './src/lore.js';

function run(game, seconds, quiet = false, inspect = null) {
  for (let i = 0; i < Math.ceil(seconds * 10); i++) {
    if (quiet) { game.state.enemies = []; game.state.spawnTimer = 0; }
    game.tick(0.1); inspect?.(game.state);
  }
}
function isolate(game) {
  const h = game.state.hunters[0]; game.state.hunters = [h];
  h.hp = h.maxHp; h.satiety = h.mood = h.stamina = 100; h.task = null; h.route = []; h.rallying = false; h.lastTownVisit = 0;
  for (const key of Object.keys(h.inventory)) h.inventory[key] = 0;
  game.state.enemies = []; return h;
}
const MATERIAL_KEYS_T = Object.keys(MATERIALS);
function totalMoney(g) { return g.state.gold + g.state.hunters.reduce((sum, h) => sum + h.gold, 0); }
function assertFiniteEconomy(s) {
  for (const key of ['gold', 'wood', 'ore', 'flour', 'cloth', 'leather', 'herb', 'gems']) assert.ok(Number.isFinite(s[key]) && s[key] >= 0, `${key} remains nonnegative`);
  for (const amount of Object.values(s.stocks)) assert.ok(Number.isFinite(amount) && amount >= 0);
  for (const h of s.hunters) {
    assert.ok(Number.isFinite(h.x) && Number.isFinite(h.z) && Number.isFinite(h.hp));
    assert.ok(h.hp >= 0 && h.hp <= h.maxHp + 1e-6);
    assert.ok(h.gold >= 0); assert.ok(Object.values(h.inventory).every(n => n >= 0));
    for (const key of ['satiety', 'mood', 'stamina']) assert.ok(h[key] >= 0 && h[key] <= 100, `${key} bounded`);
  }
}

const g = createGame();
assert.equal(g.state.version, 4); assert.equal(g.state.hunters.length, CLASSES.length); assert.equal(new Set(g.state.hunters.map(h => h.classId)).size, CLASSES.length);   // 2026-10-28 使用者:開局預設各職業一隻
assert.equal(g.state.gold, 1500); assert.equal(g.state.capacity, Math.max(8, CLASSES.length + 2));
// 2026-11-25 旅人/訪客取消:沒有 state.visitors;流浪英雄每個職業一位,都帶起始好感度(依 id 雜湊),至少一位是普通稀有度(第 1 章開局就做得到)
assert.equal(g.state.visitors, undefined, 'no visitor board any more');
assert.equal(g.state.wanderers.length, CLASSES.length);
assert.ok(g.state.wanderers.every(w => w.affinity >= AFFINITY.start[0] && w.affinity <= AFFINITY.start[1] && w.affinity === affinityStart(w.id) && w.recruitRetryAt === 0), 'wanderers start with a hashed affinity');
assert.ok(g.state.wanderers.some(w => w.rarity === 'normal'), 'the opening always has a normal-rarity wanderer');
assert.ok(g.state.hunters.every(h => h.gold === 100 && h.level >= 3 && h.level <= 5));
assert.equal(g.recruit('__proto__').ok, false); assert.equal(g.recruit('missing').ok, false);
{ // 邀請流浪英雄:好感度到門檻 = 100%、扣「職業 × 稀有度」金幣;加入後保留職業/稀有度/特性/等級/經驗/裝備(同一批物品實例)/個人金幣/背包
  const w = g.state.wanderers.find(x => x.rarity === 'normal'); w.affinity = affinityNeed(w.rarity); w.level = 7; w.xp = 3; w.gold = 345; w.inventory.ore = 6; w.skillLevel = 1;
  const gearUids = Object.values(w.gear).filter(Boolean).map(i => i.uid), cost = Math.round(CLASSES.find(c => c.id === w.classId).cost * RARITIES.find(r => r.id === w.rarity).mult);
  const q = g.recruitQuote(w.id); assert.equal(q.chance, 1); assert.equal(q.ok, true); assert.equal(q.cost, cost); assert.equal(q.need, AFFINITY.need.normal);
  const goldBeforeRecruit = g.state.gold, nW = g.state.wanderers.length;
  assert.equal(g.recruit(w.id).ok, true); assert.equal(g.state.gold, goldBeforeRecruit - cost);
  const h = g.state.hunters.at(-1);
  assert.equal(h.name, w.name); assert.equal(h.classId, w.classId); assert.equal(h.rarity, w.rarity); assert.equal(h.trait, w.trait); assert.equal(h.level, 7); assert.equal(h.xp, 3); assert.equal(h.skillLevel, 1);
  assert.equal(h.gold, 345, 'the wanderer keeps their own purse'); assert.equal(h.inventory.ore, 6, 'and their backpack');
  assert.deepEqual(Object.values(h.gear).filter(Boolean).map(i => i.uid), gearUids, 'same gear instances move over');
  assert.ok(/^h\d+$/.test(h.id) && h.hp === h.maxHp && h.affinity === undefined);
  assert.ok(!g.state.wanderers.includes(w), 'the wanderer leaves the field'); assert.equal(g.state.wanderers.length, Math.max(AFFINITY.min, nW - 1));
  assert.equal(g.state.recruited, 1); assert.equal(g.state.quest.complete, true);
}
assert.equal(g.claimQuest().ok, true); assert.equal(g.claimQuest().ok, false);
assert.equal(g.craft('food', 2).ok, true); assert.equal(g.state.stocks.food, 50); assert.equal(g.state.counts.foodCrafted, 20); assert.equal(g.claimQuest().ok, true);
assert.equal(g.craft('__proto__').ok, false); assert.equal(g.craft('food', -1).ok, false); assert.equal(g.craft('food', 0.5).ok, false);
assert.equal(g.setTradeRequest('ore', -1).ok, false); assert.equal(g.setTradeRequest('__proto__', 20).ok, false);

// ── 祭司(priest)是正式可招募職業(2026-10-27,原本只當流浪英雄):不在開局 5 人裡,但招募欄第一位保證是稀有祭司;
// 遠程施法(白袍金杖發聖光球,跟 pixel-world.js 的遠程後座/蓄力光一致);可存讀檔;舊存檔沒有祭司訪客會補上,舊的固定流浪祭司射程跟著更新。
{
  const PRIEST = CLASSES.find(c => c.id === 'priest');
  assert.ok(PRIEST && PRIEST.range > 3, 'priest is a ranged recruitable class');
  const pg = createGame();
  // 2026-10-28 使用者改規則:開局每個職業各一隻(祭司也在裡面)、流浪英雄也各一隻
  assert.equal(pg.state.hunters.length, CLASSES.length, 'the opening party has one hero per class');
  assert.deepEqual(pg.state.hunters.map(h => h.classId), CLASSES.map(c => c.id), 'opening party follows the class list order');
  assert.deepEqual(pg.state.wanderers.map(w => w.classId), CLASSES.map(c => c.id), 'wanderers cover every class too');
  const pw = pg.state.wanderers.find(w => w.classId === 'priest'); pw.affinity = 100; assert.equal(pg.recruit(pw.id).ok, true);
  const ph = pg.state.hunters.at(-1); assert.equal(ph.classId, 'priest', 'the invited wandering priest joins with its own class');
  assert.ok(!pg.state.wanderers.some(w => w.id === pw.id), 'the recruited wanderer leaves the field');
  assert.equal(pg.recruit('priest').ok, true, 'priest can also be hired by class id (dev/test path)'); assert.equal(pg.state.hunters.at(-1).classId, 'priest');
  const ph2 = pg.state.hunters.at(-1); ph2.level = 12;
  const pgLoad = createGame(pg.serialize()), lp = pgLoad.state.hunters.find(h => h.id === ph2.id);
  assert.ok(lp && lp.classId === 'priest' && lp.level === 12 && lp.range === PRIEST.range, 'a recruited priest survives save/load');
  assert.equal(pgLoad.state.hunters.length, CLASSES.length + 2);
  assert.equal(pgLoad.state.visitors, undefined);
  // 舊存檔:有訪客欄(2026-11-25 起不讀)、流浪英雄裡有一位舊版近戰射程(1.75)的固定流浪祭司
  const old = createGame().serialize();
  // 模擬「改版前」的存檔:隊伍裡還沒有祭司(新版開局已經每個職業一隻)
  old.hunters = old.hunters.filter(h => h.classId !== 'priest');
  old.visitors = [{ id: 'v1', classId: 'berserker', rarity: 'rare', trait: 'swift', cost: 130 }]; old.wanderers[0] = { ...old.wanderers[0], classId: 'priest', range: 1.75 };
  const migrated = createGame(old);
  assert.equal(migrated.state.visitors, undefined, 'old visitor boards are dropped on load');
  assert.equal(migrated.state.wanderers[0].classId, 'priest'); assert.equal(migrated.state.wanderers[0].range, PRIEST.range, 'the old melee wandering priest becomes ranged');
  // 野外 AI:祭司站在射程內遠遠出手(聖光球),不會走到近戰距離才打;普攻間隔 1.4 秒(快手 ×0.9)
  const pc = createGame(); pc.recruit('priest'); const pr = pc.state.hunters.at(-1); pc.state.hunters = [pr];   // 直接指定職業招募(開發／測試用路徑)
  pr.satiety = pr.mood = pr.stamina = 100; pr.hp = pr.maxHp;
  assert.equal(pc.exploreRegion('meadow').ok, true);
  const shots = [], timers = []; let lastAt = null;
  run(pc, 90, false, state => {
    pr.satiety = pr.mood = pr.stamina = 100; pr.hp = pr.maxHp;
    if (pr.atkAt != null && pr.atkAt !== lastAt) { lastAt = pr.atkAt; shots.push(Math.hypot(pr.atkX - pr.x, pr.atkZ - pr.z)); timers.push(pr.attackTimer); }
  });
  assert.ok(shots.length >= 3, `the priest attacks in the field (${shots.length})`);
  assert.ok(shots.some(d => d > 2.2), `the priest attacks from range (max ${Math.max(...shots).toFixed(2)})`);
  const interval = 1.4 * (pr.trait === 'swift' ? 0.9 : 1);
  assert.ok(timers.every(t => t <= interval + 1e-9) && timers.some(t => t > interval - 0.11), `priest attack interval is ${interval} (${timers.map(t => t.toFixed(2)).join('/')})`);
}

const service = createGame(), hungry = isolate(service);
const restaurant=BUILDINGS.find(b=>b.id==='restaurant');
const mealDoor=doorStand(restaurant,restaurant);
Object.assign(hungry,mealDoor); hungry.satiety = 5;
const serviceTotal = totalMoney(service), serviceGold = service.state.gold, mealStock = service.state.stocks.food;
run(service, 8, true);
assert.equal(service.state.stocks.food, mealStock - 1); assert.equal(service.state.gold, serviceGold + PRODUCTS.food.price); assert.equal(totalMoney(service), serviceTotal);
assert.ok(hungry.satiety > 65); assert.equal(service.state.counts.services, 1);
const serviceSave = createGame(), diner = isolate(serviceSave); Object.assign(diner,mealDoor); diner.satiety = 5; run(serviceSave, 1, true);
assert.equal(diner.serviceStarted, true); const paidGold = serviceSave.state.gold, paidStock = serviceSave.state.stocks.food;
const resumedService = createGame(serviceSave.serialize()); run(resumedService, 4, true);
assert.equal(resumedService.state.gold, paidGold, 'Reload does not double-charge an in-progress meal'); assert.equal(resumedService.state.stocks.food, paidStock); assert.ok(resumedService.state.hunters[0].satiety > 65);
const basics = createGame(), broke = isolate(basics); Object.assign(broke,mealDoor); broke.satiety = 0; broke.gold = 0;
const basicGold = basics.state.gold, basicStock = basics.state.stocks.food; run(basics, 9, true);
assert.equal(basics.state.gold, basicGold); assert.equal(basics.state.stocks.food, basicStock); assert.ok(broke.satiety > 55); assert.equal(basics.state.counts.basicServices, 1);
const noStock = createGame(), stranded = isolate(noStock); Object.assign(stranded,mealDoor); stranded.satiety = 0; noStock.state.stocks.food = 0; run(noStock, 9, true);
assert.ok(stranded.satiety > 55, 'Emergency basics avoid empty-stock deadlock'); assert.equal(noStock.state.stocks.food, 0); assert.equal(noStock.state.gold, 1500);

const trading = createGame(), merchant = isolate(trading),market=BUILDINGS.find(b=>b.id==='trading'); const marketDoor=doorStand(market,market); trading.state.time = 100; Object.assign(merchant,marketDoor); merchant.inventory.ore = 20;
assert.equal(trading.setTradeRequest('ore', 10).ok, true); const tradeTotal = totalMoney(trading), townOre = trading.state.ore;
run(trading, 4, true); assert.equal(merchant.inventory.ore, 10); assert.equal(trading.state.ore, townOre + 10); assert.equal(trading.state.tradeRequests.ore, 0);
assert.equal(trading.state.gold, 1470); assert.equal(merchant.gold, 130); assert.equal(totalMoney(trading), tradeTotal); assert.equal(trading.state.counts.traded, 10);
const poorTown = createGame(), seller = isolate(poorTown); poorTown.state.time = 100; poorTown.state.gold = 4; Object.assign(seller,marketDoor); seller.inventory.ore = 20;
run(poorTown, 4, true); assert.equal(poorTown.state.gold, 1); assert.equal(seller.inventory.ore, 19); assert.equal(seller.gold, 103);
{ // 2026-11-24 持續收購 = 維持庫存 N(B1):庫存低於 N 才收、一次最多收到剛好 N、不扣設定值;一般收購照舊買滿就停;金幣永遠不會變負
  const g = createGame(), h = isolate(g); g.state.time = 100; Object.assign(h, marketDoor); h.inventory.ore = 30;
  assert.deepEqual(Object.values(g.state.tradeStanding), MATERIAL_KEYS_T.map(() => false), 'new villages start with standing orders off');
  assert.equal(g.setTradeStanding('ore', 'yes').ok, false); assert.equal(g.setTradeStanding('__proto__', true).ok, false);
  g.state.ore = 5; assert.equal(g.setTradeStanding('ore', true).ok, true); const msg = g.setTradeRequest('ore', 20); assert.ok(msg.ok && msg.message.includes('維持庫存 20 份'), msg.message);
  const money0 = totalMoney(g), N = 20, notAbove = st => assert.ok(st.ore <= N, `standing buys never push stock above N (${st.ore})`);
  run(g, 6, true, notAbove); assert.equal(g.state.ore, N, 'buys exactly up to N'); assert.equal(h.inventory.ore, 15); assert.equal(g.state.counts.traded, 15);
  assert.equal(g.state.tradeRequests.ore, N, 'the setting is the stock to keep, not consumed'); assert.equal(totalMoney(g), money0, 'trading only moves gold between village and hunter');
  run(g, 6, true, notAbove); assert.equal(g.state.counts.traded, 15, 'stock at N → no more buying'); assert.equal(h.inventory.ore, 15);
  { const x = createGame(), y = isolate(x); x.state.time = 100; Object.assign(y, marketDoor); y.inventory.ore = 15; x.state.ore = 12;   // 用掉一些(製作/建設)→ 下一位回村的賣家補回 N
    x.setTradeStanding('ore', true); x.setTradeRequest('ore', N); run(x, 6, true, notAbove);
    assert.equal(x.state.ore, N, 'used stock is topped back up to N'); assert.equal(x.state.counts.traded, 8); assert.equal(y.inventory.ore, 7); }
  // 庫存本來就高於 N(例如舊版買太多):持續收購完全不買,庫存不會被往下動
  { const x = createGame(), y = isolate(x); x.state.time = 100; Object.assign(y, marketDoor); y.inventory.wood = 40; x.state.wood = 900;
    x.setTradeStanding('wood', true); x.setTradeRequest('wood', 50); run(x, 6, true); assert.equal(x.state.counts.traded, 0); assert.equal(x.state.wood, 900); assert.equal(y.inventory.wood, 40); }
  assert.equal(g.setTradeStanding('ore', false).ok, true); assert.equal(g.state.tradeRequests.ore, N, 'turning standing off keeps the number');
  { const x = createGame(), y = isolate(x); x.state.time = 100; Object.assign(y, marketDoor); y.inventory.ore = 30; x.setTradeStanding('ore', true); x.setTradeRequest('ore', 10); x.setTradeStanding('ore', false);
    run(x, 6, true); assert.equal(x.state.tradeRequests.ore, 0, 'standing off → one-off order runs down again'); assert.equal(y.inventory.ore, 20); }
  // 金庫保留額:持續收購只花「金庫 − 保留額」。保留額固定 500(2026-11-18);金庫比保留額多 7 → 只買 2 份(單價 3),停在保留額＋1,不再往下買
  const p = createGame(), s = isolate(p); p.state.time = 100; const R = p.tradeReserve(); assert.equal(R, 500, 'hall Lv.1 keeps 500 gold');
  p.state.buildings.hall = 5; assert.equal(p.tradeReserve(), 500, 'the reserve no longer grows with the hall, so standing orders keep working late game'); p.state.buildings.hall = 1;
  p.state.gold = R + 7; Object.assign(s, marketDoor); s.inventory.ore = 50;
  p.setTradeRequest('ore', 999); p.setTradeStanding('ore', true); run(p, 10, true, st => assert.ok(st.gold >= R, `standing never dips below the reserve (${st.gold})`));
  assert.equal(p.state.gold, R + 1); assert.equal(s.inventory.ore, 48); assert.equal(p.state.tradeRequests.ore, 999); assertFiniteEconomy(p.state);
  // 金庫剛好在保留額:持續收購完全不買,獵人也不會因為「可以交易」而跑去交易所(tradeAvailable 同一條規則)
  const q = createGame(), t = isolate(q); q.state.time = 100; q.state.gold = q.tradeReserve(); Object.assign(t, marketDoor); t.inventory.ore = 50;
  q.setTradeRequest('ore', 999); q.setTradeStanding('ore', true); run(q, 6, true);
  assert.equal(q.state.gold, q.tradeReserve()); assert.equal(t.inventory.ore, 50); assert.equal(q.state.counts.traded, 0);
  // 一般委託不受保留額影響:同樣只剩保留額的金庫,關掉持續收購 → 照舊買(可花到 0 以上,不會變負)
  const u = createGame(), v = isolate(u); u.state.time = 100; u.state.gold = u.tradeReserve(); Object.assign(v, marketDoor); v.inventory.ore = 50;
  u.setTradeRequest('ore', 200); run(u, 4, true, st => assert.ok(st.gold >= 0));
  assert.equal(u.state.counts.traded, 50, 'one-off orders still buy below the reserve'); assert.equal(u.state.gold, u.tradeReserve() - 150); assertFiniteEconomy(u.state);
  // 存檔:持續收購會存下來;舊存檔(沒有這個欄位)載入後全部關閉;亂值只認 true
  const saved = g.serialize(); saved.tradeStanding.wood = true; const re = createGame(saved); assert.equal(re.state.tradeStanding.wood, true); assert.equal(re.state.tradeStanding.ore, false);
  const old = g.serialize(); delete old.tradeStanding; old.tradeRequests.ore = 25; const legacy = createGame(old);
  assert.ok(MATERIAL_KEYS_T.every(k => legacy.state.tradeStanding[k] === false), 'old saves load with standing off'); assert.equal(legacy.state.tradeRequests.ore, 25);
  const junk = createGame({ ...g.serialize(), tradeStanding: { ore: 'true', wood: 1, herb: true, __proto__: { cloth: true } } });
  assert.equal(junk.state.tradeStanding.ore, false); assert.equal(junk.state.tradeStanding.wood, false); assert.equal(junk.state.tradeStanding.herb, true); assert.equal(junk.state.tradeStanding.cloth, false);
  assert.equal(createGame({ ...g.serialize(), tradeStanding: 'x' }).state.tradeStanding.ore, false);
}
{ // 離線外推 × 收購:一般委託買滿就停(不照速率無上限地乘);持續收購照速率外推,但以村莊金幣為上限,金幣不變負
  const g = createGame(), h = isolate(g); g.state.time = 100; g.state.wanderers = []; Object.assign(h, marketDoor); h.inventory.ore = 20;
  for (const k of MATERIAL_KEYS_T) g.state.tradeRequests[k] = 0; g.setTradeRequest('ore', 10);
  const snap = g.offlineSnapshot(); g.simulate(OFFLINE.sample); assert.equal(g.state.tradeRequests.ore, 0); assert.equal(g.state.counts.traded - snap.counts.traded, 10);
  g.offlineFinish(snap, 3 * 3600); assert.equal(g.state.counts.traded - snap.counts.traded, 10, 'finished one-shot order is not extrapolated');
  assert.equal(g.state.tradeRequests.ore, 0); assertFiniteEconomy(g.state);
  // 2026-11-24 持續收購 = 維持庫存 N(B1):離線外推也以「N − 庫存」為上限,而且不低於保留額
  //   村莊鐵礦 0、N = 300、賣家背包 200 → 取樣期收 200 份(庫存 200);外推最多再收 100 份補到 300,金庫最多再花 300 金(剛好到保留額)
  const s = createGame(), b = isolate(s); s.state.time = 100; s.state.wanderers = []; Object.assign(b, marketDoor); b.inventory.ore = 200; const R = s.tradeReserve(); s.state.gold = R + 900; s.state.ore = 0;
  for (const k of MATERIAL_KEYS_T) s.state.tradeRequests[k] = 0; s.setTradeStanding('ore', true); s.setTradeRequest('ore', 300);
  const sn = s.offlineSnapshot(); s.simulate(OFFLINE.sample); assert.equal(s.state.counts.traded - sn.counts.traded, 200); assert.equal(s.state.ore, 200);
  s.offlineFinish(sn, 3 * 3600); const extra = s.state.counts.traded - sn.counts.traded - 200;
  assert.ok(extra > 0, 'standing order keeps buying offline while stock is below N'); assert.ok(extra <= 100, `offline buys at most N − stock (${extra})`);
  assert.ok(s.state.ore <= 300, `offline stock never exceeds N (${s.state.ore})`); assert.ok(s.state.gold >= R, `village never spends below the reserve (${s.state.gold})`);
  assert.equal(s.state.tradeRequests.ore, 300); assertFiniteEconomy(s.state);
  // 一般委託離線不受保留額影響:取樣期買 20 份後金庫已低於保留額,外推照樣把剩下的 40 份買完,金幣不變負
  const o = createGame(), c = isolate(o); o.state.time = 100; o.state.wanderers = []; Object.assign(c, marketDoor); c.inventory.ore = 20; o.state.gold = 200;
  for (const k of MATERIAL_KEYS_T) o.state.tradeRequests[k] = 0; o.setTradeRequest('ore', 60);
  const on = o.offlineSnapshot(); o.simulate(OFFLINE.sample); assert.equal(o.state.counts.traded - on.counts.traded, 20); assert.ok(o.state.gold < o.tradeReserve());
  o.offlineFinish(on, 3 * 3600); assert.equal(o.state.counts.traded - on.counts.traded, 60, 'one-off order finishes offline below the reserve');
  assert.equal(o.state.tradeRequests.ore, 0); assertFiniteEconomy(o.state);
  // 一般＋持續同時開:離線先結一般委託(可花到保留額以下),持續收購只花保留額以上的部分 → 一般委託把金庫花到保留額以下後,持續收購外推 0 份
  const m = createGame(), d = isolate(m); m.state.time = 100; m.state.wanderers = []; Object.assign(d, marketDoor); d.inventory.ore = 40; d.inventory.wood = 40; m.state.gold = m.tradeReserve() + 300;
  for (const k of MATERIAL_KEYS_T) m.state.tradeRequests[k] = 0; m.setTradeRequest('ore', 999); m.setTradeRequest('wood', 200); m.setTradeStanding('ore', true);
  // 取樣期用安靜模式(不刷魔物 → 沒有野外收入),外推時金庫只受收購影響,結果可精確預期
  //   (2026-11-18 取樣拉長到 240 秒後獵人會在取樣期肚子餓去吃飯 → 商品庫存清空,只能用免費的基本服務,金庫才不會多出服務費)
  for (const k of Object.keys(m.state.stocks)) m.state.stocks[k] = 0;
  const mn = m.offlineSnapshot(), ore0 = m.state.ore; run(m, OFFLINE.sample, true); const oreS = m.state.ore - ore0, woodLeft = m.state.tradeRequests.wood, tradedS = m.state.counts.traded - mn.counts.traded;
  assert.equal(oreS, 40); assert.ok(woodLeft > 0 && woodLeft <= 160); assert.ok(m.state.gold >= m.tradeReserve() && m.state.gold < m.tradeReserve() + 2 * woodLeft, `sample leaves gold just above the reserve (${m.state.gold})`);
  m.offlineFinish(mn, 3 * 3600); assert.equal(m.state.tradeRequests.wood, 0, 'one-off wood order completes offline'); assert.equal(m.state.tradeRequests.ore, 999);
  assert.ok(m.state.gold >= 0 && m.state.gold < m.tradeReserve(), `one-off spent into the reserve, never negative (${m.state.gold})`);
  assert.equal(m.state.counts.traded - mn.counts.traded, tradedS + woodLeft, 'no standing ore extrapolated once gold is below the reserve'); assertFiniteEconomy(m.state);
}
{ // 2026-11-17 倒楣的取樣:金庫比保留額低 2000 → 取樣期金庫一直低於保留額,持續收購 0 份成交;
  // 但外推期間的收入會把金庫推過保留額 → 照「取樣期撿到的材料」估收購量,花到保留額為止(以前整整 8 小時 0 份材料、金庫堆到 14 萬)
  // A/B/C 是同一個(確定性)村莊:B 外推前把收購量歸 0(不買),C 的維持庫存只比現有多 5 份(2026-11-24 起持續收購 = 維持庫存 N)
  // 2026-11-18:離線服務收入以庫存為上限 → 這裡備足庫存(玩家離線前做了大量商品),外推期間才有持續的服務收入;
  //   取樣拉長到 240 秒 → 金庫從保留額 − 2000 起算,取樣期才不會被服務費推過保留額(2026-11-18 保留額固定 500,所以起點是 −1500,只用來重現這個情境)
  const make = () => { const g = createGame(); g.state.buildings.hall = 5; for (const h of g.state.hunters) h.huntRegion = 'meadow'; for (const k of MATERIAL_KEYS_T) g.state.tradeStanding[k] = true; run(g, 20);
    for (const k of Object.keys(g.state.stocks)) g.state.stocks[k] = 1e5; g.state.gold = g.tradeReserve() - 2000; const snap = g.offlineSnapshot(); g.simulate(OFFLINE.sample); return { g, snap }; };
  const money = g => g.state.gold + g.state.hunters.reduce((n, h) => n + h.gold, 0) + (g.state.wanderers || []).reduce((n, w) => n + w.gold, 0);
  const mats = g => MATERIAL_KEYS_T.reduce((n, k) => n + g.state[k], 0), traded = x => x.g.state.counts.traded - x.snap.counts.traded;
  const A = make(), B = make(), C = make();
  assert.equal(money(A.g), money(B.g), 'same deterministic sample'); assert.equal(mats(A.g), mats(B.g));
  assert.equal(traded(A), 0, 'unlucky sample: no standing trade at all'); assert.ok(A.g.state.gold < A.g.tradeReserve(), `sample stays below the reserve (${A.g.state.gold})`);
  const ROOM = 400, N = {};
  for (const k of MATERIAL_KEYS_T) { N[k] = Math.floor(A.g.state[k]) + ROOM; A.g.state.tradeRequests[k] = N[k]; B.g.state.tradeRequests[k] = 0; C.g.state.tradeRequests[k] = Math.floor(C.g.state[k]) + 5; }
  for (const x of [A, B, C]) x.g.offlineFinish(x.snap, OFFLINE.max);
  assert.equal(traded(B), 0); assert.ok(B.g.state.gold > 20 * B.g.tradeReserve(), `offline income lifts gold far above the reserve (${B.g.state.gold})`);
  const bought = traded(A), priceSum = MATERIAL_KEYS_T.reduce((n, k) => n + MATERIALS[k].price, 0);
  assert.ok(bought > 0, `standing orders still buy over 8 h offline after an unlucky sample (${bought})`);
  assert.ok(bought <= ROOM * MATERIAL_KEYS_T.length, `but never more than N − stock (${bought})`);
  for (const k of MATERIAL_KEYS_T) assert.ok(A.g.state[k] <= N[k], `${k} stock stays at or below N (${A.g.state[k]} ≤ ${N[k]})`);
  assert.equal(mats(A.g) - mats(B.g), bought, 'every bought unit lands in the village');
  assert.equal(money(A.g), money(B.g), 'buying only moves gold from the village to the sellers (no gold from nothing)');
  assert.ok(A.g.state.gold >= A.g.tradeReserve(), `never below the reserve (${A.g.state.gold})`);
  assert.ok(traded(C) > 0 && traded(C) <= 5 * MATERIAL_KEYS_T.length && traded(C) < bought, `a small N caps what is bought (${traded(C)} < ${bought})`);
  assert.ok(C.g.state.gold > C.g.tradeReserve() + priceSum, 'a small N leaves gold unspent');
  for (const x of [A, B, C]) assertFiniteEconomy(x.g.state);
  // 回歸(報告 B1):以前木材持續收購 50 份、離線 8 小時淨扣約 29,000 金;現在最多花「補到 50 份」的錢
  { const E = make(); for (const k of MATERIAL_KEYS_T) E.g.state.tradeRequests[k] = 0; E.g.state.tradeRequests.wood = 50; const wood0 = E.g.state.wood, room = Math.max(0, 50 - Math.floor(wood0));
    E.g.offlineFinish(E.snap, OFFLINE.max); assert.ok(traded(E) <= room, `wood 50 offline buys at most ${room} (${traded(E)})`);
    assert.ok(E.g.state.wood <= Math.max(wood0, 50) + 1e-9 || traded(E) === 0, 'standing wood never pushes stock above 50');
    assert.ok(E.g.state.gold >= B.g.state.gold - room * MATERIALS.wood.price, `village gold drops by at most ${room * MATERIALS.wood.price} vs no buying (${E.g.state.gold} vs ${B.g.state.gold})`); }
  // 沒有交易所:撿到再多也沒人收購
  const D = make(); D.g.state.buildings.trading = 0; D.g.offlineFinish(D.snap, OFFLINE.max); assert.equal(traded(D), 0, 'no trading post, no offline purchases');
}

const gear = createGame(), buyer = isolate(gear),forge=BUILDINGS.find(b=>b.id==='forge'); gear.state.autoJunk = 'off'; gear.state.time = 100; Object.assign(buyer, doorStand(forge,forge)); buyer.gold = 1000;
   // 金幣守恆測試:autoJunk off → 換下的舊件進倉庫(自動賣出會另外多出售價)
const gearIds = RECIPES.map(r => r.id), boughtIds = RECIPES.filter(r => r.type !== 'weapon' || r.id === wRecipe(buyer.classId)).map(r => r.id);
// 只鍛造這位獵人用得到的七份(另外四種武器類型留給第 11 節測:別職業的類型不會被買走;多鍛造會吃掉後面強化要用的鐵礦)
for (const id of boughtIds) assert.equal(gear.craftEquipment(id).ok, true, `craft ${id}`);
const gearMoney = totalMoney(gear), attackBefore = buyer.attack, hpBefore = buyer.maxHp; run(gear, 5, true);
assert.ok(EQUIP_SLOTS.every(slot => buyer.equipment[slot] === true), 'auto-buy buys every missing slot'); assert.ok(boughtIds.every(id => gear.state.gearStock[id][1] === 0));
assert.ok(gearIds.filter(id => !boughtIds.includes(id)).every(id => gear.state.gearStock[id][1] === 0), 'other weapon types were not crafted');
assert.equal(buyer.gear.weapon.itemId, craftWeaponFor(buyer.classId), 'the hunter buys the weapon type of their class');
assert.ok(EQUIP_SLOTS.every(slot => gear.gearTierOf(buyer, slot) === 1), 'forge Lv.1 gear is tier Ⅰ');
assert.equal(gear.state.counts.gearSold, EQUIP_SLOTS.length); assert.equal(totalMoney(gear), gearMoney); assert.ok(buyer.attack > attackBefore && buyer.maxHp > hpBefore);
{ // 舊存檔(v2)只有 {weapon,armor}:armor 視為六件全穿(舊玩家不掉戰力),沒賣掉的 armor 庫存併到胸甲
  // 真正的 v2/v3 存檔沒有物品欄位(h.gear / gearStorage / gearSeq):從 v4 存檔模擬舊檔時要拿掉
  const asOld = (s, v) => { s.version = v; for (const x of [...s.hunters, ...(s.wanderers || [])]) delete x.gear; delete s.gearStorage; delete s.gearSeq; return s; };
  const old = asOld(createGame().serialize(), 2);
  Object.assign(old.hunters[0], { equipment: { weapon: true, armor: true }, weaponLevel: 3 });
  const re = createGame(old), rh = re.state.hunters[0];
  assert.deepEqual(rh.equipment, { weapon: true, helm: true, chest: true, belt: true, legs: true, boots: true, gloves: true });
  assert.equal(rh.weaponLevel, 3); assert.ok(re.state.hunters.slice(1).every(h => Object.values(h.equipment).every(v => v === false)));
  const bare = asOld(createGame().serialize(), 2); bare.hunters[0].equipment = { weapon: false, armor: false };
  assert.ok(Object.values(createGame(bare).state.hunters[0].equipment).every(v => v === false));
  const stock = asOld(createGame().serialize(), 2); stock.gearStock = { weapon: 0, armor: 2 };
  const restocked = createGame(stock); assert.equal(restocked.state.gearStock.chest[1], 2); assert.equal(restocked.state.gearStock.sword[1], 0); assert.equal(restocked.state.gearStock.armor, undefined); assert.equal(restocked.state.gearStock.weapon, undefined);
  assert.ok(restocked.state.gearStock.chest[2] === 0 && restocked.gearStockOf('chest') === 2);
  assert.ok(EQUIP_SLOTS.every(s => re.gearTierOf(rh, s) === 1), 'v2 armor:true → all six armour slots + weapon at tier Ⅰ');
}
// 測試用:把一件鐵匠鋪升級件(指定階級)放進倉庫再穿上(走正式的 equipFromStorage,身上原本那件會進倉庫)
let wearSeq = 0;
function wear(g, h, slot, grade = 1) {
  const uid = 'gt' + (++wearSeq); g.state.gearStorage.push({ uid, itemId: slot === 'weapon' ? craftWeaponFor(h.classId) : 'craft_' + slot, ...(grade > 1 ? { grade } : {}) });
  assert.equal(g.equipFromStorage(h.id, uid).ok, true, `wear craft_${slot} ${grade}`);
}
{ // 2026-11-16 裝備階級:舊 v3 存檔(布林裝備、數字庫存、沒有 gearTier)載入不掉裝備也不變強;新格式來回存讀不變
  const asOld = (s, v) => { s.version = v; for (const x of [...s.hunters, ...(s.wanderers || [])]) delete x.gear; delete s.gearStorage; delete s.gearSeq; return s; };
  const old = asOld(createGame().serialize(), 3), none = Object.fromEntries(EQUIP_SLOTS.map(s => [s, false]));
  old.hunters[0].equipment = { ...none, weapon: true, chest: true, boots: true };
  old.gearStock = { weapon: 3, helm: 0, chest: 1, belt: 0, legs: 0, boots: 0, gloves: 2 };
  // 「改版前」的數值:同一位獵人,裝備只有布林、舊公式(武器 +7、防具 RECIPES 第 1 階)
  const re = createGame(old), rh = re.state.hunters[0], c = CLASSES.find(k => k.id === rh.classId);
  const aw = CLASS_ARMOR_WEIGHT[rh.classId] || { hp: 1, def: 1 };
  const wRec = RECIPES.find(r => r.id === wRecipe(rh.classId));
  const wView = gearItemView(rh.gear.weapon);
  const legacyHp = c.hp + Math.round((RECIPES.find(r => r.id === 'chest').hp + RECIPES.find(r => r.id === 'boots').hp) * aw.hp);
  assert.deepEqual(rh.equipment, { weapon: true, helm: false, chest: true, belt: false, legs: false, boots: true, gloves: false }, 'boolean equipment survives');
  assert.deepEqual(EQUIP_SLOTS.map(s => re.gearTierOf(rh, s)), [1, 0, 1, 0, 0, 1, 0], 'owned slots load as tier Ⅰ, empty (starter) as 0');
  assert.ok(EQUIP_SLOTS.every(s => !('grade' in rh.gear[s])), 'tier Ⅰ / starter instances keep the plain v4 shape {uid,itemId}');
  assert.equal(re.state.gearStock.sword[1], 3, 'legacy weapon stock (no type) → 精鐵長劍'); assert.equal(re.state.gearStock.weapon, undefined); assert.equal(re.state.gearStock.gloves[1], 2); assert.equal(re.state.gearStock.chest[1], 1);
  assert.ok(Object.values(re.state.gearStock).every(st => [2, 3, 4, 5].every(t => st[t] === 0)), 'legacy numeric stock is tier Ⅰ only');
  const rar = RARITIES.find(x => x.id === rh.rarity).mult; assert.equal(rh.rebirths + rh.skillLevel + rh.weaponLevel, 0);
  assert.equal(rh.attack, Math.round((c.attack + wRec.bonus) * (1 + (rh.level - 1) * 0.065) * rar * (rh.trait === 'brave' ? 1.1 : 1)), 'tier Ⅰ weapon matches class recipe bonus');
  assert.equal(rh.maxHp, Math.round(legacyHp * (1 + (rh.level - 1) * 0.075) * rar * (1 + (wView.stats.hpPct || 0)) * (rh.trait === 'stout' ? 1.15 : 1)), 'tier Ⅰ armour matches weighted hp formula');
  // 2026-11-16 階級版 v3 存檔(equipment 布林 + h.gearTier):升級件照存的階級發
  const tiered = JSON.parse(JSON.stringify(old)); tiered.hunters[0].gearTier = { weapon: 3, helm: 0, chest: 2, belt: 0, legs: 0, boots: 5, gloves: 0 };
  const gt = createGame(tiered), th = gt.state.hunters[0];
  assert.deepEqual(EQUIP_SLOTS.map(s => gt.gearTierOf(th, s)), [3, 0, 2, 0, 0, 5, 0], 'v3 gearTier → craft item grades');
  assert.equal(th.gear.chest.grade, 2); assert.ok(th.maxHp > rh.maxHp && th.attack > rh.attack);
  // 數字階級的防呆(若別的分支把 equipment 存成數字):3 → 擁有、第 3 階,而 equipment 仍是布林
  const num = JSON.parse(JSON.stringify(old)); num.hunters[0].equipment = { weapon: 3, chest: 0, helm: true };
  const gn = createGame(num), rn = gn.state.hunters[0]; assert.equal(rn.equipment.weapon, true); assert.equal(gn.gearTierOf(rn, 'weapon'), 3); assert.equal(rn.equipment.chest, false); assert.equal(gn.gearTierOf(rn, 'helm'), 1);
  // 新格式來回:階級、各階庫存、倉庫裡升級件的階級都保留
  rh.gear.chest.grade = 4; re.state.gearStock.legs[3] = 2; re.state.gearStorage.push({ uid: 'gx9', itemId: 'craft_helm', grade: 5 }, { uid: 'gx10', itemId: 'archer_bow', grade: 3 });
  const round = createGame(re.serialize()), rr = round.state.hunters[0];
  assert.equal(round.gearTierOf(rr, 'chest'), 4); assert.equal(round.state.gearStock.legs[3], 2);
  assert.ok(rr.maxHp > rh.maxHp, 'tier Ⅳ chest reloads with its bonus');
  assert.equal(round.state.gearStorage.find(x => x.itemId === 'craft_helm').grade, 5, 'stored craft grade survives reload');
  assert.ok(!('grade' in round.state.gearStorage.find(x => x.itemId === 'archer_bow')), 'starter items never carry a grade');
  // 壞資料:階級超界夾到 1..5、庫存負數/非數字歸零
  const bad = JSON.parse(JSON.stringify(old)); bad.hunters[0].gearTier = { weapon: 99, chest: -4 }; bad.gearStock = { weapon: { 1: -3, 2: 'x', 5: 7 }, chest: 'zz' };
  const rb = createGame(bad), bh = rb.state.hunters[0]; assert.equal(rb.gearTierOf(bh, 'weapon'), GEAR_TIER_MAX); assert.equal(rb.gearTierOf(bh, 'chest'), 1);
  assert.deepEqual(rb.state.gearStock.sword, { 1: 0, 2: 0, 3: 0, 4: 0, 5: 7 }); assert.equal(rb.gearStockOf('chest'), 0);
  const badV4 = re.serialize(); badV4.hunters[0].gear.chest.grade = 99; badV4.hunters[0].gear.helm = { uid: 'g1', itemId: 'craft_helm', grade: 'x' };
  const rv = createGame(badV4), vh = rv.state.hunters[0]; assert.equal(rv.gearTierOf(vh, 'chest'), GEAR_TIER_MAX); assert.equal(rv.gearTierOf(vh, 'helm'), 1);
}
{ // 階級物品資料(gearItemView):第 1 階 = EQUIPMENT 原值;高階照 gearAt;售價/分解照 craft 公式(材料價值 × 0.8、材料一半進位)
  for (const r of RECIPES) {
    const base = EQUIPMENT[recipeItemId(r)], v1 = gearItemView({ itemId: base.id });
    assert.deepEqual([v1.stats, v1.sell, v1.salvage, v1.name, v1.grade], [base.stats, base.sell, base.salvage, base.name, 1], `${base.id} tier Ⅰ unchanged`);
    for (let t = 2; t <= GEAR_TIER_MAX; t++) {
      const v = gearItemView({ itemId: base.id, grade: t }), a = gearAt(r.id, t), value = Object.entries(a.cost).reduce((n, [k, q]) => n + q * MATERIALS[k].price, 0);
      assert.deepEqual(v.stats, r.type === 'weapon' ? { atk: a.bonus, hp: 0, def: 0, ...(a.subStats || {}) } : { atk: 0, hp: a.hp, def: a.def }, `${base.id} tier ${t} stats`);
      assert.equal(v.sell, Math.round(value * 0.8)); assert.deepEqual(v.salvage, Object.fromEntries(Object.entries(a.cost).map(([k, q]) => [k, Math.ceil(q / 2)])));
      assert.ok(v.sell < a.price, 'selling never beats the forge price'); assert.equal(v.name, `${base.name} ${a.numeral}`);
    }
  }
  assert.equal(gearItemView({ itemId: 'archer_bow', grade: 4 }), EQUIPMENT.archer_bow, 'starter items ignore grade');
  assert.deepEqual([1, 10, 11, 20, 21, 41, 99].map(dungeonGearGrade), [1, 1, 2, 2, 3, 5, 5]);
  // 倉庫裡的高階件出售 = 該階售價
  const g = createGame(); g.state.gearStorage.push({ uid: 'gs1', itemId: 'craft_chest', grade: 3 }); const v0 = g.state.gold;
  assert.equal(g.sellStoredGear('gs1').ok, true); assert.equal(g.state.gold - v0, gearItemView({ itemId: 'craft_chest', grade: 3 }).sell);
}
{ // 鍛造階級跟著鐵匠鋪等級:Lv.N 最多第 N 階;不給 tier = 最高階;材料照階級倍率
  const g = createGame(); Object.assign(g.state, { ore: 9999, wood: 9999, leather: 9999, cloth: 9999 });
  assert.equal(g.forgeTier(), 1); assert.equal(g.craftEquipment('chest', 2).ok, false, 'forge Lv.1 cannot make tier Ⅱ');
  assert.equal(g.craftEquipment('chest', 0).ok, false); assert.equal(g.craftEquipment('chest', 1.5).ok, false);
  g.state.buildings.forge = 3; assert.equal(g.forgeTier(), 3);
  const ore0 = g.state.ore; assert.equal(g.craftEquipment('chest').ok, true); assert.equal(g.state.gearStock.chest[3], 1, 'default craft = best tier');
  assert.equal(ore0 - g.state.ore, gearAt('chest', 3).cost.ore); assert.ok(gearAt('chest', 3).cost.ore > RECIPES.find(r => r.id === 'chest').cost.ore);
  assert.equal(g.craftEquipment('chest', 4).ok, false, 'forge Lv.3 cannot make tier Ⅳ'); assert.equal(g.craftEquipment('helm', 1).ok, true); assert.equal(g.state.gearStock.helm[1], 1);
  g.state.buildings.forge = 5; assert.equal(g.forgeTier(), GEAR_TIER_MAX); assert.equal(g.craftEquipment('sword', 6).ok, false); assert.equal(g.craftEquipment('weapon', 1).ok, false, 'no untyped weapon recipe any more');
  for (let t = 2; t <= GEAR_TIER_MAX; t++) { const a = gearAt('chest', t - 1), b = gearAt('chest', t); assert.ok(b.price > a.price && b.hp > a.hp && b.def >= a.def, `tier ${t} beats tier ${t - 1}`); }
  assert.equal(gearAt('sword', 1).bonus, 8); assert.ok(RECIPES.filter(r => r.type === 'weapon').every(r => gearAt(r, 5).cost.ore === 65 && gearAt(r, 5).cost.wood === 33 && gearAt(r, 5).price === 638), 'five weapon types share tier V cost and price (ore 65 / wood 33 / 638 gold)'); assert.equal(gearAt('chest', 1).price, 140); assert.equal(gearAt('chest', 2).name, '胸甲 Ⅱ');
}
{ // 換更高階:獵人付錢給村莊(總金幣守恆)、身上換成高階(舊件進倉庫)、低階不重買;留 40 金付吃住;沒有更高階就不買
  const g = createGame(), h = isolate(g), forge = BUILDINGS.find(b => b.id === 'forge'); g.state.time = 100; g.state.buildings.forge = 3; g.state.autoJunk = 'off';
  Object.assign(g.state, { ore: 9999, wood: 9999, leather: 9999, cloth: 9999 });
  wear(g, h, 'chest', 1); wear(g, h, 'weapon', 3); const oldChest = h.gear.chest.uid;
  assert.equal(g.craftEquipment('chest', 1).ok, true); assert.equal(g.craftEquipment('chest', 3).ok, true); assert.equal(g.craftEquipment(wRecipe(h.classId), 2).ok, true);
  const price = gearAt('chest', 3).price; h.gold = price + 40 + 5; Object.assign(h, doorStand(forge, forge));
  const money = totalMoney(g), village = g.state.gold, hp0 = h.maxHp, def0 = h.defense, sold0 = g.state.counts.gearSold;
  run(g, 5, true);
  assert.equal(g.gearTierOf(h, 'chest'), 3, 'hunter upgrades chest Ⅰ → Ⅲ'); assert.equal(h.gold, 45); assert.equal(g.state.gold, village + price, 'village receives the upgrade price');
  assert.equal(totalMoney(g), money); assert.equal(g.state.counts.gearUpgrades, 1); assert.equal(g.state.counts.gearIncome, price); assert.equal(g.state.counts.gearSold, sold0 + 1);
  assert.ok(h.maxHp > hp0 && h.defense > def0, 'stats rise with the tier');
  assert.ok(g.state.gearStorage.some(x => x.uid === oldChest), 'the replaced tier Ⅰ chest goes to the warehouse');
  assert.equal(g.state.gearStock.chest[3], 0); assert.equal(g.state.gearStock.chest[1], 1, 'lower tier is not bought when already owned');
  assert.equal(g.state.gearStock[wRecipe(h.classId)][2], 1, 'tier Ⅱ weapon is not a downgrade for a tier Ⅲ owner'); assert.equal(g.gearTierOf(h, 'weapon'), 3);
  // 留錢:剛好付得起但會吃光生活費 → 不換
  const g2 = createGame(), h2 = isolate(g2); g2.state.time = 100; g2.state.buildings.forge = 2; Object.assign(g2.state, { ore: 999, leather: 999 });
  wear(g2, h2, 'chest', 1); assert.equal(g2.craftEquipment('chest').ok, true);
  h2.gold = gearAt('chest', 2).price + 39; Object.assign(h2, doorStand(forge, forge)); const v2 = g2.state.gold; run(g2, 5, true);
  assert.equal(g2.gearTierOf(h2, 'chest'), 1, 'upgrade keeps a 40-gold reserve'); assert.equal(g2.state.gold, v2);
}
{ // 2026-11-17 自動整理:換下的舊階裝備直接賣出/分解,不進倉庫;目前最高階不會被自動處理;存檔只認 sell/salvage
  const forge = BUILDINGS.find(b => b.id === 'forge');
  const setup = mode => { const g = createGame(), h = isolate(g); g.state.time = 100; g.state.buildings.forge = 3; Object.assign(g.state, { ore: 9999, wood: 9999, leather: 9999, cloth: 9999 });
    wear(g, h, 'chest', 1); assert.equal(g.craftEquipment('chest', 3).ok, true); h.gold = gearAt('chest', 3).price + 45; Object.assign(h, doorStand(forge, forge));
    assert.equal(g.setAutoJunk(mode).ok, true); return { g, h, old: h.gear.chest.uid }; };
  assert.equal(createGame().state.autoJunk, 'sell', 'new game: sell (2026-11-18: 30 天倉庫約 400 件 → 約 100 件)'); { const old = createGame().serialize(); delete old.autoJunk; assert.equal(createGame(old).state.autoJunk, 'off', 'old save without the field keeps off'); } assert.equal(createGame().setAutoJunk('burn').ok, false);
  { const { g, h, old } = setup('sell'), v = g.state.gold; run(g, 5, true);
    assert.equal(g.gearTierOf(h, 'chest'), 3, 'auto-sell: hunter still upgrades');
    assert.ok(!g.state.gearStorage.some(x => x.uid === old), 'auto-sell: replaced chest skips the warehouse');
    assert.equal(g.state.gold, v + gearAt('chest', 3).price + gearItemView({ itemId: 'craft_chest', grade: 1 }).sell, 'village gets price + sell value'); assert.equal(g.state.counts.autoJunk, 1); }
  { const { g, old } = setup('salvage'), leather = g.state.leather; run(g, 5, true);
    assert.ok(!g.state.gearStorage.some(x => x.uid === old)); assert.ok(g.state.leather > leather || Object.keys(gearItemView({ itemId: 'craft_chest', grade: 1 }).salvage || {}).length === 0, 'auto-salvage returns materials'); }
  { const { g, old } = setup('off'); run(g, 5, true); assert.ok(g.state.gearStorage.some(x => x.uid === old), 'off: warehouse as before'); }
  const sv = createGame().serialize(); sv.autoJunk = 'salvage'; assert.equal(createGame(sv).state.autoJunk, 'salvage', 'save keeps salvage');
  sv.autoJunk = 'nuke'; assert.equal(createGame(sv).state.autoJunk, 'off', 'unknown value → off');
}
{ // 離線外推:取樣期買的裝備是一次性的(庫存離線不補),不乘倍率;村莊＋獵人金幣仍守恆
  const g = createGame(), h = isolate(g), forge = BUILDINGS.find(b => b.id === 'forge'); g.state.time = 100; g.state.buildings.forge = 2;
  Object.assign(g.state, { ore: 999, leather: 999 }); wear(g, h, 'chest', 1); assert.equal(g.craftEquipment('chest').ok, true);
  // 賣礦 → 取樣期非裝備的錢包流量為正。2026-11-17 起收購另外外推(一般委託買滿就停)→ 這裡用持續收購＋村莊金幣充足,讓收購照速率外推
  h.gold = 2000; h.inventory.ore = 200; g.state.ore = 100; g.state.tradeRequests.ore = 999; g.state.tradeStanding.ore = true; g.state.gold = 1e6; Object.assign(h, doorStand(forge, forge)); g.state.wanderers = [];   // 2026-11-24 持續收購 = 維持庫存 N:庫存 100、N 999 → 收得下 200 份
  // 2026-11-18:商品庫存清空 → 獵人只用免費的基本服務,錢包的外推只剩打怪收入＋收購款,下面可以精確對帳
  for (const key of Object.keys(g.state.stocks)) g.state.stocks[key] = 0;
  const snap = g.offlineSnapshot(), v0 = g.state.gold; g.simulate(OFFLINE.sample);
  assert.equal(g.gearTierOf(h, 'chest'), 2, 'bought the upgrade during the sample'); const price = gearAt('chest', 2).price;
  assert.equal(h.inventory.ore, 0, 'sold all ore in the sample'); const tradeIn = 200 * MATERIALS.ore.price;
  const flowHunter = h.gold - 2000 + price; assert.ok(flowHunter >= tradeIn);   // 錢包在取樣期「除了裝備以外」的變化(收購款＋打怪)
  const w1 = h.gold, hg1 = g.state.counts.hunterGold || 0, tg1 = g.state.counts.tradeGold || 0;
  g.offlineFinish(snap, 3 * 3600); const k = 3 * 3600 / OFFLINE.sample - 1;
  // 外推期錢包只多「打怪金幣(hunterGold)＋收購款(tradeGold)」;要是裝備價格也照倍率扣,錢包會少 price × k
  const want = w1 + ((g.state.counts.hunterGold || 0) - hg1) + ((g.state.counts.tradeGold || 0) - tg1);
  assert.ok(Math.abs(h.gold - want) <= 2, `gear purchase is not extrapolated (wallet ${h.gold}, want ${want})`); assert.ok(h.gold > w1 + tradeIn, 'standing order keeps paying the seller');
  assert.equal(g.state.counts.gearSold, snap.counts.gearSold + 1); assert.equal(g.state.counts.gearIncome, snap.counts.gearIncome + price);
  assert.ok(g.state.gold >= 0 && Number.isFinite(g.state.gold)); assert.ok(g.state.gold < v0 + price * (k + 1), 'village does not collect the gear price for every extrapolated slice');
}
assert.equal(gear.enhance(buyer.id).ok, false); assert.equal(gear.construct('enhancement').ok, true); assert.equal(gear.enhance(buyer.id).ok, true); assert.equal(buyer.weaponLevel, 1);
assert.equal(gear.learnSkill(buyer.id).ok, false); gear.state.ore += 100; assert.equal(gear.construct('academy').ok, true); assert.equal(gear.learnSkill(buyer.id).ok, true);
assert.equal(gear.train(buyer.id).ok, false); gear.state.gold += 1000; assert.equal(gear.construct('training').ok, true);
// 2026-11-17 修煉重訂:學費 20＋等級×10(個人金幣→村莊,總金幣守恆)、1 級份經驗、沒有冷卻(2026-11-18);修煉地 Lv.5 = 2 級份;錢不夠就不能練
buyer.gold = 0; assert.equal(gear.train(buyer.id).ok, false, 'cannot train without the fee');
const tq = gear.trainQuote(buyer.id); assert.equal(tq.cost, 20 + buyer.level * 10); buyer.gold = tq.cost + 5;
const trainLevel = buyer.level, trainingMoney = totalMoney(gear), village0 = gear.state.gold; assert.equal(gear.train(buyer.id).ok, true); assert.equal(buyer.level, trainLevel + 1, 'one level per session');
assert.equal(buyer.gold, 5); assert.equal(gear.state.gold, village0 + tq.cost, 'fee goes to the village'); assert.equal(totalMoney(gear), trainingMoney); buyer.gold = 9999; { const lv = buyer.level; assert.equal(gear.train(buyer.id).ok, true, 'no cooldown: can train again right away'); assert.equal(buyer.level, lv + 1); }
run(gear, 30.4, true);
gear.state.buildings.training = 5; const lv5 = buyer.level; assert.equal(gear.train(buyer.id).ok, true); assert.equal(buyer.level, lv5 + 2, 'training ground Lv.5 gives two levels');
assert.equal(gear.reincarnate(buyer.id).ok, false); buyer.level = 100; const originalRebirth = buyer.rebirths; assert.equal(gear.reincarnate(buyer.id).ok, true); assert.equal(buyer.level, 1); assert.equal(buyer.rebirths, originalRebirth + 1);
assert.equal(gear.setDifficulty(1).ok, true); assert.equal(gear.setDifficulty(4).ok, false); assert.equal(gear.setDifficulty('1').ok, false);

const buildings = createGame(); buildings.state.gold = buildings.state.wood = buildings.state.ore = 100000;
assert.equal(buildings.upgrade('forge').ok, true); assert.deepEqual(buildings.getUpgradeCost('forge'), { gold: 462, wood: 53, ore: 63 });
{ const u = createGame(), at = l => { u.state.buildings.forge = l; return u.getUpgradeCost('forge').gold; }, growth = at(3) / at(2); assert.ok(Math.abs(at(4) / at(3) / growth - 1.6) < 0.01, `only the last building level costs 1.6x extra (Lv.2 ${at(2)}, Lv.3 ${at(3)}, Lv.4 ${at(4)})`); }
assert.equal(buildings.upgrade('forge').ok, false, 'Hall gates higher building levels'); assert.equal(buildings.upgrade('hall').ok, true); assert.equal(buildings.upgrade('forge').ok, true);
assert.equal(buildings.upgrade('house').ok, true); assert.equal(buildings.state.capacity, Math.max(8, CLASSES.length + 2) + 2); assert.equal(buildings.upgrade('academy').ok, false);
assert.equal(buildings.construct('academy').ok, true); assert.equal(buildings.construct('academy').ok, false);
const marketBlock = blockCenter(-2, 0), plazaBlock = blockCenter(0, 0);
assert.equal(buildings.moveBuilding('bounty', marketBlock.x + 1, marketBlock.z - 1).ok, true); assert.equal(buildings.moveBuilding('hall', plazaBlock.x, plazaBlock.z).ok, false, 'plaza stays open'); assert.equal(buildings.moveBuilding('hall', -100, 0).ok, false); assert.equal(buildings.moveBuilding('dungeon', 0, 0).ok, false);
const movedSaved = createGame(buildings.serialize()); assert.deepEqual(movedSaved.state.layout.bounty, { x: marketBlock.x, z: marketBlock.z }, 'moves snap to the nearest block center');

// 2026-11-12(UX 稽核 round3 #5):沒有玩家指令的獵人會自己挑「輕鬆」的區出村打怪,缺東西回村辦事,再出發。
// (2026-10-04 f6a44fe 曾改成只等派令,全新存檔不下指令就永遠待在村裡。)
const idle = createGame(); const idleOut = new Set();
run(idle, 60, false, s => { assertFiniteEconomy(s); for (const h of s.hunters) if (h.autoHunt) idleOut.add(h.id); });
assert.ok(idle.state.totalKills > 0, 'Hunters without orders go hunting on their own');
assert.ok(idleOut.size >= 4, `most hunters head out by themselves (${idleOut.size})`);
assert.ok(idle.state.hunters.every(h => !h.huntRegion || h.autoHunt), 'Self-chosen hunts are marked autoHunt (no player order was given)');
assert.ok(idle.state.counts.services > 0, 'Hunters visibly use town services within 60 seconds');
{ // 自己挑的區一定是「輕鬆」的(跟地圖面板的 fit 同一條公式);玩家派令優先、召回後先待在村裡
  // 2026-11-26:30 → 45 秒。第一位自己出門大約在第 30 秒(先吃飯、休息),剛好卡在邊界;拿掉環村道路後魔物閒晃點的亂數抽法變了,整局亂數序列跟著位移就差那一兩秒。
  const g = createGame(); run(g, 45);
  for (const h of g.state.hunters) if (h.autoHunt) assert.equal(g.regionInfo(h.huntRegion).fit([h.id]).verdict, 'easy', `${h.classId} picked an easy region`);
  const a = g.state.hunters.find(h => h.autoHunt); assert.ok(a, 'someone is hunting on their own');
  assert.equal(g.dispatchHunters('forest', [a.id]).ok, true); assert.equal(a.huntRegion, 'forest'); assert.equal(a.autoHunt, false, 'a player order replaces the self-chosen hunt');
  assert.equal(g.recallHunters().ok, true); run(g, 60);
  assert.ok(g.state.hunters.every(h => !h.huntRegion), 'recalled hunters stay home for a while');
  const weak = createGame(); for (const h of weak.state.hunters) { h.attack = 1; h.defense = 0; h.level = 1; }
  run(weak, 30); assert.ok(weak.state.hunters.every(h => !h.huntRegion), 'hunters too weak for every region stay in town');
  // 存檔相容:舊存檔(沒有 autoHunt/autoReadyAt、counts 沒有收入分帳欄位)照常讀,讀完一樣會自己出門;出征中存檔讀回來也不會卡在野外
  const old = createGame().serialize(); for (const h of old.hunters) { delete h.autoHunt; delete h.autoReadyAt; }
  for (const k of ['hunterGold', 'hunterPay', 'wanderGold', 'wanderPay']) delete old.counts[k];
  const re = createGame(old); assert.ok(['hunterGold', 'hunterPay', 'wanderGold', 'wanderPay'].every(k => re.state.counts[k] === 0), 'old saves get zeroed income ledgers');
  run(re, 60); assert.ok(re.state.totalKills > 0 && re.state.counts.hunterGold > 0, 'hunters from an old save hunt on their own');
  const out = createGame(); run(out, 45); assert.ok(out.state.hunters.some(h => h.autoHunt && !h.inTown));   // 45 秒:同上(第一位約第 30 秒才出門)
  const mid = createGame(out.serialize()); run(mid, 60, false, assertFiniteEconomy);
  assert.ok(mid.state.hunters.some(h => h.autoHunt), 'a save taken mid-hunt resumes hunting after load');
}
{ // 2026-11-18 生態區特產 + 村莊缺料偏好:缺木材時,有些獵人改去「輕鬆」的木材區;絕不為了缺料去可行/危險的區;去的人多了加分就消失
  const g = createGame(), s = g.state;
  // 生態區特產:橡木密林每隻魔物平均掉的木材明顯比鐵脊山麓多,山麓還是鐵礦最多的區(地圖詳情的 loot 直接從 ENEMIES 算)
  const loot = id => g.regionInfo(id).loot;
  assert.ok(loot('forest').wood >= 2 * loot('mountain').wood, `forest out-produces mountain on wood (${loot('forest').wood} vs ${loot('mountain').wood})`);
  assert.ok(loot('birch').wood > loot('mountain').wood, 'birch out-produces mountain on wood too');
  assert.ok(['meadow', 'forest', 'taiga', 'snow', 'desert', 'birch'].every(id => (loot(id).ore || 0) < loot('mountain').ore), 'mountain stays the ore region');
  const [h, ...others] = s.hunters;
  for (const o of others) { o.huntRegion = null; o.autoHunt = false; }
  for (const w of s.wanderers) w.huntRegion = null;   // 開局流浪英雄有 4 位在森林(容量 2.5);這段只測缺料偏好,先拿掉狩獵區容量的影響(容量另測,見下一段)
  const fill = () => { for (const k of Object.keys(s.tradeRequests)) { s.tradeRequests[k] = 60; s[k] = 500; } };
  Object.assign(h, { level: 60, attack: 100, defense: 50 });   // 每一區都「輕鬆」
  fill(); assert.deepEqual(g.villageNeed(), {}, 'no shortage while every stock is above its trade request');
  assert.equal(g.autoHuntPick(h.id), 'mountain', 'without a shortage a strong hunter still takes the riskiest easy region');
  s.wood = 0; assert.equal(g.villageNeed().wood, 1, 'wood at 0 against a request of 60 = full need');
  const seed = s.seed; assert.equal(g.autoHuntPick(h.id), 'forest', 'wood shortage sends a hunter to the wood region when it is easy for him');
  assert.equal(s.seed, seed, 'picking a region rolls no dice (deterministic, RNG untouched)');
  assert.equal(g.regionInfo('forest').fit([h.id]).verdict, 'easy');
  others[0].huntRegion = 'forest';   // 已經有人在森林了 → 加分變小,下一位照常去山麓
  assert.equal(g.autoHuntPick(h.id), 'mountain', 'the bonus falls off once another hunter already covers the wood region');
  others[0].huntRegion = null;
  s.tradeRequests.wood = 0; assert.equal(g.autoHuntPick(h.id), 'mountain', 'no trade request for wood = the village is not asking for it');
  s.tradeRequests.wood = 60; s.buildings.trading = 0; assert.deepEqual(g.villageNeed(), {}, 'no trading post = no shortage signal'); s.buildings.trading = 1;
  // 森林只是「可行」、草原才「輕鬆」:缺木材也不能去森林
  Object.assign(h, { level: 4, attack: 10, defense: 4 });
  assert.equal(g.regionInfo('forest').fit([h.id]).verdict, 'ok'); assert.equal(g.regionInfo('meadow').fit([h.id]).verdict, 'easy');
  assert.equal(g.autoHuntPick(h.id), 'meadow', 'a shortage never sends a hunter to a non-easy region while an easy one exists');
  // 掃一遍各種強度:有輕鬆的區就一定挑輕鬆的(缺什麼都一樣)
  for (const k of Object.keys(s.tradeRequests)) s[k] = 0;
  for (let lv = 1; lv <= 100; lv += 3) for (const def of [0, 2, 4, 6, 9, 14, 20, 30]) {
    Object.assign(h, { level: lv, attack: 8 + lv, defense: def });
    const anyEasy = ['meadow', 'forest', 'taiga', 'snow', 'mountain', 'desert', 'birch'].some(id => g.regionInfo(id).fit([h.id]).verdict === 'easy');
    const pick = g.autoHuntPick(h.id);
    if (anyEasy) assert.equal(g.regionInfo(pick).fit([h.id]).verdict, 'easy', `lv${lv} def${def} picked ${pick}`);
  }
}
{ // 2026-11-18 狩獵區容量(HUNT_ROOM):很多強獵人一個接一個出門 → 分散到各「輕鬆」區,不會一區擠爆而另一個輕鬆區空著;
  // 擠也不去非輕鬆的區;流浪英雄算人數、地下城裡的不算;不擲骰、同樣的局面挑出同樣的區
  const REG = ['meadow', 'forest', 'taiga', 'snow', 'mountain', 'desert', 'birch'];
  const setup = (n = 24) => {
    const g = createGame(), s = g.state;
    for (const w of s.wanderers) w.huntRegion = null;
    for (const k of Object.keys(s.tradeRequests)) s.tradeRequests[k] = 0;   // 沒有缺料偏好,只看容量
    const base = s.hunters[0];
    for (let i = s.hunters.length; i < n; i++) s.hunters.push({ ...structuredClone(base), id: 'h-room-' + i });
    for (const h of s.hunters) Object.assign(h, { level: 60, attack: 100, defense: 50, hp: h.maxHp, huntRegion: null, autoHunt: false, task: null });
    return g;
  };
  const departAll = g => g.state.hunters.map(h => { const r = g.autoHuntPick(h.id); h.huntRegion = r; h.autoHunt = true; return r; });
  { const g = setup();
    assert.equal(g.huntRoom('meadow'), 8, 'home region feeds 8 hunters (the room stays put when the monster count doubles)'); assert.equal(g.huntRoom('mountain'), 2.5, 'other regions feed 2.5');
    assert.equal(g.huntRoom('village'), 0);
    assert.equal(g.setRegionDensity('mountain', 3).ok, true); assert.equal(g.huntRoom('mountain'), 10 / 3, 'denser sign = more room'); g.setRegionDensity('mountain', 2);
    assert.ok(g.state.hunters.every(h => REG.every(id => g.regionInfo(id).fit([h.id]).verdict === 'easy')), 'setup: every region is easy for everyone');
    const seed = g.state.seed, picks = departAll(g);
    assert.equal(g.state.seed, seed, 'picking regions rolls no dice');
    assert.equal(picks[0], 'mountain', 'the first hunter still takes the riskiest easy region');
    const count = Object.fromEntries(REG.map(id => [id, picks.filter(p => p === id).length]));
    assert.ok(REG.every(id => count[id] >= 1), `24 strong hunters cover every easy region ${JSON.stringify(count)}`);
    for (const id of REG) assert.ok(count[id] <= Math.ceil(g.huntRoom(id)) + 1, `${id}: ${count[id]} hunters vs room ${g.huntRoom(id)}`);
    assert.ok(count.mountain < 6, `mountain no longer takes everyone (${count.mountain}/24)`);
    // 有空位時仍照危險度:前 6 位各去一個非主狩獵區,由危險往安全排
    assert.deepEqual(picks.slice(0, 3), ['mountain', 'mountain', 'snow'], 'room left in the riskiest region is used before moving down');
    // 決定性:同樣的局面再跑一次,挑法完全一樣
    assert.deepEqual(departAll(setup()), picks, 'same situation → same picks');
  }
  { // 擠滿也只在輕鬆的區之間換:弱獵人只有草原輕鬆,草原已擠到 3 倍容量也照去
    const g = setup(), s = g.state, [weak, ...rest] = s.hunters;
    for (const o of rest) o.huntRegion = 'meadow';
    Object.assign(weak, { level: 4, attack: 10, defense: 4 });
    assert.equal(g.regionInfo('meadow').fit([weak.id]).verdict, 'easy'); assert.notEqual(g.regionInfo('forest').fit([weak.id]).verdict, 'easy');
    assert.equal(g.autoHuntPick(weak.id), 'meadow', 'a crowded easy region still beats an empty non-easy one');
    // 掃一遍各種強度:每區都塞滿人,挑出來的一定是輕鬆的區
    for (const [i, o] of rest.entries()) o.huntRegion = REG[i % REG.length];
    for (let lv = 1; lv <= 100; lv += 3) for (const def of [0, 2, 4, 6, 9, 14, 20, 30]) {
      Object.assign(weak, { level: lv, attack: 8 + lv, defense: def });
      const anyEasy = REG.some(id => g.regionInfo(id).fit([weak.id]).verdict === 'easy'), pick = g.autoHuntPick(weak.id);
      if (anyEasy) assert.equal(g.regionInfo(pick).fit([weak.id]).verdict, 'easy', `crowded lv${lv} def${def} picked ${pick}`);
    }
  }
  { // 誰算「已在區內」:流浪英雄算(也在吃那區的魔物),地下城裡的獵人不算
    const g = setup(8), s = g.state, [h, ...rest] = s.hunters;
    assert.equal(g.autoHuntPick(h.id), 'mountain');
    for (const w of s.wanderers.slice(0, 3)) w.huntRegion = 'mountain';
    assert.notEqual(g.autoHuntPick(h.id), 'mountain', '3 wanderers already fill the mountain (room 2.5)');
    for (const w of s.wanderers) w.huntRegion = null;
    for (const o of rest.slice(0, 4)) Object.assign(o, { huntRegion: 'mountain', task: 'dungeon' });
    assert.equal(g.autoHuntPick(h.id), 'mountain', 'hunters away in the dungeon do not crowd a field region');
  }
}
{ // 2026-11-17 野外存活:看情勢撤退;2026-11-26 拿掉環村道路後:出村/返村挑危險區最少的路、趕路時不離開路線去追自己區的魔物
  const foe = (type, x, z, attack, regionId) => ({ id: 'e-t-' + type + x.toFixed(2), type, x, z, hp: 999, maxHp: 999, attack, attackTimer: 9, age: 0, regionId, homeX: x, homeZ: z });
  const field = (hpFrac, foes) => {
    const g = createGame(), h = isolate(g), c = regionCenter('meadow');
    g.state.spawnTimer = 0; g.state.regionSpawn = {};
    Object.assign(h, { x: c.x, z: c.z, inTown: false, huntRegion: 'meadow', autoHunt: false, status: '出征中', targetId: null, lastTownVisit: 0 });
    h.hp = Math.round(h.maxHp * hpFrac); g.state.enemies = foes(c); g.tick(0.1); return { g, h };
  };
  const pack = c => [foe('boulder', c.x + 1.2, c.z, 80, 'meadow'), foe('goat', c.x - 1.2, c.z, 80, 'meadow')];
  { const { h } = field(0.6, pack); assert.equal(h.task, 'service', 'a hurt hunter (60%, above the old 28% line) surrounded by a deadly pack heads home'); assert.equal(h.status, '返村中'); }
  { const { h } = field(0.9, pack); assert.equal(h.task, null, 'a healthy hunter (above the town-heal line) stays to fight'); }
  { const { h } = field(0.6, c => [foe('mole', c.x + 1.2, c.z, 3, 'meadow')]); assert.equal(h.task, null, 'a weak monster does not scare a 60% hunter home'); }
  { const { h } = field(0.6, () => []); assert.equal(h.task, null, 'no monsters around → keeps hunting'); }
  // 2026-11-26 拿掉環村道路:路線不再有安全走廊,改量「走在比基準更危險的狩獵區」的長度(× 危險度差)。
  const RISK = Object.fromEntries(REGIONS.map(r => [r.id, r.id === 'village' ? 0 : r.risk]));
  const riskyWalk = (route, start, risk, ownId) => {   // 回傳 { excess: Σ 長度×危險度差, worst: 最大危險度差 }
    let excess = 0, worst = 0, prev = start;
    for (const p of route) { const n = Math.max(1, Math.ceil(Math.hypot(p.x - prev.x, p.z - prev.z) / 0.25)), step = Math.hypot(p.x - prev.x, p.z - prev.z) / n;
      for (let i = 1; i <= n; i++) { const x = prev.x + (p.x - prev.x) * i / n, z = prev.z + (p.z - prev.z) * i / n; if (inVillage(x, z)) continue; const rid = regionAt(x, z).id; if (rid === ownId) continue;
        const d = Math.max(0, RISK[rid] - risk); excess += d * step; if (d > 0 && step > 0) worst = Math.max(worst, d); } prev = p; }
    return { excess, worst };
  };
  // 返村路線:從各區隨機位置回村,不走進比自己所在區更危險的區(以前靠環村道路;直線走向門口會切過隔壁的高階區)。
  let seed = 7, exSum = 0, exMax = 0, trips = 0; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
  for (const rid of ['meadow', 'forest', 'taiga', 'snow', 'mountain', 'desert', 'birch']) for (let k = 0; k < 12; k++) {
    const g = createGame(), h = isolate(g), c = randomRegionPoint(rid, rnd);
    Object.assign(h, { x: c.x, z: c.z, inTown: false, huntRegion: rid, status: '出征中' }); h.hp = Math.round(h.maxHp * 0.2); g.state.enemies = [];
    g.tick(0.1); assert.equal(h.status, '返村中', `${rid}: badly hurt hunter returns`); assert.ok(h.route.length > 0, `${rid}: has a route home`);
    assert.ok(inVillage(h.route.at(-1).x, h.route.at(-1).z), `${rid}: the way home ends inside the village`);
    const { excess, worst } = riskyWalk(h.route, { x: h.x, z: h.z }, RISK[rid], rid);
    assert.ok(worst <= 0.16, `${rid}: the way home never crosses a much harder region (worst +${worst.toFixed(2)})`);
    exSum += excess; exMax = Math.max(exMax, excess); trips++;
  }
  assert.ok(exSum / trips < 0.3 && exMax < 1.6, `the way home avoids harder regions (avg ${(exSum / trips).toFixed(2)}, max ${exMax.toFixed(2)} tile×risk)`);
  // 出征路線:從村裡出發,挑對的出村口與繞法 —— 新人去草原走北門經過白樺花原(+0.1)幾格,不會東門出去穿過鐵脊山麓(+0.65)
  const gateUsed = {};
  for (const rid of ['meadow', 'forest', 'taiga', 'snow', 'mountain', 'desert', 'birch']) {
    const g = createGame(), h = g.state.hunters[0]; assert.equal(g.dispatchHunters(rid, [h.id]).ok, true);
    const { excess, worst } = riskyWalk(h.route, { x: h.x, z: h.z }, RISK[rid], null);
    assert.ok(worst <= 0.16 && excess < 1.2, `departing to ${rid} does not cut across harder regions (worst +${worst.toFixed(2)}, ${excess.toFixed(2)} tile×risk)`);
    const firstOut = h.route.find(p => !inVillage(p.x, p.z));
    gateUsed[rid] = EXITS.reduce((b, e) => Math.hypot(e.out.x - firstOut.x, e.out.z - firstOut.z) < Math.hypot(b.out.x - firstOut.x, b.out.z - firstOut.z) ? e : b).id;
  }
  assert.deepEqual(gateUsed, { meadow: 'north', forest: 'west', taiga: 'west', snow: 'south', mountain: 'east', desert: 'south', birch: 'north' }, 'each region leaves by the gate on its own (or the safer neighbouring) side');
  // 趕路經過別區(沿圍籬繞)時,不離開路線去追 SIGHT 內自己區的魔物;進了自己的區才開打
  let spot = null;
  for (const p of VILLAGE_LOOP) {
    if (!regionContains('mountain', p.x, p.z)) continue;
    for (let a = 0; a < 24 && !spot; a++) for (const r of [6, 8, 10]) { const q = { x: p.x + Math.cos(a * Math.PI / 12) * r, z: p.z + Math.sin(a * Math.PI / 12) * r }; if (regionContains('meadow', q.x, q.z) && walkable(q.x, q.z)) { spot = { p, q }; break; } }
    if (spot) break;
  }
  assert.ok(spot, 'found a fence-side spot in the mountain sector with meadow ground in sight');
  { const g = createGame(), h = isolate(g); g.state.spawnTimer = 0; g.state.regionSpawn = {};
    Object.assign(h, { x: spot.p.x, z: spot.p.z, inTown: false, huntRegion: 'meadow', status: '前往向陽草原', targetId: null });
    g.state.enemies = [foe('mole', spot.q.x, spot.q.z, 3, 'meadow')]; g.tick(0.1);
    assert.equal(h.targetId, null, 'a hunter passing another region along the fence does not cut across it to chase a meadow monster'); }
  { const g = createGame(), h = isolate(g), c = regionCenter('meadow'); g.state.spawnTimer = 0; g.state.regionSpawn = {};
    Object.assign(h, { x: c.x, z: c.z, inTown: false, huntRegion: 'meadow', status: '搜尋中', targetId: null });
    g.state.enemies = [foe('mole', c.x + 7, c.z, 3, 'meadow')]; g.tick(0.1);
    assert.equal(h.targetId, g.state.enemies[0]?.id ?? 'gone', 'inside its own region the hunter still goes after monsters it sees'); }
}
assert.ok(Array.isArray(idle.state.wanderers) && idle.state.wanderers.length >= 1, 'Wandering heroes roam the field');
assert.ok(idle.state.wanderKills > 0, 'Wandering heroes hunt monsters on their own');
// 流浪英雄:自己的錢包與需求、自己挑狩獵區、缺東西會自己回村買(跟獵人一樣的服務流程)。
assert.ok(idle.state.wanderers.every(w => Number.isFinite(w.gold) && w.gold >= 0 && Number.isFinite(w.satiety)), 'Wanderers keep their own wallet and needs');
assert.ok(idle.state.wanderers.every(w => w.huntRegion && w.huntRegion !== 'village'), 'Wanderers pick their own hunting region');
const roam = createGame();
run(roam, 300);
assert.ok(roam.state.wanderers.some(w => w.satiety < 100), 'Wanderer needs drain over time');
assert.ok(roam.state.wanderers.some(w => w.gold !== 80 || (w.inventory && Object.values(w.inventory).some(v => v > 0))), 'Wanderers earn their own gold and loot');
assert.ok(roam.state.counts.wandererPurchases > 0, 'Wanderers walk back to town and pay for what they need');
assert.ok(roam.state.wanderers.every(w => ['meadow', 'forest', 'taiga', 'snow', 'mountain', 'desert', 'birch'].includes(w.huntRegion)), 'Wanderer regions stay in the wild');

// 玩家派指令去哪個區,英雄才會出村打怪。
const combat = createGame();
assert.equal(combat.exploreRegion('meadow').ok, true, 'Player dispatches hunters to a region');
run(combat, 120, false, assertFiniteEconomy);
assert.ok(combat.state.totalKills >= 5, 'Dispatched hunters hunt the ordered region');
assert.ok(combat.state.counts.traded > 0, 'Hunters trade the materials they gather');
assert.ok(combat.state.hunters.some(h => h.gold > 100), 'Monster gold belongs to hunters');
assert.equal(combat.expedition().ok, true); assert.equal(combat.expedition().ok, false); run(combat, 200, false, assertFiniteEconomy); assert.ok(combat.state.bossKills >= 1, 'Dispatched hunters can defeat the field boss');
// 召回:狩獵指令清掉,英雄回村待機等下一次派令。
assert.equal(combat.recallHunters().ok, true); assert.ok(combat.state.hunters.every(h => !h.huntRegion), 'Recalled hunters wait for the next order');
assert.equal(combat.recallHunters().ok, false);
const healer = combat.state.hunters.find(h => h.hp > 0); healer.hp = healer.maxHp * 0.1; assert.equal(combat.heal().ok, true); assert.ok(healer.hp >= healer.maxHp * 0.54); assert.equal(combat.heal().ok, false);
// 組隊派遣:四組各自的隊員與狩獵區;同一位獵人只能在一組;各組只打自己區域的魔物;舊存檔的重複名單讀檔時去重。
const squads = createGame(); const [s0, s1, s2, s3, s4] = squads.state.hunters;
assert.equal(squads.state.dispatchTeams.length, 4);
assert.equal(squads.setDispatchTeam(0, { ids: [s0.id, s1.id], region: 'meadow' }).ok, true);
assert.equal(squads.setDispatchTeam(1, { ids: [s1.id, s2.id], region: 'forest' }).ok, true);
assert.deepEqual(squads.state.dispatchTeams[0].ids, [s0.id], 'A hunter moves between squads instead of joining two');
assert.deepEqual(squads.state.dispatchTeams[1].ids, [s1.id, s2.id]);
assert.equal(squads.setDispatchTeam(2, { ids: [s3.id], region: 'taiga' }).ok, true);
assert.equal(squads.setDispatchTeam(3, { region: 'village' }).ok, true); assert.equal(squads.state.dispatchTeams[3].region, 'meadow', 'The village is not a hunting region');
assert.equal(squads.setDispatchTeam(4, { ids: [s4.id] }).ok, false, 'Only four squads exist');
squads.setDispatchTeam(0, { ids: ['missing'] }); assert.deepEqual(squads.state.dispatchTeams[0].ids, [], 'Unknown hunters are ignored'); squads.setDispatchTeam(0, { ids: [s0.id] });
assert.equal(squads.dispatchTeam(3).ok, false, 'An empty squad cannot leave town');
assert.equal(squads.dispatchTeam(0).ok, true); assert.equal(squads.dispatchTeam(1).ok, true); assert.equal(squads.dispatchTeam(2).ok, true);
assert.equal(s0.huntRegion, 'meadow'); assert.equal(s1.huntRegion, 'forest'); assert.equal(s2.huntRegion, 'forest'); assert.equal(s3.huntRegion, 'taiga'); assert.ok(!s4.huntRegion, 'Hunters outside every squad stay in town');
const squadTargets = [];
run(squads, 150, false, state => {
  assertFiniteEconomy(state);
  for (const h of state.hunters) {
    if (!h.huntRegion || !h.targetId) continue;
    const enemy = state.enemies.find(e => e.id === h.targetId);
    if (enemy && enemy.type !== 'boss') squadTargets.push(enemy.regionId === h.huntRegion || Math.hypot(h.x - enemy.x, h.z - enemy.z) < 4.6);  // 路上被攔截(4 格內)的別區魔物也會還手;再多留一個 tick 雙方移動的距離(區緊鄰時才看得到)
  }
});
assert.ok(squadTargets.length > 0, 'Dispatched squads pick targets'); assert.ok(squadTargets.every(Boolean), 'Each squad only fights monsters in its own region');
assert.ok(['meadow', 'forest', 'taiga'].every(r => squads.state.visitedRegions.includes(r)), 'Every dispatched squad reaches its region');
assert.ok(squads.state.totalKills > 0, 'Squads in several regions earn kills'); assert.ok(!s4.huntRegion || s4.autoHunt, 'The unassigned hunter never gets a squad order (he may hunt on his own)');
const squadLoad = createGame(squads.serialize());
assert.deepEqual(squadLoad.state.dispatchTeams.map(t => t.ids), squads.state.dispatchTeams.map(t => t.ids)); assert.deepEqual(squadLoad.state.dispatchTeams.map(t => t.region), ['meadow', 'forest', 'taiga', 'meadow']);
const dupSave = squads.serialize(); dupSave.dispatchTeams[3] = { ids: [s0.id, s4.id], region: 'desert' };
const dupLoaded = createGame(dupSave);
assert.deepEqual(dupLoaded.state.dispatchTeams[0].ids, [s0.id], 'The first squad that lists a hunter keeps him'); assert.deepEqual(dupLoaded.state.dispatchTeams[3].ids, [s4.id]); assert.equal(dupLoaded.state.dispatchTeams[3].region, 'desert');
assert.equal(createGame().dispatchHunters().ok, true, 'The one-click dispatch still sends everyone');
// ── 2026-10-31 使用者:怪物在可行走區域邊緣不能來回抖動 ──
{
  const g = createGame(null);
  g.setRegionDensity('meadow', 3);
  g.dispatchHunters('meadow');
  const hist = new Map();
  let osc = 0;
  for (let i = 0; i < 600; i++) {
    g.tick(0.1);
    for (const e of g.state.enemies) {
      if (e.hp <= 0) continue;
      const h = hist.get(e.id) || []; h.push({ x: e.x, z: e.z }); if (h.length > 5) h.shift(); hist.set(e.id, h);
      if (h.length < 5) continue;
      const a = h[0], b = h[2], c = h[4];
      const dAB = Math.hypot(b.x - a.x, b.z - a.z), dCA = Math.hypot(c.x - a.x, c.z - a.z);
      if (dAB > 0.02 && dCA < 0.05) osc++;   // 走了又回到原點 = 抖動
    }
  }
  // 修之前同一段模擬是 424 次(幾乎全是閒晃中的魔物被推開又走回去);現在只剩交戰中的零星幾次
  assert.ok(osc < 120, `Monsters do not jitter in place (${osc} wobbles in 60s)`);
}
// ── 祭司(priest):技能補血之外,普攻也會拿去補隊友(2026-10-31 使用者) ──
{
  const g = createGame(null);
  const pr = g.state.hunters.find(h => h.classId === 'priest');
  assert.ok(pr, 'The starting party includes a priest');
  const mate = g.state.hunters.find(h => h.classId !== 'priest' && h.hp > 0);
  // 兩個人站在草原空地,沒有魔物;隊友掉血 → 祭司的普攻應該拿來補血
  pr.x = -20; pr.z = -10; pr.task = null; pr.route = []; pr.attackTimer = 0; pr.skillCd = 5;   // 技能還在轉,只剩普攻
  mate.x = -19.4; mate.z = -10; mate.task = null; mate.route = []; mate.hp = Math.round(mate.maxHp * 0.4);
  const before = mate.hp, step = Math.round(mate.maxHp * 0.1);
  run(g, 5, true);
  assert.ok(mate.hp > before, `A wounded ally gets healed by the priest's basic attack (${before} -> ${Math.round(mate.hp)})`);
  assert.ok(mate.hp - before >= step * 2, 'Several basic-attack heals land in five seconds');
  assert.ok(mate.hp <= mate.maxHp, 'Healing never overshoots the max HP');
  // 隊友滿血時,祭司不會浪費普攻補血(會照常打怪)
  mate.hp = mate.maxHp;
  const healedAtFull = mate.hp;
  run(g, 2, true);
  assert.equal(mate.hp, healedAtFull, 'No healing when the ally is already at full HP');
  // 隊友在治療射程外受傷 → 祭司會主動靠過去
  const far = createGame(null);
  const p2 = far.state.hunters.find(h => h.classId === 'priest');
  const m2 = far.state.hunters.find(h => h.classId !== 'priest' && h.hp > 0);
  p2.x = -22; p2.z = -12; p2.task = null; p2.route = []; p2.attackTimer = 0; p2.huntRegion = 'meadow'; p2.inTown = false;   // 出村打獵的祭司才會去找隊友
  m2.x = -22; m2.z = 2; m2.task = null; m2.route = []; m2.hp = Math.round(m2.maxHp * 0.35);
  const d0 = Math.hypot(p2.x - m2.x, p2.z - m2.z);
  assert.ok(d0 > 9, 'The wounded ally starts outside healing range');
  run(far, 6, true);
  const d1 = Math.hypot(p2.x - m2.x, p2.z - m2.z);
  assert.ok(d1 < d0 - 1, `The priest walks toward a wounded ally (${d0.toFixed(1)} -> ${d1.toFixed(1)})`);
}
// ── 開發者作弊「資源滿載」:金幣/星晶之外,六種素材與四種物資都要真的加到(2026-10-31 修正) ──
{
  const g = createGame(null);
  const keys = Object.keys(MATERIALS);
  const before = Object.fromEntries(keys.map(k => [k, g.state[k]]));
  const foodBefore = g.state.stocks.food;
  const r = g.cheat('resources');
  assert.equal(r.ok, true);
  assert.ok(g.state.gold >= 10000 && g.state.gems >= 100, 'Gold and gems are added');
  for (const k of keys) assert.equal(g.state[k], before[k] + 500, `${k} gains 500`);
  assert.equal(g.state.stocks.food, foodBefore + 50, 'Stocks gain 50');
  assert.deepEqual(Object.keys(g.state).filter(k => /^\d+$/.test(k)), [], 'No stray numeric keys are written into the save');
}
// ── 2026-10-31 使用者:怪物移動速度 ×1.5、攻擊速度 ×1.3 ──
{
  assert.equal(MONSTER_SPEED_MULT, 1.5, 'Monsters move 1.5x faster');
  assert.equal(MONSTER_ATTACK_RATE, 1.3, 'Monsters attack 1.3x as often');
  const g = createGame(null); g.dispatchHunters('meadow');
  const prev = new Map(), resets = new Map();
  let biggest = 0, fastest = '';
  for (let i = 0; i < 400; i++) {
    g.tick(0.1);
    for (const e of g.state.enemies) {
      if (e.hp <= 0) continue;
      const p = prev.get(e.id);
      if (p) {
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d > biggest) { biggest = d; fastest = e.type; }
        if (e.attackTimer > p.at + 0.5) resets.set(e.type, +e.attackTimer.toFixed(3));
      }
      prev.set(e.id, { x: e.x, z: e.z, at: e.attackTimer });
    }
  }
  // 近戰間隔 = 1.8 / 1.3；遠程 = each / 1.3
  for (const [type, at] of resets) {
    const rng = MONSTER_RANGED[type], expect = rng ? rng.every / MONSTER_ATTACK_RATE : 1.8 / MONSTER_ATTACK_RATE;
    assert.ok(Math.abs(at - expect) < 0.02, `${type} attacks every ${expect.toFixed(3)}s (got ${at})`);
  }
  assert.ok(resets.size >= 3, 'Several monster types attacked during the run');
  // 每一步不會超過 速度×1.5×dt（再加上被推開的 1.2×dt 上限，以及近戰普攻暴擊一次擊退最多 0.75）
  const fastestSpeed = Math.max(...Object.values(ENEMIES).map(e => e.speed));
  assert.ok(biggest <= fastestSpeed * MONSTER_SPEED_MULT * 0.1 + 0.13 + 0.75, `No monster teleports (${biggest.toFixed(3)} by ${fastest})`);
}
// ── 地區立牌:怪物數量三級(I/II/III),只改同時出現的數量與補怪速度 ──
{
  const dg = createGame(null);
  assert.equal(dg.state.regionDensity.meadow, 2, 'Every region starts at level II');
  assert.equal(dg.regionDensity('meadow').numeral, 'II');
  assert.equal(dg.regionDensity('village'), null, 'The village has no sign');
  assert.equal(dg.setRegionDensity('meadow', 1).ok, true);
  assert.equal(dg.setRegionDensity('meadow', 1).ok, false, 'Setting the same level is a no-op');
  assert.equal(dg.regionDensity('meadow').cap, 16);
  assert.equal(dg.setRegionDensity('meadow', 4).ok, false, 'Only levels 1-3 are allowed');
  assert.equal(dg.setRegionDensity('meadow', 0).ok, false);
  const savedDensity = createGame(dg.serialize());
  assert.equal(savedDensity.state.regionDensity.meadow, 1, 'The level survives a save/load');
  assert.deepEqual(createGame({ ...dg.serialize(), regionDensity: { meadow: 9 } }).state.regionDensity.meadow, 2, 'Out-of-range saved values fall back to level II');
  assert.equal(createGame({ ...dg.serialize(), regionDensity: undefined }).state.regionDensity.forest, 2, 'Old saves without the field get level II');
  // 沒有獵人、沒有流浪英雄時,補怪只受上限限制:低密度停在 16、高密度可以超過 16。
  const capRun = (level, seconds) => {
    const g = createGame(null);
    g.state.hunters = []; g.state.wanderers = []; g.state.enemies = []; g.state.spawnTimer = 0;
    g.setRegionDensity('meadow', level);
    let peak = 0;
    run(g, seconds, false, st => { peak = Math.max(peak, st.enemies.filter(e => e.hp > 0 && e.type !== 'boss' && e.regionId === 'meadow').length); });
    return { peak, alive: g.state.enemies.filter(e => e.hp > 0 && e.regionId === 'meadow').length };
  };
  const low = capRun(1, 60), high = capRun(3, 60);
  assert.ok(low.peak <= dg.regionDensity('meadow').levels[0].cap, `Level I never exceeds its cap (peak ${low.peak})`);
  assert.ok(low.peak >= 6, `Level I still fills up (peak ${low.peak})`);
  assert.ok(high.peak > low.peak, `Level III allows more monsters (peak ${high.peak} vs ${low.peak})`);
  assert.ok(high.peak <= dg.regionDensity('meadow').levels[2].cap, 'Level III respects its cap');
  // 降級時,超過上限的魔物會被收掉(沒在交戰的)。
  const trim = createGame(null); trim.state.hunters = []; trim.state.wanderers = []; trim.state.enemies = []; trim.state.spawnTimer = 0;
  const meadowAlive = g => g.state.enemies.filter(e => e.hp > 0 && e.type !== 'boss' && e.regionId === 'meadow').length;
  trim.setRegionDensity('meadow', 3); run(trim, 50);
  assert.ok(meadowAlive(trim) > 16, 'Level III piles monsters up');
  trim.setRegionDensity('meadow', 1);
  run(trim, 0.3);
  assert.ok(meadowAlive(trim) <= 16, `Lowering the level trims the extra monsters (${meadowAlive(trim)} left)`);
}
// ── 地圖詳細資訊(2026-10-30):派遣出征的區域卡捲軸鈕。數值要跟實際出怪/數值表一致,不能另外抄一份 ──
{
  const info = createGame(), ri = info.regionInfo('snow');
  assert.ok(ri, 'regionInfo returns data for a hunting region');
  assert.equal(ri.monsters.length, 3, 'Every region lists its three monsters');
  assert.ok(ri.monsters.every(m => m.hp > 0 && m.attack > 0 && m.gold > 0 && m.xp > 0), 'Monster stats come from the real enemy table');
  assert.ok(ri.riskStars >= 1 && ri.riskStars <= 5, 'Risk stars stay in 1-5');
  assert.ok(Object.keys(ri.loot).length > 0 && Object.values(ri.loot).every(v => v > 0), 'Average loot per kill is listed');
  assert.equal(info.regionInfo('village'), null, 'The village is not a hunting region');
  assert.equal(ri.room, Math.round(info.huntRoom('snow') * 10) / 10, 'Region detail shows hunting capacity'); assert.ok(ri.room > 0 && Number.isInteger(ri.wanderersHere));
  const fit = ri.fit([]);
  assert.ok(fit && ['easy', 'ok', 'hard'].includes(fit.verdict) && fit.threat > 0 && fit.comfort > 0, 'Squad fit compares comfort against regional threat');
  const weakest = info.regionInfo('meadow'), strongest = info.regionInfo('mountain');
  assert.ok(Math.max(...strongest.monsters.map(m => m.attack)) > Math.max(...weakest.monsters.map(m => m.attack)), 'Mountain hits harder than the meadow');
  assert.ok(strongest.riskStars > weakest.riskStars, 'Danger stars follow region risk');
  for (const [x, w] of [[strongest, strongest.risk], [weakest, 1]]) for (const mo of x.monsters) assert.equal(mo.goldNow, Math.round(mo.gold * w), x.id + ' shown gold/xp include region risk (difficulty 0)');
  assert.equal(fit.threat, Math.round(Math.max(...ri.monsters.map(m => m.attack)) * ri.risk), 'Threat is the hardest monster times the regional multiplier');
}
const dead = createGame(), fallen = isolate(dead); fallen.hp = 0; run(dead, 0.2, true); assert.equal(fallen.status, '復活中'); assert.equal(dead.state.counts.deaths, 1); run(dead, 10, true); assert.ok(fallen.hp > 0 && fallen.reviveTimer === 0);

const dungeon = createGame(); assert.equal(dungeon.startDungeon().ok, false); assert.equal(dungeon.construct('dungeon').ok, true);
assert.equal(dungeon.startDungeon(['x', 'y', 'z']).ok, false); assert.equal(dungeon.startDungeon([dungeon.state.hunters[0].id, dungeon.state.hunters[0].id, dungeon.state.hunters[0].id]).ok, false);
assert.equal(dungeon.startDungeon().ok, true); assert.equal(dungeon.startDungeon().ok, false); const partyIds = [...dungeon.state.dungeon.hunterIds];
assert.equal(dungeon.startArena(partyIds).ok, false); run(dungeon, 60, false, assertFiniteEconomy);
assert.equal(dungeon.state.dungeon.active, false); assert.equal(dungeon.state.dungeon.bestFloor, 1); assert.equal(dungeon.state.dungeon.floor, 2); assert.equal(dungeon.state.counts.dungeonWins, 1);
assert.ok(dungeon.state.dungeon.reward.gold > 0); assert.ok(partyIds.every(hid => dungeon.state.hunters.find(h => h.id === hid).task !== 'dungeon'));
// 存讀檔測的是「打到一半存檔、讀回來接著打完」:小隊加厚血量,免得開局 Lv.1 前排挨到致命一擊 → 緊急撤退(2026-11-17)把這層打掉
const dungeonSave = createGame(); dungeonSave.construct('dungeon'); dungeonSave.startDungeon(); for (const h of dungeonSave.state.hunters.filter(h => dungeonSave.state.dungeon.hunterIds.includes(h.id))) { h.maxHp = h.hp = 2000; } run(dungeonSave, 8);
const resumedDungeon = createGame(dungeonSave.serialize()); assert.equal(resumedDungeon.state.dungeon.active, true); run(resumedDungeon, 65); assert.equal(resumedDungeon.state.dungeon.bestFloor, 1);
const losingDungeon = createGame(); losingDungeon.construct('dungeon'); losingDungeon.startDungeon();
for (const h of losingDungeon.state.hunters.filter(h => losingDungeon.state.dungeon.hunterIds.includes(h.id))) h.hp = 0;
run(losingDungeon, 0.2); assert.equal(losingDungeon.state.dungeon.active, false); assert.equal(losingDungeon.state.dungeon.bestFloor, 0); run(losingDungeon, 9); assert.ok(losingDungeon.state.hunters.every(h => h.hp > 0));

const arena = createGame(); assert.equal(arena.startArena().ok, false); assert.equal(arena.construct('training').ok, true); assert.equal(arena.startArena().ok, true);
assert.equal(arena.startDungeon(arena.state.arena.hunterIds).ok, false); run(arena, 45, false, assertFiniteEconomy); assert.equal(arena.state.arena.active, false); assert.equal(arena.state.arena.wins, 1); assert.equal(arena.state.arena.opponent, '暮林訓練隊');

{ // 2026-11-17 地下城結束方式(結算視窗用):撤退 ≠ 倒下
  const g = createGame(), st = g.state; g.construct('dungeon');
  for (const h of st.hunters) { h.hp = h.maxHp; h.satiety = h.mood = h.stamina = 100; }
  assert.equal(g.startDungeon().ok, true); assert.equal(g.retreatDungeon().ok, true);
  assert.equal(st.dungeon.endKind, 'retreat'); assert.equal(st.dungeon.active, false);
}
{ // 2026-11-17 多的材料半價賣給行商:單價 = 收購價 × 0.5,低於收購價(不會買賣套利)
  const g = createGame(), st = g.state; st.flour = 300; const gold0 = st.gold;
  const r = g.sellMaterial('flour', 50); assert.equal(r.ok, true);
  assert.equal(st.flour, 250); assert.equal(st.gold - gold0, Math.floor(50 * MATERIALS.flour.price * 0.5));
  assert.ok(MATERIALS.flour.price * 0.5 < MATERIALS.flour.price, 'sell below buy price');
  assert.equal(g.sellMaterial('flour', 999).ok, true); assert.equal(st.flour, 0, 'sells at most what is in stock');
  assert.equal(g.sellMaterial('flour', 10).ok, false, 'nothing left to sell');
  assert.equal(g.sellMaterial('nope', 10).ok, false);
  st.buildings.trading = 0; st.herb = 500; assert.equal(g.sellMaterial('herb', 50).ok, false, 'needs a trading post');
}
{ // 2026-11-25 被招募走的流浪英雄會補回一位(state.wandererDue;缺祭司先補祭司);沒人被招募、或池子被清空(測試/作弊)都不會自己長
  // 2026-11-26 拿掉日夜:「隔天」改成真實時間 REALTIME.wandererEvery(遊戲時間跑多快、有沒有暫停都不影響)
  const quietTick = (gm, sec = 1) => { for (let i = 0; i < sec * 10; i++) { gm.state.enemies = []; gm.state.spawnTimer = 0; gm.tick(0.1); } };
  const clk = fakeClock(), g = createGame(null, { now: clk.now }), st = g.state; st.enemies = []; st.gold = 1e5; st.capacity = 99;
  st.hunters = st.hunters.filter(h => h.classId !== 'priest'); st.wanderers = st.wanderers.filter(w => w.classId !== 'priest');
  assert.equal(st.wanderers.length, CLASSES.length - 1); assert.equal(st.wandererNextAt, null, 'nothing owed → no timer');
  const w0 = st.wanderers[0]; w0.affinity = 100; assert.equal(g.recruit(w0.id).ok, true);
  assert.equal(st.wanderers.length, CLASSES.length - 2); assert.equal(st.wandererDue, 1, 'one replacement is owed');
  assert.equal(st.wandererNextAt, T0 + REALTIME.wandererEvery, 'the replacement is due one real interval after the recruit');
  { const back = createGame(g.serialize(), { now: clk.now }).state; assert.equal(back.wandererDue, 1, 'the debt survives save/load'); assert.equal(back.wandererNextAt, st.wandererNextAt, 'so does its real-time due date'); }
  const before = st.wanderers.map(w => w.id);
  quietTick(g, 600);   // 10 分鐘「遊戲時間」,真實時間一點都沒過 → 不補(以前的換日在這裡會補)
  assert.equal(st.wanderers.length, CLASSES.length - 2, 'game time alone (no real time) does not bring the replacement');
  clk.add(REALTIME.wandererEvery - 1); quietTick(g); assert.equal(st.wanderers.length, CLASSES.length - 2, 'one millisecond early → still waiting');
  st.paused = true; clk.add(1); g.tick(1); assert.equal(st.wanderers.length, CLASSES.length - 2, 'a paused game does not step');
  st.paused = false; quietTick(g);
  assert.equal(st.wanderers.length, CLASSES.length - 1, 'the replacement arrives once the real interval has passed (also after a pause)'); assert.equal(st.wandererDue, 0); assert.equal(st.wandererNextAt, null);
  const fresh = st.wanderers.find(w => !before.includes(w.id));
  assert.equal(fresh.classId, 'priest', 'a missing priest is offered first (old visitor guarantee)');
  assert.equal(fresh.affinity, affinityStart(fresh.id)); assert.ok(st.log.some(l => l.text.includes(fresh.name) && l.text.includes('好感度')));
  const n = st.wanderers.length; clk.add(REALTIME.wandererEvery * 3); quietTick(g); assert.equal(st.wanderers.length, n, 'nothing owed → no arrival');
  const eClk = fakeClock(), e = createGame(null, { now: eClk.now }); e.state.wanderers = []; eClk.add(REALTIME.wandererEvery * 3); quietTick(e); assert.equal(e.state.wanderers.length, 0, 'an emptied pool does not regrow by itself');
  // 欠兩位、離開很久:回來第一步補齊,但一次間隔一位的節奏照算(錯過的全部補上),不會超過 AFFINITY.pool
  { const c2 = fakeClock(), g2 = createGame(null, { now: c2.now }), s2 = g2.state; s2.gold = 1e5; s2.capacity = 99; s2.wanderers = s2.wanderers.slice(0, 5);
    for (const w of s2.wanderers.slice(0, 2)) { w.affinity = 100; assert.equal(g2.recruit(w.id).ok, true); }
    assert.equal(s2.wandererDue, 1, 'below the minimum the pool refills at once; the rest is owed'); assert.equal(s2.wanderers.length, AFFINITY.min);
    s2.wandererDue = 3; c2.add(REALTIME.wandererEvery * 1.5); quietTick(g2);
    assert.equal(s2.wanderers.length, AFFINITY.min + 1, 'after 1.5 intervals exactly one has come'); assert.equal(s2.wandererNextAt, T0 + REALTIME.wandererEvery * 2);
    c2.add(REALTIME.wandererEvery * 50); quietTick(g2);
    assert.equal(s2.wanderers.length, AFFINITY.pool, 'a long absence fills up to the pool cap, not beyond'); assert.equal(s2.wandererDue, 0); assert.equal(s2.wandererNextAt, null); }
  // 招募後少於 AFFINITY.min 立刻補(算在欠的人數裡)
  const m = createGame(), ms = m.state; ms.gold = 1e5; ms.capacity = 99; ms.wanderers = ms.wanderers.slice(0, AFFINITY.min);
  const mw = ms.wanderers[0]; mw.affinity = 100; assert.equal(m.recruit(mw.id).ok, true);
  assert.equal(ms.wanderers.length, AFFINITY.min, 'the pool never drops below the minimum'); assert.equal(ms.wandererDue, 0);
}
{ // 2026-11-25 招募好感度:門檻(稀有度越低越低)與成功率的純函式
  assert.equal(affinityNeed('normal'), AFFINITY.need.normal); assert.equal(affinityNeed('__proto__'), 100); assert.equal(affinityNeed('nope'), 100);
  assert.ok(affinityNeed('normal') < affinityNeed('rare') && affinityNeed('rare') < affinityNeed('superior') && affinityNeed('superior') < affinityNeed('heroic'), 'lower rarity needs less affinity');
  const N = AFFINITY.need.rare, R = AFFINITY.ramp;
  assert.equal(recruitChance({ rarity: 'rare', affinity: N }), 1); assert.equal(recruitChance({ rarity: 'rare', affinity: 100 }), 1);
  assert.equal(recruitChance({ rarity: 'rare', affinity: N - R }), 0); assert.equal(recruitChance({ rarity: 'rare', affinity: 0 }), 0); assert.equal(recruitChance({ rarity: 'rare' }), 0);
  assert.ok(Math.abs(recruitChance({ rarity: 'rare', affinity: N - R / 2 }) - 0.5) < 1e-9, 'chance rises linearly inside the ramp');
  for (let i = 0; i < 50; i++) { const a = affinityStart('w' + i); assert.ok(Number.isInteger(a) && a >= AFFINITY.start[0] && a <= AFFINITY.start[1]); }
}
{ // 2026-11-25 好感度從村莊服務來:付費服務 +service、賣完 miss、自己沒錢(基本服務)不變;交易所賣出 +trade;背包滿了交易所卻不收 refuse;鐵匠鋪買到裝備 +gear;獵人沒有好感度
  const restaurant = BUILDINGS.find(b => b.id === 'restaurant'), market = BUILDINGS.find(b => b.id === 'trading'), forge = BUILDINGS.find(b => b.id === 'forge');
  const setup = () => { const g = createGame(), st = g.state; st.enemies = []; st.hunters = st.hunters.slice(0, 1); const w = st.wanderers[0]; st.wanderers = [w];
    for (const k of MATERIAL_KEYS_T) { w.inventory[k] = 0; st.tradeRequests[k] = 0; } Object.assign(w, { satiety: 100, stamina: 100, mood: 100, task: null, route: [], gold: 500, affinity: 50, lastTownVisit: st.time }); w.hp = w.maxHp; return { g, st, w }; };
  const until = (g, cond, sec = 60) => { for (let i = 0; i < sec * 10 && !cond(); i++) { g.state.enemies = []; g.state.spawnTimer = 0; g.tick(0.1); } assert.ok(cond(), 'condition reached'); };
  { const { g, st, w } = setup(); Object.assign(w, doorStand(restaurant, restaurant)); w.satiety = 10;
    until(g, () => w.servedVisit.includes('food')); assert.equal(w.affinity, 50 + AFFINITY.service, 'a paid meal raises affinity');
    const h = st.hunters[0]; assert.equal(h.affinity, undefined, 'hunters have no affinity'); }
  { const { g, st, w } = setup(); Object.assign(w, doorStand(restaurant, restaurant)); w.satiety = 10; st.stocks.food = 0; const basic0 = st.counts.basicServices;
    until(g, () => w.servedVisit.includes('food')); assert.equal(w.affinity, 50 + AFFINITY.miss, 'sold out → disappointed'); assert.ok(st.counts.basicServices > basic0); }
  { const { g, w } = setup(); Object.assign(w, doorStand(restaurant, restaurant)); w.satiety = 10; w.gold = 0;
    until(g, () => w.servedVisit.includes('food')); assert.equal(w.affinity, 50, 'a broke wanderer on the free basic meal neither gains nor loses'); }
  { const { g, st, w } = setup(); Object.assign(w, doorStand(market, market)); w.satiety = 10; w.inventory.ore = 5; g.setTradeRequest('ore', 10);
    until(g, () => w.tradedVisit); assert.equal(w.affinity, 50 + AFFINITY.trade, 'selling loot at the exchange raises affinity'); assert.equal(w.inventory.ore, 0); }
  { const { g, st, w } = setup(); w.satiety = 10; w.inventory.ore = 20;   // 背包 ≥ TRADE_BAG(14)、沒有任何收購量
    until(g, () => w.inTown); assert.equal(w.affinity, 50 + AFFINITY.refuse, 'a full bag the exchange will not buy costs a little affinity'); }
  // 2026-11-26 流浪英雄不再「出門 110 秒、鐵匠鋪有貨」就回村(打到快沒血才回),所以這裡用「餓了回村」帶他進村,順路逛鐵匠鋪
  { const { g, st, w } = setup(); Object.assign(w, doorStand(forge, forge)); w.lastTownVisit = -1000; w.gold = 5000; st.gearStock.chest[1] = 1; w.satiety = 10;
    until(g, () => w.task === 'shop'); const a0 = w.affinity;
    until(g, () => w.shoppedVisit); assert.equal(st.gearStock.chest[1], 0); assert.equal(w.affinity, a0 + AFFINITY.gear, 'buying gear at the forge raises affinity'); }
  { const { g, w } = setup(); w.affinity = 99; Object.assign(w, doorStand(restaurant, restaurant)); w.satiety = 10;
    until(g, () => w.servedVisit.includes('food')); assert.equal(w.affinity, 100, 'affinity is capped at 100'); }
}
{ // 2026-11-25 邀請:好感度太低(0%)直接擋、不扣錢不冷卻;未滿門檻照成功率擲骰,婉拒不收金幣、好感 fail、冷卻內不能再邀(存讀檔保留),冷卻過了可以;倒下的不能邀;獵人 id 不能邀
  // 2026-11-26:冷卻從「明天」改成真實時間 REALTIME.recruitRetry
  const clk = fakeClock(), g = createGame(null, { now: clk.now }), st = g.state; st.gold = 1e5; st.capacity = 99; st.enemies = [];
  const w = st.wanderers.find(x => x.rarity === 'normal'), floor = affinityNeed('normal') - AFFINITY.ramp;
  w.affinity = floor - 1; const g0 = st.gold;
  let r = g.recruit(w.id); assert.equal(r.ok, false); assert.ok(r.message.includes('好感度還不夠')); assert.equal(st.gold, g0); assert.equal(w.recruitRetryAt, 0); assert.equal(w.affinity, floor - 1);
  assert.equal(g.recruitQuote(w.id).why, '好感度不足'); assert.equal(g.recruitQuote(w.id).ok, false);
  w.affinity = floor + 0.001;   // 成功率約 0.007% → 一定被婉拒(亂數固定)
  const q = g.recruitQuote(w.id); assert.ok(q.chance > 0 && q.chance < 0.001 && q.ok);
  r = g.recruit(w.id); assert.equal(r.ok, false); assert.equal(r.declined, true); assert.equal(st.gold, g0, 'a declined invitation costs no gold');
  assert.ok(Math.abs(w.affinity - (floor + 0.001 + AFFINITY.fail)) < 1e-9); assert.equal(w.recruitRetryAt, T0 + REALTIME.recruitRetry); assert.equal(st.counts.recruitDeclined, 1);
  assert.ok(st.wanderers.includes(w) && st.log.some(l => l.text.includes('婉拒')));
  w.affinity = 100; const cq = g.recruitQuote(w.id); assert.equal(cq.cooldown, true); assert.equal(cq.ok, false); assert.equal(cq.retryIn, REALTIME.recruitRetry); assert.equal(cq.why, '剛婉拒過');
  r = g.recruit(w.id); assert.equal(r.ok, false); assert.ok(r.message.includes('分鐘後再來邀請'), r.message); assert.equal(st.gold, g0);
  const back = createGame(g.serialize(), { now: clk.now }), bw = back.state.wanderers.find(x => x.id === w.id);
  assert.equal(bw.affinity, 100); assert.equal(bw.recruitRetryAt, T0 + REALTIME.recruitRetry); assert.equal(back.state.counts.recruitDeclined, 1); assert.equal(back.recruit(w.id).ok, false, 'cooldown survives save/load');
  for (let i = 0; i < 6000; i++) { st.enemies = []; st.spawnTimer = 0; g.tick(0.1); }   // 10 分鐘遊戲時間:冷卻看真實時間,沒過就是沒過
  assert.equal(g.recruitQuote(w.id).cooldown, true, 'game time does not shorten the real-time cooldown');
  clk.add(REALTIME.recruitRetry - 1000); assert.equal(g.recruitQuote(w.id).retryIn, 1000);
  clk.add(1000); assert.equal(g.recruitQuote(w.id).cooldown, false); assert.equal(g.recruit(w.id).ok, true, 'after the real-time cooldown the invitation can be repeated');
  { const c3 = fakeClock(), s3 = createGame(null, { now: c3.now }).serialize(); s3.wanderers[0].recruitRetryAt = T0 + 365 * 86400e3;   // 存檔裡的冷卻遠在未來(時鐘被調過/換裝置)→ 夾在一次冷卻內
    assert.equal(createGame(s3, { now: c3.now }).state.wanderers[0].recruitRetryAt, T0 + REALTIME.recruitRetry);
    s3.wanderers[0].recruitRetryAt = T0 - 1; assert.equal(createGame(s3, { now: c3.now }).state.wanderers[0].recruitRetryAt, 0, 'an expired cooldown is cleared'); }
  const down = st.wanderers[0]; down.affinity = 100; down.hp = 0; assert.equal(g.recruit(down.id).ok, false); assert.equal(g.recruitQuote(down.id).why, '倒下中');
  const poor = st.wanderers[1]; poor.affinity = 100; st.gold = 5; assert.equal(g.recruit(poor.id).ok, false); assert.ok(g.recruitQuote(poor.id).why.includes('金幣'));
  assert.equal(g.recruit(st.hunters[0].id).ok, false, 'a hunter id is not a recruit target'); assert.equal(g.recruitQuote(st.hunters[0].id), null);
}
{ // 2026-11-25 舊存檔:有 visitors、流浪英雄沒有好感度 → 讀得進來;visitors 丟掉;好感度 = AFFINITY.legacy;壞值夾住;流浪英雄太少補到 AFFINITY.min
  const raw = createGame().serialize();
  raw.visitors = [{ id: 'v3', classId: 'archer', rarity: 'heroic', trait: 'swift', cost: 211 }, { id: 'v4', classId: 'traveler', rarity: 'rare', trait: 'brave', cost: 90 }];
  for (const w of raw.wanderers) { delete w.affinity; delete w.recruitRetryDay; delete w.recruitRetryAt; }
  delete raw.wandererDue; delete raw.counts.recruitDeclined;
  raw.wanderers[1].affinity = 250; raw.wanderers[2].affinity = 'x'; raw.wanderers[3].recruitRetryDay = 1e9; raw.wanderers[4].affinity = -3;
  assert.equal(inspectSave(JSON.stringify(raw)).ok, true, 'old save still previews');
  for (const input of [raw, JSON.stringify(raw)]) {
    const g = createGame(input), st = g.state;
    assert.equal(st.visitors, undefined, 'visitor board dropped'); assert.equal(st.wandererDue, 0);
    assert.equal(st.wanderers[0].affinity, AFFINITY.legacy); assert.equal(st.wanderers[1].affinity, 100); assert.equal(st.wanderers[2].affinity, AFFINITY.legacy); assert.equal(st.wanderers[4].affinity, 0);
    assert.ok(st.wanderers.every(w => w.recruitRetryDay === undefined && Number.isFinite(w.recruitRetryAt) && w.recruitRetryAt >= 0), 'old day-based cooldown is converted, not kept');
    assert.ok(st.wanderers[3].recruitRetryAt <= g.realNow() + REALTIME.recruitRetry, 'a huge old cooldown is capped to one real-time cooldown');
    // 舊存檔的普通流浪英雄有機會、稀有以上還要照顧幾趟
    const n = st.wanderers.find(w => w.rarity === 'normal' && w.affinity === AFFINITY.legacy);
    if (n) assert.ok(g.recruitQuote(n.id).chance > 0);
    const s2 = createGame(g.serialize()).state; assert.deepEqual(s2.wanderers.map(w => w.affinity), st.wanderers.map(w => w.affinity), 'affinity round-trips');
  }
  const few = createGame().serialize(); few.wanderers = few.wanderers.slice(0, 2).map(w => { const { affinity, ...rest } = w; return rest; });
  const fg = createGame(few); assert.equal(fg.state.wanderers.length, AFFINITY.min, 'old saves keep at least the minimum pool');
  assert.ok(fg.state.wanderers.slice(2).every(w => w.affinity === affinityStart(w.id)), 'topped-up wanderers start fresh');
}
{ // 2026-11-25 離線:好感度照取樣期速率外推(服務以剩下的庫存為上限,買不到算斷貨);被招募走的人在外推跳過的天數裡補回
  const make = stock => { const g = createGame(), st = g.state; for (const k of Object.keys(st.stocks)) st.stocks[k] = stock; for (const w of st.wanderers) w.affinity = 50; return g; };
  const mean = g => g.state.wanderers.reduce((n, w) => n + w.affinity, 0) / g.state.wanderers.length;
  const rich = make(5000), snapR = rich.offlineSnapshot(); rich.simulate(OFFLINE.sample); const sampledR = mean(rich); rich.offlineFinish(snapR, 2 * 3600);
  assert.ok(sampledR > 50 && mean(rich) > sampledR, `well-stocked village: affinity keeps rising offline (${sampledR.toFixed(1)} → ${mean(rich).toFixed(1)})`);
  const poor = make(0), snapP = poor.offlineSnapshot(); poor.simulate(OFFLINE.sample); const sampledP = mean(poor); poor.offlineFinish(snapP, 2 * 3600);
  assert.ok(sampledP < 50 && mean(poor) < sampledP, `sold-out village: affinity keeps falling offline (${sampledP.toFixed(1)} → ${mean(poor).toFixed(1)})`);
  for (const g of [rich, poor]) assert.ok(g.state.wanderers.every(w => Number.isFinite(w.affinity) && w.affinity >= 0 && w.affinity <= 100));
  // 2026-11-26:被招募走的人照真實時間補——存檔時欠 2 位,關掉遊戲 1 小時再回來 → 讀檔、離線結算後 2 位都到了
  const dc = fakeClock(), due = createGame(null, { now: dc.now }), ds0 = due.state; ds0.wanderers = ds0.wanderers.slice(0, 4); ds0.wandererDue = 2;
  due.tick(0.1); assert.equal(ds0.wandererNextAt, T0 + REALTIME.wandererEvery, 'a debt without a due date gets one');
  const saved = due.serialize(); dc.add(3600e3);
  const back = createGame(saved, { now: dc.now }), ds = back.state; assert.equal(ds.wanderers.length, 4, 'loading alone does not change the pool');
  const snapD = back.offlineSnapshot(); back.simulate(OFFLINE.sample); back.offlineFinish(snapD, 3600);
  assert.equal(ds.wanderers.length, 6, 'owed wanderers arrive for the real time spent away'); assert.equal(ds.wandererDue, 0); assert.equal(ds.wandererNextAt, null);
}
{ // 2026-11-26 拿掉日夜的存檔遷移:舊存檔的 day、wandererDue(沒有到期時間)、recruitRetryDay、affLast.day、settings.night 都讀得進來並換成真實時間
  const clk = fakeClock(), raw = createGame(null, { now: clk.now }).serialize();
  raw.time = 240 * 4 + 60; raw.day = 5;   // 舊的第 5 天,這一天還剩 180 秒
  raw.wandererDue = 1; delete raw.wandererNextAt; raw.settings = { ...raw.settings, night: false };
  for (const w of raw.wanderers) { delete w.recruitRetryAt; w.recruitRetryDay = 0; }
  raw.wanderers[0].recruitRetryDay = 6;   // 「明天才能再邀」
  raw.wanderers[1].recruitRetryDay = 5;   // 今天就能邀(已過)
  raw.wanderers[2].affLast = { kind: 'trade', delta: 2, item: null, name: null, day: 5 };
  raw.wanderers[3].affLast = { kind: 'svc', delta: 3, item: 'food', name: 'x', day: 3 };
  raw.wanderers[4].affLast = { kind: 'trade', delta: 2, item: null, name: null, day: 6 };   // 比舊的今天還晚 → 壞值丟掉
  assert.equal(inspectSave(JSON.stringify(raw)).ok, true, 'an old save with day fields still previews');
  assert.equal(inspectSave(JSON.stringify(raw)).summary.time, raw.time, 'the preview reports game time instead of a day');
  const g = createGame(raw, { now: clk.now }), st = g.state;
  assert.equal(st.day, undefined, 'no more state.day'); assert.equal(g.serialize().day, undefined, 'new saves have no day field');
  assert.equal(st.settings.night, undefined, 'the night setting is dropped');
  assert.equal(st.wandererNextAt, T0 + 180e3, 'an owed wanderer is due when the old day would have ended (here 180 s)');
  assert.equal(st.wanderers[0].recruitRetryAt, T0 + 180e3, '"try again tomorrow" becomes the rest of the old day in real time');
  assert.equal(st.wanderers[1].recruitRetryAt, 0, 'an already expired old cooldown is cleared');
  assert.ok(st.wanderers.every(w => !('recruitRetryDay' in w)), 'the old field is not kept');
  assert.deepEqual(st.wanderers[2].affLast, { kind: 'trade', delta: 2, item: null, name: null, at: T0 }, 'an affLast from the old "today" is dated now');
  assert.deepEqual(st.wanderers[3].affLast, { kind: 'svc', delta: 3, item: 'food', name: PRODUCTS.food.name, at: T0 - 2 * 240e3 }, 'older ones move back one old day (240 s) per day');
  assert.equal(st.wanderers[4].affLast, undefined, 'a day after the old today is invalid');
  // 舊存檔的到期時間就算比一個間隔還久也夾住;沒欠人就沒有到期時間
  const raw2 = createGame(null, { now: clk.now }).serialize(); raw2.time = 0; raw2.wandererDue = 2; delete raw2.wandererNextAt;
  assert.equal(createGame(raw2, { now: clk.now }).state.wandererNextAt, T0 + Math.min(REALTIME.wandererEvery, 240e3));
  raw2.wandererNextAt = T0 + 1e12; assert.equal(createGame(raw2, { now: clk.now }).state.wandererNextAt, T0 + REALTIME.wandererEvery, 'a far-future due date is capped');
  raw2.wandererDue = 0; assert.equal(createGame(raw2, { now: clk.now }).state.wandererNextAt, null);
}
{ // 2026-11-26 real-clock.js:真實的晚上、本機日曆日、「多久以前」「還要多久」「遊戲時間」文字
  const at = (h, m = 0, d = 26) => new Date(2026, 10, d, h, m).getTime();   // 本機時間
  assert.equal(isRealNight(at(12)), false); assert.equal(isRealNight(at(18, 59)), false); assert.equal(isRealNight(at(19)), true);
  assert.equal(isRealNight(at(2)), true); assert.equal(isRealNight(at(5, 59)), true); assert.equal(isRealNight(at(6)), false);
  assert.equal(localDayIndex(at(23, 59)) + 1, localDayIndex(at(0, 1, 27)), 'local midnight changes the day');
  assert.equal(localDayIndex(at(0, 0)), localDayIndex(at(23, 59)));
  const now = at(12);
  assert.equal(agoText(now - 30e3, now), ''); assert.equal(agoText(now - 5 * 60e3, now), '5 分鐘前 '); assert.equal(agoText(now - 3 * 3600e3, now), '3 小時前 ');
  assert.equal(agoText(at(20, 0, 25), now), '昨天 '); assert.equal(agoText(at(9, 0, 23), now), '3 天前 ');
  assert.equal(agoText(at(23, 50, 25), at(0, 10)), '20 分鐘前 ', 'just past midnight is not "yesterday"');
  assert.equal(agoText(now + 60e3, now), '', 'a future time shows no prefix'); assert.equal(agoText(NaN, now), ''); assert.equal(agoText(undefined, now), '');
  assert.equal(waitText(REALTIME.recruitRetry), '3 分鐘'); assert.equal(waitText(61e3), '2 分鐘'); assert.equal(waitText(1500), '2 秒'); assert.equal(waitText(0), '0 秒');
  assert.equal(playTimeText(0), '0 分鐘'); assert.equal(playTimeText(59 * 60 + 59), '59 分鐘'); assert.equal(playTimeText(2 * 3600 + 5 * 60), '2 小時 5 分'); assert.equal(playTimeText('x'), '0 分鐘');
  // 核心不直接呼叫 Date.now:注入的時鐘就是 game.realNow();setClock 可以換掉
  const c = fakeClock(), g = createGame(null, { now: c.now }); assert.equal(g.realNow(), T0); c.add(5); assert.equal(g.realNow(), T0 + 5);
  g.setClock(() => 42); assert.equal(g.realNow(), 42); g.setClock(() => NaN); assert.ok(Math.abs(g.realNow() - Date.now()) < 5000, 'a broken clock falls back to Date.now');
  // 遊戲核心與畫面都不再有遊戲內日夜
  const gameSrc = fs.readFileSync(new URL('./src/pixel-game.js', import.meta.url), 'utf8'), worldSrc = fs.readFileSync(new URL('./src/pixel-world.js', import.meta.url), 'utf8');
  const uiSrc = fs.readFileSync(new URL('./src/pixel-ui.js', import.meta.url), 'utf8'), htmlSrc = fs.readFileSync(new URL('./src/pixel-index.html', import.meta.url), 'utf8');
  assert.ok(!/state\.day\b/.test(gameSrc), 'pixel-game.js has no state.day'); assert.ok(!/Date\.now\(\)\s*[;)]/.test(gameSrc.replace("() => Date.now()", '').replace('return Number.isFinite(v) ? v : Date.now();', '').replace("clock = typeof fn === 'function' ? fn : () => Date.now();", '')), 'the sim core reads real time only through the injected clock');
  // 2026-11-28 使用者:「只要渲染畫面要有白天黑夜，其他維持原狀」→ 夜色覆蓋層回來，但仍然沒有遊戲內天數/晝夜規則
  assert.ok(/nightLayer/.test(worldSrc) && /function setTime/.test(worldSrc) && /function setNight/.test(worldSrc), 'the renderer has the night overlay + setTime/setNight (visual only)');
  assert.ok(!/NIGHT_WINDOWS/.test(worldSrc), 'night is one multiply layer — no per-window light table');
  assert.ok(!/day-clock|paintDayClock/.test(uiSrc) && !/day-clock/.test(htmlSrc), 'no day clock HUD came back');
  assert.ok(/nightPhaseNow/.test(uiSrc) && /setTime\?\.\(nightPhaseNow\(\)\)/.test(uiSrc), 'the UI feeds the real-clock phase into the renderer');
}
{ // 2026-11-25 UX:w.affLast = 最近一次好感度變化 { kind, delta, item, name, at }(招募卡顯示「上次為什麼升/降」;2026-11-26 起 at = 真實時間毫秒,取代遊戲天數 day)
  const restaurant = BUILDINGS.find(b => b.id === 'restaurant'), market = BUILDINGS.find(b => b.id === 'trading'), forge = BUILDINGS.find(b => b.id === 'forge');
  const clk = fakeClock(), now = clk.now;   // 時鐘固定不動 → 每一筆的 at 都是 T0
  const setup = (aff = 50) => { const g = createGame(null, { now }), st = g.state; st.enemies = []; st.hunters = st.hunters.slice(0, 1); const w = st.wanderers[0]; st.wanderers = [w];
    for (const k of MATERIAL_KEYS_T) { w.inventory[k] = 0; st.tradeRequests[k] = 0; } Object.assign(w, { satiety: 100, stamina: 100, mood: 100, task: null, route: [], gold: 500, affinity: aff, lastTownVisit: st.time }); w.hp = w.maxHp; return { g, st, w }; };
  const until = (g, cond, sec = 60) => { for (let i = 0; i < sec * 10 && !cond(); i++) { g.state.enemies = []; g.state.spawnTimer = 0; g.tick(0.1); } assert.ok(cond(), 'condition reached'); };
  const plain = (kind, delta, at) => ({ kind, delta, item: null, name: null, at });
  assert.ok(createGame().state.wanderers.every(w => w.affLast === undefined), 'nothing happened yet → no affLast');
  // 遊戲實際跑出來的每一種
  { const { g, st, w } = setup(); Object.assign(w, doorStand(restaurant, restaurant)); w.satiety = 10;
    until(g, () => w.servedVisit.includes('food'));
    assert.deepEqual(w.affLast, { kind: 'svc', delta: AFFINITY.service, item: 'food', name: PRODUCTS.food.name, at: T0 }, 'paid service'); }
  { const { g, st, w } = setup(); Object.assign(w, doorStand(restaurant, restaurant)); w.satiety = 10; st.stocks.food = 0;
    until(g, () => w.servedVisit.includes('food'));
    assert.deepEqual(w.affLast, { kind: 'miss', delta: AFFINITY.miss, item: 'food', name: PRODUCTS.food.name, at: T0 }, 'sold out'); }
  { const { g, st, w } = setup(); const prev = plain('trade', 2, T0 - 5); w.affLast = { ...prev }; Object.assign(w, doorStand(restaurant, restaurant)); w.satiety = 10; w.gold = 0;
    until(g, () => w.servedVisit.includes('food')); assert.deepEqual(w.affLast, prev, 'could not afford (basic service, delta 0) → affLast untouched'); }
  { const { g, st, w } = setup(); Object.assign(w, doorStand(market, market)); w.satiety = 10; w.inventory.ore = 5; g.setTradeRequest('ore', 10);
    until(g, () => w.tradedVisit); assert.deepEqual(w.affLast, plain('trade', AFFINITY.trade, T0), 'exchange bought loot'); }
  { const { g, st, w } = setup(); w.satiety = 10; w.inventory.ore = 20;
    until(g, () => w.inTown); assert.deepEqual(w.affLast, plain('refuse', AFFINITY.refuse, T0), 'full bag refused'); }
  { const { g, st, w } = setup(); Object.assign(w, doorStand(forge, forge)); w.lastTownVisit = -1000; w.gold = 5000; st.gearStock.chest[1] = 1; w.satiety = 10;   // 餓了回村、順路逛鐵匠鋪(見上)
    until(g, () => w.shoppedVisit); const a = w.affLast, slot = EQUIP_SLOTS.find(s => w.gear[s]?.itemId === a?.item);
    assert.equal(a.kind, 'gear'); assert.equal(a.delta, AFFINITY.gear); assert.equal(a.at, T0); assert.ok(slot, 'item = the bought gear item id');
    assert.equal(a.name, gearItemView(w.gear[slot]).name, 'name = the gear display name'); }
  { const g = createGame(null, { now }), st = g.state; st.gold = 1e5; st.capacity = 99; st.enemies = [];
    const w = st.wanderers.find(x => x.rarity === 'normal'); w.affinity = affinityNeed('normal') - AFFINITY.ramp + 0.001;   // 成功率約 0.007% → 一定婉拒
    assert.equal(g.recruit(w.id).declined, true); assert.equal(w.affLast.kind, 'fail'); assert.ok(Math.abs(w.affLast.delta - AFFINITY.fail) < 1e-9);
    assert.equal(w.affLast.item, null); assert.equal(w.affLast.name, null); assert.equal(w.affLast.at, T0); }
  // 夾在 0–100:真正加減的量;夾完是 0 不覆蓋
  { const { g, st, w } = setup(99); Object.assign(w, doorStand(restaurant, restaurant)); w.satiety = 10;
    until(g, () => w.servedVisit.includes('food')); assert.equal(w.affinity, 100); assert.ok(Math.abs(w.affLast.delta - 1) < 1e-9, 'delta is the amount actually applied'); }
  { const { g, st, w } = setup(100); const prev = plain('gear', 5, T0 - 5); Object.assign(prev, { item: 'x' }); w.affLast = prev; Object.assign(w, doorStand(restaurant, restaurant)); w.satiety = 10;
    until(g, () => w.servedVisit.includes('food')); assert.equal(w.affinity, 100); assert.equal(w.affLast, prev, 'capped at 100 → previous affLast kept'); }
  { const { g, st, w } = setup(0); w.satiety = 10; w.inventory.ore = 20;
    until(g, () => w.inTown); assert.equal(w.affinity, 0); assert.equal(w.affLast, undefined, 'already 0 → a refusal does not write affLast'); }
  // 存讀檔來回;招募成獵人不帶過去
  { const { g, st, w } = setup(); Object.assign(w, doorStand(restaurant, restaurant)); w.satiety = 10; until(g, () => w.servedVisit.includes('food'));
    for (const input of [g.serialize(), JSON.stringify(g.serialize())]) assert.deepEqual(createGame(input, { now }).state.wanderers.find(x => x.id === w.id).affLast, w.affLast, 'affLast round-trips');
    st.gold = 1e5; st.capacity = 99; w.affinity = 100; assert.equal(g.recruit(w.id).ok, true);
    const h = st.hunters.at(-1); assert.equal(h.name, w.name); assert.equal(h.affLast, undefined, 'a recruited hunter does not carry affLast');
    assert.ok(createGame(g.serialize()).state.hunters.every(x => x.affLast === undefined)); }
  // 讀檔過濾:kind 不認得 / delta 非有限或 0 / at 不是有限正數(舊存檔:day 不是 1..舊的今天的整數)/ 該帶物品卻沒有 → 丟掉;名稱重算或過濾;不帶物品的 kind 清掉 item/name
  { const load = v => { const raw = createGame(null, { now }).serialize(); raw.wanderers[0].affLast = v; return createGame(raw, { now }).state.wanderers[0].affLast; };
    const gearId = EQUIPMENT[Object.keys(EQUIPMENT)[0]].id, at = T0 - 60e3;
    assert.equal(load(undefined), undefined, 'old saves load without it'); assert.equal(load(null), undefined); assert.equal(load('svc'), undefined);
    assert.equal(load({ kind: 'bribe', delta: 3, item: null, name: null, at }), undefined, 'unknown kind');
    for (const delta of [NaN, Infinity, -Infinity, '3', 0, null]) assert.equal(load({ kind: 'trade', delta, item: null, name: null, at }), undefined, `bad delta ${delta}`);
    for (const a of [0, -1, NaN, Infinity, '1', null]) assert.equal(load({ kind: 'trade', delta: 2, item: null, name: null, at: a }), undefined, `bad at ${a}`);
    for (const d of [0, -1, 1.5, 2, '1', undefined]) assert.equal(load({ kind: 'trade', delta: 2, item: null, name: null, day: d }), undefined, `bad legacy day ${d}`);   // 新存檔 time 0 → 舊的今天是第 1 天
    assert.deepEqual(load({ kind: 'trade', delta: 2, item: null, name: null, at: T0 + 9e9 }), plain('trade', 2, T0), 'a future time is clamped to now');
    assert.equal(load({ kind: 'svc', delta: 3, item: '__proto__', name: 'x', at }), undefined, 'svc needs a real product');
    assert.equal(load({ kind: 'gear', delta: 5, item: 'nope', name: 'x', at }), undefined, 'gear needs a real item');
    assert.deepEqual(load({ kind: 'svc', delta: 3, item: 'bed', name: '<img onerror=x>', at }), { kind: 'svc', delta: 3, item: 'bed', name: PRODUCTS.bed.name, at }, 'product name is recomputed');
    assert.deepEqual(load({ kind: 'trade', delta: 2, item: 'food', name: '<b>', at }), plain('trade', 2, at), 'no-item kinds drop item/name');
    assert.deepEqual(load({ kind: 'offline', delta: -500, item: null, name: null, at }), plain('offline', -100, at), 'delta clamped to ±100');
    const gl = load({ kind: 'gear', delta: 5, item: gearId, name: '<b>"Sword"</b>', at }); assert.equal(gl.item, gearId); assert.equal(gl.name, 'bSword/b', 'gear name is filtered');
    assert.equal(load({ kind: 'gear', delta: 5, item: gearId, name: 42, at }).name, EQUIPMENT[Object.keys(EQUIPMENT)[0]].name, 'missing gear name falls back to the item name');
    const objIn = createGame().serialize(); objIn.wanderers[0].affLast = { kind: 'trade', delta: NaN, item: null, name: null, at }; assert.equal(createGame(objIn).state.wanderers[0].affLast, undefined, 'NaN delta via object input'); }
  // 離線:有外推 → 整段離線的淨變化寫成 offline(一位一次);沒有外推(離線 ≤ 取樣)→ 保留取樣期真的發生的那一筆
  { const g = createGame(null, { now }), st = g.state; for (const k of Object.keys(st.stocks)) st.stocks[k] = 5000; for (const w of st.wanderers) w.affinity = 50;
    const ids = st.wanderers.map(w => w.id), snap = g.offlineSnapshot(); g.simulate(OFFLINE.sample); g.offlineFinish(snap, 2 * 3600);
    const moved = st.wanderers.filter(w => ids.includes(w.id) && Math.abs(w.affinity - 50) > 1e-9); assert.ok(moved.length > 0, 'some affinity moved offline');
    for (const w of moved) { assert.equal(w.affLast.kind, 'offline'); assert.ok(Math.abs(w.affLast.delta - (w.affinity - 50)) < 1e-9, 'delta = net change while away');
      assert.equal(w.affLast.item, null); assert.equal(w.affLast.name, null); assert.equal(w.affLast.at, T0); }
    for (const w of st.wanderers.filter(x => !ids.includes(x.id))) assert.notEqual(w.affLast?.kind, 'offline', 'arrivals during the skipped time get no offline entry');
    assert.deepEqual(createGame(g.serialize(), { now }).state.wanderers.find(w => w.id === moved[0].id).affLast, moved[0].affLast, 'offline entry round-trips');
    const s = createGame(), ss = s.state; for (const k of Object.keys(ss.stocks)) ss.stocks[k] = 5000; for (const w of ss.wanderers) w.affinity = 50;
    const sn = s.offlineSnapshot(); s.simulate(OFFLINE.sample); s.offlineFinish(sn, OFFLINE.sample - 1);
    assert.ok(ss.wanderers.every(w => w.affLast?.kind !== 'offline'), 'no extrapolation → no offline entry'); }
}
{ // 2026-11-25 第 1 章(邀請 1 位流浪英雄)開局就做得到:玩家不操作,4 分鐘(以前的「第一天」)內就有人好感度到門檻(實測約 50–110 秒)
  const g = createGame(), st = g.state; let readyAt = null;
  while (st.time < 240 && readyAt == null) { g.tick(0.5); if (st.wanderers.some(w => g.recruitQuote(w.id).ok && g.recruitQuote(w.id).chance >= 1)) readyAt = st.time; }
  assert.ok(readyAt != null && readyAt < 240, `a wanderer is ready to join within the first 4 minutes (${readyAt}s)`);
  const w = st.wanderers.find(x => g.recruitQuote(x.id).chance >= 1); assert.equal(g.recruit(w.id).ok, true); assert.equal(st.quest.complete, true);
}
{ // 2026-11-18 晉升:村莊金幣＋星晶把稀有度升一階,能力跟著變,傳說就封頂
  const g = createGame(), st = g.state, h = st.hunters[0]; h.rarity = 'normal'; st.gold = 50000; st.gems = 300;
  const atk0 = h.attack, q = g.promoteQuote(h.id); assert.equal(q.next, 'rare');
  assert.equal(g.promoteHunter(h.id).ok, true); assert.equal(h.rarity, 'rare'); assert.equal(st.gold, 50000 - q.gold); assert.equal(st.gems, 300 - q.gems);
  assert.ok(h.attack >= atk0, 'stats go up');
  st.gems = 0; assert.equal(g.promoteHunter(h.id).ok, false, 'needs gems too'); assert.equal(h.rarity, 'rare');
  h.rarity = 'legendary'; assert.equal(g.promoteQuote(h.id).max, true); assert.equal(g.promoteHunter(h.id).ok, false, 'legendary is the top');
  const k = st.hunters[1]; k.rarity = 'normal'; st.gems = 300; k.hp = 0; assert.equal(g.promoteHunter(k.id).ok, false, 'not while down');
  const saved = createGame(g.serialize()); assert.equal(saved.state.hunters[0].rarity, 'legendary', 'rarity survives save');
}
{ // 2026-11-18 後期金幣出口:交易所 Lv.5 起向行商買星晶(10 顆一組),金幣不夠或交易所等級不夠都拒絕
  const g = createGame(), st = g.state, lot = MERCHANT.gemLot, cost = lot * MERCHANT.gemPrice; st.gold = cost * 2; const gems0 = st.gems;
  st.buildings.trading = MERCHANT.gemTrading - 1; assert.equal(g.buyGems().ok, false, 'needs trading Lv.5'); assert.equal(st.gems, gems0);
  st.buildings.trading = MERCHANT.gemTrading; assert.equal(g.buyGems().ok, true); assert.equal(st.gems, gems0 + lot); assert.equal(st.gold, cost);
  st.gold = cost - 1; assert.equal(g.buyGems().ok, false, 'not enough gold'); assert.equal(st.gold, cost - 1); assert.equal(st.gems, gems0 + lot);
  assert.ok(MERCHANT.gemPrice > PROMOTE.superior.gold / PROMOTE.superior.gems * 3, 'buying gems stays much pricier than earning them');
}
{ // 2026-11-17 地下城仇恨照最大生命加權:近戰輸出(刺客)跟聖騎士一起站前排時,不再一半打擊落在薄皮刺客身上而提早撤退
  const runDg = mid => { const base = createGame(); base.construct('dungeon'); const raw = base.serialize(), src = raw.hunters;
    raw.hunters = ['paladin', mid, 'priest'].map((c, i) => ({ ...JSON.parse(JSON.stringify(src.find(x => x.classId === c))), id: 'd' + i, level: 30, xp: 0 }));
    const g = createGame(raw), st = g.state; for (const h of st.hunters) { h.hp = h.maxHp; h.satiety = h.mood = h.stamina = 100; }
    g.setDungeonAuto(true); assert.equal(g.startDungeon(st.hunters.map(h => h.id), 1).ok, true);
    for (let t = 0; t < 3600 && st.dungeon.active; t += 0.1) { st.enemies = []; st.spawnTimer = 0; g.tick(0.1); }
    assert.equal(st.counts.deaths, 0, mid + ' team: nobody dies'); return st.dungeon.bestFloor; };
  const ranged = runDg('archer'), melee = runDg('assassin');
  assert.ok(melee >= ranged - 1, `melee DPS keeps up with ranged at Lv.30 (assassin ${melee} vs archer ${ranged})`);
}
{ // 2026-11-17 競技場天梯:前 40 勝對手公式不變;之後對手繼續變強(2026-11-24 B2:生命 ×1.03、攻擊 ×1.02 每勝,原本 1.08／1.05),獎勵封頂 → 不會永遠穩贏最高獎勵
  const g = createGame(), a = g.state.arena, foe = w => { a.wins = w; return g.arenaFoe(); };
  assert.deepEqual(foe(0), { hp: 720, atk: 21 }); assert.deepEqual(foe(40), { hp: 720 + 750 * 40 + 40 * 40 * 40, atk: Math.round(21 + 5.4 * 40 + 0.047 * 1600) }, 'curve at the cap (2026-11-18 quadratic curve)');
  assert.ok(foe(20).hp > foe(10).hp * 2.5 && foe(30).atk > foe(15).atk * 1.8, 'opponent grows faster than linearly (party DPS grows with level squared)');
  assert.equal(foe(41).hp, Math.round(94720 * 1.03)); assert.equal(foe(41).atk, Math.round(312 * 1.02));
  assert.ok(foe(60).hp > foe(40).hp * 1.7 && foe(60).atk > foe(40).atk * 1.4, 'opponent keeps growing past 40 wins');
  assert.ok(foe(60).hp < foe(40).hp * 2 && foe(60).atk < foe(40).atk * 1.6, 'but gently (2026-11-24: no cliff after the reward cap)');
  assert.equal(g.construct('training').ok, true); a.wins = 50; assert.equal(g.startArena().ok, true); assert.equal(a.enemyMaxHp, g.arenaFoe().hp, 'match uses the same formula');
}
{ // 2026-11-18 開賽前勝算:只讀不改狀態、結果固定,打不贏是 0、碾壓是 100,不是三人回 null
  const g = createGame(), s = g.state, ids = s.hunters.slice(0, 3).map(h => h.id), before = JSON.stringify(g.serialize());
  const o = g.arenaOdds(ids); assert.equal(JSON.stringify(g.serialize()), before, 'arenaOdds does not touch the game state or RNG'); assert.deepEqual(g.arenaOdds(ids), o, 'same party, same answer');
  assert.equal(g.arenaOdds(ids.slice(0, 2)), null, 'needs exactly three hunters');
  s.arena.wins = 200; assert.deepEqual(g.arenaOdds(ids), { win: 0, sec: 0 }, 'hopeless match');
  s.arena.wins = 0; for (const h of s.hunters) h.attack = 1e5; assert.equal(g.arenaOdds(ids).win, 100, 'overwhelming party');
}
{ // 2026-11-18 競技場整備時間(docs/BALANCE.md「競技場整備時間」):整備 25 → 120 秒,首領討伐中不能開賽
  //   原本一有空就開賽 → 野外最強三人整天在競技場與村子之間來回,野外打不死首領,討伐一再逾時,全村第 7 天擊倒 88(不打 437)
  const g = createGame(), s = g.state, a = s.arena; g.construct('training');
  assert.equal(g.startArena().ok, true); const party = [...a.hunterIds];
  run(g, 45, false, assertFiniteEconomy); assert.equal(a.active, false); assert.equal(a.wins, 1);
  assert.ok(a.cooldown > 120 - 45 && a.cooldown <= 120, `cooldown after a match is 120 s (left ${a.cooldown})`);
  assert.ok(party.every(id => s.hunters.find(h => h.id === id).task !== 'arena'), 'the party is released after the match');
  { // 模擬戰的傷不帶出場:輸了(全員被打倒)也是回滿生命,不算死亡
    const L = createGame(), la = L.state.arena; L.construct('training'); assert.equal(L.startArena().ok, true);
    const lp = L.state.hunters.filter(h => la.hunterIds.includes(h.id)); for (const h of lp) h.hp = 1;
    la.wins = 39; la.enemyMaxHp = la.enemyHp = 1e9; const deaths0 = L.state.counts.deaths;   // 打不贏的對手
    for (let i = 0; i < 1300 && la.active; i++) L.tick(0.1);   // 停在剛打完那一刻(之後他們會出門打怪、可能又受傷)
    assert.equal(la.active, false); assert.equal(la.losses, 1);
    assert.ok(lp.every(h => h.hp === h.maxHp && h.task !== 'arena' && h.task !== 'revive'), 'arena losers come back at full HP'); assert.equal(L.state.counts.deaths, deaths0, 'arena knock-outs are not deaths');
  }
  const busy = g.startArena(); assert.equal(busy.ok, false); assert.match(busy.message, /整備/);
  // 存檔:整備時間照存、超過上限夾到 120;舊存檔(最多 25 秒)照原值
  assert.equal(createGame({ ...g.serialize(), arena: { ...g.serialize().arena, cooldown: 25 } }).state.arena.cooldown, 25, 'legacy 25 s cooldown loads as is');
  assert.equal(createGame({ ...g.serialize(), arena: { ...g.serialize().arena, cooldown: 9999 } }).state.arena.cooldown, 120, 'cooldown clamps to 120');
  assert.ok(Math.abs(createGame(g.serialize()).state.arena.cooldown - a.cooldown) < 1e-9, 'cooldown round-trips');
  a.cooldown = 0; s.expedition.cooldown = 0;
  assert.equal(g.expedition().ok, true); assert.equal(s.expedition.active, true);
  const blocked = g.startArena(); assert.equal(blocked.ok, false, 'no arena match during a boss expedition'); assert.match(blocked.message, /討伐/);
  assert.equal(a.active, false); assert.ok(s.hunters.every(h => h.task !== 'arena'), 'a refused start pulls nobody');
  s.enemies = s.enemies.filter(e => e.type !== 'boss'); run(g, 1);   // 首領消失 → 討伐結束(逾時同一條路)
  assert.equal(s.expedition.active, false); assert.equal(g.startArena().ok, true, 'arena opens again once the expedition ends');
  // 反過來:對戰進行中仍然可以召喚首領(場外的人去打,對戰完的三人回村後再加入)
  s.expedition.cooldown = 0; assert.equal(g.expedition().ok, true, 'boss can still be summoned while a match runs');
}

const navigation = createGame(); navigation.moveBuilding('bounty', 5, 17);
let returning = false, serviceStatus = false;
run(navigation, 150, false, state => {
  assertFiniteEconomy(state);
  for (const h of state.hunters) {
    returning ||= h.status === '返村中'; serviceStatus ||= ['用餐中', '飲用中', '休息中', '休養中'].includes(h.status);
    for (const b of BUILDINGS.filter(b => state.buildings[b.id])) { const p = state.layout[b.id]; const r = buildingSolid(b, p); assert.ok(!(h.x > r.minX && h.x < r.maxX && h.z > r.minZ && h.z < r.maxZ), `${h.name} penetrates ${b.id} at ${h.x},${h.z}`); }   // 2026-10-24 改用實心佔地(跟 test-landscape、導航、碰撞同一份 SOLID);原本 b.w/b.d+0.3 比導航設計的街區走道(0.45/0.75)還嚴,換了開局職業組合後獵魔人沿城鎮大廳旁走道(離地基 0.05)就被誤判
  }
}); assert.ok(returning && serviceStatus);

const snapshot = combat.serialize(), loaded = createGame(JSON.stringify(snapshot));
for (const key of ['gold', 'ore', 'totalKills', 'bossKills', 'healCooldown']) assert.equal(loaded.state[key], combat.state[key]);
for (let i = 0; i < combat.state.hunters.length; i++) { const actual = loaded.state.hunters[i], expected = combat.state.hunters[i]; for (const key of ['id', 'gold', 'level', 'rarity', 'trait', 'hp']) assert.equal(actual[key], expected[key]); assert.deepEqual(actual.inventory, expected.inventory); }
assert.deepEqual(loaded.state.stocks, combat.state.stocks); assert.deepEqual(loaded.state.tradeRequests, combat.state.tradeRequests);
const bad = createGame({ version: 2, gold: -8, ore: 'x', gems: 1e100, speed: Infinity, time: NaN, buildings: { hall: -1, forge: 999, house: 999 }, hunters: [{ classId: '__proto__' }, { classId: CLASSES[0].id, name: '<script>', level: -1, hp: -2, x: Infinity, z: NaN, gold: -99, inventory: { ore: -10 }, rarity: '__proto__', trait: 'missing' }], stocks: { food: -9 }, tradeRequests: { ore: -8 }, dungeon: { active: true, hunterIds: ['x', 'x', 'x'] } });
assert.equal(bad.state.gold, 0); assert.equal(bad.state.ore, 120); assert.equal(bad.state.gems, 1e7); assert.equal(bad.state.buildings.forge, 2); assert.equal(bad.state.stocks.food, 0); assert.equal(bad.state.tradeRequests.ore, 0); assert.equal(bad.state.dungeon.active, false);
run(bad, 30, false, assertFiniteEconomy); assert.equal(createGame('{oops').state.gold, 1500); assert.equal(createGame({ version: 1 }).state.gold, 1500);
const paused = createGame(); paused.state.paused = true; const beforePause = JSON.stringify(paused.serialize()); paused.tick(10); assert.equal(JSON.stringify(paused.serialize()), beforePause);
paused.state.paused = false; paused.state.speed = 2; paused.tick(2); assert.ok(Math.abs(paused.state.time - 4) < 1e-8); paused.tick(NaN); paused.tick(-1); assert.ok(Math.abs(paused.state.time - 4) < 1e-8);
const detNow = () => Date.UTC(2026, 10, 26, 4), deterministicA = createGame(null, { now: detNow }), deterministicB = createGame(null, { now: detNow }); run(deterministicA, 90); run(deterministicB, 90); assert.deepEqual(deterministicA.serialize(), deterministicB.serialize());
const sameObject = loaded.state; loaded.reset(); assert.equal(loaded.state, sameObject); assert.equal(loaded.state.gold, 1500); assert.equal(loaded.state.hunters.length, CLASSES.length);

const quests = createGame(); quests.recruit(CLASSES[0].id); assert.equal(quests.claimQuest().ok, true); quests.craft('food', 2); assert.equal(quests.claimQuest().ok, true);
quests.state.counts.traded = 10; assert.equal(quests.claimQuest().ok, true); quests.upgrade('forge'); assert.equal(quests.claimQuest().ok, true); quests.craftEquipment('sword'); assert.equal(quests.claimQuest().ok, true);
quests.state.bossKills = 1; assert.equal(quests.claimQuest().ok, true); quests.state.counts.dungeonWins = 1; assert.equal(quests.claimQuest().ok, true);
// ── 中期委託(2026-11-16):第 7 章之後插入 10 章;後期委託(2026-11-18)再插 4 章;最後一章仍是轉世 ──
const questChain = quests.questList(), LAST_Q = questChain.length - 1;
assert.equal(quests.specialtyRegion('wood')?.id, 'forest'); assert.equal(quests.specialtyRegion('ore')?.id, 'mountain'); assert.equal(quests.specialtyRegion('nope'), null);   // 交易所缺料提示用的特產區
{ const pq = createGame(); pq.state.hunters[0].level = 999; const pl = pq.questList(), i80 = pl.findIndex(q => q.title === '百戰的先鋒'); assert.equal(pl[i80].progress, 80, 'Later chapters report live progress capped at the target'); assert.ok(pl.every(q => q.progress >= 0 && q.progress <= q.target)); }
assert.equal(questChain.length, 22); assert.equal(LAST_Q, 21);
// 2026-11-18 後期委託(QUEST_REVISION 3):「傳奇的前夜」與轉世之間插入 4 章,轉世仍是最後一章
assert.deepEqual(questChain.slice(16).map(q => q.title), ['傳奇的前夜', '深淵之下', '百戰的先鋒', '無底的地城', '百級前的最後一哩', '下一段獵魔人生']);
assert.deepEqual(questChain.slice(17, LAST_Q).map(q => q.target), [32, 80, 38, 90]);
for (let i = 17; i < LAST_Q; i++) {   // 後期獎勵介於第 17 章與最終章之間
  for (const key of ['gold', 'wood', 'gems']) assert.ok(questChain[i].reward[key] >= questChain[16].reward[key] && questChain[i].reward[key] <= questChain[LAST_Q].reward[key], `late chapter ${i + 1} ${key}`);
  assert.ok(questChain[i].description.length > 0);
}
assert.equal(createGame().state.quest.complete, false);   // 第 1 章(招募 1 位旅人)開局不會直接完成
assert.deepEqual(questChain.slice(0, 7).map(q => q.title), ['迎接新的獵人', '餐廳的第一爐麵包', '建立戰利品循環', '鐵匠爐火', '獵人的新武器', '討伐森林領主', '地下城的門後']);
assert.equal(questChain[LAST_Q].title, '下一段獵魔人生'); assert.match(questChain[LAST_Q].description, /Lv\.100/);
assert.equal(new Set(questChain.map(q => q.title)).size, questChain.length);   // 章名不重複
assert.ok(questChain.slice(7, LAST_Q).filter(q => q.reward.wood > 0).length >= 5);   // 中期獎勵多給木材
for (let i = 8; i < LAST_Q; i++) assert.ok(questChain[i].reward.gold >= questChain[i - 1].reward.gold);   // 金幣獎勵逐章遞增
assert.ok(questChain[LAST_Q].reward.gold >= questChain[LAST_Q - 1].reward.gold);
// (c) 第一個中期委託(村莊有 12 位獵人:要先升級獵人小屋)真的會完成、領取時照表發獎
assert.equal(quests.state.quest.index, 7); assert.equal(quests.state.quest.title, questChain[7].title);
assert.equal(quests.claimQuest().ok, false); assert.equal(quests.state.quest.complete, false);
assert.equal(questChain[7].target, 12); quests.state.gold += 1e4;
while (quests.recruit(CLASSES[0].id).ok);   // 小屋 Lv.1 名額滿了還不夠 12 位
assert.ok(quests.state.hunters.length < 12); assert.equal(quests.claimQuest().ok, false);
quests.state.wood += 1e3; quests.state.ore += 1e3; quests.state.herb += 1e3; quests.state.cloth += 1e3; quests.state.leather += 1e3; quests.state.flour += 1e3;
while (quests.state.capacity < 12) { if (quests.state.buildings.house > quests.state.buildings.hall) assert.equal(quests.upgrade('hall').ok, true); assert.equal(quests.upgrade('house').ok, true); }   // 小屋 Lv.3 要先把大廳升到 2
while (quests.state.hunters.length < 12) assert.equal(quests.recruit(CLASSES[0].id).ok, true);
const midBefore = { gold: quests.state.gold, wood: quests.state.wood, flour: quests.state.flour };
assert.equal(quests.claimQuest().ok, true); assert.equal(quests.state.quest.index, 8);
for (const key of Object.keys(midBefore)) assert.equal(quests.state[key], midBefore[key] + (questChain[7].reward[key] || 0), `quest 8 reward ${key}`);
assert.ok(questChain[7].reward.wood > 0);
// 其餘中期指標一次推滿(不寫死門檻,改數值也不用改測試),逐章領到轉世章為止
function maxOutQuestMetrics(game) {
  const s = game.state; s.buildings.house = 5; s.buildings.hall = 5; s.capacity = Math.max(8, CLASSES.length + 2) + 8; s.gold += 1e5;
  while (s.hunters.length < s.capacity) assert.equal(game.recruit(CLASSES[0].id).ok, true);
  s.bossKills = Math.max(s.bossKills, 999); s.dungeon.bestFloor = 99; s.counts.dungeonWins = Math.max(1, s.counts.dungeonWins);
  for (const h of s.hunters) { h.skillLevel = 5; h.weaponLevel = 10; } s.hunters[0].level = 99;
}
maxOutQuestMetrics(quests);
for (let i = 8; i < LAST_Q; i++) { assert.equal(quests.state.quest.index, i); assert.equal(quests.claimQuest().ok, true, `claim chapter ${i + 1}`); }
assert.equal(quests.state.quest.index, LAST_Q); assert.equal(quests.claimQuest().ok, false);   // 轉世還沒達成 → 停在最終章
quests.state.counts.rebirths = 1; const finalGold = quests.state.gold; assert.equal(quests.claimQuest().ok, true); assert.equal(quests.state.gold, finalGold + questChain[LAST_Q].reward.gold);
const questGold = quests.state.gold; assert.equal(quests.claimQuest().ok, false); assert.equal(quests.state.gold, questGold); assert.equal(createGame(quests.serialize()).claimQuest().ok, false);
assert.equal(quests.serialize().questRevision, 3);
// (b) 舊存檔遷移:沒有 questRevision = 舊的 8 章版(index 7 = 轉世)
const legacyQuestSave = (index, claimed, patch = {}) => { const save = createGame().serialize(); delete save.questRevision; delete save.questFinalPaid; save.quest = { index, claimed }; return Object.assign(save, patch); };
for (let i = 0; i < 7; i++) { const g = createGame(legacyQuestSave(i, false)); assert.equal(g.state.quest.index, i); assert.equal(g.state.quest.title, questChain[i].title); }   // 0–6 不變
const oldAt7 = createGame(legacyQuestSave(7, false));   // 舊轉世章、還沒領 → 第一個中期委託
assert.equal(oldAt7.state.quest.index, 7); assert.equal(oldAt7.state.quest.claimed, false); assert.equal(oldAt7.state.quest.title, questChain[7].title); assert.equal(oldAt7.state.questFinalPaid, false);
assert.equal(oldAt7.state.questRevision, 3); assert.equal(createGame(oldAt7.serialize()).state.quest.index, 7);
const oldDone = createGame(legacyQuestSave(7, true, { counts: { ...createGame().serialize().counts, rebirths: 1 } }));   // 舊版已領完最終章
assert.equal(oldDone.state.quest.index, 7); assert.equal(oldDone.state.quest.claimed, false); assert.equal(oldDone.state.questFinalPaid, true);
assert.notEqual(oldDone.claimQuest().message, '全部章節委託已完成。');   // 不會卡在「全部完成」
assert.equal(createGame(legacyQuestSave(99, true)).state.quest.index, 7);   // 越界的舊 index 夾回舊版範圍,不會跳過中期委託
const oldDoneReload = createGame(oldDone.serialize()); assert.equal(oldDoneReload.state.quest.index, 7); assert.equal(oldDoneReload.state.questFinalPaid, true);   // 遷移後再存讀不會再遷移一次
maxOutQuestMetrics(oldDoneReload); oldDoneReload.state.counts.rebirths = 1; while (oldDoneReload.state.quest.index < LAST_Q) assert.equal(oldDoneReload.claimQuest().ok, true);
assert.deepEqual(oldDoneReload.state.quest.reward, {}); assert.deepEqual(oldDoneReload.questList()[LAST_Q].reward, {});   // 轉世獎勵舊版已領過 → 最終章不重複發
const legacyFinalGold = oldDoneReload.state.gold, legacyFinalGems = oldDoneReload.state.gems; assert.equal(oldDoneReload.claimQuest().ok, true);
assert.equal(oldDoneReload.state.gold, legacyFinalGold); assert.equal(oldDoneReload.state.gems, legacyFinalGems); assert.equal(oldDoneReload.state.quest.claimed, true);
// 新版存檔(有 questRevision)照原 index 讀回,包含中期章節與已完成的最終章
const midSave = createGame(); midSave.state.quest = { index: 12, claimed: false }; assert.equal(createGame(midSave.serialize()).state.quest.index, 12);
for (const i of [17, 18, 20]) { const late = createGame(); late.state.quest = { index: i, claimed: false }; assert.equal(createGame(late.serialize()).state.quest.index, i); }   // 版本 3 的後期章不會被當成舊轉世章再搬一次
// (d) 版本 2(18 章,index 17 = 轉世)→ 版本 3:0–16 不變;17 → 新的轉世章,claimed 照存檔;finalPaid 照存檔
const rev2QuestSave = (index, claimed, patch = {}) => { const save = createGame().serialize(); save.questRevision = 2; save.questFinalPaid = false; save.quest = { index, claimed }; return Object.assign(save, patch); };
for (const i of [0, 5, 12, 16]) for (const claimed of [false, true]) {
  const g = createGame(rev2QuestSave(i, claimed));
  assert.equal(g.state.quest.index, i, `rev2 index ${i}`); assert.equal(g.state.quest.claimed, false); assert.equal(g.state.quest.title, questChain[i].title);
  assert.equal(g.state.questRevision, 3); assert.equal(g.serialize().questRevision, 3); assert.equal(createGame(g.serialize()).state.quest.index, i);
}
const rev2At16 = createGame(rev2QuestSave(16, false)); rev2At16.state.hunters[0].level = 65; assert.equal(rev2At16.claimQuest().ok, true); assert.equal(rev2At16.state.quest.index, 17);   // 領完第 17 章接到新插入的第 18 章
assert.equal(rev2At16.state.quest.title, '深淵之下');
const rev2At17 = createGame(rev2QuestSave(17, false));   // 停在舊轉世章、還沒領 → 新插入的第一章(index 17),已達成的章可以連領
assert.equal(rev2At17.state.quest.index, 17); assert.equal(rev2At17.state.quest.claimed, false); assert.equal(rev2At17.state.quest.title, questChain[17].title);
assert.equal(rev2At17.state.questFinalPaid, false);
assert.equal(rev2At17.serialize().questRevision, 3); const rev2At17Reload = createGame(rev2At17.serialize()); assert.equal(rev2At17Reload.state.quest.index, 17); assert.equal(rev2At17Reload.state.quest.claimed, false);
rev2At17Reload.state.counts.rebirths = 1; rev2At17Reload.state.hunters[0].level = 100; rev2At17Reload.state.dungeon.bestFloor = 40; const rev2FinalGold = rev2At17Reload.state.gold;
for (let i = 17; i <= LAST_Q; i++) assert.equal(rev2At17Reload.claimQuest().ok, true, 'migrated save claims chapter ' + i);
assert.equal(rev2At17Reload.state.gold, rev2FinalGold + questChain.slice(17).reduce((n, q) => n + q.reward.gold, 0)); assert.equal(rev2At17Reload.state.quest.claimed, true);
const rev2Done = createGame(rev2QuestSave(17, true, { counts: { ...createGame().serialize().counts, rebirths: 1 } }));   // 版本 2 已全部完成 → 仍是全部完成,不重做、不重複發獎
assert.equal(rev2Done.state.quest.index, LAST_Q); assert.equal(rev2Done.state.quest.claimed, true);
const rev2DoneGold = rev2Done.state.gold; assert.equal(rev2Done.claimQuest().message, '全部章節委託已完成。'); assert.equal(rev2Done.state.gold, rev2DoneGold);
assert.equal(rev2Done.serialize().questRevision, 3); const rev2DoneReload = createGame(rev2Done.serialize()); assert.equal(rev2DoneReload.state.quest.index, LAST_Q); assert.equal(rev2DoneReload.state.quest.claimed, true);
const rev2Paid = createGame(rev2QuestSave(17, false, { questFinalPaid: true }));   // 版本 1 → 2 時已領過轉世獎勵的存檔:最終章仍不重複發
assert.equal(rev2Paid.state.quest.index, 17); assert.equal(rev2Paid.state.questFinalPaid, true);
assert.equal(createGame(rev2QuestSave(99, true)).state.quest.index, 17); assert.equal(createGame(rev2QuestSave(99, true)).state.quest.claimed, false);   // 越界夾回 17;index 不是 17 就不當成已領完
assert.equal(createGame(rev2QuestSave(-3, false)).state.quest.index, 0);

// ── 手動操控(搖桿/動作鈕走的是同一條 API):輸入會推動角色、出手會打到最近的魔物、離開後回到 AI ──
const manual = createGame(); const mh = isolate(manual);
assert.equal(manual.pilotState(), null); assert.equal(manual.pilotInput(1, 0), undefined); manual.pilotAttack();
assert.equal(manual.pilotStart(mh.id).ok, true); assert.equal(manual.pilotInput(0, 0), undefined);
const startX = mh.x, startZ = mh.z; let moved = false;
for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) {
  manual.pilotInput(dx, dz); for (let i = 0; i < 5; i++) manual.tick(0.1); manual.pilotInput(0, 0);
  if (Math.hypot(mh.x - startX, mh.z - startZ) > 0.2) { moved = true; break; }
}
assert.ok(moved, 'pilot input moves the controlled hunter');
assert.equal(mh.task, 'pilot'); assert.deepEqual([manual.pilotState().id, manual.pilotState().x], [mh.id, mh.x]);
mh.x = mh.z = 0; manual.pilotInput(0, 0); run(manual, 6);   // 等野外生一隻魔物
assert.ok(manual.state.enemies.length > 0, 'field enemy spawned for the manual attack test');
const target = manual.state.enemies.find(e => e.hp > 0); mh.x = target.x - 1; mh.z = target.z; mh.hp = mh.maxHp; mh.attackTimer = 0;
const targetHp = target.hp; manual.pilotAttack(); manual.tick(0.05);
assert.equal(target.hp, targetHp, 'attack does not damage enemy before the swing animation hits');
manual.tick(0.05);
assert.ok(!manual.state.enemies.includes(target) || target.hp < targetHp, 'attack button damages the nearest enemy once the swing lands');
// 隨時都能出手:附近沒有魔物也照樣播攻擊動作(不算傷害),但兩次出手之間有 0.5 秒 CD
assert.equal(PILOT_ATTACK.cd, 0.5);
manual.state.enemies = []; manual.pilotInput(0, 0); manual.tick(0.6);
manual.pilotAttack(); manual.tick(0.1);
assert.ok(Number.isFinite(mh.atkAt), 'empty swing still plays the attack animation');
assert.ok(Number.isFinite(mh.atkX) && Number.isFinite(mh.atkZ), 'empty swing points at the last facing');
assert.ok(manual.pilotCooldown() > 0, 'attack starts the cooldown');
const firstAt = mh.atkAt;
manual.pilotAttack(); manual.tick(0.1);
assert.equal(mh.atkAt, firstAt, 'pressing again inside the cooldown is ignored');
// 動作 + 收招僵直期間不能走(CD 0.5 秒 < 僵直 0.65 秒)
const lockX = mh.x, lockZ = mh.z;
manual.pilotInput(1, 0); manual.tick(0.3);
assert.ok(Math.hypot(mh.x - lockX, mh.z - lockZ) < 1e-9, 'no walking while the attack animation and recovery run');
assert.ok(manual.pilotLockLeft() > 0);
manual.tick(0.4);
assert.ok(Math.hypot(mh.x - lockX, mh.z - lockZ) > 0.1, 'walking resumes by itself after the recovery window');
assert.equal(manual.pilotLockLeft(), 0);
manual.pilotInput(0, 0); manual.tick(0.2);
manual.pilotAttack(); manual.tick(0.1);
assert.ok(mh.atkAt > firstAt, 'attack is available again after the 0.5s cooldown');
assert.equal(manual.pilotStop().ok, true); assert.equal(manual.state.pilot, null); assert.equal(mh.task, null);
// 手動操控期間 AI 不能再動這位獵人(不然搖桿的方向會和 AI 的狩獵路線搶)
assert.equal(manual.pilotStart(mh.id).ok, true); mh.huntRegion = manual.state.region; mh.route = []; mh.targetId = null;
const holdX = mh.x, holdZ = mh.z; manual.pilotInput(0, 0); run(manual, 3);
assert.ok(Math.hypot(mh.x - holdX, mh.z - holdZ) < 0.001, 'pilot hunter is not moved by the AI while under manual control');
assert.equal(mh.status, '手動操控'); manual.pilotStop();
// 面向只在「真的走動」時更新:站著推搖桿不會轉、空揮維持攻擊前的面向、僵直結束走起來才轉
// 2026-11-15 起可以斜走:搖桿方向就是移動方向(不量化成畫面軸);動畫方向的 4 象限在畫面端(src/dir4.js)。
const turn = createGame(); const th = isolate(turn); assert.equal(turn.pilotStart(th.id).ok, true);
th.x = 6; th.z = 30; turn.pilotInput(1, 0); for (let i = 0; i < 6; i++) turn.tick(0.1); turn.pilotInput(0, 0); turn.tick(0.1);
assert.ok(turn.pilotState().faceX > 0.9, 'walking east sets the facing east');
const eastX = th.x;
turn.pilotAttack(); turn.tick(0.1);        // 空揮:朝「最後走的方向」(東)
let st = turn.pilotState();
assert.ok(st.atkX > st.x && Math.abs(st.atkZ - st.z) < 1e-6, 'empty swing aims at the pre-attack facing');
turn.pilotInput(-1, 0); turn.tick(0.2);     // 僵直中把搖桿推到西邊:不得轉向、不得移位
turn.tick(0.2);
st = turn.pilotState();
assert.ok(st.faceX > 0.9, 'facing stays at the pre-attack direction during the recovery');
assert.ok(Math.abs(st.x - eastX) < 1e-9, 'no movement during the recovery');
assert.ok(turn.pilotLockLeft() > 0, 'still locked while sampling');
turn.tick(0.6);                            // 僵直結束、真的走起來 → 轉向
assert.ok(turn.pilotState().faceX < -0.5, 'walking west after the recovery turns the character');
assert.ok(turn.pilotState().x < eastX, 'and it actually walks west');
turn.pilotStop();
// ── 斜走(2026-11-15 使用者:「允許斜走」):斜向輸入就斜著走,方向 = 輸入方向(不量化成畫面軸) ──
{
  const g4 = createGame(); const q = isolate(g4); assert.equal(g4.pilotStart(q.id).ok, true); q.x = 6; q.z = 30;
  const scr = (sx, sy) => fromScreen(sx, sy);
  const angleOf = (dx, dz) => { const s = toScreen(dx, dz); return Math.atan2(s.sy, s.sx) * 180 / Math.PI; };
  const go = (sx, sy, n = 3) => { q.x = 6; q.z = 30; const v = scr(sx, sy); g4.pilotInput(v.x, v.z); const out = []; for (let i = 0; i < n; i++) { const x0 = q.x, z0 = q.z; g4.tick(0.1); out.push(angleOf(q.x - x0, q.z - z0)); } return out; };
  for (const [sx, sy] of [[1, 0], [1, 1], [-1, 1], [-1, -1], [1, -1], [0.3, 0.9], [-2, 0.7], [5, -4.9]]) {
    const want = Math.atan2(sy, sx) * 180 / Math.PI;
    for (const a of go(sx, sy, 2)) assert.ok(Math.abs(((a - want + 540) % 360) - 180) < 1e-6, `input (${sx},${sy}) walks straight along the input (${a.toFixed(2)}° vs ${want.toFixed(2)}°)`);
  }
  g4.pilotStop();
}
// ── 斜走:AI 獵人、流浪英雄、魔物都走直線(斜的路線段就斜著走,不再走階梯) ──
{
  const g = createGame(); let n = 0, axisSteps = 0, diag = 0;
  const prev = new Map();
  for (let i = 0; i < 600; i++) {
    g.tick(0.1);
    for (const u of [...g.state.hunters, ...(g.state.wanderers || []), ...g.state.enemies]) {
      const o = prev.get(u); prev.set(u, { x: u.x, z: u.z }); if (!o || u.hp <= 0) continue;
      const dx = u.x - o.x, dz = u.z - o.z, l = Math.hypot(dx, dz); if (l < 1e-6 || l > 3) continue;   // 沒動 / 瞬移(進出地下城、復活回營地)不算
      n++;
      const s = toScreen(dx, dz), ax = Math.abs(s.sx), ay = Math.abs(s.sy);
      if (Math.min(ax, ay) < 1e-6 * Math.max(ax, ay)) axisSteps++;                  // 純畫面軸
      else if (Math.min(ax, ay) > 0.2 * Math.max(ax, ay)) diag++;                   // 明顯斜向(離畫面軸 > 11°)
    }
  }
  assert.ok(n > 2000, `units moved (${n} samples)`);
  assert.ok(diag / n > 0.3, `units walk diagonally again, not only along screen axes (${diag}/${n} diagonal, ${axisSteps} pure-axis)`);
}
// 手動操控法師:魔法球真的會飛(PILOT_ORB)——空打朝目前面向的角度(投射物直飛,不吸附方向)、路徑上碰到的魔物都打(穿透)、飛完射程就消失
{
  const orb = createGame(); const oh = isolate(orb); oh.classId = 'sorcerer'; oh.x = 6; oh.z = 30;
  oh.huntRegion = null; orb.state.spawnTimer = 0; run(orb, 0);
  // 借一隻真的魔物當範本(野外生怪),複製成三隻擺在固定位置
  const gen = createGame(); const gh = isolate(gen); gh.x = gh.z = 0; run(gen, 6); const proto = gen.state.enemies.find(e => e.hp > 0);
  assert.ok(proto, 'template enemy spawned for the orb test');
  assert.equal(orb.pilotStart(oh.id).ok, true);
  const ux = 2 / Math.sqrt(5), uz = 1 / Math.sqrt(5), px = -uz, pz = ux;   // 面向 26.6°(介於東與東南之間)
  orb.state.pilot.faceX = ux; orb.state.pilot.faceZ = uz;
  const at = (along, side) => ({ x: oh.x + ux * along + px * side, z: oh.z + uz * along + pz * side });
  const spots = { onPath: at(3.6, 0), nearPath: at(4.3, 0.5), offPath: at(3.8, 1.6) };   // 都在 3.2 格外(不會被自動瞄準)
  const foes = Object.fromEntries(Object.entries(spots).map(([k, p], i) => [k, { ...proto, id: `orbtest${i}`, ...p, hp: proto.maxHp ?? proto.hp, attackTimer: 9, rewarded: false }]));
  orb.state.enemies = Object.values(foes); const hp0 = Object.fromEntries(Object.entries(foes).map(([k, e]) => [k, e.hp]));
  const pin = () => { for (const [k, e] of Object.entries(foes)) { Object.assign(e, spots[k]); e.attackTimer = 9; } };
  orb.pilotAttack(); pin(); orb.tick(0.02);
  assert.equal(orb.state.shots.length, 1, 'the sorcerer fires one flying orb');
  assert.ok(Math.abs(Math.atan2(orb.state.shots[0].dz, orb.state.shots[0].dx) - Math.atan2(uz, ux)) < 1e-6, 'empty-air orb flies at the exact facing angle');
  for (let i = 0; i < 14; i++) { pin(); orb.tick(0.05); }   // 0.7 秒 × 12 格/秒 = 8.4 格 > 射程 7.5(2026-10-30 遠程統一 7.5)
  assert.ok(foes.onPath.hp < hp0.onPath, 'orb hits the monster on its path');
  assert.ok(foes.nearPath.hp < hp0.nearPath, 'orb hits a monster within its radius of the path');
  assert.equal(foes.offPath.hp, hp0.offPath, 'orb misses a monster outside its radius');
  // T106:普攻有 15% 暴擊(1.5 倍),所以一次命中的扣血量是 attack 或 1.5 倍;兩者都只算「命中一次」。
  { const atk = orb.state.hunters[0].attack, drop = hp0.onPath - foes.onPath.hp;
    assert.ok(drop === atk || drop === Math.round(atk * 1.5), `each monster is hit once per orb (drop ${drop} vs atk ${atk})`); }
  assert.equal(orb.state.shots.length, 0, 'orb disappears after its range');
  // 3.2 格內有魔物:照舊自動瞄準牠(方向朝魔物,不是面向;直飛不量化)
  orb.tick(0.6); const nx0 = oh.x + 0.8, nz0 = oh.z - 1.8, near = { ...proto, id: 'orbtestNear', x: nx0, z: nz0, hp: 200, attackTimer: 9, rewarded: false };
  orb.state.enemies = [near]; orb.pilotAttack(); orb.tick(0.02);
  { const l = Math.hypot(nx0 - oh.x, nz0 - oh.z), s = orb.state.shots[0];
    assert.ok(orb.state.shots.length === 1 && Math.abs(s.dx - (nx0 - oh.x) / l) < 1e-6 && Math.abs(s.dz - (nz0 - oh.z) / l) < 1e-6, 'orb flies straight at the monster in range'); }
  for (let i = 0; i < 6; i++) { near.x = nx0; near.z = nz0; near.attackTimer = 9; orb.tick(0.05); }
  assert.ok(near.hp < 200, 'aimed orb hits the monster');
  orb.pilotStop();
}
// ── 疾風箭雨(2026-11-05):箭真的飛,飛行中碰到魔物才扣血;魔物在放箭後走開 = 落空、不扣血。AI 施放與離線 simulate 也一樣結算。
{
  const gen = createGame(); const gh = isolate(gen); gh.x = gh.z = 0; run(gen, 6); const proto = gen.state.enemies.find(e => e.hp > 0);
  assert.ok(proto, 'template enemy spawned for the gale test');
  const setup = () => {
    const g = createGame(); const a = g.state.hunters.find(h => h.classId === 'archer'); g.state.hunters = [a];
    Object.assign(a, { hp: a.maxHp, satiety: 100, mood: 100, stamina: 100, task: null, route: [], rallying: false, huntRegion: null, x: 6, z: 30, skillCd: 0, attackTimer: 0 });
    g.state.enemies = []; g.state.spawnTimer = 0; return { g, a };
  };
  const foe = (id, x, z) => ({ ...proto, id, x, z, hp: 5000, maxHp: 5000, attackTimer: 99, rewarded: false });
  const hold = (g, foes, spots) => { g.state.spawnTimer = 0; for (const e of foes) { const p = spots[e.id]; if (p) { e.x = p.x; e.z = p.z; } e.attackTimer = 99; } };
  const dmg = a => Math.max(1, Math.round(Math.max(1, Math.round(a.attack)) * 1.3));
  // 1) 手動放技能:扣血發生在箭到的時候,不是施放當下;一支箭只打一隻
  {
    const { g, a } = setup(); const m = foe('galeHit', a.x + 4, a.z); g.state.enemies = [m]; const spots = { galeHit: { x: m.x, z: m.z } };
    assert.equal(g.pilotStart(a.id).ok, true); a.skillCd = 0;
    assert.equal(g.pilotSkill().ok, true, 'pilot gale casts with a monster in reach');
    assert.equal(m.hp, 5000, 'gale deals no damage at cast time');
    assert.equal(g.state.shots.filter(s => s.fx === 'gale').length, 3, 'gale fires three real arrows (1 aimed + 2 side)');
    assert.ok(g.state.shots.every(s => s.big && s.wait > 0), 'gale arrows wait for the release frame');
    hold(g, [m], spots); g.tick(0.1); assert.equal(m.hp, 5000, 'still no damage before the arrow arrives');
    for (let i = 0; i < 16; i++) { hold(g, [m], spots); g.tick(0.05); }
    assert.equal(m.hp, 5000 - dmg(a), 'the aimed arrow hits once for base × mult; side arrows miss');
    assert.deepEqual([g.state.lastGale.hits, g.state.lastGale.misses], [1, 2], 'lastGale records 1 hit / 2 misses');
    assert.ok(g.state.effects.some(e => e.type === 'livefx' && e.fx === 'gale' && e.targetId === m.id && e.value === dmg(a)), 'hit effect + damage number appear on impact');
    assert.equal(g.state.shots.length, 0, 'all gale arrows are gone after the volley');
    g.pilotStop();
  }
  // 2) 放箭後魔物瞬間走開(到箭的路徑外):全部落空,一滴血都不扣
  {
    const { g, a } = setup(); const m = foe('galeMiss', a.x + 4, a.z); g.state.enemies = [m];
    assert.equal(g.pilotStart(a.id).ok, true); a.skillCd = 0; assert.equal(g.pilotSkill().ok, true);
    let launched = false; const away = { galeMiss: { x: a.x + 4, z: a.z + 6 } }, stay = { galeMiss: { x: a.x + 4, z: a.z } };
    for (let i = 0; i < 20; i++) {
      // 先待在原地讓箭瞄準(放出那一刻),放出之後才閃開
      hold(g, [m], launched ? away : stay); g.tick(0.05);
      if (!launched && g.state.shots.some(s => s.fx === 'gale' && !(s.wait > 0))) launched = true;
    }
    assert.ok(launched, 'gale arrows were released');
    assert.equal(m.hp, 5000, 'a monster that dodges out of the arrow path takes no damage');
    assert.deepEqual([g.state.lastGale.hits, g.state.lastGale.misses], [0, 3], 'all three arrows miss');
    g.pilotStop();
  }
  // 3) AI 施放(三個目標各一支)+ 離線 simulate 也會結算;王也打得到
  {
    const { g, a } = setup(); a.huntRegion = g.state.region;
    const ms = [foe('galeA', a.x + 3, a.z), foe('galeB', a.x + 3, a.z + 3), { ...foe('galeC', a.x + 3, a.z - 3), type: 'boss' }];
    g.state.enemies = ms; const spots = Object.fromEntries(ms.map(e => [e.id, { x: e.x, z: e.z }]));
    a.task = null; a.status = '戰鬥中';
    let cast = false;
    for (let i = 0; i < 40 && !cast; i++) { hold(g, ms, spots); a.skillCd = 0; a.attackTimer = 0; g.tick(0.05); cast = g.state.lastGale?.arrows === 3 && g.state.lastGale.n === 3; }
    if (cast) {
      assert.ok(ms.every(e => e.hp >= 5000 - a.attack * 2), 'AI gale does not deal skill damage at cast time');
      const hp0 = ms.map(e => e.hp); const shotsAtCast = g.state.shots.filter(s => s.fx === 'gale').length;
      assert.equal(shotsAtCast, 3, 'AI gale fires one arrow per target');
      const id0 = g.state.lastGale.id;
      for (let i = 0; i < 10; i++) { hold(g, ms, spots); a.skillCd = 99; a.attackTimer = 99; g.simulate(0.1); }
      assert.equal(g.state.lastGale.id, id0);
      assert.equal(g.state.lastGale.hits, 3, `every target is hit by its own arrow via simulate (${g.state.lastGale.hits} hits / ${g.state.lastGale.misses} misses)`);
      ms.forEach((e, i) => assert.equal(hp0[i] - e.hp, dmg(a), `${e.id} takes exactly one gale arrow`));
    } else assert.fail('AI archer never cast gale in the test setup');
  }
  // 4) 存檔:飛行中的箭不存、讀檔後清空(serialize 本來就把 shots 清掉)
  {
    const { g, a } = setup(); g.state.enemies = [foe('galeSave', a.x + 4, a.z)];
    assert.equal(g.pilotStart(a.id).ok, true); a.skillCd = 0; g.pilotSkill();
    assert.ok(g.state.shots.length === 3); assert.deepEqual(g.serialize().shots, [], 'in-flight gale arrows are not saved');
    g.pilotStop();
  }
}
// AI 獵人出手後也有短僵直(站著收招不移動),但沒有額外的攻擊 CD
assert.equal(AI_ATTACK_LOCK, 0.15);
const ai = createGame(); const ah = isolate(ai); ah.huntRegion = ai.state.region; ah.route = []; ah.task = null;
const ax0 = ah.x, az0 = ah.z; run(ai, 1.2);
assert.ok(Math.hypot(ah.x - ax0, ah.z - az0) > 0.1, 'AI hunter walks toward its hunt region');
ah.lockUntil = ai.state.time + 5; const lx = ah.x, lz = ah.z; run(ai, 0.6);
assert.ok(Math.hypot(ah.x - lx, ah.z - lz) < 1e-9, 'AI hunter stands still during the post-attack lock');
ah.lockUntil = 0; run(ai, 0.6);
assert.ok(Math.hypot(ah.x - lx, ah.z - lz) > 0.1, 'AI hunter walks again once the lock expires');
// ── 遠程射程拉遠＋風箏(2026-10-27):遠程被近身會自己往外拉開距離,拉開後照樣出手;近戰、手動操控完全不受影響;
// 走投無路(四面被包)就原地開打、不抖動;只在自己的狩獵區裡走;出手後的收招(KITE.afterShot ≥ AI_ATTACK_LOCK)不走。
{
  const RANGE = Object.fromEntries(CLASSES.map(c => [c.id, c.range]));
  assert.deepEqual([RANGE.archer, RANGE.sorcerer, RANGE.priest], [7.5, 7.5, 7.5], 'all ranged classes share one basic-attack range (2026-10-30: 7.5)');
  assert.equal(new Set(CLASSES.map(c => c.speed)).size, 1, 'every class walks at the same speed (2026-10-30)');
  assert.ok(['berserker', 'paladin', 'assassin'].every(id => RANGE[id] < 3), 'melee ranges are unchanged');
  assert.ok(KITE.enter < KITE.exit && KITE.afterShot >= AI_ATTACK_LOCK && KITE.cooldown > 0, 'kite thresholds have hysteresis and respect the attack lock');
  // 每個遠程職業「出手 → 收招」後,離下一次蓄力還有空檔可以起步後撤(快手 ×0.9 也一樣)
  for (const [cls, iv] of [['archer', 1.2], ['sorcerer', 1.65], ['priest', 1.4]]) assert.ok(iv * 0.9 - KITE.afterShot > KITE.windup, `${cls} has a window to start retreating between shots`);
  const C = regionCenter('meadow');
  // 一位獵人站在草原中央、只有一隻(打不死的)魔物;needs 每 tick 補滿,不會回村
  const setup = (classId, foeOffsets = [[1.4, 0]]) => {
    const g = createGame(); g.state.gold = 99999; assert.equal(g.recruit(classId).ok, true);
    const h = g.state.hunters.at(-1); g.state.hunters = [h]; g.state.wanderers = [];
    Object.assign(h, { x: C.x, z: C.z, huntRegion: 'meadow', inTown: false, rallying: false, route: [], task: null, targetId: null, attackTimer: 0.5 });
    // 2026-11-25 固定用鼴鼠當模板(原本取草原第一隻;開局亂數序列改了之後變成較快的公羊,測的是後撤行為、不是魔物種類)
    const proto = g.state.enemies.find(e => e.regionId === 'meadow' && e.type === 'mole') || g.state.enemies.find(e => e.regionId === 'meadow');
    g.state.enemies = foeOffsets.map(([dx, dz], i) => ({ ...proto, id: `kite${i}`, x: C.x + dx, z: C.z + dz, hp: 99999, maxHp: 99999, rewarded: false, attackTimer: 9 }));
    return { g, h };
  };
  const tickKeep = (g, h, n, each) => { for (let i = 0; i < n; i++) { g.state.spawnTimer = 0; g.state.regionSpawn = {}; h.hp = h.maxHp; h.satiety = h.mood = h.stamina = 100; g.tick(0.1); each?.(i); } };
  const nearest = (g, h) => Math.min(...g.state.enemies.map(e => Math.hypot(e.x - h.x, e.z - h.z)));

  // 1) 每個遠程職業被近身(1.4 格)都會拉開距離,走的是自己的速度,不離開狩獵區、不踩到不能走的地
  for (const cls of ['archer', 'sorcerer', 'priest']) {
    const { g, h } = setup(cls), d0 = nearest(g, h); let maxD = d0, retreating = 0, maxStep = 0, px = h.x, pz = h.z;
    tickKeep(g, h, 25, () => {
      maxD = Math.max(maxD, nearest(g, h)); if (h.status === '後撤中') retreating++;
      maxStep = Math.max(maxStep, Math.hypot(h.x - px, h.z - pz)); px = h.x; pz = h.z;
      assert.ok(walkable(h.x, h.z) && regionContains('meadow', h.x, h.z), `${cls} kites inside its hunt region`);
    });
    assert.ok(retreating > 0, `${cls} switches to retreating when a monster is close`);
    assert.ok(maxD > d0 + 1 && maxD > h.range * KITE.enter, `${cls} opens the distance past its retreat threshold (${d0.toFixed(2)} → ${maxD.toFixed(2)})`);
    assert.ok(maxStep <= h.speed * 0.1 + 1e-6, `${cls} retreats at its own walking speed (${maxStep.toFixed(3)} per 0.1 s)`);
  }

  // 2) 拉開之後照樣出手(而且是在拉開的距離出手);出手後的收招期間不移動;後撤次數受冷卻限制(不在門檻上抖)
  {
    const { g, h } = setup('archer'); const shots = []; let last = null, kites = 0, prevKiting = false, lockedMoves = 0, px = h.x, pz = h.z;
    tickKeep(g, h, 120, () => {
      const t = g.state.time;
      if (h.atkAt != null && h.atkAt !== last) { last = h.atkAt; shots.push(Math.hypot(h.atkX - h.x, h.atkZ - h.z)); }
      if (h.kiting && !prevKiting) kites++; prevKiting = !!h.kiting;
      // 這一 tick 的模擬時間還在收招(出手後 afterShot 秒內,含 AI_ATTACK_LOCK)→ 位置不能變。spread 只推「戰鬥中」的獵人,這裡只有一位獵人。
      const a = h.atkAt ?? -99;
      if (t > a + 1e-9 && t < a + KITE.afterShot - 1e-9 && Math.hypot(h.x - px, h.z - pz) > 1e-9) lockedMoves++;
      px = h.x; pz = h.z;
    });
    assert.ok(kites >= 1, 'the archer kited at least once in 12 s');
    assert.ok(shots.length >= 5, `the archer keeps shooting after opening the distance (${shots.length} shots)`);
    assert.ok(shots.some(d => d > h.range * KITE.enter), `and shoots from the opened distance (max ${Math.max(...shots).toFixed(2)})`);
    assert.equal(lockedMoves, 0, 'no kiting movement during the post-attack recovery');
    assert.ok(kites <= Math.ceil(12 / (KITE.cooldown + KITE.minTime)) + 1, `kite episodes are rate limited by the cooldown (${kites} in 12 s)`);
  }

  // 2b) 剛出手(收招中)被近身:afterShot 秒內站著不動(AI_ATTACK_LOCK 也包含在內),之後才開始拉開
  {
    const { g, h } = setup('archer'); h.atkAt = g.state.time; h.atkX = h.x + 1.4; h.atkZ = h.z; h.lockUntil = g.state.time + AI_ATTACK_LOCK; h.attackTimer = 1.2;
    const x0 = h.x, z0 = h.z, t0 = g.state.time; let movedEarly = 0, movedLater = false;
    tickKeep(g, h, 12, () => { const d = Math.hypot(h.x - x0, h.z - z0); if (g.state.time < t0 + KITE.afterShot - 1e-9) movedEarly = Math.max(movedEarly, d); else if (d > 0.2) movedLater = true; });
    assert.equal(movedEarly, 0, 'no retreat step while the attack animation / lock is still playing');
    assert.ok(movedLater, 'the archer retreats once the recovery is over');
  }

  // 2c) 快要出手(蓄力中)時魔物近身:先把這一下打出去,不會帶著蓄力動作開始後撤
  {
    const { g, h } = setup('archer'); h.attackTimer = 0.3; let firstMoveAt = null, shotAt = null; const x0 = h.x, z0 = h.z;
    tickKeep(g, h, 15, () => { if (shotAt == null && h.atkAt != null) shotAt = h.atkAt; if (firstMoveAt == null && Math.hypot(h.x - x0, h.z - z0) > 1e-9) firstMoveAt = g.state.time; });
    assert.ok(shotAt != null && firstMoveAt != null && firstMoveAt >= shotAt + KITE.afterShot - 1e-9, `fires the pending shot before retreating (shot ${shotAt?.toFixed(2)}, first step ${firstMoveAt?.toFixed(2)})`);
  }

  // 3) 近戰職業完全不後撤:站著打,狀態一直是「戰鬥中」,不寫 kiting 欄位
  for (const cls of ['berserker', 'paladin', 'assassin']) {
    const { g, h } = setup(cls, [[0.5, 0]]); const x0 = h.x, z0 = h.z; let moved = 0;   // 魔物貼在 0.5 格:遠程早就後撤了
    tickKeep(g, h, 30, () => { assert.notEqual(h.status, '後撤中', `${cls} never retreats`); moved = Math.max(moved, Math.hypot(h.x - x0, h.z - z0)); });
    assert.ok(moved < 0.05, `${cls} holds its ground (${moved.toFixed(3)})`);
    assert.equal(h.kiting, undefined, `${cls} carries no kite state`);
    assert.ok(h.atkAt != null, `${cls} still attacks`);
  }

  // 4) 四面被包(走哪個方向都更靠近某隻魔物)= 走投無路:原地開打,位置完全不動、狀態不在戰鬥中/後撤中之間來回跳
  {
    // 五隻魔物圍成缺一角的圈(0°~240°):往缺口(300°)走也會更靠近 240° 與 0° 那兩隻 → 每個方向都不行
    const ring = Array.from({ length: 5 }, (_, i) => [Math.cos(i * Math.PI / 3) * 1.5, Math.sin(i * Math.PI / 3) * 1.5]);
    const { g, h } = setup('archer', ring); const pins = g.state.enemies.map(e => ({ x: e.x, z: e.z }));
    const x0 = h.x, z0 = h.z; let flips = 0, prev = null, last = null, shots = 0;
    tickKeep(g, h, 60, () => {
      g.state.enemies.forEach((e, i) => Object.assign(e, pins[i]));   // 包圍網不散
      if (prev && prev !== h.status) flips++; prev = h.status;
      if (h.atkAt != null && h.atkAt !== last) { last = h.atkAt; shots++; }
    });
    assert.ok(Math.hypot(h.x - x0, h.z - z0) < 1e-9, 'a surrounded archer does not move at all');
    assert.equal(flips, 0, `a surrounded archer does not flip between fighting and retreating (${flips})`);
    assert.equal(h.status, '戰鬥中'); assert.ok(shots >= 3, `a surrounded archer fights in place (${shots} shots)`);
  }

  // 5) 背對區界:往村莊那側(草原中央往 +z 是村界)、海岸(−z)、隔壁的白樺花原(−x)各試一次。只沿著區內可走的地面撤,不進村、不下海、不跑進別區;
  //    卡住就原地打,同一次後撤裡不會一前一後地來回抖動
  for (const [bdx, bdz, label] of [[0, 1, 'village side'], [0, -1, 'coast'], [-1, 0, 'neighbour region']]) {
    const { g, h } = setup('archer');
    // 從草原中央往外找到「再走 0.6 格就出區」的位置,魔物放在內側 → 撤退方向正對區界
    let t = 0; while (t < 40 && regionContains('meadow', C.x + bdx * (t + .6), C.z + bdz * (t + .6))) t += .1;
    const ex = C.x + bdx * t, ez = C.z + bdz * t; Object.assign(h, { x: ex, z: ez });
    Object.assign(g.state.enemies[0], { x: ex - bdx * 1.4, z: ez - bdz * 1.4 });
    let reversals = 0, lastDir = null;
    tickKeep(g, h, 50, () => {
      assert.ok(walkable(h.x, h.z) && regionContains('meadow', h.x, h.z), `kiting never leaves the region at its border (${label})`);
      if (h.kiteDir) { if (lastDir && lastDir.x * h.kiteDir.x + lastDir.z * h.kiteDir.z < -0.5) reversals++; lastDir = h.kiteDir; } else lastDir = null;   // 同一次後撤內不得急轉回頭
    });
    assert.equal(reversals, 0, `retreat direction never snaps back and forth (${label})`);
  }

  // 6) 手動操控的遠程不會被 AI 拉走:魔物貼身、搖桿不動 → 位置不變、不會進入後撤
  {
    const { g, h } = setup('archer'); assert.equal(g.pilotStart(h.id).ok, true); g.pilotInput(0, 0);
    const x0 = h.x, z0 = h.z;
    tickKeep(g, h, 20, () => { assert.equal(h.status, '手動操控'); assert.ok(!h.kiting, 'pilot never kites'); });
    assert.ok(Math.hypot(h.x - x0, h.z - z0) < 1e-9, 'a piloted ranged hunter is not moved by the kite AI');
    g.pilotStop();
  }

  // 7) 流浪英雄(遠程)也會拉開距離;存讀檔後的暫態後撤狀態不會殘留
  {
    const g = createGame(); g.state.hunters = []; const w = g.state.wanderers[0]; g.state.wanderers = [w];
    Object.assign(w, { classId: 'archer', range: RANGE.archer, speed: CLASSES.find(c => c.id === 'archer').speed, huntRegion: 'meadow', regionId: 'meadow', x: C.x, z: C.z, task: null, route: [], regionCheckAt: 1e9, attackTimer: 0.5, satiety: 100, stamina: 100, mood: 100 });
    // 2026-11-25 固定用鼴鼠當模板(原本取草原第一隻;開局亂數序列改了之後變成較快的公羊,測的是後撤行為、不是魔物種類)
    const proto = g.state.enemies.find(e => e.regionId === 'meadow' && e.type === 'mole') || g.state.enemies.find(e => e.regionId === 'meadow');
    g.state.enemies = [{ ...proto, id: 'wkite', x: C.x + 1.4, z: C.z, hp: 99999, maxHp: 99999, rewarded: false, attackTimer: 9 }];
    const d0 = nearest(g, w); let maxD = d0, saw = false;
    for (let i = 0; i < 25; i++) { g.state.spawnTimer = 0; g.state.regionSpawn = {}; w.hp = w.maxHp; w.satiety = w.stamina = w.mood = 100; g.tick(0.1); maxD = Math.max(maxD, nearest(g, w)); if (w.status === '後撤中') saw = true;
      assert.ok(regionContains('meadow', w.x, w.z), 'wandering archer kites inside its region'); }
    assert.ok(saw && maxD > d0 + 1, `a ranged wanderer opens the distance too (${d0.toFixed(2)} → ${maxD.toFixed(2)})`);
    w.kiting = true; w.kiteDir = { x: 1, z: 0 };
    const back = createGame(g.serialize()).state.wanderers.find(q => q.id === w.id);
    assert.ok(back && back.kiting === false && back.kiteDir === null && back.range === RANGE.archer, 'a reloaded wanderer starts without a stale retreat');
  }

  // 8) 舊存檔(射程還是舊值、沒有任何 kite 欄位)讀進來:射程跟著職業表更新
  {
    const old = createGame(); old.state.gold = 99999; old.recruit('sorcerer'); const raw = old.serialize();
    const sh = raw.hunters.find(h => h.classId === 'sorcerer'); sh.range = 4.5; delete sh.kiting;
    const ow = raw.wanderers[0]; ow.classId = 'archer'; ow.range = 5.5; for (const k of ['kiting', 'kiteDir', 'kiteStart', 'kiteSeen', 'kiteReadyAt']) delete ow[k];
    const loaded = createGame(raw);
    assert.equal(loaded.state.hunters.find(h => h.id === sh.id).range, RANGE.sorcerer, 'old saves pick up the new sorcerer range');
    assert.equal(loaded.state.wanderers.find(q => q.id === ow.id).range, RANGE.archer, 'old saves pick up the new archer range for wanderers');
  }

  // 9) 挨打的魔物會反擊遠遠放箭的遠程(PROVOKE):原本在主動攻擊範圍外,挨打後會追過來
  {
    const { g, h } = setup('archer', [[6.8, 0]]); const e = g.state.enemies[0]; e.type = 'cactus'; e.attackTimer = 9; Object.assign(e, { wanderX: e.x, wanderZ: e.z, wanderUntil: 1e9 });   // 仙人掌主動範圍 4 格;2026-11-25 閒晃點釘在原地(原本隨機閒晃點會讓牠走到路邊卡住,結果跟開局亂數序列有關)
    h.attackTimer = 9; tickKeep(g, h, 10); const idleD = nearest(g, h);
    e.hitAt = g.state.time; const before = nearest(g, h); tickKeep(g, h, 10, () => { h.attackTimer = 9; });
    assert.ok(idleD > 4, 'an unprovoked cactus ignores the far archer');
    assert.ok(nearest(g, h) < before - 0.2, `a provoked monster chases the ranged attacker (${before.toFixed(2)} → ${nearest(g, h).toFixed(2)})`);
  }
}
run(manual, 30, false, assertFiniteEconomy);

// ── 2026-10-30 ─────────────────────────────────────────────────────────────
{
  const C = regionCenter('meadow');
  // 祭司:冷卻好就自動補「射程內生命比例最低」的隊友;招募的獵人優先,流浪英雄要等沒有招募的獵人需要補才輪到
  const g = createGame(); const pr = g.state.hunters.find(h => h.classId === 'priest'); assert.ok(pr, 'the start roster has a priest');
  const [a, b] = g.state.hunters.filter(h => h !== pr), w = g.state.wanderers[0];
  g.state.hunters = [pr, a, b]; g.state.wanderers = [w]; g.state.enemies = []; g.state.spawnTimer = -99; g.state.regionSpawn = {};
  // 2026-12-25 聖光祭司 S0 改為群補(半徑 3.4)：把流浪英雄放在射程內(dx=4)但遠離 b(dx=-2) 群補圈外，確認招募優先仍成立
  for (const [u, dx, frac] of [[pr, 0, 1], [a, 2, 0.5], [b, -2, 0.3], [w, 4, 0.1]]) Object.assign(u, { x: C.x + dx, z: C.z, task: 'pilot', route: [], hp: Math.round(u.maxHp * frac) });
  pr.task = null; pr.huntRegion = null; pr.inTown = false; pr.skillCd = 0; pr.attackTimer = 0; pr.lockUntil = 0; pr.satiety = pr.stamina = pr.mood = 100;
  const hpB = b.hp, hpA = a.hp, hpW = w.hp; g.tick(0.1);
  assert.ok(b.hp > hpB && a.hp === hpA, `the priest heals the recruited hunter with the lowest HP ratio (${hpB} → ${b.hp})`);
  assert.equal(w.hp, hpW, 'a wanderer waits while a recruited hunter needs healing');
  assert.ok(pr.skillCd > 0, 'the heal goes on cooldown');
  pr.skillCd = 0; pr.attackTimer = 0; pr.lockUntil = 0; a.hp = a.maxHp; b.hp = b.maxHp; g.tick(0.1);
  assert.ok(w.hp > hpW, 'with every recruited hunter healthy, the priest heals the wanderer');
  pr.skillCd = 0; pr.attackTimer = 0; pr.lockUntil = 0; w.hp = w.maxHp; const cd0 = pr.skillCd; g.tick(0.1);
  assert.equal(pr.skillCd, 0, 'nobody hurt → no heal is wasted'); void cd0;
}
{
  // 遠程魔物:每區一隻;飛行物打到才扣血;站在環村道路上的獵人不會被瞄準
  const RANGED = Object.keys(MONSTER_RANGED); assert.equal(RANGED.length, 7, 'one ranged monster per hunting region');
  const g = createGame(); const C = regionCenter('meadow'), h = g.state.hunters[0];
  g.state.hunters = [h]; g.state.wanderers = []; g.state.spawnTimer = -999; g.state.regionSpawn = Object.fromEntries(['meadow', 'birch', 'forest', 'taiga', 'desert', 'snow', 'mountain'].map(k => [k, -999]));
  const proto = g.state.enemies.find(e => e.regionId === 'meadow');
  Object.assign(h, { x: C.x, z: C.z, task: 'pilot', route: [], hp: h.maxHp });
  g.state.enemies = [{ ...proto, id: 'rng', type: 'sprout', x: C.x + 4, z: C.z, hp: 999, maxHp: 999, attack: 30, attackTimer: 0, rewarded: false }];
  const keep = () => { g.state.spawnTimer = -999; for (const k in g.state.regionSpawn) g.state.regionSpawn[k] = -999; g.state.enemies = g.state.enemies.filter(e => e.id === 'rng'); };
  keep(); g.tick(0.1);
  const shot = g.state.effects.find(e => e.type === 'mshot'); assert.ok(shot && shot.by === 'sprout', 'the ranged monster throws from 4 cells away');
  assert.equal(h.hp, h.maxHp, 'no damage before the projectile lands');
  for (let i = 0; i < 12; i++) { keep(); g.tick(0.1); }
  assert.ok(h.hp < h.maxHp, `damage lands with the projectile (${h.hp}/${h.maxHp})`);
  // 2026-11-26 拿掉環村道路(以前站在路上不會被瞄準):站在北門外的手動操控獵人,白樺花原的魔物照樣丟過來
  const gate = EXITS.find(e => e.id === 'north').out, spotM = { x: gate.x + 0.1, z: gate.z - 3.5 };
  assert.ok(regionContains('birch', gate.x, gate.z) && regionContains('birch', spotM.x, spotM.z), 'the ground right outside the north gate is birch-meadow terrain (no road strip)');
  Object.assign(h, { x: gate.x, z: gate.z, hp: h.maxHp }); g.state.effects = [];
  Object.assign(g.state.enemies[0], { x: spotM.x, z: spotM.z, regionId: 'birch', attackTimer: 0 });
  for (let i = 0; i < 30; i++) { keep(); g.tick(0.1); }
  assert.ok(h.hp < h.maxHp, `a hunter standing just outside a gate is attacked by that region's monsters (${h.hp}/${h.maxHp})`);
  // 獵人退進村裡:魔物不跟進村、也不再瞄準村內的人
  const inside = { x: gate.x, z: gate.z + 2.5 }; assert.ok(inVillage(inside.x, inside.z));
  Object.assign(h, { x: inside.x, z: inside.z, hp: h.maxHp }); g.state.effects = []; for (let i = 0; i < 30; i++) { keep(); g.tick(0.1); }
  assert.equal(h.hp, h.maxHp, 'inside the fence the hunter is safe');
  assert.ok(!inVillage(g.state.enemies[0].x, g.state.enemies[0].z), 'the monster stays outside the village');
  // 自然遊玩:魔物從不進村;閒晃點可以一路到圍籬邊(以前離村界 3.4 格內、環路上都不去)
  const n = createGame(); for (const u of n.state.hunters) u.huntRegion = 'meadow'; run(n, 40);
  assert.ok(n.state.enemies.every(e => !inVillage(e.x, e.z)), 'monsters never step inside the village');
  { let sd = 3, near = 0; const r2 = () => (sd = (sd * 1103515245 + 12345) >>> 0) / 4294967296;
    for (let k = 0; k < 400; k++) { const p = randomRegionPoint('birch', r2, 1.1), dx = Math.max(VILLAGE_BOUNDS.minX - p.x, 0, p.x - VILLAGE_BOUNDS.maxX), dz = Math.max(VILLAGE_BOUNDS.minZ - p.z, 0, p.z - VILLAGE_BOUNDS.maxZ);
      assert.ok(!inVillage(p.x, p.z)); if (Math.hypot(dx, dz) < 3.4) near++; }
    assert.ok(near > 0, `monster wander points reach the fence (${near}/400 within 3.4 tiles)`); }
}
{
  // 地下城:自動續戰一層接一層、可以選起始層、魔物先打前排
  const g = createGame(); assert.equal(g.construct('dungeon').ok, true);
  const party = ['paladin', 'archer', 'priest'].map(c => g.state.hunters.find(h => h.classId === c));
  for (const h of party) { h.attack = 400; h.maxHp = h.hp = 5000; }
  assert.equal(g.setDungeonAuto(true).ok, true);
  assert.equal(g.startDungeon(party.map(h => h.id)).ok, true); assert.equal(g.state.dungeon.floor, 1);
  assert.ok(g.state.dungeon.foes.length >= 1 && g.state.dungeon.foes.every(f => f.hp > 0), 'a wave of real monsters is lined up');
  const hurtTargets = new Set();
  run(g, 90, false, s => { for (const e of s.dungeon.events || []) if (e.k === 'hurt') hurtTargets.add(e.b); });
  assert.ok(g.state.dungeon.bestFloor >= 2 && g.state.dungeon.active, `auto-continue keeps clearing floors (best ${g.state.dungeon.bestFloor})`);
  assert.deepEqual([...hurtTargets], [party[0].id], 'monsters only hit the front row while the melee hunter stands');
  g.setDungeonAuto(false); run(g, 90);
  assert.equal(g.state.dungeon.active, false, 'turning auto off ends the run after the current floor');
  const best = g.state.dungeon.bestFloor; g.state.dungeon.cooldown = 0;
  assert.equal(g.setDungeonStart(1).ok, true); assert.equal(g.state.dungeon.startFloor, 1);
  g.setDungeonStart(999); assert.equal(g.state.dungeon.startFloor, 0, 'past the newest floor clamps to "newest"');
  for (const h of party) { h.hp = h.maxHp; h.task = null; }
  assert.equal(g.startDungeon(party.map(h => h.id), 2).ok, true); assert.equal(g.state.dungeon.floor, 2, 'the run starts from the chosen floor');
  const saved = createGame(g.serialize()); assert.equal(saved.state.dungeon.floor, 2); assert.equal(saved.state.dungeon.events.length, 0); assert.ok(saved.state.dungeon.foes.length >= 1, 'the current wave survives save/load');
  assert.ok(best >= 2);
}
{
  // 地下城體檢(2026-11-16):打完一層殘血 → 帶戰利品回村(算勝利),不硬闖下一層;健康的小隊照常續戰;
  // 波與波之間估計前排撐不到這層打完 → 半途撤退,沒有本層獎勵
  const setup = (classes, prep) => {
    const g = createGame(); g.construct('dungeon'); g.setDungeonAuto(true);
    const party = classes.map(c => g.state.hunters.find(h => h.classId === c)); prep?.(party);
    assert.equal(g.startDungeon(party.map(h => h.id)).ok, true);
    for (const h of party) h.route = [];
    g.tick(0.1); assert.equal(g.state.dungeon.phase, '戰鬥中');
    return { g, party, d: g.state.dungeon };
  };
  const clearWave = (g, d, wave) => { d.wave = wave; for (const f of d.foes) f.hp = 0; g.tick(0.1); };
  // 殘血:每人 5% → 休整後也才 25%,回村
  { const { g, party, d } = setup(['paladin', 'archer', 'priest']);
    for (const h of party) h.hp = Math.max(1, Math.round(h.maxHp * 0.05));
    clearWave(g, d, 3);
    assert.equal(d.active, false, 'a worn-out party does not auto-continue'); assert.equal(d.phase, '勝利', 'coming home is a win');
    assert.equal(d.bestFloor, 1); assert.ok(d.reward.gold > 0, 'the floor reward is kept'); assert.equal(d.floor, 2, 'next run starts at the next floor');
    assert.ok(party.every(h => h.hp > 0 && h.task !== 'dungeon' && h.task !== 'revive'), 'nobody dies, everyone walks home');
    assert.ok(g.state.log.some(l => /的生命偏低（休整後仍不到 35%），小隊帶著戰利品返村休整/.test(l.text)), 'the log says a member is low on HP (2026-11-24: split from the forecast message)');
    assert.ok(!g.state.log.some(l => l.text.includes('小隊體力不足')), 'the old mixed message is gone'); }
  // 2026-11-24(B9):血量都夠、但預估打不過下一層 → 另一句話(不再寫成「體力不足」)
  { const g = createGame(); g.construct('dungeon'); g.setDungeonAuto(true); const d = g.state.dungeon; d.bestFloor = 39;
    const party = ['paladin', 'archer', 'sorcerer'].map(c => g.state.hunters.find(h => h.classId === c));
    assert.equal(g.startDungeon(party.map(h => h.id), 40).ok, true); assert.equal(d.floor, 40, 'the chosen floor is used'); for (const h of party) h.route = []; g.tick(0.1);
    clearWave(g, d, 3);
    assert.equal(d.active, false); assert.equal(d.phase, '勝利');
    assert.ok(g.state.log.some(l => l.text.includes('預估打不過第 41 層，小隊帶著戰利品返村休整')), 'a forecast-based return says so');
    assert.ok(!g.state.log.some(l => l.text.includes('生命偏低')), 'healthy party is not blamed for low HP'); }
  // 健康又夠強:續戰下一層
  { const { g, party, d } = setup(['paladin', 'archer', 'priest'], p => { for (const h of p) { h.attack = 400; h.maxHp = h.hp = 5000; } });
    clearWave(g, d, 3);
    assert.equal(d.active, true, 'a healthy party keeps going'); assert.equal(d.floor, 2); assert.equal(d.phase, '休整中');
    assert.ok(party.every(h => h.hp === h.maxHp)); }
  // 波間撤退:沒有祭司、前排只剩 1 點血 → 第 1 波打完就撤,沒有本層獎勵
  { const { g, party, d } = setup(['paladin', 'archer', 'sorcerer']);
    const gold0 = g.state.gold; party[0].hp = 1;
    clearWave(g, d, 1);
    assert.equal(d.active, false, 'a party about to lose its front line retreats between waves'); assert.equal(d.phase, '撤退');
    assert.equal(d.bestFloor, 0); assert.deepEqual(d.reward, {}, 'a mid-floor retreat gives no floor reward'); assert.ok(g.state.gold - gold0 < 100);
    assert.ok(party.every(h => h.hp > 0 && h.task !== 'revive'), 'nobody dies'); assert.equal(d.cooldown, 10, 'same cooldown as a manual retreat'); }
  // 離線:自動續戰的小隊中途自己回村 → 離線迴圈照常結束、時間照實經過、帳不爆
  { const { g, d } = setup(['paladin', 'archer', 'priest']);
    const snap = g.offlineSnapshot(), wins0 = g.state.counts.dungeonWins; g.simulate(OFFLINE.sample);
    const sum = g.offlineFinish(snap, 3 * 3600);
    assert.equal(d.active, false, 'an ordinary party comes home on its own during 3 offline hours');
    assert.ok(Math.abs(g.state.time - snap.time - 3 * 3600) < 1, 'offline time still passes in full after the run ends');
    assert.ok(g.state.counts.dungeonWins - wins0 <= d.bestFloor + 1, 'dungeon wins are not extrapolated on top of the real run');
    assert.ok(sum.seconds === 3 * 3600); assertFiniteEconomy(g.state); }
}
{
  // 樓層獎勵(2026-11-17):第一次通過全額;已打過的樓層(≤ 原本最高紀錄)獎勵減少;d.reward / 日誌 / UI 預估 / 離線帳本都照實際發的
  const life = h => { let n = h.xp || 0; for (let l = 1; l < h.level; l++) n += Math.round((30 + l * 8) * 1.4); return n; };
  const g = createGame(); g.construct('dungeon'); g.setDungeonAuto(false); const d = g.state.dungeon;
  const party = ['paladin', 'archer', 'priest'].map(c => g.state.hunters.find(h => h.classId === c));
  for (const h of party) { h.attack = 400; h.maxHp = h.hp = 5000; }
  const clearFloor = floor => {
    for (const h of party) { h.task = null; h.route = []; h.hp = h.maxHp; } d.cooldown = 0;
    const want = g.dungeonReward(floor), snap = g.offlineSnapshot();
    const before = party.map(h => ({ gold: h.gold, xp: life(h) })), res0 = { gold: g.state.gold, ore: g.state.ore, gems: g.state.gems };
    assert.equal(g.startDungeon(party.map(h => h.id), floor).ok, true); assert.equal(d.floor, floor);
    for (const h of party) h.route = [];
    g.tick(0.1); d.wave = 3; for (const f of d.foes) f.hp = 0; g.tick(0.1);
    assert.equal(d.active, false); assert.equal(d.phase, '勝利');
    assert.deepEqual(d.reward, want.village, 'd.reward is what dungeonReward (UI preview) promised');
    party.forEach((h, i) => { assert.equal(h.gold - before[i].gold, want.gold, 'each hunter gets the promised gold'); assert.equal(life(h) - before[i].xp, want.xp, 'each hunter gets the promised xp'); });
    assert.equal(g.state.gems - res0.gems, want.village.gems, 'village gems match the reward');
    // 帳本 = 實際發的:取樣期只有這一趟地下城 → 外推 3 倍時,地下城那份不會被當成「野外收入」再算一次
    const after = party.map(h => ({ gold: h.gold, xp: life(h), level: h.level })), gems1 = g.state.gems;
    g.state.time += 2;   // 取樣期要 ≥ 1 秒才會外推(offlineFinish 的 f);多出的 2 秒沒有任何進帳
    g.offlineFinish(snap, (g.state.time - snap.time) * 4);
    party.forEach((h, i) => { assert.equal(h.gold, after[i].gold, 'ledger cancels dungeon gold'); assert.equal(life(h), after[i].xp, 'ledger cancels dungeon xp'); });
    assert.equal(g.state.gems, gems1, 'ledger cancels dungeon gems');
    return want;
  };
  assert.equal(g.dungeonReward(1).first, true);
  const first = clearFloor(1);
  assert.equal(first.first, true); assert.deepEqual(first.village, { gold: 160, ore: 11, gems: 2, flour: 4 }); assert.equal(first.gold, 45); assert.equal(first.xp, 175);
  assert.equal(d.bestFloor, 1); assert.ok(g.state.log.some(l => l.text.includes('地下城第 1 層突破！村莊獲得 160 金幣、11 鐵礦、4 小麥粉與 2 星晶')));
  assert.equal(g.dungeonReward(1).first, false, 'floor 1 is now a repeat'); assert.equal(g.dungeonReward(2).first, true, 'the next floor is still a first clear');
  const again = clearFloor(1);
  assert.equal(again.first, false); assert.equal(d.bestFloor, 1);
  assert.ok(again.village.gold < first.village.gold * 0.5 && again.village.gold > 0, 'repeat village gold is reduced');
  assert.ok(again.village.ore < first.village.ore && again.village.gems < first.village.gems, 'repeat ore/gems are reduced');
  assert.ok(again.xp < first.xp && again.xp >= first.xp * 0.4, 'repeat xp is reduced but weak hunters can still farm');
  assert.ok(again.gold < first.gold && again.gold > 0);
  assert.ok(g.state.log.some(l => l.text.includes('地下城第 1 層再次通過')), 'the log notes the repeat clear');
  assert.equal(clearFloor(2).first, true, 'a new record floor pays in full again'); assert.equal(d.bestFloor, 2);
}
{
  // 出發層(2026-11-24,B9 使用者選 b):玩家選的隊伍照選的層出發,不再強制降層;風險改由 dungeonAssess 提示(面板即時重算)。
  //   只有遊戲自己挑隊(startDungeon(null),模擬器/自動流程)才照舊從估得過的最深一層出發(dgSafeStart),第 1 層是底線。
  const fresh = (prep, classes = ['paladin', 'archer', 'priest']) => { const g = createGame(); g.construct('dungeon');
    const party = classes.map(c => g.state.hunters.find(h => h.classId === c)); prep?.(party, g.state.dungeon); return { g, party, d: g.state.dungeon }; };
  // 剛起步的小隊、紀錄卻在第 30 層:手動派出 → 照選的第 31 層出發;面板評估寫「危險」並建議較淺的層
  { const { g, party, d } = fresh((p, d) => { d.bestFloor = 30; });
    const ids = party.map(h => h.id), as = g.dungeonAssess(ids);
    assert.equal(as.floor, 31); assert.equal(as.verdict, 'danger', 'a weak party at floor 31 is flagged'); assert.ok(as.safeFloor >= 1 && as.safeFloor < 31, `suggests a shallower floor (${as.safeFloor})`);
    assert.equal(as.timeLimit, 180); assert.deepEqual(as.tired, []); assert.equal(as.penalty, 0.6);
    assert.equal(g.dungeonStartFloor(ids, 31), 31, 'UI start floor = the chosen floor');
    assert.equal(g.startDungeon(ids).ok, true); assert.equal(d.floor, 31, 'manual launch uses the chosen floor (no forced step-down)');
    assert.ok(!g.state.log.some(l => l.text.includes('改從第')), 'no step-down message for a manual launch'); }
  { const { g, party, d } = fresh((p, d) => { d.bestFloor = 30; });
    assert.equal(g.startDungeon(party.map(h => h.id), 25).ok, true); assert.equal(d.floor, 25, 'an explicit start floor is honoured'); }
  // 遊戲自己挑隊(null):照舊降到估得過的層,並寫日誌
  { const { g, d } = fresh((p, d) => { d.bestFloor = 30; });
    assert.equal(g.startDungeon().ok, true); assert.ok(d.floor >= 1 && d.floor < 31, `auto-pick still starts at a survivable floor (${d.floor})`);
    assert.ok(g.state.log.some(l => l.text.includes(`打不過第 31 層，改從第 ${d.floor} 層出發`)), 'the log says why the auto run starts lower'); }
  // 強隊:評估「安全」、照常從最高紀錄 +1 出發
  { const { g, party, d } = fresh((p, d) => { d.bestFloor = 5; for (const h of p) { h.attack = 400; h.maxHp = h.hp = 5000; } });
    const as = g.dungeonAssess(party.map(h => h.id)); assert.equal(as.verdict, 'safe'); assert.equal(as.safeFloor, 6);
    assert.equal(g.startDungeon(party.map(h => h.id)).ok, true); assert.equal(d.floor, 6, 'a strong party still pushes the newest floor'); }
  // 評估跟著「現在」的生命與飽食重算(B5:以前面板是開啟時的快照):扣血 → 判定變差;餓了 → 列在 tired(普攻 ×0.6)
  { const { g, party } = fresh((p, d) => { d.bestFloor = 5; for (const h of p) { h.attack = 60; h.maxHp = h.hp = 600; } }, ['paladin', 'archer', 'sorcerer']);
    const ids = party.map(h => h.id), a0 = g.dungeonAssess(ids, 3);
    party[0].hp = Math.round(party[0].maxHp * 0.2); const a1 = g.dungeonAssess(ids, 3);
    assert.ok(a1.risk > a0.risk, `risk rises when HP drops (${a0.risk} → ${a1.risk})`); assert.deepEqual(a1.weak, [party[0].name]); assert.notEqual(a1.verdict, 'safe');
    party[0].hp = party[0].maxHp; party[1].satiety = 5; const a2 = g.dungeonAssess(ids, 3);
    assert.deepEqual(a2.tired, [party[1].name], 'hunger shows up in the assessment'); assert.ok(a2.secs >= a0.secs, 'and the ×0.6 penalty slows the forecast'); }
  // 估什麼都估不過(沒有補師、攻擊力 1 → 打不完)→ 自動挑隊還是第 1 層,不會變成第 0 層或出不了發
  { const { g, d } = fresh((p, d) => { d.bestFloor = 8;  }, ['paladin', 'archer', 'sorcerer']);
    for (const h of g.state.hunters) h.attack = 1;
    assert.equal(g.startDungeon().ok, true); assert.equal(d.floor, 1, 'floor 1 is the lowest start'); }
}
{
  // 地下城保命(2026-11-17):出發時每人至少 35% 生命;波中魔物這一擊會打倒人 → 緊急撤退(沒有本層獎勵、沒有人倒下、帳本不記)
  const fresh = (classes = ['paladin', 'archer', 'sorcerer']) => { const g = createGame(); g.construct('dungeon'); g.setDungeonAuto(true);
    const party = classes.map(c => g.state.hunters.find(h => h.classId === c)); return { g, party, d: g.state.dungeon }; };
  // 出發血量門檻:有祭司也一樣(祭司的補血在預估裡攤在整層,殘血的人會被估成撐得過)
  { const { g, party, d } = fresh(['paladin', 'archer', 'priest']); party[0].hp = Math.round(party[0].maxHp * 0.2);
    const r = g.startDungeon(party.map(h => h.id));
    assert.equal(r.ok, false, 'a hunter below 35% HP cannot enter the dungeon'); assert.ok(r.message.includes(party[0].name) && r.message.includes('35%'), r.message);
    assert.equal(d.active, false); assert.ok(party.every(h => h.task !== 'dungeon'));
    party[0].hp = Math.ceil(party[0].maxHp * 0.35); assert.equal(g.startDungeon(party.map(h => h.id)).ok, true, 'at 35% the party may go'); }
  // 自動挑隊:挑血量最高的;所有人都殘血 → 不出發
  { const { g, d } = fresh(); for (const h of g.state.hunters) h.hp = Math.max(1, Math.round(h.maxHp * 0.1));
    assert.equal(g.startDungeon().ok, false, 'nobody healthy enough → no auto run'); assert.equal(d.active, false);
    const ok3 = g.state.hunters.slice(0, 3); for (const h of ok3) h.hp = h.maxHp;
    assert.equal(g.startDungeon().ok, true); assert.deepEqual([...d.hunterIds].sort(), ok3.map(h => h.id).sort(), 'auto-select takes the healthy hunters'); }
  const fight = () => { const s = fresh(); assert.equal(s.g.startDungeon(s.party.map(h => h.id)).ok, true);
    for (const h of s.party) h.route = [];
    s.g.tick(0.1); assert.equal(s.d.phase, '戰鬥中');
    for (const h of s.party) { h.skillCd = 99; h.attackTimer = 99; }   // 這一跳不出手、不自補,只看魔物那一擊
    for (const f of s.d.foes) { f.hp = f.maxHp = 1e6; f.timer = 99; } s.d.foes[0].timer = 0.05;
    return s; };
  // 前排只剩一擊的血 → 魔物出手前撤退
  { const { g, party, d } = fight(), deaths0 = g.state.counts.deaths, wins0 = g.state.counts.dungeonWins;
    party[0].hp = 1; const snap = g.offlineSnapshot(), gold0 = g.state.gold;
    g.tick(0.1);
    assert.equal(d.active, false, 'the party pulls out before the killing blow'); assert.equal(d.phase, '撤退'); assert.deepEqual(d.reward, {}, 'no floor reward');
    assert.equal(d.cooldown, 10, 'same cooldown as a manual retreat'); assert.equal(d.bestFloor, 0);
    assert.equal(party[0].hp, 1, 'the killing blow never lands'); assert.equal(g.state.counts.deaths, deaths0);
    assert.ok(party.every(h => h.hp > 0 && h.task !== 'dungeon' && h.task !== 'revive'), 'everyone walks home');
    assert.equal(g.state.counts.dungeonWins, wins0, 'a retreat is not a win');
    assert.ok(g.state.log.some(l => l.text.includes(`${party[0].name}快撐不住了`) && l.text.includes('緊急撤退')), 'the log says why');
    g.state.time += 2; g.offlineFinish(snap, (g.state.time - snap.time) * 4); assert.equal(g.state.gold, gold0, 'nothing for the ledger to cancel or extrapolate'); assertFiniteEconomy(g.state); }
  // 撐得住的一擊照打、不撤
  { const { g, party, d } = fight(), hp0 = party[0].hp;
    g.tick(0.1);
    assert.equal(d.active, true, 'a survivable hit does not end the run'); assert.ok(party[0].hp < hp0, 'the front line takes the hit');
    assert.ok(d.events.some(e => e.k === 'hurt' && e.b === party[0].id)); }
}
{
  // 全祭司小隊(2026-11-17):祭司沒人要補時會普攻 → 預估不能把祭司輸出算 0(以前 dps = 0 → 第 1 波打完必定「體力不支」半途撤退,永遠過不了第 1 層)
  const sv = createGame().serialize(); sv.seed = 11; sv.buildings.dungeon = 1;
  sv.hunters = sv.hunters.slice(0, 3).map(h => ({ ...h, classId: 'priest', level: 20, xp: 0 }));
  const g = createGame(sv), party = g.state.hunters, d = g.state.dungeon; for (const h of party) h.hp = h.maxHp;
  g.state.paused = false; g.setDungeonAuto(true); const deaths0 = g.state.counts.deaths;
  assert.equal(g.dungeonStartFloor(party.map(h => h.id), 1), 1);
  assert.equal(g.startDungeon(party.map(h => h.id), 1).ok, true); assert.equal(d.floor, 1);
  run(g, 120, false, s => assert.ok(!s.log.some(l => l.text.includes('半途撤退')), 'no mid-floor retreat'));
  assert.ok(d.bestFloor >= 1, `an all-priest Lv.20 party clears at least floor 1 (best ${d.bestFloor})`);
  assert.equal(g.state.counts.deaths, deaths0, 'and nobody dies doing it');
}
{
  // 推薦隊伍(2026-11-17):用地下城預估挑職業組合 → 不會挑三個高攻低血的法師;純函式;自動挑隊也走它
  const sv = createGame().serialize(); sv.seed = 5; sv.buildings.dungeon = 1;
  const cls = ['sorcerer', 'sorcerer', 'sorcerer', 'paladin', 'archer', 'priest'];
  sv.hunters = cls.map((c, i) => { const b = sv.hunters[i % sv.hunters.length]; return { ...b, name: b.name + (i + 1), classId: c, level: 20, xp: 0 }; });
  const g = createGame(sv), d = g.state.dungeon, hs = g.state.hunters; for (const h of hs) h.hp = h.maxHp; d.bestFloor = 20;
  const glass = hs.filter(h => h.classId === 'sorcerer'), others = hs.filter(h => h.classId !== 'sorcerer'), ids = a => a.map(h => h.id).sort();
  assert.equal(new Set(hs.map(h => h.id)).size, 6);
  assert.ok(Math.min(...glass.map(h => h.attack)) > Math.max(...others.map(h => h.attack)) && Math.max(...glass.map(h => h.maxHp)) < Math.max(...others.map(h => h.maxHp)), 'premise: the sorcerers are the glass cannons');
  const snap = JSON.stringify(g.serialize()), rnd = Math.random; Math.random = () => { throw new Error('recommendDungeonParty must not roll'); };
  let rec; try { rec = g.recommendDungeonParty(); } finally { Math.random = rnd; }
  assert.equal(JSON.stringify(g.serialize()), snap, 'recommending changes nothing');
  assert.deepEqual(g.recommendDungeonParty(), rec, 'same roster → same answer');
  assert.equal(rec.ok, true); assert.equal(rec.ids.length, 3); assert.notDeepEqual([...rec.ids].sort(), ids(glass), 'not the three glass cannons');
  const team = rec.ids.map(id => hs.find(h => h.id === id));
  assert.ok(team.some(h => h.classId === 'priest') && team.some(h => h.classId === 'paladin'), `a healer and a front-liner (${team.map(h => h.classId)})`);
  assert.ok(rec.floor > 0 && rec.message.includes(`可安全推進到第 ${rec.floor} 層`) && team.every(h => rec.message.includes(h.name)), rec.message);
  // 只剩三個法師能出發 → 推薦就是他們,而且估得比平衡隊淺
  for (const h of others) h.hp = Math.floor(h.maxHp * 0.3);
  const glassRec = g.recommendDungeonParty(); assert.deepEqual([...glassRec.ids].sort(), ids(glass), 'below 35% HP is not eligible');
  assert.ok(glassRec.floor < rec.floor, `glass cannons reach ${glassRec.floor} < balanced ${rec.floor}`);
  glass[0].hp = 0; const none = g.recommendDungeonParty(); assert.equal(none.ok, false); assert.deepEqual(none.ids, []);
  glass[0].hp = glass[0].maxHp; for (const h of others) h.hp = h.maxHp;
  // 自動挑隊:舊規則(血量比例 → 攻擊)會挑三個法師;現在用推薦
  g.setDungeonAuto(true); assert.equal(g.startDungeon().ok, true);
  assert.deepEqual([...d.hunterIds].sort(), [...rec.ids].sort(), 'startDungeon(null) takes the recommended party');
}
{
  // 2026-11-26 dungeonReach:任一支三人隊能推進到第幾層 —— 跟推薦隊伍同一段計算(dgReach),預設用滿血估;唯讀、不擲骰
  const sv = createGame().serialize(); sv.seed = 5; sv.buildings.dungeon = 1;
  const cls = ['sorcerer', 'sorcerer', 'sorcerer', 'paladin', 'archer', 'priest'];
  sv.hunters = cls.map((c, i) => { const b = sv.hunters[i % sv.hunters.length]; return { ...b, name: b.name + (i + 1), classId: c, level: 20, xp: 0 }; });
  const g = createGame(sv), hs = g.state.hunters; for (const h of hs) h.hp = h.maxHp; g.state.dungeon.bestFloor = 20;
  const glass = hs.filter(h => h.classId === 'sorcerer').map(h => h.id), rec = g.recommendDungeonParty();
  const snap = JSON.stringify(g.serialize()), rnd = Math.random; Math.random = () => { throw new Error('dungeonReach must not roll'); };
  let reach, glassReach; try { reach = g.dungeonReach(rec.ids); glassReach = g.dungeonReach(glass); } finally { Math.random = rnd; }
  assert.equal(JSON.stringify(g.serialize()), snap, 'dungeonReach changes nothing');
  assert.equal(reach.ok, true); assert.equal(reach.floor, rec.floor, 'full HP: same number as the recommendation');
  assert.ok(glassReach.ok && glassReach.floor < reach.floor, `glass cannons ${glassReach.floor} < balanced ${reach.floor}`);
  // 殘血(例如在地下城裡打到一半):預設照滿血估,不會因為現在的傷勢被低估;rested:false 才用現在的生命
  //   (平衡隊有祭司,補血追得上承傷 → 殘血也估得一樣深;沒有補師的三法師才看得出差別)
  for (const h of hs) h.hp = Math.ceil(h.maxHp * 0.2);
  assert.equal(g.dungeonReach(rec.ids).floor, reach.floor, 'rested by default');
  assert.equal(g.dungeonReach(glass).floor, glassReach.floor, 'rested by default (no healer)');
  assert.ok(g.dungeonReach(glass, null, { rested: false }).floor < glassReach.floor, 'current HP when asked');
  const team = rec.ids.map(id => hs.find(h => h.id === id));
  // 不是 3 位不同的存活獵人 → ok:false
  assert.equal(g.dungeonReach(rec.ids.slice(0, 2)).ok, false);
  assert.equal(g.dungeonReach([rec.ids[0], rec.ids[0], rec.ids[1]]).ok, false);
  team[0].hp = 0; assert.equal(g.dungeonReach(rec.ids).ok, false);
}
{
  // 英雄對話框:每句都短;需求優先;倒下說倒下的話
  const all = Object.values(CHATTER_LINES).flatMap(v => Array.isArray(v) ? v : Object.values(v).flat());
  assert.ok(all.every(l => l.replace('{region}', '向陽草原').length <= 12), 'every chatter line is short (≤ 12 characters)');
  let i = 0; const rnd = () => [0.1, 0.0, 0.5][i++ % 3];
  const hungry = { hp: 100, maxHp: 100, satiety: 5, stamina: 90, mood: 90, status: '待機' };
  assert.ok(CHATTER_LINES.NEED.hungry.includes(pickHeroLine(hungry, { rnd })), 'a starving hunter talks about food');
  assert.ok(CHATTER_LINES.STATUS.revive.includes(pickHeroLine({ hp: 0, maxHp: 100, status: '復活中' }, { rnd: () => 0.3 })), 'a fallen hunter says a fallen line');
  assert.ok(pickHeroLine({ hp: 100, maxHp: 100, status: '前往白霜雪原' }, { rnd: () => 0.45 }).length > 0);
}
{
  // 離線掛機:前 OFFLINE.sample 秒真的模擬,其餘外推;最多 8 小時;金幣守恆(獵人錢包花光就沒了)
  const g = createGame(); for (const h of g.state.hunters) h.huntRegion = 'meadow'; run(g, 20);
  const t0 = g.state.time, k0 = g.state.totalKills, snap = g.offlineSnapshot(); g.simulate(OFFLINE.sample);
  const sum = g.offlineFinish(snap, 10 * 3600);
  assert.equal(sum.seconds, OFFLINE.max, 'offline progress is capped at 8 hours'); assert.equal(sum.capped, true);
  assert.ok(Math.abs(g.state.time - t0 - OFFLINE.max) < 1 && g.state.totalKills > k0 + 1000, `8 hours of hunting happened (game time +${Math.round(g.state.time - t0)} s, kills ${g.state.totalKills})`);
  assertFiniteEconomy(g.state); assert.ok(sum.levels.length > 0, 'hunters level up while offline');
  // 2026-11-17 起收購另外外推(一般委託買滿就停,賣給流浪英雄的錢不再無上限地流出)→ 這裡全部開持續收購
  // 2026-11-18:收購外推本來就不是「取樣期 × 倍率」:持續收購照「撿到的量」買(可多於取樣期剛好賣掉的量),付款照「誰撿的」分(不是取樣期誰剛好回村賣)
  //   → 流到流浪英雄(村莊＋獵人這池以外)的收購款跟線性外推不同。正確的守恆式:
  //   池子(村莊＋獵人)期末 = 線性外推「不含收購的淨流量」 − 外推期付給流浪英雄的收購款(實際從流浪英雄錢包量)
  //   twS = 取樣期流浪英雄收到的收購款 = 錢包變化 − 打怪收入(wanderGold) + 付給村莊的錢(wanderPay);offlineFinish 只會因收購付款動到流浪英雄錢包
  const idle = createGame(); for (const k of MATERIAL_KEYS_T) { idle.state.tradeStanding[k] = true; idle.state.tradeRequests[k] = Math.min(999, Math.floor(idle.state[k]) + 500); } run(idle, 5);   // 2026-11-24 持續收購 = 維持庫存 N → N 設得比庫存高,外推期才有得收
  const W = () => idle.state.hunters.reduce((n, h) => n + h.gold, 0), WW = () => idle.state.wanderers.reduce((n, w) => n + w.gold, 0), C = k => idle.state.counts[k] || 0;
  const wIds = () => idle.state.wanderers.map(w => w.id).join();
  const s2 = idle.offlineSnapshot(), v0 = idle.state.gold, w0 = W(), ww0 = WW(), wg0 = C('wanderGold'), wp0 = C('wanderPay'), ids0 = wIds(); idle.simulate(OFFLINE.sample);
  const twS = (WW() - ww0) - (C('wanderGold') - wg0) + (C('wanderPay') - wp0), ww1 = WW(), tg1 = C('tradeGold'), pool1 = idle.state.gold + W(), hg1 = C('hunterGold'), wp1 = C('wanderPay');
  idle.offlineFinish(s2, 3 * 3600);
  const twX = WW() - ww1, tgX = C('tradeGold') - tg1;
  assert.equal(wIds(), ids0, 'same wanderers throughout (the wallet accounting above assumes nobody joined or left)');
  assert.ok(twS >= 0 && twX >= 0 && twX <= tgX, `wanderers only get what the village paid for materials (sample ${twS}, extrapolated ${twX} of ${tgX})`);
  assert.ok(tgX > 0, 'standing orders keep buying during the extrapolated part');
  // 2026-11-18 守恆式改成「外推期的進出」:池子(村莊＋獵人)只多了獵人打怪的金幣(hunterGold)與流浪英雄付給村莊的錢(wanderPay,服務有庫存上限),
  //   只少了付給流浪英雄的收購款;服務費、裝備、賣材料給村莊都是池子內部轉手(獵人付多少、村莊收多少)
  assert.ok(Math.abs((idle.state.gold + W()) - (pool1 + (C('hunterGold') - hg1) + (C('wanderPay') - wp1) - twX)) <= Math.max(idle.state.hunters.length + 2, Math.ceil((idle.state.gold + W()) * 0.02)), 'village + hunter gold: only hunting income and wanderer payments come in, only material payments to wanderers go out (no gold from nothing)');
  assert.ok(idle.state.hunters.every(h => h.gold >= 0)); assertFiniteEconomy(idle.state);
}
{
  // 2026-11-18 離線服務收入以庫存為上限:線上庫存賣完、沒人補貨,村莊就沒有這筆收入(以前照取樣速率外推,離線 4 小時村莊金幣是線上的 19 倍)
  //   買不到的獵人錢留在錢包(改用免費的基本服務);金幣守恆
  const make = stock => { const g = createGame(); g.state.autoJunk = 'off'; for (const h of g.state.hunters) h.huntRegion = 'meadow'; run(g, 20);
    for (const k of MATERIAL_KEYS_T) g.state.tradeRequests[k] = 0; g.state.wanderers = [];
    for (const k of Object.keys(g.state.stocks)) g.state.stocks[k] = stock; return g; };
  const wallets = g => g.state.hunters.reduce((n, h) => n + h.gold, 0), C = (g, k) => g.state.counts[k] || 0;
  const offline = g => { const snap = g.offlineSnapshot(), c0 = { ...g.state.counts }, stock0 = Object.values(g.state.stocks).reduce((a, b) => a + b, 0), m0 = g.state.gold + wallets(g);
    g.simulate(OFFLINE.sample); g.offlineFinish(snap, 3 * 3600);
    return { g, stock0, m0, sold: C(g, 'services') - c0.services, income: C(g, 'serviceIncome') - c0.serviceIncome, hunterGold: C(g, 'hunterGold') - (c0.hunterGold || 0), wanderPay: C(g, 'wanderPay') - (c0.wanderPay || 0), basic: C(g, 'basicServices') - c0.basicServices }; };
  const lo = offline(make(5)), hi = offline(make(1e5)), maxPrice = 2 * Math.max(...Object.values(PRODUCTS).map(p => p.price));
  const left = lo.g.state.stocks;
  assert.ok(Object.values(left).every(n => Number.isInteger(n) && n >= 0), 'stocks never go negative');
  assert.equal(lo.sold, lo.stock0 - Object.values(left).reduce((a, b) => a + b, 0), 'every paid service came out of the stock');
  assert.ok(lo.sold <= lo.stock0 && lo.income <= lo.sold * maxPrice, `service income is capped by the stock (${lo.sold} sold of ${lo.stock0}, ${lo.income} gold)`);
  assert.ok(hi.sold > 5 * lo.sold && hi.income > 5 * lo.income, `a full stock keeps selling (${hi.sold} vs ${lo.sold})`);
  assert.ok(lo.basic > hi.basic, 'hunters who could not buy used the free basic service');
  assert.ok(wallets(lo.g) > wallets(hi.g), 'hunters keep the gold they could not spend');
  // 守恆:池子(村莊＋獵人)只多了打怪金幣與流浪英雄付的錢;服務費是池子內部轉手
  assert.ok(Math.abs(lo.g.state.gold + wallets(lo.g) - (lo.m0 + lo.hunterGold + lo.wanderPay)) <= lo.g.state.hunters.length + 2, 'no gold from nothing');
  for (const x of [lo, hi]) assertFiniteEconomy(x.g.state);
}
{
  // 2026-11-18 同一個存檔:離線 1 小時 vs 線上掛機 1 小時(玩家不操作)→ 村莊金幣、服務收入同一個量級(以前離線村莊金幣是線上的 5 倍)
  //   擊倒/經驗/錢包:剛開局的獵人一小時從 Lv.7 升到 Lv.57、一路換更難的區(前 10 分鐘經驗速率只有之後的 1/3,擊倒速率是之後的 2 倍),
  //   4 分鐘的取樣線性外推只抓得到量級 → 只擋「差好幾倍」;中後期存檔(第 6/16 天)實測在 ±20% 內(docs/BALANCE.md「離線收益」)
  const base = createGame(); for (const h of base.state.hunters) h.huntRegion = 'meadow'; run(base, 30);
  const save = base.serialize(); for (const k of Object.keys(save.tradeRequests)) save.tradeRequests[k] = 0;
  const life = h => { let n = h.xp || 0; for (let l = 1; l < h.level; l++) n += Math.round((30 + l * 8) * 1.4); return n; };
  const pick = g => ({ gold: g.state.gold, svc: g.state.counts.serviceIncome, kills: g.state.totalKills, xp: g.state.hunters.reduce((n, h) => n + life(h), 0), wallets: g.state.hunters.reduce((n, h) => n + h.gold, 0) });
  const delta = (a, b) => Object.fromEntries(Object.keys(a).map(k => [k, b[k] - a[k]]));
  const on = createGame(save), on0 = pick(on); for (let t = 0; t < 3600; t += 5) on.simulate(5); const dOn = delta(on0, pick(on));
  const off = createGame(save), off0 = pick(off), snap = off.offlineSnapshot(); off.simulate(OFFLINE.sample); off.offlineFinish(snap, 3600); const dOff = delta(off0, pick(off));
  const ratio = k => dOff[k] / dOn[k], msg = k => `${k}: offline ${dOff[k]} vs online ${dOn[k]}`;
  assert.ok(dOn.gold > 0 && dOn.svc > 0, 'the online hour earns village gold');
  assert.ok(ratio('gold') >= 0.65 && ratio('gold') <= 1.25, msg('gold'));   // 2026-11-18 怪物量 ×2 後剛開局實測 0.69(改前 0.75,金額只有一兩千);第 6/16 天存檔 0.85–0.97
  assert.ok(ratio('svc') >= 0.75 && ratio('svc') <= 1.25, msg('svc'));
  assert.ok(ratio('wallets') >= 0.4 && ratio('wallets') <= 2, msg('wallets'));   // 2026-11-18 野外經驗 ×1.2 後剛開局升級更快、更早換到金幣多的區 → 開局取樣低估錢包(實測 0.46);第 6/16 天存檔 0.98–1.07
  assert.ok(ratio('xp') >= 1 / 3 && ratio('xp') <= 3, msg('xp'));
  assert.ok(ratio('kills') >= 1 / 3 && ratio('kills') <= 3, msg('kills'));
}
{
  // 地下城撤退;離線時自動續戰的小隊照實繼續打(不靠外推),摘要記樓層與流浪英雄擊倒
  const g = createGame(); g.construct('dungeon');
  const party = ['paladin', 'archer', 'priest'].map(c => g.state.hunters.find(h => h.classId === c));
  assert.equal(g.retreatDungeon().ok, false, 'nothing to retreat from');
  g.startDungeon(party.map(h => h.id)); run(g, 15);
  assert.equal(g.retreatDungeon().ok, true); assert.equal(g.state.dungeon.active, false); assert.equal(g.state.dungeon.phase, '撤退');
  assert.ok(party.every(h => h.task !== 'dungeon'), 'the party leaves the dungeon'); assert.equal(g.state.dungeon.cooldown, 10);
  const o = createGame(); o.construct('dungeon'); o.setDungeonAuto(true);
  const p2 = ['paladin', 'archer', 'priest'].map(c => o.state.hunters.find(h => h.classId === c));
  for (const h of p2) { h.attack = 300; h.maxHp = h.hp = 20000; }
  o.startDungeon(p2.map(h => h.id)); run(o, 10);
  const best0 = o.state.dungeon.bestFloor, snap = o.offlineSnapshot(); o.simulate(OFFLINE.sample); const sampledBest = o.state.dungeon.bestFloor;
  const sum = o.offlineFinish(snap, 3600);
  assert.ok(o.state.dungeon.bestFloor > sampledBest + 3, `the auto-continue party keeps climbing while offline (${sampledBest} → ${o.state.dungeon.bestFloor})`);
  assert.ok(sum.dungeon && sum.dungeon.to === o.state.dungeon.bestFloor && sum.dungeon.from === best0, 'the summary reports the floors climbed');
  assert.ok(Number.isInteger(sum.wanderKills) && sum.wanderKills >= 0); assertFiniteEconomy(o.state);
}
{
  // 魔物圖鑑:每區 3 隻都有名字;介紹最多 26 字、只寫存在的魔物
  for (const [rid, list] of Object.entries(REGION_MONSTERS)) { assert.equal(list.length, 3, `${rid} lists 3 monsters`); for (const m of list) assert.ok(MONSTER_NAME[m], `${m} has a name`); }
  const all = Object.values(REGION_MONSTERS).flat();
  for (const [m, line] of Object.entries(MONSTER_LORE)) { assert.ok(all.includes(m), `lore for a real monster (${m})`); assert.ok(typeof line === 'string' && line.length >= 6 && line.length <= 26, `lore line length 6-26 (${m}: ${line.length})`); }
}
// ── 動畫方向 = 4 象限(2026-11-15 使用者:「90度分界分四個象限，每個象限一個動畫方向」;src/dir4.js) ──
{
  assert.equal(QUADRANT_OFFSET_DEG, 0, 'quadrants centred on screen right/down/left/up, boundaries on the screen diagonals');
  assert.deepEqual(DIR4_CENTER_DEG, { right: 0, down: 90, left: 180, up: 270 });
  const at = deg => fromScreen(Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180));
  // 每個象限內(離邊界 > 3.1°)一律是那個方向,跟上一個方向無關
  for (let a = 0; a < 360; a += 0.5) {
    const off = ((a + 45) % 90) - 45; if (Math.abs(Math.abs(off) - 45) <= 3.1) continue;
    const want = ['right', 'down', 'left', 'up'][Math.round(a / 90) % 4], v = at(a);
    for (const prev of [null, 'right', 'down', 'left', 'up']) assert.equal(quantize4(v.x, v.z, prev), want, `${a}° (prev ${prev}) -> ${want}`);
    assert.ok(Math.abs(screenAngle(v.x, v.z) - a) < 1e-6 || Math.abs(Math.abs(screenAngle(v.x, v.z) - a) - 360) < 1e-6, 'screenAngle is the screen angle, not the world angle');
  }
  // 走路的遲滯:正斜走(45°)時維持上一個方向;超過邊界 FACING_HYSTERESIS_DEG 才換
  const H = FACING_HYSTERESIS_DEG; assert.ok(H >= 8 && H <= 12, `hysteresis ≈10° (${H})`);
  for (const [a, prev, want] of [[45, 'right', 'right'], [45, 'down', 'down'], [45 + H - 0.5, 'right', 'right'], [45 + H + 0.5, 'right', 'down'], [135, 'down', 'down'], [135, 'left', 'left'],
    [225, 'left', 'left'], [225, 'up', 'up'], [315, 'up', 'up'], [315, 'right', 'right'], [315 - H - 0.5, 'right', 'up'], [10, 'up', 'right']]) {
    const v = at(a); assert.equal(quantize4Stable(v.x, v.z, prev), want, `stable ${a}° prev ${prev} -> ${want}`);
  }
  // 正斜走一整段(角度在邊界兩側 ±(H-1)° 來回抖):方向一次都不換
  { let d = 'right', changes = 0; for (let i = 0; i < 200; i++) { const v = at(45 + Math.sin(i * 1.7) * (H - 1)); const n = quantize4Stable(v.x, v.z, d); if (n !== d) changes++; d = n; } assert.equal(changes, 0, 'walking almost exactly diagonally never flickers'); }
  // facingOk = check_facing 的判準:象限本身 OK、鄰近象限只在遲滯帶內 OK、對面/遠離的一律不 OK
  { const v = at(30); assert.ok(facingOk(v.x, v.z, 'right') && !facingOk(v.x, v.z, 'down') && !facingOk(v.x, v.z, 'left') && !facingOk(v.x, v.z, 'up')); }
  { const v = at(50); assert.ok(facingOk(v.x, v.z, 'right') && facingOk(v.x, v.z, 'down') && !facingOk(v.x, v.z, 'up')); }
  // 等角投影:世界 (+1,0)(往東)在畫面上是右下 26.6° → 右;世界 (0,+1) 在畫面上是左下 153.4° → 左;世界 (1,1) = 畫面正下
  assert.equal(quantize4(1, 0), 'right'); assert.equal(quantize4(0, 1), 'left'); assert.equal(quantize4(1, 1), 'down'); assert.equal(quantize4(-1, -1), 'up');
  // 舊存檔/舊名稱:4 個 vdir 名稱照舊有效(存的 facing 值不用遷移)
  assert.deepEqual(['side', 'down', 'sideLeft', 'up'].map(n => vdir4(0, 0, n)), ['side', 'down', 'sideLeft', 'up']);
}
// ── 魔物 4 方向(docs/DV2-ADOPTION-PLAN.md Phase 2.4):assets/monsters3 的 8 方向 sheet 只用 4 組列(原列 / Down / Up / Left),斜向列一律不會被選到 ──
{
  // 2026-12: assets/monsters3/ 移除（全數被 heroloom-monsters3 同名同 id 覆蓋，build 只取 heroloom 版）。
  const dir = new URL('./assets/heroloom-monsters3/', import.meta.url);
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  assert.ok(files.length >= 20, `monster sheets found (${files.length})`);
  const DIAG = /(UpRight|DownRight|UpLeft|DownLeft)$/;
  // 畫面上一整圈的移動方向 → 只會量化成 4 個 vdir
  const vdirs = new Set();
  for (let a = 0; a < 360; a += 1) { const v = fromScreen(Math.cos(a * Math.PI / 180), Math.sin(a * Math.PI / 180)); vdirs.add(vdir4(v.x, v.z, 'side')); vdirs.add(vdir4(v.x, v.z, 'up', true)); }
  assert.deepEqual([...vdirs].sort(), ['down', 'side', 'sideLeft', 'up'], 'facing quantizes to 4 directions only');
  let checked = 0;
  for (const f of files) {
    const m = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')).actions;
    for (const kind of ['idle', 'walk', 'attack']) {
      const rows = rows4(m, kind);
      for (const r of rows) { assert.ok(!DIAG.test(r), `${f} ${kind}: diagonal row ${r} is never picked`); assert.ok(m[r], `${f} ${kind}: row ${r} exists`); }
      assert.ok(rows.size <= 4, `${f} ${kind}: at most 4 rows (${[...rows].join(',')})`);
      for (const vdir of vdirs) {
        const act = kind + dirSuffix(m, kind, vdir), [row] = leftRow({ actions: m }, act, vdir === 'sideLeft' ? -1 : 1);
        if (vdir === 'down' && m[kind + 'Down']) assert.equal(act, kind + 'Down', `${f} ${kind} down → ${kind}Down`);
        if (vdir === 'up' && m[kind + 'Up']) assert.equal(act, kind + 'Up', `${f} ${kind} up → ${kind}Up`);
        if (vdir === 'sideLeft' && m[kind + 'Left'] && kind === 'attack') assert.equal(row, 'attackLeft', `${f} attack left uses the baked left row`);
        assert.ok(!DIAG.test(row), `${f} ${kind} ${vdir} → ${row}`); checked++;
      }
    }
  }
  assert.ok(checked > 200, `checked ${checked} monster row picks`);
}
// ── 騎乘(docs/PAPERDOLL.md §20,DV2 C1):h.mount 欄位、存檔遷移、setMount、騎乘走速、倒地自動下坐騎 ──
{
  // 新獵人沒有坐騎;存檔照帶;舊存檔(沒有 mount 欄位)→ null;不認得的值/boss/倒地 → null;存檔版本不變
  const g = createGame(), h = g.state.hunters[0];
  g.state.codex = { boar: 25, goat: 25, mole: 25, ram: 25, scorpion: 25, stag: 25 };
  assert.ok(g.state.hunters.every(x => x.mount === null), 'new hunters start unmounted');
  assert.equal(g.setMount('h-nope', 'boar').ok, false, 'unknown hunter');
  for (const bad of ['boss', 'dragon', 42, {}]) assert.equal(g.setMount(h.id, bad).ok, false, `not rideable: ${bad}`);
  assert.equal(h.mount, null, 'refused setMount leaves the hunter unmounted');
  const r = g.setMount(h.id, 'boar'); assert.ok(r.ok && r.mount === 'boar' && h.mount === 'boar', r.message);
  const save = g.serialize(); assert.equal(save.version, 4, 'save version is v4 (item gear); mount/gender stay additive');
  assert.equal(save.hunters.find(x => x.id === h.id).mount, 'boar', 'mount is saved');
  assert.equal(createGame(save).state.hunters.find(x => x.id === h.id).mount, 'boar', 'mount survives a reload');
  const old = JSON.parse(JSON.stringify(save)); for (const x of old.hunters) delete x.mount;
  assert.ok(createGame(old).state.hunters.every(x => x.mount === null), 'old save without mount → null');
  const v2 = JSON.parse(JSON.stringify(old)); v2.version = 2; for (const x of v2.hunters) { delete x.equipment.chest; x.equipment.armor = true; }
  assert.ok(createGame(v2).state.hunters.every(x => x.mount === null), 'v2 save → null');
  for (const bad of ['boss', 'dragon', 7, null, '']) { const b = JSON.parse(JSON.stringify(save)); b.hunters[0].mount = bad; assert.equal(createGame(b).state.hunters[0].mount, null, `bad saved mount ${JSON.stringify(bad)} → null`); }
  const ko = JSON.parse(JSON.stringify(save)), kh = ko.hunters.find(x => x.id === h.id); kh.hp = 0; kh.mount = 'boar';
  assert.equal(createGame(ko).state.hunters.find(x => x.id === h.id).mount, null, 'a knocked-out hunter loads unmounted');
  assert.ok(g.setMount(h.id, null).ok && h.mount === null, 'setMount(null) dismounts');
  // 倒地中不能騎;倒地(野外)一律下坐騎
  g.setMount(h.id, 'goat'); h.hp = 0; g.tick(0.1);
  assert.equal(h.mount, null, 'KO in the field dismounts'); assert.equal(g.setMount(h.id, 'goat').ok, false, 'cannot mount while down');
  // 地下城/競技場裡倒地也下坐騎
  const g2 = createGame(), d = g2.state.hunters[1]; g2.state.codex = { ram: 25 }; g2.setMount(d.id, 'ram'); d.task = 'dungeon'; d.hp = 0; g2.tick(0.1);
  assert.equal(d.mount, null, 'KO in the dungeon dismounts');
}
// ── 性別(docs/DV2-PHASE6.md G6;2026-11-15 跟名字走):h.gender 欄位、存檔遷移(加法欄位,版本不變,同 h.mount);
//    名字在 NAME_GENDER 裡 → 名字決定(新獵人、流浪英雄、讀檔都一樣,名字優先);自訂名 → 新的用 id 雜湊、讀檔用存檔值。不擲骰。
{
  const all = Object.keys(NAME_GENDER);
  assert.equal(all.length, 32, 'every name in NAMES has a gender');
  assert.equal(all.filter(n => NAME_GENDER[n] === 'm').length, 16); assert.equal(all.filter(n => NAME_GENDER[n] === 'f').length, 16);
  for (const [n, g] of [['艾登', 'm'], ['莉雅', 'f'], ['伊諾', 'm'], ['阿斯特', 'm'], ['菲歐', 'f'], ['芙蕾雅', 'f'], ['亞倫', 'm'], ['索菲', 'f']]) assert.equal(nameGender(n), g, n);
  assert.equal(nameGender('某人'), null); assert.equal(nameGender(undefined), null); assert.equal(nameGender('toString'), null);
  const g = createGame();
  assert.ok(g.state.hunters.every(x => GENDERS.includes(x.gender)), 'new hunters have m/f');
  assert.ok(g.state.hunters.every(x => x.gender === nameGender(x.name)), 'new hunter gender follows the name');
  assert.ok(g.state.wanderers.length && g.state.wanderers.every(w => w.gender === (nameGender(w.name) ?? hunterGender(w.id))), 'wanderers too');
  assert.equal(hunterGender('h7'), hunterGender('h7')); assert.ok(GENDERS.includes(hunterGender(undefined)));
  const ids = Array.from({ length: 64 }, (_, i) => 'h' + i), fem = ids.filter(i => hunterGender(i) === 'f').length;
  assert.ok(fem > 16 && fem < 48, `id hash (custom names) is roughly half female (${fem}/64)`);
  // the RNG stream is untouched: two fresh games with the same seed stay identical after a run (gender adds no random() call)
  const a = createGame(), b = createGame(); for (let i = 0; i < 60; i++) { a.tick(0.25); b.tick(0.25); }
  assert.deepEqual(a.serialize().hunters.map(x => [x.x, x.z, x.hp]), b.serialize().hunters.map(x => [x.x, x.z, x.hp]));
  // custom name: the saved value survives
  const h = g.state.hunters[0]; h.name = '測試者'; h.gender = 'f';
  const save = g.serialize(); assert.equal(save.version, 4, 'save version is v4 (item gear); mount/gender stay additive');
  assert.equal(save.hunters[0].gender, 'f', 'gender is saved');
  assert.equal(createGame(save).state.hunters[0].gender, 'f', 'custom-name gender survives a reload');
  // known name: the name wins over a wrong saved value (old id-hash genders are corrected on load)
  const wrong = JSON.parse(JSON.stringify(save)); wrong.hunters[1].gender = NAME_GENDER[wrong.hunters[1].name] === 'f' ? 'm' : 'f';
  assert.equal(createGame(wrong).state.hunters[1].gender, nameGender(wrong.hunters[1].name), 'name wins on load');
  const old = JSON.parse(JSON.stringify(save)); for (const x of old.hunters) delete x.gender;
  const oldBack = createGame(old).state.hunters;
  assert.equal(oldBack[0].gender, 'm', 'old save, custom name, no gender → m');
  assert.ok(oldBack.slice(1).every(x => x.gender === nameGender(x.name)), 'old save without gender → gender from the name');
  const v2 = JSON.parse(JSON.stringify(old)); v2.version = 2; for (const x of v2.hunters) { delete x.equipment.chest; x.equipment.armor = true; }
  assert.ok(createGame(v2).state.hunters.every(x => x.gender === (nameGender(x.name) ?? 'm')), 'v2 save → name / m');
  for (const bad of ['F', 'x', 1, null, {}, '']) { const b2 = JSON.parse(JSON.stringify(save)); b2.hunters[0].gender = bad; assert.equal(createGame(b2).state.hunters[0].gender, 'm', `bad saved gender ${JSON.stringify(bad)} → m`); }
  // wanderers: saved without gender → name; custom name keeps its saved value
  const ws = g.serialize(); for (const w of ws.wanderers) delete w.gender; ws.wanderers[0].name = '旅途客'; ws.wanderers[0].gender = 'f';
  const wb = createGame(ws).state.wanderers;
  assert.equal(wb[0].gender, 'f', 'wanderer custom name keeps saved gender');
  assert.ok(wb.slice(1).every(w => w.gender === (nameGender(w.name) ?? hunterGender(w.id))), 'wanderer gender from name on load');
}
// 2026-11-14 修:lastTownVisit 曾被寫進 h.mount 那行的註解裡,讀檔時沒還原(Phase 5.1 引入)。現在照存檔值還原(有夾範圍)。2026-11-18 修煉沒有冷卻了,舊存檔留下的冷卻值不再擋修煉。
{
  const g = createGame(); g.state.time = 500; const h = g.state.hunters[0]; h.lastTownVisit = 321;
  const back = createGame(g.serialize()).state.hunters[0];
  assert.equal(back.lastTownVisit, 321, 'lastTownVisit restored from the save');
  const bad = g.serialize(); bad.hunters[0].trainCooldown = 99; bad.hunters[0].lastTownVisit = -5;
  const bb = createGame(bad).state.hunters[0]; assert.equal(bb.lastTownVisit, 0, 'clamped');
  const old = createGame(bad); old.state.buildings.training = 1; old.state.hunters[0].gold = 9999; assert.equal(old.train(old.state.hunters[0].id).ok, true, 'a cooldown left in an old save does not block training');
}
{
  // 騎乘走速 = 職業走速 × MOUNT_SPEED_MULT(手動操控:同一個種子、同一段輸入,騎著的走得遠 1.3 倍)
  const dist = mount => {
    const g = createGame(), h = isolate(g); g.state.codex = { boar: 25, goat: 25, mole: 25, ram: 25, scorpion: 25, stag: 25 }; if (mount) assert.ok(g.setMount(h.id, mount).ok);
    g.pilotStart(h.id); g.state.pilot.readyAt = 0; g.state.pilot.lockUntil = 0;
    const x0 = h.x, z0 = h.z; let best = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {   // 挑一個不撞牆的方向:第一個 0.3 秒內有前進的
      h.x = x0; h.z = z0; g.pilotInput(dx, dz); for (let i = 0; i < 3; i++) g.tick(0.1);
      const m = Math.hypot(h.x - x0, h.z - z0); if (m > best) best = m;
    }
    return best;
  };
  const base = dist(null), rode = dist('boar');
  assert.ok(base > 0.2, `pilot moves (${base.toFixed(3)})`);
  assert.ok(Math.abs(rode / base - MOUNT_SPEED_MULT) < 0.02, `mounted pilot speed ×${MOUNT_SPEED_MULT} (${(rode / base).toFixed(3)})`);
  assert.equal(MOUNT_SPEED_MULT, 1.3, 'documented constant (docs/PAPERDOLL.md §20)');
  assert.ok(isRideable('boar') && !isRideable('boss') && !isRideable('wolfman') && Object.keys(ENEMIES).filter(isRideable).length === 6);
}
// ── 裝備物品化併入 5024(2026-11-16,存檔 v4):鐵匠鋪七格 → 物品實例、v2/v3 遷移數值不變、初始套裝不灌水、存讀檔往返 ──
{
  // v3 公式(a8919b0 的 updateStats):六格布林值查 RECIPES、武器 +7,強化只在有武器時生效
  const R = Object.fromEntries(RECIPES.map(r => [r.id, r])), RAR = Object.fromEntries(RARITIES.map(r => [r.id, r.mult]));
  const v3Stats = (h, eqb) => {
    const c = CLASSES.find(x => x.id === h.classId), rar = RAR[h.rarity], reb = 1 + h.rebirths * 0.35;
    const aw = CLASS_ARMOR_WEIGHT[h.classId] || { hp: 1, def: 1 };
    let armorHp = 0, armorDef = 0; for (const s of GEAR_SLOTS) if (eqb[s]) { armorHp += R[s].hp; armorDef += R[s].def; }
    const wRec = eqb.weapon ? gearAt(wRecipe(h.classId), 1) : null;
    const wAtk = wRec ? wRec.bonus : 0, wDef = wRec?.subStats?.def || 0, hpPct = wRec?.subStats?.hpPct || 0;
    const wl = eqb.weapon ? h.weaponLevel : 0;
    return { maxHp: Math.round((c.hp + Math.round(armorHp * aw.hp)) * (1 + (h.level - 1) * 0.075) * rar * reb * (1 + hpPct) * (h.trait === 'stout' ? 1.15 : 1)),
      attack: Math.round((c.attack + wAtk) * (1 + (h.level - 1) * 0.065) * rar * reb * (1 + h.skillLevel * 0.1) * (1 + wl * 0.05) * (h.trait === 'brave' ? 1.1 : 1)),
      defense: Math.round((c.defense + Math.round(armorDef * aw.def) + wDef) * (1 + (h.level - 1) * 0.025 + h.rebirths * 0.15)) };
  };
  const pick = h => ({ maxHp: h.maxHp, attack: h.attack, defense: h.defense });
  const none = Object.fromEntries(EQUIP_SLOTS.map(s => [s, false]));
  // 鐵匠鋪升級件數值 = RECIPES(單一來源)
  for (const r of RECIPES) { const it = EQUIPMENT[recipeItemId(r)]; assert.ok(it && it.slot === r.type && it.tier === 'craft', `craft_${r.id} exists`);
    const g1 = gearAt(r.id, 1);
    assert.deepEqual(it.stats, r.type === 'weapon' ? { atk: r.bonus, hp: 0, def: 0, ...(g1.subStats || {}) } : { atk: 0, hp: r.hp, def: r.def }, `craft_${r.id} stats = recipe`); }
  // 開局:每位獵人穿職業初始七件套,數值 = v3 沒裝備
  const g = createGame();
  for (const h of g.state.hunters) {
    assert.ok(EQUIP_SLOTS.every(s => h.gear[s] && h.gear[s].itemId === CLASS_STARTER[h.classId][s]), `${h.classId} wears its starter set`);
    assert.deepEqual(pick(h), v3Stats(h, none), `${h.classId} opening stats equal v3 no-gear stats`);
  }
  for (const w of g.state.wanderers) assert.deepEqual(pick(w), v3Stats(w, none), `wanderer ${w.classId} opening stats unchanged`);
  // 七份配方全做 → 獵人回村逐格買下 → 身上七件 craft_*,初始件進倉庫,庫存歸零,uid 不重複
  const f = createGame(), buyer = isolate(f), forge = BUILDINGS.find(b => b.id === 'forge'); f.state.time = 100; f.state.autoJunk = 'off'; Object.assign(buyer, doorStand(forge, forge)); buyer.gold = 2000;
  for (const r of RECIPES) assert.equal(f.craftEquipment(r.id).ok, true, `craft ${r.id}`);
  assert.ok(RECIPES.every(r => f.state.gearStock[r.id][1] === 1));
  run(f, 5, true);
  const craftOf = (s, c) => s === 'weapon' ? craftWeaponFor(c) : 'craft_' + s, stockKey = (s, c) => s === 'weapon' ? wRecipe(c) : s;
  for (const s of EQUIP_SLOTS) { assert.equal(buyer.gear[s].itemId, craftOf(s, buyer.classId), `bought craft ${s}`); assert.equal(buyer.equipment[s], true); assert.equal(f.state.gearStock[stockKey(s, buyer.classId)][1], 0); }
  assert.deepEqual(f.state.gearStorage.map(x => x.itemId).sort(), Object.values(CLASS_STARTER[buyer.classId]).sort(), 'replaced starter pieces go to the warehouse');
  assert.deepEqual(pick(buyer), v3Stats(buyer, Object.fromEntries(EQUIP_SLOTS.map(s => [s, true]))), 'full craft set = v3 full-gear stats');
  run(f, 5, true); assert.equal(f.state.counts.gearSold, EQUIP_SLOTS.length, 'no double purchase once every slot is craft');
  // 存讀檔往返:物品、倉庫、數值不變,沒有 NaN,uid 唯一
  buyer.weaponLevel = 4; f.unequipGear(buyer.id, 'gloves');
  const save1 = JSON.parse(JSON.stringify(f.serialize())); assert.equal(save1.version, 4);
  const f2 = createGame(save1), b2 = f2.state.hunters.find(h => h.id === buyer.id);
  assert.deepEqual(EQUIP_SLOTS.map(s => b2.gear[s]?.itemId ?? null), EQUIP_SLOTS.map(s => buyer.gear[s]?.itemId ?? null), 'gear survives reload');
  assert.deepEqual(f2.state.gearStorage.map(x => x.itemId), f.state.gearStorage.map(x => x.itemId), 'warehouse survives reload');
  assert.deepEqual(pick(b2), pick(buyer), 'stats survive reload'); assert.equal(b2.weaponLevel, 4);
  const save2 = f2.serialize();
  for (const a of [...save2.hunters, ...save2.wanderers]) for (const k of ['hp', 'maxHp', 'attack', 'defense', 'x', 'z', 'gold', 'weaponLevel']) assert.ok(Number.isFinite(a[k]), `${a.id}.${k} finite after round trip`);
  const uids = [...f2.state.hunters, ...f2.state.wanderers].flatMap(a => EQUIP_SLOTS.map(s => a.gear[s]?.uid).filter(Boolean)).concat(f2.state.gearStorage.map(x => x.uid));
  assert.equal(new Set(uids).size, uids.length, 'gear uids unique across hunters, wanderers and warehouse');
  assert.ok(f2.state.gearSeq >= uids.length);
  // 強化:初始武器不能強化;脫下精鐵武器後強化倍率不生效,穿回來恢復
  f2.state.buildings.enhancement = 1; f2.state.gold = 1e5; f2.state.ore = 1e4;
  g.state.buildings.enhancement = 1; g.state.gold = 1e5; g.state.ore = 1e4; assert.equal(g.enhance(g.state.hunters[0].id).ok, false, 'starter weapon cannot be enhanced');
  const atk4 = b2.attack; f2.unequipGear(b2.id, 'weapon'); assert.ok(b2.attack < atk4 && b2.weaponLevel === 4);
  assert.ok(f2.equipFromStorage(b2.id, f2.state.gearStorage.at(-1).uid).ok); assert.equal(b2.attack, atk4, 'enhancement returns with the craft weapon');
  // v2 存檔(weapon/armor 布林):armor → 六件防具 craft,weapon → craft_weapon;數值 = v3 遷移後的數值
  const asOld = (s, v) => { s.version = v; for (const x of [...s.hunters, ...(s.wanderers || [])]) delete x.gear; delete s.gearStorage; delete s.gearSeq; return s; };
  const v2 = asOld(createGame().serialize(), 2);
  v2.hunters.forEach((h, i) => { h.equipment = i === 0 ? { weapon: true, armor: true } : i === 1 ? { weapon: false, armor: true } : i === 2 ? { weapon: true, armor: false } : { weapon: false, armor: false }; h.weaponLevel = i === 0 ? 3 : 0; });
  v2.wanderers[0].equipment = { weapon: true, armor: true }; v2.gearStock = { weapon: 2, armor: 3 };
  const l2 = createGame(v2);
  l2.state.hunters.forEach((h, i) => {
    const eqb = Object.fromEntries(EQUIP_SLOTS.map(s => [s, s === 'weapon' ? i === 0 || i === 2 : i <= 1]));
    for (const s of EQUIP_SLOTS) assert.equal(h.gear[s].itemId, eqb[s] ? craftOf(s, h.classId) : CLASS_STARTER[h.classId][s], `v2 hunter ${i} ${s}`);
    assert.deepEqual(pick(h), v3Stats(h, eqb), `v2 hunter ${i} stats equal the v3 migration`);
  });
  assert.equal(l2.state.hunters[0].weaponLevel, 3);
  const w0 = l2.state.wanderers[0]; assert.ok(EQUIP_SLOTS.every(s => w0.gear[s].itemId === craftOf(s, w0.classId)), 'v2 wanderer armor/weapon → craft items (weapon = the class type)');
  assert.deepEqual(Object.fromEntries(EQUIP_SLOTS.map(s => [s, l2.state.gearStock[stockKey(s, 'berserker')][1]])), { weapon: 2, helm: 0, chest: 3, belt: 0, legs: 0, boots: 0, gloves: 0 }, 'v2 stock: armor → chest, weapon → 長劍 (tier Ⅰ)');
  assert.deepEqual(l2.state.gearStorage, [], 'v2 save starts with an empty warehouse');
  // v3 存檔(六格布林 + 每格庫存)
  const v3 = asOld(createGame().serialize(), 3);
  const mix = { weapon: true, helm: true, chest: false, belt: true, legs: false, boots: false, gloves: true };
  v3.hunters[0].equipment = { ...mix }; v3.hunters[0].weaponLevel = 2; v3.hunters[1].equipment = { ...none }; v3.hunters[1].weaponLevel = 5;
  v3.wanderers[1].equipment = { ...none, chest: true }; v3.gearStock = { weapon: 1, helm: 2, chest: 3, belt: 4, legs: 5, boots: 6, gloves: 7 };
  const l3 = createGame(v3), h30 = l3.state.hunters[0], h31 = l3.state.hunters[1];
  for (const s of EQUIP_SLOTS) assert.equal(h30.gear[s].itemId, mix[s] ? craftOf(s, h30.classId) : CLASS_STARTER[h30.classId][s], `v3 ${s}`);
  assert.deepEqual(h30.equipment, mix); assert.deepEqual(pick(h30), v3Stats(h30, mix), 'v3 mixed slots: stats unchanged');
  assert.equal(h31.weaponLevel, 0, 'v3: no weapon → weaponLevel 0 (as before)'); assert.deepEqual(pick(h31), v3Stats(h31, none));
  assert.equal(l3.state.wanderers[1].gear.chest.itemId, 'craft_chest', 'v3 wanderer chest → craft_chest');
  assert.deepEqual(Object.fromEntries(EQUIP_SLOTS.map(s => [s, l3.state.gearStock[stockKey(s, 'berserker')][1]])), v3.gearStock, 'v3 per-slot stock kept (tier Ⅰ; weapon → 長劍)');
  // v1 / 未知版本照舊拒絕
  for (const v of [1, 5, '4', undefined]) { const bad = createGame().serialize(); bad.version = v; bad.gold = 7; assert.equal(createGame(bad).state.gold, 1500, `version ${String(v)} rejected`); }
}
// 2026-11-16 倉庫一鍵整理:只賣／分解「鍛造裝備且階級低於鐵匠鋪目前最高階」,其他(目前最高階、非鍛造掉落)都保留
{
  const g = createGame(), s = g.state; s.buildings.forge = 3;
  s.gearStorage = [{ uid: 'b1', itemId: 'craft_chest', grade: 1 }, { uid: 'b2', itemId: 'craft_helm', grade: 2 }, { uid: 'b3', itemId: 'craft_sword', grade: 3 }, { uid: 'b5', itemId: 'archer_bow' }];
  const pre = g.bulkStoredGear('sell', true);
  assert.equal(pre.count, 3, 'tier 1, tier 2 and the starter bow are old gear'); assert.ok(pre.gold > 0); assert.equal(s.gearStorage.length, 4, 'dry run changes nothing');
  const gold0 = s.gold, r = g.bulkStoredGear('sell');
  assert.equal(r.ok, true); assert.equal(s.gold, gold0 + pre.gold); assert.deepEqual(s.gearStorage.map(x => x.uid), ['b3'], 'current-tier gear is kept');
  assert.equal(g.bulkStoredGear('sell').ok, false, 'nothing left to sell');
  s.gearStorage = [{ uid: 'c1', itemId: 'craft_chest', grade: 2 }]; const pv = g.bulkStoredGear('salvage', true), before = { ...Object.fromEntries(Object.keys(pv.mats).map(k => [k, s[k]])) };
  assert.equal(g.bulkStoredGear('salvage').ok, true); for (const [k, n] of Object.entries(pv.mats)) assert.equal(s[k], before[k] + n); assert.equal(s.gearStorage.length, 0);
}
// 2026-11-16 定案:難度越高,野外材料掉落越多(初級不變);金幣本來就隨難度提高
{
  const g = createGame(), s = g.state;
  s.difficulty = 0; assert.equal(g.dropAmount(3), 3, 'easy difficulty keeps drops unchanged'); assert.equal(g.dropAmount(1), 1);
  s.difficulty = 2; assert.equal(g.dropAmount(3), Math.round(3 * 1.9), 'hard: x1.9');
  s.difficulty = 4; assert.equal(g.dropAmount(3), 12, 'nightmare: x4');
}
// 2026-11-16 競技場推薦隊伍:挑每秒傷害(攻擊 ÷ 出手間隔)最高、生命 ≥35% 的三人;唯讀
{
  const g = createGame(), s = g.state, hs = s.hunters;
  hs.forEach((h, i) => { h.attack = 10 + i * 5; h.hp = h.maxHp; });
  const weak = hs[hs.length - 1]; weak.hp = Math.floor(weak.maxHp * 0.2);   // 攻擊最高但生命 20%:不能上場
  const before = JSON.stringify(g.serialize()), r = g.recommendArenaParty();
  assert.equal(r.ok, true); assert.equal(r.ids.length, 3); assert.ok(!r.ids.includes(weak.id), 'low-HP hunter is skipped');
  const iv = h => (h.classId === 'sorcerer' ? 1.6 : h.classId === 'priest' ? 1.4 : 1.1) * (h.trait === 'swift' ? 0.9 : 1);
  const best = hs.filter(h => h !== weak).sort((a, b) => b.attack / iv(b) - a.attack / iv(a)).slice(0, 3).map(h => h.id).sort();
  assert.deepEqual([...r.ids].sort(), best, 'top 3 by damage per second');
  assert.equal(JSON.stringify(g.serialize()), before, 'recommendation is read-only');
}
// 2026-11-18 送別獵人:名額滿時騰出位置;裝備回倉庫;拒絕條件;清掉所有指向他的 id;存讀檔
{
  const g = createGame(), s = g.state;
  s.gold = 1e6; s.capacity = s.hunters.length;   // 名額已滿
  const cand = s.wanderers[0]; cand.affinity = 100;
  assert.equal(g.recruit(cand.id).ok, false, 'full roster refuses recruit'); assert.equal(g.recruitQuote(cand.id).why, '名額已滿');
  const h = s.hunters[1], id = h.id, n0 = s.hunters.length;
  // 穿一件第 3 階鐵匠鋪胸甲(升級件帶 grade),確認物品實例原封不動回倉庫
  s.gearStorage.push({ uid: 'gX1', itemId: 'craft_chest', grade: 3 }); assert.equal(g.equipFromStorage(id, 'gX1').ok, true);
  const worn = EQUIP_SLOTS.map(slot => h.gear[slot]).filter(Boolean), storage0 = s.gearStorage.length;
  assert.ok(worn.length >= 1 && worn.some(i => i.uid === 'gX1'));
  // 把他塞進各種名單:地下城/競技場待選名單、派遣隊伍、手動操控、魔物近身名額、飛行中的箭
  s.dungeon.hunterIds = [id, s.hunters[2].id]; s.arena.hunterIds = [s.hunters[3].id, id];
  assert.equal(g.setDispatchTeam(0, { ids: [id, s.hunters[0].id] }).ok, true);
  s.pilot = { id, dx: 0, dz: 0, atk: false, readyAt: 0, lockUntil: 0, faceX: 1, faceZ: 0 };
  if (s.enemies[0]) { s.enemies[0].slotFor = id; s.enemies[0].engaged = true; }
  s.shots = [{ x: 0, z: 0, dx: 1, dz: 0, left: 3, ownerId: id, dmg: 5, hit: [] }, { x: 0, z: 0, dx: 1, dz: 0, left: 3, ownerId: s.hunters[0].id, dmg: 5, hit: [] }];
  const goldBefore = s.gold, r = g.dismissHunter(id);
  assert.equal(r.ok, true, r.message);
  assert.equal(s.hunters.length, n0 - 1); assert.ok(!s.hunters.some(x => x.id === id));
  assert.equal(s.gold, goldBefore, 'no village gold refund or cost');
  assert.equal(s.gearStorage.length, storage0 + worn.length, 'every equipped item goes back to storage');
  for (const inst of worn) assert.ok(s.gearStorage.includes(inst), `item ${inst.itemId} kept as the same instance`);
  assert.equal(s.gearStorage.find(i => i.uid === 'gX1')?.grade, 3, 'upgrade grade survives');
  assert.ok(!s.dungeon.hunterIds.includes(id) && s.dungeon.hunterIds.length === 1);
  assert.ok(!s.arena.hunterIds.includes(id) && s.arena.hunterIds.length === 1);
  assert.ok(s.dispatchTeams.every(t => !t.ids.includes(id)) && s.dispatchTeams[0].ids.length === 1);
  assert.equal(s.pilot, null); assert.ok(s.enemies.every(e => e.slotFor !== id));
  assert.ok(s.shots.every(x => x.ownerId !== id) && s.shots.length === 1);
  assert.ok(s.log[0].text.includes(`「${h.name}」離開了村莊`));
  // 騰出的名額可以招募
  assert.equal(g.recruit(cand.id).ok, true, 'freed slot lets a wanderer join');
  assert.equal(g.dismissHunter(id).ok, false, 'unknown id refused');
  run(g, 5, false, assertFiniteEconomy);   // 送別後繼續跑不會壞
  // 存讀檔:人數、倉庫物品(uid 會重新配號,所以比 itemId/grade)、隊伍名單都一致
  const save = g.serialize(), re = createGame(save), rs = re.state;
  assert.equal(rs.hunters.length, s.hunters.length); assert.ok(!rs.hunters.some(x => x.id === id));
  const key = list => list.map(i => `${i.itemId}:${i.grade || 1}`).sort();
  assert.deepEqual(key(rs.gearStorage), key(s.gearStorage), 'storage round-trips');
  assert.deepEqual(rs.dispatchTeams.map(t => t.ids), s.dispatchTeams.map(t => t.ids));
  run(re, 3, false, assertFiniteEconomy);
}
{
  // 拒絕:地下城小隊、倒下、少於 3 人、轉世數低於難度門檻
  const g = createGame(), s = g.state; s.buildings.dungeon = 1;
  for (const h of s.hunters) h.hp = h.maxHp;
  const party = s.hunters.slice(0, 3).map(h => h.id);
  assert.equal(g.startDungeon(party).ok, true);
  const n0 = s.hunters.length;
  assert.equal(g.dismissHunter(party[0]).ok, false, 'dungeon party member refused');
  assert.equal(g.dismissCheck(party[0]).ok, false);
  const down = s.hunters[4]; down.hp = 0; down.task = 'revive';
  assert.equal(g.dismissHunter(down.id).ok, false, 'downed hunter refused');
  assert.equal(s.hunters.length, n0, 'refusals change nothing');
  const g2 = createGame(), s2 = g2.state; s2.hunters = s2.hunters.slice(0, 3);
  assert.equal(g2.dismissHunter(s2.hunters[0].id).ok, false, 'never below 3 hunters');
  assert.equal(s2.hunters.length, 3);
  const g3 = createGame(), s3 = g3.state; s3.hunters[0].rebirths = 3; s3.difficulty = 2;   // 困難要 3 次轉世
  const c3 = g3.dismissCheck(s3.hunters[0].id); assert.equal(c3.ok, false); assert.match(c3.why, /難度/);
  assert.equal(g3.dismissCheck(s3.hunters[1].id).ok, true, 'other hunters still dismissable');
  assert.equal(g3.dismissHunter(s3.hunters[1].id).ok, true);
  assert.equal(createGame(g3.serialize()).state.difficulty, 2, 'difficulty survives save/load after dismissal');
}
// 2026-11-18 首領獎勵跟召喚地危險度走(生命本來就乘 region.risk)
{
  const g = createGame(); g.state.region = 'meadow'; const a = g.bossPreview(); g.state.region = 'mountain'; const b = g.bossPreview();
  assert.equal(a.risk, 1); assert.equal(a.gems, 5); assert.equal(a.hp, ENEMIES.boss.hp);
  assert.ok(b.risk > 1 && b.hp > a.hp && b.gold > a.gold && b.gems >= a.gems && b.drops.ore > a.drops.ore, 'riskier region → stronger boss and bigger reward');
  for (const h of g.state.hunters) { h.attack = 5000; h.maxHp = h.hp = 50000; }
  assert.equal(g.exploreRegion('mountain').ok, true); const gems0 = g.state.gems;
  assert.equal(g.expedition().ok, true); run(g, 200, false, () => {});
  assert.ok(g.state.bossKills >= 1, 'boss defeated in mountain'); assert.equal(g.state.gems - gems0, b.gems * g.state.bossKills, 'village gems match the preview');
}
{ // 2026-11-24 B4:競技場勝算跟實戰跑同一支 arenaFight(技能、狀態、聖盾減傷、出手時序)→ 預估 ≈ 實戰;同一局面同一個數字;生命變了就重算
  const make = (cls = ['paladin', 'berserker', 'priest']) => { const g0 = createGame(), s0 = g0.state; s0.buildings.training = 1; s0.hunters = cls.map(c => s0.hunters.find(h => h.classId === c)); s0.wanderers = [];
    for (const h of s0.hunters) Object.assign(h, { level: 100, skillLevel: 5, rebirths: 1, rarity: 'rare', trait: 'none', xp: 0 });
    const g = createGame(JSON.parse(JSON.stringify(g0.serialize()))); g.state.wanderers = []; g.state.buildings.training = 1;
    for (const h of g.state.hunters) { h.hp = h.maxHp; h.statuses = {}; h.buffs = {}; h.skillCds = [0, 0, 0, 0]; h.skillCd = 0; h._skillCdShadow = 0; } return g; };
  const reset = (g, w, seed) => { const s = g.state; s.seed = seed >>> 0; s.enemies = []; s.expedition.active = false; Object.assign(s.arena, { wins: w, cooldown: 0, active: false, phase: '待命' });
    for (const h of s.hunters) Object.assign(h, { hp: h.maxHp, task: null, route: [], attackTimer: 0, statuses: {}, buffs: {}, skillCds: [0, 0, 0, 0], skillCd: 0, _skillCdShadow: 0 }); };
  const g = make(), s = g.state, ids = s.hunters.map(h => h.id);
  let W = 31; while (W < 90) { reset(g, W, 1); const pw = g.arenaOdds(ids).win; if (pw > 15 && pw < 85) break; W++; }
  reset(g, W, 1);
  const before = JSON.stringify(g.serialize()), o = g.arenaOdds(ids);
  assert.equal(JSON.stringify(g.serialize()), before, 'arenaOdds does not touch the game state or the game RNG');
  assert.deepEqual(g.arenaOdds(ids), o, 'same state → same number (cached)'); const g2 = make(); reset(g2, W, 99); assert.deepEqual(g2.arenaOdds(g2.state.hunters.map(h => h.id)), o, 'deterministic across games, independent of the game seed');
  assert.ok(o.win > 10 && o.win < 90, `a contested match (${o.win}%)`);
  let won = 0; const N = 24;
  for (let k = 0; k < N; k++) { reset(g, W, 1000 + k * 7919); assert.equal(g.startArena(ids).ok, true); for (let i = 0; i < 4000 && s.arena.active; i++) { s.enemies = []; g.tick(0.1); } if (s.arena.wins > W) won++; }
  const act = Math.round(won / N * 100); assert.ok(Math.abs(act - o.win) <= 25, `prediction ${o.win}% ≈ actual ${act}% (${won}/${N})`);
  // 跟以前「不算技能」的預估相比:技能隊在打得贏的勝場不會被估成 0%
  reset(g, W - 4, 1); assert.ok(g.arenaOdds(ids).win >= 90, `skills/shields count (w=${W - 4}: ${g.arenaOdds(ids).win}%)`);
  // 從開打時的生命起算、生命變了就重算(B4:以前停在開面板那一刻)
  reset(g, W, 1); const full = g.arenaOdds(ids).win; for (const h of s.hunters) h.hp = Math.round(h.maxHp * 0.4); const hurt = g.arenaOdds(ids).win;
  assert.ok(hurt < full, `lower HP → lower odds (${full}% → ${hurt}%)`);
  // 限時從開打起算(集結的走路時間不算):轉入「對戰中」時 time 歸零
  reset(g, 0, 1); assert.equal(g.startArena(ids).ok, true); for (let i = 0; i < 2000 && s.arena.phase === '集結中'; i++) g.tick(0.1);
  assert.equal(s.arena.phase, '對戰中'); assert.ok(s.arena.time < 0.2, `fight clock starts at 0 (${s.arena.time})`);
}
{ // 2026-11-24:競技場／地下城裡被持續傷害打倒 = 一般倒下(不記死亡、不扣心情、不送復活聖所)
  const poison = () => ({ poisoned: { left: 5, stacks: 1, atk: 10, srcId: null, tick: 0.95, stamp: 0 } });
  { const g = createGame(), s = g.state; g.construct('training'); s.difficulty = 1; assert.equal(g.startArena().ok, true); const party = s.hunters.filter(h => s.arena.hunterIds.includes(h.id));
    for (const h of party) h.route = []; g.tick(0.1); g.tick(0.1); assert.equal(s.arena.phase, '對戰中');
    const v = party[0], deaths0 = s.counts.deaths, mood0 = v.mood; v.hp = 1; v.statuses = poison(); g.tick(0.1);
    assert.equal(v.hp, 0, 'the DoT knocks the hunter down'); assert.equal(v.status, '模擬對戰倒下'); assert.equal(v.task, 'arena');
    assert.equal(s.counts.deaths, deaths0, 'arena DoT KO is not a death'); assert.ok(v.mood >= mood0 - 1, 'no −12 mood');
    assert.ok(!s.log.some(l => l.text.includes(v.name) && l.text.includes('送回復活聖所')), 'not sent to the sanctuary');
    for (let i = 0; i < 1500 && s.arena.active; i++) { s.enemies = []; g.tick(0.1); } assert.equal(v.hp, v.maxHp, 'back at full HP after the match like any arena KO'); assert.equal(s.counts.deaths, deaths0); }
  { const g = createGame(), s = g.state; g.construct('dungeon'); s.difficulty = 1; const party = ['paladin', 'archer', 'priest'].map(c => s.hunters.find(h => h.classId === c));
    assert.equal(g.startDungeon(party.map(h => h.id), 1).ok, true); for (const h of party) h.route = []; g.tick(0.1); assert.equal(s.dungeon.phase, '戰鬥中');
    const v = party[1], deaths0 = s.counts.deaths, mood0 = v.mood; v.hp = 1; v.statuses = poison(); g.tick(0.1);
    assert.equal(v.hp, 0); assert.equal(v.status, '地下城倒下'); assert.equal(s.counts.deaths, deaths0, 'dungeon DoT KO is not a death'); assert.ok(v.mood >= mood0 - 1);
    assert.equal(g.retreatDungeon().ok, true); assert.equal(v.task, 'revive', 'endDungeon sends the downed member to revive like any dungeon KO');
    run(g, 12, true); assert.ok(v.hp > 0, 'revived'); assert.equal(s.counts.deaths, deaths0, 'still no death recorded'); }
  // 野外照舊是真的死亡
  { const g = createGame(), s = g.state, h = isolate(g); s.difficulty = 1; const deaths0 = s.counts.deaths; h.hp = 1; h.statuses = poison(); g.tick(0.1);
    assert.equal(s.counts.deaths, deaths0 + 1, 'a field DoT KO is still a death'); }
}
{ // 2026-11-24 B10:委託進度每 0.5 秒自己刷新 → 不必做別的動作,進度與「可領取」就會更新
  const g = createGame(), s = g.state; run(g, 1, true);
  s.quest = { index: 5, claimed: false }; run(g, 1, true); assert.equal(s.quest.title, '討伐森林領主'); assert.equal(s.quest.progress, 0); assert.equal(s.quest.complete, false);
  s.bossKills = 1; run(g, 1, true); assert.equal(s.quest.progress, 1, 'progress updates with no other action'); assert.equal(s.quest.complete, true, 'claimable without a reload');
  s.quest = { index: 15, claimed: false }; s.bossKills = 4; run(g, 1, true); assert.equal(s.quest.progress, 4); s.bossKills = 8; run(g, 0.6, true); assert.equal(s.quest.progress, 8, 'a running count keeps updating');
  assert.equal(g.claimQuest().ok, false); s.bossKills = 30; run(g, 0.6, true); assert.equal(s.quest.complete, true); assert.equal(g.claimQuest().ok, true);
}
{ // 2026-11-24 C5:舊存檔(11/12 前名字池 16 個)流浪英雄與名冊獵人同名 → 讀檔只改流浪英雄的名字
  const g = createGame(), clean = g.serialize(), names = clean.hunters.map(h => h.name);
  const re = createGame(JSON.parse(JSON.stringify(clean)));
  assert.deepEqual(re.state.wanderers.map(w => w.name), g.state.wanderers.map(w => w.name), 'a save without clashes loads unchanged');
  const dup = JSON.parse(JSON.stringify(clean)); dup.wanderers[0].name = names[0]; dup.wanderers[0].gender = nameGender(names[0]); dup.wanderers[2].name = dup.wanderers[1].name;
  const L = createGame(dup), all = [...L.state.hunters, ...L.state.wanderers].map(a => a.name);
  assert.deepEqual(L.state.hunters.map(h => h.name), names, 'roster hunters keep their names');
  assert.equal(new Set(all).size, all.length, `no duplicate names after load (${all.join(',')})`);
  assert.notEqual(L.state.wanderers[0].name, names[0]); assert.equal(L.state.wanderers[0].gender, nameGender(names[0]), 'renamed to a name of the same gender (same look)');
  assert.equal(L.state.wanderers[1].name, dup.wanderers[1].name, 'the first holder of a wanderer name keeps it');
  assert.equal(L.state.seed, createGame(JSON.parse(JSON.stringify(clean))).state.seed, 'renaming does not consume random numbers');
  const L2 = createGame(L.serialize()); assert.deepEqual(L2.state.wanderers.map(w => w.name), L.state.wanderers.map(w => w.name), 'stable on the next load');
}
{ // 2026-12 怪物圖鑑里程碑:50/200/500 殺給星晶,並讓全村攻血永久 +0.25%/階
  const { regionCenter } = await import('./src/overworld.js');
  const C = regionCenter('meadow'), g = createGame(), st = g.state, h = st.hunters.find(x => x.classId === 'berserker');
  const proto = st.enemies.find(e => e.regionId === 'meadow') || { type: 'sprout', regionId: 'meadow' };
  st.spawnTimer = -999; st.regionSpawn = {}; st.wanderers = []; st.hunters = [h]; st.codex = { sprout: 49 };
  Object.assign(h, { x: C.x, z: C.z, hp: h.maxHp, satiety: 100, stamina: 100, mood: 100, inTown: false, huntRegion: 'meadow', task: null, route: [], attackTimer: 0, skillCds: [99, 99, 99, 99], skillCd: 99, _skillCdShadow: 99 });
  const foe = { ...proto, id: 'cx_foe', type: 'sprout', x: C.x + 1.0, z: C.z, hp: 1, maxHp: 1, attack: 0, attackTimer: 99, rewarded: false, statuses: {}, buffs: {}, hitAt: null, regionId: 'meadow' };
  st.enemies = [foe]; const gems0 = st.gems, kills0 = st.totalKills;
  for (let i = 0; i < 20 && st.totalKills === kills0; i++) g.tick(0.05);
  assert.equal(st.totalKills, kills0 + 1, 'the milestone test monster was killed');
  assert.equal(st.codex.sprout, 50, 'codex count reaches 50');
  assert.equal(st.gems - gems0, 5, '50-kill milestone pays 5 gems');
  assert.equal(g.monsterCodexSummary().reached, 1, 'summary counts one reached milestone');
  const summary = g.monsterCodexSummary();
  assert.deepEqual(summary.milestones, [{ kills: 50, gems: 5 }, { kills: 200, gems: 10 }, { kills: 500, gems: 20 }]);
  assert.equal(summary.bonusPct, 0.25, 'one milestone gives +0.25% attack and hp');
  const raw = g.serialize();
  raw.codex = {}; const gNo = createGame(JSON.parse(JSON.stringify(raw)));
  raw.codex = { sprout: 500 }; const gYes = createGame(JSON.parse(JSON.stringify(raw)));
  assert.equal(gYes.monsterCodexSummary().reached, 3, 'three milestones reached at 500 kills');
  assert.equal(gYes.monsterCodexSummary().bonusPct, 0.75, 'three milestones give +0.75%');
  assert.ok(gYes.state.hunters[0].attack > gNo.state.hunters[0].attack, 'codex milestones raise hunter attack after load');
  assert.ok(gYes.state.hunters[0].maxHp > gNo.state.hunters[0].maxHp, 'codex milestones raise hunter max hp after load');
}
{ // 2026-12 每日委託：每天固定 3 個、真實時間跨日重算、領取一次、存檔往返
  const g = createGame(); let now = Date.UTC(2026, 11, 20, 4, 0, 0); g.setClock(() => now);
  const list = g.dailyBountyList();
  assert.equal(list.length, 3, 'three daily bounties per day');
  assert.ok(list.every(b => b.progress === 0 && !b.claimed && !b.ready), 'fresh day starts at zero');
  assert.deepEqual(g.dailyBountyList().map(b => b.id), list.map(b => b.id), 'same day gives the same bounties');
  const b = list[0];
  const before = { gold: g.state.gold, gems: g.state.gems };
  if (b.metric === 'totalKills') g.state.totalKills += b.target;
  else if (b.metric === 'bossKills') g.state.bossKills += b.target;
  else if (b.metric === 'dungeonWins') g.state.counts.dungeonWins = (g.state.counts.dungeonWins || 0) + b.target;
  else if (b.metric === 'arenaWins') g.state.arena.wins = (g.state.arena.wins || 0) + b.target;
  else if (b.metric === 'traded') g.state.counts.traded = (g.state.counts.traded || 0) + b.target;
  else if (b.metric === 'foodCrafted') g.state.counts.foodCrafted = (g.state.counts.foodCrafted || 0) + b.target;
  else if (b.metric === 'trained') g.state.counts.trained = (g.state.counts.trained || 0) + b.target;
  else if (b.metric === 'gearCrafted') g.state.counts.gearCrafted = (g.state.counts.gearCrafted || 0) + b.target;
  const r = g.claimDailyBounty(b.id);
  assert.equal(r.ok, true, 'claiming a completed daily bounty succeeds');
  assert.equal(g.state.gold, before.gold + (b.reward.gold || 0), 'daily reward pays gold');
  assert.equal(g.state.gems, before.gems + (b.reward.gems || 0), 'daily reward pays gems');
  assert.equal(g.dailyBountyList().find(x => x.id === b.id).claimed, true, 'claimed flag sticks');
  assert.equal(g.claimDailyBounty(b.id).ok, false, 'cannot claim twice');
  const saved = g.serialize(); const loaded = createGame(saved, { now: () => now });
  assert.equal(loaded.dailyBountyList().find(x => x.id === b.id).claimed, true, 'daily state survives save/load');
  now += 24 * 3600 * 1000;
  const next = g.dailyBountyList();
  assert.equal(next.length, 3); assert.ok(next.every(x => !x.claimed && x.progress === 0), 'new day resets bounties and claimed flags');
  assert.equal(g.claimDailyBounty(b.id).ok, false, 'old claim cannot be reused next day');
  const sets = new Set(); let n = now; for (let d = 0; d < 7; d++) { g.setClock(() => n); sets.add(g.dailyBountyList().map(x => x.id).join(',')); n += 24 * 3600 * 1000; }
  assert.ok(sets.size >= 4, 'daily bounties vary from day to day (got ' + sets.size + ' distinct sets in 7 days)');
}
{ // 2026-12 競技場賽季：28 天重算、季末依勝場給星晶、生涯最佳保留、存檔往返
  const g = createGame(); let now = Date.UTC(2026, 11, 20, 4, 0, 0); g.setClock(() => now);
  g.state.arena.wins = 25; g.state.arena.losses = 3;
  let si = g.arenaSeasonInfo();
  assert.equal(si.wins, 25); assert.equal(si.bestWins, 25); assert.equal(si.totalDays, 28); assert.ok(si.daysLeft >= 1 && si.daysLeft <= 28);
  const saved = g.serialize(); const loaded = createGame(saved, { now: () => now });
  assert.equal(loaded.arenaSeasonInfo().wins, 25, 'season state survives save/load');
  const gems0 = g.state.gems;
  now += 28 * 24 * 3600 * 1000;   // next season
  si = g.arenaSeasonInfo();
  assert.equal(si.wins, 0, 'new season resets wins');
  assert.equal(si.bestWins, 25, 'lifetime best wins is kept');
  assert.equal(g.state.gems - gems0, 5, 'season with 20+ wins pays 5 gems');
  assert.equal(g.state.arenaSeason.history.length, 1, 'finished season is archived');
  assert.equal(g.state.arenaSeason.history[0].wins, 25);
  // old save without arenaSeason keeps current wins as this season's start
  const raw = g.serialize(); delete raw.arenaSeason; raw.arena.wins = 7; raw.arena.losses = 1;
  const old = createGame(JSON.parse(JSON.stringify(raw)), { now: () => now });
  assert.equal(old.arenaSeasonInfo().wins, 7, 'old save keeps its arena wins');
}
{ // 2026-12 坐騎收集：圖鑑 25 殺馴服、每收集 1 種全獵人攻血 +1%、未馴服不能騎
  const g = createGame(), h = g.state.hunters[1];
  assert.equal(g.setMount(h.id, 'boar').ok, false, 'an untamed mount cannot be ridden');
  assert.equal(g.mountCollection().count, 0);
  g.state.codex = { boar: 24 }; assert.equal(g.mountCollection().count, 0, '24 kills is not enough');
  g.state.codex = { boar: 25 }; assert.equal(g.mountCollection().count, 1, '25 kills tames the boar');
  assert.equal(g.mountCollection().bonusPct, 1, 'one mount gives +1% attack and hp');
  assert.equal(g.setMount(h.id, 'boar').ok, true, 'a tamed mount can be ridden');
  const raw = g.serialize(); raw.codex = {}; const plain = createGame(JSON.parse(JSON.stringify(raw)));
  raw.codex = { boar: 25 }; const withMount = createGame(JSON.parse(JSON.stringify(raw)));
  assert.ok(withMount.state.hunters[1].attack > plain.state.hunters[1].attack, 'mount collection raises hunter attack after load');
  assert.ok(withMount.state.hunters[1].maxHp > plain.state.hunters[1].maxHp, 'mount collection raises hunter max hp after load');
}
console.log(`PASS: ${CLASSES.length} hunters / ${CLASSES.length} classes, wanderer recruitment by affinity, conservation of personal and village gold, paid and emergency services, bounded trading, crafting and gear purchases, upgrades, training, skills, rebirth, difficulty gates, hunting, field boss, death/revival, dungeon combat and save continuation, NPC arena, navigation, malformed saves, pause, deterministic simulation, all ${questChain.length} quests and legacy (rev 1, rev 2) quest-save migration. Natural 60s: ${combat.state.totalKills} total kills; ${combat.state.counts.services} services.`);

{ // 2026-11-18 野外掉落(初始件)與首領寶箱的舊件照「自動整理」處理:自動賣出時倉庫不會有初始裝備;放進倉庫時照舊收著
  const starters = g => g.state.gearStorage.filter(x => EQUIPMENT[x.itemId]?.tier === 'starter').length;
  const go = mode => { const g = createGame(); g.state.autoJunk = mode; g.state.paused = false; for (let t = 0; t < 2400; t += 5) g.simulate(5); return g; };
  const sell = go('sell'), off = go('off');
  assert.equal(starters(sell), 0, 'auto-sell: no starter junk piles up in storage');
  assert.ok(starters(off) > 0, `off: drops and replaced starters still go to storage (${starters(off)})`);
  assert.ok((sell.state.counts.autoJunk || 0) > 0, 'auto-sell counted');
}

{ // 2026-11-18 地下城小隊的裝備(docs/BALANCE.md「地下城小隊的裝備」):自動續戰的小隊在層與層的休整時買鍛造屋的升級件,規則跟回村逛鍛造屋完全一樣
  const weapon = RECIPES.find(r => r.id === 'staff'),   // 買家 = 祭司(只能拿杖)
    price = t => gearAt(weapon, t).price, floorGold = createGame().dungeonReward(1).gold;
  const make = (prep, auto = true) => {
    const base = createGame(); base.construct('dungeon'); const raw = base.serialize(), src = raw.hunters;
    raw.hunters = ['paladin', 'archer', 'priest'].map((c, i) => ({ ...JSON.parse(JSON.stringify(src.find(x => x.classId === c))), id: 'dp' + i, level: 60, xp: 0, gold: 0 }));
    raw.wanderers = []; raw.autoJunk = 'off';
    const g = createGame(raw), s = g.state, party = s.hunters, buyer = party[2];
    for (const h of party) { h.hp = h.maxHp; h.satiety = h.mood = h.stamina = 100; }
    g.setDungeonAuto(auto); prep?.(s, buyer, party);
    assert.equal(g.startDungeon(party.map(h => h.id), 1).ok, true);
    for (const h of party) h.route = [];
    g.tick(0.1); assert.equal(s.dungeon.phase, '戰鬥中');
    return { g, s, d: s.dungeon, party, buyer };
  };
  const clearFloor = (g, d) => { for (let i = 0; i < 40 && d.active && d.phase !== '戰鬥中'; i++) g.tick(0.2); d.wave = 3; for (const f of d.foes) f.hp = 0; g.tick(0.1); };
  const rich = (s, b) => { b.gold = 1000; s.gearStock.staff[1] = 1; };

  { // 休整時買到:庫存、錢包、村莊金幣、統計、換下的舊件、數值都照一般購買;休整時間不變
    const { g, s, d, buyer } = make(rich), twin = make((s, b) => { b.gold = 1000; });
    const starter = buyer.gear.weapon.itemId, rw = g.dungeonReward(1), gold0 = s.gold, c0 = { ...s.counts };
    clearFloor(g, d); clearFloor(twin.g, twin.d);
    assert.equal(d.active, true); assert.equal(d.phase, '休整中'); assert.equal(d.floor, 2); assert.equal(d.rest, 3, 'the rest between floors is not longer');
    assert.equal(buyer.gear.weapon.itemId, 'craft_staff'); assert.equal(buyer.equipment.weapon, true);
    assert.ok(buyer.attack > twin.buyer.attack, 'stats refresh right away');
    assert.equal(s.gearStock.staff[1], 0, 'stock goes down');
    assert.equal(buyer.gold, 1000 + rw.gold - price(1), 'wallet pays the normal price');
    assert.equal(s.gold, gold0 + rw.village.gold + price(1), 'the village receives the price');
    assert.equal(s.counts.gearSold, c0.gearSold + 1); assert.equal(s.counts.gearIncome, c0.gearIncome + price(1)); assert.equal(s.counts.hunterPay, (c0.hunterPay || 0) + price(1));
    assert.ok(s.gearStorage.some(x => x.itemId === starter), 'the replaced piece goes to the warehouse when auto-junk is off');
    assert.equal(buyer.shoppedVisit, false, 'buying from the dungeon is not a town visit');
  }
  { // 換下的舊件照「自動整理」賣掉
    const { g, s, d, buyer } = make((s, b) => { rich(s, b); s.autoJunk = 'sell'; });
    const sell = EQUIPMENT[buyer.gear.weapon.itemId].sell || 0, rw = g.dungeonReward(1), gold0 = s.gold, junk0 = s.counts.autoJunk || 0;
    clearFloor(g, d);
    assert.equal(s.gearStorage.length, 0); assert.equal(s.counts.autoJunk, junk0 + 1); assert.equal(s.gold, gold0 + rw.village.gold + price(1) + sell);
  }
  { // 庫存有限:一件只賣給一位
    const { g, s, d, party } = make((s, b, p) => { for (const h of p) h.gold = 1000; s.gearStock.staff[1] = 1; });
    clearFloor(g, d);
    assert.equal(party.filter(h => h.gear.weapon.itemId === 'craft_staff').length, 1); assert.equal(s.gearStock.staff[1], 0); assert.equal(s.counts.gearSold, 1);
  }
  { // GEAR_RESERVE:身上已有升級件要多留 40 金;初始件可以花到 0
    const upgrade = wallet => { const t = make((s, b) => { b.gear.weapon = { uid: 'old', itemId: 'craft_staff' }; s.gearStock.staff[2] = 1; b.gold = wallet - floorGold; }); clearFloor(t.g, t.d); return t; };
    const short = upgrade(price(2) + 39);
    assert.equal(short.buyer.gear.weapon.uid, 'old', 'one coin short of the reserve: no purchase'); assert.equal(short.s.gearStock.staff[2], 1); assert.equal(short.buyer.gold, price(2) + 39);
    const enough = upgrade(price(2) + 40);
    assert.equal(enough.buyer.gear.weapon.grade, 2); assert.equal(enough.buyer.gold, 40, 'keeps exactly the reserve'); assert.equal(enough.s.gearStock.staff[2], 0);
    const first = make((s, b) => { s.gearStock.staff[1] = 1; b.gold = price(1) - floorGold; }); clearFloor(first.g, first.d);
    assert.equal(first.buyer.gear.weapon.itemId, 'craft_staff'); assert.equal(first.buyer.gold, 0, 'starter gear has no reserve, same as the forge');
  }
  { // 戰鬥中、波與波之間都不買,打完這層才買
    const { g, s, d, buyer } = make(rich), starter = buyer.gear.weapon.itemId;
    for (let i = 0; i < 5; i++) { g.tick(0.1); assert.equal(s.gearStock.staff[1], 1, 'no purchase during the fight'); }
    d.wave = 1; for (const f of d.foes) f.hp = 0; g.tick(0.1);
    assert.equal(d.phase, '前進中'); assert.equal(d.wave, 2);
    assert.equal(buyer.gear.weapon.itemId, starter, 'no purchase between waves'); assert.equal(buyer.gold, 1000); assert.equal(s.gearStock.staff[1], 1);
  }
  { // 沒有續戰的路線照舊:關掉自動續戰、殘血回村 → 這一刻不買,走回村裡的鍛造屋
    const off = make(rich, false), starter = off.buyer.gear.weapon.itemId; clearFloor(off.g, off.d);
    assert.equal(off.d.active, false); assert.equal(off.buyer.gear.weapon.itemId, starter, 'auto-continue off: nothing bought remotely'); assert.equal(off.s.gearStock.staff[1], 1);
    const worn = make(rich); for (const h of worn.party) h.hp = Math.max(1, Math.round(h.maxHp * 0.05)); clearFloor(worn.g, worn.d);
    assert.equal(worn.d.active, false); assert.equal(worn.s.gearStock.staff[1], 1, 'a party heading home shops in town instead');
  }
  { // 沒有鍛造屋:什麼都不發生
    const { g, s, d, buyer } = make((s, b) => { rich(s, b); s.buildings.forge = 0; }), starter = buyer.gear.weapon.itemId, c0 = s.counts.gearSold, rw = g.dungeonReward(1).gold;
    clearFloor(g, d);
    assert.equal(d.phase, '休整中'); assert.equal(buyer.gear.weapon.itemId, starter); assert.equal(buyer.gold, 1000 + rw, 'only the floor reward'); assert.equal(s.gearStock.staff[1], 1); assert.equal(s.counts.gearSold, c0);
  }
  { // 離線 ②(取樣之後照實打完的地下城):休整時一樣會買;外推不到一天,所以不是「每人逛一次鍛造屋」買的
    const { g, s, d, party } = make((s, b) => { b.gold = 5000; });
    const snap = g.offlineSnapshot(); g.simulate(OFFLINE.sample);
    assert.equal(d.active, true, 'the party is still in the dungeon when sampling ends');
    s.gearStock.staff[1] = 1; const sold0 = s.counts.gearSold;
    g.offlineFinish(snap, OFFLINE.sample + 120);
    assert.equal(s.gearStock.staff[1], 0); assert.equal(s.counts.gearSold, sold0 + 1); assert.equal(party.filter(h => h.gear.weapon.itemId === 'craft_staff').length, 1);
    assertFiniteEconomy(s);
  }
  { // 離線取樣期買的是一次性的:外推 3 小時不會把這筆裝備收入乘上倍率
    const { g, s, d, buyer } = make((s, b) => { b.gold = 5000; });
    const snap = g.offlineSnapshot(); g.simulate(OFFLINE.warm + 10);
    s.gearStock.staff[1] = 1; const sold0 = s.counts.gearSold, income0 = s.counts.gearIncome;
    clearFloor(g, d); assert.equal(s.counts.gearSold, sold0 + 1, 'bought during the rate window');
    const paid = s.counts.gearIncome - income0; assert.equal(paid, price(1));
    g.simulate(OFFLINE.sample - OFFLINE.warm - 10); g.offlineFinish(snap, 3 * 3600);
    assert.equal(s.counts.gearSold, sold0 + 1, 'one piece, not extrapolated'); assert.equal(s.counts.gearIncome, income0 + paid); assert.ok(buyer.gold >= 0); assertFiniteEconomy(s);
  }
}
// ── 2026-11-18 怪物區域 ×2、怪物量 ×2:面積、數量、生怪位置、外圍打得到、舊存檔 ──
{
  const WILD = ['meadow', 'birch', 'forest', 'taiga', 'desert', 'snow', 'mountain'];
  const OLD_AREA = { meadow: 449, birch: 420.3, forest: 424.8, taiga: 420.6, desert: 420.3, snow: 421.8, mountain: 394.1 };   // 擴張前實測(平方格)
  const area = {}; let village = 0;
  for (let z = WORLD.minZ; z < WORLD.maxZ; z += .25) for (let x = WORLD.minX; x < WORLD.maxX; x += .25) {
    if (!walkable(x, z)) continue;
    if (inVillage(x, z)) village += .0625; else { const id = regionAt(x, z).id; area[id] = (area[id] || 0) + .0625; }
  }
  for (const id of WILD) { const r = area[id] / OLD_AREA[id]; assert.ok(r > 1.97 && r < 2.03, `${id} has twice its old area (×${r.toFixed(3)})`); }
  assert.ok(Math.abs(village - (VILLAGE_BOUNDS.maxX - VILLAGE_BOUNDS.minX) * (VILLAGE_BOUNDS.maxZ - VILLAGE_BOUNDS.minZ)) < 12, `the village keeps its size (${village})`);
  // 數量:三級立牌的上限與補怪速度都是原本的兩倍,開局也是兩倍
  assert.deepEqual(REGION_DENSITY.map(d => [d.cap, d.other, d.every, d.otherEvery]), [[16, 8, 2, 6], [28, 12, 1.25, 4], [44, 18, .9, 3]], 'density table is doubled');
  { const g = createGame(), n = id => g.state.enemies.filter(e => e.regionId === id).length;
    assert.equal(n('meadow'), 20, 'the home region starts with 20 monsters'); for (const id of WILD.slice(1)) assert.equal(n(id), 10, `${id} starts with 10 monsters`); }
  // 補滿之後真的到得了新上限(沒有獵人吃怪)
  { const g = createGame(); g.state.hunters = []; g.state.wanderers = []; run(g, 90);
    const n = id => g.state.enemies.filter(e => e.hp > 0 && e.regionId === id).length;
    assert.equal(n('meadow'), 28, 'home region fills to its doubled cap'); for (const id of WILD.slice(1)) assert.equal(n(id), 12, `${id} fills to its doubled cap`); }
  // 生怪:每隻都在自己區內、踩在陸地上,而且用得到新擴出來的外圍
  for (const id of WILD) {
    const g = createGame(); g.state.hunters = []; g.state.wanderers = []; assert.equal(g.exploreRegion(id).ok, true);
    let outer = 0, seen = 0;
    for (let i = 0; i < 12; i++) { assert.equal(g.exploreRegion(id).ok, true);
      for (const e of g.state.enemies.filter(q => q.regionId === id)) { seen++; assert.ok(regionContains(id, e.x, e.z) && walkable(e.x, e.z), `${id}: monster at ${e.x.toFixed(1)},${e.z.toFixed(1)} is inside its region on land`);
        if (Math.abs(e.x - (WORLD.minX + WORLD.maxX) / 2) > 33 || Math.abs(e.z - (WORLD.minZ + WORLD.maxZ) / 2) > 30.5) outer++; } }
    assert.ok(outer / seen > .12, `${id}: monsters use the new outer land (${outer}/${seen})`);
    run(g, 40, false, s => { for (const e of s.enemies) if (e.regionId === id && e.type !== 'boss') assert.ok(regionContains(id, e.x, e.z), `${id}: a wandering monster stays in its region`); });
  }
  // 獵人走得到每一區最外圍,打得到那裡的魔物
  for (const id of WILD) {
    let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
    let far = null, best = -1; const edge = regionEdge(id);
    for (let i = 0; i < 300; i++) { const p = randomRegionPoint(id, rnd), d = Math.hypot(p.x - edge.x, p.z - edge.z); if (d > best) { best = d; far = p; } }
    const g = createGame(), h = isolate(g); h.attack = 500; h.maxHp = h.hp = 5000; g.state.wanderers = [];
    assert.equal(g.dispatchHunters(id, [h.id]).ok, true);
    const foe = g.state.enemies.find(e => e.regionId === id); Object.assign(foe, { x: far.x, z: far.z, hp: 1, wanderX: far.x, wanderZ: far.z, wanderUntil: 1e9 });
    let reached = false;
    for (let i = 0; i < 1500 && !reached; i++) { g.state.enemies = g.state.enemies.filter(e => e === foe); Object.assign(foe, { x: far.x, z: far.z }); h.satiety = h.mood = h.stamina = 100; g.tick(.1); reached = foe.hp <= 0; }
    assert.ok(reached, `${id}: a hunter reaches the far edge (${far.x.toFixed(1)},${far.z.toFixed(1)}, ${best.toFixed(0)} tiles in) and kills the monster there`);
  }
  // 一起拿經驗的範圍:區變大、獵人站得更開,12 → 15 格
  { const bystanderGains = d => {
      const g = createGame(), [a, b] = g.state.hunters, c = regionCenter('meadow'); g.state.hunters = [a, b]; g.state.wanderers = [];
      const dir = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([x, z]) => walkable(c.x + x * d, c.z + z * d)), far = { x: c.x + dir[0] * d, z: c.z + dir[1] * d };
      for (const h of [a, b]) Object.assign(h, { task: null, inTown: false, huntRegion: 'meadow', hp: h.maxHp, satiety: 100, mood: 100, stamina: 100, route: [], rallying: false, attackTimer: 0 });
      a.attack = 9999; Object.assign(a, { x: c.x - dir[0], z: c.z - dir[1] }); const xp0 = b.xp, lv0 = b.level;
      const foe = g.state.enemies.find(e => e.regionId === 'meadow'); Object.assign(foe, { x: c.x, z: c.z, hp: 1 });
      for (let i = 0; i < 80 && foe.hp > 0; i++) { g.state.enemies = g.state.enemies.filter(e => e === foe); Object.assign(foe, { x: c.x, z: c.z }); Object.assign(b, far, { route: [], targetId: null, attackTimer: 9 }); g.tick(.1); }
      assert.ok(foe.hp <= 0, 'the monster dies'); return b.xp > xp0 || b.level > lv0; };
    assert.equal(bystanderGains(14), true, 'a hunter 14 tiles away shares the kill XP'); assert.equal(bystanderGains(16), false, 'a hunter 16 tiles away does not');
  }
  // 舊存檔(worldRevision 4):座標、自訂建築都留著;魔物留種類與血量,放回自己那一區的新範圍
  { const g = createGame(); run(g, 5); const save = g.serialize(); assert.equal(save.worldRevision, 5, 'new saves are revision 5');
    const at = regionCenter('meadow'), types = Object.keys(ENEMIES).filter(t => t !== 'boss');
    save.worldRevision = 4;
    save.enemies = WILD.flatMap(id => Array.from({ length: 8 }, (_, i) => ({ id: 'e' + id + i, type: types[i % types.length], x: at.x, z: at.z, hp: 3, regionId: id })));
    save.layout.house = { x: save.layout.house.x + 1, z: save.layout.house.z };
    const spot = regionCenter('forest'); Object.assign(save.hunters[0], { x: spot.x, z: spot.z, task: null, inTown: false, huntRegion: 'forest' });
    const old = createGame(save), s = old.state;
    assert.equal(s.worldRevision, 5, 'loading upgrades the revision');
    assert.equal(s.enemies.length, 56, 'every saved monster survives the load (the old limit was 40)');
    for (const id of WILD) assert.equal(s.enemies.filter(e => e.regionId === id).length, 8, `${id} keeps its monsters`);
    for (const e of s.enemies) { assert.ok(regionContains(e.regionId, e.x, e.z) && walkable(e.x, e.z), `${e.regionId}: migrated monster stands in its own region`); assert.equal(e.hp, 3, 'migrated monsters keep their health'); }
    assert.equal(s.layout.house.x, save.layout.house.x, 'a custom building position survives (the village did not move)');
    assert.ok(Math.hypot(s.hunters[0].x - spot.x, s.hunters[0].z - spot.z) < 1, 'hunters stay where they were');
    run(old, 30); for (const e of s.enemies) if (e.type !== 'boss') assert.ok(regionContains(e.regionId, e.x, e.z), 'migrated monsters keep walking inside their region');
    assertFiniteEconomy(s);
    // 新存檔再讀一次不會又把魔物搬家;更舊的存檔照舊重置座標
    const again = old.serialize(), reloaded = createGame(again), a = again.enemies.find(e => e.type !== 'boss'), b = reloaded.state.enemies[0];
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1, 'revision 5 saves keep monster positions');
    const ancient = createGame({ ...save, worldRevision: 3 });
    assert.equal(ancient.state.worldRevision, 5); assert.notEqual(ancient.state.layout.house.x, save.layout.house.x, 'pre-revision-4 saves still reset the layout');
  }
}

// ── 2026-11-18 滿裝獵人自己修煉(docs/BALANCE.md「滿裝獵人自己修煉」) ──
{
  const fee = level => 20 + level * 10, { reserve, perVisit, offlineVisitSec } = AUTO_TRAIN;
  const maxGear = (g, h, skip = null) => { for (const slot of EQUIP_SLOTS) wear(g, h, slot, slot === skip ? GEAR_TIER_MAX - 1 : GEAR_TIER_MAX); };
  // 一位 Lv.40、待在村裡的獵人;商品庫存清空 → 走免費的基本服務,錢包只會被修煉動到
  const setup = (gold, { skip = null, training = 1 } = {}) => {
    const g = createGame(), h = isolate(g), s = g.state; s.wanderers = []; s.autoJunk = 'off'; s.time = 100; s.buildings.training = training;
    for (const k of Object.keys(s.stocks)) s.stocks[k] = 0; for (const k of MATERIAL_KEYS_T) s.tradeRequests[k] = 0;
    h.level = 40; h.xp = 0; maxGear(g, h, skip); h.gold = gold; h.hp = h.maxHp; return { g, h, s };
  };
  // 真的走一趟村內行程:心情低落 → 回村喝一杯 → 辦完事
  const visit = (g, h) => {
    h.mood = 20; h.satiety = h.stamina = 100; h.hp = h.maxHp; h.route = []; h.task = null; h.servedVisit = []; h.huntRegion = null; h.autoHunt = false;
    for (let i = 0; i < 600; i++) { g.state.enemies = []; g.tick(0.1); if (h.servedVisit.includes('drink') && h.task !== 'service') return; }
    assert.fail('the town visit should finish');
  };
  const lines = (s, h) => s.log.filter(l => l.text.startsWith(`${h.name} 自費`)).length;

  { // 有任何一格不是最高階:一毛都不花(不跟買裝備搶錢)
    const { g, h, s } = setup(9000, { skip: 'boots' }), t0 = s.counts.trained, money = totalMoney(g);
    visit(g, h);
    assert.equal(s.counts.trained, t0, 'one slot below the top tier: no automatic training'); assert.equal(h.level, 40); assert.equal(h.gold, 9000); assert.equal(totalMoney(g), money);
  }
  { // 滿裝、錢夠:學費進村莊、總金幣守恆、一趟一行日誌
    const { g, h, s } = setup(3000), t0 = s.counts.trained, money = totalMoney(g), v0 = s.gold, pay0 = s.counts.hunterPay || 0;
    visit(g, h);
    assert.equal(s.counts.trained, t0 + 1); assert.equal(h.level, 41, 'training ground Lv.1 gives one level'); assert.equal(h.gold, 3000 - fee(40));
    assert.equal(s.gold, v0 + fee(40), 'tuition reaches the village'); assert.equal(totalMoney(g), money, 'total money is conserved'); assert.equal(s.counts.hunterPay, pay0 + fee(40));
    assert.equal(lines(s, h), 1, 'one log line for the visit');
  }
  { // 保留額:剛好夠 → 練完剩下保留額;差 1 金 → 不練;錢再多一趟也只練 perVisit 次;連跑幾趟不會低於保留額
    const exact = setup(fee(40) + reserve); visit(exact.g, exact.h); assert.equal(exact.h.gold, reserve, 'keeps exactly the reserve'); assert.equal(exact.h.level, 41);
    const short = setup(fee(40) + reserve - 1), t0 = short.s.counts.trained; visit(short.g, short.h); assert.equal(short.s.counts.trained, t0, 'one coin short: no session'); assert.equal(short.h.gold, fee(40) + reserve - 1);
    const rich = setup(1e6), t1 = rich.s.counts.trained; visit(rich.g, rich.h); assert.equal(rich.s.counts.trained, t1 + perVisit, 'capped per visit');
    const many = setup(reserve + 2000); for (let i = 0; i < 8; i++) { visit(many.g, many.h); assert.ok(many.h.gold >= reserve, `wallet ${many.h.gold} stays above the reserve`); }
    assert.ok(many.s.counts.trained >= 2, 'several visits, several sessions');
  }
  { // Lv.100 不花錢;轉世後裝備還在,規則接著生效
    const { g, h, s } = setup(9000), t0 = s.counts.trained; h.level = 100; visit(g, h);
    assert.equal(s.counts.trained, t0, 'Lv.100 does not train'); assert.equal(h.gold, 9000);
    assert.equal(g.reincarnate(h.id).ok, true); assert.equal(h.level, 1); visit(g, h);
    assert.equal(s.counts.trained, t0 + 1, 'training resumes after rebirth'); assert.equal(h.gold, 9000 - fee(1));
  }
  { // 沒有修煉地
    const { g, h, s } = setup(9000, { training: 0 }), t0 = s.counts.trained; visit(g, h);
    assert.equal(s.counts.trained, t0, 'no training ground'); assert.equal(h.gold, 9000); assert.equal(h.level, 40);
  }
  { // 讀檔會讓在村裡的獵人重走 returnToTown:不能因此多練一次或動到錢
    const { g, h, s } = setup(9000), raw = g.serialize(), t0 = s.counts.trained, v0 = s.gold;
    const again = createGame(raw), h2 = again.state.hunters.find(x => x.id === h.id);
    assert.equal(h2.gold, 9000, 'loading a save never trains'); assert.equal(h2.level, 40); assert.equal(again.state.counts.trained, t0); assert.equal(again.state.gold, v0);
  }
  { // 競技場裡不練(心情再低也不會回村)
    const g = createGame(), s = g.state; s.wanderers = []; assert.equal(g.construct('training').ok, true);
    for (const h of s.hunters) { maxGear(g, h); h.gold = 9000; h.hp = h.maxHp; }
    assert.equal(g.startArena().ok, true); const ids = [...s.arena.hunterIds]; s.hunters = s.hunters.filter(h => ids.includes(h.id));
    assert.equal(g.train(ids[0]).ok, false, 'the shared rule refuses training during the arena');
    const t0 = s.counts.trained; for (let i = 0; i < 80 && s.arena.active; i++) { for (const h of s.hunters) h.mood = 20; g.tick(0.1); assert.equal(s.counts.trained, t0, 'no automatic training in the arena'); assert.ok(s.hunters.every(h => h.gold === 9000)); }
  }
  { // 地下城自動續戰的層間休整:照同一套條件練一次,休整時間與樓層不變;戰鬥中不練;不寫日誌
    const make = (gold, full) => {
      const base = createGame(); base.construct('dungeon'); const raw = base.serialize(), src = raw.hunters;
      raw.hunters = ['paladin', 'archer', 'priest'].map((c, i) => ({ ...JSON.parse(JSON.stringify(src.find(x => x.classId === c))), id: 'dp' + i, level: 60, xp: 0, gold: 0 })); raw.wanderers = []; raw.autoJunk = 'off';
      const g = createGame(raw), s = g.state, party = s.hunters, h = party[2]; s.buildings.training = 1; if (full) maxGear(g, h); h.gold = gold;
      for (const p of party) { p.hp = p.maxHp; p.satiety = p.mood = p.stamina = 100; }
      g.setDungeonAuto(true); assert.equal(g.startDungeon(party.map(p => p.id), 1).ok, true); for (const p of party) p.route = [];
      g.tick(0.1); assert.equal(s.dungeon.phase, '戰鬥中'); return { g, s, d: s.dungeon, h };
    };
    const clearFloor = t => { t.d.wave = 3; for (const f of t.d.foes) f.hp = 0; t.g.tick(0.1); };
    const full = make(5000, true), twin = make(5000, false), rw = full.g.dungeonReward(1), t0 = full.s.counts.trained;
    { const fight = make(5000, true), n0 = fight.s.counts.trained; for (let i = 0; i < 20 && fight.d.phase === '戰鬥中'; i++) { fight.g.tick(0.1); assert.equal(fight.s.counts.trained, n0, 'no training during the fight'); } }
    const v0 = full.s.gold; clearFloor(full); clearFloor(twin);
    assert.equal(full.d.phase, '休整中'); assert.equal(full.d.floor, 2); assert.equal(full.d.rest, twin.d.rest, 'the rest between floors does not change'); assert.equal(full.d.rest, 3);
    const paid = fee(twin.h.level); assert.equal(twin.h.gold, 5000 + rw.gold, 'gear not maxed: only the floor reward');
    assert.equal(full.s.counts.trained, t0 + 1); assert.equal(full.h.gold, 5000 + rw.gold - paid); assert.equal(full.s.gold, v0 + rw.village.gold + paid, 'tuition reaches the village');
    assert.ok(full.h.level > twin.h.level); assert.equal(lines(full.s, full.h), 0, 'no log line per floor');
    const below = make(reserve + paid - rw.gold - 1, true), t1 = below.s.counts.trained; clearFloor(below); assert.equal(below.s.counts.trained, t1, 'the reserve also holds between floors');
    const edge = make(reserve + paid - rw.gold, true); clearFloor(edge); assert.equal(edge.h.gold, reserve, 'keeps exactly the reserve between floors');
  }
  { // 離線:總金幣守恆、外推期照實一次一次練、取樣期的學費不乘倍率
    const make = () => { const g = createGame(), s = g.state; s.autoJunk = 'off'; s.buildings.training = 5; for (const h of s.hunters) { h.huntRegion = 'meadow'; maxGear(g, h); h.gold = 6000; }
      run(g, 20); for (const k of MATERIAL_KEYS_T) s.tradeRequests[k] = 0; s.wanderers = []; return g; };
    const wallets = g => g.state.hunters.reduce((n, h) => n + h.gold, 0), C = (g, k) => g.state.counts[k] || 0;
    const noGoldFromNothing = (g, m0, c0, msg) => assert.ok(Math.abs(g.state.gold + wallets(g) - (m0 + C(g, 'hunterGold') - (c0.hunterGold || 0) + C(g, 'wanderPay') - (c0.wanderPay || 0))) <= g.state.hunters.length + 2, msg);
    { // 離線 20 分鐘:時間再長,這批低等獵人光靠外推的野外經驗就到 Lv.100,就不用再練了
      const total = 1200, g = make(), s = g.state, snap = g.offlineSnapshot(), m0 = s.gold + wallets(g), c0 = { ...s.counts }; g.simulate(OFFLINE.sample); const t1 = s.counts.trained; g.offlineFinish(snap, total);
      noGoldFromNothing(g, m0, c0, 'village + wallets only grow by hunting income');
      assert.ok(s.counts.trained > t1, 'sessions continue during the extrapolated part');
      assert.ok(s.counts.trained - t1 <= s.hunters.length * Math.floor((total - OFFLINE.sample) / offlineVisitSec) * perVisit, 'no more than one session per estimated visit');
      assert.ok(s.hunters.every(h => h.gold >= reserve), 'offline training keeps the reserve'); assertFiniteEconomy(s); }
    { // 取樣後關掉修煉地 → 外推期一次都不練:次數不被乘倍率,金幣一樣守恆
      const g = make(), s = g.state, snap = g.offlineSnapshot(), m0 = s.gold + wallets(g), c0 = { ...s.counts }, t0 = s.counts.trained; g.simulate(OFFLINE.sample); const t1 = s.counts.trained;
      assert.ok(t1 > t0, 'hunters trained during the sample'); s.buildings.training = 0; g.offlineFinish(snap, 3 * 3600);
      assert.equal(s.counts.trained, t1, 'sampled sessions are not extrapolated'); noGoldFromNothing(g, m0, c0, 'sampled tuition is not multiplied into village income'); assertFiniteEconomy(s); }
  }
  { // 委託不看修煉次數:自動修煉不會直接完成任何一章
    const g = createGame(), before = JSON.stringify(g.questList().map(q => q.progress)); g.state.counts.trained = 500;
    assert.equal(JSON.stringify(g.questList().map(q => q.progress)), before, 'no quest metric reads counts.trained');
  }
}

// 2026-11-18 難度的風險:魔物攻擊倍率 atk 跟生命/獎勵倍率 mult 分開(docs/BALANCE.md「難度的風險」)
{
  const unlocked = (d, region = 'mountain') => { const g = createGame(); g.state.hunters[0].rebirths = 10; g.state.region = region; assert.equal(g.setDifficulty(d.id).ok, true, d.name); return g; };
  assert.deepEqual(DIFFICULTIES.map(d => d.mult), [1, 1.7, 2.8, 4.5, 7], 'HP and reward multipliers stay as they were');
  assert.equal(DIFFICULTIES[0].atk, 1, '初級 attack is untouched');
  DIFFICULTIES.forEach((d, i) => { if (i) { assert.ok(d.atk > DIFFICULTIES[i - 1].atk, d.name + ' hits harder than the tier below'); assert.ok(d.atk > d.mult, d.name + ' attack outgrows HP'); } });
  for (const d of DIFFICULTIES) {
    const g = unlocked(d), s = g.state, info = g.regionInfo('mountain'), shown = Object.fromEntries(info.monsters.map(m => [m.id, m]));
    assert.ok(s.enemies.length > 0);
    for (const e of s.enemies) {
      const base = ENEMIES[e.type];
      assert.equal(e.maxHp, Math.round(base.hp * (d.mult * info.risk)), d.name + ' spawned HP uses mult');
      assert.equal(e.attack, Math.round(base.attack * (d.atk * info.risk)), d.name + ' spawned attack uses atk');
      assert.equal(shown[e.type].attackNow, e.attack, d.name + ' region panel shows the real attack');
      assert.equal(shown[e.type].hpNow, e.maxHp, d.name + ' region panel shows the real HP');
      assert.equal(shown[e.type].goldNow, Math.round(base.gold * Math.sqrt(d.mult) * info.risk), d.name + ' gold still follows mult');
    }
    assert.equal(g.dropAmount(3), Math.max(0, Math.round(3 * (1 + (d.mult - 1) / 2))), d.name + ' drops still follow mult');
    const threat = Math.max(...info.monsters.map(m => m.attack)) * info.risk * d.atk;
    assert.equal(info.fit([s.hunters[0].id]).threat, Math.round(threat), d.name + ' danger label judges the real attack');
    const preview = g.bossPreview(); assert.equal(g.expedition().ok, true); const boss = s.enemies.find(e => e.type === 'boss');
    assert.equal(boss.attack, Math.round(ENEMIES.boss.attack * (d.atk * info.risk)), d.name + ' boss attack uses atk'); assert.equal(preview.attack, boss.attack, d.name + ' boss preview attack is real');
    assert.equal(boss.maxHp, Math.round(ENEMIES.boss.hp * (d.mult * info.risk)), d.name + ' boss HP uses mult'); assert.equal(preview.hp, boss.maxHp, d.name + ' boss preview HP is real');
    assert.equal(preview.gold, Math.round(ENEMIES.boss.gold * Math.sqrt(d.mult) * info.risk), d.name + ' boss gold still follows mult');
  }
  // 自主挑區看真正的攻擊,高難度的獵人肯冒險(nerve):舒適度 ≥ 威脅 × nerve 的區也去,差更多的留在村裡;初級沒有這條
  assert.equal(DIFFICULTIES[0].nerve, undefined, '初級 hunters take no extra risk');
  DIFFICULTIES.slice(1).forEach((d, i, list) => { assert.ok(d.nerve > 0 && d.nerve < 1, d.name + ' nerve'); if (i) assert.ok(d.nerve <= list[i - 1].nerve, d.name + ' takes at least as much risk as the tier below'); });
  { const d = DIFFICULTIES[4], g = unlocked(d, 'meadow'), h = g.state.hunters[1], regions = ['meadow', 'forest', 'taiga', 'snow', 'mountain', 'desert', 'birch'];
    const baseThreat = id => { const r = g.regionInfo(id); return Math.max(...r.monsters.map(m => m.attack)) * r.risk; }, weakest = regions.reduce((a, id) => baseThreat(id) < baseThreat(a) ? id : a);
    const comfortTo = (u, c) => Object.assign(u, { level: 1, attack: 0, defense: Math.ceil((c - 8.5) / 2) }), allHard = (x, u) => regions.every(id => x.regionInfo(id).fit([u.id]).verdict === 'hard');
    comfortTo(h, baseThreat(weakest) * d.atk * d.nerve * 0.9); assert.ok(allHard(g, h), 'outmatched everywhere'); assert.equal(g.autoHuntPick(h.id), null, 'too weak even for the weakest region: stays home');
    comfortTo(h, baseThreat(weakest) * d.atk * d.nerve * 1.05); assert.ok(allHard(g, h), 'panel still says hard'); assert.equal(g.autoHuntPick(h.id), weakest, 'within nerve: takes the risk');
    assert.ok(d.mult * 1.2 < d.atk, 'setup: attack outgrows HP'); comfortTo(h, baseThreat(weakest) * d.mult * d.nerve * 1.2); assert.equal(g.autoHuntPick(h.id), null, 'AI judges the real attack, not the HP multiplier');
    const g0 = createGame(), h0 = g0.state.hunters[1]; comfortTo(h0, baseThreat(weakest) * 0.9); assert.ok(allHard(g0, h0), '初級 setup'); assert.equal(g0.autoHuntPick(h0.id), null, '初級 keeps the old stay-home rule'); }
  // 撤退預留的秒數 × nerve:同樣的血量與魔物,初級先撤,噩夢的獵人留下來打
  { const d = DIFFICULTIES[4], taskAt = difficulty => { const g = createGame(), h = isolate(g), c = regionCenter('meadow'); g.state.difficulty = difficulty; g.state.spawnTimer = 0; g.state.regionSpawn = {};
      Object.assign(h, { x: c.x, z: c.z, inTown: false, huntRegion: 'meadow', autoHunt: false, status: '出征中', targetId: null, lastTownVisit: 0 }); h.hp = Math.round(h.maxHp * 0.6);
      const incoming = h.hp / (4 * (1 + d.nerve) / 2), attack = Math.round(incoming / 2 * (1.8 / MONSTER_ATTACK_RATE) + h.defense * 0.7);   // 剩餘血量落在「4 秒 × nerve」與「4 秒」的傷害之間
      g.state.enemies = [1.2, -1.2].map((dx, i) => ({ id: 'e-nerve-' + i, type: 'goat', x: c.x + dx, z: c.z, hp: 999, maxHp: 999, attack, attackTimer: 9, age: 0, regionId: 'meadow', homeX: c.x + dx, homeZ: c.z })); g.tick(0.1); return h.task; };
    assert.equal(taskAt(0), 'service', '初級 keeps the 4-second retreat margin'); assert.equal(taskAt(4), null, '噩夢 hunters hold their ground longer'); }
  // 舊存檔:魔物身上存的是舊攻擊,讀檔照新倍率重算;難度保留、可以自由調低
  { const d = DIFFICULTIES[4], g = unlocked(d), save = g.serialize(), risk = g.regionInfo('mountain').risk;
    for (const e of save.enemies) e.attack = Math.round(ENEMIES[e.type].attack * d.mult * risk);
    const old = createGame(save); assert.equal(old.state.difficulty, 4, 'old save keeps its difficulty'); assert.ok(old.state.enemies.length > 0);
    for (const e of old.state.enemies) assert.equal(e.attack, Math.round(ENEMIES[e.type].attack * (d.atk * old.regionInfo(e.regionId).risk)), 'old save gets the new attack');
    assert.equal(old.setDifficulty(0).ok, true, 'difficulty can be lowered freely');
    for (const e of old.state.enemies) assert.equal(e.attack, Math.round(ENEMIES[e.type].attack * old.regionInfo(e.regionId).risk), '初級 attack is back to base'); }
  const ui = fs.readFileSync(new URL('./src/pixel-ui.js', import.meta.url), 'utf8');
  assert.ok(ui.includes('<dt>魔物攻擊</dt><dd>×${d.atk}</dd>'), 'difficulty card shows the attack multiplier'); assert.ok(ui.includes('<dt>魔物生命</dt><dd>×${d.mult}</dd>'), 'difficulty card shows the HP multiplier');
}

// 2026-11-18 獵人倒下的回報:講清楚倒在哪、被誰打倒;切換難度重新計算
{
  const g = createGame(), h = g.state.hunters[0];
  assert.deepEqual(g.downReport(), { count: 0, place: null, foe: null }, 'no downs yet');
  h.hp = 0; g.tick(0.1);
  assert.equal(h.task, 'revive', 'downed hunter waits for the sanctuary');
  const r = g.downReport(); assert.equal(r.count, 1); assert.ok(r.place, 'report names the place'); assert.equal(r.foe, null, 'no attacker recorded when nothing hit them');
  assert.ok(g.state.log.some(l => l.text.includes(h.name) && l.text.includes(r.place) && l.text.includes('送回復活聖所')), 'log says where the hunter fell');
  g.state.time += 241; assert.equal(g.downReport().count, 0, 'report only covers the last game day');
  const f = createGame(), v = f.state.hunters[0]; v.hp = 0; f.tick(0.1); v.rebirths = 10; assert.equal(f.setDifficulty(1).ok, true); assert.equal(f.downReport().count, 0, 'changing difficulty starts a fresh report');
  const src = fs.readFileSync(new URL('./src/pixel-game.js', import.meta.url), 'utf8'); assert.ok(src.includes('else died(t, ph.by);'), 'monster hits pass the attacker to died()');
}

// Save export / import validation, round-trip fidelity, legacy migration, and wanderer sanitization.
{
  const g = createGame(), s = g.state;
  s.gold = 45678; s.gems = 321; s.wood = 987; s.ore = 654; s.time = 240 * 11 + 65;
  s.speed = 3; s.region = 'snow'; s.visitedRegions = ['village', 'meadow', 'forest', 'snow'];
  s.buildings.hall = 4; s.buildings.forge = 4; s.buildings.house = 3; s.buildings.dungeon = 2; s.buildings.training = 2; s.buildings.academy = 2; s.buildings.enhancement = 2;
  s.stocks.food = 77; s.stocks.drink = 66;
  g.setCraftTarget('food', 40); g.setCraftTarget('bandage', 25);
  g.setTradeRequest('ore', 120); g.setTradeStanding('ore', true);
  g.setAutoJunk('salvage');
  g.setRegionDensity('meadow', 1); g.setRegionDensity('snow', 3);
  g.setSetting('quality', 'low'); g.setSetting('dpr', '1'); g.setSetting('fps', 60); g.setSetting('shadows', false); g.setSetting('night', false); assert.equal(s.settings.night, undefined, 'the removed night setting is ignored'); g.setSetting('shake', false); g.setSetting('uiScale', 1.15);
  s.gearStock.sword[3] = 2; s.gearStock.chest[4] = 1;
  s.gearStorage.push({ uid: 'custom1', itemId: 'craft_chest', grade: 4 }, { uid: 'custom2', itemId: 'craft_sword', grade: 3 });
  s.codex = { sprout: 42, yeti: 9 };
  s.wanderKills = 135; s.wanderDowns = 7;
  s.counts.autoJunk = 19; s.counts.autoJunkGold = 840; s.counts.promoted = 3; s.counts.matSold = 5; s.counts.gemsBought = 2; s.counts.tradeGold = 2500; s.counts.wandererPurchases = 41; s.counts.skills = 88;
  s.hunters[0].name = '自訂勇者'; s.hunters[0].gender = 'f'; s.hunters[0].level = 42; s.hunters[0].rebirths = 5; s.hunters[0].skillLevel = 4; s.hunters[0].weaponLevel = 6; s.hunters[0].gold = 3456;
  s.hunters[0].gear.weapon = { uid: 'gw1', itemId: craftWeaponFor(s.hunters[0].classId), grade: 4 };
  s.hunters[0].gear.helm = null;
  s.difficulty = 2;
  s.dungeon.bestFloor = 14; s.dungeon.startFloor = 10; s.dungeon.auto = true;
  const dgParty = s.hunters.slice(0, 3).map(h => h.id);
  const arParty = s.hunters.slice(2, 5).map(h => h.id);
  s.dungeon.hunterIds = [...dgParty];
  s.arena.wins = 17; s.arena.losses = 4; s.arena.hunterIds = [...arParty];
  g.setDispatchTeam(1, { ids: [s.hunters[0].id, s.hunters[1].id], region: 'snow' });
  g.pilotStart(s.hunters[0].id);

  // Export payload strips transient pilot & wanderer routes, and round-trips cleanly via JSON string (even with UTF-8 BOM).
  const exported = g.serialize();
  assert.equal(exported.pilot, null, 'serialize strips active pilot');
  assert.ok(exported.wanderers.every(w => !('route' in w)), 'serialize strips wanderer routes');
  exported.savedAt = 1795130000000; exported.exportedAt = 1795130000000;
  const bomJson = '\uFEFF' + JSON.stringify(exported);

  const info = inspectSave(bomJson);
  assert.equal(info.ok, true, 'inspectSave accepts exported JSON with BOM');
  assert.equal(info.summary.version, 4); assert.equal(info.summary.migrated, false);
  assert.equal(info.summary.time, 240 * 11 + 65); assert.equal(info.summary.day, undefined); assert.equal(info.summary.gold, 45678); assert.equal(info.summary.gems, 321);
  assert.equal(info.summary.hall, 4); assert.equal(info.summary.bestFloor, 14); assert.equal(info.summary.hunters, s.hunters.length);
  assert.equal(info.summary.savedAt, 1795130000000);

  // createGame(JSON string) must restore settings & regionDensity too.
  const fromStr = createGame(bomJson);
  assert.deepEqual(fromStr.state.settings, s.settings, 'createGame(jsonString) restores settings');
  assert.deepEqual(fromStr.state.regionDensity, s.regionDensity, 'createGame(jsonString) restores regionDensity');

  // Invalid save must NOT leak settings/regionDensity in createGame().
  const rejected = createGame({ version: 99, settings: { quality: 'low', fps: 60 }, regionDensity: { meadow: 3 } });
  assert.equal(rejected.state.settings.quality, 'high', 'rejected save does not leak settings');
  assert.equal(rejected.state.regionDensity.meadow, 2, 'rejected save does not leak regionDensity');

  // loadSave keeps state object identity and restores every single field cleanly.
  const target = createGame(), sameRef = target.state;
  const loaded = target.loadSave(bomJson);
  assert.equal(loaded.ok, true, 'loadSave succeeds on valid exported JSON');
  assert.equal(target.state, sameRef, 'loadSave preserves game.state object identity');
  const ts = target.state;
  assert.equal(ts.gold, 45678); assert.equal(ts.gems, 321); assert.equal(ts.time, 240 * 11 + 65); assert.equal(ts.speed, 3); assert.equal(ts.region, 'snow');
  assert.equal(ts.buildings.hall, 4); assert.equal(ts.buildings.forge, 4); assert.equal(ts.buildings.dungeon, 2);
  assert.equal(ts.stocks.food, 77); assert.equal(ts.craftTargets.food, 40); assert.equal(ts.craftTargets.bandage, 25);
  assert.equal(ts.tradeRequests.ore, 120); assert.equal(ts.tradeStanding.ore, true); assert.equal(ts.autoJunk, 'salvage');
  assert.deepEqual(ts.regionDensity, s.regionDensity, 'loadSave restores regionDensity');
  assert.deepEqual(ts.settings, s.settings, 'loadSave restores settings');
  assert.equal(ts.gearStock.sword[3], 2); assert.equal(ts.gearStock.chest[4], 1);
  assert.deepEqual(ts.gearStorage.map(x => [x.itemId, x.grade || 1]), [['craft_chest', 4], ['craft_sword', 3]]);
  assert.deepEqual(ts.codex, { sprout: 42, yeti: 9 });
  assert.equal(ts.wanderKills, 135, 'wanderKills survives export/import');
  assert.equal(ts.wanderDowns, 7, 'wanderDowns survives export/import');
  for (const [k, v] of [['autoJunk', 19], ['autoJunkGold', 840], ['promoted', 3], ['matSold', 5], ['gemsBought', 2], ['tradeGold', 2500], ['wandererPurchases', 41], ['skills', 88]]) {
    assert.equal(ts.counts[k], v, `dynamic count ${k} survives export/import`);
  }
  assert.equal(ts.hunters[0].name, '自訂勇者'); assert.equal(ts.hunters[0].gender, 'f'); assert.equal(ts.hunters[0].level, 42);
  assert.equal(ts.hunters[0].rebirths, 5); assert.equal(ts.hunters[0].gear.weapon.grade, 4); assert.equal(ts.hunters[0].gear.helm, null);
  assert.equal(ts.difficulty, 2);
  assert.equal(ts.dungeon.bestFloor, 14); assert.equal(ts.dungeon.startFloor, 10); assert.equal(ts.dungeon.auto, true);
  assert.deepEqual(ts.dungeon.hunterIds, dgParty, 'inactive dungeon party survives export/import');
  assert.equal(ts.arena.wins, 17); assert.equal(ts.arena.losses, 4);
  assert.deepEqual(ts.arena.hunterIds, arParty, 'inactive arena party survives export/import');
  assert.deepEqual(ts.dispatchTeams[1].ids, [s.hunters[0].id, s.hunters[1].id]); assert.equal(ts.dispatchTeams[1].region, 'snow');
  assert.equal(ts.pilot, undefined, 'imported save does not enter pilot mode');
  run(target, 30, false, assertFiniteEconomy);

  // Invalid inputs are strictly rejected without mutating live game state.
  const snapBefore = JSON.stringify(target.serialize());
  for (const [label, badIn] of [
    ['empty string', ''],
    ['bad json', '{not json'],
    ['array', '[1,2,3]'],
    ['v1 3D save', { version: 1, gold: 999, buildings: { hall: 1 }, hunters: [{ classId: 'paladin' }] }],
    ['unknown version', { version: 99, gold: 999, buildings: { hall: 1 }, hunters: [{ classId: 'paladin' }] }],
    ['unrelated v4 object', { version: 4, name: 'some-config' }],
    ['missing hall', { version: 4, gold: 999, buildings: {}, hunters: [{ classId: 'paladin' }] }],
    ['empty hunters', { version: 4, gold: 999, buildings: { hall: 1 }, hunters: [] }],
    ['only unknown hunter class', { version: 4, gold: 999, buildings: { hall: 1 }, hunters: [{ classId: 'ghost' }] }],
    ['missing core numbers', { version: 4, buildings: { hall: 1 }, hunters: [{ classId: 'paladin' }] }],
  ]) {
    assert.equal(inspectSave(badIn).ok, false, `inspectSave rejects ${label}`);
    assert.equal(target.loadSave(badIn).ok, false, `loadSave rejects ${label}`);
  }
  assert.match(inspectSave({ version: 1 }).error, /v1/, 'v1 save gives clear incompatibility message');
  assert.equal(JSON.stringify(target.serialize()), snapBefore, 'failed loadSave leaves live state untouched');

  // Legacy v2 & v3 saves import cleanly through loadSave (and caller object with ranger/witchhunter is not mutated).
  const v2 = createGame().serialize();
  v2.version = 2; v2.gold = 8888; v2.hunters[0].classId = 'ranger'; v2.hunters[0].equipment = { weapon: true, armor: true }; delete v2.hunters[0].gear;
  const v2Info = inspectSave(v2);
  assert.equal(v2Info.ok, true); assert.equal(v2Info.summary.migrated, true); assert.equal(v2Info.summary.version, 2);
  assert.equal(v2.hunters[0].classId, 'ranger', 'inspectSave does not mutate caller input');
  const v2Game = createGame(); assert.equal(v2Game.loadSave(v2).ok, true);
  assert.equal(v2Game.state.version, 4); assert.equal(v2Game.state.gold, 8888); assert.equal(v2Game.state.hunters[0].classId, 'archer');
  assert.equal(v2.hunters[0].classId, 'ranger', 'loadSave does not mutate caller input');

  // Corrupted wanderers (invalid rarity, XSS name, NaN stats) never crash restore or loadSave.
  const hostileW = createGame().serialize();
  hostileW.wanderers = [{ id: 'w99', classId: 'paladin', name: '<img src=x>', rarity: 'invalid_rarity', level: NaN, hp: -50, gold: -10, x: Infinity, z: NaN, inventory: null }];
  const hwGame = createGame();
  assert.equal(hwGame.loadSave(hostileW).ok, true, 'loadSave sanitizes corrupted wanderers instead of crashing');
  assert.ok(!hwGame.state.wanderers[0].name.includes('<'), 'wanderer name is sanitized');
  assert.ok(Number.isFinite(hwGame.state.wanderers[0].hp) && Number.isFinite(hwGame.state.wanderers[0].maxHp) && hwGame.state.wanderers[0].gold >= 0);
  run(hwGame, 10, false, assertFiniteEconomy);
}

// ── 6 Classes × 14 Archetypes × 4 Skills + 11 Statuses + traveler migration (2026-11-22) ──
{
  const { SPECS, SPEC_BY_ID, STATUS_DEFS, specsOf, specOf, unlockedSkills, skillSlotMult, skillSlotCd } = await import('./src/pixel-skills.js');
  const { LIVE_FX_IDS, hasLiveFx } = await import('./src/pixelfx-runtime.js');

  assert.equal(CLASSES.length, 6, '6 core classes (traveler removed)');
  assert.equal(CLASSES.some(c => c.id === 'traveler'), false, 'traveler is not in CLASSES');
  assert.equal(SPECS.length, 14, '14 Academy archetypes');
  assert.equal(Object.keys(STATUS_DEFS).length, 11, '11 status effects defined');
  assert.ok(LIVE_FX_IDS.length >= 78, `live pixelfx registry loaded (${LIVE_FX_IDS.length} effects)`);

  // Every archetype skill fxId/secondaryFxId/warpFxId/killFxId/nukeFxId & status fxId exists in LIVE_FX_IDS
  for (const sp of SPECS) {
    assert.equal(sp.skills.length, 4, `${sp.id} has 4 skills`);
    for (let i = 0; i < 4; i++) {
      const sk = sp.skills[i];
      assert.equal(sk.slot, i, `${sk.id} slot index matches`);
      assert.ok(hasLiveFx(sk.fxId), `${sk.id} fxId ${sk.fxId} exists in live runtime`);
      if (sk.secondaryFxId) assert.ok(hasLiveFx(sk.secondaryFxId), `${sk.id} secondaryFxId ${sk.secondaryFxId} exists`);
      if (sk.warpFxId) assert.ok(hasLiveFx(sk.warpFxId), `${sk.id} warpFxId ${sk.warpFxId} exists`);
      if (sk.killFxId) assert.ok(hasLiveFx(sk.killFxId), `${sk.id} killFxId ${sk.killFxId} exists`);
      if (sk.nukeFxId) assert.ok(hasLiveFx(sk.nukeFxId), `${sk.id} nukeFxId ${sk.nukeFxId} exists`);
      if (sk.status) assert.ok(STATUS_DEFS[sk.status], `${sk.id} status ${sk.status} exists`);
      if (sk.selfStatus) assert.ok(STATUS_DEFS[sk.selfStatus], `${sk.id} selfStatus ${sk.selfStatus} exists`);
    }
  }
  for (const st of Object.values(STATUS_DEFS)) {
    assert.ok(hasLiveFx(st.fxId), `status ${st.id} fxId ${st.fxId} exists in live runtime`);
  }

  // Legacy traveler save migrates cleanly to berserker with starter gear
  const leg = createGame().serialize();
  leg.hunters[0].classId = 'traveler';
  leg.hunters[0].gear = { weapon: null, helm: { uid: 'g99', itemId: 'trav_helm' }, chest: { uid: 'g98', itemId: 'trav_chest' } };
  const mig = createGame(leg);
  assert.equal(mig.state.hunters[0].classId, 'berserker', 'legacy traveler migrates to berserker');
  assert.equal(specOf(mig.state.hunters[0]).id, 'berserker_fury', 'migrated hunter gets berserker default spec');
  assert.ok(mig.state.hunters[0].gear.weapon, 'migrated hunter receives starter weapon');

  // Spec switching gating, free switch, unlock milestones, rebirth awakening & save persistence
  const g = createGame();
  const mage = g.state.hunters.find(h => h.classId === 'sorcerer');
  assert.equal(specsOf('sorcerer').length, 4, 'sorcerer has 4 elemental archetypes');
  assert.equal(specOf(mage).id, 'sorcerer_fire', 'sorcerer starts in Fire spec');
  assert.equal(unlockedSkills(mage).length, 1, 'Lv.0 unlocks only S1');
  assert.equal(g.setHunterSpec(mage.id, 'sorcerer_frost').ok, false, 'blocked before Academy built');
  g.state.gold += 5000; g.state.ore += 500;
  assert.equal(g.construct('academy').ok, true);
  assert.equal(g.setHunterSpec(mage.id, 'sorcerer_frost').ok, false, 'blocked before skillLevel >= 1');
  assert.equal(g.learnSkill(mage.id).ok, true);
  assert.equal(mage.skillLevel, 1);
  const goldBeforeSwitch = g.state.gold;
  assert.equal(g.setHunterSpec(mage.id, 'sorcerer_frost').ok, true, 'free switch once Academy + Lv.1');
  assert.equal(g.state.gold, goldBeforeSwitch, 'switching archetype costs 0 gold');
  assert.equal(g.setHunterSpec(mage.id, 'berserker_fury').ok, false, 'cross-class archetype rejected');
  // Unlock milestones: Lv.0->1, Lv.2->2, Lv.4->3, Lv.5->4
  mage.skillLevel = 2; assert.equal(unlockedSkills(mage).length, 2, 'Lv.2 unlocks S1-S2');
  mage.skillLevel = 4; assert.equal(unlockedSkills(mage).length, 3, 'Lv.4 unlocks S1-S3');
  mage.skillLevel = 5; assert.equal(unlockedSkills(mage).length, 4, 'Lv.5 unlocks S1-S4');
  // Rebirth >= 1 boosts S4 mult and shortens S4 CD
  const s4 = specOf(mage).skills[3];
  const m0 = skillSlotMult(mage, s4), c0 = skillSlotCd(mage, s4);
  mage.rebirths = 1;
  assert.ok(skillSlotMult(mage, s4) > m0, 'Rebirth boosts S4 multiplier');
  assert.ok(skillSlotCd(mage, s4) < c0, 'Rebirth reduces S4 cooldown');
  // Save round-trip preserves spec
  const reloaded = createGame(g.serialize());
  const mage2 = reloaded.state.hunters.find(h => h.id === mage.id);
  assert.equal(mage2.spec, 'sorcerer_frost', 'hunter archetype persists across save/load');

  // Combat mechanics: band hit (ice_spikes), freeze, cleanse, revive, black hole pull, time stop, execute, kill-CD-reset
  const C = regionCenter('meadow');
  const gc = createGame();
  gc.state.buildings.academy = 1;
  gc.state.enemies = []; gc.state.spawnTimer = -999; gc.state.regionSpawn = {};
  const protoE = createGame().state.enemies.find(e => e.regionId === 'meadow');
  const mkFoe = (id, x, z, hp = 500) => ({ ...protoE, id, x, z, hp, maxHp: hp, attack: 10, attackTimer: 1, rewarded: false, statuses: {}, buffs: {} });

  // 1) Frost Mage pilot S2 (band ice_spikes) + S3 (frost_nova freeze)
  const fm = gc.state.hunters.find(h => h.classId === 'sorcerer');
  fm.skillLevel = 5; fm.spec = 'sorcerer_frost'; fm.x = C.x; fm.z = C.z; fm.hp = fm.maxHp; fm.attack = 40;
  const f1 = mkFoe('f1', C.x + 2, C.z, 500), f2 = mkFoe('f2', C.x + 4.5, C.z, 500), fSide = mkFoe('f3', C.x + 2, C.z + 3, 500);
  gc.state.enemies = [f1, f2, fSide];
  gc.pilotStart(fm.id);
  fm.skillCds = [0, 0, 0, 0];
  const psInfo = gc.pilotSkills();
  assert.equal(psInfo.slots.length, 4, 'pilotSkills reports all 4 slots');
  assert.equal(psInfo.slots.every(s => s.unlocked), true, 'Lv.5 pilot has all 4 slots unlocked');
  assert.equal(gc.pilotCastSlot(1).ok, true, 'pilot casts S2 ice_spikes band');
  assert.equal(f1.hp, 500, 'ice_spikes waits for animation impact before damaging');
  for (let i = 0; i < 8; i++) gc.tick(0.05);
  assert.ok(f1.hp < 500 && f2.hp < 500, 'ice_spikes band hits aligned enemies up to 6 units');
  assert.equal(fSide.hp, 500, 'ice_spikes band skips off-axis enemy');
  assert.ok(f1.statuses.slowed, 'ice_spikes applies slowed');
  assert.ok(gc.state.effects.some(e => e.type === 'livefx' && e.fxId === 'ice/ice-spikes-iso'), 'ice_spikes emits livefx');
  fm.skillCds = [0, 0, 0, 0];
  assert.equal(gc.pilotCastSlot(2).ok, true, 'pilot casts S3 frost_nova');
  for (let i = 0; i < 8; i++) gc.tick(0.05);
  assert.ok(f1.statuses.frozen, 'frost_nova freezes nearby enemies');

  // 2) Priest Light S2 (healing_bloom cleanse) + S4 (resurrection)
  const pr = gc.state.hunters.find(h => h.classId === 'priest');
  const ally = gc.state.hunters.find(h => h.classId === 'berserker');
  pr.skillLevel = 5; pr.spec = 'priest_light'; pr.x = C.x; pr.z = C.z; pr.hp = pr.maxHp;
  ally.x = C.x + 1.5; ally.z = C.z; ally.hp = Math.round(ally.maxHp * 0.5); ally.statuses = { poisoned: { left: 5, stacks: 1, atk: 10, tick: 0 } };
  gc.pilotStart(pr.id);
  pr.skillCds = [0, 0, 0, 0];
  assert.equal(gc.pilotCastSlot(1).ok, true, 'priest casts healing_bloom');
  assert.equal(ally.statuses.poisoned, undefined, 'healing_bloom cleanses debuffs');
  ally.hp = 0; ally.task = 'revive'; ally.reviveTimer = 8;
  pr.skillCds = [0, 0, 0, 0];
  assert.equal(gc.pilotCastSlot(3).ok, true, 'priest casts resurrection');
  assert.ok(ally.hp > 0 && ally.task !== 'revive', 'resurrection revives downed ally in radius');

  // 3) Shadow Priest S4 (black_hole pull)
  assert.equal(gc.setHunterSpec(pr.id, 'priest_shadow').ok, true);
  const fPull = mkFoe('fp', C.x + 3.0, C.z + 2.5, 600);
  const fCenter = mkFoe('fc', C.x + 1.5, C.z, 600);
  gc.state.enemies = [fCenter, fPull];
  const distBefore = Math.hypot(fPull.x - fCenter.x, fPull.z - fCenter.z);
  pr.skillCds = [0, 0, 0, 0];
  assert.equal(gc.pilotCastSlot(3).ok, true, 'shadow priest casts black_hole');
  for (let i = 0; i < 12; i++) gc.tick(0.05);
  assert.ok(Math.hypot(fPull.x - fCenter.x, fPull.z - fCenter.z) < distBefore, 'black_hole pulls nearby enemies toward center');

  // 4) Void Assassin S4 execute (<40% HP) + Reaper Assassin S4 kill-CD-reset
  const as = gc.state.hunters.find(h => h.classId === 'assassin');
  as.skillLevel = 5; as.x = C.x; as.z = C.z; as.hp = as.maxHp; as.attack = 50;
  assert.equal(gc.setHunterSpec(as.id, 'assassin_void').ok, true);
  const fHigh = mkFoe('fh', C.x + 1.2, C.z, 1000), fLow = mkFoe('fl', C.x + 1.4, C.z, 1000);
  fLow.hp = 350;   // 35% < 40% execute threshold
  gc.state.enemies = [fHigh, fLow];
  gc.pilotStart(as.id);
  as.skillCds = [0, 0, 0, 0];
  assert.equal(gc.pilotCastSlot(3).ok, true, 'void assassin casts eclipse_exec');
  for (let i = 0; i < 10; i++) gc.tick(0.05);
  assert.ok((350 - fLow.hp) > (1000 - fHigh.hp), 'eclipse_exec deals higher execute damage below 40% HP');

  assert.equal(gc.setHunterSpec(as.id, 'assassin_reaper').ok, true);
  const fWeak = mkFoe('fw', C.x + 1.2, C.z, 20);
  gc.state.enemies = [fWeak];
  as.skillCds = [8, 0, 0, 0]; as.skillCd = 8; as._skillCdShadow = 8;
  assert.equal(gc.pilotCastSlot(3).ok, true, 'reaper assassin casts scythe_reap');
  for (let i = 0; i < 10; i++) gc.tick(0.05);
  assert.ok(as.skillCds[0] <= 4.1, `scythe_reap kill refunds 50% of S1 CD (got ${as.skillCds[0]})`);
  gc.pilotStop();

  // 5) Smart AI band aiming (prefers line hitting 2 monsters over 1) + charmed infighting + dgForecast multi-skill sync
  const aiG = createGame();
  aiG.state.buildings.academy = 1; aiG.state.spawnTimer = -999; aiG.state.regionSpawn = {};
  const aimMage = aiG.state.hunters.find(h => h.classId === 'sorcerer');
  aimMage.skillLevel = 5; aimMage.spec = 'sorcerer_frost'; aimMage.x = C.x; aimMage.z = C.z; aimMage.hp = aimMage.maxHp; aimMage.attack = 40;
  aimMage.huntRegion = 'meadow'; aimMage.inTown = false; aimMage.task = null; aimMage.route = [];
  aimMage.attackTimer = 0; aimMage.skillCds = [9, 0, 9, 9]; aimMage.skillCd = 9; aimMage._skillCdShadow = 9;
  const soloE = mkFoe('solo', C.x - 2.0, C.z, 500);
  const lineA = mkFoe('lineA', C.x + 2.2, C.z, 500), lineB = mkFoe('lineB', C.x + 4.4, C.z, 500);
  aimMage.targetId = soloE.id;
  aiG.state.enemies = [soloE, lineA, lineB];
  aiG.tick(0.05);
  for (let i = 0; i < 8; i++) aiG.tick(0.05);
  assert.ok(lineA.hp < 500 && lineB.hp < 500, 'AI smart-aims ice_spikes band through the 2-enemy line instead of the single target');

  // Charmed non-boss monster attacks a nearby monster instead of hunters
  const chA = mkFoe('chA', C.x + 2.0, C.z + 2.0, 300), chB = mkFoe('chB', C.x + 3.2, C.z + 2.0, 300);
  chA.statuses = { charmed: { left: 3, stacks: 1, atk: 10, srcId: aimMage.id, tick: 0 } };
  chA.attack = 30; chA.attackTimer = 0;
  aiG.state.enemies = [chA, chB];
  aiG.state.hunters = []; aiG.state.wanderers = [];
  aiG.tick(0.05); aiG.tick(0.05); aiG.tick(0.05);
  assert.ok(chB.hp < 300, `charmed monster infights nearby monster (${chB.hp}/300)`);

  // dgForecast sync: Lv.5 party with unlocked S1-S4 projects higher clear safety/reach than Lv.0 party
  const dgA = createGame(), dgB = createGame();
  dgA.state.buildings.dungeon = 1; dgB.state.buildings.dungeon = 1;
  dgA.state.buildings.academy = 1; dgB.state.buildings.academy = 1;
  dgA.state.dungeon.bestFloor = 25; dgB.state.dungeon.bestFloor = 25;
  for (const h of dgA.state.hunters) { h.level = 20; h.skillLevel = 0; h.hp = h.maxHp; }
  for (const h of dgB.state.hunters) { h.level = 20; h.skillLevel = 5; h.hp = h.maxHp; }
  const rec0 = dgA.recommendDungeonParty(10), rec5 = dgB.recommendDungeonParty(10);
  assert.ok(rec5.ok && rec0.ok && rec5.floor > rec0.floor, `dgForecast credits unlocked S1-S4 (Lv.5 floor ${rec5.floor} > Lv.0 floor ${rec0.floor})`);
}

// ── 2026-11-23 聖騎士技能:聖盾減免確實計算、聖盾跟著人走、荊棘聖甲、審判巨錘落點與範圍、長槍橫掃依武器換招 ──
{
  const { heroSkills, skillFor, weaponItemOf, heroWeaponType, SPEC_BY_ID, SPECS } = await import('./src/pixel-skills.js');
  const { WEAPON_TYPES, weaponTypeOf, CLASS_WEAPON_TYPES, canWield, CRAFT_WEAPON_ITEMS } = await import('./src/pixel-data.js');
  const { hasLiveFx } = await import('./src/pixelfx-runtime.js');
  const C = regionCenter('meadow');
  const protoE = (() => { const es = createGame().state.enemies; return es.find(e => e.regionId === 'meadow' && e.type === 'mole') || es.find(e => e.regionId === 'meadow'); })();   // 釘在鼴鼠:開局流浪英雄改動會讓亂數換一隻原型
  const mkFoe = (id, x, z, hp = 5000, atk = 60) => ({ ...protoE, id, x, z, hp, maxHp: hp, attack: atk, attackTimer: 0, rewarded: false, statuses: {}, buffs: {}, engaged: false, slotFor: null, tauntBy: null });
  // 一位手動操控中的聖騎士(AI 不動他),身邊一隻會打人的魔物;回傳第一下打中時扣的血
  const arena1 = (spec = 'paladin_aegis') => {
    const g = createGame(); g.state.spawnTimer = -999; g.state.regionSpawn = {}; g.state.wanderers = [];
    const pal = g.state.hunters.find(h => h.classId === 'paladin');
    g.state.hunters = [pal];
    Object.assign(pal, { x: C.x, z: C.z, hp: pal.maxHp, satiety: 100, stamina: 100, mood: 100, task: null, route: [], inTown: false, skillLevel: 5, spec, statuses: {}, buffs: {} });
    assert.equal(g.pilotStart(pal.id).ok, true);
    return { g, pal };
  };
  const firstHit = (g, pal, foe) => {
    g.state.enemies = [foe]; const hp0 = pal.hp;
    for (let i = 0; i < 40 && pal.hp === hp0; i++) g.tick(0.02);
    return hp0 - pal.hp;
  };
  // 1) 野外近戰:有聖盾 = (1 − dr) × 沒聖盾,擋掉的量記在 buff 上、浮出「減免 N」,傷害數字顯示實際值
  const base = (() => { const { g, pal } = arena1(); return firstHit(g, pal, mkFoe('m0', C.x + 1.2, C.z)); })();
  assert.ok(base > 10, `unshielded field hit lands (${base})`);
  {
    const { g, pal } = arena1(); pal.buffs.shield = { val: 0.3, left: 4, at: 0, prevented: 0 };
    const dmg = firstHit(g, pal, mkFoe('m0', C.x + 1.2, C.z));
    assert.equal(dmg, Math.max(1, Math.round(base * 0.7)), `field melee with 30% shield = round(0.7 × ${base}) (got ${dmg})`);
    assert.equal(pal.buffs.shield.prevented, base - dmg, 'prevented amount recorded on the shield buff');
    assert.ok(g.state.effects.some(e => e.type === 'block' && e.text === `減免 ${base - dmg}`), 'floating 減免 N text shown on the shielded hunter');
    assert.equal(g.state.effects.filter(e => e.type === 'hit').at(-1).value, dmg, 'the delayed hit number shows the reduced (real) damage');
  }
  // 2) 聖盾到期後就不再減免(buff 會倒數消失)
  {
    const { g, pal } = arena1(); pal.buffs.shield = { val: 0.3, left: 0.15, at: 0, prevented: 0 };
    g.state.enemies = []; for (let i = 0; i < 10; i++) g.tick(0.02);
    assert.equal(pal.buffs.shield, undefined, 'shield buff expires');
    assert.equal(firstHit(g, pal, mkFoe('m0', C.x + 1.2, C.z)), base, 'after expiry the hit is full damage again');
  }
  // 3) 持續傷害(流血)也吃聖盾
  {
    const tickDot = (shield) => { const { g, pal } = arena1(); g.state.enemies = [];
      if (shield) pal.buffs.shield = { val: 0.3, left: 9, at: 0, prevented: 0 };
      pal.statuses.bleeding = { left: 5, stacks: 1, atk: 1000, tick: 0.99, stamp: 0 }; const hp0 = pal.hp; g.tick(0.02); return { d: hp0 - pal.hp, pal }; };
    const a = tickDot(false), b = tickDot(true);
    assert.ok(a.d > 1, `bleed tick lands (${a.d})`);
    assert.equal(b.d, Math.max(1, Math.round(a.d * 0.7)), `bleed tick with shield = round(0.7 × ${a.d}) (got ${b.d})`);
    assert.equal(b.pal.buffs.shield.prevented, a.d - b.d);
  }
  // 4) 施放聖盾祈禱:範圍內隊友＋流浪英雄都套上;光罩改由畫面跟隨(followBuff),流浪英雄的聖盾也會到期
  {
    const { g, pal } = arena1(); const w = createGame().state.wanderers[0];
    Object.assign(w, { x: C.x + 2, z: C.z, hp: w.maxHp, task: null, route: [], buffs: {}, statuses: {} }); g.state.wanderers = [w]; g.state.enemies = [];
    pal.skillCds = [0, 0, 0, 0];
    assert.equal(g.pilotCastSlot(0).ok, true);
    assert.equal(pal.buffs.shield?.val, 0.3); assert.equal(w.buffs.shield?.val, 0.3, 'wanderer in radius gets the shield');
    const fx = g.state.effects.find(e => e.type === 'livefx' && e.fxId === 'holy/divine-shield-iso');
    assert.ok(fx && fx.followBuff === 'shield' && fx.shielded.includes(w.id), 'cast effect hands the visual to the follow-sync');
    for (let i = 0; i < 55; i++) g.tick(0.1);
    assert.equal(pal.buffs.shield, undefined); assert.equal(w.buffs.shield, undefined, 'wanderer shield expires too (was permanent before)');
  }
  // 5) 地下城:同一套減免,事件帶「block」
  {
    const g = createGame(); g.state.buildings.dungeon = 1; g.state.dungeon.cooldown = 0;
    const party = ['paladin', 'archer', 'priest'].map(c => g.state.hunters.find(h => h.classId === c));
    for (const h of party) Object.assign(h, { hp: h.maxHp, satiety: 100, stamina: 100, mood: 100, task: null, route: [], level: 10 });
    const run = (shield) => {
      const gg = createGame(g.serialize()); gg.state.dungeon.cooldown = 0;
      const ps = party.map(h => gg.state.hunters.find(q => q.id === h.id));
      assert.equal(gg.startDungeon(ps.map(h => h.id)).ok, true); for (const h of ps) h.route = [];
      gg.tick(0.1); for (const h of ps) { h.skillCd = 99; h.attackTimer = 99; h.skillCds = [99, 99, 99, 99]; }
      const d = gg.state.dungeon; for (const f of d.foes) { f.hp = f.maxHp = 1e6; f.timer = 99; f.attack = Math.round(ps[0].maxHp * 0.3 + ps[0].defense); f.ranged = false; } d.foes[0].timer = 0.05;
      assert.equal(d.phase, '戰鬥中');
      if (shield) ps[0].buffs = { shield: { val: 0.25, left: 9, at: 0, prevented: 0 } };
      const hp0 = ps[0].hp; gg.tick(0.1);
      return { lost: hp0 - ps[0].hp, ev: d.events.filter(e => e.k === 'block'), pal: ps[0] };
    };
    const a = run(false), b = run(true);
    assert.ok(a.lost > 10, `dungeon hit on the paladin lands (${a.lost})`);
    assert.equal(b.lost, Math.max(1, Math.round(a.lost * 0.75)), `dungeon hit with 25% shield = round(0.75 × ${a.lost}) (got ${b.lost})`);
    assert.equal(b.ev.at(-1)?.v, a.lost - b.lost, 'dungeon strip gets a block event with the prevented amount');
    assert.equal(b.pal.buffs.shield.prevented, a.lost - b.lost);
  }
  // 6) 荊棘聖甲:施放爆發特效在施法者、範圍 3.6;buff 期間畫面掛跟隨特效
  {
    const { g, pal } = arena1('paladin_crusader'); g.state.enemies = [mkFoe('t1', C.x + 1, C.z)]; pal.skillCds = [9, 9, 0, 9];
    assert.equal(g.pilotCastSlot(2).ok, true);
    assert.equal(pal.buffs.thorns?.val, 0.3);
    const fx = g.state.effects.find(e => e.type === 'livefx' && e.fxId === 'nature/thorn-aegis-burst-iso');
    assert.ok(fx && fx.casterAnchored && fx.reachWorld === 3.6, 'thorn burst is caster-anchored and drawn to the 3.6-tile radius');
    assert.ok(hasLiveFx('nature/thorn-aegis-iso') && hasLiveFx('holy/divine-shield-aura-iso'), 'follow modules registered');
  }
  // 7) 審判巨錘:特效錨在目標身上;傷害/暈眩/嘲諷都以目標為圓心 4.5 格
  {
    const sk = SPEC_BY_ID.paladin_crusader.skills[3];
    assert.equal(sk.radius, 4.5); assert.equal(sk.tauntRadius, 4.5); assert.equal(sk.delay, 0.39);
    const { g, pal } = arena1('paladin_crusader'); pal.skillCds = [9, 9, 9, 0];
    const tgt = mkFoe('tg', C.x + 3, C.z), inR = mkFoe('in', C.x + 3 + 4.4, C.z), outR = mkFoe('out', C.x + 3 + 4.7, C.z), behind = mkFoe('bh', C.x - 1.0, C.z);
    g.state.enemies = [tgt, inR, outR, behind];
    assert.equal(g.pilotCastSlot(3).ok, true);
    const fx = g.state.effects.find(e => e.type === 'livefx' && e.fxId === 'melee/judgment-hammer-iso');
    assert.ok(fx && !fx.casterAnchored, 'hammer effect is not caster-anchored');
    const aimed = [tgt, inR, outR, behind].find(e => e.x === fx.x && e.z === fx.z);
    assert.ok(aimed, 'hammer effect is anchored on an enemy (the aimed target)');
    assert.equal(fx.reachWorld, 4.5, 'shock wave drawn to the skill radius');
    const distAtCast = new Map([tgt, inR, outR, behind].map(e => [e.id, Math.hypot(e.x - fx.x, e.z - fx.z)]));
    assert.ok([tgt, inR, outR, behind].every(e => e.hp === 5000 && !e.tauntBy), 'judgment hammer does not damage or taunt before the 0.39s slam lands');
    for (let i = 0; i < 8; i++) g.tick(0.05);
    for (const e of [tgt, inR, outR, behind]) {
      const d = distAtCast.get(e.id);
      assert.equal(e.hp < 5000, d <= 4.5, `${e.id}: hit ⇔ within 4.5 of where the hammer lands (d=${d.toFixed(2)})`);
      assert.equal(e.tauntBy === pal.id, d <= 4.5, `${e.id}: taunt uses the same centre and radius`);
    }
  }
  // 8) 2026-11-24 武器類型(使用者:「聖騎士只能裝備錘 劍類是給狂戰士」):
  //    聖騎士長槍橫掃一格只剩震地掃(byWeaponType 只有 blunt,沒裝/不認得 → 也是震地掃);弧光斬給狂戰士(熔岩震地第 1 招,id 沿用 whirlwind_q);
  //    招式名稱不帶裝備名;職業武器限制;精鐵武器類型打造時就固定、名字 = 精鐵 + 類型
  {
    const sk = SPEC_BY_ID.paladin_crusader.skills[1];
    const ARC = '弧光斬', BLUNT = '震地掃';
    // 每把武器都有固定類型,類型都有中文名;每個職業的初始武器自己拿得動;精鐵武器五種類型、名字 = 精鐵 + 類型
    for (const [id, it] of Object.entries(EQUIPMENT)) if (it.slot === 'weapon') {
      assert.ok(it.wtype && WEAPON_TYPES[it.wtype], `${id} has a named weapon type`);
      for (const cid of Object.keys(CLASS_STARTER)) assert.equal(weaponTypeOf(id, cid), it.wtype, `${id}: type does not depend on who holds it`);
    }
    for (const [cid, set] of Object.entries(CLASS_STARTER)) assert.ok(canWield(set.weapon, cid), `${cid} can wield its starter weapon`);
    assert.deepEqual(CLASS_WEAPON_TYPES.paladin, ['blunt']); assert.deepEqual(CLASS_WEAPON_TYPES.berserker, ['sword']);
    assert.equal(CLASS_STARTER.paladin.weapon, 'paladin_hammer'); assert.equal(EQUIPMENT.paladin_hammer.name, '戰錘'); assert.equal(EQUIPMENT.paladin_hammer.look.weapon, 'novice_paladin_hammer');
    assert.equal(EQUIPMENT.berserk_axe.name, '長劍'); assert.equal(EQUIPMENT.berserk_axe.wtype, 'sword');
    assert.equal(EQUIPMENT.paladin_sword, undefined, 'the paladin sword is retired'); assert.equal(EQUIPMENT.craft_weapon, undefined, 'no untyped craft weapon any more');
    assert.deepEqual(Object.values(CRAFT_WEAPON_ITEMS).map(id => EQUIPMENT[id].name), ['精鐵長劍', '精鐵戰錘', '精鐵長弓', '精鐵法杖', '精鐵匕首']);
    assert.equal(gearItemView({ itemId: 'craft_hammer', grade: 5 }).name, '精鐵戰錘 Ⅴ', 'grade numeral is appended to the typed name');
    for (const [cid, types] of Object.entries(CLASS_WEAPON_TYPES)) for (const [t, item] of Object.entries(CRAFT_WEAPON_ITEMS)) assert.equal(canWield(item, cid), types.includes(t), `${cid} ${types.includes(t) ? 'can' : 'cannot'} wield ${item}`);
    assert.ok(!canWield('berserk_axe', 'paladin') && !canWield('craft_sword', 'paladin'), 'paladins cannot take swords');
    assert.ok(!canWield('paladin_hammer', 'berserker') && !canWield('craft_hammer', 'berserker'), 'berserkers cannot take hammers');
    assert.ok(canWield('craft_helm', 'paladin'), 'armour is not class-restricted');
    // 聖騎士:任何情況都是震地掃(用遊戲裡不存在的測試武器證明看的是類型)
    const ph = (itemId) => ({ classId: 'paladin', spec: 'paladin_crusader', skillLevel: 5, gear: itemId ? { weapon: { uid: 'x', itemId } } : {} });
    const TEST = { t_mace: 'blunt', t_blade: 'sword', t_bow: 'bow' };
    for (const [id, wtype] of Object.entries(TEST)) EQUIPMENT[id] = { id, name: id, slot: 'weapon', wtype, classId: null, tier: 'starter', stats: {}, look: {} };
    try {
      for (const [id, wtype] of Object.entries(TEST)) { assert.equal(heroWeaponType(ph(id)), wtype); assert.equal(skillFor(ph(id), sk).name, BLUNT, `paladin + ${wtype} → ${BLUNT}`); }
    } finally { for (const id of Object.keys(TEST)) delete EQUIPMENT[id]; }
    for (const id of ['paladin_hammer', 'craft_hammer', null, 'mystery']) {
      const v = skillFor(ph(id), sk);
      assert.equal(v.name, BLUNT, `paladin (${id}) → ${BLUNT}`); assert.equal(v.fxId, 'melee/iron-sweep-iso'); assert.ok(hasLiveFx(v.fxId));
      assert.deepEqual([v.id, v.slot, v.cd, v.unlockLv], ['spear_sweep', 1, 9, 2], `${id}: id/slot/cd/unlock unchanged`);
    }
    assert.equal(skillFor(ph('paladin_hammer'), sk).weaponType, 'blunt', 'byWeaponType still keyed by type (blunt)');
    // 狂戰士:熔岩震地第 1 招 = 弧光斬(id/冷卻/解鎖沿用旋風斬)
    const bsk0 = SPEC_BY_ID.berserker_quake.skills[0];
    assert.deepEqual([bsk0.id, bsk0.slot, bsk0.cd, bsk0.unlockLv, bsk0.name, bsk0.kind, bsk0.arcDeg, bsk0.radius, bsk0.fxId], ['whirlwind_q', 0, 9, 0, ARC, 'arc', 150, 2.6, 'melee/steel-arc-iso']);
    assert.ok(bsk0.knockback > 0 && bsk0.mult > 1.5, 'arc: more damage than the old whirlwind (150%) + knockback');
    assert.ok(hasLiveFx('melee/steel-arc-iso') && hasLiveFx('melee/holy-arc-iso'), 'steel arc registered; holy arc file still registered');
    assert.ok(!SPECS.some(sp => sp.skills.some(k => k.fxId === 'melee/holy-arc-iso' || Object.values(k.byWeaponType || {}).some(o => o.fxId === 'melee/holy-arc-iso'))), 'no skill uses holy-arc-iso any more');
    // 招式名稱與說明不帶裝備名(任何武器、任何流派)
    const EQUIP_WORDS = ['聖騎士劍', '精鐵', '聖劍', '戰錘', '長劍'];
    for (const sp of SPECS) for (const base of sp.skills) for (const it of [null, ...Object.keys(EQUIPMENT).filter(k => EQUIPMENT[k].slot === 'weapon')]) {
      const v = skillFor({ classId: sp.classId, spec: sp.id, gear: it ? { weapon: { itemId: it } } : {} }, base);
      for (const w of EQUIP_WORDS) assert.ok(!v.name.includes(w) && !(v.desc || '').includes(w), `${v.id} (${it}) name/desc has no equipment name "${w}"`);
    }
    const { g, pal } = arena1('paladin_crusader');
    assert.equal(weaponItemOf(pal), 'paladin_hammer', 'paladin starts with the 戰錘');
    assert.equal(g.pilotSkills().slots[1].name, BLUNT, 'pilot bar shows 震地掃');
    // 職業武器限制:倉庫裡的劍穿不上(原物留在倉庫),錘穿得上
    g.state.gearStorage.push({ uid: 'gx-sword', itemId: 'craft_sword', grade: 3 }, { uid: 'gx-ham', itemId: 'craft_hammer', grade: 3 });
    const sw = g.equipFromStorage(pal.id, 'gx-sword');
    assert.equal(sw.ok, false, 'paladin cannot equip a sword'); assert.ok(/錘/.test(sw.message), sw.message);
    assert.equal(weaponItemOf(pal), 'paladin_hammer'); assert.ok(g.state.gearStorage.some(x => x.uid === 'gx-sword'), 'refused sword stays in storage');
    assert.equal(g.equipFromStorage(pal.id, 'gx-ham').ok, true); assert.equal(weaponItemOf(pal), 'craft_hammer');
    pal.skillCds = [9, 0, 9, 9]; pal.x = C.x; pal.z = C.z;
    const n2 = mkFoe('n2', C.x + 1.0, C.z), far = mkFoe('n3', C.x + 2.3, C.z); g.state.enemies = [n2, far];
    const shakeSeq = g.state.shake?.seq || 0, stopSeq = g.state.hitstop?.seq || 0;
    assert.equal(g.pilotCastSlot(1).ok, true);
    assert.ok(g.state.effects.some(e => e.type === 'skillName' && e.text === BLUNT), 'blunt move name floats');
    assert.ok(g.state.effects.some(e => e.type === 'livefx' && e.fxId === 'melee/iron-sweep-iso'));
    // 打擊感:鏡頭震動＋停格,排在砸地那一刻(delay = 技能 delay)
    const bsk = heroSkills(pal)[1];
    assert.ok(g.state.shake?.seq > shakeSeq && g.state.shake.amp === bsk.impactFeel.amp && Math.abs(g.state.shake.delay - bsk.delay) < 1e-9, 'slam shake is queued for the impact frame');
    assert.ok(g.state.hitstop?.seq > stopSeq && g.state.hitstop.ms === bsk.impactFeel.stop && Math.abs(g.state.hitstop.delay - bsk.delay) < 1e-9, 'slam hit-stop is queued for the impact frame');
    assert.equal(n2.hp, 5000, 'blunt move waits for impact delay before damaging');
    for (let i = 0; i < 8; i++) g.tick(0.05);
    assert.ok(n2.hp < 5000 && n2.statuses.stunned && n2.buffs.vuln?.val === 0.15, 'blunt move: damage + stagger + armor break');
    assert.equal(far.hp, 5000, 'blunt move is short range (1.9)');
    // 卸下武器 → 還是震地掃;存檔來回不影響
    assert.equal(g.unequipGear(pal.id, 'weapon').ok, true);
    assert.equal(heroSkills(pal)[1].name, BLUNT, 'unequipped → still 震地掃');
    const re = createGame(g.serialize()); const pal2 = re.state.hunters.find(h => h.id === pal.id);
    assert.equal(heroSkills(pal2)[1].id, 'spear_sweep');
    // 新招募的聖騎士拿戰錘
    const rg = createGame(); rg.state.gold = 1e6; rg.state.capacity = 99;
    const pv = rg.state.wanderers.find(w => w.classId === 'paladin');
    assert.ok(pv, 'the opening wanderers include a paladin'); pv.affinity = 100;
    assert.equal(rg.recruit(pv.id).ok, true); const nh = rg.state.hunters.at(-1); assert.equal(nh.classId, 'paladin'); assert.equal(nh.gear.weapon.itemId, 'paladin_hammer', 'new paladin recruit holds the 戰錘');
  }
  // 9) 狂戰士弧光斬:AI 朝怪最密的方向揮、弧內才打得到、會擊退;舊存檔(旋風斬時代,id whirlwind_q)照常載入
  {
    const g = createGame(); g.state.spawnTimer = -999; g.state.regionSpawn = {}; g.state.wanderers = [];
    const bz = g.state.hunters.find(h => h.classId === 'berserker'); g.state.hunters = [bz];
    Object.assign(bz, { x: C.x, z: C.z, hp: bz.maxHp, satiety: 100, stamina: 100, mood: 100, task: null, route: [], inTown: false, skillLevel: 5, spec: 'berserker_quake', statuses: {}, buffs: {} });
    assert.equal(heroSkills(bz)[0].name, '弧光斬'); assert.equal(weaponItemOf(bz), 'berserk_axe'); assert.equal(EQUIPMENT[weaponItemOf(bz)].look.weapon, 'novice_berserk_sword', 'berserker still holds a sword');
    // 目標在右邊(1 隻),左邊擠了 3 隻 → AI 朝左揮,右邊那隻打不到
    const lone = mkFoe('r1', C.x + 1.6, C.z), l1 = mkFoe('l1', C.x - 1.6, C.z), l2 = mkFoe('l2', C.x - 1.4, C.z + 0.8), l3 = mkFoe('l3', C.x - 1.4, C.z - 0.8);
    g.state.enemies = [lone, l1, l2, l3];
    bz.skillCds = [0, 9, 9, 9];
    assert.equal(g.pilotStart(bz.id).ok, true); bz.skillCds = [0, 9, 9, 9];
    // pilot 施放也走 bestAimForSkill(opts.ai 預設):對準最密的一群
    assert.equal(g.pilotCastSlot(0).ok, true);
    assert.ok(g.state.effects.some(e => e.type === 'livefx' && e.fxId === 'melee/steel-arc-iso'), 'steel arc fx plays');
    for (let i = 0; i < 6; i++) g.tick(0.05);
    assert.ok([l1, l2, l3].every(e => e.hp < 5000), 'the dense group on the left is hit');
    assert.equal(lone.hp, 5000, 'the lone foe behind the arc is not hit');
    assert.ok(Math.hypot(l1.x - C.x, l1.z - C.z) > 1.6 + 0.2, 'arc knocks back');
    // 舊存檔:技能冷卻存在 skillCds(依格位),id 不變 → 讀進來第 1 招就是弧光斬,冷卻照帶
    const raw = g.serialize(); raw.hunters[0].skillCds = [4.5, 0, 0, 0];
    const re = createGame(raw), b2 = re.state.hunters.find(h => h.classId === 'berserker');
    assert.equal(heroSkills(b2)[0].id, 'whirlwind_q'); assert.equal(heroSkills(b2)[0].name, '弧光斬');
  }
  // 10) 存檔遷移:聖騎士劍 → 戰錘;舊精鐵武器 → 身上的照職業類型、倉庫的 → 精鐵長劍;階級與強化照帶;拿著職業不能用的武器 → 放回倉庫
  {
    const base = createGame(), raw = JSON.parse(JSON.stringify(base.serialize()));
    const byClass = c => raw.hunters.find(h => h.classId === c);
    byClass('paladin').gear.weapon = { uid: 'o1', itemId: 'paladin_sword' };
    byClass('paladin').weaponLevel = 0;
    byClass('priest').gear.weapon = { uid: 'o2', itemId: 'craft_weapon', grade: 4 }; byClass('priest').weaponLevel = 6;
    byClass('berserker').gear.weapon = { uid: 'o3', itemId: 'craft_weapon', grade: 2 };
    byClass('assassin').gear.weapon = { uid: 'o4', itemId: 'paladin_hammer' };   // 舊存檔從倉庫硬穿的別職業武器
    raw.wanderers.find(w => w.classId === 'paladin').gear.weapon = { uid: 'o5', itemId: 'craft_weapon', grade: 5 };
    raw.gearStorage = [{ uid: 's1', itemId: 'craft_weapon', grade: 3 }, { uid: 's2', itemId: 'paladin_sword' }, { uid: 's3', itemId: 'craft_helm', grade: 2 }];
    raw.gearStock = { ...raw.gearStock, weapon: { 1: 2, 2: 0, 3: 1, 4: 0, 5: 0 } }; delete raw.gearStock.sword;
    const g = createGame(raw), H = c => g.state.hunters.find(h => h.classId === c);
    assert.equal(H('paladin').gear.weapon.itemId, 'paladin_hammer', 'equipped paladin_sword → paladin_hammer');
    assert.deepEqual([H('priest').gear.weapon.itemId, H('priest').gear.weapon.grade, H('priest').weaponLevel], ['craft_staff', 4, 6], 'equipped old craft weapon → the class type, grade and enhancement kept');
    assert.deepEqual([H('berserker').gear.weapon.itemId, H('berserker').gear.weapon.grade], ['craft_sword', 2]);
    assert.equal(g.state.wanderers.find(w => w.classId === 'paladin').gear.weapon.itemId, 'craft_hammer', 'wanderers migrate too');
    assert.equal(g.state.wanderers.find(w => w.classId === 'paladin').gear.weapon.grade, 5);
    assert.equal(H('assassin').gear.weapon.itemId, 'assn_dagger', 'a weapon the class cannot wield is replaced by the class starter');
    assert.ok(g.state.gearStorage.some(x => x.itemId === 'paladin_hammer'), '... and the original goes back to storage');
    // 倉庫:原本三件依序(舊精鐵武器沒有主人 → 精鐵長劍;聖騎士劍 → 戰錘),最後是刺客手上被退回的戰錘
    assert.deepEqual(g.state.gearStorage.map(x => [x.itemId, x.grade || 1]), [['craft_sword', 3], ['paladin_hammer', 1], ['craft_helm', 2], ['paladin_hammer', 1]], 'stored old craft weapon (no owner) → 精鐵長劍; stored paladin_sword → 戰錘');
    assert.deepEqual(g.state.gearStock.sword, { 1: 2, 2: 0, 3: 1, 4: 0, 5: 0 }, 'old weapon stock → 長劍 stock'); assert.equal(g.state.gearStock.weapon, undefined);
    assert.ok(g.state.hunters.every(h => !h.gear.weapon || canWield(h.gear.weapon.itemId, h.classId)), 'after load nobody holds a weapon their class cannot wield');
    assert.ok([H('priest'), H('paladin')].every(h => Number.isFinite(h.attack) && h.attack > 0));
    // 再存再讀:不再變
    const g2 = createGame(JSON.parse(JSON.stringify(g.serialize())));
    assert.deepEqual(g2.state.hunters.map(h => h.gear.weapon?.itemId), g.state.hunters.map(h => h.gear.weapon?.itemId));
    assert.deepEqual(g2.state.gearStorage.map(x => x.itemId), g.state.gearStorage.map(x => x.itemId));
  }
  // 11) 鍛造/自己買:每種類型一份配方一格庫存;獵人只買自己職業的類型;掉落的武器記號換成真的類型
  {
    const g = createGame(), s = g.state; s.time = 100; s.autoJunk = 'off'; Object.assign(s, { ore: 9999, wood: 9999 });
    for (const r of RECIPES.filter(r => r.type === 'weapon')) assert.equal(g.craftEquipment(r.id).ok, true, `craft ${r.name}`);
    assert.ok(RECIPES.filter(r => r.type === 'weapon').every(r => s.gearStock[r.id][1] === 1)); assert.equal(g.gearStockOf('weapon'), 5, 'gearStockOf(slot) sums every weapon recipe');
    const forge = BUILDINGS.find(b => b.id === 'forge');
    for (const h of s.hunters) { h.gold = 1000; }
    const pal = s.hunters.find(h => h.classId === 'paladin'); s.hunters = [pal]; Object.assign(pal, { hp: pal.maxHp, satiety: 100, mood: 100, stamina: 100, task: null, route: [], lastTownVisit: 0 }, doorStand(forge, forge));
    s.enemies = []; run(g, 5, true);
    assert.equal(pal.gear.weapon.itemId, 'craft_hammer', 'paladin buys the 精鐵戰錘'); assert.equal(s.gearStock.hammer[1], 0); assert.equal(s.gearStock.sword[1], 1, 'swords stay in stock for berserkers');
  }
  console.log('PASS: paladin skills — shield mitigation on field/DoT/dungeon paths, prevented amount, expiry, follow visuals, thorn aegis, judgment hammer centre/radius, weapon types (paladin 震地掃 / berserker 弧光斬), class weapon limits, typed craft weapons and their save migration.');
}

// 2026-11-24 C3:學院等級給技能傷害真效果 —— ×(1 + 5% × (等級 − 1)),Lv.1 不變、流浪英雄不算
{
  const { academySkillMult } = await import('./src/pixel-data.js');
  assert.equal(academySkillMult(0), 1, 'no academy: no bonus'); assert.equal(academySkillMult(1), 1, 'Lv.1 keeps the old damage');
  assert.ok(Math.abs(academySkillMult(3) - 1.1) < 1e-9 && Math.abs(academySkillMult(5) - 1.2) < 1e-9, 'Lv.3 = +10%, Lv.5 = +20%');
  const { regionCenter } = await import('./src/overworld.js');
  const C0 = regionCenter('meadow');
  const dmgAt = lv => {
    const g = createGame(); g.state.buildings.academy = lv;
    g.state.enemies = []; g.state.spawnTimer = -999; g.state.regionSpawn = {};
    const proto = createGame().state.enemies.find(e => e.regionId === 'meadow');
    const foe = { ...proto, id: 'acadfoe', x: C0.x + 2, z: C0.z, hp: 1e7, maxHp: 1e7, attack: 0, attackTimer: 99, rewarded: false, statuses: {}, buffs: {} };
    const h = g.state.hunters.find(v => v.classId === 'sorcerer'); h.skillLevel = 5; h.spec = 'sorcerer_fire'; h.x = C0.x; h.z = C0.z; h.hp = h.maxHp; h.attack = 100;
    g.state.enemies = [foe]; g.pilotStart(h.id); h.skillCds = [0, 0, 0, 0];
    assert.equal(g.pilotCastSlot(0).ok, true, 'pilot casts slot 0');
    for (let i = 0; i < 12; i++) g.tick(0.05);
    return 1e7 - foe.hp;
  };
  const d1 = dmgAt(1), d5 = dmgAt(5);
  assert.ok(d1 > 0, 'skill deals damage');
  assert.ok(Math.abs(d5 / d1 - 1.2) < 0.02, `academy Lv.5 skill damage is ~1.2x Lv.1 (got ${(d5 / d1).toFixed(3)})`);
  console.log('PASS: academy level scales hunter skill damage (+5% per level above 1).');
}
{ // 2026-11-26 使用者:「角色常常打一半就回城…要確保他狀態全滿下能打怪打到快沒血才回村」
  // 舊版:背包 14 份(出門 12 秒後)就回村賣、出門 60 秒且鐵匠鋪有貨就回村買裝備、自主狩獵 40% 血就回、出門時飽食/體力/心情只補到 62
  //   → 8 天模擬裡 78–85% 的返村時生命還 ≥ 50%(中位數 78–90%)。現在野外回村的理由只有:生命低(含被圍住的看情勢撤退)、生活需求見底(< 20)、背包真的滿(≥ 45)。
  // 這裡只看外部可見的狀態(不靠 traceReturns),舊版跑這段會紅。
  const { regionCenter } = await import('./src/overworld.js');
  const restaurant = BUILDINGS.find(b => b.id === 'restaurant'), mealDoor = doorStand(restaurant, restaurant);
  const ALLOWED = ev => ev.hp < 0.5 || ev.need < 21 || ev.bag >= 45 || (ev.danger && ev.hp < 0.78);
  const watchReturns = (g, seconds, units, each) => {
    const events = [];
    for (let i = 0; i < seconds * 10; i++) {
      const before = units().map(u => ({ u, out: !u.inTown && u.hp > 0 && !u.task }));
      g.tick(0.1); each?.(i);
      for (const { u, out } of before) if (out && u.inTown && u.hp > 0 && u.task !== 'dungeon' && u.task !== 'arena') {
        const danger = g.state.enemies.some(e => e.hp > 0 && Math.hypot(e.x - u.x, e.z - u.z) < 6);
        events.push({ name: u.name, hp: u.hp / u.maxHp, need: Math.min(u.satiety, u.stamina, u.mood), bag: Object.values(u.inventory).reduce((n, v) => n + v, 0), danger, t: g.state.time });
      }
    }
    return events;
  };
  const tempt = g => {   // 舊版會讓獵人提早回村的誘因全開:交易所大量收購、鐵匠鋪每種裝備都有貨、獵人很有錢
    const s = g.state; s.gold = 1e6; for (const k of MATERIAL_KEYS_T) s.tradeRequests[k] = 5000;
    s.buildings.forge = Math.max(1, s.buildings.forge); for (const r of RECIPES) s.gearStock[r.id] = { 1: 50, 2: 0, 3: 0, 4: 0, 5: 0 };
  };
  { // 全隊自主狩獵 8 分鐘(合併 5 個連續 seed,避免單一 seed 僅 ~20 趟在低血/滿包 50/50 臨界上中位數抖動):
    // 每一次從野外回村都要有正當理由,而且中位數血量偏低
    const ev = [];
    for (const sd of [null, 1, 2, 3, 4]) {
      const g = createGame(), s = g.state; if (sd != null) s.seed = sd; tempt(g);
      for (const h of s.hunters) { h.hp = h.maxHp; h.satiety = h.stamina = h.mood = 100; h.gold = 5000; }
      ev.push(...watchReturns(g, 480, () => s.hunters, () => { s.gold = Math.max(s.gold, 1e5); }));
    }
    assert.ok(ev.length >= 40, `hunters came home ${ev.length} times`);
    const bad = ev.filter(e => !ALLOWED(e));
    assert.equal(bad.length, 0, `field returns without a reason (hp ≥ 50%, needs ≥ 21, bag < 45, no danger): ${bad.map(e => `${e.name} hp ${Math.round(e.hp * 100)}% need ${Math.round(e.need)} bag ${e.bag} t${Math.round(e.t)}`).join('; ')}`);
    const hp = ev.map(e => e.hp).sort((a, b) => a - b), med = hp[hp.length >> 1];
    assert.ok(med <= 0.60, `median HP when coming home is low (old rules: ~85%) (${Math.round(med * 100)}%)`);
    console.log(`PASS: hunters hunt until HP is low (${ev.length} returns across 5 seeds, median HP ${Math.round(med * 100)}%).`);
  }
  { // 回村時把生活需求補滿:飽食 70(舊門檻 62 不會補)也會去吃,出門時接近全滿
    const g = createGame(), h = isolate(g); Object.assign(h, mealDoor); h.satiety = 70; h.gold = 500;
    const food0 = g.state.stocks.food; run(g, 16, true);   // 先在村裡待機 3.6–8.4 秒(AUTO_HUNT.dwell),出門前才去吃
    assert.equal(g.state.stocks.food, food0 - 1, 'a hunter at 70 satiety buys a meal before heading out'); assert.ok(h.satiety > 85, `topped up above the town line (${h.satiety.toFixed(1)})`);
  }
  { // 流浪英雄同一套:全滿、有錢、鐵匠鋪有貨 → 不會出門 110 秒就為了買裝備回村
    const g = createGame(), s = g.state; tempt(g);
    const w = s.wanderers[0]; s.wanderers = [w];
    Object.assign(w, { satiety: 100, stamina: 100, mood: 100, gold: 5000, task: null, inTown: false, lastTownVisit: s.time }); w.hp = w.maxHp;
    const c = regionCenter(w.huntRegion); Object.assign(w, { x: c.x, z: c.z, route: [] });
    const ev = watchReturns(g, 200, () => [w]);
    const bad = ev.filter(e => !ALLOWED(e));
    assert.equal(bad.length, 0, `wanderer field returns without a reason: ${bad.map(e => `hp ${Math.round(e.hp * 100)}% need ${Math.round(e.need)} t${Math.round(e.t)}`).join('; ')}`);
    console.log(`PASS: wanderers also hunt until HP is low (${ev.length} returns in 200 s).`);
  }
}

// ── 2026-12-07 怪物受傷時機：必須等揮砍／魔法球／箭矢／技能動畫擊中魔物才扣血、閃白、跳字與結算死亡 ──
{
  const { regionCenter } = await import('./src/overworld.js');
  const C = regionCenter('meadow');
  const proto = createGame().state.enemies.find(e => e.regionId === 'meadow');
  const mkE = (id, x, z, hp = 500) => ({ ...proto, id, x, z, hp, maxHp: hp, attack: 0, attackTimer: 99, rewarded: false, statuses: {}, buffs: {}, hitAt: null });

  // 1) 法師普攻魔法球(0.35s 延遲)：0.25s 前血量與受擊時刻不動，0.35s 擊中時才扣血與跳出傷害字
  {
    const g = createGame(); g.state.spawnTimer = -999; g.state.regionSpawn = {}; g.state.wanderers = [];
    const mage = g.state.hunters.find(h => h.classId === 'sorcerer');
    g.state.hunters = [mage];
    Object.assign(mage, { x: C.x, z: C.z, hp: mage.maxHp, satiety: 100, stamina: 100, mood: 100, inTown: false, huntRegion: 'meadow', task: null, route: [], attackTimer: 0, skillCds: [99, 99, 99, 99], skillCd: 99, _skillCdShadow: 99 });
    const foe = mkE('orb_foe', C.x + 3.0, C.z, 500);
    g.state.enemies = [foe];
    g.tick(0.05);   // 出手：發射魔法球(noImpact)，尚未命中
    assert.ok(mage.atkAt > 0, 'sorcerer launched magic orb');
    assert.equal(foe.hp, 500, 'sorcerer orb does not damage monster at launch (0.05s)');
    assert.equal(foe.hitAt, null, 'monster has not flashed hurt at launch');
    for (let i = 0; i < 4; i++) g.tick(0.05);   // 總計經過 0.20s (< 0.35s)
    assert.equal(foe.hp, 500, 'sorcerer orb still in flight at +0.20s — HP untouched');
    for (let i = 0; i < 4; i++) g.tick(0.05);   // 經過 0.40s (>= 0.35s)
    assert.ok(foe.hp < 500, 'sorcerer orb damages monster once it arrives at 0.35s');
    assert.ok(foe.hitAt > mage.atkAt + 0.3, 'monster hitAt is stamped at impact time, not launch');
  }

  // 2) 祭司普攻聖光球(0.35s 延遲) & 近戰狂戰士(0.08s 延遲)
  {
    const g = createGame(); g.state.spawnTimer = -999; g.state.regionSpawn = {}; g.state.wanderers = [];
    const pri = g.state.hunters.find(h => h.classId === 'priest');
    g.state.hunters = [pri];
    Object.assign(pri, { x: C.x, z: C.z, hp: pri.maxHp, satiety: 100, stamina: 100, mood: 100, inTown: false, huntRegion: 'meadow', task: null, route: [], attackTimer: 0, skillCds: [99, 99, 99, 99], skillCd: 99, _skillCdShadow: 99 });
    const foe = mkE('pri_foe', C.x + 2.5, C.z, 500);
    g.state.enemies = [foe];
    g.tick(0.05);
    assert.equal(foe.hp, 500, 'priest holy orb does not damage monster at launch');
    for (let i = 0; i < 4; i++) g.tick(0.05);
    assert.equal(foe.hp, 500, 'priest holy orb still flying at +0.20s');
    for (let i = 0; i < 4; i++) g.tick(0.05);
    assert.ok(foe.hp < 500, 'priest holy orb lands at 0.35s');
  }

  // 3) 流浪弓箭手飛箭(0.20s 延遲)：0.10s 前不扣血，0.20s 擊中才扣血
  {
    const g = createGame(); g.state.spawnTimer = -999; g.state.regionSpawn = {}; g.state.hunters = [];
    const wa = g.state.wanderers.find(w => w.classId === 'archer') || g.state.wanderers[0];
    wa.classId = 'archer'; wa.range = 7.5;
    g.state.wanderers = [wa];
    Object.assign(wa, { x: C.x, z: C.z, hp: wa.maxHp, satiety: 100, stamina: 100, mood: 100, inTown: false, huntRegion: 'meadow', regionCheckAt: 999, task: null, route: [], attackTimer: 0 });
    const foe = mkE('wa_foe', C.x + 5.0, C.z, 500);
    g.state.enemies = [foe];
    g.tick(0.05);
    assert.ok(wa.atkAt > 0, 'wanderer archer fired arrow');
    assert.equal(foe.hp, 500, 'wanderer archer arrow does not damage monster before flight finishes');
    g.tick(0.10);
    assert.equal(foe.hp, 500, 'wanderer archer arrow still mid-flight at +0.10s');
    g.tick(0.15);
    assert.ok(foe.hp < 500, 'wanderer archer arrow damages monster upon arrival at 0.20s');
  }

  // 4) 同目標雙重斬殺安全：兩位近戰同時揮向 1 HP 魔物，延遲落地時只結算一次死亡獎勵
  {
    const g = createGame(); g.state.spawnTimer = -999; g.state.regionSpawn = {}; g.state.wanderers = [];
    const b1 = g.state.hunters.find(h => h.classId === 'berserker');
    const b2 = g.state.hunters.find(h => h.classId === 'paladin');
    g.state.hunters = [b1, b2];
    for (const h of [b1, b2]) Object.assign(h, { x: C.x, z: C.z, hp: h.maxHp, satiety: 100, stamina: 100, mood: 100, inTown: false, huntRegion: 'meadow', task: null, route: [], attackTimer: 0, skillCds: [99, 99, 99, 99], skillCd: 99, _skillCdShadow: 99 });
    const foe = mkE('overkill_foe', C.x + 1.0, C.z, 1);
    g.state.enemies = [foe];
    const kills0 = g.state.totalKills;
    g.tick(0.05);   // 兩人同時起手揮砍
    assert.equal(foe.hp, 1, '1-HP enemy stays alive until melee swing connects');
    assert.equal(g.state.totalKills, kills0, 'no kill counted before hit lands');
    g.tick(0.10);   // 0.08s 落地
    assert.equal(g.state.totalKills, kills0 + 1, 'overkill by two simultaneous hits awards exactly 1 kill');
  }

  // 5) 英雄被近戰魔物與首領打中：揮擊未到命中格(0.09s)前不扣血、不閃紅、不出跳字、首領不先震；若魔物中途被打死則不造成幽靈傷害
  {
    const g = createGame(); g.state.spawnTimer = -999; g.state.regionSpawn = {}; g.state.wanderers = [];
    const pal = g.state.hunters.find(h => h.classId === 'paladin');
    g.state.hunters = [pal];
    Object.assign(pal, { x: C.x, z: C.z, hp: pal.maxHp, satiety: 100, stamina: 100, mood: 100, inTown: false, task: null, route: [], hitAt: null, buffs: {} });
    assert.equal(g.pilotStart(pal.id).ok, true);
    const boss = { ...proto, id: 'boss_delay', type: 'boss', x: C.x + 1.4, z: C.z, hp: 5000, maxHp: 5000, attack: 80, attackTimer: 0, rewarded: false, statuses: {}, buffs: {}, engaged: true, slotFor: pal.id };
    g.state.enemies = [boss];
    const hp0 = pal.hp, shake0 = g.state.shake?.seq || 0;
    g.tick(0.04);   // 首領起手揮擊 (atkAt = 0.04, 命中在 0.13)
    assert.ok(boss.atkAt > 0, 'boss started melee swing');
    assert.equal(pal.hp, hp0, 'hero HP untouched before boss melee connects');
    assert.equal(pal.hitAt, null, 'hero has not flashed hurt before boss melee connects');
    assert.equal(g.state.effects.filter(e => e.type === 'hit').length, 0, 'no hit effect/text emitted before boss melee connects');
    assert.equal(g.state.shake?.seq || 0, shake0, 'boss shake does not trigger before melee connects');
    g.tick(0.04);   // t = 0.08 (< 0.13)
    assert.equal(pal.hp, hp0, 'hero HP still untouched mid-swing');
    g.tick(0.06);   // t = 0.14 (>= 0.13)
    assert.ok(pal.hp < hp0, 'boss melee damages hero once strike connects');
    assert.ok(pal.hitAt >= boss.atkAt + 0.08, 'hero hitAt stamped at impact frame');
    assert.ok(g.state.effects.some(e => e.type === 'hit' && e.by === 'boss' && e.value > 0), 'hit damage text emitted on impact');
    assert.ok((g.state.shake?.seq || 0) > shake0, 'boss shake triggers on impact frame');
  }
  {
    const g = createGame(); g.state.spawnTimer = -999; g.state.regionSpawn = {}; g.state.wanderers = [];
    const pal = g.state.hunters.find(h => h.classId === 'paladin');
    g.state.hunters = [pal];
    Object.assign(pal, { x: C.x, z: C.z, hp: pal.maxHp, satiety: 100, stamina: 100, mood: 100, inTown: false, task: null, route: [], hitAt: null, buffs: {} });
    assert.equal(g.pilotStart(pal.id).ok, true);
    const foe = { ...proto, id: 'cancel_foe', type: 'mole', x: C.x + 1.2, z: C.z, hp: 500, maxHp: 500, attack: 60, attackTimer: 0, rewarded: false, statuses: {}, buffs: {}, engaged: true, slotFor: pal.id };
    g.state.enemies = [foe];
    const hp0 = pal.hp;
    g.tick(0.04);   // 魔物起手揮擊
    assert.equal(pal.hp, hp0, 'hero untouched at swing launch');
    foe.hp = 0; foe.rewarded = true;   // 揮擊尚未命中前魔物死亡
    g.tick(0.10);
    assert.equal(pal.hp, hp0, 'dead melee monster does not deal ghost damage after dying mid-swing');
    assert.equal(g.state.effects.filter(e => e.type === 'hit').length, 0, 'no ghost hit text when dead melee swing is cancelled');
  }

  // 6) 英雄被遠程魔物打中：發射當下 mshot 只負責飛行畫面(value=0,noImpact)，擊中時才算傷害與減免、閃紅與跳字
  {
    const g = createGame(); g.state.spawnTimer = -999; g.state.regionSpawn = {}; g.state.wanderers = [];
    const pal = g.state.hunters.find(h => h.classId === 'paladin');
    g.state.hunters = [pal];
    Object.assign(pal, { x: C.x, z: C.z, hp: pal.maxHp, satiety: 100, stamina: 100, mood: 100, inTown: false, task: null, route: [], hitAt: null, buffs: {} });
    assert.equal(g.pilotStart(pal.id).ok, true);
    const rng = { ...proto, id: 'rng_delay', type: 'sprout', x: C.x + 4.0, z: C.z, hp: 500, maxHp: 500, attack: 60, attackTimer: 0, rewarded: false, statuses: {}, buffs: {} };
    g.state.enemies = [rng];
    const hp0 = pal.hp;
    g.tick(0.05);
    const mshot = g.state.effects.find(e => e.type === 'mshot');
    assert.ok(mshot && mshot.noImpact === true && mshot.value === 0, 'ranged monster mshot launch carries no premature damage');
    assert.equal(pal.hp, hp0, 'hero HP untouched while monster projectile is in flight');
    assert.equal(pal.hitAt, null, 'hero hitAt untouched while monster projectile is in flight');
    assert.equal(g.state.effects.filter(e => e.type === 'hit').length, 0, 'no hit effect before monster projectile arrives');
    for (let i = 0; i < 12; i++) g.tick(0.10);
    assert.ok(pal.hp < hp0, 'hero takes damage once monster projectile arrives');
    assert.ok(pal.hitAt != null && pal.hitAt > rng.atkAt + 0.5, 'hero hitAt stamped at projectile arrival');
    assert.ok(g.state.effects.some(e => e.type === 'hit' && e.by === 'sprout' && e.value > 0), 'hit damage text emitted on projectile impact');
  }
  console.log('PASS: deferred monster & hero hurt timing — melee, orbs, arrows, monster shots, skills & overkill all resolve strictly on animation impact.');
}

// 2026-12-15 打擊回饋(hit feel):7 項開關存讀檔/舊存檔全開 + 近戰普攻的停格/火花標記/擊退
{
  const g = createGame(), s = g.state;
  const KEYS = ['hitflash', 'hitstop', 'knockback', 'numbers', 'particles', 'spark', 'trail'];
  assert.deepEqual(Object.keys(s.settings.feel).sort(), KEYS, '7 hit-feel toggles exist (shake uses the existing settings.shake)');
  assert.ok(Object.values(s.settings.feel).every(v => v === true), 'fresh game: all hit-feel toggles default on');
  const raw = g.serialize(); delete raw.settings.feel;
  assert.ok(Object.values(createGame(JSON.stringify(raw)).state.settings.feel).every(v => v === true), 'old save without settings.feel loads with all toggles on');
  g.setSetting('feel.knockback', false);
  assert.equal(s.settings.feel.knockback, false, 'setSetting feel.knockback turns it off');
  assert.equal(createGame().state.settings.feel.knockback, true, 'DEFAULT_SETTINGS.feel is not shared/mutated between games');
  assert.equal(createGame(g.serialize()).state.settings.feel.knockback, false, 'feel toggle survives save/load');
  g.setSetting('feel.bogus', false);
  assert.equal(s.settings.feel.bogus, undefined, 'unknown feel keys are ignored');

  const C = regionCenter('meadow');
  const protoE = createGame().state.enemies.find(e => e.regionId === 'meadow');
  const meleeOnce = (feel) => {
    const g2 = createGame(); g2.state.spawnTimer = -999; g2.state.regionSpawn = {}; g2.state.wanderers = [];
    const pal = g2.state.hunters.find(h => h.classId === 'paladin'); g2.state.hunters = [pal];
    Object.assign(pal, { x: C.x, z: C.z, hp: pal.maxHp, satiety: 100, stamina: 100, mood: 100, inTown: false, task: null, route: [], skillLevel: 5, statuses: {}, buffs: {} });
    for (const [k, v] of Object.entries(feel)) g2.setSetting('feel.' + k, v);
    const foe = { ...protoE, id: 'feel-foe', x: C.x + 1.0, z: C.z, hp: 5000, maxHp: 5000, attack: 0, attackTimer: 9, rewarded: false, statuses: {}, buffs: {}, engaged: false };
    g2.state.enemies = [foe];
    assert.equal(g2.pilotStart(pal.id).ok, true, 'pilot starts');
    g2.pilotAttack();
    for (let i = 0; i < 30 && foe.hp === 5000; i++) g2.tick(0.02);
    return { g2, foe };
  };
  const a = meleeOnce({});
  assert.ok(a.foe.hp < 5000, 'basic melee lands');
  const fx = a.g2.state.effects.find(e => e.basicMelee && e.targetId === 'feel-foe');
  assert.ok(fx && fx.spark === true && (fx.type === 'slash' || fx.type === 'hit') && fx.value > 0, 'melee basic hit effect is flagged basicMelee + spark');
  assert.ok(a.g2.state.hitstop && a.g2.state.hitstop.ms >= 35, 'melee basic hit requests a hitstop (35ms normal / 60ms crit)');
  assert.ok(a.foe.x > C.x + 1.0 + 0.15, 'knockback pushes the living foe away (moved ' + (a.foe.x - C.x - 1.0).toFixed(3) + ')');
  const b = meleeOnce({ knockback: false });
  assert.ok(b.foe.hp < 5000, 'basic melee still lands with knockback off');
  assert.ok(Math.abs(b.foe.x - (C.x + 1.0)) < 1e-9, 'knockback off: foe stays put');
  assert.ok(b.g2.state.effects.some(e => e.basicMelee && e.spark), 'knockback off: spark/particles marker still on');
  console.log('PASS: hit-feel toggles — defaults, old saves, persistence, melee hitstop/spark marker and knockback.');
}

// ── 2026-12-25 三大系統平衡共同解驗證（裝備副屬性與職業權重、地下城深度／生態掉落、競技場對齊、狀態護欄）──
{
  const g = createGame();
  const pal = g.state.hunters.find(h => h.classId === 'paladin');
  const sor = g.state.hunters.find(h => h.classId === 'sorcerer');
  const arc = g.state.hunters.find(h => h.classId === 'archer');
  // 1) 裝備穿滿 Tier V 後仍保留職業坦脆差距（聖騎 vs 法師 HP > 1.5x, DEF > 1.8x）
  pal.level = sor.level = arc.level = 50; pal.rarity = sor.rarity = arc.rarity = 'normal'; pal.trait = sor.trait = arc.trait = 'frugal';
  for (const h of [pal, sor, arc]) {
    for (const s of GEAR_SLOTS) wear(g, h, s, 5);
    wear(g, h, 'weapon', 5);
  }
  assert.ok(pal.maxHp / sor.maxHp > 1.5, `Tier V paladin/sorcerer HP ratio preserved (${(pal.maxHp / sor.maxHp).toFixed(2)})`);
  assert.ok(pal.defense / sor.defense > 1.8, `Tier V paladin/sorcerer DEF ratio preserved (${(pal.defense / sor.defense).toFixed(2)})`);
  assert.ok(arc.crit >= 0.11, `Tier V bow grants crit bonus (${arc.crit})`);
  assert.ok(sor.skillPct >= 0.16, `Tier V staff grants skillPct bonus (${sor.skillPct})`);
  assert.ok(pal.shieldBonus >= 0.05, `Tier V hammer grants shieldBonus (${pal.shieldBonus})`);
  // 2) 強化精煉所等級放大每階強化倍率（Lv.1 +5%/階 → Lv.5 +7%/階）
  pal.weaponLevel = 10; g.state.buildings.enhancement = 1; g.state.gold = 1e6; g.state.wood = 1e6; g.state.ore = 1e6; g.state.buildings.hall = 5;
  const atkEnh1 = pal.attack;
  g.upgrade('enhancement'); g.upgrade('enhancement'); g.upgrade('enhancement'); g.upgrade('enhancement');
  assert.equal(g.state.buildings.enhancement, 5);
  assert.ok(pal.attack > atkEnh1, `enhancement Lv.5 raises weapon enhancement power (${atkEnh1} → ${pal.attack})`);
  // 3) 技能升級改吃藥草＋亞麻布，釋放鐵礦瓶頸
  const sc = g.skillCost(sor.id);
  assert.ok(sc.herb > 0 && sc.cloth > 0 && !sc.ore, 'skill training consumes herb + cloth instead of ore');
  // 4) 地下城重複獎勵隨深度上升、含生態特產、每 10 層重複給星晶
  g.state.dungeon.bestFloor = 50;
  const r1 = g.dungeonReward(1), r10 = g.dungeonReward(10), r50 = g.dungeonReward(50);
  assert.ok(r1.village.flour > 0, 'meadow dungeon floor drops flour');
  assert.ok(r10.village.gems >= 1 && r50.village.gems >= 3, `milestone floors give repeat gems (F10=${r10.village.gems}, F50=${r50.village.gems})`);
  assert.ok(r50.village.gold / (120 + 50 * 40) > r1.village.gold / (120 + 40), 'repeat reward ratio scales with depth');
  // 5) 競技場預覽與實發經驗一致，且 40 勝後星晶不封頂
  g.state.arena.wins = 44;
  const ar44 = g.arenaReward();
  assert.equal(ar44.gems, 6, '45th arena win awards uncapped gems (2 + floor(44/10) = 6)');
  // 6) 狀態護欄：pilotStart 拒絕地下城中獵人；startDungeon 拒絕首領討伐中
  pal.task = 'dungeon';
  assert.equal(g.pilotStart(pal.id).ok, false, 'pilotStart blocks hunter in dungeon');
  pal.task = null;
  g.state.buildings.dungeon = 1; g.state.expedition.active = true;
  assert.equal(g.startDungeon([pal.id, sor.id, arc.id], 1).ok, false, 'startDungeon blocks during active boss expedition');
  console.log('PASS: coupled balance equilibrium — gear identity, enhancement building scaling, herb/cloth skill cost, dungeon depth/biome loot, arena uncapped gems, state guards.');
}
