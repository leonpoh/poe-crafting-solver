import { solveSparse } from './sparseSolve.ts';
import { describe, it, expect } from 'vitest';
import { solveByLoops, type LoopChain } from './chainByLoops.ts';
import { solveDenseInPlace } from './denseSolve.ts';

/** A random proper chain: every state moves on with some chance of finishing, loops of every size. */
function randomChain(m: number, seed: number): LoopChain {
  let s = seed;
  const rnd = (): number => { s = (s * 1103515245 + 12345) % 2 ** 31; return s / 2 ** 31; };
  const start = new Int32Array(m + 1);
  const to: number[] = [];
  const p: number[] = [];
  const diag = new Float64Array(m);
  const b = new Float64Array(m);
  for (let r = 0; r < m; r++) {
    start[r] = to.length;
    const self = rnd() * 0.5;
    diag[r] = 1 - self;
    b[r] = 1 + rnd() * 10;
    // Out of what is left, some to the goal (not an unknown), the rest spread over a few states, mostly
    // nearby (loops), some far (between loops).
    let left = (1 - self) * (0.5 + 0.5 * rnd());
    const outs = 1 + Math.floor(rnd() * 4);
    for (let j = 0; j < outs; j++) {
      const t = rnd() < 0.7 ? Math.min(m - 1, Math.max(0, r + Math.floor(rnd() * 7) - 3)) : Math.floor(rnd() * m);
      if (t === r) continue;
      const q = left * (j === outs - 1 ? 1 : rnd());
      left -= q;
      to.push(t);
      p.push(q);
    }
  }
  start[m] = to.length;
  return { m, start, to: Int32Array.from(to), p: Float64Array.from(p), diag, b };
}

function dense(c: LoopChain): Float64Array {
  const A = new Float64Array(c.m * c.m);
  const b = Float64Array.from(c.b);
  for (let r = 0; r < c.m; r++) {
    A[r * c.m + r] = c.diag[r]!;
    for (let e = c.start[r]!; e < c.start[r + 1]!; e++) A[r * c.m + c.to[e]!] = A[r * c.m + c.to[e]!]! - c.p[e]!;
  }
  expect(solveDenseInPlace(A, c.m, [b])).toBe(true);
  return b;
}

describe('a chain solved one loop at a time', () => {
  it('gives the one dense solve\'s answer, to rounding', () => {
    for (const [m, seed] of [[1, 1], [7, 2], [60, 3], [400, 4], [1500, 5]] as const) {
      const c = randomChain(m, seed);
      const x = new Float64Array(m);
      const stats = { loops: 0, largest: 0 };
      expect(solveByLoops(c, x, stats)).toBe(true);
      const want = dense(c);
      for (let r = 0; r < m; r++) expect(Math.abs(x[r]! / want[r]! - 1)).toBeLessThan(1e-9);
      expect(stats.loops).toBeGreaterThan(0);
    }
  });

  it('solves a loop too big for a dense matrix sparse, to the same answer, and refuses a plan that cannot finish', () => {
    const m = 3_000; // one loop: every state can move to every other, round a ring
    const start = new Int32Array(m + 1);
    const to: number[] = [];
    const pr: number[] = [];
    for (let r = 0; r < m; r++) {
      start[r] = to.length;
      to.push((r + 1) % m, (r + m - 1) % m, (r * 7 + 3) % m);
      pr.push(0.45, 0.3, 0.24); // 1% a move finishes: a loop that contracts slowly, as Chaos loops do
    }
    start[m] = to.length;
    const c: LoopChain = { m, start, to: Int32Array.from(to), p: Float64Array.from(pr), diag: new Float64Array(m).fill(1), b: Float64Array.from({ length: m }, (_, r) => 1 + (r % 5)) };
    const x = new Float64Array(m);
    const stats = { loops: 0, largest: 0 };
    expect(solveByLoops(c, x, stats)).toBe(true);
    expect(stats).toEqual({ loops: 1, largest: m, sparse: 1 }); // sparse, not the dense fallback
    const want = dense(c);
    for (let r = 0; r < m; r++) expect(Math.abs(x[r]! / want[r]! - 1)).toBeLessThan(1e-9);
    // Two states that only ever move to each other: no way out, singular.
    const stuck: LoopChain = { m: 2, start: Int32Array.from([0, 1, 2]), to: Int32Array.from([1, 0]), p: Float64Array.from([1, 1]), diag: Float64Array.from([1, 1]), b: Float64Array.from([1, 1]) };
    expect(solveByLoops(stuck, new Float64Array(2))).toBe(false);
  });

  it('settles the sparse solve itself on a slowly contracting loop', () => {
    // The loop test above would still pass on the dense fallback; this pins the sparse solve on its own.
    const n = 3_000;
    const rowStart = new Int32Array(n + 1);
    const col: number[] = [];
    const val: number[] = [];
    for (let r = 0; r < n; r++) {
      rowStart[r] = col.length;
      const row = new Map<number, number>([[r, 1]]);
      for (const [t, p] of [[(r + 1) % n, 0.45], [(r + n - 1) % n, 0.3], [(r * 7 + 3) % n, 0.24]] as const) row.set(t, (row.get(t) ?? 0) - p);
      for (const k of [...row.keys()].sort((a, b) => a - b)) { col.push(k); val.push(row.get(k)!); }
    }
    rowStart[n] = col.length;
    const b = Float64Array.from({ length: n }, (_, r) => 1 + (r % 5));
    const x = new Float64Array(n);
    expect(solveSparse({ n, rowStart, col: Int32Array.from(col), val: Float64Array.from(val) }, b, x)).toBe(true);
    let worst = 0;
    for (let r = 0; r < n; r++) {
      let ax = 0;
      for (let k = rowStart[r]!; k < rowStart[r + 1]!; k++) ax += val[k]! * x[col[k]!]!;
      worst = Math.max(worst, Math.abs(ax - b[r]!) / b[r]!);
    }
    expect(worst).toBeLessThan(1e-11);
    expect(x[0]).toBeGreaterThan(100); // ~100 moves to finish: not a trivial answer
  });

  it('settles a loop whose answer dwarfs its costs, to rounding, where ‖b‖ alone sets an unreachable bar', () => {
    // A move finishes 1 time in 10 million: costs ~1e7 times each move's, so rounding in A·x sits far above
    // 1e-13 of ‖b‖. The bar is then the backward error, the one a dense solve meets (a 15,011-state Whittling
    // loop stalled here for 29 s and fell back to sweeps, 2026-11-18).
    const n = 2_000;
    const start = new Int32Array(n + 1);
    const to: number[] = [];
    const pr: number[] = [];
    for (let r = 0; r < n; r++) {
      start[r] = to.length;
      to.push((r + 1) % n, (r + n - 1) % n, (r * 7 + 3) % n);
      pr.push(0.5, 0.3, 0.2 - 1e-7);
    }
    start[n] = to.length;
    const c: LoopChain = { m: n, start, to: Int32Array.from(to), p: Float64Array.from(pr), diag: new Float64Array(n).fill(1), b: Float64Array.from({ length: n }, (_, r) => 1 + (r % 5)) };
    // The same rows as one sparse matrix: the diagonal, less each move's chance, repeats summed.
    const rowStart = new Int32Array(n + 1);
    const col: number[] = [];
    const val: number[] = [];
    for (let r = 0; r < n; r++) {
      rowStart[r] = col.length;
      const row = new Map<number, number>([[r, 1]]);
      for (let e = start[r]!; e < start[r + 1]!; e++) row.set(to[e]!, (row.get(to[e]!) ?? 0) - pr[e]!);
      for (const k of [...row.keys()].sort((a, b) => a - b)) { col.push(k); val.push(row.get(k)!); }
    }
    rowStart[n] = col.length;
    const x = new Float64Array(n);
    expect(solveSparse({ n, rowStart, col: Int32Array.from(col), val: Float64Array.from(val) }, c.b, x)).toBe(true);
    // Agreement is to the loop's conditioning (~1e7 · 1e-16): the dense solve rounds as much.
    const want = dense(c);
    for (let r = 0; r < n; r++) expect(Math.abs(x[r]! / want[r]! - 1)).toBeLessThan(1e-8);
    expect(x[0]).toBeGreaterThan(1e6);
  });

  it('solves a chain deeper than any call stack', () => {
    const m = 200_000; // one long line to the goal: every state its own loop
    const start = Int32Array.from({ length: m + 1 }, (_, r) => Math.min(r, m - 1));
    const to = Int32Array.from({ length: m - 1 }, (_, r) => r + 1);
    const c: LoopChain = { m, start, to, p: new Float64Array(m - 1).fill(1), diag: new Float64Array(m).fill(1), b: new Float64Array(m).fill(1) };
    const x = new Float64Array(m);
    expect(solveByLoops(c, x)).toBe(true);
    expect(x[0]).toBe(m);
  });
});
