import { describe, expect, it } from 'vitest';
import { visitRates, type PlanWalk } from './markovVisitRates.ts';

/** The sweeps as they were written before the states were grouped by row length (2026-12-23), a state at a time. */
function plain(w: PlanWalk): Float64Array {
  const M = w.goal.length;
  const settle = (sumAt: (j: number, prev: Float64Array) => number, init: Float64Array): Float64Array => {
    let cur: Float64Array = init;
    let next: Float64Array = new Float64Array(M);
    for (let round = 0; round < 1000; round++) {
      let delta = 0;
      for (let j = 0; j < M; j++) {
        next[j] = sumAt(j, cur);
        delta = Math.max(delta, Math.abs(next[j]! - cur[j]!));
      }
      [cur, next] = [next, cur];
      if (delta <= 1e-12) break;
    }
    return cur;
  };
  const forward = settle((j, prev) => {
    let acc = j === 0 ? 1 : 0;
    for (let q = w.inStart[j]!; q < w.inStart[j + 1]!; q++) acc += prev[w.inFrom[q]!]! * w.inProb[q]!;
    return acc;
  }, Float64Array.from({ length: M }, (_, j) => (j === 0 ? 1 : 0)));
  const toGoal = settle((j, prev) => {
    if (w.goal[j] === 1) return 1;
    let acc = 0;
    for (let q = w.outStart[j]!; q < w.outStart[j + 1]!; q++) acc += w.outProb[q]! * prev[w.outTo[q]!]!;
    return acc;
  }, Float64Array.from(w.goal));
  return forward.map((f, j) => f * toGoal[j]!);
}

/** A chain of `n` states, rows of 0 to 9 arrows, each losing `lost` of its chance; every 11th state finished. */
function chain(n: number, lost: number, seed: number): PlanWalk {
  let s = seed;
  const r = (): number => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 2 ** 24; };
  const rows = Array.from({ length: n }, (_, j) => {
    const row = Array.from({ length: j === 0 ? 5 : Math.floor(r() * 10) }, () => ({ to: Math.floor(r() * n), w: r() + 0.01 }));
    const total = row.reduce((a, b) => a + b.w, 0);
    return row.map((a) => ({ to: a.to, p: ((1 - lost) * a.w) / total }));
  });
  const into: { from: number; p: number }[][] = rows.map(() => []);
  rows.forEach((row, from) => { for (const a of row) into[a.to]!.push({ from, p: a.p }); });
  const starts = (list: readonly (readonly unknown[])[]): Int32Array => {
    const at = new Int32Array(n + 1);
    list.forEach((row, j) => { at[j + 1] = at[j]! + row.length; });
    return at;
  };
  return {
    inStart: starts(into), inFrom: Int32Array.from(into.flat(), (a) => a.from), inProb: Float64Array.from(into.flat(), (a) => a.p),
    outStart: starts(rows), outTo: Int32Array.from(rows.flat(), (a) => a.to), outProb: Float64Array.from(rows.flat(), (a) => a.p),
    // Finished states keep arrows here: their rows are not to be read.
    goal: Uint8Array.from({ length: n }, (_, j) => (j % 11 === 10 ? 1 : 0)),
  };
}

const bits = (v: Float64Array): string[] => Array.from(new BigUint64Array(v.buffer, v.byteOffset, v.length), String);

describe('how often a plan stands on each state', () => {
  // One that settles within the 1,000 sweeps, one the cap stops, and the smallest there is.
  for (const [name, w] of [
    ['a chain that settles', chain(400, 0.2, 7)], ['a chain the sweep cap stops', chain(400, 0, 8)], ['one state', chain(1, 0.5, 9)],
  ] as const) {
    it(`${name}: the plain sweeps' answer, to the last bit`, () => {
      const got = visitRates(w);
      expect(bits(got)).toEqual(bits(plain(w)));
      if (w.goal.length > 1) expect(got.filter((x) => x > 0).length).toBeGreaterThan(100);
    });
  }

  // Small chains settle on one state's last move, whichever of the four side by side it is.
  it('small chains of every shape: stops on the same sweep as the plain ones', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const w = chain(4 + (seed % 23), 0.05 + (seed % 7) / 20, seed);
      expect(bits(visitRates(w))).toEqual(bits(plain(w)));
    }
  });
});
