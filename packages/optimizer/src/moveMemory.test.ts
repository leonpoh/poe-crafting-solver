import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import type { ItemState } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import type { McAction } from './markovActions.ts';
import { fractureAxisSolver, type MarkovOptions, type MarkovResult } from './markovFromItem.ts';
import { HEAD_MASK, HEAD_SHIFT, LOCK_OFFER, moveStore, R_HEAD, type MoveIn, type MoveStore } from './markovMoves.ts';
import { solveSplitAtFracture } from './markovSplit.ts';
import { kernelExports } from './rustKernel.ts';
import { RustSolve, rustSolveCount } from './rustSolve.ts';

/** The moves in the Rust module's memory (moveMemory.ts): one copy, read by both sides, and let go when nobody holds it. */

const ANNUL: McAction = { currency: 'annul' };
const move = (cost: number, from: number, end: number, more: Partial<MoveIn> = {}): MoveIn => ({
  action: ANNUL, cost, selfProb: 0, selfAt: -1, offer: 1, rerollCost: Infinity, pool: 0, from, end, extra: 0, ...more,
});
/** `n` states of two moves each and a Lock's. */
const filled = (n: number, inRust = true): MoveStore => {
  const s = moveStore(inRust);
  for (let i = 0; i < n; i++) {
    s.addState([move(1, 0, 2), move(2, 2, 4), move(3, 0, 2, { offer: LOCK_OFFER, pool: i })],
      Int32Array.from([i, (i + 1) % n, (i + 2) % n, (i + 3) % n]), Float64Array.from([0.25, 0.75, 0.5, 0.5]), true);
    s.hold(i, s.firstAdded(), 3);
  }
  s.seal(() => { throw new Error('every state is held'); });
  return s;
};
const read = (s: MoveStore, n: number): unknown => Array.from({ length: n }, (_, i) => [0, 1, 2].map((j) => {
  const m = s.firstOf(i) + j;
  return [s.cost(m), s.len(m), s.to(m, 0), s.to(m, 1), s.prob(m, 0), s.prob(m, 1), s.pool(m), s.actionKey(m)];
}));

/** What the module has handed out and not had back (`kernel_alloc`), from here on. */
const watchAllocs = (): Map<number, number> => {
  const k = kernelExports();
  const live = new Map<number, number>();
  const { kernel_alloc: alloc, kernel_free: free } = k;
  vi.spyOn(k, 'kernel_alloc').mockImplementation((bytes) => { const at = alloc(bytes); live.set(at >>> 0, bytes); return at; });
  vi.spyOn(k, 'kernel_free').mockImplementation((at, bytes) => { expect(live.get(at >>> 0)).toBe(bytes); live.delete(at >>> 0); free(at, bytes); });
  return live;
};
afterEach(() => { vi.restoreAllMocks(); });

describe('a store in the Rust module\'s memory', () => {
  it('reads the same after the memory has grown under it', () => {
    const s = filled(500), plain = read(filled(500, false), 500);
    expect(read(s, 500)).toEqual(plain);
    const k = kernelExports(), before = k.memory.buffer;
    const at = k.kernel_alloc(64 * 2 ** 20);
    expect(k.memory.buffer).not.toBe(before); // (it did grow)
    expect(read(s, 500)).toEqual(plain);
    k.kernel_free(at, 64 * 2 ** 20);
    s.release();
  });

  it('stores moves that differ only in where they land under one head, a Lock\'s own state apart', () => {
    const s = filled(500);
    const heads = new Set<number>();
    for (let i = 0; i < 500; i++) for (let j = 0; j < 3; j++) heads.add(s.rows[0]![(s.firstOf(i) + j) * 2 + R_HEAD]!);
    expect(heads.size).toBe(3);
    expect(s.pool(s.firstOf(7) + 2)).toBe(7);
    const lock = s.rows[0]![(s.firstOf(7) + 2) * 2 + R_HEAD]!;
    expect(s.mf[lock >>> HEAD_SHIFT]![(lock & HEAD_MASK) * 8]).toBe(3);
    s.release();
  });

  it('stays while anyone holds it, then goes whole, and cannot be read after', () => {
    const live = watchAllocs();
    const s = filled(50);
    expect(live.size).toBeGreaterThan(3);
    s.keep();
    s.release();
    expect(s.cost(s.firstOf(3))).toBe(1);
    s.release();
    expect(live.size).toBe(0);
    expect(() => s.cost(0)).toThrow();
  });

  it('is stored in plain buffers, its sweeps left to the TypeScript, where the module has no room', () => {
    vi.spyOn(kernelExports(), 'kernel_alloc').mockReturnValue(0);
    const s = filled(50);
    expect(s.kernel).toBeUndefined();
    expect(read(s, 50)).toEqual(read(filled(50, false), 50));
    const flags = new Uint8Array(50).fill(1);
    expect(RustSolve.open(s, 50, new Uint8Array(50), flags, flags, new Float64Array(50))).toBeUndefined();
    s.release();
  });
});

describe('a solve\'s moves', () => {
  const data = loadShippedPatch('data/patches/0.5.0');
  const base = data.bases.get('Boots_dex_int')!;
  const targets = ['MovementVelocity', 'IncreasedLife', 'FireResistance'].map((x) => ({ modId: `Boots_dex_int/${x}`, minTierIndex: data.mods.get(`Boots_dex_int/${x}`)!.tiers.length - 1 }));
  const start: ItemState = { base, level: 82, rarity: 'rare', prefixes: [], suffixes: [] };
  const frozen = loadFrozenPrices();
  const solve = fractureAxisSolver({ data, prices: { ...frozen, currency: { ...frozen.currency, fracturing: 0.1 } }, start, targets, whittle: false });
  const opts: MarkovOptions = { fractureOrb: true, restartCost: 5, solver: 'policy', keepRoutes: true, tolerance: 1e-12 };

  it('are gone once it has answered: split, too big, out of time, or kept by nobody', () => {
    const live = watchAllocs();
    const solves = rustSolveCount.solves;
    expect(solveSplitAtFracture(solve, opts)?.bound).toBe('exact');
    expect(rustSolveCount.solves).toBeGreaterThan(solves);
    expect(live.size).toBe(0);
    // No room to keep a build between passes: each is let go as its solve returns, its plan written first.
    expect(solveSplitAtFracture(solve, { ...opts, splitReuseBytes: 0 })?.bound).toBe('exact');
    expect(live.size).toBe(0);
    // A split stopped part way: a solve after the first that finds no plan.
    let n = 0;
    const stops = (o: MarkovOptions): MarkovResult => { const r = solve(o); return ++n === 4 ? { ...r, tooBig: true, feasible: false, expectedCost: Infinity } : r; };
    expect(solveSplitAtFracture(stops, opts)?.tooBig).toBe(true);
    expect(live.size).toBe(0);
    expect(solve({ ...opts, buildBy: 1 }).stoppedEarly).toBe(true);
    expect(live.size).toBe(0);
  }, 300_000);
});
