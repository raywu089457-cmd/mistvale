#!/usr/bin/env python3
"""HeroLoom paper-doll parts for the blacksmith "精鐵" (craft-tier) gear — Astral Mithril Anime Set (2026-12-03).

Generates 17 sculpted anime-style 512x448 HeroLoom sheets without touching any vendor sheet:
  hat/craft_helm.png              astral-mithril dragon-winged valkyrie helm with swept golden-cyan crest wings,
                                  luminous cyan brow visor + forehead crystal gem, open anime eye framing
  hat/craft_helm.back.png         long flowing class-coloured (cloth ramp) anime battle-plume with cyan energy tips
  top/craft_armor.png             sculpted astral-mithril V-cuirass, blazing cyan diamond reactor core in gold frame,
                                  cyan energy waist belt, flared split class-coloured anime battle-tassets
  top/craft_armor.front.png       twin-tier pointed astral wing-pauldron with cyan energy vent + articulated gauntlet
  top/craft_armor.back.png        pointed far shoulder pauldron + dynamic fluttering twin anime scarf-ribbons
  bottom/craft_greaves.png        midnight-navy undersuit with cel-shaded mithril thigh plates & gold/cyan knee-guards
  shoes/craft_boots.png           astral-mithril sabatons with cyan ankle energy cuffs & radiant gold toe-caps
  weapon/craft_hammer{,.back}.png sculpted astral-mithril winged great-hammer + cyan-white aether crescent smear
  weapon/craft_sword{,.back}.png  sculpted anime starlight greatsword with cyan fuller & winged guard + plasma smear
  weapon/craft_staff{,.back}.png  sculpted golden crescent wing-staff + floating cyan star-orb + cast halo
  weapon/craft_dagger{,.back}.png sculpted energy wing-dagger + cyan slash & horizontal pierce flash
  weapon/craft_bow{,.back}.png    sculpted mithril-gold recurve wing-bow + glowing cyan laser string & energy arrow

Usage:
  python pipeline/scripts/heroloom/make_craft_gear.py [--out DIR] [--preview]
"""
import json
import math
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

# ---- Astral Mithril & Cyan Aether Anime Palette (disjoint from all 5 HeroLoom base ramps) --------------------
PAL = {
    "#": INK,
    # astral mithril steel (cool crisp white-blue silver)
    "W": rgb("#ffffff"),
    "H": rgb("#d2e2fb"),
    "L": rgb("#8fb0e6"),
    "S": rgb("#4f6fb0"),
    "D": rgb("#2a3a6e"),
    "N": rgb("#141a33"),
    "K": rgb("#0e1024"),
    # radiant anime gold trim
    "Y": rgb("#fff2a6"),
    "G": rgb("#f2b43a"),
    "g": rgb("#c4701a"),
    "b": rgb("#7a3010"),
    # luminous cyan aether energy
    "E": rgb("#e0fdff"),
    "Q": rgb("#8ff4ff"),
    "C": rgb("#2ee0ff"),
    "c": rgb("#1478d4"),
    "q": rgb("#10306e"),
    # HeroLoom cloth base ramp (auto-tinted to class colour at bake time!)
    "0": rgb("#1b244c"),
    "1": rgb("#222e5c"),
    "2": rgb("#34507c"),
    "3": rgb("#5478a0"),
    "4": rgb("#88aac4"),
    "5": rgb("#c8dfe4"),
}

_CLOTH_BASE = {rgb(h) for h in spec["palettes"]["cloth"]["base"]}
_LEATHER_BASE = {rgb(h) for h in spec["palettes"]["leather"]["base"]}
for _k in ("W", "H", "L", "S", "D", "N", "K", "Y", "G", "g", "b", "E", "Q", "C", "c", "q"):
    assert PAL[_k] not in _CLOTH_BASE, f"{_k} collides with cloth ramp"
    assert PAL[_k] not in _LEATHER_BASE, f"{_k} collides with leather ramp"

ARM_REMAP = {
    "#152238": PAL["N"],
    "#1c3050": PAL["D"],
    "#3c5c74": PAL["S"],
    "#6c9094": PAL["L"],
    "#a8c8bc": PAL["H"],
    "#f0f8ec": PAL["W"],
    "#2e1318": PAL["K"],
    "#3e1a1c": PAL["N"],
    "#643422": PAL["D"],
    "#8c5430": PAL["S"],
    "#b88248": PAL["L"],
    "#e0b874": PAL["H"],
}


def load(rel):
    return np.array(Image.open(PACK / rel).convert("RGBA"))


def for_each_frame():
    for act, a in spec["actions"].items():
        for i in range(a["frames"]):
            yield act, i, a["row"] * CH, i * CW


def remap_cell(cell, table):
    out = cell.copy()
    for src_h, dst_c in table.items():
        sr = rgb(src_h)
        sel = (cell[..., 0] == sr[0]) & (cell[..., 1] == sr[1]) & (cell[..., 2] == sr[2]) & (cell[..., 3] > 0)
        out[sel, :3] = dst_c
    return out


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


# ---- 1. CRAFT HELM (Astral Dragon-Winged Valkyrie Helm + Cyan-Tipped Flowing Anime Plume) -------------------
# Head bbox on idle[0] is (19,25)..(31,37). Origin: head + (-8, -6).
# Sharp swept-back golden-and-cyan valkyrie wing-crests, faceted cobalt-mithril crown, glowing cyan brow-visor
# & diamond forehead crystal, sleek faceted cheek-guards framing the anime eyes wide open!
CRAFT_HELM_MAIN = [
    ".Y......................",  # ry=-6  upper swept golden-cyan valkyrie wing-blade
    "..YG....................",  # ry=-5
    "...GYC......Y...........",  # ry=-4  swept crest horn + front brow fin
    ".C..GgC...GHHHL.........",  # ry=-3  cyan energy wing-edge + faceted mithril dome
    "..QC.Gg#HHWWWHHL........",  # ry=-2
    "...CgG#HHWWWHHLLSD......",  # ry=-1  dark seam cleanly separates wing from dome
    "....gGGDLLHHHLLSSD......",  # ry=0   gold wing root + deep cel-shaded mithril
    ".....gGDLLSSLLGGYG......",  # ry=1   angled golden crown brow
    "......gGDDCCCEQCEG......",  # ry=2   blazing cyan visor light band + diamond gem!
    "......#DDccGGcQCgG......",  # ry=3   sharp V-brow over open anime eyes
    "......#DSSg.............",  # ry=4   clean jaw-guard framing eye (rx=6..11 wide open!)
    ".......#DLS.............",  # ry=5
    ".......#DCS.............",  # ry=6   cyan cheek energy accent
    "........#DN.............",  # ry=7
    ".........#g.............",  # ry=8
]

# Dramatic class-coloured anime battle-plume tipped with glowing cyan energy (hat/craft_helm.back.png)
# Rooted cleanly at the crown top-back: origin head + (-8, -5)
CRAFT_PLUME = [
    [  # calm flow
        ".........4543..",
        ".......3455432g",
        "......23443321g",
        ".....12332210#.",
        "....1232110#...",
        "...c22210#.....",
        "..Cc110#.......",
        ".QC00#.........",
        "..c#...........",
    ],
    [  # walking breeze
        "........45543..",
        "......34554321g",
        "....234433210#g",
        "...12332210#...",
        "..c222100#.....",
        ".Cc1210#.......",
        "QC100#.........",
        ".c0#...........",
        "...............",
    ],
    [  # attack / jump snap
        ".......455432..",
        ".....345543210g",
        "...2344322100#g",
        "..c2322100#....",
        ".Cc2110#.......",
        "QC00#..........",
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
        stamp_grid(cm, CRAFT_HELM_MAIN, ox - 8, oy - 6, outline=True)
        main_s[y0:y0 + CH, x0:x0 + CW] = cm

        hb = hback[y0:y0 + CH, x0:x0 + CW, 3]
        _, hbx = np.nonzero(hb)
        bw = int(hbx.max() - hbx.min() + 1) if len(hbx) else 10
        if act in ("attack", "jump", "thrust") or bw >= 12:
            pf = CRAFT_PLUME[2]
        elif act == "walk" or bw >= 10:
            pf = CRAFT_PLUME[1]
        else:
            pf = CRAFT_PLUME[0]
        cb = np.zeros((CH, CW, 4), np.uint8)
        stamp_grid(cb, pf, ox - 8, oy - 5, outline=True)
        back_s[y0:y0 + CH, x0:x0 + CW] = cb

    return {"hat/craft_helm.png": main_s, "hat/craft_helm.back.png": back_s}


# ---- 2. CRAFT ARMOR (Astral-Mithril V-Cuirass + Winged Pauldron + Fluttering Anime Energy Scarf!) -----------
# Anchored to armor.png bbox (ax, ay) [idle0=(19,35)]. Origin: (ax - 1, ay - 1), 16x13.
CRAFT_TORSO = [
    ".....gGGGGg.....",  # dy=-1  pointed astral-gold armored collar
    "....#DHHHHD#....",  # dy=0
    "...#LHWWGHHSD...",  # dy=1   sculpted astral-mithril V-cuirass
    "...#LHGGQGGSD...",  # dy=2   blazing cyan aether diamond reactor core framed in gold!
    "...#SLgCECgSD...",  # dy=3
    "....#SDgCgDN....",  # dy=4   deep navy tapered waist plate
    "....#NcccccN....",  # dy=5   glowing cyan energy waist band
    "....gGCCQCCGg...",  # dy=6
    "...#1234g345#...",  # dy=7   class-coloured (cloth ramp) anime split battle-tassets!
    "...#1233g234#...",  # dy=8
    "..#0123C#C234#..",  # dy=9   sharp cyan-edged flared coat-tails
    "..#012c...c23#..",  # dy=10
    "...#CC.....CC#..",  # dy=11
]

# Twin-Tier Pointed Astral Wing-Pauldron (anchored to armor.front specular pixel (sx, sy))
# Origin: (sx - 6, sy - 3) -> 11x7 sweeping back cleanly without poking the face!
CRAFT_PAULDRON_FRONT = [
    ".Y..HHL....",  # dy=-3  sharp golden-cyan anime shoulder wingtip
    "CGHWWWWHL..",  # dy=-2
    ".gCHWWWHLS.",  # dy=-1  glowing cyan energy vent stripe!
    "..#DLLHLLSD",  # dy=0   shoulder dome
    "..#NDSSSDNN",  # dy=1
    "...gGGGGGGg",  # dy=2   gold trim rim
    "....#cCCc#.",  # dy=3   cyan under-glow
]

# Matching Far Shoulder Pauldron
CRAFT_PAULDRON_BACK = [
    "..HHL.",
    ".HWWLH",
    ".LCSDg",
    "..#gg.",
]

# Dynamic fluttering twin anime scarf-ribbons on top/craft_armor.back.png (gives EVERY class an anime mantle
# silhouette even when craft_chest replaces starter cape!) — anchored to torso bbox (bx - 10, by + 2)
CRAFT_SCARF = [
    [  # calm drape
        "........4532.",
        "......3454321",
        ".....2343210#",
        "....123210#..",
        "...c2210#....",
        "..Cc10#......",
        ".QC0#........",
    ],
    [  # walking sweep
        ".......45432.",
        ".....34543210",
        "...23432210#.",
        "..c232110#...",
        ".Cc1200#.....",
        "QC00#........",
        ".............",
    ],
    [  # attack / jump snap
        ".....454321..",
        "...345432100.",
        ".c23432100#..",
        "QC12100#.....",
        ".c00#........",
        ".............",
        ".............",
    ],
]


def make_armor():
    am = load("parts/top/armor.png")
    af = load("parts/top/armor.front.png")
    ab = load("parts/top/armor.back.png")
    hback = load("parts/hat/helmet.back.png")
    out_m = np.zeros((SH, SW, 4), np.uint8)
    out_f = np.zeros((SH, SW, 4), np.uint8)
    out_b = np.zeros((SH, SW, 4), np.uint8)

    for act, i, y0, x0 in for_each_frame():
        cm_src = am[y0:y0 + CH, x0:x0 + CW]
        ay, ax = np.nonzero(cm_src[..., 3])
        bx, by = int(ax.min()), int(ay.min())
        cm = np.zeros((CH, CW, 4), np.uint8)
        stamp_grid(cm, CRAFT_TORSO, bx - 1, by - 1, outline=True)
        out_m[y0:y0 + CH, x0:x0 + CW] = cm

        cf_src = af[y0:y0 + CH, x0:x0 + CW]
        cf = remap_cell(cf_src, ARM_REMAP)
        yf, xf = np.nonzero((cf_src[..., 0] == 0xF0) & (cf_src[..., 1] == 0xF8) & (cf_src[..., 2] == 0xEC) & (cf_src[..., 3] > 0))
        sx, sy = int(xf[0]), int(yf[0])
        # Subtle cyan cuff highlight on gauntlet wrist
        all_y, all_x = np.nonzero(cf[..., 3])
        for py, px in zip(all_y, all_x):
            if py >= sy + 4 and tuple(cf[py, px, :3]) in (PAL["L"], PAL["H"]):
                cf[py, px, :3] = PAL["C"]
        stamp_grid(cf, CRAFT_PAULDRON_FRONT, sx - 6, sy - 3, outline=True, overwrite=True)
        out_f[y0:y0 + CH, x0:x0 + CW] = cf

        cb_src = ab[y0:y0 + CH, x0:x0 + CW]
        cb = remap_cell(cb_src, ARM_REMAP)
        # Dynamic fluttering scarf behind the back (on top.back layer, drawn behind body!)
        hb = hback[y0:y0 + CH, x0:x0 + CW, 3]
        _, hbx = np.nonzero(hb)
        bw = int(hbx.max() - hbx.min() + 1) if len(hbx) else 10
        sf = CRAFT_SCARF[2] if (act in ("attack", "jump", "thrust") or bw >= 12) else (CRAFT_SCARF[1] if (act == "walk" or bw >= 10) else CRAFT_SCARF[0])
        stamp_grid(cb, sf, bx - 8, by + 1, outline=True, overwrite=False)
        ky, kx = np.nonzero(cb_src[..., 3])
        kx0, ky0 = int(kx.min()), int(ky.min())
        stamp_grid(cb, CRAFT_PAULDRON_BACK, kx0 - 1, ky0 - 2, outline=True, overwrite=True)
        out_b[y0:y0 + CH, x0:x0 + CW] = cb

    return {
        "top/craft_armor.png": out_m,
        "top/craft_armor.front.png": out_f,
        "top/craft_armor.back.png": out_b,
    }


# ---- 3. CRAFT GREAVES & BOOTS (midnight-navy + mithril plates + cyan energy cuffs & gold toes) ---------------
def make_legs_and_boots():
    pants = load("parts/bottom/pants.png")
    boots = load("parts/shoes/boots.png")
    out_g = np.zeros((SH, SW, 4), np.uint8)
    out_b = np.zeros((SH, SW, 4), np.uint8)

    greave_map = {
        "#1b244c": PAL["K"],
        "#222e5c": PAL["N"],
        "#34507c": PAL["D"],
        "#5478a0": PAL["S"],
        "#88aac4": PAL["H"],
        "#c8dfe4": PAL["W"],
    }
    boot_map = {
        "#2e1318": PAL["N"],
        "#3e1a1c": PAL["D"],
        "#643422": PAL["S"],
        "#8c5430": PAL["L"],
        "#b88248": PAL["H"],
        "#e0b874": PAL["W"],
    }

    for act, i, y0, x0 in for_each_frame():
        # craft_greaves: midnight-navy undersuit, gleaming mithril thigh plates, cyan-gold knee guards!
        p = remap_cell(pants[y0:y0 + CH, x0:x0 + CW], greave_map)
        ys, xs = np.nonzero(p[..., 3])
        if len(xs):
            py0, py1 = int(ys.min()), int(ys.max())
            knee_y = py0 + max(2, (py1 - py0) // 2)
            for y, x in zip(ys, xs):
                col = tuple(p[y, x, :3])
                if col == INK:
                    continue
                if y == knee_y and col in (PAL["S"], PAL["H"]):
                    p[y, x, :3] = PAL["Q"] if col == PAL["H"] else PAL["C"]
                elif y == knee_y - 1 and col == PAL["H"]:
                    p[y, x, :3] = PAL["G"]
        out_g[y0:y0 + CH, x0:x0 + CW] = p

        # craft_boots: mithril sabatons with luminous cyan energy cuffs & radiant gold toe-caps!
        b = remap_cell(boots[y0:y0 + CH, x0:x0 + CW], boot_map)
        ys, xs = np.nonzero(b[..., 3])
        if len(xs):
            by0, by1 = int(ys.min()), int(ys.max())
            for y, x in zip(ys, xs):
                col = tuple(b[y, x, :3])
                if col == INK:
                    continue
                if y == by0:
                    b[y, x, :3] = PAL["C"] if col in (PAL["L"], PAL["H"], PAL["W"]) else PAL["c"]
                elif y >= by1 - 2 and x + 1 < CW and tuple(b[y, x + 1, :3]) == INK:
                    b[y, x, :3] = PAL["G"]
        out_b[y0:y0 + CH, x0:x0 + CW] = b

    return {"bottom/craft_greaves.png": out_g, "shoes/craft_boots.png": out_b}


# ---- 4. ALL 5 SCULPTED ANIME CRAFT WEAPONS + MULTI-BAND CYAN AETHER SMEARS -----------------------------------
def build_grid_tmpl(grid, u0, v0):
    """ASCII grid -> 2D RGB tuple array with automatic 1px #150d1b ink outline padded by 1px all around."""
    gh, gw = len(grid), len(grid[0])
    th, tw = gh + 2, gw + 2
    t = [[None] * tw for _ in range(th)]
    for j, row in enumerate(grid):
        for i, ch in enumerate(row):
            if ch != ".":
                t[j + 1][i + 1] = PAL[ch]
    filled = [[c is not None for c in row] for row in t]
    for y in range(th):
        for x in range(tw):
            if filled[y][x]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < tw and 0 <= ny < th and filled[ny][nx]:
                    t[y][x] = INK
                    break
    return t, u0 + 1, v0 + 1


def stamp_rotated(cell, tmpl, u0, v0, hand, angle_deg):
    th_rad = math.radians(angle_deg)
    ca, sa = math.cos(th_rad), math.sin(th_rad)
    hx, hy = hand[0] + 0.5, hand[1] + 0.5
    h, w = cell.shape[:2]
    th, tw = len(tmpl), len(tmpl[0])
    for y in range(h):
        for x in range(w):
            dx, dy = x + 0.5 - hx, y + 0.5 - hy
            u = dx * ca + dy * sa
            v = -dx * sa + dy * ca
            c = math.floor(u + u0)
            r = math.floor(v + v0)
            if 0 <= c < tw and 0 <= r < th:
                px = tmpl[r][c]
                if px is not None:
                    cell[y, x] = (*px, 255)


CYAN_SMEAR_RAMP = [(1.5, "q"), (3.0, "c"), (5.2, "C"), (7.8, "Q"), (10.4, "E")]


def draw_cyan_smear(cell, hand, p, sparks=True):
    h, w = cell.shape[:2]
    cx, cy = hand[0] + 0.5 + p["c"][0], hand[1] + 0.5 + p["c"][1]
    a0, a1 = p["a0"], p["a1"]
    mask = np.zeros((h, w), bool)
    dist = np.zeros((h, w), float)
    prog = np.zeros((h, w), float)
    for y in range(h):
        for x in range(w):
            dx, dy = x + 0.5 - cx, y + 0.5 - cy
            r = math.hypot(dx, dy)
            a = math.degrees(math.atan2(dy, dx))
            while a < a0:
                a += 360
            while a > a0 + 360:
                a -= 360
            if a > a1:
                continue
            s = (a - a0) / (a1 - a0)
            width = p["wmax"] * (s ** 0.78)
            if width < 0.8:
                continue
            r_in = p["r_out"] - width
            if r_in <= r <= p["r_out"]:
                mask[y, x] = True
                dist[y, x] = r - r_in
                prog[y, x] = s
    for y in range(h):
        for x in range(w):
            if mask[y, x]:
                d = dist[y, x]
                if prog[y, x] > 0.72 and d > 4.0:
                    col = "W"
                else:
                    col = "W"
                    for lim, ch in CYAN_SMEAR_RAMP:
                        if d < lim:
                            col = ch
                            break
                cell[y, x] = (*PAL[col], 255)
    for y in range(h):
        for x in range(w):
            if mask[y, x]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and mask[ny, nx]:
                    cell[y, x] = (*INK, 255)
                    break
    if sparks:
        for s_sp, r_off in ((0.26, 2.3), (0.50, -2.3), (0.78, 2.5)):
            ang = math.radians(a0 + (a1 - a0) * s_sp)
            rad = p["r_out"] + r_off
            sx = int(round(cx + math.cos(ang) * rad))
            sy = int(round(cy + math.sin(ang) * rad))
            if 1 <= sx < w - 1 and 1 <= sy < h - 1 and cell[sy, sx, 3] == 0:
                cell[sy, sx] = (*PAL["W"], 255)
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    if cell[sy + dy, sx + dx, 3] == 0:
                        cell[sy + dy, sx + dx] = (*PAL["C"], 255)


# 4a) Astral Mithril Great-Hammer (28x13 inner -> 30x15 outlined, grip at u0=3, v0=6)
CRAFT_HAMMER_GRID = [
    "................cCWWWWL.....",
    "...............cGHHHHHLD....",
    "..............YGggLLCCSD....",
    "...............gGLLSSSDN....",
    "...............GSLCCQSDN....",
    ".G............YGgCQEWGCY....",
    "YGNDGNNDGNNDGNGggCEWWCQYG...",
    "ggNDgNNDgNNDgNGggCQEWGCY....",
    ".b............gGSLCCQSDN....",
    "...............gGLLSSSDN....",
    "..............bGggSSCCDN....",
    "...............cGLLLLSDN....",
    "................qCDDDDN.....",
]

# 4b) Starlight Anime Excalibur Greatsword (29x11 inner -> 31x13 outlined, grip at u0=4, v0=5)
CRAFT_SWORD_GRID = [
    "......Y......................",
    "......YG.....................",
    ".......YG....................",
    ".......gGGHHHHHHHHHHHHHHWW...",
    ".Y....gGQQQQQQQQQQQQQQQQQWW..",
    "YGDNDgGQEWCCCCCCCCCCCCCCCWWW.",
    "gGDNDgGQEEWWWWWWWWWWWWWWWWW..",
    ".g....gGLLLLLLLLLLLLLLLLHH...",
    ".......gGGDDDDDDDDDDDDSS.....",
    ".......bg....................",
    "......bg.....................",
]

# 4c) Astral Crescent Wing-Staff (29x13 inner -> 31x15 outlined, grip at u0=6, v0=6)
CRAFT_STAFF_GRID = [
    "....................YGG......",
    "...................YGg..C....",
    "..................gG...QWQ...",
    ".................gG...QEQC...",
    "................YG..gGCECc...",
    ".C..............GggGg.cCc....",
    "CGNDGNNDGNNDGNNDGNGgC..C..W..",
    "cgNDgNNDgNNDgNNDgNGg..cCc.Q..",
    ".c..............GggGg.CECc...",
    "................YG..gGQEQC...",
    ".................gG...QWQ....",
    "..................gG...C.....",
    "...................bg........",
]

# 4d) Phantom Wing-Edge Energy Dagger (18x9 inner -> 20x11 outlined, grip at u0=3, v0=4)
CRAFT_DAGGER_GRID = [
    ".....Y............",
    ".....YG...........",
    ".....gGHHHHHHHHW..",
    ".G..gGQCCCCCCCCWW.",
    "YGDgGQEEWWWWWWWWW.",
    "gGDgGLLLLLLLLLHH..",
    ".g..gGDDDDDDSS....",
    ".....bg...........",
    ".....b............",
]

SMEAR_BIG = {
    ("attack", 2): dict(c=(1.0, -1.0), r_out=25.0, a0=166, a1=364, wmax=13.5),
    ("attack", 3): dict(c=(0.0, 0.0), r_out=25.5, a0=-92, a1=32, wmax=12.5),
}
SMEAR_STAFF = {
    ("attack", 2): dict(c=(1.0, -1.0), r_out=23.5, a0=172, a1=360, wmax=11.0),
    ("attack", 3): dict(c=(0.0, 0.0), r_out=24.0, a0=-88, a1=28, wmax=10.5),
}
SMEAR_DAGGER = {
    ("attack", 2): dict(c=(2.0, -1.0), r_out=17.5, a0=182, a1=358, wmax=8.5),
    ("attack", 3): dict(c=(1.0, 0.0), r_out=18.0, a0=-80, a1=25, wmax=8.0),
}


def build_rotated_weapon(ref_name, grid, u0, v0, smear_cfg, extra_fn=None):
    ref_m = load(f"parts/weapon/{ref_name}.png")
    ref_b = load(f"parts/weapon/{ref_name}.back.png")
    out_m = np.zeros((SH, SW, 4), np.uint8)
    out_b = np.zeros((SH, SW, 4), np.uint8)
    tmpl, tu0, tv0 = build_grid_tmpl(grid, u0, v0)

    for act, i, y0, x0 in for_each_frame():
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))
        main_n = int((ref_m[sl][..., 3] > 0).sum())
        back_n = int((ref_b[sl][..., 3] > 0).sum())
        if main_n == 0 and back_n == 0:
            continue
        an = spec["anchors"][act][i]
        hand, ang = an["hand"], an["weaponAngle"]
        cm = np.zeros((CH, CW, 4), np.uint8)
        cb = np.zeros((CH, CW, 4), np.uint8)
        # Attack slash smears removed (runtime VFX handles attack effects).
        body_target = cm if main_n > 0 else cb
        stamp_rotated(body_target, tmpl, tu0, tv0, hand, ang)
        if extra_fn:
            extra_fn(act, i, cm, cb, hand, ang)
        out_m[sl] = cm
        out_b[sl] = cb
    return out_m, out_b


def staff_cast_aura(act, i, cm, cb, hand, ang):
    """Add radiant cyan-white starlight halo sparkles around the staff crystal orb during cast[1..3]."""
    if act != "cast" or i not in (1, 2, 3):
        return
    th = math.radians(ang)
    tx = int(round(hand[0] + math.cos(th) * 19.0))
    ty = int(round(hand[1] + math.sin(th) * 19.0))
    r_ring = 5 if i == 2 else 4
    for a_deg in range(0, 360, 45):
        a = math.radians(a_deg + i * 18)
        sx = int(round(tx + math.cos(a) * r_ring))
        sy = int(round(ty + math.sin(a) * r_ring))
        if 1 <= sx < CW - 1 and 1 <= sy < CH - 1 and cm[sy, sx, 3] == 0:
            cm[sy, sx] = (*PAL["W" if a_deg % 90 == 0 else "C"], 255)


def dagger_thrust_flash(act, i, cm, cb, hand, ang):
    """Add razor-sharp anime cyan energy pierce streak extending ahead of the dagger on thrust[2..3]."""
    if act != "thrust" or i not in (2, 3):
        return
    hx, hy = hand[0], hand[1]
    length = 22 if i == 2 else 18
    for dx in range(10, length):
        x = hx + dx
        if not (1 <= x < CW - 1):
            continue
        col_mid = PAL["W"] if dx > length - 6 else PAL["E"]
        col_edge = PAL["C"] if dx > length - 10 else PAL["c"]
        if 1 <= hy < CH - 1:
            cm[hy, x] = (*col_mid, 255)
        if dx < length - 2:
            if 1 <= hy - 1 < CH - 1 and cm[hy - 1, x, 3] == 0:
                cm[hy - 1, x] = (*col_edge, 255)
            if 1 <= hy + 1 < CH - 1 and cm[hy + 1, x, 3] == 0:
                cm[hy + 1, x] = (*col_edge, 255)


def build_craft_bow():
    """Sculpted Astral-Mithril Winged Recurve Bow: mithril limbs, golden wingtips, cyan energy string & arrow!"""
    bm = load("parts/weapon/bow.png")
    bb = load("parts/weapon/bow.back.png")
    limb_map = {
        "#2e1318": PAL["N"],
        "#3e1a1c": PAL["D"],
        "#643422": PAL["S"],
        "#8c5430": PAL["L"],
        "#b88248": PAL["H"],
        "#e0b874": PAL["W"],
        "#70280c": PAL["g"],
        "#b05c10": PAL["G"],
        "#dc9820": PAL["Y"],
        "#f4cc50": PAL["Y"],
    }
    string_map = {
        "#e0b874": PAL["Q"],
        "#b88248": PAL["C"],
        "#8c5430": PAL["C"],
        "#643422": PAL["c"],
        "#3e1a1c": PAL["c"],
        "#70280c": PAL["c"],
        "#b05c10": PAL["C"],
        "#dc9820": PAL["E"],
    }
    out_m = np.zeros((SH, SW, 4), np.uint8)
    out_b = np.zeros((SH, SW, 4), np.uint8)

    def shift_cell(src, dx, dy):
        out = np.zeros_like(src)
        ys, xs = np.nonzero(src[..., 3])
        nx, ny = xs + dx, ys + dy
        ok = (nx >= 0) & (nx < CW) & (ny >= 0) & (ny < CH)
        out[ny[ok], nx[ok]] = src[ys[ok], xs[ok]]
        return out

    # Replace vendor bow's smear frames (attack[2..3]) with clean bow frames shifted to the same hand anchor.
    atk_row = spec["actions"]["attack"]["row"] * CH
    bow_clean_src = {
        ("attack", 2): ((slice(atk_row, atk_row + CH), slice(5 * CW, 6 * CW)), 5, -3),
        ("attack", 3): ((slice(atk_row, atk_row + CH), slice(4 * CW, 5 * CW)), 0, 1),
    }

    for act, i, y0, x0 in for_each_frame():
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))
        if (act, i) in bow_clean_src:
            src_sl, dx, dy = bow_clean_src[(act, i)]
            src_m = shift_cell(bm[src_sl], dx, dy)
            src_b = shift_cell(bb[src_sl], dx, dy)
        else:
            src_m, src_b = bm[sl], bb[sl]
        cm = remap_cell(src_m, limb_map)
        cb = remap_cell(src_b, string_map)

        # Add luminous cyan energy accent on the gold recurve tips & grip
        ys, xs = np.nonzero(cm[..., 3])
        if len(xs):
            # Brighten limb tips (top-most & bottom-most non-ink pixels) with cyan-gold wing-spurs
            ymin_i = int(ys.min())
            ymax_i = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cm[y, x, :3]) == PAL["Y"] and (y <= ymin_i + 2 or y >= ymax_i - 2):
                    for ox, oy in ((1, -1) if y <= ymin_i + 2 else (-1, 1),):
                        nx, ny = x + ox, y + oy
                        if 1 <= nx < CW - 1 and 1 <= ny < CH - 1 and cm[ny, nx, 3] == 0:
                            cm[ny, nx] = (*PAL["C"], 255)
                            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                                if cm[ny + dy, nx + dx, 3] == 0:
                                    cm[ny + dy, nx + dx] = (*INK, 255)

        # On shoot[1..3]: draw a crisp luminous cyan anime energy arrow nocked & blazing forward!
        if act == "shoot" and i in (1, 2, 3):
            hand = spec["anchors"][act][i]["hand"]
            ay = hand[1] - 1
            ax0 = hand[0] - (8 if i == 2 else 6)
            ax1 = hand[0] + (12 if i >= 2 else 9)
            for ax in range(max(1, ax0), min(CW - 2, ax1 + 1)):
                cm[ay, ax] = (*PAL["E" if ax >= ax1 - 3 else "C"], 255)
            # Glowing arrowhead flare
            if 2 <= ax1 < CW - 2 and 2 <= ay < CH - 2:
                cm[ay, ax1] = (*PAL["W"], 255)
                cm[ay - 1, ax1 - 1] = (*PAL["Q"], 255)
                cm[ay + 1, ax1 - 1] = (*PAL["Q"], 255)
                if i == 2:
                    cm[ay - 2, ax1 - 2] = (*PAL["C"], 255)
                    cm[ay + 2, ax1 - 2] = (*PAL["C"], 255)

        out_m[sl] = cm
        out_b[sl] = cb
    return out_m, out_b


def make_weapons():
    out = {}
    out["weapon/craft_hammer.png"], out["weapon/craft_hammer.back.png"] = build_rotated_weapon(
        "sword", CRAFT_HAMMER_GRID, 3, 6, SMEAR_BIG
    )
    out["weapon/craft_sword.png"], out["weapon/craft_sword.back.png"] = build_rotated_weapon(
        "sword", CRAFT_SWORD_GRID, 4, 5, SMEAR_BIG
    )
    out["weapon/craft_staff.png"], out["weapon/craft_staff.back.png"] = build_rotated_weapon(
        "staff", CRAFT_STAFF_GRID, 6, 6, SMEAR_STAFF, extra_fn=staff_cast_aura
    )
    out["weapon/craft_dagger.png"], out["weapon/craft_dagger.back.png"] = build_rotated_weapon(
        "dagger", CRAFT_DAGGER_GRID, 3, 4, SMEAR_DAGGER
    )
    out["weapon/craft_bow.png"], out["weapon/craft_bow.back.png"] = build_craft_bow()
    return out


def build(dest):
    parts = {}
    for f in (make_helm, make_armor, make_legs_and_boots, make_weapons):
        parts.update(f())
    for rel, a in parts.items():
        p = dest / "parts" / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        if a.shape != (SH, SW, 4):
            raise SystemExit(f"{rel}: bad sheet size {a.shape}")
        if not (a[..., 3] > 0).any() and not (rel.startswith("weapon/") and rel.endswith(".back.png")):
            raise SystemExit(f"{rel}: empty sheet")
        Image.fromarray(a, "RGBA").save(p, optimize=True)
    print(f"wrote {len(parts)} craft sheets under {dest.relative_to(ROOT) if dest.is_relative_to(ROOT) else dest}/parts")
    return parts


# ---- preview -------------------------------------------------------------------------------------------------
LOOKS = {
    "paladin": {"skin": "light", "hair": "blonde", "cloth": "blue", "leather": "white", "eye": "blue"},
    "berserker": {"skin": "tan", "hair": "red", "cloth": "yellow", "leather": "brown", "eye": "red"},
    "sorcerer": {"skin": "light", "hair": "silver", "cloth": "purple", "leather": "brown", "eye": "violet"},
    "archer": {"skin": "light", "hair": "brown", "cloth": "green", "leather": "brown", "eye": "brown"},
    "assassin": {"skin": "tan", "hair": "black", "cloth": "black", "leather": "black", "eye": "green"},
}
HAIR = {"paladin": "short", "berserker": "spiky", "sorcerer": "long", "archer": "short", "assassin": "ponytail"}
WEAPON = {"paladin": "hammer", "berserker": "sword", "sorcerer": "staff", "archer": "bow", "assassin": "dagger"}


def bake(parts, colors, dest):
    img = Image.new("RGBA", (SW, SH))
    for L in spec["layers"]:
        slot, layer = L["slot"], L["layer"]
        part = parts.get(slot)
        if not part:
            continue
        if slot == "hair" and layer == "main" and parts.get("hat") in ("helmet", "wizard", "craft_helm", "paladin_helm"):
            layer = "under"
        if part.startswith("craft_") or part.startswith("paladin_"):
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
    out_dir = ROOT / "output" / "craft-gear"
    out_dir.mkdir(parents=True, exist_ok=True)
    picks = [("idle", 0), ("walk", 2), ("attack", 2), ("attack", 3), ("cast", 2), ("thrust", 2), ("shoot", 2)]
    Z, BG, gap = 4, (52, 50, 64, 255), 6
    rows = []
    for cls, colors in LOOKS.items():
        p = {
            "hair": HAIR[cls], "face": "anime", "body": "base",
            "hat": "craft_helm", "top": "craft_armor", "bottom": "craft_greaves",
            "shoes": "craft_boots", "weapon": "craft_" + WEAPON[cls],
        }
        sheet = bake(p, colors, dest)
        row = []
        for act, i in picks:
            a = spec["actions"][act]
            cell = Image.new("RGBA", (CW, CH), BG)
            cell.alpha_composite(sheet.crop((i * CW, a["row"] * CH, (i + 1) * CW, (a["row"] + 1) * CH)))
            row.append(cell.resize((CW * Z, CH * Z), Image.NEAREST))
        rows.append(row)
    W = len(picks) * (CW * Z + gap) - gap
    H = len(rows) * (CH * Z + gap) - gap
    canvas = Image.new("RGBA", (W, H), (20, 20, 20, 255))
    for r, row in enumerate(rows):
        for c, t in enumerate(row):
            canvas.paste(t, (c * (CW * Z + gap), r * (CH * Z + gap)))
    canvas.save(out_dir / "compare.png")
    print(f"wrote {(out_dir / 'compare.png').relative_to(ROOT)}  (rows: paladin/berserker/sorcerer/archer/assassin craft)")


if __name__ == "__main__":
    dest = Path(sys.argv[sys.argv.index("--out") + 1]).resolve() if "--out" in sys.argv else PACK
    build(dest)
    if "--preview" in sys.argv:
        preview(dest)
