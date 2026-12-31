// Which implementation of the true-cost solve's linear solves runs: the TypeScript original (chainByLoops.ts,
// denseSolve.ts) or its Rust port built to WebAssembly (rustKernel.ts, packages/optimizer-rs). Both give the same
// answers to the last bit (rustKernel.test.ts runs real crafts through both); the TypeScript stays so the two can
// be compared at any time (the maintainer's call, 2026-12-14: "keep the original one for A/B testing").
//
// The choice is one setting for the thread (a worker, a lane, a test): `chooseKernel` sets it, every solve after
// reads it. Nothing in a solve's answer depends on it, so a plan solved under one is checked under the other.

import { solveByLoops as tsSolveByLoops, type LoopChain, type LoopStats } from './chainByLoops.ts';
import { solveDenseInPlace as tsSolveDenseInPlace } from './denseSolve.ts';
import { rustKernelLoads, rustSolveByLoops, rustSolveByLoopsPair, rustSolveDenseInPlace } from './rustKernel.ts';

export type KernelName = 'ts' | 'rust';
export const KERNEL_NAMES: readonly KernelName[] = ['ts', 'rust'];

export interface LinearKernel {
  readonly name: KernelName;
  /** `solveByLoops` (chainByLoops.ts). */
  readonly solveByLoops: (c: LoopChain, x: Float64Array, stats?: LoopStats) => boolean;
  /**
   * `solveByLoops` with the constant side `c.b` into `x`, and again with `b2` into `x2`: a fixed plan's cost and its chance
   * of starting over solve one chain with two sides. False when either fails, and `x`, `x2` are then of no use. The
   * TypeScript is the two calls; the Rust works out what they share once (loops.rs), to the same bits.
   */
  readonly solveByLoopsPair: (c: LoopChain, b2: Float64Array, x: Float64Array, x2: Float64Array) => boolean;
  /** `solveDenseInPlace` (denseSolve.ts). */
  readonly solveDenseInPlace: (A: Float64Array, m: number, rhs: readonly Float64Array[]) => boolean;
}

const tsSolveByLoopsPair: LinearKernel['solveByLoopsPair'] = (c, b2, x, x2) => tsSolveByLoops(c, x) && tsSolveByLoops({ ...c, b: b2 }, x2);

const KERNELS: Readonly<Record<KernelName, LinearKernel>> = {
  ts: { name: 'ts', solveByLoops: tsSolveByLoops, solveByLoopsPair: tsSolveByLoopsPair, solveDenseInPlace: tsSolveDenseInPlace },
  rust: { name: 'rust', solveByLoops: rustSolveByLoops, solveByLoopsPair: rustSolveByLoopsPair, solveDenseInPlace: rustSolveDenseInPlace },
};

/** What runs when nothing has chosen: the Rust, where WebAssembly runs (see `chooseKernel`). */
export const DEFAULT_KERNEL: KernelName = 'rust';

let current: LinearKernel | undefined;

/**
 * Every solve from here on uses `name`'s linear solves, and returns the name of what will run: the TypeScript when
 * the Rust is asked for and WebAssembly cannot run here (a browser with it turned off, as some locked-down modes
 * do), so a solve never fails for want of it.
 */
export function chooseKernel(name: KernelName): KernelName {
  current = name === 'rust' && !rustKernelLoads() ? KERNELS.ts : KERNELS[name];
  return current.name;
}

/** The linear solves in use. */
export function kernel(): LinearKernel {
  if (current === undefined) chooseKernel(DEFAULT_KERNEL);
  return current!;
}

/** A kernel's name read from untrusted text (a URL, an environment variable): undefined for anything else. */
export function kernelNamed(s: string | null | undefined): KernelName | undefined {
  return s === 'ts' || s === 'rust' ? s : undefined;
}
