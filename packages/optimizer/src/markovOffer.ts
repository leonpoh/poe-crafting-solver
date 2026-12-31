// What share of a Desecration's offers all fall in a set of outcomes — the one number `keepWeights`
// (markovFromItem.ts) builds an offer's value from.
//
// An offer shows `offer` mods and the player keeps the best, so with the outcomes sorted best-first the
// player keeps outcome k exactly when every shown mod lies in {k…K} but not every one in {k+1…K}. All the
// offer formula needs is therefore P(every shown mod lies in a set holding probability `tail` of one draw).

import { carvedCounts } from '../../engine/src/bone.ts';

/** `pool` of a bone whose offer is dealt by `exactKeep` (no boss omen, or a boss with mods on both sides), whose moves carry their candidate mods (`exactKeep`). */
export const WEIGHTED_POOL = -1;

/**
 * P(all of an offer's mods fall in a set holding `tail` of one draw's probability).
 *
 * The game never shows one mod twice in an offer (confirmed by a player, 2026-11-17), so every draw is
 * without replacement.
 *
 * `pool` > 0 — a COUNT-UNIFORM draw over that many distinct candidates (a boss omen on one side): `offer` of them
 * shown, never one twice, so the share is hypergeometric, C(c, m) / C(pool, m) with c = tail·pool
 * candidates in the set and m = min(offer, pool). A pool smaller than the offer is shown whole, so its
 * best is always kept. Boss pools hold one to eight mods a side, where independence was far off: a
 * two-mod pool showed the wanted mod 87.5% of the time instead of always.
 *
 * `WEIGHTED_POOL` — a bone with no boss omen, or with one that can land on either side, is never read here: its offer is worked
 * out exactly from each mod's weight and outcomes (`exactKeep` below).
 *
 * `pool` 0 — independent draws, `tail ** offer` (a move with no pool recorded).
 */
export function offerTail(tail: number, offer: number, pool: number): number {
  if (tail <= 0) return 0;
  if (pool <= 0) return offer === 3 ? tail * tail * tail : tail ** offer; // a weighted draw here has no atoms: independent
  const m = Math.min(offer, pool);
  const c = Math.round(tail * pool);
  if (c < m) return 0;
  let share = 1;
  for (let j = 0; j < m; j++) share *= (c - j) / (pool - j);
  return share;
}

/**
 * A bone's offer, worked out exactly, mod by mod (since 2026-11-27; by the rule of bone.ts since 2026-12-31).
 *
 * The three offers are of one side. On it `k` are desecrated (`carvedCounts`), each desecrated mod as likely as the next, and
 * the other 3 − k are ordinary ones picked by weight from what is left. Each mod then rolls its tier by weight. Each
 * candidate mod is an ATOM: its weight and where it lands, a share of it per outcome (a tier the player wants, a tier
 * under it, a level bucket), summing to 1. For a set S of outcomes, F_a is the share of atom a that lands in S, and
 *
 *     P(every shown mod lands in S) = Σ over the sides of ½ · Σ_k P(k) · C_k · O_(3−k)
 *
 * with C_k = e_k(F) / C(n, k), the elementary symmetric sum over the side's n desecrated mods, and O_d the chance that d
 * ordinary mods drawn by weight, none twice, all land in S:
 *
 *     O_1 = Σ_i m_i F_i,   O_2 = Σ_i m_i F_i · Σ_{j≠i} m_j F_j / (1 − m_i),
 *     O_3 = Σ_i Σ_{j≠i} Σ_{k≠i,j}  m_i F_i · m_j F_j / (1 − m_i) · m_k F_k / (1 − m_i − m_j)
 *
 * with the masses m summing to 1. O_3 is only read where a side has no desecrated mod left. A side of fewer mods than the
 * offer is shown whole.
 *
 * What stays an estimate: the junk already on a side has taken its families out of the pool, and the
 * state does not say which. Each set it could hold is a scenario of its own, as likely as drawing that set
 * by weight (`heldSets`); a side with more than `OFFER_SCENARIOS` sets is read by a few of them,
 * weighed to stand for the rest (`heldFew`).
 */

/** A bone's candidate mod: its side, its weight among the ordinary ones (1 for a desecrated one), and its share in each outcome (indices into the move's outcomes). */
export interface OfferAtom {
  readonly m: number;
  /** 0: a prefix, 1: a suffix. */
  readonly side: number;
  readonly carved: boolean;
  readonly outs: readonly (readonly [number, number])[];
}

/** One side and one set of junk families it may already hold: its chance, and the atoms that junk takes out. */
export interface OfferScenario {
  readonly p: number;
  readonly side: number;
  readonly drop: readonly number[];
}

/** At most this many scenarios of held junk per side; past it, a side's sets go through `heldFew`. */
export const OFFER_SCENARIOS = 32;
/** How many of its sets a side with too many is read by, for each number of desecrated mods they take out (`heldFewBy`). */
export const HELD_FEW = 4;

/**
 * The atoms as stored after a move's odds: their count, then how many sides the offer can be of; per atom its mass, its kind
 * (side + 2 for a desecrated one), its outcome count and (outcome, share) pairs; then the scenario count and per scenario
 * its chance, its side, the odds of one, two and three desecrated offers over the ordered picks of that many (`handShare`),
 * its drop count, the atoms it drops and its starting G, Q, R (`sums`). For an offer of at most three.
 */
export function atomBlock(atoms: readonly OfferAtom[], scenarios: readonly OfferScenario[]): number[] {
  const two = scenarios.some((s) => s.side !== scenarios[0]!.side);
  const b: number[] = [atoms.length, two ? 2 : 1];
  for (const a of atoms) {
    b.push(a.m, a.side + (a.carved ? 2 : 0), a.outs.length);
    for (const [j, f] of a.outs) b.push(j, f);
  }
  b.push(scenarios.length);
  const A = atoms.length;
  const m = new Float64Array(A);
  const F = new Float64Array(A);
  for (const sc of scenarios) {
    // The scenario's starting sums (`exactKeep`): what every later set is reached from by small steps.
    let mass = 0;
    let carved = 0;
    let plain = 0;
    for (let a = 0; a < A; a++) {
      const x = atoms[a]!;
      const live = x.side === sc.side && x.m > 0 && !sc.drop.includes(a);
      m[a] = live && !x.carved ? x.m : 0;
      if (live) { if (x.carved) carved++; else plain++; }
      mass += m[a]!;
      F[a] = x.outs.reduce((y, [, f]) => y + f, 0);
    }
    if (mass > 0) for (let a = 0; a < A; a++) m[a] = m[a]! / mass;
    const c = carvedCounts(carved, plain);
    // Q and R are three ordinary draws': read only where none of the offers is desecrated.
    const [G, Q, R] = carved === 0 ? sums(A, m, F) : [m.reduce((x, y, a) => x + y * F[a]!, 0), 0, 0];
    b.push(sc.p, sc.side, c[1] > 0 ? c[1] / carved : 0, c[2] > 0 ? c[2] / (carved * (carved - 1)) : 0,
      c[3] > 0 ? c[3] / (carved * (carved - 1) * (carved - 2)) : 0, sc.drop.length, ...sc.drop, G, Q, R);
  }
  return b;
}

/** How many numbers the block at `at` of `P` takes. */
export function blockLength(P: ArrayLike<number>, at: number): number {
  let j = at + 2;
  for (let a = 0; a < P[at]!; a++) j += 3 + 2 * P[j + 2]!;
  const scenarios = P[j++]!;
  for (let s = 0; s < scenarios; s++) j += 9 + P[j + 5]!;
  return j - at;
}

/**
 * G = Σ g, Q = Σ_{i≠j} g_i g_j c_ij and R = Σ_{i≠j} g_i g_j (g_i + g_j) c_ij, with g = m·F and
 * c_ij = 1 / ((1 − m_i)(1 − m_i − m_j)): three distinct draws all land in the set with chance G·Q − R
 * (the innermost draw of O_3 in the note above, (G − g_i − g_j) / (1 − m_i − m_j)).
 */
function sums(A: number, m: ArrayLike<number>, F: ArrayLike<number>): [number, number, number] {
  let G = 0;
  let Q = 0;
  let R = 0;
  for (let i = 0; i < A; i++) G += m[i]! * F[i]!;
  for (let i = 0; i < A; i++) {
    const gi = m[i]! * F[i]!;
    if (!(gi > 0)) continue;
    const di = 1 - m[i]!;
    for (let j = 0; j < A; j++) {
      if (j === i) continue;
      const gj = m[j]! * F[j]!;
      const dij = di - m[j]!;
      if (!(gj > 0) || !(dij > 1e-15)) continue;
      const c = 1 / (di * dij);
      Q += gi * gj * c;
      R += gi * gj * (gi + gj) * c;
    }
  }
  return [G, Q, R];
}

/** C(n, k). */
export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let c = 1;
  for (let i = 0; i < k; i++) c = c * (n - i) / (i + 1);
  return Math.round(c);
}

/**
 * Every set of `held` mods out of `ws`, with the chance a weighted draw without repeats lands exactly
 * it: Σ over its orders of Π w / (what was left). The estimate of which junk families an item holds.
 */
export function heldSets(ws: readonly number[], held: number): { p: number; drop: number[] }[] {
  const W = ws.reduce((a, b) => a + b, 0);
  const out: { p: number; drop: number[] }[] = [];
  const orders = (set: readonly number[], left: number, used: number[]): number => {
    if (used.length === set.length) return 1;
    let p = 0;
    for (const j of set) if (!used.includes(j)) p += ws[j]! / left * orders(set, left - ws[j]!, [...used, j]);
    return p;
  };
  const pick = (from: number, set: number[]): void => {
    if (set.length === held) { out.push({ p: orders(set, W, []), drop: [...set] }); return; }
    for (let j = from; j < ws.length; j++) pick(j + 1, [...set, j]);
  };
  pick(0, []);
  const total = out.reduce((a, x) => a + x.p, 0);
  if (total > 0) for (const x of out) x.p /= total;
  return out;
}

/**
 * Many `sets`, read by at most `count` of them: `odds` is about how often one wanted mod shows beside each set (`shownBeside`).
 * The lowest, the highest and as many between, evenly by chance, are kept, and every other set's chance is shared between the two
 * around it by where its odds lie, so the average is kept. It sits within 0.3% of going through every set; one averaged pool
 * (`heldShares`, until 2026-12-30) showed a wanted mod up to 5% too rarely with two or three junk mods held.
 */
export function heldFew(sets: readonly { p: number; drop: number[] }[], odds: readonly number[], count: number): { p: number; drop: number[] }[] {
  const order = sets.map((_, i) => i).sort((a, b) => odds[a]! - odds[b]! || a - b);
  const mid: number[] = [];
  let before = 0;
  for (const i of order) { mid.push(before + sets[i]!.p / 2); before += sets[i]!.p; }
  const kept: number[] = [order[0]!];
  for (let q = 1; q < count; q++) {
    let at = order.length - 1;
    if (q < count - 1) {
      const aim = q / (count - 1);
      at = 0;
      for (let k = 1; k < mid.length; k++) if (Math.abs(mid[k]! - aim) < Math.abs(mid[at]! - aim)) at = k;
    }
    if (odds[order[at]!]! > odds[kept[kept.length - 1]!]!) kept.push(order[at]!);
  }
  const p = new Array<number>(kept.length).fill(0);
  for (const i of order) {
    let k = 0;
    while (k < kept.length - 1 && odds[kept[k]!]! < odds[i]!) k++;
    const above = odds[kept[k]!]!;
    if (k === 0 || above <= odds[i]!) { p[k] = p[k]! + sets[i]!.p; continue; }
    const below = odds[kept[k - 1]!]!;
    const share = (odds[i]! - below) / (above - below);
    p[k] = p[k]! + sets[i]!.p * share;
    p[k - 1] = p[k - 1]! + sets[i]!.p * (1 - share);
  }
  return kept.map((i, k) => ({ p: p[k]!, drop: sets[i]!.drop })).filter((x) => x.p > 0);
}

/**
 * …read by at most `count` for each number of desecrated mods they take out (`gone`): how often a desecrated mod is offered turns
 * on how many of them are left, not on the ordinary ones' weights. Fewest taken out first.
 */
export function heldFewBy(sets: readonly { p: number; drop: number[] }[], gone: readonly number[], odds: readonly number[], count: number): { p: number; drop: number[] }[] {
  const out: { p: number; drop: number[] }[] = [];
  for (let g = 0, left = sets.length; left > 0; g++) {
    const at = gone.flatMap((x, i) => (x === g ? [i] : []));
    left -= at.length;
    if (at.length > 0) out.push(...heldFew(at.map((i) => sets[i]!), at.map((i) => odds[i]!), count));
  }
  return out;
}

/** How often one small wanted mod is among the first two mods offered, per unit of its weight: `ws` the junk left, `rest` all else. */
export function shownBeside(ws: readonly number[], rest: number): number {
  const all = ws.reduce((a, b) => a + b, rest);
  if (!(all > 0)) return 0;
  let odds = 1 / all;
  for (const w of ws) if (all - w > 0) odds += w / all / (all - w);
  return odds;
}

/**
 * What `held` draws without repeats take out on average: each entry is `[weight it is drawn by, weight it takes out]`.
 * One draw is Σ w·v / Σ w; each further one is over what the draws before it left.
 */
export function drawnWeight(of: readonly (readonly [number, number])[], held: number): number {
  const used = new Set<number>();
  const from = (left: number): number => {
    let drawn = 0;
    let taken = 0;
    of.forEach(([w, v], i) => { if (!used.has(i)) { drawn += w; taken += w * v; } });
    if (!(drawn > 0)) return 0;
    if (left <= 1) return taken / drawn;
    let after = 0;
    of.forEach(([w], i) => {
      if (used.has(i)) return;
      used.add(i);
      after += w / drawn * from(left - 1);
      used.delete(i);
    });
    return taken / drawn + after;
  };
  return held > 0 ? from(held) : 0;
}

/**
 * The chance each junk mod's family is among the `held` junk already on its side, drawn by weight
 * without repeats: exact for one held mod (w / Σw); for more, 1 − (1 − w/Σw)^held scaled to sum to
 * `held`, each at most 1. The solver read its offers by this until 2026-12-30; `heldFew` is tested against it.
 */
export function heldShares(ws: readonly number[], held: number): number[] {
  const W = ws.reduce((a, b) => a + b, 0);
  if (held <= 0 || W <= 0) return ws.map(() => 0);
  if (held >= ws.length) return ws.map(() => 1);
  let q = ws.map((w) => 1 - (1 - w / W) ** held);
  for (let round = 0; round < 8; round++) {
    const free = q.reduce((a, x) => a + (x < 1 ? x : 0), 0);
    const capped = q.filter((x) => x >= 1).length;
    if (free <= 0) break;
    const scale = (held - capped) / free;
    const next = q.map((x) => (x >= 1 ? 1 : Math.min(1, x * scale)));
    if (next.every((x, i) => Math.abs(x - q[i]!) < 1e-12)) { q = next; break; }
    q = next;
  }
  return q;
}

interface KeepScratch { m: Float64Array; F: Float64Array; g: Float64Array; m0: Float64Array; F0: Float64Array; id: Float64Array; kind: Int32Array; carved: Uint8Array; live: Int32Array; w: Float64Array; outStart: Int32Array; atomOf: Int32Array; share: Float64Array }
const byAtom = (n: number) => ({
  m: new Float64Array(n), F: new Float64Array(n), g: new Float64Array(n), m0: new Float64Array(n), F0: new Float64Array(n), id: new Float64Array(n),
  kind: new Int32Array(n), carved: new Uint8Array(n), live: new Int32Array(n),
});
let scratch: KeepScratch = { ...byAtom(64), w: new Float64Array(66), outStart: new Int32Array(66), atomOf: new Int32Array(256), share: new Float64Array(256) };

/** A share within 1e-12 of 0 or 1 is that: rounding left by the running sums. */
const snap = (x: number): number => (x < 1e-12 ? 0 : x > 1 - 1e-12 ? 1 : x);

/**
 * The share of offers all in the set the running sums stand for. A function of its own, not a closure over the sums: a
 * closure kept G, Q and R in a heap context, boxing every running sum as it moved (9.6 GB allocated on a 4-mod Boots' step
 * 2 able to start over, 2026-12-12).
 */
function shareNow(L: number, G: number, Q: number, R: number): number {
  return snap(L >= 2 ? G * Q - R : L === 1 ? G : 1);
}

/**
 * …where the side has desecrated mods: `L` ordinary ones (at most two), whose sums are G, Q and R, and the sums of the
 * desecrated ones' shares, their squares and their cubes. `c1`…`c3` as `atomBlock` stores them.
 */
function handShare(L: number, G: number, Q: number, R: number, c1: number, c2: number, c3: number, s1: number, s2: number, s3: number): number {
  let x = 0;
  if (c1 > 0) x += c1 * s1 * (L >= 2 ? G * Q - R : L === 1 ? G : 1);
  if (c2 > 0) x += c2 * (s1 * s1 - s2) * (L >= 1 ? G : 1);
  if (c3 > 0) x += c3 * (s1 * s1 * s1 - 3 * s1 * s2 + 2 * s3);
  return snap(x);
}

/**
 * Fills `w` with P(the player keeps outcome idx) for a bone's offer, the player
 * keeping the cheapest: `order(r)` is the r-th cheapest outcome. Reads the atoms at `b0` of `P`
 * (`atomBlock`); `K` outcomes. P(keep k) = P(all shown in {k…}) − P(all shown in {k+1…}).
 * An offer that can be of two sides fills `w[idx]` for a hand of prefixes and `w[K + idx]` for one of suffixes, each with
 * the side's own chance in it: a reroll stays on its side (`settleOffer`).
 *
 * Each scenario starts from its stored sums and takes the outcomes away cheapest first; taking
 * one away changes only the atoms that land it, and each such change moves the sums by a few steps, or by a pass over the
 * atoms where three ordinary mods are drawn — the same numbers as summed afresh.
 */
export function exactKeep(
  P: ArrayLike<number>, b0: number, K: number, offer: number, order: (r: number) => number, w: { [i: number]: number },
): void {
  if (offer !== 3) throw new Error(`exactKeep: an offer of ${offer} (the sums are for three)`);
  const A = P[b0]!;
  const two = P[b0 + 1]! === 2;
  let E = 0;
  let sc0 = b0 + 2;
  for (let a = 0; a < A; a++) { const c = P[sc0 + 2]!; E += c; sc0 += 3 + 2 * c; }
  if (scratch.m.length < A) scratch = { ...scratch, ...byAtom(2 * A) };
  if (scratch.atomOf.length < E) scratch = { ...scratch, atomOf: new Int32Array(2 * E), share: new Float64Array(2 * E) };
  if (scratch.outStart.length < K + 2) scratch = { ...scratch, outStart: new Int32Array(2 * K + 4), w: new Float64Array(2 * K + 4) };
  const { m, F, g, m0, F0, outStart, atomOf, share, id, kind, carved, live: alive } = scratch;
  const ws = scratch.w;
  // Count each outcome's entries, then place them (a counting sort): removing an outcome touches its atoms only.
  outStart.fill(0, 0, K + 2);
  for (let a = 0, at = b0 + 2; a < A; a++) {
    const c = P[at + 2]!;
    m0[a] = P[at]!;
    kind[a] = P[at + 1]!;
    F0[a] = 0;
    for (let e = 0; e < c; e++) { outStart[P[at + 3 + 2 * e]! + 2]!++; F0[a] = F0[a]! + P[at + 4 + 2 * e]!; }
    at += 3 + 2 * c;
  }
  for (let j = 0; j < K; j++) outStart[j + 2] = outStart[j + 2]! + outStart[j + 1]!;
  for (let a = 0, at = b0 + 2; a < A; a++) {
    const c = P[at + 2]!;
    for (let e = 0; e < c; e++) {
      const j = P[at + 3 + 2 * e]!;
      const slot = outStart[j + 1]!++;
      atomOf[slot] = a; share[slot] = P[at + 4 + 2 * e]!;
    }
    at += 3 + 2 * c;
  }
  for (let j = 0; j < (two ? 2 * K : K); j++) w[j] = 0;
  const S = P[sc0]!;
  for (let sc = 0, at = sc0 + 1; sc < S; sc++) {
    const p = P[at]!, side = P[at + 1]!, c1 = P[at + 2]!, c2 = P[at + 3]!, c3 = P[at + 4]!, d = P[at + 5]!;
    for (let a = 0; a < A; a++) { const own = (kind[a]! & 1) === side; m[a] = own ? m0[a]! : 0; F[a] = F0[a]!; }
    for (let e = 0; e < d; e++) m[P[at + 6 + e]!] = 0;
    let G = P[at + 6 + d]!, Q = P[at + 7 + d]!, R = P[at + 8 + d]!;
    at += 9 + d;
    let live = 0;
    let mass = 0;
    let s1 = 0, s2 = 0, s3 = 0;
    for (let a = 0; a < A; a++) {
      carved[a] = 0;
      if (!(m[a]! > 0)) continue;
      if (kind[a]! < 2) { mass += m[a]!; live++; continue; }
      const f = F[a]!;
      m[a] = 0; carved[a] = 1;
      s1 += f; s2 += f * f; s3 += f * f * f;
    }
    const hand = c1 > 0 || c2 > 0 || c3 > 0;
    if ((!hand && !(mass > 0)) || !(p > 0)) continue;
    if (mass > 0) for (let a = 0; a < A; a++) { m[a] = m[a]! / mass; id[a] = m[a]! < 1 ? 1 / (1 - m[a]!) : 0; }
    const L = Math.min(hand ? 2 : 3, live);
    // With three shown, each step passes over the other atoms; one with no share left adds nothing there and is
    // skipped, so the pass reads only those still with a share (`alive`, in order): the same terms, summed in the
    // same order, without visiting the atoms already emptied (about a third of them, 2026-12-10).
    // Each atom's g = m·F is kept beside it (`g`), written where F moves: the same product the pass would form.
    let nAlive = 0;
    if (L >= 3) for (let a = 0; a < A; a++) { const ga = m[a]! * F[a]!; g[a] = ga; if (ga > 0) alive[nAlive++] = a; }
    // L = 2: Σ_i g_i (G − g_i) / (1 − m_i) = G·Q2 − R2, with Q2 = Σ g/(1 − m) and R2 = Σ g²/(1 − m).
    if (L === 2) {
      Q = 0; R = 0;
      for (let a = 0; a < A; a++) { const ga = m[a]! * F[a]!; Q += ga * id[a]!; R += ga * ga * id[a]!; }
    }
    let prev = hand ? handShare(L, G, Q, R, c1, c2, c3, s1, s2, s3) : shareNow(L, G, Q, R);
    for (let r = 0; r < K; r++) {
      const idx = order(r);
      // The last outcome left is kept whenever nothing cheaper was: no sums to move.
      if (r === K - 1) { ws[idx] = prev; break; }
      for (let e = outStart[idx]!; e < outStart[idx + 1]!; e++) {
        const x = atomOf[e]!;
        const f0 = F[x]!;
        let f = f0 - share[e]!;
        if (f < 1e-12) f = 0;
        if (f === f0) continue;
        F[x] = f;
        if (carved[x] === 1) {
          s1 += f - f0; s2 += f * f - f0 * f0; s3 += f * f * f - f0 * f0 * f0;
          continue;
        }
        const mx = m[x]!;
        const go = mx * f0, gn = mx * f;
        G += gn - go;
        if (L === 2) {
          Q += (gn - go) * id[x]!;
          R += (gn * gn - go * go) * id[x]!;
        } else if (L >= 3) {
          g[x] = gn;
          const dx = 1 - mx;
          const idx_ = id[x]!;
          let dq = 0;
          let dr = 0;
          // x emptied: it adds nothing to any later pass (its share only falls), so it leaves the list, the rest in
          // order, in this same pass (`to` trails `k`; x is skipped below either way, so the sums are untouched).
          const leaves = !(gn > 0);
          let to = 0;
          for (let k = 0; k < nAlive; k++) {
            const j = alive[k]!;
            if (j === x) continue;
            if (leaves) alive[to++] = j;
            const gj = g[j]!;
            if (!(gj > 0)) continue;
            const dxj = dx - m[j]!;
            if (!(dxj > 1e-15)) continue;
            const c = (idx_ + id[j]!) / dxj; // c_xj + c_jx
            dq += gj * c;
            dr += gj * c * (gj + gn + go);
          }
          if (leaves) nAlive = to;
          Q += (gn - go) * dq;
          R += (gn - go) * dr;
        }
      }
      const next = hand ? handShare(L, G, Q, R, c1, c2, c3, s1, s2, s3) : shareNow(L, G, Q, R);
      ws[idx] = Math.max(0, prev - next);
      prev = next;
    }
    const o = two && side === 1 ? K : 0;
    for (let j = 0; j < K; j++) w[o + j] = w[o + j]! + p * ws[j]!;
  }
}

/** What an offer comes to once the player has picked, and maybe thrown one back (`settleOffer`). */
export interface Settled {
  /** P(the offer was thrown back). */
  thrown: number;
  /** The line it is thrown back over: an offer whose best is dearer to finish from. `suffix`: a hand of suffixes', where the offer can be of either side. */
  bar: number;
  suffix: number;
}

/**
 * An offer's value and the chance of ending on each outcome, from the chances `kept` that each is the best of the three
 * (`exactKeep`; for an offer that can be of two `sides`, a hand of prefixes' then a hand of suffixes'). Outcome `j` is
 * worth `V[T[t0 + j]]`. `rerollCost`: an Omen of Abyssal Echoes, Infinity for none. The player throws an offer back when
 * its best is dearer than the omen plus a fresh one, which is of the same side: the side was settled when the bone was used.
 * Fills `w` with where the player ends; returns Σ w·V plus the omen's average spend. `bars`: throw back over these instead.
 */
export function settleOffer(
  V: ArrayLike<number>, T: ArrayLike<number>, t0: number, K: number, sides: number, kept: ArrayLike<number>,
  rerollCost: number, w: { [i: number]: number }, out: Settled, bars?: { readonly prefix: number; readonly suffix: number },
): number {
  out.thrown = 0;
  out.bar = Infinity;
  out.suffix = Infinity;
  const chance = 1 / sides;
  let value = 0;
  for (let j = 0; j < K; j++) w[j] = 0;
  for (let s = 0; s < sides; s++) {
    const o = s * K;
    let fresh = 0;
    for (let j = 0; j < K; j++) if (kept[o + j]! > 0) fresh += V[T[t0 + j]!]! * kept[o + j]!;
    let bar = Infinity;
    let thrown = 0;
    if (rerollCost !== Infinity) {
      bar = bars ? (s === 0 ? bars.prefix : bars.suffix) : fresh / chance + rerollCost; // anything no worse than paying for a fresh offer is kept
      for (let j = 0; j < K; j++) if (V[T[t0 + j]!]! > bar) thrown += kept[o + j]!;
      if (s === 0) out.bar = bar; else out.suffix = bar;
    }
    if (thrown === 0) {
      value += fresh;
      for (let j = 0; j < K; j++) w[j] = w[j]! + kept[o + j]!;
      continue;
    }
    out.thrown += thrown;
    for (let j = 0; j < K; j++) {
      const v = V[T[t0 + j]!]!;
      const q = (v > bar ? 0 : kept[o + j]!) + thrown / chance * kept[o + j]!;
      w[j] = w[j]! + q;
      if (q > 0) value += q * v;
    }
    value += thrown * rerollCost;
  }
  return value;
}
