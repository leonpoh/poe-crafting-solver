import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { fractureAxisSolver, type MarkovOptions, type MarkovResult } from './markovFromItem.ts';
import { fracCodeOf, solveSplitAtFracture } from './markovSplit.ts';
import { PriorBuilds, copyMoves, type CopyScratch, type PriorMoves } from './markovPriorMoves.ts';
import { LOCK_OFFER, moveStore, type MoveIn, type MoveStore } from './markovMoves.ts';
import { WEIGHTED_POOL } from './markovOffer.ts';
import type { Envelope } from './markovEnvelope.ts';
import type { StateKey } from './markovState.ts';

/**
 * The split's whole plan (markovSplit.ts step 5) copies each state's moves off the builds made before it (the
 * passes' kept builds, then the round before) rather than build them again (markovPriorMoves.ts, 2026-12-08). The
 * same moves, numbered as a fresh build numbers them: every field of the answer the same to the last bit as the
 * split whose whole plan builds every move afresh (its `solve` handed no prior builds).
 */

const mod = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: [['low', 3], ['high', 1]].map(([name, weight]) => ({ name: name as string, ilvl: 1, weight: weight as number, ranges: [] })),
});
const ids: [string, 'prefix' | 'suffix'][] = [['A', 'prefix'], ['B', 'prefix'], ['J', 'prefix'], ['C', 'suffix'], ['D', 'suffix'], ['K', 'suffix']];
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: {
    normal: { prefixes: ['A', 'B', 'J'], suffixes: ['C', 'D', 'K'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = { patch: 't', mods: new Map(ids.map(([id, t]) => [id, mod(id, t)])), bases: new Map([[base.id, base]]) };
const targets = ['A', 'B', 'C', 'D'].map((modId) => ({ modId, minTierIndex: 1 }));

/** Every field, typed arrays and Maps element by element, -0 told apart; `canon` compared by what it reads. */
const plain = (r: MarkovResult): unknown => {
  const { plainValues, policy, ...rest } = r;
  const arr = (a: ArrayLike<number>): unknown[] => Array.from(a, (v) => Object.is(v, -0) ? 'neg0' : v);
  const routes = rest.routes ? Object.fromEntries(Object.entries(rest.routes).map(([k, v]) => [k, ArrayBuffer.isView(v) ? arr(v as unknown as ArrayLike<number>) : v])) : undefined;
  const pn = rest.policyNext ? { keys: [...rest.policyNext.keys], start: arr(rest.policyNext.start), to: arr(rest.policyNext.to) } : undefined;
  return { ...rest, policy: [...policy], ...(routes ? { routes } : {}), ...(pn ? { policyNext: pn } : {}),
    ...(plainValues ? { keys: [...plainValues.keys], V: arr(plainValues.V),
      canon: plainValues.canon ? plainValues.keys.map((k) => plainValues.canon!(k)) : 'none' } : {}) };
};

/**
 * The split; with `fresh`, every solve's prior builds taken away (so step 5 builds every move afresh). Counts the
 * whole-plan solves handed prior builds, and checks each lets them go once built.
 */
const run = (prices: Prices, opts: MarkovOptions, fresh: boolean): { r: MarkovResult | undefined; copied: number; opened: number[] } => {
  const solve = fractureAxisSolver({ data, prices, start: whiteItem(base, 100), targets, whittle: false });
  let copied = 0;
  const opened: number[] = [];
  const log = (what: unknown): void => {
    const m = /^whole plan \((\d+) locked/.exec(String(what));
    if (m) opened.push(Number(m[1]));
  };
  const r = solveSplitAtFracture((o) => {
    if (fresh) { const { priorMoves: _p, ...rest } = o; return solve(rest); }
    const had = o.priorMoves?.builds.length ?? 0;
    if (had > 0) copied++;
    const out = solve(o);
    if (had > 0) expect(o.priorMoves!.builds.length).toBe(0);
    return out;
  }, opts, log);
  return { r, copied, opened };
};

describe('the whole plan copying moves off the builds before it', () => {
  const prices: Prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, fracturing: 2, hinekora_lock: 30 }, omens: {} };
  for (const [name, opts] of [
    ['starting over', { tolerance: 1e-12, fractureOrb: true, restartCost: 400, keepRoutes: true }],
    ['starting over cheap, values kept', { tolerance: 1e-12, fractureOrb: true, restartCost: 50, keepRoutes: true, keepValues: true }],
    ['starting over dear', { tolerance: 1e-12, fractureOrb: true, restartCost: 1500, keepRoutes: true }],
    ['with a play-out', { tolerance: 1e-12, fractureOrb: true, restartCost: 400, replay: { runs: 200, seed: 3 } }],
    ['with the Lock', { tolerance: 1e-12, fractureOrb: true, restartCost: 400, keepRoutes: true, lockPrice: 30 }],
    ['with a small move budget', { tolerance: 1e-12, fractureOrb: true, restartCost: 400, keepRoutes: true, moveByteBudget: 400_000 }],
  ] as const satisfies readonly (readonly [string, MarkovOptions])[]) {
    it(`is the fresh build's answer to the last bit (${name})`, () => {
      const fresh = run(prices, opts, true);
      const read = run(prices, opts, false);
      // The craft this is about: a plan that fractures, so the whole plan opens locked states, built from priors.
      expect(fresh.opened.length).toBeGreaterThan(0);
      expect(fresh.opened[0]).toBeGreaterThan(0);
      expect(read.opened).toEqual(fresh.opened);
      expect(read.copied).toBe(read.opened.length);
      expect(fresh.r).toBeDefined();
      expect(fresh.r!.bound).toBe('exact');
      expect(Object.is(read.r!.expectedCost, fresh.r!.expectedCost)).toBe(true);
      expect(plain(read.r!)).toEqual(plain(fresh.r!));
    }, 300_000);
  }
});

/**
 * One build copying off another directly: the unlocked part's build copied into the whole lattice's (step 5's
 * first round), and a whole lattice's into the same lattice again (a later round). With Hinekora's Lock and its
 * moves (their pool is the state's own number, set again on copy).
 */
describe('a build copying moves off another build of the same craft', () => {
  // With the Omen of Whittling: a lattice without it is numbered in one fixed order, whatever is seeded first.
  const prices: Prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, fracturing: 2, hinekora_lock: 30 }, omens: { OmenofWhittling: 20 } };
  const solve = fractureAxisSolver({ data, prices, start: whiteItem(base, 100), targets, whittle: true });
  const env = (only: (k: StateKey) => boolean): Envelope => ({ members: new Set(), depth: 0, follow: () => undefined, only, upper: () => undefined });
  for (const [name, extra] of [
    ['with the Lock', { lockPrice: 30 }],
    ['without the Lock', {}],
    ['no tolerance given', {}],
  ] as const satisfies readonly (readonly [string, MarkovOptions])[]) {
    it(`gives the fresh build's answer to the last bit (${name})`, () => {
      // (With no tolerance the solve reads its cheapest move for one: copied moves count there too.)
      const opts: MarkovOptions = { fractureOrb: true, restartCost: 400, keepRoutes: true, keepValues: true, ...extra,
        ...(name === 'no tolerance given' ? {} : { tolerance: 1e-12 }) };
      let unlocked: PriorMoves | undefined;
      solve({ ...opts, envelope: env((k) => fracCodeOf(k) === 0), onMoves: (m) => { m.moves.keep(); unlocked = m; } });
      expect(unlocked).toBeDefined();
      let whole: PriorMoves | undefined;
      const fresh = solve({ ...opts, envelope: env(() => true), onMoves: (m) => { m.moves.keep(); whole = m; } });
      expect(fresh.bound).toBe('exact');
      // The unlocked part left locked states unopened (built fresh here); the whole lattice none.
      expect(unlocked!.unopened.some((u) => u === 1)).toBe(true);
      expect(whole!.unopened.every((u) => u === 0)).toBe(true);
      if (name === 'with the Lock') {
        // The craft this is about: Lock moves held, at locked and unlocked states.
        let locks = 0;
        for (let i = 0; i < whole!.keys.length; i++) {
          const f = whole!.moves.firsts()[i]!;
          for (let m = f; f >= 0 && m < f + whole!.moves.countOf(i); m++) if (whole!.moves.action(m).currency === 'lock') locks++;
        }
        expect(locks).toBeGreaterThan(0);
      }
      const fromUnlocked = solve({ ...opts, envelope: env(() => true), priorMoves: new PriorBuilds([unlocked!]) });
      expect(plain(fromUnlocked)).toEqual(plain(fresh));
      whole!.moves.keep(); // (each `PriorBuilds` lets it go once: it is read twice here)
      const fromWhole = solve({ ...opts, envelope: env(() => true), priorMoves: new PriorBuilds([whole!]) });
      expect(plain(fromWhole)).toEqual(plain(fresh));
      // Numbered another way (the locked states seeded first, as step 5 seeds the ones its plan walks through): each
      // copied destination, and a Lock move's own state, numbered again.
      const seeded: Envelope = { ...env(() => true), seeds: whole!.keys.filter((k) => fracCodeOf(k) !== 0).reverse() };
      const freshSeeded = solve({ ...opts, envelope: seeded });
      const copiedSeeded = solve({ ...opts, envelope: seeded, priorMoves: new PriorBuilds([whole!]) });
      expect(freshSeeded.bound).toBe('exact');
      expect(plain(copiedSeeded)).toEqual(plain(freshSeeded));
    }, 300_000);
  }
});

/** The store's rows themselves: a table of odds is hashed once per build it is copied into, then taken by its place (2026-12-25). */
describe('the rows copied off another build', () => {
  const order: StateKey[] = ['s0', 's1', 's2', 's3'] as StateKey[];
  // A weighted offer's block (markovOffer.ts `atomBlock`): one mod with two outcomes, then one scenario dropping it.
  const block = [1, 1, 0.5, 0, 2, 0, 0.25, 1, 0.75, 1, 1, 0, 0, 0, 0, 1, 0, 0.5, 0.125, 0.0625];
  const move = (to: number[], odds: number[], more: Partial<MoveIn> = {}): { to: number[]; odds: number[]; more: Partial<MoveIn> } => ({ to, odds, more });
  const weighted = { offer: 3, pool: WEIGHTED_POOL, extra: block.length, action: { currency: 'desecrate' } } as const;
  // Per state: tables met again in the same state, in a later one, and only in the last; the same odds with and without a block.
  const states = [
    [move([1, 2], [0.25, 0.75]), move([2, 3], [0.25, 0.75]), move([3], [1])],
    [move([3, 0], [0.5, 0.5], weighted), move([0, 2], [0.5, 0.5])],
    [move([0, 1], [0.5, 0.5], weighted), move([1, 3], [0.25, 0.75]), move([], [])],
    [move([2, 1], [0.75, 0.25], { selfAt: 1, selfProb: 0.125 }), move([0], [1]), move([1, 0], [0.5, 0.5], weighted)],
  ];
  const store = (seq: readonly number[], number: (i: number) => number, counts: number[] = []): MoveStore => {
    const s = moveStore();
    seq.forEach((i, row) => {
      const to: number[] = [], prob: number[] = [];
      const list = states[i]!.map((m): MoveIn => {
        const from = to.length;
        const extra = m.more.extra ?? 0;
        to.push(...m.to.map(number), ...Array.from({ length: extra }, () => -1));
        prob.push(...m.odds, ...(extra > 0 ? block : []));
        return { action: { currency: 'annul' }, cost: 3 + i, selfProb: 0, selfAt: -1, offer: 1, rerollCost: Infinity, pool: 0, extra: 0, ...m.more, from, end: from + m.to.length };
      });
      counts.push(s.addState(list, Int32Array.from(to), Float64Array.from(prob), true));
      s.hold(row, s.firstAdded(), list.length);
    });
    s.seal(() => { throw new Error('every state is held'); });
    return s;
  };

  it('are the rows of a fresh build, to the last number, and no table is stored twice', () => {
    const from = store([0, 1, 2, 3], (i) => i);
    const prior: PriorMoves = { keys: order, idx: new Map(order.map((k, i) => [k, i])), moves: from, unopened: new Uint8Array(4) };
    // The new build numbers the states the other way round.
    const seq = [3, 2, 1, 0];
    const number = (i: number): number => 3 - i;
    const counts: number[] = [];
    const fresh = store(seq, number, counts);
    const copied = moveStore();
    const scratch: CopyScratch = { to: new Int32Array(1), prob: new Float64Array(1) };
    const counted: number[] = [];
    seq.forEach((i, row) => {
      const c = copyMoves([prior], order[i]!, (k) => number(order.indexOf(k)), row, scratch)!;
      counted.push(copied.addCopied(c));
      copied.hold(row, copied.firstAdded(), c.count);
    });
    expect(copied.size()).toBe(fresh.size());
    expect(copied.rows[0]).toEqual(fresh.rows[0]);
    expect(copied.mi[0]).toEqual(fresh.mi[0]);
    expect(copied.out[0]).toEqual(fresh.out[0]);
    expect(copied.odds[0]).toEqual(fresh.odds[0]);
    expect(Array.from({ length: copied.size() }, (_, m) => copied.actionKey(m))).toEqual(Array.from({ length: fresh.size() }, (_, m) => fresh.actionKey(m)));
    // What each state counts against the move budget is the fresh build's too: a table met before adds nothing.
    expect(counted).toEqual(counts);
  });

  /**
   * Many states of a few kinds of move, as a craft's are: once a kind has been copied, the next move of it is a number and
   * its destinations (`addCopied`, 2026-12-29). Enough of them that the rows and the destinations each pass their first
   * chunks, and the module's memory grows (moving every view of it, both stores') while states are being copied.
   */
  for (const inRust of [false, true]) it(`are a fresh build's over many states of a few kinds (${inRust ? 'in the module' : 'in plain buffers'})`, () => {
    let seed = 7;
    const rnd = (n: number): number => { seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 | 0; return ((seed ^ (seed >>> 13)) >>> 0) % n; };
    const N = 9_000;
    interface Kind { readonly odds: readonly number[]; readonly more: Partial<MoveIn>; readonly lock?: true }
    const kinds: Kind[] = Array.from({ length: 60 }, (_, k) => {
      const len = k % 7 === 0 ? 0 : 1 + rnd(k % 10 === 1 ? 40 : 6);
      const odds = Array.from({ length: len }, (_x, j) => (1 + ((k >> 1) + j) % 5) / 16);
      const action = { currency: k % 13 === 0 ? 'restart' : k % 2 ? 'annul' : 'chaos' } as MoveIn['action'];
      if (len > 0 && k % 5 === 0) return { odds, more: { action, offer: LOCK_OFFER, rerollCost: 30 }, lock: true };
      if (len > 0 && k % 5 === 1) return { odds, more: { action, offer: 3, pool: k % 3 === 0 ? 9 : 0 } };
      return { odds, more: { action, cost: k % 13 === 0 ? 0.5 : 1 + (k % 4), selfProb: k % 3 === 0 ? 0.25 : 0, selfAt: k % 3 === 0 ? 0 : -1 } };
    });
    const picks = Array.from({ length: N }, () => Array.from({ length: rnd(12) }, () => { const k = kinds[rnd(kinds.length)]!; return { k, to: k.odds.map(() => rnd(N)) }; }));
    const build = (seq: readonly number[], number: (i: number) => number, counts: number[]): MoveStore => {
      const s = moveStore(inRust);
      seq.forEach((i, row) => {
        const to: number[] = [], prob: number[] = [];
        const list = picks[i]!.map(({ k, to: lands }): MoveIn => {
          const from = to.length;
          to.push(...lands.map(number)); prob.push(...k.odds);
          return { action: { currency: 'annul' }, cost: 3, selfProb: 0, selfAt: -1, offer: 1, rerollCost: Infinity, extra: 0, pool: 0,
            ...k.more, ...(k.lock ? { pool: number(i) } : {}), from, end: to.length };
        });
        counts.push(s.addState(list, Int32Array.from(to), Float64Array.from(prob), true));
        s.hold(row, s.firstAdded(), list.length);
      });
      s.seal(() => { throw new Error('every state is held'); });
      return s;
    };
    const all = Array.from({ length: N }, (_, i) => i);
    const from = build(all, (i) => i, []);
    const keys = all.map((i) => `s${i}` as StateKey);
    const prior: PriorMoves = { keys, idx: new Map(keys.map((k, i) => [k, i])), moves: from, unopened: new Uint8Array(N) };
    const number = (i: number): number => N - 1 - i;
    const seq = all.map(number);
    const counts: number[] = [], counted: number[] = [];
    const fresh = build(seq, number, counts);
    const copied = moveStore(inRust);
    const scratch: CopyScratch = { to: new Int32Array(1), prob: new Float64Array(1) };
    let read = 0;
    // What the build notes as it copies (its widest offer, its cheapest move that is no restart): after every state, the same
    // as from all the moves so far, though a kind copied before is not noted again.
    let widest = 0, cheapest = Infinity, wide = 0, cheap = Infinity;
    seq.forEach((i, row) => {
      const c = copyMoves([prior], keys[i]!, (k) => number(Number(k.slice(1))), row, scratch)!;
      counted.push(copied.addCopied({ ...c, read: (m, at) => { read++; return c.read(m, at); } }));
      copied.hold(row, copied.firstAdded(), c.count);
      widest = Math.max(widest, c.widest); cheapest = Math.min(cheapest, c.cheapest);
      for (const { k } of picks[i]!) {
        if ((k.more.offer ?? 1) > 1) wide = Math.max(wide, k.odds.length);
        if (k.more.action!.currency !== 'restart') cheap = Math.min(cheap, k.more.cost ?? 3);
      }
      expect([widest, cheapest, c.landings]).toEqual([wide, cheap, picks[i]!.reduce((n, { to }) => n + to.length, 0)]);
    });
    expect(wide).toBeGreaterThan(6);
    expect(copied.size()).toBeGreaterThan(1 << 15); // a second chunk of rows
    expect(copied.out.length).toBeGreaterThan(2);
    expect(read).toBeLessThanOrEqual(kinds.length); // each kind read whole once
    expect(counted).toEqual(counts);
    // Every column the same (the rows skipped at a chunk's end, and an unused end, are never written).
    const row = (s: MoveStore, i: number): unknown[] => Array.from({ length: s.countOf(i) }, (_, j) => {
      const m = s.firsts()[i]! + j, n = s.len(m), tail = s.offer(m) > 1 ? n : s.offer(m) === LOCK_OFFER ? 1 : 0;
      return [m, s.toAt(m), s.cost(m), s.selfProb(m), s.selfAt(m), s.rerollCost(m), s.offer(m), s.pool(m), s.actionKey(m), s.isRestart(m),
        Array.from({ length: n + tail }, (_x, e) => s.to(m, e)), Array.from({ length: n }, (_x, e) => s.prob(m, e))];
    });
    for (let i = 0; i < N; i++) expect(row(copied, i)).toEqual(row(fresh, i));
    for (const s of [from, fresh, copied]) s.release();
  }, 60_000);
});
