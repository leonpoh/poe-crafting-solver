# Known limitations

Everything the site assumes, approximates or leaves out, in one list. Each item says which way it can
err and where the details are. If you find a limitation that isn't here, add it.

Rule for the site's own words: where one of these touches a number on screen, the screen says so (an
estimate label, "at most", "at least"). See [copy-audit.md](copy-audit.md).

## Assumed numbers (the sources don't publish them)

| What | What we assume | Effect | Where |
|---|---|---|---|
| **What a bone offers** | One of the three is desecrated for certain, each of the other two 8% of the time, from 200 bones players counted on one bow with one side open. That prefix and suffix are even with room on both, and that every bone and item has the 8%, are assumed | A Desecration without a boss omen | `packages/engine/src/bone.ts`; engineering-notes, "desecration and bones" |
| **Rune modifiers' weights** | From a players' sheet that states no sample size | A craft with one of the six "Can roll …" runes | `tools/refresh/rune_weights.json` |
| **Essence of the Infinite** | Strength, Dexterity and Intelligence taken as equally likely; no source states it outright. The simulator still lets you pick | Crafts that use it | `essencePickChance`, probability.ts |
| **Okay essences** ("Anything except mods I don't want") | The card names the cheapest okay essence. If the item already has that kind of modifier rolled, the game refuses it: use another okay one | Crafts by the mods you don't want | `cheapestEssence`, okayMods.ts |
| **Unpublished normal mod weights** | Taken from Craft of Exile where poe2db has none, else assumed and labelled an estimate | That mod's odds | engineering-notes, "what an item can hold" |
| **1.0 weights nobody has published yet** | poe2db lists 1.0's new and reworded tiers only as a placeholder. A reworded tier takes the 0.5.5 weight of the tier it replaced (142 tiers: crit on martial weapons, Spell Damage and spell skill levels on wands, staves and foci, the quiver's arrows, the sceptre's minion level); a brand-new mod takes the middle weight other gear gives it, else 1000 (125 tiers: charges, Glory, Rage, ailment magnitude, grenades, trap skills) | Plans aiming for them, marked as an estimate | `tools/refresh/carry_weights.mjs`, `apply_weights.mjs`; engineering-notes, "Data pipeline" |
| **Desecrating a trap** | A trap takes the Jawbone since 2026-12-17 (1.0's trap bases carry the `weapon` tag). Its draw holds poe2db's 12 trap mods plus the 6 general weapon ones (Penetration and the like) the game files spawn on `weapon`, which poe2db's trap page leaves out: the maintainer's call (2026-12-17) to follow the game files. Not seen on a real trap in game | A trap's bone odds, if poe2db is right | `probability.ts` (`BONE_BY_CATEGORY`), `tools/refresh/apply_trap_desecrated.mjs` |
| **Shields on 1.0** | poe2db has no 1.0 shield modifier pages yet: shield weights and their essence and desecrated rows are 0.5.5's | Shield crafts | engineering-notes, "Data pipeline" |
| **Fracturing an item holding a desecrated mod** | From 1.0 a desecrated mod cannot be fractured and the orb needs four it can lock. The planner treats the mod a bone placed as desecrated whichever pool it came from (the game marks it "(desecrated)"); a target that could be either a desecrated or an ordinary mod stops the orb being planned while it is on the item | Crafts that would fracture after a bone | `markovActions.ts` (`fractureOutcomes`) |
| **The 1.0 swords and traps** | Their modifiers come from the game's files before 1.0 and nobody publishes their weights yet (daggers' are published and used since 2026-12-30): each weight is the middle one the older weapons give the same modifier, else 1000. | Every craft on them, marked as an estimate | `tools/refresh/apply_weights.mjs` ('other-weapon'); engineering-notes, "Data pipeline" |
| **Rune modifier pools** | Assumed weights | Rune routes | engineering-notes, "what an item can hold" |
| **Jewel weights and caps** | Weights assumed; the 2 + 2 cap traced indirectly | Jewel crafts | `tools/refresh/apply_jewels.mjs` |
| **A jewel's one crafted mod, across two steps** | A two-step craft lets one step use the liquid emotion, by a fixed rule (0.6% dearer than the other way at worst on 18 splits measured). Step 2 is solved from one start, so where step 1 could craft either of two mods it assumes one, and its card may name the other | Two-step jewel crafts | `craftedSlot.ts` (`emotionSlot`); validation.md, 2026-12-26 |
| **The Abyss, Breach, Delirium and Expedition tablets' own modifiers** | Never counted: each assumed at weight 500, the median of the counted tablet-specific suffixes. One Expedition modifier has no trade id yet (Exiled Exchange 2 lacks it), so a search leaves it out | Those tablets' plans | `tools/refresh/apply_tablets.mjs`, `data/tablets/trade-stats.json` `untraded` |
| **Bloodvials (1.0 Reforging Bench)** | Each Bloodforged mod is taken as equally likely (the game data only says which can roll). The draw leaves out mods whose family a wanted mod holds, but not those of junk mods (junk is not tracked). A sceptre's two have no trade id, so a trade search leaves them out | Plans aiming for a Bloodforged mod | `markovForgemark.ts`, `apply_bloodforged.mjs`; odds said on screen |
| **Forgemarks (1.0 Reforging Bench)** | The new mod's odds are the item's normal pool weights (the game publishes none). Several marks reforged together are all of one strength (the bench takes a mix), an item is given up on when the reforge locks any mod the craft can't use, an item holding a crafted or desecrated mod is never marked, and a mark goes only on an item holding none of the wanted mods yet (the maintainer's call, 2026-12-16), so a plan that would mark mid-step, where that is cheaper, is not found; and one mark per reforge (same call), never several at once. Weighed only with the top search effort, where the Fracturing Orb is | Plans that reforge | `markovForgemark.ts`; odds said on screen |
| **1.0.1's changed odds** | The patch notes' change applied to the number published before it, as no source lists the new one yet. "Roughly 50% more often" (Fire, Cold, Lightning and Chaos Damage on rings) is read as exactly 50% and labelled an estimate; the sceptre's new Puppet Master mod is assumed 1000 | Those mods' odds | `data/weights/patch-1.0.1.json` |
| **Boss omens on belts and quivers** | Allowed. The omens say "Weapon or Jewellery"; the game's glossary names amulets and rings as jewellery, not belts, and says nothing of quivers. Players' lists show boss mods on both | Plans that use one there | `bossOmenAllowed` (probability.ts) |
| **A liquid emotion on a full side** | It takes the mod it removes from its own full side, as a Perfect Essence does (that one was tried in game, 2026-12-31; an emotion, whose text is the same, was not) | Jewels that use one | engineering-notes, "The MDP solver" |
| **The Mark of the Abyssal Lord's minimum level** | 40% of the item's level, from players' tests, and like any minimum level it keeps a mod's best tier | A bone on a Mark | `abyssMarkFloor` |
| **Fracturing Orb** | Each mod on the item equally likely to be locked (the source says only "random") | Every plan that fractures | `markovFracture.ts`; shown on screen |
| **Mods that come fractured (1.0)** | The Essence of the Breach's "+20% to Maximum Quality" and a jewel's "+1 Prefix/Suffix Modifier allowed" (Potent Liquid Contempt) are locked for good. No source says whether either can go on an item already holding a fractured mod; the planner allows it on a held one, and plans no Fracturing Orb, Forgemark or Bloodvial in a craft that wants the Breach mod | Those crafts | `comesFractured.ts`; engineering-notes, "essences" |
| **Whittling ties** | Mods of the same lowest level taken evenly | Whittled Chaos odds | ALGORITHM.md |
| **Prices** | poe.ninja's; a thin or missing market is inferred from neighbours (essences from their other levels) | Which plan wins, not only the total | `tools/refresh/prices.mjs`; the price note on screen |
| **Base price** | A placeholder the player can edit, with a "check on trade" link | The total | the simple page's base price box |

## Approximations in the true cost

- **Which junk is on the item.** The solver counts junk mods per side, not which ones, so the families junk
  blocks from the next roll are **averaged**, over every set of families they could be. One move's odds can be off by several points (a Greater
  Exalt read at 80.7% against 73.2% played, 2026-12-03). Since 2026-12-30 the whole craft's cost sits within about 2% of the plan played out
  on the crafts measured (it was up to 9% dear with bones). It can read cheap where a side has few families: an
  all-attribute body armour (five prefix families) wanting Spirit and Cold Resistance reads about 10% low (2026-12-28).
  Tracking each junk family would make it exact and multiply the solve's size; kept as is, the
  maintainer's call, 2026-12-03. validation.md, "Known limitation: the solver does not know WHICH junk".
- **Which side a pasted Mark of the Abyssal Lord is on.** The data has the Mark as a prefix only, so an item you hold with it
  on a suffix is read as holding one more prefix and one fewer suffix, and with three other prefixes one of the four is left out. The
  bone that replaces it is planned the same; moves played before that bone can be off either way.
- **Two mods blocking one wanted mod.** Strength and Intelligence can both sit on an item and both keep a desecrated
  "+Strength and Intelligence" off. An item you hold with both is counted right. A craft that rolls the second one on the
  way still counts the two as one, so in that rare spot a step can name an orb the item has no room for; the
  cost moved by 0.03% at most on the crafts measured. engineering-notes, "Two siblings can block one target together".
- **Whittling reads cautiously.** Where the solver can't tell whether junk sits below a wanted mod, it
  assumes the Omen takes the wanted mod. A plan that whittles can read a little **dear**, and the card says
  the cost is an upper estimate there. engineering-notes, "The MDP plays the Omen of Whittling".
- **Hinekora's Lock reads dear.** The solver counts only the preview of the orb you then use, not the free
  previews of other orbs. It can only overstate the cost.
- **Whittling only after the fracture** (on the biggest crafts). The answer is exact for that rule, and the
  page says a plan that whittles earlier could be cheaper.
- **Greedy search on crafts too big to weigh Fracturing and Whittling together.** A real plan's exact cost,
  but a cheaper plan may exist; the page says so.
- **Budget odds** ("how often this finishes within X") add the steps' cost spreads as if independent, and
  step 2's spread starts from a clean rare. Shown as estimates. `src/simple/budget.ts`.
- **A craft by the mods you don't want counts the okay mods; it does not know which one landed.** Its cost is an estimate:
  usually within 10% of playing the plan out, most often a little high, up to about 20% high with every desecrated mod ticked
  (`docs/validation.md`, 2026-12-26).

## Answers that are a bound, not exact

- A big plan another player found and the server couldn't check (150,000 states or more) is **checked
  in your browser** before it is shown: its own moves, odds, prices and sums. The quick check does not
  look for a cheaper plan.
- After a price refresh, such a big plan is **re-costed** at today's prices and shown as **"at most"**: a
  cheaper plan may exist at the new prices. Its steps are shown; how its cost spreads is not.
- A solve stopped early shows "at most" (from a white base) or "at least" (from a held item).

## Moves and rules not modelled

- **Sockets.** A rune is assumed to have a free socket. The rune note prices the Artificer's Orb that adds one
  beside the rune, but no plan adds it to its cost: how many sockets your base already has isn't known.
- **Catalyst quality** (rings and amulets). Every Exalt under the Omen of Catalysing Exaltation is priced as if the
  item had no quality, so it buys the catalysts to refill from 0% each time (the omen uses the quality up). A held
  item's own quality is read but not credited there. The base is raised before its mods, so the ones thrown away before that Exalt are counted
  too, by a start over's cost in the search. A base that does reach that Exalt is then counted twice in the search, never in
  the total, so such a plan can start over a little too seldom (up to 2.1% dearer on the rings and amulets measured). How much one catalyst adds at an item level, and the omen's
  multiplier between the two measured points (x5 at 20%, x7.5 at 40%), are estimates. Catalyst quality is not
  modelled on jewels (Refined catalysts).
- **The quality step.** Quality goes on the base before its mods, so its cost is counted for the first base and for every new
  white base the plan starts over on, on average. The search weighs it since 2026-12-30: a start over costs the new base's
  quality too, always the usual one (20%, a ring's or amulet's own limit), so a quality a player types changes the cost and not
  the plan. With no base price typed, and quality on thrown-away bases more than half the cost, the cost card says so and asks
  for a base price. How much a Whetstone, a Scrap, an
  Etcher or a catalyst adds at an item level is an estimate (the original game's table), and a white item is counted like
  any other. An infuser is counted once, though it may add less than 10% or corrupt the item. The library's costs count the
  usual quality (20%, a ring's or amulet's own limit), not one a player typed. Belts, quivers, jewels and traps have none.
- **Granted skills.** The Absent Amulet's skill card does not read a pasted amulet's skill or its level, so it
  always names all seven skills and counts the Perfect Flux. The Flux and the quality are in the
  page's total and in the library's costs at today's prices; a library card that falls back to a plan's saved cost
  (no answer at today's prices yet) leaves it out. No other base's granted skill is listed yet.
- **Fluxes.** A Flux is weighed only for a craft that wants one plain resistance and no other resistance it would
  convert. It never turns a fractured resistance. An elemental Flux's "similar tier" is read as the same tier (an estimate). The Vaal Catalysing Infuser's
  chance to corrupt the item is unpublished, so the infuser is only named on the finishing card, never planned.
- **A bone on a full item** (it takes a random modifier off first) is played by the plan and the simulator, but not by the
  fixed recipes, which are lists of adds. Without a Necromancy omen it is played only when both sides are full: with one
  side full and the other open, the bone is taken to land on the open side and remove nothing (not checked in game).
- **Recombinators.** Not modelled anywhere.
- **Greater and Perfect Chaos Orbs** are played only with the Omen of Whittling (measured to change no answer
  otherwise).
- **The Omen of Greater Exaltation** isn't played with only one open slot, or together with a side omen
  (what the game does there is untraced).
- **The Fracturing Orb** isn't offered on a tablet, or on a jewel holding a crafted mod (untraced).
- **Charms and flasks** aren't craftable bases yet (their caps are untraced).
- **From a white base, the whole craft at once** isn't offered: the page keeps to prefixes first, suffixes
  first and fracture first (the maintainer's call, 2026-11-21). From a held item it is.

## Item stats on the item box

- Worked out at the quality the craft aims for (usually 20%) without socketed runes, on every box: a pasted item at another quality, or with a rune
  that adds damage or defences, shows different numbers in game.
- Weapon damage, crit and attack speed match real items to the unit. The % defence mods follow Path of Building's
  formula; no copied item of the current patch has checked them yet.
- 13 base names RePoE lists twice with different numbers (most Runeforged and Runemastered twins, Ascetic Garb,
  Ornate Buckler) show no numbers rather than guess. Sceptres' Spirit is not shown (RePoE has no base Spirit).
- An Essence of Electricity's "Adds 1 to # Lightning Damage" records one range for two numbers and is left out.
- A wanted mod from an "any N of these" group is not counted (it may not land); the note says so.
- The library's "Highest DPS first" and "Most armour, evasion and energy shield first" read the finished item at the
  grade shown, halfway between its lowest and highest rolls; they add armour, evasion, energy shield and ward as one
  number, though the game weighs them differently. Crafts whose base shows neither come last.

## Waystones guide

- Fixed guides, not a solver: they don't pick modifiers (players roll waystones for the loot kind).
- Three Chaotic omens on one Chaos Orb, and the reroll keeping the mod count, come from players' 0.5.5
  guides, not the game files. The emulator has a switch for each (`omensStack`, `chaoticKeepsCount`).
- Not in the guide: Preserved Vertebrae (desecrated waystone mods), Vaal Orbs.

## 1.0's new wordings outside the planner

- **Trade searches** for a mod 1.0 added or reworded (a wand's "more Spell Damage") leave that line out and say the
  search is looser: the trade stat list the site reads (Exiled Exchange 2's) has no 1.0 stats yet (checked 2026-12-12).
- **Streamer gear** is a 0.5 snapshot (poe.ninja, 2026-09-16): the four modifiers 1.0 removed are listed as not
  placed, "removed in 1.0", until the gear is fetched again.

## Other tools

- **Price check**: tried once against the live trade site (2026-12-04): the trade site's human check didn't stop the
  extension's searches and no sign-in was needed, but a player has to tick it to open "See listings on trade". The shared price list counts players by address, so a
  household behind one address counts once. Trade prices are asking prices, so the card leads with the
  break-even. The library's "Best profit first" only knows crafts a player has checked this patch (each shows how long ago); the rest
  come after it, and its profit leaves out the white base, as the library's costs do.
- **"Sell it?" prices one result**, not the average of all of them: a craft that comes out better or worse sells for more or less.
- **Fill in the price** (the price add-on): computers only. Listings are asking prices, and the cheapest five can hold a
  mispriced one. A listing in a currency the price sheet lacks is left out. GGG doesn't approve price
  tools, so the trade site could stop answering it.
- **Start from a bought base?** assumes another base can be bought at the same price each time one fails. It is not offered on a shared
  or library plan before it is worked out again, a craft by the mods you don't want, an item you hold, or a one-mod craft, nor for
  "any of" mods or mods that only an essence, a bone or an emotion gives. A shared link opens the plan from a white base. A big
  craft (six mods) can take several minutes a base. 
- **Which mod should be fractured?** compares only mods on the player's list. A base bought already fractured is counted with
  three other mods to annul (an estimate; a listing can hold more). It is hidden until the plan is worked out, on a shared or
  library plan drawn at another day's prices, on a craft by the mods you don't want, and with fewer than two mods. "Any of" mods
  and mods that only an essence, a bone or an emotion gives are not on it. A shared link opens the plan the player had before.
- **Profit crafts**: "Worn by N of the top M" counts characters on poe.ninja's build ladder on the day it was read
  (shown), wearing an item with all of the craft's mods on that exact base, at any tier. A craft worn with one more
  mod still counts; one worn on another base of the same kind does not. Items holding a mod the reader can't place, and
  corrupted ones, are left out of the count.
- **In-game overlay**: Windows only, and not code-signed, so Windows warns the first time it runs. A plain
  Ctrl+C copy prints two modifiers that share a stat as one summed line, so the overlay can be unsure which card
  the item is on (it says so); Ctrl+Alt+C is exact. It needs the game in Windowed Fullscreen to sit on top. It
  hasn't been run on a real Windows PC from the cloud: the manual checklist is in `overlay-app/README.md`.
- **Craft library counts** are close, not exact: players behind one address count once a day, and a
  server restart forgets the day's matches.
- **Translations** (nine languages) were written by AI and say so on the page. Mod, item, base and currency
  names are the game client's own wording in each language (Exiled Exchange 2, RePoE; Simplified Chinese from
  poe2db); 3 to 9 of 835 modifier lines per language, 25 in Chinese, and a few names are in none of them and stay
  English. A planner sentence the phrases files don't hold shows in English, whole. The guide, glossary and
  privacy pages and the tablet planner are English only. A copied item is read in any of these languages and
  Traditional Chinese, whatever the page's (the overlay: the page's language or English; Thai is not read). The
  header words of an advanced Chinese copy are not checked against a real one. An advanced copy's tier names ("Lethal", in German "Tödlich") are dropped,
  the tier number is kept.

## Infrastructure

- **One server.** No CDN yet. Since 2026-12-16 it checks no plan (`MAX_JOBS` 0): each player's browser checks a
  plan before showing it.
- **The recipe library's and players' crafts' costs rest on a player's word** (since 2026-12-16, the maintainer's
  call). They are read off the plans browsers send and the note beside each (`planNote.ts`), which no server checks;
  the plan itself is checked by the next browser that opens it, the note and its cost are not.
- **A plan re-priced from an older one** (`repriceHere`) settles at today's optimum to the policy solver's own
  tolerance: 2.8 parts in a million above a fresh solve on a test Wand's step 2 (2026-12-16, `browserReprice.test.ts`),
  the same re-price the server ran until then. A craft of 150,000 states or more is not re-priced, only re-costed,
  and shown as "at most".
- **GitHub Actions** drives CI and auto-deploy. When Actions is blocked (billing), nothing deploys until
  someone runs `deploy/update.sh` on the server, and pull requests have no CI.
