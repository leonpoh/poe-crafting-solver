import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { fractureAxisSolver, markovFromItem, type MarkovOptions, type MarkovResult } from './markovFromItem.ts';
import { solveSplitAtFracture } from './markovSplit.ts';
import { LOCK_KEY } from './markovLock.ts';

/**
 * Where the Fracturing Orb can lock nothing from where the craft goes, the split's first solve opens every state
 * it holds: it is the one-piece solve, and the split hands it back (`wholeIfUnsplit`, markovSplit.ts, 2026-12-06)
 * rather than have the caller build the same lattice again. Same to the last bit: every field of the answer.
 */

// Targets at level 60, junk at 1 or 40, as markovWhittleAfterFracture.test.ts: the Omen of Whittling's level axis
// is carried (the lattice is built as reached, which is where the first solve can hold the whole of it).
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
// A held Rare with junk that cannot start over: a lock the orb could make on the way may be junk, a dead item, so
// the orb is never weighed (`worthWeighing`) and no locked state is reached. (The held 3-mod Boots' step 2 of
// scripts/speed-bench.mts is such a craft: the same 54,020-state lattice was built twice, 2026-12-06.)
const held: ItemState = {
  ...whiteItem(base, 100), rarity: 'rare',
  prefixes: [{ modId: 'A', tierName: 't' }, { modId: 'J1', tierName: 'low' }], suffixes: [{ modId: 'J2', tierName: 'mid' }],
};
const craft = { data, prices: sheet, start: held, targets, whittle: true };

/** Every field, the values' arrays element by element; `canon` is a function made per solve, compared by what it reads. */
const plain = (r: MarkovResult): unknown => {
  const { plainValues, ...rest } = r;
  return { ...rest, ...(plainValues ? { keys: [...plainValues.keys], V: [...plainValues.V].map((v) => Object.is(v, -0) ? 'neg0' : v),
    canon: plainValues.canon ? plainValues.keys.map((k) => plainValues.canon!(k)) : 'none' } : {}) };
};

describe('a split whose orb locks nothing', () => {
  for (const [name, opts] of [
    ['plain', { tolerance: 1e-12, fractureOrb: true }],
    ['with its values kept', { tolerance: 1e-12, fractureOrb: true, keepValues: true }],
    ['with its route table', { tolerance: 1e-12, fractureOrb: true, keepRoutes: true }],
    // The page's lanes (src/lib/splitLanes.ts): read by the split alone, so the answer is still the first solve.
    ['with a piece runner', { tolerance: 1e-12, fractureOrb: true, keepRoutes: true, pieceRunner: () => undefined }],
  ] as const satisfies readonly (readonly [string, MarkovOptions])[]) {
    it(`hands back its first solve, which is the one-piece solve to the last bit (${name})`, () => {
      const solve = fractureAxisSolver(craft);
      let solves = 0;
      const counted = (o: MarkovOptions): MarkovResult => { solves++; return solve(o); };
      const r = solveSplitAtFracture(counted, opts, undefined, undefined, true);
      expect(solves).toBe(1);
      const whole = solve(opts);
      expect(r).toBeDefined();
      expect(r!.feasible).toBe(true);
      expect(r!.bound).toBe('exact');
      expect(Object.is(r!.expectedCost, whole.expectedCost)).toBe(true);
      expect(plain(r!)).toEqual(plain(whole));
      // Asked without it, the split gives way as it always did, for the caller to solve in one piece.
      expect(solveSplitAtFracture(solve, opts)).toBeUndefined();
    }, 300_000);
  }

  it('is the answer of the one-piece solve through the gate', () => {
    const opts = { tolerance: 1e-12, fractureOrb: true, keepRoutes: true } as const;
    const split = markovFromItem(data, sheet, held, targets, opts);
    const whole = markovFromItem(data, sheet, held, targets, { ...opts, splitAtFracture: false });
    expect(plain(split)).toEqual(plain({ ...whole }));
  }, 300_000);

  // With a Lock on the sheet the one-piece solve keeps its bare values for the Lock's own solve (`lockCeiling`),
  // without the `canon` a kept solve carries: so does the split's answer.
  it('keeps the bare values the one-piece solve keeps, as it keeps them', () => {
    const withLock = { ...craft, prices: { ...sheet, currency: { ...sheet.currency, [LOCK_KEY]: 1 } } };
    const solve = fractureAxisSolver(withLock);
    const opts = { tolerance: 1e-12, fractureOrb: true } as const;
    const whole = solve(opts);
    expect(whole.lockCeiling).toBeDefined();
    expect(whole.plainValues?.canon).toBeUndefined();
    const r = solveSplitAtFracture(solve, opts, undefined, undefined, true);
    expect(r).toBeDefined();
    expect(plain(r!)).toEqual(plain(whole));
  }, 300_000);

  // Without Whittling the orb's whole lattice is built at once, its locked states too: the first solve leaves them
  // unopened, so it is not the one-piece solve, which opens them, and the split gives way as before.
  it('is not taken where the first solve left a state unopened', () => {
    const solve = fractureAxisSolver({ ...craft, whittle: false });
    let solves = 0;
    const counted = (o: MarkovOptions): MarkovResult => { solves++; return solve(o); };
    expect(solveSplitAtFracture(counted, { tolerance: 1e-12, fractureOrb: true }, undefined, undefined, true)).toBeUndefined();
    expect(solves).toBe(1);
  }, 300_000);

  it('is not taken where a play-out or a caller\'s onBuilt is asked for: the first solve is made without them', () => {
    const solve = fractureAxisSolver(craft);
    const opts: MarkovOptions = { tolerance: 1e-12, fractureOrb: true, replay: { runs: 10, seed: 1 } };
    expect(solveSplitAtFracture(solve, opts, undefined, undefined, true)).toBeUndefined();
    // Nor where the caller asks to be told of the build: the split's own `onBuilt` replaces it there.
    let told = 0;
    const plainOpts: MarkovOptions = { tolerance: 1e-12, fractureOrb: true, onBuilt: () => { told++; } };
    expect(solveSplitAtFracture(solve, plainOpts, undefined, undefined, true)).toBeUndefined();
    expect(told).toBe(0);
  }, 300_000);
});
