import { describe, it, expect } from 'vitest';
import { loadPatch, whiteItem } from '../../engine/src/index.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import { expandSlots, expansionCount } from './slots.ts';
import type { TierTarget } from './optimize.ts';

/**
 * A slot that needs MORE than one of its members: "any two of Lightning, Fire and Cold".
 *
 * An either-or slot (need one) could already say "Fire or Cold or Lightning". Asking for two of them
 * used to mean two slots offering the same three mods, which the model refuses — two slots may not want
 * one family. A slot's `slotNeed` says it directly: the item is finished once that many of its members
 * are on it.
 */
const data = loadPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const bow = whiteItem(data.bases.get('Bows')!, 82);
const ELEMENTS = ['Bows/LocalFireDamage', 'Bows/LocalColdDamage', 'Bows/LocalLightningDamage'];
const group = (need: number): TierTarget[] => ELEMENTS.map((modId) => ({ modId, slot: 0, ...(need > 1 ? { slotNeed: need } : {}) }));
const opts = { restartCost: 0, maxMillis: 120_000 };

describe('a slot that needs two of its three mods', () => {
  it('expands, for the step planners, into every pair', () => {
    expect(expansionCount(group(2))).toBe(3);
    expect(expandSlots(group(2)).map((c) => c.map((t) => t.modId.split('/')[1]))).toEqual([
      ['LocalFireDamage', 'LocalColdDamage'],
      ['LocalFireDamage', 'LocalLightningDamage'],
      ['LocalColdDamage', 'LocalLightningDamage'],
    ]);
    expect(expandSlots(group(2)).flat().every((t) => t.slot === undefined && t.slotNeed === undefined)).toBe(true);
  });

  // "Two of three" and "one of three" cost the same to within the solver's tolerance on a free white bow:
  // 5.527354 vs 5.527373 ex on 2026-11-16's data, 6.132736 vs 6.132734 once the bow's unpublished top leech
  // tiers took an assumed weight — the second element rides along almost free. So "never cheaper" is
  // asserted at that tolerance; the claim with room in it is the one against a fixed pair.
  it('costs at least as much as any one of them, and less than one fixed pair', () => {
    const one = markovFromItem(data, prices, bow, group(1), opts);
    const two = markovFromItem(data, prices, bow, group(2), opts);
    const fixedPair = markovFromItem(data, prices, bow, ELEMENTS.slice(0, 2).map((modId) => ({ modId })), opts);
    for (const r of [one, two, fixedPair]) {
      expect(r.feasible).toBe(true);
      expect(r.bound).toBe('exact');
    }
    expect(two.expectedCost).toBeGreaterThanOrEqual(one.expectedCost * (1 - 1e-5));
    expect(two.expectedCost).toBeLessThan(fixedPair.expectedCost);
  }, 300_000);

  it('only finishes on an item holding at least two of them', () => {
    const two = markovFromItem(data, prices, bow, group(2), opts);
    const goal = two.nodes.find((n) => n.isGoal)!;
    expect(goal.present.length).toBeGreaterThanOrEqual(2);
  }, 300_000);

  it('counts its need against the side: two prefixes plus a two-of group is four', () => {
    const r = markovFromItem(data, prices, bow, [
      ...group(2), { modId: 'Bows/LocalPhysicalDamagePercent' }, { modId: 'Bows/LocalIncreasedPhysicalDamagePercentAndAccuracyRating' },
    ], opts);
    expect(r.feasible).toBe(false);
    expect(r.reason).toMatch(/4 prefixes/);
  });
});
