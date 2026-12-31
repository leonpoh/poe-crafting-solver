// The solve's sweeps in Rust (packages/optimizer-rs/src/solve.rs): value iteration's sweeps, policy iteration's
// improvement pass and the chain `evaluateClosedForm` costs, on the moves (markovMoves.ts) where they are stored, in the
// module's memory (moveMemory.ts). markovFromItem.ts `solveBuilt` hands them over when `rustSolveOn()`; everything else stays in TypeScript.
//
// The same numbers to the last bit: the Rust reads the same rows and odds in the same order. V crosses, copied in before
// each Rust pass and back after one that writes it (`pushV` / `pullV`). An offer's outcome order is kept with its
// destinations and sorted by whoever values the offer next, either side: one copy, so the order is the TypeScript's own
// order whatever ran in between.

import { kernel } from './linearKernel.ts';
import type { MoveStore } from './markovMoves.ts';
import { MAX_ROUNDS, MAX_RULE_ROUNDS } from './markovExactPhaseA.ts';
import { kernelExports } from './rustKernel.ts';
import type { KernelExports } from './rustKernel.ts';
import { improveOnThreads, newSolveGeneration, rustThreadCount } from './rustThreads.ts';

/** `improve`'s `rules` bits (solve.rs `RULE_LOCK`, `RULE_OFFER`): a Lock's frozen rule, an offer's frozen keep rule. */
export const RULE_LOCK = 1;
export const RULE_OFFER = 2;
/** The pass is phase A's instead (push.rs `push_part`). */
const RULE_PUSH = 4;

/** Whether the sweeps run in Rust: `setRustSolve`, else `RUST_SOLVE=0|1` (Node), else the linear solves' choice. */
export function rustSolveOn(): boolean {
  const g = globalThis as { __poeRustSolve?: boolean | undefined; process?: { env?: Record<string, string | undefined> } };
  if (g.__poeRustSolve !== undefined) return g.__poeRustSolve;
  const env = g.process?.env?.RUST_SOLVE;
  if (env === '1' || env === '0') return env === '1';
  return kernel().name === 'rust';
}
/** On, off, or (undefined) following the linear solves' choice again. */
export function setRustSolve(on: boolean | undefined): void {
  (globalThis as { __poeRustSolve?: boolean | undefined }).__poeRustSolve = on;
}
/** How many solves ran their sweeps in Rust (for the tests: a switch that never engages proves nothing). */
export const rustSolveCount = { solves: 0 };

/** `solve_chunk`'s columns of the store (lib.rs). */
const CHUNK_ROWS = 0, CHUNK_HEADS = 1, CHUNK_OUT = 2, CHUNK_ODDS = 3;
const COL_FIRSTS = 1, COL_COUNTS = 2, COL_FAMILIES = 3, COL_GOAL = 4, COL_REACH = 5, COL_REACH_PF = 6;
const COL_FINISH = 7, COL_V = 8, COL_POL = 9, COL_DELTAS = 10, COL_W_START = 11, COL_W_TO = 12, COL_W_PR = 13;
const COL_SELF_W = 14, COL_SPEND = 15, COL_POL_COST = 16, COL_TERM = 17, COL_C = 18, COL_Q = 19, COL_KINDS = 21, COL_BEST = 22;
const COL_NEXT = 23, COL_NEXT_VAL = 24;

/** `evaluateClosedForm`'s frozen chain, as solve.rs `chain` leaves it. */
export interface RustChain {
  readonly start: Int32Array; readonly to: Int32Array; readonly pr: Float64Array;
  readonly selfW: Float64Array; readonly spendOf: Float64Array; readonly cost: Float64Array;
  readonly isTerm: Uint8Array; readonly cOf: Float64Array; readonly qOf: Float64Array;
}

/** One solve in the module. `free` when done; nothing here may be used after. */
export class RustSolve {
  private readonly k: KernelExports;
  private readonly id: number;
  private readonly n: number;
  private freed = false;
  /** This solve's number for the helper threads (rustThreads.ts), whose memos are per solve. */
  private readonly gen = newSolveGeneration();

  private constructor(k: KernelExports, id: number, n: number) {
    this.k = k; this.id = id; this.n = n;
  }

  /**
   * A solve of `moves` where they are, in the module's memory (`moveStore(true)`), with its per-state flags. Undefined where
   * the module cannot take it: a state not held (rebuilt on demand), or moves that live elsewhere.
   */
  static open(
    moves: MoveStore, n: number, goal: Uint8Array, reach: Uint8Array, reachPushForward: Uint8Array, finish: Float64Array,
  ): RustSolve | undefined {
    const firsts = moves.firsts();
    for (let i = 0; i < n; i++) if (firsts[i]! < 0) return undefined;
    const k = kernelExports();
    if (moves.blocks.rows.length === 0 || moves.kernel !== k) return undefined;
    const families = moves.families();
    const id = k.solve_new(n, families.length);
    for (const b of moves.blocks.rows) k.solve_chunk(id, CHUNK_ROWS, b.at, b.length);
    for (const b of moves.blocks.heads) k.solve_chunk(id, CHUNK_HEADS, b.at, b.length);
    for (const b of moves.blocks.out) k.solve_chunk(id, CHUNK_OUT, b.at, b.length);
    for (const b of moves.blocks.odds) k.solve_chunk(id, CHUNK_ODDS, b.at, b.length);
    // A view is made after every call that may allocate, and used before the next.
    new Int32Array(k.memory.buffer, k.solve_ptr(id, COL_FIRSTS, 0), n).set(firsts.subarray(0, n));
    new Int32Array(k.memory.buffer, k.solve_ptr(id, COL_COUNTS, 0), n).set(moves.counts().subarray(0, n));
    new Int32Array(k.memory.buffer, k.solve_ptr(id, COL_FAMILIES, 0), families.length).set(families);
    new Uint8Array(k.memory.buffer, k.solve_ptr(id, COL_GOAL, 0), n).set(goal.subarray(0, n));
    new Uint8Array(k.memory.buffer, k.solve_ptr(id, COL_REACH, 0), n).set(reach.subarray(0, n));
    new Uint8Array(k.memory.buffer, k.solve_ptr(id, COL_REACH_PF, 0), n).set(reachPushForward.subarray(0, n));
    new Float64Array(k.memory.buffer, k.solve_ptr(id, COL_FINISH, 0), n).set(finish.subarray(0, n));
    k.solve_prepare(id);
    rustSolveCount.solves++;
    return new RustSolve(k, id, n);
  }

  private col(which: number): number { return this.k.solve_ptr(this.id, which, 0); }

  /** V into the module. */
  pushV(V: Float64Array): void { new Float64Array(this.k.memory.buffer, this.col(COL_V), this.n).set(V.subarray(0, this.n)); }
  /** The module's V back into `V`. */
  pullV(V: Float64Array): void { V.set(new Float64Array(this.k.memory.buffer, this.col(COL_V), this.n)); }

  /** Up to `max` sweeps from `V` (written back); each one's largest change, the last under `tol` if it settled. */
  sweeps(V: Float64Array, withRestart: boolean, max: number, tol: number, hasLock: boolean): Float64Array {
    this.pushV(V);
    const done = this.k.solve_sweeps(this.id, withRestart ? 1 : 0, max, tol, hasLock ? 1 : 0);
    this.pullV(V);
    return new Float64Array(this.k.memory.buffer, this.col(COL_DELTAS), done).slice();
  }

  /** Policy improvement of `pol` (written back) against `V`; how many states changed. `rules`: `RULE_LOCK | RULE_OFFER`,
   *  which frozen rules count as a change where reading them afresh is worth more (markovFromItem.ts `staleRule`). */
  improve(V: Float64Array, pol: Int32Array, keepTies: boolean, rules: number): number {
    this.pushV(V);
    new Int32Array(this.k.memory.buffer, this.col(COL_POL), this.n).set(pol.subarray(0, this.n));
    // On several threads where there are helpers: each takes a run of states, the same answer to the bit.
    const changed = (rustThreadCount() > 1 ? improveOnThreads(this.id, this.gen, keepTies, rules) : undefined)
      ?? this.k.solve_improve(this.id, keepTies ? 1 : 0, rules);
    pol.set(new Int32Array(this.k.memory.buffer, this.col(COL_POL), this.n));
    return changed;
  }

  /**
   * Every state's best move and its runner-up of another kind against `V` (markovFromItem.ts `bestTwo`), `kinds` a number
   * per action (`MoveStore.action`'s order), the same for two actions of one kind. A state's moves are valued by nobody
   * else, so valuing every state before the plan is read out gives what valuing each as it is read gave.
   */
  bestTwo(V: Float64Array, kinds: Int32Array): { readonly best: Int32Array; readonly next: Int32Array; readonly nextVal: Float64Array } {
    this.pushV(V);
    new Int32Array(this.k.memory.buffer, this.k.solve_ptr(this.id, COL_KINDS, kinds.length), kinds.length).set(kinds);
    this.k.solve_best_two(this.id);
    const mem = this.k.memory.buffer, n = this.n;
    return {
      best: new Int32Array(mem, this.col(COL_BEST), n).slice(),
      next: new Int32Array(mem, this.col(COL_NEXT), n).slice(),
      nextVal: new Float64Array(mem, this.col(COL_NEXT_VAL), n).slice(),
    };
  }

  /** `pol`'s frozen chain against `V`. */
  chain(V: Float64Array, pol: Int32Array): RustChain {
    this.pushV(V);
    const n = this.n;
    new Int32Array(this.k.memory.buffer, this.col(COL_POL), n).set(pol.subarray(0, n));
    const e = this.k.solve_chain(this.id);
    const mem = this.k.memory.buffer;
    // `slice`: copies, so the module's next pass cannot move them.
    return {
      start: new Int32Array(mem, this.col(COL_W_START), n + 1).slice(),
      to: new Int32Array(mem, this.col(COL_W_TO), e).slice(),
      pr: new Float64Array(mem, this.col(COL_W_PR), e).slice(),
      selfW: new Float64Array(mem, this.col(COL_SELF_W), n).slice(),
      spendOf: new Float64Array(mem, this.col(COL_SPEND), n).slice(),
      cost: new Float64Array(mem, this.col(COL_POL_COST), n).slice(),
      isTerm: new Uint8Array(mem, this.col(COL_TERM), n).slice(),
      cOf: new Float64Array(mem, this.col(COL_C), n).slice(),
      qOf: new Float64Array(mem, this.col(COL_Q), n).slice(),
    };
  }

  /**
   * `pol` costed exactly against `V` (markovFromItem.ts `evaluateClosedForm`, every loop solved), `restart` the state a
   * start over lands on: true with its values in `V`, false where it has no finite value; undefined where its loops could
   * not be solved here, for the caller to cost it otherwise. `V` changes only on true.
   */
  evaluate(V: Float64Array, pol: Int32Array, restart: number): boolean | undefined {
    this.pushV(V);
    new Int32Array(this.k.memory.buffer, this.col(COL_POL), this.n).set(pol.subarray(0, this.n));
    const answer = this.k.solve_evaluate(this.id, restart);
    if (answer === 2) return undefined;
    if (answer === 1) this.pullV(V);
    return answer === 1;
  }

  /**
   * markovExactPhaseA.ts `solvePushForwardExactly` on the module's moves (push.rs), its answer to the last bit: true with
   * the values in `V`; false where it does not apply, for the caller to sweep from the start (`V` is then as it was).
   */
  pushForward(V: Float64Array, o: { readonly startPolicy?: Int32Array; readonly deadline: number; onRound?(round: number): void }): boolean {
    this.pushV(V);
    if (o.startPolicy) new Int32Array(this.k.memory.buffer, this.col(COL_POL), this.n).set(o.startPolicy.subarray(0, this.n));
    if (this.k.solve_push_start(this.id, o.startPolicy ? 1 : 0) !== 1) return false;
    let ruleRounds = 0;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      if (o.deadline !== Infinity && Date.now() > o.deadline) return false;
      const costed = this.k.solve_push_cost(this.id);
      if (costed === 0) return false;
      if (costed === 2) { round--; continue; } // the start handed in was dropped, once, for the layered one
      o.onRound?.(round);
      const switched = (rustThreadCount() > 1 ? improveOnThreads(this.id, this.gen, false, RULE_PUSH) : undefined)
        ?? this.k.solve_improve(this.id, 0, RULE_PUSH);
      const staleRules = this.k.solve_push_stale(this.id) === 1;
      ruleRounds = switched > 0 ? 0 : ruleRounds + 1;
      if (switched === 0 && (!staleRules || ruleRounds > MAX_RULE_ROUNDS)) { this.pullV(V); return true; }
    }
    return false;
  }

  /** `heuristicPolicy`: a new policy, `start` the state a restart lands on. */
  heuristic(start: number): Int32Array {
    this.k.solve_heuristic(this.id, start);
    return new Int32Array(this.k.memory.buffer, this.col(COL_POL), this.n).slice();
  }

  /** Lets the solve go; the moves stay, their holder's (`MoveStore.release`). */
  free(): void {
    if (this.freed) return;
    this.freed = true;
    this.k.solve_free(this.id);
  }
}
