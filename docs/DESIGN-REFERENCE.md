# Design reference

**Every new mockup starts from the design reference page**, so every page of the site keeps one look. The page is
`/design.html` (on the live site once deployed: <https://poecraftingsolver.com/design.html>; locally `npm run dev`,
then `/design.html`). A picture copy taken 2026-12-12 is at <https://claude.ai/artifact/1KjeaR7DGUiBThXFvefP6w> (the page itself is
the current one). It is kept out of search (`noindex`, not in the sitemap) and out of the site menu.

## The design file (the maintainer's rule, 2027-01-01)

Every page of the site, on a computer and on a phone, is also drawn in one design file: <https://claude.ai/artifact/BC22KVjLPwPZNTCS59goNX>.
**Every design change goes in that file**, on a page of its own there, inside the full page of the site and not only the part
that changes. Don't make a separate file for a design. **It always matches the live site**: whoever ships a change to the look
copies the changed pages into it again once the site has the change, and takes the design's own page out.

## What it is

One page that draws every look the site uses **with the site's own components and stylesheets**, fed made-up example
items. Nothing on it is redrawn by hand, so it cannot drift: change a component and the reference changes with it.

| Section | Drawn by |
|---|---|
| Colours: a swatch per token, its value read from the live stylesheet, and what it means | `src/simple/*.css` (`:root`), explained in `src/design/tokens.ts` |
| Type: headings, body, muted, small print, errors | `simple.css`, `public/fonts/fonts.css` |
| Buttons, inputs, tabs, notes, cards | `simple.css` |
| "One line fits two modifiers": a pasted line the text can't settle, what was taken, and a button for the other | `TwoWaysNote.tsx`, `simple.css` |
| Site menu (desktop bar; phone bottom bar) | `SiteNav.tsx` |
| Discord banner: the big invite under the planner's heading, in Discord purple | `DiscordBanner.tsx`, `simple.css` |
| Report a bug: the footer's big red button to the Discord's #bug-reports | `ReportBug.tsx`, `simple.css` |
| Item box: white base, magic item, goal framed gold with fractured and desecrated mods | `ItemCard.tsx`, `polish.css` |
| Step card item: wanted, junk, new, removed | `MiniCard.tsx`, `stepcard.css` |
| Step card, one step at a time, with real orb pictures and tinted results | `LevelLadder.tsx`, `stepcard.css` |
| What a craft lands as ("You'll probably get something better") and "Sell it?" on a picked result | `LikelyResult.tsx`, `SellPicks.tsx`, `average.css` |
| Mods already on the starting item: search, a tier and a Fractured tick per mod, Magic or Rare | `StartPicker.tsx`, `startPicker.css` |
| "Fill in the price" beside a trade link (players with the price add-on) | `FillPrice.tsx`, `fillPrice.css` |
| "Start from a bought base?": a price per wanted mod, the answer, everything compared | `FindBases.tsx`, `findBases.css` |
| "Which base should you start with?": every start, what it is worth, its costs, and the one picked | `StartChoice.tsx`, `startChoice.css` |
| Step 0's three ways: roll it, buy and fracture, buy fractured, each with its cost | `StepZeroWays.tsx`, `stepZeroWays.css` |
| What the craft costs, a line per part, and each part's own list, dearest first | `PartCosts.tsx`, `simple.css` |
| Buying a half-made item: in the cost card, and "Buy this item instead" on a step card | `BuyInstead.tsx`, `stepcard.css`, `buyItem.css` |
| Mods you don't want: the list to cross out, and "Is the mod you got okay?" | `AvoidMods.tsx`, `avoid.css` |
| Library cards in their bronze frame | `LibraryCard.tsx`, `libraryFrame.css`, `library.css` |
| The rules every design follows | this file, `PRODUCT-RULES.md` |

The code is `design.html` and `src/design/` (`DesignApp.tsx`, `tokens.ts`, `design.css`, whose classes are all `dr-`
and style only the page's frame, never a site piece).

## How to make a mockup from it

1. Open `/design.html` and take the pieces the new feature needs: the item box, a step card, a library card, the
   buttons. Reuse their class names and components; never draw an item, a step card or a library card by hand.
2. For a mockup page (an artifact or a canvas), screenshot the pieces from the reference at `deviceScaleFactor: 2`,
   or copy their built HTML and the site's CSS. Draw anything new only in the tokens on the reference.
3. Keep the maintainer's colours: prefix blue, suffix purple, desecrated green (desecrated only), fractured gold, a
   target item framed gold. Real game art for every item, orb, omen, bone and Lock (`data/simple/base_art.json`).
4. Then the usual steps (`PRODUCT-RULES.md`, Building features): problem statement, mockup, UX review, the
   maintainer's go-ahead, build.

## Keeping it complete

- A new component the site shows (a new card, panel or control) gets a section on the reference in the same change.
- A new colour token at `:root` gets a line in `src/design/tokens.ts` saying what it means: `tokens.test.ts` fails
  until it has one, and when a listed token is removed.
- The reference imports the same stylesheets, in the same order, as the simple page (`tokens.test.ts` holds them
  equal). `e2e/design.spec.ts` checks the page draws every piece and does not scroll sideways on a phone.
