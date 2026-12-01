// hd2d-full/weather.js — 天氣粒子(T14)。粒子本體是 weather-particles.js;這裡管「哪個地區、什麼天氣、幾點」要哪幾種粒子,以及種類之間的淡入淡出。
// 畫在「景深前」pass,軟深度,所以遠近會跟著景深模糊。
import { buildParticleSeeds, weatherUniforms, WEATHER_PARAMS, WEATHER_VS_GLSL, WEATHER_FS_GLSL } from './weather-particles.js';

export const WEATHER_N = WEATHER_PARAMS.rain.count[2];
export const WEATHER_PROGRAMS = [['weather', WEATHER_VS_GLSL, WEATHER_FS_GLSL]];

// 一層 = [名稱, 種類, 密度, 覆寫]。night:只在夜裡出現(螢火蟲);day:只在白天
const LEAF = (density, color, o = {}) => ['leaf', 'leaf', density, { color: [...color, 0.9], noSea: true, ...o }];
const FIREFLY = d => ['firefly', 'firefly', d, { night: true, size: [0.05, 0.085], color: [2.2, 2.0, 0.55, 0] }];
export function weatherLayers(biome, rain) {
  if (biome === 'snow' || biome === 'peak') return [['snow', 'snow', rain ? 1 : 0.6, {}]];
  if (biome === 'hell') return [['ash', 'ash', 1, {}]];
  if (rain && biome !== 'desert' && biome !== 'heaven') return [['rain', 'rain', 1, {}], ['splash', 'snow', 0.10, { vel: [0.4, -2.2, 0.3], color: [0.72, 0.80, 0.92, 0.9], alpha: [0.16, 0, 0], size: [0.05, 0.09] }]];
  switch (biome) {
    case 'desert': return [['dust', 'snow', 0.28, { vel: [3.6, -0.12, 1.7], color: [1.0, 0.80, 0.56, 0.9], alpha: [0.30, 0, 0], size: [0.03, 0.06], sway: [0.3, 1.0], yRange: [0, 6], noSea: true }]];
    case 'heaven': return [['motes', 'firefly', 0.8, { color: [1.5, 1.25, 0.7, 0], alpha: [0.5, 0.6, 0], size: [0.04, 0.08] }]];
    case 'forest': case 'birch': return [LEAF(0.75, biome === 'birch' ? [0.95, 0.72, 0.25] : [0.80, 0.50, 0.20]), FIREFLY(0.9)];
    case 'taiga': return [LEAF(0.35, [0.42, 0.56, 0.36], { size: [0.04, 0.07] }), FIREFLY(0.35)];
    case 'sea': return [];
    default: return [LEAF(0.22, [0.86, 0.66, 0.34]), FIREFLY(0.55)];
  }
}

// 4×4 反矩陣(欄主序 Float32Array/Array);奇異就回 null
export function invert4(m) {
  const o = new Float32Array(16), [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det || !Number.isFinite(det)) return null;
  det = 1 / det;
  o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det; o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det; o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det; o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det; o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return o;
}

export function createWeather(gl) {
  let vao = null, biome = 'village', rain = false, reduced = false, on = true, drawn = true, seaMask = true;   // drawn/seaMask:驗收用開關,預設都開
  const active = new Map();      // 名稱 → { kind, density, over, fade }
  function init() {
    const seed = buildParticleSeeds(WEATHER_N, 7);
    // 依個體亂數 w 排序:密度 d 只要畫前 d 成,不必把看不到的也送進去
    const idx = [...Array(WEATHER_N).keys()].sort((a, b) => seed[a * 4 + 3] - seed[b * 4 + 3]), out = new Float32Array(seed.length);
    idx.forEach((s, i) => out.set(seed.subarray(s * 4, s * 4 + 4), i * 4));
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, out, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);
  }
  function step(dt, night) {
    const want = new Map(weatherLayers(biome, rain).map(l => [l[0] + (l[3].color || ''), l]));
    for (const [k, l] of want) if (!active.has(k)) active.set(k, { kind: l[1], density: l[2], over: l[3], fade: 0 });
    for (const [k, a] of active) {
      let t = want.has(k) ? 1 : 0;
      if (a.over.night) t *= Math.max(0, Math.min(1, (night - 0.25) / 0.4));
      const d = t - a.fade;
      a.fade += Math.sign(d) * Math.min(Math.abs(d), dt / (d > 0 ? 1.2 : 0.8));
      if (a.fade <= 0 && !want.has(k)) active.delete(k);
    }
  }
  const set = (U, k, v) => {
    const l = U[k];
    if (!l) return;
    if (typeof v === 'number') (k === 'uKind' || k === 'uHasDepth' ? gl.uniform1i(l, v) : gl.uniform1f(l, v));
    else if (v.length === 16) gl.uniformMatrix4fv(l, false, v);
    else gl[`uniform${v.length}fv`](l, v);
  };
  return {
    init,
    setState(b, r, red) { reduced = !!red; biome = b || 'village'; rain = !!r; },
    setOn(v) { on = !!v; },
    setDebug(o = {}) { if (typeof o.particles === 'boolean') drawn = o.particles; if (typeof o.seaMask === 'boolean') seaMask = o.seaMask; },   // 只開關這條管線的粒子/水面遮罩,不影響 pixel-world 的 2D 後備天氣
    get on() { return on; }, get biome() { return biome; }, get rain() { return rain; }, get reduced() { return reduced; },
    // ctx:{ dt, night, time, center, camPos, camRight, camUp, viewProj, ambient, wind, nearFar, invSize, foot(一像素的世界大小), radius, quality 0..2 }
    // ctx.seaMap = [最小x, 最小z, 1/邊長];bind() 要把 flow-map 貼圖綁到 uFlow。noSea 的層(晴天灰塵/落葉)在水面上淡掉
    draw(prog, ctx, bind) {
      if (!on || reduced) return 0;
      step(ctx.dt, ctx.night);
      if (!active.size || !drawn) return 0;
      const invViewProj = invert4(ctx.viewProj) || undefined;
      gl.useProgram(prog.p); gl.bindVertexArray(vao); bind();
      let n = 0;
      for (const a of active.values()) {
        if (a.fade <= 0.002) continue;
        const P = { ...WEATHER_PARAMS[a.kind], ...a.over }, span = P.yRange[1] - P.yRange[0], wide = Math.max(44, ctx.radius * 2.3);
        const u = weatherUniforms(a.kind, { ...ctx, density: 1, fade: a.fade, depthTex: true, box: [wide, span, wide], noSea: !!P.noSea && seaMask, invViewProj });
        Object.assign(u, { uVel: P.vel, uSway: P.sway, uColor: P.color, uCenter: [u.uCenter[0], P.yRange[0] + span / 2 + ctx.center[1], u.uCenter[2]] });
        // 細到不足一個像素的粒子:放大到半個像素、相對變淡,不會閃
        const s0 = Math.max(P.size[0], ctx.foot * (a.kind === 'rain' ? 0.42 : 0.55)), s1 = Math.max(P.size[1], ctx.foot * (a.kind === 'rain' ? 0.6 : 0.75));
        u.uSize = [s0, s1]; u.uAlpha = [P.alpha[0] * Math.sqrt(P.size[1] / s1), P.alpha[1], P.alpha[2]];
        for (const k in u) if (u[k] !== undefined && u[k] !== null) set(prog.u, k, u[k]);
        const cnt = Math.min(WEATHER_N, Math.round(P.count[ctx.quality] * a.density * Math.min(1.6, wide / 44)));
        // 種子依 w 排序過,畫前 cnt 顆就是隨機的一部分
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cnt);
        n++;
      }
      gl.bindVertexArray(null);
      return n;
    },
    layers: () => [...active.values()].map(a => [a.kind, +a.fade.toFixed(2)]),
  };
}
