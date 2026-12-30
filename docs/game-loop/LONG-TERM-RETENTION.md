# Mistvale: design optimisation for multi-year retention

This is a design plan, backed by a 365-session game-loop-forge model
(`mistvale-longterm.json`) and the current code/document state
(`docs/HANDOFF-2026-12-25.md`, `docs/BALANCE.md`, `src/pixel-game.js`).
Nothing in `src/` is changed by this document.

## 1. What the forge says about a 365-session Mistvale

The long-game model keeps the existing village loop and adds the long-term
tracks: endless dungeon floors, seasonal arena attempts, daily bounties,
rarity promotion, rebirths, ascension tiers, gem buying and a codex museum.

Check result: **0 errors, 0 warnings, 0 questions, 2 accepted.**

Accepted:

- `snowball` on `power` — prestige compounding is the point of an idle game.
  The live game caps a hunter at Lv.100 and resets on rebirth; the model lets
  the multiplier run to show long-term growth.
- `reward-heavy` — a cosy idle loop does not need a new verb every evening;
  year-long retention has to come from collection, ladder and ascension goals.

`play` at 365 sessions (200 simulations, typical active player):

| Session | gold | gems | strongest lv | dungeon floor | rebirths | rarity | codex | arena wins | ascension tier |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 876 | 1 | 5 | 1 | 0 | 1 | 2 | 1 | 1 |
| 37 | 1,956 | 156 | 59 | 55 | 1 | 3 | 71 | 37 | 1 |
| 92 | 1,654 | 440 | 50 | 138 | 11 | 3 | 174 | 92 | 2 |
| 183 | 1,831 | 592 | 4,732 | 274 | 138 | 3 | 347 | 183 | 2 |
| 274 | 776 | 582 | 52,891 | 411 | 320 | 3 | 350 | 274 | 3 |
| 365 | 866 | 573 | 154,330 | 547 | 502 | 3 | 350 | 365 | 3 |

`test` (all 3 hold):

- **Veteran** (every evening): 501 rebirths, floor 548, codex 350/350,
  arena 365 wins, ascension tier 3.
- **Busy** (skips half the optional steps): 267 rebirths, codex 350/350 —
  skipping never dead-ends.
- **Ladder fan** (never touches the dungeon): 365 arena wins — a second path
  is viable without the dungeon.

### What this exposes

1. **The codex runs out.** It reaches the 350 cap by around session 183
   (6 months) and then gives nothing for the second half of the year.
2. **Ascension is too slow after early tiers** in a balanced gold/gem economy
   (tier 3 after a year) unless tiers pay more or cost differently. It needs
   to be the reliable long-term ladder, not a 3-step side room.
3. **Arena never resets.** 365 wins means ladder fatigue; a season reset with
   a fresh goal is needed (the forge `seasons` card).
4. **Gold/gems reach a steady state** only because the model has a gem bundle
   sink; any new content must bring its own sink, or the live game will pile
   up gold again (our `progression-sim --promote` check already showed the
   promotion sink is what drains 117K gold to 25K).

## 2. What the live game has today (December 2026)

| Long-term hook | State in code | Gap |
| --- | --- | --- |
| Main quest chain | 22 chapters, final at rebirth | Ends in ~25 days of 1× play |
| Buildings | 14 buildings, total level 70 | Maxed around the same time |
| Difficulty | 5 tiers, unlocked by rebirths 1/3/5/10 | Top tier 噩夢 reached and then nothing above |
| Dungeon | Endless floors, chests every 2 floors, gear tiers Ⅰ–Ⅴ | No boss floor, depth rewards thin after Ⅴ |
| Arena | NPC ladder, 40-win curve, uncapped gems after 40, reward chests | No season reset; reward capped after 40 wins |
| Promotion (晉升) | rarity 普通→傳說, gold + gems | One-off sink, exhausts |
| Gear/monster collection | gear codex exists; 382 gear items, 22 monsters | No monster kill milestones; codex reward is flat |
| Real clock | `real-clock.js` with `localDayIndex()`; offline uses real time | No daily/weekly gameplay cadence |
| Existing unused hooks | mounts (`RIDEABLE`, `h.mount`), weather, mining/woodcutting? | Not live |

So the first 3–5 weeks are strong, but after the 22-chapter chain there is no
new goal, no calendar reason to return, and no seasonal reset. "Years" is not
achievable by tuning alone; it needs renewing goal loops that are cheap to
produce.

## 3. Four long-term engines to add

### A. Endless vertical progression (the spine)

- **Ascension tiers** beyond the five difficulties: every N rebirths (and a
  cleared hall) unlocks the next tier; monsters get stronger and all rewards
  rise (materials ×(1 + (tier−1)/2), gold/xp ×tier^0.75, gems through boss
  chests). Each tier adds a visible village landmark so it reads as progress.
  This is the `raise-tier` action in the forge model. Cost should scale with
  tier (gold ×tier + gems ×tier) so gold and gems both drain; every 5 tiers
  grants a new verb (new region, new dungeon biome, new relic slot) per the
  `new-verb` card rather than just a bigger number.
- **Endless dungeon**: every 10th floor is a boss floor (bigger chest,
  guaranteed gem + codex entry); every 25 floors unlocks a new biome/mob set.
  This keeps the ladder fan and the collector busy after floor 38.
- **Prestige depth**: rebirth currently gives +35% stats and reset. Add a
  small permanent choice at birth (3 picks: gold find, xp, dungeon loot) so
  each rebirth is a decision, not just a bar refill.

### B. Collection (the horizontal sink)

- **Monster codex with kill milestones** (50 / 200 / 500 kills): each milestone
  gives gems and a permanent +2% damage to that monster, and displays the
  monster's lore entry. (HANDOFF already proposed this.)
- **Gear codex milestones** every 5 entries already give +1%/+20% cap; extend
  the ceiling by adding more items/sets over time, and add a "museum" UI page
  that shows every set completed, with a small account-wide bonus per set.
  This is the `collection-set` / `showcase` action in the forge model.
- **Mounts and relics**: the engine already has `RIDEABLE`/`h.mount`
  (×1.3 speed); expose as collectables with dungeon drop tables. 6 mounts is
  a small, finite collection that respects the first-year pacing.
- **Mount + codex + monster milestones together raise the 350-entry cap**
  the forge model hit at session 183, so the collection engine still has
  something to hand out in year two.

### C. Seasonal cadence (the calendar reason)

- **Seasonal arena ladder** (4-week seasons via `real-clock.js`): ladder
  rating resets, end-of-season rewards (cosmetic frame + gems), record of
  past season bests kept forever. This turns the 365-win grind into monthly
  goals and is the forge `seasons` card. No loss of owned items on reset.
- **Forgiving daily bounties** (3/day, reset at local midnight): kill N of a
  monster, craft N meals, clear a floor, win an arena match. Rewards scale
  with hall level. Nothing breaks if you miss a day; no punishing streak.
- **Weekly community goal** (optional): a village-wide total (kills, dungeon
  floors) shown on the village board. If single-player only, use a local
  "village board" goal instead so the game stays offline-friendly.

### D. Social/meaning

- **Async leaderboards** (static JSON or local score table): weekly arena
  wins, highest dungeon floor, codex completion. No server required for a
  local "hall of heroes" list.
- **Leave a mark**: a player who clears a tier adds a decorative monument in
  their village and its name appears on the map label for later runs (forge
  `leave-a-mark`). This is the cheap single-player version of meaning.

## 4. Guardrails (from the forge checks and docs/BALANCE.md)

- Never punish returning players: keep the 8h offline cap and the full offline
  summary; skipped days never erase progress.
- Keep auto-continue default; casual/skipping profiles must remain viable (the
  forge `busy` profile still gets 267 rebirths and full codex in a year).
- Avoid black-hat pressure: no "lose your streak" and no energy gating. The
  forge `pressure-heavy` check exists for a reason; we do not want it firing.
- Every new currency needs a sink; every new goal needs a visible reward.
  `progression-sim --promote` already showed the promotion sink drains 117K
  gold to 25K; new systems must keep that balance.
- Re-run `progression-sim.mjs 60m` seeds 1–10 after any economy change and keep
  Q22 around 45–48m, floor 65–68, deaths 0–2 (see `BALANCE-FIX-2026-12.md`).

## 5. Suggested build order

**Phase 1 (fast, reuses existing systems)**
1. Daily bounties + forgiving daily reset (real-clock + 3 quest slots).
2. Monster codex kill milestones (50/200/500) + lore page.
3. Arena seasons (4-week reset, season best record, reward frame/gems).
4. Expose mounts as collectibles (already in engine).

**Phase 2 (spine)**
5. Ascension tiers beyond 噩夢 with scaling costs/rewards and 5-tier new verbs.
6. Dungeon boss every 10 floors + gem/codex drop + biome unlock every 25.
7. Quest chapters 23–30 (ascension + floor + collection gates) — matches
   HANDOFF next-step #2.

**Phase 3 (live cadence)**
8. Weekly village board goal + local hall of heroes.
9. Monument/leave-a-mark on tier clear.
10. Seasonal events (weather really affects drop tables, limited relic sets).

**Metrics to watch**: D1/D7/D30/D90 return rate, sessions per week, seasonal
arena participation, median codex completion at D30/D90 (target: codex not
finished before D180), ascension tier distribution at D90, gold/gem sinks
vs income, progression-sim 60m seed spread.

## 6. Status update (2026-12)

- **Implemented:** monster codex kill milestones (50/200/500 kills → 5/10/20 gems, +0.25% village attack/hp per milestone, shown in the 魔物圖鑑 modal via `game.monsterCodexSummary()`). Reviewed by Astra Team (APPROVE), `npm test` 16 suites PASS.
- **Implemented:** daily bounties (3 per real-clock day, deterministic per-day selection from 8-bounty pool, progress measured against day-start counters, claim once per day for gold/gems/materials, forgiving reset — nothing is lost by missing a day; shown at the top of the 村長委託 modal). Reviewed by Astra Team (APPROVE after fixing bounty variety and grid cell), `npm test` 16 suites PASS.
- **Implemented:** arena seasons (28 real-clock days; wins/losses and the opponent curve reset each season, lifetime best wins kept, season archive up to 12 seasons, end-of-season reward 5+ wins = 2 gems, 20+ = 5 gems, 50+ = 10 gems; rollover deferred while a match is active; shown in the arena modal as 賽季第 N/28 天). Reviewed by Astra Team (APPROVE), `npm test` 16 suites PASS.
- **Implemented:** mounts as collectibles (all 6 rideable species from `RIDEABLE`; tamed at 25 codex kills; each unlocked mount gives +1% village attack/hp, max +6%; hunter info page shows the collection with ride/dismount buttons and locked progress; old saves keep existing mounts). Also fixed the stale XP formula in the hunter detail UI (`xpNeed` / 訓练 hint now use the same ×1.4 curve as `pixel-game.js`). Reviewed by Astra Team (one stale trainHint denominator caught and fixed, then approved), `npm test` 16 suites PASS.
- **Phase 1 complete.** Remaining phases: ascension tiers, dungeon bosses/biomes, quest chapters 23–30, weekly board/ladder/leaderboards/monuments.

## 7. Model files

- `docs/game-loop/mistvale-longterm.json` — 365-session forge model
- `docs/game-loop/mistvale-longterm.md` — forge report
- `docs/game-loop/BALANCE-FIX-2026-12.md` — current live pacing fix and
  verification this plan builds on
