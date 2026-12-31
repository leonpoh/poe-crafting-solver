// A saved plan read and written piece by piece must be the plan the whole-text reader and writer give, to the last value.
import { describe, expect, it } from 'vitest';
import { PackedList, planPieces, planReader, type Keep, type PlanList } from './planStream.ts';
import { unpack } from './pack.ts';
import { fromServer, toServerWhole } from '../simple/serverCache.ts';

const small = {
  v: 1, craft: 'c"[,]{}\\', note: 'Astrid’s "nodes":[1,2] —',
  stages: [{
    req: { kind: 'lab', targets: [{ modId: 'A/B', tierDisplay: 1 }], excluded: [] },
    result: { markov: {
      expectedCost: Infinity, nodes: [{ key: 'S', text: 'a],[b"\\', present: [{ t: 'x' }], cost: Infinity, low: -Infinity }, { key: 'G', nested: [[1, [2]], []] }],
      edges: [], routes: { keys: ['a,b', 'c]d', '€"'], value: Float64Array.from([1.5, Infinity, -Infinity, NaN, 0]), act: Int32Array.from([1, -2]), off: new Uint8Array(0) },
    } },
  }],
};
const big = {
  v: 1, nodes: Array.from({ length: 45_001 }, (_, i) => ({ key: `s${i}`, p: i % 3 ? i / 7 : Infinity })),
  edges: Array.from({ length: 12_000 }, (_, i) => ({ from: i, to: [i, `"${i}`] })), value: Float64Array.from({ length: 41_000 }, (_, i) => i / 3),
};
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const read = (s: string, cut = Infinity, keep?: Partial<Record<PlanList, Keep>>, max?: number): unknown => {
  const r = planReader(keep, max);
  const b = bytes(s);
  for (let i = 0; i < b.length; i += cut) r.push(b.subarray(i, Math.min(b.length, i + cut)));
  return r.end();
};

describe('reading a plan piece by piece', () => {
  it('gives what the whole text gives, wherever its bytes are cut', () => {
    const text = toServerWhole(small);
    const whole = fromServer(text);
    for (const cut of [1, 2, 3, 5, 7, 64, Infinity]) expect(read(text, cut)).toEqual(whole);
  });
  it('gives the same past one run of a long list', () => {
    const text = toServerWhole(big);
    expect(read(text, 65_536)).toEqual(fromServer(text));
  });
  it('leaves a long list packed or out where asked, and reads a short one', () => {
    const text = toServerWhole(big);
    const packed = read(text, 65_536, { nodes: 'packed', edges: 'drop', typed: 'drop' }) as { nodes: PackedList; edges: unknown[]; value: Float64Array };
    expect(packed.nodes).toBeInstanceOf(PackedList);
    expect(packed.nodes.length).toBe(45_001);
    expect(unpack(packed.nodes.bytes)).toEqual(big.nodes);
    expect(packed.edges).toEqual([]);
    expect(packed.value).toEqual(new Float64Array(0));
    expect((read(toServerWhole(small), 9, { nodes: 'packed' }) as typeof small).stages[0]!.result.markov.nodes).toEqual(small.stages[0]!.result.markov.nodes);
  });
  it('reads a list written with spaces, as another writer would', () => {
    expect(read('{ "nodes" : [ 1 , 2 ], "x": {"__typed": "Int32Array", "v": [1, 2]}, "edges":[ ] }')).toEqual({ nodes: [1, 2], x: Int32Array.from([1, 2]), edges: [] });
  });
  it('refuses what is not JSON, also inside a list it leaves out', () => {
    for (const bad of ['', '{', '{"nodes":[1,2', '{"nodes":[1,]}', '{"nodes":[,1]}', '{"nodes":[1 2]}', '{"nodes":[1}]', '{"nodes":[{"a":1]}', '{"nodes":[1]]}', '{"a":"x']) {
      expect(() => read(bad), bad).toThrow();
      expect(() => read(bad, 1, { nodes: 'drop' }), bad).toThrow();
    }
  });
  it('refuses a comma with nothing after it where one run ends and the next starts', () => {
    const run = Array.from({ length: 20_000 }, () => '1').join(',');
    expect((read(`{"nodes":[${run}]}`) as { nodes: unknown[] }).nodes).toHaveLength(20_000);
    expect(() => read(`{"nodes":[${run},]}`, Infinity, { nodes: 'drop' })).toThrow();
  });
  it('holds no more than it is told to outside the long lists', () => {
    const text = JSON.stringify({ x: 'y'.repeat(5000) });
    expect(() => read(text, 100, {}, 1000)).toThrow('too big');
    expect(read(toServerWhole(big), 4096, { nodes: 'drop', edges: 'drop', typed: 'drop' }, 2 << 20)).toMatchObject({ v: 1 });
  });
  it('is not misled by a plan whose own text looks like its marks', () => {
    expect(read('{"nodes":[1],"a":{"__at0":0},"b":"__at0"}')).toEqual({ nodes: [1], a: { __at0: 0 }, b: '__at0' });
  });
});

describe('writing a plan piece by piece', () => {
  it('writes the very text the whole writer writes', () => {
    for (const p of [small, big]) expect([...planPieces(p)].join('')).toBe(toServerWhole(p));
  });
  it('writes a packed list as its entries', () => {
    const p = read(toServerWhole(big), Infinity, { nodes: 'packed', edges: 'packed' });
    expect([...planPieces(p)].join('')).toBe(toServerWhole(big));
  });
});
