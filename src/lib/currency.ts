// How a cost is written down. One module, because there were four separate formatters — FrontierView,
// PolicyGraph, ItemActions and two inline `.toFixed(n) + ' ex'` sites — and they had already drifted
// apart on rounding. Duplicated formatting is a milder version of the mistake that let the D8 pricing
// bug hide, and it is the reason the unit ladder below could not simply be added in one place.
//
// Everything the optimizer produces is in EXALT-EQUIVALENTS, and that is the right internal unit: it
// is the small one, so no precision is lost. It is the wrong unit to READ once the numbers get big.
// "8,219,067 ex" is a wall of digits; the same figure as Divine Orbs is a quantity a player can picture.

/** Exchange rates from the price sheet, in exalts per unit. Absent ⇒ no ladder, everything in exalts. */
export interface Rates {
  readonly chaos?: number;
  readonly divine?: number;
}

export interface CostUnit {
  readonly key: 'exalt' | 'chaos' | 'divine';
  /** Short label shown after the number. */
  readonly label: string;
  /** Exalts per one of these. */
  readonly perExalt: number;
}

const EXALT: CostUnit = { key: 'exalt', label: 'ex', perExalt: 1 };

/**
 * Escalate only once the exalt figure stops being readable at a glance.
 *
 * Players think in exalts for ordinary crafts, so switching at 1 Chaos (≈33 ex) would make a 40-exalt
 * craft read as "1.2 chaos" — technically finer, practically worse. Five digits is where scanning a
 * column of numbers breaks down, so that is the line.
 */
const ESCALATE_ABOVE = 10_000;

/**
 * Choose ONE unit for a whole view, from its largest value.
 *
 * Per-value choice would be a mistake here: a cost↔probability frontier is read by comparing rows, and
 * "9,800 ex" sitting next to "300 chaos" makes the reader do the conversion the app exists to avoid.
 * Pass the biggest number the view will show — usually a max over the rows plus the budget.
 */
export function pickUnit(maxExalts: number, rates?: Rates): CostUnit {
  if (!Number.isFinite(maxExalts) || maxExalts <= ESCALATE_ABOVE) return EXALT;
  const ladder: CostUnit[] = [
    ...(rates?.chaos ? [{ key: 'chaos' as const, label: 'chaos', perExalt: rates.chaos }] : []),
    ...(rates?.divine ? [{ key: 'divine' as const, label: 'div', perExalt: rates.divine }] : []),
  ].sort((a, b) => a.perExalt - b.perExalt);
  // The smallest unit that brings the number under the ceiling — the finest granularity that reads.
  return ladder.find((u) => maxExalts / u.perExalt <= ESCALATE_ABOVE) ?? ladder.at(-1) ?? EXALT;
}

/**
 * The units a player can TYPE a price in: exalts always, Chaos and Divine Orbs when the sheet has their
 * rate. Smallest first. Unlike `pickUnit` this is the player's choice — a tablet listed at "20 div" is
 * typed as 20 div, not converted by hand.
 */
export function priceUnits(rates?: Rates): CostUnit[] {
  return [
    EXALT,
    ...(rates?.chaos ? [{ key: 'chaos' as const, label: 'chaos', perExalt: rates.chaos }] : []),
    ...(rates?.divine ? [{ key: 'divine' as const, label: 'div', perExalt: rates.divine }] : []),
  ].sort((a, b) => a.perExalt - b.perExalt);
}

/**
 * A magnitude said in words: "6.1 billion", "2,472.8 trillion".
 *
 * The top of the ladder still overflows — 10,000 divine is where `pickUnit` runs out of units, and a
 * long-shot craft's total sits far above it. Past that the choice is how to write a number nobody can
 * hold in their head, and the options are not equal: "6.1B" makes the reader decode a suffix, and
 * `toExponential` ("6.1e+9") makes them count an exponent. The word is the one form that needs
 * neither. Grouping matters at the very top, where Intl stops at "trillion" and lets the mantissa
 * grow: "2472.8 trillion" against "2,472.8 trillion".
 */
const magnitude = (x: number): string => new Intl.NumberFormat('en', {
  notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 1, useGrouping: true,
}).format(x);

/**
 * Rounding that keeps small numbers precise and big ones legible — and never adds trailing zeros.
 * A budget the user typed as "30" must read back as "30 ex", not "30.0 ex": digits that carry no
 * information still cost the reader a glance, and here they'd imply a precision nobody asked for.
 *
 * Words start at a million and not below, which is measured rather than chosen: "8.2 thousand ex"
 * loses to "8,219 ex" and "1 thousand chaos" loses to "1,000 chaos", so separators own the middle of
 * the range and words own only the part where separators have stopped helping.
 */
function round(x: number): string {
  // A negative cost (the Tablets tab's net cost once sales on the way outsell the spend) is its size with a minus
  // sign: every rule below is written for a positive number, and a negative one skipped them all.
  if (x < 0) return `-${round(-x)}`;
  // Each form is chosen by the number it prints, not the unrounded value: 9,999.6 would otherwise print "10,000" beside
  // "10K" for a value a hair higher, and 999,960 "1M" beside "1 million". Compact rounds to one decimal of thousands,
  // so from 999,950 it prints a million.
  if (x >= 999_950) return magnitude(x);
  if (Math.round(x) >= 10_000) return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(x);
  if (x >= 100) return Math.round(x).toLocaleString('en');
  // Under what two decimals can show, one significant digit: a cost above nothing never reads "0". In a view held in
  // divine a few exalts are this small, and "0 div" said a step that costs something was free.
  if (x > 0 && x < 0.005) return x.toLocaleString('en', { maximumSignificantDigits: 1 });
  const dp = x >= 10 ? 1 : 2;
  return Number(x.toFixed(dp)).toLocaleString('en', { maximumFractionDigits: dp });
}

/** Format one cost in the view's chosen unit. */
export function formatIn(unit: CostUnit, exalts: number): string {
  if (!Number.isFinite(exalts)) return '∞';
  return `${round(exalts / unit.perExalt)} ${unit.label}`;
}

/**
 * The exact exalt figure, for a `title`. Converting to a bigger unit rounds, and rounding hides — so
 * the precise number stays one hover away rather than being thrown out.
 */
export function exactExalts(exalts: number): string {
  if (!Number.isFinite(exalts)) return 'unbounded';
  return `${exalts.toLocaleString('en', { maximumFractionDigits: 2 })} exalt-equivalents`;
}

/** Convenience for a single number with no sibling values to stay comparable with. */
export function formatCost(exalts: number, rates?: Rates): string {
  return formatIn(pickUnit(exalts, rates), exalts);
}

/**
 * A cost the solver could only bracket, rendered with the inequality that says which way.
 *
 * The sign is not decoration, and it is not derivable from "did it converge": a push-forward solve
 * 0-initialises and CLIMBS, so truncating it leaves a floor, while a from-white solve seeds from a
 * proper policy's value and DESCENDS, so truncating it leaves a ceiling. Print the wrong one and a
 * conservative bracket becomes a confident understatement of what a craft costs — so the direction
 * comes from the solver (`EngineMarkovResult.bound`) and is never inferred here.
 */
export function formatBoundedCost(bound: 'exact' | 'lower' | 'upper', exalts: number, rates?: Rates, unit?: CostUnit): string {
  // `unit`: a view that holds its costs in one unit (`pickUnit`'s rule, chosen by the caller), e.g. the recipe library's divine.
  const n = unit ? formatIn(unit, exalts) : formatCost(exalts, rates);
  return bound === 'exact' ? n : bound === 'lower' ? `≥ ${n}` : `≤ ${n}`;
}

// ── Counts and chances ───────────────────────────────────────────────────────
// Not currency, but the same problem and therefore the same module: a true number written in a form
// nobody can read. These lived as four near-copies across FrontierView, ItemActions, AlternativesView
// and PolicyGraph, which had already drifted on rounding — the exact history recorded at the top of
// this file for the cost formatters, replayed one concern over.

/**
 * A count at any scale — "1.6", "2,500", "5.1 billion".
 *
 * A decimal below a thousand, where one still carries information; separators through the middle;
 * words above a million, where they stop helping. The form this replaces was `toExponential`, which
 * printed a long-shot craft's attempt count as **"5.1e+9"**: correct, compact, and addressed to a
 * spreadsheet rather than a player.
 */
export function formatCount(n: number): string {
  if (!Number.isFinite(n)) return '∞';
  // Each form is chosen by the number it prints, not the unrounded count: 999.96 would otherwise print "1000.0"
  // and 999,999.6 "1,000,000", each beside the next form for a count a hair higher.
  const tenths = n.toFixed(1);
  if (Number(tenths) < 1000) return tenths;
  const whole = Math.round(n);
  if (whole < 1e6) return whole.toLocaleString('en');
  return magnitude(n);
}

/**
 * A chance as the odds a player would quote it at: "1 in 5.3 million".
 *
 * Below a hundredth of a percent the percentage form stops being read and starts being counted —
 * "0.000019%" is decoded by counting zeros, and `toPrecision` gives up entirely under 1e-7 and emits
 * "3.9e-10%". Reciprocating loses nothing (the two forms carry identical information) and lands on
 * the idiom the game's own drop rates are already discussed in.
 */
export function formatOdds(p: number): string {
  return `1 in ${formatCount(1 / p)}`;
}

/** How far under 1 a chance may sit and still be a sure thing (float error from summing outcomes). */
const SURE_EPS = 1e-9;

/**
 * A chance as a percentage to `dp` decimals, without the "%": toFixed's rounding, except that a chance under 1
 * never rounds UP to 100. Craft along listed a long shot's "kept" outcome as "kept 100.00%" beside its own
 * 0.004% hit, a result the item can still miss written as certain; it reads "99.99%" now. Within float error
 * of 1 is a sure thing. The simple page's `chanceWords` keeps the same rule.
 */
export function percentOf(p: number, dp: number): string {
  const shown = (p * 100).toFixed(dp);
  if (p >= 1 - SURE_EPS || Number(shown) < 100) return shown;
  const scale = 10 ** dp;
  return (Math.floor(p * 100 * scale) / scale).toFixed(dp);
}

/**
 * How often something happened in the played-out crafts, as a whole percent with its "%": "23%". A share above
 * 0 never reads "0%" (a jackpot seen in 2 of 4,000 crafts read "turns up in 0% of crafts", as if it never
 * does): it reads "under 1%". A share under 1 never reads "100%" (`percentOf`).
 */
export function shareOfCrafts(p: number): string {
  if (p > 0 && p < 0.005) return 'under 1%';
  return `${percentOf(p, 0)}%`;
}

/** Where a percentage stops being legible and `formatChance` hands over to `formatOdds`. */
const ODDS_BELOW_PCT = 0.01;

/**
 * A success chance, at whatever scale it happens to be.
 *
 * Shared so that the Lab's screen-reader announcement cannot drift from the panel it describes: it
 * had its own `toFixed(1)` and read "Best value: 0.0% per attempt" for the 0.0000063% the frontier
 * was showing three lines below — a plan the app had just called achievable, announced as impossible.
 */
export function formatChance(p: number): string {
  const pct = p * 100;
  // The form is picked from the number it prints: 0.99996% read "1.000%" beside a 1% that read "1.00%".
  if (Number(pct.toFixed(3)) >= 1) return `${percentOf(p, 2)}%`;
  if (pct >= ODDS_BELOW_PCT) return `${pct.toFixed(3)}%`;
  if (p <= 0) return '0%';
  return formatOdds(p);
}
