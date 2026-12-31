import { describe, it, expect } from 'vitest';
import type { McAction } from './markovActions.ts';
import { foldBucket } from './markovFold.ts';
import type { Dist, StateKey } from './markovState.ts';

/**
 * `foldBucket` decides which moves `pusher` compares (markovActions.ts): two moves whose outcome signatures are
 * equal must always share a bucket, or a dearer spelling of one move would reach the solver beside the cheap one.
 * markovActionDedupe.test.ts checks the fold is complete on a whole Wand lattice; this pins the bucket's own
 * promise, including the cases no shipped lattice happens to exercise.
 */
const exalt: McAction = { currency: 'exalt', strength: 'base' };
const restart: McAction = { currency: 'restart', cost: 0 };
const dist = (entries: readonly (readonly [string, number])[]): Dist => new Map(entries.map(([k, p]) => [k as StateKey, p]));

describe('a move\'s fold bucket', () => {
  it('reads no order: the same outcomes listed in another order share a bucket', () => {
    // Summed as floats these differ by order: (0.1 + 0.2) + 0.3 is 0.6000000000000001, (0.3 + 0.2) + 0.1 is 0.6.
    const a = dist([['1:0:0:0:0:2', 0.1], ['2:0:0:0:0:2', 0.2], ['3:0:0:0:0:2', 0.3]]);
    const b = dist([['3:0:0:0:0:2', 0.3], ['2:0:0:0:0:2', 0.2], ['1:0:0:0:0:2', 0.1]]);
    expect(foldBucket(exalt, a, 1, false, 0)).toBe(foldBucket(exalt, b, 1, false, 0));
  });

  it('reads odds as the signature spells them: 0 and -0 are one', () => {
    const a = dist([['1:0:0:0:0:2', 0], ['2:0:0:0:0:2', 1]]);
    const b = dist([['1:0:0:0:0:2', -0], ['2:0:0:0:0:2', 1]]);
    expect(foldBucket(exalt, a, 1, false, 0)).toBe(foldBucket(exalt, b, 1, false, 0));
  });

  it('keeps apart what the signature keeps apart', () => {
    const d = dist([['1:0:0:0:0:2', 0.25], ['2:0:0:0:0:2', 0.75]]);
    const base = foldBucket(exalt, d, 1, false, 0);
    expect(foldBucket(restart, d, 1, false, 0)).not.toBe(base); // a restart never folds (phase A skips it)
    expect(foldBucket(exalt, d, 3, false, 0)).not.toBe(base); // an offer of three is another move
    expect(foldBucket(exalt, d, 1, true, 0)).not.toBe(base); // so is one with a reroll
    expect(foldBucket(exalt, d, 1, false, 7)).not.toBe(base); // and a draw without repeats
    expect(foldBucket(exalt, dist([['1:0:0:0:0:2', 0.25], ['2:0:0:0:0:2', 0.5], ['3:0:0:0:0:2', 0.25]]), 1, false, 0)).not.toBe(base);
  });
});
