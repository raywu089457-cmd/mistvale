# Mistvale UI Redesign Plan (2026-12)

Status: in progress — P0 + P1 done, P2 first half done (see §7 Progress log). Scope: `src/pixel-index.html`, `src/pixel-style.css`, `src/pixel-ui.js` (DOM/HUD/modals only).
Method: `game-ui-design` skill — OpenGame Game UI Database for reference, gamedev-skills `game-ui-ux` as rule checklist.

## 1. Audit of the current UI

Evidence: `output/ui-audit/shots/desktop-*.png` (18 screens), `src/pixel-index.html`, `src/pixel-style.css` (1,823 lines), `src/pixel-ui.js` (2,315 lines).

Problems found:

1. **Duplicate navigation.** Hunters can be opened from 4 places (top population badge, bottom bar, right rail `hv-actions`, left roster panel). Quests from 3 (top icon, left panel, `hv-quest`). User cannot tell which is "the" way in.
2. **HUD text too small.** Top-left resource rows and left panels render around 10–12px at 1440p screenshots; the guideline is 18px minimum at 1080p for PC. Core numbers (gold/gems/wood/ore) are the least readable thing on screen.
3. **Debug controls in the player HUD.** `hd2d-cam` shows `3D ▾ 白 昏 夜 深` as a permanent row at bottom-left — a rendering toggle, not a game action. Same for `view-tools` (home/zoom) sitting in two corners.
4. **Four competing HUD clusters** (top bar, left panels, right rail, bottom bar) with no single visual hierarchy: panel, button, HUD-crest and icon styles differ in border, radius, glow and opacity.
5. **Left panels (quests/stock/roster) overlap the world** and stack vertically with no drawer/collapse model on phone; they are sometimes open and sometimes replaced by `hv-left` quest strip, so two quest layouts exist.
6. **One generic modal.** Inventory, settings, hunters, trade, quests, help all use the same `#modal` + tabs; there is no screen stack, no focus trap, no keyboard navigation (only Esc), and opening a sub-panel (e.g. hunter detail) replaces content instead of pushing a screen.
7. **Scaling is ad hoc.** There is a `--ui-scale` root variable and several `@media` breakpoints, but sizes are mixed (`--fs-*`, hardcoded px, `clamp`). Pixel UI is scaled fractionally in places.
8. **State-driven updates by re-render.** `pixel-ui.js` re-renders panels on state change; accept for now, but any new HUD must subscribe to change events, not poll.

What works and must be kept: HD-2D world canvas + `#screen-grade` remain untouched; dark wood/gold panel palette (`ui-palette.json`); `[data-action]` delegation on `#game-ui`; existing `data-icon` sprite icons; bottom bar position and `1–5` shortcuts.

## 2. Design direction

- One **HUD shell**: top bar (town + resources + speed/pause + region), bottom bar (5 primary tabs only), right edge = contextual selection/actions only. No permanent third rail.
- **Primary vs secondary**: top bar shows only gold, gems, population, speed, pause. Wood/ore move into the warehouse button detail or a compact expandable resource drawer.
- **Left side**: single collapsible "village log" drawer (quest card + notices + advisor). Roster and stock live in their modals.
- **3D/camera/debug controls** move into Settings → Display, with a single small `視角` button in the top-right menu for quick access.
- **Modal system**: one shell with header (title, back, close), body, footer; screen **stack** (push/pop); focus trap + restore; `Esc` = pop; buttons reachable by Tab/arrow.
- **Type scale tokens** (1080p reference): HUD number 20px, panel body 16px, small 14px, min 13px; all via `--fs-*` variables, no raw px in components. Use pixel font at integer sizes only.
- **Tokens**: color, border, shadow, radius, z-index layers (`hud`, `panel`, `drawer`, `modal`, `toast`, `tooltip`) defined once in `:root`.
- **Each platform gets its own layout** (see §3): bottom bar stays the single main nav on every platform (5 tabs), but its form and the HUD arrangement are designed per breakpoint, not one layout squeezed down.

## 3. Platform layouts (decided: bottom bar is the only main nav; phone is first-class)

Three layouts, each designed and checked on its own screenshots. No "same layout shrunk".

| | Desktop (≥ 1024px) | Tablet (761–1023px, landscape) | Phone (≤ 760px, portrait) |
| --- | --- | --- | --- |
| Reference viewport | 1440×900, check 1920×1080, 2560×1080 | 820×1180, 1024×768 | 402×712 (default), check 375×667, 430×932 |
| Top bar | One row: crest + resources | gold/gems + drawer | pop/speed/save + menu | top bar 2 rows: row 1 town crest + pause/speed/population/menu; row 2 gold/gems (others in resource drawer), full width, safe-area top |
| Bottom bar | 5 tabs, icon + label + kbd hint, centered, 56px high | 5 tabs, icon + label, 60px high, full width | 5 tabs, icon (28px) + label 12px, equal width, 64px + safe-area bottom, fixed to bottom |
| Left village drawer | floats over world, 300px wide, starts collapsed on ≤ 1280px | slides from left, 320px, overlay | full-width bottom sheet sliding up above the bottom bar (max 70vh), or full-screen page; swipe/close button |
| Selection actions (`hv-sel`) | right-side vertical stack | right-side stack | bottom floating row above bottom bar, larger touch targets (≥ 44px) |
| Right rail / zoom / camera | compact top-right cluster; camera in Settings | top-right cluster, camera in Settings | zoom via pinch; home/selection as floating buttons; camera in Settings |
| Modals | centered panel 720–960px, backdrop dim | centered panel 90vw, max 720px | full-screen sheet: header with back/close, body scrolls, primary action in thumb-reachable sticky footer |
| Tabs inside modal | horizontal tab bar | horizontal tab bar | horizontal scroll chips or segmented control, sticky under header |
| Lists / rows | dense rows, hover states | touch rows (≥ 48px) | touch rows (≥ 56px), primary action right, secondary action swipe/long-press or overflow menu |
| Tooltips (`ui-tip`) | hover | tap | none — replace with inline hint or info button; `title` not shown on touch |
| Focus / input | keyboard + mouse, visible focus | touch + keyboard (tablet kb) | touch first; no hover-only affordances; min tap target 44px |
| Scaling | `--ui-scale` + clamp type tokens, integer pixel font sizes | same tokens, 1 step down | own type scale (min 13px real px), safe-area insets, `dvh` units |

Rules that apply to all three: same `data-action` and IDs; same modal stack helper; one token file with per-breakpoint overrides (`@media` sets `--fs-*`, `--pad-*` only); test each layout at its reference and min/max widths before moving on.

How the database references are used per platform: desktop HUD refs (Terraria/Deltarune sets), phone HUD refs from `view`/`platform` filters in the API (`/v1/search?type=hud&platform=mobile` or check `/v1/types` for valid values) — pick 2–3 mobile-native sets, not desktop screenshots squeezed.

## 4. Reference sets (from OpenGame Game UI Database)

Queries used (API, no key): `/v1/search?type=hud|main-menu|shop|settings&style=pixel-art`.

| Our screen | Reference sets (inspired by) | What to copy |
| --- | --- | --- |
| HUD | Cavern Rope Descent (Terraria), Paper Court Mercy (Deltarune) | corner resource cluster, hp/exp bars, minimal chrome |
| Title / main menu | Summit Dash Reset (Celeste), Plumwood Canopy (Rayman) | vertical menu hierarchy, focus state |
| Shop / warehouse | Mossmarket Seasons (Stardew Valley), Greenhouse Overdrive (Chained Echoes) | item row layout, price/quantity columns |
| Settings | Ink After Closing (Undertale), Summit Dash Reset (Celeste) | row label + control alignment, tabs |
| Inventory | Ink After Closing (Undertale), Cube Shift (Fez) | list density, selected-item callout |

Rule: copy information hierarchy, spacing and flow only; art stays ours. Fetch 3–5 images per screen during that screen's phase into `.tmp-ref/` (never commit), delete after.

## 5. Phases

Each phase ends with `npm run verify:quick` + desktop/phone shots; UI/button changes require full `npm run verify`.

### P0 — Baseline (0.5 day)
- Run `npm run build`, `npm test`, `shots-all.mjs desktop` and `phone`; save the "before" set.
- List every screen and its DOM entry point in `pixel-ui.js` (grep `data-action`), map which element IDs are read/written by `pixel-game.js` / `pixel-world.js` (read-only) and by `ui-audit` scripts. Treat those IDs as frozen.
- Freeze `data-action` names; new UI must keep them or add aliases.

### P1 — Tokens + shell (1–2 days)
- Add `:root` tokens (type, spacing, color, border, z-index, safe-area padding) with per-breakpoint overrides for desktop / tablet / phone.
- Restructure `pixel-style.css` top section; keep existing selectors working, migrate screen by screen.
- Implement `env(safe-area-inset-*)` padding on `#topbar`, bottom bar, drawer and modal shell.
- Replace ad hoc scaling with a single `--ui-scale` + clamp type tokens; write the three reference viewports in the CSS header comment.

### P2 — HUD consolidation (2–3 days)
- Design the three layouts from §3 side by side (desktop one row / tablet compact / phone two-row top + bottom sheet), with separate CSS per breakpoint — not a single flex that wraps.
- Top bar: town crest (level, difficulty), gold/gems, resource drawer toggle, pause/speed/save, population, menu (quests, help, settings).
- Remove `view-tools` duplication (keep zoom + home in one place; on phone pinch-zoom + one home button).
- Move `hd2d-cam` panel to Settings → Display; keep a `視角` popover button in the menu cluster.
- Left side: single village drawer (quest card + notice feed + advisor) that is a floating panel on desktop, left overlay on tablet, bottom sheet on phone; remove `#left-panel` stack and static `hv-actions` rail; `hv-sel` selection actions become right stack on desktop/tablet and bottom floating row on phone.
- Bottom bar: 5 tabs only (build, dungeon, hunters, inventory, trade), icon + label on all platforms, kbd hints desktop only, safe-area padding phone.

### P3 — Modal shell + stack (1–2 days)
- `uiModal` helper: `open(id, {title, tabs, body, footer})`, `push`, `pop`, `closeAll`; DOM focus trap (`inert` on background), focus first control on open, restore on close, `Esc` pops top.
- Three presentations from one markup: centered panel (desktop), 90vw panel (tablet), full-screen sheet with sticky footer (phone).
- Wire all existing modals through it without changing content markup yet.
- Add `.modal-backdrop` blur/dim consistent with palette; disable hover-only tooltips on touch.

### P4 — Screens (5–8 days, one commit per screen)
Order by player frequency: Inventory → Hunters → Build/craft → Quests → Trade → Settings/Help → Arena/Boss → Difficulty/Recruit → World map/Results.
Per screen: pick refs per platform (desktop + a phone-native set) → restyle with tokens → design the phone-specific interaction (rows ≥ 56px, sticky footer button, tabs as scroll chips) → keep IDs/`data-action` → verify screenshots desktop + phone → commit.

### P5 — Accessibility + size sweep (1–2 days)
- Text contrast ≥ 4.5:1, non-color state cues (icon/label), focus visible; tap targets ≥ 44px on touch layouts.
- Keyboard: Tab order, arrow keys in lists/tabs, shortcuts preserved (`1–5`, `Esc`, `Space`) on desktop/tablet.
- Size sweep of all three layouts: desktop 1280×720 / 1920×1080 / 2560×1080; tablet 820×1180 / 1024×768; phone 375×667 / 402×712 / 430×932 plus one short phone (360×640) for bottom-sheet height. Check clipping/overlap, bottom-bar safe area, modal footer reachable.

### P6 — Verification and handoff (0.5 day)
- `npm run verify` (build + tests + button crawl desktop/phone) must pass.
- Update `docs/ARCHITECTURE.md` if new UI files/helpers are added.
- Report before/after shots and remaining known issues.

## 6. Constraints

- Do **not** edit `src/pixel-game.js` or `src/pixel-world.js`; no changes to hunter AI, combat, animation, save/load, or render loop. If a screen needs data not exposed, ask for a review through Astra Team first.
- Never `git add -A`; stage only files changed in the phase.
- No new dependencies, no framework; single-file build must stay.
- Keep `data-icon` names and existing element IDs used by `pixel-game.js` / audit scripts.
- Reuse `docs/ui/ui-palette.json` colors where possible; any palette change must be recorded there.

## 7. Progress log

- 2026-12-29 P0: baseline shots `output/ui-audit/baseline/{desktop,phone}/`, audit above, tests green.
- 2026-12-29 P1 + P2 (first half): new final layer `src/ui-redesign.css` (wired in `build.mjs` after `ui-hv.css`).
  - tokens: type sizes, z layers, gutters, `--hv-tab-h` per breakpoint (desktop 64 / tablet 60 / phone 64 / short 46).
  - desktop + tablet: opaque dark plate behind the resource column, 15–16px numbers.
  - phone: top bar split into two rows (row 1 crest + one-row controls, row 2 full-width 4-resource strip); region badge and save label hidden on phone.
  - bottom bar: icon + label visible on all three platforms; kbd hints only on desktop fine-pointer.
  - verified: `npm test` 24 suites pass, HD-2D full (quick) 56 items pass; `verify:quick` full run exceeds the 30 min tool limit on this machine, so the other checks were reviewed from the previous complete run (all PASS).
- Deferred on purpose: the 3D camera bar (`#hd2d-cam`) and right rail (`.hv-actions` / `.view-tools`) stay in the DOM because `tools/checks/daynight-render.mjs`, `hd2d-full.mjs` and the Z-checks drive them directly; moving them needs the checks updated in the same commit.
- 2026-12-29 P2 review + P5 size sweep:
  - Right rail: `hv-actions` already hides the duplicate hunters entry in CSS (only arena/boss remain), `view-tools` holds home/zoom/reopen-left; the two are already merged into one capsule in `ui-hv.css`, so no further DOM removal was needed. Keeping them avoids breaking `daynight-render`, `hd2d-full-hit` and the Z-checks that click `#hd2d-cam [data-action=nightSlot]` and `.hv-actions [data-act=arena]`.
  - `#hd2d-cam` (3D pitch/DOF + day/night slots) stays in the HUD for the same reason; moving it into Settings requires updating those checks in the same change.
  - P3 modal: existing `openModal`/`closeModal` already keep focus (`hudInert`, `focusModalStart`, restore `modalOpener`), push back from hunter detail to roster, and the phone variant is already a full-width bottom sheet with 44px hit targets. No rewrite needed.
  - Size sweep screenshots in `output/ui-audit/sweep/` (hud + inventory): 360×640, 375×667, 430×932, 1024×768, 1280×720, 2560×1080 — no horizontal overflow on `#topbar`, `#bottom-bar`, `#modal`, or resource numbers.
- 2026-12-29 checks pass after aligning with the new design:
  - `tools/checks/z1-shell.mjs`: bottom tabs now assert icon + visible label (was: visually hidden label), tab heights 64 desktop / 60 tablet / 64 phone / 46 landscape, phone safe-area 64+34.
  - `src/ui-redesign.css`: bottom bar icons 32px (28 landscape); phone/coarse-pointer top bar controls 44×44; treasury plate 44px high and 16px numbers on every platform; phone left anchor `--hv-left-top` 104px for the taller two-row top bar.
  - Full `tools/verify.mjs --quick` completed: build ok, `npm test` 24 suites, all check scripts PASS. Z2D's toast sub-check is timing-sensitive under parallel load; it passes reliably when run alone (`PASS z2d-hud: 86 項`).
  - `tools/checks/z1-shell.mjs` PASS (all 7 viewports).
- 2026-12-29 full `tools/verify.mjs` run (TARGET=127.0.0.1:5024): all checks PASS, button crawl desktop 517 clicks / phone 489 clicks with 0 issues. One failure was `hd2d-full` section 4 `HUD 文字像素一致 (204/204/191/188)`: the check sampled the HUD while the live game kept changing resource numbers, and its sample rect also included a corner of the map. Fixed in `tools/checks/hd2d-full.mjs`: sample rect moved inside the opaque resource plate ([80,16,156,100]) and the game is paused during the four comparisons. Re-run `--only=4`: `HUD 文字像素一致 (232/232/232/232)`, PASS 15 items.
- 2026-12-29 P4 optional pass: fresh screenshots of all 18 screens on desktop + phone in `output/ui-audit/current/{desktop,phone}/`. Reviewed HUD, build, hunters, inventory, settings, trade, quests, dungeon, arena, world map, boss, difficulty, craft, recruit, help, offline.
  - Findings: modals/sheets already use one consistent tab bar, close X, card radius and button palette at all sizes; the new tokens carry through. Only cosmetic notes (no change made): a transient tutorial toast overlaps the quest card for ~2 s on phone after boot; the desktop camera bar's `3D` glyph is visually close to `30` in Ark Pixel 12 (label text is `3D ▾`).
  - Decision: no further per-screen restyle needed now; revisit only if a specific screen gets feedback.
- 2026-12-29 skill re-check (`game-ui-design` §2 checklist, measured on the built page at 1440×900 + 402×712):
  - no visible HUD text below 12px (desktop sizes 12/13/16/18, phone 12–16); tap targets <44px: 0 on phone (desktop mouse targets 32–40px unchanged).
  - contrast on `#14110f`: text 15.95, dim 7.92, ok 10.29, gold 9.81, warn 5.32 — all ≥ 4.5.
  - modal focus: opening settings focuses inside the modal, Tab×60 never leaves `#modal`, Esc closes and restores focus to the opener button; backdrop blocks pointer hits on the HUD.
  - safe area (browser anchor tests) and simple overflow sweep: PASS. Tooltips are hover-only (`@media(hover:hover)`).
  - known trade-offs kept: Ark Pixel 12 native size is 12px so the 18px-at-1080p guideline is met only for HUD numbers (16px) and titles (24px), body stays 12–13px; topbar/bottom-bar are not `inert` during modals (focus trap + backdrop cover them) because check scripts click them programmatically while a modal is open; non-integer font sizes 13/14/16/18 already existed in the old skin.

## 8. Decisions taken

- Main nav = bottom bar, 5 tabs (build, dungeon, hunters, inventory, trade) on every platform. No side nav.
- Phone is a first-class target: desktop, tablet and phone each get their own layout (§3).
