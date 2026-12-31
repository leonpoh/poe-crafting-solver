# How a craft is planned

The planning logic in plain words: what question the solver answers, what moves it weighs, the plan
shapes the home page tries (prefixes first, suffixes first, fracture first), how a two-step craft is put
together, and how the answers are checked. Each section names the code and the
[engineering-notes.md](engineering-notes.md) section that holds the details and the measurements.

[ALGORITHM.md](ALGORITHM.md) is the shorter, more mathematical explainer of the solver itself.

## Contents

1. [The question](#the-question)
2. [The odds of one orb](#the-odds-of-one-orb)
3. [The true cost: playing the craft well from any item](#the-true-cost-playing-the-craft-well-from-any-item)
4. [The moves the solver weighs](#the-moves-the-solver-weighs)
5. [Expensive moves are weighed only where they could pay](#expensive-moves-are-weighed-only-where-they-could-pay)
6. [Plan shapes: one side at a time, or fracture first](#plan-shapes-one-side-at-a-time-or-fracture-first)
7. [Joining step 1 to step 2](#joining-step-1-to-step-2)
8. [Letting step 2 start over](#letting-step-2-start-over)
9. [Crafts too big to solve whole](#crafts-too-big-to-solve-whole)
10. [Exact, "at most" and "at least"](#exact-at-most-and-at-least)
11. [How a plan is shown](#how-a-plan-is-shown)
12. [How the answers are checked](#how-the-answers-are-checked)

## The question

A player names a base (or pastes an item they hold) and the modifiers they want, each at a tier or
better. The solver answers: **what is the cheapest way to get there on average, counting every miss,
and what should I do after each result?** Costs are in exalt-equivalents at today's poe.ninja prices.

"On average" matters. A route that needs one lucky Chaos Orb looks cheap until you count how often it
misses. The solver's number is the long-run average a player pays if they follow the plan, including
annuls, rerolls and starting over.

## The odds of one orb

Every orb is a weighted draw from a pool of modifiers (`packages/engine/src/probability.ts`):

- The pool is the base's modifiers that can still roll: not blocked by the item level, not in a
  **family** the item already has, and on a side (prefix or suffix) that still has room.
- Each modifier tier has a **weight** from the game data. The chance of a tier is its weight over the
  pool's total.
- Stronger orbs (Greater, Perfect) raise the **minimum level** a tier must have, which shrinks the pool.
  A mod with only lower tiers stays in it, at its best one.
- How many prefixes and suffixes an item holds comes from the item itself (`limitsOf`): normally 3 and
  3, but some rings and amulets differ by implicit, and jewels hold 2 and 2.

These odds are exact, not simulated. They were cross-checked against Craft of Exile
([validation.md](validation.md)).

## The true cost: playing the craft well from any item

The solver is a **Markov decision process** (MDP): `packages/optimizer/src/markovFromItem.ts` and the
other `markov*.ts` files.

**The item state.** Instead of tracking every exact item, the solver tracks what matters for the craft:

- which wanted mods are on the item, and which are **blocked** (the right family at too low a tier, or a
  different mod of the same family);
- how many **junk** mods each side holds (it counts junk, it doesn't track which junk);
- the item's **rarity** (white, magic, rare);
- whether the item's one **desecrated** mod has been used, and on what;
- the **fractured** mod, if the Fracturing Orb has been used;
- for the Omen of Whittling, roughly **how low-level** the junk is (level bands).

**The value of a state** is the cheapest average cost to finish from it. The solver works these out for
every reachable state at once: each move from a state costs its price, plus the average of the values of
where it can land. The best move in each state is the **plan** (the policy).

**Starting over.** From a white base, binning a bad item and buying a new base is a real move, and the
solver must have it: without it, a plan would pay for an Annulment Orb where a new 0.2 ex base does
better (measured 83x too dear once). From an item the player holds, starting over is offered only where
it means buying a new base and redoing everything (the item you hold can't be bought again).

**Phases.** From a white base the solve runs in two phases: first without starting over (so there is a
sensible upper bound to start from), then with it. The policy solver used by the home page ends on a
proof that no move improves the plan. Details: engineering-notes, "The MDP solver".

## The moves the solver weighs

Every move is priced through one function (`stepCost` in `cost.ts`). A currency with no price is treated
as **unavailable**, never as free.

| Move | How the solver plays it |
|---|---|
| **Transmute, Augment, Regal** | White → magic → rare, at the orb's strength. |
| **Orb of Alchemy** | White or magic straight to a rare with four random mods; a magic item's own mods are replaced. |
| **Exalted Orb** (base, Greater, Perfect) | Adds one random mod to a rare. Sinistral/Dextral Exaltation omens aim it at one side. |
| **Omen of Greater Exaltation** | An Exalt adds two mods. Offered only with two slots open, and never with a side omen. |
| **Chaos Orb** | Removes one random mod and adds one. Base strength only, except Greater and Perfect Chaos with the Omen of Whittling. Erasure omens (Sinistral/Dextral) make it remove only a prefix or only a suffix. |
| **Omen of Whittling** | The next Chaos Orb removes the **lowest-level** mod instead of a random one. Ties are taken evenly. |
| **Annulment Orb** | Removes one random mod. Side omens aim it; the Omen of Light removes the desecrated mod exactly. Annulment does not lower rarity. |
| **Essence** | Magic → rare with the essence's mod. An item holds at most **one essence mod**, regular and perfect counted together. |
| **Perfect Essence** | On a rare: forces its mod on and removes one existing mod at random (Crystallisation omens aim the removal). If its own side is full, the mod it removes comes from that side. Never on an item that already holds a crafted mod, even one it would remove. Gated by the mod's own item level. |
| **Desecration (bones)** | Needs a rare. Offers **three different** mods and you keep one. One desecrated mod per item at a time. Bone grades (Gnawed, Preserved, Ancient) set the level range. Boss omens target a boss's pool, on **weapons and jewellery only**. The Omen of Echoes rerolls a bad offer. On a full item (or, with a Necromancy omen, a full side) the bone takes a random mod off first, never a fractured one. |
| **Essence of the Abyss** | Removes a mod (as a Perfect Essence does) and puts on the Mark of the Abyssal Lord. A Desecration on a marked item removes the Mark and places its own mod ("mark, then desecrate"). Never on an item that already holds a desecrated mod: the game refuses it. |
| **Fracturing Orb** | On a rare with at least four mods: locks one mod at random, for good. Never on an item already fractured. Equal odds per mod are assumed (the source says only "random"), and the page says so. |
| **Hinekora's Lock** | "Lock, then orb X": put the Lock on, see what the next orb would do, and use the orb only if the result is good. Never with a Desecration (the bone's offer is already the reveal). The solver reads it cautiously (it ignores the free previews of other orbs), so it can only read dear. |
| **Omen of Catalysing Exaltation** | Rings and amulets: raise the quality with a catalyst first (to 20%, or a Breach Ring's 40%), then Exalt with the omen; mods of the catalyst's type weigh about 5x (20%) to 7.5x (40%) more, an estimate. The omen uses the quality up, so every such Exalt pays the catalysts to refill it from 0%. |
| **Fluxes** | A craft wanting one plain resistance may take a sibling resistance and finish with the Flux that turns it (Blazing, Chilling, Crackling; Void for Chaos). Solved as that slot widened, with finishing on a sibling costing one Flux. |
| **Start over** | Buy a new base and begin again (see above). |

Where each rule was traced, and the bugs behind them: engineering-notes, "Game mechanics" (orbs and omens,
desecration and bones, essences, what an item can hold).

## Expensive moves are weighed only where they could pay

Three moves make the solve much bigger, because they add something new to every item state: the
**Fracturing Orb** (which mod is locked), the **Omen of Whittling** (how low the junk is) and
**Hinekora's Lock**. They are **gated** (`markovGate.ts`, `markovLock.ts`):

1. Every craft is first solved without them.
2. From that answer, the solver reads the most any state could cost to finish. If that is below the move's
   price, the move can't pay anywhere, and the first answer stands. (A move that costs more than the whole
   remaining craft is never worth playing.)
3. Otherwise the craft is solved a second time with the moves that could pay. The second answer is kept
   only if it is exact and no dearer.

On the home page both are options, off for a new craft (the maintainer's call, 2026-12-16): turned on, the Fracturing
Orb and the Omen of Whittling are weighed **together**, never one at a time (the
maintainer's call, 2026-11-19).

On the home page, the first answer is shown while the second solve runs, so the player isn't left
waiting.

**Fracture rules the solver follows** (`markovFracture.ts`, "Dead locks" in engineering-notes):

- One fracture per item.
- A fractured mod is never removed: no annul, chaos or Whittling takes it.
- A fracture that locks **junk**, or a wanted mod **below its asked tier**, leaves an item that can never
  be finished. Such an item can only start over. Where the craft can't start over (a held item), a
  Fracturing Orb that could land such a lock is not played.

## Plan shapes: one side at a time, or fracture first

A craft that wants mods on both sides is often cheaper done **in steps**. The home page tries these
shapes and shows the cheapest (`src/simple/orders.ts`, `SimpleApp.tsx`):

**From a white base:**

- **Prefixes first.** Step 1 crafts the wanted prefixes, ignoring suffixes. Step 2 adds the wanted
  suffixes to the item step 1 made.
- **Suffixes first.** The same, the other way round.
- **Fracture first** (`fractureFirst.ts`). Step 0 makes a clean rare with one wanted mod **fractured**
  and nothing else: roll the mod (up to three others may be on the item, on either side), add mods until it holds four, use the Fracturing Orb (it locks one
  at random; a lock on anything else means starting over on a new base), then annul the rest. Step 1
  crafts the side without the fractured mod, and step 2 finishes the fractured mod's side. The mod locked
  is first the rarest one the player must have; once a plan is on screen, every other mod it could lock is priced
  in the background (`otherLocks.ts`), and the cheapest replaces it. A lock is stopped as soon as its finished
  steps cost as much as the best plan already found. Shown only where it is cheaper than the other shapes. Where the fractured mod
  is the only one wanted on its side, there is no step 2.

- **Serle's Triumph socketed last** (`runeLast.ts`), only when Serle's Triumph is socketed and the wanted
  suffixes need the fourth slot it adds, from either side first. Steps 1 and 2 craft the prefixes and every
  wanted suffix but one, on the item without the rune: with three suffix slots, the suffixes are full by the
  end of step 2.
  Step 3 sockets the rune and adds the last suffix into the one open slot. The suffix left for last is the
  wanted one most likely to land; the page says another could be cheaper. Socketed from the start, the item
  has a fourth suffix slot all along, and Exalts made for one side keep landing junk on it. (Measured
  2026-12-05 on a 7-mod Bolting Quarterstaff: the four suffixes alone, rune in from the start, 20,289 div;
  the whole craft suffixes first with the rune last, 7,618; prefixes first with the rune last, 16,415.) Step 2 may desecrate but must finish with **no desecrated mod
  on the item** (`boneFreeEnd`), so step 3 can desecrate too: a bone's junk placed in step 2 is whittled or
  annulled off before it ends.

From a white base the page **does not** solve the whole craft at once (the maintainer's call,
2026-11-21): it was sometimes cheaper, but on bigger crafts it took far too long to solve.

**From a bought base** ("Start from a bought base?", `boughtPlans.ts`): a Magic base holding one wanted mod is tried as the
whole craft at once, the Fracturing Orb allowed wherever it pays, and fractured first. Every start over buys another at the
price typed. The whole craft is solved here because one side at a time made a bought base look far dearer than it is (336 div against 152 on one amulet).

**With a chosen mod fractured** ("Which mod should be fractured?", the same `boughtPlans.ts`): for each mod the player ticks, the
item is rolled and fractured from a white base as in "fracture first", then the rest is made both one side at a time and all at
once, and the cheaper counts. One bought already fractured starts at step 1, after its other mods are annulled. Beside a pasted
item these are plans that set the item aside.

**From a held item:** the whole craft at once is always tried, since it is the one plan that keeps every
mod you already have. A split is tried too, but only where the item has no wanted mod on the side step 1
would ignore (otherwise step 1 would treat your own mod as junk).

**Rules that hold in every split:**

- **Step 1 saves the Desecration for step 2** where a bone could land one of step 2's mods (with Serle's
  Triumph socketed last, for steps 2 and 3). An item holds
  one desecrated mod, and step 2, with one side already full, needs it far more. Step 1 still desecrates
  when a wanted step-1 mod can only come from a bone. (Measured on a white Quarterstaff: step 2 cost
  12,141 div after step 1 spent the bone, 5,918 without.)
- **The item's one crafted mod is shared** between the steps (`craftedSlot.ts`): step 1's essence and step
  2's Perfect Essence or Essence of the Abyss can't both have it.
- **A free slot is a count per side** ("any prefix"), never a target mod.

## Joining step 1 to step 2

Step 1 doesn't always end clean: it can finish with junk on the side it ignored, or with its Desecration
or fracture already spent. Step 2's cost depends on that.

Both steps keep their whole solved table, so no third solve is needed (`carry.ts`): the page reads how
often step 1 finishes in each possible item, looks each one up in step 2's table, and prices step 2 as
the average over them.

## Letting step 2 start over

Step 2 starts from a rare that step 1 made. Solved as a held item, it can't start over: losing a step-1
mod is priced as rebuilding it on the same item, which is often far dearer than redoing step 1 on a fresh
base.

So, after the first plan is on screen, the page runs a **second round** (`restartStep.ts`): each step 2 is
solved again, this time allowed to start over by redoing step 1 on a new base (priced at step 1's average
cost plus a base). It replaces the first step 2 only where it is exact and cheaper. On an Acrid Wand
wanting T1 Spell Damage and T1 Cast Speed it brought step 2 from 395,158 ex to 126,046 ex.

It is solved as if a start over led to the clean item. Step 1 made again really ends in the same mix of
items as the first time, so once the plan is found its cost is worked out again with every start over leading
there (`trueRestart.ts`), and the two versions of step 2 are compared at that cost. A plan that sockets its
rune last has three steps: each begins where the one before really leaves the item.

This round can take several times longer than step 2 itself. The page says "still checking" while it
runs; the player can follow or share the plan meanwhile. There is no size cap (the maintainer's rule: a
speed-up never raises a craft's cost).

## Crafts too big to solve whole

Some crafts (seven tier-1 mods, or a held item with the Fracturing Orb and Whittling both in play) reach
hundreds of thousands or millions of item states. Several techniques keep them solvable **without
changing the answer**:

- **Splitting the solve at the fracture** (`markovSplit.ts`). A fractured mod never changes, so the
  states fall into separate pieces, one per locked mod. Each piece is solved on its own (side by side
  where the browser allows, `markovSplitLanes.ts`), then the unfractured part on top. Same answer to the
  cent as solving in one piece, in a fraction of the memory. This is a solving technique, not a plan shape:
  the player sees one plan.
- **Whittling only after the fracture**, as a fallback where tracking junk levels before the fracture is
  too big. The answer is exact for that rule, and the page says a plan that whittles earlier might be
  cheaper.
- **A greedy search** (`markovEnvelope.ts`) where weighing both moves is still too big: start from the
  best plan with each move alone, and improve it a region at a time. The answer is a real plan's exact
  cost, never dearer than the plan it started from, and the page says a cheaper plan may exist.
- **Equal outcomes stored once, same-family alternatives merged, moves compiled to compact rows**: these
  only save memory and time. See engineering-notes, "The MDP solver".

## Exact, "at most" and "at least"

Every answer carries a `bound`:

- **exact** — the solver finished and proved its plan.
- **at most X** — a real plan that costs X, but a cheaper one might exist (a solve cut short from a white
  base, the greedy search, a big plan re-costed at today's prices).
- **at least X** — a solve cut short from a held item.

The page shows "at most" or "at least" whenever the answer isn't exact. Tables and step odds are drawn
only for exact answers. (`formatBoundedCost` is the one place this is written.)

## How a plan is shown

- One step at a time, with back and forward (`Walkthrough.tsx`). Every outcome of every step is listed,
  with what to do next.
- A step says the orb **aims for** a mod, never that it "adds" it: the player chooses the orb, not the
  result.
- Mods you want that are already on the item are never called junk.
- Non-obvious moves get a "why" (`why.ts`), for example why one item is Whittled while a similar one is
  annulled (it depends on how low its junk is: `junkLevels.ts`).
- Numbers the app can't know exactly (an assumed weight, an inferred price, a bound) say so on screen.
- Beside a plan from a white base, a **fixed recipe** (one orb after another, starting over on any miss) is listed when it is
  within three times the plan's cost. A fixed recipe that needs a Rare for a Desecration and has too few wanted
  mods to roll on the way makes it Rare on filler: anything rolled, then annulled straight off.

## How the answers are checked

- **The game emulator** (`packages/optimizer/src/audit/gameEmulator.ts`). An independent copy of the
  crafting rules, sharing no code with the solver. Solved plans are played out on real items, move by
  move. Every move must be one the game allows; every outcome the game reaches must be one the solver gave
  a chance; and the average cost must sit on the solver's number (or above it, where the solver reads
  something cautiously). `solveAudit.test.ts`, `itemUsage.test.ts` (every crafting item, used in a real
  solve), `planVsEmulator.test.ts` (the step routes).
- **The replay** (`markovReplay.ts`): plays the solver's plan on real items many times and compares the
  average with the solver's number. Read the sign across several seeds, not one run.
- **Craft of Exile** cross-checks for single-orb odds, and the old Java engine's frozen outputs for the
  ported mechanics. Everything measured is logged in [validation.md](validation.md).
- **The next browser's check** of every plan another browser sent (see [HOW-IT-FITS-TOGETHER.md](HOW-IT-FITS-TOGETHER.md)).

What the checks found and what is still approximate: [KNOWN-LIMITATIONS.md](KNOWN-LIMITATIONS.md).
