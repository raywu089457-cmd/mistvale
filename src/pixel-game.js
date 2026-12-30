import {getRoads,onPaved,doorStand,PALISADE,villagePonds,inPond,buildingSolid,statueSolid} from './landscape-layout.js';
import {createVillageNav} from './village-nav.js';
import {WORLD,REGIONS,RING_ORDER,walkable,inVillage,regionAt,regionContains,regionEdge,regionCenter,randomRegionPoint,wildAt,nearestLoop,loopPath,loopPointAt,VILLAGE_LOOP} from './overworld.js';
import {VILLAGE_BOUNDS,EXITS,blockAt,BUILDING_NUDGE,BUILDING_SLOTS,blockCenter,BLOCK_PLAN,rectOnMainRoad,onMainRoad,legacyBlockIndex} from './village-grid.js';
import {wildProps,signProps,villageProps,createPropIndex,UNIT_R} from './world-props.js';
import {sfx} from './sfx.js';
import {localDayIndex} from './real-clock.js';
import { SKILLS, BUILDINGS, CLASSES, RARITIES, PROMOTE, TRAITS, AFFINITY, MATERIALS, PRODUCTS, RECIPES, GEAR_SLOTS, EQUIP_SLOTS, GEAR_TIERS, GEAR_TIER_MAX, CLASS_ARMOR_WEIGHT, gearAt, DIFFICULTIES, CAMP, HUNT_ZONE, PILOT_ATTACK, PILOT_ORB, MERCHANT, TRADE_RESERVE, AI_ATTACK_LOCK, KITE, PROVOKE, MONSTER_RANGED, LEGACY_LAYOUT_V14, LEGACY_LAYOUT_V15, LEGACY_LAYOUT_V16, ART_LAYOUT_HISTORY, REGION_DENSITY, DEFAULT_REGION_DENSITY, MONSTER_POP, MONSTER_SPEED_MULT, MONSTER_ATTACK_RATE, EQUIPMENT, CLASS_STARTER, GEAR_DROP, gearItemView, gearGradeOf, dungeonGearGrade, recipeItemId, recipesForSlot, canWield, migrateGearId, craftWeaponFor, LEGACY_CRAFT_WEAPON, CRAFT_WEAPON_ITEMS, CLASS_WEAPON_TYPES, WEAPON_TYPES, academySkillMult, REALTIME, GEAR_SETS, GEAR_AFFIXES, GEAR_AFFIX_KEYS, GEAR_UNIQUE_BY_BIOME, GEAR_RELIC_WEAPONS, GEAR_BY_RARITY, GEAR_CHEST_POOLS, CONSUMABLES, CONSUMABLE_KEYS, ADVANCED_CRAFT_SERIES, advancedCraftCost, GEAR_QUALITIES, GEAR_QUALITY_KEYS, GEAR_STAR_MAX, GEAR_SUFFIXES, GEAR_SUFFIX_KEYS } from './pixel-data.js';
import { SPECS, SPEC_BY_ID, STATUS_DEFS, SPEC_SWITCH_LV, SCHOOL_COLORS, defaultSpecOf, specsOf, specOf, unlockedSkills, heroSkills, skillSlotMult as skillSlotMultBase, skillSlotCd, heroWeaponType } from './pixel-skills.js';

// 村莊版面版本:3 = 2026-10-19 緊湊棋盤,4 = 2026-11-28 十字大街,5 = 2026-11-28 圍欄外擴＋全建地四面環路(讀檔時 ≤4 的存檔照街區編號搬到新建地,見 migrateLayoutV3)
export const LAYOUT_REVISION = 5;
const mapById = list =>Object.assign(Object.create(null), Object.fromEntries(list.map(item => [item.id, item])));
const CLASS = mapById(CLASSES), BUILDING = mapById(BUILDINGS), RARITY = mapById(RARITIES), RECIPE = mapById(RECIPES);
// 六格裝備的空白狀態(weapon + 六件防具)。h.equipment 是由 h.gear 推回來的布林值:true = 這格穿著鐵匠鋪升級件(有數值)。
const emptyEquipment = () => Object.fromEntries(EQUIP_SLOTS.map(slot => [slot, false]));
// 2026-11-16 裝備階級:鍛造庫存是「每格 × 每階」→ gearStock[slot] = { 1: n, 2: n, ..., 5: n }(舊存檔的數字 = 第 1 階的件數,見 restore)。
const emptyTierStock = () => Object.fromEntries(GEAR_TIERS.map(t => [t.tier, 0]));
// 2026-11-24 鍛造庫存改成「每份配方 × 每階」:防具的配方 id = 格名(helm/chest…),武器格有五份(sword/hammer/bow/staff/dagger,
// 類型打造時就決定)。舊存檔的 gearStock.weapon(沒有類型)讀檔時併到 sword(長劍),見 restore。
const emptyGearStock = () => Object.fromEntries(RECIPES.map(r => [r.id, emptyTierStock()]));
const clampTier = v => Math.min(GEAR_TIER_MAX, Math.max(1, Math.floor(Number(v)) || 1));
// 庫存:數字(v2/v3/v4 舊格式)= 第 1 階;物件 = 各階件數
function normalizeTierStock(raw) {
  const out = emptyTierStock();
  if (typeof raw === 'number') out[1] = Number.isFinite(raw) ? Math.min(1e4, Math.max(0, Math.floor(raw))) : 0;
  else if (raw && typeof raw === 'object') for (const t of GEAR_TIERS) { const n = Number(raw[t.tier]); out[t.tier] = Number.isFinite(n) ? Math.min(1e4, Math.max(0, Math.floor(n))) : 0; }
  return out;
}
const tierStockTotal = st => GEAR_TIERS.reduce((n, t) => n + (st?.[t.tier] || 0), 0);
// 換更高階時至少留這麼多錢付吃住(第一次把初始件換成升級件不留,維持舊行為)
const GEAR_RESERVE = 40;
// 村莊裝備倉庫讀檔上限(v4 原本 400;裝備階級上線後換下來的舊件也進倉庫,放寬)
const GEAR_STORAGE_MAX = 2000;
// 離線外推時整段不乘倍率的統計(裝備買賣只發生在取樣期,離線庫存不會補;修煉次數由 offlineFinish ⑦ 照實一次一次算)
const GEAR_ONE_OFF = new Set(['gearSold', 'gearUpgrades', 'gearIncome', 'autoJunk', 'autoJunkGold', 'trained']);
// 2026-11-15 裝備物品化(experiment/heroloom 併入 5024,存檔 v4):實例 = {uid,itemId[,grade]};物品表在 pixel-data.EQUIPMENT。
// 2026-11-17 併入裝備階級:鐵匠鋪升級件的實例多一個 grade(1..5,沒有 = 1);實際數值/名稱/售價/分解一律經過 gearItemView。
// 唯一的數值來源是身上的物品;沒有 h.gear 的暫時物件(訪客預覽、實驗面板假獵人)才退回 v3 布林值算法(第 1 階)。
// weapon = 是否穿著鐵匠鋪武器:只有這時武器強化(weaponLevel)才生效,跟 v3「沒買武器就不能強化」相同。
const EQUIP = mapById(Object.values(EQUIPMENT));
const gearItemOf = inst => (inst && EQUIP[inst.itemId] ? gearItemView(inst) : null);
// 獵人某一格的裝備階級:0 = 沒有升級件(空格或初始件);
// 白裝(common) = 0.5、非套裝綠裝(uncommon) = 1.5、非套裝藍裝(rare) = 2.5，獵人會自動往更高階換裝;
// 套裝件與藍紫/史詩/傳說/神話裝備視作 GEAR_TIER_MAX + 1，永不被鐵匠鋪精鐵覆蓋。
function gearTierOf(h, slot) {
  if (!h) return 0;
  if (h.gear) {
    const it = gearItemOf(h.gear[slot]);
    if (!it) return 0;
    if (it.tier === 'unique') {
      if (it.setId || it.iconic) return GEAR_TIER_MAX + 1;
      if (it.rarity === 'common') return 0.5;
      if (it.rarity === 'uncommon') return 1.5;
      if (it.rarity === 'rare') return 2.5;
      return GEAR_TIER_MAX + 1;
    }
    return it.tier === 'craft' ? it.grade || 1 : 0;
  }
  return h.equipment?.[slot] === true ? 1 : 0;
}
function activeSetsFor(h) {
  const counts = {};
  const g = h && h.gear;
  if (g) {
    for (const slot of EQUIP_SLOTS) {
      const it = gearItemOf(g[slot]);
      if (it && it.setId && GEAR_SETS[it.setId]) counts[it.setId] = (counts[it.setId] || 0) + 1;
    }
  }
  const out = [];
  for (const [setId, count] of Object.entries(counts)) {
    const def = GEAR_SETS[setId];
    const active = def.bonuses.filter(b => count >= b.need);
    out.push({ setId, name: def.name, rarity: def.rarity, count, active });
  }
  return out;
}
function gearBonus(h) {
  let atk = 0, armorHp = 0, armorDef = 0, weaponDef = 0, hpPct = 0, atkPct = 0, crit = 0, critDmg = 0, skillPct = 0, healPct = 0, shieldBonus = 0, atkSpd = 0, lifesteal = 0, goldPct = 0, cdr = 0, dmgRed = 0, thorns = 0, bossDmg = 0, xpPct = 0, weapon = false;
  const g = h && h.gear;
  if (g) {
    for (const slot of EQUIP_SLOTS) {
      const it = gearItemOf(g[slot]); if (!it) continue;
      const st = it.stats || {};
      atk += st.atk || 0;
      hpPct += st.hpPct || 0; atkPct += st.atkPct || 0;
      crit += st.crit || 0; critDmg += st.critDmg || 0;
      skillPct += st.skillPct || 0; healPct += st.healPct || 0;
      shieldBonus += st.shieldBonus || 0; atkSpd += st.atkSpd || 0;
      lifesteal += st.lifesteal || 0; goldPct += st.goldPct || 0;
      cdr += st.cdr || 0; dmgRed += st.dmgRed || 0; thorns += st.thorns || 0; bossDmg += st.bossDmg || 0; xpPct += st.xpPct || 0;
      if (slot === 'weapon') {
        weaponDef += st.def || 0;
      } else {
        armorHp += st.hp || 0; armorDef += st.def || 0;
      }
    }
    for (const s of activeSetsFor(h)) {
      for (const b of s.active) {
        const st = b.stats || {};
        atk += st.atk || 0; armorHp += st.hp || 0; weaponDef += st.def || 0;
        hpPct += st.hpPct || 0; atkPct += st.atkPct || 0;
        crit += st.crit || 0; critDmg += st.critDmg || 0;
        skillPct += st.skillPct || 0; healPct += st.healPct || 0;
        shieldBonus += st.shieldBonus || 0; atkSpd += st.atkSpd || 0;
        lifesteal += st.lifesteal || 0; goldPct += st.goldPct || 0;
        cdr += st.cdr || 0; dmgRed += st.dmgRed || 0; thorns += st.thorns || 0; bossDmg += st.bossDmg || 0; xpPct += st.xpPct || 0;
      }
    }
    const wTier = gearItemOf(g.weapon)?.tier;
    weapon = wTier === 'craft' || wTier === 'unique';
  } else {
    const eq = (h && h.equipment) || {}, legacyArmor = eq.armor === true;
    if (eq.weapon === true) { atk += RECIPE.sword.bonus; weapon = true; }
    for (const slot of GEAR_SLOTS) if (eq[slot] === true || legacyArmor) { armorHp += RECIPE[slot].hp || 0; armorDef += RECIPE[slot].def || 0; }
  }
  const aw = CLASS_ARMOR_WEIGHT[h?.classId] || { hp: 1, def: 1 };
  const hp = Math.round(armorHp * aw.hp), def = Math.round(armorDef * aw.def) + weaponDef;
  return { atk, hp, def, hpPct, atkPct, crit, critDmg, skillPct, healPct, shieldBonus, atkSpd, lifesteal, goldPct, cdr, dmgRed, thorns, bossDmg, xpPct, weapon };
}
const RESOURCE_KEYS = ['gold', 'wood', 'ore', 'herb', 'cloth', 'flour', 'leather', 'gems'];
// 建築升級成本每級的倍率。2026-11-16:1.6 → 1.75(progression-sim 14 天:加了行商與服務漲價後,1.6 會在第 14 天就把全村升滿 70/70)。
const UPGRADE_GROWTH = 2.1;   // 2026-11-16 第二輪:裝備階級讓獵人的錢全部流回村莊後,1.75 在 5 個 seed 裡有 3 個第 15 天就全滿
const MATERIAL_KEYS = Object.keys(MATERIALS), PRODUCT_KEYS = Object.keys(PRODUCTS);
const UNBUILT = new Set(['academy', 'training', 'enhancement', 'dungeon']);
const GATE = { ...EXITS[0].out };  // 東門外
const NAMES = ['艾登', '莉雅', '羅恩', '賽琳', '伊諾', '芙蕾雅', '瑪琳', '卡爾', '艾莉', '奧斯卡', '薇拉', '雷恩', '希露', '米洛', '露娜', '阿斯特',
  // 後 16 個(Z2A,UX 稽核 #15):獵人＋流浪英雄加起來常常超過 16 位,名字不夠用就會同名;前 16 個的順序不動(開局獵人照 index 取名)
  '凱爾', '提亞', '朵拉', '維克', '蕾娜', '格雷', '諾亞', '菲歐', '史黛', '塔倫', '貝琳', '洛基', '妮可', '伊森', '索菲', '亞倫'];
// 名字的性別(2026-11-15,紙娃娃男/女身體):NAMES 的名字本身就分男女,外觀跟著名字走(名字認得就用名字,
// 不認得的自訂名才退回 id 雜湊 / 存檔值)。伊諾、阿斯特 → 男(開局 16 人照 index 男女交錯的位置),菲歐 → 女;男女各 16。
const MALE_NAMES = ['艾登', '羅恩', '伊諾', '卡爾', '奧斯卡', '雷恩', '米洛', '阿斯特', '凱爾', '維克', '格雷', '諾亞', '塔倫', '洛基', '伊森', '亞倫'];
const FEMALE_NAMES = ['莉雅', '賽琳', '芙蕾雅', '瑪琳', '艾莉', '薇拉', '希露', '露娜', '提亞', '朵拉', '蕾娜', '菲歐', '史黛', '貝琳', '妮可', '索菲'];
export const NAME_GENDER = Object.freeze(Object.fromEntries([...MALE_NAMES.map(n => [n, 'm']), ...FEMALE_NAMES.map(n => [n, 'f'])]));
export function nameGender(name) { return typeof name === 'string' && Object.prototype.hasOwnProperty.call(NAME_GENDER, name) ? NAME_GENDER[name] : null; }
// 英雄與流浪英雄看得到魔物的距離(格):狩獵區很大,看不到的魔物要在區內搜尋才找得到。
const SIGHT = 12;
// 魔物的「主動攻擊範圍」(世界單位):超出這個距離的敵人不會被追、也不會被鎖定。
// 獵人的視野 SIGHT 比它大很多 → 獵人會主動找上門,魔物只在自己地盤上迎戰。
const AGGRO = { boss: 15,
  // 2026-10-26 新增 21 隻(8 方向素材):主動攻擊範圍照體型/速度給
  sprout: 5, ram: 6.5, mole: 4.5, shroom: 5, boar: 7.5, vine: 4.5, wolfman: 8.5, moss: 6, snowhare: 7,
  yeti: 7, snowman: 5, icebeetle: 4.5, kobold: 6, boulder: 4.5, goat: 7, mummy: 5.5, cactus: 4, scorpion: 6.5,
  floraspirit: 5.5, birchling: 5, stag: 8 };
export const ENEMIES = {
  // 2026-10-26:舊的 slime / wolf / golem / ogre 從出怪表移除,野外只留 8 方向新魔物(王還是 treant)。
  // 21 隻用 PixelLab 8 方向素材做的(每區 3 隻;數值從小型到大型排) ----
  // 2026-11-16 平衡(tools/progression-sim.mjs 14 天):獵人大多在草原/山地/雪原自主狩獵,木材只有森林魔物掉 →
  //   木材整局卡在 0–30、鐵礦堆到 1500,建築升級被木材卡死。木材分散到各區的常見魔物(花芽妖、蕈菇怪、雪人、地精、仙人掌),
  //   順手把同區多出來的鐵礦/麵粉讓一點出來;森林領主(樹人)本來就該掉一大堆木頭 10 → 20。
  // 2026-11-18 平衡:亞麻布只在森林/雪原/沙漠掉,獵人大多在草原與白樺林 → 第 2–16 天常 0–10 份(床鋪、繃帶、頭盔/腿甲/手套都要它),
  //   藥草、麵粉卻堆到上千。公羊(羊毛)與花妖精(花莖纖維)讓一部分麵粉/藥草改掉亞麻布。
  // 2026-11-18 生態區特產(docs/BALANCE.md「生態區特產與缺料偏好」):獵人一律去「打得動的最高危險區」→ 山麓一區每隻掉 1.6 木材＋鐵礦,
//   比主打木材的橡木密林(1.5)還多,低危險區沒人去(30 天森林魔物只被打幾十隻)。現在每區主產一兩樣、而且是全圖最好的來源:
//   橡木密林 木材 2.75/隻(山麓 0.9)、鐵脊山麓 鐵礦 2.5/隻、白樺花原與霜杉林地 木材 1.25/1.0、白霜雪原 亞麻布 1.1/隻。
//   村莊缺某樣材料時,autoHuntRegion 讓部分獵人改去產那樣材料的「輕鬆」區(NEED_BIAS)。
  sprout: { hp: 60, attack: 9, speed: 0.9, gold: 16, xp: 20, drops: { flour: 3, herb: 2, wood: 1 } },
  ram: { hp: 88, attack: 13, speed: 1.25, gold: 22, xp: 27, drops: { flour: 1, leather: 2, cloth: 2 } },
  mole: { hp: 75, attack: 11, speed: 0.8, gold: 20, xp: 24, drops: { flour: 2, ore: 1 } },
  shroom: { hp: 70, attack: 12, speed: 0.7, gold: 20, xp: 25, drops: { herb: 2, wood: 2 } },
  boar: { hp: 105, attack: 16, speed: 1.5, gold: 26, xp: 31, drops: { leather: 3, wood: 2 } },
  vine: { hp: 95, attack: 14, speed: 0.62, gold: 24, xp: 29, drops: { wood: 5, herb: 1 } },
  wolfman: { hp: 120, attack: 17, speed: 1.55, gold: 30, xp: 36, drops: { leather: 3, cloth: 1 } },
  moss: { hp: 150, attack: 18, speed: 0.7, gold: 34, xp: 40, drops: { wood: 4, herb: 1, ore: 1 } },
  snowhare: { hp: 85, attack: 13, speed: 1.8, gold: 24, xp: 28, drops: { leather: 2, cloth: 2 } },
  yeti: { hp: 200, attack: 22, speed: 0.65, gold: 44, xp: 52, drops: { ore: 3, leather: 3, wood: 2 } },
  snowman: { hp: 140, attack: 15, speed: 0.75, gold: 32, xp: 37, drops: { wood: 1, cloth: 3 } },   // 樹枝手臂
  icebeetle: { hp: 160, attack: 16, speed: 0.6, gold: 34, xp: 39, drops: { ore: 3, herb: 1 } },
  kobold: { hp: 100, attack: 15, speed: 1.1, gold: 26, xp: 30, drops: { ore: 3, wood: 1 } },   // 礦坑支架木
  boulder: { hp: 210, attack: 23, speed: 0.5, gold: 46, xp: 54, drops: { ore: 4, wood: 2 } },   // 2026-11-16:5 seed 裡第 15 天鐵礦 400–800、木材常 0 → 山區讓一點鐵礦給木材
  goat: { hp: 130, attack: 18, speed: 1.4, gold: 30, xp: 35, drops: { leather: 2, ore: 1 } },
  mummy: { hp: 130, attack: 17, speed: 0.9, gold: 32, xp: 36, drops: { cloth: 3, herb: 1 } },
  cactus: { hp: 150, attack: 16, speed: 0.5, gold: 32, xp: 37, drops: { herb: 3, wood: 1 } },
  scorpion: { hp: 145, attack: 19, speed: 1.05, gold: 34, xp: 39, drops: { herb: 2, leather: 2 } },
  floraspirit: { hp: 70, attack: 11, speed: 1.3, gold: 22, xp: 26, drops: { herb: 2, cloth: 2 } },
  birchling: { hp: 110, attack: 14, speed: 0.85, gold: 26, xp: 31, drops: { wood: 5, herb: 1 } },
  stag: { hp: 125, attack: 16, speed: 1.5, gold: 30, xp: 34, drops: { leather: 3, herb: 1 } },
  boss: { hp: 1150, attack: 28, speed: 0.85, gold: 260, xp: 180, drops: { ore: 12, wood: 20, herb: 8, leather: 10, cloth: 8, flour: 10 } },
};
const QUESTS = [
  // 第 1 章原本是「村莊有 6 位獵人」,但開局就有 CLASSES.length(7)位 → 一開局就完成。改成「招募 1 位旅人」(state.recruited,開局 0)。
  // 2026-11-25 旅人取消:改成邀請 1 位流浪英雄(好感度夠就會答應;普通稀有度的門檻最低,開局約 1–2 分鐘就有人願意)。
  { title: '迎接新的獵人', description: '打開招募，邀請 1 位有好感的流浪英雄', target: 1, reward: { gold: 150, flour: 30 }, metric: s => s.recruited },
  { title: '餐廳的第一爐麵包', description: '在餐廳累計製作 20 份餐點', target: 20, reward: { gold: 200, herb: 30, cloth: 30 }, metric: s => s.counts.foodCrafted },
  { title: '建立戰利品循環', description: '透過交易所向獵人收購 10 份材料', target: 10, reward: { gold: 250, ore: 25 }, metric: s => s.counts.traded },
  { title: '鐵匠爐火', description: '把鐵匠鋪升至 2 級', target: 2, reward: { gold: 300, ore: 40 }, metric: s => s.buildings.forge },
  { title: '獵人的新武器', description: '製造 1 把精鐵武器（任一類型），等待獵人返村選購', target: 1, reward: { gold: 150, gems: 3 }, metric: s => s.counts.weaponsCrafted },
  { title: '討伐森林領主', description: '召集獵人，擊敗 1 位森林領主', target: 1, reward: { gold: 500, gems: 10 }, metric: s => s.bossKills },
  { title: '地下城的門後', description: '建造地下城入口，完成 1 層三人探險', target: 1, reward: { gold: 500, leather: 40, flour: 100 }, metric: s => s.counts.dungeonWins },
  // ── 中期委託(2026-11-16,QUEST_REVISION 2):第 7 章打完到 Lv.100 轉世之間原本空好幾天,
  // 補 10 章「每 1–2 個遊戲日一個」的小目標(用 tools/progression-sim.mjs 對過節奏)。
  // 指標都直接讀現有狀態;不要用 counts.skills(那是戰鬥中放技能的次數,不是學會的技能)。木材是中期最缺的材料,獎勵多給木材。
  { title: '熱鬧的獵人小屋', description: '升級獵人小屋增加名額，讓村莊中有 12 位獵人', target: 12, reward: { gold: 500, wood: 40, flour: 60 }, metric: s => s.hunters.length },
  { title: '獨當一面的老手', description: '多派獵人去狩獵、打地下城，讓 1 位獵人升到 Lv.25', target: 25, reward: { gold: 550, wood: 50, leather: 40 }, metric: s => maxHunterLevel(s) },
  { title: '城鎮的藍圖', description: '把城鎮大廳升至 3 級，其他建築才能再往上蓋', target: 3, reward: { gold: 600, wood: 60, herb: 50 }, metric: s => s.buildings.hall },
  { title: '更深的地底', description: '開啟自動續戰，把地下城最佳紀錄推進到第 13 層', target: 13, reward: { gold: 650, wood: 60, cloth: 40 }, metric: s => s.dungeon.bestFloor },
  { title: '學院的傳承', description: '在學院教獵人戰鬥技能，全村技能等級合計 15', target: 15, reward: { gold: 700, herb: 60, gems: 8 }, metric: s => s.hunters.reduce((n, h) => n + h.skillLevel, 0) },
  { title: '磨利每一把刀', description: '在強化精煉所強化獵人的武器，全村武器強化合計 +15', target: 15, reward: { gold: 750, leather: 60, gems: 8 }, metric: s => s.hunters.reduce((n, h) => n + h.weaponLevel, 0) },
  { title: '中堅的實力', description: '讓 1 位獵人升到 Lv.45', target: 45, reward: { gold: 850, wood: 80, flour: 100 }, metric: s => maxHunterLevel(s) },
  { title: '地城的深淵', description: '把地下城最佳紀錄推進到第 22 層', target: 22, reward: { gold: 950, wood: 100, cloth: 60, gems: 10 }, metric: s => s.dungeon.bestFloor },
  { title: '領主剋星', description: '出征冷卻一好就召集獵人，累計擊敗 15 位森林領主', target: 15, reward: { gold: 1050, wood: 110, gems: 12 }, metric: s => s.bossKills },
  { title: '傳奇的前夜', description: '讓 1 位獵人升到 Lv.65，轉世就在前方', target: 65, reward: { gold: 1200, wood: 120, gems: 15 }, metric: s => maxHunterLevel(s) },
  // ── 後期委託(2026-11-18,QUEST_REVISION 3):Lv.65(約第 12–15 天)到第一次轉世(約第 21–25 天)之間空 8–10 天,
  // 補 4 章,門檻照 tools/progression-sim.mjs(24 天、--sell、seed 1–5)的實測日期挑,讓每章間隔約 1–3 天。見 docs/BALANCE.md「後期委託」。
  { title: '深淵之下', description: '開著自動續戰，把地下城最佳紀錄推進到第 32 層（第 31 層起寶箱開出 Ⅳ 階裝備）', target: 32, reward: { gold: 1250, wood: 125, gems: 18 }, metric: s => s.dungeon.bestFloor },
  { title: '百戰的先鋒', description: '讓獵人持續狩獵、打地下城，讓 1 位獵人升到 Lv.80', target: 80, reward: { gold: 1300, wood: 130, gems: 20 }, metric: s => maxHunterLevel(s) },
  // 試過「8 棟建築 Lv.5」:各 seed 都落在第 18 天左右,跟等級章同一天完成(3/5 個 seed 間隔 0 天);第 38 層跟著獵人強度走,間隔比較平均。
  { title: '無底的地城', description: '讓等級最高的三人隊打自動續戰，把地下城最佳紀錄推進到第 38 層', target: 38, reward: { gold: 1350, wood: 135, gems: 22 }, metric: s => s.dungeon.bestFloor },
  { title: '百級前的最後一哩', description: '讓 1 位獵人升到 Lv.90，再 10 級就能在復活聖所轉世', target: 90, reward: { gold: 1400, wood: 140, gems: 25 }, metric: s => maxHunterLevel(s) },
  // 最終章固定是轉世(QUESTS 最後一個);獎勵跟著中期委託往上調。
  { title: '下一段獵魔人生', description: '讓 1 位 Lv.100 獵人在復活聖所轉世', target: 1, reward: { gold: 1500, wood: 150, gems: 30 }, metric: s => s.counts.rebirths },
];
function maxHunterLevel(s) { let n = 0; for (const h of s.hunters) if (h.level > n) n = h.level; return n; }
// 委託章節表的版本(存在 state.questRevision,serialize() 會整個 state 存下來)。
// 存檔的 state.quest 只有 { index, claimed },沒有章節 id;章節表一改,舊 index 指的就是別章。所以讀檔時用這個欄位判斷
// 存檔是哪一版的章節表 —— 欄位不存在(或不等於目前版本)= 舊的 8 章版(index 0–7,7 = 轉世)。
// 2 = 2026-11-16 在第 7 章與轉世之間插入 10 章中期委託(18 章,index 17 = 轉世)。
// 3 = 2026-11-18 在「傳奇的前夜」(index 16)與轉世之間插入 4 章後期委託(22 章,index 21 = 轉世)。
// 之後再改章節表:版本 +1,並在 migrateQuest() 補一段對照。
const QUEST_REVISION = 3;
const LEGACY_QUEST_LAST = 7;   // 版本 1(8 章)的最後一章 index = 轉世
const REV2_QUEST_LAST = 17;    // 版本 2(18 章)的最後一章 index = 轉世
// 舊存檔 → 目前章節表。回傳 { index, claimed, finalPaid }。
// 版本 2 → 3:
// - index 0–16:順序沒變 → 原 index、claimed=false(claimed 只在最終章有意義:領完非最終章會直接前進到下一章)。
// - index 17(轉世章):接到新的轉世章 index(QUESTS.length - 1),claimed 照存檔(已領完 = 全部完成,不會被拉回去重做
//   新插入的 4 章)。代價:停在轉世章、還沒領的玩家不會拿到新插入 4 章的獎勵(他們已經過了那段進度)。
// - finalPaid 照存檔(版本 1 已領過轉世獎勵的存檔,走到最終章時仍不重複發)。
// 版本 1(沒有 questRevision,或不認得的值):
// - index 0–6:這 7 章順序沒變 → 原 index。
// - index 7(轉世章,還沒領):新表 index 7 剛好是第一個中期委託 → 從那裡接著玩,轉世留到最後一章。
// - 版本 1 已領完最終章(index 7 + claimed):同樣接到 index 7、claimed=false(中期委託都還沒領過,不會卡在「全部完成」);
//   轉世獎勵已經發過,記 finalPaid=true,走到新的最終章時只標記完成、不重複發獎。
function migrateQuest(source) {
  const raw = source?.quest, revision = source?.questRevision;
  if (revision === QUEST_REVISION) {
    const index = integer(raw?.index, 0, 0, QUESTS.length - 1);
    return { index, claimed: raw?.claimed === true && raw?.index === QUESTS.length - 1, finalPaid: source.questFinalPaid === true };
  }
  if (revision === 2) {
    // 舊轉世章已領完 → 新轉世章(全部完成);還沒領 → 停在 index 17 = 新插入的第一章(指標讀現況,已達成的章可以直接連領,拿到新獎勵)
    const old = integer(raw?.index, 0, 0, REV2_QUEST_LAST), done = old === REV2_QUEST_LAST && raw?.claimed === true && raw?.index === REV2_QUEST_LAST;
    return { index: done ? QUESTS.length - 1 : old, claimed: done, finalPaid: source.questFinalPaid === true };
  }
  const index = integer(raw?.index, 0, 0, LEGACY_QUEST_LAST);
  return { index, claimed: false, finalPaid: index === LEGACY_QUEST_LAST && raw?.claimed === true };
}
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const number = (n, fallback, min = 0, max = 1e9) => typeof n === 'number' && Number.isFinite(n) ? clamp(n, min, max) : fallback;
const integer = (n, fallback, min = 0, max = 1e9) => Math.floor(number(n, fallback, min, max));
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const result = (ok, message) => ({ ok, message });
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const xpNeeded = level => Math.round((30 + level * 8) * 1.4);
// 2026-12 怪物圖鑑里程碑：每種魔物 50／200／500 殺各給星晶，並讓全村攻血永久 +0.25%（最多全部 22 種 × 3 階 = +16.5%）
const MONSTER_CODEX_MILESTONES = [50, 200, 500];
const MONSTER_CODEX_GEMS = [5, 10, 20];
const MONSTER_CODEX_BONUS = 0.0025;
// 2026-12 每日委託（真實時間每天 0 點重算，不懲罰漏一天）：每天從池子固定抽 3 個
const DAILY_BOUNTY_POOL = [
  { id: 'hunt-clean', title: '清剿魔物', desc: '今天累計擊殺 25 隻魔物', metric: 'totalKills', target: 25, reward: { gold: 180, gems: 1 } },
  { id: 'dungeon-delver', title: '地城探險', desc: '今天完成 2 層地下城', metric: 'dungeonWins', target: 2, reward: { gold: 200, ore: 15, gems: 1 } },
  { id: 'arena-challenger', title: '競技場挑戰', desc: '今天在競技場贏 1 場', metric: 'arenaWins', target: 1, reward: { gold: 150, gems: 1 } },
  { id: 'market-day', title: '市場交易日', desc: '今天向獵人收購 10 份材料', metric: 'traded', target: 10, reward: { gold: 180, flour: 10 } },
  { id: 'baker', title: '餐廳開爐', desc: '今天製作 10 份餐點', metric: 'foodCrafted', target: 10, reward: { gold: 160, herb: 8 } },
  { id: 'drill', title: '訓練日', desc: '今天訓練獵人 2 次', metric: 'trained', target: 2, reward: { gold: 160, ore: 8 } },
  { id: 'boss-hunt', title: '討伐首領', desc: '今天擊敗 1 位森林領主', metric: 'bossKills', target: 1, reward: { gold: 250, gems: 2 } },
  { id: 'forge-day', title: '鐵匠爐火', desc: '今天鍛造 1 件裝備', metric: 'gearCrafted', target: 1, reward: { gold: 180, ore: 10 } },
];
const DAILY_METRICS = {
  totalKills: s => s.totalKills || 0, bossKills: s => s.bossKills || 0, dungeonWins: s => s.counts?.dungeonWins || 0,
  arenaWins: s => s.arena?.wins || 0, traded: s => s.counts?.traded || 0, foodCrafted: s => s.counts?.foodCrafted || 0,
  trained: s => s.counts?.trained || 0, gearCrafted: s => s.counts?.gearCrafted || 0,
};
const DAILY_METRIC_KEYS = Object.keys(DAILY_METRICS);
// 2026-12 競技場賽季：每 28 天（真實時間）一季，季末依上季勝場給星晶，勝敗與對手曲線重新開始；生涯最佳保留
const ARENA_SEASON_DAYS = 28;
const ARENA_SEASON_REWARDS = [{ wins: 50, gems: 10 }, { wins: 20, gems: 5 }, { wins: 5, gems: 2 }];
const arenaSeasonReward = wins => ARENA_SEASON_REWARDS.find(r => wins >= r.wins)?.gems || 0;
// 2026-11-18 使用者要求拿掉修煉冷卻,只靠學費限制(docs/BALANCE.md「修煉」)。
// 2026-11-17 修煉重訂:原本 20 金幣＋5 級、冷卻 10 秒 → 一直按修煉,第 8 天就 Lv.100、30 天轉世 94 次(長線目標全被跳過)。
// 改成:每次給「目前等級 1 級份」的經驗(修煉地每升 1 級多 25%,Lv.5 = 2 級份),學費隨等級平方上漲,冷卻 30 秒;學費照舊付給村莊
const TRAIN = { cost: level => 20 + level * 10, levels: bLv => 1 + 0.25 * (Math.max(1, bLv) - 1) };
// 2026-11-18 獵人自己修煉(docs/BALANCE.md「滿裝獵人自己修煉」):七格都是最高階、鍛造屋沒東西可賣的獵人,回村辦完事用多的個人金幣修煉一次。
//   reserve:修煉後錢包至少留這麼多。設施全滿時吃喝睡療傷一輪 92 金(46 × 2),500 金 ≈ 5 趟,一路沒收入也付得起
//   perVisit:每趟回村(或地下城每層休整)最多幾次;offlineVisitSec:離線外推時多久算回村一趟(第 24–31 天實測每位獵人約 45 秒回村一趟)
//   2026-11-26 獵人打到快沒血/背包滿才回村後,回村間隔變長:第 10–15 天(seed 6/9)兩次出門的間隔中位數 64 秒 → 103–114 秒(×1.7),所以 45 → 75
export const AUTO_TRAIN = { reserve: 500, perVisit: 1, offlineVisitSec: 75 };
// 這一世累積的經驗(Lv.1 起算):離線外推用
const lifetimeXp = h => { let n = h.xp || 0; for (let l = 1; l < h.level; l++) n += xpNeeded(l); return n; };
// 離線收益:最多算 8 小時;前 sample 秒真的模擬,其餘照這段的速率外推(見 offlineFinish)。
// 2026-11-18:前 warm 秒是暖機(照實算、不當速率),速率窗 = sample − warm 秒(docs/BALANCE.md「離線收益」)
export const OFFLINE = { max: 8 * 3600, sample: 240, warm: 60 };
// 離線外推另外算的統計(服務有庫存上限、付給村莊的錢要扣掉服務與裝備)、照流浪英雄速率(不是獵人野外秒數)外推的統計
const OFFLINE_SPECIAL_COUNTS = new Set(['services', 'serviceIncome', 'hunterPay', 'wanderPay']);
const OFFLINE_WANDER_COUNTS = new Set(['wanderGold', 'wanderPay', 'wandererPurchases']);
// 外推的時間至少這麼長才讓每位獵人逛一次鍛造屋(一個遊戲日;更短的離線不一定每個人都回過村)
const OFFLINE_SHOP_MIN = 240;
// 騎乘(docs/PAPERDOLL.md §20,DV2 C1):獵人欄位 h.mount = 坐騎物種 id(ENEMIES 的鍵,不含 boss)或 null。
// 騎著時所有移動(路線、遠程後撤、手動操控)的走速 × MOUNT_SPEED_MULT。1.3 是我們定的:DV2 有騎乘走速表
// (Character2.SEB_H_WALK_MONSTER_SPEED),但數值沒有逆向出來。出招時序、攻擊間隔、射程都不變(只有動畫換成騎乘動作)。
// 倒地(野外、地下城、競技場)一律自動下坐騎(h.mount = null)。存檔:舊存檔沒有這個欄位 → null;不合法的值 → null。
export const MOUNT_SPEED_MULT = 1.3;
// 騎乘(§20):只有四足、能「坐」的魔物可騎(assets/mounts.json seat=sit)。雙足/植物/雪人等 seat=stand 的物種
// 騎上去是站在牠頭頂、不拿武器(DV2 乗る_立つ),畫面怪,2026-11-14 收斂成不可騎;ride_stand 動作仍在資料包。
export const RIDEABLE = Object.freeze(['boar', 'goat', 'mole', 'ram', 'scorpion', 'stag']);
// 2026-12 坐騎收集：圖鑑累計擊殺 25 隻可馴服該物種；每收集 1 種全體獵人攻血 +1%
export const MOUNT_TAME_KILLS = 25;
// 性別(docs/DV2-PHASE6.md G6):'m' | 'f',只影響紙娃娃外觀(女性頭部件 head_f_*,沒有就是男性頭;身體共用)。
// 新獵人由 id 雜湊決定(約一半一半)——不呼叫 random(),所以招募/戰鬥的隨機數序列跟以前完全一樣。
export const GENDERS = Object.freeze(['m', 'f']);
export function hunterGender(id) {
  let x = 0x811c9dc5; const t = String(id ?? '');
  for (let i = 0; i < t.length; i++) { x ^= t.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; }
  return (x >>> 7) & 1 ? 'f' : 'm';
}
export const isRideable = sp => typeof sp === 'string' && RIDEABLE.includes(sp) && own(ENEMIES, sp);
// ── 2026-11-25 招募好感度(AFFINITY 在 pixel-data.js;規則見 docs/BALANCE.md「招募好感度」) ──
// 純函式,遊戲(recruit/recruitQuote)、介面(招募卡、徽章、顧問提示)與測試共用同一份公式。
// 需要的好感度:稀有度越低越低;不認得的稀有度當最高門檻
export const affinityNeed = rarity => own(AFFINITY.need, rarity) ? AFFINITY.need[rarity] : 100;
// 接受邀請的機率 0–1:好感度 ≥ 門檻 = 1;門檻以下 ramp 點內線性下降;再低 = 0
export function recruitChance(w) {
  const need = affinityNeed(w?.rarity), aff = Number(w?.affinity) || 0;
  if (aff >= need) return 1;
  return Math.max(0, Math.min(1, (aff - (need - AFFINITY.ramp)) / AFFINITY.ramp));
}
// 新來的流浪英雄起始好感度:依 id 雜湊落在 AFFINITY.start 範圍內(不擲骰 → 亂數序列不變,同一個 id 永遠同一個值)
export function affinityStart(id) {
  let x = 0x9e3779b9; const t = String(id ?? '');
  for (let i = 0; i < t.length; i++) { x ^= t.charCodeAt(i); x = Math.imul(x, 0x85ebca6b) >>> 0; x ^= x >>> 13; }
  const [lo, hi] = AFFINITY.start; return lo + ((x >>> 0) % (hi - lo + 1));
}
// 2026-11-25 UX:最近一次好感度變化(w.affLast,見 addAffinity)。只有這幾種 kind;svc/miss/gear 一定帶物品,其他 item/name 一律 null。
const AFF_LAST_KINDS = new Set(['svc', 'miss', 'trade', 'refuse', 'gear', 'fail', 'offline']), AFF_ITEM_KINDS = new Set(['svc', 'miss', 'gear']);
function affItemName(kind, item, name) {
  if (kind === 'svc' || kind === 'miss') return own(PRODUCTS, item) ? PRODUCTS[item].name : null;
  if (kind === 'gear') return (typeof name === 'string' && name) || (own(EQUIP, item) ? EQUIP[item].name : null);
  return null;
}
// 讀檔:kind 不認得、delta 不是有限非零數、時間不對、該帶物品的物品不存在 → 整筆丟掉(回 undefined);名稱一律重算或過濾
// 2026-11-26 拿掉日夜:時間從遊戲天數 day 改成真實時間 at(毫秒)。
//   at:有限正數;比現在還晚(換裝置/時鐘倒退)就夾到現在。
//   舊存檔只有 day(1..舊的今天 oldDay 的整數)→ 換算 at = now − (oldDay − day) × 一個舊遊戲日(1× 時 240 秒);day 不合法照舊丟掉。
const OLD_DAY_SEC = 240;   // 舊的「一天」= 240 遊戲秒;只用在讀舊存檔的換算
function sanitizeAffLast(v, now, oldDay) {
  if (!v || typeof v !== 'object' || !AFF_LAST_KINDS.has(v.kind)) return undefined;
  const delta = v.delta;
  if (typeof delta !== 'number' || !Number.isFinite(delta) || delta === 0) return undefined;
  let at;
  if (v.at !== undefined) { if (typeof v.at !== 'number' || !Number.isFinite(v.at) || v.at <= 0) return undefined; at = Math.min(v.at, now); }
  else { const day = v.day; if (!Number.isInteger(day) || day < 1 || day > oldDay) return undefined; at = now - (oldDay - day) * OLD_DAY_SEC * 1000; }
  if (!AFF_ITEM_KINDS.has(v.kind)) return { kind: v.kind, delta: clamp(delta, -100, 100), item: null, name: null, at };
  const okItem = v.kind === 'gear' ? own(EQUIP, v.item) : own(PRODUCTS, v.item);
  if (!okItem) return undefined;
  const saved = v.kind === 'gear' && typeof v.name === 'string' ? v.name.replace(/[<>&"'`\x00-\x1f]/g, '').slice(0, 32) : '';
  return { kind: v.kind, delta: clamp(delta, -100, 100), item: v.item, name: affItemName(v.kind, v.item, saved), at };
}

// 2026-11-26 拿掉日夜:「夜晚變暗」(night)設定一起拿掉;舊存檔的 settings.night 讀檔時直接丟掉
// 2026-12-15 打擊回饋:8 項可各自開關(鏡頭震動沿用 settings.shake,其餘 7 項在 settings.feel);舊存檔沒有 feel 一律全開
const FEEL_KEYS = ['hitstop', 'hitflash', 'knockback', 'spark', 'particles', 'trail', 'numbers'];
const DEFAULT_FEEL = { hitstop: true, hitflash: true, knockback: true, spark: true, particles: true, trail: true, numbers: true };
function normalizeFeel(raw) { const f = { ...DEFAULT_FEEL }; if (raw && typeof raw === 'object') for (const k of FEEL_KEYS) if (typeof raw[k] === 'boolean') f[k] = raw[k]; return f; }
const DEFAULT_SETTINGS = { quality: 'high', dpr: 'auto', fps: 30, shadows: true, shake: true, dither: false, cwMode: true, camPitch: 32.1, dof: 100, uiScale: 'auto', pilotNoCd: false, feel: { ...DEFAULT_FEEL } };   // camPitch = 3D 鏡頭俯仰(度,13~68;預設 32.1° = 0.56 rad);dof = 景深強度 %(0 關,100 = 原本強度,最多 125);cwMode = Cinderwatch 實驗渲染管線
// Additional dynamic counter keys written during gameplay that are not initialized in fresh().
const EXTRA_COUNT_KEYS = ['autoJunk', 'autoJunkGold', 'gemsBought', 'gemsBoughtGold', 'matSold', 'matSoldGold', 'merchantBuys', 'promoted', 'skills', 'tradeGold', 'wandererPurchases', 'recruitDeclined'];
// Legacy class IDs removed on 2026-10-24 (ranger/witchhunter -> archer) and 2026-11-22 (traveler -> berserker).
const normalizeClassId = id => (id === 'ranger' || id === 'witchhunter') ? 'archer' : id === 'traveler' ? 'berserker' : id;
// Validate a JSON string or object save payload and return a dry-run preview without touching live state.
export function inspectSave(input) {
  let source = input;
  if (typeof source === 'string') {
    const cleaned = source.replace(/^\uFEFF/, '').trim();
    if (!cleaned) return { ok: false, error: '存檔內容是空的。' };
    try { source = JSON.parse(cleaned); } catch { return { ok: false, error: 'JSON 格式錯誤，無法讀取存檔。' }; }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return { ok: false, error: '這不是有效的暮影村存檔檔案。' };
  }
  if (source.version === 1) {
    return { ok: false, error: '這是舊版 3D 暮影村（v1）的存檔，無法匯入像素版。' };
  }
  if (source.version !== 2 && source.version !== 3 && source.version !== 4) {
    return { ok: false, error: '不支援的存檔格式或版本，請選擇由暮影村匯出的 JSON 存檔。' };
  }
  const b = source.buildings;
  if (!b || typeof b !== 'object' || Array.isArray(b) || typeof b.hall !== 'number' || !Number.isFinite(b.hall) || b.hall < 1 || b.hall > 5) {
    return { ok: false, error: '存檔缺少有效的村莊建築資料，請確認是否為暮影村存檔。' };
  }
  if (!Array.isArray(source.hunters) || !source.hunters.some(h => h && own(CLASS, normalizeClassId(h.classId)))) {
    return { ok: false, error: '存檔缺少有效的獵人資料，無法匯入。' };
  }
  const hasCoreNum = (typeof source.gold === 'number' && Number.isFinite(source.gold))
    || (typeof source.time === 'number' && Number.isFinite(source.time))
    || (typeof source.day === 'number' && Number.isFinite(source.day));
  if (!hasCoreNum) {
    return { ok: false, error: '存檔缺少基本資源或時間資料，無法匯入。' };
  }
  let cloned, preview;
  try {
    cloned = JSON.parse(JSON.stringify(source));
    preview = createGame(cloned);
  } catch {
    return { ok: false, error: '存檔資料損毀或格式異常，無法載入。' };
  }
  const ps = preview.state;
  if (!ps || !Array.isArray(ps.hunters) || !ps.hunters.length || !Number.isFinite(ps.gold) || !Number.isFinite(ps.time)) {
    return { ok: false, error: '存檔資料異常，無法還原村莊狀態。' };
  }
  const savedAt = Number.isFinite(source.exportedAt) ? source.exportedAt : Number.isFinite(source.savedAt) ? source.savedAt : null;
  return {
    ok: true,
    data: cloned,
    summary: {
      version: source.version,
      migrated: source.version !== 4,
      time: ps.time,   // 遊戲時間(模擬秒);2026-11-26 起沒有「第 N 天」
      gold: ps.gold,
      gems: ps.gems,
      hunters: ps.hunters.length,
      hall: ps.buildings.hall,
      bestFloor: ps.dungeon.bestFloor,
      difficulty: DIFFICULTIES[ps.difficulty]?.name || '初級',
      totalKills: ps.totalKills,
      savedAt,
    },
  };
}
// 設定面板的畫質/效能選項:只接受合法值,舊存檔缺欄位就補預設
// 各地區的怪物數量等級(1-3):舊存檔沒有這個欄位就補預設,超出範圍夾回來,只認真的狩獵區。
function normalizeRegionDensity(raw) {
  const out = {};
  for (const r of REGIONS) if (r.id !== 'village') { const n = Math.round(Number(raw?.[r.id])); out[r.id] = n >= 1 && n <= 3 ? n : DEFAULT_REGION_DENSITY; }
  return out;
}
function normalizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === 'object') {
    if (raw.quality === 'low' || raw.quality === 'high') s.quality = raw.quality;
    if (['auto', '1', '1.5', '2'].includes(String(raw.dpr))) s.dpr = String(raw.dpr);
    if (raw.fps === 60 || raw.fps === 30) s.fps = raw.fps;
    if (typeof raw.shadows === 'boolean') s.shadows = raw.shadows;
    if (typeof raw.shake === 'boolean') s.shake = raw.shake;
    if (typeof raw.dither === 'boolean') s.dither = raw.dither;
    if (typeof raw.cwMode === 'boolean') s.cwMode = raw.cwMode;
    if (typeof raw.pilotNoCd === 'boolean') s.pilotNoCd = raw.pilotNoCd;
    if (Number.isFinite(raw.camPitch)) s.camPitch = Math.round(Math.max(13, Math.min(68, raw.camPitch)) * 10) / 10;
    if (Number.isFinite(raw.dof)) s.dof = Math.round(Math.max(0, Math.min(125, raw.dof)));
    if (raw.uiScale === 'auto') s.uiScale = 'auto'; else if (Number.isFinite(raw.uiScale)) s.uiScale = [1, 1.15, 1.3, 1.5].reduce((a, b) => Math.abs(b - raw.uiScale) < Math.abs(a - raw.uiScale) ? b : a);   /* 2026-11-11:介面只放大不縮小,舊的 0.75/0.85 落到 1 */   // '自動' 或級距(0.75/0.85/1/1.15/1.3/1.5)；舊存檔的數字(0.95、1.4…)夾到最近級距，其他一律 'auto'
  }
  s.feel = normalizeFeel(raw && typeof raw === 'object' ? raw.feel : null);   // 新物件,不共用 DEFAULT_SETTINGS.feel
  return s;
}
// opts.now:真實時間的時鐘(回傳毫秒,預設 Date.now)。2026-11-26 起「隔天」類規則(流浪英雄補人、婉拒冷卻、好感度上次變化的時間)
//   都看真實時間;核心不直接呼叫 Date.now,測試與 progression-sim 注入自己的時鐘就能完全重現。
export function createGame(saved = null, opts = {}) {
  const state = {};
  let clock = typeof opts?.now === 'function' ? opts.now : () => Date.now();
  const realNow = () => { const v = Number(clock()); return Number.isFinite(v) ? v : Date.now(); };
  // 2026-11-24 學院等級加成(C3) + 2026-12-25 武器法杖技能增傷(skillPct):所有技能傷害倍率都經過這一個入口(地圖、地下城、競技場、預估共用)。
  const skillSlotMult = (h, sk) => skillSlotMultBase(h, sk) * ((state.wanderers || []).includes(h) ? 1 : academySkillMult(state.buildings?.academy)) * (1 + (h?.skillPct || 0));
  let rects = [], roads = [], ponds = [], nav = { nodes: [], edges: [], thru: null }, vnav = null;
  // 地圖物件的碰撞(src/world-props.js 是唯一來源):野外物件與地區立牌固定不變(建一次),村裡的物件跟著建築位置重建(rebuildNavigation)。
  const wildIndex = createPropIndex([...wildProps(), ...signProps()]);
  let townIndex = createPropIndex([]);
  const propHit = (x, z, pad = 0) => wildIndex.hit(x, z, pad) || townIndex.hit(x, z, pad);
  const propAlong = (a, b) => wildIndex.hitAlong(a, b) || townIndex.hitAlong(a, b);
  // 隨機目標點(魔物生點、閒晃點、獵人搜尋點)要離物件外框至少 0.35:不然會選在樹幹旁邊、繞著樹一直走不到。
  const openSpot = (x, z) => !propHit(x, z, 0.35);
  const id = prefix => `${prefix}${++state.nextId}`;
  const random = () => { state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0; return state.seed / 4294967296; };
  const log = (text, tone = 'info') => { state.log.unshift({ id: id('log'), text, tone }); state.log.length = Math.min(32, state.log.length); };
  // 2026-11-16:持續收購讓「交易所收購」佔掉事件列 75%(一分鐘 21/28 則)→ 20 秒內連續的收購合併成同一行累計,
  //   不把升級、委託、首領等重要訊息擠出畫面左上只顯示 3 則的事件列。事件列不存檔,不影響存檔與模擬。
  let tradeAgg = null;
  function tradeLog(h, quantity, coins) {
    if (tradeAgg && state.log[0] === tradeAgg.entry && state.time - tradeAgg.t < 20) {
      tradeAgg.n++; tradeAgg.qty += quantity; tradeAgg.coins += coins; tradeAgg.t = state.time;
      tradeAgg.entry.text = `交易所成交 ${tradeAgg.n} 趟，共收購 ${tradeAgg.qty} 份材料，支付 ${tradeAgg.coins} 金幣。`; return;
    }
    log(`交易所收購 ${h.name} 的 ${quantity} 份材料，支付 ${coins} 金幣。`, 'loot');
    tradeAgg = { entry: state.log[0], n: 1, qty: quantity, coins, t: state.time };
  }
  // T69:帶 targetId 的命中特效在建立時就記下目標型別(bodyType)。擊殺那一 tick 目標會在第一次繪製前
  // 被移出 state.enemies,世界端沒有這個欄位就只能退回腳下與預設大小(只影響特效錨點,不影響傷害/戰鬥)。
  // T106:暴擊。原本的判定是 `crit: damage >= attack * 1.25`,但傷害就是 Math.round(attack)、沒有變異,
  // 所以暴擊從來不會發生——暴擊傷害字、crit-spray 粒子、暴擊音效、鏡頭震動的暴擊格、T106 的停格全是死碼。
  // 補上真正的骰子:15% 機率 1.5 倍傷害(平均輸出 +7.5%)。
  const CRIT_CHANCE = 0.15, CRIT_MULT = 1.5;
  const heroCrit = h => Math.min(0.75, CRIT_CHANCE + (h?.crit || 0));
  const heroCritMult = h => CRIT_MULT + (h?.critDmg || 0);
  const rollCrit = (h = null, rnd = random) => rnd() < heroCrit(h);
  // 2026-11-24:技能自帶的打擊感(sk.impactFeel = { amp: 震動 px, ms: 震動毫秒, stop: 停格毫秒 }),排在命中那一刻(delay 秒後,世界端倒數)。
  // 只給畫面用(state.shake / state.hitstop 不存檔),不動傷害與時序。同一 tick 已有更大的震動/停格就不蓋掉。
  function impactFeel(f, delay = 0) {
    const d = Math.max(0, delay || 0), prev = state.shake, hs = state.hitstop;
    if (f.amp > 0 && f.ms > 0 && !(prev && prev.t === state.time && prev.amp > f.amp)) state.shake = { amp: f.amp, ms: f.ms, seq: (prev?.seq || 0) + 1, t: state.time, delay: d };
    if (f.stop > 0 && !(hs && hs.t === state.time && hs.ms > f.stop)) state.hitstop = { ms: f.stop, seq: (hs?.seq || 0) + 1, t: state.time, delay: d };
  }
  const effect = (type, p, extra = {}) => { const fxObj = { id: id('fx'), type, x: p.x, z: p.z, age: 0, ...(p.type && extra.targetId != null ? { bodyType: p.type } : {}), ...extra }; state.effects.push(fxObj); if (state.effects.length > 100) state.effects.splice(0, state.effects.length - 100);
    // T95:重擊的鏡頭震動請求。只給畫面用,不動傷害數字與戰鬥時序;state.shake 不存檔(serialize 會清成 null)。
    // 振幅表(1440x900 DPR1 基準,世界端再乘 scale/baseScale):技能命中 3.5px/220ms、王打中獵人 4.5px/260ms、
    // 暴擊 2px/140ms、普通命中 1px/90ms。同一 tick 兩個事件取大的,不相加。
    const amp = (extra.noImpact || extra.noShake) ? 0
      : extra.finisher ? 4.5
      : type === 'livefx' && extra.skill && extra.value > 0 ? 3.5
      : type === 'hit' && extra.by === 'boss' ? 4.5
      : extra.crit ? 2
      : extra.value > 0 && ['hit', 'arrow', 'spell', 'slash', 'holy'].includes(type) ? 1 : 0;
    if (amp > 0) {
      const ms = amp >= 4.5 ? 260 : amp === 3.5 ? 220 : amp === 2 ? 140 : 90, prev = state.shake;
      // 同一 tick 已排了技能自帶的延遲打擊感(impactFeel,delay > 0)→ 那一下才是這招的震動,不被施放當下的通用震動蓋掉
      if (!(prev && prev.t === state.time && (prev.amp >= amp || prev.delay > 0))) state.shake = { amp, ms, seq: (prev?.seq || 0) + 1, t: state.time };
    }
    // T106:重擊的停格請求(hitstop)。和震動用同一張事件表:技能命中/王打中獵人 90ms、暴擊 60ms,普通命中不停。
    // 只給畫面用——世界端只是「這幾毫秒不重畫」,state.time 與傷害結算照常,戰鬥時序與平衡不變。
    const hsMs = amp >= 3.5 ? 90 : amp === 2 ? 60 : extra.basicMelee && extra.value > 0 ? 35 : 0;   // 2026-12-15 近戰普攻也給短停格 35ms;暴擊 60ms/技能 90ms 不變
    if (hsMs > (state.hitstop && state.hitstop.t === state.time ? state.hitstop.ms : 0)) state.hitstop = { ms: hsMs, seq: (state.hitstop?.seq || 0) + 1, t: state.time };   // 同一 tick 取最大的,不被先結算的小停格蓋掉
    // T105:命中音效。用和震動同一張事件表,只挑有份量的:(暴擊)>命中>技能>治療>金幣>升級>倒地。
    // 音效完全在畫面層(node 測試沒有 AudioContext 時 sfx 自己跳過),不動傷害與戰鬥時序。
    if (!extra.noImpact && (extra.value > 0 || extra.crit || extra.healSfx || type === 'heal' || type === 'loot' || type === 'level' || type === 'death')) {
      if (type === 'livefx' && extra.value > 0) sfx('aoe');
      else if (type === 'hit' && extra.crit) sfx('crit');
      else if (extra.crit) sfx('crit');
      else if (['hit', 'arrow', 'spell', 'slash', 'holy'].includes(type) && extra.value > 0) sfx('hit', { gain: extra.by === 'boss' ? 1.3 : 1 });
      else if (type === 'heal' || extra.healSfx) sfx('heal');
      else if (type === 'loot') sfx('coin');
      else if (type === 'level') sfx('level');
      else if (type === 'death') sfx('place', { gain: 0.7 });
    }
    return fxObj;   // 2026-11-23:回傳特效物件 → 魔物命中延遲落地時(landHits)把顯示的傷害改成聖盾減免後的實際值
  };
  // 魔物近戰的命中延遲 = sheet 的命中格時間(impact - release 格 × 每格秒數,跟 pixel-world 的 monsterSheetPose 同一組 meta)。
  // 以前寫死 0.1 秒;現在打在「出手後 impact-release 格」= 0.075 秒(22 隻魔物都是 release 4 / impact 5 / .075 秒)。
  // 出手節奏(attackTimer)完全不變,只有傷害結算/閃光/命中特效的時間點跟著命中格走;查不到 meta 才退回 0.1。
  const monsterHitDelay = (() => {
    const memo = new Map();
    return (type) => {
      if (memo.has(type)) return memo.get(type);
      let delay = 0.09;
      try {
        const v = globalThis.PIXEL_ASSETS?.monsterSheets?.[type === 'boss' ? 'treant' : type];
        const meta = v?.meta ? (typeof v.meta === 'string' ? JSON.parse(v.meta) : v.meta) : null;
        const a = meta?.actions?.attack;
        if (a && Number.isFinite(a.frameTime)) {
          const rel = Number.isFinite(a.release) ? a.release : 3, imp = Number.isFinite(a.impact) ? a.impact : rel + 1;
          delay = Math.max(0.05, Math.min(0.4, Math.max(1, imp - rel) * a.frameTime));
        }
      } catch { /* meta 壞掉就退回 0.09 (對應 heroloom-monsters3 統一 1 格 = 0.09s) */ }
      memo.set(type, delay);
      return delay;
    };
  })();
  const canPay = cost => Object.entries(cost).every(([key, amount]) => state[key] >= amount);
  const pay = cost => { for (const [key, amount] of Object.entries(cost)) state[key] -= amount; };
  // ── 2026-11-19 持續製作(生活物資)──────────────────────────────────────────────
  // 每種物資可以設一個目標庫存(0 = 關)。每秒結算一次:庫存低於目標就用現有材料補到目標，
  // 材料不夠就停在那裡等材料(絕不賒帳)。跟「持續收購」同一個模式，只是方向相反:那邊補材料，這邊補成品。
  const CRAFT_TARGET_MAX = 999;
  const autoCraftMade = {};        // 這一輪累積自動做了幾份(回報用，不逐秒寫 log)
  const autoCraftStalled = new Set();   // 目前停在「材料不足」的物資(只在一開頭提醒一次，恢復後解除)
  let autoCraftTimer = 0, autoCraftTicks = 0;
  function craftTargetOf(id) { const t = state.craftTargets?.[id]; return Number.isFinite(t) ? Math.max(0, Math.min(CRAFT_TARGET_MAX, Math.round(t))) : 0; }
  function runCraftTargets(dt) {
    autoCraftTimer += dt; if (autoCraftTimer < 1) return; autoCraftTimer = 0;
    let made = 0;
    for (const id of PRODUCT_KEYS) {
      const target = craftTargetOf(id); if (!target) continue;
      const p = PRODUCTS[id]; if (!state.buildings[p.building]) continue;          // 設施沒蓋就不能做
      const deficit = target - (state.stocks[id] || 0); if (deficit <= 0) { autoCraftStalled.delete(id); continue; }
      const batches = Math.ceil(deficit / p.amount); let done = 0;
      while (done < batches) { const cost = {}; for (const [k, a] of Object.entries(p.cost)) cost[k] = a; if (!canPay(cost)) break; pay(cost); done++; }
      if (!done) {   // 材料不足:停著等材料，只在剛停下來時提醒一次(不然每 20 秒重講一次)
        if (!autoCraftStalled.has(id)) { autoCraftStalled.add(id); log(`${p.name}的持續製作暫停：材料不足，可到交易所發布收購。`, 'warning'); }
        continue;
      }
      autoCraftStalled.delete(id);
      const amount = done * p.amount; state.stocks[id] += amount; state.counts.crafted += amount; if (id === 'food') state.counts.foodCrafted += amount;
      autoCraftMade[id] = (autoCraftMade[id] || 0) + amount; made += amount;
    }
    if (!made) return;
    refreshQuest();
    if (++autoCraftTicks < 20) return;                                             // 約每 20 秒記一行，避免每秒洗版
    autoCraftTicks = 0;
    const text = Object.entries(autoCraftMade).map(([id, n]) => `${PRODUCTS[id].name} ${n}`).join('、');
    for (const k of Object.keys(autoCraftMade)) delete autoCraftMade[k];
    if (text) log(`自動補貨：${text} 份。`, 'info');
  }
  const buildingPoint = buildingId => state.layout[buildingId];
  // 2026-11-26 使用者:「移除環村道路,怪物可以自由漫遊到村莊出入口攻擊玩家」。以前的環村道路是魔物進不去、
  // 也不鎖定路上獵物的安全走廊(roadOk / onRingRoad),現在整段拿掉:魔物在自己的狩獵區裡哪裡都能走,一路到圍籬邊與出村口;
  // 唯一的禁區是村界以內(regionContains 本來就不含村莊)。魔物閒晃的目標點離村界只留 WANDER_PAD 格。
  const WANDER_PAD = 1.1, FLEE_AGGRO = 0.5;
  // 2026-10-31 使用者:「怪物在可行走區域邊緣不能來回抖動」。
  // 以前整步被擋就直接不動(或立刻換一個亂數目標,下一格又被擋),貼著海岸/區域邊界的魔物就會一格走一格回。
  // 改成:整步不行就試單一軸(沿著邊界滑),兩個軸都不行才判定走不動,並讓呼叫端停一段時間再換目標。
  // 上一格的位移(WeakMap,不進存檔):用來擋「小步又立刻掉頭」的微抖。
  const lastStepOf = new WeakMap();
  // ── 移動 = 直線(可以斜走)。2026-11-15 使用者:「允許斜走，90度分界分四個象限，每個象限一個動畫方向」──
  // 2026-11-13 的 Phase 2(docs/DV2-ADOPTION-PLAN.md)曾把所有走路改成只沿畫面 4 軸走階梯(src/dir4.js stairStep);已撤回。
  // 現在所有走路(獵人/流浪英雄的路線、魔物的追擊與閒晃、遠程後撤、手動操控、戰鬥中的分散站位)都走直線,
  // 被擋時照舊退回「只走單一世界軸」的貼邊滑(stepAxis)。只有畫面上的「動畫方向」是 4 個(規則在 src/dir4.js,由 pixel-world.js 決定)。
  // 魔物移動的統一入口:stepAxis + 微抖抑制(走不到 0.06 格卻方向相反 → 這一格先不動,下一格再說)。
  function moveEnemy(enemy, tx, tz, maxStep, ok) {
    const p = stepAxis(enemy, tx, tz, maxStep, ok);
    if (!p) return false;
    const dx = p.x - enemy.x, dz = p.z - enemy.z, len = Math.hypot(dx, dz);
    const l = lastStepOf.get(enemy);
    // 防抖(這一步跟上一步方向相反就不走)不用在貼著地圖物件的時候:繞物件時切線方向本來就會轉,
    // 被擋下來又不更新上一步,魔物會一直貼在樹/岩石旁不動(2026-11-28 加碰撞外框後量到的卡住)。繞行的左右由 propSlide 記住,不會抖。
    if (l && len < 0.12 && !propHit(enemy.x, enemy.z, 0.08)) {
      const ll = Math.hypot(l.x, l.z);
      if (ll > 1e-6 && (dx * l.x + dz * l.z) / (len * ll) < -0.5) return false;
    }
    lastStepOf.set(enemy, { x: dx, z: dz });
    enemy.x = p.x; enemy.z = p.z;
    return true;
  }
  // 直線一步;整步被擋就試只走 x 或只走 z(沿著邊界滑),都不行回 null。
  // 2026-11-16 離線模擬加速:原本每呼叫都配置 [[dx*k,dz*k],[dx*k,0],[0,dz*k]] 陣列再解構迭代,
  // 這裡展開成三段相同順序的嘗試(被擋的候選照原本順序試,結果完全相同,只是不再配置陣列)。
  function stepAxis(from, tx, tz, maxStep, ok) {
    const dx = tx - from.x, dz = tz - from.z, d = Math.hypot(dx, dz);
    if (!(d > 1e-6)) return null;
    const k = Math.min(maxStep, d) / d;
    const fx = dx * k, fz = dz * k;
    if (fx || fz) {
      const p = { x: from.x + fx, z: from.z + fz };
      // 2026-11-28 地圖物件:整步會撞到(或穿過)物件外框 → 沿外框的切線繞過去(propSlide),不是卡住或只沿世界軸抖
      const hb = propAlong(from, p);
      if (!hb && ok(p)) return p;
      if (hb) { const q = propSlide(from, hb, fx, fz, Math.hypot(fx, fz), ok); if (q) return q; }
    }
    if (fx) { const p = { x: from.x + fx, z: from.z + 0 }; if (ok(p)) return p; }
    if (fz) { const p = { x: from.x + 0, z: from.z + fz }; if (ok(p)) return p; }
    return null;
  }
  // ── 繞過地圖物件:沿外框切線走一步。先走「比較順著想走的方向」那一側;繞的時候記住那一側(2 秒內同一個物件不換邊),
  //   不會在物件正前方左右抖。兩側都不行(夾在物件與牆/海岸之間)就把想走的方向轉 ±45°、±90°、±135° 找一個能走、不撞物件的方向。
  //   slideMem 是暫態(WeakMap,不進存檔)。回傳新位置或 null。
  const slideMem = new WeakMap();
  function propSlide(u, hb, fx, fz, step, ok) {
    const len = Math.hypot(fx, fz); if (!(len > 1e-9) || !(step > 1e-9)) return null;
    const ux = fx / len, uz = fz / len, mem = slideMem.get(u);
    // 記住的那一側只在「還算順」時沿用(切線跟想走的方向夾角 < 約 105°):正面撞上時不左右換邊;
    // 目標換了、記住的那一側變成往回走,就改走順的那一側(不然會「往回滑一步、直走一步」原地磨蹭)。
    const dot = wildIndex.sideDot(hb, u, ux, uz);
    const side = mem && mem.hb === hb && state.time - mem.t < 2 && mem.side * dot > -0.25 ? mem.side : (dot >= -1e-9 ? 1 : -1);
    for (const sd of [side, -side]) {
      const q = wildIndex.slide(hb, u, ux, uz, step, sd);
      if (ok(q) && !propAlong(u, q)) { slideMem.set(u, { hb, side: sd, t: state.time }); return q; }
    }
    for (const a of [45, -45, 90, -90, 135, -135]) {
      const r = a * side * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r), q = { x: u.x + (ux * c - uz * sn) * step, z: u.z + (ux * sn + uz * c) * step };
      if (ok(q) && !propAlong(u, q)) { slideMem.set(u, { hb, side, t: state.time }); return q; }
    }
    return null;
  }
  // 2026-11-28:地圖物件(樹幹、岩石、遺跡、村裡的井與路燈…)也擋人(propHit:外框 + 角色半徑 UNIT_R)。
  const blocked = p => !walkable(p.x,p.z)||!walkable(p.x-.2,p.z)||!walkable(p.x+.2,p.z)||!walkable(p.x,p.z-.2)||!walkable(p.x,p.z+.2)||rects.some(r => p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ)||(ponds.length>0&&inVillage(p.x,p.z)&&inPond(ponds,p.x,p.z,.2))||!!propHit(p.x,p.z);

  // 線段是否穿過長方形(slab 測試)。
  // 2026-11-16 離線模擬加速:原本每呼叫都配置 [['x',...],['z',...]] 陣列再解構迭代,這裡把兩個軸
  // 展開成直線程式碼(運算、順序、浮點結果完全相同,只是不再配置陣列與迭代器)。
  function crosses(a, b, r) {
    let near = 0, far = 1;
    let delta = b.x - a.x;
    if (Math.abs(delta) < 1e-8) { if (a.x <= r.minX || a.x >= r.maxX) return false; }
    else {
      let t0 = (r.minX - a.x) / delta, t1 = (r.maxX - a.x) / delta;
      if (t0 > t1) { const t = t0; t0 = t1; t1 = t; }
      near = Math.max(near, t0); far = Math.min(far, t1);
      if (near >= far) return false;
    }
    delta = b.z - a.z;
    if (Math.abs(delta) < 1e-8) { if (a.z <= r.minZ || a.z >= r.maxZ) return false; }
    else {
      let t0 = (r.minZ - a.z) / delta, t1 = (r.maxZ - a.z) / delta;
      if (t0 > t1) { const t = t0; t0 = t1; t1 = t; }
      near = Math.max(near, t0); far = Math.min(far, t1);
      if (near >= far) return false;
    }
    return far > 1e-7 && near < 1 - 1e-7;
  }
  function lineClear(a, b) {
    const steps=Math.ceil(distance(a,b)/.25);for(let i=0;i<=steps;i++){const u=steps?i/steps:0,x=a.x+(b.x-a.x)*u,z=a.z+(b.z-a.z)*u;if(!walkable(x,z))return false;}
    return !rects.some(r => crosses(a, b, r));
  }
  // 村外直線:不能穿過村莊(村界內),進出村一定走兩個出村口。
  const VILLAGE_RECT = { ...VILLAGE_BOUNDS };
  const outdoorClear = (a, b) => !crosses(a, b, VILLAGE_RECT) && lineClear(a, b);

  // 導航 = 村內:0.5 格可走格 + 8 方向 A*(鋪面上自由走,繞開建築;見 village-nav.js)
  //        + 村外可視圖(出村口外、村莊四角外、村外建築四角,直線自由走)。
  // 兩個出村口(村界上的缺口)把村內與村外接起來;穿過村子的兩口之間路徑也預先算好,當成村外圖上的一條邊。
  const GATES = EXITS.map(e => ({ id: e.id, gate: { x: e.x, z: e.z }, out: { ...e.out } }));
  function rebuildNavigation() {
    // 建築實心:用 landscape-layout.js 的 SOLID(蓋住看得見的牆,只讓屋簷探出去);
    // 村莊中央的雕像也是實心,角色要繞過去。下面所有「走不過去」的判斷(blocked/walkable/尋路)都吃這一份。
    rects = BUILDINGS.filter(b => state.buildings[b.id] > 0).map(b => buildingSolid(b, buildingPoint(b.id)));
    rects.push(statueSolid(blockCenter(0, 0)));
    rects.push(...PALISADE);   // 村界木柵欄:實心(出村口是缺口)
    ponds = villagePonds(state.layout, state.buildings);   // 公園池塘:整個村莊都是鋪面,池塘不能踩
    roads = getRoads(state.layout, state.buildings);
    const hit = (list, x, z) => list.some(r => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ);
    // 格子裡 5×5 個取樣點都要在鋪面內(只看四個角會漏掉夾在兩段石板之間、寬約半格的草縫),格子之間的直線才不會踩到草地。
    const pavedCell = (x, z) => { for (let a = -0.25; a <= 0.251; a += 0.125) for (let b = -0.25; b <= 0.251; b += 0.125) if (!onPaved(x + a, z + b, roads)) return false; return true; };
    townIndex = createPropIndex(villageProps(state.layout, state.buildings));   // 村裡的路燈/井/木桶/木箱(市集街區有建築搬進來就收起來)
    // 村內可走格也避開村裡的物件:格子中心離外框 ≥ 角色半徑 + 0.25(半格),格子之間的直線就不會擦到物件。
    vnav = createVillageNav((x, z) => inVillage(x, z) && pavedCell(x, z) && !hit(rects, x, z) && !inPond(ponds, x, z, 0.35) && !townIndex.hit(x, z, 0.25));
    const nodes = GATES.map(g => ({ ...g.out })), extra = [];
    for (const x of [VILLAGE_RECT.minX - 0.9, VILLAGE_RECT.maxX + 0.9]) for (const z of [VILLAGE_RECT.minZ - 0.9, VILLAGE_RECT.maxZ + 0.9]) extra.push({ x, z });
    for (const r of rects) if (!inVillage((r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2)) for (const x of [r.minX - 0.06, r.maxX + 0.06]) for (const z of [r.minZ - 0.06, r.maxZ + 0.06]) extra.push({ x, z });
    for (const p of extra) if (!blocked(p) && !inVillage(p.x, p.z)) nodes.push(p);
    const edges = nodes.map(() => []);
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      if (outdoorClear(nodes[i], nodes[j])) { const d = distance(nodes[i], nodes[j]); edges[i].push([j, d]); edges[j].push([i, d]); }
    }
    let thru = null;
    if (GATES.length === 2) {
      const leg = vnav.path(GATES[0].gate, GATES[1].gate);
      if (leg) { const poly = [GATES[0].out, GATES[0].gate, ...leg, GATES[1].out]; thru = { poly, length: vnav.pathLength(poly[0], poly.slice(1)) }; }
    }
    nav = { nodes, edges, thru };
  }

  // 每一幀最後:還疊在地圖物件外框裡的單位(讀舊存檔、生點、傳送、被推開時剛好擦到)沿法線推出去。
  // 推出去的點不能走(海岸、建築、別區)就繞著外框換 12 個方向找;都不行就留在原地(下一幀再試)。不擲骰。
  function unstickFromProps() {
    for (const list of [state.hunters, state.wanderers || [], state.enemies]) for (const u of list) {
      if (!(u.hp > 0) || u.task === 'dungeon' || u.task === 'arena') continue;
      if (!propHit(u.x, u.z)) continue;
      const q = outOfProp(u, q => (list !== state.enemies || !u.regionId || regionContains(u.regionId, q.x, q.z)));
      if (q) { u.x = q.x; u.z = q.z; }
    }
  }
  // p 疊在物件外框裡 → 外框外最近、能走、村內外不變的點(找不到回 null)。extra:呼叫端額外條件。
  function outOfProp(p, extra = null) {
    const hb = propHit(p.x, p.z); if (!hb) return { x: p.x, z: p.z };
    const fine = q => !blocked(q) && (inVillage(p.x, p.z) === inVillage(q.x, q.z)) && (!extra || extra(q));
    const q = wildIndex.pushOut(hb, p.x, p.z);
    if (fine(q)) return q;
    const cx = (hb.ax + hb.bx) / 2, cz = (hb.az + hb.bz) / 2, R = hb.r + UNIT_R + Math.hypot(hb.bx - hb.ax, hb.bz - hb.az) / 2 + 0.05;
    for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6, c = { x: cx + Math.cos(a) * R, z: cz + Math.sin(a) * R }; if (fine(c)) return c; }
    return null;
  }

  function safePoint(point) {
    if (!blocked(point)) return { ...point };
    for (let radius = 0.7; radius < 40; radius += 0.7) for (let i = 0; i < 16; i++) {
      const candidate = { x: clamp(point.x + Math.cos(i * Math.PI / 8) * radius, WORLD.minX+1, WORLD.maxX-1), z: clamp(point.z + Math.sin(i * Math.PI / 8) * radius, WORLD.minZ+1, WORLD.maxZ-1) };
      if (!blocked(candidate)) return candidate;
    }
    return { x: GATE.x, z: GATE.z };
  }

  // 建築的進門點:四面候選點裡能走到的那些。有傳入角色位置時,選「路程最短」的那一面(找最近);沒有就取第一個能用的。
  function door(buildingId, from = null) {
    const b = BUILDING[buildingId], p = buildingPoint(buildingId);
    // 互動點一律以「門口正前方」為主;旁邊的兩個位置只是備案(門口被擋住時),而且要多繞路才會被選到。
    // 舊版還把「建築背面」(-z) 當候選,所以常常看到獵人跑到屋子後面補血、買東西。
    const spots = [[doorStand(b, p), 0], [{ x: p.x + b.w / 2 + 0.6, z: p.z }, 9], [{ x: p.x - b.w / 2 - 0.6, z: p.z }, 9]];
    const open = spots.filter(([q]) => !blocked(q));
    if (!from || !open.length) return (open[0] && open[0][0]) || safePoint(p);
    let best = open[0][0], bestCost = Infinity;
    for (const [q, penalty] of open) {
      const leg = pathBetween(from, q);
      if (!leg.length && distance(from, q) > 0.05) continue;
      let len = penalty, prev = from;
      for (const pt of leg) { len += distance(prev, pt); prev = pt; }
      if (len < bestCost) { bestCost = len; best = q; }
    }
    return best;
  }

  // 村內兩點:鋪面上 8 方向自由走(A*);村外兩點:能直線就直線;一內一外(或繞村/穿村):
  // 在「村外節點 + 兩個出村口 + 起終點」的小圖上跑 Dijkstra,村內那一段用 A*,穿村那條邊用預先算好的兩口路徑。
  function pathBetween(from, to) {
    // 起點疊在物件外框裡(剛生出來、讀檔、被推進去):從外框外最近的點起算,不然整條路線會是空的(角色就卡住)。
    if (propHit(from.x, from.z)) { const q = outOfProp(from); if (q) from = q; }
    if (blocked(from) || blocked(to)) return [];
    const fromIn = inVillage(from.x, from.z), toIn = inVillage(to.x, to.z);
    if (fromIn && toIn) return vnav.path(from, to) || [];
    if (!fromIn && !toIn && outdoorClear(from, to)) return [{ ...to }];
    const n0 = nav.nodes.length, pts = [...nav.nodes, from, to], S = n0, T = n0 + 1, adj = pts.map(() => []);   // adj: [到哪, 長度, 沿途點(含終點)]
    const link = (a, b, len, poly) => adj[a].push([b, len, poly]);
    nav.edges.forEach((list, i) => { for (const [j, d] of list) link(i, j, d, [pts[j]]); });
    if (nav.thru) { link(0, 1, nav.thru.length, nav.thru.poly.slice(1)); link(1, 0, nav.thru.length, [...nav.thru.poly].reverse().slice(1)); }
    if (!fromIn) { for (let i = 0; i < n0; i++) if (outdoorClear(from, pts[i])) link(S, i, distance(from, pts[i]), [pts[i]]); }
    else GATES.forEach((g, k) => { const leg = vnav.path(from, g.gate); if (leg) link(S, k, vnav.pathLength(from, leg) + distance(g.gate, g.out), [...leg, { ...g.out }]); });
    if (!toIn) { for (let i = 0; i < n0; i++) if (outdoorClear(pts[i], to)) link(i, T, distance(pts[i], to), [{ ...to }]); }
    else GATES.forEach((g, k) => { const leg = vnav.path(g.gate, to); if (leg) link(k, T, distance(g.out, g.gate) + vnav.pathLength(g.gate, leg), [{ ...g.gate }, ...leg]); });
    const cost = pts.map(() => Infinity), prev = pts.map(() => null), done = new Uint8Array(pts.length); cost[S] = 0;
    for (;;) {
      let c = -1;
      for (let i = 0; i < pts.length; i++) if (!done[i] && (c < 0 || cost[i] < cost[c])) c = i;
      if (c < 0 || !Number.isFinite(cost[c]) || c === T) break;
      done[c] = 1;
      for (const [j, len, poly] of adj[c]) if (cost[c] + len < cost[j]) { cost[j] = cost[c] + len; prev[j] = [c, poly]; }
    }
    if (!prev[T]) return [];
    const chain = [];
    for (let i = T; i !== S; i = prev[i][0]) chain.unshift(prev[i][1]);
    const path = chain.flat().map(p => ({ x: p.x, z: p.z }));
    return path.filter((p, i) => distance(p, i ? path[i - 1] : from) > 1e-4 || i === path.length - 1);
  }

  // 村裡的出生點放到最近的可走鋪面格上(獵人在村裡只會出現在鋪面上)。
  function onRoadPoint(p) {
    if (!inVillage(p.x, p.z) || !vnav) return p;
    return vnav.nearestOpen(p.x, p.z) ?? p;
  }

  // ── 村外的路線(2026-11-26 拿掉環村道路後重寫) ──────────────────────────────────────────────
  // 以前跨區移動一律走環村道路(安全走廊,路上不會被打)。現在沒有路、也沒有安全走廊,出村/回村/換區都會經過別的狩獵區,
  // 所以路線要挑「比自己該在的區更危險的地方走得最少」的那一條:
  //   候選 = (在村裡:從四個出村口任一個出去;在野外:從目前位置出發)
  //          × (直線過去 | 先走到圍村導航線 VILLAGE_LOOP(離村界 2 格)、沿線往左或往右繞、再切到目的地)
  //   成本 = 路長 + 每走一格「比 risk 危險的區」加 TRAVEL_RISK_W × 危險度差(自己所在的區不加,村裡不能直線穿過)。
  // 例:新人去向陽草原 → 北門出、沿圍籬經過白樺花原(+0.1)幾格,而不是東門出去穿過鐵脊山麓(+0.65);
  //     白霜雪原的獵人受傷回村 → 走赤金沙地那一側進南門(比雪原安全),不繞鐵脊山麓進東門。
  // 純函式:不擲骰、不寫任何欄位。
  const TRAVEL_RISK_W = 40;
  const RISK_OF = Object.fromEntries(REGIONS.map(r => [r.id, r.id === 'village' ? 0 : (r.risk || 1)]));
  const LOOP_RISK = VILLAGE_LOOP.map(p => RISK_OF[regionAt(p.x, p.z).id] ?? 1);
  const LOOP_N = VILLAGE_LOOP.length;
  const loopIdx = k => ((k % LOOP_N) + LOOP_N) % LOOP_N;
  // 直線 a→b 的額外成本(危險區);直線會穿過村莊 → Infinity(那種走法只能從出村口進出)
  // 每 0.25 格取樣並對踩進更危險區的段加上至少 1 格的進入懲罰,避免直線擦過鄰區尖角(例:草原東端貼著山麓直線交界)
  function lineExtra(a, b, risk, ownId) {
    const L = distance(a, b), n = Math.max(1, Math.ceil(L / 0.25)), step = L / n;
    let extra = 0, worst = 0;
    for (let i = 1; i <= n; i++) {
      const x = a.x + (b.x - a.x) * i / n, z = a.z + (b.z - a.z) * i / n;
      if (inVillage(x, z)) return Infinity;
      const rid = regionAt(x, z).id;
      if (rid !== ownId) {
        const d = Math.max(0, (RISK_OF[rid] ?? 1) - risk);
        if (d > 0) { extra += TRAVEL_RISK_W * d * step; if (d > worst) worst = d; }
      }
    }
    return extra + TRAVEL_RISK_W * worst;
  }
  function loopLegCost(ia, ib, dir, risk) {
    const a = loopIdx(Math.round(ia)), b = loopIdx(Math.round(ib)), steps = dir > 0 ? loopIdx(b - a) : loopIdx(a - b);
    let cost = 0, k = a;
    for (let s = 0; s < steps; s++) { const nk = loopIdx(k + dir); cost += distance(VILLAGE_LOOP[k], VILLAGE_LOOP[nk]) * (1 + TRAVEL_RISK_W * Math.max(0, LOOP_RISK[nk] - risk)); k = nk; }
    return cost;
  }
  // from → to(村外的點)的最佳路線:{ cost, pts }(pts 是給 route() 的路線點,最後一點是 to)
  function travelPlan(from, to, risk) {
    const ownId = inVillage(from.x, from.z) ? null : regionAt(from.x, from.z).id;
    const starts = ownId ? [{ at: { x: from.x, z: from.z }, pre: [], cost: 0 }]
      : GATES.map(g => ({ at: { ...g.out }, pre: [{ ...g.out }], cost: distance(from, g.out) }));
    // 在野外、而且貼著別區的邊(例:草原東端貼著山麓的直線交界):往村莊直走會擦過隔壁區 → 多一個「先退回自己區的中心」的走法
    if (ownId && ownId !== 'village') { const c = regionCenter(ownId); if (c && distance(from, c) > 1) starts.push({ at: c, pre: [{ ...c }], cost: distance(from, c) + lineExtra(from, c, risk, ownId) }); }
    const exitIdx = nearestLoop(to.x, to.z).index, exitPt = loopPointAt(exitIdx);
    let best = null;
    const consider = (cost, pts) => { if (Number.isFinite(cost) && (!best || cost < best.cost)) best = { cost, pts }; };
    for (const s of starts) {
      consider(s.cost + distance(s.at, to) + lineExtra(s.at, to, risk, ownId), [...s.pre, { x: to.x, z: to.z }]);
      // 上導航線的位置:最近的一點;在野外時再加「自己區靠村那一段」(regionEdge),直線上線會切過別區時用它
      const entries = [nearestLoop(s.at.x, s.at.z).index];
      if (ownId && ownId !== 'village') { const e = regionEdge(ownId); if (e) entries.push(nearestLoop(e.x, e.z).index); }
      const tail = distance(exitPt, to) + lineExtra(exitPt, to, risk, ownId);
      for (const ei of entries) {
        const entryPt = loopPointAt(ei), head = s.cost + distance(s.at, entryPt) + lineExtra(s.at, entryPt, risk, ownId);
        if (!Number.isFinite(head)) continue;
        for (const dir of [1, -1]) {
          const cost = head + loopLegCost(ei, exitIdx, dir, risk) + tail;
          if (best && cost >= best.cost) continue;
          // 隔一個點取一個(直線段都在村外、不會切過村莊的角),最後一個導航點一定要留
          const leg = loopPath(ei, exitIdx, dir), pts = leg.filter((_, i) => i % 2 === 1 || i === leg.length - 1);
          consider(cost, [...s.pre, entryPt, ...pts, { x: to.x, z: to.z }]);
        }
      }
    }
    return best;
  }
  // 出村/換區:走到 rid 區靠村的那一段(regionEdge),踩進該區就算到了(呼叫端判斷)
  function fieldWaypoints(from, rid) {
    const to = regionEdge(rid) ?? regionEdge('meadow');
    const plan = travelPlan(from, to, RISK_OF[rid] ?? 1);
    return plan ? plan.pts : [{ x: to.x, z: to.z }];
  }
  // 返村路線:挑「從目前位置出發、繞最少危險區」的那個出村口進村,再走到門口。risk = 目前所在區(打得動這區,就不怕更簡單的區)。
  function homeRoute(h, buildingId) {
    const here = regionAt(h.x, h.z).id, risk = RISK_OF[here] ?? 1, target = door(buildingId);
    let best = null;
    for (const g of GATES) {
      const plan = travelPlan(h, g.out, risk); if (!plan) continue;
      const cost = plan.cost + distance(g.out, target);
      if (!best || cost < best.cost) best = { cost, pts: plan.pts, gate: g };
    }
    if (best && route(h, [...best.pts, door(buildingId, best.gate.out)])) return;
    route(h, [door(buildingId, h)]);
  }
  function route(h, points) {
    h.route = []; let from = { x: h.x, z: h.z };
    for (const point of points) {
      const to = safePoint(point), leg = pathBetween(from, to);
      if (!leg.length && distance(from, to) > 0.05) { h.route = []; return false; }
      h.route.push(...leg); from = to;
    }
    return true;
  }

  function villageBuffVal(key) {
    const b = state.villageBuffs && state.villageBuffs[key];
    return b && b.left > 0 ? b : null;
  }
  // 裝備圖鑑只收錄「稀有(藍)以上」或「套裝件」（白裝與非套裝綠裝不計入，避免開局隨手掉就白拿滿額圖鑑加成）
  const isCodexItem = it => !!(it && it.tier === 'unique' && (it.setId || !['common', 'uncommon'].includes(it.rarity)));
  const UNIQUE_GEAR_IDS = Object.values(EQUIPMENT).filter(isCodexItem).map(it => it.id);
  function gearCodexBonus() {
    const n = state.gearCodex ? Object.keys(state.gearCodex).length : 0;
    return Math.min(0.20, Math.floor(n / 5) * 0.01);   // 每收集 5 件不同稀有／套裝／神鑄裝備：全村獵人攻擊與生命 +1%，上限 +20%
  }
  function mountCollection() {
    const seen = state.codex || {};
    const unlocked = RIDEABLE.map(id => ({ id, name: ENEMY_NAME[id] || id, kills: seen[id] || 0, need: MOUNT_TAME_KILLS, unlocked: (seen[id] || 0) >= MOUNT_TAME_KILLS }));
    const count = unlocked.filter(u => u.unlocked).length;
    return { unlocked, count, total: RIDEABLE.length, bonusPct: count };
  }
  function mountCollectionBonus() { return mountCollection().count * 0.01; }
  function monsterCodexBonus() {
    const seen = state.codex || {};
    let n = 0;
    for (const type of Object.keys(ENEMIES)) {
      const kills = seen[type] || 0;
      for (const m of MONSTER_CODEX_MILESTONES) if (kills >= m) n++;
    }
    return Math.min(0.30, n * MONSTER_CODEX_BONUS);
  }
  function noteMonsterCodex(type) {
    state.codex = state.codex || {};
    const before = state.codex[type] || 0;
    const after = before + 1;
    state.codex[type] = after;
    const idx = MONSTER_CODEX_MILESTONES.indexOf(after);
    if (idx < 0) return;
    const gems = MONSTER_CODEX_GEMS[idx];
    state.gems = (state.gems || 0) + gems;
    for (const h of state.hunters) updateStats(h, true);
    log(`魔物圖鑑里程碑：${type} 累計擊殺 ${after} 隻，村莊獲得 ${gems} 星晶！`, 'success');
  }
  function ensureArenaSeason() {
    const day = localDayIndex(realNow());
    const idx = Math.floor(day / ARENA_SEASON_DAYS);
    const cur = state.arenaSeason;
    if (cur && cur.index === idx) { cur.bestWins = Math.max(cur.bestWins || 0, state.arena?.wins || 0); return cur; }
    if (cur && state.arena?.active) return cur;
    if (cur) {
      const wins = state.arena?.wins || 0;
      const gems = arenaSeasonReward(wins);
      if (gems > 0) { state.gems = (state.gems || 0) + gems; log(`競技場賽季結束：上季 ${wins} 勝，獲得 ${gems} 星晶。`, 'success'); }
      const history = [...(cur.history || []), { index: cur.index, wins, bestWins: Math.max(cur.bestWins || 0, wins), day }].slice(-12);
      state.arenaSeason = { index: idx, bestWins: Math.max(cur.bestWins || 0, wins), history };
      if (state.arena) { state.arena.wins = 0; state.arena.losses = 0; state.arena.hunterIds = []; }
      return state.arenaSeason;
    }
    state.arenaSeason = { index: idx, bestWins: state.arena?.wins || 0, history: [] };
    return state.arenaSeason;
  }
  function arenaSeasonInfo() {
    const s = ensureArenaSeason(), day = localDayIndex(realNow()), dayIn = ((day % ARENA_SEASON_DAYS) + ARENA_SEASON_DAYS) % ARENA_SEASON_DAYS;
    const wins = state.arena?.wins || 0;
    return { season: s.index, day: dayIn + 1, daysLeft: ARENA_SEASON_DAYS - dayIn, totalDays: ARENA_SEASON_DAYS, wins, losses: state.arena?.losses || 0, bestWins: Math.max(s.bestWins || 0, wins), nextReward: arenaSeasonReward(wins), rewards: ARENA_SEASON_REWARDS };
  }
  function dailyPick(day) {
    const hash = i => { let x = (Math.imul(day | 0, 374761393) + Math.imul(i + 1, 668265263)) >>> 0; x = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0; return (x ^ (x >>> 16)) >>> 0; };
    return DAILY_BOUNTY_POOL.map((b, i) => ({ b, k: hash(i) })).sort((a, b) => a.k - b.k || a.b.id.localeCompare(b.b.id)).slice(0, 3).map(x => x.b);
  }
  function ensureDaily() {
    const day = localDayIndex(realNow());
    if (state.daily && state.daily.day === day && state.daily.base && Array.isArray(state.daily.claimed)) return state.daily;
    state.daily = { day, base: Object.fromEntries(DAILY_METRIC_KEYS.map(k => [k, DAILY_METRICS[k](state)])), claimed: [] };
    return state.daily;
  }
  function dailyBountyList() {
    const d = ensureDaily();
    return dailyPick(d.day).map(b => {
      const progress = Math.max(0, DAILY_METRICS[b.metric](state) - (d.base[b.metric] || 0));
      return { id: b.id, title: b.title, desc: b.desc, metric: b.metric, target: b.target, reward: { ...b.reward }, progress: Math.min(b.target, progress), claimed: d.claimed.includes(b.id), ready: progress >= b.target && !d.claimed.includes(b.id) };
    });
  }
  function claimDailyBounty(id) {
    const d = ensureDaily();
    const b = dailyPick(d.day).find(x => x.id === id);
    if (!b) return result(false, '今天沒有這個每日委託。');
    if (d.claimed.includes(id)) return result(false, '這個每日委託今天已經領過了。');
    const progress = DAILY_METRICS[b.metric](state) - (d.base[b.metric] || 0);
    if (progress < b.target) return result(false, `每日委託尚未完成（${Math.max(0, progress)}/${b.target}）。`);
    d.claimed.push(id);
    for (const [k, v] of Object.entries(b.reward)) state[k] = (state[k] || 0) + v;
    const rewardText = Object.entries(b.reward).map(([k, v]) => `${MATERIALS[k]?.name || (k === 'gold' ? '金幣' : k === 'gems' ? '星晶' : k)} ${v}`).join('、');
    log(`完成每日委託「${b.title}」：獲得 ${rewardText}。`, 'success');
    return result(true, `完成每日委託「${b.title}」：獲得 ${rewardText}！`);
  }
  function recordGearCodex(itemId) {
    if (!itemId || !isCodexItem(EQUIP[itemId])) return false;
    state.gearCodex ??= {};
    if (state.gearCodex[itemId]) return false;
    const prevBonus = gearCodexBonus();
    state.gearCodex[itemId] = true;
    const nextBonus = gearCodexBonus();
    if (nextBonus > prevBonus) {
      for (const h of state.hunters) updateStats(h, true);
      log(`裝備圖鑑達成 ${Object.keys(state.gearCodex).length} 件！全體獵人永久攻擊與生命 +${Math.round(nextBonus * 100)}%。`, 'success');
    }
    return true;
  }
  function updateStats(h, preserveRatio = false) {
    const ratio = h.maxHp > 0 ? clamp(h.hp / h.maxHp, 0, 1) : 1;
    const c = CLASS[h.classId], rarity = RARITY[h.rarity].mult, rebirth = 1 + h.rebirths * 0.35;
    // 2026-12-25 平衡共同解 + 主題套裝/雙詞綴/品質/升星/圖鑑收集/全村增益藥劑
    const bonus = gearBonus(h), weaponLevel = bonus.weapon ? h.weaponLevel || 0 : 0;
    const enhPerLv = 0.05 + 0.005 * Math.max(0, (state.buildings?.enhancement || 1) - 1);
    const codexPct = gearCodexBonus() + monsterCodexBonus() + mountCollectionBonus();
    const vbAtk = villageBuffVal('atk')?.val || 0;
    const vbDef = villageBuffVal('def')?.val || 0;
    const vbHpPct = villageBuffVal('def')?.hpPct || 0;
    const vbSwift = villageBuffVal('swift')?.val || 0;
    const vbCrit = villageBuffVal('swift')?.crit || 0;
    const isWanderer = wandererOf(h) || (typeof h.id === 'string' && h.id.startsWith('w'));
    const wDiff = isWanderer && state.difficulty > 0 ? (1 + state.difficulty * 0.45) : 1;
    h.maxHp = Math.round((c.hp + bonus.hp) * (1 + (h.level - 1) * 0.075) * rarity * rebirth * wDiff * (1 + (bonus.hpPct || 0) + vbHpPct + codexPct) * (h.trait === 'stout' ? 1.15 : 1));
    h.attack = Math.round((c.attack + bonus.atk) * (1 + (h.level - 1) * 0.065) * rarity * rebirth * wDiff * (1 + h.skillLevel * 0.1) * (1 + weaponLevel * enhPerLv) * (1 + (bonus.atkPct || 0) + vbAtk + codexPct) * (h.trait === 'brave' ? 1.1 : 1));
    h.defense = Math.round((c.defense + bonus.def) * (1 + (h.level - 1) * 0.025 + h.rebirths * 0.15) * wDiff * (1 + vbDef));
    h.crit = (bonus.crit || 0) + vbCrit; h.critDmg = bonus.critDmg || 0; h.skillPct = bonus.skillPct || 0; h.healPct = bonus.healPct || 0; h.shieldBonus = bonus.shieldBonus || 0;
    h.atkSpd = (bonus.atkSpd || 0) + vbSwift; h.lifesteal = bonus.lifesteal || 0; h.goldPct = bonus.goldPct || 0;
    h.cdr = bonus.cdr || 0; h.dmgRed = bonus.dmgRed || 0; h.thorns = bonus.thorns || 0; h.bossDmg = bonus.bossDmg || 0; h.xpPct = bonus.xpPct || 0;
    h.range = Math.max(c.range, 1.75); h.speed = c.speed;
    h.hp = preserveRatio ? Math.round(h.maxHp * ratio) : clamp(h.hp ?? h.maxHp, 0, h.maxHp);
  }

  // ── 2026-11-15 裝備物品化:物品實例 {uid,itemId[,grade][,affix][,suffix][,quality][,stars]} ──
  function newGearItem(itemId, grade, affix, opts = null) {
    const inst = { uid: 'g' + (state.gearSeq = (state.gearSeq || 0) + 1), itemId };
    const base = EQUIP[itemId];
    if (base?.tier === 'craft' && grade != null) { const g = clampTier(grade); if (g > 1) inst.grade = g; }
    if (typeof affix === 'string' && own(GEAR_AFFIXES, affix)) inst.affix = affix;
    if (opts && typeof opts === 'object') {
      if (typeof opts.suffix === 'string' && own(GEAR_SUFFIXES, opts.suffix)) inst.suffix = opts.suffix;
      if (typeof opts.quality === 'string' && opts.quality !== 'normal' && own(GEAR_QUALITIES, opts.quality)) inst.quality = opts.quality;
      if (base && base.tier !== 'starter' && Number.isFinite(opts.stars)) {
        const st = Math.min(GEAR_STAR_MAX, Math.max(0, Math.floor(opts.stars)));
        if (st > 0) inst.stars = st;
      }
    }
    return inst;
  }
  // Quality roll tables by source tier (higher tiers shift odds toward epic/legendary/mythic)
  const QUALITY_TABLES = {
    forge: [[0.58, 'normal'], [0.82, 'fine'], [0.95, 'rare'], [1.0, 'epic']],
    bronze: [[0.50, 'normal'], [0.85, 'fine'], [0.97, 'rare'], [1.0, 'epic']],
    runesteel: [[0.25, 'normal'], [0.65, 'fine'], [0.92, 'rare'], [1.0, 'epic']],
    traveler: [[0.55, 'normal'], [0.85, 'fine'], [0.97, 'rare'], [1.0, 'epic']],
    mithril: [[0.30, 'fine'], [0.70, 'rare'], [0.93, 'epic'], [1.0, 'legendary']],
    dragonscale: [[0.15, 'rare'], [0.65, 'epic'], [0.92, 'legendary'], [1.0, 'mythic']],
    celestial: [[0.35, 'epic'], [0.80, 'legendary'], [1.0, 'mythic']],
    relic: [[0.35, 'fine'], [0.75, 'rare'], [0.95, 'epic'], [1.0, 'legendary']],
    abyss: [[0.20, 'rare'], [0.65, 'epic'], [0.92, 'legendary'], [1.0, 'mythic']],
    mythic: [[0.25, 'epic'], [0.70, 'legendary'], [1.0, 'mythic']],
  };
  function rollQualityFrom(tableKey, r) {
    const tab = QUALITY_TABLES[tableKey] || QUALITY_TABLES.forge;
    for (const [cut, q] of tab) if (r < cut) return q === 'normal' ? undefined : q;
    return undefined;
  }
  // Deterministic hash helper so affix/bonus rolls during shop or wild kills never shift core RNG sequences
  function detHash01(seed) {
    let x = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  }
  function rollAffixDet(chance, salt) {
    const r = detHash01(salt);
    if (r >= chance) return undefined;
    const idx = Math.floor(detHash01(salt * 31 + 17) * GEAR_AFFIX_KEYS.length);
    return GEAR_AFFIX_KEYS[Math.min(GEAR_AFFIX_KEYS.length - 1, idx)];
  }
  function syncGear(h) {
    const g = h.gear || (h.gear = {});
    // h.equipment = 「這格穿著升級件或主題傳說裝備(有數值)」;初始套裝(0 數值)維持 false。
    h.equipment = Object.fromEntries(EQUIP_SLOTS.map(slot => {
      const t = gearItemOf(g[slot])?.tier;
      return [slot, t === 'craft' || t === 'unique'];
    }));
    updateStats(h, true);
  }
  function giveStarterGear(h) {
    const set = CLASS_STARTER[h.classId] || CLASS_STARTER.berserker;
    h.gear = {};
    for (const slot of EQUIP_SLOTS) h.gear[slot] = null;
    for (const [slot, itemId] of Object.entries(set)) if (EQUIP[itemId]) h.gear[slot] = newGearItem(itemId);
    syncGear(h);
  }

  // 存檔 → 身上七格(存檔 v4)。v4 有 gear:逐格驗證物品,uid 重新配號避免撞號,空格保持空;升級件保留 grade(裝備階級)。
  // v2/v3 只有布林值:有的格子換成鐵匠鋪同格升級件(數值 = 舊配方,不變弱也不變強),沒有的格子穿職業初始件(0 數值);
  // v2 的 armor=true 代表穿著護甲 → 六件防具全穿(跟 v2→v3 遷移規則相同)。獵人與流浪英雄共用。
  // 2026-11-16 裝備階級版的 v3 存檔:h.gearTier[slot] = 1..5(equipment 仍是布林)→ 升級件照那一階發;equipment 值若是數字也當階級收。
  function restoreGear(h, raw) {
    if (raw && raw.gear && typeof raw.gear === 'object' && !Array.isArray(raw.gear)) {
      h.gear = {};
      const migratedStarter = raw.classId === 'traveler' ? (CLASS_STARTER[h.classId] || CLASS_STARTER.berserker) : null;
      for (const slot of EQUIP_SLOTS) {
        // 2026-11-24 退役/拆分的物品 id 先換新(聖騎士劍 → 戰錘;舊精鐵武器 → 這位職業的類型),階級照帶
        const inst = raw.gear[slot], id = inst && typeof inst.itemId === 'string' ? migrateGearId(inst.itemId, h.classId) : null, item = id ? EQUIP[id] : null;
        if (item && item.slot === slot) h.gear[slot] = newGearItem(item.id, inst.grade, inst.affix, inst);
        else if (migratedStarter && migratedStarter[slot] && EQUIP[migratedStarter[slot]]) h.gear[slot] = newGearItem(migratedStarter[slot]);
        else h.gear[slot] = null;
      }
      evictUnwieldable(h);
      syncGear(h); return;
    }
    const eq = (raw && raw.equipment) || {}, legacyArmor = eq.armor === true, tiers = raw && raw.gearTier && typeof raw.gearTier === 'object' ? raw.gearTier : {};
    giveStarterGear(h);
    let upgraded = false;
    for (const slot of EQUIP_SLOTS) {
      const v = eq[slot], owned = v === true || (typeof v === 'number' && v >= 1) || (slot !== 'weapon' && legacyArmor);
      if (!owned) continue;
      h.gear[slot] = newGearItem(craftItemFor(slot, h.classId), typeof v === 'number' ? v : tiers[slot] || 1); upgraded = true;
    }
    if (upgraded) syncGear(h);
  }
  // 某一格的鐵匠鋪升級件物品 id:武器 = 這個職業能拿的精鐵武器類型,防具 = craft_<格>
  function craftItemFor(slot, classId) { return slot === 'weapon' ? craftWeaponFor(classId) : 'craft_' + slot; }
  // 2026-11-24 職業武器限制:讀檔時手上拿著職業不能用的武器(舊存檔可能從倉庫給聖騎士穿過劍)→ 原物放回村莊倉庫(階級照帶),
  // 換上職業初始武器(0 數值,外觀不會變空手)。只在讀檔時呼叫:state.gearStorage 那時已經還原好了。
  function evictUnwieldable(h) {
    const inst = h.gear && h.gear.weapon;
    if (!inst || canWield(inst.itemId, h.classId)) return;
    state.gearStorage.push(inst);
    const starter = (CLASS_STARTER[h.classId] || {}).weapon;
    h.gear.weapon = starter && EQUIP[starter] ? newGearItem(starter) : null;
  }


  // ── 2026-11-16 裝備經濟(docs/EQUIPMENT-ECONOMY.md):掉落/獎勵直接進村莊裝備倉庫,玩家再決定要穿/賣/分解 ──
  // junkable(2026-11-18):野外掉落(每隻 2.5% 的初始件)與首領寶箱(第 Ⅰ 階)若是舊裝備,照「自動整理」直接賣出/分解,不再塞滿倉庫(30 天約 200 件);
  //   地下城寶箱(依層數給階級)與委託獎勵不套用。自動整理掉的不寫日誌(野外掉落很頻繁)。
  function grantGear(itemId, sourceLabel = '戰利品', grade, junkable = false, affix, opts = null) {
    if (itemId === LEGACY_CRAFT_WEAPON) itemId = questWeaponItem();
    if (!EQUIP[itemId]) return null;
    const inst = newGearItem(itemId, grade, affix, opts), item = gearItemOf(inst);
    recordGearCodex(itemId);
    if (junkable && (state.autoJunk === 'sell' || state.autoJunk === 'salvage') && (isOldGear(inst) || isDuplicateUniqueJunk(inst))) { autoJunkItem(inst); return inst; }
    state.gearStorage.push(inst);
    log(`${sourceLabel}：獲得${item.name}（已放入裝備倉庫）。`, 'loot');
    return inst;
  }
  function grantItem(itemId, qty = 1, sourceLabel = '') {
    if (!own(CONSUMABLES, itemId) || !(qty > 0)) return 0;
    const n = Math.floor(qty);
    state.items ??= {};
    state.items[itemId] = Math.min(999, (state.items[itemId] || 0) + n);
    if (sourceLabel) log(`${sourceLabel}：獲得道具「${CONSUMABLES[itemId].name}」×${n}。`, 'loot');
    return n;
  }
  function rollGearDrop(kind) {
    const rule = GEAR_DROP[kind];
    if (!rule || !rule.pool || !rule.pool.length) return null;
    if (rule.chance != null && random() >= rule.chance) return null;
    // 2026-11-24 'craft_weapon' 是「某一把精鐵武器」的記號:用同一個亂數的小數部分挑類型(不多抽亂數 → 其他掉落結果不變)
    const r = random() * rule.pool.length, id = rule.pool[Math.floor(r)];
    if (id !== LEGACY_CRAFT_WEAPON) return id;
    const types = Object.values(CRAFT_WEAPON_ITEMS);
    return types[Math.min(types.length - 1, Math.floor((r - Math.floor(r)) * types.length))];
  }
  // 委託獎勵的「某一把精鐵武器」:給村裡獵人最多人能拿的類型(同數 → RECIPES 順序在前的;沒有獵人 → 長劍)
  function questWeaponItem() {
    const n = {};
    for (const h of state.hunters || []) { const id = craftWeaponFor(h.classId); n[id] = (n[id] || 0) + 1; }
    let best = CRAFT_WEAPON_ITEMS.sword, top = 0;
    for (const id of Object.values(CRAFT_WEAPON_ITEMS)) if ((n[id] || 0) > top) { best = id; top = n[id]; }
    return best;
  }

  // 修煉報價:學費(個人金幣)與這次會得到的經驗;經驗＝目前等級往上「levels 級份」(小數部分照比例),到 Lv.100 為止
  function trainQuote(h) {
    let left = TRAIN.levels(state.buildings.training || 1), xp = 0;
    for (let level = h.level; level < 100 && left > 0; level++) { const part = Math.min(1, left); xp += Math.round(xpNeeded(level) * part); left -= part; }
    return { cost: TRAIN.cost(h.level), xp };
  }
  function gainXp(h, amount) {
    if (h.level >= 100) { h.xp = 0; return; }
    const before = h.level; h.xp += amount;
    while (h.level < 100 && h.xp >= xpNeeded(h.level)) { h.xp -= xpNeeded(h.level); h.level++; }
    if (h.level === 100) h.xp = 0;
    if (h.level !== before) { updateStats(h, true); effect('level', h); if (h.level % 5 === 0 || h.level === 100) log(`${h.name} 成長至 Lv.${h.level}。`, 'success'); }
  }

  // 修煉規則只寫在這裡:手動(train)、回村自動修煉(autoTrain)、離線外推(offlineFinish ⑦)共用。回傳擋下的原因,可以練 → null
  // floorBreak = 地下城自動續戰的層間休整(floorCleared):人還算在地下城裡,但這段休整可以練;其他時候在地下城、競技場都不行
  function trainBlock(h, floorBreak = false) {
    if (!state.buildings.training) return '請先建造修煉地。';
    if (h.hp <= 0 || (h.task === 'dungeon' && !floorBreak) || h.task === 'arena') return '這位獵人目前無法參加訓練。';
    if (h.level >= 100) return '獵人已達 Lv.100，可以前往復活聖所轉世。';
    return null;
  }
  // 付學費、拿經驗。離線取樣期跟買裝備走同一本帳(一次性):學費不算進村莊收入速率、錢包速率補回來、修煉經驗不算進野外經驗速率,才不會被外推乘上倍率
  function payTraining(h, q) {
    h.gold -= q.cost; state.gold += q.cost; payLedger(h, q.cost);
    if (dgLedger) { dgLedger.gearPay.hunterPay += q.cost; dgLedger.gear[h.id] = (dgLedger.gear[h.id] || 0) + q.cost; dgLedger.xp[h.id] = (dgLedger.xp[h.id] || 0) + q.xp; }
    gainXp(h, q.xp); state.counts.trained++; effect('level', h);
  }
  // 自動修煉的條件:能修煉、七格都是最高階(不會跟買裝備搶錢)、付完學費還留得住 AUTO_TRAIN.reserve
  const autoTrainReady = (h, floorBreak = false) => !trainBlock(h, floorBreak) && h.gold >= TRAIN.cost(h.level) + AUTO_TRAIN.reserve && EQUIP_SLOTS.every(slot => gearTierOf(h, slot) >= GEAR_TIER_MAX);
  function autoTrain(h, floorBreak = false) {
    let paid = 0, n = 0; const lv0 = h.level;
    while (n < AUTO_TRAIN.perVisit && autoTrainReady(h, floorBreak)) { const q = trainQuote(h); payTraining(h, q); paid += q.cost; n++; }
    if (n && !floorBreak) log(h.level > lv0 ? `${h.name} 自費 ${paid} 金幣修煉，成長至 Lv.${h.level}。` : `${h.name} 自費 ${paid} 金幣修煉。`, 'info');
  }

  function idleInTown(h) {
    // 沒有狩獵指令:先在村內待一下(AUTO_HUNT.dwell 秒),之後由 step() 的待機分支自己挑區出村(見 autoHuntRegion)。
    h.task = null; h.serviceProduct = null; h.serviceStarted = false; h.destination = null; h.inTown = true;
    h.targetId = null; h.rallying = false; h.route = []; h.status = '待機';
    h.autoReadyAt = Math.max(h.autoReadyAt ?? 0, state.time + AUTO_HUNT.dwell * (0.6 + random() * 0.8));
  }

  // ── 獵人自主狩獵(2026-11-12 UX 稽核 round3 #5) ──
  // 2026-10-04 f6a44fe 起招募英雄「只等玩家派令」,全新存檔不下指令就永遠待在村裡,收入全靠流浪英雄。
  // 現在:沒有玩家指令(huntRegion 空)的獵人,吃飽睡飽後自己挑「打得動」的區出村,需求不夠或受傷就回村辦事,辦完再出發。
  // 玩家指令永遠優先:exploreRegion/dispatchHunters/dispatchTeam/setRally 會把 autoHunt 清掉(變成玩家指定的 huntRegion);
  // 召回後先在村裡待 recallHold 秒才會再自己出門。autoHunt/autoReadyAt 是暫態:讀檔時 restore() 不讀它們(huntRegion 本來也不讀),
  // 讀檔後一律從「待在村裡、稍後自己決定」開始 → 存檔格式不變、舊存檔不用遷移。
  const AUTO_HUNT = { dwell: 6, recallHold: 180, retreatHp: 0.3 };   // retreatHp:2026-11-26 0.4 → 0.3(打到快沒血才回村;看情勢撤退 shouldRetreat 照舊保護被圍的人)
  // 「這組打不打得動」:comfort vs threat → easy(輕鬆)/ok(可行)/hard(危險)。地圖詳細資訊的 fit() 與獵人自主挑區共用這一條。
  // atkMult:魔物攻擊倍率(帶難度的 atk,實際生出來的魔物就是這麼強)。
  const foeAtkMult = () => DIFFICULTIES[state.difficulty]?.atk ?? 1;
  const scaledFoeAttack = (base, risk) => Math.round(base * (foeAtkMult() * risk));   // 生怪與面板共用,顯示的攻擊就是實際的攻擊
  function regionFit(units, r, atkMult = 1) {
    if (!units.length) return null;
    const comfort = units.reduce((n, h) => n + h.defense * 2 + h.level * 0.5 + h.attack * 0.15 + 8, 0) / units.length;
    const threat = Math.max(0, ...[...new Set(mixOf(r.id))].map(t => ENEMIES[t]?.attack || 0)) * r.risk * atkMult;
    return { comfort, threat, verdict: comfort >= threat * 1.15 ? 'easy' : comfort >= threat ? 'ok' : 'hard' };
  }
  // ── 看情勢撤退(2026-11-17) ──
  // 以前只看固定血量(玩家派的 28%、自主的 40%):被一群魔物(或討伐中的首領)圍住時每秒掉 40–60 血,
  // 到門檻才轉身,往往只剩 10–15% 血、還在包圍圈裡,一兩秒內就倒下(14 天模擬的野外死亡幾乎都是這樣:「返村中」陣亡)。
  // 現在:估計「身邊打得到我的魔物」每秒傷害(近戰最多算 2 隻,跟近身名額一樣;首領與遠程魔物全算),
  // 剩餘血量 < 每秒傷害 × window 秒就回村療傷。只在血量已低於 cap(= 村裡會去療傷的門檻)時才判斷,
  // 否則回到村裡不會治療、馬上又出門。強的獵人(血多、防禦高)照舊留下來打;沒有魔物在身邊就不會觸發。
  // 純函式:不擲骰、不寫任何欄位(隨機數序列不受這條規則本身影響)。
  const RETREAT = { window: 4, cap: 0.78, melee: 4 };
  function incomingDps(h) {
    let melee1 = 0, melee2 = 0, other = 0;
    for (const e of state.enemies) {
      if (!(e.hp > 0)) continue;
      const rng = MONSTER_RANGED[e.type], boss = e.type === 'boss', reach = boss ? 4.5 : rng ? rng.range + 0.5 : RETREAT.melee, d = distance(h, e);
      if (d > reach) continue;
      const dps = Math.max(2, Math.round(e.attack - h.defense * 0.7)) / ((rng ? rng.every : boss ? 1.5 : 1.8) / MONSTER_ATTACK_RATE);
      if (boss || rng) other += dps;
      else if (dps > melee1) { melee2 = melee1; melee1 = dps; } else if (dps > melee2) melee2 = dps;
    }
    return melee1 + melee2 + other;
  }
  function shouldRetreat(h) {
    if (h.hp >= h.maxHp * RETREAT.cap || inVillage(h.x, h.z)) return false;
    return h.hp < incomingDps(h) * RETREAT.window * (DIFFICULTIES[state.difficulty]?.nerve ?? 1);   // 高難度的獵人撐得比較久才撤(nerve,初級沒有 = 原本的 4 秒)
  }
  // ── 村莊缺料偏好(2026-11-18,獵魔村物語式「村民去找村裡缺的東西」) ──
  // 原本每位獵人都去「輕鬆」裡危險度最高的區 → 全員擠在山麓/雪原,低危險區(森林、白樺、針葉林)整局沒人去,木材永遠缺。
  // 現在:交易所正在收購、而且倉庫存量低於收購數量的材料 = 村莊缺料(need 0–1 = 1 − 存量 / 收購數量)。
  // 「輕鬆」區裡主產這樣材料的區加分:weight × need × 產量占比²(REGION_SUPPLY,全圖最會掉的區 = 1;平方 → 只有「特產區」拉得動人,
  // 山麓的 0.3 份木材占比只剩 0.1),每多一位已經在那區的獵人扣 crowd 分(扣到 0 為止)→ 缺得越兇去的人越多,但不會全員一起換區。
  // 分數尺度:危險度 ×10(山麓 16.5、雪原 15、森林 11.5),所以木材見底時大約 1 位會從山麓、再 1 位從雪原/沙地改去森林;缺一半時只有雪原/沙地的人會換。
  // 代價(21 天 5 seed):獵人分散後少了「12 格內一起拿經驗」,中位數等級約慢 3 級(≈ 1 天);最高等級、委託章節、轉世沒變慢(見 BALANCE.md)。
  // 只在「輕鬆」的區之間比(加分不會讓獵人去可行/危險的區);純函式,不擲骰(隨機數序列不受影響)。
  const NEED_BIAS = { weight: 8, crowd: 4 };
  function villageNeed() {
    const need = {};
    if (!(state.buildings.trading > 0)) return need;
    for (const k of MATERIAL_KEYS) { const want = state.tradeRequests?.[k] || 0; if (want > 0 && (state[k] || 0) < want) need[k] = Math.min(1, 1 - (state[k] || 0) / want); }
    return need;
  }
  function needBonus(rid, need, crowd) {
    let best = 0;
    for (const [k, n] of Object.entries(need)) best = Math.max(best, n * (REGION_SUPPLY[rid]?.[k] || 0) ** 2);
    return best > 0 ? Math.max(0, NEED_BIAS.weight * best - NEED_BIAS.crowd * crowd) : 0;
  }
  // ── 狩獵區容量(2026-11-18,docs/BALANCE.md「狩獵區容量」) ──
  // 原本誰都去「輕鬆」裡最危險的區:第 30 天存檔 12.5 位獵人＋7 位流浪英雄擠在鐵脊山麓(非主狩獵區,8 秒才補 1 隻),
  // 那區平均只有 0.1 隻活著的魔物,其他區都滿著沒人打 → 野外的獵人大多沒有目標,難度越高(山麓不再輕鬆、被迫分散)反而賺越多。
  // 現在每區有「容量」= 補怪速度 × killSec(一位忙碌的獵人約 killSec 秒打完一隻、找下一隻):
  //   主狩獵區(state.region,第 2 級 1.25 秒一隻)= 8 人,其他區(4 秒一隻)= 2.5 人;立牌密度 I/III 跟著變。
  //   2026-11-18 怪物量 ×2:killSec 跟著減半,容量維持 8/2.5。不減半的話容量會變 16/5,實測第 6/16 天獵人從分散 5 區縮到 3 區,
  //   橡木密林、白樺花原幾乎沒人去;「獵人分散到各區」是這個機制的目的,多出來的魔物讓每區更好打,不是讓人更擠。
  // 挑區時,加入後超過容量的部分每人扣 weight 分(連續值)。分數尺度是危險度 ×10,相鄰兩區差 0.5–1.5 → 扣 4 分足以讓第 3 位改去下一個區,
  // 但「有空位」時仍照危險度挑。只在「輕鬆」的區之間比(擠也不會去可行/危險的區);不擲骰。
  // 「已在區內」= 其他存活、有狩獵區的獵人(玩家派的、自主的;不含地下城/競技場)＋流浪英雄(牠們也在吃同一區的魔物;流浪英雄自己挑區的規則不變)。
  // 不需要在野外重新評估:自主獵人每次回村辦事(實測約每 2 分鐘一次)會清掉狩獵區、出門時重挑,看得到當下的人數 → 不會在兩區之間來回跳。
  const HUNT_ROOM = { killSec: 20 / MONSTER_POP, weight: 4 };
  function densityOf(id) { return REGION_DENSITY[Math.max(0, Math.min(2, (state.regionDensity?.[id] ?? DEFAULT_REGION_DENSITY) - 1))]; }
  function huntRoom(rid) { const d = densityOf(rid); return HUNT_ROOM.killSec / (rid === state.region ? d.every : d.otherEvery); }
  function fieldCrowd(self) {
    const n = {};
    for (const o of state.hunters) if (o !== self && o.hp > 0 && o.huntRegion && o.task !== 'dungeon' && o.task !== 'arena') n[o.huntRegion] = (n[o.huntRegion] || 0) + 1;
    for (const w of state.wanderers || []) if (w !== self && w.hp > 0 && w.huntRegion) n[w.huntRegion] = (n[w.huntRegion] || 0) + 1;
    return n;
  }
  const crowdPenalty = (rid, others) => HUNT_ROOM.weight * Math.max(0, others + 1 - huntRoom(rid));
  // 自己挑狩獵區:只考慮「輕鬆」的區,挑其中最難的(經驗與戰利品較多),同難度挑離村近的、目前主狩獵區(魔物最多)小加分,
  // 再加上村莊缺料偏好(見上)、減去擠滿的扣分(見上)。沒有輕鬆的區就退一步挑「可行」裡最簡單的;連可行都沒有 → null(留在村裡,不去送死)。
  // 2026-11-18 普通以上:舒適度 ≥ 威脅 × nerve 的區也算在「輕鬆」裡一起比(獵人肯冒險,面板照實寫「偏硬」),見 docs/BALANCE.md「難度的風險」。
  function autoHuntRegion(h) {
    const atkMult = foeAtkMult(), home = REGIONS.find(r => r.id === 'village') || CAMP;
    const need = villageNeed(), crowd = {}, field = fieldCrowd(h);
    for (const o of state.hunters) if (o !== h && o.hp > 0 && o.huntRegion) crowd[o.huntRegion] = (crowd[o.huntRegion] || 0) + 1;
    const nerve = DIFFICULTIES[state.difficulty]?.nerve ?? 0;   // 高難度:獵人肯冒險,威脅超過舒適度一些的區也去(見 pixel-data DIFFICULTIES)
    let easy = null, easyScore = -Infinity, ok = null, okThreat = Infinity;
    for (const r of REGIONS) {
      if (r.id === 'village') continue;
      const fit = regionFit([h], r, atkMult);
      if (fit.verdict === 'easy' || (nerve > 0 && fit.comfort >= fit.threat * nerve)) {
        const score = r.risk * 10 - Math.hypot(r.x - home.x, r.z - home.z) * 0.02 + (r.id === state.region ? 0.3 : 0) + needBonus(r.id, need, crowd[r.id] || 0) - crowdPenalty(r.id, field[r.id] || 0);
        if (score > easyScore) { easy = r; easyScore = score; }
      } else if (fit.verdict === 'ok' && fit.threat < okThreat) { ok = r; okThreat = fit.threat; }
    }
    return (easy || ok)?.id ?? null;
  }
  // 待機中的獵人:時間到、不缺東西就自己出門。回傳 true = 已出發(或先去辦事)。
  function autoHuntStep(h) {
    if (h.task || !h.inTown || state.time < (h.autoReadyAt ?? 0)) return false;
    if (needProduct(h, true)) { returnToTown(h, 'prep'); return true; }   // 出門前先把飯吃了、覺睡了
    const rid = autoHuntRegion(h);
    if (!rid) { h.autoReadyAt = state.time + 30; return false; }   // 沒有打得動的區:隔一陣子再看
    h.huntRegion = rid; h.autoHunt = true;
    if (!state.visitedRegions.includes(rid)) state.visitedRegions.push(rid);
    depart(h); return true;
  }

  // 找怪:還沒進狩獵區就先走到區的邊緣;進了區就在區內隨機挑一點走過去(走到或超過時間就換一點),路上看到的魔物由戰鬥邏輯接手。
  function searchStep(u, rid) {
    if (state.time < (u.routeRetryAt ?? 0)) return;   // 找不到路就隔幾秒再試,不要每一幀都重算
    if (!regionContains(rid, u.x, u.z)) {
      u.status = '前往' + (REGIONS.find(r => r.id === rid)?.name ?? '狩獵區');
      if (!u.route.length && !route(u, fieldWaypoints({ x: u.x, z: u.z }, rid))) u.routeRetryAt = state.time + 4;
      return;
    }
    u.status = '搜尋中';
    if (!u.route.length && (!u.searchTo || distance(u, u.searchTo) < 1.2 || state.time > (u.searchUntil ?? 0))) {
      u.searchTo = randomRegionPoint(rid, random, undefined, openSpot);
      u.searchUntil = state.time + 30 + random() * 20;
      if (!route(u, [u.searchTo])) { u.searchTo = null; u.routeRetryAt = state.time + 4; }
    }
  }
  function depart(h) {
    // 有狩獵區(玩家指令,或自主狩獵挑好的)才出村;否則留在村內待機,稍後由 autoHuntStep 自己決定。
    if (!h.huntRegion) { idleInTown(h); return; }
    traceReturn(h, '@depart');
    h.task = null; h.serviceProduct = null; h.serviceStarted = false; h.destination = null; h.inTown = false; h.targetId = null; h.rallying = false; h.status = '出征中'; h.lastTownVisit = state.time;
    const region = REGIONS.find(r => r.id === h.huntRegion);
    // 集結點(玩家指定的)照原樣走;否則照 travelPlan 挑最安全的出村口與繞法(見上)
    if (state.rally) { route(h, [state.rally]); return; }
    route(h, fieldWaypoints({ x: h.x, z: h.z }, region ? region.id : 'meadow'));
  }

  // 普攻間隔(秒):野外、地下城、競技場三模式完全統一，並吃快手特性、裝備/套裝/藥劑攻速與疾風箭雨團隊加速 buff（下限 0.45×）。
  const attackInterval = h => {
    const base = h.classId === 'sorcerer' ? 1.6 : h.classId === 'priest' ? 1.3 : h.classId === 'archer' ? 1.2 : 1.1;
    const spdMult = (h.trait === 'swift' ? 0.9 : 1) / (1 + Math.max(0, h?.atkSpd || 0)) / (h?.buffs?.haste?.left > 0 ? (1 + h.buffs.haste.val) : 1);
    return base * Math.max(0.45, spdMult);
  };
  // 普攻特效種類與命中延遲(等揮砍／箭矢／魔法球動畫真正擊中魔物才結算傷害與受擊):手動操控、獵人 AI、流浪英雄共用。
  // 魔法球(magic-missile-iso):0.20s 手部聚氣 + 0.15s 飛行 = 0.35s 命中;近戰刀光 0.08s;流浪弓手箭矢 0.20s。
  const ATTACK_FX_DELAY = { arrow: 0.2, spell: 0.35, holy: 0.35, hit: 0.08, slash: 0.08 };
  const attackFx = classId => { const kind = classId === 'sorcerer' ? 'spell' : classId === 'archer' ? 'arrow' : classId === 'priest' ? 'holy' : classId === 'assassin' ? 'hit' : 'slash'; return { kind, delay: ATTACK_FX_DELAY[kind] }; };
  // 取名(UX 稽核 #15):從 NAMES 的 start 位置起,跳過已被獵人或流浪英雄用掉的名字,村裡不會有兩位同名;16 個名字都用完才容許重複。擲骰次數不變(只換掉撞名的那一個)。
  const freeName = start => {
    const used = new Set([...(state.hunters || []), ...(state.wanderers || [])].map(a => a.name));
    for (let i = 0; i < NAMES.length; i++) { const n = NAMES[(start + i) % NAMES.length]; if (!used.has(n)) return n; }
    return NAMES[start % NAMES.length];
  };
  function newHunter(classId, position = CAMP, initialIndex = -1) {
    const roll = random(), rarity = initialIndex >= 0 ? ['normal', 'rare', 'normal', 'superior', 'rare'][initialIndex % 5] : roll < 0.55 ? 'normal' : roll < 0.82 ? 'rare' : roll < 0.94 ? 'superior' : roll < 0.99 ? 'heroic' : 'legendary';
    const p = onRoadPoint(safePoint(position));
    const h = { id: id('h'), name: freeName(state.hunters.length), classId, spec: defaultSpecOf(classId), rarity, trait: TRAITS[Math.floor(random() * TRAITS.length)].id, level: initialIndex >= 0 ? 3 + initialIndex % 3 : 1, xp: 0, rebirths: 0, skillLevel: 0, weaponLevel: 0, equipment: emptyEquipment(), gear: null, gold: 100, inventory: Object.fromEntries(MATERIAL_KEYS.map(key => [key, 0])), satiety: initialIndex >= 0 ? 70 + initialIndex * 4 : 90, mood: initialIndex >= 0 ? 88 - initialIndex * 4 : 90, stamina: initialIndex >= 0 ? 78 + initialIndex * 2 : 90, x: p.x, z: p.z, hp: CLASS[classId].hp, maxHp: CLASS[classId].hp, status: '待機', targetId: null, attackTimer: random() * 0.5, skillCd: 3, _skillCdShadow: 3, skillCds: [3, 4, 5, 8], statuses: {}, buffs: {}, route: [], task: null, serviceProduct: null, actionTimer: 0, reviveTimer: 0, lastTownVisit: state.time, tradedVisit: false, shoppedVisit: false, servedVisit: [], inTown: true, huntRegion: null, mount: null };
    h.gender = nameGender(h.name) ?? hunterGender(h.id);   // 性別跟名字走(NAME_GENDER);自訂名才用 id 雜湊。不擲骰,隨機數序列不變
    giveStarterGear(h);  // 新獵人直接穿上該職業的初始七件套(0 數值,只有外觀;開局數值跟沒裝備時一樣)
    h.hp = h.maxHp; state.hunters.push(h); idleInTown(h); return h;
  }

  // ── 2026-11-25 招募 = 邀請流浪英雄(使用者:取消旅人自願上門;所有流浪英雄都能招募,成功率看好感度) ──
  // 舊的訪客(state.visitors、每天換一位、保證有祭司)整套拿掉;讀到舊存檔的 visitors 直接丟掉。
  // 好感度 w.affinity(0–100)只有流浪英雄有:村莊把他照顧好就升(付費服務、交易所收購、鐵匠鋪買到裝備),
  //   讓他白跑一趟就降(想買的服務賣完、背包滿了交易所卻不收);邀請被婉拒也會降。門檻與數字在 pixel-data AFFINITY。
  // 離線取樣期:每位流浪英雄的好感度變化依來源記進帳本 dgLedger.aff(svc = 付費服務、other = 交易所、loss = 扣分),
  //   offlineFinish 照速率外推(服務那份以剩下的庫存為上限,買不到的份數改算斷貨扣分)。裝備是一次性的(庫存離線不補),不外推。
  // 2026-11-25 UX:w.affLast = 最近一次好感度變化 { kind, delta, item, name, at }(招募卡顯示「上次為什麼升/降」;at = 真實時間毫秒,2026-11-26 以前是遊戲天數 day)。
  //   kind:svc 買到付費服務、miss 想買的服務賣完(item = PRODUCTS 鍵)、gear 買到裝備(item = 裝備 itemId、name = 含階級的顯示名)、
  //   trade 交易所收購、refuse 背包滿交易所不收、fail 婉拒邀請、offline 離線期間淨變化(offlineFinish 寫)。
  //   delta = 夾在 0–100 之後真正加減的量;夾完是 0(已滿/已見底)就不覆蓋。招募成獵人時不帶過去(joinFromWanderer 只複製指定欄位)。
  function addAffinity(w, delta, kind, item = null, name = null) {
    if (!w || !delta || !(state.wanderers || []).includes(w)) return;
    const before = Number(w.affinity) || 0;
    w.affinity = clamp(before + delta, 0, 100);
    const applied = w.affinity - before;
    if (applied) w.affLast = { kind, delta: applied, item: item ?? null, name: affItemName(kind, item, name), at: realNow() };
    if (dgLedger && kind !== 'gear') { const A = dgLedger.aff || (dgLedger.aff = {}), a = A[w.id] || (A[w.id] = { svc: 0, other: 0, loss: 0 }); a[delta < 0 ? 'loss' : kind === 'svc' ? 'svc' : 'other'] += delta; }
  }
  // 新來的流浪英雄挑職業:村裡和野外都沒有祭司 → 先補祭司(沿用舊訪客「一定找得到祭司」的保證);
  // 否則從野外還沒有的職業裡抽(職業多樣);七個職業都在野外了才全部開放。
  function wandererClassPick() {
    const inField = new Set((state.wanderers || []).map(w => w.classId)), inTown = new Set(state.hunters.map(h => h.classId));
    if (CLASS.priest && !inField.has('priest') && !inTown.has('priest')) return 'priest';
    const missing = CLASSES.filter(c => !inField.has(c.id)), pool = missing.length ? missing : CLASSES;
    return pool[Math.floor(random() * pool.length)].id;
  }
  function wandererArrives(quiet = false) {
    const w = newWanderer(wandererClassPick()); state.wanderers.push(w);
    if (!quiet) log(`${RARITY[w.rarity].name}${CLASS[w.classId].name} ${w.name} 來到暮影村附近狩獵，可以在「招募」看到他對村莊的好感度。`, 'info');
    return w;
  }
  // 補人:每招募走一位就欠一位(state.wandererDue);還欠著、而且野外少於 AFFINITY.pool 位 → 來一位新面孔(從起始好感度開始)。
  //   2026-11-26 拿掉日夜:原本「每天換日來一位」改成真實時間——state.wandererNextAt(毫秒)到了就來一位,
  //   之後每 REALTIME.wandererEvery 再來一位,直到不欠為止(不欠 → null)。暫停或關掉遊戲時真實時間照走,
  //   回來第一步(線上 tick 或離線 simulate)就把錯過的一次補齊(還是受 wandererDue 與 AFFINITY.pool 限制)。
  //   只補「被招募走的」:測試或作弊清空流浪英雄不會自己長回來。
  function replaceWanderer() {
    if (!(state.wandererDue > 0)) return;
    if ((state.wanderers || []).length < AFFINITY.pool) { state.wandererDue--; wandererArrives(); }
    else state.wandererDue = 0;   // 池子已經滿了(例如作弊多叫了幾位)→ 不用再補
  }
  function realTimeStep() {
    if (!(state.wandererDue > 0)) { state.wandererNextAt = null; return; }
    const now = realNow();
    if (!Number.isFinite(state.wandererNextAt)) { state.wandererNextAt = now + REALTIME.wandererEvery; return; }
    while (state.wandererDue > 0 && now >= state.wandererNextAt) { replaceWanderer(); state.wandererNextAt += REALTIME.wandererEvery; }
    if (!(state.wandererDue > 0)) state.wandererNextAt = null;
  }
  // 任何時候至少 AFFINITY.min 位:招募後不足就立刻補(算在欠的人數裡);讀檔時不足也補(舊規則,不寫日誌)
  function topUpWanderers() { while (state.wanderers.length < AFFINITY.min) { wandererArrives(true); if (state.wandererDue > 0) state.wandererDue--; } }
  const wandererCost = w => Math.round((CLASS[w.classId]?.cost ?? 0) * (RARITY[w.rarity]?.mult ?? 1));
  const retryWait = ms => ms >= 60e3 ? `${Math.ceil(ms / 60e3)} 分鐘` : `${Math.max(1, Math.ceil(ms / 1e3))} 秒`;   // 跟 real-clock.js waitText 同一個寫法
  // 招募卡/徽章/顧問提示/recruit() 共用的唯讀判斷(不擲骰、不改狀態)
  function recruitQuoteOf(w) {
    const need = affinityNeed(w.rarity), chance = recruitChance(w), cost = wandererCost(w), affinity = Math.floor(Number(w.affinity) || 0);
    // 婉拒冷卻(2026-11-26):w.recruitRetryAt = 真實時間毫秒,現在還沒到就不能邀;retryIn = 還要等幾毫秒(介面顯示用)
    const retryIn = Math.max(0, (Number(w.recruitRetryAt) || 0) - realNow());
    const full = state.hunters.length >= state.capacity, down = !(w.hp > 0), cooldown = retryIn > 0, broke = state.gold < cost;
    const why = full ? '名額已滿' : down ? '倒下中' : cooldown ? '剛婉拒過' : chance <= 0 ? '好感度不足' : broke ? `還缺 ${cost - state.gold} 金幣` : '';
    return { id: w.id, need, floor: Math.max(0, need - AFFINITY.ramp), affinity, chance, cost, full, down, cooldown, retryIn, broke, ok: !why, why };
  }
  // 流浪英雄加入村莊:變成獵人,保留職業、稀有度、特性、等級與經驗、技能/強化等級、身上的裝備(同一批物品實例)、
  //   個人金幣與背包材料(他自己賺的,帶進村裡繼續花);生命補滿。原本的 id 換成獵人 id(w → h),所有指向舊 id 的東西清掉。
  function joinFromWanderer(w) {
    state.wanderers.splice(state.wanderers.indexOf(w), 1);
    for (const e of state.enemies) if (e.slotFor === w.id) { e.slotFor = null; e.engaged = false; }
    if (Array.isArray(state.shots)) state.shots = state.shots.filter(s => s.ownerId !== w.id);
    for (let i = pendingEnemyHits.length - 1; i >= 0; i--) if (pendingEnemyHits[i].isWanderer && pendingEnemyHits[i].attackerId === w.id) pendingEnemyHits.splice(i, 1);
    for (let i = pendingHits.length - 1; i >= 0; i--) if (pendingHits[i].id === w.id) pendingHits.splice(i, 1);
    const h = newHunter(w.classId, door('house'));
    Object.assign(h, { name: w.name, gender: w.gender, rarity: w.rarity, trait: w.trait, level: w.level, xp: w.xp, rebirths: w.rebirths || 0, skillLevel: w.skillLevel || 0, weaponLevel: w.weaponLevel || 0, gold: Math.max(0, Math.round(w.gold || 0)) });
    for (const key of MATERIAL_KEYS) h.inventory[key] = Math.max(0, Math.floor(w.inventory?.[key] || 0));
    for (const key of ['satiety', 'stamina', 'mood']) h[key] = clamp(Number(w[key]) || 0, 0, 100);
    if (w.gear && typeof w.gear === 'object') h.gear = w.gear;
    syncGear(h); h.hp = h.maxHp;
    return h;
  }
  function recruitWanderer(w) {
    const q = recruitQuoteOf(w), c = CLASS[w.classId];
    if (q.full) return result(false, '獵人名額已滿，升級獵人小屋可以增加 2 個名額。');
    if (q.down) return result(false, `${w.name} 倒下了，等他站起來再邀請。`);
    if (q.cooldown) return result(false, `${w.name} 剛婉拒過邀請，${retryWait(q.retryIn)}後再來邀請。`);
    if (q.chance <= 0) return result(false, `${w.name} 對村莊的好感度還不夠（${q.affinity}／${q.need}）。讓他在村裡吃住、買到東西，好感度就會上升。`);
    if (q.broke) return result(false, `招募需要 ${q.cost} 村莊金幣。`);
    // 好感度未滿門檻:照成功率擲一次;滿門檻(100%)不擲骰
    if (q.chance < 1 && random() >= q.chance) {
      addAffinity(w, AFFINITY.fail, 'fail'); w.recruitRetryAt = realNow() + REALTIME.recruitRetry; state.counts.recruitDeclined = (state.counts.recruitDeclined || 0) + 1;
      log(`${w.name} 婉拒了邀請（成功率 ${Math.round(q.chance * 100)}%），過 ${retryWait(REALTIME.recruitRetry)}再試試。`, 'warning');
      return { ...result(false, `${w.name} 婉拒了邀請（好感度 ${AFFINITY.fail}），${retryWait(REALTIME.recruitRetry)}後才能再邀請。沒有收金幣。`), declined: true };
    }
    state.gold -= q.cost; const h = joinFromWanderer(w); state.recruited++; state.wandererDue = (state.wandererDue || 0) + 1;
    if (!Number.isFinite(state.wandererNextAt)) state.wandererNextAt = realNow() + REALTIME.wandererEvery;   // 補人的計時從被招募走那一刻開始
    log(`${RARITY[h.rarity].name}${c.name} ${h.name} 被村莊的款待打動，帶著 ${h.gold} 枚個人金幣加入村莊。`, 'success');
    topUpWanderers(); refreshQuest(); return result(true, `${h.name} 已加入隊伍。`);
  }

  // 流浪英雄:自己在野外打怪,不聽玩家指揮。招募後變成 hunters,才會等玩家派指令。
  // 他們跟獵人一樣有自己的錢包與生活需求,會自己挑「打得起」的狩獵區,缺東西就自己回村買。
  const WANDER_CONSUME = { satiety: 0.95, stamina: 0.76, mood: 0.55 };   // 跟獵人同一組消耗速率
  const WANDER_START_GOLD = 80;

  // 挑區域:怪物攻擊 × 區域風險 要在他「扛得住」的範圍內,能打的最高一階就去那裡。
  // 例:防禦 1 的魔法師只會在草原;防禦 8 的聖騎士會跑到霜杉林地。
  // 2026-11-18 狩獵區容量(HUNT_ROOM)只改獵人;流浪英雄照舊挑最高一階,但會算進獵人挑區的「已在區內」人數。
  function bestRegionFor(w) {
    const comfort = w.defense * 2 + w.level * 0.5 + w.attack * 0.15 + 8;
    let best = REGIONS[1];
    for (const r of REGIONS) {
      if (r.id === 'village') continue;
      const threat = (ENEMIES[r.enemy]?.attack ?? 10) * r.risk;
      if (threat <= comfort && r.risk >= best.risk) best = r;
    }
    return best;
  }

  // 流浪英雄打倒魔物的戰利品:進自己的錢包與背包(可以拿去交易所賣、去鐵匠鋪買裝備)。
  // 刻意不走 rewardEnemy():那會計入村莊的 totalKills 與發經驗給獵人,村莊的討伐數字只算獵人打的。
  function wandererLoot(enemy, w) {
    if (enemy.rewarded) return;
    enemy.rewarded = true; enemy.hp = 0;
    noteMonsterCodex(enemy.type);   // T126:圖鑑擊殺紀錄 + 2026-12 里程碑獎勵
    const data = ENEMIES[enemy.type], multiplier = DIFFICULTIES[state.difficulty].mult;
    const gold = Math.round(data.gold * Math.sqrt(multiplier));
    w.gold += gold; state.counts.wanderGold = (state.counts.wanderGold || 0) + gold;
    for (const [key, amount] of Object.entries(data.drops)) { const n = dropAmount(amount); w.inventory[key] += n; ledgerGot(w, key, n); }
    effect('death', enemy, { enemyType: enemy.type, flipHint: (enemy.hitFromX ?? enemy.x) - (enemy.hitFromZ ?? enemy.z) < enemy.x - enemy.z });
    effect('loot', enemy, { text: `+${gold}`, color: '#efcd82', delay: 0.35 });
  }

  // 4 組派遣隊伍預設(存檔會記住):每組有自己的隊員名單與狩獵區。
  const DISPATCH_TEAMS = 4;
  const defaultDispatchTeams = () => Array.from({ length: DISPATCH_TEAMS }, (_, i) => ({ name: `隊伍 ${i + 1}`, ids: [], region: 'meadow' }));
  const normalizeTeams = source => {
    const teams = defaultDispatchTeams();
    const raw = Array.isArray(source) ? source : [];
    const taken = new Set();   // 同一位獵人只能在一組:前面的組先拿,後面的組不會重複收到同一人
    for (let i = 0; i < DISPATCH_TEAMS; i++) {
      const t = raw[i] || {};
      teams[i].ids = Array.isArray(t.ids) ? [...new Set(t.ids.filter(id => state.hunters.some(h => h.id === id) && !taken.has(id)))] : [];
      teams[i].ids.forEach(id => taken.add(id));
      teams[i].region = REGIONS.some(r => r.id === t.region && r.id !== 'village') ? t.region : 'meadow';
    }
    return teams;
  };
  // 2026-11-24(C5)讀檔去重:11/12 以前名字池只有 16 個,舊存檔裡流浪英雄可能跟名冊獵人(或別的流浪英雄)同名 →
  //   日誌把名冊獵人寫成「流浪英雄」。只改流浪英雄的名字,名冊獵人一律不動;新名字照 NAMES 順序挑第一個沒人用、性別相同的
  //   (外觀跟名字的性別走,換名不換臉),同性別都用完才挑任何沒人用的,全滿才在原名後加「二、三…」。不擲骰 → 亂數序列不變;沒撞名的存檔完全不變。
  function dedupeWandererNames() {
    const taken = new Set(state.hunters.map(h => h.name));
    for (const w of state.wanderers || []) {
      if (taken.has(w.name)) {
        const old = w.name;
        const pick = NAMES.find(n => !taken.has(n) && nameGender(n) === w.gender) || NAMES.find(n => !taken.has(n));
        if (pick) w.name = pick;
        else { let k = 2; while (taken.has(`${old}${'二三四五六七八九十'[k - 2] || k}`)) k++; w.name = `${old}${'二三四五六七八九十'[k - 2] || k}`.slice(0, 16); }
        w.gender = nameGender(w.name) ?? w.gender;
      }
      taken.add(w.name);
    }
  }
  function newWanderer(classId = null) {
    const c = CLASSES.find(v => v.id === classId) || CLASSES[Math.floor(random() * CLASSES.length)], roll = random();
    const rarity = roll < 0.6 ? 'normal' : roll < 0.9 ? 'rare' : 'superior';
    const region = REGIONS[1 + Math.floor(random() * Math.max(1, REGIONS.length - 1))] || REGIONS[1];
    const p = safePoint({ x: region.x - 4 + random() * 8, z: region.z - 4 + random() * 8 });
    // 2026-12-25 流浪英雄特質改由 id 雜湊決定性分配（不額外擲骰、不破壞決定性模擬），消除寫死 brave 的系統性偏差。
    const wid = id('w');
    let wh = 0; for (let i = 0; i < wid.length; i++) wh = (wh * 31 + wid.charCodeAt(i)) >>> 0;
    const w = { id: wid, name: freeName(Math.floor(random() * NAMES.length)), classId: c.id, rarity, trait: TRAITS[wh % TRAITS.length].id, level: 3 + Math.floor(random() * 6), xp: 0,
      rebirths: 0, skillLevel: 0, weaponLevel: 0, equipment: emptyEquipment(), gear: null, inventory: Object.fromEntries(MATERIAL_KEYS.map(key => [key, 0])),
      gold: WANDER_START_GOLD, satiety: 100, stamina: 100, mood: 100,
      regionId: region.id, x: p.x, z: p.z, hp: c.hp, maxHp: c.hp, attack: c.attack, defense: c.defense, range: Math.max(c.range, 1.75),
      status: '遊蕩中', targetId: null, attackTimer: random() * 0.6, route: [], reviveTimer: 0, facingX: 0, facingZ: 0, facingAt: 0,
      task: null, destination: null, inTown: false, serviceProduct: null, actionTimer: 0, lastTownVisit: state.time,
      tradedVisit: false, shoppedVisit: false, servedVisit: [] };
    w.affinity = affinityStart(w.id); w.recruitRetryAt = 0;   // 招募好感度(見 addAffinity);起始值依 id 雜湊,不擲骰
    w.huntRegion = bestRegionFor(w).id;
    w.gender = nameGender(w.name) ?? hunterGender(w.id);   // 流浪英雄也跟名字走(外觀用);不擲骰
    giveStarterGear(w);                  // 流浪英雄也是「新角色」,同樣穿著該職業初始裝備
    updateStats(w); w.hp = w.maxHp;      // 攻擊/防禦/速度跟招募進來的獵人同一套公式（速度也就一樣了）
    return w;
  }

  // ── 補給門檻(2026-11-26 使用者:「角色常常打一半就回城…要確保他狀態全滿下能打怪打到快沒血才回村」) ──
  // 舊門檻:村裡 < 62 才補、野外 < 36 就回 → 獵人帶著 62–70 的飽食出門,戰鬥中每秒掉 0.95,約 40 秒就因為「餓了」掉頭(血還有九成)。
  // 現在:村裡低於 town(85)/ 生命低於 townHp(90%)都補 → 出門時接近全滿;野外要低於 field(20)才回村,
  //   而且正在打(戰鬥中/後撤中)時先把眼前這隻打完,除非已經低於 urgent(8,快到「餓/累到攻擊打折」的 15 以下)。
  //   生命門檻不變:野外 < 28%(fieldHp)回村療傷;自主狩獵的 AUTO_HUNT.retreatHp 也從 40% 降到 30%。
  // 全滿(85+)出門到 field(20):戰鬥中約 68 秒、趕路時(×0.42)更久 —— 比「血從滿打到 30%」的一趟(實測中位數約 30–45 秒)長,
  //   所以一般是血量決定什麼時候回村;很少受傷的強獵人才會因為餓/累回村(那時也已經打了一整趟)。
  // skip:這趟已經補過的商品(村內行程逐項補,不會卡在第一項)。純函式,不擲骰。
  const FIELD_DRAIN = 0.6;
  const NEED = { town: 85, townHp: 0.9, field: 20, fieldHp: 0.28, urgent: 8 };
  function needProduct(h, inTown = false, skip = null) {
    const ok = p => !skip || !skip.includes(p);
    if (h.hp < h.maxHp * (inTown ? NEED.townHp : NEED.fieldHp) && ok('bandage')) return 'bandage';
    const threshold = inTown ? NEED.town : NEED.field;
    if (h.satiety < threshold && ok('food')) return 'food';
    if (h.stamina < threshold && ok('bed')) return 'bed';
    if (h.mood < threshold && ok('drink')) return 'drink';
    return null;
  }
  // 野外該不該為了生活需求回村:生命不夠一定回;餓/累/心情低時,正在打的這一隻先打完(除非已經低於 urgent)。回傳商品 id 或 null。
  const NEED_OF = { food: 'satiety', bed: 'stamina', drink: 'mood' };
  const fieldBusy = u => u.status === '戰鬥中' || u.status === '後撤中';
  function fieldNeed(u) {
    const np = needProduct(u);
    if (!np || np === 'bandage') return np;
    return fieldBusy(u) && u[NEED_OF[np]] >= NEED.urgent ? null : np;
  }
  // 持續收購的金庫保留額(pixel-data TRADE_RESERVE):隨大廳等級成長;一般委託不受限(可花到 0)
  // 背包裝到這麼多份材料(而且交易所買得起)就回村賣;離線外推也用它估「一趟賣多少、多久回村一次」
  const TRADE_BAG = 14;
  // 2026-11-26:野外「背包滿了回村賣」改成真的裝滿(BAG_FULL 份)才回。以前 14 份、出門 12 秒就能觸發 → 8 天模擬裡 72% 的返村是這條,
  //   回村時生命中位數 83–94%(使用者看到的「打一半就回城」主因)。回村時照樣先去交易所賣(nextTownTask),材料流量由擊倒數決定,只是一次賣得多。
  //   60 是 15 天 5 seed 掃 45/60/100/不限 的結果:100 與不限時村莊只在獵人回來療傷時才收得到礦石,1–3 個 seed 卡在委託第 18 章(地下城 32 層);
  //   45/60 章節時程與改前相同(第 12–14 天全破)。中後期獵人在「輕鬆」區幾乎不掉血,這時多半是背包滿才回村 —— 但一趟已經是 60 份戰利品、約 1 分鐘的戰鬥。
  //   TRADE_BAG 仍是流浪英雄「背包有貨卻賣不掉」的好感度判定與離線外推的趟數估計。
  const BAG_FULL = 60;
  function tradeReserve() { return TRADE_RESERVE.base + TRADE_RESERVE.perHall * Math.max(0, (state.buildings.hall || 1) - 1); }
  // 這項材料現在村莊可以花多少金幣收購:持續收購只能花保留額以上的部分
  function tradeBudget(key) { return Math.max(0, state.gold - (state.tradeStanding?.[key] ? tradeReserve() : 0)); }
  // 2026-11-24 持續收購改成「維持庫存 N」(B1,使用者選 a):持續收購的材料 tradeRequests[k] = 村莊要維持的庫存 N,
  //   庫存低於 N 才收、一次最多收到剛好 N(不會超過);一般收購照舊 = 還要收幾份(成交就扣,收滿就停)。
  //   以前持續收購是「每位賣家每趟最多收 N 份、永不扣量」,跟庫存無關,只靠金庫保留額擋 → 線上一直買、離線外推 8 小時可以花掉數萬金。
  //   舊存檔:存的數字直接當 N(同一欄位、不改結構);玩家原本設的 30–50 份 → 維持 30–50 份庫存,只會比以前少花錢。
  function tradeRoom(key) { const n = state.tradeRequests[key] || 0; return state.tradeStanding?.[key] ? Math.max(0, n - Math.floor(state[key] || 0)) : n; }
  function tradeAvailable(h) { return state.buildings.trading > 0 && MATERIAL_KEYS.some(key => h.inventory[key] > 0 && tradeRoom(key) > 0 && tradeBudget(key) >= MATERIALS[key].price); }
  // 這一格現在能買到的最好裝備:庫存裡比身上高階、買得起的最高階(身上已有升級件時要留 GEAR_RESERVE 付吃住);沒有 → null
  // 身上是初始件(0 數值)或空格 = 第 0 階,任何一階都算升級。
  // 2026-11-24 武器配方分類型:獵人只買自己職業能拿的類型(聖騎士只買戰錘、狂戰士只買長劍…),庫存看這份配方自己的。
  function gearOffer(h, recipe) {
    if (recipe.type === 'weapon' && !canWield(recipeItemId(recipe), h.classId)) return null;
    const own = gearTierOf(h, recipe.type), stock = state.gearStock[recipe.id];
    for (let t = GEAR_TIER_MAX; t > own; t--) { if (!(stock?.[t] > 0)) continue; const g = gearAt(recipe, t); if (h.gold >= g.price + (own ? GEAR_RESERVE : 0)) return g; }
    return null;
  }
  function gearAvailable(h) { return state.buildings.forge > 0 && RECIPES.some(r => gearOffer(h, r)); }
  const forgeTier = () => Math.min(GEAR_TIER_MAX, state.buildings.forge || 0);

  function goToBuilding(h, buildingId, task) {
    h.task = task; h.destination = buildingId; h.actionTimer = 0; h.targetId = null; h.status = '返村中'; h.rallying = false;
    if (inVillage(h.x, h.z)) route(h, [door(buildingId, h)]); else homeRoute(h, buildingId);
  }

  // errandDone = 剛在村裡辦完一件事(runTownTask 呼叫)。自動修煉只在這時候、而且這趟沒有別的事要辦才發生:
  //   讀檔、復活、地下城結束也會走 returnToTown → 這裡,那些不算「辦完事」(讀檔時 state 還沒還原完,不能動錢)
  function nextTownTask(h, errandDone = false) {
    if (!h.tradedVisit && tradeAvailable(h)) { goToBuilding(h, 'trading', 'trade'); return; }
    const product = needProduct(h, true, h.servedVisit);
    if (product) {
      h.serviceProduct = product; h.serviceStarted = false; goToBuilding(h, PRODUCTS[product].building, 'service'); return;
    }
    if (!h.shoppedVisit && gearAvailable(h)) { goToBuilding(h, 'forge', 'shop'); return; }
    if (errandDone) autoTrain(h);
    depart(h);
  }
  const townErrandDone = h => nextTownTask(h, true);

  // 返村原因追蹤(2026-11-26,只給測試/平衡工具):game.traceReturns() 開啟後,每次獵人/流浪英雄決定回村都記一筆
  //   { who, id, why, t, away, hp, sat, sta, mood, gold, bag, auto, region }。不進存檔、不擲骰、不改任何遊戲欄位。
  let returnTrace = null;
  function traceReturn(u, why) {
    if (!returnTrace) return;
    returnTrace.push({ who: state.wanderers.includes(u) ? 'w' : 'h', id: u.id, why, t: state.time, away: state.time - (u.lastTownVisit ?? state.time), field: !u.inTown,
      hp: u.hp / Math.max(1, u.maxHp), sat: u.satiety, sta: u.stamina, mood: u.mood, gold: u.gold, bag: MATERIAL_KEYS.reduce((n, k) => n + (u.inventory?.[k] || 0), 0), auto: !!u.autoHunt, region: u.huntRegion });
    if (returnTrace.length > 20000) returnTrace.splice(0, 10000);
  }
  // 自主狩獵的這一趟到回村為止:清掉自己挑的區,辦完事再重新挑(可能已經升級、能去更難的區)。玩家指定的 huntRegion 不動。
  function returnToTown(h, why = 'other') { traceReturn(h, why); if (h.autoHunt) { h.autoHunt = false; h.huntRegion = null; } h.inTown = true; h.tradedVisit = false; h.shoppedVisit = false; h.servedVisit = []; h.targetId = null; nextTownTask(h); }

  // 村內辦事:吃飯/喝飲料/睡覺/療傷、賣材料、買裝備。獵人與流浪英雄共用,
  // 做完各自的下一步不同(獵人等玩家指令、流浪英雄自己回去打怪) → 由呼叫者傳 next 進來。
  function runTownTask(a, dt, next) {
    if (a.route.length) { walk(a, dt); return; }
    if (a.task === 'service') {
      if (!a.serviceStarted) beginService(a);
      const product = PRODUCTS[a.serviceProduct], gain = a.serviceGain * Math.min(dt, a.actionTimer);
      if (product.need === 'hp') a.hp = Math.min(a.maxHp, a.hp + gain / 100 * a.maxHp); else a[product.need] = Math.min(100, a[product.need] + gain);
      a.actionTimer = Math.max(0, a.actionTimer - dt);
      if (a.actionTimer === 0) { a.servedVisit.push(a.serviceProduct); a.serviceStarted = false; effect('heal', a); if (state.wanderers.includes(a)) state.counts.wandererPurchases = (state.counts.wandererPurchases || 0) + 1; next(a); }
    } else {
      a.status = a.task === 'trade' ? '交易中' : '購買裝備'; a.actionTimer += dt;
      if (a.actionTimer >= 1.3) { if (a.task === 'trade') trade(a); else shop(a); if (state.wanderers.includes(a)) state.counts.wandererPurchases = (state.counts.wandererPurchases || 0) + 1; next(a); }
    }
  }

  // 流浪英雄的村內行程:賣材料 → 吃飯/喝飲料/睡覺/療傷 → 買裝備 → 回狩獵區。
  function wandererNextTownTask(w) {
    if (!w.tradedVisit && tradeAvailable(w)) { goToBuilding(w, 'trading', 'trade'); return; }
    const product = needProduct(w, true, w.servedVisit);
    if (product) { w.serviceProduct = product; w.serviceStarted = false; goToBuilding(w, PRODUCTS[product].building, 'service'); return; }
    if (!w.shoppedVisit && gearAvailable(w)) { goToBuilding(w, 'forge', 'shop'); return; }
    wandererDepart(w);
  }
  function wandererReturnToTown(w, why = 'other') {
    traceReturn(w, why);
    w.inTown = true; w.tradedVisit = false; w.shoppedVisit = false; w.servedVisit = []; w.targetId = null; w.status = '返村中';
    // 好感度:背包裝滿戰利品回村,交易所卻不收(沒有收購量或村莊付不起)→ 小扣分
    if (MATERIAL_KEYS.reduce((n, k) => n + (w.inventory[k] || 0), 0) >= TRADE_BAG && !tradeAvailable(w)) addAffinity(w, AFFINITY.refuse, 'refuse');
    wandererNextTownTask(w);
  }
  function wandererDepart(w) {
    traceReturn(w, '@depart');
    w.task = null; w.serviceProduct = null; w.serviceStarted = false; w.destination = null; w.inTown = false; w.targetId = null; w.status = '出征中'; w.lastTownVisit = state.time;
    route(w, fieldWaypoints({ x: w.x, z: w.z }, w.huntRegion || 'meadow'));
  }

  function trade(h) {
    let quantity = 0, coins = 0;
    for (const key of MATERIAL_KEYS) {
      const amount = Math.min(h.inventory[key], tradeRoom(key), Math.floor(tradeBudget(key) / MATERIALS[key].price));
      if (!amount) continue;
      const price = amount * MATERIALS[key].price;
      // 持續收購(tradeStanding):成交不扣設定值(它是要維持的庫存 N,tradeRoom 已把這次限在 N − 庫存);只花金庫保留額以上的部分(tradeBudget),一般委託照舊以全部金庫為上限
      h.inventory[key] -= amount; if (!state.tradeStanding?.[key]) state.tradeRequests[key] -= amount; state[key] += amount; state.gold -= price; h.gold += price; state.counts.tradeGold = (state.counts.tradeGold || 0) + price; quantity += amount; coins += price;
      // 離線取樣期:記下收購量與付給誰,offlineFinish 另外依「剩餘收購量/持續收購/村莊金幣」外推,不照速率無上限地乘
      if (dgLedger) for (const T of tradeBooks()) { T.qty[key] = (T.qty[key] || 0) + amount; T.cost += price; T.gold[h.id] = (T.gold[h.id] || 0) + price; if (!wandererOf(h)) T.hunterCost += price; }
    }
    if (quantity) { state.counts.traded += quantity; effect('loot', h, { text: `收購 ${quantity}`, color: '#e4c97b' }); tradeLog(h, quantity, coins); addAffinity(h, AFFINITY.trade, 'trade'); }   // 流浪英雄賣得掉戰利品 → 好感度(獵人沒有這個欄位,addAffinity 自己略過)
    if (dgLedger) for (const T of tradeBooks()) T.visits++;
    h.tradedVisit = true;
  }

  // 付給村莊的錢記到誰的帳上(離線戰報分開列「你的獵人」與「流浪英雄」帶給村莊的收入)
  function payLedger(a, gold) { const k = wandererOf(a) ? 'wanderPay' : 'hunterPay'; state.counts[k] = (state.counts[k] || 0) + gold; }
  // 舊階裝備:初始裝備、低於鐵匠鋪最高階的精鐵件，以及中後期過時的白裝(Lv.2+)/非套裝綠裝(Lv.3+)/非套裝藍裝(Lv.5+);
  // 所有套裝件與藍紫/史詩/傳說/神話裝備永不算舊裝備！
  function isOldGear(g, top = forgeTier()) {
    const it = EQUIP[g.itemId];
    if (!it) return false;
    if (it.tier === 'starter') return true;
    if (it.tier === 'unique') {
      if (it.setId || it.iconic) return false;
      if (it.rarity === 'common') return top >= 2;
      if (it.rarity === 'uncommon') return top >= 3;
      if (it.rarity === 'rare') return top >= 5;
      return false;
    }
    const gr = gearGradeOf(g);
    return gr > 0 && gr < top;
  }
  function isDuplicateUniqueJunk(inst) {
    if (forgeTier() < 3) return false;   // 前期(鐵匠鋪 Lv.1–2)保留重複掉落讓全隊獵人分穿；中後期(Lv.3+)才自動整理重複主題裝
    const it = EQUIP[inst?.itemId];
    if (!it || it.tier !== 'unique') return false;
    if (it.rarity === 'legendary' || it.rarity === 'mythic') return false;
    if ((inst.stars || 0) > 0) return false;
    const qRank = q => Math.max(0, GEAR_QUALITY_KEYS.indexOf(q || 'normal'));
    const myQ = qRank(inst.quality);
    if (myQ >= 3) return false;   // 保護史詩／傳說／神話品質
    const myAff = (inst.affix ? 1 : 0) + (inst.suffix ? 1 : 0);
    return (state.gearStorage || []).some(g => g.itemId === inst.itemId && qRank(g.quality) >= myQ && ((g.affix ? 1 : 0) + (g.suffix ? 1 : 0)) >= myAff);
  }
  function autoJunkItem(inst, oneTime = false) {
    const mode = state.autoJunk, it = gearItemOf(inst);
    if (!it || (mode !== 'sell' && mode !== 'salvage')) { state.gearStorage.push(inst); return; }
    // 離線取樣期:只有換裝(oneTime)是一次性的,才記進帳本 res 扣掉外推;野外持續掉落的自動整理照正常速率外推
    const got = mode === 'sell' ? { gold: it.sell || 0 } : (it.salvage || {});
    for (const [k, n] of Object.entries(got)) { state[k] = (state[k] || 0) + n; if (oneTime && dgLedger) dgLedger.res[k] = (dgLedger.res[k] || 0) + n; }
    if (mode === 'sell') state.counts.autoJunkGold = (state.counts.autoJunkGold || 0) + (it.sell || 0);
    state.counts.autoJunk = (state.counts.autoJunk || 0) + 1;
  }
  // 2026-11-17 UX:獵人在鍛造屋換新裝時,換下來的舊件依「自動整理」設定直接賣出/分解,不再塞滿倉庫(30 天約 300 件);關閉時照舊進倉庫
  function stashReplaced(inst) {
    const mode = state.autoJunk, it = gearItemOf(inst);
    if (!it || (mode !== 'sell' && mode !== 'salvage') || !isOldGear(inst)) { state.gearStorage.push(inst); return; }
    autoJunkItem(inst, true);
  }
  function shop(h) {
    if (!h.gear) giveStarterGear(h);   // 保險:沒有裝備資料的物件(舊測試/外部呼叫)先補上初始套裝
    for (const recipe of RECIPES) {
      const g = gearOffer(h, recipe); if (!g) continue;
      const slot = recipe.type, previous = h.gear[slot], upgrade = gearTierOf(h, slot) >= 1;
      h.gold -= g.price; state.gold += g.price; payLedger(h, g.price); state.gearStock[recipe.id][g.tier]--;
      // 換下來的舊件(初始件或低階升級件)進村莊倉庫,不是消失:玩家可以拿去賣、拆,或給別的獵人穿
      if (previous) stashReplaced(previous);
      // Ⅱ 階以上鍛造裝備有機率自帶詞綴與品質（Ⅱ 28% → Ⅴ 65%）；Ⅰ 階維持純淨基準數值，仍可用鍛造秘石洗鍊。
      const affixChance = g.tier >= 2 ? Math.min(0.65, 0.15 + 0.125 * (g.tier - 1)) : 0;
      const salt = (state.gearSeq || 1) * 97 + g.tier * 13;
      const rolledAffix = affixChance > 0 ? rollAffixDet(affixChance, salt) : undefined;
      const rolledQ = g.tier >= 2 ? rollQualityFrom('forge', detHash01(salt + 41)) : undefined;
      h.gear[slot] = newGearItem(recipeItemId(recipe), g.tier, rolledAffix, rolledQ ? { quality: rolledQ } : null);
      syncGear(h); state.counts.gearSold++; state.counts.gearIncome += g.price; if (upgrade) state.counts.gearUpgrades++;
      addAffinity(h, AFFINITY.gear, 'gear', h.gear[slot].itemId, gearItemOf(h.gear[slot])?.name);   // 流浪英雄在鐵匠鋪買到裝備 → 好感度(一次性,離線不外推)
      // 離線外推:裝備是一次性的(庫存離線不會補),取樣期買的不能乘上倍率重複算(見 offlineFinish)
      if (dgLedger) { const w = !!wandererOf(h); dgLedger.gearPay[w ? 'wanderPay' : 'hunterPay'] += g.price; if (w) dgLedger.gearWander += g.price; else dgLedger.gear[h.id] = (dgLedger.gear[h.id] || 0) + g.price; }
      log(`${h.name} 花費 ${g.price} 金幣${upgrade ? '換上' : '購買'}${gearItemOf(h.gear[slot])?.name || g.name}。`, 'success'); effect('upgrade', h);
      effect('loot', buildingPoint('forge'), { text: `+${g.price}`, color: '#efcd82', delay: 0.2 });   // 2026-11-16 UX:獵魔村式「店家收錢」金幣跳字,讓玩家看到升級設施 → 收入
    }
    h.shoppedVisit = true;
  }
  // 不用走到鍛造屋的購買:規則全部照 shop(挑件、價格、庫存、GEAR_RESERVE、換下的舊件、村莊收入、統計、離線帳本),只是不算一趟村內行程(shoppedVisit 不動)。
  // 地下城自動續戰的休整(floorCleared)與離線外推的「每人逛一次」共用。
  function shopRemote(h) { if (!gearAvailable(h)) return; const visited = h.shoppedVisit; shop(h); h.shoppedVisit = visited; }

  // 2026-11-16 平衡:設施越高級,餐點/飲品/床鋪/繃帶賣得越貴(每級 +25%,Lv.5 = 2 倍)。
  //   14 天模擬裡每位獵人身上閒置 2000+ 金(裝備每格只買一次、服務 10–14 金固定價),村莊卻缺錢;
  //   讓「升級設施 → 收入變多」成為升級的理由(經營模擬的基本循環)。付不起的獵人照舊走免費的基本服務。
  // 2026-11-16 定案(docs/BALANCE.md):高難度＝更高收益。野外材料掉落 × (1 + (難度倍率 − 1) / 2):初級 ×1、普通 ×1.35、困難 ×1.9、專家 ×2.75、噩夢 ×4。
  //   四捨五入成整數(不擲骰、不加存檔欄位);金幣本來就 × √倍率。地下城不受難度影響,維持原樣。
  // 2026-11-18 首領的生命跟著召喚地的危險度(region.risk)變高,獎勵原本沒跟上 → 獵人金幣、掉落、村莊星晶一起乘危險度(最少 ×1)
  // 2026-11-18 狩獵區面積 ×2:獵人站得更開,「附近一起拿全額經驗」的範圍 12 → 15 格,否則第 15 天中位等級從 59 掉到 52.6(掃描 12/14/15/17 格,見 BALANCE.md「怪物區域與數量 ×2」)。
  const XP_SHARE_RANGE = 15;
  const FIELD_XP = 1.2;   // 2026-11-18 野外擊倒經驗 ×1.2:獵人照區域容量分散後(3eaa5b8),「12 格內一起拿全額經驗」的人變少,第 15 天最強獵人掉到 60–78(目標 71–90);×1.2 → 76–82、轉世回到第 20–21 天(見 BALANCE.md)
  const bossRiskOf = regionId => Math.max(1, REGIONS.find(r => r.id === regionId)?.risk || 1);
  function bossLoot(risk) { const data = ENEMIES.boss, m = DIFFICULTIES[state.difficulty]?.mult ?? 1, drops = {}; for (const [k, a] of Object.entries(data.drops)) drops[k] = Math.round(dropAmount(a) * risk); return { gold: Math.round(data.gold * Math.sqrt(m) * risk), drops, gems: Math.round(5 * risk) }; }
  function dropAmount(amount) { const m = DIFFICULTIES[state.difficulty]?.mult ?? 1; return Math.max(0, Math.round(amount * (1 + (m - 1) / 2))); }
  function servicePrice(productId) { const p = PRODUCTS[productId]; return p ? Math.round(p.price * (1 + 0.25 * Math.max(0, (state.buildings[p.building] || 1) - 1))) : 0; }
  function beginService(h) {
    const p = PRODUCTS[h.serviceProduct], price = servicePrice(h.serviceProduct), inStock = state.stocks[h.serviceProduct] > 0, paid = inStock && h.gold >= price;
    // 流浪英雄好感度:買到付費服務 +service(kind svc);賣完了(村莊沒貨)miss;自己錢不夠改用基本服務 → 不加不減(不是村莊的錯,affLast 也不動)
    if (paid) addAffinity(h, AFFINITY.service, 'svc', h.serviceProduct); else if (!inStock) addAffinity(h, AFFINITY.miss, 'miss', h.serviceProduct);
    h.serviceStarted = true; h.actionTimer = paid ? 3.2 : 5.2; h.serviceDuration = h.actionTimer;
    h.status = ({ food: '用餐中', drink: '飲用中', bed: '休息中', bandage: '休養中' })[h.serviceProduct];
    if (paid) { effect('loot', buildingPoint(p.building), { text: `+${price}`, color: '#efcd82' }); h.gold -= price; state.gold += price; payLedger(h, price); state.stocks[h.serviceProduct]--; state.counts.services++; state.counts.serviceIncome += price;
      if (dgLedger) { const S = dgLedger.svc, k = h.serviceProduct; S.qty[k] = (S.qty[k] || 0) + 1; S.gold[k] = (S.gold[k] || 0) + price; const by = S.by[h.id] ??= {}; by[k] = (by[k] || 0) + price; } }
    else state.counts.basicServices++;
    const current = p.need === 'hp' ? h.hp / h.maxHp * 100 : h[p.need];
    const restore = paid ? p.restore * (1 + (state.buildings[p.building] - 1) * 0.05) : 65;
    h.serviceGain = Math.max(0, Math.min(100, current + restore) - current) / h.serviceDuration;
    h.servicePaid = paid;
    effect('heal', h);
  }

  // 走速:職業(或流浪英雄自己的)速度 × 騎乘倍率(MOUNT_SPEED_MULT,只有騎著坐騎的獵人) × 狀態倍率
  const moveSpeed = u => {
    if (unitStopped(u) || unitRooted(u)) return 0;
    return (u.speed ?? CLASS[u.classId].speed) * (u.mount ? MOUNT_SPEED_MULT : 1) * unitSpeedMult(u);
  };
  function walk(h, dt) {
    if (state.time < (h.lockUntil ?? 0)) return;   // 出手後的短僵直:站著收招,不移動(不影響攻擊節奏)
    let available = moveSpeed(h) * dt * (h.status === '返村中' ? 1.2 : 1);
    // 沿路線點走直線(可斜走;路線本身是尋路檢查過的直線段)。
    // 2026-11-28:村外的直線路線不看地圖物件(尋路圖只有建築與村界),走到物件前就沿外框繞過去(propSlide),這一幀的步長用完就停。
    while (available > 1e-8 && h.route.length) {
      const target = h.route[0], remaining = distance(h, target);
      const s = Math.min(available, remaining), end = remaining <= available ? target : { x: h.x + (target.x - h.x) / remaining * s, z: h.z + (target.z - h.z) / remaining * s };
      const hb = remaining > 1e-9 ? propAlong(h, end) : null;
      if (hb) { const q = propSlide(h, hb, target.x - h.x, target.z - h.z, s, walkOk); if (q) { h.x = q.x; h.z = q.z; } available = 0; break; }
      if (remaining <= available) { h.x = target.x; h.z = target.z; h.route.shift(); available -= remaining; }
      else { h.x = end.x; h.z = end.z; available = 0; }
    }
  }
  // 繞物件時的落腳點:在陸地上、不在建築/柵欄裡、不撞物件(村外繞樹不會繞進村、村裡繞路燈不會繞進牆)
  const walkOk = q => walkable(q.x, q.z) && !rects.some(r => q.x > r.minX && q.x < r.maxX && q.z > r.minZ && q.z < r.maxZ) && !propHit(q.x, q.z);

  // ── 遠程風箏(KITE,pixel-data.js 有門檻說明):魔物近身就往遠離牠們的方向拉開距離,拉開後再出手。 ──
  // 只給 AI 控制的遠程職業(射程 ≥ 3)用;近戰職業直接返回 false(不寫任何欄位),手動操控在呼叫前就跳過了。
  // 回傳 true = 這一幀在後撤(呼叫者不要出手、狀態設成「後撤中」);false = 照常戰鬥。
  // 狀態欄位(都是暫態,不進存檔結構):kiting、kiteStart、kiteSeen、kiteDir、kiteReadyAt(下一次可以後撤的時間)。
  // 畫面:狀態不是「戰鬥中」→ 不播蓄力,照移動方向播 walk;停下來出手時攻擊方向由 atkX/atkZ 決定,會轉回目標。
  const isRanged = u => (CLASS[u.classId]?.range ?? 0) >= 3;
  const KITE_ANGLES = [0, 25, 50, 75, 100].map(a => a * Math.PI / 180);
  const kiteHeld = u => state.time < (u.lockUntil ?? 0) || state.time - (u.atkAt ?? -99) < KITE.afterShot || state.time - (u.skillAt ?? -99) < (SKILLS[u.classId]?.lock ?? 0);
  function endKite(u, rest) { u.kiting = false; u.kiteDir = null; u.kiteReadyAt = state.time + rest; return false; }
  function kiteStep(u, dt, regionId) {
    if (!isRanged(u)) return false;
    const t = state.time;
    if (u.kiting && t - (u.kiteSeen ?? -99) > 0.5) { u.kiting = false; u.kiteDir = null; }   // 中途去做別的事(換目標、回村)又回來:不接續舊的後撤
    if (!regionId) { if (u.kiting) endKite(u, 0); return false; }
    const exit = u.range * KITE.exit, threats = [];
    let near = Infinity, vx = 0, vz = 0;
    for (const e of state.enemies) {
      if (e.hp <= 0 || e.rewarded) continue;
      const d = distance(u, e); if (d >= exit) continue;
      threats.push(e); near = Math.min(near, d);
      const w = 1 / Math.max(0.25, d * d), l = Math.max(1e-6, d); vx += (u.x - e.x) / l * w; vz += (u.z - e.z) / l * w;   // 越近的魔物推得越用力
    }
    if (u.kiting) {
      const el = t - u.kiteStart;
      if ((near >= exit && el >= KITE.minTime) || el >= KITE.maxTime) return endKite(u, KITE.cooldown);
    } else {
      if (near >= u.range * KITE.enter || t < (u.kiteReadyAt ?? 0) || kiteHeld(u) || (u.attackTimer ?? 0) <= KITE.windup) return false;   // 蓄力中(快出手了)先打完這一下
      u.kiting = true; u.kiteStart = t; u.kiteDir = null;
    }
    u.kiteSeen = t;
    if (kiteHeld(u)) return true;   // 收招中:站著,不出手也不走
    const vl = Math.hypot(vx, vz);
    let bx, bz;
    if (vl > 1e-6) { bx = vx / vl; bz = vz / vl; } else if (u.kiteDir) { bx = u.kiteDir.x; bz = u.kiteDir.z; } else return endKite(u, KITE.cooldown);
    const step = moveSpeed(u) * dt, floor = Math.min(near, exit) - 1e-6;
    const minD = p => threats.reduce((m, e) => Math.min(m, distance(p, e)), Infinity);
    const ok = (dx, dz) => {
      const p = { x: u.x + dx * step, z: u.z + dz * step }, ahead = Math.max(step, KITE.look), q = { x: u.x + dx * ahead, z: u.z + dz * ahead };
      return regionContains(regionId, p.x, p.z) && regionContains(regionId, q.x, q.z) && !blocked(p) && !blocked(q) && lineClear(u, q) && minD(p) >= floor ? p : null;
    };
    // 方向(可斜走):先沿用上一幀的方向(還大致朝外就不換,走路方向才穩定),不行再從「正後方」往兩側每 25° 找,先試上一次偏的那一側。
    const prev = u.kiteDir, cands = [];
    if (prev && prev.x * bx + prev.z * bz > 0.5) cands.push([prev.x, prev.z]);
    const side = prev && (bx * prev.z - bz * prev.x) > 0 ? -1 : 1;
    for (const a of KITE_ANGLES) for (const s of a ? [side, -side] : [1]) { const c = Math.cos(a * s), sn = Math.sin(a * s); cands.push([bx * c - bz * sn, bx * sn + bz * c]); }
    for (const [dx, dz] of cands) {
      if (prev && dx * prev.x + dz * prev.z < -0.5) continue;   // 同一次後撤不急轉回頭(走速統一 2.7 後在區界邊會左右來回);只剩回頭路就原地打
      const p = ok(dx, dz); if (!p) continue;
      u.x = p.x; u.z = p.z; u.kiteDir = { x: dx, z: dz }; return true;
    }
    return endKite(u, KITE.stuckRest);   // 走投無路(牆角、區界、前後都有魔物):原地開打,2.5 秒內不再試
  }

  // 祭司補血對象:射程內、生命低於 below 的隊友,挑生命比例最低的;招募的獵人(含自己)優先,一個都沒有才看流浪英雄。
  // 在地下城／競技場裡的人不算(那邊有自己的戰鬥),倒下的也不算(要等復活)。
  function healTarget(h, sk) {
    const want = u => u.hp > 0 && u.hp < u.maxHp * (sk.below ?? 1) && u.task !== 'dungeon' && u.task !== 'arena' && distance(h, u) <= healReach(h);
    const lowest = list => list.filter(want).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] || null;
    return lowest(state.hunters) || lowest(state.wanderers || []);
  }
  // 2026-10-31 使用者:「牧師普A除了打怪也可以打自己人補血」——
  // 普攻(attackTimer 歸零那一下)如果射程內有受傷的隊友(含自己),就改成補血,沒有才打怪。
  // 補得比技能少(10% 上限生命 vs 技能 28%),所以補得勤但不會蓋掉技能。
  const BASIC_HEAL = 0.1, HEAL_REACH = 9;   // 治療射程:至少 9 格(比普攻 7.5 遠一點,補血不用貼身)
  const healReach = h => Math.max(h.range || 0, HEAL_REACH);
  // 有隊友受傷、但補不到時要往誰靠:24 格內傷得最重的那位(技能 90% 以下才列入)
  function woundedAllyNear(h, { max = 24, below = .9, huntersOnly = false } = {}) {
    const want = u => u && u !== h && u.hp > 0 && u.hp < u.maxHp * below && u.task !== 'dungeon' && u.task !== 'arena' && distance(h, u) <= max;
    const lowest = list => list.filter(want).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] || null;
    return lowest(state.hunters) || (huntersOnly ? null : lowest(state.wanderers || []));
  }
  function attackHealTarget(h, below = .98) {
    const want = u => u && u.hp > 0 && u.hp < u.maxHp * below && u.task !== 'dungeon' && u.task !== 'arena' && distance(h, u) <= healReach(h);
    const lowest = list => list.filter(want).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] || null;
    return lowest(state.hunters) || lowest(state.wanderers || []);
  }
  function basicHeal(h, ally) {
    const v = Math.max(2, Math.round(ally.maxHp * BASIC_HEAL * (1 + (h.healPct || 0))));
    ally.hp = Math.min(ally.maxHp, ally.hp + v);
    h.attackTimer = attackInterval(h); h.lockUntil = state.time + AI_ATTACK_LOCK;
    h.atkAt = state.time; h.atkX = ally.x; h.atkZ = ally.z;   // 讓出手動畫朝向隊友
    effect('dot', ally, { delay: .18, text: `+${v}`, color: '#9cf09a', healSfx: true });
    return v;
  }
  // ── 4 格技能冷卻 + 11 種異常狀態與增益系統 ──
  function ensureCds(h) {
    if (!Array.isArray(h.skillCds) || h.skillCds.length < 4) h.skillCds = [h.skillCd ?? 3, 4, 5, 8];
    if (h._skillCdShadow !== undefined && h.skillCd !== h._skillCdShadow) {
      h.skillCds[0] = Math.max(0, Number(h.skillCd) || 0);
      h._skillCdShadow = h.skillCds[0];
    }
    return h.skillCds;
  }
  function setSlotCd(h, slot, cd) {
    const cds = ensureCds(h), idx = clamp(slot | 0, 0, 3);
    cds[idx] = Math.max(0, cd);
    if (idx === 0) { h.skillCd = cds[0]; h._skillCdShadow = cds[0]; }
  }
  function tickSlotCds(h, dt) {
    const cds = ensureCds(h);
    for (let i = 0; i < 4; i++) if (cds[i] > 0) cds[i] = Math.max(0, cds[i] - dt);
    h.skillCd = cds[0]; h._skillCdShadow = cds[0];
  }

  // buff:{ val, left, at, prevented }。at = 這次「套上」的時刻(續上同一個還沒結束的 buff 也會更新 → 畫面再閃一下);
  // prevented = 聖盾這一段(從套上到結束,中途續上不歸零)實際擋掉的傷害總和。buffs 不存檔(serialize 會丟掉),舊存檔不受影響。
  function applyBuff(unit, key, val, dur) {
    if (!unit || !(dur > 0)) return;
    const b = (unit.buffs ||= {}), cur = b[key]?.left > 0 ? b[key] : null;
    b[key] = { val, left: Math.max(cur?.left || 0, dur), at: state.time, prevented: cur?.prevented || 0 };
  }
  function applyStatus(unit, statusId, dur, src = null, isBoss = false) {
    if (!unit || !(dur > 0)) return false;
    let id0 = statusId, def = STATUS_DEFS[id0];
    if (!def) return false;
    if (unit.statuses?.petrified && def.kind === 'cc') return false;
    let d = dur;
    if (isBoss) {
      if (def.bossFallback) { id0 = def.bossFallback; def = STATUS_DEFS[id0]; d = Math.max(1.2, d * 0.7); }
      else if (def.bossImmuneCd) {
        if ((unit._stunImmuneUntil ?? -99) > state.time) return false;
        d *= def.bossScale ?? 0.5;
        unit._stunImmuneUntil = state.time + def.bossImmuneCd;
      } else if (def.bossScale) {
        d *= def.bossScale;
      }
    }
    if (d <= 0.05) return false;
    const map = (unit.statuses ||= {}), cur = map[id0];
    map[id0] = {
      left: Math.max(cur?.left || 0, d),
      stacks: Math.min(def.maxStacks || 1, (cur?.stacks || 0) + 1),
      atk: Math.max(cur?.atk || 0, src?.attack || 0),
      srcId: src?.id || cur?.srcId || null,
      tick: cur?.tick || 0,
      stamp: cur ? (cur.stamp ?? state.time) : state.time,
    };
    return true;
  }
  function clearDebuffs(unit) {
    if (!unit?.statuses) return 0;
    let n = 0;
    for (const k of Object.keys(unit.statuses)) {
      if (STATUS_DEFS[k]?.kind !== 'buff') { delete unit.statuses[k]; n++; }
    }
    if (unit.buffs?.rooted) { delete unit.buffs.rooted; n++; }
    return n;
  }
  function hasDebuff(unit) {
    if (!unit) return false;
    if (unit.buffs?.rooted?.left > 0) return true;
    const st = unit.statuses; if (!st) return false;
    for (const k of Object.keys(st)) if (STATUS_DEFS[k]?.kind !== 'buff') return true;
    return false;
  }
  function unitStopped(u) {
    if (!u) return false;
    if (u.buffs?.timeStop?.left > 0) return true;
    const st = u.statuses; if (!st) return false;
    if (st.frozen || st.stunned || st.sleep) return true;
    if (st.charmed && u.type !== 'boss') return true;
    return false;
  }
  const unitRooted = u => !!(u?.buffs?.rooted?.left > 0);
  const unitSpeedMult = u => u?.statuses?.slowed ? (u.type === 'boss' ? 0.75 : 0.55) : 1;
  const unitAtkCdMult = u => u?.statuses?.slowed ? (u.type === 'boss' ? 1.12 : 1.25) : 1;
  const unitAtkMult = u => {
    let m = u?.buffs?.atkUp?.left > 0 ? (1 + (u.buffs.atkUp.val || 0)) : 1;
    const st = u?.statuses; if (!st) return m;
    if (st.cursed) m *= (u.type === 'boss' ? 0.88 : 0.8);
    if (st.charmed && u.type === 'boss') m *= 0.75;
    return m;
  };
  const unitDefMult = u => {
    const st = u?.statuses; if (!st) return 1;
    let m = 1;
    if (st.cursed) m *= (u.type === 'boss' ? 0.88 : 0.8);
    if (st.burning) m *= 0.9;
    return m;
  };
  // 2026-12-25 平衡共同解：敵人沒有 DEF，受 cursed/burning 降防(defMult<1)時轉為等比例易傷，讓破防詞條全模式生效。
  const unitVulnMult = u => {
    const dm = unitDefMult(u);
    return 1 + (u?.buffs?.vuln?.val || 0) + (dm < 1 ? (1 - dm) : 0);
  };
  // 2026-12-25 三模式統一混合防禦減傷：先扣 0.5×DEF，再乘 120/(120+DEF)（百分比減傷上限 60%），讓坦職在深層地下城與噩夢維持坦度。
  function rawDefMitigate(atkPower, def) {
    const d = Math.max(0, Number(def) || 0);
    const dr = Math.min(0.60, d / (d + 120));
    return Math.max(2, Math.round(Math.max(2, atkPower - d * 0.5) * (1 - dr)));
  }
  // 獵人／流浪英雄受到的減傷倍率(乘在「魔物攻擊 − 防禦」之後):聖盾 × 折射力場(只擋遠程) × 霸體。
  // withShield=false → 同一擊「沒有聖盾」時的倍率,用來算聖盾實際擋掉多少(mitigate)。
  const shieldMult = u => (u?.buffs?.shield?.left > 0 ? Math.max(0.2, 1 - (u.buffs.shield.val || 0)) : 1);
  const unitDrMult = (u, isRangedHit = false, withShield = true) => {
    let m = withShield ? shieldMult(u) : 1;
    if (isRangedHit && u?.buffs?.rangedDr?.left > 0) m *= Math.max(0.2, 1 - (u.buffs.rangedDr.val || 0));
    if (u?.statuses?.petrified) m *= 0.55;
    return m;
  };
  // 2026-11-23 聖盾祈禱「確實計算減免」:所有打到獵人／流浪英雄的傷害都走這裡(野外近戰/遠程 landHits、地下城、競技場、持續傷害)。
  //   dmg = 有聖盾的實際傷害;bare = 同一擊沒有聖盾時的傷害(其他減傷照算);prevented = bare − dmg = 聖盾擋掉的量。
  //   聖盾只乘一次(unitDrMult 內),呼叫端不要再自己乘 → 不會重複減免。純計算:扣血成功後再呼叫 recordShield 記帳。
  function mitigate(u, raw, isRangedHit = false) {
    const dr = clamp(u?.dmgRed || 0, -0.25, 0.35);
    const gearDr = 1 - dr;
    const dmg = Math.max(1, Math.round(raw * gearDr * unitDrMult(u, isRangedHit)));
    if (!(u?.buffs?.shield?.left > 0)) return { dmg, prevented: 0 };
    const bare = Math.max(1, Math.round(raw * gearDr * unitDrMult(u, isRangedHit, false)));
    return { dmg, prevented: Math.max(0, bare - dmg) };
  }
  // 把聖盾擋掉的量記在 buff 上,並在受擊者身上浮出「減免 N」(跟傷害數字同一套 damageText;不出音效、不震鏡頭)。
  function recordShield(u, prevented, { show = true, delay = 0 } = {}) {
    const sh = u?.buffs?.shield;
    if (!(prevented > 0) || !sh) return;
    sh.prevented = (sh.prevented || 0) + prevented;
    if (show) effect('block', u, { text: `減免 ${prevented}`, color: '#ffe08a', lift: 9, delay });
  }
  const unitMisses = u => !!(u?.statuses?.confused && random() < (u.type === 'boss' ? 0.2 : 0.4));
  function consumeWakeShatter(u, isHeavySkill = false) {
    if (!u?.statuses) return 1;
    if (u.statuses.sleep) { delete u.statuses.sleep; return 1.3; }
    if (u.statuses.frozen && isHeavySkill) return 1.2;
    return 1;
  }
  function tickBuffs(unit, dt) {
    if (!unit?.buffs) return;
    for (const k of Object.keys(unit.buffs)) {
      unit.buffs[k].left -= dt;
      if (unit.buffs[k].left <= 0) delete unit.buffs[k];
    }
  }
  function tickUnitStatuses(unit, dt, isEnemy = false, isDungeonFoe = false) {
    if (!unit || unit.hp <= 0) return;
    tickBuffs(unit, dt);
    const st = unit.statuses; if (!st) return;
    for (const k of Object.keys(st)) {
      const s = st[k], def = STATUS_DEFS[k];
      if (!def) { delete st[k]; continue; }
      s.left -= dt;
      if (def.kind === 'dot') {
        s.tick = (s.tick || 0) + dt;
        while (s.tick >= 1 && unit.hp > 0) {
          s.tick -= 1;
          let dmg = 1;
          if (k === 'bleeding') dmg = isEnemy ? Math.max(1, Math.round((s.atk || 10) * 0.28 * (s.stacks || 1))) : Math.max(1, Math.round(Math.min(unit.maxHp * 0.02, (s.atk || 6) * 0.14)));
          else if (k === 'burning') dmg = isEnemy ? Math.max(1, Math.round((s.atk || 10) * 0.32)) : Math.max(1, Math.round(unit.maxHp * 0.02));
          else if (k === 'poisoned') {
            if (isEnemy) dmg = Math.max(1, Math.min(Math.round((s.atk || 20) * 1.0), Math.round(unit.maxHp * (unit.type === 'boss' ? 0.012 : 0.025))));
            else dmg = Math.max(1, Math.round(unit.maxHp * 0.015));
          }
          // 2026-11-23:獵人身上的持續傷害(流血/灼燒/中毒)也吃聖盾與霸體減傷(以前完全不減);折射力場只擋遠程,這裡不算。
          let prevented = 0;
          if (!isEnemy) ({ dmg, prevented } = mitigate(unit, dmg, false));
          if (!isEnemy && state.difficulty === 0 && unit.hp - dmg <= 1) dmg = Math.max(0, unit.hp - 1);
          if (dmg > 0) {
            unit.hp = Math.max(0, unit.hp - dmg);
            if (prevented > 0) recordShield(unit, prevented, { show: !isDungeonFoe });
            if (!isDungeonFoe) effect('dot', unit, { value: dmg, color: def.color });
            if (unit.hp <= 0) {
              if (isEnemy && !isDungeonFoe && !unit.rewarded) {
                const src = state.hunters.find(q => q.id === s.srcId) || null;
                rewardEnemy(unit, src);
              } else if (!isEnemy) {
                // 2026-11-24:競技場／地下城裡被持續傷害打倒 = 跟一般被打倒一樣(模擬戰倒下／地下城倒下,由 endArena / endDungeon 收尾),
                //   不是真的死亡:不記死亡次數、不扣心情、不送復活聖所(以前走 died(),三樣都記了)
                if (unit.task === 'arena') { unit.status = '模擬對戰倒下'; unit.route = []; }
                else if (unit.task === 'dungeon') { unit.status = '地下城倒下'; unit.route = []; }
                else if (wandererOf(unit)) downWanderer(unit, { type: 'poison' });
                else died(unit, 'poison');
              }
            }
          }
        }
      }
      if (s.left <= 0) delete st[k];
    }
  }

  function bandContains(origin, dirX, dirZ, len, hw, pt) {
    const l = Math.hypot(dirX, dirZ) || 1, ux = dirX / l, uz = dirZ / l;
    const rx = pt.x - origin.x, rz = pt.z - origin.z;
    const along = rx * ux + rz * uz, across = -rx * uz + rz * ux;
    return along >= -0.3 && along <= len && Math.abs(across) <= hw;
  }
  function pushUnit(unit, vx, vz, dist) {
    if (!unit || unit.type === 'boss' || !(dist > 0)) return;
    const l = Math.hypot(vx, vz) || 1, ux = vx / l, uz = vz / l;
    const steps = 4, step = dist / steps;
    for (let i = 0; i < steps; i++) {
      const q = { x: unit.x + ux * step, z: unit.z + uz * step };
      if (blocked(q) || inVillage(q.x, q.z)) break;
      if (unit.regionId && !regionContains(unit.regionId, q.x, q.z)) break;
      unit.x = q.x; unit.z = q.z;
    }
  }
  function warpToward(h, target, maxDist) {
    if (!target) return;
    const d = distance(h, target);
    if (d <= 1.7) return;
    const travel = Math.min(maxDist, d - 1.25);
    if (travel <= 0.2) return;
    const ux = (target.x - h.x) / d, uz = (target.z - h.z) / d;
    const q = { x: h.x + ux * travel, z: h.z + uz * travel };
    if (!blocked(q) && !inVillage(q.x, q.z)) { h.x = q.x; h.z = q.z; }
  }

  // Effects anchored at the caster (vs anchored on the target ground).
  // All 12 melee swings + caster-centered rings/waves/projectiles match sprites.html's anchor:"caster".
  const CASTER_ANCHOR_FX = new Set([
    'melee/sword-slash-iso', 'melee/whirlwind-iso', 'melee/heavy-cleave-iso', 'melee/thrust-iso',
    'melee/claw-swipe-iso', 'melee/double-slash-iso', 'melee/uppercut-iso', 'melee/dagger-flurry-iso',
    'melee/spear-sweep-iso', 'melee/whip-crack-iso', 'melee/hammer-smash-iso', 'melee/scythe-reap-iso',
    'fire/fire-ring-iso', 'nature/quake-iso', 'holy/divine-shield-iso',
    'scifi/force-field-iso', 'nature/thorns-iso', 'nature/thorn-aegis-burst-iso', 'ice/ice-spikes-iso', 'ice/frost-nova-iso',
    'lightning/charge-up-iso', 'lightning/chain-lightning-iso', 'projectiles/magic-missile-iso',
    'arcane/arcane-missiles-iso', 'nature/leaf-storm-iso', 'nature/earth-spike-iso',
    'scifi/warp-iso', 'arcane/magic-circle-cast-iso', 'melee/holy-arc-iso', 'melee/iron-sweep-iso', 'melee/steel-arc-iso',
  ]);
  const IMPACT_FAMILY_FX = {
    blade: 'impacts/blade-hit-iso',
    nature: 'impacts/nature-hit-iso',
    shadow: 'impacts/void-hit-iso',
    arcane: 'impacts/void-hit-iso',
  };
  function woundFxFor(sk) {
    if (sk.impact === 'slash' || sk.impact === 'pierce' || sk.impact === 'heavy') return 'impacts/blade-hit-iso';
    if (sk.impact === 'leaf' || sk.impact === 'vine' || sk.impact === 'thorn' || sk.impact === 'acid' || sk.impact === 'spore' || sk.impact === 'toxic' || sk.impact === 'earth' || sk.impact === 'stone') return 'impacts/nature-hit-iso';
    return IMPACT_FAMILY_FX[sk.school] || 'impacts/hit-spark-iso';
  }

  function downedAllyNear(h, maxDist) {
    const ok = u => u && u !== h && u.hp <= 0 && u.task !== 'dungeon' && u.task !== 'arena' && distance(h, u) <= maxDist;
    return state.hunters.find(ok) || (state.wanderers || []).find(ok) || null;
  }
  function pickSupportSkill(h) {
    const cds = ensureCds(h), skills = unlockedSkills(h);
    // 1. Revive downed ally
    for (const sk of skills) {
      if (sk.kind !== 'revive' || cds[sk.slot] > 0) continue;
      const down = downedAllyNear(h, sk.radius || 4.5);
      if (down) return { sk, target: down };
    }
    // 2. Cleanse debuffed ally or group heal
    for (let i = skills.length - 1; i >= 0; i--) {
      const sk = skills[i];
      if (sk.kind !== 'allyHeal' || cds[sk.slot] > 0) continue;
      if (sk.cleanse) {
        const deb = state.hunters.find(u => u.hp > 0 && u.task !== 'dungeon' && u.task !== 'arena' && distance(h, u) <= healReach(h) && hasDebuff(u));
        if (deb) return { sk, target: deb };
      }
      const low = healTarget(h, sk);
      if (low) return { sk, target: low };
    }
    // 3. Fallback revive as big emergency group heal when ally < 55% HP
    for (const sk of skills) {
      if (sk.kind !== 'revive' || cds[sk.slot] > 0) continue;
      const critLow = healTarget(h, { below: 0.55 });
      if (critLow) return { sk, target: critLow };
    }
    return null;
  }
  function pickCombatSkill(h, target) {
    const cds = ensureCds(h), skills = unlockedSkills(h);
    const alive = state.enemies.filter(e => e.hp > 0 && !e.rewarded);
    const nearCount = alive.filter(e => distance(h, e) <= 3.6).length;
    // Priority: emergency self-defense / shield / nearEnemy rings -> highest unlocked ready damage slot (S4 -> S1)
    for (const sk of skills) {
      if (cds[sk.slot] > 0) continue;
      if (sk.kind === 'allyShield') {
        if (h.hp < h.maxHp * 0.88 || nearCount >= 1) return sk;
        continue;
      }
      if (sk.kind === 'selfBuff') {
        if (sk.trigger === 'nearEnemy' && nearCount === 0) continue;
        return sk;
      }
      if (sk.trigger === 'nearEnemy') {
        if (nearCount > 0) return sk;
        continue;
      }
    }
    for (let i = skills.length - 1; i >= 0; i--) {
      const sk = skills[i];
      if (cds[sk.slot] > 0) continue;
      if (sk.kind === 'allyHeal' || sk.kind === 'revive' || sk.kind === 'allyShield' || sk.kind === 'selfBuff') continue;
      if (sk.trigger === 'nearEnemy' && nearCount === 0) continue;
      return sk;
    }
    return null;
  }

  // 智慧瞄準:直線帶(band)挑貫穿最多敵人的方位、範圍/黑洞/時停(aoe/pull/timeStop)挑最密集聚落(首領優先,純計算不擲骰)
  // 前方扇形(弧光斬)判定:施放者為圓心、朝 (ax, az) ± arcDeg/2、半徑 sk.radius;貼身(< 0.6 格)或沒有方向的一律算進去。
  // castSkill 結算與 AI 瞄準(bestAimForSkill)共用,畫面上的弧就是判定的弧。
  function arcContains(h, ax, az, sk, e) {
    const d = distance(e, h); if (d > (sk.radius || 2.5)) return false; if (d < 0.6 || (ax === 0 && az === 0)) return true;
    let da = Math.atan2(e.z - h.z, e.x - h.x) - Math.atan2(az, ax); da = Math.atan2(Math.sin(da), Math.cos(da));
    return Math.abs(da) <= (sk.arcDeg || 150) * Math.PI / 360;
  }
  function bestAimForSkill(h, target, sk, alive) {
    if (!alive.length) return target;
    const maxR = Math.max(h.range || 1.75, 4.5) + 1.5;
    const cands = alive.filter(e => distance(h, e) <= maxR);
    if (cands.length <= 1) return target || cands[0];
    let best = target || cands[0], bestScore = -1;
    if (sk.kind === 'band') {
      const [bLen, bHw] = sk.band || [5.0, 1.1];
      for (const c of cands) {
        const dx = c.x - h.x, dz = c.z - h.z;
        let sc = 0;
        for (const e of alive) if (bandContains(h, dx, dz, bLen, bHw, e)) sc += e.type === 'boss' ? 2.5 : 1;
        if (c === target) sc += 0.05;
        if (sc > bestScore) { bestScore = sc; best = c; }
      }
      return best;
    }
    // 2026-11-24 弧光斬(arc):朝每一隻候選揮一次,算弧裡有幾隻(首領 2.5)→ 朝怪最密的方向揮
    if (sk.kind === 'arc') {
      for (const c of cands) {
        const dx = c.x - h.x, dz = c.z - h.z;
        let sc = 0;
        for (const e of alive) if (arcContains(h, dx, dz, sk, e)) sc += e.type === 'boss' ? 2.5 : 1;
        if (c === target) sc += 0.05;
        if (sc > bestScore) { bestScore = sc; best = c; }
      }
      return best;
    }
    if (sk.kind === 'aoe' || sk.kind === 'pull' || sk.kind === 'timeStop') {
      const r = sk.radius || 2.5;
      for (const c of cands) {
        let sc = 0;
        for (const e of alive) if (distance(e, c) <= r) sc += e.type === 'boss' ? 2.5 : 1;
        if (c === target) sc += 0.05;
        if (sc > bestScore) { bestScore = sc; best = c; }
      }
      return best;
    }
    return target;
  }

  // 招牌技能與 14 流派 4 招技能結算:結算當下扣血(跟普攻一樣),畫面以 livefx / 舊 iso 表同步演出。
  function castSkill(h, target, sk, opts = {}) {
    if (!sk) return false;
    const t = state.time, release = sk.release ?? .25, slot = sk.slot ?? 0;
    const cd = skillSlotCd(h, sk);
    setSlotCd(h, slot, cd);
    h.attackTimer = (sk.lock ?? .7) + .4; h.skillAt = t; h.skillName = sk.name;
    let chosenTarget = target;
    if (!opts.empty && opts.ai !== false && (sk.kind === 'band' || sk.kind === 'arc' || sk.kind === 'aoe' || sk.kind === 'pull' || sk.kind === 'timeStop')) {
      const alive0 = state.enemies.filter(e => e.hp > 0 && !e.rewarded);
      chosenTarget = bestAimForSkill(h, target, sk, alive0) || target;
    }
    const aimPt = chosenTarget || { x: h.x + 1, z: h.z };
    target = chosenTarget;
    h.atkX = aimPt.x; h.atkZ = aimPt.z;
    state.counts.skills = (state.counts.skills || 0) + 1;
    const nameColor = SCHOOL_COLORS[sk.school] || '#bdf4ff';
    effect('skillName', h, { text: sk.name, color: nameColor });

    // 詠唱法陣(livefx):讓魔法陣完整跑到 1.52s FLASH 峰值再於 2.6s 淡出
    if (sk.castCircle) {
      effect('livefx', h, { fxId: 'arcane/magic-circle-cast-iso', school: sk.school, sourceX: h.x, sourceZ: h.z, tx: aimPt.x, tz: aimPt.z, casterId: h.id, casterAnchored: true, delay: 0, life: 2.6, value: 0 });
    }

    // 刺客瞬移(warp):先算出實際落點再發射 warp-iso (傳入真實 to 落點與角色剪影)
    if (sk.warp) {
      const fromX = h.x, fromZ = h.z;
      if (!opts.empty && target && target.hp > 0) warpToward(h, target, sk.warp);
      const landX = (!opts.empty && target && target.hp > 0) ? h.x : aimPt.x;
      const landZ = (!opts.empty && target && target.hp > 0) ? h.z : aimPt.z;
      if (sk.warpFxId) {
        effect('livefx', { x: fromX, z: fromZ }, { fxId: sk.warpFxId, school: sk.school, sourceX: fromX, sourceZ: fromZ, tx: landX, tz: landZ, casterId: h.id, actorId: h.id, casterAnchored: true, delay: 0, value: 0 });
      }
    }

    // ── 1. 治療 / 淨化 (allyHeal) ──
    if (sk.kind === 'allyHeal') {
      h.lockUntil = t + (sk.lock ?? .7);
      const center = target || h, rad = sk.radius || 3.4, healMult = 1 + (h.healPct || 0);
      const mainAmt = Math.max(2, Math.round(center.maxHp * (sk.heal || .24) * healMult));
      let healedAllies = [center];
      if (sk.singleTarget) {
        center.hp = Math.min(center.maxHp, center.hp + mainAmt);
        if (sk.teamAtkBonus && sk.teamAtkDur) applyBuff(center, 'atkUp', sk.teamAtkBonus, sk.teamAtkDur);
      } else {
        const allies = [...state.hunters, ...(state.wanderers || [])].filter(u => u.hp > 0 && u.task !== 'dungeon' && u.task !== 'arena' && distance(u, center) <= rad);
        if (center.hp > 0 && !allies.includes(center)) allies.unshift(center);
        healedAllies = allies;
        for (const u of allies) {
          const ratio = u === center ? (sk.heal || .2) : (sk.heal || .2) * 0.7;
          const v = Math.max(2, Math.round(u.maxHp * ratio * healMult));
          u.hp = Math.min(u.maxHp, u.hp + v);
          if (sk.cleanse) clearDebuffs(u);
          if (sk.teamAtkBonus && sk.teamAtkDur) applyBuff(u, 'atkUp', sk.teamAtkBonus, sk.teamAtkDur);
          if (u !== center) effect('dot', u, { delay: release, text: `+${v}`, color: '#9cf09a' });
        }
      }
      const healTargets = healedAllies.map(u => ({ x: u.x, z: u.z, h: 28 }));
      effect('livefx', center, { fxId: sk.fxId, school: sk.school, sourceX: h.x, sourceZ: h.z, tx: center.x, tz: center.z, targets: healTargets, casterId: h.id, actorId: center.id, delay: 0, text: `+${mainAmt}`, color: '#9cf09a', healSfx: true, value: 0 });
      return true;
    }

    // ── 2. 戰場復活 / 全隊大補 (revive) ──
    if (sk.kind === 'revive') {
      h.lockUntil = t + (sk.lock ?? .95);
      const down = (target && target.hp <= 0) ? target : downedAllyNear(h, sk.radius || 4.5);
      if (down) {
        down.hp = Math.max(1, Math.round(down.maxHp * (sk.reviveHp || 0.5)));
        down.reviveTimer = 0; down.task = null; down.status = '待命'; down.route = [];
        clearDebuffs(down);
        effect('livefx', down, { fxId: sk.fxId, school: sk.school, sourceX: h.x, sourceZ: h.z, tx: down.x, tz: down.z, casterId: h.id, actorId: down.id, delay: 0, text: `復活 +${down.hp}`, color: '#9cf09a', healSfx: true, value: 0 });
        log(`${h.name} 施展${sk.name}，當場復活了 ${down.name}！`, 'success');
        return true;
      }
      const center = target && target.hp > 0 ? target : h;
      const allies = [...state.hunters, ...(state.wanderers || [])].filter(u => u.hp > 0 && u.task !== 'dungeon' && u.task !== 'arena' && distance(u, center) <= (sk.radius || 4.5));
      if (!allies.includes(h)) allies.unshift(h);
      for (const u of allies) {
        const v = Math.max(2, Math.round(u.maxHp * (sk.heal || .35) * (1 + (h.healPct || 0))));
        u.hp = Math.min(u.maxHp, u.hp + v);
        if (sk.cleanse) clearDebuffs(u);
        effect('dot', u, { delay: release, text: `+${v}`, color: '#9cf09a' });
      }
      effect('livefx', center, { fxId: sk.fxId, school: sk.school, sourceX: h.x, sourceZ: h.z, tx: center.x, tz: center.z, casterId: h.id, actorId: center.id, delay: 0, healSfx: true, value: 0 });
      return true;
    }

    // ── 3. 自補 + 群盾 (allyShield / heal) ──
    if (sk.kind === 'allyShield' || sk.kind === 'heal') {
      const v = Math.max(2, Math.round(h.maxHp * (sk.heal || .22)));
      h.hp = Math.min(h.maxHp, h.hp + v);
      let shielded = [h];
      if (sk.shieldDr && sk.shieldDur) {
        const allies = [...state.hunters, ...(state.wanderers || [])].filter(u => u.hp > 0 && u.task !== 'dungeon' && u.task !== 'arena' && distance(u, h) <= (sk.radius || 4.0));
        if (!allies.includes(h)) allies.unshift(h);
        shielded = allies;
        const shVal = Math.min(0.6, sk.shieldDr + (h.shieldBonus || 0));
        for (const u of allies) applyBuff(u, 'shield', shVal, sk.shieldDur);
      }
      // 2026-11-23 聖盾跟著人走:光罩不再在施放點播一次就留在原地 —— 畫面端(pixel-world syncLiveFx)依每位單位身上的
      //   buffs.shield 掛一個跟隨光罩,聖盾到期或倒下就破掉。這裡的 livefx 只帶回血數字與音效(followBuff → 畫面不另外生一個)。
      effect('livefx', h, { fxId: sk.fxId, followBuff: 'shield', school: sk.school, sourceX: h.x, sourceZ: h.z, tx: h.x, tz: h.z, casterId: h.id, actorId: h.id, casterAnchored: true, delay: 0, text: `+${v}`, color: '#9cf09a', healSfx: true, value: 0, shielded: shielded.map(u => u.id) });
      return true;
    }

    // ── 4. 自身增益 (selfBuff: 折射力場 / 超載蓄電) ──
    if (sk.kind === 'selfBuff') {
      if (sk.rangedDr && sk.buffDur) applyBuff(h, 'rangedDr', sk.rangedDr, sk.buffDur);
      if (sk.chargeBonus && sk.buffDur) applyBuff(h, 'charge', sk.chargeBonus, sk.buffDur);
      let from = null;
      if (sk.fxId === 'scifi/force-field-iso') {
        const nearE = state.enemies.filter(e => e.hp > 0 && !e.rewarded).sort((a, b) => distance(h, a) - distance(h, b)).slice(0, 3);
        if (nearE.length) from = nearE.map(e => Math.atan2((e.x - h.x) + (e.z - h.z), (e.x - h.x) - (e.z - h.z)));
      }
      effect('livefx', h, { fxId: sk.fxId, school: sk.school, sourceX: h.x, sourceZ: h.z, tx: aimPt.x, tz: aimPt.z, from, casterId: h.id, actorId: h.id, casterAnchored: true, delay: 0, life: sk.buffDur || 4, value: 0 });
      return true;
    }

    // ── 5. 傷害 / 控場技能 ──
    const tired = (h.satiety < 15 || h.stamina < 15) ? 0.6 : 1;
    let chargeMult = 1, forceCrit = false;
    if (h.buffs?.charge?.left > 0) { chargeMult = 1 + (h.buffs.charge.val || 0.5); forceCrit = true; delete h.buffs.charge; }
    const base = Math.max(1, Math.round(h.attack * tired * unitAtkMult(h) * chargeMult));
    let mult = skillSlotMult(h, sk);
    if (sk.lowHpScale) {
      const missingPct = Math.max(0, 1 - h.hp / Math.max(1, h.maxHp));
      mult *= (1 + missingPct * sk.lowHpScale);
    }
    let useFxId = sk.fxId;
    if (sk.nukeChance && sk.nukeFxId && (h.rebirths || 0) >= 1 && random() < sk.nukeChance) {
      useFxId = sk.nukeFxId;
      mult *= 1.25;
    }

    const alive = opts.empty ? [] : state.enemies.filter(e => e.hp > 0 && !e.rewarded);
    let hitList = [];
    if (!opts.empty) {
      if (sk.kind === 'selfAoe') {
        hitList = alive.filter(e => distance(e, h) <= (sk.radius || 3.0));
      } else if (sk.kind === 'arc') {
        // 前方扇形(弧光斬):施放者為圓心、朝瞄準點 ± arcDeg/2;貼身(< 0.6 格)的一律算進去
        const ax = aimPt.x - h.x, az = aimPt.z - h.z;
        hitList = alive.filter(e => arcContains(h, ax, az, sk, e));
      } else if (sk.kind === 'band') {
        const [bLen, bHw] = sk.band || [5.0, 1.1];
        const dx = aimPt.x - h.x, dz = aimPt.z - h.z;
        hitList = alive.filter(e => bandContains(h, dx, dz, bLen, bHw, e));
      } else if (sk.kind === 'chain') {
        const maxT = sk.targets || 5, maxR = sk.radius || 5.5;
        if (target && target.hp > 0) hitList.push(target);
        let cur = target || h;
        while (hitList.length < maxT) {
          const next = alive.filter(e => !hitList.includes(e) && distance(cur, e) <= maxR).sort((a, b) => distance(cur, a) - distance(cur, b))[0];
          if (!next) break;
          hitList.push(next); cur = next;
        }
      } else if (sk.kind === 'multi') {
        const maxR = Math.max(h.range + 1, sk.radius || 4);
        hitList = alive.filter(e => distance(h, e) <= maxR).sort((a, b) => distance(h, a) - distance(h, b)).slice(0, sk.targets || 3);
      } else if (sk.kind === 'aoe' || sk.kind === 'pull' || sk.kind === 'timeStop') {
        hitList = alive.filter(e => distance(e, aimPt) <= (sk.radius || 2.5));
      } else if (target && target.hp > 0) {
        hitList = [target];
      }
      if (target && target.hp > 0 && !hitList.includes(target) && sk.kind !== 'selfAoe' && sk.kind !== 'band' && sk.kind !== 'arc') hitList.unshift(target);
    }

    // 疾風箭雨:維持三支風箭判定 (state.shots) + 實時 CQ 落葉疾風 (livefx)
    if (sk.galeShots) {
      galeVolley(h, hitList, aimPt, { ...sk, mult }, base);
      effect('livefx', h, { fxId: sk.fxId, school: sk.school, sourceX: h.x, sourceZ: h.z, tx: aimPt.x, tz: aimPt.z, casterId: h.id, actorId: h.id, casterAnchored: true, delay: 0, life: 1.5, value: 0 });
      return true;
    }

    // 自身附帶霸體 / 荊棘反傷 / 團隊加速；嘲諷吸怪改在技能命中點 (t + delay) 才生效，避免動畫還沒落下怪就先閃受擊
    if (sk.selfStatus && sk.selfStatusDur) applyStatus(h, sk.selfStatus, sk.selfStatusDur, h, false);
    if (sk.thornsPct && sk.thornsDur) applyBuff(h, 'thorns', sk.thornsPct, sk.thornsDur);
    if (sk.teamHaste && sk.teamHasteDur) {
      const allies = [...state.hunters, ...(state.wanderers || [])].filter(u => u.hp > 0 && u.task !== 'dungeon' && u.task !== 'arena' && distance(u, h) <= 6);
      if (!allies.includes(h)) allies.unshift(h);
      for (const u of allies) applyBuff(u, 'haste', sk.teamHaste, sk.teamHasteDur);
    }

    // 主視覺特效 (全部走實時 CQ livefx)
    // anchor:'target' = 技能自己指定落在瞄準點(審判巨錘:錘頭真的砸在目標身上,傷害/暈眩/嘲諷圓心 = 同一個 aimPt)
    const isCasterAnchored = sk.anchor === 'target' ? false : CASTER_ANCHOR_FX.has(useFxId);
    const fxAnchor = isCasterAnchored ? h : aimPt;
    const needsTargets = (sk.kind === 'chain' || sk.id === 'arcane_missiles' || sk.id === 'magic_missile');
    const fxTargets = needsTargets
      ? (hitList.length ? hitList.map(e => ({ x: e.x, z: e.z, h: 18 })) : [{ x: aimPt.x, z: aimPt.z, h: 18 }])
      : null;
    effect('livefx', fxAnchor, {
      fxId: useFxId, school: sk.school, sourceX: h.x, sourceZ: h.z, tx: aimPt.x, tz: aimPt.z,
      targets: fxTargets, spread: sk.targets || undefined, casterId: h.id, actorId: isCasterAnchored ? h.id : (target?.id || null),
      casterAnchored: isCasterAnchored, delay: 0, finisher: !!sk.finisher, noShake: true, value: 0,
      ...(sk.fxReach ? { reachWorld: sk.radius } : {}),
      ...(sk.arcDeg ? { arcDeg: sk.arcDeg } : {}),   // 震波半徑 = 技能判定半徑(畫面換算成特效像素,見 pixel-world spawnLiveEffect)
    });
    if (sk.secondaryFxId) {
      const secCaster = CASTER_ANCHOR_FX.has(sk.secondaryFxId);
      const secAnchor = secCaster ? h : aimPt;
      effect('livefx', secAnchor, { fxId: sk.secondaryFxId, school: sk.school, sourceX: h.x, sourceZ: h.z, tx: aimPt.x, tz: aimPt.z, casterId: h.id, actorId: secCaster ? h.id : (target?.id || null), casterAnchored: secCaster, delay: Math.min(0.22, sk.delay ?? 0.12), value: 0 });
    }
    if (sk.impactFeel) impactFeel(sk.impactFeel, sk.delay ?? release);   // 砸地那一刻的震動＋停格(震地掃)
    if (sk.finisher && sk.beat) {
      effect('livefx', aimPt, { fxId: 'impacts/finisher-crash-iso', school: sk.school, sourceX: h.x, sourceZ: h.z, tx: aimPt.x, tz: aimPt.z, delay: sk.delay ?? 0.24, beat: sk.beat, finisher: true, noShake: true, value: 0, ...(sk.beatScale ? { fxScale: sk.beatScale } : {}) });
    }

    // 2026-12-07 怪物受傷／死亡／擊退／控場一律延遲到動畫命中時刻 (t + delay) 才結算，不再施放當下先扣血
    const delay = Math.max(0, sk.delay ?? release);
    const castRef = {
      casterId: h.id,
      selfHealed: false,
      refunded: false,
      selfHealPct: sk.selfHealPct || 0,
      allyLifesteal: sk.allyLifesteal || 0,
      lifestealDmg: 0,
      killsReset: sk.killsReset || 0,
    };
    const aimCopy = { x: aimPt.x, z: aimPt.z };
    if (sk.tauntRadius && !opts.empty) {
      const tauntIds = alive.filter(e => distance(e, aimPt) <= sk.tauntRadius).map(e => e.id);
      if (tauntIds.length) {
        pendingEnemyHits.push({
          kind: 'taunt', at: t + delay, attackerId: h.id, tauntIds,
        });
      }
    }
    hitList.forEach((e, idx) => {
      pendingEnemyHits.push({
        kind: 'skill',
        enemyId: e.id,
        attackerId: h.id,
        at: t + delay,
        fromX: h.x,
        fromZ: h.z,
        aimPt: aimCopy,
        idx,
        base,
        mult,
        forceCrit,
        sk,
        woundFxId: idx < 2 ? woundFxFor(sk) : null,
        castRef,
      });
    });
    return true;
  }
  // 疾風箭雨的箭:每個目標一支,不足 3 支就補「側邊箭」(瞄主目標兩側 GALE.side 格,通常落空;真的碰到別的魔物照樣算)。
  // 箭先掛在 state.shots 裡等 wait(放出格 release + 每支錯開 stagger),到點才從弓手「當下」位置瞄準目標「當下」位置射出(launchShot)。
  // 每支箭只打一隻(once)、可以打王(boss),傷害 base × mult;命中/落空記在 state.lastGale(驗收用)。不存檔(讀檔時 shots 清空)。
  const GALE = { speed: 20, radius: .8, overshoot: 1.2, side: 1.8, stagger: .06, drop: 58 };
  let galeSeq = 0;
  function galeVolley(h, targets, aimAt, sk, base) {
    const release = sk.release ?? .25, dmg = Math.max(1, Math.round(base * sk.mult)), volley = ++galeSeq;
    const anchor = targets.includes(aimAt) ? aimAt : targets[0] || null;   // 側邊箭以主目標為中心;空放(沒有目標)則以 aimAt 點為中心,先補一支正中的
    const sides = targets.length ? [GALE.side, -GALE.side] : [0, GALE.side, -GALE.side];
    const plan = targets.map(e => ({ e, side: 0 }));
    for (let k = 0; plan.length < 3; k++) plan.push({ e: anchor, side: sides[k] ?? sides[k % 2] * 1.6 });
    plan.forEach(({ e, side }, i) => {
      const s = { x: h.x, z: h.z, dx: 1, dz: 0, left: 1, range0: 1, span: 1, ownerId: h.id, cls: h.classId, dmg, crit: true, skill: true, hit: [], kind: 'arrow', speed: GALE.speed,
        radius: GALE.radius, big: true, once: true, boss: true, drop: GALE.drop, fx: 'gale', volley, targetId: e?.id ?? null, aimX: e ? e.x : aimAt.x, aimZ: e ? e.z : aimAt.z, side,
        wait: release + i * GALE.stagger, ghost: side !== 0 };
      (state.shots ??= []).push(s);
    });
    state.lastGale = { id: volley, n: targets.length, ghost: Math.max(0, 3 - targets.length), arrows: plan.length, hits: 0, misses: 0, t: +state.time.toFixed(2) };
  }
  // 等待中的箭放出:起點 = 射手現在的位置(施法到放出之間 AI 可能已後撤),方向 = 目標現在的位置(+ 側邊偏移)
  function launchShot(s) {
    const owner = state.hunters.find(q => q.id === s.ownerId);
    if (owner && owner.hp > 0 && owner.task !== 'dungeon' && owner.task !== 'arena') { s.x = owner.x; s.z = owner.z; }
    const tgt = s.targetId != null ? state.enemies.find(e => e.id === s.targetId && e.hp > 0 && !e.rewarded) : null;
    const bx = tgt ? tgt.x : s.aimX, bz = tgt ? tgt.z : s.aimZ;
    let ux = bx - s.x, uz = bz - s.z; const l0 = Math.hypot(ux, uz);
    if (l0 > 1e-6) { ux /= l0; uz /= l0; } else { ux = 1; uz = 0; }
    const ax = bx - uz * (s.side || 0), az = bz + ux * (s.side || 0);
    let dx = ax - s.x, dz = az - s.z; const l = Math.hypot(dx, dz);
    if (l > 1e-6) { dx /= l; dz /= l; } else { dx = ux; dz = uz; }
    s.dx = dx; s.dz = dz; s.span = Math.max(.5, l); s.left = s.range0 = l + GALE.overshoot;
  }

  const wandererOf = who => (state.wanderers || []).includes(who);
  // 流浪英雄被魔物打倒:沒有復活聖所接引,倒在野外喘一下,幾秒後自己站起來(身上的東西留著)。
  const ENEMY_NAME = { boss: '森林領主',
    sprout: '花芽妖', ram: '捲角羊', mole: '鼴鼠', shroom: '蕈菇怪', boar: '野豬', vine: '藤鞭怪',
    wolfman: '灰毛狼人', moss: '苔蘚巨魔', snowhare: '雪兔', yeti: '霜雪怪', snowman: '雪人哨兵', icebeetle: '冰甲蟲',
    kobold: '礦穴地精', boulder: '岩塊怪', goat: '鐵角羊', mummy: '木乃伊', cactus: '仙人掌怪', scorpion: '沙蠍',
    floraspirit: '花妖精', birchling: '白樺樹精', stag: '白樺雄鹿' };
  function downWanderer(w, by) {
    w.hp = 0; w.reviveTimer = 9; w.task = null; w.route = []; w.targetId = null; w.status = '倒下'; w.buffs = {};
    w.mood = Math.max(0, w.mood - 10); state.wanderDowns = (state.wanderDowns || 0) + 1;
    effect('warning', w);
    log(`流浪英雄 ${w.name} 被${ENEMY_NAME[by?.type] || '魔物'}打倒，在野外倒地不起。`, 'warning');
  }
  // 最近倒下的紀錄(難度面板用):不進存檔,重開遊戲就清空;切換難度也清空,才看得出「這個難度」的風險
  const DOWN_WINDOW = 240;   // 最近 240 遊戲秒(1× = 4 分鐘;2026-11-26 以前叫「一個遊戲日」)
  const recentDowns = [];
  function died(h, by) {
    h.hp = 0; h.reviveTimer = 8; h.status = '復活中'; h.targetId = null; h.route = []; h.mount = null;   // 倒地自動下坐騎
    h.buffs = {};   // 2026-11-23:倒下就失去聖盾/荊棘等增益(以前 buff 停在倒下那一刻,復活後還在)
    if (h.task !== 'dungeon' && h.task !== 'arena') h.task = 'revive';
    h.mood = Math.max(0, h.mood - 12); effect('warning', h);
    state.counts.deaths++;
    const place = regionAt(h.x, h.z)?.name, foe = ENEMY_NAME[by];
    recentDowns.push({ at: state.time, place, foe }); if (recentDowns.length > 60) recentDowns.shift();
    log(`${h.name} ${place ? `在${place}` : ''}${foe ? `被${foe}打倒` : '倒下了'}，送回復活聖所。`, 'warning');
  }

  function revive(h) {
    Object.assign(h, door('sanctuary')); h.hp = Math.round(h.maxHp * 0.65); h.reviveTimer = 0; h.task = null; h.satiety = Math.max(h.satiety, 45); h.stamina = Math.max(h.stamina, 45);
    effect('heal', h); returnToTown(h, 'revive');
  }

  // 各生態區出怪:每區 3 隻新怪(小/中/大)＋ 1 隻舊怪保留(權重用重複項調整)。生命＝難度 mult × 該區 risk,攻擊＝難度 atk × 該區 risk。
  // 每區只有 3 種(小/中/大),權重 3:3:2 —— 舊的 slime/wolf/golem 不再出現。
  const REGION_MIX={meadow:['sprout','sprout','sprout','ram','ram','ram','mole','mole'],forest:['shroom','shroom','shroom','boar','boar','boar','vine','vine'],
    taiga:['snowhare','snowhare','snowhare','wolfman','wolfman','wolfman','moss','moss'],snow:['icebeetle','icebeetle','icebeetle','snowman','snowman','snowman','yeti','yeti'],
    mountain:['kobold','kobold','kobold','goat','goat','goat','boulder','boulder'],desert:['cactus','cactus','cactus','scorpion','scorpion','scorpion','mummy','mummy'],
    birch:['floraspirit','floraspirit','floraspirit','stag','stag','stag','birchling','birchling']};
  const mixOf = id => REGION_MIX[id] || REGION_MIX.meadow;
  // 每區「打一隻魔物平均掉多少」(照出怪權重),每樣材料再除以全圖最高的那區 → 0–1 的產量占比(村莊缺料偏好用,見 needBonus)。
  const REGION_SUPPLY = (() => {
    const per = {}, top = {};
    for (const [rid, mix] of Object.entries(REGION_MIX)) {
      const sum = {}; for (const t of mix) for (const [k, v] of Object.entries(ENEMIES[t]?.drops || {})) sum[k] = (sum[k] || 0) + v / mix.length;
      per[rid] = sum; for (const [k, v] of Object.entries(sum)) top[k] = Math.max(top[k] || 0, v);
    }
    return Object.fromEntries(Object.entries(per).map(([rid, sum]) => [rid, Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / top[k]]))]));
  })();
  // 進區前先把該區會出現的魔物 sheet 叫回來(像素世界是「用到才載」,26 種全載會吃掉 280 MB)。
  const preloadMix = mix => { try { globalThis.__mistvalePreloadMonsters?.(mix); } catch { } };
  function spawn(type, position = null, regionId = null) {
    const region = REGIONS.find(r => r.id === (regionId || (position && regionAt(position.x, position.z).id) || state.region)) || REGIONS[1];
    // 出生點在整個狩獵區裡「均勻」取(area-uniform 取樣),只有跟其他魔物疊在一起(<1.8)才重抽,
    // 所以魔物會散在整區,而不是全擠在某一側或繞著中心。
    let proposed = position;
    if (!proposed) {
      const alive = state.enemies.filter(e => e.hp > 0);
      // 抽幾個候選點,挑「離其他魔物最遠」的那一個:比純隨機更均勻(不會兩三隻擠在同一角),
      // 整個地形都分得到魔物。找到夠空的點就提早收工。
      let best = null, bestD = -1;
      for (let i = 0; i < 6; i++) {
        const c = randomRegionPoint(region.id, random, undefined, openSpot);
        let d = 1e9;
        for (const e of alive) d = Math.min(d, Math.hypot(e.x - c.x, e.z - c.z));
        if (d > bestD) { bestD = d; best = c; }
        if (d > 7) break;
      }
      proposed = best;
    }
    const p = safePoint(proposed), data = ENEMIES[type], multiplier = DIFFICULTIES[state.difficulty].mult * (region.risk || 1);
    const e = { id: id('e'), type, x: p.x, z: p.z, hp: Math.round(data.hp * multiplier), maxHp: Math.round(data.hp * multiplier), attack: scaledFoeAttack(data.attack, region.risk || 1), attackTimer: 0.6 + random(), age: 0 };
    const center = regionCenter(region.id) || proposed;
    e.regionId = region.id; e.homeX = center.x; e.homeZ = center.z; state.enemies.push(e); return e;
  }

  function rewardEnemy(enemy, hunter) {
    if (enemy.rewarded) return;
    enemy.rewarded = true; enemy.hp = 0; state.totalKills++; state.kills = state.totalKills;
    noteMonsterCodex(enemy.type);   // T126:圖鑑擊殺紀錄 + 2026-12 里程碑獎勵
    const data = ENEMIES[enemy.type], multiplier = DIFFICULTIES[state.difficulty].mult;
    // 2026-11-18 生態區危險度:魔物生命與攻擊本來就乘 region.risk,金幣與經驗原本沒跟上(山麓每點生命的金幣只有草原的一半)→ 金幣、經驗也乘危險度;掉落材料只有首領乘
    const zoneRk = bossRiskOf(enemy.regionId), bossRk = enemy.type === 'boss' ? zoneRk : 1, bossGems = Math.round(5 * bossRk);
    const diffReward = Math.pow(multiplier, 0.75);
    const goldBuff = 1 + (hunter?.goldPct || 0) + (villageBuffVal('gold')?.val || 0);
    const xpBuff = 1 + (villageBuffVal('xp')?.val || 0);
    const gold = Math.round(data.gold * diffReward * zoneRk * goldBuff); hunter.gold += gold; state.counts.hunterGold = (state.counts.hunterGold || 0) + gold;   // 離線戰報分開記「你的獵人」與流浪英雄
    for (const [key, amount] of Object.entries(data.drops)) { const n = Math.round(dropAmount(amount) * bossRk * (villageBuffVal('gold') ? (1 + villageBuffVal('gold').val) : 1)); hunter.inventory[key] += n; ledgerGot(hunter, key, n); }
    effect('death', enemy, { enemyType: enemy.type, flipHint: (enemy.hitFromX ?? enemy.x) - (enemy.hitFromZ ?? enemy.z) < enemy.x - enemy.z });  // 打的人在左邊 → 翻面朝左(面向打倒牠的人)
    effect('loot', enemy, { text: `+${gold}`, color: '#efcd82', delay: 0.35 });
    for (const h of state.hunters) if (h.hp > 0 && h.task !== 'dungeon' && h.task !== 'arena' && (distance(h, enemy) < XP_SHARE_RANGE || h === hunter)) gainXp(h, Math.round(data.xp * diffReward * zoneRk * FIELD_XP * xpBuff * (1 + (h.xpPct || 0))));
    if (enemy.type === 'boss') {
      state.bossKills++; state.gems += bossGems; Object.assign(state.expedition, { active: false, bossHp: 0, cooldown: 55, elapsed: 0 });
      const bossGear = rollGearDrop('boss'); if (bossGear) grantGear(bossGear, '森林領主的寶箱', undefined, true, rollAffixDet(0.55, state.bossKills * 131 + 7));
      // 2026-12-25 首領額外掉落：必掉秘寶箱（高難度有機會掉深淵傳說箱／神話星域箱）＋ 隨機戰術道具
      const salt = state.bossKills * 997 + state.totalKills * 31;
      const highTierBoss = state.difficulty >= 2 || zoneRk >= 2.2;
      if (state.difficulty >= 3 && detHash01(salt + 1) < 0.25) grantItem('mythic_chest', 1, '首領戰利品');
      else if (highTierBoss && detHash01(salt + 3) < 0.40) grantItem('abyss_chest', 1, '首領戰利品');
      else grantItem('relic_chest', 1, '首領戰利品');
      const bossDropItems = ['atk_elixir', 'def_tonic', 'swift_brew', 'gold_charm', 'xp_scroll', 'reforge_stone', 'whetstone', 'star_stone', 'suffix_scroll'];
      grantItem(bossDropItems[Math.floor(detHash01(salt + 11) * bossDropItems.length)], 1);
      log(`森林領主已被擊敗！村莊獲得 ${bossGems} 顆星晶與秘寶箱，獵人帶回稀有戰利品。`, 'success'); effect('victory', enemy);
    } else {
      const wildGear = rollGearDrop('monster'); if (wildGear) grantGear(wildGear, '野外戰利品', undefined, true);
      // 2026-12-25 主流 RPG 完整掉落金字塔（越普通越容易掉：白 12% > 綠 4.5% > 藍 1.8% > 紫 0.55% > 金 0.15% > 紅 0.04%）
      // 採決定性雜湊，不擾動主亂數序列；白／非套裝綠裝在中後期可自動整理，不淹倉庫。
      const wSalt = state.totalKills * 7919 + (enemy.regionId ? enemy.regionId.charCodeAt(0) * 19 : 0);
      const rPyr = detHash01(wSalt + 5);
      const pickPool = (pool, saltOff) => pool && pool.length ? pool[Math.floor(detHash01(wSalt + saltOff) * pool.length)] : null;
      if (rPyr < 0.0004 && (state.difficulty >= 3 || zoneRk >= 2.5)) {
        const id = pickPool(GEAR_BY_RARITY.mythic, 13);
        if (id) grantGear(id, '神話降臨', undefined, false, rollAffixDet(1.0, wSalt + 29), { quality: rollQualityFrom('mythic', detHash01(wSalt + 31)), suffix: GEAR_SUFFIX_KEYS[Math.floor(detHash01(wSalt + 37) * GEAR_SUFFIX_KEYS.length)] });
      } else if (rPyr < 0.0019 && (state.difficulty >= 2 || zoneRk >= 2.2)) {
        const id = pickPool(GEAR_BY_RARITY.legendary, 13);
        if (id) grantGear(id, '傳說戰利品', undefined, false, rollAffixDet(0.85, wSalt + 29), { quality: rollQualityFrom('abyss', detHash01(wSalt + 31)) });
      } else if (rPyr < 0.0074 && (state.difficulty >= 1 || zoneRk >= 1.8)) {
        const id = pickPool(GEAR_BY_RARITY.heroic, 13);
        if (id) grantGear(id, '史詩戰利品', undefined, true, rollAffixDet(0.6, wSalt + 29), { quality: rollQualityFrom('relic', detHash01(wSalt + 31)) });
      } else if (rPyr < 0.0254) {
        const biomePool = GEAR_UNIQUE_BY_BIOME[enemy.regionId];
        const id = pickPool(biomePool && detHash01(wSalt + 19) < 0.65 ? biomePool : GEAR_BY_RARITY.rare, 13);
        if (id) grantGear(id, '稀有戰利品', undefined, true, rollAffixDet(0.45, wSalt + 29));
      } else if (rPyr < 0.0704) {
        const id = pickPool(GEAR_BY_RARITY.uncommon, 13);
        if (id) grantGear(id, '精良戰利品', undefined, true, rollAffixDet(0.25, wSalt + 29));
      } else if (rPyr < 0.1904) {
        const id = pickPool(GEAR_BY_RARITY.common, 13);
        if (id) grantGear(id, '野外戰利品', undefined, true);
      } else if (detHash01(wSalt + 17) < 0.025) {
        const wildItems = ['atk_elixir', 'def_tonic', 'swift_brew', 'xp_scroll', 'mega_feast', 'reforge_stone', 'traveler_chest'];
        grantItem(wildItems[Math.floor(detHash01(wSalt + 23) * wildItems.length)], 1);
      }
    }
  }

  // 舊版存檔已領過轉世獎勵(state.questFinalPaid,見 migrateQuest)→ 新最終章顯示與發放的獎勵都是空的,不重複發。
  const questReward = i => (i === QUESTS.length - 1 && state.questFinalPaid ? {} : { ...QUESTS[i].reward });
  const QUEST_REFRESH = 0.5; let questClock = 0;
  function refreshQuest() {
    const q = QUESTS[state.quest.index];
    Object.assign(state.quest, { title: q.title, description: q.description, target: q.target, reward: questReward(state.quest.index), progress: Math.min(q.target, q.metric(state)) });
    state.quest.complete = state.quest.progress >= state.quest.target;
  }

  function dungeonEnemyHp(floor, wave) { return Math.round((220 + floor * 80) * (1 + (wave - 1) * 0.25) * (1 + (floor - 1) * 0.23)); }

  // ── 地下城(2026-10-30 改版:橫條戰鬥畫面) ──
  // 每層 3 波,每波 1–3 隻真的魔物(總血量 = 舊版那一波的血量,難度不變),素材用野外同一套魔物表:每 3 層換一區(由易到難)。
  // 英雄近戰站前排、遠程站後排;魔物先打前排,前排都倒了才打後排。每隻魔物照「舊版一波 1.4 秒一擊 × 魔物數」出手(滿編時傷害節奏跟舊版一樣)。
  // 獵人照自己的攻擊間隔打最前面的魔物;招牌技能照冷卻放(群體 = 整波、連射 = 前幾隻、單體 = 最前面、補血 = 生命比例最低的)。
  // d.auto = 自動續戰:打完一層、三人都還站著、而且估得過下一層(dgForecast,見下)→ 休整 3 秒(回 20% 生命)直接打下一層;
  //          估不過就帶著這層的戰利品回村(算勝利,不再殘血硬闖到團滅);關掉就打完這層回村。
  // 波與波之間若估計有人撐不到這層打完 → 先撤退(跟 retreatDungeon 一樣沒有本層獎勵),不管自動續戰開不開。
  // 波中魔物這一擊會打倒被挑中的隊員 → 緊急撤退(同上,見 stepDungeon);出發時有人生命不到 DG_FIT_MIN_HP → 不出發(見 startDungeon)。
  // d.startFloor = 下次出發從第幾層開始(0 = 最新一層 = 最高紀錄 +1)。d.events = 給畫面播動畫/數字的最近事件(不存檔)。
  const DG_TIERS = ['meadow', 'birch', 'forest', 'taiga', 'desert', 'snow', 'mountain'];
  const DG_BIOME_MAT = { meadow: 'flour', birch: 'wood', forest: 'wood', taiga: 'leather', desert: 'herb', snow: 'cloth', mountain: 'ore' };
  const DG_HIT_EVERY = 1.4, DG_TIME_LIMIT = 180, DG_REST_HEAL = 0.2;
  // 地下城裡飽食或體力低於 DG_TIRED_BELOW → 普攻傷害 ×DG_TIRED_MULT(2026-11-24 抽成常數,面板與預估共用同一條)
  const DG_TIRED_BELOW = 15, DG_TIRED_MULT = 0.6, dgTired = h => h.satiety < DG_TIRED_BELOW || h.stamina < DG_TIRED_BELOW;
  // 2026-12-25 平衡共同解：DG_FIT_TIME 改為 0.95（171s，扣除 2 次波間 3.2s，不再放行必逾時的樓層）。
  const DG_FIT_MIN_HP = 0.35, DG_FIT_RISK = 0.6, DG_FIT_TIME = 0.95, DG_RETREAT_RISK = 1, DG_HEAL_EFF = 0.6, DG_UNLUCKY = 1.5;
  function dgFoeAttack(floor, wave) { return 13 + Math.round(floor * 4.4) + wave * 2; }
  // 地下城帳本:離線取樣那段時間裡地下城發了多少獎勵 → offlineFinish 算「野外速率」時扣掉,地下城自己另外照實模擬(不會重複算)
  let dgLedger = null;
  // gear/gearWander/gearPay:取樣期裡獵人(依 id)/流浪英雄買裝備花的錢 → 外推時不重複算(裝備庫存離線不會補貨)
  // trade:取樣期交易所收購(材料份數、村莊付出的金幣、各獵人/流浪英雄收到的金幣)→ 外推時從速率裡扣掉,改由 offlineFinish 依上限另算
  // trade.got/gotBy/visits(2026-11-17):取樣期野外掉進背包的材料份數、各獵人/流浪英雄撿到的材料價值、交易所來訪次數
  //   → 持續收購外推不只看「取樣期剛好成交多少」,也看「撿了多少」(取樣期沒人回村賣、或金庫一開始低於保留額時不會整段 0)
  // svc(2026-11-18):取樣期付費服務(餐點/飲品/床鋪/繃帶)賣了幾份、收多少、誰付的 → 外推時以「剩下的庫存」為上限另算(庫存離線不會補)
  // away(2026-11-18):每位獵人取樣期在地下城/競技場(不在野外)的秒數 → 野外速率以「在野外的獵人秒數」為單位外推
  const newLedger = () => ({ wins: 0, res: {}, gold: {}, xp: {}, gear: {}, gearWander: 0, gearPay: { hunterPay: 0, wanderPay: 0 }, trade: { qty: {}, cost: 0, hunterCost: 0, gold: {}, got: {}, gotBy: {}, visits: 0 },
    svc: { qty: {}, gold: {}, by: {} }, away: {}, aff: {} });
  // 離線取樣的基準點(offlineSnapshot 與暖機結束時各記一次);offWarm = 還在暖機中的 snapshot(simulate 跑過 OFFLINE.warm 秒就記下 snap.win)
  let offWarm = null;
  function offlineMark() {
    return { res: Object.fromEntries(RESOURCE_KEYS.map(k => [k, state[k]])), stocks: { ...state.stocks }, kills: state.totalKills, wanderKills: state.wanderKills || 0, bestFloor: state.dungeon.bestFloor, counts: { ...state.counts },
      hunters: Object.fromEntries(state.hunters.map(h => [h.id, { xp: lifetimeXp(h), gold: h.gold, level: h.level, rebirths: h.rebirths }])), time: state.time,
      aff: Object.fromEntries((state.wanderers || []).map(w => [w.id, Number(w.affinity) || 0])) };   // 流浪英雄好感度起點 → offlineFinish 算「離線期間淨變化」(affLast kind offline)
  }
  function ledgerGot(a, key, n) { if (!dgLedger || !(n > 0)) return; for (const T of tradeBooks()) { T.got[key] = (T.got[key] || 0) + n; T.gotBy[a.id] = (T.gotBy[a.id] || 0) + n * MATERIALS[key].price; } }
  // 收購帳有兩本:trade = 速率窗(扣錢包/金庫的野外速率用)、tradeAll = 整段取樣(收購外推用;暖機時沒有另外一本 → 同一本)
  const tradeBooks = () => dgLedger.tradeAll && dgLedger.tradeAll !== dgLedger.trade ? [dgLedger.trade, dgLedger.tradeAll] : [dgLedger.trade];
  function dgWaveTypes(floor, wave) {
    const mix = REGION_MIX[DG_TIERS[Math.floor((floor - 1) / 3) % DG_TIERS.length]], small = mix[0], mid = mix[3], big = mix[6];
    return wave === 1 ? [small, small] : wave === 2 ? (floor >= 5 ? [mid, small, small] : [mid, small]) : (floor >= 10 ? [big, mid] : [big]);
  }
  function dgWave(floor, wave) {
    const types = dgWaveTypes(floor, wave);
    const total = dungeonEnemyHp(floor, wave), sum = types.reduce((n, t) => n + ENEMIES[t].hp, 0);
    return types.map((type, i) => { const hp = Math.max(1, Math.round(total * ENEMIES[type].hp / sum));
      return { id: id('dg'), type, hp, maxHp: hp, attack: dgFoeAttack(floor, wave), timer: 1.5 + i * 0.6, every: DG_HIT_EVERY * types.length, ranged: !!MONSTER_RANGED[type], big: wave === 3 && i === 0 }; });
  }
  // ── 地下城體檢(2026-11-16) ── 自動續戰原本只看「三人都還活著」,殘血 5–15% 也照樣進下一層 → 地下城團滅成了家常便飯。
  // 估算用跟 dgWave/stepDungeon 同一套數字(純計算:不擲骰、不動 random、不發 id):
  //   打多久 = 剩下各波總血量 ÷ 小隊輸出(普攻 + 攻擊技能當單體算;祭司補完血剩下的出手才算普攻輸出,見下;飢餓/疲勞 ×0.6);
  //   挨多少 = 魔物群滿編時每 DG_HIT_EVERY 秒一擊(第一擊要等 1.5 秒;n 隻一隻隻倒下 → 平均出手率 (n+1)/2n),
  //            落在前排(沒有前排就全隊);目標是亂數挑的,最倒楣那位抓 1.5 倍平均份(DG_UNLUCKY),每擊 = 魔物攻擊 − 防禦 × 0.6;
  //   回多少 = 祭司普攻補 BASIC_HEAL、技能 heal/cd 平均分給挨打的人;聖騎士自補 heal/cd 只算自己;
  //            補血會溢補、施法也佔出手時間 → 只算 DG_HEAL_EFF 成(實測沒打折時,祭司隊的前排常被估成「補得回來」卻倒下)。
  // risk = 最危險那位的「預估淨承傷 ÷ 現有生命」(> 1 = 估計撐不到這層打完);secs = 預估要打幾秒(超過 DG_TIME_LIMIT 就算失敗)。
  // hpOf 讓 floorCleared 用「休整回血之後」的生命來估,不必先改到真的 h.hp。
  // 祭司輸出(2026-11-17):stepDungeon 裡祭司只有「有人不到 98% 生命」才補血,沒人要補就普攻最前面的魔物 → 以前把祭司輸出算 0,
  //   全祭司隊 dps = 0 → 預估無限久 → 第 1 層第 1 波打完一定「體力不支」撤退,永遠過不了第 1 層。
  //   現在照實算:每一擊魔物攻擊要祭司補 ceil(傷害 ÷ 一次普攻補量) 下(技能補血不扣,保守),祭司剩下的出手才算普攻輸出。
  // 2026-11-17 地下城仇恨:前排挨打的機率照「最大生命」加權(原本平均分)。舊版 聖騎士＋刺客＋祭司 一半的打擊落在 100 血的刺客身上,
  //   一擊將倒就整隊撤退 → 近戰輸出職業 Lv.15 只到第 4–5 層、遠程 11–12 層。加權後皮厚的前排(聖騎士 168 血)多扛;只有一位前排時完全不變。
  //   只擲一次骰(random 次數不變)。實際挨打(stepDungeon)與預估(dgForecast)共用 dgShare。
  const dgWeight = h => Math.max(1, h.maxHp);
  function dgShare(pool) { const sum = pool.reduce((n, h) => n + dgWeight(h), 0); return pool.map(h => dgWeight(h) / sum); }
  function dgPick(pool, r) { const sh = dgShare(pool); let acc = 0; for (let i = 0; i < pool.length; i++) { acc += sh[i]; if (r < acc) return pool[i]; } return pool[pool.length - 1]; }
  function dgForecast(party, floor, fromWave = 1, hpOf = h => h.hp) {
    const up = party.filter(h => hpOf(h) > 0), healers = up.filter(h => specOf(h).skills[0]?.kind === 'allyHeal');
    const critExp = h => 1 + heroCrit(h) * (heroCritMult(h) - 1);
    const hitOf = h => h.attack * (dgTired(h) ? DG_TIRED_MULT : 1) * critExp(h);
    const skillDpsOf = h => unlockedSkills(h).reduce((sum, sk) => {
      if (!sk.mult) return sum;
      const dotBonus = (sk.status === 'bleeding' || sk.status === 'burning' || sk.status === 'poisoned') ? 0.12 : (sk.status === 'cursed' || sk.kind === 'timeStop') ? 0.08 : 0;
      const targetMult = (sk.kind === 'aoe' || sk.kind === 'selfAoe' || sk.kind === 'arc' || sk.kind === 'band' || sk.kind === 'pull' || sk.kind === 'timeStop' || sk.kind === 'multi' || sk.kind === 'chain') ? 1.8 : 1;
      return sum + h.attack * (skillSlotMult(h, sk) * targetMult + dotBonus) * critExp(h) / (skillSlotCd(h, sk) + (sk.lock ?? 0.7));
    }, 0);
    const dps = up.filter(h => !healers.includes(h)).reduce((n, h) => n + hitOf(h) / attackInterval(h) + skillDpsOf(h), 0)
      + healers.reduce((n, h) => n + skillDpsOf(h) * 0.6, 0);
    const healActs = healers.reduce((n, h) => n + 1 / attackInterval(h), 0), healerDps = healers.reduce((n, h) => n + hitOf(h) / attackInterval(h), 0);
    if (!up.length || dps + healerDps <= 0) return { risk: Infinity, secs: Infinity };
    const front = up.filter(h => !isRanged(h)), pool = front.length ? front : up;
    const healRate = healers.reduce((n, h) => {
      const hm = 1 + (h.healPct || 0);
      const skHeal = unlockedSkills(h).reduce((s, sk) => s + ((sk.kind === 'allyHeal' || sk.kind === 'revive') && sk.heal ? sk.heal * hm / skillSlotCd(h, sk) : 0), 0);
      return n + BASIC_HEAL * hm / attackInterval(h) + skHeal;
    }, 0) / pool.length;
    // 聖騎士群盾減傷平均覆蓋率(保守乘 0.6)
    const teamDr = Math.min(0.28, up.reduce((m, h) => m + unlockedSkills(h).reduce((s, sk) => s + (sk.shieldDr && sk.shieldDur ? (sk.shieldDr + (h.shieldBonus || 0)) * (sk.shieldDur / skillSlotCd(h, sk)) * 0.6 : 0), 0), 0));
    let secs = 0; const taken = pool.map(() => 0), share = dgShare(pool);
    for (let w = fromWave; w <= 3; w++) {
      const n = dgWaveTypes(floor, w).length, rate = (n + 1) / (2 * n) / DG_HIT_EVERY, atk = dgFoeAttack(floor, w);
      const perHit = pool.reduce((s, h, i) => s + share[i] * Math.ceil(Math.max(2, rawDefMitigate(atk, h.defense) * (1 - teamDr)) / Math.max(2, Math.round(h.maxHp * BASIC_HEAL))), 0);
      const waveDps = dps + (healActs > 0 ? healerDps * Math.max(0, 1 - rate * perHit / healActs) : 0);
      if (waveDps <= 0) return { risk: Infinity, secs: Infinity };
      const t = dungeonEnemyHp(floor, w) / waveDps, hits = Math.max(0, t - 1.5) * rate;
      secs += t;
      pool.forEach((h, i) => { taken[i] += hits * Math.min(1, DG_UNLUCKY * share[i]) * Math.max(2, rawDefMitigate(atk, h.defense) * (1 - teamDr)); });
    }
    const risk = Math.max(...pool.map((h, i) => {
      const self = unlockedSkills(h).reduce((s, sk) => s + ((sk.kind === 'allyShield' || sk.kind === 'heal') && sk.heal ? sk.heal / skillSlotCd(h, sk) : sk.selfHealPct ? sk.selfHealPct / skillSlotCd(h, sk) : 0), 0);
      return (taken[i] - (healRate + self) * DG_HEAL_EFF * secs * h.maxHp) / hpOf(h);
    }));
    return { risk, secs };
  }
  // 出發體檢(2026-11-17):以前只有「續戰下一層」跟「波間」會估,剛出發那層完全不估 → 冷卻一好就從最高紀錄 +1 層重新出發,
  // 自動挑的小隊(先挑血量比例最高的)常是等級低的旅人,估計承傷是生命的 3–15 倍也照進,同一層一天連倒好幾次(progression-sim seed 3/5)。
  // 現在出發時從想去的那層往下找,找到「估得過」(跟自動續戰同一套 DG_FIT_RISK / DG_FIT_TIME)的最深一層才出發;第 1 層是底線。
  // hpOf(2026-11-26):dungeonReach 用「滿血」估(換人比較時兩隊同一條件);其餘呼叫照舊用現在的生命
  function dgFitStart(party, floor, hpOf = h => h.hp) { const f = dgForecast(party, floor, 1, hpOf); return f.risk <= DG_FIT_RISK && f.secs <= DG_TIME_LIMIT * DG_FIT_TIME; }
  function dgSafeStart(party, want, hpOf = h => h.hp) { let f = want; while (f > 1 && !dgFitStart(party, f, hpOf)) f--; return f; }
  // ── 推薦隊伍(2026-11-17) ── 職業組合差很多(Lv.20、自動續戰 600 秒:聖騎+弓手+祭司 第 9 層、三法師 第 2–3 層),
  // 但自動挑隊只看血量比例與攻擊、UI 選人也沒有提示 → 用上面同一套預估,把候選人的每個三人組合都估一遍:
  //   出發層 = dgSafeStart(隊伍, 想去的層);能推進到 = 從出發層往上,dgFitStart 估得過就再上一層(跟自動續戰一樣碰到第一層估不過就停),
  //   出發層本身就估不過(只能硬上第 1 層)= 0。用「現在」的生命估(殘血的強者會讓給滿血的人;休整回血不算,偏保守)。
  // 排序:能推進得最深 → 最深那層的 risk 較低(負的當 0) → 總攻擊較高 → 候選順序(等級、攻擊、id,結果固定)。
  // 候選:活著、不在競技場/復活中、生命 ≥ DG_FIT_MIN_HP(startDungeon 的出發門檻);只取等級/攻擊前 DG_REC_POOL 位 → 最多 C(12,3) = 220 組。
  // 往上估最多到 max(想去的層, 最高紀錄 +1) + DG_REC_AHEAD 層:再深的差別一趟也爬不到,超過的隊伍改比那層的 risk。
  // 純計算:不擲骰、不動 random、不改 state(UI 按鈕與 startDungeon(null) 共用)。
  const DG_REC_POOL = 12, DG_REC_AHEAD = 10;
  const dgRecEligible = h => h.hp > 0 && h.task !== 'revive' && h.task !== 'arena' && h.hp >= h.maxHp * DG_FIT_MIN_HP;
  const dgRecCap = want => Math.min(100, Math.max(want, state.dungeon.bestFloor + 1) + DG_REC_AHEAD);
  // 一支隊伍的「出發層／能推進到」(dgRecommend 與 dungeonReach 共用同一段)
  function dgReach(party, want, cap, hpOf = h => h.hp) {
    const start = dgSafeStart(party, want, hpOf);
    let reach = 0;
    if (dgFitStart(party, start, hpOf)) { reach = start; while (reach < cap && dgFitStart(party, reach + 1, hpOf)) reach++; }
    return { start, reach };
  }
  function dgRecommend(want) {
    const pool = state.hunters.filter(dgRecEligible).sort((a, b) => b.level - a.level || b.attack - a.attack || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, DG_REC_POOL);
    if (pool.length < 3) return null;
    const cap = dgRecCap(want);
    let best = null;
    for (let i = 0; i < pool.length - 2; i++) for (let j = i + 1; j < pool.length - 1; j++) for (let k = j + 1; k < pool.length; k++) {
      const party = [pool[i], pool[j], pool[k]], { start, reach } = dgReach(party, want, cap);
      // risk < 0 = 補血追得上承傷:打越久估得越「安全」→ 會偏好攻擊低的人;一律當 0,改由總攻擊(打得快)決定
      const risk = Math.max(0, dgForecast(party, Math.max(1, reach)).risk), attack = party.reduce((n, h) => n + h.attack, 0);
      if (!best || reach > best.reach || (reach === best.reach && (risk < best.risk || (risk === best.risk && attack > best.attack)))) best = { party, start, reach, risk, attack };
    }
    return best;
  }
  function dgEvent(k, a, b, v, shot = null) { const d = state.dungeon; (d.events ||= []).push({ t: state.time, k, a, b, v, shot }); if (d.events.length > 32) d.events.splice(0, d.events.length - 32); }
  function dgSync() { const d = state.dungeon, f = d.foes || []; d.enemyHp = f.reduce((n, x) => n + Math.max(0, x.hp), 0); d.enemyMaxHp = f.reduce((n, x) => n + x.maxHp, 0); }
  function endDungeon(won, retreat = false, note = null) {
    const d = state.dungeon, floor = d.floor;
    d.active = false; d.phase = won ? '勝利' : '撤退'; d.cooldown = won ? 15 : retreat ? 10 : 20; d.foes = []; dgSync();
    d.endKind = won ? 'won' : retreat ? 'retreat' : 'lost'; d.endNote = retreat && note ? note : '';   // 2026-11-17 結算視窗用:撤退(含緊急撤退)不要寫成「倒下」
    if (won) d.floor = Math.min(100, d.bestFloor + 1);
    else if (retreat) { d.reward = {}; log(note || `小隊從地下城第 ${floor} 層撤退，正返回村莊。`, 'info'); }
    else { d.reward = {}; log(`地下城第 ${floor} 層探險失敗。獵人正撤回村莊休養。`, 'warning'); }
    for (const h of state.hunters.filter(h => d.hunterIds.includes(h.id))) {
      h.task = null;
      if (h.hp <= 0) { h.task = 'revive'; h.reviveTimer = Math.max(3, h.reviveTimer); h.status = '復活中'; }
      else returnToTown(h, 'dungeon');
    }
  }
  // 樓層獎勵(2026-11-17):出發體檢(dgSafeStart)讓弱隊從淺層出發、自動續戰一路爬,每趟都把 1..N 層全額再領一次 → 14 天模擬 3/5 個種子建築全滿、獵人 Lv.100。
  // 改成開羅式:第一次通過(floor > 原本的最高紀錄)全額;已打過的樓層只給一部分(村莊金幣/鐵礦 DG_REPEAT.res、星晶 DG_REPEAT.gems、
  // 每位獵人金幣 DG_REPEAT.gold、經驗 DG_REPEAT.xp ── 經驗留多一點,弱隊靠刷淺層還追得上)。UI 預估(pixel-ui z2cDungeonHTML)也走這支。
  // 2026-12-25 平衡共同解：
  // 1) 重複通關改用深度係數 repeatMult = min(1.35, 0.25 + 0.012*F)，終結「永遠刷 F1 最賺」；
  // 2) 地下城材料改為 70% 鐵礦 + 30% 該層生態區特產材料（對應 DG_BIOME_MAT），直接接軌 Ⅰ–Ⅴ 階鍛造；
  // 3) 每 10 層重複通關必給 1 + floor(F/25) 星晶（並在 floorCleared 給 35% 寶箱機率）。
  const DG_REPEAT = { res: 0.3, gems: 0, gold: 0.5, xp: 0.5 };
  function dgFloorReward(floor, first) {
    const rep = Math.min(1.35, 0.25 + 0.012 * floor);
    const k = first ? { res: 1, gold: 1, xp: 1 } : { res: rep, gold: Math.min(1.2, 0.4 + 0.012 * floor), xp: Math.min(1.2, 0.4 + 0.012 * floor) };
    const totalMat = Math.round((10 + floor * 5) * k.res);
    const tierId = DG_TIERS[Math.floor((Math.max(1, floor) - 1) / 3) % DG_TIERS.length];
    const bMat = DG_BIOME_MAT[tierId] || 'ore';
    const oreAmt = bMat === 'ore' ? totalMat : Math.max(1, Math.round(totalMat * 0.7));
    const bioAmt = bMat === 'ore' ? 0 : Math.max(0, totalMat - oreAmt);
    const gems = first ? (2 + Math.floor(floor / 2)) : (floor % 10 === 0 ? 1 + Math.floor(floor / 25) : 0);
    const village = { gold: Math.round((120 + floor * 40) * k.res), ore: oreAmt, gems };
    if (bioAmt > 0) village[bMat] = (village[bMat] || 0) + bioAmt;
    return { first, village, gold: Math.round((35 + floor * 10) * k.gold), xp: Math.round((140 + floor * 35) * k.xp) };
  }
  function floorCleared() {
    const d = state.dungeon, floor = d.floor, party = state.hunters.filter(h => d.hunterIds.includes(h.id));
    const rw = dgFloorReward(floor, floor > d.bestFloor);   // 先判斷是不是新紀錄,再更新最高紀錄
    d.bestFloor = Math.max(d.bestFloor, floor); state.counts.dungeonWins++;
    d.reward = { ...rw.village };
    for (const [key, amount] of Object.entries(d.reward)) state[key] += amount;
    for (const h of party) if (h.hp > 0) { h.gold += Math.round(rw.gold * (1 + (h.goldPct || 0))); gainXp(h, Math.round(rw.xp * (1 + (h.xpPct || 0)))); }
    if (dgLedger) { dgLedger.wins++; for (const [key, amount] of Object.entries(d.reward)) dgLedger.res[key] = (dgLedger.res[key] || 0) + amount;
      for (const h of party) if (h.hp > 0) { dgLedger.gold[h.id] = (dgLedger.gold[h.id] || 0) + rw.gold; dgLedger.xp[h.id] = (dgLedger.xp[h.id] || 0) + rw.xp; } }
    const got = [[d.reward.gold, '金幣'], [d.reward.ore, '鐵礦'], ...MATERIAL_KEYS.filter(k => k !== 'ore').map(k => [d.reward[k] || 0, MATERIALS[k].name]), [d.reward.gems, '星晶']].filter(([n]) => n > 0).map(([n, name]) => `${n} ${name}`);
    const gotText = got.length > 1 ? `${got.slice(0, -1).join('、')}與 ${got[got.length - 1]}` : got.join('');
    log(rw.first ? `地下城第 ${floor} 層突破！村莊獲得 ${gotText}。` : `地下城第 ${floor} 層再次通過，村莊獲得 ${gotText}。`, 'success'); effect('victory', door('dungeon'));
    // 首次偶數層必掉寶箱；2026-12-25 起每 10 層重複通關另有 35% 機率掉落對應階級寶箱，並額外給予秘寶箱／深淵傳說箱與戰術道具。
    if ((rw.first && floor % GEAR_DROP.dungeon.every === 0) || (!rw.first && floor % 10 === 0 && random() < 0.35)) {
      const dgGear = rollGearDrop('dungeon');
      if (dgGear) grantGear(dgGear, `地下城第 ${floor} 層寶箱`, dungeonGearGrade(floor), false, rollAffixDet(Math.min(0.85, 0.25 + floor * 0.01), floor * 409 + state.counts.dungeonWins * 17));
    }
    if (floor % 10 === 0) {
      if (rw.first && floor >= 60) grantItem('mythic_chest', 1, `地下城第 ${floor} 層首通獎勵`);
      else if (rw.first) grantItem('abyss_chest', 1, `地下城第 ${floor} 層首通獎勵`);
      else if (detHash01(floor * 101 + state.counts.dungeonWins * 37) < 0.45) grantItem(floor >= 60 ? 'abyss_chest' : 'relic_chest', 1, `地下城第 ${floor} 層寶箱`);
    } else if (rw.first && floor % 5 === 0) {
      grantItem('relic_chest', 1, `地下城第 ${floor} 層首通獎勵`);
    } else if (detHash01(floor * 53 + state.counts.dungeonWins * 29) < 0.28) {
      const dgItems = floor >= 25 ? ['star_stone', 'suffix_scroll', 'reforge_stone', 'whetstone', 'xp_tome', 'gold_charm', 'revive_feather'] : ['atk_elixir', 'def_tonic', 'swift_brew', 'xp_scroll', 'reforge_stone', 'star_stone'];
      grantItem(dgItems[Math.floor(detHash01(floor * 71 + state.counts.dungeonWins * 13) * dgItems.length)], 1);
    }
    dgEvent('clear', null, null, floor);
    if (d.auto && floor < 100 && party.every(h => h.hp > 0)) {
      const rested = h => Math.min(h.maxHp, h.hp + Math.round(h.maxHp * DG_REST_HEAL)), next = dgForecast(party, floor + 1, 1, rested);
      const fit = party.every(h => rested(h) >= h.maxHp * DG_FIT_MIN_HP) && next.risk <= DG_FIT_RISK;
      if (fit && next.secs <= DG_TIME_LIMIT * DG_FIT_TIME) {
        d.floor = floor + 1; d.wave = 1; d.foes = []; d.time = 0; d.phase = '休整中'; d.rest = 3;
        for (const h of party) h.hp = rested(h);
        log(`小隊稍作休整，自動續戰第 ${d.floor} 層。`, 'info');
        // 2026-11-18 自動續戰的小隊一趟可以打上千秒、中間不回村,鍛造屋永遠逛不到(docs/BALANCE.md「地下城小隊的裝備」)→ 層與層之間的休整順便託人買。
        // 放在續戰判斷之後:下一層的體檢照買之前的數值算,休整秒數不變;線上/離線都走這裡(離線 ② 照實跑 stepDungeon)。
        // 2026-11-18 自動修煉同一個位置、同一個理由:常駐隊員幾乎不回村,錢包只進不出(docs/BALANCE.md「滿裝獵人自己修煉」)。一樣排在續戰判斷之後(下一層的體檢照修煉前的數值算、休整秒數不變);每層都會發生,不寫日誌
        for (const h of party) { shopRemote(h); autoTrain(h, true); }
        return;
      }
      // 2026-11-24(B9):原本「小隊體力不足」把兩種原因混在一起 → 拆開寫:有人生命偏低(休整後仍不到出發門檻)/預估打不過下一層/打得太久
      const low = party.find(h => rested(h) < h.maxHp * DG_FIT_MIN_HP);
      log(low ? `${low.name}的生命偏低（休整後仍不到 ${Math.round(DG_FIT_MIN_HP * 100)}%），小隊帶著戰利品返村休整。`
        : !fit ? `預估打不過第 ${floor + 1} 層，小隊帶著戰利品返村休整。`
        : `第 ${floor + 1} 層的魔物太耐打，小隊帶著戰利品返村休整。`, 'info');
    }
    endDungeon(true);
  }
  function dgSkill(h, sk, live, party) {
    const slot = sk.slot ?? 0, cd = skillSlotCd(h, sk);
    if (sk.kind === 'allyHeal' || sk.kind === 'revive') {
      const pool = party.filter(u => u.hp > 0);
      const below = sk.kind === 'revive' ? 0.55 : (sk.below ?? 0.9);
      const tgt = (sk.cleanse && pool.find(hasDebuff))
        || pool.filter(u => u.hp < u.maxHp * below).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (!tgt) return false;
      const recipients = sk.singleTarget ? [tgt] : pool, healMult = 1 + (h.healPct || 0);
      for (const u of recipients) {
        const ratio = u === tgt ? (sk.heal || .24) : (sk.heal || .24) * 0.6;
        const v = Math.max(2, Math.round(u.maxHp * ratio * healMult));
        u.hp = Math.min(u.maxHp, u.hp + v);
        if (sk.cleanse) clearDebuffs(u);
        if (sk.teamAtkBonus && sk.teamAtkDur) applyBuff(u, 'atkUp', sk.teamAtkBonus, sk.teamAtkDur);
      }
      const vMain = Math.max(2, Math.round(tgt.maxHp * (sk.heal || .24) * healMult));
      setSlotCd(h, slot, cd); h.attackTimer = (sk.lock ?? .7) + .4; dgEvent('heal', h.id, tgt.id, vMain); return true;
    }
    if (sk.kind === 'allyShield' || sk.kind === 'heal') {
      const v = Math.max(2, Math.round(h.maxHp * (sk.heal || .22)));
      h.hp = Math.min(h.maxHp, h.hp + v);
      const shVal = Math.min(0.6, (sk.shieldDr || 0) + (h.shieldBonus || 0));
      if (shVal > 0 && sk.shieldDur) for (const u of party) if (u.hp > 0) applyBuff(u, 'shield', shVal, sk.shieldDur);
      setSlotCd(h, slot, cd); h.attackTimer = (sk.lock ?? .7) + .4; dgEvent('heal', h.id, h.id, v); return true;
    }
    if (sk.kind === 'selfBuff') {
      if (sk.rangedDr && sk.buffDur) applyBuff(h, 'rangedDr', sk.rangedDr, sk.buffDur);
      if (sk.chargeBonus && sk.buffDur) applyBuff(h, 'charge', sk.chargeBonus, sk.buffDur);
      setSlotCd(h, slot, cd); h.attackTimer = (sk.lock ?? .6) + .3; state.counts.skills = (state.counts.skills || 0) + 1; return true;
    }
    let chargeMult = 1, forceCrit = false;
    if (h.buffs?.charge?.left > 0) { chargeMult = 1 + (h.buffs.charge.val || 0.5); forceCrit = true; delete h.buffs.charge; }
    let mult = skillSlotMult(h, sk);
    if (sk.lowHpScale) mult *= (1 + Math.max(0, 1 - h.hp / Math.max(1, h.maxHp)) * sk.lowHpScale);
    if (sk.nukeChance && (h.rebirths || 0) >= 1 && random() < sk.nukeChance) mult *= 1.25;
    if (sk.selfStatus && sk.selfStatusDur) applyStatus(h, sk.selfStatus, sk.selfStatusDur, h, false);
    if (sk.thornsPct && sk.thornsDur) applyBuff(h, 'thorns', sk.thornsPct, sk.thornsDur);
    if (sk.tauntRadius) applyBuff(h, 'taunt', 1, 4);
    if (sk.teamHaste && sk.teamHasteDur) for (const u of party) if (u.hp > 0) applyBuff(u, 'haste', sk.teamHaste, sk.teamHasteDur);
    const hitList = (sk.kind === 'aoe' || sk.kind === 'selfAoe' || sk.kind === 'arc' || sk.kind === 'band' || sk.kind === 'pull' || sk.kind === 'timeStop') ? live
      : (sk.kind === 'multi' || sk.kind === 'chain') ? live.slice(0, sk.targets || 3) : [live[0]];
    const defFactor = sk.armorPen ? (1 + sk.armorPen * 0.35) : 1;
    const critBonus = forceCrit ? (heroCritMult(h) + 0.2) : (rollCrit(h) ? heroCritMult(h) : 1);
    let totalDmg = 0, killed = 0;
    hitList.forEach((f, idx) => {
      let m = mult;
      if (sk.falloff && idx > 0) m *= Math.pow(sk.falloff, idx);
      if (sk.execBelow && sk.execMult && f.hp / Math.max(1, f.maxHp) < sk.execBelow) m = skillSlotMult(h, { ...sk, mult: sk.execMult });
      const wake = consumeWakeShatter(f, !!sk.finisher || m >= 1.8);
      const bossMult = f.big && h.bossDmg > 0 ? (1 + h.bossDmg) : 1;
      const dmg = Math.max(1, Math.round(h.attack * unitAtkMult(h) * chargeMult * m * wake * unitVulnMult(f) * defFactor * critBonus * bossMult));
      totalDmg += dmg;
      f.hp = Math.max(0, f.hp - dmg); dgEvent('skill', h.id, f.id, dmg, h.classId);
      if (f.hp > 0) {
        if (sk.status && sk.statusDur) applyStatus(f, sk.status, sk.statusDur, h, !!f.big);
        if (sk.breakVuln && sk.breakDur) applyBuff(f, 'vuln', Math.max(f.buffs?.vuln?.left > 0 ? f.buffs.vuln.val : 0, sk.breakVuln), sk.breakDur);
        if (sk.kind === 'timeStop' && sk.stopDur) {
          if (!f.big) applyBuff(f, 'timeStop', 1, sk.stopDur);
          if (sk.vulnBonus) applyBuff(f, 'vuln', sk.vulnBonus, sk.stopDur + 0.5);
        }
      } else killed++;
    });
    if (sk.selfHealPct) h.hp = Math.min(h.maxHp, h.hp + Math.max(2, Math.round(h.maxHp * sk.selfHealPct)));
    if (sk.allyLifesteal && totalDmg > 0) {
      const low = party.filter(u => u.hp > 0).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] || h;
      const v = Math.max(2, Math.round(totalDmg * sk.allyLifesteal));
      low.hp = Math.min(low.maxHp, low.hp + v); dgEvent('heal', h.id, low.id, v);
    }
    setSlotCd(h, slot, cd);
    if (sk.killsReset && killed > 0) setSlotCd(h, 0, ensureCds(h)[0] * (1 - sk.killsReset));
    h.attackTimer = (sk.lock ?? .7) + .4; state.counts.skills = (state.counts.skills || 0) + 1; return true;
  }
  function stepDungeon(dt) {
    const d = state.dungeon;
    if (!d.active) return;
    const party = state.hunters.filter(h => d.hunterIds.includes(h.id)), alive = party.filter(h => h.hp > 0);
    if (!alive.length) { endDungeon(false); return; }
    if (d.phase === '集結中') {
      if (alive.some(h => h.route.length)) return;
      d.phase = '戰鬥中'; d.time = 0; if (!d.foes?.length) d.foes = dgWave(d.floor, d.wave);
      for (const h of alive) h.status = '地下城戰鬥';
      dgSync(); return;
    }
    if (d.phase === '休整中' || d.phase === '前進中') {   // 波與波之間往前走一段、層與層之間休整:這段時間不打
      d.rest = Math.max(0, (d.rest ?? 0) - dt); if (d.rest > 0) return;
      d.phase = '戰鬥中'; if (!d.foes?.length) d.foes = dgWave(d.floor, d.wave); dgSync(); return;
    }
    d.time += dt;
    if (d.time >= DG_TIME_LIMIT) { endDungeon(false); d.endKind = 'timeout'; return; }
    const live = () => d.foes.filter(f => f.hp > 0);
    for (const f of live()) tickUnitStatuses(f, dt, true, true);
    for (const h of alive) {
      tickUnitStatuses(h, dt, false, true);
      tickSlotCds(h, dt);
      if (h.attackTimer > 0 || unitStopped(h)) continue;
      const foes = live(); if (!foes.length) break;
      const cds = ensureCds(h), skills = unlockedSkills(h);
      let castDone = false;
      for (let i = skills.length - 1; i >= 0; i--) {
        const sk = skills[i];
        if (cds[sk.slot] === 0 && dgSkill(h, sk, foes, alive)) { castDone = true; break; }
      }
      if (castDone) continue;
      // 祭司在地下城也一樣:技能在轉時,普攻改成補最殘血的隊友
      if (specOf(h).skills[0]?.kind === 'allyHeal') {
        const tgt = party.filter(u => u.hp > 0 && u.hp < u.maxHp * .98).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        if (tgt) { const v = Math.max(2, Math.round(tgt.maxHp * BASIC_HEAL * (1 + (h.healPct || 0)))); tgt.hp = Math.min(tgt.maxHp, tgt.hp + v); h.attackTimer = attackInterval(h); dgEvent('heal', h.id, tgt.id, v); continue; }
      }
      h.attackTimer = attackInterval(h) * unitAtkCdMult(h);
      const f = foes[0], dgCrit = rollCrit(h) ? heroCritMult(h) : 1;
      const bossMult = f.big && h.bossDmg > 0 ? (1 + h.bossDmg) : 1;
      const dmg = Math.max(1, Math.round(h.attack * unitAtkMult(h) * (dgTired(h) ? DG_TIRED_MULT : 1) * consumeWakeShatter(f, false) * unitVulnMult(f) * dgCrit * bossMult));
      f.hp = Math.max(0, f.hp - dmg); dgEvent('hit', h.id, f.id, dmg, isRanged(h) ? h.classId : null);
      if (h.lifesteal > 0 && dmg > 0 && h.hp > 0 && h.hp < h.maxHp) { h.hp = Math.min(h.maxHp, h.hp + Math.max(1, Math.round(dmg * h.lifesteal))); }
    }
    if (!live().length) {
      dgSync();
      if (d.wave >= 3) floorCleared();
      else if (dgForecast(alive, d.floor, d.wave + 1).risk > DG_RETREAT_RISK) endDungeon(false, true, `預估撐不過第 ${d.floor} 層剩下的魔物，小隊半途撤退（本層沒有獎勵）。`);
      else { d.wave++; d.foes = []; d.phase = '前進中'; d.rest = 1.6; }
      return;
    }
    for (const f of live()) {
      if (unitStopped(f)) continue;
      f.timer = Math.max(0, f.timer - dt / unitAtkCdMult(f)); if (f.timer > 0) continue; f.timer = f.every;
      if (unitMisses(f)) continue;
      const up = party.filter(h => h.hp > 0), front = up.filter(h => !isRanged(h)), pool = front.length ? front : up;
      const taunters = pool.filter(h => h.buffs?.taunt?.left > 0);
      const tg = taunters.length && random() < 0.85 ? dgPick(taunters, random()) : (pool.length ? dgPick(pool, random()) : null); if (!tg) break;
      const rawDmg = rawDefMitigate(f.attack * unitAtkMult(f), tg.defense * unitDefMult(tg));
      const { dmg, prevented } = mitigate(tg, rawDmg, !!f.ranged);
      // 緊急撤退(2026-11-17):這一擊會打倒人 → 小隊在挨打前撤退(同 retreatDungeon:本層沒有獎勵、冷卻 10 秒、帳本不記)。
      if (dmg >= tg.hp) { endDungeon(false, true, `${tg.name}快撐不住了，小隊從地下城第 ${d.floor} 層緊急撤退（本層沒有獎勵）。`); return; }
      tg.hp -= dmg;
      if (prevented > 0) { recordShield(tg, prevented, { show: false }); dgEvent('block', f.id, tg.id, prevented, f.ranged ? f.type : null); }   // 地下城條上浮「減免 N」
      const totalThorns = (tg.buffs?.thorns?.left > 0 ? tg.buffs.thorns.val : 0) + (tg.thorns || 0);
      if (!f.ranged && totalThorns > 0) f.hp = Math.max(0, f.hp - Math.max(1, Math.round(dmg * totalThorns)));
      dgEvent('hurt', f.id, tg.id, dmg, f.ranged ? f.type : null);
    }
    dgSync();
  }

  // 2026-11-16 平衡:競技場原本 10 勝後對手不再變強、獎勵最多 240 金 → 中期以後等於沒用。
  //   改成天梯:對手一路變強到第 ARENA_CAP 勝,獎勵跟著勝場成長,每 5 勝另給星晶;參賽獵人的經驗也跟著變多。
  const ARENA_CAP = 40;
  // 2026-11-18 競技場整備時間(docs/BALANCE.md「競技場整備時間」):原本每場打完只整備 25 秒,模擬器一有空就按 →
  //   一場約 50 秒(集結 10 + 對戰 11 + 整備 25 +回村辦事),推薦隊伍永遠是「不在地下城、每秒傷害最高」的三人 = 野外最強的三人,
  //   他們一整天都在「回村 → 被叫去競技場 → 回村」,從沒完整出去打過一趟(7 天 35 場,三分之一是從首領戰被拉走的)。
  //   地下城又帶走另外三位強者,野外只剩弱的打不死首領:討伐每次拖到 210 秒逾時、35 秒後再召喚 → 第 2–5 天每天 240 秒裡有 210 秒全員圍著首領轉,
  //   seed 1 第 7 天村莊擊倒 88(不打競技場 437)、首領章(第 6 章)卡到第 6 天。
  //   改成整備 ARENA_COOLDOWN 秒(半天):打完的三人有時間去療傷、出門打一整趟;一天約 1.7 場(原本 5 場)。
  //   另外首領討伐進行中不能開賽(startArena):討伐要所有村外獵人一起上,競技場不能把打得動首領的人從王身邊拉走。
  //   第三條:模擬對戰的傷不帶出場 —— 賽後三人回滿生命(修煉地幫忙包紮)。原本打完只保底 35%,
  //   剛出場的三人常常半血以下,要先回村療傷、也排不進地下城推薦隊伍(推薦看血量),等於又少打一趟。
  //   (也試過「回到開賽時的生命」,要多存一個欄位,10 seed 結果沒有比較好,見 BALANCE.md)
  //   只有用到競技場時才會走到這幾條規則 → 不打競技場的局逐位元不變。
  const ARENA_COOLDOWN = 120;
  // 2026-11-24 限時:開打後 ARENA_FIGHT_LIMIT 秒沒打倒對手算落敗(原本 120 秒含集結,從遠處走回來的隊伍少打十幾秒、勝算也算不準);集結超過 ARENA_GATHER_LIMIT 秒也算落敗(走不到)
  const ARENA_FIGHT_LIMIT = 120, ARENA_GATHER_LIMIT = 120;
  // 2026-11-17:對手強度不再停在第 40 勝(獎勵仍封頂在第 40 勝)→ 舊版 40 勝後對手不變強,模擬 30 天 158 勝 0 敗、每場穩拿最高獎勵;
  //   前 40 勝照舊;之後對手生命每勝 ×ARENA_HP_GROWTH、攻擊 ×ARENA_ATK_GROWTH(2026-11-24 起 1.03／1.02,原本 1.08／1.05),隊伍爬到自己的極限就會輸,要更強(轉世、換裝)才能繼續贏
  // 2026-11-18 對手曲線(docs/BALANCE.md「競技場對手曲線」):原本每勝生命 +130、攻擊 +3 是直線,隊伍每秒傷害卻跟等級平方一起長 →
  //   第 11 天起每場 2 秒打完、三人幾乎沒掉血,30 天 48 勝 0 敗。改成二次曲線,第 w 勝約是「Lv.3w 的三人打 20–30 秒、打完剩一點血」:
  //   3 seed 第 15 天 21–23 勝(跟原本差不多),第 20–23 天開始會輸,第 30 天卡在 38–39 勝,要轉世/換裝才爬得上去。第 0 勝不變。 一場變長,最強三人少打一段野外 → 參賽經驗 80+15w 改 80+30w 補回來(第 15 天最高等級 82.8 → 82.5)。
  // 2026-11-24(B2,使用者選 a:放緩 40 勝後的對手成長):原本每勝 生命 ×1.08、攻擊 ×1.05 → 對手綜合強度每勝 ×1.13,從「勝算 90%」到「10%」只隔 1 勝(懸崖),
  //   轉世一次只多爬 3–4 勝。改成 ×1.03／×1.02(每勝 ×1.05,略低於第 40 勝前的二次曲線斜率):同一隊從 90% 掉到 10% 要 3–4 勝,轉世一次多爬約 10 勝。
  //   模擬(共用對戰核心 arenaFight,docs/BALANCE.md「競技場 40 勝後的對手成長」):報告隊(轉 1)勝算 <50% 從第 50 勝 → 第 65 勝;再轉世 3 次 第 59 → 88 勝。
  const ARENA_HP_GROWTH = 1.03, ARENA_ATK_GROWTH = 1.02;
  const arenaFoeHp = w => { const c = Math.min(ARENA_CAP, w); return Math.round((720 + 750 * c + 40 * c * c) * ARENA_HP_GROWTH ** Math.max(0, w - ARENA_CAP)); }, arenaFoeAtk = w => { const c = Math.min(ARENA_CAP, w); return Math.round((21 + 5.4 * c + 0.047 * c * c) * ARENA_ATK_GROWTH ** Math.max(0, w - ARENA_CAP)); };
  function endArena(won) {
    const a = state.arena; a.active = false; a.cooldown = ARENA_COOLDOWN; a.phase = won ? '勝利' : '落敗';
    const w0 = a.wins, wCap = Math.min(ARENA_CAP, w0);
    a.reward = won ? 90 + wCap * 25 : 0;
    const gems = won && (w0 + 1) % 5 === 0 ? 2 + Math.floor(w0 / 10) : 0;
    if (won) { a.wins++; state.gold += a.reward; state.gems += gems; } else a.losses++;
    a.xpEach = 0;   // 2026-12-25 修正與 arenaReward() 預覽差 30 的 off-by-one：結算與預覽皆以獲勝前勝場 w0 計算
    for (const h of state.hunters.filter(h => a.hunterIds.includes(h.id))) {
      h.task = null; h.hp = h.maxHp; if (won) { h.gold += Math.round(25 * (1 + (h.goldPct || 0))); const xp = h.level >= 100 ? 0 : Math.round((80 + wCap * 30) * (1 + (h.xpPct || 0))); a.xpEach = Math.max(a.xpEach, xp); gainXp(h, xp); } returnToTown(h, 'arena');
    }
    if (won && a.wins > ARENA_CAP && a.wins % 10 === 0) {
      const aGear = rollGearDrop('dungeon'); if (aGear) grantGear(aGear, `競技場第 ${a.wins} 勝里程碑寶箱`, GEAR_TIER_MAX);
    }
    log(`競技場模擬對戰${won ? `獲勝（第 ${a.wins} 勝），村莊獲得 ${a.reward} 金幣${gems ? `與 ${gems} 星晶` : ''}` : '落敗，隊伍已安全撤回'}。`, won ? 'success' : 'warning');
  }

  // 2026-12-25 競技場與野外／地下城統一共用 attackInterval
  const arenaInterval = h => attackInterval(h);
  // 2026-11-24 技能傷害單一入口(競技場實戰、競技場勝算預估、地下城共用):攻擊 × 狀態(詛咒)× 技能倍率 × 其他加成。
  //   學院等級加成(C3)已在 createGame 開頭的 skillSlotMult 包裝裡乘上(地圖、地下城、競技場實戰與預估都經過它),這裡不要再乘一次。
  function skillHitDmg(h, m, extra = 1) { return Math.max(1, Math.round(h.attack * unitAtkMult(h) * m * extra)); }
  // 2026-11-24 競技場對戰核心(B4):實戰 stepArena 與勝算預估 arenaOdds 跑同一支,技能/狀態/聖盾減傷/荊棘/傷害/出手時序全部一樣。
  //   a = 對戰狀態 { enemyHp, enemyMaxHp, attackTimer, wins, time }(實戰傳 state.arena;預估傳一份複本);
  //   party = 三位參賽者(實戰是真的獵人;預估是 arenaClone 複本);rnd = 亂數(實戰 random;預估用固定種子的獨立亂數,不動遊戲亂數);
  //   fx = 要不要出特效(預估一律 false → 不發 id、不碰 state.effects)。
  //   呼叫前:每位參賽者的 attackTimer 已扣過這一步的 dt(實戰在 step() 的獵人迴圈扣,預估在 arenaOdds 迴圈裡扣,順序相同)。
  //   回傳 true = 打贏、false = 落敗(全倒或超過 ARENA_FIGHT_LIMIT)、null = 還在打。
  function arenaFight(a, party, dt, rnd, fx) {
    a.time += dt;
    const alive = party.filter(h => h.hp > 0);
    if (!alive.length || a.time >= ARENA_FIGHT_LIMIT) return false;
    const hp0 = () => Math.max(1, a.enemyMaxHp || 1);
    // 2026-12-25 競技場對手也支援易傷(vuln)與持續傷害(bleeding/burning/poisoned)
    if (a.foeBuffs) { for (const k of Object.keys(a.foeBuffs)) { a.foeBuffs[k].left -= dt; if (a.foeBuffs[k].left <= 0) delete a.foeBuffs[k]; } }
    if (a.foeDots) {
      for (const k of Object.keys(a.foeDots)) {
        const s = a.foeDots[k]; s.left -= dt; s.tick = (s.tick || 0) + dt;
        while (s.tick >= 1 && a.enemyHp > 0) {
          s.tick -= 1;
          const d = k === 'bleeding' ? Math.max(1, Math.round(s.atk * 0.28 * (s.stacks || 1)))
            : k === 'burning' ? Math.max(1, Math.round(s.atk * 0.32))
            : Math.max(1, Math.min(Math.round(s.atk * 1.0), Math.round(hp0() * 0.012)));
          a.enemyHp = Math.max(0, a.enemyHp - d);
          if (a.enemyHp <= 0) return true;
        }
        if (s.left <= 0) delete a.foeDots[k];
      }
    }
    const arenaFoeVuln = () => 1 + (a.foeBuffs?.vuln?.left > 0 ? a.foeBuffs.vuln.val : 0) + (a.foeDots?.burning ? 0.1 : 0) + (a.foeBuffs?.cursed?.left > 0 ? 0.12 : 0);
    for (const h of alive) {
      tickUnitStatuses(h, dt, false, true);
      if (h.hp <= 0) continue;   // 持續傷害剛打倒(見 tickUnitStatuses 的競技場/地下城分支):這一步不再出手
      tickSlotCds(h, dt);
      if (h.attackTimer !== 0) continue;
      const cds = ensureCds(h), skills = unlockedSkills(h), up = alive.filter(u => u.hp > 0);
      let usedSkill = false;
      for (let i = skills.length - 1; i >= 0; i--) {
        const sk = skills[i];
        if (cds[sk.slot] > 0) continue;
        if (sk.kind === 'allyHeal' || sk.kind === 'revive') {
          const below = sk.kind === 'revive' ? 0.55 : (sk.below ?? 0.85);
          const low = (sk.cleanse && up.find(hasDebuff))
            || up.filter(u => u.hp < u.maxHp * below).sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp)[0];
          if (!low) continue;
          const hm = 1 + (h.healPct || 0), recipients = sk.singleTarget ? [low] : up;
          for (const u of recipients) {
            const ratio = u === low ? (sk.heal || .24) : (sk.heal || .24) * 0.6;
            const hv = Math.max(2, Math.round(u.maxHp * ratio * hm));
            u.hp = Math.min(u.maxHp, u.hp + hv);
            if (sk.cleanse) clearDebuffs(u);
            if (sk.teamAtkBonus && sk.teamAtkDur) applyBuff(u, 'atkUp', sk.teamAtkBonus, sk.teamAtkDur);
          }
          const v = Math.max(2, Math.round(low.maxHp * (sk.heal || .24) * hm));
          setSlotCd(h, sk.slot, skillSlotCd(h, sk)); h.attackTimer = arenaInterval(h);
          if (fx) effect('heal', low, { text: `+${v}`, color: '#9cf09a' });
          usedSkill = true; break;
        }
        if (sk.kind === 'allyShield' || sk.kind === 'heal') {
          const v = Math.max(2, Math.round(h.maxHp * (sk.heal || .2))); h.hp = Math.min(h.maxHp, h.hp + v);
          const shVal = Math.min(0.6, (sk.shieldDr || 0) + (h.shieldBonus || 0));
          if (shVal > 0 && sk.shieldDur) for (const u of up) applyBuff(u, 'shield', shVal, sk.shieldDur);
          setSlotCd(h, sk.slot, skillSlotCd(h, sk)); h.attackTimer = arenaInterval(h);
          if (fx) effect('heal', h, { text: `+${v}`, color: '#9cf09a' });
          usedSkill = true; break;
        }
        if (sk.kind === 'selfBuff') {
          if (sk.rangedDr && sk.buffDur) applyBuff(h, 'rangedDr', sk.rangedDr, sk.buffDur);
          if (sk.chargeBonus && sk.buffDur) applyBuff(h, 'charge', sk.chargeBonus, sk.buffDur);
          setSlotCd(h, sk.slot, skillSlotCd(h, sk)); h.attackTimer = arenaInterval(h); usedSkill = true; break;
        }
        if (sk.mult) {
          let m = skillSlotMult(h, sk), forceCrit = false;
          if (h.buffs?.charge?.left > 0) { m *= 1 + (h.buffs.charge.val || 0.5); forceCrit = true; delete h.buffs.charge; }
          if (sk.lowHpScale) m *= (1 + Math.max(0, 1 - h.hp / Math.max(1, h.maxHp)) * sk.lowHpScale);
          if (sk.execBelow && sk.execMult && a.enemyHp / hp0() < sk.execBelow) m = skillSlotMult(h, { ...sk, mult: sk.execMult });
          if (sk.nukeChance && (h.rebirths || 0) >= 1 && rnd() < sk.nukeChance) m *= 1.25;
          if (sk.selfStatus && sk.selfStatusDur) applyStatus(h, sk.selfStatus, sk.selfStatusDur, h, false);
          if (sk.thornsPct && sk.thornsDur) applyBuff(h, 'thorns', sk.thornsPct, sk.thornsDur);
          if (sk.teamHaste && sk.teamHasteDur) for (const u of up) applyBuff(u, 'haste', sk.teamHaste, sk.teamHasteDur);
          const defFactor = sk.armorPen ? (1 + sk.armorPen * 0.35) : 1;
          const critMult = forceCrit ? (heroCritMult(h) + 0.2) : (rollCrit(h, rnd) ? heroCritMult(h) : 1);
          const dmg = skillHitDmg(h, m, defFactor * arenaFoeVuln() * critMult);
          a.enemyHp = Math.max(0, a.enemyHp - dmg);
          if (sk.breakVuln && sk.breakDur) { a.foeBuffs = a.foeBuffs || {}; a.foeBuffs.vuln = { val: Math.max(a.foeBuffs.vuln?.val || 0, sk.breakVuln), left: sk.breakDur }; }
          if (sk.kind === 'timeStop' && sk.vulnBonus) { a.foeBuffs = a.foeBuffs || {}; a.foeBuffs.vuln = { val: Math.max(a.foeBuffs.vuln?.val || 0, sk.vulnBonus), left: (sk.stopDur || 2.5) + 0.5 }; }
          if (sk.status === 'cursed' && sk.statusDur) { a.foeBuffs = a.foeBuffs || {}; a.foeBuffs.cursed = { val: 0.12, left: sk.statusDur }; }
          if ((sk.status === 'bleeding' || sk.status === 'burning' || sk.status === 'poisoned') && sk.statusDur) {
            a.foeDots = a.foeDots || {};
            const prev = a.foeDots[sk.status];
            a.foeDots[sk.status] = { left: Math.max(prev?.left || 0, sk.statusDur), atk: Math.max(prev?.atk || 0, h.attack), stacks: sk.status === 'bleeding' ? Math.min(2, (prev?.stacks || 0) + 1) : 1, tick: prev?.tick || 0 };
          }
          if (sk.selfHealPct) {
            const hv = Math.max(2, Math.round(h.maxHp * sk.selfHealPct));
            h.hp = Math.min(h.maxHp, h.hp + hv); if (fx) effect('heal', h, { text: `+${hv}`, color: '#9cf09a' });
          }
          if (sk.allyLifesteal && dmg > 0) {
            const low = up.slice().sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp)[0] || h;
            const hv = Math.max(2, Math.round(dmg * sk.allyLifesteal));
            low.hp = Math.min(low.maxHp, low.hp + hv); if (fx) effect('heal', low, { text: `+${hv}`, color: '#9cf09a' });
          }
          setSlotCd(h, sk.slot, skillSlotCd(h, sk)); h.attackTimer = arenaInterval(h);
          if (fx) effect('slash', door('training'), { value: dmg, crit: critMult > 1 });
          if (a.enemyHp <= 0) return true;
          usedSkill = true; break;
        }
      }
      if (usedSkill) continue;
      h.attackTimer = arenaInterval(h);
      const bCrit = rollCrit(h, rnd) ? heroCritMult(h) : 1;
      const bDmg = Math.max(1, Math.round(h.attack * unitAtkMult(h) * arenaFoeVuln() * bCrit));
      a.enemyHp = Math.max(0, a.enemyHp - bDmg); if (fx) effect('slash', door('training'), { value: bDmg, crit: bCrit > 1 });
      if (h.lifesteal > 0 && bDmg > 0 && h.hp > 0 && h.hp < h.maxHp) h.hp = Math.min(h.maxHp, h.hp + Math.max(1, Math.round(bDmg * h.lifesteal)));
      if (a.enemyHp <= 0) return true;
    }
    a.attackTimer = Math.max(0, a.attackTimer - dt);
    if (a.attackTimer === 0) {
      a.attackTimer = 1.1;
      const up = party.filter(h => h.hp > 0); if (!up.length) return false;
      const target = up[Math.floor(rnd() * up.length)];
      const raw = rawDefMitigate(arenaFoeAtk(a.wins) * (a.foeBuffs?.cursed?.left > 0 ? 0.88 : 1), target.defense * unitDefMult(target));
      const { dmg: damage, prevented } = mitigate(target, raw, false);
      target.hp = Math.max(0, target.hp - damage); if (fx) effect('hit', target, { value: damage });
      recordShield(target, prevented, { show: fx });
      const arenaThorns = (target.buffs?.thorns?.left > 0 ? target.buffs.thorns.val : 0) + (target.thorns || 0);
      if (arenaThorns > 0) {
        const ref = Math.max(1, Math.round(damage * arenaThorns));
        a.enemyHp = Math.max(0, a.enemyHp - ref);
        if (a.enemyHp <= 0) return true;
      }
      if (target.hp === 0) { target.status = '模擬對戰倒下'; target.route = []; }
    }
    return null;
  }
  function stepArena(dt) {
    const a = state.arena; if (!a.active) return;
    const party = state.hunters.filter(h => a.hunterIds.includes(h.id));
    if (a.phase === '集結中') {
      a.time += dt;
      if (!party.some(h => h.hp > 0) || a.time >= ARENA_GATHER_LIMIT) { endArena(false); return; }
      if (party.some(h => h.hp > 0 && h.route.length)) return;
      // 2026-11-24:限時從「開打」才起算(跟地下城一樣)→ 從遠處狩獵區走回來的隊伍不會少打幾秒,勝算預估也才算得準
      a.phase = '對戰中'; a.time = 0; for (const h of party) if (h.hp > 0) h.status = '競技場模擬對戰';
      return;
    }
    const r = arenaFight(a, party, dt, random, true);
    if (r !== null) endArena(r);
  }
  // ── 競技場勝算預估(2026-11-24,B4):見 API arenaOdds ──
  // 參賽者的「預估用快照」:只取會影響對戰的欄位,技能冷卻／增益／異常狀態的剩餘秒數取整秒(往上),
  //   快取鍵與試打用的是同一份快照 → 數字只隨快照改變,不會因為冷卻每幀在跑就跳動。
  const ceilS = v => Math.ceil(Math.max(0, Number(v) || 0));
  function arenaSnap(h) {
    const cds = Array.isArray(h.skillCds) && h.skillCds.length >= 4 ? h.skillCds : [h.skillCd ?? 3, 4, 5, 8];
    const cd0 = h._skillCdShadow !== undefined && h.skillCd !== h._skillCdShadow ? Math.max(0, Number(h.skillCd) || 0) : cds[0];
    const buffs = {}, statuses = {};
    for (const [k, b] of Object.entries(h.buffs || {})) if (b?.left > 0) buffs[k] = { val: b.val, left: ceilS(b.left), at: 0, prevented: 0 };
    for (const [k, st] of Object.entries(h.statuses || {})) if (STATUS_DEFS[k] && st?.left > 0) statuses[k] = { left: ceilS(st.left), stacks: st.stacks || 1, atk: st.atk || 0, srcId: null, tick: 0, stamp: 0 };
    return { id: h.id, hp: Math.max(0, h.hp), maxHp: h.maxHp, attack: h.attack, defense: h.defense, classId: h.classId, spec: h.spec, trait: h.trait, level: h.level,
      skillLevel: h.skillLevel, rebirths: h.rebirths || 0, wt: heroWeaponType(h), cds: [ceilS(cd0), ceilS(cds[1]), ceilS(cds[2]), ceilS(cds[3])], buffs, statuses };
  }
  // 試打用的分身:原獵人的淺複本(裝備、流派等唯讀欄位照用)+ 快照裡會被對戰改到的欄位(各自一份,不寫回原獵人)
  function arenaClone(h, sn) {
    const c = { ...h, hp: sn.hp, task: 'arena', route: [], attackTimer: 0, skillCds: [...sn.cds], buffs: {}, statuses: {} };
    c.skillCd = c.skillCds[0]; c._skillCdShadow = c.skillCds[0];
    for (const [k, b] of Object.entries(sn.buffs)) c.buffs[k] = { ...b };
    for (const [k, st] of Object.entries(sn.statuses)) c.statuses[k] = { ...st };
    return c;
  }
  const ARENA_ODDS_TRIALS = 60, ARENA_ODDS_DT = 0.1, ARENA_ODDS_SEED = 20261118;
  let arenaOddsCache = { key: '', value: null };
  // 一場試打:跟實戰一樣每步先扣出手計時(step() 的獵人迴圈),再跑 arenaFight。開打時出手計時當 0(集結至少走好幾步,計時早就歸零)。
  function arenaTrial(party, snaps, wins, rnd) {
    const team = party.map((h, i) => arenaClone(h, snaps[i])), max = arenaFoeHp(wins);
    const a = { enemyHp: max, enemyMaxHp: max, attackTimer: 1.5, wins, time: 0 };
    for (;;) {
      for (const u of team) u.attackTimer = Math.max(0, u.attackTimer - ARENA_ODDS_DT);
      const r = arenaFight(a, team, ARENA_ODDS_DT, rnd, false);
      if (r !== null) return { won: r, time: a.time };
    }
  }
  function arenaPredict(party, wins = state.arena.wins, trials = ARENA_ODDS_TRIALS) {
    const snaps = party.map(arenaSnap);
    const key = JSON.stringify([wins, trials, state.difficulty, state.buildings, snaps]);
    if (arenaOddsCache.key === key) return { ...arenaOddsCache.value };
    let seed = ARENA_ODDS_SEED, won = 0, winTime = 0;
    const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let n = 0; n < trials; n++) { const r = arenaTrial(party, snaps, wins, rnd); if (r.won) { won++; winTime += r.time; } }
    const value = { win: Math.round(won / trials * 100), sec: won ? Math.ceil(winTime / won) : 0 };
    arenaOddsCache = { key, value };
    return { ...value };
  }

  // ── 手動操控(設定 → 手動操控):玩家直接操縱一位獵人在野外走動、打怪 ──
  // state.pilot = {id, dx, dz, atk, readyAt, lockUntil, faceX, faceZ}；被操控的獵人跳過 AI，移動與出手都由玩家決定。
  function pilotStep(dt) {
    const pilot = state.pilot; if (!pilot) return false;
    const h = state.hunters.find(q => q.id === pilot.id);
    if (!h || h.hp <= 0) { state.pilot = null; return false; }
    h.task = 'pilot'; h.status = '手動操控'; h.route = []; h.rallying = false; h.targetId = null;
    const len = Math.hypot(pilot.dx || 0, pilot.dz || 0);
    // 2026-11-15 起可以斜走:搖桿/方向鍵的方向就是移動方向(不量化);畫面上的動畫方向由 pixel-world 依 4 象限決定。
    // 面向(faceX/faceZ)= 最後一次「真的走動」的方向,不是搖桿現在指的方向。
    // 所以:站着推搖桿不會轉向、攻擊僵直中也一直維持攻擊前的面向;要轉向就得真的走起來(見下面的移動區塊)。
    // 出手:隨時都能打(附近沒有魔物也照樣播攻擊動作,只是不算傷害)。
    // 節奏:PILOT_ATTACK.cd = 兩次出手最短間隔;出手後 lockUntil 之前(動作 + 收招僵直)不能走。
    if (pilot.atk) {
      pilot.atk = false;
      if (state.time >= (pilot.readyAt ?? 0)) {
        const noCd = !!state.settings?.pilotNoCd;
        pilot.readyAt = state.time + (noCd ? 0.14 : PILOT_ATTACK.cd);
        pilot.lockUntil = state.time + (noCd ? 0.06 : (PILOT_ATTACK.anim + PILOT_ATTACK.recover));
        h.attackTimer = Math.max(h.attackTimer || 0, 0);
        const foes = (state.enemies || []).filter(e => e.hp > 0 && e.type !== 'boss').sort((a, b) => distance(h, a) - distance(h, b));
        const target = foes[0], inRange = !!target && distance(h, target) <= 3.2;
        // 動作方向:有 3.2 格內的魔物就朝它,沒有就往最後走的方向揮(空揮也要有動作)。
        h.atkAt = state.time;
        h.atkX = inRange ? target.x : h.x + (pilot.faceX ?? 1);
        h.atkZ = inRange ? target.z : h.z + (pilot.faceZ ?? 0);
        if (h.classId === 'sorcerer') {   // 法師:發出真的會飛的魔法球(PILOT_ORB),路徑上碰到的魔物都打;沒有目標就朝目前面向的角度飛(投射物直飛,不量化)
          const l = Math.hypot(h.atkX - h.x, h.atkZ - h.z) || 1, dx = (h.atkX - h.x) / l, dz = (h.atkZ - h.z) / l, range = CLASS.sorcerer?.range || 4.5;
          const crit = rollCrit(h), damage = Math.max(1, Math.round(h.attack * (crit ? heroCritMult(h) : 1)));
          (state.shots ??= []).push({ x: h.x, z: h.z, dx, dz, left: range, ownerId: h.id, dmg: damage, crit, hit: [] });
          effect('spell', { x: h.x + dx * range, z: h.z + dz * range }, { sourceX: h.x, sourceZ: h.z, delay: range / PILOT_ORB.speed, cls: h.classId, value: 0, noImpact: true });   // 飛行畫面(同速度);命中由 stepShots 判定
        } else if (h.classId === 'archer') {   // 弓箭手:真的把箭射出去,碰到魔物才算命中、才扣血
          const near = foes.find(e => distance(h, e) <= (h.range || 7.5)) || null;
          const ax = near ? near.x : h.x + (pilot.faceX ?? 1), az = near ? near.z : h.z + (pilot.faceZ ?? 0);
          h.atkX = ax; h.atkZ = az;
          const l = Math.hypot(ax - h.x, az - h.z) || 1, dx = (ax - h.x) / l, dz = (az - h.z) / l;   // 箭直飛向目標(不量化)
          const crit = rollCrit(h), damage = Math.max(1, Math.round(h.attack * (h.satiety < 15 || h.stamina < 15 ? 0.6 : 1) * (crit ? heroCritMult(h) : 1)));
          (state.shots ??= []).push({ x: h.x, z: h.z, dx, dz, left: CLASS.archer?.range || 7.5, ownerId: h.id, dmg: damage, crit, hit: [], kind: 'arrow', speed: 18 });
        } else if (inRange) {
          const crit = rollCrit(h), damage = Math.max(1, Math.round(h.attack * (crit ? heroCritMult(h) : 1)));
          const { kind, delay } = attackFx(h.classId);
          h.atkHitAt = state.time + delay;   // 只給畫面:這一擊自己的命中時刻(紙娃娃的命中格要對自己的)
          // 出手當下只送視覺起手特效(刀光／法球起飛)，真正扣血、受擊閃白與跳字等 landEnemyHits 到點結算
          effect(kind, target, { sourceX: h.x, sourceZ: h.z, value: 0, noImpact: true, targetId: target.id, delay, cls: h.classId, crit });
          pendingEnemyHits.push({ kind: 'basic', impactKind: kind, enemyId: target.id, attackerId: h.id, isWanderer: false, damage, applyWake: true, at: state.time + delay, fromX: h.x, fromZ: h.z, cls: h.classId, crit });
        }
      }
    }
    // 僵直:攻擊動作 + 收招期間推搖桿也不走(走位要等僵直結束;輸入不用重按,時間到就繼續走)
    if (state.time < (pilot.lockUntil ?? 0)) return true;
    if (len > 0.01) {
      const sx = h.x, sz = h.z;
      const sp = (CLASS[h.classId]?.speed || 2.2) * 1.15 * (h.mount ? MOUNT_SPEED_MULT : 1), nx = pilot.dx / len * sp * dt, nz = pilot.dz / len * sp * dt;
      const ok = (x, z) => walkable(x, z) && !blocked({ x, z });
      const hb = propAlong(h, { x: h.x + nx, z: h.z + nz }), slid = hb ? propSlide(h, hb, nx, nz, Math.hypot(nx, nz), q => ok(q.x, q.z)) : null;
      if (hb) { if (slid) { h.x = slid.x; h.z = slid.z; } }   // 2026-11-28:撞到地圖物件 → 沿外框繞過去
      else if (ok(h.x + nx, h.z + nz)) { h.x += nx; h.z += nz; }
      else if (ok(h.x + nx, h.z)) h.x += nx;   // 撞牆:沿著牆滑(只走 x 或只走 z)
      else if (ok(h.x, h.z + nz)) h.z += nz;
      // 只把「實際走的方向」記成面向(撞牆完全走不動就不轉向)
      const mx = h.x - sx, mz = h.z - sz, ml = Math.hypot(mx, mz);
      if (ml > 1e-6) { pilot.faceX = mx / ml; pilot.faceZ = mz / ml; }
      const region = regionAt(h.x, h.z); if (region && region.id !== 'village') state.region = region.id;
    }
    return true;
  }

  // 手動操控法師的魔法球:沿直線飛,每一步掃「魔物到這段路徑的距離 ≤ 作用半徑」,每隻只打一次(穿透),飛完射程就消失。
  // 命中時才扣血、才出命中特效與傷害數字(位置在魔物身上)。王不算(手動出手本來就不瞄準王)。
  // 遠程魔物的飛行物:丟出去時記下來,飛到的那一刻才扣血(不存檔;讀檔時還在飛的就算了)。
  // 目標已倒下、進了地下城／競技場就作廢。
  // 2026-12-07 英雄／流浪英雄／技能／魅惑魔物打向魔物的延遲命中佇列(不存檔，讀檔時清空)：
  // 必須等揮砍／飛行箭矢／魔法球／技能動畫真正擊中魔物那一刻才扣血、觸發受擊閃白、上狀態、擊退與結算死亡獎勵。
  const pendingEnemyHits = [];
  function clearPendingHits() { pendingEnemyHits.length = 0; pendingHits.length = 0; }
  function landEnemyHits() {
    if (!pendingEnemyHits.length) return;
    const due = [];
    for (let i = 0; i < pendingEnemyHits.length; ) {
      if (state.time >= pendingEnemyHits[i].at - 1e-9) {
        due.push(pendingEnemyHits[i]);
        pendingEnemyHits.splice(i, 1);
      } else {
        i++;
      }
    }
    if (due.length > 1) due.sort((a, b) => a.at - b.at);
    const lifestealCasts = new Set();
    for (const ph of due) {
      if (ph.kind === 'taunt') {
        const h = state.hunters.find(u => u.id === ph.attackerId);
        if (!h || h.hp <= 0) continue;
        const ids = ph.tauntIds ? new Set(ph.tauntIds) : null;
        for (const e of state.enemies) {
          if (e.hp > 0 && !e.rewarded && (ids ? ids.has(e.id) : distance(e, ph.aimPt) <= ph.radius)) {
            e.tauntBy = h.id; e.tauntUntil = state.time + 4.0; e.slotFor = h.id; e.engaged = true; e.hitAt = state.time;
          }
        }
        continue;
      }
      const e = state.enemies.find(q => q.id === ph.enemyId);
      if (!e || e.hp <= 0 || e.rewarded) continue;
      if (ph.kind === 'charmed') {
        e.hp -= ph.damage; e.hitAt = state.time; e.hitFromX = ph.fromX; e.hitFromZ = ph.fromZ;
        effect('dot', e, { value: ph.damage, color: '#ff8cc8' });
        if (e.hp <= 0) {
          const src = state.hunters.find(q => q.id === ph.srcId) || state.hunters[0] || null;
          if (src) rewardEnemy(e, src);
          else { e.rewarded = true; e.hp = 0; effect('death', e, { bodyType: e.type, delay: 0 }); }
        }
        continue;
      }
      if (ph.kind === 'basic') {
        const attacker = ph.isWanderer
          ? (state.wanderers || []).find(w => w.id === ph.attackerId)
          : state.hunters.find(h => h.id === ph.attackerId);
        if (!attacker) continue;
        let dmg = ph.damage;
        if (ph.applyWake) {
          const wake = consumeWakeShatter(e, false);
          const bossMult = e.type === 'boss' && !ph.isWanderer && attacker.bossDmg > 0 ? (1 + attacker.bossDmg) : 1;
          dmg = Math.max(1, Math.round(dmg * wake * unitVulnMult(e) * bossMult));
        }
        e.hitAt = state.time; e.hitFromX = ph.fromX; e.hitFromZ = ph.fromZ;
        e.hp -= dmg;
        // 2026-12-15 打擊回饋:近戰普攻(slash/hit)帶命中火花、粒子與短停格;箭/法球/聖光不算
        const melee = ph.impactKind === 'slash' || ph.impactKind === 'hit';
        // sourceX/sourceZ 放在魔物身上，pixel-world 只畫傷害跳字與箭矢命中火花，不會重播起手刀光／法球
        effect(ph.impactKind || 'hit', e, { sourceX: e.x, sourceZ: e.z, value: dmg, targetId: e.id, delay: 0, cls: ph.cls, crit: ph.crit, basicMelee: melee, spark: melee });
        // 打擊回饋・擊退:往打來方向的背後推一小段(0.45 格,暴擊 0.75,約同「弧光斬」的 0.6);不推屍體、不推首領,撞牆/村裡/出區由 pushUnit 擋住
        if (melee && e.hp > 0 && state.settings?.feel?.knockback !== false) {
          const kb = ph.crit ? 0.75 : 0.45;
          if (Math.hypot(e.x - ph.fromX, e.z - ph.fromZ) > 1e-6) pushUnit(e, e.x - ph.fromX, e.z - ph.fromZ, kb);
        }
        if (!ph.isWanderer && attacker.hp > 0) {
          const ls = (attacker.classId === 'darkknight' ? 0.08 : 0) + (attacker.lifesteal || 0);
          if (ls > 0 && dmg > 0) attacker.hp = Math.min(attacker.maxHp, attacker.hp + Math.max(1, Math.round(dmg * ls)));
        }
        if (e.hp <= 0) {
          if (ph.isWanderer) {
            wandererLoot(e, attacker);
            attacker.xp += 12; state.wanderKills = (state.wanderKills || 0) + 1;
            while (attacker.xp >= 40 && attacker.level < 60) { attacker.xp -= 40; attacker.level++; updateStats(attacker, true); }
          } else {
            rewardEnemy(e, attacker);
          }
        }
        continue;
      }
      if (ph.kind === 'skill') {
        const h = state.hunters.find(u => u.id === ph.attackerId);
        if (!h) continue;
        const sk = ph.sk, isBoss = e.type === 'boss';
        let m = ph.mult;
        if (sk.falloff && ph.idx > 0) m *= Math.pow(sk.falloff, ph.idx);
        if (sk.execBelow && sk.execMult && e.hp / Math.max(1, e.maxHp) < sk.execBelow) {
          m = skillSlotMult(h, { ...sk, mult: sk.execMult });
        }
        const wake = consumeWakeShatter(e, !!sk.finisher || m >= 1.8);
        const vuln = unitVulnMult(e);
        const defFactor = sk.armorPen ? (1 + sk.armorPen * 0.35) : 1;
        const isCrit = ph.forceCrit || rollCrit(h);
        const critBonus = ph.forceCrit ? (heroCritMult(h) + 0.2) : (isCrit ? heroCritMult(h) : 1);
        const bossMult = isBoss && h.bossDmg > 0 ? (1 + h.bossDmg) : 1;
        const dmg = Math.max(1, Math.round(ph.base * m * wake * vuln * defFactor * critBonus * bossMult));
        e.hitAt = state.time; e.hitFromX = ph.fromX; e.hitFromZ = ph.fromZ; e.hp -= dmg;
        effect('livefx', e, { fxId: ph.woundFxId, impact: sk.impact || null, spark: true, school: sk.school, sourceX: ph.fromX, sourceZ: ph.fromZ, tx: e.x, tz: e.z, value: dmg, targetId: e.id, actorId: e.id, delay: 0, crit: isCrit || !!sk.finisher, skill: true, finisher: !!sk.finisher, noShake: !!sk.impactFeel });
        if (e.hp > 0) {
          if (sk.status && sk.statusDur) applyStatus(e, sk.status, sk.statusDur, h, isBoss);
          if (sk.rootDur) applyBuff(e, 'rooted', 1, isBoss ? sk.rootDur * 0.4 : sk.rootDur);
          if (sk.kind === 'timeStop' && sk.stopDur) {
            if (!isBoss) applyBuff(e, 'timeStop', 1, sk.stopDur);
            if (sk.vulnBonus) applyBuff(e, 'vuln', sk.vulnBonus, sk.stopDur + 0.5);
          }
          if (sk.breakVuln && sk.breakDur) applyBuff(e, 'vuln', Math.max(e.buffs?.vuln?.left > 0 ? e.buffs.vuln.val : 0, sk.breakVuln), sk.breakDur);   // 破甲:受到傷害 +N%
          if (sk.knockback) pushUnit(e, e.x - ph.fromX, e.z - ph.fromZ, sk.knockback);
          if (sk.kind === 'pull' && sk.pullStrength) pushUnit(e, ph.aimPt.x - e.x, ph.aimPt.z - e.z, Math.min(sk.pullStrength, Math.max(0, distance(e, ph.aimPt) - 0.6)));
        } else {
          if (sk.killFxId) effect('livefx', e, { fxId: sk.killFxId, school: sk.school, sourceX: ph.fromX, sourceZ: ph.fromZ, tx: e.x, tz: e.z, actorId: e.id, bodyType: e.type, delay: 0.08, value: 0 });
          rewardEnemy(e, h);
          if (ph.castRef.killsReset && !ph.castRef.refunded) {
            ph.castRef.refunded = true;
            const cds = ensureCds(h);
            setSlotCd(h, 0, cds[0] * (1 - ph.castRef.killsReset));
          }
        }
        if (ph.castRef.selfHealPct && !ph.castRef.selfHealed && h.hp > 0) {
          ph.castRef.selfHealed = true;
          const v = Math.max(2, Math.round(h.maxHp * ph.castRef.selfHealPct));
          h.hp = Math.min(h.maxHp, h.hp + v);
          effect('heal', h, { delay: 0, text: `+${v}`, color: '#9cf09a' });
        }
        if (ph.castRef.allyLifesteal && dmg > 0) {
          ph.castRef.lifestealDmg += dmg;
          lifestealCasts.add(ph.castRef);
        }
      }
    }
    for (const ref of lifestealCasts) {
      const h = state.hunters.find(u => u.id === ref.casterId);
      if (!h) continue;
      const v = Math.max(2, Math.round(ref.lifestealDmg * ref.allyLifesteal));
      const low = healTarget(h, { below: 1.0 }) || h;
      if (low.hp > 0) {
        low.hp = Math.min(low.maxHp, low.hp + v);
        effect('heal', low, { delay: 0, text: `+${v}`, color: '#9cf09a' });
      }
    }
  }
  const pendingHits = [];
  function landHits() {
    if (!pendingHits.length) return;
    const due = [];
    for (let i = 0; i < pendingHits.length; ) {
      if (state.time >= pendingHits[i].at - 1e-9) {
        due.push(pendingHits[i]);
        pendingHits.splice(i, 1);
      } else {
        i++;
      }
    }
    if (due.length > 1) due.sort((a, b) => a.at - b.at);
    for (const ph of due) {
      const t = state.hunters.find(h => h.id === ph.id) || (state.wanderers || []).find(w => w.id === ph.id);
      if (!t || t.hp <= 0 || t.task === 'dungeon' || t.task === 'arena' || inVillage(t.x, t.z)) continue;
      // 近戰魔物若在揮擊尚未命中前就被擊倒，取消這一下未打中的揮擊；遠程已發射的飛行物照舊落地
      const atkE = ph.enemyId ? state.enemies.find(e => e.id === ph.enemyId && e.hp > 0 && !e.rewarded) : null;
      if (!ph.ranged && ph.enemyId && !atkE) continue;
      // 2026-12-07 英雄／流浪英雄受傷也必須等到魔物攻擊動畫／飛行物擊中那一刻才結算傷害、閃紅、跳字、音效與震動
      const raw = ph.atkPower != null
        ? rawDefMitigate(ph.atkPower, t.defense * unitDefMult(t))
        : ph.damage;
      const { dmg, prevented } = mitigate(t, raw, !!ph.ranged);
      t.hitAt = state.time; t.hitFromX = ph.fromX; t.hitFromZ = ph.fromZ; t.hp = Math.max(0, t.hp - dmg);
      effect('hit', t, { value: dmg, sourceX: ph.fromX, sourceZ: ph.fromZ, delay: 0, by: ph.by, ...(ph.ranged ? { color: '#ff8a6e' } : {}) });
      if (ph.by === 'boss') {
        const prev = state.shake;
        if (!(prev && prev.t === state.time && (prev.amp >= 5.5 || prev.delay > 0))) state.shake = { amp: 5.5, ms: 320, seq: (prev?.seq || 0) + 1, t: state.time };
      }
      recordShield(t, prevented);
      const totalThorns = (t.buffs?.thorns?.left > 0 ? t.buffs.thorns.val : 0) + (!wandererOf(t) ? (t.thorns || 0) : 0);
      if (!ph.ranged && totalThorns > 0 && atkE) {
        const ref = Math.max(1, Math.round(dmg * totalThorns));
        atkE.hp -= ref; effect('dot', atkE, { value: ref, color: '#9be15d' });
        if (atkE.hp <= 0) rewardEnemy(atkE, t);
      }
      if (t.hp === 0) { if (wandererOf(t)) downWanderer(t, { type: ph.by }); else died(t, ph.by); }
      else if (!wandererOf(t)) {
        // Phase 4: monster counter-statuses so cleanse & petrified shine
        if (ph.by === 'boss' && random() < 0.22) applyStatus(t, random() < 0.5 ? 'slowed' : 'poisoned', 2.5, { attack: raw });
        else if ((ph.by === 'yeti' || ph.by === 'snowman' || ph.by === 'icebeetle') && random() < 0.18) applyStatus(t, 'slowed', 1.8);
        else if ((ph.by === 'scorpion' || ph.by === 'shroom' || ph.by === 'vine') && random() < 0.18) applyStatus(t, 'poisoned', 2.8, { attack: raw });
        else if ((ph.by === 'boar' || ph.by === 'wolfman') && random() < 0.15) applyStatus(t, 'bleeding', 2.4, { attack: raw });
      }
    }
  }
  function stepShots(dt) {
    const shots = state.shots; if (!shots?.length) return;
    for (const s of shots) {
      if (s.wait > 0) { s.wait -= dt; if (s.wait > 1e-9) continue; s.wait = 0; launchShot(s); }   // 箭雨:還沒到放出格,先不飛、不判定
      const d = Math.min(s.left, (s.speed || PILOT_ORB.speed) * dt);
      const radius = s.radius || PILOT_ORB.radius;
      // once(箭雨):只打路徑上「最先碰到」的那一隻,打到就消失;其他箭/法球照舊穿透(每隻打一次)
      let first = null, firstT = Infinity;
      for (const e of state.enemies) {
        if (e.hp <= 0 || e.rewarded || (e.type === 'boss' && !s.boss) || s.hit.includes(e.id)) continue;
        const t = Math.max(0, Math.min(d, (e.x - s.x) * s.dx + (e.z - s.z) * s.dz));
        if (Math.hypot(e.x - (s.x + s.dx * t), e.z - (s.z + s.dz * t)) > radius) continue;
        if (s.once) { if (t < firstT) { first = e; firstT = t; } continue; }
        shotHit(s, e);
      }
      if (first) { shotHit(s, first); s.x += s.dx * firstT; s.z += s.dz * firstT; s.left = 0; continue; }
      s.x += s.dx * d; s.z += s.dz * d; s.left -= d;
    }
    for (const s of shots) if (s.fx === 'gale' && !(s.left > 1e-6) && !s.hit.length && state.lastGale?.id === s.volley) state.lastGale.misses++;
    state.shots = shots.filter(s => s.left > 1e-6);
  }
  function shotHit(s, e) {
    s.hit.push(e.id);
    const owner = state.hunters.find(q => q.id === s.ownerId);
    let dmg = s.dmg;
    if (s.applyWake) {
      const wake = consumeWakeShatter(e, false);
      dmg = Math.max(1, Math.round(dmg * wake * unitVulnMult(e)));
    }
    if (e.type === 'boss' && owner?.bossDmg > 0) dmg = Math.max(1, Math.round(dmg * (1 + owner.bossDmg)));
    e.hp -= dmg; e.hitAt = state.time; e.hitFromX = s.x; e.hitFromZ = s.z;
    if (owner && owner.lifesteal > 0 && dmg > 0 && owner.hp > 0 && owner.hp < owner.maxHp) {
      owner.hp = Math.min(owner.maxHp, owner.hp + Math.max(1, Math.round(dmg * owner.lifesteal)));
    }
    if (s.fx === 'gale') {   // 疾風箭雨命中:實時 CQ 自然命中火花 + 暴擊數字
      effect('livefx', e, { fxId: 'impacts/nature-hit-iso', impact: 'leaf', spark: true, school: 'nature', sourceX: s.x, sourceZ: s.z, tx: e.x, tz: e.z, actorId: e.id, value: dmg, targetId: e.id, delay: 0, cls: s.cls || 'archer', fx: 'gale', kind: 'multi', crit: true, skill: true });
      if (state.lastGale?.id === s.volley) state.lastGale.hits++;
    } else {
      const kind = s.kind === 'arrow' ? 'arrow' : 'spell';
      effect(kind, e, { sourceX: e.x, sourceZ: e.z, value: dmg, targetId: e.id, delay: 0, cls: s.kind === 'arrow' ? 'archer' : 'sorcerer', crit: s.crit });
    }
    if (e.hp <= 0 && owner) rewardEnemy(e, owner);
  }

  function step(dt) {
    if (pilotStep(dt)) { /* 手動模式:只跑環境與其他單位 */ }
    stepShots(dt);
    state.time += dt;
    landHits();
    landEnemyHits();
    realTimeStep();   // 2026-11-26:「隔天」類規則改看真實時間(流浪英雄補人)
    state.healCooldown = Math.max(0, state.healCooldown - dt); state.expedition.cooldown = Math.max(0, state.expedition.cooldown - dt); state.dungeon.cooldown = Math.max(0, state.dungeon.cooldown - dt); state.arena.cooldown = Math.max(0, state.arena.cooldown - dt);
    if (state.villageBuffs) {
      let expired = false;
      for (const key of Object.keys(state.villageBuffs)) {
        const b = state.villageBuffs[key];
        if (!b) continue;
        b.left = Math.max(0, (b.left || 0) - dt);
        if (b.left <= 0) { delete state.villageBuffs[key]; expired = true; }
      }
      if (expired) for (const h of state.hunters) updateStats(h, true);
    }
    runCraftTargets(dt);   // 持續製作:每秒把低於目標庫存的物資用現有材料補齊
    // 定時生怪:每個狩獵區都有自己的族群。主狩獵區與其他區的上限、補怪間隔見 REGION_DENSITY。
    state.spawnTimer += dt;
    // 2026-10-30:上限與補怪間隔照各地區立牌設定的等級(REGION_DENSITY);預設第 2 級＝主狩獵區 28 隻/1.25 秒、其他區 12 隻/4 秒(2026-11-18 怪物量 ×2)。
    const densOf = densityOf;
    const homeDensity = densOf(state.region);
    if (state.spawnTimer >= homeDensity.every) { state.spawnTimer -= homeDensity.every; const n = state.enemies.filter(e => e.hp > 0 && e.type !== 'boss' && e.regionId === state.region).length; if (n < homeDensity.cap) { const mix = REGION_MIX[state.region] || REGION_MIX.meadow; spawn(mix[Math.floor(random() * mix.length)], null, state.region); } }
    state.regionSpawn ??= {};
    for (const a of REGIONS) { if (a.id === 'village' || a.id === state.region) continue; const dens = densOf(a.id); state.regionSpawn[a.id] = (state.regionSpawn[a.id] || 0) + dt; if (state.regionSpawn[a.id] < dens.otherEvery) continue; state.regionSpawn[a.id] = 0;
      if (state.enemies.filter(e => e.hp > 0 && e.type !== 'boss' && e.regionId === a.id).length < dens.other) { const mix = REGION_MIX[a.id]; spawn(mix[Math.floor(random() * mix.length)], null, a.id); } }
    for (const h of state.hunters) {
      if (dgLedger && (h.task === 'dungeon' || h.task === 'arena')) dgLedger.away[h.id] = (dgLedger.away[h.id] || 0) + dt;   // 離線取樣:不在野外的秒數
      h.attackTimer = Math.max(0, h.attackTimer - dt);
      if (h.hp <= 0) { if (h.mount) h.mount = null;   // 倒地(含地下城/競技場)一律下坐騎
        if (h.task !== 'dungeon' && h.task !== 'arena') { if (h.task !== 'revive') died(h); h.reviveTimer = Math.max(0, h.reviveTimer - dt); if (h.reviveTimer === 0) revive(h); } continue; }
      if (h.task === 'dungeon' || h.task === 'arena') { walk(h, dt); h.stamina = Math.max(0, h.stamina - dt * 0.2); continue; }
      // 2026-11-26:在野外打獵(有狩獵區、不在村裡)的消耗 1 → FIELD_DRAIN(0.6):全滿出門約 110 秒的戰鬥才會餓到 NEED.field,
      //   比「血從滿打到 30%」長 → 回村的時機由生命決定(見 NEED)。村裡待機仍是 1;趕路 0.42、村內辦事 0.3 不變。
      const consumption = (h.task ? 0.3 : (h.huntRegion&&(h.status==='出征中'||h.status==='搜尋中'||(h.status||'').startsWith('前往'))) ? 0.42 : (h.huntRegion && !h.inTown) ? FIELD_DRAIN : 1) * (h.trait === 'frugal' ? 0.85 : 1);
      h.satiety = Math.max(0, h.satiety - dt * 0.95 * consumption); h.stamina = Math.max(0, h.stamina - dt * 0.76 * consumption); h.mood = Math.max(0, h.mood - dt * 0.55 * consumption * (h.trait === 'cheerful' ? 0.5 : 1));
      // 手動操控:移動、出手都交給玩家(pilotStep),AI 不要再動這位獵人 —— 不然 AI 會照自己的路線／狩獵區
      // 把人拉走,搖桿推的方向就變成在和 AI 搶。需求消耗照常算,只跳過決策與走動。
      tickUnitStatuses(h, dt, false);
      if (h.hp <= 0) continue;
      if (h.task === 'pilot') { tickSlotCds(h, dt); continue; }   // 手動操控也要跑四格技能冷卻
      if (unitStopped(h)) { continue; }
      // 祭司(allyHeal / revive):不管在不在戰鬥,冷卻好、沒在出手就自動補血或復活
      { const s0 = specOf(h).skills[0]; if (s0?.kind === 'allyHeal') { tickSlotCds(h, dt);
        if (h.attackTimer === 0 && state.time >= (h.lockUntil ?? 0)) {
          const sup = pickSupportSkill(h);
          if (sup) { castSkill(h, sup.target, sup.sk); continue; }
          // 隊友血量還算安全且有魔物在射程內、攻擊/控場技就緒時，讓祭司進戰鬥流程施放攻擊／控場技，不被普攻小補卡死
          const ally = attackHealTarget(h);
          const combatSafeRatio = h.spec === 'priest_shadow' ? 0.6 : 0.78;
          const nearFoe = (!ally || ally.hp / Math.max(1, ally.maxHp) >= combatSafeRatio)
            && !h.task && !inVillage(h.x, h.z)
            && state.enemies.find(e => e.hp > 0 && !e.rewarded && distance(h, e) <= h.range && (wildAt(h.x, h.z) || distance(h, e) <= 1.9));
          if (ally && !(nearFoe && pickCombatSkill(h, nearFoe))) { basicHeal(h, ally); continue; }
        }
        // 2026-10-31:以前祭司幾乎不補,是因為隊友常常在 17 格外(實測只有 9% 的時間在射程內)。
        // 現在有隊友受傷、身邊又沒有該打的魔物,就主動靠過去(24 格內傷得最重的那位)。
        // 只有「已經出村打獵」的祭司才會跑去找隊友;在村裡待命的不會為了流浪英雄跑出去
        // (2026-10-31:一開始在村裡亂跑會讓「招募的獵人留在村裡」那條驗收失敗)。
        if (h.huntRegion && !state.enemies.some(e => e.hp > 0 && distance(h, e) <= h.range)) {
          const aid = woundedAllyNear(h, { max: 24, below: .92, huntersOnly: true });
          if (aid && distance(h, aid) > healReach(h)) {
            const tail = h.route.at(-1);
            if (!tail || distance(tail, aid) > 1.2) route(h, [{ x: aid.x, z: aid.z }]);
            h.status = '趕去治療'; walk(h, dt); continue;
          }
        } } }
      if (h.task === 'trade' || h.task === 'shop' || h.task === 'service') { runTownTask(h, dt, townErrandDone); continue; }
      const bagSize = MATERIAL_KEYS.reduce((sum, key) => sum + h.inventory[key], 0);
      // 回村的理由只有:生命低(fieldNeed 的 bandage、autoHp、看情勢撤退)、生活需求真的見底(fieldNeed)、背包真的滿了(BAG_FULL)。
      // 2026-11-26 拿掉「出門 60 秒、鐵匠鋪有裝備就回村買」:回村辦事時本來就會逛鐵匠鋪(nextTownTask),不用為了它中斷一趟狩獵。
      { const np = fieldNeed(h); if (np) { returnToTown(h, np); continue; } }
      // 已經在村裡(待機、召回、讀檔)就照舊:背包有 TRADE_BAG 份、或鐵匠鋪有想買的裝備就順路去辦(不會中斷任何狩獵)
      if (h.inTown ? bagSize >= TRADE_BAG : bagSize >= BAG_FULL && !fieldBusy(h)) { if (tradeAvailable(h) && state.time - h.lastTownVisit > 12) { returnToTown(h, 'bag'); continue; } }
      if (h.inTown && state.time - h.lastTownVisit > 60 && gearAvailable(h)) { returnToTown(h, 'gear'); continue; }
      // 自己出來打獵的比較謹慎:血掉到 AUTO_HUNT.retreatHp 就回村療傷(玩家派出去的照原本 28% 才回)。
      if (h.autoHunt && h.hp < h.maxHp * AUTO_HUNT.retreatHp) { returnToTown(h, 'autoHp'); continue; }
      // 看情勢撤退(玩家派的、自主的都適用):身邊魔物 RETREAT.window 秒內打得出的傷害 ≥ 剩餘血量就先回村。
      if (shouldRetreat(h)) { returnToTown(h, 'retreat'); continue; }
      // 沒有狩獵區:在村裡待一下,時間到就自己挑區出門(autoHuntStep);還沒到就待機(只自衛打眼前的魔物)。
      if (!h.huntRegion && !h.targetId && autoHuntStep(h)) continue;
      if (!h.huntRegion && !h.targetId) {
        const near = state.enemies.find(e => e.hp > 0 && distance(h, e) < 5);
        if (!near) {
          if (!h.inTown && !h.route.length) returnToTown(h, 'noRegion');
          else { h.status = '待機'; if (h.inTown && !h.route.length && random() < 0.004) route(h, [onRoadPoint(safePoint({ x: VILLAGE_BOUNDS.minX + 3 + random() * (VILLAGE_BOUNDS.maxX - VILLAGE_BOUNDS.minX - 6), z: VILLAGE_BOUNDS.minZ + 3 + random() * (VILLAGE_BOUNDS.maxZ - VILLAGE_BOUNDS.minZ - 6) }))]); walk(h, dt); }
          continue;
        }
      }
      // 只要「踩進」自己的狩獵區就算到達(不用走到點上):立刻結束集結、馬上開始找魔物。
      if (h.rallying) {
        if (h.huntRegion && regionContains(h.huntRegion, h.x, h.z)) { h.rallying = false; h.route = []; }
        else { walk(h, dt); if (!h.route.length) h.rallying = false; continue; }
      }
      // 2026-11-16 離線模擬加速:原本每個獵人每 tick 先 filter 出 available(=只打自己狩獵區的魔物;路上被攔截也會還手)
      // 再 find / filter+sort,每 tick 配置 1~3 個陣列。這裡改成同一份判定式的單迴圈掃描(不配置陣列):
      // 判定式、候選順序(state.enemies 順序)、同距離取較前者(穩定排序)都與原本完全相同。
      // 一到自己的狩獵區(踩到區域邊界就算到了)就直接挑「最近的魔物」去打,不受視野距離限制;
      // 以前要等魔物走到 SIGHT(12)以內,英雄會在邊界隨機晃來晃去,看起來像沒在打怪。
      const inHuntRegion = !!h.huntRegion && regionContains(h.huntRegion, h.x, h.z);
      const expActive = state.expedition.active;
      let target = null;   // = available.find(e => e.id === h.targetId && (expActive || inHuntRegion || distance(h, e) <= SIGHT * 1.6))
      for (const e of state.enemies) {
        if (e.id !== h.targetId) continue;
        if (!(e.hp > 0 && (e.regionId === h.huntRegion || e.type === 'boss' || distance(h, e) < 4))) continue;
        if (!(expActive || inHuntRegion || distance(h, e) <= SIGHT * 1.6)) continue;
        target = e; break;
      }
      if (!target || (expActive && target.type !== 'boss')) {
        target = null;   // = available.find(e => e.type === 'boss')(首領不佔近身名額,所以探險時直接打王)
        if (expActive) for (const e of state.enemies) if (e.hp > 0 && e.type === 'boss') { target = e; break; }
        if (!target) {   // = available.filter(inHuntRegion ? 同區 : distance <= SIGHT).sort(距離)[0]
          // 2026-11-17:還在「別的狩獵區」裡趕路(沿圍籬繞過去)時,不要遠遠看到自己區的魔物就離開路線直線衝過去 ——
          // 那條直線會穿過路過的那一區(Lv.1 去草原的新人在鐵脊山麓被岩塊怪圍死)。先照路線走進自己的區,近身(<4)才還手。
          // 2026-11-26 拿掉環村道路後,路過別區時近身(<4)的魔物一樣還手(以前站在路上不會被打、也不出手)。
          const passing = !inHuntRegion && !!h.huntRegion && !inVillage(h.x, h.z);
          let bestD = Infinity;
          for (const e of state.enemies) {
            if (!(e.hp > 0)) continue;
            const same = e.regionId === h.huntRegion;
            let d;
            if ((!same || passing) && e.type !== 'boss') { d = distance(h, e); if (!(d < 4)) continue; }
            if (inHuntRegion) { if (!same) continue; if (d === undefined) d = distance(h, e); }
            else { if (d === undefined) d = distance(h, e); if (!(d <= SIGHT)) continue; }
            if (d < bestD) { bestD = d; target = e; }
          }
        }
        h.targetId = target?.id ?? null;
      }
      // 先走進戰鬥空地再開打(不在柵欄邊、出村口遠遠放箭),戰鬥才會在開闊處、看得清楚。
      if (target && !inVillage(h.x,h.z) && distance(h, target) <= h.range && (wildAt(h.x, h.z) || distance(h, target) <= 1.9)) {
        h.status = '戰鬥中'; h.route = [];
        if (specOf(h).skills[0]?.kind !== 'allyHeal') tickSlotCds(h, dt);
        // 遠程被近身 → 先拉開距離(只在目前所在的狩獵區裡走,不進村、不出區;近戰職業 kiteStep 直接 false)
        { const kr = inHuntRegion ? h.huntRegion : regionAt(h.x, h.z)?.id; if (kiteStep(h, dt, kr && kr !== 'village' ? kr : null)) { h.status = '後撤中'; continue; } }
        if (h.attackTimer === 0) {
          const picked = pickCombatSkill(h, target);
          if (picked) { castSkill(h, target, picked); continue; }
        }
        if (h.attackTimer === 0) {
          h.attackTimer = attackInterval(h) * unitAtkCdMult(h);
          const crit = rollCrit(h);
          h.atkAt = state.time; h.atkX = target.x; h.atkZ = target.z;
          h.lockUntil = state.time + AI_ATTACK_LOCK;   // 收招僵直:這段時間站著不動(沒有 CD,下一擊照原本的 attackTimer)
          if (h.classId === 'archer') {   // 弓箭手:箭真的飛,碰到魔物才算命中、才結算破冰／破甲與扣血
            const rawDamage = Math.max(1, Math.round(h.attack * unitAtkMult(h) * (h.satiety < 15 || h.stamina < 15 ? 0.6 : 1) * (crit ? heroCritMult(h) : 1)));
            const l = distance(h, target) || 1, dx = (target.x - h.x) / l, dz = (target.z - h.z) / l;
            (state.shots ??= []).push({ x: h.x, z: h.z, dx, dz, left: h.range, ownerId: h.id, dmg: rawDamage, applyWake: true, crit, hit: [], kind: 'arrow', speed: 18 });
          } else {
            const { kind, delay } = attackFx(h.classId);
            const rawDamage = Math.max(1, Math.round(h.attack * unitAtkMult(h) * (h.satiety < 15 || h.stamina < 15 ? 0.6 : 1) * (crit ? heroCritMult(h) : 1)));
            h.atkHitAt = state.time + delay;   // 只給畫面(見上)
            effect(kind, target, { sourceX: h.x, sourceZ: h.z, value: 0, noImpact: true, targetId: target.id, delay, cls: h.classId, crit });
            pendingEnemyHits.push({ kind: 'basic', impactKind: kind, enemyId: target.id, attackerId: h.id, isWanderer: false, damage: rawDamage, applyWake: true, at: state.time + delay, fromX: h.x, fromZ: h.z, cls: h.classId, crit });
          }
        }
      } else {
        h.status = '出征中';
        if (inVillage(h.x,h.z)) { if (!h.route.length) depart(h); }
        else if (target) { const tail = h.route.at(-1); if (!tail || distance(tail, target) > 0.7) route(h, [{ x: target.x, z: target.z }]); }
        else if (h.huntRegion && !state.rally && !state.expedition.active) searchStep(h, h.huntRegion);
        else if (!h.route.length && state.rally && distance(h, state.rally) > 1) route(h, [state.rally]);
        walk(h, dt); if (!target && !h.route.length && !h.huntRegion) h.status = '待命';
      }
    }
    // 每位獵人同時最多兩隻魔物近身(首領不佔名額),其他在 4 格外等空位:一對一、一對二,誰打誰看得清楚。
    const slots = new Map();
    for (const e of state.enemies) if (e.hp > 0 && e.engaged && e.slotFor) slots.set(e.slotFor, (slots.get(e.slotFor) || 0) + 1);
    const fieldOk = p => regionContains(p.regionId, p.x, p.z) && !blocked(p);
    // 2026-11-16 離線模擬加速:每個 tick 只建一次獵物快照。獵人位置在上面那段獵人迴圈才
    // 會動,流浪英雄的迴圈則在這之後;敵人迴圈期間兩者的 hp/位置都不變。
    // 2026-11-26 拿掉環村道路:不再有「站在路上不算獵物」;村外(含出村口外)的英雄、手動操控的那位都會被鎖定。
    const prey = state.hunters.filter(h => h.hp > 0 && !inVillage(h.x,h.z) && h.task !== 'dungeon' && h.task !== 'arena');
    for (const w of state.wanderers || []) if (w.hp > 0) prey.push(w);
    // 返村中(受傷撤退、回村辦事)的英雄低調趕路:魔物對他們的主動攻擊範圍乘 FLEE_AGGRO。
    // 2026-11-26 拿掉環村道路時加的 —— 以前回村路的後半段在安全走廊上;現在整段都在狩獵區裡,不減的話 5 seed 56 分鐘
    // 獵人倒下 1 → 13 次(幾乎都是「返村中」被路邊的雪人哨兵/沙蠍打倒,詳見 BALANCE.md)。走到魔物身邊(範圍的一半內)照樣會挨打,出村口也一樣。
    const preyRanged = new Array(prey.length), preyFleeing = new Array(prey.length);
    for (let i = 0; i < prey.length; i++) { preyRanged[i] = isRanged(prey[i]); preyFleeing[i] = prey[i].status === '返村中'; }
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      enemy.age += dt;
      tickUnitStatuses(enemy, dt, true);
      if (enemy.hp <= 0) continue;
      // 魅惑(非首領):停止攻擊獵人,附近有其他魔物時短暫內訌出手
      if (enemy.statuses?.charmed && enemy.type !== 'boss') {
        enemy.attackTimer = Math.max(0, enemy.attackTimer - dt);
        if (enemy.attackTimer === 0) {
          const foe = state.enemies.find(o => o !== enemy && o.hp > 0 && !o.rewarded && distance(enemy, o) <= 2.8);
          if (foe) {
            const dmg = Math.max(2, Math.round(enemy.attack * 0.8));
            enemy.attackTimer = 1.6; enemy.atkAt = state.time; enemy.atkX = foe.x; enemy.atkZ = foe.z;
            pendingEnemyHits.push({ kind: 'charmed', enemyId: foe.id, damage: dmg, at: state.time + 0.08, fromX: enemy.x, fromZ: enemy.z, srcId: enemy.statuses.charmed?.srcId || null });
          }
        }
        continue;
      }
      if (unitStopped(enemy)) continue;
      const spdMult = unitRooted(enemy) ? 0 : unitSpeedMult(enemy);
      enemy.attackTimer = Math.max(0, enemy.attackTimer - dt / unitAtkCdMult(enemy));
      // 目標 = 自己「主動攻擊範圍」內的獵人 + 流浪英雄(以最近的為主)。
      // 超出範圍的敵人完全不追(以前是整區搜尋、看到 10 格外的敵人也會走過去),魔物只守在自己的地盤上。
      const rng = MONSTER_RANGED[enemy.type], aggro = Math.max(AGGRO[enemy.type] ?? 6, rng ? rng.range + 1 : 0);
      // 挨打後(PROVOKE.time 秒內)對遠程獵物的範圍放大到 PROVOKE.aggro:遠遠放箭的人也會被追;近戰獵物照原本的範圍。
      const provoked = state.time - (enemy.hitAt ?? -99) < PROVOKE.time, provokedReach = Math.max(aggro, PROVOKE.aggro);
      // 原本是 prey.filter(...).sort(...)[0]:取距離最近的獵物,同距離時取快照中較前面的(排序穩定)。
      // 下面這個單迴圈不配置陣列、距離只算一次,結果完全相同(strict < 讓第一個最小值勝出)。
      let target = null, bestD = Infinity, isTaunted = false;
      if (enemy.tauntBy && state.time < (enemy.tauntUntil || 0)) {
        const ti = prey.findIndex(q => q.id === enemy.tauntBy);
        if (ti >= 0 && regionContains(enemy.regionId || state.region, prey[ti].x, prey[ti].z)) {
          target = prey[ti]; bestD = distance(enemy, target); isTaunted = true;
        }
      }
      if (!target) {
        for (let i = 0; i < prey.length; i++) {
          const q = prey[i], d = distance(enemy, q);
          if (d > (preyFleeing[i] ? aggro * FLEE_AGGRO : provoked && preyRanged[i] ? provokedReach : aggro)) continue;
          if (d < bestD) { bestD = d; target = q; }
        }
      }
      if(!target || !regionContains(enemy.regionId||state.region,target.x,target.z)){enemy.engaged=false;
        // 閒晃:沒有獵人時在自己的狩獵區裡慢慢走到隨機一點、停一下再換點(不會只站在原地)。
        const rid=enemy.regionId;
        if(rid&&(enemy.wanderX==null||state.time>enemy.wanderUntil)){const w=randomRegionPoint(rid,random,WANDER_PAD,openSpot);enemy.wanderX=w.x;enemy.wanderZ=w.z;enemy.wanderUntil=state.time+5+random()*6;}
        const home={x:enemy.wanderX??enemy.homeX??enemy.x,z:enemy.wanderZ??enemy.homeZ??enemy.z},dd=distance(enemy,home);
        if(dd>.3 && spdMult > 0){const step=Math.min(ENEMIES[enemy.type].speed*MONSTER_SPEED_MULT*spdMult*dt*.45,dd);
          const moved=moveEnemy(enemy,home.x,home.z,step,q=>!blocked(q)&&lineClear(enemy,q)&&(!rid||regionContains(rid,q.x,q.z)));
          if(!moved)enemy.wanderUntil=propHit(enemy.x,enemy.z,.08)?Math.min(enemy.wanderUntil,state.time+1.5):state.time+1.5;}   // 走不動:停 1.5 秒再換目標(以前是下一格立刻重抽,貼邊時會左右抖)
          // 2026-11-28:貼著地圖物件走不動(夾在物件與區界/海岸之間)→ 最多等 1.5 秒就換閒晃點(不再每一格重設成「現在 + 1.5」而永遠不換)。
          // 不貼物件時照舊(那種「一直重設」的原地停住是以前就有的行為,另見回報;改它會動到平衡,這次不碰)。
        continue;
      }
      const reach = enemy.type === 'boss' ? 2.8 : 1.7, d = distance(enemy, target);
      enemy.facingX = target.x; enemy.facingZ = target.z; enemy.facingAt = state.time;
      if (rng) {   // 遠程魔物:不搶近身名額;射程外往前靠,進到射程就站定丟飛行物(打到才扣血,見 pendingHits)
        enemy.engaged = false;
        if (d > rng.range) {
          if (spdMult > 0) {
            const delta = Math.min(ENEMIES[enemy.type].speed * MONSTER_SPEED_MULT * spdMult * dt, d - rng.range * 0.85);
            // 目標在自己的狩獵區外(獵人站在隔壁區)就不要再沿邊界滑過去 —— 以前會貼著邊界左右來回。
            if (regionContains(enemy.regionId || state.region, target.x, target.z))
              moveEnemy(enemy, target.x, target.z, delta, q => q.x > WORLD.minX + 1 && q.x < WORLD.maxX - 1 && regionContains(enemy.regionId || state.region, q.x, q.z) && !blocked(q) && lineClear(enemy, q));
          }
        } else if (enemy.attackTimer === 0) {
          enemy.attackTimer = rng.every / MONSTER_ATTACK_RATE;
          if (unitMisses(enemy)) { effect('dot', enemy, { text: '落空', color: '#d89eff' }); continue; }
          const atkPower = enemy.attack * unitAtkMult(enemy), land = rng.release + d / rng.speed;
          enemy.atkAt = state.time; enemy.atkX = target.x; enemy.atkZ = target.z;
          // 出手當下只送視覺飛行物(noImpact)，真正傷害計算、閃紅、音效與跳字等飛行物命中 (t + land) 由 landHits 結算
          effect('mshot', target, { sourceX: enemy.x, sourceZ: enemy.z, delay: land, release: rng.release, by: enemy.type, shot: rng.shot, value: 0, noImpact: true, color: '#ff8a6e' });
          pendingHits.push({ id: target.id, atkPower, at: state.time + land, by: enemy.type, enemyId: enemy.id, ranged: true, fromX: enemy.x, fromZ: enemy.z });
        }
        continue;
      }
      const mine = enemy.engaged && enemy.slotFor === target.id, free = mine || isTaunted || enemy.type === 'boss' || (slots.get(target.id) || 0) < 2;
      if (!free) {
        // 等空位:站到「獵人往空地中心的方向」4 格外(戰鬥另一側、空地深處),不在獵人前面圍一圈擋住畫面。
        enemy.engaged = false; const ar = regionCenter(enemy.regionId || state.region) || target, vx = ar.x - target.x, vz = ar.z - target.z;
        // 等空位時站在「獵人背對空地中心」那半圈上,而且每隻魔物分到不同方位(±72°):
        // 以前一律擠在同一條線上,打起來永遠只有左右兩個方向的刀,八方向攻擊根本看不到。
        const base = Math.atan2(vz, vx), slot = ((enemy.id.charCodeAt(enemy.id.length - 1) + enemy.id.length) % 5) - 2;
        const ang = base + slot * (Math.PI / 5), wx = target.x + Math.cos(ang) * 4.2, wz = target.z + Math.sin(ang) * 4.2;
        const wd = Math.hypot(wx - enemy.x, wz - enemy.z);
        if (wd > .3 && spdMult > 0) { const st = Math.min(ENEMIES[enemy.type].speed * MONSTER_SPEED_MULT * spdMult * .8 * dt, wd); moveEnemy(enemy, wx, wz, st, q => fieldOk({ ...q, regionId: enemy.regionId || state.region }) && lineClear(enemy, q)); }
        continue;
      }
      enemy.engaged = d <= reach; if (enemy.engaged && !mine) { enemy.slotFor = target.id; if (enemy.type !== 'boss') slots.set(target.id, (slots.get(target.id) || 0) + 1); }
      if (d > reach) {
        if (spdMult > 0) {
          const delta = Math.min(ENEMIES[enemy.type].speed * MONSTER_SPEED_MULT * spdMult * dt, d - reach * 0.8);
          // 魔物只在自己的狩獵區內追,出了區就不跟(村界以內也不是任何區,進不了村)。
          // 目標在區外(獵人站在隔壁區邊界)就站著等,不要沿邊界滑來滑去(那就是「貼邊來回抖」)。
          if (regionContains(enemy.regionId || state.region, target.x, target.z))
            moveEnemy(enemy, target.x, target.z, delta, q => regionContains(enemy.regionId || state.region, q.x, q.z) && !blocked(q) && lineClear(enemy, q));
        }
      } else if (enemy.attackTimer === 0) {
        enemy.attackTimer = (enemy.type === 'boss' ? 1.5 : 1.8) / MONSTER_ATTACK_RATE;
        if (unitMisses(enemy)) { effect('dot', enemy, { text: '落空', color: '#d89eff' }); continue; }
        // 出手當下只起手揮擊動作(enemy.atkAt)，傷害、閃紅、跳字、命中音效與首領震動全部等到命中格 (t + hitDelay) 由 landHits 結算
        const atkPower = enemy.attack * unitAtkMult(enemy), hitDelay = monsterHitDelay(enemy.type);
        enemy.atkAt = state.time; enemy.atkX = target.x; enemy.atkZ = target.z;
        pendingHits.push({ id: target.id, atkPower, at: state.time + hitDelay, by: enemy.type, enemyId: enemy.id, ranged: false, fromX: enemy.x, fromZ: enemy.z });
      }
    }
    state.enemies = state.enemies.filter(e => e.hp > 0);
    // 分散站位:同一場戰鬥的魔物、獵人不疊在同一點(畫面才看得清誰在打誰)。只推開、不改目標。
    const spread = (list, minD) => { for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if (d >= minD) continue;
      const ux = d > 1e-4 ? dx / d : Math.cos(i * 2.4 + j), uz = d > 1e-4 ? dz / d : Math.sin(i * 2.4 + j), push = Math.min(1.2 * dt, (minD - d) / 2);   // 直線推開(可斜)
      for (const [o, sign] of [[a, -1], [b, 1]]) { const q = { x: o.x + ux * push * sign, z: o.z + uz * push * sign };
        if (!blocked(q) && !inVillage(q.x, q.z) && (!o.regionId || regionContains(o.regionId, q.x, q.z))) Object.assign(o, q); } } };
    // 2026-10-31:只推開「交戰中」的魔物。以前全部魔物都推,閒晃的魔物被推開又走回自己的閒晃點,
    // 貼在邊界時剛好變成來回抖動(實測抖動事件 100% 都是 idle 的魔物)。
    spread(state.enemies.filter(e => e.engaged), 2.6);
    spread(state.hunters.filter(h => h.hp > 0 && h.status === '戰鬥中'), 2.0);
    // 流浪英雄:還沒加入村莊的英雄。有自己的錢包與生活需求,會自己挑「打得起」的狩獵區,
    // 缺東西會自己走回村莊買(吃飯/喝飲料/睡覺/療傷/賣材料/買裝備),買完再自己回去打怪。
    for (const w of state.wanderers) {
      if (w.hp <= 0) {
        w.reviveTimer = Math.max(0, w.reviveTimer - dt);
        if (w.reviveTimer === 0) { w.hp = w.maxHp; w.satiety = Math.max(w.satiety, 50); w.stamina = Math.max(w.stamina, 50); w.task = null; w.route = []; w.status = '遊蕩中'; }
        continue;
      }
      w.attackTimer = Math.max(0, w.attackTimer - dt);
      // 2026-11-23:流浪英雄也會被聖騎士套上聖盾(castSkill 的 allies 含流浪英雄),但以前這裡從不倒數 buff → 聖盾永久有效。
      // 只倒數 buff;流浪英雄的異常狀態照舊不在這裡結算(行為不變,不屬於這次改動)。
      tickBuffs(w, dt);
      // 2026-11-26 流浪英雄的野外消耗不套 FIELD_DRAIN(試過:15 天 5 seed 有 2 個卡在委託第 20 章 —— 流浪英雄回村變少,交易所收到的礦石跟著少);
      //   他們本來就多半打到 <28% 才回村(8 天模擬 64–74% 是療傷),餓了回村的那幾趟也已經打了 60 秒以上。
      const consumption = (w.task ? 0.3 : 1) * (w.trait === 'frugal' ? 0.85 : 1);
      w.satiety = Math.max(0, w.satiety - dt * WANDER_CONSUME.satiety * consumption);
      w.stamina = Math.max(0, w.stamina - dt * WANDER_CONSUME.stamina * consumption);
      w.mood = Math.max(0, w.mood - dt * WANDER_CONSUME.mood * consumption);
      if (w.task === 'trade' || w.task === 'shop' || w.task === 'service') { runTownTask(w, dt, wandererNextTownTask); continue; }
      // 流浪英雄跟獵人同一套(2026-11-26):生命低或生活需求真的見底才回村;不再「出門 110 秒、鐵匠鋪有貨就回村」(回村辦事時照樣會逛鐵匠鋪)
      { const np = fieldNeed(w); if (np) { wandererReturnToTown(w, np); continue; } }
      // 每隔一段時間重新評估:變強了就可以換到更硬的區域
      if (state.time > (w.regionCheckAt ?? 0)) { w.regionCheckAt = state.time + 45; const pick = bestRegionFor(w); if (pick.id !== w.huntRegion) { w.huntRegion = pick.id; w.route = []; } }
      const region = REGIONS.find(r => r.id === w.huntRegion) || REGIONS[1];
      if (!regionContains(region.id, w.x, w.z)) {      // 還沒進自己的狩獵區 → 先走到區的邊緣
        w.status = '前往' + region.name;
        if (!w.route.length) route(w, fieldWaypoints({ x: w.x, z: w.z }, region.id));
        walk(w, dt); continue;
      }
      w.regionId = region.id;
      // 2026-11-16 離線模擬加速:filter + sort 換成單迴圈(不配置陣列);距離由近到遠取最近,
      // 同距離取 state.enemies 中較前者(與穩定排序一致)。
      let target = null, bestD = Infinity;
      for (const e of state.enemies) {
        if (!(e.hp > 0) || e.type === 'boss' || (e.regionId || w.regionId) !== region.id) continue;
        const d = distance(w, e);
        if (d <= SIGHT && d < bestD) { bestD = d; target = e; }
      }
      if (!target) {
        searchStep(w, region.id); walk(w, dt); continue;
      }
      const d = distance(w, target); w.facingX = target.x; w.facingZ = target.z; w.facingAt = state.time;
      if (d <= w.range) {
        w.route = [];
        if (kiteStep(w, dt, region.id)) { w.status = '後撤中'; continue; }   // 遠程流浪英雄被近身:先拉開距離(只在自己的狩獵區裡)
        w.status = '戰鬥中';
        if (w.attackTimer === 0) {
          w.attackTimer = 1.2 * (w.trait === 'swift' ? 0.9 : 1);
          const crit = rollCrit(w);   // 流浪英雄的戰鬥是玩家在場上真的看得到的,暴擊要跟獵人同一套
          const damage = Math.max(1, Math.round(w.attack * 0.9 * (crit ? heroCritMult(w) : 1)));
          w.atkAt = state.time; w.atkX = target.x; w.atkZ = target.z; w.lockUntil = state.time + AI_ATTACK_LOCK;
          const { kind, delay } = attackFx(w.classId);   // 跟獵人同一套特效:遠程職業(弓箭手/法師/祭司)畫飛行物,等動畫擊中才扣血與結算戰利品
          w.atkHitAt = state.time + delay;   // 只給畫面(見上)
          effect(kind, target, { sourceX: w.x, sourceZ: w.z, value: 0, noImpact: true, targetId: target.id, delay, cls: w.classId, crit });
          pendingEnemyHits.push({ kind: 'basic', impactKind: kind, enemyId: target.id, attackerId: w.id, isWanderer: true, damage, applyWake: true, at: state.time + delay, fromX: w.x, fromZ: w.z, cls: w.classId, crit });
        }
      } else {
        w.status = '追擊中';
        // 直線追擊(可斜走);這一步要不撞、直線可達
        const delta = Math.min(w.speed * dt, Math.max(d - w.range * 0.8, Math.min(d - 0.5, w.speed * dt))), p = { x: w.x + (target.x - w.x) / d * delta, z: w.z + (target.z - w.z) / d * delta, regionId: target.regionId || w.regionId };
        if (!blocked(p) && lineClear(w, p) && !propAlong(w, p)) Object.assign(w, p);
        else { const hb = propAlong(w, p), q = hb && propSlide(w, hb, p.x - w.x, p.z - w.z, delta, c => !blocked(c) && lineClear(w, c)); if (q) Object.assign(w, { x: q.x, z: q.z, regionId: p.regionId }); }   // 2026-11-28:繞過地圖物件
      }
    }
    if (state.expedition.active) {
      state.expedition.elapsed += dt; const boss = state.enemies.find(e => e.type === 'boss');
      state.expedition.bossHp = boss?.hp ?? 0; state.expedition.bossMaxHp = boss?.maxHp ?? 1150;
      if (!boss || state.expedition.elapsed >= 210) {
        state.enemies = state.enemies.filter(e => e.type !== 'boss'); Object.assign(state.expedition, { active: false, bossHp: 0, cooldown: 35, elapsed: 0 });
        log('領主退回暮霧深處。休整後可以再次討伐。', 'warning');
      }
    }
    stepDungeon(dt); stepArena(dt);
    // 2026-11-24(B10):委託進度每 QUEST_REFRESH 秒刷新一次 → 擊倒領主、升級、推進地下城…不必再做別的動作或重新載入,追蹤列與「可領取」就會更新
    //   (10/30 起每幀刷新那一行被註解吃掉、後來整段移除)。refreshQuest 只讀一個計數,不擲骰、不動遊戲數值
    questClock += dt; if (questClock >= QUEST_REFRESH) { questClock = 0; refreshQuest(); }
    unstickFromProps();
    for (const e of state.effects) e.age += dt;
    state.effects = state.effects.filter(e => e.age < (e.type === 'victory' ? 3 : 2.7) + (e.delay || 0));
  }

  function fresh() {
    clearPendingHits();
    recentDowns.length = 0;
    for (const key of Object.keys(state)) delete state[key];
    Object.assign(state, { version: 4, layoutRevision: LAYOUT_REVISION, worldRevision: 5, region: 'meadow', visitedRegions:['village','meadow'], gold: 1500, wood: 160, ore: 120, herb: 60, cloth: 60, flour: 80, leather: 50, gems: 20, time: 0, paused: false, speed: 1, difficulty: 0, kills: 0, totalKills: 0, bossKills: 0, codex: {}, recruited: 0, wandererDue: 0, wandererNextAt: null, hunters: [], enemies: [], buildings: Object.fromEntries(BUILDINGS.map(b => [b.id, UNBUILT.has(b.id) ? 0 : 1])), layout: Object.fromEntries(BUILDINGS.map(b => [b.id, { x: b.x, z: b.z }])), stocks: { food: 30, drink: 30, bed: 30, bandage: 30 }, craftTargets: Object.fromEntries(PRODUCT_KEYS.map(k => [k, 0])), gearStock: emptyGearStock(), gearStorage: [], gearSeq: 1, items: {}, villageBuffs: {}, gearCodex: {}, tradeRequests: { wood: 30, ore: 40, herb: 30, cloth: 30, flour: 40, leather: 30 }, tradeStanding: Object.fromEntries(MATERIAL_KEYS.map(k => [k, false])), autoJunk: 'sell', counts: { crafted: 0, foodCrafted: 0, traded: 0, gearCrafted: 0, weaponsCrafted: 0, gearSold: 0, gearUpgrades: 0, gearIncome: 0, services: 0, basicServices: 0, serviceIncome: 0, dungeonWins: 0, rebirths: 0, deaths: 0, trained: 0, hunterGold: 0, hunterPay: 0, wanderGold: 0, wanderPay: 0 }, effects: [], log: [], quest: { index: 0, claimed: false }, questRevision: QUEST_REVISION, questFinalPaid: false, expedition: { active: false, bossHp: 0, bossMaxHp: 1150, cooldown: 0, elapsed: 0 }, dungeon: { active: false, floor: 1, bestFloor: 0, wave: 0, enemyHp: 0, enemyMaxHp: 0, time: 0, hunterIds: [], reward: {}, cooldown: 0, phase: '待命', attackTimer: 1, foes: [], events: [], auto: false, startFloor: 0, rest: 0 }, healCooldown: 0, capacity: Math.max(8, CLASSES.length + 2), spawnTimer: 0, seed: 918273, nextId: 0, rally: null, dispatchTeams: defaultDispatchTeams(), regionDensity: normalizeRegionDensity(null), daily: null, arenaSeason: null, settings: { ...DEFAULT_SETTINGS } });
    rebuildNavigation();
    state.arena = { active: false, wins: 0, losses: 0, enemyHp: 0, enemyMaxHp: 0, time: 0, hunterIds: [], cooldown: 0, phase: '待命', attackTimer: 1, opponent: '暮林訓練隊', reward: 0 };
    // 2026-10-28:開局每個職業各一隻(職業數變動時自動跟著長)
    CLASSES.forEach((c, i) => newHunter(c.id, {x:CAMP.x+i*.55-1.6,z:CAMP.z+Math.sin(i)*.35}, i));
    // 流浪英雄的職業由 newWanderer 從 CLASSES 擲骰(祭司已是正式職業,不再固定塞一位流浪祭司)。
    // 2026-10-28:流浪英雄也改成每個職業各一隻(沒指定職業時仍隨機)
    state.wanderers = []; for (const c of CLASSES) state.wanderers.push(newWanderer(c.id));
    // 2026-11-25 第 1 章(邀請 1 位流浪英雄)要開局就做得到:至少一位是門檻最低的「普通」(七位全是稀有以上時把第一位改成普通;不擲骰)
    if (!state.wanderers.some(w => w.rarity === 'normal')) { const w0 = state.wanderers[0]; w0.rarity = 'normal'; updateStats(w0); w0.hp = w0.maxHp; }
    state.wanderKills = 0;
    for (let i = 0; i < 10 * MONSTER_POP; i++) { const m = mixOf('meadow'); spawn(m[Math.floor(random() * m.length)], null, 'meadow'); }  // 開局草原就有 20 隻
    // 其他狩獵區各 10 隻;*不*預先下載牠們的 sheet(21 隻要 5.6 MB)——真的畫到或進區時才載。
    for (const a of REGIONS) if (a.id !== 'village' && a.id !== 'meadow') { const mix = mixOf(a.id); for (let i = 0; i < 5 * MONSTER_POP; i++) spawn(mix[Math.floor(random() * mix.length)], null, a.id); }
    log(`${['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][state.hunters.length] ?? state.hunters.length}位獵人抵達暮影村。準備餐點、收購戰利品，讓小鎮繁盛起來。`, 'success'); refreshQuest();   // Z2D:人數從資料讀(開局每個職業一位),不寫死「五位」
  }

  // ── 村莊版面存檔遷移(2026-11-28,layoutRevision 3 → 4)──────────────────────────────────────────
  // 舊棋盤座標 → 舊街區編號 (i,j)(legacyBlockIndex,四捨五入到最近的舊街區)→ 新版面同編號的建地中心。
  //   - 照 BUILDINGS 的順序搬;同一個舊街區先到先得,廣場(0,0)、地下城那一格不能放;
  //   - 沒搬成的(街區重複、落在廣場/地下城、存檔沒有座標)→ 自己的預設建地,被佔了就照 BLOCK_PLAN 順序找第一個空建地;
  //   - 建築大小 s 照搬;地下城入口固定在預設位置。純函式、不擲骰。
  const PLOT_KEYS = Object.keys(BLOCK_PLAN), PLAZA_KEY = '0,0', DUNGEON_KEY = (() => { const s = BUILDING_SLOTS.park; return s ? `${s.i},${s.j}` : '1,1'; })();
  function freePlot(used, prefer) {
    if (prefer && !used.has(prefer) && prefer !== PLAZA_KEY && prefer !== DUNGEON_KEY) return prefer;
    return PLOT_KEYS.find(k => !used.has(k) && k !== PLAZA_KEY && k !== DUNGEON_KEY) || null;
  }
  const plotPoint = key => { const [i, j] = key.split(',').map(Number); return blockCenter(i, j); };
  function migrateLayoutV3(old, rev = 3) {
    const out = {}, used = new Set(), withS = (p, q) => (Number.isFinite(p?.s) && p.s !== 1 ? { ...q, s: p.s } : q);
    const movable = BUILDINGS.filter(b => b.id !== 'dungeon');
    for (const b of movable) {
      const p = old?.[b.id]; if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
      const idx = rev >= 4 ? blockAt(p.x, p.z) : legacyBlockIndex(p.x, p.z);
      if (!idx) continue;
      const { i, j } = idx, key = `${i},${j}`;
      if (used.has(key) || key === PLAZA_KEY || key === DUNGEON_KEY || !BLOCK_PLAN[key]) continue;
      used.add(key); const c = blockCenter(i, j); out[b.id] = withS(p, { x: c.x, z: c.z });
    }
    for (const b of movable) if (!out[b.id]) {
      const s = BUILDING_SLOTS[b.id], key = freePlot(used, s ? `${s.i},${s.j}` : null); if (!key) continue;
      used.add(key); const c = plotPoint(key); out[b.id] = withS(old?.[b.id], { x: c.x, z: c.z });
    }
    out.dungeon = { x: BUILDING.dungeon.x, z: BUILDING.dungeon.z };
    return out;
  }
  // 版面整理(每次讀檔):建築實心壓到十字大街(保留地)、或跟先排好的建築實心重疊 → 移到空的建地(先試自己的預設建地)。
  // 正常存檔(建築都在建地正中)完全不動。
  function settleLayout(layout) {
    const placed = [], used = new Set();
    for (const b of BUILDINGS) if (b.id !== 'dungeon') { const blk = blockAt(layout[b.id].x, layout[b.id].z); if (blk && Math.abs(blk.x - layout[b.id].x) < 1e-6 && Math.abs(blk.z - layout[b.id].z) < 1e-6) used.add(`${blk.i},${blk.j}`); }
    const overlap = (a, c) => a.minX < c.maxX && a.maxX > c.minX && a.minZ < c.maxZ && a.maxZ > c.minZ;
    const dungeonSolid = buildingSolid(BUILDING.dungeon, layout.dungeon);
    for (const b of BUILDINGS) {
      if (b.id === 'dungeon') continue;
      let r = buildingSolid(b, layout[b.id]);
      if (rectOnMainRoad(r) || overlap(r, dungeonSolid) || placed.some(q => overlap(q, r))) {
        const s = BUILDING_SLOTS[b.id], key = freePlot(used, s ? `${s.i},${s.j}` : null);
        if (key) { used.add(key); const c = plotPoint(key); layout[b.id] = { ...layout[b.id], x: c.x, z: c.z }; r = buildingSolid(b, layout[b.id]); }
      }
      placed.push(r);
    }
    return layout;
  }

  function validPlacement(buildingId, x, z, layout = state.layout, checkActors = false) {
    const b = BUILDING[buildingId];
    if (!b || !Number.isFinite(x) || !Number.isFinite(z)) return '無效的建築位置。';
    if (buildingId === 'dungeon' && (x !== b.x || z !== b.z)) return '地下城入口的位置固定。';
    if (buildingId !== 'dungeon' && rectOnMainRoad(buildingSolid(b, { x, z }))) return '十字大街是道路保留地，不能蓋建築。請選旁邊的建地。';
    if (buildingId !== 'dungeon' && (x - b.w / 2 < VILLAGE_BOUNDS.minX + 1 || x + b.w / 2 > VILLAGE_BOUNDS.maxX - 1.4 || z - b.d / 2 < VILLAGE_BOUNDS.minZ + 1 || z + b.d / 2 > VILLAGE_BOUNDS.maxZ - 1)) return '請把建築完整放在村莊邊界內。';
    for (const other of BUILDINGS) if (other.id !== buildingId && (state.buildings[other.id] > 0 || other.id === 'dungeon')) {
      const p = layout[other.id];
      if (Math.abs(x - p.x) < (b.w + other.w) / 2 + 1.05 && Math.abs(z - p.z) < (b.d + other.d) / 2 + 1.05) return `請與${other.name}保持至少一格通道。`;
    }
    if (checkActors && [...state.hunters, ...state.enemies].some(h => Math.abs(h.x - x) < b.w / 2 + 0.45 && Math.abs(h.z - z) < b.d / 2 + 0.45)) return '有獵人或魔物站在這一格，換個位置或等他們走開再放。';
    return null;
  }

  function restore(input) {
    let source = input;
    if (typeof source === 'string') { try { source = JSON.parse(source.replace(/^\uFEFF/, '')); } catch { return false; } }
    // Save versions: 2 = legacy weapon+armor; 3 = 6-slot gear; 4 = item gear. Reject v1 and unknown versions.
    if (!source || typeof source !== 'object' || Array.isArray(source) || (source.version !== 2 && source.version !== 3 && source.version !== 4)) return false;
    // 2026-10-19 起地圖縮小、村莊重排(worldRevision 4):舊存檔裡的座標(英雄、流浪英雄、魔物、集結點)和自訂建築位置在新地圖上沒有意義,
    // 所以建築回到新預設、英雄回營地、魔物與流浪英雄的位置重新來;進度、資源、等級都保留。
    // 2026-11-18 地圖擴張(worldRevision 5):村莊沒動、舊陸地全部還是陸地,所以 4 → 5 不重置任何座標與建築;
    // 只有區界跟著移動了,魔物要重新放回自己那一區(見下面還原 enemies 的地方)。
    const oldMap = source.worldRevision !== 4 && source.worldRevision !== 5;
    const regionsMoved = source.worldRevision === 4;
    state.region=REGIONS.some(r=>r.id===source.region&&r.id!=='village')?source.region:'meadow';
    state.visitedRegions=[...new Set(['village','meadow',...(Array.isArray(source.visitedRegions)?source.visitedRegions.filter(id=>REGIONS.some(r=>r.id===id)):[])])];
    for (const key of RESOURCE_KEYS) state[key] = integer(source[key], state[key], 0, 1e7);
    state.time = number(source.time, 0, 0, 240 * 99999);
    // 2026-11-26 拿掉日夜:狀態裡不再有遊戲天數 day;舊存檔的 day 不讀。舊的「今天」只拿來換算舊欄位(婉拒冷卻、好感度上次變化、補人時間)。
    const oldDay = Math.floor(state.time / OLD_DAY_SEC) + 1, oldDayLeftMs = (OLD_DAY_SEC - state.time % OLD_DAY_SEC) * 1000, loadNow = realNow();
    state.paused = source.paused === true; state.speed = integer(source.speed, 1, 1, 3); state.seed = integer(source.seed, 918273, 0, 4294967295); state.nextId = integer(source.nextId, state.nextId, state.nextId, 1e9);
    for (const key of ['totalKills', 'bossKills', 'recruited', 'wanderKills']) state[key] = integer(source[key], 0, 0, 1e7);
    state.wandererDue = integer(source.wandererDue, 0, 0, 50);   // 2026-11-25 被招募走、還沒補來的流浪英雄人數(舊存檔沒有 → 0)
    // 下一位補來的真實時間(2026-11-26):沒欠人 → null;存檔裡的值比「現在 + 間隔」還晚(換裝置/時鐘倒退)就夾回來;
    //   舊存檔(只有 wandererDue、沒有這欄)→ 照舊規則「到下一次換日」:現在 + 這一個舊遊戲日剩下的秒數(最多一個間隔)
    state.wandererNextAt = !(state.wandererDue > 0) ? null
      : Number.isFinite(source.wandererNextAt) ? Math.min(source.wandererNextAt, loadNow + REALTIME.wandererEvery)
      : loadNow + Math.min(REALTIME.wandererEvery, oldDayLeftMs);
    if (source.wanderDowns != null) state.wanderDowns = integer(source.wanderDowns, 0, 0, 1e7);
    // T126:圖鑑擊殺紀錄（舊存檔沒有這個欄位）
    state.codex = source.codex && typeof source.codex === 'object'
      ? Object.fromEntries(Object.entries(source.codex).map(([k, v]) => [String(k), integer(v, 0, 0, 1e7)]).filter(([k, v]) => v > 0 && ENEMIES[k]))
      : {};
    state.daily = source.daily && typeof source.daily === 'object' && Number.isFinite(Number(source.daily.day)) && source.daily.base && typeof source.daily.base === 'object'
      ? { day: integer(source.daily.day, 0, 0, 1e8), base: Object.fromEntries(DAILY_METRIC_KEYS.map(k => [k, integer(source.daily.base[k], 0, 0, 1e9)])), claimed: Array.isArray(source.daily.claimed) ? [...new Set(source.daily.claimed.filter(x => typeof x === 'string' && DAILY_BOUNTY_POOL.some(b => b.id === x)).slice(0, 12))] : [] }
      : null;
    state.arenaSeason = source.arenaSeason && typeof source.arenaSeason === 'object' && Number.isFinite(Number(source.arenaSeason.index))
      ? { index: integer(source.arenaSeason.index, 0, 0, 1e8), bestWins: integer(source.arenaSeason.bestWins, 0, 0, 1e7), history: Array.isArray(source.arenaSeason.history) ? source.arenaSeason.history.filter(h => h && typeof h === 'object').slice(-12).map(h => ({ index: integer(h.index, 0, 0, 1e8), wins: integer(h.wins, 0, 0, 1e7), bestWins: integer(h.bestWins, 0, 0, 1e7), day: integer(h.day, 0, 0, 1e8) })) : [] }
      : null;
    state.kills = state.totalKills;
    state.buildings.hall = integer(source.buildings?.hall, 1, 1, 5);
    for (const b of BUILDINGS) if (b.id !== 'hall') state.buildings[b.id] = integer(source.buildings?.[b.id], UNBUILT.has(b.id) ? 0 : 1, UNBUILT.has(b.id) ? 0 : 1, Math.min(5, state.buildings.hall + 1));
    // 獵人名額:開局每個職業各一位,基本名額 = 職業數 + 2(留兩個招募空位),小屋每級 +2。
    // 2026-11-14(exp/lpc-hero):原本寫死 8;加入第 7 職業「旅人」後開局 7 人只剩 1 個空位,招募第二位會被擋,
    // 所以改成跟著 CLASSES 長,6 職業時仍是 8(舊存檔/舊測試數值不變)。
    state.capacity = Math.max(8, CLASSES.length + 2) + (state.buildings.house - 1) * 2;
    const matchesLayout=old=>BUILDINGS.every(b=>{const p=source.layout?.[b.id],previous=old[b.id];return !p||(p.x===previous.x&&p.z===previous.z);});
    const migrateDefault=oldMap||(source.layoutRevision!==2&&matchesLayout(LEGACY_LAYOUT_V14))||matchesLayout(LEGACY_LAYOUT_V15)||matchesLayout(LEGACY_LAYOUT_V16)||ART_LAYOUT_HISTORY.some(matchesLayout);
    // 2026-11-28 十字大街版面(layoutRevision 4,一次性遷移):舊棋盤(layoutRevision ≤ 3)的每棟建築照「舊街區編號 (i,j)」搬到新版面同編號的建地,
    //   玩家搬過/互換過的排列、建築大小(s)都保留;等級與狀態本來就不在 layout 裡,完全不動。見 migrateLayoutV3。
    let inputLayout=migrateDefault?Object.fromEntries(BUILDINGS.map(b=>[b.id,{x:b.x,z:b.z}])):source.layout;
    if (!migrateDefault && !(source.layoutRevision >= LAYOUT_REVISION)) inputLayout = migrateLayoutV3(source.layout, source.layoutRevision || 3);
    const layout = Object.fromEntries(BUILDINGS.map(b => { const sc = number(inputLayout?.[b.id]?.s, 1, .6, 1.6); const pinned = b.id === 'dungeon'; /* 地下城入口固定在野外;其餘建築一律在村界內 */ return [b.id, { x: pinned ? b.x : number(inputLayout?.[b.id]?.x, b.x, VILLAGE_BOUNDS.minX, VILLAGE_BOUNDS.maxX), z: pinned ? b.z : number(inputLayout?.[b.id]?.z, b.z, VILLAGE_BOUNDS.minZ, VILLAGE_BOUNDS.maxZ), ...(sc !== 1 ? { s: sc } : {}) }]; }));
    settleLayout(layout);   // 不論存檔版本:壓到十字大街或跟別棟疊在一起的建築放回空的建地(大街是保留地)
    state.layout = layout;
    rebuildNavigation();
    for (const key of PRODUCT_KEYS) state.stocks[key] = integer(source.stocks?.[key], 30, 0, 1e5);
    // 持續製作(2026-11-19 新增，不升版本):舊存檔沒有這個欄位 → 全部關閉，行為跟以前一樣
    const craftTargets = source.craftTargets && typeof source.craftTargets === 'object' ? source.craftTargets : {};
    state.craftTargets ??= {};
    for (const key of PRODUCT_KEYS) state.craftTargets[key] = integer(craftTargets[key], 0, 0, CRAFT_TARGET_MAX);
    // 2026-11-16 起每格分階:舊存檔(v2/v3/v4 到 2026-11-16 為止)每格是一個數字 = 第 1 階的件數;新格式是 {1..5: 件數}。
    for (const r of RECIPES) state.gearStock[r.id] = normalizeTierStock(source.gearStock?.[r.id]);
    // 2026-11-24 舊存檔的武器庫存(gearStock.weapon,沒有類型)= 沒有主人的精鐵武器 → 併到長劍(sword),各階件數照搬
    if (source.gearStock && own(source.gearStock, 'weapon')) { const w = normalizeTierStock(source.gearStock.weapon); for (const t of GEAR_TIERS) state.gearStock.sword[t.tier] = Math.min(1e4, state.gearStock.sword[t.tier] + w[t.tier]); }
    delete state.gearStock.weapon;
    // v2 的 armor 庫存:那時 armor 就是胸甲,把數量併到 chest 第 1 階(不憑空多送五件,也不讓已造好的裝備消失)。
    state.gearStock.chest[1] = Math.min(1e4, state.gearStock.chest[1] + integer(source.gearStock?.armor, 0, 0, 1e4));
    // 村莊倉庫裡的裝備物品(v4;v2/v3 沒有這個欄位 → 空倉庫)。uid 一律重新配號;計數器不低於開局已用掉的號碼。
    // 升級件的階級(grade)跟著物品走。上限 2000 件(裝備階級上線後,換下來的舊件也進倉庫)。
    state.gearSeq = Math.max(state.gearSeq || 1, integer(source.gearSeq, 1, 1, 1e9));
    state.gearStorage = Array.isArray(source.gearStorage)
      ? source.gearStorage.filter(g => g && typeof g.itemId === 'string' && EQUIP[migrateGearId(g.itemId)]).slice(0, GEAR_STORAGE_MAX).map(g => newGearItem(migrateGearId(g.itemId), g.grade, g.affix, g))   // 倉庫的舊精鐵武器沒有主人 → 長劍
      : [];
    // 2026-12-25 裝備圖鑑（舊存檔無此欄位 → 空物件，並從倉庫回填已持有的主題裝備）
    state.gearCodex = {};
    if (source.gearCodex && typeof source.gearCodex === 'object' && !Array.isArray(source.gearCodex)) {
      for (const k of UNIQUE_GEAR_IDS) if (own(source.gearCodex, k) && source.gearCodex[k]) state.gearCodex[k] = true;
    }
    for (const g of state.gearStorage) if (isCodexItem(EQUIP[g.itemId])) state.gearCodex[g.itemId] = true;
    // 2026-12-25 道具與全村增益藥劑（舊存檔無此欄位 → 空物件）
    state.items = {};
    if (source.items && typeof source.items === 'object' && !Array.isArray(source.items)) {
      for (const k of CONSUMABLE_KEYS) if (own(source.items, k)) { const q = integer(source.items[k], 0, 0, 999); if (q > 0) state.items[k] = q; }
    }
    state.villageBuffs = {};
    const BUFF_KEYS = ['atk', 'def', 'swift', 'gold', 'xp'];
    if (source.villageBuffs && typeof source.villageBuffs === 'object' && !Array.isArray(source.villageBuffs)) {
      for (const k of BUFF_KEYS) {
        if (!own(source.villageBuffs, k)) continue;
        const b = source.villageBuffs[k];
        if (!b || typeof b !== 'object') continue;
        const left = number(b.left, 0, 0, 3600);
        if (left > 0) state.villageBuffs[k] = { left, val: number(b.val, 0, 0, 2), ...(b.hpPct ? { hpPct: number(b.hpPct, 0, 0, 2) } : {}), ...(b.crit ? { crit: number(b.crit, 0, 0, 1) } : {}), name: typeof b.name === 'string' ? b.name.slice(0, 24) : k };
      }
    }
    for (const key of MATERIAL_KEYS) state.tradeRequests[key] = integer(source.tradeRequests?.[key], state.tradeRequests[key], 0, 999);
    // 持續收購(2026-11-17 新增,不升版本):舊存檔沒有這個欄位 → 全部關閉,行為跟以前一樣;只認 true,其他值一律當關閉
    const standing = source.tradeStanding && typeof source.tradeStanding === 'object' ? source.tradeStanding : {};
    for (const key of MATERIAL_KEYS) state.tradeStanding[key] = own(standing, key) && standing[key] === true;
    // 自動整理舊裝備(2026-11-17 新增,不升版本):舊存檔沒有 → 關閉;只認 sell / salvage
    state.autoJunk = source.autoJunk === 'sell' || source.autoJunk === 'salvage' ? source.autoJunk : 'off';
    for (const key of Object.keys(state.counts)) state.counts[key] = integer(source.counts?.[key], 0, 0, 1e7);
    // Preserve additional dynamic counters written during play if present in the save.
    if (source.counts && typeof source.counts === 'object') {
      for (const key of EXTRA_COUNT_KEYS) if (own(source.counts, key)) state.counts[key] = integer(source.counts[key], 0, 0, 1e7);
    }
    state.healCooldown = number(source.healCooldown, 0, 0, 40); state.spawnTimer = number(source.spawnTimer, 0, 0, 4.5);
    if (!oldMap && source.rally && Number.isFinite(source.rally.x) && Number.isFinite(source.rally.z)) state.rally = safePoint({ x: clamp(source.rally.x,WORLD.minX+1,WORLD.maxX-1), z: clamp(source.rally.z,WORLD.minZ+1,WORLD.maxZ-1) });
    if (Array.isArray(source.hunters) && source.hunters.some(h => h && own(CLASS, normalizeClassId(h.classId)))) {
      state.hunters = []; const usedIds = new Set();
      for (const raw of source.hunters.filter(h => h && own(CLASS, normalizeClassId(h.classId))).slice(0, state.capacity)) {
        const cid = normalizeClassId(raw.classId);
        const h = newHunter(cid, safePoint(oldMap ? { x: CAMP.x, z: CAMP.z } : { x: number(raw.x,CAMP.x,WORLD.minX+1,WORLD.maxX-1), z: number(raw.z,CAMP.z,WORLD.minZ+1,WORLD.maxZ-1) }));
        if (typeof raw.id === 'string' && /^h\d{1,10}$/.test(raw.id) && !usedIds.has(raw.id)) { h.id = raw.id; state.nextId = Math.max(state.nextId, Number(raw.id.slice(1))); }
        usedIds.add(h.id);
        h.name = typeof raw.name === 'string' ? raw.name.replace(/[<>&"'`\x00-\x1f]/g, '').slice(0, 16) || h.name : h.name;
        h.rarity = own(RARITY, raw.rarity) ? raw.rarity : 'normal'; h.trait = TRAITS.some(t => t.id === raw.trait) ? raw.trait : h.trait;
        h.level = integer(raw.level, 1, 1, 100); h.xp = h.level === 100 ? 0 : number(raw.xp, 0, 0, xpNeeded(h.level) - 0.001); h.rebirths = integer(raw.rebirths, 0, 0, 20); h.skillLevel = integer(raw.skillLevel, 0, 0, 5);
        h.spec = (typeof raw.spec === 'string' && SPEC_BY_ID[raw.spec]?.classId === h.classId) ? raw.spec : defaultSpecOf(h.classId);
        h.skillCds = [3, 4, 5, 8]; h.skillCd = 3; h._skillCdShadow = 3; h.statuses = {}; h.buffs = {};
        // v4:逐格還原物品(含升級件階級 grade);v2/v3:布林值 → 鐵匠鋪同格升級件(v2 armor=true → 六件防具全穿),其餘格穿職業初始件;
        // 2026-11-16 的 v3 存檔另有 h.gearTier(每格階級)→ 升級件照那個階級發。見 restoreGear。
        restoreGear(h, raw);
        for (const sl of EQUIP_SLOTS) { const iid = h.gear?.[sl]?.itemId; if (iid && isCodexItem(EQUIP[iid])) state.gearCodex[iid] = true; }
        h.weaponLevel = (raw.gear || h.equipment.weapon) ? integer(raw.weaponLevel, 0, 0, 10) : 0;
        h.gold = integer(raw.gold, 100, 0, 1e7); for (const key of MATERIAL_KEYS) h.inventory[key] = integer(raw.inventory?.[key], 0, 0, 1e5);
        for (const key of ['satiety', 'mood', 'stamina']) h[key] = number(raw[key], 80, 0, 100);
        updateStats(h); h.hp = number(raw.hp, h.maxHp, 0, h.maxHp); h.attackTimer = number(raw.attackTimer, 0, 0, 2);
        h.mount = h.hp > 0 && isRideable(raw.mount) ? raw.mount : null;   // 騎乘(§20):舊存檔沒有欄位 → null;不認得的物種/倒地 → null
        // 性別(docs/DV2-PHASE6.md G6,只影響紙娃娃的頭):舊存檔沒有欄位/不認得的值 → 'm'。加法欄位,存檔版本不變(同 h.mount)。
        // 2026-11-15:名字認得就以名字為準(舊存檔的 id 雜湊性別會被名字更正);自訂名照存檔值。
        h.gender = nameGender(h.name) ?? (raw.gender === 'f' ? 'f' : 'm');
        h.lastTownVisit = number(raw.lastTownVisit, state.time, 0, state.time);
        if (h.hp === 0) { h.task = 'revive'; h.reviveTimer = number(raw.reviveTimer, 5, 0.1, 8); h.status = '復活中'; h.route = []; }
        else if (raw.task === 'service' && raw.serviceStarted === true && own(PRODUCTS, raw.serviceProduct)) {
          // Continue an already-paid service instead of charging its fee again after reload.
          const product = PRODUCTS[raw.serviceProduct];
          Object.assign(h, door(product.building)); h.task = 'service'; h.inTown = true; h.destination = product.building; h.serviceProduct = raw.serviceProduct; h.serviceStarted = true; h.servicePaid = raw.servicePaid === true; h.route = [];
          h.serviceDuration = number(raw.serviceDuration, 3.2, 0.1, 8); h.actionTimer = number(raw.actionTimer, 0.1, 0, h.serviceDuration); h.serviceGain = number(raw.serviceGain, 0, 0, 100);
          h.status = ({ food: '用餐中', drink: '飲用中', bed: '休息中', bandage: '休養中' })[raw.serviceProduct]; h.tradedVisit = raw.tradedVisit === true; h.shoppedVisit = raw.shoppedVisit === true;
          h.servedVisit = Array.isArray(raw.servedVisit) ? [...new Set(raw.servedVisit.filter(key => own(PRODUCTS, key)))] : [];
        } else if (raw.inTown || needProduct(h)) returnToTown(h, 'load'); else depart(h);
      }
    }
    const rebirths = state.hunters.reduce((n, h) => n + h.rebirths, 0);
    state.difficulty = integer(source.difficulty, 0, 0, DIFFICULTIES.length - 1); if (DIFFICULTIES[state.difficulty].rebirths > rebirths) state.difficulty = 0;
    state.counts.rebirths = Math.max(state.counts.rebirths, rebirths);
    // 2026-11-25 旅人/訪客取消:舊存檔的 source.visitors 不讀(直接丟掉);招募改成邀請流浪英雄(好感度在下面還原)。
    // 4 組派遣隊伍:舊存檔沒有就補上;名單裡已不存在的獵人自動剔除。
    state.dispatchTeams = normalizeTeams(source.dispatchTeams);
    // Sanitize saved wanderers (cap count, clamp stats, prevent invalid rarity crashes and XSS in names).
    const usedWIds = new Set();
    state.wanderers = Array.isArray(source.wanderers) ? source.wanderers.filter(w => w && own(CLASS, normalizeClassId(w.classId))).slice(0, 20).map(w => {
      const cid = normalizeClassId(w.classId), base = newWanderer();
      if (typeof w.id === 'string' && /^w\d{1,10}$/.test(w.id) && !usedWIds.has(w.id)) { base.id = w.id; state.nextId = Math.max(state.nextId, Number(w.id.slice(1))); }
      usedWIds.add(base.id);
      base.name = typeof w.name === 'string' ? w.name.replace(/[<>&"'`\x00-\x1f]/g, '').slice(0, 16) || base.name : base.name;
      base.classId = cid;
      base.rarity = own(RARITY, w.rarity) ? w.rarity : base.rarity;
      base.trait = TRAITS.some(t => t.id === w.trait) ? w.trait : 'brave';
      base.level = integer(w.level, base.level, 1, 100);
      base.xp = base.level === 100 ? 0 : number(w.xp, 0, 0, xpNeeded(base.level) - 0.001);
      base.rebirths = integer(w.rebirths, 0, 0, 20);
      base.skillLevel = integer(w.skillLevel, 0, 0, 5);
      base.gold = integer(w.gold, WANDER_START_GOLD, 0, 1e7);
      // 招募好感度(2026-11-25):舊存檔沒有 → 一律 AFFINITY.legacy(中段起點:普通的已經有機會,稀有以上還要村莊多照顧幾趟)
      base.affinity = number(w.affinity, AFFINITY.legacy, 0, 100);
      // 婉拒冷卻(2026-11-26 改真實時間 recruitRetryAt):最多夾到 現在 + REALTIME.recruitRetry;已經過了 → 0。
      //   舊存檔的 recruitRetryDay(「明天才能再邀」)還沒到 → 換成「這一個舊遊戲日剩下的時間」(也夾在一次冷卻內);舊欄位本身丟掉
      { const at = Number.isFinite(w.recruitRetryAt) ? w.recruitRetryAt : Number.isFinite(w.recruitRetryDay) && w.recruitRetryDay > oldDay ? loadNow + oldDayLeftMs : 0;
        const capped = Math.min(at, loadNow + REALTIME.recruitRetry); base.recruitRetryAt = capped > loadNow ? capped : 0; }
      { const last = sanitizeAffLast(w.affLast, loadNow, oldDay); if (last) base.affLast = last; }   // 最近一次好感度變化(2026-11-25);舊存檔沒有 → 不寫
      for (const key of MATERIAL_KEYS) base.inventory[key] = integer(w.inventory?.[key], 0, 0, 1e5);
      for (const key of ['satiety', 'stamina', 'mood']) base[key] = number(w[key], 100, 0, 100);
      if (!oldMap) {
        const pt = safePoint({ x: number(w.x, base.x, WORLD.minX + 1, WORLD.maxX - 1), z: number(w.z, base.z, WORLD.minZ + 1, WORLD.maxZ - 1) });
        base.x = pt.x; base.z = pt.z;
        if (REGIONS.some(r => r.id === w.regionId && r.id !== 'village')) base.regionId = w.regionId;
      }
      base.route = []; base.kiting = false; base.kiteDir = null; base.targetId = null;
      base.task = null; base.destination = null; base.inTown = false; base.serviceProduct = null; base.actionTimer = 0;
      base.tradedVisit = false; base.shoppedVisit = false; base.servedVisit = []; base.status = '遊蕩中';
      if (regionsMoved || oldMap) { base.searchTo = null; base.searchUntil = 0; }
      base.gender = nameGender(base.name) ?? (w.gender === 'f' || w.gender === 'm' ? w.gender : hunterGender(base.id));
      restoreGear(base, w);
      base.weaponLevel = (w.gear || base.equipment.weapon) ? integer(w.weaponLevel, 0, 0, 10) : 0;
      updateStats(base);
      base.hp = number(w.hp, base.maxHp, 0, base.maxHp);
      if (base.hp === 0) { base.reviveTimer = number(w.reviveTimer, 5, 0.1, 9); base.status = '倒下'; }
      else base.reviveTimer = 0;
      base.attackTimer = number(w.attackTimer, base.attackTimer, 0, 2);
      base.lastTownVisit = number(w.lastTownVisit, state.time, 0, state.time);
      base.huntRegion = !oldMap && REGIONS.some(r => r.id === w.huntRegion && r.id !== 'village') ? w.huntRegion : bestRegionFor(base).id;
      return base;
    }) : [];
    topUpWanderers();   // 至少 AFFINITY.min(4)位;補來的照 wandererClassPick 挑職業(缺祭司先補祭司)
    dedupeWandererNames();
    // 委託:章節表改過版,舊存檔的 index 要對照到新表(規則見 migrateQuest)。
    { const q = migrateQuest(source); state.quest = { index: q.index, claimed: q.claimed }; state.questRevision = QUEST_REVISION; state.questFinalPaid = q.finalPaid; }
    state.enemies = [];
    // 上限 = 最高密度下每區都打滿(以前寫死 40,比第 2 級全圖的 50 隻還少,讀檔會少怪)。
    if (!oldMap && Array.isArray(source.enemies)) for (const raw of source.enemies.filter(e => e && own(ENEMIES, e.type) && e.type !== 'boss').slice(0, REGION_DENSITY[2].cap * RING_ORDER.length)) {
      const saved = { x: number(raw.x,16,WORLD.minX+1,WORLD.maxX-1), z: number(raw.z,-2,WORLD.minZ+1,WORLD.maxZ-1) };
      // worldRevision 4 的魔物:站在舊區界裡,新區界下可能落到隔壁區(走不動,因為魔物不能離開自己的區)。留種類與血量,在原本那一區的新範圍重新找位置。
      const movedTo = regionsMoved ? (RING_ORDER.includes(raw.regionId) ? raw.regionId : (regionAt(saved.x, saved.z).id !== 'village' ? regionAt(saved.x, saved.z).id : null)) : null;
      const e = movedTo ? spawn(raw.type, null, movedTo) : spawn(raw.type, saved); e.hp = number(raw.hp, e.maxHp, 1, e.maxHp); e.attackTimer = number(raw.attackTimer, 1, 0, 2); e.age = number(raw.age, 0, 0, 1e7);
    }
    if (!state.enemies.length) { const m = mixOf('meadow'); for (let i = 0; i < 6 * MONSTER_POP; i++) spawn(m[Math.floor(random() * m.length)], null, 'meadow'); }
    state.expedition.cooldown = number(source.expedition?.cooldown, 0, 0, 60);
    if (source.expedition?.active === true) { const boss = spawn('boss', regionCenter(state.region) || REGIONS[1]); boss.hp = number(source.expedition.bossHp, boss.maxHp, 1, boss.maxHp); Object.assign(state.expedition, { active: true, bossHp: boss.hp, bossMaxHp: boss.maxHp, elapsed: number(source.expedition.elapsed, 0, 0, 210) }); }
    const rawDungeon = source.dungeon, d = state.dungeon;
    d.bestFloor = integer(rawDungeon?.bestFloor, 0, 0, 99); d.floor = d.bestFloor + 1; d.cooldown = number(rawDungeon?.cooldown, 0, 0, 20);
    d.auto = rawDungeon?.auto === true; d.startFloor = integer(rawDungeon?.startFloor, 0, 0, d.bestFloor + 1); d.events = [];
    const selected = Array.isArray(rawDungeon?.hunterIds) ? [...new Set(rawDungeon.hunterIds)].filter(hid => state.hunters.some(h => h.id === hid)).slice(0, 3) : [];
    d.hunterIds = selected;
    if (rawDungeon?.active === true && state.buildings.dungeon && selected.length === 3) {
      d.active = true; d.phase = '集結中'; d.floor = integer(rawDungeon.floor, d.bestFloor + 1, 1, d.bestFloor + 1); d.wave = integer(rawDungeon.wave, 1, 1, 3); d.time = number(rawDungeon.time, 0, 0, 180);
      // 存檔裡的這一波魔物(型別要存在、血量合理才收);舊存檔沒有 foes → 照目前這一波重新排
      const foes = Array.isArray(rawDungeon.foes) ? rawDungeon.foes.filter(f => f && own(ENEMIES, f.type) && f.type !== 'boss' && Number.isFinite(f.maxHp) && f.maxHp > 0) : [];
      d.foes = foes.slice(0, 3).map(f => ({ id: id('dg'), type: f.type, maxHp: Math.round(number(f.maxHp, 1, 1, 1e7)), hp: Math.round(number(f.hp, f.maxHp, 0, f.maxHp)), attack: number(f.attack, 13 + d.floor * 4, 1, 1e5), timer: number(f.timer, 1.5, 0, 10), every: number(f.every, 2.8, 0.5, 10), ranged: !!MONSTER_RANGED[f.type], big: !!f.big }));
      if (!d.foes.some(f => f.hp > 0)) d.foes = dgWave(d.floor, d.wave);
      dgSync();
      for (const h of state.hunters.filter(h => selected.includes(h.id))) { h.task = 'dungeon'; h.status = h.hp > 0 ? '地下城集結' : '復活中'; h.destination = 'dungeon'; route(h, [door('dungeon', h)]); }
    }
    const a = state.arena, rawArena = source.arena;
    a.wins = integer(rawArena?.wins, 0, 0, 1e6); a.losses = integer(rawArena?.losses, 0, 0, 1e6); a.cooldown = number(rawArena?.cooldown, 0, 0, ARENA_COOLDOWN);   // 舊存檔最多 25 秒,照原值讀入
    const arenaIds = Array.isArray(rawArena?.hunterIds) ? [...new Set(rawArena.hunterIds)].filter(hid => state.hunters.some(h => h.id === hid && h.task !== 'dungeon')).slice(0, 3) : [];
    a.hunterIds = arenaIds;
    if (rawArena?.active === true && state.buildings.training > 0 && arenaIds.length === 3) {
      Object.assign(a, { active: true, phase: '集結中', hunterIds: arenaIds, time: 0, enemyMaxHp: arenaFoeHp(a.wins), attackTimer: number(rawArena.attackTimer, 1, 0, 2) }); a.enemyHp = number(rawArena.enemyHp, a.enemyMaxHp, 1, a.enemyMaxHp);
      for (const h of state.hunters.filter(h => arenaIds.includes(h.id))) { h.task = 'arena'; h.status = '競技場模擬集結'; h.destination = 'training'; route(h, [door('training', h)]); }
    }
    // Restore display settings and per-region monster density inside restore() so JSON strings and loadSave() both preserve them.
    state.settings = normalizeSettings(source.settings);
    state.regionDensity = normalizeRegionDensity(source.regionDensity);
    clearPendingHits();
    state.effects = []; state.shots = []; state.log = []; log('存檔已載入。獵人重新整隊，村莊繼續運作。', 'success'); refreshQuest();
    return true;
  }

  function serializeState() {
    return JSON.parse(JSON.stringify({
      ...state,
      effects: [],
      shots: [],
      shake: null,
      hitstop: null,
      pilot: null,
      log: [],
      dungeon: { ...state.dungeon, events: [] },
      hunters: state.hunters.map(({ route, skillCds, _skillCdShadow, statuses, buffs, ...h }) => ({ ...h, spec: specOf(h).id })),
      wanderers: (state.wanderers || []).map(({ route, statuses, buffs, ...w }) => w),
    }));
  }

  // 2026-12-25 平衡共同解：技能升級改吃藥草＋亞麻布（釋放鐵礦瓶頸、消化過剩藥草）；強化 +6 起加入藥草／獸皮催化劑。
  function skillCostOf(h) { const lv = h?.skillLevel || 0; return { gold: 80 + lv * 50, herb: 6 + lv * 3, cloth: 4 + lv * 2 }; }
  function enhanceCostOf(h) { const lv = h?.weaponLevel || 0; return { gold: 60 + lv * 30, ore: 6 + lv * 3, ...(lv >= 5 ? { herb: (lv - 4) * 2, leather: (lv - 4) * 2 } : {}) }; }
  // 2026-11-18 最後一級(Lv.4→5)的費用 ×1.6(docs/BALANCE.md「建築最後一級」):地下城小隊開始買裝備後村莊收入多兩成,第 15 天建築總等級 65–69(目標 55–65、不會全滿)
  const FINAL_UPGRADE = 1.6;
  function getUpgradeCost(buildingId) {
    const b = BUILDING[buildingId];
    return b ? Object.fromEntries(Object.entries(b.cost).map(([key, amount]) => [key, Math.round(amount * UPGRADE_GROWTH ** Math.max(0, state.buildings[buildingId] - 1) * (state.buildings[buildingId] >= 4 ? FINAL_UPGRADE : 1))])) : null;
  }

  function rerouteHunters() {
    for (const h of state.hunters) {
      if (h.hp <= 0 || (h.task === 'service' && h.serviceStarted)) continue;
      if (h.destination) route(h, [door(h.destination, h)]);
      else if (h.route.length) route(h, [h.route.at(-1)]);
    }
  }

  fresh(); restore(saved);
  return {
    state,
    // 2026-11-26 真實時間的時鐘(介面算婉拒冷卻、「多久以前」用同一個;測試可換掉)
    realNow,
    setClock(fn) { clock = typeof fn === 'function' ? fn : () => Date.now(); },
    villageNav: () => vnav,   // 測試用:村內可走格與路徑(鋪面、建築與障礙算好的那一份)
    traceReturns(on = true) { returnTrace = on ? (returnTrace || []) : null; return returnTrace; },   // 測試/平衡工具:返村原因紀錄(見 traceReturn)
    tick(dt) {
      if (state.paused || !Number.isFinite(dt) || dt <= 0) return;
      ensureDaily();
      ensureArenaSeason();
      let remaining = Math.min(dt, 30) * number(state.speed, 1, 1, 3);
      while (remaining > 1e-7) { const size = Math.min(0.1, remaining); step(size); remaining -= size; }
    },
    // 招募(2026-11-25):傳流浪英雄的 id → 照好感度邀請(見 recruitWanderer;婉拒時回傳 declined: true、不收金幣)。
    // 傳職業 id(例如 'priest')= 開發／測試用的直接招募:付職業原價、新獵人 Lv.1;介面沒有任何按鈕會走這條路。
    recruit(targetId) {
      const w = (state.wanderers || []).find(v => v.id === targetId);
      if (w) return recruitWanderer(w);
      const c = own(CLASS, targetId) ? CLASS[targetId] : null; if (!c) return result(false, '找不到這位流浪英雄。');
      if (state.hunters.length >= state.capacity) return result(false, '獵人名額已滿，升級獵人小屋可以增加 2 個名額。');
      if (state.gold < c.cost) return result(false, `招募需要 ${c.cost} 村莊金幣。`);
      state.gold -= c.cost; const h = newHunter(c.id, door('house')); state.recruited++;
      log(`${RARITY[h.rarity].name}${c.name} ${h.name} 加入村莊，帶著 100 枚個人金幣。`, 'success'); refreshQuest(); return result(true, `${h.name} 已加入隊伍。`);
    },
    // 招募卡的唯讀資料:好感度、門檻、成功率、費用、能不能按(why = 鎖住的原因)。找不到 → null
    recruitQuote(wandererId) { const w = (state.wanderers || []).find(v => v.id === wandererId); return w ? recruitQuoteOf(w) : null; },
    // T127：招募卡要預覽「請進來會是什麼體質」。重用 updateStats，不另外複製一份公式；
    // 等級 1、無裝備、無轉世，跟 newHunter() 剛建立的狀態一致。
    visitorPreview(v) {
      const t = { classId: v.classId, rarity: v.rarity, trait: v.trait, level: 1, rebirths: 0, skillLevel: 0, weaponLevel: 0, equipment: emptyEquipment(), hp: 1, maxHp: 1 };
      updateStats(t);
      return { attack: t.attack, defense: t.defense, maxHp: t.maxHp, range: t.range };
    },
    getUpgradeCost,
    skillCost(hunterId) { const h = state.hunters.find(x => x.id === hunterId); return h ? skillCostOf(h) : null; },
    enhanceCost(hunterId) { const h = state.hunters.find(x => x.id === hunterId); return h ? enhanceCostOf(h) : null; },
    construct(buildingId) {
      const b = BUILDING[buildingId]; if (!b) return result(false, '找不到這棟建築。');
      if (state.buildings[buildingId]) return result(false, '這棟建築已經建好。');
      const p = buildingPoint(buildingId), error = validPlacement(buildingId, p.x, p.z, state.layout, true); if (error) return result(false, error);
      if (!canPay(b.cost)) return result(false, '建築資源不足，請先收購或累積所需材料。');
      pay(b.cost); state.buildings[buildingId] = 1; rebuildNavigation(); rerouteHunters(); effect('upgrade', p); log(`${b.name}建造完成。`, 'success'); return result(true, `${b.name}建造完成。`);
    },
    upgrade(buildingId) {
      const b = BUILDING[buildingId]; if (!b) return result(false, '找不到這棟建築。');
      if (!state.buildings[buildingId]) return result(false, '請先建造這棟設施。');
      if (state.buildings[buildingId] >= 5) return result(false, '這棟建築已達最高等級 Lv.5。');
      if (buildingId !== 'hall' && state.buildings[buildingId] + 1 > state.buildings.hall + 1) return result(false, `請先升級城鎮大廳。目前其他建築最高可達 Lv.${state.buildings.hall + 1}。`);
      const cost = getUpgradeCost(buildingId); if (!canPay(cost)) return result(false, '升級資源不足，請收購更多材料或提供獵人服務。');
      pay(cost); state.buildings[buildingId]++; state.capacity = Math.max(8, CLASSES.length + 2) + (state.buildings.house - 1) * 2;
      if (buildingId === 'enhancement') for (const h of state.hunters) updateStats(h, true);
      if (buildingId === 'hall') {
        const floor = 40 + (state.buildings.hall - 1) * 40;
        for (const k of MATERIAL_KEYS) {
          if (state.tradeStanding?.[k] && (state.tradeRequests[k] || 0) > 0 && state.tradeRequests[k] < floor) {
            state.tradeRequests[k] = floor;
          }
        }
      }
      effect('upgrade', buildingPoint(buildingId)); log(`${b.name} 升至 Lv.${state.buildings[buildingId]}。`, 'success'); refreshQuest(); return result(true, `${b.name}升級到 Lv.${state.buildings[buildingId]}！`);
    },
    // 2026-10-15 使用者指定:「把建築放進各個街區,讓整個村莊看起來整齊」。
    // 這是**玩家按一下才做**的整理(存檔格式保證自訂位置會被保留,所以不能載入時自動改):
    // 每棟建築回到 village-grid.js 的 BLOCK_PLAN 指定的那一格(地下城在村外,不動)。
    tidyVillage() {
      let moved = 0;
      for (const b of BUILDINGS) {
        if (b.id === 'dungeon') continue;
        const slot = BUILDING_SLOTS[b.id]; if (!slot) continue;
        const here = state.layout[b.id]; if (!here) continue;
        if (Math.abs(here.x - slot.x) > .01 || Math.abs(here.z - slot.z) > .01) {
          state.layout[b.id] = { x: slot.x, z: slot.z }; moved++;
        }
      }
      rebuildNavigation(); rerouteHunters();
      log(moved ? `村莊整理完成:${moved} 棟建築回到自己的街區。` : '所有建築已經在自己的街區上。');
      return result(true, moved ? `村莊整理完成（歸位 ${moved} 棟）。` : '所有建築已經在自己的街區上。', moved);
    },
    moveBuilding(buildingId, x, z) {
      const b = BUILDING[buildingId]; if (!b) return result(false, '找不到這棟建築。');
      if (buildingId === 'dungeon') return result(false, '地下城入口的位置固定。');
      if (!Number.isFinite(x) || !Number.isFinite(z)) return result(false, '請選擇有效的位置。');
      // 建地:建築一律落在點到的那一塊建地正中。目標建地有別的建築就兩棟互換;廣場(雕像)與地下城入口那一格不能蓋。
      // 2026-11-28 十字大街是道路保留地:點在大街上直接拒絕(不吸附到旁邊的建地,免得玩家以為蓋在路上了)。
      if (onMainRoad(x, z)) return result(false, '這裡是十字大街（道路保留地），不能放建築。請點大街旁邊的建地。');
      const block = blockAt(x, z);
      if (!block) return result(false, '請把建築放在村莊的建地裡。');
      if (block.use === 'plaza') return result(false, '中央廣場要保持開闊，不能蓋建築。');
      if (block.use === 'park' && blockAt(state.layout.dungeon.x, state.layout.dungeon.z) === block) return result(false, '這一格是地下城入口，不能放其他建築。');
      if (state.hunters.some(h => h.destination === buildingId && h.serviceStarted)) return result(false, '獵人正在使用這棟設施，請服務結束後再移動。');
      const slot = { x: block.x + (BUILDING_NUDGE[buildingId]?.x || 0), z: block.z + (BUILDING_NUDGE[buildingId]?.z || 0) }, here = state.layout[buildingId];
      const other = BUILDINGS.find(o => o.id !== buildingId && o.id !== 'dungeon' && blockAt(state.layout[o.id].x, state.layout[o.id].z) === block);
      if (other && state.hunters.some(h => h.destination === other.id && h.serviceStarted)) return result(false, `獵人正在使用${other.name}，請稍後再交換位置。`);
      if (other) { const ob = blockAt(here.x, here.z); state.layout[other.id] = { ...state.layout[other.id], x: ob ? ob.x + (BUILDING_NUDGE[other.id]?.x || 0) : here.x, z: ob ? ob.z + (BUILDING_NUDGE[other.id]?.z || 0) : here.z }; }
      state.layout[buildingId] = { ...here, x: slot.x, z: slot.z }; rebuildNavigation(); rerouteHunters();
      log(other ? `${b.name}和${other.name}交換了位置。` : `${b.name}已搬到新街區。`); return result(true, other ? `${b.name}與${other.name}互換位置。` : `${b.name}移動完成。`);
    },
    // 建築大小(只影響外觀):0.6～1.6 倍;畫面上還會再限制在街區能容納的最大尺寸(不壓到街道)。
    scaleBuilding(buildingId, factor) {
      const b = BUILDING[buildingId]; if (!b || buildingId === 'dungeon') return result(false, '這棟建築不能調整大小。');
      if (!Number.isFinite(factor) || factor <= 0) return result(false, '無效的倍率。');
      const cur = state.layout[buildingId].s ?? 1, next = Math.round(Math.max(.6, Math.min(1.6, cur * factor)) * 20) / 20;
      if (next === cur) return result(false, next >= 1.6 ? '已經是最大尺寸。' : '已經是最小尺寸。');
      if (next === 1) { const { s: _drop, ...rest } = state.layout[buildingId]; state.layout[buildingId] = rest; } else state.layout[buildingId] = { ...state.layout[buildingId], s: next };
      return result(true, `${b.name}大小 ${Math.round(next * 100)}%`);
    },
    craft(productId, batches = 1) {
      if (!own(PRODUCTS, productId)) return result(false, '找不到這項商品。');
      if (!Number.isInteger(batches) || batches < 1 || batches > 100) return result(false, '製作批次必須是 1 至 100 的整數。');
      const product = PRODUCTS[productId]; if (!state.buildings[product.building]) return result(false, '請先建造對應的生產設施。');
      const cost = Object.fromEntries(Object.entries(product.cost).map(([key, amount]) => [key, amount * batches])); if (!canPay(cost)) return result(false, '原料不足，請到交易所發布材料收購委託。');
      pay(cost); const amount = product.amount * batches; state.stocks[productId] += amount; state.counts.crafted += amount; if (productId === 'food') state.counts.foodCrafted += amount;
      effect('harvest', buildingPoint(product.building)); log(`${product.name} ${amount} 份已準備好。`, 'success'); refreshQuest(); return result(true, `已製作 ${amount} 份${product.name}。`);
    },
    // tier 省略 = 鐵匠鋪目前能鍛造的最高階(鐵匠鋪 Lv.N → 第 N 階,最高 GEAR_TIER_MAX)
    craftEquipment(recipeId, tier = null) {
      const base = RECIPE[recipeId]; if (!base) return result(false, '找不到這份裝備配方。');
      if (!state.buildings.forge) return result(false, '請先建造鐵匠鋪。');
      const max = forgeTier(), t = tier == null ? max : tier;
      if (!Number.isInteger(t) || t < 1 || t > GEAR_TIER_MAX) return result(false, `裝備階級必須是 1 至 ${GEAR_TIER_MAX}。`);
      if (t > max) return result(false, `鐵匠鋪升到 Lv.${t} 才能鍛造第 ${GEAR_TIERS[t - 1].numeral} 階裝備。`);
      const recipe = gearAt(base, t);
      if (!canPay(recipe.cost)) return result(false, '裝備材料不足，請先收購所需戰利品。');
      pay(recipe.cost); state.gearStock[recipe.id][t]++; state.counts.gearCrafted++; if (recipe.type === 'weapon') state.counts.weaponsCrafted++;
      effect('upgrade', buildingPoint('forge')); log(`${recipe.name}已上架；獵人返村後會用個人金幣購買或換新。`, 'success'); refreshQuest(); return result(true, `${recipe.name}已製作，售價 ${recipe.price} 金幣。`);
    },
    forgeTier,            // 鐵匠鋪目前能鍛造的最高裝備階級(0 = 還沒蓋)
    gearTierOf,           // 獵人某一格的裝備階級(0 = 沒有)
    // UI:某份配方(或某一格 = 該格所有配方合計,例如 'weapon' = 五種武器)某階(或全部)的庫存
    gearStockOf: (key, tier = null) => {
      const ids = RECIPE[key] ? [key] : recipesForSlot(key).map(r => r.id);
      return ids.reduce((n, id) => n + (tier == null ? tierStockTotal(state.gearStock[id]) : (state.gearStock[id]?.[tier] || 0)), 0);
    },
    enhance(hunterId) {
      const h = state.hunters.find(h => h.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      if (!state.buildings.enhancement) return result(false, '請先建造強化精煉所。');
      if (!h.equipment.weapon) return result(false, '這位獵人沒有穿鐵匠鋪武器(初始武器不能強化)。請先在鐵匠鋪製造武器。');
      if (h.weaponLevel >= 10) return result(false, '武器已達最高強化 +10。');
      const cost = enhanceCostOf(h); if (!canPay(cost)) return result(false, `強化需要 ${cost.gold} 村莊金幣與 ${cost.ore} 鐵礦${cost.herb ? `、${cost.herb} 藥草、${cost.leather} 獸皮` : ''}。`);
      pay(cost); h.weaponLevel++; updateStats(h, true); effect('upgrade', h); return result(true, `${h.name}的武器強化為 +${h.weaponLevel}。`);
    },
    // ── 2026-11-15 裝備物品操作(卸下/出售/分解/倉庫;UI 從 game.state.gearStorage 讀倉庫) ──
    unequipGear(hunterId, slot) {
      const h = state.hunters.find(x => x.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      if (!EQUIP_SLOTS.includes(slot)) return result(false, '沒有這個裝備格。');
      const inst = h.gear && h.gear[slot], item = gearItemOf(inst);
      if (!item) return result(false, '這個位置沒有穿裝備。');
      h.gear[slot] = null; syncGear(h); state.gearStorage.push(inst);
      log(`${h.name} 卸下${item.name},收進倉庫。`, 'info'); return result(true, `已卸下${item.name},放進倉庫。`);
    },
    storeGear(hunterId, slot) {
      const h = state.hunters.find(x => x.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      if (!EQUIP_SLOTS.includes(slot)) return result(false, '沒有這個裝備格。');
      const inst = h.gear && h.gear[slot], item = gearItemOf(inst);
      if (!item) return result(false, '這個位置沒有穿裝備。');
      h.gear[slot] = null; syncGear(h); state.gearStorage.push(inst);
      return result(true, `${item.name} 已存放進倉庫。`);
    },
    sellGear(hunterId, slot) {
      const h = state.hunters.find(x => x.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      const inst = h.gear && h.gear[slot], item = gearItemOf(inst);
      if (!item) return result(false, '這個位置沒有穿裝備。');
      h.gear[slot] = null; syncGear(h); h.gold += item.sell;
      log(`${h.name} 賣出${item.name},得到 ${item.sell} 金幣。`, 'loot'); return result(true, `賣出${item.name},${h.name} 得到 ${item.sell} 金幣。`);
    },
    salvageGear(hunterId, slot) {
      const h = state.hunters.find(x => x.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      const inst = h.gear && h.gear[slot], item = gearItemOf(inst);
      if (!item) return result(false, '這個位置沒有穿裝備。');
      h.gear[slot] = null; syncGear(h);
      const gains = Object.entries(item.salvage || {}); for (const [key, qty] of gains) h.inventory[key] = (h.inventory[key] || 0) + qty;
      const text = gains.map(([key, qty]) => `${MATERIALS[key]?.name || key}×${qty}`).join('、') || '沒有可用材料';
      log(`${h.name} 分解${item.name},回收 ${text}。`, 'info'); return result(true, `分解${item.name},回收 ${text}。`);
    },
    equipFromStorage(hunterId, uid) {
      const h = state.hunters.find(x => x.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      const index = state.gearStorage.findIndex(g => g.uid === uid); if (index < 0) return result(false, '倉庫裡找不到這件裝備。');
      const inst = state.gearStorage[index], item = gearItemOf(inst);
      if (!item) return result(false, '這件裝備的資料有問題。');
      // 2026-11-24 職業武器限制 + 2026-12-25 職業專屬裝備限制
      if (!canWield(inst.itemId, h.classId)) {
        if (item.classId && item.classId !== h.classId) return result(false, `這件裝備為${CLASS[item.classId]?.name || item.classId}專用，${CLASS[h.classId]?.name || '此職業'}無法裝備。`);
        return result(false, `${CLASS[h.classId]?.name || '這個職業'}只能使用${(CLASS_WEAPON_TYPES[h.classId] || []).map(t => WEAPON_TYPES[t]).join('、')}類武器。`);
      }
      const previous = h.gear[item.slot];
      h.gear[item.slot] = inst; state.gearStorage.splice(index, 1);
      if (previous) state.gearStorage.push(previous);
      syncGear(h); log(`${h.name} 換上${item.name}。`, 'success');
      return result(true, `${h.name} 換上${item.name}${previous ? `,原本的${gearItemOf(previous)?.name || '裝備'}已放回倉庫` : ''}。`);
    },
    // 2026-11-16 倉庫一鍵整理:換下來的舊階鍛造裝備(階級低於鐵匠鋪目前最高階)一次全部賣出或分解。
    //   只動「換下來的初始裝備,以及鍛造裝備且階級 < 目前最高階」(來源不限:自己做的、地下城／首領／委託掉落的升級件都算);目前最高階的裝備不動。dry=true 只回傳預覽。
    setAutoJunk(mode) {
      if (mode !== 'off' && mode !== 'sell' && mode !== 'salvage') return result(false, '自動整理只能是關閉、賣出或分解。');
      state.autoJunk = mode;
      return result(true, mode === 'off' ? '已關閉自動整理:換下來的舊裝備會放進倉庫。' : `已開啟自動整理:獵人換新裝時,換下來的舊階裝備直接${mode === 'sell' ? '賣出換金幣' : '分解成材料'}。`);
    },
    bulkStoredGear(kind = 'sell', dry = false) {
      const top = forgeTier(), pick = (state.gearStorage || []).filter(g => isOldGear(g, top));   // 換下來的初始裝備(最弱、14 天約 100 件)也算舊裝備
      let gold = 0; const mats = {};
      for (const g of pick) { const it = gearItemOf(g); if (!it) continue; if (kind === 'sell') gold += it.sell || 0; else for (const [k, n] of Object.entries(it.salvage || {})) mats[k] = (mats[k] || 0) + n; }
      const preview = { count: pick.length, gold, mats, top };
      if (dry || !pick.length) return { ...result(!!pick.length, pick.length ? '' : '倉庫裡沒有可以整理的舊裝備（初始裝備或低於目前最高階的鍛造裝備）。'), ...preview };
      const ids = new Set(pick.map(g => g.uid)); state.gearStorage = state.gearStorage.filter(g => !ids.has(g.uid));
      if (kind === 'sell') state.gold += gold; else for (const [k, n] of Object.entries(mats)) state[k] = (state[k] || 0) + n;
      const text = kind === 'sell' ? `${gold} 金幣` : Object.entries(mats).map(([k, n]) => `${MATERIALS[k]?.name || k}×${n}`).join('、') || '沒有材料';
      const verb = kind === 'sell' ? '賣出' : '分解';
      log(`倉庫一鍵${verb} ${pick.length} 件舊階裝備,得到 ${text}。`, 'loot');
      return { ...result(true, `${verb} ${pick.length} 件舊階裝備,得到 ${text}。`), ...preview };
    },
    sellStoredGear(uid) {
      const index = state.gearStorage.findIndex(g => g.uid === uid); if (index < 0) return result(false, '倉庫裡找不到這件裝備。');
      const item = gearItemOf(state.gearStorage[index]); if (!item) return result(false, '這件裝備的資料有問題。');
      state.gearStorage.splice(index, 1); state.gold += item.sell;
      log(`賣出倉庫中的${item.name},村莊得到 ${item.sell} 金幣。`, 'loot'); return result(true, `賣出${item.name},村莊得到 ${item.sell} 金幣。`);
    },
    salvageStoredGear(uid) {
      const index = state.gearStorage.findIndex(g => g.uid === uid); if (index < 0) return result(false, '倉庫裡找不到這件裝備。');
      const item = gearItemOf(state.gearStorage[index]); if (!item) return result(false, '這件裝備的資料有問題。');
      state.gearStorage.splice(index, 1);
      const gains = Object.entries(item.salvage || {}); for (const [key, qty] of gains) state[key] = (state[key] || 0) + qty;
      const text = gains.map(([key, qty]) => `${MATERIALS[key]?.name || key}×${qty}`).join('、') || '沒有可用材料';
      log(`分解倉庫中的${item.name},回收 ${text}。`, 'info'); return result(true, `分解${item.name},回收 ${text}。`);
    },
    trainQuote(hunterId) { const h = state.hunters.find(x => x.id === hunterId); return h ? trainQuote(h) : null; },
    train(hunterId) {
      const h = state.hunters.find(h => h.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      const blocked = trainBlock(h); if (blocked) return result(false, blocked);
      const q = trainQuote(h);
      if (h.gold < q.cost) return result(false, `修煉要 ${q.cost} 個人金幣，${h.name}目前只有 ${Math.floor(h.gold)}；狩獵或販售材料後再來。`);
      const lv0 = h.level; payTraining(h, q);
      return result(true, h.level > lv0 ? `${h.name}支付 ${q.cost} 金幣修煉，成長至 Lv.${h.level}。` : `${h.name}支付 ${q.cost} 金幣修煉，經驗增加 ${q.xp}。`);
    },
    learnSkill(hunterId) {
      const h = state.hunters.find(h => h.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      if (!state.buildings.academy) return result(false, '請先建造學院。');
      if (h.skillLevel >= 5) return result(false, '戰鬥技能已達 Lv.5。');
      const cost = skillCostOf(h); if (!canPay(cost)) return result(false, `教學需要 ${cost.gold} 村莊金幣、${cost.herb} 藥草與 ${cost.cloth} 亞麻布。`);
      pay(cost); h.skillLevel++; updateStats(h, true); effect('level', h); return result(true, `${h.name}的戰鬥技能提升至 Lv.${h.skillLevel}。`);
    },
    setHunterSpec(hunterId, specId) {
      const h = state.hunters.find(q => q.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      if (!state.buildings.academy) return result(false, '請先建造學院。');
      if ((h.skillLevel || 0) < SPEC_SWITCH_LV) return result(false, `戰鬥技能需達 Lv.${SPEC_SWITCH_LV} 才能切換流派。`);
      const sp = SPEC_BY_ID[specId];
      if (!sp || sp.classId !== h.classId) return result(false, '這個流派不屬於該獵人的職業。');
      if (specOf(h).id === sp.id) return result(true, `${h.name}目前已是「${sp.name}」流派。`);
      h.spec = sp.id;
      h.skillCds = [0, 0, 0, 0]; h.skillCd = 0; h._skillCdShadow = 0;
      effect('level', h);
      return result(true, `${h.name}已免費切換為「${sp.name}」流派！`);
    },
    reincarnate(hunterId) {
      const h = state.hunters.find(h => h.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      if (h.level < 100) return result(false, `轉世需要 Lv.100，${h.name}目前為 Lv.${h.level}。`);
      if (h.hp <= 0 || h.task === 'dungeon' || h.task === 'arena') return result(false, '請等待獵人復活或結束探險與對戰。');
      if (h.rebirths >= 20) return result(false, '這位獵人已完成全部 20 次轉世。');
      h.rebirths++; state.counts.rebirths++; h.level = 1; h.xp = 0; updateStats(h); h.hp = h.maxHp; h.satiety = 100; h.stamina = 100; h.mood = 100; effect('level', h);
      log(`${h.name}完成第 ${h.rebirths} 次轉世！等級重置為 1，基礎能力永久提高。`, 'success'); refreshQuest(); return result(true, `${h.name}完成轉世；能力加成保留，可挑戰更高難度。`);
    },
    // 2026-11-18 晉升:稀有度升一階(能力倍率 ×1→1.08→1.18→1.32→1.5),花村莊金幣與星晶。
    promoteQuote(hunterId) {
      const h = state.hunters.find(h => h.id === hunterId); if (!h) return null;
      const i = RARITIES.findIndex(r => r.id === h.rarity), next = RARITIES[i + 1]; if (!next) return { max: true };
      return { next: next.id, name: next.name, gold: PROMOTE[next.id].gold, gems: PROMOTE[next.id].gems, mult: next.mult, from: RARITIES[i].mult };
    },
    promoteHunter(hunterId) {
      const h = state.hunters.find(h => h.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      const q = this.promoteQuote(hunterId); if (q.max) return result(false, `${h.name}已經是最高稀有度「傳說」。`);
      if (h.hp <= 0 || h.task === 'dungeon' || h.task === 'arena') return result(false, '請等待獵人復活或結束探險與對戰。');   // 跟轉世同一套:戰鬥中不改能力
      if (state.gold < q.gold || state.gems < q.gems) return result(false, `晉升到${q.name}需要 ${q.gold} 村莊金幣與 ${q.gems} 星晶。`);
      state.gold -= q.gold; state.gems -= q.gems; h.rarity = q.next; updateStats(h, true); effect('level', h);
      state.counts.promoted = (state.counts.promoted || 0) + 1;
      log(`${h.name}晉升為${q.name}！能力倍率 ×${q.mult}。`, 'success'); return result(true, `${h.name}晉升為${q.name}。`);
    },
    // 2026-11-18 送別獵人:名額滿了(小屋滿級)時讓位給更好的旅人。唯讀檢查 dismissCheck 是單一來源,UI 的鎖定原因也讀它。
    //   不能送別:倒下/復活中、在地下城或競技場(含已出發的小隊名單)、送別後少於 3 人(地下城/競技場要 3 人)、
    //   送別後全體轉世次數低於目前狩獵難度的門檻(讀檔時會把難度打回初級,所以先擋下,請玩家先調低難度)。
    dismissCheck(hunterId) {
      const h = state.hunters.find(x => x.id === hunterId); if (!h) return { ok: false, why: '找不到這位獵人。' };
      const d = state.dungeon, a = state.arena;
      if (h.hp <= 0 || h.task === 'revive') return { ok: false, why: '倒下了，復活後才能送別。' };
      if (h.task === 'dungeon' || (d.active && (d.hunterIds || []).includes(h.id))) return { ok: false, why: '還在地下城裡，撤退回村後才能送別。' };
      if (h.task === 'arena' || (a?.active && (a.hunterIds || []).includes(h.id))) return { ok: false, why: '競技場打完才能送別。' };
      if (state.hunters.length <= 3) return { ok: false, why: '村裡至少要留 3 位獵人（地下城與競技場要 3 人組隊）。' };
      const diff = DIFFICULTIES[state.difficulty], left = state.hunters.reduce((n, q) => n + (q === h ? 0 : q.rebirths), 0);
      if (diff && diff.rebirths > left) return { ok: false, why: `送別後全體轉世只剩 ${left} 次，低於「${diff.name}」難度的門檻 ${diff.rebirths} 次；請先調低狩獵難度。` };
      return { ok: true, why: '' };
    },
    dismissHunter(hunterId) {
      const chk = this.dismissCheck(hunterId); if (!chk.ok) return result(false, chk.why);
      const index = state.hunters.findIndex(x => x.id === hunterId), h = state.hunters[index], id = h.id;
      // 身上的裝備物品一件不少放回村莊倉庫(跟 unequipGear 同一條路:實例原封不動 push 進 gearStorage,不走自動整理)
      let returned = 0;
      for (const slot of EQUIP_SLOTS) { const inst = h.gear && h.gear[slot]; if (gearItemOf(inst)) { state.gearStorage.push(inst); returned++; } }
      state.hunters.splice(index, 1);
      // 清掉所有指向這位獵人的 id:地下城/競技場的待選名單、派遣隊伍、手動操控、魔物的近身名額、飛行中的箭
      const d = state.dungeon, a = state.arena;
      if (Array.isArray(d.hunterIds)) d.hunterIds = d.hunterIds.filter(x => x !== id);
      if (a && Array.isArray(a.hunterIds)) a.hunterIds = a.hunterIds.filter(x => x !== id);
      for (const t of state.dispatchTeams || []) if (Array.isArray(t.ids)) t.ids = t.ids.filter(x => x !== id);
      if (state.pilot && state.pilot.id === id) state.pilot = null;
      for (const e of state.enemies) if (e.slotFor === id) { e.slotFor = null; e.engaged = false; }
      if (Array.isArray(state.shots)) state.shots = state.shots.filter(s => s.ownerId !== id);
      for (let i = pendingEnemyHits.length - 1; i >= 0; i--) {
        const ph = pendingEnemyHits[i];
        if ((!ph.isWanderer && ph.attackerId === id) || ph.srcId === id) pendingEnemyHits.splice(i, 1);
      }
      for (let i = pendingHits.length - 1; i >= 0; i--) if (pendingHits[i].id === id) pendingHits.splice(i, 1);
      log(`「${h.name}」離開了村莊，踏上新的旅程。`, 'info'); refreshQuest();
      return result(true, `${h.name}離開了村莊${returned ? `，${returned} 件裝備已放回倉庫` : ''}。`);
    },
    setDifficulty(difficultyId) {
      const difficulty = DIFFICULTIES.find(d => d.id === difficultyId); if (!difficulty) return result(false, '找不到這個狩獵難度。');
      if (state.expedition.active || state.dungeon.active || state.arena.active) return result(false, '討伐、地下城或對戰進行中，請結束後再切換難度。');
      const rebirths = state.hunters.reduce((sum, h) => sum + h.rebirths, 0); if (rebirths < difficulty.rebirths) return result(false, `${difficulty.name}難度需要全體獵人累計 ${difficulty.rebirths} 次轉世。`);
      state.difficulty = difficulty.id; clearPendingHits(); recentDowns.length = 0; state.enemies = []; const dm = mixOf(state.region || 'meadow'); for (let i = 0; i < 8 * MONSTER_POP; i++) spawn(dm[Math.floor(random() * dm.length)], null, state.region && state.region !== 'village' ? state.region : 'meadow');
      for (const h of state.hunters) h.targetId = null;
      for (const w of state.wanderers || []) { w.targetId = null; updateStats(w, true); }
      log(`狩獵難度切換為「${difficulty.name}」。`, 'warning'); return result(true, `已切換為${difficulty.name}難度。`);
    },
    setTradeRequest(materialId, amount) {
      if (!own(MATERIALS, materialId)) return result(false, '找不到這項材料。');
      if (!Number.isInteger(amount) || amount < 0 || amount > 999) return result(false, '收購數量必須是 0 至 999 的整數。');
      state.tradeRequests[materialId] = amount; const nm = MATERIALS[materialId].name;
      if (state.tradeStanding?.[materialId]) return result(true, amount ? `${nm}持續收購：維持庫存 ${amount} 份（目前 ${Math.floor(state[materialId] || 0)} 份），單價 ${MATERIALS[materialId].price} 金幣。` : `已停止收購${nm}。`);
      return result(true, amount ? `已委託收購 ${amount} 份${nm}，單價 ${MATERIALS[materialId].price} 金幣。` : `已停止收購${nm}。`);
    },
    // 持續收購 = 維持庫存 N(2026-11-24,見 tradeRoom):庫存低於 N 才收、最多收到 N;金庫低於保留額(tradeReserve)就暫停,不會把金庫買空
    tradeReserve,
    setTradeStanding(materialId, on) {
      if (!own(MATERIALS, materialId)) return result(false, '找不到這項材料。');
      if (typeof on !== 'boolean') return result(false, '持續收購只能開或關。');
      state.tradeStanding[materialId] = on; const name = MATERIALS[materialId].name;
      return result(true, on ? (state.tradeRequests[materialId] ? `${name}改為持續收購：庫存低於 ${state.tradeRequests[materialId]} 份就收購，最多補到 ${state.tradeRequests[materialId]} 份。` : `${name}改為持續收購，請設定要維持的庫存。`) : `${name}改回一般收購：買滿就停。`);
    },
    // 持續製作:設定每種生活物資的目標庫存(0 = 關閉)。庫存低於目標時遊戲每秒自動用現有材料補到目標，
    // 材料不夠就暫停等材料;設施沒蓋、目標 0 都不會動作。
    craftTargetOf,
    // 一次關掉所有持續製作(UI 的「全部關閉」)；回傳關掉幾項
    clearCraftTargets() {
      const ids = PRODUCT_KEYS.filter(id => craftTargetOf(id) > 0);
      for (const id of ids) { state.craftTargets[id] = 0; autoCraftStalled.delete(id); }
      return result(true, ids.length ? `已關閉 ${ids.length} 項持續製作。` : '目前沒有開啟中的持續製作。');
    },
    setCraftTarget(productId, amount) {
      if (!own(PRODUCTS, productId)) return result(false, '找不到這項商品。');
      const n = Math.round(Number(amount));
      if (!Number.isFinite(n) || n < 0 || n > CRAFT_TARGET_MAX) return result(false, `目標數量必須是 0 至 ${CRAFT_TARGET_MAX} 份的整數。`);
      if (n && !state.buildings[PRODUCTS[productId].building]) return result(false, '請先建造對應的生產設施。');
      state.craftTargets ??= {}; state.craftTargets[productId] = n; if (!n) autoCraftStalled.delete(productId);
      const name = PRODUCTS[productId].name;
      return result(true, n ? `${name}改為持續製作：庫存低於 ${n} 份就自動補到 ${n} 份。` : `${name}已停止持續製作。`);
    },
    // 2026-11-16 交易所行商直購(pixel-data MERCHANT):補足某份成本(建築/升級/製作)缺的材料。
    // merchantQuote(cost) → { ok, short:{材料:缺幾份}, gold:補料要花的金幣, total:補料＋成本本身的金幣, unit:{材料:單價}, reason }
    //   ok=false 時 reason 說明為什麼不能補(沒有交易所、缺的是金幣/星晶這類不能買的東西、金幣不夠)。
    dropAmount,   // 野外材料掉落量(隨難度提高;測試與 UI 預覽用)
    // 2026-11-18 UX:某材料的特產區(全圖每隻掉最多的區)名稱;交易所「缺料」提示用
    specialtyRegion(k) { const rid = Object.keys(REGION_SUPPLY).find(r => REGION_SUPPLY[r][k] === 1); return rid ? REGIONS.find(r => r.id === rid) || null : null; },
    villageNeed,   // 村莊缺料程度 { 材料: 0–1 }(交易所收購中、存量低於收購數量);獵人自主挑區的偏好用
    autoHuntPick(hunterId) { const h = state.hunters.find(x => x.id === hunterId); return h ? autoHuntRegion(h) : null; },   // 這位獵人現在自己出門會挑哪一區(測試與 UI 用;不改任何狀態)
    huntRoom(regionId) { return REGIONS.some(r => r.id === regionId && r.id !== 'village') ? huntRoom(regionId) : 0; },   // 狩獵區容量(幾位獵人打得飽;見 HUNT_ROOM)
    servicePrice,   // 設施服務的目前售價(隨設施等級上升;UI 顯示用)
    merchantRate() { const lv = state.buildings.trading || 0; return lv ? Math.max(MERCHANT.floor, MERCHANT.markup - MERCHANT.step * (lv - 1)) : 0; },
    merchantQuote(cost = {}) {
      const rate = this.merchantRate(), short = {}, unit = {}; let gold = 0;
      for (const [k, need] of Object.entries(cost || {})) {
        const lack = Math.max(0, Math.ceil(need - (state[k] || 0))); if (!lack) continue;
        if (!own(MATERIALS, k)) return { ok: false, short, gold: 0, total: 0, unit, reason: k === 'gold' ? '金幣不足' : k === 'gems' ? '星晶不足（只能從地下城與首領取得）' : '資源不足' };
        unit[k] = Math.ceil(MATERIALS[k].price * rate); short[k] = lack; gold += lack * unit[k];
      }
      const total = gold + (cost?.gold || 0);
      if (!rate && gold) return { ok: false, short, gold, total, unit, reason: '需要先建造交易所才能向行商購買材料' };
      if (state.gold < total) return { ok: false, short, gold, total, unit, reason: `金幣不足：補料需要 ${gold} 金${cost?.gold ? `，加上本身 ${cost.gold} 金` : ''}` };
      return { ok: true, short, gold, total, unit, reason: '' };
    },
    // 只買缺的那部分材料(不付成本本身);成功後呼叫端再照常 construct/upgrade/craft。
    // 2026-11-17 多的材料半價賣給行商(藥草、小麥粉常堆到幾百份用不完;木材鐵礦才是建設瓶頸)。單價 = 收購價 × MERCHANT.sell,低於收購價 → 不會有買低賣高的迴圈。
    // 2026-11-18 後期:金幣堆到用不完(有修煉的玩家 36 天 7–10 萬),星晶卡住晉升 → 交易所 Lv.5 起可向行商買星晶
    buyGems(lots = 1) {
      const lv = state.buildings.trading || 0; if (lv < MERCHANT.gemTrading) return result(false, `交易所 Lv.${MERCHANT.gemTrading} 才能向行商買星晶。`);
      const k = Math.max(1, Math.floor(Number(lots) || 1)), n = k * MERCHANT.gemLot, cost = n * MERCHANT.gemPrice;
      if ((state.gold || 0) < cost) return result(false, `金幣不足：${n} 顆星晶要 ${cost} 金。`);
      state.gold -= cost; state.gems += n; state.counts.gemsBought = (state.counts.gemsBought || 0) + n; state.counts.gemsBoughtGold = (state.counts.gemsBoughtGold || 0) + cost;
      log(`向行商買了 ${n} 顆星晶，花費 ${cost} 金幣。`, 'info'); return result(true, `買到 ${n} 顆星晶（${cost} 金）。`);
    },
    sellMaterial(materialId, amount) {
      const m = MATERIALS[materialId]; if (!m) return result(false, '沒有這種材料。');
      if (!state.buildings.trading) return result(false, '請先建造交易所。');
      const n = Math.min(Math.floor(Number(amount) || 0), Math.floor(state[materialId] || 0));
      if (n <= 0) return result(false, `${m.name}沒有庫存可以賣。`);
      const gold = Math.floor(n * m.price * MERCHANT.sell);
      state[materialId] -= n; state.gold += gold;
      state.counts.matSold = (state.counts.matSold || 0) + n; state.counts.matSoldGold = (state.counts.matSoldGold || 0) + gold;
      log(`賣給行商 ${n} 份${m.name}，得到 ${gold} 金幣。`, 'info'); return result(true, `賣出 ${n} 份${m.name}，得到 ${gold} 金幣。`);
    },
    buyMaterials(cost = {}) {
      const q = this.merchantQuote(cost);
      if (!Object.keys(q.short).length) return { ...result(false, '材料已經足夠，不需要購買。'), spent: 0 };
      if (!q.ok) return { ...result(false, q.reason), spent: 0 };
      state.gold -= q.gold; for (const [k, n] of Object.entries(q.short)) state[k] += n;
      state.counts.merchantBuys = (state.counts.merchantBuys || 0) + 1;
      const what = Object.entries(q.short).map(([k, n]) => `${MATERIALS[k].name} ${n}`).join('、');
      log(`向交易所行商購買 ${what}，花費 ${q.gold} 金幣。`, 'loot'); effect('loot', buildingPoint('trading'), { text: `-${q.gold}`, color: '#e4c97b' });
      return { ...result(true, `已向行商購買 ${what}（${q.gold} 金幣）。`), spent: q.gold };
    },
    heal() {
      if (state.healCooldown > 0) return result(false, `治癒祝福還需 ${Math.ceil(state.healCooldown)} 秒。`);
      for (const h of state.hunters) if (h.hp > 0) { h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.45); effect('heal', h); }
      state.healCooldown = 40; return result(true, '所有存活獵人恢復 45% 生命。');
    },
    expedition() {
      if (state.expedition.active) return result(false, '獵人正在討伐森林領主。');
      if (state.expedition.cooldown > 0) return result(false, `整備中，${Math.ceil(state.expedition.cooldown)} 秒後可再次討伐。`);
      if (!state.hunters.some(h => h.hp > 0 && h.task !== 'dungeon' && h.task !== 'arena')) return result(false, '目前沒有可出征的獵人。');
      const boss = spawn('boss', regionCenter(state.region) || REGIONS[1]); Object.assign(state.expedition, { active: true, bossHp: boss.hp, bossMaxHp: boss.maxHp, elapsed: 0 });
      for (const h of state.hunters) if (!h.task && h.hp > 0) h.targetId = boss.id;
      const leader = state.hunters.find(h => h.hp > 0 && h.targetId === boss.id) || state.hunters.find(h => h.hp > 0);
      log('森林領主現身！村外獵人開始集結討伐。', 'warning'); effect('boss', boss); return result(true, '森林領主已出現，獵人正前往討伐！');
    },
    // 這三位從第 want 層出發時實際從第幾層開始(唯讀)。2026-11-24 起玩家選的隊伍不再降層 → 就是選的那層(clamp 到 1 ~ 最高紀錄 +1);建議層看 dungeonAssess().safeFloor
    dungeonStartFloor(hunterIds, want) {
      const d = state.dungeon;
      return clamp(Math.floor(number(want, d.startFloor || d.bestFloor + 1, 1, 100)), 1, d.bestFloor + 1);
    },
    // 2026-11-24(B9/B5)地下城出發前的風險評估(唯讀、不擲骰、不改 state;面板每 0.25 秒用「現在」的生命與飽食重算):
    //   跟自動續戰／出發體檢同一套 dgForecast 與門檻(DG_FIT_RISK、DG_FIT_TIME、DG_FIT_MIN_HP)。
    //   → { floor, verdict: 'safe'|'risky'|'danger', risk, secs, timeLimit, safeFloor(估得過的最深一層,1 是底線), weak:[生命不到出發門檻的人], tired:[飢餓或疲勞 → 普攻 ×0.6 的人], penalty }
    dungeonAssess(hunterIds, want) {
      const d = state.dungeon, floor = clamp(Math.floor(number(want, d.startFloor || d.bestFloor + 1, 1, 100)), 1, d.bestFloor + 1);
      const party = (hunterIds || []).map(hid => state.hunters.find(h => h.id === hid)).filter(Boolean);
      const tired = party.filter(dgTired).map(h => h.name), weak = party.filter(h => h.hp < h.maxHp * DG_FIT_MIN_HP).map(h => h.name);
      if (party.length !== 3 || party.some(h => h.hp <= 0)) return { floor, verdict: null, risk: Infinity, secs: Infinity, timeLimit: DG_TIME_LIMIT, safeFloor: floor, weak, tired, penalty: DG_TIRED_MULT };
      const f = dgForecast(party, floor), fit = f.risk <= DG_FIT_RISK && f.secs <= DG_TIME_LIMIT * DG_FIT_TIME;
      const verdict = fit && !weak.length ? 'safe' : f.risk <= DG_RETREAT_RISK && f.secs <= DG_TIME_LIMIT && !weak.length ? 'risky' : 'danger';
      return { floor, verdict, risk: Number.isFinite(f.risk) ? Math.round(f.risk * 100) / 100 : Infinity, secs: Number.isFinite(f.secs) ? Math.round(f.secs) : Infinity, timeLimit: DG_TIME_LIMIT,
        safeFloor: dgSafeStart(party, floor), weak, tired, penalty: DG_TIRED_MULT };
    },
    dungeonTimeLimit: DG_TIME_LIMIT,
    // 2026-11-17 推薦隊伍(唯讀、不呼叫 random、不改 state;見 dgRecommend):startFloor 省略 = 下次出發的層(d.startFloor 或最高紀錄 +1)
    // → { ok, ids, floor(估計能安全推進到第幾層,0 = 連第 1 層都有風險), start(實際出發層), risk, message }
    recommendDungeonParty(startFloor = null) {
      const d = state.dungeon, want = clamp(Math.floor(number(startFloor, d.startFloor || d.bestFloor + 1, 1, 100)), 1, d.bestFloor + 1);
      const best = dgRecommend(want);
      if (!best) return { ok: false, ids: [], floor: 0, start: want, risk: Infinity, message: `能出發的獵人不到 3 位（要活著、不在競技場，生命至少 ${Math.round(DG_FIT_MIN_HP * 100)}%）。` };
      const names = best.party.map(h => h.name).join('、');
      return { ok: true, ids: best.party.map(h => h.id), floor: best.reach, start: best.start, risk: best.risk,
        message: best.reach > 0 ? `推薦：${names}（${d.auto ? '' : '開自動續戰'}可安全推進到第 ${best.reach} 層）` : `推薦：${names}（目前連第 1 層都有風險，先練等或休養）` };
    },
    // 2026-11-26 任一支三人隊「能安全推進到第幾層」(唯讀、不擲骰、不改 state):跟推薦隊伍同一段計算(dgReach),
    //   但預設用滿血估(rested)→ 正在地下城裡殘血的小隊和村裡滿血的人可以公平比較(「現在這隊 vs 推薦隊伍」,docs/BALANCE.md「地下城小隊換人」)。
    //   startFloor 省略 = 最高紀錄 +1;往上最多估到 max(出發層, 最高紀錄 +1) + DG_REC_AHEAD 層(跟推薦隊伍同一個上限)。
    //   → { ok, floor(能推進到第幾層,0 = 連出發層都估不過), start };不是 3 位不同的存活獵人 → ok:false
    dungeonReach(hunterIds, startFloor = null, { rested = true } = {}) {
      const d = state.dungeon, want = clamp(Math.floor(number(startFloor, d.bestFloor + 1, 1, 100)), 1, d.bestFloor + 1);
      const party = (hunterIds || []).map(hid => state.hunters.find(h => h.id === hid)).filter(Boolean);
      if (party.length !== 3 || new Set(party).size !== 3 || party.some(h => h.hp <= 0)) return { ok: false, floor: 0, start: want };
      const r = dgReach(party, want, dgRecCap(want), rested ? h => h.maxHp : h => h.hp);
      return { ok: true, floor: r.reach, start: r.start };
    },
    // 2026-11-17 UI 用(唯讀):通過第 floor 層會拿到的獎勵 →{ first, village:{gold,ore,gems}, gold, xp }(gold/xp 是每位獵人);floorCleared 同一支公式
    dungeonReward(floor) { const f = clamp(Math.floor(number(floor, 1, 1, 100)), 1, 100); return dgFloorReward(f, f > state.dungeon.bestFloor); },
    retreatDungeon() { if (!state.dungeon.active) return result(false, '地下城小隊不在探險中。'); endDungeon(false, true); return result(true, '小隊撤退，正返回村莊。'); },
    setDungeonAuto(on) { state.dungeon.auto = !!on; return result(true, on ? '自動續戰：打完一層會直接挑戰下一層。' : '自動續戰已關閉：打完這一層就回村。'); },
    setDungeonStart(floor) { const d = state.dungeon, f = clamp(Math.floor(number(floor, d.bestFloor + 1, 1, 100)), 1, d.bestFloor + 1); d.startFloor = f >= d.bestFloor + 1 ? 0 : f; return result(true, `下次從第 ${f} 層出發。`); },
    startDungeon(hunterIds = null, startFloor = null) {
      if (!state.buildings.dungeon) return result(false, '請先建造地下城入口。');
      const d = state.dungeon; if (d.active) return result(false, '地下城小隊正在探險。');
      if (d.cooldown > 0) return result(false, `小隊整備還需要 ${Math.ceil(d.cooldown)} 秒。`);
      let selected;
      // 自動挑隊(2026-11-17):先用推薦隊伍(dgRecommend,看職業組合估得最深的三人);能出發的不到 3 位才退回舊規則(血量比例最高 → 攻擊),讓下面的血量門檻說明誰要休養
      if (hunterIds === null) {
        const want0 = clamp(Math.floor(number(startFloor, d.startFloor || d.bestFloor + 1, 1, 100)), 1, d.bestFloor + 1), rec = dgRecommend(want0);
        selected = rec ? rec.party : state.hunters.filter(h => h.hp > 0 && h.task !== 'revive' && h.task !== 'arena').sort((a, b) => b.hp / b.maxHp - a.hp / a.maxHp || b.attack - a.attack).slice(0, 3);
      } else {
        if (!Array.isArray(hunterIds) || hunterIds.length !== 3 || new Set(hunterIds).size !== 3) return result(false, '請選擇 3 位不同的存活獵人。');
        selected = hunterIds.map(hid => state.hunters.find(h => h.id === hid)).filter(Boolean);
      }
      if (state.expedition?.active) return result(false, '森林領主討伐進行中，暫時無法出發地下城。');
      if (selected.length !== 3 || selected.some(h => h.hp <= 0 || h.task === 'revive' || h.task === 'arena')) return result(false, '地下城探險需要 3 位未參與競技場的存活獵人。');
      // 出發血量門檻(2026-11-17):dgFitStart 會把祭司的補血攤在整層,殘血隊員也估得過 → 出發時每人至少 DG_FIT_MIN_HP 生命(跟自動續戰同一條線)。
      // 自動挑隊本來就先挑血量比例最高的,挑出來還有人不夠 → 大家都殘血,等回血再出發。
      const weak = selected.find(h => h.hp < h.maxHp * DG_FIT_MIN_HP);
      if (weak) return result(false, `${weak.name}的生命不到 ${Math.round(DG_FIT_MIN_HP * 100)}%，先休養再進地下城。`);
      const want = clamp(Math.floor(number(startFloor, d.startFloor || d.bestFloor + 1, 1, 100)), 1, d.bestFloor + 1);   // 從第幾層開始:1 ~ 最高紀錄 +1
      // 2026-11-24(B9,使用者選 b):玩家自己選的隊伍與起始層照選的出發,不再強制降層;風險只在面板上提示(dungeonAssess)。
      //   只有「遊戲自己挑隊」(hunterIds = null,模擬器/自動流程)才照舊從估得過的最深一層出發(dgSafeStart),並寫一行日誌說明。
      const floor = hunterIds === null ? dgSafeStart(selected, want) : want;
      if (floor < want) log(`估計這支小隊打不過第 ${want} 層，改從第 ${floor} 層出發。`, 'info');
      Object.assign(d, { active: true, floor, wave: 1, time: 0, hunterIds: selected.map(h => h.id), reward: {}, phase: '集結中', attackTimer: 1.5, foes: dgWave(floor, 1), events: [], rest: 0 }); dgSync();      for (const h of selected) { h.task = 'dungeon'; h.destination = 'dungeon'; h.status = '地下城集結'; h.targetId = null; h.serviceProduct = null; h.serviceStarted = false; route(h, [door('dungeon', h)]); }
      log(`${selected.map(h => h.name).join('、')}前往地下城第 ${d.floor} 層${d.auto ? '（自動續戰）' : ''}。`, 'info'); return result(true, '三位獵人已組成小隊，正在前往地下城入口。');
    },
    // 競技場下一場打贏的獎勵(UI 預覽用,跟 endArena 同一條公式，40 勝後星晶不封頂)
    arenaReward() { const w0 = state.arena.wins, w = Math.min(ARENA_CAP, w0); return { gold: 90 + w * 25, gems: (w0 + 1) % 5 === 0 ? 2 + Math.floor(w0 / 10) : 0, xp: 80 + w * 30 }; },
    // 2026-11-16 競技場推薦隊伍(唯讀、不擲骰):對手每次打隨機一人、每秒傷害固定,勝負主要看輸出 →
    //   挑「每秒傷害」(攻擊 ÷ 出手間隔)最高、生命 ≥35%、沒在地下城／復活中的三人。
    // 下一場競技場對手的生命／攻擊(面板顯示用,跟 startArena 同一條公式)
    // 首領面板預覽:在目前生態區召喚時的生命與獎勵(跟 spawn / 擊倒結算同一套倍率)
    // 最近 DOWN_WINDOW 遊戲秒(1× = 4 分鐘)倒下幾次、最常倒在哪、最常被誰打倒
    downReport() {
      const list = recentDowns.filter(d => d.at <= state.time && state.time - d.at <= DOWN_WINDOW);
      const top = key => { const n = {}; let best = null; for (const d of list) { const v = d[key]; if (!v) continue; n[v] = (n[v] || 0) + 1; if (!best || n[v] > n[best]) best = v; } return best; };
      return { count: list.length, place: top('place'), foe: top('foe') };
    },
    bossPreview() { const region = REGIONS.find(r => r.id === state.region) || REGIONS[1], risk = bossRiskOf(region.id), m = DIFFICULTIES[state.difficulty]?.mult ?? 1; return { region: region.name, risk, hp: Math.round(ENEMIES.boss.hp * (m * (region.risk || 1))), attack: scaledFoeAttack(ENEMIES.boss.attack, region.risk || 1), ...bossLoot(risk) }; },
    arenaFoe() { const w = state.arena?.wins || 0; return { hp: arenaFoeHp(w), atk: arenaFoeAtk(w) }; },
    // 2026-11-24 開賽前的勝算(B4 重寫):跟實戰跑同一支 arenaFight(技能、狀態、聖盾減傷、荊棘、出手時序都一樣),
    //   用固定種子的獨立亂數試打 ARENA_ODDS_TRIALS 場 → 同一個局面永遠算出同一個數字;不動遊戲狀態與遊戲亂數。
    //   起始生命 = 現在的生命(集結時不扣血也不回血,實戰就是從這個生命開打);技能冷卻、增益、異常狀態也照現在的(集結時不會倒數)。
    //   輸入(生命、隊伍、裝備、等級、技能冷卻取整秒、對手勝場、建築)沒變就直接回快取,面板可以每 0.25 秒問一次。
    arenaOdds(ids) {
      const party = (ids || []).map(id => state.hunters.find(h => h.id === id)).filter(Boolean);
      if (party.length !== 3 || party.every(h => h.hp <= 0)) return null;
      return arenaPredict(party);
    },
    recommendArenaParty() {
      const ok = state.hunters.filter(h => h.hp > 0 && h.task !== 'dungeon' && h.task !== 'revive' && h.hp >= h.maxHp * 0.35);
      if (ok.length < 3) return { ...result(false, '可以上場的獵人不到 3 位（需要存活、不在地下城、生命至少 35%）。'), ids: [] };
      const pick = [...ok].sort((a, b) => b.attack / arenaInterval(b) - a.attack / arenaInterval(a) || b.maxHp - a.maxHp).slice(0, 3);
      const dps = Math.round(pick.reduce((n, h) => n + h.attack / arenaInterval(h), 0));
      return { ...result(true, `推薦：${pick.map(h => h.name).join('、')}（合計每秒傷害約 ${dps}）`), ids: pick.map(h => h.id), dps };
    },
    startArena(hunterIds = null) {
      if (!state.buildings.training) return result(false, '請先建造修煉地，開放競技場模擬對戰。');
      const a = state.arena; if (a.active) return result(false, '模擬對戰正在進行。');
      if (a.cooldown > 0) return result(false, `隊伍還需整備 ${Math.ceil(a.cooldown)} 秒。`);
      if (state.expedition.active) return result(false, '森林領主討伐中，村外獵人都要上陣；討伐結束後再開始模擬對戰。');   // 見 ARENA_COOLDOWN 的說明
      let selected;
      if (hunterIds === null) selected = state.hunters.filter(h => h.hp > 0 && h.task !== 'dungeon' && h.task !== 'revive').sort((a, b) => b.hp / b.maxHp - a.hp / a.maxHp || b.attack - a.attack).slice(0, 3);
      else { if (!Array.isArray(hunterIds) || hunterIds.length !== 3 || new Set(hunterIds).size !== 3) return result(false, '請選擇 3 位不同的存活獵人。'); selected = hunterIds.map(hid => state.hunters.find(h => h.id === hid)).filter(Boolean); }
      if (selected.length !== 3 || selected.some(h => h.hp <= 0 || h.task === 'dungeon' || h.task === 'revive')) return result(false, '請準備 3 位未參與地下城的存活獵人。');
      Object.assign(a, { active: true, phase: '集結中', time: 0, hunterIds: selected.map(h => h.id), enemyMaxHp: arenaFoeHp(a.wins), attackTimer: 1.5, reward: 0 }); a.enemyHp = a.enemyMaxHp;
      for (const h of selected) { h.task = 'arena'; h.destination = 'training'; h.status = '競技場模擬集結'; h.targetId = null; h.serviceProduct = null; h.serviceStarted = false; route(h, [door('training', h)]); }
      log('三人小隊開始與暮林訓練隊進行離線模擬對戰。', 'info'); return result(true, '競技場模擬對戰已開始，對手為 NPC 訓練隊。');
    },
    // ── 離線／背景掛機(2026-10-30 使用者:「離線後也等同掛機要持續計算各種數據,最大八小時」) ──
    // 8 小時照 0.1 秒一步完整模擬要好幾分鐘(桌機實測 600 秒 ≈ 7.7 秒)→ 先真的模擬前 OFFLINE.sample 秒(UI 分段呼叫 simulate,畫面不卡),
    // 其餘時間照這段的速率外推:擊倒數、各項統計(只外推增加的)、每位獵人的經驗(會升級)與個人金幣;
    // 遊戲時間、天數、冷卻照實際經過。地下城最高樓層不外推(自動續戰的小隊照實打完剩下的時間)。
    // 2026-11-18 校正(離線 1 小時村莊金幣是線上的 5 倍、4 小時 19 倍;docs/BALANCE.md「離線收益」):
    //   ・速率窗:前 OFFLINE.warm 秒是暖機(載入存檔後全員從村裡出發,一起吃飯睡覺、一起衝進滿怪的狩獵區),只照實算、不拿來當速率
    //   ・服務收入以「剩下的庫存」為上限(庫存離線不會補,線上賣完村莊就沒這筆收入);買不到的獵人錢留在錢包、改用免費的基本服務
    //   ・野外速率以「在野外的獵人秒數」為單位:取樣期在地下城的小隊,地下城打完後也照平均速率打怪
    //   ・每位獵人的經驗/打怪金幣 = 自己的速率與全隊平均各半(120 秒裡剛好在村裡辦事的人不會整段 0)
    //   ・裝備:外推結束時每位獵人逛一次鍛造屋(照線上規則買庫存裡買得起的升級件;一次性,不照速率乘)
    offlineSnapshot() {
      dgLedger = newLedger();
      const snap = offlineMark(); offWarm = OFFLINE.warm > 0 ? snap : null; return snap;
    },
    simulate(seconds) {
      let left = number(seconds, 0, 0, OFFLINE.max);
      while (left > 1e-7) { const d = Math.min(0.1, left); step(d); left -= d;
        // 暖機結束:從這裡起算速率窗(帳本重來;暖機期的進帳都是真的模擬,照實保留)
        if (offWarm && state.time - offWarm.time >= OFFLINE.warm - 1e-6) { offWarm.win = offlineMark(); const all = dgLedger.tradeAll || dgLedger.trade; dgLedger = newLedger(); dgLedger.tradeAll = all; offWarm = null; } }
    },
    offlineFinish(snap, totalSeconds) {
      const total = number(totalSeconds, 0, 0, OFFLINE.max), sampled = Math.max(0, state.time - snap.time), rest = Math.max(0, total - sampled);
      if (rest > 0 && state.villageBuffs) {
        let expired = false;
        for (const key of Object.keys(state.villageBuffs)) {
          const b = state.villageBuffs[key];
          if (!b) continue;
          b.left = Math.max(0, (b.left || 0) - rest);
          if (b.left <= 0) { delete state.villageBuffs[key]; expired = true; }
        }
        if (expired) for (const h of state.hunters) updateStats(h, true);
      }
      // 速率窗 w:有暖機就從暖機結束算起(窗至少 1 秒,否則退回整段取樣)
      const w = snap.win && state.time - snap.win.time >= 1 ? snap.win : snap, span = Math.max(0, state.time - w.time), f = span >= 1 ? rest / span : 0;
      offWarm = null;
      const L = dgLedger || newLedger(); dgLedger = null;
      const T = L.trade, S = L.svc, tradeQty = MATERIAL_KEYS.reduce((n, k) => n + (T.qty[k] || 0), 0);
      // 野外(非地下城)的淨變化;交易所收購另外算(下面「收購外推」),所以材料扣掉收購進來的份數、金幣加回付出去的收購款
      const field = k => (state[k] - w.res[k]) - (L.res[k] || 0) - (T.qty[k] || 0) + (k === 'gold' ? T.cost : 0);
      if (f > 0) {
        const affPre = new Map();   // 外推前每位流浪英雄的好感度(⑤-2 填;沒有 snap.aff 起點時用)
        // ① 先量完速率窗的各項變化(下面跑地下城、外推都會改 state)
        const sumVals = o => Object.values(o || {}).reduce((n, v) => n + v, 0);
        const svcAll = sumVals(S.gold), gearAll = L.gearPay.hunterPay + L.gearPay.wanderPay;
        const resW = Object.fromEntries(RESOURCE_KEYS.filter(k => k !== 'gold').map(k => [k, field(k)]));
        // 村莊自己的金幣速率:扣掉收購(另算)、地下城/自動整理(帳本)、裝備(一次性)、服務(另算,有庫存上限)→ 通常只剩競技場之類
        const villageW = field('gold') - gearAll - svcAll;
        const killsW = Math.max(0, state.totalKills - w.kills), wanderKillsW = Math.max(0, (state.wanderKills || 0) - w.wanderKills);
        const countsW = {};
        for (const [k, v] of Object.entries(state.counts)) {
          if (typeof v !== 'number' || typeof w.counts[k] !== 'number' || OFFLINE_SPECIAL_COUNTS.has(k)) continue;
          countsW[k] = v - w.counts[k] - (k === 'dungeonWins' ? L.wins : 0) - (GEAR_ONE_OFF.has(k) ? v - w.counts[k] : L.gearPay[k] || 0) - (k === 'traded' ? tradeQty : 0) - (k === 'tradeGold' ? (T.cost || 0) : 0);
        }
        // 服務費是誰付的:獵人(錢包付得起才算)/流浪英雄(村外的錢)
        const hunterById = new Map(state.hunters.map(h => [h.id, h]));
        const svcBySide = side => Object.entries(S.by).reduce((n, [id, by]) => n + ((hunterById.has(id) ? 'hunter' : 'wander') === side ? sumVals(by) : 0), 0);
        const payKeyW = { hunterPay: svcBySide('hunter'), wanderPay: svcBySide('wander') };
        for (const k of ['hunterPay', 'wanderPay']) if (typeof state.counts[k] === 'number' && typeof w.counts[k] === 'number') countsW[k] = state.counts[k] - w.counts[k] - (L.gearPay[k] || 0) - payKeyW[k];
        // 每位獵人在野外的秒數、野外經驗、打怪金幣(錢包變化扣掉地下城、收購、裝備、服務)
        const pool = state.hunters.filter(h => w.hunters[h.id]);
        const rate = new Map(pool.map(h => { const s0 = w.hunters[h.id], sameLife = h.rebirths === s0.rebirths;
          return [h.id, { sec: Math.max(0, span - (L.away[h.id] || 0)), xp: sameLife ? Math.max(0, lifetimeXp(h) - s0.xp - (L.xp[h.id] || 0)) : 0, xpOk: sameLife && s0.level < 100 && h.level < 100,
            gold: Math.max(0, h.gold - s0.gold - (L.gold[h.id] || 0) - (T.gold[h.id] || 0) + (L.gear[h.id] || 0) + sumVals(S.by[h.id])), sameLife }]; }));
        const mean = (key, ok) => { let a = 0, b = 0; for (const r of rate.values()) if (ok(r)) { a += r[key]; b += r.sec; } return b >= 1 ? a / b : 0; };
        const xpMean = mean('xp', r => r.xpOk), goldMean = mean('gold', () => true);
        // 自己的速率與全隊平均各半;在野外時間越短,自己的速率權重越低
        const blend = (r, key, m) => { const own = r.sec >= 1 ? r[key] / r.sec : 0, a = 0.5 * Math.min(1, r.sec / span); return a * own + (1 - a) * m; };

        // ② 地下城(自動續戰)照實打完剩下的時間:只跑地下城那一塊(沒有尋路,8 小時也很快);獎勵直接進帳,速率窗已經把地下城收入排除
        //   記下每位隊員在地下城待了幾秒 → 打完之後剩下的時間照野外速率算
        let dgT = 0; const d = state.dungeon, dgRest = {};
        if (d.active) {
          for (const h of state.hunters.filter(h => d.hunterIds.includes(h.id))) if (h.route.length) { Object.assign(h, door('dungeon', h)); h.route = []; }
          while (d.active && dgT < rest) { for (const h of state.hunters) if (d.hunterIds.includes(h.id)) { h.attackTimer = Math.max(0, h.attackTimer - 0.1); dgRest[h.id] = (dgRest[h.id] || 0) + 0.1; } state.time += 0.1; dgT += 0.1; stepDungeon(0.1); }
        }
        const restField = h => Math.max(0, rest - (dgRest[h.id] || 0));
        const FW = pool.reduce((n, h) => n + rate.get(h.id).sec, 0), FR = pool.reduce((n, h) => n + restField(h), 0);
        const g = FW >= 1 ? FR / FW : f;   // 獵人帶動的東西(擊倒、各項統計、服務需求)照「野外獵人秒數」外推
        // ③ 擊倒、材料、統計
        for (const [k, v] of Object.entries(resW)) state[k] = Math.max(0, Math.round(state[k] + v * g));
        // 擊倒數只照速率窗在野外的人數外推(f,不是 g):地下城小隊回來後去的是最危險的區,擊倒少、經驗金幣多 → 用全隊平均會多算 30% 以上
        state.totalKills += Math.round(killsW * f); state.kills = state.totalKills;
        state.wanderKills = (state.wanderKills || 0) + Math.round(wanderKillsW * f);
        for (const [k, dv] of Object.entries(countsW)) if (dv > 0) state.counts[k] = Math.round(state.counts[k] + dv * (OFFLINE_WANDER_COUNTS.has(k) ? f : g));

        // ④ 服務:想買的份數照速率外推,但最多賣到剩下的庫存為止;各人照比例付款
        const share = {}; let sold = 0, basic = 0;
        for (const k of PRODUCT_KEYS) {
          const want = (S.qty[k] || 0) * g, n = Math.max(0, Math.min(Math.round(want), state.stocks[k] || 0));
          share[k] = want > 0 ? n / want : 0; state.stocks[k] = (state.stocks[k] || 0) - n; sold += n; basic += Math.max(0, want - n);
        }
        const svcWant = id => Math.round(Object.entries(S.by[id] || {}).reduce((n, [k, gold]) => n + gold * g * share[k], 0));
        let village = state.gold + villageW * f, svcPaid = 0, hunterSvc = 0, wanderSvc = 0;
        // ⑤ 金幣:獵人錢包 = 現在 + 野外收入 − 付得起的服務費;服務費進村莊(金幣守恆:獵人付多少村莊收多少)
        for (const h of pool) {
          const r = rate.get(h.id), tf = restField(h);
          if (r.sameLife) { const xp = Math.round(blend(r, 'xp', xpMean) * tf); if (xp > 0) gainXp(h, xp); }
          h.gold = Math.max(0, Math.round(h.gold + blend(r, 'gold', goldMean) * tf));
          const pay = Math.min(h.gold, svcWant(h.id)); h.gold -= pay; hunterSvc += pay;
        }
        // 流浪英雄(含取樣期付過費、已經離開的):錢包不在池子裡(他們從村外帶錢來),一樣以庫存為上限
        for (const id of Object.keys(S.by)) if (!hunterById.has(id) || !w.hunters[id]) wanderSvc += svcWant(id);
        svcPaid = hunterSvc + wanderSvc; village += svcPaid;
        state.gold = Math.max(0, Math.round(village));
        state.counts.services += sold; state.counts.serviceIncome += svcPaid; state.counts.basicServices = (state.counts.basicServices || 0) + Math.round(basic);
        state.counts.hunterPay = (state.counts.hunterPay || 0) + hunterSvc; state.counts.wanderPay = (state.counts.wanderPay || 0) + wanderSvc;
        // ⑤-2 流浪英雄好感度(2026-11-25):速率窗裡每人的好感度變化照 f 外推(流浪英雄的統計都照 f,見 OFFLINE_WANDER_COUNTS);
        //   付費服務那份乘上「外推期間買得到的比例」(庫存離線不補),買不到的份數改算斷貨扣分;裝備一次性,帳本本來就沒記
        { const want = sold + basic, shareAll = want > 0 ? sold / want : 1;
          for (const wd of state.wanderers || []) { affPre.set(wd.id, Number(wd.affinity) || 0); const a = L.aff?.[wd.id]; if (!a) continue;
            const d = (a.svc * shareAll + a.other + a.loss) * f + (a.svc / AFFINITY.service) * (1 - shareAll) * AFFINITY.miss * f;
            wd.affinity = clamp((Number(wd.affinity) || 0) + d, 0, 100); } }
        // ⑥ 裝備:外推期間每位獵人至少回村一趟 → 照線上規則(gearOffer:買得起、身上已有升級件要留 GEAR_RESERVE)逛一次鍛造屋;庫存買完就沒了
        //   還在地下城的小隊不算:他們在 ② 照實打的時候,每層休整已經買過了(floorCleared)
        if (rest >= OFFLINE_SHOP_MIN && state.buildings.forge > 0) for (const h of pool) {
          if (h.hp <= 0 || h.task === 'dungeon' || h.task === 'arena') continue;
          shopRemote(h);
        }
        // 收購外推(2026-11-17):照取樣期的收購速率,但一般委託最多買到「剩餘收購量」為止(持續收購不扣),而且每份都要村莊付得起;
        // 持續收購另外不能讓金庫低於保留額(tradeReserve,與線上 trade() 相同規則)
        // → 村莊金幣不會變負、也不會憑空多出材料;付出的錢照取樣期的比例分給當時賣材料的獵人/流浪英雄(總額守恆)
        // 2026-11-18:收購照「整段取樣」(含暖機)的帳與倍率外推(暖機時剛好把背包賣空的那一趟也算進收購速率,一般委託才補得完)
        { const T = L.tradeAll || L.trade, f = sampled >= 1 ? rest / sampled : 0;
        const gotTotal = MATERIAL_KEYS.reduce((n, k) => n + (T.got[k] || 0), 0);
        if (T.cost > 0 || gotTotal > 0) {
          let paidOnce = 0, paidStanding = 0;
          const buy = (k, n, standing) => { const unit = MATERIALS[k].price; state[k] += n; state.gold -= n * unit; if (standing) paidStanding += n * unit; else paidOnce += n * unit; state.counts.traded += n; state.counts.tradeGold = (state.counts.tradeGold || 0) + n * unit; if (!standing) state.tradeRequests[k] -= n; };
          // 先結一般委託(玩家明確下的單,有限量):可花到 0
          for (const k of MATERIAL_KEYS) {
            if (state.tradeStanding?.[k]) continue;
            const n = Math.max(0, Math.min(Math.round((T.qty[k] || 0) * f), state.tradeRequests[k], Math.floor(state.gold / MATERIALS[k].price)));
            if (n) buy(k, n, false);
          }
          // 再結持續收購:想買的量 = max(取樣期真的成交 × 倍率, 取樣期撿到 × 倍率),再以「維持庫存 N − 現在庫存」為上限(2026-11-24,B1:跟線上 tradeRoom 同一條規則;
          //   以前沒有總量上限,木材 50 份離線 8 小時約淨扣 29,000 金);
          //   後者讓「取樣期剛好沒人回村賣」或「金庫一開始低於保留額、之後收入才把它推過保留額」時不會整段 0 份。
          //   回村趟數 = max(取樣期交易所來訪次數, 撿到的總份數 ÷ TRADE_BAG)(背包裝滿 TRADE_BAG 份才回村賣)。
          // 只花「外推完的金庫 − 保留額」(外推期間的收入已經算進金庫);不夠時各材料照比例縮減(不讓排在前面的材料先把錢花光)
          //   沒有交易所(trading 0 級)就沒人能賣 → 只剩取樣期真的成交的部分(那時也是 0)
          const trips = state.buildings.trading > 0 ? Math.max(T.visits || 0, gotTotal / TRADE_BAG) * f : 0;
          const want = Object.fromEntries(MATERIAL_KEYS.filter(k => state.tradeStanding?.[k]).map(k => [k, Math.min(tradeRoom(k), Math.max(0, Math.round(Math.max((T.qty[k] || 0) * f, trips > 0 ? (T.got[k] || 0) * f : 0))))]));
          const wantCost = Object.entries(want).reduce((n, [k, q]) => n + q * MATERIALS[k].price, 0), room = Math.max(0, state.gold - tradeReserve());
          const scale = wantCost > room ? room / wantCost : 1;
          for (const [k, q] of Object.entries(want)) { const n = Math.floor(q * scale + 1e-9); if (n) buy(k, n, true); }   // +1e-9:room/wantCost 剛好整除時浮點誤差會少買 1 份
          // 付款:一般委託照取樣期誰賣了多少分;持續收購照取樣期誰撿了多少分(沒人撿 → 照誰賣了多少);賣家都不在了(極少見)→ 錢退回村莊,不讓金幣消失
          const actor = id => state.hunters.find(h => h.id === id) || (state.wanderers || []).find(w => w.id === id);
          const payOut = (amount, weights) => {
            if (!(amount > 0)) return;
            const sellers = Object.keys(weights).filter(id => weights[id] > 0).map(actor).filter(Boolean), base = sellers.reduce((n, a) => n + weights[a.id], 0); let given = 0;
            if (!sellers.length) { state.gold += amount; return; }
            sellers.forEach((a, i) => { const g = i === sellers.length - 1 ? amount - given : Math.floor(amount * weights[a.id] / base); a.gold += g; given += g; });
          };
          const hasW = w => Object.keys(w).some(id => w[id] > 0 && actor(id));
          payOut(paidOnce, hasW(T.gold) ? T.gold : T.gotBy);
          payOut(paidStanding, hasW(T.gotBy) ? T.gotBy : T.gold);
        } }
        // ⑦ 自動修煉:外推期間每 offlineVisitSec 秒算回村一趟,照線上規則一次一次練(條件、學費、保留額都走 autoTrainReady / payTraining;學費照實從錢包轉給村莊)。
        //   放在所有錢包入帳之後;還在地下城的隊員 trainBlock 會擋下;不寫日誌,學費算進離線戰報的「付給村莊」
        for (const h of pool) for (let n = Math.floor(restField(h) / AUTO_TRAIN.offlineVisitSec) * AUTO_TRAIN.perVisit; n > 0 && autoTrainReady(h); n--) payTraining(h, trainQuote(h));
        clearPendingHits();
        state.time += Math.max(0, rest - dgT);
        // 2026-11-26:流浪英雄補人看真實時間,離線那段在真實世界早就過完了 → 取樣的第一步(realTimeStep)已經補齊;這裡再檢查一次(不會重複補)
        realTimeStep();
        // 好感度「上次變化」(affLast):有外推時,改成整段離線(取樣 + 外推)的淨變化,一位只寫一次;淨變化是 0 就保留取樣期最後一筆。
        //   起點 = 離線開始時的好感度(snap.aff);取樣期才來的流浪英雄用外推前的值;外推期間新來的(兩者都沒有)不寫
        for (const wd of state.wanderers || []) {
          const from = snap.aff && own(snap.aff, wd.id) ? snap.aff[wd.id] : affPre.get(wd.id); if (from === undefined) continue;
          const net = (Number(wd.affinity) || 0) - from;
          if (Math.abs(net) > 1e-9) wd.affLast = { kind: 'offline', delta: net, item: null, name: null, at: realNow() };
        }
        state.healCooldown = Math.max(0, state.healCooldown - rest);
        for (const k of ['expedition', 'dungeon', 'arena']) state[k].cooldown = Math.max(0, state[k].cooldown - rest);
      }
      const sum = { seconds: Math.round(sampled + rest), capped: number(totalSeconds, 0) > OFFLINE.max, kills: state.totalKills - snap.kills, wanderKills: (state.wanderKills || 0) - snap.wanderKills, res: {}, levels: [],
        dungeon: state.dungeon.bestFloor > snap.bestFloor || state.dungeon.active ? { from: snap.bestFloor, to: state.dungeon.bestFloor, active: state.dungeon.active, floor: state.dungeon.floor } : null };
      for (const k of RESOURCE_KEYS) sum.res[k] = state[k] - snap.res[k];
      // 2026-11-12:「你的獵人」與「流浪英雄」分開列:擊倒數、打怪拿到的金幣(gold)、付給村莊的金幣(paid = 村莊從他們身上的收入)
      const dc = k => Math.max(0, (state.counts[k] || 0) - (snap.counts?.[k] || 0));
      sum.hunters = { kills: sum.kills, gold: dc('hunterGold'), paid: dc('hunterPay') };
      sum.wanderers = { kills: sum.wanderKills, gold: dc('wanderGold'), paid: dc('wanderPay') };
      sum.trade = { gold: dc('tradeGold'), qty: dc('traded') };   // 2026-11-16:交易所收購(含持續收購)離線期間花掉的金幣與買進份數,給離線戰報解釋「金幣去哪了」
      for (const h of state.hunters) { const s0 = snap.hunters[h.id]; if (s0 && h.level > s0.level && h.rebirths === s0.rebirths) sum.levels.push({ name: h.name, from: s0.level, to: h.level }); }
      refreshQuest();
      const hh = Math.floor(sum.seconds / 3600), mm = Math.floor(sum.seconds % 3600 / 60);
      log(`離線 ${hh ? hh + ' 小時 ' : ''}${mm} 分鐘：你的獵人擊倒 ${sum.kills} 隻魔物、流浪英雄擊倒 ${sum.wanderKills} 隻，村莊金幣 ${sum.res.gold >= 0 ? '+' : ''}${sum.res.gold}。`, 'success');
      return sum;
    },
    questList() { return QUESTS.map((q, i) => ({ title: q.title, description: q.description, target: q.target, reward: questReward(i), progress: Math.max(0, Math.min(q.target, Number(q.metric(state)) || 0)) })); },   // progress:2026-11-18 之後的章節也顯示現況(已達成的章一解鎖就能領)   // 委託章節鏈畫面用(唯讀)
    claimQuest() {
      refreshQuest(); if (!state.quest.complete) return result(false, '委託尚未完成。'); if (state.quest.claimed) return result(false, '全部章節委託已完成。');
      for (const [key, amount] of Object.entries(state.quest.reward)) state[key] += amount;
      // 2026-11-16 裝備經濟:部分章節委託額外送指定裝備(GEAR_DROP.quest)。舊版存檔先前已領過的章節(獎勵是空的)不重複送。
      const paid = Object.keys(state.quest.reward).length > 0;
      const questGear = paid ? GEAR_DROP.quest[state.quest.index] : null; if (questGear) grantGear(questGear, '委託獎勵');
      log(`委託「${state.quest.title}」完成，${paid ? '獎勵已入庫' : '獎勵先前已領取'}。`, 'success'); if (state.quest.index < QUESTS.length - 1) state.quest = { index: state.quest.index + 1, claimed: false }; else state.quest.claimed = true;
      refreshQuest(); return result(true, '委託獎勵已領取。');
    },
    setRally(x, z) {
      if (!walkable(x,z) || inVillage(x,z) || blocked({ x, z })) return result(false, '請在村外空地設定集結點。');
      state.rally = { x, z }; effect('rally', state.rally);
      for (const h of state.hunters) if (h.hp > 0) { h.huntRegion = h.huntRegion ?? state.region; h.autoHunt = false; h.targetId = null; if (!h.task) { h.status = '出征中'; h.rallying = true; route(h,[state.rally]); } }
      return result(true, '已設定獵人集結點。');
    },
    exploreRegion(regionId) {
      const region=REGIONS.find(r=>r.id===regionId&&r.id!=='village');if(!region)return result(false,'請選擇村外的生態區。');
      if(state.expedition.active)return result(false,'請先結束目前的首領討伐。');
      state.region=region.id;state.rally=null;if(!state.visitedRegions.includes(region.id))state.visitedRegions.push(region.id);
      state.enemies=state.enemies.filter(e=>e.type==='boss'||e.regionId!==region.id);
      { const keep=new Set(state.enemies.map(e=>e.id)); for(let i=pendingEnemyHits.length-1;i>=0;i--){ const ph=pendingEnemyHits[i]; if(ph.enemyId&&!keep.has(ph.enemyId)) pendingEnemyHits.splice(i,1); } }
      const mix=mixOf(region.id);preloadMix(mix);for(let i=0;i<12*MONSTER_POP;i++)spawn(mix[Math.floor(random()*mix.length)],null,region.id);
      // 給「所有」存活獵人下指令(正在村內辦事的也先記下,辦完就出發),不要漏掉。
      for(const h of state.hunters)if(h.hp>0){h.huntRegion=region.id;h.autoHunt=false;h.targetId=null;if(!h.task){h.rallying=true;h.status='出征中';route(h,fieldWaypoints({x:h.x,z:h.z},region.id));}}
      log(`已派遣獵人前往${region.name}。隊伍會經由橋樑穿越河流。`,'success');return result(true,`出發探索${region.name}！`);
    },
    dispatchHunters(regionId = null, hunterIds = null) {
      // 可以只派指定的獵人(自由組隊);不給名單 = 全部存活獵人。
      // 沒指定區域就用目前區域,在村裡就派去草原。
      const wanted = regionId || (state.region && state.region !== 'village' ? state.region : 'meadow');
      const region = REGIONS.find(r => r.id === wanted) || REGIONS[1];
      state.region = region.id;
      state.rally = null;   // 派遣不佔用玩家設的集結點:獵人走到區的邊緣,進區後自動搜尋
      if (!state.visitedRegions.includes(region.id)) state.visitedRegions.push(region.id);
      // 該區魔物不足就先補滿,才不會派出去沒東西打
      const alive = state.enemies.filter(e => e.hp > 0 && e.regionId === region.id).length;
      const mix = mixOf(region.id); preloadMix(mix);
      for (let i = alive; i < 12 * MONSTER_POP; i++) spawn(mix[Math.floor(random() * mix.length)], null, region.id);
      const chosen = Array.isArray(hunterIds) && hunterIds.length ? new Set(hunterIds) : null;
      let n = 0;
      for (const h of state.hunters) if (h.hp > 0 && (!chosen || chosen.has(h.id))) {
        h.huntRegion = region.id; h.autoHunt = false; h.targetId = null;   // 玩家派令優先:自主狩獵的也改聽指令
        if (!h.task) { h.rallying = true; h.status = '出征中'; route(h, fieldWaypoints({ x: h.x, z: h.z }, region.id)); }
        n++;
      }
      if (!n) return result(false, chosen ? '選到的獵人目前都不能出征（可能已倒下）。' : '目前沒有可以出征的獵人。');
      log(`已派遣 ${n} 位獵人前往${region.name}狩獵。`, 'success');
      return result(true, `已派遣 ${n} 位獵人前往${region.name}。`);
    },
    setDispatchTeam(index, patch = {}) {
      if (!state.dispatchTeams) state.dispatchTeams = defaultDispatchTeams();
      const team = state.dispatchTeams[index];
      if (!team) return result(false, '沒有這一組隊伍。');
      if (Array.isArray(patch.ids)) {
        const ids = [...new Set(patch.ids.filter(id => state.hunters.some(h => h.id === id)))];
        // 同一位獵人只能在一組:加進這組就從其他組拿掉(四組的隊員可以任意搭配,但不重複)。
        for (const other of state.dispatchTeams) if (other !== team) other.ids = other.ids.filter(id => !ids.includes(id));
        team.ids = ids;
      }
      if (patch.region && REGIONS.some(r => r.id === patch.region && r.id !== 'village')) team.region = patch.region;
      return result(true, `${team.name}已更新。`);
    },
    dispatchTeam(index) {
      if (!state.dispatchTeams) state.dispatchTeams = defaultDispatchTeams();
      const team = state.dispatchTeams[index];
      if (!team) return result(false, '沒有這一組隊伍。');
      if (!team.ids.length) return result(false, `${team.name}還沒有選隊員。`);
      return this.dispatchHunters(team.region, team.ids);
    },
    // 2026-10-30:狩獵區的唯讀詳細資料(派遣出征的「地圖詳細資訊」用)。
    // 魔物數值直接讀模組層的 ENEMIES,不另外抄一份,改了數值這裡跟著變。
    // 2026-10-30:地區立牌的怪物數量等級(1-3)。立牌在世界地圖上,點了開切換畫面。
    regionDensity(id) {
      const r = REGIONS.find(x => x.id === id && x.id !== 'village');
      if (!r) return null;
      const level = state.regionDensity?.[r.id] ?? DEFAULT_REGION_DENSITY;
      const d = REGION_DENSITY[Math.max(0, Math.min(2, level - 1))];
      return { regionId: r.id, name: r.name, level: d.level, numeral: d.numeral, label: d.name, cap: d.cap, other: d.other, every: d.every, otherEvery: d.otherEvery, levels: REGION_DENSITY.map(x => ({ ...x })) };
    },
    setRegionDensity(id, level) {
      const d = this.regionDensity(id);
      if (!d) return result(false, '這裡沒有立牌可以切換。');
      const n = Math.round(Number(level));
      if (!(n >= 1 && n <= 3)) return result(false, '只能選 I、II、III 三級。');
      if (n === d.level) return result(false, `已經是第 ${d.numeral} 級（${d.label}）。`);
      state.regionDensity[id] = n;
      const nd = this.regionDensity(id);
      log(`${nd.name}的怪物數量切換成第 ${nd.numeral} 級（${nd.label}）：同時最多 ${nd.cap} 隻。`, 'success');
      // 調低上限時,把那區多出來的魔物收掉(只收沒在交戰的),不然會一直超過上限。
      const extra = state.enemies.filter(e => e.hp > 0 && e.type !== 'boss' && e.regionId === id).length - nd.cap;
      if (extra > 0) {
        const idle = state.enemies.filter(e => e.hp > 0 && e.type !== 'boss' && e.regionId === id && !state.hunters.some(h => h.targetId === e.id)).slice(0, extra);
        for (const e of idle) e.hp = 0;
      }
      return result(true, `${nd.name}：第 ${nd.numeral} 級（${nd.label}）· 同時最多 ${nd.cap} 隻`);
    },
    regionInfo(id) {
      const r = REGIONS.find(x => x.id === id && x.id !== 'village');
      if (!r) return null;
      const monsters = [...new Set(REGION_MIX[r.id] || [])].map(t => {
        const d = ENEMIES[t] || {};
        // 2026-11-16:*Now = 目前難度下實際生成的數值(spawn:生命 × 難度 mult × 區域風險、攻擊 × 難度 atk × 區域風險;擊倒:金幣/經驗 × √mult、材料 dropAmount)。
        //   2026-11-18:金幣/經驗也 × 生態區危險度(跟擊倒結算一致)。
        //   原本的 hp/attack/... 保留基礎值(regionFit 的威脅算法與測試都用基礎值)。
        const m = DIFFICULTIES[state.difficulty]?.mult ?? 1, sm = Math.sqrt(m), rk = bossRiskOf(r.id);
        return { id: t, hp: d.hp || 0, attack: d.attack || 0, gold: d.gold || 0, xp: d.xp || 0, drops: { ...(d.drops || {}) },
          hpNow: Math.round((d.hp || 0) * (m * (r.risk || 1))), attackNow: scaledFoeAttack(d.attack || 0, r.risk || 1), goldNow: Math.round((d.gold || 0) * sm * rk), xpNow: Math.round((d.xp || 0) * sm * rk * FIELD_XP),
          dropsNow: Object.fromEntries(Object.entries(d.drops || {}).map(([k, v]) => [k, dropAmount(v)])) };
      });
      const riskStars = Math.max(1, Math.min(5, Math.round((r.risk - 1) / 0.16) + 1));
      // 掉落合計(三隻魔物各打一隻的平均量),給玩家看「這區主要產什麼」。
      const loot = {};
      for (const m of monsters) for (const [k, v] of Object.entries(m.drops)) loot[k] = (loot[k] || 0) + v / monsters.length;
      const lootNow = {}; for (const m of monsters) for (const [k, v] of Object.entries(m.dropsNow)) lootNow[k] = (lootNow[k] || 0) + v / monsters.length;
      const round1 = n => Math.round(n * 10) / 10;
      return {
        id: r.id, name: r.name, subtitle: r.subtitle, description: r.description, color: r.color, enemy: r.enemy,
        risk: r.risk, riskStars,
        monsters,
        loot: Object.fromEntries(Object.entries(loot).map(([k, v]) => [k, round1(v)])),
        lootNow: Object.fromEntries(Object.entries(lootNow).map(([k, v]) => [k, round1(v)])),
        alive: state.enemies.filter(e => e.hp > 0 && e.type !== 'boss' && e.regionId === r.id).length,
        boss: state.enemies.some(e => e.hp > 0 && e.type === 'boss' && e.regionId === r.id),
        hunting: state.hunters.filter(h => h.hp > 0 && h.huntRegion === r.id).length,
        // 2026-11-18 UX:流浪英雄也佔容量;room = 這區生怪速度養得起幾位(huntRoom),詳情頁顯示「擠不擠」
        wanderersHere: (state.wanderers || []).filter(w => w.hp > 0 && w.huntRegion === r.id).length, room: Math.round(huntRoom(r.id) * 10) / 10,
        current: state.region === r.id,
        // 「這組打不打得動」用跟流浪英雄挑區域同一條公式(comfort vs threat),不要另立一套標準。
        fit(ids = []) {
          const team = state.hunters.filter(h => h.hp > 0 && (!ids.length || ids.includes(h.id)));
          const f = regionFit(team, r, foeAtkMult());   // 同一條公式也給獵人自主挑區用(autoHuntRegion);帶魔物實際的攻擊倍率,跟 AI 挑區一致(初級倍率 1,數字不變)
          return f && { comfort: Math.round(f.comfort), threat: Math.round(f.threat), verdict: f.verdict };
        },
      };
    },
    recallHunters(regionId=null) {
      // 收回狩獵指令(含自己出去打獵的):回村待機,AUTO_HUNT.recallHold 秒內不會再自己出門;之後照常自主狩獵,或等下一次派令。
      let n=0;
      // 全體召回時,剛好在村裡辦事/待機的也一起「先別出門」(不然召回完,下一秒他們又自己出發)。
      for(const h of state.hunters){ if(regionId&&h.huntRegion!==regionId)continue; h.autoReadyAt=state.time+AUTO_HUNT.recallHold; if(h.huntRegion){h.huntRegion=null;h.autoHunt=false;h.targetId=null;h.rallying=false;if(!h.task)idleInTown(h);n++;} }
      if(!n)return result(false,'目前沒有正在出征的獵人。');
      log(`已召回 ${n} 位獵人回村待機。`,'success');return result(true,`${n} 位獵人回村待機。`);
    },
    serialize() { return serializeState(); },
    // Validate and atomically restore a save into the live state object without breaking state references.
    loadSave(input) {
      const check = inspectSave(input);
      if (!check.ok) return result(false, check.error);
      const backup = serializeState();
      try {
        fresh();
        if (!restore(check.data)) throw new Error('restore rejected');
        return { ...result(true, `已匯入存檔（獵人 ${state.hunters.length} 位）。`), summary: check.summary };
      } catch {
        fresh();
        restore(backup);
        return result(false, '匯入存檔時發生錯誤，已保留原本進度。');
      }
    },
    // 騎乘(docs/PAPERDOLL.md §20):讓獵人騎上某種魔物(ENEMIES 的鍵,boss 除外)或下坐騎(null)。
    // 只是能力/介面,沒有取得坐騎的玩法;倒地中不能騎。成功回 { ok, message, mount }。
    setMount(hunterId, species) {
      const h = state.hunters.find(q => q.id === hunterId); if (!h) return result(false, '找不到這位獵人。');
      if (species == null || species === '') { h.mount = null; return { ...result(true, `${h.name} 下了坐騎。`), mount: null }; }
      if (!isRideable(species)) return result(false, '這種魔物不能騎乘。');
      if ((state.codex?.[species] || 0) < MOUNT_TAME_KILLS) return result(false, `${ENEMY_NAME[species] || species} 還沒馴服（圖鑑擊殺 ${state.codex?.[species] || 0}/${MOUNT_TAME_KILLS} 隻）。`);
      if (h.hp <= 0) return result(false, '這位獵人倒下了。');
      h.mount = species; return { ...result(true, `${h.name} 騎上了${ENEMY_NAME[species] || species}。`), mount: species };
    },
    pilotStart(hunterId) {
      const h = state.hunters.find(q => q.id === hunterId); if (!h) return result(false, '找不到這位獵人。'); if (h.hp <= 0) return result(false, '這位獵人倒下了。');
      if (h.task === 'dungeon' || h.task === 'arena' || h.task === 'revive') return result(false, `${h.name} 正在執行其他任務，暫時無法手動操控。`);
      state.pilot = { id: h.id, dx: 0, dz: 0, atk: false, readyAt: 0, lockUntil: 0, faceX: 1, faceZ: 0 };
      h.task = 'pilot'; h.status = '手動操控'; h.route = [];
      if (state.settings?.pilotNoCd) { h.skillCds = [0, 0, 0, 0]; h.skillCd = 0; h._skillCdShadow = 0; h.skillLock = 0; }
      return result(true, `開始操控 ${h.name}。`);
    },
    pilotInput(dx, dz) { if (state.pilot) { state.pilot.dx = dx || 0; state.pilot.dz = dz || 0; } },
    pilotAttack() { if (state.pilot) state.pilot.atk = true; },
    // 手動操控四格技能狀態(給 HUD 快捷列繪製冷卻、鎖定、射程內提示)
    pilotSkills() {
      const p = state.pilot; if (!p) return null;
      const h = state.hunters.find(q => q.id === p.id); if (!h) return null;
      const sp = specOf(h), cds = ensureCds(h), lv = h.skillLevel || 0, skList = heroSkills(h);
      const noCd = !!state.settings?.pilotNoCd;
      const alive = state.enemies.filter(e => e.hp > 0 && !e.rewarded);
      return {
        hunterId: h.id, classId: h.classId, specId: sp.id, specName: sp.name, specColor: sp.color, noCd,
        slots: skList.map(sk => {
          const maxCd = skillSlotCd(h, sk), cd = noCd ? 0 : Math.max(0, cds[sk.slot] || 0);
          const selfKind = sk.kind === 'selfAoe' || sk.kind === 'selfBuff' || sk.kind === 'allyShield' || sk.kind === 'allyHeal' || sk.kind === 'revive';
          const reach = (h.range || 1.75) + (sk.radius || 0) + 2;
          const inRange = selfKind || alive.some(e => distance(h, e) <= reach);
          return { id: sk.id, slot: sk.slot, name: sk.name, school: sk.school, color: SCHOOL_COLORS[sk.school] || sp.color, shapeTag: sk.shapeTag || '', kind: sk.kind, unlockLv: sk.unlockLv, unlocked: lv >= sk.unlockLv, cd: +cd.toFixed(2), maxCd, inRange, desc: sk.desc };
        }),
      };
    },
    // 手動操控施放指定格位技能 (0..3)
    pilotCastSlot(slotIdx = 0) {
      const p = state.pilot; if (!p) return result(false, '目前沒有在操控角色。');
      const h = state.hunters.find(q => q.id === p.id); if (!h || h.hp <= 0) return result(false, '找不到可施法的獵人。');
      const sp = specOf(h), sk = heroSkills(h)[clamp(slotIdx | 0, 0, 3)];   // 依武器類型的變招(長槍橫掃)
      if (!sk) return result(false, '找不到這個技能格。');
      const lv = h.skillLevel || 0;
      if (lv < sk.unlockLv) return result(false, `${sk.name} 需於學院升至 Lv.${sk.unlockLv} 解鎖。`);
      const cds = ensureCds(h), noCd = !!state.settings?.pilotNoCd, curCd = noCd ? 0 : (cds[sk.slot] || 0);
      state.lastPilotSkill = { cls: h.classId, spec: sp.id, slot: sk.slot, id: sk.id, fx: sk.fxId, cd: curCd, noCd, t: +state.time.toFixed(2) };
      if (!noCd && curCd > 0) return result(false, `${sk.name} 冷卻中 ${Math.ceil(curCd)} 秒。`);
      const finishCast = () => {
        if (noCd) { cds[sk.slot] = 0; h.skillCd = 0; h._skillCdShadow = 0; h.skillLock = 0; p.lockUntil = state.time + 0.08; }
        else p.lockUntil = state.time + (sk.lock || .6);
      };
      const dx = p.faceX ?? 1, dz = p.faceZ ?? 0;
      const aimAhead = { x: h.x + dx * 4, z: h.z + dz * 4 };
      // 支援類技能(補血/群盾/復活/增益)直接施放
      if (sk.kind === 'allyHeal' || sk.kind === 'revive') {
        const deb = sk.cleanse && state.hunters.find(u => u.hp > 0 && u.task !== 'dungeon' && u.task !== 'arena' && distance(h, u) <= healReach(h) && hasDebuff(u));
        const tgt = (sk.kind === 'revive' && downedAllyNear(h, sk.radius || 4.5)) || deb || healTarget(h, { below: 1 }) || h;
        castSkill(h, tgt, sk); finishCast();
        return result(true, `${sk.name}！`);
      }
      if (sk.kind === 'allyShield' || sk.kind === 'heal' || sk.kind === 'selfBuff') {
        castSkill(h, h, sk); finishCast();
        return result(true, `${sk.name}！`);
      }
      const alive = state.enemies.filter(e => e.hp > 0 && !e.rewarded);
      const reach = (h.range || 1.75) + (sk.radius || 0) + 2;
      const tgt = alive.filter(e => distance(h, e) <= reach).sort((a, b) => distance(h, a) - distance(h, b))[0];
      if (tgt) {
        castSkill(h, tgt, sk); finishCast();
        return result(true, `${sk.name}！`);
      }
      // 空放展示:朝面向 4 格處施展特效,方便在無怪區直接賞玩每個流派的實時特效
      castSkill(h, aimAhead, sk, { empty: true }); finishCast();
      return { ...result(true, `${sk.name}！（射程內無目標，展示演出）`), empty: true };
    },
    pilotSkill() { return this.pilotCastSlot(0); },
    pilotSkillCooldown() { if (state.settings?.pilotNoCd) return 0; const p = state.pilot; if (!p) return 0; const h = state.hunters.find(q => q.id === p.id); return h ? Math.max(0, ensureCds(h)[0] || 0) : 0; },
    pilotTestFx() {
      return result(false, '已移除舊版預烘測試特效，請改用技能欄施放實時特效。');
    },
    pilotCooldown() { const p = state.pilot; return p ? Math.max(0, (p.readyAt ?? 0) - state.time) : 0; },   // 還有幾秒才能再出手(UI 的 CD 遮罩用)
    pilotLockLeft() { const p = state.pilot; return p ? Math.max(0, (p.lockUntil ?? 0) - state.time) : 0; },   // 僵直還剩幾秒(不能走)
    pilotStop() { const p = state.pilot; if (!p) return result(false, '目前沒有在操控角色。'); state.pilot = null; const h = state.hunters.find(q => q.id === p.id); if (h) { h.task = null; h.status = '待命'; idleInTown(h); } return result(true, '結束手動操控。'); },
    pilotState() { const p = state.pilot; if (!p) return null; const h = state.hunters.find(q => q.id === p.id); return h ? { id: h.id, x: h.x, z: h.z, hp: h.hp, faceX: p.faceX, faceZ: p.faceZ, atkAt: h.atkAt, atkX: h.atkX, atkZ: h.atkZ } : null; },
    setSetting(key, value) {
      if (typeof key === 'string' && key.startsWith('feel.')) {   // 'feel.hitstop' 等 7 項打擊回饋開關
        const k = key.slice(5); if (!FEEL_KEYS.includes(k)) return { ...state.settings, feel: { ...normalizeFeel(state.settings?.feel) } };
        const cur = normalizeFeel(state.settings?.feel); cur[k] = !!value;
        state.settings = normalizeSettings({ ...state.settings, feel: cur });
        return { ...state.settings, feel: { ...state.settings.feel } };
      }
      state.settings = normalizeSettings({ ...state.settings, [key]: value });
      if (key === 'pilotNoCd' && state.settings.pilotNoCd && state.pilot) {
        const h = state.hunters.find(q => q.id === state.pilot.id);
        if (h) { h.skillCds = [0, 0, 0, 0]; h.skillCd = 0; h._skillCdShadow = 0; h.skillLock = 0; }
        state.pilot.readyAt = 0; state.pilot.lockUntil = 0;
      }
      return { ...state.settings };
    },
    reset() { fresh(); return result(true, '新村莊已建立，各職業獵人準備出發。'); },
    // ── 2026-12-25 道具製作／使用／詞綴洗鍊／套裝查詢 ──
    activeSetsOf(hunterId) {
      const h = state.hunters.find(q => q.id === hunterId);
      return h ? activeSetsFor(h) : [];
    },
    craftItem(itemId, count = 1) {
      if (!own(CONSUMABLES, itemId)) return result(false, '找不到這個道具。');
      const def = CONSUMABLES[itemId];
      if (!def.craft) return result(false, '這個道具無法製作，只能透過戰利品取得。');
      const n = integer(count, 1, 1, 99);
      const totalCost = Object.fromEntries(Object.entries(def.craft).map(([k, v]) => [k, v * n]));
      if (!Object.entries(totalCost).every(([k, v]) => (state[k] || 0) >= v)) return result(false, '資源不足，無法製作。');
      for (const [k, v] of Object.entries(totalCost)) state[k] -= v;
      grantItem(itemId, n);
      log(`製作了「${def.name}」×${n}。`, 'success');
      return result(true, `已製作 ${def.name} ×${n}。`);
    },
    useItem(itemId, targetId = null) {
      if (!own(CONSUMABLES, itemId)) return result(false, '找不到這個道具。');
      const def = CONSUMABLES[itemId];
      state.items ??= {};
      if ((state.items[itemId] || 0) < 1) return result(false, `沒有足夠的${def.name}。`);
      if (def.kind === 'buff') {
        state.items[itemId]--; if (state.items[itemId] <= 0) delete state.items[itemId];
        state.villageBuffs ??= {};
        const prev = state.villageBuffs[def.buffKey];
        const nextLeft = Math.min(3600, (prev?.left || 0) + def.duration);
        state.villageBuffs[def.buffKey] = { left: nextLeft, val: def.val, ...(def.hpPct ? { hpPct: def.hpPct } : {}), ...(def.crit ? { crit: def.crit } : {}), name: def.name };
        for (const h of state.hunters) updateStats(h, true);
        log(`使用了「${def.name}」！${def.desc}。`, 'success');
        return result(true, `已啟用 ${def.name}（剩餘 ${Math.ceil(nextLeft / 60)} 分鐘）。`);
      }
      if (itemId === 'mega_feast') {
        const alive = state.hunters.filter(h => h.hp > 0);
        if (!alive.length) return result(false, '目前沒有活著的獵人。');
        state.items[itemId]--; if (state.items[itemId] <= 0) delete state.items[itemId];
        for (const h of alive) { h.hp = h.maxHp; h.satiety = 100; h.stamina = 100; h.mood = 100; effect('heal', h); }
        log(`舉辦了慶典大餐！${alive.length} 位獵人狀態全滿。`, 'success');
        return result(true, `已為 ${alive.length} 位獵人補滿生命與生活狀態！`);
      }
      if (itemId === 'revive_feather') {
        const down = state.hunters.filter(h => h.hp <= 0 || h.task === 'revive');
        if (!down.length) return result(false, '目前沒有倒下的獵人。');
        state.items[itemId]--; if (state.items[itemId] <= 0) delete state.items[itemId];
        for (const h of down) revive(h);
        log(`使用鳳凰羽毛，立即復活了 ${down.length} 位獵人！`, 'success');
        return result(true, `已立即復活 ${down.length} 位獵人！`);
      }
      if (itemId === 'xp_tome') {
        const eligible = state.hunters.filter(h => h.level < 100);
        if (!eligible.length) return result(false, '所有獵人都已滿級。');
        state.items[itemId]--; if (state.items[itemId] <= 0) delete state.items[itemId];
        for (const h of eligible) gainXp(h, xpNeeded(h.level));
        log(`研讀英雄密典！${eligible.length} 位獵人獲得大量經驗。`, 'success');
        return result(true, `${eligible.length} 位獵人各獲得 1 級份經驗！`);
      }
      if (itemId === 'whetstone') {
        const h = (targetId && state.hunters.find(q => q.id === targetId)) || state.hunters.find(q => q.equipment?.weapon && (q.weaponLevel || 0) < 10);
        if (!h) return result(false, '沒有可強化的獵人（需已裝備精鐵或傳說武器且未達 +10）。');
        if (!h.equipment?.weapon) return result(false, `${h.name} 還沒裝備精鐵或傳說武器。`);
        if ((h.weaponLevel || 0) >= 10) return result(false, `${h.name} 的武器已達最高 +10。`);
        state.items[itemId]--; if (state.items[itemId] <= 0) delete state.items[itemId];
        h.weaponLevel = (h.weaponLevel || 0) + 1; updateStats(h, true); effect('upgrade', h);
        log(`使用星輝磨刀石，${h.name} 的武器免費強化至 +${h.weaponLevel}！`, 'success');
        return result(true, `${h.name} 的武器強化至 +${h.weaponLevel}！`);
      }
      if (def.kind === 'chest') {
        const pool = GEAR_CHEST_POOLS[def.pool];
        if (!pool || !pool.length) return result(false, '寶箱是空的。');
        state.items[itemId]--; if (state.items[itemId] <= 0) delete state.items[itemId];
        const pickId = pool[Math.floor(random() * pool.length)];
        const affix = (def.pool === 'abyss' || def.pool === 'mythic' || (def.pool === 'relic' && random() < 0.7) || (def.pool === 'traveler' && random() < 0.25)) ? GEAR_AFFIX_KEYS[Math.floor(random() * GEAR_AFFIX_KEYS.length)] : undefined;
        const suffix = (def.pool === 'mythic' || (def.pool === 'abyss' && random() < 0.5)) ? GEAR_SUFFIX_KEYS[Math.floor(random() * GEAR_SUFFIX_KEYS.length)] : undefined;
        const quality = rollQualityFrom(def.pool, random());
        const inst = grantGear(pickId, def.name, undefined, false, affix, { quality, suffix });
        const view = gearItemOf(inst);
        let bonusMsg = '';
        if (def.pool === 'relic') {
          const extras = ['atk_elixir', 'def_tonic', 'swift_brew', 'reforge_stone', 'xp_scroll', 'star_stone'];
          const ex = extras[Math.floor(random() * extras.length)];
          grantItem(ex, 1);
          bonusMsg = `與「${CONSUMABLES[ex].name}」`;
        } else if (def.pool === 'mythic') {
          grantItem('star_stone', 2);
          bonusMsg = '與「升星結晶×2」';
        }
        return { ...result(true, `開啟${def.name}：獲得「${view?.name || pickId}」${bonusMsg}！`), item: view };
      }
      if (def.kind === 'reforge' || def.kind === 'starup' || def.kind === 'suffix') {
        return result(false, `請在裝備倉庫或獵人裝備頁對指定裝備使用${def.name}。`);
      }
      return result(false, '無法使用此道具。');
    },
    dailyBountyList,
    claimDailyBounty,
    arenaSeasonInfo,
    mountCollection,
    monsterCodexSummary() {
      const seen = state.codex || {};
      let reached = 0;
      for (const type of Object.keys(ENEMIES)) {
        const kills = seen[type] || 0;
        for (const m of MONSTER_CODEX_MILESTONES) if (kills >= m) reached++;
      }
      return { bonusPct: Math.round(monsterCodexBonus() * 10000) / 100, reached, max: Object.keys(ENEMIES).length * MONSTER_CODEX_MILESTONES.length, milestones: MONSTER_CODEX_MILESTONES.map((kills, i) => ({ kills, gems: MONSTER_CODEX_GEMS[i] })) };
    },
    gearCodexSummary() {
      const count = state.gearCodex ? Object.keys(state.gearCodex).length : 0;
      const bonusPct = Math.round(gearCodexBonus() * 100);
      return { count, total: UNIQUE_GEAR_IDS.length, bonusPct, nextMilestone: Math.min(100, (Math.floor(count / 5) + 1) * 5) };
    },
    craftAdvancedGear(itemId) {
      const base = EQUIP[itemId];
      if (!base || !base.craftSeries) return result(false, '找不到這份進階鍛造圖紙。');
      const ser = ADVANCED_CRAFT_SERIES.find(x => x.id === base.craftSeries);
      if (!ser) return result(false, '找不到所屬鍛造系列。');
      if ((state.buildings.forge || 0) < ser.forgeLv) return result(false, `需要鐵匠鋪 Lv.${ser.forgeLv} 才能鍛造${ser.name}。`);
      if ((state.dungeon?.bestFloor || 0) < ser.bestFloor) return result(false, `需要地下城最佳紀錄達第 ${ser.bestFloor} 層才能解鎖${ser.name}。`);
      const cost = advancedCraftCost(itemId);
      if (!cost) return result(false, '找不到這份進階鍛造的成本配方。');
      if (!Object.entries(cost).every(([k, v]) => (state[k] || 0) >= v)) return result(false, '材料或金幣不足，無法鍛造。');
      for (const [k, v] of Object.entries(cost)) state[k] = Math.max(0, (state[k] || 0) - v);
      const quality = rollQualityFrom(ser.id, random());
      const affix = (ser.id !== 'mithril' || random() < 0.7) ? GEAR_AFFIX_KEYS[Math.floor(random() * GEAR_AFFIX_KEYS.length)] : undefined;
      const suffix = (ser.id === 'celestial' || (ser.id === 'dragonscale' && random() < 0.5)) ? GEAR_SUFFIX_KEYS[Math.floor(random() * GEAR_SUFFIX_KEYS.length)] : undefined;
      const inst = grantGear(itemId, ser.name, undefined, false, affix, { quality, suffix });
      const view = gearItemOf(inst);
      state.counts.gearCrafted = (state.counts.gearCrafted || 0) + 1;
      if (base.slot === 'weapon') state.counts.weaponsCrafted = (state.counts.weaponsCrafted || 0) + 1;
      return { ...result(true, `鍛造成功！獲得「${view?.name || base.name}」（已放入裝備倉庫）。`), item: view };
    },
    starUpGear(target) {
      state.items ??= {};
      if ((state.items.star_stone || 0) < 1) return result(false, '沒有升星結晶。');
      let inst = null, owner = null;
      if (target && typeof target === 'object' && target.uid) inst = (state.gearStorage || []).find(g => g.uid === target.uid) || null;
      else if (target && typeof target === 'object' && target.hunterId && target.slot) { owner = state.hunters.find(h => h.id === target.hunterId) || null; inst = owner?.gear?.[target.slot] || null; }
      if (!inst) return result(false, '找不到要升星的裝備。');
      const base = EQUIP[inst.itemId];
      if (!base || base.tier === 'starter') return result(false, '初始裝備無法升星。');
      const cur = Math.max(0, Math.floor(inst.stars || 0));
      if (cur >= GEAR_STAR_MAX) return result(false, '這件裝備已達最高 5★。');
      const goldCost = (cur + 1) * 300;
      if ((state.gold || 0) < goldCost) return result(false, `金幣不足（需要 ${goldCost} 金）。`);
      state.gold -= goldCost;
      state.items.star_stone--; if (state.items.star_stone <= 0) delete state.items.star_stone;
      inst.stars = cur + 1;
      if (owner) syncGear(owner);
      const view = gearItemOf(inst);
      log(`升星突破成功！${view.name}（基礎攻血防 +${inst.stars * 10}%）。`, 'success');
      return { ...result(true, `升星成功：${view.name}！`), item: view };
    },
    engraveSuffix(target) {
      state.items ??= {};
      if ((state.items.suffix_scroll || 0) < 1) return result(false, '沒有後綴銘刻卷軸。');
      let inst = null, owner = null;
      if (target && typeof target === 'object' && target.uid) inst = (state.gearStorage || []).find(g => g.uid === target.uid) || null;
      else if (target && typeof target === 'object' && target.hunterId && target.slot) { owner = state.hunters.find(h => h.id === target.hunterId) || null; inst = owner?.gear?.[target.slot] || null; }
      if (!inst) return result(false, '找不到要銘刻的裝備。');
      const base = EQUIP[inst.itemId];
      if (!base || base.tier === 'starter') return result(false, '初始裝備無法銘刻後綴。');
      const choices = GEAR_SUFFIX_KEYS.filter(k => k !== inst.suffix);
      const nextSuffix = choices[Math.floor(random() * choices.length)];
      state.items.suffix_scroll--; if (state.items.suffix_scroll <= 0) delete state.items.suffix_scroll;
      inst.suffix = nextSuffix;
      if (owner) syncGear(owner);
      const view = gearItemOf(inst);
      log(`後綴銘刻成功！${view.name}（${view.suffixDesc}）。`, 'success');
      return { ...result(true, `銘刻成功：${view.name}（${view.suffixDesc}）`), item: view };
    },
    reforgeGear(target) {
      state.items ??= {};
      if ((state.items.reforge_stone || 0) < 1) return result(false, '沒有鍛造秘石。');
      let inst = null, owner = null;
      if (target && typeof target === 'object' && target.uid) {
        inst = (state.gearStorage || []).find(g => g.uid === target.uid) || null;
      } else if (target && typeof target === 'object' && target.hunterId && target.slot) {
        owner = state.hunters.find(h => h.id === target.hunterId) || null;
        inst = owner?.gear?.[target.slot] || null;
      }
      if (!inst) return result(false, '找不到要洗鍊的裝備。');
      const base = EQUIP[inst.itemId];
      if (!base || base.tier === 'starter') return result(false, '初始裝備無法洗鍊詞綴。');
      const choices = GEAR_AFFIX_KEYS.filter(k => k !== inst.affix);
      const nextAffix = choices[Math.floor(random() * choices.length)];
      state.items.reforge_stone--; if (state.items.reforge_stone <= 0) delete state.items.reforge_stone;
      inst.affix = nextAffix;
      if (owner) syncGear(owner);
      const view = gearItemOf(inst);
      log(`使用鍛造秘石洗鍊完成：${view.name}（${view.affixDesc}）。`, 'success');
      return { ...result(true, `洗鍊成功：${view.name}（${view.affixDesc}）`), item: view };
    },
    // ── 開發者作弊（設定頁的「開發者作弊」區塊呼叫；只動玩家存檔，不影響模擬規則） ──
    cheat(name) {
      const s2 = state;
      switch (name) {
        case 'resources': {
          // 2026-10-31 修:以前寫成 Object.keys(MATERIAL_KEYS)，但 MATERIAL_KEYS 是陣列 → 拿到 "0","1"…
          // 變成 state["0"] += 500（憑空多出數字鍵），真正的木材/鐵礦/藥草/布/麵粉/獸皮一個都沒加。
          // 順便把舊版誤加的數字鍵清掉。
          for (const k of Object.keys(s2)) if (/^\d+$/.test(k)) delete s2[k];
          s2.gold = (s2.gold || 0) + 10000; s2.gems = (s2.gems || 0) + 100;
          for (const k of MATERIAL_KEYS) s2[k] = (s2[k] || 0) + 500;
          s2.stocks = s2.stocks || {};
          for (const k of PRODUCT_KEYS) s2.stocks[k] = (s2.stocks[k] || 0) + 50;
          return result(true, '金幣 +10,000、星晶 +100、素材 +500、物資 +50'); }
        case 'levels':
          for (const h of [...s2.hunters, ...(s2.wanderers || [])]) { const before = h.level; h.level = Math.min(100, h.level + 10); h.xp = 0; updateStats(h); h.hp = h.maxHp; if (h.level > before) effect('level', h); }
          return result(true, '所有獵人／流浪英雄 +10 級（上限 100）');
        case 'buildings':
          for (const b of BUILDINGS) s2.buildings[b.id] = Math.max(5, s2.buildings[b.id] || 0);
          return result(true, '所有建築解鎖並升到 Lv.5');
        case 'quest':
          if (!s2.quest) return result(false, '目前沒有委託');
          s2.quest.progress = s2.quest.target; s2.quest.complete = true;
          return result(true, '當前委託已完成，可以領取獎勵');
        case 'heal':
          for (const h of [...s2.hunters, ...(s2.wanderers || [])]) { h.hp = h.maxHp; h.reviveTimer = 0; if (h.status === '復活中' || h.status === '倒下') h.status = '待機'; }
          return result(true, '所有獵人／流浪英雄回滿血並復活');
        case 'clear':
          { const before = s2.enemies.filter(e => e.type !== 'boss').length;
            s2.enemies = s2.enemies.filter(e => e.type === 'boss');
            { const keep = new Set(s2.enemies.map(e => e.id)); for (let i = pendingEnemyHits.length - 1; i >= 0; i--) if (!keep.has(pendingEnemyHits[i].enemyId)) pendingEnemyHits.splice(i, 1); }
            return result(true, `清空場上 ${before} 隻魔物`); }
        case 'wanderer':
          { const have = new Set((s2.wanderers || []).map(w => w.classId));
            const pick = CLASSES.find(c => !have.has(c.id)) || CLASSES[Math.floor(random() * CLASSES.length)];
            s2.wanderers.push(newWanderer(pick.id));
            return result(true, `多一位流浪英雄：${pick.name}`); }
        case 'affinity':   // 2026-11-25 招募好感度:所有流浪英雄好感度 +50(最多 100)、清掉婉拒冷卻
          for (const w of s2.wanderers || []) { w.affinity = Math.min(100, (Number(w.affinity) || 0) + 50); w.recruitRetryAt = 0; }
          return result(true, '所有流浪英雄好感度 +50');
        case 'items':
          for (const k of CONSUMABLE_KEYS) grantItem(k, 5);
          return result(true, '所有道具與寶箱各 +5');
        case 'all':
          { const out = ['resources', 'levels', 'buildings', 'quest', 'heal'].map(k => this.cheat(k).message);
            return result(true, '一次套用：' + out.join('／')); }
        default: return result(false, '未知的作弊指令');
      }
    },
  };
}
