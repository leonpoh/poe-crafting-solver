# How the site fits together

A map of the whole system in plain words: what runs where, what talks to what, and where each piece
lives in the code. For **why** a piece is built the way it is, follow the links into
[engineering-notes.md](engineering-notes.md). For how a craft is actually worked out, see
[HOW-A-CRAFT-IS-PLANNED.md](HOW-A-CRAFT-IS-PLANNED.md).

## Contents

1. [The big picture](#the-big-picture)
2. [The two pages](#the-two-pages)
3. [The engine and the planners](#the-engine-and-the-planners)
4. [What happens when a player asks for a craft](#what-happens-when-a-player-asks-for-a-craft)
5. [The solve server](#the-solve-server)
6. [Where answers are kept (the caches)](#where-answers-are-kept-the-caches)
7. [Shared links and the craft library](#shared-links-and-the-craft-library)
8. [Game data and prices](#game-data-and-prices)
9. [The other tools on the site](#the-other-tools-on-the-site)
10. [Hosting and deploy](#hosting-and-deploy)
11. [Tests and checks](#tests-and-checks)
12. [Folder map](#folder-map)

## The big picture

```
 Player's browser                                        Our server (one AWS Lightsail box)
 ─────────────────                                       ───────────────────────────────────
 Simple page (the home page, src/simple/)                Caddy  (HTTPS, serves the built pages)
   │  asks "has anyone solved this step?" ───────────►     │
   │                                                      ▼
   │                                                    Solve server (server/solveServer.mjs)
   │  ◄─────────── a plan, if it has one ────────────     - keeps plans browsers send (unchecked)
   │  (checked here before it is shown)                    - runs no solver (since 2026-12-16)
   ▼                                                       - keeps shared links, the craft library,
 Solver in a Web Worker (packages/engine + optimizer)        players' price checks
   │  solves every step the server didn't have           Redis (who is checking what, in memory)
   │
   └─ sends the plan it found up for the next player ─►

 Daily/12-hourly: poe.ninja prices → data/patches/0.5.0/prices.json → site rebuilt
```

The key rule: **the server solves nothing.** Every craft is solved in the player's own browser. The
server keeps the plans browsers send it and hands them to the next player who asks the same thing, whose
browser checks each one before showing it. (The maintainer's calls: 2026-11-17, the 2-vCPU box is not for
solving; 2026-12-16, it checks no plan either, since its checkers ran the 4 GB box out of memory.)
Details: engineering-notes, "Deploy, monitoring and security".

## The two pages

| Page | URL | Code | What it is |
|---|---|---|---|
| **Simple page** | `/` (served from `simple.html`) | `src/simple/` | The site players use. Pick a base and mods (or paste an item), get the cheapest plan step by step. Also: the craft library, Atlas crafting (waystones guide and Precursor Tablet planner), price check. |
| **Full planner** (hidden) | none: `/planner` redirects to `/` since 2026-12-06, the maintainer's call; still built from `index.html` | `src/features/` | The original POE2_HTC "Engine Lab": four tabs (Plan from scratch, I have an item, Tablets, Streamer gear). More knobs, more numbers. |

Both pages use the same engine and the same Web Worker. The Caddy rewrite that makes the simple page the
home page is in `deploy/Caddyfile`.

Main simple-page files:

- `SimpleApp.tsx` — the page shell: picks the plan shapes to solve, runs them, assembles the answer.
- `orders.ts`, `fractureFirst.ts`, `restartStep.ts`, `carry.ts` — the plan shapes (see the planning doc).
- `Walkthrough.tsx`, `StepGraph.tsx`, `ItemCard.tsx`, `Why.tsx`, `words.ts` — showing the plan one step at a
  time, in plain words.
- `parallel.ts` — runs several steps side by side, each in its own worker.
- `serverCache.ts`, `memo.ts`, `solveDisk.ts` — the three caches (below).
- `share.ts`, `sharePlan.ts` — share links.
- `RecipeLibrary.tsx`, `recipes.ts`, `libraryBrowse.ts`, `libraryData.ts` — the craft library.
- `TipsView.tsx`, `tips.ts` (`data/simple/tips.json`) — the Crafting tips page (`#tips`).
- `AtlasView.tsx` — the Atlas crafting page (`#atlas`, `waystoneView.ts`): a switch between the waystones guide
  (`WaystonesView.tsx`, `waystones.ts`) and the Precursor Tablet planner (`TabletsView.tsx`, `TabletPlan.tsx`, loaded
  on first use; the same solve as the full planner's Tablets tab).
- `PriceCheck.tsx` — the price check card, for a craft that lands one item; `SellPicks.tsx` (`src/lib/sellPicks.ts`) for one that can land better.
- `ResultWorth.tsx` — picks between the two, under `LikelyResult.tsx` (what the plan lands as, `useFinishes.ts`).
- `useFracture.ts`, `fracture.ts` — the "Fracture here?" panel.

## The engine and the planners

Two packages, pure TypeScript, no network and no page code, so they run the same in the browser, the
server and the tests.

- **`packages/engine` — the game rules.** What mods a base can roll, their weights and tiers, item-level
  gates, how many prefixes and suffixes an item holds (`limitsOf`), family exclusion, and the exact odds
  of each orb, omen, essence and bone (`probability.ts`). Also reads pasted items (`parseItem.ts`,
  `resolveMods.ts`).
- **`packages/optimizer` — the planners.**
  - The **true-cost solver** (an MDP, `markov*.ts`): plays the craft optimally from every possible item
    state and gives the average cost including misses. This is what the simple page uses. Entry point
    `markovFromItem.ts`.
  - The **step-route planners** (`optimize.ts`, `fromItem.ts`, `alternatives.ts`): fixed sequences of orbs
    with their odds, used by the full planner.
  - **The solver in Rust** (`packages/optimizer-rs`, loaded by `rustKernel.ts`): the true-cost solver's
    equation solving, its move building (every move's outcomes, laid out per solve by `rustProgram.ts`) and its
    sweeps (every move's value, the policy's improvement, the plan's chain; `rustSolve.ts`), ported
    to Rust and run as WebAssembly in the player's browser, the same answers to the last bit. The Rust asks the
    TypeScript for the data-dependent numbers (weights, level shares). The TypeScript original stays beside it for
    comparison; `?solver=ts` in the address uses it.
  - **Pricing**: `cost.ts`. Every step is priced in one place (`stepCost`), and a currency with no price is
    unavailable, never free.
  - **The referees**: `audit/gameEmulator.ts` (an independent game emulator) and
    `audit/waystoneEmulator.ts` (see [Tests and checks](#tests-and-checks)).

The browser talks to the engine through `src/lib/engine.ts`. Every solve goes
`src/lib/solve.ts` (the request → result logic) → `src/lib/engine.worker.ts` (the worker) →
`src/lib/engineClient.ts` (the page side; Stop = end the worker and start a fresh one).

## What happens when a player asks for a craft

1. **The page decides which plan shapes to try** (prefixes first, suffixes first, fracture first; from a
   held item, the whole craft at once too). Each shape is one to three **steps**, and each step is one
   solve. (`orders.ts`, `SimpleApp.tsx`.)
2. **For each step, the page looks for an answer someone already worked out**, in this order: this tab's
   memory → this browser's disk → the solve server (`POST /api/solve/peek`, a look-up that never starts
   a solve). Every answer is keyed by the step's request plus a version of the prices, the game data and
   the solver (`SOLVE_VERSION`), so a price refresh or a new solver never serves an old answer.
3. **Any step with no answer is solved in the browser**, in Web Workers, several at once where the
   device has the cores and memory (`parallel.ts`). A heavy part (the second solve that weighs the
   Fracturing Orb and the Omen of Whittling) runs alone so the tab doesn't run out of memory. A phone or
   tablet runs one step at a time.
4. **The first plan is shown as soon as it is ready.** For a white-base craft split into two steps, a
   second round then checks whether step 2 is cheaper if it is allowed to start over
   (`restartStep.ts`); the page says "still checking" until it is done.
5. **Plans found here are sent up** (`POST /api/solve/seed`), so the next player gets them
   instantly, after their own browser's quick check.
6. **The plan is drawn one step at a time**, with every outcome of every step and what to do next.

## The solve server

`server/solveServer.mjs`, port 8787, behind Caddy. Node, no framework.

What it does:

- **Keeps plans, unchecked.** A browser sends the plan it found for a step, cut to its route, with how many
  states the craft has and a note for the recipe library (its finished states and what carrying it into a
  step 2 needs, `src/simple/planNote.ts`). Since 2026-12-16 the server checks none (`MAX_JOBS` 0): every plan is
  kept as sent, marked unchecked, and the next player's browser runs a quick check before showing it
  (`src/lib/checkAnswer.ts`, `markovCheckRoute.ts`). A plan that fails is dropped for everyone
  (`POST /api/solve/<key>/drop`).
- **After a price refresh** the next player's browser re-costs a kept plan at today's prices and shows it as
  "at most" that cost (`markovRecostRoute.ts`), then, for a craft under 150,000 states (`REPRICE_MAX_STATES`),
  RE-PRICES it in the background from its own moves (policy iteration from the plan, `repriceHere` in
  `serverCache.ts`) and sends the exact answer up, so the player after gets today's plan. A bigger craft keeps
  the "at most" re-cost: re-pricing a white Quarterstaff's step 2 from its plan was slower than solving it.
- **With `MAX_JOBS` set** the server runs plan checkers again (`server/solveJob.mjs`): it costs a sent plan with
  its own solver, keeps the exact answer it reaches, and re-prices proved plans itself. Off since 2026-12-16.
- **Serves answers** packed and gzipped (`src/lib/pack.ts`, `server/answers.mjs`), cut to the plan's own
  route (`routeOnly.ts`) so players download only what they need.
- **Keeps shared links** for good (`server/shares.mjs`).
- **Runs the craft library**: counts how often players open a white-base craft and prices the listed ones
  from the answers it holds at today's prices (since 2026-12-16 players' plans, on their browsers' word) (`server/craftIndex.mjs`, `server/recipePrices.mjs`).
- **Keeps the shared price list** from players' price checks (`server/sellPrices.mjs`).
- **Counts visits and unique visitors from creators' links**, per month, bots left out, nothing about the visitor kept
  (`server/creatorVisits.mjs`).

Its endpoints are listed at the top of `server/solveServer.mjs`.

## Where answers are kept (the caches)

| Where | What | How long | Code |
|---|---|---|---|
| This tab's memory | Steps solved in this tab | 1 hour | `src/simple/memo.ts` |
| This browser's disk (IndexedDB) | Every step this browser solved | Until the prices, data or solver change | `src/simple/solveDisk.ts` |
| Server, fast copy | Answers, gzipped files (unchecked: the next browser checks) | 12 hours (`SOLVE_TTL_MS`) | `server/answers.mjs` |
| Server, plan library | Every plan the server proved while it had checkers (to 2026-12-16) | For good; re-priced in the next browser when prices move | `server/library.mjs` (`SOLVE_LIBRARY`) |
| Server, players' plans | Every plan a browser sent (before 2026-12-16 only the big ones) | For good, up to 8 GB | `solveServer.mjs` `bigPlans` |
| Redis | Who is checking which craft, progress, failures | In memory only | — |

Answers are never kept in Redis: one big answer can be hundreds of MB, and Redis holds everything in
memory on a 4 GB machine.

**A new game patch empties the plan library, the answers and the craft-library counts** when the server
starts (`startOver`). Shared links are kept, and say they're from the old patch.

## Shared links and the craft library

- **Share links (`?s=...`).** A link saves the exact plan as it was shown, and opens it the same way
  forever (`POST /api/share`, `GET /api/share/<id>`). A link is untrusted input: it is decoded field by
  field and a bad one opens nothing rather than crashing (`WireIn`, `share.ts`). Plans go up gzipped.
- **Recipe library** (hand-picked crafts, `data/simple/recipes.json`): each grade's cost comes from a plan
  a browser worked out; the server prices it at today's prices where it holds every step at today's prices
  (`GET /api/recipes`). Opening one opens its saved plan. The library lists only those with a cost; the rest stay in the
  file for "Try an example", the Best items pages and the next run that works them out. Every grade is worked out ahead of time by
  `tools/recipes/presolve.mjs` (a real browser presses each grade on a copy of the site and saves the plan) and,
  when that copy is a local one, carried to the live site by `tools/recipes/publish.mjs` (the same
  `POST /api/share` a player's Share button sends).
- **Players' crafts**: a white-base craft joins the library once it is opened 2 or more times in 30 days,
  counting a player once a day, with no accounts and no author kept (`GET /api/library`,
  `POST /api/library/seen`). A listed craft shows only once the server can price every step.
- **Saved crafts** live in the player's own browser only.

Details: engineering-notes, "Deploy, monitoring and security" (the library bullets).

## Game data and prices

- **Game data**: `data/patches/0.5.0/` — `mods.json`, `base_items.json`, and friends. Built by
  `tools/refresh/` from RePoE and poe2db, cross-checked against Craft of Exile (`npm run update-data`).
  Data lives in JSON, never in code. See [data-layer.md](data-layer.md) and engineering-notes,
  "Data pipeline and what ships".
- **Weights the sources don't publish** are assumed and labelled on screen as estimates: desecrated mods
  (2,500 each, measured from bone offers in game), some rune pools, jewel mods. See
  [KNOWN-LIMITATIONS.md](KNOWN-LIMITATIONS.md).
- **Prices**: `data/patches/0.5.0/prices.json`, from poe.ninja only (`tools/refresh/prices.mjs`,
  `npm run update-prices`). Two things refresh it:
  - the live server rebuilds at 06:00 and 18:00 UTC from cron (`deploy/update.sh`), fetching fresh prices
    on each build;
  - a GitHub Actions bot (`refresh-prices.yml`) opens a daily pull request with the new sheet and merges
    it itself only when the market looks deep enough and the whole test suite passes.
- **Waystones** have their own data file (`data/waystones/waystones.json`) so a waystone change never
  throws away saved gear answers.

## The other tools on the site

- **Paste reader** (`packages/engine/src/parseItem.ts`, `resolveMods.ts`, `src/lib/pasteItem.ts`): reads an
  item copied from the game (Ctrl+C and Ctrl+Alt+C) or a mod list from a website, finds the base and each
  modifier's tier. Where the text can't settle something (two mods with the same wording, a hybrid line)
  it asks, or the simple page goes ahead on a stated assumption. A Corrupted or Sanctified item is flagged,
  since currency can no longer change it. Details: engineering-notes, "Reading real items".
- **Waystones guide** (`src/simple/WaystonesView.tsx`, `waystones.ts`): a fixed step-by-step guide per loot
  type, not a solver. Every guide is played through the waystone emulator. Details: engineering-notes,
  "Waystones".
- **Sell it? / price check** (`src/simple/PriceCheck.tsx`): under a solved craft, a link opens the trade search
  for the finished item (`sellSearch.ts`), and the player types the cheapest price they see. It is posted to
  `POST /api/profit/price`, which adds it to the shared price list (`server/sellPrices.mjs`: one price per player
  a day, confirmed when two agree within 25%). Every player sees the latest typed price and its age. The library's
  "Best profit first" sorts by those prices (`libraryProfit.ts`). The site itself never contacts the trade site.
- **Fill in the price** (`src/simple/FillPrice.tsx`, `extension/`): for a player with the price add-on, a button beside each
  trade link. A press hands the link's search to the add-on (`src/lib/priceHelper.ts`), which runs it from the player's
  browser; the average of the 5 cheapest listings (`src/lib/listingPrice.ts`) goes in the box, still theirs to change.
- **What a plan lands as** (`src/lib/finishes.ts`, `useFinishes.ts`, `LikelyResult.tsx`): once the search ends, a worker plays
  the plan's own moves out up to 4,000 times (no solve), so it works for a kept or shared plan too. The card draws a
  typical item and each mod's chance of each tier. "Sell it?" (`SellPicks.tsx`) prices one result, a tier picked for each mod,
  and says how many of those crafts are at least that good (`src/lib/sellPicks.ts`); under half, it is never called worth it. A floor, a
  plan too big to play (400,000 states) or a craft with nothing better to land keeps the single price.
- **Profit crafts** (`#profit-crafts`): since 2026-12-29 a pointer to the Discord's #profit-crafts (`ProfitOnDiscord.tsx`,
  `ShareProfit.tsx`, the invite in `community.ts`). The list it replaced is kept but not shown (the library page's
  profit view in `RecipeLibrary.tsx` + `ProfitList.tsx`):
  when a typed price beats the craft's cost, the page also saves the plan as a share and sends its id with the price;
  the server (`server/profitListings.mjs`) reads the plan back, checks it makes that craft from a white base of that
  kind, reads its cost (`fillCore.mjs` `planCost`) plus the base price the plan carries, and lists it only if the
  price is higher. `GET /api/profit` serves the list (`profitShared.ts`); each row has "Open the plan" and a box to
  type a newer trade price. Wiped at a new patch.
- **Crafting simulator** (`/simulator/`: `simulator/index.html`, `src/simulator/`): a page of its own where a player
  clicks orbs, essences, bones and omens on any base and sees what each click rolled, the odds of the next one (every
  mod, tier and weight), and what the clicks cost at the sheet's prices. The dice are the engine's
  (`packages/engine/src/emulate.ts`: every result of a move with its exact chance, built on the same functions the
  planners price with, and checked against the audit's game emulator), the prices the planners' keys (`cost.ts`).
  "Plan it from this item" hands the item to the planner as an advanced item copy; a share link (`?i=`,
  `simShare.ts`) decodes field by field against the game data.
- **Trade links** (`src/lib/tradeLink.ts`): build a trade-site search the player opens themselves.
- **Tablets** and **Streamer gear**: tabs of the full planner (`src/features/tablets/`,
  `src/lib/streamerGear.ts`, `tools/streamers/`).

## Hosting and deploy

- **Live**: https://poecraftingsolver.com on one AWS Lightsail server (4 GB), running Docker Compose with
  three containers: Caddy (HTTPS and the pages), the solve server, and Redis. Setup, costs and settings:
  [deploy/README.md](../deploy/README.md).
- **Deploying a change**: a merge to `main` deploys through GitHub Actions (`deploy.yml`, after CI
  passes). When Actions isn't running, run `~/poe2/deploy/update.sh` on the server by hand. The same
  script runs from cron twice a day for prices.
- **A jam**: `docker compose restart app` restarts the solve server.
- **Headers**: the page is cross-origin isolated (COOP/COEP in `deploy/Caddyfile` and `vercel.json`), which
  lets a big solve run its pieces side by side. The CSP is a response header, never a `<meta>` tag.
- **Errors** go to Sentry (`src/lib/sentry.ts`); the feedback inbox is separate and server-only
  (`api/feedback.ts`).

## Tests and checks

- `npm test` runs ~2,400 Vitest tests; `npm run test:e2e` runs Playwright in a real Chromium against the
  built site. The full chain is in [CLAUDE.md](../CLAUDE.md) ("Verify").
- **The game emulator** (`packages/optimizer/src/audit/gameEmulator.ts`) is the referee: an independent
  copy of the crafting rules that shares no code with the solver. Plans are played out on real items with
  it, and every move must be legal, every outcome must be one the solver gave a chance, and the average
  cost must match what the solver said (`solveAudit.test.ts`, `itemUsage.test.ts`,
  `planVsEmulator.test.ts`). The waystones guide has its own emulator.
- **Craft of Exile** cross-checks single-orb odds; every measurement and divergence is in
  [validation.md](validation.md).
- **Frozen prices**: a test that checks an exact cost reads a price sheet frozen on 2026-08-22, so the
  daily price refresh can't move it.
- See [test-checklist.md](test-checklist.md) for which test covers each crafting item.

## Folder map

| Folder | What's in it |
|---|---|
| `src/simple/` | The simple page (the home page) |
| `src/simulator/`, `simulator/index.html` | The crafting simulator page (`/simulator/`) |
| `src/features/` | The full planner's tabs |
| `src/lib/` | Shared browser code: engine facade, worker, solve requests, packing, paste reader, trade links, i18n |
| `packages/engine/` | Game rules and odds |
| `packages/optimizer/` | Planners, true-cost solver, pricing, game emulator |
| `packages/optimizer-rs/` | The true-cost solver's linear solves, move building and sweeps in Rust (built to WebAssembly by `npm run build:rust`) |
| `server/` | The solve server and its stores |
| `api/feedback.ts` | The feedback inbox function |
| `data/patches/0.5.0/` | Shipped game data and prices |
| `data/patches/0.5/` | Old frozen data, for the differential tests only |
| `data/waystones/`, `data/tablets/`, `data/trade/`, `data/streamers/`, `data/simple/`, `data/i18n/` | Data for the guides, tablets, trade ids, streamer gear, recipe library, translations |
| `tools/refresh/` | Data and price pipeline |
| `tools/recipes/`, `tools/streamers/` | Recipe library and streamer gear jobs |
| `scripts/` | Measuring harnesses (speed, emulator comparisons, Craft of Exile checks) |
| `deploy/` | Docker, Caddy, update and deploy scripts |
| `e2e/` | Playwright browser tests |
| `docs/` | Everything written down (start at [docs/README.md](README.md)) |
