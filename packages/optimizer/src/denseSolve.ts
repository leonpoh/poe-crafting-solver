// A dense linear solve, for the one place the optimizer needs an exact answer rather than an iterated
// one: a policy's chain on a small lattice (`MarkovOptions.exactEvaluation`, markovFromItem.ts).

/**
 * Solve `A·x = b` for every right-hand side in `rhs`, IN PLACE: Gaussian elimination with partial
 * pivoting on the row-major `m × m` matrix `A`, each `rhs[k]` overwritten with its solution. M³/3
 * multiply-adds — ~0.03 s at 458 unknowns, so keep `m` in the hundreds.
 *
 * Returns false when `A` is singular (a pivot of zero) or a solution is not finite; `A` and `rhs` then
 * hold nothing meaningful.
 */
export function solveDenseInPlace(A: Float64Array, m: number, rhs: readonly Float64Array[]): boolean {
  // The pivot row's columns that are not zero (`nz`, the first `count`): a row is eliminated over those alone,
  // where most of the time went (a chain's loop is sparse, and most of a pivot row stays zero: 90% of the dense
  // solves' time on a 4-mod Boots' start-over, 2026-12-11). Skipping a zero column leaves the row's entry as
  // the full loop leaves it, to the last bit: the full loop subtracts f·0, which is ±0 (f is finite: |f| ≤ 1
  // under partial pivoting, and a NaN f takes every column, as before), and x − (±0) is x for every x but −0.
  // Elimination makes no −0 (x − y is −0 only where x already is), so a matrix holding none never does; one
  // that holds a −0 (no caller builds one) is eliminated over every column.
  let skips = true;
  for (let i = 0; i < m * m; i++) if (A[i] === 0 && 1 / A[i]! < 0) { skips = false; break; }
  const nz = new Int32Array(m);
  for (let k = 0; k < m; k++) {
    let p = k;
    for (let r = k + 1; r < m; r++) if (Math.abs(A[r * m + k]!) > Math.abs(A[p * m + k]!)) p = r;
    if (!(Math.abs(A[p * m + k]!) > 1e-300)) return false;
    if (p !== k) {
      for (let col = k; col < m; col++) { const x = A[k * m + col]!; A[k * m + col] = A[p * m + col]!; A[p * m + col] = x; }
      for (const b of rhs) { const x = b[k]!; b[k] = b[p]!; b[p] = x; }
    }
    const pivot = A[k * m + k]!;
    let count = 0;
    for (let col = k; col < m; col++) if (A[k * m + col] !== 0) nz[count++] = col;
    for (let r = k + 1; r < m; r++) {
      const f = A[r * m + k]! / pivot;
      if (f === 0) continue; // a sparse chain: most rows have nothing to eliminate
      if (skips && f === f) for (let c = 0; c < count; c++) { const col = nz[c]!; A[r * m + col] = A[r * m + col]! - f * A[k * m + col]!; }
      else for (let col = k; col < m; col++) A[r * m + col] = A[r * m + col]! - f * A[k * m + col]!;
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
