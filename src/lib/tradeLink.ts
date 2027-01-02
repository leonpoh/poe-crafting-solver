// A search on the official trade site, already filled in.
//
// The app never ASKS the trade site anything. It builds a URL, the player clicks it, and their browser
// does the asking — which is the whole difference between a link and the automated data extraction GGG's
// Terms of Use forbid (§7(c), §7(f)). Prices come back the same way: the player reads the listings and
// types what they saw. There is no other route for the page itself — PoE2 has no public stash API,
// poe.ninja lists no tablets, and the trade API sends no CORS headers, so a web page could not read it.
// The one exception is the price add-on (extension/, back since 2026-12-26, the maintainer's call): a player who
// installed it presses "Fill in the price" beside a link, and the add-on runs that link's search once, in their
// own browser (`searchOfUrl`, priceHelper.ts). The page and our server still ask nothing.
//
// The stat ids come from `data/tablets/trade-stats.json` (built by tools/refresh/tablet_trade_stats.mjs
// from Exiled Exchange 2's MIT data). Where one modifier resolves to several ids, the search asks for ANY
// of them — see `ambiguous` there — which can list a near-identical modifier the player did not ask for.
//
// HOW THE TRADE SITE READS A SEARCH (each tried on it, 2026-12-30; tradeSite.ts, the tests' stand-in, plays them):
//   `explicit.stat_N`   the modifier in EVERY form: rolled, crafted (an Essence's), desecrated, fractured. Its number is
//                       the sum over all of them. So `explicit.` alone finds a wanted modifier however it got there, and
//                       never says "not fractured" or "not desecrated".
//   `crafted.stat_N`    (and `desecrated.`, `fractured.`) that form alone.
//   a count group       counts the FILTERS an item passes: a modifier asked for in two forms can count twice.
//   the pseudo counts   (fractured, crafted, desecrated, unrevealed modifiers, empty slots) are no stat at all at zero.
//   "35% reduced"       on a stat worded "increased" is -35.
//   rune_sockets        ("Total Augment Sockets", an equipment filter; 2027-01-02) counts an item's sockets, filled or empty.
//   quality             "at most 0" keeps the items with none; a ring's or an amulet's catalysts count in every number.

/** One modifier's trade ids, as `trade-stats.json` records them. */
export interface TradeStat {
  readonly ids: readonly string[];
  /** The ids cover more than one wording of the stat, so the search is a superset. */
  readonly ambiguous?: boolean;
  /** Only listings whose roll sits in this range — "rerolling Favours 3 additional times", not 1. */
  readonly value?: { readonly min?: number; readonly max?: number };
  /** A stat with several ids: how many of them the item needs (an "any 2 of these 3" group). One when absent. */
  readonly need?: number;
  /**
   * A range per id, in the order of `ids`, where they differ — a slot either of two modifiers fills,
   * each at its own tier ("T1 Extra Cold or T3 Extra Lightning"). Wins over `value` where present.
   */
  readonly values?: readonly (TradeStat['value'] | undefined)[];
}

export interface TradeSearch {
  /** The league the prices describe — a search in another league answers a different question. */
  readonly league: string;
  /** One base, as the trade site names it: "Ritual Tablet". */
  readonly baseName?: string;
  /** Or a whole item class, as the trade site's category filter names it: "weapon.wand". */
  readonly category?: string;
  /** Only this rarity: a plain tablet is Normal, a bought item Magic or Rare, a finished one any but Unique. */
  readonly rarity?: 'normal' | 'magic' | 'rare' | 'nonunique';
  /** Filters every listing must ALSO pass that are not modifiers — a tablet's ten uses (`FULL_USES`). */
  readonly require?: readonly { readonly id: string; readonly value?: TradeStat['value']; readonly disabled: false }[];
  /** The modifiers to ask for, all of them at once. */
  readonly stats: readonly TradeStat[];
  /** Only items of at least this item level — a white base worth crafting on is one high enough for the tiers asked. */
  readonly minItemLevel?: number;
  /**
   * The item is bought to craft on, so a Corrupted one is left out: no currency modifies it further (the paste
   * reader refuses one, pasteItem.ts). A white base is often sold corrupted for its implicit or sockets, and a
   * cheapest-first list puts those at the top. A finished item's search keeps them: a corrupted one is still it.
   * (Mirrored and sanctified items, which no currency modifies either, are left out of every search: `tradeQuery`.)
   */
  readonly craftable?: boolean;
  /**
   * Only items with no quality. A catalyst raises what a ring or an amulet prints, and the trade site compares the printed
   * number: a tier 2 Life of 101 reads 121 at 20% quality and passed a search for tier 1 (seen there, 2026-12-30).
   */
  readonly noQuality?: boolean;
  /** Only items with at least this many rune sockets: a base with one more than usual sells far dearer (sockets.ts). */
  readonly minSockets?: number | undefined;
  /** Stats no listing may have: at any roll, or only in the range given. */
  readonly without?: readonly (string | { readonly id: string; readonly value: NonNullable<TradeStat['value']> })[];
}

/**
 * How many of a listing's modifiers are fractured, Forgemarked and Bloodforged ones included. Like the empty-slot counts
 * below, a listing with NONE has no such stat at all, so "at most 0" and even "at least 0" find nothing (both tried on the
 * trade site, 2026-12-30): none is asked for as `without`.
 */
export const FRACTURED_COUNT = 'pseudo.pseudo_number_of_fractured_mods';

/** The same count for the modifiers an Essence or a liquid emotion made, of which an item holds one. */
export const CRAFTED_COUNT = 'pseudo.pseudo_number_of_crafted_mods';
/** Desecrated modifiers, revealed and not: an item holds one, and a Fracturing Orb never locks it. */
export const DESECRATED_COUNTS = ['pseudo.pseudo_number_of_desecrated_mods', 'pseudo.pseudo_number_of_unrevealed_mods'] as const;

/**
 * The filters for "between `min` and `max` empty prefixes (or suffixes)". A full side has no count to compare (see
 * `FRACTURED_COUNT`), so a range that starts at zero is asked for by turning away the listings with more than `max`.
 */
export function emptySlots(side: 'prefix' | 'suffix', min: number, max?: number): Required<Pick<TradeSearch, 'require' | 'without'>> {
  const id = `pseudo.pseudo_number_of_empty_${side}_mods`;
  if (min > 0) return { require: [{ id, value: { min, ...(max !== undefined ? { max } : {}) }, disabled: false }], without: [] };
  return { require: [], without: max === undefined ? [] : [{ id, value: { min: max + 1 } }] };
}

const HOST = 'https://www.pathofexile.com';

/**
 * A tablet is spent a use at a time, and a fresh one has 10. A used tablet is a different item at a
 * lower price, so every tablet search asks for a full one (`require`) — the trade site's own "# uses
 * remaining (Tablets)" pseudo stat, as Exiled Exchange 2 lists it.
 */
export const FULL_USES = { id: 'pseudo.pseudo_number_of_uses_remaining', value: { min: 10 }, disabled: false } as const;

/**
 * The URL for "this item, with these modifiers, instant buyout, cheapest first".
 *
 * A single-id modifier joins one `and` group, since every one of them has to be on the item. A modifier
 * with several ids becomes its own `count ≥ 1` group: the trade site has no "this stat under any of its
 * spellings" filter, and a count group is how the site's own UI expresses that.
 */
export function tradeUrl(search: TradeSearch): string {
  return `${HOST}/trade2/search/poe2/${encodeURIComponent(search.league)}?q=${encodeURIComponent(JSON.stringify(tradeQuery(search)))}`;
}

/** The search a `tradeUrl` link opens, so the add-on asks for exactly what the link beside it shows. Null for any other address. */
export function searchOfUrl(url: string): { readonly league: string; readonly query: TradeQueryBody } | null {
  try {
    const u = new URL(url);
    const league = /^\/trade2\/search\/poe2\/([^/]+)$/.exec(u.pathname)?.[1];
    const q = u.searchParams.get('q');
    if (u.origin !== HOST || !league || !q) return null;
    return { league: decodeURIComponent(league), query: JSON.parse(q) as TradeQueryBody };
  } catch { return null; }
}

/** The page on the trade site that lists one search's results, by the id the trade site gave the search. */
export function tradeResultsUrl(league: string, searchId: string): string {
  return `${HOST}/trade2/search/poe2/${encodeURIComponent(league)}/${encodeURIComponent(searchId)}`;
}

/** The search itself, as the trade site takes it: in a link's `q`, or as the body of its search API (the helper). */
export function tradeQuery({ baseName, category, rarity, require = [], stats, minItemLevel, craftable, noQuality, minSockets, without = [] }: Omit<TradeSearch, 'league'>): TradeQueryBody {
  const filter = (s: TradeStat, i: number) => {
    const value = s.values?.[i] ?? s.value;
    return { id: s.ids[i]!, ...(value ? { value } : {}), disabled: false };
  };
  const single = stats.filter((s) => s.ids.length === 1).map((s) => filter(s, 0));
  const either = stats.filter((s) => s.ids.length > 1).map((s) => ({
    type: 'count', value: { min: Math.max(1, s.need ?? 1) }, disabled: false,
    filters: s.ids.map((_, i) => filter(s, i)),
  }));
  const groups = [{ type: 'and', filters: [...require, ...single], disabled: false }, ...either,
    ...(without.length ? [{ type: 'not', filters: without.map((w) => (typeof w === 'string' ? { id: w, disabled: false } : { ...w, disabled: false })), disabled: false }] : [])];
  const typeFilters = {
    ...(category ? { category: { option: category } } : {}),
    ...(rarity ? { rarity: { option: rarity } } : {}),
    ...(minItemLevel !== undefined ? { ilvl: { min: minItemLevel } } : {}),
    ...(noQuality ? { quality: { max: 0 } } : {}),
  };
  // The trade site's Miscellaneous filters ("Mirrored: No": `option` is the string "false"). A mirrored copy sells for
  // less than the item and a sanctified one has other numbers, so neither prices a craft; and neither can be crafted on.
  const miscFilters = {
    ...(craftable ? { corrupted: { option: 'false' } } : {}),
    mirrored: { option: 'false' }, sanctified: { option: 'false' },
  };
  const query = {
    query: {
      // Instant buyout: a listing you can buy without the seller online, at the price it shows — the
      // only price a player can act on without a whisper, so the one worth typing back in.
      status: { option: 'securable' },
      ...(baseName ? { type: baseName } : {}),
      stats: groups,
      filters: {
        ...(Object.keys(typeFilters).length > 0 ? { type_filters: { filters: typeFilters } } : {}),
        ...(minSockets !== undefined ? { equipment_filters: { filters: { rune_sockets: { min: minSockets } } } } : {}),
        misc_filters: { filters: miscFilters },
      },
    },
    sort: { price: 'asc' as const },
  };
  return query;
}

/** A trade search's body: the query and its sort, cheapest first. */
export interface TradeQueryBody {
  readonly query: Readonly<Record<string, unknown>>;
  readonly sort: { readonly price: 'asc' };
}
