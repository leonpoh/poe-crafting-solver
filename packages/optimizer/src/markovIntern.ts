/**
 * The odds tables a solve's moves hold, packed into a few large arrays, each distinct table stored once.
 *
 * States that differ only in what the lattice remembers about levels (the Whittling buckets) play the same
 * moves at the same odds, so most of their `prob` tables are equal value for value: on a held 5 of 6 T1
 * Wand with off-tier levels, 24.8M odds in 1.71M moves were 5.6M distinct (2026-11-18). Sharing them is
 * exact (the same f64s, compared bit for bit) and safe because no reader writes into a table.
 *
 * A table is named by its ADDRESS: chunk `a >>> ODDS_SHIFT`, from entry `a & ODDS_MASK`, never split across
 * chunks. Packed arrays rather than one small array per table (2026-11-19): each typed array is a JS object
 * of its own, and millions of them weighed more than the odds they held (markovMoves.ts).
 */

import { moveMemory, type MoveMemory } from './moveMemory.ts';
export const ODDS_SHIFT = 19;
export const ODDS_MASK = (1 << ODDS_SHIFT) - 1;
const CHUNK = 1 << ODDS_SHIFT;

/** Where the pool's write cursor stood, to go back to (`reset`). */
export interface OddsMark { readonly chunk: number; readonly pos: number }

export interface OddsPool {
  /** The packed tables: see the address above. Chunks are only ever added, never moved. */
  readonly chunks: readonly Float64Array[];
  /** The address of the shared copy of `src[from, end)`, stored on first sight. */
  readonly intern: (src: Float64Array, from: number, end: number) => number;
  /** The address of a copy of `src[from, end)` of its own, never shared (a state rebuilt on read). */
  readonly append: (src: Float64Array, from: number, end: number) => number;
  /** Odds interned so far, in entries (8 bytes each). */
  readonly stored: () => number;
  /** Distinct tables interned so far. */
  readonly tables: () => number;
  readonly mark: () => OddsMark;
  /** Writes go back to `m`: whatever was APPENDED past it is overwritten. Nothing interned may lie past it. */
  readonly reset: (m: OddsMark) => void;
}

/** A growable Int32Array: the same array while it fits, a doubled copy when it does not. */
const grown = (a: Int32Array, need: number): Int32Array => {
  if (need <= a.length) return a;
  const b = new Int32Array(Math.max(need, a.length * 2));
  b.set(a);
  return b;
};

export function oddsPool(memory: MoveMemory = moveMemory(false), onChunk?: (c: number, at: number, length: number) => void): OddsPool {
  // The first chunks are small and each twice the last, up to CHUNK: a small craft holds a few KB, not MBs.
  const chunks: Float64Array[] = [];
  const bits: Uint32Array[] = [];
  const room = (c: number, n: number): void => {
    const at = memory.block(n * 8, (buf, from) => { chunks[c] = new Float64Array(buf, from, n); bits[c] = new Uint32Array(buf, from, n * 2); });
    onChunk?.(c, at, n);
  };
  room(0, 1 << 14);
  let chunk = 0;
  let pos = 0;
  /** Room for `n` entries in one chunk: a table never straddles two. */
  const place = (n: number): number => {
    const c = chunks[chunk]!;
    // Past CHUNK only at the start of an oversized chunk, so `pos` always packs into the address.
    if (!(pos + n <= c.length && (pos + n <= CHUNK || pos === 0))) {
      chunk++;
      pos = 0;
      if (chunk >= chunks.length || chunks[chunk]!.length < n) {
        room(chunk, Math.max(Math.min(CHUNK, 2 ** (14 + chunk)), n));
      }
    }
    const at = chunk * CHUNK + pos;
    pos += n;
    return at;
  };
  const copy = (src: Float64Array, from: number, end: number): number => {
    const at = place(end - from);
    const dst = chunks[at >>> ODDS_SHIFT]!;
    let o = at & ODDS_MASK;
    for (let j = from; j < end; j++) dst[o++] = src[j]!;
    return at;
  };

  // An open-addressed hash set of the interned tables, in typed arrays: slot → table id + 1 (0 is empty).
  let slots = new Int32Array(1 << 16);
  let tAddr: Int32Array = new Int32Array(1 << 12);
  let tLen: Int32Array = new Int32Array(1 << 12);
  let tHash: Int32Array = new Int32Array(1 << 12);
  let tables = 0;
  let stored = 0;
  let srcBuf: ArrayBufferLike | undefined;
  let srcBits: Uint32Array = new Uint32Array(0);
  const insert = (id: number): void => {
    const mask = slots.length - 1;
    let s = tHash[id]! & mask;
    while (slots[s] !== 0) s = (s + 1) & mask;
    slots[s] = id + 1;
  };
  return {
    chunks,
    intern(src, from, end) {
      // Read again for a new array, or a new view of the same memory (the Rust build's odds move as its buffer grows).
      if (src.buffer !== srcBuf || src.byteOffset !== srcBits.byteOffset || src.length * 2 !== srcBits.length) {
        srcBuf = src.buffer; srcBits = new Uint32Array(src.buffer, src.byteOffset, src.length * 2);
      }
      const n = end - from;
      const u0 = from * 2, u1 = end * 2;
      let h = 2166136261 ^ n;
      for (let j = u0; j < u1; j++) h = Math.imul(h ^ srcBits[j]!, 16777619);
      const mask = slots.length - 1;
      for (let s = h & mask; ; s = (s + 1) & mask) {
        const id = slots[s]! - 1;
        if (id < 0) break;
        if (tHash[id] !== h || tLen[id] !== n) continue;
        const a = tAddr[id]!;
        const cb = bits[a >>> ODDS_SHIFT]!;
        let o = (a & ODDS_MASK) * 2;
        let same = true;
        for (let j = u0; j < u1; j++) if (cb[o++] !== srcBits[j]) { same = false; break; }
        if (same) return a;
      }
      const at = copy(src, from, end);
      stored += n;
      tAddr = grown(tAddr, tables + 1); tLen = grown(tLen, tables + 1); tHash = grown(tHash, tables + 1);
      tAddr[tables] = at; tLen[tables] = n; tHash[tables] = h;
      tables++;
      if (tables * 2 > slots.length) { // keep the load under a half
        slots = new Int32Array(slots.length * 2);
        for (let id = 0; id < tables; id++) insert(id);
      } else insert(tables - 1);
      return at;
    },
    append: copy,
    stored: () => stored,
    tables: () => tables,
    mark: () => ({ chunk, pos }),
    reset(m) { chunk = m.chunk; pos = m.pos; },
  };
}
