// cameras.js — 資料驅動鏡頭行為（T41）。只調「對焦距離／光圈／移軸帶／FOV 微調／俯仰偏移」，**不轉方位角**（方位角鎖死 45°）。
//   resolveCamera(name, ctx) → { name, fovDeg, focusDist, apertureMul, tiltCenter, tiltHalf, pitchDeg }
//   ctx：{ fovDeg（對角 FOV，度，預設 37.4）, focusDist（預設對焦距）, pitchDeg（預設 32）,
//          target?: {dist}（目標的視距，聚焦行為用）, tiltCenter?, tiltHalf? }
//   回傳物件沒有 azimuth / yaw 欄位（單元測試保證）。FOV 微調夾在 ±15% 內。
//   blendCamera(a, b, t) → 兩個 resolved 結果的線性內插（行為切換緩動用）。
import { DIAGONAL_FOV_DEG, DEFAULT_PITCH_DEG } from './optics.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export const CAMERA_BEHAVIORS = Object.freeze({
  free: { fovMul: 1.0, focusMode: 'ctx', apertureMul: 1.0, tiltHalfMul: 1.0, pitchOffsetDeg: 0 },
  focusBuilding: { fovMul: 0.92, focusMode: 'target', apertureMul: 1.2, tiltHalfMul: 0.85, pitchOffsetDeg: 2 },
  boss: { fovMul: 0.88, focusMode: 'target', apertureMul: 1.5, tiltHalfMul: 0.7, pitchOffsetDeg: -2 },
  opening: { fovMul: 1.1, focusMode: 'far', apertureMul: 0.8, tiltHalfMul: 1.2, pitchOffsetDeg: 4 },
});

export function resolveCamera(name, ctx = {}) {
  const b = CAMERA_BEHAVIORS[name] || CAMERA_BEHAVIORS.free;
  const base = ctx.fovDeg ?? DIAGONAL_FOV_DEG;
  const fovDeg = base * clamp(b.fovMul, 0.85, 1.15);
  const focus0 = ctx.focusDist ?? 60;
  let focusDist = focus0;
  if (b.focusMode === 'target' && ctx.target && ctx.target.dist > 0) focusDist = ctx.target.dist;
  else if (b.focusMode === 'far') focusDist = focus0 * 1.35;
  return {
    name: CAMERA_BEHAVIORS[name] ? name : 'free', fovDeg, focusDist,
    apertureMul: b.apertureMul, tiltCenter: ctx.tiltCenter ?? 0.55, tiltHalf: (ctx.tiltHalf ?? 0.16) * b.tiltHalfMul,
    pitchDeg: (ctx.pitchDeg ?? DEFAULT_PITCH_DEG) + b.pitchOffsetDeg,
  };
}
export function blendCamera(a, b, t) {
  const L = (x, y) => x + (y - x) * t;
  return {
    name: t < 0.5 ? a.name : b.name, fovDeg: L(a.fovDeg, b.fovDeg), focusDist: L(a.focusDist, b.focusDist),
    apertureMul: L(a.apertureMul, b.apertureMul), tiltCenter: L(a.tiltCenter, b.tiltCenter), tiltHalf: L(a.tiltHalf, b.tiltHalf), pitchDeg: L(a.pitchDeg, b.pitchDeg),
  };
}
