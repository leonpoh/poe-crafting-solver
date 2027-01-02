// Trade listings as one price, for "Fill in the price" (src/simple/FillPrice.tsx): the average of the cheapest
// `AVERAGE_OF` listings, in exalted orbs (the maintainer's rule, 2026-12-21: the average of the cheapest five).

/** One listing as the add-on reads it: its asking price, in the currency the seller chose. */
export interface Listing {
  readonly amount: number;
  readonly currency: string;
}

export const AVERAGE_OF = 5;

/** What a listing's price can be read with: the page's rates and the sheet's other orbs, in exalted orbs each. */
export interface ReadRates {
  readonly chaos?: number;
  readonly divine?: number;
  readonly orbs?: Readonly<Record<string, number | undefined>>;
}

/**
 * The price sheet's key (prices.json `currency`) for each currency the trade site lists prices in, by the trade
 * site's own id: cheap items are listed in Orbs of Augmentation and the like. aug, transmute and regal are ids read
 * off live listings (2026-12-07), chance too (2027-01-02: white Greatswords at 10 to 13 of them); alch, annul and vaal are the trade site's ids for the other basic orbs.
 */
export const TRADE_CURRENCY: Readonly<Record<string, string>> = {
  exalted: 'exalt', chaos: 'chaos', divine: 'divine',
  transmute: 'transmute', aug: 'augment', regal: 'regal', alch: 'alchemy', annul: 'annul', vaal: 'vaal', chance: 'chance',
};

function exaltsPer(currency: string, rates: ReadRates): number | undefined {
  if (currency === 'exalted') return 1;
  if (currency === 'divine') return rates.divine ?? rates.orbs?.divine;
  if (currency === 'chaos') return rates.chaos ?? rates.orbs?.chaos;
  const key = Object.prototype.hasOwnProperty.call(TRADE_CURRENCY, currency) ? TRADE_CURRENCY[currency] : undefined;
  return key === undefined ? undefined : rates.orbs?.[key];
}

export interface ListingsPrice {
  readonly price: number;
  /** How many listings it is the average of. */
  readonly used: number;
  /** Where every one of them asks for Orbs of Chance: the fewest and the most. No price box has that unit, so the page says it. */
  readonly chance?: { readonly low: number; readonly high: number };
}

/** The listings as one price. Null when none is in a currency the sheet prices. */
export function averageOfListings(listings: readonly Listing[], rates: ReadRates): ListingsPrice | null {
  const listed = listings.flatMap(({ amount, currency }) => {
    const per = exaltsPer(currency, rates);
    return per !== undefined && per > 0 && Number.isFinite(amount) && amount > 0 ? [{ amount, currency, price: amount * per }] : [];
  }).sort((a, b) => a.price - b.price).slice(0, AVERAGE_OF);
  if (listed.length === 0) return null;
  const amounts = listed.map((l) => l.amount);
  return {
    price: listed.reduce((a, b) => a + b.price, 0) / listed.length, used: listed.length,
    ...(listed.every((l) => l.currency === 'chance') ? { chance: { low: Math.min(...amounts), high: Math.max(...amounts) } } : {}),
  };
}
