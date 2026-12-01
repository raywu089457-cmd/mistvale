// Octopath Traveler 0 render reference translated for Mistvale's WebGL2 pipeline.
// Unreal-only settings stay here as evidence; runtime values are derived in hd2d-webgl2.js.

export const OCTOPATH_RENDER = Object.freeze({
  camera: Object.freeze({
    horizontalFovDeg: 40,
    filmbackWidth: 36,
    filmbackHeight: 20.25,
    focalLength: 49.5,
    aperture: 0.55,
    aspectRatio: 1.7777778,
  }),
  material: Object.freeze({
    metallic: 0.1,
    roughness: 1,
    specular: 0.2,
    normalPower: 1,
  }),
  post: Object.freeze({
    fixedExposure: 1,
    bloomIntensity: 2,
    bloomThreshold: 1,
    bloomSizeScale: 50,
    dofScale: 0.5,
    focalRegion: 900,
    nearTransitionRegion: 2000,
    farTransitionRegion: 3500,
    maxBokehSize: 5,
    nearBlurSize: 3,
    farBlurSize: 5,
    vignetteIntensity: 0.9,
    colorGamma: 0.675,
    colorSaturation: 1,
    sceneFringeIntensity: 0,
    ssrIntensity: 0,
    lut: 'LUT_Afternoon',
  }),
  texture: Object.freeze({
    spriteFilter: 'nearest',
    spriteMipFilter: 'point',
    spriteMipGen: 'simple-average',
    terrainFilter: 'bilinear',
  }),
  dither: Object.freeze({
    pattern: '4x4-ordered',
    worldSpriteAlpha: true,
  }),
  runtime: Object.freeze({
    // The reference camera focuses at 6250 cm. Mistvale depths are world units,
    // so the same focus/transition proportions are applied around camDist.
    focusReference: 6250,
    focusRegionRatio: 900 / 6250,
    nearTransitionRatio: 2000 / 6250,
    farTransitionRatio: 3500 / 6250,
    // LDR translation of the reference HDR bloom recipe.
    bloomThresholdLdr: 0.82,
    bloomGain: 0.55,
    fxaa: true,
  }),
});

export const OCTOPATH_DOF_PRESETS = Object.freeze({
  field: Object.freeze({ focusRegionRatio: 900 / 6250, nearTransitionRatio: 2000 / 6250, farTransitionRatio: 3500 / 6250, farMul: 1, scale: 0.5, bokehScale: 1 }),
  close: Object.freeze({ focusRegionRatio: 300 / 6250, nearTransitionRatio: 5000 / 6250, farTransitionRatio: 1 / 6250, farMul: 0, scale: 0.7, bokehScale: 2 }),
  soft: Object.freeze({ focusRegionRatio: 500 / 6250, nearTransitionRatio: 5000 / 6250, farTransitionRatio: 5000 / 6250, farMul: 1, scale: 1.5, bokehScale: 0.6 }),
  field3000: Object.freeze({ focusRegionRatio: 900 / 6250, nearTransitionRatio: 2000 / 6250, farTransitionRatio: 3000 / 6250, farMul: 1, scale: 0.5, bokehScale: 1 }),
});

const GRADE_BASE = Object.freeze({
  shadow: Object.freeze([1, 1, 1]), mid: Object.freeze([1, 1, 1]), high: Object.freeze([1, 1, 1]),
  gain: 1, gamma: 0.675, saturation: 1, tint: Object.freeze([1, 1, 1]), vignette: 0.9, fringe: 0,
  bloomGain: 0.55, bloomThreshold: 0.82,
});

const GRADES = Object.freeze({
  village: Object.freeze({ ...GRADE_BASE, shadow: Object.freeze([0.96, 0.94, 1.04]), high: Object.freeze([1.03, 1.00, 0.94]), gain: 1.05, gamma: 0.72, saturation: 1.02 }),
  forest: Object.freeze({ ...GRADE_BASE, shadow: Object.freeze([0.90, 0.96, 1.12]), mid: Object.freeze([0.98, 1.00, 1.02]), high: Object.freeze([1.04, 1.01, 0.94]), gamma: 0.70, saturation: 0.96, tint: Object.freeze([0.96, 0.99, 1.04]), bloomGain: 0.48, bloomThreshold: 0.80 }),
  taiga: Object.freeze({ ...GRADE_BASE, shadow: Object.freeze([0.90, 0.96, 1.10]), high: Object.freeze([0.98, 1.00, 1.04]), gamma: 0.72, saturation: 0.92, tint: Object.freeze([0.97, 0.99, 1.04]) }),
  desert: Object.freeze({ ...GRADE_BASE, shadow: Object.freeze([1.05, 0.95, 0.86]), mid: Object.freeze([1.03, 1.00, 0.94]), high: Object.freeze([1.08, 1.02, 0.90]), gain: 1.15, gamma: 0.72, saturation: 1.05, tint: Object.freeze([1.04, 1.01, 0.96]), bloomGain: 0.68, bloomThreshold: 0.78 }),
  plain: Object.freeze({ ...GRADE_BASE, shadow: Object.freeze([1.02, 0.98, 0.92]), gain: 1.20, gamma: 0.68, tint: Object.freeze([1.03, 1.01, 0.96]), bloomGain: 0.72, bloomThreshold: 0.80 }),
  snow: Object.freeze({ ...GRADE_BASE, shadow: Object.freeze([0.90, 0.96, 1.10]), high: Object.freeze([0.96, 0.99, 1.05]), gamma: 0.74, saturation: 0.90, tint: Object.freeze([0.96, 0.99, 1.05]), bloomGain: 0.45, bloomThreshold: 0.85 }),
  sea: Object.freeze({ ...GRADE_BASE, shadow: Object.freeze([0.92, 0.98, 1.10]), high: Object.freeze([0.98, 1.02, 1.08]), gamma: 0.72, saturation: 0.94, tint: Object.freeze([0.97, 1.00, 1.05]) }),
  heaven: Object.freeze({ ...GRADE_BASE, shadow: Object.freeze([0.94, 0.98, 1.12]), high: Object.freeze([1.04, 1.02, 1.08]), gamma: 0.70, saturation: 0.98, tint: Object.freeze([0.98, 1.00, 1.06]) }),
  hell: Object.freeze({ ...GRADE_BASE, shadow: Object.freeze([1.12, 1.02, 1.18]), mid: Object.freeze([1.04, 0.98, 1.02]), gain: 1.10, gamma: 0.66, fringe: 4, tint: Object.freeze([1.06, 0.97, 0.92]), bloomGain: 0.80, bloomThreshold: 0.75 }),
});

export function dofPresetForBiome(biome) {
  if (biome === 'desert' || biome === 'snow') return OCTOPATH_DOF_PRESETS.close;
  if (biome === 'sea' || biome === 'heaven') return OCTOPATH_DOF_PRESETS.soft;
  if (biome === 'hell') return OCTOPATH_DOF_PRESETS.field3000;
  return OCTOPATH_DOF_PRESETS.field;
}

export function octopathGrade(biome) {
  return GRADES[biome] || GRADES.village;
}

export function clamp01(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

export function verticalFovDeg(horizontalDeg, aspect) {
  const h = Math.max(1, Math.min(179, Number(horizontalDeg) || 40));
  const a = Math.max(0.1, Number(aspect) || 16 / 9);
  return 2 * Math.atan(Math.tan(h * Math.PI / 360) / a) * 180 / Math.PI;
}

export function octopathTint(biome) {
  switch (biome) {
    case 'desert':
    case 'plain':
      return [1.04, 1.01, 0.96];
    case 'snow':
    case 'taiga':
    case 'heaven':
      return [0.96, 0.99, 1.05];
    case 'hell':
      return [1.08, 0.94, 0.86];
    case 'forest':
      return [0.99, 1.01, 1.03];
    default:
      return [1, 1, 1];
  }
}
