# Octopath-style render path

> 2026-12-01: the default renderer is now the full HD-2D pipeline (`src/hd2d-full/`, docs/HD2D-FULL.md). The path below is the fallback (`?renderer=hd2d1`, or no float render targets).

Mistvale's fallback WebGL2 renderer follows the Octopath Traveler 0 reference in `src/octopath-render.js`. This is a web translation, not an Unreal deferred renderer.

## Default behavior

- 40° horizontal perspective camera (about a 50 mm lens on a 36 × 20.25 mm filmback).
- 3D terrain and buildings with upright, depth-tested pixel billboards.
- World-space sprites receive camera-facing sun lighting and nearby point-light pools; UI overlays stay unlit.
- A depth-marked one-pixel silhouette outline wraps world sprites without outlining UI overlays.
- FXAA instead of TAA/TSR.
- Fixed post exposure; no auto-exposure.
- Focus-region depth of field with a restrained tilt-shift edge contribution.
- Four automatic DoF families selected by biome: field, close, soft and field-3000.
- Thresholded, two-ring bloom with per-biome intensity and threshold.
- Afternoon-style three-way shadow/midtone/highlight grading, per-biome gain/gamma/tint, optional chromatic fringe, and vignette.
- 4×4 ordered dither for world-space sprite fades instead of alpha sorting.
- Buildings that overlap nearer character sprites fade with a restrained 4×4 dither so the character stays readable.
- Nearest-neighbor sprite sampling; terrain remains bilinear.
- Shallow water and shorelines use scrolling procedural caustics on top of the existing flowing normal layers.

The previous Cinderwatch HDR/SSAO/ACES path is retained only as a legacy comparison with `?cw=1`. `?octopath=0` disables the Octopath post pass. The settings slider is stored at `mistvale-octopath-strength`; the old Cinderwatch localStorage key is intentionally ignored.

## Reference values

| Area | Reference |
| --- | --- |
| Camera | 40° horizontal FOV, 49.5 mm, f/0.55, 16:9 |
| Material globals | Metallic 0.1, Roughness 1, Specular 0.2, NormalPower 1 |
| DoF | Focal region 900, near transition 2000, far transition 3500, scale 0.5, max bokeh 5 |
| Bloom | Intensity 2, threshold 1, size scale 50 |
| Grade | Gamma 0.675, saturation 1.0, vignette 0.9, Afternoon LUT reference |
| Transparency | Ordered dither, no TAA |

Unreal distances are centimeters and Mistvale depths are world units. The renderer therefore applies the same focus/transition proportions around `camDist` rather than copying 900/2000/3500 literally. Bloom is translated to an LDR threshold because the default path does not use the Cinderwatch HDR buffer.

## Controls

- Camera pitch and DoF remain in the existing 3D camera panel.
- Settings → 畫面與效能 → HD-2D 渲染（相容模式） controls (fallback only) the post/dither strength.
- `?renderer=2d` keeps the Canvas 2D fallback.
- `?cw=1` opens the legacy Cinderwatch path for visual comparison.

## Checks

```sh
node test-octopath-render.mjs
npm test
npm run verify:quick
npm run verify
```

The profile test covers FOV/filmback geometry, material constants, post values, texture filtering and biome tints. Browser verification must also confirm that `__mistvaleHD2D()` reports `hd2d-octopath` on desktop and phone.
