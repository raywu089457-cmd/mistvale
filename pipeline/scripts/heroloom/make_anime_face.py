#!/usr/bin/env python3
"""HeroLoom paper-doll face part: anime-style eyes for the paladin (聖騎士動漫臉).

Regenerates assets/heroloom/parts/face/anime.png from scratch, as code. The vendor face (parts/face/eyes.png)
is only read, never changed; every other class keeps it.

Why: the paladin wears the helmet, whose brim covers the top two rows of the vendor eyes (brow + highlight),
so only a 1 px strip of iris showed and the shaded nose pixel dominated the face. This part draws a taller
anime eye one row lower, so it sits right under the brim (and under the fringe when the helmet is off):

  * near eye 2x3 under a 3 px lash: white catch-light top-left, dark pupil, bright iris bottom;
  * far eye 1x3 by the profile edge;
  * no nose; a 1 px mouth on the jaw row; a 1 px blush under the near eye;
  * hurt frames (the vendor's closed-eye frames) get a squeezed ">" eye and a wincing 2 px mouth.

Placement: for every frame the stamp origin is (head bbox left + 6, head bbox top + 5) of body/base.head.png,
the same spot as the vendor eyes' brow row. Whether a frame is open or closed is read from eyes.png.

Colours: the eye pixels use the six `eye` ramp base colours, so the bake's exact-colour swap recolours them
(the paladin uses `blue`). Mouth (skin ramp #7a3a34, as in the vendor face) and blush are fixed colours.

Usage:  python pipeline/scripts/heroloom/make_anime_face.py [--preview]   (needs Pillow + numpy)
        --preview also writes output/anime-face/compare.png (vendor eyes vs anime, paladin with and without helmet).
Output: 512x448 RGBA, 8 columns x 8 rows of 64x56 cells, same layout as eyes.png.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
PACK = ROOT / "assets" / "heroloom"
FACE = PACK / "parts" / "face"

spec = json.loads((PACK / "character.json").read_text(encoding="utf-8"))
CW, CH = spec["cell"]
EYE = spec["palettes"]["eye"]["base"]  # dark → light: ink, pupil, iris dark, iris, iris light, white

COLOURS = {
    "K": EYE[0],   # lash / closed-eye line
    "1": EYE[1],   # pupil
    "2": EYE[2],   # iris shade
    "3": EYE[3],   # iris
    "4": EYE[4],   # iris glow (bottom)
    "W": EYE[5],   # catch-light
    "m": "#7a3a34",  # mouth (skin ramp, same as the vendor face)
    "p": "#ec9c8c",  # blush
}

# rows from the origin (head bbox left + 6, top + 5); "." = transparent
OPEN = [
    "......",
    "KKK..K",
    ".W1..1",
    ".21..2",
    ".34..3",
    ".p..m.",
]
HURT = [
    "......",
    "......",
    ".K....",
    "..K..K",
    ".K....",
    ".p.mm.",
]


def rgba(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)) + (255,)


def frames():
    """(row, col, origin_x, origin_y, closed) for every action frame."""
    eyes = np.array(Image.open(FACE / "eyes.png").convert("RGBA"))
    head = np.array(Image.open(PACK / "parts" / "body" / "base.head.png").convert("RGBA"))
    out = []
    for act, a in spec["actions"].items():
        for i in range(a["frames"]):
            box = np.s_[a["row"] * CH:(a["row"] + 1) * CH, i * CW:(i + 1) * CW]
            hy, hx = np.nonzero(head[box][..., 3])
            ey, ex = np.nonzero(eyes[box][..., 3])
            if not len(hx) or not len(ex):
                raise SystemExit(f"{act} {i}: no head or no vendor eyes in this frame")
            # vendor open eye = brow row over [white, iris]; closed (hurt) = brow row with nothing under it
            closed = eyes[box][ey.min() + 1, ex.min() + 1, 3] == 0
            out.append((a["row"], i, int(hx.min()) + 6, int(hy.min()) + 5, bool(closed)))
    return out


def build():
    sheet = np.zeros((CH * len(spec["actions"]), CW * spec["columns"], 4), np.uint8)
    n_open = n_closed = 0
    for row, col, ox, oy, closed in frames():
        stamp = HURT if closed else OPEN
        n_closed += closed
        n_open += not closed
        for r, line in enumerate(stamp):
            for c, ch in enumerate(line):
                if ch == ".":
                    continue
                x, y = ox + c, oy + r
                assert 0 <= x < CW and 0 <= y < CH, (row, col, x, y)
                sheet[row * CH + y, col * CW + x] = rgba(COLOURS[ch])
    out = FACE / "anime.png"
    Image.fromarray(sheet, "RGBA").save(out, optimize=True)
    print(f"wrote {out.relative_to(ROOT)}  ({n_open} open + {n_closed} hurt frames)")


# ---- preview (same layer order / exact-colour swap as the HeroLoom bake, docs/HEROLOOM.md 2.6) -----------
PALADIN = {"hair": "short", "hat": "helmet", "top": "armor", "bottom": "pants", "shoes": "boots",
           "shield": "buckler", "cape": "cape", "weapon": "hammer"}
COLORS = {"skin": "light", "hair": "blonde", "cloth": "blue", "leather": "white", "eye": "blue"}


def bake(parts, face):
    parts = dict(parts, body="base", face=face)
    img = Image.new("RGBA", (CW * spec["columns"], CH * len(spec["actions"])))
    for L in spec["layers"]:
        slot, layer = L["slot"], L["layer"]
        part = parts.get(slot)
        if not part:
            continue
        s = spec["slots"][slot]
        if slot == "hair" and layer == "main" and parts.get("hat") and \
                spec["slots"]["hat"]["parts"][parts["hat"]].get("coversHair"):
            layer = "under"
        rel = s["parts"][part]["layers"].get(layer)
        if not rel:
            continue
        a = np.array(Image.open(PACK / rel).convert("RGBA"))
        ramp = s["parts"][part].get("colorFrom") or s.get("color")
        if ramp:
            pal = spec["palettes"][ramp]
            src = [rgba(h)[:3] for h in pal["base"]]
            dst = [rgba(h)[:3] for h in pal["variants"][COLORS[ramp]]]
            o = a.copy()
            for b, v in zip(src, dst):
                m = (a[..., 0] == b[0]) & (a[..., 1] == b[1]) & (a[..., 2] == b[2]) & (a[..., 3] > 0)
                o[m, :3] = v
            a = o
        img.alpha_composite(Image.fromarray(a, "RGBA"))
    return img


def preview():
    out_dir = ROOT / "output" / "anime-face"
    out_dir.mkdir(parents=True, exist_ok=True)
    picks = [("idle", 0), ("walk", 1), ("attack", 3), ("hurt", 0), ("hurt", 1), ("jump", 2), ("cast", 1)]
    no_helmet = {k: v for k, v in PALADIN.items() if k != "hat"}
    Z, BG = 8, (60, 58, 72, 255)
    tiles = []
    for parts in (PALADIN, no_helmet):
        for face in ("eyes", "anime"):
            sheet = bake(parts, face)
            row = []
            for act, i in picks:
                a = spec["actions"][act]
                hx, hy = spec["anchors"][act][i]["head"]
                x, y = i * CW + hx, a["row"] * CH + hy
                cell = Image.new("RGBA", (18, 15), BG)
                cell.alpha_composite(sheet.crop((x - 9, y - 3, x + 9, y + 12)))
                row.append(cell.resize((18 * Z, 15 * Z), Image.NEAREST))
            tiles.append(row)
    gap = 6
    W = len(picks) * (18 * Z + gap) - gap
    H = len(tiles) * (15 * Z + gap) - gap
    canvas = Image.new("RGBA", (W, H), (20, 20, 20, 255))
    for r, row in enumerate(tiles):
        for c, t in enumerate(row):
            canvas.paste(t, (c * (18 * Z + gap), r * (15 * Z + gap)))
    canvas.save(out_dir / "compare.png")
    print(f"wrote {(out_dir / 'compare.png').relative_to(ROOT)}  (rows: helmet eyes/anime, no helmet eyes/anime)")


if __name__ == "__main__":
    build()
    if "--preview" in sys.argv:
        preview()
