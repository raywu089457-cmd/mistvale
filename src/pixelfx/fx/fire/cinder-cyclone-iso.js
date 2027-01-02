import { clamp, defineParts, fit, fract, hex, noise2, rand, smooth, TAU } from "../../core/index.js";
import { encodeDvz, FLOOR } from "../_iso.js";
const { cos, sin } = Math;

const D = 5.2;
const PARTS = defineParts([
  { id: "floor", group: "Rune Circle & Scorch", pivot: [0, 0] },
  { id: "column", group: "Spiral Flame Column", pivot: [0, -78] },
  { id: "crown", group: "Detached Flames", pivot: [0, -132] },
  { id: "embers", group: "Embers & Sparks", pivot: [0, -75] },
  { id: "smoke", group: "Smoke & Ash", pivot: [0, -94] },
], { duration: D, loop: false });

export const meta = {
  name: "Cinder cyclone (iso)",
  desc: "A rune seal ignites a white-hot updraft. Strands coil around the core, break free and collapse into smoke and glowing coals.",
  tags: ["fire", "tornado", "vortex", "spell", "aoe", "one-shot", "iso", "top-down", "ground"],
  size: [272, 320], origin: [136, 258], duration: D, loop: false, fps: 60, bg: "ground", pixels: 1,
  beats: [0.25, 0.86, 3.66, 4.21],
  options: {
    palette: ["#762611", "#8e260e", "#a02b0e", "#b53710", "#ca4613",
              "#e05c18", "#ef7222", "#fa8a2c", "#ffa237", "#ffb84a",
              "#ffcb5f", "#ffdf77", "#ffed99", "#fff6c9", "#fffff5"],
    height: 100, width: 2.5, radius: 1.85, part: "all", seed: 4, ...PARTS.options,
  },
  controls: { ...PARTS.controls },
};

// Rasterize concentric engravings once per size. All strokes live in the
// ground plane, including the runes and the medallions at the triangle tips.
let engraving;
function engrave(r) {
  const w = Math.ceil(r * 1.1) + 2, h = Math.ceil(w * FLOOR), stride = w * 2;
  const coverage = new Float32Array(stride * 2 * h);
  function mark(a, b, c, d, strength = 1) {
    a *= r; b *= r * FLOOR; c *= r; d *= r * FLOOR;
    const n = Math.ceil(Math.hypot(c - a, d - b) * 2) || 1;
    for (let i = 0; i <= n; i++) {
      const x = w + a + (c - a) * i / n, y = h + b + (d - b) * i / n;
      const k = (y | 0) * stride + (x | 0), u = x % 1, v = y % 1;
      coverage[k] = Math.max(coverage[k], (1 - u) * (1 - v) * strength);
      coverage[k + 1] = Math.max(coverage[k + 1], u * (1 - v) * strength);
      coverage[k + stride] = Math.max(coverage[k + stride], (1 - u) * v * strength);
      coverage[k + stride + 1] = Math.max(coverage[k + stride + 1], u * v * strength);
    }
  }
  function ring(x, z, size, strength) {
    const n = Math.ceil(size * 110);
    for (let i = 0; i < n; i++) {
      const a = i * TAU / n, b = (i + 1) * TAU / n;
      mark(x + size * cos(a), z + size * sin(a), x + size * cos(b), z + size * sin(b), strength);
    }
  }
  ring(0, 0, 1, 1.5); ring(0, 0, .8, 1.4); ring(0, 0, .46, 1);
  for (let i = 0; i < 6; i++) {
    const a = TAU * (i + .5) / 6, x = cos(a), z = sin(a), b = a + TAU / 3;
    mark(.79 * x, .79 * z, .79 * cos(b), .79 * sin(b));
    ring(.9 * x, .9 * z, .145, 1.3);
    ring(.65 * x, .65 * z, .078, 1);
    for (let j = -4; j <= 4; j++) {
      if (j && Math.abs(j) < 2) continue;
      const th = a + j * TAU / 54, u = cos(th), v = sin(th);
      const stroke = (s, t, e, f) => mark(u * s - v * t, v * s + u * t, u * e - v * f, v * e + u * f, 1.2);
      stroke(.84, -.012, .956, .012);
      stroke(.86, -.032, .92, .029);
      if ((i + j) & 1) stroke(.948, -.026, .918, .032);
      else stroke(.887, .032, .85, .015);
    }
  }
  const lines = [];
  for (let k = 0; k < coverage.length; k++) {
    if (coverage[k] > .04) lines.push(k % stride - w, (k / stride | 0) - h, Math.min(1, coverage[k] * 1.45));
  }
  return { radius: r, lines };
}

/** Inscribe a six-point seal, two rings of sigils and a pulsing gold rim. */
export function runeCircle(p, t, radius, opacity, palette, seed = 4) {
  if (opacity <= 0 || radius <= 0) return;
  if (engraving?.radius !== radius) engraving = engrave(radius);
  const colors = fit(palette, 15), ink = engraving.lines;
  const pulse = opacity * (.98 + .02 * sin(t * 15 + seed));
  for (let i = 0; i < ink.length; i += 3) {
    const a = ink[i + 2];
    p.blend(ink[i], ink[i + 1], colors[a > .65 ? 13 : 11], pulse * a);
  }
}


// A small shared turbulence field gives the soot and smoke continuous
// edges. Sample it at two different pitches and advect it with the updraft.
let field;
function turbulence(x, y) {
  if (!field) {
    field = new Float32Array(256 * 256);
    for (let i = 0; i < field.length; i++) {
      const u = (i & 255) / 13, v = (i >> 8) / 13;
      field[i] = noise2(u, v, 17) + .42 * noise2(u * 2.8, v * 2.8, 41);
    }
  }
  // Mirror at the tile edges to avoid seams as the plume rises.
  const ix = x & 511, iy = y & 511;
  return field[(Math.min(iy, 511 - iy) << 8) | Math.min(ix, 511 - ix)];
}

const SOOT = hex("#21191a"), ASH = hex("#372e2a");
function ground(p, t, scale, palette, seed) {
  const on = smooth(0, .16, t), off = 1 - smooth(4.7, D, t);
  if (!on || !off) return;
  const power = on * (1 - smooth(3.45, 4.18, t));
  const radius = 70 * scale, burn = smooth(.36, .92, t) * off;
  const r = Math.round(radius * 1.28);
  for (let y = -(r >> 1); y <= (r >> 1); y++) {
    const y2 = 4 * y * y, w = Math.floor(Math.sqrt(r * r - y2));
    for (let x = -w; x <= w; x++) {
      const u = (x * x + y2) / (r * r);
      if (burn && u < .62) {
        const n = turbulence(x + 105, 2 * y + 104) + .35 * turbulence(x * 3, y * 6);
        const a = clamp(1.42 + .77 * n - 4.3 * u);
        if (a) p.blend(x, y, n < .2 ? SOOT : ASH, burn * a * .89);
      }
      if (power) p.blend(x, y, palette[7], power * .56 * (1 - u * u));
    }
  }
  if (power) runeCircle(p, t, radius, power, palette, seed);
  // Two slowly cooling fractures remain after the seal burns out.
  if (t < 3.65) return;
  for (let i = 0; i < 12; i++) {
    const x = i % 2 ? 8 : -13, z = i % 2 ? 6 : -5;
    const a = i * 2.4, heat = off * smooth(3.65, 4, t);
    for (let j = 0; j < 22; j++) {
      const n = turbulence(j * 3, i * 31 + seed);
      const u = (x + j * cos(a)) * scale, y = (z + (j * sin(a) + 4 * n) * FLOOR) * scale;
      p.blend(u, y, SOOT, heat * .92);
      if (j < 16 && n > -.55) {
        p.blend(u, y, palette[j < 5 ? 14 : 8], heat * (1 - j / 17));
        if (j < 5) p.blend(u, y - 1, palette[11], heat);
      }
    }
  }
}


// Each vertical strip stands on the curved front of the vortex. Its edges
// recede to the back. Project once per strip, not once per inked pixel.
function projectStrips(width, fp) {
  const strips = [];
  let last = null;
  for (let x = -width; x < width; x++) {
    const u = (x + .5) / width;
    const z = width * (.34 - .65 * smooth(.03, .54, Math.abs(u)));
    const q = fp(x, z);
    if (!q) { last = null; continue; }
    const screenX = Math.round(q.x);
    // Adjacent strips share a boundary so a perspective stretch cannot
    // punch vertical slits through the core. Do not span water gaps.
    const left = last ? Math.floor((last.x + screenX + 1) * .5) : screenX;
    if (last) last.end = left;
    last = { x: screenX, start: left, end: screenX + 1,
             dy: Math.round(q.y - z * FLOOR), depth: encodeDvz(q.dvz || 0) };
    strips[x + width] = last;
  }
  return strips;
}

// Flame geometry uses height above the ground, with one unit per authored
// pixel. Apply foreshortening, slope and water cuts at the last step.
function ink(p, view, x, h, heat, opacity = 1) {
  const color = view.palette[clamp(heat + .5 | 0, 0, 14)];
  const q = view.strips?.[x + view.half];
  if (view.strips && !q) return;
  const end = q ? q.end : x + 1, y = (q ? q.dy : 0) - h;
  if (q) p.depthByte = q.depth;
  for (let dx = q ? q.start : x; dx < end; dx++) {
    if (opacity >= 1) p.px(dx, y, color);
    else p.blend(dx, y, color, opacity);
  }
}

// Sample the curved centerline once per pixel of length, then look up
// its two trailing filaments in the tangent frame. This scratch buffer
// contains only the current stroke and is completely rebuilt on each call.
const profile = new Float32Array(256 * 5);
function tongue(p, v, x, h, dx, dh, size, bend, phase, heat = 0) {
  if (size < .45) return;
  const len = Math.hypot(dx, dh);
  if (len < .5) return;
  const ux = dx / len, uy = dh / len;
  const extent = Math.ceil(size), n = Math.ceil(len) + extent;
  const side = size * 1.9 + Math.abs(bend);
  // Clip the scan to the rotated stroke rectangle before touching pixels.
  const left = Math.min(-size * ux, len * ux) - side * Math.abs(uy);
  const right = Math.max(-size * ux, len * ux) + side * Math.abs(uy);
  const y0 = Math.floor((h + Math.min(0, dh) - side) * v.sy);
  const y1 = Math.ceil((h + Math.max(0, dh) + side) * v.sy);
  const spread = .67 + .18 * cos(phase * 1.2);
  for (let i = 0; i <= n; i++) {
    const d = i - extent, u = clamp(d / len), q = d / size;
    const wobble = turbulence(d * 1.1 - phase * 5, 34 + phase * 3);
    const axis = u * (1 - u) * 4 * bend + size * (.22 * wobble + .23 * sin(phase - 10 * u));
    const split = spread * smooth(.04, .48, u);
    const head = Math.sqrt(Math.max(0, 1 - q * q * (q > 0 ? .18 : 1)));
    const width = (.95 + .17 * sin(phase - u * 11) + .2 * wobble) * (1 - u);
    const k = i * 5;
    profile[k] = axis - (split + .19 * sin(u * 11 + phase)) * size;
    profile[k + 1] = axis + (split + .32 * sin(u * 8 + phase)) * size;
    profile[k + 2] = size * (q < 0 ? head : Math.max(width, .85 * head));
    profile[k + 3] = size * (q < 0 ? head * .78 : width * .74);
    profile[k + 4] = 6.5 + heat + 1.7 * wobble - u * 2.7 + 1.6 * head;
  }
  for (let y = y0; y <= y1; y++) {
    const ry = y / v.sy - h;
    let lo = left, hi = right;
    if (Math.abs(ux) > .01) {
      const a = (-size - ry * uy) / ux, b = (len - ry * uy) / ux;
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
    }
    if (Math.abs(uy) > .01) {
      const a = (ry * ux - side) / uy, b = (ry * ux + side) / uy;
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
    }
    const end = Math.floor((x + hi) * v.sx);
    for (let j = Math.ceil((x + lo) * v.sx); j <= end; j++) {
      const rx = j / v.sx - x, d = rx * ux + ry * uy;
      if (d < -size || d > len) continue;
      const k = ((d + extent + .5) | 0) * 5, r = ry * ux - rx * uy;
      const margin = Math.max(profile[k + 2] - Math.abs(r - profile[k]),
        profile[k + 3] - Math.abs(r - profile[k + 1]));
      if (margin <= 0) continue;
      const ridge = Math.max(0, 1 - Math.abs(margin / size - .63) * 2.1);
      ink(p, v, j, y, profile[k + 4] + ridge * 5.6, Math.min(1, .35 + margin));
    }
  }
}

// The hot updraft narrows at the ankle and flares into a tilted whirl at
// the mouth. Shear the noise as it rises to stretch it into diagonal flames.
function updraft(p, v, t, lift, open, collapse) {
  const { sx, sy, seed } = v;
  const top = 139 * lift, base = -9 * lift;
  const flow = t * 55 + seed * 12, flash = 1 - smooth(.75, 1.32, t);
  for (let y = Math.ceil(base * sy); y < top * sy; y++) {
    const h = y / sy, u = h / top;
    const swell = smooth(.25, .82, u), cap = smooth(.73, .93, u);
    const drift = (sin(7 * u - 3 * t + seed) * 3.5 + 2.6 * sin(14 * u - 5.5 * t)) * lift;
    const w = (22 + 11 * swell + 12 * cap + 6 * flash) * open * (1 - collapse * (.7 + .38 * u));
    const edge = w * Math.sqrt(clamp((1 - u) * 8)) * Math.sqrt(clamp((h - base) * .16));
    const mid = smooth(.12, .46, u) * (1 - cap);
    const light = 11.35 + 3.65 * mid + 3.1 * flash - 1.55 * cap;
    const span = Math.ceil((edge + 8) * sx);
    const center = Math.round(drift * sx);
    for (let i = -span; i <= span; i++) {
      const x = i / sx, s = x - h * (.74 + .75 * cap) + flow;
      const n = turbulence(s * 1.5, h - flow);
      const wisps = turbulence(3.2 * s + n * 6, h * 1.35 - flow * 1.7 + 98);
      const d = Math.abs(x) + (4.9 * n + 1.9 * wisps) * open;
      if (d >= edge || edge <= 0) continue;
      const r = d / edge;
      const heat = light - (6.7 - cap * 2) * r * r + n * 2.5 + wisps * (2.4 + cap);
      const tear = (1 - collapse) * 2.2 - u * collapse * 1.6 + n * .55 + wisps * .3;
      if (tear > 0) ink(p, v, center + i, y, heat, Math.min(1, tear * 3, .4 + edge - d));
    }
  }
}

// Project each half-turn as an ellipse. The far face climbs back up to
// the next turn, while the near face dips and crosses the bright core.
// Longitudinal flow and cross-stream noise split the sheet into filaments.
function coil(p, v, t, i, cx, h, radius, pitch, width, back, tear, flash) {
  const { sx, sy, seed } = v;
  const phase = i * 8.4 + t * 4.6 + seed;
  const flow = t * (back ? 74 : -87) + i * 57 + seed * 17;
  const rise = back ? pitch : -pitch;
  const bulb = back ? 7 : 11.5;
  const tilt = 2.4 * sin(phase);
  const span = Math.ceil((radius + width * .46) * sx);
  for (let j = -span; j <= span; j++) {
    const x = j / sx, u = clamp(x / radius, -1, 1);
    const depth = Math.sqrt(1 - u * u), s = x + flow;
    const waver = turbulence(s * .84, 48 * i + t * 7);
    const y0 = h + rise * u + tilt * u + (back ? 1 : -1) * bulb * depth
      + 1.2 * waver + 1.12 * sin(phase + 4 * u);
    const round = Math.sqrt(clamp(1 - Math.max(0, Math.abs(x) - radius) ** 2 / (.46 * width) ** 2));
    const w = width * (.93 + .16 * sin(phase + 5 * u) + .19 * waver) * round;
    const gap = tear * 2.3 - 1.25 - turbulence(.75 * s, i * 28 + 99);
    if (w <= 0 || gap > .9) continue;
    const drift = turbulence(1.32 * s, i * 42 + 62);
    const axis = (y0 + .7 * drift) * sy;
    const extent = w * sy * 1.43;
    const brightness = 5.3 + 1.85 * depth + 2.8 * flash - (back ? 1.8 : 0) - (i === 0 ? .9 : 0);
    const column = j + Math.round(cx * sx);
    for (let y = Math.ceil(axis - extent); y <= axis + extent; y++) {
      const d = (y - axis) / (w * sy);
      const stripe = turbulence(s * 1.03 + drift * 4, d * 32 + i * 61 + 6 * waver);
      const fine = turbulence(s * 1.85, d * 48 + 5 * stripe + i * 31);
      const z = d + .16 * stripe + .07 * fine;
      const border = 1 - Math.abs(z) + .13 * fine - Math.max(0, gap + .35 * stripe);
      if (border < 0) continue;
      const glint = Math.max(0, 1 - 3.5 * Math.abs(z - .24 - .21 * drift));
      const heat = brightness + glint * 4.65 - 4.7 * z * z + 2.55 * z + 2.1 * stripe + 1.05 * fine;
      ink(p, v, column, y, heat, Math.min(1, .24 + 6 * border, (1 - tear) * 3));
    }
  }
}

function column(p, v, t) {
  if (t <= .34 || t >= 4.22) return;
  const lift = smooth(.34, .88, t);
  const open = smooth(.34, .68, t);
  const collapse = smooth(3.72, 4.2, t);
  const flash = 1 - smooth(.78, 1.44, t);
  const phase = 4.5 * t + v.seed;
  const turns = [2, 24, 52, 85, 114];
  function wrap(back) {
    for (let i = 0; i < 5; i++) {
      const b = i + (back ? .5 : 0);
      const tear = smooth(3.6 + .19 * sin(1.6 * i), 4.18 - .025 * i, t);
      if (tear >= 1 || (i === 4 && back)) continue;
      const u = b * .25, wave = sin(phase + 1.75 * b);
      const base = turns[i];
      const h = (base + (back ? 14 : 0) + 2.6 * wave + 2) * lift + tear * 13;
      const r = (31 + 14 * u + (i === 0 ? 7 : 0) + 2.4 * wave) * open * (1 - .4 * collapse);
      const w = (i === 4 ? 9.5 : 6.3 + u * 1.8) * open * (.19 + .81 * lift) * (1 - .63 * tear);
      const pitch = (i === 0 ? -4 : i === 4 ? 3.2 : 9.5) * lift;
      const cx = (3 * sin(phase * .73 + b) - u) * lift;
      coil(p, v, t, i, cx, h, r, pitch, w, back, tear, flash);
    }
  }
  wrap(true);
  updraft(p, v, t, lift, open, collapse);
  // Long curling flares stream backwards across the open mouth.
  const rim = smooth(.51, .86, t) * (1 - smooth(3.58, 4, t));
  if (rim) {
    for (let i = 0; i < 4; i++) {
      const a = phase + i * 2.36, x = -29 + i * 7 + 7 * sin(a);
      const y = lift * (113 + 3 * cos(a) + 4 * i);
      tongue(p, v, x, y, 57 - i * 4 + 5 * sin(a), 9 + 3 * sin(a), rim * (5.6 + 1.6 * sin(a)), 5.6, a, .2);
    }
  }
  wrap(false);
  // The base folds in the opposite direction as fresh fuel is drawn in.
  for (let i = 0; i < 2; i++) {
    const a = phase + 2.4 * i;
    const w = open * (1 - smooth(3.61, 4.02, t));
    tongue(p, v, 27 + 6 * sin(a), 5 + i * 6, -56, -13 + 6 * sin(a), 5.1 * w, 7, a, -2.8);
  }
}

function crown(p, v, t) {
  if (t < .1 || t >= 4.29) return;
  const phase = t * 4.75 + v.seed;
  // A matched pair of ignition jets cross over the rising center.
  const launch = smooth(.1, .27, t) * (1 - smooth(.55, .83, t));
  if (launch) {
    const u = smooth(.12, .82, t), h = 14 + 117 * u;
    for (const sign of [-1, 1]) {
      const a = (u - .39) * 6.2, x = 51 * sin(a);
      tongue(p, v, sign * x, h + sign * 3, -sign * (58 + 51 * sin(a)), -16 - 38 * u,
        6.3 * launch, 2 * sign, a, 1.2);
    }
  }
  const lift = smooth(.33, .88, t), out = 1 - smooth(3.78, 4.29, t);
  if (!lift) return;
  // Detached heads ride eccentric tilted orbits. The far ones sail high
  // across the crest, the near ones streak across the bright strands.
  for (let i = 0; i < 9; i++) {
    const a = phase * (i < 3 ? 1 : .87) + TAU * (i % 3) / 3 + 1.44 * (i / 3 | 0);
    const r = (67 + 8.5 * sin(2 * a + i)) * (.75 + .25 * lift);
    const h = (i < 3 ? 133 : i < 6 ? 92 : 59) * lift;
    const z = cos(a), offset = sin(a);
    const x = offset * r, y = h - z * 18 + 5 * sin(1.8 * a + i);
    const w = (7.1 + 1.5 * sin(3 * a + i)) * lift * out * (i >= 3 ? smooth(-.82, -.15, z) : 1);
    const dx = -r * (.72 * z + .27 * offset);
    const dh = -31 * offset + 9.5 * z;
    tongue(p, v, x, y, dx, dh, w, 5.3 * sin(1.4 * a + i), a * 1.7, .85);
  }
  // Thin trailing arc above the lip, offset from the large orbiting flares.
  const a = phase * 1.23;
  tongue(p, v, 45 * sin(a), (141 + 9 * cos(a)) * lift, 38 * cos(a), -14 * sin(a),
    4.3 * lift * out, 4.8, a, -.5);
  // Small torn tips running out from the leading edge of each turn.
  for (let i = 0; i < 8; i++) {
    const a = phase * 1.2 + i * 2.7;
    const sign = i % 2 ? 1 : -1;
    const y = (i / 2 | 0) * 30 + (sign < 0 ? 34 : 23);
    const x = sign * (30 + 1.5 * i + 6 * cos(a));
    const size = (3.5 + 1.8 * sin(a)) * lift * out;
    tongue(p, v, x, (y + 5 * sin(a)) * lift, sign * (16 + 5 * cos(a)), 6 * sin(a), size, 5, a, -.7);
  }
  for (let i = 0; i < 12; i++) {
    const a = phase * .54 + TAU * i / 12, x = sin(a) * 54;
    const y = -cos(a) * 20;
    const w = smooth(.35, .92, Math.abs(sin(a))) * (1 - smooth(3.6, 3.98, t)) * (6.3 + 3 * sin(i * 8 - phase * 2.1));
    tongue(p, v, x, y, 16 * cos(a), 19 + 6 * cos(i + phase), w * out * lift, 3.6, a + phase, .7);
  }
}

function embers(p, v, t) {
  const flare = smooth(.07, .33, t) * (1 - smooth(4.15, 5.1, t));
  if (!flare) return;
  const release = smooth(3.56, 4.18, t);
  const lift = smooth(.24, .96, t);
  for (let i = 0; i < 168; i++) {
    const speed = .48 + .8 * rand(v.seed, i, 1);
    const age = fract(t * speed + rand(v.seed, i, 2));
    const life = Math.min(1, 7 * age, 4 * (1 - age)) * flare;
    const a = i * 2.4 + (t * 3.1 - Math.max(0, t - 3.66) * 2.25) * speed;
    const r = (38 + 48 * rand(v.seed, i, 3) + 10 * age) * (1 - release * .56);
    const h = age * (10 + lift * 143) + 5 * sin(a * 3);
    const x = Math.round(sin(a) * r * v.sx);
    const y = Math.round((h - cos(a) * r * .31) * v.sy);
    const dx = cos(a) * speed, dh = .39 + .48 * sin(a) + release;
    const k = 11 + 4 * rand(v.seed, i, 4);
    const n = Math.round(3.8 * life * speed);
    for (let j = n; j >= 0; j--) {
      if (j === 0 && k > 12.5) ink(p, v, x + 1, y, k - 2, .79 * life);
      ink(p, v, x - Math.round(j * dx), y - Math.round(j * dh), k - j * 1.8, life * (1 - j / (n + .5)));
    }
  }
}

const SMOKE = ["#252326", "#2b2929", "#343030", "#3d3734", "#453e38", "#51463d"].map(hex);
function smoke(p, v, t) {
  if (t < .66 || t >= 5.16) return;
  const { half, sx, sy, strips, seed } = v;
  const trail = smooth(.66, 1.68, t) * (1 - smooth(3.67, 4.5, t));
  const release = smooth(3.46, 4.11, t) * (1 - smooth(4.31, 5.16, t));
  const drift = t * 41, lift = Math.max(0, t - 4.08) * 38;
  const top = Math.round((182 + lift * .5) * sy);
  const bottom = Math.round((release ? 3 + lift : 119) * sy);
  for (let y = bottom; y < top; y++) {
    const h = y / sy, u = h / 180;
    const fork = 47 + 10 * sin(u * 7 + t * 1.2);
    const width = 17 + 46 * u;
    const axis = 14 * sin(9 * u - t * 1.33 + seed) * u;
    const rim = trail * smooth(119, 145, h) * (1 - smooth(159, 182, h));
    const fill = release * smooth(3, 27, h - lift) * (1 - smooth(136, 180 + lift * .5, h));
    const end = Math.round(sx * (rim ? 94 : width + 25));
    for (let x = -end; x < end; x++) {
      const dx = x / sx;
      const a = rim * (1 - Math.abs(Math.abs(dx) - fork) / 34);
      const b = fill * (1 - Math.abs(dx - axis) / width);
      if (a <= 0 && b <= 0) continue;
      const q = strips?.[x + half];
      if (strips && !q) continue;
      const n = turbulence(128 + dx + seed, drift - h + 76);
      const f = turbulence(110 + dx * 1.75 + n * 5, drift * 2 - h * 2 + 107);
      const density = Math.max(a, b) * (1.55 + .87 * n + .32 * f);
      if (density < .08) continue;
      const shade = clamp(Math.round(1.25 + u * 2 + n * 1.15 + .7 * f), 0, 5);
      const alpha = .94 * smooth(.08, .86, density);
      if (q) p.depthByte = q.depth;
      const endX = q ? q.end : x + 1;
      for (let dx = q ? q.start : x; dx < endX; dx++) {
        p.blend(dx, (q ? q.dy : 0) - y, SMOKE[shade], alpha);
      }
    }
  }
}

export function draw(p, t, o = {}) {
  if (t < 0 || t >= D - 1e-6) return;
  const seed = o.seed ?? 4, scale = clamp(o.radius ?? 1.85, .8, 4.2) / 1.85;
  const palette = fit(o.palette ?? meta.options.palette, 15);
  if (o.part !== "air" && o.part !== "air-3d") {
    PARTS.draw(p, o, "floor", t, (vp, time) => ground(vp, time, scale, palette, seed));
  }
  if (o.part === "floor" || o.part === "floor-decal") return;
  const fp = o.part === "air-3d" && typeof o.floorProject === "function" ? o.floorProject : null;
  const sx = scale * clamp(o.width ?? 2.5, .8, 4) / 2.5;
  const sy = clamp(o.height ?? 100, 30, 220) / 100;
  const half = Math.ceil(105 * sx);
  const view = { half, sx, sy, seed, palette, strips: fp && projectStrips(half, fp) };
  function layer(id, paint) {
    PARTS.draw(p, o, id, t, (vp, time) => {
      const oldDepth = vp.depthByte;
      paint(vp, view, time);
      vp.depthByte = oldDepth;
    });
  }
  layer("smoke", smoke);
  layer("column", column);
  layer("crown", crown);
  layer("embers", embers);
}


export function create(o = {}) {
  return {
    drawBack(p, t, opts = o) {
      if (opts.part === "air" || opts.part === "air-3d") return;
      draw(p, t, { ...opts, part: opts.part === "floor-decal" ? "floor-decal" : "floor" });
    },
    draw(p, t, opts = o) {
      if (opts.part === "floor" || opts.part === "floor-decal") return;
      draw(p, t, { ...opts, part: opts.part === "air-3d" ? "air-3d" : "air" });
    },
  };
}
