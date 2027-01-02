import { describe, it, expect } from 'vitest';
import type { ItemState, ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { loadPatch, whiteItem } from '../../engine/src/index.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import type { RouteTable } from './markovRoute.ts';
import type { TierTarget } from './optimize.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { loadPrices } from './loadPrices.ts';
import type { Prices } from './cost.ts';
import { pruneRoutes } from './markovRoutePrune.ts';

const real = loadPatch('data/patches/0.5.0');
const wand = real.bases.get('Wands')!;
const frozen = loadFrozenPrices();
// The live sheet prices the bones, the Echoes omen, the Fracturing Orb and the Omen of Whittling. Every
// assertion compares a solve with the check of its own plan, so whatever the sheet says, both see it.
const live = loadPrices('data/patches/0.5.0');

const XCOLD = 'Wands/DamageGainedAsCold';
const CAST = 'Wands/IncreasedCastSpeed';
const CARVED = 'Wands/Desecrated_WeaponDamageTypePrefix';

const item = (base: ItemBase, rarity: ItemState['rarity']): ItemState => ({ base, level: 82, rarity, prefixes: [], suffixes: [] });

interface Craft {
  readonly name: string;
  readonly prices: Prices;
  readonly start: ItemState;
  readonly targets: readonly TierTarget[];
  readonly opts: MarkovOptions;
}
const CRAFTS: readonly Craft[] = [
  { name: 'a held Rare', prices: frozen, start: item(wand, 'rare'), targets: [{ modId: XCOLD }, { modId: CAST }], opts: {} },
  { name: 'from white, with restart', prices: frozen, start: item(wand, 'normal'),
    targets: [{ modId: XCOLD }, { modId: CAST }], opts: { restartCost: 0.5, solver: 'policy' } },
  { name: 'a desecrated target (an offer, Echoes priced)', prices: live, start: item(wand, 'rare'),
    targets: [{ modId: CARVED }, { modId: CAST }], opts: {} },
  { name: 'with the Fracturing Orb and Whittling', prices: live, start: item(wand, 'normal'),
    targets: [{ modId: XCOLD }, { modId: CAST }, { modId: CARVED }], opts: { restartCost: 0.5, solver: 'policy', fractureOrb: true } },
];

const solved = new Map<string, { routes: RouteTable; cost: number }>();
const solveOf = (c: Craft): { routes: RouteTable; cost: number } => {
  let s = solved.get(c.name);
  if (!s) {
    const r = markovFromItem(real, c.prices, c.start, c.targets, { ...c.opts, keepRoutes: true });
    expect(r.bound).toBe('exact');
    s = { routes: r.routes!, cost: r.expectedCost };
    solved.set(c.name, s);
  }
  return s;
};
const check = (c: Craft, t: RouteTable) => markovFromItem(real, c.prices, c.start, c.targets, { ...c.opts, checkRoute: t });

/** A copy of `t` with one array changed by `edit`. */
const tampered = (t: RouteTable, edit: (c: { value: Float64Array; actCost: Float64Array; outProb: Float64Array; act: Int32Array }) => void): RouteTable => {
  const c = { value: Float64Array.from(t.value), actCost: Float64Array.from(t.actCost), outProb: Float64Array.from(t.outProb), act: Int32Array.from(t.act) };
  edit(c);
  return { ...t, ...c };
};
/** The first state with a move whose index is `i`, after skipping `skip` of them. */
const playing = (t: RouteTable, pred: (i: number) => boolean = () => true): number => {
  for (let i = 0; i < t.keys.length; i++) if (t.act[i]! >= 0 && t.goal[i] === 0 && t.outStart[i + 1]! > t.outStart[i]! && pred(i)) return i;
  throw new Error('no state plays a move');
};

describe('the quick check of a plan solved elsewhere (markovCheckRoute.ts)', () => {
  for (const c of CRAFTS) {
    it(`passes the solve's own plan, at its own cost: ${c.name}`, { timeout: 300_000 }, () => {
      const { routes, cost } = solveOf(c);
      const r = check(c, routes);
      expect(r.routeCheck).toMatchObject({ ok: true });
      expect(r.feasible).toBe(true);
      expect(r.expectedCost).toBeCloseTo(cost, 9);
      // …and the route-only cut a player is handed (routeOnly.ts) passes too.
      const cut = pruneRoutes(routes, []);
      expect(check(c, cut).routeCheck).toMatchObject({ ok: true });
    });
  }

  it('refuses a plan whose cost does not add up, whose prices or odds are not the game\'s, or that plays another move', { timeout: 300_000 }, () => {
    const c = CRAFTS[1]!;
    const { routes: t } = solveOf(c);
    const at = playing(t);
    const reasons = [
      tampered(t, (x) => { x.value[t.restartIdx] = x.value[t.restartIdx]! * 0.9; }),
      tampered(t, (x) => { x.actCost[at] = x.actCost[at]! * 1.01; }),
      tampered(t, (x) => { const e = t.outStart[at]!; x.outProb[e] = x.outProb[e]! * 0.5; }),
      tampered(t, (x) => { x.act[at] = (x.act[at]! + 1) % t.actions.length; }),
      // Every cost halved, so every state's sum still adds up: the prices are what give it away.
      tampered(t, (x) => { x.value.forEach((v, i) => { x.value[i] = v * 0.5; }); x.actCost.forEach((v, i) => { x.actCost[i] = v * 0.5; }); }),
    ].map((bad) => check(c, bad));
    for (const r of reasons) {
      expect(r.routeCheck?.ok).toBe(false);
      expect(r.feasible).toBe(false);
    }
    expect(reasons.map((r) => (r.routeCheck?.ok === false ? r.routeCheck.reason : ''))).toEqual([
      'the plan\'s cost does not add up',
      expect.stringContaining('prices a move wrongly'),
      expect.stringContaining('odds are wrong'),
      expect.any(String),
      expect.stringContaining('prices a move wrongly'),
    ]);
  });

  it('calls a cost that does not add up unproven where the plan never gets there, and passes the plan', { timeout: 300_000 }, () => {
    // An amulet's part 2 was refused, and dropped for everyone, for 810 locked items its plan never makes (2027-01-01).
    const c = CRAFTS[1]!;
    const { routes: t, cost } = solveOf(c);
    const reached = new Set<number>([t.restartIdx]);
    for (const i of reached) for (let e = t.outStart[i]!; e < t.outStart[i + 1]!; e++) reached.add(t.outTo[e]!);
    const off = playing(t, (i) => !reached.has(i));
    const r = check(c, tampered(t, (x) => { x.value[off] = x.value[off]! * 1.5; }));
    expect(r.routeCheck).toMatchObject({ ok: true });
    expect(r.expectedCost).toBeCloseTo(cost, 9);
    expect(r.routeCheck?.ok && r.routeCheck.unproven).toContain(off);
    expect(check(c, t).routeCheck).toMatchObject({ unproven: [] });
    // One the plan does get to is still the whole plan's fault, however far from its start.
    const on = playing(t, (i) => i !== t.restartIdx && reached.has(i));
    expect(check(c, tampered(t, (x) => { x.value[on] = x.value[on]! * 1.5; })).routeCheck).toMatchObject({ ok: false, reason: 'the plan\'s cost does not add up' });
  });

  it('refuses a Desecration\'s kept-offer odds read as one draw\'s', { timeout: 300_000 }, () => {
    const c = CRAFTS[2]!;
    const { routes: t } = solveOf(c);
    const at = playing(t, (i) => t.actions[t.act[i]!]!.currency === 'desecrate' && t.outStart[i + 1]! - t.outStart[i]! > 1);
    const bad = tampered(t, (x) => {
      const a = t.outStart[at]!, b = a + 1;
      [x.outProb[a], x.outProb[b]] = [x.outProb[b]!, x.outProb[a]!];
    });
    expect(check(c, bad).routeCheck).toMatchObject({ ok: false });
  });

  it('refuses a plan for another craft, and never throws on a malformed one', { timeout: 300_000 }, () => {
    const { routes: t } = solveOf(CRAFTS[0]!);
    const other: Craft = { ...CRAFTS[0]!, targets: [{ modId: XCOLD }] };
    expect(check(other, t).routeCheck?.ok).toBe(false);
    const broken = { ...t, outTo: Int32Array.from(t.outTo, (j) => j + t.keys.length) };
    expect(check(CRAFTS[0]!, broken).routeCheck).toMatchObject({ ok: false, reason: 'the plan\'s outcomes are malformed' });
    expect(check(CRAFTS[0]!, { ...t, value: new Float64Array(1) }).routeCheck?.ok).toBe(false);
  });
});

describe('the quick check on a plan that fractures and whittles, solved split at the fracture', () => {
  // markovWhittleAfterFracture.test.ts's craft: targets at level 60 (and one at 30), junk under them.
  const tier = (name: string, ilvl: number, weight: number) => ({ name, ilvl, weight, ranges: [] });
  const mod = (id: string, type: 'prefix' | 'suffix', tiers: ReturnType<typeof tier>[]): Mod => ({ id, source: 'normal', type, family: id, tags: [], text: id, tiers });
  const spread = [tier('low', 1, 6), tier('mid', 40, 2), tier('high', 70, 1)];
  const base: ItemBase = {
    id: 'B', name: 'B', category: 'C',
    pools: {
      normal: { prefixes: ['A', 'B', 'J1', 'J4'], suffixes: ['C', 'J2', 'J3'] },
      desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
    },
  };
  const data: PatchData = {
    patch: 't', bases: new Map([[base.id, base]]),
    mods: new Map([mod('A', 'prefix', [tier('t', 60, 1)]), mod('B', 'prefix', [tier('t', 30, 1)]), mod('J1', 'prefix', spread), mod('J4', 'prefix', spread),
      mod('C', 'suffix', [tier('t', 60, 1)]), mod('J2', 'suffix', spread), mod('J3', 'suffix', spread)].map((m) => [m.id, m])),
  };
  const targets = ['A', 'B', 'C'].map((modId) => ({ modId }));
  const sheet: Prices = {
    currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, chaos_greater: 6, chaos_perfect: 9, fracturing: 3 },
    omens: { OmenofWhittling: 2 },
  };
  const opts: MarkovOptions = { restartCost: 30, tolerance: 1e-12, fractureOrb: true };
  const run = (o: MarkovOptions) => markovFromItem(data, sheet, whiteItem(base, 100), targets, { ...opts, ...o });

  for (const [name, o] of [['every level tracked', {}], ['Whittling only after the fracture', { reachedStateCap: 1500 }]] as const) {
    it(`passes its own plan: ${name}`, { timeout: 300_000 }, () => {
      const r = run({ ...o, keepRoutes: true });
      expect(r.bound).toBe('exact');
      const t = r.routes!;
      expect(t.keys.some((k) => k.includes('|'))).toBe(true);
      expect(t.actions.some((a) => a.currency === 'chaos' && a.whittle === true)).toBe(true);
      const c = run({ checkRoute: pruneRoutes(t, []) });
      expect(c.routeCheck).toMatchObject({ ok: true });
      expect(c.expectedCost).toBeCloseTo(r.expectedCost, 9);
      // A Whittled Chaos played where the plan plays a plain one is not the plan's move.
      const plain = t.actions.findIndex((a) => a.currency === 'chaos' && a.whittle !== true);
      // The package tsconfig checks indexed access and the root lint config does not: the `!` is needed for the first.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
      const at = t.act.findIndex((a) => a >= 0 && t.actions[a]!.currency === 'chaos' && t.actions[a]!.whittle === true);
      if (plain >= 0 && at >= 0) {
        const act = Int32Array.from(t.act); act[at] = plain;
        expect(run({ checkRoute: { ...t, act } }).routeCheck?.ok).toBe(false);
      }
    });
  }
});
