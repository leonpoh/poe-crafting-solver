// The QUICK CHECK of a plan someone else solved: are its steps the game's, and does its cost add up?
//
// A plan comes as a route table (markovRoute.ts): every state the plan reaches, the move it plays there, what
// that costs, the odds of each outcome and the cost to finish from each state. The check asks the game's own
// rules (`actionsOf`, markovActions.ts) for the plan's move at each of those states, and for nothing else:
//   - the move is one the item can take there (a legal move of this craft, priced on this sheet);
//   - its price is the table's, an Omen of Abyssal Echoes' rerolls included;
//   - its outcomes and their odds are the table's, a Desecration's kept offer read as the solver reads it;
//   - each state's cost is its move's price plus the average cost of where it lands, and a finished item's is
//     what finishing costs (0, or the fill with `fillOnFinish`).
// Together those make the table's costs THE cost of following the plan: a different number cannot satisfy every
// state's equation, and a move, price or odd the game does not give is caught where it sits. "Adds up" is to
// the solve's own tolerance: a plan solved by sweeps stops when no sweep moves a value by a thousandth of the
// craft's cheapest move (markovFromItem.ts `tol`), so its costs sit that close to their sums, not exactly on
// them. The check allows four times a thousandth of the PLAN's cheapest paying move (never less than the
// craft's): every move the plan plays costs at least that, so it plays at most (cost ÷ that move) moves on
// average, and the stated cost is within 0.4% of the plan's true one. A plan solved by policy iteration (the
// simple page's, `solver: 'policy'`) is exact and adds up to the last digits.
//
// It does not ask whether another plan is cheaper: no other move is built and no state off the route is
// visited (the maintainer's call, 2026-11-25: a correct plan that costs more than it needs to passes). That is
// what makes it quick: one move's outcomes per state of the route, where a solve builds every move of every
// state of the craft and then searches them.

import type { ActionDef, McAction } from './markovActions.ts';
import { rerollLines, type RouteTable } from './markovRoute.ts';
import type { SideRolls } from './markovRolls.ts';
import type { McState, StateKey } from './markovState.ts';
import { lockRealized } from './markovCheckLock.ts';
import { atomBlock, exactKeep, offerTail, settleOffer, type Settled, WEIGHTED_POOL } from './markovOffer.ts';

/** What the check needs of the craft: its rules, read the way the solve that made the plan read them. */
export interface RouteRules {
  /**
   * The moves the craft weighs at a state, with their prices and outcomes (the solve's own list), cut to those
   * `want` accepts: only theirs are worked out, which is what makes the check quick.
   */
  readonly movesAt: (s: McState, want: (a: McAction) => boolean) => readonly ActionDef[];
  readonly decode: (k: StateKey) => McState;
  readonly isGoal: (k: StateKey) => boolean;
  /** What finishing on a finished item costs: 0 unless `fillOnFinish`. */
  readonly finishCost: (s: McState) => number;
  /** The craft's own start, as this solve spells it. */
  readonly startKey: StateKey;
  /** The clock: past it the check gives up: not a pass, and not a plan found wrong (`inconclusive`). */
  readonly deadline?: number;
  /** The solve's own convergence tolerance (`MarkovOptions.tolerance`), when it was given one. */
  readonly tolerance?: number;
}

export type RouteCheck = (
  | {
    readonly ok: true; readonly states: number; readonly expectedCost: number;
    /**
     * States whose cost the check could not prove, by index (ascending): a move with no outcomes listed, a cost that is
     * not its move's price plus where it lands, and every state the plan leads from into one. Never the start. A Fracturing Orb's split solve (markovSplit.ts) leaves
     * some locked items it never walks into with their piece's move and cost but not its outcomes; their costs
     * are the piece's, exact, but nothing here shows it. A reader must not use them (`checkAnswer` blanks them).
     */
    readonly unproven: readonly number[];
    /**
     * With a RE-COST (markovRecostRoute.ts): the plan's costs at this sheet's prices, by state, and its moves'
     * prices. `expectedCost` is then the plan's cost at these prices, an upper bound on the craft's.
     */
    readonly recost?: { readonly value: Float64Array; readonly actCost: Float64Array };
  }
  | {
    readonly ok: false; readonly reason: string; readonly at?: StateKey;
    /**
     * The check could not finish (it ran out of time): it found nothing wrong with the plan, so this is no reason
     * to drop it for everyone (src/simple/serverCache.ts). Absent on a refusal that found something wrong.
     */
    readonly inconclusive?: true;
  }
) & {
  /** On a pass: the table's `rolls` (markovRolls.ts), worked out here, never the ones it was sent with. */
  readonly rolls?: SideRolls;
  /** The craft's start as this check spells it (`RouteRules.startKey`): where an item is found in a plan. */
  readonly start?: StateKey;
};

/** Two numbers the same up to rounding: the table's own arithmetic, done again in another order. */
export const near = (a: number, b: number, rel = 1e-9): boolean =>
  a === b || Math.abs(a - b) <= rel * Math.max(1, Math.abs(a), Math.abs(b));

/**
 * A move's spelling with its fields in one order, so two spellings of one move compare equal. A Forgemark's
 * `name` is left out: which group's mark a belt takes (Hide or Gold) follows the sheet's prices, not the move. So is what
 * starting over costs: that is the move's price, checked as every move's is, and another base's price is the same move.
 */
export const idOf = (a: McAction): string => {
  const o = a as unknown as Record<string, unknown>;
  return JSON.stringify(Object.keys(o).sort().filter((k) => !((a.currency === 'forgemark' || a.currency === 'bloodmark') && k === 'name') && !(a.currency === 'restart' && k === 'cost')).map((k) => [k, o[k]]));
};
/** A Desecration with an Omen of Abyssal Echoes, as the plain draw a plan publishes where it never rerolls. */
export const plainOf = (a: McAction): McAction => {
  if (a.currency !== 'desecrate' || !a.echoes) return a;
  const { echoes: _echoes, ...plain } = a;
  return plain;
};

/**
 * The craft's own move `want` at `s` (only its outcomes are worked out), or — for a plain Desecration — the Echoes
 * draw the solver weighs in its place and publishes as the plain one where it never rerolls (`exact` false).
 */
export function findMove(rules: RouteRules, s: McState, want: McAction): { def: ActionDef; exact: boolean } | undefined {
  const id = idOf(want);
  const plain = want.currency === 'desecrate' && !want.echoes;
  const moves = rules.movesAt(s, (a) => idOf(a) === id || (plain && a.currency === 'desecrate' && a.echoes === true && idOf(plainOf(a)) === id));
  const exact = moves.find((d) => idOf(d.action) === id);
  const def = exact ?? (plain ? moves.find((d) => d.action.currency === 'desecrate' && d.action.echoes && idOf(plainOf(d.action)) === id) : undefined);
  return def ? { def, exact: exact !== undefined } : undefined;
}

/** The outcomes a Lock row's plan says it uses the orb on (`RouteTable.lockUsed`), as state keys. */
export function lockUsedAt(t: RouteTable, i: number): Set<StateKey> {
  const used = new Set<StateKey>();
  for (let e = t.outStart[i]!; e < t.outStart[i + 1]!; e++) if (t.lockUsed![e] === 1) used.add(t.keys[t.outTo[e]!]!);
  return used;
}

/**
 * The outcomes a move REALLY has, as the solver publishes them (markovFromItem.ts `realizedDist`): one draw's
 * odds for an ordinary move; for an offer, the chance of KEEPING each outcome when the player keeps the
 * cheapest to finish from, an Echoes reroll taken above its bar. `value` reads the plan's cost at a state
 * (Infinity for one the table does not hold). Also what the move costs on average and whether an offer is ever thrown back.
 */
export function realized(
  def: ActionDef, value: (k: StateKey) => number,
  /**
   * Throw an offer back above THESE lines, not the ones the move's own reroll price sets (a re-cost keeps the plan's
   * rule); 'never': never throw one back.
   */
  barAt?: { readonly prefix: number; readonly suffix: number } | 'never',
): { dist: Map<StateKey, number>; cost: number; rerolls: boolean } {
  const offer = def.offer ?? 1;
  if (offer <= 1) return { dist: new Map(def.dist), cost: def.cost, rerolls: false };
  const keys = [...def.dist.keys()];
  const p = keys.map((k) => def.dist.get(k)!);
  const v = keys.map(value);
  // Cheapest first, ties in the move's own order: the solver's insertion sort from the same start.
  const order = keys.map((_, j) => j).sort((x, y) => v[x]! - v[y]! || x - y);
  const pool = def.pool ?? 0;
  // A weighted offer is worked out mod by mod from its candidate mods, as `keepWeights` (markovFromItem.ts) does.
  const K = keys.length;
  const kept = new Array<number>(2 * K).fill(0);
  let sides = 1;
  if (pool === WEIGHTED_POOL && def.atoms !== undefined && offer <= 3) {
    const index = new Map(keys.map((k, j) => [k, j] as const));
    const block = atomBlock(def.atoms.atoms.map((x) => ({ ...x, outs: x.outs.map(([k, f]) => [index.get(k) ?? 0, f] as const) })), def.atoms.scenarios);
    exactKeep(block, 0, K, offer, (r) => order[r]!, kept);
    sides = block[1]!;
  } else {
    let tail = p.reduce((a, x) => a + x, 0);
    let tailPow = offerTail(tail, offer, pool);
    for (const j of order) {
      tail -= p[j]!;
      const nextPow = offerTail(tail, offer, pool);
      kept[j] = tailPow - nextPow;
      tailPow = nextPow;
    }
  }
  const w = new Array<number>(K).fill(0);
  const settled: Settled = { thrown: 0, bar: Infinity, suffix: Infinity };
  const rerollCost = barAt === 'never' ? Infinity : def.reroll?.cost ?? Infinity;
  settleOffer(v, keys.map((_, j) => j), 0, K, sides, kept, rerollCost, w, settled, barAt === 'never' ? undefined : barAt);
  const dist = new Map<StateKey, number>();
  for (const j of order) dist.set(keys[j]!, (dist.get(keys[j]!) ?? 0) + w[j]!);
  return { dist, cost: def.cost + (settled.thrown > 0 ? settled.thrown * rerollCost : 0), rerolls: settled.thrown > 0 };
}

/** Is this table's every number one the check can read: lengths, indices and odds in range? */
export function wellFormed(t: RouteTable): string | undefined {
  const n = t.keys.length;
  if (n === 0) return 'the plan holds no states';
  const perState = [t.value, t.act, t.actCost, t.goal, t.rerollAbove] as const;
  // The table arrived from the server, so its typed fields may be missing: these checks are not dead code.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (perState.some((a) => !a || a.length !== n) || (t.rerollSuffix && t.rerollSuffix.length !== n)) return 'the plan\'s tables do not match its states';
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- untrusted table (see above)
  if (!t.outStart || t.outStart.length !== n + 1 || t.outStart[0] !== 0) return 'the plan\'s outcomes are malformed';
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- untrusted table (see above)
  if (!t.outTo || !t.outProb || t.outTo.length !== t.outProb.length || t.outStart[n] !== t.outTo.length) return 'the plan\'s outcomes are malformed';
  for (let i = 0; i < n; i++) if (t.outStart[i + 1]! < t.outStart[i]!) return 'the plan\'s outcomes are malformed';
  for (let e = 0; e < t.outTo.length; e++) {
    const j = t.outTo[e]!, q = t.outProb[e]!;
    if (j < 0 || j >= n || !(q > 0 && q <= 1 + 1e-9)) return 'the plan\'s outcomes are malformed';
  }
  if (!Array.isArray(t.actions)) return 'the plan\'s moves are malformed';
  for (let i = 0; i < n; i++) if (t.act[i]! < -1 || t.act[i]! >= t.actions.length) return 'the plan\'s moves are malformed';
  if (!(t.restartIdx >= 0 && t.restartIdx < n) || !(t.goalIdx >= 0 && t.goalIdx < n)) return 'the plan\'s start is malformed';
  if (new Set(t.keys).size !== n) return 'the plan names a state twice';
  // Hinekora's Lock's rule (`lockUsed`): one flag per outcome.
  if (t.lockUsed && (!(t.lockUsed instanceof Uint8Array) || t.lockUsed.length !== t.outTo.length)) return 'the plan\'s Lock rule is malformed';
  return undefined;
}

/** The quick check of `t` against the craft's rules. Never throws on a bad table: it says what is wrong. */
export function checkRoute(t: RouteTable, rules: RouteRules): RouteCheck {
  return { ...checkAll(t, rules), start: rules.startKey };
}

function checkAll(t: RouteTable, rules: RouteRules): RouteCheck {
  const bad = wellFormed(t);
  if (bad) return { ok: false, reason: bad };
  const n = t.keys.length;
  if (t.keys[t.restartIdx] !== rules.startKey) return { ok: false, reason: 'the plan starts from another item' };
  const at = new Map<StateKey, number>();
  t.keys.forEach((k, i) => at.set(k, i));
  const value = (k: StateKey): number => { const i = at.get(k); return i === undefined ? Infinity : t.value[i]!; };
  const fail = (reason: string, i: number): RouteCheck => ({ ok: false, reason, at: t.keys[i]! });
  // How far each state's cost is from its sum, and the plan's cheapest paying move: judged once every state is read
  // (see the head of this file for why the plan's own cheapest move bounds what the slack can add up to).
  let cheapest = Infinity;
  const off = new Float64Array(n);
  const bare: number[] = [];
  for (let i = 0; i < n; i++) {
    if ((i & 255) === 0 && rules.deadline !== undefined && Date.now() > rules.deadline) return { ok: false, reason: 'the check ran out of time', inconclusive: true };
    const key = t.keys[i]!;
    const V = t.value[i]!;
    const goal = rules.isGoal(key);
    if ((t.goal[i] === 1) !== goal) return fail(goal ? 'a finished item is not marked finished' : 'an unfinished item is marked finished', i);
    const s = rules.decode(key);
    if (goal) {
      if (!near(V, rules.finishCost(s))) return fail('a finished item\'s cost is wrong', i);
      continue;
    }
    const ai = t.act[i]!;
    if (ai < 0) {
      // No move: a state the plan cannot finish from, which only a cost of Infinity says honestly.
      if (V !== Infinity) return fail('an item with no move has a finite cost', i);
      continue;
    }
    if (!(V >= 0) || !Number.isFinite(V)) return fail('an item on the plan has no finite cost', i);
    // A move with no outcomes listed: unproven, judged below by whether the start depends on it.
    if (t.outStart[i + 1] === t.outStart[i]) { bare.push(i); continue; }
    const want = t.actions[ai]!;
    // An Omen of Abyssal Echoes' reroll rule is the plan's own (its bar), checked like any other choice the plan
    // makes: the odds and costs must add up under it. Not re-derived from the costs, because a re-costed plan
    // (markovRecostRoute.ts) keeps its day's rule at today's prices, and the check passes a dearer plan as it is.
    // A Lock's fallback Desecration keeps its bar in the same place.
    const echoesBar = (a: McAction | undefined) => (a?.currency === 'desecrate' && a.echoes ? rerollLines(t, i) : undefined);
    let r: { readonly dist: ReadonlyMap<StateKey, number>; readonly cost: number };
    if (want.currency === 'lock') {
      // A move behind Hinekora's Lock (markovCheckLock.ts): the preview's rule is the plan's, the rest the game's.
      if (!t.lockUsed) return fail('the plan plays Hinekora\'s Lock without its rule', i);
      const got = lockRealized({
        want, find: (a) => findMove(rules, s, a), realize: (def) => realized(def, value, echoesBar(want.else)),
        used: lockUsedAt(t, i),
      });
      if (typeof got === 'string') return fail(got, i);
      if (got.orbCost > 0 && got.orbCost < cheapest) cheapest = got.orbCost;
      r = got;
    } else {
      // The plan's move, or (a plain Desecration) the Echoes draw published in its place. No other move's
      // outcomes are worked out.
      const found = findMove(rules, s, want);
      if (!found) return fail(`the plan plays a move this item cannot take (${want.currency})`, i);
      const { def, exact } = found;
      const real = realized(def, value, echoesBar(want));
      // Published plain, the move must never throw an offer back; published with the omen, it must.
      if (!exact && real.rerolls) {
        return fail('the plan leaves out an Omen of Abyssal Echoes its odds rely on', i);
      }
      if (def.action.currency !== 'restart' && def.cost > 0 && def.cost < cheapest) cheapest = def.cost;
      r = real;
    }
    if (!near(r.cost, t.actCost[i]!)) return fail(`the plan prices a move wrongly (${want.currency})`, i);
    // Every outcome the game gives, with its odds, and none it does not.
    let listed = 0;
    let sum = 0;
    for (let e = t.outStart[i]!; e < t.outStart[i + 1]!; e++) {
      const to = t.keys[t.outTo[e]!]!;
      const q = r.dist.get(to);
      if (q === undefined || !near(q, t.outProb[e]!, 1e-9)) return fail(`the plan's odds are wrong (${want.currency})`, i);
      listed++;
      sum += t.outProb[e]! * t.value[t.outTo[e]!]!;
    }
    let real = 0;
    for (const [k, q] of r.dist) {
      if (q <= 0) continue;
      real++;
      if (!at.has(k)) return fail(`the plan leaves out an outcome (${want.currency})`, i);
    }
    if (real !== listed) return fail(`the plan's outcomes are wrong (${want.currency})`, i);
    off[i] = Math.abs(V - (t.actCost[i]! + sum)) - 1e-9 * Math.max(1, Math.abs(V));
  }
  // A cost that does not add up proves nothing about itself or what leads into it, and is judged like a move with no
  // outcomes: the plan is wrong where its start depends on it, else that item's cost is unproven and never shown. A
  // split solve leaves some locked items its plan never makes with a cost too high, and the whole plan was refused for
  // them, and dropped for everyone, at every opening (810 of an amulet's 287,352, none within reach of its start, 2027-01-01).
  // Four times the stopping rule: a sweep in place leaves a residual a little past the last change it made.
  const slack = 4 * (rules.tolerance ?? (Number.isFinite(cheapest) ? cheapest / 1000 : 1e-9));
  const wrong: number[] = [];
  for (let i = 0; i < n; i++) if (off[i]! > 0 && !(off[i]! <= slack)) wrong.push(i);
  if (wrong.length > 0 && unprovenFrom(t, wrong)[t.restartIdx] === 1) {
    return fail('the plan\'s cost does not add up', wrong.reduce((x, y) => (off[y]! > off[x]! ? y : x)));
  }
  bare.push(...wrong);
  const unproven = unprovenFrom(t, bare);
  if (unproven[t.restartIdx] === 1) return { ok: false, reason: 'the plan leaves out the outcomes of a move it plays', at: t.keys[t.restartIdx]! };
  const list: number[] = [];
  for (let i = 0; i < n; i++) if (unproven[i] === 1) list.push(i);
  return { ok: true, states: n, expectedCost: t.value[t.restartIdx]!, unproven: list };
}

/** Every state whose plan can lead into one of `bare` (a move with no outcomes listed), those included: 1 each. */
export function unprovenFrom(t: RouteTable, bare: readonly number[]): Uint8Array {
  const n = t.keys.length;
  const unproven = new Uint8Array(n);
  if (bare.length === 0) return unproven;
  const into = new Int32Array(n + 1);
  for (let e = 0; e < t.outTo.length; e++) into[t.outTo[e]! + 1]!++;
  for (let i = 0; i < n; i++) into[i + 1]! += into[i]!;
  const from = new Int32Array(t.outTo.length);
  const fill = into.slice(0, n);
  for (let i = 0; i < n; i++) for (let e = t.outStart[i]!; e < t.outStart[i + 1]!; e++) from[fill[t.outTo[e]!]!++] = i;
  const stack = [...bare];
  for (const i of bare) unproven[i] = 1;
  while (stack.length > 0) {
    const j = stack.pop()!;
    for (let e = into[j]!; e < into[j + 1]!; e++) { const i = from[e]!; if (unproven[i] === 0) { unproven[i] = 1; stack.push(i); } }
  }
  return unproven;
}

/**
 * The check, on the lattice the plan's own keys are spelt in: with the Fracturing Orb's axis where the plan
 * locks a mod or plays the orb, with the Omen of Whittling's where it reads levels. A Whittling craft spells its
 * keys with or without a level per blocked position (`trackOffTier`), so both are tried, and the first that
 * passes answers; else the first refusal does. `solve` runs the craft with `checkRoute` set.
 */
export function checkRouteAxes<R extends { readonly routeCheck?: RouteCheck }>(
  t: RouteTable, solve: (fracture: boolean, whittle: boolean, trackOffTier: boolean) => R,
): R {
  const keys = Array.isArray(t.keys) ? t.keys : [];
  const fracture = keys.some((k) => typeof k === 'string' && k.includes('|'))
    || (Array.isArray(t.actions) && (t.actions as readonly unknown[]).some((a) => typeof a === 'object' && a !== null && ['fracture', 'forgemark', 'bloodmark'].includes(String((a as { currency?: unknown }).currency))));
  const whittle = t.whittleLines !== undefined || keys.some((k) => typeof k === 'string' && k.includes('~'));
  const first = solve(fracture, whittle, true);
  if (first.routeCheck?.ok === true || !whittle) return first;
  // The plan is found wrong only when both spellings refuse it: one that could not finish proves nothing.
  if (first.routeCheck?.inconclusive === true) return first;
  const second = solve(fracture, whittle, false);
  return second.routeCheck?.ok === true || second.routeCheck?.inconclusive === true ? second : first;
}

