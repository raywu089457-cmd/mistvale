#!/usr/bin/env python3
"""HeroLoom paper-doll weapon part: Anime Holy Seraph Paladin War Hammer (聖騎士聖光翼錘).

Regenerates assets/heroloom/parts/weapon/hammer.png (main layer) and hammer.back.png (back layer)
from scratch as crisp anime pixel art:
  - Sculpted 31x15 pearl-white & silver flanged great-hammerhead with golden angel-wing side crests,
    glowing sky-gold holy cross crystal core, pointed golden apex finial, royal-blue wrapped shaft
    with gold rings and diamond pommel;
  - Rotated per frame around character.json anchors (hand + weaponAngle), nearest-neighbour only;
  - Radiant golden-white holy light slash crescent + sparkles on smear:true attack frames.

Usage:  python pipeline/scripts/heroloom/make_hammer.py        (needs Pillow + numpy)
"""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
PACK = ROOT / "assets" / "heroloom"
WEAPON = PACK / "parts" / "weapon"

INK = (0x15, 0x0D, 0x1B)
PAL = {
    # pearl-white & cool platinum steel (anime cel-shaded knight metal)
    "W": (0xFF, 0xFF, 0xFF),
    "H": (0xE8, 0xF2, 0xFC),
    "L": (0xB4, 0xCC, 0xE6),
    "S": (0x6C, 0x88, 0xB0),
    "D": (0x38, 0x4E, 0x76),
    "N": (0x1D, 0x29, 0x46),
    # radiant holy gold
    "Y": (0xFF, 0xF6, 0xB8),
    "G": (0xF6, 0xCF, 0x54),
    "g": (0xDC, 0x96, 0x20),
    "b": (0xA8, 0x56, 0x12),
    "m": (0x6A, 0x28, 0x0E),
    # royal blue wrapped haft
    "R": (0x4A, 0x72, 0xB8),
    "r": (0x28, 0x40, 0x78),
    "k": (0x18, 0x22, 0x44),
    # luminous holy crystal core (bright aqua-white-gold glow)
    "C": (0xD8, 0xFC, 0xFF),
    "c": (0x62, 0xDC, 0xFF),
    "q": (0x24, 0x94, 0xDC),
    # warm holy smear inner edge
    "o": (0xFF, 0xFA, 0xE2),
}

# u = along haft (hand grip at u=0, head points +u); v = across haft (0 = centre line)
U0, V0 = 4, 7
TW, TH = 29, 15  # u -4..24, v -7..7

# Sculpted anime winged paladin great-hammerhead (u=13..23, v=-6..6 -> 11 cols x 13 rows)
# Flared golden angel-wing collar on the left (cols 0..1), beveled platinum strike blocks,
# bright gold trim bands, luminous cross crystal core, pointed golden apex spear-tip on right.
HEAD_U = 13
HEAD = [
    "...gWWWWL..",
    "..gGHHHHSD.",
    ".YGGgLLgSD.",
    "..gYLLSSDN.",
    "...GSLCSDN.",
    "..YGgYCWGY.",
    "..GggCCCGYG",
    "..YGgYCWGY.",
    "...GSLCSDN.",
    "..gYLLSSDN.",
    ".bGGgSSgDN.",
    "..bGLLLSDN.",
    "...mDDDDN..",
]


def build_template():
    t = [[None] * TW for _ in range(TH)]

    def put(u, v, ch):
        t[v + V0][u + U0] = PAL[ch]

    # Royal-blue wrapped steel haft (u=-2..14, v=-1..0) with bright gold rings
    for u in range(-2, 15):
        put(u, -1, "R")
        put(u, 0, "r")
    for u in (0, 4, 8, 11):
        put(u, -1, "G")
        put(u, 0, "g")
    # Pointed golden diamond pommel (u=-3..-2)
    put(-3, -1, "Y")
    put(-3, 0, "G")
    put(-3, 1, "g")
    put(-2, -2, "G")
    put(-2, -1, "Y")
    put(-2, 0, "g")
    put(-2, 1, "b")
    # Sculpted winged golden collar & great-hammerhead
    for j, row in enumerate(HEAD):
        for i, ch in enumerate(row):
            if ch != ".":
                put(HEAD_U + i, j - 6, ch)

    # 1 px crisp ink outline (4-neighbour)
    filled = [[c is not None for c in row] for row in t]
    for y in range(TH):
        for x in range(TW):
            if filled[y][x]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < TW and 0 <= ny < TH and filled[ny][nx]:
                    t[y][x] = INK
                    break
    return t


def stamp(cell, tmpl, hand, angle_deg):
    """Rotate `tmpl` about the grip into `cell` (64x56 RGBA). Nearest neighbour only."""
    th = math.radians(angle_deg)
    ca, sa = math.cos(th), math.sin(th)
    hx, hy = hand[0] + 0.5, hand[1] + 0.5
    h, w = cell.shape[:2]
    clipped = 0
    for y in range(h):
        for x in range(w):
            dx, dy = x + 0.5 - hx, y + 0.5 - hy
            u = dx * ca + dy * sa
            v = -dx * sa + dy * ca
            c = math.floor(u + U0)
            r = math.floor(v + V0)
            if 0 <= c < TW and 0 <= r < TH:
                px = tmpl[r][c]
                if px is not None:
                    cell[y, x] = (*px, 255)
    for r in range(TH):
        for c in range(TW):
            if tmpl[r][c] is None:
                continue
            u, v = c - U0 + 0.5, r - V0 + 0.5
            x = hx + u * ca - v * sa
            y = hy + u * sa + v * ca
            if not (0 <= x < w and 0 <= y < h):
                clipped += 1
    return clipped


# Dramatic golden-white holy anime slash crescent on attack smear frames
SMEAR = {
    ("attack", 2): dict(c=(1.0, -1.0), r_out=25.0, a0=166, a1=364, wmax=13.5),
    ("attack", 3): dict(c=(0.0, 0.0), r_out=25.5, a0=-92, a1=32, wmax=12.5),
}
RAMP = [(1.4, "b"), (2.8, "g"), (4.8, "G"), (7.4, "Y"), (9.8, "o")]


def draw_smear(cell, hand, p):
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
                # Bright leading anime white flash near the outer/front edge
                if prog[y, x] > 0.72 and d > 4.2:
                    col = "W"
                else:
                    col = "W"
                    for lim, ch in RAMP:
                        if d < lim:
                            col = ch
                            break
                cell[y, x] = (*PAL[col], 255)
    # 1 px crisp ink outline
    for y in range(h):
        for x in range(w):
            if mask[y, x]:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and mask[ny, nx]:
                    cell[y, x] = (*INK, 255)
                    break
    # Crisp 1-2px anime starlight sparks trailing off the arc
    for s_sp, r_off in ((0.28, 2.2), (0.52, -2.2), (0.76, 2.4)):
        ang = math.radians(a0 + (a1 - a0) * s_sp)
        rad = p["r_out"] + r_off
        sx = int(round(cx + math.cos(ang) * rad))
        sy = int(round(cy + math.sin(ang) * rad))
        if 1 <= sx < w - 1 and 1 <= sy < h - 1 and cell[sy, sx, 3] == 0:
            cell[sy, sx] = (*PAL["W"], 255)
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                if cell[sy + dy, sx + dx, 3] == 0:
                    cell[sy + dy, sx + dx] = (*PAL["Y"], 255)


def main():
    spec = json.loads((PACK / "character.json").read_text(encoding="utf-8"))
    cw, ch = spec["cell"]
    sw_main = np.array(Image.open(WEAPON / "sword.png").convert("RGBA"))
    sw_back = np.array(Image.open(WEAPON / "sword.back.png").convert("RGBA"))
    H, W = sw_main.shape[:2]
    out_main = np.zeros((H, W, 4), np.uint8)
    out_back = np.zeros((H, W, 4), np.uint8)
    tmpl = build_template()

    clipped_total = 0
    for act, a in spec["actions"].items():
        for i in range(a["frames"]):
            an = spec["anchors"][act][i]
            x0, y0 = i * cw, a["row"] * ch
            sl = (slice(y0, y0 + ch), slice(x0, x0 + cw))
            main_n = int((sw_main[sl][..., 3] > 0).sum())
            back_n = int((sw_back[sl][..., 3] > 0).sum())
            if main_n == 0 and back_n == 0:
                continue
            cm = np.zeros((ch, cw, 4), np.uint8)
            cb = np.zeros((ch, cw, 4), np.uint8)
            hand, ang = an["hand"], an["weaponAngle"]
            if an["smear"]:
                p = SMEAR[(act, i)]
                smear_target = cb if back_n > main_n else cm
                draw_smear(smear_target, hand, p)
            body_target = cm if main_n > 0 else cb
            clipped_total += stamp(body_target, tmpl, hand, ang)
            out_main[sl] = cm
            out_back[sl] = cb

    Image.fromarray(out_main, "RGBA").save(WEAPON / "hammer.png", optimize=True)
    Image.fromarray(out_back, "RGBA").save(WEAPON / "hammer.back.png", optimize=True)
    print("template pixels outside the cell:", clipped_total)
    print("wrote", WEAPON / "hammer.png", "and", WEAPON / "hammer.back.png")


if __name__ == "__main__":
    main()
