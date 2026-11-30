// governor.js — 動態解析度調節器（T40）。純 JS，帶遲滯，不抖動。
//   const g = createGovernor({ tiers: [1, 0.85, 0.7, 0.6], targetMs: 16.7 });
//   每幀：g.sample(frameMs); const i = g.tier(); const scale = g.scale();
//   tier 0 = 最高畫質。i 變了才需要重建 render target（renderer 自己比對 i 是否改變）。
// 規則：
//   - 取樣先丟掉離群值（< 0 或 > 6×target，通常是分頁切換／卡頓），再做指數平均。
//   - 降級：平均 > target·downRatio 連續 downFrames 幀（預設 40 幀 ≈ 0.7s）。
//   - 升級：平均 < target·upRatio 連續 upFrames 幀（預設 240 幀 ≈ 4s）且距上次切換 ≥ cooldownFrames。
//     剛升上來約 6 秒內（360 幀）又被打回 → 這一級的升級等待加倍（最多 4 倍，約 30 秒後一格格衰減），防來回震盪。
//   - 一次只動一級；切換後平均重設為目標值，避免立刻再切。
export function createGovernor({
  tiers = [1, 0.85, 0.7, 0.6], targetMs = 16.7, downRatio = 1.12, upRatio = 0.72,
  downFrames = 40, upFrames = 240, cooldownFrames = 120, alpha = 0.06, startTier = 0,
} = {}) {
  let tier = Math.min(Math.max(startTier, 0), tiers.length - 1);
  let ema = targetMs, over = 0, under = 0, since = 1e9, frame = 0, lastUpFrame = -1e9;
  const pen = new Array(tiers.length).fill(0);   // 各級的升級懲罰
  const api = {
    sample(ms) {
      frame++; since++;
      if (!(ms >= 0) || ms > targetMs * 6) return tier;
      ema += (ms - ema) * alpha;
      if (frame % 1800 === 0) for (let i = 0; i < pen.length; i++) if (pen[i] > 0) pen[i]--;
      if (ema > targetMs * downRatio) { over++; under = 0; }
      else if (ema < targetMs * upRatio) { under++; over = 0; }
      else { over = Math.max(0, over - 1); under = Math.max(0, under - 1); }
      if (over >= downFrames && tier < tiers.length - 1) {
        if (frame - lastUpFrame < 360) pen[tier] = Math.min(3, pen[tier] + 1);   // 剛升上來就掉
        tier++; over = 0; under = 0; since = 0; ema = targetMs;
      } else if (tier > 0 && since >= cooldownFrames && under >= upFrames * (1 + pen[tier - 1])) {
        tier--; lastUpFrame = frame; over = 0; under = 0; since = 0; ema = targetMs;
      }
      return tier;
    },
    tier() { return tier; },
    scale() { return tiers[tier]; },
    avgMs() { return ema; },
    reset(t = 0) { tier = Math.min(Math.max(t, 0), tiers.length - 1); ema = targetMs; over = under = 0; since = 1e9; },
  };
  return api;
}
