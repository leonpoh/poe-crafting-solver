// The threaded Rust solve's helpers in the browser (packages/optimizer/src/rustThreads.ts): module workers nested in
// the solve worker (rustHelper.worker.ts), started by it before its first Rust solve. They block on `Atomics.wait`
// between passes, which takes `SharedArrayBuffer`: a browser gives it only to a cross-origin-isolated page (COOP +
// COEP headers). Without it, or on a one- or two-core device, none start and every pass runs on the solve worker.

import { rustThreadCount, startRustThreads } from '../../packages/optimizer/src/rustThreads.ts';

/** At most this many helpers: past four threads a pass gains little (its share of a solve is ~25%). */
const MAX_HELPERS = 3;
/** How long the helpers may take to start before the solve goes on without them. */
const READY_MILLIS = 10_000;

/** How many helpers to start: none unless the page is cross-origin isolated; else one per core but one, at most 3. */
export function rustHelpers(nav: { hardwareConcurrency?: number }, isolated: boolean): number {
  if (!isolated) return 0;
  return Math.max(0, Math.min((nav.hardwareConcurrency || 2) - 1, MAX_HELPERS));
}

const spawnHelper = (): Worker => new Worker(new URL('./rustHelper.worker.ts', import.meta.url), { type: 'module' });

let started: Promise<boolean> | undefined;

/** Starts the helpers once per solve worker; true when passes run on several threads. Never throws. */
export function startRustHelpers(n: number, spawn: () => Worker = spawnHelper): Promise<boolean> {
  if (rustThreadCount() > 1) return Promise.resolve(true);
  started ??= n < 1 || typeof Worker !== 'function'
    ? Promise.resolve(false)
    : startRustThreads(n, () => {
      const w = spawn();
      return { post: (start) => { w.postMessage(start); }, terminate: () => { w.terminate(); } };
    }, READY_MILLIS).catch(() => false);
  return started;
}
