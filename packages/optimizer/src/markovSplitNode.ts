// The split solve's pieces side by side in node (worker_threads), for scripts and tests: pass
// `pieceRunner: nodePieceRunner()` in the options. The browser has its own lanes (src/lib/splitLanes.ts).

import { availableParallelism, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { LaneEndpoint, LaneMessage } from './markovSplitLanes.ts';
import { lanesRunner } from './markovSplitLanes.ts';
import type { PieceRunnerFactory } from './markovSplit.ts';

/** About what one piece of a big craft holds at its peak: a held Quarterstaff's took up to ~3 GB (2026-11-19). */
const BYTES_PER_LANE = 3 * 1024 ** 3;
/** A lane's entry, by path: a bundler rewrites `new URL(…, import.meta.url)` into a URL node cannot load. */
const LANE_ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'markovSplitNode.worker.ts');

export interface NodeLanes {
  /** How many workers (default: one per core but one, as memory allows at ~3 GB each, at most 4). */
  readonly lanes?: number;
  /** How long the workers may take to come up before the split goes on without them (default 60 s). */
  readonly readyMillis?: number;
}

/** Lanes by default: a core is left for the solving thread, and each lane is given ~3 GB. */
export function defaultNodeLanes(): number {
  return Math.max(1, Math.min(availableParallelism() - 1, Math.floor(totalmem() / BYTES_PER_LANE), 4));
}

/**
 * A runner factory that solves each split's pieces on fresh worker threads, ended when the split is. With
 * fewer than two lanes it gives none, and the pieces are solved one after another as before.
 */
export function nodePieceRunner(o: NodeLanes = {}): PieceRunnerFactory {
  return (craft, opts) => {
    const n = o.lanes ?? defaultNodeLanes();
    if (n < 2) return undefined;
    const workers: Worker[] = [];
    const lanes: LaneEndpoint[] = [];
    for (let i = 0; i < n; i++) {
      // The worker reads its own copy of the patch data, once, from `workerData`.
      const w = new Worker(LANE_ENTRY, { workerData: { data: craft.data } });
      workers.push(w);
      // A worker that dies is let go; the piece it held is then solved in the solving thread.
      w.on('error', () => undefined);
      let dead = false;
      lanes.push({
        post: (msg: LaneMessage) => { w.postMessage(msg); },
        terminate: () => { dead = true; void w.terminate(); },
        get dead() { return dead; },
      });
    }
    return lanesRunner(lanes, craft, opts, o.readyMillis ?? 60_000, () => { for (const w of workers) void w.terminate(); });
  };
}
