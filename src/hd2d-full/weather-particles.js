// weather-particles.js — GPU 實例化天氣粒子：雨、雪、落葉、螢火蟲、灰燼。
// **屬於「景深前」半透明 pass（pass = 'pre-dof'）**：粒子會跟場景一起被景深模糊（遠的雨絲糊、近的雪花糊），
// 要寫入 HDR 場景色（螢火蟲加色後可觸發輝光）。軟粒子：讀場景深度，與地形/建築相交處淡出（T14）。
//
// 用法（renderer）：
//   const seeds = buildParticleSeeds(WEATHER_PARAMS.rain.count[quality], 7);   // 一次，Float32Array(count·4)
//   VBO ← seeds；attribute location 0 = vec4 iSeed，divisor 1；drawArraysInstanced(TRIANGLE_STRIP, 0, 4, shown)。
//   program = WEATHER_VS_GLSL + WEATHER_FS_GLSL（兩個字串各自帶 #version 300 es）。
//   混合：gl.blendFunc(ONE, ONE_MINUS_SRC_ALPHA)（輸出 premultiplied；加色粒子 alpha = 0 即可），關深度寫入、開深度測試。
//   uniform 值用 weatherUniforms(kind, ctx) 取得（名稱與 GLSL 相同），ctx 見函式說明。
// 種子：iSeed.xyz ∈ [0,1)³ 盒內位置、iSeed.w ∈ [0,1) 個體亂數（決定大小/相位/是否顯示，uDensity 控制顯示比例）。
// 都是自己寫的做法：盒子繞鏡頭中心取模（fract 包裹）、邊緣淡出遮掉折返、雨走速度對齊條帶、其他走面向鏡頭的旋轉面片。

export const WEATHER_KINDS = Object.freeze(['rain', 'snow', 'leaf', 'firefly', 'ash']);
export const WEATHER_PASS = 'pre-dof';
export const WEATHER_KIND_ID = Object.freeze({ rain: 0, snow: 1, leaf: 2, firefly: 3, ash: 4 });

// count：[低, 中, 高] 品質的粒子數。vel 世界單位/秒（y 負 = 下落）。size [min,max] 世界單位。
// color = [r,g,b, lit]：lit 是吃環境色的比例（0 = 自發光加色）。alpha = [基礎, 閃爍頻率Hz(0=不閃), 雨絲拖尾秒數]。yRange = 盒子高度範圍。
export const WEATHER_PARAMS = Object.freeze({
  rain: { count: [1400, 3200, 6000], vel: [1.5, -16, 0.8], size: [0.014, 0.024], sway: [0.0, 0.0], color: [0.78, 0.86, 1.0, 0.6], alpha: [0.6, 0, 0.05], yRange: [0, 16], add: 0 },
  snow: { count: [900, 2000, 3600], vel: [0.5, -1.4, 0.3], size: [0.045, 0.1], sway: [0.35, 1.1], color: [1.0, 1.02, 1.08, 0.85], alpha: [0.85, 0, 0], yRange: [0, 14], add: 0 },
  leaf: { count: [90, 180, 320], vel: [0.7, -0.55, 0.35], size: [0.07, 0.12], sway: [0.7, 1.4], color: [0.86, 0.62, 0.24, 0.9], alpha: [0.95, 0, 0], yRange: [0, 9], add: 0 },
  firefly: { count: [60, 120, 220], vel: [0.05, 0.03, 0.04], size: [0.09, 0.15], sway: [0.9, 0.6], color: [1.9, 2.1, 0.5, 0.0], alpha: [0.9, 1.4, 0], yRange: [0.3, 5], add: 1 },
  ash: { count: [260, 520, 900], vel: [0.25, 0.5, 0.15], size: [0.045, 0.085], sway: [0.5, 0.9], color: [1.0, 0.45, 0.2, 0.2], alpha: [0.8, 0.8, 0], yRange: [0, 10], add: 1 },
});

// 種子：決定性、分層抖動（比純隨機均勻，不會成團）
export function buildParticleSeeds(count, seed = 1) {
  const out = new Float32Array(count * 4);
  let s = (seed * 2654435761) >>> 0;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const g = Math.ceil(Math.cbrt(count));
  for (let i = 0; i < count; i++) {
    const cx = i % g, cy = Math.floor(i / g) % g, cz = Math.floor(i / (g * g));
    out[i * 4] = (cx + rnd()) / g; out[i * 4 + 1] = (cy + rnd()) / g; out[i * 4 + 2] = (cz + rnd()) / g;
    out[i * 4 + 3] = rnd();
  }
  // 洗牌：讓 uDensity < 1（依 w 篩）時顯示的子集仍然均勻（w 是獨立亂數，已經夠）
  return out;
}

// ctx：{ time, center:[x,y,z] 鏡頭注視點（會被吸附到格），camPos, camRight, camUp, viewProj(Float32Array16),
//        box:[bx,by,bz]（預設 [44, yRange 高, 44]）, density 0..1, fade 0..1（天氣淡入淡出）, ambient:[r,g,b],
//        wind:[wx,wz]（PG 風向×強度）, depthTex 的 near/far、invSize }
export function weatherUniforms(kind, ctx) {
  const p = WEATHER_PARAMS[kind], span = p.yRange[1] - p.yRange[0];
  const snap = v => Math.round(v / 2) * 2;   // 中心吸附 2 單位：盒子不會跟著鏡頭小幅移動而「游」
  return {
    uKind: WEATHER_KIND_ID[kind], uTime: ctx.time || 0,
    uViewProj: ctx.viewProj, uCamPos: ctx.camPos, uCamRight: ctx.camRight, uCamUp: ctx.camUp,
    uCenter: [snap(ctx.center[0]), p.yRange[0] + span / 2 + (ctx.center[1] || 0), snap(ctx.center[2])],
    uBox: ctx.box || [44, span, 44], uVel: p.vel, uSize: p.size, uSway: p.sway, uColor: p.color, uAlpha: p.alpha,
    uDensity: ctx.density ?? 1, uFade: ctx.fade ?? 1, uAmbient: ctx.ambient || [0.5, 0.5, 0.55], uWind: ctx.wind || [0, 0],
    uNoSea: ctx.noSea ? 1 : 0, uSeaMap: ctx.seaMap || [0, 0, 1], uInvVP: ctx.invViewProj || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    uSoft: kind === 'rain' ? 0.25 : 0.6, uNearFar: ctx.nearFar || [0.1, 400], uInvSize: ctx.invSize || [1 / 1280, 1 / 720], uHasDepth: ctx.depthTex ? 1 : 0,
  };
}

export const WEATHER_VS_GLSL = `#version 300 es
precision highp float;
layout(location = 0) in vec4 iSeed;
uniform mat4 uViewProj;
uniform vec3 uCamPos, uCamRight, uCamUp;
uniform vec3 uCenter, uBox;
uniform float uTime, uDensity, uFade;
uniform int uKind;
uniform vec3 uVel;
uniform vec2 uSize, uSway, uWind;
uniform vec4 uColor;
uniform vec3 uAlpha;
uniform vec3 uAmbient;
out vec2 vUv;
out vec4 vCol;
out float vViewZ;
out float vAdd;
out float vRot;
float h11(float x) { return fract(sin(x * 127.1) * 43758.5453); }
void main() {
  vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID >> 1) == 0 ? -1.0 : 1.0);
  float r1 = h11(iSeed.w * 311.7), r2 = h11(iSeed.w * 719.3 + 1.7);
  float show = step(iSeed.w, uDensity);
  vec3 vel = uVel; vel.xz += uWind * (uKind == 0 ? 0.35 : 1.0) * (0.6 + 0.8 * r1);
  vec3 base = iSeed.xyz * uBox + vel * uTime * (0.7 + 0.6 * r1);
  float ph = uTime * uSway.y * (0.6 + r2) + r1 * 40.0;
  base.x += sin(ph) * uSway.x; base.z += cos(ph * 0.83 + 1.3) * uSway.x; base.y += sin(ph * 0.61) * uSway.x * 0.25;
  // 盒子繞中心包裹（q ∈ [-0.5, 0.5)）；邊緣淡出遮掉折返
  vec3 q = fract((base - uCenter) / uBox + 0.5) - 0.5;
  vec3 p = uCenter + q * uBox;
  float edge = (1.0 - smoothstep(0.40, 0.5, abs(q.x))) * (1.0 - smoothstep(0.40, 0.5, abs(q.z))) * (1.0 - smoothstep(0.42, 0.5, abs(q.y)));
  float size = mix(uSize.x, uSize.y, r2);
  vec3 off;
  vRot = 0.0;
  if (uKind == 0) {   // 雨：沿速度的條帶
    vec3 axis = normalize(vel);
    vec3 toCam = normalize(uCamPos - p);
    vec3 side = normalize(cross(axis, toCam));
    off = side * corner.x * size + axis * corner.y * uAlpha.z * length(vel) * 0.5;   // uAlpha.z = 條帶拖尾秒數
  } else {            // 其他：面向鏡頭、旋轉的面片
    float ang = (uKind == 2 ? uTime * (0.8 + r1 * 1.6) : 0.0) + r2 * 6.2831;
    float c = cos(ang), s = sin(ang);
    vec2 cr = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y);
    off = (uCamRight * cr.x + uCamUp * cr.y) * size;
    vRot = ang;
  }
  vec4 clip = uViewProj * vec4(p + off, 1.0);
  vViewZ = clip.w;
  float tw = uAlpha.y > 0.0 ? 0.35 + 0.65 * pow(max(0.0, sin(uTime * uAlpha.y * (0.5 + r1) + r2 * 60.0)), 3.0) : 1.0;
  float a = uAlpha.x * tw * edge * uFade * show;
  vec3 lit = mix(vec3(1.0), uAmbient * 2.2, uColor.a);
  vCol = vec4(uColor.rgb * lit, a);
  vAdd = (uKind == 3 || uKind == 4) ? 1.0 : 0.0;
  vUv = corner;
  gl_Position = (show * edge * uFade) > 0.001 ? clip : vec4(2.0, 2.0, 2.0, 1.0);
}`;

export const WEATHER_FS_GLSL = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 vUv;
in vec4 vCol;
in float vViewZ;
in float vAdd;
in float vRot;
uniform int uKind;
uniform sampler2D uDepth;       // 場景硬體深度（0..1，非線性）；uHasDepth=0 時不做軟粒子
uniform int uHasDepth;
uniform vec2 uNearFar, uInvSize;
uniform float uSoft;
uniform sampler2D uFlow;        // flow-map 貼圖:B = 水面到岸的距離(0 = 陸地)
uniform vec3 uSeaMap;           // (地圖最小 x, 最小 z, 1/地圖邊長)
uniform mat4 uInvVP;            // viewProj 的反矩陣:由場景深度還原「這個像素背後的地面」在世界的位置
uniform vec3 uCamPos;
uniform float uNoSea;           // 1 = 這一層(晴天灰塵/落葉)背後是水面的像素不畫:靜止畫面的海上不會有一點一點的顆粒
out vec4 o;
float linearDepth(float d) { float n = uNearFar.x, f = uNearFar.y; return 2.0 * n * f / (f + n - (2.0 * d - 1.0) * (f - n)); }
void main() {
  vec2 u = vUv;
  float shape;
  if (uKind == 0) shape = pow(1.0 - abs(u.x), 1.6) * (1.0 - smoothstep(0.55, 1.0, abs(u.y))) * smoothstep(-1.0, -0.5, u.y);   // 雨絲：兩端淡出
  else if (uKind == 2) { float d = abs(u.x) * 1.0 + abs(u.y) * 1.9; shape = 1.0 - smoothstep(0.85, 1.0, d); }              // 葉：菱形
  else if (uKind == 3) { float d = length(u); shape = pow(max(0.0, 1.0 - d), 2.2) + 0.5 * (1.0 - smoothstep(0.0, 0.35, d)); }     // 螢火：亮核＋柔光
  else { float d = length(u); shape = 1.0 - smoothstep(0.55, 1.0, d); }                                                    // 雪／灰：柔圓盤
  float a = shape * vCol.a;
  if (uHasDepth == 1) {
    vec2 suv = gl_FragCoord.xy * uInvSize;
    float scene = linearDepth(texture(uDepth, suv).r);
    a *= clamp((scene - vViewZ) / uSoft, 0.0, 1.0);   // 與地形/建築相交處淡出
    if (uNoSea > 0.5) {
      vec4 w = uInvVP * vec4(suv * 2.0 - 1.0, texture(uDepth, suv).r * 2.0 - 1.0, 1.0);
      vec3 gp = w.xyz / w.w, rd = normalize(gp - uCamPos);
      if (gp.y < 0.0 && rd.y < -1e-4) gp = uCamPos + rd * (-uCamPos.y / rd.y);   // 看到的是水下的地形:改取視線穿過水面(y=0)的那一點,岸邊的陡坡才不會把點帶到陸地底下
      a *= 1.0 - smoothstep(0.0, 0.08, texture(uFlow, (gp.xz - uSeaMap.xy) * uSeaMap.z).b);   // 背後在水面上(B>0)就淡掉;天空(深度 1)在地圖外,夾邊後也是海
    }
  }
  o = vec4(vCol.rgb * a, a * (1.0 - vAdd));   // 預乘；加色粒子 alpha = 0
}`;
