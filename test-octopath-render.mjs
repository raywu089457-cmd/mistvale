import assert from 'node:assert/strict';
import {
  OCTOPATH_RENDER,
  OCTOPATH_DOF_PRESETS,
  clamp01,
  dofPresetForBiome,
  octopathGrade,
  octopathTint,
  verticalFovDeg,
} from './src/octopath-render.js';

const fov = verticalFovDeg(OCTOPATH_RENDER.camera.horizontalFovDeg, 16 / 9);
assert.ok(fov > 22.9 && fov < 23.2, `unexpected vertical FOV: ${fov}`);
assert.equal(clamp01(-1), 0);
assert.equal(clamp01(0.4), 0.4);
assert.equal(clamp01(2), 1);
assert.equal(clamp01('nope'), 0);

const geometryFov = 2 * Math.atan(OCTOPATH_RENDER.camera.filmbackWidth / (2 * OCTOPATH_RENDER.camera.focalLength)) * 180 / Math.PI;
assert.ok(Math.abs(geometryFov - OCTOPATH_RENDER.camera.horizontalFovDeg) < 0.05);
assert.equal(OCTOPATH_RENDER.material.metallic, 0.1);
assert.equal(OCTOPATH_RENDER.material.roughness, 1);
assert.equal(OCTOPATH_RENDER.material.specular, 0.2);
assert.equal(OCTOPATH_RENDER.post.vignetteIntensity, 0.9);
assert.equal(OCTOPATH_RENDER.texture.spriteFilter, 'nearest');
assert.equal(OCTOPATH_RENDER.texture.terrainFilter, 'bilinear');
assert.equal(OCTOPATH_RENDER.texture.spriteMipGen, 'simple-average');
assert.deepEqual(octopathTint('forest'), [0.99, 1.01, 1.03]);
assert.deepEqual(octopathTint('unknown'), [1, 1, 1]);
assert.equal(dofPresetForBiome('village'), OCTOPATH_DOF_PRESETS.field);
assert.equal(dofPresetForBiome('desert'), OCTOPATH_DOF_PRESETS.close);
assert.equal(dofPresetForBiome('sea'), OCTOPATH_DOF_PRESETS.soft);
assert.equal(dofPresetForBiome('hell'), OCTOPATH_DOF_PRESETS.field3000);
assert.equal(octopathGrade('hell').fringe, 4);
assert.equal(octopathGrade('hell').bloomGain, 0.80);
assert.equal(OCTOPATH_DOF_PRESETS.close.bokehScale, 2);
assert.deepEqual(octopathGrade('forest').shadow, [0.90, 0.96, 1.12]);
assert.equal(octopathGrade('unknown'), octopathGrade('village'));

console.log('octopath render profile ok');
