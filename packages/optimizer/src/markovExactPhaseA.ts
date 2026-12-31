// Phase A of the true-cost solve — the craft with no start-over — solved EXACTLY by policy iteration,
// instead of by value-iteration sweeps (markovFromItem.ts wires it in; see the MDP section of
// docs/engineering-notes.md).
//
// Why: phase A was 92–98% of a slow solve, and not because the lattice is big. A three-prefix Wand from
// white is 233 states, and value iteration took 3,384,448 sweeps (101.8 s) to settle on it, because some
// loops in the craft — Chaos rerolls that rarely land the target — pass on only a sliver of value per
// sweep. Policy iteration does not sweep at all: it costs a whole plan at once with one linear solve, then
// improves it, and is done when the plan stops changing — 7 to 10 rounds on every craft measured
// (2026-11-17): that Wand in 0.03 s, a five-mod T2 Wand's 218.9 s phase A in 1.7 s, the same cost to
// every digit printed.
//
// It is only safe from a PROPER plan (one that finishes the craft for sure), and positive costs keep
// every improvement proper. The proper plan comes free from the reachability check: a state joins the
// set that can finish in the layer where some action keeps every outcome inside the set and touches a
// state already in it — that action, taken in every state, finishes the craft almost surely.
//
// A plan is costed one loop of its chain at a time (chainByLoops.ts): small loops dense, big ones sparse, so
// memory grows with the craft, not its square, and no craft is too big for it (2026-11-18: a six-mod held
// Wand, 15,552 states with a 12,794-state loop, exact in 34 s where the sweeps never settled in 18 minutes).
// A free move could loop for nothing, where improvement can stop being proper; one that lands only where every move is
// paid cannot (`freeMovesPass`), as a bone on a full item's second half does (`McState.pend`, 2026-12-26: refusing it put
// every held item with a bone back on the sweeps, 1.6 s to 7.5 s on a pair of boots).
// On a free move that could loop, a singular loop or one the sparse solve
// cannot settle, this returns false and the caller runs value iteration exactly as before.

// packages/optimizer-rs/src/push.rs is this function in Rust, bit for bit, on the moves the module holds; a change to one
// is made to both (rustPush.test.ts compares them).

import type { LoopStats } from './chainByLoops.ts';
import { kernel } from './linearKernel.ts';

/**
 * The compiled moves as this solve reads them (`MoveStore`, markovMoves.ts): state i's are the moves
 * `firstOf(i)` to `firstOf(i) + countOf(i) - 1`, each read by its number `m`. A state's numbers hold only
 * until the next state's moves are asked for (a state rebuilt on read), so each is read in one go.
 */
export interface ExactMoves {
  readonly firstOf: (i: number) => number;
  readonly countOf: (i: number) => number;
  readonly cost: (m: number) => number;
  /** P(the move leaves the state unchanged), hoisted out of its outcomes; 0 for an offer. */
  readonly selfProb: (m: number) => number;
  readonly isRestart: (m: number) => boolean;
  /** Draws shown, of which the player keeps the best; 1 for an ordinary move. */
  readonly offer: (m: number) => number;
  /** Its outcome count: `to(m, j)` and `prob(m, j)` for j under it. */
  readonly len: (m: number) => number;
  readonly to: (m: number, j: number) => number;
  readonly prob: (m: number, j: number) => number;
}

/**
 * The largest chain a sent plan is CHECKED on with one dense solve (`MarkovOptions.seedOnly`): 512 MB of
 * matrix, the maintainer's memory cap (2026-11-17). Phase A itself has no cap (chainByLoops.ts).
 */
export const EXACT_PHASE_A_MAX_STATES = 8_000;

/**
 * How many sweeps phase A gets before it is solved exactly: 2,000, where most crafts settle and keep
 * exactly the answer they always had. It grew with the chain while each round was one dense solve
 * (m³/3); a round solved loop by loop measured 0.1–0.2 s even at 15,552 states (2026-11-18), so a slow
 * craft no longer pays sweeps to break even.
 */
export const SWEEPS_BEFORE_EXACT = 2_000;

export interface PushForwardChain {
  readonly n: number;
  readonly moves: ExactMoves;
  readonly isGoal: Uint8Array;
  /** What finishing at a goal costs (0 unless the craft fills its free slots on finishing). */
  readonly finishCost: Float64Array;
  /** States phase A can finish from (`canFinish` without restart); every other one stays at Infinity. */
  readonly canFinish: Uint8Array;
  /** Written: the exact push-forward value of every state that can finish, on success. */
  readonly V: Float64Array;
  /** Move `m`'s value against `V` as it stands — the same function the sweeps use. */
  valueOf(m: number): number;
  /**
   * An offer's keep-weights frozen at `V` as it stands, written into `w` (indexed like its outcomes); returns
   * the expected reroll spend. The ordering is part of the plan while it is costed, as in the closed form.
   */
  freeze(m: number, w: Float64Array): number;
  /**
   * A Hinekora's Lock move (`offer` 0) frozen at `V` as it stands, played at state `i`: the outcomes it reaches
   * with their odds (none of them `i`), the share returning to `i`, and what one play spends (markovLock.ts).
   */
  lockRow?(i: number, m: number): { readonly to: readonly number[]; readonly p: readonly number[]; readonly self: number; readonly cost: number; readonly spend: number };
  /** Wall-clock deadline (ms since epoch), checked between rounds. */
  readonly deadline: number;
  /**
   * A plan to start from, when given: the move index to play at each state, or −1 for "no idea". Another
   * solve's plan lifted onto this lattice (the gated second solve, markovGate.ts). Where it has no move,
   * or where the mix turns out not to be proper, the plan built layer by layer stands in.
   */
  readonly startPolicy?: Int32Array;
  /** Called after each round, for the progress bar. */
  onRound?(round: number): void;
  /** Written after each round, when given: how the plan's chain split into loops (for measuring). */
  readonly stats?: LoopStats;
}

/** Improvement rounds before giving up. Measured 7–10; this is a runaway guard, not a budget. */
export const MAX_ROUNDS = 100;

/**
 * Rounds in a row spent only on offers' keep rules, no move changed, before the plan is taken as it stands. Measured at
 * most 2; a guard, since a loop solved to a tolerance could swap two outcomes of all but equal worth for ever.
 */
export const MAX_RULE_ROUNDS = 10;

/** Whether no free move can loop for nothing: each lands only on states whose every move is paid (see the header). */
function freeMovesPass({ moves }: PushForwardChain, states: readonly number[], free: Uint8Array): boolean {
  for (const i of states) {
    if (free[i] !== 1) continue;
    const f = moves.firstOf(i);
    for (let m = f, mEnd = f + moves.countOf(i); m < mEnd; m++) {
      if (moves.isRestart(m) || moves.cost(m) > 0) continue;
      if (moves.offer(m) <= 1 && moves.selfProb(m) > 0) return false;
      for (let j = 0, K = moves.len(m); j < K; j++) if (free[moves.to(m, j)] === 1) return false;
    }
  }
  return true;
}

/**
 * Solve phase A exactly. True when `V` holds the exact push-forward optimum; false when this method does
 * not apply (too many states, a free move, no proper plan, a singular chain, the clock) — the caller then
 * resets `V` and sweeps as it always did.
 */
export function solvePushForwardExactly(c: PushForwardChain): boolean {
  const { n, moves, isGoal, finishCost, canFinish, V } = c;
  const row = new Int32Array(n).fill(-1);
  const states: number[] = [];
  for (let i = 0; i < n; i++) {
    if (isGoal[i] === 1 || canFinish[i] !== 1) continue;
    row[i] = states.length;
    states.push(i);
  }
  const M = states.length;
  if (M === 0) return false;
  let widest = 0;
  const free = new Uint8Array(n); // states with a free move
  for (const i of states) {
    const f = moves.firstOf(i);
    for (let m = f, mEnd = f + moves.countOf(i); m < mEnd; m++) {
      if (!moves.isRestart(m) && !(moves.cost(m) > 0)) free[i] = 1;
      if (moves.len(m) > widest) widest = moves.len(m);
    }
  }
  if (!freeMovesPass(c, states, free)) return false;

  /** Whether every state reaches a goal under `p`, walking the plan's edges back from the goals. */
  const finishesUnder = (p: Int32Array): boolean => {
    const into: number[][] = Array.from({ length: n }, () => []);
    for (const i of states) {
      const m = moves.firstOf(i) + p[i]!;
      const offer = moves.offer(m) > 1;
      for (let j = 0, K = moves.len(m); j < K; j++) {
        const t = moves.to(m, j);
        if (moves.prob(m, j) > 0 || offer) {
          if (canFinish[t] !== 1) return false; // a dead end the plan can walk into
          into[t]!.push(i);
        }
      }
    }
    const ok = new Uint8Array(n);
    const stack: number[] = [];
    for (let i = 0; i < n; i++) if (isGoal[i] === 1) { ok[i] = 1; stack.push(i); }
    while (stack.length > 0) {
      const t = stack.pop()!;
      for (const i of into[t]!) if (ok[i] === 0) { ok[i] = 1; stack.push(i); }
    }
    return states.every((i) => ok[i] === 1);
  };

  // The proper starting plan, layer by layer back from the goal.
  const pol = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (isGoal[i] === 1 && canFinish[i] === 1) done[i] = 1;
  for (let grew = true; grew;) {
    const layer: number[] = [];
    for (const i of states) {
      if (done[i] === 1) continue;
      const f = moves.firstOf(i);
      for (let k = 0, count = moves.countOf(i); k < count; k++) {
        const m = f + k;
        if (moves.isRestart(m) || (moves.offer(m) <= 1 && moves.selfProb(m) >= 1 - 1e-12)) continue;
        let escapes = false;
        let touches = false;
        for (let j = 0, K = moves.len(m); j < K; j++) {
          const t = moves.to(m, j);
          if (canFinish[t] !== 1) { escapes = true; break; }
          if (done[t] === 1) touches = true;
        }
        if (!escapes && touches) { pol[i] = k; layer.push(i); break; }
      }
    }
    for (const i of layer) done[i] = 1;
    grew = layer.length > 0;
  }
  for (const i of states) if (pol[i]! < 0) return false; // `canFinish` promised a plan; never seen
  const layered = c.startPolicy ? pol.slice() : pol;
  let warm = false;
  if (c.startPolicy) {
    for (const i of states) {
      const k = c.startPolicy[i]!;
      if (k >= 0 && k < moves.countOf(i) && !moves.isRestart(moves.firstOf(i) + k)) { pol[i] = k; warm = true; }
    }
    // Only a PROPER start: every state must reach a goal under it. One that loops forever somewhere is not
    // costed at all (the loop-by-loop solve has nothing to solve there); the layered plan stands in.
    if (warm && !finishesUnder(pol)) { pol.set(layered); warm = false; }
  }

  const w = new Float64Array(widest);
  const start = new Int32Array(M + 1);
  const diag = new Float64Array(M);
  const b = new Float64Array(M);
  const x = new Float64Array(M);
  let to = new Int32Array(0);
  let pt = new Float64Array(0);
  let ruleRounds = 0;
  /**
   * Whether offer `m`, played at `states[r]`, would keep otherwise read afresh than the row it was just costed with. Its
   * value alone can't tell: a big loop is solved to a tolerance, so a fresh reading of the SAME rule differs in the last
   * digits, and the plan would be costed again for ever (a 69,490-state Quarterstaff, one item 2.8e-11 off, 2026-12-23).
   */
  const keepsOtherwise = (r: number, m: number): boolean => {
    c.freeze(m, w);
    let e = start[r]!;
    for (let j = 0, K = moves.len(m); j < K; j++) {
      if (w[j] === 0 || isGoal[moves.to(m, j)] === 1) continue;
      if (e >= start[r + 1]! || to[e] !== row[moves.to(m, j)] || pt[e] !== w[j]) return true;
      e++;
    }
    return e !== start[r + 1]!;
  };
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (c.deadline !== Infinity && Date.now() > c.deadline) return false;
    // Cost the plan: (1 − self)·V(s) − Σ p·V(t) = cost + spend + Σ p·finish(goal), as the plan's
    // transitions (proportional to the chain), solved a loop at a time (chainByLoops.ts).
    let edges = 0;
    // A Lock move's row reads its state's other moves: worked out once per round, before the rows are laid.
    const locked = new Map<number, ReturnType<NonNullable<typeof c.lockRow>>>();
    for (const i of states) {
      const m = moves.firstOf(i) + pol[i]!;
      if (moves.offer(m) === 0 && c.lockRow) { const r = c.lockRow(i, m); locked.set(i, r); edges += r.to.length; }
      else edges += moves.len(m);
    }
    if (to.length < edges) { to = new Int32Array(edges); pt = new Float64Array(edges); }
    let e = 0;
    for (let r = 0; r < M; r++) {
      const i = states[r]!;
      const m = moves.firstOf(i) + pol[i]!;
      const lock = locked.get(i);
      if (lock) {
        start[r] = e;
        diag[r] = 1 - lock.self;
        b[r] = lock.cost + lock.spend;
        for (let j = 0; j < lock.to.length; j++) {
          const t = lock.to[j]!, p = lock.p[j]!;
          if (p === 0) continue;
          if (isGoal[t] === 1) b[r] = b[r]! + p * finishCost[t]!;
          else if (row[t]! >= 0) { to[e] = row[t]!; pt[e] = p; e++; }
          else { e = -1; break; }
        }
        if (e < 0) break;
        continue;
      }
      const offer = moves.offer(m) > 1;
      let spend = 0;
      if (offer) spend = c.freeze(m, w);
      start[r] = e;
      diag[r] = 1 - (offer ? 0 : moves.selfProb(m));
      b[r] = moves.cost(m) + spend;
      for (let j = 0, K = moves.len(m); j < K; j++) {
        const t = moves.to(m, j);
        const p = offer ? w[j]! : moves.prob(m, j);
        if (p === 0) continue;
        if (isGoal[t] === 1) b[r] = b[r]! + p * finishCost[t]!;
        else if (row[t]! >= 0) { to[e] = row[t]!; pt[e] = p; e++; }
        else { e = -1; break; } // the plan can reach a dead end: not proper
      }
      if (e < 0) break;
    }
    start[M] = Math.max(e, 0);
    if (e < 0 || !kernel().solveByLoops({ m: M, start, to, p: pt, diag, b }, x, c.stats)) {
      // A warm plan that does not cost (not proper) is dropped, once, for the layered one.
      if (!warm) return false;
      pol.set(layered);
      warm = false;
      round--;
      continue;
    }
    warm = false; // costed: from here on it is an ordinary plan
    // Every move costs something, so no state can cost less than nothing. A negative or non-finite value is a solve
    // gone wrong (an ill-conditioned loop: a held Absent Amulet's fracture-first step 2 read −6.6e17 ex at one day's
    // prices, 2026-12-07, src/lib/fractureNegative.test.ts): not this method's chain, so the sweeps take it.
    for (let r = 0; r < M; r++) if (!(x[r]! >= 0) || !Number.isFinite(x[r]!)) return false;
    for (let r = 0; r < M; r++) V[states[r]!] = x[r]!;
    for (let i = 0; i < n; i++) if (isGoal[i] === 1) V[i] = finishCost[i]!;
    c.onRound?.(round);
    // Improve: switch only on a strict gain beyond rounding, so the loop ends.
    let switched = false;
    let staleRules = false;
    for (let r = 0; r < M; r++) {
      const i = states[r]!;
      const f = moves.firstOf(i);
      let best = c.valueOf(f + pol[i]!);
      let bestK = pol[i]!;
      for (let k = 0, count = moves.countOf(i); k < count; k++) {
        if (k === bestK || moves.isRestart(f + k)) continue;
        const v = c.valueOf(f + k);
        if (v < best - 1e-12 * Math.abs(best)) { best = v; bestK = k; }
      }
      if (bestK !== pol[i]) { pol[i] = bestK; switched = true; }
      // A Lock's own rule (which previews it uses, its fallback) and an offer's (which of a Desecration's three to keep)
      // are frozen while the plan is costed: where reading them afresh is worth more, cost the plan again with them, as a
      // change of move would be. (The offer half was missing until 2026-12-23: a value could stay a rule behind.)
      else if (best < V[i]! - 1e-12 * Math.abs(V[i]!)) {
        if (locked.has(i)) switched = true;
        else if (!staleRules && moves.offer(f + bestK) > 1 && keepsOtherwise(r, f + bestK)) staleRules = true;
      }
    }
    ruleRounds = switched ? 0 : ruleRounds + 1;
    if (!switched && (!staleRules || ruleRounds > MAX_RULE_ROUNDS)) return true;
  }
  return false;
}
