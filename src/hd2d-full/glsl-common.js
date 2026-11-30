// hd2d-full/glsl-common.js — 每支著色器共用的開頭:Frame UBO、投影/反投影、雜訊、天空底色、銳利雙線性取樣。
import { FRAME_GLSL } from './glutil.js';
import { PG_GLSL } from './params.js';

const PREC = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp sampler2DShadow;
precision highp sampler2DArrayShadow;
precision highp sampler3D;
`;

// 針孔投影:跟 camera.js 的 project3D 完全同一套數學(含主點偏移與鏡頭震動),寫成齊次座標。
const PROJ = `
#define CAM uCamPos.xyz
#define NEAR_Z uCamB.w
#define FAR_Z uFogP.w
#define TIME uTimeP.x
vec4 projectView(vec3 v) {   // v = (右, 上, 視深)
  float cx = (2.0 * uCamR.w / uView.x - 1.0) * v.z + v.x * uCamPos.w * 2.0 / uView.x;
  float cy = (1.0 - 2.0 * uCamU.w / uView.y) * v.z + v.y * uCamPos.w * 2.0 / uView.y;
  return vec4(cx, cy, (FAR_Z + NEAR_Z) / (FAR_Z - NEAR_Z) * v.z - 2.0 * FAR_Z * NEAR_Z / (FAR_Z - NEAR_Z), v.z);
}
vec3 toView(vec3 wp) { vec3 d = wp - CAM; return vec3(dot(d, uCamR.xyz), dot(d, uCamU.xyz), -dot(d, uCamB.xyz)); }
vec4 projectWorld(vec3 wp) { return projectView(toView(wp)); }
float depthToVz(float d) { float n = d * 2.0 - 1.0; return 2.0 * FAR_Z * NEAR_Z / (FAR_Z + NEAR_Z - n * (FAR_Z - NEAR_Z)); }
float vzToDepth(float vz) { float z = ((FAR_Z + NEAR_Z) * vz - 2.0 * FAR_Z * NEAR_Z) / ((FAR_Z - NEAR_Z) * vz); return z * 0.5 + 0.5; }
vec3 viewRay(vec2 uv) {      // 視深每前進 1 的世界位移(不是單位向量)
  vec2 css = vec2(uv.x * uView.x, (1.0 - uv.y) * uView.y);
  return -uCamB.xyz + uCamR.xyz * ((css.x - uCamR.w) / uCamPos.w) + uCamU.xyz * ((uCamU.w - css.y) / uCamPos.w);
}
vec3 worldAt(vec2 uv, float vz) { return CAM + viewRay(uv) * vz; }
`;

export const NOISE_GLSL = `
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

// 天空底色:連續漸層,海面的霧也用同一個函式,所以海平線看不到接縫。
export const SKY_GLSL = `
vec3 skyBase(vec3 rd) {
  float h = max(rd.y, 0.0);
  vec3 c = mix(uHorizon.rgb, uZenith.rgb, 1.0 - exp(-h * 3.4));
  float sd = max(dot(rd, uSun.xyz), 0.0);
  c += uGlow.rgb * uHorizon.w * (pow(sd, 5.0) * 0.30 + pow(sd, 60.0) * 0.55);
  return c;
}
float fogAmount(float dist, float y) {
  float d = max(0.0, dist - uFogP.x);
  float hA = mix(1.0, 0.35, clamp(y * uFogP.y, 0.0, 1.0));
  return clamp(1.0 - exp(-d * uFog.w * hA), 0.0, 1.0);
}
vec3 fogColor(vec3 rd) { vec3 f = normalize(vec3(rd.x, 0.0, rd.z)); return skyBase(normalize(vec3(f.x, max(rd.y, 0.0), f.z))); }
`;

// 銳利雙線性(T24):放大時像素邊清楚、邊界只有一個螢幕像素的抗鋸齒;縮小時走 mip。
export const SHARP_GLSL = `
vec2 sharpUv(vec2 uv, vec2 size) {
  vec2 px = uv * size, w = max(fwidth(px), vec2(1e-4)), s = floor(px + 0.5);
  return (s + clamp((px - s) / min(w, vec2(1.0)), -0.5, 0.5)) / size;
}
vec4 texSharp(sampler2D t, vec2 uv) {
  vec2 size = vec2(textureSize(t, 0));
  return textureGrad(t, sharpUv(uv, size), dFdx(uv), dFdy(uv));
}
`;

export const VS_HEAD = PREC + FRAME_GLSL + PG_GLSL + PROJ;
export const FS_HEAD = PREC + FRAME_GLSL + PG_GLSL + PROJ;
export const FS_BARE = PREC;
export const QUAD_VS = `#version 300 es
out vec2 vUV;
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); vUV = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

// G-Buffer 輸出。材質 id 與旗標的編碼只有這裡一份。
// 材質 id:0 地形 1 網格 2 自發光 3 玻璃/水晶 4 sprite 5 植物;旗標位元:1 sprite、2 網格、4 地形、8 植物
export const GOUT_GLSL = `
layout(location = 0) out vec4 g0;
layout(location = 1) out vec4 g1;
layout(location = 2) out vec4 g2;
void writeG(vec3 albedoLin, float matId, vec3 N, float rough, float emis, float ao, float wet, float flags) {
  g0 = vec4(pow(clamp(albedoLin, 0.0, 1.0), vec3(1.0 / 2.2)), matId / 255.0);
  g1 = vec4(N, rough);
  g2 = vec4(sqrt(clamp(emis / 16.0, 0.0, 1.0)), ao, wet, flags / 255.0);
}
`;
export const GIN_GLSL = `
uniform sampler2D uG0; uniform sampler2D uG1; uniform sampler2D uG2; uniform sampler2D uDepth;
float emisOf(float r) { return r * r * 16.0; }
`;
