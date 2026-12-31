import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { fractureAxisSolver, type MarkovOptions, type MarkovResult } from './markovFromItem.ts';
import { fracCodeOf, solveSplitAtFracture } from './markovSplit.ts';
import type { StateKey } from './markovState.ts';

/**
 * Where the split's plan opens no locked state, its last step (the whole plan's solve, markovSplit.ts step 5) is
 * the last pass's joined solve again: the same lattice, priced the same way. The split reads it off that solve
 * (`joinedAsWhole`, 2026-12-07) rather than build the unlocked part a third time. Same to the last bit: every
 * field of the answer, against the split that solves step 5 (a caller's `onBuilt` keeps it to that path, and
 * changes nothing else: the split's own pieces are told of their builds through `Built`).
 */

const mod = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: [['low', 3], ['high', 1]].map(([name, weight]) => ({ name: name as string, ilvl: 1, weight: weight as number, ranges: [] })),
});
const ids: [string, 'prefix' | 'suffix'][] = [['A', 'prefix'], ['B', 'prefix'], ['J', 'prefix'], ['C', 'suffix'], ['D', 'suffix'], ['K', 'suffix']];
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: {
    normal: { prefixes: ['A', 'B', 'J'], suffixes: ['C', 'D', 'K'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = { patch: 't', mods: new Map(ids.map(([id, t]) => [id, mod(id, t)])), bases: new Map([[base.id, base]]) };
const targets = ['A', 'B', 'C', 'D'].map((modId) => ({ modId, minTierIndex: 1 }));

/** Every field, typed arrays and Maps element by element, -0 told apart; `canon` compared by what it reads. */
const plain = (r: MarkovResult): unknown => {
  const { plainValues, policy, ...rest } = r;
  const arr = (a: ArrayLike<number>): unknown[] => Array.from(a, (v) => Object.is(v, -0) ? 'neg0' : v);
  const routes = rest.routes ? Object.fromEntries(Object.entries(rest.routes).map(([k, v]) => [k, ArrayBuffer.isView(v) ? arr(v as unknown as ArrayLike<number>) : v])) : undefined;
  const pn = rest.policyNext ? { keys: [...rest.policyNext.keys], start: arr(rest.policyNext.start), to: arr(rest.policyNext.to) } : undefined;
  return { ...rest, policy: [...policy], ...(routes ? { routes } : {}), ...(pn ? { policyNext: pn } : {}),
    ...(plainValues ? { keys: [...plainValues.keys], V: arr(plainValues.V),
      canon: plainValues.canon ? plainValues.keys.map((k) => plainValues.canon!(k)) : 'none' } : {}) };
};

/** The split, counting its builds; with `stepFive`, made to solve step 5 (a caller's `onBuilt`, which changes nothing). */
const run = (prices: Prices, opts: MarkovOptions, stepFive: boolean, searched = stepFive): { r: MarkovResult | undefined; builds: number; opened: number[] } => {
  const solve = fractureAxisSolver({ data, prices, start: whiteItem(base, 100), targets, whittle: false });
  let builds = 0;
  const opened: number[] = [];
  const log = (what: unknown): void => {
    const m = /^whole plan \((\d+) locked/.exec(String(what));
    if (m) opened.push(Number(m[1]));
  };
  // Step 5 searched as it was (`provenWhole: false`): that search is what the joined solve is the same as, to the last
  // bit. Costed from the split's own plan instead (the default), its sums end in another order (provenWhole.test.ts).
  const r = solveSplitAtFracture((o) => { builds++; return solve(o); }, stepFive ? { ...opts, onBuilt: () => undefined, ...(searched ? { provenWhole: false } : {}) } : opts, log);
  return { r, builds, opened };
};

describe('a split whose plan opens no locked state', () => {
  // The orb dear enough that the plan never fractures, cheap enough that it is weighed (the pieces are solved).
  const dear: Prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, fracturing: 3000 }, omens: {} };
  for (const [name, opts] of [
    ['starting over cheap', { tolerance: 1e-12, fractureOrb: true, restartCost: 50, keepRoutes: true }],
    ['starting over dear', { tolerance: 1e-12, fractureOrb: true, restartCost: 1500, keepRoutes: true }],
    ['with its values kept', { tolerance: 1e-12, fractureOrb: true, restartCost: 400, keepRoutes: true, keepValues: true }],
  ] as const satisfies readonly (readonly [string, MarkovOptions])[]) {
    it(`answers with the last pass's solve, the whole plan's to the last bit, one build fewer (${name})`, () => {
      const solved = run(dear, opts, true);
      const read = run(dear, opts, false);
      // The craft this is about: pieces solved, and a whole plan with no locked state opened.
      expect(solved.opened).toEqual([0]);
      expect(solved.r).toBeDefined();
      expect(solved.r!.bound).toBe('exact');
      expect([...solved.r!.policy.values()].some((a) => a.currency === 'fracture')).toBe(false);
      expect(solved.r!.nodes.some((n) => fracCodeOf(n.key as StateKey) !== 0)).toBe(false);
      expect(read.opened).toEqual([]);
      expect(read.builds).toBe(solved.builds - 1);
      expect(Object.is(read.r!.expectedCost, solved.r!.expectedCost)).toBe(true);
      expect(plain(read.r!)).toEqual(plain(solved.r!));
    }, 300_000);
  }

  // Where the plan fractures, step 5 opens the locked states it walks through and is solved as before.
  it('is not taken where the plan fractures', () => {
    const cheap: Prices = { currency: { ...dear.currency, fracturing: 2 }, omens: {} };
    const opts: MarkovOptions = { tolerance: 1e-12, fractureOrb: true, restartCost: 400, keepRoutes: true };
    const read = run(cheap, opts, false);
    expect(read.opened.length).toBeGreaterThan(0);
    expect(read.opened[0]).toBeGreaterThan(0);
    const solved = run(cheap, opts, true, false);
    expect(read.builds).toBe(solved.builds);
    expect(plain(read.r!)).toEqual(plain(solved.r!));
  }, 300_000);
});
