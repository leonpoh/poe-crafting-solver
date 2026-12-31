// A trade search for an item of GEAR the planner shows: the finished item, or one it suggests buying.
//
// The tablet searches' twin (tablets.ts): same link, same rule that the app never asks the trade site
// anything (tradeLink.ts). The stat ids come from `data/trade/gear-stats.json`, built by
// tools/refresh/gear_trade_stats.mjs from Exiled Exchange 2's MIT data — one filter per line of a
// modifier's text, with the tier's value range it reads. 188 KB, so it loads when a search is first
// wanted (`loadGearTrade`) rather than with the app.

import type { Mod, PatchData } from '../../packages/engine/src/types.ts';
import { takesCatalysts } from '../../packages/engine/src/quality.ts';
import type { TradeSearch, TradeStat } from './tradeLink.ts';

export interface GearTrade {
  readonly rows: readonly { readonly ids: readonly string[]; readonly ambiguous?: boolean }[];
  /** Per modifier, one `[row, firstRange, ranges, sense?]` per line of its text; null where the trade site has no stat.
   *  `sense`: the sign a "reduced" line has on the trade site (gear_trade_stats.mjs). */
  readonly mods: Readonly<Record<string, readonly (readonly [number, number, number, number?] | null)[]>>;
}

let loading: Promise<GearTrade> | undefined;
/**
 * The trade ids, fetched once, on first use. A chunk that failed to load (a dropped request, or a tab left open
 * across the daily redeploy) is forgotten, so the next link that wants them asks again rather than never showing.
 */
export const loadGearTrade = (): Promise<GearTrade> => {
  if (!loading) {
    loading = import('../../data/trade/gear-stats.json').then((m) => m.default as unknown as GearTrade);
    loading.catch(() => { loading = undefined; });
  }
  return loading;
};

/**
 * The trade site's category for each kind of base, as Exiled Exchange 2 maps them. A search by category
 * rather than base name: the planner's bases are item CLASSES ("Wands"), and any base of the class rolls
 * the same modifiers. The attribute and element splits (Body_Armours_str, Wands_fire) share their class's.
 */
export const TRADE_CATEGORY: Readonly<Record<string, string>> = {
  Amulets: 'accessory.amulet', Rings: 'accessory.ring', Belts: 'accessory.belt',
  Body_Armours: 'armour.chest', Boots: 'armour.boots', Gloves: 'armour.gloves', Helmets: 'armour.helmet',
  Shields: 'armour.shield', Bucklers: 'armour.buckler', Foci: 'armour.focus', Quivers: 'armour.quiver',
  Bows: 'weapon.bow', Crossbows: 'weapon.crossbow', OneHand_Maces: 'weapon.onemace',
  TwoHand_Maces: 'weapon.twomace', Quarterstaves: 'weapon.warstaff', Sceptres: 'weapon.sceptre',
  Spears: 'weapon.spear', Staves: 'weapon.staff', Wands: 'weapon.wand', Talismans: 'weapon.talisman',
  // 1.0, all on the trade site's own list (read 2026-12-30).
  Traps: 'weapon.trap', OneHand_Swords: 'weapon.onesword', TwoHand_Swords: 'weapon.twosword', Daggers: 'weapon.dagger',
  Jewels: 'jewel',
};

/** One modifier wanted at a tier or better: `tierDisplay` 1 is the best, the mod's tier count is any. */
export interface WantedMod {
  readonly modId: string;
  readonly tierDisplay: number;
}

type Range = TradeStat['value'];
/** A mod's lowest roll as the item prints it: higher than the roll itself with quality on (sellQuality.ts). */
type Printed = (mod: Mod, low: number) => number;

/** A form the trade site can be asked for by itself; `explicit` finds every one of them (tradeLink.ts). */
export type ModForm = 'crafted' | 'desecrated' | 'fractured';
const isExplicit = (id: string): boolean => id.startsWith('explicit.');
const known = new WeakMap<GearTrade, ReadonlySet<string>>();
/** An `explicit.` id as the id of one form alone; undefined where the trade site has none. */
export function inForm(trade: GearTrade, id: string, form: ModForm): string | undefined {
  let all = known.get(trade);
  if (!all) known.set(trade, all = new Set(trade.rows.flatMap((r) => r.ids)));
  const own = id.replace(/^explicit\./, `${form}.`);
  return all.has(own) ? own : undefined;
}

/** What a line reads at one tier, least and most, by size; `down`: it is a minus number on the trade site. */
interface Reading { readonly least: number; readonly most: number; readonly down: boolean }
function reading(ranges: readonly (readonly number[])[], sense: number, printed: (low: number) => number): Reading | undefined {
  if (ranges.length === 0) return undefined;
  const all = ranges.flat();
  const minus = all.every((x) => x <= 0) && all.some((x) => x < 0);
  if (!minus && all.some((x) => x < 0)) return undefined;
  const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
  const least = ranges.map((r) => printed(Math.min(...r.map(Math.abs))));
  // The trade site filters an "Adds # to #" line by its average. A single roll is kept exact (Life Regeneration's lowest
  // tier 1 roll is 33.1, and 33 would let a 33.0 through); an average rounds down, since the site compares it to a half.
  return {
    least: least.length === 1 ? least[0]! : Math.floor(mean(least)),
    most: mean(ranges.map((r) => Math.max(...r.map(Math.abs)))),
    down: sense === -1 || (sense !== 1 && minus),
  };
}

interface Line { readonly ids: readonly string[]; readonly ambiguous: boolean; readonly value: Range; readonly least: number | undefined }

/**
 * The filters for one modifier: one per line of its text the trade site knows, each with its minimum (`value`, none at
 * "any tier"; a maximum on a minus line) and the least the line reads at a tier that fits (`least`, the lowest tier's at
 * "any tier"; none on a minus line, which no sum takes).
 *
 * `apart`: no lower tier may pass, for an item bought to craft on. Two tiers can read the same ("Adds 1 to 4" at its best
 * and "Adds 2 to 3" at its worst), and then the search asks for more than the lower one reaches: it leaves out a low roll of the
 * tier asked for, never lets the wrong tier in. A finished item's search doesn't: such a listing is worth the same.
 */
function lines(trade: GearTrade, data: PatchData, want: WantedMod, printed: Printed, apart: boolean): { readonly lines: readonly Line[]; readonly loose: boolean } | undefined {
  const mod = data.mods.get(want.modId);
  const entry = trade.mods[want.modId];
  if (!mod || !entry || entry.some((l) => l === null)) return undefined;
  const n = mod.tiers.length;
  // Display 1 is the best tier, the last in the engine's order; display n and beyond is "any tier".
  const anyTier = want.tierDisplay >= n;
  const at = anyTier ? 0 : Math.max(0, n - want.tierDisplay);
  const reads = (l: (typeof entry)[number], t: number): Reading | undefined =>
    reading(mod.tiers[t]?.ranges.slice(l![1], l![1] + l![2]) ?? [], l![3] ?? 0, (low) => printed(mod, low));
  const own = entry.map((l) => reads(l, at));
  const floor = own.map((r) => r?.least);
  let loose = false;
  if (apart && !anyTier) {
    // The most any lower tier reads on each line; one line past it tells the tiers apart.
    const below = entry.map((l, i) => Math.max(...mod.tiers.slice(0, at).map((_, t) => {
      const r = reads(l, t);
      return !r || !own[i] ? Infinity : r.down === own[i].down ? r.most : -Infinity;
    })));
    if (!own.some((r, i) => r && r.least > below[i]!)) {
      const i = own.findIndex((r, k) => r && r.most > below[k]!);
      if (i < 0) loose = true;
      else floor[i] = Math.round((below[i]! + (entry[i]![2] > 1 ? 0.5 : 0.01)) * 100) / 100;
    }
  }
  return {
    loose,
    lines: entry.map((l, i) => {
      const r = trade.rows[l![0]]!;
      const least = floor[i];
      const value: Range = anyTier || least === undefined ? undefined : own[i]!.down ? { max: -least } : { min: least };
      return { ids: r.ids.filter(isExplicit), ambiguous: r.ambiguous === true, value, least: own[i]?.down ? undefined : own[i]?.least };
    }),
  };
}

/**
 * The search for an item holding one modifier per SLOT — each slot a list of alternatives, any one of
 * which fills it ("Cold or Lightning"). `loose` when a modifier could not be searched for at all, or
 * where a stat's ids cover more than one stat: the listings then need a glance.
 */
export function gearSearch(
  trade: GearTrade, data: PatchData, baseId: string, slots: readonly (readonly WantedMod[])[],
  /** Per slot, how many of its alternatives the item needs ("any 2 of these 3"); one where absent. */
  needs: readonly (number | undefined)[] = [],
  /** The one base the item is on ("Gold Amulet"), one of the family's: searched for by name, so another amulet
   *  base's listings don't set the price. Without it, any base of the family. */
  exactBase?: string,
  printed: Printed = (_, low) => low,
  /** For an item bought to craft on: a tier below the one asked for never passes (`lines`). */
  apart = false,
): {
  search: Omit<TradeSearch, 'league' | 'rarity'>; loose: boolean;
  /** Neither a trade category nor a base name (a tablet, whose searches are its own): the search would ask every
   *  item class for these stats, so the price it finds is not this item's. Never run it. */
  classless: boolean;
} {
  const base = data.bases.get(baseId);
  const category = base ? TRADE_CATEGORY[base.category] : undefined;
  // Jewels are one base each, and a Ruby rolls what a Time-Lost Ruby cannot: searched by the base's name too.
  const baseName = base?.category === 'Jewels' ? base.name : exactBase && base?.bases?.includes(exactBase) ? exactBase : undefined;
  const stats: Filter[] = [];
  let loose = false;
  for (const [at, slot] of slots.entries()) {
    const need = Math.max(1, needs[at] ?? 1);
    const each = slot.map((w) => lines(trade, data, w, printed, apart));
    if (each.some((l) => l === undefined)) { loose = true; if (each.every((l) => l === undefined)) continue; }
    const found = each.filter((l): l is NonNullable<typeof l> => l !== undefined);
    loose ||= found.some((l) => l.loose);
    if (found.length === 1) {
      // One modifier: each of its lines is a filter of its own, every one of them required.
      for (const l of found[0]!.lines) {
        if (l.ambiguous) loose = true;
        stats.push({ stat: { ids: l.ids, ...(l.value ? { value: l.value } : {}) }, least: l.least });
      }
      continue;
    }
    // Alternatives: ONE group any of whose filters satisfies the slot, each at its own tier. A hybrid
    // alternative is read by its first line — the group cannot demand two lines of one candidate.
    loose ||= found.some((l) => l.lines.length > 1 || l.lines[0]!.ambiguous);
    // The group counts the filters an item passes, so two alternatives that read as one stat are one filter, at the lower
    // of their two numbers: as two, a single modifier counted twice towards "any 2 of these 3".
    const values = new Map<string, Range>();
    let same = 0;
    for (const { lines: [l] } of found) {
      if (l!.ids.some((id) => values.has(id))) { same++; loose = true; }
      for (const id of l!.ids) values.set(id, values.has(id) ? looser(values.get(id), l!.value) : l!.value);
    }
    // A modifier that could not be searched for leaves fewer alternatives than the item needs: ask for what is left.
    const n = Math.min(need, found.length - same);
    stats.push({ stat: { ids: [...values.keys()], values: [...values.values()], ...(n > 1 ? { need: n } : {}) }, least: undefined });
  }
  // Quality lets a lower tier read as the one asked for (`noQuality`).
  const raisable = apart && stats.length > 0 && base !== undefined && takesCatalysts(base);
  return { search: { ...(category ? { category } : {}), ...(baseName ? { baseName } : {}), stats: summedLines(stats), ...(raisable ? { noQuality: true } : {}) }, loose, classless: !category && !baseName };
}

/** A range that lets in whatever either of two does. */
function looser(a: Range, b: Range): Range {
  if (a?.min !== undefined && b?.min !== undefined) return { min: Math.min(a.min, b.min) };
  if (a?.max !== undefined && b?.max !== undefined) return { max: Math.max(a.max, b.max) };
  return undefined;
}

const rowsOf = (trade: GearTrade, id: string): number[] => (trade.mods[id] ?? []).flatMap((l) => (l ? [l[0]] : []));

/** Every modifier an orb can put on the base, a pool rune's too: a listing may have been made with one. */
function rollable(data: PatchData, baseId: string): readonly string[] {
  const pools = data.bases.get(baseId)?.pools;
  return pools ? [pools.normal, ...Object.values(pools.rune ?? {})].flatMap((p) => [...p.prefixes, ...p.suffixes]) : [];
}

/**
 * Whether other modifiers the base rolls can read like one of these, which no filter tells apart: a hybrid's lines each
 * from a modifier of its own ("increased Physical Damage" and "Accuracy"), the same line on the other side (an amulet's
 * Rarity as a suffix, where the prefix is wanted), or a hybrid of two of them. Those that add a line that is none of
 * these are left out (`addedLines`). `judged`: the ones asked for in every form, where another is asked for as crafted.
 */
export function readsLikeOthers(trade: GearTrade, data: PatchData, baseId: string, wanted: readonly string[], judged = wanted): boolean {
  const own = new Set(wanted.flatMap((id) => rowsOf(trade, id)));
  const covered = new Set(rollable(data, baseId).filter((id) => !wanted.includes(id)).map((id) => rowsOf(trade, id)).filter((r) => r.every((x) => own.has(x))).flat());
  return judged.some((id) => { const rows = rowsOf(trade, id); return rows.length > 0 && rows.every((r) => covered.has(r)); });
}

/** Whether two of these add to one line, so a high roll of one can hide a low tier of the other (`summedLines`). */
export function shareLine(trade: GearTrade, wanted: readonly string[]): boolean {
  const rows = wanted.flatMap((id) => [...new Set(rowsOf(trade, id))]);
  return new Set(rows).size < rows.length;
}

/**
 * The lines that give away ANOTHER rolled modifier adding to a wanted one's line. The trade site prints a dagger's
 * "% increased Physical Damage" tier 3 and the Physical-and-Accuracy hybrid as one "161%", which passes "at least 155"
 * with no tier 2 on it (the cheapest dagger listed, 2026-12-30). Its accuracy line tells the hybrid apart, so a search
 * for one modifier alone leaves those lines out (`TradeSearch.without`), in every form (`explicit.`). An item with the wanted modifier AND plain
 * accuracy goes too: a price a little high beats one for an item without the modifier. A hybrid that is itself wanted
 * keeps its lines, and one whose partner has a single line (the plain modifier) can't be told apart this way.
 */
export function addedLines(trade: GearTrade, data: PatchData, baseId: string, wanted: readonly string[]): string[] {
  const own = new Set(wanted.flatMap((id) => rowsOf(trade, id)));
  const extra = rollable(data, baseId)
    .filter((id) => !wanted.includes(id))
    .map((id) => rowsOf(trade, id))
    .filter((rows) => rows.some((r) => own.has(r)))
    .flatMap((rows) => rows.filter((r) => !own.has(r)));
  return [...new Set(extra.flatMap((r) => trade.rows[r]!.ids.filter(isExplicit)))];
}

/** A filter, and the least its modifier adds to the line it reads (`lines`), also where the filter asks no minimum. */
interface Filter { readonly stat: TradeStat; readonly least: number | undefined }

/**
 * The trade site prints two modifiers of one stat as ONE summed line: a weapon's "#% increased Physical Damage" and the
 * Physical-and-Accuracy hybrid read "254% increased Physical Damage". Two filters on that stat (at least 135, at least
 * 55) both match the summed line, so a sword with only one of the two passed. Every required filter on the same ids is
 * folded into one, at least the SUM of the least each modifier adds. One wanted at any tier counts at its lowest roll:
 * left out of the sum, the other modifier alone passed again. A modifier that takes away from the line, or whose number
 * the data does not hold, leaves no sum to ask for (a Time-Lost jewel's Large radius, "25% reduced Effect of Small
 * Passive Skills", beside its "16–24% increased"): that line is asked for without a minimum. Filters of an "any of" group (`values`) are left alone:
 * the item holds one of them, not all.
 */
function summedLines(filters: readonly Filter[]): TradeStat[] {
  const out: TradeStat[] = [];
  const at = new Map<string, { readonly i: number; sum: number | undefined }>();
  for (const { stat, least } of filters) {
    if (stat.values || stat.need) { out.push(stat); continue; }
    const key = stat.ids.join('|');
    const seen = at.get(key);
    if (!seen) { at.set(key, { i: out.length, sum: least }); out.push(stat); continue; }
    seen.sum = seen.sum === undefined || least === undefined ? undefined : seen.sum + least;
    out[seen.i] = { ids: stat.ids, ...(seen.sum ? { value: { min: seen.sum } } : {}) };
  }
  return out;
}

/**
 * The search for the white base a craft starts on: Normal, of the base's class, at or above the item level the craft
 * is planned at, and never Corrupted (`craftable`). It names the base the page shows (`shown`: a planner base is a
 * family, "Boots · Dex + Int" covers Bladed, Daggerfoot… Shoes), and a jewel by its own name. Undefined for a class
 * the trade site has no category for here (tablets have searches of their own).
 */
export function whiteBaseSearch(
  data: PatchData, baseId: string, level: number, shown?: string,
): Omit<TradeSearch, 'league'> | undefined {
  const base = data.bases.get(baseId);
  const category = base ? TRADE_CATEGORY[base.category] : undefined;
  if (!base || !category) return undefined;
  const baseName = base.category === 'Jewels' ? base.name : shown;
  return { rarity: 'normal', category, minItemLevel: level, craftable: true, stats: [], ...(baseName ? { baseName } : {}) };
}

/**
 * The simple page's targets as slots, with how many of each slot the item needs: a group of interchangeable mods
 * shares a `slot` and a `need` ("any 2 of these 3"); every other target is a slot of its own, needed once.
 */
export function slotsWithNeeds(
  targets: readonly { readonly modId: string; readonly tierDisplay: number; readonly slot?: number; readonly need?: number }[],
): { slots: WantedMod[][]; needs: number[] } {
  const slots = slotsOfTargets(targets);
  const needOf = new Map<number, number>();
  for (const t of targets) if (t.slot !== undefined) needOf.set(t.slot, Math.max(needOf.get(t.slot) ?? 1, t.need ?? 1));
  const order: (number | undefined)[] = [];
  const seen = new Set<string>();
  targets.forEach((t, i) => {
    const key = t.slot === undefined ? `own:${i}` : `slot:${t.slot}`;
    if (!seen.has(key)) { seen.add(key); order.push(t.slot); }
  });
  return { slots, needs: order.map((s) => (s === undefined ? 1 : needOf.get(s) ?? 1)) };
}

/** The planner's targets as slots: targets sharing a `slot` are alternatives, the rest a slot each. */
export function slotsOfTargets(targets: readonly { readonly modId: string; readonly tierDisplay: number; readonly slot?: number }[]): WantedMod[][] {
  const slots = new Map<string, WantedMod[]>();
  targets.forEach((t, i) => {
    const key = t.slot === undefined ? `own:${i}` : `slot:${t.slot}`;
    const list = slots.get(key) ?? [];
    list.push({ modId: t.modId, tierDisplay: t.tierDisplay });
    slots.set(key, list);
  });
  return [...slots.values()];
}

/**
 * An item the planner suggests, as slots: its modifier ids per slot (`EngineHolding.positions`), each
 * at the tier the craft asks of it — a bought item is only worth its price if it holds that tier.
 */
export function slotsOfHolding(
  positions: readonly (readonly string[])[], targets: readonly { readonly modId: string; readonly tierDisplay: number }[],
): WantedMod[][] {
  return positions.map((ids) => ids.map((modId) => ({ modId, tierDisplay: targets.find((t) => t.modId === modId)?.tierDisplay ?? 99 })));
}
