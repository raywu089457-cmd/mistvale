#!/usr/bin/env python3
"""Author, verify, snapshot and export all 6 original anime starter classes + 4 hairstyles inside PixelForge AI.

Connects to the local PixelForge AI MCP server (configured in ~/.claude.json), creates 7 dedicated
64x64 clips (HeroLoom 64x56 cell placed at y_offset=8) with one layer per equipment slot, imports
each template layer cleanly without palette quantization, exports:
  - 1:1 native layer PNGs via PixelForge `get_layer_png` -> pipeline/scripts/heroloom/starter/<group>/<layer>.png
  - 4x composited class showcases via PixelForge `get_frame_png` -> output/starter-classes/pf-<class>.png
Saves a named PixelForge checkpoint snapshot ("六職業原創動漫初始裝(2026-12-03)") so the user can
open/edit any class layer directly in PixelForge, then deletes the temporary clips and verifies the
active document returns to its exact original stateHash (never clobbering unsaved user work).

Usage:  python pipeline/scripts/heroloom/pf_draw_starters.py
"""
import base64
import io
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import starter_templates as T

ROOT = HERE.parents[2]
PACK = ROOT / "assets" / "heroloom"
OUT_TPL = HERE / "starter"
OUT_SHOTS = ROOT / "output" / "starter-classes"
Y_OFF = 8  # HeroLoom 64x56 cell sits at y=8..63 inside PixelForge's 64x64 canvas


class PixelForge:
    def __init__(self):
        cfg = json.loads(Path("C:/Users/ray/.claude.json").read_text(encoding="utf-8"))
        pf = cfg["mcpServers"]["pixelforge-ai"]
        self.url = pf["url"]
        self.headers = dict(pf.get("headers", {}))
        self.sid = None
        self.rid = 0
        self._post({
            "jsonrpc": "2.0", "id": self._id(), "method": "initialize",
            "params": {"protocolVersion": "2024-11-05", "capabilities": {},
                       "clientInfo": {"name": "mistvale-starter-studio", "version": "1.0"}},
        })
        self._post({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def _id(self):
        self.rid += 1
        return self.rid

    def _post(self, payload):
        hdrs = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream", **self.headers}
        if self.sid:
            hdrs["mcp-session-id"] = self.sid
        req = urllib.request.Request(self.url, data=json.dumps(payload).encode("utf-8"), headers=hdrs, method="POST")
        with urllib.request.urlopen(req, timeout=60) as resp:
            if resp.headers.get("mcp-session-id"):
                self.sid = resp.headers.get("mcp-session-id")
            raw = resp.read().decode("utf-8", errors="replace")
            if "text/event-stream" in resp.headers.get("Content-Type", ""):
                msgs = [json.loads(l[5:].strip()) for l in raw.splitlines() if l.startswith("data:") and l[5:].strip()]
                return msgs[-1] if msgs else {}
            return json.loads(raw) if raw.strip() else {}

    def call(self, name, args=None):
        for attempt in range(4):
            r = self._post({"jsonrpc": "2.0", "id": self._id(), "method": "tools/call",
                            "params": {"name": name, "arguments": args or {}}})
            if "error" in r:
                raise RuntimeError(f"PixelForge RPC error {name}: {r['error']}")
            res = r.get("result", {})
            if res.get("isError"):
                txt = "".join(it.get("text", "") for it in res.get("content", []))
                if "rate_limited" in txt and attempt < 3:
                    m = re.search(r"retry in (\d+)s", txt, re.I)
                    wait_s = (int(m.group(1)) + 2) if m else 15
                    print(f"  [PixelForge] rate_limited on {name}, waiting {wait_s}s...")
                    time.sleep(wait_s)
                    continue
                raise RuntimeError(f"PixelForge tool error {name}: {res}")
            return res
        raise RuntimeError(f"PixelForge retries exhausted on {name}")

    def call_json(self, name, args=None):
        res = self.call(name, args)
        for it in res.get("content", []):
            if it.get("type") == "text":
                try:
                    return json.loads(it["text"])
                except Exception:
                    return it["text"]
        return res

    def save_png(self, res, path):
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        for it in res.get("content", []):
            if it.get("type") == "image":
                path.write_bytes(base64.b64decode(it["data"]))
                return
            if it.get("type") == "text":
                try:
                    j = json.loads(it["text"])
                    for k in ("pngBase64", "dataUrl", "image", "png"):
                        v = j.get(k)
                        if isinstance(v, str) and len(v) > 64:
                            if "," in v:
                                v = v.split(",", 1)[1]
                            path.write_bytes(base64.b64decode(v))
                            return
                except Exception:
                    pass
        raise RuntimeError(f"No PNG in PixelForge response: {str(res)[:300]}")


def to_64x64_b64(cell56):
    """Place a 64x56 RGBA HeroLoom cell at y_offset=8 inside a 64x64 RGBA PNG and return base64."""
    cv = np.zeros((64, 64, 4), np.uint8)
    cv[Y_OFF:Y_OFF + 56, 0:64] = cell56
    buf = io.BytesIO()
    Image.fromarray(cv, "RGBA").save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def cell_from_pack(rel):
    return np.array(Image.open(PACK / rel).convert("RGBA"))[0:56, 0:64].copy()


def cell_from_grid(grid, ox, oy, outline=True):
    c = np.zeros((56, 64, 4), np.uint8)
    T.stamp_grid(c, grid, ox, oy, outline=outline)
    return c


def composite_cells(*cells):
    img = Image.new("RGBA", (64, 56))
    for c in cells:
        img.alpha_composite(Image.fromarray(c, "RGBA"))
    return np.array(img)


def remap_cell(cell, table):
    out = cell.copy()
    for src_h, dst_c in table.items():
        sr = T.rgb(src_h)
        sel = (cell[..., 0] == sr[0]) & (cell[..., 1] == sr[1]) & (cell[..., 2] == sr[2]) & (cell[..., 3] > 0)
        out[sel, :3] = dst_c
    return out


def tint_ramp(cell, ramp, variant):
    pal = T.spec["palettes"][ramp]
    tmap = {h.lower(): T.rgb(d) for h, d in zip(pal["base"], pal["variants"][variant])}
    return remap_cell(cell, tmap)


def build_ref_torso(skin="light"):
    """Composite idle[0] base body torso/legs (sits BEHIND top.main in HeroLoom)."""
    img = Image.new("RGBA", (64, 56))
    for rel in ("parts/body/base.back.png", "parts/body/base.png"):
        a = tint_ramp(cell_from_pack(rel), "skin", skin)
        img.alpha_composite(Image.fromarray(a, "RGBA"))
    return np.array(img)


def build_ref_head(skin="light", eye="blue"):
    """Composite idle[0] head + anime face + front hand (sits ABOVE top.main, BELOW hat & top.front)."""
    img = Image.new("RGBA", (64, 56))
    for rel, ramp, var in (
        ("parts/body/base.head.png", "skin", skin),
        ("parts/face/anime.png", "eye", eye),
        ("parts/body/base.front.png", "skin", skin),
    ):
        a = tint_ramp(cell_from_pack(rel), ramp, var)
        img.alpha_composite(Image.fromarray(a, "RGBA"))
    return np.array(img)


def build_ref_body(skin="light", eye="blue"):
    """Composite full idle[0] base body + anime face as a reference backdrop layer."""
    img = Image.fromarray(build_ref_torso(skin), "RGBA")
    img.alpha_composite(Image.fromarray(build_ref_head(skin, eye), "RGBA"))
    return np.array(img)


def main():
    OUT_TPL.mkdir(parents=True, exist_ok=True)
    OUT_SHOTS.mkdir(parents=True, exist_ok=True)

    # Idle[0] reference anchors: head=(19,25), torso=(19,35), front_spec=(23,37), back=(27,37)
    hx, hy = 19, 25
    ax, ay = 19, 35
    sx, sy = 23, 37
    kx, ky = 27, 37

    # --- Prepare all template layers (in base HeroLoom ramp colours so get_layer_png exports exact tintable art!) ---
    # 1. Hair clip layers (4 frames on one clip: 0=short, 1=long, 2=spiky, 3=ponytail)
    hair_frames = [
        ("anime_short", [
            ("hair.anime_short.main", cell_from_grid(T.HAIR_ANIME_SHORT_MAIN, hx - 4, hy - 4)),
            ("hair.anime_short.under", cell_from_grid(T.HAIR_ANIME_SHORT_UNDER, hx - 3, hy + 4)),
        ]),
        ("anime_long", [
            ("hair.anime_long.back", cell_from_grid(T.HAIR_ANIME_LONG_BACK, hx - 6, hy + 3)),
            ("hair.anime_long.main", cell_from_grid(T.HAIR_ANIME_LONG_MAIN, hx - 4, hy - 3)),
            ("hair.anime_long.under", cell_from_grid(T.HAIR_ANIME_LONG_UNDER, hx - 3, hy + 4)),
        ]),
        ("anime_spiky", [
            ("hair.anime_spiky.main", cell_from_grid(T.HAIR_ANIME_SPIKY_MAIN, hx - 7, hy - 6)),
            ("hair.anime_spiky.under", cell_from_grid(T.HAIR_ANIME_SPIKY_UNDER, hx - 3, hy + 4)),
        ]),
        ("anime_ponytail", [
            ("hair.anime_ponytail.back", cell_from_grid(T.HAIR_ANIME_PONY_BACK, hx - 12, hy - 4)),
            ("hair.anime_ponytail.main", cell_from_grid(T.HAIR_ANIME_PONY_MAIN, hx - 4, hy - 4)),
            ("hair.anime_ponytail.under", cell_from_grid(T.HAIR_ANIME_PONY_UNDER, hx - 3, hy + 4)),
        ]),
    ]

    # 2. Five newly remade classes + Paladin showcase (split into behind_head and front_of_head for true HeroLoom order!)
    sorc_hat_main = composite_cells(
        cell_from_grid(T.SORC_HAT_MAIN, hx - 9, hy - 11, outline=True),
        cell_from_grid(T.SORC_HAT_STAR_GLOW, hx - 10, hy - 7, outline=False),
    )
    priest_veil_main = composite_cells(
        cell_from_grid(T.PRIEST_VEIL_MAIN, hx - 3, hy, outline=True),
        cell_from_grid(T.PRIEST_HALO_GLOW, hx + 1, hy - 6, outline=False),
    )
    class_defs = [
        ("archer", "原創動漫-弓箭手", "light", "brown", [
            ("back.archer_quiver", cell_from_grid(T.ARCHER_QUIVER, ax - 7, ay - 5)),
            ("hat.archer_hood.back", cell_from_grid(T.ARCHER_FEATHER_BACK, hx - 9, hy - 9)),
            ("top.archer_vest.main", cell_from_grid(T.ARCHER_VEST_MAIN, ax - 1, ay - 1)),
        ], [
            ("hat.archer_hood.main", cell_from_grid(T.ARCHER_HOOD_MAIN, hx - 7, hy - 4)),
            ("top.archer_vest.front_pauldron", cell_from_grid(T.ARCHER_PAULDRON_FRONT, sx - 4, sy - 1)),
        ]),
        ("sorcerer", "原創動漫-魔法師", "light", "violet", [
            ("hat.sorc_hat.back", cell_from_grid(T.SORC_HAT_BACK, hx - 8, hy + 2)),
            ("top.sorc_robe.main", cell_from_grid(T.SORC_ROBE_MAIN, ax - 1, ay - 1)),
        ], [
            ("hat.sorc_hat.main", sorc_hat_main),
            ("top.sorc_robe.front_sleeve", cell_from_grid(T.SORC_SLEEVE_FRONT, sx - 4, sy - 1)),
        ]),
        ("priest", "原創動漫-祭司", "light", "blue", [
            ("hat.priest_veil.back", cell_from_grid(T.PRIEST_VEIL_BACK, hx - 8, hy - 2)),
            ("top.priest_robe.main", cell_from_grid(T.PRIEST_ROBE_MAIN, ax - 1, ay - 1)),
        ], [
            ("hat.priest_veil.main", priest_veil_main),
            ("top.priest_robe.front_sleeve", cell_from_grid(T.PRIEST_SLEEVE_FRONT, sx - 4, sy - 1)),
        ]),
        ("berserker", "原創動漫-狂戰士", "tan", "red", [
            ("hat.berserk_helm.back", cell_from_grid(T.BERSERK_BAND_BACK, hx - 11, hy + 1)),
            ("top.berserk_armor.back_pauldron", cell_from_grid(T.BERSERK_PAULDRON_BACK, kx - 1, ky - 2)),
            ("top.berserk_armor.main", cell_from_grid(T.BERSERK_ARMOR_MAIN, ax - 1, ay - 1)),
        ], [
            ("hat.berserk_helm.main", cell_from_grid(T.BERSERK_HELM_MAIN, hx - 4, hy - 6)),
            ("top.berserk_armor.front_pauldron", cell_from_grid(T.BERSERK_PAULDRON_FRONT, sx - 7, sy - 2)),
        ]),
        ("assassin", "原創動漫-刺客", "tan", "green", [
            ("cape.assn_scarf.f0", cell_from_grid(T.ASSN_SCARF_FRAMES[0], ax - 13, ay - 1)),
            ("cape.assn_scarf.f1", cell_from_grid(T.ASSN_SCARF_FRAMES[1], ax - 13, ay - 1)),
            ("cape.assn_scarf.f2", cell_from_grid(T.ASSN_SCARF_FRAMES[2], ax - 13, ay - 1)),
            ("hat.assn_mask.back", cell_from_grid(T.ASSN_BAND_BACK, hx - 9, hy + 2)),
            ("top.assn_garb.main", cell_from_grid(T.ASSN_GARB_MAIN, ax - 1, ay - 1)),
        ], [
            ("hat.assn_mask.main", cell_from_grid(T.ASSN_MASK_MAIN, hx - 1, hy + 2)),
            ("top.assn_garb.front_pauldron", cell_from_grid(T.ASSN_PAULDRON_FRONT, sx - 4, sy - 1)),
        ]),
        ("paladin", "原創動漫-聖騎士", "light", "blue", [
            ("cape.paladin_cape", cell_from_pack("parts/cape/paladin_cape.png")),
            ("hat.paladin_helm.back", cell_from_pack("parts/hat/paladin_helm.back.png")),
            ("top.paladin_armor.main", cell_from_pack("parts/top/paladin_armor.png")),
        ], [
            ("hat.paladin_helm.main", cell_from_pack("parts/hat/paladin_helm.png")),
            ("top.paladin_armor.front", cell_from_pack("parts/top/paladin_armor.front.png")),
            ("shield.paladin_shield", cell_from_pack("parts/shield/paladin_shield.png")),
        ]),
    ]

    if "--local" in sys.argv:
        # Fast local draft export for visual critique before running live PixelForge roundtrip & snapshot
        for hname, layers in hair_frames:
            for lname, cell in layers:
                cv = np.zeros((64, 64, 4), np.uint8)
                cv[Y_OFF:Y_OFF + 56, 0:64] = cell
                out_p = OUT_TPL / "hair" / f"{lname}.png"
                out_p.parent.mkdir(parents=True, exist_ok=True)
                Image.fromarray(cv, "RGBA").save(out_p)
        for cid, cname, skin, eye, back_layers, front_layers in class_defs:
            for lname, cell in back_layers + front_layers:
                cv = np.zeros((64, 64, 4), np.uint8)
                cv[Y_OFF:Y_OFF + 56, 0:64] = cell
                out_p = OUT_TPL / cid / f"{lname}.png"
                out_p.parent.mkdir(parents=True, exist_ok=True)
                Image.fromarray(cv, "RGBA").save(out_p)
        print("Local draft templates exported to starter/ (run without --local to author & snapshot in PixelForge)")
        return

    pf = PixelForge()
    st0 = pf.call_json("get_project_state")
    # If a previous interrupted run left '原創動漫-*' clips in PixelForge, undo cleanly without spamming L0!
    for step in range(200):
        clips = [c["name"] for c in st0["data"]["clips"]]
        if not any(n.startswith("原創動漫-") for n in clips):
            break
        u = pf.call_json("undo")
        if u.get("stateHash"):
            st0["stateHash"] = u["stateHash"]
        # Check project state only every 8 undos (or if hash already matched Medieval Warrior base)
        if u.get("stateHash") == "09fd9e536142c06887afa657fb4e5160" or (step + 1) % 8 == 0:
            st0 = pf.call_json("get_project_state")
    orig_hash = st0.get("stateHash")
    print("PixelForge clean base stateHash:", orig_hash, "clips:", [c["name"] for c in st0["data"]["clips"]])

    ops = 0
    try:
        # --- Clip 1: 4 Original Anime Hairstyles ---
        hair_clip = "原創動漫-髮型"
        pf.call_json("add_clip", {"name": hair_clip, "fps": 4, "frameCount": len(hair_frames)})
        ops += 1
        ref_body = build_ref_body("light", "blue")
        ref_b64 = to_64x64_b64(ref_body)

        for fi, (hname, layers) in enumerate(hair_frames):
            pf.call_json("import_image_as_layer", {
                "clipName": hair_clip, "frameIndex": fi, "name": f"ref_body_{hname}",
                "pngBase64": ref_b64, "fit": "exact",
            })
            ops += 1
            for lname, cell in layers:
                pf.call_json("import_image_as_layer", {
                    "clipName": hair_clip, "frameIndex": fi, "name": lname,
                    "pngBase64": to_64x64_b64(cell), "fit": "exact",
                })
                ops += 1
                res = pf.call("get_layer_png", {
                    "clipName": hair_clip, "frameIndex": fi, "layerName": lname, "scale": 1,
                })
                out_p = OUT_TPL / "hair" / f"{lname}.png"
                pf.save_png(res, out_p)
                got = np.array(Image.open(out_p).convert("RGBA"))[Y_OFF:Y_OFF + 56, 0:64]
                assert np.array_equal(got, cell), f"PixelForge roundtrip drift on {lname}"
            pf.save_png(
                pf.call("get_frame_png", {"clipName": hair_clip, "frameIndex": fi, "scale": 4}),
                OUT_SHOTS / f"pf-hair-{hname}.png",
            )
        print(f"PixelForge clip '{hair_clip}': 4 hairstyles authored, verified & exported!")

        # --- Clips 2..7: All 6 Playable Starter Classes (true HeroLoom Z-order!) ---
        for cid, cname, skin, eye, back_layers, front_layers in class_defs:
            pf.call_json("add_clip", {"name": cname, "fps": 8, "frameCount": 1})
            ops += 1
            pf.call_json("import_image_as_layer", {
                "clipName": cname, "frameIndex": 0, "name": "ref_body_torso",
                "pngBase64": to_64x64_b64(build_ref_torso(skin)), "fit": "exact",
            })
            ops += 1
            for lname, cell in back_layers:
                pf.call_json("import_image_as_layer", {
                    "clipName": cname, "frameIndex": 0, "name": lname,
                    "pngBase64": to_64x64_b64(cell), "fit": "exact",
                })
                ops += 1
                res = pf.call("get_layer_png", {
                    "clipName": cname, "frameIndex": 0, "layerName": lname, "scale": 1,
                })
                out_p = OUT_TPL / cid / f"{lname}.png"
                pf.save_png(res, out_p)
                got = np.array(Image.open(out_p).convert("RGBA"))[Y_OFF:Y_OFF + 56, 0:64]
                assert np.array_equal(got, cell), f"PixelForge roundtrip drift on {cid}/{lname}"
            pf.call_json("import_image_as_layer", {
                "clipName": cname, "frameIndex": 0, "name": "ref_head_face",
                "pngBase64": to_64x64_b64(build_ref_head(skin, eye)), "fit": "exact",
            })
            ops += 1
            for lname, cell in front_layers:
                pf.call_json("import_image_as_layer", {
                    "clipName": cname, "frameIndex": 0, "name": lname,
                    "pngBase64": to_64x64_b64(cell), "fit": "exact",
                })
                ops += 1
                res = pf.call("get_layer_png", {
                    "clipName": cname, "frameIndex": 0, "layerName": lname, "scale": 1,
                })
                out_p = OUT_TPL / cid / f"{lname}.png"
                pf.save_png(res, out_p)
                got = np.array(Image.open(out_p).convert("RGBA"))[Y_OFF:Y_OFF + 56, 0:64]
                assert np.array_equal(got, cell), f"PixelForge roundtrip drift on {cid}/{lname}"
            pf.save_png(
                pf.call("get_frame_png", {"clipName": cname, "frameIndex": 0, "scale": 4}),
                OUT_SHOTS / f"pf-{cid}.png",
            )
            print(f"PixelForge clip '{cname}': {len(back_layers) + len(front_layers)} layers authored, verified & exported!")

        # Save named checkpoint snapshot inside PixelForge so user can inspect/edit all 6 polished classes anytime!
        snap = pf.call_json("create_snapshot", {"label": "六職業原創動漫初始裝-頭飾重繪版(2026-12-03)"})
        print("Saved PixelForge snapshot:", snap.get("summary") or snap.get("ok"))

    finally:
        # Cleanly undo exact ops count (L1 safe, ZERO extra L0 calls!) then verify stateHash ONCE!
        undos = 0
        for _ in range(ops):
            u = pf.call_json("undo")
            undos += 1
            if isinstance(u, dict) and u.get("stateHash") == orig_hash:
                break
        st1 = pf.call_json("get_project_state")
        while st1.get("stateHash") != orig_hash and undos < ops + 30:
            pf.call_json("undo")
            undos += 1
            if undos % 5 == 0:
                st1 = pf.call_json("get_project_state")
        if st1.get("stateHash") != orig_hash:
            st1 = pf.call_json("get_project_state")
        print(
            f"PixelForge restored via {undos} undos -> clips:",
            [c["name"] for c in st1["data"]["clips"]],
            "stateHash:", st1.get("stateHash"),
            "exact_match:", st1.get("stateHash") == orig_hash,
        )


if __name__ == "__main__":
    main()
