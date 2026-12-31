import { describe, it, expect } from 'vitest';
import { whiteItem } from '../../engine/src/index.ts';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { desecrationOfferChance } from '../../engine/src/bone.ts';
import { desecrationBossProbability } from '../../engine/src/probability.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';

// A tier rolls only at or under the item level, and a boss omen's draw is no exception. The draw is
// count-uniform, so it never read tier weights, and it never read the item level either: an item level 60
// Wand was planned a Gnawed bone and the Omen of the Sovereign landing Ulaman's Cast Speed mod, a
// modifier level 65 mod that item can never hold — cheaper than on an item level 82 Wand (2026-11-25).
const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const wands = data.bases.get('Wands')!;
const CARVED = 'Wands/Desecrated_IncreasedCastSpeed_2'; // "while on Full Mana" (its id until 1.0 had no _2): Ulaman's (Omen of the Sovereign), modifier level 65

describe('a boss omen never draws a mod above the item level', () => {
  it('the step planners give it no chance under its level', () => {
    expect(data.mods.get(CARVED)!.tiers.every((t) => t.ilvl === 65)).toBe(true);
    const rare = (level: number) => ({ ...whiteItem(wands, level), rarity: 'rare' as const });
    expect(desecrationBossProbability(data, rare(82), CARVED, { omen: 'sovereign' })).toBeGreaterThan(0);
    expect(desecrationOfferChance(data, rare(82), CARVED, { boss: 'sovereign' })).toBeGreaterThan(0);
    expect(desecrationBossProbability(data, rare(60), CARVED, { omen: 'sovereign' })).toBe(0);
    expect(desecrationOfferChance(data, rare(60), CARVED, { boss: 'sovereign' })).toBe(0);
  });

  it('the true cost refuses it as a target, naming the item level', () => {
    const r = markovFromItem(data, prices, whiteItem(wands, 60), [{ modId: CARVED }], { restartCost: 50 });
    expect(r.feasible).toBe(false);
    expect(r.reason).toMatch(/can't roll at item level 60/);
    // …and still plans it where the item is high enough.
    expect(markovFromItem(data, prices, whiteItem(wands, 82), [{ modId: CARVED }], { restartCost: 50 }).feasible).toBe(true);
  });

  it('as one alternative of a slot, the rest of the slot still crafts, and no bone lands it', () => {
    // "Cast speed, carved or rolled": at item level 60 only the rolled one can be had.
    const targets = [{ modId: CARVED, slot: 1 }, { modId: 'Wands/IncreasedCastSpeed', slot: 1 }];
    const r = markovFromItem(data, prices, whiteItem(wands, 60), targets, { restartCost: 50 });
    expect(r.feasible).toBe(true);
    // The two share a family, so they are one position: what shows the carved one is never drawn is the
    // plan's moves (no boss omen) and its price, which is the rolled one's alone.
    expect(r.edges.some((e) => e.action.currency === 'desecrate' && e.action.boss !== undefined)).toBe(false);
    const rolled = markovFromItem(data, prices, whiteItem(wands, 60), [{ modId: 'Wands/IncreasedCastSpeed' }], { restartCost: 50 });
    expect(r.expectedCost).toBeCloseTo(rolled.expectedCost, 6);
  });
});
