import { describe, expect, it } from 'vitest';
import type { SolveResult } from '../lib/solve.ts';
import { isLockOrder, lockLost, lockSpent, roundParts } from './otherLocks.ts';

const r = (expectedCost: number, bound = 'exact', feasible = true): SolveResult => ({ markov: { expectedCost, bound, feasible } } as unknown as SolveResult);
const job = (order: string, i: number, alt?: true) => ({ order, i, spec: null, ...(alt ? { alt } : {}) });

describe('a further mod fracture first could lock', () => {
  const jobs = [job('prefixes', 0), job('lock:0', 0), job('lock:0', 1), job('lock:0', 2), job('lock:0', 2, true), job('lock:1', 0)];

  it('counts only its own finished steps, never a ceiling, a dead end or a step 2 able to start over', () => {
    const spent = (rs: (SolveResult | undefined)[], f = rs.map((x) => x !== undefined)) => lockSpent('lock:0', jobs, rs, f);
    expect(spent([r(100), r(3), r(4), undefined, r(50), r(1000)])).toBe(7);
    expect(spent([r(100), r(3), r(4, 'upper'), undefined, undefined, undefined])).toBe(3);
    expect(spent([r(100), r(3), r(Infinity, 'exact', false), undefined, undefined, undefined])).toBe(3);
    expect(spent([r(100), r(3), r(4), undefined, undefined, undefined], [true, true, false, false, false, false])).toBe(3);
  });

  it('is given up once it has spent what the best plan costs, never before a plan is known', () => {
    expect(lockLost(50, 50)).toBe(true);
    expect(lockLost(49, 50)).toBe(false);
    expect(lockLost(1e9, Infinity)).toBe(false);
    expect(lockLost(0, 0)).toBe(false);
  });

  it('is solved in parts: the quick steps, then the splits\' start-overs, then each lock\'s last step', () => {
    const list = [job('lock:0', 1), job('lock:0', 2), job('lock:1', 1), job('lock:1', 2), job('prefixes', 1, true)];
    expect(roundParts([0, 1, 2, 3, 4], list)).toEqual([[0, 2], [4], [1, 3]]);
    // A lock that is the only mod wanted on its side: step 1 is its last.
    expect(roundParts([0, 4], list)).toEqual([[4], [0]]);
    expect(isLockOrder('lock:1')).toBe(true);
    expect(isLockOrder('fracture')).toBe(false);
  });
});
