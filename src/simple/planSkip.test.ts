import { describe, it, expect } from 'vitest';
import type { SolveResult } from '../lib/solve.ts';
import { beaten, bestBesides, spentSoFar, type TotalOf } from './planSkip.ts';

const res = (cost: number, bound: 'exact' | 'lower' | 'upper' = 'exact'): SolveResult =>
  ({ markov: { expectedCost: cost, bound, feasible: true, applicable: true } }) as unknown as SolveResult;
const totalOf: TotalOf = (_o, stages) => ({
  cost: stages.reduce((a, s) => a + s.result.markov.expectedCost, 0),
  floor: stages.some((s) => s.result.markov.bound === 'lower'),
});
// Suffixes first: step 1 back at 20,000, step 2 still solving. Rune last: three steps, 4,000 in all.
const jobs = [
  { order: 'suffixes', i: 0, spec: {} }, { order: 'suffixes', i: 1, spec: {} },
  { order: 'runeLast', i: 0, spec: {} }, { order: 'runeLast', i: 1, spec: {} }, { order: 'runeLast', i: 2, spec: {} },
];
const orders = ['runeLast', 'suffixes'];

describe('stopping a plan that can no longer be the cheapest', () => {
  it('stops one whose finished steps already cost another finished plan’s total', () => {
    const results = [res(20000), undefined, res(300), res(3000), res(700)];
    const finals = [true, false, true, true, true];
    expect(spentSoFar('suffixes', jobs, results, finals)).toBe(20000);
    expect(bestBesides('suffixes', orders, jobs, results, finals, totalOf)).toBe(4000);
    expect(beaten('suffixes', orders, jobs, results, finals, totalOf)).toBe(true);
    expect(beaten('runeLast', orders, jobs, results, finals, totalOf)).toBe(false);
  });

  it('waits while no other plan is finished, or the other is only a floor', () => {
    const finals = [true, false, true, true, false];
    expect(beaten('suffixes', orders, jobs, [res(20000), undefined, res(300), res(3000), undefined], finals, totalOf)).toBe(false);
    const floor = [res(20000), undefined, res(300), res(3000), res(700, 'lower')];
    expect(beaten('suffixes', orders, jobs, floor, [true, false, true, true, true], totalOf)).toBe(false);
  });

  it('never counts the last step, which carry and the second round can re-price, nor a ceiling', () => {
    // Rune last's step 3 back at 90,000 and suffixes first done at 25,000: only steps 1 and 2 (3,300) count as spent.
    const results = [res(20000), res(5000), res(300), res(3000), res(90000)];
    const finals = [true, true, true, true, true];
    expect(spentSoFar('runeLast', jobs, results, finals)).toBe(3300);
    expect(beaten('runeLast', orders, jobs, results, finals, totalOf)).toBe(false);
    // A ceiling can be above the step's true cost: it is no proof the plan lost.
    expect(spentSoFar('suffixes', jobs, [res(20000, 'upper'), undefined, res(300), res(3000), res(700)], [true, false, true, true, true])).toBe(0);
  });

  it('ignores a step 2 able to start over (round two) when counting a plan', () => {
    const withAlt = [...jobs, { order: 'suffixes', i: 1, spec: {}, alt: true as const }];
    const results = [res(20000), undefined, res(300), res(3000), res(700), res(1)];
    expect(spentSoFar('suffixes', withAlt, results, [true, false, true, true, true, true])).toBe(20000);
  });

  it('counts only the first of a rune socketed last: its middle step is carried too, and can then cost less', () => {
    const order = 'runeLastPrefixes';
    const three = [0, 1, 2].map((i) => ({ order, i, spec: {} }));
    expect(spentSoFar(order, three, [res(300), res(3000), undefined], [true, true, false])).toBe(300);
  });
});
