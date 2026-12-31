import { describe, it, expect } from 'vitest';
import { whiteItem } from '../../../engine/src/index.ts';
import { loadShippedPatch } from '../../../engine/src/loadPatch.ts';
import type { ItemState, PlacedMod } from '../../../engine/src/types.ts';
import type { Prices } from '../cost.ts';
import { loadFrozenPrices } from '../frozenPrices.ts';
import { markovFromItem, type MarkovOptions } from '../markovFromItem.ts';
import { isAccepting } from '../markovState.ts';
import type { TierTarget } from '../optimize.ts';
import { GameEmulator } from './gameEmulator.ts';

// TWO PLANS THAT CRAFTED MORE THAN THEY HAD TO (2026-12-29), each played out in the game emulator, its finished items
// read here by hand, never by the solver's own rule for a finished item:
//  1. an item holding everything asked for was not finished while a low roll of the same modifier sat beside the
//     essence's copy (or beside the wanted resistance, a low roll of one a Flux would turn into it);
//  2. a liquid emotion was not offered on a jewel whose side for it was full, though nothing on the other side could go.

const data = loadShippedPatch('data/patches/0.5.0');
const frozen = loadFrozenPrices();
const with_ = (currency: Record<string, number>): Prices => ({ ...frozen, currency: { ...frozen.currency, ...currency } });
const len = (id: string): number => data.mods.get(id)!.tiers.length;
/** A target at its display tier `n` or better (1 = best), in slot `slot` when it shares one. */
const want = (id: string, n: number, slot?: number): TierTarget => ({ modId: id, minTierIndex: Math.max(0, len(id) - n), ...(slot === undefined ? {} : { slot }) });
const put = (id: string, n: number, more: Partial<PlacedMod> = {}): PlacedMod => ({ modId: id, tierName: data.mods.get(id)!.tiers[len(id) - n]!.name, ...more });
const rare = (baseId: string, prefixes: PlacedMod[], suffixes: PlacedMod[]): ItemState => ({ base: data.bases.get(baseId)!, level: 82, rarity: 'rare', prefixes, suffixes });

interface Craft {
  readonly name: string; readonly start: ItemState; readonly targets: readonly TierTarget[]; readonly prices: Prices;
  readonly opts: MarkovOptions; readonly spare: { readonly prefixes: number; readonly suffixes: number };
  /** The resistances a Flux turns into the one asked for. */
  readonly flux?: { readonly wanted: string; readonly from: readonly string[] };
  readonly runs: number;
}

/** The craft solved and played: its cost, what the play-outs spent on average, and every item they finished on. */
function play(c: Craft) {
  const emu = new GameEmulator(data);
  const ends: ItemState[] = [];
  const moves = new Set<string>();
  const r = markovFromItem(data, c.prices, c.start, c.targets, {
    ...c.opts, spare: c.spare, whittling: false, catalysts: false,
    replay: { runs: c.runs, seed: 11, emulator: emu.emulate, onStart: () => { ends.length = 0; }, onMove: (_f, a, _t, goal, item) => { moves.add(JSON.stringify(a)); if (goal) ends.push(item); } },
  });
  const rp = r.replay!;
  if (!rp.ok) throw new Error(rp.reason);
  return { r, ends, moves, mean: rp.meanCost, z: (rp.meanCost - r.expectedCost) / rp.stdErr };
}

/** Wanted and unwanted, counted off the item itself. */
function read(c: Craft, item: ItemState) {
  const all = [...item.prefixes, ...item.suffixes];
  const good = (t: TierTarget): boolean => all.some((p) => p.modId === t.modId && data.mods.get(t.modId)!.tiers.findIndex((x) => x.name === p.tierName) >= (t.minTierIndex ?? 0));
  const slots = [...new Set(c.targets.map((t, i) => t.slot ?? `alone ${i}`))].map((s) => c.targets.filter((t, i) => (t.slot ?? `alone ${i}`) === s));
  const used = new Set<string>();
  const sure = slots.every((ts) => { const hit = ts.find(good); if (hit) used.add(hit.modId); return hit !== undefined || ts.some((t) => t.modId === c.flux?.wanted); });
  const minOf = (id: string): number | undefined => (c.flux?.from.includes(id) ? c.targets.find((t) => t.modId === c.flux!.wanted) : c.targets.find((t) => t.modId === id))?.minTierIndex;
  const low = all.filter((p) => data.mods.get(p.modId)!.tiers.findIndex((x) => x.name === p.tierName) < (minOf(p.modId) ?? 0));
  let fluxOk = true;
  if (c.flux && !used.has(c.flux.wanted)) {
    // The Flux picks one of these at random: every one of them has to be good enough, and none a low wanted one.
    const min = c.targets.find((t) => t.modId === c.flux!.wanted)!.minTierIndex!;
    const picks = all.filter((p) => c.flux!.from.includes(p.modId));
    fluxOk = picks.length > 0 && picks.every((p) => data.mods.get(p.modId)!.tiers.findIndex((x) => x.name === p.tierName) >= min) && !all.some((p) => p.modId === c.flux!.wanted);
    if (picks[0]) used.add(picks[0].modId);
  }
  const extra = (side: readonly PlacedMod[]): number => side.filter((p) => !used.has(p.modId)).length;
  return { wanted: sure && fluxOk, low: low.length, extraP: extra(item.prefixes), extraS: extra(item.suffixes) };
}

const LOW: Craft[] = [
  {
    name: 'ring: Fire Resistance rolled or from an essence', start: whiteItem(data.bases.get('Rings')!, 82), runs: 20_000,
    targets: [want('Rings/FireResistance', 3, 1), want('Rings/Essence_FireResistance', 1, 1)], prices: frozen,
    opts: { restartCost: 660 }, spare: { prefixes: 3, suffixes: 2 },
  },
  {
    name: 'boots: Movement Speed, and Fire Resistance rolled or from an essence', start: whiteItem(data.bases.get('Boots_dex')!, 82), runs: 6_000,
    targets: [want('Boots_dex/MovementVelocity', 4), want('Boots_dex/FireResistance', 3, 1), want('Boots_dex/Essence_FireResistance', 1, 1)], prices: frozen,
    opts: { restartCost: 20 }, spare: { prefixes: 2, suffixes: 2 },
  },
  {
    name: 'boots holding Life: Cold Resistance, a Flux priced', start: rare('Boots_dex', [put('Boots_dex/IncreasedLife', 3)], []), runs: 6_000,
    targets: [want('Boots_dex/IncreasedLife', 3), want('Boots_dex/ColdResistance', 4)], prices: with_({ 'flux:cold': 20 }),
    opts: {}, spare: { prefixes: 2, suffixes: 2 }, flux: { wanted: 'Boots_dex/ColdResistance', from: ['Boots_dex/FireResistance', 'Boots_dex/LightningResistance'] },
  },
];
const JEWELS: Craft[] = [
  {
    name: 'Ruby: Attack Damage', start: whiteItem(data.bases.get('Jewels_ruby')!, 82), runs: 20_000,
    targets: [want('Jewels/JewelAttackDamage', 1)], prices: with_({ 'emotion:Liquid Paranoia': 3 }), opts: { restartCost: 660 }, spare: { prefixes: 1, suffixes: 2 },
  },
  {
    name: 'Ruby holding two prefixes: Attack Damage', start: rare('Jewels_ruby', [put('Jewels/JewelMaximumRage', 1), put('Jewels/JewelLifeCost', 1)], []), runs: 20_000,
    targets: [want('Jewels/JewelAttackDamage', 1), want('Jewels/JewelMaximumRage', 1)], prices: with_({ 'emotion:Liquid Paranoia': 3 }), opts: {}, spare: { prefixes: 0, suffixes: 2 },
  },
];

describe('a low roll beside the modifier that fills its slot', () => {
  it('takes a free slot of its side, and refuses the item where there is none or the slot is not filled', () => {
    // Positions: 0 the rolled resistance, 1 its essence's copy, both suffixes of one slot.
    const side = { prefix: [], suffix: [0, 1] };
    const none = { prefix: 0, suffix: 0 };
    const at = (present: number, blocked: number, js: number, spare: number): boolean =>
      isAccepting({ present, blocked, jp: 0, js, flagged: 0, rarity: 'rare' }, [0b11], { prefixes: 3, suffixes: spare }, none, undefined, side);
    expect(at(0b10, 0b01, 0, 1)).toBe(true);
    expect(at(0b10, 0b01, 0, 0)).toBe(false);
    expect(at(0b10, 0b01, 1, 1)).toBe(false);
    expect(at(0b10, 0b01, 1, 2)).toBe(true);
    expect(at(0, 0b01, 0, 2)).toBe(false);
  });

  it('finishes there: such an item costs nothing more, unless unwanted modifiers must stay off', () => {
    const c = LOW[0]!;
    const held = rare('Rings', [], [put('Rings/FireResistance', 8), put('Rings/Essence_FireResistance', 1)]);
    expect(markovFromItem(data, frozen, held, c.targets, { spare: { prefixes: 3, suffixes: 1 } }).expectedCost).toBe(0);
    expect(markovFromItem(data, frozen, held, c.targets, { spare: { prefixes: 3, suffixes: 0 }, whittling: false }).expectedCost).toBeGreaterThan(0);
  });

  it('never ends on a Flux that could turn a low resistance, or on two of the wanted one', () => {
    const c = LOW[2]!;
    const boots = (...s: PlacedMod[]): number => markovFromItem(data, c.prices, rare('Boots_dex', [put('Boots_dex/IncreasedLife', 3)], s), c.targets, { spare: c.spare, whittling: false, catalysts: false }).expectedCost;
    const [cold, fire, lightning] = ['Cold', 'Fire', 'Lightning'].map((x) => `Boots_dex/${x}Resistance`) as [string, string, string];
    expect(boots(put(cold, 3), put(fire, 8))).toBe(0);
    expect(boots(put(fire, 3))).toBe(20);
    expect(boots(put(fire, 3), put(lightning, 8))).toBeGreaterThan(20);
    expect(boots(put(fire, 3), put(cold, 8))).toBeGreaterThan(20);
  }, 120_000);

  for (const c of LOW) {
    it(`plays out at its stated cost, on items that hold all that was asked: ${c.name}`, () => {
      const p = play(c);
      expect(p.r.bound).toBe('exact');
      expect(p.ends.length).toBe(c.runs);
      const seen = p.ends.map((e) => read(c, e));
      expect(seen.filter((x) => !x.wanted || x.extraP > c.spare.prefixes || x.extraS > c.spare.suffixes)).toEqual([]);
      // With a Flux some of them keep the low roll: the endings the plan never took before. An essence's own copy never
      // sits beside one (its family is taken), so the other two never do.
      if (c.flux) expect(seen.filter((x) => x.low > 0).length).toBeGreaterThan(0);
      else expect(seen.filter((x) => x.low > 0)).toEqual([]);
      expect(Math.abs(p.z), `stated ${p.r.expectedCost}, played ${p.mean}`).toBeLessThan(4);
    }, 300_000);
  }
});

describe('a swap whose own side is full', () => {
  const emotion = (item: ItemState) => {
    const r = markovFromItem(data, JEWELS[0]!.prices, item, [want('Jewels/JewelAttackDamage', 1)], { spare: { prefixes: 1, suffixes: 2 } });
    return r.nodes.find((n) => n.isStart)!.action;
  };
  const [rage, life] = [put('Jewels/JewelMaximumRage', 1), put('Jewels/JewelLifeCost', 1)];
  const suffix = data.bases.get('Jewels_ruby')!.pools.normal.suffixes[0]!;

  it('is offered to a jewel whatever its other side holds', () => {
    expect(emotion(rare('Jewels_ruby', [rage, life], []))).toMatchObject({ currency: 'perfect-essence', via: 'Liquid Paranoia' });
    expect(emotion(rare('Jewels_ruby', [rage, life], [put(suffix, 1, { fractured: true })]))).toMatchObject({ currency: 'perfect-essence', via: 'Liquid Paranoia' });
    // A full side makes its own room, though a suffix could go (tried in game with a Perfect Essence, 2026-12-31).
    expect(emotion(rare('Jewels_ruby', [rage, life], [put(suffix, 1)]))).toMatchObject({ currency: 'perfect-essence', via: 'Liquid Paranoia' });
  });

  it('is the same for a Perfect Essence', () => {
    const id = 'Rings/PerfectEssence_MaximumManaIncreasePercent';
    const prices: Prices = { ...with_({ [`essence:perfect:${id}`]: 0.01, perfect_essence: 0.01, annul: 50, chaos: 50 }), omens: {} };
    const full = [put('Rings/IncreasedLife', 8), put('Rings/IncreasedAccuracy', 5), put('Rings/ColdDamage', 5)];
    const solve = (suffixes: PlacedMod[]) => markovFromItem(data, prices, rare('Rings', full, suffixes), [want(id, 1)], { spare: { prefixes: 2, suffixes: 3 } });
    const first = (suffixes: PlacedMod[]) => solve(suffixes).nodes.find((n) => n.isStart)!.action;
    expect(first([])).toMatchObject({ currency: 'perfect-essence', target: id });
    expect(first([put('Rings/Strength', 5)])).toMatchObject({ currency: 'perfect-essence', target: id });
    // It lands for certain, so one essence finishes the item.
    expect(solve([put('Rings/Strength', 5)]).expectedCost).toBeCloseTo(0.01, 9);
  });

  it('takes the prefix the essence needs, never the suffix, and each prefix as often as the next', () => {
    const id = 'Rings/PerfectEssence_MaximumManaIncreasePercent';
    const prices: Prices = { ...with_({ [`essence:perfect:${id}`]: 0.01, perfect_essence: 0.01, annul: 50, chaos: 50 }), omens: {} };
    const item = rare('Rings', [put('Rings/IncreasedLife', 1), put('Rings/IncreasedAccuracy', 5), put('Rings/ColdDamage', 5)], [put('Rings/FireResistance', 1)]);
    const r = markovFromItem(data, prices, item, [want('Rings/IncreasedLife', 1), want('Rings/FireResistance', 1), want(id, 1)], { spare: { prefixes: 1, suffixes: 2 } });
    const start = r.nodes.find((n) => n.isStart)!;
    expect(start.action).toMatchObject({ currency: 'perfect-essence', target: id });
    const out = r.edges.filter((e) => e.from === start.key).map((e) => ({ p: e.prob, to: r.nodes.find((n) => n.key === e.to)! }));
    // Two of the three prefixes are unwanted: two times in three it is finished, and Fire Resistance never goes.
    expect(out.filter((o) => o.to.isGoal).reduce((a, o) => a + o.p, 0)).toBeCloseTo(2 / 3, 12);
    expect(out.reduce((a, o) => a + o.p, 0)).toBeCloseTo(1, 12);
    for (const o of out) if (!o.to.isGoal) expect(o.to.present.flat()).toContain('Rings/FireResistance');
  });

  for (const c of JEWELS) {
    it(`plays out at its stated cost: ${c.name}`, () => {
      const p = play(c);
      expect(p.r.bound).toBe('exact');
      expect([...p.moves].some((m) => m.includes('"via"'))).toBe(true);
      expect(p.ends.map((e) => read(c, e)).filter((x) => !x.wanted || x.extraP > c.spare.prefixes || x.extraS > c.spare.suffixes)).toEqual([]);
      expect(Math.abs(p.z), `stated ${p.r.expectedCost}, played ${p.mean}`).toBeLessThan(4);
    }, 300_000);
  }
});
