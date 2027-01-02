// "Start from a bought base?" (the maintainer's design, 2026-12-27): bases that already hold one of the wanted mods, at
// the price the player found, compared with the plan from a white base. The planner knows what a mod costs to ROLL,
// never what an item holding it SELLS for, and the two can be far apart (that day, an amulet with tier 1 Spirit was
// 1 chaos and one with +3 Spell Skills 13 divine). This holds the pure part: which mods can be bought, the trade
// search for each, and the ways of using a bought base. compareBases.ts works them out and FindBases.tsx draws them.
//
// A base bought NOT fractured (a Magic item with only the mod) is tried two ways:
//   whole   the whole craft from it at once, a Fracturing Orb allowed wherever it pays. Never one side at a time: on
//           a 4-mod amulet that made the same start cost 336 div instead of 152, and fracturing look too good.
//   first   fractured before anything else: filled to four mods, the orb, the rest annulled (fractureFirst.ts).
// One bought ALREADY fractured skips that step: only its other mods come off. It too is tried one side at a time
// (`already`, quick) and `whole`: from a dagger with its Bloodforged suffix, one side at a time cost 99 div where the
// whole craft cost 83 and the plan from a white base 87, so alone it said to keep a plan that the base beat (2026-12-30).
//
// A Bloodforged mod (a Bloodvial's) is fractured from the moment it is made, so it is bought already fractured or not at
// all; and a craft that wants one can have no other mod fractured (`kindsOf`).
//
// Since 2027-01-01 "Which base should you start with?" (StartChoice.tsx) asks the same of every start, white base included, and
// each start twice: without a Fracturing Orb at all (`keep`) and with one. A Rare bought to be fractured (`rare`) holds the mod
// and three others: the orb goes on at once (`first`, then one side at a time; `firstWhole`, then all at once). No plan
// fractures a mod on a white base any more: an item with the mod drops, or is bought (the maintainer's call).
//
// What `whole` did is read off its plan (`wayOf`), never assumed: that 152 div plan spends about one Fracturing Orb a
// craft, partway through, and 211 div is the cheapest without one.
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import { addedLines, gearSearch, inForm, readsLikeOthers, type GearTrade } from '../lib/gearTrade.ts';
import { CRAFTED_COUNT, DESECRATED_COUNTS, emptySlots, FRACTURED_COUNT, type TradeSearch, type TradeStat } from '../lib/tradeLink.ts';
import { magicLimits } from '../../packages/engine/src/item.ts';
import type { Caps } from './StateStrip.tsx';
import { parsePrice } from '../lib/startingItem.ts';

/** `plain`: a Magic item with only the mod. `rare`: a Rare with the mod and three others. `fractured`: a Rare with the mod fractured, whatever else is on it. */
export type BaseKind = 'plain' | 'rare' | 'fractured';
export interface WantedBase { readonly modId: string; readonly tierDisplay: number }
/** A base the player priced: `price` in exalted orbs. */
export interface BoughtBase extends WantedBase { readonly kind: BaseKind; readonly price: number }

/** How a plan uses the base: no Fracturing Orb, one partway through, one before anything else, or bought fractured. */
export type Way = 'none' | 'later' | 'first' | 'already';
/** What is solved for a base: see the top of this file. */
export type Shape = 'keep' | 'whole' | 'first' | 'firstWhole' | 'already';

/** `forged`: the craft wants a Bloodforged mod, so a base without it is never fractured. */
export const shapesOf = (kind: BaseKind, forged = false): readonly Shape[] => (kind === 'fractured' ? ['already', 'whole'] : forged ? ['keep'] : kind === 'rare' ? ['keep', 'first', 'firstWhole'] : ['keep', 'first', 'whole']);
/** What "Start from a bought base?" (FindBases.tsx) tries a Magic base by: the orb wherever it pays, or before anything else. */
export const findShapes = (forged: boolean): readonly Shape[] => (forged ? ['whole'] : ['first', 'whole']);

/**
 * The Annulment Orbs that clear a base bought already fractured. A Fracturing Orb needs four modifiers, so a listing
 * has the mod and usually three more: an ESTIMATE, said on the page. The search asks nothing about the others.
 */
export const OTHERS_ON_FRACTURED = 3;

interface Wanted extends WantedBase { readonly slot?: number | undefined; readonly pseudo?: unknown; readonly okay?: true | undefined }

/**
 * The wanted mods a base can be bought with: one mod asked for by itself that rolls normally, as fracture first locks,
 * or that a Bloodvial makes. Not a member of an "any of" group (no one mod to search for), nor one only an essence, a bone or an emotion gives.
 */
export function buyableMods<T extends Wanted>(targets: readonly T[], sourceOf: (modId: string) => string | undefined): T[] {
  return targets.filter((t) => t.slot === undefined && !t.pseudo && !t.okay && ['normal', 'bloodforged'].includes(sourceOf(t.modId) ?? ''));
}

/** Whether the item asked for holds a Bloodforged mod whatever is chosen: one by itself, or an "any of" group of nothing else. */
export function wantsForged(targets: readonly Wanted[], sourceOf: (modId: string) => string | undefined): boolean {
  const forged = (t: Wanted): boolean => sourceOf(t.modId) === 'bloodforged';
  return targets.some((t) => forged(t) && (t.slot === undefined || targets.every((o) => o.slot !== t.slot || forged(o))));
}

/**
 * How a base with this mod can be bought. A Bloodforged mod is always fractured. Beside a wanted one (`forged`), no
 * other mod can be: a Bloodvial takes no item with a fractured mod (`bloodmarksOffered`), nor a Fracturing Orb one it made.
 */
export const kindsOf = (source: string | undefined, forged: boolean): readonly BaseKind[] => (source === 'bloodforged' ? ['fractured'] : forged ? ['plain'] : ['plain', 'rare', 'fractured']);

/**
 * The trade search for a base with this mod at its tier or better. `plain`: Magic, with nothing else on it (the trade
 * site's own empty-slot counts, as buyInstead.ts asks), rolled: not fractured, crafted or desecrated. `fractured`: Rare,
 * the mod in its FRACTURED form only and nothing else fractured: a second locked mod, often a Forgemarked or Bloodforged
 * one, holds its slot for good. Nor one an Essence made: locked or not, it takes the one crafted slot the plan may need.
 * Undefined where the trade site can't be asked: no search for the item's class, or no id for the mod in that form.
 */
export function baseSearch(
  trade: GearTrade, data: PatchData, baseId: string, want: WantedBase, kind: Exclude<BaseKind, 'rare'>, level: number, shown?: string, caps?: Caps,
): { readonly search: Omit<TradeSearch, 'league'>; readonly loose: boolean } | undefined {
  const { search, loose, classless } = gearSearch(trade, data, baseId, [[{ modId: want.modId, tierDisplay: want.tierDisplay }]], [], shown, undefined, true);
  if (classless || search.stats.length === 0) return undefined;
  const added = addedLines(trade, data, baseId, [want.modId]);
  if (kind === 'plain') {
    // Nothing else on it: every slot a Magic item of this base has is empty but the mod's own (one a side on most).
    const most = magicLimits(caps);
    const own = data.mods.get(want.modId)?.type === 'prefix' ? 'prefix' : 'suffix';
    if (most[`${own}es`] < 1) return undefined;
    const require = (['prefix', 'suffix'] as const).flatMap((side) => emptySlots(side, most[`${side}es`] - (side === own ? 1 : 0)).require);
    return { search: { ...search, rarity: 'magic', minItemLevel: level, craftable: true, require, without: [FRACTURED_COUNT, CRAFTED_COUNT, ...DESECRATED_COUNTS, ...added] }, loose };
  }
  const locked = (ids: readonly string[]): string[] => ids.flatMap((id) => inForm(trade, id, 'fractured') ?? []);
  const stats = search.stats.map((s) => ({ ...s, ids: locked(s.ids) }));
  if (stats.some((s) => s.ids.length === 0)) return undefined;
  const without = [...locked(added), ...(data.mods.get(want.modId)?.source === 'bloodforged' ? [] : craftedForms(trade, search.stats))];
  return { search: { ...search, stats, rarity: 'rare', minItemLevel: level, craftable: true, require: [{ id: FRACTURED_COUNT, value: { max: 1 }, disabled: false }], ...(without.length ? { without } : {}) }, loose: loose || readsLikeOthers(trade, data, baseId, [want.modId]) };
}

/** The ids that find these filters' modifiers where an Essence made them, for a search to leave out. */
export const craftedForms = (trade: GearTrade, stats: readonly TradeStat[]): string[] =>
  stats.flatMap((s) => s.ids.flatMap((id) => inForm(trade, id, 'crafted') ?? []));

/** Under this many Fracturing Orbs a craft, on average, a plan is said to use none. */
const USES_FROM = 0.01;

/** How many Fracturing Orbs a plan uses per finished craft, on average, from how often each state is visited. */
export function fracturesPerCraft(m: EngineMarkovResult): number {
  let orbs = 0; let done = 0;
  for (const n of m.nodes) {
    const v = n.visitRate ?? 0;
    if (n.isGoal) done += v;
    else if (n.action?.startsWith('Fracturing Orb')) orbs += v;
  }
  return done > 0 ? orbs / done : 0;
}

/** What a solved shape does with the orb, read off its plan. A base bought fractured takes none. */
export function wayOf(shape: Shape, m: EngineMarkovResult, kind: BaseKind = 'plain'): Way {
  if (kind === 'fractured') return 'already';
  if (shape === 'keep') return 'none';
  if (shape === 'firstWhole') return 'first';
  if (shape !== 'whole') return shape;
  return fracturesPerCraft(m) >= USES_FROM ? 'later' : 'none';
}

export type PriceUnit = 'exalt' | 'chaos' | 'divine';
export interface TypedPrice { readonly text: string; readonly unit: PriceUnit }
/** A typed price past this, in exalted orbs, reads as a typo (as BuyInstead.tsx). */
const MAX_PRICE = 1e9;

/** A typed price in exalted orbs; undefined while the box is empty, `null` when it is not a price. */
export function readPrice(p: TypedPrice | undefined, per: Readonly<Record<PriceUnit, number | undefined>>): number | null | undefined {
  if (!p || p.text.trim() === '') return undefined;
  const n = parsePrice(p.text);
  const each = per[p.unit];
  if (n === undefined || n < 0 || each === undefined || !(n * each <= MAX_PRICE)) return null;
  return n * each;
}

/** The unit a price reads best in, in the units the trade site lists bases for. */
export function bestUnit(exalts: number, per: Readonly<Record<PriceUnit, number | undefined>>): PriceUnit {
  for (const u of ['divine', 'chaos'] as const) if (per[u] !== undefined && per[u] > 0 && exalts >= per[u] * 0.995) return u;
  return 'exalt';
}
