// A cheap first test for `pusher`'s fold (markovActions.ts): two moves fold only when their outcome signatures
// (`signatureOf`) are equal, and building a signature (every outcome spelt out, sorted, joined) was ~10% of a held
// Boots' solve, 2026-12-03. So moves are first put in a BUCKET made from what the signature reads, cheaply and
// in no order: only moves in one bucket can have equal signatures, and only they build theirs to be compared.
//
// Exact by construction: equal signatures have the same restart bit, offer, reroll bit and pool, the same number
// of outcomes and the same odds as numbers (`${p}` is one string for one number; -0 and 0 both spell "0" and
// every NaN "NaN", so both are read as one value here), so they fall in one bucket. A bucket shared by moves
// that differ costs only the comparison. Which moves fold, and so every answer, is unchanged.

import type { McAction } from './markovActions.ts';
import type { Dist } from './markovState.ts';

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

/** A 32-bit mix of one odds value's bits (murmur3's finaliser), read as the number it spells. */
function oddsHash(p: number): number {
  f64[0] = p === 0 ? 0 : Number.isNaN(p) ? NaN : p;
  let h = (u32[0]! ^ Math.imul(u32[1]!, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * The bucket of a move for the fold: every move whose signature equals another's has that one's bucket. The odds
 * are summed as integers modulo 2^32, so the order a distribution lists its outcomes in never moves it.
 */
export function foldBucket(action: McAction, dist: Dist, offer: number, reroll: boolean, pool: number): string {
  let h = 0;
  for (const p of dist.values()) h = (h + oddsHash(p)) >>> 0;
  return `${action.currency === 'restart'}|${offer}|${reroll ? 1 : 0}|${pool}|${dist.size}|${h}`;
}

/**
 * Whether two outcome distributions spell the same signature part (`signatureOf`'s `k=p` entries, sorted and
 * joined), read without building it: the same keys, each with the same odds as `${p}` spells them.
 *
 * Exact by construction: a state key holds no `=` or `;` (markovState.ts spells keys from digits and `:~|?!`) and
 * `${p}` holds neither, so a joined signature splits back into one `k=p` per outcome, and two are equal exactly
 * when the two maps hold the same keys with odds that spell alike. `${p}` is one string for one number, save -0
 * and 0 (both "0") and every NaN ("NaN"): `===` reads the first pair as one, and the NaN test the second.
 * Building those strings, sorted, was ~5% of a 3-mod Boots' step 2s (2026-12-09).
 */
export function sameOutcomes(a: Dist, b: Dist): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [k, p] of a) {
    const q = b.get(k);
    if (q === undefined) return false;
    if (q !== p && !(Number.isNaN(q) && Number.isNaN(p))) return false;
  }
  return true;
}
