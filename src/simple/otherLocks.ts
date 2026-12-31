// FRACTURE FIRST WITH EVERY MOD IT COULD LOCK.
//
// Fracture first (fractureFirst.ts) locks one mod. Until 2026-12-27 the page tried only the rarest (the dearest to
// roll alone), since comparing them all took far too long when it was built (2026-11-20). Rarity is only one of the
// things that decide it: a lock is paid for about four times over, and what is left to craft around it matters as
// much. (Measured 2026-12-27: boots wanting T1 Movement Speed, Life and three resistances lock Chaos Resistance for
// 127 div; the rarest, Life, came to 299, and the plan without a fracture to 168.)
//
// So the rarest is still tried first and its plan shown as soon as before, and the others are priced in the second
// round, beside the splits' step 2 able to start over (restartStep.ts). A lock's plan replaces the one before it only
// where every step is back and it is cheaper, and only one is ever kept: a big craft's tables are hundreds of MB.
//
// A lock is stopped as soon as the steps it has finished cost as much as a plan already found: what is still to
// come costs at least nothing, so it could not win (exact, as planSkip.ts).

import type { SolveResult } from '../lib/solve.ts';
import type { StageJob } from './restartStep.ts';

/** The order name of a further lock's plan while it is worked out, beside the page's own `fracture`. */
export type LockOrder = `lock:${number}`;
export const isLockOrder = (order: string): order is LockOrder => order.startsWith('lock:');

/** What a lock's plan has spent for certain: its finished steps, none of them a ceiling. */
export function lockSpent<S>(order: string, jobs: readonly StageJob<S>[], results: readonly (SolveResult | undefined)[], finals: readonly boolean[]): number {
  let spent = 0;
  jobs.forEach((j, k) => {
    const m = results[k]?.markov;
    if (j.order !== order || j.alt || !finals[k] || !m || m.bound === 'upper' || !m.feasible || !(m.expectedCost >= 0) || !Number.isFinite(m.expectedCost)) return;
    spent += m.expectedCost;
  });
  return spent;
}

/** Whether a lock's plan can no longer be the cheapest: it has spent what the best plan so far costs in all. */
export const lockLost = (spent: number, best: number): boolean => spent > 0 && spent >= best;

/**
 * The second round's steps in the parts they are solved in, one part after the other: every lock's steps but its last
 * (seconds, and they rule locks out), the splits' start-overs (as before 2026-12-27, and a cheaper plan rules out more
 * locks), then each lock's last step. Handed over at once, the big solves took turns (parallel.ts: one heavy solve at a
 * time) and a lock's came before the start-overs the player was already waiting for.
 */
export function roundParts<S>(keys: readonly number[], jobs: readonly StageJob<S>[]): number[][] {
  const lastOf = (order: string): number => Math.max(...keys.filter((k) => jobs[k]!.order === order && !jobs[k]!.alt).map((k) => jobs[k]!.i));
  const part = (k: number): number => (jobs[k]!.alt ? 1 : jobs[k]!.i < lastOf(jobs[k]!.order) ? 0 : 2);
  return [0, 1, 2].map((p) => keys.filter((k) => part(k) === p)).filter((ks) => ks.length > 0);
}
