// dof-director.js — 特效景深演出（T13）。純 JS。
// 選取單位 / 首領登場 / 大招時，把對焦拉到目標、景深加深，結束後緩動收回。
//   const d = createDofDirector(DEFAULT_DOF_TABLE);
//   d.trigger('select', {x,y,z});  // 世界座標目標；不傳 target 只做光圈演出
//   d.release();                   // 提前收回（hold 為 null 的條目要靠它收）
//   d.step(dt);                    // 每幀
//   const s = d.state();           // {active, weight, focusBlend, apertureMul, tiltBandMul, target, name, phase}
// renderer：對焦距離 = lerp(預設對焦距, 目標距離, focusBlend)；光圈 A *= apertureMul；移軸帶半寬 *= tiltBandMul。
// 設定可關閉：setEnabled(false) → 不再接受 trigger，現有演出緩動回零。
// 表欄位：in 淡入秒、hold 持續秒（null = 一直到 release）、out 收回秒、focusBlend 0..1、apertureMul、tiltBandMul。

export const DEFAULT_DOF_TABLE = Object.freeze({
  select: { in: 0.35, hold: null, out: 0.5, focusBlend: 0.9, apertureMul: 1.25, tiltBandMul: 0.8 },
  bossIntro: { in: 0.7, hold: 1.8, out: 0.9, focusBlend: 1.0, apertureMul: 1.6, tiltBandMul: 0.6 },
  ultimate: { in: 0.18, hold: 0.9, out: 0.6, focusBlend: 0.85, apertureMul: 1.5, tiltBandMul: 0.7 },
  building: { in: 0.5, hold: null, out: 0.6, focusBlend: 0.8, apertureMul: 1.2, tiltBandMul: 0.85 },
});

const smoother = t => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * t * (t * (t * 6 - 15) + 10); };   // C2 連續

export function createDofDirector(table = DEFAULT_DOF_TABLE) {
  let cur = null;          // {name, cfg, target}
  let phase = 'idle';      // idle | in | hold | out
  let tPhase = 0, w = 0, wFrom = 0, enabled = true;
  const beginOut = () => { phase = 'out'; tPhase = 0; wFrom = w; };
  return {
    trigger(name, target = null) {
      const cfg = table[name];
      if (!cfg || !enabled) return false;
      cur = { name, cfg, target: target ? { x: target.x || 0, y: target.y || 0, z: target.z || 0 } : null };
      phase = 'in'; tPhase = 0; wFrom = w;
      return true;
    },
    // 目標移動時（跟著單位走）更新
    retarget(target) { if (cur && target) cur.target = { x: target.x || 0, y: target.y || 0, z: target.z || 0 }; },
    release() { if (phase === 'in' || phase === 'hold') beginOut(); },
    setEnabled(on) { enabled = !!on; if (!enabled && phase !== 'idle') beginOut(); },
    step(dt) {
      if (phase === 'idle') return;
      tPhase += dt;
      const c = cur.cfg;
      if (phase === 'in') {
        const k = c.in > 0 ? tPhase / c.in : 1;
        w = wFrom + (1 - wFrom) * smoother(k);
        if (k >= 1) { w = 1; phase = 'hold'; tPhase = 0; }
      } else if (phase === 'hold') {
        w = 1;
        if (c.hold != null && tPhase >= c.hold) beginOut();
      } else if (phase === 'out') {
        const k = c.out > 0 ? tPhase / c.out : 1;
        w = wFrom * (1 - smoother(k));
        if (k >= 1) { w = 0; phase = 'idle'; cur = null; }
      }
    },
    state() {
      if (!cur) return { active: false, weight: 0, focusBlend: 0, apertureMul: 1, tiltBandMul: 1, target: null, name: null, phase };
      const c = cur.cfg;
      return {
        active: true, weight: w, focusBlend: w * c.focusBlend, apertureMul: 1 + (c.apertureMul - 1) * w,
        tiltBandMul: 1 + (c.tiltBandMul - 1) * w, target: cur.target, name: cur.name, phase,
      };
    },
  };
}
