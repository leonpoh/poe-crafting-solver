# Product rules

The maintainer's standing decisions about what the site does and how it is built and tested. They hold
for every change. [CLAUDE.md](../CLAUDE.md) has the coding rules; this file has the product ones. When a
rule changes, change it here, with the date.

## Costs

- **A speed-up must never raise a craft's cost.** A shortcut is allowed only if it gives the same answer,
  or provably one that is no dearer. Skipping a cheaper plan because it is slow to find is neither.
- **Search everything the player asked for.** The Fracturing Orb (with the Forgemarks) and the Omen of Whittling are
  options on the craft form, **off for a new craft** (the maintainer's call, 2026-12-16: they make big crafts slow);
  the player turns either on. When on, they are weighed **together**, in one solve, and never skipped on big
  crafts. If the exact solve can't fit, give a greedy upper bound and say "at most X". A craft saved before the
  options existed, and every library craft, opens with both on (that is how it was solved).
- **A missing price means the item is unavailable**, never free.
- **Prices come from poe.ninja only.** The site never asks the trade site anything; a trade link is a search
  the player opens, or that their own price add-on runs WHEN THEY PRESS "Fill in the price" (below). SELL PRICES ARE TYPED BY PLAYERS (the maintainer's call, 2026-12-18, replacing the price check
  extension of 2026-12-01 and its "no typed prices" rule): the "Sell it?" card under a solved craft opens the trade
  search, the player types the cheapest price they see, and it joins the shared price list with its time. Every
  player sees saved prices. A craft's last price is kept with its age until the next patch; a price shows "confirmed"
  once two players agree within 25% on the same result (the same tiers). The library's "Best profit first" reads only those typed prices.
- **Profit crafts live on the Discord** (the maintainer's call, 2026-12-29, so more players join): the menu and footer open its
  #profit-crafts channel in a new tab, the old address `#profit-crafts` shows a page with a join button, and a saved price that
  beats the cost gets "Share it in #profit-crafts" on "Sell it?". No page shows the list below any more; the server still keeps it.
- **The Profit crafts list** (the maintainer's call, 2026-12-06: a page of its own in the site menu, drawn with the library's
  item cards). Since 2026-12-18: THE SOLVER FINDS THE COST, A PLAYER TYPES THE TRADE PRICE, AND IF IT PAYS THE CRAFT
  GOES ON THE PAGE. A typed price above the craft's cost saves the plan as a shared link and lists it; the cost is read
  off the saved plan on the server, never a player's word, and includes the white base's price (a plan whose base is
  free is refused). A cost that is only a floor ("at least") never lists. A listed craft that stops paying stays, its
  loss shown (never hidden, 2026-12-07); anyone can type a newer price on its row. 30 listings a day per address.
  No poe.ninja reading, no background searches.
- **"Fill in the price"** (the maintainer's call, 2026-12-26): a browser add-on (`extension/`) puts a trade price in the box
  beside each trade link: a new base, a half-made item to buy, "Sell it?", tablets, and "Price changed?" on Profit crafts. It
  searches only on a press, never by itself, one search a press, and fills the average of the 5 cheapest listings. The player can type over it,
  and a sell price is shared only after they press Save. Without the add-on the page is as before.
- **A craft is priced as one of its results** (the maintainer's call, 2026-12-27, replacing three prices for the worst, average
  and best case): on "Sell it?" the player picks each mod's tier, one search and one price follow, and the card says how many
  crafts are at least that good. It starts at the tier each mod lands on most, lower where under half of the crafts reach all of
  them. A result under half never counts as worth crafting and never lists. Three-price averages typed before stay until a
  newer price. The odds show every mod's chance of each tier, however small, never a worst/average/best table.
- **"Start from a bought base?"** (the maintainer's call, 2026-12-27): under the cost card, the player prices bases that already
  hold a wanted mod, not fractured yet. The solver knows what a mod costs to roll, not what a base with it
  sells for. Every priced base is worked out with and without the Fracturing Orb, even when the craft has it off, and the
  plan on the page changes only on "Use this plan". Prices come from the player, or the add-on on a press.
- **"Which mod should be fractured?"** (the maintainer's call, 2026-12-31): a section by itself, because players could not find it inside
  "Start from a bought base?". Only mods on the player's own list, never another one. Hidden until the plan is worked out, with no
  message in its place; then shown for every plan, a pasted item's, a fracture-first one and one by the mods the player doesn't want too. Every way's whole cost is shown,
  dearer ones too. A price is typed, or filled in by the add-on, one search a press.
- **"Buy this item instead"** (the maintainer's call, 2026-12-28): on every step card whose item is worth buying, junk mods or
  not, and the two that save the most in the cost card. Buy when a listing costs less than the crafting it saves; where the
  next move can ruin the item, count every one the player would have to buy.
- **Step 0 offers buying its item** (the maintainer's call, 2026-12-27): on a fracture-first plan the choice sits on step 0
  itself, and the cost card only points to it. "Start from a bought base?" is then opened from step 0, never shown twice.
- **The white base's price** is a placeholder the player can edit, with a "check on trade" link. No trade
  scraping by the site or server; the add-on fills it on a press.

## Plan shapes

- **From a white base, only prefixes first, suffixes first, or fracture first.** Never the whole craft at
  once (2026-11-21). With Serle's Triumph socketed and its fourth suffix needed, also **the rune socketed
  last**, from either side first: the prefixes and every wanted suffix but one, then the rune and the last
  suffix (2026-12-05).
- **Quality goes on the base first, before its mods** (the maintainer's call, 2026-12-27; it was after them before), and says how
  to get it. With an Omen of Catalysing Exaltation too: every white base's catalysts are counted (2026-12-30). A Perfect Flux still comes after the mods, once.
- **A step that a later step's Desecration depends on ends with no desecrated mod on the item** (Serle's
  Triumph last: step 2 may desecrate, but whatever a bone placed is off again before step 3).
- **A two-step craft saves the Desecration for step 2** where a bone can land one of step 2's mods.
- **Fracture first tries the rarest mod the player must have, then every other one it could lock** in the background,
  and keeps the cheapest. Only one lock's plan is kept or saved. Step 0 rolls that mod plus up to three
  others to reach four, fractures, then annuls the rest.
- **Forgemarks (2026-12-12).** A mark goes on one mod; the bench turns it into a random new mod, fractured, as a
  prefix or suffix wherever there is room (the side is not kept), and the replaced mod can come back. The bench is
  free. The basic marks (Crimson Iron, Scarlet Hide, Vermilion Gold) work only on items of item level 64 or lower;
  the Greater and Perfect ones have no cap but can't exceed the item level. Several Forgemarks on one item reforge at
  once, never with a Bloodmark; no duplicate mod groups; ONE reforge per item, never on an item already fractured.
  Plans use several marks in one reforge (the maintainer's go, 2026-12-15), one mark per marked mod.
  **Forgemarks first (the maintainer's call, 2026-12-16):** a plan marks only an item holding none of the wanted mods
  yet (reforge bases until a good fractured mod, then craft from it), never in the middle of a step, even where a
  mid-step mark was cheaper: weighing marks at every point made start-over steps take far too long. **One mark per
  reforge (the maintainer's call, 2026-12-16):** several marks reforged at once are no longer weighed (kept, inactive):
  on a 6-mod Vaal Greaves they made the start-over step over 30 minutes instead of 8.5, for 0.02 div.
  Removed items and currencies are marked inactive, never deleted from the engine (they may return).
- **Bloodvials (2026-12-12).** A Bloodvial goes on a suffix; the bench turns it into one of its faction's Bloodforged
  suffixes (one tier each), fractured, each as likely as the next. Item level 65 or more. One reforge per item.
- **One fracture per item.** A fracture that locks junk makes the item dead (start over). A wanted mod
  locked below its asked tier is dead too.
- **A split craft's step 2 may start over on a new base.**

## Game rules as the site reads them

- The Omen of Whittling removes the **lowest item-level** mod; ties are equal.
- A Desecration's three offers are **different mods** of one side: one desecrated for certain, each of the others 8% of the time
  (an estimate, from 200 bones players counted, 2026-12-31).
- Boss (Lord) omens work on **weapons and jewellery only**.
- Weights come from poe2db; if missing, from Craft of Exile (with the source recorded); if missing there
  too, assumed and labelled an estimate on screen.
- The Altered Collarbone's otherworldly mods: 25% combined on a ring (1,700 weight each), shown without an
  estimate label.
- A game rule is stated only once it is traced to the code or data that enforces it
  ([copy-audit.md](copy-audit.md)).

## What the player sees

- **Simple, no jargon.** Name every feature in plain descriptive words. Never introduce a new label for a
  feature without saying plainly what it is.
- **Show every outcome of every step**, and what to do after each.
- **One step card at a time**, with back and forward.
- **No steps until the search ends** (the maintainer's call, 2026-12-11). While a craft is still being worked out
  the page shows the best price so far ("may still change") and holds the steps back, with Start crafting off; the
  first plan found can cost far more than the final one. "Stop and use the best plan so far" shows that plan, said
  to be not final, and its share link carries the craft, not the plan.
- **Wanted mods the item already holds are never called junk.**
- **Explain non-obvious moves.**
- **A route "aims for" a mod**, never "adds" it.
- **A number the app can't know exactly says so** (estimate, "at most", "at least").
- Colours: desecrated green, prefix blue, suffix purple, fractured gold. Items drawn as trade-site item
  cards, left to right.

## Shares, library and patches

- **A shared link loads the exact saved plan, for good.**
- **Big plans are re-costed at today's prices** ("at most X"), not solved again.
- **A new game patch wipes every saved solve and the library.** Old links still open and are marked as from
  the old patch.
- **Every library recipe opens already solved**, from the server's cache.

## Building features

- **Problem statement first** for every new feature.
- **UI changes need a mockup, a UX review, and the maintainer's go-ahead** before they are built.
- **One design file holds the whole site, and it is always up to date** (2027-01-01): every design change goes in it, drawn inside
  the full page. The link and how to refresh it are in [DESIGN-REFERENCE.md](DESIGN-REFERENCE.md).
- **Every mockup starts from the design reference** ([DESIGN-REFERENCE.md](DESIGN-REFERENCE.md), `/design.html`,
  the maintainer's call 2026-12-12): the site's own item box, step card, library card, menu, colours and fonts, drawn by
  the real components, so every page keeps one look. A new component gets a section there in the same change.
- **Merges only when the maintainer says so.**

## Testing

- **Every craft guide is tested against the simulation** (the independent game emulator), the fixed guides
  too, such as waystones (2026-12-03).
- **Audits test the solve end to end**, not only the page.
- **Every feature has an end-to-end test.**
- **Solves and caching are tested on the live site**, not only on a local copy (2026-12-03).
