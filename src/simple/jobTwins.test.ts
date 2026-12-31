import { describe, expect, it } from 'vitest';
import { twinFinder } from './jobTwins.ts';

describe('twinFinder', () => {
  it('pairs jobs asking the same step', () => {
    const jobs = ['a', 'b', 'a'];
    const twinsOf = twinFinder(jobs, (j) => j);
    expect(twinsOf(0)).toEqual([2]);
    expect(twinsOf(1)).toEqual([]);
  });

  it('reads jobs added after it was made by their own keys (the second round)', () => {
    const jobs = ['pre-1', 'pre-2', 'suf-1', 'suf-2'];
    const twinsOf = twinFinder(jobs, (j) => j);
    expect(twinsOf(0)).toEqual([]);
    // The second round: each order's step 2 that can start over, two different steps.
    jobs.push('pre-2-restart', 'suf-2-restart');
    expect(twinsOf(4)).toEqual([]);
    expect(twinsOf(5)).toEqual([]);
    jobs.push('pre-2-restart');
    expect(twinsOf(4)).toEqual([6]);
  });

  it('reads a job put in the place of another by its own key', () => {
    const jobs = [{ asks: 'a' }, { asks: 'b' }];
    const twinsOf = twinFinder(jobs, (j) => j.asks);
    expect(twinsOf(0)).toEqual([]);
    jobs[1] = { asks: 'a' };
    expect(twinsOf(0)).toEqual([1]);
  });
});
