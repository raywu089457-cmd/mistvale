// hd2d-full-preview.mjs — 模組視覺抽查：用真的 WebGL2（headless Chrome）把 sprite 法線、LUT 色卡、材質函式小方塊渲染成 PNG。
// 輸出：output/hd2d-full/modules/{sprite-normals,lut-cards,materials,weather}.png
// 用法：node tools/checks/hd2d-full-preview.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { launch, ROOT } from './fix-a-lib.mjs';

const OUT = path.join(ROOT, 'output/hd2d-full/modules');
fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.html': 'text/html', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/__blank.html') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><meta charset=utf-8><body style="margin:0;background:#222">'); return; }
  const f = path.join(ROOT, u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; res.end('nf'); return; }
  res.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(base + '/__blank.html');
if (process.env.PREVIEW_TILE) await page.evaluate(t => { window.__TILE = t; }, +process.env.PREVIEW_TILE);   // 預覽用：放大每格以便檢視細節
const save = (name, dataUrl) => { fs.writeFileSync(path.join(OUT, name), Buffer.from(dataUrl.split(',')[1], 'base64')); console.log('wrote', path.join('output/hd2d-full/modules', name)); };

// ══════════ 1. sprite 法線 ══════════
const sprites = [
  { file: '/assets/heroes/archer.png', cell: { x: 0, y: 0, w: 100, h: 100 }, name: 'archer' },
  { file: '/assets/heroloom-monsters3/boar.png', cell: { x: 0, y: 0, w: 160, h: 160 }, name: 'boar' },
  { file: '/assets/heroloom-monsters3/treant.png', cell: { x: 0, y: 0, w: 160, h: 160 }, name: 'treant' },
];
const r1 = await page.evaluate(async ({ sprites }) => {
  const SN = await import('/src/hd2d-full/sprite-normals.js');
  const GLM = await import('/src/hd2d-full/glsl-library.js');
  const load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const S = 3, PAD = 6;
  const cols = 6, cw = 160 * S / 1.5 | 0;   // 顯示格大小（把 160 的圖放大 2 倍）
  const cell = 320, W = cols * cell, H = sprites.length * cell;
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const g = out.getContext('2d'); g.fillStyle = '#1c1e26'; g.fillRect(0, 0, W, H); g.imageSmoothingEnabled = false;
  const gl = document.createElement('canvas'); gl.width = gl.height = 320;
  const ctx = gl.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: false });
  const vs = `#version 300 es\nout vec2 vUv; void main(){ vec2 p = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID >> 1) == 0 ? -1.0 : 1.0); vUv = p * 0.5 + 0.5; vUv.y = 1.0 - vUv.y; gl_Position = vec4(p, 0.0, 1.0); }`;
  const fs = GLM.glslHeader('fs') + GLM.glslLib(['spriteNormal']) + `
    uniform sampler2D uT; uniform vec2 uTexel; in vec2 vUv; out vec4 o;
    void main(){ vec4 c = texture(uT, vUv); if (c.a < 0.5) { o = vec4(0.0); return; }
      vec3 n = spriteNormalLive(uT, vUv, uTexel, vec4(0.0, 0.0, 1.0, 1.0), 1.6, 1.5); o = vec4(n * 0.5 + 0.5, 1.0); }`;
  const sh = (t, s) => { const x = ctx.createShader(t); ctx.shaderSource(x, s); ctx.compileShader(x); if (!ctx.getShaderParameter(x, ctx.COMPILE_STATUS)) throw new Error(ctx.getShaderInfoLog(x)); return x; };
  const prog = ctx.createProgram(); ctx.attachShader(prog, sh(ctx.VERTEX_SHADER, vs)); ctx.attachShader(prog, sh(ctx.FRAGMENT_SHADER, fs)); ctx.linkProgram(prog);
  if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) throw new Error(ctx.getProgramInfoLog(prog));
  const timing = [];
  for (let r = 0; r < sprites.length; r++) {
    const sp = sprites[r], img = await load(sp.file);
    const c = document.createElement('canvas'); c.width = sp.cell.w; c.height = sp.cell.h;
    const cg = c.getContext('2d'); cg.drawImage(img, sp.cell.x, sp.cell.y, sp.cell.w, sp.cell.h, 0, 0, sp.cell.w, sp.cell.h);
    const id = cg.getImageData(0, 0, c.width, c.height), w = c.width, h = c.height;
    const t0 = performance.now(); const nm = SN.buildSpriteNormal(id.data, w, h); timing.push(performance.now() - t0);
    let bx0 = w, by0 = h, bx1 = 0, by1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (id.data[(y * w + x) * 4 + 3] >= 128) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
    bx0 -= 2; by0 -= 2; bx1 += 3; by1 += 3;   // 留 1px 外擴可見
    const bw = bx1 - bx0, bh = by1 - by0, scale = Math.max(1, Math.floor(300 / Math.max(bw, bh))), ox = (cell - bw * scale) / 2, oy = (cell - bh * scale) / 2;
    const draw = (col, canvas) => { g.drawImage(canvas, bx0, by0, bw, bh, col * cell + ox, r * cell + oy, bw * scale, bh * scale); };
    // col 0：原圖
    draw(0, c);
    // col 1：JS 法線圖（RGB 直接顯示，無法線的像素透明）
    const nmC = document.createElement('canvas'); nmC.width = w; nmC.height = h;
    const nmD = nmC.getContext('2d').createImageData(w, h);
    for (let i = 0; i < w * h; i++) { const inside = id.data[i * 4 + 3] >= 128, dil = !inside && nm[i * 4 + 2] < 255; nmD.data.set([nm[i * 4], nm[i * 4 + 1], nm[i * 4 + 2], inside ? 255 : dil ? 90 : 0], i * 4); }
    nmC.getContext('2d').putImageData(nmD, 0, 0); draw(1, nmC);
    // col 2：GLSL 即時法線
    const tex = ctx.createTexture(); ctx.bindTexture(ctx.TEXTURE_2D, tex);
    ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, c);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.NEAREST); ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.NEAREST);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE); ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
    gl.width = w; gl.height = h; ctx.viewport(0, 0, w, h); ctx.clearColor(0, 0, 0, 0); ctx.clear(ctx.COLOR_BUFFER_BIT);
    ctx.useProgram(prog); ctx.uniform1i(ctx.getUniformLocation(prog, 'uT'), 0); ctx.uniform2f(ctx.getUniformLocation(prog, 'uTexel'), 1 / w, 1 / h);
    ctx.drawArrays(ctx.TRIANGLE_STRIP, 0, 4); draw(2, gl);
    // col 3..5：左燈／右燈／雙燈。點光（螢幕空間），高度 = A 通道 × 6 作為像素的 z
    const lit = (lights) => {
      const lc = document.createElement('canvas'); lc.width = w; lc.height = h;
      const ld = lc.getContext('2d').createImageData(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4; if (id.data[i + 3] < 128) continue;
        const nx = nm[i] / 127.5 - 1, ny = nm[i + 1] / 127.5 - 1, nz = nm[i + 2] / 127.5 - 1, pz = nm[i + 3] / 255 * 6;
        let r = 0.12, gg = 0.13, b = 0.2;   // 環境（冷色）
        for (const L of lights) {
          const lx = bx0 + L.x * bw, ly = by0 + L.y * bh, dx = lx - x, dy = -(ly - y), dz = L.z * bw - pz, d = Math.hypot(dx, dy, dz);
          const k = Math.max(0, (nx * dx + ny * dy + nz * dz) / d) * Math.min(3.0, (bw * 0.9) ** 2 / (d * d) * 2.2);
          r += L.c[0] * k; gg += L.c[1] * k; b += L.c[2] * k;
        }
        const a = [id.data[i], id.data[i + 1], id.data[i + 2]].map(v => (v / 255) ** 2.2);
        const ch = [r, gg, b].map((v, k) => Math.min(255, 255 * (1 - Math.exp(-a[k] * v * 3.2)) ** (1 / 2.2)));
        ld.data.set([ch[0], ch[1], ch[2], 255], i);
      }
      lc.getContext('2d').putImageData(ld, 0, 0); return lc;
    };
    const left = { x: -0.7, y: 0.3, z: 0.5, c: [1.7, 1.0, 0.45] }, right = { x: 1.7, y: 0.3, z: 0.5, c: [0.4, 0.8, 1.7] };
    draw(3, lit([left])); draw(4, lit([right])); draw(5, lit([left, right]));
  }
  g.font = '15px sans-serif'; g.fillStyle = '#fff'; g.textBaseline = 'top';
  ['原圖', 'JS 法線圖（T03）', 'GLSL 即時法線', '左燈（暖）', '右燈（冷）', '左右兩盞'].forEach((t, i) => g.fillText(t, i * cell + 8, 6));
  return { url: out.toDataURL('image/png'), timing };
}, { sprites });
save('sprite-normals.png', r1.url); console.log('normal build ms per sprite:', r1.timing.map(t => t.toFixed(2)).join(', '));

// ══════════ 2. LUT 色卡 ══════════
const r2 = await page.evaluate(async () => {
  const L = await import('/src/hd2d-full/lut.js');
  const card = (w, h) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, h * 0.4); sky.addColorStop(0, '#6fa2e0'); sky.addColorStop(1, '#bfd8ee'); g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.fillStyle = '#5c8a3c'; g.fillRect(0, h * 0.4, w, h * 0.6);                                  // 草地
    g.fillStyle = '#8a7a66'; g.fillRect(0, h * 0.62, w, h * 0.12);                               // 土路
    g.fillStyle = '#e2b15a'; g.beginPath(); g.moveTo(w * 0.1, h * 0.45); g.lineTo(w * 0.3, h * 0.25); g.lineTo(w * 0.5, h * 0.45); g.fill();   // 茅草屋頂
    g.fillStyle = '#dba872'; g.fillRect(w * 0.13, h * 0.45, w * 0.34, h * 0.17);                  // 灰泥牆
    g.fillStyle = '#ffd47c'; g.fillRect(w * 0.2, h * 0.5, w * 0.06, h * 0.07);                    // 窗光
    g.fillStyle = '#6c4226'; g.fillRect(w * 0.33, h * 0.5, w * 0.06, h * 0.12);
    g.fillStyle = '#3f6e3c'; g.beginPath(); g.moveTo(w * 0.7, h * 0.58); g.lineTo(w * 0.78, h * 0.28); g.lineTo(w * 0.86, h * 0.58); g.fill();   // 松樹
    g.fillStyle = '#7b7c85'; g.fillRect(w * 0.55, h * 0.54, w * 0.08, h * 0.06);                  // 石頭
    // 膚色
    ['#f2cfa8', '#e8b890', '#c68e63', '#8d5a3b'].forEach((c2, i) => { g.fillStyle = c2; g.fillRect(w * (0.05 + i * 0.08), h * 0.78, w * 0.07, h * 0.1); });
    // 灰階與飽和色條
    for (let i = 0; i < 10; i++) { const v = Math.round(i / 9 * 255); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(w * (0.42 + i * 0.055), h * 0.78, w * 0.055, h * 0.07); }
    ['#cf3b33', '#e8c25a', '#62953c', '#33558f', '#8fdcff', '#d46ab0'].forEach((c2, i) => { g.fillStyle = c2; g.fillRect(w * (0.42 + i * 0.09), h * 0.86, w * 0.09, h * 0.1); });
    return g.getImageData(0, 0, w, h);
  };
  const W = 200, H = 140, biomes = ['village', 'forest', 'desert', 'snow', 'hell'], slots = ['day', 'dusk', 'night', 'late'];
  const out = document.createElement('canvas'); out.width = (biomes.length + 1) * W; out.height = (slots.length) * H + 24;
  const g = out.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, out.width, out.height);
  const src = card(W, H), N = 32, o = [0, 0, 0];
  const put = (cx, cy, fn) => {
    const d = new ImageData(W, H);
    for (let i = 0; i < W * H; i++) { const r = src.data[i * 4] / 255, gg = src.data[i * 4 + 1] / 255, b = src.data[i * 4 + 2] / 255; const c = fn(r, gg, b); d.data.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], i * 4); }
    g.putImageData(d, cx, cy);
  };
  g.fillStyle = '#fff'; g.font = '13px sans-serif'; g.textBaseline = 'top';
  ['原圖（恆等）', ...biomes].forEach((t, i) => g.fillText(t, i * W + 6, 5));
  slots.forEach((s, r) => {
    put(0, 24 + r * H, (a, b, c) => [a, b, c]);
    biomes.forEach((bm, k) => { const lut = L.lutFor(bm, s, N); put((k + 1) * W, 24 + r * H, (a, b, c) => [...L.sampleLUT(lut, N, a, b, c, o)]); });
    g.fillStyle = '#fff'; g.fillText(s, 6, 24 + r * H + 6);
  });
  return out.toDataURL('image/png');
});
save('lut-cards.png', r2);

// ══════════ 3. 材質函式小方塊 ══════════
const r3 = await page.evaluate(async () => {
  const G = await import('/src/hd2d-full/glsl-library.js');
  const CW = await import('/src/cw-materials.js');
  const det = CW.makeCwDetailTextures();
  const T = (typeof window !== "undefined" && window.__TILE) || 192, tiles = [];
  const PRE = `
uniform sampler2DArray uA; uniform float uTime; in vec2 vUv; out vec4 hd_out;
vec3 dAlb(vec2 uv, float layer) { return texture(uA, vec3(uv, layer)).rgb * 2.0; }
float dH(vec2 uv, float layer) { return texture(uA, vec3(uv, layer)).a; }
vec3 dN(vec2 uv, float layer, float k) { const float e = 1.0 / 64.0; return hdHeightToNormal(dH(uv - vec2(e, 0.0), layer), dH(uv + vec2(e, 0.0), layer), dH(uv - vec2(0.0, e), layer), dH(uv + vec2(0.0, e), layer), k); }
vec3 lit(vec3 alb, vec3 n, vec3 L) { return alb * (0.28 + 0.95 * max(dot(n, L), 0.0)); }
vec3 skyCol(vec3 r) { return mix(vec3(0.55, 0.62, 0.7), vec3(0.25, 0.45, 0.85), clamp(r.y, 0.0, 1.0)); }
`;
  const T0 = (name, libs, body) => tiles.push({ name, libs, body });
  T0('T24 銳利像素 (左最近點／中雙線性／右銳利)', ['pixelAA', 'triplanar'], `
vec3 shade(vec2 uv) { vec2 u = uv * 0.34; vec2 sz = vec2(64.0);
  vec3 a = texture(uA, vec3(texelSnapUV(u, sz), 4.0)).rgb * 2.0, b = texture(uA, vec3(u, 4.0)).rgb * 2.0, c = sharpTexArray(uA, u, 4.0, sz).rgb * 2.0;
  vec3 col = uv.x < 0.333 ? a : uv.x < 0.666 ? b : c; return col * vec3(0.8, 0.78, 0.74); }`);
  T0('T25 POM 16 層＋自陰影（右）／凹凸（左）', ['pom', 'triplanar'], `
vec3 shade(vec2 uv) { vec2 u = uv * 2.0; vec3 V = normalize(vec3(-0.42, -0.28, 0.86)), L = normalize(vec3(0.55, 0.38, 0.62));
  vec3 base = vec3(0.7, 0.66, 0.6);
  if (uv.x < 0.5) { vec3 n = dN(u, 4.0, 5.0); return lit(base * dAlb(u, 4.0), n, L); }
  float hS; vec2 p = pomUV(uA, 4.0, u, V, 16, 0.085, hS);
  float sh = pomSelfShadow(uA, 4.0, p, L, hS, 0.085, 8);
  vec3 n = dN(p, 4.0, 2.0); float ao = mix(0.55, 1.0, hS);
  return base * dAlb(p, 4.0) * (0.22 * ao + 0.95 * max(dot(n, L), 0.0) * sh); }`);
  T0('T28 三軸投影球（左：只用俯視平面，側面拉成條紋／右：三軸）', ['triplanar'], `
vec3 shade(vec2 uv) { vec2 c = vec2(uv.x < 0.5 ? 0.25 : 0.75, 0.5); vec2 q = (uv - c) / 0.22; float r2 = dot(q, q); if (r2 > 1.0) return vec3(0.16, 0.17, 0.2);
  vec3 n = vec3(q.x, -q.y, sqrt(1.0 - r2)); vec3 pos = n * 1.6 + (uv.x < 0.5 ? 0.0 : 3.7); vec3 L = normalize(vec3(-0.4, 0.5, 0.75));
  vec3 alb = uv.x < 0.5 ? texture(uA, vec3(pos.xz * 0.7, 1.0)).rgb * 2.0 : triplanarArray(uA, 1.0, pos, n, 0.7, 6.0).rgb * 2.0;
  return lit(alb * vec3(0.8, 0.78, 0.76), n, L); }`);
  T0('T31 法線強度 0 / 1 / 2.2', ['normalIntensity', 'triplanar'], `
vec3 shade(vec2 uv) { vec2 u = uv * vec2(3.0, 1.0) * 0.8; float k = uv.x < 0.333 ? 0.0 : uv.x < 0.666 ? 1.0 : 2.2;
  vec3 n = normalIntensityTS(dN(u, 1.0, 5.0), k); vec3 L = normalize(vec3(0.6, 0.4, 0.55)); return lit(vec3(0.75) * dAlb(u, 1.0), n, L); }`);
  T0('T32 高度混合（上線性／下高度混合）', ['heightBlend', 'triplanar'], `
vec3 shade(vec2 uv) { vec2 u = uv * 2.0; float t = smoothstep(0.2, 0.8, uv.x);
  vec3 a = dAlb(u, 8.0) * vec3(0.4, 0.6, 0.3) * 1.2, b = dAlb(u, 1.0) * vec3(0.75, 0.72, 0.7);
  float ha = dH(u, 0.0 + 8.0), hb = dH(u, 1.0);
  float w = uv.y < 0.5 ? t : heightBlend(ha, hb, t, 0.12);
  return mix(a, b, w); }`);
  T0('T30 焦散（淺水底，右邊較深）', ['caustics', 'water'], `
vec3 shade(vec2 uv) { vec3 pos = vec3(uv.x * 6.0, -0.4 - uv.x * 2.6, uv.y * 6.0); vec3 L = normalize(vec3(-0.3, 0.9, 0.25));
  vec3 sand = dAlb(uv * 3.0, 0.0) * vec3(0.9, 0.82, 0.62); float depth = -pos.y;
  float c = causticsProjected(pos, L, 0.0, uTime, 0.55) * causticsDepthFade(depth);
  vec3 col = sand * (0.55 + 0.35) + vec3(0.9, 0.95, 1.0) * c * 0.55 * sand;
  return waterColumn(col, depth, vec3(0.5, 0.14, 0.07), vec3(0.04, 0.22, 0.28)); }`);
  T0('T34 閃砂（上視角 A／下視角 B）', ['sparkle', 'triplanar'], `
vec3 shade(vec2 uv) { vec3 pos = vec3(uv.x * 5.0, 0.0, uv.y * 5.0); vec3 N = vec3(0.0, 1.0, 0.0), L = normalize(vec3(-0.3, 0.8, 0.5));
  vec3 V = uv.y < 0.5 ? normalize(vec3(0.45, 0.62, 0.65)) : normalize(vec3(0.1, 0.8, 0.6));
  vec3 sand = dAlb(uv * 3.0, 0.0) * vec3(1.0, 0.86, 0.6);
  float sp = sandSparkle(pos, N, V, L, 8.0, 0.06, 0.0, uTime); return lit(sand, N, L) + vec3(1.0, 0.92, 0.7) * sp * 4.0; }`);
  T0('T35 雨天濕潤（左乾／右濕＋積水）', ['wet', 'normalIntensity', 'triplanar'], `
vec3 shade(vec2 uv) { vec2 u = uv * 2.0; vec3 pos = vec3(uv.x * 5.0, 0.0, uv.y * 5.0); vec3 n = vec3(0.0, 1.0, 0.0); vec3 L = normalize(vec3(0.12, 0.42, -0.9)), V = normalize(vec3(0.0, 0.4, 0.92));   // 掠射視角、逆光（太陽在積水的鏡面方向附近）
  vec3 alb = vec3(0.7, 0.67, 0.62) * dAlb(u, 4.0); float rough = 0.85; vec3 nn = normalize(n + (dN(u, 4.0, 2.0) - vec3(0.0, 0.0, 1.0)).xzy * vec3(1.0, 0.0, 1.0));
  float mask = 0.0; if (uv.x > 0.5) mask = applyWetness(alb, rough, nn, pos, dH(u, 4.0), 0.9, 0.7, uTime, 0.9);
  vec3 H = normalize(L + V); float spec = pow(max(dot(nn, H), 0.0), mix(12.0, 260.0, 1.0 - rough)) * (1.0 - rough) * 2.0;
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(nn, V), 0.0), 5.0);
  return lit(alb, nn, L) + vec3(1.0, 0.95, 0.85) * spec + skyCol(reflect(-V, nn)) * fres * mix(0.05, 1.0, mask); }`);
  T0('T36 海水吸收＋泡沫（左岸→右深）', ['water', 'caustics', 'flow', 'triplanar'], `
vec3 shade(vec2 uv) { float depth = smoothstep(0.1, 1.0, uv.x) * 3.0 + (uv.y - 0.5) * 0.2; vec3 pos = vec3(uv.x * 6.0, 0.0, uv.y * 6.0);
  vec3 sand = dAlb(uv * 3.0, 0.0) * vec3(0.95, 0.85, 0.62) * 0.8;
  if (uv.x < 0.1) return sand * 1.05;
  vec3 n = flowNormalProc(pos.xz * 0.8, vec2(0.3, 0.1), uTime, 0.4); vec2 off = refractOffset(n, depth, 0.05);
  vec3 bed = dAlb((uv + off) * 3.0, 0.0) * vec3(0.95, 0.85, 0.62) * 0.8;
  vec3 col = waterColumn(bed, depth, vec3(0.55, 0.16, 0.08), vec3(0.03, 0.2, 0.3));
  vec3 L = normalize(vec3(-0.3, 0.8, 0.3)), V = normalize(vec3(0.0, 0.75, 0.65)); vec3 H = normalize(L + V);
  col += vec3(1.0, 0.95, 0.85) * pow(max(dot(n, H), 0.0), 120.0) * 0.8 + skyCol(reflect(-V, n)) * (0.04 + 0.96 * pow(1.0 - V.y * n.y, 5.0)) * 0.6;
  col = mix(col, vec3(0.95), shoreFoam(depth, pos.xz, uTime, 0.5) * 0.8); return col; }`);
  T0('T37 流向法線（t=1.0 左 ／ t=1.6 右，順時針流）', ['flow', 'water'], `
vec3 shade(vec2 uv) { vec2 q = fract(uv * vec2(2.0, 1.0)); float tt = uv.x < 0.5 ? 1.0 : 1.6; vec2 c = q - 0.5; vec2 flow = vec2(-c.y, c.x) * 3.0;
  vec3 n = flowNormalProc(q * 4.0, flow, tt, 0.6); vec3 L = normalize(vec3(-0.3, 0.8, 0.4)), V = vec3(0.0, 0.8, 0.6), H = normalize(L + V);
  return vec3(0.04, 0.18, 0.26) + vec3(0.9) * pow(max(dot(n, H), 0.0), 40.0) * 0.8 + skyCol(reflect(-V, n)) * (0.1 + 0.9 * pow(1.0 - n.y * V.y, 5.0)) * 0.7; }`);
  T0('T26 Dither 過渡（上 Bayer8／下 IGN，t 由 0→1；兩端無網點）', ['dither'], `
vec3 shade(vec2 uv) { float t = uv.x; vec2 fc = floor(gl_FragCoord.xy); bool keep = uv.y < 0.5 ? transitionKeep(t, fc) : (t >= 0.999 ? true : (t <= 0.001 ? false : ditherKeepIGN(t, fc)));
  return keep ? vec3(0.95, 0.8, 0.4) : vec3(0.12, 0.14, 0.2); }`);
  T0('T38 夜間窗光（部分不點燈）＋自發光編碼', ['emissive'], `
vec3 shade(vec2 uv) { vec3 wall = vec3(0.34, 0.3, 0.27) * 0.22; vec2 g = uv * vec2(6.0, 5.0); vec2 f = fract(g), id = floor(g);
  float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.25, f.y) * step(f.y, 0.8);
  float lit1 = windowLit(vec3(id, 0.0) * 0.5, 0.9, 0.35, 0.6);
  vec3 em = vec3(1.0, 0.72, 0.36) * lit1 * 3.0; em = decodeEmissive(encodeEmissive(em));
  vec3 col = mix(wall, vec3(0.04, 0.06, 0.1) + em, win); return col / (1.0 + col * 0.35); }`);
  T0('T29 世界座標 UV（左 2×2、右 4×3 世界單位，磚同大）', ['worldUV', 'triplanar'], `
vec3 shade(vec2 uv) { bool small = uv.x < 0.4; vec2 size = small ? vec2(2.0, 2.0) : vec2(4.0, 3.0); vec2 o = small ? vec2(0.03, 0.27) : vec2(0.44, 0.08); vec2 r = vec2(small ? 0.35 : 0.53, small ? 0.35 : 0.4);
  vec2 q = (uv - o) / r; if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return vec3(0.13, 0.14, 0.17);
  vec3 pos = vec3(q.x * size.x, (1.0 - q.y) * size.y, 0.0) * (small ? 1.0 : 0.5 / 0.5); vec2 wuv = worldUV(pos, vec3(0.0, 0.0, 1.0), 64.0) * 0.5;
  return dAlb(wuv * 1.0, 2.0) * vec3(0.8, 0.72, 0.62); }`);
  const cols = 5, rows = Math.ceil(tiles.length / cols), LH = 50;
  const out = document.createElement('canvas'); out.width = cols * T; out.height = rows * (T + LH);
  const g = out.getContext('2d'); g.fillStyle = '#15171d'; g.fillRect(0, 0, out.width, out.height);
  const cv = document.createElement('canvas'); cv.width = cv.height = T;
  const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true });
  const vsSrc = `#version 300 es\nout vec2 vUv; void main(){ vec2 p = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID >> 1) == 0 ? -1.0 : 1.0); vUv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
  gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, det.width, det.height, det.layers, 0, gl.RGBA, gl.UNSIGNED_BYTE, det.data);
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
  const errs = [];
  g.font = '12px sans-serif'; g.textBaseline = 'top';
  tiles.forEach((t, i) => {
    const fsSrc = G.glslHeader('fs') + G.glslLib(['common', 'triplanar', ...t.libs]) + PRE + t.body + `\nvoid main() { vec3 c = shade(vUv); hd_out = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0); }`;
    const mk = (type, s) => { const x = gl.createShader(type); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) errs.push(t.name + ': ' + gl.getShaderInfoLog(x)); return x; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vsSrc)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fsSrc)); gl.linkProgram(p);
    const cx = (i % cols) * T, cy = Math.floor(i / cols) * (T + LH);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { errs.push(t.name + ' link: ' + gl.getProgramInfoLog(p)); return; }
    gl.viewport(0, 0, T, T); gl.useProgram(p); gl.uniform1i(gl.getUniformLocation(p, 'uA'), 0); gl.uniform1f(gl.getUniformLocation(p, 'uTime'), 1.7);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); g.drawImage(cv, cx, cy + LH);
    g.fillStyle = '#fff'; { let line = '', ly = cy + 3; for (const ch of t.name) { if (g.measureText(line + ch).width > T - 8) { g.fillText(line, cx + 4, ly); ly += 15; line = ''; } line += ch; } g.fillText(line, cx + 4, ly); }
  });
  return { url: out.toDataURL('image/png'), errs, n: tiles.length };
});
if (r3.errs.length) { console.log('MATERIAL PREVIEW SHADER ERRORS:\n' + r3.errs.join('\n')); }
save(process.env.PREVIEW_TILE ? 'materials-large.png' : 'materials.png', r3.url);

// ══════════ 4. 天氣粒子（用 WEATHER shader 實際畫幾幀） ══════════
const r4 = await page.evaluate(async () => {
  const W = await import('/src/hd2d-full/weather-particles.js');
  const cv = document.createElement('canvas'); cv.width = 320; cv.height = 240;
  const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: true });
  const mk = (type, s) => { const x = gl.createShader(type); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
  const prog = gl.createProgram(); gl.attachShader(prog, mk(gl.VERTEX_SHADER, W.WEATHER_VS_GLSL)); gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, W.WEATHER_FS_GLSL)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  // 簡單透視：相機在 (0,14,22) 看向 (0,2,0)
  const eye = [0, 6, 12], tgt = [0, 2, 0], up = [0, 1, 0];
  const sub = (a, b) => a.map((v, i) => v - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
  const f = nrm(sub(tgt, eye)), r = nrm(cross(f, up)), u = cross(r, f);
  const view = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -(r[0] * eye[0] + r[1] * eye[1] + r[2] * eye[2]), -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]), f[0] * eye[0] + f[1] * eye[1] + f[2] * eye[2], 1];
  const fov = 35 * Math.PI / 180, a = 320 / 240, n = 0.1, fa = 200, t = 1 / Math.tan(fov / 2);
  const proj = [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0];
  const mul = (A, B) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) for (let k = 0; k < 4; k++) o[c * 4 + rr] += A[k * 4 + rr] * B[c * 4 + k]; return o; };
  const vp = new Float32Array(mul(proj, view));
  const kinds = ['rain', 'snow', 'leaf', 'firefly', 'ash'];
  const out = document.createElement('canvas'); out.width = kinds.length * 320; out.height = 240; const g = out.getContext('2d');
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const vb = gl.createBuffer(); const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(0, 1);
  kinds.forEach((k, i) => {
    const p = W.WEATHER_PARAMS[k], seeds = W.buildParticleSeeds(p.count[2], 5);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
    const bg = k === 'firefly' || k === 'ash' ? [0.04, 0.06, 0.12, 1] : [0.3, 0.36, 0.45, 1];
    gl.viewport(0, 0, 320, 240); gl.clearColor(...bg); gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(prog);
    const U = W.weatherUniforms(k, { time: 4.2, center: [0, 0, 0], camPos: eye, camRight: r, camUp: u, viewProj: vp, density: 1, fade: 1, ambient: [0.5, 0.55, 0.65], wind: [0.6, 0.2] });
    for (const [name, v] of Object.entries(U)) {
      const loc = gl.getUniformLocation(prog, name); if (!loc) continue;
      if (name === 'uViewProj') gl.uniformMatrix4fv(loc, false, v); else if (name === 'uKind' || name === 'uHasDepth') gl.uniform1i(loc, v);
      else if (typeof v === 'number') gl.uniform1f(loc, v); else if (v.length === 2) gl.uniform2fv(loc, v); else if (v.length === 3) gl.uniform3fv(loc, v); else if (v.length === 4) gl.uniform4fv(loc, v);
    }
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, seeds.length / 4); g.drawImage(cv, i * 320, 0);
    g.fillStyle = '#fff'; g.font = '14px sans-serif'; g.fillText(k + ' ×' + seeds.length / 4, i * 320 + 6, 14);
  });
  return out.toDataURL('image/png');
});
save('weather.png', r4);
await browser.close(); server.close();
