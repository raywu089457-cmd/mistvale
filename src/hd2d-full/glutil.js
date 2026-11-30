// hd2d-full/glutil.js — WebGL2 小工具:批次編譯、uniform location 快取、FBO、Frame UBO、GPU 計時。
import { PG_LAYOUT, PG_FLOATS, PG_BLOCK_NAME } from './params.js';

export function compileBatch(gl, defs) {
  const items = defs.map(([name, vs, fs]) => {
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const v = mk(gl.VERTEX_SHADER, vs), f = mk(gl.FRAGMENT_SHADER, fs), p = gl.createProgram();
    gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
    return { name, v, f, p };
  });
  const out = {};
  for (const { name, v, f, p } of items) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      const log = gl.getShaderInfoLog(v) || gl.getShaderInfoLog(f) || gl.getProgramInfoLog(p);
      throw new Error(`HD2D-full shader "${name}": ${log}`);
    }
    gl.deleteShader(v); gl.deleteShader(f);
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) | 0, u = {};
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      if (!info) continue;
      const loc = gl.getUniformLocation(p, info.name);
      if (loc) u[info.name.replace(/\[0\]$/, '')] = loc;   // UBO 成員沒有 location
    }
    const bi = gl.getUniformBlockIndex(p, 'Frame');
    if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, bi, 0);
    const pi = gl.getUniformBlockIndex(p, PG_BLOCK_NAME);
    if (pi !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, pi, PG_BIND);
    // 貼圖單元自動分配(uTex、uNrm 兩個陣列排最前面,sprite 分批要用);之後一律用 bindTex(prog, 名稱, 貼圖)
    const smp = [];
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i), T = info && SAMPLER_TARGET(gl, info.type); if (T) smp.push({ key: info.name.replace(/\[0\]$/, ''), size: info.size, target: T }); }
    const rank = k => (k === 'uTex' ? 0 : k === 'uNrm' ? 1 : 2);
    smp.sort((a, b) => rank(a.key) - rank(b.key));
    const units = {};
    let next = 0;
    gl.useProgram(p);
    for (const q of smp) { const ids = Int32Array.from({ length: q.size }, (_, k) => next + k); if (u[q.key]) gl.uniform1iv(u[q.key], ids); units[q.key] = { unit: next, target: q.target }; next += q.size; }
    out[name] = { p, u, name, units };
  }
  return out;
}

const SAMPLER_TARGET = (gl, t) => ({ [gl.SAMPLER_2D]: gl.TEXTURE_2D, [gl.SAMPLER_2D_SHADOW]: gl.TEXTURE_2D, [gl.SAMPLER_2D_ARRAY]: gl.TEXTURE_2D_ARRAY, [gl.SAMPLER_2D_ARRAY_SHADOW]: gl.TEXTURE_2D_ARRAY, [gl.SAMPLER_3D]: gl.TEXTURE_3D }[t]);
export function bindTex(gl, prog, name, tex) { const q = prog.units[name]; if (!q) return; gl.activeTexture(gl.TEXTURE0 + q.unit); gl.bindTexture(q.target, tex); }

export function mkTex2D(gl, w, h, ifmt, fmt, type, { linear = false, data = null, wrap = null } = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  const f = linear ? gl.LINEAR : gl.NEAREST, wr = wrap ?? gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
  return t;
}

// 顏色目標(自帶 FBO)。fmt: 'rgba8' | 'rgba16f' | 'rg16f' | 'r8'
export function mkTarget(gl, w, h, fmt = 'rgba8', linear = true) {
  const F = {
    rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
    rg16f: [gl.RG16F, gl.RG, gl.HALF_FLOAT], r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
  }[fmt];
  const tex = mkTex2D(gl, w, h, F[0], F[1], F[2], { linear }), fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fbo, w, h, fmt };
}
export function freeTarget(gl, t) { if (!t) return; gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); }

// ── Frame UBO ──────────────────────────────────────────────────────────
// 全場共用的每幀參數。每一欄都是 vec4 的倍數(std140 不會有對齊陷阱)。
// params.js 的 PG 參數另外放在 binding 1(createPgBlock),著色器裡直接用 pg_xxx。
export const MAX_LIGHTS = 24;
const LAYOUT = [
  ['uCamPos', 1], ['uCamR', 1], ['uCamU', 1], ['uCamB', 1], ['uView', 1], ['uTimeP', 1],
  ['uSun', 1], ['uSunCol', 1], ['uZenith', 1], ['uHorizon', 1], ['uGlow', 1], ['uAmbSky', 1], ['uAmbGnd', 1], ['uFill', 1],
  ['uFog', 1], ['uFogP', 1], ['uNight', 1], ['uFx', 1], ['uFocus', 1], ['uCsmInfo', 1],
  ['uCsm', 12, 'mat4', 3], ['uDyn', 4, 'mat4', 1], ['uCsmP', 3, 'vec4', 3],
  ['uPtPos', MAX_LIGHTS, 'vec4', MAX_LIGHTS], ['uPtCol', MAX_LIGHTS, 'vec4', MAX_LIGHTS],
];
export const FRAME_GLSL = 'layout(std140) uniform Frame {\n' + LAYOUT.map(([n, , t, k]) => `  highp ${t || 'vec4'} ${n}${k > 1 ? `[${k}]` : ''};`).join('\n') + '\n};\n';
export function createFrameBlock(gl) {
  const off = {}; let o = 0;
  for (const [n, k] of LAYOUT) { off[n] = o; o += k * 4; }
  const data = new Float32Array(o);
  let buf = null;
  return {
    data, off,
    set(n, a, b = 0, c = 0, d = 0) { const i = off[n]; data[i] = a; data[i + 1] = b; data[i + 2] = c; data[i + 3] = d; },
    set3(n, v, w = 0) { const i = off[n]; data[i] = v[0]; data[i + 1] = v[1]; data[i + 2] = v[2]; data[i + 3] = w; },
    arr(n, src, k = 0) { data.set(src, off[n] + k); },
    init() { buf = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, buf); gl.bufferData(gl.UNIFORM_BUFFER, data.byteLength, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buf); },
    upload() { gl.bindBuffer(gl.UNIFORM_BUFFER, buf); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, data); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buf); },
  };
}

// PG UBO:params.js 的全域參數(T22)。欄位由 PG_LAYOUT 決定,state 可以是緩動過的副本
export const PG_BIND = 1;
export function createPgBlock(gl) {
  const data = new Float32Array(PG_FLOATS);
  let buf = null;
  return {
    init() { buf = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, buf); gl.bufferData(gl.UNIFORM_BUFFER, data.byteLength, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, PG_BIND, buf); },
    upload(st) {
      for (const f of PG_LAYOUT) { const v = st[f.name]; if (f.size === 1) data[f.offset] = v; else for (let i = 0; i < f.size; i++) data[f.offset + i] = v[i]; }
      gl.bindBuffer(gl.UNIFORM_BUFFER, buf); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, data); gl.bindBufferBase(gl.UNIFORM_BUFFER, PG_BIND, buf);
    },
  };
}

// ── GPU 計時(有 EXT_disjoint_timer_query_webgl2 才有數字)─────────────────
export function createGpuTimer(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const free = [], pending = [], ms = {};
  let cur = null, on = false, detail = false;
  return {
    get ok() { return !!ext; }, ms,
    enable(v) { on = !!v && !!ext; return on; },
    // detail 關:整幀只用一個查詢(給調節器);開:每個 pass 各一個(?hd2dtimer=1)
    setDetail(v) { detail = !!v; for (const k in ms) delete ms[k]; },
    begin(name) { if (!on || (!detail && cur)) return; if (!detail) name = 'frame'; if (cur) this.end(); const q = free.pop() || gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); cur = { q, name }; },
    end() { if (!cur) return; gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(cur); cur = null; },
    poll() {
      if (!on) return;
      const bad = gl.getParameter(ext.GPU_DISJOINT_EXT);
      while (pending.length && gl.getQueryParameter(pending[0].q, gl.QUERY_RESULT_AVAILABLE)) {
        const { q, name } = pending.shift();
        if (!bad) { const v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; ms[name] = ms[name] === undefined ? v : ms[name] * 0.9 + v * 0.1; }
        free.push(q);
      }
    },
    total() { let s = 0; for (const k in ms) s += ms[k]; return s; },
  };
}
