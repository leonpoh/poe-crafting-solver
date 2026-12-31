// When the true cost carries a COSTLY MOVE: a move whose state axis multiplies the lattice, so it is
// carried only where it could change the answer. Two such moves today, the Fracturing Orb
// (markovFracture.ts) and the Omen of Whittling (markovWhittle.ts), gated by one rule:
//
//   A solve that plays the move in state X pays at least the move's price there, so V*(X) ≥ price. And
//   V*(X) ≤ V(X), the value without it. So if no state the move could be played in is worth more than its
//   price WITHOUT it, the move is played nowhere, and the solve without it is already the answer.
//
// Solve once with every gated move off (every craft does, and keeps exactly that solve and answer), read
// each move's CEILING off it (the dearest finish from any state it could be played in), and solve again
// with just the moves whose ceiling beats their price. Adding a move only lowers values, so a ceiling
// read without the others still bounds the solve that carries them: one second solve, never more.

import type { MarkovOptions, MarkovResult } from './markovFromItem.ts';
import { searchEnvelope } from './markovEnvelope.ts';
import { withFields } from './withFields.ts';

/** How much cheaper a plan checked with the move may come out and still be the plan sent: rounding, not a move. */
const SAME_COST = 1e-9;
/** Two exact solves of one cost differ by no more than this share of it: how their sums happened to round. */
const ROUNDING = 1e-12;

/** One gated move: its price on this craft (`undefined` when it is not a move), and its ceiling. */
export interface GatedMove {
  readonly price: number | undefined;
  /** The dearest finish from any state the move could be played in, read off a solve WITHOUT it. */
  readonly ceiling: (r: MarkovResult) => number | undefined;
  /** How a refused check names it: "the Fracturing Orb". */
  readonly name: string;
  /**
   * Where this move is offered at all, the craft is the high end, and the first solve skips the warm-up
   * sweeps (`sweepsBeforeExact: 0`): the exact solve ends on a proof either way. The Fracturing Orb's
   * (a held 6-mod Bow 153 s → 100 s on the same answer, 2026-11-18).
   */
  readonly coldFirst?: boolean;
  /**
   * The plan sent to be checked (`seedOnly`) plays this move. A move that adds no state axis (Hinekora's Lock)
   * leaves every state of such a plan on the lattice without it, where the check would prove a plan without the
   * move instead and refuse the one sent as "never weighs" it: it is checked on the lattice with every move on.
   */
  readonly inSeed?: boolean;
  /**
   * The craft cannot be finished without this move (a wanted Bloodforged mod: only a Bloodvial makes it), so it is
   * carried on every solve, the first one too, and no ceiling is read for it.
   */
  readonly required?: boolean;
  /**
   * Whether the move, played at its luckiest, could beat a solve's values anywhere (the Omen of Whittling's skip
   * check, markovWhittleCheck.ts): false proves that solve is the answer with the move too. Undefined: not read.
   */
  readonly mayPay?: (r: MarkovResult) => boolean | undefined;
  /**
   * The move plays other moves inside it (Hinekora's Lock previews an orb, a Whittled Chaos too): where it is weighed,
   * a skip check of a move it wraps proves nothing, and the moves are weighed as before.
   */
  readonly wraps?: true;
}

/** Strip the internal ceilings, and the route table unless the caller asked for it. */
function publisher(opts: MarkovOptions): (r: MarkovResult) => MarkovResult {
  const drop: (keyof MarkovResult)[] = ['fractureCeiling', 'forgemarkCeiling', 'whittleCeiling', 'whittleMayPay', 'lockCeiling'];
  if (opts.keepValues !== true) drop.push('plainValues');
  if (opts.keepRoutes !== true) drop.push('routes');
  return (r) => withFields(r, {}, drop);
}

/**
 * Run `solve` with every move off, and again with the moves that could pay (see the file header).
 *
 * The second solve is kept only when it is EXACT and no dearer: it can only be cheaper in truth, and a
 * hair dearer is phase B's documented stopping tolerance, not the move. A first solve that stopped short
 * of exact is returned as it is — a gate read off unsettled values would decide nothing — so a craft cut
 * off by its time limit is priced without the moves. `maxMillis` covers both solves together.
 */
export function withGatedMoves(
  solve: (on: readonly boolean[], opts: MarkovOptions) => MarkovResult,
  moves: readonly GatedMove[],
  opts: MarkovOptions,
): MarkovResult {
  const t0 = Date.now();
  const publish = publisher(opts);
  const offered = moves.map((m) => m.price !== undefined);
  // A required move is on in every solve: "off" means every other move off.
  const none = moves.map((m, i) => m.required === true && offered[i]!);
  // The plain plan seeds the second solve's policy iteration (`seedFrom`): off the states a move changes,
  // it is already the answer. Its table is kept only for that.
  const seeding = offered.some(Boolean) && opts.solver === 'policy' && opts.seedFrom === undefined && opts.seedOnly !== true;
  const cold = moves.some((m) => m.coldFirst === true && m.price !== undefined) && opts.sweepsBeforeExact === undefined;
  const firstOpts = cold ? { ...opts, sweepsBeforeExact: 0 } : opts;
  // Its values are kept for the greedy search, should the moves not fit (`tooBigTogether`).
  const firstKept = offered.some(Boolean) && opts.seedOnly !== true ? { ...firstOpts, keepValues: true } : firstOpts;
  if (opts.seedOnly === true && moves.some((m) => m.inSeed === true && m.price !== undefined)) return publish(solve(offered, opts));
  const first = solve(none, seeding && !opts.keepRoutes ? { ...firstKept, keepRoutes: true } : firstKept);
  // A plan sent to be checked (`seedOnly`) may be one that plays a move, which only its lattice holds.
  if (offered.some(Boolean) && !first.feasible && opts.seedOnly === true) return publish(solve(offered, opts));
  const pays = moves.map((m, i) => {
    if (m.price === undefined) return false;
    if (none[i]) return true;
    const c = m.ceiling(first);
    return c !== undefined && c > m.price;
  });
  // Checking is not solving: the plan sent is certified or not, and the gate's second solve — a search
  // for a cheaper plan — never runs on a check (the server only checks, the maintainer's call 2026-11-17).
  // But a plan proved best WITHOUT a move, on a craft the gate says that move could pay on, is proved best
  // among the wrong moves: it is refused rather than certified (it may be the answer, unproven).
  if (opts.seedOnly === true) {
    const missed = first.feasible ? moves.find((_, i) => pays[i] && !none[i]) : undefined;
    // A RE-PRICING improves from the plan rather than only checking it (`seedImprove`, server/library.mjs):
    // where a move could now pay, it carries on from the plan on that move's lattice, and keeps that answer
    // when it is proved and no dearer — the same rule as a solve.
    if (missed && opts.seedImprove === true) {
      const second = solve(pays, opts);
      if (second.tooBig) return publish(tooBigTogether(solve, pays, first, opts, undefined));
      return second.feasible && second.bound === 'exact' && second.expectedCost <= first.expectedCost
        ? publish(second) : publish(first);
    }
    // A plan SPELT on the move's lattice that never plays the move (the browser's own gate weighed the move and
    // kept a plan of equal cost: a split craft's step 2, 2026-12-01) proves out on the plain lattice too, so it
    // is checked again where the move is offered: the same plan, the same round cap, never a search. It is kept
    // only when the move does not make it cheaper there, so an orb-free plan the orb beats is still refused.
    if (missed) {
      const withMove = solve(pays, opts);
      if (withMove.feasible && withMove.bound === 'exact' && withMove.tooBig !== true
        && withMove.expectedCost >= first.expectedCost * (1 - SAME_COST)) return publish(withMove);
      return { expectedCost: Infinity, feasible: false, converged: true, bound: 'exact', nodes: [], edges: [], policy: new Map(),
        reason: `the plan sent never weighs ${missed.name}, which could pay on this craft` };
    }
    return publish(first);
  }
  if (!first.feasible || first.bound !== 'exact') return publish(first);
  if (!pays.some((p, i) => p && !none[i])) return publish(first);
  const left = opts.maxMillis === undefined ? undefined : opts.maxMillis - (Date.now() - t0);
  if (left !== undefined && left <= 0) return publish(first);
  // A move with a skip check (`mayPay`) that the first solve proves pays nowhere is dropped: alone, the first solve is
  // the answer; beside other moves, the solve with those others is, once it proves the same (`skipChecked`).
  const checked = skipChecked(solve, moves, pays, none, first, opts, t0);
  if (checked) return publish(checked);
  // The second solve starts from the first one's plan (`warmFrom`): same answer, fewer rounds.
  const warm = {
    ...opts, warmFrom: { policy: first.policy, ...(first.plainValues ? { values: first.plainValues } : {}) },
    ...(seeding && first.routes ? { seedFrom: first.routes } : {}),
  };
  opts.onPreview?.(publish(first));
  const deadline = opts.maxMillis === undefined ? undefined : t0 + opts.maxMillis;
  // The clock covers its build too (`buildBy`): the sweeps' own clock starts only once the moves are built.
  const second = solve(pays, left === undefined || deadline === undefined ? warm : { ...warm, maxMillis: left, buildBy: deadline });
  // Both moves are always weighed together, never each alone with the cheaper kept (the maintainer's call,
  // 2026-11-19). Too big together: the greedy search, with both.
  if (second.tooBig) return publish(tooBigTogether(solve, pays, first, warm, deadline));
  // Equal but for rounding, the second is kept: its table is spelt with the moves weighed, so a check that weighs them
  // too can certify it, where the first's plan was refused for want of a move at the items only they reach (a held Wand
  // at 1,000 ex a Fracturing Orb, 1577.1723797855384 against ...348, 2026-12-23).
  const kept = second.feasible && second.bound === 'exact' && second.expectedCost <= first.expectedCost * (1 + ROUNDING) ? second : first;
  return publish(kept);
}

/**
 * The skip check (`GatedMove.mayPay`, markovWhittleCheck.ts) on the moves that would be weighed (`pays`). Each move
 * with one that the first solve proves pays nowhere is left out ( `pays` is changed in place). If that leaves no move,
 * the first solve is the answer; if it leaves others, they are solved without the checked moves and that solve is the
 * answer where it proves the same of them (its values are the ones the check must read: adding a move lowers values,
 * so the first solve's proof does not carry over). Undefined: weigh `pays` as before.
 *
 * A move the first solve cannot rule out is weighed as before: the check is a proof or nothing, never a guess.
 */
function skipChecked(
  solve: (on: readonly boolean[], opts: MarkovOptions) => MarkovResult, moves: readonly GatedMove[], pays: boolean[],
  none: readonly boolean[], first: MarkovResult, opts: MarkovOptions, t0: number,
): MarkovResult | undefined {
  const skipped = moves.map((m, i) => pays[i]! && !none[i] && m.mayPay !== undefined && m.mayPay(first) === false);
  if (!skipped.some(Boolean)) return undefined;
  const rest = pays.map((p, i) => p && !skipped[i]);
  if (!rest.some((p, i) => p && !none[i])) { skipCheckCount.skipped++; return first; }
  if (moves.some((m, i) => rest[i] && m.wraps === true)) return undefined;
  // Without the skipped moves, but with the others: is the skipped one still never worth it on that solve's values?
  const left = opts.maxMillis === undefined ? undefined : opts.maxMillis - (Date.now() - t0);
  if (left !== undefined && left <= 0) return undefined;
  const mid = solve(rest, {
    ...opts, warmFrom: { policy: first.policy, ...(first.plainValues ? { values: first.plainValues } : {}) },
    ...(left === undefined ? {} : { maxMillis: left, buildBy: t0 + opts.maxMillis! }),
  });
  if (mid.tooBig || !mid.feasible || mid.bound !== 'exact') return undefined;
  if (moves.some((m, i) => skipped[i] && m.mayPay!(mid) !== false)) return undefined;
  skipCheckCount.skipped++;
  return mid.expectedCost <= first.expectedCost ? mid : first;
}

/** How many times the skip check left a move out (`skipChecked`): a test reads it to see the path was taken. */
export const skipCheckCount = { skipped: 0 };

/**
 * Too big to weigh the paying moves together (REACHED_STATE_CAP): the greedy search from the plan without
 * them (markovEnvelope.ts), opened only where a plan departs from that one. Its answer is the exact cost of a
 * plan the player can follow move by move, never dearer than `first`; the best with every move may be
 * cheaper still, which the answer says (`gatedTooBig`, `gatedSearch`).
 */
function tooBigTogether(
  solve: (on: readonly boolean[], opts: MarkovOptions) => MarkovResult,
  pays: readonly boolean[], first: MarkovResult, warm: MarkovOptions, deadline: number | undefined,
): MarkovResult {
  const found = searchEnvelope((o) => solve(pays, o), [first], first.expectedCost, warm, deadline);
  if (found) return withFields(found, { gatedTooBig: true, gatedSearch: true });
  return withFields(first, { gatedTooBig: true });
}
