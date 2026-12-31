import { describe, expect, it } from 'vitest';
import type { EngineMarkovResult, EnginePolicyNode } from '../lib/engineTypes.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { endingsOf } from './carry.ts';
import { fillToFour, fractureRoll, fractureShape, stepZeroBuys, stepZeroCost, stepZeroFloor, stepZeroPrices, stepZeroSpread } from './fractureFirst.ts';

const P = { fracturing: 1000, annul: 100, augment: 2, regal: 4, exalt: 1 };

const node = (o: Partial<EnginePolicyNode>): EnginePolicyNode => ({
  key: 'k', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false, depth: 0,
  ...o,
}) as EnginePolicyNode;
const want = { text: 'mod', type: 'suffix' } as unknown as EnginePolicyNode['present'][number];
const result = (nodes: EnginePolicyNode[], expectedCost = 50): EngineMarkovResult =>
  ({ feasible: true, applicable: true, bound: 'exact', expectedCost, nodes }) as unknown as EngineMarkovResult;

describe('fracture first: step 0', () => {
  it('fills an item to four mods with the cheapest orbs for its rarity', () => {
    expect(fillToFour('magic', 1, P)).toEqual({ cost: 7, orbs: ['augment', 'regal', 'exalt'] });
    expect(fillToFour('magic', 2, P)).toEqual({ cost: 5, orbs: ['regal', 'exalt'] });
    expect(fillToFour('rare', 1, P)).toEqual({ cost: 3, orbs: ['exalt', 'exalt', 'exalt'] });
    expect(fillToFour('rare', 5, P)).toEqual({ cost: 0, orbs: [] });
  });

  it('prices an attempt per lock that lands, then annuls the rest', () => {
    // The roll ends on a Magic item holding just the mod: Augment, Regal, Exalt (7), the orb (1000), the
    // base (10) and the roll (50) per attempt; 1 in 4 attempts lock the mod; then 3 annuls.
    const z = stepZeroCost(result([node({ isStart: true }), node({ isGoal: true, rarity: 'magic', present: [want], visitRate: 1 })]), 10, P)!;
    expect(z.perAttempt).toBeCloseTo(1067, 9);
    expect(z.success).toBeCloseTo(0.25, 12);
    expect(z.annuls).toBeCloseTo(3, 12);
    expect(z.cost).toBeCloseTo(4 * 1067 + 300, 9);
    expect(z.fill.orbs).toEqual(['augment', 'regal', 'exalt']);
  });

  it('weighs each way the roll ends by how often it ends there', () => {
    // Half the runs end on a 1-mod Magic item (fill 7, success 1/4), half on a 5-mod Rare (fill 0, 1/5).
    const z = stepZeroCost(result([
      node({ isGoal: true, rarity: 'magic', present: [want], visitRate: 0.5 }),
      node({ key: 'b', isGoal: true, rarity: 'rare', present: [want], junkPrefixes: 2, junkSuffixes: 2, visitRate: 0.5 }),
    ]), 10, P)!;
    const success = 0.5 / 4 + 0.5 / 5;
    expect(z.success).toBeCloseTo(success, 12);
    expect(z.perAttempt).toBeCloseTo(10 + 50 + 3.5 + 1000, 9);
    const annuls = (0.5 / 4 * 3 + 0.5 / 5 * 4) / success;
    expect(z.cost).toBeCloseTo((10 + 50 + 3.5 + 1000) / success + annuls * 100, 9);
  });

  it('gives no price for a roll that did not solve exactly', () => {
    expect(stepZeroCost({ ...result([node({ isGoal: true, visitRate: 1 })]), bound: 'upper' }, 10, P)).toBeNull();
  });

  it('never costs less than its floor, so a cheaper plan is never beaten', () => {
    const z = stepZeroCost(result([node({ isGoal: true, rarity: 'rare', present: [want], visitRate: 1 })], 0), 0, P)!;
    expect(z.cost).toBeGreaterThanOrEqual(stepZeroFloor(P));
  });

  it('is unavailable when an orb it needs has no price', () => {
    expect(stepZeroPrices({ fracturing: 1, annul: 1, augment: 1, regal: 1 })).toBeNull();
    expect(stepZeroPrices({ fracturing: 1, annul: 1, augment: 1, regal: 1, exalt: 1 })).not.toBeNull();
  });
});

describe('fracture first: the orbs that fill what the roll really leaves (2026-12-29)', () => {
  const prices = loadFrozenPrices();
  const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices };
  const p = stepZeroPrices(prices.currency)!;
  const roll: SolveRequest = { kind: 'lab', from: { baseId: 'Belts', level: 82 }, targets: [{ modId: 'Belts/IncreasedLife', tierDisplay: 3 }], runes: [],
    baseCost: 1, spare: { prefixes: 1, suffixes: 2 }, excluded: ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'],
    effort: { maxMillis: 60_000, maxNodes: 200, maxSweeps: 1_000_000, solver: 'policy', fractureOrb: false } };
  const r = runSolve(eng, roll);
  const z = stepZeroCost(r.markov, 1, p)!;

  it('charges the Exalted Orbs each ending needs, not three every try', () => {
    const ends = endingsOf(r.markov.routes!);
    expect(ends.length).toBeGreaterThan(1);
    const orbs = ends.reduce((a, e) => a + e.prob * (4 - e.present.length - e.jp - e.js), 0);
    expect(orbs).toBeLessThan(2.5);
    expect(z.fills!.exalt).toBeCloseTo(orbs, 9);
    // At most three other mods, so the orb still locks it one time in four.
    expect(z.success).toBeCloseTo(0.25, 12);
    expect(z.cost).toBeCloseTo(4 * (1 + r.markov.expectedCost + orbs * p.exalt + p.fracturing) + 3 * p.annul, 6);
    expect(stepZeroBuys(z, []).find((x) => x.name === 'Exalted Orb')!.count).toBeCloseTo(4 * orbs, 9);
  });
});

describe('fracture first: an item with any three other mods takes the orb (2026-12-30)', () => {
  const prices = loadFrozenPrices();
  const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices };
  const p = stepZeroPrices(prices.currency)!;
  const limits = { prefixes: 3, suffixes: 3 };
  // A base dear enough to be worth saving, where every split of three left an item with four mods to annul.
  const base = prices.currency.divine! / 10;
  it.each([['Gloves_str/IncreasedAttackSpeed', 1, 'suffixes'], ['Wands/GlobalIncreaseSpellSkillGemLevelWeapon', 1, 'suffixes'], ['Belts/IncreasedLife', 2, 'prefixes']] as const)('%s', (modId, tierDisplay, side) => {
    const alone: SolveRequest = { kind: 'lab', from: { baseId: modId.split('/')[0]!, level: 82 }, targets: [{ modId, tierDisplay }], runes: [],
      baseCost: base, excluded: ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'],
      effort: { maxMillis: 60_000, maxNodes: 200, maxSweeps: 1_000_000, solver: 'policy', fractureOrb: false } };
    const priced = (req: SolveRequest) => { const m = runSolve(eng, req).markov; return { m, z: stepZeroCost(m, base, p)! }; };
    const any = priced(fractureRoll(alone, side, limits)!);
    const ends = endingsOf(any.m.routes!);
    // It stops on items one split of three turned away, and never on a fifth mod: the orb still locks the mod one time in four.
    expect(new Set(ends.filter((e) => e.jp + e.js === 3).map((e) => e.jp)).size).toBeGreaterThan(1);
    expect(Math.max(...ends.map((e) => e.present.length + e.jp + e.js))).toBe(4);
    expect(any.z.success).toBeCloseTo(0.25, 12);
    const room = side === 'prefixes' ? { prefixes: 2, suffixes: 3 } : { prefixes: 3, suffixes: 2 };
    for (let a = 0; a <= room.prefixes; a++) {
      if (3 - a > room.suffixes) continue;
      expect(any.z.cost).toBeLessThan(priced({ ...alone, spare: { prefixes: a, suffixes: 3 - a } }).z.cost);
    }
  });

  it('is not asked where the item holds fewer than four mods', () => {
    expect(fractureRoll({ kind: 'lab', from: { baseId: 'x', level: 1 }, targets: [], runes: [] }, 'prefixes', { prefixes: 2, suffixes: 1 })).toBeNull();
  });
});

describe('fracture first: the steps after the lock', () => {
  const limits = { prefixes: 3, suffixes: 3 };
  it('has no step 2 when the locked mod is the only one wanted on its side', () => {
    // The Acrid Wand: Spell Damage locked, Cast Speed the one suffix. Step 1 finishes the item; nothing is left.
    const s = fractureShape({ lockSide: 'prefixes', firstPositions: 1, lockSideOthers: 0, limits, spare: true, firstHasDesecrated: false });
    expect(s.stepTwo).toBe(false);
    // The last step keeps no Desecration for a step that never comes, and its free slots are the finished item's.
    expect(s.keepBone).toBe(false);
    expect(s.step1Spare).toEqual({ prefixes: 2, suffixes: 2 });
    expect(fractureShape({ lockSide: 'prefixes', firstPositions: 1, lockSideOthers: 0, limits, spare: false, firstHasDesecrated: false }).step1Spare)
      .toEqual({ prefixes: 0, suffixes: 0 });
  });

  it('keeps step 2 for the other wanted mods on the locked side', () => {
    const s = fractureShape({ lockSide: 'suffixes', firstPositions: 2, lockSideOthers: 1, limits, spare: false, firstHasDesecrated: false });
    expect(s.stepTwo).toBe(true);
    expect(s.keepBone).toBe(true);
    // The locked side does not matter yet in step 1: every slot there but the lock is free.
    expect(s.step1Spare).toEqual({ prefixes: 0, suffixes: 2 });
    expect(fractureShape({ lockSide: 'suffixes', firstPositions: 2, lockSideOthers: 1, limits, spare: true, firstHasDesecrated: true }).keepBone).toBe(false);
  });
});

// Step 0's header reads like any other step's (a player's ask, 2026-12-10): the whole step's buys and spread, not the roll's.
describe('fracture first: what step 0 buys and how its cost spreads', () => {
  const roll = result([node({ isStart: true }), node({ isGoal: true, rarity: 'magic', present: [want], visitRate: 1 })]);
  const z = stepZeroCost(roll, 10, P)!;

  it('buys the roll once a try, the fill and a Fracturing Orb a try, the Annulments once, a new base a retry', () => {
    const buys = new Map(stepZeroBuys(z, [{ name: 'Orb of Transmutation', count: 2 }]).map((x) => [x.name, x.count]));
    expect(buys.get('Orb of Transmutation')).toBeCloseTo(8, 9);
    expect(buys.get('Orb of Augmentation')).toBeCloseTo(4, 9);
    expect(buys.get('Regal Orb')).toBeCloseTo(4, 9);
    expect(buys.get('Exalted Orb')).toBeCloseTo(4, 9);
    expect(buys.get('Fracturing Orb')).toBeCloseTo(4, 9);
    expect(buys.get('Orb of Annulment')).toBeCloseTo(3, 9);
    expect(buys.get('New white base')).toBeCloseTo(3, 9);
  });

  it('spreads around the step\'s own average, the same numbers every time', () => {
    const flat = Array.from({ length: 101 }, () => 50);
    const s = stepZeroSpread(z, flat);
    expect(s).toHaveLength(101);
    expect(stepZeroSpread(z, flat)).toEqual(s);
    const mean = s.reduce((a, x) => a + x, 0) / s.length;
    expect(mean / z.cost).toBeGreaterThan(0.85);
    expect(mean / z.cost).toBeLessThan(1.15);
    // At best one try and the Annulments: never below that.
    expect(s[0]).toBeCloseTo(z.perAttempt + 300, 6);
    expect(stepZeroSpread(z, [])).toEqual([]);
  });
});
