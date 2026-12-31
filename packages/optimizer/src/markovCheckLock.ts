// The quick check (markovCheckRoute.ts) and the re-cost (markovRecostRoute.ts) of a move behind Hinekora's Lock,
// so a plan that plays one can be shared like any other (the maintainer's call, 2026-12-03; until then both
// refused such a plan, and the next player's browser dropped it for everyone).
//
// The move (markovLock.ts): pay the Lock, see what orb X would do, use X on the results the plan uses it on, and
// otherwise play the fallback Y on the item as it is. Its outcomes are X's used results at X's odds, then Y's
// outcomes weighted by how often the preview is turned down; it costs L + c_X·P(used) + P(declined)·cost(Y).
//
// Which results the plan uses is the plan's own CHOICE, as an Echoes reroll's bar is: any rule a player can follow
// on a result they can see is a legal way to play, and the check confirms that the odds and costs add up under
// it. The rule is read per outcome (`RouteTable.lockUsed`), which is also what the plan's cards list, so the cards
// and the checked numbers follow one rule. A re-cost keeps it as it was (the plan's decisions stay its own), so its
// line on the cost to finish (`lockBar`, read on the day it was solved) is not asked to agree with today's costs.
// What the check does enforce as the GAME's:
//   - the Lock is on offer on this item at this sheet's price, before this orb (the solve's own move list);
//   - Y is a move of another family than X, never a Lock or a start over: after a bad preview X would show the
//     same result again (markovLock.ts `lockFamily`), so a plan that played X again at fresh odds would be
//     cheaper than the game;
//   - a preview turned down has a Y to play.

import type { ActionDef, McAction } from './markovActions.ts';
import { lockFamily } from './markovLock.ts';
import type { StateKey } from './markovState.ts';

type LockAction = Extract<McAction, { readonly currency: 'lock' }>;

export interface LockRow {
  readonly want: LockAction;
  /** The craft's own move at this state, found as the check finds any move; `exact` false for an Echoes stand-in. */
  readonly find: (a: McAction) => { readonly def: ActionDef; readonly exact: boolean } | undefined;
  /** A found move's outcomes as the plan plays them (`realized`, its keep rule the plan's). */
  readonly realize: (def: ActionDef) => { readonly dist: ReadonlyMap<StateKey, number>; readonly cost: number; readonly bar: number };
  /** The outcomes the plan says it uses the orb on (`lockUsed`). */
  readonly used: ReadonlySet<StateKey>;
}

/**
 * The Lock move's outcomes and its average price, as the plan plays it, or why it is not the game's. `orbCost`
 * is X's price, the plan's cheapest-move bound reads it.
 */
export function lockRealized(x: LockRow): { dist: Map<StateKey, number>; cost: number; orbCost: number } | string {
  const { want, used } = x;
  const fb = want.else;
  if (fb && (fb.currency === 'lock' || fb.currency === 'restart' || lockFamily(fb) === lockFamily(want.orb))) {
    return 'the plan plays Hinekora\'s Lock with a fallback the preview does not allow';
  }
  const lock = x.find({ currency: 'lock', orb: want.orb });
  if (!lock || !lock.exact || lock.def.lock === undefined) return 'the plan plays Hinekora\'s Lock where this item cannot take it';
  const orb = lock.def;
  for (const k of used) if (!((orb.dist.get(k) ?? 0) > 0)) return 'the plan uses a Lock\'s preview the orb cannot show';
  const dist = new Map<StateKey, number>();
  let usedP = 0;
  let declined = 0;
  for (const [k, q] of orb.dist) {
    if (q <= 0) continue;
    if (used.has(k)) { dist.set(k, (dist.get(k) ?? 0) + q); usedP += q; } else declined += q;
  }
  let cost = lock.def.lock + orb.cost * usedP;
  if (declined > 0) {
    if (!fb) return 'the plan turns a Lock\'s preview down with no move to play instead';
    const y = x.find(fb);
    if (!y) return `the plan's fallback after a Lock is a move this item cannot take (${fb.currency})`;
    const r = x.realize(y.def);
    // Published plain, a Desecration never throws an offer back (markovCheckRoute.ts).
    if (!y.exact && !Number.isNaN(r.bar)) return 'the plan leaves out an Omen of Abyssal Echoes its odds rely on';
    for (const [k, q] of r.dist) if (q > 0) dist.set(k, (dist.get(k) ?? 0) + declined * q);
    cost += declined * r.cost;
  }
  return { dist, cost, orbCost: orb.cost };
}
