import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../engine/src/loadPatch.ts';
import { GNAWED_BONE_MAX_ITEM_LEVEL } from '../../engine/src/probability.ts';
import type { ItemState, Mod } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import { allowsStep, currencyKey, plainBone, pricesForBase, stepCost, type Prices } from './cost.ts';

// Gnawed bones: "Maximum Item Level: 64" (poe2db, Gnawed Jawbone / Rib / Collarbone, read 2026-11-16).
// The same draw as a Preserved bone, on an item of level 64 or lower only, at its own price.
const data = loadPatch('data/patches/0.5.0');
// FROZEN, as for every assertion computed from prices. It predates Gnawed bones, so each test states the
// Gnawed price it needs.
const frozen = loadFrozenPrices();
const wands = data.bases.get('Wands')!;
const amulets = data.bases.get('Amulets')!;
const withGnawed = (price: number): Prices => ({
  ...frozen, bones: { ...frozen.bones, jawbone_gnawed: price, rib_gnawed: price, collarbone_gnawed: price },
});

describe('a Gnawed bone is priced only on an item of level 64 or lower', () => {
  it('resolves to the base’s own Gnawed bone at level 64, and to nothing at 65', () => {
    const sheet = withGnawed(0.5);
    expect(GNAWED_BONE_MAX_ITEM_LEVEL).toBe(64);
    expect(pricesForBase(sheet, wands, 64).currency['desecrate_gnawed']).toBe(0.5);
    expect(pricesForBase(sheet, wands, 65).currency['desecrate_gnawed']).toBeUndefined();
  });

  it('is unavailable when the caller does not say the item level — an absent price is no bone', () => {
    expect(pricesForBase(withGnawed(0.5), wands).currency['desecrate_gnawed']).toBeUndefined();
  });

  it('never leaks onto a base whose bone has no Gnawed grade (a jewel’s Cranium) or no bone at all', () => {
    const sheet: Prices = { ...withGnawed(0.5), currency: { ...frozen.currency, desecrate_gnawed: 0.5 } };
    expect(pricesForBase(sheet, data.bases.get('Jewels_ruby')!, 60).currency['desecrate_gnawed']).toBeUndefined();
    expect(pricesForBase(sheet, data.bases.get('Tablets_ritual')!, 60).currency['desecrate_gnawed']).toBeUndefined();
  });

  it('is priced and excluded as its own listing', () => {
    const p = pricesForBase(withGnawed(0.5), amulets, 60);
    expect(currencyKey({ currency: 'desecrate', gnawed: true })).toBe('desecrate_gnawed');
    expect(stepCost(p, { currency: 'desecrate', gnawed: true })).toBe(0.5);
    const noGnawed = { excluded: new Set(['desecrate_gnawed']) };
    expect(allowsStep(noGnawed, { currency: 'desecrate', gnawed: true })).toBe(false);
    expect(allowsStep(noGnawed, { currency: 'desecrate' })).toBe(true);
  });
});

describe('plainBone: the cheaper of two identical draws', () => {
  it('takes the Gnawed bone when it is legal and no dearer than the Preserved one', () => {
    const preserved = pricesForBase(frozen, wands, 60).currency['desecrate']!;
    expect(plainBone(pricesForBase(withGnawed(preserved / 2), wands, 60))).toEqual({ gnawed: true });
    expect(plainBone(pricesForBase(withGnawed(preserved * 2), wands, 60))).toEqual({});
    expect(plainBone(pricesForBase(withGnawed(preserved / 2), wands, 82))).toEqual({});
  });

  it('respects a player who has no Gnawed bones, and falls to Gnawed for one with no Preserved', () => {
    const p = pricesForBase(withGnawed(0.01), wands, 60);
    expect(plainBone(p, { excluded: new Set(['desecrate_gnawed']) })).toEqual({});
    expect(plainBone(pricesForBase(withGnawed(1e6), wands, 60), { excluded: new Set(['desecrate']) })).toEqual({ gnawed: true });
  });
});

describe('the MDP desecrates a low item with a Gnawed bone', () => {
  // A held Rare level-60 Wand, aiming for its three best rollable tiers at that level.
  const level = 60;
  const bestAt = (mod: Mod): number => {
    let best = -1;
    mod.tiers.forEach((t, i) => { if (t.ilvl <= level) best = i; });
    return best;
  };
  const ids = ['Wands/IncreasedMana', 'Wands/WandMoreSpellDamage', 'Wands/Intelligence'];
  const targets = ids.map((modId) => ({ modId, minTierIndex: bestAt(data.mods.get(modId)!) }));
  const start: ItemState = { base: wands, level, rarity: 'rare', prefixes: [], suffixes: [] };

  it('plays the Gnawed bone in place of the Preserved one, and the craft costs less for it', () => {
    const preserved = pricesForBase(frozen, wands, level).currency['desecrate']!;
    const sheet = withGnawed(preserved / 10);
    const withIt = markovFromItem(data, sheet, start, targets);
    const without = markovFromItem(data, sheet, start, targets, { policy: { excluded: new Set(['desecrate_gnawed']) } });
    expect(withIt.converged && without.converged).toBe(true);
    const actions = [...withIt.policy.values()];
    expect(actions.some((a) => a.currency === 'desecrate' && a.gnawed === true)).toBe(true);
    // A Preserved bone is never chosen where the Gnawed one is legal and cheaper: the draws are the same.
    expect(actions.some((a) => a.currency === 'desecrate' && !a.gnawed && !a.ancient && !a.boss)).toBe(false);
    expect(withIt.expectedCost).toBeLessThan(without.expectedCost);
  });

  it('never offers a Gnawed bone on a level-65 item, however cheap', () => {
    const high: ItemState = { ...start, level: 65 };
    const r = markovFromItem(data, withGnawed(0.0001), high, targets);
    expect([...r.policy.values()].some((a) => a.currency === 'desecrate' && a.gnawed === true)).toBe(false);
  });
});
