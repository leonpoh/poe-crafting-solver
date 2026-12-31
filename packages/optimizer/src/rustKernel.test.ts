// The Rust linear solves (rustKernel.ts, packages/optimizer-rs) against the TypeScript originals they port, bit for
// bit: chains with every kind of loop (single states, dense loops, sparse loops through GMRES and the deflated solve,
// the dense fallback), singular and non-finite ones, −0 in a dense matrix. Whole crafts through both kernels are
// compared in rustKernelCrafts.test.ts.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { solveByLoops, type LoopChain, type LoopStats } from './chainByLoops.ts';
import { solveDenseInPlace } from './denseSolve.ts';
import { rustSolveByLoops, rustSolveByLoopsPair, rustSolveDenseInPlace, rustSolveSparse } from './rustKernel.ts';
import { ilu0, solveDeflated, solveSparse, type SparseMatrix } from './sparseSolve.ts';
import { KERNEL_SOURCE_HASH } from './rustKernelWasm.ts';
import { KERNEL_MT_SOURCE_HASH } from './rustKernelMtWasm.ts';
import { kernel, kernelNamed, chooseKernel } from './linearKernel.ts';
// @ts-expect-error a plain .mjs helper of the build script, no types
import { kernelSourceHash } from '../../../tools/rust/kernelHash.mjs';

/** A small seeded generator (mulberry32), so every run builds the same chains. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bits of every entry, so −0 against 0 and one NaN against another count as they should. */
const bits = (x: Float64Array): string[] => Array.from(new BigUint64Array(Float64Array.from(x).buffer), (b) => b.toString(16));

/**
 * A chain like a plan's: `m` states in blocks; within a block each state moves to a few others of the block (a loop)
 * and sometimes on to a later block or the goal. `exit` is the chance a move leaves its block.
 */
function chain(seed: number, m: number, block: number, exit: number, fanOut = 4): LoopChain {
  const r = rng(seed);
  const start = new Int32Array(m + 1);
  const to: number[] = [], p: number[] = [];
  const diag = new Float64Array(m), b = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    start[i] = to.length;
    const lo = Math.floor(i / block) * block, hi = Math.min(m, lo + block);
    const k = 1 + Math.floor(r() * fanOut);
    let stay = 0;
    const ws: number[] = [];
    for (let j = 0; j < k; j++) ws.push(r() + 0.01);
    const sum = ws.reduce((s, w) => s + w, 0);
    for (let j = 0; j < k; j++) {
      const share = (1 - exit) * ws[j]! / sum;
      const t = lo + Math.floor(r() * (hi - lo));
      if (t === i && r() < 0.5) { stay += share; continue; }
      to.push(t); p.push(share);
    }
    if (hi < m && r() < 0.8) { const t = hi + Math.floor(r() * (m - hi)); to.push(t); p.push(exit * 0.5); }
    diag[i] = 1 - stay;
    b[i] = 1 + r() * 100;
  }
  start[m] = to.length;
  return { m, start, to: Int32Array.from(to), p: Float64Array.from(p), diag, b };
}

function both(c: LoopChain, guess?: (i: number) => number): void {
  const x1 = new Float64Array(c.m), x2 = new Float64Array(c.m);
  if (guess) for (let i = 0; i < c.m; i++) { x1[i] = guess(i); x2[i] = guess(i); }
  const s1: LoopStats = { loops: 0, largest: 0 }, s2: LoopStats = { loops: 0, largest: 0 };
  const ok1 = solveByLoops(c, x1, s1);
  const ok2 = rustSolveByLoops(c, x2, s2);
  expect(ok2).toBe(ok1);
  expect(s2).toEqual({ ...s1, sparse: s1.sparse ?? 0 });
  expect(bits(x2)).toEqual(bits(x1));
  // Two constant sides at once: what a call for each gives, or false where either fails, the answers untouched. The
  // second side is another scale, with zeros, so its loops settle at other moments than the first's.
  const b2 = Float64Array.from(c.b, (v, i) => (i % 5 === 0 ? 0 : v * 1e-4 * (1 + (i % 3))));
  for (const [first, second] of [[c.b, b2], [b2, c.b], [c.b, new Float64Array(c.m)]] as const) {
    const start = (): Float64Array => Float64Array.from({ length: c.m }, (_, i) => guess?.(i) ?? 0);
    const w1 = start(), w2 = start(), y1 = start(), y2 = start();
    const ok = solveByLoops({ ...c, b: first }, w1) && solveByLoops({ ...c, b: second }, w2);
    expect(rustSolveByLoopsPair({ ...c, b: first }, second, y1, y2)).toBe(ok);
    expect(bits(y1)).toEqual(bits(ok ? w1 : start()));
    expect(bits(y2)).toEqual(bits(ok ? w2 : start()));
  }
}

describe('the Rust linear solves give the TypeScript answers to the last bit', () => {
  it('chains of single states and small dense loops', () => {
    for (let seed = 1; seed <= 40; seed++) both(chain(seed, 30 + seed * 7, 1 + (seed % 9) * 3, 0.05 + (seed % 5) * 0.1));
  });

  it('one long chain with no loops (a state at a time)', () => {
    const m = 2_000;
    const start = new Int32Array(m + 1), to = new Int32Array(m - 1), p = new Float64Array(m - 1);
    for (let i = 0; i < m - 1; i++) { start[i] = i; to[i] = i + 1; p[i] = 0.3; }
    start[m - 1] = m - 1; start[m] = m - 1;
    both({ m, start, to, p, diag: new Float64Array(m).fill(0.7), b: new Float64Array(m).fill(2.5) });
  });

  it('loops over the dense limit, through GMRES, from zero and from a guess', () => {
    for (let seed = 100; seed < 106; seed++) {
      const c = chain(seed, 1_400, 700, 0.02);
      both(c);
      both(c, (i) => (i % 3 === 0 ? 0 : 50 + i));
    }
    // Rows past the insertion sort's 64 entries, a column met more than once: `sortRow`'s stable sort decides which
    // repeat is summed first.
    both(chain(107, 700, 700, 0.01, 130));
  });

  it('a loop that rarely leaves (GMRES stalls, the deflated solve settles it)', () => {
    // A ring of 900 states that leaves at one in a million per move: the all-ones direction is nearly singular.
    const m = 900;
    const start = new Int32Array(m + 1), to: number[] = [], p: number[] = [];
    for (let i = 0; i < m; i++) {
      start[i] = to.length;
      to.push((i + 1) % m); p.push(0.5 - 5e-7);
      to.push((i + 37) % m); p.push(0.5 - 5e-7);
    }
    start[m] = to.length;
    const b = new Float64Array(m); for (let i = 0; i < m; i++) b[i] = 1 + (i % 7);
    const s: LoopStats = { loops: 0, largest: 0 };
    both({ m, start, to: Int32Array.from(to), p: Float64Array.from(p), diag: new Float64Array(m).fill(1), b });
    solveByLoops({ m, start, to: Int32Array.from(to), p: Float64Array.from(p), diag: new Float64Array(m).fill(1), b }, new Float64Array(m), s);
    expect(s.largest).toBe(m);
  });

  it('chains that cannot finish: a loop with no way out, a state with nothing left, a NaN', () => {
    // Every move stays in the loop: singular.
    const m = 6;
    const start = Int32Array.from([0, 1, 2, 3, 4, 5, 6]);
    both({ m, start, to: Int32Array.from([1, 2, 0, 4, 5, 3]), p: new Float64Array(6).fill(1), diag: new Float64Array(6).fill(1), b: new Float64Array(6).fill(1) });
    // A state whose diagonal is used up.
    both({ m: 2, start: Int32Array.from([0, 1, 1]), to: Int32Array.from([1]), p: Float64Array.from([0.5]), diag: Float64Array.from([0.5, 0]), b: Float64Array.from([1, 1]) });
    // A NaN cost.
    const c = chain(7, 200, 20, 0.1);
    const b = Float64Array.from(c.b); b[150] = NaN;
    both({ ...c, b });
  });

  it('the sparse solve, and its deflated solve on its own (GMRES hands over to it only on loops this test cannot build small)', () => {
    for (let seed = 200; seed < 210; seed++) {
      const c = chain(seed, 600 + seed, 600 + seed, 0.001 * (seed - 199), 5);
      // The loop's matrix, as `solveLoopSparse` builds it: diagonal, minus each transition, columns sorted, summed.
      const n = c.m, rowStart = new Int32Array(n + 1), col: number[] = [], val: number[] = [];
      for (let i = 0; i < n; i++) {
        rowStart[i] = col.length;
        const row = new Map<number, number>([[i, c.diag[i]!]]);
        for (let e = c.start[i]!; e < c.start[i + 1]!; e++) row.set(c.to[e]!, (row.get(c.to[e]!) ?? 0) - c.p[e]!);
        for (const k of [...row.keys()].sort((a, b) => a - b)) { col.push(k); val.push(row.get(k)!); }
      }
      rowStart[n] = col.length;
      const A: SparseMatrix = { n, rowStart, col: Int32Array.from(col), val: Float64Array.from(val) };
      for (const deflated of [false, true]) {
        const x1 = new Float64Array(n).fill(seed % 2 === 0 ? 0 : 7), x2 = Float64Array.from(x1);
        const f = ilu0(A);
        const ok1 = deflated ? (f ? solveDeflated(A, f, c.b, x1) : undefined) : solveSparse(A, c.b, x1);
        expect(rustSolveSparse(A, c.b, x2, deflated)).toBe(ok1);
        expect(bits(x2)).toEqual(bits(x1));
      }
    }
  });

  it('dense solves: random, sparse, singular, with −0, several right-hand sides', () => {
    const r = rng(42);
    for (let t = 0; t < 60; t++) {
      const m = 1 + Math.floor(r() * 60);
      const A = new Float64Array(m * m);
      for (let i = 0; i < m * m; i++) if (r() < 0.25) A[i] = (r() - 0.5) * 10;
      for (let i = 0; i < m; i++) A[i * m + i] = A[i * m + i]! + (t % 7 === 0 ? 0 : 3);
      if (t % 5 === 0) A[Math.floor(r() * m * m)] = -0;
      if (t % 11 === 0 && m > 1) for (let c = 0; c < m; c++) A[m + c] = A[c]!; // two equal rows: singular
      const nrhs = 1 + (t % 3);
      const rhs1 = Array.from({ length: nrhs }, () => Float64Array.from({ length: m }, () => r() * 100));
      const rhs2 = rhs1.map((v) => Float64Array.from(v));
      const A1 = Float64Array.from(A), A2 = Float64Array.from(A);
      expect(rustSolveDenseInPlace(A2, m, rhs2)).toBe(solveDenseInPlace(A1, m, rhs1));
      expect(bits(A2)).toEqual(bits(A1));
      rhs1.forEach((v, q) => { expect(bits(rhs2[q]!)).toEqual(bits(v)); });
    }
  });
});

describe('the kernel switch', () => {
  it('reads only the two names and swaps what runs', () => {
    expect(kernelNamed('rust')).toBe('rust');
    expect(kernelNamed('ts')).toBe('ts');
    expect(kernelNamed('RUST')).toBeUndefined();
    expect(kernelNamed(null)).toBeUndefined();
    const before = kernel().name;
    try {
      chooseKernel('rust');
      expect(kernel().solveByLoops).toBe(rustSolveByLoops);
      expect(kernel().solveByLoopsPair).toBe(rustSolveByLoopsPair);
      chooseKernel('ts');
      expect(kernel().solveByLoops).toBe(solveByLoops);
    } finally {
      chooseKernel(before);
    }
  });

  it('the committed WebAssembly was built from the Rust sources as they are (npm run build:rust)', () => {
    const crate = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'optimizer-rs');
    expect(KERNEL_SOURCE_HASH).toBe(kernelSourceHash(crate));
    // The threaded build (rustThreads.ts) is made from the same sources by the same command.
    expect(KERNEL_MT_SOURCE_HASH).toBe(kernelSourceHash(crate));
    expect(readFileSync(join(crate, 'src', 'lib.rs'), 'utf8')).toContain('kernel_solve_by_loops');
  });
});
