// Which states can still finish, kept between solves of one build (markovReach.ts, `canFinish`).
//
// A build solved again (`solveBuilt`: markovSplit.ts prices starting over afresh on every pass, and each kept piece
// and the unlocked part are solved again from their builds) worked out the same two "can finish" flags each time:
// a fixpoint over every move of every state, ~1.7 s of a white Sceptre's step 2 able to start over across its 130 solves
// (2026-12-28). The flags read the build (its moves, which a solve never writes), whether the craft can start over
// (fixed per build) and one per-state flag of the solve: which states are goals. A pass changes only the prices of
// the unopened states, which can turn an unopened state into a goal or out of one; so the flags are kept with the
// goals they were made from, and given again only to a solve with the same goals, byte for byte. The fixpoint's
// answer is a function of those inputs alone, so it is the same answer.
//
// The arrays are handed out as they are, not copied: every solve only reads them (RustSolve copies them in).

/** The two flags `canFinish` gives: without starting over, and with it (the same array where the craft cannot). */
export interface Reach { readonly pushForward: Uint8Array; readonly withRestart: Uint8Array }

/** The last flags one build worked out, and the goals they were made from. */
export class ReachMemo {
  private last: { readonly goal: Uint8Array; readonly reach: Reach } | undefined;

  /** The flags for these goals: the kept ones where they were made from the same goals, else `make()`'s. */
  get(goal: Uint8Array, make: () => Reach): Reach {
    const l = this.last;
    if (l && sameBytes(l.goal, goal)) return l.reach;
    const reach = make();
    this.last = { goal: goal.slice(), reach };
    return reach;
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
