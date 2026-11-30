// hd2d-full-glsl.mjs — 把 src/hd2d-full 的每一段 GLSL 放進真的 WebGL2（headless Chrome，about:blank）編譯＋連結，列出全部結果。
// 另外做三個「GPU 對 JS」的數值對帳（transform feedback）：windOffset、thinLensCoc、bayer8；以及 PG uniform block 的 std140 偏移對帳。
// 用法：node tools/checks/hd2d-full-glsl.mjs        （失敗 exit 1）
import { launch } from './fix-a-lib.mjs';
import { SECTIONS, SECTION_NAMES, glslLib, glslHeader, windOffsetJS } from '../../src/hd2d-full/glsl-library.js';
import { PG_LAYOUT, PG_BYTES, PG_GLSL } from '../../src/hd2d-full/params.js';
import { WEATHER_VS_GLSL, WEATHER_FS_GLSL } from '../../src/hd2d-full/weather-particles.js';
import { cocPx } from '../../src/hd2d-full/optics.js';

const FS_TAIL = '\nout vec4 hd_out;\nvoid main() { hd_out = vec4(0.0); }\n';
const VS_TAIL = '\nvoid main() { gl_Position = vec4(0.0); }\n';
const VS_STUB = '#version 300 es\nvoid main() { gl_Position = vec4(0.0); }\n';
const FS_STUB = '#version 300 es\nprecision mediump float;\nout vec4 o;\nvoid main() { o = vec4(0.0); }\n';

const cases = [];
for (const n of SECTION_NAMES) {
  const st = SECTIONS[n].stage;
  const body = glslLib([n]);
  if (st === 'fs' || st === 'both') cases.push({ name: `${n} [fs]`, vs: VS_STUB, fs: glslHeader('fs') + body + FS_TAIL });
  if (st === 'vs' || st === 'both') cases.push({ name: `${n} [vs]`, vs: glslHeader('vs') + body + VS_TAIL, fs: FS_STUB });
}
// 全部放在一起（相依去重後）
cases.push({ name: 'ALL sections [fs]', vs: VS_STUB, fs: glslHeader('fs') + glslLib(SECTION_NAMES) + FS_TAIL });
cases.push({ name: 'ALL both-stage sections [vs]', vs: glslHeader('vs') + glslLib(SECTION_NAMES.filter(n => SECTIONS[n].stage !== 'fs')) + VS_TAIL, fs: FS_STUB });
// 真的呼叫過一遍（確認簽名與型別、不是只編譯函式定義）
const CALLS = `
uniform sampler2D uT; uniform sampler2DArray uA; uniform sampler2D uN;
in vec3 vPos; in vec3 vN; in vec2 vUv;
out vec4 hd_out;
void main() {
  vec3 c = vec3(0.0);
  c += sharpTex(uT, vUv, vec2(64.0)).rgb + sharpTexArray(uA, vUv, 3.0, vec2(64.0)).rgb;
  c += vec3(float(ditherKeep(0.5, gl_FragCoord.xy)) + float(transitionKeep(0.5, gl_FragCoord.xy)) + bayer4(gl_FragCoord.xy) + ign(gl_FragCoord.xy));
  c += triplanarArray(uA, 1.0, vPos, vN, 0.2, 4.0).rgb + triplanarNormalFromHeight(uA, 1.0, vPos, vN, 0.2, 4.0, 2.0);
  c += vec3(worldUV(vPos, vN, 64.0), zPlanarUV(vPos, 64.0).x);
  float hS; vec2 uvP = pomUV(uA, 4.0, vUv, normalize(vec3(0.3, 0.2, 0.9)), 12, 0.05 * pomFade(10.0, 8.0, 20.0), hS);
  c += vec3(uvP, pomSelfShadow(uA, 4.0, uvP, normalize(vec3(0.4, 0.3, 0.8)), hS, 0.05, 8));
  c += normalIntensityTS(vN, 0.5) + bumpFromHeight(vPos, vN, hS, 1.0);
  c += vec3(heightBlend(0.3, 0.6, 0.5, 0.1), heightBlend4(vec4(0.1, 0.2, 0.3, 0.4), vec4(0.25), 0.1).x, snowCoverMask(vN, vPos.xz, 0.6));
  c += windOffset(vPos, 0.7, 1.0, vec4(0.7, 0.7, 0.5, 1.0));
  c += vec3(sandSparkle(vPos, vN, vec3(0.0, 0.7, 0.7), vec3(0.3, 0.8, 0.3), 12.0, 0.05, 0.5, 0.0));
  vec3 alb = vec3(0.5); float rough = 0.8; vec3 nn = vN; c += vec3(applyWetness(alb, rough, nn, vPos, 0.3, 0.7, 0.8, 1.0, 0.8)) + alb + nn;
  c += vec3(caustics(vPos.xz, 1.0), causticsProjected(vPos, normalize(vec3(0.3, 0.9, 0.2)), 0.0, 1.0, 0.5), causticsZ(vPos, 1.0, 0.5)) * causticsDepthFade(1.0);
  c += waterColumn(vec3(0.5), 2.0, vec3(0.4, 0.1, 0.05), vec3(0.05, 0.2, 0.25)) + vec3(shoreFoam(0.05, vPos.xz, 1.0, 0.3), refractOffset(vN, 1.0, 0.02));
  c += flowNormalProc(vPos.xz, decodeFlow(vec2(0.7, 0.4)), 1.0, 0.3) + flowNormalTex(uN, vUv, vec2(0.3, 0.1), 1.0, 0.3);
  c += decodeEmissive(encodeEmissive(vec3(3.0))) + vec3(windowLit(vPos, 0.8, 0.35, 0.6)) + emissiveCompose(vec3(1.0), 0.5, vec3(0.5), vec3(0.6));
  c += vec3(thinLensCoc(10.0, 8.0, 0.05, 0.02, 1000.0), tiltBandCoc(0.2, 0.55, 0.16, 0.28, 8.0), 0.0) + vec3(goldenTap(3, 32, 0.5), 0.0);
  c += vec3(spriteNormalLive(uT, vUv, vec2(1.0 / 64.0), vec4(0.0, 0.0, 1.0, 1.0), 1.0, 1.5));
  c += pg_sunDir + pg_skyUp * pg_exposure + vec3(pg_rain + pg_lampK);
  hd_out = vec4(c, 1.0);
}
`;
cases.push({ name: 'CALL-ALL [fs] (every function invoked)', vs: '#version 300 es\nin vec3 aP; out vec3 vPos; out vec3 vN; out vec2 vUv;\nvoid main(){ vPos = aP; vN = vec3(0.0, 1.0, 0.0); vUv = aP.xy; gl_Position = vec4(aP, 1.0); }', fs: glslHeader('fs') + glslLib(SECTION_NAMES) + CALLS });
cases.push({ name: 'weather particles (vs+fs link)', vs: WEATHER_VS_GLSL, fs: WEATHER_FS_GLSL });
// PG 區塊：FS 讀取全部欄位，連結後對帳 std140 偏移
cases.push({ name: 'PG uniform block layout', vs: VS_STUB, fs: glslHeader('fs') + PG_GLSL + `\nout vec4 hd_out;\nvoid main() { float s = 0.0;\n${PG_LAYOUT.map(f => `  s += ${f.size === 1 ? `pg_${f.name}` : `dot(pg_${f.name}, pg_${f.name})`};`).join('\n')}\n  hd_out = vec4(s); }\n`, pgCheck: PG_LAYOUT.map(f => [`pg_${f.name}`, f.offset * 4]), pgBytes: PG_BYTES });

// 數值對帳
const WIND_VS = glslHeader('vs') + glslLib(['wind']) + `
in vec4 aIn; uniform float uTime; uniform vec4 uWind; out vec3 vOut;
void main() { vOut = windOffset(aIn.xyz, aIn.w, uTime, uWind); gl_Position = vec4(0.0); }`;
const COC_VS = glslHeader('vs') + glslLib(['coc']) + `
in vec4 aIn; out vec3 vOut;
void main() { vOut = vec3(thinLensCoc(aIn.x, aIn.y, aIn.z, aIn.w, 1000.0), 0.0, 0.0); gl_Position = vec4(0.0); }`;
const BAYER_VS = glslHeader('vs') + glslLib(['dither']) + `
in vec4 aIn; out vec3 vOut;
void main() { vOut = vec3(bayer4(aIn.xy), bayer8(aIn.xy), 0.0); gl_Position = vec4(0.0); }`;
let seed = 12345; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const windIn = [], windExp = [], cocIn = [], cocExp = [], bIn = [];
const wind = [0.6, 0.8, 0.7, 1.3], time = 12.37;
for (let i = 0; i < 64; i++) {
  const p = [rnd() * 40 - 20, rnd() * 5, rnd() * 40 - 20], w = rnd();
  windIn.push(...p, w); windExp.push(...windOffsetJS(p, w, time, wind));
  const z = 20 + rnd() * 140, P = 60, f = 0.05, A = f / 2.8;
  cocIn.push(z, P, f, A); cocExp.push(cocPx(z, P, f, A, 1000) * (z >= P ? 1 : -1), 0, 0);
}
for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bIn.push(x, y, 0, 0);

const browser = await launch();
const page = await browser.newPage();
await page.goto('about:blank');
const res = await page.evaluate(({ cases, windIn, windExp, cocIn, cocExp, bIn, WIND_VS, COC_VS, BAYER_VS, wind, time, FS_STUB }) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 8;
  const gl = cv.getContext('webgl2');
  if (!gl) return { fatal: 'no WebGL2' };
  const out = { info: { renderer: gl.getParameter(gl.RENDERER), version: gl.getParameter(gl.VERSION) }, cases: [], numeric: [] };
  const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return { s, ok: gl.getShaderParameter(s, gl.COMPILE_STATUS), log: gl.getShaderInfoLog(s) || '' }; };
  for (const c of cases) {
    const v = compile(gl.VERTEX_SHADER, c.vs), f = compile(gl.FRAGMENT_SHADER, c.fs);
    let ok = v.ok && f.ok, log = '';
    if (!v.ok) log += 'VS: ' + v.log; if (!f.ok) log += 'FS: ' + f.log;
    let extra = null;
    if (ok) {
      const p = gl.createProgram(); gl.attachShader(p, v.s); gl.attachShader(p, f.s); gl.linkProgram(p);
      ok = gl.getProgramParameter(p, gl.LINK_STATUS); if (!ok) log += 'LINK: ' + gl.getProgramInfoLog(p);
      if (ok && c.pgCheck) {
        const idx = gl.getUniformIndices(p, c.pgCheck.map(x => x[0]));
        const offs = gl.getActiveUniforms(p, idx, gl.UNIFORM_OFFSET);
        const bad = [];
        c.pgCheck.forEach(([n, o], i) => { if (idx[i] === gl.INVALID_INDEX || offs[i] !== o) bad.push(`${n}: gl=${offs[i]} js=${o}`); });
        const bi = gl.getUniformBlockIndex(p, 'PG'), size = gl.getActiveUniformBlockParameter(p, bi, gl.UNIFORM_BLOCK_DATA_SIZE);
        if (size !== c.pgBytes) bad.push(`blockSize gl=${size} js=${c.pgBytes}`);
        extra = bad.length ? bad.join('; ') : `ok (${c.pgCheck.length} fields, ${size} bytes)`;
        if (bad.length) { ok = false; log += extra; }
      }
    }
    out.cases.push({ name: c.name, ok, log: log.trim().slice(0, 1500), extra });
  }
  // transform feedback 對帳
  const tf = (vsSrc, input, nOut) => {
    const v = compile(gl.VERTEX_SHADER, vsSrc), f = compile(gl.FRAGMENT_SHADER, FS_STUB);
    if (!v.ok) throw new Error('TF VS: ' + v.log);
    const p = gl.createProgram(); gl.attachShader(p, v.s); gl.attachShader(p, f.s);
    gl.transformFeedbackVaryings(p, ['vOut'], gl.SEPARATE_ATTRIBS); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('TF link: ' + gl.getProgramInfoLog(p));
    gl.useProgram(p);
    const n = input.length / 4, vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(input), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, 'aIn'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 0, 0);
    const ob = gl.createBuffer(); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, ob); gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, n * 12, gl.STATIC_READ);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, ob);
    const t = gl.getUniformLocation(p, 'uTime'); if (t) gl.uniform1f(t, time);
    const w = gl.getUniformLocation(p, 'uWind'); if (w) gl.uniform4fv(w, wind);
    gl.enable(gl.RASTERIZER_DISCARD); gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS, 0, n); gl.endTransformFeedback(); gl.disable(gl.RASTERIZER_DISCARD);
    const res = new Float32Array(n * 3); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, ob); gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, res);
    return res;
  };
  const cmp = (name, got, exp, tol) => { let m = 0; for (let i = 0; i < exp.length; i++) m = Math.max(m, Math.abs(got[i] - exp[i]) / Math.max(1, Math.abs(exp[i]))); out.numeric.push({ name, maxRelErr: m, ok: m < tol }); };
  try {
    cmp('windOffset GPU vs JS', tf(WIND_VS, windIn, 3), windExp, 2e-3);
    cmp('thinLensCoc GPU vs JS', tf(COC_VS, cocIn, 3), cocExp, 2e-3);
    const b = tf(BAYER_VS, bIn, 3);
    const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    const e4 = [], e8 = [];
    // 8x8 以 bit-interleave 的參考實作對帳
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      e4.push((B4[(y % 4) * 4 + (x % 4)] + 0.5) / 16);
      let v = 0; for (let i = 0; i < 3; i++) { const bx = (x >> i) & 1, by = (y >> i) & 1; v = (v << 2) | (((bx ^ by) << 1) | by); }
      e8.push((v + 0.5) / 64);
    }
    const g4 = [], g8 = []; for (let i = 0; i < 64; i++) { g4.push(b[i * 3]); g8.push(b[i * 3 + 1]); }
    cmp('bayer4 GPU vs table', g4, e4, 1e-4); cmp('bayer8 GPU vs reference', g8, e8, 1e-4);
    // bayer8 是否為 0..63 的排列（每個值恰好一次）
    const set = new Set(g8.map(v => Math.round(v * 64 - 0.5))); out.numeric.push({ name: 'bayer8 is a permutation of 0..63', maxRelErr: 0, ok: set.size === 64 });
  } catch (e) { out.numeric.push({ name: 'transform feedback', maxRelErr: -1, ok: false, err: String(e) }); }
  return out;
}, { cases, windIn, windExp, cocIn, cocExp, bIn, WIND_VS, COC_VS, BAYER_VS, wind, time, FS_STUB });
await browser.close();

if (res.fatal) { console.error('FATAL', res.fatal); process.exit(1); }
console.log('GL:', res.info.renderer, '|', res.info.version);
let fail = 0;
for (const c of res.cases) { console.log(`${c.ok ? 'OK  ' : 'FAIL'}  ${c.name}${c.extra ? '  — ' + c.extra : ''}`); if (!c.ok) { fail++; console.log('      ' + c.log.replace(/\n/g, '\n      ')); } }
for (const n of res.numeric) { console.log(`${n.ok ? 'OK  ' : 'FAIL'}  ${n.name}  (max rel err ${n.maxRelErr.toExponential(2)})${n.err ? ' ' + n.err : ''}`); if (!n.ok) fail++; }
console.log(fail ? `\n${fail} FAILED` : `\nall ${res.cases.length + res.numeric.length} GLSL checks passed`);
process.exit(fail ? 1 : 0);
