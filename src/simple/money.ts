// The simple page's costs as a player reads them (SimpleApp.tsx `money`), all in the results' one unit.
import type { Rates } from '../lib/currency.ts';

/**
 * `x` with two decimals under 1 (when `small`), one under 10, none from there. Each form is chosen by the number it
 * prints, not the unrounded value: 9.96 would otherwise print "10.0" beside "10" for a value a hair higher, and
 * 0.998 "1.00" beside "1.0".
 */
function amount(x: number, small: boolean): string {
  const two = x.toFixed(2);
  if (small && Number(two) < 1) return two;
  const one = x.toFixed(1);
  if (Number(one) < 10) return one;
  return Math.round(x).toLocaleString('en');
}

/** A cost in exalts, written in divines when the results are (`inDivine`) and it is at least a hundredth of one. */
export function moneyWords(exalts: number, rates: Rates, inDivine: boolean): string {
  if (!Number.isFinite(exalts)) return 'no limit';
  const div = rates.divine;
  if (div && inDivine && exalts >= div / 100) return `${amount(exalts / div, true)} div`;
  return `${amount(exalts, false)} ex`;
}

/**
 * Costs read side by side (a part's average, and what half and 9 in 10 of its crafts stay under), all in one unit: a part
 * read "about 6.5 ex on average; half under 0.01 div" (2026-12-29). In exalts as soon as one is too small for divines.
 */
export function moneyTogether(exalts: readonly number[], rates: Rates, inDivine: boolean): string[] {
  const div = rates.divine;
  const fits = !!div && inDivine && exalts.every((x) => x >= div / 100);
  return exalts.map((x) => moneyWords(x, rates, fits));
}
