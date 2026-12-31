import { describe, it, expect } from 'vitest';
import { exactExalts, formatBoundedCost, formatChance, formatCost, formatCount, formatIn, formatOdds, percentOf, pickUnit, shareOfCrafts } from './currency.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';

// Real rates from a real sheet, so the thresholds are exercised against the actual economy rather
// than round numbers that flatter the code — but a FROZEN one, because this file asserts the exact
// string the ladder produces ("22.6K div") and the shipped sheet now refreshes daily. The economy
// this reads is real; it is simply always 2026-09-01's. See frozenPrices.ts.
const sheet = loadFrozenPrices();
const rates = { chaos: sheet.currency.chaos!, divine: sheet.currency.divine! };

describe('the unit ladder', () => {
  it('reads the real rates: a Divine is worth hundreds of Exalts', () => {
    expect(rates.chaos).toBeGreaterThan(1);
    expect(rates.divine).toBeGreaterThan(rates.chaos); // exalt < chaos < divine
  });

  // Players think in exalts for ordinary crafts. Switching at 1 Chaos (~33 ex) would render a 40-exalt
  // craft as "1.2 chaos" — finer, and worse.
  it('leaves ordinary costs in exalts', () => {
    for (const x of [0.5, 12, 300, 5_000, 10_000]) {
      expect(formatCost(x, rates)).toMatch(/ ex$/);
    }
  });

  it('escalates once the exalt figure stops being readable', () => {
    expect(formatCost(50_000, rates)).toMatch(/chaos$/);
    expect(formatCost(5_000_000, rates)).toMatch(/div$/);
  });

  // The case this was built for: a hopeless craft used to read as a wall of digits.
  it('turns a wall of digits into a quantity a player can picture', () => {
    expect(formatCost(8_219_067, rates)).toBe('22.6K div');
  });

  // The top of the ladder: past 10,000 divine no unit brings the figure back under the ceiling, and
  // that is where True expected cost lives on a long-shot craft. It read "6.8B div" — a suffix the
  // reader has to decode — before words started at a million.
  it('says a figure past the end of the ladder in words', () => {
    expect(formatCost(2.46e12, rates)).toMatch(/^[\d.,]+ billion div$/);
    expect(formatCost(2.46e12, rates)).not.toMatch(/[BMKT] div/);
    // …and the exact figure is never thrown away, only moved into the title.
    expect(exactExalts(8_219_067)).toContain('8,219,067');
  });

  it('picks the SMALLEST unit that reads, not simply the biggest', () => {
    // 50,000 ex is 1,497 chaos — under the ceiling, so chaos wins over divine's coarser 137.
    expect(pickUnit(50_000, rates).key).toBe('chaos');
    expect(pickUnit(5_000_000, rates).key).toBe('divine');
  });

  it('falls back to exalts when the sheet carries no rates', () => {
    expect(formatCost(8_219_067, undefined)).toMatch(/ ex$/);
    expect(formatCost(8_219_067, {})).toMatch(/ ex$/);
  });

  it('says ∞ rather than printing a non-number', () => {
    expect(formatCost(Infinity, rates)).toBe('∞');
    expect(exactExalts(Infinity)).toBe('unbounded');
  });
});

describe('rounding', () => {
  const ex = pickUnit(1, rates);

  // A budget typed as "30" must read back as "30 ex". Trailing zeros imply a precision nobody asked
  // for and cost the reader a glance.
  it('never invents trailing zeros', () => {
    expect(formatIn(ex, 30)).toBe('30 ex');
    expect(formatIn(ex, 5)).toBe('5 ex');
    expect(formatIn(ex, 1000)).toBe('1,000 ex');
  });

  it('keeps precision where the number is small enough to need it', () => {
    expect(formatIn(ex, 0.25)).toBe('0.25 ex');
    expect(formatIn(ex, 12.34)).toBe('12.3 ex');
  });

  // A cost above nothing never reads as nothing. Two decimals round anything under 0.005 to "0", and in a view
  // held in divine (one unit per view: the recipe library, a big craft's table) a cost of a few exalts is that
  // small: a 2 ex finish beside a 1,000-divine craft read "0 div", a free step that isn't.
  it('never rounds a cost above nothing down to "0"', () => {
    expect(formatIn(ex, 0.004)).toBe('0.004 ex');
    expect(formatIn(ex, 0.0049)).toBe('0.005 ex');
    expect(formatIn(ex, 0.00012)).toBe('0.0001 ex');
    const div = { key: 'divine' as const, label: 'div', perExalt: 500 };
    expect(formatIn(div, 2)).toBe('0.004 div');
    expect(formatIn(div, 5)).toBe('0.01 div'); // from 0.005 up, two decimals as before
    expect(formatIn(ex, 0)).toBe('0 ex'); // a real nothing stays "0"
    expect(formatBoundedCost('upper', 2, undefined, div)).toBe('≤ 0.004 div');
  });

  // A cost just under a boundary rounds up into the next form's range: 9,999.6 ex printed "10,000 ex" beside
  // "10K ex" for a cost a hair higher, and 999,960 printed "1M" beside "1 million". The form follows the number it prints.
  it('picks the form from the number it prints, not from the unrounded cost', () => {
    expect(formatIn(ex, 9_999.6)).toBe('10K ex');
    expect(formatIn(ex, 10_000)).toBe('10K ex');
    expect(formatIn(ex, 9_999.4)).toBe('9,999 ex');
    expect(formatIn(ex, 999_960)).toBe('1 million ex');
    expect(formatIn(ex, 1_000_000)).toBe('1 million ex');
    expect(formatIn(ex, 999_940)).toBe('999.9K ex');
    expect(formatIn(ex, 99.97)).toBe('100 ex');
  });

  // A cost can be negative: the Tablets tab's net cost once what lands on the way outsells the spend, and the price
  // it needs to sell for when those sales cover it. Every rule above was written for x > 0, so a negative one skipped
  // them all and printed two decimals at any size ("-5,432.1 ex" beside "5,432 ex", "-2,000,000 ex" beside
  // "2 million ex") and a tiny one as "-0 ex". It reads as the same cost with a minus sign.
  it('writes a negative cost as its size with a minus sign', () => {
    for (const x of [0.25, 12.34, 0.004, 5_432.1, 9_999.6, 25_000, 2_000_000]) {
      expect(formatIn(ex, -x)).toBe(`-${formatIn(ex, x)}`);
    }
    expect(formatIn(ex, -5_432.1)).toBe('-5,432 ex');
    expect(formatIn(ex, -0.001)).toBe('-0.001 ex');
    expect(formatIn(ex, -0)).toBe('0 ex');
  });

  // A whole view shares one unit so rows stay comparable — mixing "9,800 ex" with "300 chaos" in a
  // list whose purpose is comparison defeats the point.
  it('formats every value of a view in the unit chosen for it', () => {
    const unit = pickUnit(5_000_000, rates);
    expect(formatIn(unit, 5_000_000)).toMatch(/div$/);
    expect(formatIn(unit, 12)).toMatch(/div$/); // small sibling stays in the shared unit
  });
});

// ── Counts and chances ───────────────────────────────────────────────────────
// Same defect as the costs above, one quantity over: a true number in a form nobody can read. These
// asserted `fmtAttempts` in FrontierView.test before the formatter moved here.

describe('formatCount — readable at every scale', () => {
  it('keeps a decimal where one carries information', () => {
    expect(formatCount(1.6)).toBe('1.6');
    expect(formatCount(7.3)).toBe('7.3');
    expect(formatCount(999.4)).toBe('999.4');
  });

  it('groups the middle of the range instead of running the digits together', () => {
    expect(formatCount(2500)).toBe('2,500');
    expect(formatCount(730_000)).toBe('730,000');
  });

  // A count just under a boundary rounds up into the next form's range: 999.96 printed "1000.0" (a decimal and no
  // separator, the one count the decimal form ever showed at four digits) and 999,999.6 printed "1,000,000" beside
  // "1 million" for a count a hair higher.
  it('picks the form from the number it prints, not from the unrounded count', () => {
    expect(formatCount(999.96)).toBe('1,000');
    expect(formatCount(999_999.6)).toBe('1 million');
    expect(formatCount(999.94)).toBe('999.9');
    expect(formatCount(999_999.4)).toBe('999,999');
  });

  // Was "1050000000000.0 attempts" on the reported 6-mod T1 Wand, then "1.1e+12" once separators
  // stopped helping. An exponent is not a form a player reads; the word is.
  it('says the magnitude in words rather than an exponent', () => {
    expect(formatCount(1.05e12)).toBe('1.1 trillion');
    expect(formatCount(2.6e11)).toBe('260 billion');
    expect(formatCount(5.1e9)).toBe('5.1 billion');
    expect(formatCount(2.5e6)).toBe('2.5 million');
  });

  // Intl stops at "trillion" and lets the mantissa run, so grouping has to stay on above it.
  it('groups the mantissa where Intl runs out of words', () => {
    expect(formatCount(2.4728e15)).toBe('2,472.8 trillion');
  });

  it('says infinity rather than NaN', () => {
    expect(formatCount(Infinity)).toBe('∞');
  });
});

describe('formatChance — a percentage until a percentage stops reading', () => {
  it('stays a percentage while one can be read at a glance', () => {
    expect(formatChance(0.7037)).toBe('70.37%');
    expect(formatChance(0.004)).toBe('0.400%');
    expect(formatChance(0.0001)).toBe('0.010%');
  });

  // THE string this was built for. `toPrecision(2)` gives up below 1e-7 and emits "3.9e-10%" — the
  // form a 6-mod T1 Wand's chance per attempt actually rendered in.
  it('never emits an exponent', () => {
    expect(formatChance(3.9e-12)).toBe('1 in 256.4 billion');
    expect(formatChance(1.9e-7)).toBe('1 in 5.3 million');
    for (const p of [1e-3, 1e-5, 1e-8, 1e-11, 1e-14, 3.9e-12, 1.77e-7]) {
      expect(formatChance(p)).not.toMatch(/e[+-]/);
    }
  });

  // The form is picked from the number printed, not the unrounded chance: 0.99996% read "1.000%" beside a 1%
  // that read "1.00%", one more decimal for a chance a hair smaller.
  it('writes a chance a hair under 1% like 1%', () => {
    expect(formatChance(0.01)).toBe('1.00%');
    expect(formatChance(0.0099996)).toBe('1.00%');
    expect(formatChance(0.009994)).toBe('0.999%');
  });

  it('reciprocates without losing the value', () => {
    for (const p of [1e-5, 4.2e-7, 3.9e-12]) {
      const shown = Number(/1 in ([\d.,]+)/.exec(formatOdds(p))![1]!.replace(/,/g, ''));
      const scale = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
      const word = Object.keys(scale).find((w) => formatOdds(p).includes(w));
      const n = shown * (word ? scale[word as keyof typeof scale] : 1);
      expect(Math.abs(n - 1 / p) / (1 / p)).toBeLessThan(0.01);
    }
  });

  it('does not divide by zero', () => {
    expect(formatChance(0)).toBe('0%');
    expect(formatChance(-1)).toBe('0%');
  });
  // Craft along listed a long shot's "kept" outcome as "kept 100.00%" beside its own 0.004% hit: a chance the
  // item can still miss read as certain. Rounded DOWN near 1 instead; only float error from 1 is a sure thing.
  it('never rounds a chance that can still miss up to 100%', () => {
    expect(formatChance(0.99996)).toBe('99.99%');
    expect(formatChance(0.999999)).toBe('99.99%');
    expect(formatChance(0.99994)).toBe('99.99%');
    expect(formatChance(0.9876)).toBe('98.76%');
    expect(formatChance(1)).toBe('100.00%');
    expect(formatChance(0.1 + 0.2 + 0.7 - 1e-15)).toBe('100.00%');
  });
});

describe('percentOf — a percentage that never rounds up to a sure thing', () => {
  it('rounds as toFixed does away from 100', () => {
    expect(percentOf(0.7037, 0)).toBe('70');
    expect(percentOf(0.125, 1)).toBe('12.5');
    expect(percentOf(0.994, 0)).toBe('99');
  });

  it('rounds down when rounding would reach 100 for a chance under 1', () => {
    expect(percentOf(0.996, 0)).toBe('99');
    expect(percentOf(0.9996, 1)).toBe('99.9');
    expect(percentOf(0.99999, 2)).toBe('99.99');
    expect(percentOf(1, 0)).toBe('100');
    expect(percentOf(1 - 1e-12, 1)).toBe('100.0');
  });
});

describe('shareOfCrafts — how often something happened in the played-out crafts, never 0% or 100% unless it is', () => {
  it('reads a whole percent', () => {
    expect(shareOfCrafts(0.23)).toBe('23%');
    expect(shareOfCrafts(0.5)).toBe('50%');
    expect(shareOfCrafts(0.006)).toBe('1%');
  });

  it('says "under 1%" for something seen in a few crafts, not "0%"', () => {
    expect(shareOfCrafts(2 / 4000)).toBe('under 1%');
    expect(shareOfCrafts(0.0049)).toBe('under 1%');
    expect(shareOfCrafts(0)).toBe('0%');
  });

  it('does not round a share that missed some crafts up to 100%', () => {
    expect(shareOfCrafts(3997 / 4000)).toBe('99%');
    expect(shareOfCrafts(1)).toBe('100%');
  });
});
