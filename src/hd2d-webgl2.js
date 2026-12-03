// hd2d-webgl2.js — default Octopath-style HD-2D WebGL2 renderer for Mistvale.
// Perspective 3D terrain + lit upright pixel billboards, 40° horizontal camera,
// FXAA, fixed exposure, layered depth of field, restrained bloom and ordered-dither fades.
// The former Cinderwatch HDR/SSAO pipeline remains available only with ?cw=1.

import { WORLD, REGIONS, inWorld, biomeAt, COAST_MIN, COAST_MAX } from './overworld.js';   // 2026-11-27:環村道路(RING_ROAD/onRingRoad)已拿掉,這裡不再畫路面
import { VILLAGE_BOUNDS, EXITS, EXIT_GAP } from './village-grid.js';
import { tagPattern, parseColorForGL } from './gl-renderer.js';
import { buildModel, bakeStatic, MESH_DECOR, BUILDING_KINDS } from './hd2d-meshes.js';   // 2026-11-27:建築與地圖物件改成真 3D 低多邊形
import {
  makeCwDetailTextures, classifySurface, computeTriangleTriplanarUV,
  cwWeatherPreset, cwBiomeCover,
  CW_TEX_N, CW_TEX_LAYERS, L_ROCK, L_MASON, L_COBBLE, L_DIRT,
} from './cw-materials.js';
import { OCTOPATH_RENDER, clamp01, dofPresetForBiome, octopathGrade, verticalFovDeg } from './octopath-render.js';

const TAU = Math.PI * 2;
const WORLD_TO_LOGICAL = 9 * Math.SQRT2; // 1.0 3D world unit = 12.727922 Mistvale sprite logical px
const FOV_X_DEG = OCTOPATH_RENDER.camera.horizontalFovDeg; // 40° horizontal, ~50 mm reference camera

// 3D Heightfield domain: 512x512 covering 256x256 world units centered on village center
const VC_X = (VILLAGE_BOUNDS.minX + VILLAGE_BOUNDS.maxX) * 0.5;
const VC_Z = (VILLAGE_BOUNDS.minZ + VILLAGE_BOUNDS.maxZ) * 0.5;
const MAP_RES = 512;
const MAP_WORLD = 256.0;
const TEXEL_WORLD = MAP_WORLD / MAP_RES; // 0.5 world units per texel
const MAP_MIN_X = VC_X - MAP_WORLD * 0.5;
const MAP_MIN_Z = VC_Z - MAP_WORLD * 0.5;

const H_MIN = -14.0;
const H_MAX = 26.0;
const H_SPAN = H_MAX - H_MIN;
const MAX_VIEW_Z = 680.0;
const VILLAGE_H = 2.55;
const APRON_H = 1.25;   // 村莊石台下、圍欄外一圈的平地高度(以前是環村道路的路面;路拿掉後只留地形,魔物可走到門口)

// Warm evening sun direction: shines from ENE/top-right at default yaw (+45 deg),
// casting long twilight shadows to the WSW (left & slightly down on screen at default angle).
const SUN_DIR = (() => {
  const x = 0.44, y = 0.37, z = -0.818;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
})();

export const DEFAULT_YAW = Math.PI * 0.25;  // +45 deg: camera at (+x, +y, +z) looking (-x, -z), matching Mistvale compass
export const DEFAULT_PITCH = 0.56;          // ~32.1 deg: classic HD-2D diorama tilt
export const PITCH_MIN = 0.23, PITCH_MAX = 1.18;   // 俯仰範圍(約 13°~68°),拉桿與按鍵、雙指共用
export const DOF_MAX = 1.25;                       // 景深強度上限(1 = 原本的移軸景深與光暈強度)

// Deterministic integer hash & smooth value noise / FBM for 3D terrain sculpting
function hash2(ix, iz, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x, z, oct, seed) {
  let sum = 0, amp = 0.5, norm = 0, fx = x, fz = z;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(fx, fz, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    fx = fx * 2.03 + 11.7;
    fz = fz * 2.03 - 7.3;
  }
  return sum / (norm || 1);
}

function ridgedFbm(x, z, oct, seed) {
  let sum = 0, amp = 0.5, weight = 1, norm = 0, fx = x, fz = z;
  for (let i = 0; i < oct; i++) {
    let n = 1 - Math.abs(vnoise(fx, fz, seed + i * 47) * 2 - 1);
    n = n * n * weight;
    weight = Math.max(0.15, Math.min(1, n * 1.8));
    sum += n * amp;
    norm += amp;
    amp *= 0.5;
    fx = fx * 2.07 - 5.1;
    fz = fz * 2.07 + 9.4;
  }
  return sum / (norm || 1);
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 || 1e-6)));
  return t * t * (3 - 2 * t);
}

function coastSignedDist(x, z) {
  const w = a => (Math.sin(a) + 1) * 0.5;
  const f = 0.45 * w(x * 0.185 + z * 0.115) + 0.30 * w(z * 0.365 - x * 0.225 + 1.4)
          + 0.15 * w((x + z) * 0.61 + 2.2) + 0.10 * w((x - z) * 1.13 + 0.7);
  const inset = COAST_MIN + f * (COAST_MAX - COAST_MIN);
  const depth = Math.min(x - (WORLD.minX + 1), (WORLD.maxX - 1) - x, z - (WORLD.minZ + 1), (WORLD.maxZ - 1) - z);
  return depth - inset;
}

function segDistXZ(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

const BIOME_CODE = {
  ocean: 0, village: 1, meadow: 2, birch: 3, forest: 4,
  taiga: 5, desert: 6, snow: 7, mountain: 8, pond: 9, outer: 10,
};

function evalRawBiomeHeight(wx, wz, bName) {
  const n1 = fbm(wx * 0.055, wz * 0.055, 4, 307);
  const n2 = fbm(wx * 0.13 + 9.1, wz * 0.13 - 4.7, 3, 521);
  const rd = ridgedFbm(wx * 0.068, wz * 0.068, 4, 733);
  switch (bName) {
    case 'meadow': {
      const raw = 0.85 + n1 * 2.1 + (n2 - 0.5) * 0.55;
      const ter = Math.floor(raw / 0.85) * 0.85 + (raw % 0.85) * 0.72;
      return raw * 0.75 + ter * 0.25;
    }
    case 'birch': {
      const raw = 1.05 + n1 * 2.75 + rd * 0.85;
      const ter = Math.floor(raw / 1.05) * 1.05 + (raw % 1.05) * 0.65;
      return raw * 0.68 + ter * 0.32;
    }
    case 'forest':
      return 1.15 + n1 * 3.4 + rd * 1.35 + (n2 - 0.5) * 0.7;
    case 'taiga': {
      const raw = 1.35 + n1 * 2.6 + Math.pow(rd, 1.2) * 3.9;
      const ter = Math.floor(raw / 1.4) * 1.4 + (raw % 1.4) * 0.68;
      return raw * 0.72 + ter * 0.28;
    }
    case 'desert': {
      // Wind-sculpted asymmetric sand dunes + flat-topped sandstone mesas
      const phase = wx * 0.21 + wz * 0.11 + n1 * 3.4;
      const s = Math.sin(phase);
      const dune = Math.pow(Math.abs(s), 0.75) * 2.35;
      const mesaMask = smoothstep(0.66, 0.80, n2);
      return 0.78 + dune + n1 * 1.2 + mesaMask * 2.9;
    }
    case 'snow': {
      const alp = Math.pow(rd, 1.25) * 3.8 + n1 * 1.6;
      const ter = Math.floor(alp / 1.35) * 1.35 + (alp % 1.35) * 0.42;
      return 1.35 + alp * 0.45 + ter * 0.55;
    }
    case 'mountain': {
      const crag = Math.pow(rd, 1.25) * 5.6 + n1 * 1.9;
      const ter = Math.floor(crag / 1.65) * 1.65 + (crag % 1.65) * 0.36;
      return 1.60 + crag * 0.40 + ter * 0.60;
    }
    default:
      return 1.2;
  }
}

function buildWorldData(ponds = []) {
  const total = MAP_RES * MAP_RES;
  const heights = new Float32Array(total);
  const codes = new Uint8Array(total);
  const terrainRGBA = new Uint8Array(total * 4);
  const detailRGBA = new Uint8Array(total * 4);

  const VB = VILLAGE_BOUNDS;
  const regionCenters = REGIONS.filter(r => r.id !== 'village');

  // Step 1: Base un-smoothed biome heights (we'll smooth across biome borders in Step 1b!)
  const rawH = new Float32Array(total);
  const landMask = new Float32Array(total);

  for (let iz = 0; iz < MAP_RES; iz++) {
    const wz = MAP_MIN_Z + (iz + 0.5) * TEXEL_WORLD;
    for (let ix = 0; ix < MAP_RES; ix++) {
      const idx = iz * MAP_RES + ix;
      const wx = MAP_MIN_X + (ix + 0.5) * TEXEL_WORLD;

      // Multi-scale procedural detail channels for the shader
      const u = ix / MAP_RES, v = iz / MAP_RES;
      detailRGBA[idx * 4 + 0] = Math.round(fbm(wx * 0.28, wz * 0.28, 3, 911) * 255);
      detailRGBA[idx * 4 + 1] = Math.round(ridgedFbm(wx * 0.42, wz * 0.42, 3, 1031) * 255);
      detailRGBA[idx * 4 + 2] = Math.round(fbm(u * 18, v * 18, 3, 1153) * 255);
      detailRGBA[idx * 4 + 3] = Math.round(hash2(ix, iz, 1297) * 255);

      const cDist = coastSignedDist(wx, wz);
      const insideIsland = inWorld(wx, wz);

      if (!insideIsland) {
        // Ocean basin + scenic outer archipelago mountains near horizon (r > 102 from village, safely beyond camera orbit radius)
        const rFromVC = Math.hypot(wx - VC_X, wz - VC_Z);
        const archWave = ridgedFbm(wx * 0.032 + 3.7, wz * 0.032 - 2.1, 4, 1451);
        const archGate = smoothstep(102.0, 120.0, rFromVC) * smoothstep(0.54, 0.86, archWave);
        if (archGate > 0.02) {
          const peakH = archGate * (19.5 * Math.pow(archWave, 1.3) + 3.0);
          rawH[idx] = peakH;
          codes[idx] = BIOME_CODE.outer;
          landMask[idx] = 1;
        } else {
          const seaDepth = Math.min(1.0, Math.max(0.0, -cDist / 16.5));
          const seaFloor = -0.35 - Math.pow(seaDepth, 1.18) * 10.8 - fbm(wx * 0.14, wz * 0.14, 2, 1597) * 1.4;
          rawH[idx] = Math.max(H_MIN + 0.5, seaFloor);
          codes[idx] = BIOME_CODE.ocean;
          landMask[idx] = 0;
        }
        continue;
      }

      landMask[idx] = 1;
      const inVil = wx >= VB.minX && wx <= VB.maxX && wz >= VB.minZ && wz <= VB.maxZ;
      if (inVil) {
        let h = VILLAGE_H;
        let code = BIOME_CODE.village;
        for (const p of ponds) {
          const dx = (wx - p.x) / (p.rx || 2.2), dz = (wz - p.z) / (p.rz || 1.8);
          const d = Math.hypot(dx, dz);
          if (d < 1.08) {
            const bowl = smoothstep(1.08, 0.45, d);
            h = VILLAGE_H - bowl * (VILLAGE_H + 1.15);
            if (h <= 0.05) code = BIOME_CODE.pond;
          }
        }
        rawH[idx] = h;
        codes[idx] = code;
        continue;
      }

      const b = biomeAt(wx, wz);
      codes[idx] = BIOME_CODE[b] ?? BIOME_CODE.meadow;
      let bh = evalRawBiomeHeight(wx, wz, b);

      // Gentle clearing around each hunting region's center (the main monster field; region signs now stand by the village fence,
      // on the flat apron below) so fights sit on readable plateaus
      let clearBlend = 1.0;
      for (const rc of regionCenters) {
        const dr = Math.hypot(wx - rc.x, wz - rc.z);
        if (dr < 10.5) clearBlend = Math.min(clearBlend, smoothstep(3.2, 10.5, dr));
      }
      const centerBase = b === 'mountain' ? 2.45 : b === 'snow' ? 2.05 : 1.40;
      bh = centerBase + (bh - centerBase) * (0.18 + 0.82 * clearBlend);

      // Outer rim mountain amplification near mountain/snow/taiga edges before coastal drop
      const dVilBox = Math.hypot(
        Math.max(VB.minX - wx, 0, wx - VB.maxX),
        Math.max(VB.minZ - wz, 0, wz - VB.maxZ)
      );
      if ((b === 'mountain' || b === 'snow' || b === 'taiga') && dVilBox > 20) {
        const rim = smoothstep(20, 38, dVilBox) * smoothstep(1.2, 6.5, cDist);
        bh += rim * (b === 'mountain' ? 2.4 : b === 'snow' ? 1.8 : 1.2);
      }

      // Coastal slope down to beach/shoreline
      const coastRamp = b === 'mountain' ? smoothstep(0.0, 1.9, cDist) : smoothstep(0.0, 4.6, cDist);
      bh = 0.14 + bh * coastRamp;

      // Smooth transition around the Village Bastion: flat grass apron outside the fence (no road surface) + 4 exit causeway ramps
      if (dVilBox < 8.5) {
        const ringBlend = smoothstep(3.6, 8.5, dVilBox);
        bh = APRON_H + (bh - APRON_H) * ringBlend;

        if (dVilBox < 3.6) {
          // Check proximity to the 4 village exits (ramps only; the old dirt spurs are gone)
          let exitFactor = 0.0;
          for (const ex of EXITS) {
            const sd = segDistXZ(wx, wz, ex.edge.x, ex.edge.z, ex.out.x, ex.out.z);
            exitFactor = Math.max(exitFactor, smoothstep(EXIT_GAP + 1.35, EXIT_GAP * 0.55, sd));
          }
          // Causeway ramp glides smoothly from VILLAGE_H (d=0) to APRON_H (d=3.4)
          const rampT = 1.0 - smoothstep(0.0, 3.4, dVilBox);
          const rampH = APRON_H + (VILLAGE_H - APRON_H) * rampT;
          // Stone retaining bastion wall drops sharply between d=0.1 and d=1.15
          const wallT = 1.0 - smoothstep(0.08, 1.15, dVilBox);
          const wallH = APRON_H + (VILLAGE_H - APRON_H) * wallT;
          const nearVilH = wallH + (rampH - wallH) * exitFactor;
          const kNear = 1.0 - smoothstep(2.4, 3.6, dVilBox);
          bh = bh + (nearVilH - bh) * kNear;
        }
      }

      rawH[idx] = Math.max(0.08, Math.min(H_MAX - 1.0, bh));
    }
  }

  // Step 1b: Subtle 3x3 cross-biome smoothing on wild land (preserving crisp village bastion walls & coastline!)
  for (let iz = 0; iz < MAP_RES; iz++) {
    for (let ix = 0; ix < MAP_RES; ix++) {
      const idx = iz * MAP_RES + ix;
      const c = codes[idx];
      if (c === BIOME_CODE.ocean || c === BIOME_CODE.village || c === BIOME_CODE.pond || c === BIOME_CODE.outer) {
        heights[idx] = rawH[idx];
        continue;
      }
      const wx = MAP_MIN_X + (ix + 0.5) * TEXEL_WORLD;
      const wz = MAP_MIN_Z + (iz + 0.5) * TEXEL_WORLD;
      const dVil = Math.hypot(Math.max(VB.minX - wx, 0, wx - VB.maxX), Math.max(VB.minZ - wz, 0, wz - VB.maxZ));
      if (dVil < 2.2) { heights[idx] = rawH[idx]; continue; }
      let sum = rawH[idx] * 2.0, w = 2.0;
      for (let oz = -2; oz <= 2; oz += 2) {
        for (let ox = -2; ox <= 2; ox += 2) {
          if (ox === 0 && oz === 0) continue;
          const nx = Math.max(0, Math.min(MAP_RES - 1, ix + ox));
          const nz = Math.max(0, Math.min(MAP_RES - 1, iz + oz));
          const ni = nz * MAP_RES + nx;
          if (landMask[ni] > 0.5 && codes[ni] !== BIOME_CODE.village) {
            sum += rawH[ni];
            w += 1.0;
          }
        }
      }
      heights[idx] = rawH[idx] * 0.45 + (sum / w) * 0.55;
    }
  }

  // Step 2: Bake long directional sunset shadows across the 3D heightfield
  const sunHoriz = Math.hypot(SUN_DIR[0], SUN_DIR[2]);
  const stepDirX = (SUN_DIR[0] / sunHoriz) / TEXEL_WORLD;
  const stepDirZ = (SUN_DIR[2] / sunHoriz) / TEXEL_WORLD;
  const slopeSun = SUN_DIR[1] / sunHoriz;

  for (let iz = 0; iz < MAP_RES; iz++) {
    for (let ix = 0; ix < MAP_RES; ix++) {
      const idx = iz * MAP_RES + ix;
      const h0 = Math.max(0.0, heights[idx]);
      let lit = 1.0;
      let dist = 0.75, step = 0.75;
      const maxDist = (H_MAX - h0) / slopeSun + 2.0;
      while (dist < maxDist) {
        const sx = Math.round(ix + stepDirX * dist * TEXEL_WORLD);
        const sz = Math.round(iz + stepDirZ * dist * TEXEL_WORLD);
        if (sx < 0 || sx >= MAP_RES || sz < 0 || sz >= MAP_RES) break;
        const sh = heights[sz * MAP_RES + sx];
        const rayH = h0 + dist * slopeSun;
        if (sh > rayH) {
          const pen = (sh - rayH) / Math.max(0.35, dist * 0.055);
          lit = Math.min(lit, Math.max(0.0, 1.0 - pen));
          if (lit <= 0.02) { lit = 0.0; break; }
        }
        dist += step;
        step = Math.min(4.0, step * 1.09);
      }
      const normH = Math.max(0, Math.min(1, (heights[idx] - H_MIN) / H_SPAN));
      const u16 = Math.round(normH * 65535);
      const tBase = idx * 4;
      terrainRGBA[tBase + 0] = (u16 >>> 8) & 255;
      terrainRGBA[tBase + 1] = u16 & 255;
      terrainRGBA[tBase + 2] = Math.round(lit * 255);
      terrainRGBA[tBase + 3] = codes[idx];
    }
  }

  // Step 3: Max-Height Mipmap Acceleration Pyramid (512 -> 1)
  const mipLevels = [];
  const mip0 = new Uint8Array(total);
  for (let iz = 0; iz < MAP_RES; iz++) {
    const zp = Math.min(MAP_RES - 1, iz + 1);
    for (let ix = 0; ix < MAP_RES; ix++) {
      const xp = Math.min(MAP_RES - 1, ix + 1);
      const maxFoot = Math.max(
        0.0,
        heights[iz * MAP_RES + ix],
        heights[iz * MAP_RES + xp],
        heights[zp * MAP_RES + ix],
        heights[zp * MAP_RES + xp]
      );
      const norm = Math.max(0, Math.min(1, (maxFoot - H_MIN) / H_SPAN));
      mip0[iz * MAP_RES + ix] = Math.min(255, Math.ceil(norm * 254) + 1);
    }
  }
  mipLevels.push(mip0);
  let prevRes = MAP_RES, prevMip = mip0;
  while (prevRes > 1) {
    const nextRes = prevRes >>> 1;
    const nextMip = new Uint8Array(nextRes * nextRes);
    for (let y = 0; y < nextRes; y++) {
      const y2 = y << 1;
      for (let x = 0; x < nextRes; x++) {
        const x2 = x << 1;
        nextMip[y * nextRes + x] = Math.max(
          prevMip[y2 * prevRes + x2],
          prevMip[y2 * prevRes + x2 + 1],
          prevMip[(y2 + 1) * prevRes + x2],
          prevMip[(y2 + 1) * prevRes + x2 + 1]
        );
      }
    }
    mipLevels.push(nextMip);
    prevRes = nextRes;
    prevMip = nextMip;
  }

  // Step 4: Seamless 256x256 Puffy Cumulus Cloud Texture (for sky clouds & drifting cloud shadows)
  const CLOUD_RES = 256, cMask = CLOUD_RES - 1;
  const cloudH = new Float32Array(CLOUD_RES * CLOUD_RES);
  const cloudRGBA = new Uint8Array(CLOUD_RES * CLOUD_RES * 4);
  for (let y = 0; y < CLOUD_RES; y++) {
    for (let x = 0; x < CLOUD_RES; x++) {
      // Seamless periodic noise via 4-corner wrap
      const u = x / CLOUD_RES, v = y / CLOUD_RES;
      const a0 = Math.sin(u * TAU) * 3.4, a1 = Math.cos(u * TAU) * 3.4;
      const b0 = Math.sin(v * TAU) * 3.4, b1 = Math.cos(v * TAU) * 3.4;
      const n = fbm(a0 + b1 + 5.1, a1 - b0 + 3.7, 4, 1701);
      const n2 = fbm(a0 * 2.3 - b0 + 1.9, a1 * 2.3 + b1 - 4.2, 3, 1823);
      const raw = n * 0.66 + n2 * 0.44 - 0.49;
      const cov = Math.max(0, Math.min(1, raw * 3.1));
      cloudH[y * CLOUD_RES + x] = cov > 0.01 ? Math.pow(cov, 0.72) : 0;
    }
  }
  const cDx = Math.round((SUN_DIR[0] / sunHoriz) * 3);
  const cDz = Math.round((SUN_DIR[2] / sunHoriz) * 3);
  for (let y = 0; y < CLOUD_RES; y++) {
    for (let x = 0; x < CLOUD_RES; x++) {
      const i = y * CLOUD_RES + x;
      const h = cloudH[i];
      const hSun = cloudH[((y + cDz) & cMask) * CLOUD_RES + ((x + cDx) & cMask)];
      const hBack = cloudH[((y - cDz) & cMask) * CLOUD_RES + ((x - cDx) & cMask)];
      const sunGrad = Math.max(0, Math.min(1, 0.52 + (hBack - hSun) * 1.85 + h * 0.25));
      cloudRGBA[i * 4 + 0] = Math.round(h * 255);
      cloudRGBA[i * 4 + 1] = Math.round(sunGrad * 255);
      cloudRGBA[i * 4 + 2] = Math.round(Math.min(1, h * 1.35) * 255);
      cloudRGBA[i * 4 + 3] = 255;
    }
  }

  return { heights, codes, terrainRGBA, detailRGBA, mipLevels, cloudRGBA, CLOUD_RES };
}

// ============================================================================
// SHADERS: FIGHTER-JET 3D RAYMARCHED WORLD + MISTVALE HD-2D FUSION
// ============================================================================
// 建築/物件真 3D 的太陽陰影圖(白皮書 §5):從太陽方向正交投影一張深度圖,地形與網格都拿來判斷有沒有被擋到。
// 影子用的太陽仰角比打光的太陽高一點(30°):打光維持黃昏低角度,影子長度跟以前的立牌剪影影子差不多,不會一棟房子蓋掉半個村。
const SMAP_GLSL = `
uniform sampler2D uSmap;
uniform mat4 uSunMat;
uniform vec4 uSmapP;   // x = 1/size, y = 深度偏移, z = on(1/0)
float smapVis(vec3 wp) {
  if (uSmapP.z < 0.5) return 1.0;
  vec3 p = (uSunMat * vec4(wp, 1.0)).xyz;
  if (p.x <= 0.002 || p.x >= 0.998 || p.y <= 0.002 || p.y >= 0.998 || p.z >= 1.0) return 1.0;
  float t = uSmapP.x * 0.75, z = p.z - uSmapP.y, v = 0.0;
  v += (z > texture(uSmap, p.xy + vec2(-t, -t)).r) ? 0.0 : 0.25;
  v += (z > texture(uSmap, p.xy + vec2( t, -t)).r) ? 0.0 : 0.25;
  v += (z > texture(uSmap, p.xy + vec2(-t,  t)).r) ? 0.0 : 0.25;
  v += (z > texture(uSmap, p.xy + vec2( t,  t)).r) ? 0.0 : 0.25;
  return v;
}
`;

const QUAD_VS = `#version 300 es
out vec2 vUV;
void main() {
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUV = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const TERRAIN_FS = `#version 300 es
precision highp float;
precision highp sampler2DArray;

in vec2 vUV;
layout(location = 0) out vec4 fragColor;
layout(location = 1) out vec4 fragMeta;

uniform sampler2D uTerrainTex;
uniform sampler2D uDetailTex;
uniform sampler2D uMaxMipTex;
uniform sampler2D uCloudTex;
uniform sampler2D uGroundTex;
uniform sampler2D uVillageTex;
uniform sampler2DArray uCwTexA;
uniform sampler2DArray uCwTexH;

uniform float uDither;   // 1 = 舊的 Bayer 抖動(復古顆粒), 0 = 硬色階(預設)
uniform float uCW;       // 1 = Cinderwatch 線性 HDR＋程序材質凹凸模式
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamBack;
uniform vec2 uFullSize;
uniform vec2 uPrincipal;
uniform float uFocalPx;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec4 uGroundBox;   // (GX0, GY0, GW_logical, GH_logical)
uniform vec4 uVillageBox;  // (VBOX.x0, VBOX.y0, VBOX.w, VBOX.h)
uniform float uHasGround;
uniform float uHasVillage;
uniform int uPointCount;
uniform vec4 uPointPos[12]; // (wx, wy, wz, radius)
uniform vec3 uPointCol[12]; // RGB radiance
${SMAP_GLSL}

const float MAP_MIN_X = ${MAP_MIN_X.toFixed(4)};
const float MAP_MIN_Z = ${MAP_MIN_Z.toFixed(4)};
const float MAP_WORLD = ${MAP_WORLD.toFixed(4)};
const float TEXEL_WORLD = ${TEXEL_WORLD.toFixed(4)};
const float H_MIN = ${H_MIN.toFixed(4)};
const float H_MAX = ${H_MAX.toFixed(4)};
const float H_SPAN = ${H_SPAN.toFixed(4)};
const float MAX_VIEW_Z = ${MAX_VIEW_Z.toFixed(4)};
const float MAX_DIST = 640.0;
const float CLOUD_BOT = 24.0;
const float CLOUD_TOP = 38.0;

float bayer4x4(ivec2 p) {
  int x = p.x & 3;
  int y = p.y & 3;
  int idx = (y << 2) | x;
  const float b[16] = float[16](
     0.5/16.0,  8.5/16.0,  2.5/16.0, 10.5/16.0,
    12.5/16.0,  4.5/16.0, 14.5/16.0,  6.5/16.0,
     3.5/16.0, 11.5/16.0,  1.5/16.0,  9.5/16.0,
    15.5/16.0,  7.5/16.0, 13.5/16.0,  5.5/16.0
  );
  return uDither > 0.5 ? b[idx] : 0.5;
}

vec3 ditherStep2(vec3 a, vec3 b, float t, float bayer) {
  return (clamp(t, 0.0, 1.0) > bayer) ? b : a;
}

float causticPattern(vec2 p, float t) {
  vec2 q = p * 1.15;
  float a = sin(q.x * 2.3 + sin(q.y * 1.7 + t * 0.7) + t * 0.45);
  float b = sin(q.y * 2.1 + sin(q.x * 1.9 - t * 0.6) - t * 0.35);
  float v = abs(a + b) * 0.5;
  return pow(clamp(1.0 - v, 0.0, 1.0), 10.0);
}

// 天空/霧/遠景用:抖動關掉時改成連續漸層(硬色階在這些大面積區域會變成不明色塊與硬接縫);近景地形與建築仍用 ditherStep2 保持銳利
vec3 softMix(vec3 a, vec3 b, float t, float bayer) {
  t = clamp(t, 0.0, 1.0);
  return uDither > 0.5 ? ((t > bayer) ? b : a) : mix(a, b, t);
}

bool inHeightMap(vec2 xz) {
  return xz.x >= MAP_MIN_X && xz.x < MAP_MIN_X + MAP_WORLD &&
         xz.y >= MAP_MIN_Z && xz.y < MAP_MIN_Z + MAP_WORLD;
}

// Returns vec3(height, bakedShadow, codeByte)
vec3 sampleTerrain(vec2 xz) {
  if (!inHeightMap(xz)) return vec3(-9.5, 1.0, 0.0);
  vec2 tc = (xz - vec2(MAP_MIN_X, MAP_MIN_Z)) / TEXEL_WORLD - 0.5;
  ivec2 i0 = clamp(ivec2(floor(tc)), ivec2(0), ivec2(511));
  ivec2 i1 = clamp(i0 + 1, ivec2(0), ivec2(511));
  vec2 f = clamp(tc - vec2(i0), 0.0, 1.0);

  vec4 t00 = texelFetch(uTerrainTex, i0, 0);
  vec4 t10 = texelFetch(uTerrainTex, ivec2(i1.x, i0.y), 0);
  vec4 t01 = texelFetch(uTerrainTex, ivec2(i0.x, i1.y), 0);
  vec4 t11 = texelFetch(uTerrainTex, i1, 0);

  float h00 = H_MIN + ((t00.r * 255.0 * 256.0 + t00.g * 255.0) / 65535.0) * H_SPAN;
  float h10 = H_MIN + ((t10.r * 255.0 * 256.0 + t10.g * 255.0) / 65535.0) * H_SPAN;
  float h01 = H_MIN + ((t01.r * 255.0 * 256.0 + t01.g * 255.0) / 65535.0) * H_SPAN;
  float h11 = H_MIN + ((t11.r * 255.0 * 256.0 + t11.g * 255.0) / 65535.0) * H_SPAN;

  float h = mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
  float sh = mix(mix(t00.b, t10.b, f.x), mix(t01.b, t11.b, f.x), f.y);
  ivec2 nearIdx = clamp(ivec2(round(tc)), ivec2(0), ivec2(511));
  float code = floor(texelFetch(uTerrainTex, nearIdx, 0).a * 255.0 + 0.5);
  return vec3(h, sh, code);
}

vec3 computeNormal(vec2 xz, float eps) {
  float hx1 = sampleTerrain(xz + vec2(eps, 0.0)).x;
  float hx0 = sampleTerrain(xz - vec2(eps, 0.0)).x;
  float hz1 = sampleTerrain(xz + vec2(0.0, eps)).x;
  float hz0 = sampleTerrain(xz - vec2(0.0, eps)).x;
  return normalize(vec3(hx0 - hx1, 2.0 * eps, hz0 - hz1));
}

vec4 sampleCloud(vec2 xz) {
  vec2 uv = fract((xz + vec2(uTime * 0.75, -uTime * 0.35)) / 180.0);
  vec2 tc = uv * 256.0 - 0.5;
  ivec2 i0 = ivec2(floor(tc)) & 255;
  ivec2 i1 = (i0 + 1) & 255;
  vec2 f = fract(tc);
  vec4 c00 = texelFetch(uCloudTex, i0, 0);
  vec4 c10 = texelFetch(uCloudTex, ivec2(i1.x, i0.y), 0);
  vec4 c01 = texelFetch(uCloudTex, ivec2(i0.x, i1.y), 0);
  vec4 c11 = texelFetch(uCloudTex, i1, 0);
  return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
}

float cloudShadowAt(vec3 wp) {
  float dy = max(0.0, 46.0 - wp.y);
  vec2 proj = wp.xz + (uSunDir.xz / max(0.12, uSunDir.y)) * dy;
  return sampleCloud(proj).b > 0.42 ? 0.55 : 1.0;
}

vec3 evalSky(vec3 rd, float bayer) {
  const vec3 skyPal[7] = vec3[7](
    vec3(0.133, 0.125, 0.271),
    vec3(0.224, 0.180, 0.376),
    vec3(0.365, 0.255, 0.455),
    vec3(0.557, 0.353, 0.498),
    vec3(0.784, 0.486, 0.502),
    vec3(0.945, 0.671, 0.490),
    vec3(0.996, 0.855, 0.616)
  );
  vec2 hDir = length(rd.xz) > 1e-4 ? normalize(rd.xz) : vec2(1.0, 0.0);
  vec2 sDir = normalize(uSunDir.xz);
  float sunAzAlign = dot(hDir, sDir) * 0.5 + 0.5;

  float elev = clamp(rd.y, -0.05, 1.0);
  float hFactor = pow(1.0 - clamp(elev, 0.0, 1.0), 2.1);
  float maxBand = mix(4.15, 6.0, pow(sunAzAlign, 1.35));
  float tSky = clamp(hFactor * maxBand, 0.0, 5.999);
  int idx0 = int(floor(tSky));
  int idx1 = min(idx0 + 1, 6);
  vec3 col = softMix(skyPal[idx0], skyPal[idx1], fract(tSky), bayer);

  if (elev < 0.25 && sunAzAlign < 0.48) {
    float lavAmt = (1.0 - elev / 0.25) * (1.0 - sunAzAlign / 0.48) * 0.70;
    col = softMix(col, vec3(0.620, 0.514, 0.745), lavAmt, bayer);
  }

  vec3 skySun = normalize(vec3(uSunDir.x, 0.095, uSunDir.z));
  vec3 sunRight = normalize(cross(vec3(0.0, 1.0, 0.0), skySun));
  vec3 sunUp = cross(skySun, sunRight);
  vec2 sunPlane = vec2(dot(rd, sunRight), dot(rd, sunUp));
  float ang = atan(sunPlane.y, sunPlane.x);
  float sunDist = acos(clamp(dot(rd, skySun), -1.0, 1.0));

  float spoke1 = sin(ang * 17.0 + uTime * 0.08) * 0.5 + 0.5;
  float spoke2 = sin(ang * 29.0 - uTime * 0.05) * 0.5 + 0.5;
  float rayBeam = pow(spoke1 * 0.65 + spoke2 * 0.35, 3.8);
  float rayFalloff = smoothstep(0.76, 0.05, sunDist) * smoothstep(-0.04, 0.03, rd.y);
  float rayStrength = rayBeam * rayFalloff * 0.88;
  if (uDither > 0.5) {
    if (rayStrength > bayer * 0.55 + 0.08) {
      vec3 rayCol = (sunDist < 0.22) ? vec3(1.000, 0.914, 0.702) : vec3(0.984, 0.761, 0.537);
      col = ditherStep2(col, rayCol, min(1.0, rayStrength * 1.45), bayer);
    }
  } else if (rayStrength > 0.004) {
    // 連續的太陽光束:顏色與強度都平滑過渡,沒有硬邊
    vec3 rayCol = mix(vec3(0.984, 0.761, 0.537), vec3(1.000, 0.914, 0.702), smoothstep(0.30, 0.14, sunDist));
    col = mix(col, rayCol, min(1.0, rayStrength * 1.05));
  }
  if (sunDist < 0.17) {
    col = softMix(col, vec3(1.000, 0.871, 0.612), ((0.17 - sunDist) / 0.17) * 0.88, bayer);
  }
  if (sunDist < 0.076) {
    col = (sunDist < 0.054) ? vec3(1.000, 0.980, 0.867) : vec3(1.000, 0.890, 0.624);
  }
  return col;
}

vec3 evalMistColor(vec3 rd, float bayer) {
  vec2 hDir = length(rd.xz) > 1e-4 ? normalize(rd.xz) : vec2(1.0, 0.0);
  float align = dot(hDir, normalize(uSunDir.xz)) * 0.5 + 0.5;
  const vec3 mistPal[5] = vec3[5](
    vec3(0.588, 0.494, 0.733),
    vec3(0.702, 0.561, 0.737),
    vec3(0.843, 0.624, 0.647),
    vec3(0.957, 0.729, 0.537),
    vec3(1.000, 0.859, 0.596)
  );
  float t = clamp(pow(align, 1.25) * 4.0, 0.0, 3.999);
  int i0 = int(floor(t));
  int i1 = min(i0 + 1, 4);
  return softMix(mistPal[i0], mistPal[i1], fract(t), bayer);
}

vec3 applySteppedMist(vec3 baseCol, vec3 rd, float dist, float worldY, float bayer) {
  float heightAtten = clamp(1.0 - max(0.0, worldY) / 36.0, 0.30, 1.0);
  float startDist = 92.0;
  float d = max(0.0, dist - startDist);
  float rawMist = clamp((1.0 - exp(-d * 0.0052 * heightAtten)) * 1.06, 0.0, 1.0);
  float qMist = uDither > 0.5 ? floor(rawMist * 5.0 + bayer) / 5.0 : rawMist;   // 抖動關掉:連續霧(階梯霧會在遠景形成一圈圈硬邊)
  if (qMist <= 0.001) return baseCol;
  vec3 mistCol = evalMistColor(rd, bayer);
  return mix(baseCol, mistCol, qMist);
}

bool raymarchClouds(vec3 ro, vec3 rd, float maxT, float bayer, out float cloudT, out vec3 cloudCol) {
  if (rd.y <= 0.012) return false;
  float t0 = max(0.5, (CLOUD_BOT - ro.y) / rd.y);
  float t1 = min(maxT, (CLOUD_TOP - ro.y) / rd.y);
  if (t0 >= t1 || t0 > 820.0) return false;
  t1 = min(t1, t0 + 220.0);

  const int STEPS = 10;
  float dt = (t1 - t0) / float(STEPS);
  float t = t0 + dt * (bayer * 0.45);
  for (int i = 0; i < STEPS; i++) {
    if (t >= maxT) break;
    vec3 p = ro + rd * t;
    vec4 cf = sampleCloud(p.xz);
    float cov = cf.r;
    if (cov > 0.06) {
      float yBase = CLOUD_BOT + 1.5 + (1.0 - cov) * 2.0;
      float yTop = yBase + cov * 12.5;
      if (p.y >= yBase && p.y <= yTop) {
        cloudT = t;
        float hFrac = clamp((p.y - CLOUD_BOT) / (CLOUD_TOP - CLOUD_BOT), 0.0, 1.0);
        float lit = cf.g * 0.62 + hFrac * 0.50;
        const vec3 cPal[4] = vec3[4](
          vec3(0.345, 0.243, 0.431),
          vec3(0.678, 0.408, 0.502),
          vec3(0.980, 0.659, 0.529),
          vec3(1.000, 0.886, 0.706)
        );
        float ct = clamp(lit * 3.1 - 0.12, 0.0, 2.999);
        int ci0 = int(floor(ct)), ci1 = min(ci0 + 1, 3);
        cloudCol = softMix(cPal[ci0], cPal[ci1], fract(ct), bayer);
        cloudCol = applySteppedMist(cloudCol, rd, cloudT, p.y, bayer);
        return true;
      }
    }
    t += dt;
  }
  return false;
}

bool raymarchSurface(vec3 ro, vec3 rd, out float hitT, out bool hitWater) {
  float tMin = 0.25;
  float tMax = MAX_DIST;
  float topBound = H_MAX + 0.5;

  if (ro.y > topBound) {
    if (rd.y >= -1e-5) return false;
    tMin = max(tMin, (topBound - ro.y) / rd.y);
  }
  if (tMin >= tMax) return false;

  float tWaterPlane = (rd.y < -1e-5) ? (-ro.y / rd.y) : -1.0;

  // Intersect ray XZ with heightmap bounding box [MAP_MIN, MAP_MIN + MAP_WORLD]
  vec2 bMin = vec2(MAP_MIN_X, MAP_MIN_Z);
  vec2 bMax = bMin + vec2(MAP_WORLD);
  vec2 invRd = vec2(
    abs(rd.x) > 1e-6 ? 1.0 / rd.x : 1e8,
    abs(rd.z) > 1e-6 ? 1.0 / rd.z : 1e8
  );
  vec2 tA = (bMin - ro.xz) * invRd;
  vec2 tB = (bMax - ro.xz) * invRd;
  vec2 tNear2 = min(tA, tB);
  vec2 tFar2 = max(tA, tB);
  float boxEnter = max(tMin, max(tNear2.x, tNear2.y));
  float boxExit = min(tMax, min(tFar2.x, tFar2.y));

  if (boxEnter < boxExit) {
    float t = boxEnter, prevT = boxEnter;
    int lod = 5;
    for (int iter = 0; iter < 128; iter++) {
      if (t > boxExit) break;
      vec3 p = ro + rd * t;
      if (p.y > topBound && rd.y >= 0.0) break;

      float cellWorld = TEXEL_WORLD * float(1 << lod);
      vec2 rel = p.xz - bMin;
      vec2 cellF = floor(rel / cellWorld);
      int maxIdx = (512 >> lod) - 1;
      ivec2 tc = clamp(ivec2(cellF), ivec2(0), ivec2(maxIdx));

      float normMax = texelFetch(uMaxMipTex, tc, lod).r;
      float cellMaxH = H_MIN + normMax * H_SPAN;

      if (p.y <= cellMaxH) {
        if (lod > 0) { lod--; continue; }
        vec3 ts = sampleTerrain(p.xz);
        float surfH = max(0.0, ts.x);
        if (p.y <= surfH + 0.012) {
          float a = prevT, b = t;
          for (int r = 0; r < 5; r++) {
            float mid = 0.5 * (a + b);
            vec3 mp = ro + rd * mid;
            if (mp.y <= max(0.0, sampleTerrain(mp.xz).x)) b = mid; else a = mid;
          }
          hitT = 0.5 * (a + b);
          vec3 hp = ro + rd * hitT;
          vec3 fts = sampleTerrain(hp.xz);
          hitWater = (fts.x <= 0.025 && hp.y <= 0.08) || (fts.z > 8.5 && fts.z < 9.5);
          if (hitWater && fts.x <= 0.025 && tWaterPlane > 0.1 && tWaterPlane <= MAX_DIST) {
            hitT = tWaterPlane;
          }
          return true;
        }
        prevT = t;
        t += min(max(0.08, (p.y - surfH) * 0.55), TEXEL_WORLD * 0.65);
      } else {
        vec2 nextBound = bMin + (cellF + step(vec2(0.0), rd.xz)) * cellWorld;
        vec2 tExit2 = (nextBound - p.xz) * invRd;
        float tCell = min(max(0.0, tExit2.x), max(0.0, tExit2.y));
        float tPlane = (rd.y < -1e-5) ? ((cellMaxH - p.y) / rd.y) : 1e8;
        float dt = min(tCell + 0.02, tPlane);
        prevT = t;
        t += max(0.08, dt);
        if (tCell < tPlane && lod < 6) lod++;
      }
    }
  }

  // Infinite outer ocean plane beyond the 256x256 heightmap
  if (tWaterPlane > 0.2 && tWaterPlane <= MAX_DIST) {
    hitT = tWaterPlane;
    hitWater = true;
    return true;
  }
  return false;
}

vec3 sampleMistvaleAlbedo(vec2 xz, int code, float detA, float detB) {
  vec2 isoP = vec2((xz.x - xz.y) * 9.0, (xz.x + xz.y) * 4.5);
  // Village high-res stone/earth/grass texture
  if (uHasVillage > 0.5) {
    vec2 vuv = (isoP - uVillageBox.xy) / uVillageBox.zw;
    if (vuv.x >= 0.0 && vuv.x <= 1.0 && vuv.y >= 0.0 && vuv.y <= 1.0) {
      vec4 vt = texture(uVillageTex, vuv);
      if (vt.a > 0.5) return vt.rgb / max(0.001, vt.a);
    }
  }
  // Overworld baked pixel ground texture (pixel-world's 2D ground canvas: 7 biomes + beaches; no ring road since 2026-11-27)
  if (uHasGround > 0.5) {
    vec2 guv = (isoP - uGroundBox.xy) / uGroundBox.zw;
    if (guv.x >= 0.01 && guv.x <= 0.99 && guv.y >= 0.01 && guv.y <= 0.99) {
      return texture(uGroundTex, guv).rgb;
    }
  }
  // Procedural fallback / outer archipelago colors
  if (code == 7) return vec3(0.84, 0.88, 0.95);
  if (code == 6) return vec3(0.90, 0.70, 0.36);
  if (code == 8) return vec3(0.45, 0.41, 0.42);
  if (code == 10) return (detA > 0.48) ? vec3(0.32, 0.44, 0.38) : vec3(0.44, 0.40, 0.50);
  return (detB > 0.5) ? vec3(0.42, 0.62, 0.28) : vec3(0.36, 0.55, 0.25);
}

vec3 shadeLand(vec3 hp, vec3 rd, float hitT, float bayer, out float isCliff) {
  vec3 ts = sampleTerrain(hp.xz);
  float h = ts.x, bakedSh = ts.y;
  int code = int(ts.z + 0.5);
  vec3 N = computeNormal(hp.xz, max(0.38, hitT * 0.002));

  ivec2 dtc = ivec2(floor(mod(hp.xz - vec2(MAP_MIN_X, MAP_MIN_Z), MAP_WORLD) / TEXEL_WORLD)) & 511;
  vec4 det = texelFetch(uDetailTex, dtc, 0);

  vec3 baseCol = sampleMistvaleAlbedo(hp.xz, code, det.r, det.g);
  float shoreCaustic = (1.0 - smoothstep(0.08, 0.65, max(0.0, h))) * causticPattern(hp.xz, uTime);
  if (shoreCaustic > 0.001) baseCol = min(vec3(1.0), baseCol + vec3(0.22, 0.28, 0.18) * shoreCaustic * 0.55);

  // Chiseled 3D Cliff & Terrace Rock Strata on steep 3D slopes (N.y < 0.80)
  isCliff = 0.0;
  if (N.y < 0.81) {
    float cliffAmt = clamp((0.81 - N.y) / 0.24, 0.0, 1.0);
    float strata = fract(h * 0.85 + det.r * 0.22);
    vec3 rockA, rockB;
    if (code == 1) {
      // Carved village bastion masonry blocks
      float blockGrid = step(0.14, fract(hp.y * 1.45)) * step(0.08, fract((hp.x + hp.z) * 0.65 + floor(hp.y * 1.45) * 0.5));
      rockA = vec3(0.545, 0.506, 0.455);
      rockB = (blockGrid > 0.5) ? vec3(0.447, 0.408, 0.376) : vec3(0.325, 0.294, 0.286);
    } else if (code == 6) {
      // Red-gold desert sandstone strata
      rockA = vec3(0.796, 0.549, 0.345);
      rockB = vec3(0.627, 0.404, 0.278);
    } else if (code == 7) {
      // Glacial slate & ice cliff
      rockA = vec3(0.580, 0.655, 0.788);
      rockB = vec3(0.416, 0.478, 0.635);
    } else {
      // Fighter-jet purple-slate & warm iron rock strata
      rockA = vec3(0.533, 0.478, 0.576);
      rockB = vec3(0.396, 0.349, 0.467);
    }
    vec3 cliffCol = (strata > 0.52) ? rockA : rockB;
    baseCol = ditherStep2(baseCol, cliffCol, cliffAmt, bayer);
    if (cliffAmt > 0.55) isCliff = 1.0;
  }

  // High-altitude snowcaps on mountain & outer peaks
  float snowLine = (code == 7) ? 5.2 : 9.8 + (det.b - 0.5) * 2.2;
  if ((code == 8 || code == 7 || code == 10) && h > snowLine && N.y > 0.54) {
    float sn = clamp((h - snowLine) / 2.2, 0.0, 1.0);
    baseCol = ditherStep2(baseCol, vec3(0.976, 0.945, 0.918), sn, bayer);
  }

  // Stepped 3-tone directional sun lighting + baked heightfield shadows + 4x4 Bayer dithering
  float ndl = max(0.0, dot(N, uSunDir));
  float cSh = cloudShadowAt(hp);
  float shMask = min(bakedSh > 0.45 ? 1.0 : bakedSh * 1.65, cSh);
  // 3D 建築/樹木投在地上的影子(陰影圖,邊緣用 Bayer 抖動)
  float meshVis = smapVis(hp + N * 0.10);

  if (uCW > 0.5) {
    // Cinderwatch 線性 HDR 地形著色：程序化岩石／石砌／鵝卵石微紋理＋凹凸＋1/(d²+1.6) 柔和點光源
    vec3 linBase = pow(max(baseCol, vec3(0.0)), vec3(2.0));
    float nearMask = smoothstep(95.0, 26.0, hitT);
    if (isCliff > 0.5) {
      float layer = (code == 1) ? float(${L_MASON}) : float(${L_ROCK});
      vec2 cuv = vec2((hp.x + hp.z) * 0.36, hp.y * 0.42);
      vec4 cwA = texture(uCwTexA, vec3(cuv, layer));
      linBase *= mix(vec3(1.0), pow(max(cwA.rgb * 2.0, vec3(0.02)), vec3(1.4)), 0.78 * nearMask);
      float h0 = texture(uCwTexH, vec3(cuv, layer)).a;
      float hx = texture(uCwTexH, vec3(cuv + vec2(0.03, 0.0), layer)).a - h0;
      float hy = texture(uCwTexH, vec3(cuv + vec2(0.0, 0.03), layer)).a - h0;
      vec3 tang = normalize(cross(vec3(0.0, 1.0, 0.0), N + vec3(1e-4, 0.0, 0.0)));
      N = normalize(N - (tang * hx + vec3(0.0, 1.0, 0.0) * hy) * (0.42 * nearMask));
      ndl = max(0.0, dot(N, uSunDir));
    } else if (nearMask > 0.01) {
      float layer = (code == 1) ? float(${L_COBBLE}) : float(${L_DIRT});
      float sc = (code == 1) ? 0.46 : 0.32;
      float mixK = ((code == 1) ? 0.24 : 0.16) * nearMask;
      vec2 guv = hp.xz * sc;
      vec4 cwA = texture(uCwTexA, vec3(guv, layer));
      linBase *= mix(vec3(1.0), pow(max(cwA.rgb * 2.0, vec3(0.05)), vec3(1.25)), mixK);
      float h0 = texture(uCwTexH, vec3(guv, layer)).a;
      float hx = texture(uCwTexH, vec3(guv + vec2(0.03, 0.0), layer)).a - h0;
      float hz = texture(uCwTexH, vec3(guv + vec2(0.0, 0.03), layer)).a - h0;
      N = normalize(N - vec3(hx, 0.0, hz) * (mixK * 0.55));
      ndl = max(0.0, dot(N, uSunDir));
    }
    float cwVis = min(min(clamp(bakedSh * 1.15, 0.0, 1.0), cSh), mix(0.28, 1.0, meshVis));
    vec3 hemiAmb = mix(vec3(0.16, 0.15, 0.24), vec3(0.34, 0.36, 0.54), clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
    vec3 sunCol = vec3(1.22, 0.88, 0.54);
    vec3 col = linBase * (hemiAmb + sunCol * pow(ndl, 0.92) * cwVis);
    // 柔和平滑點光源 1/(d² + 1.6)
    for (int i = 0; i < 12; i++) {
      if (i >= uPointCount) break;
      vec3 toL = uPointPos[i].xyz - hp;
      float rad = max(uPointPos[i].w, 1.0);
      float d2 = dot(toL, toL);
      float maxD2 = rad * rad * 2.1;
      if (d2 < maxD2) {
        float dL = sqrt(d2);
        float win = clamp(1.0 - d2 / maxD2, 0.0, 1.0);
        float att = (win * win * 4.4) / (d2 + 1.6);
        float ndlP = max(0.24, dot(N, toL / max(0.01, dL)));
        vec3 lc = pow(max(uPointCol[i], vec3(0.0)), vec3(1.6));
        col += (linBase * 0.92 + vec3(0.05)) * lc * (att * ndlP);
      }
    }
    // 遠景黃昏霧（線性空間）
    float heightAtten = clamp(1.0 - max(0.0, hp.y) / 36.0, 0.30, 1.0);
    float dm = max(0.0, hitT - 92.0);
    float rawMist = clamp((1.0 - exp(-dm * 0.0052 * heightAtten)) * 1.06, 0.0, 1.0);
    if (rawMist > 0.001) {
      vec3 mistLin = pow(max(evalMistColor(rd, bayer), vec3(0.0)), vec3(2.2));
      col = mix(col, mistLin, rawMist);
    }
    return col;
  }

  if (meshVis < 0.99) shMask = min(shMask, (meshVis > bayer * 0.9 + 0.05) ? 1.0 : 0.30);

  // Preserve readability on flat village plaza while giving 3D hills/cliffs rich contrast
  vec3 shCol = baseCol * vec3(0.56, 0.53, 0.72);
  vec3 warmLit = min(vec3(1.0), baseCol * vec3(1.12, 1.05, 0.95));

  vec3 col;
  if (shMask < 0.46 || ndl < 0.14) {
    col = shCol;
  } else {
    float shadeT = clamp((ndl - 0.14) / 0.62, 0.0, 1.0) * shMask;
    float stepVal = floor(shadeT * 2.0 + bayer * 0.75) / 2.0;
    if (stepVal < 0.25) col = mix(shCol, baseCol, 0.58);
    else if (stepVal < 0.75) col = baseCol;
    else col = warmLit;
  }

  // Octopath-style 3D Warm Lantern / Furnace / Sanctuary Crystal Point-Light Pools (Bayer-stepped!)
  for (int i = 0; i < 12; i++) {
    if (i >= uPointCount) break;
    vec3 toL = uPointPos[i].xyz - hp;
    float rad = uPointPos[i].w;
    float d2 = dot(toL, toL);
    if (d2 < rad * rad) {
      float dL = sqrt(d2);
      float att = pow(1.0 - dL / rad, 1.55);
      float ndlP = max(0.30, dot(N, toL / max(0.01, dL)));
      float qGlow = floor(att * ndlP * 3.2 + bayer * 0.85) / 3.0;
      if (qGlow > 0.01) {
        col = min(vec3(1.0), col + baseCol * uPointCol[i] * qGlow * 0.82 + uPointCol[i] * qGlow * 0.16);
      }
    }
  }

  return applySteppedMist(col, rd, hitT, hp.y, bayer);
}

vec3 shadeWater(vec3 hp, vec3 rd, float hitT, float bayer) {
  vec3 ts = sampleTerrain(hp.xz);
  float depth = (ts.z > 8.5 && ts.z < 9.5) ? max(0.45, 2.55 - ts.x) : max(0.1, -ts.x);
  bool inSun = (ts.y > 0.45 && cloudShadowAt(hp) > 0.6);

  const vec3 wLit[5] = vec3[5](
    vec3(0.427, 0.847, 0.808),
    vec3(0.212, 0.651, 0.698),
    vec3(0.145, 0.467, 0.616),
    vec3(0.125, 0.306, 0.518),
    vec3(0.102, 0.192, 0.380)
  );
  const vec3 wShad[5] = vec3[5](
    vec3(0.255, 0.451, 0.561),
    vec3(0.180, 0.349, 0.498),
    vec3(0.145, 0.259, 0.439),
    vec3(0.125, 0.188, 0.376),
    vec3(0.102, 0.137, 0.302)
  );

  float dBand;
  if (depth < 0.8) dBand = depth / 0.8;
  else if (depth < 2.4) dBand = 1.0 + (depth - 0.8) / 1.6;
  else if (depth < 5.2) dBand = 2.0 + (depth - 2.4) / 2.8;
  else if (depth < 8.8) dBand = 3.0 + (depth - 5.2) / 3.6;
  else dBand = min(3.999, 3.35 + (depth - 8.8) / 6.0);

  int wi0 = int(floor(dBand)), wi1 = min(wi0 + 1, 4);
  vec3 col = inSun
    ? softMix(wLit[wi0], wLit[wi1], fract(dBand), bayer)
    : softMix(wShad[wi0], wShad[wi1], fract(dBand), bayer);

  float shallowCaustic = (1.0 - smoothstep(0.4, 2.8, depth)) * causticPattern(hp.xz * 1.4, uTime);
  if (shallowCaustic > 0.001) col += vec3(0.18, 0.26, 0.22) * shallowCaustic * 0.65;

  vec2 wp = floor(hp.xz * 3.0) / 3.0;
  float w1 = sin(wp.x * 1.35 + wp.y * 0.82 + uTime * 2.1);
  float w2 = sin(wp.x * -0.95 + wp.y * 1.55 - uTime * 1.65);
  vec3 wNorm = normalize(vec3((w1 + w2 * 0.7) * 0.05, 1.0, (w2 - w1 * 0.5) * 0.05));

  // Low-angle sky reflection（抖動關掉時改成連續漸變，避免遠海出現一條水平色塊接縫）
  float fresnel = pow(1.0 - clamp(abs(rd.y), 0.0, 1.0), 3.4);
  if (fresnel > 0.12) {
    vec3 reflDir = reflect(rd, wNorm);
    reflDir.y = abs(reflDir.y) + 0.02;
    vec3 reflCol = evalSky(normalize(reflDir), bayer);
    if (!inSun) reflCol *= vec3(0.68, 0.62, 0.80);
    float reflRaw = clamp(fresnel * 0.80, 0.0, 1.0);
    float reflStep = uDither > 0.5 ? floor(reflRaw * 3.0 + bayer) / 3.0 : reflRaw * smoothstep(0.12, 0.24, fresnel);
    col = mix(col, reflCol, reflStep);
  }

  // Dynamic shoreline foam
  if (depth < 1.35 && inHeightMap(hp.xz)) {
    ivec2 dtc = ivec2(floor((hp.xz - vec2(MAP_MIN_X, MAP_MIN_Z)) / TEXEL_WORLD)) & 511;
    float jitter = texelFetch(uDetailTex, dtc, 0).a;
    float waveLap = sin(depth * 9.5 - uTime * 2.7 + jitter * 2.4);
    float shoreProx = 1.0 - depth / 1.35;
    if (depth < 0.26 || (waveLap > 0.48 - shoreProx * 0.36 && shoreProx > 0.16)) {
      col = inSun ? vec3(0.961, 0.941, 0.910) : vec3(0.682, 0.667, 0.804);
    }
  }

  float hdrGlint = 0.0;
  // Sun glitter path & transient white sparkles
  if (inSun && hitT < 420.0) {
    vec3 refl = reflect(rd, wNorm);
    float spec = max(0.0, dot(normalize(refl), uSunDir));
    if (spec > 0.968) {
      col = (spec > 0.991) ? vec3(1.000, 0.973, 0.867) : vec3(1.000, 0.808, 0.498);
      hdrGlint = (spec > 0.991) ? 1.65 : 1.25;
    } else if (uCW < 0.5 || hitT < 135.0) {
      // Cinderwatch 模式只保留中近距水面星點，避免極遠散景區單像素極亮點拉成離散圓圈
      vec2 cell = floor(hp.xz * 2.1);
      float h1 = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
      float h2 = fract(sin(dot(cell, vec2(269.5, 183.3)) + floor(uTime * 5.0) * 1.73) * 24634.6345);
      vec2 camToP = length(hp.xz - uCamPos.xz) > 1e-3 ? normalize(hp.xz - uCamPos.xz) : vec2(0.0, 1.0);
      float sunRoad = pow(max(0.0, dot(camToP, normalize(uSunDir.xz))), 3.0);
      float thresh = 0.991 - sunRoad * 0.048;
      if (h1 > 0.56 && h2 > thresh) {
        float sf = uCW > 0.5 ? smoothstep(135.0, 75.0, hitT) : 1.0;
        vec3 spCol = (h2 > thresh + 0.004) ? vec3(1.0, 1.0, 1.0) : vec3(1.0, 0.86, 0.58);
        col = mix(col, spCol, sf);
        hdrGlint = 1.0 + sf * ((h2 > thresh + 0.004) ? 0.35 : 0.20);
      }
    }
  }

  if (uCW > 0.5) {
    vec3 wLin = pow(max(col, vec3(0.0)), vec3(2.2));
    if (hdrGlint > 0.0) wLin *= hdrGlint;
    // 水面吃點光源倒影（村莊池塘與沿岸）
    for (int i = 0; i < 12; i++) {
      if (i >= uPointCount) break;
      vec3 toL = uPointPos[i].xyz - hp;
      float rad = max(uPointPos[i].w, 1.0);
      float d2 = dot(toL, toL);
      if (d2 < rad * rad * 2.2) {
        vec3 H = normalize(normalize(toL) - rd);
        float sp = pow(max(0.0, dot(wNorm, H)), 28.0);
        wLin += pow(max(uPointCol[i], vec3(0.0)), vec3(1.6)) * ((1.2 + 5.0 * sp) / (d2 + 2.0));
      }
    }
    float dm = max(0.0, hitT - 92.0);
    float rawMist = clamp((1.0 - exp(-dm * 0.0052)) * 1.06, 0.0, 1.0);
    if (rawMist > 0.001) wLin = mix(wLin, pow(max(evalMistColor(rd, bayer), vec3(0.0)), vec3(2.2)), rawMist);
    return wLin;
  }

  return applySteppedMist(col, rd, hitT, 0.0, bayer);
}

void main() {
  ivec2 pix = ivec2(gl_FragCoord.xy);
  float bayer = bayer4x4(pix);

  // Map low-res FBO pixel center to exact CSS screen pixel (px, py) with top-left origin
  vec2 cssPos = vec2(vUV.x * uFullSize.x, (1.0 - vUV.y) * uFullSize.y);
  float ndcX = (cssPos.x - uPrincipal.x) / uFocalPx;
  float ndcY = (uPrincipal.y - cssPos.y) / uFocalPx;
  vec3 rd = normalize(-uCamBack + uCamRight * ndcX + uCamUp * ndcY);

  float hitT = MAX_DIST;
  bool hitWater = false;
  bool hitSurf = raymarchSurface(uCamPos, rd, hitT, hitWater);

  float cloudT = 920.0;
  vec3 cloudCol = vec3(0.0);
  bool hitCloud = raymarchClouds(uCamPos, rd, hitSurf ? hitT : 920.0, bayer, cloudT, cloudCol);

  vec3 col;
  float viewZ = MAX_VIEW_Z;
  float matClass = 0.0; // 0 = sky, 0.25 = water, 0.60 = land, 0.95 = cliff
  float hBand = 0.0;

  if (hitCloud && (!hitSurf || cloudT < hitT)) {
    col = uCW > 0.5 ? pow(max(cloudCol, vec3(0.0)), vec3(2.2)) : cloudCol;
    viewZ = min(MAX_VIEW_Z, cloudT * dot(rd, -uCamBack));
    matClass = 0.0;
  } else if (hitSurf) {
    vec3 hp = uCamPos + rd * hitT;
    viewZ = min(MAX_VIEW_Z, hitT * dot(rd, -uCamBack));
    if (hitWater) {
      col = shadeWater(hp, rd, hitT, bayer);
      matClass = 0.25;
      hBand = 0.0;
    } else {
      float isCliff = 0.0;
      col = shadeLand(hp, rd, hitT, bayer, isCliff);
      matClass = isCliff > 0.5 ? 0.95 : 0.60;
      hBand = clamp((hp.y - H_MIN) / H_SPAN, 0.0, 1.0);
    }
  } else {
    col = evalSky(rd, bayer);
    if (uCW > 0.5) {
      vec3 skySun = normalize(vec3(uSunDir.x, 0.095, uSunDir.z));
      float sunDist = acos(clamp(dot(rd, skySun), -1.0, 1.0));
      col = pow(max(col, vec3(0.0)), vec3(2.2));
      if (sunDist < 0.085) col *= mix(1.0, 2.6, smoothstep(0.085, 0.042, sunDist));
    }
    matClass = 0.0;
  }

  float normZ = clamp(viewZ / MAX_VIEW_Z, 0.0, 1.0);
  float u16 = floor(normZ * 65535.0 + 0.5);
  float zHi = floor(u16 / 256.0) / 255.0;
  float zLo = mod(u16, 256.0) / 255.0;

  fragColor = vec4(col, 1.0);
  fragMeta = vec4(zHi, zLo, matClass, hBand);
  gl_FragDepth = normZ;   // 跟 3D 網格共用深度緩衝:網格與地形互相正確遮擋
}`;

// Blit Pass into Composite MRT: NEAREST upscale + Fighter-Jet 1px Depth-Crease Cliff Inking + 16-bit Depth Forward
const BLIT_FS = `#version 300 es
precision highp float;
in vec2 vUV;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDepth;

uniform sampler2D uSceneColor;
uniform sampler2D uSceneMeta;
uniform vec2 uSceneTexel;
uniform float uInkScale; // 1.0 = 原版 HD-2D 描邊，0.28 = Cinderwatch 柔和建築勾線（線性空間）

float unpackZ(vec4 m) {
  return (m.r * 255.0 * 256.0 + m.g * 255.0) / 65535.0 * ${MAX_VIEW_Z.toFixed(4)};
}

bool isMesh(vec4 m) { return m.b > 0.40 && m.b < 0.50; }   // 3D 網格(建築/物件)的材質類別 = 0.45

void main() {
  vec3 col = texture(uSceneColor, vUV).rgb;
  vec4 mC = texture(uSceneMeta, vUV);
  float zC = unpackZ(mC);
  vec4 mL = texture(uSceneMeta, vUV - vec2(uSceneTexel.x, 0.0));
  vec4 mR = texture(uSceneMeta, vUV + vec2(uSceneTexel.x, 0.0));
  vec4 mU = texture(uSceneMeta, vUV + vec2(0.0, uSceneTexel.y));
  vec4 mD = texture(uSceneMeta, vUV - vec2(0.0, uSceneTexel.y));
  vec3 inkCol = uInkScale < 0.8 ? vec3(0.014, 0.008, 0.016) : vec3(0.137, 0.094, 0.133);

  if (isMesh(mC)) {
    // 白皮書 §5:網格內部的 1px 分件線(部件位元組不同)與深度摺線,只看右、上兩個鄰居,線才不會變 2px
    float ct = max(0.9, zC * 0.02);
    bool seam = (isMesh(mR) && (abs(mR.a - mC.a) > 0.002 || abs(unpackZ(mR) - zC) > ct)) ||
                (isMesh(mU) && (abs(mU.a - mC.a) > 0.002 || abs(unpackZ(mU) - zC) > ct));
    if (seam) col = mix(col, inkCol, 0.5 * uInkScale);
  } else {
    // 網格外圍 1px 深色輪廓:畫在「後面那一格」(地形/天空/較遠的東西),不吃掉細小的物件
    float th = max(0.9, zC * 0.025);
    bool rim = (isMesh(mL) && zC - unpackZ(mL) > th) || (isMesh(mR) && zC - unpackZ(mR) > th) ||
               (isMesh(mU) && zC - unpackZ(mU) > th) || (isMesh(mD) && zC - unpackZ(mD) > th);
    if (rim) {
      col = mix(col, inkCol, 0.88 * uInkScale);
    } else if (mC.b > 0.1) {
      // 1px dark silhouette & cliff-ridge crease inking (from VESPER WING BLIT_FRAG)
      float maxJump = max(
        max(unpackZ(mL) - zC, unpackZ(mR) - zC),
        max(unpackZ(mU) - zC, unpackZ(mD) - zC)
      );
      bool skyEdge = (mL.b < 0.05 || mR.b < 0.05 || mU.b < 0.05 || mD.b < 0.05);
      float thresh = max(1.8, zC * 0.055);
      if (skyEdge || maxJump > thresh) {
        col *= mix(vec3(1.0), vec3(0.46, 0.40, 0.54), uInkScale);
      } else if (mC.b > 0.85 && maxJump > thresh * 0.45) {
        col *= mix(vec3(1.0), vec3(0.74, 0.70, 0.80), uInkScale);
      }
    }
  }

  outColor = vec4(col, 1.0);
  outDepth = vec4(mC.r, mC.g, 0.0, 1.0);
}`;

// Final Octopath-style post pass: FXAA + focus-region DoF + restrained bloom + fixed grade.
// Unreal's 900/2000/3500 cm recipe is scaled around camDist; see octopath-render.js.
const POST_FS = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 outColor;

uniform sampler2D uCompColor;
uniform sampler2D uCompDepth;
uniform vec2 uInvRes;
uniform float uFocusZ;
uniform float uDpr;
uniform float uPitch;
uniform float uPostFx;
uniform float uDof;      // 景深強度(0 關 ~ 1.25),同時縮放散景半徑與光暈
uniform vec2 uSunCorner; // screen UV corner where warm sun shafts enter
uniform float uOctopath;
uniform float uOctoStrength;
uniform vec3 uOctoTint;
uniform vec4 uDofRecipe;   // focus region / near transition / far transition / scale ratios
uniform float uDofFarMul;
uniform vec3 uShadowTint;
uniform vec3 uMidTint;
uniform vec3 uHighTint;
uniform float uColorGain;
uniform float uColorGamma;
uniform float uColorSat;
uniform float uVignette;
uniform float uFringe;
uniform float uBloomGain;
uniform float uBloomThreshold;
uniform float uBokehScale;

float unpackZ(vec4 d) {
  return (d.r * 255.0 * 256.0 + d.g * 255.0) / 65535.0 * ${MAX_VIEW_Z.toFixed(4)};
}

float calcCoC(vec4 d, vec2 uv) {
  if (d.b > 0.5) return 0.0; // 2D UI overlay (HP bars, rings): always 100% sharp!
  float z = unpackZ(d);
  float focusRegion = uFocusZ * uDofRecipe.x;
  float nearSpan = uFocusZ * uDofRecipe.y;
  float farSpan = uFocusZ * uDofRecipe.z;
  float nearCoc = clamp((uFocusZ - focusRegion * 0.5 - z) / max(1.0, nearSpan), 0.0, 1.0);
  float farCoc = clamp((z - uFocusZ - focusRegion * 0.5) / max(1.0, farSpan), 0.0, 1.0) * uDofFarMul;
  float edgeTilt = max(
    smoothstep(0.89, 1.00, uv.y) * 0.34,
    smoothstep(0.08, 0.00, uv.y) * 0.28
  ) * smoothstep(0.18, 0.48, uPitch);
  return clamp(max(max(nearCoc, farCoc), edgeTilt), 0.0, 1.0)
       * uDofRecipe.w * uDof;
}

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

bool isSpriteDepth(vec4 d) { return d.b > 0.10 && d.b < 0.40; }

float spriteOutline(vec2 uv, vec4 dC) {
  if (uOctopath < 0.5) return 0.0;
  bool center = isSpriteDepth(dC);
  vec4 l = texture(uCompDepth, clamp(uv - vec2(uInvRes.x, 0.0), vec2(0.001), vec2(0.999)));
  vec4 r = texture(uCompDepth, clamp(uv + vec2(uInvRes.x, 0.0), vec2(0.001), vec2(0.999)));
  vec4 u = texture(uCompDepth, clamp(uv + vec2(0.0, uInvRes.y), vec2(0.001), vec2(0.999)));
  vec4 d = texture(uCompDepth, clamp(uv - vec2(0.0, uInvRes.y), vec2(0.001), vec2(0.999)));
  float neighbors = float(isSpriteDepth(l)) + float(isSpriteDepth(r)) + float(isSpriteDepth(u)) + float(isSpriteDepth(d));
  if (!center && neighbors > 0.5) return 0.82;
  if (center && neighbors < 3.5) return 0.30;
  return 0.0;
}

vec3 fxaaColor(vec2 uv) {
  vec3 c = texture(uCompColor, uv).rgb;
  if (uOctopath < 0.5 || uOctoStrength < 0.01) return c;
  vec2 px = uInvRes;
  float lc = luma(c);
  float ln = luma(texture(uCompColor, uv + vec2(0.0, px.y)).rgb);
  float ls = luma(texture(uCompColor, uv - vec2(0.0, px.y)).rgb);
  float le = luma(texture(uCompColor, uv + vec2(px.x, 0.0)).rgb);
  float lw = luma(texture(uCompColor, uv - vec2(px.x, 0.0)).rgb);
  float lmin = min(lc, min(min(ln, ls), min(le, lw)));
  float lmax = max(lc, max(max(ln, ls), max(le, lw)));
  float span = lmax - lmin;
  if (span < max(0.0312, lmax * 0.125)) return c;
  vec2 dir = vec2(-((lw + ls) - (le + ln)), (lw + ln) - (le + ls));
  float dl = max(abs(dir.x), abs(dir.y));
  if (dl < 1e-5) return c;
  dir = normalize(dir) * px;
  vec3 a = 0.5 * (texture(uCompColor, clamp(uv + dir * 1.5, vec2(0.001), vec2(0.999))).rgb
                 + texture(uCompColor, clamp(uv - dir * 1.5, vec2(0.001), vec2(0.999))).rgb);
  return mix(c, a, 0.75 * uOctoStrength);
}

void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec3 baseCol = fxaaColor(vUV);
  if (uPostFx < 0.5) {
    vec2 dv = vUV - 0.5;
    float vg0 = clamp(1.0 - dot(dv, dv) * 0.38, 0.78, 1.0);
    outColor = vec4(baseCol * mix(vec3(0.86, 0.80, 0.90), vec3(1.0), vg0), 1.0);
    return;
  }

  vec4 dC = texelFetch(uCompDepth, ip, 0);
  if (uFringe > 0.001 && dC.b < 0.5) {
    vec2 off = (vUV - 0.5) * uFringe * 0.003;
    baseCol.r = texture(uCompColor, clamp(vUV + off, vec2(0.001), vec2(0.999))).r;
    baseCol.b = texture(uCompColor, clamp(vUV - off, vec2(0.001), vec2(0.999))).b;
  }
  float zC = unpackZ(dC);
  float coc = calcCoC(dC, vUV);

  vec3 col = baseCol;
  if (coc > 0.025) {
    // 12-tap Golden-Angle Vogel Disc Depth-Aware Bokeh
    float maxRad = coc * 4.4 * uDpr * uBokehScale;
    vec3 acc = baseCol * 1.35;
    float wSum = 1.35;
    const vec2 dirs[12] = vec2[12](
      vec2( 0.2887,  0.0000), vec2(-0.3015,  0.2756), vec2( 0.0563, -0.4968),
      vec2( 0.4408,  0.3712), vec2(-0.6295, -0.0725), vec2( 0.4534, -0.5318),
      vec2( 0.0672,  0.7521), vec2(-0.6693,  0.4618), vec2( 0.8421, -0.1942),
      vec2(-0.3211, -0.8562), vec2(-0.7945, -0.5410), vec2( 0.7618,  0.6478)
    );
    for (int i = 0; i < 12; i++) {
      vec2 sUV = clamp(vUV + dirs[i] * maxRad * uInvRes, vec2(0.001), vec2(0.999));
      vec4 dS = texture(uCompDepth, sUV);
      float cocS = calcCoC(dS, sUV);
      float zS = unpackZ(dS);
      // Reject sharp foreground sprites from bleeding into blurred background
      float fgLeak = (zS + 2.0 < zC && cocS < coc * 0.45) ? 0.12 : 1.0;
      float w = (0.45 + 0.55 * max(coc, cocS)) * fgLeak;
      vec3 cS = texture(uCompColor, sUV).rgb;
      // Boost bright bokeh highlights slightly (classic Octopath specular orb feel!)
      float lumS = dot(cS, vec3(0.299, 0.587, 0.114));
      w *= 1.0 + smoothstep(0.72, 0.98, lumS) * 0.65;
      acc += cS * w;
      wSum += w;
    }
    col = acc / wSum;
  }

  // One-pixel dark silhouette around world-space sprites; UI depth (b=1) is excluded.
  float outline = spriteOutline(vUV, dC);
  if (outline > 0.001) col = mix(col, vec3(0.07, 0.055, 0.09), outline);

  // Warm Golden Sunlight & Crystal Highlights Bloom (2-ring 8-tap wide soft glow)
  if (dC.b < 0.5) {
    vec3 bloom = vec3(0.0);
    const vec2 bOff[8] = vec2[8](
      vec2( 1.0,  0.0), vec2(-1.0,  0.0), vec2( 0.0,  1.0), vec2( 0.0, -1.0),
      vec2( 0.707,  0.707), vec2(-0.707,  0.707), vec2( 0.707, -0.707), vec2(-0.707, -0.707)
    );
    vec2 r1 = 6.5 * uDpr * uInvRes;
    vec2 r2 = 15.0 * uDpr * uInvRes;
    for (int i = 0; i < 8; i++) {
      vec3 c1 = texture(uCompColor, clamp(vUV + bOff[i] * r1, vec2(0.001), vec2(0.999))).rgb;
      vec3 c2 = texture(uCompColor, clamp(vUV + bOff[i] * r2, vec2(0.001), vec2(0.999))).rgb;
      float l1 = max(max(c1.r, c1.g), c1.b);
      float l2 = max(max(c2.r, c2.g), c2.b);
      bloom += c1 * smoothstep(uBloomThreshold, 1.04, l1) * 0.085;
      bloom += c2 * smoothstep(uBloomThreshold, 1.06, l2) * 0.055;
    }
    col = min(vec3(1.0), col + bloom * vec3(1.06, 0.90, 0.68) * uBloomGain * uOctoStrength);
  }

  // Subtle Diagonal Golden Sunset Shaft Wash from sun corner + Cinematic Vignette
  float sunCornerDist = length((vUV - uSunCorner) * vec2(1.0, 0.85));
  float sunVeil = pow(clamp(1.0 - sunCornerDist * 0.92, 0.0, 1.0), 2.4) * 0.02;
  col = min(vec3(1.0), col + vec3(1.0, 0.78, 0.46) * sunVeil);

  col *= uColorGain;
  float gradeLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float shadowMask = 1.0 - smoothstep(0.08, 0.50, gradeLuma);
  float midMask = smoothstep(0.08, 0.50, gradeLuma) * (1.0 - smoothstep(0.50, 0.90, gradeLuma));
  float highMask = smoothstep(0.50, 0.90, gradeLuma);
  col *= mix(vec3(1.0), uShadowTint, shadowMask * 0.55);
  col *= mix(vec3(1.0), uMidTint, midMask * 0.45);
  col *= mix(vec3(1.0), uHighTint, highMask * 0.40);
  col *= uOctoTint;
  float gray = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(gray), col, uColorSat);
  col = pow(max(col, vec3(0.0)), vec3(uColorGamma));

  vec2 d = vUV - 0.5;
  float vig = clamp(1.0 - dot(d, d) * uVignette, 0.55, 1.0);
  col *= mix(vec3(0.82, 0.78, 0.90), vec3(1.0), vig);

  outColor = vec4(col, 1.0);
}`;

// World-Space 3D Projected Sprite Silhouette Shadow Shader
// Each instance supplies 4 world-space 3D corners on the terrain + sprite UV!
const SHADOW3D_VS = `#version 300 es
layout(location = 0) in vec3 aP0;
layout(location = 1) in vec3 aP1;
layout(location = 2) in vec3 aP2;
layout(location = 3) in vec3 aP3;
layout(location = 4) in vec4 aUV;
layout(location = 5) in vec2 aMeta; // x = texSlot, y = alphaWeight

uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamBack;
uniform vec2 uFullSize;
uniform vec2 uPrincipal;
uniform float uFocalPx;
uniform float uDpr;

out vec2 vUV;
out float vFade;
out float vViewZ;
flat out int vSlot;

void main() {
  int vid = gl_VertexID; // 0:(0,0) top-left, 1:(1,0) top-right, 2:(0,1) bot-left, 3:(1,1) bot-right
  vec2 q = vec2(float(vid & 1), float(vid >> 1));
  vec3 wp = (vid == 0) ? aP0 : (vid == 1) ? aP1 : (vid == 2) ? aP2 : aP3;

  vec3 d = wp - uCamPos;
  float vx = dot(d, uCamRight);
  float vy = dot(d, uCamUp);
  float vz = max(0.25, -dot(d, uCamBack));

  float sx = (uPrincipal.x + (vx / vz) * uFocalPx) * uDpr;
  float sy = (uPrincipal.y - (vy / vz) * uFocalPx) * uDpr;
  vec2 devSize = uFullSize * uDpr;

  gl_Position = vec4(sx / devSize.x * 2.0 - 1.0, 1.0 - sy / devSize.y * 2.0, 0.0, 1.0);
  vUV = mix(aUV.xy, aUV.zw, q);
  vFade = aMeta.y * mix(0.32, 1.0, q.y); // softer near crown/roof tip, crisp at feet
  vViewZ = vz;
  vSlot = int(aMeta.x + 0.5);
}`;

const SHADOW3D_FS = n => `#version 300 es
precision highp float;
uniform sampler2D uT[${n}];
uniform sampler2D uSceneMeta;
uniform vec2 uDevSize;

in vec2 vUV;
in float vFade;
in float vViewZ;
flat in int vSlot;
out vec4 outColor;

vec4 tx(int i, vec2 uv) {
  switch (i) {
    ${Array.from({ length: n }, (_, i) => `case ${i}: return texture(uT[${i}], uv);`).join('\n    ')}
  }
  return vec4(0.0);
}

void main() {
  vec4 t = tx(vSlot, vUV);
  if (t.a < 0.16) discard;
  vec2 suv = gl_FragCoord.xy / uDevSize;
  vec4 m = texture(uSceneMeta, suv);
  if (m.b < 0.05) discard; // never cast ground shadow onto sky
  float terrainZ = (m.r * 255.0 * 256.0 + m.g * 255.0) / 65535.0 * ${MAX_VIEW_Z.toFixed(4)};
  if (vViewZ > terrainZ + 1.35) discard; // occluded by foreground 3D ridge
  float a = clamp(vFade, 0.0, 1.0);
  outColor = vec4(0.133 * a, 0.102 * a, 0.227 * a, a);
}`;

// Upright 2D Pixel-Art Billboard & Overlay Batch Shader (with 3D Terrain Depth Occlusion & Horizon Mist!)
const SPRITE_VS = `#version 300 es
layout(location = 0) in vec4 aM;
layout(location = 1) in vec4 aT;
layout(location = 2) in vec4 aUV;
layout(location = 3) in vec4 aC;
layout(location = 4) in vec4 aF;
layout(location = 5) in vec4 aD; // x = viewZ, y = depthTol, z = isWorld (1=3D depth-tested, 0=2D overlay), w = mistFactor

uniform vec2 uView;
uniform vec2 uSubNdc; // Cinderwatch 像素網格對齊偏移（NDC）
out vec2 vUV;
out vec4 vC;
out vec4 vF;
out vec4 vD;
flat out int vU;

void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  if (aT.z > 0.5 && q.x > 0.5 && q.y > 0.5) q.x = 0.0;
  vec2 p = aT.xy + aM.xy * q.x + aM.zw * q.y;
  vec2 ndc = vec2(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0);
  if (aD.z > 0.5) ndc += uSubNdc;
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUV = mix(aUV.xy, aUV.zw, q);
  vC = aC;
  vF = aF;
  vD = aD;
  vU = int(aT.w + 0.5);
}`;

const SPRITE_FS = n => `#version 300 es
precision highp float;
uniform sampler2D uT[${n}];
uniform sampler2D uSceneMeta;
uniform vec2 uView;
uniform vec2 uFragView;
uniform vec3 uMistTint;
uniform float uDither;
uniform float uCW;
uniform float uOctopath;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamBack;
uniform vec2 uFullSize;
uniform vec2 uPrincipal;
uniform float uFocalPx;
uniform vec3 uSunDir;
uniform int uPointCount;
uniform vec4 uPointPos[12];
uniform vec3 uPointCol[12];

in vec2 vUV;
in vec4 vC;
in vec4 vF;
in vec4 vD;
flat in int vU;
layout(location = 0) out vec4 o;
layout(location = 1) out vec4 oDepth;

vec4 tx(int i, vec2 uv) {
  switch (i) {
    ${Array.from({ length: n }, (_, i) => `case ${i}: return texture(uT[${i}], uv);`).join('\n    ')}
  }
  return vec4(0.0);
}

float bayer4(ivec2 p) {
  int idx = ((p.y & 3) << 2) | (p.x & 3);
  const float b[16] = float[16](
     0.5/16.0,  8.5/16.0,  2.5/16.0, 10.5/16.0,
    12.5/16.0,  4.5/16.0, 14.5/16.0,  6.5/16.0,
     3.5/16.0, 11.5/16.0,  1.5/16.0,  9.5/16.0,
    15.5/16.0,  7.5/16.0, 13.5/16.0,  5.5/16.0
  );
  return uDither > 0.5 ? b[idx] : 0.5;
}

float orderedBayer4(ivec2 p) {
  int idx = ((p.y & 3) << 2) | (p.x & 3);
  const float b[16] = float[16](
     0.5/16.0,  8.5/16.0,  2.5/16.0, 10.5/16.0,
    12.5/16.0,  4.5/16.0, 14.5/16.0,  6.5/16.0,
     3.5/16.0, 11.5/16.0,  1.5/16.0,  9.5/16.0,
    15.5/16.0,  7.5/16.0, 13.5/16.0,  5.5/16.0
  );
  return b[idx];
}

vec3 spriteWorldPos() {
  vec2 frag = gl_FragCoord.xy / uFragView;
  vec2 css = vec2(frag.x, 1.0 - frag.y) * uFullSize;
  vec2 ndc = vec2((css.x - uPrincipal.x) / uFocalPx, (uPrincipal.y - css.y) / uFocalPx);
  return uCamPos + (-uCamBack + uCamRight * ndc.x + uCamUp * ndc.y) * max(0.25, vD.x);
}

vec3 spriteLight() {
  vec3 N = normalize(uCamBack);
  float rough = ${OCTOPATH_RENDER.material.roughness.toFixed(3)};
  float specular = ${OCTOPATH_RENDER.material.specular.toFixed(3)};
  float metallic = ${OCTOPATH_RENDER.material.metallic.toFixed(3)};
  float ndl = max(0.0, dot(N, uSunDir));
  vec3 light = vec3(0.66) + vec3(1.08, 1.01, 0.92) * ndl * 0.34;
  vec3 H = normalize(uSunDir + N);
  float spec = pow(max(0.0, dot(N, H)), mix(96.0, 7.0, rough * rough))
             * mix(0.68, 0.03, rough) * specular;
  light += vec3(1.08, 1.01, 0.92) * spec * (1.0 - metallic * 0.5);
  vec3 wp = spriteWorldPos();
  for (int i = 0; i < 12; i++) {
    if (i >= uPointCount) break;
    vec3 toL = uPointPos[i].xyz - wp;
    float rad = max(1.0, uPointPos[i].w);
    float d2 = dot(toL, toL);
    if (d2 < rad * rad) {
      float dL = sqrt(d2);
      float att = pow(1.0 - dL / rad, 1.55);
      light += uPointCol[i] * att * 0.82;
    }
  }
  return light;
}

void main() {
  vec4 t = tx(vU, vUV);
  vec4 shade = vC;
  float alpha = t.a * shade.a;
  if (alpha < 0.008) discard;
  if (vD.z > 0.5 && uOctopath > 0.5 && alpha < 0.999) {
    if (alpha < orderedBayer4(ivec2(gl_FragCoord.xy))) discard;
    t.a = 1.0;
    shade.a = 1.0;
  }

  if (vD.z > 0.5) {
    vec2 suv = gl_FragCoord.xy / uFragView;
    vec4 m = texture(uSceneMeta, suv);
    if (m.b > 0.05) {
      float terrainZ = (m.r * 255.0 * 256.0 + m.g * 255.0) / 65535.0 * ${MAX_VIEW_Z.toFixed(4)};
      if (vD.x > terrainZ + vD.y) discard;
    }
    if (vD.w > 0.01) {
      float b = bayer4(ivec2(gl_FragCoord.xy));
      float qm = uDither > 0.5 ? floor(vD.w * 4.0 + b) / 4.0 : vD.w;
      t.rgb = mix(t.rgb, uMistTint * t.a, qm * 0.45);
    }
  }

  t.rgb = mix(t.rgb, vF.rgb * t.a, vF.a);
  if (vD.z > 0.5 && uOctopath > 0.5) t.rgb *= spriteLight();
  vec4 outC = t * shade;
  if (uCW > 0.5) {
    // 預乘 sRGB → 預乘線性 HDR，與 3D 線性場景無縫合成（受擊閃白微幅超亮觸發柔和輝光）
    float a = max(outC.a, 1e-4);
    vec3 srgb = clamp(outC.rgb / a, 0.0, 1.0);
    vec3 lin = pow(srgb, vec3(2.0));
    if (vF.a > 0.15) lin *= (1.0 + vF.a * 0.85);
    o = vec4(lin * outC.a, outC.a);
  } else {
    o = outC;
  }
  if (outC.a >= 0.48) {
    if (vD.z > 0.5) {
      float normZ = clamp(vD.x / ${MAX_VIEW_Z.toFixed(4)}, 0.0, 1.0);
      float u16 = floor(normZ * 65535.0 + 0.5);
      oDepth = vec4(floor(u16 / 256.0) / 255.0, mod(u16, 256.0) / 255.0, 0.25, 1.0);
    } else {
      oDepth = vec4(0.0, 0.0, 1.0, 1.0);
    }
  } else {
    oDepth = vec4(0.0);
  }
}`;

// 3D 地形貼合地板貼花著色器：由 uSceneMeta 還原每個地表像素的真實 3D 世界座標，將火龍捲地板層直接投影貼合起伏地表
const DECAL3D_VS = `#version 300 es
uniform vec4 uRectNdc;
void main() {
  float x = ((gl_VertexID & 1) == 0) ? uRectNdc.x : uRectNdc.z;
  float y = ((gl_VertexID >> 1) == 0) ? uRectNdc.y : uRectNdc.w;
  gl_Position = vec4(x, y, 0.0, 1.0);
}`;

const DECAL3D_FS = `#version 300 es
precision highp float;
uniform sampler2D uDecalTex;
uniform sampler2D uSceneMeta;
uniform vec2 uFragView;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamBack;
uniform vec2 uFullSize;
uniform vec2 uPrincipal;
uniform float uFocalPx;
uniform vec3 uCenter;
uniform vec4 uOriginSize; // (ox, oy, texW, texH)
uniform vec4 uBox;        // (x0, y0, x1+1, y1+1)
uniform vec4 uParams;     // (pxPerWorld, alpha, floorSquash, maxHeightFade)
uniform float uDither;
uniform float uCW;
uniform float uOctopath;
uniform vec3 uMistTint;
uniform vec3 uSunDir;
uniform int uPointCount;
uniform vec4 uPointPos[12];
uniform vec3 uPointCol[12];

layout(location = 0) out vec4 o;
layout(location = 1) out vec4 oDepth;

float bayer4(ivec2 p) {
  int idx = ((p.y & 3) << 2) | (p.x & 3);
  const float b[16] = float[16](
     0.5/16.0,  8.5/16.0,  2.5/16.0, 10.5/16.0,
    12.5/16.0,  4.5/16.0, 14.5/16.0,  6.5/16.0,
     3.5/16.0, 11.5/16.0,  1.5/16.0,  9.5/16.0,
    15.5/16.0,  7.5/16.0, 13.5/16.0,  5.5/16.0
  );
  return uDither > 0.5 ? b[idx] : 0.5;
}

float orderedBayer4(ivec2 p) {
  int idx = ((p.y & 3) << 2) | (p.x & 3);
  const float b[16] = float[16](
     0.5/16.0,  8.5/16.0,  2.5/16.0, 10.5/16.0,
    12.5/16.0,  4.5/16.0, 14.5/16.0,  6.5/16.0,
     3.5/16.0, 11.5/16.0,  1.5/16.0,  9.5/16.0,
    15.5/16.0,  7.5/16.0, 13.5/16.0,  5.5/16.0
  );
  return b[idx];
}

vec3 decalSpriteLight(vec3 wp) {
  vec3 N = normalize(uCamBack);
  float rough = ${OCTOPATH_RENDER.material.roughness.toFixed(3)};
  float specular = ${OCTOPATH_RENDER.material.specular.toFixed(3)};
  float metallic = ${OCTOPATH_RENDER.material.metallic.toFixed(3)};
  float ndl = max(0.0, dot(N, uSunDir));
  vec3 light = vec3(0.66) + vec3(1.08, 1.01, 0.92) * ndl * 0.34;
  vec3 H = normalize(uSunDir + N);
  float spec = pow(max(0.0, dot(N, H)), mix(96.0, 7.0, rough * rough))
             * mix(0.68, 0.03, rough) * specular;
  light += vec3(1.08, 1.01, 0.92) * spec * (1.0 - metallic * 0.5);
  for (int i = 0; i < 12; i++) {
    if (i >= uPointCount) break;
    vec3 toL = uPointPos[i].xyz - wp;
    float rad = max(1.0, uPointPos[i].w);
    float d2 = dot(toL, toL);
    if (d2 < rad * rad) {
      float dL = sqrt(d2);
      float att = pow(1.0 - dL / rad, 1.55);
      light += uPointCol[i] * att * 0.82;
    }
  }
  return light;
}

void main() {
  vec2 suv = gl_FragCoord.xy / uFragView;
  vec4 m = texture(uSceneMeta, suv);
  // 只貼在真實 3D 陸地(0.60)與岩壁(0.95)：自動避開天空(0.0)、水面(0.25)與 3D 建築/樹木/柵欄(0.45)
  if (m.b < 0.52) discard;

  float terrainZ = (m.r * 255.0 * 256.0 + m.g * 255.0) / 65535.0 * ${MAX_VIEW_Z.toFixed(4)};
  vec2 cssPos = vec2(suv.x * uFullSize.x, (1.0 - suv.y) * uFullSize.y);
  vec2 ndc = vec2((cssPos.x - uPrincipal.x) / uFocalPx, (uPrincipal.y - cssPos.y) / uFocalPx);
  vec3 wp = uCamPos + (-uCamBack + uCamRight * ndc.x + uCamUp * ndc.y) * terrainZ;

  vec2 dXZ = wp.xz - uCenter.xz;
  float dy = wp.y - uCenter.y;
  float hFade = 1.0 - smoothstep(3.8, uParams.w, abs(dy));
  if (hFade <= 0.004) discard;

  vec2 backXZ = normalize(vec2(uCamBack.x, uCamBack.z));
  float localRight = dot(dXZ, uCamRight.xz);
  float localFront = dot(dXZ, backXZ);
  vec2 texPx = uOriginSize.xy + vec2(localRight * uParams.x, localFront * uParams.x * uParams.z);
  if (texPx.x < uBox.x || texPx.x > uBox.z || texPx.y < uBox.y || texPx.y > uBox.w) discard;

  vec4 t = texture(uDecalTex, texPx / uOriginSize.zw);
  float mulA = uParams.y * hFade;
  float alpha = t.a * mulA;
  if (alpha < 0.008) discard;

  float shadeA = mulA;
  if (uOctopath > 0.5 && alpha < 0.999) {
    if (alpha < orderedBayer4(ivec2(gl_FragCoord.xy))) discard;
    t.a = 1.0;
    shadeA = 1.0;
  }

  float mistFactor = clamp((terrainZ - 105.0) / 145.0, 0.0, 1.0);
  if (mistFactor > 0.01) {
    float b = bayer4(ivec2(gl_FragCoord.xy));
    float qm = uDither > 0.5 ? floor(mistFactor * 4.0 + b) / 4.0 : mistFactor;
    t.rgb = mix(t.rgb, uMistTint * t.a, qm * 0.45);
  }
  if (uOctopath > 0.5) t.rgb *= decalSpriteLight(wp);

  vec4 outC = t * shadeA;
  if (uCW > 0.5) {
    float a = max(outC.a, 1e-4);
    vec3 srgb = clamp(outC.rgb / a, 0.0, 1.0);
    vec3 lin = pow(srgb, vec3(2.0));
    o = vec4(lin * outC.a, outC.a);
  } else {
    o = outC;
  }
  oDepth = vec4(0.0);
}`;

// 逐像素 3D 深度測試特效著色器：讓貼合起伏地形的直立火舌與旋風柱各自依實際地表深度做遮擋，不被自身斜坡切斷
const DEPTH_SPRITE_VS = `#version 300 es
uniform vec4 uRectCss;
uniform vec4 uUV;
uniform vec2 uFullSize;
uniform vec2 uSubNdc;
out vec2 vUV;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 p = uRectCss.xy + uRectCss.zw * q;
  vec2 ndc = vec2(p.x / uFullSize.x * 2.0 - 1.0, 1.0 - p.y / uFullSize.y * 2.0) + uSubNdc;
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUV = mix(uUV.xy, uUV.zw, q);
}`;

const DEPTH_SPRITE_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uDepthMap;
uniform sampler2D uSceneMeta;
uniform vec2 uFragView;
uniform vec4 uDepthInfo; // (centerViewZ, depthTol, mistFactor, alpha)
uniform vec3 uMistTint;
uniform float uDither;
uniform float uCW;
uniform float uOctopath;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamBack;
uniform vec2 uFullSize;
uniform vec2 uPrincipal;
uniform float uFocalPx;
uniform vec3 uSunDir;
uniform int uPointCount;
uniform vec4 uPointPos[12];
uniform vec3 uPointCol[12];

in vec2 vUV;
layout(location = 0) out vec4 o;
layout(location = 1) out vec4 oDepth;

float bayer4(ivec2 p) {
  int idx = ((p.y & 3) << 2) | (p.x & 3);
  const float b[16] = float[16](
     0.5/16.0,  8.5/16.0,  2.5/16.0, 10.5/16.0,
    12.5/16.0,  4.5/16.0, 14.5/16.0,  6.5/16.0,
     3.5/16.0, 11.5/16.0,  1.5/16.0,  9.5/16.0,
    15.5/16.0,  7.5/16.0, 13.5/16.0,  5.5/16.0
  );
  return uDither > 0.5 ? b[idx] : 0.5;
}

float orderedBayer4(ivec2 p) {
  int idx = ((p.y & 3) << 2) | (p.x & 3);
  const float b[16] = float[16](
     0.5/16.0,  8.5/16.0,  2.5/16.0, 10.5/16.0,
    12.5/16.0,  4.5/16.0, 14.5/16.0,  6.5/16.0,
     3.5/16.0, 11.5/16.0,  1.5/16.0,  9.5/16.0,
    15.5/16.0,  7.5/16.0, 13.5/16.0,  5.5/16.0
  );
  return b[idx];
}

vec3 depthSpriteLight(float vz) {
  vec3 N = normalize(uCamBack);
  float rough = ${OCTOPATH_RENDER.material.roughness.toFixed(3)};
  float specular = ${OCTOPATH_RENDER.material.specular.toFixed(3)};
  float metallic = ${OCTOPATH_RENDER.material.metallic.toFixed(3)};
  float ndl = max(0.0, dot(N, uSunDir));
  vec3 light = vec3(0.66) + vec3(1.08, 1.01, 0.92) * ndl * 0.34;
  vec3 H = normalize(uSunDir + N);
  float spec = pow(max(0.0, dot(N, H)), mix(96.0, 7.0, rough * rough))
             * mix(0.68, 0.03, rough) * specular;
  light += vec3(1.08, 1.01, 0.92) * spec * (1.0 - metallic * 0.5);
  vec2 frag = gl_FragCoord.xy / uFragView;
  vec2 css = vec2(frag.x, 1.0 - frag.y) * uFullSize;
  vec2 ndc = vec2((css.x - uPrincipal.x) / uFocalPx, (uPrincipal.y - css.y) / uFocalPx);
  vec3 wp = uCamPos + (-uCamBack + uCamRight * ndc.x + uCamUp * ndc.y) * max(0.25, vz);
  for (int i = 0; i < 12; i++) {
    if (i >= uPointCount) break;
    vec3 toL = uPointPos[i].xyz - wp;
    float rad = max(1.0, uPointPos[i].w);
    float d2 = dot(toL, toL);
    if (d2 < rad * rad) {
      float dL = sqrt(d2);
      float att = pow(1.0 - dL / rad, 1.55);
      light += uPointCol[i] * att * 0.82;
    }
  }
  return light;
}

void main() {
  vec4 t = texture(uTex, vUV);
  float shadeA = uDepthInfo.w;
  float alpha = t.a * shadeA;
  if (alpha < 0.008) discard;

  if (uOctopath > 0.5 && alpha < 0.999) {
    if (alpha < orderedBayer4(ivec2(gl_FragCoord.xy))) discard;
    t.a = 1.0;
    shadeA = 1.0;
  }

  float dRaw = texture(uDepthMap, vUV).r;
  float dvz = (dRaw > 0.002) ? ((dRaw * 255.0 - 128.0) / 20.0) : 0.0;
  float pixViewZ = max(0.25, uDepthInfo.x + dvz);

  vec2 suv = gl_FragCoord.xy / uFragView;
  vec4 m = texture(uSceneMeta, suv);
  if (m.b > 0.05) {
    float terrainZ = (m.r * 255.0 * 256.0 + m.g * 255.0) / 65535.0 * ${MAX_VIEW_Z.toFixed(4)};
    if (pixViewZ > terrainZ + uDepthInfo.y) discard;
  }

  float mistFactor = clamp((pixViewZ - 105.0) / 145.0, 0.0, 1.0);
  if (mistFactor > 0.01) {
    float b = bayer4(ivec2(gl_FragCoord.xy));
    float qm = uDither > 0.5 ? floor(mistFactor * 4.0 + b) / 4.0 : mistFactor;
    t.rgb = mix(t.rgb, uMistTint * t.a, qm * 0.45);
  }
  if (uOctopath > 0.5) t.rgb *= depthSpriteLight(pixViewZ);

  vec4 outC = t * shadeA;
  if (uCW > 0.5) {
    float a = max(outC.a, 1e-4);
    vec3 srgb = clamp(outC.rgb / a, 0.0, 1.0);
    vec3 lin = pow(srgb, vec3(2.0));
    o = vec4(lin * outC.a, outC.a);
  } else {
    o = outC;
  }

  if (outC.a >= 0.48) {
    float normZ = clamp(pixViewZ / ${MAX_VIEW_Z.toFixed(4)}, 0.0, 1.0);
    float u16 = floor(normZ * 65535.0 + 0.5);
    oDepth = vec4(floor(u16 / 256.0) / 255.0, mod(u16, 256.0) / 255.0, 0.25, 1.0);
  } else {
    oDepth = vec4(0.0);
  }
}`;

// ============================================================================
// 真 3D 低多邊形建築與地圖物件(白皮書 §5):三色階平面著色 + MRT meta(部件位元組)+ 跟地形共用深度
// ============================================================================
// 從 TERRAIN_FS 抽出共用函式(Bayer、地形取樣、雲影、分段霧),只有一份原始碼,兩邊一定一致
function glslFn(src, sig) {
  const i = src.indexOf(sig);
  if (i < 0) throw new Error('glslFn: missing ' + sig);
  let depth = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return src.slice(i, k + 1);
  }
  throw new Error('glslFn: unbalanced ' + sig);
}
const MESH_SHARED = ['float bayer4x4(', 'vec3 softMix(', 'bool inHeightMap(', 'vec3 sampleTerrain(', 'vec4 sampleCloud(', 'float cloudShadowAt(', 'vec3 evalMistColor(', 'vec3 applySteppedMist(']
  .map(sig => glslFn(TERRAIN_FS, sig)).join('\n\n');
const MESH_NEAR = 0.3;

const MESH_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aNrm;   // Int8 normalized
layout(location = 2) in vec4 aCol;   // Uint8 normalized:rgb + 部件位元組
layout(location = 3) in vec4 aSurf;  // Uint8 normalized:layer*16, rough, sway, emis
layout(location = 4) in vec2 aUv;    // Int16 unnormalized:triplanar UV * 512
uniform vec4 uXf;    // (tx, ty, tz, scale)
uniform vec2 uRot;   // (cos, sin) 繞 y 軸
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamBack;
uniform vec2 uFullSize;
uniform vec2 uPrincipal;
uniform float uFocalPx;
uniform float uTime;
uniform float uWind;
uniform float uCW;
out vec3 vWP;
out vec3 vN;
out vec3 vCol;
flat out float vPart;
out float vViewZ;
out vec4 vSurf;
out vec2 vUv;
void main() {
  vec3 lp = aPos * uXf.w;
  vec3 wp = vec3(lp.x * uRot.x - lp.z * uRot.y, lp.y, lp.x * uRot.y + lp.z * uRot.x) + uXf.xyz;
  if (uCW > 0.5 && aSurf.z > 0.001) {
    // Cinderwatch 三頻風動：樹冠與旗幟在世界座標隨風輕搖，樹幹根部完全不動
    float ph = uTime * 1.65 + wp.x * 0.85 + wp.z * 0.72;
    float g = sin(ph) * 0.6 + sin(ph * 2.3 + 1.7) * 0.4;
    wp.x += g * 0.095 * aSurf.z * uWind;
    wp.z += cos(ph * 0.8) * 0.065 * aSurf.z * uWind;
    wp.y += sin(ph * 1.9) * 0.025 * aSurf.z * uWind;
  }
  vec3 n = aNrm.xyz;
  vN = vec3(n.x * uRot.x - n.z * uRot.y, n.y, n.x * uRot.y + n.z * uRot.x);
  vec3 d = wp - uCamPos;
  float vx = dot(d, uCamRight), vy = dot(d, uCamUp), vz = -dot(d, uCamBack);
  vWP = wp; vCol = aCol.rgb; vPart = aCol.a; vViewZ = vz;
  vSurf = aSurf; vUv = aUv * (1.0 / 512.0);
  // 跟 project3D / 地形光線同一套針孔投影(含主點偏移與鏡頭震動),只是寫成齊次座標讓 GPU 做透視除法
  float cx = (2.0 * uPrincipal.x / uFullSize.x - 1.0) * vz + vx * uFocalPx * 2.0 / uFullSize.x;
  float cy = (1.0 - 2.0 * uPrincipal.y / uFullSize.y) * vz + vy * uFocalPx * 2.0 / uFullSize.y;
  const float N0 = ${MESH_NEAR.toFixed(2)}, F0 = ${MAX_VIEW_Z.toFixed(1)};
  gl_Position = vec4(cx, cy, (F0 + N0) / (F0 - N0) * vz - 2.0 * F0 * N0 / (F0 - N0), vz);
}`;

const MESH_FS = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec3 vWP;
in vec3 vN;
in vec3 vCol;
flat in float vPart;
in float vViewZ;
in vec4 vSurf;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;
layout(location = 1) out vec4 fragMeta;
uniform sampler2D uTerrainTex;
uniform sampler2D uCloudTex;
uniform sampler2DArray uCwTexA;
uniform sampler2DArray uCwTexH;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uGhost;
uniform float uFade;
uniform float uDither;
uniform float uCW;
uniform float uBump;
uniform float uNight;   // 0 = 白天、1 = 深夜（夜間窗光，pixel-ui 依畫面夜色餵進來）
uniform float uNightBoost;   // 夜間燈光亮度 0..1（左下 3D 膠囊的「亮度」拉桿）
uniform int uPointCount;
uniform vec4 uPointPos[12];
uniform vec3 uPointCol[12];
// 每扇窗用世界座標取一個固定值:同一扇窗每次算都一樣,不會閃;不同的窗才會有的亮有的暗。
// (整數輸入要用 sin 版:hoskins 的 fract(p*0.1031) 在整數上只有 10 種值,幾乎全落到同一桶)
float winHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
const float MAP_MIN_X = ${MAP_MIN_X.toFixed(4)};
const float MAP_MIN_Z = ${MAP_MIN_Z.toFixed(4)};
const float MAP_WORLD = ${MAP_WORLD.toFixed(4)};
const float TEXEL_WORLD = ${TEXEL_WORLD.toFixed(4)};
const float H_MIN = ${H_MIN.toFixed(4)};
const float H_SPAN = ${H_SPAN.toFixed(4)};
const float MAX_VIEW_Z = ${MAX_VIEW_Z.toFixed(4)};
${SMAP_GLSL}
${MESH_SHARED}

// Cinderwatch Mikkelsen 無切線螢幕空間微分凹凸貼圖（10-gfx.js）
vec3 cwBump(vec3 P, vec3 N, float dBx, float dBy, float sc) {
  vec3 dPdx = dFdx(P), dPdy = dFdy(P);
  vec3 R1 = cross(dPdy, N), R2 = cross(N, dPdx);
  float det = dot(dPdx, R1);
  float adet = abs(det);
  if (adet < 1e-10) return N;
  vec3 grad = sign(det) * (dBx * R1 + dBy * R2);
  return normalize(adet * N - sc * grad);
}
float cwH(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float cwN(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cwH(i), cwH(i + vec2(1.0, 0.0)), f.x), mix(cwH(i + vec2(0.0, 1.0)), cwH(i + vec2(1.0, 1.0)), f.x), f.y);
}

float orderedBayer4x4(ivec2 p) {
  int idx = ((p.y & 3) << 2) | (p.x & 3);
  const float b[16] = float[16](
     0.5/16.0,  8.5/16.0,  2.5/16.0, 10.5/16.0,
    12.5/16.0,  4.5/16.0, 14.5/16.0,  6.5/16.0,
     3.5/16.0, 11.5/16.0,  1.5/16.0,  9.5/16.0,
    15.5/16.0,  7.5/16.0, 13.5/16.0,  5.5/16.0
  );
  return b[idx];
}

void main() {
  ivec2 pix = ivec2(gl_FragCoord.xy);
  float bayer = bayer4x4(pix);
  if (uFade < 0.999 && orderedBayer4x4(pix) > uFade) discard;
  if (uGhost > 0.5 && orderedBayer4x4(pix) > 0.50) discard;   // 擺放預覽:Bayer 網點
  int pb = int(vPart * 255.0 + 0.5);
  int mat = pb >> 5;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 geomN = N;
  vec3 base = vCol;
  vec3 toP = vWP - uCamPos;
  float dist = length(toP);
  vec3 rd = toP / max(dist, 1e-4);
  vec3 col;

  if (uCW > 0.5) {
    // Cinderwatch 線性 HDR 著色：11 層 TEXTURE_2D_ARRAY＋Mikkelsen 凹凸＋生態區覆蓋層＋PBR 高光＋自發光
    float cwL = floor(vSurf.x * (255.0 / 16.0) + 0.5);
    vec4 cwT = texture(uCwTexA, vec3(vUv, cwL));
    vec3 linBase = pow(max(base, vec3(0.0)), vec3(2.2)) * pow(max(cwT.rgb * 2.0, vec3(0.02)), vec3(1.48));
    float rough = clamp(vSurf.y * (1.15 - 0.30 * cwT.a), 0.08, 1.0);
    float cwH0 = texture(uCwTexH, vec3(vUv, cwL)).a;
    {
      vec2 cdx = dFdx(vUv), cdy = dFdy(vUv);
      float hx = texture(uCwTexH, vec3(vUv + cdx, cwL)).a - cwH0;
      float hy = texture(uCwTexH, vec3(vUv + cdy, cwL)).a - cwH0;
      N = cwBump(vWP, N, hx, hy, uBump);
    }

    vec3 ts = sampleTerrain(vWP.xz);
    int bCode = int(ts.z + 0.5);
    // 依所在生態區自動堆疊世界空間積雪／青苔／風沙（發光面排除）
    if (mat != 1 && mat != 3 && (bCode == 7 || bCode == 4 || bCode == 5 || bCode == 6)) {
      float covStr = (bCode == 7) ? 0.78 : (bCode == 6 ? 0.52 : 0.44);
      float minNy = (bCode == 7) ? 0.52 : 0.70;
      float nSpan = (bCode == 7) ? 0.34 : 0.78;
      vec3 covCol = (bCode == 7) ? vec3(0.68, 0.76, 0.90) : (bCode == 6 ? vec3(0.54, 0.41, 0.24) : vec3(0.11, 0.20, 0.07));
      float n1 = cwN(vWP.xz * 0.8 + 17.0), n2 = cwN(vWP.xz * 3.4 + vWP.y * 1.3), nn = n1 * 0.62 + n2 * 0.38;
      float cv = smoothstep(minNy, minNy + 0.2, N.y + (nn - 0.5) * nSpan);
      cv *= covStr * (1.0 - clamp(vSurf.w * 20.0, 0.0, 1.0));
      linBase = mix(linBase, covCol * (0.9 + 0.2 * n1), cv);
      rough = mix(rough, (bCode == 7) ? 0.72 : 0.92, cv);
      N = normalize(mix(N, geomN, cv * ((bCode == 7) ? 0.75 : 0.35)));
    }

    if (mat == 1) {
      // HDR 自發光：窗戶暖光、爐火、燈籠、火把（超白驅動真實 HDR 輝光）
      float fl = 0.92 + 0.08 * sin(uTime * 6.5 + vWP.x * 2.1 + vWP.z * 1.7);
      // 2026-11-29 夜間窗光:白天壓到 10%(沒開燈的玻璃),入夜才亮;約 2/3 的窗點燈,其餘留暗
      float wn = smoothstep(0.10, 0.55, uNight);
      // 點燈的窗比原本更亮(HDR 推一把、進 bloom),沒點燈的窗壓暗,一眼看得出哪幾扇亮著
      // 亮度拉桿:0 → 只有白天微光;1 → 允許最大值(點燈 3.2 進 bloom)
      float litOn = mix(1.15, 3.20, uNightBoost);
      float litOff = mix(0.72, 1.20, uNightBoost);
      float litWin = mix(litOff, litOn, step(0.30, winHash(floor(vWP.xz * 1.1 + 0.5))));
      float eGain = mix(0.10, litWin, wn);
      col = linBase * (1.15 + vSurf.w * 4.8) * fl * eGain;
    } else if (mat == 3) {
      col = linBase * 0.65;
    } else {
      float ndl = max(0.0, dot(N, uSunDir));
      float vis = smapVis(vWP + geomN * 0.08);
      if (cloudShadowAt(vWP) < 0.6) vis *= 0.45;
      if (vWP.y < ts.x + 2.5 && ts.y < 0.45) vis = min(vis, ts.y * 1.65);
      // 柔和半球環境光（立面稍微提亮讓門窗細節清晰，屋頂吃天光）
      vec3 hemi = mix(vec3(0.16, 0.14, 0.26), vec3(0.32, 0.34, 0.54), clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
      vec3 sunCol = vec3(1.30, 0.92, 0.55);
      vec3 H = normalize(uSunDir - rd);
      float specPow = mix(96.0, 7.0, rough * rough);
      float specStr = mix(0.68, 0.03, rough);
      float spec = pow(max(0.0, dot(N, H)), specPow) * specStr * vis;
      col = linBase * (hemi + sunCol * ndl * vis) + sunCol * spec;

      if (mat == 2) {
        // 聖所水晶與冰岩：菲涅耳天光反光＋HDR 自發光
        float fr = pow(1.0 - max(0.0, dot(N, -rd)), 2.6);
        col += vec3(0.28, 0.62, 0.95) * fr * 0.85 + linBase * vSurf.w * 4.2;
      }

      // 12 盞動態點光源：1 / (d² + 1.6) 柔和衰減＋粗糙度鏡面反射
      for (int i = 0; i < 12; i++) {
        if (i >= uPointCount) break;
        vec3 toL = uPointPos[i].xyz - vWP;
        float rad = max(uPointPos[i].w, 1.0);
        float d2 = dot(toL, toL);
        float maxD2 = rad * rad * 2.1;
        if (d2 < maxD2) {
          float dL = sqrt(d2);
          vec3 Ldir = toL / max(0.01, dL);
          float ndlP = dot(N, Ldir);
          if (ndlP < -0.25) continue;
          float win = clamp(1.0 - d2 / maxD2, 0.0, 1.0);
          float att = (win * win * 4.4) / (d2 + 1.6);
          vec3 lc = pow(max(uPointCol[i], vec3(0.0)), vec3(1.6));
          vec3 Hp = normalize(Ldir - rd);
          float spP = pow(max(0.0, dot(N, Hp)), specPow) * specStr * 0.7;
          col += (linBase * max(0.22, ndlP) + vec3(spP)) * lc * att;
        }
      }
    }
    // 遠景黃昏霧（線性空間）
    float heightAtten = clamp(1.0 - max(0.0, vWP.y) / 36.0, 0.30, 1.0);
    float dm = max(0.0, dist - 92.0);
    float rawMist = clamp((1.0 - exp(-dm * 0.0052 * heightAtten)) * 1.06, 0.0, 1.0);
    if (rawMist > 0.001) {
      col = mix(col, pow(max(evalMistColor(rd, bayer), vec3(0.0)), vec3(2.2)), rawMist);
    }
    if (uGhost > 0.5) col = mix(col, vec3(0.75, 0.92, 0.42), 0.55);
  } else {
    if (mat == 1) {
      // 自發光:窗戶燈光、爐火、火把(微微閃動,分兩階)
      float fl = step(0.5, fract(uTime * 2.3 + floor(vWP.x * 1.7 + vWP.z * 1.3) * 0.37));
      float wn = smoothstep(0.10, 0.55, uNight);
      float litWin = mix(mix(0.40, 0.70, uNightBoost), 1.0, step(0.34, winHash(floor(vWP.xz * 1.6 + 0.5))));   // 非 cw 沒有 HDR,點燈的窗上限 1.0
      col = base * (0.93 + 0.07 * fl) * mix(0.10, litWin, wn);
    } else if (mat == 3) {
      col = base;
    } else {
      float ndl = dot(N, uSunDir);
      float vis = smapVis(vWP + N * 0.08);
      if (cloudShadowAt(vWP) < 0.6) vis = 0.0;
      vec3 ts = sampleTerrain(vWP.xz);
      if (vWP.y < ts.x + 2.5 && ts.y < 0.45) vis = min(vis, ts.y * 1.65);   // 山的長影子也蓋在山腳的樹與石頭上
      // 三色階:冷紫暗面 / 原色 / 暖亮面(跟地形 shadeLand 同一套階數,Bayer 抖動交界)
      // 暗面:冷紫,但比地形的暗面淺(立面上的門窗要看得清楚);朝上的面(屋頂)吃到天光再亮一點
      vec3 shCol = base * mix(vec3(0.68, 0.64, 0.86), vec3(0.80, 0.76, 0.92), clamp(N.y, 0.0, 1.0));
      vec3 hiCol = min(vec3(1.0), base * vec3(1.16, 1.08, 0.95));
      bool lit = ndl > 0.0 && vis > bayer * 0.9 + 0.05;
      if (!lit) col = shCol;
      else {
        float st = floor(clamp((ndl - 0.06) / 0.55, 0.0, 1.0) * 2.0 + bayer * 0.75) / 2.0;
        col = st < 0.25 ? mix(shCol, base, 0.6) : (st < 0.75 ? base : hiCol);
      }
      if (mat == 2) {
        // 水晶、冰:偏亮 + 太陽反光點
        col = mix(col, min(vec3(1.0), base * 1.12 + 0.06), 0.45);
        if (dot(reflect(rd, N), uSunDir) > 0.82) col = vec3(0.93, 0.98, 1.0);
      }
      for (int i = 0; i < 12; i++) {
        if (i >= uPointCount) break;
        vec3 toL = uPointPos[i].xyz - vWP;
        float rad = uPointPos[i].w;
        float d2 = dot(toL, toL);
        if (d2 < rad * rad) {
          float dL = sqrt(d2);
          float ndlP = dot(N, toL / max(0.01, dL));
          if (ndlP < -0.2) continue;
          float att = pow(1.0 - dL / rad, 1.55);
          float qGlow = floor(att * max(0.25, ndlP) * 3.2 + bayer * 0.85) / 3.0;
          if (qGlow > 0.01) col = min(vec3(1.0), col + base * uPointCol[i] * qGlow * 0.82 + uPointCol[i] * qGlow * 0.16);
        }
      }
    }
    col = applySteppedMist(col, rd, dist, vWP.y, bayer);
    if (uGhost > 0.5) col = mix(col, vec3(0.86, 0.95, 0.66), uDither > 0.5 ? 0.35 : 0.6);
  }

  float normZ = clamp(vViewZ / MAX_VIEW_Z, 0.0, 1.0);
  float u16 = floor(normZ * 65535.0 + 0.5);
  fragColor = vec4(col, 1.0);
  fragMeta = vec4(floor(u16 / 256.0) / 255.0, mod(u16, 256.0) / 255.0, 0.45, vPart);
  gl_FragDepth = normZ;
}`;

// 陰影圖:只寫深度
const SMAP_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform vec4 uXf;
uniform vec2 uRot;
uniform mat4 uSunMat;
void main() {
  vec3 lp = aPos * uXf.w;
  vec3 wp = vec3(lp.x * uRot.x - lp.z * uRot.y, lp.y, lp.x * uRot.y + lp.z * uRot.x) + uXf.xyz;
  vec3 p = (uSunMat * vec4(wp, 1.0)).xyz;
  gl_Position = vec4(p * 2.0 - 1.0, 1.0);
}`;
const SMAP_FS = `#version 300 es
precision mediump float;
void main() {}`;

// ============================================================================
// CINDERWATCH 風格渲染管線著色器（移植自 Cinderwatch 20-post.js + 41-weather.js）
// Pass 1c GPU 實例化天氣 → Pass 2 SSAO＋點光照明高度霧 → Pass 3 合成＋2D精靈 →
// Pass 4 40-tap 黃金角散景 DoF → Pass 5 雙層多尺度 HDR 輝光 → Pass 6 ACES Filmic＋選用 Bayer8 量化 →
// Pass 7 像素中心銳利放大＋子像素補償＋柔和底片微粒
// ============================================================================
const CW_BAYER_GLSL = `
float bayer2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a){ return bayer4(0.5 * a) * 0.25 + bayer2(a); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
`;

const CW_WEATHER_VS = `#version 300 es
layout(location = 0) in vec4 iSeed;
uniform float uTime;
uniform float uFade;
uniform vec3 uCenter;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamBack;
uniform vec2 uFullSize;
uniform vec2 uPrincipal;
uniform float uFocalPx;
uniform int uPointCount;
uniform vec4 uPointPos[12];
uniform vec3 uPointCol[12];
uniform vec3 uAmb;
uniform vec2 uN;
uniform vec3 uVelA; uniform vec3 uVelB;
uniform vec2 uSwayA; uniform vec2 uSwayB;
uniform vec2 uSizeA; uniform vec2 uSizeB;
uniform vec4 uColA; uniform vec4 uColB;
uniform vec3 uAlA; uniform vec3 uAlB;
uniform vec2 uYA; uniform vec2 uYB;
out vec4 vCol;
out vec2 vUv;
out float vAdd;
void main() {
  vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID >> 1) == 0 ? -1.0 : 1.0);
  float isB = step(iSeed.w, uN.y);
  float show = step(iSeed.w, uN.x + uN.y);
  vec3 vel = mix(uVelA, uVelB, isB);
  vec3 al = mix(uAlA, uAlB, isB);
  vec2 sway = mix(uSwayA, uSwayB, isB);
  vec2 sz = mix(uSizeA, uSizeB, isB);
  vec2 yr = mix(uYA, uYB, isB);
  vec4 cp = mix(uColA, uColB, isB);
  float r1 = fract(iSeed.w * 91.7 + iSeed.x * 3.1);
  float r2 = fract(iSeed.w * 357.3 + iSeed.z * 5.7);
  float span = max(yr.y - yr.x, 0.01);
  vec3 p = vec3(iSeed.x * 48.0, iSeed.y * span, iSeed.z * 48.0) + vel * uTime * (0.65 + 0.7 * r1);
  p.x += sin(uTime * sway.y * (0.6 + r2) + iSeed.y * 40.0) * sway.x;
  p.z += cos(uTime * sway.y * (0.5 + r1) + iSeed.x * 40.0) * sway.x;
  p.y += sin(uTime * sway.y * 0.7 + r1 * 30.0) * sway.x * 0.3;
  vec2 relXZ = vec2(mod(p.x - uCenter.x, 48.0) - 24.0, mod(p.z - uCenter.z, 48.0) - 24.0);
  p.x = uCenter.x + relXZ.x;
  p.z = uCenter.z + relXZ.y;
  p.y = uCenter.y + mod(p.y, span) + yr.x;

  vec3 d = p - uCamPos;
  float vx = dot(d, uCamRight), vy = dot(d, uCamUp), vz = -dot(d, uCamBack);
  if (show < 0.5 || vz <= 0.6 || vz >= ${MAX_VIEW_Z.toFixed(1)}) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vCol = vec4(0.0); vUv = corner; vAdd = 0.0;
    return;
  }
  float size = mix(sz.x, sz.y, r2);
  vec2 vv = vec2(dot(vel, uCamRight), dot(vel, uCamUp));
  float vl = length(vv);
  vec2 dir = vl > 0.0001 ? vv / vl : vec2(0.0, 1.0);
  vec2 ofs = corner.x * vec2(-dir.y, dir.x) * size + corner.y * dir * size * (1.0 + al.z * vl);
  vx += ofs.x; vy += ofs.y;

  float cx = (2.0 * uPrincipal.x / uFullSize.x - 1.0) * vz + vx * uFocalPx * 2.0 / uFullSize.x;
  float cy = (1.0 - 2.0 * uPrincipal.y / uFullSize.y) * vz + vy * uFocalPx * 2.0 / uFullSize.y;
  float normZ = clamp(vz / ${MAX_VIEW_Z.toFixed(4)}, 0.0, 1.0);
  gl_Position = vec4(cx, cy, (2.0 * normZ - 1.0) * vz, vz);

  vec3 L = uAmb;
  for (int i = 0; i < 12; i++) {
    if (i >= uPointCount) break;
    vec3 dp = uPointPos[i].xyz - p;
    float d2 = dot(dp, dp);
    L += pow(max(uPointCol[i], vec3(0.0)), vec3(1.5)) * (3.6 / (d2 + 3.0));
  }
  float tw = al.y > 0.0 ? pow(max(0.0, sin(uTime * al.y * (0.5 + r1) + r2 * 60.0)), 4.0) : 1.0;
  float ly = p.y - uCenter.y;
  float ef = smoothstep(24.0, 20.5, max(abs(relXZ.x), abs(relXZ.y)))
           * smoothstep(yr.x, yr.x + 0.6, ly)
           * smoothstep(yr.y, yr.y - 1.4, ly);
  vCol = vec4(cp.rgb * mix(vec3(1.0), L, cp.a), al.x * tw * ef * uFade);
  vAdd = 1.0 - cp.a;
  vUv = corner;
}`;

const CW_WEATHER_FS = `#version 300 es
precision highp float;
in vec4 vCol;
in vec2 vUv;
in float vAdd;
out vec4 fragColor;
void main() {
  float a = smoothstep(1.0, 0.25, length(vUv)) * vCol.a;
  if (a < 0.004) discard;
  fragColor = vec4(vCol.rgb * a, a * (1.0 - vAdd));
}`;

const CW_ATMO_FS = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D tColor;
uniform sampler2D tMeta;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamBack;
uniform vec2 uFullSize;
uniform vec2 uPrincipal;
uniform float uFocalPx;
uniform vec2 uPx;
uniform int uPointCount;
uniform vec4 uPointPos[12];
uniform vec3 uPointCol[12];
uniform vec3 uMistAmb;
uniform vec4 uMist;     // (baseOffset, heightScale, density, lightGain)
uniform vec3 uAO;       // (strength, radiusTexels, maxDistSq)
uniform vec2 uDither;
uniform vec2 uWind;
${CW_BAYER_GLSL}

float unpackZ(vec4 m) {
  return (m.r * 255.0 * 256.0 + m.g * 255.0) / 65535.0 * ${MAX_VIEW_Z.toFixed(4)};
}
vec3 wpos(vec2 uv, float vz) {
  vec2 css = vec2(uv.x * uFullSize.x, (1.0 - uv.y) * uFullSize.y);
  float nx = (css.x - uPrincipal.x) / uFocalPx;
  float ny = (uPrincipal.y - css.y) / uFocalPx;
  return uCamPos + (-uCamBack + uCamRight * nx + uCamUp * ny) * vz;
}
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec3 col = texture(tColor, vUV).rgb;
  vec4 mC = texture(tMeta, vUV);
  // 排除天空與雲層（matClass < 0.05）
  if (mC.b >= 0.05) {
    float zC = unpackZ(mC);
    vec3 P = wpos(vUV, zC);
    // 10-tap 黃金角螢幕空間環境光遮蔽（SSAO），略過水面與極遠山景
    float aoFade = smoothstep(140.0, 80.0, zC);
    bool isWater = (mC.b > 0.18 && mC.b < 0.34);
    if (uAO.x > 0.005 && !isWater && aoFade > 0.01) {
      float zr = unpackZ(texture(tMeta, vUV + vec2(uPx.x, 0.0)));
      float zl = unpackZ(texture(tMeta, vUV - vec2(uPx.x, 0.0)));
      float zu = unpackZ(texture(tMeta, vUV + vec2(0.0, uPx.y)));
      float zd = unpackZ(texture(tMeta, vUV - vec2(0.0, uPx.y)));
      vec3 ddx = abs(zr - zC) < abs(zC - zl) ? wpos(vUV + vec2(uPx.x, 0.0), zr) - P : P - wpos(vUV - vec2(uPx.x, 0.0), zl);
      vec3 ddy = abs(zu - zC) < abs(zC - zd) ? wpos(vUV + vec2(0.0, uPx.y), zu) - P : P - wpos(vUV - vec2(0.0, uPx.y), zd);
      vec3 cr = cross(ddx, ddy);
      if (dot(cr, cr) > 1e-10) {
        vec3 N = normalize(cr);
        if (dot(N, uCamBack) < 0.0) N = -N;
        float occ = 0.0, ang = bayer4(gl_FragCoord.xy + uDither) * 6.2831853;
        for (int i = 0; i < 10; i++) {
          float fi = (float(i) + 0.5) / 10.0, a = ang + float(i) * 2.39996;
          vec2 suv = clamp(vUV + vec2(cos(a), sin(a)) * uAO.y * sqrt(fi) * uPx, vec2(0.001), vec2(0.999));
          vec4 mS = texture(tMeta, suv);
          if (mS.b < 0.05) continue;
          vec3 V = wpos(suv, unpackZ(mS)) - P;
          float vv = dot(V, V);
          occ += max(0.0, dot(V, N) - 0.055) / (vv + 0.08) * step(vv, uAO.z);
        }
        float ao = clamp(1.0 - occ * uAO.x * 0.085 * aoFade, 0.34, 1.0);
        col *= ao;
      }
    }
    // 雙八度漂浮高度霧＋12 盞動態點光源照亮霧氣（村莊台地與野外山谷各自貼合地面高度）
    float mistFade = smoothstep(145.0, 82.0, zC);
    if (uMist.z > 0.001 && mistFade > 0.01) {
      float inVilX = smoothstep(${(VILLAGE_BOUNDS.minX - 2.5).toFixed(2)}, ${(VILLAGE_BOUNDS.minX + 1.0).toFixed(2)}, P.x)
                   * smoothstep(${(VILLAGE_BOUNDS.maxX + 2.5).toFixed(2)}, ${(VILLAGE_BOUNDS.maxX - 1.0).toFixed(2)}, P.x);
      float inVilZ = smoothstep(${(VILLAGE_BOUNDS.minZ - 2.5).toFixed(2)}, ${(VILLAGE_BOUNDS.minZ + 1.0).toFixed(2)}, P.z)
                   * smoothstep(${(VILLAGE_BOUNDS.maxZ + 2.5).toFixed(2)}, ${(VILLAGE_BOUNDS.maxZ - 1.0).toFixed(2)}, P.z);
      float floorY = mix(0.55, ${(VILLAGE_H - 0.12).toFixed(2)}, inVilX * inVilZ) + uMist.x;
      float n = vn(P.xz * 0.16 + uWind) * 0.65 + vn(P.xz * 0.47 - uWind * 1.7) * 0.35;
      float tau = min(uMist.z * exp(-max(0.0, P.y - floorY) / uMist.y), 0.95)
                * smoothstep(0.32, 0.86, n)
                * smoothstep(-1.2, 0.05, P.y)
                * mistFade;
      float f = 1.0 - exp(-tau);
      if (f > 0.002) {
        vec3 L = uMistAmb;
        vec3 Pm = P + vec3(0.0, 0.45, 0.0);
        for (int i = 0; i < 12; i++) {
          if (i >= uPointCount) break;
          vec3 dv = uPointPos[i].xyz - Pm;
          float rad = max(uPointPos[i].w, 1.0);
          float d2 = dot(dv, dv);
          float win = clamp(1.0 - d2 / (rad * rad * 2.4), 0.0, 1.0);
          L += pow(max(uPointCol[i], vec3(0.0)), vec3(1.5)) * (win * win * 3.8 / (d2 + 2.0));
        }
        col = mix(col, L * uMist.w, f);
      }
    }
  }
  fragColor = vec4(col, 1.0);
}`;

const CW_DOF_FS = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uPx;
uniform vec4 uDof;   // (focusZ, deadZone, farSpan, maxRadTexels)
uniform vec4 uNear;  // (nearDead, nearSpan, nearMul, fastOutThresh)
uniform vec2 uDither;
${CW_BAYER_GLSL}

float unpackZ(vec4 d) {
  return (d.r * 255.0 * 256.0 + d.g * 255.0) / 65535.0 * ${MAX_VIEW_Z.toFixed(4)};
}
float cocAt(vec4 d, vec2 uv) {
  if (d.b > 0.5) return 0.0; // 2D UI 標記／血條永遠銳利
  float z = unpackZ(d);
  float rel = (z > uDof.x)
    ? (z - uDof.x) / max(14.0, uDof.x * 1.12)
    : (uDof.x - z) / max(10.0, uDof.x * 0.62);
  float zCoc = (z > uDof.x)
    ? clamp((rel - uDof.y) / uDof.z, 0.0, 1.0)
    : clamp((rel - uNear.x) / uNear.y, 0.0, 1.0) * uNear.z;
  float edgeTilt = max(smoothstep(0.89, 1.0, uv.y) * 0.36, smoothstep(0.08, 0.0, uv.y) * 0.28);
  return clamp(max(zCoc, edgeTilt), 0.0, 1.0) * uDof.w;
}
void main() {
  vec3 col = texture(tColor, vUV).rgb;
  if (uDof.w < 0.55) { fragColor = vec4(col, 1.0); return; }
  vec4 dC = texture(tDepth, vUV);
  float zC = unpackZ(dC), cc = cocAt(dC, vUV);
  if (dC.b > 0.5) { fragColor = vec4(col, 1.0); return; }
  if (cc < uNear.w) {
    float near = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982;
      vec2 o = vec2(cos(a), sin(a)) * uPx * uDof.w * (mod(float(i), 2.0) < 0.5 ? 0.95 : 0.5);
      vec2 suv = clamp(vUV + o, vec2(0.001), vec2(0.999));
      vec4 dS = texture(tDepth, suv);
      if (dS.b < 0.5 && unpackZ(dS) < zC) near = max(near, cocAt(dS, suv));
    }
    if (near < 0.5) { fragColor = vec4(col, 1.0); return; }
  }
  float tot = 1.0, rad = 0.72, ang = bayer4(gl_FragCoord.xy + uDither) * 6.2831853;
  for (int i = 0; i < 40; i++) {
    ang += 2.39996323;
    vec2 tc = clamp(vUV + vec2(cos(ang), sin(ang)) * uPx * rad, vec2(0.001), vec2(0.999));
    vec4 dS = texture(tDepth, tc);
    float zS = unpackZ(dS), sc = cocAt(dS, tc);
    if (zS > zC) sc = clamp(sc, 0.0, cc * 2.0);
    float m = smoothstep(rad - 0.5, rad + 0.5, sc);
    col += mix(col / tot, texture(tColor, tc).rgb, m);
    tot += 1.0;
    rad += 0.92 / rad;
    if (rad > uDof.w) break;
  }
  fragColor = vec4(col / tot, 1.0);
}`;

const CW_BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D tColor;
uniform vec2 uPx;
uniform vec2 uThr;
void main() {
  vec3 c = texture(tColor, vUV + uPx * vec2(-0.5, -0.5)).rgb
         + texture(tColor, vUV + uPx * vec2( 0.5, -0.5)).rgb
         + texture(tColor, vUV + uPx * vec2(-0.5,  0.5)).rgb
         + texture(tColor, vUV + uPx * vec2( 0.5,  0.5)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  c *= smoothstep(uThr.x, uThr.x + uThr.y, l);
  fragColor = vec4(min(c, vec3(24.0)), 1.0);
}`;

const CW_BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D tColor;
uniform vec2 uDir;
void main() {
  vec3 c = texture(tColor, vUV).rgb * 0.227027;
  c += (texture(tColor, vUV + uDir * 1.3846).rgb + texture(tColor, vUV - uDir * 1.3846).rgb) * 0.316216;
  c += (texture(tColor, vUV + uDir * 3.2308).rgb + texture(tColor, vUV - uDir * 3.2308).rgb) * 0.070270;
  fragColor = vec4(c, 1.0);
}`;

const CW_COMP_FS = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D tColor;
uniform sampler2D tBloomA;
uniform sampler2D tBloomB;
uniform vec4 uGrade;    // (exposure, saturation, vignette, fade)
uniform vec3 uBloom;    // (bloomA, bloomB, quantLevels: 0 = 平滑, 28 = Cinderwatch Bayer8 復古量化)
uniform vec3 uLift;     // 深色陰影冷色調提亮
uniform vec2 uDither;
uniform vec2 uSunCorner;
uniform vec3 uNightMul;   // 2026-11-29 夜色:乘在加 bloom 之前,窗戶/燈火的自發光才不會被壓掉
${CW_BAYER_GLSL}

vec3 filmic(vec3 x) {
  x = max(x, vec3(0.0));
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec3 c0 = texture(tColor, vUV).rgb;
  // 夜色:暗的場景乘暗、亮的自發光(窗戶/爐火, HDR > 1)幾乎不受影響,所以入夜後窗光才是主角
  float lum0 = max(max(c0.r, c0.g), c0.b);
  c0 *= mix(uNightMul, vec3(1.0), smoothstep(0.85, 2.40, lum0));   // 只有真正的 HDR 自發光(窗光/爐火)穿過去,日照下的屋頂照樣變暗
  vec3 c = c0;
  c += texture(tBloomA, vUV).rgb * uBloom.x + texture(tBloomB, vUV).rgb * uBloom.y;
  // 夕陽角落柔和光幕（線性空間）
  float sunDist = length((vUV - uSunCorner) * vec2(1.0, 0.85));
  float sunVeil = pow(clamp(1.0 - sunDist * 0.92, 0.0, 1.0), 2.5) * 0.055;
  c += vec3(1.0, 0.62, 0.24) * sunVeil;
  c *= uGrade.x;
  vec2 q = (vUV - 0.5) * vec2(1.0, 0.92);
  float vig = smoothstep(0.95, 0.30, length(q) * 1.25);
  c *= mix(1.0 - uGrade.z, 1.0, vig);
  c = filmic(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, uGrade.y), vec3(0.0));
  c += uLift * (1.0 - smoothstep(0.0, 0.30, l)) * mix(0.55, 1.0, vig);
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)) * uGrade.w;
  if (uBloom.z > 1.0) {
    float b = bayer8(gl_FragCoord.xy + uDither);
    c = floor(c * uBloom.z + b) / uBloom.z;
  }
  fragColor = vec4(c, 1.0);
}`;

const CW_UP_FS = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D tColor;
uniform vec2 uTex;
uniform vec2 uOut;
uniform vec2 uSub;
uniform float uGrain;
uniform float uSeed;
${CW_BAYER_GLSL}
void main() {
  vec2 texel = vUV * uTex + uSub;
  vec2 scale = max(uOut / uTex, vec2(1.0));
  vec2 tf = floor(texel), f = texel - tf;
  vec2 region = 0.5 - 0.5 / scale, cen = f - 0.5;
  vec2 off = (cen - clamp(cen, -region, region)) * scale + 0.5;
  vec3 c = texture(tColor, clamp((tf + off) / uTex, vec2(0.0005), vec2(0.9995))).rgb;
  if (uGrain > 0.0005) {
    float g = hash12(gl_FragCoord.xy + uSeed) - 0.5;
    c += g * uGrain * (0.35 + 0.65 * (1.0 - dot(c, vec3(0.333))));
  }
  fragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

// 每一種地圖物件的大小(對齊原本 PROP_ATLAS 立牌的外框高度)與朝向
const DECOR_SCALE = {
  oak: 0.86, autumnOak: 0.86, birch: 0.76, pine: 0.86, snowpine: 0.86, cactus: 0.72, mushroom: 0.95,
  boulders: 1.0, outcrop: 1.1, mossRock: 0.8, iceRocks: 0.85, ruins: 1.15, stump: 0.8, fallenLog: 0.8,
  fenceRail: 1.0, snowDrift: 0.9, cliffLedge: 0.8, cave: 1.2, monument: 0.62,
  barrels: 1, barrel: 1, crates: 1, well: 0.9, lantern: 1,
};
const FACE_CAMERA = new Set(['cave', 'ruins']);   // 有「正面」的物件:正面朝預設鏡頭(+x+z)
function decorHash(x, z) {
  let h = Math.imul(Math.round(x * 16) | 0, 73856093) ^ Math.imul(Math.round(z * 16) | 0, 19349663);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// 28 bytes/vert：aPos(12B) + aNrm(4B) + aCol(4B) + aSurf(4B: layer*16,rough,sway,emis) + aUv(4B: 2×Int16 * 512)
const MESH_STRIDE = 28;
function interleaveMesh(m, kind = '') {
  const buf = new ArrayBuffer(m.count * MESH_STRIDE);
  const f = new Float32Array(buf), b = new Int8Array(buf), u = new Uint8Array(buf), s16 = new Int16Array(buf);
  const spans = Array.isArray(m.spans) && m.spans.length
    ? m.spans
    : [{ kind, first: 0, count: m.count, baseY: 0, maxY: Math.max(0.5, m.max?.[1] || 4) }];
  for (const sp of spans) {
    const end = sp.first + sp.count;
    for (let i = sp.first; i < end; i += 3) {
      const i0 = i, i1 = i + 1, i2 = i + 2;
      const pb = m.col[i0 * 4 + 3];
      const r = m.col[i0 * 4], g = m.col[i0 * 4 + 1], bl = m.col[i0 * 4 + 2];
      const nx = m.nrm[i0 * 4] / 127, ny = m.nrm[i0 * 4 + 1] / 127, nz = m.nrm[i0 * 4 + 2] / 127;
      const avgY = (m.pos[i0 * 3 + 1] + m.pos[i1 * 3 + 1] + m.pos[i2 * 3 + 1]) / 3 - sp.baseY;
      const surf = classifySurface(sp.kind, pb, r, g, bl, nx, ny, nz, avgY, sp.maxY);
      const uv = computeTriangleTriplanarUV(
        m.pos[i0 * 3], m.pos[i0 * 3 + 1], m.pos[i0 * 3 + 2],
        m.pos[i1 * 3], m.pos[i1 * 3 + 1], m.pos[i1 * 3 + 2],
        m.pos[i2 * 3], m.pos[i2 * 3 + 1], m.pos[i2 * 3 + 2],
        nx, ny, nz, surf.uvs
      );
      for (let v = 0; v < 3; v++) {
        const vi = i + v;
        const bo = vi * MESH_STRIDE;
        const fo = vi * 7;
        f[fo] = m.pos[vi * 3]; f[fo + 1] = m.pos[vi * 3 + 1]; f[fo + 2] = m.pos[vi * 3 + 2];
        for (let k = 0; k < 4; k++) {
          b[bo + 12 + k] = m.nrm[vi * 4 + k];
          u[bo + 16 + k] = m.col[vi * 4 + k];
        }
        // 個別頂點依高度計算風動漸層（樹冠頂晃大、下緣平順銜接樹幹）
        const ly = m.pos[vi * 3 + 1] - sp.baseY;
        const vSurf = (surf.sway > 0) ? classifySurface(sp.kind, m.col[vi * 4 + 3], m.col[vi * 4], m.col[vi * 4 + 1], m.col[vi * 4 + 2], nx, ny, nz, ly, sp.maxY) : surf;
        u[bo + 20] = (vSurf.layer & 15) * 16;
        u[bo + 21] = Math.round(vSurf.rough * 255);
        u[bo + 22] = Math.round(vSurf.sway * 255);
        u[bo + 23] = Math.round(vSurf.emis * 255);
        const so = vi * 14 + 12;
        s16[so] = uv[v * 2];
        s16[so + 1] = uv[v * 2 + 1];
      }
    }
  }
  return buf;
}
// 影子用的太陽:方位跟打光的太陽一樣,仰角 30°
const SHADOW_SUN = (() => {
  const h = Math.hypot(SUN_DIR[0], SUN_DIR[2]) || 1, e = (30 * Math.PI) / 180;
  return [(SUN_DIR[0] / h) * Math.cos(e), Math.sin(e), (SUN_DIR[2] / h) * Math.cos(e)];
})();

const SPRITE_FL = 24;   // 6 vec4 attributes per sprite instance
const SHADOW_FL = 18;   // 18 floats per 3D ground shadow instance

export function createHD2DRenderer(canvas, { onLost = () => {}, onRestored = () => {}, budgetMB = 256 } = {}) {
  let gl = null;
  try {
    gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance',
    });
  } catch { gl = null; }
  if (!gl) return null;

  // Build initial 3D heightfield, baked sunset shadows, max-mip pyramid & cloud map
  let worldData = buildWorldData([]);
  let pondSig = '';

  // Bilinear CPU height lookup matching GPU sampleTerrain(xz).x
  function terrainHeight(wx, wz) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return VILLAGE_H;
    const tx = (wx - MAP_MIN_X) / TEXEL_WORLD - 0.5;
    const tz = (wz - MAP_MIN_Z) / TEXEL_WORLD - 0.5;
    if (tx < 0 || tx >= MAP_RES - 1 || tz < 0 || tz >= MAP_RES - 1) return 0.0;
    const i0 = tx | 0, j0 = tz | 0;
    const fx = tx - i0, fz = tz - j0;
    const H = worldData.heights;
    const h00 = H[j0 * MAP_RES + i0], h10 = H[j0 * MAP_RES + i0 + 1];
    const h01 = H[(j0 + 1) * MAP_RES + i0], h11 = H[(j0 + 1) * MAP_RES + i0 + 1];
    const h = (h00 + (h10 - h00) * fx) * (1 - fz) + (h01 + (h11 - h01) * fx) * fz;
    return Math.max(0.0, h);
  }

  // 3D Camera state (smoothly interpolated in stepCamera)
  let targetX = VC_X, targetZ = VC_Z, targetLiftY = 0;
  let camX = VC_X, camZ = VC_Z, camLiftY = 0;
  const camYaw = DEFAULT_YAW, YAW_C = Math.cos(DEFAULT_YAW), YAW_S = Math.sin(DEFAULT_YAW);   // 2026-11-28:鏡頭方位角鎖死(不能旋轉);建築只有朝鏡頭的兩面有細節
  let camPitch = DEFAULT_PITCH, targetPitch = DEFAULT_PITCH;
  // ============================================================================
  // CINDERWATCH legacy mode (?cw=1). Default rendering is the Octopath path below.
  // 支援 URL 參數：?cw=0（關）/ ?cw=1（開）/ ?cw_quant=1（28階復古量化）/ ?cw_weather=0（關GPU天氣）/ ?noscale=1（停用動態降解析）
  // ============================================================================
  const URL_QS = globalThis.location?.search || '';
  const URL_CW_OFF = /[?&]cw=0\b/.test(URL_QS);
  const URL_CW_ON = /[?&]cw=1\b/.test(URL_QS);
  const URL_CW_PINNED = URL_CW_OFF || URL_CW_ON;
  const URL_CW_QUANT = /[?&]cw_quant=1\b/.test(URL_QS);
  const URL_CW_WEATHER_OFF = /[?&]cw_weather=0\b/.test(URL_QS);
  const URL_NO_SCALE = /[?&]noscale=1\b/.test(URL_QS);
  const URL_OCTO_OFF = /[?&]octopath=0\b/.test(URL_QS);

  let cwOn = URL_CW_ON;
  let cwReady = false;
  let cwHdr = false;
  let cwQuant = URL_CW_QUANT;
  let cwWeatherOn = !URL_CW_WEATHER_OFF;
  let cwSnapOn = true;
  let cwQuality = 1.0;
  let cwLite = false;
  // 2026-11-23 使用者:把「Cinderwatch 渲染」做成 0–100 的強度拉桿(0 = 原版 HD-2D)，不再是開/關。
  //   所有旋鈕都由強度在下面兩組之間內插，沒有另外的預設值。
  // 2026-11-28 使用者:100% 要等於 setCwOptions 允許的最高值(曝光 2.5、飽和 1.8、暗角 .85、AO／霧／輝光 2.5、凹凸 .25、顆粒 .12)。
  //   0% = 原版 HD-2D。中間就是這兩個極值之間的内插。
  const CW_AT_ZERO = { exposure: 0.80, sat: 1.00, vignette: 0.10, ao: 0.20, mist: 0.30, bloom: 0.25, bump: 0.02, grain: 0.004 };
  const CW_AT_FULL = { exposure: 2.50, sat: 1.80, vignette: 0.85, ao: 2.50, mist: 2.50, bloom: 2.50, bump: 0.25, grain: 0.12 };
  let cwStrength = 1;
  let cwExposure = CW_AT_FULL.exposure;
  let cwSat = CW_AT_FULL.sat;
  let cwVignette = CW_AT_FULL.vignette;
  let cwAoGain = CW_AT_FULL.ao;
  let cwMistGain = CW_AT_FULL.mist;
  let cwBloomGain = CW_AT_FULL.bloom;
  let cwBumpScale = CW_AT_FULL.bump;
  let cwGrain = CW_AT_FULL.grain;
  let cwBiome = 'village';
  let octopathOn = !URL_OCTO_OFF;
  let octopathStrength = 1;
  // 2026-11-29 夜間窗光(使用者:「Cw技術能夠渲染出晚上窗戶燈光效果嗎」→ 做):
  // nightAmount 0 = 白天(窗光壓暗、像沒開燈的玻璃)、1 = 深夜(窗光全亮、部分窗不點燈)。
  // 由 pixel-ui 用畫面夜色強度餵進來(world.hd2dRenderer().setNightAmount),著色器只用這個值。
  let nightAmount = 0;
  // 2026-11-29 夜間燈光亮度拉桿(左下 3D 膠囊):0 = 不做夜間窗光(窗戶只有白天那點微光)、
  // 1 = 允許最大值(著色器與點光源的 clamp 上限)。預設 0.35 ≈ 先前看過的手感。
  let nightBright = 0.35;
  // 著色器端夜色(跟 pixel-world 的 #night-tint 同色 #3d4f8a、最濃 0.85)。cw 開著時用這個把場景壓暗,
  // DOM 覆蓋層就關掉(pixel-ui 會 world.setNight(false)),否則窗光會被覆蓋層一起壓成灰藍。
  const NIGHT_MUL_RGB = [0x3d / 255, 0x4f / 255, 0x8a / 255], NIGHT_MUL_MAX = 0.95;
  const nightMul = [1, 1, 1];
  const NIGHT_BRIGHT_MAX = { lit: 3.20, unlit: 1.20, lamp: 1.60 };   // 允許最大值(著色器/點光源上限)
  let cwRainOn = false;
  let cwReducedMotion = false;
  let cwWeatherFade = 1.0;
  let cwWeatherCur = null;
  let cwWeatherTarget = cwWeatherPreset('village', false);
  const cwSub = [0, 0];
  const cwDitherOfs = [0, 0];
  let cwPxWorld = 0.08;
  let cwPerfSum = 0, cwPerfCnt = 0, cwPerfStart = 0, cwAvgRenderMs = 0;

  // Cinderwatch 智慧內解析公式（20-post.js）：像素預算 690,000、短邊上限 620、寬度上限 1500
  function cwInternalSize() {
    const dw = Math.max(8, W), dh = Math.max(8, H);
    const maxPix = isCoarseDevice ? 360000 : 690000;
    const maxIH = isCoarseDevice ? 520 : 620;
    const minTexel = Math.min(dw, dh) < 520 ? 1.45 : 2;
    const texel = Math.max(minTexel, Math.sqrt((dw * dh) / maxPix), Math.min(dw, dh) / maxIH);
    let ih = Math.round((dh / texel) * cwQuality);
    ih = Math.max(ih, Math.min(dh, 240));
    let iw = Math.max(8, Math.round((dw * ih) / dh));
    if (iw > 1500) { ih = Math.round((ih * 1500) / iw); iw = 1500; }
    return { sw: iw, sh: ih };
  }

  // 場景解析度:放大時像素變粗(手機一個場景像素約 2.5 個螢幕像素),放大到 >2x 起把場景高度慢慢加到 1.5 倍(四捨五入到 1/8 級距,避免一直重配 FBO)
  let sceneBoostOn = true;
  function sceneTargetHeight() {
    const base = qualityHigh ? (isCoarseDevice ? 320 : 400) : 260;
    if (!qualityHigh || !sceneBoostOn) return base;
    const f = Math.round(Math.max(1, Math.min(1.5, 1 + (curScale - 2) * 0.25)) * 8) / 8;
    return Math.round(base * f);
  }

  let cssW = 800, cssH = 500, dpr = 1, W = 800, H = 500;
  let curScale = 1.5, shakeX = 0, shakeY = 0, elapsed = 0, qualityHigh = true;

  // Derived per-frame 3D camera basis
  let camPos = [0, 30, 0], renderCamPos = [0, 30, 0], camRight = [1, 0, 0], camUp = [0, 1, 0], camBack = [0, 0, 1];
  let camDist = 60, focalPx = 700, prinX = 400, prinY = 276;
  // Unshaken basis for accurate pointer unprojection
  let uPrinX = 400, uPrinY = 276;

  function updateCameraBasis(scale, w, h, sx = 0, sy = 0) {
    cssW = Math.max(1, w);
    cssH = Math.max(1, h);
    curScale = Math.max(0.2, scale || 1);
    shakeX = sx;
    shakeY = sy;

    const aspect = cssW / Math.max(1, cssH);
    const tanHalfFovY = Math.tan(verticalFovDeg(FOV_X_DEG, aspect) * Math.PI / 360);
    focalPx = (cssH * 0.5) / tanHalfFovY;
    camDist = focalPx / (WORLD_TO_LOGICAL * curScale);
    {
      const sceneTargetH = (cwOn && cwReady) ? (sceneH || cwInternalSize().sh) : sceneTargetHeight();
      meshDensity = (Math.min(sceneTargetH, cssH * 2) / cssH) * WORLD_TO_LOGICAL * curScale;
      const want = meshLod ? meshDensity >= MESH_LOD_OFF : meshDensity >= MESH_LOD_ON;
      if (want !== meshLod) { meshLod = want; smapDirty = true; }
    }

    const cb = YAW_C, sb = YAW_S;
    const cp = Math.cos(camPitch), sp = Math.sin(camPitch);

    const baseH = terrainHeight(camX, camZ);
    const ty = baseH + camLiftY;

    let px = camX + cb * cp * camDist;
    let py = ty + sp * camDist;
    let pz = camZ + sb * cp * camDist;

    // Prevent camera arm from clipping into foreground 3D crags at low horizon pitch
    let reqPy = py;
    for (const u of [0.38, 0.68, 1.0]) {
      const sx2 = camX + (px - camX) * u;
      const sz2 = camZ + (pz - camZ) * u;
      const clearance = terrainHeight(sx2, sz2) + (u < 0.99 ? 2.4 : 3.2);
      const wantAtEnd = ty + (clearance - ty) / u;
      if (wantAtEnd > reqPy) reqPy = wantAtEnd;
    }
    py = reqPy;

    const dx = px - camX, dy = py - ty, dz = pz - camZ;
    const dl = Math.hypot(dx, dy, dz) || 1;
    camPos = [px, py, pz];
    camBack = [dx / dl, dy / dl, dz / dl];
    // Keep right strictly horizontal so 2D billboards never Dutch-roll
    camRight = [sb, 0, -cb];
    camUp = [
      camBack[1] * camRight[2] - camBack[2] * camRight[1],
      camBack[2] * camRight[0] - camBack[0] * camRight[2],
      camBack[0] * camRight[1] - camBack[1] * camRight[0],
    ];
    const ul = Math.hypot(camUp[0], camUp[1], camUp[2]) || 1;
    camUp[0] /= ul; camUp[1] /= ul; camUp[2] /= ul;

    // Architectural off-axis lens shift at low horizon tilts so sunset sky & clouds open up above the village
    const lowTilt = Math.max(0, Math.min(1, (0.50 - camPitch) / 0.30));
    uPrinX = cssW * 0.5;
    uPrinY = cssH * 0.5 + 24 + lowTilt * cssH * 0.13;
    prinX = uPrinX + shakeX;
    prinY = uPrinY + shakeY;

    // Cinderwatch 相機像素網格對齊（90-main.js）：渲染相機鎖在整數場景紋素，殘餘量交給 CW_UP_FS 平滑補償
    if (cwOn && cwReady && cwSnapOn) {
      const sh = sceneH || cwInternalSize().sh;
      cwPxWorld = (camDist / Math.max(1, focalPx)) * (cssH / Math.max(1, sh));
      const ux = (camPos[0] * camRight[0] + camPos[1] * camRight[1] + camPos[2] * camRight[2]) / cwPxWorld;
      const uy = (camPos[0] * camUp[0] + camPos[1] * camUp[1] + camPos[2] * camUp[2]) / cwPxWorld;
      const sxSnap = Math.round(ux), sySnap = Math.round(uy);
      cwSub[0] = ux - sxSnap;
      cwSub[1] = uy - sySnap;
      cwDitherOfs[0] = ((sxSnap % 8) + 8) % 8;
      cwDitherOfs[1] = ((sySnap % 8) + 8) % 8;
      const ox = cwSub[0] * cwPxWorld, oy = cwSub[1] * cwPxWorld;
      renderCamPos = [
        camPos[0] - camRight[0] * ox - camUp[0] * oy,
        camPos[1] - camRight[1] * ox - camUp[1] * oy,
        camPos[2] - camRight[2] * ox - camUp[2] * oy,
      ];
    } else {
      cwSub[0] = cwSub[1] = 0;
      cwDitherOfs[0] = cwDitherOfs[1] = 0;
      cwPxWorld = (camDist / Math.max(1, focalPx)) * (cssH / Math.max(1, sceneH || 400));
      renderCamPos = camPos;
    }
  }

  function isOccluded3D(wx, wz, liftWorld = 1.6, graceDist = 2.8) {
    const ty = terrainHeight(wx, wz) + liftWorld;
    const dx = wx - camPos[0], dy = ty - camPos[1], dz = wz - camPos[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= graceDist + 1.5) return false;
    const endT = (dist - graceDist) / dist;
    const startT = Math.min(endT * 0.5, 1.5 / dist);
    const STEPS = 34;
    for (let i = 1; i <= STEPS; i++) {
      const u = startT + ((endT - startT) * i) / STEPS;
      const rx = camPos[0] + dx * u;
      const ry = camPos[1] + dy * u;
      const rz = camPos[2] + dz * u;
      if (terrainHeight(rx, rz) > ry + 0.30) return true;
    }
    return false;
  }

  function project3D(wx, wy, wz, withShake = true) {
    const dx = wx - camPos[0], dy = wy - camPos[1], dz = wz - camPos[2];
    const vx = dx * camRight[0] + dy * camRight[1] + dz * camRight[2];
    const vy = dx * camUp[0] + dy * camUp[1] + dz * camUp[2];
    const rawVz = -(dx * camBack[0] + dy * camBack[1] + dz * camBack[2]);
    const behind = rawVz <= 0.35;
    const vz = behind ? 0.35 : rawVz;
    const px = (withShake ? prinX : uPrinX) + (vx / vz) * focalPx;
    const py = (withShake ? prinY : uPrinY) - (vy / vz) * focalPx;
    const pScale = curScale * Math.max(0.24, Math.min(2.35, camDist / vz));
    return { x: px, y: py, vz: rawVz, s: pScale, behind };
  }

  function screenPoint(wx, wz, liftLogical = 0) {
    const wy = terrainHeight(wx, wz) + (liftLogical * 8) / WORLD_TO_LOGICAL;
    return project3D(wx, wy, wz, true);
  }

  function unproject(sx, sy) {
    const ndcX = (sx - uPrinX) / focalPx;
    const ndcY = (uPrinY - sy) / focalPx;
    let rx = -camBack[0] + camRight[0] * ndcX + camUp[0] * ndcY;
    let ry = -camBack[1] + camRight[1] * ndcX + camUp[1] * ndcY;
    let rz = -camBack[2] + camRight[2] * ndcX + camUp[2] * ndcY;
    const rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl; ry /= rl; rz /= rl;

    // Raycast against CPU 3D heightfield
    if (ry < -0.008) {
      let tMin = Math.max(0.2, camPos[1] > H_MAX ? (H_MAX - camPos[1]) / ry : 0.2);
      let tMax = Math.min(480, -camPos[1] / ry + 6.0);
      if (tMax < tMin) tMax = tMin + 120;
      const STEPS = 56;
      const dt = (tMax - tMin) / STEPS;
      let prevT = tMin;
      for (let i = 1; i <= STEPS; i++) {
        const t = tMin + dt * i;
        const px = camPos[0] + rx * t, py = camPos[1] + ry * t, pz = camPos[2] + rz * t;
        const th = terrainHeight(px, pz);
        if (py <= th) {
          let a = prevT, b = t;
          for (let k = 0; k < 5; k++) {
            const m = 0.5 * (a + b);
            if (camPos[1] + ry * m <= terrainHeight(camPos[0] + rx * m, camPos[2] + rz * m)) b = m;
            else a = m;
          }
          const ht = 0.5 * (a + b);
          return { x: camPos[0] + rx * ht, z: camPos[2] + rz * ht, sx, sy };
        }
        prevT = t;
      }
    }
    // Fallback if clicking high in the sky: project onto target elevation plane along horizontal ray
    const refY = terrainHeight(camX, camZ);
    const tFallback = ry < -1e-4 ? Math.min(220, (refY - camPos[1]) / ry) : 140;
    return { x: camPos[0] + rx * tFallback, z: camPos[2] + rz * tFallback, sx, sy };
  }

  // Camera controls
  function clampTarget() {
    const pad = 10;
    targetX = Math.max(WORLD.minX - pad, Math.min(WORLD.maxX + pad, targetX));
    targetZ = Math.max(WORLD.minZ - pad, Math.min(WORLD.maxZ + pad, targetZ));
  }

  function panByScreen(dxCss, dyCss) {
    const cb = YAW_C, sb = YAW_S;
    const invW = 1 / (WORLD_TO_LOGICAL * curScale);
    const invH = invW / Math.max(0.28, Math.sin(camPitch));
    // Screen right = [sb, -cb]; Screen down = [cb, sb]
    targetX -= dxCss * invW * sb + dyCss * invH * cb;
    targetZ -= -dxCss * invW * cb + dyCss * invH * sb;
    clampTarget();
    camX = targetX;
    camZ = targetZ;
  }

  function shiftTarget(dWx, dWz) {
    if (!Number.isFinite(dWx) || !Number.isFinite(dWz)) return;
    targetX += dWx;
    targetZ += dWz;
    clampTarget();
    camX = targetX;
    camZ = targetZ;
  }

  function setTarget(wx, wz, liftY = 0, snap = false) {
    targetX = wx;
    targetZ = wz;
    targetLiftY = liftY;
    clampTarget();
    if (snap) {
      camX = targetX;
      camZ = targetZ;
      camLiftY = targetLiftY;
    }
  }

  function stepCamera(dt) {
    const k = 1 - Math.exp(-Math.max(0.016, dt || 0.016) * 8.5);
    camX += (targetX - camX) * k;
    camZ += (targetZ - camZ) * k;
    camLiftY += (targetLiftY - camLiftY) * k;
    camPitch += (targetPitch - camPitch) * Math.min(1, k * 1.25);
  }

  // 俯仰:夾在 PITCH_MIN~PITCH_MAX;snap = 立刻到位(拉桿拖曳、雙指手勢),否則平滑跟過去
  function setPitch(rad, snap = false) {
    if (!Number.isFinite(rad)) return Math.round((targetPitch * 180) / Math.PI);
    targetPitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, rad));
    if (snap) camPitch = targetPitch;
    return Math.round((targetPitch * 180) / Math.PI);
  }
  function tiltBy(dPitch, snap = false) { return setPitch(targetPitch + dPitch, snap); }

  function resetAngle() {
    targetPitch = DEFAULT_PITCH;
  }

  // 把世界方向 (dx, dz) 換成預設等角(+45°)下的 (dx', dz'),dir4.js 與 pixelfx 的方向規則用;方位角固定,所以這就是個固定旋轉
  function rotDir(dx, dz) {
    const cb = YAW_C, sb = YAW_S;
    const ur = dx * sb - dz * cb; // along screen right
    const ud = dx * cb + dz * sb; // along screen down
    const s = Math.SQRT1_2;
    return { x: (ur + ud) * s, z: (ud - ur) * s, right: ur, down: ud };
  }

  function dirFromScreen(sx, sy) {
    const cb = YAW_C, sb = YAW_S;
    const ux = sx / 9, uy = sy / 4.5;
    return { x: ux * sb + uy * cb, z: -ux * cb + uy * sb };
  }

  function screenVec(dx, dz) {
    const cb = YAW_C, sb = YAW_S;
    const sx = (dx * sb - dz * cb) * 9;
    const sy = (dx * cb + dz * sb) * 9 * Math.max(0.25, Math.sin(camPitch));
    const l = Math.hypot(sx, sy) || 1;
    return { x: sx / l, y: sy / l };
  }

  // ============================================================================
  // WEBGL2 RESOURCES & PIPELINES
  // ============================================================================
  let MAXU = 14, MAXT = 4096, lost = false;
  let terrainProg, blitProg, postProg, shadowProg, spriteProg, decalProg, depthSpriteProg;
  let decalU = null, depthSpriteU = null;
  let emptyVao, spriteVao, spriteBuf, shadowVao, shadowBuf;
  let terrainTex, detailTex, maxMipTex, cloudTex, groundTex = null, villageTex = null;
  let hasGroundTex = false, hasVillageTex = false;
  let groundBox = [0, 0, 1, 1], villageBox = [0, 0, 1, 1];
  let sceneFbo = null, sceneColorTex = null, sceneMetaTex = null, sceneW = 0, sceneH = 0, sceneIsHdr = false;
  let shadowFbo = null, shadowFboTex = null, shadowW = 0, shadowH = 0, shadowFboEntry = null;
  let compFbo = null, compColorTex = null, compDepthTex = null, compW = 0, compH = 0;

  // Cinderwatch WebGL2 資源：11 層材質陣列、GPU 3D 天氣實例緩衝、6 段 HDR 後製 FBO 鏈
  let cwTexA = null, cwTexH = null;
  let cwWeatherProg = null, cwWeatherU = null, cwWeatherVao = null, cwWeatherBuf = null;
  const CW_WEATHER_N = 2600;
  let cwAtmoProg = null, cwAtmoU = null;
  let cwDofProg = null, cwDofU = null;
  let cwBrightProg = null, cwBrightU = null;
  let cwBlurProg = null, cwBlurU = null;
  let cwCompProg = null, cwCompU = null;
  let cwUpProg = null, cwUpU = null;
  let cwFboW = 0, cwFboH = 0, cwFboHdr = false;
  let cwAtmoFbo = null, cwAtmoTex = null;
  let cwLitFbo = null, cwLitColorTex = null, cwLitDepthTex = null;
  let cwDofFbo = null, cwDofTex = null;
  let cwBloomAFbo = null, cwBloomATex = null, cwBloomA2Fbo = null, cwBloomA2Tex = null, cwBW = 0, cwBH = 0;
  let cwBloomBFbo = null, cwBloomBTex = null, cwBloomB2Fbo = null, cwBloomB2Tex = null, cwCW = 0, cwCH = 0;
  let cwFinalFbo = null, cwFinalTex = null;
  let dofStrength = 1;   // 景深(移軸散景 + 暖陽光暈)強度:0 = 關,1 = 原本強度,最多 DOF_MAX
  let ditherOn = false;   // 預設關:硬色階,沒有 Bayer 顆粒
  const pointPosArr = new Float32Array(12 * 4);
  const pointColArr = new Float32Array(12 * 3), pointColSrc = new Float32Array(12 * 3);   // src = 世界給的原色,arr = 乘上日夜增益後上傳的
  let pointLightCount = 0;
  let white = null;

  // ============================================================================
  // 真 3D 建築與地圖物件(白皮書 §5)
  // 建築:每種一個原型(本地座標)放在同一個 VBO,每棟一次 draw(uniform 給位置)。
  // 地圖物件:全部烘進一個世界座標的靜態 VBO,一次 draw。兩者都只在內容改變時重建,平常每幀零配置。
  // ============================================================================
  const MESH3D_OFF = /[?&]mesh3d=0\b/.test(globalThis.location?.search || '');
  let meshOn = !MESH3D_OFF, meshReady = false;
  // 遠景退回立牌(LOD):網格畫在低解析場景 FBO 裡,拉太遠時一棟房子只剩十幾個像素、會糊成一團;
  // 那時改回原本的 2D 立牌(全解析度畫)。門檻用「場景每世界單位幾個像素」,上下留遲滯避免在門檻附近閃。
  let meshLod = true, meshDensity = 0;
  const MESH_LOD_ON = 5.0, MESH_LOD_OFF = 4.3;
  const meshLive = () => meshOn && meshReady && meshLod;
  let meshProg = null, smapProg = null, meshU = null, smapU = null;
  let protoVao = null, protoBuf = null, decorVao = null, decorBuf = null;
  let sceneDepthRb = null, smapFbo = null, smapTex = null, smapSize = 0;
  const protos = new Map();          // kind → {first, count, min, max, hull, anchors}
  let protoDirty = true;
  let bldList = [], bldKey = null;   // [{id, kind, x, y, z, s}]
  const bldById = new Map();
  let decorKeySeen = null, decorCount = 0, decorBounds = null, decorDirty = true, decorItems = [];
  let smapDirty = true;
  const sunMat = new Float32Array(16);
  let smapBias = 0.002;
  let ghost = null;                  // {kind, x, y, z}
  const rectCache = new Map();
  let meshStat = { protos: 0, protoVerts: 0, decor: 0, decorVerts: 0, buildings: 0, smapRenders: 0, rebuilds: 0, fadedBuildings: 0 };

  function meshLoc(prog, names) {
    const o = {};
    for (const n of names) o[n] = gl.getUniformLocation(prog, n);
    return o;
  }
  function initMeshes() {
    meshReady = false;
    [meshProg, smapProg] = compileProgramsBatch([
      [MESH_VS, MESH_FS],
      [SMAP_VS, SMAP_FS],
    ]);
    meshU = meshLoc(meshProg, ['uXf', 'uRot', 'uCamPos', 'uCamRight', 'uCamUp', 'uCamBack', 'uFullSize', 'uPrincipal', 'uFocalPx',
      'uSunDir', 'uTime', 'uWind', 'uGhost', 'uFade', 'uCW', 'uBump', 'uPointCount', 'uPointPos', 'uPointCol', 'uSunMat', 'uSmapP',
      'uTerrainTex', 'uCloudTex', 'uSmap', 'uCwTexA', 'uCwTexH', 'uNight', 'uNightBoost']);
    smapU = meshLoc(smapProg, ['uXf', 'uRot', 'uSunMat']);
    gl.useProgram(meshProg);
    gl.uniform1i(meshU.uTerrainTex, 0);
    gl.uniform1i(meshU.uCloudTex, 1);
    gl.uniform1i(meshU.uSmap, 2);
    gl.uniform1i(meshU.uCwTexA, 3);
    gl.uniform1i(meshU.uCwTexH, 4);
    gl.useProgram(terrainProg);
    gl.uniform1i(gl.getUniformLocation(terrainProg, 'uSmap'), 6);
    const mkVao = () => {
      const vao = gl.createVertexArray(), buf = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, MESH_STRIDE, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, MESH_STRIDE, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, MESH_STRIDE, 16);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, MESH_STRIDE, 20);
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 2, gl.SHORT, false, MESH_STRIDE, 24);
      gl.bindVertexArray(null);
      return [vao, buf];
    };
    [protoVao, protoBuf] = mkVao();
    [decorVao, decorBuf] = mkVao();
    sceneDepthRb = gl.createRenderbuffer();
    // 陰影圖:手機 1536、桌機 2048(深度 24 位元)
    smapSize = Math.min(isCoarseDevice ? 1536 : 2048, MAXT);
    smapTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, smapTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, smapSize, smapSize, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    smapFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, smapFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, smapTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) throw new Error('HD2D shadow-map FBO incomplete');
    uploadProtos();
    decorDirty = true; smapDirty = true; decorKeySeen = null; bldKey = null;
    meshReady = true;
  }

  // 建築原型:所有種類(含空地 plot)一次建好放進同一個 VBO
  function uploadProtos() {
    protos.clear();
    const kinds = [...BUILDING_KINDS];
    const models = kinds.map(k => [k, buildModel(k, 0)]).filter(([, m]) => m && m.count);
    let total = 0;
    for (const [, m] of models) total += m.count;
    const buf = new ArrayBuffer(total * MESH_STRIDE), u8 = new Uint8Array(buf);
    let o = 0;
    for (const [k, m] of models) {
      u8.set(new Uint8Array(interleaveMesh(m, k)), o * MESH_STRIDE);
      protos.set(k, { first: o, count: m.count, min: m.min, max: m.max, hull: m.hull, anchors: m.anchors || {} });
      o += m.count;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, protoBuf);
    gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    meshStat.protos = protos.size; meshStat.protoVerts = total;
    protoDirty = false;
  }
  function uploadDecor() {
    const items = [];
    for (const d of decorItems) {
      const kind = d.type, k = (DECOR_SCALE[kind] || 1) * (kind === 'fenceRail' ? 1 : (d.size || 1));
      const h = decorHash(d.x, d.z);
      let yaw = h * Math.PI * 2;
      if (kind === 'fenceRail') yaw = (d.variant || 0) ? 0 : Math.PI / 2;
      else if (FACE_CAMERA.has(kind)) yaw = -Math.PI / 4 + (h - 0.5) * 0.5;
      else if (kind === 'monument') yaw = 0;
      items.push({ kind, x: d.x, y: terrainHeight(d.x, d.z), z: d.z, yaw, scale: k, variant: kind === 'fenceRail' ? 0 : ((d.variant | 0) + Math.floor(h * 3)) % 3, size: d.size || 1 });
    }
    const baked = bakeStatic(items);
    gl.bindBuffer(gl.ARRAY_BUFFER, decorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, baked.count ? interleaveMesh(baked) : new ArrayBuffer(MESH_STRIDE), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    decorCount = baked.count;
    decorBounds = baked.count ? { min: baked.min, max: baked.max } : null;
    meshStat.decor = baked.n; meshStat.decorVerts = baked.count;
    decorDirty = false;
  }
  // pixel-world 每幀呼叫;key 沒變就什麼都不做
  function setMeshScene(bKey, bFn, dKey, dFn) {
    if (!meshReady) return;
    if (bKey !== bldKey) {
      bldKey = bKey;
      bldList = (bFn() || []).filter(b => BUILDING_KINDS.has(b.kind)).map(b => ({ ...b, y: terrainHeight(b.x, b.z), s: b.s || 1 }));
      bldById.clear();
      for (const b of bldList) bldById.set(b.id, b);
      smapDirty = true; meshStat.rebuilds++;
    }
    const dk = dKey + '#' + pondSig;
    if (dk !== decorKeySeen) {
      decorKeySeen = dk;
      decorItems = (dFn() || []).filter(d => MESH_DECOR.has(d.type) && !d.walk && !d.regionSign);
      uploadDecor(); smapDirty = true; meshStat.rebuilds++;
    }
    meshStat.buildings = bldList.length;
  }
  function setGhost(kind, x, z, s = 1) {
    ghost = meshLive() && BUILDING_KINDS.has(kind) ? { kind, x, z, y: terrainHeight(x, z), s } : null;
  }
  // 陰影圖的正交投影:涵蓋所有網格的範圍(地圖物件 + 建築)
  function updateSunMat() {
    const f = [-SHADOW_SUN[0], -SHADOW_SUN[1], -SHADOW_SUN[2]];
    let r = [f[2], 0, -f[0]];
    const rl = Math.hypot(r[0], r[2]) || 1; r = [r[0] / rl, 0, r[2] / rl];
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    const addBox = (a, b) => {
      for (let i = 0; i < 8; i++) {
        const p = [(i & 1) ? b[0] : a[0], (i & 2) ? b[1] : a[1], (i & 4) ? b[2] : a[2]];
        const q = [r[0] * p[0] + r[1] * p[1] + r[2] * p[2], u[0] * p[0] + u[1] * p[1] + u[2] * p[2], f[0] * p[0] + f[1] * p[1] + f[2] * p[2]];
        for (let k = 0; k < 3; k++) { if (q[k] < mn[k]) mn[k] = q[k]; if (q[k] > mx[k]) mx[k] = q[k]; }
      }
    };
    if (decorBounds) addBox(decorBounds.min, decorBounds.max);
    for (const b of bldList) { const P = protos.get(b.kind); if (P) addBox([b.x + P.min[0] * b.s, b.y + P.min[1] * b.s, b.z + P.min[2] * b.s], [b.x + P.max[0] * b.s, b.y + P.max[1] * b.s, b.z + P.max[2] * b.s]); }
    if (!Number.isFinite(mn[0])) return false;
    // 地形(接收者)可能比所有網格更靠近太陽:深度範圍往太陽那邊多留一段
    mn[0] -= 1; mn[1] -= 1; mn[2] -= 40; mx[0] += 1; mx[1] += 1; mx[2] += 2;
    const sx = 1 / (mx[0] - mn[0]), sy = 1 / (mx[1] - mn[1]), sz = 1 / (mx[2] - mn[2]);
    sunMat.set([
      r[0] * sx, u[0] * sy, f[0] * sz, 0,
      r[1] * sx, u[1] * sy, f[1] * sz, 0,
      r[2] * sx, u[2] * sy, f[2] * sz, 0,
      -mn[0] * sx, -mn[1] * sy, -mn[2] * sz, 1,
    ]);
    smapBias = 0.10 * sz + 1.5 / smapSize;   // 0.1 世界單位 + 1.5 個像素的深度偏移
    return true;
  }
  function drawMeshes(U, withGhost, fadeMap = null) {
    gl.uniform2f(U.uRot, 1, 0);
    if (U.uFade) gl.uniform1f(U.uFade, 1);
    if (decorCount) {
      gl.bindVertexArray(decorVao);
      gl.uniform4f(U.uXf, 0, 0, 0, 1);
      gl.drawArrays(gl.TRIANGLES, 0, decorCount);
      draws++;
    }
    gl.bindVertexArray(protoVao);
    for (const b of bldList) {
      const P = protos.get(b.kind);
      if (!P) continue;
      if (U.uFade) gl.uniform1f(U.uFade, fadeMap?.get(b.id) ?? 1);
      gl.uniform4f(U.uXf, b.x, b.y, b.z, b.s);
      gl.drawArrays(gl.TRIANGLES, P.first, P.count);
      draws++;
    }
    if (withGhost && ghost) {
      const P = protos.get(ghost.kind);
      if (P) {
        gl.uniform1f(U.uGhost, 1);
        if (U.uFade) gl.uniform1f(U.uFade, 1);
        gl.uniform4f(U.uXf, ghost.x, ghost.y, ghost.z, ghost.s);
        gl.drawArrays(gl.TRIANGLES, P.first, P.count);
        gl.uniform1f(U.uGhost, 0);
        draws++;
      }
    }
    gl.bindVertexArray(null);
  }
  function renderShadowMap() {
    smapDirty = false;
    if (!updateSunMat()) return;
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, smapFbo);
    gl.viewport(0, 0, smapSize, smapSize);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(smapProg);
    gl.uniformMatrix4fv(smapU.uSunMat, false, sunMat);
    drawMeshes(smapU, false);
    gl.disable(gl.DEPTH_TEST);
    meshStat.smapRenders++;
  }
  const meshActive = () => meshLive() && (decorCount > 0 || bldList.length > 0 || !!ghost);
  function bindSmapUniforms(prog, U) {
    const on = meshActive() ? 1 : 0;
    gl.uniform1f(gl.getUniformLocation(prog, 'uDither'), ditherOn ? 1 : 0);
    if (U) { gl.uniformMatrix4fv(U.uSunMat, false, sunMat); gl.uniform4f(U.uSmapP, 1 / Math.max(1, smapSize), smapBias, on, 0); }
    else {
      gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uSunMat'), false, sunMat);
      gl.uniform4f(gl.getUniformLocation(prog, 'uSmapP'), 1 / Math.max(1, smapSize), smapBias, on, 0);
    }
  }
  function renderMeshPass() {
    const cwActive = cwOn && cwReady;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(meshProg);
    const U = meshU;
    gl.uniform3fv(U.uCamPos, cwActive ? renderCamPos : camPos);
    gl.uniform3fv(U.uCamRight, camRight);
    gl.uniform3fv(U.uCamUp, camUp);
    gl.uniform3fv(U.uCamBack, camBack);
    gl.uniform2f(U.uFullSize, cssW, cssH);
    gl.uniform2f(U.uPrincipal, prinX, prinY);
    gl.uniform1f(U.uFocalPx, focalPx);
    gl.uniform3fv(U.uSunDir, SUN_DIR);
    gl.uniform1f(U.uTime, elapsed);
    gl.uniform1f(U.uWind, cwReducedMotion ? 0.0 : (cwRainOn ? 1.45 : 1.0));
    gl.uniform1f(U.uGhost, 0);
    gl.uniform1f(U.uCW, cwActive ? 1.0 : 0.0);
    gl.uniform1f(U.uBump, cwBumpScale);
    gl.uniform1f(U.uNight, nightAmount);
    gl.uniform1f(U.uNightBoost, nightBright);
    gl.uniform1i(U.uPointCount, pointLightCount);
    if (pointLightCount > 0) { gl.uniform4fv(U.uPointPos, pointPosArr); gl.uniform3fv(U.uPointCol, pointColArr); }
    bindSmapUniforms(meshProg, U);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, terrainTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, cloudTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, smapTex);
    if (cwTexA && cwTexH) {
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D_ARRAY, cwTexA);
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D_ARRAY, cwTexH);
    }
    drawMeshes(U, true, (!cwActive && octopathOn && octopathStrength > 0.01) ? buildingFadeMap() : null);
    gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
  }
  // 建築在畫面上的範圍(CSS px):把模型輪廓點投影到螢幕取外框。每幀快取。
  function meshRect(id) {
    if (!meshLive()) return null;
    if (rectCache.has(id)) return rectCache.get(id);
    const b = bldById.get(id), P = b && protos.get(b.kind);
    let out = null;
    if (P) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
      const H = P.hull;
      for (let i = 0; i < H.length; i += 3) {
        const q = project3D(b.x + H[i] * b.s, b.y + H[i + 1] * b.s, b.z + H[i + 2] * b.s, true);
        if (q.behind) continue;
        n++;
        if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
      }
      if (n) out = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    rectCache.set(id, out);
    return out;
  }

  function worldSpriteRects() {
    const out = [], F = mainList.f;
    for (let i = 0; i < mainList.n; i++) {
      const o = i * SPRITE_FL;
      if (F[o + 22] < 0.5) continue; // world-space only; UI overlays never fade buildings
      const x = F[o + 4], y = F[o + 5], ax = F[o], ay = F[o + 1], bx = F[o + 2], by = F[o + 3];
      const x0 = Math.min(x, x + ax, x + bx, x + ax + bx);
      const x1 = Math.max(x, x + ax, x + bx, x + ax + bx);
      const y0 = Math.min(y, y + ay, y + by, y + ay + by);
      const y1 = Math.max(y, y + ay, y + by, y + ay + by);
      if (x1 - x0 < 6 || y1 - y0 < 10 || x1 - x0 > 120 || y1 - y0 > 140) continue;
      out.push({ x0, y0, x1, y1, vz: F[o + 20] });
    }
    return out;
  }

  function buildingFadeMap() {
    const rects = worldSpriteRects(), map = new Map();
    meshStat.fadedBuildings = 0;
    if (!rects.length) return map;
    for (const b of bldList) {
      const r = meshRect(b.id);
      if (!r) continue;
      const p = project3D(b.x, b.y + b.s * 1.5, b.z, true);
      if (p.behind) continue;
      let best = 0;
      for (const s of rects) {
        if (p.vz > s.vz - 0.5) continue; // building is behind the sprite
        const w = Math.max(0, Math.min(r.x + r.w, s.x1) - Math.max(r.x, s.x0));
        const h = Math.max(0, Math.min(r.y + r.h, s.y1) - Math.max(r.y, s.y0));
        const ratio = (w * h) / Math.max(1, Math.min(r.w * r.h, (s.x1 - s.x0) * (s.y1 - s.y0)));
        if (ratio > best) best = ratio;
      }
      if (best > 0.30) {
        map.set(b.id, 0.82 + 0.13 * (1 - Math.min(1, best * 2.0)));
        meshStat.fadedBuildings++;
      }
    }
    return map;
  }
  function meshAnchor(id, name) {
    const b = bldById.get(id), P = b && protos.get(b.kind), a = P && P.anchors[name];
    if (!a) return null;
    return project3D(b.x + a[0] * b.s, b.y + a[1] * b.s, b.z + a[2] * b.s, true);
  }

  // 2026-11-29 夜間燈火:白天燈籠/爐火收一點(日照本來就亮),深夜放大照亮窗下與街道
  function lampGain() {
    const n = Math.max(0, Math.min(1, nightAmount));
    // 白天 0.62(日照本來就亮)、深夜 0.62 → 允許最大值 1.60 之間用亮度拉桿內插
    const night = 0.62 + (NIGHT_BRIGHT_MAX.lamp - 0.62) * Math.max(0, Math.min(1, nightBright));
    return 0.62 + (night - 0.62) * n;
  }
  function applyLampGain() {
    const g = lampGain();
    for (let i = 0; i < pointLightCount * 3; i++) pointColArr[i] = pointColSrc[i] * g;
  }
  function setNightBright(v) {
    const n = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.35;
    if (Math.abs(n - nightBright) > 0.004) { nightBright = n; applyLampGain(); }
    return nightBright;
  }
  const getNightBright = () => nightBright;
  function setNightAmount(v) {
    const n = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
    if (Math.abs(n - nightAmount) > 0.004) {
      nightAmount = n;
      const k = Math.max(0, Math.min(1, n * NIGHT_MUL_MAX));
      for (let i = 0; i < 3; i++) nightMul[i] = 1 + (NIGHT_MUL_RGB[i] - 1) * k;
      applyLampGain();
    }
    return nightAmount;
  }
  const getNightAmount = () => nightAmount;

  function setPointLights(lights) {
    const n = Math.min(12, Array.isArray(lights) ? lights.length : 0);
    pointLightCount = n;
    for (let i = 0; i < n; i++) {
      const L = lights[i];
      const wy = terrainHeight(L.x, L.z) + (L.lift ?? 1.45);
      pointPosArr[i * 4 + 0] = L.x;
      pointPosArr[i * 4 + 1] = wy;
      pointPosArr[i * 4 + 2] = L.z;
      pointPosArr[i * 4 + 3] = L.r || 6.0;
      pointColSrc[i * 3 + 0] = L.cr ?? 1.0;
      pointColSrc[i * 3 + 1] = L.cg ?? 0.78;
      pointColSrc[i * 3 + 2] = L.cb ?? 0.42;
    }
    applyLampGain();
  }

  let texMap = new WeakMap();
  let rgbaTexMap = new WeakMap();
  let depthTexMap = new WeakMap();
  const reg = new Set();
  let bytes = 0, frame = 0, uploads = 0, draws = 0, inst = 0;
  const BUDGET = budgetMB * 1048576, uns = {};
  const miss = k => { uns[k] = (uns[k] || 0) + 1; };

  function compileProgramsBatch(defs) {
    const items = defs.map(([vsSrc, fsSrc]) => {
      const vs = gl.createShader(gl.VERTEX_SHADER);
      gl.shaderSource(vs, vsSrc);
      gl.compileShader(vs);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(fs, fsSrc);
      gl.compileShader(fs);
      const p = gl.createProgram();
      gl.attachShader(p, vs);
      gl.attachShader(p, fs);
      gl.linkProgram(p);
      return { vs, fs, p };
    });
    return items.map(({ vs, fs, p }) => {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
        if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) throw new Error('HD2D shader error: ' + gl.getShaderInfoLog(vs));
        if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) throw new Error('HD2D shader error: ' + gl.getShaderInfoLog(fs));
        throw new Error('HD2D link error: ' + gl.getProgramInfoLog(p));
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return p;
    });
  }
  function compileProgram(vsSrc, fsSrc) {
    return compileProgramsBatch([[vsSrc, fsSrc]])[0];
  }

  function uploadWorldTextures() {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    if (!terrainTex) terrainTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, terrainTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, MAP_RES, MAP_RES, 0, gl.RGBA, gl.UNSIGNED_BYTE, worldData.terrainRGBA);

    if (!detailTex) detailTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, detailTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, MAP_RES, MAP_RES, 0, gl.RGBA, gl.UNSIGNED_BYTE, worldData.detailRGBA);

    if (maxMipTex) gl.deleteTexture(maxMipTex);
    maxMipTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, maxMipTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, worldData.mipLevels.length - 1);
    for (let lvl = 0; lvl < worldData.mipLevels.length; lvl++) {
      const r = MAP_RES >>> lvl;
      gl.texImage2D(gl.TEXTURE_2D, lvl, gl.R8, r, r, 0, gl.RED, gl.UNSIGNED_BYTE, worldData.mipLevels[lvl]);
    }

    if (!cloudTex) cloudTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, cloudTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, worldData.CLOUD_RES, worldData.CLOUD_RES, 0, gl.RGBA, gl.UNSIGNED_BYTE, worldData.cloudRGBA);

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }

  function syncGroundCanvases(groundCanvas, gBox, villageCanvas, vBox, ponds = []) {
    if (lost) return;
    const pSig = JSON.stringify(ponds || []);
    if (pSig !== pondSig) {
      pondSig = pSig;
      worldData = buildWorldData(ponds);
      uploadWorldTextures();
    }
    groundBox = gBox;
    villageBox = vBox;

    if (groundCanvas && groundCanvas.width > 0 && groundCanvas.height > 0) {
      const cap = Math.min(MAXT, 4096);
      let src = groundCanvas;
      if (src.width > cap || src.height > cap) {
        const sc = Math.min(cap / src.width, cap / src.height);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(src.width * sc));
        c.height = Math.max(1, Math.round(src.height * sc));
        const cx = c.getContext('2d');
        cx.imageSmoothingEnabled = true;
        cx.drawImage(src, 0, 0, c.width, c.height);
        src = c;
      }
      if (!groundTex) groundTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, groundTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      if (src !== groundCanvas) src.width = src.height = 0;
      hasGroundTex = true;
    }

    if (villageCanvas && villageCanvas.width > 0 && villageCanvas.height > 0) {
      if (!villageTex) villageTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, villageTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, villageCanvas);
      hasVillageTex = true;
    }
  }

  function mkTex(src, x, y, w, h, fw, fh, repeat) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (src instanceof Uint8Array) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
    } else if (x || y || w !== fw || h !== fh) {
      let ok = false;
      try {
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
        ok = gl.getError() === gl.NO_ERROR;
      } catch { ok = false; }
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      if (!ok) {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(src, x, y, w, h, 0, 0, w, h);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
        c.width = c.height = 0;
      }
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    }
    uploads++;
    return t;
  }

  const srcSize = s => [s.naturalWidth ?? s.width ?? 0, s.naturalHeight ?? s.height ?? 0];

  function entry(src, repeat = false) {
    if (!src || lost) return null;
    if (src.complete === false) return null;
    const [w, h] = srcSize(src);
    if (!(w > 0 && h > 0)) return null;
    let r = texMap.get(src);
    if (!r) { r = {}; texMap.set(src, r); }
    const k = repeat ? 'rep' : 'clamp';
    let e = r[k];
    if (e && !e.dead && e.w === w && e.h === h) { e.used = frame; return e; }
    if (e) free(e);
    e = { w, h, used: frame, bytes: w * h * 4, tex: null, tiles: null, dead: false };
    try {
      if (w <= MAXT && h <= MAXT) {
        e.tex = mkTex(src, 0, 0, w, h, w, h, repeat);
      } else {
        if (repeat) { miss('repeatTooBig'); return null; }
        e.tiles = [];
        const TS = Math.min(MAXT, 4096);
        for (let y = 0; y < h; y += TS) {
          for (let x = 0; x < w; x += TS) {
            const tw = Math.min(TS, w - x), th = Math.min(TS, h - y);
            e.tiles.push({ x, y, w: tw, h: th, used: frame, tex: mkTex(src, x, y, tw, th, w, h, false) });
          }
        }
      }
    } catch (err) { miss('upload:' + (err?.name || 'error')); return null; }
    r[k] = e;
    reg.add(e);
    bytes += e.bytes;
    return e;
  }

  function free(e) {
    if (e.dead) return;
    e.dead = true;
    if (e.tex) gl.deleteTexture(e.tex);
    if (e.tiles) for (const t of e.tiles) gl.deleteTexture(t.tex);
    reg.delete(e);
    bytes -= e.bytes;
  }

  function ensureRgbaTex(src, rgbaU8, w, h, gen, dirtyRect) {
    let rec = rgbaTexMap.get(src);
    if (!rec) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      rec = { tex, w: 0, h: 0, gen: -1, bytes: 0 };
      rgbaTexMap.set(src, rec);
    }
    if (rec.gen !== gen || rec.w !== w || rec.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, rec.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      if (rec.w === w && rec.h === h) {
        if (dirtyRect && dirtyRect.x1 >= dirtyRect.x0 && dirtyRect.y1 >= dirtyRect.y0) {
          const x0 = Math.max(0, dirtyRect.x0 | 0), y0 = Math.max(0, dirtyRect.y0 | 0);
          const x1 = Math.min(w - 1, dirtyRect.x1 | 0), y1 = Math.min(h - 1, dirtyRect.y1 | 0);
          const rw = x1 - x0 + 1, rh = y1 - y0 + 1;
          if (rw === w && rh === h) {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaU8);
          } else {
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, w);
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, rw, rh, gl.RGBA, gl.UNSIGNED_BYTE, rgbaU8);
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
          }
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgbaU8);
        }
      } else {
        bytes += w * h * 4 - rec.bytes;
        rec.bytes = w * h * 4;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgbaU8);
        rec.w = w; rec.h = h;
      }
      rec.gen = gen;
      uploads++;
    }
    return rec;
  }

  function ensureDepthTex(src, depthBytes, w, h, gen, dirtyRect) {
    let rec = depthTexMap.get(src);
    if (!rec) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      rec = { tex, w: 0, h: 0, gen: -1, bytes: 0 };
      depthTexMap.set(src, rec);
    }
    if (rec.gen !== gen || rec.w !== w || rec.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, rec.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (rec.w === w && rec.h === h) {
        if (dirtyRect && dirtyRect.x1 >= dirtyRect.x0 && dirtyRect.y1 >= dirtyRect.y0) {
          const x0 = Math.max(0, dirtyRect.x0 | 0), y0 = Math.max(0, dirtyRect.y0 | 0);
          const x1 = Math.min(w - 1, dirtyRect.x1 | 0), y1 = Math.min(h - 1, dirtyRect.y1 | 0);
          const rw = x1 - x0 + 1, rh = y1 - y0 + 1;
          if (rw === w && rh === h) {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.UNSIGNED_BYTE, depthBytes);
          } else {
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, w);
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, rw, rh, gl.RED, gl.UNSIGNED_BYTE, depthBytes);
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
          }
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.UNSIGNED_BYTE, depthBytes);
        }
      } else {
        bytes += w * h - rec.bytes;
        rec.bytes = w * h;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, depthBytes);
        rec.w = w; rec.h = h;
      }
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      rec.gen = gen;
      uploads++;
    }
    return rec.tex;
  }

  function invalidate(src) {
    const r = src && texMap.get(src);
    if (!r) return;
    if (r.clamp) free(r.clamp);
    if (r.rep) free(r.rep);
    texMap.delete(src);
  }

  function release(src) {
    invalidate(src);
    const rr = src && rgbaTexMap.get(src);
    if (rr) {
      if (rr.tex) gl.deleteTexture(rr.tex);
      bytes -= rr.bytes || 0;
      rgbaTexMap.delete(src);
    }
    const dr = src && depthTexMap.get(src);
    if (dr) {
      if (dr.tex) gl.deleteTexture(dr.tex);
      bytes -= dr.bytes || 0;
      depthTexMap.delete(src);
    }
  }

  function evict() {
    if (bytes <= BUDGET || frame % 30) return;
    const old = [...reg].filter(e => frame - e.used > 90).sort((a, b) => a.used - b.used);
    for (const e of old) { if (bytes <= BUDGET * 0.8) break; free(e); }
  }

  function initCinderwatch() {
    cwReady = false;
    cwHdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

    // 上傳 11 層 64×64 程序化材質陣列（Nearest 反照率 + Linear 高度圖，各自產生 mipmap）
    const det = makeCwDetailTextures();
    const mkArrTex = (linear) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, det.width, det.height, det.layers, 0, gl.RGBA, gl.UNSIGNED_BYTE, det.data);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      return t;
    };
    cwTexA = mkArrTex(false);
    cwTexH = mkArrTex(true);

    // 平行批次編譯 Cinderwatch 7 支著色器（GPU 3D 天氣＋6 段線性 HDR 後製）
    [cwWeatherProg, cwAtmoProg, cwDofProg, cwBrightProg, cwBlurProg, cwCompProg, cwUpProg] = compileProgramsBatch([
      [CW_WEATHER_VS, CW_WEATHER_FS],
      [QUAD_VS, CW_ATMO_FS],
      [QUAD_VS, CW_DOF_FS],
      [QUAD_VS, CW_BRIGHT_FS],
      [QUAD_VS, CW_BLUR_FS],
      [QUAD_VS, CW_COMP_FS],
      [QUAD_VS, CW_UP_FS],
    ]);
    cwWeatherU = meshLoc(cwWeatherProg, [
      'uTime', 'uFade', 'uCenter', 'uCamPos', 'uCamRight', 'uCamUp', 'uCamBack', 'uFullSize', 'uPrincipal', 'uFocalPx',
      'uPointCount', 'uPointPos', 'uPointCol', 'uAmb', 'uN',
      'uVelA', 'uVelB', 'uSwayA', 'uSwayB', 'uSizeA', 'uSizeB', 'uColA', 'uColB', 'uAlA', 'uAlB', 'uYA', 'uYB',
    ]);
    // 2,600 顆天氣粒子實例種子（Mulberry32 決定性亂數，與 Cinderwatch 41-weather.js 一致）
    const seed = new Float32Array(CW_WEATHER_N * 4);
    let rs = 4242 >>> 0;
    const rng = () => {
      rs = (rs + 0x6D2B79F5) | 0;
      let t = Math.imul(rs ^ (rs >>> 15), 1 | rs);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < CW_WEATHER_N; i++) {
      seed[i * 4] = rng();
      seed[i * 4 + 1] = rng();
      seed[i * 4 + 2] = rng();
      seed[i * 4 + 3] = (i + 0.5) / CW_WEATHER_N;
    }
    cwWeatherVao = gl.createVertexArray();
    cwWeatherBuf = gl.createBuffer();
    gl.bindVertexArray(cwWeatherVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cwWeatherBuf);
    gl.bufferData(gl.ARRAY_BUFFER, seed, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);

    cwAtmoU = meshLoc(cwAtmoProg, [
      'tColor', 'tMeta', 'uCamPos', 'uCamRight', 'uCamUp', 'uCamBack', 'uFullSize', 'uPrincipal', 'uFocalPx',
      'uPx', 'uPointCount', 'uPointPos', 'uPointCol', 'uMistAmb', 'uMist', 'uAO', 'uDither', 'uWind',
    ]);
    gl.useProgram(cwAtmoProg);
    gl.uniform1i(cwAtmoU.tColor, 0);
    gl.uniform1i(cwAtmoU.tMeta, 1);

    cwDofU = meshLoc(cwDofProg, ['tColor', 'tDepth', 'uPx', 'uDof', 'uNear', 'uDither']);
    gl.useProgram(cwDofProg);
    gl.uniform1i(cwDofU.tColor, 0);
    gl.uniform1i(cwDofU.tDepth, 1);

    cwBrightU = meshLoc(cwBrightProg, ['tColor', 'uPx', 'uThr']);
    gl.useProgram(cwBrightProg);
    gl.uniform1i(cwBrightU.tColor, 0);

    cwBlurU = meshLoc(cwBlurProg, ['tColor', 'uDir']);
    gl.useProgram(cwBlurProg);
    gl.uniform1i(cwBlurU.tColor, 0);

    cwCompU = meshLoc(cwCompProg, ['tColor', 'tBloomA', 'tBloomB', 'uGrade', 'uBloom', 'uLift', 'uDither', 'uSunCorner', 'uNightMul']);
    gl.useProgram(cwCompProg);
    gl.uniform1i(cwCompU.tColor, 0);
    gl.uniform1i(cwCompU.tBloomA, 1);
    gl.uniform1i(cwCompU.tBloomB, 2);

    cwUpU = meshLoc(cwUpProg, ['tColor', 'uTex', 'uOut', 'uSub', 'uGrain', 'uSeed']);
    gl.useProgram(cwUpProg);
    gl.uniform1i(cwUpU.tColor, 0);

    cwAtmoFbo = gl.createFramebuffer();
    cwLitFbo = gl.createFramebuffer();
    cwDofFbo = gl.createFramebuffer();
    cwBloomAFbo = gl.createFramebuffer();
    cwBloomA2Fbo = gl.createFramebuffer();
    cwBloomBFbo = gl.createFramebuffer();
    cwBloomB2Fbo = gl.createFramebuffer();
    cwFinalFbo = gl.createFramebuffer();
    cwFboW = cwFboH = 0; cwFboHdr = false;
    cwReady = true;
  }

  function mkFboTex(w, h, hdr, linear) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return t;
  }

  function ensureCwFbos() {
    if (!cwOn || !cwReady) return;
    if (cwAtmoTex && cwFboW === sceneW && cwFboH === sceneH && cwFboHdr === cwHdr) return;
    for (const t of [cwAtmoTex, cwLitColorTex, cwLitDepthTex, cwDofTex, cwBloomATex, cwBloomA2Tex, cwBloomBTex, cwBloomB2Tex, cwFinalTex]) {
      if (t) gl.deleteTexture(t);
    }
    const iw = sceneW, ih = sceneH;
    const bw = Math.max(4, iw >> 1), bh = Math.max(4, ih >> 1);
    const cw = Math.max(2, iw >> 2), ch = Math.max(2, ih >> 2);
    const bindOne = (fbo, tex) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    };
    const alloc = (hdr) => {
      cwAtmoTex = mkFboTex(iw, ih, hdr, false);
      cwLitColorTex = mkFboTex(iw, ih, hdr, true);
      cwLitDepthTex = mkFboTex(iw, ih, false, false);
      cwDofTex = mkFboTex(iw, ih, hdr, true);
      cwBloomATex = mkFboTex(bw, bh, hdr, true);
      cwBloomA2Tex = mkFboTex(bw, bh, hdr, true);
      cwBloomBTex = mkFboTex(cw, ch, hdr, true);
      cwBloomB2Tex = mkFboTex(cw, ch, hdr, true);
      cwFinalTex = mkFboTex(iw, ih, false, true);
      let ok = bindOne(cwAtmoFbo, cwAtmoTex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, cwLitFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cwLitColorTex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, cwLitDepthTex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      ok = ok && (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE);
      ok = ok && bindOne(cwDofFbo, cwDofTex);
      ok = ok && bindOne(cwBloomAFbo, cwBloomATex);
      ok = ok && bindOne(cwBloomA2Fbo, cwBloomA2Tex);
      ok = ok && bindOne(cwBloomBFbo, cwBloomBTex);
      ok = ok && bindOne(cwBloomB2Fbo, cwBloomB2Tex);
      ok = ok && bindOne(cwFinalFbo, cwFinalTex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return ok;
    };
    if (cwHdr && !alloc(true)) {
      for (const t of [cwAtmoTex, cwLitColorTex, cwLitDepthTex, cwDofTex, cwBloomATex, cwBloomA2Tex, cwBloomBTex, cwBloomB2Tex, cwFinalTex]) {
        if (t) gl.deleteTexture(t);
      }
      cwHdr = false;
      alloc(false);
    } else if (!cwHdr) {
      alloc(false);
    }
    cwFboW = iw; cwFboH = ih; cwFboHdr = cwHdr;
    cwBW = bw; cwBH = bh; cwCW = cw; cwCH = ch;
  }

  function renderCwWeather() {
    if (!cwOn || !cwReady || !cwWeatherOn || !qualityHigh || cwReducedMotion) return;
    const tgt = cwWeatherTarget;
    if (!cwWeatherCur) {
      cwWeatherCur = {
        n: tgt.n.slice(), velA: tgt.velA.slice(), velB: tgt.velB.slice(),
        swayA: tgt.swayA.slice(), swayB: tgt.swayB.slice(), sizeA: tgt.sizeA.slice(), sizeB: tgt.sizeB.slice(),
        colA: tgt.colA.slice(), colB: tgt.colB.slice(), alA: tgt.alA.slice(), alB: tgt.alB.slice(),
        yA: tgt.yA.slice(), yB: tgt.yB.slice(), amb: tgt.amb.slice(),
      };
    } else {
      const k = 0.08;
      for (const key in cwWeatherCur) {
        const a = cwWeatherCur[key], b = tgt[key];
        for (let i = 0; i < a.length; i++) a[i] += (b[i] - a[i]) * k;
      }
    }
    cwWeatherFade = Math.min(1, cwWeatherFade + 0.04);
    const w = cwWeatherCur, U = cwWeatherU;
    // 只寫入 COLOR_ATTACHMENT0（sceneColorTex），不寫入 COLOR_ATTACHMENT1（sceneMetaTex），符合 WebGL2 MRT 規範
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(cwWeatherProg);
    gl.bindVertexArray(cwWeatherVao);
    gl.uniform1f(U.uTime, elapsed);
    gl.uniform1f(U.uFade, cwWeatherFade);
    gl.uniform3f(U.uCenter, camX, terrainHeight(camX, camZ), camZ);
    gl.uniform3fv(U.uCamPos, renderCamPos);
    gl.uniform3fv(U.uCamRight, camRight);
    gl.uniform3fv(U.uCamUp, camUp);
    gl.uniform3fv(U.uCamBack, camBack);
    gl.uniform2f(U.uFullSize, cssW, cssH);
    gl.uniform2f(U.uPrincipal, prinX, prinY);
    gl.uniform1f(U.uFocalPx, focalPx);
    gl.uniform1i(U.uPointCount, pointLightCount);
    if (pointLightCount > 0) {
      gl.uniform4fv(U.uPointPos, pointPosArr);
      gl.uniform3fv(U.uPointCol, pointColArr);
    }
    gl.uniform3fv(U.uAmb, w.amb);
    gl.uniform2fv(U.uN, w.n);
    gl.uniform3fv(U.uVelA, w.velA); gl.uniform3fv(U.uVelB, w.velB);
    gl.uniform2fv(U.uSwayA, w.swayA); gl.uniform2fv(U.uSwayB, w.swayB);
    gl.uniform2fv(U.uSizeA, w.sizeA); gl.uniform2fv(U.uSizeB, w.sizeB);
    gl.uniform4fv(U.uColA, w.colA); gl.uniform4fv(U.uColB, w.colB);
    gl.uniform3fv(U.uAlA, w.alA); gl.uniform3fv(U.uAlB, w.alB);
    gl.uniform2fv(U.uYA, w.yA); gl.uniform2fv(U.uYB, w.yB);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, CW_WEATHER_N);
    draws++;
    inst += CW_WEATHER_N;
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  }

  function init() {
    const totalUnits = gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) | 0;
    MAXU = Math.max(2, Math.min(14, totalUnits - 2)); // reserve 1 unit for uSceneMeta
    MAXT = Math.max(1024, gl.getParameter(gl.MAX_TEXTURE_SIZE) | 0);

    [terrainProg, blitProg, postProg, shadowProg, spriteProg, decalProg, depthSpriteProg] = compileProgramsBatch([
      [QUAD_VS, TERRAIN_FS],
      [QUAD_VS, BLIT_FS],
      [QUAD_VS, POST_FS],
      [SHADOW3D_VS, SHADOW3D_FS(MAXU)],
      [SPRITE_VS, SPRITE_FS(MAXU)],
      [DECAL3D_VS, DECAL3D_FS],
      [DEPTH_SPRITE_VS, DEPTH_SPRITE_FS],
    ]);

    const ul = (p, names) => Object.fromEntries(names.map(k => [k, gl.getUniformLocation(p, k)]));
    decalU = ul(decalProg, [
      'uRectNdc', 'uDecalTex', 'uSceneMeta', 'uFragView', 'uCamPos', 'uCamRight', 'uCamUp', 'uCamBack',
      'uFullSize', 'uPrincipal', 'uFocalPx', 'uCenter', 'uOriginSize', 'uBox', 'uParams',
      'uDither', 'uCW', 'uOctopath', 'uMistTint', 'uSunDir', 'uPointCount', 'uPointPos', 'uPointCol',
    ]);
    depthSpriteU = ul(depthSpriteProg, [
      'uRectCss', 'uUV', 'uFullSize', 'uSubNdc', 'uTex', 'uDepthMap', 'uSceneMeta', 'uFragView',
      'uDepthInfo', 'uMistTint', 'uDither', 'uCW', 'uOctopath', 'uCamPos', 'uCamRight', 'uCamUp', 'uCamBack',
      'uPrincipal', 'uFocalPx', 'uSunDir', 'uPointCount', 'uPointPos', 'uPointCol',
    ]);

    emptyVao = gl.createVertexArray();

    // Sprite batch VAO
    spriteVao = gl.createVertexArray();
    gl.bindVertexArray(spriteVao);
    spriteBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, spriteBuf);
    for (let i = 0; i < 6; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
    }

    // 3D Shadow batch VAO
    shadowVao = gl.createVertexArray();
    gl.bindVertexArray(shadowVao);
    shadowBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, shadowBuf);
    const shOffsets = [0, 12, 24, 36, 48, 64];
    const shSizes = [3, 3, 3, 3, 4, 2];
    for (let i = 0; i < 6; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, shSizes[i], gl.FLOAT, false, SHADOW_FL * 4, shOffsets[i]);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);

    // Bind static texture slot arrays
    const unitArr = Int32Array.from({ length: MAXU }, (_, i) => i);
    gl.useProgram(spriteProg);
    gl.uniform1iv(gl.getUniformLocation(spriteProg, 'uT'), unitArr);
    gl.uniform1i(gl.getUniformLocation(spriteProg, 'uSceneMeta'), MAXU);

    gl.useProgram(shadowProg);
    gl.uniform1iv(gl.getUniformLocation(shadowProg, 'uT'), unitArr);
    gl.uniform1i(gl.getUniformLocation(shadowProg, 'uSceneMeta'), MAXU);

    gl.useProgram(terrainProg);
    gl.uniform1i(gl.getUniformLocation(terrainProg, 'uTerrainTex'), 0);
    gl.uniform1i(gl.getUniformLocation(terrainProg, 'uDetailTex'), 1);
    gl.uniform1i(gl.getUniformLocation(terrainProg, 'uMaxMipTex'), 2);
    gl.uniform1i(gl.getUniformLocation(terrainProg, 'uCloudTex'), 3);
    gl.uniform1i(gl.getUniformLocation(terrainProg, 'uGroundTex'), 4);
    gl.uniform1i(gl.getUniformLocation(terrainProg, 'uVillageTex'), 5);
    gl.uniform1i(gl.getUniformLocation(terrainProg, 'uCwTexA'), 7);
    gl.uniform1i(gl.getUniformLocation(terrainProg, 'uCwTexH'), 8);

    gl.useProgram(blitProg);
    gl.uniform1i(gl.getUniformLocation(blitProg, 'uSceneColor'), 0);
    gl.uniform1i(gl.getUniformLocation(blitProg, 'uSceneMeta'), 1);

    gl.useProgram(postProg);
    gl.uniform1i(gl.getUniformLocation(postProg, 'uCompColor'), 0);
    gl.uniform1i(gl.getUniformLocation(postProg, 'uCompDepth'), 1);

    gl.useProgram(decalProg);
    gl.uniform1i(decalU.uDecalTex, 0);
    gl.uniform1i(decalU.uSceneMeta, 1);

    gl.useProgram(depthSpriteProg);
    gl.uniform1i(depthSpriteU.uTex, 0);
    gl.uniform1i(depthSpriteU.uDepthMap, 1);
    gl.uniform1i(depthSpriteU.uSceneMeta, 2);

    uploadWorldTextures();
    white = { tex: mkTex(new Uint8Array([255, 255, 255, 255]), 0, 0, 1, 1, 1, 1, false), w: 1, h: 1, used: 0, bytes: 4 };
    sceneFbo = gl.createFramebuffer();
    shadowFbo = gl.createFramebuffer();
    compFbo = gl.createFramebuffer();
    sceneW = sceneH = shadowW = shadowH = compW = compH = 0; sceneIsHdr = false;

    try { initCinderwatch(); } catch (err) { cwReady = false; console.warn('[hd2d-webgl2] Cinderwatch pipeline disabled:', err); }

    if (meshOn) {
      try { initMeshes(); } catch (err) { meshReady = false; console.warn('[hd2d-webgl2] 3D meshes disabled:', err); }
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
  }

  const isCoarseDevice = !!(globalThis.matchMedia?.('(pointer:coarse)')?.matches);
  function ensureSceneFbo() {
    const cwActive = cwOn && cwReady;
    let sw, sh;
    if (cwActive) {
      ({ sw, sh } = cwInternalSize());
    } else {
      const targetH = sceneTargetHeight();
      sw = Math.max(160, Math.round(targetH * (W / Math.max(1, H))));
      sh = Math.max(120, targetH);
    }
    const wantHdr = cwActive && cwHdr;
    if (sceneColorTex && sceneW === sw && sceneH === sh && sceneIsHdr === wantHdr) return;
    if (sceneColorTex) gl.deleteTexture(sceneColorTex);
    if (sceneMetaTex) gl.deleteTexture(sceneMetaTex);

    const attachScene = (hdr) => {
      sceneColorTex = mkFboTex(sw, sh, hdr, false);
      sceneMetaTex = mkFboTex(sw, sh, false, false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneColorTex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, sceneMetaTex, 0);
      if (meshReady && sceneDepthRb) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, sceneDepthRb);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, sw, sh);
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, sceneDepthRb);
      }
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return ok;
    };

    if (wantHdr && !attachScene(true)) {
      if (sceneColorTex) gl.deleteTexture(sceneColorTex);
      if (sceneMetaTex) gl.deleteTexture(sceneMetaTex);
      cwHdr = false;
      attachScene(false);
      sceneIsHdr = false;
    } else {
      if (!wantHdr) attachScene(false);
      sceneIsHdr = wantHdr && cwHdr;
    }
    sceneW = sw;
    sceneH = sh;
  }

  function ensureShadowFbo() {
    const cwActive = cwOn && cwReady;
    const tw = cwActive ? sceneW : W;
    const th = cwActive ? sceneH : H;
    if (shadowFboTex && shadowW === tw && shadowH === th) return;
    if (shadowFboTex) gl.deleteTexture(shadowFboTex);
    shadowFboTex = mkFboTex(tw, th, false, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shadowFboTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    shadowW = tw;
    shadowH = th;
    shadowFboEntry = { tex: shadowFboTex, w: tw, h: th, used: 0 };
  }

  function ensureCompFbo() {
    if (cwOn && cwReady) return;
    if (compColorTex && compW === W && compH === H) return;
    if (compColorTex) gl.deleteTexture(compColorTex);
    if (compDepthTex) gl.deleteTexture(compDepthTex);

    compColorTex = mkFboTex(W, H, false, true);
    compDepthTex = mkFboTex(W, H, false, false);

    gl.bindFramebuffer(gl.FRAMEBUFFER, compFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, compColorTex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, compDepthTex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    compW = W;
    compH = H;
  }

  // ============================================================================
  // BATCH LISTS: SPRITES (2D BILLBOARDS & OVERLAYS) + 3D WORLD SHADOWS
  // ============================================================================
  const mainList = { f: new Float32Array(SPRITE_FL * 2048), t: [], n: 0 };
  const shadow3DList = { f: new Float32Array(SHADOW_FL * 1024), t: [], n: 0 };
  const groundDecals = [];
  const depthSprites = [];
  let wantShadow = false, shadowAlpha = 0.56;
  let lastDecalCount = 0, lastDepthSpriteCount = 0;

  // Current 3D depth state tagged onto emitted sprite quads
  let curViewZ = 0, curDepthTol = 1.2, curIsWorld = 0, curMist = 0;
  let curAnchorX = 0, curAnchorY = 0, curAnchorZ = 0;

  function setEntity3D(wx, wz, liftLogical = 0, depthTol = 0.85) {
    const wy = terrainHeight(wx, wz) + (liftLogical * 8) / WORLD_TO_LOGICAL;
    const pr = project3D(wx, wy, wz, true);
    curAnchorX = wx; curAnchorY = wy; curAnchorZ = wz;
    curViewZ = Math.max(0.1, pr.vz);
    curDepthTol = depthTol;
    curIsWorld = 1;
    curMist = Math.max(0, Math.min(1, (curViewZ - 105) / 145));
    return pr;
  }

  function setOverlay2D() {
    curIsWorld = 0;
    curMist = 0;
  }

  function getDepthTag() {
    return { vz: curViewZ, tol: curDepthTol, w: curIsWorld, m: curMist, ax: curAnchorX, ay: curAnchorY, az: curAnchorZ };
  }

  function restoreDepthTag(tag) {
    if (!tag) return;
    curViewZ = tag.vz; curDepthTol = tag.tol; curIsWorld = tag.w; curMist = tag.m;
    curAnchorX = tag.ax; curAnchorY = tag.ay; curAnchorZ = tag.az;
  }

  const degenStat = { sprites: 0, last: null, shadows: 0, lastShadow: null, shadowsClipped: 0, shadowsSkipped: 0 };
  let shadowClipOn = true;   // 驗收用:關掉可重現修正前的破圖
  const SHADOW_NEAR = 0.6;   // 影子四邊形角落的最小視深(> 頂點著色器的 0.25 夾制,留餘裕)
  function putSprite(L, t, a, b, c, d, e, f, u0, v0, u1, v1, cr, cg, cb, ca, mode = 0) {
    if ((L.n + 1) * SPRITE_FL > L.f.length) {
      const nf = new Float32Array(L.f.length * 2);
      nf.set(L.f);
      L.f = nf;
    }
    // 破圖偵測(只計數,不改畫面):基底向量不是有限數,或比整個畫面大很多倍 → 會拉成貫穿畫面的細線
    const big = 4 * Math.max(cssW, cssH);
    if (!(Number.isFinite(a + b + c + d + e + f)) || Math.abs(a) > big || Math.abs(b) > big || Math.abs(c) > big || Math.abs(d) > big) {
      degenStat.sprites++; degenStat.last = { a, b, c, d, e, f, vz: curViewZ, world: curIsWorld };
    }
    const i = L.n * SPRITE_FL;
    L.t[L.n++] = t;
    const F = L.f;
    F[i] = a; F[i + 1] = b; F[i + 2] = c; F[i + 3] = d;
    F[i + 4] = e; F[i + 5] = f; F[i + 6] = mode; F[i + 7] = 0;
    F[i + 8] = u0; F[i + 9] = v0; F[i + 10] = u1; F[i + 11] = v1;
    F[i + 12] = cr; F[i + 13] = cg; F[i + 14] = cb; F[i + 15] = ca;
    F[i + 16] = 0; F[i + 17] = 0; F[i + 18] = 0; F[i + 19] = 0;
    F[i + 20] = curViewZ; F[i + 21] = curDepthTol; F[i + 22] = curIsWorld; F[i + 23] = curMist;
  }

  // Emit a true 3D ground-projected sprite silhouette shadow along -SUN_DIR!
  const sunScaleX = -SUN_DIR[0] / Math.max(0.22, SUN_DIR[1]);
  const sunScaleZ = -SUN_DIR[2] / Math.max(0.22, SUN_DIR[1]);

  function castShadow3D(img, sx, sy, sw, sh, dwCss, dhCss, localScale, flip = false, kind = 'prop') {
    if (!img || lost || !curIsWorld || sw < 2 || sh < 2 || dwCss < 2 || dhCss < 2) return;
    const e = entry(img, false);
    if (!e || e.tiles) return;

    const sc = Math.max(0.2, localScale || curScale);
    const wWorld = (dwCss / sc) / WORLD_TO_LOGICAL;
    const hCap = kind === 'building' ? 0.58 : kind === 'char' ? 0.85 : 0.78;
    const hWorld = Math.min(kind === 'building' ? 4.8 : 6.2, ((dhCss / sc) / WORLD_TO_LOGICAL) * hCap);

    const rx = camRight[0] * wWorld * 0.5;
    const rz = camRight[2] * wWorld * 0.5;
    const tipDx = sunScaleX * hWorld;
    const tipDz = sunScaleZ * hWorld;

    // 4 world-space ground corners: 0=top-left, 1=top-right, 2=bot-left(foot), 3=bot-right(foot)
    const x2 = curAnchorX - rx, z2 = curAnchorZ - rz;
    const x3 = curAnchorX + rx, z3 = curAnchorZ + rz;
    let clipKeep = 1;
    let x0 = x2 + tipDx, z0 = z2 + tipDz;
    let x1 = x3 + tipDx, z1 = z3 + tipDz;

    const y2 = terrainHeight(x2, z2) + 0.03;
    const y3 = terrainHeight(x3, z3) + 0.03;
    let y0 = terrainHeight(x0, z0) + 0.03;
    let y1 = terrainHeight(x1, z1) + 0.03;

    // 近平面裁切(破圖修正):角落在鏡頭後面或貼臉時,頂點著色器把 vz 夾到 0.25,x/vz 會爆成幾萬像素,
    // 影子四邊形就變成貫穿整個畫面的細長條。這裡先在世界座標把「腳→影尖」的邊裁在近平面前面(影子變短,貼圖 v 跟著縮),
    // 腳本身已經貼臉就整張不畫。
    const vzOf = (wx, wy, wz) => -((wx - camPos[0]) * camBack[0] + (wy - camPos[1]) * camBack[1] + (wz - camPos[2]) * camBack[2]);
    let vzMin = Infinity;
    if (shadowClipOn) {
      const f2 = vzOf(x2, y2, z2), f3 = vzOf(x3, y3, z3), t0 = vzOf(x0, y0, z0), t1 = vzOf(x1, y1, z1);
      if (Math.min(f2, f3) < SHADOW_NEAR) { degenStat.shadowsSkipped++; return; }
      let keep = 1;
      if (t0 < SHADOW_NEAR) keep = Math.min(keep, (f2 - SHADOW_NEAR) / (f2 - t0));
      if (t1 < SHADOW_NEAR) keep = Math.min(keep, (f3 - SHADOW_NEAR) / (f3 - t1));
      if (keep < 1) {
        if (keep < 0.06) { degenStat.shadowsSkipped++; return; }
        degenStat.shadowsClipped++;
        x0 = x2 + (x0 - x2) * keep; z0 = z2 + (z0 - z2) * keep;
        x1 = x3 + (x1 - x3) * keep; z1 = z3 + (z1 - z3) * keep;
        y0 = terrainHeight(x0, z0) + 0.03; y1 = terrainHeight(x1, z1) + 0.03;
        clipKeep = keep;
      }
      vzMin = Math.min(f2, f3, vzOf(x0, y0, z0), vzOf(x1, y1, z1));
    }
    if (!shadowClipOn) vzMin = Math.min(vzOf(x2, y2, z2), vzOf(x3, y3, z3), vzOf(x0, y0, z0), vzOf(x1, y1, z1));
    if (vzMin < 0.25) { degenStat.shadows++; degenStat.lastShadow = { minVz: +vzMin.toFixed(3), kind }; }   // 裁切後不該再有(回歸檢查看這個計數)

    let u0 = Math.max(0, sx) / e.w, v0 = Math.max(0, sy) / e.h;
    let u1 = Math.min(e.w, sx + sw) / e.w, v1 = Math.min(e.h, sy + sh) / e.h;
    if (clipKeep < 1) v0 = v1 + (v0 - v1) * clipKeep;   // 影尖那端被裁短,貼圖只取靠腳的那一段
    if (flip) { const tmp = u0; u0 = u1; u1 = tmp; }

    const L = shadow3DList;
    if ((L.n + 1) * SHADOW_FL > L.f.length) {
      const nf = new Float32Array(L.f.length * 2);
      nf.set(L.f);
      L.f = nf;
    }
    const i = L.n * SHADOW_FL;
    L.t[L.n++] = e;
    const F = L.f;
    F[i] = x0; F[i + 1] = y0; F[i + 2] = z0;
    F[i + 3] = x1; F[i + 4] = y1; F[i + 5] = z1;
    F[i + 6] = x2; F[i + 7] = y2; F[i + 8] = z2;
    F[i + 9] = x3; F[i + 10] = y3; F[i + 11] = z3;
    F[i + 12] = u0; F[i + 13] = v0; F[i + 14] = u1; F[i + 15] = v1;
    F[i + 16] = 0; F[i + 17] = kind === 'building' ? 0.88 : 0.96;
    wantShadow = true;
  }

  function drawShadow3DBatch() {
    const L = shadow3DList;
    if (!L.n) return;
    const F = L.f, T = L.t, batches = [];
    let start = 0, units = [], used = new Map();
    for (let i = 0; i < L.n; i++) {
      const t = T[i];
      let u = used.get(t);
      if (u === undefined) {
        if (units.length === MAXU) {
          batches.push([start, i, units]);
          start = i; units = []; used = new Map();
        }
        u = units.length;
        units.push(t);
        used.set(t, u);
      }
      F[i * SHADOW_FL + 16] = u;
    }
    batches.push([start, L.n, units]);

    const cwActive = cwOn && cwReady;
    gl.useProgram(shadowProg);
    gl.bindVertexArray(shadowVao);
    gl.uniform3fv(gl.getUniformLocation(shadowProg, 'uCamPos'), cwActive ? renderCamPos : camPos);
    gl.uniform3fv(gl.getUniformLocation(shadowProg, 'uCamRight'), camRight);
    gl.uniform3fv(gl.getUniformLocation(shadowProg, 'uCamUp'), camUp);
    gl.uniform3fv(gl.getUniformLocation(shadowProg, 'uCamBack'), camBack);
    gl.uniform2f(gl.getUniformLocation(shadowProg, 'uFullSize'), cssW, cssH);
    gl.uniform2f(gl.getUniformLocation(shadowProg, 'uPrincipal'), prinX, prinY);
    gl.uniform1f(gl.getUniformLocation(shadowProg, 'uFocalPx'), focalPx);
    gl.uniform1f(gl.getUniformLocation(shadowProg, 'uDpr'), dpr);
    gl.uniform2f(gl.getUniformLocation(shadowProg, 'uDevSize'), shadowW, shadowH);

    gl.activeTexture(gl.TEXTURE0 + MAXU);
    gl.bindTexture(gl.TEXTURE_2D, sceneMetaTex);

    gl.bindBuffer(gl.ARRAY_BUFFER, shadowBuf);
    gl.bufferData(gl.ARRAY_BUFFER, F.subarray(0, L.n * SHADOW_FL), gl.STREAM_DRAW);
    const shOffsets = [0, 12, 24, 36, 48, 64];
    const shSizes = [3, 3, 3, 3, 4, 2];
    for (const [s, e, us] of batches) {
      for (let k = 0; k < us.length; k++) {
        gl.activeTexture(gl.TEXTURE0 + k);
        gl.bindTexture(gl.TEXTURE_2D, us[k].tex);
      }
      const o = s * SHADOW_FL * 4;
      for (let a = 0; a < 6; a++) {
        gl.vertexAttribPointer(a, shSizes[a], gl.FLOAT, false, SHADOW_FL * 4, o + shOffsets[a]);
      }
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, e - s);
      draws++;
    }
    inst += L.n;
  }

  function makeFloorProject(cx, cz, pxPerWorld, artScale) {
    if (lost || !Number.isFinite(cx) || !Number.isFinite(cz) || !(pxPerWorld > 0) || !(artScale > 0)) return null;
    const cy0 = terrainHeight(cx, cz);
    const p0 = project3D(cx, cy0, cz, true);
    if (p0.behind) return null;
    const k = artScale * p0.s;
    if (!(k > 1e-4)) return null;
    const invK = 1 / k;
    const invPpw = 1 / pxPerWorld;
    const rx = camRight[0], rz = camRight[2];
    const bx = YAW_C, bz = YAW_S;
    const p0x = p0.x, p0y = p0.y, p0vz = p0.vz;
    return (fx, fz) => {
      const wr = fx * invPpw, wf = fz * invPpw;
      const wx = cx + rx * wr + bx * wf;
      const wz = cz + rz * wr + bz * wf;
      const wy = terrainHeight(wx, wz);
      if (wy <= 0.05 || Math.abs(wy - cy0) > 4.8) return null;
      const pr = project3D(wx, wy, wz, true);
      if (pr.behind) return null;
      return { x: (pr.x - p0x) * invK, y: (pr.y - p0y) * invK, dvz: pr.vz - p0vz };
    };
  }

  function shiftFloorXZ(wx, wz, fx, fz, pxPerWorld) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || !(pxPerWorld > 0)) return { x: wx, z: wz };
    const inv = 1 / pxPerWorld;
    return {
      x: wx + camRight[0] * (fx * inv) + YAW_C * (fz * inv),
      z: wz + camRight[2] * (fx * inv) + YAW_S * (fz * inv),
    };
  }

  function camSig() {
    return camPitch.toFixed(2);
  }

  function drawGroundDecal3D(img, wx, wz, ox, oy, bb, pxPerWorld, alpha = 1, raw = null) {
    if (!img || lost || !bb || !(pxPerWorld > 0) || !(alpha > 0)) return false;
    const cy = terrainHeight(wx, wz);
    const rMin = (bb.x0 - ox - 1) / pxPerWorld, rMax = (bb.x1 - ox + 2) / pxPerWorld;
    const fMin = ((bb.y0 - oy - 1) * 2) / pxPerWorld, fMax = ((bb.y1 - oy + 2) * 2) / pxPerWorld;
    const rx = camRight[0], rz = camRight[2];
    const bx = YAW_C, bz = YAW_S;

    let minH = cy, maxH = cy;
    for (let j = 0; j < 5; j++) {
      const f = fMin + (fMax - fMin) * (j / 4);
      for (let i = 0; i < 5; i++) {
        const r = rMin + (rMax - rMin) * (i / 4);
        const h = terrainHeight(wx + rx * r + bx * f, wz + rz * r + bz * f);
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
    }
    minH = Math.max(0, minH - 0.5);
    maxH = maxH + 0.5;

    let sx0 = Infinity, sy0 = Infinity, sx1 = -Infinity, sy1 = -Infinity;
    let anyBehind = false, behindCnt = 0;
    for (let cr = 0; cr < 2; cr++) {
      const r = cr ? rMax : rMin;
      for (let cf = 0; cf < 2; cf++) {
        const f = cf ? fMax : fMin;
        const px = wx + rx * r + bx * f, pz = wz + rz * r + bz * f;
        for (let ch = 0; ch < 2; ch++) {
          const pr = project3D(px, ch ? maxH : minH, pz, true);
          if (pr.behind) { anyBehind = true; behindCnt++; continue; }
          if (pr.x < sx0) sx0 = pr.x;
          if (pr.x > sx1) sx1 = pr.x;
          if (pr.y < sy0) sy0 = pr.y;
          if (pr.y > sy1) sy1 = pr.y;
        }
      }
    }
    if (behindCnt >= 8) return false;
    let nx0, ny0, nx1, ny1;
    if (anyBehind) {
      nx0 = -1; ny0 = -1; nx1 = 1; ny1 = 1;
    } else {
      const pad = 6;
      const x0 = Math.max(0, sx0 - pad), x1 = Math.min(cssW, sx1 + pad);
      const y0 = Math.max(0, sy0 - pad), y1 = Math.min(cssH, sy1 + pad);
      if (x1 <= x0 || y1 <= y0) return false;
      nx0 = (x0 / cssW) * 2 - 1;
      nx1 = (x1 / cssW) * 2 - 1;
      ny0 = 1 - (y1 / cssH) * 2;
      ny1 = 1 - (y0 / cssH) * 2;
    }
    const e = raw?.bytes ? ensureRgbaTex(img, raw.bytes, raw.w, raw.h, raw.gen, raw.dirty) : entry(img, false);
    if (!e || e.tiles) return false;
    groundDecals.push({
      insertAt: mainList.n,
      e, wx, wy: cy, wz, ox, oy,
      bx0: bb.x0, by0: bb.y0, bx1: bb.x1 + 1, by1: bb.y1 + 1,
      pxPerWorld, alpha,
      nx0, ny0, nx1, ny1,
    });
    return true;
  }

  function drawDepthSprite3D(img, depthBytes, w, h, depthGen, sx, sy, sw, sh, dxCss, dyCss, dwCss, dhCss, centerViewZ, depthTol = 1.05, alpha = 1, raw = null) {
    if (!img || !depthBytes || lost || !(sw > 0 && sh > 0 && dwCss > 0 && dhCss > 0) || !(alpha > 0)) return false;
    if (dxCss + dwCss < -4 || dxCss > cssW + 4 || dyCss + dhCss < -4 || dyCss > cssH + 4) return false;
    const e = raw?.bytes ? ensureRgbaTex(img, raw.bytes, raw.w, raw.h, raw.gen, raw.dirty) : entry(img, false);
    if (!e || e.tiles) return false;
    const depthTex = ensureDepthTex(img, depthBytes, w, h, depthGen, raw?.dirty || null);
    depthSprites.push({
      insertAt: mainList.n,
      e, depthTex,
      dxCss, dyCss, dwCss, dhCss,
      u0: sx / e.w, v0: sy / e.h, u1: (sx + sw) / e.w, v1: (sy + sh) / e.h,
      vz: Math.max(0.25, centerViewZ || 1),
      depthTol, alpha,
    });
    return true;
  }

  function mistTintRGB() {
    const lookX = -camBack[0], lookZ = -camBack[2], ll = Math.hypot(lookX, lookZ) || 1;
    const sl = Math.hypot(SUN_DIR[0], SUN_DIR[2]) || 1;
    const align = ((lookX / ll) * (SUN_DIR[0] / sl) + (lookZ / ll) * (SUN_DIR[2] / sl)) * 0.5 + 0.5;
    return [0.62 + align * 0.34, 0.52 + align * 0.24, 0.74 - align * 0.16];
  }

  function drawGroundDecalItem(d, cwActive, mist) {
    gl.useProgram(decalProg);
    gl.bindVertexArray(emptyVao);
    gl.uniform4f(decalU.uRectNdc, d.nx0, d.ny0, d.nx1, d.ny1);
    gl.uniform2f(decalU.uFragView, cwActive ? sceneW : W, cwActive ? sceneH : H);
    gl.uniform3fv(decalU.uCamPos, cwActive ? renderCamPos : camPos);
    gl.uniform3fv(decalU.uCamRight, camRight);
    gl.uniform3fv(decalU.uCamUp, camUp);
    gl.uniform3fv(decalU.uCamBack, camBack);
    gl.uniform2f(decalU.uFullSize, cssW, cssH);
    gl.uniform2f(decalU.uPrincipal, prinX, prinY);
    gl.uniform1f(decalU.uFocalPx, focalPx);
    gl.uniform3f(decalU.uCenter, d.wx, d.wy, d.wz);
    gl.uniform4f(decalU.uOriginSize, d.ox, d.oy, d.e.w, d.e.h);
    gl.uniform4f(decalU.uBox, d.bx0, d.by0, d.bx1, d.by1);
    gl.uniform4f(decalU.uParams, d.pxPerWorld, d.alpha, 0.5, 5.4);
    gl.uniform1f(decalU.uDither, ditherOn ? 1 : 0);
    gl.uniform1f(decalU.uCW, cwActive ? 1 : 0);
    gl.uniform1f(decalU.uOctopath, !cwActive && octopathOn && octopathStrength > 0.01 ? 1 : 0);
    gl.uniform3f(decalU.uMistTint, mist[0], mist[1], mist[2]);
    gl.uniform3fv(decalU.uSunDir, SUN_DIR);
    gl.uniform1i(decalU.uPointCount, pointLightCount);
    if (pointLightCount > 0) {
      gl.uniform4fv(decalU.uPointPos, pointPosArr);
      gl.uniform3fv(decalU.uPointCol, pointColArr);
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, d.e.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sceneMetaTex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    draws++; inst++;
  }

  function drawDepthSpriteItem(d, cwActive, mist) {
    gl.useProgram(depthSpriteProg);
    gl.bindVertexArray(emptyVao);
    gl.uniform4f(depthSpriteU.uRectCss, d.dxCss, d.dyCss, d.dwCss, d.dhCss);
    gl.uniform4f(depthSpriteU.uUV, d.u0, d.v0, d.u1, d.v1);
    gl.uniform2f(depthSpriteU.uFullSize, cssW, cssH);
    gl.uniform2f(
      depthSpriteU.uSubNdc,
      cwActive ? (cwSub[0] * 2) / Math.max(1, sceneW) : 0,
      cwActive ? (cwSub[1] * 2) / Math.max(1, sceneH) : 0
    );
    gl.uniform2f(depthSpriteU.uFragView, cwActive ? sceneW : W, cwActive ? sceneH : H);
    const mistFactor = Math.max(0, Math.min(1, (d.vz - 105) / 145));
    gl.uniform4f(depthSpriteU.uDepthInfo, d.vz, d.depthTol, mistFactor, d.alpha);
    gl.uniform3f(depthSpriteU.uMistTint, mist[0], mist[1], mist[2]);
    gl.uniform1f(depthSpriteU.uDither, ditherOn ? 1 : 0);
    gl.uniform1f(depthSpriteU.uCW, cwActive ? 1 : 0);
    gl.uniform1f(depthSpriteU.uOctopath, !cwActive && octopathOn && octopathStrength > 0.01 ? 1 : 0);
    gl.uniform3fv(depthSpriteU.uCamPos, cwActive ? renderCamPos : camPos);
    gl.uniform3fv(depthSpriteU.uCamRight, camRight);
    gl.uniform3fv(depthSpriteU.uCamUp, camUp);
    gl.uniform3fv(depthSpriteU.uCamBack, camBack);
    gl.uniform2f(depthSpriteU.uPrincipal, prinX, prinY);
    gl.uniform1f(depthSpriteU.uFocalPx, focalPx);
    gl.uniform3fv(depthSpriteU.uSunDir, SUN_DIR);
    gl.uniform1i(depthSpriteU.uPointCount, pointLightCount);
    if (pointLightCount > 0) {
      gl.uniform4fv(depthSpriteU.uPointPos, pointPosArr);
      gl.uniform3fv(depthSpriteU.uPointCol, pointColArr);
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, d.e.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, d.depthTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, sceneMetaTex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    draws++; inst++;
  }

  function drawSpriteBatch(L, fromIdx = 0, toIdx = L.n) {
    const lo = Math.max(0, fromIdx | 0), hi = Math.min(L.n, toIdx | 0);
    if (hi <= lo) return;
    const F = L.f, T = L.t, batches = [];
    let start = lo, units = [], used = new Map();
    for (let i = lo; i < hi; i++) {
      const t = T[i];
      let u = used.get(t);
      if (u === undefined) {
        if (units.length === MAXU) {
          batches.push([start, i, units]);
          start = i; units = []; used = new Map();
        }
        u = units.length;
        units.push(t);
        used.set(t, u);
      }
      F[i * SPRITE_FL + 7] = u;
    }
    batches.push([start, hi, units]);

    const cwActive = cwOn && cwReady;
    const mist = mistTintRGB();
    gl.useProgram(spriteProg);
    gl.bindVertexArray(spriteVao);
    gl.uniform2f(gl.getUniformLocation(spriteProg, 'uView'), W, H);
    gl.uniform2f(gl.getUniformLocation(spriteProg, 'uFragView'), cwActive ? sceneW : W, cwActive ? sceneH : H);
    gl.uniform2f(
      gl.getUniformLocation(spriteProg, 'uSubNdc'),
      cwActive ? (cwSub[0] * 2) / Math.max(1, sceneW) : 0,
      cwActive ? (cwSub[1] * 2) / Math.max(1, sceneH) : 0
    );
    gl.uniform1f(gl.getUniformLocation(spriteProg, 'uDither'), ditherOn ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(spriteProg, 'uCW'), cwActive ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(spriteProg, 'uOctopath'), !cwActive && octopathOn && octopathStrength > 0.01 ? 1 : 0);
    gl.uniform3fv(gl.getUniformLocation(spriteProg, 'uCamPos'), cwActive ? renderCamPos : camPos);
    gl.uniform3fv(gl.getUniformLocation(spriteProg, 'uCamRight'), camRight);
    gl.uniform3fv(gl.getUniformLocation(spriteProg, 'uCamUp'), camUp);
    gl.uniform3fv(gl.getUniformLocation(spriteProg, 'uCamBack'), camBack);
    gl.uniform2f(gl.getUniformLocation(spriteProg, 'uFullSize'), cssW, cssH);
    gl.uniform2f(gl.getUniformLocation(spriteProg, 'uPrincipal'), prinX, prinY);
    gl.uniform1f(gl.getUniformLocation(spriteProg, 'uFocalPx'), focalPx);
    gl.uniform3fv(gl.getUniformLocation(spriteProg, 'uSunDir'), SUN_DIR);
    gl.uniform1i(gl.getUniformLocation(spriteProg, 'uPointCount'), pointLightCount);
    if (pointLightCount > 0) {
      gl.uniform4fv(gl.getUniformLocation(spriteProg, 'uPointPos'), pointPosArr);
      gl.uniform3fv(gl.getUniformLocation(spriteProg, 'uPointCol'), pointColArr);
    }
    gl.uniform3f(gl.getUniformLocation(spriteProg, 'uMistTint'), mist[0], mist[1], mist[2]);

    gl.activeTexture(gl.TEXTURE0 + MAXU);
    gl.bindTexture(gl.TEXTURE_2D, sceneMetaTex);

    gl.bindBuffer(gl.ARRAY_BUFFER, spriteBuf);
    gl.bufferData(gl.ARRAY_BUFFER, F.subarray(lo * SPRITE_FL, hi * SPRITE_FL), gl.STREAM_DRAW);
    for (const [s, e, us] of batches) {
      for (let k = 0; k < us.length; k++) {
        gl.activeTexture(gl.TEXTURE0 + k);
        gl.bindTexture(gl.TEXTURE_2D, us[k].tex);
      }
      const o = (s - lo) * SPRITE_FL * 4;
      for (let a = 0; a < 6; a++) {
        gl.vertexAttribPointer(a, 4, gl.FLOAT, false, SPRITE_FL * 4, o + a * 16);
      }
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, e - s);
      draws++;
    }
    inst += hi - lo;
  }

  function drawMainWithExtras() {
    if (!groundDecals.length && !depthSprites.length) {
      drawSpriteBatch(mainList, 0, mainList.n);
      return;
    }
    const cwActive = cwOn && cwReady;
    const mist = mistTintRGB();
    const extras = [];
    for (let i = 0; i < groundDecals.length; i++) extras.push({ at: groundDecals[i].insertAt, ord: i, kind: 'decal', item: groundDecals[i] });
    for (let i = 0; i < depthSprites.length; i++) extras.push({ at: depthSprites[i].insertAt, ord: groundDecals.length + i, kind: 'depth', item: depthSprites[i] });
    extras.sort((a, b) => (a.at - b.at) || (a.ord - b.ord));
    let cursor = 0;
    for (const ex of extras) {
      const cut = Math.max(cursor, Math.min(mainList.n, ex.at));
      if (cut > cursor) {
        drawSpriteBatch(mainList, cursor, cut);
        cursor = cut;
      }
      if (ex.kind === 'decal') drawGroundDecalItem(ex.item, cwActive, mist);
      else drawDepthSpriteItem(ex.item, cwActive, mist);
    }
    if (cursor < mainList.n) drawSpriteBatch(mainList, cursor, mainList.n);
  }

  function begin(w, h, nextElapsed = 0, highQ = true) {
    W = Math.max(1, w | 0);
    H = Math.max(1, h | 0);
    dpr = cssW > 0 ? W / cssW : 1;
    elapsed = nextElapsed;
    qualityHigh = highQ;
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    mainList.n = 0; mainList.t.length = 0;
    shadow3DList.n = 0; shadow3DList.t.length = 0;
    groundDecals.length = 0;
    depthSprites.length = 0;
    frame++; draws = inst = 0;
    wantShadow = false;
    curIsWorld = 0; curMist = 0;
    rectCache.clear();
    ghost = null;
    if (!lost) {
      ensureSceneFbo();
      ensureShadowFbo();
      ensureCompFbo();
      ensureCwFbos();
    }
  }

  function composite(alpha) {
    if (lost) return;
    shadowAlpha = alpha;
    const prevWorld = curIsWorld, prevMist = curMist;
    curIsWorld = 0; curMist = 0;
    putSprite(mainList, shadowFboEntry, W, 0, 0, H, 0, 0, 0, 1, 1, 0, alpha, alpha, alpha, alpha);
    curIsWorld = prevWorld; curMist = prevMist;
  }

  function present() {
    if (lost || gl.isContextLost()) return;
    const cwActive = cwOn && cwReady;
    const octopathActive = !cwActive && octopathOn && octopathStrength > 0.001;
    const tPerf0 = cwActive && !URL_NO_SCALE ? performance.now() : 0;

    // Pass 0: 3D 網格的太陽陰影圖(只有建築/物件改變時才重畫)
    const meshes = meshActive();
    if (meshes && smapDirty) renderShadowMap();

    // Pass 1: Raymarch 3D Terrain, Cliffs, Ocean, Sky, Clouds & Horizon Mist into low-res pixel FBO
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.viewport(0, 0, sceneW, sceneH);
    gl.disable(gl.BLEND);
    gl.useProgram(terrainProg);
    gl.bindVertexArray(emptyVao);
    gl.uniform3fv(gl.getUniformLocation(terrainProg, 'uCamPos'), cwActive ? renderCamPos : camPos);
    gl.uniform3fv(gl.getUniformLocation(terrainProg, 'uCamRight'), camRight);
    gl.uniform3fv(gl.getUniformLocation(terrainProg, 'uCamUp'), camUp);
    gl.uniform3fv(gl.getUniformLocation(terrainProg, 'uCamBack'), camBack);
    gl.uniform2f(gl.getUniformLocation(terrainProg, 'uFullSize'), cssW, cssH);
    gl.uniform2f(gl.getUniformLocation(terrainProg, 'uPrincipal'), prinX, prinY);
    gl.uniform1f(gl.getUniformLocation(terrainProg, 'uFocalPx'), focalPx);
    gl.uniform1f(gl.getUniformLocation(terrainProg, 'uTime'), elapsed);
    gl.uniform1f(gl.getUniformLocation(terrainProg, 'uCW'), cwActive ? 1.0 : 0.0);
    gl.uniform3fv(gl.getUniformLocation(terrainProg, 'uSunDir'), SUN_DIR);
    gl.uniform4fv(gl.getUniformLocation(terrainProg, 'uGroundBox'), groundBox);
    gl.uniform4fv(gl.getUniformLocation(terrainProg, 'uVillageBox'), villageBox);
    gl.uniform1f(gl.getUniformLocation(terrainProg, 'uHasGround'), hasGroundTex ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(terrainProg, 'uHasVillage'), hasVillageTex ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(terrainProg, 'uPointCount'), pointLightCount);
    if (pointLightCount > 0) {
      gl.uniform4fv(gl.getUniformLocation(terrainProg, 'uPointPos'), pointPosArr);
      gl.uniform3fv(gl.getUniformLocation(terrainProg, 'uPointCol'), pointColArr);
    }

    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, terrainTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, detailTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, maxMipTex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, cloudTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, groundTex || white.tex);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, villageTex || white.tex);
    bindSmapUniforms(terrainProg, null);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, meshes ? smapTex : null);
    if (cwTexA && cwTexH) {
      gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D_ARRAY, cwTexA);
      gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D_ARRAY, cwTexH);
    }
    if (meshReady) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.DEPTH_TEST);
    draws++;
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);

    // Pass 1b: 真 3D 建築與地圖物件(同一張低解析場景 FBO,跟地形深度互相遮擋,寫入 meta 給立牌深度測試與描邊)
    if (meshes) renderMeshPass();

    // Pass 1c (Cinderwatch): GPU 實例化 3D 天氣粒子（2,600 面片單次 Draw Call，深度測試＋12 盞動態點光照明）
    if (cwActive) renderCwWeather();

    // Pass 2: Render 3D World-Space Sprite Silhouettes into Shadow FBO (if any)
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (wantShadow && shadow3DList.n > 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
      gl.viewport(0, 0, shadowW, shadowH);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      drawShadow3DBatch();
    } else if (wantShadow) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
      gl.viewport(0, 0, shadowW, shadowH);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    if (cwActive) {
      // ======================================================================
      // CINDERWATCH 6 段線性 HDR 後製管線（atmo → lit+sprites → dof → bloom → comp → up）
      // ======================================================================
      const pxX = 1 / sceneW, pxY = 1 / sceneH;
      const sunScreenX = SUN_DIR[0] * camRight[0] + SUN_DIR[2] * camRight[2];

      // CW Pass 2: 10-tap 黃金角 SSAO＋12 盞動態點光源照明高度霧 → cwAtmoFbo
      gl.bindFramebuffer(gl.FRAMEBUFFER, cwAtmoFbo);
      gl.viewport(0, 0, sceneW, sceneH);
      gl.disable(gl.BLEND);
      gl.useProgram(cwAtmoProg);
      gl.bindVertexArray(emptyVao);
      gl.uniform3fv(cwAtmoU.uCamPos, renderCamPos);
      gl.uniform3fv(cwAtmoU.uCamRight, camRight);
      gl.uniform3fv(cwAtmoU.uCamUp, camUp);
      gl.uniform3fv(cwAtmoU.uCamBack, camBack);
      gl.uniform2f(cwAtmoU.uFullSize, cssW, cssH);
      gl.uniform2f(cwAtmoU.uPrincipal, prinX, prinY);
      gl.uniform1f(cwAtmoU.uFocalPx, focalPx);
      gl.uniform2f(cwAtmoU.uPx, pxX, pxY);
      gl.uniform1i(cwAtmoU.uPointCount, pointLightCount);
      if (pointLightCount > 0) {
        gl.uniform4fv(cwAtmoU.uPointPos, pointPosArr);
        gl.uniform3fv(cwAtmoU.uPointCol, pointColArr);
      }
      const mistAmb = cwBiome === 'snow' ? [0.16, 0.22, 0.34]
        : cwBiome === 'forest' || cwBiome === 'taiga' ? [0.10, 0.19, 0.16]
        : cwBiome === 'desert' ? [0.24, 0.19, 0.22]
        : [0.16, 0.15, 0.26];
      gl.uniform3fv(cwAtmoU.uMistAmb, mistAmb);
      const mistDen = (cwRainOn ? 0.56 : 0.36) * cwMistGain * (qualityHigh ? 1 : 0.45);
      gl.uniform4f(cwAtmoU.uMist, 0.0, 1.25, mistDen, 0.40);
      const aoStr = (cwLite || !qualityHigh) ? 0.0 : (1.15 * cwAoGain);
      const aoRad = Math.max(5.0, Math.min(20.0, 0.92 / Math.max(0.02, cwPxWorld)));
      gl.uniform3f(cwAtmoU.uAO, aoStr, aoRad, 1.85);
      gl.uniform2fv(cwAtmoU.uDither, cwDitherOfs);
      gl.uniform2f(cwAtmoU.uWind, elapsed * 0.05, elapsed * 0.021);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sceneColorTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sceneMetaTex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      draws++;

      // CW Pass 3: 柔和建築勾線 Blit ＋ 3D 地面陰影 ＋ 2D 像素角色／技能特效（統一像素網格線性 HDR）→ cwLitFbo
      gl.bindFramebuffer(gl.FRAMEBUFFER, cwLitFbo);
      gl.viewport(0, 0, sceneW, sceneH);
      gl.disable(gl.BLEND);
      gl.useProgram(blitProg);
      gl.bindVertexArray(emptyVao);
      gl.uniform2f(gl.getUniformLocation(blitProg, 'uSceneTexel'), pxX, pxY);
      gl.uniform1f(gl.getUniformLocation(blitProg, 'uInkScale'), 0.26);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cwAtmoTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sceneMetaTex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      draws++;

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      lastDecalCount = groundDecals.length;
      lastDepthSpriteCount = depthSprites.length;
      drawMainWithExtras();

      // CW Pass 4: 40-tap 黃金角螺旋散景景深（附 8-tap 前景快篩）→ cwDofFbo
      gl.bindFramebuffer(gl.FRAMEBUFFER, cwDofFbo);
      gl.viewport(0, 0, sceneW, sceneH);
      gl.disable(gl.BLEND);
      gl.useProgram(cwDofProg);
      gl.bindVertexArray(emptyVao);
      const deadZone = 0.18 + 0.18 * Math.max(0, Math.min(1, (camPitch - 0.22) / 0.42));
      const dofMaxRad = (dofStrength < 0.01 || cwLite || !qualityHigh)
        ? 0.0
        : Math.max(1.6, Math.min(sceneH, sceneW * 1.6) * 0.0115) * dofStrength;
      gl.uniform2f(cwDofU.uPx, pxX, pxY);
      gl.uniform4f(cwDofU.uDof, camDist, deadZone, 0.72, dofMaxRad);
      gl.uniform4f(cwDofU.uNear, deadZone * 0.85, 0.65, 0.65, 0.25);
      gl.uniform2fv(cwDofU.uDither, cwDitherOfs);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cwLitColorTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, cwLitDepthTex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      draws++;

      // CW Pass 5: 雙層多尺度 HDR 輝光（1/2 半解析＋1/4 四分之一解析＋1.6× 寬模糊）
      gl.bindFramebuffer(gl.FRAMEBUFFER, cwBloomAFbo);
      gl.viewport(0, 0, cwBW, cwBH);
      gl.useProgram(cwBrightProg);
      gl.uniform2f(cwBrightU.uPx, pxX, pxY);
      gl.uniform2f(cwBrightU.uThr, 0.92, 1.55);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cwDofTex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      draws++;

      const runBlur = (srcTex, dstFbo, w, h, dx, dy) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo);
        gl.viewport(0, 0, w, h);
        gl.useProgram(cwBlurProg);
        gl.uniform2f(cwBlurU.uDir, dx, dy);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        draws++;
      };
      runBlur(cwBloomATex, cwBloomA2Fbo, cwBW, cwBH, 1 / cwBW, 0);
      runBlur(cwBloomA2Tex, cwBloomAFbo, cwBW, cwBH, 0, 1 / cwBH);
      runBlur(cwBloomATex, cwBloomB2Fbo, cwCW, cwCH, 1 / cwCW, 0);
      runBlur(cwBloomB2Tex, cwBloomBFbo, cwCW, cwCH, 0, 1 / cwCH);
      runBlur(cwBloomBTex, cwBloomB2Fbo, cwCW, cwCH, 1.6 / cwCW, 0);
      runBlur(cwBloomB2Tex, cwBloomBFbo, cwCW, cwCH, 0, 1.6 / cwCH);

      // CW Pass 6: 輝光合併＋曝光＋暗角＋ACES Filmic 色調映射＋飽和＋冷暗部提亮＋Gamma＋選用 Bayer8 量化 → cwFinalFbo
      gl.bindFramebuffer(gl.FRAMEBUFFER, cwFinalFbo);
      gl.viewport(0, 0, sceneW, sceneH);
      gl.useProgram(cwCompProg);
      gl.uniform4f(cwCompU.uGrade, cwExposure, cwSat, cwVignette, 1.0);
      const bScale = qualityHigh ? cwBloomGain : 0.35 * cwBloomGain;
      const quantLv = (cwQuant || ditherOn) ? 28.0 : 0.0;
      gl.uniform3f(cwCompU.uBloom, 0.28 * bScale, 0.42 * bScale, quantLv);
      gl.uniform3f(cwCompU.uLift, 0.010, 0.014, 0.028);
      gl.uniform2fv(cwCompU.uDither, cwDitherOfs);
      gl.uniform2f(cwCompU.uSunCorner, 0.5 + sunScreenX * 0.48, 0.92);
      gl.uniform3f(cwCompU.uNightMul, nightMul[0], nightMul[1], nightMul[2]);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cwDofTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, cwBloomATex);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, cwBloomBTex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      draws++;

      // CW Pass 7: 像素中心銳利放大＋子像素相機補償＋柔和底片微粒 → 螢幕畫布（W×H）
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.useProgram(cwUpProg);
      gl.uniform2f(cwUpU.uTex, sceneW, sceneH);
      gl.uniform2f(cwUpU.uOut, W, H);
      gl.uniform2fv(cwUpU.uSub, cwSub);
      gl.uniform1f(cwUpU.uGrain, qualityHigh ? cwGrain : 0.0);
      gl.uniform1f(cwUpU.uSeed, ((elapsed * 60) % 1000) * 7.13);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cwFinalTex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      draws++;

      // 自適應品質監控（依實際 WebGL 提交流程耗時調整，不受 30/60 FPS 幀率上限誤觸）
      if (tPerf0 > 0) {
        const dtMs = performance.now() - tPerf0;
        if (dtMs > 0 && dtMs < 150) {
          cwPerfSum += dtMs; cwPerfCnt++;
          if (!cwPerfStart) cwPerfStart = tPerf0;
          if (cwPerfCnt >= 45 && (tPerf0 - cwPerfStart) >= 2000) {
            cwAvgRenderMs = cwPerfSum / cwPerfCnt;
            cwPerfSum = 0; cwPerfCnt = 0; cwPerfStart = tPerf0;
            if (cwAvgRenderMs > 18.0) {
              if (cwQuality > 0.56) cwQuality = Math.max(0.55, +(cwQuality - 0.08).toFixed(2));
              else cwLite = true;
            } else if (cwAvgRenderMs < 8.5) {
              if (cwLite) cwLite = false;
              else if (cwQuality < 0.99) cwQuality = Math.min(1.0, +(cwQuality + 0.05).toFixed(2));
            }
          }
        }
      }
    } else {
      // ======================================================================
      // Octopath HD-2D path (default): clean outlines, lit sprites, FXAA and fixed post grade.
      // ======================================================================
      // Pass 3: Blit 3D Scene into Unified Composite MRT (Color + 16-bit ViewZ) with 1px Cliff Crease Outlines
      gl.bindFramebuffer(gl.FRAMEBUFFER, compFbo);
      gl.viewport(0, 0, W, H);
      gl.disable(gl.BLEND);
      gl.useProgram(blitProg);
      gl.bindVertexArray(emptyVao);
      gl.uniform2f(gl.getUniformLocation(blitProg, 'uSceneTexel'), 1 / sceneW, 1 / sceneH);
      gl.uniform1f(gl.getUniformLocation(blitProg, 'uInkScale'), 1.0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sceneColorTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sceneMetaTex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      draws++;

      // Pass 4: Composite 3D Ground Shadows + Depth-Tested Upright 2D Pixel Billboards & VFX into compFbo
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      lastDecalCount = groundDecals.length;
      lastDepthSpriteCount = depthSprites.length;
      drawMainWithExtras();

      // Pass 5: Octopath post (FXAA + focus-region DoF + Bloom + fixed gamma/vignette).
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.disable(gl.BLEND);
      gl.useProgram(postProg);
      gl.bindVertexArray(emptyVao);
      gl.uniform2f(gl.getUniformLocation(postProg, 'uInvRes'), 1 / W, 1 / H);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uFocusZ'), camDist);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uDpr'), dpr);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uPitch'), camPitch);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uPostFx'), octopathActive ? 1.0 : 0.0);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uDof'), qualityHigh ? dofStrength : 0.0);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uOctopath'), octopathActive ? 1.0 : 0.0);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uOctoStrength'), octopathStrength);
      const dofPreset = dofPresetForBiome(cwBiome);
      const grade = octopathGrade(cwBiome);
      gl.uniform4f(gl.getUniformLocation(postProg, 'uDofRecipe'), dofPreset.focusRegionRatio, dofPreset.nearTransitionRatio, dofPreset.farTransitionRatio, dofPreset.scale);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uDofFarMul'), dofPreset.farMul);
      gl.uniform3fv(gl.getUniformLocation(postProg, 'uOctoTint'), grade.tint);
      gl.uniform3fv(gl.getUniformLocation(postProg, 'uShadowTint'), grade.shadow);
      gl.uniform3fv(gl.getUniformLocation(postProg, 'uMidTint'), grade.mid);
      gl.uniform3fv(gl.getUniformLocation(postProg, 'uHighTint'), grade.high);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uColorGain'), grade.gain);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uColorGamma'), grade.gamma);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uColorSat'), grade.saturation);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uVignette'), grade.vignette);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uFringe'), grade.fringe);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uBloomGain'), grade.bloomGain);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uBloomThreshold'), grade.bloomThreshold);
      gl.uniform1f(gl.getUniformLocation(postProg, 'uBokehScale'), dofPreset.bokehScale);
      const sunScreenX = SUN_DIR[0] * camRight[0] + SUN_DIR[2] * camRight[2];
      gl.uniform2f(gl.getUniformLocation(postProg, 'uSunCorner'), 0.5 + sunScreenX * 0.48, 0.92);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, compColorTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, compDepthTex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      draws++;
    }

    for (let k = 0; k <= MAXU; k++) {
      gl.activeTexture(gl.TEXTURE0 + k);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    evict();
  }

  // ============================================================================
  // CANVAS2D-COMPATIBLE ADAPTER FOR UPRIGHT 2D BILLBOARDS & SHAPE PRIMITIVES
  // ============================================================================
  function ctx(name) {
    if (name === 'shadow') {
      // No-op 2D shadow ctx (shadows in HD-2D are cast in 3D world space via castShadow3D!)
      return {
        save() {}, restore() {}, setTransform() {}, resetTransform() {}, translate() {}, scale() {}, rotate() {}, transform() {},
        drawImage() {}, fillRect() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
        rect() {}, ellipse() {}, arc() {}, fill() {}, stroke() {}, setLineDash() {}, getLineDash() { return []; },
        canvas: { width: 1, height: 1 }, globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, imageSmoothingEnabled: false,
      };
    }
    const L = mainList;
    let s = {
      a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, alpha: 1,
      fill: '#000000', fillC: [0, 0, 0, 1], fillP: null,
      stroke: '#000000', strokeC: [0, 0, 0, 1], lw: 1, dash: [], dashOff: 0,
      op: 'source-over', smooth: false,
    };
    const stack = [];
    let path = [], cur = null;
    const ok = (...v) => v.every(Number.isFinite);
    const X = (x, y) => s.a * x + s.c * y + s.e;
    const Y = (x, y) => s.b * x + s.d * y + s.f;

    function quad(t, dx, dy, dw, dh, u0, v0, u1, v1, cr, cg, cb, ca) {
      putSprite(L, t, s.a * dw, s.b * dw, s.c * dh, s.d * dh, s.a * dx + s.c * dy + s.e, s.b * dx + s.d * dy + s.f, u0, v0, u1, v1, cr, cg, cb, ca);
    }
    function image(img, sx, sy, sw, sh, dx, dy, dw, dh) {
      if (!ok(sx, sy, sw, sh, dx, dy, dw, dh)) return;
      if (sw < 0) { sx += sw; sw = -sw; }
      if (sh < 0) { sy += sh; sh = -sh; }
      if (dw < 0) { dx += dw; dw = -dw; }
      if (dh < 0) { dy += dh; dh = -dh; }
      if (!sw || !sh || !dw || !dh) return;
      const e = entry(img);
      if (!e) return;
      const kx = dw / sw, ky = dh / sh, al = s.alpha;
      if (al <= 0) return;
      const x0 = Math.max(sx, 0), y0 = Math.max(sy, 0), x1 = Math.min(sx + sw, e.w), y1 = Math.min(sy + sh, e.h);
      if (x1 <= x0 || y1 <= y0) return;
      if (!e.tiles) {
        quad(e, dx + (x0 - sx) * kx, dy + (y0 - sy) * ky, (x1 - x0) * kx, (y1 - y0) * ky, x0 / e.w, y0 / e.h, x1 / e.w, y1 / e.h, al, al, al, al);
        return;
      }
      for (const t of e.tiles) {
        const a0 = Math.max(x0, t.x), b0 = Math.max(y0, t.y), a1 = Math.min(x1, t.x + t.w), b1 = Math.min(y1, t.y + t.h);
        if (a1 <= a0 || b1 <= b0) continue;
        quad(t, dx + (a0 - sx) * kx, dy + (b0 - sy) * ky, (a1 - a0) * kx, (b1 - b0) * ky, (a0 - t.x) / t.w, (b0 - t.y) / t.h, (a1 - t.x) / t.w, (b1 - t.y) / t.h, al, al, al, al);
      }
    }
    const solid = c => { const a = c[3] * s.alpha; return a > 0 ? [c[0] * a, c[1] * a, c[2] * a, a] : null; };
    function tri(c, x0, y0, x1, y1, x2, y2) {
      putSprite(L, white, x1 - x0, y1 - y0, x2 - x0, y2 - y0, x0, y0, 0.5, 0.5, 0.5, 0.5, c[0], c[1], c[2], c[3], 1);
    }
    function seg(c, x0, y0, x1, y1, w) {
      const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy);
      if (!l) return;
      const nx = (-dy / l) * w * 0.5, ny = (dx / l) * w * 0.5;
      putSprite(L, white, dx, dy, 2 * nx, 2 * ny, x0 - nx, y0 - ny, 0.5, 0.5, 0.5, 0.5, c[0], c[1], c[2], c[3]);
    }
    function fillPoly(c, p) {
      let n = p.length / 2;
      if (n > 2 && p[0] === p[2 * n - 2] && p[1] === p[2 * n - 1]) n--;
      if (n < 3) return;
      for (let i = 1; i < n - 1; i++) tri(c, p[0], p[1], p[2 * i], p[2 * i + 1], p[2 * i + 2], p[2 * i + 3]);
    }
    function newSub(x, y) { cur = { p: [x, y], closed: false }; path.push(cur); }

    const g = {
      get canvas() { return { width: W, height: H }; },
      get globalAlpha() { return s.alpha; }, set globalAlpha(v) { v = +v; if (v >= 0 && v <= 1) s.alpha = v; },
      get fillStyle() { return s.fill; },
      set fillStyle(v) {
        if (typeof v === 'string') { const c = parseColorForGL(v); if (c) { s.fill = v; s.fillC = c; s.fillP = null; } }
        else if (v && typeof v === 'object') { s.fill = v; s.fillP = v; }
      },
      get strokeStyle() { return s.stroke; },
      set strokeStyle(v) { if (typeof v === 'string') { const c = parseColorForGL(v); if (c) { s.stroke = v; s.strokeC = c; } } },
      get lineWidth() { return s.lw; }, set lineWidth(v) { v = +v; if (v > 0 && Number.isFinite(v)) s.lw = v; },
      get lineDashOffset() { return s.dashOff; }, set lineDashOffset(v) { v = +v; if (Number.isFinite(v)) s.dashOff = v; },
      get globalCompositeOperation() { return s.op; }, set globalCompositeOperation(v) { s.op = String(v); },
      get imageSmoothingEnabled() { return s.smooth; }, set imageSmoothingEnabled(v) { s.smooth = !!v; },
      save() { stack.push({ ...s, dash: s.dash.slice() }); },
      restore() { if (stack.length) s = stack.pop(); },
      setTransform(a, b, c, d, e, f) {
        if (a && typeof a === 'object') ({ a, b, c, d, e, f } = a);
        else if (a === undefined) { a = d = 1; b = c = e = f = 0; }
        if (!ok(a, b, c, d, e, f)) return;
        s.a = a; s.b = b; s.c = c; s.d = d; s.e = e; s.f = f;
      },
      resetTransform() { s.a = s.d = 1; s.b = s.c = s.e = s.f = 0; },
      getTransform() { return new DOMMatrix([s.a, s.b, s.c, s.d, s.e, s.f]); },
      translate(x, y) { if (!ok(x, y)) return; s.e += s.a * x + s.c * y; s.f += s.b * x + s.d * y; },
      scale(x, y) { if (!ok(x, y)) return; s.a *= x; s.b *= x; s.c *= y; s.d *= y; },
      rotate(r) {
        if (!ok(r)) return;
        const co = Math.cos(r), si = Math.sin(r), { a, b, c, d } = s;
        s.a = a * co + c * si; s.b = b * co + d * si; s.c = c * co - a * si; s.d = d * co - b * si;
      },
      transform(A, B, C, D, E, F) {
        if (!ok(A, B, C, D, E, F)) return;
        const { a, b, c, d, e, f } = s;
        s.a = a * A + c * B; s.b = b * A + d * B; s.c = a * C + c * D; s.d = b * C + d * D;
        s.e = a * E + c * F + e; s.f = b * E + d * F + f;
      },
      drawImage(img, a1, a2, a3, a4, a5, a6, a7, a8) {
        const n = arguments.length, [iw, ih] = img ? srcSize(img) : [0, 0];
        if (n === 3) image(img, 0, 0, iw, ih, a1, a2, iw, ih);
        else if (n === 5) image(img, 0, 0, iw, ih, a1, a2, a3, a4);
        else if (n === 9) image(img, a1, a2, a3, a4, a5, a6, a7, a8);
      },
      fillRect(x, y, w, h) {
        if (!ok(x, y, w, h) || !w || !h) return;
        if (w < 0) { x += w; w = -w; }
        if (h < 0) { y += h; h = -h; }
        const c = solid(s.fillC);
        if (c) quad(white, x, y, w, h, 0.5, 0.5, 0.5, 0.5, c[0], c[1], c[2], c[3]);
      },
      clearRect() {},
      beginPath() { path = []; cur = null; },
      moveTo(x, y) { if (ok(x, y)) newSub(X(x, y), Y(x, y)); },
      lineTo(x, y) { if (!ok(x, y)) return; if (!cur) newSub(X(x, y), Y(x, y)); else cur.p.push(X(x, y), Y(x, y)); },
      closePath() { if (cur && cur.p.length) { cur.closed = true; newSub(cur.p[0], cur.p[1]); } },
      rect(x, y, w, h) {
        if (!ok(x, y, w, h)) return;
        newSub(X(x, y), Y(x, y));
        cur.p.push(X(x + w, y), Y(x + w, y), X(x + w, y + h), Y(x + w, y + h), X(x, y + h), Y(x, y + h));
        cur.closed = true; newSub(X(x, y), Y(x, y));
      },
      ellipse(x, y, rx, ry, rot, a0, a1, ccw = false) {
        if (!ok(x, y, rx, ry, rot, a0, a1) || rx < 0 || ry < 0) return;
        let sw = a1 - a0;
        if (!ccw) { if (sw >= TAU) sw = TAU; else { sw %= TAU; if (sw < 0) sw += TAU; } }
        else { if (-sw >= TAU) sw = -TAU; else { sw %= TAU; if (sw > 0) sw -= TAU; } }
        const r = Math.max(rx, ry) * Math.sqrt(Math.abs(s.a * s.d - s.b * s.c));
        const n = Math.max(4, Math.ceil((Math.abs(sw) / TAU) * Math.max(12, Math.min(72, r * 1.1))));
        const co = Math.cos(rot), si = Math.sin(rot);
        for (let i = 0; i <= n; i++) {
          const t = a0 + (sw * i) / n, ex = rx * Math.cos(t), ey = ry * Math.sin(t);
          const px = x + co * ex - si * ey, py = y + si * ex + co * ey;
          if (i === 0 && !(cur && cur.p.length)) newSub(X(px, py), Y(px, py));
          else cur.p.push(X(px, py), Y(px, py));
        }
      },
      arc(x, y, r, a0, a1, ccw = false) { g.ellipse(x, y, r, r, 0, a0, a1, ccw); },
      fill() { const c = solid(s.fillC); if (!c) return; for (const sp of path) if (sp.p.length >= 6) fillPoly(c, sp.p); },
      stroke() {
        const c = solid(s.strokeC); if (!c) return;
        const k = Math.sqrt(Math.abs(s.a * s.d - s.b * s.c)), w = s.lw * k;
        const dash = s.dash.length ? s.dash.map(v => v * k) : null;
        const dl = dash ? dash.reduce((q, v) => q + v, 0) : 0;
        for (const sp of path) {
          const p = sp.p.slice();
          if (sp.closed && p.length >= 4) p.push(p[0], p[1]);
          if (p.length < 4) continue;
          if (!dash || !(dl > 0)) {
            for (let i = 0; i + 3 < p.length; i += 2) seg(c, p[i], p[i + 1], p[i + 2], p[i + 3], w);
            continue;
          }
          let di = 0, left = dash[0], on = true, off = ((s.dashOff * k) % dl + dl) % dl;
          while (off > 0) { if (off >= left) { off -= left; di = (di + 1) % dash.length; left = dash[di]; on = !on; } else { left -= off; off = 0; } }
          for (let i = 0; i + 3 < p.length; i += 2) {
            let x0 = p[i], y0 = p[i + 1]; const x1 = p[i + 2], y1 = p[i + 3];
            let L0 = Math.hypot(x1 - x0, y1 - y0); if (!L0) continue;
            const ux = (x1 - x0) / L0, uy = (y1 - y0) / L0;
            while (L0 > 0) {
              const st = Math.min(left, L0), nx = x0 + ux * st, ny = y0 + uy * st;
              if (on) seg(c, x0, y0, nx, ny, w);
              x0 = nx; y0 = ny; L0 -= st; left -= st;
              if (left <= 1e-6) { di = (di + 1) % dash.length; left = dash[di]; on = !on; }
            }
          }
        }
      },
      setLineDash(a) { if (Array.isArray(a)) s.dash = a.length % 2 ? [...a, ...a] : a.slice(); },
      getLineDash() { return s.dash.slice(); },
      clip() {}, fillText() {}, strokeText() {}, measureText() { return { width: 0 }; },
    };
    return g;
  }

  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault(); lost = true; hasGroundTex = false; hasVillageTex = false;
    try { onLost(); } catch (err) { console.error(err); }
  });
  canvas.addEventListener('webglcontextrestored', () => {
    texMap = new WeakMap(); rgbaTexMap = new WeakMap(); depthTexMap = new WeakMap(); reg.clear(); bytes = 0;
    groundTex = villageTex = sceneColorTex = sceneMetaTex = shadowFboTex = compColorTex = compDepthTex = terrainTex = detailTex = maxMipTex = cloudTex = null;
    cwTexA = cwTexH = cwAtmoTex = cwLitColorTex = cwLitDepthTex = cwDofTex = cwBloomATex = cwBloomA2Tex = cwBloomBTex = cwBloomB2Tex = cwFinalTex = null;
    cwAtmoFbo = cwLitFbo = cwDofFbo = cwBloomAFbo = cwBloomA2Fbo = cwBloomBFbo = cwBloomB2Fbo = cwFinalFbo = null;
    cwWeatherVao = cwWeatherBuf = null;
    meshReady = false; cwReady = false; sceneDepthRb = smapTex = smapFbo = null;
    cwFboW = cwFboH = sceneW = sceneH = shadowW = shadowH = compW = compH = 0;
    try { init(); lost = false; onRestored(); } catch (err) { console.error(err); }
  });

  try { init(); } catch (err) { console.error('[hd2d-webgl2]', err); return null; }

  function setOctopathStrength(value) {
    octopathStrength = clamp01(value);
    return octopathStrength;
  }

  function setCwStrength(s, { fromSettings = false, userIntent = false } = {}) {
    // 網址 ?cw=0／?cw=1 只決定開場預設；玩家拉過拉桿就以玩家為準(不然拉了沒反應，看起來像壞掉)
    if (fromSettings && !userIntent && URL_CW_PINNED) return cwStrength;
    const k = Math.max(0, Math.min(1, Number.isFinite(Number(s)) ? Number(s) : 1));
    const mix = (a, b) => a + (b - a) * k;
    cwStrength = k;
    cwExposure = mix(CW_AT_ZERO.exposure, CW_AT_FULL.exposure);
    cwSat = mix(CW_AT_ZERO.sat, CW_AT_FULL.sat);
    cwVignette = mix(CW_AT_ZERO.vignette, CW_AT_FULL.vignette);
    cwAoGain = mix(CW_AT_ZERO.ao, CW_AT_FULL.ao);
    cwMistGain = mix(CW_AT_ZERO.mist, CW_AT_FULL.mist);
    cwBloomGain = mix(CW_AT_ZERO.bloom, CW_AT_FULL.bloom);
    cwBumpScale = mix(CW_AT_ZERO.bump, CW_AT_FULL.bump);
    cwGrain = mix(CW_AT_ZERO.grain, CW_AT_FULL.grain);
    cwOn = k > 0.02;   // 0 = 走原版 HD-2D 管線
    return cwStrength;
  }
  function setCinderwatch(on, { fromSettings = false, userIntent = false } = {}) {
    // 2026-11-23:網址帶 ?cw=0／?cw=1 時，設定頁的開關以前會被這行靜默忽略(切了沒反應，看起來就像「開跟關差不多」)。
    // 現在的規則:網址只決定「開場預設」；玩家親手按了設定頁的開關(userIntent)就以玩家為準。
    if (fromSettings && !userIntent && URL_CW_PINNED) return cwOn && cwReady;
    cwOn = !!on;
    return cwOn && cwReady;
  }
  function setCwOptions(opts = {}) {
    if (!opts || typeof opts !== 'object') return cwStats();
    if (typeof opts.on === 'boolean') cwOn = opts.on;
    if (typeof opts.quant === 'boolean') cwQuant = opts.quant;
    if (typeof opts.weather === 'boolean') cwWeatherOn = opts.weather;
    if (typeof opts.snap === 'boolean') cwSnapOn = opts.snap;
    if (typeof opts.lite === 'boolean') cwLite = opts.lite;
    if (Number.isFinite(opts.quality)) cwQuality = Math.max(0.55, Math.min(1.0, opts.quality));
    if (Number.isFinite(opts.exposure)) cwExposure = Math.max(0.2, Math.min(2.5, opts.exposure));
    if (Number.isFinite(opts.sat)) cwSat = Math.max(0.4, Math.min(1.8, opts.sat));
    if (Number.isFinite(opts.vignette)) cwVignette = Math.max(0, Math.min(0.85, opts.vignette));
    if (Number.isFinite(opts.ao)) cwAoGain = Math.max(0, Math.min(2.5, opts.ao));
    if (Number.isFinite(opts.mist)) cwMistGain = Math.max(0, Math.min(2.5, opts.mist));
    if (Number.isFinite(opts.bloom)) cwBloomGain = Math.max(0, Math.min(2.5, opts.bloom));
    if (Number.isFinite(opts.bump)) cwBumpScale = Math.max(0, Math.min(0.25, opts.bump));
    if (Number.isFinite(opts.grain)) cwGrain = Math.max(0, Math.min(0.12, opts.grain));
    return cwStats();
  }
  function setWeatherState(biome, rainOn, reducedMotion = false) {
    const b = biome || 'village';
    const r = !!rainOn;
    cwReducedMotion = !!reducedMotion;
    if (b !== cwBiome || r !== cwRainOn) {
      cwBiome = b;
      cwRainOn = r;
      cwWeatherTarget = cwWeatherPreset(b, r);
      cwWeatherFade = Math.min(cwWeatherFade, 0.35);
    }
  }
  function cwStats() {
    return {
      on: cwOn && cwReady,
      ready: cwReady,
      hdr: cwHdr,
      quant: cwQuant || ditherOn,
      weather: cwWeatherOn,
      snap: cwSnapOn,
      quality: cwQuality,
      lite: cwLite,
      strength: cwStrength,
      exposure: cwExposure,
      sat: cwSat,
      vignette: cwVignette,
      ao: cwAoGain,
      mist: cwMistGain,
      bloom: cwBloomGain,
      bump: cwBumpScale,
      grain: cwGrain,
      texLayers: CW_TEX_LAYERS,
      texSize: CW_TEX_N,
      weatherCount: CW_WEATHER_N,
      sceneRes: [sceneW, sceneH],
      outRes: [W, H],
      sub: [+cwSub[0].toFixed(3), +cwSub[1].toFixed(3)],
      ditherOfs: [cwDitherOfs[0], cwDitherOfs[1]],
      biome: cwBiome,
      rainOn: cwRainOn,
      pinned: URL_CW_PINNED,
      avgRenderMs: +cwAvgRenderMs.toFixed(2),
      night: +nightAmount.toFixed(3),
      nightUniformOk: !!(meshU && meshU.uNight),   // 著色器裡 uNight 有沒有解析到(diagnostic)
      lampGain: +lampGain().toFixed(3),
      nightBright: +nightBright.toFixed(3),
      nightMul: [+nightMul[0].toFixed(3), +nightMul[1].toFixed(3), +nightMul[2].toFixed(3)],
      nightMulOk: !!(cwCompU && cwCompU.uNightMul),
      nightBoostOk: !!(meshU && meshU.uNightBoost),
    };
  }

  return {
    isHD2D: true,
    gl, canvas, ctx, begin, composite, present, release, invalidate,
    // Cinderwatch 渲染管線 API
    setCinderwatch,
    setCwStrength,
    setOctopathStrength,
    getOctopathStrength: () => octopathStrength,
    getCwStrength: () => cwStrength,
    isCinderwatchOn: () => cwOn && cwReady,
    isCwWeatherOn: () => cwOn && cwReady && cwWeatherOn && qualityHigh && !cwReducedMotion,
    isCwPinned: () => URL_CW_PINNED,
    setCwOptions,
    setWeatherState,
    cwStats,
    // 夜間窗光(0 = 白天、1 = 深夜);pixel-ui 依畫面夜色強度呼叫
    setNightAmount,
    getNightAmount,
    setNightBright,
    getNightBright,
    // 真 3D 建築與地圖物件
    get has3D() { return meshLive(); },
    setMeshScene,
    setGhost,
    meshRect,
    meshAnchor,
    isMeshDecor: d => meshLive() && !!d && MESH_DECOR.has(d.type) && !d.walk && !d.regionSign,
    setMesh3D(v) { meshOn = !!v; smapDirty = true; return meshOn && meshReady; },   // 除錯/效能對照用
    meshStats: () => ({ ...meshStat, on: meshOn, ready: meshReady, lod: meshLod, density: +meshDensity.toFixed(2), smapSize, decorCount }),
    get lost() { return lost || gl.isContextLost(); },
    // 3D World & Camera API
    terrainHeight,
    syncGroundCanvases,
    updateCameraBasis,
    stepCamera,
    project3D,
    isOccluded3D,
    screenPoint,
    unproject,
    panByScreen,
    shiftTarget,
    setTarget,
    setPitch,
    tiltBy,
    resetAngle,
    rotDir,
    dirFromScreen,
    screenVec,
    setEntity3D,
    setOverlay2D,
    getDepthTag,
    restoreDepthTag,
    castShadow3D,
    makeFloorProject,
    shiftFloorXZ,
    camSig,
    drawGroundDecal3D,
    drawDepthSprite3D,
    setPointLights,
    setSceneBoost: on => { sceneBoostOn = !!on; },
    setDither: on => { ditherOn = !!on; },
    isDitherOn: () => ditherOn,
    setDof: v => { const n = Number(v); dofStrength = Number.isFinite(n) ? Math.max(0, Math.min(DOF_MAX, n)) : 1; return dofStrength; },
    getDof: () => dofStrength,
    targetXZ: () => ({ x: camX, z: camZ }),
    camForwardXZ: () => {
      const cb = YAW_C, sb = YAW_S;
      return { x: -cb, z: -sb, toCamX: cb, toCamZ: sb };
    },
    yaw: () => camYaw,
    pitch: () => camPitch,
    angleState: () => ({
      yawDeg: Math.round((((camYaw * 180) / Math.PI) % 360 + 360) % 360),
      pitchDeg: Math.round((camPitch * 180) / Math.PI),
      target: [+(camX.toFixed(2)), +(camZ.toFixed(2))],
      sceneRes: [sceneW, sceneH],
    }),
    degenStat: () => degenStat,
    setShadowClip: on => { shadowClipOn = !!on; },
    stats: () => ({
      mode: cwOn && cwReady ? 'hd2d-cinderwatch' : octopathOn ? 'hd2d-octopath' : 'hd2d-webgl2', lost, draws, instances: inst, shadows3D: shadow3DList.n,
      groundDecals: lastDecalCount, depthSprites: lastDepthSpriteCount,
      textures: reg.size, mb: +(bytes / 1048576).toFixed(1), uploads,
      sceneRes: [sceneW, sceneH], yawDeg: Math.round((camYaw * 180) / Math.PI), mesh3D: meshLive(),
      pitchDeg: Math.round((camPitch * 180) / Math.PI),
      cw: cwOn && cwReady, hdr: cwHdr,
      octopath: !cwOn && octopathOn, octopathStrength,
      renderer: gl.getParameter(gl.RENDERER),
    }),
    resetStats() { for (const k in uns) delete uns[k]; uploads = 0; },
  };
}

// 2026-12-01 exp/hd2d-full:新管線(src/hd2d-full/)重用的純資料與純函式。只多 export,舊管線的行為沒有改。
export {
  buildWorldData, interleaveMesh, decorHash, smoothstep as smoothstepJS,
  TAU, WORLD_TO_LOGICAL, VC_X, VC_Z, MAP_RES, MAP_WORLD, TEXEL_WORLD, MAP_MIN_X, MAP_MIN_Z,
  H_MIN, H_MAX, MAX_VIEW_Z, VILLAGE_H, DECOR_SCALE, FACE_CAMERA, MESH_STRIDE,
};
