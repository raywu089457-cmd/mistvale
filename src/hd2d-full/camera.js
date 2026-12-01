// hd2d-full/camera.js — 新管線的鏡頭與投影(純 JS,不碰 GL)。
// 介面與數學跟 hd2d-webgl2.js 同名同義:project3D / unproject / screenPoint / rotDir / panByScreen …
// 方位角鎖死 45°,拖曳、縮放、俯仰的手感不變。唯一不同的是視角(FOV)改用小視角、以對角為準(T42、原則 7):
// 目標點上的世界單位大小永遠等於 WORLD_TO_LOGICAL × scale,所以村莊與角色在畫面上的大小跟舊版一樣。
import { WORLD } from '../overworld.js';
import { DIAGONAL_FOV_DEG, fovFor } from './optics.js';
import {
  DEFAULT_YAW, DEFAULT_PITCH, PITCH_MIN, PITCH_MAX,
  WORLD_TO_LOGICAL, VC_X, VC_Z, H_MAX,
} from '../hd2d-webgl2.js';

const DEG = Math.PI / 180;
const FOV_DIAG = DIAGONAL_FOV_DEG;   // 預設俯角以上:對角 37.4°(16:9 水平約 33°,微縮模型感)
const FOV_DIAG_LOW = 56;             // 壓低到 13°:放寬,看得到海平線與天空
const MAX_TAN_V = Math.tan(22.5 * DEG);   // 垂直視角上限 45°(直向手機)
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 垂直半視角的 tan(optics.js fovFor)。
export function tanHalfFovV(w, h, pitch = DEFAULT_PITCH) {
  const k = ss(13 * DEG, 30 * DEG, pitch);
  return Math.min(MAX_TAN_V, Math.tan(fovFor(w, h, FOV_DIAG_LOW + (FOV_DIAG - FOV_DIAG_LOW) * k).vfov * 0.5));
}

export function createCamera(terrainHeight) {
  let targetX = VC_X, targetZ = VC_Z, targetLiftY = 0;
  let camX = VC_X, camZ = VC_Z, camLiftY = 0;
  let camPitch = DEFAULT_PITCH, targetPitch = DEFAULT_PITCH;
  let fovMul = 1;   // T41:鏡頭行為的 FOV 微調(±15%);每幀在 updateCameraBasis 之前設定,同一幀內投影/反投影用同一組
  const YAW_C = Math.cos(DEFAULT_YAW), YAW_S = Math.sin(DEFAULT_YAW);
  const c = {
    cssW: 800, cssH: 500, scale: 1.5, pos: [0, 30, 0], right: [YAW_S, 0, -YAW_C], up: [0, 1, 0], back: [0, 0, 1],
    dist: 60, focalPx: 700, prinX: 400, prinY: 276, uPrinX: 400, uPrinY: 276, near: 1, far: 900, shakeX: 0, shakeY: 0, targetY: 0,
  };

  function update(scale, w, h, sx = 0, sy = 0) {
    c.cssW = Math.max(1, w); c.cssH = Math.max(1, h);
    c.scale = Math.max(0.2, scale || 1);
    c.shakeX = sx; c.shakeY = sy;
    c.focalPx = (c.cssH * 0.5) / (tanHalfFovV(c.cssW, c.cssH, camPitch) * fovMul);
    c.dist = c.focalPx / (WORLD_TO_LOGICAL * c.scale);
    const cp = Math.cos(camPitch), sp = Math.sin(camPitch);
    const ty = terrainHeight(camX, camZ) + camLiftY;
    const px = camX + YAW_C * cp * c.dist, pz = camZ + YAW_S * cp * c.dist;
    let py = ty + sp * c.dist;
    // 低俯角時鏡頭臂不要插進前景山崖
    let reqPy = py;
    for (let i = 0; i < 3; i++) {
      const u = i === 0 ? 0.38 : i === 1 ? 0.68 : 1.0;
      const clearance = terrainHeight(camX + (px - camX) * u, camZ + (pz - camZ) * u) + (u < 0.99 ? 2.4 : 3.2);
      const want = ty + (clearance - ty) / u;
      if (want > reqPy) reqPy = want;
    }
    py = reqPy;
    const dx = px - camX, dy = py - ty, dz = pz - camZ, dl = Math.hypot(dx, dy, dz) || 1;
    c.pos[0] = px; c.pos[1] = py; c.pos[2] = pz;
    c.back[0] = dx / dl; c.back[1] = dy / dl; c.back[2] = dz / dl;
    const B = c.back, R = c.right, U = c.up;
    U[0] = B[1] * R[2] - B[2] * R[1]; U[1] = B[2] * R[0] - B[0] * R[2]; U[2] = B[0] * R[1] - B[1] * R[0];
    const ul = Math.hypot(U[0], U[1], U[2]) || 1; U[0] /= ul; U[1] /= ul; U[2] /= ul;
    const lowTilt = Math.max(0, Math.min(1, (0.50 - camPitch) / 0.30));
    c.uPrinX = c.cssW * 0.5;
    c.uPrinY = c.cssH * 0.5 + 24 + lowTilt * c.cssH * 0.13;
    c.prinX = c.uPrinX + sx; c.prinY = c.uPrinY + sy;
    c.near = Math.max(0.3, Math.min(6, c.dist * 0.05));
    c.far = Math.max(900, c.dist * 3 + 500);
    c.targetY = ty;
  }

  function isOccluded3D(wx, wz, liftWorld = 1.6, graceDist = 2.8) {
    const ty = terrainHeight(wx, wz) + liftWorld;
    const dx = wx - c.pos[0], dy = ty - c.pos[1], dz = wz - c.pos[2], dist = Math.hypot(dx, dy, dz);
    if (dist <= graceDist + 1.5) return false;
    const endT = (dist - graceDist) / dist;
    let startT = Math.min(endT * 0.5, 1.5 / dist);
    if (c.pos[1] > H_MAX && dy < -1e-3) startT = Math.max(startT, Math.min(endT * 0.98, (H_MAX - c.pos[1]) / dy));   // 比最高的山還高的那一段不用查
    for (let i = 1; i <= 34; i++) {
      const u = startT + ((endT - startT) * i) / 34;
      if (terrainHeight(c.pos[0] + dx * u, c.pos[2] + dz * u) > c.pos[1] + dy * u + 0.30) return true;
    }
    return false;
  }
  function project3D(wx, wy, wz, withShake = true) {
    const dx = wx - c.pos[0], dy = wy - c.pos[1], dz = wz - c.pos[2], R = c.right, U = c.up, B = c.back;
    const vx = dx * R[0] + dy * R[1] + dz * R[2], vy = dx * U[0] + dy * U[1] + dz * U[2];
    const rawVz = -(dx * B[0] + dy * B[1] + dz * B[2]);
    const behind = rawVz <= 0.35, vz = behind ? 0.35 : rawVz;
    return {
      x: (withShake ? c.prinX : c.uPrinX) + (vx / vz) * c.focalPx,
      y: (withShake ? c.prinY : c.uPrinY) - (vy / vz) * c.focalPx,
      vz: rawVz, s: c.scale * Math.max(0.24, Math.min(2.35, c.dist / vz)), behind,
    };
  }
  const screenPoint = (wx, wz, liftLogical = 0) => project3D(wx, terrainHeight(wx, wz) + (liftLogical * 8) / WORLD_TO_LOGICAL, wz, true);
  function unproject(sx, sy) {
    const nx = (sx - c.uPrinX) / c.focalPx, ny = (c.uPrinY - sy) / c.focalPx, R = c.right, U = c.up, B = c.back, P = c.pos;
    let rx = -B[0] + R[0] * nx + U[0] * ny, ry = -B[1] + R[1] * nx + U[1] * ny, rz = -B[2] + R[2] * nx + U[2] * ny;
    const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
    if (ry < -0.008) {
      const tMin = Math.max(0.2, P[1] > H_MAX ? (H_MAX - P[1]) / ry : 0.2);
      let tMax = Math.min(c.dist * 3 + 480, -P[1] / ry + 6.0);
      if (tMax < tMin) tMax = tMin + 120;
      const STEPS = Math.min(640, Math.max(72, Math.ceil((tMax - tMin) / 0.8))), dt = (tMax - tMin) / STEPS;   // 步長 ≤ 0.8:山脊窄過步長時第一次穿過會被跳過
      let prevT = tMin;
      for (let i = 1; i <= STEPS; i++) {
        const t = tMin + dt * i;
        if (P[1] + ry * t <= terrainHeight(P[0] + rx * t, P[2] + rz * t)) {
          let a = prevT, b = t;
          for (let k = 0; k < 16; k++) {   // 7 次在低俯角遠處會有 0.2 單位的誤差,點擊稽核要求 < 0.05
            const m = 0.5 * (a + b);
            if (P[1] + ry * m <= terrainHeight(P[0] + rx * m, P[2] + rz * m)) b = m; else a = m;
          }
          const ht = 0.5 * (a + b);
          return { x: P[0] + rx * ht, z: P[2] + rz * ht, sx, sy };
        }
        prevT = t;
      }
    }
    const refY = terrainHeight(camX, camZ);
    const tf = ry < -1e-4 ? Math.min(c.dist + 160, (refY - P[1]) / ry) : c.dist + 80;
    return { x: P[0] + rx * tf, z: P[2] + rz * tf, sx, sy };
  }

  function clampTarget() {
    const pad = 10;
    targetX = Math.max(WORLD.minX - pad, Math.min(WORLD.maxX + pad, targetX));
    targetZ = Math.max(WORLD.minZ - pad, Math.min(WORLD.maxZ + pad, targetZ));
  }
  function panByScreen(dxCss, dyCss) {
    const invW = 1 / (WORLD_TO_LOGICAL * c.scale), invH = invW / Math.max(0.28, Math.sin(camPitch));
    targetX -= dxCss * invW * YAW_S + dyCss * invH * YAW_C;
    targetZ -= -dxCss * invW * YAW_C + dyCss * invH * YAW_S;
    clampTarget(); camX = targetX; camZ = targetZ;
  }
  function shiftTarget(dWx, dWz) {
    if (!Number.isFinite(dWx) || !Number.isFinite(dWz)) return;
    targetX += dWx; targetZ += dWz;
    clampTarget(); camX = targetX; camZ = targetZ;
  }
  function setTarget(wx, wz, liftY = 0, snap = false) {
    targetX = wx; targetZ = wz; targetLiftY = liftY;
    clampTarget();
    if (snap) { camX = targetX; camZ = targetZ; camLiftY = targetLiftY; }
  }
  function stepCamera(dt) {
    const k = 1 - Math.exp(-Math.max(0.016, dt || 0.016) * 8.5);
    camX += (targetX - camX) * k; camZ += (targetZ - camZ) * k; camLiftY += (targetLiftY - camLiftY) * k;
    camPitch += (targetPitch - camPitch) * Math.min(1, k * 1.25);
  }
  function setPitch(rad, snap = false) {
    if (!Number.isFinite(rad)) return Math.round((targetPitch * 180) / Math.PI);
    targetPitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, rad));
    if (snap) camPitch = targetPitch;
    return Math.round((targetPitch * 180) / Math.PI);
  }
  const setFovMul = m => { fovMul = Number.isFinite(m) ? Math.max(0.85, Math.min(1.15, m)) : 1; return fovMul; };
  return Object.assign(c, {
    update, setFovMul, getFovMul: () => fovMul, isOccluded3D, project3D, screenPoint, unproject, panByScreen, shiftTarget, setTarget, stepCamera, setPitch,
    tiltBy: (d, snap = false) => setPitch(targetPitch + d, snap),
    resetAngle: () => { targetPitch = DEFAULT_PITCH; },
    // 世界方向 → 預設等角(+45°)下的方向(dir4.js 與 pixelfx 用),固定旋轉
    rotDir(dx, dz) {
      const ur = dx * YAW_S - dz * YAW_C, ud = dx * YAW_C + dz * YAW_S, s = Math.SQRT1_2;
      return { x: (ur + ud) * s, z: (ud - ur) * s, right: ur, down: ud };
    },
    dirFromScreen(sx, sy) { const ux = sx / 9, uy = sy / 4.5; return { x: ux * YAW_S + uy * YAW_C, z: -ux * YAW_C + uy * YAW_S }; },
    screenVec(dx, dz) {
      const sx = (dx * YAW_S - dz * YAW_C) * 9, sy = (dx * YAW_C + dz * YAW_S) * 9 * Math.max(0.25, Math.sin(camPitch)), l = Math.hypot(sx, sy) || 1;
      return { x: sx / l, y: sy / l };
    },
    targetXZ: () => ({ x: camX, z: camZ }),
    toCam: [YAW_C, YAW_S],
    yaw: () => DEFAULT_YAW,
    pitch: () => camPitch,
  });
}
