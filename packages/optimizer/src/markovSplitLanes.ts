// The split solve's locked pieces side by side (markovSplit.ts): a `PieceRunner` over worker lanes.
//
// The solve is synchronous from end to end (markovFromItem → markovGate → markovSplit), and stays so: the
// thread that runs it hands a pass's pieces to lanes (other workers, each holding the craft's data) and
// BLOCKS on `Atomics.wait` until they answer. A blocked thread receives no messages, so a lane answers through
// shared memory instead: it writes its outcome's length to a shared control array and rings; the waiting
// thread allocates a shared buffer of that size and posts it (posting needs no event loop); the lane, whose
// own loop is free, copies the outcome in and rings again. That needs `SharedArrayBuffer`: always there in
// node, in a browser only on a cross-origin-isolated page.
//
// The lane's side is `pieceHost`, the same in node (markovSplitNode.ts) and in a browser's nested worker
// (src/lib/splitPiece.worker.ts). Each lane rebuilds the solve from the same craft and options
// (`fractureAxisSolver`) and solves a piece with `solvePiece`, as the solving thread would itself.

import { kernel, chooseKernel, type KernelName } from './linearKernel.ts';
import type { PatchData } from '../../engine/src/types.ts';
import type { MarkovOptions, MarkovResult } from './markovFromItem.ts';
import { fractureAxisSolver } from './markovFromItem.ts';
import type { PieceOutcome, PieceRunner, PieceSpec, SplitCraft } from './markovSplit.ts';
import { Built, REUSE_BYTE_BUDGET, solvePiece, writtenPiece } from './markovSplit.ts';
import { collectSoon } from './collectNow.ts';
import { dropKernel } from './rustKernel.ts';

/** A lane's state in the control array (two slots per lane after the bell: state, then length). */
const NONE = 0;
/** Idle, holding the split's craft. */
const READY = 1;
/** Solving a piece. */
const BUSY = 2;
/** Solved: the outcome's length is written, waiting for a buffer. */
const SIZED = 3;
/** A buffer was posted to it. */
const COPYING = 4;
/** The outcome is in the buffer. */
const FILLED = 5;
/** It cannot solve this craft (its data is another patch's). */
const REFUSED = 6;

const BELL = 0;
const stateAt = (lane: number): number => 1 + 2 * lane;
const lengthAt = (lane: number): number => 2 + 2 * lane;

/** The split's craft for a lane, without the patch data (each lane holds its own) and without functions. */
export interface LaneCraft {
  readonly patch: string;
  readonly prices: SplitCraft['prices'];
  readonly start: SplitCraft['start'];
  readonly targets: SplitCraft['targets'];
  readonly whittle: boolean;
}

/** What the solving thread posts to a lane. */
export type LaneMessage =
  | { readonly type: 'context'; readonly control: SharedArrayBuffer; readonly lane: number; readonly craft: LaneCraft; readonly opts: MarkovOptions;
    /** Bytes of moves this lane keeps built between passes (absent: `REUSE_BYTE_BUDGET`). */
    readonly keepBytes?: number;
    /** The solving thread's linear solves (linearKernel.ts), so a lane runs what its thread runs (absent: the default). */
    readonly kernel?: KernelName }
  | { readonly type: 'piece'; readonly spec: PieceSpec }
  /** The outcome of its last solve of this piece, with the plan it left out (`PieceSpec.planLater`). */
  | { readonly type: 'written'; readonly spec: PieceSpec }
  | { readonly type: 'buffer'; readonly buffer: SharedArrayBuffer }
  /** No piece is coming: let go of what the last context kept (`PieceRunner.rest`). A new context starts again. */
  | { readonly type: 'rest' };

/** One lane as the solving thread sees it. `dead` once terminated: a pool never hands it out again. */
export interface LaneEndpoint {
  post(msg: LaneMessage): void;
  terminate(): void;
  readonly dead: boolean;
}

/** Whether this thread can wait on lanes at all. */
export const canWaitOnLanes = (): boolean => typeof SharedArrayBuffer === 'function' && typeof Atomics === 'object';

/**
 * The options a lane solves with: the split's, with everything a message cannot carry left out (callbacks;
 * the warm start's `canon`). None of what is left out changes a value.
 */
export function laneOptions(o: MarkovOptions): MarkovOptions {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (typeof v !== 'function' && k !== 'envelope' && k !== 'replay') out[k] = v;
  if (o.warmFrom) {
    const { policy, values } = o.warmFrom;
    out.warmFrom = values ? { policy, values: { keys: values.keys, V: values.V } } : { policy };
  }
  return out;
}

// ── Outcomes as text ─────────────────────────────────────────────────────────
// JSON, with what it cannot spell tagged: Maps and Sets (a 'big' outcome carries a whole result), typed
// arrays, and the numbers it would turn into null or 0 (±Infinity, NaN, -0). Every finite double is read
// back exactly.

const TYPED = { Float64Array, Float32Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Int8Array, Uint8Array, Uint8ClampedArray } as const;
type TypedName = keyof typeof TYPED;

function tag(this: unknown, _key: string, v: unknown): unknown {
  if (typeof v === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? v : { $num: Object.is(v, -0) ? '-0' : String(v) };
  if (v instanceof Map) return { $map: [...v] };
  if (v instanceof Set) return { $set: [...v] };
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) {
    const name = v.constructor.name;
    if (name in TYPED) return { $ta: name, v: Array.from(v as unknown as ArrayLike<number>) };
  }
  return v;
}

function untag(_key: string, v: unknown): unknown {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return v;
  const t = v as Partial<Record<'$map' | '$set' | '$ta' | '$num' | 'v', unknown>>;
  if ('$num' in t && typeof t.$num === 'string') return t.$num === '-0' ? -0 : Number(t.$num);
  if (Array.isArray(t.$map)) return new Map(t.$map as [unknown, unknown][]);
  if (Array.isArray(t.$set)) return new Set(t.$set);
  if (typeof t.$ta === 'string' && t.$ta in TYPED && Array.isArray(t.v)) return TYPED[t.$ta as TypedName].from(t.v as number[]);
  return v;
}

/** An outcome as text, read back by `decodeOutcome` to the same values bit for bit. */
export const encodeOutcome = (o: LaneOutcome): string => JSON.stringify(o, tag);
export const decodeOutcome = (s: string): LaneOutcome => JSON.parse(s, untag) as LaneOutcome;

/** What a lane answers: an outcome, or the error its solve threw (the piece is then solved in the solving thread). */
export type LaneOutcome = PieceOutcome | { readonly kind: 'error'; readonly message: string };

// ── The lane's side ──────────────────────────────────────────────────────────

/**
 * The message handler of a lane. `dataOf` is the lane's own patch data (undefined while it loads): a context
 * for another patch is refused, and the solving thread drops the lane.
 */
export function pieceHost(dataOf: () => PatchData | undefined): (msg: LaneMessage) => void {
  let control: Int32Array | undefined;
  let lane = 0;
  let solve: ((o: MarkovOptions) => MarkovResult) | undefined;
  let opts: MarkovOptions = {};
  let pending: Uint8Array | undefined;
  /** The pieces this lane solved, kept built for the next pass (markovSplit.ts `Built`): one split's, per context. */
  let built: Built | undefined;
  const set = (state: number, length?: number): void => {
    if (!control) return;
    if (length !== undefined) Atomics.store(control, lengthAt(lane), length);
    Atomics.store(control, stateAt(lane), state);
    Atomics.add(control, BELL, 1);
    Atomics.notify(control, BELL);
  };
  return (msg) => {
    if (msg.type === 'context') {
      control = new Int32Array(msg.control);
      lane = msg.lane;
      const data = dataOf();
      if (!data || data.patch !== msg.craft.patch) { solve = undefined; set(REFUSED); return; }
      const { prices, start, targets, whittle } = msg.craft;
      solve = fractureAxisSolver({ data, prices, start, targets, whittle });
      opts = msg.opts;
      if (msg.kernel !== undefined) chooseKernel(msg.kernel);
      built?.clear();
      built = new Built(msg.keepBytes ?? REUSE_BYTE_BUDGET);
      set(READY);
    } else if (msg.type === 'piece' || msg.type === 'written') {
      let out: LaneOutcome;
      try {
        if (!solve) throw new Error('a piece before its craft');
        const o = msg.type === 'piece' ? solvePiece(solve, opts, msg.spec, built) : built && writtenPiece(msg.spec, built);
        if (!o) throw new Error(`no plan of piece ${msg.spec.code} is waiting here`);
        out = o;
      } catch (e) {
        out = { kind: 'error', message: e instanceof Error ? e.message : String(e) };
      }
      pending = new TextEncoder().encode(encodeOutcome(out));
      set(SIZED, pending.length);
    } else if (msg.type === 'rest') {
      built?.clear();
      built = undefined;
      solve = undefined;
      opts = {};
      dropKernel();
      collectSoon(); // (an idle worker never collects on its own)
    } else {
      new Uint8Array(msg.buffer).set(pending ?? new Uint8Array(0));
      pending = undefined;
      set(FILLED);
    }
  };
}

// ── The solving thread's side ────────────────────────────────────────────────

/** What each of `lanes` lanes may keep built between passes: an even share of the split's budget (`Built`). */
export function laneKeepBytes(budget: number, lanes: number): number {
  return lanes > 0 ? Math.floor(budget / lanes) : budget;
}

/**
 * A runner over `lanes` for one split, or undefined when fewer than two lanes come up within `readyMillis`
 * (then the pieces are solved one after another, in this thread). `close` runs when the split ends.
 */
export function lanesRunner(
  all: readonly LaneEndpoint[], craft: SplitCraft, opts: MarkovOptions, readyMillis: number, close: () => void,
): PieceRunner | undefined {
  if (!canWaitOnLanes()) { close(); return undefined; }
  const lanes = all.filter((l) => !l.dead);
  const control = new Int32Array(new SharedArrayBuffer(4 * (1 + 2 * lanes.length)));
  const laneCraft: LaneCraft = { patch: craft.data.patch, prices: craft.prices, start: craft.start, targets: craft.targets, whittle: craft.whittle };
  const laneOpts = laneOptions(opts);
  try {
    // The lanes share the split's one budget of kept builds: each keeping the whole of it, a held amulet's step 2 with
    // the Fracturing Orb kept ~1 GB in each of three lanes beside the solving thread's own, and the page ran out of
    // memory at ~8 GB (2026-12-19). A piece past its lane's share is built again each pass: the same answer.
    const keepBytes = laneKeepBytes(opts.splitReuseBytes ?? REUSE_BYTE_BUDGET, lanes.length);
    lanes.forEach((l, i) => { l.post({ type: 'context', control: control.buffer, lane: i, craft: laneCraft, opts: laneOpts, keepBytes, kernel: kernel().name }); });
  } catch {
    close();
    return undefined;
  }
  const until = Date.now() + readyMillis;
  for (;;) {
    const rung = Atomics.load(control, BELL);
    if (lanes.every((_, i) => Atomics.load(control, stateAt(i)) !== NONE)) break;
    const left = until - Date.now();
    if (left <= 0) break;
    Atomics.wait(control, BELL, rung, left);
  }
  // A lane that never came up, or refused the craft, is let go.
  const live: number[] = [];
  lanes.forEach((l, i) => { if (Atomics.load(control, stateAt(i)) === READY) live.push(i); else l.terminate(); });
  if (live.length < 2) { close(); return undefined; }
  /** The lane each piece (by fracture code) was last solved on: it may hold it built (`Built`), so it gets it again. */
  const laneOf = new Map<number, number>();

  /** Has the lanes solve `specs`, or (`written`) write the plans they left out of those they solved last. */
  const ask = (type: 'piece' | 'written', specs: readonly PieceSpec[], onDone?: (done: number) => void): readonly (PieceOutcome | undefined)[] => {
    const out: (PieceOutcome | undefined)[] = new Array<PieceOutcome | undefined>(specs.length).fill(undefined);
    const finished = new Uint8Array(specs.length);
    /** The lane → the piece it is solving. */
    const working = new Map<number, number>();
    /** The lane → the buffer posted to it for its outcome. */
    const buffers = new Map<number, SharedArrayBuffer>();
    /** Handed to a lane already. */
    const handed = new Uint8Array(specs.length);
    let done = 0;
    /** The first piece (in order) that failed: nothing after it is read. */
    let failedAt = specs.length;
    /**
     * The piece a free lane takes: the first left that it solved last pass, else the first left whose own lane is
     * not free to take it, else none (that lane takes it in a moment). Which lane solves a piece never changes
     * its outcome, only whether it is built again.
     */
    const pick = (i: number): number => {
      let other = -1;
      for (let j = 0; j < failedAt; j++) {
        if (handed[j] === 1) continue;
        const own = laneOf.get(specs[j]!.code);
        if (own === i) return j;
        if (type === 'written') continue; // only the lane that solved it holds its plan
        const ownFree = own !== undefined && live.includes(own) && !working.has(own) && Atomics.load(control, stateAt(own)) === READY;
        if (other < 0 && !ownFree) other = j;
      }
      return other;
    };
    const hand = (): void => {
      // Again while one was handed: a lane passed over for a piece whose own lane was free may take it now.
      for (let gave = true; gave;) {
        gave = false;
        for (const i of live) {
          if (working.has(i) || Atomics.load(control, stateAt(i)) !== READY) continue;
          const j = pick(i);
          if (j < 0) continue;
          Atomics.store(control, stateAt(i), BUSY);
          working.set(i, j);
          handed[j] = 1;
          laneOf.set(specs[j]!.code, i);
          lanes[i]!.post({ type, spec: specs[j]! });
          gave = true;
        }
      }
    };
    const settled = (): boolean => {
      for (let j = 0; j < failedAt; j++) if (finished[j] === 0) return false;
      return true;
    };
    hand();
    while (working.size > 0 && !settled()) {
      const rung = Atomics.load(control, BELL);
      let moved = false;
      for (const [i, j] of working) {
        const state = Atomics.load(control, stateAt(i));
        if (state === SIZED) {
          Atomics.store(control, stateAt(i), COPYING);
          const buffer = new SharedArrayBuffer(Math.max(1, Atomics.load(control, lengthAt(i))));
          buffers.set(i, buffer);
          lanes[i]!.post({ type: 'buffer', buffer });
          moved = true;
        } else if (state === FILLED) {
          const o = readOutcome(buffers.get(i), Atomics.load(control, lengthAt(i)));
          buffers.delete(i);
          working.delete(i);
          Atomics.store(control, stateAt(i), READY);
          finished[j] = 1;
          if (o && o.kind !== 'error') {
            out[j] = o;
            if (o.kind !== 'solved') failedAt = Math.min(failedAt, j);
          }
          onDone?.(++done);
          moved = true;
        }
      }
      hand();
      if (!moved) Atomics.wait(control, BELL, rung);
    }
    // Pieces past a failure are not read: their lanes are stopped, and not used again.
    for (const i of working.keys()) { lanes[i]!.terminate(); live.splice(live.indexOf(i), 1); }
    return out;
  };

  return {
    run: (specs, onDone) => ask('piece', specs, onDone),
    written: (specs) => ask('written', specs),
    rest() { for (const i of live) lanes[i]!.post({ type: 'rest' }); },
    close,
  };
}

function readOutcome(buffer: SharedArrayBuffer | undefined, length: number): LaneOutcome | undefined {
  if (!buffer) return undefined;
  // A decoder will not read shared memory: copy it out first.
  const bytes = new Uint8Array(buffer, 0, length).slice();
  return decodeOutcome(new TextDecoder().decode(bytes));
}
