// probe.js — 驗收用:讀回 G-Buffer 某個螢幕點「實際畫出來的表面」(視深與材質 id)。
// 點擊稽核(tools/checks/hd2d-full-hit.mjs)用它回答「畫面上最前面的是誰」:sprite 的材質 id 是 4、網格(建築/物件)是 1、地形 0;
// 視深 vz 以世界單位計。只在呼叫時才跑一個 1×1 的 pass,平常零成本。純驗收 API,遊戲本身不用。
import { FS_HEAD, QUAD_VS } from './glsl-common.js';
import { bindTex, mkTarget, freeTarget } from './glutil.js';

const FS = FS_HEAD + `
uniform sampler2D uG0; uniform sampler2D uDepth; uniform vec2 uAt;
in vec2 vUV; out vec4 o;
void main() {
  float d = texture(uDepth, uAt).r;
  vec4 g = texture(uG0, uAt);
  o = vec4(d >= 0.99999 ? -1.0 : depthToVz(d), floor(g.a * 255.0 + 0.5), 0.0, 1.0);
}`;
export const PROBE_PROGRAMS = [['probe', QUAD_VS, FS]];

export function createProbe(gl) {
  let rt = null;
  return {
    init() { if (rt) freeTarget(gl, rt); rt = mkTarget(gl, 1, 1, 'rgba16f', false); },
    // u、v:G-buffer 的貼圖座標(0..1,v 向上)。回傳 { vz(-1 = 天空), mat }
    read(P, G, u, v, emptyVao) {
      if (!rt) return null;
      const p = P.probe;
      gl.useProgram(p.p); gl.bindVertexArray(emptyVao);
      gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fbo); gl.viewport(0, 0, 1, 1);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      gl.uniform2f(p.u.uAt, u, v);
      bindTex(gl, p, 'uG0', G.g0); bindTex(gl, p, 'uDepth', G.depth);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const out = new Float32Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, out);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(null);
      return { vz: out[0], mat: Math.round(out[1]) };
    },
  };
}
