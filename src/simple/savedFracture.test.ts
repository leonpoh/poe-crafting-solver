import { describe, it, expect } from 'vitest';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import { readZero, savedFracture, savedRestart, stepTwoBeforeGroups, stepZeroOnly } from './savedFracture.ts';
import { readPlan, type SharedStage } from './sharePlan.ts';

// A saved plan's fracture-first way read back (savedFracture.ts), in the shape the page saves it (SimpleApp `copyLink`).
const at = (expectedCost: number): SolveResult => ({ markov: { applicable: true, feasible: true, expectedCost, bound: 'exact', nodes: [], edges: [] } } as unknown as SolveResult);
const mod = { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 };
const lockOnly = { baseId: 'Wands', level: 82, rarity: 'rare' as const, prefixes: [{ ...mod, fractured: true }], suffixes: [] };
const withSide = { ...lockOnly, suffixes: [{ modId: 'Wands/IncreasedCastSpeed', tierDisplay: 1 }] };
const roll: SolveRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [mod], baseCost: 10 };
const zero = { cost: 400, perAttempt: 100, success: 0.25, annuls: 3, roll: 50, fill: { rarity: 'rare' as const, mods: 1, orbs: ['exalt', 'exalt', 'exalt'] } };
const step1: SolveRequest = { kind: 'lab', from: { item: lockOnly }, targets: [], rebuyable: true, baseCost: 400 };
const step2: SolveRequest = { kind: 'item', item: withSide, targets: [] };
const split: SharedStage[] = [{ req: { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [] }, result: at(1) }, { req: step2, result: at(1) }];

describe('savedFracture: a saved plan\'s fracture-first way', () => {
  it('reads the lock, the roll, step 0\'s answer and its pricing back', () => {
    const f = savedFracture([...split, { req: roll, result: at(390), zero }, { req: step1, result: at(20) }, { req: step2, result: at(10) }]);
    expect(f).toEqual({ lock: mod, roll, step0: at(390), cost: 400, zero });
  });
  it('a plan saved without the pricing, or with one that is not step 1\'s price: the way, no pricing', () => {
    expect(savedFracture([{ req: roll, result: at(390) }, { req: step1, result: at(20) }])?.zero).toBeNull();
    expect(savedFracture([{ req: roll, result: at(390), zero: { ...zero, cost: 401 } }, { req: step1, result: at(20) }])?.zero).toBeNull();
  });
  it('no way: a plan without fracture first, or a step 1 with no roll of its mod before it', () => {
    expect(savedFracture(split)).toBeNull();
    expect(savedFracture([{ req: step2, result: at(1) }, { req: step1, result: at(20) }])).toBeNull();
    expect(savedFracture([{ req: { ...roll, targets: [{ ...mod, tierDisplay: 2 }] }, result: at(1) }, { req: step1, result: at(20) }])).toBeNull();
  });
  it('a saved plan anyone could have sent, with steps that are not solve requests: no way, and never a throw', () => {
    // The server keeps any plan whose steps name a kind (POST /api/share), and `readPlan` checks no more. A
    // malformed step threw here, mid-way through opening the link, and the page stayed on "choosing" for good.
    const bad: unknown[] = [
      { kind: 'lab', rebuyable: true },
      { kind: 'lab', rebuyable: true, from: 'x' },
      { kind: 'lab', rebuyable: true, from: null },
      { kind: 'lab', rebuyable: true, from: { item: null } },
      { kind: 'lab', rebuyable: true, from: { item: {} } },
      { kind: 'lab', rebuyable: true, from: { item: { prefixes: [null], suffixes: [] } } },
      { kind: 'lab', rebuyable: true, from: { item: { prefixes: 'ab', suffixes: 'cd' } } },
    ];
    for (const req of bad) {
      const plan = readPlan({ v: 1, craft: 'x', rates: {}, stages: [{ req: roll, result: at(390) }, { req, result: at(20) }] });
      expect(plan).not.toBeNull();
      expect(() => savedFracture(plan!.stages)).not.toThrow();
      expect(savedFracture(plan!.stages)).toBeNull();
    }
    // A step 1 that reads as one, after a step 0 that is no roll: no targets, or no white base.
    for (const req0 of [{ kind: 'lab', from: { baseId: 'Wands', level: 82 } }, { kind: 'lab' }, { kind: 'item' }, { kind: 'lab', from: 7, targets: [mod] }, { kind: 'lab', from: { baseId: 'Wands' }, targets: [null] }]) {
      const plan = readPlan({ v: 1, craft: 'x', rates: {}, stages: [{ req: req0, result: at(390) }, { req: step1, result: at(20) }] });
      expect(() => savedFracture(plan!.stages)).not.toThrow();
      expect(savedFracture(plan!.stages)).toBeNull();
    }
  });
  it('a saved plan keeps a step 0 pricing that reads as one, and drops one that does not', () => {
    const plan = (z: unknown) => readPlan({ v: 1, craft: 'x', rates: {}, stages: [{ req: roll, result: at(390), zero: z }] });
    expect(plan(stepZeroOnly({ ...zero, text: 'x', side: 'prefix' } as typeof zero))?.stages[0]?.zero).toEqual(zero);
    // With the orbs a try takes on average (kept since 2026-12-29), and never a count that is none.
    expect(plan(stepZeroOnly({ ...zero, fills: { exalt: 1.4 } }))?.stages[0]?.zero).toEqual({ ...zero, fills: { exalt: 1.4 } });
    for (const fills of [{ exalt: -1 }, { exalt: 'x' }, { chaos: 1 }, { exalt: 1e9 }, 'exalt', null]) expect(plan({ ...zero, fills })?.stages[0]?.zero).toBeUndefined();
    expect(plan({ ...zero, success: 2 })?.stages[0]?.zero).toBeUndefined();
    expect(plan({ ...zero, fill: { ...zero.fill, orbs: ['chaos'] } })?.stages[0]?.zero).toBeUndefined();
    expect(readZero(null)).toBeNull();
  });
});

describe('savedRestart: a shared plan asks the step 2 able to start over it saved', () => {
  it('matches the same step at another start-over price; nothing else', () => {
    const saved: SolveRequest = { kind: 'lab', from: { item: withSide }, targets: [], rebuyable: true, baseCost: 900 };
    const stages: SharedStage[] = [...split, { req: saved, result: at(5) }];
    expect(savedRestart(stages, { ...saved, baseCost: 950 })).toBe(saved);
    expect(savedRestart(stages, { ...saved, baseCost: 950, perBase: { key: 'catalyst:flesh', n: 12 } })).toBe(saved);
    expect(savedRestart(stages, { ...saved, targets: [mod] })).toBeUndefined();
    expect(savedRestart(stages, step2)).toBeUndefined();
  });
});

describe('stepTwoBeforeGroups: fracture first\'s step 2 as asked before 2026-12-24', () => {
  const cold = { modId: 'Wands/ColdDamage', tierDisplay: 2 };
  const asked: SolveRequest = { ...step2, item: { ...withSide, suffixes: [...withSide.suffixes, cold] },
    targets: [mod, withSide.suffixes[0]!, { ...cold, slot: 1 }, { modId: 'Wands/FireDamage', tierDisplay: 2, slot: 1 }] };
  it('leaves the group\'s mod off the item, and keeps the lone ones and the lock', () => {
    expect(stepTwoBeforeGroups(asked)).toEqual({ ...asked, item: withSide });
  });
  it('null for a step without a group\'s mod, without a lock, or that is not a held item\'s', () => {
    expect(stepTwoBeforeGroups({ ...asked, item: withSide })).toBeNull();
    expect(stepTwoBeforeGroups({ ...asked, item: { ...asked.item, prefixes: [mod] } })).toBeNull();
    expect(stepTwoBeforeGroups(step1)).toBeNull();
  });
});
