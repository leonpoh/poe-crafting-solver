// What a finished craft sells for: the "Sell it?" card (src/simple/PriceCheck.tsx), where the player types the cheapest
// trade price. This module names the craft the way the server's shared price list keys it (server/sellPrices.mjs,
// which imports this file), and reads what the list answers.
//
// Pure, no JSON imports: the solve server imports it as TypeScript.

/** The craft whose price it is: the base family, each wanted mod at its tier (in its group), and the league. */
export interface SellSpec {
  readonly base: string;
  /** `[modId, tierDisplay, slot, need]`; slot and need 0 for a mod of its own. Sorted, so one craft is one spec. */
  readonly mods: readonly (readonly [string, number, number, number])[];
  readonly league: string;
  /**
   * The one base, as the game names it ("Gold Amulet"), when the craft is on one: the search asks for that base only.
   * Without it the search takes the whole base family (every amulet), whose cheapest listings can be another base
   * worth less (the maintainer's call, 2026-12-07: "it needs to match the base that we find on poe.ninja"). A spec with
   * no name keeps the key it always had (`specText`), so prices saved before stay found.
   */
  readonly name?: string;
  /** A ring's or an amulet's quality in percent, where it is not the item's usual one (sellQuality.ts). Without it the
   *  key is the one it always was. */
  readonly quality?: number;
  /** The item's rune sockets, where it has one more than usual (sockets.ts): it sells for more. Without it the key is the one
   *  it always was. */
  readonly sockets?: number;
}

const MAX_MODS = 16;
/** A mod's or a base family's id: a bow's extra arrow chance has a "%" in it, and one rune mod's is 125 long (sellPrice.test.ts). */
const ID = /^[A-Za-z0-9_.:/'%-]{1,160}$/;

/** A spec from the page's targets, in its one sorted spelling. */
export function specOf(
  base: string, league: string,
  targets: readonly { readonly modId: string; readonly tierDisplay: number; readonly slot?: number; readonly need?: number }[],
  name?: string,
): SellSpec {
  const mods = targets.map((t) => [t.modId, t.tierDisplay, t.slot ?? 0, t.slot === undefined ? 0 : t.need ?? 1] as const);
  return { base, league, mods: sortMods(mods), ...(name && NAME.test(name) ? { name } : {}) };
}

/** A base's name as the game spells it: letters, spaces, apostrophes and hyphens. */
const NAME = /^[A-Za-z][A-Za-z' -]{0,79}$/;

const sortMods = <T extends readonly [string, number, number, number]>(mods: readonly T[]): T[] =>
  [...mods].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1] || a[2] - b[2] || a[3] - b[3]));

/**
 * A spec as sent to the server, read strictly: anything else is null. Groups are renumbered by what they hold, so
 * two pages that numbered the same groups differently name the same craft.
 */
export function cleanSpec(x: unknown): SellSpec | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (typeof o.base !== 'string' || !ID.test(o.base)) return null;
  if (o.name !== undefined && (typeof o.name !== 'string' || !NAME.test(o.name))) return null;
  if (o.quality !== undefined && (!Number.isInteger(o.quality) || (o.quality as number) < 0 || (o.quality as number) > 999)) return null;
  if (o.sockets !== undefined && (!Number.isInteger(o.sockets) || (o.sockets as number) < 1 || (o.sockets as number) > 9)) return null;
  if (typeof o.league !== 'string' || o.league.length === 0 || o.league.length > 60 || [...o.league].some((c) => c.charCodeAt(0) < 32)) return null;
  if (!Array.isArray(o.mods) || o.mods.length === 0 || o.mods.length > MAX_MODS) return null;
  const mods: [string, number, number, number][] = [];
  for (const m of o.mods as unknown[]) {
    if (!Array.isArray(m) || m.length !== 4) return null;
    const [id, tier, slot, need] = m as unknown[];
    if (typeof id !== 'string' || !ID.test(id)) return null;
    if (!Number.isInteger(tier) || (tier as number) < 1 || (tier as number) > 99) return null;
    if (!Number.isInteger(slot) || (slot as number) < 0 || (slot as number) > 1000) return null;
    if (!Number.isInteger(need) || (need as number) < 0 || (need as number) > MAX_MODS) return null;
    mods.push([id, tier as number, slot as number, need as number]);
  }
  // Each group by what it holds (its mods at their tiers, sorted, and how many it needs), never by the number the
  // page gave it: groups are numbered in the order of those contents. Two groups can hold the same mod (two pseudo
  // resistances on a ring both take "+#% to all Elemental Resistances"); numbered by the first mod alone, the page's
  // own numbers broke that tie and the same craft picked in another order was another craft. Where no two groups
  // start with the same mod this is the order of first appearance, so the keys prices were saved under stay.
  const groups = new Map<number, [string, number, number][]>();
  for (const [id, t, s, n] of mods) {
    if (s === 0) continue;
    const g = groups.get(s) ?? [];
    g.push([id, t, Math.max(1, n)]);
    groups.set(s, g);
  }
  const byContents = [...groups].map(([s, g]) => [s, sortMods(g.map(([id, t, n]) => [id, t, 0, n] as const))] as const);
  byContents.sort(([, x], [, y]) => {
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const a = x[i]!; const b = y[i]!;
      if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
      if (a[1] !== b[1]) return a[1] - b[1];
      if (a[3] !== b[3]) return a[3] - b[3];
    }
    return x.length - y.length;
  });
  const renumber = new Map(byContents.map(([s], i) => [s, i + 1]));
  const out = sortMods(mods.map(([id, t, s, n]) => [id, t, s === 0 ? 0 : renumber.get(s)!, s === 0 ? 0 : Math.max(1, n)] as [string, number, number, number]));
  return { base: o.base, league: o.league, mods: out, ...(typeof o.name === 'string' ? { name: o.name } : {}), ...(typeof o.quality === 'number' ? { quality: o.quality } : {}), ...(typeof o.sockets === 'number' ? { sockets: o.sockets } : {}) };
}

/** The one text a spec is keyed by. */
export const specText = (s: SellSpec): string => JSON.stringify([s.base, s.league, s.mods, ...(s.name || s.quality !== undefined ? [s.name ?? ''] : []), ...(s.quality !== undefined ? [s.quality] : []), ...(s.sockets !== undefined ? [{ sockets: s.sockets }] : [])]);

/** The page's currency rates: a price typed in divine orbs is read with the divine rate. */
export interface ListingRates {
  readonly chaos?: number;
  readonly divine?: number;
  /** The price sheet's currencies in exalted orbs each (prices.json `prices`). */
  readonly orbs?: Readonly<Record<string, number>>;
}

/**
 * The tiers a craft's price was read at, `[modId, tier]` a mod: a craft that can land better than asked is priced as one of
 * its results (src/simple/SellPicks.tsx). Absent where that is the lowest tiers asked for.
 */
export type PricedTiers = readonly (readonly [string, number])[];

/** Tiers as sent or kept, read strictly: every mod of the spec once, each at its tier or better. Null otherwise. */
export function cleanTiers(x: unknown, spec?: SellSpec): PricedTiers | null {
  if (!Array.isArray(x) || x.length === 0 || x.length > MAX_MODS) return null;
  const out = new Map<string, number>();
  for (const p of x as unknown[]) {
    if (!Array.isArray(p) || p.length !== 2) return null;
    const [id, tier] = p as unknown[];
    if (typeof id !== 'string' || !ID.test(id) || out.has(id) || !Number.isInteger(tier) || (tier as number) < 1 || (tier as number) > 99) return null;
    out.set(id, tier as number);
  }
  if (spec) {
    const ids = new Set(spec.mods.map(([id]) => id));
    if (ids.size !== out.size || !spec.mods.every(([id, asked]) => (out.get(id) ?? Infinity) <= asked)) return null;
  }
  return [...out];
}

/**
 * What a craft's three typical results sold for, in exalted orbs: the worst case, the average and the best case, one craft in
 * three each. Typed from 2026-12-22 to 2026-12-27; kept until a player types a newer price. The last two can be missing.
 */
export type ThreePrices = readonly [number, number | null, number | null];

/** What one craft sells for on average, from its three: a missing one counts as the one below it, so it is "at least". */
export function averagePrice([worst, average, best]: ThreePrices): number {
  const mid = average ?? worst;
  return (worst + mid + (best ?? mid)) / 3;
}

/** Three prices as sent or kept, read strictly: anything else is null. */
export function cleanThree(x: unknown, max = Infinity): ThreePrices | null {
  if (!Array.isArray(x) || x.length !== 3) return null;
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max;
  const [a, b, c] = x as unknown[];
  return ok(a) && (b === null || ok(b)) && (c === null || ok(c)) ? [a, b, c] : null;
}

/** What the shared price list says about a craft: its newest trusted price, when, and how many players checked. */
export interface SellSummary {
  readonly price: number;
  /** The three prices `price` is the average of (`averagePrice`), when the player typed them. */
  readonly three?: ThreePrices;
  /** The tiers it was priced at, when better than the lowest asked for. */
  readonly tiers?: PricedTiers;
  /** When it was checked, ms since 1970. */
  readonly at: number;
  /** Different players who priced this same result (`tiers`) in the last `KEEP_DAYS` days. */
  readonly players: number;
  /** Another player's check of the same result agrees within 25% (server/sellPrices.mjs `CONFIRM`). */
  readonly confirmed?: boolean;
}

/** Checks older than this stop counting as players; a craft's newest check is kept whatever its age. */
export const KEEP_DAYS = 3;

/** A summary as the server sends it, read strictly. */
export function cleanSummary(x: unknown): SellSummary | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (typeof o.price !== 'number' || !(o.price > 0) || !Number.isFinite(o.price)) return null;
  if (typeof o.at !== 'number' || !Number.isFinite(o.at)) return null;
  if (!Number.isInteger(o.players) || (o.players as number) < 1) return null;
  const three = cleanThree(o.three);
  const tiers = cleanTiers(o.tiers);
  return { price: o.price, ...(three ? { three } : {}), ...(tiers ? { tiers } : {}), at: o.at, players: o.players as number, ...(o.confirmed === true ? { confirmed: true } : {}) };
}

/** When a price was checked, in words: "just now", "12 min ago", "3 h ago", "2 days ago" (the page's catalog). */
export function agoWords(at: number, now: number, t: (k: string, p?: Record<string, string | number>) => string): string {
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 2) return t('pc.justNow');
  if (min < 60) return t('pc.minAgo', { n: min });
  const h = Math.round(min / 60);
  if (h < 48) return t('pc.hAgo', { n: h });
  return t('pc.dAgo', { n: Math.round(h / 24) });
}
