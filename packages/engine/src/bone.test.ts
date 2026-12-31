import { describe, it, expect } from 'vitest';
import { boneAllIn, boneOffers, carvedCounts, dealBone, desecrationOfferChance, type BoneCard } from './bone.ts';
import { loadPatch } from './loadPatch.ts';
import type { ItemBase, ItemState, Mod, PatchData } from './types.ts';

// What a bone offers (bone.ts). Each expectation is worked out here from the rule's words, or counted from dealt hands.
const card = (side: 'prefix' | 'suffix', carved: boolean, w = 1): BoneCard => ({ side, carved, w });
const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

describe('how many of the three offers are desecrated', () => {
  it('one for certain, each other 8% of the time', () => {
    expect(carvedCounts(8, 12)).toEqual([0, 0.92 * 0.92, expect.closeTo(2 * 0.08 * 0.92, 12), expect.closeTo(0.0064, 12)]);
    expect(carvedCounts(8, 12).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });
  it('never more than there are, none where the side has none, all where nothing else is left', () => {
    expect(carvedCounts(0, 9)).toEqual([1, 0, 0, 0]);
    expect(carvedCounts(1, 9)).toEqual([0, 1, 0, 0]);
    expect(carvedCounts(2, 9)).toEqual([0, expect.closeTo(0.8464, 12), expect.closeTo(0.1536, 12), 0]);
    expect(carvedCounts(5, 0)).toEqual([0, 0, 0, 1]);
    expect(carvedCounts(2, 0)).toEqual([0, 0, 1, 0]);
  });
  // 200 bones on a bow with one prefix open (Krakenbul, 2026-12-26): 0, 170, 30, 0. One pool by weight expects 13, 58, 86, 43.
  it('fits the 200 counted bones, as one pool by weight cannot', () => {
    const chi = (expected: readonly number[]): number => [0, 170, 30, 0].reduce((s, n, k) => (expected[k]! === 0 ? s + (n > 0 ? Infinity : 0) : s + (n - expected[k]!) ** 2 / expected[k]!), 0);
    expect(chi(carvedCounts(8, 12).map((p) => 200 * p))).toBeLessThan(5.99); // two degrees of freedom, 5%
    expect(chi([13, 58, 86, 43])).toBeGreaterThan(200);
  });
});

describe('the chance a mod is offered', () => {
  const cards = [card('prefix', false, 10), card('prefix', false, 30), card('prefix', false, 60), card('prefix', true), card('prefix', true), card('suffix', false, 5), card('suffix', false, 5)];
  it('matches hands dealt one after another, both sides open', () => {
    const p = boneOffers(cards), rng = seeded(7), seen = new Array<number>(cards.length).fill(0), n = 200_000;
    for (let i = 0; i < n; i++) {
      const hand = dealBone(cards, rng);
      expect(new Set(hand).size === hand.length && new Set(hand.map((j) => cards[j]!.side)).size === 1).toBe(true);
      for (const j of hand) seen[j]!++;
    }
    p.forEach((x, j) => { expect(Math.abs(seen[j]! / n - x)).toBeLessThan(5 * Math.sqrt(x * (1 - x) / n) + 1e-9); });
  });
  it('all offers in a set: one less the chance that any other is offered', () => {
    cards.forEach((_, j) => { expect(1 - boneAllIn(cards, cards.map((__, x) => (x === j ? 0 : 1)))).toBeCloseTo(boneOffers(cards)[j]!, 12); });
    expect(boneAllIn(cards, cards.map(() => 1))).toBeCloseTo(1, 12);
  });
});

describe('desecrationOfferChance', () => {
  const mod = (id: string, type: 'prefix' | 'suffix', source: 'normal' | 'desecrated', tiers: [number, number][], tags: string[] = []): Mod =>
    ({ id, source, type, family: `F${id}`, tags, text: null, tiers: tiers.map(([ilvl, weight], i) => ({ name: `t${i}`, ilvl, weight, ranges: [] })) });
  const mods = [
    mod('N1', 'prefix', 'normal', [[1, 6], [60, 4]]), mod('N2', 'prefix', 'normal', [[1, 20]]), mod('N3', 'prefix', 'normal', [[1, 70]]),
    mod('D1', 'prefix', 'desecrated', [[65, 2500]], ['kurgal_mod']), mod('S1', 'suffix', 'normal', [[1, 5]]), mod('S2', 'suffix', 'normal', [[1, 5]]),
  ];
  const base: ItemBase = { id: 'B', name: 'B', category: 'Wands', pools: {
    normal: { prefixes: ['N1', 'N2', 'N3'], suffixes: ['S1', 'S2'] }, desecrated: { prefixes: ['D1'], suffixes: [] }, essence: { prefixes: [], suffixes: [] } } };
  const data: PatchData = { patch: 't', mods: new Map(mods.map((m) => [m.id, m])), bases: new Map([['B', base]]) };
  const item = (prefixes: string[] = [], level = 100): ItemState => ({ base, level, rarity: 'rare', prefixes: prefixes.map((modId) => ({ modId, tierName: 't0' })), suffixes: [] });
  // Two of N1 (10), N2 (20), N3 (70) beside the lone desecrated one: N1 first, or after N2, or after N3.
  const n1 = 0.1 + 0.2 * 10 / 80 + 0.7 * 10 / 30;

  it('the side is settled first, and its one desecrated mod is then certain', () => {
    expect(desecrationOfferChance(data, item(), 'D1')).toBeCloseTo(0.5, 12);
    expect(desecrationOfferChance(data, item(), 'D1', { constrainTo: 'prefix' })).toBeCloseTo(1, 12);
    expect(desecrationOfferChance(data, item(), 'N1', { constrainTo: 'prefix' })).toBeCloseTo(n1, 12);
    expect(desecrationOfferChance(data, item(), 'N1')).toBeCloseTo(n1 / 2, 12);
    expect(desecrationOfferChance(data, item(), 'S1')).toBeCloseTo(0.5, 12);
  });
  it('a tier counts only when the mod rolls it, and a reroll helps only on the side settled', () => {
    expect(desecrationOfferChance(data, item(), 'N1', { minTierIndex: 1 })).toBeCloseTo(0.4 * n1 / 2, 12);
    expect(desecrationOfferChance(data, item(), 'N1', { reroll: true })).toBeCloseTo((1 - (1 - n1) ** 2) / 2, 12);
    expect(desecrationOfferChance(data, item(), 'D1', { reroll: true })).toBeCloseTo(0.5, 12);
  });
  it('a boss omen: only sides where that boss has a mod', () => {
    expect(desecrationOfferChance(data, item(), 'D1', { boss: 'blackblooded' })).toBe(1);
    expect(desecrationOfferChance(data, item(), 'D1', { boss: 'liege' })).toBe(0);
    expect(desecrationOfferChance(data, item(), 'N1', { boss: 'blackblooded' })).toBe(0);
  });
  it('0 for a family on the item, a full side, a mod above the item level, or an unknown mod', () => {
    expect(desecrationOfferChance(data, item(['N1']), 'N1')).toBe(0);
    expect(desecrationOfferChance(data, item(['N1', 'N2', 'N3']), 'D1')).toBe(0);
    expect(desecrationOfferChance(data, item([], 60), 'D1')).toBe(0);
    expect(desecrationOfferChance(data, item(), 'NOPE')).toBe(0);
  });
  it('real bases: the chances add up to three', () => {
    const real = loadPatch('data/patches/0.5.0');
    for (const id of ['Bows', 'Rings', 'Helmets_int']) {
      const b = real.bases.get(id)!, it0: ItemState = { base: b, level: 82, rarity: 'rare', prefixes: [], suffixes: [] };
      const all = [b.pools.normal, b.pools.desecrated].flatMap((p) => [...p.prefixes, ...p.suffixes]);
      expect(all.reduce((s, m) => s + desecrationOfferChance(real, it0, m), 0)).toBeCloseTo(3, 9);
    }
  });
});
