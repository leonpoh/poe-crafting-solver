import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import { TABLET_CATEGORY } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';
import type { ReplayReport, ReplayResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import { lockFamily, lockOffered, lockUses, lockValueOf } from './markovLock.ts';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { loadFrozenPrices } from './frozenPrices.ts';


/**
 * Hinekora's Lock in the true cost (markovLock.ts): a move that previews an orb's result, uses the orb only on a
 * result worth it and otherwise plays the next best move. The game emulator plays the same rule against a plan
 * on real data (audit/solveAudit.test.ts); here, the model on a tiny craft whose abstraction is exact.
 */

// Every mod in the pool is a target, so no junk exists and the replay must land on V (markovFracture.test.ts).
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
const sheet = (lock?: number): Prices => ({
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, ...(lock === undefined ? {} : { hinekora_lock: lock }) }, omens: {},
});
const opts = { restartCost: 50, tolerance: 1e-12 } as const;
const locks = (r: { policy: ReadonlyMap<string, { currency: string }> }): number => [...r.policy.values()].filter((a) => a.currency === 'lock').length;
function played(r: ReplayReport | undefined): ReplayResult {
  if (!r?.ok) throw new Error(`no replay: ${r ? r.reason : 'absent'}`);
  return r;
}

describe("Hinekora's Lock: the arithmetic", () => {
  it('pays the Lock, then on each outcome the orb plus what follows or the fallback, whichever is cheaper', () => {
    // Lock 10, orb 3, fallback 20: an outcome worth 5 is used (8), one worth 30 is not (20); the self share is used.
    const q = lockValueOf(10, 3, 0.2, 4, 20, 2, (j) => [0.5, 0.3][j]!, (j) => [5, 30][j]!);
    expect(q).toBeCloseTo(10 + 0.2 * 7 + 0.5 * 8 + 0.3 * 20, 12);
    expect(lockUses(3, 17, 20)).toBe(true); // a tie uses the orb
    expect(lockUses(3, 17.0001, 20)).toBe(false);
  });

  it('tells moves apart as the preview does: by orb and strength, never a Desecration', () => {
    expect(lockFamily({ currency: 'exalt', strength: 'base' } as never)).toBe('exalt:base');
    expect(lockFamily({ currency: 'exalt', strength: 'perfect', side: 'prefix' } as never)).toBe('exalt:perfect');
    expect(lockFamily({ currency: 'desecrate' } as never)).toBeUndefined();
    expect(lockFamily({ currency: 'lock', orb: { currency: 'annul' } } as never)).toBe('annul');
  });

  it('is offered only where it is priced, not excluded, and not on a tablet', () => {
    const start = whiteItem(base, 100);
    expect(lockOffered(sheet(20), start)).toBe(20);
    expect(lockOffered(sheet(), start)).toBeUndefined();
    expect(lockOffered(sheet(0), start)).toBeUndefined();
    expect(lockOffered(sheet(20), start, { excluded: new Set(['hinekora_lock']) })).toBeUndefined();
    expect(lockOffered(sheet(20), { ...start, base: { ...base, category: TABLET_CATEGORY } })).toBeUndefined();
  });
});

describe("Hinekora's Lock in a solve", () => {
  const without = markovFromItem(data, sheet(), whiteItem(base, 100), targets, opts);

  it('leaves a craft the Lock cannot pay on exactly as it was (the gate)', () => {
    // Measured 2026-12-03: 716.00 without a Lock, and the same at 50 or more a Lock.
    for (const price of [1e9, 200]) {
      const r = markovFromItem(data, sheet(price), whiteItem(base, 100), targets, opts);
      expect(r.expectedCost).toBe(without.expectedCost);
      expect(r.nodes.length).toBe(without.nodes.length);
      expect(locks(r)).toBe(0);
      expect('lockCeiling' in r).toBe(false);
    }
  });

  it('is never weighed when turned off', () => {
    const r = markovFromItem(data, sheet(1), whiteItem(base, 100), targets, { ...opts, hinekoraLock: false });
    expect(r.expectedCost).toBe(without.expectedCost);
    expect(locks(r)).toBe(0);
  });

  it('pays where a preview spares a bad roll, never costs more, and the replay agrees with V', () => {
    // Measured 2026-12-03: 623.65 at 20 a Lock, 237.74 at 1.
    let last = without.expectedCost;
    for (const price of [20, 1]) {
      const r = markovFromItem(data, sheet(price), whiteItem(base, 100), targets, { ...opts, replay: { runs: 20_000, seed: 5 } });
      expect(r.bound).toBe('exact');
      expect(r.expectedCost).toBeLessThan(last);
      last = r.expectedCost;
      expect(locks(r)).toBeGreaterThan(0);
      const rp = played(r.replay);
      expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
      expect(rp.movesPerCraft['lock'] ?? 0).toBeGreaterThan(0);
      // The bill: the Lock on a line of its own at its price, the orbs used on theirs, all adding up.
      const lockLine = rp.spendByMove.find((l) => l.action.currency === 'lock')!;
      expect(lockLine.spent / lockLine.count).toBeCloseTo(price, 9);
      expect(rp.spendByMove.reduce((a, l) => a + l.spent, 0)).toBeCloseTo(rp.meanCost, 6);
    }
  }, 300_000);

  it('draws each Lock with its preview rule and its fallback', () => {
    const r = markovFromItem(data, sheet(20), whiteItem(base, 100), targets, opts);
    const node = r.nodes.find((n) => n.action?.currency === 'lock');
    expect(node).toBeDefined();
    const a = node!.action as { currency: 'lock'; else?: { currency: string } };
    expect(a.else).toBeDefined();
    expect(a.else!.currency).not.toBe('lock');
    expect(node!.lockUses!.length).toBeGreaterThan(0);
    expect(Number.isFinite(node!.lockBar!)).toBe(true);
  });
});

describe("Hinekora's Lock on a real craft", () => {
  // Two tier 1 mods on boots, a Lock at 1 ex. The Lock's fallback was valued as if repeated until it moved the item
  // ((cost + s) / (1 − self)), while the plan plays the Lock again after a fallback that leaves the item as it was:
  // the Lock's value disagreed with the plan that plays it, and policy iteration cycled between plans. From a 100 ex
  // base it never settled, and the gate dropped the Lock plan for the plan without it, 61% dearer (2026-12-16).
  const data = loadShippedPatch('data/patches/0.5.0');
  const prices = loadFrozenPrices();
  const boots = data.bases.get('Boots_dex')!;
  const want = ['Boots_dex/MovementVelocity', 'Boots_dex/IncreasedLife'].map((modId) => ({ modId, minTierIndex: data.mods.get(modId)!.tiers.length - 1 }));
  const withLock: Prices = { ...prices, currency: { ...prices.currency, hinekora_lock: 1 } };

  it('settles from a 100 ex base, cheaper than without the Lock, and the replay agrees with V', () => {
    const o = { restartCost: 100, solver: 'policy' } as const;
    const plain = markovFromItem(data, prices, whiteItem(boots, 82), want, o);
    const r = markovFromItem(data, withLock, whiteItem(boots, 82), want, { ...o, replay: { runs: 20_000, seed: 7 } });
    expect(r.bound).toBe('exact');
    expect(locks(r)).toBeGreaterThan(0);
    expect(r.expectedCost).toBeLessThan(0.8 * plain.expectedCost);
    const rp = played(r.replay);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(4 * rp.stdErr);
  }, 300_000);
});
