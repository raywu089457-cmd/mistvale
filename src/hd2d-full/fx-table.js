// fx-table.js — 特效種類 → 屬於哪個半透明 pass（T12）。純資料。
//   'dof'    在景深「之前」畫（跟場景一起被模糊）：煙、霧、毒雲、地面效果、單位身上的狀態/光環、冰雪暴。
//   'notdof' 在景深「之後」畫（永遠銳利）：斬擊弧、命中火花、技能高光、選取光暈、魔法陣、投射物、閃電。
//   'ui'     介面層，所有後處理之後原解析度直接畫：飄字、技能名、血條、名牌、選取圈。
// 規則：會讓玩家「讀招」的東西（斬擊、命中、魔法陣、投射物）不要被糊掉；氣氛與環境性的（煙霧、地面、狀態光環）要跟場景一起糊，
// 遠景煙被模糊、選取光暈銳利（T12 驗收）。
//   fxPass('melee/sword-slash-iso') → 'notdof'；fxPass('hit')（state.effects 的 type）→ 'notdof'；fxPass('damageText') → 'ui'
//   未知 id：依類別前綴落到預設；完全未知回 'notdof'（寧可銳利也不要讀不到）。

export const FX_PASS = Object.freeze({
  // arcane
  'arcane/arcane-missiles-iso': 'notdof', 'arcane/magic-circle-cast-iso': 'notdof', 'arcane/mana-burst-iso': 'notdof',
  'arcane/star-fall-iso': 'notdof', 'arcane/time-stop-iso': 'dof',
  // explosions / fire
  'explosions/ground-blast': 'dof', 'explosions/nuke-iso': 'dof',
  'fire/burning-ground': 'dof', 'fire/cinder-cyclone-iso': 'dof', 'fire/fire-ring-iso': 'notdof', 'fire/meteor-iso': 'notdof',
  // holy
  'holy/divine-shield-iso': 'notdof', 'holy/divine-shield-aura-iso': 'dof', 'holy/heal-aoe-iso': 'notdof',
  'holy/holy-pillar-iso': 'notdof', 'holy/resurrection-iso': 'notdof', 'holy/smite-iso': 'notdof',
  // ice
  'ice/blizzard-vortex-iso': 'dof', 'ice/freeze-iso': 'dof', 'ice/frost-nova-iso': 'notdof', 'ice/ice-spikes-iso': 'dof', 'ice/icicle-fall-iso': 'notdof',
  // impacts（命中回饋一律銳利）
  'impacts/blade-hit-iso': 'notdof', 'impacts/finisher-crash-iso': 'notdof', 'impacts/ground-slam-iso': 'dof',
  'impacts/hit-spark-iso': 'notdof', 'impacts/nature-hit-iso': 'notdof', 'impacts/void-hit-iso': 'notdof',
  // lightning
  'lightning/chain-lightning-iso': 'notdof', 'lightning/charge-up-iso': 'notdof', 'lightning/lightning-strike-iso': 'notdof',
  // melee（斬擊弧：玩家讀招用）
  'melee/claw-swipe-iso': 'notdof', 'melee/dagger-flurry-iso': 'notdof', 'melee/double-slash-iso': 'notdof', 'melee/hammer-smash-iso': 'notdof',
  'melee/heavy-cleave-iso': 'notdof', 'melee/scythe-reap-iso': 'notdof', 'melee/spear-sweep-iso': 'notdof', 'melee/sword-slash-iso': 'notdof',
  'melee/thrust-iso': 'notdof', 'melee/uppercut-iso': 'notdof', 'melee/whip-crack-iso': 'notdof', 'melee/whirlwind-iso': 'notdof',
  'melee/holy-arc-iso': 'notdof', 'melee/iron-sweep-iso': 'notdof', 'melee/judgment-hammer-iso': 'notdof', 'melee/steel-arc-iso': 'notdof',
  // nature（雲霧、地面、藤蔓：環境性 → dof；投射、尖刺：銳利）
  'nature/acid-splash-iso': 'notdof', 'nature/boulder-iso': 'notdof', 'nature/earth-spike-iso': 'dof', 'nature/healing-bloom-iso': 'notdof',
  'nature/leaf-storm-iso': 'dof', 'nature/poison-cloud-iso': 'dof', 'nature/quake-iso': 'dof', 'nature/root-snare-iso': 'dof',
  'nature/spore-burst-iso': 'dof', 'nature/thorns-iso': 'dof', 'nature/tornado-iso': 'dof', 'nature/toxic-puddle-iso': 'dof', 'nature/vine-whip-iso': 'notdof',
  'nature/thorn-aegis-iso': 'dof', 'nature/thorn-aegis-burst-iso': 'notdof',
  // projectiles / scifi
  'projectiles/magic-missile-iso': 'notdof', 'scifi/force-field-iso': 'dof', 'scifi/warp-iso': 'notdof',
  // shadow
  'shadow/black-hole-iso': 'dof', 'shadow/dark-explosion-iso': 'dof', 'shadow/eclipse-iso': 'dof', 'shadow/grasping-hands-iso': 'dof',
  'shadow/hex-sigil-iso': 'notdof', 'shadow/life-steal-iso': 'notdof', 'shadow/necro-skulls-iso': 'dof', 'shadow/shadow-flames-iso': 'dof',
  'shadow/shadow-tendrils-iso': 'dof', 'shadow/soul-drain-iso': 'notdof', 'shadow/void-orb-iso': 'notdof',
  // spawn / status（單位身上的狀態：跟單位一起虛實）
  'spawn/soul-rise-iso': 'dof',
  'status/bleeding': 'dof', 'status/burning': 'dof', 'status/charmed': 'dof', 'status/confused': 'dof', 'status/cursed': 'dof', 'status/frozen': 'dof',
  'status/petrified': 'dof', 'status/poisoned': 'dof', 'status/sleep': 'dof', 'status/slowed': 'dof', 'status/stunned': 'dof',
});

// state.effects 的 type（pixel-game.js 的 effect('type', …)）。livefx 另依 fxId 查上面那張表。
export const FX_TYPE_PASS = Object.freeze({
  hit: 'notdof', slash: 'notdof', block: 'notdof', mshot: 'notdof', arrow: 'notdof', spell: 'notdof', warning: 'notdof',
  heal: 'notdof', level: 'notdof', upgrade: 'notdof', rally: 'notdof', boss: 'notdof', victory: 'notdof',
  loot: 'notdof', harvest: 'dof', dot: 'dof', death: 'dof',
  skillName: 'ui', damageText: 'ui', floatText: 'ui', nameplate: 'ui', hpBar: 'ui', selectRing: 'ui', castBar: 'ui', toast: 'ui',
  selectGlow: 'notdof', flare: 'notdof',
});
// 類別預設（未列出的新特效）
const CAT_DEFAULT = { melee: 'notdof', impacts: 'notdof', lightning: 'notdof', projectiles: 'notdof', arcane: 'notdof', holy: 'notdof', status: 'dof', shadow: 'dof', nature: 'dof', ice: 'dof', fire: 'dof', explosions: 'dof', scifi: 'dof', spawn: 'dof' };

export function fxPass(idOrType) {
  if (idOrType == null) return 'notdof';
  const direct = FX_PASS[idOrType] || FX_TYPE_PASS[idOrType];
  if (direct) return direct;
  const cat = String(idOrType).split('/')[0];
  return CAT_DEFAULT[cat] || 'notdof';
}
export const FX_PASSES = Object.freeze(['dof', 'notdof', 'ui']);
