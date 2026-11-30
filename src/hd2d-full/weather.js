// hd2d-full/weather.js — GPU 實例化天氣(雨、雪、沙、螢火、花粉)。畫在「景深前」pass,軟深度,所以遠近會跟著景深模糊。
import { cwWeatherPreset } from '../cw-materials.js';
import { VS_HEAD, FS_HEAD } from './glsl-common.js';
import { MAX_LIGHTS } from './glutil.js';

export const WEATHER_N = 2600;
const VS = VS_HEAD + `
layout(location = 0) in vec4 iSeed;
uniform float uFade; uniform vec3 uCenter; uniform vec3 uAmb; uniform vec2 uN;
uniform vec3 uVelA; uniform vec3 uVelB; uniform vec2 uSwayA; uniform vec2 uSwayB; uniform vec2 uSizeA; uniform vec2 uSizeB;
uniform vec4 uColA; uniform vec4 uColB; uniform vec3 uAlA; uniform vec3 uAlB; uniform vec2 uYA; uniform vec2 uYB;
out vec4 vCol; out vec2 vUv; out float vAdd; out float vVz;
void main() {
  vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID >> 1) == 0 ? -1.0 : 1.0);
  float isB = step(iSeed.w, uN.y), show = step(iSeed.w, uN.x + uN.y);
  vec3 vel = mix(uVelA, uVelB, isB), al = mix(uAlA, uAlB, isB);
  vec2 sway = mix(uSwayA, uSwayB, isB), sz = mix(uSizeA, uSizeB, isB), yr = mix(uYA, uYB, isB);
  vec4 cp = mix(uColA, uColB, isB);
  float r1 = fract(iSeed.w * 91.7 + iSeed.x * 3.1), r2 = fract(iSeed.w * 357.3 + iSeed.z * 5.7), span = max(yr.y - yr.x, 0.01);
  vec3 p = vec3(iSeed.x * 48.0, iSeed.y * span, iSeed.z * 48.0) + vel * TIME * (0.65 + 0.7 * r1);
  p.x += sin(TIME * sway.y * (0.6 + r2) + iSeed.y * 40.0) * sway.x;
  p.z += cos(TIME * sway.y * (0.5 + r1) + iSeed.x * 40.0) * sway.x;
  p.y += sin(TIME * sway.y * 0.7 + r1 * 30.0) * sway.x * 0.3;
  vec2 rel = vec2(mod(p.x - uCenter.x, 48.0) - 24.0, mod(p.z - uCenter.z, 48.0) - 24.0);
  p = vec3(uCenter.x + rel.x, uCenter.y + mod(p.y, span) + yr.x, uCenter.z + rel.y);
  vec3 v = toView(p);
  vVz = v.z; vUv = corner; vAdd = 1.0 - cp.a; vCol = vec4(0.0);
  if (show < 0.5 || v.z <= 0.6) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float px = uCamPos.w / v.z * uView.w / uView.y, size = mix(sz.x, sz.y, r2), s2 = max(size, 0.62 / px);   // 細到不足一個像素:改成變淡,不要閃
  vec2 vv = vec2(dot(vel, uCamR.xyz), dot(vel, uCamU.xyz)); float vl = length(vv);
  vec2 dir = vl > 0.0001 ? vv / vl : vec2(0.0, 1.0);
  v.xy += corner.x * vec2(-dir.y, dir.x) * s2 + corner.y * dir * s2 * (1.0 + al.z * vl);
  gl_Position = projectView(v);
  vec3 L = uAmbSky.rgb * 0.7 + uSunCol.rgb * 0.22;
  int n = int(uSunCol.w + 0.5);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) { if (i >= n) break; vec3 d = uPtPos[i].xyz - p; L += uPtCol[i].rgb * (1.6 / (dot(d, d) + 3.0)); }
  float tw = al.y > 0.0 ? pow(max(0.0, sin(TIME * al.y * (0.5 + r1) + r2 * 60.0)), 4.0) : 1.0, ly = p.y - uCenter.y;
  float ef = smoothstep(24.0, 20.5, max(abs(rel.x), abs(rel.y))) * smoothstep(yr.x, yr.x + 0.6, ly) * smoothstep(yr.y, yr.y - 1.4, ly);
  vCol = vec4(cp.rgb * mix(vec3(1.0), L, cp.a), al.x * tw * ef * uFade * size / s2);
}`;
const FS = FS_HEAD + `
in vec4 vCol; in vec2 vUv; in float vAdd; in float vVz; out vec4 o; uniform sampler2D uDepth;
void main() {
  float a = smoothstep(1.0, 0.1, length(vUv)) * vCol.a;
  float d = textureLod(uDepth, gl_FragCoord.xy / uView.zw, 0.0).r, sv = d >= 1.0 ? 1e6 : depthToVz(d);
  a *= clamp((sv - vVz) / 0.5 + 0.5, 0.0, 1.0);
  if (a < 0.003) discard;
  o = vec4(vCol.rgb * a, a * (1.0 - vAdd));
}`;
export const WEATHER_PROGRAMS = [['weather', VS, FS]];

export function createWeather(gl) {
  let vao = null, cur = null, target = cwWeatherPreset('village', false), fade = 1, biome = 'village', rain = false, reduced = false, on = true;
  function init() {
    const seed = new Float32Array(WEATHER_N * 4); let rs = 4242;
    const rng = () => { rs = (rs + 0x6D2B79F5) | 0; let t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let i = 0; i < WEATHER_N; i++) { seed[i * 4] = rng(); seed[i * 4 + 1] = rng(); seed[i * 4 + 2] = rng(); seed[i * 4 + 3] = (i + 0.5) / WEATHER_N; }
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, seed, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);
  }
  return {
    init,
    setState(b, r, red) {
      reduced = !!red;
      b = b || 'village'; r = !!r;
      if (b !== biome || r !== rain) { biome = b; rain = r; target = cwWeatherPreset(b, r); fade = Math.min(fade, 0.35); }
    },
    setOn(v) { on = !!v; },
    get on() { return on; }, get biome() { return biome; }, get rain() { return rain; }, get reduced() { return reduced; },
    draw(prog, cx, cy, cz, bind) {
      if (!on || reduced) return 0;
      if (!cur) { cur = {}; for (const k in target) cur[k] = target[k].slice(); }
      else for (const k in cur) { const a = cur[k], b = target[k]; for (let i = 0; i < a.length; i++) a[i] += (b[i] - a[i]) * 0.08; }
      fade = Math.min(1, fade + 0.04);
      const U = prog.u, w = cur;
      gl.useProgram(prog.p); gl.bindVertexArray(vao); bind(U);
      gl.uniform1f(U.uFade, fade * (rain ? 1 : 0.8)); gl.uniform3f(U.uCenter, cx, cy, cz);
      gl.uniform2fv(U.uN, w.n);
      gl.uniform3fv(U.uVelA, w.velA); gl.uniform3fv(U.uVelB, w.velB); gl.uniform2fv(U.uSwayA, w.swayA); gl.uniform2fv(U.uSwayB, w.swayB);
      gl.uniform2fv(U.uSizeA, w.sizeA); gl.uniform2fv(U.uSizeB, w.sizeB); gl.uniform4fv(U.uColA, w.colA); gl.uniform4fv(U.uColB, w.colB);
      gl.uniform3fv(U.uAlA, w.alA); gl.uniform3fv(U.uAlB, w.alB); gl.uniform2fv(U.uYA, w.yA); gl.uniform2fv(U.uYB, w.yB);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, WEATHER_N);
      gl.bindVertexArray(null);
      return 1;
    },
  };
}
