# Test checklist: every crafting item and every page flow

Started 2026-12-01 at the maintainer's request: a test for every scenario and every crafting item, and a checklist to check it against. Each row names the test that covers it. A box is ticked when that test passes.

How to run each layer:

- Crafting items: `npm run test:items` (about nine minutes, so not in every `npm test`; `npm run audit:solve` runs them too).
- Step routes against the game: in every `npm test`.
- Page flows: in every `npm test` (`flows.*.test.tsx`); the browser-only ones with `npm run test:e2e` (after `npm run build`).

Three layers, because each catches what the others cannot:

- **Every crafting item** (`packages/optimizer/src/audit/itemUsage.test.ts`): one small craft on the shipped game data where the item is the cheapest way forward. The craft is solved by `markovFromItem`, the same solver the browser's worker runs, and its plan is played out with the game emulator (`audit/gameEmulator.ts`). It fails if the plan never uses the item, if the game would refuse any move the plan makes, or if the game reaches an outcome the solver gave no chance. Costs are never asserted, only that the item is used legally.
- **The step routes against the game** (`packages/optimizer/src/audit/planVsEmulator.test.ts`): random crafts on six bases, every move checked between the step-route layer and the emulator. A wrongly refused route never shows on screen, so no browser test can see it.
- **Every page flow** (`src/simple/flows.*.test.tsx` and `src/flows.fullApp.test.tsx` in jsdom; `e2e/scenarios.spec.ts`, `e2e/smoke.spec.ts` in Playwright and Chromium against the built site with its real security headers, for what only a browser can check). These check that things appear and respond, never a cost's value (prices move daily).

## 1. Every crafting item (real solve, played against the game)

| Done | Item | Craft it is tested on |
|---|---|---|
| [x] | Orb of Transmutation | white ring, one suffix |
| [x] | Greater Orb of Transmutation | white ring, a top-two-tier suffix |
| [x] | Perfect Orb of Transmutation | white ring, the best-tier suffix |
| [x] | Orb of Augmentation | magic ring holding its prefix, wanting a suffix |
| [x] | Greater Orb of Augmentation | magic ring, a top-two-tier suffix |
| [x] | Perfect Orb of Augmentation | magic ring, the best-tier suffix |
| [x] | Regal Orb | magic ring with two mods, wanting a third |
| [x] | Greater Regal Orb | magic ring, a top-three-tier third mod |
| [x] | Perfect Regal Orb | magic ring, a top-two-tier third mod |
| [x] | Exalted Orb | rare ring with two mods, wanting a third |
| [x] | Greater Exalted Orb | rare ring, a top-three-tier third mod |
| [x] | Perfect Exalted Orb | rare ring, a top-two-tier third mod |
| [x] | Orb of Alchemy | white ring, one suffix |
| [x] | Chaos Orb | full rare ring, swap a junk mod for the one wanted |
| [x] | Orb of Annulment | rare ring with a junk mod and one open suffix |
| [x] | Fracturing Orb | white bow, four best-tier attack mods |
| [x] | Omen of Sinistral Exaltation | rare ring wanting a prefix, its suffix side open |
| [x] | Omen of Dextral Exaltation | rare ring wanting a suffix, its prefix side open |
| [x] | Omen of Greater Exaltation | rare ring wanting two more mods |
| [x] | Omen of Sinistral Annulment | rare ring with a junk prefix |
| [x] | Omen of Dextral Annulment | rare ring with a junk suffix |
| [x] | Omen of Sinistral Erasure | full rare ring, a junk prefix to swap |
| [x] | Omen of Dextral Erasure | full rare ring, a junk suffix to swap |
| [x] | Omen of Whittling | rare ring, the one junk mod the lowest in level |
| [x] | Greater Chaos Orb (with Whittling) | full rare ring, a top-three-tier prefix wanted |
| [x] | Perfect Chaos Orb (with Whittling) | full rare ring, the best-tier prefix wanted |
| [x] | Preserved Jawbone | rare wand wanting a desecrated suffix |
| [x] | Ancient Jawbone | rare wand wanting a desecrated suffix |
| [x] | Gnawed Jawbone | level-60 rare wand wanting a third mod |
| [x] | Preserved Rib | rare boots wanting a desecrated suffix |
| [x] | Ancient Rib | rare boots wanting a desecrated suffix |
| [x] | Gnawed Rib | level-60 rare boots wanting a third mod |
| [x] | Preserved Collarbone | rare ring wanting a desecrated suffix |
| [x] | Ancient Collarbone | rare ring wanting a desecrated suffix |
| [x] | Gnawed Collarbone | level-60 rare ring wanting a third mod |
| [x] | Altered Collarbone | rare ring wanting an otherworldly suffix (its weight is assumed: `apply_altered.mjs`) |
| [x] | Preserved Cranium | rare ruby jewel wanting an abyssal suffix |
| [x] | Omen of the Blackblooded | rare wand wanting a Kurgal suffix |
| [x] | Omen of the Liege | rare wand wanting an Amanamu suffix |
| [x] | Omen of the Sovereign | rare wand wanting an Ulaman suffix |
| [x] | Omen of Sinistral Necromancy | rare boots wanting a desecrated prefix-side mod |
| [x] | Omen of Dextral Necromancy | rare ring wanting a desecrated suffix |
| [x] | Omen of Abyssal Echoes | rare ring wanting one desecrated suffix among many |
| [x] | Omen of Light | rare ring holding a desecrated junk mod |
| [x] | Essence (regular) | magic ring, the essence suffix wanted |
| [x] | Perfect Essence | rare ring, the perfect essence suffix wanted |
| [x] | Omen of Sinistral Crystallisation | rare ring, a perfect essence prefix eating a junk prefix |
| [x] | Omen of Dextral Crystallisation | rare ring, a perfect essence suffix eating a junk suffix |
| [x] | Essence of the Abyss (Mark of the Abyssal Lord) | rare wand, the Mark then a bone for a desecrated suffix |

### Items covered elsewhere, or not planned on purpose

| Done | Item | Where, or why not |
|---|---|---|
| [x] | Liquid emotions (a jewel's Perfect Essence) | `packages/optimizer/src/jewels.test.ts` solves with them. The game emulator plays them since 2026-12-29 (`audit/finishedItems.test.ts`), except Potent Liquid Contempt and Ferocity. |
| [x] | Runes in sockets | Not an orb: a rune changes what the base can hold. Unit: `packages/engine/src/runes.test.ts`. Browser: S08 ticks a rune and the craft still answers. |
| [x] | Special essences (Hysteria, Delirium, Horror, Insanity, Breach) | They are Perfect Essence modifiers in the data, played by the same move as the Perfect Essence row above. |
| [ ] | Vaal Orb, Divine Orb | Never planned: a Vaal Orb corrupts the item and a Divine Orb only rerolls values. |

## 2. The step routes against the game

| Done | What | Test |
|---|---|---|
| [x] | Wands: every move the game plays scores above 0, every move it refuses scores 0 | `planVsEmulator.test.ts` |
| [x] | Sceptres: every move the game plays scores above 0, every move it refuses scores 0 | `planVsEmulator.test.ts` |
| [x] | Bows: every move the game plays scores above 0, every move it refuses scores 0 | `planVsEmulator.test.ts` |
| [x] | Boots_dex_int: every move the game plays scores above 0, every move it refuses scores 0 | `planVsEmulator.test.ts` |
| [x] | Rings: every move the game plays scores above 0, every move it refuses scores 0 | `planVsEmulator.test.ts` |
| [x] | Amulets: every move the game plays scores above 0, every move it refuses scores 0 | `planVsEmulator.test.ts` |

## 3. Every page flow

Since 2026-12-17 most page flows are code tests: the same page drawn in jsdom, its solves run in-process through the
app's own solve client (`src/test/simplePage.tsx`; the files are `src/simple/flows.*.test.tsx` and
`src/flows.fullApp.test.tsx`, named by the "Where it runs" column below, each test keeping its number). They run in
every `npm test`. What stays in the real browser (`npm run test:e2e`): layout, sizes and sideways scrolling, CSS
computed styles, the CSP, the real Worker and WebAssembly, cross-origin isolation, served files, the step 1 to step 2
hand-off walks (S58, S59), and two crafts too slow outside a browser's parallel Workers (S09, ~7 s a craft
for 100+ crafts; S17, past 10 minutes on one thread), and what happens on the page WHILE a solve runs (smoke 18, 18b):
in jsdom the in-process solve holds the page until it ends. The first-visit walkthrough (W1) is `Walkthrough.test.tsx`'s,
and smoke 20 (the chime) is `SimpleApp.solveFinished.test.tsx`'s.

### Simple page (`/simple.html`), `e2e/scenarios.spec.ts`

| Done | Test | Where it runs |
|---|---|---|
| [x] | S01 — base search: a known name is offered, an unknown one says so | `flows.form` |
| [x] | S02 — the item level box moves the base card's item level | `flows.form` |
| [x] | S03 — pasted lines no mod matches are named as left out, and nothing breaks | `flows.form` |
| [x] | S04 — pasting the item you want fills in its mods as targets | `flows.form` |
| [x] | S05 — asking with no wanted mod says what is missing | `flows.form` |
| [x] | S06 — a wanted mod can be removed, and its tier changed | `flows.form` |
| [x] | S07 — a held item: paste it, ask for one more mod, and get a plan with a cost | `flows.held` |
| [x] | S08 — "Must stay empty", a rune, a budget, a base price with a comma, and each order: the craft still answers | `flows.held` |
| [x] | S09 — every popular craft fills in the form | browser |
| [x] | S10 — "Try an example" fills in a craft | `flows.form` |
| [x] | S11 — a broken share link opens the planner, not a blank page | `flows.form` |
| [x] | S12 — the footer's "Report a bug" button opens #bug-reports on Discord and copies the craft | `flows.form` |
| [x] | S14 — the answer at phone width: nothing scrolls sideways | browser |
| [x] | S15 — a desecrated-only mod: the plan reaches it with a bone, and its step card names the Desecration | `flows.held` |
| [x] | S16 — a held item with a fractured mod: the mod is read as fractured, kept, and the craft answers | `flows.held` |
| [x] | S17 — fracture first: a white-base craft also works out the Fracturing Orb plan and prices it beside the others | browser |
| [x] | S20 — the headline cost, the 9-in-10 line and what to buy | `flows.answer` |
| [x] | S21 — a result's "continue to" opens that step, and Back and Forward move between steps | `flows.answer` |
| [x] | S22 — "Show the whole plan" draws every step | `flows.answer` |
| [x] | S23 — "Show every outcome" opens | `flows.answer` |
| [x] | S24 — the plan opens as a map and closes again (Escape) | `flows.answer` |
| [x] | S25 — resting on a move explains why the plan makes it | `flows.answer` |
| [x] | S26 — Start crafting opens the step cards, one step at a time | `flows.answer` |
| [x] | S27 — a copied link opens the same plan for someone else | `flows.answer` |
| [x] | S28 — the tip closes | `flows.answer` |
| [x] | S29 — the step cards offer the overlay (Download opens Tools; "Open this plan in the overlay" once downloaded); the overlay page follows a copied item onto its card, ignores another item | `flows.answer` |
| [x] | S30 — library: search narrows, nothing matching says so, Clear filters brings them back | `flows.pages` |
| [x] | S31 — library: a budget that is not a number says how to type it; each sort order works | `flows.pages` |
| [x] | S32 — Waystones: the tab opens from the planner, each goal and tier draws its steps, Back returns | `flows.pages` |
| [x] | S33 — Waystones: a link opens the tab, its Gear link returns, and it fits a phone | `flows.pages`; browser for the phone width |
| [x] | S34 — one step at a time draws the item's picture big (beside the mods on a phone), and the whole plan keeps it small | browser |
| [x] | S35 — a step card whose picture fails to load is drawn with text only | `flows.answer` |
| [x] | S47 — the 1.0 swords, daggers and traps: found by name, a Broadsword planned, its cost marked as an estimate | `flows.form` (search), `flows.bigSolves` (plan) |
| [x] | S48 (in S32) — Waystones after 1.0: without a price for every Chaotic omen, the guide is Alchemy then Exalts and says why | `flows.pages` |
| [x] | S37b — a Breach Ring holding the Essence of the Breach mod fills quality to 60% | `flows.held` |
| [x] | Q1–Q5 — quality: the box on a Breach Ring (40% to 70%), the numbers with it on, the step before the mods and its cost, a bow's Whetstones, and the link that carries it | `flows.quality` |
| [x] | S50 — the map of the whole plan: costs above it, every result of a step clicked, zoom, folded rare steps, and a step opened in the plan | `flows.bigSolves` |
| [x] | S51 — the map of the whole plan at phone width: the map fills the screen and a step's results come up over it | browser |
| [x] | S54 — a two-step craft: "Go on to goal" opens step 2 on the item step 1 finished with, not its most likely ending | `SimpleApp.everyLink` (2026-12-18) |
| [x] | S55 — the end of step 1 goes on to the step 2 card for the item you hold, and a mod of yours "for step 2" goes on with it | `SimpleApp.everyLink` (2026-12-18) |
| [x] | S56 — a start-over result shows the item the roll leaves, then a "Start over" button | `flows.bigSolves` |
| [x] | S57 — every result on a step card leads to a card of its own, however rare: none is left as "Next, use …" text | `flows.bigSolves` |
| [x] | S66 — grouped mods: ticked suffixes grouped as "any 2 of 3" get a priced plan, the heading counts the mods the item holds, and the target box draws the group as one block | `flows.bigSolves` |

### Full app (`/`), `e2e/scenarios.spec.ts`

| Done | Test | Where it runs |
|---|---|---|
| [x] | F01 — full app: a broken share link opens the planner, not a blank page | `flows.fullApp` |
| [x] | F02 — full app: the Tablets tab opens and plans a tablet | `flows.fullApp` |
| [x] | F03 — full app: a pasted held item is read on the Item tab | `flows.fullApp` |
| [x] | F04 — full app: the Item tab's quick currency check shows each orb's odds | `flows.fullApp` |
| [x] | F05 — full app: "Play it out" plays a solved craft and shows what it can cost | `flows.fullApp` |

### Both pages, `e2e/smoke.spec.ts` (existing)

| Done | Test | Where it runs |
|---|---|---|
| [x] | 1 — cold load: the page comes up with no console errors and no CSP refusals | browser |
| [x] | 2 — lab compute: a craft solves in the Worker and renders a cost | browser |
| [x] | 2b — craft along: the plan is followed one move at a time from the result | `flows.fullApp` |
| [x] | 2c — an example craft on the empty Plan tab loads and solves in one click | `flows.fullApp` |
| [x] | 3 — item compute: the from-item planner answers on a held item | `flows.fullApp` |
| [x] | 4 — share link: a workspace survives a round trip through the URL | `flows.fullApp` |
| [x] | 4b — a share link on a base other than the default keeps its targets | `flows.fullApp` |
| [x] | 5 — mobile: the mod columns stack and nothing overflows sideways | browser |
| [x] | 6 — the user guide opens, renders, and fits a phone | browser |
| [x] | 7 — the crawler fallback is served, then replaced by the app | browser |
| [x] | 8 — streamer gear loads over the network and lands on the Item tab | browser |
| [x] | 9 — the page is cross-origin isolated, so a split solve can run its pieces side by side | browser |
| [x] | 10 — simple page: an answered craft offers its share link beside the answer | `flows.examples` |
| [x] | 11 — simple page at phone width: a mod's chance wraps under its text, nothing scrolls sideways | browser |
| [x] | 13 — recipe library: a card opens into the planner, which works the craft out (LIB-13) | `flows.examples` |
| [x] | 14 — recipe library at phone width: one card per row, filters behind one button, nothing overflows (LIB-15) | browser |
| [x] | 15 — languages: ?lang=ko opens the page in Korean, and the picker changes it by keyboard, keeping focus (I18N-7, I18N-15) | browser |
| [x] | 16 — languages at phone width: no sideways scroll, no button text cut off, the picker on screen (I18N-14) | browser |
| [x] | 17 — simple page at desktop width: a wanted mod's tier select shows its whole text | browser |
| [x] | 18 — simple page: a two-side white-base craft says while it checks a step 2 that can start over | browser |
| [x] | 19 — simple page: every step's whole plan draws, and the plan shown costs what the headline says | `flows.examples` |

### The whole site with its solve server, `e2e/site.spec.ts` (added 2026-12-02)

`e2e/serve-site.mjs` serves the built pages as `deploy/Caddyfile` routes them (the simple page at `/`, the planner
at `/planner`, the guide at `/guide/`) and starts a real solve server behind `/api`, with empty folders each run.
Each test is one or more fresh players (browser contexts with nothing stored).

| Done | Test |
|---|---|
| [x] | SITE-1 — the pages are where a player finds them: home, planner, guide (every picture loads), sitemap and robots |
| [x] | SITE-2 — a step one player solved reaches the next player from the server, step 2 of a split craft too |
| [x] | SITE-3 — a shared plan: the link is kept on the server, previews the craft, and opens the same plan for a fresh player |
| [x] | SITE-4 — the craft library lists a craft two players worked out, and opening it shows the plan |
| [x] | SITE-5 — Sell it?: a typed price above the cost goes into the shared list and offers the craft to Discord's #profit-crafts, and another player sees the price on the plan |
| [x] | SITE-6 — a price check from one machine counts once, whatever address its requests claim |
| [x] | SITE-7 — a creator's link: an unlisted ref shows and sends nothing; the server counts only a listed one, once per visitor, and no bots |
| [x] | SITE-7b — a listed creator's link in the browser: welcome, one visit after a few seconds on screen, a first visit once per browser, nothing from a scripted browser |
| [x] | SITE-8 — a first visit gets the walkthrough on the home page, a shared plan's link never does |
| [x] | SITE-10 — on a phone: the guide, the library and the walkthrough fit the screen, nothing scrolls sideways |
| [x] | SITE-11 — the Tools page (header link with NEW, the overlay's "Coming soon" and Windows warning; the old extension address still opens the Tools page), and the library asks the shared list about every grade at once and sorts by profit |

## Not covered yet

- Feedback form (`api/feedback.ts`): it posts to an outside inbox, so a browser test would send real reports.
- A creator's welcome banner: `data/simple/creators.json` lists nobody yet, so the page has no creator to welcome.
  SITE-7 checks the counting on the server; the banner is `creatorRef.test.tsx`'s.
- A fracture-first plan drawn as the winning plan, and a Quarterstaff-size step 2: these take from minutes to about an
  hour. S17 checks fracture first is worked out and priced; `SimpleApp.fracture.test.tsx` draws its step 0.
