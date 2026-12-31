// Hinekora's Lock in the true cost: what it is, when the solve weighs it, and what playing it is worth.
//
// THE ITEM (poe2db, read 2026-12-03): "Allows an item to foresee the result of the next Currency item used on
// it. Modifying the item in any way removes the ability to foresee." The player puts the Lock on the item, then
// sees what an orb would do before using it (the wiki's reading): the orb is spent only if they use it.
//
// THE MOVE, "Lock, then orb X" (no new item state): pay the Lock, see X's result. Use X when that result is worth
// it; otherwise leave X in the stash and play the best OTHER move from the same item. Its value at state s is
//
//     Q(s) = L + Σ_k p_k · min(c + V(k), W)
//
// with L the Lock, c the orb, k X's outcomes (one may be s itself: an outcome the state does not tell apart from
// the item before it, which still ends the preview) and W the best move at s that is not X (`lockFamily`), not another
// Lock and not a start over.
//
// WHAT IT ASSUMES, and why each one can only make the plan dearer than the game, never cheaper:
//  - After a bad preview the item keeps foreseeing, and X would show the same result again, so X is not played
//    next; nor is a second Lock (whether one can go on a foreseeing item is untraced). The fallback is another
//    move, played as if blind: its own preview is free to look at too, which only helps the player.
//  - Each currency (and each strength) shows ITS OWN result (the wiki's reading, catalogue gap #10), so the
//    fallback's odds are its usual odds. A strength of the same orb, or the same orb with an omen, counts as X
//    (`lockFamily`): whether those previews are separate rolls is untraced.
//  - Only the moves `lockFamily` names take a Lock. A Desecration does not: the Lock does not preview the Well
//    of Souls reveal, which is the gamble.
//
// WHEN IT IS WEIGHED: a third gated move (markovGate.ts). Q(s) ≥ L everywhere, so the Lock can only win where an
// item is worth more than a Lock without it; the gate reads that ceiling off the solve without it and solves
// again only then. At ~2,000 divines a Lock (a player's quote, 2026-12-03) that is the very top of the market,
// and every other craft keeps exactly the solve and the answer it had. Within that second solve a Lock is
// offered only on an item whose value without it beats the Lock (`lockWorth`), which is exact for the same
// reason.

import { TABLET_CATEGORY, type ItemState } from '../../engine/src/types.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { pricesForBase } from './cost.ts';
import type { McAction } from './markovActions.ts';
import type { McState, StateKey } from './markovState.ts';
import { encodeState, withFrac } from './markovState.ts';

/** The price sheet's key for Hinekora's Lock (poe.ninja's `hinekoras-lock`, tools/refresh/prices.mjs). */
export const LOCK_KEY = 'hinekora_lock';

/** A move a Lock can be played before. */
export type LockableAction = Extract<McAction, { readonly currency: 'exalt' | 'chaos' | 'annul' | 'fracture' | 'perfect-essence' }>;

/**
 * Which orb a move spends, as the preview tells them apart: the moves of one family are never each other's
 * fallback after a bad preview (see the header). Undefined for a move no Lock is played before.
 */
export function lockFamily(a: McAction): string | undefined {
  switch (a.currency) {
    case 'exalt': return `exalt:${a.strength}`;
    case 'chaos': return `chaos:${a.strength ?? 'base'}`;
    case 'annul': return 'annul';
    case 'fracture': return 'fracture';
    case 'perfect-essence': return `essence:${a.target}`;
    case 'lock': return lockFamily(a.orb);
    default: return undefined;
  }
}

/** Whether a Lock can be played before this move. */
export const isLockable = (a: McAction): a is LockableAction => a.currency !== 'lock' && lockFamily(a) !== undefined;

/**
 * What a Lock costs on this craft, or `undefined` where it is not a move: unpriced (UNAVAILABLE, never free),
 * excluded by the player, or a Precursor Tablet (a consumable run with four modifiers).
 */
export function lockOffered(rawPrices: Prices, start: ItemState, policy?: CurrencyPolicy): number | undefined {
  if (start.base.category === TABLET_CATEGORY) return undefined;
  if (policy?.excluded.has(LOCK_KEY)) return undefined;
  const price = pricesForBase(rawPrices, start.base, start.level).currency[LOCK_KEY];
  return price !== undefined && price > 0 ? price : undefined;
}

/**
 * A state's value WITHOUT the Lock, read off the gate's first solve at the state's plain spelling (no lock axis,
 * no junk levels), when known. Where it is at most the Lock's price, no Lock can pay there.
 */
export function lockWorth(values: { readonly keys: readonly StateKey[]; readonly V: Float64Array } | undefined):
  ((s: McState) => number | undefined) | undefined {
  if (!values) return undefined;
  const at = new Map<string, number>();
  for (let i = 0; i < values.keys.length; i++) at.set(values.keys[i]!, values.V[i]!);
  return (s) => {
    const v = at.get(withFrac(encodeState(s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity, s.extra ?? 0), s.frac));
    return v !== undefined && Number.isFinite(v) ? v : undefined;
  };
}

/**
 * The Lock's value, given its orb's outcomes against V: `lock` + Σ p·min(orb + V(k), fallback), the orb's
 * self-share (an outcome the state does not tell from the item before it, `selfValue`) among them. Infinity
 * where nothing finishes.
 */
export function lockValueOf(
  lock: number, orb: number, selfProb: number, selfValue: number, fallback: number,
  len: number, prob: (j: number) => number, value: (j: number) => number,
): number {
  let s = lock;
  if (selfProb > 0) { const use = orb + selfValue; s += selfProb * (use <= fallback ? use : fallback); }
  for (let j = 0; j < len; j++) {
    const use = orb + value(j);
    s += prob(j) * (use <= fallback ? use : fallback);
  }
  return s;
}

/** Whether the plan uses the orb on outcome k (worth `v` to finish from) after seeing it. Ties use it. */
export const lockUses = (orb: number, v: number, fallback: number): boolean => orb + v <= fallback;
