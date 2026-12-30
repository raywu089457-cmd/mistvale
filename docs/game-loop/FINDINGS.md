# Mistvale in game-loop-forge: findings and balance notes

`mistvale.json` is a simplified model of the live game, written for
[kj-huang/game-loop-forge](https://github.com/kj-huang/game-loop-forge).
`mistvale.md` is the forge's own report. This file records what the checks and
simulation say, and which knobs actually move the pace.

## How the real game was mapped

| Real game (`src/pixel-game.js`, `src/pixel-data.js`) | Forge model |
| --- | --- |
| Hunters auto-hunt in 7 field zones, loot = materials + gold + xp | `hunt`: materials [2,5], gold [15,40], power (level) +1 with 50% chance |
| Trading post buys loot with village gold | `trade`: 30 gold → 6 materials |
| Restaurant cooks meals, hunters buy them | `cook` (3 material → 2 products), `sell-supplies` (1 product → 50 gold) |
| Forge crafts gear, hunters buy it | `forge` (25 gold + 4 material → 1 gear), `sell-gear` (1 gear → 70 gold + 1 power) |
| Building upgrades capped by hall level, cost grows each level | `upgrade`: needs ≥2 quest chapters; cost 90 gold × level and 6 material × level |
| Academy / training / enhancement | `train`: 60 gold → 1 skill + 0.4 power |
| Dungeon party of 3, auto-continue to next floor | `dungeon`: needs ≥3 skill; 1 product → 1–2 floors + 1–6 material + 25% gem |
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
| Plays every evening | 94.5% | 18 |
| Skips optional chores 1 evening in 3 | 49.5% | — |
| Starts with 100 gold instead of 500 | 94.5% | similar |

The real game's `tools/progression-sim.mjs` reports 21–25 days to first
rebirth. The model lands a few sessions early, which is expected: it does not
model the Lv.65–100 slow stretch or the 4 late quest chapters' real targets.

### Sensitivity (forge `compare`)

| Knob | Values tried | Effect |
| --- | --- | --- |
| `gold.start` | 100 / 500 / 2000 | Almost none (chapters 22 / 21 / 21, buildings 14 / 15 / 16). Hunter income dwarfs starting gold. |
| `hunt.gains.power.chance` | 0.3 / 0.5 / 0.7 | Big. 0.3 → chapters 27, only 1 rebirth bonus (slower); 0.7 → chapters 18. Hunter level growth is the master pace knob. |
| `rebirth.needs.floor` | 10 / 15 / 20 | Full-time players: none (24.8% → 25.7% win per session). Casual/skipping players: sensitive — the tests only hold at 15. Dungeon depth is the casual bottleneck. |
| `rebirth.costs.gem` | 1 / 3 / 6 | 30% / 24.8% / 9.7% win per session. Gems come only from a 25% drop per dungeon run, so this is a hard RNG gate. |

## Balance notes for the real game (candidates, not applied)

1. **Starting gold is not a difficulty lever.** If early-game pressure is
   wanted, tune hunt income or first-level building costs, not the starting
   purse. Matches the `gold.start` comparison.
2. **Hunter XP/level speed sets the overall pace.** The model only slows down
   or speeds up cleanly by changing the level-gain chance; in the real game
   that is the XP curve from `ENEMIES` and quest thresholds in `QUESTS`.
3. **Gems are the hard gate on rebirth** because they only drop from dungeon
   chests. If Lv.100 hunters stall on gems rather than on level, add a
   guaranteed gem source (quest reward, daily dungeon first clear) or scale the
   cost. Compare `rebirth.costs.gem 1/3/6`.
4. **Dungeon auto-continue is the casual safety net.** Without it the
   "skips chores" profile drops from ~50% to ~5% first-rebirth share in an
   earlier draft. Do not remove or gate auto-continue behind late unlocks.
5. **Building upgrades scale with level and are capped by hall**, which maps
   cleanly to the `hall-cap` rule; the forge finds no contradiction there. The
   model stalls buildings around 14–16 levels, consistent with the late-game
   hall cap.
6. **Offline progress (8h)** is a care rule, not a simulated number. In the
   model, player skipping is the only thing that lowers outcomes, which matches
   the real design intent that idle time never punishes the player.

## Rerun

```sh
cd ../game-loop-forge   # sibling clone of work/mistvale
node bin/forge.js check  ../mistvale/docs/game-loop/mistvale.json
node bin/forge.js play   ../mistvale/docs/game-loop/mistvale.json
node bin/forge.js test   ../mistvale/docs/game-loop/mistvale.json
node bin/forge.js compare ../mistvale/docs/game-loop/mistvale.json rebirth.costs.gem 1 3 6
```
