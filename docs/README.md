# Documentation

Which document answers which question. Start with the first two if you're new.

## Start here

| Document | Read it for |
|---|---|
| [HOW-IT-FITS-TOGETHER.md](HOW-IT-FITS-TOGETHER.md) | The whole system on one page: the two pages, the engine, the solve server, the caches, shares and the library, data and prices, deploy, and a folder map. |
| [HOW-A-CRAFT-IS-PLANNED.md](HOW-A-CRAFT-IS-PLANNED.md) | The planning logic in plain words: the moves the solver weighs, prefixes first / suffixes first / fracture first, joining the steps, step 2 starting over, big crafts, exact vs "at most". |
| [KNOWN-LIMITATIONS.md](KNOWN-LIMITATIONS.md) | Everything assumed, approximated or left out, and which way it errs. |
| [PRODUCT-RULES.md](PRODUCT-RULES.md) | The maintainer's standing decisions: cost rules, plan shapes, what players see, testing rules. |
| [DESIGN-REFERENCE.md](DESIGN-REFERENCE.md) | The design reference page (`/design.html`): every look on the site drawn by its own components. Every mockup starts from it. |

## Going deeper

| Document | Read it for |
|---|---|
| [../CLAUDE.md](../CLAUDE.md) | The coding rules, one line each, and the commands to verify a change. |
| [engineering-notes.md](engineering-notes.md) | **Why** each rule exists: the bug, the measurement, the design built and reverted. By area: game mechanics, data pipeline, reading pasted items, the MDP solver, step planners, prices, the app, waystones, tablets, deploy, testing. Read the area before changing code in it. |
| [ALGORITHM.md](ALGORITHM.md) | The solver's maths, briefly: weighted draws, step routes, the MDP. |
| [validation.md](validation.md) | Every measurement and every divergence against Craft of Exile, the replay and the game emulator. |
| [copy-audit.md](copy-audit.md) | Every claim the site makes on screen and what enforces it. |
| [test-checklist.md](test-checklist.md) | Which test covers each crafting item. |
| [data-layer.md](data-layer.md) | The game data files and how they are refreshed. |
| [game-data-changes.md](game-data-changes.md), [refresh-0.5.0-diff.md](refresh-0.5.0-diff.md) | What changed in the game data between refreshes. |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Setting up, building and testing locally (the engine and full planner). |
| [../deploy/README.md](../deploy/README.md) | The live server: AWS setup, Docker, price refresh, deploy on merge, settings. |

## For players

| Document | What it is |
|---|---|
| [USER_GUIDE.md](USER_GUIDE.md) | The full planner's guide (also built into the site). |
| [WHATS-NEW.md](WHATS-NEW.md), [CHANGELOG.md](CHANGELOG.md) | What changed, release by release. |

## Project

[CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [SECURITY.md](SECURITY.md),
[API_EXAMPLES.md](API_EXAMPLES.md), [self-improve-ideas.md](self-improve-ideas.md) (ideas for the
self-improvement loop). [ABOUT.md](ABOUT.md) and [DOWNLOAD.md](DOWNLOAD.md) are the original POE2_HTC
project's.
