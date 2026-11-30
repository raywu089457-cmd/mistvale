// bake-gradient.js — 頂點漸層假 GI（T27）。純 JS，對 hd2d-meshes 的 buildModel() 結果烘「每頂點」資料。
//
// bakeVertexGradient(mesh, opts) → { ao: Uint8Array(count·4), bounce: [r,g,b], ms }
//   ao 的 RGBA（每頂點 4 byte，可直接當 normalized UNSIGNED_BYTE attribute；255 = 不遮蔽/不壓暗）：
//     R = 凹角 AO（半球射線對模型本身的遮蔽）
//     G = 高度漸層（底部壓暗、簷下壓暗，往上漸亮）
//     B = 地面反光權重（朝下、貼近地面的面吃到地面反彈色，0..255）
//     A = 255（保留）
//   bounce = 地面反光色（線性 RGB 0..1，預設暖土色）；著色器：lit = albedo·(…)·ao.r·ao.g + albedo·bounce·ao.b·k。
//   最終亮度建議：occ = ao.r · ao.g（兩者相乘），ground = ao.b。
// 做法：把模型三角形光柵到 3D 佔據格（體素 0.25），每個頂點沿法線半球射 N 條固定方向射線（沿路最多走 maxDist），
//   再加一條垂直向上的射線量「簷下」。同位置同法線的頂點只算一次（平面四邊形的 6 個頂點只有 4 個位置）。
// 全模型合計 < 400 ms：quality 控制射線數（'fast' 6、預設 8、'hi' 14）；node 實測見 test-hd2d-full.mjs。
//
// opts：{ voxel=0.25, rays=8, maxDist=1.8, strength=0.7, bottomDark=0.5, gradH=1.4, eaveDark=0.4, eaveDist=1.4, ground:[r,g,b] }

const DIRS = (() => {   // 單位半球（z 朝上）上的固定方向（黃金螺旋，cos 加權：越靠近法線越多）
  const out = [];
  const n = 16;
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n), a = i * 2.399963;
    out.push([Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(Math.max(0, 1 - r * r))]);
  }
  return out;
})();

function voxelize(mesh, vs, mn, dims) {
  const [nx, ny, nz] = dims, g = new Uint8Array(nx * ny * nz), P = mesh.pos;
  const mark = (x, y, z) => {
    const ix = Math.floor((x - mn[0]) / vs), iy = Math.floor((y - mn[1]) / vs), iz = Math.floor((z - mn[2]) / vs);
    if (ix >= 0 && iy >= 0 && iz >= 0 && ix < nx && iy < ny && iz < nz) g[(iz * ny + iy) * nx + ix] = 1;
  };
  for (let t = 0; t + 2 < mesh.count; t += 3) {
    const a = t * 3, b = a + 3, c = a + 6;
    const ex = Math.max(Math.abs(P[b] - P[a]), Math.abs(P[c] - P[a]), Math.abs(P[c] - P[b]));
    const ey = Math.max(Math.abs(P[b + 1] - P[a + 1]), Math.abs(P[c + 1] - P[a + 1]), Math.abs(P[c + 1] - P[b + 1]));
    const ez = Math.max(Math.abs(P[b + 2] - P[a + 2]), Math.abs(P[c + 2] - P[a + 2]), Math.abs(P[c + 2] - P[b + 2]));
    const steps = Math.max(1, Math.ceil(Math.max(ex, ey, ez) / (vs * 0.6)));
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) {
      const u = i / steps, v = j / steps, w = 1 - u - v;
      mark(P[a] * w + P[b] * u + P[c] * v, P[a + 1] * w + P[b + 1] * u + P[c + 1] * v, P[a + 2] * w + P[b + 2] * u + P[c + 2] * v);
    }
  }
  return g;
}

export function bakeVertexGradient(mesh, opts = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const o = { voxel: 0.25, rays: 8, maxDist: 1.8, strength: 0.7, bottomDark: 0.5, gradH: 1.4, eaveDark: 0.4, eaveDist: 1.4, ground: [0.62, 0.48, 0.32], ...opts };
  const n = mesh.count, vs = o.voxel, pad = Math.ceil((o.maxDist + 0.5) / vs) * vs;
  const mn = [mesh.min[0] - pad, mesh.min[1] - 0.5, mesh.min[2] - pad];
  const dims = [Math.ceil((mesh.max[0] + pad - mn[0]) / vs) + 1, Math.ceil((mesh.max[1] + pad - mn[1]) / vs) + 1, Math.ceil((mesh.max[2] + pad - mn[2]) / vs) + 1];
  const grid = voxelize(mesh, vs, mn, dims);
  const [gx, gy, gz] = dims;
  const solid = (x, y, z) => {
    const ix = Math.floor((x - mn[0]) / vs), iy = Math.floor((y - mn[1]) / vs), iz = Math.floor((z - mn[2]) / vs);
    return ix >= 0 && iy >= 0 && iz >= 0 && ix < gx && iy < gy && iz < gz && grid[(iz * gy + iy) * gx + ix] === 1;
  };
  const march = (px, py, pz, dx, dy, dz, maxD) => {   // 回傳命中距離，沒命中 = Infinity
    const step = vs * 0.8;
    for (let d = vs * 1.5; d <= maxD; d += step) if (solid(px + dx * d, py + dy * d, pz + dz * d)) return d;
    return Infinity;
  };
  const rays = Math.min(DIRS.length, o.rays);
  const out = new Uint8Array(n * 4), memo = new Map();
  const P = mesh.pos, N = mesh.nrm, y0 = mesh.min[1];
  for (let i = 0; i < n; i++) {
    const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2];
    let nx = N[i * 4] / 127, ny = N[i * 4 + 1] / 127, nz = N[i * 4 + 2] / 127;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const key = `${Math.round(px * 16)},${Math.round(py * 16)},${Math.round(pz * 16)},${Math.round(nx * 4)},${Math.round(ny * 4)},${Math.round(nz * 4)}`;
    let r = memo.get(key);
    if (!r) {
      // 切線基底
      const ref = Math.abs(ny) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      let tx = ny * ref[2] - nz * ref[1], ty = nz * ref[0] - nx * ref[2], tz = nx * ref[1] - ny * ref[0];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
      // 沿法線抬一點，避開自己所在的體素
      const ox = px + nx * vs * 0.9, oy = py + ny * vs * 0.9, oz = pz + nz * vs * 0.9;
      let occ = 0, wsum = 0;
      for (let k = 0; k < rays; k++) {
        const d = DIRS[k];
        const dx = tx * d[0] + bx * d[1] + nx * d[2], dy = ty * d[0] + by * d[1] + ny * d[2], dz = tz * d[0] + bz * d[1] + nz * d[2];
        const hit = march(ox, oy, oz, dx, dy, dz, o.maxDist);
        const w = d[2] + 0.2;
        wsum += w;
        if (hit !== Infinity) occ += w * (1 - hit / (o.maxDist + 1e-6));
      }
      const ao = 1 - o.strength * (occ / wsum);
      // 簷下：往正上方射；牆面（法線偏水平）才有意義
      const horiz = 1 - Math.abs(ny);
      let eave = 1;
      if (horiz > 0.5) {
        const hit = march(ox, oy, oz, 0, 1, 0, o.eaveDist);
        if (hit !== Infinity) eave = 1 - o.eaveDark * (1 - hit / o.eaveDist);
      }
      // 高度漸層：底部壓暗往上漸亮（平滑），簷下乘上去
      const h = py - y0, tH = Math.min(1, Math.max(0, h / o.gradH)), sH = tH * tH * (3 - 2 * tH);
      const grad = (o.bottomDark + (1 - o.bottomDark) * sH) * eave;
      // 地面反光：朝下或貼地的面
      const near = 1 - Math.min(1, Math.max(0, h / 1.6));
      const facing = Math.min(1, Math.max(0, -ny * 0.6 + 0.4 * (1 - Math.abs(ny))));
      const bounce = near * near * facing;
      r = [Math.round(255 * Math.max(0, ao)), Math.round(255 * Math.min(1, Math.max(0, grad))), Math.round(255 * bounce)];
      memo.set(key, r);
    }
    out[i * 4] = r[0]; out[i * 4 + 1] = r[1]; out[i * 4 + 2] = r[2]; out[i * 4 + 3] = 255;
  }
  return { ao: out, bounce: o.ground.slice(), ms: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0 };
}
