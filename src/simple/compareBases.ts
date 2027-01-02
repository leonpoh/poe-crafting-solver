// Works out every way of starting from the bases a player priced (boughtBases.ts), each as a plan of the page's own
// kind, for "Which base should you start with?" (StartChoice.tsx) and "Start from a bought base?" (FindBases.tsx). Pure of React and of the page: SimpleApp hands in each plan's
// steps and what a finished one adds up to. The plan on screen is untouched, and nothing here asks a server: a step
// comes from this browser's own answers or is solved in it.
import { createSolver, isCancelled, type Solver } from '../lib/engineClient.ts';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import { parallelSolvers, runInLanes, type Attempt } from './parallel.ts';
import { recall, remember } from './serverCache.ts';
import { optionsOf } from './orbOptions.ts';
import { wayOf, type BoughtBase, type Shape, type Way } from './boughtBases.ts';

export interface StepSpec { readonly req: SolveRequest }
export interface Step<S extends StepSpec> { readonly spec: S; readonly result: SolveResult }

/** One way of using one base, before it is worked out. */
export interface BasePlan<S extends StepSpec> {
  readonly base: BoughtBase;
  readonly shape: Shape;
  /** Paid before the steps: the base, and what clears it. */
  readonly first: number;
  /** The step after `done`, or null when they are all there. */
  readonly next: (done: readonly Step<S>[]) => S | null;
  /** A solved step as the plan counts it (fracturing the bought base is priced from its solve); null: no price for it. */
  readonly priced?: (step: Step<S>) => Step<S> | null;
}

/** What one way comes to. `cost` undefined: not known (yet, or ever). */
export interface BaseResult<P> {
  readonly base: BoughtBase;
  readonly shape: Shape;
  readonly way: Way;
  readonly first: number;
  readonly state: 'waiting' | 'soFar' | 'done' | 'over' | 'failed';
  /** `soFar`: the best yet, still being improved. `over`: stopped once it had cost this much, already more than another way. */
  readonly cost?: number;
  readonly plan?: P;
  /** What the cheapest plan with no Fracturing Orb comes to, where the way that won uses one partway (`later`). */
  readonly without?: number;
}

export interface CompareDeps<S extends StepSpec, P> {
  /** A finished way as the page shows it, and what it costs in all: `first`, the steps and the finish. Null: no finite cost. */
  readonly settle: (stages: readonly Step<S>[], plan: BasePlan<S>) => Promise<{ readonly plan: P; readonly cost: number } | null>;
  readonly update: (results: readonly BaseResult<P>[], fraction: number) => void;
  readonly signal: AbortSignal;
  readonly solver?: () => Solver;
  readonly recall?: typeof recall;
  readonly remember?: typeof remember;
  readonly lanes?: number;
  /** Every start's own cost is wanted, with and without the Fracturing Orb: a way is dropped only for a cheaper one of the same start. */
  readonly each?: boolean;
  /** Started by the page itself, not by a press: a solve that grows big is given up (`failed`), never run alone. */
  readonly small?: boolean;
}

/** Per solved step, what the plan without a Fracturing Orb cost: its preview, gone when a solve is read back. */
const withoutOrb = new WeakMap<SolveResult, number>();

const usable = (r: SolveResult): boolean => r.markov.applicable && r.markov.feasible && r.markov.bound === 'exact' && Number.isFinite(r.markov.expectedCost);

/**
 * Works `plans` out, side by side as the machine allows (`runInLanes`: a heavy solve runs alone). `white` is what the
 * plan on screen costs: a way that has already cost more than the cheapest known, with steps still to solve, is
 * dropped as `over`, since every step costs at least nothing. A way whose solve fails is `failed` and the rest go on.
 */
export async function compareBases<S extends StepSpec, P>(plans: readonly BasePlan<S>[], white: number, deps: CompareDeps<S, P>): Promise<readonly BaseResult<P>[]> {
  const { signal } = deps;
  const results: BaseResult<P>[] = plans.map((p) => ({ base: p.base, shape: p.shape, way: p.base.kind === 'fractured' ? 'already' : p.shape === 'whole' || p.shape === 'keep' ? 'none' : p.shape === 'firstWhole' ? 'first' : p.shape, first: p.first, state: 'waiting' }));
  const part = plans.map(() => 0);
  const kept: Step<S>[][] = plans.map(() => []);
  const say = (): void => { if (!signal.aborted) deps.update([...results], part.reduce((a, b) => a + b, 0) / Math.max(1, part.length)); };
  const set = (k: number, r: Partial<BaseResult<P>>): void => { results[k] = { ...results[k]!, ...r }; };
  const best = (k: number): number => Math.min(deps.each ? Infinity : white, ...results.filter((r) => !deps.each || (r.base.modId === plans[k]!.base.modId && r.base.kind === plans[k]!.base.kind && (r.shape === 'keep') === (plans[k]!.shape === 'keep'))).map((r) => (r.state === 'done' || r.state === 'soFar' ? r.cost ?? Infinity : Infinity)));
  /** `each`: a second way of a start that has its cost already. Found dearer or a little cheaper, it is not worth a big solve. */
  const spare = (k: number): boolean => !!deps.each && plans[k]!.shape !== 'keep' && Number.isFinite(best(k));
  const live = new Set<() => void>();
  const stopAll = (): void => { for (const stop of [...live]) stop(); };
  signal.addEventListener('abort', stopAll);
  const crashed = new Set<number>();
  say();

  const attempt = async (k: number, ctx: { heavy: () => boolean; onYield: (stop: () => void) => void }): Promise<Attempt> => {
    const p = plans[k]!;
    const done = kept[k]!;
    // A second try after a crash runs alone: most crashes are memory.
    if (crashed.has(k) && !ctx.heavy()) return 'yielded';
    for (;;) {
      if (signal.aborted) return 'stop';
      const spec = p.next(done);
      if (!spec) break;
      const spent = p.first + done.reduce((a, s) => a + s.result.markov.expectedCost, 0);
      if (spent >= best(k)) { set(k, { state: 'over', cost: spent }); part[k] = 1; say(); return 'done'; }
      let result = await (deps.recall ?? recall)(spec.req);
      if (signal.aborted) return 'stop';
      if (!result || !usable(result)) {
        let without: number | undefined;
        const own = (deps.solver ?? createSolver)();
        let yielded = false;
        let given = false;
        const from = part[k]!;
        const h = own.solve(spec.req, (x) => { part[k] = Math.max(part[k]!, from + (0.95 - from) * x.fraction * (p.shape === 'whole' || p.shape === 'keep' ? 1 : 0.5)); say(); }, (preview) => {
          // The answer without the moves still being weighed: a whole plan of its own, shown until a cheaper one replaces it.
          if ((p.shape === 'whole' || p.shape === 'keep') && usable(preview)) {
            void deps.settle([...done, { spec, result: preview }], p).then((s) => {
              // The preview leaves Whittling out too: where the craft weighs it, that is not the cheapest plan without the orb.
              if (s && !optionsOf(spec.req).whittle && wayOf(p.shape, preview.markov, p.base.kind) === 'none') without = s.cost;
              if (s && results[k]!.state !== 'done' && !signal.aborted) { set(k, { state: 'soFar', cost: s.cost, plan: s.plan, way: wayOf(p.shape, preview.markov, p.base.kind) }); say(); }
            });
          }
          // Every start gets its first figure before any is weighed to the end, which takes longer than all of them (2027-01-01).
          const unsaid = deps.each && results.some((r, o) => o !== k && r.state === 'waiting');
          if (unsaid || !ctx.heavy()) { yielded = true; h.cancel(); }
        }, () => { if (deps.small || spare(k)) { given = true; h.cancel(); } else if (!ctx.heavy()) { yielded = true; h.cancel(); } });
        const stop = (): void => h.cancel();
        live.add(stop);
        ctx.onYield(() => { yielded = true; h.cancel(); });
        try {
          result = await h.promise;
          if (without !== undefined) withoutOrb.set(result, without);
          void (deps.remember ?? remember)(spec.req, result);
        } catch (e) {
          if (signal.aborted) return 'stop';
          if (yielded && isCancelled(e)) return 'yielded';
          if (!given && !crashed.has(k)) { crashed.add(k); return 'yielded'; }
          result = null;
        } finally {
          live.delete(stop);
          own.dispose();
        }
      }
      if (!result || !usable(result)) {
        if (results[k]!.state !== 'soFar') set(k, { state: 'failed' });
        part[k] = 1; say();
        return 'done';
      }
      const step = p.priced ? p.priced({ spec, result }) : { spec, result };
      if (!step) { set(k, { state: 'failed' }); part[k] = 1; say(); return 'done'; }
      done.push(step);
    }
    const s = await deps.settle(done, p);
    if (signal.aborted) return 'stop';
    const last = done.at(-1)!.result;
    const way = wayOf(p.shape, last.markov, p.base.kind);
    const without = way === 'later' ? withoutOrb.get(last) : undefined;
    set(k, s ? { state: 'done', cost: s.cost, plan: s.plan, way, ...(without === undefined ? {} : { without }) } : { state: 'failed' });
    part[k] = 1; say();
    return 'done';
  };
  // The quick ways first: a cheap one found early lets a dearer one be dropped before its steps are solved.
  const order = plans.map((_, k) => k).sort((a, b) => Number(plans[a]!.shape === 'whole' || plans[a]!.shape === 'keep') - Number(plans[b]!.shape === 'whole' || plans[b]!.shape === 'keep'));
  const lanes = deps.lanes ?? parallelSolvers(order.length);
  try {
    await runInLanes(order, Array.from({ length: lanes }, (_, i) => i), (k, _lane, ctx) => attempt(k, ctx), () => signal.aborted);
  } finally { signal.removeEventListener('abort', stopAll); }
  return results;
}
