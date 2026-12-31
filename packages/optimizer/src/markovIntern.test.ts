import { describe, expect, it } from 'vitest';
import { ODDS_MASK, ODDS_SHIFT, oddsPool } from './markovIntern.ts';

describe('oddsPool', () => {
  const read = (o: ReturnType<typeof oddsPool>, at: number, n: number): number[] =>
    [...o.chunks[at >>> ODDS_SHIFT]!.subarray(at & ODDS_MASK, (at & ODDS_MASK) + n)];

  it('hands back one copy of equal odds and a new one for different odds', () => {
    const o = oddsPool();
    const src = Float64Array.from([0.25, 0.75, 0.5, 0.5, 0.25, 0.75, 0.25, 0.7500000000000001]);
    const a = o.intern(src, 0, 2);
    expect(o.intern(src, 4, 6)).toBe(a);
    expect(read(o, a, 2)).toEqual([0.25, 0.75]);
    const c = o.intern(src, 6, 8);
    expect(c).not.toBe(a);
    expect(read(o, c, 2)).toEqual([0.25, 0.7500000000000001]);
    expect(read(o, o.intern(src, 2, 4), 2)).toEqual([0.5, 0.5]);
    expect(o.intern(src, 0, 1)).not.toBe(a);
    expect(o.stored()).toBe(7);
    expect(o.tables()).toBe(4);
  });

  it('reads each view of one memory at its own place (the Rust build hands its odds as views that move)', () => {
    const o = oddsPool();
    const mem = new Float64Array([0.1, 0.9, 0.3, 0.7, 0.6, 0.4]).buffer;
    const first = new Float64Array(mem, 0, 2);
    const a = o.intern(first, 0, 2);
    const later = new Float64Array(mem, 16, 4);
    const b = o.intern(later, 0, 2);
    expect(read(o, a, 2)).toEqual([0.1, 0.9]);
    expect(read(o, b, 2)).toEqual([0.3, 0.7]);
    expect(read(o, o.intern(later, 2, 4), 2)).toEqual([0.6, 0.4]);
  });

  it('finds every table again past a rehash, and never splits one across chunks', () => {
    const o = oddsPool();
    const src = new Float64Array(3);
    const at: number[] = [];
    // 40,000 tables of three: past the first slot table's half load, and past one chunk's 524,288 entries
    // once the big ones below are in.
    for (let k = 0; k < 40_000; k++) { src[0] = k; src[1] = k / 3; src[2] = -k; at.push(o.intern(src, 0, 3)); }
    const big = new Float64Array(400_000).map((_, j) => j);
    const b1 = o.intern(big, 0, 400_000);
    const b2 = o.intern(big, 1, 400_000);
    expect(b2 >>> ODDS_SHIFT).not.toBe(b1 >>> ODDS_SHIFT);
    expect(read(o, b2, 3)).toEqual([1, 2, 3]);
    for (let k = 0; k < 40_000; k += 997) {
      src[0] = k; src[1] = k / 3; src[2] = -k;
      expect(o.intern(src, 0, 3)).toBe(at[k]);
      expect(read(o, at[k]!, 3)).toEqual([k, k / 3, -k]);
    }
    expect(o.tables()).toBe(40_002);
  });
});
