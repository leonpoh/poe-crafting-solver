import { describe, expect, it } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { markovFromItem, type MarkovOptions } from './markovFromItem.ts';
import { searchEnvelope } from './markovEnvelope.ts';

// The greedy search (markovEnvelope.ts) on a craft small enough to solve whole with both moves, for the
// truth to read it against. Targets roll at level 60; junk at 1 or 40, so the Omen of Whittling has work.
const tier = (name: string, ilvl: number, weight: number) => ({ name, ilvl, weight, ranges: [] });
const target = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id, tiers: [tier('t', 60, 1)],
});
const junk = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id, tiers: [tier('low', 1, 6), tier('mid', 40, 2)],
});
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: {
    normal: { prefixes: ['A', 'B', 'J1'], suffixes: ['C', 'J2', 'J3'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
const mods = [target('A', 'prefix'), target('B', 'prefix'), junk('J1', 'prefix'), target('C', 'suffix'), junk('J2', 'suffix'), junk('J3', 'suffix')];
const data: PatchData = { patch: 't', mods: new Map(mods.map((m) => [m.id, m])), bases: new Map([[base.id, base]]) };
const targets = ['A', 'B', 'C'].map((modId) => ({ modId }));
const both: Prices = {
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, chaos_greater: 6, chaos_perfect: 9, fracturing: 3 },
  omens: { OmenofWhittling: 2 },
};
const solve = (o: MarkovOptions) => markovFromItem(data, both, whiteItem(base, 100), targets, { restartCost: 30, tolerance: 1e-12, fractureOrb: true, ...o });

describe('the greedy search past what both moves together can hold', () => {
  it('finds a closed plan no dearer than the one it starts from, and no cheaper than the whole solve', () => {
    const whittleOnly = (o: MarkovOptions) => solve({ ...o, fractureOrb: false });
    const whole = whittleOnly({});
    const start = whittleOnly({ whittling: false, keepValues: true });
    expect(whole.expectedCost).toBeLessThan(start.expectedCost);
    let rounds = 0;
    const found = searchEnvelope((o) => { rounds++; return whittleOnly(o); }, [start], start.expectedCost, {}, undefined);
    expect(found).toBeDefined();
    expect(found!.envelopeFringe).toEqual([]);
    expect(found!.bound).toBe('exact');
    expect(found!.expectedCost).toBeLessThan(start.expectedCost);
    expect(found!.expectedCost).toBeGreaterThanOrEqual(whole.expectedCost - 1e-9);
    expect(rounds).toBeGreaterThan(0);
  });
});
