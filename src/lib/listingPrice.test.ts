import { describe, it, expect } from 'vitest';
import { averageOfListings } from './listingPrice.ts';
import { searchOfUrl, tradeQuery, tradeUrl } from './tradeLink.ts';

// "Fill in the price": the average of the cheapest five listings, in exalted orbs, from the search the link opens.
const rates = { divine: 100, chaos: 10, orbs: { augment: 0.5 } };
const l = (amount: number, currency = 'exalted') => ({ amount, currency });

describe('the listings as one price', () => {
  it('averages the cheapest five, whatever currency each is in', () => {
    expect(averageOfListings([l(2, 'divine'), l(50), l(9, 'chaos'), l(100, 'aug'), l(70), l(10)], rates))
      .toEqual({ price: (10 + 50 + 50 + 70 + 90) / 5, used: 5 });
  });
  it('averages what there is when fewer are listed', () => {
    expect(averageOfListings([l(10), l(20)], rates)).toEqual({ price: 15, used: 2 });
  });
  it('leaves out a currency the sheet has no price for, and says nothing when that is all there is', () => {
    expect(averageOfListings([l(1, 'mirror'), l(30)], rates)).toEqual({ price: 30, used: 1 });
    expect(averageOfListings([l(1, 'mirror'), l(1, 'vaal'), l(1, 'constructor'), l(0)], rates)).toBeNull();
    expect(averageOfListings([], rates)).toBeNull();
  });
});

describe('the search a trade link opens', () => {
  const search = { league: 'Fate of the Vaal', baseName: 'Gold Amulet', rarity: 'normal', stats: [], minItemLevel: 82, craftable: true } as const;
  it('is read back whole', () => {
    expect(searchOfUrl(tradeUrl(search))).toEqual({ league: search.league, query: tradeQuery(search) });
  });
  it('is nothing for any other address', () => {
    for (const u of ['', 'https://example.com/trade2/search/poe2/X?q={}', 'https://www.pathofexile.com/trade2/search/poe2/X', 'https://www.pathofexile.com/trade2/search/poe2/X?q=nope']) expect(searchOfUrl(u)).toBeNull();
  });
});
