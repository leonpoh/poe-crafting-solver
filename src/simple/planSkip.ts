// STOPPING A PLAN THAT CAN NO LONGER WIN.
//
// The page solves every plan shape side by side and shows the cheapest. On a white 7-mod Quarterstaff with Serle's
// Triumph (2026-12-05) suffixes first's step 1 alone came to 20,289 div, while Serle's Triumph socketed last
// finished the whole craft for about a quarter of that: suffixes first's step 2 then ran for half an hour to price
// a plan that could not be shown as the cheapest. A plan's steps each cost at least nothing, so once the steps it
// has finished already cost as much as another plan's whole total, nothing still to come can make it the cheaper
// one, and the page stops solving it (no price moves: the plan shown is the one it would have shown).
//
// What counts, on each side:
//  - a plan's spent part is its finished steps but its last: the last step is the one carry.ts re-prices from the
//    endings of the step before and the second round may replace (restartStep.ts), so only the earlier ones are
//    fixed. A step's answer counts only where it is no ceiling ('upper'): a ceiling can be above its true cost.
//  - the plan it is beaten by has every step back and no floor ('lower') in its total: a floor is no price.

import { isRuneLast } from './runeLast.ts';
import type { SolveResult } from '../lib/solve.ts';
import type { StageJob } from './restartStep.ts';

/** A finished plan's total as the page counts it (SimpleApp `planTotal`): with `floor` where it is no price. */
export type TotalOf = (order: string, stages: readonly { readonly result: SolveResult }[]) => { cost: number; floor: boolean };

/**
 * What `order` has spent so far for certain: its finished steps but the last, each no ceiling. Of a rune socketed last only its
 * first: the middle one is carried from where that leaves the item, which can already hold a mod it wants (2026-12-30).
 */
export function spentSoFar<S>(order: string, jobs: readonly StageJob<S>[], results: readonly (SolveResult | undefined)[], finals: readonly boolean[]): number {
  const mine = jobs.map((j, k) => ({ j, k })).filter(({ j }) => j.order === order && !j.alt);
  let spent = 0;
  for (const { k } of mine.slice(0, isRuneLast(order) ? 1 : -1)) {
    const m = results[k]?.markov;
    if (!finals[k] || !m || m.bound === 'upper' || !m.feasible || !Number.isFinite(m.expectedCost) || m.expectedCost < 0) continue;
    // A step that may finish with a Flux can have it counted off again when the next is carried from it (carry.ts `carriedValues`).
    spent += Math.max(0, m.expectedCost - (m.flux?.price ?? 0));
  }
  return spent;
}

/** The cheapest plan of another order with every step back, as a price (no floor); Infinity while none is. */
export function bestBesides<S>(
  order: string, orders: readonly string[], jobs: readonly StageJob<S>[], results: readonly (SolveResult | undefined)[],
  finals: readonly boolean[], totalOf: TotalOf,
): number {
  let best = Infinity;
  for (const o of orders) {
    if (o === order) continue;
    const mine = jobs.map((j, k) => ({ j, k })).filter(({ j }) => j.order === o && !j.alt);
    if (mine.length === 0 || !mine.every(({ k }) => finals[k] && results[k])) continue;
    const t = totalOf(o, mine.map(({ k }) => ({ result: results[k]! })));
    if (!t.floor && Number.isFinite(t.cost) && t.cost < best) best = t.cost;
  }
  return best;
}

/** Whether `order` can no longer be the cheapest plan: what it has spent already is another finished plan's total or more. */
export function beaten<S>(
  order: string, orders: readonly string[], jobs: readonly StageJob<S>[], results: readonly (SolveResult | undefined)[],
  finals: readonly boolean[], totalOf: TotalOf,
): boolean {
  const spent = spentSoFar(order, jobs, results, finals);
  return spent > 0 && spent >= bestBesides(order, orders, jobs, results, finals, totalOf);
}
