// scene-director.js — 把遊戲「已經存在的狀態」翻成鏡頭演出(T13 對焦演出 + T41 鏡頭行為)。純 JS,不碰 GL、不改遊戲模擬。
//   const d = createSceneDirector({ enabled, reduced });
//   d.observe(snap, now)   // 每幀(updateCameraBasis 之前)。snap = { selected, hunters, enemies, effects, buildingPos(id), terrainHeight }
//   d.manual()             // 玩家手動平移/縮放/俯仰:鏡頭微調立刻讓位
//   d.fovMul()             // 這一幀的 FOV 倍率(0.85..1.15,預設 1)
//   d.focus(cam)           // → { dist, range, tilt, k } 給 renderer 的 uFocus;沒演出回 null
// 觸發(全部只讀既有狀態):
//   選取獵人/魔物/建築 → dof 'select' / 'building',一直 hold 到取消選取;選建築 → 鏡頭 focusBuilding,選首領 → boss。
//   首領新出現(hp>0 且沒見過)→ 'bossIntro';終結技(livefx effect 的 finisher:true,新 id)→ 'ultimate'(1.5 秒內不重複)。
//   演出期間(bossIntro/ultimate)結束後,若還選著東西會自動回到選取對焦。
// 設定:setEnabled(false)、setReducedMotion(true) 都會讓現有演出緩動收回,之後不再觸發。
import { createDofDirector, DEFAULT_DOF_TABLE } from './dof-director.js';
import { resolveCamera } from './cameras.js';
import { DIAGONAL_FOV_DEG } from './optics.js';

const BASE = { range: 0.17, tilt: 0.50, k: 12 };

export function createSceneDirector({ enabled = true, reduced = false, table = DEFAULT_DOF_TABLE } = {}) {
  const dof = createDofDirector(table);
  let on = !!enabled, red = !!reduced;
  const allowed = () => on && !red;
  let lastNow = null, clock = 0;
  let appliedKey = null, target = null;        // 目前選取對焦的 key 與世界座標
  let camName = 'free', camW = 0, yieldLeft = 0;
  let seenBoss = null, seenFx = null, lastUlt = -9;
  let baseFov = DIAGONAL_FOV_DEG;

  const posOf = (snap, key) => {
    if (!key) return null;
    const th = snap.terrainHeight || (() => 0);
    let o = null, kind = null, boss = false;
    if (key.startsWith('hunter:')) { o = (snap.hunters || []).find(h => 'hunter:' + h.id === key); kind = 'select'; }
    else if (key.startsWith('foe:')) { o = (snap.enemies || []).find(e => 'foe:' + e.id === key); kind = 'select'; boss = o?.type === 'boss'; }
    else { o = snap.buildingPos?.(key) || null; kind = 'building'; }
    if (!o || !Number.isFinite(o.x) || !Number.isFinite(o.z)) return null;
    return { x: o.x, y: th(o.x, o.z) + (kind === 'building' ? 2.0 : 1.2), z: o.z, kind, boss };
  };

  function observe(snap = {}, now = 0) {
    const dt = lastNow == null ? 0 : Math.max(0, Math.min(0.25, now - lastNow));
    lastNow = now; clock += dt;
    dof.step(dt);
    if (yieldLeft > 0) yieldLeft = Math.max(0, yieldLeft - dt);
    const th = snap.terrainHeight || (() => 0);
    const enemies = snap.enemies || [], effects = snap.effects || [];

    // 首領登場、大招:第一次看到只記錄(讀檔或開場已在場的不演)
    const bossNow = new Set(enemies.filter(e => e.type === 'boss' && e.hp > 0).map(e => e.id));
    const fxNow = new Set(effects.map(e => e.id));
    if (seenBoss === null) { seenBoss = bossNow; seenFx = fxNow; }
    else if (allowed()) {
      for (const e of enemies) if (e.type === 'boss' && e.hp > 0 && !seenBoss.has(e.id)) { dof.trigger('bossIntro', { x: e.x, y: th(e.x, e.z) + 2.4, z: e.z }); }
      for (const f of effects) {
        if (!seenFx.has(f.id) && f.type === 'livefx' && f.finisher && clock - lastUlt > 1.5) {
          lastUlt = clock; dof.trigger('ultimate', { x: f.x, y: th(f.x, f.z) + 1.2, z: f.z });
        }
      }
      seenBoss = bossNow; seenFx = fxNow;
    } else { seenBoss = bossNow; seenFx = fxNow; }

    // 選取對焦(hold 到取消)
    const key = allowed() ? (snap.selected || null) : null;
    const p = posOf(snap, key);
    const ds = dof.state(), transient = ds.active && (ds.name === 'bossIntro' || ds.name === 'ultimate') && ds.phase !== 'idle';
    if (!p) {
      if (appliedKey) { dof.release(); appliedKey = null; }
      target = null;
    } else if (!transient) {
      if (appliedKey !== key || !ds.active || ds.name === 'bossIntro' || ds.name === 'ultimate' || ds.phase === 'out') {
        dof.trigger(p.kind, p); appliedKey = key;
      } else dof.retarget(p);
      target = p;
    } else { target = p; appliedKey = null; }   // 演出結束後 appliedKey=null → 會回到選取對焦
    if (!p) { /* 沒選東西 */ }

    // 鏡頭行為:只動 FOV 微調。選建築 → focusBuilding;選首領/首領演出 → boss
    let want = 'free';
    if (allowed() && p) want = p.kind === 'building' ? 'focusBuilding' : p.boss ? 'boss' : 'free';
    if (allowed() && ds.active && ds.name === 'bossIntro') want = 'boss';
    camName = want;
    const goal = want !== 'free' && yieldLeft <= 0 ? 1 : 0;
    const tau = goal === 1 ? 0.6 : yieldLeft > 0 ? 0.10 : 0.45;   // 手動操作時 0.1 秒內讓位
    camW += (goal - camW) * (1 - Math.exp(-dt / tau));
    if (camW < 1e-4 && goal === 0) camW = 0;
  }
  // 玩家手動平移/縮放/俯仰:FOV 微調立刻讓位,2.5 秒內不再拉回(DOF 對焦不受影響)
  function manual() { yieldLeft = 2.5; }
  function fovMul() {
    if (!camW) return 1;
    const r = resolveCamera(camName === 'free' ? 'free' : camName, { fovDeg: baseFov });
    return 1 + (r.fovDeg / baseFov - 1) * camW;
  }
  // renderer:cam 要有 dist 與 project3D(x,y,z,false).vz
  function focus(cam, def = BASE) {
    const s = dof.state();
    if (!s.active || s.weight < 1e-3) return null;
    let dist = cam.dist;
    if (s.target) { const vz = cam.project3D(s.target.x, s.target.y, s.target.z, false).vz; if (vz > 1) dist = cam.dist + (vz - cam.dist) * s.focusBlend; }
    return { dist, range: def.range, tilt: def.tilt * s.tiltBandMul, k: def.k * s.apertureMul };
  }
  return {
    observe, manual, fovMul, focus,
    setEnabled(v) { on = !!v; dof.setEnabled(allowed()); if (!allowed()) { appliedKey = null; } },
    setReducedMotion(v) { red = !!v; dof.setEnabled(allowed()); if (!allowed()) { appliedKey = null; } },
    isEnabled: () => allowed(),
    state: () => ({ ...dof.state(), camera: camName, camWeight: camW, fovMul: fovMul(), yieldLeft, selection: appliedKey }),
    setBaseFov(d) { if (Number.isFinite(d) && d > 5) baseFov = d; },
  };
}
