import { describe, it, expect } from 'vitest';
import type { Solver } from '../lib/engineClient.ts';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import { compareBases, type BasePlan, type BaseResult, type StepSpec } from './compareBases.ts';
import type { Shape } from './boughtBases.ts';

// Steps with made-up answers: `cost` is what the solve comes to, a string is what it throws.
interface Spec extends StepSpec { readonly cost: number | string; readonly orbs?: number; readonly preview?: number }
const specs = new Map<SolveRequest, Spec>();
const step = (cost: number | string, o: { orbs?: number; preview?: number; whittle?: boolean } = {}): Spec => {
  const req = { kind: 'lab', from: { baseId: 'x', level: 1 }, targets: [], excluded: o.whittle ? [] : ['OmenofWhittling'] } as unknown as SolveRequest;
  const s = { req, cost, ...o };
  specs.set(req, s);
  return s;
};
const answer = (cost: number, orbs = 0): SolveResult => ({ kind: 'lab', markov: { applicable: true, feasible: true, bound: 'exact', expectedCost: cost, edges: [],
  nodes: [{ visitRate: orbs, action: 'Fracturing Orb' }, { visitRate: 1, isGoal: true }] } }) as unknown as SolveResult;
const plan = (modId: string, shape: Shape, first: number, ...steps: Spec[]): BasePlan<Spec> =>
  ({ base: { modId, tierDisplay: 1, kind: shape === 'already' ? 'fractured' : 'plain', price: first }, shape, first, next: (done) => steps[done.length] ?? null });

let solved: (number | string)[] = [];
const solver = (): Solver => ({
  solve: (req: SolveRequest, _p?: unknown, onPreview?: (r: SolveResult) => void) => {
    const s = specs.get(req)!;
    let stop: (e: Error) => void = () => undefined;
    const promise = new Promise<SolveResult>((ok, no) => {
      stop = no;
      setTimeout(() => {
        solved.push(s.cost);
        if (s.preview !== undefined) onPreview?.(answer(s.preview));
        setTimeout(() => { if (typeof s.cost === 'string') no(new Error(s.cost)); else ok(answer(s.cost, s.orbs)); }, 5);
      }, 0);
    });
    return { promise, cancel: () => stop(Object.assign(new Error('cancelled'), { name: 'SolveCancelled' })) };
  },
  prewarm: () => undefined, dispose: () => undefined,
});

async function run(plans: BasePlan<Spec>[], white: number, signal = new AbortController().signal, update: (r: readonly BaseResult<string>[]) => void = () => undefined, each = false) {
  solved = [];
  return compareBases<Spec, string>(plans, white, {
    signal, update, solver, each, lanes: 1, recall: () => Promise.resolve(null), remember: () => Promise.resolve(),
    settle: (stages, p) => Promise.resolve({ plan: p.shape, cost: p.first + stages.reduce((a, s) => a + s.result.markov.expectedCost, 0) }),
  });
}

describe('comparing bought bases', () => {
  it('adds the base to its steps, and tries the quick ways before the whole craft', async () => {
    const r = await run([plan('a', 'whole', 1, step(50)), plan('a', 'first', 1, step(10), step(20))], 100);
    expect(r.map((x) => [x.shape, x.state, x.cost])).toEqual([['whole', 'done', 51], ['first', 'done', 31]]);
    expect(solved).toEqual([10, 20, 50]);
  });

  it('drops a way once it has cost more than the best known, without solving the rest of it', async () => {
    const r = await run([plan('a', 'first', 5, step(200), step(7)), plan('b', 'already', 300, step(1))], 100);
    expect(r.map((x) => [x.state, x.cost])).toEqual([['over', 205], ['over', 300]]);
    expect(solved).toEqual([200]);
  });

  it('works every start out whatever the others cost, where each one\'s own cost is asked', async () => {
    const r = await run([plan('a', 'first', 5, step(200), step(7)), plan('a', 'whole', 5, step(300), step(9)), plan('b', 'already', 1, step(1))], 100, undefined, undefined, true);
    expect(r.map((x) => [x.state, x.cost])).toEqual([['done', 212], ['over', 305], ['done', 2]]);
    expect(solved).toEqual([200, 7, 1, 300]);
  });

  it('keeps going when one way cannot be solved, after a second try', async () => {
    const r = await run([plan('a', 'first', 1, step('out of memory')), plan('b', 'already', 2, step(3))], 100);
    expect(r.map((x) => x.state)).toEqual(['failed', 'done']);
    expect(solved.filter((x) => x === 'out of memory')).toHaveLength(2);
  });

  it('keeps what the plan without the orb cost, only where the preview leaves out nothing else', async () => {
    const r = await run([plan('a', 'whole', 1, step(50, { orbs: 1, preview: 80 })), plan('b', 'whole', 1, step(50, { orbs: 1, preview: 80, whittle: true })), plan('c', 'whole', 1, step(50, { preview: 80 }))], 100);
    expect(r.map((x) => [x.way, x.cost, x.without])).toEqual([['later', 51, 81], ['later', 51, undefined], ['none', 51, undefined]]);
  });

  it('stops where it is, keeping what it had', async () => {
    const ctl = new AbortController();
    let last: readonly BaseResult<string>[] = [];
    await run([plan('a', 'already', 1, step(9)), plan('b', 'already', 1, step(8))], 100, ctl.signal, (r) => { last = r; if (r[0]!.state === 'done') ctl.abort(); });
    expect(last.map((x) => x.state)).toEqual(['done', 'waiting']);
    expect(solved).toEqual([9]);
  });
});
