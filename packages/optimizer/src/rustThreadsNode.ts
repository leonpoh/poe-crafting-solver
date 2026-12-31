// The threaded Rust solve's helpers in node (worker_threads), for scripts and tests: `startRustThreadsNode(n)` before
// the first solve. The browser has its own (src/lib/rustThreadsWeb.ts).

import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { startRustThreads } from './rustThreads.ts';

/** A helper's entry, by path: a bundler rewrites `new URL(…, import.meta.url)` into a URL node cannot load. */
const HELPER_ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'rustHelperNode.worker.ts');

/** Helpers by default: one per core but this one, at most 3. */
export const defaultRustHelpers = (): number => Math.max(0, Math.min(availableParallelism() - 1, 3));

/** Starts `n` helper threads (default `defaultRustHelpers()`); false where the threaded solve cannot run. */
export async function startRustThreadsNode(n = defaultRustHelpers()): Promise<boolean> {
  return startRustThreads(n, () => {
    const w = new Worker(HELPER_ENTRY);
    w.unref();
    return { post: (start) => { w.postMessage(start); }, terminate: () => { void w.terminate(); } };
  });
}
