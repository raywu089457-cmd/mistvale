// params.js — HD-2D 全域參數集合 PG（T22 / T23 / T31）
// 一份參數控全場：時段、天氣、地區、室內、燈亮度、法線強度、效果強度。純 JS，不碰 GL。
//
// 時間軸：`setTimeOfDay(p)` 的 p 與 pixel-ui 的 nightPhaseNow() 同一軸（0..1，0 = 06:00，0.5 = 18:00，0.75 = 00:00）。
//   白昏夜深四個按鈕對應 p = 0 / .55 / .66 / .75。內部用「錨點＋平滑內插」，所以真實時鐘慢慢走和按鈕跳換都是連續的。
//   按鈕跳換（例如 day→late）在 step() 以緩動走過去，約 1.5 秒；p 從 ≥0.9 掉回 ≤0.1（真實時鐘跨 06:00）視為往前走，不倒帶。
// 光照單位：線性 HDR。輸出 = albedo * (sun*NdotL + moon*NdotL + skyHemi + fill) ，沒有 1/π，曝光 exposure 在調色 pass 乘上。
// 全部顏色都是「線性」。PG_LAYOUT 與 PG_GLSL 由同一份欄位表產生（std140），pack() 依同一份 layout 寫入。

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const s2l = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export function hexLin(h) {
  const n = parseInt(h.slice(1), 16);
  return [s2l(((n >> 16) & 255) / 255), s2l(((n >> 8) & 255) / 255), s2l((n & 255) / 255)];
}
const norm3 = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const dirFromElAz = (elDeg, azDeg) => {   // 指向光源的單位向量。方位 0° = +z（鏡頭那側），90° = +x
  const el = elDeg * Math.PI / 180, az = azDeg * Math.PI / 180;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
};

// ── 欄位表（std140）────────────────────────────────────────────────────────
// [name, floats]。1=float 2=vec2 3=vec3 4=vec4。依 std140 規則配置：vec3 後面接 float 會塞進同一列。
const FIELDS = [
  ['sunDir', 3], ['sunIntensity', 1],
  ['sunColor', 3], ['exposure', 1],
  ['moonDir', 3], ['moonIntensity', 1],
  ['moonColor', 3], ['nightAmount', 1],
  ['keyDir', 3], ['keyIntensity', 1],          // 陰影用的主光：太陽與月光依強度混合，換日夜時連續
  ['keyColor', 3], ['lutBlend', 1],
  ['skyUp', 3], ['indoor', 1],                 // 天光上半球（已乘強度）
  ['skyDown', 3], ['lampK', 1],                // 下半球（地面反彈）；lampK = 夜間燈光有效亮度
  ['fillDir', 3], ['fillIntensity', 1],        // 冷色前景補光（朝鏡頭側，讓背光角色不死黑）
  ['fillColor', 3], ['normalIntensity', 1],
  ['fogColor', 3], ['fogDensity', 1],
  ['fogHeight', 1], ['fogFalloff', 1], ['wetness', 1], ['rain', 1],
  ['snow', 1], ['snowCover', 1], ['wind', 1], ['windTime', 1],
  ['windDir', 2], ['time', 1], ['timeOfDay', 1],
  ['aoStrength', 1], ['bloomStrength', 1], ['bloomThreshold', 1], ['vignette', 1],
  ['gradeMix', 1], ['dofStrength', 1], ['effectStrength', 1], ['region', 1],
  ['lutSlotA', 1], ['lutSlotB', 1], ['ssaoRadius', 1], ['cloudCover', 1],
];

function buildLayout(fields) {
  const items = [];
  let off = 0;
  for (const [name, n] of fields) {
    const align = n === 1 ? 1 : n === 2 ? 2 : 4;   // 以 float 為單位；vec3/vec4 對齊 16 byte
    off = Math.ceil(off / align) * align;
    items.push({ name, size: n, offset: off, glsl: n === 1 ? 'float' : `vec${n}` });
    off += n;
  }
  const floats = Math.ceil(off / 4) * 4;
  return { items, floats };
}
const LAYOUT = buildLayout(FIELDS);
export const PG_LAYOUT = Object.freeze(LAYOUT.items.map(Object.freeze));
export const PG_FLOATS = LAYOUT.floats;
export const PG_BYTES = LAYOUT.floats * 4;
export const PG_BLOCK_NAME = 'PG';
export const PG_BINDING = 0;
// uniform block 宣告字串（欄位名稱前面加 pg_ 避免跟區域變數撞名）。GLSL 裡：pg_sunDir、pg_exposure …
export const PG_GLSL = `layout(std140) uniform ${PG_BLOCK_NAME} {\n${PG_LAYOUT.map(f => `  ${f.glsl} pg_${f.name};`).join('\n')}\n};\n`;

// ── 時段錨點 ───────────────────────────────────────────────────────────────
// 每個 slot 的設計值（我們自己的色調：白天乾淨偏暖、黃昏橘紫、夜晚藍但不死黑）。顏色用 sRGB hex，載入時轉線性。
// sun/moon：elevation（仰角度）、azimuth（0° = 鏡頭側 +z，90° = +x）。
const SLOTS = {
  day: {
    sunEl: 44, sunAz: 116, sunCol: '#ffe9c4', sun: 1.55,
    moonEl: 40, moonAz: -50, moonCol: '#9db8ff', moon: 0.0,
    skyUp: '#b2c8ec', skyUpI: 0.50, skyDown: '#cdb894', skyDownI: 0.24,
    fillCol: '#a8c8ff', fill: 0.10,
    fogCol: '#9fc6ea', fog: 0.0022, fogH: 4.0,
    exposure: 1.0, bloomTh: 1.05, cloud: 0.35, night: 0,
  },
  dusk: {
    sunEl: 17, sunAz: 122, sunCol: '#ffae60', sun: 1.50,
    moonEl: 38, moonAz: -50, moonCol: '#9db8ff', moon: 0.06,
    skyUp: '#9797d5', skyUpI: 0.64, skyDown: '#ae7657', skyDownI: 0.31,
    fillCol: '#899ee5', fill: 0.24,
    fogCol: '#c28888', fog: 0.0036, fogH: 3.2,
    exposure: 1.14, bloomTh: 0.94, cloud: 0.5, night: 0.31,
  },
  night: {
    sunEl: -12, sunAz: 128, sunCol: '#ff8a50', sun: 0.0,
    moonEl: 42, moonAz: -20, moonCol: '#a4b4ea', moon: 0.42,
    skyUp: '#465585', skyUpI: 0.72, skyDown: '#343a5c', skyDownI: 0.38,
    fillCol: '#8c9fd8', fill: 0.22,
    fogCol: '#1f2b5a', fog: 0.0054, fogH: 2.8,
    exposure: 1.28, bloomTh: 0.50, cloud: 0.4, night: 0.84,
  },
  late: {
    sunEl: -25, sunAz: 128, sunCol: '#ff8a50', sun: 0.0,
    moonEl: 50, moonAz: -26, moonCol: '#a8b6ee', moon: 0.28,
    skyUp: '#394978', skyUpI: 0.58, skyDown: '#2a3050', skyDownI: 0.26,
    fillCol: '#8294cc', fill: 0.18,
    fogCol: '#151f4a', fog: 0.0060, fogH: 2.6,
    exposure: 1.09, bloomTh: 0.46, cloud: 0.3, night: 1.0,
  },
};
export const SLOT_NAMES = ['day', 'dusk', 'night', 'late'];
// 時間軸錨點（p, slot）；p 迴圈。黎明走回 dusk 的暖色再回白天。
export const TIME_ANCHORS = [
  [0.00, 'day'], [0.44, 'day'], [0.55, 'dusk'], [0.66, 'night'], [0.75, 'late'],
  [0.91, 'late'], [0.965, 'dusk'], [1.00, 'day'],
];
const SLOT_LIN = {};
for (const [k, s] of Object.entries(SLOTS)) {
  SLOT_LIN[k] = {
    ...s,
    sunDirV: dirFromElAz(s.sunEl, s.sunAz), moonDirV: dirFromElAz(s.moonEl, s.moonAz),
    sunColL: hexLin(s.sunCol), moonColL: hexLin(s.moonCol), skyUpL: hexLin(s.skyUp), skyDownL: hexLin(s.skyDown),
    fillColL: hexLin(s.fillCol), fogColL: hexLin(s.fogCol),
  };
}
// 冷色補光方向：朝著鏡頭那側往上（+x +z 半球），與時段無關
const FILL_DIR = norm3([0.5, 0.55, 0.7]);

// ── 地區：只做色彩傾向與霧濃度倍率，LUT 另外由 lut.js 負責 ──────────────────
export const REGION_IDS = ['village', 'forest', 'taiga', 'desert', 'plain', 'snow', 'sea', 'mountain', 'heaven', 'hell', 'birch'];
const REGION_TWEAK = {
  village: { fogMul: 1.0, fogTint: [1, 1, 1], skyTint: [1, 1, 1], sunTint: [1, 1, 1], exp: 1.0 },
  birch: { fogMul: 0.96, fogTint: [1.06, 1.04, 0.97], skyTint: [1.04, 1.02, 0.98], sunTint: [1, 1, 0.95], exp: 1.02 },
  forest: { fogMul: 1.35, fogTint: [0.9, 1.04, 0.92], skyTint: [0.96, 1.02, 0.96], sunTint: [1, 1, 0.96], exp: 0.97 },
  taiga: { fogMul: 1.25, fogTint: [0.92, 1.0, 1.06], skyTint: [0.95, 1.0, 1.05], sunTint: [0.98, 1, 1.02], exp: 0.98 },
  desert: { fogMul: 0.8, fogTint: [1.1, 1.0, 0.82], skyTint: [1.04, 1.0, 0.9], sunTint: [1.06, 1, 0.9], exp: 1.03 },
  plain: { fogMul: 0.9, fogTint: [1.0, 1.02, 1.04], skyTint: [1, 1.02, 1.04], sunTint: [1, 1, 1], exp: 1.02 },
  snow: { fogMul: 1.4, fogTint: [0.95, 1.02, 1.1], skyTint: [0.96, 1.02, 1.1], sunTint: [0.98, 1, 1.04], exp: 1.04 },
  sea: { fogMul: 1.1, fogTint: [0.9, 1.02, 1.1], skyTint: [0.94, 1.02, 1.1], sunTint: [1, 1, 1], exp: 1.0 },
  mountain: { fogMul: 1.15, fogTint: [0.96, 0.98, 1.06], skyTint: [0.97, 0.99, 1.06], sunTint: [1, 1, 1.02], exp: 0.99 },
  heaven: { fogMul: 0.7, fogTint: [1.14, 1.06, 0.88], skyTint: [1.08, 1.04, 0.92], sunTint: [1.1, 1.04, 0.9], exp: 1.06 },
  hell: { fogMul: 1.5, fogTint: [1.9, 0.62, 0.42], skyTint: [1.1, 0.78, 0.72], sunTint: [1.1, 0.8, 0.72], exp: 0.94 },
};
const mulv = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];

// 時間 p（0..1）→ 相鄰兩個 slot 與內插量。回 {a, b, t}
export function slotsAt(p) {
  p = ((p % 1) + 1) % 1;
  for (let i = 0; i < TIME_ANCHORS.length - 1; i++) {
    const [p0, s0] = TIME_ANCHORS[i], [p1, s1] = TIME_ANCHORS[i + 1];
    if (p >= p0 && p <= p1) return { a: s0, b: s1, t: p1 > p0 ? sstep((p - p0) / (p1 - p0)) : 0 };
  }
  return { a: 'day', b: 'day', t: 0 };
}
// 真實小時（0..24）→ 時間軸 p
export const phaseFromHour = h => ((((h - 6) % 24) + 24) % 24) / 24;
// 與 pixel-ui 的 nightStrengthNow 同一個式子（單元測試用來對帳）
export const nightStrengthOf = p => (p > 0.5 ? Math.sin((p - 0.5) * Math.PI * 2) : 0);

// ── 可緩動的「目標型」參數 ─────────────────────────────────────────────────
// 每項：{ tau（上升秒）, tauDown（下降秒）}。指數趨近，數值只往目標走，不過衝。
const EASE = {
  rain: [1.6, 3.5], snow: [2.5, 5.0], wind: [2.0, 3.0], wetness: [10, 70], snowCover: [60, 120],
  indoor: [0.3, 0.3], lamp: [0.4, 0.4], normalIntensity: [0.2, 0.2], effectStrength: [0.15, 0.15], cloud: [4, 4],
};
const approach = (cur, tgt, dt, tauUp, tauDown) => {
  const tau = tgt >= cur ? tauUp : tauDown;
  if (tau <= 1e-4) return tgt;
  const k = 1 - Math.exp(-dt / tau);
  const v = cur + (tgt - cur) * k;
  return Math.abs(v - tgt) < 1e-4 ? tgt : v;
};

// effectStrength e ∈ [0,1]：全部「線性」內插到中性。aoStrength/bloom/vignette/dof 以 e 縮放，調色用 gradeMix = e。
// 基準值：AO 1、輝光 1、暗角 0.16、散景 1。e=0 → 全部 0（中性）。
const BASE_AO = 1.0, BASE_BLOOM = 1.0, BASE_VIGNETTE = 0.16;
export function effectScales(e) {
  e = clamp(e, 0, 1);
  return { aoStrength: BASE_AO * e, bloomStrength: BASE_BLOOM * e, vignette: BASE_VIGNETTE * e, gradeMix: e, dofStrength: e };
}

export function createParams(init = {}) {
  const S = {
    timeP: init.timeOfDay ?? 0, timeTarget: init.timeOfDay ?? 0,
    region: init.region || 'village',
    rainT: 0, snowT: 0, windT: init.wind ?? 0.25, wetT: 0, wetOverride: null,
    windDirAng: init.windDirAngle ?? 0.9,   // 弧度，風吹向 (cos, sin) 在 xz 平面
    indoorT: 0, lampT: init.lampBrightness ?? 0.35,
    normalT: init.normalIntensity ?? 1, effectT: init.effectStrength ?? 1, cloudT: null,
  };
  const C = {   // 目前（緩動後）的值
    rain: 0, snow: 0, wind: S.windT, wetness: 0, snowCover: 0, indoor: 0, lamp: S.lampT,
    normalIntensity: S.normalT, effectStrength: S.effectT, time: 0, windTime: 0, cloud: 0.35, started: false,
  };
  let cache = null;

  function evaluate() {
    const { a, b, t } = slotsAt(C.timeP);
    const A = SLOT_LIN[a], B = SLOT_LIN[b];
    const tw = REGION_TWEAK[S.region] || REGION_TWEAK.village;
    const f = k => lerp(A[k], B[k], t);
    const fv = k => mix3(A[k], B[k], t);
    const rain = C.rain * (1 - C.indoor), snow = C.snow * (1 - C.indoor);
    const sunDirRaw = norm3(mix3(A.sunDirV, B.sunDirV, t));
    const moonDir = norm3(mix3(A.moonDirV, B.moonDirV, t));
    const wx = 1 - 0.62 * rain - 0.25 * snow;              // 雨雪遮掉直射光
    const sunI = f('sun') * wx * (1 - C.indoor * 0.95);
    const moonI = f('moon') * (1 - 0.35 * rain) * (1 - C.indoor * 0.9);
    const sunColL = mulv(mix3(A.sunColL, B.sunColL, t), tw.sunTint);
    const moonColL = mix3(A.moonColL, B.moonColL, t);
    // 主光（陰影用）：依 亮度加權 的方向混合，白天=太陽，夜=月，交界連續
    const lumS = sunI * (0.2126 * sunColL[0] + 0.7152 * sunColL[1] + 0.0722 * sunColL[2]);
    const lumM = moonI * (0.2126 * moonColL[0] + 0.7152 * moonColL[1] + 0.0722 * moonColL[2]);
    const wS = lumS / (lumS + lumM + 1e-6);
    const keyDir = norm3(mix3(moonDir, sunDirRaw, wS));
    const keyIntensity = Math.max(sunI, moonI * 0.9);
    const keyColor = mix3(moonColL, sunColL, wS);
    // 天光：雨雪降低強度並往灰藍偏；室內壓成均勻的暖灰
    const grey = [0.5, 0.56, 0.64];
    let skyUp = mix3(A.skyUpL, B.skyUpL, t), skyDown = mix3(A.skyDownL, B.skyDownL, t);
    const skyUpI = f('skyUpI'), skyDownI = f('skyDownI');
    skyUp = mulv(skyUp, tw.skyTint); skyDown = mulv(skyDown, tw.skyTint);
    const wet = clamp(rain * 0.7 + snow * 0.35, 0, 1);
    { const lum = (skyUp[0] + skyUp[1] + skyUp[2]) / 3; skyUp = mix3(skyUp, [lum * grey[0] / 0.56, lum * grey[1] / 0.56, lum * grey[2] / 0.56], wet * 0.6); }
    const indoorAmb = [0.34, 0.30, 0.27];
    const upI = skyUpI * (1 - 0.18 * rain) + 0.0;
    const skyUpF = mix3(skyUp.map(v => v * upI), indoorAmb, C.indoor);
    const skyDownF = mix3(skyDown.map(v => v * skyDownI), mulv(indoorAmb, [0.7, 0.66, 0.62]), C.indoor);
    const fogColor = mulv(mix3(A.fogColL, B.fogColL, t), tw.fogTint);
    const fogDensity = f('fog') * tw.fogMul * (1 + 2.4 * rain + 1.2 * snow) * (1 - C.indoor * 0.7);
    const e = effectScales(C.effectStrength);
    const nightAmount = f('night') * (1 - C.indoor);
    const cloudCover = clamp((S.cloudT ?? f('cloud')) + 0.45 * rain + 0.3 * snow, 0, 1);
    const exposure = f('exposure') * tw.exp * (1 + 0.04 * rain);
    const lampK = nightAmount * C.lamp;
    return {
      sunDir: sunDirRaw, sunIntensity: sunI, sunColor: sunColL, exposure,
      moonDir, moonIntensity: moonI, moonColor: moonColL, nightAmount,
      keyDir, keyIntensity, keyColor, lutBlend: t,
      skyUp: skyUpF, indoor: C.indoor, skyDown: skyDownF, lampK,
      fillDir: FILL_DIR, fillIntensity: f('fill') * (1 - 0.3 * C.indoor), fillColor: mix3(A.fillColL, B.fillColL, t), normalIntensity: C.normalIntensity,
      fogColor, fogDensity, fogHeight: f('fogH'), fogFalloff: 0.35 + 0.1 * rain, wetness: S.wetOverride ?? C.wetness, rain,
      snow, snowCover: C.snowCover, wind: C.wind * (1 + 0.5 * rain), windTime: C.windTime,
      windDir: [Math.cos(S.windDirAng), Math.sin(S.windDirAng)], time: C.time, timeOfDay: ((C.timeP % 1) + 1) % 1,
      aoStrength: e.aoStrength, bloomStrength: e.bloomStrength, bloomThreshold: f('bloomTh'), vignette: e.vignette,
      gradeMix: e.gradeMix, dofStrength: e.dofStrength, effectStrength: C.effectStrength,
      region: Math.max(0, REGION_IDS.indexOf(S.region)),
      lutSlotA: SLOT_NAMES.indexOf(a), lutSlotB: SLOT_NAMES.indexOf(b), ssaoRadius: 1.1 + 0.4 * rain, cloudCover,
    };
  }

  const api = {
    // 通用設定：name ∈ rain/snow/wind/wetness/indoor/lampBrightness/normalIntensity/effectStrength/timeOfDay/region
    set(name, v) {
      switch (name) {
        case 'rain': S.rainT = clamp(v, 0, 1); break;
        case 'snow': S.snowT = clamp(v, 0, 1); break;
        case 'wind': S.windT = clamp(v, 0, 1); break;
        case 'wetness': S.wetOverride = v == null ? null : clamp(v, 0, 1); break;
        case 'indoor': S.indoorT = clamp(v, 0, 1); break;
        case 'lampBrightness': S.lampT = clamp(v, 0, 1); break;
        case 'normalIntensity': S.normalT = clamp(v, 0, 2); break;
        case 'effectStrength': S.effectT = clamp(v, 0, 1); break;
        case 'timeOfDay': api.setTimeOfDay(v); break;
        case 'region': api.setRegion(v); break;
        case 'windAngle': S.windDirAng = v; break;
        case 'cloud': S.cloudT = v == null ? null : clamp(v, 0, 1); break;
        default: throw new Error('params.set: unknown ' + name);
      }
      cache = null;
      return api;
    },
    get(name) { return api.state()[name]; },
    setTimeOfDay(p) {
      p = ((p % 1) + 1) % 1;
      // 真實時鐘跨 06:00（p 從 ~1 回到 ~0）：往前走，不倒帶一整天
      S.timeTarget = (C.timeP % 1 >= 0.9 && p <= 0.1) ? p + 1 : p;
      if (!C.started) { C.timeP = p; S.timeTarget = p; C.started = true; }
      cache = null; return api;
    },
    setWeather({ biome, rain, snow, wind, wet } = {}) {
      if (biome != null) api.setRegion(biome);
      if (rain != null) S.rainT = clamp(rain, 0, 1);
      if (snow != null) S.snowT = clamp(snow, 0, 1);
      if (wind != null) S.windT = clamp(wind, 0, 1);
      if (wet != null) S.wetOverride = clamp(wet, 0, 1);
      cache = null; return api;
    },
    setRegion(id) { S.region = REGION_TWEAK[id] ? id : 'village'; cache = null; return api; },
    setIndoor(k) { S.indoorT = clamp(k, 0, 1); return api; },
    setLampBrightness(k) { S.lampT = clamp(k, 0, 1); return api; },
    setNormalIntensity(k) { S.normalT = clamp(k, 0, 2); return api; },
    setEffectStrength(k) { S.effectT = clamp(k, 0, 1); return api; },
    // 推進 dt 秒（所有緩動走這裡）
    step(dt) {
      dt = clamp(dt, 0, 0.25);
      C.time = (C.time + dt) % 4096;
      // 時間：臨界阻尼式指數趨近（時間常數 0.5s）
      const d = S.timeTarget - C.timeP;
      C.timeP = Math.abs(d) < 1e-5 ? S.timeTarget : C.timeP + d * (1 - Math.exp(-dt / 0.5));
      if (C.timeP >= 1 && S.timeTarget >= 1 && Math.abs(S.timeTarget - C.timeP) < 1e-5) { C.timeP -= 1; S.timeTarget -= 1; }
      C.rain = approach(C.rain, S.rainT, dt, ...EASE.rain);
      C.snow = approach(C.snow, S.snowT, dt, ...EASE.snow);
      C.wind = approach(C.wind, S.windT, dt, ...EASE.wind);
      // 濕度：雨 → 濕度往 1 走，停雨後慢慢乾；雪 → 積雪
      C.wetness = approach(C.wetness, clamp(S.rainT * 1.0, 0, 1), dt, ...EASE.wetness);
      C.snowCover = approach(C.snowCover, clamp(S.snowT * 1.0, 0, 1), dt, ...EASE.snowCover);
      C.indoor = approach(C.indoor, S.indoorT, dt, ...EASE.indoor);
      C.lamp = approach(C.lamp, S.lampT, dt, ...EASE.lamp);
      C.normalIntensity = approach(C.normalIntensity, S.normalT, dt, ...EASE.normalIntensity);
      C.effectStrength = approach(C.effectStrength, S.effectT, dt, ...EASE.effectStrength);
      C.windTime += dt * (0.55 + 1.6 * C.wind);   // 風速改變時相位不跳
      cache = null;
      return api;
    },
    // 直接跳到目標（載入、截圖、單元測試用）
    snap() {
      C.timeP = ((S.timeTarget % 1) + 1) % 1; S.timeTarget = C.timeP;
      C.rain = S.rainT; C.snow = S.snowT; C.wind = S.windT; C.wetness = S.wetOverride ?? clamp(S.rainT, 0, 1); C.snowCover = clamp(S.snowT, 0, 1);
      C.indoor = S.indoorT; C.lamp = S.lampT; C.normalIntensity = S.normalT; C.effectStrength = S.effectT; C.started = true;
      cache = null; return api;
    },
    state() { return cache || (cache = evaluate()); },
    // 目前時間軸對應的 LUT：兩個 slot 名稱與內插量（renderer 在 GPU 混兩張 LUT）
    lutSlots() { const { a, b, t } = slotsAt(C.timeP); return { a, b, t, main: t < 0.5 ? a : b }; },
    region() { return S.region; },
    // 依 PG_LAYOUT 寫進 Float32Array（預設新建）。可直接 bufferSubData 到 UBO。
    pack(out = new Float32Array(PG_FLOATS)) {
      const st = api.state();
      for (const f of PG_LAYOUT) {
        const v = st[f.name];
        if (f.size === 1) out[f.offset] = v;
        else for (let i = 0; i < f.size; i++) out[f.offset + i] = v[i];
      }
      return out;
    },
  };
  api.snap();
  C.started = true;
  return api;
}
