import { describe, it, expect } from 'vitest';
import { ReachMemo, type Reach } from './markovReachMemo.ts';
import { markovFromItem, type ResolveBuilt } from './markovFromItem.ts';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';

/**
 * A build solved again reads the "can finish" flags its last solve worked out when its goals are the same, byte for
 * byte (markovReachMemo.ts), and works them out afresh otherwise.
 */

const flags = (...xs: number[]): Uint8Array => Uint8Array.from(xs);
const made = (x: number): Reach => { const a = flags(x, x); return { pushForward: a, withRestart: a }; };

describe('ReachMemo', () => {
  it('gives the kept flags again for the same goals, without working them out', () => {
    const memo = new ReachMemo();
    let calls = 0;
    const first = memo.get(flags(1, 0, 0), () => { calls++; return made(1); });
    const again = memo.get(flags(1, 0, 0), () => { calls++; return made(2); });
    expect(calls).toBe(1);
    expect(again).toBe(first);
  });
  it('works them out afresh where one goal differs, or the length does', () => {
    const memo = new ReachMemo();
    let calls = 0;
    memo.get(flags(1, 0, 0), () => { calls++; return made(1); });
    expect(memo.get(flags(1, 0, 1), () => { calls++; return made(2); }).pushForward[0]).toBe(2);
    expect(memo.get(flags(1, 0, 1, 0), () => { calls++; return made(3); }).pushForward[0]).toBe(3);
    expect(calls).toBe(3);
  });
  it('keeps its own copy of the goals: a caller writing to theirs afterwards changes nothing', () => {
    const memo = new ReachMemo();
    const goal = flags(1, 0, 0);
    memo.get(goal, () => made(1));
    goal[2] = 1;
    let calls = 0;
    memo.get(flags(1, 0, 0), () => { calls++; return made(2); });
    expect(calls).toBe(0);
    expect(memo.get(goal, () => { calls++; return made(3); }).pushForward[0]).toBe(3);
  });
});

// A small held craft that can start over, solved and then solved again from its build: each solve the same.
const tier = (name: string, ilvl: number, weight: number) => ({ name, ilvl, weight, ranges: [] });
const target = (id: string, type: 'prefix' | 'suffix'): Mod => ({ id, source: 'normal', type, family: id, tags: [], text: id, tiers: [tier('t', 60, 1)] });
const junk = (id: string, type: 'prefix' | 'suffix'): Mod => ({ id, source: 'normal', type, family: id, tags: [], text: id, tiers: [tier('low', 1, 6), tier('mid', 40, 2)] });
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: { normal: { prefixes: ['A', 'B', 'J1'], suffixes: ['C', 'J2', 'J3'] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
};
const mods = [target('A', 'prefix'), target('B', 'prefix'), junk('J1', 'prefix'), target('C', 'suffix'), junk('J2', 'suffix'), junk('J3', 'suffix')];
const data: PatchData = { patch: 't', mods: new Map(mods.map((m) => [m.id, m])), bases: new Map([[base.id, base]]) };
const sheet: Prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, chaos_greater: 6, chaos_perfect: 9 }, omens: {} };
const held: ItemState = { ...whiteItem(base, 100), rarity: 'rare', prefixes: [{ modId: 'A', tierName: 't' }], suffixes: [{ modId: 'J2', tierName: 'mid' }] };

describe('a build solved again with the same goals', () => {
  it('prices every state as the first solve did, to the last bit, solve after solve', () => {
    let again: ResolveBuilt | undefined;
    const r = markovFromItem(data, sheet, held, ['A', 'B', 'C'].map((modId) => ({ modId })),
      { tolerance: 1e-12, keepRoutes: true, restartCost: 40, onMoves: (m) => { m.moves.keep(); }, onBuilt: (a) => { again = a; } });
    const bitsOf = (v: Float64Array): string => Buffer.from(Float64Array.from(v).buffer).toString('hex');
    const want = bitsOf(r.routes!.value);
    for (let k = 0; k < 3; k++) {
      const s = again!(undefined);
      expect(s.expectedCost).toBe(r.expectedCost);
      expect(bitsOf(s.routes!.value)).toBe(want);
    }
  });
});
