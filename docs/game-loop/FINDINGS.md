# Mistvale in game-loop-forge: findings and balance notes

`mistvale.json` is a simplified model of the live game, written for
[kj-huang/game-loop-forge](https://github.com/kj-huang/game-loop-forge).
`mistvale.md` is the forge's own report. This file records what the checks and
simulation say, and which knobs actually move the pace.

## How the real game was mapped

| Real game (`src/pixel-game.js`, `src/pixel-data.js`) | Forge model |
| --- | --- |
| Hunters auto-hunt in 7 field zones, loot = materials + gold + xp | `hunt`: materials [2,5], gold [15,40] × rarity, power (level) +1 with 50% chance |
| Trading post buys loot with village gold | `trade`: 30 gold → 6 materials |
| Restaurant cooks meals, hunters buy them | `cook` (3 material → 2 products), `sell-supplies` (1 product → 50 gold) |
| Forge crafts gear, hunters buy it | `forge` (25 gold + 4 material → 1 gear), `sell-gear` (1 gear → 70 gold + 1 power) |
| Building upgrades capped by hall level, cost grows each level | `upgrade`: needs ≥2 quest chapters; cost 90 gold × level and 6 material × level |
| Academy / training / enhancement | `train`: 60 gold → 1 skill + 0.4 power |
| Dungeon party of 3, auto-continue to next floor | `dungeon`: needs ≥3 skill; 1 product → 1–2 floors + 1–6 material + 25% gem |
| Arena ladder (3 hunters, gold/xp per win, gems every 5 wins) | `arena`: needs power ≥20; gold 120, 30% power, 20% gem, 30% risk of −20 gold |
| Rarity promotion (PROMOTE: gold + gems per tier, ×1 → ×1.5) | `promote`: needs power ≥25; 1200 gold × rarity + 4 gems × rarity → rarity +1 |
| Optional difficulty tiers (higher region = better loot, no forced danger) | `hard-zone`: needs power ≥40; materials [4,9], gold [40,90], 50% power, 12% risk of −30 gold |
| Offline 8h: 60s replay + 180s rate window, stock-capped services, one-time gear | `offline` care rule text; not simulated numerically |
| 22 quest chapters (7 opening + 10 mid + 4 late + rebirth) | `claim-quest`: +1 chapter, +300 gold, +20 material per session |
| Rebirth at Lv.100 in the sanctuary | `rebirth`: needs power ≥100 and floor ≥15; costs 100 power + 3 gems; +1 permanent bonus |
| Offline catch-up up to 8h, autosave | `offline` care rule (not simulated numerically) |

Session = one evening; 24 sessions ≈ the 21–25 days `docs/BALANCE.md` reports
for a first rebirth.

## Check result

`node bin/forge.js check docs/game-loop/mistvale.json`:
**0 errors, 0 warnings, 0 questions, 1 accepted.**

The accepted question is `reward-heavy` ("would anyone still do this if it paid
nothing?"). Reason recorded in the file: the core loop is a cosy idle game, the
reward is the village visibly growing, and the player-facing choices sit in the
evening loop (trade, forge, dungeon, rebirth).

Earlier drafts did have real warnings, and fixing them required modelling
things the game actually has:

- `open-loop` on the rebirth loop → rebirth now consumes power and pays a
  permanent bonus that multiplies future level gain.
- `no-decision` on hunting → hunt now names the safe-zone / hard-zone choice.
- `out-of-reach` on dungeon/rebirth → dungeon needs skill ≥3, rebirth needs
  dungeon floor ≥15 and 3 gems, and quest chapters gate building upgrades.
- `idle-resource` on skill, dungeon floor and quest chapters → each is now a
  requirement for another action instead of a dead counter.

## What the simulation says

Baseline (`test`, 200 plays per profile):

| Profile | First rebirth by session 24 | First rebirth (median session) |
| --- | --- | --- |
| Plays every evening | 95.5% | 17 |
| Skips optional chores 1 evening in 3 | 48.5% | — |
| Starts with 100 gold instead of 500 | 96.5% | similar |

The real game's `tools/progression-sim.mjs` reports 21–25 days to first
rebirth. The model lands a few sessions early, which is expected: it does not
model the Lv.65–100 slow stretch or the 4 late quest chapters' real targets.

### Sensitivity (forge `compare`)

| Knob | Values tried | Effect |
| --- | --- | --- |
| `gold.start` | 100 / 500 / 2000 | Almost none (chapters 22 / 21 / 21, buildings 14 / 15 / 16). Hunter income dwarfs starting gold. |
| `hunt.gains.power.chance` | 0.3 / 0.5 / 0.7 | Big. 0.3 → chapters 27, only 1 rebirth bonus (slower); 0.7 → chapters 18. Hunter level growth is the master pace knob. |
| `rebirth.needs.floor` | 10 / 15 / 20 | Full-time players: none (24.8% → 25.7% win per session). Casual/skipping players: sensitive — the tests only hold at 15. Dungeon depth is the casual bottleneck. |
| `rebirth.costs.gem` | 1 / 3 / 6 | 30% / 24.8% / 9.7% win per session. In the model gems only drop from dungeon/arena (25%/20%), so this is a hard RNG gate inside the model — see the correction below. |

## Against `docs/BALANCE.md` (checked 2026-12)

Comparing the model with the live balance document exposed several places
where the model is a simplification, not a recommendation:

- **Rebirth in the real game costs nothing but Lv.100.** Gems (星晶) are not a
  rebirth cost; their sink is 晉升 (rarity promotion: 30/75/180/450 gems plus
  1500/4000/10000/25000 gold) and they can also be bought from the trading
  post at Lv.5 (250 gold each, 10 at a time). The model keeps the 3 gems on
  `rebirth` as a simplified long-term sink and now also has `promote` (4 gems +
  1200 gold × tier, cheaper than live on purpose so a 24-session run can reach
  it). The `rebirth.costs.gem 1/3/6` comparison must not be read as advice to
  tune real rebirth; the live doc already settled gem supply via promotion +
  merchant, and the model only gets ~1 gem per session from dungeon/arena drops.
- **Real building cost grows ×2.1 per level** (`UPGRADE_GROWTH`), not linearly
  as in the model; the doc chose 2.1 after trying 1.6 and 1.75. The model still
  captures the shape (hall cap + increasing cost) and reproduces the same
  qualitative result: buildings don't trivially max out.
- **Real pace target is Lv.100 on day 22–24 and final quest on day 25–26**
  (`docs/BALANCE.md` 長線節奏). The model reaches first rebirth at a median of
  ~session 18, i.e. a few sessions early. It omits the merchant buying at ×6,
  rarity promotion, arena, difficulty tiers and the 4 late quest targets, so
  it should not be used to retune those numbers.
- **Offline is already verified to 1.00×** in the doc's online-vs-offline
  table (with stock caps and one-time gear buys). The model's `offline` care
  rule only states the intent.
- **Real dungeon death is rare** thanks to emergency retreat and the `DG_FIT`
  risk checks. The model has a flat 20% risk, which overstates the danger.

## Balance notes (kept only where they still say something)

1. **Starting gold is not a difficulty lever.** True in both the model and the
   real game: `docs/BALANCE.md` tunes `UPGRADE_GROWTH`, service prices and
   merchant prices, never a starting purse. Matches the `gold.start`
   comparison (100 / 500 / 2000 gold changes almost nothing).
2. **Hunter level speed is the master pace knob.** In the model only the
   level-gain chance moves the whole pace cleanly; in the real game that lever
   is `ENEMIES` xp (scaled by region risk) and the Lv.65/80/90 quest
   thresholds. `docs/BALANCE.md` already uses these deliberately (the 4 late
   chapters were chosen from simulated dates).
3. **Dungeon auto-continue is the casual safety net.** Without it the "skips
   chores" profile drops from ~50% to ~5% first-rebirth share in an earlier
   draft. The real doc relies on auto-continue too (with `DG_FIT`), so keep it
   as a default rather than a late unlock.
4. **Hall cap + growing upgrade cost is structurally sound.** The forge finds
   no contradiction in the `hall-cap` rule, and the model stalls buildings
   around 14–16 levels just like the real 70-level total cap does.
5. **Idle time must not punish.** The model shows player skipping — not
   offline time — is the only thing that lowers outcomes. The doc's offline
   work (stock caps, warm-up window, one-time gear) is the concrete version of
   that intent.
6. **No new changes are proposed here.** Points that looked like gates in the
   model (gem cost on rebirth, 20% dungeon risk) are model artifacts; the live
   balance document already addresses the underlying systems.

## progression-sim drift (observed 2026-12; fixed in BALANCE-FIX-2026-12.md)

Running `tools/progression-sim.mjs` against the current HEAD does **not**
match the numbers recorded in `docs/BALANCE.md` (2026-11-16 targets).
Commands run on 2026-12, seeds 1–3, output summarised:

| Run | Doc target | Current result (seed 1) |
| --- | --- | --- |
| `56m --seed 1 --summary` (14 days) | Lv.71–90, Q18, buildings 57–63, village gold 513–3,938 | Lv.96, Q22 (Q22@32m = day 8), buildings 70/70, gold 139,603, gems 1,783, floor 71, rebirths 14, difficulty 噩夢 |
| `96m --seed 1 --summary` (24 days) | Lv.100 day 22–24, final quest day 25–26 | Lv.92, Q22@32m (day 8), buildings 70, gold 614,608, rebirths 59 |
| `24d --seed 1 --sell --summary` | same | gold 718,561, gems 3,724, floor 109, rebirths 61 |
| `24d --seed 2 --sell --summary` | same | gold 738,263, gems 3,617, floor 107, rebirths 63 |
| `24d --seed 3 --sell --summary` | same | gold 740,566, gems 3,838, floor 111, rebirths 63 |

The drift is not caused by `--sell` or by the 24-day length alone: seed 1
without any flags at 56m already reaches Lv.96 and 139K gold. Likely suspects
are the December commits to crafting/gear (`5284eb1`, `5c84ce8`) and the
automatic difficulty escalation to 噩夢 seen in the output. `docs/BALANCE.md`
has not been re-run/re-tuned against the current HEAD; this should be
investigated before trusting either the doc targets or the current sim.

**Resolved:** see `BALANCE-FIX-2026-12.md`. The fix slows hunter XP
(xpNeeded ×1.3) and dungeon depth/attack scaling; 60m seeds 1–5 now finish Q22
at 41–44m with floor 65–68 and buildings 70/70.

## Rerun

```sh
cd ../game-loop-forge   # sibling clone of work/mistvale
node bin/forge.js check  ../mistvale/docs/game-loop/mistvale.json
node bin/forge.js play   ../mistvale/docs/game-loop/mistvale.json
node bin/forge.js test   ../mistvale/docs/game-loop/mistvale.json
node bin/forge.js compare ../mistvale/docs/game-loop/mistvale.json rebirth.costs.gem 1 3 6

# real-game pacing (run from repo root)
node tools/progression-sim.mjs 56m --seed 1 --summary
node tools/progression-sim.mjs 24d --seed 1 --sell --summary
```
