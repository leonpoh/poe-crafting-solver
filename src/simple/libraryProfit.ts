// The library's "Best profit" (the maintainer's call, 2026-12-04): each craft's cost against what the finished item
// sells for, from the shared price list (server/sellPrices.mjs: prices players checked with the price check extension,
// each with its time). The library never searches the trade site itself, not even through the extension: a whole
// library of searches would run into the trade site's limits within minutes and reads as automation. A craft nobody
// checked shows no price, and opening it checks it (PriceCheck.tsx, one search for the player's click).
//
// A grade's sell price is looked up under the spec its opened plan's Price check card uses (`specOf` of the page's
// base and targets), so a price checked there shows here and the other way round: a saved plan's craft code is what
// the page opens, else the grade's targets as `recipeCraft` opens them. Pure but for `fetchSells`.
import type { PatchData } from '../../packages/engine/src/types.ts';
import { cleanSummary, specOf, type SellSpec, type SellSummary } from '../lib/sellPrice.ts';
import { craftSpec } from './sellQuality.ts';
import { decodeCraft } from './share.ts';
import { gradeTargets } from './recipes.ts';
import { consideredGrades, shownGrade, sortEntries, type Entry, type EntryGrade, type Filters } from './libraryBrowse.ts';

/** What a grade's sell price is kept under on the page: the entry's key and the grade's id. */
export const sellKey = (e: Entry, gradeId: string): string => `${e.key}|${gradeId}`;
export type Sells = ReadonlyMap<string, SellSummary>;

/** The spec a grade's Price check card asks the shared list about, or null when it has no wanted mod. */
export function gradeSpec(data: PatchData, e: Entry, gradeId: string, league: string): SellSpec | null {
  // The page opens a recipe grade from its saved plan only when it has one (RecipeLibrary `openGrade`, `shareLink`).
  const rec = e.recipe?.recipe.grades[gradeId];
  const code = e.craft ?? (rec?.share ? rec.craft : undefined);
  const decoded = code ? decodeCraft(code, data) : null;
  if (decoded && decoded.dropped === 0) {
    return decoded.craft.targets.length > 0 ? craftSpec(data, decoded.craft.baseId, league, decoded.craft.targets, decoded.craft.baseName ?? (e.base || undefined), decoded.craft.quality) : null;
  }
  if (e.craft || !e.recipe) return null;
  const targets = gradeTargets(data, e.recipe.recipe, gradeId).targets;
  // The recipe's own base ("Gold Amulet", the one poe.ninja's wearers have), as the opened plan's card searches it.
  return targets.length > 0 ? specOf(e.baseId, league, targets, e.base || undefined) : null;
}

/** Every grade's spec in the list, keyed as `sellKey`. */
export function specsOf(data: PatchData, entries: readonly Entry[], league: string): { key: string; spec: SellSpec }[] {
  const out: { key: string; spec: SellSpec }[] = [];
  for (const e of entries) {
    for (const g of e.grades) {
      const spec = gradeSpec(data, e, g.id, league);
      if (spec) out.push({ key: sellKey(e, g.id), spec });
    }
  }
  return out;
}

/** The most specs one look-up sends: the server's MAX_MANY. */
const MAX_MANY = 1000;

/** The shared list's prices for these specs (POST /api/sellprice/many); null when it can't be reached. */
export async function fetchSells(specs: readonly { key: string; spec: SellSpec }[]): Promise<Map<string, SellSummary> | null> {
  const out = new Map<string, SellSummary>();
  for (let i = 0; i < specs.length; i += MAX_MANY) {
    const part = specs.slice(i, i + MAX_MANY);
    const r = await fetch('/api/sellprice/many', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ specs: part.map((s) => s.spec) }),
    });
    if (!r.ok) return null;
    const j = await r.json() as { summaries?: unknown };
    if (!Array.isArray(j?.summaries)) return null;
    part.forEach((s, k) => {
      const sum = cleanSummary((j.summaries as unknown[])[k]);
      if (sum) out.set(s.key, sum);
    });
  }
  return out;
}

/**
 * A grade's profit: the sell price less the craft's cost, both in exalted orbs, read through the cost's bound the way
 * the Price check card reads it. A cost of "at most C" makes at least `price - C`, and a cost of "at least C" at most
 * `price - C`, whatever the sign: a loss is shown as a loss, never hidden (the maintainer's call, 2026-12-07). Only a
 * bound that says the craft pays is a sure profit (`surelyPays`).
 * `bound` is the profit's: 'exact' (about), 'lower' (at least) or 'upper' (at most).
 */
export interface Profit {
  readonly gradeId: string;
  readonly price: number;
  readonly profit: number;
  readonly bound: 'exact' | 'lower' | 'upper';
  readonly sell: SellSummary;
}
export function profitOf(e: Entry, g: EntryGrade, sells: Sells): Profit | null {
  const sell = sells.get(sellKey(e, g.id));
  if (!sell || !g.cost) return null;
  const cost = g.cost.exalts;
  const profit = sell.price - cost;
  if (g.cost.bound === 'exact') return { gradeId: g.id, price: sell.price, profit, bound: 'exact', sell };
  return { gradeId: g.id, price: sell.price, profit, bound: g.cost.bound === 'upper' ? 'lower' : 'upper', sell };
}

/** Whether a profit is sure to be one: an exact or "at least" profit above zero, never an "at most". */
export const surelyPays = (p: Profit): boolean => p.profit > 0 && p.bound !== 'upper';

/**
 * Whether a profit's sign is known, so a sentence can say "more" or "less" than the craft costs: exact, an "at least"
 * at or above zero, or an "at most" below it. A price above a cost of "at least C" (or below one of "at most C") says
 * neither: until 2026-12-11 the library's sell line read those as "at least X more" and "at least X less".
 */
export const signKnown = (p: Profit): boolean => p.bound === 'exact' || (p.bound === 'lower' ? p.profit >= 0 : p.profit < 0);

/**
 * A profit's colour class: green for a gain, red for a loss, none when its bound cannot tell which (`signKnown`). Until
 * 2026-12-12 the Profit crafts row and the library card's grade line coloured "≤ +1 div" green and "≥ −1 div" red.
 */
export const signClass = (p: Profit): '' | 'lib-gain' | 'lib-loss' => (!signKnown(p) ? '' : p.profit >= 0 ? 'lib-gain' : 'lib-loss');

/** The entry's best profit among the grades the filters consider whose sign is known (`signKnown`): what its sell line says. */
export function toldProfit(e: Entry, f: Filters, sells: Sells): Profit | undefined {
  let best: Profit | undefined;
  for (const g of consideredGrades(e, f)) {
    const p = profitOf(e, g, sells);
    if (p && signKnown(p) && (!best || p.profit > best.profit)) best = p;
  }
  return best;
}

/** The entry's best profit among the grades the filters consider: what "Best profit" sorts by. */
export function bestProfit(e: Entry, f: Filters, sells: Sells): Profit | undefined {
  let best: Profit | undefined;
  for (const g of consideredGrades(e, f)) {
    const p = profitOf(e, g, sells);
    if (p && (!best || p.profit > best.profit)) best = p;
  }
  return best;
}

/** The grade a Profit crafts row shows (ProfitList.tsx): the one with the best profit that can be told, else the one
 *  a card prints its numbers for (the grade switch's, else the cheapest). When that one has neither a cost nor a price
 *  (a craft not worked out yet, whose grades "Check one craft" prices from their specs alone), the first considered
 *  grade the list holds a price for, so the row shows the price instead of "Not checked yet". */
export function bestGradeOf(e: Entry, f: Filters, sells: Sells | undefined): EntryGrade | undefined {
  const best = sells ? bestProfit(e, f, sells) : undefined;
  const found = best && e.grades.find((g) => g.id === best.gradeId);
  if (found) return found;
  const shown = shownGrade(e, f);
  if (!sells || !shown || shown.cost || sells.has(sellKey(e, shown.id))) return shown;
  return consideredGrades(e, f).find((g) => sells.has(sellKey(e, g.id))) ?? shown;
}

/** Any price the list holds for one of the entry's grades the filters consider (even one whose profit can't be told). */
export function anySell(e: Entry, f: Filters, sells: Sells): SellSummary | undefined {
  for (const g of consideredGrades(e, f)) {
    const s = sells.get(sellKey(e, g.id));
    if (s) return s;
  }
  return undefined;
}

/**
 * "Best profit": the crafts with a profit that can be told first, most profit first (a bound by its own number), then
 * the rest as "Cheapest first" lists them.
 */
export function sortByProfit(entries: readonly Entry[], f: Filters, sells: Sells): Entry[] {
  const rest = sortEntries(entries, { ...f, sort: 'cheap' });
  const best = new Map(rest.map((e) => [e.key, bestProfit(e, f, sells)]));
  const known = rest.filter((e) => best.get(e.key) !== undefined);
  known.sort((a, b) => best.get(b.key)!.profit - best.get(a.key)!.profit);
  return [...known, ...rest.filter((e) => best.get(e.key) === undefined)];
}

/** The best return among the entry's considered grades: profit over the cost to make it (0.5 = +50%), read through
 *  the profit's bound as "Best profit" reads it; undefined when no grade has both a cost above 0 and a price. */
export function bestReturn(e: Entry, f: Filters, sells: Sells): number | undefined {
  let best: number | undefined;
  for (const g of consideredGrades(e, f)) {
    const p = profitOf(e, g, sells);
    if (!p || !g.cost || !(g.cost.exalts > 0)) continue;
    const r = p.profit / g.cost.exalts;
    if (best === undefined || r > best) best = r;
  }
  return best;
}

/**
 * "Best return": for a small budget a 6 div craft that makes 50 beats a 35 div one that makes 80. The crafts with a
 * return that can be told first, highest first, then the rest as "Cheapest first" lists them.
 */
export function sortByReturn(entries: readonly Entry[], f: Filters, sells: Sells): Entry[] {
  const rest = sortEntries(entries, { ...f, sort: 'cheap' });
  const best = new Map(rest.map((e) => [e.key, bestReturn(e, f, sells)]));
  const known = rest.filter((e) => best.get(e.key) !== undefined);
  known.sort((a, b) => best.get(b.key)! - best.get(a.key)!);
  return [...known, ...rest.filter((e) => best.get(e.key) === undefined)];
}

/** The highest price the list holds among the entry's considered grades: what "Highest sell price" sorts by. */
export function bestSell(e: Entry, f: Filters, sells: Sells): SellSummary | undefined {
  let best: SellSummary | undefined;
  for (const g of consideredGrades(e, f)) {
    const s = sells.get(sellKey(e, g.id));
    if (s && (!best || s.price > best.price)) best = s;
  }
  return best;
}

/** "Highest sell price": the crafts someone checked first, dearest sale first, then the rest as "Cheapest first" lists them. */
export function sortBySell(entries: readonly Entry[], f: Filters, sells: Sells): Entry[] {
  const rest = sortEntries(entries, { ...f, sort: 'cheap' });
  const best = new Map(rest.map((e) => [e.key, bestSell(e, f, sells)]));
  const known = rest.filter((e) => best.get(e.key) !== undefined);
  known.sort((a, b) => best.get(b.key)!.price - best.get(a.key)!.price);
  return [...known, ...rest.filter((e) => best.get(e.key) === undefined)];
}

/** The library's sort, with the two that read the shared price list. */
export function sortWithSells(entries: readonly Entry[], f: Filters, sells: Sells): Entry[] {
  if (f.sort === 'profit') return sortByProfit(entries, f, sells);
  if (f.sort === 'return') return sortByReturn(entries, f, sells);
  if (f.sort === 'sells') return sortBySell(entries, f, sells);
  return sortEntries(entries, f);
}
