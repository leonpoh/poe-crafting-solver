// The states a fixed policy never ends from.
//
// Under a fixed policy each state's cost and its chance of starting over solve a linear system (the closed form in
// markovFromItem.ts, `evaluateClosedForm`). A set of states whose moves only ever lead to one another, never to an
// end (the goal, a restart, a dead end), makes that system singular. Rounding then hands the solver a pivot of
// about 1e-16 instead of 0, and it answers with garbage: on a white Shrine Sceptre's step 2 able to start over,
// seeded from its plan without bones, 12,035 states came back negative and the plan priced the craft at
// −4.7×10^18 ex (2026-12-03). Such a state's true cost is Infinity, so it is found first and kept out of the system.

/**
 * Which non-end states can never reach an end under the policy: `endless[i] === 1`. `isEnd[i]` marks the ends;
 * state i's outcomes are `to[e]` with chance `pr[e]` for e in [start[i], start[i + 1]). An outcome back to i itself,
 * or with no chance, is no way out. O(states + outcomes).
 */
export function endlessStates(
  n: number, isEnd: Uint8Array, start: Int32Array, to: Int32Array, pr: Float64Array,
): Uint8Array {
  const ends = isEnd.slice(0, n);
  // Most states reach an end in a move or two, so first the states not known to are looked at again and again, each
  // pass the other way round, until none is left or a pass finds nothing: on a white Sceptre's step 2 able to start
  // over at most 8 passes over fewer states each time, a quarter of the time the lists below take (2026-12-22).
  let left = new Int32Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) if (ends[i] !== 1) left[count++] = i;
  for (let pass = 0; count > 0 && pass < MAX_PASSES; pass++) {
    const before = count;
    count = 0;
    const next = new Int32Array(before);
    for (let q = before - 1; q >= 0; q--) {
      const i = left[q]!;
      let out = false;
      for (let e = start[i]!, end = start[i + 1]!; e < end && !out; e++) out = ends[to[e]!] === 1 && pr[e]! > 0 && to[e] !== i;
      if (out) ends[i] = 1;
      else next[count++] = i;
    }
    left = next;
    if (count === before) return endlessOf(n, ends);
  }
  if (count === 0) return new Uint8Array(n);
  // A long way round is left: back from the ends in one go, however long it is.
  const leads = (i: number, e: number): boolean => pr[e]! > 0 && to[e] !== i;
  // Who leads into each state, as a compressed list.
  const into = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    if (isEnd[i] === 1) continue;
    for (let e = start[i]!; e < start[i + 1]!; e++) if (leads(i, e)) into[to[e]! + 1]!++;
  }
  for (let i = 0; i < n; i++) into[i + 1] = into[i + 1]! + into[i]!;
  const from = new Int32Array(into[n]!);
  const fill = into.slice(0, n);
  for (let i = 0; i < n; i++) {
    if (isEnd[i] === 1) continue;
    for (let e = start[i]!; e < start[i + 1]!; e++) if (leads(i, e)) from[fill[to[e]!]!++] = i;
  }
  // Back from the ends: every state that can reach one.
  const stack: number[] = [];
  for (let i = 0; i < n; i++) if (ends[i] === 1) stack.push(i);
  while (stack.length > 0) {
    const t = stack.pop()!;
    for (let e = into[t]!; e < into[t + 1]!; e++) { const i = from[e]!; if (ends[i] === 0) { ends[i] = 1; stack.push(i); } }
  }
  return endlessOf(n, ends);
}

/** Passes over the states not yet known to end before `endlessStates` lists who leads into whom instead. */
const MAX_PASSES = 32;

/** The states not marked. */
const endlessOf = (n: number, ends: Uint8Array): Uint8Array => {
  const endless = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (ends[i] !== 1) endless[i] = 1;
  return endless;
};
