#!/usr/bin/env python3
"""Per-class 精鐵 (craft-tier) HeroLoom sheets (2026-12-03).

使用者:「精鐵裝備設計改成依據不同職業而不同，要符合該職業會有的樣子」。
The blacksmith items stay the same (craft_helm / craft_chest / craft_legs / craft_boots / craft_staff), but what
they LOOK like now depends on who wears them (src/heroloom.js CRAFT_CLASS_LOOK). Every class gets its own 精鐵
version of its starter silhouette, re-forged in the craft tier's shared material language:

    mithril steel (cool white-blue silver) + cyan aether energy + bright gold

so the class still reads at a glance (ranger cap & quiver, witch hat & robe, halo & veil, horned war-crown & fur,
shinobi mask & scarf) while the tier reads as "upgraded steel". Paladin keeps the original astral-mithril knight
set (make_craft_gear.py craft_*), which already is a knight silhouette.

Source = the committed starter sheets under assets/heroloom/parts (make_starter_classes.py), so every one of the 39
animation cells is already tracked; this script only re-forges materials and adds a few tier accents.
Vendor sheets are never touched.

Usage:  python pipeline/scripts/heroloom/make_class_craft_gear.py [--out DIR] [--preview]
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import starter_templates as T  # noqa: E402
import make_craft_gear as C  # noqa: E402

ROOT = HERE.parents[2]
PACK = ROOT / "assets" / "heroloom"
spec = T.spec
CW, CH = T.CW, T.CH
SW, SH = CW * spec["columns"], CH * len(spec["actions"])
CP = C.PAL  # craft palette (mithril / gold / cyan aether)


def src(k):
    if k.startswith("#"):
        return T.rgb(k)
    if k.startswith("leather"):
        return T.rgb(spec["palettes"]["leather"]["base"][int(k[-1])])
    return T.PAL[k]


def table(*maps):
    out = {}
    for m in maps:
        for s, d in m.items():
            out[src(s)] = CP[d]
    return out


# ---- material re-forge tables (starter colour -> craft palette key) -----------------------------------------
GOLD = {"Y": "Y", "G": "G", "g": "g", "o": "b", "#dc9820": "G", "#70280c": "b"}
PEARL = {"H": "H", "L": "L", "S": "S", "D": "D", "N": "N"}
LEATHER_TO_MITHRIL = {"T": "L", "t": "S", "B": "D", "U": "N"}           # ranger leather -> blued mithril plate
LEATHER_TO_DARKSTEEL = {"T": "S", "t": "D", "B": "N", "U": "K"}         # berserker harness straps
IRON_BRIGHT = {"I": "H", "i": "L", "J": "S", "K": "D"}                  # berserker iron -> polished steel
IRON_DARK = {"I": "L", "i": "S", "J": "D", "K": "N"}                    # assassin obsidian -> night-blue steel
LEATHER_RAMP = {"leather0": "N", "leather1": "D", "leather2": "S", "leather3": "L", "leather4": "H", "leather5": "W"}
SKY_TO_CYAN = {"A": "E", "E": "C", "s": "c"}
CRIMSON_TO_CYAN = {"R": "Q", "r": "C", "q": "c", "Q": "q"}
GOLD_TO_SILVER = {"Y": "W", "G": "H", "g": "L", "o": "S", "#dc9820": "H", "#70280c": "S"}
IVORY_TO_MITHRIL = {"Z": "W", "O": "H", "X": "L", "j": "S"}
GEM_CYAN = {"G": "C", "g": "c"}  # brass studs/buckles become glowing cyan aether gems


def load(rel):
    return np.array(Image.open(PACK / "parts" / rel).convert("RGBA"))


def remap(sheet, tbl):
    out = sheet.copy()
    a = sheet[..., 3] > 0
    for s, d in tbl.items():
        sel = a & (sheet[..., 0] == s[0]) & (sheet[..., 1] == s[1]) & (sheet[..., 2] == s[2])
        out[sel, :3] = d
    return out


def for_each_frame():
    for act, a in spec["actions"].items():
        for i in range(a["frames"]):
            yield act, i, a["row"] * CH, i * CW


HEAD_REF = np.array(Image.open(PACK / "parts" / "body" / "base.head.png").convert("RGBA"))
_hy, _hx = np.nonzero(HEAD_REF[0:CH, 0:CW, 3])
HX0, HY0 = int(_hx.min()), int(_hy.min())
ARMOR_REF = np.array(Image.open(PACK / "parts" / "top" / "armor.png").convert("RGBA"))
_ay, _ax = np.nonzero(ARMOR_REF[0:CH, 0:CW, 3])
AX0, AY0 = int(_ax.min()), int(_ay.min())


def head_offsets(y0, x0):
    hy, hx = np.nonzero(HEAD_REF[y0:y0 + CH, x0:x0 + CW, 3])
    return int(hx.min()) - HX0, int(hy.min()) - HY0


def torso_offsets(y0, x0):
    ay, ax = np.nonzero(ARMOR_REF[y0:y0 + CH, x0:x0 + CW, 3])
    return int(ax.min()) - AX0, int(ay.min()) - AY0


def _sparkle(sheet, points, offs):
    out = sheet.copy()
    for act, i, y0, x0 in for_each_frame():
        dx, dy = offs(y0, x0)
        for (px, py, key) in points:
            x, y = px + dx, py + dy
            if 0 <= x < CW and 0 <= y < CH:
                cell = out[y0 + y, x0 + x]
                if cell[3] > 0 and tuple(cell[:3]) != T.INK:
                    out[y0 + y, x0 + x, :3] = CP[key]
    return out


def sparkle_head(sheet, points):
    """Stamp tiny cyan aether glints at idle[0] head-relative points, tracked to every frame's head, only onto
    pixels that already belong to the part (never grows the silhouette)."""
    return _sparkle(sheet, points, head_offsets)


def sparkle_torso(sheet, points):
    return _sparkle(sheet, points, torso_offsets)


def cyan_cuff(sheet):
    """Boots: the top non-ink row of every boot becomes a cyan aether cuff (craft tier signature, same as craft_boots)."""
    out = sheet.copy()
    for act, i, y0, x0 in for_each_frame():
        cell = out[y0:y0 + CH, x0:x0 + CW]
        solid = (cell[..., 3] > 0) & ~((cell[..., 0] == T.INK[0]) & (cell[..., 1] == T.INK[1]) & (cell[..., 2] == T.INK[2]))
        ys, xs = np.nonzero(solid)
        if not len(ys):
            continue
        # every separate boot (left/right columns) gets its own cuff on its own top row
        for x in np.unique(xs):
            col = ys[xs == x]
            top = int(col.min())
            # only treat as cuff if this column is part of a boot shaft (>= 3 px tall)
            if len(col) >= 3:
                cell[top, x, :3] = CP["C"]
    return out


# ---- per-class recipes: (craft part rel, starter part rel, remap tables, extra fn) ---------------------------
def recipes():
    R = []

    # 弓箭手 精鐵遊俠: blued-mithril plated ranger cap & jerkin, cyan aether plume / buckle gems / energy-fletched quiver
    arch_body = table(LEATHER_TO_MITHRIL, PEARL, GEM_CYAN, {"Y": "E", "o": "b"})
    R += [
        ("hat/craft_archer_hood.png", "hat/archer_hood.png", table(LEATHER_TO_MITHRIL, PEARL, GEM_CYAN), None),
        ("hat/craft_archer_hood.back.png", "hat/archer_hood.back.png",
         table({"R": "Q", "r": "C", "q": "c", "Y": "E", "g": "c"}), None),
        ("top/craft_archer_vest.png", "top/archer_vest.png", arch_body, None),
        ("top/craft_archer_vest.front.png", "top/archer_vest.front.png", arch_body, None),
        ("top/craft_archer_vest.back.png", "top/archer_vest.back.png", arch_body, None),
        ("back/craft_archer_quiver.png", "back/archer_quiver.png",
         table(LEATHER_TO_MITHRIL, GOLD, {"Z": "Q", "O": "C", "W": "E"}), None),
        ("bottom/craft_archer_legs.png", "bottom/archer_legs.png", table(LEATHER_TO_MITHRIL), None),
        ("shoes/craft_archer_boots.png", "shoes/archer_boots.png", table(LEATHER_RAMP, GOLD), cyan_cuff),
    ]

    # 魔法師 精鐵大魔導: silver-mithril trimmed witch hat & robe, cyan aether gems + rune glints on cone & robe skirt
    sorc_body = table(GOLD_TO_SILVER, {"P": "C", "p": "Q"})
    sorc_glints = [(20, 17, "Q"), (19, 21, "C"), (22, 23, "C"), (17, 24, "Q")]
    robe_glints = [(21, 44, "C"), (26, 45, "Q"), (23, 47, "C"), (28, 47, "C"), (20, 41, "Q")]
    R += [
        ("hat/craft_sorc_hat.png", "hat/sorc_hat.png", table(GOLD_TO_SILVER, {"P": "C"}),
         lambda s: sparkle_head(s, sorc_glints)),
        ("hat/craft_sorc_hat.back.png", "hat/sorc_hat.back.png", {}, None),
        ("top/craft_sorc_robe.png", "top/sorc_robe.png", sorc_body, lambda s: sparkle_torso(s, robe_glints)),
        ("top/craft_sorc_robe.front.png", "top/sorc_robe.front.png", sorc_body, None),
        ("top/craft_sorc_robe.back.png", "top/sorc_robe.back.png", sorc_body, None),
        ("shoes/craft_sorc_boots.png", "shoes/sorc_boots.png", table({"M": "D", "V": "S", "p": "L"}, GOLD), cyan_cuff),
    ]

    # 祭司 精鐵聖騎修女: blued-mithril plated vestments, silver-white mithril veil, gold kept for halo & holy cross,
    # sky-blue -> cyan aether; staff re-forged in silver mithril with a cyan core (clean weapon-only attack frames)
    pri_robe = table({"Z": "H", "O": "L", "X": "S", "j": "D"}, SKY_TO_CYAN, GOLD)
    pri_veil = table(IVORY_TO_MITHRIL, SKY_TO_CYAN, GOLD)
    pri_staff = table(IVORY_TO_MITHRIL, SKY_TO_CYAN, GOLD_TO_SILVER, PEARL)
    R += [
        ("hat/craft_priest_veil.png", "hat/priest_veil.png", pri_veil, None),
        ("hat/craft_priest_veil.back.png", "hat/priest_veil.back.png", pri_veil, None),
        ("top/craft_priest_robe.png", "top/priest_robe.png", pri_robe, None),
        ("top/craft_priest_robe.front.png", "top/priest_robe.front.png", pri_robe, None),
        ("top/craft_priest_robe.back.png", "top/priest_robe.back.png", pri_robe, None),
        ("shoes/craft_priest_boots.png", "shoes/priest_boots.png", pri_robe, cyan_cuff),
        ("weapon/craft_priest_staff.png", "weapon/priest_staff.png", pri_staff, None),
        ("weapon/craft_priest_staff.back.png", "weapon/priest_staff.back.png", pri_staff, None),
    ]

    # 狂戰士 精鐵戰鬼: polished-steel horned war-crown & spiked pauldron, cyan war-rune, crimson rage sash & fur kept
    bz_body = table(IRON_BRIGHT, LEATHER_TO_DARKSTEEL, PEARL, GEM_CYAN)
    R += [
        ("hat/craft_berserk_helm.png", "hat/berserk_helm.png",
         table(IRON_BRIGHT, PEARL, {"R": "Q", "r": "C", "q": "c"}), None),
        ("hat/craft_berserk_helm.back.png", "hat/berserk_helm.back.png", {}, None),
        ("top/craft_berserk_armor.png", "top/berserk_armor.png", bz_body, None),
        ("top/craft_berserk_armor.front.png", "top/berserk_armor.front.png", bz_body, None),
        ("top/craft_berserk_armor.back.png", "top/berserk_armor.back.png", bz_body, None),
        ("bottom/craft_berserk_legs.png", "bottom/berserk_legs.png", table(IRON_BRIGHT, PEARL), None),
        ("shoes/craft_berserk_boots.png", "shoes/berserk_boots.png", table(IRON_BRIGHT, PEARL), cyan_cuff),
    ]

    # 刺客 精鐵影忍: night-blue steel shinobi plate & vest, crimson replaced by cyan aether (mask rim, sash, scarf)
    as_body = table(IRON_DARK, CRIMSON_TO_CYAN, {"H": "W"})
    R += [
        ("hat/craft_assn_mask.png", "hat/assn_mask.png", as_body, None),
        ("hat/craft_assn_mask.back.png", "hat/assn_mask.back.png", as_body, None),
        ("top/craft_assn_garb.png", "top/assn_garb.png", as_body, None),
        ("top/craft_assn_garb.front.png", "top/assn_garb.front.png", as_body, None),
        ("top/craft_assn_garb.back.png", "top/assn_garb.back.png", as_body, None),
        ("cape/craft_assn_scarf.png", "cape/assn_scarf.png", table(CRIMSON_TO_CYAN), None),
        ("bottom/craft_assn_legs.png", "bottom/assn_legs.png", as_body, None),
        ("shoes/craft_assn_boots.png", "shoes/assn_boots.png", table(IRON_DARK), cyan_cuff),
    ]
    return R


def build(dest):
    n = 0
    for out_rel, src_rel, tbl, extra in recipes():
        sheet = load(src_rel)
        assert sheet.shape[:2] == (SH, SW), f"{src_rel} is {sheet.shape}"
        out = remap(sheet, tbl) if tbl else sheet.copy()
        if extra:
            out = extra(out)
        p = Path(dest) / "parts" / out_rel
        p.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(out, "RGBA").save(p)
        n += 1
    print(f"wrote {n} per-class 精鐵 sheets under {Path(dest) / 'parts'}")
    return n


# ---- preview: starter vs per-class craft, 6 classes x 5 poses -------------------------------------------------
COVERS = {"helmet", "wizard", "craft_helm", "paladin_helm", "archer_hood", "sorc_hat", "craft_archer_hood", "craft_sorc_hat"}


def bake(parts_map, colors, dest):
    img = Image.new("RGBA", (SW, SH))
    for L in spec["layers"]:
        slot, layer = L["slot"], L["layer"]
        part = parts_map.get(slot)
        if not part:
            continue
        if slot == "hair" and layer == "main" and parts_map.get("hat") in COVERS:
            layer = "under"
        p = Path(dest) / "parts" / slot / f"{part}{'' if layer == 'main' else '.' + layer}.png"
        if not p.exists():
            continue
        a = np.array(Image.open(p).convert("RGBA"))
        ramp = spec["slots"][slot].get("color")
        if ramp and colors.get(ramp):
            pal = spec["palettes"][ramp]
            tm = {T.rgb(h): T.rgb(d) for h, d in zip(pal["base"], pal["variants"][colors[ramp]])}
            a = remap(a, tm)
        img.alpha_composite(Image.fromarray(a, "RGBA"))
    return img


CLASSES = [
    ("paladin", {"skin": "light", "hair": "blonde", "cloth": "blue", "leather": "white", "eye": "blue"},
     {"hair": "anime_short", "face": "anime", "body": "base", "hat": "paladin_helm", "top": "paladin_armor", "bottom": "paladin_greaves",
      "shoes": "paladin_boots", "cape": "paladin_cape", "shield": "paladin_shield", "weapon": "hammer"},
     {"hair": "anime_short", "face": "anime", "body": "base", "hat": "craft_helm", "top": "craft_armor", "bottom": "craft_greaves",
      "shoes": "craft_boots", "cape": "paladin_cape", "shield": "paladin_shield", "weapon": "craft_hammer"},
     [("idle", 0), ("walk", 2), ("attack", 2), ("attack", 3), ("cast", 2)]),
    ("archer", {"skin": "light", "hair": "brown", "cloth": "green", "leather": "brown", "eye": "brown"},
     {"hair": "anime_short", "face": "anime", "body": "base", "hat": "archer_hood", "back": "archer_quiver", "top": "archer_vest",
      "bottom": "archer_legs", "shoes": "archer_boots", "cape": "archer_cape", "weapon": "archer_bow"},
     {"hair": "anime_short", "face": "anime", "body": "base", "hat": "craft_archer_hood", "back": "craft_archer_quiver", "top": "craft_archer_vest",
      "bottom": "craft_archer_legs", "shoes": "craft_archer_boots", "cape": "archer_cape", "weapon": "craft_bow"},
     [("idle", 0), ("walk", 2), ("shoot", 1), ("shoot", 3), ("jump", 2)]),
    ("sorcerer", {"skin": "light", "hair": "silver", "cloth": "purple", "leather": "brown", "eye": "violet"},
     {"hair": "anime_long", "face": "anime", "body": "base", "hat": "sorc_hat", "top": "sorc_robe", "shoes": "sorc_boots", "cape": "sorc_cape", "weapon": "sorc_staff"},
     {"hair": "anime_long", "face": "anime", "body": "base", "hat": "craft_sorc_hat", "top": "craft_sorc_robe", "shoes": "craft_sorc_boots", "cape": "sorc_cape", "weapon": "craft_staff"},
     [("idle", 0), ("walk", 2), ("attack", 2), ("cast", 2), ("jump", 2)]),
    ("priest", {"skin": "light", "hair": "blonde", "cloth": "white", "leather": "white", "eye": "blue"},
     {"hair": "anime_long", "face": "anime", "body": "base", "hat": "priest_veil", "top": "priest_robe", "shoes": "priest_boots", "cape": "priest_cape", "weapon": "priest_staff"},
     {"hair": "anime_long", "face": "anime", "body": "base", "hat": "craft_priest_veil", "top": "craft_priest_robe", "shoes": "craft_priest_boots", "cape": "priest_cape", "weapon": "craft_priest_staff"},
     [("idle", 0), ("walk", 2), ("attack", 2), ("cast", 2), ("jump", 2)]),
    ("berserker", {"skin": "tan", "hair": "red", "cloth": "yellow", "leather": "brown", "eye": "red"},
     {"hair": "anime_spiky", "face": "anime", "body": "base", "hat": "berserk_helm", "top": "berserk_armor", "bottom": "berserk_legs",
      "shoes": "berserk_boots", "cape": "berserk_cape", "weapon": "berserk_sword"},
     {"hair": "anime_spiky", "face": "anime", "body": "base", "hat": "craft_berserk_helm", "top": "craft_berserk_armor", "bottom": "craft_berserk_legs",
      "shoes": "craft_berserk_boots", "cape": "berserk_cape", "weapon": "craft_sword"},
     [("idle", 0), ("walk", 2), ("attack", 2), ("attack", 3), ("jump", 2)]),
    ("assassin", {"skin": "tan", "hair": "black", "cloth": "black", "leather": "black", "eye": "green"},
     {"hair": "anime_ponytail", "face": "anime", "body": "base", "hat": "assn_mask", "top": "assn_garb", "bottom": "assn_legs",
      "shoes": "assn_boots", "cape": "assn_scarf", "weapon": "assn_dagger"},
     {"hair": "anime_ponytail", "face": "anime", "body": "base", "hat": "craft_assn_mask", "top": "craft_assn_garb", "bottom": "craft_assn_legs",
      "shoes": "craft_assn_boots", "cape": "craft_assn_scarf", "weapon": "craft_dagger"},
     [("idle", 0), ("walk", 2), ("attack", 2), ("thrust", 2), ("jump", 2)]),
]


def preview(dest):
    out_dir = ROOT / "output" / "class-craft"
    out_dir.mkdir(parents=True, exist_ok=True)
    Z, gap = 3, 4
    cols = 5
    W = cols * (CW * Z + gap) + gap
    H = len(CLASSES) * 2 * (CH * Z + gap) + gap
    canvas = Image.new("RGBA", (W, H), (30, 28, 40, 255))
    row = 0
    for cid, colors, starter, craft, poses in CLASSES:
        for k, parts in enumerate((starter, craft)):
            sheet = bake(parts, colors, dest)
            for ci, (act, fi) in enumerate(poses):
                a = spec["actions"][act]
                cell = sheet.crop((fi * CW, a["row"] * CH, fi * CW + CW, a["row"] * CH + CH)).resize((CW * Z, CH * Z), Image.NEAREST)
                bg = Image.new("RGBA", cell.size, (44, 42, 56, 255) if k == 0 else (40, 52, 72, 255))
                bg.alpha_composite(cell)
                canvas.alpha_composite(bg, (gap + ci * (CW * Z + gap), gap + row * (CH * Z + gap)))
            row += 1
    p = out_dir / "starter-vs-craft.png"
    canvas.save(p)
    print(f"wrote {p.relative_to(ROOT)} (each class: top row = starter, bottom row = per-class 精鐵)")


if __name__ == "__main__":
    dest = Path(sys.argv[sys.argv.index("--out") + 1]).resolve() if "--out" in sys.argv else PACK
    build(dest)
    if "--preview" in sys.argv:
        preview(dest)
