/**
 * How often a run of the plan stands on each state on its way to the goal (`visitRate`, markovRoute.ts): how often it
 * gets there × how likely it reaches the goal from there. Both by repeated sweeps, each state's next value a sum over its
 * arrows, up to 1,000 of them, which a big plan uses in full.
 *
 * A state's sum is taken in its arrows' own order, so it is the same to the bit whichever state is summed first. So the
 * states are summed a row length at a time: every row of a group takes the same number of turns, which the processor
 * guesses right, where rows of mixed lengths cost it a wrong guess each (measured 2026-12-23: half the time).
 */

/** States by position 0…n-1, the root first; `in*` the arrows into each, `out*` the arrows out of it, restarts left out. */
export interface PlanWalk {
  readonly inStart: Int32Array;
  readonly inFrom: Int32Array;
  readonly inProb: Float64Array;
  readonly outStart: Int32Array;
  readonly outTo: Int32Array;
  readonly outProb: Float64Array;
  /** 1 where the state is finished. */
  readonly goal: Uint8Array;
}

const MAX_SWEEPS = 1000;
const SETTLED = 1e-12;

/**
 * Sweeps `x[j] = base(j) + Σ prob · x[to]` from `x = base` until no value moves by more than `SETTLED`. A state in
 * `fixed` keeps its `base` (its row is not read).
 */
function settle(start: Int32Array, to: Int32Array, prob: Float64Array, base: Float64Array, fixed?: Uint8Array): Float64Array {
  const n = base.length;
  const lengthOf = (j: number): number => (fixed?.[j] === 1 ? 0 : start[j + 1]! - start[j]!);
  let longest = 0;
  for (let j = 0; j < n; j++) longest = Math.max(longest, lengthOf(j));
  // The states renumbered by row length: length `l` at `first[l]`…`first[l + 1]`.
  const first = new Int32Array(longest + 2);
  for (let j = 0; j < n; j++) first[lengthOf(j) + 1]!++;
  for (let l = 0; l <= longest; l++) first[l + 1]! += first[l]!;
  const fill = first.slice();
  const place = new Int32Array(n);
  const stateAt = new Int32Array(n);
  for (let j = 0; j < n; j++) {
    const at = fill[lengthOf(j)]!++;
    place[j] = at;
    stateAt[at] = j;
  }
  const rowTo = new Int32Array(start[n]!);
  const rowProb = new Float64Array(start[n]!);
  const own = new Float64Array(n);
  for (let at = 0, e = 0; at < n; at++) {
    const j = stateAt[at]!;
    own[at] = base[j]!;
    for (let q = start[j]!, end = q + lengthOf(j); q < end; q++) {
      rowTo[e] = place[to[q]!]!;
      rowProb[e++] = prob[q]!;
    }
  }

  let cur = own.slice();
  let next = new Float64Array(n);
  for (let sweep = 0; sweep < MAX_SWEEPS; sweep++) {
    let moved = 0;
    let e = 0;
    for (let l = 0; l <= longest; l++) {
      let at = first[l]!;
      const end = first[l + 1]!;
      // Four states of a length side by side, so that the processor adds to one while it waits on another's sum.
      for (; at + 3 < end; at += 4) {
        const e1 = e + l, e2 = e1 + l, e3 = e2 + l;
        let a0 = own[at]!, a1 = own[at + 1]!, a2 = own[at + 2]!, a3 = own[at + 3]!;
        for (let k = 0; k < l; k++) {
          a0 += rowProb[e + k]! * cur[rowTo[e + k]!]!;
          a1 += rowProb[e1 + k]! * cur[rowTo[e1 + k]!]!;
          a2 += rowProb[e2 + k]! * cur[rowTo[e2 + k]!]!;
          a3 += rowProb[e3 + k]! * cur[rowTo[e3 + k]!]!;
        }
        e = e3 + l;
        next[at] = a0; next[at + 1] = a1; next[at + 2] = a2; next[at + 3] = a3;
        const d0 = Math.abs(a0 - cur[at]!), d1 = Math.abs(a1 - cur[at + 1]!), d2 = Math.abs(a2 - cur[at + 2]!), d3 = Math.abs(a3 - cur[at + 3]!);
        if (d0 > moved) moved = d0;
        if (d1 > moved) moved = d1;
        if (d2 > moved) moved = d2;
        if (d3 > moved) moved = d3;
      }
      for (; at < end; at++) {
        let acc = own[at]!;
        for (let k = 0; k < l; k++, e++) acc += rowProb[e]! * cur[rowTo[e]!]!;
        next[at] = acc;
        const d = Math.abs(acc - cur[at]!);
        if (d > moved) moved = d;
      }
    }
    [cur, next] = [next, cur];
    if (moved <= SETTLED) break;
  }
  return Float64Array.from(place, (at) => cur[at]!);
}

/** Each state's visit rate, by position. */
export function visitRates(w: PlanWalk): Float64Array {
  const root = new Float64Array(w.goal.length);
  root[0] = 1;
  const reached = settle(w.inStart, w.inFrom, w.inProb, root);
  const finishes = settle(w.outStart, w.outTo, w.outProb, Float64Array.from(w.goal), w.goal);
  return reached.map((r, j) => r * finishes[j]!);
}
