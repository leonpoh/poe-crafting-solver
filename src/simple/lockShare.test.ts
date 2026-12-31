import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../packages/engine/src/index.ts';
import { whiteItem } from '../../packages/engine/src/index.ts';
import type { Prices } from '../../packages/optimizer/src/cost.ts';
import { markovFromItem } from '../../packages/optimizer/src/markovFromItem.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { pruneRoutes } from '../../packages/optimizer/src/markovRoutePrune.ts';
import { pack, unpack } from '../lib/pack.ts';

// A plan that plays Hinekora's Lock goes up to the server like any other (the maintainer's call, 2026-12-03). A big
// one is kept as sent, cut to its route and packed (serverCache.ts `sendPlan`, routeOnly.ts), and the next player's
// browser checks it before showing it. Until 2026-12-03 its preview rule was a Map, which packing turned into
// nothing, and the check refused every Lock plan: the plan was dropped for everyone.
const mod = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: [['low', 3], ['high', 1]].map(([name, weight]) => ({ name: name as string, ilvl: 1, weight: weight as number, ranges: [] })),
});
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: { normal: { prefixes: ['A', 'B'], suffixes: ['C', 'D'] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
};
const data: PatchData = {
  patch: 't', mods: new Map([mod('A', 'prefix'), mod('B', 'prefix'), mod('C', 'suffix'), mod('D', 'suffix')].map((m) => [m.id, m])),
  bases: new Map([[base.id, base]]),
};
const targets = ['A', 'B', 'C', 'D'].map((modId) => ({ modId, minTierIndex: 1 }));
const prices: Prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, hinekora_lock: 20 }, omens: {} };
const opts = { restartCost: 50, tolerance: 1e-12, solver: 'policy' } as const;

describe("a shared plan that plays Hinekora's Lock", () => {
  it('survives the trip to the server and back, and the next browser\'s check passes it', () => {
    const solved = markovFromItem(data, prices, whiteItem(base, 100), targets, { ...opts, keepRoutes: true });
    const t = pruneRoutes(solved.routes!, [solved.routes!.restartIdx]);
    expect(t.actions.some((a) => a.currency === 'lock')).toBe(true);
    const back = unpack(pack(t)) as RouteTable;
    expect([...back.lockUsed!]).toEqual([...t.lockUsed!]);
    const checked = markovFromItem(data, prices, whiteItem(base, 100), targets, { ...opts, checkRoute: back });
    expect(checked.routeCheck).toMatchObject({ ok: true });
    expect(checked.expectedCost).toBeCloseTo(solved.expectedCost, 6);
  });
});
