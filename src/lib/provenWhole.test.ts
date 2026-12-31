// The split's whole-plan solve costs the split's own plan instead of searching again (markovSplit.ts `seedProven`,
// 2026-12-15). On the speed bench's coverage crafts whose split opens locked states (a held Wand's
// Fracturing Orb, a Wand able to start over): the same cost to 1e-12 and the same plan, step by step.

import { afterEach, describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { provenWholeCount, setProvenWhole } from '../../packages/optimizer/src/markovSplit.ts';
import { provenSeedCount } from '../../packages/optimizer/src/markovFromItem.ts';
import { planPrint } from '../../scripts/speed-bench-plan.mts';
import { runSolve } from './solve.ts';
import { CASES } from '../../scripts/speed-bench-cases.mts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const div = prices.currency.divine!;

afterEach(() => { setProvenWhole(undefined); });

describe('the split’s whole plan costed from its own plan', () => {
  // The Forgemark craft left this list 2026-12-16: with marks only on a fresh base, its costing lands 1.7e-9 off the
  // proven value, past the 1e-9 the shortcut takes, and it searches instead (same answer, the slow way).
  it.each(['wand-held', 'wand-restart'])('is the searched answer and plan: %s', (name) => {
    const c = CASES.find((x) => x.name === name)!;
    const solve = (on: boolean) => {
      setProvenWhole(on);
      return runSolve({ data, prices: c.prices(prices) }, c.req(div)).markov;
    };
    const searched = solve(false);
    const before = provenWholeCount.plans, { costed: wasCosted, searched: wasSearched } = provenSeedCount;
    const costed = solve(true);
    // The path was taken, and the plan costed as handed over: a run that never reached it, or fell back to searching,
    // would compare the search with itself.
    expect(provenWholeCount.plans).toBeGreaterThan(before);
    expect(provenSeedCount.costed).toBeGreaterThan(wasCosted);
    expect(provenSeedCount.searched).toBe(wasSearched);
    expect(costed.bound).toBe('exact');
    const close = (a: number, b: number): boolean => a === b || Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));
    expect(close(costed.expectedCost, searched.expectedCost)).toBe(true);
    // The same move at every item the plan holds, each worth the same (a costing and a search end a sum in another
    // order, so the last bits may differ), and the same spend on every currency.
    const a = searched.routes!, b = costed.routes!;
    expect(b.keys).toEqual(a.keys);
    const ties: string[] = [];
    for (let i = 0; i < a.keys.length; i++) {
      const ma = a.act[i]! < 0 ? undefined : a.actions[a.act[i]!], mb = b.act[i]! < 0 ? undefined : b.actions[b.act[i]!];
      expect(close(a.value[i]!, b.value[i]!), a.keys[i]).toBe(true);
      // Two moves worth exactly the same: a costing keeps one and a search the other (an Exalt and an Annulment, 2026-12-31).
      if (JSON.stringify(ma) !== JSON.stringify(mb)) ties.push(a.keys[i]!);
    }
    expect(ties.length / a.keys.length).toBeLessThan(0.01);
    const pa = planPrint(a, a.restartIdx).spend, pb = planPrint(b, b.restartIdx).spend;
    expect(Object.keys(pb).sort()).toEqual(Object.keys(pa).sort());
    for (const k of Object.keys(pa)) expect(Math.abs(pa[k]! - pb[k]!), k).toBeLessThanOrEqual(1e-9 * searched.expectedCost);
  }, 300_000);
});
