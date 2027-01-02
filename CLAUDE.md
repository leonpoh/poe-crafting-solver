# POE2_HTC — Path of Exile 2 crafting planner

A React web app (poe2htc.com). A player picks an item base and the modifiers they want; the app prices
the cheapest way to craft it — step routes with their odds, and the true expected cost of playing the
craft optimally (an MDP). It also plans from an item the player already holds, reads streamers' gear and
prices Precursor Tablets. Everything runs in the browser on a pure-TypeScript engine; the only server
code is one function, `api/feedback.ts`.

> **This file is the canonical project instructions**, version-controlled here; `../CLAUDE.md` is a stub
> pointing at it. It holds the rules, one line each. **The reasons — the bug, the measurement, the design
> that was built and reverted — are in `docs/engineering-notes.md`, by area. Read that area's section
> before changing code in it** (the table at the end says which).

## Layout

- `src/` — React 19 + Vite + Tailwind. One view, `EngineLab` (`src/features/engine/`), with four tabs:
  **Plan from scratch** (from a white base), **I have an item**, **Tablets** (`src/features/tablets/`) and
  **Streamer gear** (beta). `src/lib/engine.ts` is the browser facade over the engine. `EngineLab` is the
  shell and holds the Plan tab's state through `useLabCraft` (it never unmounts, so the Lab keeps its
  result across tab switches); the Item tab is `ItemActions` + `useItemCraft`. Every tab loads the engine
  with `useEngine` and runs solves with `useSolveRunner`; both gear tabs draw a true cost in `TrueCostCard`,
  which also hosts what a craft can cost (`CostSpread.tsx`, "Play it out"), the Plan tab's Craft to sell
  and Craft along (`CraftAlong.tsx`: the solved plan read one move at a time). The profit tools — verdict,
  run plan, breakdown, risk chart, price box — live in `src/features/profit/`, shared with the Tablets tab.
- `design.html` + `src/design/` — the design reference: every look on the site drawn by its own components and
  stylesheets. **Every mockup starts from it** (`docs/DESIGN-REFERENCE.md`); a new component gets a section there.
- **One design file holds the whole site** (the maintainer's rule, 2027-01-01; link in `docs/DESIGN-REFERENCE.md`): every design change goes
  in it, inside the full page, never in a file of its own, and whoever ships a change to the look updates it once the site has it.
- `packages/engine` — the game rules: pools, weights, probabilities, item state. Pure TS, no I/O, no DOM.
- `packages/optimizer-rs` — the MDP's linear solves, move building and sweeps in Rust, built to WebAssembly (`npm run build:rust`,
  the module committed in `rustKernelWasm.ts`, its threaded build in `rustKernelMtWasm.ts`); `linearKernel.ts` picks it or the
  TypeScript original (`?solver=ts|rust`), and the moves and sweeps follow (`rustMovesOn`, rustSpace.ts; `rustSolveOn`,
  rustSolve.ts). The improvement passes run on helper threads where the page is cross-origin isolated (rustThreads.ts).
- `packages/optimizer` — the planners. Step routes: `optimize.ts` (from white), `fromItem.ts`,
  `alternatives.ts`. True expected cost: `markovFromItem.ts` and the other `markov*.ts`. Pricing: `cost.ts`.
- **Every solve runs in a Web Worker**: `src/lib/solve.ts` (pure request → result; test here) →
  `engine.worker.ts` (thin adapter) → `engineClient.ts` (cancel = terminate + respawn). The main thread
  keeps its own copy of the data for the mod lists it filters as you type — keep that duplication.
- `data/patches/0.5.0/` — the shipped game data (RePoE + poe2db, cross-checked exact against Craft of
  Exile) and `prices.json` (poe.ninja, refreshed daily by a bot). `data/patches/0.5/` is the frozen
  Java-era anchor for the differential tests and nothing else. `data/waystones/` — the Waystones tab's
  modifiers, a file of its own so it never moves the gear data's version. `data/tablets/` — tablet weights, the
  curated watch list, tablet trade ids. `data/trade/` — gear trade ids. `data/streamers/` — streamer gear.
- `tools/refresh/` — the data pipeline (`run.sh` → `refresh.mjs` → `apply_*.mjs`; `prices.mjs`).
  `tools/streamers/` — the streamer gear job. `scripts/` — measurement harnesses (`coe-*`, `policy-vs-mc`).
- Profit crafts: the simple page's "Sell it?" card (`src/simple/PriceCheck.tsx`) takes the trade price a player
  types; the shared price list is `server/sellPrices.mjs`. A craft priced above its cost gets "Share it in #profit-crafts"
  (`ShareProfit.tsx`); every Profit crafts link opens the Discord (2026-12-29), and the list the server keeps (`server/profitListings.mjs`) is not shown.
- What a craft costs (`PartCosts.tsx`, `partCosts.ts`): a line per part in the cost card, and each part's own priced list, which **adds up to the
  part's cost**: a new thing a craft pays for goes in a part's list or in a line of `costRows`, never in a sentence beside them.
- "Start from a bought base?" (`src/simple/FindBases.tsx`): prices typed for bases that hold a wanted mod (not fractured), compared with the plan
  from a white one: `boughtBases.ts` (what can be bought, searches), `boughtPlans.ts` (the plans), `compareBases.ts` (the solves).
- "Sockets on the base" (`src/simple/SocketChoice.tsx`, `src/lib/sockets.ts`, limits in `data/trade/sockets.json`): a new trade search of a craft passes
  the page's `sockets` as `minSockets` (`flows.sockets.test.tsx` reads every link).
- "An item with mods" (`src/simple/StartPicker.tsx`, `startPick.ts`): the starting item's mods picked instead of pasted. A pick is written as the game's own copy and
  read like a paste, never a second path; its price ("This item costs") is added beside the solve, in `costRows`.
- "Which base should you start with?" (`src/simple/StartChoice.tsx`): in place of it and of the cost card's "Or skip the start" on a craft that weighs the
  Fracturing Orb: every start (white, Magic, Rare, fractured), its worth (`baseWorth.ts`) and its whole cost; picking one puts its solved plan on the page.
  No new plan fractures from a white base (`OrbOptions.orb`, 2027-01-01); saved ones still open.
- Step 0's three ways (`StepZeroWays.tsx`, `stepZeroWays.ts`): on a fracture-first plan its item is rolled, bought to fracture, or bought fractured;
  a bought way keeps the later steps as solved, so its total is "at most" (`StageSpec.atMost`), and the bases card opens from there.
- Buying a half-made item (`BuyInstead.tsx`, `buyInstead.ts`, `buyTries.ts`): "Buy this item instead" on every step card worth it, the two biggest
  savings in the cost card; a miss that ruins the item is counted as buying another.
- `extension/` — the price add-on (Chrome, Firefox; back 2026-12-26): `FillPrice.tsx` beside each trade link asks it, through
  `src/lib/priceHelper.ts`, to run that link's own search (`searchOfUrl`) on a press, never by itself. `npm run package-extension` zips it.
- `src/lib/finishes.ts` — what a solved plan really lands as (played out in a worker, `useFinishes.ts`), drawn by `LikelyResult.tsx`; a craft
  that can land better than asked is priced as one of its results, the player's pick of tiers (`SellPicks.tsx`, `sellPicks.ts`), any other at one (`PriceCheck.tsx`).
- `src/lib/qualityPlan.ts` — the item's quality: raised once, last, on the finished item (never before the mods: 2027-01-02), added to a finished plan's
  cost (never to a request's `baseCost`, which keys every answer). `FinishCard` (`QualityCards.tsx`) draws it; `finishItems.ts` prices the library the same way.
- `overlay-app/` — the in-game overlay (Windows, Electron): a thin always-on-top shell that loads a plan's link with
  `?overlay=1` and hands the page each item the game copies; `src/overlay/` matches the item to its step card.
  The installer is served from our server (`deploy/publish-overlay.sh`); the Tools page (`ToolsView.tsx`) offers both add-ons.
- `src/simulator/` + `simulator/index.html` — the crafting simulator (`/simulator/`, a Vite entry of its own): clicks rolled by
  `packages/engine/src/emulate.ts` (every result of a move with its exact chance, from the planners' own odds functions),
  priced through `cost.ts`'s keys. A new move goes there with a test against its odds function and the audit's `GameEmulator`.
- `src/simple/lockedWanted.ts` — a pasted item's fractured mods join the wanted ones when it is pasted (nothing removes them; unasked, the plan could set the
  item aside), and the form warns where one is missing. Never added to a kept or shared craft by itself.
- `src/simple/avoidMods.ts` — "Anything except mods I don't want": the crossed-out list (`avoidList.ts`) turned into one slot group per
  side, drawn by `AvoidMods.tsx`. `src/lib/okayMods.ts` solves it: the okay mods averaged into equal stand-ins, so the solver counts them.
  **Whatever reads a solved plan again goes through `averaged`** (check, finishes, overlay), and its cost is an estimate ("about").
- `src/guides/` — the crafting guide pages (`/guides/`): written to `public/guides/` by `WRITE_GUIDES=1 npx vitest run
  src/guides`; a plain run fails while a page is stale. Never edit `public/guides/*/index.html` by hand.
- `src/best/` — the Best items pages (`/best-items/`): each item is a library recipe (`data/best/items.json` names them),
  costed by `tools/recipes/presolve.mjs` like any recipe; written to `public/best-items/` by `WRITE_BEST=1 npx vitest run
  src/best` (re-run it after filling a recipe's costs, or the plain run fails). Each version's steps and figures are read from its
  saved plan into `data/best/plans.json` by `npx jiti scripts/best-plans.mts` (the plain run fails while one is missing). Never edit those pages by hand.
- `src/modChances/` — the mod weights pages (`/mods/`, in the site's menu, one per item kind; the menu on them is `SiteNav`, `away`, its rules copied into `mods.css`): written to `public/mods/` by `WRITE_MODS=1 npx vitest
  run src/modChances` (re-run after a game data refresh; a plain run fails while a page is stale). The page script
  `public/mods/mods.js` re-works chances at any item level from the printed tier weights; the test checks that sum against the engine.
- `src/craftingChanges/` — what changed for crafting (`/crafting-changes/`, one page per patch from 1.0): the item lists and table
  are read from `data/patches/frozen-0.5.5` vs the shipped data (`diff.ts`); written by `WRITE_CHANGES=1 npx vitest run
  src/craftingChanges`, stale after a game data refresh until re-run. Never edit `public/crafting-changes/**/index.html` by hand.
- `docs/` — index in `docs/README.md`. Plain-language overviews: `HOW-IT-FITS-TOGETHER.md` (the system),
  `HOW-A-CRAFT-IS-PLANNED.md` (the planning logic), `KNOWN-LIMITATIONS.md`, `PRODUCT-RULES.md` (the
  maintainer's standing decisions). For players: `USER_GUIDE.md`, `CHANGELOG.md`, `WHATS-NEW.md`. For contributors:
  `engineering-notes.md` (why), `validation.md` (every measurement and divergence), `copy-audit.md`
  (every claim the UI makes and what enforces it), `DEVELOPMENT.md`. Backlog: `TODO.md`.

## Commands

- `npm run dev` · `npm run build` (the static site, into `dist/`) · `npm run preview`
- `npm run update-data` (game data, via `tools/refresh/run.sh`) · `npm run update-prices` (poe.ninja) ·
  `npm run update-streamers`
- `npm run test:engine` / `npm run test:optimizer` — scoped test runs.
- `npm run build:rust` — rebuild the Rust kernel after any change under `packages/optimizer-rs` (needs
  `rustup target add wasm32-unknown-unknown`, and for the threaded build a nightly toolchain with `rust-src`:
  `rustup toolchain install nightly --component rust-src --target wasm32-unknown-unknown`); a test fails while either
  committed module is stale.

## Verify — every step, by exit code

```bash
npm run lint && npm run type-check && npm run type-check:engine && npm run type-check:optimizer \
  && npm test -- --run && npm run build && npm run test:e2e
```

- **Judge each step by its exit code.** Never pipe a step through `| tail` or `| head` inside a chain —
  the pipe returns the last command's status, and a lint failure reached CI that way. Gate a commit on
  the chain with `&&`. Report a failure with its output.
- **Three type-checks, not one**: the package tsconfigs enable `exactOptionalPropertyTypes`; the root
  one does not.
- **Never clear lint with a blanket `--fix`** — it once deleted parameter defaults `markovSymmetry.ts`
  depends on. Use a targeted `eslint-disable-next-line` with its reason.
- `test:e2e` is the only run in a real browser (Playwright/Chromium against `dist/`; run
  `npx playwright install chromium` once). If it was skipped, say so.
- Some solve tests take minutes on a loaded machine (their timeouts are 300 s): a timeout there is load
  until a re-run says otherwise.
- Visual checks happen in the maintainer's browser (the beta preview sits behind Vercel's login): say
  what changed on screen instead of claiming a visual pass.

## Branches and shipping

- **Work lands on `beta`; production is `main`.** Commit, push `beta`, check CI. **`main` moves only when
  the maintainer says so** — then fast-forward it to `beta`. Vercel builds every branch, so `beta` has its
  own preview.
- **Never force-push.** Two bots merge straight to `main` — prices daily (`refresh-prices.yml`), streamer
  gear on Mondays (`refresh-streamers.yml`) — so `main` is often ahead of `beta`: merge `main` into `beta`,
  then push. A direct push to `main` prints `remote: Bypassed rule
  violations` — expected.
- **The source players can read is a copy** (`leonpoh/poe-crafting-solver`, the footer's "Source code" link). A scheduled task brings it up to date
  twice a day, just after the site's own updates (`scripts/publish-source.sh`; the maintainer, 2026-12-31): don't run it after a merge.
- Check CI through the public API: `https://api.github.com/repos/Dboire9/POE2_HTC/commits/<sha>/check-runs`
  (and `…/status` for Vercel). Unauthenticated calls are limited to 60 an hour — poll 45 s or more apart.
- `git add -A` sweeps in everything on disk: read `git diff --cached` before committing.
- A commit message says what changed for the player. Releases: tag `vX.Y.Z` on `main`;
  `build-release.yml` publishes the release page from `docs/CHANGELOG.md`.
- Branches `C` (abandoned C/WASM engine) and `static` hold history found nowhere else — never delete
  either without asking.

## Writing: UI copy, docs, comments, commit messages

- **Never state a game rule you haven't traced to the code or data that enforces it — and never call
  something a planner limit without tracing that either.** If you can't settle it, say it neutrally.
  Both have shipped: a legal filler → annul → desecrate route called impossible, and a real game rule
  presented as a planner limit. Every such claim has a row in `docs/copy-audit.md`; add one with yours.
- **A route says "aims for X", never "add X"** — the player chooses the orb, never the outcome (and
  "most likely lands X" is false whenever the route follows a step's less likely outcome).
- **A number the app can't know exactly says so on screen**: an assumed weight, an inferred price, a
  bound instead of an exact cost. Silence reads as a claim of exactness.
- **No personal names in anything committed** — docs, comments, data files, UI copy, commit messages. A
  decision is "the maintainer's call", a report is "a player's", or give just the date. Data a
  third party shared is credited by name where it is shown (Morce Faster's tablet odds; Exiled Exchange 2's
  trade ids; poe.ninja, RePoE, poe2db, Craft of Exile).
- Dates are absolute (`2026-09-24`), never "yesterday" or "last week".

## Code rules

- **Data lives in JSON, never in source.** A wrong probability is fixed in the data or its generator
  (`tools/refresh/`), never in engine logic. A number that is a judgement rather than data (an assumed
  weight) sits in its generator with its source written beside it, and the app discloses it.
  `weights_overrides.json` is an empty stub nothing reads.
- **PoE2 semantics only**: no scouring, no alteration spam. Chaos removes one modifier and adds one.
  Family exclusion and item-level gates apply everywhere; fractured modifiers are never removed.
- **Analytic first**: exact weight-pool math; Monte Carlo only to validate.
- **The Rust port matches the TypeScript to the last bit**: same operations, same order, no hand-written SIMD or fused
  multiply-add (the compiler's own `simd128`, `.cargo/config.toml`, keeps the bits), `Math.hypot` and `**` imported from
  the host. (The maintainer allows, 2026-12-15, a Rust change that keeps every plan and every cost, per currency too,
  within 1e-6 relative; nothing has needed it yet.) The threaded passes (rustThreads.ts) split states, never a sum. A
  change to one is made to both and A/B-checked (`rustKernel.test.ts`, `rustSpaceShadow.test.ts`, `rustSolve.test.ts`,
  `rustThreads.test.ts`, `RUST_SHADOW=1`, the speed bench's `KERNEL=ts|rust`, `RUST_MOVES=0|1`, `RUST_SOLVE=0|1` and `RUST_THREADS=n`). A new move goes in `actionsOf` AND `buildProgram` (rustProgram.ts) and the Rust;
  a change to how `solveBuilt` values a move (`valueRow`, `keepWeights`, `exactKeep`, the Lock rows, `bestTwo`) goes in solve.rs (`exactKeep`: keeps.rs) too.
- Strict TypeScript, no `any` in `packages/`. Probabilities are f64 in [0,1], formatted at the UI edge.
  Costs are exalt-equivalents, formatted only by `src/lib/currency.ts` (`pickUnit`: one unit per view).
- **A step has one price.** Every planner prices through `stepCost` / `currencyKey` /
  `cheapestEssenceLevel` (`cost.ts`). Pricing a step two ways is how the D8 desecration bug survived.
- **A missing price means UNAVAILABLE.** `stepCost` still reads it as 0, so every planner offers a step
  only through `stepIsPriced` / `stepAvailable` (`cost.ts`); a new step kind goes through them too. Show an
  unpriced currency with no price, never "0 ex". A fixture that wants a free orb prices it at `0`.
- **Read `bound`, never infer it from `converged`.** A from-item solve truncates upward (≥), a from-white
  one downward (≤); `formatBoundedCost` is the only renderer. Tables are drawn only when
  `bound === 'exact'`; the simple page's step cards also for a whole plan at a ceiling (`followable`, `recosted`).
- **A trade search is checked by `tradeSearches.test.ts`** on a stand-in for the trade site (`src/test/tradeSite.ts`): a new kind of search or filter goes in
  both, and `TRADE_SCAN=1` runs the whole scan. How the real site reads a filter heads `tradeLink.ts`.
- **Ask the engine, not a constant**: capacity `limitsOf(base)` (never 3/3/1), the essence count
  `isEssenceMod`, exclusion `familiesOf`, a base's prices `pricesForBase`.
- **A share link (`?s=`) is untrusted input.** It decodes through `WireIn`, one `clamp*` per field; a bad
  link decodes to `null` and never throws.
- **The site redeploys daily** (the price refresh renames every hashed asset), so an open tab goes stale:
  a new lazy fetch or chunk routes its failure through `failureOf` / `servesNewerBuild`.
- **A step the simple page solves is kept through `remember` / `lookUp`** (`serverCache.ts`: tab, then this
  browser's disk, `solveDisk.ts`): a new solve path goes through them, and `SOLVE_VERSION` keys every answer.
- **An answer or plan crosses to and from the solve server packed (`src/lib/pack.ts`), never as one JSON
  string**: a big step 2 is past a JavaScript string's ~512 MB. The server keeps answers as gzipped files
  (`server/answers.mjs`), never in Redis, and hands players the route-only cut (`routeOnly.ts`).
- **Every plan the server keeps is unchecked since 2026-12-16 (`MAX_JOBS` 0, `UNCHECKED_MIN_STATES` 0), and never
  shown unchecked**: the receiving browser runs the quick check (`src/lib/checkAnswer.ts`, `markovCheckRoute.ts`:
  the plan's own moves, prices, odds and sums, no search for a cheaper plan) and shows only what it rebuilds;
  a plan the check finds wrong is dropped (`POST /api/solve/<key>/drop`), one it could not finish (`inconclusive`:
  out of time, a crashed or stale checker) is not; either way the step is solved there. After a price refresh the
  browser re-costs a kept plan ("at most") and re-prices it from its moves (`repriceHere`, under `REPRICE_MAX_STATES`).
- **A plan is kept with the prices it was solved at, which its page says (`VITE_PRICE_SHEET`), and looked for by `planKeys` (`server/keptPlan.mjs`)**: never stamp
  the server's own on it, and never key a kept plan by an exalt amount, which moves at every refresh. A kept plan at other prices is costed again, never dropped.
- **Nothing that outlives a build may point into its scope**: a Rust space's host (read through a WeakRef, so kept until
  the whole solve returns), a result's getter, a cache. A retry runs after the attempt it replaces has returned
  (`solveOnce` → `UNTRACKED`). Measure with `scripts/leak-scan.mts` and a heap snapshot, not by guessing.
- **A solve's moves live in the Rust module's memory, and nothing collects them** (`moveMemory.ts`): whoever reads a `MoveStore` after its
  solve returned calls `keep` first and `release` when done, on every way out. Never hold a view of it across a call into the module.
- **A saved plan is read and written piece by piece (`src/lib/planStream.ts`), never as one string**, on the page and the server, where
  only `withPlan` reads one (one at a time): a Best items plan is ~310 MB of JSON and took the server down (2026-12-30).
- **What starts by itself stays small**: a background solve stops at `onBig`, workers go through `parallelSolvers` / `atMost`,
  and a phone (`onPhone`) runs one at a time.
- **An idle worker never collects its garbage** (V8 collects a thread's when it asks for more): one told to rest lets go of
  what it holds, then calls `collectSoon` (`collectNow.ts`), or a big solve runs beside ~350 MB a lane of nothing.
- **A big plan's graph crosses from the solver thread packed** (`src/lib/leanPlan.ts`) and its `nodes`/`edges` are getters
  that unpack it: copy a plan's `markov` with `withFields` / `withGraph`, never a spread or a rest destructure, which
  read the graph and keep it unpacked for as long as the copy lives (~200 MB each on a held amulet's step 2).
- **Solvers report progress only when the displayed value changes** — a `postMessage` per sweep once
  turned a 24 s solve into a ten-minute wait.
- **Reset where the user acts, not in an effect**: `changeBase` on the picker, never
  `useOnChange(baseId)` — imports and share links move the base too, and were wiped by it.
- **The fonts are the site's own** (`public/fonts/fonts.css`, linked by every page): never Google Fonts again — its
  stylesheet held a phone's first draw back ~0.7 s. A new language gets an `hreflang` line in simple.html and the sitemap.
- **A modifier search goes through `searchTexts` (`looseMatch.ts`), a paste through `readAgainst`**: both know players' words
  (`MEANS`). A word players use that finds nothing (the owner's page lists them) is added there, with a test.
- **Lines a two-line modifier may share are read together** (`packages/engine/src/sharedLines.ts`), never as neighbours: a plain copy keeps the
  game's own line order and adds equal stats up. A reading fault gets an item in `pasteScan.test.ts`.
- **Text off the trade site is marked as the game would mark it before it is read** (`src/simple/listing.ts`): runes' and the base's own lines
  first, then the site's "P1" / "S2" labels. Never read a listing's line as a modifier without going through it.
- **A fix to what the page can read or find changes `FIXED`** (`server/failedText.mjs` and `src/simple/failedText.ts`): the
  owner's lists of failed searches and lines then start empty, so what they show is new.
- **No raw control character in a source file** (a NUL makes git and grep read the file as binary): write it as an
  escape, `\u0000`; `sourceText.test.ts` checks every tracked text file.
- Price boxes are `type="text"` read by `parsePrice` (Chrome's number box turns "0,5" into 5). Every
  `localStorage` read and write sits in try/catch.
- An `aria-label` replaces the visible label, so it must contain the visible words.
- `vercel.json` takes no comments (its schema rejects unknown keys). The CSP is a response header there,
  never a `<meta>` tag.
- **Prices come from poe.ninja**, never poe2db. **The site never asks the trade site anything**: `tradeUrl` builds a
  search the player opens, and neither the page nor the server fetches pathofexile.com (GGG ToS §7(c)/(f)). Only the
  player's own add-on (`extension/`) searches, one search per press of "Fill in the price"; a sell price is saved only by Save.
- **Errors go to our own server** (`noteError`, `src/lib/siteErrors.ts` → `server/siteErrors.mjs` → `/stats`), not to Sentry, which the site does
  not use (2026-12-24).
- **Secrets**: the app's Sentry DSN (`VITE_SENTRY_DSN`) is public by design. The feedback inbox's
  (`FEEDBACK_SENTRY_DSN`) is server-only — never `VITE_`, never in the repo or `.env`.
- **Keep files under ~1,000 lines.** `markovFromItem.ts` (~1,700) is already past it: new solver code goes
  in a module of its own and only its wiring goes there. A new panel on the gear tabs goes in
  `TrueCostCard` or its own component, never back into the tab shells.

## Tests

- **Mutation-check every regression test**: undo the fix and watch it fail. Several tests here passed
  against the bug they were written for, with a plausible reason attached.
- **An exact-cost assertion reads `loadFrozenPrices()`**, never the shipped sheet, which changes daily.
  Everything else reads what ships — the price bot runs the whole suite as its guard.
- **Code the browser runs is tested on `loadShippedPatch`** — the shipped mods file has no `tiers[].stats`.
- **A test whose answer is a recording, a measured anchor or an item copied on an older patch reads `FROZEN_PATCH_DIR`**
  (the last 0.5.5 data); everything else reads what ships. Never refresh the frozen copy.
- **Never regenerate a golden fixture to turn a test green** (`__fixtures__/*-java.json`,
  `pre-throwaway-frontiers.json`, `pre-sibling-markov.json`) — only for a change meant to move those
  crafts, and say so.
- A synthetic fixture prices every currency the policy might reach (missing = free).
- React: `waitFor` after a click; never assert on a mock in the same tick.
- **A step card's result is facts (`did`, `after`: `src/simple/cardFacts.ts`) and its sentence is made from them**: never read a sentence back to
  learn what a result did or where it leads. `src/test/cardRules.ts` checks every card of a plan without a page; a new rule goes there.
- **Which mods a move landed and took off is said in one place, by which mod each one is** (`PolicyMod.id`, `src/lib/itemMoves.ts`; the lines of a card
  by `MiniLine.id`, `lineChanges.ts`), never by comparing words; a finish by the plan's own list of its real items (`EnginePolicyEdge.ends`).
- **`oldWays.test.ts` fails on a new spot that tells mods apart by words, works out a card outside `planView`, reads a part's end outside `handOver` or joins
  a sentence by hand**: move it over; `oldWaysAllowed.ts` is only for words that are all there is to go by. A line's name is `nameOf(l)`, two mods' `alike`.
- **A sentence with a part in it is built by `phrase('… {mod} …', { mod })` or `inRow`** (`gameText.ts`), never by joining text: the other languages then
  say its parts where they stand. Its English goes in every `data/i18n/phrases/*.json`; `leftEnglish` (`src/test/leftEnglish.ts`) fails on a word left in English.
- **What one part of a craft hands the next is read in `src/simple/handOver.ts` alone** (`handOver`: every way it ends; `landsForNext`), and a plan
  whose parts do not follow each other is not offered while another does (`partsFit`, which throws in a test).
- **Every place that shows a plan asks `planView` (`src/simple/planView.ts`) for a card** (the cards, the recipe, the map, the overlay's strip, the
  tests): never work out again there which card an item is, what a result does, or what the heading says (`cardHead.ts`).
- **What a step card says is worked out in `src/simple/cardResults.ts` and only drawn in `LevelLadder.tsx`**; `cardResults.test.ts` follows every
  link of real plans with no page (`src/test/readCards.ts`). New workings go there, never back into the component.
- **Every link on a step card is followed by `SimpleApp.everyLink.test.tsx`** on real solves, and the card it opens must
  hold the item the result draws: a new kind of link goes through `walk` there (three link bugs shipped before it, 2026-12-17).
- An MDP test that walks `r.nodes` guards the policy's path, not the state space.
- Timing: interleave the runs and take medians — single runs spread ~40%. Monte Carlo against V: read
  the sign across seeds, never the z of one.
- `e2e/` asserts that a cost appears, never its value.
- **A page flow is a code test** (`src/test/simplePage.tsx`: the page in jsdom, its solves in-process), and goes in
  `e2e/` only when it needs a browser: layout or CSS, the CSP, real Workers or WebAssembly, the server, the extension,
  watching the page while a solve runs, or a craft too slow on one thread.
- A test that starves the MDP's sweep budget on purpose passes `exactPhaseA: false`: after `SWEEPS_BEFORE_EXACT`
  (2,000) phase A is solved exactly, loop by loop, at any size, and uses none.

## Decided — don't re-propose or rebuild

Each was built or weighed, measured and turned down; the notes say why.

- Splitting `mods.json` into solver and display files (TODO 13): the worker reads both halves, and two
  files are bigger on the wire.
- A load-time `weights_overrides.json`: never built; nothing reads the stub.
- Any other currency excluded by default. (The Fracturing Orb with the Forgemarks, and the Omen of Whittling, ARE
  options off for a new craft since 2026-12-16, the maintainer's call: `src/simple/orbOptions.ts`.)
- A Chaos strength axis in the MDP on its own: slower, and no answer moved. Greater and Perfect Chaos are MDP
  moves only WITH the Omen of Whittling (since 2026-11-18, gated: `markovWhittle.ts`, `markovGate.ts`). (The
  Omen of Greater Exaltation and Alchemy ARE MDP moves since 2026-11-18, the maintainer's call.)
- `heuristicSeed` on by default (1.7x slower on big crafts), or a looser VI tolerance (answers move).
- Converging big routes in `routeFrom` (TODO 22): nothing drawn changes. A worker "session" for routes:
  a cancel terminates it.
- Re-sorting a table while a price is typed into it.
- Charms as craftable bases: their caps are untraced. (Jewels were added 2026-11-15 and all eight, Time-Lost included, 2026-11-16, the maintainer's call:
  `tools/refresh/apply_jewels.mjs`, a 2 + 2 cap traced indirectly, weights assumed and disclosed.)
- A desktop (Electron) build: Chromium blocks module Workers from `file://`.
- Features Exiled Exchange 2 already covers (e.g. "paste a tablet: sell or bin?").
- An Annulment Orb in a tablet plan, or a tablet finished Magic: tablets always run with four modifiers.
- BotID Deep Analysis: it needs a CSP change first.
- A waystone solver that picks modifiers: players roll waystones for the loot kind, so the tab is a fixed guide (2026-12-02).
- Whittling tracking more than ONE level line (`WHITTLE_LINES`): 5x slower for a cost up to ~11% lower, the maintainer chose one (2026-12-20).
- A stash search text ("Find it in your stash"): removed 2026-12-05, the maintainer's call; its syntax was never confirmed in game.

## Where the reasons are — `docs/engineering-notes.md`

| Before touching… | read the section |
|---|---|
| omens, orb strengths, Whittling, Greater Exaltation (`probability.ts`) | Game mechanics: orbs and omens |
| Desecration, bones, boss omens, the carved flag | Game mechanics: desecration and bones |
| Essences, Perfect Essences, throwaway steps | Game mechanics: essences |
| item limits, crafted modifiers, runes | Game mechanics: what an item can hold |
| `tools/refresh/`, `shipMods.ts`, `vite.config.ts`, tablet data, display units | Data pipeline and what ships |
| pastes, profiles, `resolveMods`, the Streamer gear tab | Reading real items |
| `markov*.ts` — the model, its speed, how results are read; `packages/optimizer-rs`, `linearKernel.ts` | The MDP solver |
| `optimize.ts`, `fromItem.ts`, `alternatives.ts`, `leverDp.ts` | The step planners |
| `prices.json`, `prices.mjs`, `cost.ts`, the price bot | Prices |
| `src/` panels, Search effort, trade links, `extension/`, `FillPrice.tsx`, Price check, Profit crafts, `overlay-app/`, `src/overlay/` | The app |
| `src/features/tablets/`, `src/lib/tablet*.ts` | Tablets |
| `src/simple/Waystones*`, `waystones.ts`, `apply_waystones.mjs` | Waystones |
| `vercel.json`, the CSP, Sentry, `api/feedback.ts`, the daily deploy, `e2e/` | Deploy, monitoring and security |
| `markovReplay.ts`, `scripts/policy-vs-mc.mts`, timings | Testing and measuring |

**Keeping this useful**: learn something the hard way → the rule goes here in one line, the story in the
notes under its area. When a rule stops being true, delete it — a stale rule is worse than none.
