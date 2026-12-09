# Pure-Code HD-2D 3D Game Scene Production Playbook (Three.js + GLSL)

> **Target Audience**: AI coding agents & technical artists building stylized, high-craftsmanship 3D game scenes (isometric RPGs, tactical maps, floating dioramas, menu backgrounds, or WebGL prototypes) **purely in code** with zero external `.glb`/`.png` assets.
>
> **Proven Reference Implementation**: `xianxia-pixel-3d` (`src/main.js`, `src/textures.js`, `src/buildings.js`, `src/terrain.js`, `src/foliage.js`, `src/atmosphere.js`, `src/postprocessing.js`).

---

## 1. Core Architectural Philosophy

Why does a pure-code Three.js scene often look like "plastic low-poly primitives", while an HD-2D stylized scene looks like handcrafted game art?

The breakthrough is **combining four tightly coupled layers**:
1. **Modular Procedural Geometry** with real architectural silhouettes (curved roofs, layered plinths, stepped stairs, beveled facades) rather than raw boxes.
2. **Procedural Canvas2D Micro-Detail Textures** (albedo + `bumpMap` + separate `emissiveMap`) so flat surfaces carry fine craft without geometry bloat or aliasing.
3. **Hybrid HD-2D Post-Processing**: Low-resolution crisp pixelation + depth/normal edge detection **followed by** full-resolution optical effects (`UnrealBloomPass` + smooth GLSL `TiltShift` bokeh + `ACESFilmic` tone mapping).
4. **Automated Visual-QA Side-by-Side Refinement Loops**: Rendering fixed-viewport screenshots, compositing a 2×2 side-by-side diff sheet against concept art, and iterating 4–6 rounds.

### Recommended Modular File Layout

```text
project/
├── index.html          # Fullscreen canvas + minimal collapsible HUD
├── src/
│   ├── main.js         # Scene assembly, camera rig, OrbitControls, URL QA hooks, loop
│   ├── textures.js     # Procedural Canvas2D textures (albedo, bump, emissive) + PBR materials
│   ├── buildings.js    # Parametric architecture builders (roofs, facades, stairs, props)
│   ├── terrain.js      # Procedural islands, cliff undersides, layered mesas, boulders
│   ├── foliage.js      # InstancedMesh cloud-lobe trees, shrubs, potted plants, wind shader
│   ├── atmosphere.js   # Screen-space sky dome, GLSL smoke/mist/particles, day/night light rig
│   └── postprocessing.js # CleanPixelatedPass + UnrealBloomPass + TiltShiftShader + OutputPass
└── screenshots/        # Automated QA captures & 2×2 reference comparison sheets
```

---

## 2. Camera & 2D-to-3D Isometric Projection Math

To align a 3D scene directly to a 2D concept art or reference screenshot on the **first try**, use an `OrthographicCamera` with a standardized right-handed projection convention:

- Place camera along `(-D, +H, +D)` looking toward `(cx, cy, cz)`.
- Under this orientation, any world point `(X, Y, Z)` projects approximately to:
  - **Screen Horizontal (`screenX`)** ∝ `X + Z` (increasing `X` or `Z` moves Right)
  - **Screen Depth (`depth`)** ∝ `X - Z` (increasing `X` or decreasing `Z` moves Away/Up)
  - **Screen Vertical (`screenY`)** ∝ `Y · cos(el) + (X - Z) · sin(el)`

### Practical Placement Cheat Sheet
| Desired Screen Location | World Offset Direction |
|---|---|
| Upper-Right Hero Peak | `+X`, `+Y`, slightly `-Z` |
| Lower-Left Courtyard | `-X`, lower `Y`, `-Z` to `+Z` |
| Ridge running Upper-Left → Lower-Right | Align building long axis along `Z` (front facade faces `-X`) |
| Ridge running Lower-Left → Upper-Right | Rotate building `Math.PI * 0.5` (align along `X`) |
| Far-Left Edge Peeking Island | `-X`, far `-Z` |
| Bottom-Right Distant Islet | `+X`, `-Y`, far `+Z` |

### Aspect-Ratio Responsive Orthographic Frustum
Keep framing consistent across square (`900×900`) and widescreen (`1920×1080`) viewports:
```js
function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const asp = w / h;
  const f = asp < 1.05 ? frustumSize / Math.max(asp, 0.72) : frustumSize;
  camera.left = (-f * asp) / 2;
  camera.right = (f * asp) / 2;
  camera.top = f / 2;
  camera.bottom = -f / 2;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  post.setSize(w, h);
}
```

---

## 3. HD-2D Rendering & Post-Processing Pipeline

### Render Pass Order (Critical!)
```text
[3D Scene]
   │
   ▼
1. CleanPixelatedPass (Low-Res NearestFilter + Depth/Normal Edge Outlines)
   │  └─ Hides `userData.noOutline = true` meshes during Normal Override Pass
   ▼
2. UnrealBloomPass (Full-Res Selective Glow — low in Day, rich at Night)
   │
   ▼
3. TiltShiftShader (Full-Res 20-Tap Golden-Angle Optical Bokeh + Vignette)
   │
   ▼
4. OutputPass (ACESFilmic Tone Mapping + sRGB Encoding)
```

### Critical Trap #1: Rectangular Quad Outlines Around Smoke, Mist & Sky
**Problem**: Three.js's built-in `RenderPixelatedPass` renders a normal buffer using `scene.overrideMaterial = MeshNormalMaterial`. Because `overrideMaterial` replaces every material in the scene, transparent `ShaderMaterial` planes (smoke plumes, cloud mist, sky dome, particles) get rendered as **solid opaque rectangles** into the normal buffer, creating ugly 1px white rectangular outlines around every VFX quad!

**Solution (`CleanPixelatedPass`)**:
Subclass `RenderPixelatedPass` and hide any object tagged `obj.userData.noOutline = true` strictly during the normal pass. Note: in Three.js `0.180+`, internal fields are underscore-prefixed (`_fsQuad`, `_beautyRenderTarget`, `_normalRenderTarget`, `_normalMaterial`):

```js
class CleanPixelatedPass extends RenderPixelatedPass {
  render(renderer, writeBuffer) {
    const uniforms = this._fsQuad.material.uniforms;
    uniforms.normalEdgeStrength.value = this.normalEdgeStrength;
    uniforms.depthEdgeStrength.value = this.depthEdgeStrength;

    // 1. Beauty buffer (full scene including transparent VFX)
    renderer.setRenderTarget(this._beautyRenderTarget);
    renderer.render(this.scene, this.camera);

    // 2. Normal buffer (solid 3D geometry only!)
    const hidden = [];
    this.scene.traverse((obj) => {
      if (obj.userData?.noOutline && obj.visible) {
        obj.visible = false;
        hidden.push(obj);
      }
    });

    const prevOverride = this.scene.overrideMaterial;
    renderer.setRenderTarget(this._normalRenderTarget);
    this.scene.overrideMaterial = this._normalMaterial;
    renderer.render(this.scene, this.camera);
    this.scene.overrideMaterial = prevOverride;

    for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;

    // 3. Composite
    uniforms.tDiffuse.value = this._beautyRenderTarget.texture;
    uniforms.tDepth.value = this._beautyRenderTarget.depthTexture;
    uniforms.tNormal.value = this._normalRenderTarget.texture;

    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (!this.renderToScreen && this.clear) renderer.clear();
    this._fsQuad.render(renderer);
  }
}
```
**Tuned Sweet-Spot Parameters** (for 900–1440px viewports):
- `pixelSize`: `1.5` (crisp HD-2D detail without muddy chunks; user-adjustable `1.0–4.0`)
- `normalEdgeStrength`: `0.12` (subtle surface crease polish without chalky white borders)
- `depthEdgeStrength`: `0.42` (crisp dark silhouette outlines)
- `TiltShift`: `uFocusY = 0.45`, `uFocusBand = 0.21`, asymmetric bottom foreground boost (`1.48x` bottom vs `0.94x` top).

---

## 4. Procedural Modeling & Material Engineering

### 4.1 Parametric Curved Architecture (Roof Formula)
For stylized curved roofs (Chinese/East Asian sweeping eaves, fantasy spires, curved awnings), displace a subdivided `28×28` grid mathematically, extrude a dark underside + side fascia rim for physical thickness, and add solid ridge beams & hip ridges:

```js
// nx, nz in [-1, 1]; ridgeHalf = half-length of top ridge (0 for square pavilion)
const dx = Math.abs(nx);
const dz = Math.max(0, Math.abs(nz * rz) - ridgeHalf) / Math.max(0.001, rz - ridgeHalf);
const t = Math.min(1.0, Math.max(dx, dz));

// Steep concave sweep + 4 upturned flying corners + gentle outer eave flip
let y = height * Math.pow(1.0 - t, 1.72);
const corner = Math.pow(Math.abs(nx) * Math.abs(nz), 2.05);
y += cornerLift * corner + Math.pow(t, 4.0) * cornerLift * 0.18;
const flare = 1.0 + cornerFlare * Math.pow(Math.abs(nx) * Math.abs(nz), 1.9);
```

### 4.2 Critical Trap #2: Thin 3D Detail Geometry Specular Sparkles
**Problem**: Building tiny 3D `TubeGeometry` roof tile ribs (`radius ~ 0.03`) causes severe sub-pixel aliasing and pinpoint yellow specular noise dots under warm night `PointLight`s.

**Solution**: Keep **3D geometry for macro silhouettes** (roof slope, ridges, gables, columns, stone steps, cheek walls) and bake fine repeating flutes/bricks/grooves into **256×256 procedural Canvas2D Albedo + Bump Maps** (`bumpScale: 0.045–0.085`, `anisotropy: 4`).

### 4.3 Dual-State Night/Day Window Materials
To make buildings look natural in daylight AND magical at night without swapping meshes:
- **Albedo (`map`)**: Dark recessed wood interior (`#3b1812`) with wooden muntins/lattice bars (`#661812`).
- **Emissive (`emissiveMap`)**: Radial warm golden gradient (`#fff5c8` → `#ffaa3c` → `#d44c12`) with `#000000` (pure black) painted over all wooden muntin bars!
- At daytime: `emissiveIntensity = 0.0` (windows read as realistic shaded wood interiors).
- At nighttime: `emissiveIntensity = 1.9–2.4` (warm golden candlelight shines strictly through paper panes while crisp dark lattice silhouettes stay razor-sharp!).

### 4.4 Stylized Organic Terrain & Floating Islands
- **Avoid pure uniform voxel cubes for organic cliffs** — box grids create harsh Lego-sawtooth corners that clash with smooth curved roofs.
- **Better technique (`createOrganicGrassMesa`)**: Stack 3 low-segment (`12–16` radial segments) FBM-displaced faceted cylinders (`flatShading: true`):
  1. Top bright mossy turf cap (`grassTop` + `turfSideTex` vertical grass-blade gradient).
  2. Slightly recessed deeper moss-earth skirt.
  3. Weathered grey rock cliff shelf lip directly beneath the turf.
- Underneath: Attach an inverted strata-displaced `CylinderGeometry` rock cone (`createFloatingRockUnderside`) + sharp faceted stalactite cones + broad, flat-topped angular cliff boulders (`y` compressed above `0.3 * radius`) jutting out of the rim.
- Keep hanging vines **sparse and varied** (`5–8` thin drips near the outer overhang tip, never a dense comb of uniform sticks).

### 4.5 Painterly Cloud-Lobe Foliage (`InstancedMesh`)
**Problem**: Coloring individual leaf instances randomly with dark shadow colors creates ugly "salt-and-pepper static noise" across tree canopies.

**Solution — Coherent Directional Cloud-Lobe Shading**:
1. Build a gnarled trunk + `9–11` tiered branch anchors (`buildTreeSkeleton`).
2. Populate each anchor with `~80–90` overlapping small `IcosahedronGeometry(0.145, 0)` instances (`flatShading: false` for soft cloud-like light wrap; 4,000–6,000 total instances = **1 draw call**!).
3. Compute each instance's color smoothly from its **directional position within the lobe** (`dirLightDot = cosP * 0.65 - sinP * cos(u) * 0.22`) + radial depth (`rNorm`) + tier elevation (`isUpper`), interpolating across a 5-stop painterly ramp (sunlit crown → blush → mid-tone → cool shadow → deep inner valley).
4. Inject subtle world-space wind sway via `material.onBeforeCompile` using `instanceMatrix * vec4(0,0,0,1)` so every leaf cluster sways cohesively without CPU matrix updates!

---

## 5. Atmosphere, Lighting & GLSL VFX Recipes

### 5.1 Critical Trap #3: OrthographicCamera Sky Dome Zoom Bug
**Problem**: In an `OrthographicCamera`, all camera rays are parallel, so sampling a 3D sky sphere via `normalize(position)` only covers a tiny `±0.08 rad` patch — zooming procedural FBM clouds 12× too far into a flat uniform color!

**Solution**: Compute sky vertical gradients and sweeping diagonal FBM cloud bands in **clip/screen space**:
```glsl
// Vertex shader
varying vec2 vScreenUv;
void main() {
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vScreenUv = clip.xy / clip.w * 0.5 + 0.5;
  gl_Position = clip;
}
```
Rotate cloud UVs diagonally (`vec2(uv.x * 2.2 + uv.y * 0.9, uv.y * 2.7 - uv.x * 0.68)`) and drift slowly with `uTime`.

### 5.2 Critical Trap #4: ACES Filmic Daytime Sky & Contrast Washout
- `ACESFilmicToneMapping` compresses high luminance values toward white. Keep daytime sky top RGB around `(0.49, 0.61, 0.78)` rather than `(0.8, 0.85, 0.9)` so the pale sky retains real airy blue color.
- Keep daytime `FogExp2` low (`density ~ 0.0044`) so dark cliff rocks, deep slate roofs, and dark-emerald shadows keep crisp visual punch.

### 5.3 Cinematic Nighttime Lighting ("Fake GI Bounce" Trick)
Instead of flat uniform ambient light at night, create strong **cool-vs-warm color contrast**:
1. **Global Cool Base**: Deep royal-sapphire sky + cool blue directional moonlight (`0x5b86dc`, intensity `1.05`) + cool twilight rim light (`0x6e9ef2`, intensity `0.85`) to highlight dark roofs and tree crowns.
2. **Focused Local Warm Pools**: High-decay (`1.75–2.1`) warm amber `PointLight`s (`0xff841e`–`0xffb242`) with subtle dual-sine candle flicker placed at doorways, braziers, and path lanterns.
3. **Simulated Eave Bounce Light**: Place a soft, tight-radius warm `PointLight` just outside an illuminated upper gallery so warm golden light reflects realistically off the lower dark roof slope below!
4. **Tight Spotlight Discipline on Secondary Focal Points**: Keep distant shrine `PointLight` radius tight (`distance: 6.0, decay: 2.05`) so the outer cliff & rear trees stay dramatic dark silhouettes.

### 5.4 Soft Teardrop Smoke Shader (Avoid "Laser Beam" Columns)
For incense, chimneys, or campfires, shape alpha horizontally with a sine/teardrop envelope rather than a linear cone, and cross two planes at ±45° (`depthWrite: false`, `userData.noOutline = true`):
```glsl
float widthProfile = mix(0.22, 0.92, sin(clamp(vUv.y, 0.0, 1.0) * 2.35));
float radial = 1.0 - smoothstep(0.0, max(0.18, widthProfile), abs(vUv.x - 0.5) * 2.0);
float vFade = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.45, 0.96, vUv.y));
```

---

## 6. Agent Autonomous Visual-QA Refinement Loop Protocol

Any agent building a stylized 3D game scene from concept art or a reference screenshot should follow this **exact closed-loop workflow**:

### Step 1: Instrument the App for Automated Visual QA
Always include URL query parameters and a clean global handle in `main.js`:
- `?mode=day&hud=0` / `?mode=night&hud=0` — deterministic lighting state with HUD hidden for clean visual diffs.
- `window.__scene` — exposes `setMode`, `setPixelSize`, `camera`, `controls` for scripted inspection.

### Step 2: Execute the 5-Stage Iteration Loop
1. **Loop 1 — Structural Blockout & Pipeline**: Assemble terrain, buildings, foliage, lighting, and `CleanPixelatedPass`. Capture fixed square/target-aspect renders. Verify **0 console errors** and **0 failed network requests**.
2. **Loop 2 — Eliminate Shader & Render Artifacts**: Check for quad outlines on transparent VFX, sky zoom bugs, shadow acne (`shadow.bias = -0.0006`, `normalBias = 0.032`), thin-mesh sparkle aliasing, or floating foliage.
3. **Loop 3 — Build a 2×2 Side-by-Side Comparison Composite**: Crop the reference concept art to match your render aspect ratio and stitch `Reference (Left) | Render (Right)` for Day (Top) and Night (Bottom) into a single image.
   > **Why this is mandatory**: Viewing renders in isolation hides 10–15% framing offsets, inverted terrace elevations, oversized trees, and sky brightness drift. A 1:1 side-by-side composite exposes them immediately!
4. **Loop 4 — Structural & Elevation Alignment**: Fix global camera framing/elevation, terrace height hierarchy, staircase directions, and macro silhouette proportions.
5. **Loop 5 — Micro-Craftsmanship & Color Grading Polish**: Tune roof texture contrast, canopy color ramps, warm bounce lights, doorway beacons, and tilt-shift focus band. Run `npm run build` and verify zero errors.

### Audit Checklist Before Completion
- [ ] **Composition**: All primary/secondary/edge landmarks match target 2D screen quadrants.
- [ ] **Elevation & Flow**: Stairs, bridges, and retaining walls connect terrain levels logically with zero clipping.
- [ ] **Zero Artifacts**: No outlines on smoke/mist/particles, no roof sparkle noise, no detached floating foliage.
- [ ] **Day & Night Parity**: Daytime has crisp contrast without fog washout; nighttime has rich cool-vs-warm separation without blown-out white clipping.
- [ ] **Runtime Health**: 0 console errors, 0 WebGL warnings (use `THREE.PCFShadowMap` in Three.js 0.180+), production `vite build` passes cleanly.

---

## 7. Adapting This Playbook to Other Game Genres

Other agents can clone this exact architecture and swap only the **Style Matrix** below to produce completely different AAA-feeling indie game scenes:

| Game Genre | Roof / Architecture | Terrain & Props | Foliage / VFX | Day / Night Palette |
|---|---|---|---|---|
| **Xianxia / Wuxia** (This Repo) | Sweeping Xieshan upturned eaves, vermilion columns, lattice paper | Floating mossy rock mesas, stalactites, bronze incense cauldrons | Cloud-lobe sakura, leafy fern planters, incense smoke, fireflies | Pale periwinkle day ↔ Royal sapphire & amber night |
| **Medieval Fantasy RPG** | Steep timber-framed A-frame gables, stone keep towers, cobblestone | Terraced cliff castle, wooden bridge, torches, market stalls | Oak/pine cloud-lobe trees, chimney smoke, floating embers | Warm golden afternoon ↔ Deep slate-blue & torchlight |
| **Cyberpunk Miniature** | Layered brutalist concrete blocks, slanted glass skylights, AC units | Elevated neon alleyways, wet asphalt bump map, vending machines | Hologram billboards (`noOutline`), steam vents, falling rain particles | Overcast smog teal ↔ Deep violet-black & cyan/magenta neon bloom |
| **Cozy Floating Farm** | Warm terracotta curved cottage roofs, wooden fences, windmill | Layered pastel earth-cliff island, plowed crop rows, pond | Apple/blossom cloud trees, dandelion seeds, chimney puffs | Sunny cream-blue sky ↔ Warm twilight peach & cozy window glow |
