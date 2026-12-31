import { describe, it, expect } from 'vitest';
import { blockedLowOf, bumpLow, flagLowOf, lowAt, tracksBlocked, withBlockedLow, withFlagLow } from './markovState.ts';

/**
 * A `LowCode` packs the junk level buckets in base-8 digits (markovState.ts). Its digits are read from a table of
 * powers of 8 since 2026-12-03, a speed-up that must spell every state exactly as `8 ** n` did: these are the
 * same helpers written with `8 ** n`, compared bit for bit over every digit a code can have.
 */
const digitAt = (lo: number, d: number): number => Math.floor(lo / d) % 8;
const setDigit = (lo: number, d: number, b: number, k: number): number => lo - digitAt(lo, d) * d + (b >= 0 && b < k ? (b + 1) * d : 0);
const ref = {
  lowAt: (lo: number, k: number, side: 0 | 1, b: number) => Math.floor(lo / 8 ** (side * k + b)) % 8,
  bumpLow: (lo: number, k: number, side: 0 | 1, b: number, d: 1 | -1) => lo + d * 8 ** (side * k + b),
  withFlagLow: (lo: number, k: number, b: number) => setDigit(lo, 8 ** (2 * k), b, k),
  flagLowOf: (lo: number, k: number) => digitAt(lo, 8 ** (2 * k)) - 1,
  withBlockedLow: (lo: number, k: number, i: number, b: number) => setDigit(lo, 8 ** (2 * k + 1 + i), b, k),
  blockedLowOf: (lo: number, k: number, i: number) => digitAt(lo, 8 ** (2 * k + 1 + i)) - 1,
};
const SIDES = ['prefix', 'suffix'] as const;

describe('a LowCode reads and writes its digits as 8 ** n did', () => {
  it('on every digit of every code width, the largest codes included', () => {
    let checked = 0;
    for (let k = 1; k < 8; k++) {
      // The positions a code can track (`tracksBlocked`), and a code with every digit at 7 (the largest).
      const n = 17 - (2 * k + 1);
      expect(tracksBlocked(k, n)).toBe(true);
      const top = 8 ** (2 * k + 1 + n) - 1;
      for (const lo of [0, 1, 4_681, 123_456_789, top, Math.floor(top / 3)]) {
        for (let b = -1; b < k; b++) {
          expect(withFlagLow(lo, k, b)).toBe(ref.withFlagLow(lo, k, b));
          for (let i = 0; i < n; i++) expect(withBlockedLow(lo, k, i, b)).toBe(ref.withBlockedLow(lo, k, i, b));
        }
        expect(flagLowOf(lo, k)).toBe(ref.flagLowOf(lo, k));
        for (let i = 0; i < n; i++) expect(blockedLowOf(lo, k, i)).toBe(ref.blockedLowOf(lo, k, i));
        for (const side of [0, 1] as const) {
          for (let b = 0; b < k; b++) {
            expect(lowAt(lo, k, SIDES[side], b)).toBe(ref.lowAt(lo, k, side, b));
            expect(bumpLow(lo, k, SIDES[side], b, 1)).toBe(ref.bumpLow(lo, k, side, b, 1));
            expect(bumpLow(lo, k, SIDES[side], b, -1)).toBe(ref.bumpLow(lo, k, side, b, -1));
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
});
