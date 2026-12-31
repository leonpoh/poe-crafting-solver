import { describe, expect, it } from 'vitest';
import { budgetFor, chanceWithin, craftCosts, inTen } from './budget.ts';

/** Percentiles of a cost spread evenly from lo to hi. */
const even = (lo: number, hi: number): number[] => Array.from({ length: 101 }, (_, i) => lo + ((hi - lo) * i) / 100);

describe('budget', () => {
  it('reads one step off its percentiles', () => {
    const c = craftCosts([even(0, 100)])!;
    expect(c).toHaveLength(100);
    expect(chanceWithin(c, 50)).toBeCloseTo(0.5, 2);
    expect(chanceWithin(c, 1000)).toBe(1);
    expect(chanceWithin(c, -1)).toBe(0);
    expect(budgetFor(c, 0.9)).toBeCloseTo(89.5, 1);
  });

  it('adds the fixed first base to every craft', () => {
    const c = craftCosts([even(0, 100)], 10)!;
    expect(c[0]).toBeCloseTo(10.5, 6);
    expect(chanceWithin(c, 60)).toBeCloseTo(0.5, 2);
  });

  it('adds two steps: the median of the sum sits near the sum of the medians', () => {
    const c = craftCosts([even(0, 100), even(0, 100)])!;
    expect(c).toHaveLength(100);
    expect(budgetFor(c, 0.5)).toBeGreaterThan(90);
    expect(budgetFor(c, 0.5)).toBeLessThan(110);
    // Two independent steps rarely both go badly: 9 in 10 needs less than the two 90th percentiles added.
    expect(budgetFor(c, 0.9)).toBeLessThan(2 * 90);
  });

  it('gives up without a full set of percentiles', () => {
    expect(craftCosts([[1, 2, 3]])).toBeNull();
    expect(craftCosts([])).toBeNull();
    expect(craftCosts([even(0, 10).map((x, i) => (i === 5 ? Infinity : x))])).toBeNull();
  });

  it('says a share in words', () => {
    expect(inTen(0.7)).toBe('about 7 times in 10');
    expect(inTen(0.12)).toBe('about 1 time in 10');
    expect(inTen(0.07)).toBe('fewer than 1 time in 10');
    expect(inTen(0.999)).toBe('almost every time');
  });

  it('never rounds a budget that can still fall short up to "10 times in 10"', () => {
    // 95–99 crafts in 100 finishing is not every craft: rounded to tenths it read "about 10 times in 10",
    // beside a budget that still fails up to 1 craft in 20. Only a budget every played craft fits says
    // "almost every time"; below that the count stops at 9.
    for (const share of [0.95, 0.96, 0.98, 0.99]) expect(inTen(share)).toBe('about 9 times in 10');
    expect(inTen(0.94)).toBe('about 9 times in 10');
    expect(inTen(1)).toBe('almost every time');
  });
});
