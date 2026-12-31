import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { bossOmenAllowed, loadPatch, whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { pricesForBase } from './cost.ts';
import { loadPrices } from './loadPrices.ts';
import { createActionSpace } from './markovActions.ts';
import { withFractureOrb } from './markovFracture.ts';
import type { MarkovResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { ReplayReport, ReplayResult } from './markovFromItem.ts';
import type { Dist, McState, McTarget } from './markovState.ts';
import {
  FLAG_JUNK_PREFIX, FLAG_JUNK_SUFFIX, FLAG_NONE, FRAC_FLAGGED_JUNK, FRAC_JUNK_PREFIX, FRAC_JUNK_SUFFIX, decodeState, encodeState,
  fracTarget, sideIndexOf, withFrac,
} from './markovState.ts';

/**
 * The Fracturing Orb in the true cost (2026-11-18): the move, the lock it leaves, and when it is solved.
 * The rule (poe2db): a Rare with at least four mods, one locked at random, never on an item already
 * fractured. Each mod equally likely is the planner's assumption.
 */

const real = loadPatch('data/patches/0.5.0');
const rp = loadPrices('data/patches/0.5.0');
// Spell damage (prefix), cast speed (suffix), cold gain (prefix) — the dedupe test's Wand.
const WAND = ['Wands/WandMoreSpellDamage', 'Wands/IncreasedCastSpeed', 'Wands/DamageGainedAsCold'];

const spaceFor = (prices: Prices = rp, fracture = true) => {
  const base = real.bases.get('Wands')!;
  const list: McTarget[] = WAND.map((id) => {
    const mod = real.mods.get(id)!;
    return { mods: [{ mod, minIndex: 0 }], type: mod.type, fractured: false };
  });
  return createActionSpace({
    data: real, prices: pricesForBase(prices, base), level: 82, pools: base.pools, list,
    side: sideIndexOf(list), desecratable: true, bossTargetable: bossOmenAllowed(base.category),
    ...(fracture ? { fracture: true } : {}),
  });
};
const st = (present: number, jp: number, js: number, flagged = FLAG_NONE, frac = 0): McState =>
  decodeState(withFrac(encodeState(present, 0, jp, js, flagged, 'rare'), frac));
const distOf = (s: McState, currency: string, prices?: Prices): Dist | undefined =>
  spaceFor(prices).actionsOf(s).find((a) => a.action.currency === currency && !('side' in a.action) && !('light' in a.action))?.dist;
const at = (s: McState, frac: number): string => withFrac(encodeState(s.present, s.blocked, s.jp, s.js, s.flagged, 'rare'), frac);

describe('the Fracturing Orb as a move', () => {
  it('locks each of the four mods with the same chance, telling junk from targets', () => {
    const s = st(0b011, 1, 1); // spell damage and cast speed on, a junk prefix and a junk suffix
    const d = distOf(s, 'fracture')!;
    expect(d.size).toBe(4);
    for (const f of [fracTarget(0), fracTarget(1), FRAC_JUNK_PREFIX, FRAC_JUNK_SUFFIX]) expect(d.get(at(s, f) as never)).toBeCloseTo(0.25, 15);
  });

  it('never locks the bone\'s junk mod, nor counts it toward the four (1.0: desecrated mods cannot be fractured)', () => {
    const s = st(0b011, 2, 1, FLAG_JUNK_PREFIX); // five mods, the bone's one of them
    const d = distOf(s, 'fracture')!;
    expect(d.size).toBe(4);
    for (const f of [fracTarget(0), fracTarget(1), FRAC_JUNK_PREFIX, FRAC_JUNK_SUFFIX]) expect(d.get(at(s, f) as never)).toBeCloseTo(0.25, 15);
    expect(d.get(at(s, FRAC_FLAGGED_JUNK) as never)).toBeUndefined();
    // Four mods, the bone's one of them: three can be locked, so the orb cannot be used.
    expect(distOf(st(0b011, 1, 1, FLAG_JUNK_SUFFIX), 'fracture')).toBeUndefined();
    expect(distOf(st(0b011, 1, 1), 'fracture')).toBeDefined();
  });

  it('is not offered under four mods, on a fractured item, unpriced, or excluded', () => {
    expect(distOf(st(0b011, 1, 0), 'fracture')).toBeUndefined();
    expect(distOf(st(0b011, 1, 1, FLAG_NONE, FRAC_JUNK_SUFFIX), 'fracture')).toBeUndefined();
    const { fracturing: _f, ...currency } = rp.currency;
    expect(distOf(st(0b011, 1, 1), 'fracture', { ...rp, currency })).toBeUndefined();
    const excluded = createActionSpace({
      data: real, prices: pricesForBase(rp, real.bases.get('Wands')!), level: 82, pools: real.bases.get('Wands')!.pools,
      list: WAND.map((id) => ({ mods: [{ mod: real.mods.get(id)!, minIndex: 0 }], type: real.mods.get(id)!.type, fractured: false })),
      side: sideIndexOf(WAND.map((id) => ({ mods: [{ mod: real.mods.get(id)!, minIndex: 0 }], type: real.mods.get(id)!.type, fractured: false }))),
      desecratable: false, bossTargetable: true, fracture: true, policy: { excluded: new Set(['fracturing']) },
    });
    expect(excluded.actionsOf(st(0b011, 1, 1)).some((a) => a.action.currency === 'fracture')).toBe(false);
  });
});

describe('a locked state built from its unlocked twin', () => {
  it('has exactly the moves, odds and prices it has built from scratch', () => {
    const space = spaceFor();
    const seen = (defs: readonly { action: unknown; cost: number; dist: ReadonlyMap<string, number>; offer?: number }[]) =>
      defs.map((d) => JSON.stringify([d.action, d.cost, d.offer ?? 1, [...d.dist].sort(([a], [b]) => (a < b ? -1 : 1))]));
    let compared = 0;
    for (const present of [0b001, 0b011, 0b101, 0b111]) {
      for (const [jp, js] of [[0, 1], [1, 0], [1, 1], [2, 1], [1, 2]] as const) {
        for (const flagged of [FLAG_NONE, FLAG_JUNK_PREFIX]) {
          if (flagged === FLAG_JUNK_PREFIX && jp === 0) continue;
          const plain = st(present, jp, js, flagged);
          const twin = space.actionsOf(plain);
          for (const f of [fracTarget(0), fracTarget(1), FRAC_JUNK_PREFIX, FRAC_JUNK_SUFFIX, FRAC_FLAGGED_JUNK]) {
            const s = st(present, jp, js, flagged, f);
            const fresh = space.actionsOf(s);
            expect(seen(space.actionsOf(s, twin))).toEqual(seen(fresh));
            compared += fresh.length;
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(500);
  });
});

describe('the lock it leaves', () => {
  it('an Annulment never takes the locked target, and the lock survives every outcome', () => {
    const s = st(0b011, 1, 1, FLAG_NONE, fracTarget(0));
    const d = distOf(s, 'annul')!;
    expect([...d.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 15);
    expect(d.size).toBe(3);
    for (const [k, p] of d) {
      const t = decodeState(k);
      expect(t.present & 1).toBe(1);
      expect(t.frac).toBe(fracTarget(0));
      expect(p).toBeCloseTo(1 / 3, 15);
    }
  });

  it('an Annulment never takes locked junk: a lone junk prefix stays', () => {
    const s = st(0b011, 1, 1, FLAG_NONE, FRAC_JUNK_PREFIX);
    for (const k of distOf(s, 'annul')!.keys()) expect(decodeState(k).jp).toBe(1);
  });

  it('the Omen of Light cannot take a flagged mod that is also fractured', () => {
    const s = st(0b011, 1, 1, FLAG_JUNK_PREFIX, FRAC_FLAGGED_JUNK);
    const light = spaceFor().actionsOf(s).find((a) => a.action.currency === 'annul' && 'light' in a.action);
    expect(light).toBeUndefined();
  });
});

// A tiny craft where the abstraction is exact (every mod in the pool is a target; no junk can exist), so
// the replay must land on V. Off-tier rolls make removals matter, and a lock protects a good mod.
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
const sheet = (fracturing?: number): Prices => ({
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, ...(fracturing === undefined ? {} : { fracturing }) }, omens: {},
});
function played(r: ReplayReport | undefined): ReplayResult {
  if (!r?.ok) throw new Error(`no replay: ${r ? r.reason : 'absent'}`);
  return r;
}

describe('the Fracturing Orb in a solve', () => {
  it('is weighed only when asked (the top Search effort)', () => {
    const r = markovFromItem(data, sheet(2), whiteItem(base, 100), targets, { restartCost: 50, tolerance: 1e-12 });
    expect([...r.policy.values()].some((a) => a.currency === 'fracture')).toBe(false);
  });

  it('pays where a lock protects the mods already landed, and the replay agrees with V', () => {
    const opts = { restartCost: 50, tolerance: 1e-12, fractureOrb: true, replay: { runs: 20_000, seed: 3 } } as const;
    const without = markovFromItem(data, sheet(), whiteItem(base, 100), targets, opts);
    const withOrb = markovFromItem(data, sheet(2), whiteItem(base, 100), targets, opts);
    expect(withOrb.bound).toBe('exact');
    // Measured 2026-11-18: 716.00 without the orb, 336.68 with it at 2 a use.
    expect(withOrb.expectedCost).toBeLessThan(without.expectedCost * 0.6);
    expect([...withOrb.policy.values()].some((a) => a.currency === 'fracture')).toBe(true);
    expect(withOrb.nodes.some((n) => n.fracturedTarget !== undefined)).toBe(true);
    const r = played(withOrb.replay);
    expect(Math.abs(r.meanCost - withOrb.expectedCost)).toBeLessThan(3 * r.stdErr);
    expect(r.movesPerCraft['fracture'] ?? 0).toBeGreaterThan(0);
  }, 300_000); // Two solves and a 20,000-craft replay: ~10 s here, past 30 s on a loaded CI runner (2026-11-18).

  it('leaves a craft the orb cannot pay on exactly as it was (the gate)', () => {
    // Every finish here costs under the orb's price, so the orb-free solve is the answer, digit for digit.
    const cheap = { ...sheet(1e9) };
    const opts = { restartCost: 50, tolerance: 1e-12, fractureOrb: true } as const;
    const a = markovFromItem(data, sheet(), whiteItem(base, 100), targets, opts);
    const b = markovFromItem(data, cheap, whiteItem(base, 100), targets, opts);
    expect(b.expectedCost).toBe(a.expectedCost);
    expect(b.nodes.length).toBe(a.nodes.length);
    expect('fractureCeiling' in b).toBe(false);
  });

  it('is never played on a start that already holds a fractured mod', () => {
    const held = {
      ...whiteItem(base, 100), rarity: 'rare' as const,
      prefixes: [{ modId: 'A', tierName: 'high', fractured: true }, { modId: 'B', tierName: 'low' }],
      suffixes: [{ modId: 'C', tierName: 'high' }, { modId: 'D', tierName: 'low' }],
    };
    const r = markovFromItem(data, sheet(0), held, targets, { tolerance: 1e-12, fractureOrb: true });
    expect([...r.policy.values()].some((a) => a.currency === 'fracture')).toBe(false);
  });
});

describe('the gate on a plan sent to be checked', () => {
  // A stub solve: the orb-free answer has a ceiling past the orb, so a plain solve would search again.
  const stub = (calls: boolean[], feasibleWithout = true) => (fracture: boolean): MarkovResult => {
    calls.push(fracture);
    return { feasible: fracture || feasibleWithout, bound: 'exact', expectedCost: fracture ? 1 : 2, fractureCeiling: 100 } as unknown as MarkovResult;
  };
  it('a plain solve runs the second solve where the orb could pay', () => {
    const calls: boolean[] = [];
    withFractureOrb(stub(calls), 10, {});
    expect(calls).toEqual([false, true]);
  });
  it('a check reads the plan on the orb\'s lattice too, as a check, and refuses it where the orb is cheaper', () => {
    const calls: boolean[] = [];
    const r = withFractureOrb(stub(calls), 10, { seedOnly: true });
    expect(calls).toEqual([false, true]);
    expect(r.feasible).toBe(false);
  });
  it('a check refuses an orb-free plan where the orb could pay, and certifies one where it cannot', () => {
    const refused = withFractureOrb(stub([]), 10, { seedOnly: true });
    expect(refused.feasible).toBe(false);
    const certified = withFractureOrb(stub([]), 1_000, { seedOnly: true });
    expect(certified.feasible).toBe(true);
    expect(certified.expectedCost).toBe(2);
    expect('fractureCeiling' in certified).toBe(false);
  });
  it('a re-pricing improves on the orb\'s lattice where the orb could pay, and keeps the cheaper', () => {
    const calls: boolean[] = [];
    const r = withFractureOrb(stub(calls), 10, { seedOnly: true, seedImprove: true });
    expect(calls).toEqual([false, true]);
    expect(r.expectedCost).toBe(1);
  });
  it('a check of a plan that plays the orb is read on the orb\'s lattice', () => {
    const calls: boolean[] = [];
    withFractureOrb(stub(calls, false), 10, { seedOnly: true });
    expect(calls).toEqual([false, true]);
  });
});

describe('a plan that plays the orb, sent to be checked', () => {
  it('is certified on its own lattice, past the dense check’s size', () => {
    // A crit Bow from white with the orb: 11,691 states, past the 8,000 the dense check holds. Without the
    // Omen of Whittling, which this is not about: with it the lattice is 236,563 states and two solves of it
    // take minutes (2026-11-18).
    const bow = real.bases.get('Bows')!;
    const top = (id: string): number => {
      const tiers = real.mods.get(id)!.tiers;
      let k = tiers.length - 1;
      while (tiers[k]!.ilvl > 82) k--;
      return k;
    };
    const targets = ['LocalCriticalStrikeChance', 'LocalCriticalStrikeMultiplier', 'LocalIncreasedAttackSpeed', 'LocalPhysicalDamagePercent']
      .map((m) => `Bows/${m}`).map((modId) => ({ modId, minTierIndex: top(modId) }));
    const opts = { solver: 'policy', restartCost: 660, fractureOrb: true, whittling: false } as const;
    const solved = markovFromItem(real, rp, whiteItem(bow, 82), targets, { ...opts, keepRoutes: true });
    expect(solved.bound).toBe('exact');
    expect([...solved.policy.values()].some((a) => a.currency === 'fracture')).toBe(true);
    const checked = markovFromItem(real, rp, whiteItem(bow, 82), targets, { ...opts, seedFrom: solved.routes!, seedOnly: true });
    expect(checked.reason).toBeUndefined();
    expect(checked).toMatchObject({ feasible: true, bound: "exact" });
    expect(checked.expectedCost).toBeCloseTo(solved.expectedCost, 6);
  }, 300_000);
});

describe('the Fracturing Orb with a desecrated target on the item (1.0)', () => {
  // A wand desecrated suffix as the third target: never locked, and not one of the four.
  const des = [...real.mods.values()].find((m) => m.id.startsWith('Wands/') && m.source === 'desecrated' && m.type === 'suffix')!;
  const ids = ['Wands/WandMoreSpellDamage', 'Wands/IncreasedCastSpeed', des.id];
  const space = () => {
    const base = real.bases.get('Wands')!;
    const list: McTarget[] = ids.map((id) => ({ mods: [{ mod: real.mods.get(id)!, minIndex: 0 }], type: real.mods.get(id)!.type, fractured: false }));
    return createActionSpace({
      data: real, prices: pricesForBase(rp, base), level: 82, pools: base.pools, list,
      side: sideIndexOf(list), desecratable: true, bossTargetable: true, fracture: true,
    });
  };
  const frac = (s: McState) => space().actionsOf(s).find((a) => a.action.currency === 'fracture')?.dist;
  it('locks only the fracturable mods, each with the same chance, and needs four of them', () => {
    const s = st(0b111, 1, 1, FLAG_NONE + 3 + 2); // the desecrated target flagged: the bone placed it
    const d = frac(s)!;
    expect(d.size).toBe(4);
    for (const f of [fracTarget(0), fracTarget(1), FRAC_JUNK_PREFIX, FRAC_JUNK_SUFFIX]) expect(d.get(at(s, f) as never)).toBeCloseTo(0.25, 15);
    expect(d.get(at(s, fracTarget(2)) as never)).toBeUndefined();
    // Four mods, one desecrated: only three can be locked, so the orb cannot be used.
    expect(frac(st(0b111, 1, 0, FLAG_NONE + 3 + 2))).toBeUndefined();
  });
});
