// The RE-COST of a plan someone else solved, at another price sheet (2026-11-30, the maintainer's call: "let's just
// do a re-cost"). A big plan the solve server keeps for good (server/solveServer.mjs `bigPlans`) was solved at the
// prices of its day; after a price refresh the next player's browser re-costs it here instead of solving the craft
// again, which takes about an hour on a white Quarterstaff's step 2.
//
// Every move of the plan is asked of the game's rules again, as the quick check asks it (markovCheckRoute.ts):
// legal on this craft, its outcomes and their odds the game's. Its PRICE is today's sheet's. Each state's cost is
// then worked out again from those prices: its move's price plus the average cost of where it lands, solved over
// the plan's own loops. The plan's own decisions stay as they were, a Desecration's kept offer included (read off
// the plan's costs on the day it was solved), so what comes out is exactly what following THAT plan costs today.
//
// It is not a search: a cheaper plan may exist at today's prices, so the cost is an upper bound ("at most"), and
// said so (`bound: 'upper'`). An Omen of Abyssal Echoes' reroll rule is the plan's too (its bar on its day), each
// reroll paid at today's price.

import { rerollLines, type RouteTable } from './markovRoute.ts';
import type { StateKey } from './markovState.ts';
import { kernel } from './linearKernel.ts';
import type { McAction } from './markovActions.ts';
import { lockRealized } from './markovCheckLock.ts';
import { findMove, lockUsedAt, near, realized, unprovenFrom, wellFormed, type RouteCheck, type RouteRules } from './markovCheckRoute.ts';

/** The plan in `t` costed at the prices `rules` reads. Never throws on a bad table: it says what is wrong. */
export function recostRoute(t: RouteTable, rules: RouteRules): RouteCheck {
  return { ...recostAll(t, rules), start: rules.startKey };
}

function recostAll(t: RouteTable, rules: RouteRules): RouteCheck {
  const bad = wellFormed(t);
  if (bad) return { ok: false, reason: bad };
  const n = t.keys.length;
  if (t.keys[t.restartIdx] !== rules.startKey) return { ok: false, reason: 'the plan starts from another item' };
  const at = new Map<StateKey, number>();
  t.keys.forEach((k, i) => at.set(k, i));
  // The plan's costs ON ITS DAY: what its offers' keep rules were read off.
  const then = (k: StateKey): number => { const i = at.get(k); return i === undefined ? Infinity : t.value[i]!; };
  const fail = (reason: string, i: number): RouteCheck => ({ ok: false, reason, at: t.keys[i]! });
  const value = Float64Array.from(t.value);
  const actCost = Float64Array.from(t.actCost);
  /** 1 for a state whose cost is worked out again here: a move with its outcomes listed. */
  const live = new Uint8Array(n);
  const bare: number[] = [];
  for (let i = 0; i < n; i++) {
    if ((i & 255) === 0 && rules.deadline !== undefined && Date.now() > rules.deadline) return { ok: false, reason: 'the re-cost ran out of time', inconclusive: true };
    const key = t.keys[i]!;
    const goal = rules.isGoal(key);
    if ((t.goal[i] === 1) !== goal) return fail(goal ? 'a finished item is not marked finished' : 'an unfinished item is marked finished', i);
    const s = rules.decode(key);
    if (goal) { value[i] = rules.finishCost(s); continue; }
    const ai = t.act[i]!;
    if (ai < 0) {
      if (t.value[i] !== Infinity) return fail('an item with no move has a finite cost', i);
      continue;
    }
    if (t.outStart[i + 1] === t.outStart[i]) { bare.push(i); continue; }
    const want = t.actions[ai]!;
    // An Omen of Abyssal Echoes' reroll rule as the plan played it (its bar on its day), at today's reroll price.
    // Published plain, it never threw one back on its day, and does not today.
    const barOf = (a: McAction | undefined) => (a?.currency !== 'desecrate' ? undefined : a.echoes ? rerollLines(t, i) : 'never' as const);
    let r: { readonly dist: ReadonlyMap<StateKey, number>; readonly cost: number };
    if (want.currency === 'lock') {
      // Hinekora's Lock (markovCheckLock.ts): the preview's rule as the plan played it on its day, at today's prices.
      if (!t.lockUsed) return fail('the plan plays Hinekora\'s Lock without its rule', i);
      const got = lockRealized({
        want, find: (a) => findMove(rules, s, a), realize: (def) => realized(def, then, barOf(want.else)),
        used: lockUsedAt(t, i),
      });
      if (typeof got === 'string') return fail(got, i);
      r = got;
    } else {
      const found = findMove(rules, s, want);
      if (!found) return fail(`the plan plays a move this item cannot take (${want.currency})`, i);
      r = realized(found.def, then, barOf(want));
    }
    // The odds the plan plays with: the game's, its decisions as they were. Today's prices may only move its costs.
    let listed = 0;
    for (let e = t.outStart[i]!; e < t.outStart[i + 1]!; e++) {
      const q = r.dist.get(t.keys[t.outTo[e]!]!);
      if (q === undefined || !near(q, t.outProb[e]!, 1e-9)) return fail(`the plan's odds are not the game's at today's prices (${want.currency})`, i);
      listed++;
    }
    let real = 0;
    for (const [k, q] of r.dist) {
      if (q <= 0) continue;
      real++;
      if (!at.has(k)) return fail(`the plan leaves out an outcome (${want.currency})`, i);
    }
    if (real !== listed) return fail(`the plan's outcomes are wrong (${want.currency})`, i);
    actCost[i] = r.cost;
    live[i] = 1;
  }
  const unproven = unprovenFrom(t, bare);
  if (unproven[t.restartIdx] === 1) return { ok: false, reason: 'the plan leaves out the outcomes of a move it plays', at: t.keys[t.restartIdx]! };
  for (let i = 0; i < n; i++) if (unproven[i] === 1) { live[i] = 0; value[i] = NaN; }

  // The plan's costs at today's prices: V = price + Σ odds · V(where it lands), over the plan's own loops.
  // Swept over the whole plan at once, a big plan did not settle in ten minutes (a held Quarterstaff's step 2,
  // 281,104 states with three loops of ~87,000, 2026-11-30). So the plan's chain is solved exactly, loop by loop
  // from the finished items back, as the solver costs a plan (chainByLoops.ts). Starting over would tie every
  // state into one loop through the item it starts over from: that item's cost is held as an unknown P, each
  // state's cost worked out as a + b·P (b: its chance of starting over), and P solved last from its own move.
  const solved = solveLoops(t, live, value, actCost, pivotOf(t, live));
  if (solved !== undefined) return { ok: false, reason: solved };
  const cost = value[t.restartIdx]!;
  if (!Number.isFinite(cost)) return { ok: false, reason: 'the plan\'s cost did not settle at today\'s prices' };
  const list: number[] = [];
  for (let i = 0; i < n; i++) if (unproven[i] === 1) list.push(i);
  return { ok: true, states: n, expectedCost: cost, unproven: list, recost: { value, actCost } };
}

/** The one item the plan starts over from (where its start-over moves land), or -1: none, or more than one. */
function pivotOf(t: RouteTable, live: Uint8Array): number {
  let pivot = -1;
  for (let i = 0; i < t.keys.length; i++) {
    if (live[i] !== 1 || t.actions[t.act[i]!]!.currency !== 'restart') continue;
    for (let e = t.outStart[i]!; e < t.outStart[i + 1]!; e++) {
      const j = t.outTo[e]!;
      if (pivot === -1) pivot = j;
      else if (pivot !== j) return -1;
    }
  }
  return pivot >= 0 && live[pivot] === 1 ? pivot : -1;
}

/**
 * Every live state's cost into `value`, in place: the plan's chain solved exactly, one loop at a time from the
 * finished items back (chainByLoops.ts, as the solver costs a plan), with `pivot` (when ≥ 0) held as the unknown
 * P: once with P's cost 0 (a) and once for the chance of reaching P (b). Returns why it failed, or undefined.
 */
function solveLoops(t: RouteTable, live: Uint8Array, value: Float64Array, actCost: Float64Array, pivot: number): string | undefined {
  const n = t.keys.length;
  const { outStart, outTo, outProb } = t;
  const unknown = new Int32Array(n).fill(-1);
  const ids: number[] = [];
  for (let i = 0; i < n; i++) if (live[i] === 1 && i !== pivot) { unknown[i] = ids.length; ids.push(i); }
  const m = ids.length;
  const start = new Int32Array(m + 1);
  const diag = new Float64Array(m);
  const bc = new Float64Array(m);
  const bq = new Float64Array(m);
  const to: number[] = [];
  const pr: number[] = [];
  for (let r = 0; r < m; r++) {
    const i = ids[r]!;
    start[r] = to.length;
    let stay = 0;
    let c = actCost[i]!;
    let q = 0;
    for (let e = outStart[i]!; e < outStart[i + 1]!; e++) {
      const j = outTo[e]!;
      const p = outProb[e]!;
      if (j === i) stay += p;
      else if (j === pivot) q += p;
      else if (unknown[j]! >= 0) { to.push(unknown[j]!); pr.push(p); }
      else c += p * value[j]!; // a finished item: what finishing there costs
    }
    diag[r] = 1 - stay;
    bc[r] = c;
    bq[r] = q;
  }
  start[m] = to.length;
  const chain = { m, start, to: Int32Array.from(to), p: Float64Array.from(pr), diag };
  const xc = new Float64Array(m);
  if (!kernel().solveByLoops({ ...chain, b: bc }, xc)) return 'the plan\'s cost did not settle at today\'s prices';
  const xq = new Float64Array(m);
  if (pivot >= 0 && !kernel().solveByLoops({ ...chain, b: bq }, xq)) return 'the plan\'s cost did not settle at today\'s prices';
  let P = 0;
  if (pivot >= 0) {
    // P from its own move: P = price + Σ odds · (a + b·P).
    let sa = actCost[pivot]!;
    let sb = 0;
    for (let e = outStart[pivot]!; e < outStart[pivot + 1]!; e++) {
      const j = outTo[e]!;
      const p = outProb[e]!;
      if (j === pivot) sb += p;
      else if (unknown[j]! >= 0) { sa += p * xc[unknown[j]!]!; sb += p * xq[unknown[j]!]!; }
      else sa += p * value[j]!;
    }
    P = sb < 1 ? sa / (1 - sb) : Infinity;
    value[pivot] = P;
  }
  for (let r = 0; r < m; r++) value[ids[r]!] = xc[r]! + xq[r]! * P;
  return undefined;
}
