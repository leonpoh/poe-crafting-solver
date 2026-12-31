// "Within budget": how often a craft finishes for a given amount, read off the played-out costs.
//
// Each step's replay gives what one craft cost as 101 percentiles (0th–100th). A step's cost is taken as
// 100 equally likely values, the midpoints between neighbouring percentiles, and the steps of a craft are
// added as if independent. That is an approximation (step 2's playout starts from a clean Rare, not from
// every way step 1 can end), so the page shows these numbers as estimates.
import { EN_T, type Translator } from '../lib/i18n.ts';

/** 100 equally likely costs from 101 percentiles; null when the list isn't a full set of percentiles. */
function samplesOf(percentiles: readonly number[]): number[] | null {
  if (percentiles.length !== 101 || percentiles.some((x) => !Number.isFinite(x))) return null;
  const out: number[] = [];
  for (let i = 0; i < 100; i++) out.push((percentiles[i]! + percentiles[i + 1]!) / 2);
  return out;
}

/** Back down to 100 equally likely values: the middle of each hundredth of a sorted list. */
function thin(sorted: readonly number[]): number[] {
  if (sorted.length <= 100) return [...sorted];
  const out: number[] = [];
  for (let i = 0; i < 100; i++) out.push(sorted[Math.floor(((i + 0.5) * sorted.length) / 100)]!);
  return out;
}

/**
 * What the whole craft costs, as up to 100 equally likely values (sorted), from each step's percentiles
 * plus a fixed amount (the first base). Null when any step has no full set of percentiles.
 */
export function craftCosts(steps: readonly (readonly number[])[], fixed = 0): number[] | null {
  if (steps.length === 0) return null;
  let acc = [fixed];
  for (const p of steps) {
    const s = samplesOf(p);
    if (!s) return null;
    const next: number[] = [];
    for (const a of acc) for (const b of s) next.push(a + b);
    next.sort((x, y) => x - y);
    acc = thin(next);
  }
  return acc;
}

/** The share of crafts that finish for `budget` or less. */
export function chanceWithin(costs: readonly number[], budget: number): number {
  if (costs.length === 0) return 0;
  return costs.filter((c) => c <= budget).length / costs.length;
}

/** The amount that `share` of crafts finish within (0.9 → nine in ten). */
export function budgetFor(costs: readonly number[], share: number): number {
  if (costs.length === 0) return NaN;
  const i = Math.min(costs.length - 1, Math.max(0, Math.ceil(share * costs.length) - 1));
  return costs[i]!;
}

/** "7 in 10", "fewer than 1 in 10", "almost every time". */
export function inTen(share: number, T: Translator = EN_T): string {
  if (share >= 0.995) return T.t('odds.almostAlways');
  if (share < 0.05) return T.t('odds.under20');
  if (share < 0.1) return T.t('odds.under10');
  // Never rounded UP to ten in ten: a budget 95–99 crafts in 100 fit still falls short, and "10 times in 10"
  // reads as every time. Only "almost every time" (above) is that; below it the count stops at 9.
  return T.tp('odds.inTen', Math.min(9, Math.round(share * 10)));
}
