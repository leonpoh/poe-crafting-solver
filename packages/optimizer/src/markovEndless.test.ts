import { describe, it, expect } from 'vitest';
import { endlessStates } from './markovEndless.ts';

/** A chain from rows of [to, chance] outcomes. */
const chain = (rows: readonly (readonly (readonly [number, number])[])[]): { start: Int32Array; to: Int32Array; pr: Float64Array } => {
  const start = new Int32Array(rows.length + 1);
  const to: number[] = [];
  const pr: number[] = [];
  rows.forEach((r, i) => { for (const [t, p] of r) { to.push(t); pr.push(p); } start[i + 1] = to.length; });
  return { start, to: Int32Array.from(to), pr: Float64Array.from(pr) };
};

// The states a fixed plan never finishes from cost Infinity, and are kept out of the linear solve that once turned
// them into negative costs (a white Shrine Sceptre's step 2 at −4.7×10^18 ex, 2026-12-03).
describe('the states a plan never ends from', () => {
  it('finds a closed loop, and only it', () => {
    // 0 → 1 or 2; 1 ↔ 3 forever; 2 → 4 (an end); 5 only to itself.
    const { start, to, pr } = chain([[[1, 0.5], [2, 0.5]], [[3, 1]], [[4, 1]], [[1, 1]], [], [[5, 1]]]);
    const isEnd = Uint8Array.from([0, 0, 0, 0, 1, 0]);
    expect([...endlessStates(6, isEnd, start, to, pr)]).toEqual([0, 1, 0, 1, 0, 1]);
  });

  it('reads a long way out as a way out, and a zero chance as none', () => {
    // 0 → 1 → 2 → 0 with a sliver out of 2; 3 → the end only with chance 0.
    const { start, to, pr } = chain([[[1, 1]], [[2, 1]], [[0, 1 - 1e-12], [4, 1e-12]], [[3, 1], [4, 0]], []]);
    const isEnd = Uint8Array.from([0, 0, 0, 0, 1]);
    expect([...endlessStates(5, isEnd, start, to, pr)]).toEqual([0, 0, 0, 1, 0]);
  });

  /** The plain fixpoint: a state ends once one of its real outcomes does. */
  const reference = (n: number, isEnd: Uint8Array, start: Int32Array, to: Int32Array, pr: Float64Array): number[] => {
    const ends = Array.from(isEnd);
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 0; i < n; i++) for (let e = start[i]!; e < start[i + 1]!; e++) {
        if (ends[i] === 0 && to[e] !== i && pr[e]! > 0 && ends[to[e]!] === 1) { ends[i] = 1; changed = true; }
      }
    }
    return ends.map((x) => 1 - x);
  };

  it('is the plain fixpoint on random plans, and on a way out longer than its passes', () => {
    let seed = 7;
    const r = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) / 2 ** 24; };
    let some = 0;
    for (let t = 0; t < 200; t++) {
      const n = 2 + Math.floor(r() * 60);
      const c = chain(Array.from({ length: n }, () => Array.from({ length: Math.floor(r() * 3) }, () => [Math.floor(r() * n), r() < 0.2 ? 0 : r()] as const)));
      const isEnd = Uint8Array.from({ length: n }, () => (r() < 0.1 ? 1 : 0));
      const got = [...endlessStates(n, isEnd, c.start, c.to, c.pr)];
      expect(got).toEqual(reference(n, isEnd, c.start, c.to, c.pr));
      if (got.includes(1) && got.includes(0)) some++;
    }
    expect(some).toBeGreaterThan(50);
    // One path through 400 states in a shuffled order, so a pass either way settles few of them, and a closed pair beside it.
    const n = 402;
    const order = Array.from({ length: 400 }, (_, i) => (i * 171) % 400);
    const rows: (readonly [number, number])[][] = Array.from({ length: n }, () => []);
    for (let q = 1; q < 400; q++) rows[order[q]!] = [[order[q - 1]!, 1]];
    rows[400] = [[401, 1]]; rows[401] = [[400, 1]];
    const c = chain(rows);
    const isEnd = new Uint8Array(n); isEnd[order[0]!] = 1;
    const got = [...endlessStates(n, isEnd, c.start, c.to, c.pr)];
    expect(got.slice(0, 400)).toEqual(new Array(400).fill(0));
    expect(got.slice(400)).toEqual([1, 1]);
  });
});
