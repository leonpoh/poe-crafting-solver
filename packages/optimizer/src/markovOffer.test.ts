import { describe, it, expect } from 'vitest';
import { atomBlock, exactKeep, heldFew, heldSets, heldShares, offerTail, shownBeside, type OfferAtom } from './markovOffer.ts';

describe('offerTail — P(every mod an offer shows lies in a set)', () => {
  it('a move that records no pool is three independent draws', () => {
    expect(offerTail(0.5, 3, 0)).toBeCloseTo(0.125, 12);
    expect(offerTail(0.5, 1, 0)).toBeCloseTo(0.5, 12);
  });

  it('a boss draw shows three DIFFERENT mods: hypergeometric', () => {
    // Pool of 4, the set holds 3 of them: C(3,3)/C(4,3) = 1/4, where independent draws gave 27/64.
    expect(offerTail(0.75, 3, 4)).toBeCloseTo(0.25, 12);
    // The set holds 2 of 4: no offer of three fits inside it.
    expect(offerTail(0.5, 3, 4)).toBe(0);
    expect(offerTail(1, 3, 4)).toBeCloseTo(1, 12);
  });

  it('a pool smaller than the offer is shown whole, so its best is always there', () => {
    // Two mods, both shown: every offer contains the better one, so the set holding only the worse one
    // never holds the whole offer — where independent draws left it (1/2)³ = 1/8.
    expect(offerTail(0.5, 3, 2)).toBe(0);
    expect(offerTail(1, 3, 2)).toBeCloseTo(1, 12);
  });

  it('nothing in the set, nothing kept from it', () => {
    expect(offerTail(0, 3, 0)).toBe(0);
    expect(offerTail(0, 3, 5)).toBe(0);
  });
});

// A DESECRATION SHOWS THREE DIFFERENT MODS, boss draw or weighted (confirmed by a player, 2026-11-17).

/**
 * P(keep each outcome), drawn by brute force: every ordered run of `offer` distinct mods by weight, each
 * mod then landing an outcome by its own shares, the cheapest outcome (lowest rank) kept.
 */
function brute(atoms: readonly OfferAtom[], K: number, offer: number, rank: readonly number[]): number[] {
  const W = atoms.reduce((a, x) => a + x.m, 0);
  const keep = new Array<number>(K).fill(0);
  const L = Math.min(offer, atoms.length);
  const walk = (used: number[], left: number, p: number): void => {
    if (used.length === L) {
      // every combination of the shown mods' outcomes
      const go = (d: number, q: number, best: number): void => {
        if (d === used.length) { keep[best] = keep[best]! + p * q; return; }
        for (const [j, f] of atoms[used[d]!]!.outs) go(d + 1, q * f, best < 0 || rank[j]! < rank[best]! ? j : best);
      };
      go(0, 1, -1);
      return;
    }
    atoms.forEach((x, i) => { if (!used.includes(i)) walk([...used, i], left - x.m, p * x.m / left); });
  };
  walk([], W, 1);
  return keep;
}

function solved(atoms: readonly OfferAtom[], K: number, offer: number, rank: readonly number[]): number[] {
  const order = rank.map((_, j) => j).sort((x, y) => rank[x]! - rank[y]!);
  const w = new Array<number>(K).fill(0);
  exactKeep(atomBlock(atoms), 0, K, offer, (r) => order[r]!, w);
  return w;
}

describe('exactKeep — a weighted Desecration (a bone with no boss omen), mod by mod', () => {
  it('is hypergeometric for equal whole mods, as a boss draw is', () => {
    // Six equal mods, the four cheapest-to-keep outcomes' mods each one outcome: P(no mod of outcome 0..1)…
    const atoms: OfferAtom[] = [0, 1, 2, 3, 4, 5].map((j) => ({ m: 1, outs: [[j, 1]] }));
    const w = solved(atoms, 6, 3, [0, 1, 2, 3, 4, 5]);
    // The worst two are kept only if all three shown lie in {4,5}: impossible; the best is shown half the time.
    expect(w[0]).toBeCloseTo(1 - (5 * 4 * 3) / (6 * 5 * 4), 12);
    expect(w[4]).toBe(0);
    expect(w[5]).toBe(0);
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });

  it('matches every distinct draw exactly, mods split across tiers and buckets', () => {
    let seed = 11;
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let trial = 0; trial < 40; trial++) {
      const K = 2 + Math.floor(rnd() * 5);
      const n = 1 + Math.floor(rnd() * 7);
      const atoms: OfferAtom[] = [];
      for (let a = 0; a < n; a++) {
        const outs: [number, number][] = [];
        let left = 1;
        const parts = 1 + Math.floor(rnd() * 3);
        for (let q = 0; q < parts; q++) {
          const f = q === parts - 1 ? left : left * rnd();
          left -= f;
          outs.push([Math.floor(rnd() * K), f]);
        }
        atoms.push({ m: 100 + rnd() * 9000, outs });
      }
      const rank = Array.from({ length: K }, () => rnd());
      const truth = brute(atoms, K, 3, rank);
      const got = solved(atoms, K, 3, rank);
      for (let j = 0; j < K; j++) expect(got[j]).toBeCloseTo(truth[j]!, 10);
    }
  });

  it('a pool smaller than the offer is shown whole, so its best is always kept', () => {
    const atoms: OfferAtom[] = [{ m: 9000, outs: [[1, 1]] }, { m: 10, outs: [[0, 1]] }];
    expect(solved(atoms, 2, 3, [0, 1])).toEqual([1, 0]);
  });

  it('a white boots pool: the exact distinct draw, where the old class reading missed by a point', () => {
    // A white boots' prefix bone pool beside movement speed (2026-11-24): Life is wanted at its four best
    // tiers, 4/9 of its weight. P(Life is shown at a wanted tier) drawn exactly is 31.6%.
    const atoms: OfferAtom[] = [
      { m: 9000, outs: [[0, 4 / 9], [1, 5 / 9]] }, { m: 9000, outs: [[1, 1]] }, { m: 4000, outs: [[1, 1]] },
      { m: 7000, outs: [[1, 1]] }, { m: 6000, outs: [[1, 1]] },
    ];
    expect(solved(atoms, 2, 3, [0, 1])[0]).toBeCloseTo(0.3164, 4);
  });
});

describe('exactKeep — junk already on the side, each set it could be a scenario', () => {
  it('mixes the exact draw over every held set, as likely as drawing it by weight', () => {
    // Boots-like: Life (wanted at 2/9 of its weight) beside four junk mods, one of which the item holds.
    const life: OfferAtom = { m: 9000, outs: [[0, 2 / 9], [1, 7 / 9]] };
    const junk = [9000, 4000, 7000, 6000];
    const atoms: OfferAtom[] = [life, ...junk.map((m) => ({ m, outs: [[2, 1]] as [number, number][] }))];
    const sets = heldSets(junk, 1);
    expect(sets.map((x) => x.p)).toEqual(junk.map((w) => w / 26000));
    const rank = [0, 1, 2];
    const truth = [0, 0, 0];
    for (const set of sets) {
      const left = atoms.filter((_, a) => a === 0 || !set.drop.includes(a - 1));
      brute(left, 3, 3, rank).forEach((x, j) => { truth[j] = truth[j]! + set.p * x; });
    }
    const order = [0, 1, 2];
    const w = [0, 0, 0];
    exactKeep(atomBlock(atoms, sets.map((x) => ({ p: x.p, drop: x.drop.map((j) => j + 1) }))), 0, 3, 3, (r) => order[r]!, w);
    for (let j = 0; j < 3; j++) expect(w[j]).toBeCloseTo(truth[j]!, 12);
  });
});

describe('heldShares — which junk families the side already holds', () => {
  it('is the weight share for one held mod, and sums to the count held', () => {
    expect(heldShares([1, 3], 1)).toEqual([0.25, 0.75]);
    const q = heldShares([9000, 9000, 4000, 7000, 6000], 2);
    expect(q.reduce((a, b) => a + b, 0)).toBeCloseTo(2, 9);
    expect(Math.max(...q)).toBeLessThanOrEqual(1);
    expect(heldShares([5, 5], 0)).toEqual([0, 0]);
  });
});

describe('heldFew — many sets of held junk, read by four', () => {
  it('shows a wanted mod as often as every set in turn, where one averaged pool read it too rare', () => {
    const junk = [8800, 8000, 8000, 8000, 8000, 8000, 7500, 3750, 3000, 1500, 1000];
    const want: OfferAtom = { m: 2500, outs: [[0, 1]] };
    const shown = (ms: readonly number[], scenarios: readonly { p: number; drop: readonly number[] }[]): number => {
      const w = [0, 0];
      exactKeep(atomBlock([want, ...ms.map((m) => ({ m, outs: [[1, 1]] as [number, number][] }))], scenarios.map((x) => ({ p: x.p, drop: x.drop.map((j) => j + 1) }))), 0, 2, 3, (r) => r, w);
      return w[0]!;
    };
    for (const held of [2, 3]) {
      const sets = heldSets(junk, held);
      const bins = heldFew(sets, sets.map((x) => shownBeside(junk.filter((_, j) => !x.drop.includes(j)), 2500)), 4);
      expect(bins.length).toBeLessThanOrEqual(4);
      expect(bins.reduce((a, x) => a + x.p, 0)).toBeCloseTo(1, 12);
      const truth = shown(junk, sets);
      const q = heldShares(junk, held);
      expect(Math.abs(shown(junk, bins) / truth - 1)).toBeLessThan(0.003);
      expect(shown(junk.map((m, j) => m * (1 - q[j]!)), [{ p: 1, drop: [] }]) / truth).toBeLessThan(0.99);
    }
  });
});
