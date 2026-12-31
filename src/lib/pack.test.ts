import { describe, it, expect } from 'vitest';
import { pack, unpack, isPacked } from './pack.ts';

describe('a packed answer', () => {
  it('comes back as it went: typed arrays, Infinity, NaN and long lists included', () => {
    const keys = Array.from({ length: 45_123 }, (_, i) => `k${i}`);
    const nodes = Array.from({ length: 41_000 }, (_, i) => ({ key: `k${i}`, cost: i === 7 ? Infinity : i / 3, inner: Float64Array.from([i, NaN]) }));
    const value = {
      markov: {
        expectedCost: Infinity, low: -Infinity, odd: NaN, bound: 'upper', nodes,
        routes: { keys, value: Float64Array.from([1.5, Infinity, NaN, -0]), act: Int32Array.from([0, -1, 3]), goal: Uint8Array.from([0, 1]) },
      },
      list: [1, 'a', null, [2, 3]],
    };
    const b = pack(value);
    expect(isPacked(b)).toBe(true);
    const back = unpack(b) as typeof value;
    expect(back.markov.expectedCost).toBe(Infinity);
    expect(back.markov.low).toBe(-Infinity);
    expect(back.markov.odd).toBeNaN();
    expect(back.markov.routes.value).toBeInstanceOf(Float64Array);
    expect([...back.markov.routes.value]).toEqual([1.5, Infinity, NaN, -0]);
    expect(back.markov.routes.act).toBeInstanceOf(Int32Array);
    expect([...back.markov.routes.act]).toEqual([0, -1, 3]);
    expect(back.markov.routes.goal).toBeInstanceOf(Uint8Array);
    expect(back.markov.routes.keys).toEqual(keys);
    expect(back.markov.nodes.length).toBe(41_000);
    expect(back.markov.nodes[7]!.cost).toBe(Infinity);
    expect(back.markov.nodes[40_999]!.inner).toBeInstanceOf(Float64Array);
    expect([...back.markov.nodes[5]!.inner]).toEqual([5, NaN]);
    expect(back.list).toEqual(value.list);
  });

  it('refuses bytes that are not a packed block, and never reads past them', () => {
    expect(() => unpack(new TextEncoder().encode('{"markov":{}}'))).toThrow();
    const b = pack({ a: Float64Array.from([1, 2]) });
    expect(() => unpack(b.subarray(0, b.byteLength - 8))).toThrow();
  });
});
