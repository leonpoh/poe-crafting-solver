import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadGearTrade } from '../lib/gearTrade.ts';
import type { SolveResult } from '../lib/solve.ts';
import type { StageSpec } from './stageSpec.ts';
import { stepZeroCost } from './fractureFirst.ts';
import { baseSearch } from './boughtBases.ts';
import { boughtWayPlan, boughtZero, cheapestZeroWay, fractureSearch, wayCost, worthUnder } from './stepZeroWays.ts';

const P = { fracturing: 1000, annul: 100, augment: 1, regal: 2, exalt: 1 };
const node = (o: object) => ({ present: [{ text: '# x', type: 'suffix', tier: 1 }], blocked: [], junkPrefixes: 2, junkSuffixes: 1, rarity: 'rare', visitRate: 1, ...o });
const result = (nodes: object[], expectedCost: number) => ({ kind: 'lab', markov: { applicable: true, feasible: true, bound: 'exact', expectedCost, nodes, edges: [], replay: {} } }) as unknown as SolveResult;

describe('step 0, three ways', () => {
  it('prices a bought base as step 0 prices an item that already holds the mod and three others', () => {
    const own = stepZeroCost(result([node({ isStart: true, isGoal: true })], 0).markov, 50, P, { prefixes: 3, suffixes: 3 })!;
    expect(boughtZero(50, P)).toEqual(own);
    expect(boughtZero(50, P).cost).toBe(4 * 1050 + 300);
    expect(wayCost('locked', 50, P)).toBe(350);
  });

  it('says the most a base is worth: at that price the way costs what rolling does', () => {
    for (const way of ['buy', 'locked'] as const) expect(wayCost(way, worthUnder(way, 9000, P), P)).toBeCloseTo(9000, 9);
  });

  it('picks the cheapest, and rolling it on a tie or with no price', () => {
    expect(cheapestZeroWay({ roll: 5, buy: undefined, locked: undefined })).toBe('roll');
    expect(cheapestZeroWay({ roll: 5, buy: 5, locked: 6 })).toBe('roll');
    expect(cheapestZeroWay({ roll: 5, buy: 4, locked: 3 })).toBe('locked');
    expect(cheapestZeroWay({ roll: 5, buy: 0, locked: 3 })).toBe('buy');
  });

  it('searches a Rare with the mod unfractured and at most four mods', async () => {
    const trade = await loadGearTrade();
    const data = loadShippedPatch('data/patches/0.5.0');
    const find = (limits: { prefixes: number; suffixes: number }) =>
      fractureSearch(trade, data, 'TwoHand_Swords', { modId: 'TwoHand_Swords/GlobalIncreaseMeleeSkillGemLevelWeapon', tierDisplay: 1 }, 82, limits)!.search;
    const s = find({ prefixes: 3, suffixes: 3 });
    expect([s.rarity, s.minItemLevel, s.craftable]).toEqual(['rare', 82, true]);
    expect(s.require).toEqual([
      { id: 'pseudo.pseudo_number_of_empty_prefix_mods', value: { min: 1 }, disabled: false },
      { id: 'pseudo.pseudo_number_of_empty_suffix_mods', value: { min: 1 }, disabled: false }]);
    expect(s.stats.flatMap((x) => x.ids).every((id) => id.startsWith('explicit.'))).toBe(true);
    // A jewel holds four at most already.
    expect(find({ prefixes: 2, suffixes: 2 }).require).toBeUndefined();
  });

  // The dagger search tried on the trade site (2026-12-30): 1 of its 10 cheapest listings could be used. Seven had another mod
  // fractured, and the cheapest read "161% increased Physical Damage" from a tier 3 and the hybrid's tier 5.
  it('leaves out a base with a fractured mod, and one whose number is two mods added up', async () => {
    const trade = await loadGearTrade();
    const data = loadShippedPatch('data/patches/0.5.0');
    const want = { modId: 'Daggers/LocalPhysicalDamagePercent', tierDisplay: 2 };
    const accuracy = 'stat_803737631';
    const buy = fractureSearch(trade, data, 'Daggers', want, 82, { prefixes: 3, suffixes: 3 }, 'Ornate Knife')!.search;
    expect(buy.without).toContain('pseudo.pseudo_number_of_fractured_mods');
    expect(buy.without).toContain(`explicit.${accuracy}`);
    expect(buy.without!.some((w) => typeof w === 'string' && w.startsWith('fractured.'))).toBe(false);
    const locked = baseSearch(trade, data, 'Daggers', want, 'fractured', 82, 'Ornate Knife')!.search;
    expect(locked.without).toContain(`fractured.${accuracy}`);
    // The hybrid wanted for itself keeps its accuracy line.
    const hybrid = fractureSearch(trade, data, 'Daggers', { modId: 'Daggers/LocalIncreasedPhysicalDamagePercentAndAccuracyRating', tierDisplay: 2 }, 82, { prefixes: 3, suffixes: 3 })!.search;
    expect(hybrid.without).not.toContain(`explicit.${accuracy}`);
  });

  const want = { modId: 'm', tierDisplay: 1 };
  const zero = { cost: 9000, perAttempt: 2000, success: 0.25, annuls: 3, roll: 900, fill: { rarity: 'rare' as const, mods: 1, orbs: ['exalt'] }, text: 'X', side: 'suffix' as const };
  const locked = { item: { baseId: 'b', level: 82, rarity: 'rare', prefixes: [], suffixes: [{ ...want, fractured: true }] } };
  const spec = (s: object): StageSpec => ({ title: { k: 't' }, ...s }) as unknown as StageSpec;
  const stages = [
    { spec: spec({ zero, req: { kind: 'lab', from: { baseId: 'b', level: 82 }, targets: [want] } }), result: result([node({ isStart: true, present: [] }), node({ isGoal: true })], 8900) },
    { spec: spec({ redo: 'step0', note: [{ k: 'n1' }, { k: 'n2' }], req: { kind: 'lab', from: locked, targets: [want], rebuyable: true, baseCost: 9000 } }), result: result([node({})], 500) },
    { spec: spec({ note: [{ k: 'n3' }], req: { kind: 'item', item: locked.item, targets: [want] } }), result: result([node({})], 700) },
  ];

  it('swaps step 0 for a bought base and keeps the later steps, said as at most where they start over', () => {
    const plan = boughtWayPlan(stages, 'buy', 50, P, { prefixes: 3, suffixes: 3 })!;
    expect(plan.first).toBe(50);
    expect(plan.first + plan.stages[0]!.result.markov.expectedCost).toBe(4500);
    expect(plan.stages[0]!.result.markov.nodes).toHaveLength(1);
    expect(plan.stages[0]!.result.markov.replay).toBeUndefined();
    expect(plan.stages[0]!.spec).toMatchObject({ redo: 'bought', bought: true, zero: { success: 0.25, text: 'X' } });
    expect(plan.stages.map((s) => s.spec.atMost)).toEqual([undefined, true, undefined]);
    expect(plan.stages.slice(1).map((s) => s.result)).toEqual(stages.slice(1).map((s) => s.result));
    // The plan as solved is untouched.
    expect(stages[0]!.result.markov.nodes).toHaveLength(2);
  });

  // An amulet of five prefixes and one suffix (Penumbra Amulet) was drawn with two suffixes (2026-12-31).
  it('draws the bought base with no more mods a side than it holds', () => {
    const sides = (prefixes: number, suffixes: number): number[] => { const n = boughtWayPlan(stages, 'buy', 50, P, { prefixes, suffixes })!.stages[0]!.result.markov.nodes[0]!; return [n.junkPrefixes, n.junkSuffixes]; };
    expect(sides(3, 3)).toEqual([2, 1]);
    expect(sides(4, 2)).toEqual([2, 1]);
    // The mod to lock is the one suffix.
    expect(sides(5, 1)).toEqual([3, 0]);
    expect(sides(1, 5)).toEqual([1, 2]);
  });

  it('drops step 0 for a base already fractured, whose start over buys another', () => {
    const plan = boughtWayPlan(stages, 'locked', 50, P, { prefixes: 3, suffixes: 3 })!;
    expect(plan.first).toBe(350);
    expect(plan.stages).toHaveLength(2);
    expect(plan.stages[0]!.spec.redo).toBe('bought');
    expect(plan.stages[0]!.spec.note!.map((n) => n.k)).toEqual(['stage.boughtFractured', 'n2', 'zw.again']);
    expect(boughtWayPlan(stages.slice(1), 'locked', 50, P, { prefixes: 3, suffixes: 3 })).toBeNull();
  });
});

describe('the runes each bought base needs (2026-12-30)', () => {
  const orbs = { fracturing: 100, annul: 10, augment: 1, regal: 1, exalt: 1 };
  it('counts one a base, and lowers what a base is worth by as much', () => {
    expect(wayCost('buy', 50, orbs, 40) - wayCost('buy', 50, orbs)).toBe(4 * 40);
    expect(wayCost('locked', 50, orbs, 40) - wayCost('locked', 50, orbs)).toBe(40);
    for (const w of ['buy', 'locked'] as const) expect(wayCost(w, worthUnder(w, 5000, orbs, 40), orbs, 40)).toBeCloseTo(5000, 6);
  });
});
