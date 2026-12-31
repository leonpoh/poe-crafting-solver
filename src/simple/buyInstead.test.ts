import { describe, it, expect } from 'vitest';
import type { EngineMarkovResult, EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadGearTrade } from '../lib/gearTrade.ts';
import { CRAFTED_COUNT, DESECRATED_COUNTS, FRACTURED_COUNT, tradeQuery } from '../lib/tradeLink.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { allOffers, alwaysLocked, askedBy, bestOffers, buySearch, listable, listedCaps, pastGroup, verdict, MAX_OFFERS, type BuyOffer, type BuyStage } from './buyInstead.ts';
import { triesOf } from './buyTries.ts';

const buyOffers = (stages: readonly BuyStage[], first: number, finish: number) => bestOffers(allOffers(stages, first, finish));

const MS: PolicyMod = { text: '#% increased Movement Speed', type: 'prefix', tier: 2 };
const FIRE: PolicyMod = { text: '+#% to Fire Resistance', type: 'suffix', tier: 2 };
const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'magic',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const plan = (nodes: EnginePolicyNode[], o: Partial<EngineMarkovResult> = {}): EngineMarkovResult => ({
  applicable: true, feasible: true, bound: 'exact', expectedCost: nodes.find((n) => n.isStart)?.expectedCost ?? 0, nodes, edges: [], ...o,
}) as unknown as EngineMarkovResult;

// The boots from the 2026-12-20 guide comparison, rounded: 353 ex from a white base, 54 from Magic boots with movement speed.
const BOOTS = [
  node('S', { isStart: true, rarity: 'normal', expectedCost: 352 }),
  node('A', { present: [MS], expectedCost: 54 }),
  node('B', { present: [MS, FIRE], expectedCost: 35 }),
  node('J', { present: [MS], junkSuffixes: 1, expectedCost: 60 }),
  node('G', { isGoal: true, rarity: 'rare', present: [MS, FIRE], expectedCost: 0 }),
];

describe('items worth buying instead of crafting', () => {
  it('prices each item at what crafting it saves: the whole craft, base included, less what is left from it', () => {
    const offers = buyOffers([{ markov: plan(BOOTS) }], 1, 0);
    expect(offers.map((o) => [o.key, o.worth, o.rest])).toEqual([['A', 299, 54], ['B', 318, 35]].sort((a, b) => (b[1] as number) - (a[1] as number)));
  });

  it('never offers the start or the finished item, and counts the same item with junk as no second choice', () => {
    const keys = buyOffers([{ markov: plan(BOOTS) }], 1, 0).map((o) => o.key);
    expect(keys).not.toContain('S');
    expect(keys).not.toContain('G');
    expect(keys).not.toContain('J');
    // A craft from an item the player holds starts on a Magic or Rare item: that is theirs, not one to buy.
    const held = [node('H', { isStart: true, present: [MS], expectedCost: 300 }), node('B', { present: [MS, FIRE], expectedCost: 35 })];
    expect(buyOffers([{ markov: plan(held) }], 0, 0).map((o) => o.key)).toEqual(['B']);
    expect(listable(node('x', { present: [MS], fracturedTarget: MS.text }))).toBe(false);
    expect(listable(node('x', { present: [MS], desecratedTarget: MS.text }))).toBe(false);
    expect(listable(node('x', { present: [MS], blocked: [FIRE] }))).toBe(false);
    // A search that asks for one mod twice finds items holding it once (a staff's two Cast Speeds, 2026-12-29).
    expect(listable(node('x', { present: [MS, { ...MS, essence: true }] }))).toBe(false);
    expect(listable(node('x', { present: [MS, { ...MS, text: '30% increased Movement Speed', essence: true }] }))).toBe(false);
    // Rarity as a prefix and as a suffix is two mods.
    expect(listable(node('x', { present: [MS, { ...MS, type: 'suffix' }] }))).toBe(true);
    expect(listable(node('x', { present: [MS] }))).toBe(true);
    // An item with junk is worth buying on its own card (2026-12-28).
    expect(listable(node('x', { present: [MS], junkSuffixes: 1 }))).toBe(true);
    expect(allOffers([{ markov: plan(BOOTS) }], 1, 0).find((o) => o.key === 'J')).toMatchObject({ worth: 293, rest: 60, others: { prefixes: [0, 0], suffixes: [0, 1] } });
  });

  it('offers the two biggest savings, and none too small to be worth a trip to trade', () => {
    const many = [...BOOTS, node('C', { present: [FIRE], expectedCost: 200 }), node('D', { present: [FIRE, MS], rarity: 'rare', expectedCost: 340 })];
    const offers = buyOffers([{ markov: plan(many) }], 1, 0);
    expect(offers).toHaveLength(MAX_OFFERS);
    expect(offers.map((o) => o.key)).toEqual(['B', 'A']);
    // D saves 13 ex of a 353 ex craft: under a tenth, never offered even alone.
    expect(buyOffers([{ markov: plan([BOOTS[0]!, node('D', { present: [FIRE, MS], rarity: 'rare', expectedCost: 340 })]) }], 1, 0)).toEqual([]);
  });

  it('counts later steps and the finish in what is left, and offers a later step’s start', () => {
    const one = plan([node('S', { isStart: true, rarity: 'normal', expectedCost: 200 }), node('A', { present: [MS], expectedCost: 50 }), node('G', { isGoal: true, rarity: 'rare', present: [MS] })]);
    const two = plan([node('T', { isStart: true, rarity: 'rare', present: [MS], expectedCost: 100 }), node('G2', { isGoal: true, rarity: 'rare', present: [MS, FIRE] })]);
    const offers = buyOffers([{ markov: one }, { markov: two }], 10, 5);
    // Whole craft 10 + 200 + 100 + 5 = 315. A: 50 + 100 + 5 left, worth 160. T (step 2's start): 105 left, worth 210.
    expect(offers.map((o) => [o.stage, o.key, o.worth])).toEqual([[1, 'T', 210], [0, 'A', 160]]);
  });

  it('skips a stage it is told to, and offers nothing on a plan whose cost is only a bound', () => {
    expect(buyOffers([{ markov: plan(BOOTS), skip: true }], 1, 0)).toEqual([]);
    expect(buyOffers([{ markov: plan(BOOTS, { bound: 'upper' }) }], 1, 0)).toEqual([]);
  });

  it('reads two states that look the same as one item, worth the lesser saving', () => {
    const twins = [...BOOTS, node('A2', { present: [MS], expectedCost: 80 })];
    const a = allOffers([{ markov: plan(twins) }], 1, 0).find((o) => o.keys.includes('A'))!;
    expect([...a.keys].sort()).toEqual(['A', 'A2']);
    expect(a.worth).toBe(273);
  });

  it('says buy under the item’s worth, craft at or over it', () => {
    const [b] = buyOffers([{ markov: plan(BOOTS) }], 1, 0);
    expect(verdict(b!, 2)).toEqual({ buy: true, total: 37, items: 1, again: false });
    expect(verdict(b!, b!.worth).buy).toBe(false);
  });
});

// The sword that asked for this (2026-12-27 prices, in divines): +5 melee skills and a junk suffix, whose Bloodvial lands
// Sand Disks 1 time in 4 and otherwise ruins the item. 50.7 from a white base at 1, 39.46 from the sword.
const FIVE: PolicyMod = { text: '+# to Level of all Melee Skills', type: 'suffix', tier: 1 };
const SAND: PolicyMod = { text: 'Your Sand Disks are Vampiric', type: 'suffix', tier: 1 };
const VIAL = 65.3;
const START = 5070;
const HELD = VIAL + 0.75 * (START + 100);
/** W white, S the sword, X ruined, G done. */
const swordTable = (chance = 0.25): RouteTable => ({
  keys: ['W', 'S', 'X', 'G'], value: Float64Array.from([START, HELD, START + 100, 0]), act: Int32Array.from([0, 1, 2, -1]),
  actions: [{ currency: 'transmute' }, { currency: 'bloodvial' }, { currency: 'restart', cost: 100 }], goal: Uint8Array.from([0, 0, 0, 1]),
  outStart: Int32Array.from([0, 1, 3, 4, 4]), outTo: Int32Array.from([1, 3, 2, 0]), outProb: Float64Array.from([1, chance, 1 - chance, 1]), restartIdx: 0,
}) as unknown as RouteTable;
const sword = (junkPrefixes: number, key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode =>
  node(key, { rarity: 'rare', present: [FIVE], junkPrefixes, junkSuffixes: 1, expectedCost: HELD, action: 'Bloodvial of Komaki (on a junk suffix)', actionCost: VIAL, ...o });
const SWORD = [node('W', { isStart: true, rarity: 'normal', expectedCost: START }), sword(2, 'S'), sword(0, 'S0'), sword(1, 'S1'), sword(3, 'S3'),
  node('G', { isGoal: true, rarity: 'rare', present: [FIVE, SAND], expectedCost: 0 })];

describe('an item whose next move can ruin it', () => {
  const offers = allOffers([{ markov: plan(SWORD, { routes: swordTable() }) }], 100, 0);
  const s = offers.find((o) => o.key === 'S')!;

  it('counts one bought on every miss, not one purchase', () => {
    expect(s.tries!.chance).toBeCloseTo(0.25, 9);
    expect(s.tries!.spend).toBeCloseTo(VIAL, 6);
    expect(s.move).toBe('Bloodvial of Komaki (on a junk suffix)');
    const v = verdict(s, 500);
    expect(v).toMatchObject({ buy: true, again: true, items: 4 });
    expect(v.total).toBeCloseTo(4 * (500 + VIAL), 6);
  });

  it('is worth the same whether a miss buys another or starts over, so one price says buy or craft', () => {
    expect(verdict(s, s.worth).total).toBeCloseTo(START + 100, 6);
    expect(verdict(s, s.worth * 1.01).buy).toBe(false);
    expect(verdict(s, s.worth * 0.99).buy).toBe(true);
  });

  it('is offered in the cost card for what every copy saves: one alone would be under a tenth of a longer craft', () => {
    const long = { markov: plan([node('T', { isStart: true, rarity: 'rare', present: [FIVE], blocked: [SAND], expectedCost: 9000 })]) };
    const all = allOffers([{ markov: plan(SWORD, { routes: swordTable() }) }, long], 100, 0);
    const o = all.find((x) => x.key === 'S')!;
    expect(o.worth).toBeLessThan(0.1 * (START + 100 + 9000));
    expect(bestOffers(all).map((x) => x.stage)).toEqual([0]);
    expect(bestOffers(all.map((x) => { const { tries, ...rest } = x; void tries; return rest; }))).toEqual([]);
  });

  it('takes any count of other mods the plan finishes from at no greater cost, and no count it never meets', () => {
    expect(s.others).toEqual({ prefixes: [0, 3], suffixes: [1, 1] });
    const dear = allOffers([{ markov: plan([SWORD[0]!, SWORD[1]!, sword(3, 'S3', { expectedCost: HELD + 1 })], { routes: swordTable() }) }], 100, 0);
    expect(dear.find((o) => o.key === 'S')!.others).toEqual({ prefixes: [2, 2], suffixes: [1, 1] });
  });

  it('gives no tries where the plan never starts over, or where the table is too long to walk', () => {
    const t = swordTable();
    expect(triesOf({ ...t, actions: [t.actions[0]!, t.actions[1]!, { currency: 'annul' }] } as unknown as RouteTable)).toBeNull();
    expect(triesOf(swordTable(), 1)).toBeNull();
  });
});

describe('the finish, once an item is bought (2026-12-29)', () => {
  // A finished sword starts over 9 times (some before the vial, which lands 1 in 4), so 10 white bases are raised at 50 each.
  const Q = 50;
  const played = { replay: { movesPerCraft: { restart: 9 } } as unknown as EngineMarkovResult['replay'] };
  const one = { markov: plan(SWORD, { routes: swordTable(), ...played }) };
  const WHOLE = 100 + START + 10 * Q;

  it('counts the quality of each item bought, and of no white base when every miss buys another', () => {
    const s = allOffers([one], 100, 10 * Q, undefined, { quality: Q }).find((o) => o.key === 'S')!;
    const v = verdict(s, 500);
    expect(v).toMatchObject({ buy: true, again: true, items: 4 });
    // Four tries, each an item, its quality and a vial. The white bases' own 500 is gone with them.
    expect(v.total).toBeCloseTo(4 * (500 + Q + VIAL), 6);
    // Named as one move still: the quality is no part of the vial's price.
    expect(s.move).toBe('Bloodvial of Komaki (on a junk suffix)');
  });

  it('is worth the same whether a miss buys another or starts over: at that price the craft costs what the plan does', () => {
    const s = allOffers([one], 100, 10 * Q, undefined, { quality: Q }).find((o) => o.key === 'S')!;
    expect(verdict(s, s.worth).total).toBeCloseTo(WHOLE, 6);
    expect(s.worth + s.rest).toBeCloseTo(WHOLE, 6);
    expect(verdict(s, s.worth * 0.99).total).toBeLessThan(WHOLE);
    // One item then the plan's own start over (3 in 4): its quality, and 3/4 of the 10 bases a start over takes.
    expect(s.rest).toBeCloseTo(HELD + Q + 0.75 * 10 * Q, 6);
  });

  it('keeps the white bases a later step’s start overs still use', () => {
    const later = { markov: plan([node('T', { isStart: true, rarity: 'rare', present: [FIVE], blocked: [SAND], expectedCost: 900 })],
      { replay: { movesPerCraft: { restart: 0.5 } } as unknown as EngineMarkovResult['replay'] }) };
    // 10 bases to the end of step 1; step 2 starts over half a time, each making step 1 again: 15 in all, 5 of them after it.
    const s = allOffers([one, later], 100, 15 * Q + 7, undefined, { quality: Q }).find((o) => o.key === 'S')!;
    expect(s.later).toBeCloseTo(900 + 7 + 5 * Q, 6);
    expect(verdict(s, 0).total).toBeCloseTo(4 * (Q + VIAL) + 900 + 7 + 5 * Q, 6);
    expect(verdict(s, s.worth).total).toBeCloseTo(100 + START + 900 + 7 + 15 * Q, 6);
  });

  it('leaves out the rune an item with a fourth suffix was made with, and no other item’s', () => {
    const COLD: PolicyMod = { text: '+#% to Cold Resistance', type: 'suffix', tier: 2 };
    const CHAOS: PolicyMod = { text: '+#% to Chaos Resistance', type: 'suffix', tier: 2 };
    const step = { markov: plan([node('R', { isStart: true, rarity: 'normal', expectedCost: 1000 }),
      node('three', { rarity: 'rare', present: [FIRE, COLD, CHAOS], expectedCost: 90 }),
      node('four', { rarity: 'rare', present: [FIRE, COLD, CHAOS], junkSuffixes: 1, expectedCost: 60 })]) };
    const rune = { cost: 500, suffixes: [3] };
    const of = (o: Parameters<typeof allOffers>[4]) => new Map(allOffers([step], 0, 500, undefined, o).map((x) => [x.key, x]));
    const got = of({ quality: 0, rune });
    expect(got.get('three')!.rest).toBe(590);
    expect(got.get('three')!.runeIn).toBeUndefined();
    expect(got.get('four')).toMatchObject({ rest: 60, worth: 1440, runeIn: true });
    // A listing with three suffixes was made without the rune, so it is not one of this price.
    expect(got.get('four')!.others.suffixes).toEqual([1, 1]);
    // A step whose items hold four suffixes of their own needs none to have four.
    expect(of({ quality: 0, rune: { cost: 500, suffixes: [4] } }).get('four')!.rest).toBe(560);
  });

  it('leaves the rune of a new white base to the step, whose start over pays it (2026-12-30)', () => {
    const held = plan(SWORD.map((n) => (n.isStart || n.isGoal ? n : { ...n, junkSuffixes: 3 })), { routes: swordTable(), ...played });
    const s = allOffers([{ markov: held }], 100, 40, undefined, { quality: 0, rune: { cost: 40, suffixes: [3] } }).find((o) => o.key === 'S')!;
    expect(s.runeIn).toBe(true);
    expect(s.rest).toBeCloseTo(HELD, 6);
    expect(verdict(s, 0).total).toBeCloseTo(4 * VIAL, 6);
    expect(verdict(s, s.worth).total).toBeCloseTo(100 + START + 40, 6);
  });

  it('counts the runes of every item bought, not once (2026-12-30)', () => {
    const held = plan(SWORD, { routes: swordTable(), ...played });
    const s = allOffers([{ markov: held }], 100, 40, undefined, { quality: 0, runes: 40 }).find((o) => o.key === 'S')!;
    expect(s.rest).toBeCloseTo(HELD + 40, 6);
    expect(verdict(s, 0).total).toBeCloseTo(4 * (VIAL + 40), 6);
  });

  it('buys a rune socketed in a later step once, not for each item thrown away before it', () => {
    const held = plan(SWORD, { routes: swordTable(), ...played });
    const s = allOffers([{ markov: held }], 100, 40, undefined, { quality: 0, rune: { cost: 40, suffixes: [3], in: [false] } }).find((o) => o.key === 'S')!;
    expect(s.rest).toBeCloseTo(HELD + 40, 6);
    expect(verdict(s, 0).total).toBeCloseTo(4 * VIAL + 40, 6);
  });
});

describe('a craft that asks for any 1 of a group', () => {
  const data = loadShippedPatch('data/patches/0.5.0');
  const LIFE: PolicyMod = { text: '+# to maximum Life', type: 'prefix', tier: 2 }, COLD: PolicyMod = { text: '+#% to Cold Resistance', type: 'suffix', tier: 2 };
  const past = (need: number) => pastGroup(data, [{ modId: 'Boots_dex_int/MovementVelocity', tierDisplay: 2 }, { modId: 'Boots_dex_int/FireResistance', tierDisplay: 2, slot: 1, need }, { modId: 'Boots_dex_int/ColdResistance', tierDisplay: 2, slot: 1, need }]);

  it('never sends the player to search for two of them on the cost card (2026-12-30)', () => {
    const all = allOffers([{ markov: plan([...BOOTS, node('BOTH', { rarity: 'rare', present: [MS, FIRE, COLD], expectedCost: 5 })]) }], 1, 0);
    expect(bestOffers(all)[0]!.key).toBe('BOTH');
    expect(bestOffers(all, past(1)).map((o) => o.key)).not.toContain('BOTH');
    expect(bestOffers(all, past(1)).length).toBeGreaterThan(0);
    // Any 2 of them: both are asked for.
    expect(bestOffers(all, past(2))[0]!.key).toBe('BOTH');
  });

  it('counts a mod the plan can’t tell apart as one of the group', () => {
    expect(past(1)([MS, FIRE, { ...COLD, text: `${FIRE.text} or ${COLD.text}` }])).toBe(true);
    expect(past(1)([MS, LIFE, FIRE])).toBe(false);
  });
});

describe('a mod the plan names and the craft never asked for', () => {
  const data = loadShippedPatch('data/patches/0.5.0');
  const asked = askedBy(data, [{ modId: 'Boots_dex_int/MovementVelocity', tierDisplay: 2 }, { modId: 'Boots_dex_int/FireResistance', tierDisplay: 2 }]);
  const COLD: PolicyMod = { text: '+#% to Cold Resistance', type: 'suffix', tier: 2 };

  it('is never offered: a Flux could turn Cold into the Fire asked for, but nobody asked for Cold (2026-12-29)', () => {
    const plans = [{ markov: plan([...BOOTS, node('C', { rarity: 'rare', present: [FIRE, COLD], expectedCost: 5 })]) }];
    expect(allOffers(plans, 1, 0).map((o) => o.key)).toContain('C');
    const got = allOffers(plans, 1, 0, asked);
    expect(got.map((o) => o.key).sort()).toEqual(['A', 'B', 'J']);
  });

  it('a group’s undecided mod is asked for when each it may be is', () => {
    expect(asked({ ...FIRE, text: `${MS.text} or ${FIRE.text}` })).toBe(true);
    expect(asked({ ...FIRE, text: `${FIRE.text} or ${COLD.text}` })).toBe(false);
  });

  it('an okay mod of “Anything except mods I don’t want” is not asked for: its essence is one of many (2026-12-29)', () => {
    const but = askedBy(data, [{ modId: 'Boots_dex_int/MovementVelocity', tierDisplay: 2 }, { modId: 'Boots_dex_int/FireResistance', tierDisplay: 2, okay: true }]);
    expect(but(MS)).toBe(true);
    expect(but(FIRE)).toBe(false);
  });
});

describe('the trade search for an offered item', () => {
  const data = loadShippedPatch('data/patches/0.5.0');
  const targets = [{ modId: 'Boots_dex_int/MovementVelocity', tierDisplay: 2 }, { modId: 'Boots_dex_int/FireResistance', tierDisplay: 2 }];
  const [offer] = buyOffers([{ markov: plan(BOOTS) }], 1, 0).filter((o) => o.key === 'A');

  it('asks for exactly the item: its rarity, class, level, its mods at tier and every other slot empty', async () => {
    const trade = await loadGearTrade();
    const got = buySearch(trade, data, 'Boots_dex_int', offer!, targets, { prefixes: 3, suffixes: 3 }, 82, 'Bladed Shoes')!;
    expect(got.loose).toBe(false);
    const q = tradeQuery(got.search).query as { stats: { filters: { id: string; value?: { min?: number } }[] }[]; type?: string; filters: Record<string, { filters: Record<string, unknown> }> };
    expect(q.type).toBe('Bladed Shoes');
    expect(q.filters['type_filters']!.filters).toEqual({ category: { option: 'armour.boots' }, rarity: { option: 'magic' }, ilvl: { min: 82 } });
    expect(q.filters['misc_filters']!.filters).toEqual({ corrupted: { option: 'false' }, mirrored: { option: 'false' }, sanctified: { option: 'false' } });
    const all = q.stats.filter((g) => (g as { type?: string }).type !== 'not').flatMap((g) => g.filters);
    // A Magic item: one prefix (movement speed) and one suffix, which must be empty. Nothing is asked about empty prefixes:
    // a full side has no such stat on the trade site, and "at least 0" found nothing there (2026-12-30).
    expect(all.some((f) => f.id === 'pseudo.pseudo_number_of_empty_prefix_mods')).toBe(false);
    expect(all).toContainEqual({ id: 'pseudo.pseudo_number_of_empty_suffix_mods', value: { min: 1 }, disabled: false });
    // Movement speed at tier 2 or better, and nothing about fire resistance, which the item does not hold yet.
    const ms = data.mods.get('Boots_dex_int/MovementVelocity')!;
    const t2 = ms.tiers[ms.tiers.length - 2]!; // display 1 is the last in the engine's order
    const stats = all.filter((f) => /stat_/.test(f.id));
    expect(stats.some((f) => /^explicit\./.test(f.id))).toBe(true);
    expect(stats.every((f) => f.value?.min === t2.ranges[0]![0])).toBe(true);
  });

  // "+20% to Maximum Quality" comes fractured on every item (comesFractured.ts). The search asked for it unfractured, which no
  // item has, and the card said to skip any with a fractured mod (a scan of the cards, 2026-12-29).
  it('finds a mod that comes fractured, and lets no other be', async () => {
    const trade = await loadGearTrade();
    const asked = [{ modId: 'Rings/PerfectEssence_LocalMaximumQuality', tierDisplay: 1 }, { modId: 'Rings/IncreasedLife', tierDisplay: 5 }];
    const mods: PolicyMod[] = asked.map((t) => ({ text: data.mods.get(t.modId)!.text!, type: 'prefix', tier: t.tierDisplay }));
    const o = { ...offer!, rarity: 'rare' as const, mods };
    expect([...alwaysLocked(data, o, asked)]).toEqual([mods[0]]);
    const ids = buySearch(trade, data, 'Rings', o, asked, { prefixes: 3, suffixes: 3 }, 82, 'Ruby Ring')!.search.stats.flatMap((s) => s.ids);
    expect(ids).toContain('explicit.stat_2039822488'); // finds it fractured too (tradeLink.ts)
    // That one may be fractured, and no other.
    expect(buySearch(trade, data, 'Rings', o, asked, { prefixes: 3, suffixes: 3 }, 82, 'Ruby Ring')!.search.without).toContainEqual({ id: FRACTURED_COUNT, value: { min: 2 } });
    expect(ids).toHaveLength(2);
  });

  // Only a Bloodvial makes a Bloodforged mod, and it lands fractured: the card said to skip any with a fractured mod, and the
  // search left out every item with one, so it could find none (a scan of the cards, 2026-12-30).
  it('finds a Bloodforged mod, which is always fractured, and lets no other be', async () => {
    const trade = await loadGearTrade();
    const asked = [{ modId: 'Boots/Blood_BootsImmuneToFreeze1', tierDisplay: 1 }];
    const mods: PolicyMod[] = [{ text: data.mods.get(asked[0]!.modId)!.text!, type: 'suffix', tier: 1 }];
    const o = { ...offer!, rarity: 'rare' as const, mods, others: { prefixes: [0, 0], suffixes: [1, 2] } as const };
    expect([...alwaysLocked(data, o, asked)]).toEqual(mods);
    const { without } = buySearch(trade, data, 'Boots_int', o, asked, { prefixes: 3, suffixes: 3 }, 82, 'Sekhema Sandals')!.search;
    expect(without).toContainEqual({ id: FRACTURED_COUNT, value: { min: 2 } });
    expect(without).not.toContain(FRACTURED_COUNT);
  });

  it('asks how many other mods, not which, never a fractured one, and leaves out a low tier of a mod still to come', async () => {
    const trade = await loadGearTrade();
    const o = { ...offer!, rarity: 'rare' as const, others: { prefixes: [0, 2], suffixes: [1, 1] } as const };
    const got = buySearch(trade, data, 'Boots_dex_int', o, targets, { prefixes: 3, suffixes: 3 }, 82, 'Bladed Shoes', targets)!;
    const q = tradeQuery(got.search).query as { stats: { type: string; filters: { id: string; value?: unknown }[] }[] };
    const all = q.stats.filter((g) => g.type !== 'not').flatMap((g) => g.filters);
    expect(all.some((f) => f.id === 'pseudo.pseudo_number_of_empty_prefix_mods')).toBe(false);
    expect(all).toContainEqual({ id: 'pseudo.pseudo_number_of_empty_suffix_mods', value: { min: 2, max: 2 }, disabled: false });
    expect(all.some((f) => f.id.startsWith('fractured.'))).toBe(false);
    const not = q.stats.find((g) => g.type === 'not')!.filters;
    expect(not).toContainEqual({ id: FRACTURED_COUNT, disabled: false });
    const fire = not.filter((f) => !f.id.startsWith('pseudo.'));
    expect(fire.length).toBeGreaterThan(0);
    expect(fire.every((f) => f.id.startsWith('explicit.') && f.value === undefined)).toBe(true);
    // An item that holds no other mod can hold no low one either.
    expect(buySearch(trade, data, 'Boots_dex_int', offer!, targets, { prefixes: 3, suffixes: 3 }, 82, 'Bladed Shoes', targets)!.search.without!.slice(0, 4)).toEqual([FRACTURED_COUNT, CRAFTED_COUNT, ...DESECRATED_COUNTS]);
    expect(buySearch(trade, data, 'Boots_dex_int', offer!, targets, { prefixes: 3, suffixes: 3 }, 82, 'Bladed Shoes', targets)!.search.without).not.toContain('explicit.stat_3372524247'); // fire
  });

  it('counts the slots of a listing without the plan’s Serle’s Triumph, which nobody socketed for you (2026-12-30)', async () => {
    const trade = await loadGearTrade();
    const caps = { prefixes: 3, suffixes: 4 };
    const rune = { cost: 500, suffixes: [3] };
    const slots = (o: BuyOffer) => buySearch(trade, data, 'Boots_dex_int', o, [{ modId: 'Boots_dex_int/FireResistance', tierDisplay: 2 }], listedCaps(o, caps, rune), 82)!.search;
    // Fire Resistance and one other suffix fill two of a listing's three: exactly one is empty.
    const o = { ...offer!, rarity: 'rare' as const, mods: [FIRE], others: { prefixes: [0, 3], suffixes: [1, 1] } as const };
    expect(slots(o).require).toEqual([{ id: 'pseudo.pseudo_number_of_empty_suffix_mods', value: { min: 1, max: 1 }, disabled: false }]);
    // One made with the rune has the fourth.
    const full = { ...o, others: { prefixes: [0, 3], suffixes: [3, 3] } as const, runeIn: true as const };
    expect(slots(full).without).toContainEqual({ id: 'pseudo.pseudo_number_of_empty_suffix_mods', value: { min: 1 } });
    expect(listedCaps(o, caps, undefined)).toBe(caps);
  });

  it('asks for a range of other mods that may fill the side by turning away emptier items', async () => {
    const trade = await loadGearTrade();
    const o = { ...offer!, rarity: 'rare' as const, others: { prefixes: [1, 2], suffixes: [0, 0] } as const };
    const { require, without } = buySearch(trade, data, 'Boots_dex_int', o, targets, { prefixes: 3, suffixes: 3 }, 82)!.search;
    // One prefix empty at most, none included: "at most 1" would miss the full ones.
    expect(require!.some((r) => r.id.includes('empty_prefix'))).toBe(false);
    expect(without).toContainEqual({ id: 'pseudo.pseudo_number_of_empty_prefix_mods', value: { min: 2 } });
  });

  it('asks for a Perfect Essence’s mod as the rolled mod it prints like, which the craft asked for', async () => {
    // The craft asks the rolled "+# to Level of all Spell Skills" at tier 1 (+2); the plan may land the Perfect
    // Essence's "+2 to Level of all Spell Skills" instead (essenceTwins.ts). A listing shows either as the same stat.
    const trade = await loadGearTrade();
    const asked = [{ modId: 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon', tierDisplay: 1 }];
    const rolled = data.mods.get('Wands/GlobalIncreaseSpellSkillGemLevelWeapon')!;
    const rolledText = rolled.text!;
    const essenceText = data.mods.get('Wands/PerfectEssence_IncreaseSocketedGemLevel')!.text!;
    const floor = rolled.tiers[rolled.tiers.length - 1]!.ranges[0]![0];
    const statsOf = (mods: PolicyMod[]) => {
      const got = buySearch(trade, data, 'Wands', { ...offer!, rarity: 'rare', mods }, asked, { prefixes: 3, suffixes: 3 }, 82)!;
      const q = tradeQuery(got.search).query as { stats: { filters: { id: string; value?: { min?: number } }[] }[] };
      return { loose: got.loose, stats: q.stats.flatMap((g) => g.filters).filter((f) => /stat_/.test(f.id)) };
    };
    const wanted = statsOf([{ text: rolledText, type: 'prefix', tier: 1 }]);
    expect(wanted.stats.length).toBeGreaterThan(0);
    // The state names the Perfect Essence's own words, or both when it can't tell which landed.
    for (const text of [essenceText, `${rolledText} or ${essenceText}`]) {
      const got = statsOf([{ text, type: 'prefix', tier: 1, essence: true }]);
      expect(got.loose).toBe(false);
      expect(got.stats).toEqual(wanted.stats);
      expect(got.stats.every((f) => f.value?.min === floor)).toBe(true);
    }
    // Two different mods named as one ("fire or cold"): a search for either alone would miss the other, so it stays loose.
    const either = buySearch(trade, data, 'Boots_dex_int', { ...offer!, rarity: 'rare', mods: [{ text: '+#% to Fire Resistance or +#% to Cold Resistance', type: 'suffix', tier: 2 }] },
      [{ modId: 'Boots_dex_int/FireResistance', tierDisplay: 2 }, { modId: 'Boots_dex_int/ColdResistance', tierDisplay: 2 }], { prefixes: 3, suffixes: 3 }, 82)!;
    expect(either.loose).toBe(true);
  });

  it('leaves a Rare its base’s limits for empty slots', async () => {
    const trade = await loadGearTrade();
    const rare = { ...offer!, rarity: 'rare' as const, mods: [MS, FIRE] };
    const all = tradeQuery(buySearch(trade, data, 'Boots_dex_int', rare, targets, { prefixes: 3, suffixes: 3 }, 82)!.search).query as { stats: { filters: { id: string; value?: unknown }[] }[] };
    const f = all.stats.flatMap((g) => g.filters);
    expect(f).toContainEqual({ id: 'pseudo.pseudo_number_of_empty_prefix_mods', value: { min: 2 }, disabled: false });
    expect(f).toContainEqual({ id: 'pseudo.pseudo_number_of_empty_suffix_mods', value: { min: 2 }, disabled: false });
  });
});
