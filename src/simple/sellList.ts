// The page's side of the shared price list (server/sellPrices.mjs): what a finished craft sells for, asked and saved by
// the "Sell it?" card (PriceCheck.tsx, SellPicks.tsx).
import { cleanSummary, type PricedTiers, type SellSpec, type SellSummary } from '../lib/sellPrice.ts';

/** The most a typed price may be, in exalted orbs: past it the box reads as a typo. */
export const MAX_PRICE = 1e9;

export interface ListAnswer { readonly summary: SellSummary | null; readonly listed: boolean; readonly noBase: boolean }

/** What the shared list says about the spec (a look-up), or with `typed`, after saving it: `listed` when the craft went
 *  on Profit crafts. Null when the server can't be reached or answered no. */
export async function askList(spec: SellSpec, typed?: { readonly price: number; readonly tiers?: PricedTiers | undefined }, share?: string): Promise<ListAnswer | null> {
  const r = await fetch(typed === undefined ? '/api/sellprice' : '/api/profit/price', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(typed === undefined ? { spec } : { spec, ...typed, ...(share ? { share } : {}) }),
  });
  if (!r.ok) return null;
  const j = await r.json() as { summary?: unknown; listed?: unknown; why?: unknown };
  return { summary: cleanSummary(j?.summary), listed: j?.listed === true, noBase: j?.why === 'no base price' };
}
