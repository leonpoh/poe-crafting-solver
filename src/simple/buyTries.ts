// How often a half-made item finishes its step before the plan throws it away, for every item of a step at once.
//
// An item bought partway is not always one purchase: a Bloodvial that lands 1 time in 4 costs four of them. From the
// solved table: the chance `q` that following the plan's moves reaches a finish before a start over, and what a start
// over leaves to pay (`again`, a new base included). What one try spends is then `value − (1 − q) × again`, and buying
// a new item on each miss costs `(price + spend) / q` in all.
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';

export interface Tries {
  /** By state key: the chance the step finishes from there before a start over. */
  readonly chance: (key: string) => number | undefined;
  /** What is left of the step after a start over, the new base included. */
  readonly again: number;
}

/** How many moves are walked before giving up: a few hundredths of a second. The offers then count one purchase. */
export const TRIES_MOVES = 12_000_000;
/** Settled once no chance moves more than this in a pass. */
const SETTLED = 1e-9;

const kept = new WeakMap<RouteTable, Tries | null>();

/** Null where the plan never starts over (one item always does), or where the table is too long to walk at once. */
export function triesOf(t: RouteTable, maxMoves = TRIES_MOVES): Tries | null {
  const had = kept.get(t);
  if (had !== undefined) return had;
  const out = walk(t, maxMoves);
  kept.set(t, out);
  return out;
}

function walk(t: RouteTable, maxMoves: number): Tries | null {
  const n = t.keys.length;
  const q = new Float64Array(n);
  let again = NaN;
  const order: number[] = [];
  for (let i = 0; i < n; i++) {
    if (t.goal[i] === 1) { q[i] = 1; continue; }
    const a = t.act[i]!;
    if (a < 0) continue;
    if (t.actions[a]!.currency === 'restart') { again = t.value[i]!; continue; }
    order.push(i);
  }
  if (!Number.isFinite(again)) return null;
  // Cheapest to finish first: most moves land nearer the finish, so one pass carries a chance most of the way.
  order.sort((a, b) => t.value[a]! - t.value[b]!);
  let walked = 0;
  for (;;) {
    let moved = 0;
    for (const i of order) {
      let sum = 0;
      let stay = 0;
      for (let j = t.outStart[i]!; j < t.outStart[i + 1]!; j++) {
        const to = t.outTo[j]!;
        if (to === i) stay += t.outProb[j]!;
        else sum += t.outProb[j]! * q[to]!;
      }
      walked += t.outStart[i + 1]! - t.outStart[i]!;
      const next = stay < 1 ? sum / (1 - stay) : 0;
      moved = Math.max(moved, Math.abs(next - q[i]!));
      q[i] = next;
    }
    if (moved < SETTLED) break;
    if (walked > maxMoves) return null;
  }
  let at: Map<string, number> | undefined;
  return { again, chance: (key) => { at ??= new Map(t.keys.map((k, i) => [k as string, i])); const i = at.get(key); return i === undefined ? undefined : q[i]; } };
}
