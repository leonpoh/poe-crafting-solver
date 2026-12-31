import { describe, it, expect } from 'vitest';
import type { ExactMoves } from './markovExactPhaseA.ts';
import { solvePushForwardExactly } from './markovExactPhaseA.ts';

/**
 * The warm start (`startPolicy`, 2026-11-18): the gated second solve begins from the first solve's plan.
 * It must reach the same exact values, and a start that is not a proper plan must not sink the solve.
 */
interface Act { cost: number; to: number[]; prob: number[]; selfProb: number }
const act = (cost: number, to: number[], prob: number[], selfProb = 0): Act => ({ cost, to, prob, selfProb });
// State 0 starts; 1 is the goal; 2 can never finish. From 0: a coin flip at 1 (worth 2), a sure 3, or a
// step into the dead end.
const actions = [[act(3, [1], [1]), act(1, [1], [0.5], 0.5), act(1, [2], [1])], [], [act(1, [2], [1])]];
const flat = actions.flat();
const firsts = actions.map((_, i) => actions.slice(0, i).reduce((t, a) => t + a.length, 0));
const moves: ExactMoves = {
  firstOf: (i) => firsts[i]!, countOf: (i) => actions[i]!.length,
  cost: (m) => flat[m]!.cost, selfProb: (m) => flat[m]!.selfProb, isRestart: () => false, offer: () => 1,
  len: (m) => flat[m]!.to.length, to: (m, j) => flat[m]!.to[j]!, prob: (m, j) => flat[m]!.prob[j]!,
};
function solve(startPolicy?: Int32Array): { ok: boolean; V: Float64Array } {
  const V = new Float64Array(3);
  V[2] = Infinity;
  const ok = solvePushForwardExactly({
    n: 3, moves, isGoal: Uint8Array.from([0, 1, 0]), finishCost: new Float64Array(3), canFinish: Uint8Array.from([1, 1, 0]),
    V, deadline: Infinity, freeze: () => 0,
    valueOf: (m) => {
      const a = flat[m]!;
      let s = a.cost;
      for (let j = 0; j < a.to.length; j++) s += a.prob[j]! * V[a.to[j]!]!;
      return s / (1 - a.selfProb);
    },
    ...(startPolicy ? { startPolicy } : {}),
  });
  return { ok, V };
}

describe('the exact phase A, started warm', () => {
  it('reaches the same optimum from a worse plan', () => {
    const cold = solve();
    const warm = solve(Int32Array.from([0, -1, -1]));
    expect(cold.ok && warm.ok).toBe(true);
    expect(warm.V[0]).toBeCloseTo(2, 12);
    expect(warm.V[0]).toBe(cold.V[0]);
  });
  it('drops a start that walks into a dead end, and still solves', () => {
    const r = solve(Int32Array.from([2, -1, -1]));
    expect(r.ok).toBe(true);
    expect(r.V[0]).toBeCloseTo(2, 12);
  });
});

describe('the exact phase A, an offer', () => {
  it('is costed again when its keep rule was read off values since replaced', () => {
    // State 0 shows two draws, each state 1 or state 2 at even odds, and keeps the cheaper; those two finish at 5 and 1.
    // Every state has one move, so no change of move ever costs the plan a second time.
    const one = [act(1, [1, 2], [0.5, 0.5]), act(5, [3], [1]), act(1, [3], [1])];
    // Before the first costing state 1 reads as the cheaper: the rule read there keeps the wrong one.
    const V = Float64Array.from([0, 1, 2, 0]);
    const keep = (): [number, number] => (V[1]! <= V[2]! ? [0.75, 0.25] : [0.25, 0.75]);
    const ok = solvePushForwardExactly({
      n: 4, isGoal: Uint8Array.from([0, 0, 0, 1]), finishCost: new Float64Array(4), canFinish: new Uint8Array(4).fill(1), V, deadline: Infinity,
      moves: {
        firstOf: (i) => i, countOf: (i) => (i < 3 ? 1 : 0), cost: (m) => one[m]!.cost, selfProb: () => 0, isRestart: () => false,
        offer: (m) => (m === 0 ? 2 : 1), len: (m) => one[m]!.to.length, to: (m, j) => one[m]!.to[j]!, prob: (m, j) => one[m]!.prob[j]!,
      },
      freeze: (_, w) => { w.set(keep()); return 0; },
      valueOf: (m) => one[m]!.cost + one[m]!.to.reduce((s, t, j) => s + (m === 0 ? keep()[j]! : 1) * V[t]!, 0),
    });
    expect(ok).toBe(true);
    // 1 + 0.25 · 5 + 0.75 · 1; the outdated rule reads 1 + 0.75 · 5 + 0.25 · 1 = 5.
    expect(V[0]).toBeCloseTo(3, 12);
  });

  it('is not costed again over rounding: the same rule, a value a hair above its fresh reading', () => {
    // The finish is read 1e-11 of itself lower than it was costed at, as a loop solved to a tolerance is.
    const one = [act(1, [1, 2], [0.5, 0.5]), act(5, [3], [1]), act(1, [3], [1])];
    const V = Float64Array.from([0, 5, 1, 0]);
    let rounds = 0;
    const ok = solvePushForwardExactly({
      n: 4, isGoal: Uint8Array.from([0, 0, 0, 1]), finishCost: new Float64Array(4), canFinish: new Uint8Array(4).fill(1), V, deadline: Infinity,
      moves: {
        firstOf: (i) => i, countOf: (i) => (i < 3 ? 1 : 0), cost: (m) => one[m]!.cost, selfProb: () => 0, isRestart: () => false,
        offer: (m) => (m === 0 ? 2 : 1), len: (m) => one[m]!.to.length, to: (m, j) => one[m]!.to[j]!, prob: (m, j) => one[m]!.prob[j]!,
      },
      freeze: (_, w) => { w.set([0.25, 0.75]); return 0; },
      valueOf: (m) => V[m]! * (m === 0 ? 1 - 1e-11 : 1),
      onRound: () => { rounds++; },
    });
    expect([ok, rounds, V[0]]).toEqual([true, 1, 3]);
  });
});
