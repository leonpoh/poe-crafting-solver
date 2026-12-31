import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { carriedCost, endingsOf, indexEndings } from './carry.ts';
import { withTwins } from './essenceTwins.ts';
import { asAsked } from './useFinishes.ts';
import { listMods } from '../lib/engine.ts';
import { decodeState } from '../../packages/optimizer/src/markovState.ts';

// A SPLIT CRAFT THAT ASKS FOR A MOD "ROLLED OR FROM AN ESSENCE" (essenceTwins.ts), carried from step 1 into step 2. An item
// holds one of the two at most: a crafted modifier keeps to its family (engine pool.ts `familiesOf`). From 2026-12-10 to
// 2026-12-31 the planner put an Essence's Fire Resistance beside a rolled one, a low one too, and finished holding both.
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const fire = { modId: 'Boots_dex/FireResistance', tierDisplay: 4 };
const speed = { modId: 'Boots_dex/MovementVelocity', tierDisplay: 4 };
const boots = listMods(eng.data, 'Boots_dex');
const all = [...boots.prefixes, ...boots.suffixes];

describe('step 1 of a mod "rolled or from an essence" is carried into step 2', () => {
  const frozen = { data: eng.data, prices: loadFrozenPrices() };
  const ring = listMods(eng.data, 'Rings');
  const ringFire = { modId: 'Rings/FireResistance', tierDisplay: 3 };
  const life = { modId: 'Rings/IncreasedLife', tierDisplay: 5 };
  it.each([
    ['boots, at today\'s prices', eng, withTwins([fire], all), 'Boots_dex', [speed, fire], fire, { prefixes: 3, suffixes: 0 }, undefined],
    ['a ring, at the frozen ones', frozen, withTwins([ringFire], [...ring.prefixes, ...ring.suffixes]), 'Rings', [life, ringFire], ringFire, { prefixes: 3, suffixes: 2 }, { prefixes: 2, suffixes: 2 }],
  ] as const)('ends on one of the two, never both, and each ending is a state of step 2: %s', (_name, on, targets1, baseId, targets2, held, spare, spare2) => {
    expect(targets1).toHaveLength(2);
    const one = runSolve(on, { kind: 'lab', from: { baseId, level: 82 }, targets: targets1, runes: [], spare }).markov;
    const two = runSolve(on, { kind: 'item', item: { baseId, level: 82, rarity: 'rare', prefixes: [], suffixes: [held] }, targets: targets2, runes: [], ...(spare2 ? { spare: spare2 } : {}) }).markov;
    // The essence's beside the rolled one, at its tier or below: no item of the plan holds the two.
    const both = one.routes!.keys.filter((k) => { const s = decodeState(k); return ((s.present | s.blocked) & 0b11) === 0b11; });
    expect(both).toEqual([]);
    const ends = endingsOf(one.routes!);
    expect(ends.length).toBeGreaterThan(0);
    expect(indexEndings(two.routes!, ends)).not.toBeNull();
    expect(carriedCost(one, two)).not.toBeNull();
  }, 120_000);
});

// "ANY 2 OF FIRE, COLD AND LIGHTNING" (2026-12-29). Part 1 called a rolled Fire Resistance with an Essence's Fire beside it
// two of the three, and part 2, which reads the second copy as junk, opened at 1 of 2 and paid for another resistance.
describe('part 1 of a craft wanting any 2 of 3 resistances', () => {
  const g = ['Fire', 'Cold', 'Lightning'].map((e) => ({ modId: `Boots_dex/${e}Resistance`, tierDisplay: 5, slot: 1, need: 2 }));
  const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Boots_dex', level: 82 }, targets: withTwins(g, all), runes: [], baseCost: 5, spare: { prefixes: 3, suffixes: 1 } };
  const step2: SolveRequest = {
    kind: 'item', item: { baseId: 'Boots_dex', level: 82, rarity: 'rare', prefixes: [], suffixes: g.slice(0, 2).map(({ modId, tierDisplay }) => ({ modId, tierDisplay })) },
    targets: [speed, ...g], runes: [], spare: { prefixes: 2, suffixes: 1 },
  };
  it('ends on two different ones every time, and part 2 opens on both', () => {
    const one = runSolve(eng, step1).markov;
    const two = runSolve(eng, step2).markov;
    const ends = endingsOf(one.routes!);
    expect(ends.length).toBeGreaterThan(0);
    for (const e of ends) expect(new Set(e.present.map((x) => x.replace('Essence_', ''))).size).toBeGreaterThanOrEqual(2);
    // An Essence is still used: without one part 1 costs three to five times as much.
    expect(ends.some((e) => e.present.some((x) => x.includes('Essence_')))).toBe(true);
    const at = indexEndings(two.routes!, ends)!;
    expect(at).not.toBeNull();
    for (const i of at) expect(decodeState(two.routes!.keys[i]!).present.toString(2).split('1').length - 1).toBeGreaterThanOrEqual(2);
    expect(carriedCost(one, two)!).toBeLessThan(two.expectedCost * 1.5);
  }, 120_000);

  it('a played-out item with both copies reads the mod once, at its better tier', () => {
    const mods = new Map(all.map((m) => [m.id, m]));
    const got = asAsked([[{ modId: 'Boots_dex/FireResistance', tier: 5 }, { modId: 'Boots_dex/Essence_FireResistance', tier: 1 }, { modId: 'Boots_dex/ColdResistance', tier: 4 }]], g, mods)!;
    expect(got[0]!.map((l) => l.modId)).toEqual(['Boots_dex/FireResistance', 'Boots_dex/ColdResistance']);
    expect(got[0]![0]!.tier).toBeLessThan(5);
  });
});
