import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { allowsStep, cheapestEssenceLevel } from './cost.ts';
import { optimizePareto } from './optimize.ts';

/**
 * "I don't have Lesser / Normal / Greater Essences" (the Essences row of the currency exclusions).
 *
 * The row sends the LEVEL's key (`essence_lesser`, `essence`, `essence_greater`: currencyPrefs.ts), while a
 * regular essence step is keyed per essence (`essence:<level>:<modId>`, `currencyKey`). `allowsStep` compared
 * the per-essence key only, so ticking a level excluded nothing: the plan still bought that level. And the
 * level an essence target is bought at (`cheapestEssenceLevel`) ignored the player's exclusions too, so even
 * once the level is refused the planners must fall back to a level the player does allow, not drop the step.
 */

// normal prefixes [P1] · essence suffixes [E1]: {P1, E1} from white is Transmute, then the Essence.
const mk = (
  id: string, type: 'prefix' | 'suffix', family: string, source: Mod['source'],
  tiers: { name: string; ilvl: number }[] = [{ name: 't1', ilvl: 1 }],
): Mod => ({
  id, source, type, family, tags: [], text: id,
  tiers: tiers.map((t) => ({ ...t, weight: source === 'normal' ? 100 : 0, ranges: [] })),
});
const base: ItemBase = {
  id: 'S', name: 'S', category: 'C',
  pools: {
    normal: { prefixes: ['P1'], suffixes: [] },
    desecrated: { prefixes: [], suffixes: [] },
    essence: { prefixes: [], suffixes: ['E1'] },
  },
};
const E1 = mk('E1', 'suffix', 'FE1', 'essence',
  [{ name: 'Lesser Essence of E', ilvl: 1 }, { name: 'Essence of E', ilvl: 30 }, { name: 'Greater Essence of E', ilvl: 60 }]);
const data: PatchData = {
  patch: 't',
  mods: new Map([['P1', mk('P1', 'prefix', 'FP1', 'normal')], ['E1', E1]]),
  bases: new Map([['S', base]]),
};
// Each level priced apart (Lesser cheapest), so the level bought shows in the cost.
const prices: Prices = {
  currency: {
    transmute: 0.2, exalt: 1, annul: 1, chaos: 100, regal: 1,
    'essence:lesser:E1': 5, 'essence:normal:E1': 50, 'essence:greater:E1': 500,
  },
  omens: {},
};
const white: ItemState = { base, level: 100, rarity: 'normal', prefixes: [], suffixes: [] };
const targets = [{ modId: 'P1' }, { modId: 'E1' }];
/** The keys the exclusions panel sends for its Essence rows (src/lib/currencyPrefs.ts; its test holds them to this). */
const LEVEL_KEY: Record<string, string> = { lesser: 'essence_lesser', normal: 'essence', greater: 'essence_greater' };
const without = (...levels: string[]): CurrencyPolicy => ({ excluded: new Set(levels.map((l) => LEVEL_KEY[l]!)) });
const mdpCost = (policy?: CurrencyPolicy): { feasible: boolean; cost: number } => {
  const r = markovFromItem(data, prices, white, targets, { tolerance: 1e-12, restartCost: 0, ...(policy ? { policy } : {}) });
  return { feasible: r.feasible, cost: r.expectedCost };
};

describe('excluding an essence level', () => {
  it('refuses a regular essence step at that level, and only at that level', () => {
    const step = (essenceLevel: string) => ({ currency: 'essence' as const, add: 'E1', essenceLevel });
    expect(allowsStep(without('lesser'), step('lesser'))).toBe(false);
    expect(allowsStep(without('lesser'), step('normal'))).toBe(true);
    expect(allowsStep(without('normal'), step('normal'))).toBe(false);
    expect(allowsStep(without('normal'), step('greater'))).toBe(true);
    expect(allowsStep(without('greater'), step('greater'))).toBe(false);
    expect(allowsStep(without('greater'), step('lesser'))).toBe(true);
  });

  it('buys the cheapest level the player still allows', () => {
    expect(cheapestEssenceLevel(prices, E1, 0, 100)).toBe(0);
    expect(cheapestEssenceLevel(prices, E1, 0, 100, without('lesser'))).toBe(1);
    expect(cheapestEssenceLevel(prices, E1, 0, 100, without('lesser', 'normal'))).toBe(2);
    // An unpriced level is unavailable, never free: it is skipped, not bought at 0 and then dropped.
    const rest = Object.fromEntries(Object.entries(prices.currency).filter(([k]) => k !== 'essence:lesser:E1'));
    expect(cheapestEssenceLevel({ ...prices, currency: rest }, E1, 0, 100)).toBe(1);
  });

  it('the true cost moves to the next level up, and to none when every level is excluded', () => {
    expect(mdpCost().cost).toBeCloseTo(0.2 + 5, 9);
    // Lesser excluded: the Normal Essence (50), not the Lesser one the player said they don't have.
    const noLesser = mdpCost(without('lesser'));
    expect(noLesser.feasible).toBe(true);
    expect(noLesser.cost).toBeCloseTo(0.2 + 50, 9);
    expect(mdpCost(without('lesser', 'normal')).cost).toBeCloseTo(0.2 + 500, 9);
    // The Essence is the only way to a suffix on this base: with every level excluded, no plan.
    expect(mdpCost(without('lesser', 'normal', 'greater')).feasible).toBe(false);
  });

  it('no step route buys an excluded level', () => {
    const r = optimizePareto(data, prices, base, targets, { level: 100, policy: without('lesser') });
    const essenceSteps = r.frontier.flatMap((p) => p.steps).filter((s) => s.currency === 'essence');
    expect(essenceSteps.length).toBeGreaterThan(0);
    expect(essenceSteps.every((s) => s.currency === 'essence' && s.essenceLevel === 'normal')).toBe(true);
  });
});
