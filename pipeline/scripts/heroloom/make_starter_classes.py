#!/usr/bin/env python3
"""Generate all 59 full 512x448 HeroLoom sheets for the 4 original anime hairstyles and 5 newly remade
starter classes (Archer, Sorcerer, Priest, Berserker, Assassin) from the PixelForge-exported templates
under pipeline/scripts/heroloom/starter/ (created by pf_draw_starters.py).

Every vendor sheet under assets/heroloom/parts/ stays 100% untouched.

Usage:
  python pipeline/scripts/heroloom/make_starter_classes.py [--out DIR] [--preview]
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import starter_templates as T

ROOT = HERE.parents[2]
PACK = ROOT / "assets" / "heroloom"
TPL = HERE / "starter"
spec = T.spec
CW, CH = T.CW, T.CH
SW, SH = CW * spec["columns"], CH * len(spec["actions"])
INK = T.INK
PAL = T.PAL
Y_OFF = 8


def load_pack(rel):
    return np.array(Image.open(PACK / rel).convert("RGBA"))


def load_pf_tpl(group, name):
    """Load a 64x64 PixelForge-exported layer PNG and crop its 64x56 HeroLoom idle[0] cell."""
    p = TPL / group / f"{name}.png"
    assert p.exists(), f"Missing PixelForge template: {p} (run pf_draw_starters.py first)"
    return np.array(Image.open(p).convert("RGBA"))[Y_OFF:Y_OFF + CH, 0:CW].copy()


def for_each_frame():
    for act, a in spec["actions"].items():
        for i in range(a["frames"]):
            yield act, i, a["row"] * CH, i * CW


def remap_cell(cell, table):
    out = cell.copy()
    for src_h, dst_c in table.items():
        sr = T.rgb(src_h)
        sel = (cell[..., 0] == sr[0]) & (cell[..., 1] == sr[1]) & (cell[..., 2] == sr[2]) & (cell[..., 3] > 0)
        out[sel, :3] = dst_c
    return out


def translate_cell(src, dx, dy):
    """Shift a 64x56 RGBA cell by (dx, dy) pixels, clipping safely to cell bounds."""
    out = np.zeros_like(src)
    ys, xs = np.nonzero(src[..., 3])
    nx = xs + dx
    ny = ys + dy
    ok = (nx >= 0) & (nx < CW) & (ny >= 0) & (ny < CH)
    out[ny[ok], nx[ok]] = src[ys[ok], xs[ok]]
    return out


def composite_over(dst, src):
    """Alpha-over (binary alpha) src onto dst in-place."""
    sel = src[..., 3] > 0
    dst[sel] = src[sel]


def add_ink_outline(cell):
    mask = cell[..., 3] > 0
    ys, xs = np.nonzero(mask)
    for y, x in zip(ys, xs):
        if tuple(cell[y, x, :3]) == INK:
            continue
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < CW and 0 <= ny < CH and not mask[ny, nx]:
                cell[ny, nx] = (*INK, 255)


# Preload common reference anchor sheets once
HEAD_REF = load_pack("parts/body/base.head.png")
ARMOR_REF = load_pack("parts/top/armor.png")
AFRONT_REF = load_pack("parts/top/armor.front.png")
ABACK_REF = load_pack("parts/top/armor.back.png")
HBACK_REF = load_pack("parts/hat/helmet.back.png")
CAPE_REF = load_pack("parts/cape/cape.png")
PANTS_REF = load_pack("parts/bottom/pants.png")
BOOTS_REF = load_pack("parts/shoes/boots.png")
ROBE_FRONT_REF = load_pack("parts/top/robe.front.png")
ROBE_BACK_REF = load_pack("parts/top/robe.back.png")
TUNIC_FRONT_REF = load_pack("parts/top/tunic.front.png")
TUNIC_BACK_REF = load_pack("parts/top/tunic.back.png")

# Idle[0] reference anchors
_hy0, _hx0 = np.nonzero(HEAD_REF[0:CH, 0:CW, 3])
HX0, HY0 = int(_hx0.min()), int(_hy0.min())
_ay0, _ax0 = np.nonzero(ARMOR_REF[0:CH, 0:CW, 3])
AX0, AY0 = int(_ax0.min()), int(_ay0.min())
_fy0, _fx0 = np.nonzero((AFRONT_REF[0:CH, 0:CW, 0] == 0xF0) & (AFRONT_REF[0:CH, 0:CW, 1] == 0xF8) &
                        (AFRONT_REF[0:CH, 0:CW, 2] == 0xEC) & (AFRONT_REF[0:CH, 0:CW, 3] > 0))
SX0, SY0 = int(_fx0[0]), int(_fy0[0])
_ky0, _kx0 = np.nonzero(ABACK_REF[0:CH, 0:CW, 3])
KX0, KY0 = int(_kx0.min()), int(_ky0.min())


def frame_anchors(y0, x0):
    hy, hx = np.nonzero(HEAD_REF[y0:y0 + CH, x0:x0 + CW, 3])
    ay, ax = np.nonzero(ARMOR_REF[y0:y0 + CH, x0:x0 + CW, 3])
    af = AFRONT_REF[y0:y0 + CH, x0:x0 + CW]
    fy, fx = np.nonzero((af[..., 0] == 0xF0) & (af[..., 1] == 0xF8) & (af[..., 2] == 0xEC) & (af[..., 3] > 0))
    ky, kx = np.nonzero(ABACK_REF[y0:y0 + CH, x0:x0 + CW, 3])
    hb = HBACK_REF[y0:y0 + CH, x0:x0 + CW, 3]
    _, hbx = np.nonzero(hb)
    bw = int(hbx.max() - hbx.min() + 1) if len(hbx) else 10
    return (
        int(hx.min()) - HX0, int(hy.min()) - HY0,
        int(ax.min()) - AX0, int(ay.min()) - AY0,
        int(fx[0]) - SX0, int(fy[0]) - SY0,
        int(kx.min()) - KX0, int(ky.min()) - KY0,
        bw,
    )


def head_tracked_sheet(tpl_cell, wind_shift=False):
    out = np.zeros((SH, SW, 4), np.uint8)
    for act, i, y0, x0 in for_each_frame():
        dhx, dhy, _, _, _, _, _, _, bw = frame_anchors(y0, x0)
        wx = (-1 if (wind_shift and (act in ("walk", "attack", "jump", "thrust") and i % 2 == 1)) else 0)
        out[y0:y0 + CH, x0:x0 + CW] = translate_cell(tpl_cell, dhx + wx, dhy)
    return out


def torso_tracked_sheet(tpl_cell):
    out = np.zeros((SH, SW, 4), np.uint8)
    for act, i, y0, x0 in for_each_frame():
        _, _, dax, day, _, _, _, _, _ = frame_anchors(y0, x0)
        out[y0:y0 + CH, x0:x0 + CW] = translate_cell(tpl_cell, dax, day)
    return out


# ==============================================================================================================
# 1. FOUR ORIGINAL ANIME HAIRSTYLES (10 sheets from PixelForge starter/hair/)
# ==============================================================================================================
def make_hair():
    return {
        "hair/anime_short.png": head_tracked_sheet(load_pf_tpl("hair", "hair.anime_short.main")),
        "hair/anime_short.under.png": head_tracked_sheet(load_pf_tpl("hair", "hair.anime_short.under")),
        "hair/anime_long.png": head_tracked_sheet(load_pf_tpl("hair", "hair.anime_long.main")),
        "hair/anime_long.back.png": head_tracked_sheet(load_pf_tpl("hair", "hair.anime_long.back"), wind_shift=True),
        "hair/anime_long.under.png": head_tracked_sheet(load_pf_tpl("hair", "hair.anime_long.under")),
        "hair/anime_spiky.png": head_tracked_sheet(load_pf_tpl("hair", "hair.anime_spiky.main")),
        "hair/anime_spiky.under.png": head_tracked_sheet(load_pf_tpl("hair", "hair.anime_spiky.under")),
        "hair/anime_ponytail.png": head_tracked_sheet(load_pf_tpl("hair", "hair.anime_ponytail.main")),
        "hair/anime_ponytail.back.png": head_tracked_sheet(load_pf_tpl("hair", "hair.anime_ponytail.back"), wind_shift=True),
        "hair/anime_ponytail.under.png": head_tracked_sheet(load_pf_tpl("hair", "hair.anime_ponytail.under")),
    }


# ==============================================================================================================
# WEAPON HELPERS (rotated around character.json hand + weaponAngle, custom class-themed anime smears!)
# ==============================================================================================================
def build_grid_tmpl(grid, u0, v0):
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


def draw_smear(cell, hand, p, ramp_steps, spark_col):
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
                    for lim, ch in ramp_steps:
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
    for s_sp, r_off in ((0.26, 2.3), (0.50, -2.3), (0.78, 2.5)):
        ang = math.radians(a0 + (a1 - a0) * s_sp)
        rad = p["r_out"] + r_off
        sx = int(round(cx + math.cos(ang) * rad))
        sy = int(round(cy + math.sin(ang) * rad))
        if 1 <= sx < w - 1 and 1 <= sy < h - 1 and cell[sy, sx, 3] == 0:
            cell[sy, sx] = (*PAL["W"], 255)
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                if cell[sy + dy, sx + dx, 3] == 0:
                    cell[sy + dy, sx + dx] = (*PAL[spark_col], 255)


def build_rotated_weapon(ref_name, grid, u0, v0, smear_cfg, ramp_steps, spark_col, extra_fn=None):
    ref_m = load_pack(f"parts/weapon/{ref_name}.png")
    ref_b = load_pack(f"parts/weapon/{ref_name}.back.png")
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


SMEAR_BIG = {
    ("attack", 2): dict(c=(1.0, -1.0), r_out=25.5, a0=165, a1=365, wmax=14.0),
    ("attack", 3): dict(c=(0.0, 0.0), r_out=26.0, a0=-92, a1=34, wmax=13.0),
}
SMEAR_STAFF = {
    ("attack", 2): dict(c=(1.0, -1.0), r_out=23.5, a0=172, a1=360, wmax=11.0),
    ("attack", 3): dict(c=(0.0, 0.0), r_out=24.0, a0=-88, a1=28, wmax=10.5),
}
SMEAR_DAGGER = {
    ("attack", 2): dict(c=(2.0, -1.0), r_out=17.5, a0=182, a1=358, wmax=8.5),
    ("attack", 3): dict(c=(1.0, 0.0), r_out=18.0, a0=-80, a1=25, wmax=8.0),
}


# ==============================================================================================================
# 2. ARCHER STARTER (11 sheets)
# ==============================================================================================================
def make_archer():
    hood_m = head_tracked_sheet(load_pf_tpl("archer", "hat.archer_hood.main"))
    hood_b = head_tracked_sheet(load_pf_tpl("archer", "hat.archer_hood.back"), wind_shift=True)
    quiver = torso_tracked_sheet(load_pf_tpl("archer", "back.archer_quiver"))
    vest_m = torso_tracked_sheet(load_pf_tpl("archer", "top.archer_vest.main"))
    p_front = load_pf_tpl("archer", "top.archer_vest.front_pauldron")

    vest_f = np.zeros((SH, SW, 4), np.uint8)
    vest_b = np.zeros((SH, SW, 4), np.uint8)
    cape = np.zeros((SH, SW, 4), np.uint8)
    legs = np.zeros((SH, SW, 4), np.uint8)
    boots = np.zeros((SH, SW, 4), np.uint8)

    for act, i, y0, x0 in for_each_frame():
        _, _, _, _, dsx, dsy, _, _, _ = frame_anchors(y0, x0)
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))

        # Front arm: tunic sleeve + brown archer bracer cuff + PixelForge leather shoulder guard
        cf = TUNIC_FRONT_REF[sl].copy()
        ys, xs = np.nonzero(cf[..., 3])
        if len(xs):
            ymx = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cf[y, x, :3]) != INK and y >= ymx - 2:
                    cf[y, x, :3] = PAL["T"] if tuple(cf[y, x, :3]) in (PAL["4"], PAL["3"]) else PAL["B"]
        composite_over(cf, translate_cell(p_front, dsx, dsy))
        vest_f[sl] = cf

        # Back arm: green tunic sleeve + brown leather bracer
        cb = TUNIC_BACK_REF[sl].copy()
        ys, xs = np.nonzero(cb[..., 3])
        if len(xs):
            ymx = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cb[y, x, :3]) != INK and y >= ymx - 2:
                    cb[y, x, :3] = PAL["t"]
        vest_b[sl] = cb

        # Short nimble asymmetrical scout half-cloak (trim lower 4px of cape & add warm leather hem!)
        cp = CAPE_REF[sl].copy()
        ys, xs = np.nonzero(cp[..., 3])
        if len(xs):
            ymin, ymax = int(ys.min()), int(ys.max())
            cut_y = ymax - 4
            cp[cut_y + 1:, :] = 0
            # Diagonal scout-cloak hem trim in warm tan leather
            ys2, xs2 = np.nonzero(cp[..., 3])
            bot = {}
            for y, x in zip(ys2, xs2):
                if tuple(cp[y, x, :3]) != INK and y > bot.get(x, -1):
                    bot[x] = y
            for x, by in bot.items():
                if by >= ymin + 4:
                    cp[by, x] = (*PAL["T"], 255)
            add_ink_outline(cp)
        cape[sl] = cp

        # Ranger legs: forest breeches + diagonal walnut leather thigh-strap
        lg = PANTS_REF[sl].copy()
        ys, xs = np.nonzero(lg[..., 3])
        if len(xs):
            py0, py1 = int(ys.min()), int(ys.max())
            strap_y = py0 + 2
            for y, x in zip(ys, xs):
                if tuple(lg[y, x, :3]) != INK and y == strap_y:
                    lg[y, x, :3] = PAL["T"] if (x % 3 == 0) else PAL["t"]
        legs[sl] = lg

        # Ranger cuffed boots: leather ramp + bright brass buckle & forest emerald folded cuff!
        bt = BOOTS_REF[sl].copy()
        ys, xs = np.nonzero(bt[..., 3])
        if len(xs):
            by0 = int(ys.min())
            for y, x in zip(ys, xs):
                if tuple(bt[y, x, :3]) != INK and y == by0:
                    bt[y, x, :3] = PAL["k"] if (x % 2 == 0) else PAL["n"]
                elif tuple(bt[y, x, :3]) != INK and y == by0 + 1 and tuple(bt[y, x, :3]) in (PAL["y"], PAL["z"]):
                    bt[y, x, :3] = PAL["G"]
        boots[sl] = bt

    # Elven Leaf-Wing Recurve Bow (sculpted over bow.png / bow.back.png + white-fletched hunting arrow!)
    bm = load_pack("parts/weapon/bow.png")
    bb = load_pack("parts/weapon/bow.back.png")
    bow_limb_map = {
        "#3e1a1c": PAL["U"], "#643422": PAL["B"], "#8c5430": PAL["t"], "#b88248": PAL["T"], "#e0b874": PAL["Y"],
        "#70280c": PAL["n"], "#b05c10": PAL["k"], "#dc9820": PAL["F"],
    }
    bow_str_map = {"#e0b874": PAL["W"], "#b88248": PAL["Z"], "#3e1a1c": PAL["O"]}
    bow_m = np.zeros((SH, SW, 4), np.uint8)
    bow_b = np.zeros((SH, SW, 4), np.uint8)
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
            src_m = translate_cell(bm[src_sl], dx, dy)
            src_b = translate_cell(bb[src_sl], dx, dy)
        else:
            src_m, src_b = bm[sl], bb[sl]
        cm = remap_cell(src_m, bow_limb_map)
        cb = remap_cell(src_b, bow_str_map)
        # Sculpt flared golden-leaf recurve wingtips on top/bottom bow tips
        ys, xs = np.nonzero(cm[..., 3])
        if len(xs):
            ymin_i, ymax_i = int(ys.min()), int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cm[y, x, :3]) in (PAL["k"], PAL["F"]) and (y <= ymin_i + 2 or y >= ymax_i - 2):
                    ox, oy = (1, -1) if y <= ymin_i + 2 else (-1, 1)
                    nx, ny = x + ox, y + oy
                    if 1 <= nx < CW - 1 and 1 <= ny < CH - 1 and cm[ny, nx, 3] == 0:
                        cm[ny, nx] = (*PAL["G"], 255)
                        add_ink_outline(cm)
        # On shoot[1..3]: crisp white-fletched wooden hunting arrow + emerald wind-flash at arrowhead!
        if act == "shoot" and i in (1, 2, 3):
            hand = spec["anchors"][act][i]["hand"]
            ay = hand[1] - 1
            ax0 = hand[0] - (8 if i == 2 else 6)
            ax1 = hand[0] + (12 if i >= 2 else 9)
            for ax in range(max(1, ax0), min(CW - 2, ax1 + 1)):
                cm[ay, ax] = (*PAL["Z" if ax <= ax0 + 2 else ("W" if ax >= ax1 - 1 else "T")], 255)
            # Crisp white arrow fletching + bright emerald wind glint
            if 2 <= ax0 + 1 < CW - 2 and 2 <= ay < CH - 2:
                cm[ay - 1, ax0] = (*PAL["W"], 255)
                cm[ay + 1, ax0] = (*PAL["Z"], 255)
            if 2 <= ax1 < CW - 2 and 2 <= ay < CH - 2:
                cm[ay - 1, ax1 - 1] = (*PAL["F"], 255)
                cm[ay + 1, ax1 - 1] = (*PAL["F"], 255)
        bow_m[sl] = cm
        bow_b[sl] = cb

    return {
        "hat/archer_hood.png": hood_m,
        "hat/archer_hood.back.png": hood_b,
        "back/archer_quiver.png": quiver,
        "cape/archer_cape.png": cape,
        "top/archer_vest.png": vest_m,
        "top/archer_vest.front.png": vest_f,
        "top/archer_vest.back.png": vest_b,
        "bottom/archer_legs.png": legs,
        "shoes/archer_boots.png": boots,
        "weapon/archer_bow.png": bow_m,
        "weapon/archer_bow.back.png": bow_b,
    }


# ==============================================================================================================
# 3. SORCERER STARTER (9 sheets)
# ==============================================================================================================
def sorc_cast_aura(act, i, cm, cb, hand, ang):
    if act != "cast" or i not in (1, 2, 3):
        return
    th = math.radians(ang)
    tx = int(round(hand[0] + math.cos(th) * 19.0))
    ty = int(round(hand[1] + math.sin(th) * 19.0))
    r_ring = 5 if i == 2 else 4
    for a_deg in range(0, 360, 45):
        a = math.radians(a_deg + i * 20)
        sx = int(round(tx + math.cos(a) * r_ring))
        sy = int(round(ty + math.sin(a) * r_ring))
        if 1 <= sx < CW - 1 and 1 <= sy < CH - 1 and cm[sy, sx, 3] == 0:
            cm[sy, sx] = (*PAL["P" if a_deg % 90 == 0 else "p"], 255)


def make_sorcerer():
    hat_m = head_tracked_sheet(load_pf_tpl("sorcerer", "hat.sorc_hat.main"))
    hat_b = head_tracked_sheet(load_pf_tpl("sorcerer", "hat.sorc_hat.back"), wind_shift=True)
    robe_m = torso_tracked_sheet(load_pf_tpl("sorcerer", "top.sorc_robe.main"))
    sl_front = load_pf_tpl("sorcerer", "top.sorc_robe.front_sleeve")

    robe_f = np.zeros((SH, SW, 4), np.uint8)
    robe_b = np.zeros((SH, SW, 4), np.uint8)
    cape = np.zeros((SH, SW, 4), np.uint8)
    boots = np.zeros((SH, SW, 4), np.uint8)

    for act, i, y0, x0 in for_each_frame():
        _, _, _, _, dsx, dsy, _, _, _ = frame_anchors(y0, x0)
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))

        # Wide flared bell-sleeves with bright gold cuff bands
        cf = ROBE_FRONT_REF[sl].copy()
        ys, xs = np.nonzero(cf[..., 3])
        if len(xs):
            ymx = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cf[y, x, :3]) != INK and y == ymx - 1:
                    cf[y, x, :3] = PAL["G"]
        composite_over(cf, translate_cell(sl_front, dsx, dsy))
        robe_f[sl] = cf

        cb = ROBE_BACK_REF[sl].copy()
        ys, xs = np.nonzero(cb[..., 3])
        if len(xs):
            ymx = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cb[y, x, :3]) != INK and y == ymx - 1:
                    cb[y, x, :3] = PAL["G"]
        robe_b[sl] = cb

        # Starry gold-hemmed archmage mantle
        cp = CAPE_REF[sl].copy()
        ys, xs = np.nonzero(cp[..., 3])
        if len(xs):
            ymin = int(ys.min())
            col_ys = {}
            for y, x in zip(ys, xs):
                if tuple(cp[y, x, :3]) != INK:
                    col_ys.setdefault(x, []).append(y)
            for x, yl in col_ys.items():
                by = max(yl)
                if by >= ymin + 6 and len(yl) >= 3:
                    cp[by, x] = (*PAL["G"], 255)
                    if by - 2 >= ymin + 4 and x % 4 == 0:
                        cp[by - 2, x] = (*PAL["Y"], 255)
        cape[sl] = cp

        # Deep indigo & gold-buckled curled-toe anime mage boots
        bmap = {"#2e1318": PAL["K"], "#3e1a1c": PAL["M"], "#643422": PAL["M"], "#8c5430": PAL["V"],
                "#b88248": PAL["p"], "#e0b874": PAL["P"]}
        bt = remap_cell(BOOTS_REF[sl], bmap)
        ys, xs = np.nonzero(bt[..., 3])
        if len(xs):
            by0, by1 = int(ys.min()), int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(bt[y, x, :3]) != INK and (y == by0 or (y >= by1 - 2 and x + 1 < CW and tuple(bt[y, x + 1, :3]) == INK)):
                    bt[y, x, :3] = PAL["G"]
        boots[sl] = bt

    violet_ramp = [(1.5, "M"), (3.2, "V"), (5.6, "p"), (8.2, "P")]
    staff_m, staff_b = build_rotated_weapon(
        "staff", T.SORC_STAFF_GRID, 5, 6, SMEAR_STAFF, violet_ramp, "p", extra_fn=sorc_cast_aura
    )

    return {
        "hat/sorc_hat.png": hat_m,
        "hat/sorc_hat.back.png": hat_b,
        "cape/sorc_cape.png": cape,
        "top/sorc_robe.png": robe_m,
        "top/sorc_robe.front.png": robe_f,
        "top/sorc_robe.back.png": robe_b,
        "shoes/sorc_boots.png": boots,
        "weapon/sorc_staff.png": staff_m,
        "weapon/sorc_staff.back.png": staff_b,
    }


# ==============================================================================================================
# 4. PRIEST STARTER (9 sheets)
# ==============================================================================================================
def priest_cast_aura(act, i, cm, cb, hand, ang):
    if act != "cast" or i not in (1, 2, 3):
        return
    th = math.radians(ang)
    tx = int(round(hand[0] + math.cos(th) * 19.0))
    ty = int(round(hand[1] + math.sin(th) * 19.0))
    r_ring = 5 if i == 2 else 4
    for a_deg in range(0, 360, 45):
        a = math.radians(a_deg + i * 15)
        sx = int(round(tx + math.cos(a) * r_ring))
        sy = int(round(ty + math.sin(a) * r_ring))
        if 1 <= sx < CW - 1 and 1 <= sy < CH - 1 and cm[sy, sx, 3] == 0:
            cm[sy, sx] = (*PAL["W" if a_deg % 90 == 0 else "Y"], 255)


def make_priest():
    veil_m = head_tracked_sheet(load_pf_tpl("priest", "hat.priest_veil.main"))
    veil_b = head_tracked_sheet(load_pf_tpl("priest", "hat.priest_veil.back"), wind_shift=True)
    robe_m = torso_tracked_sheet(load_pf_tpl("priest", "top.priest_robe.main"))
    sl_front = load_pf_tpl("priest", "top.priest_robe.front_sleeve")

    robe_f = np.zeros((SH, SW, 4), np.uint8)
    robe_b = np.zeros((SH, SW, 4), np.uint8)
    cape = np.zeros((SH, SW, 4), np.uint8)
    boots = np.zeros((SH, SW, 4), np.uint8)

    ivory_sleeve_map = {
        "#1b244c": PAL["j"], "#222e5c": PAL["X"], "#34507c": PAL["O"],
        "#5478a0": PAL["Z"], "#88aac4": PAL["W"], "#c8dfe4": PAL["W"],
    }
    for act, i, y0, x0 in for_each_frame():
        _, _, _, _, dsx, dsy, _, _, _ = frame_anchors(y0, x0)
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))

        cf = remap_cell(ROBE_FRONT_REF[sl], ivory_sleeve_map)
        ys, xs = np.nonzero(cf[..., 3])
        if len(xs):
            ymx = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cf[y, x, :3]) != INK and y == ymx - 1:
                    cf[y, x, :3] = PAL["G"]
        composite_over(cf, translate_cell(sl_front, dsx, dsy))
        robe_f[sl] = cf

        cb = remap_cell(ROBE_BACK_REF[sl], ivory_sleeve_map)
        ys, xs = np.nonzero(cb[..., 3])
        if len(xs):
            ymx = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cb[y, x, :3]) != INK and y == ymx - 1:
                    cb[y, x, :3] = PAL["G"]
        robe_b[sl] = cb

        # Graceful ivory-and-sky-gold sanctuary ribbon mantle
        cp = remap_cell(CAPE_REF[sl], ivory_sleeve_map)
        ys, xs = np.nonzero(cp[..., 3])
        if len(xs):
            ymin = int(ys.min())
            col_ys = {}
            for y, x in zip(ys, xs):
                if tuple(cp[y, x, :3]) != INK:
                    col_ys.setdefault(x, []).append(y)
            for x, yl in col_ys.items():
                by = max(yl)
                if by >= ymin + 6 and len(yl) >= 3:
                    cp[by, x] = (*PAL["G"], 255)
                    if by - 1 >= ymin + 5:
                        cp[by - 1, x] = (*PAL["E"], 255)
        cape[sl] = cp

        # Ivory & gold laced sanctuary shoes
        smap = {"#2e1318": PAL["j"], "#3e1a1c": PAL["X"], "#643422": PAL["O"],
                "#8c5430": PAL["Z"], "#b88248": PAL["W"], "#e0b874": PAL["W"]}
        bt = remap_cell(BOOTS_REF[sl], smap)
        ys, xs = np.nonzero(bt[..., 3])
        if len(xs):
            by0 = int(ys.min())
            for y, x in zip(ys, xs):
                if tuple(bt[y, x, :3]) != INK and y == by0:
                    bt[y, x, :3] = PAL["G"]
        boots[sl] = bt

    holy_ramp = [(1.5, "o"), (3.0, "g"), (5.2, "G"), (7.8, "Y")]
    staff_m, staff_b = build_rotated_weapon(
        "staff", T.PRIEST_STAFF_GRID, 5, 6, SMEAR_STAFF, holy_ramp, "Y", extra_fn=priest_cast_aura
    )

    return {
        "hat/priest_veil.png": veil_m,
        "hat/priest_veil.back.png": veil_b,
        "cape/priest_cape.png": cape,
        "top/priest_robe.png": robe_m,
        "top/priest_robe.front.png": robe_f,
        "top/priest_robe.back.png": robe_b,
        "shoes/priest_boots.png": boots,
        "weapon/priest_staff.png": staff_m,
        "weapon/priest_staff.back.png": staff_b,
    }


# ==============================================================================================================
# 5. BERSERKER STARTER (10 sheets)
# ==============================================================================================================
def make_berserker():
    helm_m = head_tracked_sheet(load_pf_tpl("berserker", "hat.berserk_helm.main"))
    helm_b = head_tracked_sheet(load_pf_tpl("berserker", "hat.berserk_helm.back"), wind_shift=True)
    arm_m = torso_tracked_sheet(load_pf_tpl("berserker", "top.berserk_armor.main"))
    p_front = load_pf_tpl("berserker", "top.berserk_armor.front_pauldron")
    p_back = load_pf_tpl("berserker", "top.berserk_armor.back_pauldron")

    arm_f = np.zeros((SH, SW, 4), np.uint8)
    arm_b = np.zeros((SH, SW, 4), np.uint8)
    cape = np.zeros((SH, SW, 4), np.uint8)
    legs = np.zeros((SH, SW, 4), np.uint8)
    boots = np.zeros((SH, SW, 4), np.uint8)

    iron_arm = {"#152238": PAL["K"], "#1c3050": PAL["J"], "#3c5c74": PAL["i"],
                "#6c9094": PAL["I"], "#a8c8bc": PAL["H"], "#f0f8ec": PAL["W"]}
    pelt_map = {"#1b244c": PAL["j"], "#222e5c": PAL["X"], "#34507c": PAL["O"],
                "#5478a0": PAL["Z"], "#88aac4": PAL["W"], "#c8dfe4": PAL["W"]}
    leg_map = {"#1b244c": PAL["K"], "#222e5c": PAL["K"], "#34507c": PAL["J"],
               "#5478a0": PAL["i"], "#88aac4": PAL["I"], "#c8dfe4": PAL["H"]}
    boot_map = {"#2e1318": PAL["K"], "#3e1a1c": PAL["J"], "#643422": PAL["i"],
                "#8c5430": PAL["I"], "#b88248": PAL["H"], "#e0b874": PAL["W"]}

    for act, i, y0, x0 in for_each_frame():
        _, _, _, _, dsx, dsy, dkx, dky, _ = frame_anchors(y0, x0)
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))

        # Front arm: dark forged-iron forearm w/ crimson wrap + GIANT wolf-pelt spiked pauldron!
        cf = remap_cell(AFRONT_REF[sl], iron_arm)
        ys, xs = np.nonzero(cf[..., 3])
        if len(xs):
            ymx = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cf[y, x, :3]) != INK and y >= ymx - 2 and tuple(cf[y, x, :3]) in (PAL["I"], PAL["H"]):
                    cf[y, x, :3] = PAL["r"]
        composite_over(cf, translate_cell(p_front, dsx, dsy))
        arm_f[sl] = cf

        cb = remap_cell(ABACK_REF[sl], iron_arm)
        composite_over(cb, translate_cell(p_back, dkx, dky))
        arm_b[sl] = cb

        # Ragged fluffy ivory-grey wolf-pelt war-mantle (shortened & notched fur edges!)
        cp = remap_cell(CAPE_REF[sl], pelt_map)
        ys, xs = np.nonzero(cp[..., 3])
        if len(xs):
            ymax = int(ys.max())
            # Shorten to shoulder-to-midback wolf pelt w/ jagged fur teeth!
            for y, x in zip(ys, xs):
                if y > ymax - 5 + (x % 2):
                    cp[y, x] = 0
            add_ink_outline(cp)
        cape[sl] = cp

        # Dark charcoal war-trousers w/ forged iron spiked knee-guards & crimson straps!
        lg = remap_cell(PANTS_REF[sl], leg_map)
        ys, xs = np.nonzero(lg[..., 3])
        if len(xs):
            py0, py1 = int(ys.min()), int(ys.max())
            ky = py0 + max(2, (py1 - py0) // 2)
            for y, x in zip(ys, xs):
                if tuple(lg[y, x, :3]) != INK:
                    if y == ky and tuple(lg[y, x, :3]) in (PAL["i"], PAL["I"]):
                        lg[y, x, :3] = PAL["H"]
                    elif y == ky + 1 and tuple(lg[y, x, :3]) != PAL["K"]:
                        lg[y, x, :3] = PAL["r"]
        legs[sl] = lg

        # Heavy iron war-boots topped with thick fluffy ivory wolf-fur cuffs!
        bt = remap_cell(BOOTS_REF[sl], boot_map)
        ys, xs = np.nonzero(bt[..., 3])
        if len(xs):
            by0 = int(ys.min())
            for y, x in zip(ys, xs):
                if tuple(bt[y, x, :3]) != INK and y <= by0 + 1:
                    bt[y, x, :3] = PAL["Z"] if y == by0 else PAL["O"]
        boots[sl] = bt

    rage_ramp = [(1.5, "Q"), (3.2, "q"), (5.6, "r"), (8.4, "R"), (10.8, "Y")]
    sw_m, sw_b = build_rotated_weapon(
        "sword", T.BERSERK_SWORD_GRID, 4, 6, SMEAR_BIG, rage_ramp, "R"
    )

    return {
        "hat/berserk_helm.png": helm_m,
        "hat/berserk_helm.back.png": helm_b,
        "cape/berserk_cape.png": cape,
        "top/berserk_armor.png": arm_m,
        "top/berserk_armor.front.png": arm_f,
        "top/berserk_armor.back.png": arm_b,
        "bottom/berserk_legs.png": legs,
        "shoes/berserk_boots.png": boots,
        "weapon/berserk_sword.png": sw_m,
        "weapon/berserk_sword.back.png": sw_b,
    }


# ==============================================================================================================
# 6. ASSASSIN STARTER (10 sheets)
# ==============================================================================================================
def assn_thrust_flash(act, i, cm, cb, hand, ang):
    if act != "thrust" or i not in (2, 3):
        return
    hx, hy = hand[0], hand[1]
    length = 23 if i == 2 else 19
    for dx in range(10, length):
        x = hx + dx
        if not (1 <= x < CW - 1):
            continue
        col_mid = PAL["W"] if dx > length - 6 else PAL["F"]
        col_edge = PAL["k"] if dx > length - 10 else PAL["V"]
        if 1 <= hy < CH - 1:
            cm[hy, x] = (*col_mid, 255)
        if dx < length - 2:
            if 1 <= hy - 1 < CH - 1 and cm[hy - 1, x, 3] == 0:
                cm[hy - 1, x] = (*col_edge, 255)
            if 1 <= hy + 1 < CH - 1 and cm[hy + 1, x, 3] == 0:
                cm[hy + 1, x] = (*col_edge, 255)


def make_assassin():
    mask_m = head_tracked_sheet(load_pf_tpl("assassin", "hat.assn_mask.main"))
    mask_b = head_tracked_sheet(load_pf_tpl("assassin", "hat.assn_mask.back"), wind_shift=True)
    garb_m = torso_tracked_sheet(load_pf_tpl("assassin", "top.assn_garb.main"))
    p_front = load_pf_tpl("assassin", "top.assn_garb.front_pauldron")
    sc0 = load_pf_tpl("assassin", "cape.assn_scarf.f0")
    sc1 = load_pf_tpl("assassin", "cape.assn_scarf.f1")
    sc2 = load_pf_tpl("assassin", "cape.assn_scarf.f2")

    garb_f = np.zeros((SH, SW, 4), np.uint8)
    garb_b = np.zeros((SH, SW, 4), np.uint8)
    scarf = np.zeros((SH, SW, 4), np.uint8)
    legs = np.zeros((SH, SW, 4), np.uint8)
    boots = np.zeros((SH, SW, 4), np.uint8)

    obs_map = {"#1b244c": PAL["K"], "#222e5c": PAL["K"], "#34507c": PAL["J"],
               "#5478a0": PAL["i"], "#88aac4": PAL["I"], "#c8dfe4": PAL["H"]}
    tabi_map = {"#2e1318": PAL["K"], "#3e1a1c": PAL["K"], "#643422": PAL["J"],
                "#8c5430": PAL["i"], "#b88248": PAL["I"], "#e0b874": PAL["H"]}

    for act, i, y0, x0 in for_each_frame():
        _, _, dax, day, dsx, dsy, _, _, bw = frame_anchors(y0, x0)
        sl = (slice(y0, y0 + CH), slice(x0, x0 + CW))

        # Animated crimson shinobi scarf snapping dynamically behind!
        sf = sc2 if (act in ("attack", "jump", "thrust") or bw >= 12) else (sc1 if (act == "walk" or bw >= 10) else sc0)
        scarf[sl] = translate_cell(sf, dax, day)

        # Front/back sleeves: obsidian ninja sleeves w/ crisp white-grey forearm bandage wraps!
        cf = remap_cell(TUNIC_FRONT_REF[sl], obs_map)
        ys, xs = np.nonzero(cf[..., 3])
        if len(xs):
            ymx = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cf[y, x, :3]) != INK and y >= ymx - 2:
                    cf[y, x, :3] = PAL["Z"] if ((x + y) % 2 == 0) else PAL["X"]
        composite_over(cf, translate_cell(p_front, dsx, dsy))
        garb_f[sl] = cf

        cb = remap_cell(TUNIC_BACK_REF[sl], obs_map)
        ys, xs = np.nonzero(cb[..., 3])
        if len(xs):
            ymx = int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(cb[y, x, :3]) != INK and y >= ymx - 2:
                    cb[y, x, :3] = PAL["O"]
        garb_b[sl] = cb

        # Dark shinobi trousers w/ crisp diagonal shin bandages (腳絆) + crimson knee-tie!
        lg = remap_cell(PANTS_REF[sl], obs_map)
        ys, xs = np.nonzero(lg[..., 3])
        if len(xs):
            py0, py1 = int(ys.min()), int(ys.max())
            for y, x in zip(ys, xs):
                if tuple(lg[y, x, :3]) != INK:
                    if y == py0 + 2:
                        lg[y, x, :3] = PAL["r"]
                    elif y >= py1 - 2 and ((x + y) % 2 == 0):
                        lg[y, x, :3] = PAL["O"]
        legs[sl] = lg

        # Sleek obsidian ninja tabi boots w/ white bandage ankle wrap
        bt = remap_cell(BOOTS_REF[sl], tabi_map)
        ys, xs = np.nonzero(bt[..., 3])
        if len(xs):
            by0 = int(ys.min())
            for y, x in zip(ys, xs):
                if tuple(bt[y, x, :3]) != INK and y == by0:
                    bt[y, x, :3] = PAL["Z"] if (x % 2 == 0) else PAL["O"]
        boots[sl] = bt

    shadow_ramp = [(1.4, "M"), (2.8, "V"), (4.8, "n"), (6.8, "k"), (8.2, "F")]
    dg_m, dg_b = build_rotated_weapon(
        "dagger", T.ASSN_DAGGER_GRID, 4, 4, SMEAR_DAGGER, shadow_ramp, "F"
    )

    return {
        "hat/assn_mask.png": mask_m,
        "hat/assn_mask.back.png": mask_b,
        "cape/assn_scarf.png": scarf,
        "top/assn_garb.png": garb_m,
        "top/assn_garb.front.png": garb_f,
        "top/assn_garb.back.png": garb_b,
        "bottom/assn_legs.png": legs,
        "shoes/assn_boots.png": boots,
        "weapon/assn_dagger.png": dg_m,
        "weapon/assn_dagger.back.png": dg_b,
    }


def build(dest):
    parts = {}
    for fn in (make_hair, make_archer, make_sorcerer, make_priest, make_berserker, make_assassin):
        parts.update(fn())
    for rel, a in parts.items():
        p = dest / "parts" / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        assert a.shape == (SH, SW, 4), f"{rel}: bad shape {a.shape}"
        assert (a[..., 3] > 0).any() or (rel.startswith("weapon/") and rel.endswith(".back.png")), f"{rel}: empty sheet"
        Image.fromarray(a, "RGBA").save(p, optimize=True)
    print(f"wrote {len(parts)} original anime starter sheets under {dest.relative_to(ROOT) if dest.is_relative_to(ROOT) else dest}/parts")
    return parts


# ---- visual side-by-side comparison preview (OLD HeroLoom vs NEW Original PixelForge Anime, ALL 6 classes!) --
def bake_recipe(parts_map, colors, dest):
    img = Image.new("RGBA", (SW, SH))
    covers = {"helmet", "wizard", "craft_helm", "paladin_helm", "archer_hood", "sorc_hat"}
    for L in spec["layers"]:
        slot, layer = L["slot"], L["layer"]
        part = parts_map.get(slot)
        if not part:
            continue
        if slot == "hair" and layer == "main" and parts_map.get("hat") in covers:
            layer = "under"
        cand = dest / "parts" / slot / f"{part}{'' if layer == 'main' else '.' + layer}.png"
        if cand.exists():
            path = cand
        else:
            lay = spec["slots"][slot]["parts"].get(part, {}).get("layers", {}).get(layer)
            path = PACK / lay if lay else None
        if not path or not Path(path).exists():
            continue
        a = np.array(Image.open(path).convert("RGBA"))
        ramp = spec["slots"][slot].get("color")
        if ramp and colors.get(ramp):
            pal = spec["palettes"][ramp]
            tmap = {h.lower(): T.rgb(d) for h, d in zip(pal["base"], pal["variants"][colors[ramp]])}
            a = remap_cell(a, tmap)
        img.alpha_composite(Image.fromarray(a, "RGBA"))
    return img


def preview(dest):
    out_dir = ROOT / "output" / "starter-classes"
    out_dir.mkdir(parents=True, exist_ok=True)

    classes = [
        ("paladin",
         {"skin": "light", "hair": "blonde", "cloth": "blue", "leather": "white", "eye": "blue"},
         {"hair": "short", "face": "eyes", "body": "base", "hat": "helmet", "top": "armor", "bottom": "pants", "shoes": "boots", "cape": "cape", "shield": "buckler", "weapon": "sword"},
         {"hair": "anime_short", "face": "anime", "body": "base", "hat": "paladin_helm", "top": "paladin_armor", "bottom": "paladin_greaves", "shoes": "paladin_boots", "cape": "paladin_cape", "shield": "paladin_shield", "weapon": "hammer"},
         [("idle", 0), ("walk", 2), ("attack", 2), ("attack", 3), ("cast", 2), ("jump", 2)]),
        ("archer",
         {"skin": "light", "hair": "brown", "cloth": "green", "leather": "brown", "eye": "brown"},
         {"hair": "short", "face": "eyes", "body": "base", "top": "tunic", "bottom": "pants", "shoes": "boots", "cape": "cape", "weapon": "bow"},
         {"hair": "anime_short", "face": "anime", "body": "base", "hat": "archer_hood", "back": "archer_quiver", "top": "archer_vest", "bottom": "archer_legs", "shoes": "archer_boots", "cape": "archer_cape", "weapon": "archer_bow"},
         [("idle", 0), ("walk", 2), ("shoot", 1), ("shoot", 2), ("shoot", 3), ("jump", 2)]),
        ("sorcerer",
         {"skin": "light", "hair": "silver", "cloth": "purple", "leather": "brown", "eye": "violet"},
         {"hair": "long", "face": "eyes", "body": "base", "hat": "wizard", "top": "robe", "shoes": "boots", "cape": "cape", "weapon": "staff"},
         {"hair": "anime_long", "face": "anime", "body": "base", "hat": "sorc_hat", "top": "sorc_robe", "shoes": "sorc_boots", "cape": "sorc_cape", "weapon": "sorc_staff"},
         [("idle", 0), ("walk", 2), ("attack", 2), ("attack", 3), ("cast", 2), ("jump", 2)]),
        ("priest",
         {"skin": "light", "hair": "blonde", "cloth": "white", "leather": "white", "eye": "blue"},
         {"hair": "long", "face": "eyes", "body": "base", "hat": "band", "top": "robe", "shoes": "boots", "cape": "cape", "weapon": "staff"},
         {"hair": "anime_long", "face": "anime", "body": "base", "hat": "priest_veil", "top": "priest_robe", "shoes": "priest_boots", "cape": "priest_cape", "weapon": "priest_staff"},
         [("idle", 0), ("walk", 2), ("attack", 2), ("attack", 3), ("cast", 2), ("jump", 2)]),
        ("berserker",
         {"skin": "tan", "hair": "red", "cloth": "yellow", "leather": "brown", "eye": "red"},
         {"hair": "spiky", "face": "eyes", "body": "base", "top": "tunic", "bottom": "pants", "shoes": "boots", "weapon": "sword"},
         {"hair": "anime_spiky", "face": "anime", "body": "base", "hat": "berserk_helm", "top": "berserk_armor", "bottom": "berserk_legs", "shoes": "berserk_boots", "cape": "berserk_cape", "weapon": "berserk_sword"},
         [("idle", 0), ("walk", 2), ("attack", 2), ("attack", 3), ("cast", 2), ("jump", 2)]),
        ("assassin",
         {"skin": "tan", "hair": "black", "cloth": "black", "leather": "black", "eye": "green"},
         {"hair": "ponytail", "face": "eyes", "body": "base", "hat": "band", "top": "tunic", "bottom": "pants", "shoes": "sandals", "cape": "cape", "weapon": "dagger"},
         {"hair": "anime_ponytail", "face": "anime", "body": "base", "hat": "assn_mask", "top": "assn_garb", "bottom": "assn_legs", "shoes": "assn_boots", "cape": "assn_scarf", "weapon": "assn_dagger"},
         [("idle", 0), ("walk", 2), ("attack", 2), ("attack", 3), ("thrust", 2), ("jump", 2)]),
    ]

    Z, BG_OLD, BG_NEW, gap = 3, (44, 42, 54, 255), (56, 52, 68, 255), 4
    rows = []
    for cid, colors, old_r, new_r, picks in classes:
        for is_new, rec, bg in ((False, old_r, BG_OLD), (True, new_r, BG_NEW)):
            sheet = bake_recipe(rec, colors, dest)
            row = []
            for act, idx in picks:
                a = spec["actions"][act]
                cell = Image.new("RGBA", (CW, CH), bg)
                cell.alpha_composite(sheet.crop((idx * CW, a["row"] * CH, (idx + 1) * CW, (a["row"] + 1) * CH)))
                row.append(cell.resize((CW * Z, CH * Z), Image.NEAREST))
            rows.append(row)
    W = 6 * (CW * Z + gap) - gap
    H = len(rows) * (CH * Z + gap) - gap
    canvas = Image.new("RGBA", (W, H), (18, 18, 24, 255))
    for r, row in enumerate(rows):
        for c, tile in enumerate(row):
            canvas.paste(tile, (c * (CW * Z + gap), r * (CH * Z + gap)))
    canvas.save(out_dir / "all-6-compare.png")
    print("wrote output/starter-classes/all-6-compare.png (6 pairs: old HeroLoom vs new PixelForge anime)")


if __name__ == "__main__":
    dest = Path(sys.argv[sys.argv.index("--out") + 1]).resolve() if "--out" in sys.argv else PACK
    build(dest)
    if "--preview" in sys.argv:
        preview(dest)
