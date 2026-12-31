// The Omen of Whittling's skip check: a proof, read off a solve WITHOUT the omen, that the omen pays nowhere.
//
// The omen's axis (markovWhittle.ts) tracks the level band of every junk mod, which multiplies the lattice: a held
// pair of 4-mod Boots able to start over went from 14,002 states and 3 s to 324,899 states and 95 s, for a cost the
// same to 1e-13 (2026-12-20). The gate (markovGate.ts) weighed the omen wherever some finish cost more than its
// price, which is nearly every craft it is priced on.
//
// The check. Let V be the solve's values without the omen: the cost of a plan the player can follow, so V ≥ V*.
// Take any state X a Whittled Chaos could be played on. Whatever levels the item's mods sit at, the omen makes the
// orb take ONE of the mods a plain Chaos could take, and then add as a Chaos of that strength adds. So its value
// there is at least
//
//     price + min over the mods m it could take of  Σ p(add) · V(X − m + add)
//
// (the luckiest case). Where that is no lower than V(X) at every state, V already satisfies the optimality
// equations with the omen among the moves: no single Whittled Chaos improves on it anywhere, so by the policy
// improvement theorem no plan that plays the omen beats V, and the solve without it is the answer — exact, not near.
// The levels the omen reads never enter V (a plan without the omen never reads them), so the lattice without its
// axis holds every state the check needs: each Whittled Chaos lands where some plain Chaos lands.
//
// A state the solve did not open (an envelope's fringe, priced from outside) reads as 0, the lowest a value can be:
// the check can only fail there, never pass wrongly. A state with no finite value fails it as soon as some luckiest
// case is finite. The margin is the gate's own (`SAME_COST`): a plan with the omen cheaper by rounding is not kept.

import type { WhittleLuck } from './markovActions.ts';
import type { McState, StateKey } from './markovState.ts';
import { decodeState } from './markovState.ts';

/** Whether a solve reads the check where its options do not say (`whittleCheck`): `setWhittleCheck`, else
 *  `WHITTLE_CHECK=0|1` (Node, for A/B and the speed bench), else on. */
export function whittleCheckOn(): boolean {
  const g = globalThis as { __poeWhittleCheck?: boolean | undefined; process?: { env?: Record<string, string | undefined> } };
  if (g.__poeWhittleCheck !== undefined) return g.__poeWhittleCheck;
  return g.process?.env?.WHITTLE_CHECK !== '0';
}
/** On, off, or (undefined) the default again: a test that needs the omen's moves built turns it off. */
export function setWhittleCheck(on: boolean | undefined): void {
  (globalThis as { __poeWhittleCheck?: boolean | undefined }).__poeWhittleCheck = on;
}

/** How much cheaper the luckiest Whittled Chaos must come out to count: rounding, not a move (markovGate.ts). */
const SAME_COST = 1e-9;

/**
 * Whether a Whittled Chaos Orb, in its luckiest case, comes out cheaper than `V` at some state (see the header).
 * `isGoal` and `isFringe` flag a solve's finished and unopened states by index.
 */
export function whittleBeats(
  n: number, V: Float64Array, keys: readonly StateKey[], idx: ReadonlyMap<StateKey, number>,
  isGoal: Uint8Array, isFringe: Uint8Array, luckiest: (s: McState) => readonly WhittleLuck[],
): boolean {
  const valueAt = (k: StateKey): number => {
    const j = idx.get(k);
    if (j === undefined || isFringe[j] === 1) return 0;
    const v = V[j]!;
    return Number.isNaN(v) ? 0 : v;
  };
  for (let i = 0; i < n; i++) {
    if (isGoal[i] === 1 || isFringe[i] === 1) continue;
    const v = V[i]!;
    const bar = Number.isFinite(v) ? v - SAME_COST * Math.abs(v) : Infinity;
    const st = decodeState(keys[i]!);
    if (st.rarity !== 'rare') continue;
    for (const { cost, outs } of luckiest(st)) {
      if (cost >= bar) continue;
      for (const d of outs) {
        let q = cost;
        for (const [k, p] of d) { q += p * valueAt(k); if (q >= bar) break; }
        if (q < bar) return true;
      }
    }
  }
  return false;
}
