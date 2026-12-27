#!/usr/bin/env node
// progression-sim.mjs — headless "reasonable player" playthrough for pacing/balance audits.
// Plays a fresh game with a simple greedy policy and prints one line per 4 minutes of play (240 game seconds at 1×):
// village gold, materials, hunter levels, deaths, quest chapter, buildings, dungeon best floor.
// 2026-11-26: the game no longer has in-game days (no day/night). Time is reported in minutes of play at 1× speed;
//   the old "day N" = the end of minute 4N (d1 = 4 min, d15 = 60 min). The game's real-time rules (wanderer
//   replacement every 4 min, 3-min recruit retry) get a clock that follows the sim time, so 1 sim second = 1 real second.
// Usage: node tools/progression-sim.mjs [length=80] [--seed N] [--summary] [--json out.json]
//   length     minutes of play (80 = the old 20 days); "2h" = hours; "15d" = old days (×4 min)
//   --seed N   start the game's RNG at N (default: the game's own fixed seed) — run several seeds before trusting a number
//   --summary  print only one compact line for the end (for multi-seed tables)
//   --no-dg-swap / --old-invest  the dungeon-party upkeep before 2026-11-26 (never swap a stale auto-continue party /
//              academy+enhancement only for the top 6 by level); both together = the old player, byte for byte
// Nothing under src/ is touched; this only drives the public game API.
import { createGame } from '../src/pixel-game.js';
import { BUILDINGS, PRODUCTS, MATERIALS, DIFFICULTIES, EQUIPMENT, MERCHANT, RECIPES, ADVANCED_CRAFT_SERIES, advancedCraftCost, craftWeaponFor } from '../src/pixel-data.js';
import { writeFileSync } from 'node:fs';
import { VILLAGE_BOUNDS, EXITS } from '../src/village-grid.js';

const LEN_ARG = String(process.argv[2] || '');
const MINUTES = (() => { const m = /^(\d+(?:\.\d+)?)([mhd]?)$/i.exec(LEN_ARG); if (!m) return 80; const n = Number(m[1]); const u = m[2].toLowerCase(); return u === 'h' ? n * 60 : u === 'd' ? n * 4 : n; })();
const END_SEC = MINUTES * 60;
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const arg = k => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null;
const SEED = arg('--seed'), SUMMARY = process.argv.includes('--summary'), SAFE_DIFF = process.argv.includes('--stay-easy');   // --train: tap 修煉 for every hunter whenever it is ready (upper bound for an active player)
const TRAIN = process.argv.includes('--train');   // --arena: start the arena ladder whenever it is ready (recommended party)
const ARENA = process.argv.includes('--arena');   // --save FILE: write the final save (open it in the browser to review mid-game screens)
const saveOut = arg('--save');   // --sell: sell surplus materials to the merchant (50 at a time while stock ≥ 150)
const SELL = process.argv.includes('--sell');   // --promote: once every building is Lv.5, spend gold above 2,000 on 晉升 (highest-level hunter first, cheapest step)
const PROMOTE_ON = process.argv.includes('--promote');   // --stay-easy: never raise difficulty
const ADV_CRAFT = process.argv.includes('--adv-craft');   // --adv-craft: also craft unlocked advanced gear when reserves allow (off by default → baseline byte-identical)
let advCrafted = 0;
const IDLE = process.argv.includes('--idle');   // --idle: only claim quests and recruit (2026-11-25 recruit-affinity check: what affinity does when the village is neglected)
// 2026-11-26 dungeon party upkeep (see policy): --no-dg-swap = never retreat a stale auto-continue party; --old-invest = academy/enhancement only
// for the top 6 by level (the policy before 2026-11-26). Both flags reproduce the old player for before/after tables.
const NO_DG_SWAP = process.argv.includes('--no-dg-swap'), OLD_INVEST = process.argv.includes('--old-invest');
const DG_SWAP_MARGIN = 3;   // swap only when the recommended party is forecast to go at least this many floors deeper
let nextDgCheck = 0, dgSwaps = 0;
const T0 = Date.UTC(2026, 10, 26, 4);   // 固定的真實時鐘起點:模擬秒數 = 真實秒數(速度 1×),結果可重現
let simState = null;
const g = createGame(null, { now: () => T0 + (simState ? simState.time : 0) * 1000 });
const s = g.state; simState = s;
const RETURNS = process.argv.includes('--returns');   // --idle: only claim quests and recruit (2026-11-25 recruit-affinity check: what affinity does when the village is neglected)
if (SEED != null) s.seed = (Number(SEED) >>> 0) || 1;
// --junk off|sell|salvage: 換下來的舊裝備自動整理設定(預設照遊戲)
if (arg('--junk')) { const r = g.setAutoJunk(arg('--junk')); if (!r.ok) throw new Error(r.message); }
s.paused = false; s.speed = 1;
const returnLog = RETURNS && g.traceReturns ? g.traceReturns() : null;
const DAY = 240, POLICY_EVERY = 5;   // DAY = 報表間隔(240 遊戲秒 = 1× 下 4 分鐘;以前的「一天」)
const seg = () => Math.floor(s.time / DAY) + 1;   // 第幾個 4 分鐘段(= 以前的 s.day)
const minNow = () => Math.round(s.time / 60);
const rows = [], events = [];
let deaths = 0, lastDead = new Set();
const deathWhere = {}, deathLog = [], prevOf = new Map();
const ev = (t) => events.push(`${minNow()}m ${t}`);
const claimDay = {};   // 章節(1 起算)→ 領取時的分鐘數;--summary 印第 15 章起(後期節奏,見 docs/BALANCE.md「後期委託」)

// build order a sensible player follows (hint says dungeon first; quests want forge 2)
const BUILD_ORDER = ['dungeon', 'academy', 'training', 'enhancement'];
function recruitStep() {
  // recruit up to capacity. 2026-11-25: invite wanderers whose affinity already gives 100% (cheapest first; never gambles below 100%).
  // older builds (visitors) fall back to the cheapest visitor
  if (s.hunters.length < s.capacity && g.recruitQuote && s.wanderers?.length) {
    const q = s.wanderers.map(w => g.recruitQuote(w.id)).filter(q => q && q.chance >= 1 && !q.cooldown && !q.down).sort((a, b) => a.cost - b.cost)[0];
    if (q && s.gold > q.cost + 150) { const w = s.wanderers.find(x => x.id === q.id), r = g.recruit(q.id); if (r.ok) { firstRecruit ??= s.time; ev(`recruit ${w.rarity} ${w.classId} lv${w.level} (aff ${q.affinity})`); } }
  } else if (s.hunters.length < s.capacity && s.visitors?.length) {
    const v = [...s.visitors].sort((a, b) => a.cost - b.cost)[0];
    if (s.gold > v.cost + 150) { const r = g.recruit(v.id); if (r.ok) ev(`recruit ${v.classId}`); }
  }
}
function policy() {
  // claim quests
  for (let i = 0; i < 3; i++) { const ch = s.quest.index + 1, r = g.claimQuest(); if (r.ok) { claimDay[ch] ??= minNow(); ev(`quest claimed → ch${s.quest.index + 1}`); } else break; }
  if (IDLE) { recruitStep(); return; }   // --idle: a player who never crafts, posts trade requests or builds — only claims quests and invites wanderers at 100%
  // keep trade requests on for every material (players are told to do this)
  for (const k of Object.keys(MATERIALS)) if (!s.tradeRequests[k]) g.setTradeRequest(k, 60);
  // keep each service stocked
  for (const [pid, p] of Object.entries(PRODUCTS)) if (s.buildings[p.building] && s.stocks[pid] < 15) g.craft(pid, 1);
  // build missing buildings
  for (const id of BUILD_ORDER) if (!s.buildings[id]) { const r = g.construct(id); if (r.ok) ev(`built ${id}`); }
  recruitStep();
  // forge gear when ingredients allow
  // gear tiers (2026-11-16): keep 2 of the best tier the forge can make (older builds: flat numeric stock)
  if (s.buildings.forge) { const top = g.forgeTier ? g.forgeTier() : 1; // 2026-11-24 weapons come in five types: keep stock only of the types the roster can wield (older builds: one 'weapon' recipe)
    const wTypes = RECIPES && RECIPES.some(r => r.id === 'sword') ? [...new Set(s.hunters.map(h => RECIPES.find(r => r.item === craftWeaponFor(h.classId))?.id).filter(Boolean))] : ['weapon'];
    for (const t of [...wTypes, 'chest', 'helm', 'legs', 'boots', 'gloves', 'belt']) if ((g.gearStockOf ? g.gearStockOf(t, top) : (s.gearStock[t] || 0)) < 2) g.craftEquipment(t);
    if (ADV_CRAFT && g.craftAdvancedGear) {
      const fLv = s.buildings.forge || 0, bf = s.dungeon?.bestFloor || 0;
      const unlocked = ADVANCED_CRAFT_SERIES.filter(ser => fLv >= ser.forgeLv && bf >= ser.bestFloor);
      const ser = unlocked[unlocked.length - 1];
      if (ser && (s.gold || 0) >= 2000 && (s.gems || 0) >= 120) {
        const iid = ser.items[advCrafted % ser.items.length];
        const cost = advancedCraftCost(iid);
        if (cost && Object.entries(cost).every(([k, v]) => (s[k] || 0) >= v + (k === 'gold' ? 1500 : k === 'gems' ? 100 : 80))) {
          const r = g.craftAdvancedGear(iid);
          if (r.ok) { advCrafted++; ev(`advCraft ${iid}`); }
        }
      }
    }
  }
  // upgrade: hall first when it gates, then cheapest
  const ups = BUILDINGS.map(b => b.id).filter(id => s.buildings[id] && s.buildings[id] < 5)
    .map(id => ({ id, cost: g.getUpgradeCost(id) })).sort((a, b) => (a.id === 'hall' ? -1 : 0) - (b.id === 'hall' ? -1 : 0) || (a.cost.gold || 0) - (b.cost.gold || 0));
  for (const u of ups) {
    if (s.gold < (u.cost.gold || 0) + 200) continue;
    let r = g.upgrade(u.id);
    // stuck only on materials and rich enough → top up at the trading-post merchant (if the build has it)
    if (!r.ok && g.merchantQuote && !/大廳/.test(r.message)) { const q = g.merchantQuote(u.cost); if (q.ok && Object.keys(q.short).length && s.gold > q.total + 800) { g.buyMaterials(u.cost); r = g.upgrade(u.id); if (r.ok) ev(`merchant ${q.gold}g → up ${u.id}`); } }
    if (r.ok) { ev(`up ${u.id}→${s.buildings[u.id]}`); break; }
  }
  // dungeon, boss when possible
  // 2026-11-26 re-pick a stale auto-continue party (docs/BALANCE.md「地下城小隊換人」): an auto-continue run never ends while each next floor
  //   passes the forecast, so the party picked at minute 0 (Lv.4–5) could stay in for the whole session while field hunters out-level it.
  //   A player checking the dungeon panel would retreat and press 推薦隊伍 → once a minute, take the game's own recommendation
  //   (recommendDungeonParty) and compare how deep each party is forecast to go (dungeonReach: same forecast, both at full HP so the
  //   party mid-floor is not penalised for its current wounds); retreat only when the recommended party reaches DG_SWAP_MARGIN+ floors
  //   deeper (no flapping). startDungeon(null) below then re-picks with the same recommendation.
  if (!NO_DG_SWAP && s.dungeon.active && s.dungeon.auto && g.recommendDungeonParty && g.dungeonReach && s.time >= nextDgCheck) {
    nextDgCheck = s.time + 60;
    const d = s.dungeon, rec = g.recommendDungeonParty(d.bestFloor + 1);
    if (rec.ok && [...rec.ids].sort().join() !== [...d.hunterIds].sort().join()) {
      const cur = g.dungeonReach(d.hunterIds).floor, better = g.dungeonReach(rec.ids).floor;
      if (better >= cur + DG_SWAP_MARGIN) { const r = g.retreatDungeon(); if (r.ok) { dgSwaps++; ev(`dungeon swap at f${d.floor}: reach ${cur} → ${better}`); } }
    }
  }
  if (s.buildings.dungeon && !s.dungeon.active && s.dungeon.cooldown <= 0) { g.setDungeonAuto(true); const r = g.startDungeon(); if (r.ok) ev(`dungeon start f${s.dungeon.floor}`); }
  if (!s.expedition.active && s.expedition.cooldown <= 0 && s.time >= DAY) { const r = g.expedition(); if (r.ok) ev('boss expedition'); }
  if (SELL && g.sellMaterial) for (const k of Object.keys(MATERIALS)) while ((s[k] || 0) >= 150) if (!g.sellMaterial(k, 50).ok) break;
  if (TRAIN) for (const h of s.hunters) for (let i = 0; i < 100 && g.train(h.id).ok; i++);   // 沒有冷卻:有錢就一直練(積極玩家的上限)
  if (PROMOTE_ON && g.promoteHunter && Object.values(s.buildings).every(v => v >= 5)) {
    const c = s.hunters.filter(h => h.hp > 0 && h.task !== 'dungeon' && h.task !== 'arena').map(h => ({ h, q: g.promoteQuote(h.id) })).filter(x => x.q && !x.q.max)
      .sort((a, b) => a.q.gold - b.q.gold || b.h.level - a.h.level)[0];
    if (c && s.gold >= c.q.gold + 2000 && s.gems >= c.q.gems) { const r = g.promoteHunter(c.h.id); if (r.ok) ev(`promote ${c.h.name} → ${c.q.next}`); }
    // 2026-11-18 星晶不夠、金幣卻夠「晉升費＋買差額＋留 2000」→ 向行商買星晶(一次一組)
    else if (c && g.buyGems && s.gems < c.q.gems && s.gold >= c.q.gold + 2000 + Math.ceil((c.q.gems - s.gems) / MERCHANT.gemLot) * MERCHANT.gemLot * MERCHANT.gemPrice) { const r = g.buyGems(1); if (r.ok) ev(`buy gems ${MERCHANT.gemLot}`); }
  }
  if (ARENA && s.buildings.training && !s.arena?.active && !(s.arena?.cooldown > 0)) { const p = g.recommendArenaParty(); const r = g.startArena(Array.isArray(p) ? p : p?.ids); if (r.ok) ev('arena'); }
  // a Lv.100 hunter stuck in an auto-continue dungeon party: retreat so it can rebirth (the advisor tells players to)
  if (s.dungeon.active && s.hunters.some(h => s.dungeon.hunterIds?.includes(h.id) && h.level >= 100 && (h.rebirths || 0) < 20)) { const r = g.retreatDungeon(); if (r.ok) ev('retreat for rebirth'); }
  // rebirth: a Lv.100 hunter reincarnates when free (final quest chapter; unlocks harder difficulties)
  for (const h of s.hunters) if (h.level >= 100 && h.hp > 0 && h.task !== 'dungeon' && h.task !== 'arena') { const r = g.reincarnate(h.id); if (r.ok) ev(`rebirth ${h.name} (#${h.rebirths})`); }
  // difficulty: switch to the highest unlocked difficulty (what the endgame tracker suggests); setDifficulty refuses while a run is active
  if (!SAFE_DIFF) { const R = s.hunters.reduce((n, h) => n + (h.rebirths || 0), 0), top = [...DIFFICULTIES].reverse().find(d => d.rebirths <= R); if (top && top.id > s.difficulty) { const r = g.setDifficulty(top.id); if (r.ok) ev(`difficulty → ${top.name}`); } }
  // academy/enhancement: a player spreads training over the active roster (lowest first), keeping a 400-gold reserve.
  // (Old policy only trained the top 3 above 600 gold, so the skill/weapon quest chapters lagged for the sim, not for players.)
  // 2026-11-26: the dungeon party is part of the active roster even when field hunters out-level it (a player trains the party they send
  //   into the dungeon); before, only the top 6 by level, so a stale auto-continue party got no skill/weapon levels (--old-invest = old rule).
  const top6 = s.hunters.filter(h => h.hp > 0 && h.level >= 5).sort((a, b) => b.level - a.level).slice(0, 6);
  const dgParty = OLD_INVEST ? [] : s.hunters.filter(h => h.hp > 0 && h.level >= 5 && s.dungeon.hunterIds?.includes(h.id));
  const roster = [...dgParty, ...top6.filter(h => !dgParty.includes(h))];
  if (s.buildings.academy) for (const h of [...roster].sort((a, b) => (a.skillLevel || 0) - (b.skillLevel || 0)).slice(0, 2)) { const c = 80 + (h.skillLevel || 0) * 50; if (s.gold > c + 400) g.learnSkill(h.id); }
  if (s.buildings.enhancement) for (const h of [...roster].filter(h => h.equipment?.weapon).sort((a, b) => (a.weaponLevel || 0) - (b.weaponLevel || 0)).slice(0, 2)) { const c = 60 + (h.weaponLevel || 0) * 30; if (s.gold > c + 400) g.enhance(h.id); }
}

let t = 0, nextPolicy = 0, lastSeg = 1;
// 2026-11-26 拿掉環村道路:記下每次倒下的位置 —— gate = 離出村口 6 格內、edge = 離村界 8 格內、field = 更遠(獵人 h / 流浪英雄 w)
let lastWDead = new Set(), lastHDead = new Set();
const downWhere = { h: { gate: 0, edge: 0, field: 0 }, w: { gate: 0, edge: 0, field: 0 } }, downStatus = { h: {}, w: {} };
function whereDown(kind, p) {
  if (!Number.isFinite(p.x)) return;
  const VB = VILLAGE_BOUNDS, gateD = Math.min(...EXITS.map(e => Math.hypot(p.x - e.out.x, p.z - e.out.z)));
  const edgeD = Math.hypot(Math.max(VB.minX - p.x, 0, p.x - VB.maxX), Math.max(VB.minZ - p.z, 0, p.z - VB.maxZ));
  downWhere[kind][gateD <= 6 ? 'gate' : edgeD <= 8 ? 'edge' : 'field']++;
  const st = String(p.status || '?').replace(/^前往.*/, '前往'); downStatus[kind][st] = (downStatus[kind][st] || 0) + 1;
}
const downLine = () => `downs hunters gate/edge/field ${downWhere.h.gate}/${downWhere.h.edge}/${downWhere.h.field} ${JSON.stringify(downStatus.h)} | wanderers ${s.wanderDowns || 0} gate/edge/field ${downWhere.w.gate}/${downWhere.w.edge}/${downWhere.w.field} ${JSON.stringify(downStatus.w)}`;
let firstRecruit = null, firstReady = null;   // 2026-11-25: game seconds until the first recruit / until any wanderer first reaches 100% acceptance
const ARENA_TRACE = process.argv.includes('--arena-trace'); let arenaRun = null;   // --arena-trace: print each arena fight (wins before, result, fight seconds, lowest party HP%)
const t0 = Date.now();
const snap = () => {
  const lv = s.hunters.map(h => h.level).sort((a, b) => a - b);
  return {
    min: minNow(), gold: Math.round(s.gold), wood: s.wood, ore: s.ore, herb: s.herb, cloth: s.cloth, flour: s.flour, leather: s.leather, gems: s.gems,
    hunters: s.hunters.length, cap: s.capacity, lvMin: lv[0], lvMed: lv[lv.length >> 1], lvMax: lv[lv.length - 1],
    hGold: Math.round(s.hunters.reduce((n, h) => n + h.gold, 0) / Math.max(1, s.hunters.length)),
    // 2026-11-25 recruit pool: wanderers / at 100% / with any chance; mean affinity; recruits so far
    wand: (s.wanderers || []).length, ready: g.recruitQuote ? (s.wanderers || []).filter(w => g.recruitQuote(w.id)?.chance >= 1).length : 0,
    some: g.recruitQuote ? (s.wanderers || []).filter(w => g.recruitQuote(w.id)?.chance > 0).length : 0, aff: Math.round((s.wanderers || []).reduce((n, w) => n + (w.affinity || 0), 0) / Math.max(1, (s.wanderers || []).length)), recruited: s.recruited || 0,
    deaths, kills: s.totalKills, boss: s.bossKills, quest: s.quest.index + 1, questDone: !!s.quest.complete,
    gearInc: s.counts.gearIncome || 0, forge: s.buildings.forge, floor: s.dungeon.bestFloor, stocks: { ...s.stocks }, b: Object.values(s.buildings).reduce((n, v) => n + v, 0),
    mood: Math.round(s.hunters.reduce((n, h) => n + (h.mood ?? 0), 0) / Math.max(1, s.hunters.length)),
    sat: Math.round(s.hunters.reduce((n, h) => n + (h.satiety ?? 0), 0) / Math.max(1, s.hunters.length)),
    sta: Math.round(s.hunters.reduce((n, h) => n + (h.stamina ?? 0), 0) / Math.max(1, s.hunters.length)),
  };
};
rows.push(snap());
while (s.time < END_SEC) {
  if (t >= nextPolicy) { policy(); nextPolicy += POLICY_EVERY; }
  g.tick(1); t += 1;
  if (firstReady == null && g.recruitQuote && (s.wanderers || []).some(w => g.recruitQuote(w.id)?.chance >= 1)) firstReady = s.time;
  const deadNow = new Set(s.hunters.filter(h => h.hp <= 0 && h.task !== 'arena').map(h => h.id));   // 競技場是模擬戰:打倒會在賽後回到 35% 生命,不算死亡(遊戲的 counts.deaths 也不算)
  for (const id of deadNow) if (!lastDead.has(id)) {
    deaths++; const h = s.hunters.find(x => x.id === id), p = prevOf.get(id) || {};   // p = what the hunter was doing one second before dying
    const key = `${p.task || 'field'}:${p.region || '-'}:lv${Math.min(30, Math.floor((p.level ?? h.level) / 5) * 5)}+`;
    deathWhere[key] = (deathWhere[key] || 0) + 1;
    deathLog.push(`${minNow()}m ${h.name} ${h.classId} lv${p.level ?? h.level} ${p.auto ? 'auto' : 'ordered'}:${p.region || '-'} status=${p.status || '?'} gear=${Object.values(h.equipment || {}).filter(Boolean).length}/7 hp${h.maxHp} ${(s.log || []).find(l => l.text.includes(h.name) && l.text.includes('倒'))?.text.replace(/，.*/, '') || ''} diff ${s.difficulty}`);
  }
  lastDead = deadNow;
  if (ARENA_TRACE) { const A = s.arena; if (A.active && A.phase === '對戰中') { arenaRun ??= { w: A.wins, t: 0, min: 1, p: (() => { const P = s.hunters.filter(h => A.hunterIds.includes(h.id)); return ' dps ' + Math.round(P.reduce((n, h) => n + h.attack / ((h.classId === 'sorcerer' ? 1.6 : h.classId === 'priest' ? 1.4 : 1.1) * (h.trait === 'swift' ? 0.9 : 1)), 0)) + ' hp ' + P.map(h => h.maxHp).join('/') + ' def ' + P.map(h => h.defense).join('/') + ' foe ' + A.enemyMaxHp; })() }; arenaRun.t++; for (const h of s.hunters.filter(h => A.hunterIds.includes(h.id))) arenaRun.min = Math.min(arenaRun.min, h.hp / h.maxHp); } else if (arenaRun && !A.active) { console.log('arena ' + minNow() + 'm w' + arenaRun.w + ' ' + A.phase + ' t' + arenaRun.t + 's minHp ' + Math.round(arenaRun.min * 100) + '% lv ' + s.hunters.filter(h => A.hunterIds.includes(h.id)).map(h => h.level).join('/') + arenaRun.p); arenaRun = null; } }
  for (const id of deadNow) if (!lastHDead.has(id)) { const p = prevOf.get(id); if (p) whereDown('h', p); }
  lastHDead = deadNow;
  const wDeadNow = new Set((s.wanderers || []).filter(w => w.hp <= 0).map(w => w.id));
  for (const id of wDeadNow) if (!lastWDead.has(id)) { const p = prevOf.get(id); if (p) whereDown('w', p); }
  lastWDead = wDeadNow;
  for (const h of s.hunters) if (h.hp > 0) prevOf.set(h.id, { task: h.task, region: h.huntRegion, level: h.level, auto: h.autoHunt, status: h.status, x: h.x, z: h.z });
  for (const w of s.wanderers || []) if (w.hp > 0) prevOf.set(w.id, { region: w.huntRegion, level: w.level, status: w.status, x: w.x, z: w.z });
  if (seg() !== lastSeg) { lastSeg = seg(); rows.push(snap()); }
}
if (rows.at(-1).min !== minNow()) rows.push(snap());   // 結尾那一刻(長度不是 4 分鐘的倍數時)
const fmt = r => `${String(r.min).padStart(4)}m gold ${String(r.gold).padStart(6)} w${r.wood} o${r.ore} h${r.herb} c${r.cloth} f${r.flour} l${r.leather} gem${r.gems} | H ${r.hunters}/${r.cap} rec${r.recruited} W${r.wand} ready${r.ready}/${r.some} aff${r.aff} lv ${r.lvMin}/${r.lvMed}/${r.lvMax} hg${r.hGold} | sat${r.sat} sta${r.sta} mood${r.mood} | dead ${r.deaths} kills ${r.kills} boss ${r.boss} | forge${r.forge} gi${r.gearInc} | Q${r.quest}${r.questDone ? '✓' : ''} floor ${r.floor} bLv ${r.b} | stk ${Object.values(r.stocks).join('/')}`;
const writeSave = () => { if (saveOut) { const d = g.serialize(); d.paused = true; d.savedAt = Date.now(); writeFileSync(saveOut, JSON.stringify(d)); } };
// 2026-11-25 recruit-affinity line: first wanderer at 100%, first recruit (game seconds), and at minute 4/12/28/60 (the old end of day 1/3/7/15):
// hunters / wanderers at 100% (ready) / wanderers with any chance / wanderer pool; chapter 1 and chapter 8 (12 hunters) claim minutes
const endOf = m => rows.find(x => x.min === m) || null;
const recruitLine = () => `recruit | firstReady ${firstReady == null ? '-' : Math.round(firstReady) + 's'} firstRecruit ${firstRecruit == null ? '-' : Math.round(firstRecruit) + 's'} | ` +
  [4, 12, 28, 60].map(m => { const r = endOf(m); return r ? `${m}m H${r.hunters} ready${r.ready}/${r.some}/W${r.wand}` : `${m}m -`; }).join(' ') + ` | ch1@${claimDay[1] ?? '-'}m ch8(12H)@${claimDay[8] ?? '-'}m declined ${s.counts.recruitDeclined || 0}`;
// 2026-11-26 --returns: field returns (decided outside the village) by who/why — count, share, HP% at the decision (p10/median), seconds since leaving town (median)
const returnTable = () => {
  if (!returnLog) return;
  const q = (xs, f) => { const v = [...xs].sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * f))] : NaN; };
  for (const who of ['h', 'w']) {
    const all = returnLog.filter(r => r.who === who && r.field && r.why[0] !== '@'), by = {};
    for (const r of all) (by[r.why] ??= []).push(r);
    const hiHp = all.filter(r => r.hp >= 0.5).length;
    console.log(`returns ${who === 'h' ? 'hunters' : 'wanderers'}: ${all.length} field returns, ${hiHp} (${Math.round(hiHp / Math.max(1, all.length) * 100)}%) with HP ≥ 50% | median HP ${Math.round(q(all.map(r => r.hp), 0.5) * 100)}% away ${Math.round(q(all.map(r => r.away), 0.5))}s`);
    const dep = returnLog.filter(r => r.who === who && r.why === '@depart');
    { const gaps = [], last = {}; for (const r of dep) { if (last[r.id] != null && r.t > 9 * DAY) gaps.push(r.t - last[r.id]); last[r.id] = r.t; }   // day ≥ 10: seconds between two departures of the same unit (≈ one town visit; AUTO_TRAIN.offlineVisitSec)
      if (gaps.length) console.log(`  day≥10 departure→departure p25/med/p75 ${Math.round(q(gaps, 0.25))}/${Math.round(q(gaps, 0.5))}/${Math.round(q(gaps, 0.75))}s (${gaps.length})`); }
    if (dep.length) console.log(`  departures ${dep.length}: HP p10/med ${Math.round(q(dep.map(r => r.hp), 0.1) * 100)}/${Math.round(q(dep.map(r => r.hp), 0.5) * 100)}% sat/sta/mood p10 ${Math.round(q(dep.map(r => r.sat), 0.1))}/${Math.round(q(dep.map(r => r.sta), 0.1))}/${Math.round(q(dep.map(r => r.mood), 0.1))} med ${Math.round(q(dep.map(r => r.sat), 0.5))}/${Math.round(q(dep.map(r => r.sta), 0.5))}/${Math.round(q(dep.map(r => r.mood), 0.5))}`);
    for (const [why, list] of Object.entries(by).sort((a, b) => b[1].length - a[1].length))
      console.log(`  ${why.padEnd(9)} ${String(list.length).padStart(5)} (${String(Math.round(list.length / all.length * 100)).padStart(2)}%) hp p10/med ${Math.round(q(list.map(r => r.hp), 0.1) * 100)}/${Math.round(q(list.map(r => r.hp), 0.5) * 100)}% away med ${Math.round(q(list.map(r => r.away), 0.5))}s sat/sta/mood med ${Math.round(q(list.map(r => r.sat), 0.5))}/${Math.round(q(list.map(r => r.sta), 0.5))}/${Math.round(q(list.map(r => r.mood), 0.5))} bag ${Math.round(q(list.map(r => r.bag), 0.5))}`);
  }
};
if (SUMMARY) {
  returnTable();
  console.log(recruitLine());
  console.log(downLine());
  writeSave();
  const r = rows.at(-1), dayOf = q => rows.find(x => x.quest >= q)?.min ?? '-';
  console.log(`seed ${SEED ?? 'default'} | ${r.min}m gold ${r.gold} gems ${s.gems} promo ${s.counts.promoted || 0} gemBuy ${s.counts.gemsBought || 0} rar ${['normal','rare','superior','heroic','legendary'].map(k => s.hunters.filter(h => h.rarity === k).length).join('/')} wood ${r.wood} ore ${r.ore} | lv ${r.lvMin}/${r.lvMed}/${r.lvMax} hg ${r.hGold} | dead ${r.deaths} kills ${s.totalKills} | Q${r.quest} (Q8@${dayOf(8)}m Q12@${dayOf(12)}m Q16@${dayOf(16)}m) done[${Object.entries(claimDay).filter(([c]) => c >= 15).map(([c, d]) => `${c}@${d}m`).join(' ')}] floor ${r.floor} bLv ${r.b} | store ${(()=>{const by={};for(const it of s.gearStorage||[]){const k=EQUIPMENT[it.itemId]?.tier||"?";by[k]=(by[k]||0)+1;}return (s.gearStorage||[]).length+" "+JSON.stringify(by);})()} | rebirths ${s.counts.rebirths || 0} diff ${DIFFICULTIES[s.difficulty]?.name} | arena ${s.arena?.wins || 0}W/${s.arena?.losses || 0}L | merchant ${s.counts.merchantBuys || 0} svc ${s.counts.serviceIncome} gear ${s.counts.gearIncome ?? '-'} up ${s.counts.gearUpgrades ?? '-'} forge ${s.buildings.forge} dgSwap ${dgSwaps}${ADV_CRAFT ? ` | advCraft ${advCrafted} mats h${r.herb}/c${r.cloth}/f${r.flour}/l${r.leather}` : ''}`);
  process.exit(0);
}
for (const r of rows) console.log(fmt(r));
console.log(recruitLine());
console.log('deaths by task:region:level:', JSON.stringify(deathWhere));
for (const l of deathLog) console.log('  death ' + l);
console.log(downLine());
console.log('codex (kills by type):', JSON.stringify(s.codex));
console.log('counts:', JSON.stringify(s.counts));
returnTable();
console.log(`\nsim ${MINUTES} min of play in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log('events (first 80):'); for (const e of events.slice(0, 80)) console.log('  ' + e);
writeSave();
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ rows, events }, null, 1));
