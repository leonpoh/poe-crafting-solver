import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { createActionSpace, type ActionDef } from './markovActions.ts';
import { createDistMemo } from './markovAddMemo.ts';
import type { Dist, McTarget, StateKey } from './markovState.ts';
import { FLAG_NONE, decodeState, encodeState, sideIndexOf } from './markovState.ts';
import { whittleFloorOf } from './markovWhittle.ts';

/**
 * The add on an in-between item (a Chaos Orb's second half, an Omen of Greater Exaltation's second add, an
 * Alchemy's later adds) is remembered per action space instead of worked out again. A speed-up may not move
 * any cost by a single bit, so every move the lattice builds through the shared cache must be the very move
 * an action space without the cache builds: same outcomes, same order, same bits.
 * The fixture plays Whittling only after the fracture, so the states differ in the fracture code and the
 * unknown flag the key must carry (a key without either hands one state another's successors).
 */

// Targets at level 60, junk at 1 or 40, as markovWhittleAfterFracture.test.ts.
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
// Every move the cache sits under is priced: Chaos of each strength, Erasure, Whittling, Greater Exaltation, Alchemy.
const prices: Prices = {
  currency: { transmute: 1, augment: 1, regal: 2, alchemy: 3, exalt: 3, exalt_greater: 4, annul: 4, chaos: 5, chaos_greater: 6, chaos_perfect: 9, fracturing: 3 },
  omens: { OmenofWhittling: 2, OmenofGreaterExaltation: 2, OmenofSinistralErasure: 1, OmenofDextralErasure: 1 },
};
const list: McTarget[] = ['A', 'B', 'C'].map((id) => {
  const mod = data.mods.get(id)!;
  return { mods: [{ mod, minIndex: 0 }], type: mod.type, fractured: false };
});
const space = (memo = true) => createActionSpace({
  data, prices, level: 100, pools: base.pools, list, side: sideIndexOf(list), desecratable: false, bossTargetable: true,
  fracture: true, whittle: whittleFloorOf(list), whittleAfterFracture: true, ...(memo ? {} : { addMemo: false as const }),
});
const print = (defs: readonly ActionDef[]): string[] =>
  defs.map((d) => `${JSON.stringify(d.action)} ${d.cost} ${[...d.dist].map(([k, p]) => `${k}=${p.toString(36)}`).join(',')}`);

describe('the remembered adds are the plain ones, bit for bit', () => {
  it('every state of the lattice, built through one shared cache, against a space that remembers nothing', () => {
    const shared = space();
    const plain = space(false);
    const start = encodeState(0, 0, 0, 0, FLAG_NONE, 'normal');
    const seen = new Set<StateKey>([start]);
    const queue: StateKey[] = [start];
    const kinds = new Set<string>();
    let unknown = 0;
    let fractured = 0;
    while (queue.length) {
      const k = queue.shift()!;
      const s = decodeState(k);
      if (s.unknown) unknown++;
      if (s.frac) fractured++;
      const got = shared.actionsOf(s);
      expect(print(got)).toEqual(print(plain.actionsOf(s)));
      for (const d of got) {
        kinds.add(`${d.action.currency}${'whittle' in d.action ? ':whittle' : ''}${'double' in d.action ? ':double' : ''}${'side' in d.action ? ':side' : ''}`);
        for (const to of d.dist.keys()) if (!seen.has(to)) { seen.add(to); queue.push(to); }
      }
    }
    // The fixture reaches what the key must tell apart, and plays every move the cache serves.
    expect(seen.size).toBeGreaterThan(200);
    expect(unknown).toBeGreaterThan(0);
    expect(fractured).toBeGreaterThan(0);
    for (const kind of ['chaos', 'chaos:side', 'chaos:whittle', 'exalt:double', 'alchemy']) expect(kinds).toContain(kind);
  });
});

describe('createDistMemo', () => {
  it('with no room, computes every time', () => {
    const memo = createDistMemo(0);
    let calls = 0;
    memo.get('a', () => { calls++; return new Map(); });
    memo.get('a', () => { calls++; return new Map(); });
    expect(calls).toBe(2);
  });
  it('computes a key once, hands back the same map, and starts over when full', () => {
    const memo = createDistMemo(2);
    let calls = 0;
    const make = (): Dist => { calls++; return new Map(); };
    const a = memo.get('a', make);
    expect(memo.get('a', make)).toBe(a);
    memo.get('b', make);
    expect(calls).toBe(2);
    memo.get('c', make); // full: the cache starts over with 'c'
    expect(memo.get('c', make)).not.toBe(a);
    expect(calls).toBe(3);
    memo.get('a', make);
    expect(calls).toBe(4);
  });
});
