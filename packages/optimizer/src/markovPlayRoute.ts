// A finished plan played out again on real items, without solving: the moves of its route table (markovRoute.ts)
// handed to the replay (markovReplay.ts), on the lattice the plan's own keys are spelt in (`checkRouteAxes`).
//
// Why: what a craft lands as (which tier each wanted mod comes out at) is not on the plan. The solver only knows
// "wanted mod, at its tier or better", so the page plays the plan it shows, a kept or shared one as well, and
// looks at the items it ends on (src/lib/finishes.ts).
import type { McAction } from './markovActions.ts';
import { wellFormed, type RouteCheck } from './markovCheckRoute.ts';
import { replayPolicy, type ReplayContext, type ReplayOptions, type ReplayReport } from './markovReplay.ts';
import { rerollLines, type RouteTable } from './markovRoute.ts';
import type { StateKey } from './markovState.ts';

/** The craft as the solve reads it; the plan's own part (its moves and rules) comes from the table. */
export type PlayedCraft = Omit<ReplayContext, 'policy' | 'valueOf' | 'reroll' | 'lock'> & {
  /** What an Omen of Abyssal Echoes costs, when the sheet prices it. */
  readonly echoesCost?: number;
};

/** Play the plan `t` out. Declines (`ok: false`) on a table it can't read, or a craft too long to play. */
export function playRoute(t: RouteTable, craft: PlayedCraft, opts: ReplayOptions): ReplayReport {
  const bad = wellFormed(t);
  if (bad !== undefined) return { ok: false, reason: bad };
  const { echoesCost, ...ctx } = craft;
  const at = new Map<StateKey, number>();
  const policy = new Map<StateKey, McAction>();
  for (let i = 0; i < t.keys.length; i++) {
    at.set(t.keys[i]!, i);
    const a = t.act[i]! >= 0 ? t.actions[t.act[i]!] : undefined;
    if (a) policy.set(t.keys[i]!, a);
  }
  const read = (xs: Float64Array | undefined, key: StateKey): number | undefined => {
    const i = at.get(key);
    const v = i === undefined || xs === undefined ? NaN : xs[i]!;
    return Number.isFinite(v) ? v : undefined;
  };
  return replayPolicy({
    ...ctx, policy, valueOf: (key) => read(t.value, key),
    ...(echoesCost === undefined ? {} : { reroll: { cost: echoesCost, above: (key: StateKey) => { const i = at.get(key); return i === undefined ? undefined : rerollLines(t, i); } } }),
    ...(t.lockBar ? { lock: { bar: (key: StateKey) => read(t.lockBar, key) } } : {}),
  }, opts);
}

/** The play-out's verdict as a route check's, so `checkRouteAxes` tries the plan's other spelling when this one fails. */
export const playedAs = (t: RouteTable, r: ReplayReport): RouteCheck =>
  (r.ok ? { ok: true, states: t.keys.length, expectedCost: r.meanCost, unproven: [] } : { ok: false, reason: r.reason });
