// The Rust solve on several cores: the threaded build of the module (rustKernelMtWasm.ts, packages/optimizer-rs built
// with atomics and shared memory) and helper threads that instantiate it on the same memory and take a share of a
// pass (solve.rs `improve_part`). The pass's states are split into runs; each thread values its own states' moves
// with its own memo and writes only their policy entries and outcome order, so the answer is the same to the bit
// as one thread's: no sum crosses two threads.
//
// The solving thread stays synchronous: it hands out a pass by writing it to a shared control block, does its own
// share, and blocks on `Atomics.wait` until the helpers are done. That needs `SharedArrayBuffer` (a browser gives it
// only to a cross-origin-isolated page) and helpers started BEFORE the solve: a blocked thread cannot rely on a
// worker it creates starting up. Without them the module and the passes stay single-threaded, as before.
// `startRustThreads` is called by the solving worker (engine.worker.ts) or a script, with a way to start a helper
// (rustThreadsNode.ts, src/lib/rustThreadsWeb.ts); rustHelper.ts is the helper's side.

import type { KernelExports } from './rustKernel.ts';
import { bytesOf, kernelHost, kernelStarted, useKernel, wasmApi } from './rustKernel.ts';
import type { HelperStart } from './rustHelper.ts';
import { C_DONE, C_GEN, C_HAS_LOCK, C_HELPERS, C_JOB, C_KEEP_TIES, C_READY, C_SEQ, C_SOLVE, C_WIDEST, JOB_IMPROVE, JOB_STOP, helperWords } from './rustHelper.ts';

export type { HelperStart } from './rustHelper.ts';

/** A helper's stack, in bytes (Rust's own default for WebAssembly's main thread). */
const STACK_BYTES = 1 << 20;

/** A helper started by the host: send it its start, end it. */
export interface HelperPort {
  post(start: HelperStart): void;
  terminate(): void;
}

interface Pool {
  readonly k: KernelExports;
  readonly control: Int32Array;
  readonly helpers: readonly HelperPort[];
  gen: number;
}
let pool: Pool | undefined;

/** Whether this thread can block on helpers: shared memory and `Atomics`. */
export const canThread = (): boolean => typeof SharedArrayBuffer === 'function' && typeof Atomics === 'object';

/** The minimum pages the module asks of its imported memory (its import section). */
export function importedMemoryPages(bytes: Uint8Array): number {
  let at = 8;
  const leb = (): number => {
    let r = 0, shift = 0, b: number;
    do { b = bytes[at++]!; r += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80);
    return r;
  };
  while (at < bytes.length) {
    const id = bytes[at++]!;
    const size = leb();
    const end = at + size;
    if (id === 2) {
      for (let n = leb(); n > 0; n--) {
        for (let name = 0; name < 2; name++) { const len = leb(); at += len; } // module and field names
        const kind = bytes[at++]!;
        if (kind === 2) { const flags = bytes[at++]!; const min = leb(); if (flags & 1) leb(); return min; }
        if (kind === 0) leb(); else if (kind === 1) { at++; const f = bytes[at++]!; leb(); if (f & 1) leb(); } else if (kind === 3) at += 2;
      }
    }
    at = end;
  }
  throw new Error('the threaded module imports no memory');
}

/**
 * Switches this thread to the threaded module and starts `n` helpers with `spawn`. False (nothing switched, no
 * helper left running, never a throw) where it cannot: no shared memory or WebAssembly here, a module instance
 * already made in this thread (a Rust solve ran before), or a helper not up within `readyMillis`.
 */
export async function startRustThreads(n: number, spawn: () => HelperPort, readyMillis = 20_000): Promise<boolean> {
  if (pool) return true;
  const wasm = wasmApi();
  if (n < 1 || !canThread() || !wasm || kernelStarted()) return false;
  const helpers: HelperPort[] = [];
  const stop = (): false => { for (const h of helpers) h.terminate(); return false; };
  let k: KernelExports, control: Int32Array;
  try {
    // Fetched only here: a page that cannot run threads never downloads the threaded build. A tab left open past a
    // redeploy may fail to fetch it: the catch below keeps that thread single, the same answers.
    const bytes = bytesOf((await import('./rustKernelMtWasm.ts')).KERNEL_MT_WASM_BASE64);
    const module = new wasm.Module(bytes);
    // A device that cannot reserve a shared 4 GB memory (a 32-bit browser) throws here, and keeps one thread.
    const memory = new wasm.Memory({ initial: importedMemoryPages(bytes), maximum: 65536, shared: true });
    const instance = new wasm.Instance(module, { env: { memory }, host: kernelHost() });
    k = { ...(instance.exports as object), memory } as unknown as KernelExports;
    control = new Int32Array(new SharedArrayBuffer(4 * (C_HELPERS + helperWords * n)));
    const tlsSize = (instance.exports as { __tls_size: { value: number } }).__tls_size.value;
    for (let i = 0; i < n; i++) {
      const h = spawn();
      // Each helper's stack and thread-local block, from the module's own allocator: they stay for the thread's life.
      const stack = k.kernel_alloc(STACK_BYTES);
      const tls = k.kernel_alloc(Math.max(tlsSize, 16));
      h.post({ module, memory, control, index: i, stackTop: stack + STACK_BYTES, tls });
      helpers.push(h);
    }
  } catch {
    return stop();
  }
  const deadline = Date.now() + readyMillis;
  while (Atomics.load(control, C_READY) < helpers.length && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 5));
  }
  // All or none: a helper that never came up would leave every pass waiting for it.
  if (Atomics.load(control, C_READY) < helpers.length || kernelStarted()) return stop();
  useKernel(k);
  pool = { k, control, helpers, gen: 0 };
  return true;
}

/** Passes run on several threads, for tests and the bench. */
export const rustThreadCounts = { passes: 0 };

/** How many threads a pass runs on: the helpers and this one (1 without helpers). */
export const rustThreadCount = (): number => (pool ? pool.helpers.length + 1 : 1);

/** A new solve: helpers drop their memo before its first pass. */
export function newSolveGeneration(): number { return pool ? ++pool.gen : 0; }

/**
 * Policy improvement of solve `id` across the threads: this thread takes the first run of states, each helper one
 * of the rest. The number of states whose move changed.
 */
export function improveOnThreads(id: number, gen: number, keepTies: boolean, rules: number): number | undefined {
  const p = pool;
  if (!p) return undefined;
  const { k, control } = p;
  const t = p.helpers.length + 1;
  const bounds = new Uint32Array(t + 1);
  {
    const at = k.kernel_alloc(4 * (t + 1));
    k.solve_split(id, t, at);
    bounds.set(new Uint32Array(k.memory.buffer, at, t + 1));
    k.kernel_free(at, 4 * (t + 1));
  }
  control[C_JOB] = JOB_IMPROVE;
  control[C_SOLVE] = k.solve_addr(id);
  control[C_GEN] = gen;
  control[C_WIDEST] = k.solve_widest(id);
  control[C_KEEP_TIES] = keepTies ? 1 : 0;
  control[C_HAS_LOCK] = rules;
  for (let h = 0; h < p.helpers.length; h++) {
    control[C_HELPERS + helperWords * h] = bounds[h + 1]!;
    control[C_HELPERS + helperWords * h + 1] = bounds[h + 2]!;
  }
  Atomics.store(control, C_DONE, 0);
  Atomics.add(control, C_SEQ, 1);
  Atomics.notify(control, C_SEQ);
  let changed = k.solve_improve_range(id, bounds[0]!, bounds[1]!, keepTies ? 1 : 0, rules);
  for (let d = Atomics.load(control, C_DONE); d < p.helpers.length; d = Atomics.load(control, C_DONE)) {
    Atomics.wait(control, C_DONE, d);
  }
  for (let h = 0; h < p.helpers.length; h++) changed += control[C_HELPERS + helperWords * h + 2]!;
  rustThreadCounts.passes++;
  return changed;
}

/** Ends the helpers (a test's teardown; a worker's helpers end with it). */
export function stopRustThreads(): void {
  const p = pool;
  if (!p) return;
  Atomics.store(p.control, C_JOB, JOB_STOP);
  Atomics.add(p.control, C_SEQ, 1);
  Atomics.notify(p.control, C_SEQ);
  for (const h of p.helpers) h.terminate();
  pool = undefined;
}
