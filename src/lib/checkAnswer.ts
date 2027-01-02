// The quick check a browser runs on an answer it did not solve itself, before showing it: the solve server keeps
// a big step's plan UNCHECKED (it cannot weigh it in time: server/solveServer.mjs), and the next player's browser
// checks it here instead (markovCheckRoute.ts). Every move of the plan legal on this craft, priced at this
// sheet's prices, with the game's odds, and the plan's costs adding up to the cost the answer states. It does not
// search for a cheaper plan (the maintainer's call, 2026-11-25), which is what keeps it quick.
//
// The craft is read from the request exactly as `runSolve` reads it for the model (solve.ts): the same item, the
// same targets, the same currencies left out, free slots, runes and start-over price. A check under other rules
// than the solve's would refuse a good plan, which only costs a solve here; it can never pass a wrong one, since
// every number is re-derived from the rules it runs under.
import { checkItemMarkov, routeFor, type Engine } from './engine.ts';
import { averaged } from './okayMods.ts';
import { startOverCost, type SolveRequest, type SolveResult } from './solve.ts';
import type { MarkovOptions } from '../../packages/optimizer/src/markovFromItem.ts';
import { rulesOf } from './solveRules.ts';
import { lockedKey } from './heldInFresh.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import type { RouteCheck } from '../../packages/optimizer/src/markovCheckRoute.ts';
import type { ExistingItem } from './engineTypes.ts';

/** How long a check may take before it is given up on, and the step solved here instead. */
export const CHECK_MILLIS = 10 * 60_000;

/** Two costs the same up to rounding. */
const same = (a: number, b: number): boolean => a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

export type CheckedAnswer =
  | { readonly ok: true; readonly ms: number; readonly states: number; readonly unproven: number; readonly answer: SolveResult }
  | {
    readonly ok: false; readonly ms: number; readonly reason: string;
    /**
     * The check did not finish here (out of time, or its worker crashed or never loaded): nothing was found wrong
     * with the plan, so it is solved here and NOT dropped from the server (serverCache.ts `serverLookup`).
     */
    readonly inconclusive?: true;
  };

/**
 * The check of `answer`, an answer to `req` this browser did not solve, and on a pass the answer to SHOW: its
 * drawn plan (`nodes`, `edges`) and cost rebuilt from the checked table, never taken as sent, and every state
 * the check could not prove (`RouteCheck.unproven`) given no cost (NaN), which the page reads as unknown
 * (carry.ts: an ending there is not carried). Never throws.
 */
export function checkAnswer(engine: Engine, asked: SolveRequest, answer: SolveResult, maxMillis = CHECK_MILLIS, recost = false): CheckedAnswer {
  const t0 = Date.now();
  // Read on the same stand-ins it was solved on (okayMods.ts).
  const { eng, req } = averaged(engine, asked);
  const verdict = checkPlan(eng, req, answer, maxMillis, recost);
  if (!verdict.ok) return { ok: false, reason: verdict.reason, ms: Date.now() - t0, ...(verdict.inconclusive ? { inconclusive: true as const } : {}) };
  try {
    const m = answer.markov;
    const t = m.routes!;
    // Re-costed: the plan's costs and prices at this sheet's, and its cost an upper bound (a cheaper plan may exist).
    const again = recost ? verdict.recost : undefined;
    if (recost && !again) return { ok: false, reason: 'the plan was not re-costed', ms: Date.now() - t0 };
    const value = Float64Array.from(again?.value ?? t.value);
    for (const i of verdict.unproven) value[i] = NaN;
    const { rolls: _sent, ...plan } = t;
    const routes: RouteTable = { ...plan, value, ...(again ? { actCost: again.actCost, actions: startingOverAt(t.actions, startOverCost(req, eng.prices.currency)) } : {}), ...(verdict.rolls ? { rolls: verdict.rolls } : {}) };
    const cost = again ? verdict.expectedCost : m.expectedCost;
    const start = verdict.start === undefined ? -1 : t.keys.indexOf(verdict.start);
    const drawn = start < 0 ? null : routeFor(eng, { ...m, expectedCost: cost, routes }, verdict.start!, req.targets);
    if (!drawn || !same(drawn.expectedCost, cost)) return { ok: false, reason: 'the answer\'s plan does not draw', ms: Date.now() - t0 };
    // The tiers come from what was asked and "some odds are assumed" from the answer: it is sent with no drawn plan, so a kept plan
    // showed neither, no tier on any mod and an assumed chance as an exact one (2026-12-30).
    const markov = { ...m, ...drawn, assumedOdds: m.assumedOdds || drawn.assumedOdds, routes, ...(again ? { bound: 'upper' as const, converged: false, recosted: true as const } : {}) };
    return {
      ok: true, ms: Date.now() - t0, states: verdict.states, unproven: verdict.unproven.length,
      answer: answer.kind === 'lab' ? { ...answer, markov } : { ...answer, markov },
    };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e), ms: Date.now() - t0 };
  }
}

/** A plan's moves with its start over at `cost`: another base's price, or that price on another day, is the same move. */
const startingOverAt = (actions: RouteTable['actions'], cost: number): RouteTable['actions'] =>
  actions.map((a) => (a.currency === 'restart' ? { ...a, cost } : a));

/**
 * The RE-COST of a big plan solved at older prices (markovRecostRoute.ts, 2026-11-30, the maintainer's call): checked
 * as `checkAnswer` checks it, every move and odd the game's, then costed at this sheet's prices. The answer is that
 * plan at today's prices, `bound: 'upper'` ("at most"): a cheaper plan may exist, and nothing here looks for one.
 */
export function recostAnswer(eng: Engine, req: SolveRequest, answer: SolveResult, maxMillis = CHECK_MILLIS): CheckedAnswer {
  return checkAnswer(eng, req, answer, maxMillis, true);
}

/** The check alone; on a pass, `start` names the item the answer's cost is for. */
function checkPlan(eng: Engine, req: SolveRequest, answer: SolveResult, maxMillis: number, recost = false): RouteCheck {
  const done = (r: RouteCheck): RouteCheck => r;
  try {
    const m = answer?.markov;
    const t: RouteTable | undefined = m?.routes;
    if (!m || !t || typeof t !== 'object') return done({ ok: false, reason: 'the answer carries no plan' });
    if (m.bound !== 'exact' || m.feasible !== true || !(m.expectedCost >= 0)) return done({ ok: false, reason: 'the answer is not a finished plan' });
    if (answer.kind !== req.kind) return done({ ok: false, reason: 'the answer is for another kind of craft' });
    const runes = req.runes?.length ? req.runes : undefined;
    const runed = (i: ExistingItem): ExistingItem => (runes ? { ...i, runes } : i);
    const base: MarkovOptions = {
      ...rulesOf(eng, req),
      maxMillis,
      ...(recost ? { recostRoute: true } : {}),
    };
    const check = (item: ExistingItem, o: MarkovOptions): RouteCheck => checkItemMarkov(eng, runed(item), req.targets, { ...base, ...o, checkRoute: t });
    // Re-costed, the plan's cost is today's, not the one it states (that was its day's).
    const states = (r: RouteCheck): RouteCheck => (recost || !r.ok || same(r.expectedCost, m.expectedCost) ? r : { ok: false, reason: 'the answer states another cost than its plan\'s' });
    if (req.kind === 'item') return done(states(check(req.item, {})));
    const from = req.from;
    const white = (b: { readonly baseId: string; readonly level: number }): ExistingItem => ({ baseId: b.baseId, level: b.level, rarity: 'normal', prefixes: [], suffixes: [] });
    const restart = { restartCost: startOverCost(req, eng.prices.currency) };
    const fill = req.fillOnFinish ? { fillOnFinish: true } : {};
    // A held item priced in the plan from a white base (`withFreshFallback`, solve.ts): the plan is the white
    // base's, checked as that craft, and the held item's cost is what that plan pays from the held item.
    if ('item' in from && req.orFresh && !req.rebuyable && m.freshFallback === true) {
      // Never kept to be re-costed (server/library.mjs `seedableCraft`): its cost is read off the white base's plan.
      if (recost) return done({ ok: false, reason: 'this plan is not re-costed' });
      // …and an item set aside at once is no state of that plan (heldInFresh.ts): solved here instead.
      if (m.setAside === true) return done({ ok: false, reason: 'a plan that sets the held item aside at once is solved here', inconclusive: true });
      const r = check(white(from.item), { ...restart, ...fill });
      if (!r.ok) return done(r);
      // Where the held item sits in the plan, spelt by the check on the held item itself (its start).
      const start = check(from.item, fill).start;
      const at = start === undefined ? undefined : lockedKey(eng, from.item, req.targets, t, start);
      const i = at === undefined ? -1 : t.keys.indexOf(at);
      if (i < 0 || r.unproven.includes(i)) return done({ ok: false, reason: 'the plan does not hold the item it is for' });
      return done(same(t.value[i]!, m.expectedCost) ? { ...r, expectedCost: m.expectedCost, start: at! } : { ok: false, reason: 'the answer states another cost than its plan\'s' });
    }
    const item = 'item' in from ? from.item : white(from);
    return done(states(check(item, { ...('item' in from && !req.rebuyable ? {} : restart), ...fill })));
  } catch (e) {
    return done({ ok: false, reason: e instanceof Error ? e.message : String(e) });
  }
}
