# Mistvale long game (years)

The village already runs itself. What keeps a player here for years is choosing which hunters to carry through endless rebirths, filling the collection, climbing the ladder and coming back for the daily and seasonal reasons to care.

**For:** Returning idle-RPG players who like collecting, optimizing and seasonal ladders  
**Players:** 1  
**Session:** A few minutes: collect offline loot, do daily bounties, push a dungeon floor, promote/rebirth, check the codex and ladder

## Loops

- **A round of hunting** (moment to moment): Hunters hunt on their own → again
- **Buy gems with spare gold** (moment to moment): Buy a bundle of gems from the merchant → again
- **One evening in the long game** (one session): A round of hunting ×8 → Push the endless dungeon (if possible) → Climb the seasonal arena ladder (if possible) → Daily bounties (if possible) → Promote a hunter's rarity (if possible) → Rebirth a Lv.100 hunter (if possible) → Ascend to a harder cycle (if possible) → Show the collection (if possible) → Buy gems with spare gold (if possible) → again
- **A hunter's whole life** (long term): Rebirth a Lv.100 hunter (if possible) → again

```mermaid
flowchart LR
  r_gold(["Village gold"])
  r_material(["Loot materials"])
  r_gem(["Gems"])
  r_power(["Strongest hunter level"])
  r_floor(["Dungeon best floor"])
  r_rebirths(["Total rebirths"])
  r_bonus(["Permanent rebirth bonus"])
  r_rarity(["Top hunter rarity tier"])
  r_codex(["Codex entries"])
  r_ladder(["Arena ladder wins"])
  r_tier(["Ascension tier"])
  r_daily(["Daily bounties left"])
  a_hunt["Hunters hunt on their own"]
  a_hunt --> r_material
  a_hunt --> r_gold
  r_rarity -. boosts .-> a_hunt
  a_hunt --> r_power
  r_bonus -. boosts .-> a_hunt
  a_hunt --> r_codex
  a_hunt -. may cost .-> r_gold
  a_dungeon["Push the endless dungeon"]
  r_material --> a_dungeon
  a_dungeon --> r_floor
  a_dungeon --> r_gem
  a_dungeon --> r_codex
  a_dungeon -. may cost .-> r_material
  a_arena-run["Climb the seasonal arena ladder"]
  r_daily --> a_arena-run
  a_arena-run --> r_gold
  a_arena-run --> r_gem
  a_arena-run --> r_power
  a_arena-run --> r_ladder
  a_arena-run -. may cost .-> r_gold
  a_daily-quest["Daily bounties"]
  r_daily --> a_daily-quest
  a_daily-quest --> r_gold
  a_daily-quest --> r_material
  a_daily-quest --> r_gem
  a_promote["Promote a hunter's rarity"]
  r_gold --> a_promote
  r_gem --> a_promote
  r_power -. needed .-> a_promote
  a_promote --> r_rarity
  a_rebirth-hunter["Rebirth a Lv.100 hunter"]
  r_power --> a_rebirth-hunter
  r_gem --> a_rebirth-hunter
  r_power -. needed .-> a_rebirth-hunter
  r_floor -. needed .-> a_rebirth-hunter
  a_rebirth-hunter --> r_bonus
  a_rebirth-hunter --> r_rebirths
  a_raise-tier["Ascend to a harder cycle"]
  r_gold --> a_raise-tier
  r_gem --> a_raise-tier
  r_rebirths -. needed .-> a_raise-tier
  r_ladder -. needed .-> a_raise-tier
  a_raise-tier --> r_tier
  a_showcase["Show the collection"]
  r_material --> a_showcase
  r_codex -. needed .-> a_showcase
  a_showcase --> r_gem
  a_showcase --> r_gold
  a_buy-gem["Buy a bundle of gems from the merchant"]
  r_gold --> a_buy-gem
  a_buy-gem --> r_gem
```

## Actions

### Hunters hunt on their own

Auto-hunting brings loot, gold and experience, and sometimes a new codex entry.

- **Gives:** 1 to 3 Loot materials, 5 to 12 Village gold for each Top hunter rarity tier, 1 Strongest hunter level for each Permanent rebirth bonus (40% of the time), 1 Codex entries (20% of the time)
- **Risk:** 8% chance to lose 10 Village gold
- **Choice:** Stay in the safe zone, or move to the region that matches your strongest hunter for better codex odds.
- **Feedback:** Loot pops, the codex ticks up, and a hunter walks it all home.

### Push the endless dungeon

Send a party one floor deeper. Every floor pays gems and materials, every ten floors a boss chest.

- **Costs:** 6 Loot materials
- **Gives:** 1 to 2 Dungeon best floor, 1 Gems (30% of the time), 1 Codex entries (30% of the time)
- **Risk:** 15% chance to lose 4 Loot materials
- **Choice:** Push one more floor with a tired party, or stop and heal for tomorrow.
- **Feedback:** The party vanishes through the door and comes back with a glowing chest.

### Climb the seasonal arena ladder

Three hunters fight the NPC ladder. Wins pay gold, gems and ladder rating; the ladder resets each season.

- **Costs:** 1 Daily bounties left
- **Gives:** 120 Village gold, 1 Gems (20% of the time), 1 Strongest hunter level (30% of the time), 1 Arena ladder wins
- **Risk:** 30% chance to lose 20 Village gold
- **Choice:** Spend today's attempt on the ladder, or save the squad for the dungeon boss.
- **Feedback:** The arena gate opens and the ladder number moves up or down.

### Daily bounties

Three short bounties a day pay gold, materials and a gem.

- **Costs:** 1 Daily bounties left
- **Gives:** 200 Village gold, 10 Loot materials, 1 Gems
- **Feedback:** The bounty board stamps today's three seals.

### Promote a hunter's rarity

Spend village gold and gems to raise one hunter one rarity tier.

- **Needs:** 25 Strongest hunter level
- **Costs:** 1200 Village gold for each Top hunter rarity tier, 4 Gems for each Top hunter rarity tier
- **Gives:** 1 Top hunter rarity tier
- **Choice:** Spend a building's worth of gold on one hunter, or spread it across the roster.
- **Feedback:** The hunter card frame turns a new colour and their stats jump.

### Rebirth a Lv.100 hunter

Reset one Lv.100 hunter to Lv.1 at the sanctuary, keep a permanent bonus and count one rebirth.

- **Needs:** 100 Strongest hunter level, 20 Dungeon best floor
- **Costs:** 100 Strongest hunter level, 3 Gems
- **Gives:** 1 Permanent rebirth bonus, 1 Total rebirths
- **Choice:** Rebirth now for the permanent bonus, or push the dungeon one more floor first.
- **Feedback:** Light pours out of the sanctuary and the hunter starts again, stronger than before.

### Ascend to a harder cycle

After five rebirths, the village can enter the next ascension tier: monsters are tougher, everything pays more.

- **Needs:** 5 Total rebirths, 20 Arena ladder wins
- **Costs:** 1500 Village gold for each Ascension tier, 6 Gems for each Ascension tier
- **Gives:** 1 Ascension tier
- **Choice:** Stay in a comfortable tier and farm, or ascend for better returns and risk.
- **Feedback:** The sky changes colour over the village and the hunters look up.

### Show the collection

Every set of codex entries fills the village museum slot and pays a small gem reward.

- **Needs:** 20 Codex entries
- **Costs:** 12 Loot materials
- **Gives:** 2 Gems, 100 Village gold
- **Choice:** Keep hunting for the last missing entries, or spend the afternoon showing off the set.
- **Feedback:** Visitors stand in front of the display cases and the codex page glows.

### Buy a bundle of gems from the merchant

Pay village gold for a gem at the trading post.

- **Costs:** 2500 Village gold
- **Gives:** 10 Gems
- **Choice:** Spend the spare gold on gems now, or keep it for a rarity promotion.
- **Feedback:** A small glowing gem lands in the chest.

## Rules

### Setting up

1. The village starts with gold, seven hunters and a hall. Everything else is built from here.

### Playing

1. Hunters **Hunters hunt on their own** without the player. Each evening the player picks which daily attempts and long-term tracks to spend: **Push the endless dungeon**, **Climb the seasonal arena ladder**, **Promote a hunter's rarity**, **Rebirth a Lv.100 hunter**.

### Limits

1. Every tier can always be farmed at the player's own pace; ascending is optional and never takes away what is already owned.

### Scoring

1. Rebirths, dungeon floors, arena wins, rarity and codex entries all count toward the everlasting record.

### Looking after the player

1. Bounties and arena attempts come back every day. If a player misses a day, nothing is lost and no streak is broken by force.
2. Away from the game the village keeps hunting for up to 8 hours; nothing is lost, and the game tells you what happened.

## The player's journey

### Discovery

The first evening, a hunter brings back loot and the codex gains its first entry.

- **Early first win:** The player does something that clearly works within the first few minutes.
- **Collection set:** Single finds are pleasant. A complete set does something.

### Onboarding

By the first week the player has done a daily bounty, a promotion and a dungeon run without being told.

- **Streak:** Coming back regularly builds a run that the player wants to keep.
- **Visible progress:** The player can always see how far they have come and what is next.

### Scaffolding

Mid-game the player picks a long-term project: push the dungeon, climb the ladder, or complete the codex.

- **Seasons:** The rules or goals change for a while, then change again.
- **Rising challenge:** The task gets harder at about the speed the player gets better.
- **Mastery marks:** Optional, harder ways to do something the player can already do.

### Endgame

Endless ascension tiers, seasonal ladders and codex completion give a reason to return every week for years.

- **Leave a mark:** A veteran makes one lasting change that later players will find.
- **Rare find:** A few things are hard to get, and everyone knows roughly how hard.
- **Small league:** Players compare themselves with a few people near their own level.

## Why people would play

| Core Drive | You aim for | The design shows |  |
| --- | --- | --- | --- |
| Epic Meaning & Calling | 3 | 5 | `█████░░░░░` |
| Development & Accomplishment | 8 | 10 | `██████████` |
| Empowerment of Creativity & Feedback | – | 10 | `██████████` |
| Ownership & Possession | 7 | 10 | `██████████` |
| Social Influence & Relatedness | 4 | 8 | `████████░░` |
| Scarcity & Impatience | – | 10 | `██████████` |
| Unpredictability & Curiosity | 5 | 10 | `██████████` |
| Loss & Avoidance | – | 10 | `██████████` |

The third column counts what is written in the actions and phases. It shows emphasis and does not predict whether people will enjoy the game.

## Simulated play

200 plays of up to 365 sessions each, following the loops exactly as written and never paying real money.

| Action | First done in session | Times per session |
| --- | --- | --- |
| Hunters hunt on their own | 1 | 8 |
| Push the endless dungeon | 1 | 1 |
| Climb the seasonal arena ladder | 1 | 1 |
| Daily bounties | 1 | 1 |
| Promote a hunter's rarity | 9 | 0 |
| Rebirth a Lv.100 hunter | 28 | 1.4 |
| Ascend to a harder cycle | 69 | 0 |
| Show the collection | 11 | 1 |
| Buy a bundle of gems from the merchant | 6 | 0.2 |

## Tests

### Plays every evening for a year, does every optional step: holds

- "Total rebirths" at the end: 501, wanted 100 to 100000
- "Dungeon best floor" at the end: 548, wanted 200 to 100000
- "Codex entries" at the end: 350, wanted 200 to 350
- "Arena ladder wins" at the end: 365, wanted 100 to 100000
- "Ascension tier" at the end: 3, wanted 2 to 50
- 0% of plays run out of things to do, wanted none

### Plays a few evenings a week and skips half the optional steps: holds

- "Total rebirths" at the end: 267, wanted 30 to 100000
- "Codex entries" at the end: 350, wanted 100 to 350
- 0% of plays run out of things to do, wanted none

### Never touches the dungeon, only hunts and climbs the arena: holds

- "Arena ladder wins" at the end: 365, wanted 100 to 100000
- 0% of plays run out of things to do, wanted none

## Decided on purpose

- **Growth keeps speeding up** (`snowball`, power). Prestige growth is the point of an idle game. The real game caps a hunter at Lv.100 and resets on rebirth; this model lets the multiplier compound to show long-term runaway.
- **Most of the pull is what players get** (`reward-heavy`). The core loop is a cosy idle game; the reward is the village visibly growing. Year-long retention comes from collection, ladder and ascension goals, not from novel verbs every evening.

---

<sub>The eight Core Drives, White Hat / Black Hat, Left Brain / Right Brain and the four phases come from the Octalysis Framework by Yu-kai Chou. The explanations here are this project's own words.</sub>
