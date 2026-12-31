import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { ActionDef, McAction } from './markovActions.ts';
import { lockRealized } from './markovCheckLock.ts';
import type { RouteTable } from './markovRoute.ts';
import type { StateKey } from './markovState.ts';
import { routeFrom } from './markovRoute.ts';
import { pruneRoutes } from './markovRoutePrune.ts';

/**
 * A plan that plays Hinekora's Lock, checked where it is read (markovCheckLock.ts): so it can be shared like any
 * other plan (the maintainer's call, 2026-12-03). Before, the quick check refused every Lock plan, so a shared
 * one was refused by the next player's browser and dropped for everyone.
 */

// The tiny craft of markovLock.test.ts: every mod a target, two tiers, so a preview often spares a bad roll.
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
const sheet = (lock: number, exalt = 3): Prices => ({
  currency: { transmute: 1, augment: 1, regal: 2, exalt, annul: 4, chaos: 5, hinekora_lock: lock }, omens: {},
});
const opts: MarkovOptions = { restartCost: 50, tolerance: 1e-12, solver: 'policy' };
const start = whiteItem(base, 100);
const run = (p: Prices, o: MarkovOptions) => markovFromItem(data, p, start, targets, { ...opts, ...o });
const lockRows = (t: RouteTable): number[] => {
  const out: number[] = [];
  for (let i = 0; i < t.keys.length; i++) if (t.act[i]! >= 0 && t.actions[t.act[i]!]!.currency === 'lock') out.push(i);
  return out;
};

describe("a plan that plays Hinekora's Lock, checked where it is read", () => {
  const solved = run(sheet(20), { keepRoutes: true });
  const full = solved.routes!;
  // The route the server keeps and hands out (routeOnly.ts): cut to what the plan reaches.
  const t = pruneRoutes(full, [full.restartIdx]);

  it('is a plan that plays the Lock, and every field of its table goes over the wire (no Map)', () => {
    expect(solved.bound).toBe('exact');
    expect(lockRows(t).length).toBeGreaterThan(0);
    expect(Object.values(t).some((v) => v instanceof Map)).toBe(false);
    expect(t.lockUsed).toBeInstanceOf(Uint8Array);
    expect(t.lockUsed!.length).toBe(t.outTo.length);
  });

  it('passes the quick check, at its own cost', () => {
    const c = run(sheet(20), { checkRoute: t });
    expect(c.routeCheck).toMatchObject({ ok: true });
    expect(c.expectedCost).toBeCloseTo(solved.expectedCost, 6);
  });

  it('draws the same preview rule from the cut table as from the whole one', () => {
    const uses = (tb: RouteTable) =>
      new Map(routeFrom(tb, tb.restartIdx).nodes.filter((n) => n.lockUses).map((n) => [n.key, [...n.lockUses!].sort()]));
    const whole = uses(full);
    expect(whole.size).toBeGreaterThan(0);
    expect(uses(t)).toEqual(whole);
  });

  it('refuses a Lock plan whose preview rule, fallback or price is not the game\'s', () => {
    const i = lockRows(t)[0]!;
    // A preview outcome said used that the plan's odds treat as turned down (or the reverse).
    const flipped = Uint8Array.from(t.lockUsed!);
    const e = t.outStart[i]!;
    flipped[e] = flipped[e] === 1 ? 0 : 1;
    expect(run(sheet(20), { checkRoute: { ...t, lockUsed: flipped } }).routeCheck?.ok).toBe(false);
    // A fallback of the orb's own family: after a bad preview that orb would show the same result again.
    const a = t.actions[t.act[i]!]! as Extract<McAction, { currency: 'lock' }>;
    const sameFamily = t.actions.map((x, k) => (k === t.act[i] ? { ...a, else: a.orb } : x));
    expect(run(sheet(20), { checkRoute: { ...t, actions: sameFamily } }).routeCheck?.ok).toBe(false);
    // No fallback, where the plan turns a preview down.
    const { else: _else, ...bare } = a;
    const noElse = t.actions.map((x, k) => (k === t.act[i] ? bare : x));
    expect(run(sheet(20), { checkRoute: { ...t, actions: noElse } }).routeCheck?.ok).toBe(false);
    // The Lock priced otherwise than the sheet.
    expect(run(sheet(25), { checkRoute: t }).routeCheck?.ok).toBe(false);
    // A sheet with no Lock price: the move is not on offer.
    const unpriced: Prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5 }, omens: {} };
    expect(run(unpriced, { checkRoute: t }).routeCheck?.ok).toBe(false);
  });

  it('is re-costed at another day\'s prices, its preview rule kept, and the re-costed table checks', () => {
    const same = run(sheet(20), { checkRoute: t, recostRoute: true });
    expect(same.routeCheck?.ok).toBe(true);
    expect(same.expectedCost).toBeCloseTo(solved.expectedCost, 6);
    const today = sheet(30, 4);
    const again = run(today, { checkRoute: t, recostRoute: true });
    const rc = again.routeCheck!;
    if (!rc.ok || !rc.recost) throw new Error(`no re-cost: ${rc.ok ? 'no table' : rc.reason}`);
    expect(again.bound).toBe('upper');
    expect(again.expectedCost).toBeGreaterThan(solved.expectedCost);
    expect(again.expectedCost).toBeGreaterThanOrEqual(run(today, {}).expectedCost * (1 - 1e-9));
    const verdict = run(today, { checkRoute: { ...t, value: rc.recost.value, actCost: rc.recost.actCost } });
    expect(verdict.routeCheck).toMatchObject({ ok: true });
    expect(verdict.expectedCost).toBeCloseTo(again.expectedCost, 9);
  });

  it('is proved by the solve server\'s check of a sent plan (`seedOnly`), with no search', () => {
    const checked = run(sheet(20), { seedFrom: full, seedOnly: true });
    expect(checked.reason ?? 'ok').toBe('ok');
    expect(checked.feasible).toBe(true);
    expect(checked.bound).toBe('exact');
    expect(checked.expectedCost).toBeCloseTo(solved.expectedCost, 6);
    expect([...checked.policy.values()].some((x) => x.currency === 'lock')).toBe(true);
  });
});

describe("a Lock row's arithmetic, read as the game's (lockRealized)", () => {
  const orb = { currency: 'exalt', strength: 'base' } as McAction;
  const chaos = { currency: 'chaos' } as McAction;
  // Lock 10, orb 3 landing g (0.6, used) or b (0.4, turned down); the fallback 5 landing c.
  const lockDef = { action: { currency: 'lock', orb } as McAction, cost: 3, dist: new Map([['g', 0.6], ['b', 0.4]]), lock: 10 } as unknown as ActionDef;
  const fbDef = { action: chaos, cost: 5, dist: new Map([['c', 1]]) } as unknown as ActionDef;
  const row = (fallback: McAction | undefined, used: ReadonlySet<string> = new Set(['g'])) => lockRealized({
    want: { currency: 'lock', orb, ...(fallback ? { else: fallback } : {}) } as Extract<McAction, { currency: 'lock' }>,
    find: (a) => (a.currency === 'lock' ? { def: lockDef, exact: true } : { def: { ...fbDef, action: a }, exact: true }),
    realize: (def) => ({ dist: def.dist, cost: def.cost, rerolls: false}),
    used: used as ReadonlySet<StateKey>,
  });

  it('pays the Lock, the orb on what it uses, and the fallback on the rest', () => {
    const r = row(chaos);
    if (typeof r === 'string') throw new Error(r);
    expect(r.cost).toBeCloseTo(10 + 3 * 0.6 + 0.4 * 5, 12);
    expect([...r.dist]).toEqual([['g', 0.6], ['c', 0.4]]);
  });

  it('refuses a fallback the preview does not allow, a missing one, and a use the orb cannot show', () => {
    // The orb's own family: after a bad preview it would show the same result again, not fresh odds.
    expect(row({ currency: 'exalt', strength: 'base', side: 'prefix' })).toMatch(/fallback/);
    expect(row({ currency: 'lock', orb: chaos } as McAction)).toMatch(/fallback/);
    expect(row({ currency: 'restart', cost: 1 })).toMatch(/fallback/);
    expect(row(undefined)).toMatch(/no move to play instead/);
    expect(row(chaos, new Set(['g', 'x']))).toMatch(/cannot show/);
    // Every result used: no fallback needed.
    expect(typeof row(undefined, new Set(['g', 'b']))).toBe('object');
  });
});
