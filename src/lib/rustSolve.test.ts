// A/B of the solve's sweeps (packages/optimizer/src/rustSolve.ts): the speed bench's coverage crafts, which between
// them play every move, solved with the sweeps in TypeScript and in Rust: the same cost, bound, plan and every
// state's value, bit for bit.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { RustSolve, rustSolveCount, setRustSolve } from '../../packages/optimizer/src/rustSolve.ts';
import { planPrint } from '../../scripts/speed-bench-plan.mts';
import { runSolve } from './solve.ts';
import { CASES } from '../../scripts/speed-bench-cases.mts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const div = prices.currency.divine!;

afterEach(() => { setRustSolve(undefined); vi.restoreAllMocks(); });

/** Every value's bits, as text: two arrays read the same only if every number is the same to the last bit. */
const bitsOf = (v: Float64Array): string => {
  const u = new Uint32Array(v.buffer, v.byteOffset, v.length * 2);
  let h = 2166136261;
  for (let j = 0; j < u.length; j++) h = Math.imul(h ^ u[j]!, 16777619);
  return `${v.length}:${(h >>> 0).toString(16)}`;
};

const solveAll = (): string[] => CASES.map((c) => {
  const r = runSolve({ data, prices: c.prices(prices) }, c.req(div)).markov;
  const plan = r.routes ? planPrint(r.routes, r.routes.restartIdx) : undefined;
  // The runner-up at every state too (`bestTwo`): what a card's "why this move" compares with, no part of `plan`.
  const next = r.routes?.nextAct ? `${bitsOf(r.routes.nextValue!)} ${JSON.stringify(Array.from(r.routes.nextAct, (a) => r.routes!.actions[a]?.currency))}` : '-';
  return `${c.name} ${r.expectedCost} ${r.bound} ${r.routes ? bitsOf(r.routes.value) : '-'} ${next} ${JSON.stringify(plan)}`;
});

describe('the Rust sweeps solve every coverage craft as the TypeScript does', () => {
  it('the same cost, bound, plan and every state\'s value, bit for bit', () => {
    setRustSolve(false);
    const ts = solveAll();
    const before = rustSolveCount.solves;
    setRustSolve(true);
    const evaluate = vi.spyOn(RustSolve.prototype, 'evaluate');
    const pushForward = vi.spyOn(RustSolve.prototype, 'pushForward');
    const rust = solveAll();
    // The switch engaged: a run that never reached the Rust would pass by comparing the TypeScript with itself. The
    // costing of each plan too (evaluate.rs), never handed back to be done a step at a time.
    expect(rustSolveCount.solves).toBeGreaterThan(before);
    expect(evaluate.mock.results.length).toBeGreaterThan(100);
    expect(evaluate.mock.results.filter((r) => r.value === undefined)).toHaveLength(0);
    // Phase A solved exactly (push.rs), too: a refusal would leave the craft to the sweeps.
    expect(pushForward.mock.results.filter((r) => r.value === true).length).toBeGreaterThan(10);
    expect(rust).toEqual(ts);
    // Handed back every time, the steps give the same.
    evaluate.mockReturnValue(undefined);
    expect(solveAll()).toEqual(ts);
  }, 600_000);
});
