# Mistvale (暮影村)

You are the village chief of a pixel town. Hire hunters, let them hunt for you, turn what they bring back into meals, gear and stronger hunters, and rebuild the village until one hunter is ready to be reborn.

**For:** Busy players who leave an idle village running and check back in the evening  
**Players:** 1  
**Session:** A few minutes in the evening: collect loot, trade, cook, craft, upgrade, send a dungeon party

## Loops

- **A round of hunting** (moment to moment): Hunters hunt on their own → again
- **One evening in the village** (one session): A round of hunting ×8 → Hunt a harder zone (if possible) → Buy loot at the trading post (if possible) → Cook meals (if possible) → Hunters buy supplies (if possible) → Forge gear (if possible) → Hunters buy gear (if possible) → Promote a hunter rarity (if possible) → Train and enhance (if possible) → Upgrade a building (if possible) → Send a dungeon party (if possible) → Enter the arena ladder (if possible) → Claim a quest chapter (if possible) → Rebirth a Lv.100 hunter (if possible) → again
- **A hunter's whole life** (long term): Rebirth a Lv.100 hunter (if possible) → again

```mermaid
flowchart LR
  r_gold(["Village gold"])
  r_material(["Loot materials"])
  r_product(["Meals and supplies"])
  r_gear(["Forged gear"])
  r_building(["Building levels"])
  r_skill(["Skill and weapon upgrades"])
  r_power(["Strongest hunter level"])
  r_floor(["Dungeon best floor"])
  r_gem(["Gems"])
  r_chapter(["Quest chapters done"])
  r_bonus(["Permanent rebirth bonus"])
  r_rarity(["Top hunter rarity tier"])
  a_hunt["Hunters hunt on their own"]
  a_hunt --> r_material
  a_hunt --> r_gold
  r_rarity -. boosts .-> a_hunt
  a_hunt --> r_power
  r_bonus -. boosts .-> a_hunt
  a_hunt -. may cost .-> r_gold
  a_trade["Buy loot at the trading post"]
  r_gold --> a_trade
  a_trade --> r_material
  a_cook["Cook meals"]
  r_material --> a_cook
  a_cook --> r_product
  a_sell-supplies["Hunters buy supplies"]
  r_product --> a_sell-supplies
  a_sell-supplies --> r_gold
  a_sell-supplies --> r_power
  a_forge["Forge gear"]
  r_gold --> a_forge
  r_material --> a_forge
  a_forge --> r_gear
  a_sell-gear["Hunters buy gear"]
  r_gear --> a_sell-gear
  a_sell-gear --> r_gold
  a_sell-gear --> r_power
  a_upgrade["Upgrade a building"]
  r_gold --> a_upgrade
  r_material --> a_upgrade
  r_chapter -. needed .-> a_upgrade
  a_upgrade --> r_building
  a_upgrade --> r_chapter
  a_train["Train and enhance"]
  r_gold --> a_train
  a_train --> r_skill
  a_train --> r_power
  a_dungeon["Send a dungeon party"]
  r_product --> a_dungeon
  r_skill -. needed .-> a_dungeon
  a_dungeon --> r_floor
  a_dungeon --> r_gem
  a_dungeon --> r_material
  a_dungeon -. may cost .-> r_product
  a_claim-quest["Claim a quest chapter"]
  a_claim-quest --> r_chapter
  a_claim-quest --> r_gold
  a_claim-quest --> r_material
  a_rebirth["Rebirth a Lv.100 hunter"]
  r_power --> a_rebirth
  r_gem --> a_rebirth
  r_power -. needed .-> a_rebirth
  r_floor -. needed .-> a_rebirth
  a_rebirth --> r_bonus
  a_promote["Promote a hunter rarity"]
  r_gold --> a_promote
  r_gem --> a_promote
  r_power -. needed .-> a_promote
  a_promote --> r_rarity
  a_arena["Enter the arena ladder"]
  r_power -. needed .-> a_arena
  a_arena --> r_gold
  a_arena --> r_gem
  a_arena --> r_power
  a_arena -. may cost .-> r_gold
  a_hard-zone["Hunt a harder zone"]
  r_power -. needed .-> a_hard-zone
  a_hard-zone --> r_material
  a_hard-zone --> r_gold
  a_hard-zone --> r_power
  a_hard-zone -. may cost .-> r_gold
```

## Actions

### Hunters hunt on their own

The hunters in the field fight monsters and drag the loot home.

- **Gives:** 2 to 5 Loot materials, 15 to 40 Village gold for each Top hunter rarity tier, 1 Strongest hunter level for each Permanent rebirth bonus (50% of the time)
- **Risk:** 10% chance to lose 10 Village gold
- **Choice:** Leave the hunters in the safe forest, or push them into a harder zone for more loot and more risk.
- **Feedback:** Loot drops pop out of each monster and the hunter walks it back to the village.

### Buy loot at the trading post

Post a buying order so hunters sell their loot to the village.

- **Costs:** 30 Village gold
- **Gives:** 6 Loot materials
- **Choice:** Gold now or materials now, whichever the village is short of.
- **Feedback:** The trading post board flips to the new order.

### Cook meals

Turn materials into meals at the restaurant.

- **Costs:** 3 Loot materials
- **Gives:** 2 Meals and supplies
- **Feedback:** The kitchen window lights up and hungry hunters queue.

### Hunters buy supplies

Hungry, tired or hurt hunters buy what they need and pay the village.

- **Costs:** 1 Meals and supplies
- **Gives:** 50 Village gold, 1 Strongest hunter level (30% of the time)
- **Feedback:** Coins land in the village chest and the hunter goes back out happier.

### Forge gear

Spend materials and gold to forge a weapon or armour for the shop.

- **Costs:** 25 Village gold, 4 Loot materials
- **Gives:** 1 Forged gear
- **Feedback:** The anvil rings and a new item appears on the shop shelf.

### Hunters buy gear

A hunter buys the forged gear and becomes a little stronger.

- **Costs:** 1 Forged gear
- **Gives:** 70 Village gold, 1 Strongest hunter level
- **Choice:** Sell the sword for gold, or keep it for a hunter who is close to the next level.
- **Feedback:** The hunter equips it on the spot and hits harder in the next fight.

### Upgrade a building

Spend gold and materials to raise one building one level. The hall caps the rest.

- **Needs:** 2 Quest chapters done
- **Costs:** 90 Village gold for each Building levels, 6 Loot materials for each Building levels
- **Gives:** 1 Building levels, 1 Quest chapters done (15% of the time)
- **Choice:** Raise the restaurant so hunters eat better, or the hall so everything else can go higher.
- **Feedback:** Scaffolding goes up, the roof pops a level higher, and a quest chapter may tick over.

### Train and enhance

Pay gold to train a hunter, teach a skill or enhance a weapon.

- **Costs:** 60 Village gold
- **Gives:** 1 Skill and weapon upgrades, 1 Strongest hunter level (40% of the time)
- **Choice:** Spend on one hunter who is close to rebirth, or spread it across the roster.
- **Feedback:** A skill level ticks up and the hunter tries the new move in the yard.

### Send a dungeon party

Send three hunters into the dungeon to push one floor deeper.

- **Needs:** 3 Skill and weapon upgrades
- **Costs:** 1 Meals and supplies
- **Gives:** 1 to 2 Dungeon best floor, 1 Gems (25% of the time), 3 to 6 Loot materials
- **Risk:** 20% chance to lose 1 Meals and supplies
- **Choice:** Push one more floor with tired hunters, or pull them out and heal first.
- **Feedback:** The party disappears through the door and comes back with a chest.

### Claim a quest chapter

Turn in a finished quest at the bounty board and collect the reward.

- **Gives:** 1 Quest chapters done, 300 Village gold, 20 Loot materials
- **Feedback:** The chapter stamp lands with a thud and the reward pours into the chest.

### Rebirth a Lv.100 hunter

At the sanctuary, reset a Lv.100 hunter back to Lv.1 and keep a permanent bonus.

- **Needs:** 100 Strongest hunter level, 15 Dungeon best floor
- **Costs:** 100 Strongest hunter level, 3 Gems
- **Gives:** 1 Permanent rebirth bonus
- **Choice:** Reset your strongest hunter now, or push the dungeon a little further first.
- **Feedback:** Light pours out of the sanctuary and the hunter starts again, stronger than before.

### Promote a hunter rarity

Spend village gold and gems at the sanctuary to raise a hunter one rarity tier.

- **Needs:** 25 Strongest hunter level
- **Costs:** 1200 Village gold for each Top hunter rarity tier, 4 Gems for each Top hunter rarity tier
- **Gives:** 1 Top hunter rarity tier
- **Choice:** Spend a whole building upgrade worth of gold on one hunter, or keep building the village.
- **Feedback:** The hunter card frame turns a new colour and their stats jump.

### Enter the arena ladder

Send three hunters against the NPC ladder; each win pays gold, xp and every fifth win pays gems.

- **Needs:** 20 Strongest hunter level
- **Gives:** 120 Village gold, 1 Gems (20% of the time), 1 Strongest hunter level (30% of the time)
- **Risk:** 30% chance to lose 20 Village gold
- **Feedback:** The arena gate opens and the ladder score moves.

### Hunt a harder zone

Send the hunters into a more dangerous region for better loot. The danger is optional; nothing forces it.

- **Needs:** 40 Strongest hunter level
- **Gives:** 4 to 9 Loot materials, 40 to 90 Village gold, 1 Strongest hunter level (50% of the time)
- **Risk:** 12% chance to lose 30 Village gold
- **Choice:** Stay in the safe zone and take steady loot, or risk the harder zone for more of everything.
- **Feedback:** The region sign changes and the loot drops get bigger.

## Rules

### Setting up

1. The village starts with gold, seven hunters and a hall. Everything else is built from here.

### Playing

1. Hunters **Hunters hunt on their own** without the player. The player only steps in to trade, cook, forge, upgrade and send the dungeon party.

### Limits

1. No building can go higher than the hall level, so the hall has to grow first.

### Scoring

1. The 22 quest chapters mark the road from first recruit to first rebirth.

### Winning

1. When one hunter reaches Lv.100 and is reborn at the sanctuary for the first time, the first life of the village is complete.

### Looking after the player

1. Away from the game the village keeps hunting for up to 8 hours: first 60 seconds are replayed, the next 180 seconds set the rate, service income is capped by stock and gear is bought once. Nothing is lost while you are gone.

## The player's journey

### Discovery

The first evening, a hunter brings back loot and the chest fills up.

- **Something to look after:** A creature, garden or place responds to being looked after.
- **Early first win:** The player does something that clearly works within the first few minutes.

### Onboarding

By the third evening the player can cook, sell, forge and upgrade without being told.

- **Visible progress:** The player can always see how far they have come and what is next.
- **Many routes:** Every goal can be reached in at least two different ways.

### Scaffolding

Mid-game the player chooses which hunter to push toward Lv.100 and how deep the dungeon goes.

- **Rising challenge:** The task gets harder at about the speed the player gets better.
- **Mastery marks:** Optional, harder ways to do something the player can already do.
- **Home base:** A place that grows as the player plays, and shows what they have done.

### Endgame

The first rebirth resets one hunter but keeps a permanent bonus, and the next cycle starts faster.

- **Starter gift:** The player is given one real, useful thing before they are asked for anything.

## Why people would play

| Core Drive | You aim for | The design shows |  |
| --- | --- | --- | --- |
| Epic Meaning & Calling | 3 | 0 | `░░░░░░░░░░` |
| Development & Accomplishment | 7 | 10 | `██████████` |
| Empowerment of Creativity & Feedback | – | 10 | `██████████` |
| Ownership & Possession | 6 | 10 | `██████████` |
| Social Influence & Relatedness | – | 0 | `░░░░░░░░░░` |
| Scarcity & Impatience | – | 0 | `░░░░░░░░░░` |
| Unpredictability & Curiosity | 5 | 10 | `██████████` |
| Loss & Avoidance | – | 10 | `██████████` |

The third column counts what is written in the actions and phases. It shows emphasis and does not predict whether people will enjoy the game.

## Simulated play

200 plays of up to 24 sessions each, following the loops exactly as written and never paying real money.

| Action | First done in session | Times per session |
| --- | --- | --- |
| Hunters hunt on their own | 1 | 6.2 |
| Buy loot at the trading post | 1 | 0.7 |
| Cook meals | 1 | 0.7 |
| Hunters buy supplies | 1 | 0.7 |
| Forge gear | 1 | 0.7 |
| Hunters buy gear | 1 | 0.7 |
| Upgrade a building | 2 | 0.6 |
| Train and enhance | 1 | 0.7 |
| Send a dungeon party | 3 | 0.7 |
| Claim a quest chapter | 1 | 0.7 |
| Rebirth a Lv.100 hunter | 17 | 0 |
| Promote a hunter rarity | 11 | 0 |
| Enter the arena ladder | 4 | 0.6 |
| Hunt a harder zone | 7 | 0.5 |

- `first-prestige` (win) ends 30% of sessions.

## Tests

### Plays every evening, does every optional step: holds

- The rule "first-prestige" comes up in 95.5% of plays, wanted 70% to 100%
- The rule "first-prestige" first comes up in session 17, wanted 12 to 26
- "Quest chapters done" at the end: 20, wanted 10 to 22
- 0% of plays run out of things to do, wanted none

### Someone who skips the optional village chores one evening in three: holds

- The rule "first-prestige" comes up in 48.5% of plays, wanted 20% to 90%
- "Strongest hunter level" at the end: 37, wanted 1 to 400
- 0% of plays run out of things to do, wanted none

### What if the village started with only 100 gold instead of 500?: holds

- The rule "first-prestige" comes up in 96.5% of plays, wanted 70% to 100%
- "Quest chapters done" at the end: 21, wanted 10 to 22
- 0% of plays run out of things to do, wanted none

## Decided on purpose

- **Most of the pull is what players get** (`reward-heavy`). The core loop is a cosy idle game; the reward is the village visibly growing, not novelty. The player-facing choices sit in the evening loop (trade, forge, dungeon, rebirth).

---

<sub>The eight Core Drives, White Hat / Black Hat, Left Brain / Right Brain and the four phases come from the Octalysis Framework by Yu-kai Chou. The explanations here are this project's own words.</sub>
