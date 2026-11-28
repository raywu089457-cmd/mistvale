// mesh-vertex-count.mjs — 列出每個 3D 建築與地圖物件的頂點數(改幾何前後比較用): node tools/mesh-vertex-count.mjs [--json]
import { buildModel, BUILDING_KINDS, MESH_DECOR } from '../src/hd2d-meshes.js';
const rows = []; let tb = 0, tp = 0;
for (const k of BUILDING_KINDS) { const m = buildModel(k); rows.push({ kind: k, group: 'building', verts: m.count }); tb += m.count; }
for (const k of MESH_DECOR) { const m = buildModel(k, 1, 1); if (m) { rows.push({ kind: k, group: 'prop', verts: m.count }); tp += m.count; } }
if (process.argv.includes('--json')) console.log(JSON.stringify({ buildings: tb, props: tp, rows }));
else { for (const r of rows) console.log(r.group.padEnd(9), r.kind.padEnd(16), r.verts); console.log('buildings total', tb, '| props total (variant 1)', tp); }
