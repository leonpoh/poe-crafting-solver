// A sparse linear solve for one big loop of a plan's chain (chainByLoops.ts), where a dense matrix would not fit:
// restarted GMRES, preconditioned by an incomplete LU factorisation with no fill (ILU(0)). Memory is the
// loop's transitions plus `RESTART` vectors — proportional to the loop, not its square.
//
// The answer is accepted only when its residual, recomputed from the matrix at the end, is within
// `RESIDUAL` of the right-hand side: the same check a dense solve's answer would pass, made explicitly,
// because an iterative method that stalls must say so rather than hand back a number.

/** A square sparse matrix, row by row: `col`/`val` of row r at `rowStart[r] .. rowStart[r+1]`, columns sorted. */
export interface SparseMatrix {
  readonly n: number;
  readonly rowStart: Int32Array;
  readonly col: Int32Array;
  readonly val: Float64Array;
}

const RESTART = 60;
const MAX_ITERS = 20_000;
/** The relative residual an answer must reach: ‖b − A·x‖ ≤ RESIDUAL·‖b‖. */
export const RESIDUAL = 1e-13;

function multiply(A: SparseMatrix, x: Float64Array, out: Float64Array): void {
  for (let r = 0; r < A.n; r++) {
    let s = 0;
    for (let e = A.rowStart[r]!; e < A.rowStart[r + 1]!; e++) s += A.val[e]! * x[A.col[e]!]!;
    out[r] = s;
  }
}

/** ‖A‖ as its Frobenius norm: at least the 2-norm, so the backward-error test is no looser than the 2-norm's by more than √n. */
const frobenius = (A: SparseMatrix): number => { let s = 0; for (let e = 0; e < A.rowStart[A.n]!; e++) s += A.val[e]! * A.val[e]!; return Math.sqrt(s); };

const norm = (v: Float64Array): number => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i]! * v[i]!; return Math.sqrt(s); };

/** ILU(0): L and U in A's own pattern (L unit-diagonal, below; U on and above). Null on a zero pivot. */
export function ilu0(A: SparseMatrix): { lu: Float64Array; diagAt: Int32Array } | null {
  const { n, rowStart, col } = A;
  const lu = Float64Array.from(A.val);
  const diagAt = new Int32Array(n).fill(-1);
  for (let r = 0; r < n; r++) for (let e = rowStart[r]!; e < rowStart[r + 1]!; e++) if (col[e] === r) diagAt[r] = e;
  const where = new Int32Array(n).fill(-1);
  for (let r = 0; r < n; r++) {
    if (diagAt[r]! < 0) return null;
    for (let e = rowStart[r]!; e < rowStart[r + 1]!; e++) where[col[e]!] = e;
    for (let e = rowStart[r]!; e < rowStart[r + 1]!; e++) {
      const k = col[e]!;
      if (k >= r) break;
      const piv = lu[diagAt[k]!]!;
      if (piv === 0) return null;
      const f = lu[e]! / piv;
      lu[e] = f;
      for (let g = diagAt[k]! + 1; g < rowStart[k + 1]!; g++) {
        const w = where[col[g]!]!;
        if (w >= 0) lu[w] = lu[w]! - f * lu[g]!;
      }
    }
    for (let e = rowStart[r]!; e < rowStart[r + 1]!; e++) where[col[e]!] = -1;
    if (!(Math.abs(lu[diagAt[r]!]!) > 1e-300)) return null;
  }
  return { lu, diagAt };
}

/** z = (LU)⁻¹·v. */
function precondition(A: SparseMatrix, f: { lu: Float64Array; diagAt: Int32Array }, v: Float64Array, z: Float64Array): void {
  const { n, rowStart, col } = A;
  for (let r = 0; r < n; r++) {
    let s = v[r]!;
    for (let e = rowStart[r]!; e < f.diagAt[r]!; e++) s -= f.lu[e]! * z[col[e]!]!;
    z[r] = s;
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = z[r]!;
    for (let e = f.diagAt[r]! + 1; e < rowStart[r + 1]!; e++) s -= f.lu[e]! * z[col[e]!]!;
    z[r] = s / f.lu[f.diagAt[r]!]!;
  }
}

/**
 * Solve `A·x = b`, `x` written in place (its contents are the first guess). True when the residual check
 * passes; false when it does not, even after `solveDeflated`, or the preconditioner cannot be built.
 */
export function solveSparse(A: SparseMatrix, b: Float64Array, x: Float64Array): boolean {
  const f = ilu0(A);
  if (!f) return false;
  if (gmres(A, f, b, x)) return true;
  // GMRES(60) stalled. Carry on from where it got to, if that is a number, with the stronger solve.
  for (let i = 0; i < A.n; i++) if (!Number.isFinite(x[i]!)) { x.fill(0); break; }
  return solveDeflated(A, f, b, x);
}

/** ‖b − A·x‖ settled: within RESIDUAL of ‖b‖, or (a backward error) of ‖A‖·‖x‖ + ‖b‖. See `gmres`. */
function settler(A: SparseMatrix, b: Float64Array): (r: number, x: Float64Array) => boolean {
  const bNorm = norm(b);
  const aNorm = frobenius(A);
  return (r, x) => r <= RESIDUAL * bNorm || r <= RESIDUAL * (aNorm * norm(x) + bNorm);
}

/** The most Krylov vectors `solveDeflated` holds: about 128 MB of them, and never more than 200. */
const DEFLATED_BYTES = 128 * 2 ** 20;
const DEFLATED_MAX_RESTART = 200;
const DEFLATED_MAX_ITERS = 6_000;

/**
 * GMRES with a longer restart and a two-level preconditioner, for the loop `gmres` stalls on: ILU(0), then a
 * correction along the all-ones vector, the direction in which a loop that rarely exits is nearly singular
 * (every state's cost rising together) and which ILU(0) cannot see. A 53,817-state loop of a held
 * Quarterstaff stalled at 4.4% of ‖b‖ through 20,000 iterations of `gmres`; this settles it in ~400
 * (2026-11-18). The answer is accepted on the same residual check as `gmres`'s, so it is exact to the same
 * standard. The preconditioner is linear and fixed, so the update is M⁻¹·(V·y): no second set of vectors.
 */
export function solveDeflated(A: SparseMatrix, f: { lu: Float64Array; diagAt: Int32Array }, b: Float64Array, x: Float64Array): boolean {
  const n = A.n;
  if (norm(b) === 0) { x.fill(0); return true; }
  const restart = Math.max(30, Math.min(DEFLATED_MAX_RESTART, Math.floor(DEFLATED_BYTES / (8 * n)) - 1));
  const ones = new Float64Array(n).fill(1);
  const Ae = new Float64Array(n);
  multiply(A, ones, Ae);
  let eAe = 0;
  for (let i = 0; i < n; i++) eAe += Ae[i]!;
  const tmp = new Float64Array(n);
  /** z = M⁻¹·v: ILU(0), then the residual's mean taken out along the ones vector (a Galerkin step). */
  const prec = (v: Float64Array, z: Float64Array): void => {
    precondition(A, f, v, z);
    if (!(eAe !== 0)) return;
    multiply(A, z, tmp);
    let s = 0;
    for (let i = 0; i < n; i++) s += v[i]! - tmp[i]!;
    const c = s / eAe;
    for (let i = 0; i < n; i++) z[i] = z[i]! + c;
  };
  const settled = settler(A, b);
  const V = Array.from({ length: restart + 1 }, () => new Float64Array(n));
  const H = new Float64Array((restart + 1) * restart);
  const cs = new Float64Array(restart), sn = new Float64Array(restart), g = new Float64Array(restart + 1);
  const w = new Float64Array(n);
  const z = new Float64Array(n);
  const residual = (): number => {
    multiply(A, x, w);
    for (let i = 0; i < n; i++) w[i] = b[i]! - w[i]!;
    return norm(w);
  };
  let iters = 0;
  let last = Infinity;
  while (iters < DEFLATED_MAX_ITERS) {
    const beta = residual();
    if (settled(beta, x)) return true;
    if (beta > 0.9 * last) return false; // stalled for good
    last = beta;
    const v0 = V[0]!;
    for (let i = 0; i < n; i++) v0[i] = w[i]! / beta;
    g.fill(0);
    g[0] = beta;
    let j = 0;
    for (; j < restart && iters < DEFLATED_MAX_ITERS; j++, iters++) {
      const vj1 = V[j + 1]!;
      prec(V[j]!, z);
      multiply(A, z, vj1);
      const hn = gramSchmidt(V, j, vj1, H, restart, n); // modified Gram-Schmidt
      H[(j + 1) * restart + j] = hn;
      if (hn > 0) for (let q = 0; q < n; q++) vj1[q] = vj1[q]! / hn;
      for (let i = 0; i < j; i++) {
        const a = H[i * restart + j]!, c = H[(i + 1) * restart + j]!;
        H[i * restart + j] = cs[i]! * a + sn[i]! * c;
        H[(i + 1) * restart + j] = -sn[i]! * a + cs[i]! * c;
      }
      const a = H[j * restart + j]!, c = H[(j + 1) * restart + j]!;
      const d = Math.hypot(a, c);
      if (d === 0) return false;
      cs[j] = a / d; sn[j] = c / d;
      H[j * restart + j] = d;
      H[(j + 1) * restart + j] = 0;
      g[j + 1] = -sn[j]! * g[j]!;
      g[j] = cs[j]! * g[j]!;
      if (Math.abs(g[j + 1]!) <= 0.1 * RESIDUAL * beta || hn === 0) { j++; break; }
    }
    const y = new Float64Array(j);
    for (let i = j - 1; i >= 0; i--) {
      let s = g[i]!;
      for (let k = i + 1; k < j; k++) s -= H[i * restart + k]! * y[k]!;
      y[i] = s / H[i * restart + i]!;
    }
    // x += M⁻¹·(V·y), into `w` first (free until the next residual).
    w.fill(0);
    for (let k = 0; k < j; k++) { const vk = V[k]!; const yk = y[k]!; for (let q = 0; q < n; q++) w[q] = w[q]! + yk * vk[q]!; }
    prec(w, z);
    for (let q = 0; q < n; q++) x[q] = x[q]! + z[q]!;
    for (let q = 0; q < n; q++) if (!Number.isFinite(x[q]!)) return false;
  }
  return settled(residual(), x);
}

/**
 * Modified Gram-Schmidt of `w` against `V[0..j]`: `H[i·stride + j]` gets each coefficient, `w` what is left of
 * it; returns ‖w‖ after. The same arithmetic, to the last bit, as summing each coefficient in one pass over `w`
 * and taking it off in the next (and `norm` after): each sum still adds its products in index order, each
 * product read off `w` as it stands once the vector before is taken off. Only the passes are merged: the
 * pass taking `V[i]` off also sums the product with `V[i+1]` (the norm, after the last), which halves the
 * passes over `w` (2026-12-11: GMRES's Gram-Schmidt was over half its time on a 4-mod Boots' start-over).
 */
export function gramSchmidt(V: readonly Float64Array[], j: number, w: Float64Array, H: Float64Array, stride: number, n: number): number {
  const v0 = V[0]!;
  let h = 0;
  for (let q = 0; q < n; q++) h += w[q]! * v0[q]!;
  for (let i = 0; i <= j; i++) {
    H[i * stride + j] = h;
    const vi = V[i]!;
    let s = 0;
    if (i < j) {
      const next = V[i + 1]!;
      for (let q = 0; q < n; q++) { const t = w[q]! - h * vi[q]!; w[q] = t; s += t * next[q]!; }
    } else {
      for (let q = 0; q < n; q++) { const t = w[q]! - h * vi[q]!; w[q] = t; s += t * t; }
    }
    h = s;
  }
  return Math.sqrt(h);
}

/** Restarted GMRES(`RESTART`), right-preconditioned by `f`. True when it settles; false on a stall. */
function gmres(A: SparseMatrix, f: { lu: Float64Array; diagAt: Int32Array }, b: Float64Array, x: Float64Array): boolean {
  const n = A.n;
  const bNorm = norm(b);
  if (bNorm === 0) { x.fill(0); return true; }
  const V = Array.from({ length: RESTART + 1 }, () => new Float64Array(n));
  const Z = Array.from({ length: RESTART }, () => new Float64Array(n));
  const H = new Float64Array((RESTART + 1) * RESTART);
  const cs = new Float64Array(RESTART), sn = new Float64Array(RESTART), g = new Float64Array(RESTART + 1);
  const w = new Float64Array(n);
  const residual = (): number => {
    multiply(A, x, w);
    for (let i = 0; i < n; i++) w[i] = b[i]! - w[i]!;
    return norm(w);
  };
  // Settled when the residual is within RESIDUAL of the right-hand side, or (a backward error) of what the
  // matrix does to the answer: ‖b − A·x‖ ≤ RESIDUAL·(‖A‖·‖x‖ + ‖b‖), the standard a dense solve meets. On a
  // badly scaled loop the first is under rounding and cannot be met: a 15,011-state Whittling loop stalled at
  // 1.48e-13 of ‖b‖ through all 20,000 iterations, 29 s, and the craft fell back to sweeps (2026-11-18).
  const aNorm = frobenius(A);
  const settled = (r: number): boolean => r <= RESIDUAL * bNorm || r <= RESIDUAL * (aNorm * norm(x) + bNorm);
  let iters = 0;
  let last = Infinity;
  while (iters < MAX_ITERS) {
    const beta = residual();
    if (settled(beta)) return true;
    // A restart that cut the residual by under a tenth is stalled on rounding: more iterations cannot help.
    if (beta > 0.9 * last) return false;
    last = beta;
    const v0 = V[0]!;
    for (let i = 0; i < n; i++) v0[i] = w[i]! / beta;
    g.fill(0);
    g[0] = beta;
    let j = 0;
    for (; j < RESTART && iters < MAX_ITERS; j++, iters++) {
      // Right preconditioning: the Krylov space of A·M⁻¹, so the residual tracked is the real one.
      precondition(A, f, V[j]!, Z[j]!);
      const vj1 = V[j + 1]!;
      multiply(A, Z[j]!, vj1);
      // Modified Gram-Schmidt, each pass taking off one vector and summing the next one's product (or, after
      // the last, the norm) as it goes: the same sums, each in the same order, as one pass to sum and one to
      // take off (`gramSchmidt`), in half the passes over the new vector.
      const hn = gramSchmidt(V, j, vj1, H, RESTART, n);
      H[(j + 1) * RESTART + j] = hn;
      if (hn > 0) for (let q = 0; q < n; q++) vj1[q] = vj1[q]! / hn;
      for (let i = 0; i < j; i++) { // earlier rotations on the new column
        const a = H[i * RESTART + j]!, c = H[(i + 1) * RESTART + j]!;
        H[i * RESTART + j] = cs[i]! * a + sn[i]! * c;
        H[(i + 1) * RESTART + j] = -sn[i]! * a + cs[i]! * c;
      }
      const a = H[j * RESTART + j]!, c = H[(j + 1) * RESTART + j]!;
      const d = Math.hypot(a, c);
      if (d === 0) return false;
      cs[j] = a / d; sn[j] = c / d;
      H[j * RESTART + j] = d;
      H[(j + 1) * RESTART + j] = 0;
      g[j + 1] = -sn[j]! * g[j]!;
      g[j] = cs[j]! * g[j]!;
      if (Math.abs(g[j + 1]!) <= 0.1 * RESIDUAL * bNorm || hn === 0) { j++; break; }
    }
    // Back-substitute y from the triangular H, then x += Z·y.
    const y = new Float64Array(j);
    for (let i = j - 1; i >= 0; i--) {
      let s = g[i]!;
      for (let k = i + 1; k < j; k++) s -= H[i * RESTART + k]! * y[k]!;
      y[i] = s / H[i * RESTART + i]!;
    }
    for (let k = 0; k < j; k++) { const zk = Z[k]!; const yk = y[k]!; for (let q = 0; q < n; q++) x[q] = x[q]! + yk * zk[q]!; }
    for (let q = 0; q < n; q++) if (!Number.isFinite(x[q]!)) return false;
  }
  return settled(residual());
}
