import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import type { MarkovOptions, ReplayReport, ReplayResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import { fracCodeOf } from './markovSplit.ts';
import type { StateKey } from './markovState.ts';
import { FLAG_JUNK_PREFIX, FLAG_NONE, FRAC_FLAGGED_JUNK, FRAC_JUNK_PREFIX, decodeState, fracTarget, holdsUntracked, withFrac } from './markovState.ts';

/**
 * Whittling only after the fracture (`whittleAfterFracture`, 2026-11-19): for a craft too big to weigh both
 * moves with every level tracked. No Whittled Chaos before the fracture, nor while a mod from before it is on
 * the item; both moves still weighed together, and split or whole, the same answer.
 */

// Targets at level 60, junk at 1 or 40 (always under every target), as markovWhittle.test.ts.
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
const sheet: Prices = {
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, chaos_greater: 6, chaos_perfect: 9, fracturing: 3 },
  omens: { OmenofWhittling: 2 },
};
const opts = { restartCost: 30, tolerance: 1e-12, fractureOrb: true } as const satisfies MarkovOptions;
const solve = (o: MarkovOptions) => markovFromItem(data, sheet, whiteItem(base, 100), targets, { ...opts, ...o });
function played(r: ReplayReport | undefined): ReplayResult {
  if (!r?.ok) throw new Error(`no replay: ${r ? r.reason : 'absent'}`);
  return r;
}

describe('holdsUntracked', () => {
  const s = (jp: number, js: number, blocked: number, frac: number, flagged = FLAG_NONE) => ({ jp, js, blocked, frac, flagged });
  it('reads junk and off-tier mods other than the lock', () => {
    expect(holdsUntracked(s(0, 0, 0, fracTarget(0)))).toBe(false);
    expect(holdsUntracked(s(1, 0, 0, fracTarget(0)))).toBe(true);
    // The locked junk is the only junk: nothing else of unknown level.
    expect(holdsUntracked(s(1, 0, 0, FRAC_JUNK_PREFIX))).toBe(false);
    expect(holdsUntracked(s(2, 0, 0, FRAC_JUNK_PREFIX))).toBe(true);
    expect(holdsUntracked(s(1, 0, 0, FRAC_FLAGGED_JUNK, FLAG_JUNK_PREFIX))).toBe(false);
    // An off-tier roll at the locked position is the lock; anywhere else it is unknown.
    expect(holdsUntracked(s(0, 0, 0b1, fracTarget(0)))).toBe(false);
    expect(holdsUntracked(s(0, 0, 0b10, fracTarget(0)))).toBe(true);
  });
  it('is spelt as a `?` after the fracture code, and read back', () => {
    const k = withFrac('1:0:1:0:0:rare' as StateKey, fracTarget(0), true);
    expect(k.endsWith('?')).toBe(true);
    expect(decodeState(k).unknown).toBe(true);
    expect(fracCodeOf(k)).toBe(fracTarget(0));
    expect(decodeState(withFrac('1:0:1:0:0:rare' as StateKey, fracTarget(0))).unknown).toBeUndefined();
  });
});

describe('Whittling only after the fracture', () => {
  const after = solve({ whittleAfterFracture: true, replay: { runs: 20_000, seed: 7 } });

  it('never whittles before the fracture, nor while a mod from before it is on the item', () => {
    expect(after.bound).toBe('exact');
    let unknown = 0;
    for (const [k, a] of after.policy) {
      const st = decodeState(k as StateKey);
      if (st.unknown) unknown++;
      if (!st.frac || st.unknown) {
        expect(a.currency === 'chaos' && a.whittle === true).toBe(false);
        expect(st.lo ?? 0).toBe(0);
      }
    }
    expect(unknown).toBeGreaterThan(0);
  });

  it('lands between weighing both in full and the Fracturing Orb alone', () => {
    const full = solve({});
    const fracOnly = solve({ whittling: false });
    expect(full.bound).toBe('exact');
    expect(full.expectedCost).toBeLessThanOrEqual(after.expectedCost + 1e-9);
    expect(after.expectedCost).toBeLessThanOrEqual(fracOnly.expectedCost + 1e-9);
  });

  it('is the same answer split at the fracture or solved in one piece', () => {
    const whole = solve({ whittleAfterFracture: true, splitAtFracture: false });
    expect(whole.bound).toBe('exact');
    expect(Math.abs(after.expectedCost - whole.expectedCost)).toBeLessThan(1e-9 * whole.expectedCost);
  });

  it('plays out at its cost under the game rules', () => {
    const r = played(after.replay);
    expect(Math.abs(r.meanCost - after.expectedCost)).toBeLessThan(3 * r.stdErr);
  });
});

describe('a craft too big to weigh both moves with every level tracked', () => {
  // Two level lines (targets at 60 and 30) and junk that rolls either side of them: with every junk level
  // tracked, the solve needs more than 1,200 states (1,500 before low mods kept their best tier, 2026-12-30); with Whittling only after the fracture, fewer.
  const lowTarget = (id: string, type: 'prefix' | 'suffix'): Mod => ({
    id, source: 'normal', type, family: id, tags: [], text: id, tiers: [tier('t', 30, 1)],
  });
  const spread = (id: string, type: 'prefix' | 'suffix'): Mod => ({
    id, source: 'normal', type, family: id, tags: [], text: id, tiers: [tier('low', 1, 6), tier('mid', 40, 2), tier('high', 70, 1)],
  });
  const wide: ItemBase = { ...base, pools: { ...base.pools, normal: { prefixes: ['A', 'B', 'J1', 'J4'], suffixes: ['C', 'J2', 'J3'] } } };
  const wideData: PatchData = {
    patch: 't', bases: new Map([[wide.id, wide]]),
    mods: new Map([target('A', 'prefix'), lowTarget('B', 'prefix'), spread('J1', 'prefix'), spread('J4', 'prefix'),
      target('C', 'suffix'), spread('J2', 'suffix'), spread('J3', 'suffix')].map((m) => [m.id, m])),
  };
  // Every level line tracked (`whittleLevelLines`): the site tracks one since 2026-12-20, under this cap.
  const run = (o: MarkovOptions) => markovFromItem(wideData, sheet, whiteItem(wide, 100), targets, { ...opts, whittleLevelLines: Infinity, ...o });

  it('weighs Whittling only after the fracture, both moves together, and says so', () => {
    const capped = run({ reachedStateCap: 1200 });
    expect(capped.bound).toBe('exact');
    expect(capped.whittledAfterFracture).toBe(true);
    expect(capped.gatedTooBig).toBeUndefined();
    // Exactly the solve with the rule asked for, and never dearer than the Fracturing Orb alone.
    const after = run({ whittleAfterFracture: true });
    expect(Math.abs(capped.expectedCost - after.expectedCost)).toBeLessThan(1e-9 * after.expectedCost);
    expect(capped.expectedCost).toBeLessThanOrEqual(run({ whittling: false }).expectedCost + 1e-9);
    // With room for every level, the full solve, and no note.
    const full = run({});
    expect(full.whittledAfterFracture).toBeUndefined();
    expect(full.expectedCost).toBeLessThanOrEqual(capped.expectedCost + 1e-9);
  });
});
