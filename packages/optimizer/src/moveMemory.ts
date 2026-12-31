// Where a solve's moves live (markovMoves.ts): in the Rust module's own memory where its sweeps run, so the Rust reads
// the very numbers the TypeScript stored, or in plain buffers for a solve all in TypeScript.
//
// The moves were built in TypeScript's buffers and copied into the module for every solve, up to 512 MB twice, and the
// module kept the room of its biggest copy for good, beside the next build (a WebAssembly memory never shrinks). Now
// there is one copy (2026-12-29). Two things follow for whoever reads or keeps a store:
//
// - The module's memory growing gives every view of it made before no length (unless it is shared, as the threaded module's
//   is). `onKernelGrowth` makes the store's views again after any call that grew it, in the arrays they are read from, so
//   a view is taken from the store's array afresh after anything that may call the module, never held across it.
// - Nothing collects it: a block stays until it is freed (`MoveStore.release`).

import type { KernelExports } from './rustKernel.ts';
import { kernelExports, onKernelGrowth } from './rustKernel.ts';

/** Blocks of memory that outlive a call. `view` is told where a block is now, and again whenever that changes. */
export interface MoveMemory {
  /** The module every block is in; undefined where one is a plain buffer. */
  readonly kernel: KernelExports | undefined;
  /** Room for `bytes`, not cleared; its address in the module (0 for a plain buffer). */
  readonly block: (bytes: number, view: (buffer: ArrayBuffer, at: number) => void) => number;
  /** Every block goes. */
  readonly free: () => void;
}

const plainMemory = (): MoveMemory => ({
  kernel: undefined,
  block: (bytes, view) => { view(new ArrayBuffer(bytes), 0); return 0; },
  free: () => undefined,
});

/** Memory in the Rust module (`inRust`), else plain buffers. */
export function moveMemory(inRust: boolean): MoveMemory {
  if (!inRust) return plainMemory();
  const k = kernelExports();
  const blocks: { readonly at: number; readonly bytes: number; readonly view: (buffer: ArrayBuffer, at: number) => void }[] = [];
  let spilled = false;
  const stop = onKernelGrowth(k, () => { for (const b of blocks) b.view(k.memory.buffer, b.at); });
  return {
    get kernel() { return spilled ? undefined : k; },
    block(bytes, view) {
      const at = k.kernel_alloc(bytes) >>> 0;
      // The module can ask for no more: this block is a plain buffer, and the sweeps of its store run in TypeScript.
      if (at === 0) { spilled = true; view(new ArrayBuffer(bytes), 0); return 0; }
      blocks.push({ at, bytes, view });
      view(k.memory.buffer, at);
      return at;
    },
    free() {
      stop();
      for (const b of blocks) k.kernel_free(b.at, b.bytes);
      blocks.length = 0;
    },
  };
}
