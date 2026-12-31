import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { BUILT_STATE_BYTES, fractureAxisSolver, markovFromItem, markovSplitAtFracture, type MarkovOptions } from './markovFromItem.ts';
import { fracCodeOf, solveSplitAtFracture } from './markovSplit.ts';
import type { StateKey } from './markovState.ts';
import { unprovenFrom } from './markovCheckRoute.ts';
import { reachableFrom } from './markovRoutePrune.ts';

/**
 * The Fracturing Orb's solve split at the fracture (markovSplit.ts, 2026-11-19): each locked piece solved
 * alone, then the unlocked part on their values. It must land on the one-piece solve's answer, and carry the
 * whole plan, the moves after the fracture included.
 */

const mod = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: [['low', 3], ['high', 1]].map(([name, weight]) => ({ name: name as string, ilvl: 1, weight: weight as number, ranges: [] })),
});
// Two junk families per side, so the orb can lock junk as well as targets.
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
const sheet: Prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, fracturing: 2 }, omens: {} };

describe('the Fracturing Orb solved split at the fracture', () => {
  // Starting over cheap enough that the pieces' plans start over (the secant steps), and dear enough that
  // they rarely do.
  for (const restartCost of [50, 400, 1500]) {
    it(`lands on the one-piece answer and carries the whole plan (starting over at ${restartCost})`, () => {
      const opts = { tolerance: 1e-12, fractureOrb: true, restartCost } as const;
      const split = markovFromItem(data, sheet, whiteItem(base, 100), targets, opts);
      const whole = markovFromItem(data, sheet, whiteItem(base, 100), targets, { ...opts, splitAtFracture: false });
      expect(split.bound).toBe('exact');
      expect(whole.bound).toBe('exact');
      expect([...whole.policy.values()].some((a) => a.currency === 'fracture')).toBe(true);
      expect(Math.abs(split.expectedCost - whole.expectedCost)).toBeLessThan(1e-9 * whole.expectedCost);
      // After the fracture the plan goes on to the finished item: every locked step it reaches has a move.
      const locked = split.nodes.filter((n) => fracCodeOf(n.key as StateKey) !== 0);
      expect(locked.length).toBeGreaterThan(0);
      for (const n of locked) if (!n.isGoal) expect(n.action).toBeDefined();
      expect(locked.length).toBe(whole.nodes.filter((n) => fracCodeOf(n.key as StateKey) !== 0).length);
    }, 300_000);
  }

  // A craft that cannot start over: every piece reads the craft's own start as its answer, which it never
  // reaches. Read as having none, every piece failed and the split gave way (2026-11-19).
  it('lands on the one-piece answer where the craft cannot start over', () => {
    // A held Rare with four wanted mods and none unwanted, wanting all six: the one item the orb is weighed on.
    const held = { ...whiteItem(base, 100), rarity: 'rare' as const,
      prefixes: ['A', 'B'].map((modId) => ({ modId, tierName: 'high' })), suffixes: ['C', 'D'].map((modId) => ({ modId, tierName: 'high' })) };
    const all = ['A', 'B', 'J', 'C', 'D', 'K'].map((modId) => ({ modId, minTierIndex: 1 }));
    const opts = { tolerance: 1e-12, fractureOrb: true } as const;
    const split = markovFromItem(data, sheet, held, all, opts);
    const whole = markovFromItem(data, sheet, held, all, { ...opts, splitAtFracture: false });
    expect(whole.bound).toBe('exact');
    expect([...whole.policy.values()].some((a) => a.currency === 'fracture')).toBe(true);
    expect(markovSplitAtFracture(data, sheet, held, all, opts, false)).toBeDefined();
    expect(Math.abs(split.expectedCost - whole.expectedCost)).toBeLessThan(1e-9 * whole.expectedCost);
  }, 300_000);
});

// Each pass prices starting over again and changes nothing else, so a split keeps its pieces built between passes
// and solves them again (`Built`, 2026-12-03): the same answer to the last bit as building every piece every pass.
describe('a split kept built between its passes', () => {
  for (const restartCost of [50, 400, 1500]) {
    it(`is the answer of building every pass afresh, with fewer builds (starting over at ${restartCost})`, () => {
      const start = whiteItem(base, 100);
      const run = (splitReuseBytes?: number): { r: ReturnType<typeof markovFromItem>; builds: number } => {
        const solve = fractureAxisSolver({ data, prices: sheet, start, targets, whittle: false });
        let builds = 0;
        const opts: MarkovOptions = { tolerance: 1e-12, fractureOrb: true, restartCost, keepRoutes: true,
          ...(splitReuseBytes === undefined ? {} : { splitReuseBytes }) };
        const r = solveSplitAtFracture((o) => { builds++; return solve(o); }, opts)!;
        return { r, builds };
      };
      const fresh = run(0);
      const kept = run();
      expect(kept.r.expectedCost).toBe(fresh.r.expectedCost);
      expect([...kept.r.policy]).toEqual([...fresh.r.policy]);
      expect(kept.r.routes?.keys).toEqual(fresh.r.routes?.keys);
      expect(kept.r.routes?.act).toEqual(fresh.r.routes?.act);
      // The unlocked part alone, its passes and the whole plan were each built once more without it.
      expect(kept.builds).toBeLessThan(fresh.builds);
    }, 300_000);
  }
});

// A plan sent to other players must carry the outcomes of every move it plays: a state on the plan with a move
// but no outcomes makes every check and re-cost refuse it (a held Quarterstaff's step 2, 2026-11-30, where the
// whole plan stepped into locked states it had not opened, markovSplit.ts step 5).
describe('the route table of a plan split at the fracture', () => {
  for (const restartCost of [50, 400, 1500]) {
    it(`has the outcomes of every move the plan plays from its start (starting over at ${restartCost})`, () => {
      const r = markovFromItem(data, sheet, whiteItem(base, 100), targets, { tolerance: 1e-12, fractureOrb: true, restartCost, keepRoutes: true });
      const t = r.routes!;
      expect([...r.policy.values()].some((a) => a.currency === 'fracture')).toBe(true);
      const bare: number[] = [];
      for (let i = 0; i < t.keys.length; i++) if (t.act[i]! >= 0 && t.outStart[i + 1] === t.outStart[i] && t.goal[i] !== 1) bare.push(i);
      expect(unprovenFrom(t, bare)[t.restartIdx]).toBe(0);
    }, 300_000);
  }
});

// A step 2 is solved from a clean item and read from where step 1 really leaves it: the plan from there listed no outcomes
// past its fracture, so how often it starts over could not be told (a Warmonger Bow's library plan, 2026-12-30).
describe('the route table of a plan split at the fracture, read from other items than its start (`openFrom`)', () => {
  const bareFrom = (t: NonNullable<ReturnType<typeof markovFromItem>['routes']>, roots: readonly number[]): number =>
    Array.from(reachableFrom(t, roots)).filter((i) => t.act[i]! >= 0 && t.outStart[i + 1] === t.outStart[i] && t.goal[i] !== 1).length;
  const unlocked = (t: { readonly keys: readonly StateKey[] }): number[] => t.keys.flatMap((k, i) => (fracCodeOf(k) === 0 ? [i] : []));
  for (const restartCost of [50, 400, 1500]) {
    it(`has the outcomes of every move the plan plays from those too, at the same cost (starting over at ${restartCost})`, () => {
      const opts = { tolerance: 1e-12, fractureOrb: true, restartCost, keepRoutes: true } as const;
      const was = markovFromItem(data, sheet, whiteItem(base, 100), targets, opts);
      const now = markovFromItem(data, sheet, whiteItem(base, 100), targets, { ...opts, openFrom: unlocked });
      const [a, b] = [was.routes!, now.routes!];
      expect(bareFrom(a, unlocked(a))).toBeGreaterThan(0);
      expect(bareFrom(b, unlocked(b))).toBe(0);
      expect(now.expectedCost).toBe(was.expectedCost);
      const at = new Map(b.keys.map((k, i) => [k, i]));
      a.keys.forEach((k, i) => {
        const j = at.get(k)!;
        expect(Math.abs(b.value[j]! - a.value[i]!)).toBeLessThanOrEqual(1e-9 * Math.max(1, a.value[i]!));
        if (a.goal[i] !== 1 && a.act[i]! >= 0) expect(b.actions[b.act[j]!]).toEqual(a.actions[a.act[i]!]);
      });
    }, 300_000);
  }
});

// A kept build holds its lattice (the states' keys, the index of them, the sets over them) as well as its moves: counted
// by its moves alone, a split kept ten pieces of a held amulet's step 2 under its 1 GB budget and held ~4.5 GB, and the
// browser ran out of memory (2026-12-19). The bytes a build reports count every state it holds.
describe('the bytes a build reports for keeping', () => {
  it('count its lattice, every state, as well as its moves', () => {
    let built = -1;
    let moved = -1;
    let states = 0;
    markovFromItem(data, sheet, whiteItem(base, 100), targets, { tolerance: 1e-12, fractureOrb: true, splitAtFracture: false,
      onMoves: (m, bytes) => { moved = bytes; states = m.keys.length; },
      onBuilt: (_, bytes) => { built = bytes; } });
    expect(states).toBeGreaterThan(100);
    expect(built).toBe(moved);
    expect(built).toBeGreaterThanOrEqual(states * BUILT_STATE_BYTES);
  }, 300_000);
});
