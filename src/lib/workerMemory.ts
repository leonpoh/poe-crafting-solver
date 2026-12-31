// When a solver worker should be ended after a solve rather than kept for the next one.
//
// The page keeps its solver worker between solves so the next one starts warm (engineClient.ts). But the Rust kernel's
// memory never shrinks: a WebAssembly memory stays at the most any solve on it asked for, and a solve's moves
// live in it (packages/optimizer/src/moveMemory.ts). After a big step it held that much, unused, for as long as the
// tab stayed open, while the next step's piece workers (splitLanes.ts) and the step after it grew beside it
// (2026-12-19). Past `workerRelease.bytes` the page ends the worker once the answer is back, and the next solve starts a
// fresh one: a second or two of loading against a solve that took far longer. It changes no answer.
import { kernelMemoryBytes } from '../../packages/optimizer/src/rustKernel.ts';

/** The line, in bytes of kernel memory. Small crafts stay well under it (a three-mod pair of Boots: 128 MB). Tests lower it. */
export const workerRelease = { bytes: 256 * 2 ** 20 };

/** True: this worker grew past the line, and the page should end it once the answer is back. */
export const releaseAfterSolve = (): boolean => kernelMemoryBytes() > workerRelease.bytes;
