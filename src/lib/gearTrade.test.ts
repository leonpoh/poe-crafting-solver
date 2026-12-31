import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { TRADE_CATEGORY, gearSearch, loadGearTrade, whiteBaseSearch } from './gearTrade.ts';
import { tradeUrl } from './tradeLink.ts';

// The patch as the BROWSER gets it: no stat ids on the tiers, which is why the trade file is keyed by
// modifier and reads the tier's value ranges instead.
const data = loadShippedPatch('data/patches/0.5.0');
const trade = await loadGearTrade();
const EXPLICIT = 'explicit.stat_2974417149'; // #% increased Spell Damage

describe('a trade search for gear', () => {
  // An amulet's spell damage: 1.0 made the wand's a "more Spell Damage" mod, which no trade stat list names yet.
  it('asks for the modifier at its tier or better, in the base’s class, however it got on the item', () => {
    const { search, loose } = gearSearch(trade, data, 'Amulets', [[{ modId: 'Amulets/SpellDamage', tierDisplay: 1 }]]);
    expect(loose).toBe(false);
    expect(search.category).toBe('accessory.amulet');
    // T1 rolls 42–48 (39–45 before 1.0.1): at least 42, and `explicit` finds it crafted, desecrated or fractured too (tradeLink.ts).
    expect(search.stats).toEqual([{ ids: [EXPLICIT], value: { min: 42 } }]);
  });

  it('asks for no value when any tier will do', () => {
    const n = data.mods.get('Amulets/SpellDamage')!.tiers.length;
    const { search } = gearSearch(trade, data, 'Amulets', [[{ modId: 'Amulets/SpellDamage', tierDisplay: n }]]);
    expect(search.stats[0]!.value).toBeUndefined();
  });

  it('filters "Adds # to #" on the average of the two, as the trade site does', () => {
    // An Essence modifier: no stat ids in the data at all, matched on its wording. T1 adds 31–38 to 47–59.
    const { search } = gearSearch(trade, data, 'Bows', [[{ modId: 'Bows/Essence_ColdDamage', tierDisplay: 1 }]]);
    expect(search.stats[0]!.value).toEqual({ min: 39 }); // (31 + 47) / 2
  });

  it('reads a number the text prints fixed as a value too, when the tiers roll it', () => {
    // Lightning's text is "Adds 1 to # Lightning Damage" (its lowest tier's minimum is always 1), but T1
    // rolls 1–18 to 283–328: the search is on the average, at least (1 + 283) / 2, not on the 1 alone.
    const { search } = gearSearch(trade, data, 'Quarterstaves', [[{ modId: 'Quarterstaves/LocalLightningDamage', tierDisplay: 1 }]]);
    expect(search.stats[0]!.value).toEqual({ min: 142 });
  });

  it('gives each line of a two-line modifier its own stat, after a fixed number on the first', () => {
    // "15% increased Light Radius" then "+# to Accuracy Rating": T1 rolls 15 and 41–60. The accuracy line
    // must search accuracy at 41, not Light Radius a second time.
    const { search } = gearSearch(trade, data, 'Bows', [[{ modId: 'Bows/LocalLightRadiusAndAccuracy', tierDisplay: 1 }]]);
    expect(search.stats).toHaveLength(2);
    expect(search.stats[0]!.ids).not.toEqual(search.stats[1]!.ids);
    expect(search.stats.map((s) => s.value)).toEqual([{ min: 15 }, { min: 41 }]);
  });

  it('never searches a stat the tier asked for does not have', () => {
    // One Medved's modifier grants Spirit, its sister maximum Mana: a row each, and each its own stat.
    const { search } = gearSearch(trade, data, 'Body_Armours_str', [[{ modId: 'Body_Armours_str/Rune_soul_BaseLocalDefencesAndLife', tierDisplay: 1 }]]);
    expect(search.stats.flatMap((s) => s.ids)).toContain('explicit.stat_3981240776'); // # to Spirit
    expect(search.stats.flatMap((s) => s.ids)).not.toContain('explicit.stat_1050105434'); // # to maximum Mana
  });

  it('lets any of a slot’s alternatives fill it, each at its own tier', () => {
    const { search } = gearSearch(trade, data, 'Amulets', [[
      { modId: 'Amulets/SpellDamage', tierDisplay: 1 },
      { modId: 'Amulets/IncreasedMana', tierDisplay: 1 },
    ]]);
    expect(search.stats).toHaveLength(1);
    const either = search.stats[0]!;
    // One filter a modifier: listed in each of its forms, one counted twice towards "any 2 of" (2026-12-30).
    expect(either.ids).toHaveLength(2);
    expect(either.values).toEqual([{ min: 42 }, { min: 180 }]);
    // …which the link turns into one "at least one of" group.
    const q = JSON.parse(decodeURIComponent(new URL(tradeUrl({ league: 'L', ...search, rarity: 'rare' })).search.slice(3))) as {
      query: { stats: { type: string; filters: { id: string; value?: unknown }[] }[]; filters: unknown };
    };
    expect(q.query.stats[1]!.type).toBe('count');
    expect(q.query.stats[1]!.filters[1]).toEqual({ id: 'explicit.stat_1050105434', value: { min: 180 }, disabled: false });
    expect(q.query.filters).toEqual({ type_filters: { filters: { category: { option: 'accessory.amulet' }, rarity: { option: 'rare' } } }, misc_filters: { filters: { mirrored: { option: 'false' }, sanctified: { option: 'false' } } } });
  });

  it('asks for two modifiers of one stat as their SUM, since trade shows them as one line', () => {
    // A sword's "% increased Physical Damage" P3 (135+) and the Physical/Accuracy hybrid P3 (55+) print as one summed
    // line on the trade site. Two filters (135 and 55) on that line let a sword with only the pure modifier through.
    const { search } = gearSearch(trade, data, 'TwoHand_Swords', [
      [{ modId: 'TwoHand_Swords/LocalPhysicalDamagePercent', tierDisplay: 3 }],
      [{ modId: 'TwoHand_Swords/LocalIncreasedPhysicalDamagePercentAndAccuracyRating', tierDisplay: 3 }],
    ]);
    const phys = search.stats.filter((s) => s.ids.includes('explicit.stat_1509134228'));
    expect(phys).toEqual([expect.objectContaining({ value: { min: 190 } })]);
    expect(search.stats).toHaveLength(2); // the summed % Physical, then the hybrid's accuracy
  });

  it('counts a modifier wanted at any tier in that sum, at the lowest it can roll', () => {
    // "Any tier" asks no value of its own. Beside a second modifier of its stat it still adds to the line: T1 pure (170+)
    // with any hybrid (15+) reads 185 at least. Asking 170 let through a sword with the pure modifier alone.
    const PURE = 'TwoHand_Swords/LocalPhysicalDamagePercent';
    const HYBRID = 'TwoHand_Swords/LocalIncreasedPhysicalDamagePercentAndAccuracyRating';
    const lowest = (id: string, display?: number): number => {
      const tiers = data.mods.get(id)!.tiers;
      return tiers[display === undefined ? 0 : tiers.length - display]!.ranges[0]![0]!;
    };
    const any = (id: string): number => data.mods.get(id)!.tiers.length;
    const phys = (pure: number, hybrid: number) => gearSearch(trade, data, 'TwoHand_Swords', [
      [{ modId: PURE, tierDisplay: pure }], [{ modId: HYBRID, tierDisplay: hybrid }],
    ]).search.stats.filter((s) => s.ids.includes('explicit.stat_1509134228')).map((s) => s.value);
    expect(lowest(HYBRID)).toBeGreaterThan(0);
    expect(phys(1, any(HYBRID))).toEqual([{ min: lowest(PURE, 1) + lowest(HYBRID) }]);
    expect(phys(any(PURE), 1)).toEqual([{ min: lowest(PURE) + lowest(HYBRID, 1) }]);
    expect(phys(any(PURE), any(HYBRID))).toEqual([{ min: lowest(PURE) + lowest(HYBRID) }]);
  });

  it('asks no minimum of a line one of its two modifiers takes away from', () => {
    // A Time-Lost Ruby's Large radius prints "25% reduced Effect of Small Passive Skills in Radius" beside the other
    // modifier's 16–24% increased: the line reads below zero, so "at least 16" would list no jewel holding both.
    const EFFECT = 'explicit.stat_1060572482';
    const large = { modId: 'Jewels/JewelRadiusLargeSize', tierDisplay: 1 };
    const small = { modId: 'Jewels/JewelRadiusSmallNodeEffect', tierDisplay: 1 };
    for (const slots of [[[large], [small]], [[small], [large]]]) {
      const { search } = gearSearch(trade, data, 'Jewels_timelost_ruby', slots);
      const effect = search.stats.filter((s) => s.ids.includes(EFFECT));
      expect(effect).toHaveLength(1);
      expect(effect[0]!.value).toBeUndefined();
    }
  });

  it('says so when a modifier has no trade stat, and searches for the rest', () => {
    const { search, loose } = gearSearch(trade, data, 'Amulets', [
      [{ modId: 'Body_Armours_str_int/PerfectEssence_EssenceGrantedPassive', tierDisplay: 1 }], // "a random Notable"
      [{ modId: 'Amulets/Intelligence', tierDisplay: 99 }],
    ]);
    expect(loose).toBe(true);
    expect(search.stats).toHaveLength(1);
  });
});

describe('a trade search for mods 1.0 added (2026-12-27: they were left out of the search)', () => {
  const idsOf = (baseId: string, modId: string) => {
    const { search, loose } = gearSearch(trade, data, baseId, [[{ modId, tierDisplay: 1 }]]);
    return { ids: search.stats.map((s) => s.ids), loose };
  };

  it('asks for both lines of the sword’s Sand Disks mod, each by its own stat', () => {
    expect(idsOf('TwoHand_Swords', 'TwoHand_Swords/Blood_SwordVampiricSandDisks1')).toEqual({
      ids: [['explicit.stat_2092597503'], ['explicit.stat_4084872391']],
      loose: false,
    });
  });

  it('asks once for one stat worded over two lines', () => {
    expect(idsOf('Foci', 'Foci/Desecrated_ChanceToGainAnAdditionalInfusion').ids).toEqual([['explicit.stat_3927679277']]);
  });

  it('asks for a weapon’s own Critical Hit Chance, not only the global one', () => {
    expect(idsOf('Bows', 'Bows/LocalCriticalStrikeChance').ids.flat()).toContain('explicit.stat_2375316951');
  });

  it('never asks gear for a map’s stat that shares its wording', () => {
    expect(idsOf('Amulets', 'Amulets/Essence_ItemFoundRarityIncrease').ids.flat()).toContain('explicit.stat_3917489142');
    expect(trade.rows.flatMap((r) => r.ids)).not.toContain('explicit.stat_2306002879');
  });
});

describe('a trade search for a jewel', () => {
  it('asks for that jewel by name, in its Time-Lost wording', () => {
    const { search, loose } = gearSearch(trade, data, 'Jewels_timelost_ruby', [[{ modId: 'Jewels/JewelRadiusAttackDamage', tierDisplay: 1 }]]);
    expect(loose).toBe(false);
    expect(search.category).toBe('jewel');
    // A Ruby rolls what a Time-Lost Ruby cannot, so the base is named, not just the class.
    expect(search.baseName).toBe('Time-Lost Ruby');
    // "Small Passive Skills in Radius also grant #% increased Attack Damage", never the plain Attack Damage
    // stat (2843214518) the game's stat id points at.
    expect(search.stats[0]!.ids).toEqual(['explicit.stat_1426522529']);
    expect(tradeUrl({ league: 'L', rarity: 'rare', ...search })).toContain('Time-Lost%20Ruby');
  });

  it('keeps the basic Ruby on the plain stat', () => {
    const { search } = gearSearch(trade, data, 'Jewels_ruby', [[{ modId: 'Jewels/JewelAttackDamage', tierDisplay: 1 }]]);
    expect(search.baseName).toBe('Ruby');
    expect(search.stats[0]!.ids[0]).toBe('explicit.stat_2843214518');
  });
});

describe('a trade search for a class the trade site has no category for', () => {
  // A search with neither a category nor a base name asks every item class for those stats, so a Price check on a trap
  // craft read a dagger's or an amulet's listings as its price and sent it to the shared list (2026-12-10). Traps have had
  // their category since 2026-12-30; a tablet's searches are its own (tablets.ts).
  it('is classless, where every gear class has a category', () => {
    expect(gearSearch(trade, data, 'Tablets_ritual', []).classless).toBe(true);
    const r = gearSearch(trade, data, 'Traps', [[{ modId: 'Traps/GlobalIncreaseTrapSkillGemLevelWeapon', tierDisplay: 1 }]], [], 'Clay Trap');
    expect(r).toMatchObject({ classless: false, search: { category: 'weapon.trap', baseName: 'Clay Trap' } });
  });
});

describe('a trade search by a line worded the other way round', () => {
  const value = (baseId: string, modId: string, tierDisplay: number, apart = false) =>
    gearSearch(trade, data, baseId, [[{ modId, tierDisplay }]], [], undefined, undefined, apart).search.stats[0]!.value;

  it('asks a "reduced" line for its tier, in the sign the trade site gives it', () => {
    // "35% reduced Attribute Requirements" is -35 there; "25% reduced Flask Charges used" is 25. Neither had a tier until 2026-12-30.
    expect(value('Body_Armours_dex_int', 'Body_Armours_dex_int/LocalAttributeRequirements', 1)).toEqual({ max: -35 });
    expect(value('Belts', 'Belts/BeltReducedFlaskChargesUsed', 1)).toEqual({ min: 23 });
  });

  it('asks more than the tier below reaches, for an item to craft on', () => {
    // Attribute Requirements never overlap; "Adds # to #" averages do: the search asks past the lower tier's best.
    expect(value('Body_Armours_dex_int', 'Body_Armours_dex_int/LocalAttributeRequirements', 2, true)).toEqual({ max: -30 });
    // A belt's flask charges don't either, in the hundredths the game prints: 0.57 to 0.62 over 0.5 to 0.55.
    const id = 'Belts/AllFlaskChargeGeneration';
    expect(value('Belts', id, 1, true)).toEqual({ min: 0.57 });
    expect(value('Belts', id, 2, true)).toEqual({ min: 0.5 });
    // 4 to 5 over 3 to 4: a 4 can be either.
    const dodge = 'Boots_dex/Rune_chronomancy_DodgeRoll';
    expect(value('Boots_dex', dodge, 1, true)).toEqual({ min: 4.01 });
    expect(value('Boots_dex', dodge, 1)).toEqual({ min: 4 });
    // The best tier reads no more than the one below: nothing tells them apart, and it says so.
    const mod = data.mods.get(id)!;
    const alike = { ...data, mods: new Map(data.mods).set(id, { ...mod, tiers: mod.tiers.map((t, i) => ({ ...t, ranges: i >= mod.tiers.length - 2 ? [[0.6, 0.6]] : t.ranges })) }) };
    const first = (d: typeof data): boolean => gearSearch(trade, d, 'Belts', [[{ modId: id, tierDisplay: 1 }]], [], undefined, undefined, true).loose;
    expect([first(alike), first(data)]).toEqual([true, false]);
  });
});

describe('a trade search for the white base to start on', () => {
  it('names the base shown, at the item level asked, and leaves Corrupted bases out', () => {
    const q = JSON.parse(decodeURIComponent(new URL(tradeUrl({ league: 'L', ...whiteBaseSearch(data, 'Boots_dex_int', 82, 'Bladed Shoes')! })).search.replace(/^\?q=/, '')));
    expect(q.query.type).toBe('Bladed Shoes');
    // A white base is often sold corrupted (for its implicit or sockets), and no currency then touches it.
    expect(q.query.filters).toEqual({
      type_filters: { filters: { category: { option: 'armour.boots' }, rarity: { option: 'normal' }, ilvl: { min: 82 } } },
      misc_filters: { filters: { corrupted: { option: 'false' }, mirrored: { option: 'false' }, sanctified: { option: 'false' } } },
    });
  });

  it('names a jewel by its own base, and has no search for a class the trade site has no category for', () => {
    expect(whiteBaseSearch(data, 'Jewels_timelost_ruby', 75, 'Ruby')?.baseName).toBe('Time-Lost Ruby');
    expect(whiteBaseSearch(data, 'Tablets_ritual', 70, 'Ritual Tablet')).toBeUndefined();
    expect(whiteBaseSearch(data, 'NoSuchBase', 70)).toBeUndefined();
  });
});

describe('the shipped trade ids', () => {
  it('cover every gear modifier, and every base class the planner offers', () => {
    // Tablets have trade ids of their own.
    const gear = [...data.mods.keys()].filter((id) => !id.startsWith('Tablets/'));
    expect(gear.filter((id) => !trade.mods[id])).toEqual([]);
    const classes = new Set([...data.bases.values()].map((b) => b.category).filter((c) => c !== 'Tablets'));
    expect([...classes].filter((c) => !TRADE_CATEGORY[c])).toEqual([]);
    // Nearly every line, the Bloodforged mods' and 1.0.1's two essences too: what is left is the Essence's random Notable.
    const lines = Object.values(trade.mods).flat();
    expect(lines.filter((l) => l === null).length / lines.length).toBeLessThan(0.002);
  });

  it('only ever point at explicit, desecrated, fractured or crafted stats', () => {
    // `|2`: one choice of a stat that lists several (a Time-Lost jewel's radius), whose bare id is no stat on the trade site.
    for (const row of trade.rows) for (const id of row.ids) expect(id).toMatch(/^(explicit|desecrated|fractured|crafted)\.stat_\d+(\|\d+)?$/);
  });
});

describe('a trade search for a group the item needs several of', () => {
  it('asks for "any 2 of these 3" as a count of 2, not 1', async () => {
    const { slotsWithNeeds } = await import('./gearTrade.ts');
    const targets = [
      { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1, slot: 7, need: 2 },
      { modId: 'Wands/IncreasedMana', tierDisplay: 1, slot: 7, need: 2 },
      { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 1, slot: 7, need: 2 },
      { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 },
    ];
    const { slots, needs } = slotsWithNeeds(targets);
    expect(slots.map((s) => s.length)).toEqual([3, 1]);
    expect(needs).toEqual([2, 1]);
    const { search } = gearSearch(trade, data, 'Wands', slots, needs);
    expect(search.stats[0]!.need).toBe(2);
    const q = JSON.parse(decodeURIComponent(new URL(tradeUrl({ league: 'L', ...search })).search.slice(3))) as {
      query: { stats: { type: string; value?: { min: number } }[] };
    };
    expect(q.query.stats[1]).toMatchObject({ type: 'count', value: { min: 2 } });
  });
});
