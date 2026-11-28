// Cinderwatch 程序化 11 層材質與 3D 表面分類單元測試（純 Node、免瀏覽器）
import assert from 'node:assert/strict';
import {
  makeCwDetailTextures,
  classifySurface,
  computeTriangleTriplanarUV,
  cwWeatherPreset,
  cwBiomeCover,
  CW_TEX_LAYERS,
  CW_TEX_N,
  CW_LAYER_NAMES,
  L_THATCH,
  L_MASON,
  L_WOOD,
  L_METAL,
  L_CLOTH,
  L_SLATE,
  L_ROCK,
  L_DIRT,
} from './src/cw-materials.js';
import { buildModel, bakeStatic, BUILDING_KINDS, MESH_DECOR } from './src/hd2d-meshes.js';

// 1. 驗證 11 層 64×64 RGBA 貼圖陣列：大小正確、每層都有真實紋理變化且無 NaN
const tex = makeCwDetailTextures();
assert.equal(tex.width, CW_TEX_N);
assert.equal(tex.height, CW_TEX_N);
assert.equal(tex.layers, CW_TEX_LAYERS);
assert.equal(tex.data.length, CW_TEX_N * CW_TEX_N * 4 * CW_TEX_LAYERS);

const layerBytes = CW_TEX_N * CW_TEX_N * 4;
for (let l = 0; l < CW_TEX_LAYERS; l++) {
  let minR = 255, maxR = 0, minH = 255, maxH = 0, sumR = 0;
  for (let i = 0; i < CW_TEX_N * CW_TEX_N; i++) {
    const o = l * layerBytes + i * 4;
    const r = tex.data[o], h = tex.data[o + 3];
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
    sumR += r;
  }
  const meanR = sumR / (CW_TEX_N * CW_TEX_N);
  assert.ok(maxR - minR >= 8, `layer ${l} (${CW_LAYER_NAMES[l]}) has albedo variation (${minR}..${maxR})`);
  assert.ok(maxH - minH >= 15, `layer ${l} (${CW_LAYER_NAMES[l]}) has height variation (${minH}..${maxH})`);
  assert.ok(meanR >= 80 && meanR <= 165, `layer ${l} (${CW_LAYER_NAMES[l]}) mean albedo centered near 127.5 (${meanR.toFixed(1)})`);
}

// 2. 驗證全部 15 棟建築＋plot 空地的分類與三平面 UV 覆蓋率
const layerHits = new Set();
let glowCount = 0, swayCount = 0;
for (const kind of BUILDING_KINDS) {
  const m = buildModel(kind, 0);
  const maxY = Math.max(0.5, m.max[1] || 4);
  const kindLayers = new Set();
  for (let i = 0; i < m.count; i += 3) {
    const pb = m.col[i * 4 + 3];
    const r = m.col[i * 4], g = m.col[i * 4 + 1], b = m.col[i * 4 + 2];
    const nx = m.nrm[i * 4] / 127, ny = m.nrm[i * 4 + 1] / 127, nz = m.nrm[i * 4 + 2] / 127;
    const s = classifySurface(kind, pb, r, g, b, nx, ny, nz, m.pos[i * 3 + 1], maxY);
    assert.ok(Number.isInteger(s.layer) && s.layer >= 0 && s.layer < CW_TEX_LAYERS, `${kind}: valid layer`);
    assert.ok(s.rough >= 0.05 && s.rough <= 1.0, `${kind}: valid rough`);
    assert.ok(s.sway >= 0 && s.sway <= 1.0, `${kind}: valid sway`);
    assert.ok(s.emis >= 0 && s.emis <= 1.0, `${kind}: valid emis`);
    layerHits.add(s.layer);
    kindLayers.add(s.layer);
    if (s.emis > 0.1) glowCount++;
    if (s.sway > 0.1) swayCount++;

    const uv = computeTriangleTriplanarUV(
      m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2],
      m.pos[(i + 1) * 3], m.pos[(i + 1) * 3 + 1], m.pos[(i + 1) * 3 + 2],
      m.pos[(i + 2) * 3], m.pos[(i + 2) * 3 + 1], m.pos[(i + 2) * 3 + 2],
      nx, ny, nz, s.uvs
    );
    for (const v of uv) assert.ok(v >= -32767 && v <= 32767, `${kind}: Int16 UV in bounds`);
  }
  if (kind === 'inn') assert.ok(kindLayers.has(L_THATCH) && kindLayers.has(L_WOOD) && kindLayers.has(L_MASON), 'inn uses thatch+wood+mason');
  if (kind === 'forge') assert.ok(kindLayers.has(L_MASON) && kindLayers.has(L_METAL), 'forge uses mason+metal');
  if (kind === 'academy') assert.ok(kindLayers.has(L_SLATE) && kindLayers.has(L_MASON), 'academy uses slate+mason');
  if (kind === 'hall') assert.ok(kindLayers.has(L_CLOTH), 'hall banners use cloth');
}
assert.ok(glowCount > 20, `emissive surfaces detected (${glowCount})`);
assert.ok(swayCount > 10, `swaying building banners/flags detected (${swayCount})`);

// 3. 驗證全部 24 種地圖物件分類（樹木樹冠風動、岩石、遺跡、雕像金屬）
let treeSwayTris = 0;
for (const kind of MESH_DECOR) {
  const m = buildModel(kind, 1, 1);
  const maxY = Math.max(0.5, m.max[1] || 3);
  const kindLayers = new Set();
  for (let i = 0; i < m.count; i += 3) {
    const pb = m.col[i * 4 + 3];
    const s = classifySurface(kind, pb, m.col[i * 4], m.col[i * 4 + 1], m.col[i * 4 + 2], m.nrm[i * 4] / 127, m.nrm[i * 4 + 1] / 127, m.nrm[i * 4 + 2] / 127, m.pos[i * 3 + 1], maxY);
    layerHits.add(s.layer);
    kindLayers.add(s.layer);
    if (kind === 'oak' && s.sway > 0.2) treeSwayTris++;
  }
  if (kind === 'oak') assert.ok(kindLayers.has(L_WOOD) && kindLayers.has(L_DIRT), 'oak has wood trunk + dappled foliage');
  if (kind === 'boulders') assert.ok(kindLayers.has(L_ROCK), 'boulders use rock');
  if (kind === 'monument') assert.ok(kindLayers.has(L_METAL) && kindLayers.has(L_MASON), 'monument uses metal knight + mason');
}
assert.ok(treeSwayTris > 20, `oak canopy has wind sway (${treeSwayTris} tris)`);
assert.ok(layerHits.size >= 9, `diverse procedural layers used (${layerHits.size}/${CW_TEX_LAYERS})`);

// 4. 驗證 bakeStatic 的 spans 精確覆蓋所有頂點
const baked = bakeStatic([
  { kind: 'oak', x: 12, y: 1.5, z: -8, yaw: 0.4, scale: 0.86, variant: 1 },
  { kind: 'boulders', x: -5, y: 2.0, z: 7, yaw: 1.2, scale: 1.0, variant: 0 },
]);
assert.equal(baked.spans.length, 2);
assert.equal(baked.spans[0].first, 0);
assert.equal(baked.spans[0].count + baked.spans[1].count, baked.count);

// 5. 驗證天氣預設與生態區覆蓋層
for (const b of ['village', 'meadow', 'forest', 'birch', 'taiga', 'desert', 'snow', 'mountain']) {
  const w = cwWeatherPreset(b, false);
  const wr = cwWeatherPreset(b, true);
  assert.ok(w.n[0] + w.n[1] <= 1.0 && wr.n[0] + wr.n[1] <= 1.0, `weather counts valid for ${b}`);
  const cov = cwBiomeCover(b);
  assert.equal(cov.cover.length, 4);
}

console.log(`PASS: cw-materials — 11×64×64 procedural textures verified, ${layerHits.size} layers mapped across ${BUILDING_KINDS.size} buildings + ${MESH_DECOR.size} props, ${glowCount} emissive tris, ${swayCount}+${treeSwayTris} swaying tris.`);
