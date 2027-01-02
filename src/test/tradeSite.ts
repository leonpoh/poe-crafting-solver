// A stand-in for the trade site: whether a listing answers a search, by the rules read off the real one (2026-12-30,
// tradeLink.ts "How the trade site reads a search"). Nothing here uses the code that BUILDS searches: it works out what an
// item shows from the shipped data itself, so a search that asks the wrong thing is caught (tradeSearches.test.ts).
import type { Mod, PatchData } from '../../packages/engine/src/types.ts';
import type { GearTrade } from '../lib/gearTrade.ts';
import type { TradeQueryBody } from '../lib/tradeLink.ts';

/** How a modifier sits on an item. A `fractured` one was rolled, or made by an Essence first (`craftedFirst`). */
export type Form = 'rolled' | 'crafted' | 'desecrated' | 'fractured';
export interface ListedMod { readonly mod: Mod; readonly tier: number; /** 0 the worst roll, 1 the best. */ readonly roll: number; readonly form: Form; readonly craftedFirst?: true }
export interface Listing {
  readonly base: string; readonly category: string; readonly rarity: 'normal' | 'magic' | 'rare' | 'unique'; readonly level: number;
  readonly caps: { readonly prefixes: number; readonly suffixes: number; readonly magic?: { readonly prefixes: number; readonly suffixes: number } };
  readonly mods: readonly ListedMod[];
  readonly corrupted?: boolean; readonly mirrored?: boolean; readonly sanctified?: boolean; readonly unrevealed?: number;
  /** A ring's or an amulet's catalysts, of the type that raises every mod on it. */
  readonly quality?: number;
  /** Rune sockets, filled or empty; none when absent. */
  readonly sockets?: number;
}

/** What each stat id reads on an item; `null` for a line with no number to compare. */
export function statsOf(trade: GearTrade, l: Listing): Map<string, number | null> {
  const out = new Map<string, number | null>();
  const add = (id: string, v: number | null): void => {
    const had = out.get(id);
    out.set(id, had === undefined ? v : had === null || v === null ? null : had + v);
  };
  for (const { mod, tier, roll, form, craftedFirst } of l.mods) {
    for (const entry of trade.mods[mod.id] ?? []) {
      if (!entry) continue;
      const [row, first, count, sense = 0] = entry;
      const rolls = mod.tiers[tier]!.ranges.slice(first, first + count).map(([a, b]) => {
        const [worst, best] = Math.abs(a!) <= Math.abs(b!) ? [a!, b!] : [b!, a!];
        return worst + (best - worst) * roll;
      });
      const mean = (rolls.reduce((a, b) => a + b, 0) / rolls.length) * (1 + (l.quality ?? 0) / 100);
      const value = count === 0 ? null : sense === -1 ? -Math.abs(mean) : sense === 1 ? Math.abs(mean) : mean;
      const ids = trade.rows[row]!.ids;
      add(ids.find((id) => id.startsWith('explicit.'))!, value);
      for (const f of craftedFirst ? [form, 'crafted'] : [form]) { const id = ids.find((x) => x.startsWith(`${f}.`)); if (id) add(id, value); }
    }
  }
  // A count of none is no stat at all.
  const count = (name: string, n: number): void => { if (n > 0) out.set(`pseudo.pseudo_number_of_${name}_mods`, n); };
  const by = (f: (m: ListedMod) => boolean): number => l.mods.filter(f).length;
  count('fractured', by((m) => m.form === 'fractured'));
  count('crafted', by((m) => m.form === 'crafted' || m.craftedFirst === true));
  count('desecrated', by((m) => m.form === 'desecrated'));
  count('unrevealed', l.unrevealed ?? 0);
  const caps = l.rarity === 'magic' ? l.caps.magic ?? { prefixes: 1, suffixes: 1 } : l.rarity === 'normal' ? { prefixes: 0, suffixes: 0 } : l.caps;
  count('empty_prefix', caps.prefixes - by((m) => m.mod.type === 'prefix'));
  count('empty_suffix', caps.suffixes - by((m) => m.mod.type === 'suffix') - (l.unrevealed ?? 0));
  return out;
}

interface Asked { readonly id: string; readonly value?: { readonly min?: number; readonly max?: number } }
interface Query {
  readonly type?: string;
  readonly stats: readonly { readonly type: string; readonly value?: { readonly min?: number }; readonly filters: readonly Asked[] }[];
  readonly filters?: Readonly<Record<string, { readonly filters: Readonly<Record<string, { readonly option?: string; readonly min?: number; readonly max?: number }>> }>>;
}

const KNOWN_FILTERS = new Set(['category', 'rarity', 'ilvl', 'quality', 'corrupted', 'mirrored', 'sanctified', 'rune_sockets']);

/** Whether the trade site lists the item for this search. */
export function finds(trade: GearTrade, body: TradeQueryBody, l: Listing, stats = statsOf(trade, l)): boolean {
  const q = body.query as unknown as Query;
  if (q.type !== undefined && q.type !== l.base) return false;
  const f = { ...q.filters?.['type_filters']?.filters, ...q.filters?.['misc_filters']?.filters, ...q.filters?.['equipment_filters']?.filters };
  for (const k of Object.keys(f)) if (!KNOWN_FILTERS.has(k)) throw new Error(`a filter this stand-in does not know: ${k}`);
  if (f['category'] && f['category'].option !== l.category) return false;
  const rarity = f['rarity']?.option;
  if (rarity && (rarity === 'nonunique' ? l.rarity === 'unique' : rarity !== l.rarity)) return false;
  if (f['ilvl']?.min !== undefined && l.level < f['ilvl'].min) return false;
  if (f['quality']?.max !== undefined && (l.quality ?? 0) > f['quality'].max) return false;
  if (f['rune_sockets']?.min !== undefined && (l.sockets ?? 0) < f['rune_sockets'].min) return false;
  for (const k of ['corrupted', 'mirrored', 'sanctified'] as const) if (f[k] && (f[k].option === 'true') !== (l[k] === true)) return false;
  const passes = ({ id, value }: Asked): boolean => {
    const v = stats.get(id);
    if (v === undefined) return false;
    if (v === null) return true;
    return (value?.min === undefined || v >= value.min - 1e-9) && (value?.max === undefined || v <= value.max + 1e-9);
  };
  return q.stats.every((g) => {
    if (g.type === 'and') return g.filters.every(passes);
    if (g.type === 'not') return !g.filters.some(passes);
    if (g.type === 'count') return g.filters.filter(passes).length >= (g.value?.min ?? 1);
    throw new Error(`a group this stand-in does not know: ${g.type}`);
  });
}

/** Every modifier that can be on the base, by how it gets there. */
export function modsOn(data: PatchData, baseId: string): { readonly mod: Mod; readonly form: Form }[] {
  const p = data.bases.get(baseId)!.pools;
  const of = (pool: { readonly prefixes: readonly string[]; readonly suffixes: readonly string[] } | undefined, form: Form) =>
    pool ? [...pool.prefixes, ...pool.suffixes].flatMap((id) => { const mod = data.mods.get(id); return mod ? [{ mod, form }] : []; }) : [];
  const all = [...of(p.normal, 'rolled'), ...of(p.desecrated, 'desecrated'), ...of(p.essence, 'crafted'),
    ...Object.values(p.rune ?? {}).flatMap((x) => of(x, 'rolled')), ...of(p.altered, 'desecrated'), ...Object.values(p.bloodforged ?? {}).flatMap((x) => of(x, 'fractured'))];
  return [...new Map(all.map((x) => [x.mod.id, x])).values()];
}
