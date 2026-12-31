import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import { skipCheckCount } from './markovGate.ts';

/**
 * The Omen of Whittling's skip check (markovWhittleCheck.ts, 2026-12-20): where the omen, at its luckiest, beats the
 * values without it nowhere, the solve without it is the answer and the omen's lattice is never built; where it
 * could, the omen is weighed as before. Either way the cost is the one the gate gave without the check.
 */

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
const sheet = (omen: number): Prices => ({
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, chaos_greater: 6, chaos_perfect: 9, fracturing: 3 },
  omens: { OmenofWhittling: omen },
});
const solve = (omen: number, o: MarkovOptions) =>
  markovFromItem(data, sheet(omen), whiteItem(base, 100), targets, { restartCost: 30, tolerance: 1e-12, ...o });
const near = (a: number, b: number): void => { expect(Math.abs(a - b)).toBeLessThanOrEqual(1e-9 * Math.max(a, b)); };

describe.each([
  ['without the Fracturing Orb', {}],
  ['with the Fracturing Orb (split at the fracture)', { fractureOrb: true }],
] as const)('the Omen of Whittling skip check, %s', (_name, extra) => {
  it('skips the omen where it pays nowhere, at the same cost', () => {
    // At this price the dearest finish (219 ex from white) is still dearer than a Whittled Chaos, so the gate's ceiling
    // lets the omen through; at its luckiest it still beats no value, so the check rules it out (at 260 the ceiling does).
    const omen = 230;
    const before = skipCheckCount.skipped;
    const checked = solve(omen, extra);
    expect(skipCheckCount.skipped).toBe(before + 1);
    const full = solve(omen, { ...extra, whittleCheck: false });
    expect(checked.bound).toBe('exact');
    expect(full.bound).toBe('exact');
    near(checked.expectedCost, full.expectedCost);
    near(checked.expectedCost, solve(omen, { ...extra, whittling: false }).expectedCost);
    expect(checked.whittled).toBeFalsy();
  });

  it('weighs the omen where it pays, at the cost the full solve finds', () => {
    const omen = 2;
    const before = skipCheckCount.skipped;
    const checked = solve(omen, extra);
    expect(skipCheckCount.skipped).toBe(before);
    const without = solve(omen, { ...extra, whittling: false });
    expect(checked.expectedCost).toBeLessThan(without.expectedCost * (1 - 1e-6));
    near(checked.expectedCost, solve(omen, { ...extra, whittleCheck: false }).expectedCost);
  });
});
