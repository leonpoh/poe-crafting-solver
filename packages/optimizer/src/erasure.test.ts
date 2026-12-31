import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { chaosRemovalProbability } from '../../engine/src/probability.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { Prices } from './cost.ts';

// SINISTRAL / DEXTRAL ERASURE: A CHAOS ORB THAT REMOVES FROM ONE SIDE ONLY.
//
// Traced on poe2db 2026-11-15: "your next Chaos Orb will remove only prefix modifiers" (Sinistral) /
// "suffix modifiers" (Dextral). The omen constrains what the orb TAKES; what it adds is a plain Chaos's.
// It is the chaos analogue of the Annulment side omens, and the MDP now offers it beside plain Chaos.

const mod = (id: string, type: 'prefix' | 'suffix', weight = 100): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: [{ name: 't1', ilvl: 1, weight, ranges: [] }],
});
// P1 is RARE (weight 1) among five prefixes: once a Chaos takes it, getting it back is the expensive part.
const MODS = [mod('P1', 'prefix', 1), mod('P2', 'prefix'), mod('P3', 'prefix'), mod('P4', 'prefix'), mod('P5', 'prefix'), mod('S1', 'suffix'), mod('S2', 'suffix'), mod('S3', 'suffix'), mod('S4', 'suffix')];
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: { normal: { prefixes: ['P1', 'P2', 'P3', 'P4', 'P5'], suffixes: ['S1', 'S2', 'S3', 'S4'] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
};
const data: PatchData = { patch: 't', mods: new Map(MODS.map((m) => [m.id, m])), bases: new Map([[base.id, base]]) };
const placed = (id: string) => ({ modId: id, tierName: 't1' });

// The wanted prefix P1 sits among two junk prefixes and three junk suffixes; the craft still needs S4.
const item: ItemState = {
  base, level: 82, rarity: 'rare',
  prefixes: [placed('P1'), placed('P2'), placed('P3')],
  suffixes: [placed('S1'), placed('S2'), placed('S3')],
};
const targets = [{ modId: 'P1' }, { modId: 'S4' }];
const spare = { prefixes: 2, suffixes: 2 };
// Chaos is the only cheap tool here; Exalts and Annulments are priced out so the comparison is about
// which Chaos to use. The omens cost one Chaos each.
const prices: Prices = {
  currency: { chaos: 1, exalt: 1_000, annul: 1_000 },
  omens: { OmenofSinistralErasure: 1, OmenofDextralErasure: 1 },
};

describe('Erasure omens', () => {
  it('make a Chaos Orb remove only from their side', () => {
    expect(chaosRemovalProbability(data, item, 'P1')).toBeCloseTo(1 / 6, 12);
    expect(chaosRemovalProbability(data, item, 'P1', 'dextral')).toBe(0);
    expect(chaosRemovalProbability(data, item, 'S1', 'dextral')).toBeCloseTo(1 / 3, 12);
    expect(chaosRemovalProbability(data, item, 'P1', 'sinistral')).toBeCloseTo(1 / 3, 12);
    expect(chaosRemovalProbability(data, item, 'S1', 'sinistral')).toBe(0);
  });

  it('are what the plan reaches for when a plain Chaos would risk the wanted prefix', () => {
    const r = markovFromItem(data, prices, item, targets, { spare, tolerance: 1e-10 });
    expect(r.feasible && r.bound === 'exact').toBe(true);
    const start = r.nodes.find((n) => n.isStart)!;
    expect(r.policy.get(start.key)).toEqual({ currency: 'chaos', side: 'suffix' });
  });

  it('make that craft cheaper than plain Chaos can, and cost nothing when you have none', () => {
    const withIt = markovFromItem(data, prices, item, targets, { spare, tolerance: 1e-10 });
    const without = markovFromItem(data, prices, item, targets,
      { spare, tolerance: 1e-10, policy: { excluded: new Set(['OmenofSinistralErasure', 'OmenofDextralErasure']) } });
    expect(withIt.feasible && without.feasible).toBe(true);
    expect(withIt.expectedCost).toBeLessThan(without.expectedCost);
    // Removing a junk suffix and adding S4 among {the removed one, S4}: half the time, at 2 per try.
    expect(withIt.expectedCost).toBeCloseTo(4, 6);
  });

  it('are unavailable, not free, when the sheet has no price for them', () => {
    const unpriced = markovFromItem(data, { ...prices, omens: {} }, item, targets, { spare, tolerance: 1e-10 });
    const start = unpriced.nodes.find((n) => n.isStart)!;
    expect(unpriced.policy.get(start.key)).toEqual({ currency: 'chaos' });
  });
});
