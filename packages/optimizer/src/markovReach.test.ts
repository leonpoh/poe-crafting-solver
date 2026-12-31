// Which states can finish at all (`canFinish`), read straight from the move store's columns since 2026-12-22, against
// the pass it replaced, kept here as the reference: the same flags, starting over allowed or not, and with states whose
// moves are not held but built again on every read.
import { describe, expect, it } from 'vitest';
import type { McAction } from './markovActions.ts';
import { canFinish } from './markovReach.ts';
import { moveStore, type MoveIn, type MoveStore } from './markovMoves.ts';

function before(moves: MoveStore, N: number, isGoalIdx: Uint8Array, withRestart: boolean): Uint8Array {
  const inS = new Uint8Array(N).fill(1);
  const reachable = new Uint8Array(N);
  for (let round = 0; round < N; round++) {
    reachable.fill(0);
    for (let i = 0; i < N; i++) if (isGoalIdx[i] === 1 && inS[i] === 1) reachable[i] = 1;
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 0; i < N; i++) {
        if (reachable[i] === 1 || inS[i] !== 1) continue;
        const f = moves.firstOf(i);
        for (let m = f, mEnd = f + moves.countOf(i); m < mEnd; m++) {
          if (!withRestart && moves.isRestart(m)) continue;
          let escapes = false;
          let touches = false;
          for (let j = 0, K = moves.len(m); j < K; j++) {
            const to = moves.to(m, j);
            if (inS[to] !== 1) { escapes = true; break; }
            if (reachable[to] === 1) touches = true;
          }
          if (!escapes && touches) { reachable[i] = 1; changed = true; break; }
        }
      }
    }
    let shrank = false;
    for (let i = 0; i < N; i++) if (inS[i] === 1 && reachable[i] !== 1) { inS[i] = 0; shrank = true; }
    if (!shrank) break;
  }
  return inS;
}

/** A random craft: each state's moves as lists of outcomes, `restart` a move that lands on state 0. */
function craft(seed: number): { n: number; goal: Uint8Array; rows: { restart: boolean; to: number[] }[][] } {
  let s = seed;
  const r = (): number => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 2 ** 24; };
  const n = 3 + Math.floor(r() * 80);
  const goal = Uint8Array.from({ length: n }, () => (r() < 0.05 ? 1 : 0));
  goal[n - 1] = 1;
  const rows = Array.from({ length: n }, (_, i) => goal[i] === 1 || r() < 0.08 ? [] : Array.from({ length: 1 + Math.floor(r() * 2) }, () =>
    r() < 0.15 ? { restart: true, to: [0] } : { restart: false, to: Array.from({ length: 1 + Math.floor(r() * 3) }, () => Math.floor(r() * n)) }));
  return { n, goal, rows };
}

/** Its move store; states from `held` on are built again each time they are asked for. */
function storeOf(rows: { restart: boolean; to: number[] }[][], held: number): MoveStore {
  const moves = moveStore();
  const add = (i: number): void => {
    const to: number[] = [], prob: number[] = [];
    const list: MoveIn[] = rows[i]!.map((m) => {
      const from = to.length;
      for (const t of m.to) { to.push(t); prob.push(1 / m.to.length); }
      return {
        action: { currency: m.restart ? 'restart' : 'chaos' } as McAction, cost: 1, selfProb: 0, selfAt: -1, offer: 1,
        rerollCost: Infinity, pool: 0, from, end: to.length, extra: 0,
      };
    });
    moves.addState(list, Int32Array.from(to), Float64Array.from(prob), i < held);
  };
  for (let i = 0; i < held; i++) { add(i); moves.hold(i, moves.firstAdded(), rows[i]!.length); }
  for (let i = held; i < rows.length; i++) moves.skip(i, rows[i]!.length);
  moves.seal(add);
  return moves;
}

describe('which states can finish', () => {
  it('the flags of the pass it replaced, every state held or not', () => {
    let mixed = 0, differ = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const { n, goal, rows } = craft(seed);
      for (const held of [n, Math.floor(n / 2)]) {
        const moves = storeOf(rows, held);
        const got = [false, true].map((withRestart) => {
          const flags = [...canFinish(moves, n, goal, withRestart)];
          expect(flags).toEqual([...before(moves, n, goal, withRestart)]);
          return flags;
        });
        // Not a trivial match: some states finish and some do not, and starting over makes a difference to some.
        if (got[0]!.includes(0) && got[0]!.filter((f) => f === 1).length > goal.filter((g) => g === 1).length) mixed++;
        if (got[0]!.join() !== got[1]!.join()) differ++;
      }
    }
    expect(mixed).toBeGreaterThan(50);
    expect(differ).toBeGreaterThan(20);
  });
});
