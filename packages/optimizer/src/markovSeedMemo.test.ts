import { describe, it, expect } from 'vitest';
import { SeedMemo } from './markovSeedMemo.ts';
import { sameOutcomes } from './markovFold.ts';
import type { Dist } from './markovState.ts';

describe('SeedMemo — a build\'s guessed plan, kept for its next solve', () => {
  const flags = (...b: number[]): Uint8Array => Uint8Array.from(b);
  it('gives the kept guess again, as a copy, only for the same seed and the same flags', () => {
    const memo = new SeedMemo<object>();
    const seed = {};
    let made = 0;
    const make = (): Int32Array => { made++; return Int32Array.from([made, 2, 3]); };
    const a = memo.guess(seed, flags(1, 0, 0), flags(1, 1, 0), make);
    expect([...a]).toEqual([1, 2, 3]);
    a[1] = 99; // the solve writes its plan into the guess: the kept one must not move
    const b = memo.guess(seed, flags(1, 0, 0), flags(1, 1, 0), make);
    expect(made).toBe(1);
    expect([...b]).toEqual([1, 2, 3]);
    b[2] = 99;
    expect([...memo.guess(seed, flags(1, 0, 0), flags(1, 1, 0), make)]).toEqual([1, 2, 3]);
    // Another goal set, another reach set, another seed: made afresh.
    memo.guess(seed, flags(1, 1, 0), flags(1, 1, 0), make);
    expect(made).toBe(2);
    memo.guess(seed, flags(1, 1, 0), flags(1, 1, 1), make);
    expect(made).toBe(3);
    memo.guess({}, flags(1, 1, 0), flags(1, 1, 1), make);
    expect(made).toBe(4);
  });

  it('keeps copies of the flags, which the solve fills afresh each time', () => {
    const memo = new SeedMemo<string>();
    const goal = flags(1, 0);
    const reach = flags(1, 1);
    let made = 0;
    memo.guess('s', goal, reach, () => Int32Array.from([made++]));
    reach[1] = 0;
    memo.guess('s', goal, reach, () => Int32Array.from([made++]));
    expect(made).toBe(2);
  });
});

describe('sameOutcomes — the fold\'s outcome comparison, without spelling the signature', () => {
  // The signature part it replaced (markovActions.ts `signatureOf`): sorted `k=p`, joined.
  const spelt = (d: Dist): string => [...d].map(([k, p]) => `${k}=${p}`).sort().join(';');
  it('agrees with the spelt signature on every pair', () => {
    const maps = ([
      new Map(), new Map([['1:0:0:0:0:2', 0.5], ['0:0:0:0:0:2', 0.5]]), new Map([['0:0:0:0:0:2', 0.5], ['1:0:0:0:0:2', 0.5]]),
      new Map([['1:0:0:0:0:2', 0.5], ['0:0:0:0:0:2', 0.5000000000000001]]), new Map([['1:0:0:0:0:2', 0.5]]),
      new Map([['1:0:0:0:0:2', 0], ['2:0:0:0:0:2', 1]]), new Map([['1:0:0:0:0:2', -0], ['2:0:0:0:0:2', 1]]),
      new Map([['1:0:0:0:0:2', NaN], ['2:0:0:0:0:2', 1]]), new Map([['1:0:0:0:0:2', NaN], ['2:0:0:0:0:2', 1]]),
      new Map([['1:0:0:0:0:2|4', 0.25], ['2:0:0:0:0:2~1', 0.75]]), new Map([['1:0:0:0:0:2|4', 0.25], ['2:0:0:0:0:2~2', 0.75]]),
      new Map([['1:0:0:0:0:2', 0.1 + 0.2], ['2:0:0:0:0:2', 0.7]]), new Map([['1:0:0:0:0:2', 0.3], ['2:0:0:0:0:2', 0.7]]),
    ] as Map<string, number>[]) as unknown as Dist[]; // state keys spelt as the lattice spells them
    for (const a of maps) for (const b of maps) expect(sameOutcomes(a, b)).toBe(spelt(a) === spelt(b));
  });
});
