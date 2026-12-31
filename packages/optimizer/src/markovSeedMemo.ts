// The guessed starting plan of a seeded solve (markovFromItem.ts, `seededPolicy`), kept between solves of one build.
//
// A build solved again (`solveBuilt`: markovSplit.ts prices starting over afresh on every pass, and each kept piece
// and the unlocked part are solved again from their builds) worked the same guess out each time: a walk of every
// move backwards from the goals, then the seed plan read move by move, ~15 s of a 4-mod Boots' step 2 able to start
// over (2026-12-10). The guess reads the build (its moves and states, which a solve never writes), the seed plan, and
// two per-state flags of the solve: which states are goals and which can finish. A pass changes only the prices of
// the unopened states, which can turn an unopened state into a goal or out of one and so move those flags; so the
// guess is kept with the flags it was made from, and given again only to a solve with the same seed and the same
// flags, byte for byte. Then it is the same guess, as a copy: the solve writes its plan into it.

/** The last guess one build made, and what it was made from. */
export class SeedMemo<S> {
  private last: { readonly seed: S; readonly goal: Uint8Array; readonly reach: Uint8Array; readonly pol: Int32Array } | undefined;

  /** The guess for `seed` with these flags: a copy of the kept one where it was made from the same, else `make()`'s. */
  guess(seed: S, goal: Uint8Array, reach: Uint8Array, make: () => Int32Array): Int32Array {
    const l = this.last;
    if (l && l.seed === seed && sameBytes(l.goal, goal) && sameBytes(l.reach, reach)) return l.pol.slice();
    const pol = make();
    this.last = { seed, goal: goal.slice(), reach: reach.slice(), pol: pol.slice() };
    return pol;
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
