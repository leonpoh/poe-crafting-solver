// `boneFreeEnd`: the finished item holds no desecrated mod, so a later step can still desecrate it (a plan that
// sockets Serle's Triumph last asks it of step 2: src/simple/runeLast.ts).
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import type { ItemState } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import { BONE_KEYS } from './markovBoneFree.ts';
import { FLAG_NONE, decodeState } from './markovState.ts';

// The Wand craft markovBoneFree.test.ts uses: three targets a tier below the top, from white, bones priced.
const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const base = data.bases.get('Wands')!;
const tierBelowTop = (id: string) => ({ modId: id, minTierIndex: data.mods.get(id)!.tiers.length - 2 });
const targets = [...base.pools.normal.prefixes.slice(0, 2), ...base.pools.normal.suffixes.slice(0, 1)].map(tierBelowTop);
const white: ItemState = { base, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
const fromWhite = { restartCost: 0, solver: 'policy' as const, keepRoutes: true };

const flaggedGoals = (r: ReturnType<typeof markovFromItem>): number => {
  const t = r.routes!;
  return t.keys.filter((k, i) => t.goal[i] === 1 && decodeState(k).flagged !== FLAG_NONE).length;
};

describe('a craft that must finish with no desecrated mod on the item', () => {
  const free = markovFromItem(data, prices, white, targets, { ...fromWhite, boneFreeEnd: true });
  const any = markovFromItem(data, prices, white, targets, fromWhite);
  const noBones = markovFromItem(data, prices, white, targets, { ...fromWhite, policy: { excluded: new Set(BONE_KEYS) } });

  it('counts no item a bone left a mod on as finished', () => {
    expect(any).toMatchObject({ feasible: true, bound: 'exact' });
    // Without the option, finished items with a desecrated mod exist: the option is what removes them.
    expect(flaggedGoals(any)).toBeGreaterThan(0);
    expect(free).toMatchObject({ feasible: true, bound: 'exact' });
    expect(flaggedGoals(free)).toBe(0);
  });

  it('costs no less than finishing any way, and no more than never desecrating', () => {
    expect(free.expectedCost).toBeGreaterThanOrEqual(any.expectedCost - 1e-6);
    expect(free.expectedCost).toBeLessThanOrEqual(noBones.expectedCost + 1e-6);
  });
});
