import { describe, it, expect } from 'vitest';
import { atomBlock, exactKeep, heldFew, heldSets, heldShares, offerTail, settleOffer, shownBeside, type OfferAtom } from './markovOffer.ts';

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
  exactKeep(atomBlock(atoms, [{ p: 1, side: 0, drop: [] }]), 0, K, offer, (r) => order[r]!, w);
  return w;
}

describe('exactKeep — a weighted Desecration (a bone with no boss omen), mod by mod', () => {
  it('is hypergeometric for equal whole mods, as a boss draw is', () => {
    // Six equal mods, the four cheapest-to-keep outcomes' mods each one outcome: P(no mod of outcome 0..1)…
    const atoms: OfferAtom[] = [0, 1, 2, 3, 4, 5].map((j) => ({ m: 1, side: 0, carved: false, outs: [[j, 1]] }));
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
        atoms.push({ m: 100 + rnd() * 9000, side: 0, carved: false, outs });
      }
      const rank = Array.from({ length: K }, () => rnd());
      const truth = brute(atoms, K, 3, rank);
      const got = solved(atoms, K, 3, rank);
      for (let j = 0; j < K; j++) expect(got[j]).toBeCloseTo(truth[j]!, 10);
    }
  });

  it('a pool smaller than the offer is shown whole, so its best is always kept', () => {
    const atoms: OfferAtom[] = [{ m: 9000, side: 0, carved: false, outs: [[1, 1]] }, { m: 10, side: 0, carved: false, outs: [[0, 1]] }];
    expect(solved(atoms, 2, 3, [0, 1])).toEqual([1, 0]);
  });

  it('a white boots pool: the exact distinct draw, where the old class reading missed by a point', () => {
    // A white boots' prefix bone pool beside movement speed (2026-11-24): Life is wanted at its four best
    // tiers, 4/9 of its weight. P(Life is shown at a wanted tier) drawn exactly is 31.6%.
    const atoms: OfferAtom[] = [
      { m: 9000, side: 0, carved: false, outs: [[0, 4 / 9], [1, 5 / 9]] }, { m: 9000, side: 0, carved: false, outs: [[1, 1]] }, { m: 4000, side: 0, carved: false, outs: [[1, 1]] },
      { m: 7000, side: 0, carved: false, outs: [[1, 1]] }, { m: 6000, side: 0, carved: false, outs: [[1, 1]] },
    ];
    expect(solved(atoms, 2, 3, [0, 1])[0]).toBeCloseTo(0.3164, 4);
  });
});

describe('exactKeep — the hand a bone deals (bone.ts): one side, one desecrated mod for certain', () => {
  /** P(keep each outcome) of a hand of one side, every way it can be dealt; the best (lowest rank) kept. */
  const hand = (atoms: readonly OfferAtom[], K: number, rank: readonly number[]): number[] => {
    const keep = new Array<number>(K).fill(0);
    const of = (carved: boolean): number[] => atoms.flatMap((a, i) => (a.carved === carved ? [i] : []));
    const land = (shown: readonly number[], p: number): void => {
      const go = (d: number, q: number, best: number): void => {
        if (d === shown.length) { keep[best] = keep[best]! + p * q; return; }
        for (const [j, f] of atoms[shown[d]!]!.outs) go(d + 1, q * f, best < 0 || rank[j]! < rank[best]! ? j : best);
      };
      go(0, 1, -1);
    };
    // Slot by slot: the first desecrated where there is one, each later slot so 8% of the time (a kind that has run out leaves the other).
    const deal = (shown: readonly number[], p: number): void => {
      const plain = of(false).filter((i) => !shown.includes(i)), carved = of(true).filter((i) => !shown.includes(i));
      if (shown.length === 3 || plain.length + carved.length === 0) { land(shown, p); return; }
      const c = carved.length === 0 ? 0 : plain.length === 0 || shown.length === 0 ? 1 : 0.08;
      const W = plain.reduce((x, i) => x + atoms[i]!.m, 0);
      if (c > 0) for (const i of carved) deal([...shown, i], p * c / carved.length);
      if (c < 1) for (const i of plain) deal([...shown, i], p * (1 - c) * atoms[i]!.m / W);
    };
    deal([], 1);
    return keep;
  };
  let seed = 7;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const random = (K: number, side: number, plain: number, carved: number): OfferAtom[] => Array.from({ length: plain + carved }, (_, i) => {
    const f = rnd();
    return { m: i < plain ? 100 + rnd() * 9000 : 1, side, carved: i >= plain, outs: rnd() < 0.5 ? [[Math.floor(rnd() * K), 1]] : [[Math.floor(rnd() * K), f], [Math.floor(rnd() * K), 1 - f]] };
  });

  it('matches every hand dealt one by one, whatever is left of either kind', () => {
    for (let plain = 0; plain <= 5; plain++) for (let carved = 0; carved <= 4; carved++) {
      if (plain + carved === 0) continue;
      const K = 5, atoms = random(K, 0, plain, carved), rank = Array.from({ length: K }, () => rnd());
      // Where two or three plain mods are left short, the hand is dealt out of what there is: carvedCounts reads counts, not slots.
      if (plain > 0 && plain < 3 && carved > 1) continue;
      const got = solved(atoms, K, 3, rank);
      hand(atoms, K, rank).forEach((x, j) => { expect(got[j], `${plain} + ${carved}, outcome ${j}`).toBeCloseTo(x, 10); });
    }
  });

  it('gives each side its own half of the weights, and a reroll stays on its side', () => {
    const K = 4, P = random(K, 0, 5, 2), S = random(K, 1, 4, 0), V = [3, 10, 40, 90], T = [0, 1, 2, 3];
    const kept = new Array<number>(2 * K).fill(0), w = new Array<number>(K).fill(0);
    exactKeep(atomBlock([...P, ...S], [{ p: 0.5, side: 0, drop: [] }, { p: 0.5, side: 1, drop: [] }]), 0, K, 3, (r) => r, kept);
    const own = [P, S].map((x) => hand(x.map((a) => ({ ...a, side: 0 })), K, V));
    for (let j = 0; j < K; j++) { expect(kept[j]).toBeCloseTo(own[0]![j]! / 2, 12); expect(kept[K + j]).toBeCloseTo(own[1]![j]! / 2, 12); }
    const out = { thrown: 0, bar: 0, suffix: 0 };
    const value = settleOffer(V, T, 0, K, 2, kept, 5, w, out);
    const best = own.map((q) => { const f = q.reduce((x, p, j) => x + p * V[j]!, 0); return q.reduce((x, p, j) => x + p * Math.min(V[j]!, f + 5), 0); });
    expect(value).toBeCloseTo((best[0]! + best[1]!) / 2, 10);
    expect(w.reduce((x, y) => x + y, 0)).toBeCloseTo(1, 12);
    expect(out.bar).toBeCloseTo(own[0]!.reduce((x, p, j) => x + p * V[j]!, 0) + 5, 10);
    expect(out.suffix).toBeCloseTo(own[1]!.reduce((x, p, j) => x + p * V[j]!, 0) + 5, 10);
  });
});

describe('exactKeep — junk already on the side, each set it could be a scenario', () => {
  it('mixes the exact draw over every held set, as likely as drawing it by weight', () => {
    // Boots-like: Life (wanted at 2/9 of its weight) beside four junk mods, one of which the item holds.
    const life: OfferAtom = { m: 9000, side: 0, carved: false, outs: [[0, 2 / 9], [1, 7 / 9]] };
    const junk = [9000, 4000, 7000, 6000];
    const atoms: OfferAtom[] = [life, ...junk.map((m) => ({ m, side: 0, carved: false, outs: [[2, 1]] as [number, number][] }))];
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
    exactKeep(atomBlock(atoms, sets.map((x) => ({ p: x.p, side: 0, drop: x.drop.map((j) => j + 1) }))), 0, 3, 3, (r) => order[r]!, w);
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
    const want: OfferAtom = { m: 2500, side: 0, carved: false, outs: [[0, 1]] };
    const shown = (ms: readonly number[], scenarios: readonly { p: number; drop: readonly number[] }[]): number => {
      const w = [0, 0];
      exactKeep(atomBlock([want, ...ms.map((m) => ({ m, side: 0, carved: false, outs: [[1, 1]] as [number, number][] }))], scenarios.map((x) => ({ p: x.p, side: 0, drop: x.drop.map((j) => j + 1) }))), 0, 2, 3, (r) => r, w);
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
