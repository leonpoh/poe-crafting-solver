# Ideas from the self-improvement loop

UI and copy ideas the loop found but does not build: each waits for a mockup and the maintainer's go-ahead.

- **2026-11-21 — "Within budget" odds between 95% and 99%.** `inTen` (`src/simple/budget.ts`) says "almost
  every time" only from 99.5%; from 95% to 99% it rounds to "about 10 times in 10", which reads as "every
  time". The low end already has its own words ("fewer than 1 time in 20" under 5%). A matching "more than
  19 times in 20" for 95%–99.5% would need a new string in every language file.

- **2026-11-22 — Pastes that legitimately sit over a side's cap.** Since the per-side cut in
  `itemModsFrom` (`src/lib/pasteItem.ts`), two cases still lose a real modifier, exactly as they did under
  the old single cap: a jewel holding Potent Liquid Contempt's "+1 … Modifier allowed" (one side may hold
  three, `markovFromItem` already allows it), and on the Item tab an item with Serle's Triumph socketed
  (a fourth suffix), since that tab reads the paste before its rune picker is set. Both need the reading to
  raise the cap from what it read, which is a change to what the page shows, so it waits for a go-ahead.

- **2026-11-23 — "Fracture here?" junk stand-ins and the Whittling level lines.** `slotsOf`
  (`src/simple/fracture.ts`) stands in for each junk mod with a lowest-tier roll, so on a plan that plays the
  Omen of Whittling every stand-in sits under every level line, wherever the state's own junk sat
  (`lowJunk`). The check's prices then lean towards Whittling working. Not a page change, but the state does
  not say where its Desecration's junk sits (`flagLowOf`), so a fix needs that exposed first.

- **2026-11-24 — The "Unmodifiable" flag and the Streamer gear tab.** A pasted item's "Unmodifiable" line is still
  read past (`FLAGS` in `packages/engine/src/parseItem.ts`): it very likely means no plan should be offered, but what
  it allows is not traced to a source yet. The Streamer gear tab blocks only Corrupted gear (`streamerGear.ts`), and
  its profile items carry no Mirrored flag the reader looks at.

- **2026-11-24 — The Essences row's "Perfect" member.** Since this run, Lesser / Normal / Greater exclude their level
  (`allowsStep`, `packages/optimizer/src/cost.ts`); "Perfect" (`perfect_essence`) still excludes nothing, because the
  same Perfect Essence step also prices a jewel's liquid emotions and every Alloy, Essence of the Abyss and the
  Delirium-type essences (`essences.json` gives them a PERFECT level). What "Perfect" should cover is a wording call
  for the exclusions panel, so it waits for the maintainer.

- **2026-11-25 — A Reload notice when the Streamer gear file fails on a stale tab.** Since this run a failed
  load of the gear file (`loadStreamers`) or the gear trade ids (`loadGearTrade`) is tried again on the next
  visit instead of being kept for the life of the tab. On a tab left open across the daily redeploy the retry
  still gets the 404, and the Streamer gear tab says only "Couldn’t load the gear file". Routing that failure
  through `servesNewerBuild` and showing the app's existing `AppUpdatedNotice` ("reload the page") would tell
  the player what fixes it; it is a change to what the tab shows, so it waits for a go-ahead.

- **2026-11-26 — "covers 0% of crafts" for a budget the cheapest crafts fit.** `shareWithin` (`src/lib/profit.ts`)
  reads nearest-rank off the 0th–100th percentiles, so a budget at or above the cheapest played craft but under the
  1st percentile reads 0, the same as a budget no craft fits. Full app "Your budget … covers 0% of crafts", "One
  craft pays for itself 0% of the time", the risk chart and the Tablets tab's "you finish 0% of the time" all say
  it. Telling the two apart needs new wording ("under 1%") in each of those sentences, so it waits for a go-ahead.

- **2026-11-28 — Rune checkboxes on a jewel.** The simple page offers Astrid's Creativity and Serle's Triumph on
  every base, jewels included, because those two runes target "All Equipment" (RePoE `augments.json`) and
  `runesFor` (`packages/engine/src/runes.ts`) reads an empty category list as every base. No augment in that file
  names jewels, so a jewel very likely takes no rune at all, but that is not traced to a source yet. Hiding the
  checkboxes changes what the page shows, so it waits for a go-ahead. (Since this run a pasted jewel's Potent
  Liquid Contempt line is no longer read as a socketed Serle's Triumph: `src/simple/pastedRunes.ts`.)

- **2026-11-29 — An unreadable price box on the simple page says nothing.** The full app marks a price box it
  cannot read ("not a number", `PriceBox.tsx`, `StartFromItem.tsx`); the simple page's Base price and Budget boxes
  do not, and an unreadable base price ("2 div", "~3") is counted as a free base (`exalts(baseDiv) ?? 0` in
  `SimpleApp.tsx`), which makes starting over look cheap. Since this run "1,250,000" and "1.250.000" read as
  grouped thousands (`parsePrice`), but any other text there is still silently free. A mark beside the box is a
  change to what the page shows, so it waits for a go-ahead.

- **2026-11-30 — A re-costed huge step shows no steps.** After a price refresh, a big plan kept from older prices is
  re-costed in the browser (`recostAnswer`, `checkAnswer.ts`) and comes back with its whole drawn plan and
  `bound: 'upper'`. The simple page draws steps only for `bound === 'exact'` (`BestPlan`, `SimpleApp.tsx`: a
  non-exact answer shows only "at most X"), and Follow and carrying step 1 into step 2 also need `exact`. So every
  12 hours the white Quarterstaff's step 2 is shown as a cost with no steps, though the re-cost's plan is a real
  plan whose cost is at most that. Drawing it under an "at most" headline is a change to what the page shows, so
  it waits for a mockup and a go-ahead.

- **2026-12-10 — Say why a trap's Price check can't run.** Since this run a trap planned from a white base (no base
  name, and no trap category on the trade site yet) builds no trade search, so its Price check card's "Check price"
  button stays greyed out with no reason given, and "See listings on trade" is not offered. A line on the card ("the
  trade site has no trap category yet: paste your trap to check its price") would explain it; it is a change to what
  the card shows, so it waits for a go-ahead.

- **2026-12-11 — The Profit crafts list colours a profit whose sign it can't know.** The library's sell line stopped
  saying "at least" a profit or loss its cost bound can't tell (`signKnown`, `src/simple/libraryProfit.ts`). The
  Profit crafts list's profit column (`ProfitList.tsx`) still picks green "profit per craft" or red "loss per craft"
  by the number alone: a craft costing "at least X" that sells for a little more shows "≤ +0.5 div", green, "profit
  per craft", and one costing "at most X" that sells for less shows "≥ −0.3 div", red, "loss per craft", though
  neither sign is known. Saying so there (as the sell line now does) changes what the list shows, so it waits for a
  go-ahead.

- **2026-12-12 — A tablet craft that pays for itself says it "costs" a negative amount.** On the Tablets tab, once
  what you sell on the way outsells what you spend, "Played out that way, the craft costs about -X net" and the
  price it needs to sell for ("-X or more") go below zero (`net`, `least` in `TabletResult.tsx`). Since this run the
  number itself is written like any other cost with a minus sign (`round`, `src/lib/currency.ts`), but the sentence
  could say "the sales on the way pay for it, with about X to spare" instead. That changes what the panel says, so it
  waits for a go-ahead.

- **2026-12-13 — "Currency I don't have" has no Forgemarks row.** Plans can use Forgemarks since 2026-12-12
  (`markovForgemark.ts`), and every planner already honours an excluded `forgemark`, `forgemark_greater` or
  `forgemark_perfect` key (`allowsAction`, `forgemarksOffered`), but the exclusions list (`src/lib/currencyPrefs.ts`)
  has no row that sends them, so a player without a mark cannot keep it out of a plan. No sheet prices a mark yet, so
  none is planned today. A new row changes what the panel shows, so it waits for a go-ahead.

- **2026-12-14 — Every "report a problem" link on the site leads to a 404.** The repository has been private since
  2026-11-19, so the simple page's footer "Report a problem" (`reportUrl`, `src/simple/SimpleApp.tsx`, a new issue on
  github.com/leonpoh/POE-solver with the craft filled in), the Glossary's "tell us" (`public/glossary/index.html`)
  and the guide's links into `docs/` (`DOCS_BASE`, `src/lib/guide/guideTypes.ts`) open a GitHub page only the
  maintainer can see: every other player gets "Page not found", and their report is lost. The site's own Discord
  (2026-12-14, `SITE_DISCORD_URL`) has a bug reports channel and could take them instead. Where players are sent is
  the maintainer's call, so it waits for a go-ahead. (The footer's source link 404s the same way; that one is a
  licensing question, also the maintainer's.) **Update 2026-12-17:** the maintainer sent the footer's report to the Discord's
  #bug-reports that day (`ReportBug.tsx`), and the self-improvement loop sent the rest the same way: the library's
  "Suggest a recipe" (the Discord), a translated page's "Report a mistake" and the Glossary's "tell us" (#bug-reports).
  Still open, the maintainer's: the guide's links into `docs/` (`DOCS_BASE`) and the footer's source link.


- **Two stale comments found 2026-12-18, not changed (small, no behaviour)**: `profileItems.ts` `DESECRATED_LEVEL`
  says every desecrated mod in the data needs item level 65, but 78 desecrated tiers (Jewels, Amulets, Belts, Rings)
  ship at level 1; the low-level pass still reads what it should, only the comment is wrong. `tools/popular/summarize.mjs`
  `MAX_WANTED` (16) says it is the solver's `MAX_POSITIONS`, which is 20 since 27d02d8; 16 is only more cautious.

- **A small simulator gap found 2026-12-21, not changed**: the base picker (`allBases`, `SimulatorApp.tsx`) keeps
  one base row per name, so the Genesis Tree belt and ring rows (`Belts_genesis_caster`, `..._minion`, which share
  the plain bases' names) are never offered and their extra modifiers can't be simulated; how they should be
  offered is a design question. (The other gap logged with it, a Chaos Orb that rolls back the mod it removed keeping
  the old numbers, was fixed 2026-12-21: `withRolls` rolls every mod the move added afresh.)

- **The three Essence of the Infinite modifiers can't be told apart on screen (found 2026-12-21, not changed).** The
  data words Strength's, Dexterity's and Intelligence's alike, "+# to Strength, Dexterity or Intelligence", so the
  modifier picker lists the same line two or three times, and the simulator draws "+26 to Strength, Dexterity or
  Intelligence" on the item where the game prints one attribute. (Reading a pasted item was fixed the same day,
  `matcher` in resolveMods.ts. The simulator names the one attribute since 2026-12-29, `itemWords`; the planner's
  picker still does not.) Two things to settle first: the label, and whether the player chooses the attribute or
  the essence picks it at random. The planner takes the picked one as certain, which nothing in the repo traces; if it is
  random, those steps read too cheap.

- **With the Omen of Whittling almost free, a plan can read too cheap (found 2026-12-23, not changed).** Random crafts
  were solved and played out on the game emulator (`auditCraft`). With the omen at 0.5 ex and the stronger Chaos Orbs at 2 to
  3 ex, a few plans cost more played than stated (white Gloves_dex_int, 1,451 ex stated against about 2,340 played), and
  one on a Buckler was still going after a million orbs. They whittle an item holding no wanted modifier, where the state
  doesn't know which junk is lowest and the removal is read as a plain Chaos Orb's (`whittleRemoval`, markovActions.ts):
  an average, not the cautious reading docs/KNOWN-LIMITATIONS.md describes. With the omen at 300 ex none of about 30 random
  crafts did it, so no plan at real prices is known to be affected. A fix changes what a plan may play, in both solvers.

- **The overlay says "Done" about an item a Flux still has to finish (found 2026-12-23, not changed).** A plan may end on
  another resistance and turn it with a Flux. The overlay now moves such an item to the finished card, but its line
  reads "Done: your item has every mod this part wants." It could say "Done once you use the Blazing Flux". New words on
  screen, so it waits for a go-ahead.
- 2026-12-25: The Profit crafts page says "No crafts yet" while its list is still loading, so on a slow connection a player reads
  that nothing is listed before the crafts appear. A "Loading…" line until `/api/profit` answers would be right (needs a go-ahead).

- 2026-12-26: The Essence of the Breach's and Potent Liquid Contempt's modifiers come fractured since 1.0, and plans now treat
  them so, but no card says it. The orb's line (`effectOf`, `src/simple/words.ts`) could end "…, locked for good (fractured)",
  as a Bloodvial's does, and the modifier could be drawn gold. For Contempt it matters most: landing the wrong one of the two
  ends that jewel. New words on screen, so it waits for a go-ahead.

- 2026-12-26: A jewel holds one crafted modifier at a time, and plans now keep to it, but no card says so. When a plan takes
  a liquid emotion's modifier off before using another, the card could say "A jewel holds one crafted modifier, so this one
  has to go first", and a junk modifier an emotion made could be drawn as crafted. New words on screen, so it waits for a go-ahead.

- **A plan too long to play out counts no new bases for its quality (found 2026-12-27, not changed).** `newBases`
  (`qualityPlan.ts`) reads the start overs off the played-out crafts. The replay gives up when 64 crafts don't finish in its time
  (`GIVE_UP_AFTER`, markovReplay.ts), and then the quality is counted on the first base only, with nothing on screen
  saying so. The plan's own odds could give the number, but `visitRate` is cut at 1,000 sweeps and reads low on just
  such crafts, and the server keeps a plan without its drawn route, so its costs need the same number from elsewhere.

- **A fractured modifier in the way, or a fractured low roll, is not drawn gold (found 2026-12-27, looked at again 2026-12-29,
  not changed).** The plan's data does name it (`fracturedTarget`), but `useLines` and `junkLines` (LevelLadder.tsx) only mark a
  wanted or a plain junk modifier as fractured, so the card draws these two like any other junk line. It changes what a card
  looks like, so it waits for a go-ahead. The words beside it say which modifier the orb locked since 2026-12-29.

- **The Fracturing Orb's results are not translated (found 2026-12-29, not changed).** "The Fracturing Orb locks …" has no
  line in `data/i18n/phrases/`, so those results stay partly English on a translated page.

- **A held item set aside at once shows no step cards (found 2026-12-29, not changed).** Where starting over is the plan's first move the
  page says "Starting over on a new white base is cheaper than working on your item, so the plan sets your item aside", with the cost and
  what to buy, but no card, as the plan's one move has none. It could offer a button that opens the white base's plan. A new control, so
  it waits for a go-ahead.

- **A fractured WANTED mod on an owned item is read as unlocked where the plan may start over (found 2026-12-29, not changed).** Read
  in the plan from a white base, its state is that of an item without the lock (heldInFresh.ts), so a card with a removal gives the odds
  of an unlocked item, and a plan with the Fracturing Orb could use it on an item that already has a fractured mod. The exact answer
  needs the held item's own solve to weigh starting over at the white base's cost. In a two-part craft, part 2 also still holds a locked
  unwanted mod after part 1 set the item aside, which can only read the cost too high.

- **2026-12-29 — Plans the game refuses, found by playing random held items on the audit's emulator with every omen, bone and orb
  priced cheap.** None shows at the usual prices in the crafts tried. Two unwanted modifiers can together leave an orb nothing to add: a
  Staff's boss bone (`StaffMoreSpellDamage` with an Elemental Infusion suffix, Lord of Kurgal's prefixes) and a Body Armour's Greater
  Exalted Orb. That is the known limit that a plan does not track which unwanted modifiers are on the item. The other one found that day, a
  Sapphire using a second liquid emotion while the first one's modifier was on it, was the test script's own mistake: it left out the
  `crafted` mark the page puts on such a modifier (`holdsCrafted`, engineMap.ts). With the mark the plan plays through as priced.

- **2026-12-29 — Tablets, "Add your own" to the watch list.** `AddOwn` (`src/simple/TabletPlan.tsx`) offers a second modifier that can
  never share a tablet with the first (`ruledOutBy` knows them), so the row reads "turns up in 0% of crafts". Leaving those out of
  the second list changes what the page offers, so it waits for a go-ahead.

- **2026-12-31 — Tablets, "Why this plan" when it mostly rolls straight up.** The sentence lists "(Transmute, Augment, Regal, Exalt)"
  (`why.direct`, `src/simple/TabletPlan.tsx`), and such a plan can also use an Orb of Alchemy. New words on the page, so it waits.

- **2026-12-31 — An item level too low for a Perfect Essence is not said before the solve.** `levelFor` (`src/simple/impossible.ts`) asks no
  item level of a Perfect Essence's modifier, but the data gives each one a level (5 to 72) and the solver offers no essence below it. The
  page could say so beside the modifier, as it does for a rolled one. Not measured on the page yet.
