// A bone on a full item. The game's own text for Desecration: "If modifiers are full then a random modifier is also
// removed." The bone takes the mod off; a Necromancy omen only says which side it lands on, and so which side makes
// room (the maintainer, 2026-12-26). Costs here are worked by hand on a small item whose every number is chosen.

import { afterEach, describe, expect, it } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';
import { auditCraft } from './audit/auditCraft.ts';
import { markovFromItem, type MarkovOptions } from './markovFromItem.ts';
import { foldedOutcomes } from './markovRoute.ts';
import type { StateKey } from './markovState.ts';
import { setRustMoves } from './rustSpace.ts';
import { setRustSolve } from './rustSolve.ts';

const mod = (id: string, type: 'prefix' | 'suffix', source: 'normal' | 'desecrated' = 'normal'): Mod => ({
  id, source, type, family: `F${id}`, tags: source === 'desecrated' ? ['kurgal_mod'] : [], text: id,
  tiers: [{ name: 't1', ilvl: 1, weight: 100, ranges: [] }],
});

/** A wand holding one prefix and `suffixes` suffixes, from the pools given. */
const world = (suffixes: number, mods: readonly Mod[]): { data: PatchData; base: ItemBase } => {
  const ids = (source: string, type: string): string[] => mods.filter((m) => m.source === source && m.type === type).map((m) => m.id);
  const pool = (source: string) => ({ prefixes: ids(source, 'prefix'), suffixes: ids(source, 'suffix') });
  const base = {
    id: 'W', name: 'W', category: 'Wands', limits: { prefixes: 1, suffixes, crafted: 1 },
    pools: { normal: pool('normal'), desecrated: pool('desecrated'), essence: { prefixes: [], suffixes: [] } },
  } as unknown as ItemBase;
  return { base, data: { patch: 't', mods: new Map(mods.map((m) => [m.id, m])), bases: new Map([['W', base]]) } };
};
const on = (base: ItemBase, prefixes: string[], suffixes: string[], fractured?: string): ItemState => {
  const put = (modId: string) => ({ modId, tierName: 't1', ...(modId === fractured ? { fractured: true as const } : {}) });
  return { base, level: 100, rarity: 'rare', prefixes: prefixes.map(put), suffixes: suffixes.map(put) };
};
const MODS = [mod('JP', 'prefix'), mod('NP', 'prefix'), mod('DP', 'prefix', 'desecrated'), mod('NS', 'suffix'), mod('NT', 'suffix')];
const SINISTRAL = 'OmenofSinistralNecromancy';
const sheet = (omens: Record<string, number> = {}): Prices => (({ currency: { desecrate: 1 }, omens }));
const opts = (spareS: number): MarkovOptions =>
  ({ tolerance: 1e-12, restartCost: 10, spare: { prefixes: 0, suffixes: spareS }, maxNodes: 100, keepRoutes: true } as MarkovOptions);

/** The same with no new base to buy: only the bone can help. */
const noRestart: MarkovOptions = (({ restartCost: _none, ...rest }) => rest)(opts(1));
const kernels = [['Rust', true], ['TypeScript', false]] as const;
afterEach(() => { setRustMoves(true); setRustSolve(true); });

describe.each(kernels)('a bone on a full item (%s)', (_name, rust) => {
  const solve = (data: PatchData, prices: Prices, start: ItemState, o: MarkovOptions) => {
    setRustMoves(rust); setRustSolve(rust);
    return markovFromItem(data, prices, start, [{ modId: 'NP' }], o);
  };

  it('takes any mod off a full item, then shows three', () => {
    // One prefix and one suffix, both junk. The prefix goes half the time and all three prefixes are then offered, NP
    // among them; otherwise the suffix goes, a suffix comes back and the item starts over: V = 1 + 1/2 (10 + V) = 12.
    const { data, base } = world(1, MODS);
    const r = solve(data, sheet(), on(base, ['JP'], ['NS']), opts(1));
    expect(r.expectedCost).toBeCloseTo(12, 9);
  });

  it('with a Necromancy omen takes it off that side, though only that side is full', () => {
    // Bone 1 + omen 2, and the only prefix goes: NP is offered every time. A free suffix slot changes nothing.
    for (const caps of [1, 2]) {
      const { data, base } = world(caps, MODS);
      const r = solve(data, sheet({ [SINISTRAL]: 2 }), on(base, ['JP'], ['NS']), opts(caps));
      expect(r.expectedCost).toBeCloseTo(3, 9);
      expect(r.nodes[0]!.action).toMatchObject({ currency: 'desecrate', side: 'prefix' });
    }
  });

  it('with no omen removes nothing while a side has room', () => {
    // The prefix is full and a suffix is free: the bone lands on the suffix, so NP can never come this way.
    const { data, base } = world(2, MODS);
    expect(solve(data, sheet(), on(base, ['JP'], ['NS']), opts(2)).feasible).toBe(false);
  });

  it('never takes a fractured mod', () => {
    // The junk prefix is locked on: with the omen nothing can come off, and without it only the suffix can.
    const { data, base } = world(1, MODS);
    expect(solve(data, sheet({ [SINISTRAL]: 2 }), on(base, ['JP'], ['NS'], 'JP'), noRestart).feasible).toBe(false);
  });

  it('is not offered on an item that already holds a desecrated mod', () => {
    const { data, base } = world(1, MODS);
    expect(solve(data, sheet({ [SINISTRAL]: 2 }), on(base, ['DP'], ['NS']), noRestart).feasible).toBe(false);
  });

  it('reads as one move, its outcomes adding to 1 and none of them half-done', () => {
    const { data, base } = world(1, MODS);
    const r = solve(data, sheet(), on(base, ['JP'], ['NS']), opts(1));
    expect(r.nodes.every((n) => !n.key.startsWith('!'))).toBe(true);
    const t = r.routes!;
    const out = foldedOutcomes(t, t.keys.indexOf(r.nodes.find((n) => n.isStart)!.key as StateKey));
    expect(out.prob.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(out.to.some((i) => t.goal[i] === 1)).toBe(true);
    expect(out.prob[out.to.findIndex((i) => t.goal[i] === 1)]).toBeCloseTo(0.5, 12);
  });

  it('is proven by the quick check and re-costed at other prices, on the same plan', () => {
    const { data, base } = world(1, MODS);
    const start = on(base, ['JP'], ['NS']);
    const r = solve(data, sheet(), start, opts(1));
    const t = r.routes!;
    expect(solve(data, sheet(), start, { ...opts(1), checkRoute: t }).routeCheck).toMatchObject({ ok: true });
    // The bone at 2: V = 2 + 1/2 (10 + V) = 14.
    const dear = { currency: { desecrate: 2 }, omens: {} } as unknown as Prices;
    const re = solve(data, dear, start, { ...opts(1), checkRoute: t, recostRoute: true }).routeCheck!;
    if (!re.ok) throw new Error(re.reason);
    expect(re.recost!.value[t.keys.indexOf(r.nodes.find((n) => n.isStart)!.key as StateKey)]).toBeCloseTo(14, 9);
    // A plan that claims the removal is free of its bone is refused.
    const cheap = { ...t, actCost: t.actCost.map(() => 0) };
    expect(solve(data, sheet(), start, { ...opts(1), checkRoute: cheap }).routeCheck!.ok).toBe(false);
  });

  it('is played by the game emulator at the cost and odds the plan says', () => {
    setRustMoves(rust); setRustSolve(rust);
    const { data, base } = world(1, MODS);
    const a = auditCraft(data, sheet(), on(base, ['JP'], ['NS']), [{ modId: 'NP' }], { runs: 20_000, seed: 3, solve: opts(1) });
    expect(a.refused).toBeUndefined();
    expect(a.odds.flatMap((o) => o.impossible)).toEqual([]);
    expect(Math.abs(a.z)).toBeLessThan(4);
  });
});
