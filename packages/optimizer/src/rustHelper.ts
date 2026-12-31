// A helper thread of the threaded Rust solve (rustThreads.ts): instantiates the module on the shared memory, puts its
// stack and thread-local block where it was handed them, then waits for passes and runs its share of each.

// It imports nothing that holds a module's bytes (the helper is handed its compiled module), so the shared layout of
// the control block is here and rustThreads.ts reads it from here.

// The control block, in 32-bit words.
/** Bumped to hand out a pass (helpers wait on it). */
export const C_SEQ = 0;
/** Helpers done with the current pass (the solving thread waits on it). */
export const C_DONE = 1;
/** What to do: `JOB_IMPROVE`, or `JOB_STOP`. */
export const C_JOB = 2;
export const C_SOLVE = 3;
/** Which solve: a helper starts a fresh memo when it changes (an old one could hold another solve's numbers). */
export const C_GEN = 4;
export const C_WIDEST = 5;
export const C_KEEP_TIES = 6;
/** `improve`'s `rules` word (rustSolve.ts `RULE_LOCK | RULE_OFFER`); named for its first bit. */
export const C_HAS_LOCK = 7;
/** Helpers that have instantiated the module and are waiting. */
export const C_READY = 8;
/** Then each helper's run of states (`lo`, `hi`) and its result. */
export const C_HELPERS = 9;
export const helperWords = 3;

export const JOB_IMPROVE = 1;
export const JOB_STOP = 2;

/** What a helper is handed once, to start. */
export interface HelperStart {
  readonly module: object;
  readonly memory: object;
  readonly control: Int32Array;
  readonly index: number;
  readonly stackTop: number;
  readonly tls: number;
}

interface HelperExports {
  readonly __stack_pointer: { value: number };
  readonly __wasm_init_tls: (at: number) => void;
  readonly ctx_new: (widest: number) => number;
  readonly ctx_free: (ctx: number) => void;
  readonly solve_improve_part: (solve: number, ctx: number, lo: number, hi: number, keepTies: number, rules: number) => number;
}
interface WasmApi { readonly Instance: new (module: object, imports: Record<string, Record<string, unknown>>) => { readonly exports: unknown } }

/** Runs a helper until it is told to stop. Blocks its thread: call it from the helper's message handler. */
export function runHelper(start: HelperStart): void {
  const wasm = (globalThis as { WebAssembly?: WasmApi }).WebAssembly!;
  // Helpers never ask the host for data: only `pow` (an offer's tail) is ever called here.
  const unused = (): never => { throw new Error('a helper asked the host for data'); };
  const host = { hypot: (a: number, b: number) => Math.hypot(a, b), pow: (a: number, b: number) => a ** b, space_num: unused, space_shares: unused, space_worth: unused, space_index: unused };
  const x = new wasm.Instance(start.module, { env: { memory: start.memory }, host }).exports as HelperExports;
  x.__stack_pointer.value = start.stackTop;
  x.__wasm_init_tls(start.tls);
  const c = start.control;
  const me = C_HELPERS + helperWords * start.index;
  let ctx = 0;
  let gen = -1;
  let seen = Atomics.load(c, C_SEQ);
  Atomics.add(c, C_READY, 1);
  for (;;) {
    Atomics.wait(c, C_SEQ, seen);
    seen = Atomics.load(c, C_SEQ);
    if (Atomics.load(c, C_JOB) === JOB_STOP) return;
    if (c[C_GEN] !== gen) {
      if (ctx !== 0) x.ctx_free(ctx);
      ctx = x.ctx_new(c[C_WIDEST]!);
      gen = c[C_GEN]!;
    }
    c[me + 2] = x.solve_improve_part(c[C_SOLVE]! >>> 0, ctx, c[me]!, c[me + 1]!, c[C_KEEP_TIES]!, c[C_HAS_LOCK]!);
    Atomics.add(c, C_DONE, 1);
    Atomics.notify(c, C_DONE);
  }
}
