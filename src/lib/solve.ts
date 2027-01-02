// What a "compute" actually is, as data rather than as a pile of calls at a click handler.
//
// The heavy planners used to run inline on the main thread, so pressing Compute froze the tab — a
// 3-target from-item craft blocks for ~3.9 seconds, and value iteration is only ~11% of that (the rest
// is building the action lattice), so no tuning was going to fix it. They now run in a Web Worker.
//
// Crossing a worker boundary means a request has to be describable as a plain message, which is what
// this file is for: `SolveRequest` names the two computes the UI can ask for, and `runSolve` performs
// one. It stays free of Worker and DOM so it can be unit-tested directly — the worker adapter around
// it (engine.worker.ts) is then thin enough to hold no logic worth testing, which matters because
// jsdom has no Worker at all.

import type { Engine } from './engine.ts';
import { optimize, optimizeItem, optimizeItemMarkov, alternatives, alternativesForItem } from './engine.ts';
import { heldInFresh, heldKeyIn, locksWanted, playedFrom, setAsideAtOnce, replaySetAside } from './heldInFresh.ts';
import { buildItemState } from './engineMap.ts';
import type {
  AltTargetInput, EngineAlternatives, EngineMarkovResult, EngineResult, ExistingItem, TargetInput,
} from './engineTypes.ts';
import { heldFluxCopies } from '../../packages/optimizer/src/flux.ts';
import type { MarkovProgress, WatchMod } from '../../packages/optimizer/src/markovFromItem.ts';
import { policyFor, type CurrencyPolicy } from '../../packages/optimizer/src/cost.ts';
import type { Spare } from '../../packages/optimizer/src/slots.ts';
import type { PieceRunnerFactory } from '../../packages/optimizer/src/markovSplit.ts';
import { startOverCost } from './newBase.ts';
import { carryRoots } from '../simple/carry.ts';
import { averaged } from './okayMods.ts';
import { readSeed, type PlanSeed } from './planSeed.ts';

/**
 * The two computes the UI can ask for, each mirroring one existing Compute button:
 *  - `lab`  — the Engine Lab's planner: a cost↔probability frontier, plus the budget near-miss list
 *             when a budget is set. Starts from a white base, or from the carved item when the user
 *             has marked fractured mods.
 *  - `item` — the from-item planner: the same frontier for an item you hold, plus the MDP's true
 *             expected cost and policy graph.
 */
interface ExcludingRequest {
  /**
   * Also play the solved plan out on real items (markovReplay.ts) — the spread of what one craft costs,
   * for the gear tabs' "Play it out". On demand, because it runs to a clock of its own: seconds a
   * compute nobody asked it of would wait through. The Tablets tab gets it from its watch list instead.
   */
  readonly playOut?: boolean;
  /**
   * Price-sheet keys for currencies and omens the player doesn't have ('chaos_perfect',
   * 'OmenofLight', …). An array, not a Set, so the worker message is plainly structured-clone-safe;
   * `runSolve` rebuilds the Set once per solve.
   */
  readonly excluded?: readonly string[];
  /**
   * Runes the player says are socketed, by id (`packages/engine/src/runes.ts`).
   *
   * They change what the item may hold — a second crafted modifier, a fourth suffix — so EVERY planner
   * in the solve has to see the same set, exactly as `excluded` does: a frontier built without them
   * beside a model built with them would be two answers to different questions.
   */
  readonly runes?: readonly string[];
  /**
   * A plan for this same craft solved elsewhere (a player's browser), to START the model's solve from
   * (`MarkovOptions.seedFrom`) — never to answer with. Untrusted: read through `readSeed`, ignored when
   * malformed. A good one skips nearly all of a long solve; a bad one costs a plain solve and changes no
   * answer. A held item's own solve ignores it; with `checkOnly` (the server's check) every craft reads it.
   */
  readonly seed?: unknown;
  /**
   * With `seed`: only CHECK that plan (`MarkovOptions.seedOnly`) — when it does not prove out, the model
   * answers with no plan rather than solving. The plan checker sets it (server/solveJob.mjs); a browser never.
   */
  readonly checkOnly?: boolean;
  /**
   * With `seed` and `checkOnly`: the plan is one the server proved at older prices, re-priced at today's — when
   * a move now does better, policy iteration carries on from the plan to the new optimum
   * (`MarkovOptions.seedImprove`) instead of the plan being refused. The server sets it (server/library.mjs).
   */
  readonly reprice?: boolean;
  /**
   * Positions on the finished item the player said they don't care about — one count per side
   * (`Spare`, packages/optimizer/src/slots.ts). A plain object of two numbers, so the worker message
   * stays trivially structured-clone-safe.
   *
   * It changes what FINISHED means, so it goes everywhere `runes` goes and for the same reason: a
   * frontier built without it beside a model built with it would be two answers to different questions.
   * Which of them can act on it differs — see `OptimizeParetoOptions.spare` — but being TOLD is not
   * optional for any of them.
   */
  readonly spare?: Spare;
  /**
   * The finished item must hold no desecrated mod (`MarkovOptions.boneFreeEnd`): a later step still needs the
   * item's one Desecration. Asked of a plan's step 2 when its step 3 desecrates (src/simple/runeLast.ts).
   */
  readonly boneFreeEnd?: boolean;
  /**
   * The catalyst quality a ring or amulet can be raised to (`maxQualityOf`: 20%, a Breach Ring's 40%), read off
   * the concrete base the player picked, for the Omen of Catalysing Exaltation (markovCatalyst.ts). Absent ⇒ 20%.
   */
  readonly maxQuality?: number;
  /**
   * The quality every new white base took before its mods, as a price key and how many: what a start over pays (newBase.ts `startOverCost`).
   * Only on requests from 2026-12-30 to 2027-01-02, kept so a saved plan still opens as it was solved: quality goes on the finished
   * item since (qualityPlan.ts), and a new request names none.
   */
  readonly perBase?: { readonly key: string; readonly n: number };
  /**
   * The player's "how hard should I look?" limits (src/lib/searchEffort.ts). Plain numbers so the
   * worker message stays trivially structured-clone-safe, same reasoning as `excluded` above.
   * Absent ⇒ each planner keeps its own built-in default, which is what tests rely on.
   */
  readonly effort?: {
    readonly maxMillis: number;
    readonly maxNodes: number;
    /** Value-iteration sweeps. Absent ⇒ the solver's own default, which is what tests rely on. */
    readonly maxSweeps?: number;
    /** Phase-B solver. 'policy' ends on a proof of optimality rather than a residual tolerance. */
    readonly solver?: 'value' | 'policy';
    /** Weigh the Fracturing Orb in the true cost (`EffortLimits.fractureOrb`). */
    readonly fractureOrb?: boolean;
    /** Also weigh several Forgemarks reforged at once: off in every plan since 2026-12-16; the speed bench and tests only. */
    readonly severalForgemarks?: boolean;
    /**
     * `false` leaves out the step planners' fixed routes (`plan` / `result`): their search goes through every way of
     * filling a group ("any 3 of these 9" is 84), each a craft of its own, and never touches the true cost or the plan.
     * For a caller that shows neither: the planner's "mods I don't want" (src/simple/avoidMods.ts), whose groups are wide.
     */
    readonly stepRoutes?: boolean;
  };
}

export type SolveRequest =
  | ({
      readonly kind: 'lab';
      /** A white base to craft from, or the item the fractured mods carve out. */
      readonly from: { readonly baseId: string; readonly level: number } | { readonly item: ExistingItem };
      readonly targets: readonly TargetInput[];
      /** Set to also answer "what does this much money actually buy?". */
      readonly budget?: number;
      /** What another white base costs the player, in exalt-equivalents. Absent ⇒ WHITE_BASE_COST.
       *  Only reaches the model on a from-WHITE craft or a `rebuyable` item: a held or carved one cannot be
       *  restarted. */
      readonly baseCost?: number;
      /** Targets with pins applied, for the budget search. Defaults to `targets`. */
      readonly want?: readonly AltTargetInput[];
      /**
       * Modifiers to watch for on the way — each entry a set that has to sit on the item at once. The
       * Tablets tab's watch list: "while you roll for that, this can land, and it sells for more".
       *
       * Answered by PLAYING the solved policy on real items (markovReplay.ts), so it costs a second or
       * two on top of the solve and only a from-white craft asks for it.
       */
      readonly watch?: readonly (readonly WatchMod[])[];
      /**
       * What each `watch` entry sells for, in exalts, in the same order — 0 for one nobody priced. The
       * replay then sells a priced set when that beats carrying on (`ReplayOptions.sell`).
       */
      readonly sell?: readonly number[];
      /** Fill the finished item's empty slots with Exalts, and charge for them — `MarkovOptions.fillOnFinish`. */
      readonly fillOnFinish?: boolean;
      /**
       * Solve a SMALL lattice the sure way: policy iteration from the heuristic policy, skipping phase A
       * (`MarkovOptions.heuristicSeed`), each policy costed exactly (`MarkovOptions.exactEvaluation`).
       * The Tablets tab's: a tablet's four rarest modifiers never settled otherwise, at any Search effort.
       */
      readonly smallLattice?: boolean;
      /**
       * The `from.item` can be bought again, at `baseCost`, and a start over buys one — a Magic tablet off
       * the market that a tablet craft starts from instead of a plain one. A held or carved item cannot.
       */
      readonly rebuyable?: boolean;
      /**
       * A held `from.item` the player could also set aside for a new white base at `baseCost`. The craft is
       * then solved from that white base too, and the held item is priced in its plan wherever that is
       * cheaper (`withFreshFallback`): a held item never costs more to finish than starting over. The plan
       * from a white base keeps "start over" as a move from every state, the held item's own included.
       */
      readonly orFresh?: boolean;
      /**
       * Internal (`withFreshFallback`): play the plan out from this held item rather than from the white base,
       * a start over still taking a new base. The from-white plan is the held item's when it sets the item aside.
       */
      readonly replayFrom?: ExistingItem;
      /**
       * Internal (`withFreshFallback`): the Essence copies of a wanted resistance on the held item, which the new base's
       * plan keeps a place for beside its Flux (`MarkovOptions.fluxKeeps`), so that item is a state of it.
       */
      readonly fluxKeeps?: readonly string[];
    } & ExcludingRequest)
  | ({
      readonly kind: 'item';
      readonly item: ExistingItem;
      readonly targets: readonly TargetInput[];
    } & ExcludingRequest);

export type SolveResult =
  | {
      readonly kind: 'lab'; readonly result: EngineResult; readonly alts: EngineAlternatives | null;
      /** The true-cost model for a lab craft too. It only ever ran for the Item tab, so the app's
       *  PRIMARY mode — craft this from a white base — had no honest cost and no policy at all. */
      readonly markov: EngineMarkovResult;
      /** An answer shown while the solve still weighs the Omen of Whittling or the Fracturing Orb
       *  (`onPreview`): the final one replaces it, and is never dearer. */
      readonly preview?: true;
    }
  | { readonly kind: 'item'; readonly plan: EngineResult; readonly markov: EngineMarkovResult; readonly preview?: true };

/**
 * Every phase that can report. `item` runs the MDP's three; `lab` runs planning, the MDP, a replay of
 * its policy when the request has a watch list, and, when a budget is set, the budget search.
 */
export type SolvePhase = MarkovProgress['phase'] | 'plan' | 'replay' | 'playout' | 'withoutBones' | 'alternatives';

/**
 * How far along a solve is, as a single 0–1 fraction the UI can render directly.
 *
 * The solvers deliberately report only raw done/total counts, because weighting phases against each
 * other is a presentation call — and they are nowhere near equal in wall-clock terms.
 */
export interface SolveProgress {
  readonly phase: SolvePhase;
  readonly fraction: number;
}

type Span = readonly [number, number];

/** Place `done/total` inside a span. Total 0 means "nothing to do", which is done, not undefined. */
function within(span: Span, done: number, total: number): number {
  const f = total > 0 ? Math.min(1, Math.max(0, done / total)) : 1;
  return span[0] + (span[1] - span[0]) * f;
}

/**
 * Wall-clock share of each MDP phase. Measured — and the measurement does not hold still, which is the
 * point of this note:
 *
 *   3-target Wand craft   actions ~89%   VI ~11%   (VI converges in tens of sweeps)
 *   5-target Wand craft   actions  0.2%  VI ~99%   (54ms vs 24.4s — VI never converges, burning its
 *                                                   whole sweep budget)
 *
 * So the split depends on whether value iteration converges, which is not knowable before running it.
 * The old weights came from the first craft alone and gave `actions` 85% of the bar; on the second the
 * bar reached 85% in 54ms and then crawled for 24 seconds, which reads as a hang. These weights are a
 * compromise: neither craft sprints-then-stalls, and neither stalls-then-sprints.
 */
const MDP_SPAN: Record<MarkovProgress['phase'], Span> = {
  actions: [0, 0.4],
  compile: [0.4, 0.45],
  solve: [0.45, 1],
};

/**
 * An item compute runs the step planner and then the MDP. Measured on the reported craft: ~3.2s for
 * the step planner against an MDP that runs to its cap (15s at the Standard effort). The step planner
 * used to report nothing at all, so the bar sat motionless through its share.
 */
const ITEM_PLAN: Span = [0, 0.2];
const ITEM_MDP: Span = [0.2, 1];
/** Share of the effort budget the ITEM tab's step planner may spend before the MDP takes the rest.
 *  The lab's step planner takes the whole clock as a CEILING and normally finishes far inside it, so
 *  the model gets the remainder (`clockLeft`) rather than a fixed share. */
const ITEM_PLAN_SHARE = 0.4;

/**
 * What another white base costs when the player has not said — NOT what the app believes one costs.
 *
 * Zero, and deliberately so rather than by omission: the sheet has no key for a base (`stepCost` would
 * silently make an absent key 0 anyway — see CLAUDE.md), and any other default would be a number
 * nobody has measured, which is the failure `DESECRATED_ASSUMED_WEIGHT` already represents.
 *
 * It is not a harmless default. This is the MDP's `restartCost`, and at 0 the policy bins almost
 * anything rather than repair it — measured at 1,015 of 1,041 states choosing to start over, stable at
 * every sweep budget, so the true optimum rather than an artifact. That is correct arithmetic on a
 * premise only the player can supply, which is why `LabRequest.baseCost` exists and this is merely
 * where the answer falls back to.
 */
export { WHITE_BASE_COST, startOverCost } from './newBase.ts';

/**
 * How much replaying may cost when a request names modifiers to watch for.
 *
 * Crafts differ by three orders of magnitude in how long they run — a 2+2 tablet plays ~800 moves, one
 * wanting two of the rarest suffixes ~21,000 — so a fixed run count would be instant on one and a
 * minute on the other. The clock is what the player actually waits, and `ReplayResult.runs` says how
 * many crafts fitted inside it, which is what a panel showing the share has to weigh.
 */
const REPLAY_RUNS = 20_000;
const REPLAY_MILLIS = 2_000;
/**
 * The model's share of its span of the bar when a replay follows it. The replay runs to its clock — on
 * a tablet ~2s, after a model done in ~30ms — so it takes the rest, rather than leaving a full bar
 * standing still while it plays.
 */
const MODEL_BEFORE_REPLAY = 0.1;
/**
 * A gear craft played out on request: longer than a tablet's, since the player asked and is watching the
 * bar, and a long gear craft fits only a few hundred crafts into two seconds. The model's share of the bar
 * is larger too — a gear solve can itself take seconds, where a tablet's takes milliseconds.
 */
const PLAYOUT_MILLIS = 4_000;
const MODEL_BEFORE_PLAYOUT = 0.5;
/**
 * The model's share of the bar the solve without bones takes, when a craft is solved that way first
 * (markovBoneFree.ts): measured at 75–90% of the pair's time, the seeded solve with bones the rest.
 */
const BONE_FREE_SHARE = 0.75;

/**
 * A lab compute's split depends on whether a budget was set, which is why these can't be a static
 * per-phase table like the MDP's. With a budget the search dominates by two orders of magnitude (at 6
 * targets: ~64ms planning against ~7.3s searching); without one, planning IS the whole compute — and
 * planning alone can still be slow enough to watch, which is how the bar came to sit at 0%.
 */
// A lab compute now has up to three phases, not two: the step frontier, the true-cost model, and —
// only when a budget is set — the near-miss search. The model is the slow one when there is no budget,
// so it owns most of the bar there; with a budget the search still dominates by two orders of magnitude
// (~64ms planning against ~7.3s searching at 6 targets).
const LAB_PLAN_ALONE: Span = [0, 0.3];
const LAB_MDP_ALONE: Span = [0.3, 1];
const LAB_PLAN_THEN_SEARCH: Span = [0, 0.05];
const LAB_MDP_THEN_SEARCH: Span = [0.05, 0.35];
const LAB_SEARCH: Span = [0.35, 1];

/** Map the MDP's raw counts onto one monotone 0–1 fraction. */
export function toFraction(p: MarkovProgress): number {
  return within(MDP_SPAN[p.phase], p.done, p.total);
}

/**
 * Run the true-cost model without letting its failure take down the rest of the solve.
 *
 * The MDP is an ADDITION to both tabs: the step frontier is what the user asked for and it has already
 * been computed by the time this runs. A model that cannot represent some craft — an essence target, a
 * shape it has no action for — must say so in its own card, not remove the answer sitting next to it.
 * Not a blanket catch: the message is carried through to `reason`, which the panel renders.
 */
function markovOrReason(run: () => EngineMarkovResult): EngineMarkovResult {
  try {
    return run();
  } catch (err) {
    return {
      applicable: false, feasible: false, expectedCost: Infinity, converged: true, bound: 'exact', assumedOdds: false,
      nodes: [], edges: [],
      reason: `the true-cost model couldn’t handle this craft: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * …and the same protection in the other direction, which the rule above always implied.
 *
 * The step planner throws on shapes it cannot express, and `runSolve` called it unguarded — so a craft
 * naming ONLY an essence mod ("an essence-only mod needs a Magic item first") took down the whole
 * compute, model included, even though the MDP answers it perfectly well: transmute, roll whatever
 * lands, then essence. That is the exact inverse of the failure `markovOrReason` exists to prevent, and
 * it became reachable the moment the model learned to buy an Essence (2026-08-28).
 *
 * An empty frontier is already a state both tabs render. Carrying the planner's own sentence into
 * `reason` is what stops it rendering as the generic "nothing this search tried worked", which would be
 * a confident wrong diagnosis — the search did not try and fail, it declined to start.
 */
function frontierOrReason(run: () => EngineResult): EngineResult {
  try {
    return run();
  } catch (err) {
    return {
      frontier: [], plansEvaluated: 0, assumedOdds: false,
      reason: `the step planner can’t lay out this craft: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** No fixed routes asked for (`effort.stepRoutes`): no reason given, so nothing is said about them. */
const NO_ROUTES: EngineResult = { frontier: [], plansEvaluated: 0, assumedOdds: false };

/** The plan a request was sent with, read through `readSeed`; null when there is none or it is not one. */
const seedOf = (req: SolveRequest): PlanSeed | null => (req.seed === undefined ? null : readSeed(req.seed));
/** Start the model from a sent plan: tried first whatever the solver, and when it does not settle the solve runs
 *  as it would have without it (`seedBeforeValue`). */
const seededBy = <T extends object>(seed: PlanSeed | null, o: T, checkOnly = false, reprice = false): T => ({
  ...o, ...(seed ? { seedFrom: seed, seedBeforeValue: true } : {}), ...(checkOnly ? { seedOnly: true } : {}),
  ...(checkOnly && reprice ? { seedImprove: true } : {}),
});

/** Perform one solve. Pure compute — no Worker, no DOM — so tests can call it directly. */
export function runSolve(
  engine: Engine, asked: SolveRequest, onProgress?: (p: SolveProgress) => void,
  /** The answer without the Omen of Whittling or the Fracturing Orb, while the solve with them runs. */
  onPreview?: (r: SolveResult) => void,
  /** Solve the Fracturing Orb's split pieces side by side (splitLanes.ts); absent: one after another. */
  pieceRunner?: PieceRunnerFactory,
): SolveResult {
  // The mods left okay ("Anything except mods I don't want") are counted, not kept track of one by one (okayMods.ts).
  const { eng, req } = averaged(engine, asked);
  if (req.kind === 'lab' && req.orFresh && 'item' in req.from && !req.rebuyable && req.checkOnly !== true) {
    return withFreshFallback(eng, req, req.from.item, onProgress, onPreview, pieceRunner);
  }
  // Built once per solve, then shared by every planner below — they must all run under the same rules,
  // or the frontier and the MDP could recommend plans the other considers unbuildable.
  // `policyFor` widens "no Perfect Essences" to each one's own key, which is what every planner reads.
  const policy: CurrencyPolicy | undefined = policyFor(eng.data.mods, req.excluded);
  const withPolicy = <T extends object>(o: T): T => (policy ? { ...o, policy } : o);
  // The socketed runes, carried onto whatever each planner is handed: the OPTIONS on a from-white call,
  // which has no item, and the ITEM itself everywhere else (`buildItemState` applies them there).
  const runes = req.runes?.length ? req.runes : undefined;
  const runed = <T extends object>(o: T): T => (runes ? { ...o, runes } : o);
  // Free slots, carried onto every planner's OPTIONS. Unlike runes there is no item half to this: a
  // free slot describes the target, not the thing in your stash.
  const spare = req.spare && (req.spare.prefixes > 0 || req.spare.suffixes > 0) ? req.spare : undefined;
  const spared = <T extends object>(o: T): T => (spare ? { ...o, spare } : o);
  // What finished means for the model alone: the step planners draw routes and never decide the cost.
  const freed = <T extends object>(o: T): T => (req.boneFreeEnd ? { ...o, boneFreeEnd: true } : o);
  // Each limit goes to the planner that owns it: relaxed targets to the budget search, the clock to
  // the step planner. Absent ⇒ the planner's own default stands.
  //
  // `withPlanLimit` used to sit here handing the step planner `maxPlans`, which chose a coarser
  // orb-strength depth. The lever DP removed that dial (see searchEffort.ts), so the step planner's
  // only throttle is time — which it had never actually been given on the lab path, where
  // `OptimizeParetoOptions.maxMillis` was declared and read by nothing. It is a CEILING, not a
  // reservation: the model still takes whatever is left over via `clockLeft()`, and the item tab
  // overrides it with its own minority share below.
  const eff = req.effort;
  const withClock = <T extends object>(o: T): T => (eff ? { ...o, maxMillis: eff.maxMillis } : o);
  const withNodeLimit = <T extends object>(o: T): T => (eff ? { ...o, maxNodes: eff.maxNodes } : o);
  /**
   * The MDP's sweep cap — and it must reach BOTH the lab and item paths, which is why it is a helper
   * rather than a spread at each call site.
   *
   * On a craft that exhausts its sweeps the wall clock never binds, so without this the whole effort
   * ladder is inert for exactly the crafts the reader raised it for: measured, a six-target T1 craft
   * ran 1,035s and stopped on the sweep cap, not the clock. Wiring only one of the two paths is a
   * live failure mode — the first version of this did that, and only a behavioural test caught it.
   */
  const withSweepLimit = <T extends object>(o: T): T => ({
    ...o,
    ...(eff?.maxSweeps === undefined ? {} : { maxIters: eff.maxSweeps }),
    ...(eff?.solver === undefined ? {} : { solver: eff.solver }),
    ...(eff?.fractureOrb ? { fractureOrb: true, ...(pieceRunner ? { pieceRunner } : {}) } : {}),
    ...(eff?.severalForgemarks ? { severalForgemarks: true } : {}),
    ...(req.maxQuality !== undefined ? { catalysts: { maxQuality: req.maxQuality } } : {}),
    ...(req.kind === 'lab' && req.fluxKeeps?.length ? { fluxKeeps: req.fluxKeeps } : {}),
  });
  const started = Date.now();
  /**
   * What is LEFT of the wall clock, with a floor.
   *
   * The preset promises the user a total wait, so the model gets the remainder after the step search
   * rather than a fixed share of the whole. A fixed share is worse in both directions: the step
   * planner takes the clock as a ceiling it rarely approaches, so on a craft where it finishes in
   * three seconds a 40% reservation is budget nobody spends — measured at Thorough that was 24 of 60
   * seconds simply dropped, on exactly the craft that needed them.
   *
   * The floor matters too: a search that ate the whole budget would otherwise leave the model zero
   * sweeps and a value of 0, which renders as "≥ 0" — technically true, useless to read.
   */
  const clockLeft = (): number | undefined =>
    (eff ? Math.max(2_000, eff.maxMillis - (Date.now() - started)) : undefined);

  if (req.kind === 'item') {
    // Establish the bar's origin here rather than relying on the planner's first report: when the item
    // already IS the target the step planner returns immediately and reports nothing, so the first
    // thing the bar would otherwise show is the MDP's share — a jump to 20% before anything ran.
    onProgress?.({ phase: 'plan', fraction: 0 });
    // ONE budget across both halves, not one each — the effort preset promises a wall clock for the
    // compute, and handing `maxMillis` to each planner independently would quietly double it.
    //
    // The MDP gets priority because it is the better model: it adapts and recovers in place, where the
    // step planner prices one fixed sequence against a free-restart assumption a held item cannot
    // satisfy. So the step planner is capped at a minority share and the MDP inherits everything left,
    // including whatever the step planner didn't spend (measured: it wants ~3.2s).
    const planShare = eff ? Math.max(1_000, Math.round(eff.maxMillis * ITEM_PLAN_SHARE)) : undefined;
    const planOnProgress = onProgress
      ? { onProgress: (done: number, total: number): void => onProgress({ phase: 'plan', fraction: within(ITEM_PLAN, done, total) }) }
      : {};
    const planOpts = spared(withClock(withPolicy(planOnProgress)));
    const plan = eff?.stepRoutes === false ? NO_ROUTES : frontierOrReason(() => optimizeItem(eng, runed(req.item), req.targets,
      planShare === undefined ? planOpts : { ...planOpts, maxMillis: planShare }));
    // The honest expected cost + optimal-policy graph.
    const mdpSpan: Span = req.playOut ? [ITEM_MDP[0], ITEM_MDP[0] + (ITEM_MDP[1] - ITEM_MDP[0]) * MODEL_BEFORE_PLAYOUT] : ITEM_MDP;
    const mdpReport = onProgress
      ? { onProgress: (p: MarkovProgress): void => onProgress({ phase: p.phase, fraction: within(mdpSpan, toFraction(p) * 1000, 1000) }) }
      : {};
    const playOut = req.playOut ? { replay: {
      runs: REPLAY_RUNS, seed: 1, watch: [], maxMillis: PLAYOUT_MILLIS,
      onProgress: (fraction: number): void => onProgress?.({ phase: 'playout', fraction: within([mdpSpan[1], ITEM_MDP[1]], fraction, 1) }),
    } } : {};
    // …and the whole solved policy, so Craft along can follow the plan move by move from the item you hold
    // without another solve (exact solves only — the solver attaches it to nothing else).
    const mdpOpts = seededBy(seedOf(req), freed(spared(withSweepLimit(withPolicy({ ...mdpReport, ...playOut, keepRoutes: true, openFrom: carryRoots })))), req.checkOnly === true, req.reprice === true);
    const remaining = clockLeft();
    const markov = markovOrReason(() => optimizeItemMarkov(eng, runed(req.item), req.targets,
      remaining === undefined ? mdpOpts : { ...mdpOpts, maxMillis: remaining }, undefined,
      onPreview ? (m) => onPreview({ kind: 'item', plan, markov: m, preview: true }) : undefined));
    if (req.playOut) onProgress?.({ phase: 'playout', fraction: 1 });
    return { kind: 'item', plan, markov };
  }

  const from = req.from;
  // A budget also asks the near-miss question: what's the closest thing this much money actually buys?
  const budget = req.budget;
  const hasBudget = budget !== undefined && Number.isFinite(budget) && budget > 0;
  const emit = (phase: SolvePhase, span: Span) =>
    (done: number, total: number): void => onProgress?.({ phase, fraction: within(span, done, total) });

  const planOpts = spared(withClock(withPolicy(onProgress
    ? { onProgress: emit('plan', hasBudget ? LAB_PLAN_THEN_SEARCH : LAB_PLAN_ALONE) }
    : {})));
  const result = eff?.stepRoutes === false ? NO_ROUTES : frontierOrReason(() => ('item' in from
    // The from-item planner has no progress reporting of its own yet; a carved craft therefore shows
    // no movement until the budget search starts.
    ? optimizeItem(eng, runed(from.item), req.targets, spared(withClock(withPolicy({}))))
    : optimize(eng, from.baseId, from.level, req.targets, runed(planOpts))));

  // The same push-forward model the Item tab uses. A white base is not an item you hold, so it gets the
  // one thing a held item cannot have: permission to scrap and start again, priced at what another base
  // costs. Without that the policy would be forced to dig a bad Transmute out with a 158.7ex Annulment
  // rather than bin 0.18ex and reroll — measured at an 83x overestimate. A CARVED item (fractured mods)
  // is a real item and gets no such permission.
  const fromWhite = !('item' in from);
  const mdpItem: ExistingItem = runed('item' in from
    ? from.item
    : { baseId: from.baseId, level: from.level, rarity: 'normal', prefixes: [], suffixes: [] });
  // Reported, not silent: this can run for seconds, and a bar that stops moving through a phase is the
  // thing that made a 24-second solve feel like ten minutes in the first place.
  // A watch list asks for the replay — an EMPTY one too: the spread of what a craft costs comes from
  // the same walk, and the Tablets tab wants it whether or not anything is watched.
  const watch = req.watch ?? (req.playOut ? [] : undefined);
  const replayPhase: SolvePhase = req.watch ? 'replay' : 'playout';
  const [modelFrom, modelTo] = hasBudget ? LAB_MDP_THEN_SEARCH : LAB_MDP_ALONE;
  const modelShare = req.watch ? MODEL_BEFORE_REPLAY : MODEL_BEFORE_PLAYOUT;
  const mdpSpan: Span = watch ? [modelFrom, modelFrom + (modelTo - modelFrom) * modelShare] : [modelFrom, modelTo];
  const replayProgress = emit(replayPhase, [mdpSpan[1], modelTo]);
  // A craft whose bones are optional is two solves (markovBoneFree.ts): without bones first, over the
  // first part of the model's span, then with them over the rest. The end keeps the last label.
  const split = mdpSpan[0] + (mdpSpan[1] - mdpSpan[0]) * BONE_FREE_SHARE;
  let freeRan = false;
  let lastPhase: SolvePhase = 'solve';
  const report = (phase: SolvePhase, span: Span, pr: MarkovProgress): void => {
    lastPhase = phase;
    onProgress?.({ phase, fraction: within(span, toFraction(pr) * 1000, 1000) });
  };
  const mdpClock = clockLeft();
  // A plan sent from elsewhere starts the solve; it replaces the solve without bones as the seed (that one
  // exists only to make a seed). Tried first whatever the solver; when it does not settle, the solve runs
  // as it would have without it.
  const seed = seedOf(req);
  const markov = markovOrReason(() => optimizeItemMarkov(eng, mdpItem, req.targets, seededBy(seed, freed(spared(withSweepLimit(withPolicy({
    ...(watch ? { replay: {
      runs: REPLAY_RUNS, seed: 1, watch, maxMillis: req.watch ? REPLAY_MILLIS : PLAYOUT_MILLIS,
      ...(req.replayFrom ? { from: buildItemState(eng.data, runed(req.replayFrom)) } : {}),
      ...(req.sell?.some((p) => p > 0) ? { sell: req.sell } : {}),
      onProgress: (fraction: number): void => replayProgress(fraction, 1),
    } } : {}),
    // …and the whole solved policy: the Lab draws the route from any item a player might buy instead of
    // a white base without solving again, and Craft along follows the plan move by move — which a carved
    // item's craft needs as much as a white base's. Only a white base (or a rebuyable item) can restart.
    ...(fromWhite || req.rebuyable ? { restartCost: startOverCost(req, eng.prices.currency) } : {}),
    keepRoutes: true,
    openFrom: carryRoots,
    ...(req.fillOnFinish ? { fillOnFinish: true } : {}),
    ...(req.smallLattice ? { heuristicSeed: true, exactEvaluation: true } : {}),
    ...(mdpClock === undefined ? {} : { maxMillis: mdpClock }),
    ...(onProgress
      ? { onProgress: (pr: MarkovProgress): void => report(pr.phase, freeRan ? [split, mdpSpan[1]] : mdpSpan, pr) }
      : {}),
  })))), req.checkOnly === true, req.reprice === true), seed || req.checkOnly === true ? undefined : {
    // The solve without bones gets a clock of its own, the same as the one with them: its plan seeds
    // that solve, or answers as a ceiling if it runs out.
    ...(mdpClock === undefined ? {} : { maxMillis: mdpClock }),
    ...(onProgress
      ? { onProgress: (pr: MarkovProgress): void => { freeRan = true; report('withoutBones', [mdpSpan[0], split], pr); } }
      : {}),
  // A budget's near-miss search runs after the model, so a preview here has no alternatives yet.
  }, onPreview && req.checkOnly !== true ? (m) => onPreview({ kind: 'lab', result, alts: null, markov: m, preview: true }) : undefined));

  if (!hasBudget) {
    // The MODEL finishes the bar now, not planning — planning is the first ~30% of it. Reporting
    // `plan: 1` here would jump the label backwards after the model had already reported done, and
    // `solve` after a replay would do the same.
    onProgress?.({ phase: watch ? replayPhase : lastPhase, fraction: 1 });
    return { kind: 'lab', result, alts: null, markov };
  }

  // The slow half of a lab compute when a budget is set — every node it visits is a full Pareto run.
  const want = req.want ?? req.targets;
  const altOpts = spared(withNodeLimit(withPolicy(onProgress ? { onProgress: emit('alternatives', LAB_SEARCH) } : {})));
  // The near-miss search runs the SAME planner per relaxed target, so it throws on the same shapes.
  // There is nowhere to carry a message here — `alts: null` already means "that question went
  // unanswered" — and it needs none: whatever the planner objected to, `result.reason` above is
  // already saying it in the panel directly beside this one.
  const alts = ((): EngineAlternatives | null => {
    try {
      return 'item' in from
        ? alternativesForItem(eng, runed(from.item), want, budget, altOpts)
        // A from-white route buys a fresh base for every attempt, failed ones included.
        : alternatives(eng, from.baseId, from.level, want, budget, runed(
          startOverCost(req, eng.prices.currency) > 0 ? { ...altOpts, attemptCost: startOverCost(req, eng.prices.currency) } : altOpts));
    } catch { return null; }
  })();
  // The search can stop just short of its node cap (196 of 200 is typical), which would leave the bar
  // sitting at 98% while the work is finished. Say so explicitly, as the MDP path does.
  onProgress?.({ phase: 'alternatives', fraction: 1 });
  return { kind: 'lab', result, alts, markov };
}

/**
 * A held item, priced as the cheaper of working on it as it is and the plan from a new white base read from the
 * held item's own state (`SolveRequest.orFresh`).
 *
 * A held item's solve has no "start over": it lands back on the item itself, which a held item cannot be bought
 * again as. So when the item goes wrong, the plan has to dig it out, however dear, and on 2026-11-20 a Magic ring
 * holding one of three wanted resistances was priced at 109 div while the same craft from a new base cost 53.
 * The from-white solve's table holds the held item's state too (the same targets, so the same keys), with
 * "start over on a new base" a move from every state: its value there is what the held item costs when the
 * player may set it aside, which is never more than starting fresh. Where it is cheaper, the plan is that table
 * walked from the held item (`heldInFresh`, which also says what a locked modifier changes). Where the held item is not
 * a state of that table (a level the white base never reaches), or the white solve did not finish exactly, the held
 * answer stands.
 */
function withFreshFallback(
  eng: Engine, req: Extract<SolveRequest, { kind: 'lab' }>, item: ExistingItem,
  onProgress: ((p: SolveProgress) => void) | undefined, onPreview: ((r: SolveResult) => void) | undefined,
  pieceRunner: PieceRunnerFactory | undefined,
): SolveResult {
  const { orFresh: _o, ...plain } = req;
  const half = (lo: number) => (onProgress ? (p: SolveProgress): void => onProgress({ ...p, fraction: lo + p.fraction / 2 }) : undefined);
  const held = runSolve(eng, plain, half(0), onPreview, pieceRunner);
  const start = held.markov.nodes.find((n) => n.isStart);
  if (!held.markov.feasible || !start || start.isGoal) { onProgress?.({ phase: 'solve', fraction: 1 }); return held; }
  const { seed: _s, ...unseeded } = plain;
  // Played out from the held item (`replayFrom`): where the plan sets it aside, that is where a craft begins.
  // An item that plan has no state for is never played there, so its crafts begin on the white base.
  const noState = setAsideAtOnce(eng, item, req, held.markov.routes);
  // An Essence copy of a wanted resistance on the item has no place in a new base's plan that finishes with a Flux unless
  // that plan is told to keep one: its state there read as another item's (a crafted Cold Resistance as the Life still
  // missing: "0 ex, your item already has every mod", 2026-12-30).
  const keeps = heldFluxCopies(eng.data, item.baseId, [...item.prefixes, ...item.suffixes].map((m) => m.modId), req.targets);
  const fresh = runSolve(eng, { ...unseeded, ...(keeps.length ? { fluxKeeps: keeps } : {}), from: { baseId: item.baseId, level: item.level }, ...(plain.playOut && !noState ? { replayFrom: item } : {}) },
    half(0.5), undefined, pieceRunner);
  onProgress?.({ phase: 'solve', fraction: 1 });
  if (!fresh.markov.feasible || fresh.markov.bound !== 'exact' || !fresh.markov.routes) return held;
  const spelt = heldKeyIn(eng, req, item, fresh.markov.routes, held.markov.routes, start.key);
  const at = noState ? spelt : playedFrom(eng, item, req.targets, fresh.markov.routes, spelt);
  const setAside = noState || (at === undefined && locksWanted(eng, item, req.targets));
  const routed = heldInFresh(eng, fresh.markov, item, req.targets, start.key, held.markov.routes, setAside, at);
  // Cheaper by more than rounding: an equal price keeps the held plan, which never asks for a new base.
  if (!routed || !(routed.expectedCost < held.markov.expectedCost * (1 - 1e-9))) return held;
  const played = fresh.markov.replay;
  // Set aside only once the plan was known: its crafts were played on from the item, so they are no crafts of this plan.
  const replay = !setAside ? played : noState && played ? replaySetAside(played, fresh.markov.restartCost ?? 0) : undefined;
  return {
    ...held,
    markov: {
      ...routed, routes: fresh.markov.routes, freshFallback: true,
      ...(setAside ? { setAside: true } : {}),
      ...(replay ? { replay } : {}),
      ...(fresh.markov.offTierUntracked ? { offTierUntracked: true } : {}),
      ...(fresh.markov.junkLockRestarts ? { junkLockRestarts: true } : {}),
      ...(fresh.markov.whittledAfterFracture ? { whittledAfterFracture: true } : {}),
      ...(fresh.markov.flux ? { flux: fresh.markov.flux } : {}),
      ...(fresh.markov.fluxSpare ? { fluxSpare: fresh.markov.fluxSpare } : {}),
    },
  };
}
