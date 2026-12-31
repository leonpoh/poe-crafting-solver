import { describe, expect, it } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import { fractureAxisSolver } from './markovFromItem.ts';
import { Landings } from './markovLandings.ts';

/** The rule it replaced (2026-12-25): a Map from the state to its odds. */
class ByMap {
  readonly m = new Map<number, number>();
  set(i: number, p: number): void { this.m.set(i, p); }
  add(i: number, p: number): void { this.m.set(i, (this.m.get(i) ?? 0) + p); }
}

describe('where a move of the plan lands', () => {
  it('lists the states and odds a Map would, in its order, to the last bit, move after move', () => {
    let s = 5;
    const r = (n: number): number => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
    // Room for 2 at first, so that it grows.
    const got = new Landings(12, 2);
    let repeats = 0;
    for (let move = 0; move < 400; move++) {
      const want = new ByMap();
      got.clear();
      for (let j = r(9); j > 0; j--) {
        const i = r(12), p = (r(1000) + 1) / 997;
        if (want.m.has(i)) repeats++;
        if (r(3) === 0) { want.set(i, p); got.set(i, p); } else { want.add(i, p); got.add(i, p); }
      }
      expect([...got.to.subarray(0, got.n)]).toEqual([...want.m.keys()]);
      expect([...got.odds.subarray(0, got.n)]).toEqual([...want.m.values()]);
    }
    expect(repeats).toBeGreaterThan(100);
  });

  it('every row of a solved plan adds up to one, the chance of the item staying as it is included', () => {
    const ids: [string, 'prefix' | 'suffix'][] = [['A', 'prefix'], ['B', 'prefix'], ['J', 'prefix'], ['C', 'suffix'], ['K', 'suffix']];
    const mod = ([id, type]: [string, 'prefix' | 'suffix']): [string, Mod] => [id, {
      id, source: 'normal', type, family: id, tags: [], text: id,
      tiers: [{ name: 'low', ilvl: 1, weight: 3, ranges: [] }, { name: 'high', ilvl: 1, weight: 1, ranges: [] }],
    }];
    const base: ItemBase = {
      id: 'B', name: 'B', category: 'C',
      pools: { normal: { prefixes: ['A', 'B', 'J'], suffixes: ['C', 'K'] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
    };
    const data: PatchData = { patch: 't', mods: new Map(ids.map(mod)), bases: new Map([[base.id, base]]) };
    const prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 1 }, omens: {} };
    const targets = ['A', 'C'].map((modId) => ({ modId, minTierIndex: 1 }));
    const t = fractureAxisSolver({ data, prices, start: whiteItem(base, 100), targets, whittle: false })({ tolerance: 1e-12, keepRoutes: true }).routes!;
    let stays = 0;
    for (let i = 0; i < t.keys.length; i++) {
      if (t.act[i]! < 0) continue;
      let sum = 0;
      for (let e = t.outStart[i]!; e < t.outStart[i + 1]!; e++) { sum += t.outProb[e]!; if (t.outTo[e] === i) stays++; }
      expect(sum).toBeCloseTo(1, 9);
    }
    expect(stays).toBeGreaterThan(0);
  });
});
