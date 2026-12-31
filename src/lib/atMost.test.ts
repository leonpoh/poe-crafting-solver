import { describe, expect, it } from 'vitest';
import { atMost } from './atMost.ts';

describe('atMost', () => {
  it('runs no more than its limit at once, in order, a failed job letting the next in', async () => {
    const inTurn = atMost(() => 2);
    let now = 0;
    let most = 0;
    const started: number[] = [];
    const job = (k: number) => inTurn(async () => {
      started.push(k);
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 2));
      now--;
      if (k === 1) throw new Error('failed');
      return k;
    });
    const got = await Promise.allSettled([0, 1, 2, 3, 4, 5].map(job));
    expect(most).toBe(2);
    expect(started).toEqual([0, 1, 2, 3, 4, 5]);
    expect(got.map((g) => g.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled', 'fulfilled']);
    expect(await job(9)).toBe(9);
  });
});
