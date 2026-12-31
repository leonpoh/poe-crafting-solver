import { describe, it, expect } from 'vitest';
import { loadPatch, withRunes } from '../../engine/src/index.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { optimizePareto } from './optimize.ts';
import { alternativesFromWhite } from './alternatives.ts';
import { planCostCdf } from './cost.ts';
import type { PlanResult, PlanStep } from '../../engine/src/plan.ts';
import type { Prices } from './cost.ts';

/**
 * A craft whose targets all sit on ONE side — three prefixes and no suffixes, the first half of a
 * "prefixes first, then suffixes" craft.
 *
 * A Magic item holds one prefix and one suffix, so the add chain's second orb, an Augmentation, can
 * never land a second prefix. The step planner used to always play it there and so returned no route
 * at all for such a craft; the second mod of a side now goes on with the Regal that makes the item Rare.
 */
const data = loadPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const boots = data.bases.get('Boots_dex_int')!;
const B = 'Boots_dex_int/';
const PREFIXES = [
  { modId: `${B}MovementVelocity` },
  { modId: `${B}LocalBaseEvasionRatingAndEnergyShield` },
  { modId: `${B}LocalEvasionAndEnergyShield` },
];

describe('a craft with every target on one side', () => {
  it('has routes, and none of them plays an Augmentation for a second mod of the same side', () => {
    const r = optimizePareto(data, prices, boots, PREFIXES, { level: 82 });
    expect(r.frontier.length).toBeGreaterThan(0);
    for (const p of r.frontier) {
      expect(p.probability).toBeGreaterThan(0);
      expect(p.steps.map((s) => s.currency).slice(0, 2)).toEqual(['transmute', 'regal']);
    }
  });

  it('still opens a mixed craft with an Augmentation', () => {
    const mixed = [PREFIXES[0]!, { modId: `${B}FireResistance` }];
    const r = optimizePareto(data, prices, boots, mixed, { level: 82 });
    expect(r.frontier.length).toBeGreaterThan(0);
    expect(r.frontier.every((p) => p.steps[1]?.currency === 'augment')).toBe(true);
  });

  it('accepts a seventh mod when Serle’s Triumph allows a fourth suffix', () => {
    const serles = withRunes(boots, ['serles-triumph']);
    const seven = [...PREFIXES, ...['FireResistance', 'LightningResistance', 'ColdResistance', 'ChaosResistance']
      .map((m) => ({ modId: `${B}${m}` }))];
    expect(() => optimizePareto(data, prices, boots, seven, { level: 82 })).toThrow(/max 6/);
    expect(() => optimizePareto(data, prices, serles, seven, { level: 82, maxMillis: 1 })).not.toThrow();
  });
});

describe('a fresh base for every attempt, in the budget odds', () => {
  // One transmute (1ex) at p = ½, as in costCdf.test.ts. With a base costing 1ex too, each attempt
  // costs 2: P(cost ≤ 2k) = 1 − 2^−k.
  const sheet: Prices = { currency: { transmute: 1 }, omens: {} };
  const steps: PlanStep[] = [{ currency: 'transmute', add: 'X' }];
  const result: PlanResult = { steps: [{ currency: 'transmute', target: 'X', prob: 0.5 }], total: 0.5 };

  it('charges the base once per attempt, failed attempts included', () => {
    for (const k of [1, 2, 3, 5]) {
      const b = planCostCdf(sheet, result, steps, 2 * k, { attemptCost: 1 });
      expect(b.exact).toBe(true);
      expect(b.lower).toBeCloseTo(1 - Math.pow(2, -k), 9);
    }
    // …and a budget that covers the orbs but not the base buys nothing.
    expect(planCostCdf(sheet, result, steps, 1, { attemptCost: 1 }).upper).toBe(0);
  });

  it('lowers the chance a from-white craft finishes inside a budget', () => {
    const wands = data.bases.get('Wands')!;
    const want = [{ modId: 'Wands/WandMoreSpellDamage', minTierIndex: 5 }, { modId: 'Wands/IncreasedCastSpeed', minTierIndex: 4 }];
    const free = alternativesFromWhite(data, prices, wands, want, 150, { level: 82, maxNodes: 1 });
    const paid = alternativesFromWhite(data, prices, wands, want, 150, { level: 82, maxNodes: 1, attemptCost: 1 });
    expect(paid.frontier[0]!.inBudget).toBeGreaterThan(0);
    expect(paid.frontier[0]!.inBudget).toBeLessThan(free.frontier[0]!.inBudget);
  });
});
