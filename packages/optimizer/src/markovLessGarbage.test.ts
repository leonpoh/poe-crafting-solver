// Three speed-ups of 2026-12-12 that change no number, each checked against what it replaced, kept here verbatim:
// the shared keep weights looked up by number (markovKeepShared.ts) rather than by a string spelling the inputs, a
// loop's row sorted in place (`sortRow`, chainByLoops.ts) rather than as [column, value] pairs, and a state key read
// back field by field (`decodeState`, markovState.ts) rather than split and mapped.
import { describe, it, expect } from 'vitest';
import { KeepShared } from './markovKeepShared.ts';
import { solveByLoops, sortRow, type LoopChain } from './chainByLoops.ts';
import { decodeState, encodeState, type StateKey } from './markovState.ts';

let seed = 12;
const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const bits = (x: number): string => { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, x); return b.getBigUint64(0).toString(16); };

describe('KeepShared — the keep weights found exactly where the string key found them', () => {
  // The real hash, and one that puts every entry in one bucket, so the lookups are settled by the full compare.
  it.each([['its hash', undefined], ['one bucket for all', () => 0]] as const)(
    'answers every lookup as a Map keyed by the spelt inputs does, misses and the cap included (%s)', (_, hash) => {
    const cap = 1500;
    const shared = new KeepShared(cap, hash);
    const before = new Map<string, Float64Array>();
    const T = new Int32Array(64);
    let hits = 0;
    let misses = 0;
    for (let call = 0; call < 20_000; call++) {
      // Few chunks, offsets and orders, so the same inputs come back often, and near misses (one order swapped,
      // another offset, another offer) are common.
      const pc = Math.floor(rnd() * 3), p0 = Math.floor(rnd() * 40) * 7, K = 2 + Math.floor(rnd() * 4), offer = 2 + Math.floor(rnd() * 2);
      const o0 = Math.floor(rnd() * 20);
      // Mostly a shuffle of 0…K−1, as a real order is; now and then any small numbers, repeats included, so a compare
      // that skipped a place would show even where the rest of a permutation would give it away.
      for (let j = 0; j < K; j++) T[o0 + j] = j;
      for (let j = K - 1; j > 0; j--) { if (rnd() < 0.5) { const q = Math.floor(rnd() * (j + 1)); const t = T[o0 + j]!; T[o0 + j] = T[o0 + q]!; T[o0 + q] = t; } }
      if (rnd() < 0.2) for (let j = 0; j < K; j++) T[o0 + j] = Math.floor(rnd() * 3);
      let key = `${pc}|${p0}|${K}|${offer}|`;
      for (let j = 0; j < K; j++) key += `${T[o0 + j]!},`;
      const want = before.get(key);
      const got = shared.get(pc, p0, K, offer, T, o0);
      expect(got === undefined).toBe(want === undefined);
      if (want !== undefined) { hits++; expect([...got!].map(bits)).toEqual([...want].map(bits)); continue; }
      misses++;
      const w = Float64Array.from({ length: K }, () => rnd());
      if (before.size < cap) before.set(key, Float64Array.from(w));
      shared.set(pc, p0, K, offer, T, o0, w);
      expect(shared.size).toBe(before.size);
    }
    expect(hits).toBeGreaterThan(1000);
    expect(misses).toBeGreaterThan(cap); // the cap was reached and held
  });

  it('copies the weights it keeps: a caller writing its array afterwards changes nothing kept', () => {
    const shared = new KeepShared(10);
    const T = Int32Array.from([1, 0, 2]);
    const w = Float64Array.from([0.25, 0.5, 0.25]);
    shared.set(0, 0, 3, 3, T, 0, w);
    w[0] = 9; T[0] = 7;
    expect([...shared.get(0, 0, 3, 3, Int32Array.from([1, 0, 2]), 0)!]).toEqual([0.25, 0.5, 0.25]);
  });
});

/** The row sort `sortRow` replaced, verbatim: [column, value] pairs, the array's stable sort, by column. */
function sortRowBefore(col: Int32Array, val: Float64Array, d: number): [number, number][] {
  const row: [number, number][] = [];
  for (let j = 0; j < d; j++) row.push([col[j]!, val[j]!]);
  row.sort((u, v) => u[0] - v[0]);
  return row;
}

describe('sortRow — a loop row sorted in place, repeats in the order met', () => {
  it('orders every row as the stable pair sort did, short rows and long, many repeats', () => {
    for (let trial = 0; trial < 3000; trial++) {
      const d = 1 + Math.floor(rnd() * (trial % 10 === 0 ? 200 : 40));
      const cols = 1 + Math.floor(rnd() * d);
      const col = Int32Array.from({ length: d }, () => Math.floor(rnd() * cols));
      // Each value names its place, so a repeat put out of the order it was met in shows.
      const val = Float64Array.from({ length: d }, (_, j) => j + rnd() / 2);
      const want = sortRowBefore(col, val, d);
      sortRow(col, val, d);
      expect(Array.from({ length: d }, (_, j) => [col[j]!, val[j]!])).toEqual(want);
    }
  });

  it('gives a loop too big for a dense matrix the costs it had, to the last bit', () => {
    // One loop of 900 states (past the dense limit), each with repeated transitions to the same state, so rows
    // merge repeats; the answer is compared with the row put together by the pair sort.
    const m = 900;
    const start = new Int32Array(m + 1);
    const to: number[] = [];
    const p: number[] = [];
    const diag = new Float64Array(m);
    const b = new Float64Array(m);
    for (let r = 0; r < m; r++) {
      start[r] = to.length;
      const n = 2 + Math.floor(rnd() * 6);
      let left = 0.9 * rnd();
      for (let e = 0; e < n; e++) {
        const q = e === n - 1 ? left : left * rnd();
        left -= q;
        to.push(e === 0 ? (r + 1) % m : Math.floor(rnd() * m));
        if (e === 1) to[to.length - 1] = to[to.length - 2]!; // a repeat
        p.push(q);
      }
      diag[r] = 1 - 0.05 * rnd();
      b[r] = 1 + rnd();
    }
    start[m] = to.length;
    const chain: LoopChain = { m, start, to: Int32Array.from(to), p: Float64Array.from(p), diag, b };
    const x = new Float64Array(m);
    expect(solveByLoops(chain, x)).toBe(true);
    // The same chain with each row's transitions written column-sorted and merged up front, as the pair sort
    // left them: a solve that sums in the same order lands on the same bits.
    const start2 = new Int32Array(m + 1);
    const to2: number[] = [];
    const p2: number[] = [];
    for (let r = 0; r < m; r++) {
      start2[r] = to2.length;
      const row = sortRowBefore(Int32Array.from(to.slice(start[r], start[r + 1])), Float64Array.from(p.slice(start[r], start[r + 1])), start[r + 1]! - start[r]!);
      for (const [c, v] of row) {
        if (to2.length > start2[r]! && to2[to2.length - 1] === c) p2[p2.length - 1] = p2[p2.length - 1]! + v;
        else { to2.push(c); p2.push(v); }
      }
    }
    start2[m] = to2.length;
    const y = new Float64Array(m);
    expect(solveByLoops({ m, start: start2, to: Int32Array.from(to2), p: Float64Array.from(p2), diag, b }, y)).toBe(true);
    expect([...x].map(bits)).toEqual([...y].map(bits));
  });
});

/** The key reader `decodeState` replaced, verbatim. */
const RARITY_BY_CODE = ['normal', 'magic', 'rare'];
function decodeBefore(marked: string): Record<string, unknown> {
  const mark = marked.startsWith('!');
  const k = mark ? marked.slice(1) : marked;
  const bar = k.indexOf('|');
  const unknown = bar >= 0 && k.endsWith('?');
  const frac = bar < 0 ? 0 : Number(k.slice(bar + 1, unknown ? -1 : undefined));
  const head = bar < 0 ? k : k.slice(0, bar);
  const tilde = head.indexOf('~');
  const lo = tilde < 0 ? 0 : Number(head.slice(tilde + 1));
  const [present, blocked, jp, js, flagged, rar, extra] = (tilde < 0 ? head : head.slice(0, tilde)).split(':').map(Number);
  return {
    present, blocked, jp, js, flagged, rarity: RARITY_BY_CODE[rar!],
    ...(extra ? { extra } : {}), ...(frac ? { frac } : {}), ...(lo ? { lo } : {}),
    ...(unknown ? { unknown: true as const } : {}), ...(mark ? { mark: true as const } : {}),
  };
}

describe('decodeState — a key read field by field gives the state the split gave', () => {
  it('the same fields, in the same order, with the same values, for every kind of key', () => {
    const keys: string[] = ['', ':', '1', '1:2', '1:2:3:4:5:2:9:7', 'x:y', '!3:4:0:1:0:2~77|5?', '3:4:0:1:0:2|0', '3:4:0:1:0:1:6~0|12', '!0:0:0:0:0:0'];
    const rarities = ['normal', 'magic', 'rare'] as const;
    for (let i = 0; i < 5000; i++) {
      const k = encodeState(Math.floor(rnd() * 2 ** 24), Math.floor(rnd() * 2 ** 24), i % 4, (i >> 2) % 4, i % 7, rarities[i % 3], i % 9, i % 5 ? 0 : i);
      keys.push(k, `!${k}`, `${k}|${i % 13}`, `!${k}|${i % 11}?`);
    }
    for (const k of keys) {
      const want = Object.entries(decodeBefore(k));
      const got = Object.entries(decodeState(k as StateKey));
      expect(got.map(([f]) => f)).toEqual(want.map(([f]) => f));
      for (let j = 0; j < want.length; j++) expect(Object.is(got[j]![1], want[j]![1])).toBe(true);
    }
  });
});
