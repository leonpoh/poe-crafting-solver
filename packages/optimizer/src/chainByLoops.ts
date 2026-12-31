// A policy's chain solved one LOOP at a time: the exact cost of every state under a fixed plan, with memory
// set by the largest loop rather than by the whole chain (markovExactPhaseA.ts uses it).
//
// A plan's chain is a graph: each state moves to the states its move can land on. Its strongly connected
// components — the loops — are solved from the goal backwards: by the time a loop is solved, every state it
// can leave to already has its cost, so those costs are constants on its right-hand side. Each loop is a
// small dense solve (`solveDenseInPlace`); a state in no loop is one division. The answer is the same linear
// system's, to rounding, as one dense solve over everything; only the order of elimination differs.
//
// Memory: the transitions (CSR, proportional to the chain), one k × k matrix for a loop of up to
// `DENSE_LOOP_MAX` states, and a sparse solve's vectors for a bigger one — proportional to the craft, not its
// square. Time: Σ k³/3 over the small loops, against M³/3 for the whole chain at once.

import { solveDenseInPlace } from './denseSolve.ts';
import { solveSparse } from './sparseSolve.ts';

/**
 * Loops up to this size are solved dense (k³/3 multiply-adds); bigger ones sparse (sparseSolve.ts), which
 * measured 0.1 s on a 6,047-state loop the dense solve took 1.5 s over (2026-11-18).
 */
export const DENSE_LOOP_MAX = 500;
/**
 * A loop the sparse solve could not settle is solved dense after all, up to this size: 512 MB of matrix,
 * the maintainer's memory cap (2026-11-17). Past it the plan is refused and the caller sweeps instead.
 */
export const DENSE_FALLBACK_MAX = 8_000;

/** The chain under a fixed plan: unknowns 0..m-1, and what each one's move costs and where it lands. */
export interface LoopChain {
  readonly m: number;
  /** Row r's outgoing transitions: `to[start[r] .. start[r+1])` (other unknowns), with probabilities `p`. */
  readonly start: Int32Array;
  readonly to: Int32Array;
  readonly p: Float64Array;
  /** The diagonal: 1 − the chance the move leaves the state where it was. */
  readonly diag: Float64Array;
  /** The constant side: the move's cost, plus what landing on a goal costs. */
  readonly b: Float64Array;
}

/**
 * Solve `diag·x − Σ p·x[to] = b` for every unknown, written into `x`. False when a loop's system is singular,
 * a sparse solve does not reach its residual, or a cost is not finite (the plan cannot finish from it).
 */
/** How a chain split, for measuring: its loops, the largest, and how many were solved sparse. */
export interface LoopStats { loops: number; largest: number; sparse?: number }

export function solveByLoops(c: LoopChain, x: Float64Array, stats?: LoopStats): boolean {
  const { m, start, to, p, diag, b } = c;
  // Tarjan's strongly connected components, iteratively (a chain can be tens of thousands deep). A
  // component is emitted only after every component it can reach: exactly the order to solve them in.
  const index = new Int32Array(m).fill(-1);
  const low = new Int32Array(m);
  const onStack = new Uint8Array(m);
  const stack = new Int32Array(m);
  let sp = 0;
  const callV = new Int32Array(m);
  const callE = new Int32Array(m);
  let next = 0;
  const comp = new Int32Array(m).fill(-1);
  const members: number[] = [];
  const local = new Int32Array(m).fill(-1);
  let loops = 0, largest = 0;
  let sparse = 0;

  const solveComponent = (list: readonly number[], id: number): boolean => {
    const k = list.length;
    loops++;
    if (k > largest) largest = k;
    if (k === 1) {
      const r = list[0]!;
      let rhs = b[r]!;
      let d = diag[r]!;
      for (let e = start[r]!; e < start[r + 1]!; e++) {
        const t = to[e]!;
        if (t === r) d -= p[e]!;
        else rhs += p[e]! * x[t]!;
      }
      const v = rhs / d;
      if (!Number.isFinite(v) || !(d > 0)) return false;
      x[r] = v;
      return true;
    }
    for (let i = 0; i < k; i++) local[list[i]!] = i;
    if (k > DENSE_LOOP_MAX) {
      if (solveLoopSparse(list, id)) return true;
      if (k > DENSE_FALLBACK_MAX) return false;
      for (let i = 0; i < k; i++) local[list[i]!] = i; // the sparse solve cleared them
    }
    const A = new Float64Array(k * k);
    const rhs = new Float64Array(k);
    for (let i = 0; i < k; i++) {
      const r = list[i]!;
      A[i * k + i] = diag[r]!;
      let s = b[r]!;
      for (let e = start[r]!; e < start[r + 1]!; e++) {
        const t = to[e]!;
        if (comp[t] === id) A[i * k + local[t]!] = A[i * k + local[t]!]! - p[e]!;
        else s += p[e]! * x[t]!;
      }
      rhs[i] = s;
    }
    if (!solveDenseInPlace(A, k, [rhs])) { for (const r of list) local[r] = -1; return false; }
    let ok = true;
    for (let i = 0; i < k; i++) {
      if (!Number.isFinite(rhs[i]!)) ok = false;
      x[list[i]!] = rhs[i]!;
      local[list[i]!] = -1;
    }
    return ok;
  };

  /** One row's entries while it is put together (`solveLoopSparse`): grown as needed, kept between rows and loops. */
  let rowCol = new Int32Array(64);
  let rowVal = new Float64Array(64);
  /** A loop too big for a dense matrix: its rows as a sparse matrix, columns sorted, repeats summed. */
  const solveLoopSparse = (list: readonly number[], id: number): boolean => {
    const k = list.length;
    let nnz = 0;
    for (const r of list) nnz += 1 + start[r + 1]! - start[r]!;
    const rowStart = new Int32Array(k + 1);
    const col = new Int32Array(nnz);
    const val = new Float64Array(nnz);
    const rhs = new Float64Array(k);
    const guess = new Float64Array(k);
    let q = 0;
    for (let i = 0; i < k; i++) {
      const r = list[i]!;
      rowStart[i] = q;
      let s = b[r]!;
      // The row's entries in the order met (the diagonal first), then sorted by column, stably, so repeats of a
      // column are summed in that order (`sortRow`).
      let d = 0;
      if (rowCol.length < 1 + start[r + 1]! - start[r]!) { rowCol = new Int32Array(2 * (1 + start[r + 1]! - start[r]!)); rowVal = new Float64Array(rowCol.length); }
      rowCol[d] = i; rowVal[d] = diag[r]!; d++;
      for (let e = start[r]!; e < start[r + 1]!; e++) {
        const t = to[e]!;
        if (comp[t] === id) { rowCol[d] = local[t]!; rowVal[d] = -p[e]!; d++; }
        else s += p[e]! * x[t]!;
      }
      sortRow(rowCol, rowVal, d);
      for (let j = 0; j < d; j++) {
        const cI = rowCol[j]!, v = rowVal[j]!;
        if (q > rowStart[i]! && col[q - 1] === cI) val[q - 1] = val[q - 1]! + v;
        else { col[q] = cI; val[q] = v; q++; }
      }
      rhs[i] = s;
      // Start from what `x` already holds for this state, when it holds a cost — the plan before this one,
      // in policy iteration (markovExactPhaseA.ts), whose loop changed in a few moves at most. GMRES ends
      // on the same residual either way; a near start needs fewer iterations to reach it.
      const prev = x[r]!;
      guess[i] = prev !== 0 && Number.isFinite(prev) ? prev : s / diag[r]!;
    }
    rowStart[k] = q;
    const ok = solveSparse({ n: k, rowStart, col: col.subarray(0, q), val: val.subarray(0, q) }, rhs, guess);
    let finite = ok;
    for (let i = 0; i < k; i++) {
      local[list[i]!] = -1;
      if (!ok) continue;
      if (!Number.isFinite(guess[i]!)) finite = false;
      x[list[i]!] = guess[i]!;
    }
    if (finite) sparse++;
    return finite;
  };

  for (let root = 0; root < m; root++) {
    if (index[root] !== -1) continue;
    let depth = 0;
    callV[0] = root;
    callE[0] = start[root]!;
    index[root] = low[root] = next++;
    stack[sp++] = root;
    onStack[root] = 1;
    while (depth >= 0) {
      const v = callV[depth]!;
      if (callE[depth]! < start[v + 1]!) {
        const e = callE[depth]!;
        callE[depth] = e + 1;
        const w = to[e]!;
        if (index[w] === -1) {
          index[w] = low[w] = next++;
          stack[sp++] = w;
          onStack[w] = 1;
          depth++;
          callV[depth] = w;
          callE[depth] = start[w]!;
        } else if (onStack[w] === 1 && index[w]! < low[v]!) {
          low[v] = index[w]!;
        }
        continue;
      }
      if (low[v] === index[v]) {
        members.length = 0;
        const id = v;
        for (;;) {
          const w = stack[--sp]!;
          onStack[w] = 0;
          comp[w] = id;
          members.push(w);
          if (w === v) break;
        }
        if (!solveComponent(members, id)) { if (stats) { stats.loops = loops; stats.largest = largest; stats.sparse = sparse; } return false; }
      }
      depth--;
      if (depth >= 0) {
        const u = callV[depth]!;
        if (low[v]! < low[u]!) low[u] = low[v]!;
      }
    }
  }
  if (stats) { stats.loops = loops; stats.largest = largest; stats.sparse = sparse; }
  return true;
}

/**
 * Sorts a row's first `d` entries by column, stably: entries of one column keep the order they were met in, as the
 * array sort of [column, value] pairs this replaces kept them (that sort is stable), so their sum is the same to the
 * last bit. Insertion sort for a short row; a long one goes through that same stable sort. The pairs it allocated
 * were most of what a 4-mod Boots' step 2 able to start over allocated in its loop solves (5.8 GB, 2026-12-12).
 */
export function sortRow(col: Int32Array, val: Float64Array, d: number): void {
  if (d > SORT_ROW_INSERTION) {
    const pairs: [number, number][] = [];
    for (let j = 0; j < d; j++) pairs.push([col[j]!, val[j]!]);
    pairs.sort((u, v) => u[0] - v[0]);
    for (let j = 0; j < d; j++) { col[j] = pairs[j]![0]; val[j] = pairs[j]![1]; }
    return;
  }
  for (let j = 1; j < d; j++) {
    const c = col[j]!, v = val[j]!;
    let at = j - 1;
    while (at >= 0 && col[at]! > c) { col[at + 1] = col[at]!; val[at + 1] = val[at]!; at--; }
    col[at + 1] = c; val[at + 1] = v;
  }
}

/** Rows longer than this are sorted by the array sort (`sortRow`): insertion sort's cost grows with the square. */
const SORT_ROW_INSERTION = 64;
