import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { decodeState } from '../../packages/optimizer/src/markovState.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { carriedCost, endingsOf, indexEndings } from './carry.ts';

// A jewel's "+1 Suffix Modifier allowed" (Potent Liquid Contempt) stays on the item for good. Part 1 of a Diamond wanting two
// suffixes ends with it on 7 times in 10, and no such finish was read: part 2 was priced from a clean jewel, and "Go on to part
// 2" said it had no plan from that item (2026-12-30).
const frozen = loadFrozenPrices();
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: { ...frozen, currency: { ...frozen.currency, 'emotion:Potent Liquid Contempt': 500 } } };
const shock = { modId: 'Jewels/JewelShockChance', tierDisplay: 1 }, cast = { modId: 'Jewels/JewelCastSpeed', tierDisplay: 1 }, cold = { modId: 'Jewels/JewelColdDamage', tierDisplay: 1 };

describe('part 1 of a jewel ending with "+1 Suffix Modifier allowed" is carried into part 2', () => {
  it('finds it there with the mod still on it, and prices part 2 from it', () => {
    const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Jewels_diamond', level: 82 }, targets: [shock, cast], runes: [], baseCost: 1500, spare: { prefixes: 2, suffixes: 0 } };
    const step2: SolveRequest = { kind: 'item', item: { baseId: 'Jewels_diamond', level: 82, rarity: 'rare', prefixes: [], suffixes: [shock, cast] }, targets: [shock, cast, cold], runes: [], spare: { prefixes: 1, suffixes: 0 } };
    const one = runSolve(eng, step1).markov, two = runSolve(eng, step2).markov;
    const ends = endingsOf(one.routes!);
    const plus = ends.filter((e) => e.extra === 1);
    expect(plus.reduce((a, e) => a + e.prob, 0)).toBeGreaterThan(0.1);
    // The item without it is another item.
    expect(ends.some((e) => e.extra === undefined)).toBe(true);
    const at = indexEndings(two.routes!, ends);
    expect(at).not.toBeNull();
    ends.forEach((e, i) => expect(decodeState(two.routes!.keys[at![i]!]!).extra).toBe(e.extra));
    expect(carriedCost(one, two)).not.toBeNull();
  }, 300_000);
});
