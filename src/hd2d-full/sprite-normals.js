// sprite-normals.js — 像素 sprite 的法線圖（T03 / T05）。純 JS（也可跑在瀏覽器），不碰 GL。
//
// buildSpriteNormal(rgba, w, h, opts) → Uint8Array(w·h·4)
//   R,G,B = 法線 xyz，編碼 (n·0.5+0.5)·255；A = 高度（0..255，被 bevel 半徑正規化）。
//   座標系：x 朝畫面右、**y 朝畫面上**（影像列號向下為 −y，所以圖面往上凸的邊 n.y>0）、z 朝觀看者。
//   解碼：n = rgb/255·2−1。平地（透明處以外的平面）= (0,0,1)。
//
// 做法：alpha（門檻 ≥128）→ 三個半徑的近似高斯模糊（3 次盒狀）疊加成高度場：小半徑 = 外輪廓圓邊（bevel）、中大半徑 = 體積圓頂（volume）。
//   高度場處處 C1 平滑（沒有距離場中軸的折線，側光不會把身體切成兩半）→ 加上明度高頻（細節，輪廓線變凹槽）→ 中央差分求法線。
//   顏色從不被取樣混合：像素圖保持銳利，法線只是低頻資訊。
//   透明邊外擴 1px：緊鄰 sprite 的透明像素複製最近的內側法線（A=0），雙線性取樣不會從 (0.5,0.5,1) 滲色。
//
// 格子圖（atlas）：opts.cell = {w,h} 或單一數字，每格獨立處理，格外一律視為透明；改一格不會影響另一格。
// opts：cell, strength(1), bevel(px，預設依各格 sprite 大小自動 2..6), volume(0.45), detail(0.35), alphaCut(128)
//
// 效能：256×256 一張約 3–6 ms（Node，單格）。大 atlas 用 opts.region 只重算一部分（{x,y,w,h}，須對齊格子）。

const MAXN = 4096; void MAXN;
// 暫存緩衝（同尺寸重複利用，避免每張圖配置/GC）
const pool = new Map();
function buf(name, Type, len) { const k = name; let b = pool.get(k); if (!b || b.length < len) { b = new Type(len); pool.set(k, b); } return b.subarray(0, len); }

// 近似高斯（3 次盒狀模糊，可分離，格外視為 0）。dst 可與 src 同為不同緩衝；tmp 為同尺寸暫存
function boxPass(src, dst, cw, ch, r, horiz) {
  const inv = 1 / (2 * r + 1);
  const n = horiz ? cw : ch, lines = horiz ? ch : cw, step = horiz ? 1 : cw, lstep = horiz ? cw : 1;
  for (let l = 0; l < lines; l++) {
    const base = l * lstep;
    let sum = 0;
    for (let k = 0; k <= r && k < n; k++) sum += src[base + k * step];
    for (let i = 0; i < n; i++) {
      dst[base + i * step] = sum * inv;
      const add = i + r + 1, sub = i - r;
      if (add < n) sum += src[base + add * step];
      if (sub >= 0) sum -= src[base + sub * step];
    }
  }
}
function gaussBlur(src, cw, ch, sigma, dst) {
  const w = Math.round(Math.sqrt(4 * sigma * sigma + 1));
  const r = Math.max(1, Math.floor((w - 1) / 2));
  const t = buf('gbT', Float32Array, cw * ch);
  boxPass(src, dst, cw, ch, r, true); boxPass(dst, t, cw, ch, r, true); boxPass(t, dst, cw, ch, r, true);
  boxPass(dst, t, cw, ch, r, false); boxPass(t, dst, cw, ch, r, false); boxPass(dst, t, cw, ch, r, false);
  for (let i = 0; i < cw * ch; i++) dst[i] = t[i];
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
  // 高度 = 多半徑模糊 alpha 的疊加（處處平滑，沒有距離場中軸的折線）：
  //   B1（小半徑）→ 外輪廓圓邊；B2、B3（中、大半徑）→ 體積圓頂。高度在整個格內都有定義（不遮罩），梯度才連續。
  const m = buf('maskF', Float32Array, N);
  for (let i = 0; i < N; i++) m[i] = mask[i];
  const b1 = buf('b1', Float32Array, N), b2 = buf('b2', Float32Array, N), b3 = buf('b3', Float32Array, N);
  gaussBlur(m, cw, ch, Math.max(1, R * 0.8), b1);
  const hs = buf('hs', Float32Array, N);
  const k1 = R * 1.3, k2 = o.volume * size * 0.10, k3 = o.volume * size * 0.16;
  const hnorm = k1 + k2 + k3;
  if (k2 > 0) gaussBlur(m, cw, ch, Math.max(2, size * 0.06), b2); else b2.fill(0);
  if (k3 > 0) gaussBlur(m, cw, ch, Math.max(4, size * 0.16), b3); else b3.fill(0);
  for (let i = 0; i < N; i++) hs[i] = k1 * b1[i] + k2 * b2[i] + k3 * b3[i];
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
    out[p + 3] = Math.max(1, Math.min(255, Math.round(hs[i] / hnorm * 255)));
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
