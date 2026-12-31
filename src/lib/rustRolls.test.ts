// The rolls the Rust move building keeps (packages/optimizer-rs/src/adds.rs): a Chaos Orb's, a two-add Exalt's and an
// Alchemy's second half is worked out once per in-between item. They start over when they are full, which no small
// craft reaches at the size they ship with, so here they are full at once. Whether each kept roll is the one the
// TypeScript works out is rustSpaceShadow.test.ts's to check.

import { afterEach, describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { kernelExports } from '../../packages/optimizer/src/rustKernel.ts';
import { setRustMoves, setRustShadow, shadowChecks, shadowFailures } from '../../packages/optimizer/src/rustSpace.ts';
import { markovFromItem } from '../../packages/optimizer/src/markovFromItem.ts';
import type { Prices } from '../../packages/optimizer/src/cost.ts';
import { whiteItem, type ItemBase, type Mod, type PatchData } from '../../packages/engine/src/index.ts';
import { planPrint } from '../../scripts/speed-bench-plan.mts';
import { CASES } from '../../scripts/speed-bench-cases.mts';
import { runSolve } from './solve.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const div = prices.currency.divine!;
const cases = CASES.filter((c) => ['wand-restart', 'wand-held', 'full-bone', 'altered'].includes(c.name));

const solveAll = (): string[] => cases.map((c) => {
  const r = runSolve({ data, prices: c.prices(prices) }, c.req(div)).markov;
  return `${c.name} ${r.expectedCost} ${r.bound} ${JSON.stringify(r.routes ? planPrint(r.routes, r.routes.restartIdx) : undefined)}`;
});

afterEach(() => { setRustMoves(undefined); setRustShadow(false); });

describe('the rolls the Rust keeps', () => {
  it('starting over again and again, they give the same costs, plans and spends, bit for bit', () => {
    expect(cases.length).toBe(4);
    setRustMoves(true);
    const kept = solveAll();
    // Room for a few rolls, then for none: each new roll starts them over.
    for (const room of [60, 0]) {
      const was = kernelExports().space_rolls_room(room);
      try {
        expect(was).toBeGreaterThan(room);
        expect(solveAll(), `room for ${room}`).toEqual(kept);
      } finally {
        kernelExports().space_rolls_room(was);
      }
    }
  }, 300_000);

  it('one item rolled on with and without a mod of unknown level behind it keeps the two apart', () => {
    // Whittling only after the fracture: junk from before it has an unknown level, and so has junk rolled in its place,
    // though the item between the two reads the same as one that never had any (markovWhittleAfterFracture.test.ts's craft).
    const mod = (id: string, type: 'prefix' | 'suffix', tiers: readonly (readonly [number, number])[]): Mod => ({
      id, source: 'normal', type, family: id, tags: [], text: id, tiers: tiers.map(([ilvl, weight]) => ({ name: `t${ilvl}`, ilvl, weight, ranges: [] })),
    });
    const wanted = [[60, 1]] as const, junk = [[1, 6], [40, 2]] as const;
    const mods = [mod('A', 'prefix', wanted), mod('B', 'prefix', wanted), mod('J1', 'prefix', junk),
      mod('C', 'suffix', wanted), mod('J2', 'suffix', junk), mod('J3', 'suffix', junk)];
    const none = { prefixes: [], suffixes: [] };
    const base: ItemBase = { id: 'B', name: 'B', category: 'C', pools: { normal: { prefixes: ['A', 'B', 'J1'], suffixes: ['C', 'J2', 'J3'] }, desecrated: none, essence: none } };
    const small: PatchData = { patch: 't', mods: new Map(mods.map((m) => [m.id, m])), bases: new Map([[base.id, base]]) };
    const sheet: Prices = {
      currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, chaos_greater: 6, chaos_perfect: 9, fracturing: 3 },
      omens: { OmenofWhittling: 2 },
    };
    shadowChecks.clear();
    shadowFailures.length = 0;
    setRustShadow(true);
    const r = markovFromItem(small, sheet, whiteItem(base, 100), ['A', 'B', 'C'].map((modId) => ({ modId })),
      { restartCost: 30, tolerance: 1e-12, fractureOrb: true, whittleAfterFracture: true });
    expect(r.bound).toBe('exact');
    expect(shadowFailures).toEqual([]);
    for (const family of ['chaos', 'whittled chaos', 'moves']) expect(shadowChecks.get(family) ?? 0, family).toBeGreaterThan(0);
  });
});
