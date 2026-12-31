// The Fracturing Orb in the true cost: WHEN the MDP carries it.
//
// The orb locks one modifier of a Rare holding at least four, picked at random, and an item holding a
// fractured modifier cannot take it (poe2db, read 2026-11-18: "Fracture a random modifier on a rare item
// with at least 4 modifiers, locking it in place" and "Cannot be used on Fractured items"). Each mod
// having the same chance is an ASSUMPTION — poe2db says only "random" — and the app says so.
//
// The move itself is in markovActions.ts (`fractureOutcomes`), and the lock is the state's `frac` axis
// (markovState.ts). Carrying that axis multiplies the lattice — every Rare state again with each of its
// mods locked — so it is carried only where it could change the answer:
//
//   A solve that plays the orb in state X pays at least the orb there, so V*(X) ≥ price. And V*(X) ≤
//   V(X), the value without the orb. So if no state the orb could be played in is worth more than the
//   orb WITHOUT it, the orb is played nowhere, and the orb-free solve is already the answer.
//
// That is the gate: solve without the orb (every craft did, and keeps exactly that solve and answer),
// read the dearest finish from any item the orb could be played on (`fractureCeiling`), and solve again
// with it only when that beats the orb's price. At 5,646 ex (the shipped sheet, 2026-11-18) that is a
// craft whose finishing costs run past it — the high end.

import { TABLET_CATEGORY, type ItemState } from '../../engine/src/types.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { pricesForBase, stepAvailable, stepCost } from './cost.ts';
import type { MarkovOptions, MarkovResult } from './markovFromItem.ts';
import { withGatedMoves } from './markovGate.ts';

/** The price sheet's key for the orb. */
export const FRACTURING_KEY = 'fracturing';

/**
 * What the orb costs on this craft, or `undefined` where it is not a move: unpriced or excluded (an
 * unpriced orb is UNAVAILABLE, never free), a start already holding a fractured mod (the orb cannot be
 * used on it), or a Precursor Tablet (whether the orb works on one is untraced; a tablet is run with four
 * modifiers, so a lock would be spent on a consumable anyway).
 */
export function fractureOffered(rawPrices: Prices, start: ItemState, policy?: CurrencyPolicy): number | undefined {
  if (start.base.category === TABLET_CATEGORY) return undefined;
  if ([...start.prefixes, ...start.suffixes].some((p) => p.fractured)) return undefined;
  const prices = pricesForBase(rawPrices, start.base, start.level);
  const step = { currency: FRACTURING_KEY } as const;
  return stepAvailable(prices, policy, step) ? stepCost(prices, step) : undefined;
}

/**
 * Run `solve` without the orb, and again with it when the orb could pay — `withGatedMoves`
 * (markovGate.ts) with the orb as its one move. `markovFromItem` gates the orb and the Omen of Whittling
 * together through `withGatedMoves` itself.
 */
export function withFractureOrb(
  solve: (fracture: boolean, opts: MarkovOptions) => MarkovResult,
  orb: number | undefined,
  opts: MarkovOptions,
): MarkovResult {
  return withGatedMoves((on, o) => solve(on[0] === true, o), [{ price: orb, ceiling: (r) => r.fractureCeiling, name: 'the Fracturing Orb', coldFirst: true }], opts);
}
