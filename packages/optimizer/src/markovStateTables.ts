// Compact per-state bookkeeping for the MDP solve (markovFromItem.ts) and the split at the fracture
// (markovSplit.ts): flags and small numbers in typed arrays that grow with the lattice, instead of a
// `Set<number>` or `Map<number, number>` entry per state, and a plan's successors as index arrays
// instead of a Map of key arrays. None of it changes what is read, or the order it is read in.

import type { StateEncoder, StateKey } from './markovState.ts';
import { FRAC_NONE, decodeState, withFrac } from './markovState.ts';

/** A byte per state index, 0 until set; grows as the lattice does. */
export class StateBytes {
  private a: Uint8Array;
  constructor(size = 1024) { this.a = new Uint8Array(Math.max(16, size)); }
  get(i: number): number { return i < this.a.length ? this.a[i]! : 0; }
  set(i: number, v: number): void {
    if (i >= this.a.length) {
      let n = this.a.length * 2;
      while (n <= i) n *= 2;
      const b = new Uint8Array(n);
      b.set(this.a);
      this.a = b;
    }
    this.a[i] = v;
  }
  /** `v` at each of the `n` states listed in `at` from `from` on. */
  setAll(at: Int32Array, from: number, n: number, v: number): void {
    for (let j = from, end = from + n; j < end; j++) {
      const i = at[j]!;
      if (i < this.a.length) this.a[i] = v; else this.set(i, v);
    }
  }
}

/** An Int32 per state index, `fill` until set; grows as the lattice does. */
export class StateInts {
  private a: Int32Array;
  private readonly fill: number;
  constructor(fill = 0, size = 1024) { this.fill = fill; this.a = new Int32Array(Math.max(16, size)).fill(fill); }
  get(i: number): number { return i < this.a.length ? this.a[i]! : this.fill; }
  set(i: number, v: number): void {
    if (i >= this.a.length) {
      let n = this.a.length * 2;
      while (n <= i) n *= 2;
      const b = new Int32Array(n).fill(this.fill);
      b.set(this.a);
      this.a = b;
    }
    this.a[i] = v;
  }
}

/** A growable list of numbers held as Int32 (`Int32Array`) or f64 (`Float64Array`): `push`, then `done`. */
export class GrowList<T extends Int32Array | Float64Array> {
  private n = 0;
  private a: T;
  private readonly make: (n: number) => T;
  // No parameter properties: a node worker loads this file as TypeScript by stripping types alone.
  constructor(a: T, make: (n: number) => T) { this.a = a; this.make = make; }
  get length(): number { return this.n; }
  push(v: number): void {
    if (this.n === this.a.length) {
      const b = this.make(Math.max(16, this.a.length * 2));
      b.set(this.a);
      this.a = b;
    }
    this.a[this.n++] = v;
  }
  /** The values pushed, as an array of exactly that length (a copy: the spare capacity is let go). */
  done(): T { return this.a.slice(0, this.n) as T; }
}
export const int32List = (): GrowList<Int32Array> => new GrowList(new Int32Array(1024), (n) => new Int32Array(n));
export const float64List = (): GrowList<Float64Array> => new GrowList(new Float64Array(1024), (n) => new Float64Array(n));

/**
 * Where the plan's move at each state can land, over a solve's own key list: state i's successors are
 * `keys[to[e]]` for e in [start[i], start[i + 1]), in the order the plan's outcomes were listed. A state with
 * no move (unopened, a goal) has none.
 */
export interface PlanNext {
  readonly keys: readonly StateKey[];
  readonly start: Int32Array;
  readonly to: Int32Array;
}

/**
 * `MarkovResult.plainValues.canon`, made outside the solve so the result does not hold the solve: a closure
 * made inside it keeps everything any of its closures read (the moves among them) for as long as the result
 * is held. A split at the fracture holds its first solve's result to the end, so that was a whole solve's
 * moves kept through every piece (2026-11-19).
 */
export function canonFor(fracture: boolean, encode: StateEncoder): (k: StateKey) => StateKey | undefined {
  return (k) => {
    const st = decodeState(k.replace(/~\d+/, '') as StateKey);
    if ((st.frac ?? FRAC_NONE) !== FRAC_NONE && !fracture) return undefined;
    return withFrac(encode(st.present, st.blocked, st.jp, st.js, st.flagged, st.rarity, st.extra ?? 0), st.frac);
  };
}
