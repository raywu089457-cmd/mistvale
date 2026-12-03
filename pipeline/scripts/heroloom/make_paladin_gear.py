#!/usr/bin/env python3
"""HeroLoom paper-doll parts: Anime Holy Seraph Paladin Starter Set (聖輝騎士動漫套裝, 2026-12-03).

Generates 9 self-made 512x448 HeroLoom sheets without touching any vendor asset:
  hat/paladin_helm.png            sleek pearl-white anime valkyrie-knight helm with notched angel wing crest,
                                  gold tiara brow + sapphire gem, framing the anime eyes cleanly
  hat/paladin_helm.back.png       long sweeping royal-blue (cloth ramp) anime plume with animated flutter
  top/paladin_armor.png           cel-shaded white-silver V-breastplate, gold chest cross, ornate belt + cyan gem,
                                  flared split royal-blue (cloth ramp) knight battle-tassets
  top/paladin_armor.front.png     clean layered white-silver & gold anime shoulder pauldron + platinum gauntlet
  top/paladin_armor.back.png      matching far shoulder pauldron + platinum arm
  cape/paladin_cape.png           sweeping swallowtail royal anime cloak (cloth ramp) with crisp 1px gold hem
  shield/paladin_shield.png       sculpted 13x15 royal holy heater/kite shield (cloth field + gold cross + silver rim)
  bottom/paladin_greaves.png      royal-blue cloth breeches with white-silver thigh plates & gold knee-guards
  shoes/paladin_boots.png         sleek pearl-white & silver anime sabatons with gold cuffs & toe caps

Usage:
  python pipeline/scripts/heroloom/make_paladin_gear.py [--out DIR] [--preview]
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
PACK = ROOT / "assets" / "heroloom"
spec = json.loads((PACK / "character.json").read_text(encoding="utf-8"))
CW, CH = spec["cell"]
SW, SH = CW * spec["columns"], CH * len(spec["actions"])


def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


INK = rgb("#150d1b")

# ---- palette -------------------------------------------------------------------------------------------------
# Clean high-contrast anime cel-shaded metals (strictly disjoint from all 5 HeroLoom base ramps)
PAL = {
    "#": INK,
    # pearl-white & cool anime platinum steel (smooth cel-shaded ramp)
    "W": rgb("#ffffff"),
    "H": rgb("#e4eefb"),
    "L": rgb("#a6c2e2"),
    "S": rgb("#6280ab"),
    "D": rgb("#344970"),
    "N": rgb("#1b2642"),
    # focused radiant holy gold
    "Y": rgb("#fff6b8"),
    "G": rgb("#f4cc50"),
    "g": rgb("#d89020"),
    "b": rgb("#9e5012"),
    # sapphire-cyan focal gem accents
    "E": rgb("#dcfdff"),
    "C": rgb("#4edbff"),
    "c": rgb("#1a84d6"),
    # HeroLoom cloth base ramp (auto-tinted to class colour: royal blue on paladin!)
    "0": rgb("#1b244c"),
    "1": rgb("#222e5c"),
    "2": rgb("#34507c"),
    "3": rgb("#5478a0"),
    "4": rgb("#88aac4"),
    "5": rgb("#c8dfe4"),
}

_CLOTH_BASE = {rgb(h) for h in spec["palettes"]["cloth"]["base"]}
_LEATHER_BASE = {rgb(h) for h in spec["palettes"]["leather"]["base"]}
for _k in ("W", "H", "L", "S", "D", "N", "Y", "G", "g", "b", "E", "C", "c"):
    assert PAL[_k] not in _CLOTH_BASE, f"{_k} collides with cloth ramp"
    assert PAL[_k] not in _LEATHER_BASE, f"{_k} collides with leather ramp"


def load(rel):
    return np.array(Image.open(PACK / rel).convert("RGBA"))


def for_each_frame():
    for act, a in spec["actions"].items():
        for i in range(a["frames"]):
            yield act, i, a["row"] * CH, i * CW


def stamp_grid(cell, grid, ox, oy, outline=True, overwrite=True):
    placed = []
    for j, row in enumerate(grid):
        for i, ch in enumerate(row):
            if ch == ".":
                continue
            x, y = ox + i, oy + j
            if 0 <= x < CW and 0 <= y < CH:
                if overwrite or cell[y, x, 3] == 0:
                    cell[y, x] = (*PAL[ch], 255)
                if ch != "#":
                    placed.append((x, y))
    if outline:
        for x, y in placed:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < CW and 0 <= ny < CH and cell[ny, nx, 3] == 0:
                    cell[ny, nx] = (*INK, 255)


def remap_cell(cell, table):
    out = cell.copy()
    for src_h, dst_c in table.items():
        sr = rgb(src_h)
        sel = (cell[..., 0] == sr[0]) & (cell[..., 1] == sr[1]) & (cell[..., 2] == sr[2]) & (cell[..., 3] > 0)
        out[sel, :3] = dst_c
    return out


# ---- 1. HELMET (sleek white-silver anime valkyrie-knight helm + notched angel wing + bold blue plume) --------
# Head bbox on idle[0] is (19,25)..(31,37) [13x13]; anime eyes are at head+(6..11, 5..10).
# Grid origin: head + (-7, -5). Width 22 (rx=-7..14), Height 16 (ry=-5..10).
# Clean rounded-sleek metallic dome, crisp feathered 2-tier angel wing sweeping back on temple (separated from dome
# by a dark seam so it unmistakably reads as a WING!), golden tiara brow with sapphire crest jewel, open eye frame!
HELM_MAIN = [
    ".W....................",  # ry=-5  upper feather tip of angel wing
    "..WW..................",  # ry=-4
    "...WWH.....HHHL.......",  # ry=-3  wing shaft + sleek crown top
    ".W..HHL..HHWWWWHL.....",  # ry=-2  lower feather notch + bright anime dome highlight
    "..WW.HL#HWWWWWHHLL....",  # ry=-1
    "...HHL#HHWWWHHHLLLS...",  # ry=0   crisp dark seam separates wing from helmet dome!
    "....LLgHLLHHHLLLSSD...",  # ry=1   gold wing-clasp root + cel-shaded silver dome
    ".....gGHLLLLLLGGYGG...",  # ry=2   sleek golden forehead tiara band
    "......gGDDLLGGgECgGg..",  # ry=3   glowing sapphire-cyan crest gem (E/C) in gold brow!
    "......#DDSSDgGGg#.....",  # ry=4   clean arched visor above eyes (rx=6..11 wide open!)
    "......#DLLD...........",  # ry=5   sleek sculpted cheek-guard behind the eye
    ".......#DLSD..........",  # ry=6
    ".......#DSSD..........",  # ry=7
    "........#DDg..........",  # ry=8   tapered gold-tipped jaw guard
    ".........#g...........",  # ry=9
    "......................",  # ry=10
]

# Long sweeping royal-blue (cloth ramp 0..5) anime knight plume rooted directly into the top-back crown of the helm!
# Origin: head + (-8, -5). Anchors cleanly at rx=3..5, ry=-3 (top of helm dome) and cascades gracefully behind!
PLUME_FRAMES = [
    [  # calm noble cascade
        ".........4543..",
        ".......3455432g",
        "......23443321g",
        ".....12332210#.",
        "....1232110#...",
        "...012210#.....",
        "..01110#.......",
        "..010#.........",
        "...0#..........",
    ],
    [  # walking breeze billow
        "........45543..",
        "......34554321g",
        "....234433210#g",
        "...12332210#...",
        "..1222100#.....",
        ".011210#.......",
        "01100#.........",
        ".00#...........",
        "...............",
    ],
    [  # attack / jump wind snap
        ".......455432..",
        ".....345543210g",
        "...2344322100#g",
        "..12322100#....",
        ".012110#.......",
        "0100#..........",
        "...............",
        "...............",
        "...............",
    ],
]


def make_helm():
    head = load("parts/body/base.head.png")
    hback = load("parts/hat/helmet.back.png")
    main_s = np.zeros((SH, SW, 4), np.uint8)
    back_s = np.zeros((SH, SW, 4), np.uint8)
    for act, i, y0, x0 in for_each_frame():
        hcell = head[y0:y0 + CH, x0:x0 + CW, 3]
        hy, hx = np.nonzero(hcell)
        ox, oy = int(hx.min()), int(hy.min())

        cm = np.zeros((CH, CW, 4), np.uint8)
        stamp_grid(cm, HELM_MAIN, ox - 7, oy - 5, outline=True)
        main_s[y0:y0 + CH, x0:x0 + CW] = cm

        hb = hback[y0:y0 + CH, x0:x0 + CW, 3]
        _, hbx = np.nonzero(hb)
        bw = int(hbx.max() - hbx.min() + 1) if len(hbx) else 10
        if act in ("attack", "jump", "thrust") or bw >= 12:
            pf = PLUME_FRAMES[2]
        elif act == "walk" or bw >= 10:
            pf = PLUME_FRAMES[1]
        else:
            pf = PLUME_FRAMES[0]
        cb = np.zeros((CH, CW, 4), np.uint8)
        stamp_grid(cb, pf, ox - 8, oy - 5, outline=True)
        back_s[y0:y0 + CH, x0:x0 + CW] = cb

    return {"hat/paladin_helm.png": main_s, "hat/paladin_helm.back.png": back_s}


# ---- 2. ARMOR (clean cel-shaded white-silver V-breastplate + royal-blue tassets + sleek winged pauldron) -----
# Anchored to armor.png bbox (ax, ay) [idle0=(19,35), 13x11]. Origin: (ax - 1, ay - 1), 16x13.
# Clean 60/25/15 hierarchy: smooth white-silver cuirass, focused gold holy cross & belt clasp, rich blue tassets!
TORSO_MAIN = [
    ".....gGGGGg.....",  # dy=-1  clean golden knight gorget collar
    "....#LHHHHSD....",  # dy=0   smooth platinum upper cuirass
    "...#LHHWHHLSD...",  # dy=1
    "...#LHWWGHHSD...",  # dy=2   focused bright golden holy cross on white chest!
    "...#SLHGYGLSD...",  # dy=3
    "....#SLHGLSD....",  # dy=4   tapered waist shadow
    "....#DDGNGDN....",  # dy=5
    "....gGGYCYGg....",  # dy=6   clean gold belt + sapphire-cyan buckle gem
    "...#1234g345#...",  # dy=7   royal-blue (cloth ramp) anime battle-tassets / surcoat
    "...#1233g234#...",  # dy=8
    "..#0123g#g234#..",  # dy=9   split pointed knight coat-tails with clean gold inner seam
    "..#012g...g23#..",  # dy=10
    "...#gg.....gg#..",  # dy=11
]

# Sleek Curved Anime Winged Near Shoulder Pauldron (anchored to armor.front specular pixel (sx, sy))
# On idle0: sx=23, sy=37. Origin: (sx - 5, sy - 3) -> 10x7! Curves cleanly OUTWARD-BACK without poking the face!
PAULDRON_FRONT = [
    ".W.HHHL...",  # dy=-3  subtle swept wingtip + gleaming platinum upper shell
    "HWHWWWHL..",  # dy=-2
    ".gHWWWHLS.",  # dy=-1  clean focused gold crest line
    "..#LLHLLSD",  # dy=0   (sx, sy) shoulder dome center
    "..#DDSSSDN",  # dy=1
    "...gGGGGGg",  # dy=2   crisp lower gold trim
    "....#123#.",  # dy=3   tiny royal-blue cloth under-band
]

# Matching Sculpted Far Shoulder Pauldron (anchored to top-left of armor.back bbox)
PAULDRON_BACK = [
    "..HHL.",
    ".HWWLH",
    ".LLSDg",
    "..#gg.",
]

ARM_REMAP = {
    "#152238": PAL["N"],
    "#1c3050": PAL["D"],
    "#3c5c74": PAL["S"],
    "#6c9094": PAL["L"],
    "#a8c8bc": PAL["H"],
    "#f0f8ec": PAL["W"],
}


def make_armor():
    am = load("parts/top/armor.png")
    af = load("parts/top/armor.front.png")
    ab = load("parts/top/armor.back.png")
    out_m = np.zeros((SH, SW, 4), np.uint8)
    out_f = np.zeros((SH, SW, 4), np.uint8)
    out_b = np.zeros((SH, SW, 4), np.uint8)

    for act, i, y0, x0 in for_each_frame():
        cm_src = am[y0:y0 + CH, x0:x0 + CW]
        ay, ax = np.nonzero(cm_src[..., 3])
        bx, by = int(ax.min()), int(ay.min())
        cm = np.zeros((CH, CW, 4), np.uint8)
        stamp_grid(cm, TORSO_MAIN, bx - 1, by - 1, outline=True)
        out_m[y0:y0 + CH, x0:x0 + CW] = cm

        cf_src = af[y0:y0 + CH, x0:x0 + CW]
        cf = remap_cell(cf_src, ARM_REMAP)
        yf, xf = np.nonzero((cf_src[..., 0] == 0xF0) & (cf_src[..., 1] == 0xF8) & (cf_src[..., 2] == 0xEC) & (cf_src[..., 3] > 0))
        sx, sy = int(xf[0]), int(yf[0])
        stamp_grid(cf, PAULDRON_FRONT, sx - 5, sy - 3, outline=True, overwrite=True)
        out_f[y0:y0 + CH, x0:x0 + CW] = cf

        cb_src = ab[y0:y0 + CH, x0:x0 + CW]
        cb = remap_cell(cb_src, ARM_REMAP)
        ky, kx = np.nonzero(cb_src[..., 3])
        kx0, ky0 = int(kx.min()), int(ky.min())
        stamp_grid(cb, PAULDRON_BACK, kx0 - 1, ky0 - 2, outline=True, overwrite=True)
        out_b[y0:y0 + CH, x0:x0 + CW] = cb

    return {
        "top/paladin_armor.png": out_m,
        "top/paladin_armor.front.png": out_f,
        "top/paladin_armor.back.png": out_b,
    }


# ---- 3. CAPE (sweeping royal-blue anime cloak with crisp 1px gold embroidered hem!) --------------------------
def make_cape():
    src = load("parts/cape/cape.png")
    out_m = np.zeros((SH, SW, 4), np.uint8)

    for act, i, y0, x0 in for_each_frame():
        c = src[y0:y0 + CH, x0:x0 + CW].copy()
        alpha = c[..., 3] > 0
        ys, xs = np.nonzero(alpha)
        if len(xs):
            xmin = int(xs.min())
            ymin, ymax = int(ys.min()), int(ys.max())
            # Subtle graceful 1-2px trailing sweep on the outer tail of the cloak
            ext = np.zeros((CH, CW, 4), np.uint8)
            for y, x in zip(ys, xs):
                if y >= ymax - 4 and x <= xmin + 5 and tuple(c[y, x, :3]) != INK:
                    for ox, oy in ((-1, 0), (-1, 1)):
                        nx, ny = x + ox, y + oy
                        if 0 <= nx < CW and 0 <= ny < CH and c[ny, nx, 3] == 0:
                            ext[ny, nx] = (*PAL["2"], 255)
            sel_e = (ext[..., 3] > 0) & (c[..., 3] == 0)
            c[sel_e] = ext[sel_e]

            # Delicate crisp 1px gold trim ONLY along the bottom-most non-ink row where the cape has >=3px vertical body!
            mask = c[..., 3] > 0
            ys2, xs2 = np.nonzero(mask)
            col_ys = {}
            for y, x in zip(ys2, xs2):
                if tuple(c[y, x, :3]) != INK:
                    col_ys.setdefault(x, []).append(y)
            for x, ylist in col_ys.items():
                by = max(ylist)
                if by >= ymin + 7 and len(ylist) >= 3:
                    c[by, x] = (*PAL["G"], 255)
            # Clean 1px ink outline around any newly extended pixels
            mask3 = c[..., 3] > 0
            ys3, xs3 = np.nonzero(mask3)
            for y, x in zip(ys3, xs3):
                if tuple(c[y, x, :3]) == INK:
                    continue
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < CW and 0 <= ny < CH and not mask3[ny, nx]:
                        c[ny, nx] = (*INK, 255)
        out_m[y0:y0 + CH, x0:x0 + CW] = c

    return {"cape/paladin_cape.png": out_m}


# ---- 4. SHIELD (13x15 Clean Sculpted Royal Holy Kite/Heater Shield) ------------------------------------------
SHIELD_GRID = [
    "..gHHHHHHHg..",  # clean noble heater-shield top crest (no spiky cat-ears!)
    ".gHW54443LDg.",
    ".gH543Y32LDg.",  # royal blue cloth field + gleaming white-silver outer rim + bold gold cross!
    ".gH43GYG2LDg.",
    ".gL4GYYYGSDg.",
    ".gL33GYG1SDg.",
    ".gL323Y21SDg.",
    "..gL22Y10Dg..",
    "..gS11Y00Dg..",
    "...gS1g0Dg...",
    "...gD0g0Dg...",
    "....gDgDg....",
    ".....gGg.....",
    "......g......",
]


def make_shield():
    buck = load("parts/shield/buckler.png")
    out = np.zeros((SH, SW, 4), np.uint8)
    gh, gw = len(SHIELD_GRID), len(SHIELD_GRID[0])
    for act, i, y0, x0 in for_each_frame():
        b = buck[y0:y0 + CH, x0:x0 + CW, 3]
        by, bx = np.nonzero(b)
        cx = int(round((bx.min() + bx.max()) / 2))
        cy = int(round((by.min() + by.max()) / 2))
        cell = np.zeros((CH, CW, 4), np.uint8)
        stamp_grid(cell, SHIELD_GRID, cx - gw // 2, cy - gh // 2, outline=True)
        out[y0:y0 + CH, x0:x0 + CW] = cell
    return {"shield/paladin_shield.png": out}


# ---- 5. GREAVES & BOOTS (clean white-silver armored greaves + sleek platinum-gold sabatons) ------------------
def make_legs_and_boots():
    pants = load("parts/bottom/pants.png")
    boots = load("parts/shoes/boots.png")
    out_g = np.zeros((SH, SW, 4), np.uint8)
    out_b = np.zeros((SH, SW, 4), np.uint8)

    for act, i, y0, x0 in for_each_frame():
        # paladin_greaves: royal-blue breeches with clean white-silver thigh highlights & gold knee guard
        p = pants[y0:y0 + CH, x0:x0 + CW].copy()
        ys, xs = np.nonzero(p[..., 3])
        if len(xs):
            py0, py1 = int(ys.min()), int(ys.max())
            knee_y = py0 + max(2, (py1 - py0) // 2)
            for y, x in zip(ys, xs):
                col = tuple(p[y, x, :3])
                if col == INK:
                    continue
                if col == PAL["4"]:
                    p[y, x, :3] = PAL["H"]
                elif y == knee_y and col == PAL["3"]:
                    p[y, x, :3] = PAL["G"]
        out_g[y0:y0 + CH, x0:x0 + CW] = p

        # paladin_boots: sleek pearl-white & platinum anime sabatons with crisp gold cuff & toe cap
        b = boots[y0:y0 + CH, x0:x0 + CW].copy()
        ys, xs = np.nonzero(b[..., 3])
        if len(xs):
            by0, by1 = int(ys.min()), int(ys.max())
            boot_map = {
                "#2e1318": PAL["N"],
                "#3e1a1c": PAL["D"],
                "#643422": PAL["S"],
                "#8c5430": PAL["L"],
                "#b88248": PAL["H"],
                "#e0b874": PAL["W"],
            }
            b = remap_cell(b, boot_map)
            for y, x in zip(ys, xs):
                col = tuple(b[y, x, :3])
                if col == INK:
                    continue
                if y == by0:
                    b[y, x, :3] = PAL["G"]
                elif y >= by1 - 2 and x + 1 < CW and tuple(b[y, x + 1, :3]) == INK:
                    b[y, x, :3] = PAL["G"]
        out_b[y0:y0 + CH, x0:x0 + CW] = b

    return {"bottom/paladin_greaves.png": out_g, "shoes/paladin_boots.png": out_b}


def build(dest):
    parts = {}
    for fn in (make_helm, make_armor, make_cape, make_shield, make_legs_and_boots):
        parts.update(fn())
    # Remove obsolete paladin_cape.front.png if it existed from an earlier run
    old_cf = dest / "parts" / "cape" / "paladin_cape.front.png"
    if old_cf.exists():
        old_cf.unlink()
    for rel, a in parts.items():
        p = dest / "parts" / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        assert a.shape == (SH, SW, 4), f"{rel}: bad shape {a.shape}"
        assert (a[..., 3] > 0).any(), f"{rel}: empty"
        Image.fromarray(a, "RGBA").save(p, optimize=True)
    print(f"wrote {len(parts)} paladin anime sheets under {dest.relative_to(ROOT) if dest.is_relative_to(ROOT) else dest}/parts")
    return parts


def bake_parts(parts_map, colors, dest):
    img = Image.new("RGBA", (SW, SH))
    for L in spec["layers"]:
        slot, layer = L["slot"], L["layer"]
        part = parts_map.get(slot)
        if not part:
            continue
        if slot == "hair" and layer == "main" and parts_map.get("hat") in ("helmet", "wizard", "craft_helm", "paladin_helm"):
            layer = "under"
        if part.startswith("paladin_"):
            cand = dest / "parts" / slot / f"{part}{'' if layer == 'main' else '.' + layer}.png"
            path = cand if cand.exists() else None
        else:
            lay = spec["slots"][slot]["parts"].get(part, {}).get("layers", {}).get(layer)
            path = PACK / lay if lay else None
        if not path or not Path(path).exists():
            continue
        a = np.array(Image.open(path).convert("RGBA"))
        ramp = spec["slots"][slot].get("color")
        if ramp and colors.get(ramp):
            pal = spec["palettes"][ramp]
            tmap = {h.lower(): rgb(d) for h, d in zip(pal["base"], pal["variants"][colors[ramp]])}
            a = remap_cell(a, tmap)
        img.alpha_composite(Image.fromarray(a, "RGBA"))
    return img


def preview(dest):
    out_dir = ROOT / "output" / "anime-gear"
    out_dir.mkdir(parents=True, exist_ok=True)
    colors = {"skin": "light", "hair": "blonde", "cloth": "blue", "leather": "white", "eye": "blue"}
    picks = [("idle", 0), ("walk", 2), ("attack", 2), ("attack", 3), ("cast", 2), ("jump", 2), ("hurt", 0)]
    old_m = {"hair": "short", "face": "anime", "body": "base", "hat": "helmet", "top": "armor",
             "bottom": "pants", "shoes": "boots", "cape": "cape", "shield": "buckler", "weapon": "hammer"}
    new_m = {"hair": "short", "face": "anime", "body": "base", "hat": "paladin_helm", "top": "paladin_armor",
             "bottom": "paladin_greaves", "shoes": "paladin_boots", "cape": "paladin_cape",
             "shield": "paladin_shield", "weapon": "hammer"}
    new_f = {**new_m, "hair": "long"}

    Z, BG, gap = 4, (52, 50, 64, 255), 6
    rows = []
    for recipe in (old_m, new_m, new_f):
        sheet = bake_parts(recipe, colors, dest)
        row = []
        for act, idx in picks:
            a = spec["actions"][act]
            cell = Image.new("RGBA", (CW, CH), BG)
            cell.alpha_composite(sheet.crop((idx * CW, a["row"] * CH, (idx + 1) * CW, (a["row"] + 1) * CH)))
            row.append(cell.resize((CW * Z, CH * Z), Image.NEAREST))
        rows.append(row)
    W = len(picks) * (CW * Z + gap) - gap
    H = len(rows) * (CH * Z + gap) - gap
    canvas = Image.new("RGBA", (W, H), (20, 20, 20, 255))
    for r, row in enumerate(rows):
        for c, tile in enumerate(row):
            canvas.paste(tile, (c * (CW * Z + gap), r * (CH * Z + gap)))
    canvas.save(out_dir / "paladin-compare.png")
    print("wrote output/anime-gear/paladin-compare.png (rows: old / new male / new female)")


if __name__ == "__main__":
    dest = Path(sys.argv[sys.argv.index("--out") + 1]).resolve() if "--out" in sys.argv else PACK
    build(dest)
    if "--preview" in sys.argv:
        preview(dest)
