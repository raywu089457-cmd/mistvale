// hd2d-full/fx-layers.js — 特效屬於「景深前」還是「景深後」(T12)。沒列的一律 'fx'(景深前,會跟場景一起模糊)。
// 'late' = 光暈、護盾、治療、施法陣這類「要永遠看得清楚」的特效。
export const FX_LAYER = Object.freeze({
  'arcane/magic-circle-cast-iso': 'late',
  'holy/divine-shield-aura-iso': 'late',
  'holy/divine-shield-iso': 'late',
  'holy/heal-aoe-iso': 'late',
  'holy/holy-pillar-iso': 'late',
  'holy/resurrection-iso': 'late',
  'nature/thorn-aegis-iso': 'late',
  'nature/thorn-aegis-burst-iso': 'late',
  'shadow/hex-sigil-iso': 'late',
  'spawn/soul-rise-iso': 'late',
});
