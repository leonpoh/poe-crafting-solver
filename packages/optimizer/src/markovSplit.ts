// The Fracturing Orb on a craft too big to solve in one piece: the solve SPLIT at the fracture.
//
// An item takes one fracture and keeps it: no move changes which mod is locked (markovActions.ts), and the orb
// cannot be used on a fractured item. So the lattice falls apart by its `frac` code: the states with nothing
// locked, and one piece per thing the orb can lock (a junk prefix, a junk suffix, the flagged junk, each
// target position). A piece is left only by starting over, which lands on an unlocked state.
//
// That makes the whole solve, done in pieces, the same answer:
//   1. Solve the unlocked part with the locked states closed off (the orb leads nowhere yet). Its values are
//      what starting over costs from every unlocked state, and its unopened states are every lock the orb
//      can make from where the craft goes.
//   2. Solve each locked piece alone, starting over priced by (1).
//   3. Solve the unlocked part again, the orb landing on (2)'s values.
//   4. Starting over is now cheaper wherever (3) beat (1): price it again and repeat 2–3 until it settles
//      (secant steps on that one price). Without a start-over, or where no piece's plan starts over, it is
//      settled at once.
//   5. Solve the unlocked part with the locked states the plan actually walks through, so the result carries
//      the whole plan, step by step, after the fracture too. The plan is followed from the craft's start, and from
//      every other item it is read from (`openFrom`: where the step before really leaves the item).
// Each solve holds one piece's moves at a time: on a held Quarterstaff the moves of 221,110 of 388,179
// states did not fit the move budget in one piece and were rebuilt on every read, which never finished
// (2026-11-19).
//
// The pieces of one pass do not read one another, so a runner may solve them side by side (`pieceRunner`,
// markovSplitLanes.ts): each is described by a plain `PieceSpec` and answers a plain `PieceOutcome`.

import type { ItemState, PatchData } from '../../engine/src/types.ts';
import type { Prices } from './cost.ts';
import type { TierTarget } from './optimize.ts';
import type { McAction } from './markovActions.ts';
import type { MarkovOptions, MarkovResult, ResolveBuilt } from './markovFromItem.ts';
import type { RouteTable } from './markovRoute.ts';
import type { Envelope } from './markovEnvelope.ts';
import type { StateKey } from './markovState.ts';
import type { PlanNext } from './markovStateTables.ts';
import { collectNow } from './collectNow.ts';
import { PriorBuilds, type PriorMoves } from './markovPriorMoves.ts';
import { reachableFrom } from './markovRoutePrune.ts';
import { withFields } from './withFields.ts';

/** The fracture code of a key (0: nothing locked). */
export const fracCodeOf = (k: StateKey): number => {
  const bar = k.indexOf('|');
  if (bar < 0) return 0;
  // A trailing '?' marks junk of unknown level held since before the fracture (`whittleAfterFracture`).
  return Number(k.endsWith('?') ? k.slice(bar + 1, -1) : k.slice(bar + 1));
};

/**
 * Bytes a split keeps built between its passes (`Built`): in the solving thread, and shared out among its lanes
 * (markovSplitLanes.ts `laneKeepBytes`). A pass prices starting over again and changes nothing else, so a piece kept
 * built is solved again without building it, which was most of each solve's time. A piece past what is left of this
 * is built again each pass, as before: the same answer. A white Shrine Sceptre's step 2 kept three of its six big
 * pieces at 600 MB (2026-12-03).
 */
export const REUSE_BYTE_BUDGET = 1_000_000_000;

/** The pieces of one split kept built between passes (`REUSE_BYTE_BUDGET`), by fracture code (0: the unlocked part). */
export class Built {
  private readonly kept = new Map<number, ResolveBuilt>();
  /** The kept builds' moves by state, by fracture code, each held here (`MoveStore.keep`): what step 5 copies (`handOver`). */
  private readonly moves = new Map<number, PriorMoves>();
  /** The last solve of each kept build whose plan is not written yet (`solve`'s `planLater`), for `written`. */
  private readonly unwritten = new Map<number, MarkovResult>();
  private bytes = 0;
  /** The most one build asked to keep, kept or not: how big this split's solves are. */
  biggest = 0;
  // A plain field, not a parameter property: a lane loads this file with types stripped (markovSplitNode.ts).
  private readonly budget: number;
  constructor(budget = REUSE_BYTE_BUDGET) { this.budget = budget; }
  /**
   * Solve piece `code` with `opts`: again from its kept build, else built (and kept, where it fits). With `planLater`
   * the answer may come with its plan still to write (`MarkovResult.unwritten`), which `written` gives until the next
   * solve of the same piece. Only from a kept build: an answer waiting to be written would keep any other one alive.
   */
  solve(code: number, solve: (opts: MarkovOptions) => MarkovResult, opts: MarkovOptions & { readonly envelope: Envelope }, planLater = false): MarkovResult {
    this.unwritten.delete(code);
    const again = this.kept.get(code);
    const r = again ? again(opts.envelope.upper, planLater) : this.build(code, solve, opts, planLater);
    if (!r.unwritten) return r;
    this.unwritten.set(code, r);
    return r;
  }
  /** Piece `code`'s last answer with its plan written, where it was left to write; undefined: none is waiting. */
  written(code: number): MarkovResult | undefined {
    const r = this.unwritten.get(code);
    this.unwritten.delete(code);
    return r?.unwritten?.write();
  }
  private build(code: number, solve: (opts: MarkovOptions) => MarkovResult, opts: MarkovOptions, planLater: boolean): MarkovResult {
    const got: { moves?: PriorMoves; fits?: true } = {};
    const r = solve({ ...opts, ...(planLater ? { planLater: true } : {}), onMoves: (m) => { m.moves.keep(); got.moves = m; }, onBuilt: (a, held) => {
      this.biggest = Math.max(this.biggest, held);
      if (this.bytes + held > this.budget) return;
      this.bytes += held;
      this.kept.set(code, a);
      got.fits = true;
    } });
    const { moves } = got;
    if (!moves) return r;
    if (got.fits) { this.moves.set(code, moves); return r; }
    // Not kept, so its moves go now: a plan still to write reads them, and is written first.
    try { return r.unwritten ? r.unwritten.write() : r; } finally { moves.moves.release(); }
  }
  /**
   * The kept builds' moves, the unlocked part's first: the same craft's, for the whole plan to copy (step 5). They are the
   * caller's to let go from here (`PriorBuilds.release`), and nothing is kept built any more.
   */
  handOver(): PriorMoves[] {
    const list = [...this.moves].sort(([a], [b]) => a - b).map(([, m]) => m);
    this.moves.clear();
    this.clear();
    return list;
  }
  clear(): void { for (const m of this.moves.values()) m.moves.release(); this.kept.clear(); this.moves.clear(); this.unwritten.clear(); this.bytes = 0; }
}

/** A runaway guard on step 4's passes: past twice this, the caller solves in one piece. */
const MAX_PASSES = 6;
/** How many times the whole plan is solved again to open the locked states its plan reaches unopened (step 5). */
const WHOLE_PASSES = 8;

/** From how big a build a split collects its garbage between its solves (`tidy`): a small craft's is not worth a pause. */
const TIDY_BYTES = 100 * 2 ** 20;

/** The craft the split solves, as `markovFromItem` was handed it: what another worker rebuilds `solve` from. */
export interface SplitCraft {
  readonly data: PatchData;
  readonly prices: Prices;
  readonly start: ItemState;
  readonly targets: readonly TierTarget[];
  /** With the Omen of Whittling's axis (the gate's call, markovGate.ts). */
  readonly whittle: boolean;
}

/** One locked piece of a pass, as plain data. */
export interface PieceSpec {
  /** Its fracture code: the piece is every state with it. */
  readonly code: number;
  /** Where the unlocked part's plan enters it (the first solve's unopened states with this code). */
  readonly seeds: readonly StateKey[];
  /**
   * Where starting over lands and what it is worth there: the only unlocked state a piece can reach. Absent
   * where the craft cannot start over; `value` absent where that item has no finite cost (a dead end).
   */
  readonly over?: { readonly key: StateKey; readonly value?: number };
  /**
   * The craft's own start and what finishing from it costs (the first solve's): every solve reads it as its
   * answer, a piece too, which never reaches it. Without it a craft that cannot start over priced every piece
   * as having no answer (a held Quarterstaff, 2026-11-19).
   */
  readonly start?: { readonly key: StateKey; readonly value: number };
  /** Return the piece's move at every state of its own (`moves`): for a route table or a play-out. */
  readonly moves?: true;
  /** Its plan may never be read (another pass may follow): the outcome may leave it out (`unwritten`). */
  readonly planLater?: true;
}

/** What solving one piece gave, as plain data (no closures, nothing of the solve's arrays). */
export type PieceOutcome =
  | {
    readonly kind: 'solved';
    /** The piece's fracture code (its spec's). */
    readonly code: number;
    /**
     * The states this outcome names: first each of its own states with a finite value, in the solve's order
     * (`values[i]` is `keys[i]`'s), then any other state its plan's moves can land on (`next`).
     */
    readonly keys: readonly StateKey[];
    /** The finite values of its own states: `values[i]` for `keys[i]`. */
    readonly values: Float64Array;
    /**
     * Where the plan's move at each opened state can land (`MarkovResult.policyNext`), as indices into `keys`:
     * row r is state `keys[from[r]]`, landing on `keys[to[e]]` for e in [start[r], start[r + 1]). Plain arrays
     * rather than a key list per state: a piece's outcome is held until the split ends.
     */
    readonly next?: { readonly from: Int32Array; readonly start: Int32Array; readonly to: Int32Array };
    /** The unlocked states its moves can land on (`fringeKeys` with code 0): the start-over item, if any. */
    readonly reached: readonly StateKey[];
    /** Its plan starts over somewhere. */
    readonly restarts: boolean;
    /** The piece's `whittleMayPay` (markovWhittleCheck.ts), where its solve read one. */
    readonly whittleMayPay?: boolean;
    /** With `keepRoutes`: the plan's move at each of its states. */
    readonly moves: readonly (readonly [StateKey, McAction])[];
    /**
     * With the spec's `planLater`: `next`, `moves` and `whittleMayPay` are left out, for `writtenPiece` (or the runner's
     * `written`) to give if this pass turns out to be the last.
     */
    readonly unwritten?: true;
    readonly expectedCost: number;
    readonly bound: MarkovResult['bound'];
    readonly seconds: number;
  }
  /** Too big, or fell back to untracked levels: the whole split is too big (`tooBigOf`). */
  | { readonly kind: 'big'; readonly result: MarkovResult; readonly seconds: number }
  /** It returned no values to read: the split gives way to the one-piece solve. */
  | { readonly kind: 'unread'; readonly seconds: number };

/**
 * Solves a pass's pieces, perhaps side by side. Entry i of `run`'s answer is `specs[i]`'s; an entry left
 * undefined is solved by the caller, in its own thread, and the entries after a failure ('big', 'unread')
 * are never read. `onDone` is told how many pieces have finished, as each does.
 */
export interface PieceRunner {
  run(specs: readonly PieceSpec[], onDone?: (done: number) => void): readonly (PieceOutcome | undefined)[];
  /**
   * The last `run`'s outcomes whole, for its specs whose plan was left out (`PieceOutcome.unwritten`): entry i is
   * `specs[i]`'s; undefined where it can no longer be written, for the caller to solve that piece itself.
   */
  written?(specs: readonly PieceSpec[]): readonly (PieceOutcome | undefined)[];
  /** No piece is left to solve: the workers let go of what they kept built, and stay for another split. */
  rest?(): void;
  /** The split is over: let its workers go. */
  close(): void;
}

/** Makes a split's runner from the craft and the options every piece is solved with; undefined: none. */
export type PieceRunnerFactory = (craft: SplitCraft, opts: MarkovOptions) => PieceRunner | undefined;

const piece = (only: (k: StateKey) => boolean, upper: (k: StateKey) => number | undefined, seeds?: readonly StateKey[]): Envelope => ({
  members: new Set(), depth: 0, follow: () => undefined, only, upper, ...(seeds ? { seeds } : {}),
});

/**
 * A piece too big, or one that fell back to untracked levels (its states spelled another way, which the other
 * pieces could not read): the whole craft is too big to weigh this way, and the one-piece solve is bigger still.
 */
const tooBigOf = (r: MarkovResult): MarkovResult => ({
  ...r, expectedCost: Infinity, feasible: false, tooBig: true, reason: 'too big to weigh the Omen of Whittling and the Fracturing Orb together',
});
const big = (r: MarkovResult): boolean => r.tooBig === true || r.offTierUntracked === true;

/** A solve's finite value at `key` (undefined: none, or not finite), read without a Map of every state's. */
const valueOf = (r: MarkovResult, key: StateKey | undefined): number | undefined => {
  const pv = r.plainValues;
  if (!pv || key === undefined) return undefined;
  const i = pv.keys.indexOf(key);
  const v = i < 0 ? undefined : pv.V[i];
  return v !== undefined && Number.isFinite(v) ? v : undefined;
};

/**
 * The unlocked part's solve (`solveUnlocked`) read as the one-piece solve with `opts`, for a craft whose every state
 * it opened: the orb locks nothing from where the craft goes. Exact, not a near answer: with nothing unopened the
 * envelope changes no state, move, value or plan (markovFromItem.ts reads it only to leave states unopened and to
 * add the fields dropped here), and the options the split adds or leaves out change none either:
 *   • `keepValues` adds `plainValues` alone, put back here as the one-piece solve has it;
 *   • `onBuilt` is told of the build and changes nothing; `pieceRunner` is read by the split alone, never by a
 *     solve; `replay` is left out of the first solve, so a caller asking for a play-out never gets here
 *     (`wholeIfUnsplit`), nor one with an `onBuilt` of its own, which the split's replaces.
 * A one-piece solve's cap on states reached is met by the same lattice at its end, so it is met in both or neither
 * (and a solve past it is `big`, never here).
 */
function asWhole(first: MarkovResult, opts: MarkovOptions): MarkovResult {
  const kept = keptValues(first.plainValues, first, opts);
  return withFields(first, kept ? { plainValues: kept } : {},
    ['plainValues', 'envelopeFringe', 'fringeKeys', 'startOverKey', 'policyNext', 'unopened']);
}

/**
 * The values a solve made with `keepValues` (`plainValues`) as a solve made with `opts` keeps them, by the one-piece
 * solve's own rule (markovFromItem.ts): every value with `keepValues`, else the bare values where a gated move's
 * second solve reads them (`whittleCeiling`, `lockCeiling`), else none.
 */
function keptValues(plainValues: MarkovResult['plainValues'], r: Pick<MarkovResult, 'whittleCeiling' | 'lockCeiling'>, opts: MarkovOptions): MarkovResult['plainValues'] {
  return !plainValues ? undefined
    : opts.keepValues ? plainValues
      : r.whittleCeiling !== undefined || r.lockCeiling !== undefined ? { keys: plainValues.keys, V: plainValues.V } : undefined;
}

/**
 * Step 1, the unlocked part alone, read down to what the split uses of it: each piece's entries, in the order
 * its solve lists them, and two values. The solve's result itself is let go before any piece is solved.
 *
 * With `whole` (the caller's options, `wholeIfUnsplit`): where that solve opened every state it holds, it is the
 * one-piece solve with `whole`, and it is handed back as that (`{ whole }`, `asWhole`).
 */
function solveUnlocked(solve: (opts: MarkovOptions) => MarkovResult, lean: MarkovOptions, lap: (what: string, r: MarkovResult) => void, built: Built,
  whole?: MarkovOptions):
  { readonly byCode: Map<number, StateKey[]>; readonly startOverKey?: StateKey; readonly startKey?: StateKey;
    /** The unlocked solve's finite value at the start-over item and at the start. */
    readonly valueAt: (k: StateKey) => number | undefined } | { readonly whole: MarkovResult } | MarkovResult | undefined {
  // The same lattice as step 3's (`pass`), every locked state unpriced: kept built for it.
  const first = built.solve(0, solve, { ...lean, keepValues: true, envelope: piece((k) => fracCodeOf(k) === 0, () => undefined) }, true);
  lap('unlocked alone', first);
  if (big(first)) return tooBigOf(first);
  if (whole && first.feasible && first.unopened === 0) return { whole: asWhole(built.written(0) ?? first, whole) };
  if (!first.feasible || !first.fringeKeys) return undefined;
  const byCode = new Map<number, StateKey[]>();
  for (const k of first.fringeKeys) {
    const c = fracCodeOf(k);
    if (c === 0) continue;
    let ks = byCode.get(c);
    if (!ks) byCode.set(c, ks = []);
    ks.push(k);
  }
  if (byCode.size === 0) return undefined;
  const startOverKey = first.startOverKey;
  // The route's root is the table's start (`routeFrom`): read there, `nodes` would work out visit rates never drawn.
  const startKey = first.unwritten?.startKey ?? (first.routes ? first.routes.keys[first.routes.restartIdx] : first.nodes.find((x) => x.isStart)?.key) as StateKey | undefined;
  const kept = new Map<StateKey, number | undefined>();
  for (const k of [startOverKey, startKey]) if (k !== undefined) kept.set(k, valueOf(first, k));
  return {
    byCode, ...(startOverKey === undefined ? {} : { startOverKey }), ...(startKey === undefined ? {} : { startKey }),
    valueAt: (k) => kept.get(k),
  };
}

/**
 * A solve's `policyNext` over `keys` (extended with the states it names that `keys` lacks), keeping only the
 * states with a move, in the solve's order.
 */
function compactNext(pn: PlanNext, keys: StateKey[]): NonNullable<Extract<PieceOutcome, { kind: 'solved' }>['next']> {
  const at = new Map<StateKey, number>();
  keys.forEach((k, i) => at.set(k, i));
  const id = (k: StateKey): number => {
    let i = at.get(k);
    if (i === undefined) { i = keys.length; keys.push(k); at.set(k, i); }
    return i;
  };
  const from: number[] = [];
  const start: number[] = [];
  const to: number[] = [];
  for (let i = 0; i + 1 < pn.start.length; i++) {
    const a = pn.start[i]!;
    const b = pn.start[i + 1]!;
    if (a === b) continue;
    from.push(id(pn.keys[i]!));
    start.push(to.length);
    for (let e = a; e < b; e++) to.push(id(pn.keys[pn.to[e]!]!));
  }
  start.push(to.length);
  return { from: Int32Array.from(from), start: Int32Array.from(start), to: Int32Array.from(to) };
}

/**
 * Solve one locked piece from its spec: the same in this thread or in another worker, given a `solve` built
 * from the same craft and `lean` the split's options (without `replay`).
 */
export function solvePiece(solve: (opts: MarkovOptions) => MarkovResult, lean: MarkovOptions, spec: PieceSpec, built?: Built): PieceOutcome {
  const t0 = Date.now();
  const { code, over } = spec;
  const start = spec.start;
  const o = { ...lean, keepValues: true, envelope: piece((k) => fracCodeOf(k) === code,
    (k) => (k === over?.key ? over.value : k === start?.key ? start.value : undefined), spec.seeds) };
  const r = built ? built.solve(code, solve, o, spec.planLater === true) : solve(o);
  return outcomeOf(r, spec, (Date.now() - t0) / 1000);
}

/** The outcome of `spec`'s piece with its plan, where `solvePiece` left it to write in `built`; undefined: it did not. */
export function writtenPiece(spec: PieceSpec, built: Built): PieceOutcome | undefined {
  const t0 = Date.now();
  const r = built.written(spec.code);
  return r && outcomeOf(r, spec, (Date.now() - t0) / 1000);
}

function outcomeOf(r: MarkovResult, spec: PieceSpec, seconds: number): PieceOutcome {
  const { code } = spec;
  if (big(r)) return { kind: 'big', result: r, seconds };
  const pv = r.plainValues;
  if (!pv) return { kind: 'unread', seconds };
  const keys: StateKey[] = [];
  const vals: number[] = [];
  pv.keys.forEach((k, i) => { const v = pv.V[i]!; if (fracCodeOf(k) === code && Number.isFinite(v)) { keys.push(k); vals.push(v); } });
  const reached = (r.fringeKeys ?? []).filter((k) => fracCodeOf(k) === 0);
  if (r.unwritten) {
    return {
      kind: 'solved', code, keys, values: Float64Array.from(vals), reached, restarts: r.unwritten.restarts, moves: [],
      unwritten: true, expectedCost: r.expectedCost, bound: r.bound, seconds,
    };
  }
  const next = r.policyNext ? compactNext(r.policyNext, keys) : undefined;
  let restarts = false;
  const moves: [StateKey, McAction][] = [];
  for (const [k, a] of r.policy) {
    if (fracCodeOf(k as StateKey) !== code) continue;
    if (a.currency === 'restart') restarts = true;
    if (spec.moves) moves.push([k as StateKey, a]);
  }
  return {
    kind: 'solved', code, keys, values: Float64Array.from(vals), ...(next ? { next } : {}),
    reached, restarts, moves,
    ...(r.whittleMayPay !== undefined ? { whittleMayPay: r.whittleMayPay } : {}),
    expectedCost: r.expectedCost, bound: r.bound, seconds,
  };
}

/**
 * The route table with the pieces' moves where the last solve left a locked state unopened, so a plan sent to
 * be checked names a move everywhere (markovSeed.ts reads `act`). Their outcomes stay unlisted: no route is
 * drawn from an item the plan never holds.
 */
function withPieceMoves(t: RouteTable, moves: ReadonlyMap<StateKey, McAction>): RouteTable {
  if (moves.size === 0) return t;
  const act = Int32Array.from(t.act);
  const goal = Uint8Array.from(t.goal);
  const actions = [...t.actions];
  const ids = new Map(actions.map((a, j) => [JSON.stringify(a), j]));
  t.keys.forEach((k, i) => {
    // An unopened state was a goal of the last solve, priced by its piece; a piece's move says it is not one.
    const m = act[i]! < 0 ? moves.get(k) : undefined;
    if (!m) return;
    goal[i] = 0;
    const id = JSON.stringify(m);
    let j = ids.get(id);
    if (j === undefined) { j = actions.length; actions.push(m); ids.set(id, j); }
    act[i] = j;
  });
  return { ...t, act, goal, actions };
}

/**
 * Solve in pieces split at the fracture. `solve` runs the lattice WITH the Fracturing Orb's axis (and
 * Whittling's, when asked) under the envelope given. Returns a `tooBig` failure when a piece is too big, and
 * undefined when the pieces could not be solved this way, for the caller to solve in one piece.
 *
 * With `craft` and `opts.pieceRunner`, each pass's locked pieces go to that runner, which may solve them side
 * by side in other workers (markovSplitLanes.ts); else they are solved here, one after another. The answer is
 * the same either way: each piece is solved from the same plain spec, and the outcomes are read in the
 * pieces' own order, whatever order they finished in.
 */
export function solveSplitAtFracture(
  solve: (opts: MarkovOptions) => MarkovResult, opts: MarkovOptions, log?: (...a: unknown[]) => void, craft?: SplitCraft,
  /**
   * The caller solves in one piece with `opts` (and `solve`) where the split cannot: where the orb locks nothing
   * from where the craft goes, the split's first solve IS that solve (`asWhole`), and is returned rather than
   * built again by the caller (a held 3-mod Boots' step 2: the same 54,020-state lattice built twice, 2026-12-06).
   * Not where a play-out or a caller's `onBuilt` is asked for: the first solve is made without them.
   */
  wholeIfUnsplit = false,
): MarkovResult | undefined {
  const { replay: _replay, pieceRunner: _runner, ...lean } = opts;
  const runner = craft && opts.pieceRunner ? opts.pieceRunner(craft, lean) : undefined;
  // (`pieceRunner` is read by the split alone, never by a solve: the one-piece solve ignores it too.)
  const whole = wholeIfUnsplit && opts.replay === undefined && opts.onBuilt === undefined ? opts : undefined;
  // Whatever way the split ends, the moves it holds go (`MoveStore.release`).
  const holds: Holds = { built: new Built(opts.splitReuseBytes), prior: new PriorBuilds([]) };
  try {
    return splitSolve(solve, opts, lean, runner, holds, log, whole);
  } finally {
    holds.built.clear();
    holds.prior.release();
    runner?.close();
  }
}

/** The builds a split holds: its passes' (`Built`) and those the whole plan's next solve copies from. */
interface Holds { readonly built: Built; prior: PriorBuilds }

function splitSolve(
  solve: (opts: MarkovOptions) => MarkovResult, opts: MarkovOptions, lean: MarkovOptions,
  runner: PieceRunner | undefined, holds: Holds, log?: (...a: unknown[]) => void, wholeOpts?: MarkovOptions,
): MarkovResult | undefined {
  const unlocked = (k: StateKey): boolean => fracCodeOf(k) === 0;
  // Each pass's pieces and its unlocked part are the same lattices, priced again: kept built between passes.
  const { built } = holds;
  /** Between two solves of a big craft: what the last one left goes back before the next asks for more (collectNow.ts). */
  const tidy = (): void => { if (built.biggest > TIDY_BYTES) collectNow(); };
  let t = Date.now();
  const lap = (what: string, r: MarkovResult): void => { log?.(what, r.expectedCost, r.bound, `${((Date.now() - t) / 1000).toFixed(1)} s`); t = Date.now(); };

  // 1. The unlocked part alone.
  const first = solveUnlocked(solve, lean, lap, built, wholeOpts);
  if (first && 'whole' in first) return first.whole;
  if (!first || !('byCode' in first)) return first;
  const { byCode } = first;
  /** The first solve's finite values, at the only two states the split reads them for. */
  const firstValues = { get: first.valueAt };
  const locked = new Map<StateKey, number>();
  /** The last pass's pieces' `next`, each over its own `keys`: read once, in step 5. */
  const nexts: { readonly keys: readonly StateKey[]; readonly next: NonNullable<Extract<PieceOutcome, { kind: 'solved' }>['next']> }[] = [];
  /** With `keepRoutes`: each locked state's move, for the route table of the answer (a plan sent to be checked). */
  const moves = new Map<StateKey, McAction>();
  /** The pieces' moves are kept for a route table or a play-out, which read a move at every state they reach. */
  const wantMoves = opts.keepRoutes === true || opts.replay !== undefined;
  /** Where starting over lands, read by the pieces (one key: the start-over item), once known. */
  let over: StateKey | undefined;
  /**
   * The last pass's skip check (`whittleMayPay`, markovWhittleCheck.ts): its pieces' and its joined solve's, OR'd;
   * undefined where one read none. Only the last pass's: it is solved at the settled start-over price, so its values
   * are the answer's, each state read once, by the solve that opened it. (Step 5's whole plan reads none of its own:
   * a locked state it opens lands on others of its piece it leaves unopened, which its check reads as 0.)
   */
  let piecesMayPay: boolean | undefined;
  /** The last pass's pieces and their outcomes, for `readPlans`. */
  let solvedPieces: readonly (readonly [PieceSpec, Extract<PieceOutcome, { kind: 'solved' }>])[] = [];
  /** The answer `r` with the last pass's skip check in place of its own. */
  const joinCheck = (r: MarkovResult): MarkovResult =>
    withFields(r, piecesMayPay === undefined ? {} : { whittleMayPay: piecesMayPay }, ['whittleMayPay']);
  /**
   * Steps 2–3 with starting over priced at `R`: the pieces, then the unlocked part on them. Returns the joined
   * solve and whether a piece's plan starts over (else its values do not depend on `R`).
   */
  const pass = (R: number | undefined): { joined: MarkovResult; restarts: boolean } | MarkovResult | undefined => {
    let restarts = false;
    const asked = new Set<StateKey>();
    const pieces: [PieceSpec, Extract<PieceOutcome, { kind: 'solved' }>][] = [];
    solvedPieces = pieces;
    locked.clear();
    tidy();
    // A piece is left only by starting over, so the one unlocked value it reads is the start-over item's: known
    // from the first solve before any piece has reached it (`startOverKey`), then from the pieces.
    const overKey = over ?? first.startOverKey;
    const overValueOf = (k: StateKey): number | undefined => (k === over && R !== undefined ? R : firstValues.get(k));
    const overValue = overKey === undefined ? undefined : overValueOf(overKey);
    const startKey = first.startKey;
    const startValue = startKey === undefined ? undefined : startKey === overKey ? overValueOf(startKey) : firstValues.get(startKey);
    const startOf = startKey !== undefined && startValue !== undefined ? { key: startKey, value: startValue } : undefined;
    // Only a craft that can start over is priced again: any other's first pass is its last.
    const repeats = opts.restartCost !== undefined;
    const specs: PieceSpec[] = [...byCode].map(([code, seeds]) => ({
      code, seeds, ...(repeats ? { planLater: true as const } : {}), ...(startOf ? { start: startOf } : {}), ...(wantMoves ? { moves: true as const } : {}),
      ...(overKey === undefined ? {} : { over: overValue === undefined ? { key: overKey } : { key: overKey, value: overValue } }),
    }));
    const report = lean.onProgress;
    const got = runner?.run(specs, report ? (done) => { report({ phase: 'solve', done, total: specs.length }); } : undefined) ?? [];
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i]!;
      // Read in the pieces' order, so the answer never depends on which finished first; a piece the runner left
      // unsolved is solved here.
      const o = got[i] ?? solvePiece(solve, lean, spec, built);
      log?.(`locked piece ${spec.code} (${spec.seeds.length} entries)`, o.kind === 'solved' ? o.expectedCost : o.kind,
        o.kind === 'solved' ? o.bound : '', `${o.seconds.toFixed(1)} s`);
      // A piece solved without its level buckets spells its states another way: the joined solve could not
      // read it, so the split gives way (the caller solves in one piece).
      if (o.kind === 'big') return tooBigOf(o.result);
      if (o.kind === 'unread') return undefined;
      // A runner answers each spec at its own index: anything else is a runner's bug, never a craft's.
      if (o.code !== spec.code) throw new Error(`the split's piece ${spec.code} was answered by piece ${o.code}`);
      for (let j = 0; j < o.values.length; j++) locked.set(o.keys[j]!, o.values[j]!);
      pieces.push([spec, o]);
      // Where starting over lands: the only way out of a piece. One left any other way read a value its spec
      // did not carry (it carries the start-over item's alone): not this solve's.
      for (const k of o.reached) {
        if (k !== spec.over?.key) return undefined;
        asked.add(k);
      }
      if (o.restarts) restarts = true;
    }
    t = Date.now();
    if (asked.size > 1) return undefined; // starting over lands on one item; anything else is not this solve's
    if (asked.size === 1) over = [...asked][0];
    // 3. The unlocked part, the orb landing on the locked values.
    const joined = built.solve(0, solve, { ...lean, keepValues: true, envelope: piece(unlocked, (k) => locked.get(k)) }, true);
    lap('unlocked with the pieces', joined);
    if (big(joined)) return tooBigOf(joined);
    if (!joined.feasible) return undefined;
    return { joined, restarts };
  };
  /**
   * The last pass's plans, read once it is known to be the last: the pieces' moves (`moves`) and where they land
   * (`nexts`), the skip check, and the joined solve's own. A pass before it never writes them (`planLater`): most of
   * what a pass did beside the solving (a white Sceptre's step 2 makes eight, 2026-12-28).
   */
  const readPlans = (joined: MarkovResult): MarkovResult => {
    const left = solvedPieces.filter(([, o]) => o.unwritten).map(([spec]) => spec);
    const sent = left.length > 0 && runner?.written ? runner.written(left) : [];
    piecesMayPay = false;
    const and = (x: boolean | undefined): void => { piecesMayPay = x === undefined || piecesMayPay === undefined ? undefined : piecesMayPay || x; };
    const whole = ({ planLater: _later, ...spec }: PieceSpec): PieceSpec => spec;
    for (const [spec, light] of solvedPieces) {
      // Solved again where its plan is gone (a lane that stopped): the same spec, so the same answer.
      const o = !light.unwritten ? light : sent[left.indexOf(spec)] ?? writtenPiece(spec, built) ?? solvePiece(solve, lean, whole(spec), built);
      if (o.kind !== 'solved') throw new Error(`the split's piece ${spec.code} was solved, then not`);
      if (o.next) nexts.push({ keys: o.keys, next: o.next });
      and(o.whittleMayPay);
      for (const [k, a] of o.moves) moves.set(k, a);
    }
    solvedPieces = [];
    const plan = joined.unwritten ? built.written(0)! : joined;
    and(plan.whittleMayPay);
    return plan;
  };
  const tol = (x: number): number => 1e-12 * Math.abs(x);

  // Each joined solve's result is let go before the next solve starts (its policy alone is a Map entry and a
  // move per unlocked state: ~300 MB on a held Quarterstaff, 2026-11-19); only the last one's is read on. It is
  // held here alone, and a pass is read in a frame of its own, so nothing else keeps an old one.
  const held: { joined?: MarkovResult } = {};
  const runPass = (R: number | undefined): { readonly restarts: boolean } | { readonly stop: MarkovResult | undefined } => {
    delete held.joined;
    const r = pass(R);
    if (!r || !('joined' in r)) return { stop: r };
    held.joined = r.joined;
    return { restarts: r.restarts };
  };
  const joinedOf = (): MarkovResult => held.joined!;

  // 2–3 with starting over priced as (1) has it.
  const at = runPass(undefined);
  if ('stop' in at) return at.stop;
  const firstRestarts = at.restarts;
  if (over !== undefined) {
    // 4. Starting over is worth V(over), which (3) has just lowered. The pieces stand as solved unless one
    //    plays it, or it is now cheaper than some piece state's value: a plan that never starts over is
    //    costed without it, and stays the best while starting over costs more than playing on.
    let R = firstValues.get(over)!;
    let g = valueOf(joinedOf(), over)!;
    const cheaper = (v: number): boolean => [...locked.values()].some((x) => x > (opts.restartCost ?? 0) + v);
    if (g < R - tol(R) && (firstRestarts || cheaper(g))) {
      // V(over) as a function of the price starting over is given, g(R), is concave and rises with slope
      // under 1, so its fixed point (the answer) is found by secant steps from above: each step's line lies
      // above g left of the points it is drawn through, so no step goes below the fixed point.
      let prevR = R;
      let prevG = g;
      R = g;
      let settled = false;
      for (let step = 0; step < MAX_PASSES * 2; step++) {
        const again = runPass(R);
        if ('stop' in again) return again.stop;
        g = valueOf(joinedOf(), over)!;
        if (Math.abs(g - R) <= tol(R) * 1e3) { settled = true; break; }
        const slope = (g - prevG) / (R - prevR);
        const next = Number.isFinite(slope) && slope < 1 ? R + (g - R) / (1 - slope) : g;
        prevR = R;
        prevG = g;
        R = Math.min(g, Math.max(next, 0));
      }
      if (!settled) return undefined; // not settled: the caller solves in one piece
    }
  }

  // Settled: the last pass is the answer, so its plans are read.
  held.joined = readPlans(joinedOf());

  // 5. The locked states the plan walks through, opened so the plan is whole.
  const walk = new Set<StateKey>();
  // Each piece's rows by state, for these walks only.
  const rows = nexts.map(({ keys, next }) => {
    const m = new Map<StateKey, number>();
    next.from.forEach((i, r) => m.set(keys[i]!, r));
    return m;
  });
  /** Open `from` and every locked state the pieces' plans lead to from there. */
  const grow = (from: readonly StateKey[]): void => {
    const stack = [...from];
    while (stack.length > 0) {
      const k = stack.pop()!;
      if (walk.has(k) || fracCodeOf(k) === 0) continue;
      walk.add(k);
      nexts.forEach(({ keys, next }, p) => {
        const r = rows[p]!.get(k);
        if (r === undefined) return;
        for (let e = next.start[r]!; e < next.start[r + 1]!; e++) { const j = keys[next.to[e]!]!; if (!walk.has(j)) stack.push(j); }
      });
    }
  };
  grow(joinedOf().envelopeFringe ?? []);
  grow(unopenedFrom(joinedOf(), opts.openFrom, walk));
  // The plan never fractures: (3) is the answer, unless a play-out or the route table was asked for.
  if (walk.size === 0 && opts.replay === undefined && !opts.keepRoutes) { nexts.length = 0; return joinCheck(joinedOf()); }
  // With the route table too, where (3) has one: the whole plan's solve would open no locked state, so it is (3)'s
  // lattice priced the same way, solved again (`joinedAsWhole`).
  const same = walk.size === 0 ? joinedAsWhole(joinedOf(), opts) : undefined;
  if (same) { nexts.length = 0; lap('whole plan (no locked state opened: the last pass)', same); return joinCheck(withMoves(same, moves)); }
  // The plan is already known, and optimal: the last pass's unlocked part and its pieces, each solved exactly. The whole
  // plan's solve is handed it with its values, to cost it rather than search again (`seedProven`). 2026-12-15, a 4-mod
  // pair of boots able to start over: its two rounds 34 s -> 19 s, the cost the same to 1e-15.
  const proven = (opts.provenWhole ?? provenWholeOn()) ? provenPlan(held.joined, moves, locked) : undefined;
  if (proven) provenWholeCount.plans++;
  delete held.joined; // let it go before the whole plan's solve, the biggest
  // The pieces are all solved: what the lanes kept built for another pass (~300 MB each) would only sit beside it.
  runner?.rest?.();
  // The whole plan's lattice is the unlocked part and the locked states its plan walks through: each state's moves
  // are copied off the passes' kept builds rather than built again (markovPriorMoves.ts), and each round's off the
  // round before. The same moves, numbered as a fresh build numbers them, so the same answer to the last bit; each
  // prior is let go once the build copying it is built (`PriorBuilds.release`).
  const copying = opts.copyBuiltMoves !== false;
  if (copying) holds.prior = new PriorBuilds(built.handOver());
  else built.clear();
  const reuseBytes = copying ? opts.splitReuseBytes ?? REUSE_BYTE_BUDGET : -1;
  // The whole solve's plan can step where (3)'s and the pieces' did not (a tie broken the other way): a locked
  // state it reaches unopened has its value but no move or outcomes of its own, and a play-out stopped there (a
  // held Quarterstaff, 2026-11-19), and a check of the plan cannot prove its cost (a held Quarterstaff's step 2:
  // 557 such states on the plan, 2026-11-30). So those are opened too and the whole plan solved again, until it
  // reaches none: the same cost, every state of the plan with its outcomes. A last few left unopened (past
  // WHOLE_PASSES) take their piece's move, which is exact, since the piece solved it.
  let whole: MarkovResult | undefined;
  for (let round = 0; ; round++) {
    // The round before's answer (a policy, a route table: ~450 MB on a held Greatsword) goes before this one's solve.
    // eslint-disable-next-line no-useless-assignment -- nothing reads it, but the variable keeps the old answer alive
    whole = undefined;
    tidy();
    let mine: PriorMoves | undefined;
    const from = holds.prior;
    whole = solve({ ...opts, envelope: piece((k) => unlocked(k) || walk.has(k), (k) => locked.get(k), [...walk]),
      ...(moves.size > 0 ? { policyBeside: moves } : {}), priorMoves: from, ...(proven ?? {}),
      onMoves: (m, held) => { if (held <= reuseBytes) { m.moves.keep(); mine = m; } } });
    from.release(); // (released by the solve once built; here too, for one that failed first)
    holds.prior = new PriorBuilds(mine ? [mine] : []);
    lap(`whole plan (${walk.size} locked states opened)`, whole);
    if (big(whole)) { nexts.length = 0; return tooBigOf(whole); }
    if (!whole.feasible) { nexts.length = 0; return undefined; }
    const missed = [...(whole.envelopeFringe ?? []).filter((k) => fracCodeOf(k) !== 0 && !walk.has(k)), ...unopenedFrom(whole, opts.openFrom, walk)];
    if (missed.length === 0 || round + 1 >= WHOLE_PASSES) break;
    grow(missed);
  }
  nexts.length = 0;
  return joinCheck(withMoves(whole, moves));
}

/**
 * The locked states the plan leads to from the items `openFrom` names, that this solve (or step 3's) left unopened. A
 * step 2 is solved from a clean item and starts where step 1 leaves its own, junk and all: a lock made from there had no
 * outcomes, so how often the plan starts over could not be told and its start overs kept too low a price (a Warmonger
 * Bow's library plan, 2026-12-30).
 */
function unopenedFrom(r: MarkovResult, openFrom: MarkovOptions['openFrom'], walk: ReadonlySet<StateKey>): StateKey[] {
  const t = openFrom && r.routes;
  if (!t) return [];
  // Neither solve holds a locked state outside `walk` but as one it left unopened.
  return Array.from(reachableFrom(t, openFrom(t)), (i) => t.keys[i]!).filter((k) => fracCodeOf(k) !== 0 && !walk.has(k));
}

/** Whether step 5 costs the split's own plan (`seedProven`) where a call does not say (`provenWhole`): `setProvenWhole`,
 *  else `PROVEN_WHOLE=0|1` (Node, for A/B), else on. */
function provenWholeOn(): boolean {
  const g = globalThis as { __poeProvenWhole?: boolean | undefined; process?: { env?: Record<string, string | undefined> } };
  if (g.__poeProvenWhole !== undefined) return g.__poeProvenWhole;
  return g.process?.env?.PROVEN_WHOLE !== '0';
}
/** On, off, or (undefined) the default again. */
export function setProvenWhole(on: boolean | undefined): void {
  (globalThis as { __poeProvenWhole?: boolean | undefined }).__poeProvenWhole = on;
}
/** How many whole-plan solves were handed the split's plan: a test reads it to see the path was taken. */
export const provenWholeCount = { plans: 0 };

/**
 * The split's plan as a seed for the whole plan's solve (`seedFrom` + `seedProven`): the joined solve's route table,
 * every locked state the pieces played given its piece's move (`moves`), and each state's value, the locked ones
 * the pieces'. Undefined where the joined solve kept no route table or values (no `keepRoutes`, or not exact).
 */
function provenPlan(joined: MarkovResult, moves: ReadonlyMap<StateKey, McAction>, locked: ReadonlyMap<StateKey, number>):
  Pick<MarkovOptions, 'seedFrom' | 'seedProven'> | undefined {
  const t = joined.routes;
  const pv = joined.plainValues;
  if (!t || !pv || moves.size === 0) return undefined;
  const withMoves = withPieceMoves(t, moves);
  // A walked state deeper than the joined solve's fringe is not in its table at all: listed here with its move, or
  // the seed would read the move its unlocked twin plays (markovSeed.ts).
  const have = new Set(withMoves.keys);
  const keys = [...withMoves.keys];
  const act = Array.from(withMoves.act);
  const actions = [...withMoves.actions];
  const ids = new Map(actions.map((a, j) => [JSON.stringify(a), j]));
  for (const [k, m] of moves) {
    if (have.has(k)) continue;
    const id = JSON.stringify(m);
    let j = ids.get(id);
    if (j === undefined) { j = actions.length; actions.push(m); ids.set(id, j); }
    keys.push(k);
    act.push(j);
  }
  const value = new Map<StateKey, number>();
  pv.keys.forEach((k, i) => value.set(k, pv.V[i]!));
  return {
    seedFrom: { keys, act: Int32Array.from(act), actions, positions: withMoves.positions },
    seedProven: (k) => locked.get(k) ?? value.get(k),
  };
}

/** The whole plan's answer with the pieces' moves where it left a locked state unopened (`withPieceMoves`). */
function withMoves(whole: MarkovResult, moves: ReadonlyMap<StateKey, McAction>): MarkovResult {
  const policy = moves.size === 0 ? whole.policy : new Map([...moves, ...whole.policy]);
  return withFields(whole, whole.routes ? { policy, routes: withPieceMoves(whole.routes, moves) } : { policy });
}

/**
 * Step 5's solve where its plan opens no locked state, read off the last pass's joined solve (`joined`, step 3):
 * undefined where it cannot be. That solve and step 5's are the same: the same lattice (the unlocked states, every
 * locked one unopened; step 5's empty seed list adds none), the same prices on the unopened states (`locked`, which
 * nothing changes between them), and the same options save three that change no move, value or plan:
 *   • `keepValues` (the joined solve's) adds `plainValues` alone: put back here as step 5's own options have it;
 *   • step 5's seed list, empty, adds `policyNext` alone: the route table's own arrays (markovFromItem.ts), so
 *     this needs the joined solve's route table (`keepRoutes`, an exact solve);
 *   • `policyBeside` is read by a play-out alone, and `replay`, `pieceRunner` and `onBuilt` are left to the whole
 *     plan's solve (a play-out or a caller's `onBuilt` is not made here; `pieceRunner` is read by the split alone).
 * A solve from a kept build is the one a fresh build gives (`Built`), so this is step 5's answer to the last bit,
 * without building the unlocked part a third time (a 3-mod Boots' step 2 able to start over: 24 s of 91, 2026-12-07).
 */
export function joinedAsWhole(joined: MarkovResult, opts: MarkovOptions): MarkovResult | undefined {
  if (opts.replay !== undefined || opts.onBuilt !== undefined || !opts.keepRoutes) return undefined;
  const routes = joined.routes;
  if (!routes || !joined.feasible || joined.bound !== 'exact') return undefined;
  const kept = keptValues(joined.plainValues, joined, opts);
  return withFields(joined, { ...(kept ? { plainValues: kept } : {}), policyNext: { keys: routes.keys, start: routes.outStart, to: routes.outTo } },
    ['plainValues']);
}
