import { describe, it, expect } from 'vitest';
import { FROZEN_PATCH_DIR, loadPatch } from '../../packages/engine/src/index.ts';
import { isEssenceMod } from '../../packages/engine/src/probability.ts';
import { resolveMod } from '../../packages/engine/src/pool.ts';
import { tierDisplay } from '../../packages/engine/src/tierFit.ts';
import { readPastedItem, itemModsFrom, isSettled, NO_CHOICES, type PasteChoices } from './pasteItem';
import { EN } from './i18n.ts';

const data = loadPatch('data/patches/0.5.0');
const read = (text: string, choices: PasteChoices = NO_CHOICES) => readPastedItem(data, text, choices);
// Items copied on 0.5 read against the data they were copied on: 1.0 turned the flat weapon crit line into an increase.
const frozen = loadPatch(FROZEN_PATCH_DIR);
const readOld = (text: string, choices: PasteChoices = NO_CHOICES) => readPastedItem(frozen, text, choices);

const item = (body: string, header = 'Item Class: Helmets\nRarity: Rare\nKraken Crest\nMasked Greathelm') =>
  `${header}\n--------\nItem Level: 81\n--------\n${body}`;

describe('reading a pasted item', () => {
  it('names a Magic item\'s base, not its whole name line', () => {
    // A Magic dagger's target once showed the family's first base (Bloodletting Dagger): the page looked the
    // printed line "Glinting Engraved Knife of the Lynx" up in the family's names and found nothing.
    for (const base of ['Engraved Knife', 'Mail Breaker', 'Glass Shank']) {
      const r = read(item('+25 to Dexterity', `Item Class: Daggers\nRarity: Magic\nGlinting ${base} of the Lynx`))!;
      expect(r.baseId).toBe('Daggers');
      expect(r.baseName).toBe(base);
    }
  });

  it('reads a Heavy Crown Mace as the mace, so its modifiers are read', () => {
    // "Heavy" is the mace's lowest Physical Damage prefix, and "Heavy Crown" is a helmet no Physical Damage can roll on.
    const r = read(item('45% increased Physical Damage', 'Item Class: Two Hand Maces\nRarity: Magic\nHeavy Crown Mace'))!;
    expect(r.baseName).toBe('Crown Mace');
    expect(r.unresolved).toEqual([]);
    expect(r.rows.map((x) => x.modId)).toEqual([`${r.baseId}/LocalPhysicalDamagePercent`]);
  });

  it('reads the base, level and rarity', () => {
    const r = read(item('+219 to Armour'))!;
    expect(r.baseId).toBe('Helmets_str');
    expect(r.level).toBe(81);
    expect(r.rarity).toBe('rare');
    expect(r.problems).toEqual([]);
  });

  it('returns null for text that is not an item', () => {
    expect(read('hello')).toBeNull();
  });

  it('carries the fractured flag from the annotation onto the mod', () => {
    const r = read(item('+42% of Armour also applies to Elemental Damage (fractured)'))!;
    expect(itemModsFrom(r).suffixes).toEqual([
      { modId: 'Helmets_str/ArmourAppliesToElementalDamage', tierDisplay: 1, fractured: true },
    ]);
  });

  it('reads an Essence of the Infinite\'s modifier, which prints one attribute alone', () => {
    const header = (cls: string, base: string) => `Item Class: ${cls}\nRarity: Rare\nDoom Knot\n${base}`;
    const amulet = read(item('8% increased Strength', header('Amulets', 'Amber Amulet')))!;
    expect(amulet.unresolved).toEqual([]);
    expect(itemModsFrom(amulet).suffixes).toEqual([{ modId: 'Amulets/PerfectEssence_PercentageStrength', tierDisplay: 1 }]);
    // The advanced copy names the essence, so the item's one crafted modifier is counted.
    const boots = read(item('{ Suffix Modifier "Greater Essence of the Infinite" (Tier: 1) }\n+26(25-27) to Strength', header('Boots', 'Adherent Leggings')))!;
    const held = itemModsFrom(boots).suffixes;
    expect(held).toEqual([{ modId: 'Boots_str_int/Essence_Strength', tierDisplay: 1 }]);
    expect(isEssenceMod(resolveMod(data, held[0]!.modId))).toBe(true);
  });

  /** Potent Liquid Contempt's two mods sit in no pool of a jewel, so the line went unread and the jewel was planned as one
   *  without the mod, its third suffix dropped as a misread (found 2026-12-26). */
  it('reads a jewel\'s "+1 Suffix Modifier allowed", and keeps the third suffix it makes room for', () => {
    const jewel = (...lines: string[]) => read(['Item Class: Jewels', 'Rarity: Rare', 'Doom Song', 'Ruby', '--------', 'Item Level: 82', '--------', ...lines].join('\n'))!;
    const three = ['12% increased Critical Damage Bonus', '12% increased Armour Break Duration', '5% increased Skill Effect Duration'];
    for (const allowed of ['+1 Suffix Modifier allowed (fractured)', '+1 Suffix Modifier allowed (crafted)', '+1 Suffix Modifier allowed']) {
      const r = jewel(allowed, ...three);
      expect(r.unresolved).toEqual([]);
      const held = itemModsFrom(r, { prefixes: 2, suffixes: 2 });
      expect(held.dropped).toBe(0);
      expect(held.prefixes.map((m) => m.modId)).toEqual(['Jewels/CraftedJewelAdditionalSuffixAllowed']);
      expect(held.suffixes).toHaveLength(3);
    }
    const other = itemModsFrom(jewel('{ Fractured Crafted Suffix Modifier "Potent Liquid Contempt" }\n+1 Prefix Modifier allowed'), { prefixes: 2, suffixes: 2 });
    expect(other.suffixes).toEqual([{ modId: 'Jewels/CraftedJewelAdditionalPrefixAllowed', tierDisplay: 1, fractured: true }]);
    // Without the mod the base's own two a side still stand; and on gear the same words are a rune's, never a mod.
    expect(itemModsFrom(jewel(...three), { prefixes: 2, suffixes: 2 }).dropped).toBe(1);
    expect(read(item('+1 Suffix Modifier allowed'))!.rows).toEqual([]);
  });

  /** An unread line takes no row, so the rows after it must still find their OWN line's flags. Each row once took the
   *  next parsed line in turn, so one unreadable line moved every flag after it a row up: the fracture went onto the
   *  mod above it and the fractured mod read as free to remove (found 2026-12-06). */
  it('keeps each flag on its own line when a line above it is unread', () => {
    const r = read(item('Grants the wearer the power to fly\n+219 to Armour\n+42% of Armour also applies to Elemental Damage (fractured)'))!;
    expect(r.unresolved).toEqual(['Grants the wearer the power to fly']);
    const mods = itemModsFrom(r);
    expect(mods.prefixes).toHaveLength(1);
    expect(mods.prefixes[0]!.fractured).toBeUndefined();
    expect(mods.suffixes).toEqual([
      { modId: 'Helmets_str/ArmourAppliesToElementalDamage', tierDisplay: 1, fractured: true },
    ]);
  });

  /** Tier numbers run best-first in every picker in the app; the engine's own run worst-first. */
  it('turns the tier name into the display number the pickers use', () => {
    const r = read(item('Adds 8 to 14 Physical Damage'), NO_CHOICES);
    const row = read(item('+219 to Armour'))!.rows[0]!;
    expect(row.tierDisplay).toBe(1);
    expect(r).not.toBeNull();
  });
});

describe('a pasted Precursor Tablet', () => {
  // The Item tab's picker lists gear only, so a tablet loaded there would sit under a blank base.
  it('is not loaded here, and the reader is told where tablets are crafted', () => {
    const r = read(item('12% increased Rarity of Items found in Map', 'Item Class: Tablet\nRarity: Rare\nHavoc Hope\nRitual Tablet'))!;
    expect(r.baseId).toBeUndefined();
    // The page a player pastes into has no "Tablets tab": tablets are planned under Atlas crafting (SiteNav `way.tab`,
    // AtlasView's "Precursor Tablets" button). The message used to name the hidden full planner's tab.
    expect(r.problems).toContain('Ritual Tablet is a Precursor Tablet — plan it under Atlas crafting, Precursor Tablets.');
    expect(r.problems.join(' ')).not.toMatch(/Tablets tab/);
    // The words it names are the page's own: the nav link and the Atlas page's button.
    expect([EN['way.tab'], EN['atlas.tab']]).toEqual(['Atlas crafting', 'Precursor Tablets']);
  });
});

describe('what it refuses to decide', () => {
  /** Three mods on this base carry this text. Leaving it off the item is the point: a guess here puts
   *  a mod on the item that the player does not hold. */
  it('leaves an undecidable mod unsettled, and off the item', () => {
    const r = read(item('16% increased Rarity of Items found'))!;
    expect(r.rows[0]!.modIds).toHaveLength(3);
    expect(r.rows[0]!.modId).toBeUndefined();
    expect(isSettled(r.rows[0]!)).toBe(false);
    expect(itemModsFrom(r)).toMatchObject({ prefixes: [], suffixes: [] });
  });

  it('settles it once the player answers, tier and all', () => {
    const text = item('16% increased Rarity of Items found');
    const key = read(text)!.rows[0]!.key;
    const r = read(text, { ...NO_CHOICES, modId: new Map([[key, 'Helmets_str/ItemFoundRarityIncreasePrefix']]) })!;
    expect(r.rows[0]!.tierDisplay).toBe(1);
    expect(itemModsFrom(r).prefixes).toEqual([
      { modId: 'Helmets_str/ItemFoundRarityIncreasePrefix', tierDisplay: 1 },
    ]);
  });

  /**
   * An answer left over from a previous paste must never put a mod on the item this text does not
   * mention. The choices outlive the text they were given for, so this is reachable by editing the
   * box rather than by anything exotic.
   */
  it('ignores an answer that is not one of this line’s candidates', () => {
    const text = item('16% increased Rarity of Items found');
    const key = read(text)!.rows[0]!.key;
    const r = read(text, { ...NO_CHOICES, modId: new Map([[key, 'Rings/ChaosResistance']]) })!;
    expect(r.rows[0]!.modId).toBeUndefined();
  });

  /** Two adjacent lines on a Bow are either one hybrid or two ordinary mods — see resolveMods. */
  it('offers the split reading, and takes it when asked', () => {
    const bow = item('188% increased Physical Damage\n+113 to Accuracy Rating',
      'Item Class: Bows\nRarity: Rare\nX Y\nHeavy Bow');
    const merged = read(bow)!;
    // 188% is past the plain mod's best (179) and the hybrid's (79), so the merged reading is the
    // hybrid plus the plain prefix summed into its first line (see 'a real bow' below).
    expect(merged.rows.map((x) => x.modId)).toEqual([
      'Bows/LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 'Bows/LocalPhysicalDamagePercent',
    ]);
    expect(merged.rows[0]!.canSplit).toBe(true);
    const split = read(bow, { ...NO_CHOICES, split: new Set([merged.rows[0]!.key]) })!;
    expect(split.rows.map((x) => x.modId)).toEqual([
      'Bows/LocalPhysicalDamagePercent', 'Bows/LocalAccuracyRating',
    ]);
  });
});

describe('what it will not let you craft', () => {
  it('refuses a unique', () => {
    const r = read(item('+219 to Armour', 'Item Class: Helmets\nRarity: Unique\nX\nMasked Greathelm'))!;
    expect(r.problems.join(' ')).toMatch(/Unique/);
  });

  it('refuses a corrupted item, which no currency can touch', () => {
    const r = read(`${item('+219 to Armour')}\n--------\nCorrupted`)!;
    expect(r.problems.join(' ')).toMatch(/Corrupted/);
  });

  it('says an Unmodifiable or twice corrupted item cannot be crafted on', () => {
    expect(read(`${item('+219 to Armour')}\n--------\nUnmodifiable`)!.problems.join(' ')).toMatch(/Unmodifiable/);
    expect(read(`${item('+219 to Armour')}\n--------\nTwice Corrupted`)!.problems.join(' ')).toMatch(/Corrupted/);
  });

  it('reads an item the character cannot use: the game says so above its name', () => {
    const r = read([
      'Item Class: Daggers', 'Rarity: Rare', 'You cannot use this item. Its stats will be ignored', '--------', 'Empyrean Scalpel', 'Storm Dagger',
      '--------', 'Item Level: 81', '--------', '{ Suffix Modifier "of Celebration" (Tier: 1) — Attack, Speed }', '28(26-28)% increased Attack Speed',
    ].join('\n'))!;
    expect(r).toMatchObject({ baseId: 'Daggers', baseName: 'Storm Dagger', level: 81, problems: [], unresolved: [] });
    expect(r.rows).toHaveLength(1);
  });

  it('reads a base whose name the patch dropped, also inside a Magic name', () => {
    expect(read(item('+27 to Intelligence', 'Item Class: Sceptres\nRarity: Rare\nStorm Chant\nPious Sceptre'))).toMatchObject({ baseId: 'Sceptres', baseName: 'Pious Sceptre', problems: [] });
    expect(read(item('+27 to Intelligence', 'Item Class: Sceptres\nRarity: Magic\nPious Sceptre of the Sage'))).toMatchObject({ baseId: 'Sceptres', baseName: 'Pious Sceptre', problems: [] });
  });

  it('refuses a wall of text at once', () => {
    const t0 = performance.now();
    for (const c of [' ', '1', '{ a ']) read(`Rarity: Rare\nX\n--------\n${c.repeat(60_000)}x`);
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  // poe2db, Mirror of Kalandra (read 2026-11-24): "Mirrored copies cannot be modified." The game prints the
  // flag on a line of its own, as it does Corrupted; it was read past, so a mirrored copy got a plan.
  it('refuses a mirrored copy, which cannot be modified', () => {
    const r = read(`${item('+219 to Armour')}\n--------\nMirrored`)!;
    expect(r.problems.join(' ')).toMatch(/Mirrored/);
    expect(read(item('+219 to Armour'))!.problems).toEqual([]);
  });

  // An Unidentified item's modifiers are not read from its copy (the game prints the flag on a line of its own,
  // as it does Corrupted). It was read past, so an unidentified Rare was planned as a Rare holding none.
  it('refuses an unidentified item, whose modifiers it cannot read', () => {
    const r = read('Item Class: Helmets\nRarity: Rare\nMasked Greathelm\n--------\nItem Level: 81\n--------\nUnidentified')!;
    expect(r.problems.join(' ')).toMatch(/Unidentified/);
    expect(read(item('+219 to Armour'))!.problems).toEqual([]);
  });

  /** A base the shipped data has no row for. Saying so beats planning against whichever row happened
   *  to match. (This used to be a real Obliterator Bow — a Karui bow the data had all along, unread until
   *  the pipeline named base-type twins — so the base is invented now.) */
  it('says so when the base is not in the shipped patch', () => {
    const r = read(item('+219 to Armour', 'Item Class: Bows\nRarity: Rare\nX\nNot A Real Bow'))!;
    expect(r.baseId).toBeUndefined();
    expect(r.problems.join(' ')).toMatch(/not a base in the 1\.0 data/);
  });
});

describe('modifiers that are not craftable', () => {
  it('lists runes and implicits rather than putting them on the item', () => {
    const r = read(`${item('+219 to Armour')}\n--------\n+13% to Chaos Resistance (rune)\n--------\n+5 to Strength (implicit)`)!;
    expect(r.rows).toHaveLength(1);
    expect(r.skipped.map((s) => s.kind).sort()).toEqual(['implicit', 'rune']);
  });
});

describe('an advanced Ctrl+Alt+C paste', () => {
  const ADV = `Item Class: Crossbows
Rarity: Rare
Storm Core
Gemini Crossbow
--------
Item Level: 80
--------
{ Prefix Modifier "Razor-sharp" (Tier: 3) — Damage, Physical, Attack }
Adds 24(23-35) to 51(39-59) Physical Damage
{ Suffix Modifier "of Acclaim" (Tier: 1) — Attack, Speed }
18(17-19)% increased Attack Speed`;

  it('uses the stated tier, so nothing is left to answer', () => {
    const r = read(ADV)!;
    expect(r.advanced).toBe(true);
    expect(r.rows.every(isSettled)).toBe(true);
    expect(itemModsFrom(r)).toEqual({
      prefixes: [{ modId: 'Crossbows/LocalPhysicalDamage', tierDisplay: 3 }],
      suffixes: [{ modId: 'Crossbows/LocalIncreasedAttackSpeed', tierDisplay: 1 }],
      dropped: 0,
    });
  });

  /** The game's own "(Tier: 3)" and the display number derived from the tier NAME are two independent
   *  routes to the same answer. They agree, which is the licence for using the name. */
  it('agrees with the tier number the game printed', () => {
    expect(read(ADV)!.rows[0]!.tierDisplay).toBe(3);
  });
});

describe('more mods than a side can hold', () => {
  /**
   * Truncated rather than refused. An over-full side is almost always a grouping the player has yet
   * to answer, and throwing the whole paste away over it would hide the mods they could have kept.
   */
  it('truncates and says how many were left off', () => {
    const two = read(item('+219 to Armour\n97% increased Armour'))!;
    expect(two.rows.filter((r) => r.side === 'prefix' && isSettled(r))).toHaveLength(2);
    const out = itemModsFrom(two, { prefixes: 1, suffixes: 1 });
    expect(out.prefixes).toHaveLength(1);
    expect(out.dropped).toBe(1);
  });

  /** `+30 to Spirit` is not a helmet modifier in 0.5.0, and saying nothing about it would be worse
   *  than leaving it off — the player needs to know we read a line and could not place it. */
  it('reports a line the base has no modifier for', () => {
    const r = read(item('+219 to Armour\n+30 to Spirit'))!;
    expect(r.unresolved).toEqual(['+30 to Spirit']);
  });
});

/**
 * Sanctification raises a modifier above what its tiers can roll (user ruling, 2026-09-09). Before
 * this, seven of the fifty-two modifier lines on a real endgame character read as "no tier fits" —
 * which is how a player's finest item looks to the app like an item it cannot read.
 */
describe('a Sanctified modifier', () => {
  it('is settled at the best tier and marked, rather than left needing an answer', () => {
    const r = read(item('+18% to all Elemental Resistances',
      'Item Class: Rings\nRarity: Rare\nX Y\nGold Ring'))!;
    const row = r.rows[0]!;
    expect(row.sanctified).toBe(true);
    expect(row.modId).toBe('Rings/AllResistances');
    expect(row.tierDisplay).toBe(1);
    expect(isSettled(row)).toBe(true);
    expect(itemModsFrom(r).suffixes).toEqual([{ modId: 'Rings/AllResistances', tierDisplay: 1 }]);
  });

  it('leaves an ordinary roll unmarked', () => {
    const r = read(item('+15% to all Elemental Resistances',
      'Item Class: Rings\nRarity: Rare\nX Y\nGold Ring'))!;
    expect(r.rows[0]!.sanctified).toBe(false);
    expect(r.rows[0]!.tierDisplay).toBe(1);
  });
});

describe('a tier name several tiers share', () => {
  // Uhtred's Sidereus offers a hybrid whose three tiers are all named "Uhtred's": the name settles
  // nothing, and reading it by name used to put the WORST tier on the item. The printed number does.
  it('takes the tier number the advanced paste prints', async () => {
    const { withRunes } = await import('../../packages/engine/src/runes.ts');
    const base = data.bases.get('Boots_str_int')!;
    const runed = { ...data, bases: new Map(data.bases).set('Boots_str_int', withRunes(base, ['uhtreds-sidereus'])) };
    const r = readPastedItem(runed, `Item Class: Boots
Rarity: Rare
Wrath Urge
Runeforged Cryptic Leggings
--------
Item Level: 82
--------
{ Prefix Modifier "Uhtred's" (Tier: 1) — Speed }
32(30-32)% increased Movement Speed
24(25-21)% reduced Slowing Potency of Debuffs on You`)!;
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.modId).toMatch(/Rune_chronomancy_MovementVelocity$/);
    expect(r.rows[0]!.tierDisplay).toBe(1);
  });
});

/*
 * A player's boots (2026-11-16): a carved 42% Movement Speed beside one real crafted mod. The carved
 * line used to be read as the Perfect Essence of Hysteria (a fixed-text line with no range to rule
 * 42% out), so the item "held two crafted modifiers" and every plan was refused for it.
 */
describe('a desecrated line beside a crafted mod', () => {
  const boots = [
    'Rarity: Rare', 'Foe League', 'Daggerfoot Shoes', '--------', 'Item Level: 82', '--------',
    '8% increased Movement Speed (rune)', '--------',
    '98% increased Evasion and Energy Shield (fractured)', '+67 to Evasion Rating',
    '+22 to maximum Energy Shield', '+25 to Dexterity', '+30% to Cold Resistance',
    '42% increased Movement Speed (desecrated)',
    '60% increased effect of Socketed Augment Items (crafted)',
  ].join('\n');

  it('is never read as a crafted (essence) mod', () => {
    const r = read(boots)!;
    const ms = r.rows.find((row) => row.lines[0] === '42% increased Movement Speed')!;
    expect(ms.desecrated).toBe(true);
    expect(ms.modId).toBe('Boots_dex_int/MovementVelocity');
    expect(ms.modIds.every((id) => !isEssenceMod(resolveMod(data, id)))).toBe(true);
  });

  it('leaves the item holding exactly one crafted modifier', () => {
    const r = read(boots)!;
    const crafted = r.rows.filter((row) => row.modId !== undefined && isEssenceMod(resolveMod(data, row.modId)));
    expect(crafted.map((row) => row.modId)).toEqual(['Boots_dex_int/PerfectEssence_SoulCore']);
  });
});

/** A player's bow, pasted with Ctrl+C on 2026-11-18, exactly as the game copied it. */
describe('a real bow: a summed Physical Damage line and a weapon Critical Hit Chance', () => {
  const BOW = `Rarity: Rare
Morbid Blast
Warmonger Bow
--------
Quality: +30% (augmented)
Physical Damage: 471-763 (augmented)
Critical Hit Chance: 10.00% (augmented)
Attacks per Second: 1.20
--------
Requires: Level 77, 163 Dex
--------
Sockets: S S S
--------
Item Level: 83
--------
+1 Suffix Modifier allowed (rune)
40% increased Physical Damage (rune)
Bonded: 40% increased effect of Fully Broken Armour (rune)
--------
+5% to Critical Hit Chance (fractured)
254% increased Physical Damage
+177 to Accuracy Rating
+25% to Critical Damage Bonus
+4 to Level of all Projectile Skills
+193% Surpassing chance to fire an additional Arrow
Adds 36 to 65 Physical Damage (desecrated)`;

  it('reads every line, with the 254% as the hybrid AND the plain prefix', () => {
    const r = readOld(BOW)!;
    expect(r.unresolved).toEqual([]);
    expect(r.rows.every(isSettled)).toBe(true);
    const mods = itemModsFrom(r, { prefixes: 4, suffixes: 4 });
    expect(mods.prefixes).toEqual([
      { modId: 'Bows/LocalIncreasedPhysicalDamagePercentAndAccuracyRating', tierDisplay: 1 },
      { modId: 'Bows/LocalPhysicalDamagePercent', tierDisplay: 1 },
      { modId: 'Bows/LocalPhysicalDamage', tierDisplay: 1, desecrated: true },
    ]);
    expect(r.rows.find((x) => x.modId === 'Bows/LocalPhysicalDamagePercent')!.sharesLine).toBe(true);
  });

  it('reads the fractured +5% Critical Hit Chance as its best tier', () => {
    const mods = itemModsFrom(readOld(BOW)!, { prefixes: 4, suffixes: 4 });
    expect(mods.suffixes[0]).toEqual({ modId: 'Bows/LocalBaseCriticalStrikeChance', tierDisplay: 1, fractured: true });
  });
});

describe('a line the text leaves open, on a page that asks nothing', () => {
  // Tempered [[21,31],[36,53]] and Flaring [[26,39],[44,66]] both roll 26 to 44.
  const BOW = item('Adds 26 to 44 Physical Damage', 'Item Class: Bows\nRarity: Rare\nMorbid Blast\nWarmonger Bow');

  it('is kept at the worst tier it can be, rather than dropped', () => {
    const r = read(BOW)!;
    expect(r.rows[0]!.tierDisplay).toBeUndefined();
    expect(itemModsFrom(r).prefixes).toEqual([]);
    expect(itemModsFrom(r, { prefixes: 3, suffixes: 3 }, { assume: true }).prefixes).toEqual([{ modId: 'Bows/LocalPhysicalDamage', tierDisplay: 2 }]);
    expect(r.rows[0]!.assumed!.best).toBe(1);
  });

  it('keeps a mod two candidates print alike, as the first', () => {
    // Rarity of Items found: a prefix and a suffix print the same line.
    const r = read(item('16% increased Rarity of Items found', 'Item Class: Rings\nRarity: Rare\nX\nIron Ring'))!;
    const row = r.rows[0]!;
    expect(row.modId).toBeUndefined();
    expect(row.assumed?.modId).toBe(row.modIds[0]);
  });
});

/** A player's Sanctified quarterstaff, copied with Ctrl+Alt+C on 2026-11-19, exactly as the game copied
 *  it. Sanctification scaled every roll to 78–122%, so most values sit outside their stated ranges. */
describe('a real Sanctified quarterstaff', () => {
  const ADV = `Item Class: Quarterstaves
Rarity: Rare
Gale Beam
Sinister Quarterstaff
--------
Quality: +30% (augmented)
Physical Damage: 632-1,051 (augmented)
Critical Hit Chance: 17.00% (augmented)
Attacks per Second: 1.83 (augmented)
--------
Requires: Level 67, 104 Dex, 41 Int
--------
Sockets: S S S 
--------
Item Level: 82
--------
+1 Suffix Modifier allowed (rune)
40% increased Physical Damage (rune)
--------
{ Prefix Modifier "Merciless" (Tier: 1) — Damage, Physical, Attack }
206(170-179)% increased Physical Damage
{ Prefix Modifier "Dictator's" (Tier: 1) — Damage, Physical, Attack }
73(75-79)% increased Physical Damage
+177(175-200) to Accuracy Rating
{ Desecrated Prefix Modifier "Flaring" (Tier: 1) — Damage, Physical, Attack }
Adds 61(37-55) to 102(63-94) Physical Damage
{ Fractured Suffix Modifier "of Unmaking" (Tier: 1) — Attack, Critical }
+5(4.41-5)% to Critical Hit Chance
{ Suffix Modifier "of War" (Tier: 1) — Attack }
+6(5) to Level of all Melee Skills
{ Suffix Modifier "of Destruction" (Tier: 1) — Damage, Attack, Critical }
+25(23-25)% to Critical Damage Bonus
{ Suffix Modifier "of Celebration" (Tier: 1) — Attack, Speed }
31(26-28)% increased Attack Speed
--------
Sanctified
--------
Fractured Item
--------
Note: ~b/o 15 mirror`;

  it('takes each tier from its header, and invents no mod the braces do not list', () => {
    const r = readOld(ADV)!;
    expect(r.unresolved).toEqual([]);
    expect(r.rows.map((x) => x.modId?.split('/')[1])).toEqual([
      'LocalPhysicalDamagePercent', 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 'LocalPhysicalDamage',
      'LocalBaseCriticalStrikeChance', 'GlobalIncreaseMeleeSkillGemLevelWeapon', 'LocalCriticalStrikeMultiplier',
      'LocalIncreasedAttackSpeed',
    ]);
    // 73% is below Dictator's 75–79 and was read as Emperor's (65–74) plus a +11–32 accuracy prefix.
    expect(r.rows.every((x) => x.tierDisplay === 1)).toBe(true);
    const mods = itemModsFrom(r, { prefixes: 4, suffixes: 4 });
    expect(mods.prefixes.find((m) => m.modId.endsWith('/LocalPhysicalDamage'))?.desecrated).toBe(true);
    expect(mods.suffixes.find((m) => m.modId.endsWith('/LocalBaseCriticalStrikeChance'))?.fractured).toBe(true);
  });

  /** Scaled down to 70%, the roll is nearer Emperor's (65–74) than the Dictator's the header names: the
   *  header still wins. */
  it('trusts the stated tier over the nearest one', () => {
    const r = readOld(ADV.replace('73(75-79)%', '70(75-79)%'))!;
    const hybrid = r.rows.find((x) => x.modId?.endsWith('AndAccuracyRating'))!;
    expect(hybrid.tiers.map((t) => t.name)).toEqual(["Dictator's"]);
    expect(hybrid.tierDisplay).toBe(1);
  });

  /** The same item as Ctrl+C prints it: 206% + 73% summed into one line. Scaled rolls make the tiers a
   *  question, but both mods are found and no third one appears. */
  const PLAIN = `Item Class: Quarterstaves
Rarity: Rare
Gale Beam
Sinister Quarterstaff
--------
Item Level: 82
--------
+1 Suffix Modifier allowed (rune)
40% increased Physical Damage (rune)
--------
279% increased Physical Damage
+177 to Accuracy Rating
Adds 61 to 102 Physical Damage (desecrated)
+5% to Critical Hit Chance (fractured)
+6 to Level of all Melee Skills
+25% to Critical Damage Bonus
31% increased Attack Speed
--------
Sanctified
--------
Fractured Item`;

  // A Sanctified item can't be crafted on, so a held one is refused before any solve (SimpleApp `run`).
  it('reports the item as Sanctified, which refuses a plan from it', () => {
    expect(readOld(PLAIN)!.problems.join(' ')).toMatch(/Sanctified/);
  });

  it('still finds the hybrid and the plain prefix in the summed line of a plain paste', () => {
    const r = readOld(PLAIN)!;
    const prefixes = r.rows.filter((x) => x.side === 'prefix').map((x) => x.modId?.split('/')[1]);
    expect(prefixes).toEqual(['LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 'LocalPhysicalDamagePercent', 'LocalPhysicalDamage']);
    expect(r.rows[0]!.tiers.map((t) => t.name)).toContain("Dictator's");
    expect(r.rows[1]!.tiers.map((t) => t.name)).toContain('Merciless');
  });
});

/**
 * Sanctified items, swept: every tier of every mod on a spread of bases, scaled to 78% and 122% at both
 * ends of its range, read back in both copy modes. Run over EVERY base on 2026-11-19 (206,928 readings):
 * before the fixes 2,360 advanced and 48,076 plain readings missed; after, only tablet mods (not read on
 * the gear tabs), one desecrated twin pair with the same name and text, and one jewel mod whose text is
 * missing a line.
 */
describe('Sanctified items, every tier scaled to the ends of 78–122%', () => {
  const fmt = (v: number, dec: boolean) => (dec ? String(Math.round(v * 100) / 100) : String(Math.round(v)));
  const render = (text: string, vals: number[], dec: boolean): string => {
    const toks = [...text.matchAll(/[+-]?(?:#|\d+(?:\.\d+)?)/g)];
    const positional = toks.length === vals.length;
    let out = ''; let last = 0; let next = 0;
    toks.forEach((t, i) => {
      const v = vals[positional ? i : (t[0].includes('#') ? next++ : -1)];
      out += text.slice(last, t.index) + (v === undefined ? t[0] : `${t[0].startsWith('+') ? '+' : ''}${fmt(Math.abs(v), dec)}`);
      last = t.index + t[0].length;
    });
    return out + text.slice(last);
  };

  it('reads the stated tier from a Ctrl+Alt+C header, and offers the true tier on a plain paste', () => {
    const failures: string[] = [];
    let checked = 0;
    for (const baseId of ['Bows', 'Amulets', 'Boots_dex', 'Body_Armours_str', 'Rings', 'Quarterstaves']) {
      const b = data.bases.get(baseId)!;
      const ids = new Set([...b.pools.normal.prefixes, ...b.pools.normal.suffixes, ...b.pools.desecrated.prefixes, ...b.pools.desecrated.suffixes]);
      for (const id of ids) {
        const mod = resolveMod(data, id);
        const names = mod.tiers.map((t) => t.name);
        if (!mod.text || !/#|\d/.test(mod.text) || new Set(names).size !== names.length) continue;
        for (const t of mod.tiers) {
          if (t.ranges.length === 0) continue;
          const dec = t.ranges.flat().some((x) => !Number.isInteger(x));
          const display = tierDisplay(mod, t.name);
          for (const f of [0.78, 1.22]) for (const pickEnd of [Math.min, Math.max]) {
            const lines = render(mod.text, t.ranges.map((r) => pickEnd(...r) * f), dec);
            const head = `Item Class: X\nRarity: Rare\nTest Item\n${b.bases![0]}\n--------\nItem Level: 86\n--------\n`;
            const carved = mod.source === 'desecrated';
            const side = mod.type === 'prefix' ? 'Prefix' : 'Suffix';
            const adv = read(`${head}{ ${carved ? 'Desecrated ' : ''}${side} Modifier "${t.name}" (Tier: ${display}) — Tag }\n${lines}\n--------\nSanctified`)!;
            const plain = read(`${head}${lines}${carved ? ' (desecrated)' : ''}\n--------\nSanctified`)!;
            checked++;
            const a = adv.rows[0];
            if (adv.rows.length !== 1 || a!.modId !== id || a!.tierDisplay !== display) failures.push(`adv ${id} ${t.name} ${JSON.stringify(lines)}`);
            const p = plain.rows[0];
            const offered = plain.rows.length === 1 && p!.modIds.includes(id) && (p!.modId !== id || p!.tiers.some((x) => x.name === t.name));
            if (!offered) failures.push(`plain ${id} ${t.name} ${JSON.stringify(lines)}`);
          }
        }
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
    expect(checked).toBeGreaterThan(3000);
  }, 300000);

  it('reads a low roll scaled under its range as the normal mod, not a fixed-text Perfect Essence', () => {
    const r = read(item('8% increased Movement Speed\n--------\nSanctified', 'Item Class: Boots\nRarity: Rare\nX\nLeatherplate Boots'.replace('Leatherplate Boots', data.bases.get('Boots_dex')!.bases![0]!)))!;
    expect(r.rows[0]!.modIds).toEqual(['Boots_dex/MovementVelocity']);
  });

  it('offers both neighbours a scaled roll could be', () => {
    // Hale is +10–19 Life; Healthy's +20–29 scaled to 78% prints from +16, so +19 could be either.
    const r = read(item('+19 to maximum Life\n--------\nSanctified', 'Item Class: Amulets\nRarity: Rare\nX\n' + data.bases.get('Amulets')!.bases![0]!))!;
    const names = r.rows[0]!.tiers.map((t) => t.name);
    expect(names).toContain('Hale');
    expect(names).toContain('Healthy');
  });
});

// A player's Shrine Sceptre (2026-12-03): the mods copied from a mod list as tier RANGES, some with the list's
// tier tag glued on ("ManaP1"). Not one line was read, so the page had no mod to plan and could not solve it.
describe('mod lines copied as tier ranges', () => {
  const sceptre = (body: string) => `Rarity: Rare\nYour Item\nShrine Sceptre\n--------\nItem Level: 82\n--------\n${body}`;
  const lines = [
    '+(150–164) to maximum ManaP1',
    '(61–65)% increased SpiritP1',
    '(35–38)% increased Spirit',
    '+(42–45) to maximum ManaP1',
    '+(31–33) to IntelligenceS1',
    '(60–69)% increased Mana Regeneration RateS1',
    '(20–30)% increased effect of Socketed Augment Items',
  ];
  it('reads every line, each at the tier its range names', () => {
    const r = read(sceptre(lines.join('\n')))!;
    expect(r.unresolved).toEqual([]);
    expect(r.rows.map((row) => [row.assumed?.modId, row.tierDisplay])).toEqual([
      ['Sceptres/IncreasedMana', 1],
      ['Sceptres/LocalIncreasedSpiritPercent', 1],
      ['Sceptres/LocalIncreasedSpiritAndMana', 1],
      ['Sceptres/Intelligence', 1],
      ['Sceptres/ManaRegeneration', 1],
      ['Sceptres/PerfectEssence_SoulCore', 1],
    ]);
  });
  it('reads a lower tier from its range, with a plain hyphen too', () => {
    const r = read(sceptre('+(25-34) to maximum Mana'))!;
    const row = r.rows[0]!;
    expect(row.assumed?.modId).toBe('Sceptres/IncreasedMana');
    expect(row.tiers.find((t) => t.display === row.tierDisplay)?.name).toBe('Azure');
  });

  /** A jewel holds one crafted mod at a time, so which one a liquid emotion made changes the plan (2026-12-26). */
  it('keeps "(crafted)" on a jewel\'s mod, and only on a jewel\'s', () => {
    const jewel = (...lines: string[]) => itemModsFrom(read(['Item Class: Jewels', 'Rarity: Rare', 'Doom Song', 'Ruby', '--------', 'Item Level: 82', '--------', ...lines].join('\n'))!);
    const damage = { modId: 'Jewels/JewelAttackDamage', tierDisplay: 1 };
    expect(jewel('10% increased Attack Damage (crafted)').prefixes).toEqual([{ ...damage, crafted: true }]);
    expect(jewel('{ Crafted Prefix Modifier "Combat" — Damage, Attack }\n10% increased Attack Damage').prefixes).toEqual([{ ...damage, crafted: true }]);
    expect(jewel('10% increased Attack Damage').prefixes).toEqual([damage]);
    const ring = itemModsFrom(read(item('+20% to Fire Resistance (crafted)', 'Item Class: Rings\nRarity: Rare\nDoom Loop\nRuby Ring'))!);
    expect([...ring.prefixes, ...ring.suffixes]).toHaveLength(1);
    expect([...ring.prefixes, ...ring.suffixes][0]).not.toHaveProperty('crafted');
  });
});

/*
 * The game marks each line of a modifier ("(rune)" stands on both lines of one rune in the bow above), so a marked line and
 * an unmarked one under it are read as two modifiers, not the two halves of one. Read as a hybrid, a bought base's locked
 * Physical Damage became "Physical Damage and Accuracy", and every plan from it kept the wrong modifier (2026-12-28).
 */
describe('two lines the game marks differently', () => {
  const HYBRID = 'Bows/LocalIncreasedPhysicalDamagePercentAndAccuracyRating';
  const PHYS = 'Bows/LocalPhysicalDamagePercent';
  const ACCURACY = 'Bows/LocalAccuracyRating';
  const mods = (lines: string) => {
    const got = itemModsFrom(read(item(lines, 'Item Class: Bows\nRarity: Rare\nMorbid Blast\nWarmonger Bow'))!, undefined, { assume: true });
    return [...got.prefixes, ...got.suffixes];
  };

  it('are two modifiers where the hybrid could have rolled both numbers', () => {
    expect(mods('72% increased Physical Damage (fractured)\n+152 to Accuracy Rating')).toEqual([
      { modId: PHYS, tierDisplay: 6, fractured: true }, { modId: ACCURACY, tierDisplay: 6 },
    ]);
    expect(mods('72% increased Physical Damage\n+152 to Accuracy Rating (desecrated)')).toEqual([
      { modId: PHYS, tierDisplay: 6 }, { modId: ACCURACY, tierDisplay: 6, desecrated: true },
    ]);
  });

  it('are two modifiers where only a hybrid and a second roll would add up', () => {
    expect(mods('160% increased Physical Damage (fractured)\n+90 to Accuracy Rating')).toEqual([
      { modId: PHYS, tierDisplay: 2, fractured: true }, { modId: ACCURACY, tierDisplay: 7 },
    ]);
  });

  it('are still one hybrid where both carry the mark, or neither does', () => {
    expect(mods('72% increased Physical Damage (fractured)\n+152 to Accuracy Rating (fractured)')).toEqual([{ modId: HYBRID, tierDisplay: 2, fractured: true }]);
    expect(mods('72% increased Physical Damage\n+152 to Accuracy Rating')).toEqual([{ modId: HYBRID, tierDisplay: 2 }]);
  });

  it('are still one hybrid where a line alone is no modifier\'s roll: a mark typed on one line of two', () => {
    // 22% is under the plain modifier's lowest roll (40%).
    expect(mods('22% increased Physical Damage (fractured)\n+40 to Accuracy Rating')).toEqual([{ modId: HYBRID, tierDisplay: 7, fractured: true }]);
  });
});

/*
 * An Alloy's mod of two lines has one tier, and a one-tier mod fits any roll. So a spear's Accuracy Rating above its
 * Critical Hit Chance was read as the Celestial Alloy's one mod, and a wand's Mana above its spell levels too: two
 * modifiers gone from the item, and a crafted one on it that it never had (2026-12-30).
 */
describe('two modifiers on the lines an Alloy\'s one mod would print', () => {
  const mods = (lines: string, kind: string, name: string) => {
    const got = itemModsFrom(read(item(lines, `Item Class: ${kind}\nRarity: Rare\nMorbid Blast\n${name}`))!, undefined, { assume: true });
    return [...got.prefixes, ...got.suffixes].map((m) => `${m.modId} T${m.tierDisplay}`);
  };
  const wand = data.bases.get('Wands_chaos')!.bases![0]!;
  const spear = data.bases.get('Spears')!.bases![0]!;

  it('are two modifiers where the Alloy can\'t give those numbers', () => {
    expect(mods('+175 to Accuracy Rating\n22% increased Critical Hit Chance', 'Spears', spear))
      .toEqual(['Spears/LocalAccuracyRating T4', 'Spears/LocalCriticalStrikeChance T5']);
    // One number in reach is not enough: the Alloy gives 5 to 8% Critical Hit Chance.
    expect(mods('+350 to Accuracy Rating\n22% increased Critical Hit Chance', 'Spears', spear))
      .toEqual(['Spears/LocalAccuracyRating T2', 'Spears/LocalCriticalStrikeChance T5']);
    expect(mods('+91 to maximum Mana\n+1 to Level of all Spell Skills', 'Wands', wand))
      .toEqual(['Wands/IncreasedMana T4', 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon T3']);
  });

  it('are two modifiers where the number the Alloy\'s text writes out is another one', () => {
    // The Alloy gives +1 to Level of all Spell Skills, never +2.
    expect(mods('+160 to maximum Mana\n+2 to Level of all Spell Skills', 'Wands', wand))
      .toEqual(['Wands/IncreasedMana T1', 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon T2']);
  });

  it('are the Alloy\'s one mod where it gives both numbers', () => {
    expect(mods('+350 to Accuracy Rating (crafted)\n7% increased Critical Hit Chance (crafted)', 'Spears', spear)).toEqual(['Spears/PerfectEssence_IncreasedAccuracy T1']);
    expect(mods('+160 to maximum Mana (crafted)\n+1 to Level of all Spell Skills (crafted)', 'Wands', wand)).toEqual(['Wands_chaos/PerfectEssence_IncreasedMana T1']);
  });

  it('are the Alloy\'s one mod on a Sanctified item whose scaling explains both numbers', () => {
    const at = (lines: string) => mods(`${lines}\n--------\nSanctified`, 'Spears', spear);
    expect(at('+300 to Accuracy Rating\n9% increased Critical Hit Chance')).toEqual(['Spears/PerfectEssence_IncreasedAccuracy T1']);
    expect(at('+175 to Accuracy Rating\n22% increased Critical Hit Chance')).toHaveLength(2);
  });
});
