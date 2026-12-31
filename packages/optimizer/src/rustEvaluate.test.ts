// A plan costed whole in Rust (packages/optimizer-rs/src/evaluate.rs), on plans whose cost is plain to see. Whole crafts
// are compared with the same costing a step at a time in src/lib/rustSolve.test.ts.
import { describe, expect, it } from 'vitest';
import type { McAction } from './markovActions.ts';
import { moveStore, type MoveIn } from './markovMoves.ts';
import { RustSolve } from './rustSolve.ts';

/** A plan of one move per state (`to`, -1: none), each costing 1; the states in `ends` are finished. */
function walkOf(to: readonly number[], ends: readonly number[]): { rs: RustSolve; pol: Int32Array; V: Float64Array } {
  const n = to.length;
  const moves = moveStore(true);
  const pol = new Int32Array(n).fill(-1);
  to.forEach((t, i) => {
    const list: MoveIn[] = t < 0 ? [] : [{ action: { currency: 'annul' } as unknown as McAction, cost: 1, selfProb: 0, selfAt: -1, offer: 1,
      rerollCost: Infinity, pool: 0, from: 0, end: 1, extra: 0 }];
    moves.addState(list, Int32Array.from(t < 0 ? [] : [t]), new Float64Array(list.length).fill(1), true);
    moves.hold(i, moves.firstAdded(), list.length);
    if (t >= 0) pol[i] = 0;
  });
  moves.seal(() => { throw new Error('every state is held'); });
  const goal = new Uint8Array(n);
  for (const i of ends) goal[i] = 1;
  const flags = new Uint8Array(n).fill(1);
  return { rs: RustSolve.open(moves, n, goal, flags, flags, new Float64Array(n))!, pol, V: new Float64Array(n).fill(77) };
}

describe('a plan costed whole in Rust', () => {
  it('a way round longer than its passes, and items it never ends from', () => {
    // 200 states in shuffled places, each leading to the next, the last finished; then two that only lead to each other,
    // and one that leads to them.
    const order = Array.from({ length: 200 }, (_, i) => (i * 73) % 200);
    const to = new Array<number>(203).fill(-1);
    for (let k = 0; k < 199; k++) to[order[k]!] = order[k + 1]!;
    to[200] = 201; to[201] = 200; to[202] = 200;
    const { rs, pol, V } = walkOf(to, [order[199]!]);
    expect(rs.evaluate(V, pol, order[0]!)).toBe(true);
    rs.free();
    expect(order.map((i) => V[i])).toEqual(order.map((_, k) => 199 - k));
    expect(Array.from(V.subarray(200))).toEqual([Infinity, Infinity, Infinity]);
  });

  it('a plan with no finite value: false, the values left as they were', () => {
    const { rs, pol, V } = walkOf([1, 0, -1], [2]);
    expect(rs.evaluate(V, pol, 0)).toBe(false);
    rs.free();
    expect(Array.from(V)).toEqual([77, 77, 77]);
  });
});
