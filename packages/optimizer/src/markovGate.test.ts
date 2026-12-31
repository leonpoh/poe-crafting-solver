import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import type { MarkovOptions, MarkovResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import { withGatedMoves } from './markovGate.ts';

/**
 * The gate's clock covers the second solve's BUILD, not only its sweeps (2026-12-17).
 *
 * `maxMillis` starts at the sweeps, once the moves are built. The gate started its second solve whenever the
 * first had left any time at all, so on the quick setting a first solve that finished a few milliseconds inside
 * its 2 s went on to build a 295,452-state Wand lattice for the Omen of Whittling: a quick solve took 60 s about
 * half the time, and 4 s the rest.
 */

const exact = (expectedCost: number): MarkovResult => ({
  expectedCost, feasible: true, converged: true, bound: 'exact', nodes: [], edges: [], policy: new Map(),
});

describe('the gate keeps to its clock', () => {
  it('hands the second solve the deadline for its build', () => {
    const seen: MarkovOptions[] = [];
    const before = Date.now();
    withGatedMoves((_on, o) => { seen.push(o); return exact(10); },
      [{ price: 1, ceiling: () => 10, name: 'a move' }], { maxMillis: 60_000 });
    const after = Date.now();
    expect(seen).toHaveLength(2);
    expect(seen[0]!.buildBy).toBeUndefined();
    expect(seen[1]!.buildBy).toBeGreaterThanOrEqual(before + 60_000);
    expect(seen[1]!.buildBy).toBeLessThanOrEqual(after + 60_000);
  });

  it('sets no deadline without a clock', () => {
    const seen: MarkovOptions[] = [];
    withGatedMoves((_on, o) => { seen.push(o); return exact(10); }, [{ price: 1, ceiling: () => 10, name: 'a move' }], {});
    expect(seen.map((o) => o.buildBy)).toEqual([undefined, undefined]);
  });

  it('keeps the first answer when the second runs out of time building', () => {
    let calls = 0;
    const r = withGatedMoves((_on) => (++calls === 1 ? exact(10)
      : { ...exact(Infinity), feasible: false, stoppedEarly: true }), [{ price: 1, ceiling: () => 10, name: 'a move' }], { maxMillis: 60_000 });
    expect(r.expectedCost).toBe(10);
  });
});

// The small craft of markovWhittle.test.ts, where the Omen of Whittling pays.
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
const prices: Prices = {
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, chaos_greater: 6, chaos_perfect: 9 },
  omens: { OmenofWhittling: 2 },
};

describe('a solve past its build deadline', () => {
  it('stops building and answers nothing, said as stopped early', () => {
    const r = markovFromItem(data, prices, whiteItem(base, 100), targets, { restartCost: 30, buildBy: Date.now() - 1 });
    expect(r.feasible).toBe(false);
    expect(r.stoppedEarly).toBe(true);
  });

  it('builds as before with time to spare', () => {
    const plain = markovFromItem(data, prices, whiteItem(base, 100), targets, { restartCost: 30, tolerance: 1e-12 });
    const timed = markovFromItem(data, prices, whiteItem(base, 100), targets, { restartCost: 30, tolerance: 1e-12, buildBy: Date.now() + 600_000 });
    expect(timed.bound).toBe('exact');
    expect(timed.expectedCost).toBe(plain.expectedCost);
    expect(timed.whittled).toBe(plain.whittled);
  });
});
