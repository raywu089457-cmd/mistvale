#!/usr/bin/env python3
"""Pixel-art templates for all 6 original anime starter classes + 4 original anime hairstyles (2026-12-03).

Designed to be completely distinct from HeroLoom vendor silhouettes while remaining 100% class-readable at 1x scale:
  - 4 Original Anime Hairstyles (hair base ramp): anime_short, anime_long, anime_spiky, anime_ponytail
  - Archer   (森林遊俠): tilted emerald beret + crimson falcon feather, back arrow quiver w/ white fletching,
                         asymmetric leather shoulder pad + diagonal bandolier, windswept half-cape, cuffed boots,
                         Elven leaf-wing recurve bow
  - Sorcerer (星辰大魔導): oversized bent-tip witch hat w/ gold crescent + dangling star charm, starry violet robe
                         w/ flared gold bell-sleeves & astral shawl, curled-toe gold mage boots, gold star-ring staff
  - Priest   (聖光神官): golden angelic halo-circlet + flowing ivory-gold veil (open golden hair), ivory & sky-blue
                         ceremonial vestments w/ gold cross stole, sanctuary ribbon-cape, sun-cross winged crozier
  - Berserker(狂怒戰鬼): iron beast-horn war-circlet + flying crimson headband + wild spiky hair, giant fluffy
                         wolf-pelt spiked shoulder pauldron + battle-harness, fur-collared iron boots, notched
                         Crimson Fang Buster Greatsword
  - Assassin (暗影忍者): ninja steel forehead-plate + lower face shinobi mask + high ponytail, iconic long flowing
                         crimson-black split ninja scarf, kunai-strapped obsidian vest, bandaged leg-wraps & tabi,
                         curved obsidian-emerald Shadow Kunai/Tanto w/ crimson tassel
"""
import json
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[3]
PACK = ROOT / "assets" / "heroloom"
spec = json.loads((PACK / "character.json").read_text(encoding="utf-8"))
CW, CH = spec["cell"]


def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


INK = rgb("#150d1b")

# Master palette: exact HeroLoom base ramps for tintable slots + disjoint rich anime cel-shaded fixed colours
PAL = {
    "#": INK,
    # HeroLoom cloth base ramp (auto-tinted per class!)
    "0": rgb("#1b244c"),
    "1": rgb("#222e5c"),
    "2": rgb("#34507c"),
    "3": rgb("#5478a0"),
    "4": rgb("#88aac4"),
    "5": rgb("#c8dfe4"),
    # HeroLoom hair base ramp (auto-tinted per hair variant!)
    "a": rgb("#311925"),
    "b": rgb("#40222e"),
    "c": rgb("#6a4040"),
    "d": rgb("#946a52"),
    "e": rgb("#bc9670"),
    "f": rgb("#e0c8a0"),
    # HeroLoom leather base ramp (used ONLY in shoes slot where ramp=leather)
    "u": rgb("#2e1318"),
    "v": rgb("#3e1a1c"),
    "w": rgb("#643422"),
    "x": rgb("#8c5430"),
    "y": rgb("#b88248"),
    "z": rgb("#e0b874"),

    # --- Fixed anime metals & accents (strictly disjoint from cloth/hair/leather/skin/eye base ramps!) ---
    # Bright pearl/silver steel
    "W": rgb("#ffffff"),
    "H": rgb("#e4eefb"),
    "L": rgb("#a6c2e2"),
    "S": rgb("#6280ab"),
    "D": rgb("#344970"),
    "N": rgb("#1b2642"),
    # Dark forged iron / obsidian (berserker & assassin)
    "I": rgb("#747d94"),
    "i": rgb("#474e63"),
    "J": rgb("#262938"),
    "K": rgb("#141621"),
    # Radiant anime gold / brass
    "Y": rgb("#fff6b8"),
    "G": rgb("#f4cc50"),
    "g": rgb("#d89020"),
    "o": rgb("#9e5012"),
    # Warm ranger leather & quiver wood (fixed, never collides with leather/hair base!)
    "T": rgb("#c98a52"),
    "t": rgb("#985e32"),
    "B": rgb("#6b3c20"),
    "U": rgb("#452315"),
    # Vivid crimson / scarlet (archer feather, berserker rage sash & blade, assassin scarf & ribbon)
    "R": rgb("#ff6b6b"),
    "r": rgb("#db2e3e"),
    "q": rgb("#94192b"),
    "Q": rgb("#591020"),
    # Arcane violet / magenta crystal (sorcerer staff & gem)
    "P": rgb("#ffd2ff"),
    "p": rgb("#d86cff"),
    "V": rgb("#8e32d6"),
    "M": rgb("#4c1882"),
    # Sanctuary sky-blue & holy azure (priest vestments & gems)
    "A": rgb("#d6f7ff"),
    "E": rgb("#68d6ff"),
    "s": rgb("#2b88d8"),
    # Toxic / shadow emerald & forest leaf (archer leaf-bow, assassin shadow-blade)
    "F": rgb("#9cff94"),
    "k": rgb("#3cd468"),
    "n": rgb("#1b8444"),
    # Wolf pelt / warm ivory / bandage white-grey (berserker fur, priest ivory, assassin bandages, arrow fletching)
    "Z": rgb("#f7f1e6"),
    "O": rgb("#d8cebe"),
    "X": rgb("#a69b8d"),
    "j": rgb("#756c63"),
}

# Verify fixed colours never accidentally collide with cloth / hair / leather / skin base ramps
_BASES = {
    name: {rgb(h) for h in spec["palettes"][name]["base"]}
    for name in ("cloth", "hair", "leather", "skin")
}
for _ch in "WHLSDNIiJKYGgoTtBURrqQPpVMAsEFknZOXj":
    if _ch not in PAL:
        continue
    for _rname, _rset in _BASES.items():
        assert PAL[_ch] not in _rset, f"Fixed color '{_ch}' {PAL[_ch]} collides with {_rname} ramp!"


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


# ==============================================================================================================
# 1. FOUR ORIGINAL ANIME HAIRSTYLES (anchored to head bbox (ox, oy) [idle0 = (19, 25), 13x13])
#    Anime eyes sit at head + (6..11, 5..10), so bangs frame ry=0..4 and side-locks frame rx=-1..5!
# ==============================================================================================================

# 1a) anime_short: swept JRPG hero hair w/ lively ahoge tuft, sleek angled bangs & jagged anime nape!
# Origin: head + (-4, -4) -> width 19 (rx=-4..14), height 16 (ry=-4..11)
HAIR_ANIME_SHORT_MAIN = [
    ".......fe..........",  # ry=-4  lively anime ahoge cowlick!
    "......edc..........",  # ry=-3
    "....ddeeedd........",  # ry=-2  sleek angled crown (NOT blocky round!)
    "...cdefffeedc......",  # ry=-1  bright anime specular hair-band
    "..bcddfeeeeddc.....",  # ry=0
    ".abcddeeddddcc.....",  # ry=1
    "..bccddccddcdcb....",  # ry=2   sharp multi-tuft diagonal bangs!
    ".abccdc#bc#cc#b....",  # ry=3   bang tips hover cleanly over anime eyes (rx=6..11 open!)
    "..abcdb..b..b......",  # ry=4   swept side-lock framing cheek
    "..abccb............",  # ry=5
    ".abccb.............",  # ry=6   windswept jagged anime nape tufts
    "..abcb.............",  # ry=7
    "...ab..............",  # ry=8
    "....b..............",  # ry=9
]
# Origin: head + (-3, 4) -> peeks cleanly beneath hats/helmets (side-locks + wispy brow bangs at y=29..30!)
HAIR_ANIME_SHORT_UNDER = [
    "..bccddccddcb...",  # ry=4 (y=29) wispy anime bangs peeking under hat brim!
    ".abccdc.dc.cb...",  # ry=5 (y=30) clean parted tips right above y=31 eyelashes
    ".abccb..........",  # ry=6 (y=31) cheek-framing side-lock
    "..abcb..........",  # ry=7 (y=32)
    "...ab...........",  # ry=8 (y=33)
]

# 1b) anime_long: glossy layered anime heroine hair + flowing waist-length split hair veil (back)
# Origin: head + (-4, -3) -> width 19, height 16
HAIR_ANIME_LONG_MAIN = [
    ".....ddeedd........",  # ry=-3
    "...cdefffeedc......",  # ry=-2  glossy anime hair highlight arc
    "..bcdfeeffeedc.....",  # ry=-1
    ".abcddeedddedcb....",  # ry=0
    ".abccddccddcdcb....",  # ry=1
    ".abccdc#bccdc#b....",  # ry=2   parted anime bangs leaving eyes 100% sparkling!
    ".abccdb..b..b......",  # ry=3
    ".abcccb............",  # ry=4   graceful cheek-framing side-locks
    ".abccdb............",  # ry=5
    "..abccb............",  # ry=6
    "..abcdb............",  # ry=7
    "...abcb............",  # ry=8
    "...abcb............",  # ry=9
    "....ab.............",  # ry=10
]
# Back flowing cascade: origin head + (-6, 3), flows gracefully down to y=47!
HAIR_ANIME_LONG_BACK = [
    "....bcddcb...",  # ry=3
    "...bcddedcb..",  # ry=4
    "..bcddedccb..",  # ry=5
    "..bcdeedccb..",  # ry=6
    ".abcdedccbb..",  # ry=7
    ".abcdedccbb..",  # ry=8
    ".abcddccbb...",  # ry=9
    ".abccdccbb...",  # ry=10
    "abccdccbb....",  # ry=11
    "abccdccb.....",  # ry=12
    "abcb.ccb.....",  # ry=13  split anime hair tips!
    ".ab..bcb.....",  # ry=14
    ".....ab......",  # ry=15
]
# Origin: head + (-3, 4) -> sleek silver/blonde side-locks + parted anime bangs peeking under wizard/ranger hats!
HAIR_ANIME_LONG_UNDER = [
    "..bccddccddcb...",  # ry=4 (y=29)
    ".abccdc.dc.cb...",  # ry=5 (y=30)
    ".abcccb.........",  # ry=6 (y=31)
    "..abccb.........",  # ry=7 (y=32)
    "..abcdb.........",  # ry=8 (y=33)
    "...abcb.........",  # ry=9 (y=34)
    "....ab..........",  # ry=10 (y=35)
]

# 1c) anime_spiky: wild shonen flame-spiky hair (Berserker!) — big jagged spikes fanning up & back!
# Origin: head + (-7, -6) -> width 22, height 17
HAIR_ANIME_SPIKY_MAIN = [
    "........fe............",  # ry=-6  tall central flame spike!
    "....fe..edc...........",  # ry=-5
    ".....edceddc..fe......",  # ry=-4  swept rear & forward wild spikes!
    "..fe..ddeffedcedc.....",  # ry=-3
    "...edcddefffeeddc.....",  # ry=-2  bright anime highlight across spike roots
    "....cdddeeedddedcb....",  # ry=-1
    "..fedddccdddccddcb....",  # ry=0   jagged back hair spikes
    "...edccdc#bccdc#b.....",  # ry=1
    "....bccdb..b..b.......",  # ry=2   sharp brow-framing spiky bangs (eyes 100% open!)
    ".....bccb.............",  # ry=3
    "....abccb.............",  # ry=4
    ".....abcb.............",  # ry=5
    "......ab..............",  # ry=6
]
HAIR_ANIME_SPIKY_UNDER = [
    ".abccb.....",
    "..abcb.....",
    "...ab......",
]

# 1d) anime_ponytail: sharp shinobi bangs + sleek tousled crown tufts + high whipping ponytail!
# Origin: head + (-4, -4) = (15, 21) -> spiky crown shines cleanly ABOVE low y=27..29 shinobi headband!
HAIR_ANIME_PONY_MAIN = [
    ".......dc..ed......",  # ry=-4 (y=21) sharp tousled anime shinobi hair tufts (ZERO smooth dome!)
    ".....cdedccddc.....",  # ry=-3 (y=22)
    "...bcddeffeeddc....",  # ry=-2 (y=23) glossy anime highlight
    "..abcddedddedccb...",  # ry=-1 (y=24)
    ".abccddccddcdcb....",  # ry=0  (y=25)
    "..bccddccddcdcb....",  # ry=1  (y=26)
    "..bccdc#bc#cc#b....",  # ry=2  (y=27) sharp sleek ninja bangs!
    "...bcdb..b..b......",  # ry=3  (y=28)
    "...bccb............",  # ry=4  (y=29)
    "....bcb............",  # ry=5  (y=30)
    "....ab.............",  # ry=6  (y=31)
]
# High whipping shinobi ponytail (origin head + (-12, -4)) — crimson hair tie (R/r) + sweeping split tail!
HAIR_ANIME_PONY_BACK = [
    "........eedc...",  # ry=-4  high flared ponytail arch!
    "......cdeffdc..",  # ry=-3
    "....bcdeffedR..",  # ry=-2  crimson ninja hair tie (R/r) at top-back of head!
    "...bcddeedccr..",  # ry=-1
    "..bcddeedccb...",  # ry=0
    ".abcdedccbb....",  # ry=1
    ".abcddccbb.....",  # ry=2
    "abccdccb.......",  # ry=3
    "abcb.ccb.......",  # ry=4   swept split anime ponytail tips!
    ".ab..bcb.......",  # ry=5
    "......ab.......",  # ry=6
]
HAIR_ANIME_PONY_UNDER = [
    "..bccb.....",
    "...bcb.....",
    "....ab.....",
]


# ==============================================================================================================
# 2. ARCHER (森林遊俠 — Elven Forest Ranger)
# ==============================================================================================================

# Sleek Pointed Robin-Hood / Elven Ranger Cap (coversHair: true -> hugs skull tightly y=21..30, ZERO floating bowl!)
# Origin: head + (-7, -4) = (12, 21) -> width 23 (rx=-7..15 => x=12..34), height 10 (ry=-4..5 => y=21..30)
ARCHER_HOOD_MAIN = [
    "...........34432.......",  # ry=-4 (y=21) sleek swept crown ridge
    "........234555432......",  # ry=-3 (y=22) bright top emerald highlight
    ".....1234443334321.....",  # ry=-2 (y=23) pointed Robin-Hood tail sweeping cleanly back-left!
    "..01233322123332210....",  # ry=-1 (y=24)
    ".0122110012233221100...",  # ry=0  (y=25) hugs skull cleanly (x=19..31)!
    "01100#..012332211001...",  # ry=1  (y=26) sharp tapered rear cap tip at x=12!
    "........tTTt221100123..",  # ry=2  (y=27) angled warm-leather upturned ranger cuff!
    ".......tTTGGTTt101234..",  # ry=3  (y=28) gleaming gold leaf-clasp (G) + sweeping front visor
    "........BBgGTTttTTt321.",  # ry=4  (y=29) sharp Robin-Hood visor jutting cleanly to x=34!
    "..........#BBBBBBtttB..",  # ry=5  (y=30) sits snugly right above anime bangs & eyes!
]
# Gracefully curved scarlet-and-gold falcon plume tucked into the ranger cap clasp!
# Origin: head + (-9, -9) = (10, 16) -> arches cleanly from (x=11, y=16) into clasp (x=21, y=26)!
ARCHER_FEATHER_BACK = [
    ".R.............",  # ry=-9 (y=16) razor-sharp scarlet feather tip
    "..RR...........",  # ry=-8 (y=17)
    "...RrY.........",  # ry=-7 (y=18) golden barb highlight
    "....RRr........",  # ry=-6 (y=19)
    ".....rRrq......",  # ry=-5 (y=20)
    "......rRrq.....",  # ry=-4 (y=21)
    ".......rrq.....",  # ry=-3 (y=22)
    "........rq.....",  # ry=-2 (y=23)
    ".........qg....",  # ry=-1 (y=24) tucked neatly behind emerald crown!
]

# Wooden leather arrow quiver packed with 3 WHITE-FLETCHED ARROWS poking unmistakably above rear shoulder!
# Anchored to torso bbox (ax, ay) [idle0 = (19, 35)], origin (ax - 7, ay - 5) -> x=12..21, y=30..43!
ARCHER_QUIVER = [
    ".W.Z......",  # dy=-5  crisp white-fletched arrow feathers sticking above rear shoulder!
    "ZW.ZW.....",  # dy=-4
    ".ZO.ZO.Z..",  # dy=-3  3 distinct arrow shafts!
    "..tB.tBZW.",  # dy=-2
    "..gGGgtBO.",  # dy=-1  brass-rimmed quiver mouth!
    "...TTtBtB.",  # dy=0
    "...TTtBB..",  # dy=1   warm walnut leather quiver body
    "....TtBB..",  # dy=2
    "....tBBU..",  # dy=3
    "....gGGU..",  # dy=4   brass lower band
    ".....tBU..",  # dy=5
    ".....BU...",  # dy=6
]

# Fitted forest-ranger asymmetric leather-and-emerald jerkin + diagonal quiver strap + leaf-cut coat-tails
# Anchored to armor torso bbox (ax, ay), origin (ax - 1, ay - 1)
ARCHER_VEST_MAIN = [
    ".....tTTTTt.....",  # dy=-1  warm leather collar
    "....#245421#....",  # dy=0   emerald cloth jerkin
    "...#234TT321#...",  # dy=1   bold diagonal brown-leather quiver bandolier!
    "...#133tG221#...",  # dy=2   gleaming brass chest buckle (G)
    "...#1223TB10#...",  # dy=3
    "....#122tB0#....",  # dy=4
    "....tTTGGTTt....",  # dy=5   leather scout belt + brass buckle + pouch!
    "....BttgGttB....",  # dy=6
    "...#23432343#...",  # dy=7   asymmetrical pointed leaf-cut ranger tunic tails!
    "...#12321232#...",  # dy=8
    "..#0121#0121#...",  # dy=9
    "..#010#..#10#...",  # dy=10
    "...#0#....#0#...",  # dy=11
]

# Asymmetric layered brown-leather ranger single shoulder pad (anchored to armor.front specular (sx, sy))
# Origin: (sx - 4, sy - 3)
ARCHER_PAULDRON_FRONT = [
    ".TTTt...",  # dy=-3  sleek layered walnut leather shoulder guard
    "TTttB...",  # dy=-2
    ".tGGtB..",  # dy=-1  brass trim stud
    "..#3421.",  # dy=0   emerald sleeve underneath
    "..#2310.",  # dy=1
]

# Sculpted Elven Leaf-Wing Recurve Bow (22x17 inner -> used to replace bow or overlay cleanly on shoot frames)
# Wait: bow in HeroLoom uses bow.png (limbs) + bow.back.png (bowstring) with exact per-frame animation!
# Let's sculpt archer_bow directly by upgrading bow.png + bow.back.png into a sleek emerald-leaf & gold Elven recurve
# bow with luminous ivory string + crisp white-fletched wooden hunting arrow on shoot[1..3]!


# ==============================================================================================================
# 3. SORCERER (星辰大魔導 — Astral Archmage)
# ==============================================================================================================

# Elegant Tall Sweeping Anime Witch / Archmage Hat! (coversHair: true; wispy silver anime_long.under peeks under brim!)
# Origin: head + (-9, -11) = (10, 14) -> width 27 (rx=-9..17 => x=10..36), height 17 (ry=-11..5 => y=14..30)
# Slender curved spire + razor-thin sweeping upturned front brim extending cleanly to x=36 + slim 1px gold star band!
SORC_HAT_MAIN = [
    "......34432................",  # ry=-11 (y=14) graceful slender arching spire peak!
    "...234554322...............",  # ry=-10 (y=15) continuous S-curve bend (ZERO gap, ZERO fat lump!)
    "..12332234432..............",  # ry=-9  (y=16)
    ".01210..234542.............",  # ry=-8  (y=17) crisp tapered witch-hat tip curling back-left
    ".00#....1234431............",  # ry=-7  (y=18)
    "........1234321............",  # ry=-6  (y=19) slender pleated spire cone
    ".......123443210...........",  # ry=-5  (y=20)
    ".......123343210...........",  # ry=-4  (y=21)
    "......1234332210...........",  # ry=-3  (y=22)
    "......12333221100..........",  # ry=-2  (y=23)
    ".....123433221100..........",  # ry=-1  (y=24)
    ".....123332211000..........",  # ry=0   (y=25)
    ".....gGGGGYGPGYGg..........",  # ry=1   (y=26) slim 1px radiant gold band + amethyst star-gem (P)!
    "....12344332gPg12345.......",  # ry=2   (y=27) sweeping upturned wide witch brim extending to x=36!
    "...01234543322112345432....",  # ry=3   (y=28) blade-thin graceful curved brim (only 2px thick!)
    "....00122332211001233210...",  # ry=4   (y=29) hugs forehead right above peeking silver bangs!
    ".......0001110000000.......",  # ry=5   (y=30)
]
# Subtle underside brim curve in hat.back (depth behind hair!) + luminous 1px golden star twinkle (no chunky black box!)
# Origin: head + (-10, -7) = (9, 18) -> drawn with outline=False for pure airy magic sparkle!
SORC_HAT_STAR_GLOW = [
    "..Y..",  # ry=-7 (y=18) tiny delicate dangling gold thread
    ".YWG.",  # ry=-6 (y=19) crisp 3x3 gleaming star twinkle (NO heavy black brick outline!)
    "..G..",  # ry=-5 (y=20)
]
# Back brim shadow behind hair (hat/sorc_hat.back.png), origin head + (-8, 2) = (11, 27)
SORC_HAT_BACK = [
    "..012210....",  # ry=2 (y=27) subtle dark rear brim wrapping behind long silver hair
    ".0011100....",  # ry=3 (y=28)
    "..0000#.....",  # ry=4 (y=29)
]

# Full-length starry-violet anime archmage robe (y=35..50) w/ golden V-shawl, amethyst belt & starry rune hem!
# Anchored to armor torso bbox (ax, ay) [idle0=(19,35)], origin (ax - 1, ay - 1), 16x16!
SORC_ROBE_MAIN = [
    ".....gGGGGg.....",  # dy=-1  high royal gold-trimmed mage collar
    "....#245432#....",  # dy=0   layered astral shoulder shawl
    "...#23gYGg32#...",  # dy=1   golden V-shawl lapels
    "...#123gGg21#...",  # dy=2
    "...#122gPg21#...",  # dy=3   glowing amethyst chest brooch!
    "....#123321#....",  # dy=4
    "....gGGpPGGg....",  # dy=5   ornate gold astral sash belt + violet gem
    "...#234gGg34#...",  # dy=6
    "...#123gYg23#...",  # dy=7   vertical golden rune center stole!
    "...#123gGg23#...",  # dy=8
    "..#0123gGg234#..",  # dy=9   flaring starry robe skirt
    "..#0122gYg223#..",  # dy=10
    "..#0122gGg223#..",  # dy=11
    ".#012Y2gGg2Y23#.",  # dy=12  golden star dots along lower robe!
    ".#gGGGGGGGGGGGg#",  # dy=13  crisp radiant gold robe hem
    "..#01111111110#.",  # dy=14
]

# Wide flaring gold-cuffed anime mage bell-sleeve shoulder (anchored to armor.front specular (sx, sy))
SORC_SLEEVE_FRONT = [
    "..3453...",  # dy=-3  layered astral shawl shoulder cap
    ".234432..",  # dy=-2
    ".123321g.",  # dy=-1
    "..gGGGGg.",  # dy=0   golden trim edge
]

# Astral Star-Ring Archmage Staff (28x13 inner -> 30x15 outlined, grip u0=5, v0=6)
SORC_STAFF_GRID = [
    "..................YGG.......",
    ".................YGgGG......",
    "................gG.p.gG.....",
    "...............gG.pPp.gG....",
    "..............YG..PWVp.GY...",
    ".G............Ggg.pVp..gGY..",
    "YGtBUtBUtBUtBGGg..VPV..gGYG.",
    "ggBUBBUBBUBBUBGg..pVp..gGY..",
    ".o............Ggg.PWVp.gGY..",
    "..............YG..pPp.gG....",
    "...............gG..p.gG.....",
    "................gG..GG......",
    ".................ogG........",
]


# ==============================================================================================================
# 4. PRIEST (聖光神官 — Seraphic Saintess-Cleric)
# ==============================================================================================================

# Delicate Forehead Golden Filigree Diadem + Mini Wing-Petals (coversHair: false! Hugs REAL forehead y=26..30!)
# Origin: head + (-3, 0) = (16, 25) -> width 16 (rx=-3..12 => x=16..31), height 6 (ry=0..5 => y=25..30)
PRIEST_VEIL_MAIN = [
    ".W..............",  # ry=0 (y=25) tiny delicate feathered pearl wing-petal at temple!
    "..WZ............",  # ry=1 (y=26)
    "...ZOgGYYGGg....",  # ry=2 (y=27) slim curved golden filigree tiara hugging forehead hairline!
    "....gGZZgGYEGg..",  # ry=3 (y=28) glowing sky-blue sapphire tear-gem (E) on center brow!
    ".........gGWGg..",  # ry=4 (y=29) delicate crown point right above bright blue anime eyes!
]
# Ethereal Weightless Luminous Golden Angelic Halo (drawn with outline=False -> ZERO heavy black donut outline!)
# Origin: head + (1, -6) = (20, 19) -> floats softly 3px above glossy hair crown (y=22)!
PRIEST_HALO_GLOW = [
    "..gGYYYGg...",  # ry=-6 (y=19) pure luminous golden-white light ring (soft amber edges, no ink bricks!)
    ".GYW...WYG..",  # ry=-5 (y=20)
    "..gGYYYGg...",  # ry=-4 (y=21)
]
# Soft Draped Ivory-White Cathedral Silk Veil flowing continuously from behind the crown down to the shoulders!
# Origin: head + (-8, -2) = (11, 23) -> visible continuous billowing ivory-and-gold silk edge framing blonde hair!
PRIEST_VEIL_BACK = [
    "......ZZZZOOg..",  # ry=-2 (y=23) anchored seamlessly behind crown & temple wing
    ".....ZZZZZOOg..",  # ry=-1 (y=24)
    "....ZZZZZOOX...",  # ry=0  (y=25)
    "...ZZZZZOOOX...",  # ry=1  (y=26) continuous flowing ivory silk drape!
    "...ZZZZOOOOX...",  # ry=2  (y=27)
    "..ZZZZOOOOX....",  # ry=3  (y=28)
    "..ZZZZOOOOX....",  # ry=4  (y=29)
    "..ZZZOOOOOX....",  # ry=5  (y=30)
    ".ZZZZOOOOX.....",  # ry=6  (y=31)
    ".ZZZOOOOOX.....",  # ry=7  (y=32)
    ".ZZZOOOOX......",  # ry=8  (y=33)
    ".ZZOOOOOX......",  # ry=9  (y=34)
    "ZZZOOOOX.......",  # ry=10 (y=35) gentle flared cathedral veil hem
    "ZZOOgGGg.......",  # ry=11 (y=36) delicate golden sanctuary hem trim!
    ".gGYYg.........",  # ry=12 (y=37)
]

# Full-length ivory & sky-blue ceremonial anime cleric vestments w/ radiant golden cross stole!
# Anchored to armor torso bbox (ax, ay), origin (ax - 1, ay - 1), 16x16
PRIEST_ROBE_MAIN = [
    ".....gGGGGg.....",  # dy=-1  golden sanctuary collar
    "....#ZAZZZZ#....",  # dy=0   ivory-white & sky-blue scalloped clerical shoulder tippet!
    "...#ZEEZZEEZ#...",  # dy=1   soft sky-blue ceremonial shoulder mantle
    "...#ZEsGYGsZ#...",  # dy=2   radiant golden holy cross on chest!
    "...#gGGGGGGg#...",  # dy=3   scalloped gold tippet trim
    "....#ZOGYOZ#....",  # dy=4   ivory dress + vertical gold stole
    "....sEGGGGsE....",  # dy=5   sky-blue & gold sanctuary waist ribbon!
    "...#ZZOGYOZZ#...",  # dy=6
    "...#ZZOGGOZZ#...",  # dy=7
    "...#ZOOGYOZO#...",  # dy=8
    "..#ZZOOGGOOZZ#..",  # dy=9   graceful flaring ivory cleric robe
    "..#ZOOOGYOZOO#..",  # dy=10
    "..#sEEOGGOEEs#..",  # dy=11  sky-blue lower accent band
    ".#ZOOOGYYGOOOZ#.",  # dy=12  golden cross finial at bottom of stole!
    ".#gGGGGGGGGGGGg#",  # dy=13  crisp golden hem
    "..#XOOXOOXOOX#..",  # dy=14
]

PRIEST_SLEEVE_FRONT = [
    "..ZEEZ...",  # dy=-3  sky-blue & ivory ceremonial tippet shoulder!
    ".ZEsZZO..",  # dy=-2
    ".gGGGGg..",  # dy=-1  gold scalloped rim
    "..ZZOOX..",  # dy=0   ivory cleric sleeve
]

# Seraphic Sun-Cross Winged Holy Crozier/Scepter (28x13 inner -> 30x15 outlined, grip u0=5, v0=6)
PRIEST_STAFF_GRID = [
    "...................W........",
    "..................WWG.......",
    ".................HWG........",
    "................gG.G........",
    "...............YGgYGY.......",
    ".G.............GgYEYgG......",
    "YGZZOZZOZZOZZGGgYEEWYGYG....",
    "ggZOOZOOZOOZOGGgYEWWYGY.....",
    ".o.............GgYEYgG......",
    "...............YGgYGY.......",
    "................gG.G........",
    ".................HWG........",
    "..................WWG.......",
]


# ==============================================================================================================
# 5. BERSERKER (狂怒戰鬼 — Crimson Wolf-Fury Berserker)
# ==============================================================================================================

# Sculpted Dark-Iron Horned War-Crown (coversHair: false! Hugs REAL forehead y=26..30 w/ BIG curved Viking horns!)
# Origin: head + (-4, -6) = (15, 19) -> width 21 (rx=-4..16 => x=15..35), height 12 (ry=-6..5 => y=19..30)
BERSERK_HELM_MAIN = [
    "..W...............W..",  # ry=-6 (y=19) bold twin curved ivory Viking/Berserker horn tips!
    ".WZ...............ZW.",  # ry=-5 (y=20)
    ".ZZO.............OZZ.",  # ry=-4 (y=21) thick sculpted bone curve (NOT thin crab antennae!)
    ".ZZOX...........XOZZ.",  # ry=-3 (y=22)
    "..ZOOX.........XOOZ..",  # ry=-2 (y=23)
    "...ZOOX.......XOOZ...",  # ry=-1 (y=24)
    "....IIOX.....XOII....",  # ry=0  (y=25) heavy forged-iron horn sockets
    "....iIIJJJJJJJIIi....",  # ry=1  (y=26) sculpted dark-iron war brow-plate hugging REAL forehead!
    "....JIIiIHrHIiIIJ....",  # ry=2  (y=27) glowing crimson war-gem (R) on center brow!
    ".....JKJiiRiiJKJ.....",  # ry=3  (y=28)
    "......KKJJqJJKK......",  # ry=4  (y=29) fierce angled brow bevel right above red anime eyes
    "..........J..........",  # ry=5  (y=30) subtle V-nose-guard between eyes!
]
# Clean trailing crimson war-ribbons below the rear horn (ZERO clash with horns!)
# Origin: head + (-11, 1) = (8, 26) -> flows cleanly from rear of iron brow-band (y=26..33)!
BERSERK_BAND_BACK = [
    "........rRRr...",  # ry=1 (y=26) tied neatly behind dark-iron brow crown
    "......qrRRrq...",  # ry=2 (y=27)
    "....QqrRrq.....",  # ry=3 (y=28)
    "..QqrRrq.......",  # ry=4 (y=29)
    ".Qqq.qrq.......",  # ry=5 (y=30) sleek split crimson war-ribbon tails!
    ".....Qq........",  # ry=6 (y=31)
]

# Iconic Anime Berserker Battle-Harness + Crossed Leather War-Straps + Crimson Sash + Fur-Trimmed Loin-Tassets!
# Anchored to armor torso bbox (ax, ay), origin (ax - 1, ay - 1), 16x13
BERSERK_ARMOR_MAIN = [
    "....#ZOOZZOZ#...",  # dy=-1  thick ivory-grey wolf-pelt collar!
    "...#ZOOXJJXOO#..",  # dy=0
    "...#JBTTIITTJ#..",  # dy=1   dark war-vest w/ bold X-crossed leather straps & iron studs!
    "...#JKTtGItKJ#..",  # dy=2   forged iron skull/fang chest buckle!
    "...#JKITtTJKK#..",  # dy=3
    "....#JTKKTJ#....",  # dy=4
    "....qRRRRRRq....",  # dy=5   vivid fiery crimson rage war-sash belt!
    "....QrrGGrrQ....",  # dy=6   heavy gold-iron war buckle
    "...#ZOOrrOOZ#...",  # dy=7   ragged wolf-fur + crimson battle waist-cloth!
    "...#OXjqqjXO#...",  # dy=8
    "..#Jrq#..#qrJ#..",  # dy=9   torn jagged crimson battle loin-tassets
    "..#Jq#....#qJ#..",  # dy=10
    "...##......##...",  # dy=11
]

# MASSIVE Asymmetrical Fluffy Wolf-Pelt & Jagged Dark-Iron Spiked Shoulder Pauldron!
# Anchored to armor.front specular (sx, sy), origin (sx - 6, sy - 4)
BERSERK_PAULDRON_FRONT = [
    "..H...H....",  # dy=-4  twin razor dark-iron war spikes!
    "..I..II....",  # dy=-3
    ".ZZOOIii...",  # dy=-2  fluffy ivory wolf-pelt mantle wrapping spiked iron shoulder!
    "ZZOOXiIJi..",  # dy=-1
    ".OOXjIiiJi.",  # dy=0
    "..#JJrrJJi.",  # dy=1   crimson war-band rim
    "...#QQqqJ..",  # dy=2
]

# Matching jagged iron far shoulder spike
BERSERK_PAULDRON_BACK = [
    "...H..",
    "..IIi.",
    ".ZOOiJ",
    "..#qJ.",
]

# MASSIVE Notched Crimson-Fang Anime Buster Greatsword (30x13 inner -> 32x15 outlined, grip u0=4, v0=6)
BERSERK_SWORD_GRID = [
    ".......H......................",  # horned iron beast crossguard!
    "......II......................",
    "......iIJ.....................",
    ".......JIIHHHHHHHHHHHiHHHHHW..",  # massive broad notched dark-iron anime buster blade!
    ".R....rJIIIIIIIIIIIIIIIIIIIWW.",
    "rRKBKrJIRRrrrrrrrrrrrrrrrrRWWW",  # blazing fiery crimson-orange rage edge/fuller!
    "qRKBKrJIRRRWWWWWWWWWWWWWWWWWW.",
    ".q....qJiiiiiiiiiiiiiiiiiiiII.",
    ".......JJJJJJJJJJJJJJJJJJii...",
    "......iIJ.....................",
    "......II......................",
    ".......H......................",
]


# ==============================================================================================================
# 6. ASSASSIN (暗影忍者 — Shadow Crimson-Scarf Shinobi)
# ==============================================================================================================

# Slim Sleek Shinobi Forehead Band (額當) + Angled Obsidian Half-Mask framing piercing emerald anime eyes!
# CoversHair: false! Sleek black anime_ponytail crown shines ABOVE the low y=27..29 headband (ZERO swim-cap dome!).
# Origin: head + (-1, 2) = (18, 27) -> width 15 (rx=-1..13 => x=18..32), height 12 (ry=2..13 => y=27..38)
# Anime eyes sit at y=31..34 (rows 4..7 -> 100% OPEN!). Mask starts cleanly at y=35 (row 8) below eyes!
ASSN_MASK_MAIN = [
    ".KKJrIIHHWWIIK.",  # row 0 (y=27) deep charcoal shinobi headband + crimson pin + gleaming steel plate (額當)!
    ".KKKqiiIIHHiiK.",  # row 1 (y=28) crisp high-contrast shinobi plate right above brow
    "..KKKJJJJJJKK..",  # row 2 (y=29, bottom edge cleanly above y=31 eyebrow!)
    "...............",  # row 3 (y=30)
    "...............",  # row 4 (y=31) eyebrow — 100% OPEN!
    "...............",  # row 5 (y=32) eye catchlight + emerald upper iris
    "...............",  # row 6 (y=33) emerald iris mid
    "...............",  # row 7 (y=34) bright emerald lower iris — 100% UNOBSTRUCTED!
    "...............",  # row 8 (y=35) dark outline from row 9 forms crisp angled mask bridge right below eyes!
    ".....JJiIIiJJ..",  # row 9 (y=36) sculpted pleated obsidian shinobi half-mask
    "......KJJJJJK..",  # row 10 (y=37) covers lower cheek & chin snugly
    ".......qRRRRq..",  # row 11 (y=38) vivid crimson ninja muffler collar rim!
]
# Sleek twin obsidian-and-crimson shinobi headband knot ties aligned right at y=27..28!
# Origin: head + (-9, 2) = (10, 27)
ASSN_BAND_BACK = [
    "......JJKr.",  # ry=2 (y=27) tied directly behind slim y=27..29 headband!
    "....JJKKrq.",  # ry=3 (y=28)
    "..JJKKrq...",  # ry=4 (y=29)
    ".JKr.rrq...",  # ry=5 (y=30) sharp twin whipping shinobi streamer tips!
    ".r...q.....",  # ry=6 (y=31)
]

# Tactical Obsidian Shinobi Vest + High Crimson Muffler + Criss-Cross Silver Kunai Chest Straps!
# Anchored to armor torso bbox (ax, ay), origin (ax - 1, ay - 1), 16x13
ASSN_GARB_MAIN = [
    "....qRRRRRRq....",  # dy=-1  high iconic anime crimson ninja muffler collar!
    "...#qrrQQrrq#...",  # dy=0
    "...#JJKHHKJJ#...",  # dy=1   obsidian tactical vest + silver throwing-kunai hilts on chest!
    "...#JKKiHKKJ#...",  # dy=2
    "...#JKiKHiKJ#...",  # dy=3   criss-cross dark-steel tactical chest harness
    "....#JKKKJJ#....",  # dy=4
    "....qRRRRRRq....",  # dy=5   crimson shinobi waist sash!
    "....QrrIIrrQ....",  # dy=6   dark steel kunai pouch buckle
    "...#JKKrrKKJ#...",  # dy=7   sharp asymmetric diagonal shinobi sash-tails
    "..#JJKKqqKKJ#...",  # dy=8
    "..#JKK#..#qK#...",  # dy=9
    ".#JK#.....#q#...",  # dy=10
]

# Sleek asymmetric obsidian shinobi shoulder guard + bandaged forearm (anchored to armor.front specular)
ASSN_PAULDRON_FRONT = [
    "..JIIJ..",  # dy=-3  minimalist aerodynamic dark-steel shinobi shoulder guard
    ".JiiKJ..",  # dy=-2
    ".qrrqJ..",  # dy=-1  crimson shoulder tie
    "..#KKJ..",  # dy=0
]

# Iconic LONG FLOWING CRIMSON-RED & OBSIDIAN ANIME NINJA SCARF (3 animated wind-whip frames!)
# Drawn in cape/assn_scarf.png anchored to torso bbox (bx - 13, by - 1)!
ASSN_SCARF_FRAMES = [
    [  # calm dramatic double-ribbon trail (clean crisp silhouette, zero stray dots!)
        "............qRRr",
        ".........qRRRRrq",
        ".......qRRRRrrq.",
        ".....qRRRrrqQ...",
        "....qRRrqQ.qRrq.",
        "...qRrqQ..qRRrq.",
        "..qRrq...qRrq...",
        "..qrq....qrq....",
        "..........q.....",
    ],
    [  # running horizontal whip!
        "...........qRRRr",
        ".......qRRRRRrrq",
        "....qRRRRrrqQ...",
        "..qRRRrqQ..qRRrq",
        ".qRrqQ...qRRrq..",
        ".qrq.....qRrq...",
        ".........qrq....",
        "................",
        "................",
    ],
    [  # attack / jump / thrust razor snap!
        ".........qRRRRRr",
        "....qRRRRRRrrq..",
        ".qRRRRrrqQ.qRRrq",
        "qRRrqQ...qRRrq..",
        ".qrq.....qRrq...",
        ".........qr.....",
        "................",
        "................",
        "................",
    ],
]

# Curved Obsidian-Emerald Shadow Kunai / Assassin Tanto w/ crimson ribbon ring-pommel (20x9 inner -> 22x11 outlined)
# Grip at u0=4, v0=4
ASSN_DAGGER_GRID = [
    ".......I............",  # sleek angled shadow blade guard
    ".......iIJJJJJJJJ...",
    "......iJJiiIIIIIIkF.",  # dark obsidian spine + blazing emerald shadow edge (F/k)!
    ".R...JJJJJJJkkkkkFFW",
    "rRqJJKKrKJJJJkFFFFWW",  # crimson tassel on ring pommel + razor emerald-white tip!
    ".r...JJJJJJiiIIIIkF.",
    "......iJJiiJJJJJJ...",
    ".......iI...........",
    ".......I............",
]
