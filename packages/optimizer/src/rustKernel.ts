// The Rust port of the linear solves (packages/optimizer-rs), loaded from the WebAssembly embedded in
// rustKernelWasm.ts. Same contract as `solveByLoops` (chainByLoops.ts) and `solveDenseInPlace` (denseSolve.ts),
// and the same answers to the last bit (rustKernel.test.ts compares the two): linearKernel.ts picks which runs.
//
// The module is compiled synchronously on first use, from bytes already in this bundle: no fetch, so nothing
// here can fail across the site's daily redeploy, and it works the same in a worker, a lane and Node. It is
// ~50 KB, far under the size a browser refuses to compile synchronously on a page's main thread.
//
// Each call copies its arrays into the module's memory, runs, copies the answer back and frees: the copies are
// linear in the chain, the solves above linear (a loop's elimination, GMRES's iterations).

import type { LoopChain, LoopStats } from './chainByLoops.ts';
import type { SparseMatrix } from './sparseSolve.ts';
import { KERNEL_WASM_BASE64 } from './rustKernelWasm.ts';

/** The little of the WebAssembly API used here: this package is built without the DOM's type library. */
interface WasmMemory { readonly buffer: ArrayBuffer }
interface WasmApi {
  readonly Module: new (bytes: Uint8Array) => object;
  readonly Instance: new (module: object, imports: Record<string, Record<string, unknown>>) => { readonly exports: unknown };
  readonly Memory: new (d: { initial: number; maximum: number; shared: boolean }) => WasmMemory;
}
/** The WebAssembly API, or undefined where it is missing or turned off. */
export const wasmApi = (): WasmApi | undefined => (globalThis as { WebAssembly?: WasmApi }).WebAssembly;

export interface KernelExports {
  readonly memory: WasmMemory;
  readonly kernel_alloc: (bytes: number) => number;
  readonly kernel_free: (ptr: number, bytes: number) => void;
  readonly kernel_solve_by_loops: (m: number, start: number, to: number, p: number, diag: number, b: number, x: number, stats: number) => number;
  readonly kernel_solve_by_loops_pair: (m: number, start: number, to: number, p: number, diag: number, b: number, x: number) => number;
  readonly kernel_solve_dense: (a: number, m: number, rhs: number, nrhs: number) => number;
  readonly kernel_canonical_keys: (spec: number, specLen: number, lines: number, fields: number, count: number, out: number, cap: number) => number;
  readonly kernel_state_keys: (fields: number, count: number, out: number, cap: number) => number;
  readonly kernel_solve_sparse: (n: number, rowStart: number, col: number, val: number, b: number, x: number, deflatedOnly: number) => number;
  readonly space_new: (spec: number, len: number) => number;
  readonly space_free: (id: number) => void;
  readonly space_dist: (id: number, state: number, op: number, a: number, b: number, c: number, out: number, cap: number) => number;
  readonly space_program: (id: number, words: number, len: number, restart: number, restartLen: number, restartCount: number) => void;
  readonly space_defs: (id: number, state: number, out: number, cap: number) => number;
  readonly space_lattice_reset: (id: number) => void;
  readonly space_rolls_room: (room: number) => number;
  readonly space_build: (id: number, state: number, restartable: number, own: number) => number;
  readonly keeps_room: (answers: number, parts: number, tables: number) => void;
  readonly keeps_worked: () => number;
  readonly keeps_weigh: (table: number, len: number, k: number, offer: number, order: number, w: number, m: number, fresh: number) => void;
  readonly built_moves: () => number;
  readonly built_to: () => number;
  readonly built_prob: () => number;
  readonly built_len: () => number;
  readonly solve_new: (n: number, families: number) => number;
  readonly solve_chunk: (id: number, which: number, at: number, len: number) => void;
  readonly solve_ptr: (id: number, which: number, c: number) => number;
  readonly solve_prepare: (id: number) => void;
  readonly solve_sweeps: (id: number, withRestart: number, max: number, tol: number, hasLock: number) => number;
  readonly solve_improve: (id: number, keepTies: number, rules: number) => number;
  readonly solve_best_two: (id: number) => void;
  readonly solve_chain: (id: number) => number;
  readonly solve_evaluate: (id: number, restart: number) => number;
  readonly solve_push_start: (id: number, warm: number) => number;
  readonly solve_push_cost: (id: number) => number;
  readonly solve_push_stale: (id: number) => number;
  readonly solve_heuristic: (id: number, start: number) => void;
  readonly solve_free: (id: number) => void;
  readonly solve_addr: (id: number) => number;
  readonly solve_widest: (id: number) => number;
  readonly solve_split: (id: number, parts: number, out: number) => void;
  readonly solve_improve_range: (id: number, lo: number, hi: number, keepTies: number, rules: number) => number;
}

/** What an action space in the module asks the TypeScript (packages/optimizer-rs/src/space.rs, `F_*` and `S_*`). */
export interface SpaceHost {
  num(f: number, a: number, b: number, c: number): number;
  shares(f: number, a: number, b: number, c: number): readonly number[];
  /** What the state (by its key) is worth to a move's gate (actions.rs `W_*`: 0 Whittling, 1 the Lock); NaN for none. */
  worth?(kind: number, key: string): number;
  /** The state's number in the lattice being built (markovFromItem.ts `indexOf`), by its key; -1 outside it. */
  index?(key: string): number;
}
/** The live action spaces' hosts, by the number the module gave each. */
export const spaceHosts = new Map<number, { deref(): SpaceHost | undefined }>();
/** A host as `spaceHosts` holds it: weakly where the engine can, so a space nobody holds any more can be collected. */
export const hostRef = (h: SpaceHost): { deref(): SpaceHost | undefined } => {
  // (Typed here: the package's library predates WeakRef.)
  const Weak = (globalThis as { WeakRef?: new (t: SpaceHost) => { deref(): SpaceHost | undefined } }).WeakRef;
  return Weak ? new Weak(h) : { deref: () => h };
};
/** The live host of space `sp`. */
const hostOf = (sp: number): SpaceHost => {
  const h = spaceHosts.get(sp)?.deref();
  if (!h) throw new Error(`no host for action space ${sp}`);
  return h;
};

let exportsOf: KernelExports | undefined;

/** Base64 to bytes. */
export function bytesOf(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * Makes `k` the module every call here uses: the threaded module (rustThreads.ts), on its shared memory, before any
 * solve. Never once another module is in use: their action spaces and solves live in that one's memory.
 */
/** Whether this thread has made its module instance (after which it cannot switch to another). */
export const kernelStarted = (): boolean => exportsOf !== undefined;

export function useKernel(k: KernelExports): void {
  if (exportsOf && exportsOf !== k) throw new Error('a kernel is already in use');
  exportsOf = k;
}

/**
 * How big the module's memory has grown, in bytes (0 before it is first used). A WebAssembly memory never shrinks: it
 * stays at the most any solve on it asked for, until the worker that holds it ends (src/lib/workerMemory.ts).
 */
export const kernelMemoryBytes = (): number => exportsOf?.memory.buffer.byteLength ?? 0;

/**
 * Lets the module go, memory and all, so the next use makes a new one: a WebAssembly memory never shrinks, and an idle
 * lane (markovSplitLanes.ts) kept the most its pieces ever asked for. Only for a thread with no helpers (they hold
 * the shared memory too), and nothing happens while an action space still lives in it.
 */
export function dropKernel(): void {
  if (exportsOf === undefined || spaceHosts.size > 0) return;
  // (By its tag, not `instanceof`: a test's page has an ArrayBuffer of its own.)
  if (Object.prototype.toString.call(exportsOf.memory.buffer) !== '[object ArrayBuffer]') return;
  exportsOf = undefined;
}

/** The module's exports, compiled and instantiated the first time they are asked for. Throws where WebAssembly cannot run. */
export function kernelExports(): KernelExports {
  if (exportsOf) return exportsOf;
  const wasm = wasmApi();
  if (!wasm) throw new Error('WebAssembly is not available here');
  exportsOf = watched(new wasm.Instance(new wasm.Module(bytesOf(KERNEL_WASM_BASE64)), { host: kernelHost() }).exports as KernelExports);
  return exportsOf;
}

/** Who holds views of a module's memory past a call, by module: told after each call that grew it. */
const growth = new WeakMap<KernelExports, Set<() => void>>();

/** `grew` is called after any call of `k` that grew its memory, before anyone reads it; returns how to stop. A shared
 *  memory (rustThreads.ts) grows in place and its views stay good, so nothing is ever told there. */
export function onKernelGrowth(k: KernelExports, grew: () => void): () => void {
  const told = growth.get(k);
  told?.add(grew);
  return () => { told?.delete(grew); };
}

/** The module's exports, each call followed by a look at whether the memory grew: growing takes every older view's length. */
function watched(raw: KernelExports): KernelExports {
  const told = new Set<() => void>();
  let seen = raw.memory.buffer;
  const look = (): void => {
    if (raw.memory.buffer === seen) return;
    seen = raw.memory.buffer;
    for (const grew of told) grew();
  };
  const k = Object.fromEntries(Object.entries(raw).map(([name, f]) => [name, typeof f !== 'function' ? f as unknown
    : (...a: number[]): number => { const r = (f as (...a: number[]) => number)(...a); look(); return r; }])) as unknown as KernelExports;
  growth.set(k, told);
  return k;
}

/** The host functions the module imports, reading the memory of whichever module is in use. */
export function kernelHost(): Record<string, unknown> {
  // `Math.hypot` is the one operation whose result the language leaves to the engine: the Rust code calls this
  // one, so its rotations are the TypeScript's to the last bit in whichever engine runs them.
  const host = {
    hypot: (a: number, b: number) => Math.hypot(a, b),
    pow: (a: number, b: number) => a ** b,
    // A u32 crosses from WebAssembly as a signed i32: `>>> 0` reads it back as the Rust's number.
    space_num: (sp: number, f: number, a: number, b: number, c: number) => hostOf(sp).num(f, a >>> 0, b >>> 0, c >>> 0),
    space_shares: (sp: number, f: number, a: number, b: number, c: number, out: number, cap: number) => {
      const q = hostOf(sp).shares(f, a >>> 0, b >>> 0, c >>> 0);
      if (q.length > cap) throw new Error(`${q.length} shares, room for ${cap}`);
      new Float64Array(exportsOf!.memory.buffer, out, q.length).set(q);
      return q.length;
    },
    space_worth: (sp: number, kind: number, key: number, len: number) => {
      const text = new TextDecoder().decode(new Uint8Array(exportsOf!.memory.buffer, key, len >>> 0).slice());
      return hostOf(sp).worth?.(kind, text) ?? NaN;
    },
    space_index: (sp: number, key: number, len: number) => {
      const text = new TextDecoder().decode(new Uint8Array(exportsOf!.memory.buffer, key, len >>> 0).slice());
      return hostOf(sp).index?.(text) ?? -1;
    },
  };
  return host;
}

/**
 * Whether the module compiles here: false where WebAssembly is missing or turned off. Asked once. It only compiles:
 * the instance is made at the first call, so a thread can still switch to the threaded one (rustThreads.ts).
 */
let loads: boolean | undefined;
export function rustKernelLoads(): boolean {
  if (loads === undefined) {
    const wasm = wasmApi();
    try {
      if (exportsOf === undefined && wasm !== undefined) new wasm.Module(bytesOf(KERNEL_WASM_BASE64));
      loads = exportsOf !== undefined || wasm !== undefined;
    } catch { loads = false; }
  }
  return loads;
}

/** Memory handed to one call, freed together after it. */
export class Arena {
  private readonly blocks: [number, number][] = [];
  // A plain field, not a constructor parameter property: node's lane workers strip types and cannot run those.
  private readonly k: KernelExports;
  constructor(k: KernelExports) { this.k = k; }
  private alloc(n: number, bytesPer: number): number {
    const bytes = Math.max(n, 1) * bytesPer;
    const ptr = this.k.kernel_alloc(bytes);
    this.blocks.push([ptr, bytes]);
    return ptr;
  }
  // Views are made after every allocation, never kept across one: allocating can grow the memory, which detaches them.
  f64(ptr: number, n: number): Float64Array { return new Float64Array(this.k.memory.buffer, ptr, n); }
  i32(ptr: number, n: number): Int32Array { return new Int32Array(this.k.memory.buffer, ptr, n); }
  u32(ptr: number, n: number): Uint32Array { return new Uint32Array(this.k.memory.buffer, ptr, n); }
  /** Room for `n` doubles, filled with the first `n` of `src` when given. Returns the address. */
  putF64(n: number, src?: Float64Array): number {
    const ptr = this.alloc(n, 8);
    if (src && n > 0) this.f64(ptr, n).set(src.length === n ? src : src.subarray(0, n));
    return ptr;
  }
  /** Room for `n` 32-bit integers, filled with the first `n` of `src`. */
  putI32(n: number, src: Int32Array): number {
    const ptr = this.alloc(n, 4);
    if (n > 0) this.i32(ptr, n).set(src.length === n ? src : src.subarray(0, n));
    return ptr;
  }
  putU32(n: number, src?: Uint32Array): number {
    const ptr = this.alloc(n, 4);
    if (src && n > 0) this.u32(ptr, n).set(src);
    return ptr;
  }
  /** Room for `n` unsigned 64-bit integers, filled from `src`. */
  putU64(src: BigUint64Array): number {
    const ptr = this.alloc(src.length, 8);
    if (src.length > 0) new BigUint64Array(this.k.memory.buffer, ptr, src.length).set(src);
    return ptr;
  }
  bytes(ptr: number, n: number): Uint8Array { return new Uint8Array(this.k.memory.buffer, ptr, n); }
  free(): void { for (const [p, b] of this.blocks) this.k.kernel_free(p, b); this.blocks.length = 0; }
}

/** `solveByLoops` (chainByLoops.ts), in Rust. */
export function rustSolveByLoops(c: LoopChain, x: Float64Array, stats?: LoopStats): boolean {
  const k = kernelExports();
  const { m } = c;
  const nnz = Math.max(c.start[m]!, 0);
  const a = new Arena(k);
  try {
    const start = a.putI32(m + 1, c.start);
    const to = a.putI32(nnz, c.to);
    const p = a.putF64(nnz, c.p);
    const diag = a.putF64(m, c.diag);
    const b = a.putF64(m, c.b);
    const xp = a.putF64(m, x);
    const st = a.putU32(3);
    const ok = k.kernel_solve_by_loops(m, start, to, p, diag, b, xp, st) === 1;
    // All of `x` back, as the TypeScript leaves it: a failed solve has written the loops it settled before.
    x.set(a.f64(xp, m));
    if (stats) {
      const s = a.u32(st, 3);
      stats.loops = s[0]!; stats.largest = s[1]!; stats.sparse = s[2]!;
    }
    return ok;
  } finally {
    a.free();
  }
}

/**
 * `solveByLoopsPair` (linearKernel.ts), in Rust: the answers of `rustSolveByLoops` with `c.b` and with `b2`, to the last
 * bit, the chain crossing once and its loops, matrices and factors worked out once. On false `x` and `x2` are untouched.
 */
export function rustSolveByLoopsPair(c: LoopChain, b2: Float64Array, x: Float64Array, x2: Float64Array): boolean {
  const k = kernelExports();
  const { m } = c;
  const nnz = Math.max(c.start[m]!, 0);
  const a = new Arena(k);
  try {
    const start = a.putI32(m + 1, c.start);
    const to = a.putI32(nnz, c.to);
    const p = a.putF64(nnz, c.p);
    const diag = a.putF64(m, c.diag);
    const b = a.putF64(2 * m);
    const xp = a.putF64(2 * m);
    { const v = a.f64(b, 2 * m); v.set(c.b.subarray(0, m)); v.set(b2.subarray(0, m), m); }
    { const v = a.f64(xp, 2 * m); v.set(x.subarray(0, m)); v.set(x2.subarray(0, m), m); }
    if (k.kernel_solve_by_loops_pair(m, start, to, p, diag, b, xp) !== 1) return false;
    const v = a.f64(xp, 2 * m);
    x.set(v.subarray(0, m)); x2.set(v.subarray(m));
    return true;
  } finally {
    a.free();
  }
}

/** `solveDenseInPlace` (denseSolve.ts), in Rust: `A` and every `rhs` written back as the TypeScript leaves them. */
export function rustSolveDenseInPlace(A: Float64Array, m: number, rhs: readonly Float64Array[]): boolean {
  const k = kernelExports();
  const a = new Arena(k);
  try {
    const ap = a.putF64(m * m, A);
    const rp = a.putF64(m * rhs.length);
    { const view = a.f64(rp, m * rhs.length); rhs.forEach((b, q) => { view.set(b.subarray(0, m), q * m); }); }
    const ok = k.kernel_solve_dense(ap, m, rp, rhs.length) === 1;
    A.set(a.f64(ap, m * m));
    const view = a.f64(rp, m * rhs.length);
    rhs.forEach((b, q) => { b.set(view.subarray(q * m, (q + 1) * m)); });
    return ok;
  } finally {
    a.free();
  }
}

/**
 * `solveSparse` (sparseSolve.ts), in Rust, or with `deflatedOnly` its deflated solve alone (`solveDeflated` after
 * `ilu0`; undefined when ILU(0) cannot be built): for the A/B test, which cannot easily build a loop GMRES stalls on.
 */
export function rustSolveSparse(A: SparseMatrix, b: Float64Array, x: Float64Array, deflatedOnly = false): boolean | undefined {
  const k = kernelExports();
  const { n } = A;
  const nnz = A.rowStart[n]!;
  const a = new Arena(k);
  try {
    const rs = a.putI32(n + 1, A.rowStart);
    const col = a.putI32(nnz, A.col);
    const val = a.putF64(nnz, A.val);
    const bp = a.putF64(n, b);
    const xp = a.putF64(n, x);
    const r = k.kernel_solve_sparse(n, rs, col, val, bp, xp, deflatedOnly ? 1 : 0);
    x.set(a.f64(xp, n));
    return r === 2 ? undefined : r === 1;
  } finally {
    a.free();
  }
}

/** One state's fields as the Rust reads them (packages/optimizer-rs/src/state.rs), for `rustStateKeys`. */
export interface RustStateFields {
  readonly present: number; readonly blocked: number; readonly jp: number; readonly js: number; readonly flagged: number;
  /** 0 normal, 1 magic, 2 rare. */
  readonly rarity: number; readonly extra: number; readonly lo: number; readonly frac: number;
  readonly unknown: boolean; readonly mark: boolean;
  /** Halfway through this bone on a full item (`McState.pend`). */
  readonly pend?: number;
}

/** The Rust's spelling of each state's key (and a check that each reads back as itself): for the A/B test of keys. */
export function rustStateKeys(states: readonly RustStateFields[]): string[] {
  const k = kernelExports();
  const a = new Arena(k);
  try {
    const f = new BigUint64Array(11 * states.length);
    states.forEach((s, c) => {
      const g = [s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity, s.extra, s.lo, s.frac, s.unknown ? 1 : 0, s.pend !== undefined ? 2 + s.pend : s.mark ? 1 : 0];
      g.forEach((v, j) => { f[11 * c + j] = BigInt.asUintN(64, BigInt(v)); });
    });
    const fp = a.putU64(f);
    const cap = 64 * states.length + 16;
    const out = a.putU32(Math.ceil(cap / 4));
    const n = k.kernel_state_keys(fp, states.length, out, cap);
    if (n > cap) throw new Error('state keys did not fit');
    const text = new TextDecoder().decode(a.bytes(out, n).slice());
    return text.split('\n').slice(0, states.length);
  } finally {
    a.free();
  }
}

/** The Rust `encoderFor` (packages/optimizer-rs/src/encoder.rs) on each input, for the A/B test of canonical keys. */
export function rustCanonicalKeys(
  classes: readonly (readonly number[])[], lines: number,
  inputs: readonly { present: number; blocked: number; jp: number; js: number; flagged: number; rarity: number; extra: number; lo: number }[],
): string[] {
  const k = kernelExports();
  const a = new Arena(k);
  try {
    const spec = [classes.length, ...classes.flatMap((c) => [c.length, ...c])];
    const sp = a.putI32(spec.length, Int32Array.from(spec));
    const f = new BigUint64Array(8 * inputs.length);
    inputs.forEach((s, c) => {
      [s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity, s.extra, s.lo].forEach((v, j) => { f[8 * c + j] = BigInt.asUintN(64, BigInt(v)); });
    });
    const fp = a.putU64(f);
    const cap = 64 * inputs.length + 16;
    const out = a.putU32(Math.ceil(cap / 4));
    const n = k.kernel_canonical_keys(sp, spec.length, lines, fp, inputs.length, out, cap);
    if (n > cap) throw new Error('keys did not fit');
    return new TextDecoder().decode(a.bytes(out, n).slice()).split('\n').slice(0, inputs.length);
  } finally {
    a.free();
  }
}
