import { describe, it, expect, vi } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import type { ItemState } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { fractureAxisSolver, type MarkovOptions, type MarkovResult, type ResolveBuilt } from './markovFromItem.ts';
import type { PriorMoves } from './markovPriorMoves.ts';
import { Built, fracCodeOf, provenWholeCount, solveSplitAtFracture, type PieceRunnerFactory, type SplitCraft } from './markovSplit.ts';
import { lanesRunner, pieceHost, type LaneEndpoint } from './markovSplitLanes.ts';
import type { StateKey } from './markovState.ts';

/**
 * A split's pass leaves its plans to write until it is known to be the last (`planLater`). The plan written then, and
 * everything solved after a plan that never was, must be what they were when every pass wrote its own: to the last bit.
 */

const data = loadShippedPatch('data/patches/0.5.0');
const base = data.bases.get('Boots_dex_int')!;
const top = (id: string) => ({ modId: id, minTierIndex: data.mods.get(id)!.tiers.length - 1 });
const targets = ['MovementVelocity', 'IncreasedLife', 'FireResistance'].map((x) => top(`Boots_dex_int/${x}`));
const start: ItemState = { base, level: 82, rarity: 'rare', prefixes: [], suffixes: [] };
// The orb cheap enough that the plan locks a mod, so a lock's price moves with starting over's and passes repeat.
const frozen = loadFrozenPrices();
const prices = { ...frozen, currency: { ...frozen.currency, fracturing: 0.1 } };
const solve = fractureAxisSolver({ data, prices, start, targets, whittle: false });
const opts: MarkovOptions = { fractureOrb: true, restartCost: 5, solver: 'policy', keepRoutes: true, tolerance: 1e-12 };

/** Every number by its bits, everything else as it is, getters read. */
const bits = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) => {
  if (ArrayBuffer.isView(x)) return Buffer.from(x.buffer, x.byteOffset, x.byteLength).toString('base64');
  if (x instanceof Map) return [...x];
  return typeof x === 'number' && !Number.isFinite(x) ? String(x) : x;
});
const same = (a: unknown, b: unknown): void => { expect(bits(a) === bits(b)).toBe(true); };

/** `solve`, counting the plans written; with `now`, every solve writes its own at once, as before. */
const counted = (now: boolean) => {
  const n = { solves: 0, written: 0, left: 0 };
  const tell = (r: MarkovResult): MarkovResult => {
    n.solves++;
    const u = r.unwritten;
    if (!u) { n.written++; return r; }
    n.left++;
    return { ...r, unwritten: { ...u, write: () => { n.written++; return u.write(); } } };
  };
  const run = (o: MarkovOptions): MarkovResult => tell(solve({ ...o, planLater: !now && o.planLater === true,
    ...(o.onBuilt ? { onBuilt: (again: ResolveBuilt, bytes: number) => { o.onBuilt!((upper, later) => tell(again(upper, !now && later)), bytes); } } : {}) }));
  return { n, run };
};

describe('a split that writes its plans once', () => {
  it('answers as one that writes them every pass, to the last bit, and writes far fewer', () => {
    const before = counted(true), after = counted(false);
    const plans = provenWholeCount.plans;
    const opened: number[] = [];
    const log = (what: unknown): void => { const m = /^whole plan \((\d+) locked/.exec(String(what)); if (m) opened.push(Number(m[1])); };
    const a = solveSplitAtFracture(before.run, opts), b = solveSplitAtFracture(after.run, opts, log);
    // The pieces' moves and where they land were read off the last pass: the whole plan is handed its own plan, and
    // opens at once nearly every locked state it walks through.
    expect(provenWholeCount.plans).toBe(plans + 2);
    expect(opened[0]).toBeGreaterThan(0.9 * opened.at(-1)!);
    expect(a?.bound).toBe('exact');
    expect(b!.unwritten).toBeUndefined();
    same(b, a);
    // The craft this is about: a plan that locks a mod, more than one pass, Desecration offers in it.
    expect(a!.nodes.some((x) => fracCodeOf(x.key as StateKey) !== 0)).toBe(true);
    expect([...a!.policy.values()].some((m) => m.currency === 'desecrate')).toBe(true);
    expect(after.n.solves).toBe(before.n.solves);
    expect(before.n.written).toBe(before.n.solves);
    expect(after.n.written).toBeLessThan(before.n.written / 2);
  }, 300_000);

  it('solves a piece again where its plan can no longer be written', () => {
    const a = solveSplitAtFracture(solve, opts);
    const spy = vi.spyOn(Built.prototype, 'written');
    let asked = 0;
    // The pieces' plans are lost; the joined solve's (0) is not.
    spy.mockImplementation(function (this: Built, code: number) {
      if (code !== 0) { asked++; return undefined; }
      spy.mockRestore();
      return this.written(code);
    });
    try { same(solveSplitAtFracture(solve, opts), a); } finally { spy.mockRestore(); }
    expect(asked).toBeGreaterThan(1);
  }, 300_000);

  it('has each lane write the plans of the pieces it solved, once', () => {
    const a = solveSplitAtFracture(solve, opts);
    let pieces = 0, plans = 0, got = 0;
    const lane = (craft: SplitCraft): LaneEndpoint => {
      const host = pieceHost(() => craft.data);
      return { post: (m) => { if (m.type === 'piece') pieces++; if (m.type === 'written') plans++; host(m); }, terminate: () => undefined, dead: false };
    };
    const pieceRunner: PieceRunnerFactory = (craft, o) => {
      const r = lanesRunner([lane(craft), lane(craft)], craft, o, 1_000, () => undefined)!;
      return { ...r, written: (specs) => { const out = r.written!(specs); got += out.filter((x) => x?.kind === 'solved' && !x.unwritten).length; return out; } };
    };
    same(solveSplitAtFracture(solve, { ...opts, pieceRunner }, undefined, { data, prices, start, targets, whittle: false }), a);
    expect(plans).toBeGreaterThan(1);
    expect(got).toBe(plans);
    expect(pieces).toBeGreaterThan(2 * plans);
  }, 300_000);
});

describe('a build solved again after a plan left unwritten', () => {
  const open = (later: boolean) => {
    let again: ResolveBuilt | undefined;
    let moves: PriorMoves | undefined;
    const first = solve({ ...opts, keepValues: true, planLater: later, onBuilt: (a) => { again = a; }, onMoves: (m) => { m.moves.keep(); moves = m; } });
    // Each offer's outcome order, which follows its destinations (markovMoves.ts `R_TO`).
    const order = (): string => {
      const s = moves!.moves, all: number[] = [];
      for (let i = 0; i < moves!.keys.length; i++) for (let m = s.firstOf(i), end = m + s.countOf(i); m < end; m++) {
        if (s.offer(m) > 1) for (let j = s.len(m); j < 2 * s.len(m); j++) all.push(s.to(m, j));
      }
      expect(all.length).toBeGreaterThan(0);
      return bits(all);
    };
    return { first, again: again!, order };
  };

  it('starts from the same order of every offer\'s outcomes, and its plan is the same whenever it is written', () => {
    const now = open(false), later = open(true);
    expect(later.first.unwritten).toBeDefined();
    expect(later.first.policy.size).toBe(0);
    expect(later.order()).toBe(now.order());
    expect(later.first.unwritten!.restarts).toBe([...now.first.policy.values()].some((a) => a.currency === 'restart'));
    // Written after another solve of the build, not before it.
    const second = [now.again(undefined), later.again(undefined, true)] as const;
    expect(later.order()).toBe(now.order());
    same(later.first.unwritten!.write(), now.first);
    same(second[1].unwritten!.write(), second[0]);
    expect(later.order()).toBe(now.order());
  }, 300_000);
});

describe('a plan whose route is walked only when read', () => {
  it('still says that locked junk is given up on, where a spare slot could have kept it', () => {
    const spare = { prefixes: 1, suffixes: 1 };
    const r = solve({ ...opts, spare });
    expect(r.nodes.some((x) => x.action?.currency === 'fracture')).toBe(true);
    expect(r.junkLockRestarts).toBe(true);
    // No spare slot, or no move that locks anything: nothing to say.
    expect(solve(opts).junkLockRestarts).toBeUndefined();
    const orbless = fractureAxisSolver({ data, prices: { ...prices, currency: { ...prices.currency, fracturing: 1e9 } }, start, targets, whittle: false });
    expect(orbless({ ...opts, spare }).junkLockRestarts).toBeUndefined();
  }, 300_000);
});
