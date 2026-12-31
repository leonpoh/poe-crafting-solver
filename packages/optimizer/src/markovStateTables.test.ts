import { describe, it, expect } from 'vitest';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { fractureAxisSolver } from './markovFromItem.ts';
import { StateBytes, StateInts, canonFor, float64List, int32List } from './markovStateTables.ts';
import { encodeState, withFrac, type StateKey } from './markovState.ts';

describe('the solve\'s per-state tables', () => {
  it('read 0 (or their fill) until set, and keep what was set as they grow', () => {
    const b = new StateBytes(4);
    const n = new StateInts(-1, 4);
    for (let i = 0; i < 5000; i += 7) { b.set(i, 1); n.set(i, i); }
    for (let i = 0; i < 5100; i++) {
      expect(b.get(i)).toBe(i < 5000 && i % 7 === 0 ? 1 : 0);
      expect(n.get(i)).toBe(i < 5000 && i % 7 === 0 ? i : -1);
    }
  });

  it('mark every state of a stretch of a list and no other, past the end of what was set too', () => {
    const b = new StateBytes(4);
    b.setAll(Int32Array.from([3, 5000, 2, 9, 40]), 1, 3, 1);
    expect(Array.from({ length: 5100 }, (_, i) => i).filter((i) => b.get(i) === 1)).toEqual([2, 9, 5000]);
  });

  it('list exactly what was pushed, bit for bit, at its own length', () => {
    const ints = int32List();
    const reals = float64List();
    const xs = Array.from({ length: 3000 }, (_, i) => (i % 3 === 0 ? -0 : 0.1 * i + 1e-17 * i));
    xs.forEach((x, i) => { ints.push(i * 3 - 7); reals.push(x); });
    const a = ints.done();
    const v = reals.done();
    expect(a.length).toBe(3000);
    expect(v.length).toBe(3000);
    xs.forEach((x, i) => { expect(a[i]).toBe(i * 3 - 7); expect(Object.is(v[i], x)).toBe(true); });
  });

  it('spells a key of another lattice in this one\'s, levels dropped, a lock only where it has one', () => {
    const plain = encodeState(1, 0, 1, 0);
    const levelled = `${plain}~9` as StateKey;
    expect(canonFor(false, encodeState)(levelled)).toBe(plain);
    expect(canonFor(false, encodeState)(withFrac(levelled, 4))).toBeUndefined();
    expect(canonFor(true, encodeState)(withFrac(levelled, 4))).toBe(withFrac(plain, 4));
  });
});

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
const sheet: Prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, fracturing: 2 }, omens: { OmenofWhittling: 2 } };

describe('a solve\'s kept values', () => {
  // A closure made inside the solve keeps everything its closures read, the moves among them: the values a
  // split at the fracture holds to its end once held its first solve's moves through every piece (2026-11-19).
  it('do not hold the solve itself', async () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    // The progress callback is one thing the solve's closures read and the result does not carry.
    // (Through `globalThis`: the packages' lib predates WeakRef, which node has.)
    const Weak = (globalThis as unknown as { WeakRef: new (o: object) => { deref(): object | undefined } }).WeakRef;
    let seen: { deref(): object | undefined } | undefined;
    const kept = (() => {
      const onProgress = (): void => undefined;
      seen = new Weak(onProgress);
      const targets = ['A', 'C'].map((modId) => ({ modId, minTierIndex: 1 }));
      const solve = fractureAxisSolver({ data, prices: sheet, start: whiteItem(base, 100), targets, whittle: true });
      const r = solve({ tolerance: 1e-12, keepValues: true, onProgress });
      expect(r.reason).toBeUndefined();
      expect(r.plainValues?.canon).toBeDefined();
      return r.plainValues;
    })();
    // A WeakRef holds its target to the end of the job that made it. One collection is not sure to clear it: under a
    // loaded full run, compiled code or a pending task can still hold the closure for a turn, and the test failed now
    // and then (2026-12-17). A leak holds it for good, so a few turns with a collection each still catch one.
    for (let turn = 0; turn < 20 && seen?.deref() !== undefined; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      gc();
    }
    expect(kept?.keys.length).toBeGreaterThan(0);
    expect(seen?.deref()).toBeUndefined();
  });

  // The result itself, kept whole: its `nodes` were a getter made inside the solve, which held the solve's whole scope.
  // A gate keeps its first solve's result while the second builds, and on a held amulet's step 2 with the Fracturing
  // Orb that kept ~1 GB of the first one's moves alive until the browser ran out of memory (2026-12-19).
  it('nor does the result, the plan\'s nodes still worked out when read', async () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    const Weak = (globalThis as unknown as { WeakRef: new (o: object) => { deref(): object | undefined } }).WeakRef;
    let seen: { deref(): object | undefined } | undefined;
    const kept = (() => {
      const onProgress = (): void => undefined;
      seen = new Weak(onProgress);
      const targets = ['A', 'C'].map((modId) => ({ modId, minTierIndex: 1 }));
      const solve = fractureAxisSolver({ data, prices: sheet, start: whiteItem(base, 100), targets, whittle: true });
      const r = solve({ tolerance: 1e-12, onProgress });
      expect(r.reason).toBeUndefined();
      return r;
    })();
    for (let turn = 0; turn < 20 && seen?.deref() !== undefined; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      gc();
    }
    expect(seen?.deref()).toBeUndefined();
    expect(kept.nodes.length).toBeGreaterThan(0);
    expect(kept.nodes.some((n) => n.isGoal)).toBe(true);
  });
});
