// The loop solves' two passes saved (2026-12-11): the dense solve eliminating a row over its pivot row's columns
// that are not zero, and GMRES's Gram-Schmidt summing the next product as it takes the last vector off. Each
// must give the numbers the code before it gave, to the last bit; that code is kept here, verbatim, as the
// reference.
import { describe, it, expect } from 'vitest';
import { solveDenseInPlace } from './denseSolve.ts';
import { gramSchmidt, solveSparse, type SparseMatrix } from './sparseSolve.ts';

function solveDenseBefore(A: Float64Array, m: number, rhs: readonly Float64Array[]): boolean {
  for (let k = 0; k < m; k++) {
    let p = k;
    for (let r = k + 1; r < m; r++) if (Math.abs(A[r * m + k]!) > Math.abs(A[p * m + k]!)) p = r;
    if (!(Math.abs(A[p * m + k]!) > 1e-300)) return false;
    if (p !== k) {
      for (let col = k; col < m; col++) { const x = A[k * m + col]!; A[k * m + col] = A[p * m + col]!; A[p * m + col] = x; }
      for (const b of rhs) { const x = b[k]!; b[k] = b[p]!; b[p] = x; }
    }
    const pivot = A[k * m + k]!;
    for (let r = k + 1; r < m; r++) {
      const f = A[r * m + k]! / pivot;
      if (f === 0) continue;
      for (let col = k; col < m; col++) A[r * m + col] = A[r * m + col]! - f * A[k * m + col]!;
      for (const b of rhs) b[r] = b[r]! - f * b[k]!;
    }
  }
  for (let r = m - 1; r >= 0; r--) {
    for (const b of rhs) {
      let x = b[r]!;
      for (let col = r + 1; col < m; col++) x -= A[r * m + col]! * b[col]!;
      b[r] = x / A[r * m + r]!;
      if (!Number.isFinite(b[r]!)) return false;
    }
  }
  return true;
}

function gramSchmidtBefore(V: readonly Float64Array[], j: number, vj1: Float64Array, H: Float64Array, stride: number, n: number): number {
  for (let i = 0; i <= j; i++) {
    const vi = V[i]!;
    let h = 0;
    for (let q = 0; q < n; q++) h += vj1[q]! * vi[q]!;
    H[i * stride + j] = h;
    for (let q = 0; q < n; q++) vj1[q] = vj1[q]! - h * vi[q]!;
  }
  let s = 0;
  for (let i = 0; i < vj1.length; i++) s += vj1[i]! * vj1[i]!;
  return Math.sqrt(s);
}

/** A seeded generator, so a failure names its case. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

/** A plan's loop as the chain solves build it: 1 − self on the diagonal, less each move's odds elsewhere. */
function loopMatrix(m: number, seed: number, perRow: number): { A: Float64Array; b: Float64Array; c: Float64Array } {
  const r = rng(seed);
  const A = new Float64Array(m * m);
  const b = new Float64Array(m), c = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const self = r() * 0.9;
    A[i * m + i] = 1 - self;
    let left = 1 - self;
    for (let e = 0; e < perRow; e++) {
      const t = Math.floor(r() * m);
      const p = left * r() * 0.5;
      left -= p;
      if (t !== i) A[i * m + t] = A[i * m + t]! - p;
    }
    b[i] = r() * 1000;
    c[i] = r();
  }
  return { A, b, c };
}

const bitsOf = (x: Float64Array): string => Buffer.from(x.buffer, x.byteOffset, x.byteLength).toString('hex');

describe('the dense solve over the pivot row\'s columns that are not zero', () => {
  for (const [m, perRow] of [[2, 1], [7, 2], [40, 3], [120, 4], [300, 6], [300, 60]] as const) {
    for (const seed of [1, 2, 3]) {
      it(`gives the numbers the full row did, to the last bit (${m} unknowns, ${perRow} moves a row, seed ${seed})`, () => {
        const { A, b, c } = loopMatrix(m, seed * 7919 + m, perRow);
        const A0 = Float64Array.from(A), b0 = Float64Array.from(b), c0 = Float64Array.from(c);
        const ok = solveDenseInPlace(A, m, [b, c]);
        const ok0 = solveDenseBefore(A0, m, [b0, c0]);
        expect(ok).toBe(ok0);
        expect(ok).toBe(true);
        expect(bitsOf(b)).toBe(bitsOf(b0));
        expect(bitsOf(c)).toBe(bitsOf(c0));
        expect(bitsOf(A)).toBe(bitsOf(A0)); // the factors too, entry by entry
      });
    }
  }

  it('takes every column of a matrix that holds a −0, as before (where a skipped −0 would turn +0)', () => {
    // Row 1's −0 sits under a zero of the pivot row: the full loop makes it +0 (−0 − (−0.5·0)), a skip would
    // leave it −0, and the factors would differ in that bit.
    const m = 3;
    const A = Float64Array.from([2, 0, 1, -1, -0, 0, 0, 1, 3]);
    const b = Float64Array.from([1, 0, 2]);
    const A0 = Float64Array.from(A), b0 = Float64Array.from(b);
    const ok = solveDenseInPlace(A, m, [b]);
    expect(ok).toBe(solveDenseBefore(A0, m, [b0]));
    expect(bitsOf(A)).toBe(bitsOf(A0));
    expect(bitsOf(b)).toBe(bitsOf(b0));
  });

  it('refuses a singular matrix and a NaN as before', () => {
    const sing = Float64Array.from([1, 2, 2, 4]);
    expect(solveDenseInPlace(Float64Array.from(sing), 2, [Float64Array.from([1, 1])])).toBe(solveDenseBefore(sing, 2, [Float64Array.from([1, 1])]));
    const nan = Float64Array.from([1, NaN, 0, 0.5, 1, 0, 0, 0, 1]);
    expect(solveDenseInPlace(Float64Array.from(nan), 3, [Float64Array.from([1, 1, 1])]))
      .toBe(solveDenseBefore(Float64Array.from(nan), 3, [Float64Array.from([1, 1, 1])]));
  });
});

describe('Gram-Schmidt in merged passes', () => {
  for (const [n, j] of [[1, 0], [5, 0], [5, 3], [257, 10], [4000, 59]] as const) {
    it(`gives the coefficients, the vector and its norm the two passes did, to the last bit (${n} long, ${j + 1} vectors)`, () => {
      const r = rng(n * 31 + j);
      const V = Array.from({ length: j + 2 }, () => Float64Array.from({ length: n }, () => r() * 2 - 1));
      const w = Float64Array.from({ length: n }, () => (r() * 2 - 1) * 1e3);
      const stride = 60;
      const H = new Float64Array((stride + 1) * stride), H0 = new Float64Array((stride + 1) * stride);
      const w0 = Float64Array.from(w);
      const hn = gramSchmidt(V, j, w, H, stride, n);
      const hn0 = gramSchmidtBefore(V, j, w0, H0, stride, n);
      expect(Object.is(hn, hn0)).toBe(true);
      expect(bitsOf(w)).toBe(bitsOf(w0));
      expect(bitsOf(H)).toBe(bitsOf(H0));
    });
  }

  it('settles a big loop with GMRES to the answer the dense solve gives', () => {
    // A loop past the dense size, through `solveSparse` (and so `gramSchmidt`): checked against the dense solve.
    const m = 600;
    const { A, b } = loopMatrix(m, 99, 5);
    const rowStart = new Int32Array(m + 1), col: number[] = [], val: number[] = [];
    for (let i = 0; i < m; i++) {
      rowStart[i] = col.length;
      for (let t = 0; t < m; t++) if (A[i * m + t] !== 0) { col.push(t); val.push(A[i * m + t]!); }
    }
    rowStart[m] = col.length;
    const S: SparseMatrix = { n: m, rowStart, col: Int32Array.from(col), val: Float64Array.from(val) };
    const x = new Float64Array(m);
    expect(solveSparse(S, b, x)).toBe(true);
    const d = Float64Array.from(b);
    expect(solveDenseInPlace(Float64Array.from(A), m, [d])).toBe(true);
    for (let i = 0; i < m; i++) expect(Math.abs(x[i]! - d[i]!)).toBeLessThanOrEqual(1e-9 * Math.abs(d[i]!));
  });
});
