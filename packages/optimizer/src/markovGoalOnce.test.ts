import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { markovFromItem, type MarkovOptions, type MarkovResult, type ResolveBuilt } from './markovFromItem.ts';

/**
 * Each solve of a build reads which states are finished, what finishing there costs, and every state's best move
 * and its runner-up. Since 2026-12-15 the first two are asked once per build, not once per solve, and the moves'
 * spellings once per action: the split solves one build dozens of times. These pin the route table, to the last
 * bit, against the one the code before that change drew (the digests below were taken from it), for the first
 * solve and for the same build solved again (`onBuilt`).
 * Taken again 2026-12-30, when a minimum modifier level began to keep a mod's best tier (`floorFor`, a rule change):
 * with that one line switched off, the digests before it came out unchanged.
 * And again the same day, when a held item's start began to say its junk is low-level (`restartKey`): the held item's J2 sits
 * under the line, so the table starts from another of its states. Every state both tables hold kept its cost and move, to the bit.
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
const sheet: Prices = {
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, chaos_greater: 6, chaos_perfect: 9, fracturing: 3 },
  omens: { OmenofWhittling: 2 },
};
const held: ItemState = {
  ...whiteItem(base, 100), rarity: 'rare',
  prefixes: [{ modId: 'A', tierName: 't' }], suffixes: [{ modId: 'J2', tierName: 'mid' }],
};

const bits = (xs: ArrayLike<number>): string => {
  const f = Float64Array.from(xs);
  return Buffer.from(f.buffer).toString('hex');
};
/** The route table and the cost, every number by its bits. */
const digest = (r: MarkovResult): string => {
  const t = r.routes!;
  const text = JSON.stringify({
    cost: bits([r.expectedCost]), bound: r.bound, keys: t.keys, V: bits(t.value), act: [...t.act], actions: t.actions,
    actCost: bits(t.actCost), outStart: [...t.outStart], outTo: [...t.outTo], outProb: bits(t.outProb), goal: [...t.goal],
    nextAct: [...(t.nextAct ?? [])], nextValue: bits(t.nextValue ?? []),
  });
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
};

const solveTwice = (opts: MarkovOptions): { first: string; again: string } => {
  let again: ResolveBuilt | undefined;
  const r = markovFromItem(data, sheet, held, targets, { tolerance: 1e-12, keepRoutes: true, ...opts, onMoves: (m) => { m.moves.keep(); }, onBuilt: (a) => { again = a; } });
  expect(r.feasible).toBe(true);
  expect(again).toBeDefined();
  return { first: digest(r), again: digest(again!(undefined)) };
};

describe('the route table, with finished states and move spellings asked once per build', () => {
  it('is the one drawn before, first solve and solved again, filling free slots on finish', () => {
    const { first, again } = solveTwice({ fillOnFinish: true });
    expect([first, again]).toEqual(['861e289dbddec539', '861e289dbddec539']);
  });
  it('is the one drawn before with the Omen of Whittling and the Fracturing Orb weighed', () => {
    const { first, again } = solveTwice({ fractureOrb: true, splitAtFracture: false });
    expect([first, again]).toEqual(['a78ff731fb0f6c05', 'a78ff731fb0f6c05']);
  });
  it('is the one drawn before for a craft that can start over', () => {
    const { first, again } = solveTwice({ restartCost: 40 });
    expect([first, again]).toEqual(['819f2f7748813931', '819f2f7748813931']);
  });
});
