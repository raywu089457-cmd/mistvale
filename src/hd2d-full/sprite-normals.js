// sprite-normals.js — 像素 sprite 的法線圖（T03 / T05）。純 JS（也可跑在瀏覽器），不碰 GL。
//
// buildSpriteNormal(rgba, w, h, opts) → Uint8Array(w·h·4)
//   R,G,B = 法線 xyz，編碼 (n·0.5+0.5)·255；A = 高度（0..255，被 bevel 半徑正規化）。
//   座標系：x 朝畫面右、**y 朝畫面上**（影像列號向下為 −y，所以圖面往上凸的邊 n.y>0）、z 朝觀看者。
//   解碼：n = rgb/255·2−1。平地（透明處以外的平面）= (0,0,1)。
//
// 做法：alpha（門檻 ≥128）→ 精確距離場（Felzenszwalb EDT）→ 圓潤邊（bevel）＋大尺度圓頂（volume）→
//   輕微 [1 2 1] 平滑（消除階梯邊的 90°/0° 交錯，法線才不會刺眼）→ 加上明度高頻（細節，輪廓線變凹槽）→ 中央差分求法線。
//   顏色從不被取樣混合：像素圖保持銳利，法線只是低頻資訊。
//   透明邊外擴 1px：緊鄰 sprite 的透明像素複製最近的內側法線（A=0），雙線性取樣不會從 (0.5,0.5,1) 滲色。
//
// 格子圖（atlas）：opts.cell = {w,h} 或單一數字，每格獨立處理，格外一律視為透明；改一格不會影響另一格。
// opts：cell, strength(1), bevel(px，預設依各格 sprite 大小自動 2..6), volume(0.45), detail(0.35), alphaCut(128)
//
// 效能：256×256 一張約 3–6 ms（Node，單格）。大 atlas 用 opts.region 只重算一部分（{x,y,w,h}，須對齊格子）。

const MAXN = 4096;
const INF = 1e20;
const v1 = new Int32Array(MAXN), z1 = new Float64Array(MAXN + 2);
// 暫存緩衝（同尺寸重複利用，避免每張圖配置/GC）
const pool = new Map();
function buf(name, Type, len) { const k = name; let b = pool.get(k); if (!b || b.length < len) { b = new Type(len); pool.set(k, b); } return b.subarray(0, len); }

// 一維平方距離轉換（Felzenszwalb）。in/out 皆長度 n 的 Float64 視圖
function edt1d(g, n, d) {
  const inter = (q, p) => ((g[q] + q * q) - (g[p] + p * p)) / (2 * q - 2 * p);
  let k = 0;
  v1[0] = 0; z1[0] = -INF; z1[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = inter(q, v1[k]);
    while (s <= z1[k]) { k--; s = inter(q, v1[k]); }
    k++; v1[k] = q; z1[k] = s; z1[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z1[k + 1] < q) k++;
    const p = v1[k];
    d[q] = (q - p) * (q - p) + g[p];
  }
}

// 單一格：in mask（Uint8，格內座標），回傳每像素到最近「外部」的距離（外部 = 透明或格外）
function distanceInside(mask, cw, ch, out) {
  // 加 1px 外框，讓貼著格邊的 sprite 也當成有邊（格外視為透明）
  const W = cw + 2, H = ch + 2;
  const g = buf('edtG', Float64Array, W * H), tmp = buf('edtT', Float64Array, W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const inside = x > 0 && y > 0 && x <= cw && y <= ch && mask[(y - 1) * cw + (x - 1)];
    g[y * W + x] = inside ? INF : 0;
  }
  // 欄
  const colIn = buf('edtCi', Float64Array, Math.max(W, H)), colOut = buf('edtCo', Float64Array, Math.max(W, H));
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) colIn[y] = g[y * W + x];
    edt1d(colIn, H, colOut);
    for (let y = 0; y < H; y++) tmp[y * W + x] = colOut[y];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) colIn[x] = tmp[y * W + x];
    edt1d(colIn, W, colOut);
    for (let x = 0; x < W; x++) tmp[y * W + x] = colOut[x];
  }
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    out[y * cw + x] = mask[y * cw + x] ? Math.sqrt(tmp[(y + 1) * W + (x + 1)]) : 0;
  }
}

function blur121(src, cw, ch, dst, weightMask) {
  // 可分離 [1 2 1]/4；格外（與 weightMask=0 的像素）以 0 計，對 d 與 L 的用途不同：d 用 plain，L 用 mask 正規化
  const t = buf('blurT', Float32Array, cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = y * cw + x;
    const a = x > 0 ? src[i - 1] : 0, b = src[i], c = x < cw - 1 ? src[i + 1] : 0;
    t[i] = (a + 2 * b + c) * 0.25;
  }
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = y * cw + x;
    const a = y > 0 ? t[i - cw] : 0, b = t[i], c = y < ch - 1 ? t[i + cw] : 0;
    dst[i] = (a + 2 * b + c) * 0.25;
  }
  void weightMask;
}

function processCell(rgba, W, x0, y0, cw, ch, o, out) {
  const mask = buf('mask', Uint8Array, cw * ch), L = buf('L', Float32Array, cw * ch);
  mask.fill(0); L.fill(0);
  let minx = cw, maxx = -1, miny = ch, maxy = -1, count = 0;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const p = ((y0 + y) * W + (x0 + x)) * 4, i = y * cw + x;
    if (rgba[p + 3] >= o.alphaCut) {
      mask[i] = 1; count++;
      L[i] = (0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) / 255;
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
    }
  }
  const N = cw * ch;
  // 預設：平地
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const p = ((y0 + y) * W + (x0 + x)) * 4;
    out[p] = 128; out[p + 1] = 128; out[p + 2] = 255; out[p + 3] = 0;
  }
  if (!count) return;
  const size = Math.max(maxx - minx + 1, maxy - miny + 1);
  const R = o.bevel > 0 ? o.bevel : Math.max(2, Math.min(6, Math.round(size * 0.07)));
  const R2 = Math.max(R * 2, size * 0.32);   // 圓頂尺度
  const d = buf('d', Float32Array, N);
  distanceInside(mask, cw, ch, d);
  // 高度：bevel 圓弧 + 圓頂
  const hgt = buf('hgt', Float32Array, N); hgt.fill(0);
  for (let i = 0; i < N; i++) {
    if (!mask[i]) continue;
    const dd = d[i];                                       // 邊緣像素 d=1
    const u = Math.min(dd - 0.5, R) / R;                  // 0 在邊、1 在內側
    const bev = R * Math.sqrt(Math.max(0, 1 - (1 - Math.max(u, 0)) * (1 - Math.max(u, 0))));
    const dome = Math.sqrt(Math.min(dd, R2) / R2) * R2 * 0.5;
    hgt[i] = bev + o.volume * dome;
  }
  // 平滑（階梯邊）：先對高度做 [1 2 1]；格外與透明視為 0 高度（邊緣自然收尾）
  const hs = buf('hs', Float32Array, N);
  blur121(hgt, cw, ch, hs);
  // 明度高頻：L − blur(L)，以 alpha 正規化，避免輪廓外的 0 把邊緣拉暗
  const Lm = buf('Lm', Float32Array, N), Wm = buf('Wm', Float32Array, N), Lb = buf('Lb', Float32Array, N), Wb = buf('Wb', Float32Array, N);
  for (let i = 0; i < N; i++) { Lm[i] = L[i]; Wm[i] = mask[i]; }
  blur121(Lm, cw, ch, Lb); blur121(Wm, cw, ch, Wb);
  const detailAmp = o.detail * R * 0.9;
  for (let i = 0; i < N; i++) {
    if (!mask[i]) continue;
    const mean = Wb[i] > 1e-4 ? Lb[i] / Wb[i] : L[i];
    hs[i] += (L[i] - mean) * detailAmp;
  }
  // 中央差分 → 法線。高度函式 H(x,y)，格外/透明邊以邊緣像素鏡射（clamp）處理，使邊緣處的斜率來自 bevel 本身
  const H = (x, y) => {
    if (x < 0 || y < 0 || x >= cw || y >= ch) return 0;
    return hs[y * cw + x];
  };
  const s = o.strength;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = y * cw + x;
    if (!mask[i]) continue;
    const dx = (H(x + 1, y) - H(x - 1, y)) * 0.5, dy = (H(x, y + 1) - H(x, y - 1)) * 0.5;
    // n = (−dH/dx, +dH/dy_img, 1)：影像列向下，y 朝上 → 上緣（上方 H 較低）n.y>0
    let nx = -dx * s, ny = dy * s, nz = 1;
    const inv = 1 / Math.hypot(nx, ny, nz);
    nx *= inv; ny *= inv; nz *= inv;
    const p = ((y0 + y) * W + (x0 + x)) * 4;
    out[p] = Math.round((nx * 0.5 + 0.5) * 255);
    out[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    out[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    out[p + 3] = Math.max(1, Math.min(255, Math.round(hs[i] / (R * 1.6) * 255)));
  }
  // 透明邊外擴 1px（4 鄰域，格內），A 維持 0
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = y * cw + x;
    if (mask[i]) continue;
    let src = -1;
    if (x > 0 && mask[i - 1]) src = i - 1; else if (x < cw - 1 && mask[i + 1]) src = i + 1;
    else if (y > 0 && mask[i - cw]) src = i - cw; else if (y < ch - 1 && mask[i + cw]) src = i + cw;
    if (src < 0) continue;
    const sx = src % cw, sy = (src - sx) / cw;
    const ps = ((y0 + sy) * W + (x0 + sx)) * 4, p = ((y0 + y) * W + (x0 + x)) * 4;
    out[p] = out[ps]; out[p + 1] = out[ps + 1]; out[p + 2] = out[ps + 2]; out[p + 3] = 0;
  }
}

export function buildSpriteNormal(rgba, w, h, opts = {}) {
  const o = { strength: 1, bevel: 0, volume: 0.45, detail: 0.35, alphaCut: 128, ...opts };
  const cell = typeof o.cell === 'number' ? { w: o.cell, h: o.cell } : (o.cell || { w, h });
  const out = opts.out || new Uint8Array(w * h * 4);
  const reg = o.region || { x: 0, y: 0, w, h };
  for (let cy = Math.floor(reg.y / cell.h) * cell.h; cy < reg.y + reg.h && cy < h; cy += cell.h) {
    for (let cx = Math.floor(reg.x / cell.w) * cell.w; cx < reg.x + reg.w && cx < w; cx += cell.w) {
      processCell(rgba, w, cx, cy, Math.min(cell.w, w - cx), Math.min(cell.h, h - cy), o, out);
    }
  }
  return out;
}

// 方便取值（測試與預覽用）
export function decodeNormal(buf, i) {
  return [buf[i] / 127.5 - 1, buf[i + 1] / 127.5 - 1, buf[i + 2] / 127.5 - 1];
}

// ── 即時版（給沒快取的圖）──────────────────────────────────────────────────
// 取 8 個鄰點（半徑 r 像素）的 alpha 與明度，Sobel 求梯度。沒有距離場，所以只有邊緣約 r 像素內有圓弧、內部細節來自明度；
// 座標系、編碼與 JS 版相同：回傳 n ∈ [−1,1]³（x 右、y 上、z 朝觀看者）。
//   cell：vec4(minUV, maxUV)，格外的取樣視為透明（atlas 不滲色）；不用 atlas 傳 vec4(0,0,1,1)。
//   用法：vec3 n = spriteNormalLive(uTex, uv, 1.0 / vec2(textureSize(uTex, 0)), cellRect, 1.0, 1.5);
export const SPRITE_NORMAL_GLSL = `
float sn_alpha(sampler2D t, vec2 uv, vec4 cell) {
  vec2 inside = step(cell.xy, uv) * step(uv, cell.zw);
  return texture(t, uv).a * inside.x * inside.y;
}
vec2 sn_al(sampler2D t, vec2 uv, vec4 cell) {   // x = alpha（二值化軟門檻）、y = 明度（alpha 加權）
  vec2 inside = step(cell.xy, uv) * step(uv, cell.zw);
  vec4 c = texture(t, uv);
  float a = smoothstep(0.35, 0.65, c.a) * inside.x * inside.y;
  return vec2(a, dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)) * a);
}
vec3 spriteNormalLive(sampler2D t, vec2 uv, vec2 texel, vec4 cell, float strength, float radius) {
  vec2 o = texel * radius;
  vec2 c  = sn_al(t, uv, cell);
  vec2 e  = sn_al(t, uv + vec2( o.x, 0.0), cell), w  = sn_al(t, uv + vec2(-o.x, 0.0), cell);
  vec2 n_ = sn_al(t, uv + vec2(0.0, -o.y), cell), s_ = sn_al(t, uv + vec2(0.0,  o.y), cell);   // 影像 v 向下為 +
  vec2 ne = sn_al(t, uv + vec2( o.x, -o.y), cell), nw = sn_al(t, uv + vec2(-o.x, -o.y), cell);
  vec2 se = sn_al(t, uv + vec2( o.x,  o.y), cell), sw = sn_al(t, uv + vec2(-o.x,  o.y), cell);
  if (c.x < 0.5) return vec3(0.0, 0.0, 1.0);
  // 邊緣：alpha 的 Sobel 梯度（指向 sprite 內部）→ 法線朝外 = −梯度。內部另有一小段 bevel 感：拿 alpha 平滑量
  float ax = (ne.x + 2.0 * e.x + se.x) - (nw.x + 2.0 * w.x + sw.x);
  float ay = (se.x + 2.0 * s_.x + sw.x) - (ne.x + 2.0 * n_.x + nw.x);   // 影像向下為 +
  // 明度細節（只在內部有效；以 alpha 加權平均後比較，輪廓線處不拉扯）
  float lx = (ne.y + 2.0 * e.y + se.y) - (nw.y + 2.0 * w.y + sw.y);
  float ly = (se.y + 2.0 * s_.y + sw.y) - (ne.y + 2.0 * n_.y + nw.y);
  vec2 g = vec2(-ax, ay) * 0.55 + vec2(-lx, ly) * 0.16;   // x 右、y 上
  // alpha 越往右越大 = 內部在右 = 邊緣法線朝左 = −x；影像向下為 +，所以 y 取正號
  vec3 n = normalize(vec3(g * strength, 1.0));
  return n;
}
`;
