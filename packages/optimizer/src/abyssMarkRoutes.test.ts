import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import type { ItemState } from '../../engine/src/types.ts';
import { optimizeFromItem } from './fromItem.ts';
import { loadPrices } from './loadPrices.ts';
import { optimizePareto } from './optimize.ts';

// The routes the step planners hand out around the Mark of the Abyssal Lord (abyssMarkRoute.test.ts has the odds).

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadPrices('data/patches/0.5.0');
const foci = data.bases.get('Foci')!;
const MARK = 'Foci/PerfectEssence_EssenceAbyss';
const BONE = 'Foci/Desecrated_CurseEffectiveness';
const mana = 'Foci/IncreasedMana';
const want = (...ids: string[]): { modId: string; minTierIndex: number }[] => ids.map((modId) => ({ modId, minTierIndex: 0 }));

describe('step routes and the Mark of the Abyssal Lord', () => {
  it('has no route to an item with both the Mark and a desecrated modifier, as the solver has none', () => {
    expect(optimizePareto(data, prices, foci, want(MARK, BONE, mana), { level: 82 }).frontier).toEqual([]);
    // Either one alone still has its routes.
    expect(optimizePareto(data, prices, foci, want(MARK, mana), { level: 82 }).frontier.length).toBeGreaterThan(0);
    expect(optimizePareto(data, prices, foci, want(BONE, mana), { level: 82 }).frontier.length).toBeGreaterThan(0);
  });

  it('takes a held Mark off before the bone, never after it', () => {
    const placed = (modId: string) => ({ modId, tierName: data.mods.get(modId)!.tiers[0]!.name });
    const start: ItemState = { base: foci, level: 82, rarity: 'rare', prefixes: [placed(mana), placed(MARK)], suffixes: [] };
    const { frontier } = optimizeFromItem(data, prices, start, want(mana, BONE));
    expect(frontier.length).toBeGreaterThan(0);
    for (const { steps } of frontier) {
      const off = steps.findIndex((s) => 'remove' in s && s.remove === MARK);
      expect(off).toBeGreaterThanOrEqual(0);
      expect(off).toBeLessThan(steps.findIndex((s) => s.currency === 'desecrate'));
    }
  });
});
