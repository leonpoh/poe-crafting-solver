import { describe, it, expect, vi } from 'vitest';
import { readLiveCosts } from './recipePrices.ts';
import { servedToday } from './todayPlan.ts';
import { stageKey, type SharedStage } from './sharePlan.ts';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';

describe('the server\'s recipe costs, read from untrusted JSON', () => {
  it('keeps a well-formed grade and drops anything else, never throwing', () => {
    const ok = { cost: 12, bound: 'exact', pricesOf: '2026-11-24', divine: 400 };
    const got = readLiveCosts({ grades: {
      'a/t1': ok, 'a/t12': { ...ok, cost: -1 }, 'a/t14': { ...ok, bound: 'about' }, 'b/t1': { ...ok, pricesOf: 'today' },
      'b/t12': { ...ok, divine: 0 }, 'b/t14': null, 'c/t1': { ...ok, cost: 'x' },
    } });
    expect([...got]).toEqual([['a/t1', ok]]);
    for (const junk of [null, 7, 'x', { grades: [] }, { grades: null }, {}]) expect(readLiveCosts(junk).size).toBe(0);
  });
});

describe('a saved plan opened at today\'s prices (todayPlan.ts)', () => {
  const req = (n: number) => ({ kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: `m${n}`, tierDisplay: 1 }] }) as unknown as SolveRequest;
  const result = (c: number) => ({ kind: 'lab', markov: { bound: 'exact', expectedCost: c } }) as unknown as SolveResult;
  const stages: SharedStage[] = [{ req: req(1), result: result(10) }, { req: req(2), result: result(20) }];

  it('takes today\'s answer to every step when each one has one', async () => {
    const look = vi.fn((r: SolveRequest) => Promise.resolve({ result: result(r === stages[0]!.req ? 7 : 9), here: false }));
    const got = await servedToday(stages, look);
    expect(got?.get(stageKey(stages[0]!.req))?.result.markov.expectedCost).toBe(7);
    expect(got?.get(stageKey(stages[1]!.req))?.result.markov.expectedCost).toBe(9);
  });

  it('takes none of them when any step has no answer today: the plan is shown as saved, never on two sheets', async () => {
    const look = vi.fn((r: SolveRequest) => Promise.resolve(r === stages[0]!.req ? { result: result(7), here: false } : null));
    expect(await servedToday(stages, look)).toBeNull();
    expect(await servedToday(stages, () => Promise.reject(new Error('offline')))).toBeNull();
  });
});
