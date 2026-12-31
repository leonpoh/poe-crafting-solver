// The split solve's locked pieces side by side in the browser (packages/optimizer/src/markovSplitLanes.ts).
//
// The solve worker stays synchronous: during a split it blocks on `Atomics.wait` while lanes — module workers
// nested in it (splitPiece.worker.ts) — solve a pass's pieces. That takes `SharedArrayBuffer`, which a browser
// gives only to a cross-origin-isolated page (COOP + COEP headers); without it no lane is started and the
// pieces are solved one after another, as before. The lanes are started, and their data loaded, BEFORE the
// solve begins: a thread blocked on a wait cannot be relied on to let a worker it creates start up.
//
// Memory decides the count as much as cores do. One piece of a held Quarterstaff's split held up to ~3 GB
// (2026-11-19), and side by side solves have killed the page with V8 OOMs before (src/simple/parallel.ts).

import type { PieceRunnerFactory } from '../../packages/optimizer/src/markovSplit.ts';
import type { LaneEndpoint } from '../../packages/optimizer/src/markovSplitLanes.ts';
import { canWaitOnLanes, lanesRunner } from '../../packages/optimizer/src/markovSplitLanes.ts';
import type { LaneHello } from './splitPiece.worker.ts';
import { onPhone, type DeviceHints } from './phone.ts';

/** What one lane is allowed, in GB: one piece's peak. */
const GB_PER_LANE = 3;
/** Kept for the page and the solve worker itself, in GB. */
const GB_RESERVED = 2;
/** The device memory assumed where the browser does not say (`deviceMemory` is Chrome's only): no lanes. */
const DEFAULT_MEMORY_GB = 4;
const MAX_LANES = 4;
/** How long the lanes may take to load their data before the solve goes on without them. */
const READY_MILLIS = 20_000;

/**
 * How many lanes to start: none unless the page is cross-origin isolated; else one per core but one (the
 * page's), as many as fit `deviceMemory` (in GB, which Chrome caps at 8) at 3 GB each after 2 GB kept back,
 * at most 4. Under two, none: one lane is no faster than the solve worker itself. None on a phone or tablet either.
 */
export function pieceLanes(nav: { hardwareConcurrency?: number; deviceMemory?: number } & DeviceHints, isolated: boolean): number {
  if (!isolated || onPhone(nav)) return 0;
  const cores = nav.hardwareConcurrency || 2;
  const memory = nav.deviceMemory ?? DEFAULT_MEMORY_GB;
  const n = Math.min(cores - 1, Math.floor((memory - GB_RESERVED) / GB_PER_LANE), MAX_LANES);
  return n >= 2 ? n : 0;
}

export interface PieceLanes {
  /** The `pieceRunner` for this solve's splits. */
  readonly factory: PieceRunnerFactory;
  /** Ends every lane; call when the solve is done. (Terminating the solve worker ends them too.) */
  readonly terminate: () => void;
}

const spawnLane = (): Worker => new Worker(new URL('./splitPiece.worker.ts', import.meta.url), { type: 'module' });

/**
 * Start `n` lanes and wait for their data. Undefined, with nothing left running, when fewer than two come up
 * or workers cannot be made here: the split then solves its pieces one after another.
 */
export async function startPieceLanes(n: number, spawn: () => Worker = spawnLane, readyMillis = READY_MILLIS): Promise<PieceLanes | undefined> {
  if (n < 2 || !canWaitOnLanes() || typeof Worker !== 'function') return undefined;
  const workers: Worker[] = [];
  try {
    for (let i = 0; i < n; i++) workers.push(spawn());
  } catch {
    for (const w of workers) w.terminate();
    return undefined;
  }
  const up = await Promise.all(workers.map((w) => new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => { resolve(false); }, readyMillis);
    w.onmessage = (e: MessageEvent<LaneHello>): void => { clearTimeout(timer); resolve(e.data.type === 'loaded'); };
    w.onerror = (): void => { clearTimeout(timer); resolve(false); };
  })));
  const live = workers.filter((w, i) => {
    if (up[i]) return true;
    w.terminate();
    return false;
  });
  if (live.length < 2) {
    for (const w of live) w.terminate();
    return undefined;
  }
  const lanes: LaneEndpoint[] = live.map((w) => {
    let dead = false;
    w.onmessage = null;
    return {
      post: (msg) => { w.postMessage(msg); },
      terminate: () => { dead = true; w.terminate(); },
      get dead() { return dead; },
    };
  });
  return {
    // The lanes outlive one split (a craft can be split twice: `whittleAfterFracture`), so a split's end leaves them.
    factory: (craft, opts) => lanesRunner(lanes, craft, opts, readyMillis, () => undefined),
    terminate: () => { for (const l of lanes) l.terminate(); },
  };
}
