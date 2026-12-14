#!/usr/bin/env python3
"""Generate all 55 humble/plain novice starter HeroLoom sheets (2026-12-04).

使用者:「初始裝備要用另一套，這套要看起來最樸素簡單，而且也要依據各職業做出對應的輪廓」。
Each playable class gets its own ultra-humble Lv.1 beginner silhouette — zero gold trim, zero glowing gems,
zero halos/wings/horns/spiked pauldrons/flaming blades/dramatic capes — using plain undyed linen, worn brown
leather, natural wood, and dull forged iron, while still remaining 100% class-readable at 1x scale:

  - Paladin   (見習護衛): plain dull-iron kettle cap, simple linen tabard over iron chestplate, small plain
                          wooden round buckler w/ iron rim, plain pants & worn boots, plain wooden-handled iron mallet
  - Archer    (見習獵人): simple snug cloth hunter cap (no feather), plain cloth hunting tunic w/ narrow leather
                          belt, small plain brown quiver w/ 2 arrows, plain pants & low boots, plain wooden shortbow
  - Sorcerer  (見習學徒): modest small pointed cloth apprentice hat (no stars/gold), plain hemp-belted cloth robe,
                          plain cloth shoes, simple gnarled wooden branch staff
  - Priest    (見習修道士): humble plain linen acolyte head-cloth & short back veil (NO halo/crown), plain cream
                          linen habit w/ simple hemp cord & tiny wooden cross, cloth sandals, plain wooden cross-staff
  - Berserker (見習蠻兵): simple knotted rough cloth/leather headband (NO horns), sleeveless rough hide vest
                          showing bare arms w/ simple rope belt, rough trousers & worn boots, plain dull-iron broadsword
  - Assassin  (見習密探): plain dark cloth lower-face mask & cloth headband (NO steel plate), plain dark cloth
                          tunic w/ simple leather belt, short understated dark-grey neck-wrap, plain dark pants &
                          cloth sandals, plain short dull-iron knife

Vendor PNGs and ornate class sets (paladin_*, archer_*, sorc_*, priest_*, berserk_*, assn_*) are NEVER modified.

Usage:  python pipeline/scripts/heroloom/make_novice_starter.py [--out DIR] [--preview]
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import starter_templates as T  # noqa: E402
import make_starter_classes as MS  # noqa: E402

ROOT = HERE.parents[2]
PACK = ROOT / "assets" / "heroloom"
spec = T.spec
CW, CH = T.CW, T.CH
SW, SH = CW * spec["columns"], CH * len(spec["actions"])
INK = T.INK
PAL = T.PAL

SANDALS_REF = MS.load_pack("parts/shoes/sandals.png")
BUCKLER_REF = MS.load_pack("parts/shield/buckler.png")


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


def make_head_cell(grid, dx_from_head, dy_from_head, outline=True):
    cell = np.zeros((CH, CW, 4), np.uint8)
    stamp_grid(cell, grid, MS.HX0 + dx_from_head, MS.HY0 + dy_from_head, outline=outline)
    return cell


def make_torso_cell(grid, dx_from_armor, dy_from_armor, outline=True):
    cell = np.zeros((CH, CW, 4), np.uint8)
    stamp_grid(cell, grid, MS.AX0 + dx_from_armor, MS.AY0 + dy_from_armor, outline=outline)
    return cell


# Common humble steel/wood smear ramps (plain understated white-silver / warm-ivory, zero neon!)
SMEAR_IRON = [(1.5, "J"), (3.2, "i"), (5.8, "I"), (8.5, "H")]
SMEAR_WOOD = [(1.5, "j"), (3.2, "X"), (5.8, "O"), (8.5, "Z")]
SMEAR_LIGHT = [(1.5, "i"), (3.2, "I"), (5.6, "H")]


# ==============================================================================================================
# 1. PALADIN NOVICE (見習護衛 — 10 sheets)
# ==============================================================================================================
# Simple rounded dull-iron kettle/pot cap (coversHair: true; hugs skull cleanly, NO wings, NO plume, NO gold!)
# Head bbox on idle[0]: (19, 25)..(31, 37) [13x13]. Origin: head + (-2, -3) = (17, 22)
NOVICE_PALADIN_HELM_MAIN = [
    "....iIIIIIi....",  # ry=-3 (y=22) humble rounded dull-iron dome
    "..JiIIHHHIIiJ..",  # ry=-2 (y=23) soft matte highlight (no gleaming mirror crown)
    ".JiiIIIIIiiiJ..",  # ry=-1 (y=24)
    ".JiiiIIIIiiiJ..",  # ry=0  (y=25) hugs skull snugly
    "JiiiIIIIiiiiJJ.",  # ry=1  (y=26)
    "JJiJJJJJJJJiJJ.",  # ry=2  (y=27) simple riveted iron kettle brim right above brow
    ".JiiJJJJJJiiJ..",  # ry=3  (y=28) open face: eyes at y=30..34 100% open!
    ".JiiJ..........",  # ry=4  (y=29) short modest iron cheek/ear guard
    "..JiJ..........",  # ry=5  (y=30)
]
NOVICE_PALADIN_HELM_BACK = [
    ".JJiJ..",  # ry=2 (y=27) simple rear iron neck rim
    "JJiiJ..",  # ry=3 (y=28)
    "JiiJ...",  # ry=4 (y=29)
    ".JJ....",  # ry=5 (y=30)
]

# Simple linen tabard over dull-iron chestplate & plain brown belt (NO cape, NO pauldrons, NO gold!)
# Origin: armor + (-1, -1)
NOVICE_PALADIN_ARMOR_MAIN = [
    ".....iIIIIi.....",  # dy=-1  simple iron collar rim
    "....#iIIHHi#....",  # dy=0   plain dull-iron chestplate upper
    "...#J23II32J#...",  # dy=1   humble muted cloth surcoat over iron
    "...#J12ii21J#...",  # dy=2   simple stitched cloth chest (zero gold cross!)
    "...#J123210J#...",  # dy=3
    "....#122210#....",  # dy=4
    "....BBtTTtBB....",  # dy=5   plain worn brown leather belt + iron buckle
    "....UUBiiBUU....",  # dy=6
    "...#12322321#...",  # dy=7   plain cloth tabard skirt
    "...#01211210#...",  # dy=8
    "...#01100110#...",  # dy=9
]

# Small compact plain wooden round buckler w/ dull-iron rim & center rivet (12x12)
NOVICE_PALADIN_SHIELD = [
    "...iIIIIi...",
    "..JiTTtBBiJ.",
    ".iTTTttBBBi.",
    "iTTTttIttBBi",
    "iTTttIHIttBi",
    "iTTtIIIIIttB",
    "iTtttIHIttBi",
    "iTttttIttBBi",
    ".iTtBBBUUBi.",
    "..JiBBBUUiJ.",
    "...iJJJJi...",
]

# Plain blunt iron mallet on a simple wooden handle (22x11 inner, grip u0=4, v0=5)
NOVICE_PALADIN_HAMMER_GRID = [
    "..............JIIIIJ..",
    "..............iIHHHi..",
    "..............iIIIIi..",
    "..............iIIIIi..",
    ".U............JiiiiJ..",
    "UBtBTtBTtBTtBTJiiiiJ..",
    "UUBBUBBUBBUBBUJiiiiJ..",
    ".U............JiiiiJ..",
    "..............iIIIIi..",
    "..............iIiiJi..",
    "..............JJJJJJ..",
]


def make_novice_paladin():
    helm_m = MS.head_tracked_sheet(make_head_cell(NOVICE_PALADIN_HELM_MAIN, -2, -3))
    helm_b = MS.head_tracked_sheet(make_head_cell(NOVICE_PALADIN_HELM_BACK, -3, 2))
    arm_m = MS.torso_tracked_sheet(make_torso_cell(NOVICE_PALADIN_ARMOR_MAIN, -1, -1))

    arm_f = np.zeros((SH, SW, 4), np.uint8)
    arm_b = np.zeros((SH, SW, 4), np.uint8)
    shield = np.zeros((SH, SW, 4), np.uint8)
    legs = np.zeros((SH, SW, 4), np.uint8)
    boots = np.zeros((SH, SW, 4), np.uint8)

    gh, gw = len(NOVICE_PALADIN_SHIELD), len(NOVICE_PALADIN_SHIELD[0])
    # Plain dull-leather boot remap (no metal sabatons)
    boot_map = {
        "#2e1318": PAL["U"], "#3e1a1c": PAL["U"], "#643422": PAL["B"],
        "#8c5430": PAL["t"], "#b88248": PAL["T"], "#e0b874": PAL["T"],
    }
    for act, i, y0, x0 in MS.for_each_frame():
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))
        # Plain cloth tunic sleeves + tiny dull-iron wrist cuff (zero big pauldrons!)
        cf = MS.TUNIC_FRONT_REF[sl].copy()
        ys, xs = np.nonzero(cf[..., 3])
        if len(xs):
            ymx = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cf[y, x, :3]) != INK and y >= ymx - 1:
                    cf[y, x, :3] = PAL["i"]
        arm_f[sl] = cf

        cb = MS.TUNIC_BACK_REF[sl].copy()
        ys, xs = np.nonzero(cb[..., 3])
        if len(xs):
            ymx = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cb[y, x, :3]) != INK and y >= ymx - 1:
                    cb[y, x, :3] = PAL["J"]
        arm_b[sl] = cb

        # Compact wooden round buckler centered on buckler.png
        b = BUCKLER_REF[sl][..., 3]
        by, bx = np.nonzero(b)
        if len(bx):
            cx = int(round((bx.min() + bx.max()) / 2))
            cy = int(round((by.min() + by.max()) / 2))
            sc = np.zeros((CH, CW, 4), np.uint8)
            stamp_grid(sc, NOVICE_PALADIN_SHIELD, cx - gw // 2 + 1, cy - gh // 2, outline=True)
            shield[sl] = sc

        # Plain muted trousers (slightly darker cloth ramp, zero knee ornaments)
        lg = MS.PANTS_REF[sl].copy()
        legs[sl] = lg

        # Plain worn brown leather boots
        boots[sl] = MS.remap_cell(MS.BOOTS_REF[sl], boot_map)

    hm_m, hm_b = MS.build_rotated_weapon(
        "sword", NOVICE_PALADIN_HAMMER_GRID, 4, 5, MS.SMEAR_BIG, SMEAR_IRON, "H"
    )

    return {
        "hat/novice_paladin_helm.png": helm_m,
        "hat/novice_paladin_helm.back.png": helm_b,
        "top/novice_paladin_armor.png": arm_m,
        "top/novice_paladin_armor.front.png": arm_f,
        "top/novice_paladin_armor.back.png": arm_b,
        "shield/novice_paladin_shield.png": shield,
        "bottom/novice_paladin_legs.png": legs,
        "shoes/novice_paladin_boots.png": boots,
        "weapon/novice_paladin_hammer.png": hm_m,
        "weapon/novice_paladin_hammer.back.png": hm_b,
    }


# ==============================================================================================================
# 2. ARCHER NOVICE (見習獵人 — 10 sheets)
# ==============================================================================================================
# Simple snug plain cloth hunter's cap (coversHair: true; NO falcon feather, NO gold clasp!)
# Origin: head + (-4, -3) = (15, 22)
NOVICE_ARCHER_HOOD_MAIN = [
    "......23332......",  # ry=-3 (y=22) modest flat hunter cap crown
    "...123444321.....",  # ry=-2 (y=23)
    ".012333322110....",  # ry=-1 (y=24) soft tapered rear fold (no fancy dramatic tail)
    "0122222221100....",  # ry=0  (y=25) hugs skull snugly
    ".011122211001....",  # ry=1  (y=26)
    "....0111110122...",  # ry=2  (y=27) simple short cloth brim
    ".....000011221...",  # ry=3  (y=28) sits neatly above bangs & eyes
    ".......000000....",  # ry=4  (y=29)
]
NOVICE_ARCHER_HOOD_BACK = [
    "..0110...",  # ry=1 (y=26) subtle back cloth hem
    ".00100...",  # ry=2 (y=27)
    "..000....",  # ry=3 (y=28)
]

# Compact humble leather quiver w/ 2 plain wooden arrows (NO brass bands, modest tan feathers)
# Origin: armor + (-6, -4)
NOVICE_ARCHER_QUIVER = [
    ".O.O....",  # dy=-4  two simple plain-fletched arrow tips
    "OX.OX...",  # dy=-3
    ".tB.tB..",  # dy=-2  wooden arrow shafts
    "..BBtB..",  # dy=-1  simple stitched leather rim (no gold!)
    "..tBBU..",  # dy=0
    "...tBU..",  # dy=1
    "...BBU..",  # dy=2
    "....BU..",  # dy=3
    "....UU..",  # dy=4
]

# Simple plain cloth hunting tunic w/ narrow leather chest strap & belt (NO pauldron, NO cape, NO gold!)
NOVICE_ARCHER_VEST_MAIN = [
    ".....BttttB.....",  # dy=-1  plain cloth/leather collar
    "....#123321#....",  # dy=0   plain muted cloth shirt
    "...#123tB210#...",  # dy=1   simple narrow leather quiver strap
    "...#122Bt110#...",  # dy=2
    "...#0122t100#...",  # dy=3
    "....#012100#....",  # dy=4
    "....BBttttBB....",  # dy=5   plain brown leather waist belt
    "....UUBBBBUU....",  # dy=6
    "...#12211221#...",  # dy=7   plain straight tunic hem (no leaf-cut tails!)
    "...#01100110#...",  # dy=8
]


def make_novice_archer():
    hood_m = MS.head_tracked_sheet(make_head_cell(NOVICE_ARCHER_HOOD_MAIN, -4, -3))
    hood_b = MS.head_tracked_sheet(make_head_cell(NOVICE_ARCHER_HOOD_BACK, -5, 1))
    quiver = MS.torso_tracked_sheet(make_torso_cell(NOVICE_ARCHER_QUIVER, -6, -4))
    vest_m = MS.torso_tracked_sheet(make_torso_cell(NOVICE_ARCHER_VEST_MAIN, -1, -1))

    vest_f = np.zeros((SH, SW, 4), np.uint8)
    vest_b = np.zeros((SH, SW, 4), np.uint8)
    legs = np.zeros((SH, SW, 4), np.uint8)
    boots = np.zeros((SH, SW, 4), np.uint8)

    boot_map = {
        "#2e1318": PAL["U"], "#3e1a1c": PAL["U"], "#643422": PAL["B"],
        "#8c5430": PAL["t"], "#b88248": PAL["T"], "#e0b874": PAL["T"],
    }
    for act, i, y0, x0 in MS.for_each_frame():
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))
        # Plain cloth sleeves (NO leather shoulder pauldron!)
        vest_f[sl] = MS.TUNIC_FRONT_REF[sl].copy()
        vest_b[sl] = MS.TUNIC_BACK_REF[sl].copy()
        legs[sl] = MS.PANTS_REF[sl].copy()
        boots[sl] = MS.remap_cell(MS.BOOTS_REF[sl], boot_map)

    # Plain simple wooden shortbow (natural brown wood + hemp string, simple wooden arrow on shoot[1..3])
    bm = MS.load_pack("parts/weapon/bow.png")
    bb = MS.load_pack("parts/weapon/bow.back.png")
    bow_wood = {
        "#3e1a1c": PAL["U"], "#643422": PAL["B"], "#8c5430": PAL["t"], "#b88248": PAL["T"], "#e0b874": PAL["T"],
        "#70280c": PAL["U"], "#b05c10": PAL["B"], "#dc9820": PAL["t"],
    }
    bow_str = {"#e0b874": PAL["O"], "#b88248": PAL["X"], "#3e1a1c": PAL["j"]}
    bow_m = np.zeros((SH, SW, 4), np.uint8)
    bow_b = np.zeros((SH, SW, 4), np.uint8)
    # Replace vendor bow's smear frames (attack[2..3]) with clean bow frames shifted to the same hand anchor.
    atk_row = spec["actions"]["attack"]["row"] * CH
    bow_clean_src = {
        ("attack", 2): ((slice(atk_row, atk_row + CH), slice(5 * CW, 6 * CW)), 5, -3),
        ("attack", 3): ((slice(atk_row, atk_row + CH), slice(4 * CW, 5 * CW)), 0, 1),
    }
    for act, i, y0, x0 in MS.for_each_frame():
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))
        if (act, i) in bow_clean_src:
            src_sl, dx, dy = bow_clean_src[(act, i)]
            src_m = MS.translate_cell(bm[src_sl], dx, dy)
            src_b = MS.translate_cell(bb[src_sl], dx, dy)
        else:
            src_m, src_b = bm[sl], bb[sl]
        cm = MS.remap_cell(src_m, bow_wood)
        cb = MS.remap_cell(src_b, bow_str)
        if act == "shoot" and i in (1, 2, 3):
            hand = spec["anchors"][act][i]["hand"]
            ay = hand[1] - 1
            ax0 = hand[0] - (7 if i == 2 else 5)
            ax1 = hand[0] + (10 if i >= 2 else 8)
            for ax in range(max(1, ax0), min(CW - 2, ax1 + 1)):
                cm[ay, ax] = (*PAL["O" if ax <= ax0 + 1 else ("I" if ax >= ax1 - 1 else "t")], 255)
        bow_m[sl] = cm
        bow_b[sl] = cb

    return {
        "hat/novice_archer_hood.png": hood_m,
        "hat/novice_archer_hood.back.png": hood_b,
        "back/novice_archer_quiver.png": quiver,
        "top/novice_archer_vest.png": vest_m,
        "top/novice_archer_vest.front.png": vest_f,
        "top/novice_archer_vest.back.png": vest_b,
        "bottom/novice_archer_legs.png": legs,
        "shoes/novice_archer_boots.png": boots,
        "weapon/novice_archer_bow.png": bow_m,
        "weapon/novice_archer_bow.back.png": bow_b,
    }


# ==============================================================================================================
# 3. SORCERER NOVICE (見習學徒 — 8 sheets)
# ==============================================================================================================
# Humble small pointed cloth apprentice hat (coversHair: true; modest cone, plain hemp cloth band, NO gold/stars!)
# Origin: head + (-5, -8) = (14, 17)
NOVICE_SORC_HAT_MAIN = [
    ".......232...........",  # ry=-8 (y=17) modest short apprentice cone tip (not giant sweeping archmage spire)
    "......12332..........",  # ry=-7 (y=18)
    ".....1234321.........",  # ry=-6 (y=19)
    ".....1233321.........",  # ry=-5 (y=20)
    "....12332210.........",  # ry=-4 (y=21)
    "....123322100........",  # ry=-3 (y=22)
    "...1233221100........",  # ry=-2 (y=23)
    "...1232211000........",  # ry=-1 (y=24)
    "...1222110000........",  # ry=0  (y=25)
    "...BttttttttB........",  # ry=1  (y=26) simple plain brown cloth hatband (NO gold, NO gem!)
    "..1233221100123......",  # ry=2  (y=27) modest narrow brim
    ".012332211001232.....",  # ry=3  (y=28)
    "..00112211000110.....",  # ry=4  (y=29) hugs forehead cleanly above bangs
]
NOVICE_SORC_HAT_BACK = [
    ".01110...",  # ry=2 (y=27) subtle rear brim behind long hair
    "001100...",  # ry=3 (y=28)
    ".0000....",  # ry=4 (y=29)
]

# Plain full-length cloth apprentice robe w/ simple hemp rope belt (NO gold collar, NO stars, NO cape!)
NOVICE_SORC_ROBE_MAIN = [
    ".....012210.....",  # dy=-1  simple cloth neckline
    "....#123321#....",  # dy=0   plain apprentice robe shoulders
    "...#12332210#...",  # dy=1
    "...#12322110#...",  # dy=2
    "...#01222100#...",  # dy=3
    "....#012100#....",  # dy=4
    "....XOOOOOOX....",  # dy=5   plain tied hemp rope waist cord!
    "...#122XO221#...",  # dy=6   simple dangling rope ends
    "...#122jX221#...",  # dy=7
    "..#0122222210#..",  # dy=8   plain cloth skirt
    "..#0122222210#..",  # dy=9
    "..#0121111210#..",  # dy=10
    ".#011211112110#.",  # dy=11
    ".#001111111100#.",  # dy=12  plain cloth hem (ZERO gold border!)
    "..#0000000000#..",  # dy=13
]

# Simple gnarled plain wooden apprentice branch staff (24x7 inner, grip u0=4, v0=3)
NOVICE_SORC_STAFF_GRID = [
    "..................tTT...",  # tiny natural wood fork at tip (NO crystal, NO gold ring!)
    ".................tB.tT..",
    "................tB...T..",
    "UBtBTtBTtBTtBTtBTB..tB..",
    "UUBBUBBUBBUBBUBBUBtBB...",
    "..................UU....",
    "........................",
]


def make_novice_sorcerer():
    hat_m = MS.head_tracked_sheet(make_head_cell(NOVICE_SORC_HAT_MAIN, -5, -8))
    hat_b = MS.head_tracked_sheet(make_head_cell(NOVICE_SORC_HAT_BACK, -6, 2))
    robe_m = MS.torso_tracked_sheet(make_torso_cell(NOVICE_SORC_ROBE_MAIN, -1, -1))

    robe_f = np.zeros((SH, SW, 4), np.uint8)
    robe_b = np.zeros((SH, SW, 4), np.uint8)
    boots = np.zeros((SH, SW, 4), np.uint8)

    shoe_map = {
        "#2e1318": PAL["K"], "#3e1a1c": PAL["J"], "#643422": PAL["i"],
        "#8c5430": PAL["i"], "#b88248": PAL["I"], "#e0b874": PAL["I"],
    }
    for act, i, y0, x0 in MS.for_each_frame():
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))
        # Plain cloth robe sleeves (zero gold trim, zero flared bell shoulder!)
        robe_f[sl] = MS.ROBE_FRONT_REF[sl].copy()
        robe_b[sl] = MS.ROBE_BACK_REF[sl].copy()
        boots[sl] = MS.remap_cell(MS.BOOTS_REF[sl], shoe_map)

    st_m, st_b = MS.build_rotated_weapon(
        "staff", NOVICE_SORC_STAFF_GRID, 4, 3, MS.SMEAR_STAFF, SMEAR_WOOD, "Z"
    )

    return {
        "hat/novice_sorc_hat.png": hat_m,
        "hat/novice_sorc_hat.back.png": hat_b,
        "top/novice_sorc_robe.png": robe_m,
        "top/novice_sorc_robe.front.png": robe_f,
        "top/novice_sorc_robe.back.png": robe_b,
        "shoes/novice_sorc_boots.png": boots,
        "weapon/novice_sorc_staff.png": st_m,
        "weapon/novice_sorc_staff.back.png": st_b,
    }


# ==============================================================================================================
# 4. PRIEST NOVICE (見習修道士 — 8 sheets)
# ==============================================================================================================
# Humble plain cream linen acolyte head-cloth / forehead wrap (coversHair: false; NO halo, NO tiara, NO jewels!)
# Origin: head + (-2, 1) = (17, 26)
NOVICE_PRIEST_VEIL_MAIN = [
    "...XOOZZOOX...",  # ry=1 (y=26) simple folded plain off-white linen headband
    "..XOZZZZZZOX..",  # ry=2 (y=27) hugs hairline cleanly
    "...jXOOOOXj...",  # ry=3 (y=28) completely plain — NO gold, NO gem, NO halo!
]
# Short modest plain linen back head-veil draping behind hair (NO gold hem!)
# Origin: head + (-6, 0) = (13, 25)
NOVICE_PRIEST_VEIL_BACK = [
    "....ZZOOX..",  # ry=0 (y=25)
    "...ZZZOOX..",  # ry=1 (y=26)
    "..ZZZZOOX..",  # ry=2 (y=27)
    "..ZZZOOX...",  # ry=3 (y=28)
    ".ZZZZOOX...",  # ry=4 (y=29)
    ".ZZZOOX....",  # ry=5 (y=30)
    ".ZZOOOX....",  # ry=6 (y=31)
    ".ZZOOX.....",  # ry=7 (y=32) modest shoulder-length humble acolyte veil
    "..OOXj.....",  # ry=8 (y=33)
]

# Plain off-white linen acolyte habit robe w/ brown hemp cord & tiny wooden chest cross (NO gold, NO blue, NO cape!)
NOVICE_PRIEST_ROBE_MAIN = [
    ".....XOOOOX.....",  # dy=-1  plain linen collar
    "....#ZZOOZZ#....",  # dy=0   plain undyed linen habit
    "...#ZZOOBOZZ#...",  # dy=1   tiny humble wooden-brown cross stitch
    "...#ZOOBtBOZ#...",  # dy=2
    "...#ZOOOBOOZ#...",  # dy=3
    "....#ZOOOOZ#....",  # dy=4
    "....BBttttBB....",  # dy=5   plain brown hemp rope belt
    "...#ZZOOBOZZ#...",  # dy=6
    "...#ZOOOBOOZ#...",  # dy=7
    "..#ZZOOOOOOZZ#..",  # dy=8   plain linen skirt
    "..#ZOOOOOOOOZ#..",  # dy=9
    "..#ZOOXOOXOOZ#..",  # dy=10
    ".#ZOOXOOOOXOOZ#.",  # dy=11
    ".#XOOXOOOOXOOX#.",  # dy=12  plain linen hem (ZERO gold trim!)
    "..#jjXXXXXXjj#..",  # dy=13
]

# Humble plain wooden cross-staff (24x11 inner, grip u0=4, v0=5)
NOVICE_PRIEST_STAFF_GRID = [
    ".................tT.....",
    ".................tB.....",
    ".................tB.....",
    ".................OB.....",
    "................tOBt....",
    "UBtBTtBTtBTtBTtBOtBTtTT.",  # simple tied wooden cross (zero gold, zero wings!)
    "UUBBUBBUBBUBBUBBUBBBtBB.",
    "................tOBt....",
    ".................OB.....",
    ".................tB.....",
    ".................BB.....",
]


def make_novice_priest():
    veil_m = MS.head_tracked_sheet(make_head_cell(NOVICE_PRIEST_VEIL_MAIN, -2, 1))
    veil_b = MS.head_tracked_sheet(make_head_cell(NOVICE_PRIEST_VEIL_BACK, -6, 0), wind_shift=True)
    robe_m = MS.torso_tracked_sheet(make_torso_cell(NOVICE_PRIEST_ROBE_MAIN, -1, -1))

    robe_f = np.zeros((SH, SW, 4), np.uint8)
    robe_b = np.zeros((SH, SW, 4), np.uint8)
    boots = np.zeros((SH, SW, 4), np.uint8)

    linen_sleeve_map = {
        "#1b244c": PAL["j"], "#222e5c": PAL["X"], "#34507c": PAL["O"],
        "#5478a0": PAL["Z"], "#88aac4": PAL["Z"], "#c8dfe4": PAL["Z"],
    }
    sandal_map = {
        "#2e1318": PAL["U"], "#3e1a1c": PAL["B"], "#643422": PAL["t"],
        "#8c5430": PAL["T"], "#b88248": PAL["O"], "#e0b874": PAL["Z"],
    }
    for act, i, y0, x0 in MS.for_each_frame():
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))
        robe_f[sl] = MS.remap_cell(MS.ROBE_FRONT_REF[sl], linen_sleeve_map)
        robe_b[sl] = MS.remap_cell(MS.ROBE_BACK_REF[sl], linen_sleeve_map)
        boots[sl] = MS.remap_cell(SANDALS_REF[sl], sandal_map)

    st_m, st_b = MS.build_rotated_weapon(
        "staff", NOVICE_PRIEST_STAFF_GRID, 4, 5, MS.SMEAR_STAFF, SMEAR_WOOD, "Z"
    )

    return {
        "hat/novice_priest_veil.png": veil_m,
        "hat/novice_priest_veil.back.png": veil_b,
        "top/novice_priest_robe.png": robe_m,
        "top/novice_priest_robe.front.png": robe_f,
        "top/novice_priest_robe.back.png": robe_b,
        "shoes/novice_priest_boots.png": boots,
        "weapon/novice_priest_staff.png": st_m,
        "weapon/novice_priest_staff.back.png": st_b,
    }


# ==============================================================================================================
# 5. BERSERKER NOVICE (見習蠻兵 — 9 sheets)
# ==============================================================================================================
# Simple knotted rough cloth/leather sweatband (coversHair: false; NO bone horns, NO iron crown, NO gem!)
# Origin: head + (-1, 1) = (18, 26)
NOVICE_BERSERK_HELM_MAIN = [
    ".BtttTTTTtttB.",  # ry=1 (y=26) simple rough tan-brown cloth headband hugging hairline
    ".UBBttttttBBU.",  # ry=2 (y=27)
    "..UUBBBBBBUU..",  # ry=3 (y=28) clean above fierce red eyes!
]
NOVICE_BERSERK_HELM_BACK = [
    "....tTTt.",  # ry=2 (y=27) short humble cloth headband knot tail
    "..BtTtB..",  # ry=3 (y=28)
    ".UBtB....",  # ry=4 (y=29)
    "..UU.....",  # ry=5 (y=30)
]

# Simple sleeveless rough hide/leather vest w/ rope belt (NO wolf pelt, NO spikes, NO cape, BARE ARMS!)
NOVICE_BERSERK_ARMOR_MAIN = [
    "....#BBBBBB#....",  # dy=-1  rough open leather vest collar
    "...#BttTTttB#...",  # dy=0   plain sleeveless hide jerkin
    "...#BttBBttB#...",  # dy=1   simple laced leather front
    "...#UtBXXBtU#...",  # dy=2   humble hemp chest lacing
    "...#UBtBBtBU#...",  # dy=3
    "....#UBBBBU#....",  # dy=4
    "....XOOOOOOX....",  # dy=5   plain coarse hemp rope belt
    "....jXXXXXXj....",  # dy=6
    "...#UBttBttU#...",  # dy=7   short plain hide skirt/hem
    "...#UUBBBBUU#...",  # dy=8
]

# Plain heavy dull-iron broadsword (26x9 inner, grip u0=4, v0=4) — straight simple blade, NO crimson flame!
NOVICE_BERSERK_SWORD_GRID = [
    ".......i..................",
    ".......I..................",
    ".......iIIHHHHHHHHHHHIH...",  # clean straight dull-iron broadsword blade
    ".U.....JIIIIIIIIIIIIIIIH..",
    "UBtBTtBJIIIIIIIIIIIIIIIIIH",
    "UUBBUBBJiiiiiiiiiiiiiiiII.",
    ".U.....JJJJJJJJJJJJJJJii..",
    ".......I..................",
    ".......i..................",
]


def make_novice_berserker():
    helm_m = MS.head_tracked_sheet(make_head_cell(NOVICE_BERSERK_HELM_MAIN, -1, 1))
    helm_b = MS.head_tracked_sheet(make_head_cell(NOVICE_BERSERK_HELM_BACK, -7, 2), wind_shift=True)
    arm_m = MS.torso_tracked_sheet(make_torso_cell(NOVICE_BERSERK_ARMOR_MAIN, -1, -1))

    # Sleeveless! Keep arms bare except a tiny 2px humble cloth wrist-wrap near the hand!
    arm_f = np.zeros((SH, SW, 4), np.uint8)
    arm_b = np.zeros((SH, SW, 4), np.uint8)
    legs = np.zeros((SH, SW, 4), np.uint8)
    boots = np.zeros((SH, SW, 4), np.uint8)

    leg_map = {
        "#1b244c": PAL["U"], "#222e5c": PAL["U"], "#34507c": PAL["B"],
        "#5478a0": PAL["t"], "#88aac4": PAL["t"], "#c8dfe4": PAL["T"],
    }
    boot_map = {
        "#2e1318": PAL["U"], "#3e1a1c": PAL["U"], "#643422": PAL["B"],
        "#8c5430": PAL["t"], "#b88248": PAL["T"], "#e0b874": PAL["T"],
    }
    for act, i, y0, x0 in MS.for_each_frame():
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))
        # Tiny humble wrist-wrap only (last 2 rows of tunic front/back arm) so arms stay bare!
        for ref, dst in ((MS.TUNIC_FRONT_REF, arm_f), (MS.TUNIC_BACK_REF, arm_b)):
            c = np.zeros((CH, CW, 4), np.uint8)
            src_c = ref[sl]
            ys, xs = np.nonzero(src_c[..., 3])
            if len(xs):
                ymx = int(ys.max())
                for y, x in zip(ys, xs):
                    if y >= ymx - 2 and tuple(src_c[y, x, :3]) != INK:
                        c[y, x] = (*PAL["B" if y == ymx else "t"], 255)
                MS.add_ink_outline(c)
            dst[sl] = c

        legs[sl] = MS.remap_cell(MS.PANTS_REF[sl], leg_map)
        boots[sl] = MS.remap_cell(MS.BOOTS_REF[sl], boot_map)

    sw_m, sw_b = MS.build_rotated_weapon(
        "sword", NOVICE_BERSERK_SWORD_GRID, 4, 4, MS.SMEAR_BIG, SMEAR_IRON, "H"
    )

    return {
        "hat/novice_berserk_helm.png": helm_m,
        "hat/novice_berserk_helm.back.png": helm_b,
        "top/novice_berserk_armor.png": arm_m,
        "top/novice_berserk_armor.front.png": arm_f,
        "top/novice_berserk_armor.back.png": arm_b,
        "bottom/novice_berserk_legs.png": legs,
        "shoes/novice_berserk_boots.png": boots,
        "weapon/novice_berserk_sword.png": sw_m,
        "weapon/novice_berserk_sword.back.png": sw_b,
    }


# ==============================================================================================================
# 6. ASSASSIN NOVICE (見習密探 — 10 sheets)
# ==============================================================================================================
# Plain dark cloth headband + simple lower-face mouth-wrap (coversHair: false; NO steel plate, NO red!)
# Origin: head + (-1, 2) = (18, 27); anime eyes at y=31..34 (rows 4..7) 100% open!
NOVICE_ASSN_MASK_MAIN = [
    ".KKJJiiiiJJKK.",  # row 0 (y=27) plain dark cloth headband (ZERO metal forehead plate!)
    ".KKJJJJJJJJKK.",  # row 1 (y=28)
    "..............",  # row 2 (y=29)
    "..............",  # row 3 (y=30)
    "..............",  # row 4 (y=31) eyebrow OPEN
    "..............",  # row 5 (y=32) eye OPEN
    "..............",  # row 6 (y=33) eye OPEN
    "..............",  # row 7 (y=34) eye OPEN
    "..............",  # row 8 (y=35)
    ".....JJiiJJ...",  # row 9 (y=36) plain dark cloth mouth mask
    "......KJJJK...",  # row 10 (y=37)
    ".......KKK....",  # row 11 (y=38) plain dark neck cloth (no crimson muffler!)
]
NOVICE_ASSN_BAND_BACK = [
    "....JJK.",  # ry=2 (y=27) tiny plain cloth tie
    "..JJKK..",  # ry=3 (y=28)
    ".JKK....",  # ry=4 (y=29)
]

# Plain dark cloth rogue shirt w/ simple brown leather belt (NO kunai straps, NO crimson sash, NO shoulder armor!)
NOVICE_ASSN_GARB_MAIN = [
    ".....KJJJJK.....",  # dy=-1  simple dark cloth collar
    "....#JiiJiJ#....",  # dy=0   plain dark stealth shirt
    "...#JJiJiiJJ#...",  # dy=1
    "...#JKJJiJJK#...",  # dy=2
    "...#KKJJJJKK#...",  # dy=3
    "....#KKJJKK#....",  # dy=4
    "....BBttttBB....",  # dy=5   plain brown leather waist belt
    "....UUBBBBUU....",  # dy=6
    "...#KJJKKJJK#...",  # dy=7   plain short dark hem
    "...#KKJ##JKK#...",  # dy=8
]

# Very short understated plain dark-grey cloth neck-tail (modest Lv.1 scout vs dramatic crimson/cyan ninja scarf!)
NOVICE_ASSN_SCARF_FRAMES = [
    [
        "....JJi",
        "..JiiJ.",
        ".JJK...",
        ".KK....",
    ],
    [
        "...JiiJ",
        ".JiiJK.",
        "JKK....",
        ".......",
    ],
    [
        "..JiiJJ",
        "JiiJK..",
        "KK.....",
        ".......",
    ],
]

# Plain short dull-iron knife/dagger (17x7 inner, grip u0=3, v0=3) — straight iron blade, wooden grip, NO glow!
NOVICE_ASSN_DAGGER_GRID = [
    "......i..........",
    "......I..........",
    "UBtBTJIIIHHHHHH..",
    "UUBBBJIIIIIIIIHH.",
    "......JiiiiiiII..",
    "......I..........",
    "......i..........",
]


def make_novice_assassin():
    mask_m = MS.head_tracked_sheet(make_head_cell(NOVICE_ASSN_MASK_MAIN, -1, 2))
    mask_b = MS.head_tracked_sheet(make_head_cell(NOVICE_ASSN_BAND_BACK, -7, 2), wind_shift=True)
    garb_m = MS.torso_tracked_sheet(make_torso_cell(NOVICE_ASSN_GARB_MAIN, -1, -1))

    garb_f = np.zeros((SH, SW, 4), np.uint8)
    garb_b = np.zeros((SH, SW, 4), np.uint8)
    scarf = np.zeros((SH, SW, 4), np.uint8)
    legs = np.zeros((SH, SW, 4), np.uint8)
    boots = np.zeros((SH, SW, 4), np.uint8)

    dark_cloth = {
        "#1b244c": PAL["K"], "#222e5c": PAL["K"], "#34507c": PAL["J"],
        "#5478a0": PAL["J"], "#88aac4": PAL["i"], "#c8dfe4": PAL["I"],
    }
    sandal_dark = {
        "#2e1318": PAL["K"], "#3e1a1c": PAL["K"], "#643422": PAL["J"],
        "#8c5430": PAL["i"], "#b88248": PAL["I"], "#e0b874": PAL["I"],
    }
    for act, i, y0, x0 in MS.for_each_frame():
        _, _, dax, day, _, _, _, _, _ = MS.frame_anchors(y0, x0)
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))
        # Plain dark cloth sleeves (zero armor, zero white wraps!)
        garb_f[sl] = MS.remap_cell(MS.TUNIC_FRONT_REF[sl], dark_cloth)
        garb_b[sl] = MS.remap_cell(MS.TUNIC_BACK_REF[sl], dark_cloth)

        # Short modest dark-grey neck-wrap behind shoulders
        sc = np.zeros((CH, CW, 4), np.uint8)
        fidx = 2 if act in ("attack", "jump", "thrust") else (1 if (act == "walk" and i % 2 == 1) else 0)
        stamp_grid(sc, NOVICE_ASSN_SCARF_FRAMES[fidx], MS.AX0 + dax - 6, MS.AY0 + day - 1, outline=True)
        scarf[sl] = sc

        legs[sl] = MS.remap_cell(MS.PANTS_REF[sl], dark_cloth)
        boots[sl] = MS.remap_cell(SANDALS_REF[sl], sandal_dark)

    dg_m, dg_b = MS.build_rotated_weapon(
        "dagger", NOVICE_ASSN_DAGGER_GRID, 3, 3, MS.SMEAR_DAGGER, SMEAR_LIGHT, "H"
    )

    return {
        "hat/novice_assn_mask.png": mask_m,
        "hat/novice_assn_mask.back.png": mask_b,
        "cape/novice_assn_scarf.png": scarf,
        "top/novice_assn_garb.png": garb_m,
        "top/novice_assn_garb.front.png": garb_f,
        "top/novice_assn_garb.back.png": garb_b,
        "bottom/novice_assn_legs.png": legs,
        "shoes/novice_assn_boots.png": boots,
        "weapon/novice_assn_dagger.png": dg_m,
        "weapon/novice_assn_dagger.back.png": dg_b,
    }


def build_all():
    out = {}
    for fn in (
        make_novice_paladin,
        make_novice_archer,
        make_novice_sorcerer,
        make_novice_priest,
        make_novice_berserker,
        make_novice_assassin,
    ):
        out.update(fn())
    return out


# ---- preview compositor (Row 1: Humble Novice Starter, Row 2: Per-Class 精鐵) --------------------------------
def tint_cell(cell, ramp, variant):
    if not ramp or not variant:
        return cell
    base = [T.rgb(h) for h in spec["palettes"][ramp]["base"]]
    var = [T.rgb(h) for h in spec["palettes"][ramp]["variants"][variant]]
    out = cell.copy()
    a = cell[..., 3] > 0
    for s, d in zip(base, var):
        sel = a & (cell[..., 0] == s[0]) & (cell[..., 1] == s[1]) & (cell[..., 2] == s[2])
        out[sel, :3] = d
    return out


def compose_pose(generated, parts, colors, act, fidx):
    row = spec["actions"][act]["row"]
    y0, x0 = row * CH, fidx * CW
    cv = np.zeros((CH, CW, 4), np.uint8)
    covers = {"wizard", "helmet", "craft_helm", "paladin_helm", "archer_hood", "sorc_hat",
              "craft_archer_hood", "craft_sorc_hat",
              "novice_paladin_helm", "novice_archer_hood", "novice_sorc_hat"}
    hat_covers = parts.get("hat") in covers
    for entry in spec["layers"]:
        slot, layer = entry["slot"], entry["layer"]
        pid = parts.get(slot)
        if not pid:
            continue
        if slot == "hair" and layer == "main" and hat_covers:
            layer = "under"
        rel = f"{slot}/{pid}.png" if layer == "main" else f"{slot}/{pid}.{layer}.png"
        if rel in generated:
            sheet = generated[rel]
        else:
            p = PACK / "parts" / rel
            if not p.exists():
                continue
            sheet = np.array(Image.open(p).convert("RGBA"))
        cell = sheet[y0:y0 + CH, x0:x0 + CW]
        ramp = spec["slots"][slot].get("color")
        cell = tint_cell(cell, ramp, colors.get(ramp))
        sel = cell[..., 3] > 0
        cv[sel] = cell[sel]
    return cv


def save_preview(generated, path):
    classes = [
        ("paladin",
         dict(body="base", face="anime", hair="anime_short", hat="novice_paladin_helm", top="novice_paladin_armor",
              bottom="novice_paladin_legs", shoes="novice_paladin_boots", shield="novice_paladin_shield",
              weapon="novice_paladin_hammer"),
         dict(body="base", face="anime", hair="anime_short", hat="craft_helm", top="craft_armor",
              bottom="craft_greaves", shoes="craft_boots", shield="paladin_shield", cape="paladin_cape",
              weapon="craft_hammer"),
         dict(skin="light", hair="blonde", cloth="blue", leather="white", eye="blue"),
         ("attack", 2)),
        ("archer",
         dict(body="base", face="anime", hair="anime_short", hat="novice_archer_hood", back="novice_archer_quiver",
              top="novice_archer_vest", bottom="novice_archer_legs", shoes="novice_archer_boots",
              weapon="novice_archer_bow"),
         dict(body="base", face="anime", hair="anime_short", hat="craft_archer_hood", back="craft_archer_quiver",
              top="craft_archer_vest", bottom="craft_archer_legs", shoes="craft_archer_boots", cape="archer_cape",
              weapon="craft_bow"),
         dict(skin="light", hair="brown", cloth="green", leather="brown", eye="brown"),
         ("shoot", 2)),
        ("sorcerer",
         dict(body="base", face="anime", hair="anime_long", hat="novice_sorc_hat", top="novice_sorc_robe",
              shoes="novice_sorc_boots", weapon="novice_sorc_staff"),
         dict(body="base", face="anime", hair="anime_long", hat="craft_sorc_hat", top="craft_sorc_robe",
              shoes="craft_sorc_boots", cape="sorc_cape", weapon="craft_staff"),
         dict(skin="light", hair="silver", cloth="purple", leather="brown", eye="violet"),
         ("cast", 2)),
        ("priest",
         dict(body="base", face="anime", hair="anime_long", hat="novice_priest_veil", top="novice_priest_robe",
              shoes="novice_priest_boots", weapon="novice_priest_staff"),
         dict(body="base", face="anime", hair="anime_long", hat="craft_priest_veil", top="craft_priest_robe",
              shoes="craft_priest_boots", cape="priest_cape", weapon="craft_priest_staff"),
         dict(skin="light", hair="blonde", cloth="white", leather="white", eye="blue"),
         ("cast", 2)),
        ("berserker",
         dict(body="base", face="anime", hair="anime_spiky", hat="novice_berserk_helm", top="novice_berserk_armor",
              bottom="novice_berserk_legs", shoes="novice_berserk_boots", weapon="novice_berserk_sword"),
         dict(body="base", face="anime", hair="anime_spiky", hat="craft_berserk_helm", top="craft_berserk_armor",
              bottom="craft_berserk_legs", shoes="craft_berserk_boots", cape="berserk_cape", weapon="craft_sword"),
         dict(skin="tan", hair="red", cloth="yellow", leather="brown", eye="red"),
         ("attack", 2)),
        ("assassin",
         dict(body="base", face="anime", hair="anime_ponytail", hat="novice_assn_mask", top="novice_assn_garb",
              bottom="novice_assn_legs", shoes="novice_assn_boots", cape="novice_assn_scarf",
              weapon="novice_assn_dagger"),
         dict(body="base", face="anime", hair="anime_ponytail", hat="craft_assn_mask", top="craft_assn_garb",
              bottom="craft_assn_legs", shoes="craft_assn_boots", cape="craft_assn_scarf", weapon="craft_dagger"),
         dict(skin="tan", hair="black", cloth="black", leather="black", eye="green"),
         ("thrust", 2)),
    ]
    scale = 3
    w_cell, h_cell = CW * scale, CH * scale
    cols = 6
    rows = 4  # Row 0: Novice idle, Row 1: Novice action, Row 2: Craft idle, Row 3: Craft action
    img = Image.new("RGBA", (cols * w_cell, rows * h_cell), (26, 30, 46, 255))
    for ci, (cname, n_parts, c_parts, colors, act_pose) in enumerate(classes):
        for ri, (parts, (act, fi)) in enumerate((
            (n_parts, ("idle", 0)),
            (n_parts, act_pose),
            (c_parts, ("idle", 0)),
            (c_parts, act_pose),
        )):
            bg = (34, 38, 56, 255) if ri < 2 else (40, 48, 70, 255)
            tile = Image.new("RGBA", (w_cell - 2, h_cell - 2), bg)
            img.paste(tile, (ci * w_cell + 1, ri * h_cell + 1))
            cell = compose_pose(generated, parts, colors, act, fi)
            im = Image.fromarray(cell, "RGBA").resize((w_cell, h_cell), Image.NEAREST)
            img.alpha_composite(im, (ci * w_cell, ri * h_cell))
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)


def main():
    args = sys.argv[1:]
    out_dir = PACK / "parts"
    preview = False
    for idx, a in enumerate(args):
        if a == "--out" and idx + 1 < len(args):
            out_dir = Path(args[idx + 1])
        elif a == "--preview":
            preview = True

    sheets = build_all()
    for rel, arr in sheets.items():
        p = out_dir / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(arr, "RGBA").save(p)
    print(f"Wrote {len(sheets)} humble novice starter sheets -> {out_dir}")

    if preview:
        prev = ROOT / "output" / "novice-starter" / "novice-vs-craft.png"
        save_preview(sheets, prev)
        print(f"Saved preview -> {prev}")


if __name__ == "__main__":
    main()
