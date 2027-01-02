# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added: pick the mods of the item you start from (2027-01-02)

- **"An item I already have" is now "An item with mods", and you can pick its mods there** instead of pasting it: choose the base and item level, add
  each mod, set its tier, tick Fractured where it is, and say if the item is Magic or Rare. Pasting works as before. A fractured mod also joins the mods you want.
- **"This item costs"** (part 3): type what you would pay for that item and it is counted in the craft's cost, with a line of its own. Leave it empty if you
  own it. If starting over from a new white base is cheaper than buying the item, the plan says so.

### Fixed: a shared link's preview could show a higher cost than the page (2027-01-02)

- **The preview of a shared plan, and its Profit crafts row, now add the plan up as the page does where a part is from a saved plan at today's prices.** The
  page already took such a part 2 when it was cheaper; the preview still counted the dearer one it replaced.

### Fixed: trade searches now know how many sockets you want (2027-01-02)

- **New choice under the item level: "Sockets on the base".** A base with one socket more than usual (the game calls it Exceptional) can cost far more: a white
  Greatsword was listed at about 2 div with two sockets and 97 with three. Pick the extra socket, and every trade search of that craft asks for it: the
  white base, the bases and half-made items to buy, and the finished item under "Sell it?". "Usual" searches as before.
- **A base price typed before you switch stays, and the page says it was for the other kind.**
- **"Fill in the price" now reads listings in Orbs of Chance**, and says how many they ask for. It found no price where every cheap listing asked for them.

### Fixed: a saved plan was worked out all over again (2027-01-02)

- **A craft somebody has already worked out now opens from its saved plan far more often.** Some saved plans were thrown away though they were right, and
  some were never found again once the price of a divine moved. An amulet that took 37 minutes was worked out again in part at every opening.
- **After a price update, a big saved plan opens at today's prices**, shown as "at most" its cost, also where your base's price was typed in divines.

### Fixed: a pasted ring's "+20% to Maximum Quality" was counted on new white rings too (2027-01-02)

- **A plan that sets your ring or amulet aside now raises the new one only as far as its own base goes.** With a pasted Ruby Ring holding "+20% to
  Maximum Quality", it said to raise a white Ruby Ring to 40% quality, where it stops at 20%, and counted twice the catalysts.
- **It now weighs Essences on those new bases too.** An unwanted Essence mod that is fractured on your item keeps every other Essence off it, and the plan kept
  them off the new bases as well. One such ring wanted with Life
  tier 4, on a base of 1 div, read 1,848 ex, where the same craft from a white ring costs 924 ex. It now costs the same.

### Changed: the quality step comes last, in every plan (2027-01-02)

- **You now raise the quality at the end, on the finished item, never on the white base.** The plan may use the Omen of Catalysing Exaltation, which uses the
  quality up. That omen's own step still says which catalysts to use right before it.
- **Bases you throw away take no quality any more, so many crafts cost less**, most of all rings and amulets on cheap bases.

### Fixed: "Fracture it" read "Couldn't be worked out" where it only costs more (2027-01-02)

- **"Which base should you start with?" now says "Costs more" beside "Fracture it"** when fracturing that base was worked out and is dearer than not fracturing it.

### Fixed: a Rare base worth buying read "Not worth buying" (2027-01-01)

- **"Which base should you start with?" now sizes up a Rare with your mod for keeping it as it is too, not only for fracturing it.** On boots with Movement
  Speed and Fire Resistance, where no Fracturing Orb pays, it said "Not worth buying" beside a Rare that made the whole craft cost 17 ex against 436 ex
  from a white base. On a big craft where that can't be worked out quickly, it asks for a price instead. The costs and plans were right and have not changed.

### Added: "Which base should you start with?" (2027-01-01)

- **With "Fracturing Orb and Forgemarks" set to "Weigh them", one card now answers where to start.** It lists the white base, and for each mod you want a
  Magic item with it, a Rare with it and one already fractured, and says under what price each is worth buying. Fill in what you find, and it shows what the
  whole craft costs from each, with and without fracturing. The cheapest is picked for you, and picking another switches the whole plan to it.
- It replaces "Which mod should be fractured?", and on those crafts "Start from a bought base?" and "Or skip the start" too.
- **New plans no longer fracture from a white base.** An item with the mod drops in the game or is cheap to buy. Plans saved earlier still open as they were.
- **A plan with the Omen of Catalysing Exaltation no longer starts by raising the quality.** The omen uses the quality up, and its step says which catalysts to use right before it.

### Fixed: a craft with two different Perfect Essences listed only one of them (2027-01-01)

- **Part 2's list of what it costs now counts both Perfect Essences.** A staff with two (Astrid's Creativity socketed) listed 1.8 of them where it uses about
  2.6, and made up the difference on its other lines, such as 50% too many Chaos Orbs. A plan shown at today's prices also priced both as one of the two.
  The plan, its odds and its total cost were right and have not changed.

### Fixed: a saved plan's cost list mispriced bones and Hinekora's Locks after a price update (2027-01-01)

- **A plan shown at "at most" today's prices now lists each bone, Omen of Abyssal Echoes and Hinekora's Lock at what it really costs today.** One
  item's chance of needing the omen stood for every item's, so 41 Preserved Ribs could be listed at 17.8 ex where they cost 12.6, and a Lock kept
  the price it had on the day the plan was solved. The plan, its odds and its total cost were right and have not changed.

### Fixed: step cards said a slot was short for a mod a Bloodvial puts on (2027-01-01)

- **A card no longer says "Only one suffix slot left for two mods" when one of the two comes from a Bloodvial.** The Bloodvial takes the place of a
  junk suffix, so its mod needs no free slot. The plan, its odds and its cost were right and have not changed.
- The cost card's line for a Perfect Flux now uses the game's own name for it in the eight other languages.

### Changed: every part of a craft lists what it costs (2027-01-01)

- **Each part now has its own list: what you use, how many, and what that costs, the dearest first.** It adds up to the part's cost. Starting over
  is a line of its own, and so are the runes and the quality of each new base. Before, one list on the first part named what the whole craft buys, with no prices.
- **The cost card says what the total is made of:** the first base, every part, the runes and the quality, and the whole craft below them.

### Fixed: a Magic item copied from the trade site is planned as a Magic item (2027-01-01)

- **A Magic item you copy from the trade site as "An item I already have" is no longer planned as a Rare.** The site's text does not print the rarity, so
  every item was taken for a Rare, and the plan used orbs a Magic item can't take. It is now told by its name. A white item copied there says
  it is one, as it does when copied in game.

### Fixed: "Start from a bought base?" was missing with "Anything except mods I don't want" (2027-01-01)

- **You can now price a Magic base with your mod for those crafts too.** It works out whether to make it Rare with any other mods and fracture it first, or not to
  fracture it first, and shows what each costs. Until now an item you bought for such a craft could only go on with the plan from a white base.

### Faster: opening a big plan (2027-01-01)

- **Switching to a big plan no longer freezes the page for most of a minute.** An amulet plan from a bought base took 46 seconds to open. The plan is the same.

### Fixed: "Which mod should be fractured?" was missing with "Anything except mods I don't want" (2027-01-01)

- **The section and its "Compare fractured mods" button are there for those crafts too.** They disappeared as soon as you chose which mods you don't want.

### Added: a note when a pasted line fits two modifiers (2027-01-01)

- **When a line of a finished item you paste could be either of two modifiers, the page now says so and lets you switch.** "36% increased Energy Shield"
  on a helmet that also has Life and Mana comes from a modifier that gives Energy Shield with one of them, and the text does not say which. The note under
  the box names the one taken and has a button for the other. An item copied in game with Ctrl+Alt+C leaves nothing open.

### Fixed: items copied from the trade site are read line by line as what they are (2027-01-01)

- **A base's own line and a rune's are no longer read as modifiers of an item you copy from the trade site.** A Ruby Ring's own Fire Resistance was added
  to the mods you want, and a rune's resistance too. The site's "P1" and "S2" now say which side a modifier is on, so Item Rarity is no longer
  taken for the wrong one. The item's level, its catalyst quality and "Corrupted" are read from the listing as well.

### Fixed: a finished item read while your own item's language loads (2027-01-01)

- **An item you own and a finished item pasted one after the other in another language are now both read in full.** When "Read these mods" was pressed
  before that language's words had loaded, your item's fractured modifier went missing from the list, and bare modifier lines were read on the
  base picked before instead of your item's.

### Fixed: the cost of a pasted finished item no longer depends on the base picked before (2027-01-01)

- **A finished item you paste under "The item you want" is now read the same whichever base was picked before.** Its base came along, but a modifier marked
  "(crafted)" was listed as "From an essence only, never rolled" even where that base can roll it, so parts of the plan never tried to. A Sapphire Ring
  with such a Life, a Mana and two resistances cost about 25 divine orbs with a bow picked before, and about 12 with the ring picked.

### Fixed: mods changed while a pasted item in another language loads (2026-12-31)

- **What you do to your list of mods right after pasting an item in another language now stays.** The page first loads that language's words, and when they
  came it put the item's fractured modifier into your list as it was when you pasted: a mod added meanwhile was gone, and one taken out was back.

### Fixed: a Perfect Essence on an empty Rare item in the simulator (2026-12-31)

- **The simulator now lets you use a Perfect Essence or Alloy on a Rare item with no modifiers.** It adds its own modifier and removes nothing, as
  plans already counted it. The simulator refused it and said fractured modifiers were in the way, on an item that had none.
- **An omen that has nothing to remove says so**, instead of blaming fractured modifiers.

### Added: "Which mod should be fractured?" (2026-12-31)

- **Pick which of your mods to fracture, and see what the whole craft costs with each.** It has its own section under a finished plan's cost, and a
  "Compare fractured mods" button beside "Start crafting" goes to it. For every mod you want, compare fracturing it yourself, buying it already
  fractured at a price you type or fill in, or both. Any of them can be put on the page, and you can go back to the plan you had.
- **It works for an item you pasted and for a plan that already fractures first.** The old card did neither.
- **"Start from a bought base?" is now only about bases that are not fractured yet.** The ones already fractured moved to the new section.

### Fixed: recipes for an item with both the Mark of the Abyssal Lord and a desecrated modifier (2026-12-31)

- **The fixed recipes no longer put a desecrated modifier beside the Mark.** A Desecration replaces the Mark, and the game refuses an Essence of the Abyss on
  an item with a desecrated modifier, but asking for both gave recipes with a price. The plan itself already said it can't be reached, and now nothing else says otherwise.

### Changed: the heading of a step that sets up the Omen of Whittling (2026-12-31)

- **A bone played to put a low-level junk modifier on now says so**: "Aims for a low-level junk prefix, for Whittling to remove". It named a modifier you
  want that the step almost never gives, while its own list told you to take junk first.

### Fixed: two results on the step cards that said the wrong thing after a Chaos Orb (2026-12-31)

- **Your own item keeps its own numbers.** After a Chaos Orb with the Omen of Whittling took a low junk modifier off, a pasted bow's "Adds 32 to 55" was
  drawn as a range, as if it had been rolled again.
- **"One suffix you don't need was swapped for another" is only said where it can't have been a prefix.** On an item with junk on both sides the card now
  says one modifier was swapped.

### Fixed: "fracture it first" beside a Magic base (2026-12-31)

- **"Start from a bought base?" now says to make the base Rare with 4 mods, then fracture it.** The steps always did that, but the answer stood beside a
  picture of a Magic item and only said to fracture it, which can't be done.

### Fixed: no Perfect Essence on an item that already has a crafted modifier (2026-12-31)

- **Plans no longer use a Perfect Essence, or an Essence of the Abyss, while the item holds a crafted modifier.** The game refuses it, even where the
  essence would take that modifier off. Take it off first. Plans did this for some hours of 2026-12-31; a link to such a plan is worked out again.
- **The simulator refuses it too.**

### Fixed: an item from the simulator lost its Corrupted Blood modifier in the planner (2026-12-31)

- **An item made in the simulator with an Essence of the Sanguar or a Bloodbound Essence now opens in the planner with that modifier on it.** The planner
  took its one line for something it could not read, and planned the item without it. The same goes for
  the desecrated modifier about gaining an additional Elemental Infusion.

### Fixed: a Perfect Essence on a full side (2026-12-31)

- **A Perfect Essence whose side is already full now makes its own room.** With three prefixes on the item, one that adds a prefix always replaces a prefix,
  whatever suffixes you have. Plans left that move out unless an omen aimed it, because nobody had checked it. It was tried in game, and plans now use it.
- **Most crafts that want a Perfect Essence mod get cheaper**: 23 of 24 we tried, by up to 24%. Liquid Emotions on jewels follow the same rule. Other crafts don't move.
- **The simulator plays it too**, where it used to refuse.

### Fixed: a plan that left your fractured item behind (2026-12-31)

- **Pasting an item with a fractured mod now adds that mod to the ones you want.** It can't be removed, so every item made from yours has it. Left out of
  the list, the plan counted it as unwanted and could start from a new white base instead of your item, and the form never said so.
- **Take it out of the list, or open a craft saved without it, and the form says so**, with a button to add it.

### Fixed: what to do with a base you buy (2026-12-31)

- **"Start from a bought base?", fractured first: no more Orb of Annulment before the Fracturing Orb.** The cards had you make the Magic base Rare, take off
  the mod that added, then add three others. Now the orb is used on the base with whatever mods it got, as on a white one, and that way costs up to 3 div less.
  "How to lock it in" also names the Regal Orb: it had you fill a Magic base with Exalted Orbs alone.
- **An amulet or ring with room for one prefix or one suffix is drawn right when you buy it to fracture** (step 0's second way): it showed two.

### Fixed: words on the step cards in the other languages (2026-12-31)

- **The map says "blocks a mod you want" and "is not one you asked for" in every language.** Both were left in English, and the step's label with them.
- **In French, the second best move is no longer called "the next action"**, which read as the step after this one.
- **In the in-game overlay, a screen reader says which mod of a result is the low one.** In French, "(faible)" came after the last mod of the list.
- **"A different mod that blocks …" lands is said in five more languages** in the recipe view and on the map, where the mod has a comma in it (a jewel's radius).

### Fixed: bases that hold four or five of a side (2026-12-31)

- **A step card counts the slots left right on a ring or amulet that holds four suffixes.** It said "Only two suffix slots left for three mods" with
  three left for four mods, or two left for four.
- **In the other languages, "four suffixes" is said in their own words**, on the map and in "Show every outcome".

### Fixed: "You have" on the map says what the card draws (2026-12-31)

- **"You have" on the map, and the items in "Show every outcome", name each mod as the step card does.** A mod of two lines was said with an X for its
  numbers, where any one of two mods would do it named a mod you don't need, and a suffix the card calls "for part 2" was "not wanted".
- **They say the Mark of the Abyssal Lord and a jewel's crafted mod too**, where the item holds one.
- **In the other languages, two fractured mods and the name of a step with a bone on the Mark are said in full.**

### Fixed: the last places that named mods their own way (2026-12-31)

- **An item you paste that holds an Essence's resistance and a rolled one is told apart right**: each keeps its own roll, and the one that landed or came
  off is the one the card names.
- **"Show every outcome" uses the cards' own names**, so where any one of two mods would do it says both, and an Essence's mod is the one it really makes.
- **In the other languages, a few more sentences with two mods in them are said in full** (which mods a bone offers, what to reroll, which omens to turn off).
- **The recipe view, the map and "Show every outcome" no longer call a different mod "the low roll" of yours.** Where any tier of a mod you want is good
  enough, what came off is another mod that blocks it, and they now say so, as the item on the card did.
- **A mod an Essence made on the item you paste keeps its own numbers after a Chaos Orb that changed nothing you need.** Your 16% Rarity read "(6–10)%" on the
  next card, though a Chaos Orb never makes an Essence's mod.

### Fixed: no Essence of the Abyss on an item with a desecrated modifier (2026-12-31)

- **Plans no longer use an Essence of the Abyss while the item holds a desecrated modifier.** The game refuses it, even where the essence would
  take that modifier off. Plans did this for some hours of 2026-12-31; a link to such a plan is worked out again. The simulator refuses it too.

### Fixed: the wrong copy of a mod marked NEW or removed (2026-12-31)

- **An item that holds a weaker copy of a mod you want, from an Essence, now marks the right one.** When the good one landed, the card said so but
  marked a junk mod NEW, and when it came off, the weaker copy was the one crossed out.
- **The recipe view no longer says one Chaos Orb took the same mod off twice** where the item holds it twice.
- **A low roll of an Essence's mod no longer says "(blocks yours)"** where the mod you want can still land beside it, as the next orb on the same card did.
- **The recipe view and the map name the mod an Essence really makes.** Where any one of two resistances would do, an Essence of Thawing read
  "Cold Resistance (essence) lands, Lightning Resistance lands" for the one mod it adds.

### Fixed: the map and the recipe say what the item shows (2026-12-31)

- **The map says each result in the recipe's words.** It called a suffix that is for part 2 "unwanted", and said "nothing you need" where
  the card shows a new junk mod or a second copy of one of yours. The recipe also said "two suffixes you did not ask for land", or that an
  unwanted one came off, of suffixes part 2 may want.
  Now it is "two suffixes for part 2 land".
- **An Orb of Alchemy's result names all four mods it rolls.** Over a Magic item with a suffix, "two suffixes land" was three.
- **One orb no longer reads as two.** With a low Fire or Lightning Resistance on the item, an Exalted Orb that landed the good one read "lands, and
  lands below your tier", and a Chaos Orb read as taking off two mods.
- **The recipe and the map say when it is the Essence's mod that came off.** With a rolled one alike beside it both read "unwanted prefix removed",
  and the two lead to different cards.
- **Spanish and Portuguese: no capital in the middle of a result** ("salen Dos sufijos que no pediste").

### Fixed: a bone that keeps a junk mod for certain (2026-12-31)

- **The card says what a mod you want is worth among the three.** Where the plan would take every mod the bone can give off again, the card said
  "Aims for Cold Damage" over a "100% junk prefix". It now says that the Cold Damage counts as junk there, and that any of the three will do.

### Fixed: very rare results in Korean, Japanese and Chinese (2026-12-31)

- **"1 in 685.7 million" keeps its million.** The three languages said "one in 685.7" with a loose "million" after it.

### Fixed: an orb that seemed to move two mods on an "anything except" item (2026-12-31)

- **On an "Anything except mods I don't want" craft, a step card marks only the mod the orb moved.** With one of the okay mods desecrated, one
  Chaos Orb was drawn taking two mods off and landing two, a desecrated one among them.

### Fixed: step cards half in English in other languages (2026-12-31)

- **The sentences on the step cards are now translated whole.** A mod whose own words hold "and", "or" or "removed" could cut a sentence in the wrong
  place and leave part of it in English. Hinekora's Lock, the jewel emotions and the unwanted mods Whittling takes were also missing some.

### Changed: the parts of a craft are checked against each other (2026-12-31)

- **A plan made in parts is checked before you see it**: each part has to start from what the part before really leaves. One that does not is not
  offered while another plan does.

### Fixed: an item level too low for a Perfect Essence or an Alloy (2026-12-31)

- **The form now says so before anything is worked out**, as it did for a rolled modifier: "… needs item level 72, and this item is level 60". It
  used to work the craft out and end on a plan with no way to make it.

### Changed: what a bone and an Essence really do, checked against POE2_HTC's fixes (2026-12-31)

Costs move on most crafts that use a Desecration: of 15 measured, body armour 30% cheaper, boots, rings and gloves 7 to 12% cheaper, weapons
up to 4% dearer. A plan with none of these in it costs the same.

- **A Desecration's three offers come from one side, and one of them is always a desecrated modifier.** Each of the other two is one about 8% of
  the time. Counted by Krakenbul (Prohibited Library Discord) over 200 bones and worked out by POE2_HTC. The planner drew all three from one big pool, so
  it expected too few ordinary modifiers. That prefix and suffix come up equally often is an estimate.
- **An Essence of the Infinite gives Strength, Dexterity or Intelligence at random.** The planner sold it as the one you asked for, so an amulet
  with "% increased Strength" was priced at a third of its cost. Each is taken as equally likely, an estimate.
  Its three modifiers now have a name each ("% increased Strength"), in the list, on the step cards and in the overlay: all three read
  "Strength, Dexterity or Intelligence". On armour, asking for Strength now also weighs getting it from this Essence.
- **An Essence's modifier can't sit beside a rolled one of the same kind**, as the game's own glossary says. An item you paste that has both,
  which a Flux can make, is set aside for a new base where that costs less.

### Changed: better odds for some modifiers (2026-12-31)

- **Critical Hit Chance on gloves**: its two best tiers are two and four times rarer than the rest (Craft of Exile). They were taken as equally
  likely: gloves with a tier 2 Critical Hit Chance and Attack Speed cost over twice what the page said.
- **Modifiers from the six "Can roll …" runes** (a players' sheet), five sword modifiers, a crossbow one, and suffixes of the Abyss, Breach, Delirium and
  Expedition tablets (POE2_HTC). All but the Craft of Exile ones are still marked as estimates.

### Fixed: items you paste (2026-12-31)

- **An item your character can't use** is read: the game puts a line about it above the name, which was taken for the base.
- **47 bases the game renamed or dropped** (Pious Sceptre, Dart Trap, Slayer Armour…) are read as what they are.
- **Unmodifiable and Twice Corrupted items** get the reason they can't be crafted on, not a plan.

### Fixed: prices (2026-12-31)

- **One odd listing no longer steers every plan for twelve hours.** A price that moves over ten times waits for the next refresh to say the same, and
  a thinly traded orb or bone that jumped keeps its last price.
- **No price is carried over from an earlier league.** What nobody has listed yet is left out of plans.

### Changed: the map says the same as the step cards (2026-12-31)

- **Every arrow on the map now carries the words and the card number its step card has.** The map used to work out both by itself.

### Changed: step cards know exactly which mod landed and which came off (2026-12-31)

- **The plan now says which mod every orb landed or took off, and the cards show that one.** They used to work it out by comparing the words of the
  two items, which went wrong where an item holds the same mod twice, one from an Essence. A second copy that lands now says "unwanted suffix
  lands" with the mod's name, where it said "nothing you need".
- **A result that finishes the item with any one of several mods says so**: "Fire Resistance or Chaos Resistance lands", where the recipe and the map named one of them.

### Fixed: what an average tablet craft uses (2026-12-31)

- **Orbs of Alchemy are in the list of what a tablet craft uses.** They were left out, and what they cost was listed as Exalted Orbs filling the
  finished tablet: a Ritual craft that uses 17 of them said "8.2 Exalted Orbs" where it is 0.3.
- **Greater and Perfect orbs are named, and counted at their own price.** "19 Transmutations" is "19 Greater Transmutations" where the plan uses
  those. The craft's cost was right all along.

### Added: a "Source code" link in the footer (2026-12-31)

- **The planner and the simulator link their source code**, beside the credit to POE2_HTC, which now links to that project.

### Fixed: an order that could not be finished (2026-12-31)

- **"Suffixes first" on an item whose prefix only a regular Essence adds** (and the other way round) gave you a priced part 1 that ended on "Go on to part 2",
  and no part 2: it starts from a Rare item, and a regular Essence needs a Magic one. The Essence's side is now made first.

### Fixed: step cards name a mod that takes the place of one of yours (2026-12-31)

- **"Junk: Strength and Intelligence (blocks yours)".** A bone's mod can keep two of your mods off at once, or one of them from the item's other
  side. It was drawn as "Junk suffix", so two results of one bone or Orb of Annulment looked the same and led to different cards.
  The list of mods to pick names it too, apart from "any other suffix".
- **The recipe says "Strength and Intelligence", as the game does**, not "Strength, Intelligence".

### Fixed: "Anything except mods I don't want" in two parts (2026-12-30)

- **Some of these crafts had no second part.** It said only "internal: desecrate from … not in the lattice", and "Go on to part 2" opened nothing.
- **Part 2 shows your finished item where part 1 mostly leaves it finished.** It had no card, under a note about "the first card below".

### Fixed: an "any 2 of" item with one of its mods twice (2026-12-30)

- **It opens its own step card.** A result with "second added Fire Damage" led to a card holding "second added Physical Damage" instead.

### Fixed: step card words (2026-12-30)

- **"Show every outcome" and the plan map no longer say one orb landed two mods.** Where any of several mods will do, a Regal Orb that finished
  the item read "Attribute Requirements and Spirit land". It landed Spirit; the item had another mod of the group.
  Nor that a Chaos Orb took two mods off, on an item that held three of the group.
- **"Show every outcome" and the plan map no longer say an orb or a bone that only adds took a mod off.** On an "any 2 of" item
  with an Essence's Lightning Damage, landing the rolled one read "Lightning Damage lands, Lightning Damage removed, unwanted prefix lands". It says the rolled one lands.
- **A Chaos Orb that swaps one unwanted mod for another marks both on the item.** Where the first was one the plan names (a weaker Grenade
  Cooldown in the way of the one you want), the card said "Unwanted suffix removed, unwanted suffix lands" and nothing on the item was marked.
- **A jewel you hold with "+1 Suffix Modifier allowed" reads "Suffixes 2 of 3"**, not "2 of 4": the slot was counted twice on every step card.
  And the finished item shows that mod, and the slot it opens, where it was left out.

- **The box behind a chance or a move writes its costs in one unit.** It could say "From here: 0.2 ex. Before this move: 0.15 div".
- **"Show every outcome" no longer calls an item empty that holds a low roll**: "Magic · +(120–139) to maximum Life is below the tier you
  asked". It said "Magic · nothing on it; +(120–139) to maximum Life is below the tier you asked".
- **The fixed recipes say plainly when a mod is only there to come off again**: "Aims for any mod, to take off later", then "Aims for removing
  that mod". They said "Aims for any modifier — a throwaway, annulled off below" and "Aims for removes the throwaway", in English in every language.
  "Can have 1 additional Crafted Modifier" and, in Chinese, "Has 1 Charm Slot" are translated too.
- **"Next: 3 Orbs of Annulment" reads right in Korean and Japanese** on the lock-in cards: it said "after the Orb of Annulment: 3".
- **A second copy of a mod reads as a note after it in German, French, Spanish, Portuguese and Russian**: "Ballast: Fügt X bis X physischen
  Schaden hinzu (doppelt)". The word stood bare at the end, as if it were part of the mod.
- **A Forgemark or Bloodvial card says which mod to mark** when two or three of your item's mods rolled below the tier you asked for: "Incurable
  Hide on the low Cold Resistance". It said "on a mod below its tier", though the choice is yours and only one is the plan's.
- **"Show every outcome" names your mods with the numbers you asked for**, as the cards do, not "X% increased Movement Speed". So does what
  a screen reader says of a step on the plan map.
- **A card no longer aims for a resistance its orb can't add.** Over a low Cold Resistance an Exalted Orb said "Aims for Cold Resistance", which
  the low one keeps off. And when that low roll lands beside a Fire Resistance a Flux could turn, the note on the chance says your mod no longer
  counts while it is there, not that you lost it.
  The same with "Fire or Cold" asked for and one of them held: over a low Life an Exalted Orb said it aims for Life.
  And a bone on the Mark of the Abyssal Lord, which leaves a low Energy Shield on the item, said it aims for Energy Shield.
- **A bone's list of mods to pick says of each low roll that it blocks yours.** It said so of some and not of others: "4. Junk: low Strength
  5. Junk: low Fire Resistance (blocks yours)".
- **The recipe names a finishing mod once, with its numbers**, where any of several mods will do.
- **The box behind a result's percentage is whole on the last result of a row.** The card's edge cut its right side off, with the costs on it.

### Fixed: crafts on cheap bases (2026-12-30)

- **A new base's quality is counted when choosing the plan, not only in the total.** Every new base gets quality before its mods, and on a
  cheap base with dear catalysts the planner threw bases away as if that were free. Such crafts can cost much less now: one ring went from
  86 to 26 div. A plan you shared before still opens as it was.
- **A shared link's preview counts the quality you typed**, not the usual 20%.
- **A pasted item with a fractured mod that the plan sets aside: part 2 no longer has that mod on the new base.** Seen when you press Stop
  before the whole craft is worked out, and in the list of plans, where the two-part plans read a wrong cost.
- **A pasted item that is set aside at once no longer stands under "You start with".** The white base does, and the line above says so.
- **A pasted item with a desecrated mod gets its two-part plans.** Both said "No plan was found for this craft", and pressing Stop early left
  the cards of a second part with no first one. The note between the parts now says how often your item still has a desecrated mod.
- **"What to buy" says which Perfect Essence** when only the second part uses it.
- **"What to buy" lists the Omens of Abyssal Echoes a two-part craft really uses.** A jewel's list named two too many, about 8% more than the
  craft costs. The cost itself was right.
- **"What to buy" lists the Fluxes a two-part craft really uses.** One was listed each time the first part was made again, though only the
  finished item takes it: a body armour's list named 5 where it uses 0.6. The cost itself was right.

### Fixed: checked against the game's own rules (2026-12-30)

- **No plan uses a Greater or Perfect Chaos Orb on an item too low for it.** With the Omen of Whittling on, a plan for an item below level 35
  (Greater) or 50 (Perfect) could use one to take a bad mod off and add nothing. The game doesn't let you use the orb there, so
  those plans now use one that works, and may cost more.
- **Greater and Perfect orbs, and Ancient bones, were read as luckier than they are.** They rule out a mod's weak tiers, never the mod: one
  whose best tier is low still rolls, at its best tier. Plans that lean on a Perfect Transmutation or Augmentation cost more now, others a little.
- **The simulator and the fracturing guide say so too.** The simulator still said a Greater or Perfect orb rolls only modifiers of its level or
  higher, beside odds that list weaker ones.
- **Dusk, Gloam, Penumbra, Tenebrous, Twisted, Lament, Distorted, Portent and Absent bases hold a different number of mods while Magic too.**
  A Dusk Amulet takes two prefixes and no suffix, and an Absent Amulet takes no Transmutation at all. Their plans, step cards and the simulator follow that.
- **Patch 1.0.1 is in.** Cast Speed and elemental and Chaos Damage are more common on rings, Life Regeneration less; higher Spell Damage rolls on
  amulets; 25 new Runeforged, Runemastered and Enriched bases; Bloodbound Essence and Essence of the Sanguar.

### Fixed: the cost of an item you already have, with Whittling on (2026-12-30)

- **An item with low-level bad mods is priced as that item.** The Omen of Whittling takes the lowest-level mod first, so low-level bad mods
  are the easy ones to remove. The cost was read as if every bad mod on your item was a high-level one, so it could be far too high: one
  sceptre said 1,561 ex and really takes about 920. The first step card can differ too.

### Fixed: the plan map and buying a half-made item (2026-12-30)

- **"Start from this item" and "See this step" work after "Go on to part 2".** When the item you finished part 1 with could never become
  the one on offer, the page kept showing your old item's card, or did nothing.
- **An item you buy no longer has one of its mods marked "(essence)"** because an Essence made that mod on the item from before.
- **The plan map shows each mod with its numbers**, not "X% increased…", and "Open step" keeps the rolls of the item you pasted.
- **The plan map says the same as the step cards** for a result with no card of its own: the omens, and that more moves come first.
- **The first part's map on a fracture-first plan says the Fracturing Orb is still to come**, where it said "Part done".
- **The plan map no longer freezes under the mouse** on a plan of hundreds of steps.

### Fixed: step cards of the bases and orbs above (2026-12-30)

- **The first orb on a Dusk, Portent or Twisted base no longer aims for a mod it can't add.** A Portent Amulet holds no suffix while Magic, so
  that card says "Fill prefix slots" now, not "Aims for Chaos Resistance".
- **Forgemark cards, and those of a bone on the Mark, say that a mod whose best tier is lower still comes**, at that tier.
- **A mod whose one sentence the game breaks over two lines reads as one sentence.** The Bloodbound Essence's mod said "inflicts Corrupted Blood on,
  Hit equal to" on its cards.

### Fixed: step cards of an item you already have (2026-12-30)

- **A mod rolled again no longer shows your old item's number.** On an item pasted with a desecrated mod, a Chaos Orb that rolled the same
  mod fresh opened a card with the old roll ("16% increased Rarity of Items found"); it shows the range now.

### Fixed: the in-game overlay (2026-12-30)

- **An item the next part starts over from says so.** On a two-part plan, an item that finished part 1 with its last mods filled by junk was
  called "Done", and part 2 showed another item with an orb to use. It says to take a new white base now.
- **A finished item that still needs a Flux says so.** It was called "Done", every mod there, with Fire Resistance on it where the craft wants Cold.

### Added

- **Which mods to keep, and when to reroll.** A step with the Omen of Abyssal Echoes lists the mods to keep, best first, and where in the
  list to reroll. A mod from the bone that the plan would only take off again counts as junk there,
  and the card says why.
- **Profit crafts are on our Discord.** The menu opens the #profit-crafts channel, and when the price you save on "Sell it?" beats
  the craft's cost, a button copies the craft, its cost, your price and the plan's link for you to post there.
- **The price add-on is in the Chrome Web Store.** The Tools page links to it, and so does the base price box: with it, a press on
  "Fill in the price" looks a price up on the trade site and types it in.
- **"Buy this item instead" on the step cards.** When having a card's item would save you crafting, a button under it opens
  a price box: type what one sells for and it says to buy or keep crafting. It counts how many you would need when the next
  move can ruin the item, and "Start from this item" puts it in the plan and the total. Items with other mods on them count
  now, and the cost card shows the two that save the most.
- **Mod weights is in the menu**, after the Craft library ("Weights" on a phone). It lists every item, and an item's page now opens
  as a table: each mod with its number of tiers, the item level its best tier needs, its weight and its chance.
- **Quality is a step of its own, before the mods.** The plan now starts by raising the base's quality: which currency (a
  Whetstone, a Scrap, an Etcher or the right catalyst), about how many, how to use it and what it costs, with the item before
  and after. Every new base the plan starts over on is counted too.
- **Type the quality you want.** The box says what it takes: catalysts alone up to the item's limit (40% on a Breach Ring), the
  Essence of the Breach for 20% more, and a Vaal Infuser for the last 10%, which can corrupt the item. That is 75% at most,
  on a Refined Breach Ring.
- **Quality shows on the item you want**, with the raised numbers beside the plain ones, and in the list of mods: Tier 2 Life
  with quality can read as high as Tier 1 without it.
- **"Sell it?" searches trade for a ring or amulet as it reads with its quality on.** A Breach Ring with Tier 1 Life at 40% is
  looked up from +168 Life, not +120, so its price is no longer taken from weaker rings.

### Changed

- **A rune your pasted item doesn't have yet is in the cost.** Ticking one it doesn't show, such as Kolr's Hunt, was counted as if the
  item already had it.
- **"What to buy" matches the cost.** It listed an Omen of Abyssal Echoes for every bone, though one is used up only when you reroll, and
  on two-part crafts it could list too few new bases, or leave out part of the orbs on a big one. The cost itself was right.
- **The Craft library, the Best items pages and link previews count the item's quality, runes and Perfect Flux**, as the plan's page does.
  The Best items plans read 0.1 to 1.4 div more.
- **Which mod to fracture is chosen with the quality of every new base counted.**
- **"Anything except mods I don't want" no longer reads too cheap.** Part 2 counted on part 1 leaving more okay mods than it does, because each
  okay mod on the item makes the next one a little less likely. On a quiver, belt or wand part 2 now shows up to 8% more.
- **Daggers use the real mod weights.** They are published now, so a dagger's costs no longer rest on estimates. Levels of melee
  skills are rarer than we assumed and the two best Critical Hit Chance tiers are more common, so dagger plans can cost more or less.
- **A rune is counted for every white base.** A rune is lost with the item it is in, so a craft that starts over needs another.
  Until now its price was counted once. Crafts with a rune cost more, and the plan now throws away fewer bases. "What to buy" says how many
  runes to have.
- **The craft library lists only crafts with a cost.** Hand-picked crafts nobody has worked out yet no longer show. One you
  saved stays in My crafts.
- **Step cards say what they mean.** The two halves of a craft are part 1 and part 2, and "step" is one card ("Step 3.1"). A link
  names the move it leads to ("Next: Orb of Annulment 3.4"), a roll that changes nothing says what was swapped and has a button to
  use the orb again, and the tries and cost say which cards they cover.
- **What to pick from a Desecration is a numbered list above the results**, and a move with catalysts lists what to do in order.
- **A Hinekora's Lock card shows its results in two groups**: the ones to use the orb on, and what the other orb gives when the Lock
  shows anything else, each with its own chance. The recipe view says how the Lock works too.
- **Your own item shows its real rolls** on the first step card.
- **Step cards are shorter on a phone.** They use the width of the screen, and the results no longer repeat the item's picture.
- **"See all the odds" is one table.** Each mod has a row and each tier a column, with its chance and its numbers. Small chances
  are written too: before, a tier under 14% showed as a blank slice. The worst, average and best table is gone.
- **"Sell it?" lets you pick the tier of each mod.** One trade search and one price follow your picks, in place of three prices.
  It says how many crafts come out at least that good, and doesn't call a craft worth it on a result few of them reach.
  Profit crafts lists a craft only on a result at least half of its crafts reach.
- **Big crafts take less memory.** The list of every possible move was held twice while a craft is worked out, and each move in more room
  than it needs. A six-mod Greatsword with the Fracturing Orb and the Omen of Whittling went from 3.5 to 3.1 GB at its most. The plan and its cost are the same.

### Fixed

- **Pasted items are read right more often.** We pasted 1,090 real Rares and tens of thousands of made-up items in both copy
  formats and nine languages, and fixed what came out wrong: Item Rarity as a prefix and a suffix in one line, two-line mods whose
  lines stand apart, an Essence of Enhancement's mod, mods above the item's level, resistances raised by an Alloy, a skill from
  a Bloodvial, Energy Blades, and a belt's flask charges (their five tiers now show in hundredths).
- **Trade links find only items you can use.** No more mirrored or sanctified items, lower tiers a catalyst made look higher, or items to
  fracture whose mod can't be locked. Traps can be searched, "reduced Attribute Requirements" is found, and an example base is always
  one that is really for sale.
- **The overlay's part 2 names a low resistance a Flux could have turned.** A Cold Resistance too low for the Fire you asked for was plain
  junk on the card, with the orb for plain junk.
- **Quality on new bases when you start from your own item.** An item at full quality already now gets a card saying to raise each new white
  base its plan starts over on: they were in the cost and nothing said so.
- **Quality after your own ring is set aside.** A ring the plan sets aside no longer lends its quality to the new white base in the first
  step (it said about 6 catalysts where it takes 12, or had no first step at all).
- **Every new base's catalysts are counted when a plan uses the Omen of Catalysing Exaltation.** The first step says to raise the base's
  quality before its mods, but the cost left out the catalysts on the bases the plan throws away. They are now in the cost, in "What to buy"
  and in the choice of plan, so some ring and amulet crafts say more: one went from about 1.9 to 3.2 div.
- **A fractured mod that is also crafted.** A pasted item's "Fractured Crafted" mod (or a crafted one copied with Ctrl+Alt+C) was read
  as an ordinary rolled mod, so the plan could put a second crafted mod on, such as Essence of the Abyss's. It now counts as
  the item's one crafted mod.
- **Bases with a Bloodvial's mod.** "Start from a bought base?" now lists a mod only a Bloodvial makes, like Engulf In Darkness, as a base
  bought already fractured. Every base bought fractured is also worked out as one whole craft, which often costs less than one
  side at a time.
- **The in-game overlay follows your item.** After Ctrl+Alt+C nothing happened: the overlay app never saw the copied item. The app is
  fixed; players need its next download for this.
- **A pasted weapon's Accuracy and Critical Hit Chance are read as the two mods they are.** Printed one above the other, they were taken
  for the one mod a Celestial Alloy gives, whatever their numbers. So were a wand's or staff's Mana and spell levels. The plan
  then started from an item with a crafted mod you don't have, and without two that you do.
- **Crafts with junk on the item are priced closer.** The plan read a wanted mod as a little too rare once junk mods were on the item,
  so it stated up to 7% more than the craft costs to play. Seventeen plans played out now sit within 2%.
- **A bone that always shows the mod you want says to keep it.** With a boss omen on a quiver the card said "Keep any of them: it costs the
  same", or nothing.
- **Fracture first's step 0 costs less.** It uses the Fracturing Orb on any item with your mod and three others. Before, it could take a mod off
  an item that was ready for the orb. On the crafts we checked, step 0 is up to 7% cheaper and never dearer.
- **"Buy this item instead" asks for the right item with Serle's Triumph.** The search counted the rune's extra suffix slot on every
  listing, so it could find items without the other suffix your plan needs.
- **A base bought for the Fracturing Orb may hold only three mods.** The orb's card now says to use Exalted Orbs until it has four.
- **Buying a base to fracture finds the right bases.** The searches listed items with another mod already locked, and items whose number was
  two mods added up, so "Fill in the price" came out too low. The search for a Magic base with only your mod found nothing at all. "Buy this item
  instead" searches the same way now.
- **Links to big plans open without crashing the page.** A Best items plan took up to 2.8 GB of memory and about 22 seconds to open. It takes
  about 0.9 GB and 8 seconds now, and shows the same plan and cost. Saving one takes less too.
- **"Save price" works on every bow and quiver.** It refused a craft with the chance for an additional arrow on it.
- **Fewer crashes on phones.** A phone or tablet works on one part of a craft at a time. It could run four at once and run out of memory.
- **A pasted item with Spirit and Mana, or one side already done, is planned right.** "+39% Spirit, +65 Mana" was read as three mods, and an item
  whose one side was finished by an essence was split in two and drawn without its other mods.
- **A pasted item with a resistance made by an essence can use a Perfect Flux again.** Gloves on a dear base went from about 950 to 610 ex.
- **Part 1 can end with a low roll of a mod part 2 wants, and its card now links to the right next step.** It opened a card for plain junk.
- **Catalysing Exalted Orbs count the junk already on an amulet better.** Some amulets cost 1–2% more.
- **Step cards in other languages** show mods without a number, base lines and the list of every outcome in the language you picked.
- **Starting over in part 2 costs what it really costs.** Doing part 1 again leaves the same junk as the first time, and the plan counted a
  clean item each time. An Acrid Wand read 2.2 div and takes about 2.8, with 9 in 10 done for 5.5, not 3.5. Most crafts move by a few in 100,
  up or down; crafts whose part 2 never starts over do not move.
- **Crafts that socket Serle's Triumph last cost what they really cost.** Part 2 was priced as if part 1 left a clean item. It now counts the mods
  part 1 leaves on it, and says so on the page. These crafts read 1% to 39% dearer on the four we tried.
- **The same goes for big crafts that use a Fracturing Orb.** How often part 2 starts over could not be counted there, so its price was
  left too low (up to 5% on the crafts we tried). A plan saved before keeps its old price until it is solved again.
- **Jewels made in two parts cost what they really cost.** Where part 1 ends with "+1 Suffix Modifier allowed", part 2 now counts it and has its
  steps. A Ruby made suffixes first read 68 div and takes about 168.
- **The overlay on a wrong orb.** An item that is off the plan in part 2 says so. It read "Done", with the next card still open. A low roll left by part 1 gets
  the right orb, and an item only a Flux finishes is found.
- **Bone cards list what to pick in the right order**, with no line after "anything else". With the Omen of Whittling in the plan, they say which junk to
  keep by its modifier level where that changes the cost.
- **The recipe view of a long plan no longer freezes** when you press a link or scroll to another step.
- **A pasted item that is already finished says so**, and one the plan sets aside at once no longer reads "Starting from your own item".
- **Step cards in other languages** have no English left on the item box, the quality line and the fixed recipes. On a phone, an orb's explanation stays on the screen.
- **The craft library no longer lists one craft twice.** Two players who asked for the same "any 1 of" groups, or total
  resistances, in a different order counted as two crafts, so it showed as two cards alike or not at all.
- **Lightning Damage on weapons.** A Lesser Essence of Electricity (1 to 13–19) counted as any tier of it, so a bow, spear, dagger, one-hand
  sword or mace asked for a high tier was planned far too cheap. The better Essences, which do add the lower tiers, are now offered on every weapon.
- **The quality of every new base counts when the plan chooses its way.** A pasted full ring went from 2.1 to 1.2 div, and a white ring from
  7.7 to 4.5: the page had picked a way that throws many bases away, each with its own catalysts.
- **A plan that uses a Flux shows as wanted only the resistance that counts**; the other one reads as junk.
- **A card whose orb can only add to the other side says so** ("Fill prefix slots") instead of naming a mod that orb can't add.
- **An item that only needs a Flux shows that step.** It had no step, and Start crafting did nothing.
- **NEW sits on the mod that landed** when an item holds that mod twice.
- **The finished item, the quality step, the recipe view and six Perfect Essences** are fully in your language.
- **A craft in two parts counts what part 1 may leave you.** A mod part 1 did not ask for can be one part 2 wants, and the cost
  counted it as junk. The ten two-part crafts we measured now read 1 to 18% less, closer to what the items part 1 really makes cost to finish.
  A Chaos Orb's new junk is now counted at that orb's own odds, junk already on the item as unable to roll twice, and a low roll of any mod of an "any N of" as in the way, which moves such a cost by up to 1.4% more.
- **"Go on to part 2" opens your finished item when an essence made one of the mods.** With any 2 of Fire, Cold and Lightning Resistance, a
  Fire from an essence, a rolled Lightning and the Life for part 2 opened a card with another orb to use.
- **An item with a wanted mod already fractured is planned as fractured.** The plan could take that mod for one that can still come off.
  Its cost moves a little: gloves went from about 102,500 to 104,500 ex.
- **An item with a resistance made by an essence is no longer read as another item.** It could say "your item already has every mod" with a mod
  still missing.
- **A bone's pick list puts a low roll of a mod you still need last**, since it keeps that mod off, and names a mod that counts as junk only where it does.
- **The step after an Omen of Whittling names the right next orb**, and a long plan says "you are done" only on its last step.
- **No move is skipped on the step cards of very big plans.** Past 5,000 items a result could name one move and link to a card several
  moves on, so a desecrated mod seemed to vanish. Every result now opens the card of the item you hold.
  The in-game overlay finds the card of a rare item there too, and typing a price no longer sends you back to part 2's first card.
- **A rare low roll from a bone is drawn on its result.** On plans of over 5,000 cards it was drawn with nothing new, and said to
  start over where the plan tries another orb first.
- **The library card of an "Anything except" craft says what its plan says.** It read the mods part 1 leaves as junk, so it was too dear.
- **A card counts "any 1 of" once in its number.** An item holding both mods opened part 2 on card 3.1, over "1 of 2 wanted mods".
- **A resistance you didn't ask for reads as junk on a step card** once the one you asked for is on the item for good. A ring wanting Mana and
  Chaos Resistance drew Fire, Cold and Lightning Resistance as mods you want, with up to seven results where one says it.
- **The "why" boxes of part 1 say "to finish part 1".** They said "to finish", over the cost of that part alone.
- **"Show the whole plan" and the links like it are easier to tap** on a phone.
- **"Recipe" and "Show the whole plan" open in seconds on a plan with thousands of cards.** One froze the page for over a minute.
- **With the keyboard, Tab goes on from the card you just opened,** instead of going back to the part you had finished.
- **A library card names the total resistance a craft asks for.** A player's craft wanting "at least 30% Fire Resistance" was listed
  without it: a ring wanting Mana and that read as Mana alone, at the whole craft's cost, and one wanting nothing else was not listed.
  It is a line now, "Any 1 of these", with each mod that gives the resistance and its tier, and the search finds it.
- **An item you paste is not priced dearer than starting over.** A Rare's plan now weighs Essences on the new base it can be set
  aside for (boots went from 299 to 82 ex), and an item with a crafted mod you don't want can be set aside too (2,919 to 87 ex).
- **A pasted item that is set aside at once has its step cards**, from the new white base, and its own quality is not raised first.
- **"What to buy" lists the Flux** a plan finishes a resistance with, as often as a craft uses one.
- **The base's quality is counted where a plan almost never uses it up.** A ring whose plan plays the Omen of Catalysing Exaltation
  once in two hundred crafts was told to raise its quality twice, with only one in the cost.
- **"Any 2 of" crafts give two different mods.** A rolled Fire Resistance and an Essence's Fire Resistance counted as two, so part 1
  ended one short and part 2 paid for it again. These crafts cost a little more and take longer to work out.
- **"Any 2 of" step cards name every mod that counts.** A card said it aims for Fire Resistance when Cold and Lightning count just as
  well. A second copy of a mod you have is called that ("Junk: second Fire Resistance"), and an orb that can only add your
  lost Life no longer says it aims for a resistance.
- **Part 2 of some "any 2 of" crafts was priced too low.** It was counted from a clean item instead of the one part 1 leaves: a belt
  with Life and two of three resistances says 529 ex for part 2, not 469.
- **A card no longer says "use the same orb again" where the next move is another one**, on some jewels, rings, helmets and amulets. With
  the Omen of Whittling, two cards that show the same item say how low its junk mods sit.
- **"Buy this item instead" finds items with the Essence of the Breach's quality mod.** It told you to skip every one of them.
- **The overlay picks the right card** for a low roll of a mod you want, with the Omen of Whittling, on jewels, and in part 2 of
  "Anything except mods I don't want". Undo takes part 2's cards back too, and the page no longer scrolls back to an older card.
- **More of the site is in your language**: why a craft has no plan, the plan map, the recipe view, and the notes round the step cards.
- **On a phone, the results of "Show the whole plan" use the whole width.**
- **An Essence and a Flux for the same resistance are weighed against each other**, from a white base and from an item you own. A belt went
  from 441 to 200 ex and an amulet from 187 to 45. These crafts take longer to work out.
- **A bone card no longer says to reroll the mod it tells you to pick.**
- **The overlay no longer calls an item done with one of its two Rarity mods missing**, opens the right card for a rolled resistance beside
  an Essence's, and says when a plain copy fits two tiers. A tall card's step number no longer hides under the strip.
- **Tries made after a start over are said apart** from the tries of the cards you are on.
- **A pasted mod marked "(crafted)" uses the item's one crafted mod.** The plan could add a second one, which the game refuses.
- **After buying a half-made item, the total counts what is still to pay:** the quality of each item you buy, white bases only while
  the plan still uses them, and Serle's Triumph only while it is not in the item. Fracture first counts fewer Exalted Orbs too.
- **"Anything except mods I don't want": part 2 counts the okay mods part 1 left on the item**, so its cost is closer to what you pay.
- **Step cards name each mod one way.** A low roll says it blocks yours only when it does, a second copy is junk everywhere, and
  Rarity of Items says prefix or suffix. Low rolls, Whittling notes and Hinekora's Lock cards are in every language.
- **The overlay follows more items:** a new white base after your own item is given up, mods from a rune, corrupted items and copies in
  other languages. Step 1.1 is in view when it opens.
- **Part 2 no longer tells you to throw away a good item.** When an Annulment left exactly your part 1 item, the card said to start over.
- **The move that ends part 1 shows every item it can leave,** not only the likeliest at 100%, and "Go on to part 2" opens the one you got.
- **An essence's card names the mod that essence makes.** On crafts with a Flux or "any 1 of", Grounding could show Cold Resistance.
- **Fracture first with a part 2 on the locked side:** a mod for part 2 is no longer called junk.
- **The overlay on a fracture-first plan** goes through the lock-in steps instead of skipping them, and follows items with two copies of a mod.
- **Mods are said in full:** a resistance a Void Flux can turn shows how high it must be, "Adds X to Y" keeps its words on a low roll, and
  two mods of one family show their numbers.
- **"Anything except mods I don't want" and jewels with Potent Liquid Contempt** count the wanted mods and slots right.
- **Lock cards** name the Adaptive Alloy, give each list's chance, and are said in your language.
- **Looking at the recipe and coming back** keeps the step you were on.
- **"About N tries" is right again.** On crafts that go round adding and removing mods, a step card could say billions of tries.
- **"Go on to part 2" opens the item you hold.** With a second copy of a resistance on the item it opened "Your finished item", though a
  wanted mod was still missing. It also works on an item part 2 has no plan for, and says why.
- **One orb is drawn making one change.** On "any 1 of" and Flux crafts, a result could show two or three mods changing at once. Mods
  the plan treats alike are now named together: "Fire or Lightning".
- **The recipe view matches the step cards.** Its results say which wanted mod landed or was lost, "Item lost" is only said when it is,
  one card says "you are here", and the step list keeps both parts and scrolls to the step you read.
- **Jumping to a step shows the top of its card,** on phones too.
- **The overlay follows your item into part 2,** says when starting over is cheaper, goes back to the item you copy after a click, and
  counts mods from a Perfect Essence.
- **Your own item keeps its real rolls** in part 2, the recipe view and the overlay.
- **Starting from a bought item:** every part lists what to buy, and "Sell it?" counts the new cost.
- **Fracture first:** "What to buy" lists the orbs that roll the mod, and locking the wrong mod says to take a new white base.
- **Hinekora's Lock cards** no longer say both moves can give the same result when they can't.
- **A craft with no plan** is no longer called too big to work out in time.
- **An owned item with a fractured mod you don't want is no longer priced as if that slot were free.** Where starting over on a new
  white base is the cheaper way, the plan now says so and counts the new base. It used to craft on around the locked mod as if it
  were gone: a ring with its one spare suffix locked read 3,737 ex where the craft costs 3,850.
- **A jewel's first part no longer uses up a slot its second part needs.** The plan could use Potent Liquid Contempt there, whose
  locked mod left one suffix slot for two suffixes: a craft nobody could finish. Some jewels read about 1 div dearer for it.
- **A Flux is counted once in a two-part craft.** When part 1 ends on another resistance, the total paid for the Flux in both parts.
  These crafts now read the price of up to one Flux less (about 33 to 42 ex on the ten measured); the steps are the same.
- **A Flux waits until after part 2.** When part 1 ends on Cold or Lightning Resistance and you want Fire, the step cards no longer say to use
  the Flux right away, and "Go on to part 2" always opens the card for the item you hold.
- **The strip at the top counts only the mods you named.** With "Anything except mods I don't want", a helmet that asked for Life read
  "Mods asked for: 17", every okay mod counted. It now reads "Mods: 1, plus any okay mods", or "Any okay mods" when you named none.
- **Potent Liquid Contempt and Ferocity no longer promise "50/50".** Their step card said so even when one side of the jewel is full,
  where the results under it have other odds. It now says the mod goes wherever there is room, and each result keeps its own chance.
- **Potent Liquid Contempt shows its three results apart.** On a jewel, the result the plan goes on with was added to the one that
  starts over, so the card read about 67% for a start over that is about 33%. Later cards draw its "+1 Modifier allowed" mod as locked.
- **"Buy this item instead" names only mods you asked for.** With "Anything except mods I don't want", a helmet that asked for Life
  could be offered with Mana, because the plan's essence gives it.
- **Going on to part 2 with a mod you kept opens the right card.** A ring that only a Flux still had to finish opened the card of
  another one, with a low resistance in place of its junk suffix. It now opens the finished item.
- **A finished part calls a leftover low roll plain junk.** Its result said "Junk: low Lightning Resistance (blocks yours)" with your
  Fire Resistance already on, and part 2 then said "Junk suffix" for the same mod. Nothing is blocked there, so both say "Junk suffix".
- **Your own item keeps its real rolls past the first step card.** A +105 Life read as "+(80–99)" from the second card on. As you
  click through, each card and the finished item now show your roll until a move may have changed that mod; after that, the range.
- **A Bow or a Spear can be planned for "increased Attack Speed" with more while your Companion is near.** The planner stopped on
  an error for this Desecration modifier, so every craft that asked for it had no plan.
- **"Fracture here?" no longer argues with the plan.** It compared the orb with finishing the item as it is, never starting over,
  even on a card where the plan starts over for less. It now shows only when the orb saves on the plan itself, says to use it
  instead of the card's own move, and stays away from a card whose move is the Fracturing Orb.
- **"Steps X–Y together" counts every try of a long craft.** It stopped counting after 600 moves: a craft of about 268 tries said 238.
- **A step card says why an item is lost, and only what its move can do.** It could blame a mod the bone had taken off, or leave the
  lost mod out; a bone on the suffixes no longer "aims for" a prefix; offers that all end in a start over are no longer ranked.
- **An owned item's fractured mod keeps its own roll on every card**, and a sure result reads 100%, not ≈100%.
- **A saved plan opens as it was saved after the divine rate moves.** With the base's price typed in divine, a shared link or a
  library craft was worked out again a day later instead of showing its plan.
- **A mod with two numbers shows both.** "Adds X to Y Fire damage to Attacks", tier 1 "25–29 to 37–45": the form, the library, Best items
  and Mod weights kept the lowest tier's second number ("Adds 25–29 to 3").
- **Mod weights reads right on a tablet or a small window**, where the names had vanished. "Plan a staff craft" opens a staff, on the
  base and item level you picked, and a best tier your item level can't roll is marked in the table.
- **Simulator: Reset can be undone.** Undo after Reset, or after a new base or item level, brings your craft back.
- **Simulator: the odds say what your omen does.** With the Omen of Greater Exaltation each modifier shows its chance to be one of
  the two, an Orb of Annulment shows the chance it takes a starred modifier, and chances resting on a weight nobody publishes
  are marked ≈.
- **Simulator: what you spent lists omens apart**, at their own price. An essence says what it adds before you use it, the
  Essence of the Infinite names its attribute, and its tier reads the same in the odds as on the item.
- **Simulator: a Greater or Perfect Chaos Orb that could add nothing is refused.** On an item under its own level it took a
  modifier off and added none.
- **Simulator: "Needs a higher item level" lists only what a higher level would really add.** With an omen for one side, a full side or
  a modifier of the same kind already on the item, it also named modifiers the orb could not add at any item level.
- **The craft library prices a craft at the quality its player asked for.** A ring wanted at 60% quality and the same ring at the
  usual quality were one card, with the usual quality's cost. They are two cards now, each with its own cost.
- **Simulator on a phone:** the omen, essence and bone boxes fit the screen, a bone's three modifiers come into view, and "Share this
  item" is there. Everywhere: the gold button stays readable under the mouse, the base list is complete, F works after you
  pick an omen, and a damaged link says so.
- **A base you buy already fractured starts with a card that takes its other mods off.** The Orbs of Annulment for it were in the
  cost, but on no card and not in "What to buy".
- **"Start from this item" starts the page from that item.** It still said "Starts from a white base", told you how to prepare one
  and opened part 1. The parts you skip are now folded, and "Start crafting" opens the step your item is on.
- **Asking to keep the Mark of the Abyssal Lord gives a plan you can follow.** The next Desecration always replaces the Mark, but a
  plan told to keep it used a bone as if the Mark stayed, often with an omen the game refuses there. A ring that keeps its
  Mark and Life and wants Fire Resistance was stated at about 2,330 ex in our check and really costs about 2,930. Only crafts
  that list the Mark as a wanted modifier change.
- **A plan stops once your item has every mod you want.** With an essence as one of the ways to a mod, a low roll of the same mod next
  to the essence's own one kept the plan crafting, even with a free slot for it. It now counts as any other unwanted mod, so those
  crafts end sooner and cost less, most of all a first step that wants one resistance.
- **Liquid Emotions are used on a jewel with a full side.** With two prefixes and no suffix to remove, the plan never offered a prefix
  emotion, though one of the two prefixes has to be what it takes off. Some jewels cost far less: one Ruby went from 47 to 9 ex.
- **Your item's own fractured mod is on every step card**, in gold, wanted or not. An unwanted one was missing from the cards, so
  "Suffixes 1 of 3" read one too few.
- **A plan for your own item that starts over has a button.** "Start over on a new base" opens the plan from a white base. In the
  recipe view, a later step's start over now opens card 1.1, not that step's own first card.
- **Omens and Essences go by their full names** on the step cards: "Omen of Dextral Necromancy", not "Dextral omen"; "Essence of the
  Body", not "Essence".
- **A mod an Essence made in step 1 keeps its numbers in step 2.** "30% increased Movement Speed (essence)" turned into "20%".
- **A roll that blocks a mod with only one tier says so**: "a different mod that blocks" it, not "below your tier".
- **"If the suffix marked 'for step 2' is one you want" names only mods that roll could have landed**, not ones only a bone or an
  Essence gives.
- **"Show the whole plan" stays on** for step 2 after "Go on to goal 2".
- **Fracture first says how many Exalted Orbs your item needs**: "until it has 4 mods (1–2)" where the roll can end on different items.
- **A mod keeps its tier from a card to its result.** A tier 3 mod an Essence can also give read P3, then P1.
- **An "any 1 of" choice counts once on the step cards.** An item with two of the choices and nothing else read as finished, and
  the link to part 2 opened "Your finished item" with a wanted mod still missing.
- **Every "Start over" on a step card has a button**, and in step 2 it takes you back to card 1.1. Some only told you to look for
  a plan that wasn't on the page. The card now says starting over is cheaper than fixing the item, not that the item is lost.
- **Step cards draw the item a finishing move really leaves.** A craft for "any 1 of" several mods could show four prefixes, or a mod
  you never had; "Go on" could open a card for another item; an Essence's own mod read "Any mod"; an Orb of Alchemy kept the old mods.
- **A finish that needs a Flux says so**: "Next, use Blazing Flux, then done!", with the resistance your item has at that point.
- **Losing the green (desecrated) mod is its own result on a step card.** It was drawn as one result with losing plain junk, so half
  the time "continue to" led to a move your item couldn't take. The mod that goes is the one struck through.
- **A finish names each mod that can finish it.** With a Flux in the plan, the card showed only Fire where Cold, the one you asked
  for, could land too. Each is now a result of its own, and the note tells you to keep the one that needs no Flux first.
- **A plan with a Flux never shows one orb adding two mods.** Where the plan treats two resistances alike, the card names both.
- **A step card's heading is about the item on it.** It could say it aims for a mod the item already has, or count one too many.
- **"No suffix slot left" is said only when that roll took the last slot**, and "Only one suffix slot left for two mods" when that
  is the trouble.
- **"Keep the first of these on offer" names the mods you can be offered**, with their numbers, and says when the rest cost the same.
- **The Omen of Whittling's cards** no longer list one result twice, and say how low the desecrated mod sits, so you can tell what the omen takes.
- **A Forgemark or a Bloodvial that misses** marks the locked mod it made as new, not one of your old ones.
- **Only one mod is green on an item** that has an Essence's mod and a low roll of the same mod from a bone.
- **"See your finished item" shows the item you finished**, its other mods included.
- **A mod a Fracturing Orb locked is always gold**, one you didn't want too, and the orb's results are translated.
- **A Fracturing Orb that locks the wrong roll says so.** The orb picks its modifier at random, so it can lock a low roll of one
  you want. That result read "The Fracturing Orb locks +#% to Lightning Resistance", like the lock the plan hopes for, next to
  "start over". It now says "locks the low roll of", and an unwanted modifier that is in the way is called unwanted. No plan
  or cost changes.
- **A simulator link keeps an item with two gold lines.** After a Fracturing Orb and a Perfect Essence of the Breach, whose modifier
  comes fractured, "Share this item" gave a link that opened a white base instead of the item.
- **A pasted "Heavy Crown Mace" is read as the mace it is.** A Magic item's name starts with its prefix's word, and "Heavy" with a Crown
  Mace also spells the helmet Heavy Crown, so the paste loaded a helmet and read none of the mace's modifiers.
- **The modifier search finds "+1 to Level of all Skills" when you type it with its number.** Some modifiers only ever have one
  value, like that one on an amulet or a Perfect Essence's "30% increased Movement Speed" on boots. Typed as the item prints them,
  the search listed the similar modifiers and left out the one you typed.
- **All-attribute body armour is priced right.** Six of its prefixes are different kinds of one modifier (armour, evasion, energy
  shield), and an item holds only one of them. With two unwanted prefixes on the item, the plan counted that one twice and
  read a wanted modifier as certain, or left the other five in a Desecration's offers. Wanting Spirit and Cold Resistance
  was stated about a quarter under what the plan really costs; one wanting Spirit and Life now follows a plan about a
  third cheaper to play. Other items move little: 3% at most in the crafts checked.
- **A pasted item's fractured modifier is no longer merged with the line under it.** A bow with a fractured Physical Damage
  above a plain Accuracy Rating read as one fractured "Physical Damage and Accuracy" modifier, so its plan kept the wrong one.
  The same goes for a desecrated or crafted line beside a plain one.
- **A result that clears the way says so.** When an orb took off a low roll of a modifier you want, or one that blocks
  it, the step could say "nothing you need". Two such results could also share one line, with their chances added
  together and only one of the two items shown. Each is now a result of its own that names what came off. Two items with
  an unwanted modifier in the way on different sides no longer share a step card. No plan or cost changes.
- **A Profit crafts price is "confirmed" only by a player who priced the same item.** Prices for different tiers of one craft
  were counted together, so a price only one player had checked could read "confirmed by 2 players".
- **A plan costed again at today's prices shows its steps.** After a price update, such a plan read "At most X" and "stopped
  before it finished", with nothing to follow. The steps were there all along: they are shown now, and the page says what the
  cost is.
- **The page no longer freezes when a step finishes.** Getting a big plan ready for other players held up scrolling and every
  button, "Fill in the price" too, for about five seconds on a two-handed sword with six modifiers.
- **A big craft with the Fracturing Orb takes less memory.** The last part of the solve ran while finished parts still held
  their tables. They are now let go first; the plan and its cost are the same.
- **A Bloodvial or Forgemark that finishes a goal draws the item right.** The junk mod it was put on is gone from the result, and
  the new mod is gold (fractured). The junk mod used to stay beside it, and the link on to the next goal read it as still there.
- **Trade searches include the mods 1.0 added.** "Your Sand Disks are Vampiric" and about 145 other wordings (Bloodforged,
  Desecrated, jewel, dagger and spell damage mods) were left out of every "Search on trade" link. A weapon's Critical Hit
  Chance is now looked up as the weapon's own too; it was searched only as the global one.
- **A library card counts the quality of every new base, as the plan it opens does.** A card priced at today's prices added the
  quality of the first base only, so a craft that goes through many bases could read far cheaper on its card than once opened.
- **Reaching a step again takes you back to it.** When a roll led to a step you had already been on, the path added it once
  more (1.2, 1.3, 1.2, 1.3), so Back only walked the loop again. It now returns to that step's place on the path, with the
  later steps still ahead under Forward. A result that says "use the same orb again" answers a click too: the card plays again.
- **The quality of a two-step plan is counted on every new base it uses.** When the second step starts over, it makes the first
  step's item again, with all the bases that takes. The page counted those once instead of every time, so the quality and the
  plan's total could read far too low: a bow wanting Tier 2 Fire Damage and Critical Hit Chance on a cheap base uses about 169
  new bases, and was counted at about 24.
- **A Breach Ring with the Essence of the Breach is taken to 60% quality, not 50%.** A Refined one goes to 65%. Rings listed on
  trade show both, so the finish now counts the catalysts all the way there. Before an Omen of Catalysing Exaltation the plan
  fills to 40% at most: more quality doesn't help the omen, and it uses all of it up.
- **An item that already bears the Mark of the Abyssal Lord is planned from its next Desecration.** The bone replaces the
  Mark, but on an item you hold it was planned as a bone beside it: steps the game refuses (a Necromancy omen on a marked
  item), or a costly plan that took the Mark off first. A wand with Cast Speed and the Mark, wanting a desecrated prefix,
  showed about 1,190 ex and now shows about 320.
- **A pasted ring or amulet with catalyst quality is read at its real tiers.** Quality raises the numbers the item prints: 98 Life
  with 20% Life quality shows as +117, and was read as one tier better than it is. A plan could then call a modifier good
  enough when it wasn't. The quality now comes off before the tier is read.
- **Time-Lost jewels say all of a modifier.** 18 of them (Damage with Swords, Damage with Daggers, Trap Damage, Shade duration…)
  were missing "Small Passive Skills in Radius also grant" or "Notable …", so a pasted jewel with one came up as not read.
  Their odds and numbers are as they were.
- **More pasted lines are read.** A base's own line ("25% increased Melee Strike Range with this weapon") and a rune's ("Can have 1
  additional Crafted Modifier") are known to be no modifier when a copy lost their tags. This page's own "or better", a list
  joined with arrows, "all physical skills" and "20% of damage recouped as life" are read too.
- **The overlay knows a desecrated or fractured modifier that is in the way.** A modifier that stops one you want (a ring's
  desecrated "+Strength and Intelligence" when you want Strength) was read without its desecrated or fractured mark. The
  overlay then showed the card of an item that can still take a bone, or said the item was not in your plan, even for the
  item the plan started from. It lands on its own card now.
- **An item with an unwanted essence modifier is priced right.** An essence's modifier never stops a rolled one of its kind,
  but on an item you hold it was counted as if it did, so the modifiers you want looked likelier than they are and the cost
  read too low. It mattered most with free slots, where that modifier may stay: at our test prices, a shield with Life
  still to roll showed about 51 ex for a craft that takes about 71, and now shows 72. An item holding one essence's modifier while you want
  another's was refused; it now gets a plan that takes the first one off. The overlay follows both, and an item bearing the
  Mark of the Abyssal Lord you didn't ask for.
- **A jewel plan no longer uses a liquid emotion the game would refuse.** A jewel holds one crafted modifier at a time. A
  jewel you pasted that already had one, or the second step of a jewel craft, was planned as if it had none, so the cost
  read too low: a Ruby with Attack Damage and Warcry Speed showed about 930 ex for a craft that takes about 1,880. Plans now
  take the first one off before using another emotion, or save the emotion for the step where it helps most.
- **The simulator no longer goes blank on a translated page.** With the browser's own translation on (Edge, Chrome), a few
  clicks could leave the simulator empty until a reload. The other pages were already safe.
- **A pasted jewel keeps its "+1 Suffix Modifier allowed".** The modifier Potent Liquid Contempt adds (or "+1 Prefix
  Modifier allowed") was marked as not read, so the plan was the one for a jewel without the extra slot, and a third suffix
  was dropped. Both are read now. In the overlay, a jewel holding it, or the one of Potent Liquid Ferocity's two modifiers
  you didn't ask for, lands on its own step card instead of a look-alike's.
- **Plans no longer take off a modifier the game has locked.** Since 1.0 the Essence of the Breach's "+20% to Maximum
  Quality" and the "+1 Prefix/Suffix Modifier allowed" from Potent Liquid Contempt arrive fractured, so nothing removes
  them. Plans still used Chaos and Annulment Orbs on them, so some costs were too low, and an item already holding one
  read too dear. A jewel you hold with the extra slot now gets a plan that uses it. The simulator locks them too.
- **A Flux no longer finishes an item it can't.** The game never changes a fractured modifier, but a ring with a fractured
  Cold Resistance was called finished for the price of a Blazing Flux when you wanted Fire. With every other slot to stay
  empty, a second resistance you didn't ask for now has to come off too. An item that only needs the Flux now names it,
  and the card says a Flux changes one resistance picked at random, as it does since 1.0.
- **An Orb of Alchemy can follow a Magic item.** The orb takes a Magic item too and replaces its modifiers, but plans only
  used it on a white one. Now a plan can Transmute and Augment first and use Alchemy only if the roll misses. An
  Expedition Tablet with two wanted modifiers comes out about a quarter cheaper. The simulator allows it as well.

- **Seven more Bloodforged modifiers.** Shields, bucklers, foci and sceptres can now be planned with a Bloodvial ("+#% to
  maximum Block chance", "+1 to maximum number of Summoned Totems"), and two-hand swords gain "Your Sand Disks are
  Vampiric". A two-hand sword's Bloodvial therefore has four possible results, not three, so those crafts cost more.

- **More pasted lines are read.** A numbered list copied from a mod database ("1. #% increased Physical Damage (Local)") is
  read line by line, "# to Level of all Attack Skills" included. An anointed passive ("Allocates Doomsayer"), a belt's charm
  slots and a bow's reduced Projectile Range are known to be no modifier when a copy lost their tags.

### Added

- **Fracture first now tries every modifier it could lock.** It used to lock only the rarest one. Your first plan shows as
  soon as before; the other locks are checked after it and the cheapest is kept. Boots with five T1 modifiers dropped from
  about 168 to 128 div. With the Fracturing Orb on, a big craft's full check takes about 20 to 35% longer.
- **Buy step 0 instead of rolling it.** When a plan starts by locking a modifier in, step 0 now gives three ways to get that
  item: roll it yourself, buy a base with the modifier and fracture it, or buy one already fractured. Each has its trade
  search and a price box, and says the most a base is worth. "Use this for Step 0" puts the cheapest in your plan at once.
- **Find bases to fracture.** Under a plan's cost, "Start from a bought base?" lists the modifiers you want that you can buy a
  base with, and what rolling each yourself costs. Put in the prices you find (each has its trade search), for a Magic base
  with just that modifier or one already fractured. It works out the whole craft from each, fractured first or not, says
  which to buy, and puts that plan on the page when you ask. Shared links still open the plan from a white base.

- **Fill in trade prices with one press.** With the new browser add-on, every trade link has a "Fill in the price" button
  beside it: a new base, a half-made item to buy, "Sell it?", tablets and Profit crafts. It runs that one search and puts
  the average of the 5 cheapest listings in the box. You can still type over it, and it never searches by itself. The
  add-on is for Chrome and Firefox on a computer, on the Tools page once the stores list it.

- **Craft by the mods you don't want.** Under "The other open slots", pick "Anything except mods I don't want" and cross
  out the ones you'd throw away. Everything left is okay, from the tier you set, for all of them or one by one. The plan
  fills those slots with any okay mod, and a list under it says which rolls are okay. It takes seconds, however
  many mods you leave okay. The cost is an estimate, usually within 10%.

- **Bones on a full item.** With no room left, a bone takes a random modifier off before it adds its own, so a full item
  needs no Annulment first. Plans now use it: with an Omen of Sinistral or Dextral Necromancy the modifier comes off that
  side, which costs far less than the Annulment omens. Whether that is the cheapest way depends on the day's prices. The step
  card shows what came off and what was added, and the simulator plays it too.

- **The search and the paste box understand your own words.** Search "max hp", "phys dmg", "es" or a misspelt "resistence" and
  the modifier shows up. A wanted or held item can be pasted from a trade listing, a chat message or a list you typed
  ("+100 life, fire res"), not only from the game's own copy. Jewels and quivers no longer leave their help text unread.

- **Mods in every language.** Chinese pages now show mods, items and currency in Chinese, and the search takes it. The
  other languages gain about 200 mod lines each that showed in English. An item or a single mod line pasted in any of the
  site's languages, or Traditional Chinese, is read whatever language the page is in.

- **About ten more mods read in your language.** "#% increased Spell Damage per 100 maximum Life", "Recover #% of maximum
  Life when you expend at least 10 Combo" and others with a second number stayed in English on the German, Spanish, French,
  Portuguese and Russian pages (two or three of them on the Korean and Japanese ones). They are now shown, and found by the
  search, in the game's own words. The Runemastered Torment Club's French line has its last word back.

- **One German, French, Spanish or Portuguese mod line is enough.** About 100 lines, such as "20% vergrößerter
  Lichtradius", were left unread on a page in another language when pasted alone. Now every line the game prints is known.

- **More pasted lines are read.** "15% increased Light Radius" is read wherever it stands beside its Accuracy or Mana
  Regeneration, or alone. So are lines ending "— Unscalable Value", "Bears the Mark of the Abyssal Lord" and copies whose
  headers broke over two lines. "Strike Skills" is no longer taken for all Skills.

- **Rings and belts grown on the Genesis Tree are read whole.** Copy one from the game and its spell or minion mods are
  read with the rest. They used to be left out, because nothing on the item says the tree grew it. The overlay knows
  such a ring as your craft's from the first step.
  A tree belt's mana regeneration and a tree ring's Remnant range are no longer taken for a boss's desecrated modifier.

- **A search that finds nothing says why.** Search "movement speed" on a ring and the page says rings can't have it and
  which items can. A word no modifier has, and a pasted item the page can't read, now say what to do instead of showing nothing.

- **A search that breaks tries again.** A step whose solver crashes is worked out once more on its own before the search
  gives up, and a tab opened before a site update keeps working for a week.

- **What your craft will really land as.** You ask for the lowest rolls you'd accept, and most crafts land higher. Under a
  plan's cost, "You'll probably get something better" says how many crafts in ten do, with a typical result beside the item
  you asked for. "See all the odds" shows a worst, average and best case and each mod's chance per tier.

- **No more Sinistral or Dextral omen on the Mark of the Abyssal Lord.** Plans could put the Mark on a suffix, then
  desecrate with Omen of Sinistral Necromancy to get a prefix, which the game refuses. A Desecration on the Mark is now
  planned without either omen, so crafts that leaned on that step cost more than they showed before. A saved plan
  or shared link that holds the old step is worked out again when opened.
  Ten Best items plans in the library (every Starter, and the Strong bow and two-hand sword) were worked out again without it.

- **Desecrating on the Mark follows the item's level.** The new mod's lowest level is now 40% of the item level, which is what
  players' tests found, instead of always 33. Nothing changes at item level 81 or 82. On a lower-level item more mods can land,
  and above 82 slightly fewer.

- **Profit is judged on the average result.** "Sell it?" now takes three trade prices, for the worst, average and best case, and
  compares their average with the cost. Profit crafts lists on that average and shows the spread behind it. A craft that can
  only land one way still takes one price.

- **Skip the start: buy it instead.** Crafting guides often buy a half-made item, such as Magic boots with movement
  speed, instead of crafting it. Under "This craft costs", the planner now shows the two items on your plan that save the most if
  bought instead of crafted, what each is worth ("worth it under 299 ex, then about 54 ex to finish") and a trade
  search for exactly that item. Type the cheapest price you find: it says buy or craft, and "Start from this item"
  opens the plan at that item with the craft's cost counted at your price. The same offer sits on the step card that
  holds the item.

- **Bigger wish lists.** A craft may now name up to 20 separate mods to track (it was 16), so a long "any of these"
  list, such as every mod a build's players wear on a slot, is worked out instead of refused. Such a craft takes long.

- **Genesis Tree belts.** Belts grown on the Breach Genesis Tree roll minion or caster mods no other belt does
  ("+# to Level of all Minion Skills", minion life, spell damage during a flask...). The base picker now lists a
  minion and a caster version of each belt, as it does for rings, with the same note that their odds are estimates.

- **Profit crafts: type the trade price yourself.** Under a solved craft, the "Sell it?" card opens the trade search
  for the finished item; type the cheapest price you see. If it sells for more than the plan costs (the white base
  included), the craft goes on the Profit crafts page for everyone, with its plan and your price, and anyone can type
  a newer price on its row. The price check browser extension and the poe.ninja ladder reading are gone.

- **Fixed recipes can now reach a Desecration with filler.** A bone needs a Rare item, and a fixed recipe used to
  make one only out of mods you asked for, so a craft with fewer than three ordinary mods beside its desecrated one
  (a lone desecrated mod, say) had no fixed recipe at all. It can now roll anything, annul it straight off (the item
  stays Rare) and then Desecrate, as the game allows: "Transmutation, Regal, two Annulments, Desecration" from a
  white base. The plan that reacts to your rolls always could; this is the fixed recipe beside it.

- **A big red "Report a bug" button** at the bottom of every page. It opens our Discord straight in #bug-reports,
  and copies the craft you have open first, so you can paste it into your report. It replaces the footer's small
  "Report a problem" link (a GitHub form) and its "Join the Discord" line.
- **The Fracturing Orb and the Omen of Whittling are now options.** The craft form's "Prices and options" card has
  two new switches, "Fracturing Orb and Forgemarks" and "Omen of Whittling", both **off for a new craft**, so a
  craft is worked out much faster. Turn one on to let the plan use it: it can find a cheaper plan, and a big craft
  then takes longer. Your choice goes into the share link. Links made before this change, and crafts from the
  library, open with both on, as they were worked out.
- **A clearer wait while a big craft is worked out.** The card where your steps will show now has a spinning
  "Calculating your craft..." ring, the step it is working on, how many steps are done, a running clock, a moving
  striped bar, and a plain "Don't refresh or close this tab". From three tier 1 mods it also says roughly how long a
  craft that size usually takes. Refreshing or closing the tab mid-craft makes the browser ask first. The bar no
  longer goes backwards or drops to 0% when the second round starts. "Reduce motion" turns the spin into a slow pulse.
- **A big "Join the Discord" banner** under the planner's heading, with the server's channels and one button to join;
  its × hides it for good. It replaces the small Discord button in the top menu; the footer line stays.
- **Several Forgemarks in one reforge.** The Reforging Bench reforges every marked mod at once, and a plan now does
  too: it can put a Forgemark on two or more junk mods or low rolls and reforge them together, one mark each, so one
  trip to the bench can fix several mods (a test Wand with two low prefixes: about 805 ex down to 33 ex). The step
  card says how many marks and where they go ("Sovereign Iron ×2 (on 2 mods below their tier)"), and the shopping
  list counts every mark. A plan puts marks of one strength on together, and gives the item up when a reforge locks
  a mod it can't use, as it already did with one mark.
- **One key for the in-game overlay: Alt+S.** From overlay 0.3.0, hover your item and press Alt+S: the overlay
  presses the game's copy key (Ctrl+Alt+C) for you and the step cards move to your item. Alt+S doesn't clash with
  Awakened PoE Trade's or Exiled Exchange 2's keys. The overlay also hides while you're in another program, Esc
  hands the focus back to the game, and a tray icon has Settings to change the keys.
- **Back to the overlay view without the browser.** If you leave a plan inside the overlay (the guide, a new craft, one
  of My crafts), "Open this plan in the overlay" now opens it right there. Sent from the browser, a plan goes to the
  overlay that's already open, which from 0.3.0 shows itself over the browser.
- **A small step card in the in-game overlay.** The overlay shows only the step you're on: your item, the orb to use,
  and a tile for each result with its chance and whether you want it. Use the orb, then click the result you got to
  go to its step; Back goes back. Each tile keeps the item's picture, sockets and runes included. From 0.3.0 the
  window is small, with a thin bar to drag it by.
- **The in-game overlay updates itself.** From version 0.2.0 it looks for a new version on our site when it starts
  and every few hours, downloads it in the background, and installs it when you close the overlay. Players on
  0.1.0 see a note in the overlay asking them to download it once more; after that, updates need nothing from you.
- **The site's own Discord.** A Discord button in the top menu and a line in the footer open the PoE Crafting Solver
  server, with channels for announcements, help, bug reports and profit crafts.
- **Every Precursor Tablet.** The Tablets tab now has the Abyss, Breach, Delirium, Expedition and Irradiated tablets
  beside Ritual, Overseer and Temple. Nobody has counted their own modifiers yet, so those odds are assumed and say
  so ("never counted, odds assumed"); the modifiers they share with the first three use the counted odds. They have
  no priced sets on the watch list yet.
- **Three more sceptres.** The Rattling, Clasped and Wrath Sceptres, which come with a built-in skill, are in the
  base list. They roll the same mods as the other sceptres.
- **Bloodforged mods and Bloodvials.** The mod search now lists each base's Bloodforged suffixes, named with the
  Bloodvial that makes them (Komaki for weapons, Eldra for armour, Rithva for rings and amulets, Sevira for belts and
  amulets). A plan reaches one by putting the vial on a suffix and reforging it, on items of item level 65 or more.
  Each Bloodforged mod is taken as equally likely, so these plans are estimates, and a vial is planned only once it
  has a price on poe.ninja.
- **Forgemarks from the Reforging Bench.** With the top search effort, a plan can now put a Forgemark (Crimson
  Iron, Undying Hide and the others) on a junk mod or a mod that rolled too low, and reforge it into a random new
  mod that is locked for good. The step card names the mark and shows its picture. The odds of each new mod are an
  estimate, and a mark is planned only once it has a price on poe.ninja.
- **Path of Exile 2 1.0 game data.** Every modifier, tier and base is now 1.0's: crit on martial weapons is an
  increase of the weapon's own crit, wands, staves and foci deal "more Spell Damage", spell skill levels moved to
  prefixes, gloves roll Critical Hit Chance, shields split into Tower Shields, Targes and Crest Shields, the new
  1.0 bases and modifiers are in, and the removed ones are gone. Where nobody has published a 1.0 weight yet, a
  reworded tier keeps the weight of the 0.5 tier it replaced and a new mod is estimated; plans using them say so.
  Plans and the library from 0.5 are cleared, and an old shared link says which patch it was made on.
- **The whole page in your language, and three more languages.** French, Spanish and Japanese join Korean,
  Russian, Portuguese (Brazil), German and Simplified Chinese. The step cards and plan sentences are now translated
  too, and mod, item, base and orb names read as the game writes them in your language (Simplified Chinese keeps
  English names for now). You can paste an item copied from the game in your language, and the mod, base, library
  and tips searches take your language's words as well as English. Game text from Exiled Exchange 2.
- **No following a plan that isn't finished.** While a craft is still being worked out, the page shows the best
  price found so far and keeps the steps back until the search ends, since the first plan it finds can cost a lot
  more than the one it ends on. In a hurry? "Stop and use the best plan so far" shows that plan, marked as not final.
- **Sockets and runes on the step cards.** A rune you socket now shows on every step card's item, in the socket
  where the game puts it and drawn with the game's own picture for that rune (Serle's Triumph, a soul core and the
  others each look different), with a line naming it and what it allows. A plan that sockets Serle's Triumph last
  shows a faint socket on steps 1 and 2 and opens step 3 with a "Socket the rune" card. The goal box's sockets use
  the same pictures instead of the rune's icon.
- **Clearer step cards.** Each wanted mod is tagged with its side and the tier you asked for ("P2"), every item
  shows its item level and the prefix and suffix slots in use, and a result's item strikes through in red the mod
  the roll took off. Results are tinted by what they do (green moves you on, orange and red set you back) with a
  bar for their chance, the orb says what it does under its name, and the card to go to next is a button.
- **A sound when your craft is worked out.** A craft that takes more than a few seconds ends with a short chime, so
  you know it is done even while you are in the game. The speaker button by the progress bar turns it off.
- **The new 1.0 items: one-hand swords, two-hand swords, daggers and traps.** Pick a Broadsword, a Kris Knife or a
  Clay Trap like any other base and plan a craft on it, with pictures, weapon numbers, essences, bones (not on traps)
  and trade searches. Nobody publishes their roll weights yet, so every cost on them is marked as an estimate until
  the 1.0 data is out.
- **Atlas crafting.** The Waystones page is now Atlas crafting ("Atlas" on a phone), with two parts picked at the top:
  the waystone guide, as before, and **Precursor Tablets**: pick a Ritual, Overseer or Temple tablet and the
  modifiers you want, see them on a card of your tablet, and get what it costs to roll, an average craft's orbs, the
  steps one card at a time, what else is worth selling if it lands (with trade searches and price boxes), and
  whether crafting it to sell pays. It is the full planner's Tablets tab brought onto the main site; the odds are
  Morce Faster's rolling counts, so they are estimates. Old Waystones links still open the guide. The waystone guide
  now shows its total even when an omen has no price today, naming what is left out.
- **A much bigger craft library.** 99 new crafts (111 in all): wands and staves for every element, physical and crit
  weapons, sceptres, foci, quivers, boots, helmets, gloves, body armours, shields, rings, amulets, belts and jewels.
  Each one is worked out ahead of time, so its card shows a cost and opens the plan straight away.
- **Crafting tips page.** What every orb, omen and essence does and the rules a plan plays by, with a search box and
  a button per topic (Crafting tips, in the menu and footer). Each tip for an orb or omen uses the same sentence
  the step cards show for it.
- **The planner says what to do next.** The numbered strip under the menu (1 Where you start · 2 The item you want ·
  3 Prices · 4 Your plan) now lights up the part a click goes to and puts the cursor in its first box, says where each
  part stands (the base, how many mods, "No mods yet"), and a click on the waiting "Your plan" says how to get one. On a
  phone every pill has a short name. "Find the cheapest way" waits until at least one mod is asked for.
- **Save a craft you worked out to My crafts**, beside Share. My crafts explains itself when it is empty.
- **Library cards open from their name and picture**, and the page says it opened the craft from the library (not "a
  shared craft") and takes you to the plan.

### Changed

- **Crafts that weigh Forgemarks are much faster.** Weighing several Forgemarks reforged at once built every way
  the reforge could go even where the plan could never use it (an item you already hold, which can't be started
  over) and repeated work on outcomes that were already lost. A 6-mod Vaal Greaves' second step went from about
  26 minutes to about 4 in our test, with the same plan and cost.
- **Forgemarks come first.** A plan now uses a Forgemark only on an item that holds none of your mods yet: reforge
  bases until one has a good fractured mod, then craft the rest. It no longer weighs a mark in the middle of a
  step, and it puts one mark per reforge, no longer several at once. Both made big crafts take far longer to work
  out (a 6-mod Vaal Greaves' start-over step: over 30 minutes, now 8.5); a few crafts may cost a little more.
- **Plans are checked in your browser, not on our server.** A plan another player worked out is checked by your
  browser before it is shown, whatever its size. After a price update, the first player to open a craft sees the old
  plan costed at today's prices ("at most") at once, while their browser works out today's best plan from it in the
  background and shares it, so the next player gets it exact. The very biggest crafts keep the "at most" cost.
- **Quality stops at 50%.** 1.0 caps an item's own quality at 50% (it was 40%), and the planner had no cap at all: a
  Breach Ring with the Essence of the Breach's "+20% to Maximum Quality" was filled to 60%, and the catalysts for it
  counted. It now fills to 50%, on the craft library's cards and in Profit crafts too.
- **1.0 crafting rules.** A Fracturing Orb never locks a desecrated modifier in a plan, and is planned only on items
  with four other modifiers: from 1.0 desecrated modifiers cannot be fractured and do not count toward the four. The waystone guide keeps its Chaos Orb and
  Chaotic omens step only while every omen it uses still has a price; 1.0 stops those omens dropping, and once one is
  no longer priced the guide ends at six modifiers. The rest of 1.0's modifier changes (gloves, jewels, quivers,
  desecration, spell levels moving to prefixes, the 18 new weapon suffixes) arrive with the 1.0 game data after launch.
- **Item boxes use the site's plain font again** (Source Sans 3) instead of the game's tooltip font, Fontin SmallCaps.
- **A plan opens one step at a time again**, with the recipe (every step in one list) one click away, second. On the
  step cards the item's name sits on top of its picture, as on the game's tooltip (on a phone, across the top of the
  card); the item starts level with its results, which sit two or more to a row, and a result's name stays on one
  line. **Start crafting** takes you to the step cards. The shopping list's new white base shows the base's picture.
- **The site uses its own name everywhere.** The full planner's heading, the "site was updated" notice, the rating
  panel and the copied problem report now say PoE Crafting Solver. The engine it is built on is still credited, with
  its license, in the page footer.
- New mods ask for tier 4 or better instead of tier 1 (the tier box beside each mod still goes to tier 1), and the mod
  search lists ordinary mods before desecrated, essence and alloy versions and before resistance totals.
- First-visit notes are four, the example first; the craft-along notes no longer open over the first plan (a line under
  Start crafting says the same). Phone notes no longer hide behind the sticky strip.
- While a craft is worked out, one line ("Keep this tab open") with the rest folded under "What happens to the plan".
- One word per part of a plan: steps, goals, moves. Tick boxes say "Done?". "If a roll goes wrong (1,071 cards)" is
  "If a roll goes another way", with its count only while it is small.
- The whole result is in one unit, chosen from the headline cost (the first base included).
- The in-game overlay offer shows only once its download is published, not on phones, and under the move.
- The target item is framed gold; small labels use the plain font; faint text is lighter; the guide, glossary and
  crafting-changes pages carry the site's menu.

### Removed

- **Start crafting's own window.** It showed the same moves as the step cards a second way; the button now opens the step cards.
- **The old full planner is hidden.** The footer and the guide no longer link to it, and its address (`/planner`)
  now opens the home page.
- **"Find it in your stash"**, the search text to paste into the game's stash search under the wanted mods.

### Fixed

- **Held items with both attributes in the way are costed right.** You hold an item with Strength and Intelligence on it and
  want the desecrated "+Strength and Intelligence". Both must go first, but the plan counted them as one modifier, so its
  cost read up to a quarter too low. The same goes for the other desecrated modifiers that two others can block.

- **Two modifiers no longer say the opposite in five languages.** "Reduced Slowing Potency of Debuffs on You" read as
  increased in French, Spanish and Japanese, and "faster Curse Activation" as slower in Portuguese and Russian. Both now use
  the game's own wording for the right direction, on the page, in the search and in a pasted item.

- **"+2 arrows" is no longer read as skill levels.** Typed as a wanted modifier, "+1 arrow" or "+2 projectiles" became "+1 to
  Level of all Projectile Skills" or "+2 to Level...", so the plan was for something else. The page now says it could not read
  the line. "+3 proj" and "+3 arrow skills" still mean the levels. And "reduced attribute requirements" typed without a
  number no longer shows as "-20% reduced".

- **"8 to 150 lightning dmg" is read as typed.** A wanted item's flat damage, typed in your own words, had its two numbers averaged:
  a bow's "8 to 150 lightning dmg" was planned as "1 to 79", a much worse tier, and "12 to 20 phys dmg to attacks" on gloves as
  "16 to 3". Both ends are kept now, also written "8-150". Modifiers whose number never changes are read in short too ("+1
  spell skills" on a focus, "+1% max fire res" on a Ruby), and "+1% to all max res" on a shield now means all of them,
  Chaos included, not only the elemental ones.

- **Simulator: Undo takes back a bone, not the click before it too.** With a bone's three modifiers open to pick from, Undo closed
  them and also undid the orb used before. It now takes back the bone alone, also when the bone is the first click on a shared item.

- **"+40% fire res" is read on a shield.** Shields can also roll maximum resistances, so a resistance or a block chance typed in
  your own words was left unread there, and on three kinds of shield "all res" was taken for maximum resistances. A line now
  means the maximum only when it says so ("max fire res 2%"). "10 life regen" is read too, on any item that can have it.

- **The craft library keeps Breach Ring crafts apart from other rings.** A Breach Ring takes 40% catalyst quality and other rings
  20%, so the same modifiers cost a different amount on each. The library counted both as one craft and showed the steps and
  cost of whichever a player opened last. Each now has its own entry.

- **"Fracture first" plans on a Breach Ring count its 40% quality from the start.** With the Fracturing Orb turned on, such a
  plan first makes a ring holding one locked modifier. That first step stopped the catalysts at 20% quality, as on an ordinary
  ring, so it could read a few percent too dear and lose to a plan that costs more. Every step now goes up to 40%.
  Plans on other bases don't change.

- **Crafts asking for "any 1 of" several mods keep what step 1 made.** Two mix-ups are gone. A "fracture first" plan's
  step 2 was worked out from an item missing the "any of" mod step 1 had just made. And a plan loaded from our server, or
  its library card, could show a slightly different cost for step 2 than the page that first worked it out. Links you
  shared before still open as they were saved.

- **"Fracture here?" counts by the plan's own rules.** With the Fracturing Orb turned on, a step from an
  item you hold can say what a Fracturing Orb would save. On a Breach Ring that sum stopped at 20% quality, not
  40%, and on the step before Serle's Triumph is socketed it allowed finishing with a desecrated modifier, which the plan
  doesn't. So it could state a wrong saving. It now follows both rules. No plan or plan cost changes.

- **The overlay knows a finished item when it sees one.** It said "This item isn't in your plan" about many items that
  were done: any with a mod in a slot you left free, most crafts asking for "any 1 of" or "any 2 of" several mods,
  a resistance a Flux still turns into the one you want, and mods whose wording holds an "or" (Essence of the
  Infinite). They now land on the plan's finished card.

- **Breach Ring plans, and plans that socket Serle's Triumph last, are shared again.** Before a plan another player worked
  out is shown, your browser checks it. The check read every ring as stopping at 20% quality, and didn't know that a step can
  have to end without a desecrated modifier, so it called such plans wrong and removed them for everyone: each visit
  worked them out from the start. It now reads both the way the solver does. No cost or plan changes.

- **Katla's Gloom gloves: "Leech Life slower" is no longer shown as faster.** With that rune, the life leech suffix has two
  tiers: one makes leech faster, the other slower. The planner drew both as "15–25% faster", so asking for tier 1 planned the
  slower one without saying so. Each tier now has its own words, pasted gloves that say "slower" are read, and Eldra's
  Bloodforged curse duration suffix shows its real range, -30 to 50%.

- **Best items: "Work out the plan" no longer counts new bases as free.** On a version not worked out yet, the button opened
  the craft with no base price, so a plan could throw away as many bases as it liked at no cost, and with "Must stay
  empty" picked for the other slots. It now opens as the other versions were worked out: 1 div a base, which you can
  change, and anything in the open slots.

- **Modifier chance pages: the desecrated chances are right at every item level.** A bone also draws ordinary modifiers, and more
  of their tiers open as the item level goes up, but the pages kept the item level 65 chance above that. At item level 82 an
  amulet's desecrated modifier read 1 in 29 to be offered; it is 1 in 33. A few pages also left out the "Each one: 1 in N"
  line, and now show it.

- **Trade searches count a modifier you want at any tier.** Trade adds two modifiers of the same stat into one line, such
  as increased Physical Damage and its Accuracy hybrid, or the prefix and suffix for item rarity. With one of them wanted
  at any tier, the search asked only for the other's minimum, so items with just one of the two were listed as well. It
  now asks for the lowest roll of both added together. An item with one very high roll can still show up.

- **"See all the odds" no longer puts a % on flat numbers.** A modifier with two lines, such as "39–42% increased Armour" with
  "+42–49 to maximum Life", showed its life as "42–49%" in the odds table and bars. Each number now has the sign the
  item prints.

- **Simulator: "can't use" gives the real reason.** On a low item level, a Greater or Perfect orb, an Ancient bone or a boss
  omen could be refused with "no free slot" on an item with every slot open. It now says what is missing, such as
  "This orb only rolls modifiers of level 70 or higher, and the item is level 60."

- **Simulator: a Desecration is written down as you used it.** While a bone's three modifiers were waiting for your
  pick, choosing another orb or omen changed the omen shown for that click in "Your clicks", stopped "Reroll" from
  working, or let it draw under an omen you had not paid for. The three offers now keep the bone and omen that opened
  them. An Omen of Abyssal Echoes you never used to reroll is no longer listed (it was never charged).

- **Best items pages: a start over in part 2 goes back to step 1.** On a two-part craft, a part 2 roll that starts
  over said "start over from step 11 with a new base", a step that needs part 1's item; it now says step 1, where a
  new base starts. The same pages now count part 1 again for every such start over, so "Bases used" and the shopping
  list are no longer short (the Strong bow's bases: 4.6 before, 7.1 now).

- **Simulator: "Plan it from this item" and "From a white base" no longer count new bases as free.** Both links opened
  the planner with an empty base price, which counts every new base as free, and with "Other open slots" on "Must stay
  empty". The plan threw bases away and its cost read far too low: an amulet with tier 3 life and fire resistance read
  about 111 ex and costs about 2,300 ex once its bases are paid for. They now open as a new craft does: 1 divine a
  base, with the note to type what yours costs, and "Anything is fine".

- **A pasted item with an Essence of the Infinite's modifier is read right.** An amulet's "8% increased Strength" (or
  Dexterity, or Intelligence) from the Perfect Essence was not recognised, so the plan treated that suffix as empty.
  And a Ctrl+Alt+C copy naming the essence behind "+26 to Strength" was read as an ordinary Strength modifier, so the
  plan could use a second essence on an item that already holds its one.

- **Simulator: a Chaos Orb that rolls back the mod it removed rolls new numbers.** When a Chaos Orb removed a mod
  and the new mod was the same one at the same tier, the item kept the old numbers. The new mod now rolls its own,
  as an Exalted Orb's does. A kept Desecration offer does the same.

- A pasted Precursor Tablet now says where to plan it: under Atlas crafting, Precursor Tablets. It named a "Tablets
  tab" the planner page does not have.

- **Simulator: no modifier hidden from the odds list.** Each side of the "Next click" list stops at 14 rows, but
  "Show all" only appeared past 28 rows in all, so on many bases (a white Garment: 10 prefixes, 16 suffixes) the
  last suffixes a click could roll were cut off with no way to see or star them. "Show all" now appears whenever
  either side is cut.

- **"Search trade" on an item worth buying asks for its Perfect Essence mod.** When the plan's half-made item holds a
  Perfect Essence's mod in place of the rolled one you asked for (a wand's "+2 to Level of all Spell Skills"), its
  trade search left that mod out and said some mods couldn't be searched for exactly. It now asks for it, as the same
  stat a listing shows.

- **Real odds for 1.0's new modifiers.** The planner guessed how often many 1.0 modifiers roll, since no one
  had published their weights. Craft of Exile now has most of them, and the planner uses its numbers: "+# to Level of
  all Trap Skills" on amulets is about 3.5x rarer than the guess (850 in all, not 3,000), and Rage, Glory, charges,
  curses, exposure and the other new weapon suffixes are half as common (minion levels on a sceptre are more common).
  Plans aiming for the rarer ones cost more, and these modifiers no longer mark a plan's odds as estimates. Swords, daggers and traps keep their estimates until their weights are published.

- **Step cards in another language.** On a translated page, "Go on to goal 2", "Start over at 1.1", "then about … to
  finish" (Fracturing Orb choices) and the "item C" links stayed in English, though each has its translation: the
  page translates each piece of text whole, and these were drawn in two pieces. They are now one piece each.

- **Crafts that may use a Perfect Essence now count in the library.** Since a wanted mod such as "+# to Level of all
  Spell Skills" may be made with the Perfect Essence that prints it, the plan's steps aimed for that essence's mod and
  the server took them for another craft's: the craft was never counted in the craft library, and a Profit crafts
  price could be refused as "not this craft". The same happened to every essence mod on a typed wand or staff (fire,
  cold, lightning, chaos, physical).

- **Profit crafts can't be listed off an easier craft's plan.** The server checks that a saved plan makes the item the
  price is for, but an essence asked beside its wanted mod ("or its essence") was checked for its words and not its
  number: a plan file asking life at tier 1 or the essence's lowest level could list the tier 1 item at the cost of
  the easier one. Each such essence must now give at least the number the price asks, as the planner itself asks it.

- **A Perfect Essence now counts for the mod it adds.** "+2 to Level of all Spell Skills" from a Perfect Essence of
  Sorcery is the same line as the rolled "+# to Level of all Spell Skills" at +2, so a craft asking for the rolled mod
  may now use the essence. A wand asking +2 spell skills cost about 13 times more before. The same goes for the other
  Perfect Essence mods that print like a rolled mod (spell and minion skill levels, 30% movement speed and more),
  on a held Rare too.

- **"Sell it?" no longer says a craft that pays doesn't sell for more than it costs.** After saving a trade price
  above the plan's cost, a craft that still went unlisted on Profit crafts (the day's listing limit, or a plan that
  could not be saved or read as this item) was told "it doesn't sell for more than it costs", right above the card's
  own "Pays" answer. It now says it pays but couldn't be listed this time. Below a cost known only as "at most", it
  now says it can't tell whether it pays.

- **A translated page no longer holds on to step cards it has closed.** In any language but English, every card, item
  box or row with a translated label stayed in the browser's memory for the whole visit after the page removed it.
  The translation layer now lets go of removed elements, as it already did for removed text.

- **The Bloodforged belt suffix "Legacy of …" reads as the game words it.** The mod browser and a wanted mod's line
  printed it as "Legacy of Legacy of &lt;Utility Flask&gt;", escape codes and all, as the game data export spells it.
  It now reads "Legacy of Amethyst, Basalt, … Sulphur or Topaz": the roll names one of those fourteen.

- **The weekly Discord post and the site's summary for AI assistants no longer mention the price check extension.**
  It was taken off the site on 2026-12-18; both now point to the "Sell it?" card on a plan, where the trade price is typed.

- **Step cards' item name plates look like the game's tooltip again.** Since 2026-12-18 they had fallen back to the
  older serif lettering and plain band, because a new owner-only page changed how the site's stylesheets were bundled.

- **Profit crafts lists a craft only for a plan that makes that exact item.** A plan that settles for "any one of"
  mods the price is for (fire or cold resistance, where the price is for both), or for fewer of a group than the price
  asks, made an easier item for less, and could put the dearer item on the page as a profit it isn't.

- **Greater Orbs of Transmutation and Augmentation roll mods of modifier level 44 or more**, as the game's own
  text says, not 55. Plans that use them had the wrong odds and cost: a mod whose best tier sits between 44 and 54
  (life on a ring, for one) was counted as out of their reach. Plans with those orbs are worked out again. The guide's
  section on orb strengths said 55 too; it now says 44.
- **The craft library keeps a craft worked out without the Fracturing Orb or the Omen of Whittling apart from the
  same craft with them.** The library counted them as one craft, so its card showed the cost and opened the plan of
  whichever player reported it last, with or without the orbs. Leaving an orb out now makes it a craft of its own,
  with its own cost; crafts listed before the options keep theirs.
- **The popup before a craft counts "any N of" groups right.** "With N tier 1 mods, working it out takes…" counted
  every mod in a group: four tier 1 mods and "any 1 of" three tier 1 resistances read "7 tier 1 mods", "30 minutes
  to an hour", and was called a big craft you couldn't stop being asked about. It now counts what the item holds,
  as the plan's heading does: 5, "around 10 to 20 minutes". The "usually takes" line while a craft runs counts the same way.
- **Traps can be desecrated.** A trap is a weapon in 1.0's game data, so plans can now use a Preserved Jawbone (and the
  boss omens) on one, for its 18 desecrated mods: the 12 trap ones and the 6 every weapon can take (Penetration and
  the like). Before, a trap was left without a bone, from the data before 1.0, and trap crafts a bone makes cheaper read
  dearer than they are.
- **Game data refreshed to the latest 1.0 client (1.0.0.5.2), and every item type checked against it.** Every
  base's normal and Desecration modifiers were compared with the game's own rules: they match, except Traps' six
  general weapon Desecration modifiers (being fixed separately). What moved: Shields, Bucklers and Foci can no longer
  get the three body armour Bloodforged modifiers (the game's data now bars them), and the Bloodforged amulet line
  "Opening Blows Leech" reads 30% (it was 1%).
- **Thrud's Might and the four Aldur runes fit Talismans.** They are runes for "Martial Or Caster Weapon", and a
  Talisman is one, but the planner's list of weapons was written before Talismans were added. A Talisman can now
  aim for the Destruction modifiers.
- **Mod weights and Essence lists re-checked on poe2db (2026-12-18).** They match what the site uses for every item
  type except Traps, which gain eight more Essence modifiers (accuracy, critical chance, and five Perfect Essences);
  poe2db now also lists the six Desecration modifiers the Traps fix above added. Sword, dagger and trap weights are still estimates: poe2db
  publishes none yet. Shields now read poe2db's 1.0 shield pages; a few shield tiers poe2db has no weight for are now
  marked as estimates.
- **Essences on a Trap cost what they trade for.** Seven Essences on Traps (Abrasion, Battle, Electricity, Flames,
  Haste, Ice and Seeking) had no price of their own since the 1.0 data (2026-12-12), so a trap plan charged the
  average of every Essence at that level instead: a Lesser Essence of Electricity read 381 ex
  (it trades at about 3.5 ex), a Greater Essence of Ice 4.4 ex (about 78 ex). Plans were ranked on those numbers. Each
  now costs what the same Essence costs on any other weapon.
- **"Suggest a recipe", "Report a mistake" and the Glossary's "tell us" open our Discord.** They opened a new issue on
  GitHub, a page players can no longer see ("Page not found"), so the suggestion or report was lost. A recipe
  suggestion now opens the Discord, a wrong translation or glossary entry its #bug-reports channel.
- **A solve that fails always ends.** Before a solver failure is shown, the page checks whether the site has a newer
  build. If that check itself threw, the failure never reached the step: it waited for good, and every later
  background re-price in that tab waited behind it. The check now counts as "no newer build" and the step ends with
  its error. (Seen in the test suite, where it failed runs at random; no player report of it.)
- **A big craft no longer crashes the tab with "Aw, Snap!"** while it is worked out. Steps worked out side by side
  could together take a Chrome tab past 3 GB; now a step that grows big runs on its own and the others wait for it.
  A big craft can take longer to work out, and its answer is the same.
- **Mod lines pasted on a Genesis Tree ring are read on that ring.** Pasting bare lines such as "36% increased Spell
  Damage" into "the item you want" on a Genesis Tree caster or minion ring read them on a plain
  ring: the tree's mods were listed as not read, and the base switched back to plain Rings. A whole item copied in
  game still reads as a plain ring, since nothing on it says the tree grew it.
- **The plan's heading counts your wanted mods right.** A group of interchangeable mods counted every mod in it:
  one mod plus "any 1 of these 3" read "4 wanted mods" for an item that holds two. It now counts what the finished
  item holds, as the step cards do.
- **Your target's item box shows the right rarity.** A target with two wanted prefixes (or two suffixes) was drawn
  as a Magic item, which holds only one of each, and one mod plus "any 1 of 3" on the other side was drawn Rare. The
  box now goes by how many mods the item must hold on each side.
- **A craft naming many mods in "any 1 of" or "any 2 of" groups is no longer refused** with "target names more than 9
  candidate mods". Mods of one family in a group count once, and the limit is now 16 separate mods to track. A big
  wish list works out slower, as the wait screen's estimate says.
- **"Still weighing…" names only the orbs your craft weighs.** With the Fracturing Orb or the Omen of Whittling
  switched off, a big craft still said it was "weighing the Fracturing Orb, the Omen of Whittling and Hinekora's
  Lock", by the bar and under the plan shown meanwhile, and the "too big to weigh" note named both orbs. They now
  name only what the plan is allowed to use.
- **A step no longer says "Fracture here?" when you left the Fracturing Orb out.** With the craft form's "Fracturing
  Orb and Forgemarks" option off (the default for a new craft), or the orb among the currencies you don't have, a
  split craft's step 2 or a held item's plan still ran its "Fracture here?" checks and could tell you to use the orb
  ("saves about X"), and spent your computer's time working that out. Those checks now run only when the plan was
  allowed the orb.
- **A craft library cost stops showing a plan found wrong.** Since 2026-12-16 a plan one player's browser sends
  prices the craft library straight away, before anyone checks it. When the next player's browser found that plan
  wrong and dropped it, the library card still showed its cost until the server restarted, and a right plan sent
  after it was never read. The card now goes back to its saved plan's cost at once, and takes the next plan sent.
- **A Forgemark or Bloodvial result no longer credits a Fracturing Orb.** The mod a reforge at the Reforging
  Bench makes comes out fractured, and a step card read that result as "The Fracturing Orb locks Life" though no
  Fracturing Orb was used. It now says "The mod the reforge makes is fractured", as the result of several marks
  already did.
- **A fix to the crafting data reaches the crafts your browser already solved.** Your browser keeps every craft it
  solved, and throws them away when the solver changes. It only noticed a change to the solver's code, not to the
  data files it reads beside the game data (the Forgemarks, catalyst quality, Flux): a fix made there left your
  browser showing the plans it worked out before. It now notices those too.
- **Streamer gear: a jewel's extra mod reads "a 3rd prefix".** A jewel holds two a side, so a mod past that was
  reported as "a 3th prefix"; the line now builds its ordinal properly.
- **A plan with Hinekora's Lock settles on a dear base.** Held boots with T1 movement speed and T1 life, from a base
  worth 100 ex or more: the solver went round between two answers, gave up, and the page showed the plan without the
  Lock (about 4,567 ex instead of about 2,805 ex). The move made after a bad preview is now costed the way the plan
  plays it.
- **A step card with Hinekora's Lock says when to use the orb.** A move behind the Lock read "use the orb only on a
  result the plan marks, otherwise use the plan's other move", but no card marked a result or named that move (the
  step-by-step guide that did was removed on 2026-12-07), so a player holding a Lock couldn't follow the plan. The
  card now lists the results to use the orb on and names the move to make on anything else, as the guide did.
- **"an Abyss Tablet", not "a Abyss Tablet".** On the Tablets planner, the price boxes a screen reader reads named the
  Abyss, Expedition, Irradiated and Overseer tablets with "a" ("Price of a Abyss Tablet with …"). They now take "an".
- **"1 character" and "1 listing", not "1 characters" and "1 listings".** After "Look for profit crafts" sent one
  character read on poe.ninja, the thanks line said "You sent 1 characters"; a price check that found one listing in a
  currency the price sheet has no rate for said "Found 1 listings". Both now use the singular for one, in every
  language that has one.
- **Four Expedition Tablet modifiers had no name.** The Tablets tab listed them by an internal id
  ("Tablets/ExpeditionVaalRemnants") because the game data export words none of them. They now read as in game:
  "Expeditions contain # Vaal Relics in Map", "… buried Strongboxes in Map", "… Additional Verisium Sentries in Map",
  and "The first # unearthed Runic Monsters will be Rare Monsters in Map".
- **A full-planner link naming an unknown tab opens the Plan tab.** A `?s=` link whose tab field read `toString`,
  `constructor` or another name every object inherits opened the old full planner with no tab showing; it now opens
  the Plan tab, as any other unknown tab name already did.
- **A Bloodforged mod you pick stays picked.** Shared links and the craft the page remembers between visits
  dropped a Bloodforged suffix from the wanted mods (and counted it as a mod the base no longer offers), so a
  reload or a link sent to a friend lost it. It is now kept like every other mod the search lists.
- **The price check extension credits each poe.ninja character with its own gear** (extension 1.2.1). poe.ninja's
  builds page never reloads, so a character opened after another still had the first one's gear on the page, and
  the extension read whichever held more rare items: the second character was often read wearing the first one's
  items, counting them twice toward what the ladder wears in Profit crafts. It now reads the gear that names the
  character (or that came while it was open), and reads nothing when it can't tell. It also stopped reading any new
  character once a tab had loaded 40 of poe.ninja's answers.

- **A count or share a hair under a round number is written like the round number.** In "Why is this a profit?",
  a move played 99.96 times a craft read "100.0" beside a 100 that read "100", and 9.996 read "10" beside a 10 that
  read "10.0"; in "What to look for when you buy one", a 0.996% share read "1.00%" beside a 1% that read "1%". The
  form is now picked from the number shown.
- **A chance just under 1% or 10% in the full planner is written like the chance a hair above it.** A chance of
  0.99996% read "1.000%" beside a 1% that read "1.00%", and in the budget table 9.96% read "10.0%" beside "10%" and
  0.996% read "1.00%" beside "1.0%". The number of decimals is now picked from the number shown.
- **A Bloodforged mod says where it comes from.** In the mod browser's Suffixes tab, the mod search and the wanted
  mods table, a Bloodforged suffix showed no line at all, so it looked like a suffix that rolls like any other. It
  now reads "From Bloodvial of Komaki only, never rolled" (or the vial that makes it).
- **Two players no longer search the same craft's price after a slow search.** When a player's price check found
  nothing to price after the trade site made it wait, it freed the craft for everyone, even though another player had
  started searching it meanwhile, so a third player could search it too. Now only that player's own mark is freed.
- **"I don't have Perfect Essences" is honoured.** Ticking Perfect under Essences in Currency I don't have (or
  Perfect in the Greater and Perfect shortcut) used to change nothing: plans still used a Perfect Essence. They no
  longer do. Alloys and a jewel's liquid emotions are other currencies and stay available.
- **A profit that could be a loss is no longer shown green.** When a craft's cost is only a bound, its profit can
  be one too: "≤ +1 div" may still be a loss. The Profit crafts list and the library card's grade line coloured it
  green and called it "per craft" (and "≥ −1 div" red, "loss per craft"). Now such a profit has no colour and says
  it can't tell yet; the number and its "≤" or "≥" are unchanged.
- **A small cost no longer reads "0".** Where a view shows every cost in one unit (the recipe library's
  divines, a big craft's tables), a cost of a few exalts read "0 div", as if it were free. It now shows its first
  digit ("0.004 div").
- **A trap's skill level stays Tier 1 on Profit crafts.** Profit crafts keeps a skill level or Spirit mod at
  Tier 1 in every grade, since that is what such an item is bought for, but it missed a trap's "+# to Level of all
  Trap Skill Gems" (worded "Skill Gems", not "Skills"), so its easiest grade aimed for as little as +2 instead of
  Tier 1 (+5).
- **The in-game overlay reads items copied from a game client in another language.** The page reads a copy in
  its language since the translations came in, but the overlay turned every such copy away before it was read
  (it looked for the English "Item Class:"), and a plain Ctrl+C read that way could be called certain when another
  card prints the same lines. The overlay app itself needs its next installer for this.

- **The Abyss jewel's minion life mod shows its own numbers.** "Minions have #% increased maximum Life" on an Abyss
  jewel read (3–6)%, the roll of the mod's other stat (Minion Area of Effect), which its text here leaves out. It
  rolls (4–8)% life, and now says so.
- **Two-number mods show each number in its own place.** A mod whose text kept its lowest tier's fixed number beside
  the number it rolls put the values one place off: a helmet's T1 Light Radius and Accuracy read "5% increased Light
  Radius, +15 to Accuracy Rating" for a tier that rolls 15% and +(41–60), and a Sceptre's "Allies in your Presence
  deal 1 to …" lightning damage, the Abyss jewels' Bleeding and Poison mods and the Light Radius and Mana
  Regeneration mods did the same. Item cards, step cards, library cards and the full planner now read every number
  where it belongs.

- **The library's sell line no longer reads a cost bound the wrong way round.** A craft whose cost is "at least
  X" selling for a little more said it made "at least" the difference, and one costing "at most X" selling for less
  said it lost "at least" the difference; neither is known. Those now say the cost isn't known closely enough to
  tell, and the line names the best profit it can tell instead where another grade has one.

- **Fracture first's step 0 now shows the Fracturing Orb.** Its step cards stopped after rolling the mod with "Step
  done! Go on to goal 2", and goal 2 opened with the mod fractured though no card used a Fracturing Orb. The roll now
  goes on to cards of their own: top the item up to four mods, the Fracturing Orb (about 1 in 4 locks your mod; the
  rest start over on a new base), then the Annulments, and only then goal 2, on the Rare holding just that mod. Step
  0's cost, how it spreads and what to buy are now the whole step's, as on every other step.
- **"Go on to goal" no longer opens a card with a desecrated or fractured mod you don't have.** The next step's card
  was matched by its mods alone, so a plain junk mod could open a card whose junk was desecrated.

- **A tablet's "worth more than the tablet you asked for" no longer leans on a floor.** When a tablet's cost is
  only "at least X", a price you type for another tablet on the watch list was marked as worth more than yours as
  soon as it passed X, though the craft can cost more than that. It is now said only against the exact cost or an
  "at most" cost (Tablets tab and the tablet planner on Atlas crafting).

- **Step 2 counts a fractured essence copy too.** When a two-step craft's first step fractures the essence's copy of a mod, the second step is now priced and drawn from that fractured item. It was priced from a clean Rare, as if the mod could still be fractured.
- **Step 2 counts what step 1 leaves, also after an essence.** A two-step craft whose first step can finish with an essence's copy of a mod now counts what that step leaves behind (junk, a used Desecration) in the second step's cost, and "Go on to goal" opens the card for the item you hold. Those crafts used to price the second step from a clean Rare, so their cost read low (six-mod Cavalry Boots: 56 div, now 63).

- **Step 1 now leads to the right step 2 card.** On a craft done one side at a time, "Go on to goal N" at the end of
  step 1 always opened step 2's first card, a clean item, even when step 1 finished with a mod on the other side. It
  now opens the card for the item you hold. And a mod "for step 2" that is one you want (say an Augment in step 1
  landed your Fire Resistance) gets its own link: click it and step 2 goes on with that mod counted, instead of
  treating it as junk.
- **Step cards tell an essence's mod from a rolled one.** A resistance from an essence beside a rolled one of the
  same kind reads "(essence)", where it was tagged as a rolled tier 1, and a Chaos Orb that finishes by swapping it
  out no longer draws four suffixes on a three-suffix item.
- **A two-mod Exalt that finishes the item says Done.** It read "on to goal 6" and opened a card one mod short.
- **A Flux finish draws the item you hold.** It drew the resistance on the item and the one the Flux turns it into
  (three resistances on two slots), and a resistance the Flux converts read "+X%" instead of its numbers.
- **A trap's Price check no longer reads other items' prices.** The trade site has no trap category yet, so a trap
  planned from a white base searched every kind of item for its modifiers, so the price it found, and sent to the
  shared list, could be another item's. A trap is now searched only when its base is known (a pasted item, a library craft on one
  base); otherwise no search runs.
- **Tablets: no profit or loss called on a cost that is only a bound.** When a tablet's cost reads "at least" or
  "at most", typing what it sells for said "It pays about X" or "It loses about X" as if the bound were the cost,
  and a floor can hide a loss, a ceiling a profit. It now says the cost is only a bound, as the gear tabs do.

- **The privacy policy now says what a creator's link sends.** Opening a link from a creator the site lists sends the
  server which creator, whether it opened a craft and whether the browser is new this month; the server reads the
  address and browser type for a daily code kept in memory only, and keeps three counts per creator and month. The
  page said nothing of it. The extension's publish notes also said its Firefox package declares no data collection;
  it declares `websiteContent` (the poe.ninja characters and listing prices it hands the site).

- **A plan that sockets Serle's Triumph last counts its first two steps' suffixes right.** Those steps run on the
  item before the rune goes in, which holds three suffixes, but their step cards said "Suffixes 3 of 4", and a Chaos
  roll on a full suffix side was drawn with four suffixes instead of taking one off. Each step's cards now count the
  slots of the item that step works on.
- **"Fracture here?" no longer prices the orb on an item that can't take it.** From 1.0 a Fracturing Orb never
  locks a desecrated modifier and needs four it can lock, so a four-modifier item holding the one a Desecration
  placed can't be fractured. The panel still offered a verdict there, counting a lock on the desecrated modifier;
  it now skips such items.
- **On a craft done in two steps, the first step no longer calls the other side's mods junk.** A fire resistance
  you asked for, landing while step 1 works on prefixes, used to read "Junk suffix". It now reads "Suffix, for step
  2".
- **Step links that skip to another goal land on your item.** A result like an Annulment taking a wanted mod off
  used to say "back to goal 2" and open that goal's first card, often a different item (a Magic one when you hold a
  Rare). It now names the exact card, "back to 2.4", and opens it. When every wanted mod is gone it says "Start over
  with this item" and the card to go to.
- **A ring or amulet you already hold is no longer priced as if it had no quality.** The finish counted the catalysts
  to the quality cap from 0%, so a Breach Ring at 20% Fire quality was priced about 24 Xoph's Catalysts instead of
  about 12. They now count from the quality it has, on the crafts that keep that ring (a start over on a new base
  still counts from 0%).
- **Opening the full planner no longer wipes the steps you ticked off.** The full planner clears old storage on a
  first visit or a new version, and kept only saved settings: the main page's ticked steps, its "one step at a time"
  choice, the library's card view and a closed tip were cleared with it. They are kept now.
- **"Or better" numbers stop at what the item level can roll.** The item you want's damage and defence numbers, and a
  library card's mod lines and numbers, ran up to Tier 1's best roll even where the item level can't roll Tier 1 (a
  level-80 staff's physical damage % read up to 179%, when its best is 169%). They now stop at the best tier the level
  rolls.
- **"How it works" pressed on the Crafting tips page** no longer opens its notes over the tips, pointing at the
  hidden planner's parts and counting as seen. As on the library, Waystones and Tools pages, the notes wait until you
  are back on the planner.
- **A plan's step 2 could come from the other order.** With "Try both orders, keep the cheaper", the check for a step 2
  that can start over gave each order the other's answer, so step 2 aimed for a mod step 1 had already landed (seen on
  the library's Speed boots). Each order keeps its own step 2 now.

### Added

- **Serle's Triumph socketed last.** A craft with Serle's Triumph that needs its fourth suffix is now also
  planned with the rune socketed at the end: the prefixes and every wanted suffix but one (either side first),
  then the rune and the last suffix. Until the rune goes in, the item has room for only three suffixes, so once
  those are full every Exalt lands a prefix. On a 7-mod Bolting Quarterstaff this plan costs about a third of
  the old one. The page shows it beside the other plans when it is cheaper, and says which suffix it leaves for last.
- **Plans that can no longer win stop early.** Once the steps a plan has finished already cost more than another
  finished plan, the page stops solving it. No price changes, and big crafts finish sooner.
- **Map of the whole plan.** A button beside "How to do it" opens the plan as one full-screen flowchart: every step,
  grouped by goal, with an arrow for every result of every move (thicker where more crafts go), and the average cost,
  what half of crafts cost under and what 9 crafts in 10 cost under above it. Click a step to see every result of its
  move and where each leads, then "Open step X in the plan" to jump to its step card. Steps few crafts reach fold into one
  chip per goal; zoom with the buttons, Ctrl and the mouse wheel, or two fingers. It replaces "Draw it as a graph".
- **"Goal 1, Goal 2" instead of "Level 1, Level 2" on a plan's steps**, so a step is never read as the item's level.
- **A glossary and a "What changed for crafting" page.** The glossary explains the crafting words plans use (prefix and
  suffix, tier, item level, omens, essences, Whittling, desecration, fracturing, Hinekora's Lock and more) in plain
  English. The second page sums up each patch's crafting changes, links the official patch notes, and says what the
  site changed to follow them. Both are linked from the footer, the guide and each other.
- **Sort the craft library by DPS or defences.** "Highest DPS first" and "Most armour, evasion and energy shield first"
  join the library's sorts. Each card shows its finished item's DPS or defences at the grade shown; click that line
  to sort by it. Crafts without them come last.
- **Real item stats on the item boxes.** The white base, the item you hold and the item you want show the numbers the
  game prints at the top of an item: Physical (and Fire, Cold, Lightning, Chaos) Damage, Critical Hit Chance, Attacks
  per Second and the damage per second a trade listing shows on weapons; Armour, Evasion Rating, Energy Shield and
  Block chance on armour and shields. Every box is worked out at 20% quality without runes, so the start and the
  finished item compare side by side; the item you want reads from its mods' lowest rolls to their highest. Checked
  against 15 real items the game printed.
- **The in-game overlay (Windows).** A small window over the game showing your plan's step cards. Use the orb,
  hover the item and press Ctrl+Alt+C: the game copies the item's text and the overlay moves to the card your
  item is on. It reads only that copied text: no game memory, no key presses, no clicks. Get it from the new
  Tools page; "Sick of alt-tabbing?" on a plan's step cards offers it, and "Open this plan in the overlay" sends
  the plan there. It isn't code-signed yet, so Windows warns the first time: the page says what to press.
- **Tools page.** The overlay and the price check extension in one place (Tools, in the header and footer). The
  Price check card and library crafts with no price yet point to the extension.
- **A new look, and one menu.** The site sits on a dark stone background, and one menu bar at the top reaches every
  page: Plan a craft, Craft library, My crafts, Waystones and Tools (on a phone the five pages are in a bar at the bottom
  of the screen). Every item is drawn like the game's item tooltip: its name on a band in the rarity's colour, a big picture,
  "Prefixes 1 of 3 · Suffixes 0 of 3", and each free slot drawn as "any prefix" or "any suffix". The finished item in a
  step's outcomes is framed in gold; green is left for desecrated mods.
- **Popular crafts moved into the Craft library.** The home page's popular crafts are now in the library, which opens on
  the most opened crafts first. Each craft is
  drawn as an item box with its picture and the numbers its mods roll at the grade shown, and a "How good the mods must
  be" switch (any grade, all tier 1, tier 1 to 2, tier 1 to 4) at the top picks which grades show and whose numbers
  the cards print. Search, sort and that switch sit in one bar over the crafts; the other filters open from Filters.
- **Item boxes drawn like the game's own tooltip.** An ornate name plate in the rarity's colour, the game's style of
  small-caps lettering, centred lines and separators in the rarity's colour, on the planner, the library and the step
  cards. A rune you tick for the item you want sits in a socket on its picture, with the rune's own art.
- **Easier to find your way.** "My crafts" in the menu lists the crafts you saved in this browser (it was a tab inside
  the library). The planner has a strip under the menu, "1 Where you start · 2 The item you want · 3 Prices · 4 Your
  plan", that shows where you are and jumps to each part. The library and Tools pages lost their own "Back to the
  planner" buttons (the menu does it), and "How it works" opens the walkthrough. On a phone the library's sort, grade
  switch and filters open from one "Sort & filter" button, and each craft's small print waits behind its details button.
- **Browse every mod.** Next to the mod search, "Browse every mod" lists every mod the base can have on Prefixes,
  Suffixes and Desecrated tabs, likeliest first, each with its chance and kinds (Life, Fire, Minion…); chips narrow the list.
- **Buy this base.** Under the white base, a button opens the trade search for it, with how many white bases the craft
  uses on average.
- **Library: kind of mod, difficulty, one price hint.** Chips above the list narrow it to crafts with Life, Resistance,
  Fire, Minion and other kinds of mod; each card names its difficulty (Easy to Expert, by how many mods it asks for); the
  "no sell price yet" advice is said once above the list instead of on every card; the library names game patch 0.5.5.
- **The plan reads as a recipe.** A plan now opens with every step listed in order, like a craft guide: the steps on the
  left (the likeliest way through, with the cards for a roll that goes wrong folded under each level), a tick box on each
  step and a Start to Finish bar that fills as you tick, and on the right the item at the step you are reading, which
  follows your scroll. Each step says how much more the craft costs from there on average. "One step at a time" is one
  click away and remembered. On a phone the steps fold above the plan and the item sits in a bar you tap open.
- **Base implicits on the item box.** The white base and the item you want show the base's own implicit lines, as in
  game: "+(7-10)% to all Elemental Resistances" on a Prismatic Ring, "-1 Prefix Modifier allowed" on an Absent Amulet.
- **Pick the base by its picture.** The base box shows each base's picture as you type, and "Browse pictures" opens
  every base of a kind (Boots, Rings, Wands…) as pictures, with the item level each first drops at, highest first.
- **A compact library.** The Craft library opens in a compact view: the picture beside the name, up to three mod lines
  and the three grades' costs in one row, about three times as many crafts on a screen. "Detailed" shows the full
  cards, with their small print and details; the library remembers which you chose. A grade not yet worked out has a
  dashed box, so it never reads as a price.
- **Small effects, kept quiet.** A step card slides in from the side you came from, its outcomes appear one after
  another, the orb you used pulses once, and the finished item gets one gold light. Library crafts lift slightly when
  you point at them. None of this plays in the in-game overlay, and "Reduce motion" at the bottom of the page (or your
  system's own setting) turns it all off.
- **Catalyst quality on rings and amulets.** The solver now weighs the Omen of Catalysing Exaltation: raise the
  ring's quality with a catalyst (Xoph's for Fire, Flesh for Life, …), then Exalt with the omen so that type of
  mod is more likely. The plan shows a step before any mods saying which catalyst and to what quality, about how
  many it takes, and that the omen uses the quality up. A Breach Ring goes to 40%. How much one catalyst adds and
  the omen's exact strength are estimates, and say so.
- **Finishing the quality.** After the mods, a card says which catalyst raises the most of your wanted mods, how
  many take the item to its cap and what that costs (counted in the total), and names the Vaal Catalysing
  Infuser's extra +10% with its risk of corrupting the item (not counted: it can corrupt).
- **Fluxes.** A craft that wants one resistance can now take a different elemental resistance and turn it with a
  Blazing, Chilling or Crackling Flux (or Void Flux for Chaos Resistance) at the end, when that is cheaper. The cost
  includes the Flux wherever the plan ends that way.
- **A base step and a finish.** A ring or amulet craft starts with a base step: the base to get, the skill an Absent
  Amulet grants (one of seven, at level 12, set when it drops), and the quality the catalysing omen needs. It ends
  with a finish: the Perfect Flux that raises the skill to level 20 and catalysts to the quality cap, counted once in
  the total. They come after the mods because neither changes a mod, so a base thrown away wastes neither.
- **Pasted quality is read.** A pasted ring or amulet's "Quality (Fire Modifiers): +20%" line is read, and the
  quality step says when your item already has it.
- **Catalysts, Fluxes, the Vaal Catalysing Infuser, the Artificer's Orb and the Omen of Catalysing Exaltation are
  priced** from poe.ninja with the rest. The rune note now prices the Artificer's Orb a missing socket needs.

- **Bigger item pictures on the step cards.** Shown one step at a time, each step card draws your item and every
  outcome with its picture at about the size it has in your inventory (on top of the card on a computer, beside
  the mods on a phone), and the orb to use is drawn bigger too. The whole-plan view keeps the small pictures. A
  picture that fails to load is left out and the card shows its text.
- **Hinekora's Lock in the true cost.** The solver now weighs putting Hinekora's Lock on an item before an Exalted,
  Chaos, Annulment, Fracturing Orb or Perfect Essence: see what the orb would do, use it only if the result is
  good, and otherwise use the plan's next best move instead. The step cards list which results to use the orb on.
  A Lock trades at around 2,000 divines, so it is only weighed on items worth more than that, and every other
  craft keeps exactly the plan and cost it had. Its price now comes from poe.ninja with the rest.
  A plan that uses the Lock is shared like any other: the next player who asks for the same craft gets it
  checked and ready, rather than solving it again.
- **Waystones.** A new Waystones tab next to Gear: a step-by-step guide to rolling a waystone for the loot
  you farm (Item Rarity, Pack Size, Magic and Rare Monsters or Waystones found), with what each is for. Every
  step shows the waystone before and after, the orbs and omens it uses with today's prices, and the modifiers it
  removes or adds marked. The waystones drawn are examples from each tier's real modifiers.
- **The Altered Collarbone is planned.** Its otherworldly modifiers on amulets, rings and belts (the Breach
  Genesis Tree ones) used to be set aside when solving. The solver now plans them with the Altered Collarbone,
  priced as its own bone, in both the step routes and the true cost. Nobody has published how often the bone
  offers one, so the solver assumes about one bone in four offers an otherworldly modifier on a ring.
- **The craft library.** The recipe library is now the craft library. Search it with the short words players use
  (ms, es, crit, res), filter by where a craft comes from, item type and modifiers (has all or has any), grade and
  budget, and sort by cheapest, most expensive, most opened, newest or A to Z. Crafts players work out from a white
  base join it once they have been opened 2 or more times in 30 days; no names are kept. Each card shows how often
  it was opened, its cost trend against a week ago, its costs this week and the crafts one modifier away. Save a
  craft to find it under "My saved crafts", kept in your browser. When the game data moves to a new patch, the
  library starts over; shared links still open and say they are from the old patch.
- **Price check: what a craft sells for, and whether crafting it pays.** A new card next to the craft's cost shows
  what the finished item sells for on trade, when it was checked, and the break-even. It says how much a craft makes
  or loses, how often one craft costs less than it sells for, how many to craft in a row, and for an item you want
  yourself, crafting against buying. The price comes from the new price check extension for Chrome and Firefox,
  which searches trade from your own browser in one click. Every check is shared, so players without the extension,
  phones included, see the latest price another player checked.
- **Opening a craft checks its price.** With the price check extension, the price is checked as soon as a craft
  opens, with no button to press: one trade search, from your own browser. If another player checked the same craft
  in the last hour, you see their price instead and no search runs.
- **The last price stays.** A craft's last checked price now stays until the next game patch, with how long ago it
  was checked, instead of disappearing after 3 days.
- **"Best profit first" in the craft library.** Each craft shows what it sells for and how much more or less than
  it costs to craft, from prices players checked, with how long ago. Sort by best profit to find crafts that pay.
- **A page for the price check extension.** "Price check extension" in the header says what it does, what it reads
  and where to get it.
- **"Any 2 of these 3" searches for 2.** A trade search for a group of mods now asks for as many of them as the
  craft needs, not just one.
- **Huge steps are kept for good.** A step too big for the server to check used to be forgotten at the next
  price refresh, so the next player worked it out again from nothing. It is now kept on the server for good.
  After prices change, your browser prices that saved plan at today's prices in under a minute and shows it as "at
  most" that cost, since a cheaper plan may exist at the new prices.
- **A re-costed huge step is not re-costed again.** Asking for the same craft again in the same tab (Solve a
  second time, or back then forward) used to download the saved plan and price it again, a minute or more on a
  white Quarterstaff's step 2. The tab now keeps the re-costed plan, as it keeps every other answer.
- **The recipe library shows today's costs.** Each grade's cost now comes from the server, which re-prices the
  grade's saved plan at today's prices after every price refresh. A card says "Today's prices" when that
  worked, and otherwise shows the saved plan's own cost with its date. Sorting cheapest or dearest uses those
  costs. Opening a grade shows the plan at today's prices when the server holds every step of it, without
  solving anything on your computer. Otherwise it opens the saved plan exactly as it was, at its date.
- **Big crafts fit on the server.** A step's plan now goes up packed and zipped (a 7-mod Quarterstaff's step 2:
  2.6 MB instead of about 15 MB), and the server keeps its answers as zipped files on disk instead of in memory.
  An answer that used to be far too big to send (that step 2 is 505 MB unpacked) now comes down as about 40 MB.
  The server hands out the plan's own route, every outcome of every step, and keeps the whole solve to re-price
  it from when prices change. Costs do not change.
- **Huge steps are shared too, and checked in your browser.** A step too big for the server to check (like
  that Quarterstaff's step 2, about 40 minutes to work out) is now kept as the first player's browser sent it.
  The next player's browser checks it before showing it: every move legal, every price and every chance the
  game's, and the costs adding up. On that step the check takes about half a minute instead of the
  40-minute solve. A plan that fails the check is thrown away for everyone, and your browser works the step
  out itself.
- **Step 2 of a split craft is shared too.** When your browser finishes a split craft, the plan for step 2 (the
  step that starts from the Rare step 1 made, the long one on a big craft) now goes up to the server with
  step 1's. The server checks it the same way and keeps it, and re-prices it when the prices change, so the
  next player who opens the craft gets both steps at once. A step too big for the server to check, or one
  that only reached a bound, is still worked out in each player's browser, and the note under "Working it out
  on your computer" now says so.
- **Essence of the Abyss, then a Desecration.** The true cost now plays Essence of the Abyss as players do: it
  swaps a random mod for the Mark of the Abyssal Lord, and the next Desecration replaces the Mark with its own
  mod. That opens a slot for a bone-only mod without an Annulment, and the bone rolls at a higher modifier
  level. How much higher is not published: the plan assumes level 33 or more, and the step card says it is an
  estimate. On a Wand wanting Cast Speed and a fire-damage prefix from either pool, 64.4 ex became 56.8 ex
  (2026-08-22 prices). The new mod's side is free, as without the Mark, unless an Omen of Sinistral or Dextral
  Necromancy sets it.

### Fixed

- **A plan stopped early no longer stops the others from being checked for a cheaper last step.** When one plan was
  stopped because it could no longer win, the page also skipped the check that lets every other plan's last step
  start over on a new base, which can only make it cheaper. That check now runs for the plans still in the running.
- **A checked sell price is found whichever order you picked the mods in.** On a ring asking for two pseudo
  resistances (say at least 30% Fire and at least 30% Cold), picking Fire first or Cold first kept the trade price
  under two different crafts, so a price one player checked didn't show for another. Both now find the same price.
- **The in-game overlay no longer misses an item you copied while your plan was loading.** Copying the item before
  the step cards showed did nothing, and copying it again did nothing either, so the cards stayed on the first
  card until your next orb. The overlay now reads that copy as soon as the plan shows.
- **A page your browser translates no longer goes blank.** With Chrome or Edge translating the page, solving a
  craft and following it one move at a time left a blank white page about a minute later. The page now keeps
  working; at worst a translated word stays on screen a moment longer than it should.
- **Big crafts check "start over" much faster, and never at a negative cost.** Checking whether step 2 is cheaper
  when you can start over used to rebuild the whole step for every price it tried; it now builds it once. On a
  white six-mod Shrine Sceptre that check ran about a third to over three times faster, at exactly the same costs.
  One such check could also come out at a negative cost from a rounding fault in the solver; that can no longer
  happen, and a negative cost is never shown.
- **A desecrated mod's "chance per Desecration" read low.** The mod list counted a Desecration's three offers as
  three independent draws, so a repeat could waste one; the game always shows three different mods, which is how
  the plan already priced them. The chance shown is now read the same way, and is higher (still an estimate).

- **Price check: a loss below a cost still being worked out says "at least".** When the craft cost is only known
  as a floor ("at least X") and the item sells for less, the card said it "loses about" the difference and that
  crafting "costs about" X. It now says the craft loses at least the difference and costs at least X.

- **"I have an item" no longer keeps free slots from your last target.** Pasting an item on another base, or
  aiming at a streamer's item, replaced your target but kept any "Any prefix / Any suffix" free slot you had
  added for the old one, so the next plan could finish with a junk modifier you never allowed. Free slots now
  go with the target they belonged to, as they already did on Plan from scratch.
- **An Omen of Light step stays possible after an Exalt or Chaos.** The step routes forgot that an item held a
  desecrated modifier as soon as another modifier was added to it, so a later Annulment with the Omen of Light
  on that modifier was scored as impossible and the route was dropped. The item now keeps that mark through
  later adds. The Omen of Light now also takes a desecrated modifier a bone rolled from the normal pool, as the
  true cost already did.

- **The "I have an item" routes no longer desecrate an item that already holds a desecrated modifier.** An item
  holds one desecrated modifier, and a bone is refused while it carries one. On a held Rare with a carved modifier
  the step routes could still offer a Desecration first (with the Omen of Light after it) as a sure route. A route
  now removes the carved modifier before it desecrates again, as the true cost and the Quick check already did.

- **Some huge shared steps were never handed to other players.** A craft with the Fracturing Orb could save a
  plan with a few moves missing their outcomes (the white Quarterstaff's step 2 among them), so every other
  player's browser refused it and worked the step out again. The plan is now saved whole.

- **The full app's mod pickers hold what the base holds.** On the Plan and Item tabs, every base was treated
  as three prefixes and three suffixes: a Tenebrous Ring refused its fourth suffix, a Dusk Amulet its fourth
  prefix, and a jewel took a third modifier on a side it cannot have. The pickers now read the base's own
  slots plus any socketed rune, the same as the planners. Coming back to the Item tab also no longer deletes a
  fourth or fifth modifier on a side from a Rare.

- **The "I have an item" tab's one-orb check never quotes a price it doesn't have.** When today's price sheet
  has no price for a currency or an omen a row spends, that row now shows its odds with no price. Before, a
  Desecration whose bone had no price read "0 ex / orb", and a row with an unpriced omen (Omen of Light, a
  Crystallisation omen, a boss omen) read the orb's price alone, as if the omen were free.
- **The full app's Budget and Base cost read a decimal comma and a grouped thousand.** On the Plan tab both boxes
  were number boxes read as plain numbers, so "0,5" or "1 250" was lost or misread (Chrome's number box reads
  "0,5" as 5) and the craft was planned on the wrong base price or with no budget, without a word on screen. They now read prices the way every other price box does ("0.5" or
  "0,5", "1,250.5" or "1.250,5"), in links too.
- **"Show the whole plan" no longer blanks the page.** On a step that uses a Chaos Orb on a full side (the Speed
  boots example's step 2), opening the whole plan threw and the page went empty. A Chaos Orb's result is now read
  as a swap, one mod off for the one that lands, so no card is drawn with more mods on a side than it can hold.
- **"Which plan is cheaper" counts the first base, as the headline does.** The plan shown below read 1.2 div under
  a headline of 2.2 div for the same plan; each plan now includes the base, and a plan that is a ceiling says
  "at most".
- **A pasted Unidentified item is refused.** Its "Unidentified" line was read past, so an unidentified Rare was
  planned as a Rare holding no modifiers at all. It now asks you to identify the item and copy it again, and offers
  no plan until then.
- **"I don't have Lesser / Normal / Greater Essences" is honoured.** Ticking an essence level under the currency
  exclusions (or Greater in the "Greater and Perfect" shortcut) excluded nothing: plans still bought an essence at
  that level. Now no plan uses an excluded level, and an essence you still need is bought at the cheapest level you
  have left instead (a level with no price on the sheet is passed over the same way, never treated as free).
- **A pasted Mirrored item is refused.** A Mirror of Kalandra copy cannot be modified, but its "Mirrored" line was
  read past, so pasting one offered a craft the game would not let you perform. It now says the item is Mirrored and
  offers no plan, as it already did for a Corrupted item.
- **Essences now respect item level in the true cost.** The true cost could finish an item with a Perfect Essence,
  or Essence of Hysteria, below the item level its modifier needs (72 for a Perfect Essence; 65 for Hysteria's 30%
  Movement Speed on boots). The step routes already refused it; both now agree.
- **A price typed the German or Brazilian way reads right.** "1.250,5" (a dot grouping the thousand, a comma
  for the decimal) was read as 1.2505, a thousand times too cheap, with nothing on screen to say so. With both a
  dot and a comma in a price box, the one written last is now the decimal point: "1.250,5" and "1,250.5" both read
  1,250.5.
- **A split craft's step 2 can start over.** Crafting from a white base one side at a time, step 2 was priced as if
  a lost step-1 mod had to be rebuilt on the same item. It is now also priced starting over on a new base, and the
  cheaper is kept: on a caster wand wanting T1 Spell Damage and T1 Cast Speed, suffixes first went from 673 div to
  177 div (2026-11-20 prices). This is checked after the first plan is shown, on every craft however big, and the page says so while it
  runs; the plan on screen can be followed or shared meanwhile.
- **An item you hold never costs more than starting over.** The home page priced a held item with no way to set
  it aside, so once it went wrong the plan dug it out however dear: a Magic ring holding one of three wanted
  resistances read 109 div, beside 53 div for the same craft from a new base. It is now priced in the
  from-scratch plan too, from your item's own state, and the cheaper plan is shown (51 div for that ring).
- **Fracturing Orb results say what they lock.** A lock on a wanted mod read "Nothing that helps", a lock on a
  junk mod read "an unwanted prefix is swapped", and a card could merge the good lock with a bad one under the
  same words and show their chances added up.
- **Every result of a step has a card.** The plan's ladder numbered at most 120 states, and a two-mod amulet
  reaches 2,166: a result past the cap, wanted-mod hits included, had no card and read like "Fracturing Orb, then
  start over from step 1".

### Added

- **How rare each mod is.** The simple page's mod search shows, beside each mod, the chance that one new
  mod on a clean item of your base, at your item level and with your runes, is that mod at any tier
  ("1 in 14 (7.1%)"). The wanted-mods table shows it again at the tier you asked for or better, and changes
  with the tier. Desecrated mods give the chance per Desecration; numbers built on assumed weights (desecrated
  mods, jewels, rune pools) say "(estimate)". Essence-only mods say where they come from. A "Rarest first"
  button sorts the search by it.
- **The true cost plays the Omen of Whittling, with Greater and Perfect Chaos.** On a craft expensive
  enough for the omen to pay, the plan can now whittle off a junk mod with a Chaos Orb of any strength.
  It tracks which of your wanted mods' levels each junk mod sits under and shows them as their own
  steps ("1 under lvl 76"). Where it can't tell which mod is lowest, it assumes the omen takes one you
  want, and says so. A mod a bone placed counts by its own level too, and so does a wanted mod that
  rolled below the tier you asked for, so the plan can whittle beside either, or whittle it off on
  purpose. A craft the omen can't pay on solves exactly as before; held top-tier boots without bones fell
  from 643,088 to 487,700 exalts, and a held wand with four of five T1 mods from 15.9M to 3.06M.

- **Exhaustive search weighs the Fracturing Orb.** At the top Search effort the true cost can now lock
  one random modifier with a Fracturing Orb (on a Rare with four or more; each modifier is assumed
  equally likely, since the game says only "random"), and the route marks the locked one. It is off at
  the other settings because it makes big crafts several times slower: on 36 crafts measured on
  2026-11-18 it moved no answer by more than 0.03%. The simple page weighs it on every craft; a craft
  the orb cannot pay on (every finish cheaper than the orb) solves exactly as fast as before, while a
  mirror-tier one can fall a long way — a crit Bow from white, 5.93M to 1.12M exalts.

- **Share a craft, and the simple page remembers yours.** *Copy a link to this craft* puts the base, item
  level, mods, tiers, runes and price boxes in a link. Once the craft is worked out, the link also saves
  that exact plan on the server for good: whoever opens it gets the same plan at the prices it was worked
  out on, with nothing solved again, however long ago it was shared, and can work it out at today's prices
  with one click. A link copied before solving (or whose plan can't be fetched) fills the page and works
  the craft out. The page also keeps the last craft on this device, so a refresh no longer wipes it, and
  *Start crafting* picks up at the move you were on. A link naming a mod today's data no longer has for
  that base opens without it and says so.
- **A craft worked out once stays worked out.** The server now keeps every plan it has checked for good,
  not just for 12 hours. When the prices change, it re-prices that plan at today's prices and checks
  whether any move now does better, improving it until none does, so the answer is still the cheapest
  plan and comes back in seconds instead of waiting for someone's browser to solve it again.

- **Rings and amulets that hold a different number of prefixes and suffixes.** A Dusk Amulet or Ring
  holds four prefixes and two suffixes, a Gloam two and four, a Penumbra five and one, a Tenebrous one
  and five; Twisted, Lament, Distorted, Portent and Absent Amulets hold one fewer on a side or both. Each
  is now its own base in the picker, and a pasted one is read and planned with its real slots instead of
  three and three.

- **Streamer gear refreshes itself every week.** A Monday job reads each streamer's current gear from
  poe.ninja, runs the whole test suite on it, and merges it when every streamer came back and the suite
  passed — otherwise it opens a pull request marked REVIEW NEEDED. A week with no change opens nothing.

- **Crafts to try on an empty Plan tab.** *Or try one*: a caster Wand, a life and resistances Ring, an
  armour Body Armour and a Spirit Amulet, each loaded and solved in one click — chosen to settle exactly
  at Standard in a second or two, so a first visit sees an answer before learning the picker.

### Changed

- **The simple page works out a craft's steps at the same time.** On a computer with spare cores, both
  orders' steps run side by side (up to four at once) instead of one after another. The big checks for
  the Omen of Whittling and the Fracturing Orb still run one at a time, so a page never needs more memory
  than before. Each step's answer is the same as before.

- **Big crafts weighing the Fracturing Orb solve many times faster, on the same answer.** Each plan the
  solver tries is now priced exactly, a loop of the craft at a time, instead of by repeated sweeps that
  stopped a hair short; the solve with the orb starts from the plan without it; and on the orb's larger
  lattice the exact step runs straight away. A crit Bow from white went 167 s → 9 s, a held 6-mod Bow
  330 s → about 100 s (measured 2026-11-18). True costs elsewhere move up by at most 0.03% — the old sweeps
  read them slightly low — and no plan's first move changed on 32 standard crafts.

- **Every craft on the simple page is worked out on your computer.** The server no longer solves
  anything: it looks a craft up, and when another player's computer has already worked it out and the
  server has checked that plan, the answer is instant. A white-base plan your computer works out goes up
  to be checked the same way, so the next player gets it instantly. Only the craft and the plan are sent.

### Fixed

- **A Sanctified item pasted with Ctrl+Alt+C reads at the tiers its headers name.** Its scaled rolls
  (73% on a 75–79% tier) were read as a lower tier of the hybrid Physical Damage and Accuracy prefix
  plus an Accuracy prefix the item does not have. Ctrl+Alt+C prints every modifier on its own lines, so
  no line is split into two mods there, and each header's side and tier settle the mod (a scaled
  Rarity roll was read as the suffix, a scaled low roll as a Perfect Essence). A plain Ctrl+C of a
  Sanctified item now offers every tier the 78–122% scaling could explain, where it used to settle on
  whichever tier's range the scaled roll fell in, and allows for the scaling when it splits a summed
  line. For a Sanctified item Ctrl+Alt+C is exact; plain Ctrl+C leaves the tier as a question.

- **The home page no longer freezes on a big craft.** On a white Quarterstaff with seven top-tier mods
  the page locked up for about 10 seconds at a time once the first plan appeared, and for over four
  minutes as the final plan was drawn: it walked the whole plan again every time the progress bar
  moved. Each plan is now walked once, and the walk is about 20 times faster; working out where step 1
  usually ends, for step 2's price, now runs in short turns so the page keeps answering. The plans are the same.
- **"4 of 4 steps done · 100%" no longer shows while the Fracturing Orb is still being weighed.** A
  step counts as done only when its final answer is back; until then the line says it is still
  weighing the Fracturing Orb and the Omen of Whittling, and the bar stays short of the end.

- **A held item whose plan has one very large loop no longer stalls.** A Quarterstaff with T1 fire, cold
  and lightning wanting four T1 suffixes sat at "step 2 of 4, 42%" for hours: the exact solve could not
  settle a 53,817-state loop and fell back to slow sweeps. A stronger exact solve now settles it in
  seconds, to the same precision. A craft too big to also weigh the Omen of Whittling and the Fracturing
  Orb now keeps the plan without them and says so, instead of running out of memory.

- **The Fracturing Orb is weighed on crafts that used to be too big for it.** A fracture can never be
  undone, so the craft after it is a smaller craft of its own: the true cost now solves each "after
  fracturing this mod" piece alone, then the craft before it, and lands on the same answer with a
  fraction of the memory. That held Quarterstaff fell from 732M to 55.0M exalts with the orb, solved in about
  six minutes on a test machine where it used to freeze, and the plan shows every step after the fracture. A crit
  Bow from white weighing the omen and the orb together had fallen back to the rougher level tracking
  (4.87M); it is now solved fully, at 4.33M. The two are always weighed together.

- **Big Fracturing Orb crafts use more of your processor.** When a plan is solved in pieces split at
  the fracture, the pieces now run side by side on a computer with the cores and memory for it (Chrome,
  Edge and Firefox; Safari solves them one after another as before). Same answer, sooner.
- **The Fracturing Orb and the Omen of Whittling are weighed together on that Quarterstaff too.** Where
  tracking every modifier's level is too big, the plan uses the omen only after the fracture, and the card
  says a cheaper plan may exist. The held Quarterstaff fell from 55.0M to 10.05M exalts (about 40 minutes on
  one core of a test machine). The planner also stops sooner when a craft is too big, never fractures a held
  item where the lock could land on a modifier that can never finish, and starts over when the orb locks an
  unwanted modifier (the card says so where a spare slot could have kept it).

- **Pasted items read more of their mods.** A Physical Damage line that the game summed from the
  hybrid (Physical Damage and Accuracy) and the plain Physical Damage prefix is now read as both mods,
  each at its tier, instead of one "outside its tiers" hybrid. A weapon's own "+X% to Critical Hit
  Chance" is read and shown in percent (its tiers were stored a hundred times too big, so "+5%" was
  never read). "Loads 2 additional bolts" and "Grenade Skills Fire 2 additional Projectiles" are read.
  On the simple page, a pasted mod whose tier the roll leaves open is kept at the lowest tier it can be
  (and said so on the card) instead of quietly left off the item, and the mod search finds words in
  any order and accepts a line copied off an item, numbers included.

- **A plan that uses the Fracturing Orb can be checked and re-priced.** The server's plan check now works
  on a craft of any size (it stopped at 8,000 states, which an orb craft passes), reads a plan's
  Desecrations with the Omen of Abyssal Echoes as the same moves, and a re-priced plan from the library
  is carried on to the orb's moves where the orb now pays.

- **Step routes use the Annulment and Erasure side omens.** When a step removes one modifier, the route
  can now buy the Omen of Sinistral or Dextral Annulment (or Erasure, with a Chaos Orb) to pick that
  modifier's side, as the true cost already did: on an item with two prefixes and a suffix, removing
  a chosen prefix goes from 1 in 3 to 1 in 2.

- **The true cost now plays the Orb of Alchemy and the Omen of Greater Exaltation.** The step routes
  already used both; the expected cost did not, so it could miss a cheaper way. Measured on 2026-11-18: a
  Ritual tablet 2.7% cheaper (Alchemy first); high-end crafts that buy Perfect Exalts now add two mods
  with one where it pays.

- **The biggest crafts get an exact cost instead of a bound.** A craft too large for the exact step
  (over about 8,000 positions, such as six target mods on a held Rare) used to creep toward its answer
  and stop at a range; it is now solved exactly in pieces, with memory in proportion to the craft.
  Measured on 2026-11-18: a held Wand with six Tier 2 targets went from a bound after 18 minutes to an
  exact cost in 38 seconds, and six Tier 2 Wand mods from white 103 s → 70 s, the same cost to every digit.

- **Slow crafts solve in seconds instead of minutes, with the same answer.** The part of the true-cost
  solve that plans without starting over used to creep toward its answer one sweep at a time, millions
  of sweeps on some crafts; a craft that does not settle quickly is now solved exactly instead. Measured
  on 2026-11-17: three Tier 1 Wand prefixes from white 102 s → under 1 s, five Tier 2 Wand mods 239 s →
  21 s, the same cost to every digit shown. The simple page and the solve server also now use the
  faster of the two solvers the main app already used (a three-mod boots craft 15.9 s → 0.6 s).

- **Boss-omen Desecrations are no longer priced too high.** The three mods a Desecration offers are
  always different mods, but the planner treated them as three independent draws that could repeat. For
  a plain bone that barely matters (its pool is hundreds of mods), but an Omen of the Liege, Sovereign
  or Blackblooded draws from a pool of one to eight mods a side, where it does: a two-mod pool shows
  the wanted mod every time, not 87.5% of the time. Crafts that use a boss omen get cheaper, some by a
  lot.

- **True expected costs are no longer overstated when junk sits on the item.** The model left a junk
  modifier's family in the next roll's pool, where the game takes it out, so every roll with junk on the
  item was priced a little worse than it is. Measured against the plan played on real items, costs were
  2–12% too high — worst on Precursor Tablets, whose pools are small. They now agree within 2%. Costs
  with a paid base or on tablets drop by those amounts; crafts that bin every miss barely move.

- **A craft loaded from scratch no longer keeps the last craft's free slots** — a streamer's item sent to
  the Plan tab carried over "any prefix / any suffix" slots it never asked for.

- **What do you want next?** A 💡 button in the header opens a box to say, in your own words, what the
  app should do next. It goes to the same inbox as ratings, marked apart, with the same privacy — only
  your words and the app version are sent.

- **Big crafts with bones settle, and faster.** With a bone priced, a big craft from a white base could
  run past its Search effort with no number at all — at Standard, Amulets and Rings with five modifiers
  did. The Plan tab now solves such a craft without Desecration first and starts the solve with bones
  from that plan: the same exact costs, 2.5 to 9 times faster, and those crafts settle at Standard. If the
  solve with bones still runs out, the plan without Desecration answers as a ceiling — "≤ x", with its
  route — saying that bones can only make it cheaper.

- **What a craft can cost — not only on average.** Under the true expected cost on both gear tabs, *Play
  it out* plays the plan on real items for a few seconds: half the crafts cost less than X, the luckiest
  and unluckiest 1 in 10, and the curve of how often a craft finishes within a budget — with the Plan
  tab's Budget read against it. Every plan can be played out now, a Desecration's offer (and an Omen of
  Abyssal Echoes' reroll), an Essence, a Perfect Essence and an Omen of Light included.

- **Craft to sell.** On the Plan tab, type what the finished item sells for, beside its trade search: the
  verdict (profit or loss per item, the white base counted), and once played out how often one craft
  pays for itself, how many to craft, and every move on the bill — the Tablets tab's tools, shared.

- **Craft along: follow the plan with the game open.** Under the true expected cost, open *Craft along*:
  it shows the next orb for the item you have now; use it in game, pick what happened, and the next move
  comes up — no new solve. It keeps count of what you have spent, says which of a Desecration's three
  modifiers to keep (best first) and, with an Omen of Abyssal Echoes, when to throw them back. Undo takes
  back a mis-click, and your place is kept in this browser. On both gear tabs, for an exact result.

- **A "New" badge on the Tablets tab**, so a returning player sees it is there.

- **Make the tablet watch list your own.** Add your own sets to *While you roll for that, these can land*
  (one modifier, or two that land together) and hide the built-in ones; both are kept per tablet in your
  browser, and each change recounts the craft with the list as it stands.

- **What to do with each tablet.** The route only followed the crafts that go well, so it never said what to
  do with a Magic tablet that rolled a prefix, or a Rare with a junk prefix and suffix.
  A table on the result now lists every tablet the plan can leave you holding and its next move — or *Stop:
  run or sell it, start a new one* — with what finishing still costs, straight from the solved policy.

- **Plan a tablet craft from a Magic tablet, not only a plain one.** *Start from*: Plain tablet · Magic ·
  one prefix · Magic · one suffix, beside its own price box and trade search. The solve starts from that
  Magic tablet (holding the commonest unwanted modifier on its side that blocks nothing asked for) and buys
  another on every start over (`rebuyable`). Priced at what the Magic tip says it is worth, the plan from it
  costs exactly what the plan from plain tablets does — checked on the Ritual reroll, 10,017.3 ex both ways.

- **Tip: buy a Magic tablet instead of a plain one.** The two a market lists — one prefix and no suffix,
  one suffix and no prefix — each priced from the solve (a plain tablet + V(plain) − V(that tablet)) with
  the most to pay and an exact trade search on the site's empty-prefix / empty-suffix filters. Ritual
  reroll: the prefix one ≈ a plain tablet, the suffix one ≈ half.
- **Where a tablet craft stops paying.** Beside the verdict: *Pays while a plain tablet costs X or less* —
  the plan's plain tablets and orbs per craft, held fixed, solved for the price that breaks even (a
  floor: the plan adapts to any other price) — and *or while it sells for Y or more*. Ritual reroll:
  ~154 ex; re-solved at exactly that price it comes out even (−0.2 ± 5.5 chaos).

- **"How is this worked out?" under the tablet profit.** The verdict taken apart: every orb and plain
  tablet one craft uses on average, count × price; the tablet and each set sold on the way, count ×
  price; the difference; and how sure the average is (±, 19 times in 20, from the crafts played out) —
  flagged when a thin profit is inside that margin.

- **Plan a run, on the Tablets tab.** Once your tablet has a price: how many to craft to come out ahead
  9 times in 10, what that run should make, and how much currency to have on hand before its sales pay
  you back — with 1, 10 and 100 beside it for scale. Played out by resampling the crafts the replay
  measured (tabletRun.ts). The Ritual reroll at 130 ex a plain tablet: 94 tablets, ~2,050 chaos, ~1,430
  chaos on hand.

- **Every item the planner shows has a Search on trade button.** The target item — beside the target
  list, before anything is computed — the finished item (*Or buy it already made*, beside the true
  expected cost), every row of *Start from an item you buy instead*, and every row
  of the Item tab's *What to look for when you buy one* open the official trade site on that item: its
  class, its rarity, each modifier at the tier your craft asks or better, instant buyout, cheapest first.
  The trade ids come from Exiled Exchange 2's data, matched to every gear modifier — Essence, Perfect
  Essence and Desecrated ones by their wording — 3,026 of 3,086 modifier lines; a **≈** marks a search
  looser than the item.

- **Precursor Tablets have their own tab.** Pick a **Ritual**, **Overseer** or **Temple** tablet, add up
  to four modifiers with the same search-and-add picker as gear, and the same solver that prices gear tells you what rolling it costs —
  for a FULL tablet, since one is always run with all four: whatever lands beside your picks is kept, the
  empty slots are filled with Exalts at the end, and the plain tablet you start from is counted — with the odds
  of each modifier beside it (*1 in 7 rolls on this side*), and the pairs that can never share a tablet
  greyed out with the reason. Nobody publishes tablet weights, so the odds rest on **Morce Faster's**
  rolling data: 19,147 modifiers counted across the three tablets, credited on the tab.
  The market half is yours to drive, because no feed lists tablets: every row has a **Search on trade**
  button that opens the official site with an instant-buyout search for an unused tablet (10 uses left) filled in, and a box for the price you read there.
  The plain-tablet price box has one too: **Find a plain one on trade** lists Normal tablets of the kind picked.
  Every price box takes **ex, chaos or div** — whichever the listing is in — converted at the price sheet's rates.
  The tab shows its numbers in **chaos** by default, the currency tablets trade in; switch to ex or div at the
  top of the result, and the pick is remembered. New price boxes start in the same unit.
  Prices stay in your browser with the day you typed them, and sit next to what crafting costs.
  And while you roll for what you asked for, other things land — the **watch list** shows the valuable
  ones, in four tiers from super jackpot to good, set per tablet from what each sells for (an extra
  Favour reroll plus an extra Rare modifier on Unique monsters is a super jackpot on Ritual). Where the roll matters
  the row names it — rerolling Favours **3** times is its own row. Each says how often it turns up on the
  way (measured by playing your plan out thousands of times, with the progress bar following along), with
  its own search and price box; price one above your own craft and
  the tab says so: that is the tablet to stop on.
  Type what your tablet sells for and the tab answers **is it worth crafting**: the profit or loss per
  tablet on average — net of what you sell on the way: price a set in the watch list and the craft is
  recounted with you selling it whenever that beats carrying on —
  what half the crafts cost less than, what 1 in 10 costs more than, and how often you finish within the
  sale price — drawn, too: spend-against-get bars and a chart of how often a craft finishes within a
  budget, shaded up to the sale price, with each watch-list tier in its own colour. The rarest pairs solve exactly now (the tab uses the app's Search effort). A short **Why
  this plan** says how the plan gets there — fresh tablets, Chaos rerolls, or a mix — why that is cheaper
  at these prices, and what an average craft uses.
- **"Any prefix / any suffix" — a slot you don't care about.** A target list has always meant *these
  modifiers and nothing else*, so anything you had not named had to come off before the app called the
  item finished. The only way to say "three prefixes I want, and whatever lands in the last suffix is
  fine" was to name every remaining suffix as an alternative in one slot — and on a Sceptre that is
  twelve alternatives, seventeen candidates, past the nine the model will enumerate. Pick **Any prefix**
  or **Any suffix** from the mod picker instead. The craft finishes with anything in that position, or
  with nothing in it — you can always Exalt or Desecrate afterwards, and whatever lands counts.
  It is *cheaper* to solve than the workaround rather than dearer, because a free slot adds no states
  and lets a bad roll on that side count as a finish. Measured from white on Sceptres, five named
  modifiers: **366.84 ex strict → 191.27 ex** with one free suffix, and the solve got faster (4.5s →
  3.7s). The workaround — four alternatives in the sixth slot — costs **402.08 ex** and takes 94s.
  On the **Item tab** the step-by-step plan understands it too, and leaves a modifier you tolerate where
  it is instead of annulling it: on a held Sceptre wanting five modifiers, the chance per attempt goes
  from **0.144% to 0.865%**. The Lab's step routes deliberately do not use it, and say so — a route has
  to name the modifier every step aims at, so it cannot decide after a roll which one was the spare.
  That is the true expected cost's job, and it does it.
  Free slots travel in share links under their own link version, so an older build refuses a link
  rather than quoting the strict craft's price for it.
- **Step routes can roll a throwaway for a Perfect Essence or Alloy to eat.** An Alloy or Perfect
  Essence removes one of the item's modifiers at random as it adds its own, and a route could only offer
  it something already on the item. From an item holding only mods you want that meant no route at all
  — a Magic Sceptre with two Alloys to add got *No step-by-step route*. From scratch it was worse than a
  refusal: the essence ate one of your targets and the route rolled it again. A route can now roll a
  **throwaway** — anything, on either side — right before the essence, which removes it. The reported
  Sceptre gets nine routes. From scratch, measured on a fixed price sheet, a Sceptre with one Alloy got
  **6× likelier** (best route 1 in 47,000 → 1 in 7,800) and its cheapest **4.5× cheaper** (11,731 →
  2,595 ex); the six-modifier Spirit Star with two Alloys got **55× likelier**. The odds stay exact: a
  throwaway is always removed on the very next step, so which modifier it was never changes a number.
  Crafts without a Perfect Essence or Alloy get byte-identical routes. Crafts with one take longer to
  plan — the Spirit Star went from 0.4 s to 2 s, well inside the default search effort.

### Fixed

- **Life Regeneration and Leech read in the game's own units.** The game stores a few stats finer than
  it prints — Life Regeneration per MINUTE, Leech in hundredths of a percent — and the data kept the
  stored numbers, so a Body Armour's best Life Regeneration tier read "1986–2160 Life Regeneration per
  second" where the game says 33.1–36, Leech read 600–690% for 6–6.9%, and a Ritual tablet's free-reroll
  chance 300–600% for 3–6%. 311 ranges over seven stats now ship as printed, the refresh converts them
  on every rebuild (tools/refresh/displayUnits.mjs), and the trade searches ask for the printed numbers.

- **The route shows the way crafts that finish actually go.** It followed only rolls that moved strictly
  closer, and on a craft that starts over the one such roll from the start is the lucky one: a Ritual
  reroll read "Transmute (0.3%) → Regal → ✓" beside a plan that plays Chaos 28 times a craft. It now
  follows the rolls the finishing crafts come through — *Transmute → Regal → Chaos* — and each step also
  says how often it finishes the item outright and how often nothing changes and you play it again. On
  an item you hold nothing can fail, so the route there still follows the likeliest roll that moves
  closer, and it now backs out of a roll that only loops back instead of showing no route at all.

- **"What Chaos does from here" says what one Chaos really does.** A step into the target read "clears 2
  junk mods" when a Chaos had swapped ONE junk suffix for the target — every finished state is drawn as
  one clean goal, so comparing junk against it counted the junk left on a spare slot as cleared. A step
  into the goal now names only what it lands. And junk is compared per side: a Chaos whose new junk
  landed as a prefix read "no change", beside the roll that really changed nothing; it now reads
  *clears a junk suffix · adds a junk prefix*. On every graph, gear included.
- **A step that finishes the item says what it leaves, and counts all of it as onward.** Finishing
  outcomes are drawn as one goal, so a Regal that finishes a Ritual tablet read "magic · 1 mod → 1 mod,
  51% onward" — it now reads *adds a junk suffix (51%) or a junk prefix (49%)*, 100% onward, and a
  Chaos that lands the target *clears a junk suffix · most likely lands …*. Each step into the goal is
  one edge now, carrying the finished items it stands for; costs and plans are unchanged (the identity
  recording still matches byte for byte).

- **A tablet with four rare modifiers no longer ends in "a craft ran past 1000000 moves".** Playing such a
  craft out takes hundreds of thousands of orbs and fresh tablets EACH; the tab now stops after a few
  seconds and says so in words (*too long a craft to play out — about 270,183 orbs and fresh tablets a
  craft*), once, under the cost, which still stands. And when the solver stops before a number, it no
  longer says it "ran out of time … a six-mod target": it had used its sweeps, not its time.
- **Ritual's watch list has Omen chance on its own**: *Ritual Favours in Map have #% increased chance to be
  Omens*, *good*, ~1 div at any roll (priced from a real tablet). It lands about one suffix roll in 15,
  so at that price it reshapes Ritual crafting: aiming for it pays ~+11 chaos a tablet at 120 ex a plain
  one, and the reroll craft sells ~10 of them on the way.
- **Temple's watch list has a new pair**: a Vaal Beacon Unique Monster chance with the extra-Crystal
  chance, *very good* (~3 div).
- **Every tablet you pick now gets a number, at any Search effort.** A tablet's four rarest modifiers
  never settled before — Standard gave up in 1.5 s, and even Exhaustive's twenty million sweeps
  "settled" short of the answer, so the planner flipped between two plans forever. A tablet's lattice is
  a few hundred states, so the tab now solves it the sure way: each plan costed by solving its equations
  outright instead of iterating them. Ritual's four rarest: ~9.2×10⁸ ex, in 0.08 s. Where the old solve
  worked, the numbers are the same to the decimal; the two that needed Exhaustive move by 0.2–0.3%.

- **A craft that can only finish by starting over no longer quotes "at most 0".** With Chaos and Annul
  both turned off, a tablet full of the wrong modifiers can only be binned, and the true expected cost
  came back as "≤ 0" — or, with the other solver, no number at all. It now solves exactly (a Temple
  tablet wanting Unique Monsters' extra Rare modifier: 387 ex). The same bug gave a Wand from the
  streamer gear, with a desecrated target, "≤ 0"; it is 55,651 ex.

- **The true expected cost now knows that another modifier of your target's family blocks it.** A
  family can hold different modifiers — a Wand's Fire, Cold, Lightning, Chaos and Physical spell damage
  are one; so are its "+level to … spell skills" — and while any of them is on the item, yours cannot
  roll. The true cost counted them as harmless junk, so on a craft that keeps rolling with one on board
  it came out low: played out on real items, a Wand wanting +Fire spell levels from a 30 ex base cost
  **4.3% more** than quoted, and **6.2% more** with Fire damage added. The model now treats them as
  blocking, and its plans get cheaper for it — those crafts cost **1.6% and 2.9% less** to follow. The
  quoted number now runs a little *high* on such crafts (up to 7% on those Wands), from an approximation
  the model still makes: it does not take a junk modifier's own family out of the next roll. With a free
  base almost nothing moves — at most **0.1%** across the ten streamer items that settle — and crafts
  naming no such modifier are unchanged to the last digit. The graph says **blocked** rather than
  *off-tier* now, because a lower tier is only one of the two reasons.
- **A tab left open overnight failed on its first plan.** The site is updated every morning when the
  prices refresh, and a tab opened before that asked the new site for the old price file — which no
  longer exists — then failed with a meaningless error. The first plan in an old tab now works,
  because the data is loaded as soon as the page opens rather than on the first click.
- **In a tab older than the site, a cancelled plan then hung forever.** The next plan now says the
  site was updated and offers a **Reload**, which keeps your targets.
- **A failed data download no longer breaks the page until you reload** — the next plan tries again —
  and when one fails, the message now names the file and the error instead of a JSON parse error.
- **The Item tab's step-by-step routes never said why they had none.** When the step planner can't lay
  out a craft, the panel showed a generic guess — "usually the target needs more mods than fit, or a
  tier gated above the item level" — under a heading claiming every path had scored 0%. It now says
  *No step-by-step route for this craft*, gives the planner's own reason, and points to the true
  expected cost above, which isn't limited to fixed routes. The craft that exposed it — two Alloys to
  add on a Magic Sceptre — now gets routes instead; see *throwaway* above.
- **"Your item has done X% of this craft" now uses the same unit as the cost above it.** It could read
  "saves 3,321 chaos" one line under "1,733 div".

## [1.1.0] - 2026-09-16

### Added

- **Runes that change what an item can hold.** Two socketables alter the rules a craft obeys, and the
  app now plans with them: **Astrid's Creativity** allows a *second* crafted modifier, and **Serle's
  Triumph** a *fourth suffix*. Tick the ones you have socketed in either tab and every planner sees
  them; they travel in share links too, under their own link version, so an older build refuses a link
  rather than quietly planning the wrong item. The item keeps what the rune allowed after the rune is
  swapped out, so a plan may end by replacing it.
- **The six "Can roll …" runes now add their modifiers.** *Thrud's Might* (Destruction, weapons),
  *Uhtred's Sidereus* (Chronomancy, boots), *Kolr's Hunt* (Marksman) and *Katla's Gloom* (Decay, both
  gloves), *Vorana's Carnage* (Berserking, helmets) and *Medved's Tending* (Soul, body armour). Tick one
  in the **Runes** row and its modifiers appear in the pickers and in every plan; untick it and they
  leave again — 439 modifiers in all. Each rune's restrictions are the game's own: the caster-only
  Destruction modifier stays off a quarterstaff, and a Soul defence modifier only appears on the armour
  whose attributes grant that defence.
  **Their odds are an estimate and the app now says which estimate.** The game's data publishes no
  spawn weight for any of these, so one is assumed — and because weight decides the odds of *every*
  random step, a craft with a pool rune socketed says the whole thing is ballpark rather than blaming a
  Desecration the player never used.
- **The item a player asked for can now be planned.** A rare Sceptre carrying four rolled modifiers
  *and* both Puppet Master Alloys was refused outright — "an item can hold one essence modifier" —
  because one crafted modifier is the game's rule (0.5.0: "items can only have 1 crafted modifier at a
  time") and poe.ninja files every Essence, Perfect Essence and Alloy modifier as crafted. What lifts
  it is an Astrid's Creativity, which the refusal message now names.
- **A crafted modifier may share a family with a rolled one.** Real uncorrupted items carry a rolled
  and a crafted resistance of the same family side by side — three of them across the streamers read
  here — so crafted modifiers now exclude only other crafted modifiers. Crafts that ask for both a
  rolled and a guaranteed version of one stat are plannable for the first time.
- **Streamer gear reads crafted modifiers, and the runes socketed in it.** A crafted line carries no
  stats this app could match, so nine of them across five characters were listed as unread and the
  items looked emptier, and cheaper to finish, than they are. They resolve from the game's own modifier
  id now: 204 modifiers placed with 17 unread becomes **213 with 8**. Socketed runes are read as well,
  and **Craft this from scratch** plans the craft that actually produced the item rather than one the
  planner would refuse. One line stays unread on purpose — a Genesis Tree ring craft, a mechanic this
  app does not model, named rather than guessed at.
- **Rate the app.** A **💛 Rate the app** button in the header opens a small box: 1–5 stars and an
  optional "what's good, and what isn't?", and nothing else — no email, no name, no account. It reaches
  the maintainer through the site's first server function, `/api/feedback`, which accepts a rating
  only after Vercel's invisible BotID check (no puzzle for the player), then forwards the stars and the
  words — nothing that identifies the player — to a private Sentry project. Until that project is set
  up, the box says ratings aren't switched on and points at Discord.
- **Start from an item you buy instead.** Asked for fubgun's staff: "I enter how many mods the starting
  item should have, and you find the best way to the full item from the best first ones." A craft
  planned from scratch now lists every Magic and Rare item already carrying 1 to n−1 of the targets —
  pick how many — with what finishing from it costs and what it is worth paying for (crafting from
  scratch minus finishing). Type the trade price you find and each item shows its total against
  crafting from scratch, the cheapest tagged as the best buy; click **Route** for the route from it, ending where the plan would start over from a white
  base. All of it comes from the one solve the Lab already runs — no second solve, however many sizes,
  prices or routes you look at. On a streamer's item, **Craft this from scratch** leads there. It is its own section on every craft
  planned from scratch, open by default; **Hide** keeps it folded on later crafts until **Show**. When
  the solve stops before its costs settle, the section says so and offers **Compute again at** the next
  Search effort, in one click, rather than disappearing.
- **Ancient bones and the Omen of Abyssal Echoes.** Both answer "wouldn't we have better odds?". An
  Ancient bone ("Minimum Modifier Level: 40") offers three mods with every ordinary tier below level 40
  taken out — nearly twice the chance of a top tier on a Wand, for a bone that costs about 1,000ex. The
  omen lets you throw a bad offer back once for a fresh three, and is spent only if you do. The planner
  weighs both on every Desecration and the Quick check shows their rows. With the floor fix below,
  ordinary 3–5 mod crafts measured 32–62% cheaper and mostly faster to solve, and fubgun's Aldur staff
  falls from 705 to **596 divine**. Both can be marked "I don't have this"; Desecration now lists
  Preserved and Ancient.
- **The Quick currency check offers Desecration.** Asked "it says Exalted Orb but we could desecrate
  also?", the honest answer was that the panel only ever knew six orbs. It now shows a **Desecration**
  row on every add, plus a **Desecration + Omen of the …** row when the mod is a carved one, and
  carved mods are selectable in *Mod to add*. The odds are the three-mod offer a bone actually gives
  you, not a single draw — on a nearly-finished Wand wanting `+# to Intelligence`, a bone reads 26.8%
  at 0.62ex against the Exalt's 12.6% at 1ex, which is 3.5x cheaper per success and was invisible
  before. Essences and orb strengths are still absent, and the guide says so.
- Two rules the panel now states rather than hiding: an item holds **at most one desecrated mod**, so
  the row is refused while a carved mod is on it; and the boss omens work on a **Weapon or Jewellery**
  only, so on armour the row says why instead of vanishing.

### Fixed

- **GitHub's code scanning (CodeQL) findings are fixed.** Two patterns that read poe.ninja's streamer
  data could slow down quadratically on a hostile line — `[` after `[` with no closing bracket, or a
  long run of digits. They run only in the periodic streamer job, never in a player's browser, and now
  read each line in one pass. The rest were in tests and a measuring script: a hand-escaped pattern and
  a pattern built from a command-line argument now compare plain text, and a test that stripped HTML
  with patterns now parses the page.
- **Typing a trade price in "Start from an item you buy instead" works as expected.** Reported "when I
  try to change the prices it does not work". Two faults, both reproduced in Chrome on the live site: the
  price box silently dropped a comma, so "0,5" was read as 5, ten times the price; and the list
  re-ranked on every key, so the first digit sent the row to the top and the box you were looking at
  now belonged to another item. A comma is now a decimal point, a box turns red when it cannot read what
  you typed, and the rows stay put — the cheapest item you priced is tagged **best buy** instead, with a
  line saying whether it beats crafting from scratch. The panel also reads more plainly: the from-scratch
  cost stands on its own line, each row is tagged Magic or Rare with one modifier per line (a two-line
  modifier such as Spell Damage / maximum Mana no longer reads as two), the unit sits beside every price, each
  total says what it saves, and every row has a **Route** button. A route on screen is no longer redrawn
  on each key typed.
- **"What to look for when you buy one" counted a slot of alternatives wrongly, and priced a carved
  modifier on the wrong item.** A Cold-or-Lightning slot plus Cast Speed listed 8 items where there
  are 4 — "Cold + Lightning" as two modifiers, and Cold and Lightning as two items at one price. An
  item already holding a desecrated modifier was priced as if it could still be desecrated; it is now
  priced as the real item, which cannot. Crafts without alternatives or carved targets are unchanged.
- **Reset and a base change now clear the "True expected cost" card** — it stayed on screen for a
  craft that was no longer there.
- **Transmutation and Augmentation roll at modifier level 55 (Greater) and 70 (Perfect), not 35 and
  50.** Every orb had the Exalted Orb's ladder, so a Greater or Perfect Transmute could land a mod whose
  best tier is 54.
- **The planner considers Desecration for ordinary mods again, whatever a bone costs.** Asked "why do
  we not desecrate also, wouldn't we have better odds?" on fubgun's Aldur staff, the answer was that a
  price rule had switched bones off: it allowed them only while a bone cost less than three Exalted
  Orbs, and since early September none has (jawbone 4.2ex, rib 21ex, collarbone 110ex). The rule assumed
  three Exalts could stand in for one bone, but they put three mods on the item where a bone puts one,
  kept from three offers — and on a high-tier craft a miss costs far more than the bone. With bones back
  that staff costs **705 divine instead of 7,445**, and ordinary 3–5 mod crafts measured 11–73% cheaper.
  Solves that use them take 2–8x longer: two five-mod crafts that fit the Standard effort now need
  Exhaustive.
- **The Aldur staff's sixth modifier is "Extra Cold or Extra Lightning", not Cold alone.** Passion of
  Aldur converts either one to fire, so both finish the craft — asking for Cold alone threw away every
  roll that landed Lightning, and quoted a dearer craft than the real one. "Craft this from scratch" and
  "I have some of these" now send one slot holding both, and the rune note beside the targets counts
  that slot once ("2× fire", not "3×").
- **Crafting a streamer's Aldur-rune item from scratch sends all of its modifiers.** fubgun's staff holds
  two "Gain #% of Damage as Extra Fire Damage", made by rolling Fire and Cold and then socketing a Passion
  of Aldur. The Streamer gear tab was built to send that six-modifier craft, but in the app it sent five
  and never mentioned the rune — and the Lab's rune suggestion for two "gain as extra" targets never
  appeared either. Both work now.
- **The Streamer gear tab reads "reduced" modifiers.**
 "#% reduced Attribute Requirements", "reduced
  Duration of Bleeding" and "reduced Poison Duration" on you, and a belt's "reduced Flask/Charm Charges
  used" always showed as "could not match" on a streamer's item, though pasting the same item read
  them. The game data sends these as negative numbers, and the reader flipped the sign a second time.
- **Items on 1,019 more bases are recognised.**
 Pasting an item — or reading a streamer's gear — said
  "not a base in the 0.5.0 data" for every Ezomyte, Maraketh, Vaal or Karui base and every Runeforged or
  Runemastered one: low-level bases like Leather Vest, and endgame ones like Sekhema Sandals and the
  Akoyan Spear. The data had them all along; the data pipeline built each base row from one variant and
  named only that variant's bases. It now also names every variant that rolls the identical pool,
  checked modifier by modifier on each refresh. No modifier, weight or price changed. The Streamer gear
  tab shows the 11 items it could not read before.
- **An item can only hold one fractured modifier
, and both tabs now say so.** You could mark every mod
  on your item as fractured, which describes an item that cannot exist — the Fracturing Orb's own text
  is *"Fracture a random modifier on a rare item with at least 4 modifiers"* and *"Cannot be used on
  Fractured items"*. Marking a second now releases the first, the way the one-carved-mod rule already
  worked, and the note under the item says why. A share link carrying two is clamped on decode, across
  both sides, since the cap is per item. Deliberately **not** gated on "at least 4 modifiers" — that is
  a rule about applying the orb, not about the item afterwards, and annulling a fractured item down to
  two mods leaves the fracture in place.
- **"Copy my current mods" copies the tier too.** It set every target to the *worst* tier, which was
  the only honest option while a held mod had no tier of its own — now that the item builder carries
  the real one, it copies that, and the row reads `✓ on your item (T2)` rather than asking you to
  re-roll something you already have.

- **Alloys are named and priced properly.** The 13 Runes of Aldur Alloys were already modelled — poe2db
  files them beside the Perfect Essences because they share a mechanic — but under a name the pipeline
  invented (*"Perfect Essence of Sovereign Alloy"*; the game says **Sovereign Alloy**) and a price
  nobody set. All 272 of their mods carried one fabricated value, `4.331 ex`, the generic
  perfect-essence median, because the price lookup asked poe.ninja for `perfect-essence-of-…` and the
  Alloys are served under bare names from a feed the refresh never fetched. Now fetched from
  **`type=Verisium`**: 272 of 272 priced, **13 distinct prices from 3.63 to 2,261 ex**. Celestial Alloy
  was being charged **1/522nd** of what it costs — and the optimizer ranks plans by cost, so that did
  not just understate a total, it made Alloy routes look like the bargain of the frontier.
- Alloys are labelled `· Alloy` rather than `· Perfect Essence` in both pickers, and the entries the
  price sheet has to infer rather than observe **fell from 58 to 41**. The `source` line shown under
  every cost also stopped claiming omens are hand-transcribed "(no API serves them)" — they have come
  from the Ritual feed since 2026-09-02.

### Added

- **Wand and staff bases are split by spell element** (42 bases → 52). Reported as *"a cold wand base
  can only roll +x to cold spell skills, and not fire"* — true, and the dump says so outright: a base
  carries `no_fire_spell_mods` and friends, and every mod they gate lists that tag at weight 0. The
  refresh had deliberately skipped those variants, so the app shipped the unrestricted **Attuned Wand**
  as "Wands" — right for 9 of 18 wand bases, wrong for the other 7. Pick your base in the **Variant**
  menu: `Cold only · Frigid Wand`, `Chaos only · Primordial Wand, Withered Wand`, and so on, named by
  the base you actually own. Only Wands and Staves are affected; Quarterstaves' `ezomyte`/`maraketh`
  cultural variants gate no mod at all and stay collapsed.
- The correction is not just the missing rows. Gated mods stayed in the **denominator**, so the app
  understated the odds of every mod that *is* legal: one Exalt landing `+X to Level of all Cold Spell
  Skills` goes **2.273% → 3.030%**, and a 3-target cold craft **0.0072% → 0.0146% per run (2.03×)**,
  with two plans on the frontier where there had been one. The old error ran conservative, which made
  exactly the bases a cold or fire caster would buy look worse than they are.
- **The base picker names real game bases.** `listBases` had always thrown the data's name away and
  synthesised one from the id; it now prefers the data's when it carries more, which is what lets a row
  say `Frigid Wand` rather than `Wands cold`. Developer placeholder bases (`[DNT…]`) are filtered out.

### Fixed

- **115 mods labelled themselves with their WORST roll.** Reported by a player wanting `+5 to Level of
  all Fire Spell Skills` who was shown *"+1 to Level of all Fire Spell Skills"* beside a dropdown
  reading `T1 · of Inferno · ilvl 81 · 5–5`, and left to join the two up. `cleanText` in the refresh
  only collapses a *parenthesised* range to `#`, and RePoE renders a fixed roll without parentheses —
  so the literal from `tierIds[0]`, the worst tier, survived into the label of every tier.
  `15% reduced Attribute Requirements` really goes to **35%**. Fixed in the generator
  (`tools/refresh/modText.mjs`, so a refresh cannot put it back) and in the shipped data, by one rule a
  test holds both to. It rewrites only what it can prove — the rolls must vary, the worst must be a
  single value, and the text must hold exactly one number matching it in *magnitude*, since the sign
  lives in the words. One mod of the 115 has no number at all (`Loads an additional bolt`) and is
  correctly left alone.

### Added

- **A mod now reads with the numbers the tier you picked actually rolls** — `+5 to Level of all Fire
  Spell Skills`, not `+#`. On target rows in both tabs and on the item's own mod chips, resolved
  against that row's tier. The browse list keeps its `#`, because no tier has been chosen there yet.
  Mods with two or three values (153 of them) fill in order: `101–151 to 152–220 Physical Thorns
  damage`.
- **A fixed roll stops printing as a range.** The tier label said `· 5–5`; it says `· 5`. Negative
  rolls show their magnitude, low to high — `#% reduced Charm Charges used` is stored `[-10, -8]` and
  now reads `8–10` rather than `10–8`.

- **You can say what tier your mods are actually rolled at.** Reported as *"we cannot differentiate
  what mod we want / are going to add from the mods that are already there"*. Every held mod was
  recorded at its BEST tier with no control to change it, so the app assumed your item carried a
  perfect roll of everything on it. Each mod on the item now carries the same tier selector the target
  rows have. This is not cosmetic: `classifyStart` grades a held mod against the tier you asked for —
  at or above it the planner keeps the mod, below it the mod is **blocked** and has to come off before
  the slot can be re-rolled — so that whole branch of the engine was unreachable from the UI. On a Wand
  wanting T1 `#% increased Chaos Damage`, holding it at T1 costs 439,140 ex and holding it at T8 costs
  **501,850 ex**, a 14% difference the app had no way to be told about.
- **A target row now says which of three things it is, and says it where you look first.** Each row
  carries a coloured left stripe and a labelled badge: `✓ on your item (T3)` (green — your roll is at
  the tier you asked for or better), `↻ yours is T8 — must re-roll` (amber — you have the mod but too
  low, which is *worse* than not having it, since the slot and family are occupied and the bad roll
  must be stripped), `+ to add` (blue — not on the item yet). It showed only "already have", keyed on
  the mod id alone, so the middle case rendered green; the first fix put all three in a 10px badge on
  the right edge, which read as decoration.
- **A tally above the list** — `3 slots: 1 already on your item · 1 to re-roll · 1 to add`. Counted by
  SLOT rather than by target, because a slot's alternatives are one position filled by whichever mod
  lands, so three candidates must not read as three mods you need. The rows themselves cannot be
  grouped into those three sections for the same reason: a slot's members can be in different states
  and have to stay together.
- **The target picker offers mods you already hold**, labelled `· on your item`. It reused the Quick
  check's add list, which excludes them — so *"I have this wand, I want the mana roll better"*, the
  commonest from-item craft there is, could not be expressed at all except by `Copy my current mods`,
  which copies everything at its worst tier.

- **The Quick currency check offers orb strengths and essences** (TODO §18, now closed). Every add row
  also appears at **Greater** and **Perfect** where the sheet prices one and it can land — the route
  cards beside it have named those orbs since the orb-strength axis shipped, so the panel had been
  disagreeing with them on one screen. It surfaces genuinely non-obvious trades: on a Wand wanting
  `#% increased chance to Shock`, a **Greater** Exalt is 4.91% at 8.79ex against a plain one's 4.17% at
  1ex — while the **Perfect** Exalt is *worse* at 4.03% for 1023ex, because its ilvl floor cuts out the
  lower tiers that also satisfied the target.
- **Essence rows**: Perfect Essence on a Rare, quoting the odds it eats the mod you named, with the
  Sinistral/Dextral Crystallisation omens — and only the one for the side that mod is on. Regular
  Essence on the Magic branch at P=1, its level chosen by `cheapestEssenceLevel`, the same function
  both planners use. The check's dropdown now offers every mod some currency can place.

### Fixed

- **A Quick-check selection could outlive the mod it pointed at.** The parent cleared the add/sacrifice
  picks when a mod was dropped and when the base changed, but not on the rarity trim that silently
  removes mods when a Rare becomes Magic — leaving a pick on a trimmed mod, which renders a blocked
  "can't apply" row underneath a dropdown reading "— none —". The panel is now its own component and
  clamps both picks against the lists it is handed, which cannot have that bug.

### Changed

- **The step-plan cards no longer show a free-restart total, on either tab.** Reported as *"the prices
  are so high, I'd rather just keep the true expected cost"*. That total divided one run's price by the
  chance it lands, which prices binning the item and buying a fresh base after every miss — a policy
  forbidden to repair, and one no player follows from white any more than from a held Rare. **True
  expected cost** already answers the same question under optimal play *and* has "bin it and start
  again" among its actions, so wherever restarting really is cheapest it agrees, and where it is not it
  comes back orders of magnitude lower. A card now shows the two figures that survive intact: the
  chance one clean run lands, and what that run costs.
- **The frontier is filtered on the numbers a card actually shows.** The optimizer prunes on
  `(expected cost, probability)` — correct for the question it answers, wrong for a card that no longer
  shows expected cost. Because `expected` charges a step only by how often you *reach* it, a plan
  saving its 1023ex Perfect Exalt for last scored as though the orb were free. Measured over 61
  frontiers: 51 had a per-run cost that fell as the odds rose, and **229 of 470 cards were beaten on
  both visible numbers** by another card in the same list — one Helmet craft led with 25.2ex a run at 1
  in 60,000 while its last card asked 4.0ex at 1 in 10,500. Cards drop from an average of 7.9 to 4.3
  and every one left earns its place. The budget search is untouched; this is a display filter.
- **The budget panel's expanded plans match the cards.** A row's plan footer read
  "≈ n attempts · X expected"; it now says what one clean run lands and what it costs. Which plan a row
  picks was already sound — `bestByBudget` ranks on the within-budget CDF, not on expected cost — so
  this is display only.

- **Gone with it**, all claims that ranked on the hidden total: the `best value`, `cheapest` and
  `surest` badges, the "no route lands inside 40 attempts" note, `recommendPlan`,
  `MAX_PRACTICAL_ATTEMPTS`, and the `freeRestart` prop with its five branches. The Lab's screen-reader
  announcement now names the plan the cards lead with instead of announcing "Best value".

- **Numbers are written for a player, not a spreadsheet.** Reported as "some of the numbers can be
  pretty big and not user friendly, like 5.10e9 or having costs in the Billions". Scientific notation
  is gone from every panel: a chance below a hundredth of a percent is now stated as odds (`3.9e-10%`
  → **1 in 256.4 billion**), and a magnitude past a million is said in words (`6.1B div` → **6.1
  billion div**, `5.1e+9` → **5.1 billion**). Words start at a million and not below, which was
  measured rather than picked — "8.2 thousand ex" loses to "8,219 ex", so separators keep the middle
  of the range.
- **The plan cards stop printing one number twice.** `expectedAttempts` is `1 / total` and
  `probability` *is* that same `total`, so "chance per attempt" and "≈ n attempts" were exact
  reciprocals. On a real six-target Wand the card read `1 in 868,920` directly above `≈ 868,920
  attempts`. The duplication survived this long because the two used to render as `3.9e-10%` and
  `2.6e+11` — two unreadable strings do not look alike. The attempt count is gone; the per-run price
  beside it, which is genuinely a second fact, stays.

### Fixed

- **A long-shot row re-denominated the whole budget panel.** `pickUnit` took its max over every row's
  `expected`, which divides by a ~1e-9 chance and is astronomical by construction — so one hopeless row
  chose divine for the panel and a budget typed as "500" read back as "1.4 div". The same "one unit per
  QUANTITY, not per view" defect already fixed in `FrontierView`. The max is now over the costs that
  actually render.

- **Four percentage formatters had drifted apart.** `FrontierView`, `ItemActions`, `AlternativesView`
  and `PolicyGraph` each carried their own, and all four fell through to `toPrecision`, which emits an
  exponent below 1e-7. They now share `formatChance`/`formatOdds`/`formatCount` in `src/lib/currency.ts`
  — the same consolidation, one concern over, that the cost formatters in that file already record.
  Two keep a local rounding policy for a reason now written down: `AlternativesView` renders *brackets*
  ("45%–52%") where a second decimal doubles the width, and `PolicyGraph` writes into a 48px column
  where "1 in 5.3 million" would re-break the layout — it floors at `<0.001%` instead.
- **The Quick currency check priced its own orbs.** Every row now goes through the planners'
  `stepCost` on a `pricesForBase` sheet, which fixed two live defects on rows that already shipped: a
  Desecration would have been charged the flat `desecrate` key — the *rib* price, 0.30ex — on every
  base including weapons (0.62ex) and jewellery (4.00ex); and the Omen of Light surcharge was summed
  by hand, a second copy of the pricing rule. One step, one price: the same discipline the D8
  desecration mispricing was fixed by.
- **Long labels overlapped in the policy graph.** SVG text neither wraps nor truncates, so a state
  label ran under the ×N beside it and an action name ran under its cost — `5 mods · 1 off-tier ·
  desecrated` drawn on top of `Desecrate (Omen of the Sovereign)` on top of `2,934 chaos`. The box
  now lays its two rows out in HTML: the numbers keep their width and the label ends in an ellipsis,
  measured by the browser rather than guessed from a character count. Nothing is lost — the full state
  is in the box's tooltip and in the detail panel a click away.
- `addBlockedReason` told a player that a carved or essence-only mod "can’t roll on this base". It
  rolls there fine; it just needs a different currency. It now names the one that can place it.
- **The Item tab says how far along your item really is, in currency.** "I have four of the six, I
  just need two more" reads as two-thirds done. On a six-mod craft it measured **4.4%** — the last mod
  alone is 53% of the cost and the first three together are 0.27% of it. Cost is back-loaded: every mod
  already on the item leaves fewer open slots for the next one to land in, while a miss then needs an
  Annulment that takes a mod at random. The true-cost card now names what your item saves against the
  same base with none of those mods, and says outright that counting mods overstates your progress. It
  is free — the figure is a value the solve already computed. It also handles the other direction: an
  item carrying junk and none of your targets measured **489 ex worse than an empty base**, and reads
  as "behind a clean start" rather than as a negative percentage. Shown only when the solve converged,
  since two unconverged figures are floors whose difference bounds nothing.
- **An item that already matched its target took 71 seconds to be told so.** *Copy my current mods*
  sets every target to the worst tier, so whatever you hold satisfies it by construction — and the
  true-cost model then solved all 15,545 states to reach zero. Worse on the default setting, where it
  ran out of clock on the way and reported the result as a bound: **16 seconds to print "≥ 0 ex"**
  under the heading *True expected cost*. Both are 1–2 ms now. The step routes beside it had always
  short-circuited this; only the true-cost model did the work.
- **"best value" sat on the most expensive plan on the frontier.** The frontier ascends in both price
  and probability, so its last row is the surest AND the dearest. When no plan finishes inside a
  practical number of attempts the app falls back to that row — correct, a list has to open somewhere
  — but the badge restated the fallback as a claim. On a six-mod T1 Wand it therefore read "best
  value" on a 6.1-billion-divine plan while a 190-million-divine one sat on the same screen, 32x
  cheaper and differing only in the first step's orb. The fallback stays and keeps its highlight; the
  claim goes, and the screen-reader announcement that repeated it goes with it.
- **The expected-cost total now says what it assumes, on the crafts where the assumption stops
  holding.** That figure divides one run's cost by the chance it lands, which prices scrapping the
  item and starting from a fresh base after every miss — fair from white on an ordinary craft, and
  runaway on a long shot. On that same Wand, 99.3% of the 6.1 billion divine is a single Perfect
  Transmutation Orb bought 260 billion times, and the true expected cost of the same craft is four
  orders of magnitude lower because it repairs the item instead of replacing it. The number stays;
  a note beside it now explains what it is, and only where no route lands inside 40 attempts.
- **Attempt counts were unreadable at the top of the range** — `≈ 1050000000000.0 attempts`, twelve
  unseparated digits and a decimal place that is noise at that size. They now group in the thousands
  and go exponential past a million, matching how the chance beside them already renders.
- **The link preview was a grey rectangle.** Every meta tag was already correct — 1200x630,
  `summary_large_image`, absolute URL — but the image behind them was a flat fill and a monochrome
  outline, and Discord renders it about 500px wide, where that said nothing about what the site is.
  The new card carries the logo, what the tool does, and the domain, on a background with actual
  depth. It is rendered from `scripts/og-card.html` by `npm run og`, so the tagline and palette can
  be edited as text rather than re-exported from a design tool. The image URL gained a `?v=2`,
  which is the only cache key Discord, Slack, X and Facebook expose — replacing the file at the same
  path would have left everyone who had already seen the old card still seeing it.
- **A 70% chance read as a certainty.** The Quick check's plain-language line rounds "1 in N" to a
  whole number, which was harmless while nothing on the panel cleared 50% — the boss-omened
  Desecration lands at 70.4% and rendered as *"≈ 1 in 1 each orb"*, directly beneath the percentage
  saying otherwise. N now carries a decimal below 10, and above 95% the idiom is dropped for "almost
  every orb", since even a decimal shows 1.0 there. Only P=1 may still say "guaranteed".

## [1.0.0] - 2026-09-02

The release that retires the backend. **0.9.7 was a Java service** — a beam search behind an HTTP API,
with a thread pool sized down to stop it saturating a 2-core box and a connection leak fixed the week
before. **1.0.0 is a pure client-side TypeScript engine** that computes exact analytic probabilities,
prices every plan against live market data, and solves the craft as a Markov decision process that
ends on a proof of optimality rather than a tolerance. No server, no account, nothing to install.

It also says what it does not know. Where a number rests on an assumption the app labels it; where a
solve ran out of time it prints a bound with the inequality the right way round; where a route exists
that the planner does not search, the copy says so rather than calling it impossible.

### Added

- **A true expected cost, and the policy that achieves it.** The craft is modelled as an MDP over
  `(present, blocked, junk prefixes, junk suffixes, desecration flag, rarity)` and solved by policy
  iteration, so a converged answer is exact rather than within a tolerance. Measured over 18 realistic
  crafts and 108 solves, policy iteration resolved every craft it could start, and produced a ceiling
  **zero** times where value iteration produced one on up to 6. The optimal policy is drawn as a graph
  you can click through.
- **A cost ↔ probability frontier**, priced in Exalted-Orb equivalents: the cheapest route, the surest
  route, and the real trades between them, with per-step odds.
- **"I already have this item"** — per-currency odds for the item in your stash, and a planner that
  keeps the mods you started with instead of costing a craft from a blank base.
- **Budget mode.** "I have 200ex — what is the closest thing I can actually finish?", answered with the
  probability of finishing inside the budget rather than an expected cost that busts half the time.
- **Orb strengths on both planners.** Basic, Greater and Perfect are searched for every add currency,
  decided per step by a backward dynamic program rather than enumerated — which is what made the axis
  affordable at all (see *Changed*).
- **Currency exclusions.** Tick what you do not own and the search prunes it, so an excluded currency
  can never reach the frontier.
- **Interchangeable target slots** — "increased Cold **or** Lightning damage, either one" — with the
  state-space reduction that makes them cost about what one mod costs.
- **Desecration**, in full: the bone that matches your gear, the three boss omens (Weapon or Jewellery
  only, as the game has it), the untargeted draw that armour is limited to, and the rule that a bone
  **offers three modifiers and you keep one**, which is worth about 3x and is evaluated inside value
  iteration rather than folded into a distribution in advance.
- **Essences**, both grades. A regular Essence needs a Magic item and converts it; a Perfect Essence
  works on a Rare and swaps. Which level to buy is chosen by price, not by tier index — the sheet is
  not monotone in level for 83% of essences, and choosing by price moved the quoted cost of the 317
  essence targets from 8,595.8 ex to 646.6 ex.
- **Omen of Whittling** — the Chaos Orb that removes your lowest-**level** modifier. It appears as its
  own row beside the plain Chaos route.
- **Omen of Greater Exaltation** — one Exalted Orb landing two modifiers. Worth 42% off the cheapest
  route on a 6-target T1 Wand craft. The true-cost model deliberately does not use it: that model
  re-decides after every orb, and this omen is a promise not to.
- **Belts**, so every equipment slot is now supported. One base, because all 20 of the game's belt
  bases carry a byte-identical craftable pool.
- **Every solve runs in a Web Worker**, with a real progress bar and a working Cancel.
- **Share links and workspace persistence** — a craft survives a reload and travels as a URL.
- **Search effort presets** (Quick / Standard / Exhaustive), rendered on every tab that obeys them.
- **A self-refreshing price sheet.** `refresh-prices.yml` pulls poe.ninja daily and **merges its own
  pull request** when the data passes a market-depth check; a failed check leaves the PR open, titled
  `REVIEW NEEDED`. Depth is units traded per day, not the raw volume field, which is divine-denominated
  and ranks liquidity backwards.
- **Five browser tests**, the first this project has had: a cold load with zero console errors, a Lab
  compute, an Item compute, a share-link round trip and a mobile pass, run against the built site with
  its real security headers.
- **A linter in CI** (ESLint, type-checked rules), and three separate type-checks rather than one.
- **Error reporting worth reading** — source maps, and worker errors carried to the main thread so a
  crash in the hardest code in the app is no longer just a progress bar that stopped.

### Changed

- **The engine is analytic, not a search.** Probabilities come from exact weight-pool math anchored to
  frozen golden fixtures from the retired Java engine; Monte-Carlo is used to validate, not to answer.
- **Orb strength is decomposed, not enumerated.** A step's strength and omens change its price and its
  odds and nothing else, so the item trajectory is fixed by the sequence alone. That rewrites the cost
  as a suffix product and turns a `3^m` product into a backward DP whose pruning is exact. The result
  searched **192x more assignments while running 3.3–3.5x faster**, and from a white base 19–66x
  faster. It also changed answers: the old throttle deleted the cheap end of the frontier, and a
  6-target T1 craft's cheapest plan went from 42.7 billion ex to the real 2.47 billion.
- **A fixed policy is costed in closed form** rather than iterated to. A 3-target T1 craft fell from
  60.1s to 2.3s, and a 6-target T2 craft that used to run ~1,000s to a ceiling now returns an exact
  answer in 292s.
- **The solver never sees two spellings of one move**, which recovered 23–31% of its work.
- **The budget search screens before it settles** — 3.4–3.7x, with byte-identical rows.
- **Prices are live poe.ninja data**, including omens (which are served under Ritual, not Omens) and
  1,288 per-essence entries. Costs display on a unit ladder chosen per view, with the exact figure
  always in a tooltip.
- **The patch data the browser downloads is derived from the repo's copy, not identical to it** —
  minified and projected onto exactly the fields the app reads. 137,701 → 65,013 bytes over the wire
  (−52.8%), and first load −26.6%.
- **Sentry loads lazily**, keeping 90 kB gzip off the critical path.
- The header no longer says BETA, and its version number is read from the manifest instead of being
  restated in the source.

### Removed

- **The Java backend** (`src/main/java/`, `pom.xml`) and with it the HTTP API, the thread pool and the
  connection lifecycle. Its validation legacy survives as frozen golden fixtures the engine is still
  differentially tested against.
- **The Electron desktop build.** Chromium blocks module Workers from the `file://` origin a packaged
  app loads from, so the desktop wrapper and the solver could not coexist; the wrapper was the part
  not worth keeping.
- The orb-strength throttle and its `CurrencyDepth` badge, which described a ladder rung rather than
  what was searched, and a `maxPlans` dial that no longer moved anything.

### Fixed

- **A Chaos Orb's strengths were free.** `chaos_greater` and `chaos_perfect` are real listings and the
  engine had always honoured their ilvl floor, but the pricing key did not — a tiered Chaos billed at
  33.39 ex instead of 2,058, a 62x underquote, and "I don't own Perfect Chaos" did nothing.
- **A mid-plan add was placed at the worst tier a mod has**, regardless of what the step asked for.
  Invisible until a placed tier became an input to a probability.
- **Boss-omened Desecration was reported as impossible for 342 of 527 desecrated mods**, because the
  unomened draw was missing from one planner.
- **A malformed share link white-screened the app**, and a well-formed one with a wrong type escaped
  into app state and threw on Compute.
- **A league rollover would have priced essences at zero**, which the optimizer reads as free.
- The desecrated spawn weight was refitted on modifiers rather than offers — the earlier reading
  overstated it by 50%.

### Security

- A Content-Security-Policy served as a real response header, pinned by a test that fails if a `<meta>`
  tag reappears to shadow it.
- `npm audit` clean; the release workflow's third-party action is pinned to a commit rather than a
  mutable tag.

## [0.9.4] - 2025-11-28

### Added
- Web application deployment at poe2htc.com
- Buy Me a Coffee support button
- Desktop app download button
- BETA badge on title
- SEO optimization (meta tags, Open Graph, Twitter Cards)
- robots.txt and sitemap.xml for search engines

### Changed
- Increased header button sizes for better visibility
- Improved social media sharing previews

### Removed
- Check Updates button (replaced with Desktop App download)

### Security
- Added security headers (X-Content-Type-Options, X-Frame-Options, X-XSS-Protection)
- Implemented path traversal protection
- Added Nginx rate limiting (10 req/s)
- SSL/TLS configuration with ZeroSSL

## [0.9.0] - 2025-01-15

### Added
- Comprehensive documentation suite:
  - USER_GUIDE.md - Complete step-by-step usage instructions
  - DEVELOPMENT.md - Full development setup and contribution guide
  - ALGORITHM.md - In-depth explanation of Beam Search implementation
  - ABOUT.md - Project story, motivation, and developer background
  - CODE_OF_CONDUCT.md - Community guidelines
  - SECURITY.md - Security policy and reporting
- Report Bug button in header with GitHub Issues link
- Discord community link for support
- External link support in Electron with WSL fallback
- Tier value display in modifier selection dropdown
- Direct value display for single-tier modifiers
- Support for perfect essence modifiers (Hysteria, Horror)

### Changed
- Restructured README with summary+detailed-docs pattern
- Condensed README sections with links to comprehensive docs
- Improved "About Me & the Project" section
- Enhanced installation instructions with code signing notice

### Fixed
- Tier ordering to match PoE convention (T1 = best)
- Modifier selection logic for essence vs normal variants with same display text
- React key uniqueness warnings in modifier lists
- External URL opening in Electron on WSL environments
- Java code quality warnings (unused imports, variables)
- TypeScript compilation errors in SimulationContext and Sentry

### Documentation
- Complete algorithm deep-dive with examples and complexity analysis
- Step-by-step user guide with screenshots and troubleshooting
- Comprehensive development guide for contributors
- Personal story and project philosophy

## [0.5.9] - 2024-11-24

### Added
- Bundled JRE 21 with application for Java-free operation
- Auto-detection of bundled vs system Java
- Windows installer with all dependencies included

### Fixed
- Java not found errors on systems without Java installed
- Backend startup issues on fresh Windows installations

## [0.5.8] - 2024-11-24

### Added
- Comprehensive error logging to poe2htc.log file
- User-facing error dialogs with log file paths
- Detailed logging for backend startup process
- Timestamp-based logging for debugging

### Changed
- Improved error handling during application startup
- Better error messages for users

## [0.5.7] - 2024-11-20

### Added
- Auto-update functionality for Windows and Linux
- GitHub Actions workflow for automated releases
- Version checking and update notifications

### Changed
- Improved release build process
- Better artifact handling for distributions

## [0.5.0] - 2024-11-15

### Added
- Electron desktop application wrapper
- Modern React 19 UI with shadcn/ui components
- Real-time modifier selection with live updates
- Support for all crafting currencies and essences
- Omen support in crafting paths
- Probability calculations for each crafting step

### Changed
- Migrated from JavaFX GUI to Electron + React
- Redesigned user interface for better usability
- Improved performance with multithreaded backend

## [0.4.0] - 2024-11-01

### Added
- Desecrated currency support
- Essence modifier system
- Family conflict detection
- Global probability threshold system

### Fixed
- Probability calculation accuracy
- Memory leaks in beam search algorithm

## [0.3.0] - 2024-10-15

### Added
- Beam search algorithm for crafting path optimization
- Support for all Path of Exile 2 item types
- Modifier tier system
- Regal and Exalted orb probability calculations

### Changed
- Improved algorithm performance by 300%
- Refactored modifier class structure

## [0.2.0] - 2024-09-20

### Added
- Basic crafting path calculation
- Simple probability model
- JavaFX-based GUI

### Fixed
- Modifier weight calculation errors

## [0.1.0] - 2024-09-01

### Added
- Initial project setup
- Core modifier system
- Basic item class definitions
- Maven project structure
- Command-line interface for testing

---

## Release Notes Template

```markdown
## [X.X.X] - YYYY-MM-DD

### Added
- New features

### Changed
- Changes in existing functionality

### Deprecated
- Soon-to-be removed features

### Removed
- Removed features

### Fixed
- Bug fixes

### Security
- Vulnerability fixes
```
