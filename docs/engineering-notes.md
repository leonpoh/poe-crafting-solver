# Engineering notes

Why the code is the way it is. `CLAUDE.md` states each rule in a line; this file keeps the bug, the
measurement or the decision behind it. **Read the section for an area before changing code there** —
several of these record a design that was built, measured and reverted, and a rebuild would repeat it.

Measurements and divergences are logged in full in `docs/validation.md`; every claim the UI makes, with
what enforces it, in `docs/copy-audit.md`. The entries dated up to 2026-09-23 were moved here from
`CLAUDE.md` on 2026-09-24 and regrouped by area, with their wording kept.

## Contents

- [Architecture and conventions](#architecture-and-conventions)
- [Game mechanics: orbs and omens](#game-mechanics-orbs-and-omens)
- [Game mechanics: desecration and bones](#game-mechanics-desecration-and-bones)
- [Game mechanics: essences](#game-mechanics-essences)
- [Game mechanics: what an item can hold (limits, crafted mods, runes)](#game-mechanics-what-an-item-can-hold-limits-crafted-mods-runes)
- [Data pipeline and what ships](#data-pipeline-and-what-ships)
- [Reading real items: pastes, profiles, streamer gear](#reading-real-items-pastes-profiles-streamer-gear)
- [The MDP solver (true expected cost)](#the-mdp-solver-true-expected-cost)
- [The step planners](#the-step-planners)
- [Prices](#prices)
- [The app](#the-app)
- [Tablets](#tablets)
- [Deploy, monitoring and security](#deploy-monitoring-and-security)
- [Testing and measuring](#testing-and-measuring)

## Architecture and conventions

The long form of CLAUDE.md's layout, commands and core rules.

- `src/` — React 19 + Vite + Tailwind frontend. The only view is the Engine Lab (`src/features/engine/`), driven by the browser facade `src/lib/engine.ts`. Four tabs: **Plan from scratch** (craft from a white base), **I have an item** (craft from an item you already hold), **Tablets** and **Streamer gear**.

- `packages/engine` (pure TS, no I/O/DOM) + `packages/optimizer` — the crafting engine + optimizer the app runs on.

- **Every solve runs in a Web Worker.** `src/lib/solve.ts` (pure: request → result, the only part worth testing) → `engine.worker.ts` (thin adapter) → `engineClient.ts` (main-thread client; cancel = `terminate()` + respawn, cheap because rebuilding patch data is ~10ms). The main thread keeps its own copy of the data for the mod lists it filters synchronously while you type — don't "fix" that duplication by making listing async.
- **The simple page solves its steps in parallel** (2026-11-18, `createSolver` in `engineClient.ts`,
  `src/simple/parallel.ts`). "Both orders" is four independent solves; they ran one after another on one
  worker. Now each takes a lane of its own worker: min(jobs, cores − 1, 4, deviceMemory / 2). A phone or tablet
  gets one lane whatever it reports (`onPhone`, 2026-12-30): its browser ends a page long before the device is full, an iPhone
  reports no memory and got four, and the owner's page showed "the solver crashed" from phones. The split's piece
  lanes are off there too, and one plan is checked at a time (three on a computer, `checkInWorker`; up to ten ran at once). A cancel or a failure stops every lane. A
  HEAVY part runs alone (`runInLanes`): the second solve, with the Omen of Whittling and the Fracturing Orb,
  which a preview announces. When one starts, the other steps in flight are stopped (a preview they sent
  stays on screen) and solved again once it ends, and none starts meanwhile, so memory peaks as it did one
  step at a time; only the light parts overlap. Side by side each step gets a fresh worker, ended when it
  is done, since a finished worker keeps the heap it grew to. Before both rules the held Quarterstaff's
  parallel runs died of V8 OOMs (three of three) where one step at a time finished. Each step's answer is
  the same as it was alone.

- **Two planners, one step vocabulary.** The linear/Pareto planner (`optimize.ts`, `fromItem.ts`, `alternatives.ts`) and the MDP (`markovFromItem.ts`, `markovActions.ts`) both reduce a step to a `PricedStep` (`cost.ts`) for pricing. Keep that single mapping — duplicating step→price is how the D8 desecration mispricing survived, with the linear planner charging for a boss omen the MDP did not.

- **Currency exclusions.** `CurrencyPolicy` + `allowsStep` (`packages/optimizer/src/cost.ts`) let a player exclude currency they don't own; the UI model is `src/lib/currencyPrefs.ts`. Exclusions **prune** the search rather than filter results (63ms → 4ms on a 6-mod craft), so an excluded currency can never reach the frontier.

- **Workspace persistence + sharing.** `src/lib/workspace.ts` — a `useSyncExternalStore` module store with `useField` / `useMode`, plus a base64url URL codec for share links. Use `useOnChange` (never a bare `useEffect` with a dep array) for "reset when X changes": a plain effect fires on mount and wipes restored state.

- `data/patches/<patch>/*.json` — versioned data. **The app ships `0.5.0`** (poe2db, cross-checked exact vs Craft of Exile). `0.5` (Java-extracted) is retained ONLY as the engine differential anchor (see below).

- **Java is gone** (`src/main/java/`, `pom.xml` removed). Its validation legacy survives as frozen golden fixtures: `packages/engine/src/__fixtures__/*-java.json`, read by the differential tests (no live Java). Its full history is in `main`'s own history, reachable by walking back past the 1.0 release — the `revival` branch that used to be named as its home was deleted at 1.0, having become byte-identical to `main`.

- `C` branch: abandoned partial C/WASM engine — reference only, do not continue. (The Rust linear solves of
  2026-12-15, `packages/optimizer-rs`, are a separate port, function by function: see the MDP solver section.)
- **Electron was removed on 2026-08-22**: the app is web-only. The packaged desktop build could not
  coexist with the solver Web Worker (Chromium blocks module Workers from `file://`).

- `npm run dev` / `npm test` (vitest) / `npm run build` / `npm run preview` — static site into `dist/` (the whole deliverable)

- **Three type-checks, not one.** `npm run type-check` (root) plus `npm run type-check:engine` and `npm run type-check:optimizer`. The package tsconfigs enable `exactOptionalPropertyTypes`, which the root one does not — the package checks were red for days while root stayed green. CI runs all three; so should you. (`noUncheckedIndexedAccess` used to be the second difference. The root config gained it on 2026-09-01, at a cost of ZERO errors: `src` had always written `arr[0]!` as though the flag were on. ESLint is what surfaced that, by reporting 157 "unnecessary" assertions.)

- **`npm run lint`** (ESLint, flat config, added 2026-09-01) — in CI, and in the ship skill's chain. `packages/**` run `strictTypeChecked`, `src/**` `recommendedTypeChecked` plus the React Hooks rules; tests relax the `unsafe-*` family and `no-unnecessary-condition`, because a test asserting a fact the type already guarantees is the test doing its job (`dataIntegrity.test.ts` checks that `mods.json` on disk matches what `Mod` claims). **Never clear a finding with a blanket `--fix`.** On the first run it deleted the parameter defaults from `encoderFor`'s returned `StateEncoder` (`markovSymmetry.ts`) — `keepClass` calls that with four arguments, so keys would have become `…:undefined:undefined` and quietly stopped matching `encodeState`, disabling symmetry reduction instead of failing — and stripped `mod!` from an engine test the engine's own tsconfig needs. Prefer a targeted `eslint-disable-next-line` carrying its reason over relaxing a rule for a whole tree.

- `npm run test:engine` / `npm run test:optimizer` — scoped test runs.

- `npm run update-data` — refresh `data/patches/0.5.0` from poe2db (`tools/refresh/`)

- `npm run update-prices` — refresh `data/patches/0.5.0/prices.json` from poe.ninja (`tools/refresh/prices.mjs`)

- **Never state a game impossibility you haven't traced to the code or data that enforces it.** If a craft is out of reach because the *planner doesn't search that route* — not because the game forbids it — the copy must say which. A plausible-but-wrong explanation is worse than none: it sends the player off fixing something that was never the problem. When you can't settle it, phrase it neutrally. `docs/copy-audit.md` is the standing inventory of every such claim and what enforces it.
  This cuts both ways, and the second half is the one that is easy to forget: **do not call something a planner limit either without tracing it.** Two worked examples. (1) The desecration explainer told players a legal filler→annul→desecrate route was impossible — a real game rule invented out of a search-space gap. (2) That same audit then claimed "at most one essence-only mod per craft" was a planner limit, reasoning that `perfectEssenceProbability` has no rarity gate so a Perfect essence could supply a second one. The rarity fact is true; the conclusion was wrong, because regular-essence and perfect-essence mods are **disjoint pools** (317 vs 363 ids, zero overlap) and a Perfect Essence cannot grant a regular-essence mod at all. One rule stated as a limit, one limit stated as a rule.

- **Data lives in JSON, never in source.** The hardcoded Java/C mod data is the disease being cured. All new code reads `data/patches/<patch>/`. Never "fix" a probability by editing engine logic when the weight data is the problem — change the data and the generator that produces it. (`weights_overrides.json` exists only under `data/patches/0.5/`, is an empty stub, and **nothing reads it** — `loadPatch` opens `mods.json` and `base_items.json` and nothing else. Earlier versions of CLAUDE.md claimed it "always wins at load time"; that mechanism was never built. Don't plan around it.)

- **Differential testing:** the ported mechanics are anchored to frozen golden fixtures (`__fixtures__/*-java.json`, originally from the Java engine) — keep those tests green. Chaos/alchemy/existing-item (no Java counterpart) are validated by Monte-Carlo + Craft of Exile. Divergence = investigate, don't average.

- **PoE2 semantics only:** no scouring/alt-spam. Chaos = remove one mod, add one. Omens constrain currency behavior. Family exclusions and ilvl gates apply everywhere.

- **Analytic first:** exact weight-pool math; Monte Carlo only for validation and intractable interactions.

- **Patch versioning:** loader rejects mixed-patch data. Data edits need a source comment in `weights_overrides.json`.

- Strict TypeScript, no `any` in engine/optimizer. Probabilities as f64 in [0,1] internally; format % at UI edge only. Prices in exalt-equivalents.

## Game mechanics: orbs and omens

Enforced in `packages/engine` (mostly `probability.ts`).

- **Boss omens are "Weapon or Jewellery" only.** Omen of the Sovereign / Liege / Blackblooded read *"your next Weapon or Jewellery Desecration attempt…"*, so on armour a Desecration cannot be boss-targeted at all — it draws untargeted across the pool. `bossOmenAllowed` / `desecrationBoneFor` (`packages/engine/src/probability.ts`). 342 of 527 desecrated mods sit on armour bases, so this is the common case, not the edge case.

- **Annulment does not downgrade rarity.** A Rare stays Rare as you annul mods off it — which is why "roll filler, annul it, then Desecrate" is a legal route. The MDP always played it; the step routes search it since 2026-12-18 (The step planners: "Filler makes an item Rare").

- **A Minimum Modifier Level never rules out a modifier, only its low tiers** (2026-12-30, the game's own glossary, client 1.0.1: such a
  currency "will always keep the highest tier" of each modifier). The pool dropped every modifier whose best tier sits under the floor
  (Light Radius on a Perfect Exalt), so every other one read as likelier than it is: a Perfect Transmute or Augment about 1.5x too good, a
  Perfect Exalt about 1.05x. `floorFor(mod, floor, level)` (`pool.ts`) is the one reading of it, per modifier: the floor where a tier that
  can roll reaches it, else the best tier's own level. A floor over the item's level still draws nothing. A Whittling line counts what lands
  under it through `modTierWeight`'s `below`, never by lowering the item level, which would name another tier the best. The Mark of the
  Abyssal Lord's assumed 40% floor and the Forgemarks' 35/50 read the same way. Switched off alone, every old recording still matched.
  `gameRules101.test.ts` (engine, and `audit/` played in the game emulator).

- **An orb whose Minimum Modifier Level is over the item's level can't be used at all, a Whittled Chaos Orb included** (2026-12-30, the same
  glossary entry). A draw over the item's level comes up empty, which drops every other move by itself. A Chaos Orb takes a modifier off
  first, and an empty add read as "just the removal", so with the Omen of Whittling a Greater Chaos below item level 35, or a Perfect one
  below 50, was a sure way to take the lowest modifier off and add nothing. Plans bought it at everyday prices (a level 30 ring, four
  modifiers). `chaosStrengths` (markovActions.ts) leaves such a strength out, for the TypeScript and the Rust alike; the replay and the
  audit's emulator refuse it. They had both played the removal too, so no play-out could notice.

- **Orb strength floors are per currency** (`CURRENCY_FLOOR`, `packages/engine/src/types.ts`): Regal and
  Exalted 35/50; Transmutation and Augmentation 44/70. All eight read off poe2db's item pages ("Minimum Modifier
  Level") on 2026-12-18; the Greater Transmutation/Augmentation floor was 55 from 2026-09-10 to 2026-12-18, from a
  verbal report poe2db does not bear out, which priced every plan using those two orbs on odds the game does not have. `reachableFloors` (`markovActions.ts`) derives from it plus the Ancient
  bone's 40 — a floor missing there lets markovSymmetry merge positions that behave apart.

- **The Omen of Whittling is a CHAOS omen, and it removes the lowest LEVEL modifier** — traced to poe2db 2026-09-02: *"your next Chaos Orb will remove the lowest level modifier"*, internal id `OmenOnChaosLowestLevelMod`. TODO 12 specified it as an Orb of Annulment omen removing the lowest TIER, and both halves were wrong; building it that way would have modelled a mechanic the game does not have. **Level, not tier**, matters because tier numbers are per-mod and not comparable across mods (a T5 of a five-tier mod is its worst roll, a T5 of a ten-tier mod is mid-range) — item level is the one scale the whole item shares, and every tier already carries its `ilvl`. `lowestLevelMods` / `chaosRemovalProbability` (`probability.ts`) model it; a FRACTURED mod is excluded from the removal pool, so it is never whittled AND its exclusion can move which mod counts as lowest. The TIE rule, uniform among the tied (50/50 on two, 1/k on k), was a ruling on 2026-09-02 and was CONFIRMED in game on 2026-11-18 by a player's report: the game highlights in orange the mod the omen will remove, and mods tied at the lowest level each have an equal chance (docs/validation.md).
  **It is LIVE as of 2026-09-02**, priced at ~4,700ex from the Ritual feed. `withOmen` (`levers.ts`) still gates the lever on the omen having a price — `stepCost` charges 0 for a missing key, so ungated it would come back FREE and dominate every chaos step — and `levers.test.ts` pins both sides of that gate by deleting the key from a copy of the sheet.
  **NOTHING is excluded by default, and a pinned Whittling toggle was built and REMOVED** the same day — do not rebuild either. The optimizer already declines an omen that does not pay, since it ranks BY cost, and a Whittling route lands on the frontier as its own ROW beside the plain one, so the comparison a button would give you is already on screen. And once the button went the default could not stay: a currency silently excluded with no visible control is hidden state — the app would refuse a route and nothing on screen would say why, which is `docs/copy-audit.md`'s failure in a new place. Default-off and a visible control are a pair; either both or neither. A player who owns none still ticks the row in "Currency I don't have", like any other currency they lack.
  **A chaos step's `constrainTo` is NOT the Erasure omen.** Sinistral/Dextral Erasure constrain what a Chaos Orb REMOVES; that field tunes what it ADDS. Nothing emits it, so it is inert — do not "fix" it by pricing it as Erasure.
- **The Erasure omens are a chaos `omen`, not `constrainTo`** (2026-11-15). Traced on poe2db: *"your next Chaos Orb will remove only prefix modifiers"* (Sinistral) / suffix (Dextral) — the REMOVAL is constrained, the add is a plain Chaos's. Modelled in the MDP only: `McAction` chaos takes `side`, `chaosOutcomes(s, side)` narrows `removeOutcomes`, `pricedStepOf` maps it to `omen: 'sinistral' | 'dextral'` and `stepOmenIds` charges `OmenofSinistralErasure` / `OmenofDextralErasure` (poe.ninja Ritual feed). The step planners still have no Erasure step (TODO §27 phase 1). Measured: a four-rare-mod tablet dropped from >1e8 to 8.15e7 ex with it.

- **`addMod` places a mid-plan add at the step's `minTierIndex`, not tier 0** (2026-09-02). It was tier 0 — the LOWEST ilvl a mod has — regardless of what the step asked for, which was invisible while nothing read a walked item's tiers: `tierName` fed the UI and the MDP's `classifyStart`, which reads the item a player HOLDS. Whittling ended that, since a placed tier is now an input to a probability, and with every add pinned at tier 0 everything a plan added would have tied for "lowest level". `minTierIndex` means "this tier or better", so placing at exactly it is the worst tier that satisfies the target — the conservative reading, since a lower level makes a mod MORE likely to be whittled. A Desecration keeps tier 0: a bone offers what it offers and the step carries no tier target.

- **The Omen of Greater Exaltation makes an Exalted Orb add TWO modifiers**, and that is why it is a
  STEP and not a lever (traced to poe2db 2026-09-02, `OmenOnExaltAddTwoMods`). `levers.ts` may only
  offer choices that leave the same item behind; this leaves a different one, so it is chosen where
  the ORDERINGS are (`doubleExalt.ts` fuses adjacent Exalt pairs in a skeleton) rather than per step.
  `levers.test.ts` is what enforces that boundary — it would go red if someone made it a field.
  **Its price key is `exalt`, not its own currency name.** It is spent ON an Exalted Orb, so
  `currencyKey` maps it to `exalt`/`exalt_greater`/`exalt_perfect` and `stepOmenIds` adds the omen as
  a surcharge. Keying it as `greater-exalt` would have made it FREE (no such key on any sheet) and
  made "I don't own Exalted Orbs" stop excluding it, since `allowsStep` reads the same key.
  **`currencyKey` is exported for exactly this reason**: `leverOptions` used to rebuild the strength
  key inline as `` `${step.currency}_${tier}` ``, which agreed with `currencyKey` only by coincidence
  and would have gated this step on a nonexistent `greater-exalt_perfect`, silently dropping every
  strength above base. One step, one key — the D8 rule again.
  **A Greater or Perfect Exalted Orb CAN carry it** — user ruling 2026-09-02, not the item text,
  which says "your next Exalted Orb" while a Greater Exalted Orb is its own BaseType
  (`CurrencyAddModToRare2`). That ruling is what gives the step a strength axis. The **one-open-slot**
  case is deliberately unmodelled and scores 0; an explicit guard for it was written and DELETED
  because no mutation could distinguish it from the recursion's own answer.
  **From WHITE the route needs five targets to exist at all** (the add chain is
  transmute→augment→regal→exalt…, so no adjacent Exalt pair below five). Measured worth: a 6-target
  T1 Wand craft 4.04e9 → 2.35e9 ex (−42%); from a held item it does not lower the cheapest cost but
  makes a SURER route exist (1.997% → 2.266% per attempt). Costs ~2x the step planner's time, on a
  planner whose worst measured craft is 105 ms.
  **The MDP was given this action and it was REVERTED** (2026-09-02, the §5d pattern): offered 1,519
  times per solve, 1.08–1.42x slower, and every expected cost identical to eight figures across six
  crafts with the policy never playing it. The reason is structural, so do not rebuild it without a
  price change. Its distribution IS "exalt, then exalt" in that model, so
  `Q(GE@T) − Q(exalt@T) = c_omen − c_orb(T) + E[Q(mid, exalt@T) − V(mid)]`, and that last term — the
  regret of being FORCED to exalt at strength T again — is ≥ 0. The discount is genuine (a flat
  surcharge means one omened Greater Exalt is 11.118 ex against 17.574 for two, and Perfect 1,025 vs
  2,046), but after one Greater Exalt the policy usually wants a cheap base Exalt or a Chaos instead.
  **The MDP re-decides after every draw; this omen is a promise not to.** The step planners want it for
  exactly the mirror reason: a fixed sequence has no flexibility to give up, so the regret term is zero
  there by construction. One mechanic, worth 42% to one model and nothing to the other, and each
  model's shape explains its own answer.

- **`alchemyProbability` and `greaterExaltProbability` share one recursion** (`multiDrawProbability`),
  parameterised by draw count, starting item and ilvl floor. The rule it adds over the alchemy version:
  **a target landing at too LOW a tier is a failure, not a retry** — its family is spent, so the craft
  can never reach the tier asked for. A needed mod advances only on its at-or-above-tier weight while
  occupying its family on its FULL weight. Collapsing those two is a mutation the tests catch.

- **Fractured mods are locked**: never annulled, never chaosed, out of every removal pool.

### Catalyst quality and the Omen of Catalysing Exaltation (2026-12-04)

- The omen "will consume all Catalyst Quality to increase the chance of the corresponding type of Modifier" (game
  text, read 2026-12-04). So each catalysing Exalt pays the catalysts to refill from 0% (`catalystsToReach`), the
  omen, and the Exalt with any side or Greater Exaltation omen. A held item's own quality is not credited: the
  plan errs dear.
- The move is the ordinary action space built over data whose tagged tiers weigh `omenMultiplier(q)` times more
  (`markovCatalyst.ts`, `boostedFor`): every Exalt rule holds for it with no second copy of the arithmetic.
  Offered for each catalyst a named position carries, at 20% and the base's cap (`fillLevels`).
- Symmetry: two positions swap only if they carry the same catalyst tags and take the same tagged weight out of
  every pool (`SymmetryContext.tags`).
- Measured on a held ring (Life held, T1 Life + three T1 elemental resistances, today's prices): 311,368 ex
  without, 186,932 at 20%, 168,865 at a Breach Ring's 40%; the solve went from 15 s to 29 s and 42 s.
- **The junk already on the item did not all land at the catalyst's raised weights** (2026-12-30). The catalysing space weighed
  a junk mod's family (`junkFamilyWeight`) as if it had: with two junk prefixes on an amulet, a tier 4 Armour read 15.1% of a
  prefix roll, against 13.1% with junk of plain orbs and 15.4% with junk of catalysing ones, every pair gone through. It is
  halfway now (`junkRolledAs`), as the state does not say which. Four amulet crafts, 60,000 plays each: 0.3 to 1.3% off; all plain read
  up to 3.3% dear. Rust asks TypeScript for this number (`host.num` 4), so nothing changed there.
- Numbers in `data/quality/quality.json` with their sources: quality per catalyst (PoE wiki formula, an
  estimate for PoE2), the omen's x5 at 20% and x7.5 at 40% (Prohibited Library test, 0.4.0), Breach Ring caps.
- The emulator reads the catalyst tag and multiplier from the data file itself (no engine helper) and the audit
  (`solveAudit.test.ts`, "catalysts priced") plays the plan with them.

### Fluxes (2026-12-04)

- **Never a fractured resistance** (2026-12-26). "A Fractured Modifier … cannot be removed or altered" (RePoE `keywords`),
  but a held ring with a fractured Cold Resistance, asked for Fire, was "finished" for one Flux (64.86 ex), and a plan
  with its own Fracturing Orb finished on a Cold it had just locked (a held ring: 6,517 ex against 8,626). `fluxRoute`
  leaves out what the start holds fractured; `fluxTurns` and `lockedDead` (markovFromItem.ts) read the craft's own lock.
  Same day: a second resistance nobody asked for takes a free slot (`spareIn`), so with "must stay empty" a ring with
  Fire and Cold is no longer finished; and an item only the Flux is missing from names it (`fluxUsed` on the early answer).
- **One, at random, since 1.0** ("Transforms all" → "Transforms a random"). No cost moved: a finished item holds no
  resistance under its tier, so either pick makes the one asked for.
- A Flux turned every OTHER elemental resistance on the item into its type until 1.0; "all elemental resistances" mods are
  never touched. So a craft wanting one plain resistance is solved with that slot widened to the siblings that
  convert to its tier or better, and a goal without the wanted mod costs one Flux to finish (`fluxFinish`, through
  `fillCostOf`, so the replay and the plan check charge it too). It is ALSO solved without the Flux, and the
  cheaper answer kept: in principle the widened solve holds every plan of the plain one, but a split step was seen
  coming out dearer with it (13.7 against 12.6), so the rule is enforced, not assumed.
- The widened solve tells a sibling apart from other junk, which can price a plan a little lower even where it
  never finishes on a Flux (ring Life + Fire T2 with the Flux at 1e9: 601.7 against 612.8). That answer is kept,
  but `flux` (the card) is set only where the plan reaches a goal that pays the Flux (`fluxUsed`, a walk over the
  policy like the Whittled Chaos one).
- **In a two-part plan the Flux comes after part 2** (2026-12-29). Part 2's table holds the siblings, so a part 1 that ends on
  Cold goes on as Cold and pays the Flux where part 2 finishes. The step cards said to use it at the end of part 1, and a move
  that could also land the Fire linked to the Fire's card (`carriedIndex` got no `end` for a Flux finish).
- **That Flux is counted once** (the maintainer's rule, 2026-12-05; fixed 2026-12-29). Part 1's own finish pays the Flux too, so a
  plan going on as Cold paid for it in both parts. `carriedValues` (carry.ts) takes part 1's off each ending part 2 goes on with as a
  sibling, never where part 2 reads it as the Fire. Checked by walking both plans, moves only plus the last Flux: 10 two-part crafts
  read 33 to 42 ex less and matched the walk to 0.03 ex; 18 others, with no Flux in part 1, did not move. Which moves are played
  did not change. A server note from before has no `flux` and still counts two, until its next price refresh.
- **What part 1 leaves on part 2's side is read as the mods it may be** (`landedEndings`, carry.ts, 2026-12-29). Part 1's plan does
  not look at those mods, so which they are follows from the pool weights at the floor of the orb that rolled each one
  (`RouteTable.rolls`, markovRolls.ts; `junkFloors.ts` keeps the floors along the walk, and an Alchemy resets them). All of it read
  as junk before: ten two-part crafts came down 1 to 18%. Pricing part 2 at thousands of items part 1 really made, the new sum was
  within 1 standard error on nine of the ten (boots, run again 4,000 times: 1.8); the tenth, a ring at Tier 1-2, read 2.5 above. "Anything except" was already
  counted so on the page but not on its library card (`CarryNote.lands`). A table or note from before has no `rolls` and reads as it did.
  A Chaos Orb that swaps one junk mod there for another leaves a state that reads the same, so its roll was counted at the floor of
  the orb before it until 2026-12-30 (`swapped`, junkFloors.ts; `SideRolls.prefix`): a bow's part 1 left the wanted Attack Speed 4.0
  times in 100 and was said to 3.0. The junk already on a side is also out of its next roll (`SideRolls.takes`, the average family,
  as in the plan's own odds): a quiver's part 1 left a wanted prefix 42 times in 100 and was said to 38. A low roll goes by the name
  its group is kept under (`spellings`): a sceptre's low Attack Speed was junk in nobody's way, where the table only has a low Cast
  Speed. Costs move by up to 1.4%, either way. Still off: a ring's part 1 (Fire and Cold, Tier 2) is said to leave a low Mana 19 times
  in 100 and leaves 17, so its part 2 reads 0.7% high (25,181 against 25,009 ± 35 over 20,000 crafts, 2026-12-30).
- **Two copies of one mod are one wanted mod to the next part** (`lessTwins`, partEnter.ts, 2026-12-29): an Essence's Fire beside a rolled
  one, counted twice, opened "Your finished item". Junk there, as `fit` (carry.ts) solves it.
- **The overlay reads part 2 as drawn from the item that finished part 1** (`src/overlay/ownRoute.ts`, 2026-12-29); a state whose move is
  Start over has no card, so the strip says to start over. It sends the cards the copied text each time, for a new roll or after a click.
- **Part 2's restart node can also be reached by a move** (an Annulment that leaves exactly part 1's item): `withCleanItem` joins the clean
  item's own route there, or the card said to start over (2026-12-29).
- **"Any 2 of" counts different mods** (`TargetInput.copyOf` / `TierTarget.copyOf`, 2026-12-29). `withTwins` adds each mod's Essence copy to
  its group, and the solver counted a rolled and an Essence's Fire Resistance as two: part 1 finished on that, and part 2 paid for another.
  A second copy is now a mod nobody asked for (`secondCopies`, markovState.ts): it fills nothing, takes a free slot, and is drawn as one
  in the way. Set only in a group that needs several, so no other request or plan changed. The fold had to go for those mods too
  (`permutationClasses`): it packed the rolled ones and the Essence's apart, so "Fire and an Essence's Cold" was spelt like "Fire twice".
  A joint fold would bring the lattice back down, but its cards could not say which essence to use on which resistance. Cost: 2 to 3.4
  times the states. Leaving the copies out instead made part 1 three to five times dearer. Nothing in Rust changed (it is given the goals).
- **The solver folds a group's essence mods**, so an essence's result is named from the plan's own essence actions (`FinishOf.essences`),
  never from the folded state. The overlay compares mods by the solver's classes for the same reason, never by name alone.
- **Part 0's plan ends where the roll does**, so the overlay reads the lock-in from the copy itself (`lockRead`, lockIn.ts).
- **`git stash` is one list for every worktree**: not to be used while several agents work at once.
- **`jumpTo` picks top or middle once the page is laid out**, and recipe results go through the step cards' `changeWords` (2026-12-29).
- A plan sent to be checked is checked on the lattice it was solved on: the Flux one where its wanted position
  also takes the siblings (`RouteTable.positions`), else the plain one.
- A Flux plan draws many more step cards (Speed boots step 2: 1,963 cards, ~350,000 page elements behind "Show
  the whole plan", against 586): e2e smoke 19 reads its buttons with a CSS locator, since getByRole over that
  page took minutes.
- Not offered when another wanted resistance would be converted, or the wanted one is already in a slot of the player's own.
- **Its own Essence copy is no such slot** (2026-12-29). The page asks every resistance as "rolled or an Essence's"
  (`withTwins`), a slot of two, so no craft an Essence can reach was given a Flux. `fluxRoute` drops the copy (`copies`) and the
  solve with it is what the Flux's is weighed against. An item holds one crafted mod, so with a dear base Life by its Essence
  and a turned resistance wins. All at once, shipped prices, base 3.9 / 66 / 660 ex: belt Life + Cold T4 20.9 / 116 -> 103 /
  441 -> 200 ex; ring Life + Mana + Fire T4 183 / 633 -> 516 / 1,710 -> 1,302. Never dearer. The second solve is left out where
  the Flux costs more than starting over (`markovFromItem`); elsewhere such a solve takes 3 to 4 times as long (1.5 to 6 s of
  processor time for three mods).
- **A plan that never uses its Flux is the plain plan** (2026-12-29). The widened solve names the siblings one by one, so with
  the wanted Fire fractured on the item a Cold beside it was drawn as a wanted mod, on the finished item too. A locked wanted
  resistance gets no Flux route (`fluxRoute`), and an answer that never pays the Flux gives way to the plain one: the same
  cost to the last digit on the 15 crafts measured (rings and boots, at shipped prices).
- **A cost list on each part, not one for the whole craft** (2027-01-01, the maintainer's call, on an amulet whose part 2 was 182 of 193 div): each part's
  `expectedCost` already holds its start overs, making the parts before it again among them, so the parts add up and a list per part never counts an orb
  twice. The played-out bill came to 175 div where part 2 costs 182 exactly, so `partCosts` scales the moves to the cost. In a plan
  costed again a bone is paid by the rerolls its bill counted: a card's move cost holds that one item's own chance of an Echoes omen.
  Every Perfect Essence has one label, so what reads a bill or a card's cost by label adds them up (`byLabel`, `moveCosts`), never keeps the last. `wholeBuys` stays: the white
  bases line and the runes count bases with it.
- **Fracture first's roll buys its Flux too** (2026-12-29): it is never played out, so `movesOf` counts the Flux from what a
  finishing move costs past its orb and results, and the list costs what the roll costs.
- **A held item is looked up in a new base's table by that table's own spelling** (`heldKeyIn`, heldInFresh.ts): each of the two
  solves weighs a Flux by itself, and where they differ, the bit of the Essence's Fire is the other's Cold. Without it a ring
  holding a Cold was drawn, and priced, as one holding the Fire. An item that holds the Essence's copy itself has no spelling
  in a Flux plan that goes without that copy: gloves with a crafted Cold read as gloves with the Life still missing (287 ex
  for 897), and beside a rolled Cold as finished, for nothing. So where the item holds one, both solves keep a place for it in
  the Flux's slot (`FluxRoute.kept`, `MarkovOptions.fluxKeeps`, 2026-12-30): finishing with it costs no Flux, and the item is
  a state of both plans. For a few hours no Flux was weighed for such an item at all. Gloves Cold T5 + Life T4, base 0.05 / 1 /
  14 div: 95.9 -> 85.5, 504 -> 429, 952 -> 611 ex; belt at 5 div 1,060 -> 744; boots 538 -> 332. Never dearer. Not in a part 1
  whose item holds the copy (SimpleApp.tsx `copyHeld`): `fluxPaidTwice` (carry.ts) reads the wanted resistance by its rolled
  mod alone. `EngineMarkovResult.flux.kept` is what the readers of a plan take the copy from.
- Void Flux tiers (poe2wiki): 1-2 keep, 3-4 up one, 5-8 up two. Elemental Fluxes: "similar tier", read as the
  same tier, an estimate (`FluxRoute.estimate`).
- Measured (white bases, today's prices): ring Life + Fire Res T2 1,260 → 814 ex; boots Movement + Cold Res +
  Life T3 494 → 307 ex; ring Life + Chaos Res T1 6,723 → 1,855 ex; Speed boots step 2 (T4) 1,968 → 417 ex.
  Solves 3-5x slower (two more positions, and the plain solve alongside).

### Granted skills and the Perfect Flux (2026-12-05)

- The Absent Amulet grants one of seven skills at level 12, fixed when it drops (poe2db); the Perfect Flux
  "Upgrades the Skills on an item to Level 20". Neither touches a mod, so it is a card before the mods
  (`skillStart`, data in `data/bases/granted_skills.json`), never a move. It is
  added once to the total and applied AFTER the mods: it changes none, so doing it first would waste ~100 div on every
  base a plan throws away. Quality was there too until 2026-12-27 (next section). The catalysing omen's quality stays in the base step (the omen needs it).
  The library's and listed crafts' costs at today's prices add it once too (fillCore.mjs `cheapestWay` → `finishOf`,
  the same `finishItems.ts` the page's numbers match); a saved plan's own cost (no sheet) does not.
- The Thaumaturgic Fluxes (levels 1-20) only level Kalguuran skill gems: nothing for a craft.
- poe.ninja is unreachable from the cloud: the Perfect Flux has no price until the bot runs, and the card says so.

### Forgemarks: the Reforging Bench (2026-12-12)

- 1.0's league mechanic. The marks, what each goes on (Iron: weapons and quivers; Hide: armour, belts, foci, shields;
  Gold: jewellery and belts; Raw Bloodstone: jewels), the basic marks' item level cap (64) and the Greater/Perfect
  minimum modifier level (35/50) come from the client's ConquerorsCurrencyTypes table, exported on the maintainer's PC
  with PyPoE (`tools/refresh/apply_forgemarks.mjs` -> `data/reforge/forgemarks.json`). No odds are published.
- Modelled as a move on the Fracturing Orb's lattice (`frac` axis): one lock per item, the same gate
  (`fractureAxisMove`, markovForgemark.ts: the axis is solved when either the orb or a mark could pay). The mark
  removes the marked mod (a junk mod of a side, or a wanted mod below its tier), then `addOutcomes` over both sides at
  the mark's floor; the mod that lands takes the lock code. A belt prices at the cheaper of Hide and Gold
  (`withForgemarks` in cost.ts, keys `forgemark`, `forgemark_greater`, `forgemark_perfect`); the action carries the
  mark's name for the card, and the route check ignores the name (`idOf`) so a price swap between kinds is no change.
- Several marks at once (2026-12-15, the maintainer's go): `multiForgemarkOutcomes` takes every marked mod off, then
  rolls one new mod per mark at the floor, each as an Exalt over both sides with the earlier ones on, all locked. The
  lattice keeps one lock per state, so several get a code range of their own, `FRAC_MULTI + mask` (markovState.ts
  `lockedTargets`), kept ONLY where every new mod is a wanted one at its tier; any other outcome is the dead lock
  `FRAC_MULTI_DEAD` (only a start-over is played there, as `lockedDead` already did for one junk lock), so junk locks
  never need tracking. The one-lock codes are unchanged, so every key and cost a one-mark plan had stays to the bit.
  Marks of one strength per move (a mix is not weighed: dearer only); sets bigger than the wanted mods missing are
  not offered (they always lock something unwanted). Such keys are not listed in the lattice but recognised
  (`lockedOk` in markovFromItem.ts), and finished where their unlocked spelling is. The Rust lists the state's sets
  itself (`OP_MARKS`, actions.rs `walk_marks`) from a table of every set a Rare could mark (rustProgram.ts `markSets`,
  `programWords`' `marks` section) and rolls them in forgemark.rs `multi_forgemark_outcomes`; the shadow checks it as
  family `forgemarks`, and the speed bench's `forgemarks` craft plays it (805 ex without, 33 ex with).
- Rare items with no crafted, desecrated or fractured mod only. The replay picks which junk mod to mark (`forgemarkSpot`); the emulator gets that pick and
  plays the rest from the data file alone.
- Bloodvials (2026-12-12): `tools/refresh/apply_bloodforged.mjs` reads the 70 `Conquerors*` suffixes from the same
  export (`mods_reforge.json`) into `pools.bloodforged[faction]` per base (the first spawn tag the base carries
  decides, as for the Altered Collarbone); four spawn nowhere. **Seven more on 2026-12-26**, found because players pasted
  one ("Your Sand Disks are Vampiric"): RePoE's later export adds one for two-hand swords, four for shields, bucklers and
  foci (three on foci) and two for sceptres, which had none. The sword one is barred on `one_hand_weapon`, and "Energy
  Blade" is a base name of both kinds, so a name two categories share no longer lends its tags. `KEPT_AS`
  (server/library.mjs) keeps the plan library, sell prices and listings from starting over for it. Two amulet mods carry Rithva's and Sevira's tags: one mod, in both pools. Spawn weights
  are only 0/1, so the draw is EVEN (the maintainer's reading, an assumption; every tier `weightSource: 'default'`).
- The move (`bloodmarkOutcomes`): a junk suffix or an off-tier wanted suffix is marked, removed, and one Bloodforged
  suffix of the vial's faction lands, fractured, chosen evenly among those whose family no wanted mod on the item
  holds (junk families are not tracked: the lattice's known limit). A wanted Bloodforged mod is reachable by nothing
  else, so the `frac` axis is REQUIRED for it (`GatedMove.required`, markovGate.ts): on in every solve, whatever the
  Search effort. A vial is offered only when its pool holds a wanted mod, the item is level 65+, nothing is
  fractured, and the sheet prices `bloodmark:<faction>`.

## Game mechanics: desecration and bones

- **A Desecration needs a Rare item**, and the bone depends on the base: jawbone = weapons + quivers, rib = armour, collarbone = amulets/rings/belts. **`BONE_BY_CATEGORY` said "Amulet, Ring or Belt" in its comment for weeks while having no `Belts` entry**, and the fallthrough is `?? 'rib'` — so the day belts landed a belt would have been charged the armour bone (0.41ex against the collarbone's 4.69ex, ~11x under) and, because `bossOmenAllowed` is defined as "not rib", silently refused the boss omens the game does allow on it. A comment is not a mapping; grep the map, not the prose. Only the **Preserved** grade applies while every desecrated mod is ilvl 65 (`prices.mjs` warns if that stops being true).

- **A Desecration OFFERS three modifiers and you keep one** (`DESECRATION_OFFER_COUNT`,
  `packages/engine/src/probability.ts`), and you cannot decline — all three bad means you still take
  one. Confirmed by the user 2026-08-24. This is applied where a bone is SPENT (`plan.ts`'s desecrate
  step; `offer` on the MDP's desecrate actions), never inside the three probability primitives:
  `desecrationBossProbability` / `desecrationBossAnySideProbability` are faithful ports of Java's
  `DesProbability` pinned by a differential fixture, and that fixture is the oracle for the per-draw
  number. Worth ~3x — a specific carved mod on a Body Armour goes 0.74% → 2.21% — and it drops the
  chance of being *forced* to burn the carved slot from 6.7% to 0.03%, because that now needs all
  three offers to be unwanted carved mods.

- **An offer shows three DIFFERENT mods** (a player's report, 2026-11-17: "you cannot get the same mod
  twice"). It was modelled as three independent draws, and for a boss omen that was far off: the draw is
  count-uniform over that boss's pool, one to eight mods a side on the shipped bases, so a two-mod pool
  showed the wanted mod 87.5% of the time instead of always. A boss draw now carries `pool` (its
  candidate count) and `offerTail` (markovOffer.ts) takes the hypergeometric share, C(c, m)/C(pool, m);
  the step planners pass `distinct` to `desecrationOffered`, `min(1, 3/pool)` per offer; the replay
  draws a boss offer without repeats. A pool smaller than the offer is shown whole. The weighted draw
  (no boss omen) stayed three independent draws on the reading that its pool is hundreds of mods.
- **The weighted draw is distinct too, since 2026-11-24.** One side's bone pool holds 5–20 mods, not
  hundreds (white boots beside movement speed: five prefixes), and the solve audit measured white boots
  priced 13% dear by independence. Exact needs each mod's weight inside value iteration, O(n²) per set per
  sweep; instead each outcome carries its CLASS of mods (a position's mods, or one side's junk) and that
  class's effective count N = (Σw)²/Σw², and `offerTail` reads first-order successive sampling,
  Π (tail − j·a)/(1 − j·b): a = Σ over classes of (share in the set)²/N, b what the shown mods take out
  of the whole pool (`desecrateAnyOutcomes`, `keepWeights`). Two things it took: a position's wanted and
  unwanted tiers are ONE class (a mod shown is gone whole; split in two, the wand's best outcome read as
  never kept), and junk already on the side takes its share of the junk class's mods out, on average.
  Within the dice on every audited craft (docs/validation.md, "Solve audit"). **The guard**: the class
  reading assumes a class's outcomes split every one of its mods alike, and where one mod holds most of a
  class and feeds a different outcome from the rest it reads cheap (a synthetic wand, one 2,500-weight
  carved mod beside 8-weight junk: 30% cheap). A draw where one mod holds more than `LOPSIDED_SHARE` (40%)
  of a class of two or more keeps the independent reading, which errs dear; at 40% the worst shortfall a
  scan of exact draws found is 1.4% of an offer's odds. Real bone pools sat at or below 37% bar one 53%
  class (2026-11-25). The maintainer chose this quick version (2026-11-25) over storing each mod's share
  of each outcome with the move, which cannot err cheap but costs memory and speed. The step planners'
  `desecrationOffered` still reads weighted offers independently; the page's "chance per Desecration" reads
  them as three different mods since 2026-12-02 (`desecrationOfferChance`, probability.ts).
  It moved boss crafts a lot — one held-Wand desecrated craft 142.69 → 1.945 ex — so
  `pre-sibling-markov.json` ("wands, held rare, desecrated target") and `pre-throwaway-frontiers.json`
  ("wands, white, desecration") were re-recorded for this change and only these entries; both pass
  unchanged with the old offer rule, which is how that was checked.
- **Since 2026-11-27 the weighted offer is worked out exactly, mod by mod** (the maintainer's call, after
  the library audit). The class reading above read held boots up to 4% cheap and a dozen bone steps 4–9%
  dear (docs/validation.md, "The library audit"). Each move now keeps its candidate mods, ATOMS
  (`OfferAtom`, markovOffer.ts): each mod's weight and its share in each outcome — its wanted tiers, its
  tiers under them by level bucket, a sibling's every tier, a junk mod's bucket. `exactKeep` takes three
  distinct draws by weight, successive sampling, exactly: P(all shown in a set) = G·Q − R from three
  running sums, and taking one outcome out of the set moves them by one pass over the atoms. So no class
  is assumed to split alike, and the guard (`LOPSIDED_SHARE`) is gone. What stays an estimate is the junk
  already on a side: the state does not say which families it holds. Each set it could hold is a
  scenario of its own (`heldSets`: as likely as drawing that set by weight, the mods gone), while there
  are at most `OFFER_SCENARIOS` (32) for the move; past that a side is read by four of
  its sets, weighed to stand for the rest (`heldFew`, since 2026-12-30; `heldShares`, each junk mod's weight cut by its chance of
  being held, until then). Expected mass alone (no scenarios) read the held boots 7% dear: four
  junk mods at reduced weight still crowd the offer that, in the game, three would. The weights depend on the
  order alone, so `keepWeights` keeps them per move (`KEEP_CACHE`) and reuses them while the order and the
  odds match. Cost: belt 19 → 28 s, gloves 12 → 18 s, spell staff 109 → 132 s, held boots unchanged
  (validation.md has the table). The browser's
  check (`markovCheckRoute.ts`) reads the same atoms through the same `exactKeep`.

- **An offer cannot be folded into a probability distribution ahead of time.** Which of the three a
  player keeps is whichever leads to the cheapest state, so a Desecration's value is
  `E[min over the offer]`, which depends on V. `markovFromItem`'s `valueOf` evaluates it inside value
  iteration with the tail-sum identity `P(keep k) = T_k^m − T_(k+1)^m` over outcomes sorted by V
  ascending (`T_k` = tail sum, `m` = offers). At `m = 1` that collapses to `p_k`, so it is one formula,
  not a special case. `realizedDist` applies the same weights to the GRAPH's edges: publishing the
  per-draw odds there would put a 50% on an arrow that is really 12.5%, and the Monte-Carlo validator
  — which samples those edges — would then "confirm" a cost the solver never computed.

- **A Desecration FLAGS the mod it placed, and the flag follows the MOD, not the pool.** A bone marks
  whatever it applied — an ordinary mod exactly as much as a desecrated-pool one. An item carries at
  most one flagged mod; while it does, the Well of Souls will not touch the item; removing or rerolling
  that mod frees it. `McState.flagged` (`markovState.ts`) is the single axis: `none`, junk-on-a-side, or
  target-*i*. It replaced `desJunk`, which could only describe a desecrated-POOL mod and also charged it
  a slot OUTSIDE `jp`/`js` — a phantom extra affix. Once a mod is on the item its pool decides nothing,
  so the state no longer records it.

- **A bone is one resource, not a repeatable orb, and the model plays it that way.** Asked for three
  ordinary mods on a held Wand the policy opens with an **Exalt** and holds the bone back, which is how
  the mechanic is actually played. Measured worth on a held Rare: Wands 4,073.8ex → 2,493.7ex (−39%),
  Body Armour 2,967.6ex → 1,396.4ex (−53%), Amulets 52,738.7ex → 26,561.2ex (−50%).

- **A bone competes at ANY price.** `desecratable` in `markovFromItem.ts` opens whenever a bone is
  priced and the player has not excluded Desecration. A price gate (`bonePrice < 3 × exaltPrice`) used
  to stand there, sold as a necessary condition. It was not: it weighed one bone against three Exalts,
  and three Exalts put three mods on the item where a bone puts one — each miss an Annulment or the
  item. A jawbone at 30 Exalts still takes a held-Rare Wand 4,073.8ex → 2,608.8ex, and by 2026-09-10
  the market had closed the gate on every base. With Desecration excluded the flag axis is pure cost
  (worth 6x on one craft) and is skipped. In play it costs 2-8x the solve time; see TODO 20.

- **Two grades of bone, and a reroll.** An Ancient bone ("Minimum Modifier Level: 40",
  `ANCIENT_BONE_FLOOR`) is the same draw with every normal tier below 40 taken out, priced `<bone>_ancient`
  in the sheet's `bones` block and resolved to `desecrate_ancient` by `pricesForBase` — an absent price
  means no Ancient bone, never a free one. The Omen of Abyssal Echoes throws the whole offer back once.
  `keepWeights` in `markovFromItem.ts` is the ONE formula for what an offer is worth: the value, the
  closed-form evaluation and the published edges all read it. The reroll is part of the action
  signature. The omen is spent only when the reroll is TAKEN (confirmed 2026-09-10), so it is not in
  `stepCost`'s up-front price (`ECHOES_OMEN`, cost.ts): `keepWeights` adds its expected spend and rerolls
  only while the offer is worse than the omen plus a fresh three. Since the player may always decline, the
  omened draw dominates the plain one and REPLACES it wherever the omen is to hand; `published` shows it
  as the plain draw wherever the reroll is never taken, and `PolicyNode.actionCost` carries the spend.

- **A third grade, Gnawed, for low items** (2026-11-16). Its item text reads "Maximum Item Level: 64"
  (poe2db, Gnawed Jawbone / Rib / Collarbone); nothing else on it differs from a Preserved bone, so it is
  the same draw at its own price — the cheap bone for a low item's ordinary mods (every desecrated mod is
  ilvl 65, so it never adds one). `pricesForBase(prices, base, itemLevel)` prices `desecrate_gnawed` only
  when the item level is given and is 64 or lower (`GNAWED_BONE_MAX_ITEM_LEVEL`), and `plainBone`
  (cost.ts) swaps it in for the Preserved draw where it is no dearer — two identical draws in the action
  space would only slow the solve. The step planners never desecrate an ordinary mod, so only the MDP and
  the Quick check see it. There is no Gnawed Cranium.

- **Boss draws are built only for a boss whose carved mods the craft targets** (`bossesWanted`,
  markovActions.ts). A PRUNING, and labelled as one: junk can have value, so nothing proves an unwanted
  boss draw useless — 24 crafts measured identical to 1e-6 ex without them. It exists because Ancient +
  Echoes took a weapon from 12 Desecration actions per state to 30 and fubgun's staff past Exhaustive's
  900 s; do not widen the action space again without timing that craft.

- **A bone on a full item takes a random mod off first** (2026-12-26). The game's text for Desecration: "If modifiers are
  full then a random modifier is also removed" (RePoE `keywords`). Nothing here had ever modelled it: every bone needed a
  free slot. The maintainer confirmed how it plays: the BONE removes the mod, the Necromancy omen only picks the side, and
  with that omen the side being full is enough ("if the prefixes are full, you use desecration, it removes 1 prefix
  modifier"). A bone with no omen while one side has room is left landing there (not confirmed either way).
  - *The model.* What to keep of the three depends on what came off, and the player sees that before choosing, so one
    removal-and-offer row would be wrong. It is two moves: `over` pays for the bone and its omens, takes the mod off and
    lands on a half-done state (`McState.pend`, a letter after the Mark's `!`: which bone), whose only move, `pend`, costs
    nothing and is the ordinary draw with its ordinary offer and Abyssal Echoes reroll. The table keeps both, so the quick
    check and the re-cost prove them with no code of their own; `foldedOutcomes` (markovRoute.ts) joins them for everything
    drawn, and the replay and the emulator play them as one move. A boss omen whose pool could be empty after some removal
    is not offered.
  - *What it saves* turns on the Necromancy omen's price. On the repo's price sheet, which was still 2026-11-10's: a held
    ring full of junk 14 to 16%, gloves 16%, an amulet 11%, a body armour 5%, a wand 2%, boots with five of six mods
    nothing; from white 0 to 3%. There the omen costs about 1.4 ex, an Annulment omen for one side 12,000 or more and an
    Essence of the Abyss 232. At the live site's prices of 2026-12-26 (omen 69 to 137 ex, Annulment omen 1,700 to 1,900,
    that Essence 13) the same 15 crafts cost the same with the move as without: the Essence is the cheaper way to make
    room. Without the omen the move saves about nothing. Measure on the site's own sheet: the repo's can be weeks old.
  The second half is free, and phase A's exact solve refused any plan with a free move, so every held item with a bone
  went back to the sweeps (boots, 1.6 s to 7.5 s). A free move is now taken where every state it lands on has paid moves
  only (`freeMovesPass`, push.rs `free_moves_pass`): it can't loop for nothing. Same crafts after: 1.9 s.

- **A bone deals a hand, not three draws from one pool** (2026-12-31, `bone.ts`, from POE2_HTC's count of 200 bones; the
  evidence for and against is in validation.md, D4). The side is settled first; one offer is desecrated for certain where that
  side has any the item can take, each other one 8% of the time and as likely as the next; none twice; a boss omen makes all
  three that boss's, of one side. An Omen of Abyssal Echoes shows three more of the SAME side, so the state after a miss has to
  know the side (`rerollSuffix`, `rerollLines`). `markovActions.ts`'s bone moves, `desecrationOfferChance`, the emulators and
  the Rust all read `boneOffers`. The next entry's weight is only what the data files hold now: no bone reads it. The Altered
  Collarbone's otherworldly mods still go by weight among the ordinary offers, so their assumed weight went from 1,350 to 1,700
  to stay at the maintainer's 25% on a ring. A bone fishes better for ordinary mods than one pool said, and worse for a chosen
  desecrated one where it used to see 17% of every draw.
- **An Essence of the Infinite picks its attribute at random** (2026-12-31, `essencePickChance`): three modifiers under one
  essence, one crafted slot, and no choice in the game's text. Taken as equally likely; no source says so outright. The planner
  sold it as the one asked for, at a third of its cost. The wrong attribute is an obstacle the plan takes off again
  (`essenceRivals`, `siblingsWith`), never by another essence (next entry).
  The simulator still lets the player pick, and says it isn't confirmed.
- **A plan never sees two modifiers of one family on an item, and a pasted item can hold them** (a Flux makes the pair). A white
  base's plan has no state for it, so it is set aside at once where that is cheaper (`sharesFamily`, heldInFresh.ts): gloves
  with a rolled and a crafted Cold Resistance read 258 ex beside 107 for a new base and its craft (2026-12-31).
- **An okay Essence can meet its own family on the item** ("Anything except mods I don't want"). The averaged plan knows an okay
  mod by its side alone, so it may name an Essence of Flames on an item whose okay mod is a rolled Fire Resistance. The game
  refuses it; the player uses another okay essence. The play-outs do the same (`onRealItems`, okayPlay.ts).
- **No essence goes on an item at its crafted limit, not even one sure to take the crafted modifier off** (the maintainer, 2026-12-31, from
  the game). The solver asked the limit of the item the removal leaves for some hours of 2026-12-31, after POE2_HTC, and the step routes
  and the emulator always had. `craftedFull(s)`, `markOutcomes`, `craftedOn` (plan.ts), emulate.ts, gameEmulator.ts.
- **The Essence of the Abyss is refused on an item holding a desecrated modifier**, even one the removal is sure to hit (the maintainer,
  2026-12-31, from the game). POE2_HTC plays it there where the removal is sure, and so did this solver for some hours of 2026-12-31: a quiver
  whose one prefix was desecrated was told to use it with a Sinistral Crystallisation omen. The rule holds for a Mark the player asked for too.
  (On a desecrated modifier not yet revealed the game takes the essence, and the Mark is then stuck: no second bone can follow. A plan
  always reveals first.) Don't bring their version in again.
- **The desecrated spawn weight is MEASURED, not published.** poe2db reports a literal 1 for every row, so it cannot be read off the data. As of 2026-08-24 all 527 are set to `DESECRATED_ASSUMED_WEIGHT = 2500` in `tools/refresh/apply_pools.mjs`, from an in-game sample: 40 bones on an empty Rare `Helmets_dex_int` showing 120 modifiers, **22 of them carved**, inverted by `scripts/desecrate-weight.mts` (ML 2,512; range 1,995–3,981). Count MODIFIERS, not offers — reading that 22 as "offers holding one" overstates the weight by ~50% and did, once. It matters enormously — at poe2db's literal 1 a bone produced a desecrated mod about 1 in 121,510 on a Body Armour. Only the UNOMENED draw uses weights, so only it depends on this — the boss-omen path is count-uniform and stays exact. The UI must still say which, since one base is not every base: `assumedOdds` (engineMap) → `PriceBasisNote`'s `exactOdds`. See docs/validation.md D4.

- **A boss omen's draw reads the item level too** (2026-11-25). It is count-uniform, so it never read tier
  weights, and it never read the item level either: an item level 60 Wand was planned a Gnawed bone and the Omen
  of the Sovereign landing a modifier level 65 cast speed, cheaper than on an item level 82 Wand. Every boss draw
  (the step planners' two, the MDP's `desecrateOutcomes`, the replay and the audit's emulator) counts its pool
  through `rollsAtItemLevel` (probability.ts), and `markovFromItem` refuses a desecrated target with no tier at or
  under the item level, per slot: a dead alternative of a slot that can still fill is only a member that never
  lands (`desecrationItemLevel.test.ts`).

- **A bone's draw on a full side weighs nothing, asked first** (2026-12-30). What the side's junk took out is `pool - 1 / mean`, which can come
  a hair off its pool, so an "anything except" bow's part 2 had a fourth prefix 1.5e-16 of the time: "not in the lattice", no plan. The Exalt's
  side total already asked `open` first. No cost moves beyond rounding on a craft that had a plan (`okayFullSide.test.ts`, both kernels).
- **A boss omen's draw read a sibling as `blocked` even where the target was already kept off** (2026-12-29). A Bow's
  "#% increased Attack Speed / … while your Companion is in your Presence" is in two families: another modifier of the
  first sits on the prefix side (an obstacle position), one of the second beside it on the suffix side (it only sets the
  target's `blocked` bit). The lattice holds no state with both, and the weighted bone and every add skip a position whose family
  is taken, so there the second one is plain junk. `desecrateOutcomes` didn't ask, landed outside the lattice, and
  the closure check in `buildProgram` ended the solve: no plan for that modifier on a Bow or a Spear, alone or with others.
  It asks now, in both languages (`siblingBoss.test.ts`, `rustSpaceShadow.test.ts`). Found by solving every modifier
  of one base per kind on its own.

- **Two desecrations, not one.** With a boss omen the draw is count-uniform over that boss's pool (`desecrationBossProbability` / `desecrationBossAnySideProbability`); *without* one it is weighted over the base's combined **normal ∪ desecrated** pool (`desecrationProbability`, and `desecrateAnyOutcomes` in the MDP). Armour only ever gets the second. Both planners must offer both, or a base loses the ability to desecrate entirely — that bug reported `feasible: false` for 342 of 527 desecrated mods for a day (fixed 2026-08-22).

## Game mechanics: essences

- **An item carries at most ONE essence modifier — regular and perfect counted TOGETHER.** `isEssenceMod` (`probability.ts`) is the single predicate; every planner and picker counts with it. A regular essence needs a Magic item and turns it Rare; a **Perfect Essence works on a Rare and is a SWAP** — it forces its mod on while removing one existing mod uniformly at random (`1/(pf+sf)`, or `1/pf`,`1/sf` under a Sinistral/Dextral Crystallisation omen), and is gated at ilvl 72. The two grant from **disjoint pools**: 317 `source: 'essence'` mods vs 363 `perfect_essence`, zero id overlap, both inside `base.pools.essence`. So a Perfect Essence can never supply a second regular-essence mod, and can never be added on top of one either.
  **The item-level gate is the modifier's own level, in BOTH planners** (2026-11-24). A perfect essence's one tier holds it: 72 for every Perfect Essence, but each line's own for Hysteria (5 to 72; boots' Movement Speed 65) and 1 for the Abyss, Delirium, Horror, Insanity and Breach. poe2db's "Required Level" is 0.8 of it (boots 52, Battle 57). plan.ts gated it since 2026-07; the MDP's `perfectEssenceOutcomes` did not until 2026-11-24, so the true cost would finish an item level 60 Rare with a Perfect Essence.
  **Two crafted mods come fractured** (`comesFractured.ts`, 2026-12-26). The 1.0.0 patch notes: "Essence of the Breach now applies +20% to Maximum Quality as a Fractured Modifier", and Contempt's "+1 Prefix Modifiers Allowed and +1 Suffix Modifier Allowed Jewel Modifiers … are now considered Fractured Modifiers" (the currencies' own text says "Fractured Crafted modifier"). Every solver still took them off: a white Ruby wanting three suffixes chaosed a wrong-side Contempt away and tried again. The audit missed it because the emulator had the same rule. Now a Breach target is a fractured position, as a held fractured one is, and Contempt's mod is never drawn by `removeOutcomes` (TS and Rust). The rule reads the MOD, never the copy: `markFractured` marks a held one at each planner's door. Contempt's is not folded into the base as other locked mods are, since it also opens a slot; the state's `extra` carries it. A craft holding or asking for a Breach mod plays no Fracturing Orb, Forgemark or Bloodvial. A simulator link counts only the mods an orb locked against the one-fracture limit (`decodeSim`, 2026-12-28): it had refused an item holding one beside the Breach mod, and opened a white base.
  **A held jewel with Contempt's mod was solved as one without it** (same day): the key the answer is read at (`restartKey`, markovFromItem.ts) left `extra` out, so a Ruby one suffix short of finished read 215,778 ex, for buying another Contempt, against 62,411.
  **Nor was that mod ever read off a pasted jewel** (2026-12-26). Contempt's two mods are in no pool (`ItemBase.contempt`
  names the emotion, which picks one itself), so `poolMods` (resolveMods.ts) offered neither, the line went unread, and
  `itemModsFrom` cut the third suffix it makes room for as a misread. `roomierBy` (comesFractured.ts) is the one place that
  raises a side's cap for it: the reader, the page's own limits and a step's slot counts. A pasted TARGET still lists it as
  unread: no plan aims for it. The overlay had no field for the mod's side, nor for Potent Liquid Ferocity's unwanted one,
  so two different cards looked the same to it (`allowedMod`, `craftedJunk`, matchItem.ts). A card's
  `craftedTarget` (a wanted mod an emotion made, not rolled) is read off the copy's "Crafted" line since 2026-12-29 (`detailsFit`, matchItem.ts).
  **A jewel's one crafted slot was forgotten between items and steps** (2026-12-26). The rule was in the state
  (`McState.extra`) from the first emotion of a plan on, but two ways in never set it. A PASTED jewel: "(crafted)" was
  thrown away by the reader, and `restartKey` left a crafted target out of the key the answer is read at. An unwanted
  crafted mod is now an obstacle position of its own (`resolveSiblings`), so the state knows when it is off. A mod both
  crafted and fractured never comes off, so that solve is given no emotions at all (`emotionless`). A SPLIT craft: step 1
  nearly always ends on an emotion's mod and step 2 forced another. `emotionSlot` (craftedSlot.ts) gives the slot to one
  step, by a rule measured both ways (docs/validation.md, 2026-12-26), and `carry.ts` matches endings by it. Step 2 is
  solved from ONE start, so where step 1 could craft either of two mods it assumes one; the carried cost uses the real one.
  Step 1 also never plays Potent Liquid Contempt where step 2 needs every slot of its side (`secondFull`, 2026-12-29): its mod may
  land there and never comes off, and step 1 played it only to clear junk, so an Emerald ended with one suffix slot for two suffixes.
  **A step route feeds a Perfect Essence a THROWAWAY when nothing it holds should be eaten** (2026-09-18).
  `ThrowawayStep` (plan.ts): a Regal (Magic) or Exalt (Rare) landing anything on one side, leaving a
  placeholder `PlacedMod` (`throwaway: true`, an id that names no mod) for the NEXT step to remove. Rules
  that keep it exact and safe — each mutation-tested in `throwaway.test.ts`:
  - **It lives exactly one step.** `stepProbability` scores 0 for every step on an item holding one
    except the Perfect Essence naming it. That is WHY the odds are exact rather than bounded: the one
    step that sees it counts mods and adds a crafted mod no rolled family can block. Let a throwaway
    linger and a second throwaway draw would be OPTIMISTIC (the first one's family, ignored, really
    shrinks the "anything else" pool) — do not relax the rule without re-deriving that.
  - **Its currency is `'throwaway'`, its orb is `orb`.** Two members sharing `currency: 'exalt'` make TS
    demand `{ currency: AddCurrency, add }` literals fit both, breaking every planner. The cost of the
    separate discriminant: anything keyed on `currency` must map it — `currencyKey` above all, where an
    unmapped 'throwaway' prices at 0 (free) and escapes "I don't have Exalted Orbs".
  - **Never resolve a placeholder.** `itemFamilies` skips it; levers read the Crystallisation side off the
    ITEM (`withOmen`), because `resolveMod(step.remove)` throws on one — at run time, past the types.
  - **Only generated for a Perfect Essence** (`buildParetoSteps`, `victimChoices`, the Magic-start
    opener), so every other craft searches the identical skeleton list — pinned by a snapshot recorded
    before the change (`__fixtures__/pre-throwaway-frontiers.json`). Regenerating that fixture from the
    current code would make the test vacuous; only do it for a change that is MEANT to move those crafts.
  **The MDP models BOTH grades as of 2026-08-28.** A regular Essence is an action on the Magic rung
  beside the Regal: it forces its mod and converts Magic → Rare, removing nothing, at P=1 — the mirror
  of `essenceForcedProbability`, condition for condition. Its side-room check is against the RARE cap,
  because the essence converts as it adds and the slot it needs is a slot on the item it makes; the
  Magic cap would refuse a legal essence on a 1-suffix Magic item. An essence mod's TIERS ARE ITS
  LEVELS (Lesser ilvl 15 → Essence 30 → Greater 60, ascending like any other mod's), so
  `mod.tiers[minTierIndex]` is at once the tier the player gets, the essence they buy, and the
  `essence:<level>:<modId>` key that prices it. **Which level to buy is `cheapestEssenceLevel`
  (cost.ts), called by BOTH planners** — one function on purpose, because pricing one step two ways is
  how the D8 desecration bug survived. It was `clamp(minTierIndex)` in both until 2026-08-29, which
  agreed on the wrong number: every level at or above the wanted one satisfies the target AND rolls
  better, and **the sheet is not monotone in level for 250 of 302 fully-priced essences (83%)**. Across
  all 317 essence targets in 0.5.0 the quoted price falls **8,595.8ex → 646.6ex (13.3x)**, with
  `Bows/Essence_FireDamage` alone going 364.2ex → 0.3ex. Priced through `stepCost`, not the raw key, so
  a level whose per-mod entry is missing is compared at its `essence_<lvl>` fallback and the choice can
  never disagree with the bill.
  From a held RARE the action is unreachable and `markovFromItem` says so by name, because a regular
  Essence needs a Magic item — that refusal replaced a blanket `applicable: false` in the facade which
  was also refusing the from-white case the model handles.
  **The cap counts the item you already HOLD, and the two one-per-item rules reach that fact by opposite routes.** A held CARVED mod is in the state: `classifyStart` flags it (from `PlacedMod.desecrated`, or simply from its pool), `hasDesecrated` empties both bone builders, and `push` drops an action with an empty distribution — so a bone is *structurally* absent from every state holding one, not merely priced out. A held ESSENCE mod is NOT in the state: it lands in `jp`/`js`, a bare count with no marker, so nothing can tell it from ordinary junk. Measured, four states played a Perfect Essence with junk still on the item. `markovFromItem` therefore REFUSES (naming the held mod) when an essence target is asked and the item carries an essence modifier that isn't that target — and only then, since with no essence target `perfectTargets` is empty and the held mod is ordinary junk the model handles correctly. Fixing it properly needs a state axis of its own (the desecration flag means "a bone placed this" and cannot be reused), and it is unreachable from the UI — the item builder offers only rollable and desecrated mods, and since 2026-08-28 the share-link decoder drops an essence-source mod claimed as HELD to match (a target keeps working; only the held slot is refused). The linear planner has no such gap: it plans a fixed sequence over concrete mods, so it annuls the held mod first — `annul → annul → perfect-essence`.

- **The jewel's "+1 Modifier allowed" mod is in no junk count**, so two of Potent Liquid Contempt's three results read alike and were
  drawn as one: "67%, start over", where half of it is the result the plan wants. `outcomeWords` (stateWords.ts) names it now, and an
  unwanted Ferocity mod too; the card draws it as locked, never as the mod a Chaos Orb took (2026-12-29, `LevelLadder.contempt.test.tsx`).
- **Essence of the Abyss is the first half of "mark, then desecrate"** (2026-11-24, `markovAbyss.ts`). It removes a
  modifier as a Perfect Essence does and puts on the Mark of the Abyssal Lord. A Desecration on a marked item always
  removes the Mark and places its own mod in its place, drawn as a bone draws on the item WITHOUT the Mark: either side
  with room (the maintainer, tested in game 2026-11-24: a Mark on a prefix does not promise a prefix). **No Necromancy
  omen is played on it** (2026-12-23): plans put the Mark on a suffix, then named the prefix side with Omen of
  Sinistral Necromancy, and the game refuses that (the maintainer's report, and a player's on a Charged Dirk).
  ExileDesk ("Necromancy omens aren't used or consumed") and craftsimulation.com ("no omens can be used on that bone")
  both say a marked item takes neither side's, so the omen naming the Mark's OWN side is left out too. That one is not
  confirmed in game; leaving it out can only overstate a cost. Boss omens stay, from ExileDesk's silence on them. It rolls "of a higher tier" (the game's text), read as a minimum modifier level of 40% of the item level,
  rounded up (`abyssMarkFloor`): the wiki's rule, from player tests ("an item level 80 item will not reveal into mods
  less than level 32"). It was a flat 33 until 2026-12-24, the same at item level 81 and 82 and too strict below. An
  estimate the cards disclose; with an Ancient bone the higher floor (40) wins. The state carries the Mark as a
  leading `!` on the key (`McState.mark`) and keeps the counts of the item without it, so the Mark's side is never
  tracked; from a marked state only bones and starting over are offered, which can only overstate a cost. The essence
  is offered only while desecration is in play and the item holds no desecrated mod (the game refuses it there) and the item's
  one crafted modifier is free; asked for as a modifier of the finished item, the Mark is an ordinary Perfect Essence
  target and the move is not offered. **A bone replaces that one too** (2026-12-29, `wantedMarkOf`): as a target like any
  other, a bone was planned as landing beside it, with a Necromancy omen if one paid, which the game refuses. Its
  position is now the one `heldMark` names, so the same bones and gates apply as on an item that came with the Mark
  (no Rust change). Found by playing random crafts out on the emulator (validation.md). **An item that comes with the Mark** (2026-12-27, `heldMarkOf`: a player stopped after
  the essence, or pasted such an item) was planned as if it were one more unwanted modifier: a bone landed beside it, with a
  Necromancy omen if one paid, or took a random other modifier off a full item. It keeps the position of its own a held
  essence modifier has (`resolveSiblings`' `crafted`) rather than `McState.mark`, so an Annulment, a Chaos or an Exalt stay
  offered, and a bone from such a state is the Mark's bone on the item without it (`heldMark` in `actionsOf`,
  `G_MARKED`/`G_UNMARKED` in the Rust). validation.md has the numbers. The emulator had been told by the solver which
  modifier was a Mark, so it agreed; it now goes by the family. Two places rebuilt a bone from its parts and dropped `mark`: the published
  action (`published`, where an unused Omen of Abyssal Echoes is stripped) and a sent plan's projection
  (`projectPlan`); each has a test. The step routes had neither rule until 2026-12-31: they landed a bone's
  modifier beside the Mark and played the essence beside a desecrated one, so a craft asking for both got priced recipes while the solver said no policy
  reaches it. `stepProbability` (plan.ts) scores both moves 0 now; a route takes the Mark off first, where the solver may let the bone replace it. Found by checking
  every step of random routes against `moveCheck` and `moveOutcomes` (emulate.ts). Older guards that measure something else (the sibling recording, lattice-reduction
  anchors, the Ancient bone's saving, the junk-family yardstick) exclude the essence by policy, as they excluded
  Alchemy before; the loop-by-loop costing now sits 4.8e-11 from the dense one on the same plan, where it was 1e-12.

## Game mechanics: what an item can hold (limits, crafted mods, runes)

- **A base that moves its slots moves them while Magic too** (2026-12-30, the game's glossary, client 1.0.1, "Changes to Allowed Modifier
  Count": the change applies at each rarity, never below none). A Dusk Amulet (+1 prefix, -1 suffix) holds two prefixes and no suffix
  while Magic; a Penumbra three prefixes; an Absent Amulet nothing, so no Transmute works on it and it goes to Rare by Alchemy. Magic was
  one a side whatever the base, so eleven rows (12 amulets and rings) had plans the game refuses. The numbers are `limits.magic` in the data
  (`apply_limits.mjs`), read through `magicLimits` / `sideCap` (item.ts); a rune that allows one more suffix raises it as well. The Rust
  move builder takes the two caps in its header.

- **The rolled "Adds 1 to # Lightning Damage" is the Essence of Electricity's "Adds # to # Lightning Damage"** (2026-12-30, every weapon
  with that mod). They were told apart by their words, so only a Lesser Essence (its low number is always 1) paired, on one-handers
  and bows, and by its FIRST number alone: 1 reaches any tier, so 1 to 13–19 passed for tier 1. A bow asked for tier 3 read 3.2 div
  and now reads 11; a quarterstaff asked for tier 4 never saw the Greater Essence that adds it (1.3 div, now 239 ex). Every number is
  compared now, and a printed number matches a rolled one in the same place. A rolled mod can have two such Essence mods.
- **HOW MUCH AN ITEM CAN HOLD BELONGS TO THE ITEM, not to a constant.** `ItemBase.limits`
  (`ItemLimits { prefixes, suffixes, crafted }`, defaulting to 3/3/1) read through `limitsOf(base)` —
  because a socketed rune raises one of them and nine places used to hard-code the answer. **One
  crafted modifier is the game's rule** (0.5.0: "items can only have 1 crafted modifier at a time"),
  and crafted covers Essences, Perfect Essences and Alloys alike: poe.ninja's item data files all
  three that way, 68 crafted mods across 64 items on 18 streamer characters.
  **The cap counts the FINISHED ITEM, not the candidate list** (2026-11-25, a player's report): the
  simple page asks each rolled mod "or its essence twin" (`essenceTwins.ts`), so three resistances named
  three crafted candidates and every planner refused a craft needing no essence at all. As with the one
  desecrated mod: the step planners drop the slot combinations past the cap (`itemLegalCombinations`),
  the MDP refuses only slots offering nothing but crafted mods, and past the cap in candidates its
  action space plays no Essence or Perfect Essence while the item holds `limits.crafted` crafted mods
  (`craftedCap`). Under the cap nothing changes, so no earlier craft's answer moves.
  **A split craft's two steps share that one slot, and are solved apart** (2026-11-25, `src/simple/craftedSlot.ts`).
  Step 1's twins put an Essence's mod on the item most of the time (88% on Boots wanting Movement Speed and Life,
  every time on a Ring wanting two resistances), and step 2, solved from a Rare holding the ROLLED mods, played a
  Perfect Essence or Essence of the Abyss on top. Now: a step 2 naming a crafted mod keeps the slot, so step 1 gets
  no twins (nothing lost, an essence used in step 1 would have to come off); otherwise step 1 keeps its twins and
  step 2 plays no Essence of the Abyss. That can price step 2 a little dear when step 1 ended on a rolled mod, never
  cheap. Measured on the Ring (two T4 resistances, then Life and Mana): 512 + 2,671 ex, against 2,477 + 2,505 ex
  the other way round (no twins in step 1, the Mark kept). A held Rare's regular-essence ALTERNATIVE is refused
  per slot as well: the slot still fills by its rolled member.
  **A Perfect Essence's (or Alloy's) mod pairs with the rolled mod it prints like** (2026-12-20, `perfectTwinsOf`):
  "+2 to Level of all Spell Skills" (Perfect Essence of Sorcery) is the rolled "+# to Level of all Spell Skills" at
  +2; its number is read from its words, as its single tier has no range. 17 wordings on ~70 bases (spell and minion
  skill levels, 30% movement speed, % maximum life...). Found comparing guides with our plans: a wand asking the rolled
  +2 was planned by rolling for it, 3,419 ex against 264 ex with the essence at 1.0 prices (31 against 1,372 ex for +2
  alone at the frozen test prices). These twins also apply on a Rare (held items, step 2), where an ordinary essence
  can't; step 2 gets them only when step 1 has no twins, so a crafted mod step 1 left is never unseen there. The
  Perfect Essence's line stays listed in the picker on its own.
  **A held essence modifier nobody asked for is a position of its own** (2026-12-26, `resolveSiblings`' `crafted`, an
  obstacle as a held jewel's emotion-made one already was). It was plain junk, and each junk mod is read as taking an
  average rolled family out of the next roll (`junkFamilyWeight`); a crafted family is its own (`familiesOf`), so the game
  leaves the pool whole. The wanted mods read too likely, and the cost too low wherever that mod stays on a while (free
  slots, or wanted mods beside it an Annulment could take): validation.md has the numbers. The odds audit missed it because
  no audited craft held one; random held items found it. The same position tells `craftedCap` when the slot is free, so a
  craft wanting another essence's mod is planned instead of refused. No essence is played while the unwanted one is on, though
  a Perfect Essence's own swap might take it off: untraced, and leaving it out can only read dear. A fractured one stays
  refused, and past `MAX_POSITIONS` positions it is junk again. The overlay tells it by its id (`madeByEssence`,
  matchItem.ts), not its words, which a rolled mod can share; `fracture.ts` puts it on the checked item as itself.
  The full app's picker counted crafted CANDIDATES (`whyNotAdd`, targetSlots.ts), so a second slot offering
  "rolled, or from its essence" was refused; it counts the slots offering nothing else, as the solver does.
  **The step routes' Perfect Essence did not count the crafted modifier already on the item** until 2026-12-01:
  `stepProbability` (plan.ts) scored "remove any modifier, add the essence's" on an item holding `limits.crafted`
  crafted mods, so a held-item route or a step card could plan an item with two. Since 2026-12-31 the essence scores
  0 whenever the item is at the cap, as the game refuses it there (`craftedOn`). Found by playing Perfect Essences in the
  route-vs-emulator audit.

- **SOME RINGS AND AMULETS HOLD A DIFFERENT NUMBER OF PREFIXES AND SUFFIXES, by their implicit** (2026-11-17).
  Thirteen released bases carry `local_maximum_prefixes_allowed_+` / `local_maximum_suffixes_allowed_+`
  implicits (RePoE base_items.json + mods.json): Dusk 4+2, Gloam 2+4, Penumbra 5+1 and Tenebrous 1+5
  (amulet and ring each), and the amulets Twisted and Lament 2+3, Distorted and Portent 3+2, Absent 2+2.
  Their pool is the plain one (same tags, same mods_by_base variant), so `apply_limits.mjs` gives each cap
  a row of its own (`Amulets_4p2s`, …) that copies the parent's finished pools and sets `limits`; nothing
  downstream changes, because every planner already reads `limitsOf`. Before this they sat in the Amulets
  and Rings rows, so a pasted Dusk Amulet was a 3 + 3 item and a fourth prefix was dropped. The other
  implicits (Stellar's attributes, Solar's Spirit) are fixed on the base and move no odds; no other class
  carries a slot-moving implicit. A five-on-a-side lattice solves (five prefixes on a Penumbra Amulet:
  52 s in a test run), so no cap was added for it.
  The full app's two pickers did NOT read `limitsOf` until 2026-11-26: they called `limitsWithRunes(category,
  runes)` with no base limits, so every base was three and three there (a jewel took a third prefix, a Tenebrous
  Ring refused its fourth suffix), and the Item tab's rarity trim, which also runs on every mount, sliced a Rare
  to three a side each time the player came back to the tab. Now `pickerLimits` (the base's `limits`, carried on
  `EngineBase`, plus runes) and a Magic-only trim; pickerLimits.test.ts checks it against `limitsOf` for every base.
  The Streamer gear reader (`streamerGear.ts` `place`) made the same mistake the other way until 2026-12-03:
  the base's own limits without the item's socketed runes, so a fourth suffix a Serle's Triumph allows was left
  off the held item and the goal as "a 4th suffix, and this base holds 3". It reads `withRunes` now.

- **`runes.ts` IS THE RUNE TABLE, and `withRunes` is the only place a rune changes anything.**
  Astrid's Creativity allows a second crafted modifier, Serle's Triumph a fourth suffix; every planner
  reads its limits through `limitsOf`, so raising one there reaches all of them and nothing downstream
  learns the word "rune". A rune that does not fit the base, or an id from a future patch arriving in
  a share link, is ignored rather than fatal. The item KEEPS what the rune allowed after the rune is
  swapped out (user, 2026-09-15), which is why a plan may end by replacing it.

- **THE SIX "Can roll …" POOL RUNES ADD MODIFIERS, and they live in `base.pools.rune[<runeId>]`**
  (`apply_runes.mjs`, built from RePoE's own pool TAGS — `destruction`, `chronomancy`, `marksman`,
  `decay`, `berserking`, `soul`). `withRunes` folds the ticked ones into `pools.normal`, which is why
  no planner has a rune branch in it: a rune-pool mod's engine `source` is `'normal'`, so every
  rollable check already treats it as ordinary, and a `rune` marker carries the UI half (the split
  `alloy` makes). **The restrictions are encoded NEGATIVELY** — a mod lists the bases it must NOT roll
  on at weight 0 BEFORE its pool tag — so `resolveWeight(mod, [...baseTags, poolTag])` answers them
  with no special case. **Their weights are ASSUMED**: RePoE publishes 1 for all 128, so
  `RUNE_POOL_ASSUMED_WEIGHT` is 1000 (the maintainer's call, 2026-09-15) and the app discloses it.
  **One mod per side, exclusion group AND stat set, with tiers named apart (2026-12-07).** Keyed on the group
  alone, the pipeline folded mods that share one into a single mod with the first one's text: Kolr's Hunt's
  "+# to Level of all Projectile Skills" vanished into "… Mark Skills" (`IncreaseSocketedGemLevel`), Thrud's Might's
  Cold/Lightning/Elemental magnitudes into Fire, Medved's Armour + Mana into Armour + Spirit (31 mods). The split
  mods keep the shared `family`, so they stay exclusive. And the game gives every tier of a rune mod ONE name ("of
  the Hunt"), while a tier is known here by its name: a +2 rolled was placed as the +1, and the game emulator never
  finished a +2 Projectile craft. Tiers are numbered I, II, III when names repeat. The first mod of a split group
  keeps the old id, so a saved plan naming it still opens. A player keeps a rune mod after swapping the rune out,
  so a profile read (`statIndex`) now also looks in the rune pools, for stat sets the base does not roll itself, and
  Profit crafts sockets the rune a craft's mods need (`runesOfMods`).
  **Every new white base needs its own rune** (`src/lib/newBase.ts`, the maintainer's call, 2026-12-30). Until
  2026-12-07 no total counted a rune at all, and until 2026-12-30 one was bought once however many bases the plan threw
  away: +2 Projectile gloves read 4,014 ex over 11 bases, 15,279 with a Kolr's Hunt in each. The rune is now in what a
  start over costs, so the solve wastes fewer bases (6,436 ex, none thrown away on average). It is added at the step's
  own sheet, never to the request's `baseCost`: that keys every answer, and a rune's price moves daily, so no saved plan
  would match its own steps the next day. The finish holds the first item's (`finishItems.ts`, the page's `runeBuy`); a
  price to start over at that is worked out by the page (`redoCost`, step 0's, a bought base's) holds it as a number.
  Serle's Triumph socketed last is needed only by items that reach that step (`runesUsed`). A held item's own runes are
  the player's; a white base it is set aside for needs them.
  **And its own quality** (`perBase` on a request, 2026-12-30 to 2027-01-02; quality goes on the finished item since). Quality was added to finished plans only, so on a base worth
  next to nothing the solver threw bases away for free and the page then bought catalysts for each: a Breach Ring with Life
  and Cold Damage read 91 div on a 0.05 div base (84 of it catalysts) and 28 on a 1 div one, and a ring in the scan 31,058 ex
  against 11,279. A dearer base must never make a craft cheaper; that is the check to run after touching this. The request
  names the currency and how many, never a price, so answers stay keyed by the craft; `startOverCost` prices it on the step's
  sheet. Always the usual quality, so a typed one re-counts the total without a new solve. What the start overs paid is
  taken off what the total adds (`QualityPlan.toAdd`, `finishItems`' `perBase`); a plan saved before has no `perBase`, takes
  nothing off, and still opens as saved (`stageKey` leaves the field out, `asSaved` puts the saved step's own back). Fracture
  first's step 0 roll has none: the bases it throws away are never raised.

- **AN ALDUR RUNE STACKS A MODIFIER THE FAMILY RULES ALLOW ONLY ONCE, and the route needs no engine
  change at all.** Mechanic confirmed by the user 2026-09-09: the rune is SOCKETED (so it spends a
  rune socket as well as its price), each rune FIXES the output element rather than the player
  choosing, it converts EVERY `gain as extra <element>` modifier on the item rather than one, and
  nothing gates it. So two `Gain #% of Damage as Extra Fire` — which no item may hold, one family —
  are reached by rolling **fire AND cold**, which are different families and coexist perfectly, then
  socketing the rune. `runeConvert.ts`.
  **The engine never sees two mods of one family, which is the whole point of that shape.** During the
  craft the targets are genuinely cross-family, so this is an ordinary multi-prefix craft plus one
  deterministic step: no state axis, no exception to family exclusion, no probability touched.
  Modelling the conversion as a mechanic instead would have meant making family exclusion conditional,
  and every pool denominator in the engine depends on it. `runeConvert.test.ts` asserts the produced
  targets can actually coexist (`itemFamilies(...).size === targets.length`) — if that ever failed the
  route would be asking for an item the game forbids.
  **`runeOpportunity` + `RuneHint` are the half a player meets, and they unlock nothing.** Asking for
  Extra Fire AND Extra Cold together was always allowed — different families, the picker never
  objected — so the gap was never permission. It was that nobody would think of it and that the plan
  never mentioned the rune it ends on. The hint appears beside the targets on BOTH tabs once two are
  chosen. Both costs beyond the price are in WORDS because neither is in the plan's arithmetic: the
  rune is socketed rather than spent, and it converts every one of them, so a sibling meant to be kept
  does not survive. An unpriced rune quotes NO price rather than "0 ex" — `stepCost` charges 0 for a
  missing key, and saying it in words would be the same lie.
  **It reads the engine through `runeHint` in `src/lib/engine.ts`, not the snapshot directly**, and
  that is load-bearing rather than tidy: `EngineLab.test.tsx` mocks the facade with `data: {} as
  never`, which is honest for tests about the picker and instantly fatal to any component that reaches
  into `data.bases` itself. Sixty-seven tests went red on the first wiring. Mutation-checked by
  removing the `?.`.
  The element is read out of the STAT KEY (`…_to_gain_as_fire`), never a hardcoded list, so a new
  element needs no code. **Only the FIRE rune is traced** — a real staff carried "Forged by the
  Passion of Aldur" beside two gain-as-extra-fire mods — and the other four Aldur runes are priced by
  the feed but unmapped, because a guessed element would print a route that does not work. Twelve
  bases roll all three elements (the Staves and Wands families), so the stack caps at 3.
  **Runes are on the price sheet under `rune:<id>`** (`prices.mjs`, from poe.ninja's `type=Runes`
  feed — 5 Aldur lines). Not optional: `stepCost` reads `prices.currency[key] ?? 0`, so an unpriced
  rune is a FREE one and would dominate every frontier it reached. Passion of Aldur is **12.13 ex**,
  not the 0.064 the feed's raw `primaryValue` shows — that field is denominated in divine and must be
  divided by the Exalted Orb's own primary value, exactly as every other line is.

- **A CRAFTED MODIFIER EXCLUDES A ROLLED ONE OF ITS FAMILY** (2026-12-31; the reverse of the entry below, which is kept for
  its history). The game's glossary: crafted modifiers "otherwise behave identically to other Modifiers". POE2_HTC reached the
  same. All three pairs on the items below are resistances, which a Perfect Flux turns into one another after the craft. `familiesOf` is
  plain again; `modFamilies` (engineTypes), the emulator's `groupsOf` and `oneBlock` (markovSiblings.ts) with it.
- **(Until 2026-12-31) A crafted modifier excludes only other crafted modifiers.** `familiesOf` (pool.ts) returns
  `crafted:<family>` for the essence and perfect-essence sources, so a rolled and a crafted resistance
  of one family coexist — as they do on three real uncorrupted items (Steelmage's jacket and sandals,
  xthefarmerx's ring, 2026-09-15). Namespacing the GROUP is what makes that true everywhere at once,
  since every exclusion in the engine is decided through that one function. Two crafted mods of one
  family still collide: untraced, so it stays refused.

## Data pipeline and what ships

- **A small patch is merged, not rebuilt** (1.0.1, 2026-12-30). RePoE carries the game's 1.0.1 files; poe2db and Craft of Exile still listed
  1.0's weights. `merge_refresh.mjs <fresh dir>` takes what `refresh.mjs` makes of the new RePoE files and carries over new base names, new
  ranges and new modifiers only (25 names, 22 tiers, one sceptre modifier). `apply_patch_notes.mjs` (also in `run.sh`) then applies what the
  notes say of odds to the published number (`data/weights/patch-1.0.1.json`, `from` and `to`, so a source that catches up wins) and adds
  Bloodbound Essence and Essence of the Sanguar. The notes' "roughly 50% more often" is marked `patch-notes`, which the app shows as an estimate.
  Those two essences work as a Perfect Essence under their own names, have one form, and are priced only from their own poe.ninja line.
  A base name RePoE dropped (Runemastered Torment Jacket) keeps its picture and numbers: `base_art.mjs` and `item_stats.mjs` carry them over.

- **RePoE can word a mod wrongly; the game's words then come from Exiled Exchange 2** (2026-12-19). RePoE's 1.0
  export writes a few texts HTML-escaped and one stat's phrase twice: the Bloodforged belt suffix
  `ConquerorsBeltMagebloodLegacy1` (and the unique Mageblood) read "Legacy of Legacy of &lt;Utility Flask&gt;", which
  shipped as it stood and printed as it stands in the mod browser. `cleanText` (variants.mjs) now turns the escapes back
  into characters, and `apply_bloodforged.mjs` words a one-stat mod from `data/reforge/words.json` when it has an entry
  there: "Legacy of Amethyst, … Sulphur or Topaz", the fourteen names EE2's stats.ndjson gives the roll's values 1 to 14
  (the game prints "Legacy of #", # one of them). The text holds no digit on purpose: `modTemplate` would read one as
  the roll's placeholder. `apply_bloodforged.test.mjs` rebuilds the mod and scans every shipped text for escapes and a
  doubled phrase. A change to mods.json moves the server's data hash (`dataHash`, server/library.mjs), so the kept
  library plans, the shared sell prices and the Profit crafts list start over with it.
- **Refreshed to RePoE's public 1.0.0.5.2 export, and every base checked** (2026-12-17). RePoE's hosted files
  (repoe-fork.github.io/poe2) caught up with 1.0, so `run.sh` no longer needs the PC export: the gear modifiers are
  identical to the 1.0.0.2.3 one except the Bloodforged suffixes (Shields/Bucklers/Foci now barred from the three body
  armour ones by name in their spawn lists; `ConquerorsAmuletOpeningStrikeLeech1` 100 -> 3000 permyriad) and two
  Ulaman sword desecrated texts ("increased" -> "reduced" movement penalty, a game-side text fix; not in our pools).
  The hosted file carries the `Conquerors*` mods (domain `conquerors`), so `apply_bloodforged.mjs` reads them from
  `repoe_mods.json` when given `-` and now runs in `run.sh`. The new last step, `check_pools.mjs`, compares every base's
  normal pool (tier for tier) and desecrated pool (side, family, boss) with the game's first-match spawn rule: all
  match except Traps' desecrated pool, which lacks the six `AbyssModGenWeapon*` mods (they spawn on `weapon`, which
  1.0 gave traps; poe2db's trap page left them out). Two things the check settles: (1) a few mace, talisman, wand and
  dagger desecrated mods name one boss in their name and implicit tag and another in their spawn list (e.g.
  `AbyssMod1HMaceAmanamuPrefixDamageAgainstFullyArmourBrokenEnemies` spawns under `ulaman_mod`); our data follows the
  spawn list, as poe2db does, and so has every patch since 0.5.5 — untested in game. (2) Upgrading Forgemarks were
  renamed Sanguar Resin / Thread / Oil (still left out). The rule lists checked by hand against the 1.0.0.5.2 item
  texts: the bones (`BONE_BY_CATEGORY`), the boss omens' "Weapon or Jewellery", catalysts (rings and amulets; the
  Refined ones are jewel-only and not modelled), the Crystallisation omens (they now name Alloys, which the planner
  already treats as Perfect Essences). One was stale: runes.ts's `WEAPONS` predated Talismans (see the runes section).
  poe2db re-fetched the same day (2026-12-18 UTC; poe2db.tw allowed in the cloud environment): every class page's
  weights and essence/desecrated pools equal what shipped, except Traps (poe2db now lists the six weapon desecrated
  mods, so `apply_trap_desecrated.mjs` adds 0, and eight more essence rows: accuracy, crit, and Perfect Essences of Onslaught, Ward, Ailment Effect, Soul Core,
  Strength). Swords, daggers and traps still carry only placeholder weights (DropChance 1), so they stay
  `assumedWeights`. poe2db now publishes 1.0's three shield classes (Tower_Shields, Targes, Crest_Shields; the
  `Shields_*` pages are 404): `apply_weights` / `apply_pools` read those where cached. Their weights are mostly
  placeholders, so those tiers now fall back to Craft of Exile (same numbers as before, now labelled so) and 32 to
  `other-class` (assumed, disclosed).
- **The 1.0 data** (2026-12-12): the whole pipeline re-run on a RePoE export of the 1.0 client, poe2db pages
  fetched that day and Craft of Exile's file of that day. What the 1.0 export needed of the pipeline:
  (1) Shields are three item classes (Tower Shields, Targes, Crest Shields, one per attribute pair): `classOf` /
  `SHIELD_CLASS` (`variants.mjs`). poe2db publishes no 1.0 modifier page for any of them (its Modifiers index
  lists none, and `Shields_str` and the rest are 404), so the cache holds its last published shield pages,
  saved 2026-12-02 (0.5.5) — shield weights and essence/desecrated rows are 0.5.5's until poe2db adds them.
  (2) Every Talisman and Trap base carries a base-type family tag (and `oriath_basetype`, `thebeast_basetype` are
  new families, now in `SPECIALIZER`), so no variant was plain: `withPlainVariants` adds the shared plain
  signature when every family rolls the same pool. (3) The export files the tablet modifiers under a domain number
  its domain table does not map to `tablet_stat_descriptions`, so 15 of the 48 came without text and the rest
  were worded from the general stat file ("in this Area", "Experience gain" with no place): `apply_tablets.mjs`
  words every tablet mod from RePoE's tablet translations first (`statWords.mjs`), the file the game reads for a
  tablet, and the export's text only as a fallback. 1.0 changed one tablet line: the extra random Modifier is
  fixed at 1 (it rolled 1-2), so the valuable list lost its "2 extra modifiers" sets. (4) `apply_runes.mjs` is now a
  run.sh step: without it a rebuild dropped every rune pool. poe2db still lists DropChance 1 on every sword,
  dagger and trap row, so the 'other-weapon' estimates stand; on the older classes 1.0's new and reworded tiers
  are 1 too, and take `'other-class'` (the median over the other gear classes' real weight for the same tier),
  else 1000 (`default`). Both are labelled estimates. (5) Where 1.0 REWORDED a mod rather than adding one, the
  default would have made every tier equally common (a crit tier that weighed 125 at 1000), so such a tier first
  takes the 0.5.5 weight of the tier it replaced: `carry_weights.mjs` (run once per patch, against the last
  shipped data, `data/patches/frozen-0.5.5/`) writes `data/weights/previous-patch.json`, which `apply_weights.mjs`
  reads before its other fallbacks; weightSource `'previous-patch'`, labelled an estimate. 142 tiers on 28 mods:
  crit on the martial weapons, Spell Damage and the spell skill levels on wands, staves and foci, the quiver's
  arrow chance, the sceptre's minion level. 125 tiers stay at 1000, all mods 0.5 did not have (charges, Glory,
  Rage, ailment magnitude, grenades, trap skills).
- **Craft of Exile replaces an assumed weight once it publishes the tier** (2026-12-21). Craft of Exile had no 1.0
  rows on 2026-12-12, so 1.0's new modifiers took an assumption, and the cached `poec_data.json` was never fetched
  again (run.sh fetches it only when missing). By 2026-12-21 it published most of them: the amulet's "+# to Level of
  all Trap Skills" is 500 / 250 / 100 (850 in all), where the default had 1000 a tier (3,000), so plans thought it
  ~3.5x too common; Rage, Glory, charges, curses, exposure and the other new weapon suffixes are 500, not 1000; the
  sceptre's minion levels are 1000 / 750 / 500 / 250, not the carried 0.5.5 750 / 500 / 250 / 100.
  `apply_coe_weights.mjs` (run right after `apply_weights.mjs`) gives every tier with an assumed `weightSource` the
  Craft of Exile weight where it now has one and marks it `craftofexile`: 199 tiers, 82 of them a new number, the
  other 117 the same number now labelled real (no "estimate" on a plan). A `sibling` tier is kept: the one Craft of
  Exile has (gloves' Critical Hit Chance) differs from one glove kind to the next, with a higher tier more common
  than a lower one on Strength gloves, so the poe2db number of the sibling base is trusted over it. Swords, daggers
  and traps have no Craft of Exile row yet and keep their estimates. To pick up later publications, delete
  `tools/refresh/cache/poec_data.json` and run `node tools/refresh/apply_coe_weights.mjs` after re-fetching it.
- **Tests and a game patch** (2026-12-12). A test whose answer is a golden recording, a measured anchor or an item a
  player copied on an older patch reads the last shipped data of that patch, `FROZEN_PATCH_DIR`
  (`data/patches/frozen-0.5.5/`, with its `item_stats.json`): the answer guards the code, and a patch moving the
  data would otherwise turn it red with nothing wrong (or tempt a re-recording). Every other test reads what
  ships, and moved to 1.0's modifiers. Never refresh the frozen copy; a later patch adds its own.

- **A mod's text can keep a fixed number beside a placeholder** (2026-12-11). The display text comes from the
  worst tier, and `templateFixedRoll` (`tools/refresh/modText.mjs`) puts back a placeholder only in a text with NO
  `#`, so 73 shipped mods still read e.g. "5% increased Light Radius\n+# to Accuracy Rating" or "Adds 1 to #
  Lightning Damage" while every tier rolls two numbers. The shipped text was left alone (paste reading, `resolveMods.ts`,
  matches item lines against it and its tests pin it); the display reads it instead through `modTemplate` (`src/lib/modTemplate.ts`, used by
  `fillValues` and `modTextAtTier`): with values to spare, the text's plain numbers, in reading order, are
  placeholders too. One mod it could not help: `Jewels/AbyssModJewelPrefixMinionAreaAndLife` rolls Minion Area of
  Effect (3–6) then maximum Life (4–8), and RePoE's text prints only "Minions have (4-8)% increased maximum Life", so
  the life line took the area's numbers. Fixed in the data (2026-12-11): `shownStats` (`tools/refresh/modText.mjs`,
  used by `apply_jewels.mjs`) keeps only the stats a text prints, matched by their rolls, and the shipped mod now
  holds the life stat alone. Whether the game prints an area line is untraced; the text says only what RePoE prints.
  `src/lib/modText.test.ts` now asks that no shipped mod has more numbers than its text has places.

- **Daggers have published weights since 2026-12-30.** poe2db replaced its placeholders (DropChance 1) with real weights for
  every dagger row, and nothing looked again, so plans still ran on the 'other-weapon' estimates: "+# to Level of all Melee
  Skills" at twice its real weight, the two best Critical Hit Chance tiers at half of theirs. All 157 tiers were taken over
  with `apply_poe2db_weights.mjs` (it only replaces weights marked as assumed). The same comparison over every other class
  found no difference from today's pages (9,641 tiers). Swords and traps are still placeholders on both poe2db and Craft of
  Exile. A data change moves the key of every saved plan, so `KEPT_AS` (server/library.mjs) keeps the others and `MOVED`
  starts only dagger plans over.
- **The 1.0 classes were added before 1.0 shipped** (2026-12-08; swords, daggers and traps, from the 1.0 patch notes
  of 2026-12-07). RePoE's pre-1.0 dump already carries their bases and pools; their weights did not exist anywhere:
  poe2db's pages give DropChance 1 on every row and Craft of Exile 1 on every tier. So `apply_weights.mjs` gives each
  tier on those four classes only the MEDIAN of the weights the older weapon classes give the same tier
  (`weightSource: 'other-weapon'`; 578 tiers), else 1000 (32: the trap-only mods), and the bases are `assumedWeights`,
  so every plan on them is an estimate. Not a better guess than that: the same tier's weight differs by class
  (Dexterity's first tier is 1000 on bows, 750 on spears, 500 on crossbows). The older classes keep their fallbacks,
  and the shipped files took only the new rows (the rest of a full rebuild drifted from the shipped data in ways
  unrelated to this: rune pools, row order). poe2db blocks the cloud sandbox, so its three new pages (essence,
  desecrated and perfect essence tables) were read in a browser and rebuilt as cache files, checked against the live
  pages by hash. One trap mod, `TrapThrowSpeed`, is an unfinished row (no words, every tier "TBD", every roll 0):
  `refresh.mjs` leaves such a row out. A trap's tags (`trap, twohand, default`) lack `weapon`, so no Weapon desecrated
  mod spawns on one and poe2db lists none: Traps sat in `NO_BONE`. **2026-12-17: out again.** The 1.0 data
  (shipped 2026-12-12) gives the trap bases `two_hand_weapon, weapon` (RePoE-fork) and poe2db's trap page 12 desecrated
  mods, so a Jawbone ("Desecrates a Rare Weapon or Quiver") and the boss omens ("Weapon or Jewellery") take a trap;
  `NO_BONE` was left from the pre-1.0 tags. RePoE's first-match spawn tags also give a trap the 6 general weapon
  desecrated mods swords and daggers have (penetration etc.), which poe2db's trap page leaves out; the maintainer chose
  the game files (2026-12-17): `apply_trap_desecrated.mjs` copies the weapon classes' rows (18 in all). Found because `desecrationProbability` never read `NO_BONE` (a plain bone also draws the
  normal pool, so a Tablet scored a Desecration); it does now, and `planVsEmulator.test.ts` plays every shipped base.
  **When 1.0 is out**, re-run the pipeline on fresh
  RePoE and poe2db data, and drop the 'other-weapon' estimate class by class as real weights appear.
- 1.0 rules from the patch notes (2026-12-08, before the 1.0 data): a Fracturing Orb never locks a desecrated mod
  and needs four others. The MDP seals the bone's `flagged` mod (junk or target) and every desecrated-pool target:
  they neither count nor lock, and `FRAC_FLAGGED_JUNK` is unreachable from a fresh state. A first cut that refused
  the orb whenever a bone's mod was on the item made one tested start over 3% dearer (restartStep.test.ts); sealing
  moved the two 0.16% and 0.22%. The game emulator plays the same rule (`fractureSkipsDesecrated`, `isBoneMod`). The waystone guide
  drops its omen reroll when the sheet does not price every Chaotic omen it uses (1.0 stops them dropping).
- A raised maximum quality has no lower cap (2026-12-27). From 2026-12-09 `maxQualityOf` stopped at 50%, on the patch note
  "The hard cap on item quality is now 50% (previously 40%)". Trade showed otherwise: about 2,000 rings above 50%, with
  uncorrupted Breach Rings at 60% (40 + the essence's 20), Refined ones at 65%, and 70% and 75% (the highest) after a
  Vaal Catalysing Infuser's "+10%". Read a listed item before trusting a patch note's one line. The omen's boost is
  measured to 40% only and it uses all the quality up, so `fillLevels` never fills past 40% before a catalysing Exalt.
- **Quality goes on last, on the finished item** (2027-01-02, the maintainer's call: a plan may use the Omen of Catalysing Exaltation). `qualityPlan.ts`
  has one `fill`, from 0% (or what a held item has) to the quality wanted, in every plan; a new request names no `perBase`, so a start over pays for none.
  How many a fill takes depends on the item level alone (`catalystsToReach`), never on rarity, so last costs no more than first. A plan solved from
  2026-12-30 to 2027-01-02 holds its thrown-away bases' quality in its steps' costs, and its saved request still says so (`asSaved`): that comes off the
  total (`toAdd`), on a line of its own in the cost card (`parts.qualityUnused`), and what a step card says stays the plan's. Answers kept under a key with `perBase` are
  not found by a new request, as when it came in. The next entry is how it was until then.
- **Quality went on before the mods** (from 2026-12-27, the maintainer's call, over the 2026-12-05 "after the mods"):
  `qualityPlan.ts`, shared by the page and the library's `finishItems.ts`. Every white base a plan uses is raised, so its
  cost is (1 + new bases) x one fill. New bases come from each step's played-out crafts (`movesPerCraft.restart`),
  multiplied through the steps, since a later step's start over makes the earlier ones again.
  (Fixed the same day: a drawn start-over node, `isRestart`, was read as a held item's new WHITE base, which makes nothing
  again. A step 2 carried from where step 1 really ends draws one too, step 1's clean Rare, so its bases were added, not
  multiplied: 23 instead of 151 on a Tier 1 Life and Fire Resistance ring. The node's rarity tells them apart. The
  library's cards add up the uncarried step 2, which was right. But the server prices a card from each answer's NOTE, never
  the answer, and the note said nothing of start overs, so a card at today's prices counted the first base only: 227 ex
  against 402 on a Tier 5 Life, Tier 3 Fire Resistance ring at 1 ex a catalyst. Since 2026-12-27 the note keeps `bases`
  (`basesOf`; planNote.ts, server/goals.mjs `noteOf`). A note sent before then has none and still counts the first base only,
  until the next price refresh replaces it. Anything a card's cost comes to read off an answer has to go in the note too.) It is NOT in the requests'
  `baseCost`: that would change every answer's key and empty the server's cache, the library and old links for a cost of
  about 0.5 div a base. So the search doesn't weigh it, and the page says what adding it after the mods would save.
  Fracture first is raised after its step 0, or three bases in four would be raised for nothing. The part above the
  base's own limit waits for the Essence of the Breach's mod; the infuser is last, since it can corrupt. A held item is
  counted from the quality of that kind it has, a new white base from none; a plan with a catalysing Exalt fills once at
  the end, since the omen uses the quality up and the moves already pay for theirs. Only where it plays one in at least every other
  craft (`usesUpQuality`, 2026-12-29): a Ruby Ring's plan held that Exalt for one craft in two hundred, and was told to raise the
  base for the omen, then again after it, with one fill in the cost (1,443 ex, 1,481 with the bases it starts over on).
  **Until 2026-12-30 the bases such a plan throws away before the omen cost no catalysts**, though the first card says to raise every
  base first: a ring using 8.9 bases, of which few came as far as the omen, said about 1.9 div and costs 3.2. The moves hold one fill for
  each such Exalt, so what is added is every base's fill less the bases that come as far as their first one (`omenRaise`, `OmenFill`;
  the replay counts those, `replay.raised`, and a step's note keeps them). The card keeps its place (the maintainer's call,
  2026-12-30: count them) and says what raising it just before that Exalt would save. **Gone since 2027-01-01** (the maintainer's call): a plan with
  the omen has no first quality step, so nothing is raised for the bases thrown away, and the counting (`omenRaise`, `replay.raised`) went with it.
- **A new white base has its own limit, never the held item's** (2027-01-02). `maxQualityOf` with the held mods gives 40% for a Ruby Ring that
  holds "+20% to Maximum Quality"; that number also went to the white rings a plan set it aside for (the quality step, its cost, the finished item's
  card). `whiteQuality` / `whiteEnd` (SimpleApp) are the new base's, for a plan that sets the item aside.
  The same ring showed a second fault: its mod is crafted and always fractured, so `lockedCrafted` keeps Essences out of its requests, and with `orFresh`
  out of the new base's part of them. `mayBeDearer` reads that same table, so it could not see the cheaper plan: 1,848 ex beside 924 from a white
  ring (Life tier 4, a base of 1 div; on a base that costs next to nothing no Essence is needed, and the two agree). Such an item always gets the white base's own plans weighed beside its own (`noEssence`), one more round of solves for it alone. Not where the locked mod is
  a wanted one: whether a white base with an Essence for another mod is ever cheaper there has not been measured.
- **Trade compares a mod as the item prints it, quality included** (read on trade, 2026-12-27: +160 or more to maximum Life on
  a ring, whose best roll is 139, matched over 2,000). So a ring's or an amulet's sell search asks for the raised rolls
  (`sellQuality.ts`). Its shared price keeps the old key at the usual quality and has one of its own at any other, which is
  never listed on Profit crafts: the server costs a plan at the usual quality only. Belts take no catalyst.
- **An unpublished normal weight is ASSUMED, and says so** (2026-11-16, the maintainer's call: "any mod
  we don't have a weight for, we assume"). poe2db's DropChance 1 is a placeholder; taken literally it made
  38 tiers on 15 mods ~1000x rarer than their neighbours and pushed every craft aiming for one past the
  solver's sweep limit (the Trarthan Cannon's grenade suffixes, the top leech tiers on bows and crossbows,
  cast speed on rings and amulets, energy shield regeneration on int body armours, the quiver's
  extra-arrow chance). `apply_weights.mjs` gives each such tier Craft of Exile's weight where its
  poec_data.json has a real one (26 of the 38: cast speed is 1000 on rings and 800 on amulets there), else
  the same tier on a sibling base, else the nearest real tier of the mod, else 1000, and records which in
  `Tier.weightSource` (shipped). `assumedTargets` (src/lib/engine.ts) labels a plan aiming for an assumed
  one an estimate, reusing the assumed-odds label; Craft of Exile's numbers are data and carry none. Left
  assumed: the Trarthan Cannon's grenade mods (1000) and its top leech tiers, which Craft of Exile has no
  row for. Carried into the data as those 38 tiers only, like the merges above. Craft of Exile matches
  poe2db on 6,757 of 6,790 normal tiers it shares with us (2026-11-16); it, too, lists desecrated mods at 1.

- **Bases added 2026-11-16: Str/Dex/Int armour, the Trarthan Cannon, Talismans** (`EXTRA_BASES`,
  refresh.mjs). Str/Dex/Int armour is RePoE's own `str_dex_int_armour` pool; poe2db publishes no weights for
  it (DropChance 1 on its body armour page, no page for the other three slots), so `apply_weights.mjs`
  takes each tier's weight from the two-attribute variants and the bases carry `assumedWeights`, and
  `apply_pools.mjs` reads their carved and attribute-free essence rows off the six sibling pages
  (`siblingPools`; the carved result matches RePoE exactly). The Cannon's `cannon` tag gives it its own
  pool, picked by `variantTag`. Talismans are one class with one pool; a Jawbone desecrates them and the
  boss omens apply (a talisman is a weapon). Their trade category `weapon.talisman` follows the other
  weapons' pattern and is not confirmed against the trade site. Not added: claws, daggers, swords, axes,
  flails and traps (in the client data, not in 0.5 — daggers, traps and swords are announced for 1.0);
  flasks and charms (Magic-only, which no planner models; see Decided in CLAUDE.md); waystones (their own
  mods and rules), the maintainer's call.

- **A poe2db DESECRATED row's attribute tags are EXCLUSIONS** (2026-11-16, `keepDesecratedForBase` in
  apply_pools.mjs). poe2db copies a row's whole spawn list into `tags`, weight-0 entries included: the
  helmet Critical Damage Bonus row reads `str_armour, int_armour, str_int_armour, helmet, …` — RePoE's
  `str_armour:0, int_armour:0, str_int_armour:0, helmet:1`, "not on these". The essence rows on the same
  pages carry INCLUSION attribute tags (one table per variant), which is what `keepForBase` reads, so the
  desecrated path got its own rule. Reading them as inclusions had dropped all 22 attribute-restricted
  carved mods (27 by item class) from every base that rolls them; the new rule matches RePoE on all 28
  armour/shield/buckler groups. The re-run was merged as ADDITIONS only: today's poe2db lists two
  same-family wand rows in the other order, which would have swapped 25 existing ids (`_2` suffixes).

- **The Altered Collarbone's otherworldly mods** (2026-11-16 as data, planned since 2026-12-01, `apply_altered.mjs`).
  The 36 Breach Genesis Tree mods are `desecrated`-domain mods whose spawn list needs `breach_desecration`,
  a tag no base carries; the class each fits is read first-tag-wins with that tag added (4 amulet, 16
  ring, 16 belt, as poe2db lists). They live in `pools.altered` and are marked `bone: 'altered'`.
  No source gives the chance an Altered Collarbone offers one, so the maintainer's call (2026-12-01) was to
  suggest a weight and plan with it, WITHOUT an estimate label on screen. The model: an Altered Collarbone
  draws as a Preserved Collarbone does (normal ∪ desecrated, three offers) with the otherworldly mods ADDED
  to the draw at `ALTERED_ASSUMED_WEIGHT` = 1,700 (1,350 until 2026-12-31, on the one-pool rule), set so about one bone in four offers any otherworldly mod
  on a ring (the maintainer's figure, 25%). 2,500, the weight every ordinary carved mod is assumed at (D4), was
  tried first and gave 40% on a ring, judged too high. At item level 82, any otherworldly mod shows in about
  25% of bones (ring), 32% (belt), 7% (amulet, 4 mods); one given mod in about 1.6-2.1%. A sample ring
  (life, fire resistance, then Minion Cooldown Recovery, today's prices) went from ~61,000 ex at 2,500 to
  ~107,000 ex at 1,350. Priced as its own bone (`collarbone_altered`
  → `desecrate_altered`, `pricesForBase`, jewellery only). Every planner plays it: the step routes emit
  `{ currency: 'desecrate', altered: true }` for an otherworldly target (`desecrationProbability`'s
  `altered`), and the MDP offers it as a bone grade (`bonesOffered`) ONLY when a target is otherworldly,
  since elsewhere it is a dearer, diluted Preserved bone. No other bone's draw lands one, and no boss omen
  is modelled with it. Its siblings (a ring's Fire/Cold/Lightning damage, Exposure Effect share families
  with ordinary mods) join `resolveSiblings` only then, and count only in its draw (`drawsSibling`). The
  generator holds the weight as a literal: `apply_pools.mjs` rewrites the data when imported.

- **The Genesis Tree rings** (2026-12-17, `apply_genesis.mjs`). A player asked why rings can't take "% increased
  Spell Damage" when the trade site lists Unset Rings with it. Plain Spell Damage is an amulet mod; on a ring it is
  one of the `item`-domain mods whose spawn list gives weight only to `genesis_tree_caster` (9 caster mods on a
  ring: Spell Damage, Mana Cost Efficiency of Spells, Arcane Surge effect, Curse magnitudes, spell crit chance and
  bonus, +1 to spell skills, spell area, Remnant pickup range) or `genesis_tree_minion` (6), tags the tree adds to
  the ring it grows. They show as ordinary P1/S1 tiers once on the item. So each theme is a row of its own
  (`Rings_genesis_caster`, `Rings_genesis_minion`): the Rings row as `apply_limits` leaves it, its names and every
  pool, plus those mods in the normal pool. The other caster tags (Energy Shield, spell cooldown, mana flask
  ones) give `ring` 0 first, so a ring never takes them, first-match as the game reads it. The rows share the
  Rings row's names, so `baseNameIndex` skips them (`genesis`): a pasted Unset Ring stays a plain ring, since
  nothing on the item says the tree grew it, and the player picks the row. Since 2026-12-25 a copied item whose lines the
  plain row leaves unread is tried on the tree's rows of its name (`treeRowsNamed`, pasteItem.ts), as the profile reader
  does: a Gold Ring with three caster mods had read as Intelligence alone. A wanted copy read onto a plain ring in hand
  leaves the tree's rows out (`withoutTree`), and the overlay takes the plain and tree rows for one item (`plainRow`).
  The game printed "Tier: 1" on that ring's 30-34% Spell Damage and 13-15% spell crit chance, where RePoE and poe2db
  list 1 and 3 better tiers: untraced, so the tier shown is the data's, taken from the mod's name and range. Two things are assumed and said on
  screen (`GenesisNote`, the maintainer asked for the disclaimer): every tier's weight, 1,000 (`default`, as
  other unpublished 1.0 tiers), and that the tag stays on the ring, so a Chaos or Exalted Orb after the tree
  keeps rolling the tree's mods. The Dusk/Gloam/Penumbra/Tenebrous rings get no tree row. Belts and amulets
  from the tree are not modelled.

`tools/refresh/`, `data/patches/`, `shipMods.ts`, `vite.config.ts`.

- **Belts ship as ONE base, and that is the data's answer, not a shortcut** (2026-09-02). All 20 of RePoE's belt bases carry a **byte-identical** craftable pool — 166 mods, the same `mod → tier → ilvl` map across all three tag groups (`belt,default`, `runeforged,belt,default`, `not_for_sale,demigods,belt,default`). They differ only in `drop_level` and in their IMPLICIT, and an implicit is fixed on the base rather than rolled, so no currency this app models can touch it. Twenty picker rows would be twenty identical crafts, four of them literally named "Runemastered Heavy Belt". This is exactly how Amulets and Rings already worked; only the armour slots carry several bases, because there the Str/Dex/Int split genuinely changes the pool.
  **THREE maps had to learn the category, not two.** `refresh.mjs`'s `CATEGORY_CLASS` (→ the `repoeByBase` key), `apply_pools.mjs`'s (→ a poe2db page name), **and `apply_weights.mjs`'s** (→ the same page name, a separate copy). Missing the third is silent in the worst way: the pipeline completes, the base appears, and only the line `bases with NO poe2db page: Belts->undefined` in the middle of the log says every belt weight defaulted. Note the `item_class` in `repoe_base_items.json` is the SINGULAR `Belt`; neither map uses that field, and `repoeByBase` is keyed `Belts`.
  Adding a base does NOT mean editing `data/patches/0.5/base_items.json`. That file is the frozen Java differential anchor, and `refresh.mjs` reads only `id`/`name`/`category` off it — the pools are rebuilt from RePoE every run — so it is a ROSTER. `EXTRA_BASES` in `refresh.mjs` extends the roster with bases Java never had, leaving the anchor untouched. `pickVariant` then chose `[belt,default]` unaided, because `runeforged`, `not_for_sale` and `demigods` were already in `SPECIALIZER`.
  **Jewels are in (2026-11-15); charms stay out.** `apply_jewels.mjs` builds Ruby, Emerald and Sapphire from RePoE's `misc` domain (160 one-tier mods), with `limits` 2 + 2 — traced indirectly: no per-class cap is in the game files, but the emotion-crafted jewel modifiers read "+1 Prefix/Suffix Modifier allowed" (`CraftedJewelAdditional…Allowed`). Every jewel weight is 1 in RePoE and poe2db, so they are ASSUMED equal and the base carries `assumedWeights`, which marks every jewel plan as an estimate. Liquid emotions ("Removes a random modifer and Augments a Rare Basic Jewel with a new guaranteed Crafted modifier", poe2db) are a Perfect Essence by mechanic: `base.emotions` maps modifier → emotion from `data/jewels/emotions.json`, `pricesForBase` prices the move from `emotion:<name>` (poe.ninja Delirium feed), and the MDP pushes it as `perfect-essence` with `via`, never with a Crystallisation omen. Emotions whose modifier is crafted-only ("increased Effect of Suffixes", the Melancholy ones) are not modelled.
  **Potent Liquid Contempt** (2026-11-15) IS modelled, as a new state axis `McState.extra` (0 none; 1 = the prefix "+1 Suffix Modifier allowed"; 2 = the suffix "+1 Prefix Modifier allowed"), appended to the state key only when nonzero so every other craft keeps its exact keys and lattice (`extraSlots` in `enumerateStates`, on only when the sheet prices Contempt for a jewel). Rules, from the maintainer: the mod was removable by Annul/Chaos like any other, which 1.0 ended ("Two crafted mods come fractured", the essences section): it now stays for good, so the wrong one of the two is a dead end; which of the two lands is 50/50 — modelled as 50/50 between the ones whose side has room after the removal. It is played as a `perfect-essence` action on the pseudo-target `Jewels/PotentLiquidContempt`, priced by `pricesForBase`; the replay plays it too (2026-11-16: a random mod goes, then one of the two mods, marked `crafted`, on a side with room). **One crafted modifier at a time** applies to jewels too (the maintainer, 2026-11-15: essences, emotions and Contempt's mod are all crafted): the same axis carries `3 + i` while target position i is on the item as an emotion's crafted mod, an emotion is offered only while the axis is 0, Contempt only while it is 0, and removing that target frees it. Emotion targets are kept out of the permutation classes so the index stays meaningful. Desecration is ON since 2026-11-16 (see below).
  **2026-11-16: all eight jewels, the Cranium, crafted-only mods, Ancient emotions, trade ids.** `apply_jewels.mjs` now builds the four basic jewels (Ruby, Emerald, Sapphire, Diamond) and the four Time-Lost ones from their RePoE bases, reading a spawn list the game's way (the first entry whose tag the base carries decides; a Diamond carries all three colours), with the same assumed equal weight and 2 + 2 cap (the Ancient Contempt adds the same "+1 allowed" mods, so the cap is taken as the same; traced no further). DESECRATION: a Preserved Cranium "Desecrates a Rare Jewel" (poe2db; no Gnawed or Ancient one exists), `desecrationBoneFor('Jewels') === 'cranium'`, the `desecrated`-domain mods as the carved pool at the jewels' assumed weight (nothing measured; the gear's 2,500 is a measurement on gear), each carved mod its own family (RePoE gives them one shared group, which as a family would bar a carved prefix and suffix being different mods; the one-desecrated-mod rule is the flag's job). No boss omen: a jewel is not Jewellery. `pricesForBase` no longer lets a bone with no sheet price (or a grade it lacks) inherit the flat `desecrate` key. CRAFTED-ONLY MODS: an emotion line that matches nothing in the jewel's pool is matched to a `CraftedJewel…` mod (weight 0 everywhere) or to a jewel mod only other jewels roll (Liquid Disgust's Life on Kill on an Emerald, shipped as `Jewels/Emotion_<id>` so the two sources never share an id); they sit in the essence pool as `perfect_essence` and only their emotion places them (never a Perfect Essence of their own). Potent Liquid Ferocity (a prefix AND a suffix line per jewel) adds one of the two, 50/50 between the sides with room after its removal (the maintainer, 2026-11-16), the removal alone when neither has or the pair's family is taken: `ItemBase.pairedEmotions`, `pairOutcomes` in markovActions.ts. The one landed is crafted: the wanted one is the crafted target (3 + i); the other is `extra` -1 (prefix) / -2 (suffix), a removable crafted mod that takes a slot of its side and blocks every emotion until it goes. TIME-LOST WORDING: RePoE holds a radius mod's plain stat; the item reads "Small/Notable Passive Skills in Radius also grant …", taken from the trade site's own wordings (Exiled Exchange 2) where exactly one exists, or from the emotion's poe2db line; the trade ids follow the wording, not the plain stat id. A jewel's trade search names its base and asks for the crafted ids too. STATE: `encodeState` drops the crafted mark when its target is gone or a bone placed it — a bone landing on a target an emotion had crafted left a key outside the lattice ("annul … leads to … not in the lattice").
  Previously: **Charms and Jewels stay out.** Charms exist in the dump (13 bases, one shared pool, 4 prefix + 5 suffix families) and look trivially addable, but they are tagged `utility_flask,flask,default` — flasks — and this model assumes the 3-prefix/3-suffix rare (`perSideCap` is by RARITY, with no category axis). Whether that cap holds for a charm is untraced, so adding them would be asserting a mechanic. Jewels have their own affix model besides.
  **2026-12-27: 18 Time-Lost wordings.** The pinned Exiled Exchange 2 file predates 1.0, so `radiusText` left 18 of 1.0's
  radius modifiers bare and players' pastes of them went unread. `data/jewels/radius_leads.json` (vaal.tools, same ranges)
  says Small or Notable; `apply_radius_leads.mjs` writes the text and
  builds each language's line from the words around a known one. `KEPT_AS` keeps the plan library across it.
  **2027-01-01: a raised jewel was misread.** "54% increased Effect of Prefixes" (Potent Liquid Ferocity) raises every prefix's
  printed number, the fraction dropped: a rolled 18 reads 27, a desecrated 9 + 9 reads 13 + 13. Thirteen fits the rolled
  12-18 and not the bone's 5-10, so the one desecrated prefix was read as two rolled ones and the second cut. A plain copy's
  raise now comes off first (`RaisedBy.sides`, raisedRoll.ts). A Ctrl+Alt+C copy split the same pair with no raise at all
  where the game prints its lines the other way round from our data: one header is now always tried as one modifier. Whether
  that copy prints raised or plain rolls is untraced, so its numbers are read as they stand.
  Text selected on the trade site had it worse, on every base: no marks, so a desecrated pair was never weighed, and a modifier's two
  lines in the other order were read as two. `readSharedLines` now weighs desecrated modifiers there (`unmarked`, one at most) and every
  line a hybrid's half could be. Scanned on every base with every two-line modifier: what is left is two modifiers that print alike.
  **2027-01-01: whose line is it, on a trade listing** (`src/simple/listing.ts`). The game marks "(rune)" and "(implicit)"; text selected on
  the trade site does not, so a Ruby Ring's own "+25% to Fire Resistance" and a rune's "+14%" were read as modifiers: 24% of 10,676
  made-up listings read wrong, against 0.5% of the same items as the game copies them. Three things settle it. The order (runes,
  the base's own lines, modifiers). The base's own text and range. And the site's labels: every modifier has "P1" or "S2" in
  front, so an unlabelled line above the first label that a rolled modifier could say is no modifier. The label also gives the
  side, which Item Rarity needs; its tier only settles what the roll leaves open. On a line two modifiers share, what the site
  prints is untraced (one listing has been seen), so there a label weighs and never forbids. A listing is known by its "Item
  Level:" line, which no list a person writes has; its level, catalyst quality and "Corrupted" were dropped and now count.
  After: about 1% wrong, nearly all an essence's modifier taken for the rolled one in the same words. Left: with no labels, a rune's
  line on a base with no line of its own can't be told from a modifier. On 1,090 real Rares in the game's own format nothing moved.
  **2027-01-01: a listing's rarity** (`listedRarity`, `readAgainst.ts`). The site's text prints none and every listing was read as a Rare, so a Magic
  item to start from was planned as one. Its name says it (`LooseItem.named`): a Magic item has one line with its base inside, a Rare has its own
  name above its base's, and a base's name alone with no modifier under it is a white item. An item that reads as holding more than a Magic one can
  stays a Rare: two names copied onto one line, or an unlabelled rune's line taken for a modifier (6% of 1,027 made-up
  Magic listings with no labels).
  **2027-01-01: a line that fits two modifiers is said to** (`TwoWays`, `pasteItem.ts`; drawn by `TwoWaysNote.tsx`). `readSharedLines` also returns the
  next likeliest set of modifiers, and the page tells the player where it is at least a fifth as likely (`WORTH_SAYING`): of 1,082 real Rares 16
  had one, all three misread among them; at a twentieth 75 had, and no more were misread. On the page 13 of 1,090 items show the note.
  Item Rarity, a prefix and a suffix in the same words, is asked about only where both sides have room (none of the 1,090).

- **A row answers to its base-type TWINS' names** (2026-09-10, `tools/refresh/twins.mjs`). Each row is
  built from RePoE's PLAIN variant, but most bases sit in variants that add only a `SPECIALIZER` tag —
  the Ezomyte/Maraketh/Vaal/Karui base-type families and `runeforged` — and their names were never read:
  **1,019 released names against the 529 shipped**, campaign bases (Leather Vest, Crude Bow) and the
  Karui endgame set among them. So a paste or a streamer's item on any of them was "not a base in the
  0.5.0 data" while sitting in the dump. A variant is folded only if its tags minus `SPECIALIZER` ARE the
  row's tags, in order, AND `poolKey` matches — the same prefix and suffix groups with the same tier ids;
  a tag-twin rolling another pool is warned and left unread. Measured: all 332 tag-twins pool-identical,
  no name on two rows, and only `bases` moved — rows, `mods.json`, every pool and weight byte-identical,
  plus one caption (Wands gained "Runemastered Runic Fork"). A name must also be `release_state:
  released`, which kept out Golden Hoop and Golden Obi and dropped none of the 529. **Left unread on
  purpose** (TODO 19): tri-attribute armour (Grand Regalia, Sacrificial Regalia, Grasping Mail, Garment,
  Grand Cuisses/Manchettes/Visage) has NO row and no cached poe2db page, so a row now would ship
  defaulted weights; the Trarthan Cannon rolls its own pool (`cannon`: grenade suffixes, no Additional
  Ammo); Fists of Stone is an Ascendancy base matching only through a doubled `gloves` tag, and whether
  it crafts like ordinary gloves is untraced; the Str/Dex Venerable Defender is Unique-only and the
  Golden bases are Demigod. **Three tests had pinned the bug with a false reason**: "Obliterator Bow" was
  the suite's example of "a base from a later patch" — a Karui bow, in the data all along.

- **PRECURSOR TABLETS ARE ITEMS, NOT A SPECIAL CASE** (2026-09-21). Ritual, Overseer and Temple are
  three bases in category `TABLET_CATEGORY` (engine `types.ts`), built by `tools/refresh/apply_tablets.mjs`
  (run by `run.sh`, idempotent) with `limits {2, 2, crafted 0}` and one-tier, level-1 mods — so Greater
  and Perfect orbs simply never apply, and no solver branches on "tablet". Two things differ, each in one
  place: **no bone desecrates a tablet** (`NO_BONE` in `desecrationBoneFor`; `pricesForBase` then strips
  the sheet's flat `desecrate` fallback too — before that, 5 of 7 tablet crafts routed through a bogus
  Desecration at a third of the cost), and **the gear tabs never list one** (`listBases`; a pasted tablet
  is refused with a pointer). **Weights are Morce Faster's** (`data/tablets/morce-faster.json`: his counts,
  and per mod the weight and its basis) — his ladder everywhere except of Undertaking, the one mod his
  own three sheets reject at 99% (25 → 41). Credit him by name wherever the odds are shown. **The watch
  list is the maintainer's** (`data/tablets/valuable.json`): four tiers of sets priced on the trade site, each
  entry naming the tablets it was priced for and, where the roll matters, the value (`min`/`max`, which
  the replay rolls uniformly — see `WatchMod`). Every id sits beside what it `reads`
  in game, because the internal ids mislead (`RitualMagicMonsters` reads "chance to be Rare").
  `tablets.test.ts` holds each id to its text; match new lines by TEXT, never by id. **A tablet is solved
  FULL** (the maintainer's call, 2026-09-23: always run with four modifiers): `spare` = every slot not picked, plus
  `fillOnFinish`, which charges one Exalt per slot still empty as the cost of finishing (goal V = that,
  in every solve path and the replay). The first plain tablet is added to the shown total once.

- The shipped `0.5.0` data is cross-checked exact vs Craft of Exile (Wands/Amulets/Rings/Body Armour/Quivers); re-validate with the `scripts/coe-*` harness when 1.0 lands. `data/patches/<patch>/` versioning is what makes a re-refresh safe.

- `0.5` (Java-extracted) and `0.5.0` (poe2db) use DIFFERENT mod-id schemes (`MAXIMUM_MANA` vs `IncreasedMana`); the app + facade tests are id-agnostic (they list from the loaded data), but hardcoded ids in a test must match whichever patch that test loads.

- Java-retirement doc debt was audited 2026-08-21 — `docs/{API_EXAMPLES,DEVELOPMENT,CONTRIBUTING,ABOUT,data-layer}.md` all lead with the "backend retired, pure client-side TS" note, and the remaining Java mentions (the frozen `__fixtures__` anchor, the `0.5` snapshot, past-tense history in ABOUT) are deliberate and accurate. Don't "fix" those. The audit predated the Electron removal; `DOWNLOAD.md` was rewritten separately on 2026-08-23 and now says there is nothing to download.

- **The repo's copy of the patch data and the browser's copy are two different jobs** (2026-09-02).
  On disk `data/patches/<patch>/*.json` is the RECORD: pretty-printed so a refresh diffs readably,
  and complete down to `group`/`field`/`categories`/`tiers[].stats`, which **no code reads**. Over
  the wire it is a download, where all of that is cost. `shipMods.ts` projects a parsed `mods.json`
  onto exactly the fields `Mod`/`Tier` declare and minifies it; `shipPatchData` (vite.config.ts)
  applies that to the emitted asset and minifies the other two. Measured at the live site's own
  compression (**brotli q3 / lgwin 19**, which reproduces poe2htc.com's byte counts exactly — not the
  q11 default, which flatters every option ~3x): mods 137,701 → 65,013 wire bytes, `JSON.parse`
  6.15 ms → 3.32 ms, patch data total −46.3%, first load −26.6%.
  **The type is what makes it safe, not the plugin.** `Mod` used to say it "mirrors the JSON exactly"
  while declaring four fields nothing read; now it declares only what the app reads, so a stripped
  field is a compile error in dev as well as in a build. `shipModsFile` is typed `ModsFile ->
  ModsFile` **with `: Mod` / `: Tier` annotations on its two `.map` callbacks** — contextual typing
  through `.map` alone does NOT run excess-property checking, so without them only a MISSING field
  was caught and an added one shipped silently. Both directions are mutation-verified.
  **TODO 13 asked for a solver/display SPLIT and it was the wrong shape twice over.** `tiers[].ranges`
  is read by `valueRatio` (alternatives.ts) and `text` by `engineMap`, which runs INSIDE the worker —
  so the "fields the Worker never reads" were read by it. And two files cost 74,015 wire bytes against
  one file's 65,013, because splitting duplicates the id column and gives brotli two smaller corpora.
  Don't re-propose it. `tiers[].stats` stays in the FILE as the named route to cross-family similarity.

- **Rollup fixes an asset's content hash BEFORE `generateBundle`, so rewriting content there ships new
  bytes at the old URL.** The first working strip emitted 988 kB as `mods-BfEpI_vg.json` — byte-for-byte
  the name the live site serves the 3.1 MB file under. Harmless that day; a silent correctness bug the
  day someone adds a field to `Mod` and the projection without the DATA changing, because
  `immutable, max-age=31536000` then pins every returning browser to an asset missing it. `assetFileNames`
  is therefore a FUNCTION that hashes the bytes the build will write, sharing one `shippedJson` helper
  with the rewrite so a name can never describe bytes nobody emitted. Both output configs (main build
  and worker build) must pass the same function, or the two stop resolving to one file and the data
  ships twice. Mutation-checked: dropping `tags` from the projection moves `mods-z68ZDNnb` → `mods-FDp1al5J`.

- **A stat the game files store finer than the game prints is converted at refresh** (2026-09-23,
  `tools/refresh/displayUnits.mjs`): `_per_minute` ÷ 60 to one decimal, `_permyriad` ÷ 100 to two — the
  suffixes the game's own translation files convert. `refresh.mjs`, `apply_tablets.mjs` and
  `apply_runes.mjs` pass every RePoE range through `shownRange`; poe2db's (Essence, Desecrated) are printed
  already. So `mods.json` holds PRINTED units — never divide again downstream. Read raw, a T1 body armour
  showed "1986–2160 Life Regeneration per second" where the game says 33.1–36, and its trade search found
  nothing.

## Reading real items: pastes, profiles, streamer gear

- **The scan of 2026-12-30** (`pasteScan.test.ts` has one item per fault). 1,090 real Rares from poe.ninja's gear, printed as the
  game prints them and read back against their modifier ids, and random items of every base in both copy formats and nine
  languages. Of the real ones 651 read right before and 1,004 after; most of what is left is two readings that both print the
  numbers, or a fault of the id reader. What it showed:
  - A plain copy prints lines in the game's own order, so a two-line modifier's lines often stand apart, and one of them can hold
    another modifier's number too. `sharedLines.ts` weighs every set of modifiers that adds up to those lines, by tier weight and
    the odds of that sum. Item Rarity is a prefix and a suffix in one line (`sumOfTwo`).
  - Real items below item level 72 hold modifiers above their level (essences, bones, fractured ones). `TierFit.beyond` reads them:
    weaker than a tier the level allows, stronger than a Sanctified roll.
  - An Alloy's "increased Explicit Resistance Modifier magnitudes" is in every resistance the item prints, the fraction dropped.
  - An Essence of Enhancement's text lists all three defences; the item prints its own (`ownWords`).
  - One sentence the game breaks over two lines ("…inflicts Corrupted Blood on / Hit equal to 24% of Damage Dealt") is one line on this site's
    cards and in the simulator's copy (`unwrapped`), so `wordings` (resolveMods.ts) takes it both ways. Broken only until 2026-12-31: joining the
    cards' line the day before had the planner lose the modifier of every item opened from the simulator. Found by clicking random items in the
    simulator and reading them back.
  - Lines only a crafted or a desecrated modifier prints together, with no "(crafted)" or "(desecrated)" on them, are two rolled ones (`unmarkedRolled`).
  - Left: two modifiers of the same words and numbers can't be told apart, and an item with the same added damage twice
    (probably a rune turned one) has no place in our items.

- **A copied item's header always settles the side** (prefix or suffix) of its mods, in every language; its tier name is only known in
  English (2026-12-29: a German ring's Rarity suffix was read as the prefix).

- **Catalyst quality is in the numbers a ring or amulet prints** (2026-12-27, `raisedRoll.ts`). poe.ninja serves both the
  printed line and the roll: 98 Life at 20% prints "+117", 36% Fire Resistance prints "+43%" (the fraction is dropped).
  The reader matched the printed number to a tier, so on 119 real items with quality 68 modifiers of 705 took a wrong
  tier; with the quality taken off, 3 do, each from ranges that overlap or a guess of the quality in the check. A number
  no whole roll can print (119 at 20%) and one that only fits as printed are read as printed. Our desecrated and essence
  modifiers often lack the game's type tags, so for those both readings' tiers stay possible. A Ctrl+Alt+C copy names its
  tier in the header and is left alone. Not checked: the game's own Ctrl+C of such an item. Still open: the gear reader
  (`profileItems.ts`) reads desecrated lines from the printed text and doesn't take the quality off.

- **An Essence of the Infinite's mod prints one attribute, not the essence's list of three** (2026-12-21). RePoE words all
  42 of them (`Essence_Strength`, `PerfectEssence_PercentageDexterity`...) "Strength, Dexterity or Intelligence", while
  the item prints "+26 to Strength". So the amulet's "8% increased Strength" matched nothing and its suffix was planned
  as free, and an advanced copy's essence header found no mod to name and fell to the rolled Strength. `matcher`
  (resolveMods.ts) reads such a mod under its own attribute, taken from its family, as well as the shared words. The
  shipped text is left as it is: changing it moves the server's data version, which drops every kept plan. Since 2026-12-31
  the page names each for its attribute as it reads the file (`namedForItsAttribute`, indexPatch.ts): with the attribute
  random, a wrong one stood on the step cards under the wanted one's own words. On armour it then prints like the rolled
  attribute, so the two are asked for as one ("rolled or from an essence", essenceTwins.ts).

- **Two one-tier mods that print alike are told apart by the roll** (2026-11-16). `tiersFitting` keeps a
  lone tier whatever the roll, so a ring's carved Exposure Effect (10-15%) and the Altered Collarbone's
  (25-35%) both "fit" every value. `one` (resolveMods.ts) keeps, between such candidates, the ones whose
  range holds the roll by `fitsTier` — a fixed-text line (a Perfect Essence's "30% increased Movement
  Speed") is no evidence and holds. With none or all holding it, nothing changes.

- **CRAFTED TIERS CARRY THE GAME'S OWN MODIFIER IDS, as `tiers[].codes`** — a FILE field like
  `tiers[].stats`, stripped from the browser asset by `shipMods.ts` and read only by the periodic gear
  job. Written by `tools/refresh/apply_codes.mjs`, which **must run after `apply_pools.mjs`** (that
  rebuilds the essence pools and would leave the codes pointing at nothing); `run.sh` does. Read back
  by `codeIndex` (profileItems.ts). It exists because **no essence, perfect-essence or alloy mod
  carries `tiers[].stats`**, so `resolveByStats` cannot resolve a crafted line at all. Ambiguous joins
  are left unmatched rather than guessed — see docs/validation.md (2026-09-16).

- **A hybrid's summed line IS decidable, and is read as two mods** (2026-11-18). Different from the
  same-family case below: a bow with the hybrid `#% increased Physical Damage` / `+# to Accuracy` and the
  plain `#% increased Physical Damage` prints `254%` / `+177`, and the hybrid's second line pins its tier
  (Dictator's, 75–79), which leaves 175–179 for the plain mod. `summed` (resolveMods.ts) tries this only
  when the hybrid's own tiers cannot explain the window (it would otherwise read Sanctified or fit no
  tier): every hybrid tier × per line nothing-or-one same-text single mod of another family, keeping
  the readings with the fewest partners, and claiming nothing when those disagree on which line holds
  the extra. Result: `ResolvedLine.alongside`; `pasteItem` emits it as its own row (`sharesLine`).
  A window every line of which is one plain mod's own roll is those plain mods (2026-12-30): `39% increased
  Spirit` / `+65 to maximum Mana` is two prefixes, not a hybrid with a partner on both lines, three low ones.
  A sum the hybrid alone also explains is left as the hybrid: the text cannot tell, and the simpler
  reading needs one fewer prefix. The shipped-data sweep in resolveMods.test.ts reads every
  hybrid + plain pair back at both ends of every tier pair (206 of 15,618 sums are such ties).

- **A mod takes several lines only where it can print their numbers** (2026-12-30). An Alloy's two-line mod has one tier, and
  `tiersFitting` lets a one-tier mod fit any roll, so a spear's `+175 to Accuracy Rating` / `22% increased Critical Hit Chance`
  was read as the Celestial Alloy's one mod (327 to 427, 5 to 8), and `+91 to maximum Mana` / `+2 to Level of all Spell Skills`
  as its caster one, which always gives +1. `couldPrint` (tierFit.ts) checks the ranges and the numbers the text writes out; where
  it says no and shorter mods each roll their own lines, `resolveMods` reads those. A Sanctified item's ranges are stretched
  to 78–122% first. Numbers both readings explain stay the Alloy's, marked `canSplit`. Found by reading back 17,754
  random items: 42 without a summed line were grouped wrongly, 3 of 13,168 after, all three with numbers both readings explain.

- **Lines marked differently are two modifiers** (2026-12-28). A plain copy marks each line `(fractured)`, `(desecrated)`,
  `(crafted)`; a fractured `72% increased Physical Damage` above a plain `+152 to Accuracy Rating` was still read as the
  hybrid, and the hybrid took the mark, so the plan locked a modifier the item doesn't have. `resolveMods` now gets each line's
  mark (`marks`) and joins two different ones only where some line is no modifier's own roll. That one modifier's lines all
  carry its mark is read off a player's bow, where both lines of one rune end in `(rune)`; no copy of a fractured hybrid
  has been seen. Found by rolling 6,000 random items and reading their text back.

- **A Ctrl+Alt+C copy's "Crafted" was never read, nor a fractured mod's in a plain one** (2026-12-30, a player's dagger with a `{ Fractured
  Crafted Suffix Modifier "of Infamy" }`). The header names the ROLLED tier, so the mod resolved to the rolled one and the plan put an
  Essence of the Abyss's Mark on top. `resolveMods` gets `crafted` per line, apart from `marks`, and a line may end in two marks. That a
  fractured crafted mod still fills the item's one crafted place is read off the game's own label, which goes on calling it crafted; it
  is no in-game test of the refusal. As it never comes off, no Essence's copy of another mod is asked for (`craftedLocked`,
  craftedSlot.ts, `heldOnly`): asked "rolled, or the Essence's", the solver refused the whole order. Part 2 of a split also held the
  locked copy AND the rolled mod it stands for. This dagger also shows that a Fracturing Orb can lock an Essence's mod.

- **A Sanctified item is read through its scaling** (2026-11-19). Every roll is scaled to 78–122%, so
  the roll stops being evidence of its tier. Advanced paste: the header's side and tier name settle the
  mod and tier (`statedReading`), and no line is a sum (`sums: false`). Plain paste: every tier whose
  range, scaled and with half a printed unit of rounding, holds the roll is offered, and only candidates
  with real ranges count as evidence (`scaledReading`). A hybrid is split into a sum only when no
  scaled tier explains it. Swept on every tier of every mod on every base at 78/90/110/122%: misses
  went from 2,360 to 704 (advanced) and from 48,076 to 682 (plain). The rest are tablet mods, one
  desecrated twin pair and one jewel text gap. Summed hybrid + plain lines on a plain Sanctified paste
  stay a question in about one in ten cases, because a scaled hybrid alone explains the same numbers.

- **A value-worded stat matches its plural** (2026-11-18). RePoE's text is the value-1 string (`Loads
  an additional bolt`); the best tier prints `Loads 2 additional bolts`, and `Grenade Skills Fire 2
  additional Projectiles` likewise (stat_descriptions' `min: 2` strings). `matcher` widens only a
  number-free template whose tiers roll different values, and reads the singular as 1.

- **A counted noun reads in either number** (2026-12-04). The grenade crossbow stores `+# Cooldown Use`
  (its best tier prints `+2 Cooldown Uses`) and the desecrated twin `+1 Cooldown Uses` (the game prints
  `+1 Cooldown Use`, seen on a real crossbow's poe.ninja profile). Strictly matched, a T1 normal roll was
  read as the desecrated mod and the real desecrated line was unreadable. `compile` now lets each word
  after a number take or drop a final `s`; measured over every base's pools, that adds a second match only
  for those twins and a tablet's `1 additional Azmeri Spirit` / `# additional Azmeri Spirits`.

- **A weapon's `+#% to Critical Hit Chance` is stored in hundredths** (`local_critical_strike_chance`,
  translation `divide_by_one_hundred`, no unit suffix in the id). Read raw, "+5%" fit no tier of
  441–500. `displayUnits.mjs` now divides it; the shipped mods.json was migrated in place (48 tiers).

- **The home page asks no questions, so it goes ahead on `PasteRow.assumed`** (2026-11-18): the first
  candidate mod at the worst tier the roll allows (a target read off the line asks for the best). It
  used to drop such lines from the held item, so `Adds 26 to 44 Physical Damage` (Tempered or Flaring)
  vanished and the plan saw a free prefix. The card says "tier unclear: read as the lowest it can be".

- **TWO MODIFIERS CAN PRINT AS ONE LINE, and no reader of the text can undo it.** The game SUMS
  same-stat modifiers on screen: a staff carrying 71% and 62% `Gain as Extra Fire` displays a single
  `133%`. That is the reverse of the hybrid case `resolveMods` handles (one modifier printing as two
  lines) and it is not recoverable from text at all. It is reachable because a **Passion of Aldur**
  converts one modifier's element onto another's, so an item can carry two mods this data calls one
  — in ONE FAMILY, which `ItemState` cannot represent, since family exclusion is an invariant the
  whole engine rests on. Neither the transform nor Sanctification is modelled as a mechanic and
  neither should be: three untraced mechanics stacked, against a planner whose every probability
  assumes one mod per family.
  **`statLookup.ts` is the answer for any source that serves structure rather than prose.** A profile
  API gives each modifier its own entry with the game's stat identifiers and rolled values, so the two
  fire mods arrive as two entries and never merged. Measured on a real character: 43 of 52 modifiers
  resolved to id + tier against 41 through the text path, with the family clash NAMED
  (`familyConflicts`) rather than one of them silently dropped. A mod's stat SET identifies it
  uniquely within a base except in 8 cases over 52 bases — all the `ItemFoundRarity` prefix/suffix
  pair, which the source's own id then settles as a TIE-BREAKER ONLY (the two id schemes disagree 24
  times in 43, `FireResist7` against our `FireResistance`, so it is never a key).
  **One tier check, two sign conventions** (2026-09-10). A "reduced" mod stores its range NEGATIVE
  (`[-35,-35]` for `#% reduced Attribute Requirements`); pasted text prints the MAGNITUDE, and a profile
  API sends the SIGNED stat (`-35`). `within` (`tierFit.ts`) flipped a negative range's sign
  unconditionally — right for text, wrong for stats — so the stat path found the mod and then no tier,
  and none of the 52 shipped "reduced" mods (Attribute Requirements on 38 bases, Bleed and Poison
  duration on you on 6 each, the two belt charge mods) could be placed from a profile, while pasting the
  same item read them fine. It compares magnitudes now, as `aboveEveryTier` always did; a positive range
  still compares raw. The fubgun fixture holds no "reduced" line, which is why the suite never saw it.
  **Two modifiers roll BOTH signs, and a magnitude loses which** (2026-12-23). Katla's Gloom's gloves suffix is stored
  "Leech Life #% faster" with 15 to 25 on one tier and -25 to -15 on the other; the game prints the second "slower"
  (Exiled Exchange 2's wording of `base_life_leech_rate_+%`). Both tiers were drawn "15–25% faster", tier 1 being the
  slower one, and a pasted "slower" was unread. Eldra's Bloodforged helmet suffix rolls -30 to 50 in one range and was
  drawn "30–50%". `signWords.ts` finds such a modifier from its ranges, words each tier (`EngineTier.text`) and reads each
  wording with its sign; every other modifier keeps the magnitude rule. Left: a trade search for the slower tier asks
  for the line without a number (a minimum can't say "slower"), so it lists faster ones too.
  **Anything the browser runs is tested on `loadShippedPatch`** (2026-09-10). The app downloads the mods
  file PROJECTED by `shipMods.ts` — no `tiers[].stats` — while `loadPatch` reads the full record, so a
  browser module leaning on a stripped field passes every test and does nothing for a player.
  `runeConvert.ts` did exactly that: it found the Aldur siblings through `statsOf`, a job-only helper, so
  in the app the streamer tab sent fubgun's staff to the Lab as 5 modifiers and `RuneHint` never showed.
  It now reads the element off the NORMAL pool's text, pinned equal to the stat-id answer on all 52 bases
  — a text match over every pool would also take carved and Perfect Essence "gain as extra" lines, which
  have text and no stats, so the stat version never saw them. `statsOf`/`statLookup` stay job-only; the
  rune, streamer-tab and RuneHint suites load `loadShippedPatch`.
  **A streamer goal is a TARGET LIST with slots, not an item** (2026-09-10). `GearReading.goal` is a
  `CraftGoal` (`baseId`, `level`, `targets`), because the rune route's converted copy may be ANY sibling:
  `runeRoute` returns `slots` (`[[Fire], [Cold, Lightning]]`) and the goal carries them as one target slot,
  so the MDP solves "Cold or Lightning" directly (`slots.ts`) instead of throwing away every roll that
  lands the other. A candidate joins the slot only if `place()` still holds with it standing there — no
  shipped base exercises that, a built test does. `runeOpportunity`/`RuneHint` count POSITIONS, one per
  slot: counting candidates printed "3× fire" for Fire beside "Cold or Lightning", an item that cannot exist.
  **`profileItems.ts` is the whole read, and `tools/streamers/fetch.mjs` the job around it**
  (`npm run update-streamers`, config in `tools/streamers/profiles.json`, output
  `data/streamers/<patch>.json`). Measured on a real character: **9 items, 52 of 54 modifiers placed**,
  the Unique skipped with a reason, the two it cannot place NAMED. The output is the ANSWER — base
  ids, mod ids, tier numbers — a few hundred bytes an item against the 400 kB payload it came from,
  so nothing about `stats` has to ship. `__fixtures__/profile-fubgun.json` is that character, trimmed
  to the fields the resolver reads; every hard case in it is real rather than invented.
  **DESECRATED modifiers are read from TEXT, not stats**, and the data says why: **0 of 693 desecrated
  mods carry `tiers[].stats` against 951 of 951 normal ones** — the stat vocabulary is RePoE's and
  that pool is not. Pairing the structured entries to the printed lines by POSITION was tried and does
  not work (5 of 30 category arrays disagree in length on one character, because the game sums
  same-stat modifiers and splits hybrids), so each category uses the route that can answer it and
  nothing is matched by index. Worth 50 → 52 modifiers.
  **THREE routes out of the gear tab, because they are three different questions** (2026-09-09):
  `craftFromScratch` sends the modifiers to the Lab as targets on a white base of the same kind;
  `useAsTarget` makes them the Item tab's target and leaves your own item alone (the "I already have
  two of these six" case); `importToItem` says you own it. All in `src/lib/importItem.ts`, and each
  button names the tab it lands on — three arrows and no destinations is how a player loses a craft.
  **One rule decides what survives a route: a modifier list belongs to the BASE it was chosen on.**
  Held mods and targets are both `<base>/<mod>` ids, meaningless elsewhere and unshowable by the
  picker. So `useAsTarget` keeps your item on the same base and clears it on a different one, and
  `importToItem` keeps a target on the same base — it used to clear one unconditionally, which
  silently undid "aim at this item, then paste mine", the exact order that flow is used in. A
  fractured flag is dropped on the way to a target list: there it would claim the base you buy
  already carries it.
  **It is its own TAB, not a panel on the Item tab** (2026-09-09). Browsing gear is not crafting, and
  a third collapsible stacked above the Item tab's pickers was clutter on the densest view in the app.
  Picking an item there calls `importToItem` (`src/lib/importToItem.ts`), which writes the item and
  switches to `I have an item` — one crafting surface, not two that have to agree. `Mode` gained
  `'gear'` and the share link a `g`; an OLDER deployed client decoding it falls through to `plan`, so
  no FORMAT bump (the `bc` trade), and `modeOf` treats `m` as the untrusted leaf it is.
  **BOTH tabs used to clear themselves from an effect watching `baseId`, and it silently emptied
  every import AND every share link naming another base.** `useOnChange(baseId, …)` cannot tell a base PICK from an import that brings its own
  modifiers, so pasting anything that was not a Wand — the tab's default — arrived with the base and
  level set and every modifier stripped. The fix is `changeBase`, a handler on the picker: the clear
  happens where the user changes a base, so intent is known rather than inferred from a value both
  paths move. The Lab had the identical bug and it was WORSE there: `decodeWorkspace` writes a base
  and its targets together, so **any share link on a base other than the one on screen arrived with
  every target stripped**. The e2e suite missed it twice over — test 4 never left the default base,
  and its "fresh" page was `context.newPage()`, which shares the origin's `localStorage`, so it was
  restoring the very workspace the link was supposed to carry and would have passed with the link
  doing nothing. Test 4 now opens a real second CONTEXT and 4b covers a non-default base.
  `useOnChange` survives with no callers and a comment saying why: the hook is right, but reach for
  it only when the value has ONE cause. Note what did NOT fix any of this: making the write atomic. The effect fires on the new value
  however few writes produced it, and `importToItem.test.ts` says so in a comment beside the test that
  proves the single write is real (counted through `localStorage`, because React batches the renders
  and a render-counting version of that test passed against the five-setter code it claimed to rule
  out). `ItemActions.test.tsx` pins the regression with a stubbed paste box calling the REAL helper.
  **The Item tab has a Reset now**, on the same contract as the Lab's: it keeps the base and item
  level and clears the modifiers, the target and any result. The Lab has had one since it shipped;
  here the only way to start over was to remove six modifiers one at a time.
  **A GEAR READING HAS TWO ITEMS, AND CONFLATING THEM QUOTED A CRAFT FOR AN ITEM NOBODY OWNS**
  (2026-09-09, caught by the user). `GearReading.item` is what the planner can HOLD; `GearReading.goal`
  is what to AIM AT, and on the Aldur staff those differ. The staff carries two `Gain as Extra Fire` —
  one family twice, which no currency can roll — so `item` has five modifiers. But the item is not
  impossible: it was made by rolling fire AND cold (different families, legal together) and socketing
  a Passion of Aldur. `readGear` now asks `runeRoute` and SUBSTITUTES the sibling in `goal` rather than
  dropping it, so the two craft routes plan six targets and the panel names the rune that finishes
  them. Measured: the five-target craft is **6,615 ex** and the real six-target one **19,415 ex + 12.13
  for the rune — 2.9x dearer**, so the old answer flattered the craft as well as misdescribing it.
  **Both at ANY tier** — the measuring script (`scripts/policy-vs-mc.mts`) passes bare mod ids. At the
  streamer's real tiers, which is what the tab sends, the six-target craft is **1,981,936 ex** with the
  Cold-or-Lightning slot (1,997,322 naming Cold): 100x the any-tier figure. Say which one you quote.
  `I own this one` still loads the five, because that IS the limit on what can be held.
  The pairing rule (each substituted sibling takes the tier of the copy it replaces) is invisible on
  the shipped fixture — both fire copies are T1 — so its test builds an item with two tiers instead.
  **The panel is `StreamerGear.tsx`, and its whole job is naming what it left off.** `readGear`
  (`src/lib/streamerGear.ts`) turns one gear entry into the Item tab's shape and returns a SENTENCE per
  modifier that did not make it — a mod id this app no longer has (the two files refreshed apart), a
  second modifier of one exclusion family, a fourth of one side, or a line the job could not read at
  all. All of them print. An empty list is the claim that the import is exact, and nothing else in the
  panel is allowed to make it. The family case is the Aldur staff and it is not hypothetical: that item
  is in the shipped file, so the panel loads 5 of its 6 modifiers and says which family and why.
  Both import routes hand back one `ImportedItem` through one callback, so the tab cannot treat "the
  item I hold" and "the item a streamer holds" as different kinds of thing.
  The gear file is fetched BY URL when the tab is first shown, never imported as a value — it ships as its own
  content-hashed asset (`dist/static/json/<patch>-<hash>.json`) and a player who never opens the panel
  never downloads it. `streamerGear.test.ts` runs against the shipped gear file and the shipped patch
  data TOGETHER, which is where drift between two independently-scheduled refreshes has to surface; a
  synthetic fixture would pass forever while the app quietly stopped recognising the gear.
  **FIVE streamers as of 2026-09-10** — fubgun, Zizaran, Steelmage, XTheFarmerX, SpicySushi
  (`tools/streamers/profiles.json`). A slug is the account name plus its `#` number and it is
  CASE-SENSITIVE: `Zizaran-6796` works, `zizaran-6796` 404s, while fubgun's is lowercase because his
  account is. Copy slugs from a poe.ninja build URL — the official site 403s scripts and poe.ninja's
  builds HTML carries no account data. XTheFarmerX's account is `xthefarmerx-5994`; SpicySushi's is
  `TwitchTVSpicysushi-7614`, NOT `FoosballGG-7971`, a different account with a character named after him.
  **The new characters exposed a PIPELINE gap, first misread here as a data gap.** 11 Rares across four
  of them sat on bases no row named — Sekhema Sandals, Ancestral Tiara, Daggerfoot Shoes, Secured Wraps,
  Sirenscale Gloves, Akoyan Spear, Skullcrusher Quarterstaff, and Runeforged forms. This note said they
  were missing from the 2026-07-04 RePoE cache too; **every one is in it**, once, in
  `repoe_base_items.json`. A name search of `repoe_mods_by_base.json` finds NO base at all — it lists
  bases by metadata path — so it proves nothing. Fixed the same day by reading base-type twins (Data pipeline
  and what ships), and all 11 resolve. The tab still NAMES any item it cannot read: the job persists `skipped` (Rares and Uniques only — socketed runes in `Chakra` slots
  and Incursion limbs carry no such rarity and would be noise) and `StreamerGear` lists them under
  "Not shown". Before that, Steelmage displayed 4 items and silently omitted 6, which broke the tab's
  one promise for the one kind of omission it had never been asked to name: whole items.
  **The tab is labelled BETA**, in the tab bar and in a note whose every clause is a current limitation.
  Delete a clause when it stops being true, rather than leaving a caveat that no longer applies.
  **Its tests are split the `loadFrozenPrices()` way.** Tests that name a specific real case (the Aldur
  staff, Kraken Crest) read `src/lib/__fixtures__/streamers-2026-09-09.json`; the shipped file, which the
  job rewrites every run, carries only checks that hold for ANY gear, run over EVERY character.
  **`npm run update-streamers` is `npx tsx …`.** It was bare `tsx`, which is not a dependency, so the
  script never ran from npm at all — the same convention `og` already uses.
  **poe.ninja's profile endpoints**: `/poe2/api/profile/characters/<slug>/<anything>` is the character
  list — that second segment is REQUIRED AND IGNORED (the slug alone 404s; `0`, the real account id
  and `999999` all return the same 36,953 bytes) — and
  `/poe2/api/profile/characters/<slug>/<leagueUrl>/<char>/model/600` is one character with its items.
  **It needs the FULL mods file and cannot run in the browser.** `tiers[].stats` is stripped by
  `shipMods.ts`, so a browser-built `PatchData` carries none and `statIndex` comes back empty. That
  suits the job it exists for — reading profiles in a periodic task, as prices are refreshed, which
  also keeps requests off user machines — and it is why wiring it into a browser path would first
  mean shipping `stats`, which was measured and deliberately declined.

- **SANCTIFICATION raises a modifier above what any of its tiers can roll** — user ruling 2026-09-09,
  and NOT derivable from the shipped data, which records only what is rollable. So a value over the
  top tier's maximum is not a stale patch and not bad data: it is a mod that was already at its best
  and then pushed further. `aboveEveryTier` (`resolveMods.ts`) reads one as the BEST tier and sets
  `sanctified`, because "at least T1" is the truthful reading and leaving it unresolved reports a
  player's finest item as unreadable. Measured on fubgun's live gear: **7 of 52 modifier lines**, and
  handling it took that character from 34 to 41 lines resolved to id + tier.
  **The claim is only made when the roll is above the best tier's max and below NOTHING**, compared
  by MAGNITUDE so a "reduced" mod (stored negative, printed positive) is judged the same way. A value
  under a range's bottom is evidence of a MISREAD, not of the mechanic — two of the nine over-range
  lines on that character were a hybrid grouping taken wrongly, and labelling those Sanctified would
  have buried the bug under a plausible name.
  **"The best tier" means the best the item's level can roll** (2026-12-03). `aboveEveryTier` alone
  ignored the level that `tiersFitting` and `sanctifiedTier` both honour, so a roll over the top of an
  item level 60 was read as a tier that needs level 78, one the item can never hold, and a mod whose
  every tier is above the item's level was still read as its best. Both now read off the rollable tiers.
  **A reading that needs no extra mechanic beats one that does.** Folding Sanctification into "which
  tiers fit" made every over-range candidate viable again — any mod is possible if it may have been
  Sanctified — and `19% increased Rarity of Items found`, which the prefix rolls plainly and the
  suffix could only reach Sanctified, went from settled to ambiguous. `resolveMods` therefore narrows
  in three rungs: candidates whose ORDINARY tiers produce the roll, then candidates that need
  Sanctification, then everything. That is what keeps the roll useful as evidence.
  **A single-tier mod can never be detected as Sanctified**, because `tiersFitting` returns the only
  tier without checking ranges at all. Harmless for the tier (there is just the one) and it costs only
  the label — but it also means a test written against a single-tier mod exercises none of this, which
  is how two of these tests were vacuous until mutation testing said so.
- **poe.ninja characters at scale (2026-12-18, 240 top characters, the popular-items pipeline).** 561 of
  ~10,300 mod lines were unread; reader fixes took that to 250, and 188 of those are league-only
  (Conquerors fractured mods, reforged mods), which no orb makes. (1) A roll two overlapping tiers fit
  ("Adds 7 to 14 Physical Damage" = Annealed or Razor-sharp) takes the tier the source id's trailing
  number names, only among the fitting ones (`tierByNumber`; the number agreed 6,361 / 6,509 where one
  tier fits). (2) A fractured line the stats can't read falls back to the game id: a fractured Essence of
  the Breach arrives as `EssenceBreach`. Only as a fallback, because `ChaosResist1` has an essence twin.
  (3) A Genesis Tree ring has no mark of the tree, so when the plain row leaves lines unread the tree
  rows sharing the base name are tried and the one reading most wins. (4) A desecrated line the text
  leaves open is settled by poe.ninja's structured `{ id, stats }` entries, never paired by position.
  (5) A "Can roll …" rune's mods (Kolr's Hunt, Katla's Gloom) come filed under desecrated; a line the
  text can't read is read again against the rune pools alone. (6) A desecrated mod on an item below
  level 65: every desecrated mod in the data (and on poe2db) asks for 65, a Gnawed bone only works up to
  64, yet 5 real items below 65 hold one (an ilvl 52 ring with Amanamu's Fire and Chaos Resistances, the
  fixture's ilvl 64 crossbow). How is untraced, so the reader reads them against the desecrated pool with
  no level gate and the planners' bone model is unchanged. (7) Two-roll Alloy crafts had no `codes`:
  poe2db prints a fixed half inline (Celestial Alloy's "+1 to Level of all Spell Skills") or lists the
  rolls in the other order (Transcendent Alloy); `apply_codes.mjs` now joins those as a set, for
  `Essence…`/`Alloy…` ids only. Its re-run also pushed a code once per slot row sharing a pool (the
  ring and amulet slot rows): it now skips a code the tier already has. (8) Genesis-grown BELTS: `apply_genesis.mjs`
  builds belt rows too (`GENESIS_PARENTS`, the maintainer's go 2026-12-18), and the reader's tree-row retry
  finds them. Left open: the tree's own crafted mods (`GenesisTreeBelt…Crafted`), a mechanic not modelled.
- **A tree mod worded like a boss's (2026-12-25).** Two tree mods read word for word as a desecrated one on the plain
  row: a caster belt's mana regeneration (Kurgal's) and a caster ring's Remnant range (Amanamu's). With no other tree
  mod on the item nothing was left unread, so the tree rows were never tried and the item was planned as already
  desecrated, at the boss mod's 30 to 40% even for a 65% roll. `readPastedItem` now also tries them when a game copy
  (one with "Item Class:") has a desecrated-only reading on a line it does not mark. Typed lines carry no mark either
  way, so they keep the plain row.

## The MDP solver (true expected cost)

`packages/optimizer/src/markov*.ts`. The model first, then what makes it fast, then how its answers are read.

- **Policy iteration certifies only when no frozen rule is stale either** (`staleRule`, markovFromItem.ts; solve.rs
  `improve_part`, `RULE_LOCK | RULE_OFFER`). The closed-form costing freezes a Lock's rule and an offer's keep rule
  (which Desecration offer to keep, when an Echoes omen throws one back) at V as it stood; the certificate was "no
  move changed", so a plan could certify with a state's V above what its own published odds add up to. Only the
  Lock's half was checked until 2026-12-18, when Greater Transmutation at 44 put such a state on a two-mod Wand and
  the browser's quick check (markovCheckRoute.ts) refused the solver's own plan, 182.46 against 177.84. The offer half
  runs on the closed-form costing only: an iterated costing stops within `tol`, never meets a fresh reading to the
  last digits, and would never certify. With the old floor the fix moved no recorded cost.
  Phase A's own policy iteration (`solvePushForwardExactly`, markovExactPhaseA.ts, a craft that can't start over) kept the
  gap until 2026-12-23: it too read only a Lock's rule afresh. It showed on a held Wand once a Desecration on a Mark took
  no Necromancy omen (provenWhole.test.ts): one item no move of the plan leads to read 40,202.973 ex where its own odds add
  up to 40,202.960. It costs the plan again only where the offer would keep otherwise, not on a value alone: a big loop is
  solved to a tolerance, and the first version of this fix re-costed one item 2.8e-11 off for ever (solveBigLoop.test.ts).
- **A gated solve equal to the first but for rounding is kept** (`ROUNDING`, markovGate.ts, 2026-12-23), as one no dearer
  is: which of the two won was decided by their last bit, and only the gated one's table can be certified by a check that
  weighs the move (planCheck.test.ts, a held Wand with the Fracturing Orb at 1,000 ex).

- **The MDP now models rarity, so a craft can start from a white base or a Magic item.** State is
  `(present, blocked, jp, js, flagged, rarity)` — the rarity really is in the KEY (`0:0:0:0:0:1` for
  Magic against `:2` for Rare), so the two never collapse onto one another; a Magic start solves
  exactly over both rungs and costs more, which is the direction that makes sense since the item has to
  be opened first. TODO 4 claimed the opposite for weeks — "the state key has no rarity" and
  "`stateLabel` would render both identically", the latter naming a function that does not exist —
  because the note was copied through a rewrite rather than checked. Pinned by tests now. `enumerateStates` takes the rungs a craft occupies and
  DEFAULTS to Rare alone, which is what keeps every from-item solve exactly as fast as before. Transmute
  / Augment / Regal are actions with the same Greater/Perfect strengths an Exalt has; Exalt, Chaos,
  Desecrate and Perfect Essence are absent below Rare because the game says so.

- **A from-white MDP MUST have the restart action or its numbers are nonsense.** A white base is free,
  so the real strategy includes binning a bad roll — and without the action the policy is trapped (once
  Transmuted there is no way back to Normal) and digs out with a 158.7ex Annulment instead of discarding
  0.18ex. Measured: 3607ex against 43ex, an **83x overestimate**. `restartCost` is offered only where
  starting over is real — a white base yes, a held Rare no, a carved item no — and `WHITE_BASE_COST`
  in `solve.ts` names the 0 explicitly rather than letting an absent price key silently become one.

- **A from-white solve is TWO value-iteration passes, and the order is load-bearing.** VI 0-initialises
  and climbs, so with a near-free `restart` every state ties with `restartCost + V(start)` on the early
  sweeps and a truncated solve returns "start over" as the optimal move EVERYWHERE — a graph that does
  not contain the goal. Phase A therefore solves push-forward only (no restart) and must CONVERGE; phase
  B seeds from that value and adds restart back. The seed is a proper policy's value, so `V0 >= V*` and
  `T(V0) <= V0` — phase B descends, every iterate stays an upper bound, and the greedy policy is sensible
  from the first sweep. If phase A does not converge there is no valid seed and the solve returns
  `feasible: false` with a reason; it must never quote a number it cannot bound.

- **Reachability means ALMOST SURELY, not "with some chance"** (`canFinish`, `markovReach.ts`), and is
  computed BEFORE value iteration, per phase, with dead states pinned at Infinity. The weak reading let
  states with no route to the goal be backed up forever — E grew 11.4M → 113.6M ex as the sweep cap rose
  10x, and `converged` was being poisoned by states the answer never depended on.

- **The goal is indifferent to axes it does not care about.** `goalKeys` is a SET: a finished item is
  finished whether or not a Desecration placed one of its mods. Keying it to one flag value made every
  craft that ended on a bone unable to reach the goal, leaving value iteration no terminal to work back
  from. They are folded to one node for display (`canonical`), or the graph draws several identical
  "✓ target" boxes.

- **A DIFFERENT MOD OF A TARGET'S FAMILY BLOCKS IT** (2026-09-21, `markovSiblings.ts`). A family can
  hold different mods — a Wand's five damage-type prefixes, its six "+level to … spell skills" suffixes,
  a tablet's "additional Essence" prefix and "chance to contain Essences" suffix — and rolling any of
  them blocks the target until it is removed. The lattice counted them as junk that blocks nothing, so
  the true expected cost came out LOW. Now: a sibling on the target's SIDE that blocks only that target
  is `blocked` (same slot, same removal as an off-tier roll — its weight simply joins the below-tier
  share); anything else — the other side, or two targets at once — is an OBSTACLE position appended
  after the targets, in no slot, counted as junk by `isAccepting`. Carved siblings are only looked for
  when a Desecration is in play. Crafts with no sibling are byte-identical (`siblings.test.ts`).
  The junk family was then still NOT removed from the next roll's pool — the lattice cannot know which
  junk landed — so the model OVERSTATED cost; the next entry is how that was fixed. `markovReplay.ts`
  measures both: it plays the policy on real items. Crafts with no sibling stay byte-identical on the
  model they were recorded with (`junkFamilies: false`).
  **Two siblings can block one target together** (2026-12-26). A desecrated "+Strength and Intelligence" is one mod of two
  families, so a Strength suffix and an Intelligence suffix sit side by side and both keep it off, while `blocked` is one
  bit and one slot. A held amulet with both read 1,322 ex on the day's sheet against 1,786 played on the game emulator
  (three more held items read 3 to 20% under the corrected cost), and a plan could Exalt a full side. Where the STARTING item holds two,
  that target's siblings are now obstacles (`held`, `resolveSiblings`), and the four agree with the emulator. Not done for every craft:
  from white the pair only turns up on the way, the cost moved by 0.03% at most on six crafts, and the states grew up to
  six times. Found by playing about 200 random crafts through `auditCraft`; the case is in `solveAudit.test.ts`.

- **A junk mod's family comes out of the next roll's pool ON AVERAGE** (2026-09-24, TODO 23,
  `junkFamilyWeight` in markovActions.ts; on unless `junkFamilies: false`). The lattice counts junk, not
  which junk, so each junk mod on a side takes out the family it holds on average — SIZE-BIASED, Σw²/Σw
  over the families no position holds, because a junk mod that landed was drawn in proportion to its
  family's weight — never more than the side's junk share. In `addOutcomes` (Exalts, Transmutes,
  Augments, Regals, a Chaos's add) and the unconstrained Desecration's normal pool. Measured on 18 crafts
  against the replay (validation.md): from 2–12% high (tablets the worst, their pools are small) to
  within 2% and 2.4 standard errors on all. The first cut covered the rolls only; the two crafts it left
  outside the gate both used Desecration, and correcting that draw too brought them in. Still an
  average: it gets two junk mods of a two-family pool exactly and one of them slightly short
  (junkFamilies.test.ts), which is the residue left on the gear crafts.
  **Several junk mods are drawn one after another** (2026-12-28, `drawnWeight`), each from what the ones before it left. One
  junk mod's average was taken once per junk mod, which takes a heavy family out twice: an all-attribute body armour has
  five prefix families, one of them (six base-defence mods) most of the pool, so with two junk prefixes held a third had no
  chance and a wanted prefix read as certain. A bone's offer had the opposite fault on the same items: a held junk mod
  took out only itself, not the other mods of its family (`familyKey`), so the offer read dear. Fixed together, since
  either alone sends the plan down a worse road: with the first only, the Spirit and Life armour's plan went from 7,000 ex
  played to 9,100; with both it is 4,500. Figures in validation.md, 2026-12-28.
  **Weighed at the floor that rolled it** (2026-11-25): the size bias is by the family's weight at the
  floor the junk was ROLLED at, not the floor of the roll being priced. `junkFamilyWeight` took Σw²/Σw at
  the new roll's floor, as if every junk mod had come from that strength of orb: on a low item level, a
  family an Alchemy landed often has no tier a Greater or Perfect orb can draw, so the correction took out
  weight that was never in the pool and priced those orbs cheap. An item level 45 pair of Gloves read a
  Greater Exalt at 0.52 against 0.33 played (the rule-checking emulator, `audit/`), and its V sat under its
  play-out (224 against 239 ex, z +3.6). Which floor rolled a junk mod is not recorded, so the correction now
  takes the least of Σ w_g·w_floor / Σ w_g over every reachable floor g: never more than any mix of them,
  so it errs dear only. Measured the same day (shipped sheet, 3,000 plays a seed): the Gloves 250 against
  242; a held Wand with T1 Cast Speed wanting T1 Spell Damage 667,749 against 640,760 and 667,391 (seeds 7,
  8), where the old reading said 600,355 against 640,025 and 663,520 — 8% cheap; the base-orb crafts at
  item level 82 (three resistances on a Ring, Boots, an Amulet) moved under 0.02%. The Acrid Wand's
  step 2s (restartStep.test.ts) moved from 206,849 and 180,566 to 217,313 and 206,175 ex, meant.
  **The odds are averaged, not the weight; and three sizes that were wrong** (2026-12-30). Whole plans played 5 to 9% under
  their price where a bone was used beside two junk mods. Exact against every set of junk gone through: (1) a bone's offer took a
  held junk mod's own family out and not the desecrated mods that share one with it (a held Intelligence shuts out Strength and
  Intelligence too; `Bones::shuts`); (2) past 32 sets of junk the offer was read off ONE averaged pool, which shows a wanted mod
  1 to 5% too rarely: it is now read by four of the sets, weighed to stand for the rest (`heldFew`; four is what the Rust weighs
  at once, so it costs one more pass); (3) the pool's own total took the least over every REACHABLE floor, often a floor nothing
  had been rolled at (boots, two junk prefixes, Greater Exalt: 4,000 out of 21,000 where 7,300 is played): it is now floor 0 or the
  roll's own, whichever takes less; (4) what is averaged is 1 / (pool less taken), which is what the odds are, over both sides'
  pools when both are open; (5) a junk mod a BONE placed is mostly a desecrated one and takes nothing out of an orb's pool
  (`BONE_JUNK`): that one had read cheap. The solver still asks one number per side, floor, count and set of filled positions, so
  the Rust asks the TypeScript for it as before. Boots for Dodge: 495 to 471 ex, 471 played. Table in validation.md, 2026-12-30.
  **Kept as a known limitation** (2026-12-03, the maintainer's call): the lattice counts junk mods, not
  which families they are, so this stays an average. On the Wand suffixes-first step 2 a Greater Exalt at
  `2:0:2:0:0:2~2` reads 80.7% to land a mod against 73.2% played (z 13), yet the step's V (95,561.7 ex)
  sits above its play-out (92,759 ± 1,620). Exact would mean a junk-family axis in the lattice, which
  multiplies its size; not built. Measurements in validation.md, "Known limitation".

- **A FRACTURED MOD NO TARGET NAMES IS PART OF THE BASE, NOT JUNK** (2026-11-10, TODO 28). `classifyStart`
  counted it in `jp`/`js`, so `removeOutcomes` could take it off — which the game never does — and with
  no free slot the model priced a craft it could only finish by removing it. `markovFromItem` now folds it
  into the craft before the lattice exists: its side's cap drops by one (`limits`, while `baseLimits` stays
  for the replay's finish cost on real items, which still carry it), it uses a free slot of that side
  (`spare`; none ⇒ refused by name), and its family comes out of every pool — exact, unlike the junk the
  lattice counts, whose families are only known on average. `classifyStart` skips it, which keeps the
  replay consistent. Proved by equivalence, not argued: `fracturedJunk.test.ts` solves the same craft on a
  twin base with one prefix fewer and that family gone, and gets the same cost to 9 decimals.

- **A BIG SOLVE RUNS ALONE** (2026-12-17, a player's Chrome died "Aw, Snap!" near 3 GB on the twelve-mod amulet).
  The page's steps run side by side (`parallelSolvers`, up to 4); one of that amulet's steps alone held ~2.3 GB in
  the tab (move tables: `MOVE_BYTE_BUDGET` 1.5 GB, plus the rest), and beside the others the tab reached 3.1 GB.
  The JavaScript heaps were under 300 MB: it is the typed arrays. Now a lattice build whose held moves pass
  `BIG_SOLVE_BYTES` (300 MB) tells the page (`bigSolve`, worker message `big`), which calls `heavy()` as a preview
  does: it runs alone and the others yield and run again after. Measured in Chromium posing as 8 cores: peak 3.1 →
  2.3 GB, 23 → 35 min, same plan. Capping the move tables instead was far slower (200 MB: one solve past 30 min
  against 5.7). `engineClient.test.ts` ("grows big").

- **THE LATTICE IS CAPPED ON POSITIONS, NOT ON NAMED MODS** (2026-12-16, a player's amulet). `MAX_CANDIDATES` (9)
  counted the mods named before same-family alternatives merged, a size guess from when 3,963 states took 264 s. A
  player's amulet (any 1 of three +3 skill levels, any 1 of Life/ES/ES%, Spirit, any 2 of five resistances and
  rarity, a free prefix) named twelve, ten positions, and was refused "target names more than 9 candidate mods";
  lifted, it solves exactly in 287 s in Node on one core (228,296 states, TypeScript kernel). Now only
  `MAX_POSITIONS` refuses, counted after merging and with the sibling obstacles: the bit format's room (32-bit
  `present`/`blocked`, `startCandidates` walks every subset, fracture codes under `FRAC_MULTI`), not a wait guess.
  Size shows in the solve's time estimate; `MOVE_BYTE_BUDGET` bounds memory. `positionCap.test.ts`. It was 16 until
  2026-12-18, then 20 (the maintainer's ask): a popular build's ES helmet, its must-haves plus "any N of" every mod
  its players wear, made 17 positions. 20 still sits under `FRAC_MULTI` (bit 20) and keeps the subset walk near a million.

- **A FREE SLOT IS A COUNT PER SIDE, NEVER A TARGET** (2026-09-17). "Any prefix / any suffix" is
  `Spare { prefixes, suffixes }` in `slots.ts`, and the ONE place it does anything is `isAccepting`
  (markovState.ts), which is also the one place "finished" is defined: zero `blocked`, Rare, and no more
  `jp`/`js` than the allowance. `NO_SPARE` is every craft that predates it, which is why the whole suite
  passed unchanged. Keep it a count. A wildcard TARGET would cost a bit in `present`/`blocked` and
  double the lattice — nine positions is ~20,952 states against ~2,916 at six — where the junk counters are state axes `enumerateStates` already fills in, so a
  free slot adds **no** states and only widens the accepting set. It makes solves cheaper and faster
  (Sceptres, five named mods from white: 366.84 ex / 4.5s strict → 191.27 ex / 3.7s with one free
  suffix). Nothing validates `spare` against the item's limits, deliberately: an over-cap free slot is
  inert because `enumerateStates` never emits the state. The PICKER refuses it anyway (`roomOnSide`),
  because inert-and-silent is the wrong answer to a player who just added something.
  **`optimizePareto` does not read it and that is not a bug** — a fixed sequence names a mod at every
  step, so an "anything" step costs an orb and absorbs nothing, and a miss on a named step is still a
  miss. `optimizeFromItem` DOES: which junk to leave is chosen before any orb is spent, so it becomes
  one more expansion dimension crossed with slot alternatives and merged by `mergeParetoRuns`.

- **The MDP models Chaos at BASE STRENGTH ONLY, and that is measured rather than missed.** The linear
  planner searches `chaos_greater` / `chaos_perfect` (real listings; the engine has always honoured the
  floor). Giving the MDP a matching `strength` axis was built and reverted on 2026-09-01: interleaved
  over six crafts it cost **1.2–1.5x the solve time and changed NO answer** — identical `expectedCost`
  and `bound` on every one. The MDP is the slowest component and its headline number, so slower means
  more crafts return a ceiling; that is a real loss against a measured-zero benefit. The prices say why:
  a Greater Chaos is 2.95x the price for at most ~2.6x the odds, a Perfect 61.6x for at most ~4.5x.
  **It is the PRICES that decide this, not the mechanics** — re-measure if they move
  (`scripts/chaos-strength-odds.mts`; on 2026-11-18 Greater 3.48x the price for at most 2.45x the odds,
  Perfect 86.2x for at most 4.04x: further out than when it was reverted). **Without Whittling only**:
  the omen's price is paid on every step, so with it a Greater step is ~1.02x and a Perfect ~1.58x a
  plain one, and the stronger orbs win on high tiers. So the MDP plays Greater and Perfect Chaos ONLY with
  the omen (2026-11-18, below), and still never on their own. `pusher` cannot
  absorb these: it folds only IDENTICAL distributions, and these differ in distribution while losing on
  price. Note also that a strength axis is an EXCLUSION surface — "exclude chaos" stopped meaning
  "exclude every chaos" the moment one existed, which the exclusions regression test caught.
  Two dead ends recorded so they are not re-walked: `exactQuantum` does NOT fail on the live sheet (it
  returns 0.001 at d=3 — `exact` is false because `budget/quantum` is then 5,000,000 cells, 25x over
  the cap), and lowering `DEFAULT_COST_CELLS` does not work either, because the bracket has to stay
  narrow enough for `fmtPct(lower)` and `fmtPct(upper)` to render the same string or the panel prints
  a range where it printed a number.

- **The MDP plays the Omen of Whittling with a junk axis per LEVEL LINE, `lo`, and reads the rest cautiously**
  (2026-11-18, `markovWhittle.ts`). The omen removes the lowest-level mod, and the state counts junk without
  levels, so a full level axis would need a level per junk mod. Instead the lines are the distinct levels
  the targets accept (`whittleFloorOf`), and the state counts, per side, the plain junk in each bucket
  between two lines (`LowCode`, one base-8 digit per side and bucket). Junk under the lowest PRESENT
  target's line is certainly lower than every target on the item, so the omen takes junk from the lowest
  bucket holding any, each side in proportion to its count. Otherwise the omen is read as taking the
  present target with the lowest accepted level (a target is assumed at its accepted tier's level, the
  cautious reading). Hence the cost of a plan that whittles is an upper estimate where that branch is
  reached, and the card says so. Every roll that lands junk splits by its tier weight per bucket
  (`lowShares`); a bucket no junk tier can land in is left out of the lattice (`liveBuckets`, exact). One
  line was built first; the lines took a held Boots from one line's 93,609 to 89,906 and a held Wand from
  6.11M to 4.70M — **and both were WRONG, which the replay caught**: see the next point.
- **A held item's start says its `lo` too** (2026-12-30). `restartKey`, the state the cost, the first card and the checks are
  read from, was spelled without it, though the state with it was built beside it: a held Rare whose junk sat under the line
  was read as one whose junk all sat above it. A Sceptre was stated at 1,561 ex and played out at 918 ± 17; it reads 950 now.
  No check could see it: every move and odd was right, and the play-out reads the real item's levels. Only the audit's cost
  against its play-out showed it (`heldLowJunk.test.ts`). Whittling only after the fracture reads no level before the lock,
  so its start has none. A held item read in a new base's plan is spelled the way that plan reads levels (`heldKeyIn`).
- **One level line since 2026-12-20, the maintainer's call, for speed** (`WHITTLE_LINES`, markovWhittle.ts). Every
  distinct accepted level made its own line, and the buckets between them multiplied the lattice. Only the lowest
  target level is a line now: junk under it is surely the omen's, anything else is read the cautious way, so a plan
  that whittles can cost more than with every line (the card already says the cost may be a little high). A held
  pair of 4-mod Boots able to start over, Fracturing and Whittling weighed, the omen at 300 ex: every line 311,369
  states, 55.5 s, 1.46 GB, 13,084 ex; two lines 142,522, 22.5 s, 13,380 ex; one line 54,143, 10.8 s, 0.49 GB,
  14,531 ex (+11%). The omen at 2,000 ex: 22,461 -> 22,554 ex (+0.4%), 114 s -> 16 s. The maintainer was shown all
  three and picked one. `whittleLevelLines` (MarkovOptions) puts the lines back for tests and A/B.
- **`lowJunk` leaves out the bone's junk mod and the low rolls; the state's key has them** (2026-12-29, `src/simple/keyLevels.ts`).
  The cards said no level for a bone's junk, and one 88% result stood for two next moves (66% whittled, 22% a plain Chaos).
  A low roll with no line in the key is above it OR untracked (`offTierUntracked`): the card says it is above only where
  some other item of the plan has a line in its key.
- **Two cards that draw the same item with another move both say how low the junk sits** (2026-12-29, `cardRows.ts` `noted`). The levels
  decide the move on such items too: one Whittled or Chaosed, its look-alike annulled or given another Exalt. Cards were
  split by level for a Whittling move alone, so on a belt 238 of 421 items had two or more cards and nothing to choose between them. Every
  level is a card of its own there (1,391 cards to 2,492 on that belt), as splitting only by the levels that decide saved 400 cards for a rule no
  one could follow. A card's results are worked out as it is drawn, not all of a level's on each click. An item with only a low roll keeps `lowJunk`
  too (its lines), and where a plan keeps the low rolls' levels one with none in its key sits above the top line (`keepsLowRolls`).
  A roll that sets the look-alike aside counts too (`ruinedAlike`): it has no card, and drew the item unchanged with "Start over".
- **A card's results are folded only when the items they leave are drawn alike** (2026-12-29, `walkthrough` in words.ts). They were folded by
  their words, and three swaps read "nothing that helps" though the plan's next move changed: a liquid emotion's mod for the same mod rolled,
  one of two copies of a mod, and a low roll for the mod itself beside an essence's copy. The first and last told the player to use the same
  orb again. Found by adding up each card's odds times its costs, which came out short of the orb's price by what the fold hid.
- **The skip check: Whittling left out where it provably pays nowhere** (2026-12-20, markovWhittleCheck.ts). The
  gate weighed the omen wherever some finish cost more than it, which at its shipped price (9,558 ex) was nearly
  every craft it was asked of, and on the bench crafts the omen then changed no cost (to 1e-12) while multiplying
  the lattice: a held 4-mod Boots able to start over 94.6 s and 1.8 GB against 2.9 s and 345 MB without it. Now
  the solve without the omen reads, at every Rare it could be played on, a Whittled Chaos's LUCKIEST case: its
  price plus the best, over every mod a Chaos could take, of the add's expected value after taking it. No lower
  than the state's value anywhere means no plan with the omen is cheaper (the optimality equations already hold with
  it), whatever the levels, so that solve is the answer; else the omen is weighed as before. With other gated moves
  paying, they are solved without the omen first and that solve must prove it too (a cheaper solve can make the omen
  pay); Hinekora's Lock wraps a Whittled Chaos, so where a Lock is weighed nothing is skipped. A split solve's proof
  is its last pass's, each state read by the solve that opened it (`joinCheck`, markovSplit.ts). Boots 94.6 s -> 4.9 s,
  1.8 GB -> 374 MB, the same cost; a 3-mod Boots 24 s -> 1 s. Sufficient, not necessary: a state the plan never
  reaches can fail it, and then the omen is weighed in full.
- **A bone's mod has a level, and the lattice tracks it** (2026-11-18). Every desecrated mod carries its own
  item level in the data (the carved Amanamu, Kurgal and Ulaman mods 65, the 80 abyss mods on jewels and
  jewellery 1), and an ordinary mod a bone places keeps its tier's. So the flagged junk mod sits in a level
  bucket of its own (`flagLowOf`, markovState.ts: one digit above the counts), filled by tier weight over
  the bone's draw (`boneShares`), and the omen can take it (freeing the item to desecrate again). A flagged
  target needs nothing new: it is a target at its accepted level like any other. Held Boots: 93,683.58
  plain, 93,537.88 with Whittling, the replay 94,146 ± 613. On the fractured, whittled crit Bow the lattice
  grows 157,171 → 236,563 states and 81 s → 140 s, for 1,072,600.03 → 1,072,593.06.
- **An off-tier mod has a level too, and the lattice tracks it** (2026-11-18). A `blocked` position holds a
  wanted family at a tier below the one asked for (or a sibling of it), whose level sits under that
  target's by an amount the state did not say, so it is often the lowest mod on the item and the omen takes
  it. Read as never the lowest, a held 5 of 6 T1 Wand's plan read 3,548,434 and played out at 6,397,790 ±
  57,320. Each blocked position now carries its bucket too (`blockedLowOf`: one base-8 digit per position
  above the flag's, while 2k + 1 + n digits stay under 2^53, `tracksBlocked`), filled by tier weight over
  the off-tier tiers and the siblings (`offShares`), carried with the member by the symmetry encoder, and
  the omen can take it. Held Boots 93,537.88 → 92,923.24 (replay 93,149 ± 601); without bones 517,745 →
  487,700 (replay 449,196 ± 3,343); a held 4 of 5 T1 Wand 4,710,368 → 3,061,789 (replay 2,790,792 ±
  21,756), from 15,933,343 without the omen.
- **Only reachable states are built, and the lattice is a test, not a list** (2026-11-18). With levels
  tracked most spellings are ones no orb produces (the Boots reach 50,953 of 127,172), so a Whittling solve
  builds breadth-first from the start, the restart and every clean item, and asks `isLowVariant` (tested
  against `lowVariants` code by code) whether each new key is in the lattice. Exact: nothing unreached
  feeds a value that is read. A craft without Whittling still builds its whole lattice in its old order,
  which its recordings and sweep timings depend on.
- **Moves are held only up to `MOVE_BYTE_BUDGET` (600 MB, counted); the rest are rebuilt when read** (2026-11-18,
  the maintainer's call: slower is fine, dearer is not). Every reader asks `moves.firstOf(i)`, which rebuilds
  a state not held (an accessor on the moves array until 2026-11-19); a solve with nothing held matches one with everything held to the last digit (tested). A
  craft WITH off-tier buckets whose moves outgrow the budget, or that reaches `REACHED_STATE_CAP` (500k, was 2M)
  states, drops the buckets instead and never whittles beside an off-tier mod, and the card says a
  cheaper plan may exist (`offTierUntracked`). Rebuilding was too slow there: the held 5 of 6 T1 Wand
  grows 15,552 → 136,608 states with the buckets (~29M outcomes, 79,521 states rebuilt on every read),
  and its solve passed 2,000 s, so the gate fell back to the price WITHOUT Whittling (15.9M, against
  4.66M untracked). Rebuilding on read is kept for crafts without the buckets (the fractured Bow).
- **Equal odds tables are stored once** (`markovIntern.ts`, 2026-11-18). States that differ only in what
  the buckets remember play the same moves at the same odds: on that Wand 24.8M odds were 5.6M distinct.
  Shared bit for bit (no reader writes into `prob`), so exact; a rebuilt state's are not shared, or the
  interner would grow outside the budget. With it the Wand's tracked moves fit (counted ~555 MB, a 640 MB
  heap) and it solves tracked in 192 s: 3,016,879, against 4,659,191 untracked and 15,899,591 without
  the omen. The budget was 12M outcomes before; it is bytes now, so sharing counts.
- **The fold of equal moves compares signatures only within a bucket** (2026-12-03, `foldBucket`, markovFold.ts).
  `pusher` keeps the cheapest of moves with equal outcome signatures, and built every move's signature (every
  outcome spelt, sorted, joined) to look it up: ~10% of a held Boots' solve in a profile. Moves now first go in a
  cheap bucket (restart bit, offer, reroll, pool, outcome count, an integer sum of each odds value's hashed bits,
  so no order is read); a signature is built only when a bucket already holds a move. Equal signatures always
  share a bucket, so the same moves fold and every answer is the same bit for bit: the speed yardstick
  (pinned sheet, quick suite) gave every cost identical, 2,034 s → 1,797 s, the 4-mod Boots' held step 2s
  184 → 165 s and 186 → 151 s. `markovFold.test.ts` pins that the bucket reads no order and 0 as -0.
- **A state's level digits read powers of 8 from a table** (2026-12-04, `pow8`, markovState.ts). Every spelling of
  a state with level buckets worked out `8 ** n` per digit (`blockedDigit`, `lowDigit`, `flagDigit`): ~4% of a held
  Boots' solve in a profile. The table holds the very values `8 ** n` gives, so every key is spelt the same: on the
  pinned sheet every cost, plan and per-currency spend came out identical, and the 3-mod Boots rows ran 307.6 →
  279.8 s (medians of three interleaved runs). `markovLowCode.test.ts` checks every digit against `8 ** n`.
- **A Desecration offer's keep weights are shared by every move that reads the same odds** (2026-12-04,
  `keepShared`, markovFromItem.ts). `exactKeep` (markovOffer.ts) was the biggest single function in a held Boots'
  solve (~18%), and its cache was per move. Its answer reads nothing but the atom block, the offer and the order,
  and the blocks are interned: that Boots' 31,806 offer moves read 278 blocks, and 377,195 calls were 26,966
  distinct inputs. A miss of the per-move cache now looks the inputs up first (`KEEP_SHARED`, ~250 bytes each; a
  held 4-mod Boots kept 54,015). The same call gives the same numbers, so every answer is unchanged: on the pinned
  sheet, quick suite with all 42 coverage moves, every cost, plan and per-currency spend identical, 1,517 → 1,310 s
  (the Amulet's step 2s ~35% faster, the Boots' 8–17%). Dropping the order from the key fails 23 optimizer tests.
- **The add on an in-between item is worked out once per action space** (2026-12-05, `addAfter`, markovAddMemo.ts).
  A Chaos Orb (plain, under each Erasure omen, Whittled at each strength), an Omen of Greater Exaltation's second
  add and an Alchemy's later adds all call `addOutcomes` on the item the first half left, and neighbouring states
  leave the same items: in a 3-mod Boots' build 79% of those calls repeated an earlier one. They now go through a
  cache keyed by the item's key (its fracture code included), the floor and the state's unknown flag (which
  `encodeState` stamps on every successor); it starts over at 20,000 answers so memory stays bounded. A hit hands
  back the very map the first call built, read only, so every answer is the same bit for bit: on the pinned sheet,
  quick suite with all 42 coverage moves, every cost, plan and per-currency spend identical, 1,524 → 1,330 s; the
  Amulet and 3-mod Boots rows 340.5 → 292.2 s (sums of medians of three interleaved runs, −14%).
  `markovAddMemo.test.ts` builds every state of a fracture + Whittling lattice through the cache and without it
  (`addMemo: false`) and compares every move; a key without the floor or the unknown flag fails it.
- **Three exact savings in the start-over passes' work per move** (2026-12-10). (1) `exactKeep`'s pass over the
  other atoms, with three shown, now reads only the atoms still holding a share (`alive`, in index order): an emptied
  atom was skipped by `gj > 0` anyway, a share only falls, so the same terms are summed in the same order.
  `markovKeepLive.test.ts` keeps the old function verbatim and compares 1,200 offers bit for bit. (2) The fold compares
  two moves' outcomes directly (`sameOutcomes`, markovFold.ts) instead of spelling sorted `k=p` signatures: equal
  exactly when the strings were (keys hold no `=` or `;`; `${p}` is one string per number save ±0 and NaN, handled).
  (3) A build solved again keeps its seeded starting guess (`SeedMemo`, markovSeedMemo.ts) and hands a copy to the
  next solve with the same seed, goal flags and reach flags, byte for byte: the guess reads nothing else. On the
  pinned sheet, quick suite with all 42 coverage moves, every cost, plan and per-currency spend identical; the 4-mod
  Boots' prefixes-first step 2 able to start over 235.1 → 224.1 s (medians of three interleaved in-process runs, the
  ranges apart), the 3-mod one −3.6% before (3) was added. Measured and dropped the same day: the guess's backward
  walk in flat arrays instead of one array per state (no gain: the walk over the moves is the cost, not the arrays),
  and reusing a piece's solve between passes where its plan never starts over (every piece of both Boots starts over).
- **Three exact savings in costing a plan's loops and copying moves** (2026-12-11). (1) GMRES's Gram-Schmidt
  (`gramSchmidt`, sparseSolve.ts) takes each vector off and sums the next one's product (the norm, after the last)
  in one pass instead of two: every sum adds the same products in index order, so the same bits; it was over half
  of GMRES's time. (2) The dense solve (denseSolve.ts) eliminates a row over its pivot row's nonzero columns only:
  the full loop subtracts f·0 = ±0 there (|f| ≤ 1 under partial pivoting), which leaves every entry but −0 as it
  was, and elimination makes no −0 from a matrix without one; a matrix holding a −0 takes every column, as before.
  (3) Copying a prior build's moves (`copyMoves`, markovPriorMoves.ts) remembers each prior state's number in the
  new build after its first lookup by key; a number never changes once given, so the same numbers in the same
  order. `loopSolveExact.test.ts` keeps the old dense solve and Gram-Schmidt verbatim and compares bits (factors
  included); `markovPriorMoves.test.ts` catches a wrong remembered number. On the pinned sheet, quick suite with
  all 42 coverage moves, every cost, plan and per-currency spend identical, 536 → 508 s; the 4-mod Boots'
  prefixes-first step 2 able to start over 202.0 → 190.4 s, the 3-mod one 40.7 → 38.8 s (medians of three and seven
  interleaved in-process runs; the ranges touch, 8 of 10 pairs faster). The dense saving is the smallest (fill-in
  makes the later pivot rows dense): 11.2 → 9.0 s of a 4-mod Boots' profile.
- **Less thrown-away memory per move and per sweep** (2026-12-12). A 4-mod Boots' prefixes-first step 2 able to start
  over spent ~22 s of ~210 in garbage collection; an allocation profile that counts collected objects too
  (`HeapProfiler.startSampling` with `includeObjectsCollectedByMajorGC/MinorGC`) named where it came from, and five
  rewrites take the biggest away without changing an operation: (1) `exactKeep`'s share was a closure over the running
  sums, which kept G, Q and R in a heap context and boxed each as it moved (9.6 GB): now a plain function of them; its
  three-shown pass also reads each atom's m·F from an array written where F moves (the same product) and drops an
  emptied atom in the same pass rather than a second one. 28,544 real offers from a held Boots: 28% faster, every
  weight the same bits. (2) The shared keep weights (`keepWeights`) were looked up by a string spelling their inputs,
  2.3 s to build and hash: now by number (`KeepShared`, markovKeepShared.ts), every entry compared in full. (3) A loop
  solved sparse (chainByLoops.ts) sorted each row as [column, value] pairs (5.8 GB): now in place, stably
  (`sortRow`), so repeats of a column are summed in the order met, as the stable pair sort left them. (4)
  `decodeState` read a key by split, map and destructuring and added optional fields by spreads (4.6 GB): now field
  by field, the same `Number` of the same text, the fields added in the same order. (5) A move's definition in
  `pusher` was built with four spreads: now its optional fields are set one by one, in the same order. On the pinned
  sheet, quick suite with all 43 coverage moves: every cost, plan and per-currency spend identical, 581.5 → 468.2 s;
  the 4-mod Boots row 208.0 → 180.6 s (medians of three interleaved in-process runs, every pair faster).
  `markovKeepLive.test.ts` (wide pools past the scratch size) and `markovLessGarbage.test.ts` hold each old version
  verbatim and compare.
- **Before that: no Whittled Chaos while a bone's mod was on the item** (2026-11-18). That mod (the
  `flagged` axis) had no tracked level, and the lattice first read it as never the lowest. Played in the game's rules
  (`lowestLevelMods`, 20,000 crafts) the held Boots plan above cost 115,256 ± 916 against its V of 89,906,
  worse than not whittling (93,185 ± 621). With the move withheld in flagged states both crafts fall back
  to their plain cost and the replay agrees. With bones off the sheet the Boots whittle for real: 643,088
  plain, 517,745 with the omen, and the replay 484,067 ± 3,638 — under V, as an upper estimate should be.
  Withholding the move was exact but gave up whatever whittling beside a bone is worth: the point above.
- Greater and Perfect Chaos are played only with the omen (their add floor is the Exalt floor, 35 and 50).
  **It is gated** (`markovGate.ts`, shared with the Fracturing Orb): solve without it, read the dearest
  finish from any Rare a Chaos could act on (`whittleCeiling`), and solve again with the axis only if that
  beats the omen's price. On the 32-craft suite 27 crafts did not move at all, and none moved more than
  0.001%. **The second solve skips the 2,000 pre-exact sweeps, starts from the plain plan, and drops a
  Whittled Chaos wherever the plain value is already no more than its price** — all exact: the sweeps
  alone were 35 s of a 44 s solve on a held pair of boots, while the exact phase A took 2.4 s, same
  answer to the last digit. Each extra line multiplies the lattice: about 2.5x on the Boots (2 lines),
  8x on the Wand (4), measured by state count.
- **The gate's clock covers the second solve's build** (`buildBy`, 2026-12-17). `maxMillis` starts at the
  sweeps, once the moves are built, and the gate started its second solve whenever the first left any time
  at all. On the quick setting (2 s) a 6-target T3 Wand's first solve ends right around 2 s, so about half
  the runs went on to build the Whittling lattice (81,777 states without bones, 295,452 with) for 30 s+
  and the quick solve took ~60 s instead of ~4 s (the flaky `searchEffort.test.ts` case). The second solve
  now gives up (`stoppedEarly`) when its build passes the first solve's start + `maxMillis`, and the first
  answer stands, as it already did when the second solve's sweeps ran out. A solve with no clock is unchanged.
- **Every level line is carried; a proof that would drop some was built and turned down** (2026-11-18, the
  maintainer's call). It solved on the lowest line, lifted those values to the every-line lattice and checked
  each Whittled Chaos there (none may back up below V; where the plan whittles it must still back up to V),
  adding lines where a state failed. Same answer every time, but a wash on time: a crit Bow from white
  26 s → 19 s, with the Fracturing Orb 81 s → 51 s, while a held T1 Wand that needs all four lines went
  40 s → 81 s and held Boots 13 s → 17 s, from the extra rounds. Don't rebuild it without a way to know the
  lines a craft needs before solving.
- A junk bucket is live only for mods that land as junk: a target's own mods and siblings never do (off
  tier they land `blocked`), so their tiers no longer keep a bucket in the lattice that no junk can reach.
- **A big loop's sparse solve settles at the backward error a dense solve meets** (2026-11-18,
  `sparseSolve.ts`): ‖b − A·x‖ ≤ 1e-13·(‖A‖·‖x‖ + ‖b‖), or 1e-13·‖b‖ as before. On a held T1 Wand with
  Whittling, a 15,011-state loop's answers run ~1e7 times its costs, so rounding in A·x sat at 1.48e-13 of
  ‖b‖: GMRES ran all 20,000 iterations (29 s), refused, and the exact phase A fell back to sweeps that did
  not settle in 38 minutes. Now 40 s, 15,933,343 → 8,384,030 ex. A restart that cuts the residual by under a
  tenth stops the solve (stalled on rounding). Answers agree with a dense solve to the loop's conditioning.
- **Moves are compiled as they are built, and their outcome maps let go** (2026-11-18). Building every
  state's string-keyed outcome maps first and compiling after held them all at once: the fractured, whittled
  crit Bow (157,171 states) ran a 2 GB heap out (4.8 GB peak with more); now 1.4 GB, same answers on all 733
  optimizer tests. Only an unlocked state's maps are kept, for its locked twins, and only until its last
  twin is built (the states go in groups for that). Each state's moves then share one pair of arrays, each
  move a view into it: on the 236,563-state Bow that is 3.1M moves, whose own small typed arrays cost more
  than their 29M outcomes (2.2 GB → 1.5 GB, same answer).
- **A move is a row, not an object** (`markovMoves.ts`, 2026-11-19). Each move was still an object with
  typed-array views of its own, ~240 bytes before its outcomes, and the solve worker of a held Quarterstaff
  with the Fracturing Orb and the Omen of Whittling ran a Chrome tab to ~4 GB of heap. Now a move is a row
  number into a few large chunked typed arrays (3 f64 + 8 i32), its destinations and an offer's kept order
  in one packed pool, its odds in the interner's packed pool (`markovIntern.ts`, now an open-addressed table
  in typed arrays), its action an index into a table of distinct actions. Readers take `moves.firstOf(i)`
  and walk the rows; a state past the budget is rebuilt into scratch rows past the held ones, valid until the
  next such state is read (the closed form copies its plan's outcomes into one flat chain for that reason).
  Every sum runs in the same order, so answers are identical to the last bit. Measured against 9584656, one
  run each, interleaved, on a shared 4-core machine: held Boots 92,923.24 both, 248 + 45 → 18 + 93 MB
  (heap + buffers after GC), 33.8 → 28.9 s; the held 5 of 6 T1 Wand 3,016,878.69 both, 635 + 208 → 32 +
  270 MB, peak RSS 1.53 → 0.71 GB, 174 → 131 s; the from-white crit Bow with both gated moves (split
  solve) 1,068,945.61 both, largest 3,060 + 519 → 640 + 869 MB, peak RSS 5.05 → 2.56 GB, 3,476 → 2,350 s.
  The budget is still bytes, so the same 1.5 GB now holds ~2.5x the moves.
- **While the second solve runs, the simple page shows the first one's answer** (`onPreview`,
  markovGate.ts → the worker's `preview` message), marked as still checking. The second is kept only when
  exact and no dearer, so the update can only lower the cost.
- **Hinekora's Lock is a third gated move, a compound "Lock, then orb X"** (`markovLock.ts`, 2026-12-03, the
  maintainer's call). poe2db: it lets an item "foresee the result of the next Currency item used on it". The
  move adds no item state: Q(s) = L + Σ_k p_k·min(c + V(k), W), W the best move at s of another family (not X's
  orb or strength, not a Lock, not a start over). It reads the player as declining X after a bad preview and
  not stacking a second Lock, and each currency as previewing its own roll (the wiki's reading, catalogue gap
  #10); the other orbs' free previews are not counted, so it can only read dear. Desecration takes no Lock: the
  Well of Souls reveal is the gamble. Q ≥ L everywhere, so the gate reads the dearest Rare without it
  (`lockCeiling`) and solves again only past the Lock's price; inside that solve a Lock is offered only where
  the plain value beats it (`lockWorth`). At ~2,000 divines (a player's quote, 2026-12-03) every standard
  craft keeps its solve and answer to the digit. Policy iteration re-costs a Lock whose accept set or fallback
  can improve even when the move index does not change (both phases), or it stopped on a stale rule. The game
  emulator plays the same rule (`gameEmulator.ts` `lock`), audited on a held Wand with the Lock priced at 20
  (solveAudit.test.ts); a Lock whose fallback is a Desecration has its odds compared by worth, as a plain
  Desecration's are. A Lock plan is shared like any other (2026-12-03, the maintainer's call): the quick check and
  the re-cost read it (`markovCheckLock.ts`): the Lock on offer at the sheet's price, a fallback of another
  family, and the odds and costs adding up under the plan's own rule of which previews it uses. That rule rides on
  the table per outcome (`RouteTable.lockUsed`, a Uint8Array): it was a Map of state indices, which a cut table
  left pointing at the wrong states and packing for the server turned into `{}`. The server's check of a sent
  plan runs on the Lock's lattice straight away (`GatedMove.inSeed`): the Lock adds no state axis, so on the
  lattice without it the check proved a plan without the Lock and refused the one sent as "never weighs" it.
  Before this, every shared Lock plan was refused by the next browser, reported as a bug and dropped.
  **The fallback W is valued as the frozen row plays it** (`fallbackRow`, markovFromItem.ts and `fallback_row`, solve.rs,
  2026-12-16): its own outcomes at V, and an outcome back at the same state at V(s), since the plan then plays the Lock
  again. It was valued with `valueRow`'s self-solved form (c + Σ)/(1 − self), which assumes the fallback is played
  again. The min form then read dearer than the frozen row at the same V, policy iteration stopped being monotone
  and cycled (period 7, the held T1 movement speed + T1 life Boots from a 100 ex base: 2,832.5 ↔ 2,838.9), the run
  ended "upper" and the gate dropped the Lock plan, so the page showed the plain 4,566.6. Fixed it settles exact at
  2,804.6 (80 ex: 2,726.7 → 2,697.9; 200 ex: 5,681.0 → 3,126.0; the overlay test's held Wand with the Lock at 3:
  666.2 → 545.4). Only Lock moves read it: no answer without a Lock moves.

- **A slot's alternatives are made cheap TWO different ways, and they are not interchangeable.**
  `markovSymmetry.ts` decides which. **Same-family** alternatives (`increased Fire / Cold / Lightning`
  are one family) can never be on the item together and behave identically once any of them lands, so
  they MERGE into one `McTarget` holding several `mods` — one bit, weights summed on arrival. Exact
  regardless of their weights or tier floors, because individual weights stop mattering the moment the
  family is occupied. **Cross-family** ones (`Gain % as Extra Cold` / `… Lightning`) must keep separate
  bits — both can land, and each takes a different mod out of the pool — so only the LABELLING goes: a
  canonicalising `StateEncoder` picks one spelling of `(Cold present, Lightning blocked)` and the
  lattice carries only that. Measured on a 4-slot Wands craft from white, interleaved, 4 reps each:
  same-family 3-way **5.19s → 2.04s** (`256.959615 exact` in all 8 runs), cross-family 3-way
  **13.91s → 4.33s** (`217.990477 exact` in all 8). The merge is unconditional; the quotient is
  MEASURED against the data every solve (weights at every `reachableFloors` floor, pool exclusion,
  boss-pool counts, no family shared with another position) and silently does not apply when the data
  says so. **Asking different tiers of two cross-family alternatives switches it off** — that is the
  one cause a player controls, and `MIXED_TIER_NOTE` says so on the group row.

- **The solver never sees two spellings of one move, and that fold is where 23-31% of its work went.**
  `pusher` in `markovActions.ts` keeps only the cheapest action per outcome distribution, because with
  the distribution fixed a value `(cost + Σ p·V)/(1 − pStay)` is monotone in cost. Four causes, all
  measured on real 0.5.0 data: a side omen where the other side is already full (`addOutcomes` uses
  `constrainTo` ONLY to close the other side, so the two are the same computation at 20-27x the price);
  a Greater/Perfect strength whose floor excludes nothing; a boss whose pool is the whole legal pool; an
  Omen of Light where the flagged mod is the only thing an Annulment could take. Interleaved over six
  crafts and 60 runs: **1.18-1.51x**, with every craft returning exactly ONE `(cost, bound)` fold on and
  off. It reproduces the same POLICY, not merely the same cost — a cheaper duplicate already won the
  argmin, and equal costs keep the first, which is the order `bestAction`'s strict `<` resolved in.
  **`isRestart` must stay in the signature**: an Annulment emptying a one-mod item lands on the start
  state with P=1 just as a restart does, and phase A skips restarts — folding them leaves phase A with
  no action there at all. `offer` must stay too, though no craft can exercise it: only a Desecration has
  `offer > 1` and only a Desecration flags what it placed, so the collision cannot arise. The test is on
  that invariant, not on the unreachable guard.

- **Merging DEFEATS three checks if its key is wrong, and the checks run afterwards.** "All prefixes or
  all suffixes", "one mod per family across slots" and "at most one essence modifier" all count
  POSITIONS, so anything the merge swallowed reports as one and sails through. That is why `mergeKey`
  carries side, source and lock state, and refuses family-less and perfect-essence mods — and why each
  of those is reachable in the shipped data rather than theoretical: ten families span both sides on
  one base (`Bows/Desecrated_CompanionDamage` is a prefix, `…_2` a suffix), and six bases carry two or
  more perfect-essence mods of one family. Mutation testing found four of these guards untested.

- **The VI stopping rule is scale-aware, so a test that asserts many decimals must ask for precision.**
  `tolerance` defaults to a thousandth of the craft's cheapest action, not a flat 1e-9 — these values
  span ten orders of magnitude between crafts. Worth a measured 1.77x, at a relative error of ~1e-3 that
  is ONE-DIRECTIONAL: the sequence stops above its limit, so a number overstates a craft's cost and
  never flatters it. The hand-computed tests pass `EXACT = { tolerance: 1e-12 }`; they pin the model's
  arithmetic, not the stopping rule. Note the residual is NOT the error — a descending sequence stopping
  at Δ < tol still sits `tol/(1−r)` above its limit, and r is near 1 here.

- **The top effort preset runs POLICY iteration, and it ends on a proof rather than a tolerance.**
  Value iteration stops when the residual falls under `tolerance`; on a long-odds craft it never does,
  so the app prints a ceiling. Policy iteration keeps the argmin VI computes and discards every sweep,
  then alternates evaluate (sweep V with the policy FIXED — no inner max) and improve (recompute the
  argmin). **When the policy stops changing it is optimal**, exactly, and `bound` becomes `'exact'`.
  Measured against VI at a 240s budget: `2p+1s T1` exact at 10,661 where VI could only bound ≤14,588
  (37% high); `3p+1s T1` exact at 93,204 against ≤117,120 (26% high); on the craft neither settles,
  PI's ceiling is 16% tighter. Where both converge they agree to **1e-6**, which is the licence for
  the swap. **EVERY effort preset runs it as of 2026-08-28**, and there are THREE of them as of 2026-08-29 —
  Quick / Standard / Exhaustive. Thorough and Patient were retired because they overlapped, not because
  effort stopped mattering: the gradient is real (Quick resolved 10 of 18 measured crafts exactly,
  Standard 14, Thorough 16, Patient 18), but Patient and Exhaustive returned BYTE-IDENTICAL costs on
  every hard craft and Thorough sat between neighbours that bracketed it. `RETIRED_EFFORT` maps a stored
  `thorough`/`patient` UPWARD to `exhaustive`, in both `read()` and `limitsFor` — the plain unknown-id
  fallback would have moved someone who deliberately chose Patient to a SHORTER search and a worse
  answer without telling them. The comparison that decided it: a campaign over 18
  realistic crafts and 108 solves found PI did not lose a single cell, and produced a ceiling ZERO
  times — it either answers exactly or says it could not start.

  |                | exact | ceiling | no number |
  |---|---|---|---|
  | Quick / VI     | 6 | 4 | 8 |
  | Quick / **PI** | **10** | **0** | 8 |
  | Standard / VI  | 9 | 5 | 4 |
  | Standard / **PI** | **14** | **0** | 4 |
  | Thorough / VI  | 10 | 6 | 2 |
  | Thorough / **PI** | **16** | **0** | 2 |

  **Waiting does not rescue VI**, which was the question that prompted the campaign. Given Patient's
  full 300s it still returned a ceiling on 7 of 8 hard crafts — up to 2.45x high — where PI was exact
  on 8 of 8, mostly under 22s. Switching solver beats raising effort outright: a 4-target T2 Wand is
  `≤110,585` under VI at Thorough (60s) and the exact `50,934` under PI at STANDARD (6.7s).
  **It cannot regress a number into a refusal**, and that is what makes it safe rather than merely
  better on average: "no number" comes from PHASE A failing, and phase A is plain VI on both paths —
  `markovFromItem` returns `fail(...)` before it reads the solver choice. A phase B that runs out
  under PI still yields `bound: 'upper'`. The measured no-number counts are identical at every rung.
  The old reason for holding it back — `standard` reproducing pre-setting behaviour — now holds only
  for the ORB SEARCH (which is all `searchEffort.test.ts` ever pinned); the MDP half deliberately
  changed, and every move is toward the exact answer.
  **Phase B only**: PI on a stochastic shortest path is safe only from a PROPER policy, and phase B is
  seeded from phase A's converged value, which is one. Phase A 0-initialises and keeps plain VI.

- **Phase A is 92-98% of a solve, and replacing it with a guessed policy DOES NOT PAY on big crafts.**
  Once evaluation went closed form the bottleneck inverted — phase B fell to 1-2% and the seed became
  the cost (6-target T2: 379.6s of 389s). Phase A computes the OPTIMAL push-forward value where phase
  B only needs `T(V0) <= V0`, which any proper policy's value satisfies — so `heuristicPolicy` guesses
  one and `evaluateClosedForm` costs it. It exists, it is correct, and it is **opt-in via
  `heuristicSeed`**, because interleaved medians say the trade is bad where it matters:
  3 tgt T1 2.0s → 0.6s (3.22x), 5 tgt T2 34.4s → 28.0s, but **6 tgt T2 264s → 445s, 1.7x SLOWER on
  both reps**. Skipping phase A starts policy iteration from a worse policy and costs more rounds than
  it saves once the lattice is large. **A single before/after said the big craft was fine; it was not**
  — only interleaved reps caught it, on a machine with a ~40% spread. Don't flip the default without
  a principled test for which side of that crossover a craft is on.

- **Phase A is solved EXACTLY when its sweeps do not settle quickly** (2026-11-17,
  `markovExactPhaseA.ts`). Phase A's cost was never the lattice's size: a three-prefix T1 Wand from white
  is 233 states and took 3,384,448 sweeps (101.8 s), because a Chaos loop that rarely lands the target
  passes on a sliver of value per sweep. Phase A now sweeps first, as long as the exact solve would take
  (at first at least 2,000, growing as m²; 2,000 flat since the loop-by-loop solve below) — most crafts settle
  inside it and keep their answer and speed exactly — and otherwise runs policy iteration
  with a dense solve per plan, from the plan `canFinish` already implies (a state joins the set that can
  finish where some action keeps every outcome inside it and touches a state already in it: proper by
  construction, and positive costs keep every improvement proper). 7–10 rounds on every craft measured.
  That Wand 0.4 s, a five-mod T2 Wand 239.0 s → 20.9 s (its phase A 218.9 s → 1.7 s; the rest is the
  solve with bones), the same cost to every printed digit. **This is not `heuristicSeed`**, which skips
  phase A with a GUESSED plan and loses on big crafts: here phase A's own optimum is computed, so phase B
  starts exactly where it did. It declines — and the sweeps run from scratch — above
  `EXACT_PHASE_A_MAX_STATES` (8,000: a dense matrix is n² doubles, 512 MB there — the maintainer's cap on MEMORY, since the browser's solves have no clock), on a zero-cost move (improvement can then
  turn improper), a singular chain, a plan costed below zero (2026-12-07: a held Absent Amulet's fracture-first
  step 2 read −6.6e17 ex at that day's prices, the Chaos Orb at 32.3 ex, and won the plan comparison; every move
  costs something, so a negative value is a failed solve; `fractureNegative.test.ts` on that day's sheet) or the
  clock. `exactPhaseA: false` keeps the old path; the tests that
  starve the sweep budget on purpose, and the byte-identical sibling recordings, pass it. Side by side on
  a spread of crafts: `scripts/exact-phase-a-compare.mts`, table in docs/validation.md.

- **The warm-up sweeps give up as soon as they cannot settle** (2026-12-21). On a big lattice the 2,000 warm-up
  sweeps before phase A's exact solve were most of the solve and bought nothing: the Solar Amulet's held step 2
  (227,899 states, 14 wanted mods in "any one of" groups) spent 814 s on 2,000 sweeps that never settled, then
  53 s on the exact solve, which starts from its own layered plan and does not read what the sweeps left. The
  sweeps now read the residual's rate every 50 sweeps from sweep 50 and stop once it says they need more than
  4x the cap (`giveUpSlow` in `iterate`): that step 927 s -> 192 s on the same cost (141,015.487370 ex, equal to
  13 digits). The residual falls geometrically after the first sweeps (a 453-state step 1 predicted its own end
  within a sweep from sweep 200), so a craft the sweeps settle keeps its answer: the speed bench's every cost and
  every currency's spend came out the same (one plan hash moved on a tie, its spend bit-identical). The threshold
  was 4x the cap at first, then 1x: the fracture-first amulet's step 2 (Spirit fractured, 227,899 states) was
  predicted at 7,777 sweeps at sweep 100 but sped up and settled at ~1,835 (12 min); the exact solve took 1.5 min
  and moved its cost 6.5e-9 (phase A's sweeps climb from below, so a settled sweep answer reads a hair low). Bailing
  on every non-settling sweep at sweep 100 moved the bench's gnawed case 1.3e-6, so 1x it stays. Not with
  Hinekora's Lock: its rows read the moves beside it as V stands, and the lock-annul case moved 4.8e-6.
  Measured alongside (not built, for a fast mode the maintainer asked about): leaving out every omen made that
  step 4.6x faster and 3.5x dearer; stopping the exact solve's rounds early saves at most ~2x for 10-45% dearer;
  the optimal plan visits 30% of the lattice, so searching only where it goes saves at most ~3x.
- **The Omen of Greater Exaltation and the Orb of Alchemy are MDP moves** (2026-11-18, the maintainer's
  call; `twoAdds` and `alchemyOutcomes` in markovActions.ts). Both are the plain add composed: two Exalt
  draws at the orb's strength, or four base-strength draws that turn a white item Rare — the same recursion
  the step planners use (`multiDrawProbability`), and `markovGreaterExaltAlchemy.test.ts` pins them equal.
  Greater Exaltation is offered only with two slots open and never with a side omen (both untraced).
  Measured: no answer moved on the 32-craft table from Greater Exaltation; on high-end held crafts the
  plan plays it beside Perfect Exalts for a tiny saving, at up to ~1.8x the time. Alchemy moved the
  Ritual tablet 2.7% cheaper (alchemy then exalts) and one T1 Wand UP 2.6e-4 — a new action cannot raise
  the optimum, so that is phase B's evaluation stopping short (~1e-3, upward), not the move.

- **The Fracturing Orb is an MDP move, weighed at Exhaustive only** (2026-11-18, `markovFracture.ts`,
  `fractureOutcomes`). Rule from poe2db: a Rare with at least four mods, one locked at random, never on an
  item already fractured; equal odds per mod are ASSUMED and said on screen. The lock is a state axis,
  `frac`, spelt like the desecration flag (a junk side, the flagged junk, or a position's index) and
  appended to the key only when set, so every other key is unchanged; the locked mod stays counted where
  it was and only removals (`removeOutcomes`, `lightOutcomes`) skip it. Every other move keeps the
  state's lock through one encoder wrapper (`curFrac`), the same choke point canonicalisation uses.
  Carrying the axis multiplies the lattice ~4.7x (2,497 → 11,691 states on four T2 Wand mods) and the
  solve far more, so it is GATED: a solve that plays the orb at X pays at least its price there, so
  V*(X) ≥ price, and V*(X) ≤ V(X) without it — so the orb-free solve is the answer unless some state the
  orb could be played in is worth more than the orb (`fractureCeiling`). Only then is it solved again,
  and the second answer is kept only if exact and no dearer. With the orb in, symmetry canonicalisation
  is off (the lock names an index a permutation would have to carry). Measured on 36 crafts (the 32 plus
  four held Wands with four wanted mods): the largest move was 0.024% (four T2 Wand mods, 140,645.53 →
  140,612.16); the cost was 5x–30x the time on every craft past the orb's price (five T2 Wand mods
  9.1 s → 277 s). Hence the top Search effort only (`EffortLimits.fractureOrb`). Where a lock protects
  mods already landed it is large: the synthetic four-target test craft goes 716 → 337, and the replay
  agrees (`markovFracture.test.ts`). Not offered on a tablet, or while a jewel holds a crafted mod
  (both untraced).
  The simple page's "Fracture here?" panel (`src/simple/useFracture.ts`) prices the same orb with five
  solves from the held item. A lock that leaves the item unfinishable (junk locked with no room on its side)
  was priced at the plan's own start value, as if a new copy of the step's starting item were free; a split's
  step 2 and a pasted item can't make one, so the panel could say the orb "saves" on an item it might kill.
  Since 2026-12-03 such a lock never finishes there (`lockCost`, `canStartOver` in `fracture.ts`), and where
  the step could start over, or a lock's solve did not settle, the panel gives no verdict.
  From 1.0 a desecrated mod cannot be fractured and the orb needs four it can lock (patch notes 1.0.0; the
  engine since 2026-12-08, `fractureOutcomes`). The panel was not told: on a four-mod item holding the bone's mod
  it still averaged four locks, one of them the desecrated mod, and priced an orb the game refuses on that item.
  Since 2026-12-09 it asks only items with four lockable mods (`fractureCandidates`, `orbTakes`).

- **Phase B costs each plan loop by loop, exactly** (2026-11-18, `solveChainLoops` in `markovFromItem.ts`,
  `evalByLoops`, on by default). Under a fixed plan with restart terminal (the c/q renewal split of
  `evaluateClosedForm`), the chain is the same kind `chainByLoops.ts` already solves for phase A: split
  into its loops and solve each exactly. The Gauss-Seidel sweeps it replaces stopped on a per-sweep
  tolerance, from below, so they read costs a hair LOW: up to 3e-4 on the 32-craft table (the dense
  exact evaluation, `exactEvaluation`, agrees with the loops to the last digits where both ran). Exact
  costing makes equal moves tie to the last bit, so the improvement step now keeps the move in hand
  unless another beats it by more than 1e-12 relative — otherwise a plan swapping between equal moves
  never certified. The loops never look at the clock, so each policy round does. Measured with the
  Fracturing Orb, where the sweeps were the whole cost: a crit Bow from white 167 s → 10 s.
  Two more, for the orb's solve only: it is seeded from the orb-free plan (`seedFrom`, `markovFracture.ts`),
  and its phase A skips the `SWEEPS_BEFORE_EXACT` warm-up (its loops are the slow kind by construction;
  a held 5-target Bow 89 s → 15 s, a held 6-target one 330 s → 138 s with both changes). The ordinary solve
  keeps its warm-up sweeps: dropping them would move every exact-cost test in its last digits — except
  where the orb is weighed, whose first, orb-free solve skips them too (`sweepsBeforeExact: 0`, a held
  6-mod Bow 153 s → 100 s; on the 32-craft table 29 identical and three held Rares up 4e-6, the sweeps'
  low read again). A locked state's moves that remove nothing (Exalts, plain Desecrations) are copied from
  its unlocked twin with the lock appended (`actionsOf(s, twin)`; a test pins them equal to a fresh build),
  and a loop solved sparse starts from the last plan's costs. Both measured within noise on the held Bow.
  A sent plan is checked loop by loop past the dense check's 8,000 states (an orb craft is 11,691), and
  `seededPolicy` reads a plan's plain Desecration as the Echoes draw the lattice offers (`published`
  drops the omen where the plan never rerolls; that miss made a correct orb plan fail its check).

- **Phase A's exact solve works loop by loop, so it has no size cap** (2026-11-18, `chainByLoops.ts`,
  `sparseSolve.ts`). One dense matrix per plan was n² doubles, so the exact step stopped at 8,000 states
  and a held six-mod Wand (15,552) swept for 18 minutes to a bound. A fixed plan's chain is mostly a DAG:
  split into strongly connected components (iterative Tarjan, so a deep line cannot overflow the stack)
  and solved in reverse topological order, each loop sees its exits as constants. Loops up to 500 states
  go dense; bigger ones go to restarted GMRES(60) with ILU(0), and its answer is used only when the TRUE
  residual ‖b − Ax‖ is under 1e-13‖b‖ — a loose iterative answer would move costs, which the old-vs-new
  table forbids. If it does not settle, a loop up to 8,000 states is solved densely, else phase A falls
  back to the sweeps as before. That fallback is real: a synthetic 3,000-state ring leaking 1e-4 a move
  never reaches 1e-13 (the residual floor is ~eps·‖A‖‖x‖/‖b‖, and its x is ~1e4·b), so it goes dense; the
  craft loops measured settled in 44–94 iterations. The tests assert `stats.sparse` so a sparse path that
  quietly falls back cannot pass. The sweep budget before it is 2,000 flat: it grew as m² only because a
  dense round cost m³/3. `EXACT_PHASE_A_MAX_STATES` now caps only the server's dense check of a sent plan.
  Not done: the same loop solve for phase B's bone-lattice evaluation (it would move answers slightly
  toward exact, so it needs the maintainer's call first).
- **A loop GMRES(60) stalls on gets a deflated solve before any fallback** (2026-11-18, `solveDeflated` in
  `sparseSolve.ts`). A player's held Quarterstaff (T1 fire, cold and lightning, wanting four T1 suffixes
  with Serle's Triumph) has a plain plan whose chain holds one 53,817-state loop. GMRES(60) + ILU(0) stalled
  at 4–7% of ‖b‖ (even with no stall rule, through 20,000 iterations), the loop is far past the dense
  fallback, and phase A swept toward its 10M cap: hours, the home page's bar stuck at 42%. A full sparse
  LU (SuperLU, on the dumped loop) did not finish in 10 minutes. What works: GMRES with a restart of up to
  200 (about 128 MB of Krylov vectors) and a two-level preconditioner, ILU(0) then a Galerkin correction
  along the all-ones vector. A loop that rarely exits is nearly singular in that one direction (every
  state's cost rising together), which ILU(0) cannot see. It settles the loop in ~400 iterations, 11 s, on
  the same true-residual (or backward-error) test as `gmres`, so it is exact to the same standard; restart
  200 without the correction took 14 s, restart 100 with it 32 s. `solveBigLoop.test.ts` pins it with no
  pre-sweeps (it falls to a bound without it).
- **A gated solve past `REACHED_STATE_CAP` (500k states) gives up, and the plan without the moves stands**
  (2026-11-18, `tooBig` → `gatedTooBig`, markovGate.ts). The same Quarterstaff's second solve, with the Omen
  of Whittling and the Fracturing Orb, fell back to untracked levels and still reached 1.7M states in 13
  minutes, its moves rebuilt on every read, and ran out of memory at node's default 2 GB. The biggest craft
  measured with the moves, a fractured crit Bow, reaches 236,563, so 500k (was 2M) leaves twice that. At
  1M the Quarterstaff gave up in 469 s at a 1.7 GB heap, and in Chromium the page died of a V8 OOM near
  1.8 GB committed in one worker; at 500k it gives up in 218 s at 961 MB. The answer is exact for what it
  weighs and the UI says a cheaper plan may exist (copy-audit 118).
- **With the Fracturing Orb, the solve is split at the fracture** (2026-11-19, markovSplit.ts). A lock never
  changes and the orb never plays twice, so the lattice falls apart by `frac` code; a piece is left only by
  starting over. The unlocked part is solved with the locked states closed off, each locked piece alone
  (starting over priced by that solve), then the unlocked part on the pieces' values; starting over is then
  priced again by secant steps until it settles (its value is concave in the price given, slope under 1, so
  the steps stay above the answer), and a last solve opens the locked states the plan walks through so the
  route is whole. Why: in one piece the held Quarterstaff's 388,179 states needed ~1.3 GB of moves; past
  `MOVE_BYTE_BUDGET` 221,110 of them were rebuilt on every read, and `canFinish`'s sweeps never finished. Split,
  it is 54,958,186.30 against the one-piece 54,958,186.69 (solved with a 4 GB budget in node, 242 s), in
  291 s under a 0.3 GB heap; a held Wand 9,301,303.81 both ways. A piece too big, or one that falls back to
  untracked levels (its keys spelled another way), hands the craft back to the one-piece solve.
  `splitAtFracture: false` solves in one piece (tests, measuring); a greedy search's rounds and a plan sent
  to be checked always do. `MOVE_BYTE_BUDGET` went 600 MB → 1.5 GB the same day, the maintainer's call: a
  crit Bow from white weighing both gated moves counts ~622 MB of moves and fell to untracked levels
  (4,870,645 against 4,329,920); a Chromium worker held 6M move-shaped objects over 2.4 GB of typed arrays.
- **A pass's locked pieces can be solved side by side** (2026-11-19, `pieceRunner`, markovSplitLanes.ts). The
  pieces of one pass read nothing of one another, only the start-over item's price, so each is a plain spec
  (code, seeds, that one key and value) and answers a plain outcome, merged in the pieces' order. The solve
  stays synchronous: the solving thread blocks on `Atomics.wait` and lanes answer through shared memory
  (length, then a buffer it posts them), since a blocked thread receives no messages. Node: worker threads
  (markovSplitNode.ts). Browser: lanes nested in the solve worker, started and loaded before the solve
  (splitLanes.ts), only on a cross-origin-isolated page (`SharedArrayBuffer`; the headers are the Deploy section's
  2026-11-19 bullet). A browser that ignores them (Safari, which has no `credentialless`) solves one piece
  after another as before. Lanes: cores − 1, 3 GB each
  after 2 GB kept back, at most 4, none under two. A lane that dies mid-piece (an OOM) is not seen by the
  blocked thread: in node the split then waits for good; in the browser a cancel still ends everything.
  Handing each piece only the start-over item's value, not the whole first solve's, was checked bit for bit
  against the old loop on markovSplitLanes.test.ts's crafts.
- **A split keeps its pieces built between passes** (2026-12-03, `Built`, markovSplit.ts; `onBuilt`,
  markovFromItem.ts). Step 4's passes (pricing starting over again, secant steps on that one number) change
  only the prices on each piece's unopened states (`Envelope.upper`), never its states or moves, yet every pass
  built every piece and the unlocked part from scratch: building was 10.8 s of a T1 Wand's 16.1 s step 2 able
  to start over. `solveFromItem` now splits at `moves.seal`: everything before builds, `solveBuilt(upper)` after
  reads the build and never writes it, so a kept piece re-solved is the fresh solve, bit for bit
  (markovSplit.test.ts compares the two, policy and route table included). The first unlocked solve is the same
  lattice as step 3's and is kept too. Kept up to `REUSE_BYTE_BUDGET` (1 GB of moves) in the solving thread and
  in each lane; a lane is handed the pieces it solved last pass (`laneOf`), which changes no outcome, only
  whether it is built again. Measured on the shipped sheet, one thread, a white Shrine Sceptre (6 T1): step 2
  able to start over, prefixes first 1,759 s → 1,185 s (same 200,824.92 ex); suffixes first, the solve without
  bones 1,723 s → 491 s (same 1,292,878.58 ex); T1 Wand 16.8 s → 7.7 s. What is left is each piece's first
  build, the gate's try with every level tracked that comes back too big (~160 s on the Sceptre), and step 5.
- **A split whose orb locks nothing hands back its first solve** (2026-12-06, `wholeIfUnsplit`/`asWhole`,
  markovSplit.ts). On a held item that cannot start over, a lock the orb could make on the way may be junk (a
  dead item), so the orb is never weighed (`worthWeighing`) and the split's first solve reaches no locked state.
  The split then gave way and the caller built the very same lattice again for the one-piece solve: a held
  3-mod Boots' step 2 built its 54,020 states twice (~15 s each). Where that first solve opened every state it
  holds (`unopened: 0`, new on a piece's result) the envelope changed no state, move, value or plan, so it is the
  one-piece solve; the split returns it with the envelope's fields dropped and `plainValues` as the one-piece
  solve keeps them. Not taken where a play-out or a caller's `onBuilt` is asked for (the first solve is made
  without them), nor without Whittling (the whole lattice is built at once, locked states
  included, and left unopened), nor for the `whittleAfterFracture` retry (its caller does not solve in one
  piece). markovSplitWhole.test.ts compares every field with the one-piece solve. Quick suite on the pinned
  sheet: every cost, plan and per-currency spend identical; held step 2s about halved (4-mod Boots 91 s → 41 s).
- **A split whose plan never fractures answers with its last pass** (2026-12-07, `joinedAsWhole`, markovSplit.ts).
  Step 5 (the whole plan's solve) opens the locked states the plan walks through; where it walks through none, its
  envelope is step 3's (the unlocked part, every locked state unopened and priced by the pieces), so it built the
  same lattice a third time to answer the same values. On a step 2 able to start over that is the usual case: the
  orb is weighed (a junk lock can start over) and the plan does not play it. The 3-mod Boots' prefixes-first step 2
  spent 24 s of 91 there. The last pass's joined solve is read as step 5's instead, where it has a route table
  (exact, `keepRoutes`) and no play-out or caller's `onBuilt` is asked for; the fields that differ are its
  `plainValues` (put back as step 5's options keep them, `keptValues`, shared with `asWhole`) and `policyNext`
  (step 5's empty seed list adds it: the route table's own arrays). markovSplitJoined.test.ts compares every field
  with the split that solves step 5. Quick suite on the pinned sheet: every cost, plan and per-currency spend
  identical, 997 → 877 s; start-over step 2s 29–37% faster on interleaved medians (3-mod Boots prefixes 88 → 63 s).
- **A split writes a plan down only once its passes have settled** (2026-12-28, `planLater`/`unwritten`,
  markovFromItem.ts; `Built.written`, markovSplit.ts). Where starting over is priced, the locked pieces and the
  unlocked part are solved again every pass (8 on the T1 Sceptre's suffixes), and each solve wrote out its whole
  plan (policy, route table, landings, walked route), which only the last pass's reader ever looked at. A pass now
  hands back its values and `write()`, called once the price of starting over has settled; in a lane the
  `written` message does it. Taken only for an exact answer with no Lock in play, everything else writes at once.
  Writing a plan also puts each offer's tied outcomes back in the order the start sees them, in the move store the
  next pass reads, so the light path does that too (`sortOffer`): dropping it changed no answer in the tests, and
  why it does not is not traced, so it stays. `write()` reads the build: it goes with it, and a plan whose build
  was let go is solved again. With it, a result's walked route (`nodes`/`edges`) is made when read
  (`withLazyGraph`), and which states can finish is remembered per build and goals (markovReachMemo.ts). Every
  cost, plan and per-currency spend identical; the T1 Sceptre's start-over step, suffixes first, 128.7 → 117.4 s
  (medians of three interleaved runs, one thread); its other steps and the small crafts about the same.
- **The whole plan copies the moves the passes built** (2026-12-08, markovPriorMoves.ts, `priorMoves`/`onMoves`).
  Where the plan fractures, step 5 opens the locked states it walks through and builds that lattice afresh, round
  after round (`WHOLE_PASSES`) while its plan steps onto a locked state left unopened. Every move it built had been
  built already: the unlocked part's and the pieces' by the passes (kept in `Built`), and a later round's by the
  round before. On the 4-mod Boots' prefixes-first step 2 able to start over, two rounds of ~85 s each, ~40 s of each
  computing moves (`actionsOf`) the passes had computed. A state's moves are a function of its key and the craft's
  action space (the reason `moves.firstOf` may build a state's moves again on read), so they are copied as
  `compileMoves` would make them: the same rows and odds, each move's destinations looked up in the same order (so
  the lattice is numbered as a fresh build numbers it), a Lock move's pool set to its own state's new number, and a
  weighted offer's candidate block (`atomBlock`, self-describing) carried with its odds. The solve's cheapest move
  and widest offer are noted from the copies as from a fresh compile. A state a prior left unopened (`unopened`) is
  never copied from it. Only with an envelope's `only` (where no twin's moves are kept), and the priors are let go
  once the build copying them is built (`PriorBuilds.release`), before its solve; a round's own build is kept for
  the next only within `REUSE_BYTE_BUDGET`. markovPriorMoves.test.ts and src/lib/priorMoves.test.ts compare every
  field with the fresh build (`copyBuiltMoves: false`), on a real Wand with bone offers, the orb and the Lock too.
- **A state a policy never ends from costs Infinity** (2026-12-03, markovEndless.ts). The closed-form
  evaluation solves a linear system per policy; states whose moves only lead to one another make it singular,
  and rounding hands the solver a pivot near 1e-16 rather than 0, so it answered with garbage. The solve with
  bones on a white Shrine Sceptre's suffixes-first step 2 able to start over is seeded from the plan without
  bones; that seed held such a loop, 12,035 states came back negative, policy iteration chased them and the
  step was priced at −4.7×10^18 ex (`exact`), which the page's second round would have taken as cheaper. Now
  those states are found first (one walk back from the ends) and set to Infinity, a negative cost is never
  read as settled, and `cheaperStage` never keeps a negative step. The same sub-solve gives 1,912,961 ex, what it
  gives unseeded.
- **A finished solve's result must not hold the solve** (2026-11-19, markovStateTables.ts). `plainValues.canon`
  was a closure made inside `solveFromItem`, and V8 gives all of a function's closures one shared context: so
  a result kept for its values kept every move of that solve. The split holds its first solve to the end, and
  each piece's outcome was a tuple per value and a key array per state. Measured on the held Quarterstaff
  (Whittling after the fracture, one thread, node's default 2.2 GB heap, gc'd between pieces): before, 319 MB
  held after the unlocked part and +57–78 MB per piece, and the run died of a heap OOM in its seventh and last piece;
  after, 19 MB, then +2–45 MB per piece (166 MB after all seven), and the whole craft finishes (10,049,215.188594617, bit for bit). So
  the growth across pieces WAS leftovers, not only bigger pieces. The peak is now step 5's one solve (223,194
  locked states opened): 1.86 GB gc'd right after it, of which the answer is 395 MB; why the rest is still
  held at that moment, and let go once the split returns, is not traced. Now `canon` is made by `canonFor`, outside
  the solve (markovStateTables.test.ts holds a callback the solve's closures read and asserts it is
  collected); step 1 is read down to its entries and two values (`solveUnlocked`); each joined solve is
  dropped before the next solve; a piece answers `keys` + `values: Float64Array` + `next` as index arrays
  over its own keys (`policyNext` is the route table's own `outStart`/`outTo`). Inside a solve, `opened`,
  `touched` and `depthOf` are typed arrays that grow with the lattice (`StateBytes`, `StateInts`) and the
  route table's outcome lists grow typed (`GrowList`): every order a sum or a tie reads is unchanged. The
  string keys and `idxOfState` were left: ~80 B a state against the ~4.5 KB of its moves.
- **Whittling only after the fracture, as a fallback** (2026-11-19, `whittleAfterFracture`, the maintainer's
  call). Both gated moves are always weighed together; where the split solve with every level tracked is too
  big, the craft is split again with no Whittled Chaos before the fracture, and none while a mod from before
  it is still on the item (`McState.unknown`, spelt `?` after the fracture code, cleared by `holdsUntracked`).
  Before the fracture no level is read (`lo` stays 0), which is what shrinks the unlocked part: on the held
  Quarterstaff that part grew to 1.79M states with the levels. The answer is exact for that rule and says so
  (`whittledAfterFracture`, copy-audit 119); a plan that whittles before the fracture may be cheaper. The
  replay tracks the same flag, and the route never shows junk levels where the rule reads none. Not yet: the
  server's check of a sent plan (`seedOnly`) solves in one piece without the rule, so such a plan is not
  certified there.
- **Dead locks, and where the orb is weighed** (2026-11-19, `lockedDead`, `worthWeighing`). A fractured item
  whose lock can never be in the finished item (a target locked below its tier: `isAccepting` needs
  `blocked === 0`) gets only the start-over move; so does locked junk, even with a spare slot (the
  maintainer's call: `junkLockRestarts` discloses it where a spare slot could have kept it). Where the craft
  cannot start over, a dead lock is a dead end, so a Fracturing Orb that can land on one is never played and
  is not offered: on the held Quarterstaff each piece is entered from 232 items instead of 35,068. Measured
  Fracturing alone: 282 s → 256 s (dead moves) → 242 s (entries), the same 54,958,186.30; a piece still walks
  everything after its lock. With Whittling after the fracture the craft is 10,049,215.19 exact (2,272 s in
  one thread: 58 s before the fracture, 7 pieces at 184–323 s each, up to 3.5 GB, the whole plan 379 s).
  A split piece also gives up as soon as the states it has FOUND pass the cap (it opens all of them), and is
  never solved again without its level buckets (that answer was thrown away): 620 s → 134 s to reach the
  fallback. Every piece spec carries the craft's start value: without it a craft that cannot start over read
  every piece as having no answer.
  With Whittling, the held Quarterstaff's unlocked part alone reaches 1.79M states, past every budget: open.
  The two moves are always weighed TOGETHER (the maintainer's call, 2026-11-19): a fallback that weighed each
  alone and kept the cheaper was built the same day and taken out — too big together goes to the greedy
  search with both, never to one move.

- **The simple page and the solve server run the POLICY solver** (2026-11-17), as every effort preset of
  the main app has since 2026-08-28. They passed no `solver`, so they got value iteration for phase B and
  missed the bone-free seed (`markovBoneFree.ts`), which only the policy solver takes: a three-mod boots
  craft 15.9 s → 0.6 s, same answer.

- **A fixed policy is costed in CLOSED FORM, not iterated to.** Iterating it was the whole cost of a
  solve, structurally: with a free base ~98% of states restart, so `V(s) = restartCost + V(start)`
  almost everywhere and the chain contracts at r ≈ 1, where a residual under `tol` still leaves an
  error of `tol/(1−r)` and `1/(1−r)` is the expected attempt count. Loosening `tolerance` is NOT the
  escape — measured, it moved one craft 74.4s → 0.8s and its answer 4,753 → 35,417. Instead
  `evaluateClosedForm` solves the renewal on the restart-ABSORBING chain: `c(s)` = cost until
  goal-or-restart, `q(s)` = P(restart first), then `V(start) = c/(1−q)` and `V(s) = c(s) + q(s)·V(start)`.
  Restart states are TERMINAL there, and they are 98% of the lattice, so the chain that actually
  propagates is the thin spine. Measured: 3-target T1 60.1s → **2.3s**, 4-target T2 74.4s → **4.8s**,
  and a 6-target T2 craft that ran ~1,000s to a ceiling now returns `bound: 'exact'` in **292s**.
  Offer actions (a Desecration's three draws) reorder by V, so their ordering is FROZEN per evaluation
  and re-sorted by the next improvement round — otherwise c and q are not linear. `iterativeEval: true`
  keeps the old path runnable, and the differential test against it is what licenses the fast one.

- **`maxIters` is on the effort ladder as `maxSweeps`, and must reach BOTH solve paths.** It was a
  hardcoded 100,000 the ladder could not touch, which made the top preset a lie — on a craft that
  exhausts its sweeps the clock never binds, so "several minutes" bought nothing (measured: a 6-target
  T1 craft ran 1,035s and stopped on sweeps). `withSweepLimit` in `solve.ts` is a helper, not a spread
  at each call site, because the first version wired only the lab path and every test stayed green;
  only the behavioural test in `solve.test.ts` (one sweep must NOT converge) catches that.

- **Value iteration can fail to converge, and the result says so.** `MarkovResult.converged` is false when VI hit `maxIters` (100k sweeps). Because VI 0-initialises and climbs, an unconverged `expectedCost` is a strict **lower bound** — render it as "≥ x", never as a point value. This is not hypothetical: an unomened armour desecration lands one specific mod about 1 in 121,510 times, and VI's convergence rate is governed by exactly that probability, so it exhausts the cap and takes ~6s.

- **Read `bound`, never infer the inequality from `converged`.** A from-item solve truncates UPWARD
  (render "≥ x"); a from-white solve truncates DOWNWARD (render "≤ x"). `formatBoundedCost` in
  `src/lib/currency.ts` is the only place that turns the field into a sign. Guessing the direction
  prints the most precise-looking wrong figure in the app.

- **An unconverged MDP's policy GRAPH is not just imprecise — it may not reach the target at all.**
  The graph is the state closure under whatever policy VI had when it stopped. At the Standard effort
  a 5-target craft yielded 14 states spanning depths 7→4 with the goal (depth 0) absent. `converged`
  covers the *number*; `PolicyGraph` separately checks `nodes.some(isGoal)` and refuses to draw a dead
  end as "the optimal policy". Thorough reaches the goal on the same craft. See docs/validation.md.

- **`visitRate` ranks a state by SUCCESS, not by frequency — plain visit counts rank the failures.**
  With a free base ~98% of states choose "start over", so they are entered constantly while all
  showing the same action and the same cost (they share V(start)). Ranked by raw frequency, a real
  6-target T2 craft filled its default view with ten boxes, nine reading "Start over with a new base ·
  2,132 div" — faithful and useless; the spine sat below 99% behind 89 boxes. So `markovFromItem`
  multiplies expected visits by P(reach the goal from here): a restart-only state has no route onward,
  scores 0, and leaves. Restart edges are still DRAWN from surviving states — they are the back-arrows,
  and how often a step throws you back is the thing a player most needs. Don't "simplify" this back to
  one pass.

- **`distanceToGoal` lives on the node now, not in engineMap.** There were two copies of that
  expression and they disagreed the moment rarity entered it, which would have drawn the solver's
  forward steps as steps backwards. And the route walk only steps to states the craft can be FINISHED
  from: a from-white policy scraps and restarts for most outcomes, so plenty of states have no forward
  move at all, and following the likeliest edge walked into one and stalled.

- **EVERY GRAPH IS `routeFrom(table, root)`** (markovRoute.ts, 2026-09-11). The solve ends with ONE pass
  that settles the move, its average cost and its realized outcomes for every state into a
  `RouteTable` — plain data, so it survives the worker's structured clone — and the craft's own graph
  is the walk from its start. Proven equal to the walk it replaced, node for node, on five crafts
  (restart, offers with Echoes, 7 goal states, Magic) before that walk was deleted. From any OTHER root
  the route ENDS where the policy starts over: the white base is one `isRestart` terminal carrying
  V(white), never walked, always kept by `pruneToCoverage` (its visit rate is zero by construction, and
  every start-over arrow lands on it). **The visit-rate cut is "restart edges, or edges INTO the restart
  state"** — identical to the old rule from the craft's own start, and it keeps an edge back into a
  BOUGHT root (annulling junk off again), which is a revisit, not a restart; with restart priced out a
  real Wand route returns to its root and must count above one. `keepRoutes` attaches the table only to
  an EXACT solve (a bound's policy is not the optimal one), and solve.ts asks for it on from-white Lab
  solves only. **No worker session instead**, deliberately: cancelling is `terminate()`, both tabs share
  one worker, so cancelling any later solve would kill the session behind the Lab result on screen and
  a route click would queue behind a running solve. If the table ever gets too heavy to ship, that is
  the fallback — same table, same `routeFrom`, only where it lives changes. **`routeFrom` runs its visit-
  rate passes over typed position arrays**, every sum in the order the Map version took it: the first
  build took 3.0 s per route on fubgun's staff, now 175 ms median / 228 ms max across all 77 of its
  starting items, bit-identical on 188 roots. Every staff route runs the full 1,000-sweep cap — the
  "settle in tens" claim was wrong for big routes — and converging them properly was measured and
  rejected: it changes nothing drawn (TODO 22).

- **"WHICH OF THESE SHOULD I ALREADY HAVE?" IS A TABLE LOOKUP, NOT 2^n SOLVES** (2026-09-09). Value
  iteration solves every state in the lattice, and "a clean item holding exactly these targets" is one
  cell of it — `bareCost` had been reading out a single cell that way since it shipped. `holdings`
  reads out ALL of them, so a six-target craft answers 64 shopping questions for free and `bareCost`
  is now literally the empty entry rather than a second computation that could drift from it.
  Differentially tested: each single-modifier row equals an actual `markovFromItem` solve from an item
  holding that modifier, to 6 decimals. Without that check it is a plausible-looking number nobody
  computed.
  **A modifier already on the item CAN leave you worse off than an empty base — by 0.03% to 0.20%.**
  It happens on most crafts (6 of 7 synthetic, every one of fubgun's real items), because the mod
  occupies a slot the rest of the craft needs and is cheap enough to roll that having it saves
  nothing. The first version of this panel called that a TRAP and the commit called it "the difference
  between paying for a head start and paying for a handicap"; the measurement said two orders of
  magnitude less than that, so the panel prints the percentage instead of the adjective and the copy
  is "worth nothing, don't pay extra", not "avoid". See docs/validation.md 2026-09-09.
  **The effect that IS large is the back-loading**, which docs/validation.md already found on
  2026-09-03: five of six modifiers already on the item saved 97% on one real Helm and 27% on a real
  Ring, so "the last mod is everything" is a property of which mod is rare on that base rather than a
  rule. That spread is exactly why the table shows the best set at each SIZE.
  **Two positions in one holding can print identically** — 8 base/text collisions in 0.5.0, all the
  `ItemFoundRarity` prefix/suffix pair, which an item can carry at once. `mapMarkov` appends the side
  on collision only; a policy-graph box shows one position at a time and never had to care.
  **The best PAIR is not the best single plus the next best** — they compete for the same three slots
  — so `buyAdvice` picks the cheapest set at each SIZE rather than ranking modifiers and stacking
  them. `startingItem.test.ts` pins that with a fixture where the two disagree.
  **WHICH CELL A SET OF MODS IS READ FROM is `startCandidates` (markovStarts.ts), and each rule was a
  wrong read first** (2026-09-11). Reading `s0.rarity` was a shipped bug — a from-WHITE craft got ONE row
  (a Normal item holds nothing) and the panel never appeared on the Lab. Rows now come from the Magic AND
  Rare rungs; **Magic rows hold only normal-pool targets** (below Rare only Transmutation, Augmentation
  and Regal add a mod, and an Essence converts to Rare as it adds). **Size counts SLOTS**, at most one
  member per slot — a Cold-or-Lightning slot plus Cast Speed read as 8 rows, including "Cold + Lightning"
  as a two-mod step and Cold and Lightning as two items at one cost; there are 4. **A desecrated-pool
  target is read at its own FLAG cell** (`flagTarget(i)`): only a Desecration places one, and it marks
  what it places, so the unmarked cell is unreachable and priced an item that could still take a bone.
  Two such targets on one item are skipped — the lattice carries those states (see the `conflicts`
  note in markovFromItem.ts), no route reaches them. `buyAdvice` reads the RARE rows only. `bareCost`
  keeps its own read at `s0.rarity` — different question, and `ItemWorth` is built on that meaning; it
  equals the empty Rare row only on a Rare start. Pinning that split needs `restartCost > 0`: at the
  default FREE base the two reads agree to the exalt, so the obvious test passes against the wrong code.
  **TWO PANELS, TWO QUESTIONS, TWO SOLVES.** `WhatToBuy` stays on the Item tab: what holding some
  targets saves on an item you KEEP, from a solve with no restart. The Lab's `StartFromItem` asks what an
  item is worth to BUY INSTEAD of a white base, from the from-white solve, which may bin it and start
  over — **the player's call on 2026-09-11**, because a bought item's price is spent either way, so the
  cheapest honest plan still starts over when repairing costs more than a fresh craft. Restart makes
  the rows smaller (measured on a 4-target Wand: three-of-four saves 18% there against a held Rare's
  37%); both are right for their own question. **The first white base is NOT in `expectedCost`** — only
  the restart action charges `restartCost`, for ANOTHER base — so crafting from scratch costs
  `restartCost + V(white)` and **worth up to = `restartCost + V(white) − V(item)`, never below zero**
  because restart is a move in every state. `restartCost` is echoed on the RESULT, since the Base cost
  field can change after the solve. poe.ninja prices no item with specific mods, so the panel takes a
  typed trade price per row; changing k or a price re-reads the one solve. **Rows stay in finishing
  order — never re-sort on a typed price** (it sent the row to the top on its first digit and the price
  seemed to vanish, reported 2026-09-11); `bestStart` tags the cheapest total instead. **Price boxes are
  `type="text"` read by `parsePrice`**, not `type="number"`: Chrome's number box dropped the comma of
  "0,5" and read 5. Same reason `FrontierView` sets `freeRestart={false}` on the Item tab.
  **It is its own Card on every Lab craft, open by default** (hide remembered under
  `poe2htc.startFromItem.hidden.v1`), and **when the solve is not exact it SAYS SO rather than
  vanishing**, with a one-click **Compute again at {`nextEffort(ranAt)`}** — stepped from the effort the
  solve RAN at, not the dropdown, and passed into `compute(effortId)` rather than read from its closure.
  A solve that ran out of clock or sweeps before it had any number carries `stoppedEarly`, so the panel
  never string-matches `reason`; every other failure is about the target, and the panel stays silent.
  The case is common: three T1 prefixes on a Wand returns `bound: 'lower'` at Standard. Raising effort
  IS the fix — that craft needs **~2.3M value-iteration sweeps and ~262 s**, inside Exhaustive's
  20M/900s cap and far outside Standard's 100k. And the floor is not a usable estimate: **5.08e6
  against a true 2.33e7, out by 4.6x**, which is why no table is drawn from it.
  **The table takes ONE unit for the whole view** (`pickUnit` over its largest row, then `formatIn`).
  `formatCost` picks per value and its own comment says it is for "a single number with no sibling
  values to stay comparable with" — used per row it printed a real table as "123K div / 120.6K div /
  4,781 chaos". Percentages under 0.01% render as `<0.01%` rather than `0.00%`, which looked like a
  bug beside the claim it was supporting.
  **A MEASUREMENT THAT SAID OTHERWISE WAS MY OWN BUG.** `MarkovOptions` takes `maxIters`; the effort
  ladder calls it `maxSweeps` and `withSweepLimit` (solve.ts) maps one to the other. A probe passing
  `maxSweeps` straight to `markovFromItem` silently got the default 100,000 at every rung, which
  looked exactly like "more effort changes nothing" — and was written up as such before the option
  name was checked. When a sweep over a limit returns identical numbers, suspect the knob first.
  `WhatToBuy` and `StartFromItem` both refuse to draw the TABLE unless `bound === 'exact'`: a table of
  bounds compared against each other is worse than one bound, because the differences between them are
  not bounded by anything (the `ItemWorth` rule). Every row assumes NO junk in the other slots, so a
  real listing costs at least that to finish — both panels say so.

- **A from-white craft with a bone priced is solved WITHOUT bones first, and that plan seeds the solve
  with them** (2026-09-24, `markovBoneFree.ts`, `markovSeed.ts`, TODO 20). Any plan without Desecration
  is proper in the lattice with it (the flag gates only bones), so its closed-form value is a valid
  phase-B seed, and policy iteration then only has to find where a bone pays — the same door
  `heuristicSeed` opens, with a far better guess behind it. `projectPlan` reads the other plan in this
  lattice's states: positions matched on the mod ids they hold (carved-pool siblings exist only with
  bones, and order may differ), a flagged state or one with an extra position filled left to the
  guessed policy. Measured interleaved (validation.md): identical exact costs, 2.5–9x faster on the bone
  table, ~4x on the Aldur staff, and Amulets / Rings / Wands 5×T2 settle at Standard. Only where bones
  are `optional` (`boneRole`, known before solving — a `required` bone has nothing to seed from) and the
  craft can start over. **The guessed seed alone does NOT do this**: `heuristicSeed` on the same crafts
  was never faster and lost Body Armour and Wands 5×T2 outright. If the seeded solve still runs out, the
  plan without bones answers as a CEILING (`lowerCeiling`, `withoutBones`): playable, so bones can only
  lower it. Its clock is its own, the same as the solve with bones, and the bar gives it the first 75%
  of the model's span ("Solving it without Desecration first…").

- **A low roll beside the mod that fills its slot is junk, not a refusal** (2026-12-29, `isAccepting`, markovState.ts). `blocked`
  means a wanted mod below its tier, and any of it used to refuse the item. An essence's copy excluded no rolled mod of
  its family until 2026-12-31, so Fire Resistance at tier 8 and the essence's Fire Resistance can both be on a ring asked
  for "Fire, rolled or from an essence": everything asked for is there, and the plan still paid to take the low one off. It
  now counts against its side's free slots, by position. The state still holds it as `blocked`, so its family stays out of
  the pool and an Annulment can still hit it; only the goal test changed, and the goals reach Rust as a flag array, so
  Rust needed no change. An unfilled slot still fails the slot test.
  **A Flux finish keeps the old rule** (`fluxTurns`, markovFromItem.ts): it needs no low roll of any resistance it could turn
  (the orb picks one at random) nor of the one it makes. The second half is caution: whether a Flux works where the wanted
  resistance is already on the item is untraced. Allowing it would take a further 4 to 13% off the Flux crafts measured.
  **Everything that asks "is this finished?" has to agree**: carry.ts (`endingsOf`) returned no endings at all when it could
  not describe one, which un-carried a whole step 1, and the overlay's `done` / `restAllowed` said the item was not done.
  73 solves over 16 crafts against the build before: none dearer, all exact; a one-resistance step 1 about 8.4 to 3.3 ex,
  two-part boots and rings 1 to 11% less.
  A cheaper plan can also be a longer one: the speed boots example's suffix-first step 2 went from 241 cards to 3,942, since
  repairing the item now beats starting over. "Show the whole plan" then takes about 4 s in Chromium (737,585 elements) and runs
  jsdom out of memory, so `flows.examples.test.tsx` 19 opens the caster wand's plan instead.
- **A Perfect Essence or liquid emotion whose own side is full takes one of THAT side's modifiers** (2026-12-31,
  `perfectEssenceOutcomesTs`, `perfect_essence_outcomes` in space.rs, `perfectEssenceProbability`), each unfractured one as likely
  as the next, whatever the other side holds. The maintainer tried it in game: a Perfect Essence of the Body on a Rare with three
  prefixes and a suffix replaced a prefix. That was one try: it settles the side, and the even odds within it are the game's own
  "random". Emotions carry the same text and were not tried. The other side's Crystallisation omen makes no room there, so that
  stays off. Until then the move was offered only where every removal left room (2026-12-29), and before that a full side took an
  omen, which emotions don't have. 24 random crafts with a Perfect Essence modifier: 23 cheaper, up to 24%, none dearer. A Ruby wanting Attack Damage and the emotion's Life on Kill went from 46.76 to 9.31 ex. `GameEmulator` plays emotions now, except
  Contempt and Ferocity. Tests for both: `audit/finishedItems.test.ts`, which reads each finished item by hand.

### The linear solves in Rust, beside the TypeScript (2026-12-15)

The maintainer asked for a Rust version of the solver, the TypeScript kept beside it so the two can be compared
("both should give the same EXACT results, and also the same steps"). The first piece ported is the linear solves:
`solveByLoops` (chainByLoops.ts, Tarjan's loops), `solveDenseInPlace` (denseSolve.ts) and `solveSparse`
(sparseSolve.ts: ILU(0), GMRES, the deflated solve). They are pure numbers over typed arrays, so they cross into
WebAssembly with a copy and nothing else. The crate is `packages/optimizer-rs`; `npm run build:rust`
(tools/rust/build-kernel.mjs) builds it and writes the module, base64, into `rustKernelWasm.ts` with a hash of the
sources. **The built module is committed**: the server's deploy and Vercel have no Rust toolchain, and a
`rustKernel.test.ts` case fails while the hash is stale. This is not the abandoned `C` branch, which rewrote the
engine whole; here each function is a line-for-line port of one TypeScript function, swapped in behind
`linearKernel.ts`.

- **Same bits.** IEEE-754 f64 arithmetic is exact to the standard in V8 and in WebAssembly, and neither fuses a
  multiply and an add, so the same operations in the same order give the same doubles. The one operation the
  language leaves to the engine is `Math.hypot` (GMRES's rotations): the module imports the host's own, so it calls
  exactly what the TypeScript calls, in whichever browser. No hand-written SIMD: it would reorder sums. The compiler's
  own `simd128` (`.cargo/config.toml`, 2026-12-15) vectorises only where the bits stay the same: every A/B is
  unchanged with it, ~5% on the quick suite. (A hand-vectorised `exactKeep` moved costs by ~1e-13 and gained nothing.)
- **The switch.** `chooseKernel('ts' | 'rust')` sets it for the thread; the solve worker takes the page's pick
  (`src/lib/solverKernel.ts`: `?solver=ts|rust`, kept in this browser) with every request, and the split's lanes
  are handed their thread's in the `context` message. Default: Rust. Where WebAssembly cannot run (a browser that
  turns it off), `chooseKernel` falls back to the TypeScript, so no solve fails for want of it.
- **Checked.** `rustKernel.test.ts` compares the two bit for bit on built chains: single states, dense loops,
  sparse loops from zero and from a guess, rows past `sortRow`'s 64, a ring that leaves one time in a million, the
  deflated solve on its own (GMRES rarely hands over to it), singular and NaN chains, dense solves with −0.
  Mutations caught: reversed sums in the dense back-substitution and the deflated correction, a dropped `f === 0`
  skip, `hypot` as `sqrt(a² + b²)`, a restart of 59, the guess rule, an unstable sort of long rows. Survivors: a
  commuted add (equivalent) and GMRES's stall threshold (no small chain stalls; the bench's big loops do).
  `src/lib/rustKernelCrafts.test.ts` solves Amulet crafts with each and compares the whole results. The speed
  bench takes `KERNEL=ts|rust`: on the quick suite (41 rows, 2026-12-15) every cost, plan and spend per currency
  was identical, all 44 moves covered.
- **Speed.** On their own the Rust solves run 2 to 4 times faster than the TypeScript (built chains, medians of
  3: tiny chains 0.24x the time, dense loops 0.37–0.53x, 5,000- and 30,000-state sparse loops 0.44–0.48x). But
  they are a small part of a craft: in a held 3-mod Boots' step 2 they took 1.0 s of 19 s, and 0.5 s in Rust.
  Most of a craft's time is building the moves (`actions`, `compile`) and the sweeps, which are next to port for
  the Rust to pay off on whole crafts. Whole crafts, esbuild bundles, TypeScript and Rust run side by side in 3
  pairs (boots3 + boots4, all steps, pinned prices): Rust faster in every pair; boots4 prefixes step 2 able to start
  over 193.2 → 185.9 s median (−3.8%), suffixes 105.1 → 102.3 s (−2.7%), the 16 rows 452.6 → 445.3 s (−1.6%).

### Move building in Rust (2026-12-15)

The second part of the port: building each state's moves (`actionsOf`, its fold, `withLock`, `worthWeighing`,
`compileMoves`), 60–70% of a craft's time. The TypeScript stays the reference. The moves follow the linear solves'
choice (`rustMovesOn`: the page's `?solver=ts|rust`, Rust by default); RUST_MOVES=0|1 or `setRustMoves` override it,
and the shadow (RUST_SHADOW=1) always builds in TypeScript, to check it. A space's module memory is let go after its
build, or when its RustSpace is collected (`spaceHosts` holds hosts weakly, a FinalizationRegistry frees the space).

- **Split.** The Rust does the state combinatorics (space.rs, desecrate.rs, forgemark.rs: every outcome function;
  actions.rs: the move list and fold; build.rs: worth weighing and compiling). Data-dependent numbers (pool and
  tier weights, level shares, bone shares) it asks the TypeScript for through host imports (`space_num`,
  `space_shares`) and keeps; `space_worth` asks the Whittling and Lock worth; `space_index` numbers a new outcome
  state through the build's own `indexOf`, so the lattice is numbered in the TypeScript's order.
- **The program.** What a space can offer is fixed per solve: rustProgram.ts `buildProgram` mirrors `actionsOf`'s
  loops into entries (path, gate on the state, move, action number), with each action's cost, availability and
  Lock move worked out once by the TypeScript. The Rust only evaluates the gates and the outcomes per state.
- **Checked three ways.** `RUST_SHADOW=1` (rustSpace.ts) checks every outcome function call and every state's
  whole move list against the TypeScript, as text, to the bit: millions of outcomes over the four bench crafts and
  20,149 move lists over the coverage crafts, all identical. `src/lib/rustSpaceShadow.test.ts` runs both on the
  coverage crafts. The speed bench run with RUST_MOVES=1 compares whole results: quick suite 2026-12-15, every
  cost, plan and spend per currency identical, all 44 moves covered.
- **A bug the A/B found.** The odds pool (`oddsPool.intern`) cached its bit view by the array's buffer alone. The
  Rust hands its odds as views of the module's memory, one buffer at a moving offset: the pool read the old place
  and interned wrong odds (one coverage craft solved at 1,490 instead of 113,876, only after other crafts had
  grown the buffer). It now rereads on a new offset or length (`markovIntern.test.ts`).
- **Speed.** Quick suite, pinned prices, one run each: 561 → 337 s (−40%); held steps about twice as fast (boots4
  step 2 held 41.7 → 19.3 s), boots4 prefixes able to start over 207.5 → 143.5 s.

### The sweeps in Rust (2026-12-15)

The third part: `solveBuilt`'s passes over the moves. solve.rs ports a move's value (`valueRow`, `offerValue`,
`keepWeights` with `exactKeep` and `offerTail`, the Lock's `lockValueRow`, `fallbackOf` and `lockRow`), the value
sweep (`iterate`), policy iteration's improvement pass, the chain `evaluateClosedForm` freezes and costs, and the
starting guess (`heuristicPolicy`). The rest of `solveBuilt` (the exact phase A, in Rust since 2026-12-24, the linear solves' wiring, reading the
plan out, `routeFrom`) stays TypeScript and calls the same functions there.

- **The moves where they are stored** (2026-12-29; a copy per `solveBuilt` before that, up to 512 MB twice). The store lives in
  the module's memory from the start (`moveStore(true)`, moveMemory.ts; "One copy of the moves" below), and `RustSolve.open`
  hands the module its chunks' addresses. Not where a state is rebuilt on demand (over the move budget), or where the module
  had no room for a chunk: there the sweeps stay in TypeScript, the same answer either way.
- **One outcome order.** An offer's outcomes are kept sorted by V between calls, in the store, and the next call
  sorts from there: for outcomes tied on V the order is history, and the order decides the last bit of the sums. With one
  copy of the store there is one order, whichever side sorts it. A planted tie-order change fails the A/B.
- **V crosses** in before each Rust pass and back after a sweep; the policy crosses with the improvement pass.
- **Switch.** `rustSolveOn` follows the linear solves' choice (`?solver=ts|rust`, Rust by default); RUST_SOLVE=0|1 and
  `setRustSolve` override it. `src/lib/rustSolve.test.ts` solves every coverage craft both ways and compares cost,
  bound, plan and every state's value by bits; planted one-bit changes in `exactKeep`, the sort and the starting guess
  each fail it.
- **Hashing.** The module's memo tables (this port's keep-weight memo, the move building's tables) use the Fx hash
  (fxhash.rs): the standard SipHash was ~4% of a big craft. Nothing iterates them, so only lookups change.
- **Speed.** Smaller than the move building's: the sweeps were already typed-array loops that V8 compiles about as
  well as the Rust. A held boots4 step able to start over: 132.7 → 118.7 s (one run each). What is left of it is
  mostly `exactKeep` (~15 s: ~0.7M distinct offers, memo misses that are genuine, not a cap), the linear solves
  (already Rust, ~25 s) and `routeFrom` (~8 s, TypeScript).

### The Rust passes on several cores (2026-12-15)

The fourth part: policy iteration's improvement pass, ~20% of a big craft, split across threads. Each thread values
the moves of its own run of states (`improve_part`, solve.rs) and writes only their policy entries and their offers'
outcome order; no sum crosses two threads, so the answer is the same to the bit as one thread's. The runs are cut by
weight (1 per state, plus per move its outcomes, a Desecration offer's x16), not by count.

- **The threaded module.** A second build of the same sources (`rustKernelMtWasm.ts`, built by `npm run build:rust` with
  a nightly toolchain: atomics, bulk memory, shared imported memory up to 4 GB, `-Z build-std`) that the solving thread
  switches to before it makes any instance (`startRustThreads`; `kernelStarted` refuses a switch after). Each helper
  instantiates it on the same memory with its own stack and thread-local block, carved from the module's allocator.
- **Per-thread memo.** The keep-weight memo and scratch moved into a `Ctx`, one per thread; a helper starts a fresh one
  per solve (`C_GEN`); the weights themselves outlive the solve since 2026-12-27 (keeps.rs, below).
  The memo is pure (keyed on its inputs), so which thread computed an entry does not matter.
- **Synchronous.** The solving thread writes the pass to a shared control block, wakes the helpers, does the first run
  itself and blocks on `Atomics.wait` until they are done: `SharedArrayBuffer`, so cross-origin isolation in a browser.
  Helpers are started before the first Rust call (engine.worker.ts, rustThreadsWeb.ts: one per core but one, at most
  3); without them every pass runs on the solving thread as before. Helpers never call the host's data functions:
  only `pow`.
- **Not done, on purpose:** the linear solves on several threads (the maintainer's call, 2026-12-15: where bugs creep in).
- **Check.** `src/lib/rustThreads.test.ts` solves every coverage craft in TypeScript and with three helpers, bit for bit;
  dropping the helpers' results fails it. The speed bench takes `RUST_THREADS=n`. Quick suite, 4 threads vs 1: every
  cost, plan and spend identical, 371.5 → 321.0 s; boots4 prefixes start-over 161.3 → 129.5 s (one run each).

### Work done twice in every solve (2026-12-22)

A profile of the white Shrine Sceptre's step 2 able to start over (249,330 states, ~105 s) was flat, with four pieces of
work repeated or done the long way. None changes an answer; the quick and Sceptre suites compare identical.

- **A plan's costing solves one chain with two constant sides** (its cost, and its chance of starting over), and was two
  calls: the loops found, each loop's matrix built and factored, all twice. `solveByLoopsPair` (linearKernel.ts) is
  those two calls in TypeScript; the Rust shares the loops, matrices and factors (loops.rs, `R` sides) and solves each
  side on its own. Each side's own operations and their order are unchanged, so are its bits. The Sceptre's 1,077 chains
  replayed on their own: 20.8 -> ~17 s; the 4-mod boots' 337: 0.79 -> 0.49 s. Solving both sides in step (their vectors
  interleaved, so their sums overlap) also kept every bit and took a further ~10% off the chains, 2% of the craft, for
  twice the memory and a second path through GMRES: not kept.
- **The best move and its runner-up at every state** (`bestTwo`, read when a plan is published) are worked out in Rust in
  one pass before the read-out (rustSolve.ts `bestTwo`, solve.rs `best_two`): ~4.5 -> ~1.3 s. An offer's outcome order is
  history, so this is exact only because no state's read-out touches another state's moves.
- **Which states can finish** (`canFinish`, markovReach.ts) reads the move columns directly: ~3.3 -> ~1.4 s.
- **Which states a plan never ends from** (`endlessStates`) looks again only at the states not yet known to end, and lists
  who leads into whom only when 32 such passes were not enough: ~2.6 -> ~0.6 s.

### A plan costed whole in Rust, and visit rates only where they are kept (2026-12-23)

Three pieces of the same white Sceptre's step 2 able to start over (250,321 states). None changes an answer; the quick
and Sceptre suites compare identical. Together 113.2 -> 106.7 s (suffixes first, medians of three pairs run side by
side, the new faster in each); the held step's ~50 s did not move measurably.

- **Costing a plan stays in the module from start to end** (evaluate.rs `evaluate`): the chain was copied out to the
  host, filtered there, built into a matrix and copied back in, every round of every solve. The same operations in the
  same order. Where a loop can't be solved it hands back and the host costs the plan as before.
- **A copy of a solve's answer no longer works out its visit rates** (withFields.ts): the gate, the split and the plan
  without bones each took a field off or put one on with a spread, which read the `nodes` getter below, on answers that
  were then thrown away. A new wrapper around a result goes through `withFields` too.
- **Visit rates are summed a row length at a time** (markovVisitRates.ts): each state's own sum keeps its order, so its
  bits, and the processor stops guessing row ends wrong. On the held Sceptre's real rows ~2.5 -> ~1.4 s.

Tried and dropped: remembering solved loops by their exact content, and giving a move up once its partial sum passes
the best (both exact). 133.9 -> 134.5 s on this craft.

### Phase A solved exactly in Rust (2026-12-24)

`solvePushForwardExactly` (the craft with no start over, by policy iteration) was the last long pass over the moves still
in TypeScript: 16.6 s of the held white Sceptre's 45 s step 2 (148,874 states). It also handed its matrix to the Rust and
took the answer back every round. push.rs runs it on the moves in the module's memory; `RustSolve.pushForward` keeps
the rounds, the clock and the progress bar. The TypeScript stays for `?solver=ts` and for moves the module cannot hold.

- **The first outdated keep rule is looked for in state order, one at a time.** Reading one afresh puts that offer's
  outcome order back to the start, and the order decides the last bit of later sums, so checking more of them than the
  TypeScript does could change it where outcomes tie on V. The improvement pass only marks them (`push_part`); `push_stale` walks the marks.
- **So the improvement pass can be cut into runs**, and uses the helper threads as policy iteration's does (`RULE_PUSH`).
- **Check.** rustPush.test.ts compares 300 random crafts with the TypeScript bit for bit, rounds included; rustSolve.test.ts
  and rustThreads.test.ts do whole crafts. The quick suite (one and four threads) and the Sceptre suite compare identical.
- **Speed.** Medians of three pairs run side by side: the Sceptre's held step 48.9 -> 40.8 s (suffixes first) and
  37.3 -> 29.8 s (prefixes first), with four threads 45.2 -> 37.7 s. Able to start over, where phase A is a small part:
  135.9 -> 132.8 s. The 4-mod boots: no change.

### Reading a plan out, copying moves and visit rates (2026-12-25)

The TypeScript left around the Rust, on the same white Sceptre: string keys hashed again for numbers already known. None
changes an answer; the quick and Sceptre suites compare identical.

- **A move's outcomes are read out by state number** (markovLandings.ts), where each was put in a `Map` under its key and
  the key looked up again for its number, for every state of every solve. The Map's rules are kept: a state's place is where
  it was first given.
- **A table of odds copied off another build is hashed once** (markovPriorMoves.ts, `MoveIn.odds`): the prior holds each
  distinct table once, so its place there is remembered with its place here. A copied move also brings its action's
  spelling, instead of being spelled out again (`JSON.stringify` per move). What a state counts against the move budget is
  unchanged: a table met before never added to it.
- **Visit rates are summed four states at a time** (markovVisitRates.ts), each sum in its own order as before: ~30% off
  the sweeps on the real rows.
- **Speed.** Medians of three pairs run side by side, the new faster in each: the Sceptre's held step 40.9 -> 36.0 s
  (suffixes first) and 27.5 -> 26.4 s (prefixes first), able to start over 111.2 -> 103.5 s. The 4-mod boots: no change.

### Each roll on an in-between item worked out once in Rust (2026-12-26)

A Chaos Orb, a two-add Exalt, an Alchemy and a Whittled Chaos all end in one more roll on an in-between item, and a build
asks for that roll on the same item over and over: from every state one mod away, and under each omen. The TypeScript has
kept those rolls since 2026-12-05 (markovAddMemo.ts); the Rust port never did. adds.rs does. None of this changes an
answer; the quick and Sceptre suites compare identical.

- **A kept roll is keyed by all it reads**: the item, the floor, and the fracture and unknown mark each successor is
  stamped with. The unknown mark matters though the item's own key does not show it: with Whittling only after the
  fracture, an item whose last mod of unknown level just went reads the same as one that never had any, but junk rolled on
  it does not. They start over past about a million outcomes (12 MB).
- **Outcomes are summed by number** (`Names`): finding a repeat reads an array, where it compared items or built a hash
  table. The lattice reads the same number (build.rs `index_of`). The places and the order of the sums are as before. The
  numbers belong to one space: a catalysing Exalt's outcomes come from another, so theirs are dropped.
- **A state is hashed as five words, not twelve.**
- **Speed.** Building the moves of the held white Sceptre (suffixes first): 10.1 -> 7.3 s in a profile. Whole crafts,
  medians of three pairs run side by side, the new faster in each: held 52.7 -> 50.6 s (suffixes first) and 30.8 -> 28.8 s
  (prefixes first), able to start over 94.5 -> 91.8 s and 53.4 -> 48.7 s. The 4-mod boots: no clear change.
- **The speed bench had no craft that plays a catalysing Exalt**, and no A/B test built one: `catalysts`
  (speed-bench-cases.mts) does.

### Which offer to keep, worked out once per craft (2026-12-27)

`exactKeep` (the chance the player keeps each outcome of a Desecration's three offers) and its lookups were 11 to 15% of
the white Sceptre's step 2s. keeps.rs replaces the solve's own memo. None of this changes an answer; the quick and Sceptre
suites compare identical, the quick one on four threads too.

- **The memo outlives a solve.** A start-over step 2 solves the same moves again at each new start-over price, and each
  solve began with an empty memo: of 817,000 weights worked out on the Sceptre, 367,000 had been worked out before. A thread
  now keeps them for as long as its module lives. That is safe because a weight is looked up by all `exactKeep` reads, each
  number compared: the table of odds itself (not where one solve happened to store it), the outcome count, the offer and
  the order. Prices are not among them.
- **What only the table decides is kept with the table.** 817,000 weights came from 693 tables. Which atoms an outcome
  takes, each scenario's shares and the factor of every pair of atoms (a division) are worked out once per table.
- **Four scenarios of held junk at a time.** The steps are the same in every scenario; only the shares differ. Each scenario
  keeps its own sums in its own order. A pair the TypeScript skips adds +0 to a sum that is never below 0.
- **Bounded, but never by what the craft still uses.** A thread keeps 24 MB of weights, 16 MB of tables and 32 MB of what is
  worked out from them. That last part is let go when it is full: only a new weight needs it. Weights and tables are let go
  only when the solve asking uses less than half of them, else the store takes more room. The first version emptied the
  store whenever it was full. A four-prefix Dusk Amulet's tables did not fit, so every sweep threw all its answers away and
  worked them out again: 19 s became never (src/lib/slotBases.test.ts, the last of 468 test files to end). No bench craft
  is that wide: **the suites say a cost did not move, not that every craft still finishes.**
- **Two plain moves are valued at a time** in the improvement pass (`value_pair`), each sum in its own order.
- **GMRES asks for room one direction at a time.** It cleared room for all 60 before the first; on average a system takes 23.
- **Speed.** Medians of three pairs run side by side, the new faster in each: the Sceptre able to start over 144.1 ->
  135.0 s (suffixes first) and 61.4 -> 58.7 s (prefixes first), held 66.9 -> 65.2 s. The 4-mod boots able to start over,
  five pairs: 7.7 -> 7.4 s prefixes first, no change suffixes first.

### What a split's whole plan worked out again for nothing (2026-12-30)

Three things in step 5 (`markovSplit.ts`), each once for every solve of the whole plan (three on a white Sceptre's held step 2):

- **Where step 1 may leave the item** (`carryRoots`, `openFrom`) described every state of the table, twice: 3.4 s of that step's
  58, most of it joining the same few mod ids. Nothing it reads turns on the junk's levels (`lo`), and with the Omen of Whittling most
  states differ in those alone. So a table is described kind by kind (`spelledAlike`), its mods' names are joined once
  (`namesOf`), and roots of one kind land where the first does. 0.6 s.
- **Whether a copied destination is in the lattice** was asked again of states a build of the same lattice already holds. A
  build now says which lattice it is on (`PriorMoves.lattice`: the axes `inLattice` reads besides the craft), and a prior on the
  same one is taken at its word; one on another is asked as before. In a split they are all on the same one today.
- **The seed plan** (`seededPolicy`) spelt each state's move afresh and compared the spelling with each move's. The spelling is
  kept by action and looked up once, then numbers are compared (`MoveStore.placeOf`). The heuristic guess under it is worked out
  only where the plan leaves a state unnamed; the big crafts leave about a tenth unnamed, so they still pay for it.

### A copied move is its head's number and where it lands (2026-12-29)

The whole plan of a split copies its moves off the builds before it (markovPriorMoves.ts). Each copied move was made a JS
object of eleven fields, its action's spelling looked up, its head written and hashed, and the head then found to be one
stored before. Since heads are shared (markovMoves.ts), all of that is a function of the head it had there.

- **What each head became is remembered per prior build** (`CopyIn.heads`, `MoveStore.addCopied`). A head met for the first
  time is read whole and stored as before; after that a move of it is two numbers and its destinations. A Lock move's own
  state follows its destinations, not its head, so it is still set afresh.
- **The widest offer and the cheapest move are noted once per head**: the build keeps the running answer, and a head stored
  before has had its say. A copy that stops half way (a destination outside the lattice) stores no head.
- **The count against the move budget is unchanged**: odds stored before never added to it.
- Views are read again after anything that may ask the module for memory: both stores are in it.
- **Speed.** The white six-mod Sceptre, medians of three pairs run side by side, one thread: held 44.8 -> 41.4 s
  (suffixes first, the new faster in each pair) and 30.3 -> 30.0 s (prefixes first, within the noise); able to start over
  89.8 -> 88.2 s and 43.0 -> 42.5 s (the new faster in each pair, by little).
  None changes an answer: the quick and Sceptre suites compare identical.

### Visit rates only for a graph that is drawn (2026-12-15)

A solve's `nodes` carry each state's visit rate (`routeFrom`): two power iterations of up to 1,000 sweeps over the
walked graph. A start-over step 2 runs several solves only for their values (the split's unlocked part, its pieces,
the solve without bones that makes a seed), and each one worked its rates out all the same: ~6 s of a 33 s start-over
step on the 3-mod boots. `routeWalk` now walks eagerly and works the rates out when `nodes` is first read (a getter
on the result, memoised; a spread or a structured clone reads it like any field). The split reads the start key off
the route table instead of `nodes`. Speed bench, two interleaved rounds: every cost, plan and spend per currency
identical; the quick suite 325.6 -> 289.8 s and 310.8 -> 289.3 s, start-over rows 8-20% faster. The rates of a
result that IS drawn are still worked out (the split's last joined solve, `joinedAsWhole`: ~2.4 s there).

### The split's whole plan costed, not searched again (2026-12-15)

Step 5 of the split (markovSplit.ts) solves the whole plan's lattice, the unlocked part and every locked state the
plan walks through, so the answer carries a complete route table. By then the plan is known and optimal: the last
pass's unlocked part and its pieces, each an exact solve. So step 5 is handed that plan and its values (`provenPlan`,
`MarkovOptions.seedProven`): V starts at the values, the plan is costed exactly, and the answer is that costing when it
lands on the given value at the start (within 1e-9); otherwise the plan is improved as any seed is (`provenSeedCount`).
The seed must list every walked locked state with its piece's move: a state deeper than the joined solve's fringe is
not in its table, and the seed reader then plays its unlocked twin's move (a 4-mod pair of boots costed 39,265
instead of 37,602 that way, caught by the 1e-9 check). Measured on that craft able to start over: step 5's two rounds
34 s -> ~19 s, the answer the same to 1e-15; the plan the same at every state (src/lib/provenWhole.test.ts). Not
bit-identical: a costing and a search end their sums in another order. `PROVEN_WHOLE=0` / `setProvenWhole(false)` for A/B.

### Memory a solve kept after it was done with it (2026-12-19)

A scan for memory kept too long (`scripts/leak-scan.mts`: the same crafts solved round after round in one process, each
answer dropped, the heap read after a full collection; heap snapshots read with a retainer walk). Between solves nothing
stays. Inside one solve, three things did:

- **WeakRef targets live until the job ends.** `hostOf` (rustKernel.ts) reads each action space's host through a WeakRef,
  and V8 keeps every target a `deref()` returned until the current job is over (the snapshot root
  `weak_refs_keep_during_job`). A worker runs a whole solve in one job, so every host reached in it, and everything the
  host reaches, stayed until the solve returned, freed or not: on the forgemarks coverage craft 452 of 523 MB after the
  answer was dropped, through the host's `index`, which pointed into the finished build's scope. Cleared after each
  build, ~150 KB a space remains. Whatever a host points at lives as long as the solve: never a solve's tables.
- **The untracked retry ran inside the build it replaced.** A Whittling build whose tracked moves outgrew
  `MOVE_BYTE_BUDGET` (1.5 GB), or whose states passed `REACHED_STATE_CAP`, called the solve without off-tier levels from
  inside itself, beside its own lattice and moves. `solveOnce` now returns `UNTRACKED` (its Rust space freed) and
  `solveFromItem` solves again once it has returned. The same calls, the same answer to the bit.
- **The page's worker kept its biggest solve's Rust memory.** A WebAssembly memory never shrinks, and a
  solve's moves go into it (moveMemory.ts), so after a big step the page's worker held that much, unused, until the tab
  closed. Past `workerRelease.bytes` (256 MB; a three-mod pair of Boots grows it to 128 MB) the worker says so in its
  `done` message and the page ends it (workerMemory.ts, engineClient.ts).

The tab's answer memo (memo.ts) also kept every answer its hour, however many: it now lets the answers used longest
ago go past `MEMO_MOST_STATES` (1,000,000 states), and drops expired ones whenever it keeps one. A craft let go there is
still on the browser's disk (solveDisk.ts).

**The split's whole plan, beside what nobody needed (2026-12-27).** A player's six-mod Greatsword with both options on read
4.4 GB; here its tab peaked at 5.1 GB, in the round that checks whether starting step 2 over is cheaper. Not a leak: at the
end it fell back below 2 GB. Step 5 (the whole plan's solve, the biggest) ran beside two things already of no use:

- **The idle lanes.** Every piece was solved, yet each lane kept its pieces built for another pass, and its module's memory
  at the most any piece had asked for: ~330 MB each. `PieceRunner.rest` now tells them, once the last piece is in, to let
  both go (`dropKernel`: the next piece makes a new module). They stay up, since a craft can be split twice.
- **The round before's answer.** `whole` kept the last round's policy and route table (~450 MB) until the next round's
  solve returned. It is cleared first.

Letting go was not enough in a browser: V8 collects a thread's garbage when that thread asks for more, so the idle lanes
kept all of it, minutes later (4.8 GB). `collectNow` (collectNow.ts) asks for an array Chromium can never give, and V8
collects everything before it refuses (50 ms on 600 MB). A resting lane does it, and a big split's solving thread between
its solves (`TIDY_BYTES`). The same sword then peaked at 3.4 GB, under 3 GB in the round that had been the worst, no
slower; the plan and its cost the same to the last bit (two held Greatsword step 2s in node, three lanes).

**The "Fracture here?" check gives up when it grows big (2026-12-30).** The note on a step card runs up to five solves by
itself once a plan is on screen, also on a saved plan just opened: each could hold up to `MOVE_BYTE_BUDGET` of moves beside that
plan while the player only reads. It now stops at `BIG_SOLVE_BYTES`, and the card shows no note. The plan weighed the orb already.

**A tab the browser ends reports nothing**, so out-of-memory deaths were invisible. An open tab in view keeps what it is doing in
`sessionStorage` (it outlives the crash, and is the tab's own), taken away on `pagehide` and when hidden; one found on load is sent as an
error ("The browser ended this tab while it was in use", `watchForDeath`, siteErrors.ts). A power cut or a killed browser reads the same.

**One copy of the moves (2026-12-29).** The next most of that sword's memory was the list of moves itself: 2,475,203 moves on
its held step 2, held in TypeScript's buffers and copied whole into the Rust for each solve. A WebAssembly memory never shrinks,
so the copy's room stayed, idle, beside the next build. Two changes, both in the store (markovMoves.ts):

- **A move is 8 bytes, not 64.** Those moves have 145,269 distinct heads (cost, odds, action: everything but where they land),
  so each head is stored once and a move is its head's number and its destinations' address. Rows 152 MB -> 28 MB.
- **The store lives in the Rust module's memory** (moveMemory.ts), built there and read there by both sides. Nothing collects it, so it is
  counted: `solveFromItem` lets its store go however the solve ends (`solveHeld`), and whoever reads it after (`Built`,
  `PriorBuilds`) holds it with `keep` until its own `release`. A released store's arrays are emptied, so a late read throws.
  Growing the memory takes every earlier view's length, so `onKernelGrowth` makes the store's views again after any call that
  grew it: take a view from the store's array after anything that may call the module, never across it.

The budgets (`MOVE_BYTE_BUDGET`, `REUSE_BYTE_BUDGET`) still count a move at its old size, so every craft is built, kept and
split exactly as before. In node, one thread, most memory: that step 2 1,839 -> 1,222 MB; able to start over, the suffixes
first, 2,168 -> 1,450 MB. Cost, plan and the spend on every currency the same to the last bit, on both and on the coverage bench; no
slower. In headless Chromium, the whole craft on the page, old and new side by
side, one run each: the tab's peak 3,542 -> 3,076 MB, the same cost shown, both done within the same 20 s (~690 s). The peak
falls by less than in node: it is several workers' solves, their answers and garbage at once, not the moves alone.

Weighed and left out: destinations in 3 bytes rather than 4. No slower to read (46 against 49 ms for 26.5M in Rust), but about
65 MB of those 1,450, for a change to every place that reads one. The odds were already stored once each.

## The step planners

`optimize.ts`, `fromItem.ts`, `alternatives.ts`, `leverDp.ts`.

- **Filler makes an item Rare for a Desecration** (2026-12-18, the maintainer's pick from a list of ideas).
  A bone needs a Rare, and from white a route reached one only by spending the Transmutation, Augmentation
  and Regal on wanted mods, so a target with fewer than three rollable mods — a lone desecrated mod, one
  prefix and a bone's suffix — came back empty while the game (and the MDP) had a route: roll anything,
  annul it off, Desecrate. `rareByFiller` (optimize.ts) now offers it wherever an ordering reaches its
  desecrated target before the item is Rare: from Normal, a Transmutation and a Regal on anything, then two
  Annulments (the item is an empty Rare, every step certain); from Magic, a Regal on anything or on one side,
  then one Annulment that must take it (1 in the mods on the item, or the side's Annulment omen, a lever).
  `fromItem.ts` gives a Magic start the same opener. **The odds stay exact because of what a throwaway may
  meet** (`throwawayAllows`, plan.ts): while one is on the item only a step whose odds cannot depend on which
  mod it was is scored, and a throwaway of either side (`side: 'any'`, `PlacedMod.sideUnknown`) takes no side
  omen and feeds no Perfect Essence. Two at once only on an item holding nothing else, where a plain
  Annulment takes one of them whatever it picks (P = 1) and another lands whatever is there (P = 1, base
  strength only: a strength floor could empty a pool nobody can see). `audit/fillerRoute.test.ts` plays every
  such route the planners hand out in the game emulator on a wand, a ring and boots (no boss omen there), from
  white and from a Magic item, and checks every step's share of successes and the whole route's against the
  route's own odds (5 standard errors, 6,000 plays each); it fails if the multi-filler Annulment is priced at
  1 in 2. The free-slot rows of copy-audit (47, 51) stay true: this filler is always annulled off, so a route
  still never leaves "anything" on the finished item.

- **The levers offer the removal side omens** (2026-11-18). A Chaos step also takes the Sinistral or
  Dextral Erasure omen, and an Annulment step the Sinistral or Dextral Annulment omen, on the side its
  target SITS (read off the item, never `resolveMod(remove)`, which throws on a throwaway). The MDP had
  all four; the step routes had none, so removing a chosen prefix from 2 prefixes + 1 suffix paid 1/3 where
  the omen buys 1/2. Odds and prices come from the same `chaosRemovalProbability` / `annulProbability`
  and `stepCost` the MDP reads. `withOmen` returns an array for a step with several omened variants.
  Tests that pin other behaviour (`freeSlot`, `fromItem`'s strength frontier, the throwaway identity
  replay) exclude the four omens rather than move.

- **BOTH step planners search orb strength by DECOMPOSING it, not by enumerating it** (2026-09-01).
  It used to set no `tier` on any add and report `currencyDepth: 'base-only'`, which was honest and was
  a real gap: the axis is worth up to **322x** the success chance per attempt on a 5-target craft.
  Enumerating it is a `3^m` product on a search already at 295,680 plans, and the from-white
  estimate-then-reduce throttle would have made it *worse than slow*: at the default `maxPlans` it picks
  `strongest-only` on every craft big enough to need it, and `reduceOrbTiers` at that rung **drops base
  entirely** — deleting the cheap end of the frontier rather than widening the search.
  **The move that dissolves it**: `applyStep` reads only `currency`/`remove`/`add`/`adds`/`essenceTier`,
  so orb strength and omens change a step's price and odds and *nothing else* — the item trajectory is
  fixed by the sequence SKELETON. That makes the cost separable: `planExpectedCost`'s
  `Σ c_k·S_{k−1}/S_n` rewrites as `Σ_k c_k / T_k` over the SUFFIX product `T_k = Π_{i≥k} p_i`, so
  `T_k = p_k·T_{k+1}` and `E_k = E_{k+1} + c_k/T_k` — a backward DP (`leverDp.ts`) that also subsumes
  `withOmenVariants`'s `2^k` power set. Pruning it is EXACT: for `T_a ≥ T_b`, `E_a ≤ E_b`, extending
  both by `(p, c)` preserves both inequalities, so a dominated point can never come back. Needs
  `c ≥ 0` and `p > 0`; `leverOptions` guarantees both. Measured: **3.3–3.5x FASTER** on the big crafts
  while searching 192x more assignments (295,680 → 56,687,040), 0.86–0.93x on small ones where there
  was no power set to delete. `currencyDepth` is now `'full'` and earned.
  **Do NOT reuse `legalOrbTiers` for this.** It reads `tiers[minTierIndex].ilvl` — about 1 for an
  any-tier target — finds every strength floor above it and concludes `['base']`. A Greater orb IS legal
  there (a better tier still satisfies "any tier or better"), and it moves the odds 0.36x–1.79x across
  real targets. Reusing it would have shipped the axis as a no-op for the commonest from-item target.
  `leverOptions` filters on `p > 0`, which is exact because it computes the probability before deciding.
  `legalOrbTiers` is DELETED as of the from-white adoption below, which is what closed that hole.
  **`CurrencyDepth` is gone too** (2026-09-01): with every craft searching every strength there was one
  reachable value left, so a four-way field and its badge could only ever say one thing. The claim
  survives as static text on the "checked N plans" line, still gated on a search having run — a planner
  that DECLINED reports 0 plans and makes no claim about orbs it never looked at.
  The invariant is a property of today's `applyStep`, not a law, so `levers.test.ts` asserts it
  directly: every option must leave the same item behind. An Omen of Greater Exaltation adds TWO mods
  and could never be a lever here; `essenceTier` IS read by `applyStep`, which is why an essence level
  is chosen per craft by `cheapestEssenceLevel` instead.
  **The FROM-WHITE planner adopted it the same day**, and both planners now share `searchSkeletons`.
  Measured 19-66x faster on tiered crafts — and the answers moved, because the old `maxPlans` throttle
  did not merely slow the search down, it DELETED ROWS: `strongest-only` drops base strength, so a
  6-target T1 craft's cheapest plan was 42.7 billion ex where the real answer is 2.47 billion (−94%),
  and a 5-target T1 craft's was 54.2M against 18.3M (−66%). Deleted with it: `orbAssignments`,
  `reduceOrbTiers`, `legalOrbTiers`, `strengthUsable`, `ORB_TIERS`, `ADD_CURRENCIES`,
  `withOmenVariants`, the `estimate`/depth ternary — 113 lines — and **`maxPlans` off the effort
  ladder**, because a dial that moves nothing does not belong on a control that promises it will.
  Two things fell out: `OptimizeParetoOptions.maxMillis` had been declared and read by NO CODE on the
  from-white path, so the lab step planner has a clock for the first time (a ceiling, not a
  reservation — the model still takes the remainder via `clockLeft()`); and `CurrencyDepth` now has one
  reachable value, kept only because `DEPTH_RANK` still merges runs.
  **A GREATER ORB CAN BE CHEAPER THAN A PLAIN ONE, AND WHETHER IT IS CHANGES WEEK TO WEEK.** On the
  2026-08-22 sheet it was: Transmute 0.1333 against 0.1775, Augmentation 0.07389 against 0.2699, so
  the stronger orb was strictly better on a tiered craft and base was genuinely dominated. **The
  2026-09-01 refresh INVERTED it** — Transmute 0.06552 against a Greater 0.3995 (6.1x DEARER),
  Augmentation 0.06029 against 0.1575 (2.6x) — because plain Transmute and Augmentation both fell
  about 4x while their Greater versions rose. Nothing in the engine changed; this is the market.
  So do not read either direction as a fact about the game, and do not "fix" a frontier that stops
  naming Greater orbs. A frontier with no base-strength step is the DATA talking, not a throttle, and
  the converse is equally true; `pareto.test.ts` pins that base survives on a craft where it earns its
  place, which is the assertion that tells a throttle from a price. Anything downstream that quotes
  these numbers is quoting a snapshot — the shipped sheet now refreshes DAILY (see Prices).
  **A test had pinned the bug with a false reason attached**: `it('an any-tier target uses only a base
  orb (stronger orbs would reject tiers you accept)')`. The parenthetical is the error — a stronger orb
  raises the ilvl FLOOR, and a higher tier still satisfies "any tier or better". Written from the
  implementation's reasoning rather than the game's, it passed for as long as the bug existed.

- **The budget search screens before it settles, and the asymmetry IS the correctness argument.**
  `searchAlternatives` picks each node's best plan by `P(finish in budget)` over its whole frontier —
  necessary, because the cheapest plan is not automatically the likeliest to land inside a budget. But
  `planCostCdf` costs ~7ms per plan and that ran on **1,447 plans across 200 nodes**: 86% of a
  from-item alternatives run, almost all of it proving that plans LOSE. `bestByBudget` brackets each
  plan on a grid a tenth as fine and settles only the plans that could still win — **3.4-3.7x**, rows
  byte-identical. The skip is exact with no assumption about the grids lining up, because
  `planCostCdf` returns a bracket AROUND the truth at any cell count: `settle(x).lower <= truth(x) <=
  screen(x).upper`. **Prune on the screen's `upper`, never its `lower`** — two bounds that do not
  bracket each other can cut the true winner. That mutation survived every end-to-end test, because on
  real data the screening bracket is a few parts in ten thousand and the wrong comparison picks the
  same plans anyway; the rule was extracted into `bestByBudget` so a test can inject a deliberately
  useless screen. A guarantee that cannot be made to fail on real data has to be tested where it can.

- **A Chaos Orb has strengths, and they were free.** `currencyKey` gated its `_greater`/`_perfect`
  suffix on transmute/augment/regal/exalt and chaos was not on the list, while `chaosProbability` had
  forwarded the ilvl floor to `exaltProbability` since it was written. So a tiered chaos landed at
  better odds and billed at the base price — 33.39ex instead of 2,058ex, a **62x underquote** — and
  `allowsStep` reads the same key, so excluding Perfect Chaos Orbs (a row the UI offers) did nothing.
  Latent until the from-item axis started emitting them, which is why it shipped first and alone.

- **The restart cost model is fiction for a held item.** `planExpectedCost` restarts to the STARTING
  item free on every miss — fair for a white base, false for the Rare in your stash. Since an Annul is
  158.7 ex against an Exalt's 1 ex, it ranks "bury the Annuls behind a 0.1% gate" ~65x cheapest and
  hands back a plan no player would run. `FrontierView`'s `freeRestart={false}` makes a from-item
  panel lead with the likeliest route instead. Do NOT "fix" this in `planExpectedCost` — the
  from-white planner depends on the assumption being true there.

- **Rarity on the Item tab describes the item you HOLD, not the item you want.** The from-item planner
  used to throw "supports Rare items (use the currency check for Magic)" on a Magic start — turning the
  commonest starting point in the game into an error, and inviting the player to misdescribe their item
  to get past it. A Magic item is opened with a **Regal** (converts to Rare while adding one mod) or an
  **Augmentation** (fills the second slot and leaves it Magic), and the openers cover
  augment-then-regal too. The Augmentation is a real cost↔probability trade, not a cheaper Regal: on a
  Magic item holding one prefix it must land a SUFFIX, so it draws from one side's pool where a Regal
  draws from both — likelier, and DEARER for it (0.2699 against 0.1977). TODO 4 claimed the opposite
  ("an Augment would be cheaper") and its pinning test used a two-PREFIX target, which a Magic item
  cannot hold at all — so on that craft the Regal is a GAME RULE and no Augmentation could have helped.
  The gap was real; the example demonstrated something else. Both halves of the copy rule, in one bug. (This bullet used to end "the MDP still models Rare only and
  says so in `reason`" — that was FALSE and stayed for weeks. `markovFromItem` gives a Magic start the
  rungs `['magic','rare']` and no such reason string exists anywhere. `ItemActions` renders whatever
  reason does come back rather than dropping the panel in silence.)

- **A held item's step-route card shows no expected-cost total.** `planExpectedCost` divides a real
  per-run cost by the plan's success chance, and at ~7e-13 that is billions of divine — right, and not
  a budget. `FrontierView`'s `freeRestart={false}` drops `expected` and `expectedAttempts` and shows
  chance-per-attempt plus what one run costs, which still expresses the cost↔probability trade (more
  orb strength = dearer run, likelier landing). Don't reinstate the total "for completeness": it was
  the single most-complained-about number in the app. The from-white path keeps it — a white base
  really is replaceable for free.

- **Once the MDP has answered, the step routes collapse.** Measured on a five-target craft they read
  ~5,000,000x above the true cost, and orb strength (worth 1,116x) would still leave ~68,000x — the
  remainder is the model, not a gap. Orb strength has since been ADDED (2026-09-01, worth up to 322x
  measured on the frontier's best row), so the multiple is smaller; the conclusion is not, because a
  step plan is one fixed sequence naming every mod and can never adapt to what the game hands you.
  `trueCostAnswered` in `ItemActions` is the single predicate for
  both that collapse and the "No true expected cost" card; keep it single, or the panel can end up
  hiding the routes AND explaining their absence at the same time.

- **Neither planner's failure may delete the other's answer, and the guard runs BOTH ways.**
  `markovOrReason` in `solve.ts` turns an MDP throw into a `reason` the panel renders; it exists because
  an unmocked `optimizeItemMarkov` in a test took the whole lab result down. `frontierOrReason` is its
  mirror, added 2026-08-29: the STEP planner throws on shapes it cannot express, and a craft naming only
  an essence mod ("an essence-only mod needs a Magic item first") was taking down a compute the MDP
  answers perfectly well — reachable from the day the model learned to buy an Essence. Neither is a
  blanket catch; both carry the message through. `EngineResult.reason` outranks `FrontierView`'s generic
  "nothing this search tried worked", because a planner that DECLINED and a search that RAN and found
  nothing are different answers — telling the second reader to lower a tier is advice, telling the first
  is a wrong diagnosis. **It outranks the caller's `emptyHint` too** (2026-09-18): every hint a tab
  passes explains a search that RAN, and the Item tab passes one on EVERY render, so while the hint came
  first a declined craft could never say why there. Reported on a Magic Sceptre with two Alloys to add
  — 1,733 div of true expected cost above, and below it "every path scored 0%" plus "a tier gated above
  the item level", neither true. A declined planner gets its own heading and points at the model.

- **The policy route says "aims for X", never "add X".** The MDP chooses the ORB, never the outcome — an
  Exalt is a slam, and phrasing it as an instruction would tell the player to do something the game gives
  them no way to do. `StepChanges` (`src/lib/policyPath.ts`) names the mod on the edge the route follows,
  which since 2026-09-23 is the way most crafts that FINISH go — often not the step's likeliest outcome.
  So it read "most likely lands X" until 2026-11-10, beside odds like "0.6% onward · 91% back" that
  contradicted it; "aims for" stays true at any odds.

## Prices

- **A refresh starts from the sheet the live site runs on, and never from another league's** (2026-12-31, `priceGuard.mjs`, the
  rules POE2_HTC's). The build used to start from the sheet in the repo, which nobody refreshes since GitHub Actions went off:
  on 2026-12-31 it was seven weeks and a league old, and every line the feed did not list kept its price. `deploy/update.sh`
  now copies the live container's sheet to `deploy/last-prices.json` first. A thin line that moved keeps its last price; one
  ten times another waits in `pendingJumps` until the next refresh says the same. With no sheet of this league, a line that is
  not listed is unavailable. One bad listing would otherwise steer every plan for twelve hours.

`data/patches/0.5.0/prices.json`, `tools/refresh/prices.mjs`, `packages/optimizer/src/cost.ts`.

- **The sheet refreshes ITSELF, daily.** `.github/workflows/refresh-prices.yml` runs the script at 06:00 UTC, and **merges its own PR** when the data passes BOTH gates; failing either leaves the PR open, titled `REVIEW NEEDED`. The gates are market depth (the script's `DEPTH-VERDICT:` line) and **the whole test suite** run against the new sheet. Hardened 2026-09-08, after a league rollover shipped collapsed Alloy prices through a green guard: it ran `priceResolution` + `costConsistency` only, and those pass on data wrong in ways they were never asked about — `src/lib/alloys.test.ts` catches exactly that and was not in the list. Curating a list only defers the problem to the next test nobody adds to it. Two more silences closed the same day: the league check was an EVENT (`prev.league !== league`), so it fired on the changeover day and then never again because merging that day's PR makes `prev.league` the new league — it is now an AGE (`DEPTH.leagueHoldDays`, 7) measured from a `leagueSince` field the sheet records, since poe.ninja's `/leagues` serves no start date; and a refused merge logged a `::warning::` and exited 0, leaving an ordinary-looking unmerged PR and a green job. `deployConfig.test.ts` pins all of it, because nothing else in the suite executes that file. **Pinning its text was not enough**: on 2026-09-11, the first run after that hardening, the PR step died silently between the branch push and `gh pr create` — vitest COLOURS its output whenever `CI` is set, so a `grep '^\s+Tests'` over the log matched nothing and `pipefail` made that fatal. The step now strips escape codes, never lets the body's decoration stop the PR, and traps `ERR` to name the failing line; `deployConfig.test.ts` also EXECUTES that step's script under bash with `git`/`gh` stubbed, against captured coloured output. Vitest turns colours OFF when it detects an AI agent, so a local run will never show this. Depth is **units traded per day = `volumePrimaryValue / primaryValue`**, never the raw volume field — that is denominated in divine, so it ranks liquidity backwards (measured 2026-09-01: raw volume calls plain Transmute the 4th-thinnest currency at 0.42 and the Mirror the deepest market at 48,400; by units it is Transmute 2,548/day and Mirror **7**). Currency and bones are deep and hold the PR if one goes thin-and-moving; essences are not a market at all (median **2** units/day, 72 of 78 lines under 50) and are handled at the SOURCE instead — `priceEssences` ignores any quote under 1 unit/day and infers that price from the same essence's other levels, which is why `caveat` now names ~51 inferred variants rather than ~21. Without that filter the sheet took `essence-of-command` at **+16,567% in a week on zero units traded**.

- **`main` went red on 2026-09-10 through the OLD guard.** The bot's #19 ran main's pre-hardening
  workflow (`priceResolution` + `costConsistency` only), and its sheet fails `alternativesFromWhite …
  never starves the swap/drop classes` — best in-budget 0.81 against `> 0.9`. That test pins the SEARCH
  (mutation-checked: skipping the per-edit-class exploration turns it red), so it now reads
  `loadFrozenPrices()`. #19 also LOST all five `rune:*` keys, because main's older `prices.mjs` does not
  read the Runes feed and a missing key prices at 0. Merging it into `beta` therefore took beta's sheet
  and REGENERATED it with the merged script rather than picking a side of generated data. Both halves
  are why the hardened guard matters: under it #19 is held for review, and without the frozen fix every
  daily price PR would have been.

- **A test that asserts an EXACT cost must read `loadFrozenPrices()`**, not the shipped sheet — `packages/optimizer/src/frozenPrices.ts`, a snapshot of the 2026-08-22 sheet that is never refreshed. Those tests pin the MODEL (lattice reduction is cost-invariant to 15 figures; the unit ladder's output string; how tight the budget bracket is), and a daily refresh made 8 of them fail across 3 files with nothing wrong. The fixture is deliberately the sheet those numbers were DERIVED from: re-freezing a newer one and updating the expectations to match would re-baseline them to whatever came out. Everything else keeps reading what ships, and since 2026-09-08 the refresh workflow runs the WHOLE suite as its guard — so a live-sheet test is the thing standing between a bad feed and `main`, and freezing one silently removes it from that guard. `priceResolution.test.ts` and `costConsistency.test.ts` are the sheet's own contract; `alloys.test.ts` is the one that caught a real collapse.
  **2026-12-03: every price it lacked was added** (the maintainer's call), 471 of them from that day's shipped sheet, no
  price already in it changed (listed under `_added_2026_12_03`). It predated the Fracturing Orb, the Omen of Whittling,
  the Erasure and Abyssal Echoes omens and Ancient and Gnawed bones, so every exact-cost test ran without them and
  the speed benchmark could not use it. 28 tests failed. Thirteen were about an unpriced move and now remove that
  price on purpose (`withoutPrices`); the pre-sibling recording stays on the sheet it was recorded on
  (`loadFrozenPricesAsRecorded`); a start-over cost was re-pinned (216,964 → 73,276 ex: start over can now fracture
  and whittle). One was a real bug: the quick check re-derived an Echoes Desecration's reroll bar from the plan's
  costs and refused a plan re-costed at another day's prices, which keeps its own day's bar. The check now reads the
  plan's bar and checks that the odds and costs add up under it (markovCheckRoute.ts): a dearer plan passes, as it
  always has.

- `data/patches/0.5.0/prices.json` is **live poe.ninja data**, not hand-authored: currency, Abyss bones (`bones`), and 1288 per-essence `essence:<level>:<modId>` keys. The `caveat` field names exactly what is still inferred (currently 29 untraded essence variants) — `PriceBasisNote` renders it, so keep it a complete sentence.

- **Omens ARE served by poe.ninja, under `type=Ritual`** (found 2026-09-02). The long-standing note here said they had no endpoint, and it was half right: `type=Omens` really does return byte-identical output to an invalid type, and the Omens *page* really is client-rendered with no embedded payload. But omens are RITUAL content in PoE2, and that feed carries 36 of them — every key this sheet uses, plus Whittling — with volume and a sparkline like any other line. Only the name was wrong; the conclusion "hand-transcribe them" stood for months on one untried guess. Independently confirmed against poe2db (11.7 divine vs 11.4 for Whittling). This mattered more than a chore: omens are an ADDITIVE surcharge 20-27x the orb they modify, so a stale omen:orb ratio changes which plans are recommended — measured against the 11-day-old transcription the live feed moved Greater Exaltation **0.20x** and Sinistral Necromancy 1.77x.
  `omenQuotes` survives as a FALLBACK, still in native units and re-converted, for any omen the feed cannot price. The same units/day depth gate applies: 2 of 14 fall back today (the Blackblooded at 23/day, the Sovereign at 7), and the staleness warning is scoped to those rather than fired unconditionally.

- `pricesForBase(prices, base)` resolves the sheet once per solve for the base's bone. Don't thread a base through every step.

- **Costs are computed in exalt-equivalents and DISPLAYED on a unit ladder.** `src/lib/currency.ts` is the only place that formats one — there were four formatters and they had already drifted on rounding. `pickUnit` chooses one unit for a whole view from its largest value (a frontier is read by comparing rows, so mixing "9,800 ex" with "300 chaos" defeats it), escalating exalt → chaos → divine only above 10,000, since players think in exalts below that. Rates come from the sheet (`priceBasis().rates`), never hardcoded. The exact exalt figure always stays in a `title`.

- **The optimizer ranks plans BY cost**, so a wrong *relative* price changes the recommendation, not just the total. Omens are 20–27× the orb they modify — an earlier sheet had this inverted and made chaos-heavy routes look cheap.

- **An empty feed line is a missing line, never a 0 (2026-11-29).** The orb and bone loops in `prices.mjs` divided `primaryValue` by the Exalted Orb's inline, so a line served with a value of 0 or none would be written as `0` ("free on purpose" to `stepIsPriced`) or, through `NaN`, as JSON `null`, which `stepCost` charges as 0 and `stepIsPriced` still counts as priced: one empty line would hand every plan a free orb or bone, and the server's image build runs the refresh with no test suite behind it. Both loops now read a line through `exaltsOf` (`tools/refresh/feedValue.mjs`): no positive finite value means the orb keeps yesterday's price and the bone is left unpriced (its Desecration unavailable), as for a line the feed did not list. The rune and emotion loops already skipped such lines; omens and essences only take lines with units traded.
- **An exclusion key the planners never read excludes nothing, silently (2026-12-12).** The exclusions panel names a Perfect Essence by its LEVEL (`perfect_essence`), but every planner gates the step on its own key (`essence:perfect:<modId>`), and `allowsStep` deliberately does not widen the level there, because the same pool and key shape hold the Alloys and a jewel's liquid emotions. So "Perfect" (and the Greater and Perfect shortcut's Perfect) excluded no Perfect Essence at all. `policyFor` (`cost.ts`) now widens it against the game data, to each `perfect_essence` modifier named "Perfect Essence of …" (`alloys.test.ts` holds that naming), and `runSolve` and `checkAnswer` both build their policy through it. `src/lib/solvePerfectExclusion.test.ts` solves a craft that needs one, with the key and without, and checks the widening both ways.

- **A missing price means UNAVAILABLE, not free (since 2026-11-10, TODO 12d).** `stepCost` still does `prices.currency[key] ?? 0`, so on its own an omitted key would mint a free orb that wins every plan. `stepIsPriced` (`cost.ts`) asks whether the sheet prices the step's orb (an essence may fall back to its level's key, as `stepCost` does) and every omen it spends; `leverOptions` (both step planners) and `createActionSpace`'s `push` (the MDP) drop any step that fails it, which is what finally gates the boss omens. A price of `0` counts as priced — "free on purpose" is a statement the sheet can make. The orb-strength filters in `levers.ts` and `markovActions.ts` stay: they also save building distributions that would be thrown away. Re-landing it needed two things the first attempt found: 17 synthetic fixtures that had relied on unpriced = free now list those keys at 0 (same arithmetic, stated), and a goal state holding two carved mods — in the lattice, unreachable, but drawn as the goal box once the free orbs it had been routed past disappeared — is excluded from `goalKeys` (`markovFromItem.ts`). Measured on the five example crafts and a carved-target Wand against the live sheet: every true cost, bound and route identical to the last digit.

- **An essence LEVEL is excluded by its level's key (2026-11-24).** The exclusions panel sends `essence_lesser` /
  `essence` / `essence_greater` (`currencyPrefs.ts`), but a regular essence step is keyed per essence
  (`essence:<level>:<modId>`, `currencyKey`), and `allowsStep` compared only that, so the three rows excluded
  nothing. It now also refuses a regular essence whose level key is excluded, and `cheapestEssenceLevel` takes the
  policy and skips any level `stepAvailable` refuses (excluded, or unpriced and so read as 0 by `stepCost`), so an
  essence target falls back to the next level the player has instead of being dropped.
  `essenceExclusion.test.ts` and `currencyPrefs.test.ts` pin both halves. The Perfect member is untouched: see
  `docs/self-improve-ideas.md`.

### A held item's fractured junk is not in the white base's table (2026-12-29)

`withFreshFallback` (solve.ts) reads a held item's cost out of the from-white table by the key its own solve gave it. For a fractured
modifier nobody asked for that key is wrong: the held solve folds such a lock into the craft (one slot fewer, its family out of the
pools), and `classifyStart` leaves it out of the state, so in the from-white table the same key is an item WITHOUT it. A Rare ring with
Dexterity locked in its one spare suffix, asked for Fire and Cold, read 3,736.82 ex; a new base (364.2) and its whole craft (3,486.09) is
3,850.29, and going on with that ring alone costs 7,243. `heldInFresh` now draws such an item as one move, starting over. Using
the item first and setting it aside only when it goes wrong could cost a little less where a slot is spare for the lock; that would need
the held solve to carry "start over" at a price from outside its own lattice, which it does not.

A fractured WANTED modifier is still read as an unlocked one there: its cost is that of the same plan on an item without the
lock, and the odds of a removal on its cards are an unlocked item's. Setting it aside instead was tried and dropped: it threw away a good item, 10% dearer.

Nor is a crafted one: `resolveSiblings` tracks an unwanted crafted mod by itself, so those boots were no state of the white
base's plan and kept their own, 2,919 ex on the page beside 299 without the mark. `setAsideAtOnce` covers both; the start is
drawn with the held plan's own positions. The held Rare's targets are also asked with their Essence twins now
(`essenceable`, SimpleApp), because the new base can take an Essence: boots 299 to 82 ex, a three-mod ring 878 to 238, a Fire
and Cold ring 14 to 5.6 div with its quality. A craft with one resistance went
without its Essence for some hours, to keep the Flux; now both are weighed (Fluxes, above): rings, boots, a helmet and an amulet on a 3.9 ex
base went from 77 to 187 ex to 32 to 60, and none went up.

A plan that sets the item aside at once is one move from the item, with no goal in its graph, so `levelsOf` found nothing and the
page drew no step card. `drawnFrom` draws it from the new base, and `qualityOf` raises that base and not the item.

A split's step 2 is asked before step 1 is back, from an item with the pasted item's locks on it. Where step 1 then sets the item aside
at once, that is not the item the player goes on with, so step 2 is asked again as a white base's plan asks it (`heldPartTwo`, 2026-12-30).
The craft solved all at once is never dearer, so the wrong step 2 was on screen only once Stop was pressed before that one was back.

## The app

### Fracture first tries every mod it could lock (2026-12-27; removed 2027-01-01)

- **No new plan fractures from a white base** (see "Which base should you start with?"). `otherLocks.ts` and its rounds are gone; saved plans that do
  still open (`lockOfPlan`).
- Rarity alone picks the wrong mod: a lock is paid for about four times over, and what is left to craft around it matters
  as much. The rarest mod's plan is still shown first; the others are priced in the second round (`otherLocks.ts`).
- Measured on the page, four cores, live prices, both orb options on, before and after: boots with six mods T3 or better
  390 s and 506 s; a wand 453 s and about 600 s (stopped at 591 s); an amulet with T1 Spirit and spell levels 893 s and
  1,131 s, all three with the same plan; boots with five T1 mods 372 s and 447 s, 168 div down to 128 by locking Chaos
  Resistance. (That last pair ran side by side, so its times are rough.)
- **Estimate a page's solve time on the page.** Adding up single solves said 20-25 s: the page runs one heavy solve at a
  time (`parallel.ts`), so each lock's last step waits its turn.
- The order in `roundParts` matters: with the locks' last steps handed over beside the start-overs, the boots took over
  307 s to a cost they had reached in 186 s.
- `settleLock` leaves the kept lock's own results alone when its start-over finishes, or the winner is dropped.

### Crafting guide pages (2026-12-21)

- `/guides/` (a list and seven guides) are plain HTML in `public/guides/`, written by `src/guides/guides.test.tsx` with
  `WRITE_GUIDES=1` from `src/guides/`; a plain test run fails while a committed page differs, so a data change that
  moves a mod line shows up as a failing test, not a stale page. Plain HTML so search engines read every word (the
  maintainer's SEO ask: one page per crafting search, modelled on a rival's guide pages but simpler, with moving
  pictures). Item boxes are the site's own `ItemCard`, rendered to static markup; its `.ic` CSS is copied into
  `public/guides/guides.css` (re-copy it when the card's look changes). `public/guides/guides.js` plays the demos:
  without it every step shows as a list, so the pages read without JavaScript.
- A step's "before" item is drawn into the page (`g-before`) rather than built by the script, so the script needs no
  game knowledge: it only toggles classes, spins over `.ic-explicit` lines and lands on the one marked `g-target`.

`src/`.

- **Every page that imports a site stylesheet imports the whole list (`tokens.test.ts`, 2026-12-18).** The build
  groups stylesheets into CSS files by which pages import them, and a page loads its own file before the shared one.
  The owner's visitors page (9ee2dcc) imported `simple.css` alone, so `simple.css` left the shared file for one of
  its own that the simple page loaded after `polish.css`: every `polish.css` rule of the same weight lost, and step
  cards' name plates went back to the old serif font and plain gradient (e2e S41 caught it). The visitors page now
  imports the simple page's list in its order; its own `visitors.css` loads first, so a rule on a class the site also
  styles names both (`.s-page.vz-page`).

- **No steps until the search ends (`HeldPlan.tsx`, `SimpleApp.tsx` `settled` / `held`, 2026-12-11).** The page used
  to draw the first plan's steps, with Start crafting live, as soon as any order's steps were back, and then kept
  searching (the other order, the Fracturing Orb / Whittling / Lock solve behind a preview, the second round). On the
  Caster wand example that first plan read 8.5 div at 6 s and the final one 3.3 div at 17 s; at 10 s nothing on the
  plan said it was unfinished (the "still checking" lines come and go with the stage), and the progress bar sat by the
  form, off screen. Players followed it. Now, until every round is over, the price reads "best so far" with the bar
  beside it, Start crafting and Share wait, and a box stands where the steps go. A done-sign was not the fix (banners
  and tags were turned down on 2026-12-09, the chime kept): the point is that there is nothing to follow early. The
  maintainer chose to hold the steps through the second round too, which can run near an hour on a big split craft,
  because that round can redo step 1. "Stop and use the best plan so far" is the way out: a step stopped while only
  its preview was back keeps the preview (a whole plan, without the moves still being weighed) instead of dropping its
  order, and the stopped plan says so and shares as a craft link (`stoppedEarly`), never as the final plan. The
  overlay shows "still searching" in place of the steps. Wording says "may still change", not "only goes down": a
  first-round price can be a bound.
- **Sockets drawn with the game's own pictures (`sockets.ts`, `MiniCard.tsx` `SocketedArt`, `socket_art.json`, 2026-12-10).**
  The goal box used to seat the rune's own icon in a drawn ring; the game and the trade site draw neither. A filled
  socket is one picture that depends on what is in it (17 kinds read off the trade site: ordinary runes, Perfect,
  Wardic, named runes, the warped Serle's/Astrid's/Cadigan's, Thrud's fire, Katla's chaos, soul cores, idols…), 0.8
  of a cell wide on the item's cell grid (`socketCells`). A PoE1-looking ring was rejected first, then "every rune
  looks the same" (soul cores don't). The pictures ship from `public/sockets/` (the CDN they come from is not on our
  allowlist). On a step card the picture becomes an SVG whose units are the item's cells, the art fitted with
  `meet`, so a socket lands on its cell at every card size without measuring the image. A step's sockets are the runes
  its solve sees (`stageRunes`); a rune the finished item has and a later step sockets is drawn faint, dashed, with
  the step that sockets it. Rune last's step 3 opens with a "Socket the rune" card above its own cards: socketing is
  not a roll, so the solve has no card for it (making it an MDP move was weighed and turned down, ~1 h solves).

- **A chime when the craft is worked out (`doneSound.ts`, `SoundToggle.tsx`, 2026-12-09).** Players couldn't tell when
  a solve had finished: the only sign was the thin bar by "Find the cheapest way", off screen once a first price drew
  them down to it, and at the end it just vanished. A first build (banner on the result, a bar pinned to the bottom of
  the screen, the tab title, opt-in desktop notifications) and then a single "Done" tag were both turned down by the
  maintainer for one plain cue: a short chime. It plays when a run of 5 s or more ends with its final plan, the run's
  very last act (`finishedRun`, after the second round and "putting the steps together"; `firstRoundDone` is too
  early). Not after Stop or a failure. It is made with Web Audio (no file to fetch), and the AudioContext is resumed in
  the click that starts the solve (`primeSound`), since Safari only plays sound a page set up in a click. On by
  default; the speaker button turns it off, remembered in this browser. The chime is for a player in the game window,
  so the tab is in the background: Chrome slows chained `setTimeout`s there to once a second, then once a minute, and
  the run's last walk (`endingsInTurns`, carry.ts) yielded with one. It yields through a MessageChannel now, which
  Chrome does not slow, so a background run ends (and chimes) as soon as a watched one.

- **The plan map (`PlanMap.tsx`, `planMap.ts`) draws the same step cards as the ladder, numbered alike, through
  `cardRows.ts`.** Both fold look-alike states with one key; a second copy of that key would let "step 2.3" on the map
  and on the cards drift apart. A big plan has 100+ cards (Speed boots step 2: 121, 500+ arrows): drawn as one column
  per level it was a strip thousands of pixels tall that "Fit" shrank to nothing, and every arrow at once hid the route.
  So a level wraps into card columns (`layoutOf`), the route's cards sit alone on its top row so the route reads card to
  card, cards fewer than 1 craft in 10 reaches fold into a chip per level (`foldMap`, opened per level or all at once),
  and arrows under 2% of the busiest one's traffic are drawn only for the card looked at or on "Show rare paths". The
  map replaced the old "Draw it as a graph" (`StepGraph.tsx`), which drew only the first 10 numbered steps.
  "Open step X in the plan" closes the map and sends `PLAN_GOTO`, the event the in-game overlay uses.
- **A card that stands for several items draws one of them, so its results must fit the others** (2026-12-30). On a plan with the Omen
  of Whittling, items alike but for how low their junk sits share a card, and a result can go on with another orb for each. A bow's
  part 2 (Tier 1 physical damage, both kinds, shipped prices) named the wrong next orb on 1.3% of its plays. `cardRows.ts` now draws
  the item the plan visits most, and parts the card by level where more than 1 play in 100 would be sent wrong (1,360 to 1,749 cards,
  0.0001% wrong). Parting every such card, or every card before one, gave 2,238 and over 4,000: not done.

- **One plan, one cost: the library's cards and a link's preview carry step 2 as the page does (2026-12-05).** A
  Lapis Amulet, Tier 1 to 4, read 1.85 div on its card, 1.61 div in the tab (the preview's title, at the plan's
  saved prices) and 3.2 div on the plan (2.2 div without the first base). The page prices a split craft's step 2
  from where step 1 really leaves the item (carry.ts, `carryOver`); `cheapestWay` (fillCore.mjs: the cards, the
  preview, recipes.json) added step 2 from the clean Rare, here 637 ex against about 780. Both now use
  `carriedCost`. The server prices a card from answers' notes, never their tables (tens of megabytes), so a note
  keeps what carrying needs (goals.mjs `carryNote`: a step 1's endings, a step 2's value at its `carryRoots`), and
  the library keeps it beside the pack (`<key>.carry.json`). A note from before has none: that step reads as no
  answer for a card, which keeps its saved plan's cost and date until the next re-price writes a new note. The
  tab's title is the preview's only until the page opens (`PAGE_TITLE`), and the headline says the craft without
  its first base too, the number a card gives.
- **A walkthrough of the planner never shows over the library, Waystones or Tools pages** (`elsewhere` in
  SimpleApp): they sit over the planner, which stays drawn beneath, so the craft-along notes started there and lit
  a library card on a phone (2026-12-05). It waits, unseen, until the player is back on the planner.
- **A translated page must not crash React: `installTranslateGuard()` runs in EVERY entry point
  (`src/main.tsx`, `src/simple/main.tsx`, `src/simulator/main.tsx`, `src/visitors/main.tsx`) before `createRoot`.** The
  simulator went without it from its first day until a visitor's Edge hit the crash (2026-12-26; e2e T2). Chrome and Edge translate by swapping text
  nodes for `<font>` elements; React's next removal of the old node threw "not a child" and unmounted the whole
  root (a blank white page, not even the error screen). Reproduced 2026-12-04 in `e2e/translate.spec.ts`: solve a
  craft, open Start crafting, and the craft's later redraw (about 70 s after Find) blanked the page. The guard
  skips such a removal or insertion with a warning (facebook/react#11538), ported from POE2_HTC. Fixing
  components one at a time (the planner's loading placeholder, 2026-09-04) does not hold.
- **The Search-effort control must be rendered on every tab that obeys it.** `ItemActions` passed
  `limitsFor(effort)` to the solver while the picker lived inside EngineLab's lab-mode branch, so a
  from-item craft ran under a setting its own tab could not show. It is `SearchEffort.tsx` now, with
  two call sites.

- **A progress report is not free — it is a `postMessage` plus a React re-render.** Value iteration
  reported once per sweep, so a non-converging craft fired ~100,001 messages to describe at most 1001
  distinct permille values; in the browser that turned a 24-second solve into a ten-minute wait while
  node measured 24 seconds. Solvers must emit only when the number the UI would *display* changes
  (`markovFromItem`'s `lastPermille`), or stride like `optimizePareto`'s `PROGRESS_REPORTS`. The
  worker adapter deliberately adds no buffering, so this stays the solver's property.

- **An `aria-label` REPLACES a visible label, it does not add to it.** `SearchEffort`'s select read
  "How hard the solver should look before giving up" and contained none of the "Search effort" next to
  it — WCAG 2.5.3 Label in Name, and a concrete break for voice control, where saying the visible
  words matched nothing. The accessible name now leads with them. Found by a Playwright selector that
  should have worked; `accessibility.test.tsx` pins the rule.

- **Trade links are links, never requests** (2026-09-23). `tradeUrl` (`src/lib/tradeLink.ts`) builds a
  pathofexile.com/trade2 search the PLAYER opens; nothing in the app fetches the trade site — GGG's terms
  (§7(c)/(f)) forbid scraping it, and its API takes no cross-origin calls anyway. Stat ids come from
  Exiled Exchange 2's MIT `stats.ndjson` at one pinned commit (`EE2_COMMIT` in
  `tools/refresh/gear_trade_stats.mjs` and `tablet_trade_stats.mjs`), mapped per modifier line into
  `data/trade/gear-stats.json` and `data/tablets/trade-stats.json`. The gear map is a lazy import
  (`loadGearTrade`), downloaded the first time a link is drawn. A single-roll minimum is the tier's own;
  an "Adds # to #" line searches its average, floored.
  **2026-12-27: the gear pin moved to a 1.0 copy** (a player's Sand Disks mod was missing from the search; the old pin
  predated 1.0, so 150 wordings had no id). Newer copies keep stats that share a wording in one line (`{ resolve, stats }`),
  which the generator folds back (`folded`); read plainly, 560 common mods lost their id. Three traps found by comparing
  every modifier's ids before and after, so do that at the next move of the pin: a map's stat can share a gear wording
  (Rarity of Items found), two lines without a number both read the first stat id, and one stat can be worded over two
  lines. The tablet, language and jewel scripts still read the older pin.
  A search for an item to CRAFT ON — the simple page's white base (`whiteBaseSearch`), the full app's items to
  start from and to buy (`GearTradeLink toCraftOn`) — leaves Corrupted listings out (`craftable`: the trade
  site's Miscellaneous "Corrupted: No", `misc_filters.corrupted = { option: 'false' }`, the same group as `ilvl`).
  Until 2026-11-25 it did not: a white base is often sold corrupted for its implicit or sockets, cheapest first
  can list one at the top, and no currency modifies it. The finished item's search keeps them. The key is the
  documented trade API's (poedb, API:Trade); seeing it applied on trade2 is for the maintainer to confirm.

- **Craft along reads the solved table one move at a time** (2026-09-24, `CraftAlong.tsx`). No new solve:
  `stepFor` → `stepFrom` returns a state, its move and its realized outcomes, built by the SAME reader as
  `routeFrom` (`tableReader`), so a state reads the same in the panel as in the graph — a test holds every
  state of five crafts to that. Spend is Σ `actCost` of the moves picked, which for an Echoes-omened
  Desecration already includes the omen's expected spend, so "spent" is an average per move, not what
  the player paid, and the copy says so. A Desecration's outcomes are the odds of what is KEPT, so the
  panel ranks them by V (the solver keeps the cheapest to finish from), and the route table carries
  `rerollAbove` — the line `keepWeights` rerolls below — because odds that assume a reroll rule are only
  followable with the rule in hand. Sessions are per tab, keyed by the solve request less its effort,
  budget and play-out fields (`craftSig`): the same request builds the same states, so a saved place survives a price
  refresh and the next move is read from the new plan. Every solve now keeps the route table (it used to
  be from-white Lab solves only), and the panel appears wherever the solve is exact. Named "Craft along" because the Item tab
  already calls its fixed sequences "Step-by-step routes".

- **Each gear tab is a hook plus a few cards** (2026-09-24). `EngineLab` and `ItemActions` had grown to
  1,129 and 1,242 lines, one component each. Their state and handlers moved, as written, into
  `useLabCraft` / `useItemCraft`, and the markup into `LabSetup` / `LabTargets` / `LabResults` and
  `YourItemCard` / `ItemFullPlan` / `ItemResults`. **Where the Lab's hook is CALLED is load-bearing**:
  `EngineLab` never unmounts, so `useLabCraft` runs there and the Plan tab keeps its result while another
  tab is open — state moved into a component drawn only on the Plan tab would be dropped on every switch
  (the Item tab has always lost its result that way). `useSolveRunner` replaced three copies of the
  run-id guard (Lab, Item, Tablets): without a stamp per run, a superseded solve's `finally` clears
  `computing` while its replacement is still running. `useEngine` replaced three copies of the load.
  Two tests read component SOURCE by file name (`UserGuide.test.tsx`, `responsive.test.tsx`), so moving
  markup between files means updating them.

- **"Play it out" is a button, and it replays the request on screen** (2026-09-24, `CostSpread.tsx`,
  `CraftToSell.tsx`). Every exact gear plan can be played now — the replay learned a Desecration's offer
  (three draws, the cheapest to finish kept, an Echoes reroll once above `rerollAbove` with the omen
  charged only then), Essences, the Perfect Essence and the Omen of Light — but a play-out spends its whole
  4 s clock on any craft past two modifiers and fits a few hundred crafts into it (validation.md), so it
  runs when asked rather than on every solve. It solves the stored request again (`LabRun` / `ItemRun`:
  the request and what its result describes, which replaced five separate pieces of state) rather than
  the fields as they stand, so the spread always sits beside the numbers it describes — and it does not
  re-key the start panel (`markovRun`), being the same craft. The per-move bill (`spendByMove`) is
  tallied where the replay spends, so on gear it sums to the replay mean exactly; tablets keep
  `spendBreakdown`, whose fill-to-four Exalts are charged at the finish rather than as moves. Craft to
  sell reuses the Tablets tab's verdict, run plan and breakdown (`src/features/profit/`) and counts the
  white base as a tablet craft counts its first tablet. Gear sale prices have their own storage key
  (`gearPrices`), keyed by base + each slot's modifiers at their tiers — exactly what the trade search asks.

- **Find it in your stash** (simple page, 2026-11-20 to 2026-12-05). A box under the wanted mods that built a
  search text to paste into the game's stash or vendor search. Removed 2026-12-05, the maintainer's call; the code
  is in git history (`src/simple/stashRegex.ts`, `StashSearch.tsx`). Its search syntax (quotes, space, `|`, the
  250-character limit) was never confirmed in game.

- **Languages** (simple page, 2026-11-20; `src/lib/i18n.ts`, `src/simple/I18n.tsx`, `data/i18n/`). English
  is the source catalog; ko, ru, pt-BR, de, zh-CN, fr, es and ja each load as their own chunk only when asked, and a failed
  chunk falls back to English through `servesNewerBuild` (the daily redeploy renames chunks). A visit's
  language is `?lang=`, else the saved choice (`poe2htc.simple.lang`), else `navigator.languages`, else
  English. Words kept in state are `Msg` keys, not strings, so a language change redraws them without a
  reload; a solved card's step sentences (`words.ts`, LevelLadder) stay English in the catalogs on purpose and
  are said in the language as drawn (next note); the report text stays English. Plurals
  are `<key>.<form>` per `Intl.PluralRules`; i18nCatalogs.test.ts holds every catalog to English's keys and
  placeholders. `parsePrice` reads a decimal comma in every language. A German or Brazilian grouped thousand
  ("1.234,5") was read as 1.2345 until 2026-11-24; now, with both a dot and a comma, the last one written is
  the decimal point. A lone "1.234" still reads as 1.234: a dot alone is a decimal point. A comma before whole
  groups of three digits groups thousands since 2026-11-29 ("1,250" is 1250, "1,250,000" a million; two dots or
  more likewise, "1.250.000"): the app writes its own numbers that way ("Your budget of 1,250 ex"), a budget in
  exalts runs to thousands, and "1,250" read as 1.25, a thousand times too little, while "1,250,000" read as
  nothing (on the simple page a free base). A leading 0 ("0,125") or another group length ("1,25") is still a
  decimal comma, so a three-decimal German price above 1 ("1,250" for 1.25) now reads as 1250.

- **The page's English said in the language as drawn** (2026-12-11; `src/lib/gameText.ts`,
  `src/simple/GameTextLayer.tsx`). The planner builds step sentences in English and reads them back (words.ts and
  LevelLadder test their own words to pick a layout), and game names reach the page from a hundred places, so they
  are not turned into catalog keys: a MutationObserver says each text node (and `title`, `aria-label`,
  `placeholder`, `alt`) in the language just before paint, changing only the node's value, never the node, so
  React keeps its nodes (what Chrome's own translation broke, `installTranslateGuard`). Each node keeps its English,
  so a change of language says it again and English puts it back. Skipped: `translate="no"`, form fields, code.
  Two sources per language: `data/i18n/game/<lang>.json`, the game client's own names and mod lines from Exiled
  Exchange 2 (MIT, commit pinned in the file; `tools/refresh/game_i18n.mjs`, mods keyed by `modShape`), and
  `data/i18n/phrases/<lang>.json`, the site's sentences with `{parts}` said in turn (so a sentence's mod reads as
  the game says it). A value is kept whole with a word joiner after its sign and a non-breaking hyphen in its range;
  the searches and the item reader strip both. The searches (mods, bases, library, tips) match the local words
  beside the English through `currentText()`. What EE2 lacks (1.0's wordings, a quarter of
  the lines) and all of Chinese come from `tools/refresh/game_i18n_more.mjs` (2026-12-25): RePoE pairs a mod by its id
  in every language, poe2db's /cn/ pages by position with /us/. Run it after `game_i18n.mjs`. A wording that names the
  values in another order holds `{1}`, `{2}` for `#`; before, Korean and Japanese drew them swapped. EE2 also keyed a few "reduced"
  wordings by the "increased" line (German Spirit Reservation Efficiency read "verringerte"): `wrongWay` drops those. It looked only
  at "increased" lines until later that day, so "reduced Slowing Potency" stayed "increased" in fr, es and ja and "faster Curse
  Activation" stayed "slower" in pt-BR and ru: `game_i18n.mjs` pairs a line's wordings by position, and EE2 orders or counts
  them differently per language. It now checks "reduced" and "faster" lines too. EE2 writes some
  numbers out ("pro 100 maximalem Leben") where the English shape has a `#`: a wording with fewer places than the line has
  values is never filled (a number would be lost), so `mod` tries the line's `also` wordings next (2026-12-25). `cutShort`
  drops an EE2 wording left hanging on a joining word where RePoE has it whole. It asked for modifiers only until
  2026-12-30, so a base's own line ("Rain Skills fire an additional Projectile") stood in English on every item box: it reads
  `base_art.json`'s `implicits` too (Chinese from poe2db's base pages), and `gameText.ts` says a line with no number in it. The phrases
  files' list words (`@or`, `@and`, `@comma`) carry their own spaces: de's lost them once and joined "Aoder B".
- **Items copied from a non-English game** (2026-12-11; `src/lib/itemTextLang.ts`). `englishItemText` turns a
  copy in the page's language into the English the reader knows (`parseItem.ts` stays English): the client's own
  header words (`client_strings.js` per language, the `item` section of the game file), the base name (exact,
  else the longest local name inside the line), and each mod line by the local templates back to the English shape.
  An English copy is returned untouched, so English always works. Advanced headers keep their tier number but drop
  the tier's name.
  Since 2026-12-25 any language is read on any page: `languagesOf` guesses it from the script or its common words,
  `pasteLang.ts` loads that game file when such a text appears and the page reads again. Bare lines are turned too. Two
  English lines one wording stands for ("Leech"/"Leeches … as Life") are tried in turn against the base (`twinLines`).
  German, French, Spanish and Portuguese share an alphabet, so each is known by its words alone (`LATIN`): until later that
  day about 100 lines held none of them ("9% verlängerte Giftdauer") and stayed unread when pasted alone.
  `pasteLang.test.tsx` asks it of every line in the game files, and that no English line names a language: a refresh that
  brings a new wording fails there until its word is added.
  Every check on a copy's own words reads `englishItemText` first: the overlay's `matchItem` tested the raw copy
  for "Item Class:" and turned every non-English copy away until 2026-12-11 (and the overlay app's `isItemText`
  only passed English ones). The reader writes mod lines in lower case, so a comparison against the game data's
  text (`matchItem`'s `shapeOf`) is case-blind: it once called a plain German copy certain where the English
  one is not.
- **A start over in part 2 leads back to where part 1 really ends** (2026-12-30, `src/simple/trueRestart.ts`). Part 2 is solved from the
  clean item, so a start over was priced as part 1 again plus V(clean), though part 1 made again leaves the same junk; only the first try
  was carried from its endings. Kept: the solved moves, their cost worked out again. With E the average of V over the endings and R the
  chance the plan starts over from them before it finishes, W = V(clean) + (E - V(clean)) / (1 - R), and every item costs V(i) + R(i) (W - V(clean)).
  - Before → after, and 20,000 crafts played on the solved table, in ex for part 2: Acrid Wand ("one of" Spell Damage, then "one of" three
    suffixes) 772 → 1,178 (1,174 ± 10); Dex/Int Boots 5,070 → 4,295 (4,308 ± 36); Double Belt 3,287 → 3,173 (3,172 ± 24); Ancestral Tiara
    529 → 516 (516 ± 5). It is far out only where part 1 is cheap, and it goes down where the junk part 1 leaves is worth more than the clean item.
  - R is Gauss-Seidel over the table, nearest the finish first, with a jump to where the passes are heading every 15th (`jumpFrom`): a
    Warmonger Bow's plan plays 1,700 moves a craft, and 5,000 plain passes had not settled it (4.9 s; 0.8 s with the jumps). Most crafts take
    1 to 125 ms. The page takes a table whole up to `OVER_AT_ONCE` moves and in turns past it (`overOnce`, from `carryLater`), as step 1's endings are.
  - **A table can leave out what R needs.** A plan split at the fracture lists a locked item's outcomes only where its own start leads there
    (markovSplit.ts, step 5), and part 1 of that bow's library plan leaves locked items it never reaches: read as moves that lead nowhere,
    they never started over, and the plan's new bases fell from 18.4 to 11.0. R is unknown (NaN) where over 1% of the plan lies past such a
    move, and part 2 then costs what it did before: the old figure, low or high by however much a start over is.
    **Opened since, later the same day** (`MarkovOptions.openFrom`): step 5 also opens the locked states the plan reaches from every item part 1 can
    leave (`carryRoots`), so R is known on a new solve. The plan and its solved cost are the same (to the last few bits); the table grows by under 1%
    and the kept answer by about 1% (Warmonger Bow 189,294 → 190,335 states, processor time 71 → 71 to 80 s on a loaded box; a library helmet 219,165 →
    219,354, 71 → 77 s). Part 2 in ex, the orb priced at 2: a T3 belt (Life, then Fire and Cold) with 1,000 ex start overs 4,873 → 5,071, three T5
    resistances 3,986 → 4,180, a wand 9,847 → 9,993. A plan kept from before reads as it did, until it is solved again. `fractureRestart.test.ts`.
  - **Three steps carry twice** (a rune socketed last, `runeLast.ts`). Only the last step was carried, from the clean item's endings of the middle
    one; the middle was priced as if part 1 left a clean item. Now the middle one is carried from part 1, its endings are walked from there
    (`Starts`, `startsOf`), the last is carried from those, and a start over of the last pays what the middle really costs (`redo`:
    W = E + R (redo + W - V(clean))). Quarterstaves, whole craft: 15,411 → 15,711; 27,733 → 28,026; 13,121 → 13,732; two T4 elements first
    10,980 → 15,232. Such a craft agrees with crafts played on the tables (`runeLastCarry.test.ts`). `spentSoFar` counts only part 1 of such a plan
    now. A library recipe kept as notes alone still has its last step carried from the clean middle: a note holds no walk.
  - `withTrueRestart` makes a table of the new values, and the page draws everything from it: the headline, the cases, each card. What a
    start over pays is left as it is. The next best move's own R is not in the table, so its cost is shown only where that can't put it
    out by more than 1%. The finishes are played on the table as solved (`StageResult.solved`).
  - "What to buy" shifts by 1 / (1 - R) of what it did (`shiftFrom`), and the spread is played from the endings (`trueSpread`): moving the
    old one by the average said 9 in 10 wands are done for 2,040 ex of part 2, where it is 3,070.
  - How often a bone's offer is thrown back differs from item to item, so the omens (Echoes) are walked too, from each state's `actCost`
    (`shiftFrom` `plain`, `echoesPriceOf`). Scaled by the clean start's share instead, a jewel's list came to 8% over its cost (2026-12-30).
  - Part 2 goes on with the sibling resistance part 1 landed on, so the Flux part 1's list has for each time it is made is off the whole
    list again (`paidBefore`, wholeBuys.ts): the cost never had it (`fluxPaidTwice`), and an armour's list came to 18% over (2026-12-30).
  - The start-over round's plan is chosen on solved costs (`cheaperStage`), then weighed against the one that never starts over at this cost
    (`weighStartOvers`; `cheapestShown` for the library). A Gold Ring's is 5 ex dearer than that one.
  - A server note keeps R and V(clean) (`CarryNote.over`); one from before reads as it did until its step is sent again.
  - **Not done: solving once more at the new price.** The policy is exact for a start over that costs less, so another may be cheaper. Solved at
    `redo` + (W - V(clean)), the wand came down 4% (2.79 to 2.67 div) for a second solve, six crafts moved under 1%, and the boots came out
    11% dearer: V(clean) moves with the price, so one more solve does not land on the right one.
- **A white-base split's step 2 can start over, in a second round** (2026-11-20, `src/simple/restartStep.ts`).
  A split's step 2 starts from a Rare that cannot be bought again, so solved as a held item a lost step-1 mod
  was priced as rebuilt on that item. On an Acrid Wand wanting T1 Spell Damage and T1 Cast Speed (shipped sheet)
  the splits came to 428,245 and 444,218 ex; step 2 able to start over by redoing step 1 (`rebuyable`,
  `baseCost` = step 1's expected cost + a base: `redoCost`) brought them to 159,133 and 116,738. That step is
  dearer to solve (the wand's: 11.8 s against 1.5 s, interleaved medians of 3; 4-mod T2 boots' 96 s → 716 s), so
  the splits run as before and are shown first; then each step 2 able to start over is solved, and kept only
  exact and cheaper (`assemble`, `cheaperStage`). While it runs the plan shows "Still checking whether letting
  step 2 start over…" (`checking`); the progress bar restarts for this round's own steps, so round one's bar is
  not left at 100% beside a Stop button; the plan on screen can be shared meanwhile (a link saves it as shown,
  without the second round's answer, and its opener's page runs no second round: it solves only the steps the
  link holds); a change to the craft stops the round, as Stop does. A second-round step that fails, is stopped
  or is not exact is dropped without a word. The step it replaced stays in a saved plan (`superseded`), so a
  link still answers every step asked. The new step 2 goes up for the server's check (`rebuyable`:
  `seedableReq`). Fracture first's step 2 is treated the same way; where its lock is the only mod wanted on its
  side there is no step 2 at all (`fractureShape`).
  - **No size cap** (2026-11-21). The round first ran only where the held step 2 had at most 50,000 states
    (`WHOLE_STATE_CAP`), which skipped the crafts where it saves most. The maintainer's rule: a speed-up never
    compromises a craft's cost — only exact or provably no-dearer shortcuts — so it runs on every white-base
    split, after the first plan is shown, never before it. The measurement table is in `restartStep.ts`.
  - **Stuck at 100%, and a link without the plan** (2026-11-21, a white Quarterstaff with seven T1 mods and 3-mod T14
    boots on the live site). Each unfinished step's share of the bar stopped at 99%, but the whole bar was
    rounded: six of seven steps back and the last at 99% is 6.99 / 7, drawn as "100%" while fracture first's step 2
    ran its greedy search (markovEnvelope.ts: up to twelve solves, each restarting that step's own bar, which keeps
    its highest) for most of an hour, with the share button waiting for the final price. The bar now stops at 99%
    as a whole and is drawn rounded down (`stepsProgress`, `barPercent`). The share button now waits only for the
    first round (`firstRoundDone`), not for "putting the steps together" too. Separately, a saved plan held at most
    8 steps on both the server and the page (`MAX_STAGES`, `readPlan`), below the 10 the page sends (two splits,
    fracture first's three steps, three superseded step 2s): the server refused it and the link silently carried
    only the craft. Both are 16 now (`MAX_SHARED_STAGES`, `LARGEST_PAGE_PLAN`), and a link that could not save the
    plan says so (`share.unsaved`). A look-up on the solve server could also wait for good: its five-second clock
    stopped at the headers and its polls had none (`fetchText`, serverCache.ts).
  - **The craft all at once from a white base was weighed in the same round and taken out** (2026-11-21, the
    maintainer's call: the page keeps to prefixes first or suffixes first, and fracture first). On the wand it was
    the cheapest (101,670 ex shipped, 105,317 frozen, against 116,738 / 186,120 for the best split whose step 2
    can start over); on 4-mod T2 boots it saved 9% for 380 s of solving, and a 7-mod T1 Quarterstaff did not
    reach its first progress report in 10 minutes. A held item is still solved all at once too (`ordersToTry`).
  - **Serle's Triumph socketed last** (2026-12-05, `runeLast.ts`). A player's recipe for a white 7-mod Bolting
    Quarterstaff (3 of 4 T1 elemental prefixes, T1 crit chance, crit damage, +5 melee, attack speed, ilvl 81)
    socketed the rune at the very end and cost a third of ours. With the rune in from step 1 the item has a fourth
    suffix slot all craft long, and an Exalt made for one side keeps landing junk there; without it, three wanted
    suffixes fill the side and every Exalt lands a prefix. Shipped sheet that day (1 div = 660.1 ex): the four
    suffixes alone, rune in (suffixes first's step 1), 20,289 div. Socketed last, leaving crit damage, prefixes
    first: prefixes 260; three suffixes onto them 3,659 with a bone left on the item, 17,491 without bones, 15,105
    ending with none on it; the rune and crit damage 1,050 with a bone, 83,698 without (attack speed left instead:
    1,370). Suffixes first: three suffixes 3,856, the prefixes onto them 2,712 ending with no bone's mod, then the
    same step 3: 7,618 in all, against 16,415 prefixes first, so both sides first are solved (step 3 is the same
    request, solved once: `twinsOf`). Both later steps need the Desecration, and an item holds one desecrated mod
    at a time. **Step 2 is asked to finish with none on the item (`boneFreeEnd`, markovFromItem.ts)**:
    it may desecrate, but a bone's junk must be whittled or annulled off again by its end (the player's recipe does
    exactly that with a life-on-kill placeholder), and step 3, from that clean item, can desecrate. Pricing step 3 as
    if step 2 had left the bone free without asking it would have been a price for a plan nobody can follow. The
    suffix left for last is the likeliest to land (`modChance`); trying every one was weighed and left out: each is
    two ~30 minute solves on this craft. Step 1 has no essence twins (the splits' step 1 does). Making the socket
    a move inside the solver (it would pick the moment itself) was weighed and left out: about an hour per solve.
    **The step cards count slots against each step's own item (`stageCaps.ts`, 2026-12-09)**: they read the
    page's runes before, so steps 1 and 2, run without the rune, drew "Suffixes 3 of 4" on a three-suffix item, and
    the card's Chaos overfill check (a side past its cap loses one of its own mods) and "No suffix slot left" never
    fired there.
  - **A plan that can no longer win is stopped** (2026-12-05, `planSkip.ts`). Every shape is solved side by side;
    once a plan's finished steps (all but its last, which carry.ts and the second round re-price, and no ceiling)
    cost at least another finished plan's total (no floor), its remaining steps are skipped and a running one is
    cancelled (`pruneLosers`). It replaced fracture first's own check against step 0 (`zeroCost`). The other
    plan's total is read before carry.ts re-prices its last step from the endings of the one before.
    A split's step 2 stopped this way is settled, not still to come (`splitStepTwos`, restartStep.ts): until
    2026-12-05 it read as not back, `weighsRestarts` saw a split missing, and the second round (a step able to
    start over) was skipped for every plan, the winner's too, so its total could stay above the cheaper one.
  - **A group's free slots are counted from the members it still has** (2026-11-21). The simple page's free slots are
    each side's limit less the positions the wanted mods take (`positionsOf`, positions.ts), and a group took its
    `need` whatever it held. A group set to "all 3" with one member then removed still asked for 3 (the table shows
    2 of 2, and the solve was asked for 2), and a shared link may say any `need` up to 24: the craft lost a free slot
    it had, and a free slot only ever makes a craft cheaper (A FREE SLOT IS A COUNT PER SIDE, above). A group now takes
    at most its member count.

  - **A group's mod made in step 1 stays on the item, and any member of it can be carried** (2026-12-24). Every later step
    starts from `heldMods` (positions.ts): each lone mod and, of a group, its first `need` members. Fracture first's step 2
    listed the lone mods only. The page's total hid it (it holds step 2's whole table, so `indexEndings` found the real
    endings), but a table cut for the server keeps only `carryRoots`, the states holding the start's own mods. That cut had
    the same fault for every split: with "any 1 of" three resistances it kept the first one's states only, so a served
    plan's step 2 fell back to its start's price, and a library card's note read Cold's ending as Fire's (842.4 ex against
    the page's 846.4; "any 2 of 3" was not carried at all). `carryRoots` now keeps every member, and more of them than
    needed. An answer the server kept before then stays cut the old way until it is worked out again. A plan saved with the
    old step 2 opens as saved (`stepTwoBeforeGroups`, savedFracture.ts).

- **The full planner's upgrade wipe keeps the simple page's keys** (2026-12-06). `wipeStaleCache` (cacheWipe.ts) runs
  only in the full planner (/planner), clears localStorage when `app_version` differs (a first visit has none) and
  put back only `PREFS_PREFIX` keys. The simple page (/) shares the origin, and four of its keys sit outside the
  prefix: `simple-plan-ticks:<plan>` (the steps a player ticked off), `simple-plan-view2` (was `simple-plan-view` before one step at a time became the default, 2026-12-07), `simple-library-cards`,
  `poecs.whyTip.v1`. One click on the footer's planner link cleared them. The wipe now keeps `simple-` and `poecs.`
  too; a new simple-page key goes under `PREFS_PREFIX`, or under one of those. The same run cleared the tab's whole
  sessionStorage, where the simple page keeps its craft library filters (`poe2htc.simple.library.v2`) and the note
  that this tab already counted a creator's link (`poe2htc.simple.refSent.v1`): coming back from the planner lost the
  filters and counted the creator's visit again. sessionStorage now keeps the same keys (`clearAllBut`).

- **"Go on to goal N" opens step 2 on the item step 1 finished with** (2026-12-10). Step 2 of a split craft is drawn
  from step 1's MOST LIKELY ending (`carryOver`), so a rarer finish linked to a card holding another item: a player's
  Daggerfoot Shoes finished goal 3 on a 1.9% roll with no suffixes, and goal 4 opened with three junk suffixes. The
  link now sends the step-1 state whose move finished (`PartDone.from`: the card's own, or after a follow-up move the
  item the roll left), and step 2 redraws its route from the item that move finishes as (`Carry.fromEnding`, carry.ts
  `carriedIndex`). The drawn route folds every finished item onto one goal node (markovRoute.ts `canonical`), so the
  finish is read from step 1's table: that state's likeliest outcome that finishes. Only the cards change; the cost,
  what to buy and the spread stay the step's averages. Where step 2 has no whole route from that item (`drawable`),
  the note says the first card may not match. A folded row ("or one like it") sends its first item's finish.

- **Results are grouped by their WORDS, so words that leave a difference out hide an outcome** (2026-12-27).
  `walkthrough` (words.ts) adds up the chances of results that read the same and keeps the likeliest one's item.
  `outcomeWords` said nothing of a low roll taken off (`blocked`) or a named mod in the way (`obstacles`, which the junk
  counts leave out). A Chaos Orb on an amulet holding a low Life and a low Strength read "A prefix you did not ask for
  lands" for both 13.3% and 13.4%: one line, one item. Whatever tells two states apart on a card has to be in the words
  too. The words now name mods that did NOT land, so LevelLadder.tsx asks `landing()`, never `r.what`, which mod landed.
  `cardRows` counts the mods in the way per side, for the same reason.
  **Words can also be the same for a good result and a bad one** (2026-12-29): `fracturedTarget` names the mod of
  whatever POSITION the Fracturing Orb locked, its low roll and a mod in the way included. A ring holding a low
  Lightning Resistance read "The Fracturing Orb locks +#% to Lightning Resistance" at 25%, then "start over". Ask
  `present` / `blocked` / `obstacles` which one it is (`lockedWords`, stateWords.ts).

### Step cards checked by clicking every card of real 6-mod crafts (2026-12-10)

A crawler (Playwright, not committed: it solves for 15 to 60 minutes a craft) opened 6-mod crafts at tiers 2 and 3
by share link, clicked every result of every card one step at a time, then read the whole plan and compared each
result's item with the card it opens. What it found, all display, none in the solver:

- **Step 1 to step 2 linked to a clean item.** "Go on to goal N" jumped to step 2's first card (drawn from a clean
  Rare), whatever step 1 left on the side it ignores. Step 2 is now redrawn from that item (`fromEnding`, above),
  and the next ladder opens the card that reads the same (`partEnter.ts` `sameItem`: wanted mods, and other mods
  per side). The event is cancelable and the listener a layout effect: the PART_DONE before it can
  swap step 2's case and mount a new ladder, which must be listening by the time PART_ENTER is sent.
- **A mod "for step 2" that is yours.** Step 1 is solved without the other side's targets, so it cannot tell your
  suffix from junk; the player can. The done result offers one link per wanted mod of that side (`laterMods`), each
  opening the step 2 card that holds it. Solving step 1 with those targets as bonuses was not tried: a bigger state
  space on a step that already takes minutes, for a choice the player makes by reading the item.
- **Rolled and essence copies of one mod.** The simple page asks each mod "or its essence twin", and a crafted mod
  excludes only crafted ones of its family, so a state can hold both Cold Resistances. They printed alike: the card
  merged them (`cardRows` keyed on text), tagged the essence one with the rolled target's tier, and a Chaos finish
  that swapped the spare out drew four suffixes. `PolicyMod.essence` (`engineMap.ts`) tells them apart.
- **A two-mod finish from a level short of the last** read "on to goal N": only the last level's "you are done"
  was drawn as done.
- **A Flux finish**: the finished state names the asked resistance, the item holds its sibling; the finish drew both.

- **Step 1 finishing with an essence's copy was never carried.** Step 1 asks each mod as "it or its essence twin"
  (one slot), step 2 is solved holding only the rolled mod, so `indexEndings` found none of the boots craft's
  endings (each holds `Essence_FireResistance` or `Essence_ColdResistance`) and `carryOver` / `carriedCost` gave up:
  step 2 priced and drawn from a clean Rare. An ending now keeps, per wanted mod, the other mods of its slot
  (`alts`), and is read in step 2's words (`fit`): a mod step 2 has no position for becomes the one slot-mate it
  has. Never a guess between two (an "any 1 of A, B" slot). The server's notes get it through `keysOfValues`.
  Boots 56 → 63 div. Changing step 2's lattice to hold both copies was not tried: a bigger solve for the same answer.
  `fit` reads each mod once (`read`): an ending names the fractured (or desecrated) mod twice, in `present` and in
  `frac` / `flag`, and reading the second time found its slot-mate already `taken`, so a fractured essence copy kept
  its own name in `frac` and the ending matched no state of step 2 (2026-12-10).
- **Step 1 finishing with BOTH copies was still not carried** (later 2026-12-10). An Essence's mod is crafted and
  excludes only crafted mods of its family (`familiesOf`, traced to real items in `craftedFamily.test.ts`), so a Magic
  item that already rolled Fire Resistance takes an Essence of fire too: dexterity boots, Movement Speed T4 + Fire
  Resistance T4, suffixes first, other slots empty, end step 1 holding both 3.5% of the time on the page (27% in
  `carryBothCopies.test.ts`'s plainer step 1). That item is legal; step 2
  had no state for it, so `fit` left the essence copy unread and the whole carry gave up (step 2 drawn from the clean
  Rare, and "Go on to goal 2" opened on it). The second copy is now read as what it is in step 2: one more mod on its
  side that step 2 never asked for, junk (`isAccepting` counts it so). Its side comes from a new table field,
  `RouteTable.suffixes`, kept as `Ending.sides`; an answer or note kept before it has no sides and gives up, as
  before. Step 2 on those boots (shipped sheet, 2026-12-10): 594 ex drawn from the clean Rare → 1,089 ex carried (other slots empty: step 1's
  usual leftover junk prefix and the second copy both have to come off); 285 → 298 ex with other slots free.

### Cards past the cap are made as a player reaches them (2026-12-30)

A player's Tiara plan passed `LADDER_CARDS` (5,000 items). A result there read "Next, use Desecrate, then go to 3.115": it named one
move and linked to the card after several, so the desecrated mod was gone on 3.115 and no card said what took it off. The rule is now
that one card at a time never jumps over a move. `walkOf` keeps the walk open, and before a card is painted the ladder asks (`onNeed`)
for a card for each item its results leave (`Walk.add`). These cards are `late`: `cardRows` puts them after every other card and lets
them split none, because a number on screen, or in the path walked, must stay that card's. The whole plan and the recipe view still stop
at the cap, and there a result more than one move from its card says "then more moves".

The step card scans missed it because `bulk-check.cjs` skipped every "Next, use X, then go to N" result without comparing its item
with the card. It reports them now.

Following those plans by clicking (2026-12-30) found three more. The overlay named a card by its item's key, and an item past the cap had
none: the strip said "Your item is on this card" over the card before (`PLAN_GOTO` now asks `onNeed` first). Part 2 drawn from the item
part 1 left was a new object on every draw, so a price typed on the page threw the added cards away and went back to part 2's first card:
the plan `BestPlan` draws must be the same object until it changes. And the whole plan said "then use the same orb again" after another
orb. `flows.pastCap.test.tsx` sets the cap to one card, so every card is an added one; a cap of 8 or 40 in a build tests this fast.

### A result is facts first, its sentence second (2026-12-30)

The walk (`words.ts`) turned the solver's plan into sentences, and the cards, the map and the notes read those sentences back with
patterns to learn where a result leads and what it did to the item. By hand count 75 of the 131 step card issues listed by then came from
a card working something out again: a sentence misread, or two views that each read it their own way. Now:

- `outcomeChanges` (`stateWords.ts`) says what a result did as a list of `Change`s, and `walkOf` keeps it on each result as `did`, beside
  `after` (where the plan goes from there). `cardFacts.ts` holds both types and the questions asked of them.
- Sentences are MADE from those facts (`afterWords`, `changesWords`, `rollWords`; the recipe view's in `rowWords.ts`), and no sentence is read back
  to learn what a result did or where it leads. A card's own `Go` says where its link leads. A line an item is drawn with says which mod it
  is (`MiniLine.id`, from `linesReader`), and what is NEW and what came off is told by that. A line that turns into plain junk (`leftover`)
  drops it, or two results alike to the player stay two. Which card of the next part an item starts at (`partEnter.ts`) still goes by words.
- A solver's own text has `#` where the number goes, so a change names its mod (`mods`, `side`, `as`) and keeps no words of its own unless
  it has no mod to name. The recipe view once showed "+#%" on a Fracturing Orb's results for that reason; `cardResults.test.ts` looks for a `#`.
- `walkOf` keeps each distinct fact once (`oneDid`, `oneAfter`). Kept per result they took about three times the memory of the old
  sentences on a 1,450-card plan; shared, they take less than those did.
- `src/test/cardRules.ts` checks a whole plan's cards with no page drawn: the chances add up, a link opens the item it shows, an orb
  changes only what it can, no side holds too much, a fractured mod stays on. `cardRules.test.ts` runs it on real solves.

The card's own workings then left the component that draws it. `cardReader` (`cardResults.ts`) says every result of a card, the item each leaves
and where it leads (`Dest`), and `ladderIndex.ts` says where every card is; `LevelLadder.tsx` only draws. A link and a click on the result's
picture both go through the one `dest`. A result holds one `item`, the one in your hands after the move: its picture draws it and its
link opens the card for it, and `then` holds the move it needs first where that item has no card. `src/test/readCards.ts` reads a whole plan's cards the same way with no page, and
`cardResults.test.ts` follows every link on them: the item a result shows must be the one the card it opens draws.

One gap the rules leave open: the plan merges every finished item into one, so on a plan that ends with a Flux the walk's finished item can
hold another resistance than the one really made. The page looks the real one up (`realFinish.ts`).

**Which mod it was comes from the solver (2026-12-31).** Eight scans in a row still found new card bugs, and most were one thing: the page worked
out what a move did by comparing the words of two items. That can't tell an Essence's Lightning Damage from the rolled one, nor two mods the
solver swaps freely, so each fix was one more guess laid over the last (`landsAtMost`, `copyKept`, `keyOf`, three "same words" rules). Now each
mod carries the solver's own id (`PolicyMod.id`), and `src/lib/itemMoves.ts` is the one place that says what landed and what came off; a card's lines
are compared the same way in `lineChanges.ts`, with the marks a mod keeps for good (a bone's mod stays a bone's, a lock is never lost). A move that
finishes the item brings the list of what it really landed from each finish (`EnginePolicyEdge.ends`, from `outcomesOf`), because the plan draws
them all as one: where each finish lands another mod, the result says "Fire Resistance or Chaos Resistance lands". A plan saved before then has
neither, and goes by side, words and origin as before. Every card of some 420 crafts was read before and after: costs did not move, and the only
results that changed were those of an item holding one mod twice: the copy that lands is said by name. Of the two, the "second" is the one drawn as moved
(`lineChanges.ts`), unless a bone or a lock marks one of them, because the item had the mod before and still has it.

**One plan is worked out once (2026-12-31).** The map, the headings, the recipe and the tests each worked out part of a card for themselves: which
card an item is, what a result does, which mods the item lacks. `planView.ts` now gives all of them the same card (`level(li).card(ri)`, `.head(ri)`),
and the map draws the card's own results and links instead of naming the plan's edges again. The overlay already drew the page's cards; what it still
does alone is match a copied item to one (`matchItem.ts`), which no card can answer. Two counts of the wanted mods an item holds exist, one by words
(`wantedCount`) and one by the slots the solver sees (`lacking`): on 145 solved plans they agreed on every item.

**Parts are joined by one record (2026-12-31).** Each part is solved alone, the next from the item this one is asked to leave, so a wrong guess about
that item was only seen on a card: part 2 of a ring set aside at once still held the ring's locked Strength. `handOver.ts` reads what a part leaves once
(its ends as the next part reads them, for the cost, the note and the cards), and `partsFit` checks every plan before the page picks one: each mod the
next part starts with is one this part was asked for or its own item holds, and a lock is never on an item this part throws away. In a test a misfit throws,
so every page test that draws a plan in parts checks it. An end the next part has no state for is not a misfit: that part is then drawn from the clean item, as before.

**Sentences are built, not found again (2026-12-31).** The other languages used to find a sentence's parts by looking for "and", "or", "lands" and "removed" in it,
and a mod's own words hold those too: about fifteen of the last scans' bugs were a card half in English. `phrase` and `inRow` (`gameText.ts`) now keep how each sentence was made,
and `say` reads that first; one that was not built that way (a page's fixed text, a saved name) is still found by its words. A sentence kept in the phrases files as `@…` is
only ever said that way, because as a pattern it would swallow longer ones (`{junk} at modifier level {n} or above`). The test is every sentence of real cards in every
language (`leftEnglish.ts`: `cardDice`, `cardResults`, and the texts drawn in `everyLink`), not a list of examples. What is left in English is what the game's own file gives
in English (French has "#% more Spell Damage").

**No spot goes back to the old ways (2026-12-31).** The scan after those four changes found thirteen bugs, and ten were spots nobody had moved: a mod told by
"starts with", an "A or B" joined by hand, "Show every outcome" naming a result apart from its card. `src/test/oldWays.ts` reads the TypeScript program for them, by what
a value is and not what it is called: the words of a plan's mod or a card's line compared or looked up, a result worked out outside `planView`, a part's end
read outside `handOver`, a sentence joined from pieces. Of 210 spots about 70 moved; the rest are in `oldWaysAllowed.ts`, each with why its words are all there is to go by
(the game's copied item, a table kept by words, a plan saved before ids). `oldWays.test.ts` fails on a new one, and on a listed one that is gone. A line says who
made its mod in `MiniLine.mark`, and `nameOf` gives its name without that.
The next scan (about 210 new crafts) found fifteen bugs: nine were spots still left, none came from the four changes, and six were something else (three in the plans of a bought
base, which no scan had opened). Most of the nine were a mod's own words put straight into a sentence (`${m.text} is below …`), which the check did not
look at and now does.

A finished item is always the one the solved table says the move leaves (`finishReader`). The cards used to rebuild it from the plan's one
merged finished item where a plan had no table, which only a plan stopped by its search budget lacks: on 179 real plans read both ways, 16,070 of
17,610 finishes came out unlike the table's (some only in the order of the lines). Such a plan now brings the table of its own drawn states (`drawnTable`,
markovFromItem.ts), for this alone: it is not `routes`, because nothing may be costed from it or started from another item by it.

The change was compared with the version before it by the cards' HTML and what each link opens, on a set of real crafts, not by eye.

### Fracture first's step 0 drawn to the lock, and every goal checked against the last (2026-12-10)

A player's report: step 0's cards (the roll's ladder) ended "Step done! Go on to goal 2", and goal 2 opened on the
mod gold, no card spending a Fracturing Orb. Only the roll is a solve; the fill, the orb and the Annulments are
priced in `fractureFirst.ts` and were said only in the folded "How to lock it in" box. They are now cards of their
own (`LockIn.tsx` `lockCards`, drawn after the roll's last level, numbered on from it), from the item the clicked
finish leaves (the roll's first finished state until one is clicked): one top-up card with the orbs `fillOrbs` names
(the added mods drawn "Any mod", no side: which side an Exalt lands is not known here), the orb with its 1 in k hit
(each mod equally likely, the same assumption the price makes, shown "≈") and a start-over card for the rest, then
the Annulments. Building them as solver states (`EnginePolicyNode`s appended to the roll's route) was weighed: the
roll's "to finish" numbers and next-best moves are the roll's alone, and a mixed route would have shown both kinds.
The step's header now gives the whole step: `zero.cost`, `stepZeroBuys` (the roll's buys once a try, the fill, the
orb, the Annulments, a new base a retry) and `stepZeroSpread` (tries played out with a fixed seed over the roll's
own spread; rough, like every spread).

e2e S58/S59 (`checkHandoffs`) click every "Go on to goal" and fail when the next goal's first card holds a different
item, or a fractured, desecrated or essence mark that no card before it put there. They found a second bug:
`partEnter.ts` `sameItem` matched on wanted mods and per-side counts, so a plain junk prefix opened a card whose
junk prefix was desecrated; the marks are now part of the match.
A low roll was still matched as any junk until 2026-12-29: on a Ruby Ring (T2 life and fire, suffixes first), Life taken as
yours beside a Cold Resistance and two junk suffixes is finished (a Flux turns the Cold), so no card holds it, and the link
opened the card with a low Lightning Resistance, which the Flux can't finish (`fluxTurns`). A low roll the card names must now be on
the item. The other way round is still allowed, as `carry.ts` `describe` reads step 1's low roll as plain junk in step 2.
The result drew that low roll by name, "(blocks yours)", over a card that said "Junk suffix" (60 of the 241 "Go on to part 2" links
followed on that ring). The claim was false: a finish holds every mod its part wants, so nothing is left to block. A finishing
result now draws it as plain junk (`diffOf`, LevelLadder.tsx), and so does the finished item's box (`slotsOf`, StateStrip.tsx).
With the marks matched, a third showed: on Boots_dex (movement speed, then fire resistance) one step-1 ending holds the
essence and the rolled Fire Resistance at once, which step 2's table has no state for, so `indexEndings` failed and
`carryOver` dropped the whole carry, `fromEnding` with it; every "Go on to goal 2" then opened step 2's clean first
card. `fromEnding` is now kept on the stage (`StageResult.fromEnding`, display only: the cost stays the clean Rare's)
when the endings can't all be priced, so the link still opens step 2 drawn from the item clicked.

Not fixed, measured on a 4-core machine: a ring wanting T2 life, T2 fire resistance and four T3 mods answered in
40 minutes and then crashed the tab (5 GB) in the round that checks starting step 2 over; gloves with two T2 mods
had no answer after an hour. Long crafts go to the maintainer's PC.
- **Every result on a step card has a card of its own, however rare** (2026-12-10, the maintainer's call). `walkthrough`
  numbered only the items a roll of 0.1% or more leads to (or one that gains a wanted mod), so a rarer result was drawn
  with its next move as text: a 0.03% Desecration result read "Next, use Chaos Orb, then go to 3.117". A last pass
  (`grow(0)`) now numbers every item a numbered card's move can leave, after the likelier items and the busy repair
  loops have theirs, so on a craft past `LADDER_CARDS` the rare ones are what is left out. Daggerfoot Shoes (movement
  speed, % Evasion and Energy Shield, cold resistance, prefixes first): step 2 went from 1,321 cards with 9 such
  results to 1,441 with none; drawing the whole plan took about 12 s both ways (one card at a time draws one card).

### Creator links: unique visitors, bots left out (2026-12-09)

A creator's link (`?ref=<id>`, `creatorRef.ts`, `server/creatorVisits.mjs`) counted every tab it opened: a beacon sent
once per tab (sessionStorage) as soon as the page drew. The maintainer asked for unique visitors with bots removed, to
tell a sponsored creator what their video sent. Three layers, none keeping anything about the player:

- **The page**: the beacon goes only after the page has been on screen `VISIBLE_MS` (3 s; a background tab waits, a
  tab closed first sends nothing), never when `navigator.webdriver` says a script drives the browser, and says `first`
  when this browser has no mark for that creator this month (`poecs.refSeen.v1`: creator ids and months, never sent).
  Most crawlers and link previews never run the script at all.
- **The server** drops bots by User-Agent (`isBot`), and counts `visitors` only for `first`. A second `first` from the
  same address + User-Agent + ref the same UTC day (a private window, cleared storage) is a visit only: matched by a
  SHA-256 under a random salt that lives in memory and is replaced each day (Plausible's scheme), so no hash can be
  traced back or joined across days, and nothing but the counts is written.
- **Not chosen**: a cookie (a consent banner in the EU for an analytics cookie; localStorage set by our own script and
  read only by it is the lighter version of the same mark), keeping hashed addresses for the month (a stable hash of
  an address is personal data under GDPR), Cloudflare Web Analytics (counts page views and "visits", not unique
  visitors, by design; and the site is not on Cloudflare).

A unique visitor is a browser: one person on a phone and a PC counts twice, and one who clears storage counts again on
a later day. A restart (twice a day, the deploy cron) drops the day's salt, so the same-day check starts over then.
Months counted before this have no `visitors`. Playwright's browser is a bot here twice over (HeadlessChrome, webdriver):
SITE-7 posts with a desktop Chrome User-Agent.

### Price check and the price check extension (2026-12-01)

The maintainer asked for profit crafting: what a finished craft sells for against what it costs. A rare's price
can't come from anywhere the site may read. The trade site sends no CORS headers and our CSP's `connect-src` is
`'self'`, so the page can't read it. A server that asked it would be the automated extraction GGG's Terms of Use
forbid (§7(c), (f)), and every player's search would come from one address and hit the rate limit at once. poe.ninja's
PoE2 data has no rares, and GGG's developer API has no PoE2 listings.

Built instead, the Awakened PoE Trade way, the maintainer's call: a browser extension (`extension/`) the player
installs. One click on Price check sends one search from the player's own browser (`extension/trade.js`): the search,
then the first 10 listings. It reads the trade site's `X-Rate-Limit-*` headers and waits a period out one hit before a
limit; after a 429 it waits for `Retry-After`; it runs one check at a time and at least 4 s apart. The page and the
extension talk only through `window.postMessage` on the page's own window (`src/lib/priceHelper.ts`, which reads every
answer strictly). The background only takes messages from content scripts on our own origins.

The price is the middle of the cheapest 4 listings (`src/lib/sellPrice.ts` `priceOfListings`), so one bait listing
doesn't set it. Exalted, divine and chaos are converted at the price sheet's rates; other currencies are left out.

No price box, the maintainer's call: a player without the extension (phones included) sees the latest price
another player checked, from the shared price list (`server/sellPrices.mjs`). It holds one check per player per craft
(base, each mod at its tier and group, league), with a player hash that changes daily and is never an address. Each day's salt stays in memory (never on disk)
while that day's checks are kept, so a check on a later day replaces the player's earlier one: before 2026-12-02 a
player who checked on three days counted as three players in "N players checked it" and the 3x rule. Checks
stop counting after 3 days (a craft's newest is kept since 2026-12-04, below), and the whole list goes when the game data hash changes, so a new patch starts empty. With 3 or more
checks, a price more than 3x off the middle isn't shown. The UX review recommended keeping only typed prices, since
pooling trade data read by the extension is closer to what GGG's terms restrict. The maintainer chose to pool them.

The card (`src/simple/PriceCheck.tsx`) leads with the break-even, because trade prices are asking prices. Under a cost
that is only a bound it says no more than the bound allows: a floor can only call a loss, and a ceiling can only call a
profit. The run table is `planRuns` (the planner's Craft to sell) on the cost card's played-out costs. "Any N of
these" groups now search as a count of N (`gearSearch` `needs`), not 1.

Not verified from the cloud: a real search through the extension. Whether the trade site's human check stops an
extension's request, and whether a sign-in is needed, has to be tried in a real browser. What IS tested (2026-12-02,
`e2e/site.spec.ts` SITE-9): the real extension loaded into Chromium finds the page, its background makes the two
trade requests (answered by the test), and the price comes back to the card.

The shared list's player hash once read the FIRST X-Forwarded-For entry (2026-12-01 to 12-02). The browser writes
that one; Caddy appends the address it saw last. So one machine could post a check as any number of "players", and
past three the outlier rule follows the middle, so one person could set a craft's price. It reads `addressOf` (the
last entry) now, as the library's count does (SITE-6).

The same hash also mixed in the User-Agent until 2026-12-03, and the browser writes that too: one machine sending three
made-up browser names was three "players" and set the price the same way. The hash is the address alone now, so two
players behind one address (a household, a carrier's shared address) count once and the newer check replaces the
older (`sellPrices.test.mjs`, "counts one machine once").

A craft's checks can be for different results since 2026-12-27 (`tiers`, SellPicks.tsx), but `summaryOf` first counted them
as one: a price for tier 1 Life read "confirmed by 2 players" when the other player had priced tier 3. Only checks of the
same result confirm it or count as its players (`resultOf`). Which price is shown is unchanged: the newest, and the far-off
rule still reads every check, so a made-up price can't dodge it by naming tiers nobody else picked.

A craft is keyed by what its groups hold, not by the numbers the page gave them (`cleanSpec`, `src/lib/sellPrice.ts`).
Until 2026-12-04 groups were numbered by the first mod each held; two pseudo resistances on a ring ("at least 30%
Fire", "at least 30% Cold") both hold "+#% to all Elemental Resistances" at the same tier, so that first mod tied and
the page's own numbers decided, and Fire-then-Cold and Cold-then-Fire were two crafts with two shared prices (and a
library grade could miss a price checked on the page). Groups are now ordered by their whole sorted contents; where no
two groups start with the same mod that is the old order, so no price already saved moved (`sellPrice.test.ts`).

**A search that names no class is never run** (2026-12-10). `gearSearch` filters by the base's trade category
(`TRADE_CATEGORY`) and, when the page knows it, the base's name. 1.0's traps have no category in Exiled Exchange 2's
pinned map, so a trap planned from white built a search with neither: every item class with those stats, priced as the
trap and reported to the shared list. `gearSearch` now says `classless`; the Price check card builds no search (its
button stays off), `searchOfSpec` gives none (Check one craft marks the craft searched, the profit hunt reads no price)
and the full app's trade link is left out, as `whiteBaseSearch` already was for such a class. A trap with a base name
(a pasted item) is searched by that name. Traps have had a category since 2026-12-30 (`weapon.trap`, read on the trade site: 47,527
listings for one % Physical Damage search), so no gear class is classless now; the guard stays for the next new one
(`gearTrade.test.ts`, `PriceCheck.test.tsx`, `HelpCheck.test.tsx`).

### Opening a craft checks its price; the library's "Best profit"; the extension's page (2026-12-04)

The maintainer asked for the price check extension to be offered on the site, and for "they click a craft, then it
finds the price on trade", plus a profit finder over the library. Mockup and UX review: project files
`craft-profit/`.

- **The check runs by itself** (`PriceCheck.tsx`, `auto`): once per craft opened, `AUTO_DELAY_MS` (600 ms) after the
  card shows and once the shared list has answered. The click that opened the craft is the one search. Not when
  another player's check of the same craft is under `FRESH_MS` (1 hour) old: that price shows, and the player's trade
  allowance is kept for crafts nobody checked. A card left before its timer fires searches nothing, so flicking
  through crafts searches only the one the player stops on.
- **"Best profit"** (`src/simple/libraryProfit.ts`): every grade in the library is looked up in the shared list in one
  request (`POST /api/sellprice/many`, at most 1,000 specs, a look-up only), under the spec its opened Price check
  card uses (`gradeSpec`: the saved plan's craft code where the page opens one, else `gradeTargets`), so a price
  checked on a plan shows in the library and the other way round. Profit is read through the cost's bound as the card
  reads it (`profitOf`): under "at most" only a profit, under "at least" only a loss. The library's costs leave out
  the white base, so the line says so. The library never searches trade itself: the trade site allows a handful of
  searches a minute per player (its limits are dynamic, read from every answer's headers), so a whole library would
  take most of an hour and hit "slow down"; and GGG staff call automation of any kind botting (forum thread 3474232,
  2024-01-04). A craft nobody checked says "No sell price yet. Open it to check".
- **The extension's page** (`PriceExtensionView.tsx`, `#price-check-extension`, linked from the header, the footer
  and every Price check card without the extension). It offers only stores listed in
  `data/simple/price-extension.json`, and says "Coming soon" until then. Stores, not a download: Chrome on Windows
  and Mac installs extensions only from the Chrome Web Store (developer.chrome.com, "Windows and Mac installs must
  come from Chrome Web Store"); Firefox installs a file from a link only once Mozilla has signed it, so
  addons.mozilla.org is the simpler route and updates itself.
- **What GGG says** (checked 2026-12-04): the developer docs list no trade endpoints, and say requests for other
  internal website APIs are denied; staff say they can't promise any third-party tool stays allowed. Awakened PoE
  Trade and Exiled Exchange 2 have made the same searches from players' machines for years. Asking GGG support before
  publishing was suggested to the maintainer.
- **The last searched price stays** (the maintainer's call, 2026-12-04): a craft's newest check is kept whatever its
  age, until the next patch wipes the list (`sellPrices.mjs` `prune`, `summaryOf`), and shows with its age ("Checked
  5 days ago by one player"). Checks older than 3 days still stop counting as players and in the outlier rule; past
  that, the newest is shown as one player's. Before, a craft's price vanished 3 days after its last check.
- **Saved prices show to every player**, extension or not, phones included (the maintainer's call, 2026-12-04, asked
  again when "they will need to download the extension" was weighed): only checking a new price needs it.
- **Tried against the live trade site** (2026-12-04, from the maintainer's PC, the real unpacked extension in
  Chromium, the branch's build served locally): Cloudflare's "verify you are human" page stood in front of
  `/trade2` (403, `cf-mitigated: challenge`) and nobody ticked it, yet every search and fetch the extension's
  background made came back 200 JSON. So the human check doesn't stop the extension; it does stop a player opening
  "See listings on trade" until they tick it. No sign-in was needed. The card's price was exactly the middle of the
  cheapest 4 listings the fetch returned. Limits seen (rule `Ip`): search 5/10 s, 15/60 s, 30/300 s, 600/6 h; fetch
  12/4 s, 16/12 s, 50/300 s, 1000/6 h. One check is one search plus one fetch.
- **The extension waits out its own gap** (`trade.js` `makeChecker`, since 2026-12-04): that live run found the
  fifth craft opened about 4 s after the fourth told "Trade asked to slow down" while trade's state was 2 of 5
  searches: the 4 s minimum gap answered 'rate' at once. Now it sleeps out its own caution (the gap, a limit one hit
  from full) up to `MAX_SELF_WAIT_MS` (20 s, inside the page's 45 s timeout) and searches; 'rate' is only a 429, a
  penalty the headers say is in force, or a caution longer than that.
- **Its limit state outlives the background** (`background.js`, since 2026-12-04): Chrome stops an idle MV3 service
  worker after about 30 s, so a penalty, a caution and the last search time kept only in memory were forgotten and a
  fresh worker could ask early. `makeChecker` takes `saved` and reports `onState`; background.js keeps them in
  `storage.local` (not `storage.session`, so a browser restart keeps a penalty too), hence the `storage` permission.
- **Every window is tested** (`priceExtension.test.ts`, "against a trade site that enforces every window"): a fake
  trade site enforcing the live rules above per endpoint, eight hours of a player opening a craft every half second
  and again the moment "slow down" lifts: no request is ever refused or sent during a penalty, no window is ever
  exceeded, and the 6-hour search limit is what holds it back. Also: no request during a 30-minute penalty, and a
  penalty and the 4 s gap survive a restart. Mutation-checked (caution off, `saved` ignored, `Retry-After` ignored).
- **Tests**: SITE-9 (the real extension: one search, then reopening the craft runs none), SITE-12 (the real
  extension under a 429 and with nothing listed), SITE-11 (the page and the library's look-up), `PriceCheck.test.tsx`
  (the automatic check once, not under a fresh price, not after leaving), `RecipeLibraryProfit.test.tsx`.


### Publishing the extension, and splitting checks between players (2026-12-06)

The maintainer wanted the extension in both stores so players' checks pool, and no two players checking the same
craft. **Packaging**: one source folder, two manifests (`tools/extension/package.mjs`): the Chrome Web Store warns on
`background.scripts` in a Manifest V3 extension, and addons.mozilla.org refuses to sign a NEW extension without
`browser_specific_settings.gecko.data_collection_permissions` (required since 2025-11-03; "none": the extension sends
nothing about the player anywhere, only the page reports one price). Store copies drop `localhost`. Both stores ask for
a privacy policy link: `public/privacy/` (every sentence traced, copy-audit row 192). The Chrome dashboard can't be
driven from the Claude desktop app's browser pane, so its upload is the maintainer's own.

**Keep looking** (2026-12-07, `src/simple/profitHunt.ts`): the first live press landed the maintainer on a craft that
loses (an Ancestral Tiara costing ~2.9 div that sold for ~0.08 div), so one press of "Look for profit crafts" now goes
on. Price jobs loop inside `ProfitHelp`; a solve job hands the press (`Hunt`: searches left, losses) to the planner,
which shares the plan, reads the SERVER's cost for it (the same number the row shows, not the planner's own total),
prices it with `priceCraft` (shared price under an hour old, else one search; the Price check card's own automatic
search is off meanwhile so the craft is searched once) and either stays (it pays: `pays`, exact or "at most" cost
only) or hands the press back (`huntResume`), where `ProfitHelp` waits for the extension's hello before going on. At
most `HUNT_MAX` (10) crafts per press. Without the extension the press ends once the craft is shared, as before.

**Pooled resistances and easier grades** (2026-12-07, the maintainer's calls): a player caps fire, cold and lightning
resistance with whatever rolls, so "life + fire + cold" and "life + cold + lightning" are one item to a buyer, and
counted apart neither reached the list. `tools/demand/group.mjs` takes `pooled` (the single fire, cold and lightning
resistance mods, `src/lib/pooled.ts` `isPooled`, read off `mods.json` by `knownIds`) and counts an item's pooled mods as
tokens `~pool1..3`, best tier first; a set takes them only from 1 up, or a full item's "three mods + ~pool2" would be a
second "one of the pool" set (group.test.mjs). A group carries `pooled` (how many) and its key ends `|resN`. The page
reads it into `Recipe.anyOf` (the base's own pooled mods, `pooledAmong`), `gradeTargets` puts them in slot 1 with that
`need`, the MDP solves the disjunction directly (packages/optimizer/src/slots.ts) and the trade spec carries the group,
so the price is a count group too. `planFits` takes a plan only if it aims for at least `pooled` of the pool. Chaos is
left out: it is scarcer and priced apart. Before this, every popular item was worked out at ONE grade, its wearers'
median tier: ladder gear is T1 to T2, so the cheap crafts were never costed. `gradesOf` now gives T1 to 4 first, then
that grade, and `nextSolve` hands out every item's easiest grade before any harder one (claims are per item and grade).
`groupDemand`'s `keepRatio` is 1 here (it stays 0.9 for the maintainer's ladder file): at 0.9 a 2-mod set worn by 100
vanished under a 3-mod set worn by 92, and with it the easier craft. `top` went from 60 to 100 for the extra rows.
Old solves of an item with named resistances are orphaned by the new keys; they are re-worked as the pooled item.

**Base to a finished item** (2026-12-07, the maintainer's calls): the 2- to 4-mod subsets were half items. A plan for
one ends with only those mods and the other slots EMPTY (the MDP's accepting state with no spare slots demands zero
junk), and the price search counted half-empty listings too, so both sides priced an item nobody buys. Now the server
passes `whole` to `groupDemand`: only items `isFinished` calls finished (every prefix and suffix the base holds filled,
read off `mods.json` `type` and `base_items.json` `limits` by `knownIds`) count, each as its one whole set, and the
containment fold is off (a finished item's wearers wear no smaller set as a whole item). An item that lost a Perfect
Essence mod on reading reads as unfinished and is left out. The price check (and "Check one craft") briefly added the trade
site's empty prefix and empty suffix pseudo filters at max 0, but they found none of the finished items listed (a 2 + 2
Absent Amulet, 157 listed, and a 3 + 3 Tiara, 734 listed, 2026-12-07), so they were taken out: the search asks for the
item's whole finished set, which only a full item matches. Tiers: `Recipe.topTier`
(`src/lib/topTier.ts`: any "+# to Level of all ... Skills", "+# to Spirit" or "#% increased Spirit" line) stays Tier 1
in every grade; `gradeTargets` lowers only the rest. Measured 2026-12-07 in the cloud e2e browser: a finished six-mod
wand at Tier 1 to 4 shows a first cost within seconds, but the full solve (weighing Fracturing, Whittling and Lock)
was at 80% after 5 minutes, so SITE-17 uses a finished Sapphire (2 + 2) to stay short. After 30 minutes it was still in
the second round (restarting step 2), so "Look for profit crafts" now shares the plan once `firstRoundDone`, as Copy
link already may, and sends `early`: the server keeps an exact cost as `upper` ("at most"), honest because the plan is
real and the second round only ever lowers it; a finished (exact) plan that costs no more replaces it (`firmer`).

A floor never pushes out a cost (2026-12-08): a plan whose cheapest way holds a step with bound `lower` (a step from an
item that stopped early reads "at least", `fillCore.mjs` `cheapestWay`) is below the real cost by nature. `solved`
ranked same-day plans by cost alone, so such a floor replaced the finished plan, and every finished plan after it was
refused for costing more; the row then read "≤ profit" for good. `replaces` now ranks on the same day: a plan that
says the cost (exact, or an early "at most") always beats a floor, and of two floors the higher one stays.

**Build by build** (2026-12-07, the maintainer's call): the league's mixed top list repeats no whole item (the 4 Gold
Amulets among the top 20 of one build were all different), but one build does: 7 of the top 20 Gemling Legionnaire
Whirling Slash characters wore the same finished Absent Amulet, read by hand that day. `ninjaRead.js` `walkStep` walks
the plain list: each top class's list (`?class=`, its top skill read off `li[data-filter-dimension="skills"]` and
`.filter-percentage`), each class + skill list (`&skills=`, its character links), then characters, the builds in turn
(`perBuild` 10). Classes come from the page's own `build-index-state` answer (`leagueBuilds[].statistics`), caught by
ninja-capture.js; skills only exist in the DOM (the list's search API is protected and is never called). Our list
tabs end `#poecs-build` and answer once; a list that never answers is tried twice (`MAX_TRIES`), then passed over.
That item held a Perfect Essence mod (`PerfectEssence_AllDefences`), which `craftableIds` and `offered` used to drop,
so it read as a 3-mod, unfinished item and was never listed: both now keep Perfect Essence mods (the planner works them
out, share.ts reads them). 
**Whose gear** (2026-12-14): the builds page is one app, so a character opened after another keeps the first one's
answer in ninja-capture.js's copy. `readCharacter` took the longest rare-item list of any answer, so the second
character was read wearing the first one's gear whenever the first wore as many rares (and those items counted twice
toward `worn`). It now reads the newest answer that names the character (`namesCharacter`: a `name` near the top);
else, of answers naming no one, the newest that came while that character's address was open (the copy keeps each
answer's `pages` entry); else none. The copy also stopped keeping at its 40th answer, so a long session read every
later character from earlier answers: it now keeps the newest 40 and a `count` of all, which ninja.js watches.
**Splitting checks** (copy-audit row 193): the server marks a craft "being checked" (`claim`, `CLAIM_MS` 2 min, memory
only) before a player's extension searches it; another player opening it waits for that price (the card asks the list
every `OTHERS_POLL_MS`) instead of searching. "Check one craft" in the library sends the page's crafts (profit crafts
first) to `next`, which hands this player one with no price from the last day that nobody else holds. A search that
finds no listings to price is told to the list too (`searched`, POST `/api/sellprice/searched`, memory only, at most
`MAX_EMPTY`): it frees the mark and `next` leaves that craft out for `NEED_MS`. Without it (found 2026-12-06) a craft
nobody lists never got a price, so it sorted first forever and every press of "Check one craft", every player's,
searched it again; and a player opening it waited the full two minutes for a price that wasn't coming. `next` reads at most `MAX_MANY` (1,000) specs and refuses a longer list whole, so the page asks in parts of that size, most wanted first, until a part has a craft to hand out (`nextCraft`, 2026-12-13: with more than 1,000 crafts listed, every press failed with the server error); the crafts in parts never asked count toward "still need a price" as the page counts them. Weighed and
turned down: background checks the extension runs by itself, handed out by the server. That is automated use of the
trade site (GGG's terms), it looks like a bot network spreading searches over many addresses, a "slow down" penalty
would stop the player's own trading, a signed-in player's searches carry their account, and the Chrome Web Store
looks hard at extensions using a player's browser for the developer's work. One press, one search keeps the rule of
2026-12-01.

### Profit crafts built by players: a plan counts only at its grade (2026-12-07)

"Look for profit crafts" hands a player a popular item and a grade; their browser solves it and sends the saved
plan's link to `/api/profit/solved` (`server/profitCrafts.mjs`), which reads the cost off the plan. It first checked
only the base and the mod ids, so a plan for the same mods at lower tiers or another item level (a player who
loosened a tier before solving, or anyone posting by hand) was recorded as the grade handed out, and on a day's
prices the CHEAPER plan wins: one such plan listed the item as far cheaper to make, so Profit crafts called it a
profit. `planFits` now also asks for the item level the item is worn at, in every step, and every step's tier for
each wanted mod at the grade's tier or better. That tier is `gradeTier`, the page's `gradeTargets` rule (the floor,
capped by the mod's tier count and by item level), and `profitGrade.test.ts` holds the two equal on every library
recipe. Not checked yet: a wanted mod sharing a `slot` with a mod outside the item (an "either" pair), which the
page only makes for essence twins.

The plan's price day (2026-12-07): a saved plan's `asOf` is any text up to 40 characters (`server/shares.mjs`), and
`solved` kept `planCost`'s `pricesOf` as given. A plan with none, or one that is not a day, was dropped by the page
(`profitShared.ts` `readGrade` asks for `YYYY-MM-DD`) while the server counted the job as done, so the craft showed
no cost and was never handed to anyone again; and a day after today (`9999-12-31`, or `zzzz`, which sorts above any
digit) outranked every later day's plan for good, since a newer day replaces an older one by string order. `solved`
now refuses (`no price day`) a plan whose day is not `YYYY-MM-DD` or is after the server's own UTC day.

One player, one reader (2026-12-08): each character keeps the daily hash of the player who read it (`by`), and the
hash's salt was thrown away at midnight, so one player reading on three days was three "Players who read them" and
passed a `minReaders` of 2 alone; a craft handed out at 23:57 was also "held by another player" for the same player at
00:02, who was handed the next one. As in `sellPrices.mjs` (2026-12-02), each day's salt now stays in memory while that
day's reads are kept (`wasOf`): a player's report moves their earlier days' characters to today's hash, and their own
claim is theirs across midnight. A server restart still forgets the salts, so a reader before it and after it counts twice.

### Typed sell prices replace the extension; Profit crafts lists what players priced (2026-12-18)

The extension sections above are HISTORY: `extension/`, `tools/extension/`, `tools/demand/`, the poe.ninja readers,
`server/profitCrafts.mjs`, `profitResolve.mjs`, "Look for profit crafts" and "Check one craft" were removed
2026-12-18, the maintainer's call ("the profit craft page doesn't really make sense"). The extension never reached a
store, so the live Profit crafts page had nothing on it. Now: the solver finds the cost, a player types the trade
price on the "Sell it?" card (`PriceCheck.tsx`), and a price above the cost puts the craft on the page.

- One route, `POST /api/profit/price` `{spec, price, share?}`: the price always joins the shared list
  (`sellPrices.mjs` `report`, one per player a day); `share` (a saved plan's id) only when the page thinks it pays.
- The server never takes the page's word for the cost: `profitListings.mjs` reads the saved plan, checks `planMakes`
  (a from-white step 1 on that base, every wanted mod aimed at that tier or better, and the finishing step held to
  the spec's groups: a mod priced on its own may not be "any 1 of" there, a group may not need fewer; 2026-12-18,
  before that a plan for "any 1 of fire, cold" listed the fire-and-cold item at the easier item's cost; essence twins
  read as one mod through `twinKeyOf`, and each twin a step asks is held to the number the spec's tier gives,
  `tierFloors`, as the page's `twinTier` picks it: until 2026-12-20 a plan file asking life at T1 "or its essence at its
  lowest level" passed, the price listed against the easier item's cost), reads `planCost` (which leaves out
  the first white base) and adds the base price the plan's craft code carries (`baseDivOf`, `bd`). A plan with no base
  price is refused ("no base price"): the 2026-12-16 finds all looked profitable only because their bases were free.
- A floor ("at least X") never lists, since profit can't be shown. A newer price day replaces an older plan; on the
  same day the cheaper plan stays (`replaces`). A listed row keeps its loss when the price falls (never hidden).
- The page's live answer uses the typed price before the shared one, so the player sees the verdict as they type.
  A typed divine price is turned into exalts with the sheet's Divine Orb rate (`ListingRates`).

### "Fill in the price": the add-on comes back, on a press only (2026-12-26)

The maintainer asked for the add-on to fill the box beside each trade link. Two designs were shown, a button and filling
by itself; the button was chosen. GGG's staff can't promise any tool stays allowed (forum 3474232, 2024-01-04) and its
developer docs refuse access to the site's internal API, so a search per page view would be the riskier half.

- `extension/` is the 2026-12-01 one cut down: no poe.ninja reading, no jobs, no Profit crafts button. `trade.js` is as it was.
- The button asks exactly what the link asks: `searchOfUrl` reads the search back out of the `tradeUrl` address, so the two can't
  drift, and a new trade link only needs wrapping in `FillPrice`.
- One press, one search (the maintainer's call, 2026-12-27): checks must stay manual, so "Fill in all 3 prices" on "Sell it?",
  three searches a press, became a button beside each price.
- The page averages, not the add-on (`averageOfListings`): it holds the currency rates, and a change needs no store review.
- An answer for a link that has since changed is dropped (`FillPrice` aborts when its urls change), or the last base's price would
  land in the next one's box. The "Average of…" line goes once the box holds anything else.
- Store links live in `data/simple/price-extension.json`. While empty, only the Tools page mentions the add-on ("Coming soon").
- SITE-9 loads the real add-on in Chromium with the trade site answered by the test.

### "Start from a bought base?" (2026-12-27)

A player's question: with Spirit at 1 chaos and +3 Spell Skills at 13 divine on an amulet, which one to buy and fracture? The
planner priced the ROLL of each mod, never a listing. `boughtBases.ts` (what can be bought, the searches), `boughtPlans.ts`
(the plans), `compareBases.ts` (solving them), `FindBases.tsx` (the card).

- **Solve the whole craft from the bought item, never one side at a time.** Measured at that day's prices on a 4-mod amulet from
  a bought Spirit base: whole 152 div, one side at a time 336 or 285, fractured first 397, white base 332.
- **Read what a plan does with the orb off the plan** (`wayOf`). That 152 div plan uses about one Fracturing Orb a craft partway;
  with none it is 211. It was first drawn as "don't fracture it", which was wrong: hence "not first, but partway when it pays".
- The whole plan can do all that "fracture it first" does, so first wins only where the whole can't be solved. It is
  still worked out: it is the question players ask, and it is quick.
- Time, one thread, whole craft from one base: 4 mods 24 to 63 s, 5 mods 142 s, 6 mods 415 s. A way is dropped once what it has
  already cost passes the best known.
- `BuyProvider`'s key must not change when a bought plan goes on the page: it remounted everything under it, and the card
  lost its prices and its "Go back" (caught by flows.findBases.test.tsx).
- A price of 0, or orbs far cheaper than the base, makes throwing the item away the best move, so a test's plan has no cards to follow.

### "Which base should you start with?" (2027-01-01)

`StartChoice.tsx`, on the bought bases' own plans and solves (`boughtPlans.ts`, `compareBases.ts`). Three cards stood under a plan, each with its own
prices and answers, and a player could not tell which to follow: "Start from this item" jumped into the white base's plan, which went on to
start over from white bases. One card now lists every start, and each cost is a plan solved from that start.

- **The Fracturing Orb is left out of a white base's steps, the Forgemarks are not** (`OrbOptions.orb`): on a Solar Amulet they took it from about 187 div to 161.
- **A Rare kept as it is** holds three stand-ins (`standIns`), plain mods of the base nobody asked for, so the plan pays for taking them off.
- **`each`** (compareBases.ts): every start's cost is the answer, so a way is dropped only for a cheaper way of the same start, with and without the orb apart.
- **"Worth it under"** (`baseWorth.ts`): the cost from a base is concave in its price (the cheapest of plans that each buy some number of them), so
  a line through one solved point, its slope the bases that plan buys, never lies under the cost. Newton steps on it reach the break-even from below
  in two or three solves, and stopping early only says a lower price. These solves are `small`: one that grows big is given up.
  A Rare is sized kept as it is too (`worthKept`), after every Magic one: sized for fracturing alone, it read "Not worth buying" beside a 17 ex craft
  against 436 from a white base. Where fracturing it is worth something, one solve at that price says whether keeping it is worth more.
- **The gate** (`solved.gate`): on a craft worked out from the form, the card stands alone until a start is picked. Not for a saved or shared plan, which opens as it was.
- **It shows while the white base's checks go on**, as soon as that base has a cost: on a Solar Amulet at 33 seconds, not past ten minutes. What the player
  asks for runs ahead of those checks (`first`, parallel.ts). The card stays mounted when they end (`BuyProvider`'s `plan`, not its key): keyed by
  the plan, a price being typed at that moment lost the rest of its digits.
- **"Don't fracture" is not tried with the Forgemarks** (`unlocked`): 75 div against 77 on that amulet, in 45 seconds against 140. **A second way of a start
  that has a cost is given up once it grows big** (`spare`), and every start gets a first figure before any is weighed to the end.
- Before it, "Which mod should be fractured?" (2026-12-31) had the player's own fracturing from a white base as a start. Off-list fractured mods were
  designed, measured and turned down by the maintainer (2026-12-31).

### Buying an item: whose quality, whose rune; and what step 0's roll leaves (2026-12-29)

- **A bought item takes bases out of the finish.** `finish` holds the quality of every white base the craft throws away, and went whole
  into "left to pay" from an item. A Ruby Ring on nearly free bases read "8 items and about 340 div of crafting", 338 of it catalysts
  for ~2,160 bases nobody used. `allOffers` (`AlsoPaid`) counts one fill per item bought, plus the bases still used: after a miss when only one is
  bought, and a later step's start overs. The counts are `newBases`' own, taken apart (`basesBy`), so at an item's worth the total is
  the plan's exactly, whichever way a miss is counted; any other split makes "buy" and the total disagree near the worth.
- **The suffix rune is in an item with a fourth suffix.** Its price comes off such an offer, and back on by the chance the plan goes to a white
  base after all. The range of other mods (`widen`) compares all that is left to pay, so an item made without the rune is not
  taken for one made with it.
- **The drawn plan folds every finished item into one** (`canonical`, markovRoute.ts), the mod alone. `stepZeroCost` read it, and charged three
  Exalted Orbs a try where a roll may leave three other mods: 4 to 7 ex of ~23,500. The table has the real endings
  (`endingsOf`), and the server's note of any step from a white base already kept them (`carry.endings`), so the page, a route-only answer
  and fillCore.mjs agree with nothing new saved. A saved plan keeps its step 0's own count (`fills`); one from before has none and lists three.

- **An okay mod part 1 left takes its family out of the next roll too** (2026-12-30). `landedOn` (carry.ts) reads part 1's junk on the
  other side as the mods it may be; a wanted mod or a junk one took its family out, an okay one ("Anything except mods I don't want")
  did not, so two okay prefixes on a quiver came up 48% of the time for 42% played. Part 2 read too cheap: 475 ex for 518 played on
  a quiver, 91 for 100 on a belt, 1,919 for 1,996 on boots. With it: 500, 99 and 2,033 (played by the game emulator, +-1 to 2%).
- **A Bloodvial's mod is bought already fractured** (2026-12-30). A dagger wanting Engulf In Darkness had no base with it on the list:
  `buyableMods` took only mods that roll. It is in "Which mod should be fractured?" alone (a tab of this card until 2026-12-31), and the craft's other mods
  leave that list and lose "fracture it first": a vial takes no item with a fractured mod (`kindsOf`, `wantsForged`). For the same
  reason no fracture-first plan is tried for such a craft.
- **A fractured base is solved whole too**, not only one side at a time (`already`). That day's prices, base at 0.5 div, the first base and the orbs that clear it included, in div:

  | Craft (with its vial's mod) | White base | One side at a time | Whole |
  |---|---|---|---|
  | Dagger: % physical T3, attack speed T3 | 87 | 99 | 83 |
  | Dagger: the same with flat physical T3 | 247 | 250 | 242 |
  | Greatsword: % physical T3, +5 melee | 376 | 395 | 372 |

  One side at a time alone said "keep your plan" on all three. The two read the same, so the list shows the cheaper once.

### Fracture first's roll stops on any three other mods (2026-12-30)

The roll asked for each split of three other mods in a solve of its own (3 + 0, 2 + 1, 1 + 2, 0 + 3) and kept the cheapest, so its
plan annulled a mod from an item with four, one prefix past its split, that the orb could take at once. It is one solve now, with
a cap on both sides together (`Spare.total`, `fractureRoll`): every split's finished items are finished, so its roll costs no more
than any split's. Four mods at most, so the orb's 1 in 4 stands.

- Step 0 at 2026-12-30 prices with a base of 0.1 div (660 ex a divine), best split and now, in ex: gloves attack speed 34,575 and 32,939; an
  amulet's spell levels 68,101 and 64,504; a wand's 47,791 and 45,938; bow fire damage 27,894 and 27,650. With a base of 1 div the
  wand goes 167,675 to 155,700 (7%). Never dearer on eleven mods, two base prices, Whittling on and off; the solve takes a third of the time.
- **A fifth mod was weighed too** (any other mods, the orb at 1 in 5 or 1 in 6): never cheaper than stopping at four, and up to 15% dearer,
  because the roll doesn't know that the orb's odds fall.
- What the fill costs is not in the roll, so a split could still win by the Exalted Orbs it saves, a dozen at most.

### Step 0's three ways (2026-12-27)

A player with a fracture-first plan for a Greatsword looked on step 0 for "buy a rare with +5 and fracture it" and found only
how to roll it: "Start from a bought base?" sat under the total cost, and `BuyProvider` offers nothing on a fracture-first plan.
`stepZeroWays.ts` (costs, search, the plan), `StepZeroWays.tsx` (the choice on step 0).

- **The later steps are kept as solved, so the total is "at most"** (`StageSpec.atMost`). Step 1 starts over at the price of
  ROLLING step 0 (`baseCost`); following the same moves from a cheaper bought base costs less. The bound is said, not hidden, and
  is not `bound: 'upper'`: that would leave the steps undrawn (`BestPlan`).
- A base to fracture is searched as a Rare with an empty slot on each side, so it holds four mods at most: a fifth would
  lower the orb's 1 in 4. Nothing on it may be fractured (see "What the trade site's counts can't say").
- What the plan lands as is played from the plan as solved: a bought step 0 has no solve of its own to play.
- At 2026-12-27 prices, +5 melee skills on a Greatsword cost 194 div to roll and lock; buying wins under about 45 div a base.

### A jump that swaps the cards is sent twice (2026-12-30)

`PLAN_GOTO` on an item that the plan on screen has no card for makes `StageView` draw another plan (the step's own, or the other case), and
that remounts the ladder. A browser never calls a listener added while the event runs, so the new ladder missed the jump and opened its first
card; jsdom does call it, and the first test passed against that. `againTo` stops the event and sends it again once the new cards listen, and
`flows.buyAfterPartOne.test.tsx` makes jsdom follow the browser's rule.

### What the trade site's counts can't say (2026-12-30)

The bought-base searches were first tried on the real trade site for a dagger with tier 2 % Physical Damage, item level 82:

| Search | Before | After |
|---|---|---|
| Rare to fracture | 40 listings; 1 of the 10 cheapest surely usable | 6, all usable |
| Rare already fractured | 45; many with a second locked mod | 26, one fractured mod each |
| Magic with only the mod | none | 14, all with only that mod |

- **A count of zero is no stat at all.** An item with no empty prefix has no "# Empty Prefix Modifiers", so "at least 0" and
  "at most 0" both turn it away, and "at most 1" lists only those with exactly 1 (what `standInFilters` relies on). The same
  holds for "# Fractured Modifiers". So `emptySlots` asks nothing where the range starts at zero, and turns away what is past
  its end with a `not` filter, which takes a value.
- **Forgemarked and Bloodforged mods are fractured**, so in 1.0 many listings have a locked mod beside the wanted one. A second
  one holds a slot for good: `FRACTURED_COUNT` leaves them out.
- **The site adds two mods of one stat into one number.** "161% increased Physical Damage" was a tier 3 and the accuracy hybrid.
  `addedLines` leaves out the hybrid's other line. It also loses items with the real mod and plain accuracy: fewer listings,
  never a wrong one. A wanted hybrid can't be told from the plain mod this way.
- "Fill in the price" averaged those wrong listings: 1.64 div for a base to fracture, where the usable ones began at 3, 14 and 40.

- **A listing has no slot from a rune its seller never socketed** (`listedCaps`). With Serle's Triumph in the plan, "Fire Resistance and one
  other suffix" asked for two empty suffixes out of four: on a listing of three that is an item with no other suffix.

### Picking the mods of the starting item (2027-01-02)

`startPick.ts` writes the picked item as the game's own advanced copy (`pickText`) and the page reads that text as it reads a paste, so everything after
part 1 (locks, twins, the solve, the share link) has one path and a picked item cannot mean something a pasted one does not. `pickOf` turns such a text
back into a pick by writing it again and comparing, which is how a shared or kept craft opens in the picker. `PICK_SCAN=1 npx vitest run
src/simple/startPick.test.ts` writes and reads back every mod of every base.

- A roll is written in the middle of its tier; the card shows the whole range (`pickLines`), since the roll was never asked for.
- Mods that only exist fractured are ticked for the player: read back unticked, they were another mod or none.
- The scan found a section with only "Grants Skill: ..." under a modifier header read as properties (`parseItem.ts`).
- The item's price is outside the solve (it changes no move) and added as `besides`. An item that costs more than a white base and what setting it
  aside costs is always compared with the white base's own plans (`dearItem`): the usual trigger looks at the crafting cost alone.

### The sockets a trade search asks for (2027-01-02)

A player's 97 div for a white Greatsword was the cheapest one with three sockets; with two they began near 2 div. The trade site lists both under
one name, and no search said which. `usualSockets` (`sockets.ts`) gives a class's usual limit and the form offers one more; the number goes as
`minSockets` to every `tradeUrl` of the craft, and into the sell price's key only where it is set, so older saved prices keep theirs.

- RePoE has no socket limits. They were read off the trade site (at how many sockets an uncorrupted Normal item's name turns "Exceptional") or guides.
- A base whose own line sets its sockets ("Has 3 Sockets", "+1 to maximum Sockets") is not offered the choice: its limit was not traced.
- "Usual" adds no filter on purpose: the cheapest listings are the usual ones anyway, and a dearer one with more sockets does no harm.
- Orbs of Chance: the trade site's id is `chance`, as on poe.ninja. Neither `TRADE_CURRENCY` nor the price sheet had it, so the button read no price.

### Every trade search, scanned (2026-12-30)

`tradeSearches.test.ts` builds every search the page can make and puts it to `src/test/tradeSite.ts`, a stand-in that follows the rules
read off the real site (they head `tradeLink.ts`) and shares no code with what builds a search. It invents listings: the right item at
each tier and roll, and each way to be wrong. A plain run samples; the whole of it, about 8 million listings, is
`TRADE_SCAN=1 TRADE_PART=0/4 TRADE_SEED=1 npx vitest run src/simple/tradeSearches.test.ts` (parts 0 to 3 side by side; a new seed
is a new scan). What it found, all fixed and then four scans in a row with nothing:

- **`explicit.` is the mod in every form**, its number the sum of them. A base to fracture could hold the mod desecrated (no orb locks it)
  or crafted; a rolled and an Essence's of one stat read as one better roll. The searches ask for a form (`inForm`) or leave one out.
- **"35% reduced Attribute Requirements" is -35** on a stat worded "increased", so "at least 35" found nothing (`sense`, `{ max: -35 }`).
- **Mirrored and sanctified items** are left out of every search, corrupted ones of every search for something to craft on.
- **The full planner's "items to buy"** asked for the mods alone; the plan's cost is for an item with nothing else on it (`heldItemSearch.ts`).
- **Tablets**: each modifier by its own stat; the finished one is any rarity but Unique, since "Rare" is not what every plan ends as.
- **Two tiers can print the same number** (a tier's best is the next one's worst). To craft on, the search starts past the lower tier
  (`apart`); where the page can't tell them apart it says that listings may be looser (`loose`, `readsLikeOthers`).
- **Catalysts raise the printed number**: a tier 2 Life at 20% quality read 121 and passed for tier 1. A ring or an amulet bought to craft on
  for a mod is searched with no quality (`noQuality`); "at most 0" does list the items with none. A finished one keeps `sellQuality.ts`.
- **Some bases are never for sale.** A family is drawn as its first ordinary base, and for rings that was the Abyssal Signet: no normal, Magic
  or Rare one is listed at all. `untraded-bases.json` names them: those the trade site doesn't know, those the game files under a
  "Unique" path, those under a "Cruel" one (175 names, dead since 1.0: Bound Boots, drawn for evasion boots, had no listing at any level;
  found on 2026-12-31 by pressing the live buttons), and three read by hand. The Str + Dex + Int gloves, boots and helmets have one base each and Grand Manchettes had no
  listing either, so their links honestly find nothing.

Tried live after the fixes, one search at a time: a dagger to fracture, a Magic ring, a trap, a mace with -35% requirements, a ring with
an Essence's Life and an Abyss tablet. Every listing read (6 to 10 a search) was right.

### "Buy this item instead" on a step card (2026-12-28)

A player's Greatsword plan held a rare with +5 melee skills and a junk suffix, for a Bloodvial that lands 1 time in 4, and
offered no way to buy that rare. "Or skip the start" refused any junk mod, and wanted one item to save a tenth of the craft.

- **One item is not always enough.** With `q` the chance a try finishes the step and `R` what a start over leaves, a try spends
  `c = V(item) - (1 - q) R`, and buying a new one on each miss costs `(price + c) / q`. That sword: worth 12.3 div each, but four are
  needed, so at 5 div each the craft is 22.6 div against 51.7. One saves a quarter of that craft; all four save nearly all of it.
- **The most to pay does not change with how many are bought**: `(price + c) / q` equals the craft exactly where the price is
  `craft - V(item)`, as `R` is the craft from a new base. So "worth it under" is one number and needs no `q`.
- `q` is worked out for every state in one go (`triesOf`), cheapest state first, and gives up past `TRIES_MOVES`.
- **Which junk is on it is unknown, how many is not.** The search asks for a range of empty slots. The range only grows over
  counts the plan passes through at no greater cost, so "any prefixes" is a fact of that plan, not a guess.
- The step cards' offers skip the tenth-of-the-craft rule; the cost card ranks by what every copy saves.

### What a craft lands as, and the average sale price (2026-12-22)

A plan's cost is an average, but its sale was priced at the lowest tiers asked, so most crafts looked like a loss. Most land
higher than asked: on a staff with two mods asked at tier 3, about 1 craft in 6 landed exactly the minimum (measured 2026-12-22).

- **Played, not solved** (`markovPlayRoute.ts` `playRoute`, through `markovFromItem.ts`'s `playRoute` option): the policy is read
  off the plan's route table and replayed on the game rules, so a plan kept on the server, shared or only "at most" plays
  the same, and nothing about `SOLVE_VERSION`, the packing or the caches changed. A plan that is a floor, or has no table,
  is not played.
- Tier shares are NOT the raw weights: a Greater or Perfect orb's level floor skips low tiers and an essence lands one tier.
  So the shares come from the play-out. What ranks a finish is its rolls' rarity by weight, not a price: say so.
- **A typical item must be common in its third** (at least half as frequent as the commonest): the kind nearest the third's
  average rarity alone put Attack Speed tier 1, landed by 1 craft in 100, in a staff's best case.
- An essence can make every craft land the same item, better than asked. It is priced as that item, in one box.
- Approximate: a two-step plan's steps are paired at random, and step 2 is played from a clean rare.
- The server works the average out itself (`readListing`); a price saved before this is read as the worst case.

**2026-12-27: one picked result instead of three.** The maintainer couldn't tell what worst, average and best meant, and asked to
let players change the mods. `SellPicks.tsx` prices one result; `sellPicks.ts` counts the crafts at least as good.

- A price for a rare result can't stand for the craft: at 1 in 100 it would list a losing craft as profitable. Under half
  (`COMMON`) it is saved under that item's own key, so the craft's price on the list and in the library is untouched.
- Each mod at its likeliest tier is not a likely item: with several mods few crafts reach all of them, so `startTiers` steps down.
- The tiers travel beside the price (`tiers`, `cleanTiers`), so the next player, the Profit crafts link and "Price changed?" all
  mean the same item. A price with no tiers is for the lowest ones asked. `three` is still read, for prices typed before and tabs left open.
- `pc.p.one` / `pc.p.few` read as plural forms to the catalogs' test: a key never ends in a plural's name.

### A link into the planner names the base price (2026-12-22)

An empty base price box (`bd` absent) means "emptied on purpose, a base they own", so the planner counts every new
base as free. The simulator's two planner links left it empty, and set the other slots to "Must stay empty" (`sp: 0`),
so a craft nobody had priced threw bases away: at the frozen prices, a white amulet for tier 3 life and fire resistance
read 111 ex against 2,298 ex with a 1 divine base and the open slots free (22 ex with free bases and free slots, 3,778
ex with paid bases and empty slots). A page that writes a link for a new craft takes `BASE_PLACEHOLDER_DIV` and
`NEW_CRAFT_SPARE` (`share.ts`), the values the form itself starts with. The Best items pages keep the empty box for a
version not worked out yet: their recipes' costs leave the base out and say so.

### A craft by the mods you don't want (2026-12-26)

The form's third choice, "Anything except mods I don't want". What is left okay is asked for as one slot group per side
("any 3 of these 14"), each target marked `okay`, and solved by COUNTING okay mods (`src/lib/okayMods.ts`).

- **A side with nothing crossed out asks for nothing** and may stay empty (`spare`). Desecrated mods start as not wanted
  once their side has a cross: few players mean them.
- **Why not solve the group as it is.** Exact, and built first, but the solver keeps track of every mod named: 11 of them
  took 82 s a step, 12 took 156 s, and weapons and jewellery start past the 20 it can hold. Which okay mod landed hardly
  changes the plan, so tracking it buys almost nothing.
- **Averaging, not a new solver.** The okay mods of a side leave the pool and as many equal stand-ins come in, sharing their
  weight tier level by tier level. The solver merges mods no roll can tell apart by itself (`permutationClasses`), so what is
  left is how many are held. No move, sum or line of Rust changed. An okay mod's rolls below its tier become a plain junk mod.
- **What it costs.** The stated cost against the exact solve: 1.98 for 2.00 div (step 1 of boots), 5.95 for 5.68 (step 2,
  under 1 s for 82 s). Against 3,000 to 20,000 plays on real items in the game emulator, see `validation.md`. An estimate
  either way, so the page says "about", never a bound.
- **`enumerateStates` lists arrangements, not masks.** It looped over present × blocked, 4^n: fine at 12 positions, never
  ends at 18. `arrangements` walks only those that fit the item's slots, in the same order, so every other craft's lattice is
  the same list. A stand-in is never "blocked" (`Mod.standIn`): all its tiers are okay.
- **How many stand-ins.** As many as the okay mods have families, down to one more than the open slots where the 20 positions
  run short. Too few and one okay mod on the item takes too much weight out of the next roll. A boss omen draws its mods evenly,
  so few stand-ins there read the odds low and the cost high (about 20% on an amulet with every desecrated mod ticked).
- **The Fracturing Orb switches the merging off** (a lock names a position), so with it weighed there are at most 12.
- **One okay essence a side**, the cheapest: an essence is picked, not rolled. Leaving essences out took step 1 of the boots
  from 2.0 to 5.0 div.
- **Everything that reads a plan again goes through `averaged`**: the browser's check, what it lands as (`okayRolls` turns each
  stand-in back into a real roll), the drawn route (`namingOkay`) and the overlay (`namingOf`). The request that is keyed, kept
  and shared names the real mods.
- **`effort.stepRoutes: false`**: the fixed-route planners go through every way of filling a group, each a craft of its own,
  and ran past six minutes on boots. The page shows no fixed route for these crafts.
- **Okay mods read alike, so a card counts them.** Matching by words drew every "Any okay suffix" on the item green when one was
  desecrated, and dropped "Aims for" once one was held. `isThe` (StateStrip.tsx), `landedMods` and `stillToLand` (words.ts).
- **No "Sell it?" card and no "buy one of these"**: the craft ends on many different items, and "any okay suffix" is no one
  mod to search for.
  "Buy this item instead" kept to that for the averaged mods only: the one okay ESSENCE a plan uses is a real mod with a name, so a
  helmet that asked for Life alone was told to buy "Life · Mana" (2026-12-29). `askedBy` (buyInstead.ts) leaves out every `okay` target.

- **Part 2 is carried from part 1's real endings, its other-side mods okay as often as they are** (2026-12-29). Part 1 can end with the
  okay essence's own mod, which part 2 has no name for, so no ending was found: part 2 was priced from the clean Rare and "Go on" opened
  another item's card. `fit` reads it as the next stand-in. Every mod left on the other side then counted as junk to take off, though most
  are okay and kept (a belt: 2.9 div before, 4.1 with all of it junk, 3.4 counted right). `okayEndings` (carry.ts) splits each ending
  by `okayShare` (okayMods.ts), the okay share of what an orb rolls there. The link lists "Any okay prefix" once, and
  "2 okay prefixes" where two landed (`yours` names the stand-in twice: `carriedIndex` takes one after the other).
- **An ending is looked up in part 2 under every name it has there** (2026-12-29). Part 2 keeps mods of one weight under one name
  (Fire and Lightning), while a part 1 that counts an Essence's copy (`copyOf`) tells all three apart. A belt ended on Cold and
  Lightning 1.1% of the time, found no such state, and the whole of part 2 was priced from a clean item. `indexEndings` and
  `carriedCost` now try `spellings` too, as the "Go on" link did.
- **A part 1 that lands one of part 2's own mods by luck is still priced as junk on that side** (2026-12-29, not changed). It matters
  for a group on the later side: a ring asking for 2 of 3 resistances and Life or Mana ends part 1 with one of the two in 17% of
  crafts, and its part 2 says 341 ex where playing it out costs 280 (the whole craft 744 for 679).

### Item stats on the item box (2026-12-05)

The poe2craft.xyz comparison (2026-12-05) found players reading DPS and defences off an item. The boxes now show them.

- **The formula, from real items.** `itemStats.ts`. Quality MULTIPLIES weapon physical damage and defences, it does not
  add to the increased %: a Warmonger Bow at +30% with 294% increased prints 471-763, and only (56+36) × 3.94 × 1.30
  gives it. The same holds on all 15 copied items (`itemStats.test.ts`), and Path of Building computes items so
  (Item.lua, `BuildModListForSlotNum`). Damage rounds half up; attacks per second rounds to 2 places after
  multiplying; block rounds down. Elemental and Chaos damage is base + added, unscaled: no local % elemental mod is in
  the data.
- **Old copies, new bases.** Several fixtures were copied in earlier patches. Their damage still matches, but some bases
  moved: Obliterator Bow attacked 1.15 times a second then (1.10 now), Siege Crossbow's speed differs, and most armour
  bases changed (a Polished Targe was 71/64, now 94/85). Those numbers are left unasserted and each test says why. A
  current-patch armour item with % defence mods would close the last gap.
- **The data is generated, not typed.** `tools/simple/item_stats.mjs` reads RePoE `base_items.json` (properties) and
  `mods.json` (implicits), and our full `mods.json` (`tiers[].stats`, which the browser's copy lacks). Hidden weapon
  implicits fold into the base (a Crackling Quarterstaff's 1-35 Lightning; a Smithing Hammer's "50% of base damage is
  Fire", both halves rounded down as PoB's export has them). A name RePoE lists more than once picks the variant with
  the family's own defences; if several still disagree it is left out (`ambiguous`). Essence and Perfect Essence mods
  carry no stat ids in our record, so they borrow, line by line, the slots of the one-line normal mod with the same
  words; a line nothing words the same way leaves the mod out. Re-run it with the base art script when the data moves.
- **What the boxes compute.** One quality for all (20), no runes, so start and finish compare. A target is a tier, so
  its numbers are a range: every mod's lowest roll to every mod's highest (each number only grows with a roll), and
  "or better" up to Tier 1's top. A pasted item uses its own lines' numbers, except a line the game summed from two mods.
- **Sorting the library by them** (a player's ask, 2026-12-05). `entriesOf` works out each craft's finished item per
  grade once (`Entry.stats`, `gradeTiers`: a recipe's grade tiers or a player's craft's own, all "or better"), and
  `sortEntries` reads the grade the card shows (`shownGrade`), at the midpoint of the range: total DPS, or armour +
  evasion + energy shield + ward. No stat sorts last, by title. The card prints the same line; clicking it sorts by it.

### Effects: which stay, and the rules they follow (2026-12-05)

Eight candidate effects were built as a prototype and judged by an independent design review. Kept: hover lift on
library crafts, the direction-aware step slide, outcomes appearing in turn, one orb pulse on Forward, one gold light on
the finished item per plan, and the rune seating in its socket. Cut: a sparkle burst on the finished item (read as
dust or confetti, cheap) and a 3D tilt following the mouse (blurred the text and read the layout on every mouse move,
next to the in-browser solve). Rules, all in `src/simple/polish.css`: transform and opacity only (box-shadow, filter
and background animations repaint); never on the first draw, a price edit or a re-render (LevelLadder adds `fx-fwd`
/ `fx-back` only when the history moves); nothing in the overlay (`.s-overlay`); nothing under
`prefers-reduced-motion` or the site's own Reduce motion switch (`Calm.tsx`, `.s-calm`), which exists because many
Windows players never set the system flag.

## Waystones

`src/simple/WaystonesView.tsx`, `src/simple/waystones.ts`, `tools/refresh/apply_waystones.mjs`. Built 2026-12-02.

- **A fixed guide, not a solver** (the maintainer's call, 2026-12-02): players roll waystones for the loot, and
  which modifier lands doesn't matter, only the kind of loot it adds. A mod-picking planner (an exact MDP over
  "at least k of these, none of those") was built the same day and dropped before it shipped. Don't rebuild it.
- **Every waystone modifier adds exactly one loot kind** (Item Rarity, Pack Size, Magic and Rare Monsters or
  Monster Effectiveness) plus some Waystones found, read off its own text by `apply_waystones.mjs` (`lootOf` stops
  the build otherwise). Tier 15: 11 Rarity, 10 Pack Size, 5 Monsters, 6 Effectiveness of 32.
- **The steps, one order for every goal** (the maintainer's call, 2026-12-03, checked in the emulator): Orb of
  Alchemy, two Exalted Orbs to six, then a Chaos Orb with the three Chaotic omens that keep every other kind off,
  so all six come back as one kind. Magic and Rare Monsters has only 3 prefixes and 2 suffixes of its kind, so
  the reroll gives back at most five and one more Exalt fills the sixth. Waystones found has no omen of its own:
  every modifier adds some, and Pack Size ones add the most on average (`rerollKind`), so it rerolls into Pack
  Size (tier 15: +98.9% Waystones found against +91.7% without the reroll). The three omens on one Chaos and the
  reroll keeping the count come from players' 0.5.5 guides, not the game files.
- **Every guide is played in the emulator** (`packages/optimizer/src/audit/waystoneEmulator.ts`,
  `src/simple/waystoneGuide.sim.test.ts`; the maintainer's rule 2026-12-03): every step legal on every tier,
  each step does what the page says, and the untraced rules are switches (`omensStack`, `chaoticKeepsCount`).
  Measured on tier 15, 20,000 runs (`scripts/waystone-orders.mts`): Item Rarity +69.1% rerolling at five vs
  +82.5% at six; Pack Size +40.7% vs +46.8%; Monster Rarity +103.0% either way (the players' guides report
  about 47% Pack Size and 103% Monster Rarity for this craft, which the emulator reproduces).
- **The waystones drawn are examples** built from the tier's real modifiers (`guideFor`: a mix for Alchemy, the
  goal's kind after the reroll), each a waystone the game could hold (3 + 3, one per family; pinned by
  `waystones.test.ts`). Changed modifiers glow: red "removed" before, gold "new" after.
- **Prices**: Alchemy, Exalt and Chaos from the sheet; the four Chaotic omens were added to `OMEN_KEYS`
  (`prices.mjs`) the same day, so they price from the next daily run. Until then a step with an unpriced item
  shows "no price yet" and there is no total. Priced by sheet key, not `stepCost`: no planner plays these steps.
- **The data is its own file, `data/waystones/waystones.json`**, never `data/patches/0.5.0/`: the gear data's
  files key every saved answer, and a waystone change must not throw them away.
- **Not in the guide**: Preserved Vertebrae (desecrated waystone modifiers), Vaal Orbs. The game files hold no
  waystone quality currency in 0.5.5.

### The in-game overlay and the Tools page (2026-12-04)

`overlay-app/` (the Windows app), `src/overlay/` (what the page does inside it), `src/simple/ToolsView.tsx`,
`OverlayPrompt.tsx`, `overlayDownload.ts`. Scope and the approved design: the maintainer's call, 2026-12-04.

- **The app is a thin shell around the live site**, never a copy of it: it loads a plan's own link with
  `?overlay=1`. A bundled copy would need its own build per daily deploy, and Chromium blocks module Workers from
  `file://` (the reason a desktop build was turned down, "Decided" in CLAUDE.md). Only our site loads in the window
  (`rules.cjs` `onSite`); other links open in the player's browser.
- **How it follows the craft**: the player presses Ctrl+Alt+C (or Ctrl+C) over the item, the game copies its text,
  the app sees the clipboard change (polled every 250 ms) and hands the text to the page (`overlay:copy`). It reads
  no game memory, network traffic or screen and clicks nothing. One copy moves one card.
- **The clipboard is read with a promise (2026-12-30).** Electron 45's `clipboard.readText()` answers with a promise. The
  app compared it as text, so 0.1.0, the only published version, never passed on a single copy: every player's strip
  stayed on "Use your orb, then hover your …" (a player's report), and a copied plan link never opened. Only the
  `poe-crafting-overlay://` link and a click on a result worked. Every test ran without Electron, so none saw it. The
  watch is `clip.cjs`, which awaits the read. Before publishing, run the app itself in Electron (it starts under `xvfb-run`
  on Linux), write an item to the clipboard and see the cards move.
- **The check key, Alt+S (0.3.0, the maintainer's call, 2026-12-14)**: the player hovers the item and presses Alt+S;
  the app presses the game's own Ctrl+Alt+C once (`copy.cjs`, uiohook-napi `keyTap`) and the copy arrives as above.
  This is what Awakened PoE Trade and Exiled Exchange 2 do on their price check key; before 0.3.0 the app pressed
  no key at all. It first lets go of the check key's own modifiers (still held by the player), or the game would get
  Alt+Ctrl+Alt+C. Alt+S because those two tools use Ctrl+D, Ctrl+Alt+D, Alt+D, Alt+W and Shift+Space and players
  run them side by side; changeable in Settings (`keys.cjs`, which accepts only Ctrl or Alt + a letter or digit, or an
  F key, since a plain letter would fire while typing in chat). The key is registered only while the game window
  is in front (`game.cjs` `decide`), so Alt+S keeps its meaning in every other program. The page names the key only
  when the app says it has one (`overlayApp.checkKey()`, `src/overlay/checkKey.ts`); 0.1.0/0.2.0 still say Ctrl+Alt+C,
  and the Tools page says Alt+S only once the download is 0.3.0 or later. A mockup that replaced the step cards with
  a small tooltip or a pop-up beside the item was turned down the same day: "keep the old design" (the cards).
- **It follows the game window (0.3.0)**: `game.cjs` asks Windows for the foreground window's title (user32
  through koffi; nothing else) four times a second. The window shows while the game ("Path of Exile 2", changeable)
  or the overlay is in front and hides while another program is; until the game has been in front once it stays up,
  so a plan can be opened from the browser first. A window the player hid with Ctrl+Shift+O stays hidden until
  shown again or a plan is opened. Esc in the overlay hands the focus back to the game (SetForegroundWindow, allowed
  because the overlay is in front then). Off Windows, or if koffi won't load, it behaves as before: always shown.
- **Tray icon and Settings (0.3.0)**: the tray menu has show/hide, Settings (both keys and the game's title,
  `settings.html`, its own preload) and Quit. Saving checks that Windows will give us each key (another program may
  hold it) and puts the old keys back if not. Native modules (uiohook-napi, koffi) ship N-API prebuilds, so the
  build sets `npmRebuild: false`: no compiler is needed on the build PC.
- **A copy made before the strip shows is kept, not lost** (2026-12-04). The app passes a copy on only when the
  clipboard changed (`clip.cjs`), so copying the same item twice sends it once. The strip that reads a copy
  (`OverlayBridge.tsx`) shows only once the plan has loaded, so a player who copied their item while the plan
  loaded lost that copy, and copying the item again did nothing: the cards sat on the first card until the next
  orb. `watchCopies` (`overlayEvents.ts`, started as the page loads in the overlay) keeps the newest copy that
  came while no strip listened, and the strip reads it once, when it shows (`onCopy`; `OverlayBridge.test.tsx`).
- **Matching an item to a card reads what the card shows** (`matchItem.ts`), never the solver's state encoder: the
  base, each target's tier floor, and how many junk prefixes and suffixes, fractured and desecrated. Candidates
  are scored: not sanctified, exact, same card as now, a card the current one leads to, the next stage, then how
  often the plan visits it.
- **Plain Ctrl+C can be ambiguous; Ctrl+Alt+C is exact.** Plain copies print one line per stat, so two modifiers
  that share a stat (Spell Damage and the Spell Damage + Mana hybrid) are summed into one line and the reader
  cannot always tell them apart. The matcher tries the split readings (`choices.split`), and when two readings
  land on different cards it says "not sure" rather than guess; a copy that could hide a shared stat is
  `sure: false`. Measured on four crafts played through the game emulator (from white; Hinekora's Lock; a bone;
  Fracturing), 6,000 copies each: every advanced copy matched exactly; plain copies were wrong under 2% of the
  time (`matchItem.test.ts`). So the overlay asks for Ctrl+Alt+C.
- **A finished item with a desecrated or fractured target** is not a drawn node; the goal is matched by "every
  target present and the goal's junk counts", never by the targets alone (held Lock crafts with junk were misread
  as finished until the junk check). The plan draws ONE goal card for every way the craft can end, so "finished" is
  the solver's own rule (`isAccepting`), read off the request: each lone mod, as many of a group as it `need`s, the
  siblings a Flux turns into the wanted resistance, junk within `spare`, no Mark, and no desecrated mod under
  `boneFreeEnd` (`holdsAsked`, `askedOf`, `restAllowed`). Until 2026-12-23 it wanted every target of a group and
  exactly the drawn goal's junk, so most finished items of a craft with a group or a free slot (a new craft's
  default) read "This item isn't in your plan". A part with free slots is also finished by any item of the NEXT
  part, so before the overlay knows where the player is a look-alike card wins, then the latest finished part.
  Position labels are never split on " or ": an Essence of the Infinite's text holds one. Known gaps: a plain
  Ctrl+C of a stat that is both a prefix and a suffix (ring Rarity) can be counted on the wrong side and read "not in
  your plan"; an essence's "+25 to Strength" on armour prints as the rolled mod does and is read as that.
- **"Open this plan in the overlay" shows only after this browser downloaded it** (`markOverlayGot`, a
  localStorage flag): a website can't tell whether an app is installed. It copies the plan's link (the app picks
  a copied plan link up from the clipboard) and opens `poe-crafting-overlay://open?plan=…`, which the installer
  registers.
- **The installer is served from our own server**, never GitHub releases: `deploy/publish-overlay.sh` copies a
  versioned `.exe` into the `downloads` volume and writes `/downloads/overlay.json`, which the Tools page reads.
  Caddy serves the `.exe` immutable for a year (the name changes each version) and the index for 5 minutes, so a
  CDN in front can cache it. The page accepts only a file under `/downloads/` ending `.exe`.
- **Not code-signed at launch** (the maintainer's call, 2026-12-04, like Awakened PoE Trade): Windows SmartScreen
  warns the first time; the Tools page says what to press.
- **It updates itself from our server** (0.2.0, the maintainer's call, 2026-12-14): `update.cjs` runs
  electron-updater against a "generic" server, `/downloads/` (package.json `build.publish`), checking on start and
  every 4 hours, downloading in the background and installing silently when the player closes the overlay (never
  mid-session). Most changes need no update at all, since the step cards and the item matching are the live site;
  only the shell (window, keys, clipboard, links) does. Unsigned, so no `publisherName` is set and electron-updater
  skips its signature check; the download must still match latest.yml's SHA-512, over HTTPS from our own site.
  `publish-overlay.sh` puts latest.yml up last, after the installer it names, and refuses one for another version.
  0.1.0 had no updater: its preload gives the page `overlayApp` with no `version`, so the page
  (`OldOverlayNote.tsx`) tells those players, once a newer installer is published, to download it once more from
  the Tools page in their browser (same appId, so it installs over the old one).
- **An item that ends a part is also asked whether the NEXT part gives it up** (2026-12-30): `endedAs` / `matchItem` find its state
  in the next part, but a state whose move is "Start over with a new base" has no card, so the strip said "Done" and part 2's
  first card (a Two-Stone Ring with one junk suffix, use a Greater Exalted Orb) stood for a ring with all three taken.
  `gaveUp` was asked of the part just finished only; `OverlayBridge.tsx` asks it of the next part's state too.
- **A craft's goal is not "every mod" where a Flux finishes it** (2026-12-30): the plan's goal takes a sibling resistance too, and the
  Flux is paid after it. `matchItem` hands the strip the Flux left to use (`fluxLeft`, the last part only), said in the Flux card's words.
- **The overlay draws each step card small** (0.3.0 shell, the maintainer's design 2026-12-14, after rejecting a
  popup beside the game's tooltip and a list of the plan): `OverlayStep.tsx`, which LevelLadder draws instead of its
  card when `inOverlay()`. One line (Back, step, orb, "Click the result you got"), the player's item, the orb, then
  one tile per result: chance, bar, Wanted/Junk/Done/Start over, the picture (MiniCard, so sockets and runes stay on
  it), the rarity and only the lines the roll changed (`changedLines`). Clicking a tile runs the same `dest(r)` a
  click on a result runs on the website, so the steps it can move to are exactly the site's. Everything else on the
  card (cost, colour key, trail, Forward, notes) is hidden by `overlay.css`; the website's cards are unchanged. The
  card is the live site, so 0.1.0 and 0.2.0 shells get it too, only without the thin bar.
- **A plan opened inside the overlay's own window goes back to the overlay view there** (a player's ask, 2026-12-17):
  off the overlay view (the guide, a new craft, My crafts) the step cards offer "Open this plan in the overlay", and the
  button calls the preload's `overlayApp.openPlan` (`src/overlay/inApp.ts`, every shell from 0.1.0) instead of the
  browser's link scheme. From the browser, the scheme already reaches the running overlay (single-instance lock); from
  0.3.0 `openPlan` clears `seenGame`, so the window shows over the browser instead of staying hidden until the game is
  in front.
- **The window has no Windows title bar** (`titleBarStyle: 'hidden'` + `titleBarOverlay`, main.cjs): the preload
  adds a 30 px drag bar and sets `--ov-bar`, which the sticky strip sits under. Its size is saved as `box`, not
  0.2.0's `bounds`, so an old 980x560 doesn't stick to the small card.
- **Phones keep the prompts**, but the overlay's becomes "Send me the link for my PC" (share sheet, else copy).


### Atlas crafting (2026-12-07)

- **Atlas crafting replaced the Waystones page** (the maintainer's call, 2026-12-07, after a mockup and a designer
  review): one menu slot ("Atlas" on the phone bar) with two parts, the waystone guide and the Precursor Tablet
  planner. `#atlas/waystones` and `#atlas/tablets` open a part; a bare `#atlas` opens the one last shown here; the old
  `#waystones` still opens the guide (shared links, search results). `waystoneView.ts` keeps its name so the menu's
  history handling did not move.
- **The tablet planner is the full planner's Tablets tab redrawn, not a new solver**: `TabletsView.tsx` sends the
  same request as `TabletsTab.tsx` (smallLattice, fillOnFinish, spare, no Annulment Orb, the tablet's price as the
  restart cost) and `TabletPlan.tsx` reads the answer with the same helpers (`lib/tablets.ts`). The simple page has
  no Tailwind, so the full planner's components could not be reused; the profit verdict is a short form here (pays
  or loses per craft, both break-evens, the share finished within the sale price), and the risk chart, run plan and
  breakdown stay on `/planner`. Its words are English only (the page says so in other languages), like the tab.
- **Played against the game emulator** (`src/simple/tabletPlan.sim.test.ts`): three crafts, 3,000 play-outs each,
  every move legal, no outcome the solver gave no chance, and the mean within the dice of the cost shown (measured
  2026-12-07: 22.16 vs 22.14 ex, 54.85 vs 55.26 ex). A 10% cost error fails two of the three.
- **Not cached on the server** (`remember`/`lookUp`): a tablet solve takes well under a second and depends on the
  prices typed into the page, so there is nothing to share.
- **The waystone total no longer vanishes when an item has no price** (`guideTotal`): it adds what is priced and names
  the rest (the 2026-12-05 design review found the omen step unpriced and no total at all).

## Tablets

`src/features/tablets/`, `src/lib/tablet*.ts`. The tablet DATA — bases, weights, the curated watch list —
is under Data pipeline and what ships.

- **All eight tablets (2026-12-12).** Abyss, Breach, Delirium, Expedition and Irradiated join the first three
  (`TABLETS` in apply_tablets.mjs). Their prefixes and the 11 shared suffixes carry Morce Faster's counted weights;
  their own suffixes (38 mods) are assumed at 500 (`ASSUMED_TABLET_WEIGHT`, the median of his tablet-specific
  suffix weights), marked `weightSource: 'default'`, and the tablet `assumedWeights`. A re-run keeps the files'
  order (`replaceInPlace`). Trade ids: one Expedition mod is missing from EE2 and listed as `untraded`. Expedition Monster Rarity also rolls a fixed elite pack size the game does not word: only the stats the words print are kept (`shownStats`), or its 20 sat in the rarity's place.
- **A tablet is solved exactly, with no Search effort to pick** (2026-09-23). Its lattice is a few hundred
  states, so the tab sends `smallLattice` (solve.ts → `heuristicSeed` + `exactEvaluation`): every policy
  is costed by a dense linear solve of its chain (`denseSolve.ts`, up to `DIRECT_MAX_STATES` = 1,000
  non-terminal states). The closed-form sweeps alternated forever between two values on a tablet's four
  rarest modifiers (598M ↔ 324M ex).
- **No sell verdict on a bound** (2026-12-10). Both tablet views subtracted the cost from the typed sale price
  whatever its `bound`, so an "at least" cost could read "It pays about X" and an "at most" one "It loses about X".
  The gear tabs' Craft to sell never did (`CraftToSell.tsx`); the tablet views now say the cost is only a bound.
- **An Orb of Alchemy takes a Magic item** (2026-12-26, a report that opening a tablet with Alchemy could not beat
  Transmute + Augment). The solver, the simulator and the audit's emulator all held "white only", so every check agreed
  with every other and the plan looked right: 37.4 chaos for Effectiveness + one Expedition suffix, plain tablets at 1.72.
  The orb's text says "Normal or Magic … Current modifiers are not retained", and with Alchemy over a Magic tablet that
  missed the same craft costs 28.05 (a separate simulation of that policy: 28.19 ± 0.11). When a player doubts a plan, read the
  orb's own text (RePoE `base_items`) before comparing the solver with an emulator that shares its rules.
- **What a craft uses is read off `spendByMove`, never a list of orbs in the code** (2026-12-31). `spendBreakdown` priced six named
  currencies at the plain orb's price and called whatever was left "Exalted Orbs filling the finished tablet". When Alchemy became a tablet
  move (above) it was in none of the six, so 17 Orbs of Alchemy read as 8 Exalts; and a Greater Orb of Transmutation at 0.06 ex was
  charged at the plain one's 2.17. The total was forced to be right, so the check that the lines add up saw nothing.
- **Never an Annulment Orb on a tablet** (the maintainer's call, 2026-09-23): the tab adds `annul` to the
  exclusions on every solve. At ~7 Chaos Orbs apiece it pays only on the rarest pairs with dear plain
  tablets — crafts that lose hundreds of div anyway.
- **Profit = the sale + what sold on the way − what the craft spent, plain tablets included.** The replay
  sells a watched tablet whenever its typed price beats carrying on (`sell`), filling it to four
  modifiers first. `plainBreakEven` is the plain-tablet price at which the solved policy breaks even — a
  linear floor for that policy, not a re-solve per price. The run plan (`planRuns`, profit.ts) resamples the
  replay's cost percentiles — 2,000 runs of up to 500 crafts — and reports the shortest run that ends
  ahead 9 times in 10, with the bankroll it needs.
- **Stand-ins are Magic only: one prefix, or one suffix** (2026-09-23). A Rare with a single modifier is
  too rare to shop for. Each is worth `plain + V(plain) − V(this one)`, read off the same solve
  (`standIns`). On the trade site the filter is one pseudo stat on the OTHER side —
  `pseudo.pseudo_number_of_empty_<other>_mods` at most 1 (`standInFilters`, checked on the site).
- **Every tablet trade link is instant buyout with at least 10 uses left** (`securable` + `FULL_USES`,
  `tradeLink.ts`).
- **The watch list is the curated tiers plus the player's own sets** (`tabletWatch.ts`, per browser, every
  read in try/catch). A curated set can be hidden, never edited. A row shows its tier only — never a
  remembered price, never a person's name.
- **Tablets are priced in chaos by default** (`tabletPrices.ts`) — that is what they trade in. A price
  can be typed in ex, chaos or div, and the shown unit is remembered per browser.

- **A big plan is walked once, never per draw** (2026-11-19). The home page draws again on every tick of
  the progress bar. On a white Quarterstaff with seven T1 mods a CPU profile of the page's own thread
  over the 45-minute solve found ~1,100 s in `mainLine`'s `toGoal` (a Gauss-Seidel sweep over every
  state, through maps, redone 4 times a draw) and ~220 s in `endingsOf` (step 2's carry-over), as
  10-second freezes and a final 268-second one. `mainLine` is now memoised per result (a WeakMap), its
  sweep runs over typed arrays in the same order (same numbers, ~21x faster on a 60,000-state synthetic
  plan), `endingsOf` keeps a list and an array instead of a map per round (same sums in the same order,
  ~4x faster), and `BestPlan` works out its levels and walkthroughs once per plan (`useMemo` on `m`).
  The plan itself could not be saved for a fixture: `JSON.stringify` of it overflows a string.
  A second profile left one 54 s freeze as the plan was drawn: 49 s of it `endingsOf` walking step 1's
  table (20,000 rounds; the mass drains slowly on a Chaos-heavy plan). A table with more than 200,000
  moves now has its endings worked out in turns (`endingsInTurns`, a generator paused every few rounds,
  30 ms slices, the same rounds in the same order) and is carried into step 2 when they are known
  (`carryLater`); the run ends after that ("putting the steps together"). A smaller table is walked at once,
  as before. Endings are cached per table (a WeakMap): a solved table never changes.

## Deploy, monitoring and security

**How far a visit gets** (2026-12-23, the maintainer's call: "whether people leave before they craft, when do they
leave"). `src/simple/visitSteps.ts` notes a visit's furthest step, `server/visitSteps.mjs` keeps it 45 days under the
browser's random id, and `/stats` draws it above the returning visitors (`StepsView.tsx`). What is easy to get wrong:

- It is sent when the page is hidden or closes, each time with a higher `q`, and the server keeps the newest: beacons
  arrive out of order. A search that ends in a hidden tab sends at once, or a tab closed from there reads as left waiting.
- "Left while waiting" is a search still `open` in the visit's last beacon, not one that was stopped.
- **What the page could not read is kept as words, not as a craft (2026-12-24).** The counts above said 96 visits searched and
  found nothing and 211 had a pasted line unread, but not what was typed, so the first fix was made from guesses
  (`looseMatch.ts`, `looseLines.ts`). `failedText.ts` now sends the failed search and the unread lines that look like a
  modifier (half their words are the game's), with no id, to `server/failedText.mjs`, which
  counts texts per day and gives them to the owner's page (`/api/stats`, `failed`). `unread` also counted items that were read and refused
  (Corrupted, Unique, white) and text still being typed: those are now `refused`, and a paste counts after 1.5 s. So
  the count drops on 2026-12-24 for that reason too, not only because more is read.
- **A typed number is a rolled one or the printed one (2026-12-28).** `matchesSearch` reads a typed number as the text's X, but a
  modifier with one value only has it in its text ("+1 to Level of all Skills", "30% increased Movement Speed"), so typing that
  line listed its look-alikes and left it out. `printsTyped` (looseMatch.ts) adds those to what was found, never in its place.
- **The lists start over at each fix (2026-12-25, the maintainer's ask).** They held a week of texts already fixed, so a new
  failure could not be told from an old one. `FIXED` in `failedText.mjs` and `failedText.ts` is the day of the last fix: a
  saved list with another mark is dropped, and so is what a tab opened before the update still sends. What a fix missed comes
  back by itself. Not tied to the build, which changes twice a day with the prices.
- **"Maximum" goes unsaid for life, not for a resistance (2026-12-24).** `textMeant` let a text hold "maximum" beyond the player's
  words ("+100 life"), so on shields "+40% fire res" fitted "+#% to Fire Resistance" and "+#% to Maximum Fire Resistance" and went
  unread. Worse, "all res 10%" was read as "+#% to all Maximum Elemental Resistances" where the shield rolls no other, and "fire
  resistance" on a Ruby as its maximum. A resistance or block chance text needs the word (`OWN_MAXIMUM`). To check a change here,
  run a list of player phrasings through `gameLine` on every base before and after, and read the differences.
- **A `#` is not every number of a modifier's text (2026-12-24).** The data writes a number that is the same at the worst tier's
  low and high end as a plain one: "Adds 1 to # Lightning Damage" rolls 1 to 10 for its low end. `gameLine` counted only the
  `#`s, took "8 to 150" for a range of one number, and wrote its middle: "Adds 1 to 79", read as a real roll of a lower tier with
  nothing on screen to say so. `printed` (looseLines.ts) fills every number, and tells a roll from a word ("further than
  6m", "per 100 maximum Mana") by the tiers' ranges: one range per number means every number rolls. A typed range is two ends on a
  "low to high" text and one roll's range on any other (`asEnds`).
- **A word that may go unsaid can turn one modifier into another (2026-12-25).** "level", "skills" and "all" may be left out ("+5
  melee"), and "arrow" also stands for "projectile", so "+2 arrows" was read as "+2 to Level of all Projectile Skills". A count
  of arrows or projectiles needs a level word for that (`COUNTED`). To look for more: type each shipped modifier's
  line on every base that lacks it; the answer should be nothing, or the same modifier in that base's words.
- **A failed search was not one cause.** Each deploy replaced the hashed files, so a tab from before it could not start a
  solver (`AppUpdated`): `deploy/web-start.sh` keeps a week of them in a volume. And one crashed step ended the whole
  run: it now gets one more try, alone (`retried`, SimpleApp.tsx). Which of the two was common was not
  recorded; since the same day `src/lib/siteErrors.ts` sends an error's message to `server/siteErrors.mjs` for the owner's
  page. Errors naming `__firefox__` are scripts an iPhone or iPad browser injects, and `DarkReader` is a dark mode
  script (nothing here uses the name), not ours: the server drops them
  (`BROWSERS_OWN`, 2026-12-26). It is our own list: the site has no Sentry project, and `VITE_SENTRY_DSN` stays unset (the maintainer's call).
- A saved plan opened by a link runs no search, so it is not in the waiting table.
- The funnel, sources and devices count visits that began on the planner; waiting and problems count every visit.
- The maintainer turned down a "Did this plan help?" question for players: the private page alone.

- **The weekly Discord post of the top profit crafts** (2026-12-18, the maintainer's call). Mondays from 12:00 UTC the
  solve server runs `tools/discord/weeklyProfit.mjs` in its own process (`server/weeklyPost.mjs` says when and keeps
  the last week done beside the shares, so the twice-daily rebuild never posts a week twice). The script reads the
  site's own API as the library page does and posts the five crafts that pay most (`src/simple/weeklyProfit.ts`) to
  the webhook in `DISCORD_PROFIT_WEBHOOK` (deploy/.env only: it is a secret). What qualifies, and why: the link has a
  base price above 0 (every 2026-12-16 "profit" found with a blank base price was a loss once bases were paid for);
  the library's cost leaves out the first base the page adds (`craftTotal`), so the post adds it; a sell check from the
  last 7 days; a sure profit (`surelyPays`). A week with none posts a one-line note asking players to price-check
  crafts (`WEEKLY_EMPTY_NOTE=0`: nothing). On 2026-12-18 one of the library's 195
  crafts had any sell price, and its link had no base price: the post fills only as players price-check crafts.

- **The game data files carry noindex** (2026-12-21, Search Console's page indexing report). Every real page was
  indexed (14); the 16 not indexed were the redirects that should be there (http://, www., a library `?c=` link), one
  creator link (`?ref=`) whose canonical points home, and 11 game data files: `static/json/mods-<hash>.json`, five
  "crawled, not indexed" and six "Not found (404)" — the daily rebuild renames every hashed file, so yesterday's address
  is gone. `X-Robots-Tag: noindex` on `/static/json/*` (deploy/Caddyfile and vercel.json, pinned by
  `deployConfig.test.ts`) keeps them out. Not robots.txt: Google must still fetch the data to draw the page.

- **Search and page speed** (2026-12-07, a PageSpeed and Search Console check; the maintainer asked for every fix).
  Mobile PageSpeed was 61: layout shift 0.27 and the largest paint 5.7 s, both "poor" to Google. Three causes, fixed:
  the first-visit walkthrough's lit box moved by `top`/`left` while the page settled, and each move counted as a layout
  shift (most of the score) — it now moves by `transform`; the Google Fonts stylesheet blocked the first draw ~0.7 s —
  the three typefaces are now the site's own (`public/fonts/fonts.css`, every page links it; don't link Google Fonts
  again); the top item card's picture (often the largest paint) loaded lazily — it loads at once (`ItemCard first`),
  with a preconnect to repoe-fork.github.io. In a local Lighthouse run the shift went 0.24 → 0.05.
  Search: the HTML before the script ran had no links, so only the sitemap led to the guide and glossary (both
  "crawled, not indexed") — the pre-drawn text now links them. Pages kept mounted but hidden (library, Atlas,
  Tools) drew their own `h1`, four in all — a hidden page's title is an `h2`. Each other language has its own address,
  `/?lang=<code>`: the build writes a copy of the home page with its head and first text in that language
  (`src/lib/langPages.ts`, `dist/lang/`), Caddy serves it, and simple.html lists every one (`hreflang`) — a new
  language needs a line there and in the sitemap (`langPages.test.ts` checks both). A missing page now gets
  `public/404.html` with a 404 status; files without a hash in their name are cached a week.

- **The page is cross-origin isolated** (2026-11-19, the maintainer's call): `Cross-Origin-Opener-Policy:
  same-origin` and `Cross-Origin-Embedder-Policy: credentialless`, in vercel.json and deploy/Caddyfile alike
  (deployConfig.test.ts pins both; e2e test 9 reads `crossOriginIsolated`). It is what gives the solve worker
  `SharedArrayBuffer`, so a split solve runs its pieces in lanes (splitLanes.ts). `credentialless`, not
  `require-corp`: the item art (repoe-fork.github.io), Google Fonts and the Cloudflare beacon send no
  `Cross-Origin-Resource-Policy`, and require-corp would block them; credentialless loads them without
  cookies, which none of them needs. Measured in headless Chromium against dist/ with these headers: the
  page reads isolated, a Fracturing Orb solve starts three lanes, and the four example crafts it ran gave
  costs identical to the same page with the headers stripped. Images and stylesheets from another site: checked in
  the same browser against a second local origin that sends no CORS and no CORP header (the test container
  cannot reach repoe-fork.github.io itself): under `credentialless` both load; under `require-corp` both are
  blocked (`ERR_BLOCKED_BY_RESPONSE.NotSameOriginAfterDefaultedToSameOriginByCoep`), the control that shows
  the check can fail. A Playwright `route.fulfill` stand-in is NOT such a check: it loaded under
  require-corp too. COOP
  `same-origin` also cuts `window.opener` to pages the site opens; nothing here reads it.
- **A big answer goes to and from the solve server packed, and is kept as a file** (2026-11-25,
  `src/lib/pack.ts`, `server/answers.mjs`). The white 7-mod Quarterstaff's step 2 (554,131 states, solved exact
  in 40 min on one core) is 505 MB packed and 441 MB as JSON for its drawn plan alone (281,826 nodes,
  1,680,664 edges): JSON could not carry it at all, since a JavaScript string tops out near 512 MB, and the old
  JSON path also dropped any route table over 8 MB (`json.mjs` `ROUTES_MAX`), losing step 2's carry-over
  (carry.ts) and Craft along for every second player. Packed, every typed array is raw bytes and every long list
  goes in 20,000-entry chunks, so no piece is a big string. Gzipped, that answer is 40 MB; the plan a browser
  uploads (`sendPlan`) 2.6 MB, against ~15 MB as JSON. Answers are gzipped files on a volume
  (`SOLVE_ANSWERS`), never in Redis: Redis holds every value in memory on a 4 GB machine, with a 512 MB cap on
  one value, and now keeps only claims, progress and failures (128 MB). A look-up says where the answer is
  (`answer`, with its `bytes`); the page fetches it on a clock scaled to its size (`answerWait`), so a big step
  is not given up on after the look-up's 5 s. The plan library keeps the whole answer the same way
  (`<key>.pack.gz` + `<key>.prices`), and reads an old `<key>.json.gz` once and rewrites it. A tab opened before
  this deploy gets no answer inline and solves the step itself, as it would for an unknown craft.
- **Players are handed the plan's route, the library keeps the whole table** (2026-11-25, `routeOnly.ts`,
  `markovRoutePrune.ts`). The answer a player fetches keeps only the states its plan reaches from its start,
  plus every state step 1 may end at (`carryRoots`: a Rare with exactly the start's wanted mods, any junk,
  flag or level) and the Lab's holdings; order is kept, so `indexEndings`' first match is the same state. No
  cost, move or outcome changes (`routeOnly.test.ts`; dropping `carryRoots` fails it). It is small: on the
  Quarterstaff 307,685 of 554,131 states, 37 MB gzipped against 40 MB, since the drawn plan is most of it and
  all of the drawn plan is on the route. The library keeps the whole table, so a re-price starts from every
  state's move.
- **The server cannot check a plan solved in pieces at the Fracturing Orb** (2026-11-25). The Quarterstaff's
  step 2 plan reached the server and was checked for 8 minutes (1.2 GB peak), then refused as "too big to weigh
  the Omen of Whittling or the Fracturing Orb": a check (`seedOnly`) rebuilds every state and every move of the
  craft, in one piece (markovFromItem.ts `splits`), with every Whittling level tracked, then confirms no move
  improves the plan; the browser's answer came from the split with Whittling after the fracture only
  (`whittledAfterFracture`). So a big plan is not checked there at all (next).
- **A big plan is kept unchecked, and the next player's browser checks it** (2026-11-25, the maintainer's call:
  "we accept unchecked big plans … the user performs a quick check"). A plan of `UNCHECKED_MIN_STATES`
  (150,000) states or more goes up whole (`forChecking`: the route-only cut, without its drawn plan) and is kept
  as sent with `unchecked: true` on its note, never in the library. The browser that fetches it runs the QUICK
  CHECK (`checkAnswer.ts` → `markovCheckRoute.ts`, in a worker of its own) before showing it: at every state of
  the route, the plan's own move asked of the game rules (`actionsOf` with `want`, so no other move's outcomes
  are worked out), legal there, priced as the sheet prices it, with the game's odds (a Desecration's kept-offer
  odds read as the solver reads them), and each state's cost its move's price plus the average cost of where it
  lands. It does not ask whether a cheaper plan exists (the maintainer accepted that a correct plan that costs
  more would pass). The page shows the plan as the check draws it again from the checked route, never the drawn
  plan as sent; a plan the check finds wrong is dropped from the server for everyone and the step solved here.
  A check that could not finish is not a plan found wrong (`inconclusive`, 2026-12-04): out of time (10 minutes on a
  slow device), a checker worker that crashed or ran out of memory, or one that never loaded on a tab left open
  across the daily redeploy. Each of those used to drop a right plan for everyone (an hour's solve on the white
  Quarterstaff's step 2); now the step is solved here and the plan kept for the next browser. Sums are judged
  to four thousandths of the plan's cheapest move, the slack a solve by sweeps stops at, so a stated cost is
  within 0.4% of the plan's true one (a policy-iteration plan, the simple page's, adds up exactly). The split's
  plan names a move but lists no outcomes at some locked states it never walks into (markovSplit.ts
  `withPieceMoves`): those, and any state leading into one, are left with no cost (NaN), so a step-1 ending there
  is not carried (carry.ts). On the Quarterstaff: 25,542 such states, none on the plan from its start; the
  check passed in 26 s in headless Chromium (32 s with the copy to and from its worker), against a 40-minute
  solve (docs/validation.md).
- **The check reads a request's rules from one place, `rulesOf` (checkAnswer.ts, 2026-12-23).** It listed them itself
  and missed two `runSolve` sends the model: `maxQuality` (a Breach Ring's 40%) and `boneFreeEnd` (step 2 of a plan
  that sockets Serle's Triumph last). Under other rules than the solve's, a right plan's omened Exalt at 40% is no legal
  move and its finished items are others, so the check called the plan wrong, the page dropped it from the server
  (`POST /api/solve/<key>/drop`) and every player solved the craft again. finishes.ts had its own, complete list; both now
  read `rulesOf`. A new field of `SolveRequest` that changes the model's rules goes there as well as in `runSolve`.
  The "Fracture here?" check builds its five requests field by field (fracture.ts `lockRequests`) and had left out the same
  two until later that day: a Breach Ring with Fire and Cold Resistance and two unwanted prefixes, finished for Lightning
  (frozen prices, catalysts priced), read 56,318 ex as it is against 53,723 with its 40% cap. A new rule goes there too.
  Fracture first's step 0 is a third such place (SimpleApp.tsx `fractureLock` writes the roll's request itself) and had
  left out `maxQuality` until 2026-12-24. Shipped prices, a 460 ex base, each Tier 1 ring mod alone with one junk mod on its
  side and two on the other: 9 of the 31 rolls cost less with the 40% cap and none cost more; the most, Mana or
  Life Leech, took step 0 from 40,981 to 39,793 ex. The library card reads the first step's cap too (fillCore.mjs `finishOf`).
- **A big plan is kept for good, and RE-COSTED in the next player's browser** (2026-11-30, the maintainer's call:
  "let's just do a re-cost"). A price refresh moves every craft to a new key, every 12 hours, so a big plan kept
  only in the fast cache was solved again (about an hour on the white Quarterstaff's step 2) twice a day. The server
  now keeps it for good in `SOLVE_LIBRARY/unchecked` (`bigPlans`, 8 GB, read longest ago goes first), never in the
  proved library. At the prices it was solved at it is served unchecked, as before. At older prices the look-up
  says `reprice`, and the browser re-costs it (`recostAnswer` → markovRecostRoute.ts): every move and odd checked
  as the quick check checks them, each move priced at today's sheet, the plan's own decisions kept (a kept offer
  read off the plan's costs on its day, an Echoes reroll above its old bar), and the plan's costs solved again
  over its loops, exactly, one loop at a time (chainByLoops.ts, as the solver costs a plan; swept over the whole
  plan instead it did not settle in ten minutes on the Quarterstaff's three loops of ~87,000 states; exact, 48 s in
  Node, the same cost to 1e-10 at the plan's own prices). Shown as "at most" that cost: a cheaper plan may exist at today's prices. Tried first and
  dropped the same day: solving the step again from the saved plan (policy iteration from it, exact). On the
  Quarterstaff's step 2 it was slower than a fresh solve (fresh 44 min; seeded unfinished at 96 min): the solve
  builds the whole craft either way, and the gate's first solve, without the Fracturing Orb and Whittling, starts
  from a plan made with both (49,923 of 69,498 moves changed in its first round).
- **Why a saved plan was solved again, three ways** (2027-01-02, a player's question: an amulet of six mods in up to three parts
  took 37 minutes, and was worked out again at the next opening). Nothing was wrong with the storing. (1) *A right plan refused.* The part that can
  start over, with the Fracturing Orb, came out of the split solve (`markovSplit.ts` step 5) with 810 of its 287,352
  kept states costed too high, every one a locked item, none within reach of its start. Its cost was right (13,861.76 ex), but the
  check failed the whole plan on any state, and a failed check drops it for everyone. A cost that does not add up
  is now judged as a move with no outcomes is: the plan's fault where its start depends on it, else unproven and never shown.
  (2) *A plan never found again.* `baseCost` was in the key of the plans kept for good, in exalts: a base typed in
  divines, and every part 2 that starts over by redoing part 1, had a new key at every refresh (6 of the 9 parts).
  `server/keptPlan.mjs` keys it by a band of base prices (`NEAR_BASE`, 1.25 wide), looks in the bands beside it too, and takes the
  nearest; the browser costs it again at its own price. What the new base costs is no part of a move's identity any more (`idOf`), it is
  checked as its price. Why 1.25 is safe: a plan's cost is a straight line in the base's price, so the cheapest
  plan's cost is concave and rising in it, and a plan from within that ratio is at most that ratio dearer. Measured
  within 0.1% at 10%. Only for a craft of 150,000 states or more: below, a fresh solve takes as long as re-pricing (8 s against
  18 s, 4 against 13, 22 against 23) and is exact. (3) *A plan kept under the wrong day's prices.* The server stamped
  each upload with its own sheet, where a tab opened before a refresh solves at the old one; the next browser called it wrong and dropped it.
  A page now says its sheet (`VITE_PRICE_SHEET`, the server's own `priceHash`), and one from another sheet, or that says none, is kept to
  be costed again. The other way round too: a tab handed a plan at newer prices than its own costs it again, and never drops it.
  With that, a part costed again (`recosted`) is carried into the next, started over from, and taken over a dearer one (`costed`,
  carry.ts): its table says what its own moves cost. Any other ceiling still is not.
  The shared link's preview and the library add a plan up apart from the page (`cheapestShown`, fillCore.mjs): they now ask the page's own
  `cheaperStage`, as a copy of its rule there kept the dearer part 2.
- **What the page's own thread does as a step lands is cut into turns** (2026-12-27, a player's report: the page would
  not scroll and "Fill in the price" stayed on "Asking trade…"). A white Greatsword with six modifiers stood still for
  4.6 s in one go, profiled in Chromium: `sendPlan`'s note walked step 1's endings at once. `knownEndings` had the same
  trap: it called a table quick by its moves (200,000), where the walk goes over them for thousands of rounds, so it now
  counts the moves walked. `endingsOnce` shares one walk between every caller. Beside it: a packed graph's states are
  read apart from its arrows and go to the browser's disk still packed (`leanPlan.ts`, `stillPacked`), it
  says its modifiers' tiers itself (`tiers`), so a route from another item never unpacks it, and a plan is carried once per pair of answers (`carriedKept`), not at
  every draw. The same report had "At most 236 div" with no steps: a re-costed plan is whole, but `BestPlan` drew steps
  only for `bound === 'exact'` and said it had stopped early. It draws any whole plan at a ceiling now, and leaves out
  the cost's spread, which was played out at the earlier prices.
- **The whole plan of a split solve is solved again until it reaches no locked state unopened** (2026-11-30,
  `markovSplit.ts` step 5, `WHOLE_PASSES`). The whole solve's plan can step where the pieces' plans did not, into a
  locked state opened with no outcomes of its own. Its piece's move was carried (`withPieceMoves`), so the cost and
  a play-out were right, but the plan sent to other players had a move with no outcomes there, and every quick
  check and re-cost refused it ("the plan leaves out the outcomes of a move it plays"): the white Quarterstaff's
  step 2 had 557 such states, so no other player was ever handed it. Nothing caught it because the shared-plan
  test crafts are small and never take that path, and a refusal is quiet by design (the step is solved there).
  Now those states are opened and the whole plan solved again, up to `WHOLE_PASSES` (8) times (the Quarterstaff
  took four: 172, 77, 5, then none missed; its plan then passes the check), and a refused shared plan is reported to Sentry
  (`serverCache.ts`, tags `shared-plan-check` / `shared-plan-recost`), the simple page included. The live server's
  build had no `VITE_SENTRY_DSN` until then, so it reported nothing: set it in `deploy/.env`.
- **The solve server reads a request body as bytes and decodes it once** (2026-11-21, `server/body.mjs`). It
  used to add each chunk to a string (`body += chunk`), which decodes chunk by chunk: a character outside ASCII
  that the network split between two chunks became "\ufffd" marks. A shared plan or a plan sent to be checked is
  megabytes, so many chunks; a shared plan was kept garbled for good, and a request garbled in the seed path
  keyed its checked answer to a craft nobody asks. The limit is now counted in bytes, as its name says
  (`body.test.mjs` cuts a body at every byte; `shares.test.mjs` round-trips a 1 MB plan full of "’", "—", "中").
- **The server solves nothing; every craft is solved in the player's browser** (2026-11-17, the maintainer's
  call: the server, a 2-vCPU Lightsail box, is not for solving). The simple page looks each step up first
  (this tab's memo, then `POST /api/solve/peek` — a look-up that never starts a solve), solves the rest in
  its own worker, and sends a white-base plan up (`sendPlan` → `POST /api/solve/seed`). The server CHECKS
  it: it costs the plan with its own solver, starting from it (`seedFrom`), where policy iteration confirms
  no move improves it — a fraction of a second when the plan is right, capped at `SOLVE_SEED_MAX_MILLIS`
  (60 s) when not — and stores only the exact answer the check reaches, never what was sent. `POST
  /api/solve` answers `busy` where it once started a solve, which a tab opened before the switch reads as
  "solve it here and send the plan". A held item's craft was not cached on the server until 2026-11-24 (checking
  its plan is slower than solving it in the browser): it now is, when its plan proves out (the bullet below). The Fracture checks are held-item solves, so they solve in
  the tab only. What the history below says about a craft queue, abandoned jobs and `busy` workers is the
  design this replaced.
- **The server checks no plan either** (2026-12-16, the maintainer's call). Its checker workers (`solveJob.mjs`,
  two at a time) used 1.6–2.5 GB on a big plan and were killed out of memory six times on 2026-12-15/16 on the 4 GB
  box, which has no swap. `MAX_JOBS` now defaults to 0: no worker is started, every plan a browser sends goes up whole,
  cut to its route (`UNCHECKED_MIN_STATES` 0 on both sides), and is kept unchecked in `bigPlans` for good; the next
  browser quick-checks it before showing it, as big plans were since 2026-11-25. The browser also sends what only the
  whole answer can tell: the craft's state count (`states`) and the note the recipe library prices from
  (`planNote.ts`: goals and carry, which `server/goals.mjs` now re-exports). After a price refresh `fromLibrary` hands
  out the newest kept plan with `reprice`; the browser re-costs it ("at most", at once) and, under
  `REPRICE_MAX_STATES` (150,000), re-prices it in its own worker, one craft at a time (`repriceHere`: `seed` +
  `checkOnly` + `reprice`, the job the server ran), keeps the exact answer and sends it up. The server takes a plan at
  today's prices in place of one marked `reprice`. Measured (`browserReprice.test.ts`): a route-only seed re-prices a
  Wand's step 1 to the policy solver's optimum exactly and its step 2 2.8e-6 above it. Recipe and player-craft costs
  (`todayAnswer`) now read unchecked notes, never `reprice` ones: the trade-off the maintainer accepted. Only a
  checked note is memoized (`answered`): an unchecked one is read again each round, as a browser can drop it and
  another be sent in its place; memoized, a dropped plan priced its recipe until a restart (`droppedPlanRecipe.test.ts`). A tab that
  still sends only moves (`seed`) gets `used: false`. `MAX_JOBS=2` restores the old checker path, whose tests pin it.
- **A saved plan is never held whole as text** (2026-12-30). A scan after players' reports of crashes: a Best items plan is
  ~310 MB of JSON (31 MB zipped), nearly all of it a few long lists of numbers. Reading it as one string and one parse took 2.8 GB in
  the tab that opened its link and ~22 s, and on the server one "Save price" naming such a plan went past Node's heap
  and ended the server (2.3 GB; four at once 3.3 GB). Uploads were unzipped before the one-at-a-time queue: six at once held 3.9 GB
  against the container's 3 GB. Now `planStream.ts` reads the bytes as they arrive: each long list (`nodes`, `edges`, `keys`, a typed array)
  is parsed in short runs, straight into its typed array, left packed (`PackedList`, which the page opens as a lazy graph,
  `openSaved`), or checked and left out. The server stores an upload while it reads it (`putStream`, `plainBody`), sends a plan from
  disk, and reads one plan at a time (`withPlan`). The text and so the ids are the same as before; old links open. Measured with the
  same requests: 435 MB for one price, 494 for four, 210 for six uploads; the tab 0.9 GB and 8 s. What is not in those
  lists is held as text up to `MAX_HEAD` (32 MB): sixteen live plans all needed under 2 MB.
- **A shared plan goes up gzipped** (2026-11-25). A plan is every step's answer with its route table, as JSON:
  a 3-mod belt's restartable step 2 alone measured 40.2 MB (12.3 MB of `nodes`, 12.5 MB of `edges`, 15.4 MB of
  route table), 2.6 MB gzipped. Saving the recipe library from a player's browser, ten of 28 grades got
  "the plan could not be saved" and a craft-only link: one captured upload was about 121 MB against the 32 MB
  `POST /api/share` reads, answered 502 at the proxy when the server cut the upload off. `savePlan` now sends the
  plan through `CompressionStream('gzip')` with `content-encoding: gzip`; the server reads at most
  `SHARE_MAX_BODY` (32 MB; 64 MB since 2026-12-21, below) sent and `SHARE_MAX_PLAIN` (384 MB) unzipped (`plainBody`, server/body.mjs), and
  checks one plan at a time (`oneAtATime`), since parsing one that size holds several times its size for a
  moment. A plain body (a tab opened before the change) is read as before. The plan the same step sends to be
  checked (`sendPlan`, the policy only) measured 3.8 MB, well inside its 24 MB.
- **A Best items page's later part starts over at the craft's step 1** (2026-12-21). `summarize` (src/best/planSummary.ts)
  numbers every part's walk across the craft by adding the earlier parts' step count to each "step N", and so turned a
  part 2 "start over from step 1" into "step 11". Step 2 able to start over (restartStep.ts) buys part 1's item again,
  made from a new white base, so the phrase is left alone. Each such start over also plays every earlier part again:
  their shopping list counts (and with them "Bases used") are multiplied by one plus the later parts' start overs per
  finished craft, read off the graph. A held item's start over onto a new white base (`isRestart`) redoes nothing
  earlier. Left as before: each step's "spent here" and the part headers, which are one pass of the part.
- **A saved plan may be sent up to 64 MB zipped** (2026-12-21). The Best items pages' 5-mod sceptre plan was
  33.4 MB gzipped, 364 MB of JSON: refused at the 32 MB `SHARE_MAX_BODY` though inside `SHARE_MAX_PLAIN`.
  Parsing it took a 1.3 GB peak, which the 384 MB unzipped cap already allowed, so the memory bound is unchanged.
  Bigger plans fail in the browser before they are sent (the 3-mod amulets' plans, about 2026-12-21): the page
  builds the plan as one string, and past a JavaScript string's ~512 MB it can't, so the link falls back to the craft.
- **The recipe library is priced, and opened, from the server's cache** (2026-11-24, the maintainer's call:
  every grade opens already solved, with a cost to sort by, re-priced as the prices move, never vanishing when a
  cache entry expires). A grade's saved plan (recipes.json `share`) holds exactly the step requests the page asks
  when it is opened, so the server prices a grade from its own checked answers to those requests
  (`server/recipePrices.mjs`, `GET /api/recipes`): every step answered exact at today's sheet (fast cache, or the
  plan library at `PRICE_HASH`) → `cheapestWay` at today's sheet; else the saved plan's own cost and date; else the
  recipes.json record. A step it has no answer to is RE-PRICED from the saved plan's own route table (`startCheck`
  with `reprice`: policy iteration from it, never dearer than solving afresh), one at a time in the background
  after each start (a price refresh is a restart, deploy/update.sh) and every `RECIPES_EVERY_MS` (10 min); the
  endpoint only reads the last table, so it never waits. A step whose saved answer is a bound carries no plan to
  start from (`seedOfResult` takes only exact ones): that grade keeps its saved cost and date until a browser
  sends an exact plan for the step. The library fetches the table (5 s, then the recorded costs; a card never goes
  blank), merges it over the records (`withLive`), sorts by it, and labels a cost "Today's prices" only when its
  date is the page's own sheet date. Opening a grade opens its saved plan with `&today=1`: each step is asked of
  this browser and the server first (`servedToday`, a look-up that solves nothing); all answered → the plan at
  today's prices, none solved here; any missing → the saved plan exactly as saved, with its date. Never a mix:
  a total over two sheets would be a number nobody's prices give. `cheapestWay` also fixed two ways `planCost`
  disagreed with an opened plan: it counted a replaced step 2 (saved after the step that replaced it) as well
  as its replacement, and it counted fracture first, which an opened saved plan does not show (`run` skips the
  fracture lock with a preset). Not measured: how long the warm-up takes for 36 grades on the 2-vCPU box.
- **The craft library: players' crafts, saved crafts, a reset each data patch** (2026-12-01, the maintainer's calls
  2026-11-30 and 2026-12-01). Players' crafts from a white base join the library once they are opened 2 or more
  times in 30 days, a player counted once a day; no accounts, so no author is shown or kept. The page reports a
  white-base run that ends with a plan (`reportSeen`: the craft's link code and every step's request, as `copyLink`
  saves them). The server (`server/craftIndex.mjs`) checks the steps belong to the craft (`stepsFit`: same base and
  level, each target one of the craft's mods or the essence twin of one, `twinKeys`) and that at least one starts
  from a white base, then counts the craft under `craftId` (base, level, mods and tiers, runes, spare, order, and since
  2026-12-16 an orb option left out: a plan without the Fracturing Orb or Whittling is another plan and cost; both on
  hashes as a link from before the options did, so old ids stay; since 2026-12-24 also the catalyst quality of a base
  name that goes past 20%, read from `maxQualityOf`: a Breach Ring and a Gold Ring are both "Rings" but not one cost,
  and shared one entry, whose steps and price were the last report's; entries kept under an older id move when the
  file is read; since 2026-12-30 also a typed quality, `askedQuality` in finishItems.ts: a ring wanted at 60% and the same
  ring at the usual quality were one card, at the usual quality's cost and beside the 60% ring's sell price. The usual quality
  typed out keeps the plain id, and a moved entry drops its costs, which were the usual quality's; and since the same day
  a craft's groups are numbered by what is in them, `wantedText`: the page numbers them by when each was made, so two
  players with the same two groups counted as two crafts, neither listed, or as two cards alike), and the
  visitor by a hash of the address (Caddy's X-Forwarded-For, last entry) and the browser under a secret made each
  day and kept only in memory: the hash is never written, so a player cannot be followed across days, which is why
  a player is counted again each day (and a server restart forgets the day's matches). Counts are close, not exact:
  players behind one address count once a day. A listed craft is shown only once priced, from the server's own
  exact answers to every step it reported (`pricePlayers` in the recipe round, `cheapestWay`, warming at most
  `LIBRARY_WARM_STEPS` missing steps a round); the last 8 days' costs are kept for the trend. A recipe grade's craft
  is counted under its recipe, never listed twice. The page merges both into one list (`libraryBrowse.ts`):
  search with players' short words (`ALIASES`), filters by source, item type (the base's category), modifiers (by
  their words, so a mod on two bases is one choice), grade and budget; sorts; similar crafts (same base, one mod
  swapped). Saved crafts live in localStorage only, never with a cost. A new data PATCH (mods.json `patch`, set by
  the data pipeline: a game patch reaches the site only through a data refresh) empties the plan library, the
  answers and the Redis-less cache folder at the server's start (`startOver`), and the index (`reset`); shared links
  are kept and say they are from the old patch (`SharedPlan.patch`; a plan without one is of 0.5.0).
- **Two library bugs found by the whole-site e2e run** (2026-12-02). (1) The page asks for a wanted mod OR its essence
  twin (`withTwins`), so every craft with such a mod sent steps aiming for a mod the craft code doesn't name, and
  `stepsFit` refused them as "steps of another craft" (400). The Caster wand and Speed boots examples were never
  counted: live, on 2026-12-02, only the Fire ruby recipes had any opens. A twin of a wanted mod (same base, side and
  words, read from mods.json) now fits. (2) A players' craft was listed only with a cost inside the week's trend, so a
  price sheet more than a week old (a failing refresh, or the repo's sheet in a test) emptied the players' list while
  the recipes kept showing theirs. It is listed with its last cost now, and that cost is never trimmed.
  The same refusal came back twice more, found 2026-12-20: on a typed wand or staff ("Wands_fire") the rolled mod's id
  names the shared pool ("Wands/…") and the essence mod's its own base ("Wands_fire/…"), so "same base" by id never
  matched; and the Perfect Essence and Alloy twins (`perfectTwinsOf`, "+2 to Level of all Spell Skills" for the rolled
  "+# …") had no key at all. `twinKeys` now keys by side and words only, and gives a Perfect Essence mod the key of
  the rolled mod it prints like (craftIndex.test.mjs holds every pair the page makes, on every shipped base, to one key).
- **The server checks, keeps and re-prices held steps too** (2026-11-24, the maintainer's call: the recipe library
  must open already solved). A split craft's step 2 starts from the Rare step 1 made (`kind: 'item'`), so it was
  never sent (`seedable` false) and never kept: the next player solved it again, the long step on a big craft.
  Now `seedable` (src/lib/planSeed.ts) and the server's `seedableCraft` (library.mjs, the same rule; cache.test.mjs
  holds them equal) take every step but a held item priced against a new base (`orFresh`: its answer is the
  cheaper of two solves, which a check of one plan cannot prove). The check is the same policy iteration: the
  restart gate on `seedPol` (markovFromItem.ts) is lifted only under `seedOnly`, so a held item's own solve in the
  browser still ignores a plan (slower, measured 2026-11-16) while the server's check and re-price read it.
  Without a restart, the closed-form evaluation is the absorbing chain with q = 0, the same certificate
  ("no move improves it") and the same exact costing (`direct`); planCheck.test.ts certifies a held Wand's
  plan and a held Lab step, refuses a wrong one, and re-prices one to the moved prices' optimum. Limits, not
  hidden: `sendPlan` sends nothing over the server's limit (24 MB of JSON then; 256 MB packed and gzipped since 2026-11-25, `PLAN_BODY_MAX`) or for a bound, the server
  logs a refused body and every check or re-price that does not prove out inside its 60 s clock, and the page's
  note (`run.hereBody`) says such a step is worked out again in each browser. How long a 7-mod step 2 takes to
  check on two cores was not measured (no full 7-mod solve was run). `secondPlayer.test.ts` drives the page's
  cache code against the real server: a fresh browser gets both steps of a split craft from it.
- **A step 2 the browser solved with the Fracturing Orb weighed was refused by every check** (found 2026-12-01).
  The page solves with `fractureOrb: true`. Where the orb could pay (its ceiling beats its price) the gate's second
  solve runs on the orb's lattice, and when it costs the same it is the plan kept and sent, though it never
  fractures. The check's first solve, orb-free, reads that plan's unfractured states and proves it; the gate then
  refused it for "never weighing the Fracturing Orb". So no split craft's step 2 (and no step whose gate fired) was
  ever kept: on the Caster wand example a second fresh browser asked the server, got step 1, and solved step 2
  again. `secondPlayer.test.ts` and `planCheck.test.ts` sent no `fractureOrb`, so neither saw it. Now a plan the
  gate would refuse is checked once more on the lattice with the paying moves (`seedOnly` still: the same plan,
  the same 3-round cap) and kept only when that is no cheaper, so an orb-free plan the orb beats is still refused.
- **The browser keeps every step it solved on its own disk** (2026-11-22, `src/simple/solveDisk.ts`, IndexedDB).
  A player solved the same 7-mod Quarterstaff again and again and waited about an hour every time. Three things
  added up: the server never holds a split craft's step 2 (it starts from the item step 1 made, so it is a held
  item's craft, `seedable` false), and that is the long step on a big craft; the tab's memo lived an hour, in
  that tab only; and it refused any answer that is a bound, which that step 2 was ("at most X", the plan without
  bones, `markovBoneFree.ts`). Now `remember` keeps each answer in the tab and on disk, keyed by the craft (less
  `effort` and `playOut`) and `SOLVE_VERSION`: the hashed data URLs (the price refresh renames `prices.json`) and
  a hash of the solver's sources and of the data files they import (`solverVersion`, `src/lib/solverVersion.ts`:
  `forgemarks.json`, `quality.json`, `flux.json`…; until 2026-12-15 the sources alone, so a fix made in one of those
  files, as a wrong number must be, left every browser serving the answers it kept from before; `data/i18n/` stays
  out, a copy edit changes no answer). A refresh or a solver change turns every
  key over, and the old answers are deleted the next time the shelf opens. A bound is kept only when the tab
  solves with no clock (`keptHere`): with none, it is what the craft solves to every time, so keeping it loses no
  cost; against a clock a second try might finish. `lookUp` reads this browser first, but asks the server first
  where it holds only a bound for a craft the server can prove exactly. Best effort throughout: a blocked or
  full disk means solving again. The plans the server does take may still be too big for it to check on such a
  craft: measured 2026-11-25 on the white Quarterstaff, below (a plan solved in pieces at the Fracturing Orb).
- **The solve server keeps no waiting line; the browser solves what it can't take** (2026-11-16,
  `busy()` in `solveServer.mjs`, `serverSolve` → `'busy'`). The first version queued crafts behind the two
  workers and had the waiting tab race the queue; live that queue reached 37 with none moving (closed
  tabs' crafts still ran, up to 20 minutes each) and the race helped only from-white crafts, so a pasted
  boots craft sat with the browser idle. Now a craft asked for while every worker is taken gets `busy` at
  once, the page solves it in the browser (said on screen), and a from-white plan goes up
  (`POST /api/solve/seed`, `src/lib/planSeed.ts`) when a worker is free to check it. **The server drops abandoned jobs** (`dropAbandoned`, `SOLVE_ABANDON_MS`, default 3 min — not 1:
  a background tab's timers are held to about one a minute, and it is still waiting): a running job no tab
  has asked about for that long has its worker stopped, storing nothing. A job started from a plan is never
  dropped (nobody waits on it), so it runs on a short clock of its own (`SOLVE_SEED_MAX_MILLIS`, 60 s) with
  no plain solve behind it: a plan that does not prove out is dropped, or a faked plan for a big craft
  would hold a worker for the full 20 minutes, twice. **A claim left by a restarted server is cleared**
  (`STALE_MS`, 30 s): a running job's progress is written with the time every second, and a claim with no
  fresh progress has nobody solving it — before, a restart left crafts "still solving" for the claim's 25
  minutes. **A plan sent while every worker is busy waits for a check** (`checks`, at most
  `SOLVE_CHECK_QUEUE` = 20, each for at most 10 min): it was thrown away at first, and live the next player
  to ask that craft solved it from nothing (13 s). This line cannot stall like the old craft queue: a check
  is a fraction of a second when right and capped at 60 s when not, and `busy` does not count it, so it
  never makes a new craft wait. **Held items are not solved from a plan**: tried 2026-11-16 and slower, since a held item's
  plain solve is phase A alone (boots 0.80 s plain, 1.32 s seeded; a three-mod bow 3.7 s and 4.5 s).
  The server re-solves STARTING from the uploaded plan (`seedFrom`) and never stores what was sent. That is
  what makes it safe to take from anyone: a seed only picks among the solve's own legal moves, and policy
  iteration proves the plan optimal or improves it, so a faked plan costs a plain solve, never a wrong
  shared answer (tested with shifted and constant plans, `planSeed.test.ts`). Two guards behind that:
  `readSeed` checks the shape field by field (without it a junk plan made the solve answer Infinity — a
  solve's own throws are caught inside it), and the worker re-solves plainly when a seeded solve comes back
  without an exact answer. Only crafts that can start over are seeded (from white, or rebuyable): the seed
  path is the policy solver's restart path. The seed is tried under the server's value solver too
  (`seedBeforeValue`), and a seed that does not settle falls back to the value solve, never to the policy
  solver's own two-phase fallback, which on a big from-white craft (Bows, three Tier 1) ran over 35
  minutes. Measured 2026-11-16 (`scripts/seed-speed.mts`, boots: Movement Speed, Fire and Lightning
  Resistance at Tier 1, medians of 3): plain value solve 7.4 s, plain policy solve 0.37 s, seeded 0.11 s,
  seeded with a wrong plan 6.4 s (it fell back), plan 17 KB. A settled seeded answer is the policy solver's,
  which ends on a proof; the value solve stops on a tolerance (0.01% higher on those boots, 0.03% on a
  three-mod Wand craft), so the two can differ in the last digits. The big bow craft could not be
  measured: its plain value solve hit the server's 20-minute clock with only a bound, so there is no plan
  to send.
- **Work lands on `beta`, production is `main`, and the gap between them is the point** (2026-09-02,
  replacing `revival`). Vercel builds every branch, so `beta` has its own preview URL — which is the
  first deploy anything gets. Before 1.0 there was no such gap: `revival` and `main` were pushed in the
  same breath, so poe2htc.com WAS the first deploy of every change, and "the build is fine but the
  deployed page is not" had nowhere to show up but in front of users.
  The loop: commit to `beta` → push → CI plus the preview build → look at the preview → fast-forward
  `main`. Direct pushes to `main` are still sanctioned despite branch protection, and
  `remote: Bypassed rule violations` is expected output rather than an error — the gate is the preview,
  not a PR.
  **The daily price refresh is a deliberate exception and merges straight to `main`.** It is data, not
  code; it is guarded by the whole test suite plus a market-depth check running in its own job
  before it merges; and routing it through `beta` would mean prices never reach players without a human, which is
  exactly what "automatic without me doing nothing" ruled out. The consequence to remember: after the
  bot merges, `main` is AHEAD of `beta`, and the next `beta`→`main` push is rejected as a
  non-fast-forward. Merge `main` into `beta` then — never force, which is blocked separately anyway.
  `revival` and a stale `test` branch were deleted at 1.0; both were byte-identical to `main` with zero
  unique commits. `C` (abandoned C/WASM engine, 29 unique commits) and `static` (37 unique commits from
  April 2026) still hold history that is on no other branch — do not delete either without asking.

- **EVERY DAY IS A DEPLOY, so an open tab goes stale every morning** (2026-09-18). All assets are
  content-hashed; `refresh-prices.yml` (cron `0 6 * * *`) rewrites `prices.json`, which renames it AND
  every chunk that names it — the entry and the solver worker included. Vercel's new deployment serves
  none of the old names; a missing file is the plain-text 404 "The page could not be found". So a tab
  opened before 06:00 UTC that fetches anything lazily afterwards gets a 404. Three consequences are
  load-bearing: (1) the worker calls `loadEngine()` at module load, not on its first message, so its
  data arrives while page and files are one build — the reported failure (`Unexpected token 'T', "The
  page c"...`, a tab opened 00:10, first Compute 07:26) was exactly that gap; (2) a Cancel respawns the
  worker from its hashed URL, which 404s on a stale tab, so `onerror` DROPS a worker that fails while
  idle — keeping it made every later solve post into a dead worker and spin forever; (3) worker failures
  go through `failureOf`, which asks `servesNewerBuild` (does the live `index.html` still load this
  tab's hashed entry?) before reporting — a yes is `AppUpdated`, shown as a Reload notice and NOT sent to
  Sentry, where it would otherwise arrive daily as a "solver crash". `failureOf` never rejects: its
  answer is how the solve ends (`job.reject`), and when `servesNewerBuild` threw (no page left to read the
  entry script from) the solve's promise never settled, so a waiting caller waited for good (one stuck
  re-price holds every later one, `repriceHere`) and the stray rejection failed the unit run at random
  (2026-12-16; `staleTab.test.ts`, 2026-12-17). Any new lazy fetch or chunk is
  subject to the same skew; route its failure through the same check. And never memoise a FAILED lazy
  load: `loadStreamers` and `loadGearTrade` kept their first rejected promise (and the gear file read a
  404 page as JSON) until a reload, so one dropped request broke the Streamer gear tab and every gear
  trade link for the life of the tab; since 2026-11-25 each forgets a failure, as `loadEngine` does
  (`src/lib/lazyLoads.test.ts`).

- **`vercel.json` holds the cache headers, and JSON has no comments.** `/static/*` is content-hashed by Vite so it is cached `immutable` for a year; `/` is not hashed (it is how a new deploy is discovered) so it is `max-age=0, must-revalidate`. Getting those backwards either re-downloads the whole patch payload every visit or pins users to a stale build. Vercel's schema **rejects unknown properties** — a `"//"` key added to explain each rule failed the build outright ("headers[0] should NOT have additional property //"), so the headers never shipped. Explanations go here; `src/lib/deployConfig.test.ts` enforces the schema locally so the next mistake fails in the suite rather than in a deploy.

- **The CSP is a real response header in `vercel.json`, never a `<meta>` tag.** A meta CSP silently
  ignores `frame-ancestors`, and being part of the document it applies in dev too — which is why the
  old one had to allow `ws://localhost:*` for Vite HMR and shipped those allowances to production.
  `src/lib/deployConfig.test.ts` pins the header and fails if a meta tag reappears to shadow it.
  `'unsafe-inline'` stays in `script-src` deliberately: `preloadPatchData` injects an inline script
  whose content changes with every data refresh, so a hash would need regenerating each time. The app
  has no XSS sink for it to matter — no `innerHTML`, no `eval`, no `dangerouslySetInnerHTML`.
  **`worker-src 'self'` is explicit, not load-bearing** — measured 2026-09-02: deleting it breaks
  nothing, because `worker-src` falls back through `child-src` to `script-src 'self'`. Keep it (an
  explicit directive is the right documentation of intent), but a mutation test that deletes it proves
  nothing. Use `worker-src 'none'` — that genuinely forbids the solver and takes four of the five
  browser smoke tests down with it.

- **A share link is untrusted input, and `parsed as Wire` is a cast, not a check.** `?s=` is the app's
  only attack surface — a public URL any stranger can craft. Two failure modes, and they need
  different defences. A bad SHAPE throws inside the decoder, so `decodeWorkspace`'s try/catch converts
  it to the documented `null` (before that guard existed, one malformed link white-screened the app).
  A wrong TYPE does not throw there at all: it decodes cleanly and escapes into app state, where
  `budget.trim()` throws on Compute. `clampLevel` fixed `lv` and missed `bg`/`bc` two lines below it,
  which is why the decoder now reads `WireIn` — the same shape with the escaping leaves typed
  `unknown`, so the compiler refuses to pass one through unvalidated. `Wire` stays strict; it is the
  encoder's contract. Add a field to the wire and it needs a `clamp*`, or it will not build.

- **Sentry is OFF unless `VITE_SENTRY_DSN` is set at BUILD time, and it loads lazily when it is.**
  Vite inlines `import.meta.env.*` as a literal, so with the variable unset the init in
  `src/lib/sentry.ts` is provably dead and Rollup deletes it — the build succeeds, the site works, and
  no error reaches anybody. That shipped undetected; `warnIfUnmonitored` in `vite.config.ts` now says
  so in the build log. The SDK is a DYNAMIC import because a static one takes the entry chunk from
  111 kB gzip to 202 kB (+82%), which would undo the startup work `preloadPatchData` exists to do —
  errors thrown before the chunk lands are queued and flushed. `ErrorBoundary` is ours, not
  `Sentry.ErrorBoundary`, precisely because that component forced the SDK into the entry bundle.
  Vercel Analytics is unconditional and same-origin (`/_vercel/insights`), so it needs no CSP entry.
  **Source maps ship publicly** (`build.sourcemap: true`) — ~2.2 MB of deploy, zero page weight (a
  browser fetches a `.map` only with devtools open), and fine because the repo is public and AGPL; a
  private repo would want `'hidden'` plus `@sentry/vite-plugin` and a `SENTRY_AUTH_TOKEN`, which
  unlike a DSN IS a real secret. **Worker errors report from the MAIN thread.** The solver's worker
  carries no SDK — 158 kB gzip on a thread built to stay light and respawned on every cancel — so it
  sends `message` + `stack` across the error channel it already had, and `engineClient` calls
  `reportError` tagged `origin: worker-solve` / `worker-fatal`. Without that the hardest code in the
  app reported nothing and a crash was just a progress bar that stopped. **Tags must be
  `captureException`'s SECOND ARGUMENT** — hanging them off the Error type-checks, runs, reports, and
  silently drops them; `sentry.test.ts` mutation-pins that, the queue's copy of it, and the queue cap.

- **Streamer gear is refreshed by a weekly bot that merges itself** (2026-09-24,
  `refresh-streamers.yml`) — the price bot's pattern: the whole suite as the guard, a held PR that says
  why, a refused merge that fails the job. Its own two rules: the sheet stamps its date on every run, so a
  diff of that line alone is NO change (else a PR every Monday); and a streamer the last sheet had and this
  run could not read holds the PR (`STREAMERS-VERDICT`), since a private profile and a failed fetch look
  alike. A run that reads nobody refuses to write at all — an empty list passes every test.
- **`api/feedback.ts` is the site's ONE server function ("Rate the app" and, since 2026-09-24, "What do
  you want next?" — `topic: 'next'`, words only, tagged apart; the two panels share `feedbackForm.tsx`
  for the route, bot check, honeypot and refusals), and its order is the
  security.** A static page cannot tell a person from a script, so the page never talks to the inbox:
  it posts to `/api/feedback`, which runs **Vercel BotID (Basic, free, invisible) FIRST**, before the
  body is read, then checks the inbox is configured, a strict body (1–5 stars and/or ≤ 1,000
  characters; control and direction-flipping characters dropped), a hidden honeypot field (answered
  "ok", kept nowhere), and a per-address limit that is per-instance and best effort. **The inbox is a
  SEPARATE Sentry project** whose DSN is `FEEDBACK_SENTRY_DSN`, a server-only secret — never a `VITE_`
  variable. The app's own DSN is public by design, so forwarding there would let a bot skip every
  check by posting to Sentry directly. The function builds the `feedback` envelope itself rather than
  carrying an SDK, and forwards nothing identifying (the envelope test pins that). Unset, it answers
  503 and the panel points at Discord. **BotID needs the project's OIDC option on**: `checkBotId()`
  THROWS without the token, which the function turns into 503 `check-unavailable` rather than a crash.
  BotID only verifies in production (locally it always answers "human") and its `vercel.json`
  rewrites apply only in production, so the real check is observable only on the live site — curl
  must get 403, the panel in a real browser must get past it. The rewrite paths are fixed by the
  `botid` package; `deployConfig.test.ts` reads them from the installed client. **Basic only**: Deep
  Analysis loads a script that frames the proxy path, which the site's `frame-ancestors 'none'`
  forbids — enabling it needs a CSP change first. The client (`botid/client/core`) is a dynamic
  import started when the panel OPENS, and it patches `window.fetch` for that one route only.

- **Five browser tests exist, and they are the only ones that run in a browser.** `e2e/smoke.spec.ts`
  under Playwright/Chromium, in CI after Build. Cold load with zero console errors, a Lab compute, an
  Item compute, a share-link round trip in a fresh context, and a 390x844 mobile pass asserting no
  horizontal overflow. **They never assert a cost VALUE** — those move with the daily price sheet and
  with every solver change, and a smoke test that pinned one would fail for reasons that are not
  defects. They assert a number APPEARS. Correctness of the number is the unit suite's job.
  They run against `dist/` served by `e2e/serve-dist.mjs`, **never `vite preview`**, which does not
  read `vercel.json` and therefore serves no CSP at all — a suite behind it would pass on exactly the
  deploy that breaks. The server READS the headers from `vercel.json` so the two cannot drift, 404s a
  missing file rather than SPA-falling-back to `index.html` (the fallback served HTML for a missing
  `.js` and Chromium's MIME refusal then broke the no-console-errors test), and stubs
  `/_vercel/insights/*`, which the Vercel platform serves and a local `dist/` has not — filtering that
  error out in the test instead would have started an exception list, which is where a real error
  eventually hides.

- **The CDN (Cloudflare, 2026-12-04) and the player's address.** Measured 2026-12-04 with Globalping from
  12 cities: the server (Lightsail, Virginia) answers in 15 ms from Virginia, ~90 ms from Europe and
  180–260 ms from Asia, Australia and South Africa, and every page costs about four such round trips
  (TCP, TLS, the page, then its files). From a browser in Singapore the first visit's six `/static/` files
  (2.6 MB unpacked, ~390 KB on the wire) took 14 s and 20 s in two runs (each file waited ~260 ms, then trickled at ~25 KB/s): the long-haul path, not the server,
  is the slow part. Cloudflare keeps `/static/*` at the edge (a Cache Rule makes the `.json` files eligible:
  by default Cloudflare caches `.js` and `.css` but not `.json`). Behind it every request comes from a
  Cloudflare address, and the solve server's per-player limits (`addressOf`, the LAST X-Forwarded-For
  entry) would have counted one player per Cloudflare city. Caddy's `trusted_proxies` (Cloudflare's
  published ranges only) + `client_ip_headers CF-Connecting-IP` resolve `{client_ip}`, and every
  `reverse_proxy` goes through the `(app)` snippet, which sets X-Forwarded-For to that one address. A
  request from outside those ranges can't name a player: its CF-Connecting-IP is ignored (checked with a
  real Caddy 2.10.2 both ways). `deployConfig.test.ts` fails on a bare `reverse_proxy`. When Cloudflare
  changes its ranges, update the list. "Always Use HTTPS" stays off at Cloudflare: Caddy's certificate
  renewal (HTTP-01) arrives over plain HTTP, and Caddy redirects everything else itself.

## Testing and measuring

- **No raw control character in a source file** (2026-12-18): `tools/refresh/apply_codes.mjs` used a raw NUL as the
  separator of its `<modId>`/`<tierName>` keys, and `api/feedback.test.ts` typed one into a string. git, GitHub and
  `grep` then take the file for binary: the Alloy fix to the generator (0adf161) showed as "Binary files differ" with
  nothing to review, and a search with `-I` (how a repo-wide search skips images) skipped both files outright. Both
  now write it as `\u0000` (the same string at run time). `src/lib/sourceText.test.ts` reads every tracked text
  file for a C0 control other than tab, line feed and carriage return, or DEL.
- **A test's solves end with the test** (2026-12-28): the stand-in Worker in `src/test/setup.ts` shares the test's own
  thread, and used to run every solve it was handed, also one whose worker was terminated and one asked for by a page the
  last test had already taken down. "Try an example" (S10) picks a craft at random; on the Movement Speed boots it left
  about 20 s of solves behind, so S12, two tests later, took 23 s against 3 s alone, and two full runs failed at its 30 s
  limit with S39 after it. A solve is now dropped once its test has ended (`src/test/setup.test.ts`), and S10 always opens
  the first example. A solve already running still holds the thread to its end.
- **Page flows moved from the browser to code tests** (2026-12-17, the maintainer's ask): about 75 of the ~130
  Playwright tests now draw the same page in jsdom (`src/test/simplePage.tsx`, `src/simple/flows.*.test.tsx`,
  `src/flows.fullApp.test.tsx`), with the real solves run through the app's own solve client (the in-process Worker
  in `src/test/setup.ts`). They run in every `npm test`, and a failure points at a line instead of a timeout. What
  could not move, and why: sizes, sideways scrolling and computed CSS (jsdom has no layout); the CSP, real Workers,
  WebAssembly and cross-origin isolation; the server and the extension (`site.spec.ts`); the page WHILE a solve runs
  (smoke 18, 18b: the in-process solve holds the page until it ends, so the "still checking" note is never seen);
  S09 (every library craft opened, ~7 s a page in jsdom against ~1 s in Chromium) and S17 (fracture first live: one
  thread of TypeScript did not finish in 10 minutes). jsdom traps met on the way: a placeholder is not an accessible
  name there (find those boxes by placeholder); the planner hidden by another page stays mounted (`hidden`), so
  "is the form gone" reads the `[hidden]` ancestor; `?overlay=1` is read once as `SimpleApp.tsx` loads, so its test
  sets the address and then imports the page (`vi.resetModules`); the overlay installer look-up is cached per page
  load, so a test of "no installer" sits in a file whose tests never publish one.
- **Where the full check's time went, and what was cut** (2026-12-18, the maintainer's ask; 4 cores): lint 1.4 min,
  types 0.5, build 0.2, unit tests 27, browser tests 6.7. Of the unit tests' 75 CPU-minutes, the page flows in jsdom
  took ~40, mostly drawing the page, not solving. Cut: (1) jsdom's `labels` walked the whole page per button, and
  Testing Library asks for every button's labels on each `getByRole(…, { name })`, ~2 s a look-up on the planner:
  `src/test/setup.ts` answers it from the page's label list; (2) `SimpleApp.everyLink.test.tsx` followed the same
  item and numbered link from every card that shows it (637 clicks for 140 pairs on the ring craft; 9 min, the
  suite's longest file): each pair within a step is followed once, every "Go on to goal" link still always;
  (3) `planSeed.test.ts` solved the same craft six times over (four junk seeds, each read as no plan by `readSeed`,
  and the plain solve twice): `readSeed` is asserted on each and one is solved; (4) F05 failed every run after its
  5-minute wait: at the shipped sheet the caster wand's plan ran to ~111,000 orbs, too long to play out, so it reads
  the frozen sheet; (5) browser S54 and S55 retired: the link walk checks every hand-off they checked one of.
  Weighed and left: CSS off in jsdom (`css: false`, no measurable change), sharing the TypeScript baseline across
  the three Rust A/B files (~2 min of CPU, but `rustThreads` must load its module first, so they stay apart).
- **Solver speed has one yardstick** (`scripts/speed-bench.mts`, 2026-12-03): fixed crafts (Wand, Amulet, two
  Boots, the white six-mod Shrine Sceptre) solved as the page splits them, each solve's seconds per progress phase
  and how often each phase was entered (a lattice rebuilt shows as repeated `actions`), every cost kept to its
  exact bits. `compare` fails when any cost or bound moves: a speed-up ships only with every cost identical. Since
  2026-12-04 it fails too when the PLAN moves (the maintainer's rule: a speed-up changes no currency's cost):
  each row prints a hash of the whole route table (every item's move, its cost and its outcomes' odds) and the
  expected spend from the start on each move kind (`scripts/speed-bench-plan.mts`), compared bit for bit. A check
  proves nothing about a move no row plays: on the pinned sheet the gear crafts never play the Omen of Whittling,
  Hinekora's Lock, Gnawed or Altered bones, liquid emotions or Alchemy. So `quick` also runs the COVERAGE crafts
  (`scripts/speed-bench-cases.mts`; `coverage` runs them alone, ~70 s): small crafts, each on a test sheet of its
  own (the pinned sheet with a few prices changed or moves excluded, NOT real prices), chosen so that between them
  all 42 move variants in its `MOVES` list are played: every add orb at every strength, Alchemy, every Exalt, Annul
  and Chaos variant with its omens, Whittling at each strength, every bone and bone omen, Essences, Perfect
  Essences with Crystallisation and liquid emotions, the Fracturing Orb, the Lock on each orb it previews, and
  starting over. `compare` prints how many rows play each variant and fails when one is played by none, or when a
  plan plays a move the list does not know (a new solver move belongs in `MOVES` and a case). It
  reads the shipped price sheet, not the frozen one, which prices no Fracturing Orb or Omen of Whittling and so
  skips the solves that take the time; pin a sheet with `PRICES=<dir>` to compare across days. A recurring
  scheduled job runs it and proposes speed-ups as pull requests, never merging them.

- Unit tests per currency rule on tiny synthetic pools (3–5 fake mods) with hand-computed expected probabilities.

- **The step routes are played against the game emulator** (`audit/planVsEmulator.test.ts`, 2026-12-01). `solveAudit`
  referees the MDP only; the route layer (`stepProbability`, `planStates` in plan.ts) had no referee, and a route it
  wrongly scores 0 simply never appears, so no browser test can see it. Random crafts on six real bases are played
  with `GameEmulator` while the route layer walks beside them: every move the emulator plays must score > 0 and walk
  to the same mods, every move it refuses must score 0 for every outcome. Its first run found four bugs: Light after
  an Exalt (the item-level flag dropped by `withAffix`), Light on a bone-placed ordinary mod, a bone on an item
  already holding a desecrated mod, and a Transmutation scored on a Magic or Rare item. A new route move or omen
  belongs in its `MOVES` list.

- Optimizer self-check: 100k MC runs of recommended plan match analytic success % / cost within tolerance.

- Cross-validate vs craftofexile.com/?game=poe2; log divergences in `docs/validation.md`.

- **Mutation-check a regression test**: revert the fix and confirm the test actually fails. A tab-switch test once passed against the wrong component because `EngineLab` never unmounts — only `ItemActions` does.

- React tests that assert on a mock in the same tick as a click are flaky by construction (green on a laptop, red in CI). Use `waitFor`, and keep the deliberate small delay in the test shims that makes the race deterministic.

- **`markovReplay.ts` checks the ABSTRACTION** (2026-09-21), which `policy-vs-mc` cannot: that one
  samples the solver's own edges, so it agrees with V by construction on anything the lattice gets
  wrong. The replay plays the policy on CONCRETE items — real mods at real tiers, the game's family
  exclusion — and classifies each item as a held one is (`classifyStart`). Where every pool mod is a
  target or a sibling (no junk to mis-model) it must match V within sampling error; that is how the
  sibling fix is tested. It declines, never guesses, on a Desecration, an Essence or an Omen of Light.

- **The solve audit plays the plan against an emulator written apart from the solver** (2026-11-24,
  `packages/optimizer/src/audit/`). The replay alone shares helpers with the solver, so a rule both read
  wrong agrees with itself; the emulator imports no engine helper and states each rule once. It is how
  the independent-offers gap and the Mark play-out bug were found (docs/validation.md, "Solve audit").
  Run `npm run audit:solve` after changing any odds in `markov*.ts`; a new move gets a branch in
  `GameEmulator.play`, or the audit refuses it as unknown.

- **`scripts/policy-vs-mc.mts` checks the SOLVE, not the pools.** It walks `markovFromItem`'s own
  policy graph, samples its edges and averages real spend; mean → V, so a persistent gap is a defect
  in value iteration, self-loop handling or policy extraction — none of which the hand-computed unit
  tests exercise at the scale of a real craft. **Read the SIGN COUNT across seeds, never the z from
  one.** The cost distribution is heavy-tailed, and for heavy tails the sample variance understates
  the true variance, so the SE comes out too small and |z| is inflated; a bias keeps its sign across
  independent seeds and noise does not. As of 2026-09-09 the heavy-tail explanation is CONFIRMED —
  SD/mean is about 1.0 on every item, the worst single run is 5-9x V, and every item flips sign
  across 6 seeds — so those z values were inflated. **One item stays open**: Pain Collar came out
  -1.33% over 6 seeds against -1.29% on an independent 50,000-run pass, same sign and magnitude,
  which this sample size (about +/-1.6% on the mean of means) cannot separate from zero. Suggestive,
  not evidence. docs/validation.md carries the two ways to settle it; do not record it as a pass
  before one of them is done.

- **Measure these solves interleaved, and take medians.** Single runs have a **~40% spread**: unchanged
  code has been timed at 103.8s and 145.6s for identical work. Two opposite conclusions about sweep
  ordering were drawn from single runs before the method was fixed — see docs/validation.md, which also
  records the ordering itself as a measured NEGATIVE result (most transitions are bricks, so information
  does not flow purely backward from the goal, and goal-first ordering buys nothing).

- **An MDP invariant test can pass by ACCIDENT of the policy's route.** `never finishes on an item holding two carved mods` (markovEssenceDesecrate.test.ts) iterates `r.nodes` — the states the POLICY visits — not the lattice. On 2026-09-02 a change that merely removed some free actions re-routed the policy and a two-carved goal state (`3:0:0:0:0:2`) appeared, having been in the lattice all along. So that test guards a path, not a state space. Before trusting it, or any `r.nodes` sweep, ask whether the property is enforced by `goalKeys` / the action space or merely unvisited. See TODO 12d.
