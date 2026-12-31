// Which states of a solve can finish at all (`Prob1`): markovFromItem.ts says why it is asked before any value is.

import type { MoveStore } from './markovMoves.ts';
import { HEAD_MASK, HEAD_SHIFT, I_LEN, I_RESTART, I_STRIDE, MOVE_MASK, MOVE_SHIFT, OUT_MASK, OUT_SHIFT, R_HEAD, R_STRIDE, R_TO } from './markovMoves.ts';

/**
 * The states (1) from which some plan ends on a goal almost surely: the largest set S whose every state can reach a
 * goal by moves that never leave S. Without `withRestart`, starting over is no move.
 *
 * S and what reaches the goal inside it are fixpoints of flags, so the order states are looked at in changes nothing.
 * The rows are read straight from the store's columns: this looks at every move of a big craft several times over.
 */
export function canFinish(moves: MoveStore, n: number, goal: Uint8Array, withRestart: boolean): Uint8Array {
  const inS = new Uint8Array(n).fill(1);
  const reachable = new Uint8Array(n);
  const firsts = moves.firsts();
  const counts = moves.counts();
  /** Whether state i has a move whose every outcome stays inside S, at least one of them already reaching the goal. */
  const steps = (i: number): boolean => {
    const count = counts[i]!;
    if (count === 0) return false;
    // −1: not held, built again by `firstOf`. The columns are read after it, which may replace them.
    const f = firsts[i]! < 0 ? moves.firstOf(i) : firsts[i]!;
    // A state's rows never straddle two chunks.
    const R = moves.rows[f >>> MOVE_SHIFT]!;
    for (let m = 0, r = (f & MOVE_MASK) * R_STRIDE; m < count; m++, r += R_STRIDE) {
      const h = R[r + R_HEAD]!, I = moves.mi[h >>> HEAD_SHIFT]!, b = (h & HEAD_MASK) * I_STRIDE;
      if (!withRestart && I[b + I_RESTART] === 1) continue;
      const at = R[r + R_TO]!, T = moves.out[at >>> OUT_SHIFT]!;
      const from = at & OUT_MASK;
      let escapes = false;
      let touches = false;
      for (let j = from, end = from + I[b + I_LEN]!; j < end; j++) {
        const to = T[j]!;
        if (inS[to] !== 1) { escapes = true; break; }
        if (reachable[to] === 1) touches = true;
      }
      if (!escapes && touches) return true;
    }
    return false;
  };
  for (let shrank = true; shrank;) {
    for (let i = 0; i < n; i++) reachable[i] = goal[i] === 1 && inS[i] === 1 ? 1 : 0;
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 0; i < n; i++) {
        if (reachable[i] !== 1 && inS[i] === 1 && steps(i)) { reachable[i] = 1; changed = true; }
      }
    }
    shrank = false;
    for (let i = 0; i < n; i++) if (inS[i] === 1 && reachable[i] !== 1) { inS[i] = 0; shrank = true; }
  }
  return inS;
}
