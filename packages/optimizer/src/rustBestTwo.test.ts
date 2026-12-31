// Every state's best move and its runner-up of another kind, read by the Rust in one pass (rustSolve.ts `bestTwo`):
// against the plain reading of the same moves. Whole crafts are compared in src/lib/rustSolve.test.ts, but no craft there
// has two moves of one kind at one item, so the kinds are checked here.
import { describe, expect, it } from 'vitest';
import type { McAction } from './markovActions.ts';
import { moveStore, type MoveIn } from './markovMoves.ts';
import { RustSolve } from './rustSolve.ts';

describe('the best move and its runner-up in Rust', () => {
  it('skips a runner-up of the best move\'s own kind, one worth Infinity, and keeps the first of two equal', () => {
    let s = 11;
    const r = (): number => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 2 ** 24; };
    const n = 300, actions = 6;
    // Actions 0 and 1 are one kind, 2 and 3 another, 4 and 5 their own.
    const kinds = Int32Array.from([0, 0, 1, 1, 2, 3]);
    const moves = moveStore(true);
    const rows: { action: number; cost: number; to: number }[][] = [];
    for (let i = 0; i < n; i++) {
      // The first state plays all six, so each action's number is its own.
      const row = Array.from({ length: i === 0 ? actions : Math.floor(r() * 5) }, (_, a) => ({ action: i === 0 ? a : Math.floor(r() * actions), cost: 1 + Math.floor(r() * 4), to: Math.floor(r() * n) }));
      rows.push(row);
      const list: MoveIn[] = row.map((m, j) => ({
        action: { currency: 'annul', side: String(m.action) } as unknown as McAction, cost: m.cost, selfProb: 0, selfAt: -1, offer: 1,
        rerollCost: Infinity, pool: 0, from: j, end: j + 1, extra: 0,
      }));
      moves.addState(list, Int32Array.from(row, (m) => m.to), new Float64Array(row.length).fill(1), true);
      moves.hold(i, moves.firstAdded(), row.length);
    }
    moves.seal(() => { throw new Error('every state is held'); });
    const V = Float64Array.from({ length: n }, () => (r() < 0.15 ? Infinity : Math.floor(r() * 4)));
    const flags = new Uint8Array(n).fill(1);
    const rs = RustSolve.open(moves, n, new Uint8Array(n), flags, flags, new Float64Array(n))!;
    const got = rs.bestTwo(V, kinds);
    rs.free();
    let ownKind = 0;
    for (let i = 0; i < n; i++) {
      const value = rows[i]!.map((m) => m.cost + V[m.to]!);
      const first = (keep: (j: number) => boolean): number => value.reduce((b, v, j) => (v < Infinity && keep(j) && (b < 0 || v < value[b]!) ? j : b), -1);
      const best = first(() => true);
      const kind = (j: number): number => kinds[rows[i]![j]!.action]!;
      const next = best < 0 ? -1 : first((j) => kind(j) !== kind(best));
      if (best >= 0 && first((j) => j !== best) !== next) ownKind++;
      const f = moves.firstOf(i);
      expect([got.best[i], got.next[i], got.nextVal[i]]).toEqual([best < 0 ? -1 : f + best, next < 0 ? -1 : f + next, next < 0 ? Infinity : value[next]]);
    }
    expect(ownKind).toBeGreaterThan(20);
  });
});
