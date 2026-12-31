import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { routeFor } from '../lib/engine.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { carriedCost, carriedIndex, drawable, endingsOf, indexEndings } from './carry.ts';
import { heldMods } from './positions.ts';

// A Bloodvial's mod lands fractured, so step 1 ends on an item with it locked. Step 2 was asked from an item holding it loose,
// which no player can own: it weighed moves that took the mod off, was priced at 2,731 ex where the locked item costs 309, and
// had no plan to draw from the item step 1 really makes (2026-12-29). No Bloodvial is on the price sheet yet: 3 ex here.
const frozen = loadFrozenPrices();
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: { ...frozen, currency: { ...frozen.currency, 'bloodmark:sevira': 3 } } };
const charm = { modId: 'Belts/Blood_BeltAdditionalCharmSlot1', tierDisplay: 1 };
const life = { modId: 'Belts/IncreasedLife', tierDisplay: 5 };

describe('step 2 of a craft whose step 1 made a Bloodforged mod', () => {
  const held = heldMods([charm]);
  const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Belts', level: 82 }, targets: [charm], runes: [], playOut: false, baseCost: 50, spare: { prefixes: 3, suffixes: 2 } };
  const step2: SolveRequest = { kind: 'item', item: { baseId: 'Belts', level: 82, rarity: 'rare', prefixes: [], suffixes: held }, targets: [life, charm], runes: [], playOut: false, spare: { prefixes: 2, suffixes: 2 } };
  const m1 = runSolve(eng, step1).markov, m2 = runSolve(eng, step2).markov;
  const t1 = m1.routes!, t2 = m2.routes!;

  it('starts from the item with that mod locked, and no other mod', () => {
    expect(held).toEqual([{ ...charm, fractured: true }]);
    expect(heldMods([life])).toEqual([life]);
  });

  it('finds every item step 1 ends on, each with a plan of its own to draw', () => {
    const at = indexEndings(t2, endingsOf(t1));
    expect(at).not.toBeNull();
    for (const i of at!) expect(drawable(routeFor(eng, m2, t2.keys[i]!)), t2.keys[i]).not.toBeNull();
    // From every card of step 1 whose move can finish it.
    const last = m1.nodes.filter((n) => !n.isGoal && m1.edges.some((e) => e.from === n.key && m1.nodes.find((x) => x.key === e.to)?.isGoal));
    expect(last.length).toBeGreaterThan(0);
    for (const n of last) expect(carriedIndex(t1, n.key, t2), n.key).toEqual(expect.any(Number));
  });

  it('never costs less in two steps than in one, nor many times more', () => {
    const whole = runSolve(eng, { ...step1, targets: [life, charm], spare: { prefixes: 2, suffixes: 2 } }).markov;
    const two = m1.expectedCost + carriedCost(m1, m2)!;
    expect([whole.bound, m1.bound, m2.bound]).toEqual(['exact', 'exact', 'exact']);
    expect(two).toBeGreaterThanOrEqual(whole.expectedCost * (1 - 1e-9));
    expect(two).toBeLessThan(whole.expectedCost * 2);
  });
});
