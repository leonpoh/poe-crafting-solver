// The Desecration keep weights remembered by their inputs (markovFromItem.ts, `keepWeights`), looked up by number.
//
// `exactKeep` reads nothing but a move's odds block (where it sits: its chunk and offset), its outcome count, the
// offer and the order the outcomes are sorted in, so a miss is first looked up by those inputs: the same call, the
// same numbers. They were looked up by a string spelling them, built afresh on every miss: building and hashing
// that string was 2.3 of the 6.4 s `keepWeights` spent on a 4-mod Boots' step 2 able to start over (2026-12-12).
// Here they are hashed as the numbers they are and compared field by field, so an entry is found exactly where the
// string matched (the string spelt each of these integers, separated, and nothing else): the same weights handed back.

/** One remembered call: its inputs and the weights `exactKeep` gave. */
interface Entry {
  readonly pc: number;
  readonly p0: number;
  readonly offer: number;
  readonly order: Int32Array;
  readonly w: Float64Array;
}

/** Keep weights by (odds chunk, odds offset, outcome count, offer, order), at most `cap` of them. */
export class KeepShared {
  private readonly byHash = new Map<number, Entry | Entry[]>();
  private count = 0;
  private readonly cap: number;
  private readonly hash: typeof hashOf;
  /** `hash` only picks buckets; a test hands a poor one so that every lookup is settled by the full compare. */
  constructor(cap: number, hash: typeof hashOf = hashOf) { this.cap = cap; this.hash = hash; }

  get size(): number { return this.count; }

  /** The weights kept for these inputs, the order being `T[o0]…T[o0 + K − 1]`; undefined where none are. */
  get(pc: number, p0: number, K: number, offer: number, T: Int32Array, o0: number): Float64Array | undefined {
    const at = this.byHash.get(this.hash(pc, p0, K, offer, T, o0));
    if (at === undefined) return undefined;
    if (!Array.isArray(at)) return matches(at, pc, p0, K, offer, T, o0) ? at.w : undefined;
    for (const e of at) if (matches(e, pc, p0, K, offer, T, o0)) return e.w;
    return undefined;
  }

  /** Keep `w` (its first `all`, copied: K, or K a side, see `exactKeep`) for these inputs, while fewer than `cap` are kept. The caller has just missed them. */
  set(pc: number, p0: number, K: number, offer: number, T: Int32Array, o0: number, w: ArrayLike<number>, all = K): void {
    if (this.count >= this.cap) return;
    const e: Entry = { pc, p0, offer, order: T.slice(o0, o0 + K), w: Float64Array.from({ length: all }, (_, j) => w[j]!) };
    const h = this.hash(pc, p0, K, offer, T, o0);
    const at = this.byHash.get(h);
    if (at === undefined) this.byHash.set(h, e);
    else if (Array.isArray(at)) at.push(e);
    else this.byHash.set(h, [at, e]);
    this.count++;
  }
}

function matches(e: Entry, pc: number, p0: number, K: number, offer: number, T: Int32Array, o0: number): boolean {
  if (e.pc !== pc || e.p0 !== p0 || e.offer !== offer || e.order.length !== K) return false;
  for (let j = 0; j < K; j++) if (e.order[j] !== T[o0 + j]) return false;
  return true;
}

/** A 32-bit FNV-style mix of the inputs: only picks the bucket, every entry in it is compared in full. */
export function hashOf(pc: number, p0: number, K: number, offer: number, T: Int32Array, o0: number): number {
  let h = 2166136261;
  h = Math.imul(h ^ pc, 16777619);
  h = Math.imul(h ^ p0, 16777619);
  h = Math.imul(h ^ K, 16777619);
  h = Math.imul(h ^ offer, 16777619);
  for (let j = 0; j < K; j++) h = Math.imul(h ^ T[o0 + j]!, 16777619);
  return h | 0;
}
