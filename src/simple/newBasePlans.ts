// THE WHITE BASE'S OWN PLANS, WEIGHED BESIDE A PASTED ITEM'S.
//
// A pasted item's plan starts over on new white bases where that is cheaper (solve.ts `orFresh`). Every one of them is
// raised to the quality wanted first, and until 2026-12-30 that was only added to a finished plan's cost, without the solver
// knowing (newBase.ts `perBasePrice`). So where bases are cheap and catalysts dear, the pasted item's one plan went through
// twice the bases of the two-part plans a white base gets, and a pasted ring read 2.1 div where the same craft from a
// white base read 1.2 (2026-12-29).
//
// Where that can have happened (`mayBeDearer`), the page also works out the plans it gives a white base, and weighs them
// with everything counted: their first base, every base's quality, and the runes the item had. One that wins is shown as a
// craft from a white base, with the note that the item is set aside; one that loses is let go.

import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import type { Order } from './orders.ts';
import { isLockOrder } from './otherLocks.ts';

/** The order name of a white base's plan while it is worked out for a pasted item, beside the item's own of that order. */
export type AsideOrder = `aside:${Order}`;
export const asideOf = (order: Order): AsideOrder => `aside:${order}`;
export const isAside = (order: string): order is AsideOrder => order.startsWith('aside:');
/** The way of splitting the craft an order's name stands for: a further lock's is fracture first. */
export const shapeOf = (order: string): Order => (isLockOrder(order) ? 'fracture' : (order.replace(/^aside:/, '') as Order));

/** How much cheaper, as a share of the plan's cost, a white base's plan must be able to be before the time to work it out is spent. */
const WORTH = 0.01;

/**
 * Whether a white base's plan could cost less than `total`, the pasted item's cheapest with everything counted. `m`: the
 * item's plan made all at once; its table holds what the same craft costs from a new base, which no plan from one beats.
 * `once`: what a white base's plan pays at the very least besides (its first base, one base's quality, its runes). A plan
 * that never starts over on a new base has no thrown-away quality to save.
 */
export function mayBeDearer(total: number, m: { readonly freshFallback?: true; readonly routes?: Pick<RouteTable, 'value' | 'restartIdx'> | undefined } | undefined, once: number): boolean {
  const white = m?.freshFallback ? m.routes?.value[m.routes.restartIdx] : undefined;
  return white !== undefined && Number.isFinite(total) && total - (white + once) > WORTH * total;
}

/**
 * The step 2, by index, that its plan's step 1 (job `k`) leaves nothing to start from: that step 1 sets the pasted item aside
 * at once (`tossed`), while step 2 was asked from an item holding what is locked on the pasted one. A ring with Strength
 * fractured on it, set aside for a new white ring, had part 2 drawn and priced with that Strength on the new ring (2026-12-30).
 */
export function heldPartTwo<S extends { readonly aside?: boolean }>(jobs: readonly { readonly order: string; readonly i: number; readonly alt?: true; readonly spec: S }[], k: number, tossed: boolean): number | undefined {
  const job = jobs[k]!;
  if (!tossed || job.i !== 0 || job.alt || job.spec.aside || (job.order !== 'prefixes' && job.order !== 'suffixes')) return undefined;
  const two = jobs.findIndex((j) => j.order === job.order && j.i === 1 && !j.alt && !j.spec.aside);
  return two < 0 ? undefined : two;
}
