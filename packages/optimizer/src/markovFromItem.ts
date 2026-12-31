// The true expected cost, as a Markov Decision Process. The step planners (optimize.ts, fromItem.ts)
// price a FIXED sequence and restart on the first miss; a real miss leaves a worse item you can keep
// working on — an Annulment removes a uniformly random mod — and buying the item again is never free.
// Here the actual stochastic process is modelled: states of the item, actions with their real pool
// weights, and the minimum expected cost with the policy that achieves it. Starting over is one of the
// actions when the caller prices a base (`restartCost`), so the policy restarts only where that is cheaper.
//
// This file is the ORCHESTRATION: resolve the targets, enumerate the lattice, solve it, and walk the
// optimal policy into a graph. It stands on —
//   • markovState.ts    — what a state IS (present / blocked / junk per side / desecration flag / rarity)
//   • markovActions.ts  — what you can DO from a state, what it costs, and where it lands you
//   • markovSymmetry.ts — merging and canonicalising interchangeable targets
//   • markovRoute.ts    — reading the policy as a route and a graph
//
// THE SOLVE: phase A is value iteration without restart, from 0; phase B adds restart and starts from
// phase A's values, by value iteration or (the app's default) policy iteration with each policy costed in
// closed form. Dead states are found first (`canFinish`, markovReach.ts) and pinned at Infinity. `bound` says whether the
// number is exact, a floor or a ceiling. docs/ALGORITHM.md has the whole account.
//
// WHAT IT APPROXIMATES OR LEAVES OUT:
//   • The lattice counts junk, never WHICH junk, so a junk mod's family is taken out of the next roll's
//     pool on average (`junkFamilies`, mean-field) rather than exactly: within 2% of the replay on the 18
//     crafts measured (TODO 23, 2026-09-24).
//   • The Omen of Whittling removes the lowest-LEVEL mod, and the state keeps only how many junk mods sit
//     below every target's level (`lo`), so where it cannot tell it reads the removal cautiously: a target
//     goes (markovWhittle.ts). It also plays Erasure, Greater Exaltation and Alchemy (2026-11-18).

import type { ItemBase, ItemState, PatchData } from '../../engine/src/types.ts';
import { ALLOWED_PREFIX_MOD, ALLOWED_SUFFIX_MOD, comesFractured, markFractured } from '../../engine/src/comesFractured.ts';
import { excluded, familiesOf, modTierWeight, resolveMod } from '../../engine/src/pool.ts';
import { bossOmenAllowed, essenceRivals, isEssenceMod } from '../../engine/src/probability.ts';
import { limitsOf } from '../../engine/src/item.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { ECHOES_OMEN, pricesForBase } from './cost.ts';
import type { TierTarget } from './optimize.ts';
import type { Spare } from './slots.ts';
import { NO_SPARE, copiesIn, needOf, slotIndexGroups } from './slots.ts';
import { atomBlock, exactKeep, offerTail, settleOffer, type Settled, WEIGHTED_POOL } from './markovOffer.ts';
import { KeepShared } from './markovKeepShared.ts';

/** Weighted offers whose keep weights are remembered between sweeps (`keepWeights`): ~150 bytes each. */
const KEEP_CACHE = 200_000;
/** Keep weights remembered by their inputs (odds block and order), shared by every move that reads them: ~250 bytes
 *  each (a held 4-mod Boots kept 54,015, 2026-12-04). */
const KEEP_SHARED = 100_000;
import { kernel } from './linearKernel.ts';
import { movesTap } from './markovMovesTap.ts';

/**
 * The most states a solve with the gated moves (the Omen of Whittling, the Fracturing Orb) may REACH. With a
 * level bucket per blocked position (`blockedLowOf`), past it, or once the buckets' moves outgrow the budget,
 * the craft is solved without the buckets, never whittling beside an off-tier mod, and the answer says so
 * (`offTierUntracked`). Without them, past it the solve gives up (`tooBig`) and the gate keeps the plan
 * without those moves, which says so (`gatedTooBig`): a held Quarterstaff wanting four tier 1 suffixes
 * reached 1.7M states in 13 minutes and was still growing, its moves rebuilt on every read (2026-11-18).
 * The biggest craft measured with the moves, a fractured crit Bow, reaches 236,563. At 500k that Quarterstaff
 * gives up in 218 s at a 961 MB heap; at 1M it took 469 s and 1.7 GB, past what a browser page holds.
 */
export const REACHED_STATE_CAP = 500_000;

/**
 * The most bytes of compiled moves a solve holds; the moves of states past it are rebuilt when read. Counted
 * as markovMoves.ts says (`MOVE_BYTES`). The held 5 of 6 T1 Wand with off-tier levels (136,608 states, 1.71M
 * moves, 24.8M outcomes over 5.6M distinct odds) counted ~555 MB and peaked at a 640 MB heap (2026-11-18), when a
 * move was an object with typed-array views of its own. As rows of packed arrays (2026-11-19) the same moves count
 * 246 MB, and the solve's heap plus array buffers measured 302 MB after a forced GC (843 MB before). Under the old
 * count 600 MB sent a crit
 * Bow from white weighing both gated moves to the untracked fallback (its moves counted ~622 MB: 4,870,645 against
 * 4,329,920 tracked), so it is 1.5 GB since 2026-11-19, the maintainer's call: a Chromium worker held 6M
 * move-shaped objects over 2.4 GB of typed arrays and kept going. The heavy gated solve runs alone on the page
 * (src/simple/parallel.ts), which is what makes room for it.
 */
export const MOVE_BYTE_BUDGET = 1_500_000_000;

/**
 * Past this many bytes of held moves a solve is BIG: the page runs it alone (`onBigSolve`, src/simple/parallel.ts
 * `runInLanes`). One step of a twelve-mod amulet held ~2.3 GB in its Chrome tab, and with the page's other steps
 * beside it the tab passed 3 GB and a player's Chrome died with "Aw, Snap!" every time (2026-12-16). It decides only
 * WHEN a step runs, never what it answers.
 */
export const BIG_SOLVE_BYTES = 300_000_000;
/**
 * What a built lattice holds per state besides its moves, in bytes: its key, its entry in the index of keys, its
 * place in the sets and columns over states. Measured 2026-12-19 on a held amulet's step 2 with the Fracturing Orb:
 * each kept piece of 2.4M states grew the heap ~0.43 GB besides its 0.2 GB of moves (~180 bytes a state). Kept
 * builds were counted by their moves alone, so a split kept ten such pieces under its 1 GB budget and held ~4.5 GB.
 */
export const BUILT_STATE_BYTES = 180;
/** `listener` is told once per lattice build when its held moves pass `bytes`; the solve worker sets it (engine.worker.ts). */
export const bigSolve: { listener: (() => void) | undefined; bytes: number } = { listener: undefined, bytes: BIG_SOLVE_BYTES };
import { StateBytes, StateInts, canonFor, float64List, int32List, type PlanNext } from './markovStateTables.ts';
import type { MoveIn, MoveStore } from './markovMoves.ts';
import * as movesModule from './markovMoves.ts';
// The row layout copied into this module's own constants, once: the test runner's module transform reads
// every imported binding through a getter, which in the sweeps below doubled a solve's time (2026-11-19).
const {
  F_COST, F_REROLL, F_SELF, F_STRIDE, HEAD_MASK, HEAD_SHIFT, I_LEN, I_OFFER, I_POOL, I_PROB, I_PROB_CHUNK, I_STRIDE,
  LOCK_OFFER, MOVE_MASK, MOVE_SHIFT, moveStore, OUT_MASK, OUT_SHIFT, R_HEAD, R_STRIDE, R_TO,
} = movesModule;
import { EXACT_PHASE_A_MAX_STATES, SWEEPS_BEFORE_EXACT, solvePushForwardExactly } from './markovExactPhaseA.ts';
import type { ResolvedCandidate } from './markovSymmetry.ts';
import {
  canonicalFilterFor, copyMasksOf, encoderFor, familiesOfTarget, mergeSlots, permutationClasses, slotMasksOf,
} from './markovSymmetry.ts';
import type { ActionDef, McAction } from './markovActions.ts';
import { CONTEMPT_TARGET, actionCostOf, createActionSpace } from './markovActions.ts';
import { rustMovesOn, rustShadow } from './rustSpace.ts';
import type { RustMoves } from './rustProgram.ts';
import { RULE_LOCK, RULE_OFFER, RustSolve, rustSolveOn } from './rustSolve.ts';
import { catalystFills } from './markovCatalyst.ts';
import { fluxRoute } from './flux.ts';
import { CATALYST_BY_ID, maxQualityOf, takesCatalysts } from '../../engine/src/quality.ts';
import { checkRoute, checkRouteAxes, type RouteCheck } from './markovCheckRoute.ts';
import { recostRoute } from './markovRecostRoute.ts';
import { sideRolls } from './markovRolls.ts';
import { playRoute, playedAs } from './markovPlayRoute.ts';
import type { McState, McTarget, StateKey, McRarity } from './markovState.ts';
import {
  FLAG_NONE, FRAC_MULTI, FRAC_MULTI_DEAD, FRAC_NONE, lockedTargets, bit, classifyStart, decodeState, encodeState, fracturedVariants, isLowVariant, prefUsed, sufUsed, tracksBlocked,
  emotionPairsOf, enumerateStates, fracJunkSide, has, isAccepting, popcount, representative, secondCopies, sideIndexOf, withFrac, withoutMark, isPend,
} from './markovState.ts';
import { abyssMarkOf, heldMarkOf, wantedMarkOf } from './markovAbyss.ts';
import { Landings } from './markovLandings.ts';
import type { PolicyEdge, PolicyNode, RouteTable } from './markovRoute.ts';
import { flagFieldsOf, rerollLines, routeWalk } from './markovRoute.ts';
import { pruneRoutes } from './markovRoutePrune.ts';
import type { Holding } from './markovStarts.ts';
import { startCandidates } from './markovStarts.ts';
import type { ReplayOptions, ReplayReport } from './markovReplay.ts';
import { replayPolicy } from './markovReplay.ts';
import { resolveSiblings } from './markovSiblings.ts';
import { projectPlan, type PlanSeed } from './markovSeed.ts';
import { SeedMemo } from './markovSeedMemo.ts';
import { ReachMemo } from './markovReachMemo.ts';
import { fractureOffered } from './markovFracture.ts';
import { bloodmarksOffered, forgemarksOffered, fractureAxisMove } from './markovForgemark.ts';
import { lockOffered, lockUses, lockValueOf, lockWorth } from './markovLock.ts';
import { fracCodeOf, solveSplitAtFracture, type PieceRunnerFactory, type SplitCraft } from './markovSplit.ts';
import { endlessStates } from './markovEndless.ts';
import { canFinish } from './markovReach.ts';
import { copyMoves, type CopyScratch, type PriorBuilds, type PriorMoves } from './markovPriorMoves.ts';
import { withGatedMoves } from './markovGate.ts';
import type { Envelope } from './markovEnvelope.ts';
import { liveBuckets, whittleFloorOf, whittleOffered } from './markovWhittle.ts';
import { whittleBeats, whittleCheckOn } from './markovWhittleCheck.ts';
import { reasonInWords } from './reasonWords.ts';

// The action vocabulary is this module's public face too — callers (the facade, the UI, tests) import
// it from here rather than reaching into markovActions.ts. So are the route's shapes, which live beside
// the walk that builds them (markovRoute.ts).
export type { McAction, ExaltStrength } from './markovActions.ts';
export { actionCostOf } from './markovActions.ts';
export type { PolicyEdge, PolicyNode, RouteTable } from './markovRoute.ts';
export type { Holding } from './markovStarts.ts';
export type { ReplayOptions, ReplayReport, ReplayResult, WatchMod } from './markovReplay.ts';


export interface MarkovResult {
  /** Minimum expected cost (exalt-equivalents) to reach the target under the optimal policy. */
  readonly expectedCost: number;
  /** False when a target mod can't be rolled at all (ungettable at this item level) — cost is ∞. */
  readonly feasible: boolean;
  readonly reason?: string;
  /**
   * Set when there is no number because the solve ran out of clock or sweeps before it had one — the
   * one failure a higher Search effort can fix, since both limits rise with it. Every other `reason` is
   * about the target itself, and trying harder changes nothing.
   */
  readonly stoppedEarly?: true;
  /**
   * Whether a Desecration was in the model, and why. `required`: the craft needs a bone — a desecrated
   * target, or a carved mod already on the item. `optional`: only a priced bone put it there, so the same
   * craft can also be planned without one (`markovBoneFree.ts`). Absent: no Desecration in play.
   */
  readonly bones?: 'optional' | 'required';
  /**
   * The answer is the exact cost of the best plan WITHOUT Desecration, given because the solve with it
   * ran out — a ceiling on the craft with bones, which can only make it cheaper (`markovBoneFree.ts`).
   * `bound` is then `upper`.
   */
  readonly withoutBones?: true;
  /**
   * Whether value iteration actually reached `tolerance`, or gave up at `maxIters`.
   *
   * This is NOT a detail: an unconverged `expectedCost` is a bound, not an estimate. Which bound is
   * `bound`'s job — read that, don't assume. It happens for real: an untargeted armour desecration
   * lands one specific mod about 1 in 121,510 times, and VI's convergence rate is governed by exactly
   * that probability, so it exhausts all 100k sweeps.
   */
  readonly converged: boolean;
  /**
   * Which side of the truth `expectedCost` falls on — the caller renders "x", "≥ x" or "≤ x" from it.
   *
   * Not derivable from `converged`, because the two solve modes truncate in OPPOSITE directions and
   * getting that backwards prints the most precise-looking wrong figure in the app:
   *   • `exact`  — VI reached `tolerance`.
   *   • `lower`  — a push-forward solve (no `restartCost`) that ran out. VI 0-initialises and CLIMBS,
   *                so the true cost is at least this and may be far more.
   *   • `upper`  — a restart-enabled solve that ran out. It seeds from a proper policy's value and
   *                DESCENDS, so the true cost is at most this. See the two-phase note at the solver.
   * Meaningful only when `feasible`.
   */
  readonly bound: 'exact' | 'lower' | 'upper';
  /** Reachable states under the optimal policy (the graph's squares), start first. */
  readonly nodes: readonly PolicyNode[];
  /** Policy transitions (the graph's arrows). */
  readonly edges: readonly PolicyEdge[];
  /** Optimal action for EVERY non-goal state (key → action), for simulation/validation. */
  readonly policy: ReadonlyMap<string, McAction>;
  /**
   * What this same craft would cost starting from a BARE item of the start's rarity — none of the
   * targets, no junk. The zero point `expectedCost` is progress against.
   *
   * **Free.** The solve already computes V for every state in the lattice, and the bare state is one
   * of them; this reads it out rather than solving anything twice. A second solve would double a
   * three-minute craft.
   *
   * It exists because "how many of my targets are already on the item" is a bad proxy for how far
   * along you are, and measurably so: on a 6-target T2 Wand, holding FOUR of the six is 4.4% of the
   * cost, not 67% (docs/validation.md, 2026-09-03). Cost is back-loaded — each mod added shrinks the
   * slots an Exalt can land in, while a miss then needs an Annulment that picks uniformly and can take
   * what was banked.
   *
   * `expectedCost` can be LARGER than this, and that is measured rather than assumed: a Wand carrying
   * three junk mods and none of the six targets costs **1.509914e6 against the bare 1.509425e6 — 489 ex
   * WORSE than an empty base**, because the junk has to come off and an Annulment takes a mod at
   * random. Callers must handle that sign rather than assuming progress is positive. (A first attempt
   * to demonstrate this failed: the item held four targets alongside the junk, and their value swamped
   * it at +14,196. A branch for a state nobody has produced is dead code dressed as care.)
   *
   * Absent when there is nothing to compare — the guard for an item that already matches its target
   * returns before a lattice exists — or when the bare state is unreachable (V pinned at Infinity).
   */
  readonly bareCost?: number;
  /**
   * The dearest finish from any item the Fracturing Orb could be played on, in a solve WITHOUT the orb —
   * what `withFractureOrb` (markovFracture.ts) reads to decide whether the orb could ever pay. Internal:
   * the published result never carries it.
   */
  readonly fractureCeiling?: number;
  /** The same for a Forgemark (markovForgemark.ts): the dearest finish from any Rare it could be put on. Internal. */
  readonly forgemarkCeiling?: number;
  /**
   * The dearest finish from any Rare a Chaos Orb could act on, in a solve WITHOUT the Omen of Whittling —
   * what `withGatedMoves` (markovGate.ts) reads to decide whether the omen could ever pay. Internal: the
   * published result never carries it.
   */
  readonly whittleCeiling?: number;
  /**
   * Whether a Whittled Chaos Orb, in its luckiest case, beats this solve's value at some state (markovWhittleCheck.ts):
   * false proves the omen pays nowhere, given these values. Internal, beside `whittleCeiling`; absent where not read.
   */
  readonly whittleMayPay?: boolean;
  /** The dearest finish from any unfinished Rare, in a solve WITHOUT Hinekora's Lock: the Lock's gate (markovLock.ts). Internal. */
  readonly lockCeiling?: number;
  /**
   * Internal, beside `whittleCeiling`: every state of this solve and its exact value, for the gate's second
   * solve to read (`MarkovOptions.warmFrom`). References to the solve's own arrays: nothing is copied.
   */
  readonly plainValues?: {
    readonly keys: readonly StateKey[]; readonly V: Float64Array;
    /** Another lattice's spelling of a state, in this one's (its symmetry classes; no levels), or undefined
     *  for a state this lattice cannot hold (a fractured one, here unfractured). Set with `keepValues`. */
    readonly canon?: (k: StateKey) => StateKey | undefined;
  };
  /**
   * The plan plays the Omen of Whittling somewhere it can reach. Its removal is read cautiously where the
   * state cannot tell which mod is lowest (markovWhittle.ts), so the cost there is an estimate that can
   * only err high — which the app says.
   */
  readonly whittled?: true;
  /**
   * The plan plays the Fracturing Orb on a craft with a spare slot, and never carries on from an item whose
   * lock fell on junk (`lockedDead`, the maintainer's call 2026-11-19). Exact for that plan; carrying on
   * may be cheaper, and the card says so.
   */
  readonly junkLockRestarts?: true;
  /**
   * The craft was too big to track each off-tier mod's level (`MOVE_BYTE_BUDGET`, `REACHED_STATE_CAP`), so the plan never
   * whittles while one is on the item: valid and exact for that plan, but a cheaper plan may exist.
   */
  readonly offTierUntracked?: true;
  /** This solve reached more than `REACHED_STATE_CAP` states with a gated move and gave up (not feasible). */
  readonly tooBig?: true;
  /**
   * The gated moves (the Omen of Whittling, the Fracturing Orb) were not weighed in full: the solve with them
   * was too big (`tooBig`). This plan is exact without them, or the greedy search's (`gatedSearch`), but a
   * cheaper plan may exist (markovGate.ts).
   */
  readonly gatedTooBig?: true;
  /** The plan was found by the envelope search (markovEnvelope.ts), with `gatedTooBig`. */
  readonly gatedSearch?: true;
  /**
   * Too big to weigh both costly moves with every level tracked, so the Omen of Whittling was weighed only after
   * the Fracturing Orb (`MarkovOptions.whittleAfterFracture`). The cost is exact for that plan; one that
   * whittles before the fracture may be cheaper.
   */
  readonly whittledAfterFracture?: true;
  /**
   * The craft may finish on a sibling of a wanted resistance and turn it with a Flux (flux.ts): which Flux, at
   * what price, and the resistance it makes. The cost includes that Flux wherever the plan ends that way.
   */
  /** With `fluxFinish`: the plan finishes on a sibling, paying the Flux, somewhere it can reach. */
  readonly fluxUsed?: true;
  readonly flux?: { readonly name: string; readonly key: string; readonly price: number; readonly wanted: string; readonly members: readonly string[]; readonly estimate: boolean; readonly kept?: readonly string[] };
  /** With no `flux`: the siblings the plan's lattice still tells apart, though no plan of it finishes on one. They are named as junk. */
  readonly fluxSpare?: { readonly wanted: string; readonly members: readonly string[] };
  /** With `envelope`: the unopened states this plan reaches from the start (none: the plan is closed). */
  readonly envelopeFringe?: readonly StateKey[];
  /** With an envelope's `only`: every unopened state an opened one's move can land on (markovSplit.ts). */
  readonly fringeKeys?: readonly StateKey[];
  /** With an envelope's `only`: where the plan's move at an opened state can land (markovSplit.ts). */
  readonly policyNext?: PlanNext;
  /** With an envelope's `only` and `restartCost`: where starting over lands (markovSplit.ts). */
  readonly startOverKey?: StateKey;
  /**
   * With an envelope's `only`: how many states the lattice holds and left unopened. None: every state it holds
   * was opened, so it is the lattice the same solve without the envelope builds, in the same order (markovSplit.ts
   * `asWhole`).
   */
  readonly unopened?: number;
  /**
   * Internal (`MarkovOptions.planLater`, markovSplit.ts): the plan is not written out yet. `expectedCost`, `bound`,
   * `plainValues`, `fringeKeys`, `unopened` and `startOverKey` stand; `nodes`, `edges` and `policy` are empty and nothing
   * else is set until `write` gives the whole answer. It holds the solve's lattice: never let it outlive the build.
   */
  readonly unwritten?: {
    /** Whether the plan starts over somewhere. */
    readonly restarts: boolean;
    /** The craft's own start. */
    readonly startKey: StateKey;
    readonly write: () => MarkovResult;
  };
  /**
   * Every clean item the craft could START from, priced — see `Holding` and markovStarts.ts.
   *
   * Read straight out of the solved lattice, so it costs nothing and is exactly as trustworthy as
   * `expectedCost`: same `bound`, same solve. Absent when the craft did not reach value iteration.
   * The empty Rare is a row, and equals `bareCost` only when the craft starts Rare.
   */
  readonly holdings?: readonly Holding[];
  /**
   * The solved policy over the whole lattice, so a route can be drawn from any state without solving
   * again — see `RouteTable`. Only when asked for (`keepRoutes`) and only on an EXACT solve: a bound's
   * policy is not the optimal one, and a route drawn from it would be a guess dressed as a plan.
   */
  readonly routes?: RouteTable;
  /**
   * With `keepRoutes`, on a ceiling (the clock ran out as the plan was still getting cheaper): the drawn plan's own states, moves
   * and results. Only for saying which item each result really leaves: nothing may be costed or started from another item by it.
   */
  readonly drawnTable?: RouteTable;
  /** With `checkRoute`: what the check found. */
  readonly routeCheck?: RouteCheck;
  /** The `restartCost` this solve ran with, echoed — present exactly when starting over was a move. */
  readonly restartCost?: number;
  /** The solved policy played on real items — present exactly when `replay` was asked for and the solve
   *  was EXACT. See markovReplay.ts. */
  readonly replay?: ReplayReport;
}

/**
 * Where a solve currently is. `done`/`total` are raw counts, NOT a percentage: how to weight the
 * phases against each other is a presentation decision (they are wildly unequal — see below) and
 * belongs to the caller, not here.
 */
export interface MarkovProgress {
  readonly phase: 'actions' | 'compile' | 'solve';
  readonly done: number;
  readonly total: number;
}

/** A built lattice solved again with other prices on its unopened states (`MarkovOptions.onBuilt`). */
export type ResolveBuilt = (upper: Envelope['upper'] | undefined, planLater?: boolean) => MarkovResult;

export interface MarkovOptions {
  /**
   * Value-iteration convergence tolerance (max ΔV), in exalt-equivalents.
   *
   * Defaults to a THOUSANDTH of the cheapest action in the craft rather than a fixed 1e-9, because
   * these values span ten orders of magnitude between crafts — a flat 1e-9 makes a 2e6 ex solve grind
   * fifteen decades of residual to settle digits neither the price sheet nor the player has. Measured
   * on a 5-target from-white Wand, the full two-phase solve: **102.5 s → 50.1 s**, for a relative error
   * of **1.0e-3**.
   *
   * Two things make that error acceptable rather than merely small. It is far below what the inputs
   * support — the price sheet moves daily and the desecrated spawn weight is unverified by ~900x — and
   * it is one-directional: the sequence stops ABOVE the fixed point, so the number overstates the cost
   * and never understates it. (The residual is not the error. A descending sequence stopping at Δ < tol
   * still sits tol/(1−r) above the limit, and r is near 1 here — which is why the error is ~1e-3 and
   * not ~1e-6. Dividing by 10,000 instead buys 10x the accuracy for almost none of the speed: 92.2 s.)
   *
   * Pass a value to override, which is what the hand-computed tests do: they assert the model's
   * arithmetic to nine decimals, so they ask for a tolerance that supports it.
   */
  readonly tolerance?: number;
  /** Safety cap on iterations. Default 100000. */
  readonly maxIters?: number;
  /** Cap on policy-improvement rounds when `solver: 'policy'`. A runaway guard, not a budget. */
  readonly maxRounds?: number;
  /** Which solver runs phase B. 'value' is the shipped Gauss-Seidel VI; 'policy' is policy iteration,
   *  which ends on a proof that the policy is optimal rather than on a residual tolerance. */
  readonly solver?: 'value' | 'policy';
  /**
   * Cost each policy by ITERATING its value rather than solving it in closed form.
   *
   * Only for measurement and differential testing — the closed form is exact and vastly faster (see
   * `evaluateClosedForm`). Kept because "the two agree" is the evidence that licenses the fast path,
   * and that comparison has to stay runnable.
   */
  readonly iterativeEval?: boolean;
  /**
   * Solve phase A (no start-over) EXACTLY by policy iteration with a direct solve per plan
   * (markovExactPhaseA.ts), falling back to value-iteration sweeps where it does not apply. On unless
   * `false`: same answer, measured 25–250x faster on slow crafts (2026-11-17). `false` keeps the sweeps,
   * which is what a test that starves the sweep budget on purpose needs.
   */
  readonly exactPhaseA?: boolean;
  /**
   * Guess a starting policy instead of computing phase A's optimal push-forward value.
   *
   * OFF by default, because measurement says it is a bad trade on exactly the crafts that hurt.
   * Interleaved medians against the two-phase path:
   *
   *   3 tgt T1  (250 states)     2.0s -> 0.6s    3.22x FASTER
   *   4 tgt T2  (312 states)     4.5s -> 4.1s    1.09x
   *   5 tgt T2  (1,166 states)  34.4s -> 28.0s   1.23x
   *   6 tgt T2  (3,963 states)   264s -> 445s    1.7x SLOWER, both reps
   *
   * Skipping phase A means policy iteration starts from a worse policy and needs more rounds — small
   * crafts converge in ≤20, and the big one needs enough that the expensive seed loses. Phase A is
   * dear but it buys a very good starting point. Saving 1.4s on a two-second craft is not worth
   * costing three minutes on a four-minute one, so the default stays two-phase.
   *
   * Kept, with its tests, because the machinery is sound and the crossover is real — what it lacks is
   * a principled way to know which side of it a craft falls on. See TODO 3.
   */
  readonly heuristicSeed?: boolean;
  /**
   * Seed policy iteration from ANOTHER solve's plan for the same craft — the one without bones
   * (markovBoneFree.ts) — read in this solve's states (`projectPlan`), the guessed policy filling the
   * states it has no counterpart for. Skips phase A like `heuristicSeed`; falls back the same way when
   * the seed turns out improper or does not settle inside its cap. Policy solver only.
   *
   * Also a plan a player's browser solved and sent to the solve server (src/lib/planSeed.ts). Safe to take
   * from anyone: a seed only picks among this solve's OWN legal moves, and policy iteration then proves
   * the plan optimal or improves it, so a wrong seed costs time, never a wrong answer.
   */
  readonly seedFrom?: PlanSeed;
  /**
   * Try `seedFrom` (by policy iteration, its fast path) under the VALUE solver too; when it does not settle,
   * the value solver runs as usual. For a seed from anyone (the solve server): a wrong one then costs what
   * the plain solve costs, where the policy solver's own fallback was measured far slower on a big craft.
   */
  readonly seedBeforeValue?: boolean;
  /**
   * Only PROVE `seedFrom`, never solve: when its policy iteration does not settle inside the fast path's cap
   * (or there is no seed to try), answer with no plan instead of running the solve. The plan checker's mode
   * (server/solveJob.mjs): the server solves nothing, so a wrong or faked plan costs it a fraction of a second.
   */
  readonly seedOnly?: boolean;
  /**
   * Internal (markovSplit.ts, step 5): `seedFrom` is already the optimum, proven by the split's exact solves, and these
   * are its values by state. V starts at them and the plan is costed exactly, not improved: its answer is that
   * costing. Where the costing does not land on the given value at the start (within 1e-9), the plan is improved as
   * any seed is, so a wrong seed only costs time.
   */
  readonly seedProven?: (key: StateKey) => number | undefined;
  /** Off: the split's whole plan is searched for again rather than costed from its own plan (`seedProven`); for A/B. */
  readonly provenWhole?: boolean;
  /**
   * Internal: the plan of the same craft solved without the gated moves (markovGate.ts), for the second
   * solve's exact phase A to START from. Each state plays its twin's move (the same key without the
   * junk-level axis); the answer is the same exact optimum, reached in fewer rounds.
   */
  readonly warmFrom?: {
    readonly policy: ReadonlyMap<string, McAction>;
    /** Its exact values: a Whittled Chaos dearer than a state's value there is not offered (markovActions.ts). */
    readonly values?: { readonly keys: readonly StateKey[]; readonly V: Float64Array };
  };
  /**
   * With `seedOnly`: a plan that does not prove out at once is IMPROVED, by policy iteration from it, until it
   * does (or the clock ends), rather than refused after a few rounds. For re-pricing a plan this server already
   * proved, when the prices change (server/library.mjs): the moves rarely change, and when one does, iterating
   * from the old plan reaches the new optimum with the same certificate as a solve from nothing.
   */
  readonly seedImprove?: boolean;
  /**
   * Take each junk mod's family out of the next roll's pool, on average (`ActionSpaceParams.junkFamilies`,
   * TODO 23). ON unless `false`: measured against the replay on 18 crafts, it takes the solver from 2–12%
   * high to within 2% (docs/validation.md). `false` is the old model, kept for that comparison.
   */
  readonly junkFamilies?: boolean;
  /**
   * Cost each policy by solving its chain outright (dense elimination) rather than by sweeping it, when
   * the chain has at most `DIRECT_MAX_STATES` states. Exact where sweeping only looks settled — see
   * `evaluateClosedForm`. The Tablets tab sets it: a tablet's lattice is a few hundred states, and its
   * rarest four-modifier crafts never settled otherwise. Off elsewhere, so gear keeps its numbers.
   */
  readonly exactEvaluation?: boolean;
  /**
   * Wall-clock ceiling in milliseconds, from the player's "how hard should I look?" setting.
   *
   * ABSENT means no limit, and that is deliberate: it keeps the test suite deterministic (a clock
   * makes results machine-dependent), so only the app passes one. Hitting it stops the sweeps and
   * yields `converged: false`, which callers must render as a lower bound — see that field.
   */
  readonly maxMillis?: number;
  /**
   * Internal: a time (`Date.now()`) by which the moves must be built, else the solve gives up, unanswered
   * (`stoppedEarly`). `maxMillis` starts at the sweeps, after the build, so on its own it never bounds building.
   * Only the gate's second solve sets it (markovGate.ts): it is a search for a cheaper plan than one already in
   * hand, and starting it a few milliseconds before the clock ran out built a 295,452-state Wand lattice for 24 s
   * on the quick setting (2026-12-17).
   */
  readonly buildBy?: number;
  /**
   * Called as the solve advances, so a UI can show progress and stay honest about a multi-second wait.
   * A plain callback — not I/O, not DOM — so this file stays pure.
   *
   * Report it from the `actions` phase, not from value iteration: measured on a 3-target Wand craft,
   * loosening `tolerance` from 1e-9 to 1e-1 moved the total only 3877ms → 3458ms, so VI is ~11% of the
   * work and building the action distributions is the rest. A bar driven by VI sweeps would sit at
   * zero for three seconds and then jump to done.
   */
  readonly onProgress?: (p: MarkovProgress) => void;
  /**
   * What another base costs, when the craft can be abandoned and begun again.
   *
   * ABSENT means it cannot be — the from-item default, and the premise of the push-forward model: the
   * specific Rare in your stash is not for sale. Pass it for a from-white craft, where it is not a
   * refinement but a correctness requirement. Without the action the policy has to dig a bad Transmute
   * out with a 158.7ex Annulment rather than bin 0.18ex and reroll, and the answer comes out far too
   * high. Zero is a legitimate value: a white base is, to a rounding error, free.
   */
  readonly restartCost?: number;
  /** Currencies the player doesn't have; the policy never plays one. */
  readonly policy?: CurrencyPolicy;
  /**
   * Positions on the finished item the player doesn't care about — see `Spare` in markovState.ts.
   *
   * It widens the accepting set and nothing else: no extra states, no extra candidates, no change to
   * what an action can do. Absent ⇒ `NO_SPARE`, which is the goal set this solver has always had.
   */
  readonly spare?: Spare;
  /**
   * The finished item holds no desecrated mod, so a later step can still desecrate it: an item holds one at a
   * time (`hasDesecrated`). A plan that socketed Serle's Triumph last (src/simple/runeLast.ts) asks it of its step
   * 2, whose step 3 needs a Desecration of its own. It narrows the accepting set and nothing else: a bone can
   * still be played, but what it placed must be gone by the end (a desecrated junk mod whittled or annulled off,
   * which frees the item's Desecration again). Absent ⇒ any finished item counts, as it always did.
   */
  readonly boneFreeEnd?: boolean;
  /**
   * A finished item still has its empty slots filled, one Exalted Orb each. A Precursor Tablet is
   * always run with all four modifiers, so a craft that stops at two still has two Exalts to pay —
   * and an Exalt on a Rare with room always lands something, so that is exactly what filling costs.
   * Charged as the cost of FINISHING in that state, so the policy weighs it like any other cost and
   * may prefer to finish fuller; the replay pays it too. Absent ⇒ finishing is free, as it always was.
   * It only has room to act where `spare` leaves slots open: a strict target finishes full or not at all.
   */
  readonly fillOnFinish?: boolean;
  /**
   * Carry the solved policy (`MarkovResult.routes`) on an exact result.
   *
   * Opt-in because it is the whole lattice: the Lab asks for it, to draw the route from any item the
   * player might buy instead, and no other caller pays to ship it.
   */
  readonly keepRoutes?: boolean;
  /**
   * With `keepRoutes`: the states of the solved table the caller reads the plan from besides its start (their indices).
   * A solve split at the fracture (markovSplit.ts) then lists every move's outcomes from those too. Changes no move or cost.
   */
  readonly openFrom?: (t: RouteTable) => readonly number[];
  /**
   * Play the solved policy on real items afterwards (markovReplay.ts): what following it really costs,
   * and how often each watched mod or combination shows up on the way.
   *
   * Only on an EXACT solve, for the reason `keepRoutes` gives — a bound's policy is not the optimal one,
   * and numbers drawn from it would describe a plan nobody should follow.
   */
  readonly replay?: ReplayOptions;
  /**
   * Weigh the Fracturing Orb (markovFracture.ts): a second, larger solve wherever the orb could pay.
   * Off by default for its cost (measured 2026-11-18, see searchEffort.ts); the app's top Search effort turns it on.
   */
  readonly fractureOrb?: boolean;
  /** Weigh several Forgemarks reforged at once (markovActions.ts `severalForgemarks`): off in every plan, tests only. */
  readonly severalForgemarks?: boolean;
  /** Phase A's sweeps before its exact solve (default `SWEEPS_BEFORE_EXACT`). */
  readonly sweepsBeforeExact?: number;
  /**
   * Weigh the Omen of Whittling, on a Chaos Orb of every strength (markovWhittle.ts): a second, larger
   * solve wherever it could pay. On unless set to `false`.
   */
  readonly whittling?: boolean;
  /**
   * Weigh Hinekora's Lock (markovLock.ts) wherever the sheet prices it: a second solve only where an item on the
   * way is worth more than a Lock. On unless set to `false`.
   */
  readonly hinekoraLock?: boolean;
  /** Internal (markovGate.ts): the Lock's price on this solve's lattice, set by the gate when it could pay. */
  readonly lockPrice?: number;
  /**
   * Weigh the Omen of Catalysing Exaltation on a ring or amulet (markovCatalyst.ts): `maxQuality` is the
   * quality the base can be raised to (`maxQualityOf`: 20%, a Breach Ring's 40%, …). On, at 20%, unless set
   * to `false`; the other bases ignore it.
   */
  readonly catalysts?: false | { readonly maxQuality: number };
  /** Weigh finishing a wanted resistance with a Flux (flux.ts). On unless set to `false`. */
  readonly flux?: false;
  /** Internal: the Flux route this solve's lattice was widened for (`fluxRoute`): finishing without `wanted` pays `price`. */
  readonly fluxFinish?: { readonly wanted: string; readonly price: number; readonly kept?: readonly string[] };
  /** The Essence copies of a wanted resistance the Flux route keeps a place for though the start holds none: a held item's. */
  readonly fluxKeeps?: readonly string[];
  /** Bytes of moves held compiled before moves are rebuilt on read (default `MOVE_BYTE_BUDGET`); for tests. */
  readonly moveByteBudget?: number;
  /** `REACHED_STATE_CAP` unless set: a test's, to reach the cap on a small craft. */
  readonly reachedStateCap?: number;
  /** Open only these states, and price the rest by another plan (markovEnvelope.ts). Internal. */
  readonly envelope?: Envelope;
  /** Return every state's value (`plainValues`), for an envelope search to read. Internal. */
  readonly keepValues?: boolean;
  /** How many level lines the Omen of Whittling's axis tracks (`WHITTLE_LINES`, markovWhittle.ts, by default). Tests and A/B only. */
  readonly whittleLevelLines?: number;
  /** Off: read no `whittleMayPay` (markovWhittleCheck.ts), so the gate weighs the omen on its ceiling alone. For A/B. */
  readonly whittleCheck?: boolean;
  /**
   * Internal (markovSplit.ts): handed, once the lattice is built, a way to solve it again with other prices on
   * its unopened states (`Envelope.upper`), and the bytes it holds (its moves and its lattice, `BUILT_STATE_BYTES`). Only the unopened states' prices
   * differ between such solves, so the same moves are read again instead of built again (`ResolveBuilt`).
   */
  readonly onBuilt?: (again: ResolveBuilt, heldBytes: number) => void;
  /**
   * Internal (markovSplit.ts): answer with the values alone and the plan still to write (`MarkovResult.unwritten`), for
   * a solve whose plan may never be read. Ignored (the plan is written) with Hinekora's Lock, a play-out, a solve
   * without the Rust sweeps, or one that is not exact.
   */
  readonly planLater?: boolean;
  /**
   * Internal (markovSplit.ts): handed, once the lattice is built and before `onBuilt`, its moves by state, for a
   * later build of the same craft to copy (`priorMoves`), and the bytes it holds (as `onBuilt`'s). The moves go when the
   * solve returns: whoever reads them after, or solves again with `onBuilt`'s, holds them (`MoveStore.keep`).
   */
  readonly onMoves?: (moves: PriorMoves, heldBytes: number) => void;
  /**
   * Internal (markovSplit.ts): builds of the SAME craft and action space whose moves this build copies rather than
   * builds again (markovPriorMoves.ts): the same moves, numbered as a fresh build numbers them. Read only by a
   * solve with an envelope's `only`, and let go once this build's moves are built.
   */
  readonly priorMoves?: PriorBuilds;
  /** False: the split's whole plan (step 5) builds every move afresh rather than copy them (`priorMoves`). The same
   *  answer either way; for tests and measuring. */
  readonly copyBuiltMoves?: false;
  /** Bytes of moves a split keeps built between its passes (default `REUSE_BYTE_BUDGET`, markovSplit.ts); for tests. */
  readonly splitReuseBytes?: number;
  /**
   * Internal: with both the Fracturing Orb and the Omen of Whittling, whittle only after the fracture, the
   * mods on the item then of unknown level until none is left (`ActionSpaceParams.whittleAfterFracture`). For a
   * craft too big to weigh both with every level tracked (markovFromItem's gate wiring, `whittledAfterFracture`).
   */
  readonly whittleAfterFracture?: boolean;
  /**
   * Internal (markovSplit.ts): moves for states this solve leaves unopened, solved elsewhere. A play-out plays
   * them where this solve's own plan has none.
   */
  readonly policyBeside?: ReadonlyMap<StateKey, McAction>;
  /** False: solve the Fracturing Orb's lattice in one piece rather than split at the fracture (markovSplit.ts).
   *  The same answer either way; for tests and measuring. */
  readonly splitAtFracture?: boolean;
  /** Solve the split's locked pieces with this (side by side in other workers: markovSplitLanes.ts) rather
   *  than one after another here. The same answer either way. Internal. */
  readonly pieceRunner?: PieceRunnerFactory;
  /**
   * Called with the plan WITHOUT the costly moves, exact, when a second solve with them is about to start
   * (markovGate.ts): an answer to show while the longer one runs. The final answer is never dearer.
   */
  readonly onPreview?: (r: MarkovResult) => void;
  /**
   * Cost each phase-B plan exactly, a loop at a time (`solveChainLoops`), instead of by sweeps (on by
   * default since 2026-11-18; `false` restores the sweeps, for comparing). The sweeps stopped a hair low —
   * up to 3e-4 on 32 crafts, agreeing with the dense exact evaluation where both ran — and a crit Bow
   * weighing the Fracturing Orb went 167 s → 10 s on the same answer.
   */
  readonly evalByLoops?: boolean;
  /**
   * Solve nothing: only CHECK this plan, solved elsewhere, against the craft's rules (markovCheckRoute.ts): its
   * moves legal, their prices and odds the game's, its costs adding up. The answer says how in `routeCheck`.
   */
  readonly checkRoute?: RouteTable;
  /**
   * With `checkRoute`: RE-COST that plan at this sheet's prices instead (markovRecostRoute.ts): its moves and odds
   * checked as the game's, its costs worked out again. An upper bound on the craft's cost (`bound: 'upper'`).
   */
  readonly recostRoute?: boolean;
  /** With `checkRoute`: PLAY that plan out on real items instead (markovPlayRoute.ts), solving and checking nothing. */
  readonly playRoute?: ReplayOptions;
}

/** How often the O(states) loops report. Frequent enough to animate, rare enough to cost nothing. */
const PROGRESS_STRIDE = 64;

/**
 * Every grade of bone — Preserved (`desecrate`), Ancient (`desecrate_ancient`), Gnawed (`desecrate_gnawed`) and the
 * Altered Collarbone (`desecrate_altered`), as price-sheet keys.
 */
export const BONE_KEYS = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed', 'desecrate_altered'] as const;

/**
 * Whether a Desecration is in this craft's model, and why (`MarkovResult.bones`): `required` for a
 * desecrated target or a carved mod already on the item, `optional` when only a priced bone puts it
 * there, absent when neither does or the player excluded bones. Known before solving, so a caller can
 * plan around it (markovBoneFree.ts).
 *
 * A desecrated target to craft, a flagged mod on the item to clear — or simply a bone on the price
 * sheet. A bone OFFERS three modifiers and you keep one, so it can be the cheapest way to add an
 * ORDINARY mod, and whether it is depends on what a miss would cost, which only the solve knows.
 *
 * A price test used to stand here — bones only when one cost less than `DESECRATION_OFFER_COUNT`
 * Exalts — sold as a necessary condition: the offer at most triples the chance of a hit, so a dearer
 * bone "cannot win". That weighs one bone against three Exalts, but three Exalts put three mods on
 * the item and a bone puts one, and every miss is a mod to take off again (an Annulment, which may
 * take a target instead) or the item itself. What the offer buys is not a hit; it is not having to
 * take a miss. Measured 2026-09-10 on a held Rare Wand: a jawbone priced at 30 Exalts still takes the
 * craft from 4,073.8ex to 2,608.8ex. By then the market had closed the test on every base (jawbone
 * 4.2ex, rib 21ex, collarbone 110ex, Exalt 1ex), so no craft desecrated for an ordinary mod.
 *
 * What the test protected is real, and now paid for: the flag axis, ~3x the states and 2-8x the solve
 * time on a craft that would not otherwise have used it. TODO 20.
 *
 * An ABSENT price reads as "no bone", not as a free one: `stepCost` turns a missing key into 0, and
 * a 0 here would switch desecration on for every base in a sheet that simply doesn't price bones.
 */
export function boneRole(
  data: PatchData, rawPrices: Prices, start: ItemState, targets: readonly TierTarget[], policy?: CurrencyPolicy,
): MarkovResult['bones'] {
  const prices = pricesForBase(rawPrices, start.base, start.level);
  // None of it matters if the player has excluded the currency and no bone's mod is on the item: with no Desecration in
  // the action space nothing can ever set the flag, so enumerating the axis is pure cost. Checked here rather than left
  // to `allowsAction`, which prunes ACTIONS and cannot shrink the lattice. An item already holding one starts flagged:
  // without the axis its own state had no move at all, and every split of a pasted item with a desecrated mod found "no
  // route" in part 1, which saves the bone for part 2 (2026-12-30).
  const allowed = BONE_KEYS.some((k) => !policy?.excluded.has(k));
  const priced = BONE_KEYS.some((k) => prices.currency[k] !== undefined && !policy?.excluded.has(k));
  // A mod a bone placed is on the held item exactly when `classifyStart` will flag one — read off the
  // item itself. A merged slot shares one source, so the targets as named answer for the merged list.
  if ([...start.prefixes, ...start.suffixes].some((p) => p.desecrated === true || data.mods.get(p.modId)?.source === 'desecrated')) return 'required';
  const needs = targets.some((t) => data.mods.get(t.modId)?.source === 'desecrated');
  if (!allowed || !(needs || priced)) return undefined;
  return needs ? 'required' : 'optional';
}

/**
 * Most POSITIONS the lattice is built for: the target mods after same-family alternatives merge into
 * one (`mergeSlots`), plus the other mods that roll into a target's family (`resolveSiblings`).
 *
 * This is the state's bit format, not a judgement of how long a player will wait. A position is a bit
 * of the `present`/`blocked` masks (32-bit), `markovStarts.ts` walks every subset of them, and a
 * fractured target's code sits below `FRAC_MULTI` (bit 20). Twenty leaves room under all three (the
 * subset walk is 2^20, about a million; a mask stays clear of the sign bit, so `|`/`&` read it unsigned).
 *
 * Sixteen until 2026-12-18: the maintainer asked for more ("fix it to keep track of 17 different mods") when a
 * popular build's helmet, its must-haves plus "any N of" every mod its players wear, made 17 positions. Past
 * sixteen a solve is big — the cap is the format's, and the craft's own time estimate says how long.
 *
 * It was nine until 2026-12-16, counted on CANDIDATES before they merged, chosen when 3,963 states took
 * 264 s. A player's amulet ("any 1 of 3" skill levels, "any 1 of" Life/ES/ES%, Spirit, "any 2 of 5"
 * resistances and rarity, a free prefix) named twelve candidates, ten positions, and was refused; it
 * solves exactly: 228,296 states, 287 s in Node on one core with the TypeScript kernel. How big a
 * craft is now shows in the solve's own time estimate, and `MOVE_BYTE_BUDGET` bounds its memory.
 */
const MAX_POSITIONS = 20;


/**
 * A result's `nodes` and `edges`, worked out from its route walk when first read. Made here, outside the solve, so the getter's
 * closure holds the walk alone: made inside it, the getter held the solve's whole scope, its move tables with it, and
 * a result kept while the next solve built its own (markovGate.ts keeps the first solve's) kept ~1 GB alive on a
 * held amulet's step 2 with the Fracturing Orb (2026-12-19).
 */
function withLazyGraph<T extends object>(walk: LazyWalk, r: T): T & Pick<MarkovResult, 'nodes' | 'edges'> {
  // (Defined, not spread: spreading a getter reads it, which works out the visit rates at once.)
  Object.defineProperty(r, 'nodes', { get: () => walk().rated(), enumerable: true, configurable: true });
  Object.defineProperty(r, 'edges', { get: () => walk().edges, enumerable: true, configurable: true });
  return r as T & Pick<MarkovResult, 'nodes' | 'edges'>;
}

type LazyWalk = () => ReturnType<typeof routeWalk>;
/** `table`'s walk from `root`, made when first asked for: most of a split's solves never draw their route. */
function lazyWalk(table: RouteTable, root: number): LazyWalk {
  let walk: ReturnType<typeof routeWalk> | undefined;
  return () => (walk ??= routeWalk(table, root));
}

/** A move that locks a modifier. */
const locks = (a: McAction): boolean => a.currency === 'fracture' || a.currency === 'forgemark' || a.currency === 'bloodmark';

/** `{ worth }` when there is one, for an optional field. */
const withWorth = <T>(worth: T | undefined): { worth?: T } => (worth === undefined ? {} : { worth });

/** A state's value WITHOUT the omen, read at its twin (its key without the junk-level axis). */
function whittleWorth(values: { readonly keys: readonly StateKey[]; readonly V: Float64Array } | undefined):
  { worth?: (s: McState) => number | undefined } {
  if (!values) return {};
  const at = new Map<string, number>();
  for (let i = 0; i < values.keys.length; i++) at.set(values.keys[i]!, values.V[i]!);
  return {
    worth: (s) => {
      const v = at.get(withFrac(encodeState(s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity, s.extra ?? 0), s.frac));
      return v !== undefined && Number.isFinite(v) ? v : undefined;
    },
  };
}
/**
 * The true expected cost of crafting `targets` from `start`, the Fracturing Orb included where it could
 * pay: solved without it first, and again with it only when some item on the way is worth more than the
 * orb (markovFracture.ts). Every other craft keeps exactly the solve, and the answer, it had.
 */
export function markovFromItem(
  data: PatchData, rawPrices: Prices, held: ItemState, targets: readonly TierTarget[], opts: MarkovOptions = {},
): MarkovResult {
  // A mod that comes fractured is locked whether or not the item's copy marks it (comesFractured.ts).
  const start = markFractured(data, held);
  // A wanted resistance a Flux could finish: one solve with its slot widened to the siblings the Flux turns into
  // it, finishing on a sibling paying the Flux (flux.ts), and one without, keeping the cheaper: a Flux never makes
  // a craft dearer. A plan sent to be checked is checked on the lattice it was solved on: with the Flux where its
  // table has a sibling's position (each has its own, and no craft with this route asks for one), else without.
  if (opts.flux !== false && opts.fluxFinish === undefined) {
    const pool = [...start.base.pools.normal.prefixes, ...start.base.pools.normal.suffixes];
    const route = fluxRoute(data, start, pool, targets, rawPrices, opts.policy, opts.fluxKeeps);
    const checked = opts.checkRoute;
    const fluxTable = route !== undefined && checked !== undefined
      && checked.positions.some((p) => route.members.some((m) => p.includes(m)));
    if (route && (checked === undefined || fluxTable)) {
      const info = { name: route.name, key: route.key, price: route.price, wanted: route.wanted, members: route.members, estimate: route.estimate, ...(route.kept.length > 0 ? { kept: route.kept } : {}) };
      const plain = checked === undefined ? markovFromItem(data, rawPrices, start, targets, { ...opts, flux: false }) : undefined;
      // Weighed against an Essence of the same resistance (`route.copies`), a Flux dearer than starting the whole craft
      // over never pays: every item can be thrown away for that much, so the second solve is left out.
      if (plain !== undefined && route.copies.length + route.kept.length > 0 && plain.feasible && plain.bound === 'exact' && opts.restartCost !== undefined
        && plain.expectedCost + opts.restartCost <= route.price) return plain;
      const r = markovFromItem(data, rawPrices, start, route.targets, { ...opts, fluxFinish: { wanted: route.wanted, price: route.price, ...(route.kept.length > 0 ? { kept: route.kept } : {}) } });
      if (plain !== undefined && !(r.expectedCost < plain.expectedCost)) return plain;
      // Cheaper but never finishing with a Flux (the widened solve tells the siblings apart, which can price a
      // plan a little lower): that answer, with no Flux to show. A checked plan keeps saying it was a Flux plan.
      return r.fluxUsed === true || checked !== undefined ? { ...r, flux: info } : { ...r, fluxSpare: { wanted: route.wanted, members: route.members } };
    }
  }
  // A plan solved elsewhere, only checked: on the lattice its own keys are spelt in (markovCheckRoute.ts).
  if (opts.checkRoute) {
    const t = opts.checkRoute;
    // A plan that plays Hinekora's Lock is checked on a lattice that offers it, at this sheet's price (none: the
    // move is not on offer, and the plan is refused where it plays one).
    const playsLock = Array.isArray(t.actions) && (t.actions as readonly unknown[]).some((a) => typeof a === 'object' && a !== null && (a as { currency?: unknown }).currency === 'lock');
    const lockPrice = playsLock && opts.hinekoraLock !== false ? lockOffered(rawPrices, start, opts.policy) : undefined;
    return checkRouteAxes(t, (fracture, whittle, track) => solveFromItem(data, rawPrices, start, targets,
      { ...opts, ...(t.whittleAfterFracture ? { whittleAfterFracture: true } : {}), ...(lockPrice !== undefined ? { lockPrice } : {}) }, fracture, whittle, track));
  }
  // Both costly moves through one gate (markovGate.ts): one solve without either, and at most one more
  // with whichever could pay. The Omen of Whittling is weighed on every solve unless a caller turns it off.
  // Hinekora's Lock is the third: weighed only where an item on the way is worth more than a Lock (markovLock.ts).
  const lock = opts.hinekoraLock === false ? undefined : lockOffered(rawPrices, start, opts.policy);
  return withGatedMoves(([fracture, whittle, locks], given) => {
    const { lockPrice: _given, ...rest } = given;
    const o: MarkovOptions = locks === true && lock !== undefined ? { ...rest, lockPrice: lock } : rest;
    // With the Fracturing Orb, the solve is split at the fracture (markovSplit.ts): the same answer, one
    // piece's moves held at a time. A greedy search's rounds (`envelope`) and a plan sent to be checked
    // (`seedOnly`) are solved in one piece, as is a craft the split cannot take.
    const splits = fracture === true && o.envelope === undefined && o.seedOnly !== true && o.splitAtFracture !== false;
    const split = (x: MarkovOptions, wholeIfUnsplit = false): MarkovResult | undefined =>
      solveSplitAtFracture((y) => solveFromItem(data, rawPrices, start, targets, y, true, whittle === true), x, undefined,
        { data, prices: rawPrices, start, targets, whittle: whittle === true }, wholeIfUnsplit);
    // Where the orb can lock nothing from where the craft goes, the split's first solve is the one-piece solve
    // below, and the split hands it back rather than have it built again (`wholeIfUnsplit`, markovSplit.ts).
    const r = (splits ? split(o, true) : undefined) ?? solveFromItem(data, rawPrices, start, targets, o, fracture === true, whittle === true);
    // Too big with every level tracked: Whittling weighed only after the fracture, where the lock has cut the
    // lattice down (`whittleAfterFracture`, the maintainer's call 2026-11-19). Both moves are still weighed
    // together; the plan is exact for that rule, and a plan that whittles before the fracture may be cheaper.
    if (r.tooBig === true && splits && whittle === true && o.whittleAfterFracture === undefined) {
      const after = split({ ...o, whittleAfterFracture: true });
      if (after && after.feasible) return { ...after, whittledAfterFracture: true };
    }
    return r;
  }, [
    fractureAxisMove(opts.fractureOrb === true ? fractureOffered(rawPrices, start, opts.policy) : undefined,
      opts.fractureOrb === true ? forgemarksOffered(rawPrices, start, opts.policy) : undefined,
      bloodmarksOffered(rawPrices, start, craftModIds(targets), opts.policy)),
    { price: opts.whittling === false ? undefined : whittleOffered(rawPrices, start, opts.policy), ceiling: (r) => r.whittleCeiling, name: 'the Omen of Whittling', mayPay: (r) => r.whittleMayPay },
    {
      price: lock, ceiling: (r) => r.lockCeiling, name: "Hinekora's Lock", wraps: true,
      inSeed: opts.seedOnly === true && (opts.seedFrom?.actions.some((a) => a.currency === 'lock') ?? false),
    },
  ], opts);
}

/** Proven plans (`seedProven`) costed as given, and ones whose costing disagreed and were searched from: tests read it. */
export const provenSeedCount = { costed: 0, searched: 0 };

/** Every mod id a craft names. */
const craftModIds = (targets: readonly TierTarget[]): ReadonlySet<string> => new Set(targets.map((t) => t.modId));

/** The solve with the Fracturing Orb's axis on, split at the fracture (markovSplit.ts). */
export function markovSplitAtFracture(
  data: PatchData, rawPrices: Prices, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions, whittle: boolean,
  log?: (...a: unknown[]) => void,
): MarkovResult | undefined {
  return solveSplitAtFracture(fractureAxisSolver({ data, prices: rawPrices, start, targets, whittle }), opts, log,
    { data, prices: rawPrices, start, targets, whittle });
}

/** The split's `solve` for a craft (the lattice with the Fracturing Orb's axis): what a piece's worker rebuilds. */
export function fractureAxisSolver(craft: SplitCraft): (o: MarkovOptions) => MarkovResult {
  const { data, prices, start, targets, whittle } = craft;
  return (o) => solveFromItem(data, prices, start, targets, o, true, whittle);
}

function solveFromItem(
  data: PatchData, rawPrices: Prices, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions,
  /** Carry the Fracturing Orb and the `frac` axis (markovFracture.ts decides when). */
  fractureAxis: boolean,
  /** Carry the Omen of Whittling and the `lo` axis (markovWhittle.ts; markovGate.ts decides when). */
  whittleAxis = false,
  /** …with a level bucket per blocked position where it can (`tracksBlocked`); false past `REACHED_STATE_CAP`. */
  trackOffTier = true,
): MarkovResult {
  const r = solveHeld(data, rawPrices, start, targets, opts, fractureAxis, whittleAxis, trackOffTier);
  if (r !== UNTRACKED) return r;
  // Solved again without the off-tier levels only once the build that outgrew them has returned: called from inside
  // it, the retry ran beside its whole lattice and up to `MOVE_BYTE_BUDGET` (1.5 GB) of its moves (2026-12-19).
  const again = solveHeld(data, rawPrices, start, targets, opts, fractureAxis, whittleAxis, false);
  return again === UNTRACKED ? untrackable() : { ...again, offTierUntracked: true };
}

/** `solveOnce`, its moves let go however it ends: in the Rust's memory, nothing collects them (moveMemory.ts). */
function solveHeld(
  data: PatchData, rawPrices: Prices, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions,
  fractureAxis: boolean, whittleAxis: boolean, trackOffTier: boolean,
): MarkovResult | typeof UNTRACKED {
  const own: { moves?: MoveStore } = {};
  try { return solveOnce(data, rawPrices, start, targets, opts, fractureAxis, whittleAxis, trackOffTier, own); } finally { own.moves?.release(); }
}

/** `solveOnce` outgrew the off-tier levels: `solveFromItem` solves it again without them. */
const UNTRACKED = Symbol('untracked');
/** Never met: without the off-tier levels there are none to drop (`blockedLines` is 0). */
const untrackable = (): never => { throw new Error('internal: a solve without the off-tier levels asked to drop them'); };

/** `prices` with none of a jewel's liquid emotions on them, so no move plays one. */
function emotionless(prices: Prices, base: ItemBase): Prices {
  const off = new Set([CONTEMPT_TARGET, ...Object.keys(base.emotions ?? {})].map((id) => `essence:perfect:${id}`));
  return { ...prices, currency: Object.fromEntries(Object.entries(prices.currency).filter(([k]) => !off.has(k))) };
}

function solveOnce(
  data: PatchData, rawPrices: Prices, start: ItemState, targets: readonly TierTarget[], opts: MarkovOptions,
  fractureAxis: boolean, whittleAxis: boolean, trackOffTier: boolean,
  /** Where the solve puts the moves it stores, for `solveHeld` to let go. */
  own: { moves?: MoveStore },
): MarkovResult | typeof UNTRACKED {
  // Said on every answer, a failure's too, so a caller can tell a craft that could be planned without
  // bones from one that needs them.
  const bones = boneRole(data, rawPrices, start, targets, opts.policy);
  const fail = (reason: string, why: { stoppedEarly?: true; tooBig?: true } = {}): MarkovResult => ({
    expectedCost: Infinity, feasible: false, converged: true, bound: 'exact',
    reason: reasonInWords(data, reason, start.base.id), nodes: [], edges: [], policy: new Map(), ...why, ...(bones ? { bones } : {}),
  });
  const based = pricesForBase(rawPrices, start.base, start.level);
  // A jewel holds one crafted mod at a time: with one locked on it for good, no emotion can ever be used.
  const prices = [...start.prefixes, ...start.suffixes].some((p) => p.crafted === true && p.fractured === true) ? emotionless(based, start.base) : based;
  // A jewel Potent Liquid Contempt can reshape: offered only where the sheet prices it (`pricesForBase`)
  // and the player has it, so a craft without it keeps exactly the lattice it had.
  const contemptName = start.base.contempt;
  const contempt = contemptName !== undefined && prices.currency[`essence:perfect:${CONTEMPT_TARGET}`] !== undefined
    && !(opts.policy?.excluded.has(`emotion:${contemptName}`) ?? false);

  const level = start.level;
  // What the item itself can hold. A socketed rune may have raised one of these, so every cap reads them
  // rather than a constant. The CRAFT's caps (`limits`, below) are these less any locked mod.
  const baseLimits = limitsOf(start.base);
  // Positions the player said they don't care about. A free slot the side has no room for is inert
  // rather than an error: `enumerateStates` never emits a state past the cap, so the widened accepting
  // set simply has nothing extra to accept. That is why nothing validates `spare` against `limits`.
  const askedSpare = opts.spare ?? NO_SPARE;
  const fracturedIds = new Set([...start.prefixes, ...start.suffixes].filter((p) => p.fractured).map((p) => p.modId));
  // An item holding a fractured mod cannot take the orb (markovFracture.ts), so only a clean start plays it.
  // Nor does an item holding a wanted mod that comes fractured (comesFractured.ts), so a craft asking for one plays no
  // orb before it either: whether that essence works on an item the orb already locked is untraced.
  const fracture = fractureAxis && ![...start.prefixes, ...start.suffixes].some((p) => p.fractured)
    && !targets.some((t) => comesFractured(resolveMod(data, t.modId)));
  // The Forgemarks this item takes and the sheet prices, weighed on the same lattice (markovForgemark.ts). A plan
  // only being checked is checked with them on offer, whoever asked for the check.
  const forgeStrengths = fracture && (opts.fractureOrb === true || opts.checkRoute !== undefined) ? forgemarksOffered(rawPrices, start, opts.policy)?.marks ?? [] : [];
  // The Bloodvials whose Bloodforged pool holds a wanted mod (markovForgemark.ts): the only move that makes one, so
  // offered on every lattice that carries the lock, whatever the Search effort.
  const bloodMarks = fracture ? bloodmarksOffered(rawPrices, start, craftModIds(targets), opts.policy)?.marks ?? [] : [];

  /*
   * A FRACTURED MOD NOBODY ASKED FOR is part of the base now, not junk (TODO 28).
   *
   * The game never removes a fractured mod. `classifyStart` used to count it as ordinary junk, so the
   * model's Annulments and Chaos Orbs could take it off — wrong odds whenever one was on the item, and a
   * price for crafts the game cannot finish. It is instead folded into the craft itself, exactly:
   *   • it fills its slot for good, so that side holds one fewer mod for the whole craft (`limits`);
   *   • the finished item keeps it, so it uses one of the side's free slots (`spare`) — and with none,
   *     the target is impossible, which is said by name rather than left to "no legal item";
   *   • its family can never roll again, so it comes out of every pool (`pools`) — known exactly, where
   *     the junk the lattice counts is only known on average;
   *   • sharing a family with a target, it blocks that target forever.
   * `classifyStart` then leaves it out of the state, so the replay, which classifies every real item
   * through the same function, agrees with the lattice by construction.
   */
  const targetIds = new Set(targets.map((t) => t.modId));
  // Potent Liquid Contempt's mod is not folded in: it also opens a slot, so the state carries it (`McState.extra`).
  const reshapes = (p: { readonly modId: string }): boolean => p.modId === ALLOWED_SUFFIX_MOD || p.modId === ALLOWED_PREFIX_MOD;
  const reshaped = [...start.prefixes, ...start.suffixes].some(reshapes);
  const locked = [
    ...start.prefixes.map((p) => ({ p, side: 'prefix' as const })),
    ...start.suffixes.map((p) => ({ p, side: 'suffix' as const })),
  ].filter(({ p }) => p.fractured === true && !targetIds.has(p.modId) && !reshapes(p)).map(({ p, side }) => {
    const mod = resolveMod(data, p.modId);
    return { mod, side, carved: p.desecrated === true || mod.source === 'desecrated' };
  });
  // A locked mod a bone placed can never come off, and an item takes a bone only while it carries no
  // bone-placed mod — so this item can never be desecrated again.
  const lockedCarved = locked.find((l) => l.carved);
  if (lockedCarved) {
    const needsBone = targets.find((t) => resolveMod(data, t.modId).source === 'desecrated');
    if (needsBone) {
      return fail(`${lockedCarved.mod.id} is fractured and was placed by a Desecration, so this item can never be `
        + `desecrated again — and ${needsBone.modId} can only arrive by bone`);
    }
  }
  const lockedFamilies = new Set(locked.flatMap(({ mod }) => familiesOf(mod)));
  for (const t of targets) {
    const want = resolveMod(data, t.modId);
    const by = locked.find(({ mod }) => familiesOf(mod).some((f) => familiesOf(want).includes(f)));
    if (by) {
      return fail(`${by.mod.id} is fractured, so it can never be removed — and it shares a family with ${want.id}, `
        + 'which can therefore never be added to this item');
    }
  }
  // A held fractured TARGET below its wanted tier is the same dead end: the roll that blocks it is locked.
  for (const t of targets) {
    const held = [...start.prefixes, ...start.suffixes].find((p) => p.modId === t.modId && p.fractured === true);
    if (!held) continue;
    const mod = resolveMod(data, t.modId);
    const tierIdx = mod.tiers.findIndex((tt) => tt.name === held.tierName);
    if (tierIdx >= 0 && tierIdx < (t.minTierIndex ?? 0)) {
      return fail(`${t.modId} is fractured below the tier asked for, and a fractured mod can never be removed or rerolled`);
    }
  }
  const lockedOn = (side: 'prefix' | 'suffix'): number => locked.filter((l) => l.side === side).length;
  for (const side of ['prefix', 'suffix'] as const) {
    const free = side === 'prefix' ? askedSpare.prefixes : askedSpare.suffixes;
    if (lockedOn(side) > free) {
      const ids = locked.filter((l) => l.side === side).map((l) => l.mod.id).join(', ');
      return fail(`${ids} is fractured, so the finished item keeps it — leave a ${side} free for it ("Any ${side}")`
        + ' or include it in the target');
    }
  }
  const limits = { ...baseLimits, prefixes: baseLimits.prefixes - lockedOn('prefix'), suffixes: baseLimits.suffixes - lockedOn('suffix') };
  const spare = locked.length === 0 ? askedSpare
    : { prefixes: askedSpare.prefixes - lockedOn('prefix'), suffixes: askedSpare.suffixes - lockedOn('suffix'),
      ...(askedSpare.total === undefined ? {} : { total: askedSpare.total - locked.length }) };
  const unlocked = (ids: readonly string[]): string[] => ids.filter((id) => !excluded(resolveMod(data, id), lockedFamilies));
  const pools: ItemBase['pools'] = locked.length === 0 ? start.base.pools : {
    normal: { prefixes: unlocked(start.base.pools.normal.prefixes), suffixes: unlocked(start.base.pools.normal.suffixes) },
    desecrated: { prefixes: unlocked(start.base.pools.desecrated.prefixes), suffixes: unlocked(start.base.pools.desecrated.suffixes) },
    essence: { prefixes: unlocked(start.base.pools.essence.prefixes), suffixes: unlocked(start.base.pools.essence.suffixes) },
    ...(start.base.pools.altered
      ? { altered: { prefixes: unlocked(start.base.pools.altered.prefixes), suffixes: unlocked(start.base.pools.altered.suffixes) } }
      : {}),
    ...(start.base.pools.bloodforged ? { bloodforged: start.base.pools.bloodforged } : {}),
  };

  // Resolve targets into the ordered list the bitmasks index: rollable normal mods, desecrated mods
  // (added by a Desecration with the boss omen that selects them), perfect-essence mods (forced on by a
  // Perfect Essence, which eats one existing mod as it adds), and regular-essence mods (forced on by an
  // Essence, which converts Magic → Rare and removes nothing). The last of those needs a MAGIC item,
  // which the state has been able to represent since it gained a rarity axis.
  const cands: ResolvedCandidate[] = [];
  for (const t of targets) {
    const mod = resolveMod(data, t.modId);
    // `ModSource` currently has exactly these four members, so TypeScript proves this branch dead
    // and the rule says so. It stays because the check is on DATA, not on the type: `mods.json` is
    // regenerated from poe2db by `tools/refresh/`, and a fifth source appearing there would arrive as
    // a string the loader happily carries. Better a named refusal than a mod silently resolving into
    // a bitmask position it does not belong in.
    if (mod.source !== 'normal' && mod.source !== 'desecrated' && mod.source !== 'bloodforged'
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      && mod.source !== 'perfect_essence' && mod.source !== 'essence') {
      return fail(`${t.modId} is not a rollable, desecrated or essence mod (the MDP handles those)`);
    }
    if (mod.source === 'desecrated') {
      // An otherworldly mod is in no ordinary bone's pool: only an Altered Collarbone draws it (`pools.altered`).
      const inPool = pools.desecrated.prefixes.includes(mod.id) || pools.desecrated.suffixes.includes(mod.id)
        || pools.altered?.prefixes.includes(mod.id) === true || pools.altered?.suffixes.includes(mod.id) === true;
      if (!inPool) return fail(`${t.modId} isn't in ${start.base.id}'s desecrated pool`);
      // Being in the pool is the whole requirement. A boss tag only decides whether the draw can be
      // NARROWED (and those omens are Weapon-or-Jewellery only) — the untargeted draw reaches every
      // mod in the pool regardless, so neither a missing tag nor an armour base makes the target
      // unreachable. Rejecting on either used to report `feasible: false` for 342 of the 527
      // desecrated mods, all of them craftable.
    }
    if (mod.source === 'bloodforged') {
      // Only a Bloodvial makes one, and only on a lattice carrying the lock (`bloodMarks`, offered with the axis).
      const pooled = Object.values(start.base.pools.bloodforged ?? {}).some((p) => p.suffixes.includes(mod.id));
      if (!pooled) return fail(`${t.modId} isn't in ${start.base.id}'s Bloodforged pool`);
      if (!fracturedIds.has(mod.id) && !bloodMarks.some((m) => m.pool.includes(mod.id))) {
        return fail(start.level < 65 ? `${t.modId} is Bloodforged: it needs item level 65`
          : `${t.modId} is Bloodforged: only a Bloodvial makes it, and none is on the price sheet or the item already holds a fractured mod`);
      }
    }
    // Both essence grades draw from `pools.essence`, and they are disjoint id sets inside it (317
    // `essence` against 363 `perfect_essence`, zero overlap) — so one membership check serves both.
    if (mod.source === 'perfect_essence' || mod.source === 'essence') {
      const inPool = pools.essence.prefixes.includes(mod.id) || pools.essence.suffixes.includes(mod.id);
      if (!inPool) return fail(`${t.modId} isn't in ${start.base.id}'s essence pool`);
    }
    cands.push({ mod, minIndex: t.minTierIndex ?? 0, fractured: fracturedIds.has(mod.id) || comesFractured(mod) });
  }
  if (cands.length === 0) return fail('no target mods');

  /*
   * Group the candidates into SLOTS — the number of slots, not the number of candidates, is what the
   * item has to hold. `slotIndexGroups` is shared with the linear planners so the two can never
   * disagree about which candidates are alternatives; see slots.ts for why they then do opposite
   * things with the answer.
   *
   * Then MERGE, within each slot, the alternatives that share a family. Only one of them can ever be
   * on the item and they behave identically once one is, so they become a single POSITION holding a
   * single bit — which is what stops a three-way sibling slot costing three times the lattice of a
   * plain mod. `list` is the merged positions from here on, and `n` counts positions, not candidates;
   * the cap (`MAX_POSITIONS`, below) counts positions, since they are what the lattice is built on.
   */
  const slotGroups = slotIndexGroups(targets);
  const merged = mergeSlots(cands, slotGroups);
  const slots = merged.slots;
  // How many members each slot needs on the finished item ("any two of these three"); one for an
  // either-or slot. Checked against the slot's positions AFTER merging: members that share a family
  // merged into one position, and one position can only ever hold one mod.
  const needs = slotGroups.map((g) => needOf(targets, g));
  // The positions a slot of several counts once: one mod, rolled or from an Essence (`TierTarget.copyOf`).
  const copies = slotGroups.flatMap((g) => copyMasksOf(copiesIn(targets, g).map((c) => c.map((i) => targets[i]!.modId)), merged.targets));
  /** How many different mods of slot `k` the positions in `mask` hold. */
  const modsIn = (mask: number): number => popcount(mask & ~secondCopies(mask, copies));
  for (let k = 0; k < slots.length; k++) {
    const holds = modsIn(slots[k]!.reduce((m, i) => m | bit(i), 0));
    if (holds < needs[k]!) {
      return fail(`a group needs ${needs[k]} of its mods, but they share a family, so the item can only ever hold ${holds} of them`);
    }
  }
  // Is Desecration in play at all — see `boneRole`.
  // …and never with a locked bone-placed mod on board (above): the craft then runs without bones.
  const desecratable = bones !== undefined && lockedCarved === undefined;
  /** Essence of the Abyss, when the craft may mark a slot for a bone (markovAbyss.ts). */
  const abyssMark = abyssMarkOf(data, start, desecratable, targetIds);
  /** The Mark tracked by its own position, which the next bone replaces: one the item already bears, or one asked for. */
  const heldMark = heldMarkOf(data, start, desecratable, targetIds) ?? wantedMarkOf(data, start, desecratable, targetIds);
  /*
   * Then every OTHER mod the base can roll into a target's family (markovSiblings.ts). A same-side one
   * lands its target as blocked, as an off-tier roll does; anything else becomes an OBSTACLE position,
   * appended after the targets so that every target keeps its index — and every state its key.
   */
  const heldMods = [...start.prefixes, ...start.suffixes];
  const siblingsWith = (crafted: readonly string[]): ReturnType<typeof resolveSiblings> =>
    resolveSiblings(data, pools, merged.targets, desecratable, heldMods.map((p) => p.modId), crafted);
  // A jewel's crafted mod is marked (`PlacedMod.crafted`), any other base's is told by its pool. One an orb locked is
  // part of the base (`locked`, above), and no emotion can follow it (`emotionless`).
  const heldCraftedMods = heldMods.filter((p) => (p.crafted === true || isEssenceMod(resolveMod(data, p.modId))) && p.fractured !== true && !reshapes(p));
  // The other attributes a wanted essence can give (`essenceRivals`) are tracked too: a wrong one takes the item's one
  // crafted place until it comes off.
  const rivals = [...new Set(cands.flatMap((c) => essenceRivals(data, pools.essence, c.mod).map((m) => m.id)))];
  const tracked = siblingsWith([...new Set([...heldCraftedMods.map((p) => p.modId), ...rivals])]);
  // A craft with no room to track an essence's mod by itself counts it as junk, as every craft did before 2026-12-26.
  const siblings = tracked.list.length <= MAX_POSITIONS ? tracked
    : siblingsWith([...new Set([...heldCraftedMods.filter((p) => p.crafted === true || p.modId === heldMark).map((p) => p.modId), ...rivals])]);
  const list = siblings.list;
  const n = list.length;
  const heldMarkAt = heldMark === undefined ? -1 : list.findIndex((t) => t.mods.some((m) => m.mod.id === heldMark));
  if (n > MAX_POSITIONS) {
    return fail(n - merged.targets.length > 0
      ? `these targets and the ${n - merged.targets.length} other mods this base can roll into their families make ${n} `
        + `separate mods to track, past the ${MAX_POSITIONS} the planner can hold — drop a target and try again`
      : `these targets make ${n} separate mods to track, past the ${MAX_POSITIONS} the planner can hold — `
        + `drop a target and try again`);
  }
  const slotMasks = slotMasksOf(slots);
  const idsOf = (t: McTarget): string[] => t.mods.map((m) => m.mod.id);
  const desecratedBit = (i: number): boolean => representative(list[i]!).source === 'desecrated';
  const slotSides: ('prefix' | 'suffix')[] = [];
  for (const mask of slotMasks) {
    const members = list.filter((_, i) => has(mask, i));
    const type = members[0]!.type;
    // A slot spanning both sides would make the 3-per-side accounting meaningless — the same slot
    // would consume a prefix on one route and a suffix on another. Merged positions can still differ:
    // side is part of the merge condition, so a prefix and a suffix never merge into one.
    if (members.some((m) => m.type !== type)) {
      return fail(`alternatives for one slot must be all prefixes or all suffixes (${members.flatMap(idsOf).join(', ')})`);
    }
    slotSides.push(type);
  }
  for (const sideName of ['prefix', 'suffix'] as const) {
    const used = slotSides.reduce((u, t, k) => u + (t === sideName ? needs[k]! : 0), 0);
    // Potent Liquid Contempt lets a jewel hold one more on a side (giving up one on the other).
    const cap = (sideName === 'prefix' ? limits.prefixes : limits.suffixes) + (contempt || reshaped ? 1 : 0);
    if (used > cap) return fail(`target needs ${used} ${sideName}es, and an item holds ${cap}`);
  }
  /*
   * Two SLOTS may not want the same family, because only one of them could ever be filled — the goal
   * would be unreachable and the solve would say so in a way that names neither mod. Two members of
   * ONE slot sharing a family is the ordinary case and must stay legal: that is exactly the
   * mutually-exclusive group (`#% increased Fire / Cold / Lightning Damage` are one family), where the
   * alternatives are really a union of weights on a single roll.
   *
   * This check is new. The header's "validated out upstream" was true of the app but not of the
   * package, so a direct caller got `no policy reaches the target` and no clue which pair caused it.
   */
  const famSlot = new Map<string, number>();
  const famBits = new Map<string, number>();
  for (let k = 0; k < slotMasks.length; k++) {
    for (let i = 0; i < n; i++) {
      if (!has(slotMasks[k]!, i)) continue;
      for (const fam of familiesOfTarget(list[i]!)) {
        const owner = famSlot.get(fam);
        if (owner !== undefined && owner !== k) {
          return fail(`two different slots both want family "${fam}" — an item holds one mod per family`);
        }
        famSlot.set(fam, k);
        famBits.set(fam, (famBits.get(fam) ?? 0) | bit(i));
      }
    }
  }
  /*
   * Which targets are mutually exclusive, for the lattice to skip.
   *
   * After the check above, any family held by two targets is held by two members of ONE slot — the
   * sibling case, where the alternatives are a union of weights on a single roll rather than two
   * independent chances. Only one of them can ever be on the item, so the states where several are
   * do not exist and enumerating them buys nothing but `actionsOf` calls.
   *
   * Every family with a single target filters out here, which is why this is empty for every craft
   * that predates slots and their state space is untouched.
   */
  // An obstacle is in no slot, so the loop above never met it — but it shares a family with whatever it
  // blocks, and the lattice must never hold both.
  for (let i = 0; i < n; i++) {
    if (!list[i]!.obstacle) continue;
    for (const fam of familiesOfTarget(list[i]!)) famBits.set(fam, (famBits.get(fam) ?? 0) | bit(i));
  }
  // An item can START with two of one family: a Flux turns one resistance into another beside a rolled one of that kind.
  const heldBits = list.reduce((m, t, i) => (heldMods.some((p) => t.mods.some((x) => x.mod.id === p.modId) || siblings.blocks.get(p.modId) === i) ? m | bit(i) : m), 0);
  const conflicts = [...famBits.values()].filter((m) => popcount(m) > 1 && popcount(m & heldBits) < 2);
  /*
   * The one-carved-mod rule is deliberately NOT added to `conflicts`.
   *
   * It looks like the same shape and it is not. `conflicts` excludes states by `present | blocked`,
   * which is right for a family: `blocked` means that family is occupied by SOMETHING, so a sibling
   * cannot also be on the item. But a blocked carved target means its family is held by a different
   * mod — the carved one is not on the item at all — so pruning on `blocked` removes states a
   * Desecration can genuinely reach. It did, and the lattice-closure assertion in the compile step
   * caught it: `desecrate from 0:1:0:0:0:2 leads to 2:1:0:0:4:2, which is not in the lattice`.
   *
   * Nothing is needed in its place. The ACTION space already enforces the rule at its source: a bone
   * requires an item carrying no bone-placed mod (`hasDesecrated`), and a desecrated-pool mod can only
   * arrive by bone — so no reachable state holds two, and `never finishes on an item holding two
   * carved mods` in markovEssenceDesecrate.test.ts is what checks that rather than assuming it.
   */
  /*
   * At most one desecrated mod on the FINISHED ITEM — which is not the same as at most one in the
   * candidate list, once slots exist.
   *
   * "Carved Cast Speed, or failing that a normal one" in two different slots is a perfectly ordinary
   * ask: whichever way it resolves, only one carved mod ends up on the item. Rejecting the list
   * outright refused a craft the game allows. What is genuinely impossible is a target where the rule
   * cannot be satisfied at all — two slots offering NOTHING BUT carved mods, so every way of filling
   * them lands two.
   *
   * Enforcement of the rest is the action space's, not the lattice's: a bone needs an item with no
   * bone-placed mod (`hasDesecrated`), and a desecrated-pool mod only arrives by bone, so no ROUTE
   * reaches a state holding two. The lattice still carries such states — see the note above on why
   * they are not in `conflicts` — which is why anything reading cells directly has to skip them itself
   * (`startCandidates`).
   */
  const forcedCarved = slotMasks.filter((m) => {
    let any = false;
    for (let i = 0; i < n; i++) if (has(m, i)) { if (!desecratedBit(i)) return false; any = true; }
    return any;
  }).length;
  if (forcedCarved > 1) {
    return fail('an item holds at most one desecrated mod, and this target needs two');
  }
  // …and at most ONE CRAFTED modifier — Essence, Perfect Essence and Alloy together (see
  // `isEssenceMod`) — unless a socketed Astrid's Creativity raised `limits.crafted`. Without a cap here
  // `actionsOf` builds a perfect-essence action per crafted target and the policy stacks them happily,
  // producing a route to an item the game cannot hold.
  //
  // Counted as the desecrated cap above is: by the slots that offer NOTHING BUT crafted mods. The simple
  // page asks every rolled mod "or its essence twin" (essenceTwins.ts), so three resistances are three
  // slots each with a crafted member, and counting candidates refused a craft that needs no essence at
  // all (a player's report, 2026-11-25). Past the cap in candidates but not in forced slots, the action
  // space stops a crafted add once the item holds `limits.crafted` of them (`craftedCap`, markovActions.ts).
  const craftedTargets = list.filter((t) => isEssenceMod(representative(t))).length;
  const craftedBit = (i: number): boolean => isEssenceMod(representative(list[i]!));
  const forcedCrafted = slotMasks.filter((m) => {
    let any = false;
    for (let i = 0; i < n; i++) if (has(m, i)) { if (!craftedBit(i)) return false; any = true; }
    return any;
  }).length;
  if (forcedCrafted > limits.crafted) {
    return fail(limits.crafted === 1
      ? 'an item can hold at most one crafted modifier (Essence, Perfect Essence or Alloy) — pick one, '
        + 'or socket Astrid’s Creativity for a second'
      : `an item can hold at most ${limits.crafted} crafted modifiers (Essence, Perfect Essence or Alloy)`);
  }
  // Every member of a merged position answers to that position, so a placed mod finds its bit by id
  // whichever alternative it happens to be.
  const idxOf = new Map<string, number>();
  list.forEach((t, i) => { for (const m of t.mods) idxOf.set(m.mod.id, i); });

  /*
   * …and the item you already HOLD counts toward that same cap.
   *
   * A held essence modifier nobody asked for is a position of its own (`resolveSiblings`), so the action space
   * plays no essence while it is on the item (`craftedCap`), and the plan takes it off first. Until 2026-12-26 it was
   * junk the model could not tell from any other, and a craft wanting an essence's mod was refused outright.
   *
   * Refused still: one that can never leave (fractured, so part of the base and no position), and the rare craft with
   * no room to track it. Only when an essence target is asked: with none, no essence is ever played.
   */
  if (craftedTargets > 0) {
    const strays = [...start.prefixes, ...start.suffixes]
      .map((p) => data.mods.get(p.modId))
      .filter((m) => m !== undefined && isEssenceMod(m) && !idxOf.has(m.id));
    // Held crafted modifiers count toward the same cap as the targets. Under the cap there is nothing
    // to refuse: every route the model can build still ends within `limits.crafted`.
    const asked = list.filter((t) => !t.obstacle && isEssenceMod(representative(t))).length;
    const stray = asked + strays.length > limits.crafted ? strays[0] : undefined;
    if (stray) {
      return fail(`${stray.id} is already on the item, and an item holds ${limits.crafted} crafted `
        + 'modifier(s) — Essence, Perfect Essence or Alloy — so remove it, or make it the target');
    }
  }

  // A rollable target that can never roll (weight 0 even at base strength, the most permissive) is
  // impossible. A desecrated one never rolls above the item level either, by bone or boss omen: a boss draw
  // is count-uniform but only over mods the item can hold (`rollsAtItemLevel`), so it is gated on its tiers'
  // levels alone (an item level 60 Wand was planned a modifier level 65 one, 2026-11-25).
  //
  // Refused per SLOT, as the crafted and desecrated caps are: an alternative that can't roll here is a dead
  // member of its slot, and only a slot left without enough live members makes the craft impossible.
  const dead = (c: ResolvedCandidate): boolean => (c.mod.source === 'normal' && modTierWeight(c.mod, 0, level, c.minIndex) === 0)
    || (c.mod.source === 'desecrated' && !c.mod.tiers.slice(c.minIndex).some((t) => t.ilvl <= level));
  const unfillable = slotGroups.findIndex((g, k) => copiesIn(targets, g).filter((c) => c.some((i) => !dead(cands[i]!))).length < needs[k]!);
  if (unfillable >= 0) {
    const ungettable = slotGroups[unfillable]!.map((i) => cands[i]!).find(dead)!;
    return fail(`${ungettable.mod.id} can't roll at item level ${level}`);
  }

  const side = sideIndexOf(list);
  /** What finishing in `s` still costs: nothing, or with `fillOnFinish` one Exalt per empty slot. */
  const exaltPrice = prices.currency['exalt'];
  if (opts.fillOnFinish && !(exaltPrice !== undefined && Number.isFinite(exaltPrice) && exaltPrice >= 0)) {
    return fail('filling the finished item needs an Exalted Orb price, and the sheet has none');
  }
  // Finishing on a sibling of the wanted resistance pays the Flux that turns it (flux.ts, `fluxFinish`).
  const fluxAt = opts.fluxFinish ? list.findIndex((t) => t.mods.some((c) => c.mod.id === opts.fluxFinish!.wanted)) : -1;
  // The wanted resistance, however it came: its own Essence copy, where the item holds one (`FluxRoute.kept`), is it too.
  const isWantedRes = (id: string): boolean => id === opts.fluxFinish?.wanted || opts.fluxFinish?.kept?.includes(id) === true;
  const fluxWanted = fluxAt < 0 ? 0 : list.reduce((m, t, i) => (t.mods.some((c) => isWantedRes(c.mod.id)) ? m | bit(i) : m), 0);
  const fluxCostOf = (s: McState): number => (fluxAt >= 0 && (s.present & fluxWanted) === 0 ? opts.fluxFinish!.price : 0);
  // The siblings the Flux turns, in the wanted resistance's own slot. A fractured one "cannot be removed or altered"
  // (the game's text), so no Flux turns it: locked by the craft's own orb, it is junk like any other.
  const fluxSiblings = fluxAt < 0 ? 0 : slotMasks.find((m) => has(m, fluxAt))! & ~fluxWanted;
  // Never with a low roll of one of these resistances on the item. Since 1.0 the Flux turns ONE, picked at random, so a
  // low Lightning beside a good Cold could be the one turned. And with a low roll of the WANTED one on it, the item would
  // end with two of one resistance: a Flux did that before 1.0 (it turned every one), but whether one plays on such an
  // item today is not traced, so the plan takes the low roll off first, which can only read the cost too high.
  const fluxFamily = fluxAt < 0 ? 0 : fluxSiblings | fluxWanted;
  const fluxTurns = (s: McState): boolean => fluxAt < 0 || (s.present & fluxWanted) !== 0
    || ((s.present & fluxSiblings & ~lockedTargets(s.frac)) !== 0 && (s.blocked & fluxFamily) === 0);
  /** `spare` less the resistances past the one asked: nobody asked for those, so each takes a free slot, as junk does. */
  const spareIn = (s: McState): Spare => {
    const past = fluxAt < 0 ? 0 : popcount(s.present & fluxFamily) - 1;
    if (past <= 0) return spare;
    const left = spare.total === undefined ? spare : { ...spare, total: spare.total - past };
    return side.prefix.includes(fluxAt) ? { ...left, prefixes: spare.prefixes - past } : { ...left, suffixes: spare.suffixes - past };
  };
  /** Finished: `isAccepting`, on an item a Flux can still finish where the plan ends on a sibling. */
  const accepts = (s: McState): boolean => isAccepting(s, slotMasks, spareIn(s), siblings.obstacles, needs, side, copies) && fluxTurns(s);
  const fillCostOf = (s: McState): number => (opts.fillOnFinish
    ? ((limits.prefixes - prefUsed(s, side)) + (limits.suffixes - sufUsed(s, side))) * exaltPrice!
    : 0) + fluxCostOf(s);

  /*
   * …and the OTHER half of the same idea: positions that cannot merge, because their families differ,
   * but that nothing downstream can tell apart anyway.
   *
   * `Gain % as Extra Cold` and `… Lightning` each occupy their own family, so they can sit on the item
   * together and the pool loses a different mod depending on which lands — they must keep separate
   * bits. But if the data says those two mods are the same size in every pool at every floor (and on
   * 0.5.0 Wands it does: sole members of their families, identical tier tables), then "Cold present,
   * Lightning blocked" and "Cold blocked, Lightning present" are one situation spelt two ways. The
   * encoder below picks one spelling and the lattice carries only that, which is worth ~2.7x on a
   * three-way group.
   *
   * `encode` is `encodeState` itself when nothing qualifies, so every craft that predates this pays
   * nothing — not even a branch.
   */
  // A position a liquid emotion can craft is told apart by that (its own emotion, its own price), so it
  // never shares a permutation class: the crafted-target axis names it by index.
  // The one a held jewel already carries is on it whether or not its emotion has a price.
  const heldCrafted = new Set([...start.prefixes, ...start.suffixes].filter((p) => p.crafted === true).map((p) => p.modId));
  const emotionTargets = list.map((t, i) => (t.mods.some((m) => heldCrafted.has(m.mod.id))
    || (start.base.emotions?.[representative(t).id] !== undefined
      && prices.currency[`essence:perfect:${representative(t).id}`] !== undefined) ? i : -1)).filter((i) => i >= 0);
  // Potent Liquid Ferocity adds one of two mods (`ItemBase.pairedEmotions`); where only one of them is
  // wanted, the other can be left on the item as an unwanted crafted mod on its side.
  const pairs = emotionPairsOf(start.base).filter((p) => prices.currency[`essence:perfect:${p.prefix}`] !== undefined
    || prices.currency[`essence:perfect:${p.suffix}`] !== undefined);
  const wantedIds = new Set(list.map((t) => representative(t).id));
  const craftedJunk = [...new Set(pairs.flatMap((p): (-1 | -2)[] => {
    const wp = wantedIds.has(p.prefix);
    const ws = wantedIds.has(p.suffix);
    return wp && !ws ? [-2] : ws && !wp ? [-1] : [];
  }))];
  // With the Fracturing Orb in play the lock names a position by index, which a permutation would have
  // to carry; that solve keeps every spelling instead (the same values, a larger lattice).
  // The catalysing Exalts this craft may play: rings and amulets only, a catalyst a named position carries.
  const catalysts = opts.catalysts === false || !takesCatalysts(start.base) ? []
    : catalystFills(list, level, opts.catalysts?.maxQuality ?? maxQualityOf(undefined));
  const catalystTags = catalysts.length ? [...new Set(catalysts.map((f) => CATALYST_BY_ID.get(f.id)!.tag))] : [];
  const classes = fracture ? [] : permutationClasses({
    data, pools, level, sameSide: siblings.sameSide, ...(catalystTags.length ? { tags: catalystTags } : {}),
  }, list, slots)
    // The Flux's wanted resistance is told apart from its siblings by what finishing there costs. And a mod with a second
    // copy in a slot of several from its fellows, by which copy it is: a rolled Fire beside an Essence's Cold is two of
    // the group, beside an Essence's Fire one, and packing the rolled ones apart from the Essence's spelt both alike.
    .map((c) => c.filter((i) => !copies.some((m) => has(m, i)) && !emotionTargets.includes(i) && !(opts.fluxFinish && list[i]!.mods.some((m) => isWantedRes(m.mod.id)))));
  // With Whittling in play, the level line its `lo` axis counts junk under (markovWhittle.ts).
  const whittle = whittleAxis ? { ...whittleFloorOf(list, opts.whittleLevelLines), ...whittleWorth(opts.warmFrom?.values) } : undefined;
  const onlyCanonical = canonicalFilterFor(classes);
  // Only enumerate the rarities the craft can actually occupy. A from-item craft is Rare throughout,
  // so it keeps exactly the state space (and solve time) it had before rarity existed; a craft that
  // starts lower has to carry the rungs it climbs through.
  const rarities: McRarity[] = start.rarity === 'rare' ? ['rare']
    : start.rarity === 'magic' ? ['magic', 'rare']
    : ['normal', 'magic', 'rare'];
  const plainStates = enumerateStates(n, side, desecratable, rarities, conflicts, onlyCanonical, limits, contempt || reshaped, emotionTargets, craftedJunk,
    list.reduce((m, t, i) => (representative(t).standIn ? m | bit(i) : m), 0));
  // Every Rare state again with each of its mods locked, when the Fracturing Orb is in play.
  const lockedStates = !fracture ? plainStates : [...plainStates, ...plainStates.flatMap((k) => fracturedVariants(k, n))];
  // And every state again with some of its junk below the targets' levels, when Whittling is in play.
  // A target's mods and their siblings land as targets or `blocked`, never as junk the axis counts.
  const notJunk = new Set([...list.flatMap((t) => t.mods.map((m) => m.mod.id)), ...siblings.blocks.keys()]);
  // …and, where the number stays exact, a bucket per blocked position, which a permutation carries along.
  const blockedLines = trackOffTier && whittle && tracksBlocked(whittle.lines.length, n) ? whittle.lines.length : 0;
  const encode = encoderFor(classes, blockedLines);
  const live = whittle ? liveBuckets(data, pools, level, whittle.lines, start, notJunk, blockedLines > 0 ? { list, blocks: siblings.blocks } : undefined) : undefined;
  // The lattice: every level-free state, and with Whittling every spelling of their junk's (and off-tier
  // mods') levels — told by `isLowVariant` rather than listed, since a craft can have millions of them and
  // the solve builds only those it reaches. A spelling the encoder would rearrange is one no move names.
  const lockedSet = new Set(lockedStates);
  /**
   * The lattice's locked spellings, with those of several Forgemarks reforged at once (`FRAC_MULTI`, markovForgemark.ts):
   * not listed (a craft can reach only a few of them), but told from the unlocked state they lock: a Rare one, and
   * either the dead lock or two or more of its own wanted mods.
   */
  const multiLocks = fracture && forgeStrengths.length > 0;
  const lockedOk = (k: StateKey): boolean => {
    if (lockedSet.has(k)) return true;
    if (!multiLocks) return false;
    const code = fracCodeOf(k);
    if (code < FRAC_MULTI) return false;
    const plain = k.slice(0, k.indexOf('|')) as StateKey;
    if (!lockedSet.has(plain)) return false;
    const st = decodeState(plain);
    const mask = lockedTargets(code);
    return st.rarity === 'rare' && (code === FRAC_MULTI_DEAD || (popcount(mask) > 1 && (st.present & mask) === mask));
  };
  /** Whittling only after the fracture (`MarkovOptions.whittleAfterFracture`), on a craft carrying both. */
  const afterFracture = opts.whittleAfterFracture === true && fracture && whittle !== undefined;
  const inLattice = (k: StateKey): boolean => {
    // A marked item (Essence of the Abyss, markovAbyss.ts) is its unmarked state's, on a Rare.
    if (k.startsWith('!')) return (abyssMark !== undefined || isPend(k)) && decodeState(k).rarity === 'rare' && inLattice(withoutMark(k));
    // An item of unknown levels (`whittleAfterFracture`) is its known spelling's state, read without levels.
    if (k.endsWith('?')) return afterFracture && lockedOk(k.slice(0, -1) as StateKey);
    if (lockedOk(k)) return true;
    if (!whittle || !isLowVariant(k, whittle.lines.length, n, live)) return false;
    if (!lockedOk(k.replace(/~\d+/, '') as StateKey)) return false;
    if (blockedLines === 0) return true;
    const st = decodeState(k);
    return withFrac(encode(st.present, st.blocked, st.jp, st.js, st.flagged, st.rarity, st.extra ?? 0, st.lo ?? 0), st.frac) === k;
  };
  const s0 = classifyStart(data, start, list, idxOf, siblings.blocks, false, whittle?.lines, blockedLines > 0);

  /**
   * A regular Essence needs a MAGIC item, so a held Rare can never apply one.
   *
   * `enumerateStates` gives a Rare start the single `['rare']` rung, so no Magic state exists and the
   * essence action is never built — the craft is genuinely unreachable rather than merely dear. Without
   * this the solve dies as the generic "no policy reaches the target", which tells the reader nothing
   * they can act on. Named here instead, with the rule that causes it.
   *
   * Only when the target is NOT already satisfied: an essence mod sitting on the Rare at or above its
   * wanted tier is simply `present` in `s0`, and that craft needs no Essence at all.
   */
  if (start.rarity === 'rare') {
    // Per SLOT, as the crafted cap is: a regular-essence ALTERNATIVE of a mod that also rolls ("Life, rolled
    // or from its essence") is only a member that can never land, and the slot still fills by its other one.
    // Refused only where a slot is left without enough members that can.
    const never = (i: number): boolean => representative(list[i]!).source === 'essence' && !has(s0.present, i);
    const short = slotMasks.findIndex((m, k) => {
      let can = 0;
      for (let i = 0; i < n; i++) if (has(m, i) && !never(i)) can |= bit(i);
      return modsIn(can) < needs[k]!;
    });
    const stuck = short < 0 ? -1 : list.findIndex((_, i) => has(slotMasks[short]!, i) && never(i));
    if (stuck >= 0) {
      const mod = representative(list[stuck]!);
      return fail(`${mod.id} can only be added by a regular Essence, which needs a Magic item — `
        + 'this one is already Rare, so no route reaches it (a Perfect Essence works on a Rare, '
        + 'a regular one does not)');
    }
  }
  // Where "start over" lands: the item you began with, which for a from-white craft is the bare base.
  // Built here rather than later because the action space closes over it.
  // A held jewel's "+1 allowed" mod is part of it: without it the plan was the one for a jewel missing the mod.
  // Its low-level junk too (`lo`), or the cost read here was that of an item whose junk all sits above the Whittling
  // line (2026-12-30: a held Sceptre stated at 1,561 ex, played out at 918). Whittling only after the fracture reads no
  // level before it, so there the start has none.
  const restartKey = encode(s0.present, s0.blocked, s0.jp, s0.js, s0.flagged, s0.rarity, s0.extra ?? 0, afterFracture ? 0 : s0.lo ?? 0);

  /**
   * The item already IS the target. Answer here, before a lattice exists.
   *
   * Not a micro-optimisation — it is reachable in two clicks and it was costing real time. The Item
   * tab's **Copy my current mods** sets every target to `tiers.length`, the WORST tier, so whatever
   * you hold satisfies it by construction; Compute then solved the whole state space to reach zero.
   * Measured on a finished 6-mod Wand: **16.3 s on Standard and 71.1 s on Exhaustive**, and Standard
   * ran out of clock on the way, so it came back `bound: 'lower'` on a cost of zero and the panel
   * rendered "≥ 0 ex" under the heading `True expected cost`. The step planner beside it has always
   * short-circuited this (`fromItem.ts`, the `steps: []` frontier) — only the MDP did the work.
   *
   * `isAccepting` is the same predicate `goalKeys` is built from below — same `spare` and all — so this
   * cannot disagree with the solver about what "finished" means: every slot filled, Rare, and no more
   * junk (a low roll beside the mod that fills its slot included) than the free slots allow.
   *
   * The node is built exactly as the graph BFS builds one, from `s0` rather than from constants. That
   * mattered before as a way to keep one construction instead of two that could drift apart, and it
   * matters more now: with a free slot the finished item may genuinely carry junk, so `junkPrefixes`
   * and `junkSuffixes` are read off `s0` rather than assumed empty. Start and goal are the same square, so there
   * is nothing to walk: no edges, and an empty policy (which is also what a test can assert on to
   * prove the lattice was never built, without timing anything).
   */
  if (accepts(s0) && !(opts.boneFreeEnd && s0.flagged !== FLAG_NONE)) {
    return {
      expectedCost: fillCostOf(s0),
      feasible: true,
      converged: true,
      bound: 'exact',
      nodes: [{
        key: restartKey,
        present: list.filter((t, i) => !t.obstacle && has(s0.present, i)).map(idsOf),
        blocked: list.filter((_, i) => has(s0.blocked, i)).map(idsOf),
        ...(list.some((t, i) => t.obstacle && has(s0.present, i))
          ? { obstacles: list.filter((t, i) => t.obstacle && has(s0.present, i)).map(idsOf) } : {}),
        junkPrefixes: s0.jp,
        junkSuffixes: s0.js,
        rarity: s0.rarity,
        ...flagFieldsOf(s0, list.map(idsOf), siblings.obstacles),
        isStart: true,
        isGoal: true,
        depth: 0,
        expectedCost: fillCostOf(s0),
        visitRate: 1,
      }],
      edges: [],
      policy: new Map(),
      ...(fluxCostOf(s0) > 0 ? { fluxUsed: true as const } : {}),
    };
  }
  const { actionsOf, rust, whittleLuckiest } = createActionSpace({
    data, prices, level, pools, list, side, desecratable, encode, limits, siblings,
    ...(craftedTargets > limits.crafted ? { craftedCap: limits.crafted } : {}),
    ...(abyssMark ? { abyssMark } : {}),
    ...(heldMarkAt >= 0 ? { heldMark: heldMarkAt } : {}),
    junkFamilies: opts.junkFamilies !== false,
    bossTargetable: bossOmenAllowed(start.base.category),
    ...(contempt ? { contempt: contemptName } : {}),
    ...(start.base.emotions ? { emotions: start.base.emotions } : {}),
    ...(pairs.length ? { pairs } : {}),
    ...(opts.policy ? { policy: opts.policy } : {}),
    ...(fracture ? { fracture: true } : {}),
    ...(fracture && forgeStrengths.length ? { forgemarks: forgeStrengths } : {}),
    ...(opts.severalForgemarks === true ? { severalForgemarks: true } : {}),
    ...(bloodMarks.length ? { bloodmarks: bloodMarks } : {}),
    ...(whittle ? { whittle: { ...whittle, blocked: blockedLines > 0 } } : {}),
    ...(afterFracture ? { whittleAfterFracture: true } : {}),
    ...(catalysts.length ? { catalysts } : {}),
    ...(opts.lockPrice !== undefined ? { lock: { price: opts.lockPrice, ...withWorth(lockWorth(opts.warmFrom?.values)) } } : {}),
    ...(opts.restartCost === undefined
      ? {}
      : { restart: { cost: opts.restartCost, dist: new Map([[restartKey, 1]]) } }),
  });


  /*
   * The goal states — found by TESTING the lattice, not by naming keys.
   *
   * This used to construct `present === (1<<n)-1` directly and add one key per value of the flag axis
   * (a finished item is finished whether or not a Desecration placed one of its mods; keying only
   * FLAG_NONE once left bone-ending crafts with no terminal to work back from, and VI ground through
   * its whole budget on a problem with no fixed point).
   *
   * Naming keys cannot express slot alternatives. With `slot 3 = {Cold, Lightning, Chaos}` the state
   * holding all three has four prefixes, so `enumerateStates` never emits it — the old goal named a
   * state that does not exist while missing every state that actually finishes the craft, and the
   * solve reported the target unreachable. Filtering the lattice instead has both properties for free:
   * it can only ever name states that exist, and it accepts any one member per slot.
   *
   * `isAccepting` still demands a Rare, and no more junk than `spare` allows, so this is
   * the same standard of "finished" as before — with every slot a singleton and no free slots it
   * reproduces the old set exactly, which the test suite asserts against a from-white craft.
   */
  // A state holding TWO carved targets is never a goal, though it is in the lattice. No action reaches it
  // (a bone needs an item with no bone-placed mod, and a carved mod only arrives by bone — see above),
  // but the goal box is DRAWN from the first finished state below, and on a two-slot carved craft that
  // was this impossible item: `never finishes on an item holding two carved mods` caught it once the
  // free orbs it had been routing through stopped being free (TODO 12d). Excluding it from the goal set
  // moves no reachable value, and makes the game rule hold in the state space rather than on one path.
  const carvedMask = list.reduce((m, _, i) => (desecratedBit(i) ? m | bit(i) : m), 0);
  const goalKeys = new Set<StateKey>();
  for (const k of lockedStates) {
    const st = decodeState(k);
    if (popcount(st.present & carvedMask) > 1) continue;
    if (opts.boneFreeEnd && st.flagged !== FLAG_NONE) continue;
    if (accepts(st)) goalKeys.add(k);
  }
  if (goalKeys.size === 0) return fail('no legal item satisfies every slot of this target');
  // The canonical goal for DISPLAY: the *barest* finished item — the one that fills each slot once and
  // carries nothing more. `allStates` is enumerated present-ascending with FLAG_NONE first, which used
  // to make the first FLAG_NONE hit that item by itself. Free slots break that: they admit goal states
  // holding junk, and those sort no later than the clean one, so the empty junk fields are now asked for
  // rather than relied upon. A junk-carrying goal is a perfectly good place to STOP — it just isn't the
  // one to draw as "the item you're aiming at".
  const bareGoal = (k: StateKey): boolean => {
    const s = decodeState(k);
    return s.flagged === FLAG_NONE && s.jp === 0 && s.js === 0 && s.blocked === 0;
  };
  const keys = [...goalKeys];
  // Whether a play-out stops here. A marked item is never finished, as the solve has it (`goalKeys` holds no Mark): the
  // plan still spends a Desecration on the Mark, so one that stopped there under-read the cost (solveAudit.test.ts).
  const finishes = (s: McState): boolean => s.mark !== true && !(opts.boneFreeEnd && s.flagged !== FLAG_NONE)
    && accepts(s);
  // Finished is a matter of what is on the item, never of the levels it reads.
  const isGoalKey = (k: StateKey): boolean => goalKeys.has(k)
    || ((k.includes('~') || k.endsWith('?')) && goalKeys.has(k.replace(/~\d+/, '').replace(/\?$/, '') as StateKey))
    // Several marks' lock (`FRAC_MULTI`): finished as the item it locks is.
    || (multiLocks && fracCodeOf(k) >= FRAC_MULTI && goalKeys.has(k.slice(0, k.indexOf('|')).replace(/~\d+/, '') as StateKey)
      && fluxTurns(decodeState(k)));
  const goalKey = keys.find(bareGoal) ?? keys.find((k) => decodeState(k).flagged === FLAG_NONE) ?? keys[0]!;
  // The dominant cost of the whole solve: one full action set, with its outcome distribution, per
  // state. The lattice's size bounds the loop, so progress here reads against it.
  const report = opts.onProgress;

  // ── Compile the lattice to dense numeric arrays ─────────────────────────────
  // Value iteration is arithmetic, but the natural representation (string StateKeys in Maps) makes it
  // arithmetic *through a hash table*: at 6 targets the inner loop did ~3.5 BILLION string-keyed Map
  // lookups and took ~51s. Compiling once to integer indices + typed arrays makes the loop pure
  // indexed maths. Entry order is preserved exactly as the Maps iterated (insertion order), so the
  // floating-point sums are bit-identical to the Map version — the speedup is free of behaviour.
  //
  // Only the states the craft can REACH are built: from the start, and from every clean item (no junk,
  // nothing off tier, no level read), which `startCandidates` prices. A state nothing reaches cannot change
  // any value that is read, so leaving it out is exact — and on a Whittling craft that tracks levels most
  // spellings are such states: a held pair of boots reaches 50,953 of its 127,172 (2026-11-18). `inLattice`
  // stays the check that every move lands inside the lattice.
  const allStates: StateKey[] = [];
  const idxOfState = new Map<StateKey, number>();
  /**
   * A fractured item the plan never carries on from: the lock never comes off (no move removes a fractured
   * mod), so a locked target below its tier stays blocked and never fills its slot, and locked junk is given
   * up on too, even where the finished item has a spare slot for it, or another copy could fill the slot (the maintainer's call 2026-11-19: `junkLockRestarts` says so where it could matter). On a held
   * Quarterstaff with every slot a target, every junk lock and half of every target lock.
   */
  const lockedDead = (st: McState): boolean => {
    if (!st.frac) return false;
    if (st.frac === FRAC_MULTI_DEAD) return true;
    const locked = lockedTargets(st.frac);
    // A locked resistance no Flux can turn any more is locked junk too.
    if (locked !== 0) return (st.blocked & locked) !== 0 || (fluxSiblings & locked) !== 0;
    return fracJunkSide(st) !== undefined;
  };
  /**
   * The moves a state weighs. On a dead lock (`lockedDead`), nothing reached can finish, so starting over
   * (where the craft can) is the only one, and nothing behind the others is built. And where the craft cannot
   * start over, a dead lock is a dead end, so a Fracturing Orb that can land on one is never worth playing: the
   * orb is weighed only on an item whose every lock could finish, and the pieces after it (markovSplit.ts)
   * are entered only there (a held Quarterstaff, 2026-11-19).
   */
  const restartable = opts.restartCost !== undefined;
  const worthWeighing = (st: McState, all: ActionDef[]): ActionDef[] => {
    if (lockedDead(st)) return all.filter((d) => d.action.currency === 'restart');
    if (restartable || st.frac) return all;
    // A Forgemark locks what it rolls the same way: one that can land a dead lock is passed over likewise.
    return all.filter((d) => (d.action.currency !== 'fracture' && d.action.currency !== 'forgemark' && d.action.currency !== 'bloodmark')
      || ![...d.dist.keys()].some((k) => lockedDead(decodeState(k))));
  };
  if (opts.checkRoute && opts.playRoute) {
    const replay = playRoute(opts.checkRoute, {
      data, start, list, idxOf, encode, blocks: siblings.blocks, isGoal: finishes, costOf: (a) => actionCostOf(prices, a),
      ...(fracture ? { fracture: true } : {}), ...(abyssMark ? { abyssMark } : {}), ...(heldMark ? { heldMark } : {}),
      ...(afterFracture ? { whittleAfterFracture: true } : {}),
      ...(whittle ? { whittleLines: whittle.lines, trackBlocked: blockedLines > 0 } : {}),
      ...(prices.omens[ECHOES_OMEN] !== undefined ? { echoesCost: prices.omens[ECHOES_OMEN] } : {}),
    }, opts.playRoute);
    return { ...fail('played, not solved'), routeCheck: playedAs(opts.checkRoute, replay), replay };
  }
  if (opts.checkRoute) {
    const routeCheck = (opts.recostRoute === true ? recostRoute : checkRoute)(opts.checkRoute, {
      movesAt: (st, want) => worthWeighing(st, actionsOf(st, undefined, want)), decode: decodeState, isGoal: isGoalKey, finishCost: fillCostOf,
      startKey: restartKey, ...(opts.maxMillis === undefined ? {} : { deadline: Date.now() + opts.maxMillis }),
      ...(opts.tolerance === undefined ? {} : { tolerance: opts.tolerance }),
    });
    return routeCheck.ok
      ? { expectedCost: routeCheck.expectedCost, feasible: true, converged: true, bound: opts.recostRoute === true ? 'upper' : 'exact', nodes: [], edges: [], policy: new Map(), routeCheck: { ...routeCheck, rolls: sideRolls(data, pools, start.level, siblings) } }
      : { ...fail(routeCheck.reason), routeCheck };
  }
  /**
   * A piece of a split solve (`envelope.only`, markovSplit.ts) opens every state of its own it finds, so the
   * ones found so far are a floor on what it will open: past the cap it is too big already, before most of
   * them are built (a held Quarterstaff's unlocked part with every level tracked: 307 s of building, 2026-11-19).
   */
  const pieceOf = opts.envelope?.only;
  let pieceFound = 0;
  const add = (k: StateKey): number => {
    const j = allStates.length; allStates.push(k); idxOfState.set(k, j);
    if (pieceOf?.(k) && !isGoalKey(k)) pieceFound++;
    return j;
  };
  const indexOf = (k: StateKey): number | undefined => idxOfState.get(k) ?? (inLattice(k) ? add(k) : undefined);
  /** `indexOf` of a state another build of this very lattice holds (`PriorMoves.lattice`): one of it, so not asked again. */
  const indexOfHeld = (k: StateKey): number => idxOfState.get(k) ?? add(k);
  /** What `inLattice` turns on besides the craft itself, which a split's builds share. */
  const lattice = `${fracture}/${whittleAxis}/${blockedLines}/${afterFracture}`;
  // Without Whittling the whole lattice is built, in the order its sweeps and recordings were made on.
  if (!whittle) for (const k of lockedStates) indexOf(k);
  indexOf(restartKey);
  indexOf(goalKey);
  for (const k of lockedStates) {
    if (k.includes('|')) continue;
    const st = decodeState(k);
    if (st.jp + st.js === 0 && st.blocked === 0) indexOf(k);
  }
  // Each state's actions are compiled as they are built, and their outcome maps (string-keyed, the bulk
  // of the solve's memory) are let go at once: only an unlocked state's are kept, for its locked twins.
  // Holding every one first ran a fractured, whittled Bow (157,171 states) out of a 2 GB heap (2026-11-18).
  const twinDefs = new Map<StateKey, ActionDef[]>();
  // How many locked twins each unlocked state still has to build: its moves are dropped after the last.
  const twinsLeft = new Map<StateKey, number>();
  // (Reached in any order with Whittling, a twin may come first: then its moves are simply built afresh.)
  if (!whittle) for (const k of lockedStates) {
    const bar = k.indexOf('|');
    if (bar >= 0) twinsLeft.set(k.slice(0, bar) as StateKey, (twinsLeft.get(k.slice(0, bar) as StateKey) ?? 0) + 1);
  }

  // Each move is a row of `moves` (markovMoves.ts): its self-loop hoisted out, its outcomes in packed
  // pools. Its fields, by the names the readers below use: `cost`; `selfProb`, P(it leaves the state
  // unchanged), divided out rather than iterated; `to`/`prob`, its destinations and odds, self-loop
  // EXCLUDED (for an OFFER nothing is hoisted: see `offer`); `isRestart`, "bin it and buy another base" —
  // the one move phase A leaves out; `offer`, the draws shown to the player, of which they keep the best
  // (1 for an ordinary move, see `valueOf`); `rerollCost`, what throwing the whole offer back once costs —
  // an Omen of Abyssal Echoes, spent only on the throw (Infinity for an offer with no reroll and for every
  // ordinary move); an offer's outcome `order`, KEPT sorted by V between calls so re-sorting is near-linear;
  // `pool`, a boss draw's count of distinct candidates, its offers shown without repeats (0 for a weighted
  // draw and every ordinary move, see `offerTail`, markovOffer.ts); `selfAt`, where the self-loop sat in
  // the outcome map (-1: none), so `landingsOf` rebuilds it in order.
  const moves = own.moves = moveStore(rustSolveOn());
  let cheapestAction = Infinity;
  let widestOffer = 0; // biggest outcome count among offer actions, to size the sort scratch once
  // One state's outcomes, before they are stored: reused, so compiling allocates per state only its rows.
  let scratchTo = new Int32Array(1024);
  let scratchProb = new Float64Array(1024);
  /** A state's moves, compiled into `moves`, outcomes indexed by `lookup`: what they count, in bytes. */
  const compileMoves = (key: StateKey, defs: readonly ActionDef[], lookup: (k: StateKey) => number | undefined, share = true): number | string => {
  let n = 0;
  const pending: MoveIn[] = [];
  for (const def of defs) {
    const isLock = def.lock !== undefined;
    const offer = isLock ? LOCK_OFFER : def.offer ?? 1;
    const isRestartAction = def.action.currency === 'restart';
    const from = n;
    let selfProb = 0;
    let selfAt = -1;
    for (const [toKey, p] of def.dist) {
      // The self-loop is hoisted out and divided away — but only for a single-draw action, where
      // "the state did not change" is a fixed probability. Under an offer it is whichever share of
      // the offers the player would keep, which moves with V, so there is nothing constant to hoist.
      // A Lock move's self-share is hoisted too: it is never worth the orb (markovLock.ts).
      if (toKey === key && offer <= 1) { selfProb += p; selfAt = n - from; continue; }
      const toIdx = lookup(toKey);
      // The lattice must be CLOSED under the action space. It always was, but the assertion was a
      // `!` — and `Int32Array.from([undefined])` is 0, so an action escaping the lattice would have
      // silently rewired itself to state 0 and quietly changed the answer. That became worth
      // guarding once `enumerateStates` started PRUNING states (mutually-exclusive families): the
      // pruning is only sound because no action can reach what it removes, and this is what makes
      // that claim fail loudly instead of invisibly.
      //
      // It now guards a second, sharper claim. CANONICALISATION keeps one spelling of each
      // interchangeable arrangement and drops the rest, so `canonicalFilterFor` (which decides what
      // the lattice holds) and `encoderFor` (which decides where an outcome points) must agree
      // exactly. They are built from the same function for that reason — and if they ever stop
      // agreeing, the very next outcome lands here rather than on a state that merely looks fine.
      if (toIdx === undefined) return `internal: ${def.action.currency} from ${key} leads to ${toKey}, which is not in the lattice`;
      if (n === scratchTo.length) {
        const t = new Int32Array(n * 2); t.set(scratchTo); scratchTo = t;
        const q = new Float64Array(n * 2); q.set(scratchProb); scratchProb = q;
      }
      scratchTo[n] = toIdx;
      scratchProb[n] = p;
      n++;
    }
    if (n - from > widestOffer && offer > 1) widestOffer = n - from;
    const end = n;
    // A weighted offer's candidate mods follow its odds (`MoveIn.end`, `atomBlock`), outcomes by index.
    const weighted = def.pool === WEIGHTED_POOL && offer > 1 && offer <= 3 && def.atoms !== undefined;
    if (weighted) {
      const index = new Map<StateKey, number>();
      let j = 0;
      for (const [toKey] of def.dist) index.set(toKey, j++);
      if (j !== end - from) return `internal: ${def.action.currency} from ${key}: its candidate mods do not line up with its outcomes`;
      const block = atomBlock(def.atoms.atoms.map((x) => ({ ...x, outs: x.outs.map(([k, f]) => [index.get(k) ?? -1, f] as const) })), def.atoms.scenarios);
      if (block.some((v) => v === -1)) return `internal: ${def.action.currency} from ${key}: a candidate mod lands outside its outcomes`;
      while (n + block.length > scratchTo.length) {
        const t = new Int32Array(scratchTo.length * 2); t.set(scratchTo); scratchTo = t;
        const q = new Float64Array(scratchProb.length * 2); q.set(scratchProb); scratchProb = q;
      }
      for (const v of block) { scratchTo[n] = -1; scratchProb[n] = v; n++; }
    }
    pending.push({
      action: def.action, cost: def.cost, selfProb, selfAt, offer, rerollCost: isLock ? def.lock : def.reroll?.cost ?? Infinity,
      // A Lock move keeps its state's index where an offer keeps its pool: its fallback is that state's best other move.
      pool: isLock ? idxOfState.get(key)! : weighted || def.pool !== WEIGHTED_POOL ? def.pool ?? 0 : 0, from, end, extra: n - end,
    });
    // The cheapest thing the craft can do, restart excluded — it sets both the default tolerance and
    // the factor that repairs the seed. Restart is left out because it is not in phase A, and because
    // a white base is free: a zero would make both meaningless.
    if (!isRestartAction && def.cost > 0 && def.cost < cheapestAction) cheapestAction = def.cost;
  }
  return moves.addState(pending, scratchTo, scratchProb, share);
  };
  /**
   * Moves are held while their outcomes fit `MOVE_BYTE_BUDGET`; past it a state's are built again each
   * time they are read, so memory stops growing with the craft and the arithmetic is the same — slower,
   * never dearer (the maintainer's call, 2026-11-18: "I don't mind being slower but it should still get
   * the cheapest cost"). Read through `moves.firstOf`, so every reader is the same for both.
   */
  let heldBytes = 0;
  const rebuild = (i: number): void => {
    const key = allStates[i]!;
    // Not shared: what a rebuild interns would be held for good, outside the budget.
    const st = decodeState(key);
    const r = compileMoves(key, isGoalKey(key) ? [] : worthWeighing(st, actionsOf(st)), (k) => idxOfState.get(k), false);
    if (typeof r === 'string') throw new Error(r); // it compiled once with the same moves
  };
  // An envelope search (markovEnvelope.ts) builds the moves of the states seeded above, of its members, and
  // of every state the old plan's move reaches from one of those; any other state is left unopened (fringe)
  // and priced by the old plan below.
  const env = opts.envelope;
  // A piece of a split solve (markovSplit.ts) also starts from states nothing it builds reaches.
  if (env?.seeds) for (const k of env.seeds) indexOf(k);
  // Per state index, typed and grown with the lattice rather than a Set or Map entry each (markovStateTables.ts).
  const opened = env ? new StateBytes(allStates.length) : undefined;
  if (opened) for (let i = 0; i < allStates.length; i++) opened.set(i, 1);
  /** Departures from the old plan on the way to an opened state (absent: 0). */
  const depthOf = new StateInts(0);
  const fringe: number[] = [];
  /** With `only`: every state an opened state's move can land on. */
  const touched = new StateBytes();
  let openedCount = 0;
  const prior = env?.only && opts.priorMoves && opts.priorMoves.builds.length > 0 ? opts.priorMoves.builds : undefined;
  const priorScratch: CopyScratch = { to: new Int32Array(1024), prob: new Float64Array(1024) };
  const tap = movesTap();
  tap?.build();
  // The Rust builds the moves where it is on (`rustMovesOn`), numbering outcomes through `indexOf` as the build does.
  // (Not under the shadow, which checks the TypeScript's moves against the Rust's as the TypeScript builds them.)
  const rustBuilds = rust !== undefined && rustMovesOn() && !rustShadow() ? rust : undefined;
  rustBuilds?.startBuild();
  const rustIndex = (k: string): number => indexOf(k as StateKey) ?? -1;
  let built: ReturnType<RustMoves['build']>;
  // Whether each state is finished, asked once here (a few regular expressions a key): every solve of this build
  // reads it again (`goalAt`, below), and the split solves one build dozens of times (markovSplit.ts).
  const goalSeen: number[] = [];
  for (let i = 0; i < allStates.length; i++) {
    const key = allStates[i]!;
    const goal = isGoalKey(key);
    goalSeen[i] = goal ? 1 : 0;
    if (env && !goal && (env.only ? !env.only(key) : opened!.get(i) === 0 && !env.members.has(key))) { moves.hold(i, moves.size(), 0); fringe.push(i); continue; }
    // Copied off a prior build where one holds them (markovPriorMoves.ts): the same moves, their destinations numbered
    // as a fresh build numbers them. Only with `only`, where no twin's moves are kept (below), so skipping this
    // state's twin bookkeeping changes nothing.
    const copied = prior ? copyMoves(prior, key, (k, from) => (from.lattice === lattice ? indexOfHeld(k) : indexOf(k)), i, priorScratch) : undefined;
    const before = moves.mark();
    let bytes: number | string;
    let count: number;
    if (copied) {
      bytes = moves.addCopied(copied);
      count = copied.count;
      if (copied.widest > widestOffer) widestOffer = copied.widest;
      if (copied.cheapest < cheapestAction) cheapestAction = copied.cheapest;
    } else if ((built = rustBuilds && !tap && !goal ? rustBuilds.build(decodeState(key), restartable, i, rustIndex) : undefined)) {
      // Built by the Rust (rustProgram.ts `RustMoves.build`): the same moves, compiled there.
      bytes = moves.addState(built.moves, built.to, built.prob, true);
      count = built.moves.length;
      for (const mv of built.moves) {
        if (mv.end - mv.from > widestOffer && mv.offer > 1) widestOffer = mv.end - mv.from;
        if (mv.action.currency !== 'restart' && mv.cost > 0 && mv.cost < cheapestAction) cheapestAction = mv.cost;
      }
    } else {
      // A locked state's moves that remove nothing are its unlocked twin's, relabelled, when the twin was
      // built first (else they are built afresh, the same moves) — see `actionsOf`.
      const st = decodeState(key);
      const twin = st.frac ? key.slice(0, key.indexOf('|')) as StateKey : undefined;
      const defs = goal ? [] : worthWeighing(st, actionsOf(st, twin !== undefined ? twinDefs.get(twin) : undefined));
      tap?.state(key, defs);
      if (twin !== undefined) {
        const left = (twinsLeft.get(twin) ?? 1) - 1;
        twinsLeft.set(twin, left);
        if (left === 0) twinDefs.delete(twin);
      } else if ((twinsLeft.get(key) ?? 0) > 0 && !env?.only) twinDefs.set(key, defs);
      bytes = compileMoves(key, defs, indexOf);
      count = defs.length;
    }
    if (typeof bytes === 'string') return fail(bytes);
    const mFirst = moves.firstAdded();
    const mEnd = mFirst + count;
    if (env?.only) {
      openedCount++;
      if (copied) touched.setAll(copied.to, 0, copied.landings, 1);
      else for (let m = mFirst; m < mEnd; m++) {
        const at = moves.toAt(m);
        touched.setAll(moves.out[at >>> OUT_SHIFT]!, at & OUT_MASK, moves.len(m), 1);
      }
    } else if (env) {
      openedCount++;
      // The old plan's move opens where it lands, at this state's depth; any other move one deeper, up to
      // `env.depth` departures from the old plan along a path.
      const d = depthOf.get(i);
      const fm = env.follow(key);
      const want = fm === undefined ? undefined : JSON.stringify(fm);
      for (let m = mFirst; m < mEnd; m++) {
        const follows = want !== undefined && moves.actionKey(m) === want;
        const next = follows ? d : d < env.depth ? d + 1 : -1;
        if (next < 0) continue;
        for (let jj = 0, K = moves.len(m); jj < K; jj++) {
          const j = moves.to(m, jj);
          if (opened!.get(j) === 0 || depthOf.get(j) > next) { opened!.set(j, 1); depthOf.set(j, next); }
        }
      }
    }
    if (heldBytes + bytes <= (opts.moveByteBudget ?? MOVE_BYTE_BUDGET)) {
      moves.hold(i, mFirst, count);
      if (heldBytes <= bigSolve.bytes && heldBytes + bytes > bigSolve.bytes) bigSolve.listener?.();
      heldBytes += bytes;
    }
    else if (blockedLines > 0 && env?.only) {
      // A piece of the split solve (markovSplit.ts) read without its buckets spells its states another way and
      // is thrown away there (`offTierUntracked`): say too big at once rather than solve it again first.
      return fail('too big to weigh the Omen of Whittling and the Fracturing Orb together', { tooBig: true });
    } else if (blockedLines > 0) {
      // Off-tier levels multiply the states (15,552 → 136,608 on a 5 of 6 T1 Wand, 2026-11-18), and moves
      // rebuilt on every read made that solve run past half an hour, which then fell back to the price
      // WITHOUT Whittling. A craft whose tracked moves outgrow the budget is solved without the buckets
      // instead: fast, never whittling beside an off-tier mod, and it says so.
      if (!rustShadow()) rust?.free();
      return UNTRACKED;
    } else { moves.dropTo(before); moves.skip(i, count); }
    // Building the moves is most of this loop, so it reports as that phase; compiling them is a share of it.
    if (report && i % PROGRESS_STRIDE === 0) report({ phase: 'actions', done: i, total: Math.max(lockedStates.length, allStates.length) });
    if (opts.buildBy !== undefined && i % PROGRESS_STRIDE === 0 && Date.now() > opts.buildBy) {
      return fail('ran out of time building the moves', { stoppedEarly: true });
    }
    // A craft that reaches more states with off-tier levels than a solve can hold is solved without them;
    // one with a gated move but no buckets left to drop is too big to weigh that move at all.
    if ((whittle || fractureAxis) && (env ? Math.max(openedCount, pieceFound) : allStates.length) > (opts.reachedStateCap ?? REACHED_STATE_CAP)) {
      // (A piece of the split solve too: one solved again without the buckets is thrown away there.)
      if (blockedLines === 0 || env?.only) return fail('too big to weigh the Omen of Whittling or the Fracturing Orb', { tooBig: true });
      if (!rustShadow()) rust?.free();
      return UNTRACKED;
    }
  }
  moves.seal(rebuild);
  if (!rustShadow()) rust?.free();
  opts.priorMoves?.release();
  delete priorScratch.seen; // (it holds the priors: let them go with them)
  const N = allStates.length;
  /** 1 where the state is finished (`isGoalKey`), with what finishing there costs (`fillCostOf`): read by every solve. */
  const goalAt = new Uint8Array(N);
  const goalFill = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    if ((i < goalSeen.length ? goalSeen[i] === 1 : isGoalKey(allStates[i]!))) { goalAt[i] = 1; goalFill[i] = fillCostOf(decodeState(allStates[i]!)); }
  }
  goalSeen.length = 0;
  report?.({ phase: 'actions', done: allStates.length, total: allStates.length });
  report?.({ phase: 'compile', done: 1, total: 1 });
  // The seeded solve's guessed plan, kept for this build's next solve with the same seed and flags (markovSeedMemo.ts).
  const seedMemo = new SeedMemo<PlanSeed>();
  // The "can finish" flags of this build's last solve, with the goals they were read from (markovReachMemo.ts).
  const reachMemo = new ReachMemo();
  // Everything above builds the lattice and its moves; nothing below changes them. So a caller that prices the
  // unopened states again (markovSplit.ts: starting over, at each price it tries) solves the same moves again
  // with `solveBuilt` (`onBuilt`) rather than building them again, which was most of every such solve: 10.8 s of
  // 16.1 s on a T1 Wand's step 2 able to start over (2026-12-03). The solve below reads the build and never
  // writes it, so each solve is the one a fresh build would give.
  /** The sweeps in Rust (rustSolve.ts), for one `solveBuilt` call; undefined: all TypeScript. */
  let rs: RustSolve | undefined;
  const solveBuilt = (upper: Envelope['upper'] | undefined, planLater = false): MarkovResult => {
    try { return solveBuiltOnce(upper, planLater); } finally { rs?.free(); rs = undefined; }
  };
  const solveBuiltOnce = (upper: Envelope['upper'] | undefined, planLater: boolean): MarkovResult => {

  // ── Can the goal actually be reached? ───────────────────────────────────────
  // Computed BEFORE value iteration, because VI cannot discover it and is actively harmed by it. A
  // state with no route to the goal has no finite value, but nothing stops VI backing one up: each
  // sweep adds another action's cost, so its V climbs without bound. That never settles, `delta` never
  // falls under `tolerance`, and the solve reports `converged: false` however long it runs — measured
  // on a 2-target armour craft as E growing 11.4M → 113.6M ex when the sweep cap rose 10x. The start's
  // own value had stabilised the whole time; the flag was being poisoned by states the answer does not
  // depend on. Dead states are pinned at Infinity instead, which is both true and useful: an action
  // with any chance of landing in one is then correctly worth Infinity.
  //
  // "Reaches" means ALMOST SURELY, not "with some chance". The weaker reading is only adequate while
  // every action can be retried — a one-in-a-million shot you may take again forever still has a
  // finite expected cost. This is the standard Prob1 fixpoint: shrink the candidate set S until every
  // state in it can reach the goal without any action escaping S.
  //
  // Computed TWICE, because the two solve phases have different action sets and so different dead
  // ends. Phase A runs push-forward only; a state only a restart can rescue is Infinity to phase A,
  // and it must know that or it grinds its budget converging on a value with no finite limit.
  const isGoalIdx = new Uint8Array(N); // a flag rather than a Set: this is read in the innermost loop
  /** A goal's value is what finishing there costs — 0 unless `fillOnFinish`. Every solve below seeds it. */
  const finishCost = new Float64Array(N);
  // (`allStates[i]` is numbered `i`: `goalAt` and `goalFill` are read where `isGoalKey` and `fillCostOf` were.)
  for (let i = 0; i < N; i++) if (goalAt[i] === 1) { isGoalIdx[i] = 1; finishCost[i] = goalFill[i]!; }
  // An unopened state ends the plan here at what the old plan pays from it, a cost it really achieves; one
  // the old plan has no plan from is a dead end (no moves, not a goal).
  const isFringe = new Uint8Array(N);
  if (env) for (const i of fringe) {
    isFringe[i] = 1;
    const u = upper?.(allStates[i]!);
    if (u !== undefined && Number.isFinite(u)) { isGoalIdx[i] = 1; finishCost[i] = u; }
  }
  const canRestart = opts.restartCost !== undefined;
  // The same goals give the same flags: a build solved again with them reads the ones it worked out.
  const { pushForward: canReachPushForward, withRestart: canReach } = reachMemo.get(isGoalIdx, () => {
    const pushForward = canFinish(moves, N, isGoalIdx, false);
    return { pushForward, withRestart: canRestart ? canFinish(moves, N, isGoalIdx, true) : pushForward };
  });
  rs = rustSolveOn() ? RustSolve.open(moves, N, isGoalIdx, canReach, canReachPushForward, finishCost) : undefined;

  // ── Value iteration ─────────────────────────────────────────────────────────
  // Standard stochastic-shortest-path VI: 0-initialise (a finite lower bound) and let values climb to
  // the fixed point. (An ∞-init + "skip any action with an ∞ outcome" scheme DEADLOCKS on the recovery
  // cycles here — e.g. {both targets + junk} ↔ {one target + junk} each need the other finite first —
  // so neither bootstraps. Every target is gettable by now, so the goal is reachable from every state
  // and VI converges to a finite V.) Each action solves its own self-loop via ÷(1 − pStay).
  //
  // …except when starting over is allowed, which breaks 0-init VI outright. `restart` costs about
  // nothing and lands on the start, so every state is worth `restartCost + V(start)` — and while V is
  // still near 0 that TIES with every other action, so early sweeps pick restart everywhere. VI
  // unpicks the tie only as the true values separate, which on a long-shot target outlasts any
  // budget. A truncated solve therefore returns a policy that bins the item in every state, including
  // states already holding a target mod: not a slow answer but a wrong one, and exactly what a 6-mod
  // from-white craft rendered — every box in the graph reading "Start over with a new base".
  //
  // So solve it in two phases. Phase A runs push-forward only (restart excluded), which 0-init VI
  // handles fine, and converges to V0. Phase B puts restart back and starts from V0 instead of 0.
  //
  // V0 is the value of a PROPER policy — one that always reaches the goal — so V0 ≥ V*, and
  //     T(V0) = min(T_pushForward(V0), restartCost + V0[start]) ≤ T_pushForward(V0) = V0,
  // i.e. V0 is excessive. Phase B's sweeps therefore DESCEND toward V* instead of climbing, and two
  // things follow. Every iterate stays above V*, so a truncated phase B reports "at most x" (see
  // `bound`) rather than the "at least x" a 0-init solve gives. And — the reason this is the fix and
  // not an optimisation — the greedy policy is sensible from the very first sweep: restart wins at a
  // state only where `restartCost + V[start]` genuinely beats digging out, so a state holding a target
  // keeps it, and the extracted route reaches the goal even when the solve stops early.
  /**
   * How close is close enough — a thousandth of the cheapest thing the craft can do.
   *
   * A craft with a free action (a missing price mints one — see CLAUDE.md) has no positive `cheapest`
   * to scale from, so it keeps the old flat default. Slow, but never wrong.
   *
   * There WAS a second half here: phase B is an upper bound because phase A reached a fixed point, and
   * stopping phase A at residual `tol` weakens that, so the seed was scaled by
   * `cheapest / (cheapest − tol)` to put it back on the excessive side. The derivation is sound
   * (`T(cV) <= c·T(V)` for `c >= 1` with positive costs) and the code was one line — and it did
   * nothing measurable. Removing it moved the answer in the FIFTH decimal at every tolerance from 1e-4
   * to 1.5e-1, in both directions, and never turned a violated bound into a satisfied one.
   *
   * The reason is that phase B's own truncation dwarfs the seed's shortfall: a descending sequence
   * stopping at Δ < tol still sits tol/(1−r) above its limit with r near 1, which is orders larger than
   * the seed could be low by. What actually holds the bound up is that margin, and it is measured, not
   * assumed — see "never quotes an upper bound below the converged cost". Keeping an unfalsifiable line
   * whose comment claimed to guarantee something it did not is worse than saying plainly what does.
   */
  const scaleAware = Number.isFinite(cheapestAction) && cheapestAction > 0;
  const tol = opts.tolerance ?? (scaleAware ? cheapestAction / 1000 : 1e-9);
  const maxIters = opts.maxIters ?? 100_000;
  /** Policy-improvement rounds. PI converges in a handful; this is a runaway guard, not a budget. */
  const maxRounds = opts.maxRounds ?? 200;
  const V = new Float64Array(N); // 0-initialised, as above
  // …except a goal, which is worth what finishing there costs. The sweeps never write a goal, so this
  // is where its value comes from, here and after every reset below.
  const seedGoals = (): void => { for (let i = 0; i < N; i++) if (isGoalIdx[i] === 1) V[i] = finishCost[i]!; };
  seedGoals();
  // Phase A's dead ends, a superset of phase B's. A state only a restart can rescue starts at Infinity,
  // which is still a valid seed for phase B — the seed only has to be an UPPER bound.
  for (let i = 0; i < N; i++) if (canReachPushForward[i] !== 1) V[i] = Infinity;
  // Reused by every offer evaluation; sized once so the hot loop allocates nothing.
  const keptScratch = new Float64Array(widestOffer);
  /** …with room for a hand of each side (`exactKeep`). */
  const handScratch = new Float64Array(2 * widestOffer);
  /** P(the offer was thrown back) in the latest `keepWeights` call, and the lines it was thrown back over — read straight after it, never later. */
  const settled: Settled = { thrown: 0, bar: Infinity, suffix: Infinity };
  /**
   * What the player keeps when an action shows several draws and they must take one.
   *
   * A Desecration offers three modifiers and you choose — so its value is not `Σ p·V` over one draw
   * but `E[min over the offer]`, which depends on V and cannot be folded into the distribution ahead
   * of time. Sort the outcomes by V ascending and let `T_k` be the tail sum from k. The player keeps
   * outcome k exactly when every draw landed in `{k…K}` but not all in `{k+1…K}`, so
   *
   *     P(keep k) = T_k^m − T_(k+1)^m       (m = offers shown)
   *
   * With m = 1 this collapses to `T_k − T_(k+1) = p_k`, i.e. the ordinary expectation — the identity
   * is one formula, not a special case bolted on. O(K log K) with K ≈ 10 outcomes, and only a
   * Desecration pays it. `T^m` is `offerTail` (markovOffer.ts): a boss draw's offers are distinct mods
   * of a small pool, so there it is the hypergeometric share instead of the independent power.
   *
   * A bone with no boss omen, or with one that can land on either side, is dealt by the rule of bone.ts, mod by mod
   * (`exactKeep`). A REROLL — an Omen of Abyssal Echoes, spent only when used (confirmed 2026-09-10) — is `settleOffer`'s
   * (markovOffer.ts): thrown back exactly when its best is worse than the omen plus a fresh offer, of the same side.
   * The value adds the omen's expected spend and leaves P(throw) in `settled.thrown` for the callers that need it alone.
   *
   * Fills `w` with the probability of ending on each outcome, indexed like `a.to`, and returns Σ w·V —
   * the action's value less its cost. `offerValue`, the closed-form evaluation and the published edges
   * all read it, so the three cannot disagree about what an offer is worth.
   *
   * The sort starts from the order the last call left: V moves little from one sweep to the next, so
   * insertion sort is close to linear. The value does not depend on how outcomes tied on V are ordered;
   * their individual weights do, so a caller that PUBLISHES or FREEZES the weights passes `fromStart`,
   * and ties split by index every time rather than by the history of the solve.
   */
  const { rows, mf, mi } = moves;
  const outCol = moves.out;
  const oddsCol = moves.odds;
  const firstRows = moves.firsts();
  const moveCounts = moves.counts();
  const keepCache = new Map<number, { pc: number; p0: number; order: Int32Array; w: Float64Array }>();
  // `exactKeep` reads nothing but the odds block, the offer and the order, and the blocks are shared: a held
  // Boots' 31,806 Desecration moves read 278 blocks, and its 377,195 misses above were 26,966 distinct inputs
  // (2026-12-04). So a miss is looked up by those inputs before it is worked out: the same call, the same numbers
  // (by number, not by a string spelling them: markovKeepShared.ts).
  const keepShared = new KeepShared(KEEP_SHARED);
  /** Offer `m`'s outcome order sorted by V: from the order it holds, or (`fromStart`) from its outcomes' own. */
  const sortOffer = (m: number, fromStart: boolean): void => {
    const K = moves.len(m);
    const at = moves.toAt(m);
    const T = outCol[at >>> OUT_SHIFT]!, t0 = at & OUT_MASK;
    const o0 = t0 + K; // the offer's order follows its destinations
    if (fromStart) for (let j = 0; j < K; j++) T[o0 + j] = j;
    for (let j = 1; j < K; j++) { // insertion sort by V ascending; K is tiny
      const cur = T[o0 + j]!;
      const cv = V[T[t0 + cur]!]!;
      let q = j - 1;
      while (q >= 0 && V[T[t0 + T[o0 + q]!]!]! > cv) { T[o0 + q + 1] = T[o0 + q]!; q--; }
      T[o0 + q + 1] = cur;
    }
  };
  const keepWeights = (m: number, w: Float64Array, fromStart = false): number => {
    const R = rows[m >>> MOVE_SHIFT]!, r = (m & MOVE_MASK) * R_STRIDE;
    const h = R[r + R_HEAD]!, at = R[r + R_TO]!;
    const F = mf[h >>> HEAD_SHIFT]!, fb = (h & HEAD_MASK) * F_STRIDE;
    const I = mi[h >>> HEAD_SHIFT]!, ib = (h & HEAD_MASK) * I_STRIDE;
    const K = I[ib + I_LEN]!;
    const T = outCol[at >>> OUT_SHIFT]!, t0 = at & OUT_MASK;
    const P = oddsCol[I[ib + I_PROB_CHUNK]!]!, p0 = I[ib + I_PROB]!;
    const offer = I[ib + I_OFFER]!, pool = I[ib + I_POOL]!;
    const o0 = t0 + K; // the offer's order follows its destinations
    sortOffer(m, fromStart);
    const rerollCost = F[fb + F_REROLL]!;
    if (pool === WEIGHTED_POOL) {
      // Worked out mod by mod from the candidate mods stored after its odds (`exactKeep`, markovOffer.ts).
      // The weights depend on the order alone, which settles early in a solve: kept per move with the
      // order and the odds they were read from, and reused only while all three match (`KEEP_CACHE` moves).
      const pc = I[ib + I_PROB_CHUNK]!;
      const sides = P[p0 + K + 1]!, all = sides * K;
      const hit = keepCache.get(m);
      let same = hit !== undefined && hit.pc === pc && hit.p0 === p0 && hit.order.length === K;
      if (same) for (let j = 0; j < K; j++) if (hit!.order[j] !== T[o0 + j]) { same = false; break; }
      if (same) return settleOffer(V, T, t0, K, sides, hit!.w, rerollCost, w, settled);
      let kept = keepShared.get(pc, p0, K, offer, T, o0);
      if (kept === undefined) {
        kept = handScratch;
        exactKeep(P, p0 + K, K, offer, (r) => T[o0 + r]!, handScratch);
        keepShared.set(pc, p0, K, offer, T, o0, handScratch, all);
      }
      if (hit !== undefined || keepCache.size < KEEP_CACHE) {
        const e = hit && hit.order.length === K && hit.w.length === all ? hit : { pc, p0, order: new Int32Array(K), w: new Float64Array(all) };
        e.pc = pc; e.p0 = p0;
        for (let j = 0; j < K; j++) e.order[j] = T[o0 + j]!;
        for (let j = 0; j < all; j++) e.w[j] = kept[j]!;
        keepCache.set(m, e);
      }
      return settleOffer(V, T, t0, K, sides, kept, rerollCost, w, settled);
    }
    let tail = 0;
    for (let j = 0; j < K; j++) tail += P[p0 + j]!;
    let tailPow = offerTail(tail, offer, pool);
    for (let j = 0; j < K; j++) {
      const idx = T[o0 + j]!;
      tail -= P[p0 + idx]!;
      const nextPow = offerTail(tail, offer, pool);
      handScratch[idx] = tailPow - nextPow;
      tailPow = nextPow;
    }
    return settleOffer(V, T, t0, K, 1, handScratch, rerollCost, w, settled);
  };
  const offerValue = (m: number): number => moves.cost(m) + keepWeights(m, keptScratch);
  /** Move `m`'s value against `V` as it stands. */
  const valueOf = (m: number): number => {
    if (moves.offer(m) === LOCK_OFFER) return lockValueRow(m, fallbackOf(moves.pool(m), moves.family(m)).v);
    return valueRow(m);
  };
  // ── Hinekora's Lock (markovLock.ts) ──
  /**
   * A Lock's fallback at state `i`: the best move there that spends no orb of family `fam`, and is neither a
   * Lock nor a start over. Its value against V and its move (−1: none). A state's Lock moves come last.
   */
  const fallbackOf = (i: number, fam: number): { v: number; m: number } => {
    const f = moves.firstOf(i);
    let v = Infinity, best = -1;
    for (let m = f, mEnd = f + moves.countOf(i); m < mEnd; m++) {
      if (moves.isRestart(m) || moves.offer(m) === LOCK_OFFER || (fam >= 0 && moves.family(m) === fam)) continue;
      const x = fallbackRow(m, i);
      if (x < v) { v = x; best = m; }
    }
    return { v, m: best };
  };
  const hasLock = opts.lockPrice !== undefined;
  /**
   * A Lock move played at state `i`, frozen at V as it stands (as an offer's keep rule is): the orb's outcomes the
   * plan uses, then the fallback's, weighted by how often the preview is turned down. `self` is the share that
   * returns to `i` (none of `to` is `i`); `cost` what one play spends on average, `spend` an Echoes omen's share.
   */
  const lockRow = (i: number, m: number): {
    to: number[]; p: number[]; self: number; cost: number; spend: number; fallback: number; bar: number; uses: number[];
  } => {
    const fb = fallbackOf(i, moves.family(m));
    const orb = moves.cost(m);
    const to: number[] = [], p: number[] = [];
    let decline = 0, used = 0, self = 0;
    const uses: number[] = [];
    // An outcome the state does not tell from the item before it: used like any other, it returns here.
    const selfP = moves.selfProb(m);
    if (selfP > 0 && lockUses(orb, V[i]!, fb.v)) { self = selfP; used = selfP; uses.push(i); } else decline = selfP;
    for (let j = 0, K = moves.len(m); j < K; j++) {
      const t = moves.to(m, j), q = moves.prob(m, j);
      if (lockUses(orb, V[t]!, fb.v)) { to.push(t); p.push(q); used += q; uses.push(t); } else decline += q;
    }
    let spend = 0;
    let cost = moves.rerollCost(m) + orb * used;
    if (decline > 0 && fb.m < 0) cost = Infinity;
    else if (decline > 0) {
      const y = fb.m;
      cost += decline * moves.cost(y);
      const K = moves.len(y);
      if (moves.offer(y) <= 1) {
        self += decline * moves.selfProb(y);
        for (let j = 0; j < K; j++) { to.push(moves.to(y, j)); p.push(decline * moves.prob(y, j)); }
      } else {
        const w = new Float64Array(K);
        keepWeights(y, w, true);
        if (settled.thrown > 0) spend = decline * settled.thrown * moves.rerollCost(y);
        for (let j = 0; j < K; j++) {
          const t = moves.to(y, j);
          if (t === i) self += decline * w[j]!;
          else { to.push(t); p.push(decline * w[j]!); }
        }
      }
    }
    return { to, p, self, cost, spend, fallback: fb.m, bar: fb.v - orb, uses };
  };
  /** A Lock move's value with its fallback worth `W`: `lockValueOf` on the move's row. */
  const lockValueRow = (m: number, W: number): number =>
    lockValueOf(moves.rerollCost(m), moves.cost(m), moves.selfProb(m), V[moves.pool(m)]!, W, moves.len(m), (j) => moves.prob(m, j), (j) => V[moves.to(m, j)]!);
  /** `valueOf` for a move that is no Lock. */
  const valueRow = (m: number): number => {
    const R = rows[m >>> MOVE_SHIFT]!, r = (m & MOVE_MASK) * R_STRIDE;
    const h = R[r + R_HEAD]!, at = R[r + R_TO]!;
    const F = mf[h >>> HEAD_SHIFT]!, I = mi[h >>> HEAD_SHIFT]!, ib = (h & HEAD_MASK) * I_STRIDE;
    if (I[ib + I_OFFER]! > 1) return offerValue(m);
    const fb = ib >> 1;
    const selfProb = F[fb + F_SELF]!;
    if (selfProb >= 1 - 1e-12) return Infinity; // an action that only loops back can't make progress
    const K = I[ib + I_LEN]!;
    const T = outCol[at >>> OUT_SHIFT]!, t0 = at & OUT_MASK;
    const P = oddsCol[I[ib + I_PROB_CHUNK]!]!, p0 = I[ib + I_PROB]!;
    let s = 0;    for (let j = 0; j < K; j++) s += P[p0 + j]! * V[T[t0 + j]!]!;
    return (F[fb + F_COST]! + s) / (1 - selfProb);
  };
  /**
   * Move `m` at state `i` as a Lock's FALLBACK: played once after a turned-down preview. A result that leaves the
   * item as it was (`F_SELF`) is back at `i`, where the plan plays the Lock again, so it is worth V[i], not the move
   * again: `valueRow`'s (cost + s) / (1 − self) prices it as if the move were repeated until it moved. The two agree
   * only where the plan at `i` IS that move. `lockRow` already costs the fallback this way; reading it the other way
   * here made the Lock's value disagree with the plan that plays it, and policy iteration cycled between plans
   * (two tier 1 boots mods, a 100 ex base: never settled, the Lock plan dropped for one costing 61% more).
   * An offer's value already counts a result back at `i` at V[i] (`keepWeights`).
   */
  const fallbackRow = (m: number, i: number): number => {
    const R = rows[m >>> MOVE_SHIFT]!, r = (m & MOVE_MASK) * R_STRIDE;
    const h = R[r + R_HEAD]!, at = R[r + R_TO]!;
    const F = mf[h >>> HEAD_SHIFT]!, I = mi[h >>> HEAD_SHIFT]!, ib = (h & HEAD_MASK) * I_STRIDE;
    if (I[ib + I_OFFER]! > 1) return offerValue(m);
    const fb = ib >> 1;
    const selfProb = F[fb + F_SELF]!;
    if (selfProb >= 1 - 1e-12) return Infinity; // as `valueRow`: a move that only loops back is no fallback
    const K = I[ib + I_LEN]!;
    const T = outCol[at >>> OUT_SHIFT]!, t0 = at & OUT_MASK;
    const P = oddsCol[I[ib + I_PROB_CHUNK]!]!, p0 = I[ib + I_PROB]!;
    let s = 0;    for (let j = 0; j < K; j++) s += P[p0 + j]! * V[T[t0 + j]!]!;
    return (F[fb + F_COST]! + s) + selfProb * V[i]!;
  };
  // Checked every CHECK sweeps rather than every sweep: Date.now() in the hot loop is measurable, and
  // a sweep is short enough that the overshoot is irrelevant next to a multi-second budget.
  const deadline = opts.maxMillis === undefined ? Infinity : Date.now() + opts.maxMillis;
  const DEADLINE_CHECK = 32;
  const SLOW_FROM = 50, SLOW_WINDOW = 50, SLOW_GIVE_UP = 1;
  /** The largest chain `exactEvaluation` solves outright: ~0.3 s an evaluation at the limit. */
  const DIRECT_MAX_STATES = 1_000;

  /**
   * Emit only when the number the UI would DISPLAY changes — and across the WHOLE solve, not per
   * phase, so the handover at 500‰ and the closing 1000‰ don't each repeat a value already sent.
   *
   * The loop below runs up to `maxIters` (100k) sweeps, and every report crosses the worker boundary
   * as a postMessage that wakes a React re-render. Reporting per sweep sent ~100,001 messages to
   * describe at most 1001 distinct values, so ~99% of them repainted the bar with the number it
   * already had. That flood is what turned a 24-second solve into a ten-minute wait in the browser;
   * the maths was never slow. The other two phases above were already strided — this one was missed,
   * which is why only long solves showed it.
   */
  let lastPermille = -1;
  const emitSolve = (permille: number): void => {
    // Never backwards: the exact phase A's rounds, or the sweeps rerun when it falls back, can sit
    // below where the first sweeps had got to.
    if (!report || permille <= lastPermille) return;
    lastPermille = permille;
    report({ phase: 'solve', done: permille, total: 1000 });
  };

  /**
   * Sweep `V` in place to its fixed point; true if it reached `tol` rather than running out of
   * sweeps or clock. `withRestart` false is phase A. `pLo`–`pHi` is this phase's slice of the
   * 0–1000 progress bar, so two phases fill one bar instead of resetting it halfway.
   */
  /** `sweepCap` below `maxIters` is a first try (phase A's, before its exact solve); the bar still reads `maxIters`. */
  const iterate = (withRestart: boolean, pLo: number, pHi: number, sweepCap = maxIters, giveUpSlow = false): boolean => {
    let decades = 0; // log-distance the first sweep had left to travel; see the progress note below
    // With `giveUpSlow` (phase A's warm-up before its exact solve): stop as soon as the residual's own rate says the
    // sweeps would need more than `SLOW_GIVE_UP` times `sweepCap` to settle, rather than spend the whole cap first
    // (4x at first; 1x since a fracture-first amulet step 2 settled at ~1,835 of its 2,000 sweeps, 12 min, where the
    // exact solve took 1.5 min and moved the cost 6.5e-9, 2026-12-21). The
    // rate is read over each `SLOW_WINDOW` sweeps from sweep `SLOW_FROM` on (the residual falls geometrically once the
    // first sweeps have passed, though it can still speed up a little while). A craft the rate says will settle inside the
    // cap keeps exactly the answer it had; any other goes to the exact solve sooner, whose answer is the optimum the
    // sweeps were creeping up to. The Solar Amulet's held step 2 (227,899 states) spent 814 s on 2,000
    // sweeps that never settled, then 53 s exact; its rate at sweep 200 asked for ~22,000 (2026-12-21).
    let windowDelta = Infinity;
    const slow = (iter: number, delta: number): boolean => {
      if (!giveUpSlow || iter < SLOW_FROM || (iter - SLOW_FROM) % SLOW_WINDOW !== 0) return false;
      const before = windowDelta;
      windowDelta = delta;
      if (!Number.isFinite(before) || !(delta > 0)) return false;
      const rate = (delta / before) ** (1 / SLOW_WINDOW);
      const left = rate < 1 ? Math.log(tol / delta) / Math.log(rate) : Infinity;
      return iter + left > SLOW_GIVE_UP * sweepCap;
    };
    if (rs) {
      // The same sweeps in Rust, DEADLINE_CHECK at a time: the clock is read where the TypeScript reads it.
      for (let iter = 0; iter < sweepCap;) {
        if (deadline !== Infinity && Date.now() > deadline) return false;
        // A batch ends where `slow` reads the rate, so the Rust stops on the same sweep as the TypeScript (it runs a
        // whole batch before its deltas are read: a give-up mid-batch left V sweeps ahead, 2026-12-21).
        const toCheck = giveUpSlow ? (iter < SLOW_FROM ? SLOW_FROM : SLOW_FROM + Math.ceil((iter - SLOW_FROM) / SLOW_WINDOW) * SLOW_WINDOW) - iter + 1 : Infinity;
        for (const delta of rs.sweeps(V, withRestart, Math.min(DEADLINE_CHECK, sweepCap - iter, toCheck), tol, hasLock)) {
          if (delta <= tol) return true;
          if (slow(iter, delta)) return false;
          if (report) decades = reportSweep(iter, delta, decades, pLo, pHi);
          iter++;
        }
      }
      return false;
    }
    for (let iter = 0; iter < sweepCap; iter++) {
      if (deadline !== Infinity && iter % DEADLINE_CHECK === 0 && Date.now() > deadline) return false;
      let delta = 0;
      for (let i = 0; i < N; i++) {
        if (isGoalIdx[i] === 1) continue;
        // Skip what this phase can never finish from: pinned at Infinity, which is its true value here.
        if ((withRestart ? canReach[i] : canReachPushForward[i]) !== 1) continue;
        let f = firstRows[i]!;
        if (f < 0) f = moves.firstOf(i);
        let best = Infinity;
        const n = moveCounts[i]!;
        if (n > 0) {
          // With Hinekora's Lock: the best move and its orb family, and the best of any other family — a
          // Lock's fallback (`fallbackOf`), found in the same pass since a state's Lock moves come last.
          let b1 = Infinity, f1 = -2, b2 = Infinity;
          for (let m = f, mEnd = f + n; m < mEnd; m++) {
            if (!withRestart && moves.isRestart(m)) continue;
            let v: number;
            if (!hasLock) v = valueRow(m);
            else if (moves.offer(m) === LOCK_OFFER) {
              v = lockValueRow(m, moves.family(m) === f1 ? b2 : b1);
            } else {
              v = valueRow(m);
              if (!moves.isRestart(m)) {
                const fam = moves.family(m);
                // Its worth as a fallback (`fallbackRow`): the same as `v` for an offer.
                const w = moves.offer(m) > 1 ? v : fallbackRow(m, i);
                if (w < b1) { if (fam !== f1 || fam < 0) b2 = b1; b1 = w; f1 = fam; }
                else if (w < b2 && (fam !== f1 || fam < 0)) b2 = w;
              }
            }
            if (v < best) best = v;
          }
        }
        if (!Number.isFinite(best)) continue;
        const prev = V[i]!;
        V[i] = best;
        const d = Math.abs(best - prev);
        if (d > delta) delta = d;
      }
      if (delta <= tol) return true;
      if (slow(iter, delta)) return false;
      if (report) decades = reportSweep(iter, delta, decades, pLo, pHi);
    }
    return false;
  };
  /** A sweep's progress report (`iterate`); returns `decades`, set by the first sweep. */
  const reportSweep = (iter: number, delta: number, decadesIn: number, pLo: number, pHi: number): number => {
    let decades = decadesIn;
    // VI converges geometrically, so "sweeps remaining" is not knowable and counting them against
    // `maxIters` (100k — usually reached in tens, but a long-odds action can exhaust the lot) would peg
    // the bar at zero. What IS monotone is how
    // far the residual has travelled toward `tol` on a log scale — so a unit here is one decade
    // closed, and the total is the distance the first sweep found still to cover.
    const remaining = Math.log10(Math.max(delta, tol) / tol);
    if (iter === 0) decades = remaining;
    // TWO monotone measures, and we report whichever is further along, in permille.
    //
    // The residual measure is the better signal when VI behaves — it tracks actual progress toward
    // an answer. But its resolution collapses when convergence is slow: a stalled solve once
    // reported 0/11 then 1/11 across 100,000 sweeps, so the bar sat at 92% for five seconds and
    // read as a hang. Sweeps burned is crude (VI usually finishes in tens of a 100k budget, so it
    // reads ~0 on a healthy solve) but it always advances. Taking the max means the bar moves on
    // the residual when there IS residual progress, and falls back to "how much budget is gone"
    // when there isn't — which is exactly the case where the user needs to see something move.
    const byResidual = decades > 0 ? (decades - remaining) / decades : 0;
    const byBudget = (iter + 1) / maxIters;
    emitSolve(Math.round(pLo + Math.max(byResidual, byBudget) * (pHi - pLo)));
    return decades;
  };

  /** A fixed plan's chain, its offers' keep rules frozen (`evaluateClosedForm`): state i's outcomes are
   *  `[start[i], start[i + 1])` of `to`/`pr`; `cost` is what its move costs. */
  interface FrozenChain {
    readonly start: Int32Array; readonly to: Int32Array; readonly pr: Float64Array;
    readonly selfW: Float64Array; readonly spendOf: Float64Array; readonly cost: Float64Array;
  }

  /**
   * The closed form's chain solved outright: for every state `s` not terminal under `pol`,
   *
   *     (1 − self(s))·c(s) − Σ p(s→t)·c(t) = cost(s) + Σ p(s→u)·c(u)      t non-terminal, u terminal
   *
   * and the same with `q`, whose right side has no cost — one matrix, both solved at once
   * (`solveDenseInPlace`), which is why it is kept to `DIRECT_MAX_STATES`. Writes `cOf`/`qOf` for those
   * states; false when the system is singular (a loop with no way out) or the answer is not finite.
   */
  const solveChainDirect = (isTerm: Uint8Array, w: FrozenChain, cOf: Float64Array, qOf: Float64Array): boolean => {
    const { start: ws, to: wTo, pr: wPr, selfW, spendOf, cost } = w;
    const row = new Int32Array(N).fill(-1);
    const states: number[] = [];
    for (let i = 0; i < N; i++) {
      if (isTerm[i] === 1) continue;
      // Only loops back: no progress, as the sweeps read it too.
      if (1 - selfW[i]! <= 1e-12) { cOf[i] = Infinity; qOf[i] = 1; continue; }
      row[i] = states.length;
      states.push(i);
    }
    const M = states.length;
    const A = new Float64Array(M * M);
    const bc = new Float64Array(M);
    const bq = new Float64Array(M);
    for (let r = 0; r < M; r++) {
      const i = states[r]!;
      A[r * M + r] = 1 - selfW[i]!;
      bc[r] = cost[i]! + spendOf[i]!;
      for (let j = ws[i]!, jEnd = ws[i + 1]!; j < jEnd; j++) {
        const t = wTo[j]!;
        if (t === i) continue; // an offer's self-weight, already in `selfW`
        const at = row[t]!;
        if (at >= 0) A[r * M + at] = A[r * M + at]! - wPr[j]!;
        else { bc[r] = bc[r]! + wPr[j]! * cOf[t]!; bq[r] = bq[r]! + wPr[j]! * qOf[t]!; }
      }
    }
    if (!kernel().solveDenseInPlace(A, M, [bc, bq])) return false;
    for (let r = 0; r < M; r++) { cOf[states[r]!] = bc[r]!; qOf[states[r]!] = bq[r]!; }
    return true;
  };

  /**
   * `solveChainDirect` a loop at a time (chainByLoops.ts): the same linear system, solved exactly, with
   * memory set by the largest loop. Writes `cOf`/`qOf` only on success; false leaves them as they were.
   */
  const solveChainLoops = (isTerm: Uint8Array, w: FrozenChain, cOf: Float64Array, qOf: Float64Array): boolean => {
    const { start: ws, to: wTo, pr: wPr, selfW, spendOf, cost } = w;
    const row = new Int32Array(N).fill(-1);
    const states: number[] = [];
    for (let i = 0; i < N; i++) {
      if (isTerm[i] === 1 || 1 - selfW[i]! <= 1e-12) continue;
      row[i] = states.length;
      states.push(i);
    }
    const M = states.length;
    const start = new Int32Array(M + 1);
    let nnz = 0;
    for (let r = 0; r < M; r++) {
      const i = states[r]!;
      for (let j = ws[i]!, jEnd = ws[i + 1]!; j < jEnd; j++) { const t = wTo[j]!; if (t !== i && row[t]! >= 0) nnz++; }
      start[r + 1] = nnz;
    }
    const to = new Int32Array(nnz);
    const pt = new Float64Array(nnz);
    const diag = new Float64Array(M);
    const bc = new Float64Array(M);
    const bq = new Float64Array(M);
    for (let r = 0, e = 0; r < M; r++) {
      const i = states[r]!;
      diag[r] = 1 - selfW[i]!;
      bc[r] = cost[i]! + spendOf[i]!;
      for (let j = ws[i]!, jEnd = ws[i + 1]!; j < jEnd; j++) {
        const t = wTo[j]!;
        if (t === i) continue;
        const at = row[t]!;
        if (at >= 0) { to[e] = at; pt[e] = wPr[j]!; e++; }
        else if (isTerm[t] === 1) { bc[r] = bc[r]! + wPr[j]! * cOf[t]!; bq[r] = bq[r]! + wPr[j]! * qOf[t]!; }
        else return false; // lands on a state that only loops back: the sweeps handle that edge
      }
    }
    const xc = new Float64Array(M);
    const xq = new Float64Array(M);
    if (!kernel().solveByLoopsPair({ m: M, start, to, p: pt, diag, b: bc }, bq, xc, xq)) return false;
    for (let i = 0; i < N; i++) if (isTerm[i] === 0 && row[i]! < 0) { cOf[i] = Infinity; qOf[i] = 1; }
    for (let r = 0; r < M; r++) { cOf[states[r]!] = xc[r]!; qOf[states[r]!] = xq[r]!; }
    return true;
  };

  /**
   * Cost a FIXED policy exactly, in closed form, instead of iterating a chain that barely contracts.
   *
   * Iterative evaluation is where policy iteration spends essentially all its time, and it is slow for
   * a structural reason: with a free base ~98% of states choose restart, so `V(s) = restartCost +
   * V(start)` almost everywhere and the chain's contraction rate sits at r ≈ 1. A residual under `tol`
   * still leaves an error of `tol/(1−r)`, and `1/(1−r)` is the expected number of attempts — thousands.
   * Measured: varying only the evaluation tolerance moved one craft 74.4s → 0.8s and its answer
   * 4,753 → 35,417, a 93x speed span with accuracy tracking it exactly. So there is no cheap win to be
   * had by loosening a number.
   *
   * The way out is to stop iterating the loop at all. Under a fixed policy an attempt either reaches
   * the goal or hits a state where the policy restarts — and restarting begins an identical attempt.
   * That is a renewal process, so on the restart-ABSORBING chain (restart is a terminal payment, not
   * an edge back to the start) define
   *
   *     c(s) = expected cost from s until goal-or-restart      c(goal)=0, c(restart)=restartCost
   *     q(s) = P(restart before goal, from s)                  q(goal)=0, q(restart)=1
   *
   * and then, exactly:
   *
   *     V(start) = c(start) / (1 − q(start))        ← renewal-reward, one division
   *     V(s)     = c(s) + q(s)·V(start)             ← one pass
   *
   * The near-1 contraction is gone because the cycle causing it is gone. Better still, restart states
   * are TERMINAL here — and they are 98% of the lattice — so the chain c and q actually propagate
   * through is the thin spine of states the craft passes through, not the whole space.
   *
   * OFFER ACTIONS are the wrinkle. `offerValue` sorts a Desecration's three draws by current V, so its
   * realized distribution moves as V moves, which would make c and q non-linear. The ordering is
   * therefore FROZEN for the duration of one evaluation — treated as part of the policy, exactly as
   * the improvement step already treats the choice of action. Improvement re-orders next round.
   * An Echoes reroll's keep-or-throw-back decision is frozen with it: it reads the same V.
   *
   * Returns false when the policy never reaches the goal (`q(start) = 1`), which is a real state of
   * affairs — an improper policy has infinite value — and the caller must not read V after it.
   */
  const evaluateClosedForm = (pol: Int32Array, evalCap?: number): boolean => {
    // All of it in the Rust, where the loops are solved exactly (evaluate.rs); below, the same a step at a time.
    if (rs && opts.exactEvaluation !== true && opts.seedOnly !== true && opts.evalByLoops !== false) {
      const costed = rs.evaluate(V, pol, idxOfState.get(restartKey)!);
      if (costed !== undefined) return costed;
    }
    // Frozen realized weights per state, against V as it stands right now: state i's outcomes are
    // `[start[i], start[i + 1])` of `to`/`pr`, copied out of the moves (a rebuilt state's last only until
    // the next is read).
    // The same chain from the Rust (rustSolve.ts), where it runs the sweeps.
    const built = rs?.chain(V, pol);
    const wStart = built?.start ?? new Int32Array(N + 1);
    let wTo = built?.to ?? new Int32Array(Math.max(16, 2 * N));
    let wPr = built?.pr ?? new Float64Array(wTo.length);
    const selfW = built?.selfW ?? new Float64Array(N);
    const spendOf = built?.spendOf ?? new Float64Array(N); // an Echoes omen's expected spend, frozen with the weights
    const polCost = built?.cost ?? new Float64Array(N);
    const isTerm = built?.isTerm ?? new Uint8Array(N);   // goal or "policy restarts here" — the chain stops
    const cOf = built?.cOf ?? new Float64Array(N);
    const qOf = built?.qOf ?? new Float64Array(N);
    let e = 0;
    if (!built) for (let i = 0; i < N; i++) {
      wStart[i] = e;
      // A goal ends the chain having cost what finishing there costs; a dead end ends it at nothing.
      if (isGoalIdx[i] === 1) { isTerm[i] = 1; cOf[i] = finishCost[i]!; continue; }
      if (canReach[i] !== 1) { isTerm[i] = 1; continue; }
      const k = pol[i]!;
      // A state the policy has no move for is NOT a free exit: nothing finishes from it, so it costs
      // Infinity. Read as 0 it let an improper policy quote a craft at nothing, as an "upper bound"
      // (TODO 24: a tablet with Chaos and Annul both excluded came back at 0 ex). Since the stuck start
      // is seeded (below), no known craft reaches this line — mutation-testing does not catch its
      // removal; it stays so that an improper policy can never again read as a free craft.
      if (k < 0) { isTerm[i] = 1; cOf[i] = Infinity; continue; }
      const m = moves.firstOf(i) + k;
      if (moves.isRestart(m)) { isTerm[i] = 1; cOf[i] = moves.cost(m); qOf[i] = 1; continue; }
      if (moves.offer(m) === LOCK_OFFER) {
        const r = lockRow(i, m);
        const L = r.to.length;
        if (e + L > wTo.length) {
          const t = new Int32Array(Math.max(e + L, 2 * wTo.length)); t.set(wTo); wTo = t;
          const p = new Float64Array(wTo.length); p.set(wPr); wPr = p;
        }
        for (let j = 0; j < L; j++) { wTo[e + j] = r.to[j]!; wPr[e + j] = r.p[j]!; }
        selfW[i] = r.self; spendOf[i] = r.spend; polCost[i] = r.cost;
        e += L;
        continue;
      }
      polCost[i] = moves.cost(m);
      const K = moves.len(m);
      if (e + K > wTo.length) {
        const t = new Int32Array(Math.max(e + K, 2 * wTo.length)); t.set(wTo); wTo = t;
        const p = new Float64Array(wTo.length); p.set(wPr); wPr = p;
      }
      if (moves.offer(m) <= 1) {
        for (let j = 0; j < K; j++) { wTo[e + j] = moves.to(m, j); wPr[e + j] = moves.prob(m, j); }
        selfW[i] = moves.selfProb(m);
      } else {
        // `keepWeights`, frozen at V as it stands. Nothing is hoisted for an offer, so a self-outcome
        // shows up in the weights and is split out below.
        keepWeights(m, keptScratch, true);
        if (settled.thrown > 0) spendOf[i] = settled.thrown * moves.rerollCost(m);
        let self = 0;
        for (let j = 0; j < K; j++) {
          const t = moves.to(m, j);
          if (t === i) self += keptScratch[j]!;
          wTo[e + j] = t; wPr[e + j] = keptScratch[j]!;
        }
        selfW[i] = self;
      }
      e += K;
    }
    if (!built) wStart[N] = e;
    const w: FrozenChain = { start: wStart, to: wTo, pr: wPr, selfW, spendOf, cost: polCost };
    // A state the policy never ends from costs Infinity, as one that only loops back does: left in the linear
    // solve, such a closed loop made it singular and its answers garbage, negative ones included (markovEndless.ts).
    {
      const endless = endlessStates(N, isTerm, wStart, wTo, wPr);
      for (let i = 0; i < N; i++) if (endless[i] === 1) { isTerm[i] = 1; cOf[i] = Infinity; qOf[i] = 1; }
    }

    // Gauss-Seidel on the absorbing chain. Well-conditioned by construction — no path returns to the
    // start — so this settles in a handful of sweeps where the looping version needed thousands.
    // A seeded attempt must be able to FAIL CHEAPLY: if its chain does not settle quickly the policy
    // was a bad guess, and the two-phase fallback still needs budget left to run. Measured the hard
    // way — an unbounded first attempt burned 5,000,000 sweeps and the entire deadline, so the
    // fallback had nothing left and the craft came back infeasible.
    // NEVER above `maxIters`: that is the caller's budget for the whole solve, and a seed attempt
    // that quietly spent 100x it would be answering a question nobody asked.
    const cap = Math.min(evalCap ?? maxIters, maxIters);
    // …except where a loop OTHER than restart barely contracts: a Chaos reroll among Rare states that
    // lands the target 1 roll in a million. There the sweeps "settle" — each moves less than `tol` —
    // while still far from the answer, and policy iteration, comparing plans on those numbers, flips
    // between two of them forever (a tablet's four rarest modifiers: 598M ↔ 324M ex). `exactEvaluation`
    // solves such a chain outright instead, when it is small enough (`solveChainDirect`).
    // A sent plan is checked on EXACT values (`seedOnly`): sweeps that only look settled would show the right
    // plan improvable (a three-mod T1 Wand: 57 states "improved" on a plan that was optimal), and refuse it.
    // Up to the exact phase A's memory cap; a chain past it cannot be checked, and is refused.
    const direct = opts.exactEvaluation === true || opts.seedOnly === true;
    let spine = 0;
    if (direct) for (let i = 0; i < N; i++) if (isTerm[i] === 0) spine++;
    // Past the dense cap a sent plan is checked loop by loop instead (as exact; no size cap) — a plan that
    // weighs the Fracturing Orb sits on a lattice several times the size (11,691 states, a crit Bow).
    if (opts.seedOnly === true && spine > EXACT_PHASE_A_MAX_STATES) {
      if (!solveChainLoops(isTerm, w, cOf, qOf)) return false;
    } else if (direct && spine <= (opts.seedOnly === true ? EXACT_PHASE_A_MAX_STATES : DIRECT_MAX_STATES)) {
      if (!solveChainDirect(isTerm, w, cOf, qOf)) return false;
    } else if (opts.evalByLoops !== false && solveChainLoops(isTerm, w, cOf, qOf)) {
      // solved exactly, a loop at a time
    } else for (let sweep = 0; sweep < cap; sweep++) {
      if (deadline !== Infinity && sweep % DEADLINE_CHECK === 0 && Date.now() > deadline) return false;
      let delta = 0;
      for (let i = 0; i < N; i++) {
        if (isTerm[i] === 1) continue;
        const denom = 1 - selfW[i]!;
        if (denom <= 1e-12) { cOf[i] = Infinity; qOf[i] = 1; continue; } // only loops back: no progress
        let cAcc = polCost[i]! + spendOf[i]!; let qAcc = 0;
        for (let j = wStart[i]!, jEnd = wStart[i + 1]!; j < jEnd; j++) {
          const t = wTo[j]!;
          // Self-weight is divided out below, never summed here. For an ordinary action `to` already
          // EXCLUDES the self-loop (it lives in `selfProb`), so this only bites for an OFFER, whose
          // weights hoist nothing. No offer on the shipped data produces a self-outcome — a
          // Desecration always places a mod, so the state always moves — which means this line is
          // required by the formula but not exercised by any craft. Mutation-testing does not catch
          // its removal; that is a statement about the data, not a reason to drop it.
          if (t === i) continue;
          cAcc += wPr[j]! * cOf[t]!;
          qAcc += wPr[j]! * qOf[t]!;
        }
        const cNew = cAcc / denom;
        const qNew = qAcc / denom;
        const d = Math.max(Math.abs(cNew - cOf[i]!), Math.abs(qNew - qOf[i]!));
        cOf[i] = cNew; qOf[i] = qNew;
        if (d > delta) delta = d;
      }
      if (delta <= tol) break;
    }

    // Every cost is at least 0, so a negative one is a chain solved wrong, never a craft's cost: not settled.
    for (let i = 0; i < N; i++) if (cOf[i]! < -1e-6) return false;
    const si = idxOfState.get(restartKey)!;
    const qs = qOf[si]!;
    if (!(qs < 1)) return false;             // never reaches the goal ⇒ infinite value
    const lambda = cOf[si]! / (1 - qs);
    if (!Number.isFinite(lambda)) return false;
    for (let i = 0; i < N; i++) {
      if (isGoalIdx[i] === 1) { V[i] = finishCost[i]!; continue; }
      if (canReach[i] !== 1) continue;       // stays pinned at Infinity
      V[i] = cOf[i]! + qOf[i]! * lambda;
    }
    return true;
  };

  /**
   * POLICY ITERATION for phase B — the phase that costs 20x phase A and the one that fails to converge.
   *
   * Value iteration computes the argmin over actions on every sweep and then THROWS IT AWAY, keeping
   * only the value. Policy iteration keeps it, and alternates two cheaper things:
   *
   *   improve   — recompute the greedy action per state. If nothing changed, the policy is OPTIMAL,
   *               and that is a certificate rather than a tolerance: the loop ends knowing, not hoping.
   *   evaluate  — sweep V with the policy FIXED. No inner max, so a sweep is a fraction of a VI sweep,
   *               and it converges far faster because the policy is not churning underneath it.
   *
   * Phase B ONLY, and deliberately. PI on a stochastic shortest path is only safe from a PROPER policy
   * (one that reaches the goal almost surely) — an improper one has infinite value and evaluation
   * diverges. Phase B is seeded from phase A's converged value, which IS a proper policy's value, so
   * V0 >= V*, the greedy policy stays proper, and every iterate descends. Phase A itself 0-initialises
   * and climbs, so it has no such guarantee and keeps plain VI, which it converges on anyway.
   */
  /**
   * A seed policy from a HEURISTIC, so phase A can be skipped entirely.
   *
   * Phase A exists only to hand phase B a `V0` with `T(V0) <= V0`, so phase B descends and every
   * iterate stays an upper bound. It satisfies that by computing the OPTIMAL push-forward value —
   * which is far more than the property needs, and measured at 92-98% of a whole solve now that
   * evaluation is closed form (6-target T2: 379.6s of 389s).
   *
   * The property is much weaker than optimality. For ANY proper policy pi,
   *
   *     T(V^pi) <= T_pi(V^pi) = V^pi
   *
   * so any proper policy's exact value is a valid seed — and `evaluateClosedForm` produces exactly
   * that, at 2% of a solve. All that is missing is a proper policy to hand it, and with restart in
   * play properness is a very weak condition: a policy is proper as soon as its per-attempt success
   * probability is above zero.
   *
   * So: level every state by a backward BFS from the goal, then take the action most likely to move
   * DOWN a level, cost breaking ties. Restart wherever nothing makes progress. The result does not
   * need to be good — policy improvement fixes it — only proper, and the caller checks even that.
   */
  const heuristicPolicy = (): Int32Array => {
    if (rs) return rs.heuristic(idxOfState.get(restartKey)!);
    // Distance to the goal in ACTION steps, backwards. Not `distanceToGoal` (defined below, over mod
    // counts) — this one has to be an index-space quantity available before the solve runs.
    const level = new Int32Array(N).fill(-1);
    const queue: number[] = [];
    for (let i = 0; i < N; i++) if (isGoalIdx[i] === 1) { level[i] = 0; queue.push(i); }
    // Predecessors over the action graph, restart excluded: a restart reaches the start from
    // everywhere, which would flatten every level to 1 and make the heuristic say nothing.
    const preds: number[][] = Array.from({ length: N }, () => []);
    for (let i = 0; i < N; i++) {
      const f = moves.firstOf(i);
      for (let m = f, mEnd = f + moves.countOf(i); m < mEnd; m++) {
        if (moves.isRestart(m)) continue;
        for (let j = 0, K = moves.len(m); j < K; j++) preds[moves.to(m, j)]!.push(i);
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const t = queue[head]!;
      for (const from of preds[t]!) if (level[from] === -1) { level[from] = level[t]! + 1; queue.push(from); }
    }

    const startLevel = level[idxOfState.get(restartKey)!] ?? -1;
    const pol = new Int32Array(N).fill(-1);
    for (let i = 0; i < N; i++) {
      if (isGoalIdx[i] === 1 || canReach[i] !== 1) continue;
      const f = moves.firstOf(i);
      let bestK = -1, bestP = -1, bestCost = Infinity, restartK = -1;
      for (let k = 0, n = moves.countOf(i); k < n; k++) {
        const m = f + k;
        if (moves.isRestart(m)) { restartK = k; continue; }
        const mine = level[i]!;
        let progress = 0;
        for (let j = 0, K = moves.len(m); j < K; j++) {
          const lt = level[moves.to(m, j)]!;
          if (lt !== -1 && (mine === -1 || lt < mine)) progress += moves.prob(m, j);
        }
        const cost = moves.cost(m);
        if (progress > bestP || (progress === bestP && cost < bestCost)) {
          bestP = progress; bestCost = cost; bestK = k;
        }
      }
      /**
       * Continue only from states no FURTHER from the goal than the base you would restart to;
       * otherwise bin it.
       *
       * This rule is what makes the seed cheap to evaluate, and the first version got it backwards.
       * Playing forward wherever any progress was possible produced a policy that almost never
       * restarts — and `evaluateClosedForm` is only fast because restart states are ABSORBING. A
       * policy that plays forward everywhere has the full forward dynamics as its chain, which is
       * precisely the near-1 contraction phase A struggles with: it burned 5,000,000 sweeps and the
       * whole deadline on a 3-target T1 craft.
       *
       * Bounding continuation by the start's own level caps the chain depth, so evaluation stays
       * shallow. It also happens to be what the optimal policy does — restart in ~98% of states —
       * which is why it is a good starting guess as well as a cheap one.
       */
      const worthContinuing = bestP > 0 && level[i] !== -1 && startLevel !== -1 && level[i]! <= startLevel;
      pol[i] = worthContinuing ? bestK : (restartK >= 0 ? restartK : bestK);
    }
    return pol;
  };

  /**
   * A move whose rule the costing freezes: a Lock's, or an offer's keep rule (`keepWeights`). An offer's only under
   * the closed-form costing, which is exact: an iterated one stops within `tol`, so its V never meets a fresh reading
   * to the last digits and the plan would never certify.
   */
  const staleOffers = opts.iterativeEval !== true;
  const staleRule = (offer: number): boolean => (staleOffers && offer > 1) || (hasLock && offer === LOCK_OFFER);
  const iteratePolicy = (pLo: number, pHi: number, seedPol?: Int32Array, evalCap?: number): boolean => {
    const pol = seedPol ?? new Int32Array(N).fill(-1);
    let evaluated = 0;
    /**
     * Did the LAST evaluation reach `tol`, or run out of sweeps?
     *
     * Truncating evaluation is legitimate — that is modified policy iteration, and it still converges,
     * just over more rounds. What is NOT legitimate is ending on the certificate after a truncated
     * one: improvement would be comparing under-evaluated values, so "no action changed" says nothing
     * about optimality. Measured on a 3-target T1 craft whose true cost is 10,661.00 — at maxIters
     * 20,000 this returned `bound: 'exact'` and 10,836.88, 1.6% high and rendered as a plain figure.
     * So the flag gates the PROOF, not the loop.
     */
    let settled = false;

    // A seeded run starts from a policy nobody has costed yet, so V still holds whatever the caller
    // left there. Evaluate FIRST: improvement compares action values against V, and comparing against
    // a stale V would pick a policy for a problem that is not this one.
    if (seedPol) {
      settled = evaluateClosedForm(pol, evalCap);
      if (!settled) return false;
      // A plan carries its MOVES, not which of a Desecration's three offers to keep: that rule is read off
      // V, which before the first evaluation is nobody's. So a plan being checked is re-costed, its moves
      // held, until the keep rules stop moving its value — then it is judged as a whole.
      if (opts.seedOnly === true || opts.seedProven) {
        const at = idxOfState.get(restartKey)!;
        for (let pass = 0, before = V[at]!; pass < 50; pass++) {
          if (!evaluateClosedForm(pol, evalCap)) return false;
          const now = V[at]!;
          if (Math.abs(now - before) <= 1e-12 * Math.abs(now)) break;
          before = now;
        }
      }
    }

    // A proven plan is costed, not improved, when the costing agrees with the value it was proven at.
    if (opts.seedProven && seedPol) {
      const given = opts.seedProven(restartKey);
      const now = V[idxOfState.get(restartKey)!]!;
      if (given !== undefined && Math.abs(now - given) <= 1e-9 * Math.abs(given)) { provenSeedCount.costed++; return settled; }
      provenSeedCount.searched++;
    }
    // Checking a sent plan (`seedOnly`) is not solving: a right plan is certified on round 1 (round 0's
    // improvement changes nothing, or only swaps a move for one of equal value), so a plan still changing
    // after a few rounds was not the answer, and is refused rather than improved into one.
    const roundCap = seedPol && opts.seedOnly === true && opts.seedImprove !== true ? 3 : maxRounds;
    for (let round = 0; round < roundCap; round++) {
      // The loop-by-loop costing never looks at the clock, so each round does.
      if (deadline !== Infinity && Date.now() > deadline) return false;
      // ── improve ──────────────────────────────────────────────────────────────
      let changed = rs ? rs.improve(V, pol, opts.evalByLoops !== false, (hasLock ? RULE_LOCK : 0) | (staleOffers ? RULE_OFFER : 0)) : 0;
      if (!rs) for (let i = 0; i < N; i++) {
        if (isGoalIdx[i] === 1 || canReach[i] !== 1) continue;
        const f = moves.firstOf(i);
        let best = Infinity, bestK = -1;
        for (let k = 0, n = moves.countOf(i); k < n; k++) {
          const v = valueOf(f + k);
          if (v < best) { best = v; bestK = k; }
        }
        // Keep the move in hand unless another beats it by more than rounding: an exact costing makes
        // equal moves tie to the last bit, and a plan that swapped between them never certified.
        if (opts.evalByLoops !== false && pol[i]! >= 0 && bestK !== pol[i]) {
          const cur = valueOf(f + pol[i]!);
          if (cur <= best + 1e-12 * Math.abs(best)) bestK = pol[i]!;
        }
        if (bestK !== pol[i]) { pol[i] = bestK; changed++; }
        // A Lock's own rule (which previews it uses, its fallback) is frozen while the plan is costed, and so is
        // an offer's keep rule (which of a Desecration's three to keep, when an Echoes omen throws them back):
        // where reading it afresh is worth more, the plan is costed again. Without the offer half a plan
        // certified with a stale keep rule, its V above what its own published odds add up to (2026-12-18).
        else if (bestK >= 0 && staleRule(moves.offer(f + bestK)) && best < V[i]! - 1e-12 * Math.abs(V[i]!)) changed++;
      }
      // The certificate. Not "the numbers stopped moving" — the POLICY stopped moving, which for a
      // finite MDP means no action anywhere improves on it, i.e. this is the optimal policy exactly.
      if (round > 0 && changed === 0 && settled) return true;

      // ── evaluate ─────────────────────────────────────────────────────────────
      // Closed form by default; the iterative path stays reachable so the two can be diffed. See
      // `evaluateClosedForm` for why iterating this particular chain is the whole cost of the solve.
      if (!opts.iterativeEval) {
        settled = evaluateClosedForm(pol, evalCap);
        if (!settled) return false;
        continue;
      }
      settled = false;
      for (let k = 0; k < maxIters; k++) {
        if (deadline !== Infinity && evaluated % DEADLINE_CHECK === 0 && Date.now() > deadline) return false;
        evaluated++;
        let delta = 0;
        for (let i = 0; i < N; i++) {
          if (isGoalIdx[i] === 1 || canReach[i] !== 1) continue;
          const kk = pol[i]!;
          if (kk < 0) continue;
          const next = valueOf(moves.firstOf(i) + kk);
          if (!Number.isFinite(next)) continue;
          const d = Math.abs(next - V[i]!);
          V[i] = next;
          if (d > delta) delta = d;
        }
        if (delta <= tol) { settled = true; break; }
      }
      if (report) emitSolve(Math.round(pLo + Math.min(0.98, round / 12) * (pHi - pLo)));
    }
    return false;
  };

  /**
   * The fast path: skip phase A entirely.
   *
   * Phase A is 92-98% of a solve now that evaluation is closed form, and all it owes phase B is a
   * proper policy's value. `heuristicPolicy` produces a candidate without solving anything, and
   * `evaluateClosedForm` both costs it and rejects it if it turns out improper — in which case this
   * returns false and the ordinary two-phase path below runs untouched.
   *
   * Only for the policy solver. Value iteration has no use for a policy.
   */
  /** Which of state i's moves plays the action spelled `want` (`JSON.stringify`), or −1. */
  const moveIndexOf = (i: number, want: string): number => moves.placeOf(moves.firstOf(i), moves.countOf(i), want);
  /** Another solve's plan on this lattice, by its key without the junk-level axis: −1 where it has none. */
  const liftedPolicy = (from: ReadonlyMap<string, McAction>): Int32Array => {
    const pol = new Int32Array(N).fill(-1);
    for (let i = 0; i < N; i++) {
      if (isGoalIdx[i] === 1) continue;
      const m = from.get(allStates[i]!.replace(/~\d+/, ''));
      if (m === undefined) continue;
      pol[i] = moveIndexOf(i, JSON.stringify(m));
    }
    return pol;
  };
  /** The guessed policy, with another solve's plan wherever it has a move this lattice can play. */
  const seededPolicy = (seed: PlanSeed): Int32Array => seedMemo.guess(seed, isGoalIdx, canReach, () => {
    // The guess is worked out only where the plan names no move: it walks every move of the build, and a small
    // craft's plan often names every state's (2026-12-30).
    const pol = new Int32Array(N).fill(-1);
    const unnamed: number[] = [];
    const moveAt = projectPlan(seed, list.map(idsOf), allStates);
    const spelt = new Map<McAction, string>();
    const keyOf = (m: McAction): string => {
      let k = spelt.get(m);
      if (k === undefined) { k = JSON.stringify(m); spelt.set(m, k); }
      return k;
    };
    for (let i = 0; i < N; i++) {
      if (isGoalIdx[i] === 1 || canReach[i] !== 1) continue;
      const m = moveAt(i);
      let k = m === undefined ? -1 : moveIndexOf(i, keyOf(m));
      // A plan names a Desecration without the Omen of Abyssal Echoes where it never rerolls (`published`),
      // but this lattice offers that draw only with the omen: it is the same move.
      if (k < 0 && m?.currency === 'desecrate' && !m.echoes) {
        k = moveIndexOf(i, JSON.stringify({ ...m, echoes: true }));
      }
      // A plan names a Hinekora's Lock move with the fallback it settled on (`else`); the lattice's move is the
      // Lock before that orb, whose fallback the solve works out.
      if (k < 0 && m?.currency === 'lock') k = moveIndexOf(i, JSON.stringify({ currency: 'lock', orb: m.orb }));
      if (k >= 0) pol[i] = k;
      else unnamed.push(i);
    }
    if (unnamed.length > 0) {
      const guess = heuristicPolicy();
      for (const i of unnamed) pol[i] = guess[i]!;
    }
    return pol;
  });
  // Where the craft can start over, or where a plan is only CHECKED (`seedOnly`, the solve server). A held
  // item's own solve ignores a plan: tried seeded 2026-11-16, slower (boots 0.80 s plain, 1.32 s seeded; a
  // three-mod bow 3.7 s and 4.5 s). But the server solves nothing, so a held step (a split craft's step 2)
  // is kept only if its plan is checked, and re-priced only from it (2026-11-24): the same policy iteration,
  // evaluated exactly, ending on the same certificate.
  // A plan the split proved (`seedProven`) is taken on any lattice and under either solver: it is only costed.
  const seedPol = opts.seedProven && opts.seedFrom && !opts.iterativeEval ? seededPolicy(opts.seedFrom)
    : (canRestart || opts.seedOnly === true) && !opts.iterativeEval
      ? (opts.solver === 'policy'
        ? (opts.seedFrom ? seededPolicy(opts.seedFrom) : opts.heuristicSeed === true ? heuristicPolicy() : undefined)
        : (opts.seedFrom && opts.seedBeforeValue ? seededPolicy(opts.seedFrom) : undefined))
      : undefined;
  // The cap is a budget for the GUESS, not for the answer: cheap enough that a bad seed costs a
  // fraction of a second, generous enough that a good one settles inside it.
  // A proven plan's values are where its costing starts: the keep rules read off V are then the plan's own at once.
  if (seedPol && opts.seedProven) {
    for (let i = 0; i < N; i++) {
      const v = opts.seedProven(allStates[i]!);
      if (v !== undefined && Number.isFinite(v)) V[i] = v;
    }
  }
  const fastSeeded = seedPol ? iteratePolicy(0, 1000, seedPol, 20_000) : false;
  if (!fastSeeded && opts.seedOnly === true) return fail('the plan sent did not prove out');

  let converged: boolean;
  let bound: MarkovResult['bound'];
  if (fastSeeded) {
    converged = true;
    bound = 'exact';
    emitSolve(1000);
  } else {
  // Phase A CLIMBS from zero, so it is only a lower bound while it runs and only becomes a valid seed
  // on convergence. The fast path above has already written its own values into V, so reset before
  // falling back — otherwise phase A starts from an upper bound, climbs past it, and the phase-B
  // descent it is supposed to enable begins from the wrong side.
  V.fill(0);
  seedGoals();
  for (let i = 0; i < N; i++) if (canReachPushForward[i] !== 1) V[i] = Infinity;

  // Sweeps first, 2,000 of them (`SWEEPS_BEFORE_EXACT`): most
  // crafts settle in a few thousand sweeps, and those keep exactly the answer (and the speed) they always had. One that does not is the slow kind — a loop that passes on
  // a sliver of value per sweep, millions of sweeps on a few hundred states — and that one is solved
  // EXACTLY instead (markovExactPhaseA.ts), where it applies; else the sweeps carry on from scratch.
  const phaseAEnd = canRestart ? 500 : 1000;
  // …but none on the Fracturing Orb's lattice: its loops are the slow kind by construction (every Rare state
  // again per lock), and the sweeps cost 6x the exact solve there (a held Bow, 89 s → 15 s, 2026-11-18).
  // Nor on the Whittling one: it is several times the plain lattice with more moves per state, and the
  // sweeps alone were 35 s of a 44 s solve on a held pair of boots, the exact solve 2.4 s (2026-11-18).
  // Both only ever run on a craft that gated in, and the answer is exact either way.
  const firstSweeps = fracture || whittleAxis ? 0 : (opts.sweepsBeforeExact ?? SWEEPS_BEFORE_EXACT);
  const tryExact = opts.exactPhaseA !== false && maxIters > firstSweeps;
  // Not with Hinekora's Lock: its rows read the moves beside it as V stands, so where phase A starts its exact solve can
  // move the answer (a few parts in a million on the speed bench's lock-annul case, 2026-12-21).
  let seedConverged = iterate(false, 0, phaseAEnd, tryExact ? firstSweeps : maxIters, tryExact && !hasLock);
  if (!seedConverged && tryExact && !(deadline !== Infinity && Date.now() > deadline)) {
    const run = {
      deadline,
      ...(opts.warmFrom ? { startPolicy: liftedPolicy(opts.warmFrom.policy) } : {}),
      // Rounds are 7–10 on every measured craft: a tenth of the slice each, capped short of its end.
      onRound: (round: number) => { emitSolve(Math.round(Math.min(0.9, (round + 1) / 10) * phaseAEnd)); },
    };
    // In Rust where it holds the moves (push.rs), the same rounds to the last bit.
    seedConverged = rs ? rs.pushForward(V, run) : solvePushForwardExactly({
      ...run, n: N, moves, isGoal: isGoalIdx, finishCost, canFinish: canReachPushForward, V, valueOf,
      freeze: (m, w) => { keepWeights(m, w, true); return settled.thrown > 0 ? settled.thrown * moves.rerollCost(m) : 0; },
      ...(hasLock ? { lockRow } : {}),
    });
    if (!seedConverged) { // not this method's craft: sweep as before, from the same start
      V.fill(0);
      seedGoals();
      for (let i = 0; i < N; i++) if (canReachPushForward[i] !== 1) V[i] = Infinity;
      seedConverged = iterate(false, 0, phaseAEnd);
    }
  }
  converged = seedConverged;
  bound = seedConverged ? 'exact' : 'lower';
  if (canRestart) {
    // No converged V0 means no proper-policy value to seed from, and an unconverged 0-init V bounds
    // the restart problem in NEITHER direction: it is climbing toward the push-forward optimum, which
    // is the far larger number (~40x, measured). Rather than print a figure with no meaning, say what
    // happened and what to do about it. Reached by a tablet's rarest four-modifier sets at Standard.
    if (!seedConverged) {
      // Which limit ran out decides whether "try harder" is advice or noise: a clock the caller set can
      // be raised, the sweep cap cannot.
      return fail(deadline === Infinity
        ? 'this craft needs more value-iteration sweeps than the solver allows — the step routes still cover it'
        // Its clock OR its sweep cap: the app's Search effort raises both. A four-modifier tablet whose
        // rarest pieces are 1 roll in 150 spends Standard's 100,000 sweeps in ~1.5 s and settles at
        // Exhaustive in ~25 s — so this does not say "out of time" (it read so until 2026-09-23).
        : 'the solver stopped before it could put a number on this craft — raise Search effort and try again '
          + '(the rarest crafts need the longest setting)', { stoppedEarly: true });
    }
    // Phase A leaves the START at Infinity when nothing finishes the craft without starting over — a
    // tablet with no Chaos and no Annul, full of the wrong modifiers, can only be binned. Phase B then
    // has nothing to descend from: every action reads Infinity, the restart included. Seed it from the
    // restart-bounded heuristic policy instead, which is proper by construction and which the closed
    // form costs exactly: an upper bound for value iteration to descend from, and a starting policy
    // for policy iteration to improve.
    const startsStuck = !Number.isFinite(V[idxOfState.get(restartKey)!]!);
    const seed = startsStuck ? heuristicPolicy() : undefined;
    if (seed && opts.solver !== 'policy' && !evaluateClosedForm(seed)) {
      return fail(opts.policy
        ? 'no route reaches this target with the currencies you have — allow more and try again'
        : 'no policy reaches the target');
    }
    converged = opts.solver === 'policy' ? iteratePolicy(500, 1000, seed) : iterate(true, 500, 1000);
    bound = converged ? 'exact' : 'upper';
  }
  emitSolve(1000);
  }

  // ── Extract policy + reachable graph from the start ─────────────────────────
  const startKey = restartKey;
  const startIdx = idxOfState.get(startKey)!;
  if (canReach[startIdx] !== 1) {
    return fail(opts.policy
      ? 'no route reaches this target with the currencies you have — allow more and try again'
      : 'no policy reaches the target');
  }
  const startCost = V[startIdx] ?? Infinity;
  if (!Number.isFinite(startCost)) return fail('no policy reaches the target');

  /** The move worth least at `k` (−1: none); its row holds until the next state's moves are read. */
  /**
   * The move the policy plays at `k`, and the cheapest move of another kind beside it (`next`, -1 when
   * there is none): what the card's "why this move" compares against. Two moves are the same kind when
   * they read the same to a player (`kindOf`), so an omened Desecration is never the runner-up of its
   * own plain draw. Free: the loop already values every move to find the best.
   */
  const plainOf = (a: McAction): McAction => {
    if (a.currency !== 'desecrate' || !a.echoes) return a;
    const { echoes: _echoes, ...plain } = a;
    return plain;
  };
  // A move's action is one object per distinct action (markovMoves.ts), so its spelling is made once.
  const kinds = new Map<McAction, string>();
  const kindOfAction = (a: McAction): string => {
    let k = kinds.get(a);
    if (k === undefined) { k = JSON.stringify(plainOf(a)); kinds.set(a, k); }
    return k;
  };
  const kindOf = (m: number): string => kindOfAction(moves.action(m));
  let vals = new Float64Array(0); // (grown to the widest state as it is met)
  /** State `i`'s best move and its runner-up of another kind. */
  const bestTwo = (i: number): { best: number; next: number; nextVal: number } => {
    let best = -1;
    let bestVal = Infinity;
    const f = moves.firstOf(i);
    const count = moves.countOf(i);
    if (count > vals.length) vals = new Float64Array(Math.max(count, 2 * vals.length));
    for (let m = f, mEnd = f + count; m < mEnd; m++) {
      const val = valueOf(m);
      vals[m - f] = val;
      if (val < bestVal) { bestVal = val; best = m; }
    }
    let next = -1;
    let nextVal = Infinity;
    if (best >= 0) {
      const own = kindOf(best);
      for (let m = f; m < f + count; m++) {
        const val = vals[m - f]!;
        if (m !== best && val < nextVal && Number.isFinite(val) && kindOf(m) !== own) { nextVal = val; next = m; }
      }
    }
    return { best, next, nextVal };
  };

  // Every state's two at once where the Rust holds the moves (rustSolve.ts `bestTwo`), its kinds as numbers.
  const kindNumber = new Map<string, number>();
  const two = rs?.bestTwo(V, Int32Array.from(moves.actions(), (a) => {
    const k = kindOfAction(a);
    let n = kindNumber.get(k);
    if (n === undefined) { n = kindNumber.size; kindNumber.set(k, n); }
    return n;
  }));

  /**
   * The answer in full: the plan, every state's row of its route table, and what is read off them. Nothing it reads
   * changes once the solve has settled but the offers' outcome order, which it puts back itself (`fromStart`), so it
   * gives the same answer whenever it is called (`unwritten`), a later solve of the same build or not.
   */
  const splitFields = (): Pick<MarkovResult, 'fringeKeys' | 'startOverKey' | 'unopened'> => (env?.only ? {
    fringeKeys: fringe.filter((i) => touched.get(i) === 1).map((i) => allStates[i]!),
    ...(opts.restartCost !== undefined ? { startOverKey: restartKey } : {}),
    unopened: fringe.length,
  } : {});
  const write = (): MarkovResult => {
  /**
   * What actually happens when this action is played — the odds the graph draws and the validator
   * samples.
   *
   * For an ordinary action that is just its distribution. For an OFFER it is emphatically not: the
   * per-draw distribution says a Desecration bricks half the time, while the player seeing three
   * offers only bricks when all three are bad. Publishing the per-draw number would put a 50% on an
   * arrow that is really 12.5%, and `simulatePolicyMean` — which samples these very edges — would then
   * "confirm" a cost the solver never computed. Same tail-sum weights as `offerValue`, against the
   * settled V.
   */
  const landed = new Landings(N);
  const landingsOf = (m: number, self: number): Landings => {
    landed.clear();
    const K = moves.len(m);
    if (moves.offer(m) === LOCK_OFFER) {
      // The orb's outcomes the plan uses, then the fallback's, self-share where the fallback left it.
      const r = lockRow(self, m);
      if (r.self > 0) landed.set(self, r.self);
      for (let j = 0; j < r.to.length; j++) landed.add(r.to[j]!, r.p[j]!);
      return landed;
    }
    if (moves.offer(m) <= 1) {
      // The action's outcomes in its own order: the self-loop back where it sat.
      const selfAt = moves.selfAt(m);
      for (let j = 0; j <= K; j++) {
        if (j === selfAt) landed.set(self, moves.selfProb(m));
        if (j < K) landed.set(moves.to(m, j), moves.prob(m, j));
      }
      return landed;
    }
    const w = new Float64Array(K);
    keepWeights(m, w, true);
    // Published cheapest-first, the order these edges have always come out in.
    const byV = Array.from({ length: K }, (_, j) => j).sort((x, y) => V[moves.to(m, x)]! - V[moves.to(m, y)]!);
    for (const j of byV) landed.add(moves.to(m, j), w[j]!);
    return landed;
  };

  // Full policy over every non-goal state (the reachable graph below is a subset) — for the MC validator.
  /**
   * An action as the result reports it: what to play, and what playing it once costs on average.
   *
   * An Echoes-omened Desecration is offered INSTEAD of the plain one (it can only be better), so where
   * its reroll is never worth taking it is published as the plain draw — the player needs no omen for
   * it, and it is worth exactly the same. Elsewhere it keeps the omen, and its cost the expected spend.
   */
  let lastLockBar = NaN;
  let lastLockUses: number[] = [];
  const published = (m: number, i = -1): { action: McAction; cost: number } => {
    const d = moves.action(m);
    const cost = moves.cost(m);
    if (d.currency === 'lock') {
      // The fallback the plan settled on, as a player would play it, and what one play spends on average.
      const r = lockRow(i, m);
      lastLockBar = r.bar;
      lastLockUses = r.uses;
      return { action: { ...d, ...(r.fallback >= 0 ? { else: published(r.fallback).action } : {}) }, cost: r.cost + r.spend };
    }
    if (moves.offer(m) <= 1 || moves.rerollCost(m) === Infinity || d.currency !== 'desecrate') return { action: d, cost };
    keepWeights(m, keptScratch, true);
    if (settled.thrown > 0) return { action: d, cost: cost + settled.thrown * moves.rerollCost(m) };
    const plain: McAction = {
      currency: 'desecrate',
      ...(d.boss ? { boss: d.boss } : {}), ...(d.side ? { side: d.side } : {}), ...(d.ancient ? { ancient: true } : {}),
      ...(d.gnawed ? { gnawed: true } : {}), ...(d.altered ? { altered: true } : {}), ...(d.mark ? { mark: true } : {}), ...(d.pend !== undefined ? { pend: d.pend } : {}),
    };
    return { action: plain, cost };
  };

  /*
   * One pass settles what the policy does EVERYWHERE — the move each state plays, what it costs on
   * average, and where it lands — as the plain data of a `RouteTable`. Every graph is a walk over it:
   * the craft's own route below, and on the Lab the route from any item a player might buy instead,
   * which is why it is the whole lattice rather than only the states the start can reach.
   */
  const policy = new Map<StateKey, McAction>();
  const actions: McAction[] = [];
  const actionIdx = new Map<string, number>();
  const act = new Int32Array(N).fill(-1);
  const actCost = new Float64Array(N);
  const outStart = new Int32Array(N + 1);
  const outTo = int32List();
  const outProb = float64List();
  const rerollAbove = new Float64Array(N).fill(NaN);
  let rerollSuffix: Float64Array | undefined;
  /** The lines state `i` throws an offer back over, as `keepWeights` just left them. */
  const rerollsAt = (i: number): void => {
    rerollAbove[i] = settled.bar;
    if (settled.suffix !== Infinity) (rerollSuffix ??= new Float64Array(N).fill(NaN))[i] = settled.suffix;
  };
  /** Per state the plan plays a Lock in: use the orb when its preview is worth at most this to finish from. */
  const lockBar = new Float64Array(N).fill(NaN);
  const lockUsed: number[] = [];
  const nextAct = new Int32Array(N).fill(-1);
  const nextValue = new Float64Array(N).fill(NaN);
  /** A move's index in `actions`, added the first time it is seen. */
  const actionAtOf = new Map<McAction, number>();
  const actionAt = (action: McAction): number => {
    // The same object is the same spelling: most states play one of the moves' own action objects.
    const seen = actionAtOf.get(action);
    if (seen !== undefined) return seen;
    // Deduplicated only to keep the table small; two spellings of one move would merely cost a slot.
    const id = JSON.stringify(action);
    let ai = actionIdx.get(id);
    if (ai === undefined) { ai = actions.length; actions.push(action); actionIdx.set(id, ai); }
    actionAtOf.set(action, ai);
    return ai;
  };
  for (let i = 0; i < N; i++) {
    outStart[i] = outTo.length;
    const key = allStates[i]!;
    if (goalAt[i] === 1) continue;
    const { best: a, next, nextVal } = two ? { best: two.best[i]!, next: two.next[i]!, nextVal: two.nextVal[i]! } : bestTwo(i);
    if (a < 0) continue;
    const shown = published(a, i);
    if (shown.action.currency === 'lock') {
      lockBar[i] = lastLockBar;
      // A fallback Desecration with the Omen of Abyssal Echoes rerolls at its own line, read just now.
      if (shown.action.else?.currency === 'desecrate' && shown.action.else.echoes) rerollsAt(i);
    }
    // `published` keeps the omen only where the plan rerolls, having just run the keep rule — so the
    // line it rerolls below is fresh in `settled`, and a player following the plan needs it.
    if (shown.action.currency === 'desecrate' && shown.action.echoes) rerollsAt(i);
    policy.set(key, shown.action);
    act[i] = actionAt(shown.action);
    actCost[i] = shown.cost;
    if (next >= 0) {
      // The runner-up as a player would play it: an Echoes omen is the solver's refinement of a plain
      // Desecration, never the move a card names on its own.
      nextAct[i] = actionAt(plainOf(moves.action(next)));
      nextValue[i] = nextVal;
    }
    // The outcomes a Lock's preview lands on and the plan uses the orb on (`RouteTable.lockUsed`).
    const uses = shown.action.currency === 'lock' ? new Set(lastLockUses) : undefined;
    const lands = landingsOf(a, i);
    for (let e = 0; e < lands.n; e++) {
      const p = lands.odds[e]!;
      if (p <= 0) continue;
      const j = lands.to[e]!;
      outTo.push(j);
      outProb.push(p);
      if (hasLock) lockUsed.push(uses?.has(j) ? 1 : 0);
    }
  }
  outStart[N] = outTo.length;
  const table: RouteTable = {
    keys: allStates, value: V, act, actions, actCost,
    outStart, outTo: outTo.done(), outProb: outProb.done(),
    goal: isGoalIdx, goalIdx: idxOfState.get(goalKey)!,
    restartIdx: startIdx, canRestart, rerollAbove, ...(rerollSuffix ? { rerollSuffix } : {}), nextAct, nextValue, ...(hasLock ? { lockBar, lockUsed: Uint8Array.from(lockUsed) } : {}),
    positions: list.map(idsOf), slotMasks, obstacles: siblings.obstacles, ...(copies.length ? { copies } : {}),
    suffixes: list.reduce((m, t, i) => (t.type === 'suffix' ? m | bit(i) : m), 0), rolls: sideRolls(data, pools, start.level, siblings),
    ...(whittle && Number.isFinite(whittle.below) ? { whittleLines: whittle.lines } : {}),
    ...(afterFracture ? { whittleAfterFracture: true as const } : {}),
  };

  // The craft's own route: the walk any other root gets too, from the start (markovRoute.ts). Walked when `nodes` or
  // `edges` is first read, its visit rates with `nodes`: a solve the split runs only for its values reads neither.
  const walk = lazyWalk(table, startIdx);

  /*
   * What finishing costs from every CLEAN item the craft could start from — a table lookup, since
   * value iteration solved every cell of the lattice (markovStarts.ts has the rules for which cell a
   * set of mods is read from). Both rungs a buyer meets: Magic and Rare.
   *
   * `bareCost` keeps its own read at `s0.rarity`, because it answers a different question (what the
   * craft in front of you would cost with none of it done) and `ItemWorth` is built on that meaning.
   * It equals the empty Rare row only when the craft starts Rare.
   */
  const holdings = startCandidates({
    list, slotMasks, rarities, encode, obstacles: siblings.obstacles.prefix | siblings.obstacles.suffix,
    valueAt: (key) => { const i = idxOfState.get(key); return i === undefined ? undefined : V[i]; },
  });
  // Played on real items when asked — the replay classifies every item the way `s0` was classified and
  // asks this very policy what to do, so it can only ever describe the plan the result reports.
  const replay = opts.replay && bound === 'exact'
    ? replayPolicy({
      data, start, list, idxOf, encode, blocks: siblings.blocks, ...(fracture ? { fracture: true } : {}),
      ...(abyssMark ? { abyssMark } : {}), ...(heldMark ? { heldMark } : {}),
      policy: opts.policyBeside ? new Map([...opts.policyBeside, ...policy]) : policy,
      ...(afterFracture ? { whittleAfterFracture: true } : {}),
      ...(whittle ? { whittleLines: whittle.lines, trackBlocked: blockedLines > 0 } : {}),
      isGoal: finishes,
      valueOf: (key) => { const i = idxOfState.get(key); return i === undefined ? undefined : V[i]; },
      ...(opts.restartCost === undefined ? {} : { restartCost: opts.restartCost }),
      ...(opts.fillOnFinish || opts.fluxFinish ? { finishCost: (item: ItemState) =>
        (opts.fillOnFinish ? ((baseLimits.prefixes - item.prefixes.length) + (baseLimits.suffixes - item.suffixes.length)) * exaltPrice! : 0)
        + (opts.fluxFinish && ![...item.prefixes, ...item.suffixes].some((p) => isWantedRes(p.modId)) ? opts.fluxFinish.price : 0) } : {}),
      costOf: (a) => actionCostOf(prices, a),
      // An omened Desecration rerolls where the plan does, at the line the table records.
      ...(prices.omens[ECHOES_OMEN] !== undefined ? { reroll: {
        cost: prices.omens[ECHOES_OMEN],
        above: (key: StateKey) => {
          const i = idxOfState.get(key);
          return i === undefined ? undefined : rerollLines({ rerollAbove, ...(rerollSuffix ? { rerollSuffix } : {}) }, i);
        },
      } } : {}),
      ...(hasLock ? { lock: {
        bar: (key: StateKey) => {
          const i = idxOfState.get(key);
          const v = i === undefined ? NaN : lockBar[i]!;
          return Number.isFinite(v) ? v : undefined;
        },
      } } : {}),
    }, opts.replay)
    : undefined;
  // Its own read, at the STARTING rarity — see the note above on why that differs from `holdings`.
  const bareIdx = idxOfState.get(encode(0, 0, 0, 0, FLAG_NONE, s0.rarity));
  const bareV = bareIdx === undefined ? undefined : V[bareIdx];
  const bare = bareV !== undefined && Number.isFinite(bareV) ? bareV : undefined;
  // Only asked of a solve without the orb, which is the one `withFractureOrb` reads it from.
  let fractureCeiling = -Infinity;
  if (!fractureAxis && !list.some((t) => t.fractured) && fracturedIds.size === 0) {
    for (let i = 0; i < N; i++) {
      const v = V[i]!;
      if (!Number.isFinite(v) || v <= fractureCeiling || isGoalIdx[i] === 1) continue;
      const st = decodeState(allStates[i]!);
      if (st.rarity === 'rare' && !st.extra && (st.frac ?? FRAC_NONE) === FRAC_NONE
        && popcount(st.present | st.blocked) + st.jp + st.js >= 4) fractureCeiling = v;
    }
  }
  // And for a Forgemark: any Rare with nothing locked, no crafted or desecrated mod, and a mod it could go on.
  let forgemarkCeiling = -Infinity;
  if (!fractureAxis && !list.some((t) => t.fractured) && fracturedIds.size === 0) {
    for (let i = 0; i < N; i++) {
      const v = V[i]!;
      if (!Number.isFinite(v) || v <= forgemarkCeiling || isGoalIdx[i] === 1) continue;
      const st = decodeState(allStates[i]!);
      if (st.rarity === 'rare' && !st.extra && (st.frac ?? FRAC_NONE) === FRAC_NONE && st.flagged === FLAG_NONE && !st.mark
        && st.blocked + st.jp + st.js > 0) forgemarkCeiling = v;
    }
  }
  // The skip check (markovGate.ts): could a Whittled Chaos, in its luckiest case, beat this solve's value anywhere?
  const whittleMayPay = !whittleAxis && whittleLuckiest && (opts.whittleCheck ?? whittleCheckOn())
    ? whittleBeats(N, V, allStates, idxOfState, isGoalIdx, isFringe, whittleLuckiest) : undefined;
  // Likewise for the Omen of Whittling: any Rare with a mod a Chaos Orb could take.
  let whittleCeiling = -Infinity;
  if (!whittleAxis) {
    for (let i = 0; i < N; i++) {
      const v = V[i]!;
      if (!Number.isFinite(v) || v <= whittleCeiling || isGoalIdx[i] === 1) continue;
      const st = decodeState(allStates[i]!);
      if (st.rarity === 'rare' && popcount(st.present | st.blocked) + st.jp + st.js > 0) whittleCeiling = v;
    }
  }
  // Likewise for Hinekora's Lock (markovLock.ts): any Rare not yet finished, where the orbs it goes before are played.
  // Read only where a Lock is on offer here: the kept values are held for its second solve.
  let lockCeiling = -Infinity;
  if (!hasLock && opts.hinekoraLock !== false && lockOffered(rawPrices, start, opts.policy) !== undefined) {
    for (let i = 0; i < N; i++) {
      const v = V[i]!;
      if (!Number.isFinite(v) || v <= lockCeiling || isGoalIdx[i] === 1) continue;
      if (decodeState(allStates[i]!).rarity === 'rare') lockCeiling = v;
    }
  }
  // Does the plan, from where it starts, ever reach a Whittled Chaos? Walked over the policy's whole table.
  let whittled = false;
  if (whittle !== undefined) {
    const seen = new Uint8Array(N);
    const stack = [startIdx];
    seen[startIdx] = 1;
    while (stack.length > 0) {
      const i = stack.pop()!;
      const a = act[i]! >= 0 ? actions[act[i]!] : undefined;
      if (a?.currency === 'chaos' && a.whittle === true) { whittled = true; break; }
      for (let e = outStart[i]!; e < outStart[i + 1]!; e++) {
        const j = table.outTo[e]!;
        if (seen[j] === 0) { seen[j] = 1; stack.push(j); }
      }
    }
  }
  // Does the plan, from where it starts, ever finish on a sibling and pay the Flux? The same walk.
  let fluxUsed = false;
  if (fluxAt >= 0) {
    const seen = new Uint8Array(N);
    const stack = [startIdx];
    seen[startIdx] = 1;
    while (stack.length > 0) {
      const i = stack.pop()!;
      if (isGoalIdx[i] === 1 && fluxCostOf(decodeState(allStates[i]!)) > 0) { fluxUsed = true; break; }
      for (let e = outStart[i]!; e < outStart[i + 1]!; e++) {
        const j = table.outTo[e]!;
        if (seen[j] === 0 && table.outProb[e]! > 0) { seen[j] = 1; stack.push(j); }
      }
    }
  }
  // The unopened states the plan reaches from its start: none, and it is a plan wholly inside the envelope.
  const envelopeFringe: StateKey[] = [];
  if (env) {
    const seen = new Uint8Array(N);
    const stack = [startIdx];
    seen[startIdx] = 1;
    while (stack.length > 0) {
      const i = stack.pop()!;
      if (isFringe[i] === 1) { envelopeFringe.push(allStates[i]!); continue; }
      for (let e = outStart[i]!; e < outStart[i + 1]!; e++) {
        const j = table.outTo[e]!;
        if (seen[j] === 0) { seen[j] = 1; stack.push(j); }
      }
    }
  }
  return withLazyGraph(walk, {
    expectedCost: startCost, feasible: true, converged, bound, policy,
    // `canon` is made outside this solve, so a caller holding the values does not hold the solve's moves.
    ...(opts.keepValues ? { plainValues: { keys: allStates, V, canon: canonFor(fracture, encode) } } : {}),
    ...(env ? { envelopeFringe } : {}),
    ...splitFields(),
    // The route table's own arrays: an unopened state has no move, so its row is empty there already.
    ...(env?.only && env.seeds ? { policyNext: { keys: allStates, start: outStart, to: table.outTo } } : {}),
    ...(Number.isFinite(fractureCeiling) ? { fractureCeiling } : {}),
    ...(Number.isFinite(forgemarkCeiling) ? { forgemarkCeiling } : {}),
    ...(Number.isFinite(whittleCeiling) ? { whittleCeiling } : {}),
    ...(whittleMayPay !== undefined ? { whittleMayPay } : {}),
    ...(Number.isFinite(lockCeiling) ? { lockCeiling } : {}),
    ...(!opts.keepValues && (Number.isFinite(whittleCeiling) || Number.isFinite(lockCeiling)) ? { plainValues: { keys: allStates, V } } : {}),
    ...(whittled ? { whittled: true } : {}),
    ...(fluxUsed ? { fluxUsed: true } : {}),
    // Locked junk is given up on (`lockedDead`); where a spare slot could have kept it, the plan says so.
    // (Read off the walk only where some state plays such a move at all.)
    ...((spare.prefixes > 0 || spare.suffixes > 0) && actions.some(locks) && walk().walked.some((x) => x.action !== undefined && locks(x.action)) ? { junkLockRestarts: true } : {}),
    ...(bones ? { bones } : {}),
    ...(bare !== undefined ? { bareCost: bare } : {}),
    ...(holdings.length > 0 ? { holdings } : {}),
    ...(!opts.keepRoutes ? {} : bound === 'exact' ? { routes: table } : bound === 'upper' ? { drawnTable: pruneRoutes(table, [startIdx]) } : {}),
    ...(opts.restartCost !== undefined ? { restartCost: opts.restartCost } : {}),
    ...(replay ? { replay } : {}),
  });
  };
  if (!planLater || !two || hasLock || opts.replay || !opts.keepValues || bound !== 'exact') return write();
  // The plan is left to write. Writing it also re-sorts the offers it plays, ties by index: done here all the same, or
  // the next solve of this build would start from another order and could end a last bit away.
  let restarts = false;
  for (let i = 0; i < N; i++) {
    const m = two.best[i]!;
    if (goalAt[i] === 1 || m < 0) continue;
    if (moves.isRestart(m)) restarts = true;
    if (moves.offer(m) > 1) sortOffer(m, true);
  }
  return {
    expectedCost: startCost, feasible: true, converged, bound, nodes: [], edges: [], policy: new Map(),
    plainValues: { keys: allStates, V, canon: canonFor(fracture, encode) }, ...splitFields(),
    unwritten: { restarts, startKey, write },
  };
  };
  const answer = solveBuilt(env?.upper, opts.planLater);
  // A build kept to solve again holds its lattice as well as its moves (the states' keys, the index of them, the
  // sets over them): counted too, so a split keeps no more than its budget (`REUSE_BYTE_BUDGET`, markovSplit.ts).
  const keptBytes = heldBytes + N * BUILT_STATE_BYTES;
  if (opts.onMoves) {
    const unopened = new Uint8Array(N);
    for (const i of fringe) unopened[i] = 1;
    opts.onMoves({ keys: allStates, idx: idxOfState, moves, unopened, lattice }, keptBytes);
  }
  opts.onBuilt?.((upper, planLater) => solveBuilt(upper, planLater), keptBytes);
  return answer;
}
