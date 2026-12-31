// The trade search for an item the full planner suggests buying ("Which item should I buy to start from?"): one that holds
// the modifiers named and NOTHING else, since that is the item its cost to finish was worked out for. Until 2026-12-30 it
// asked for the modifiers alone, so the cheapest listing was an item with its other slots already taken by junk.
import { limitsOf, magicLimits } from '../../packages/engine/src/item.ts';
import { isEssenceMod } from '../../packages/engine/src/probability.ts';
import { comesFractured } from '../../packages/engine/src/comesFractured.ts';
import type { Mod, PatchData } from '../../packages/engine/src/types.ts';
import { addedLines, gearSearch, shareLine, type GearTrade, type WantedMod } from './gearTrade.ts';
import { CRAFTED_COUNT, DESECRATED_COUNTS, emptySlots, FRACTURED_COUNT, type TradeSearch } from './tradeLink.ts';

export interface HeldItem {
  readonly slots: readonly (readonly WantedMod[])[];
  readonly rarity: 'magic' | 'rare';
  /** The item level the craft is planned at: a lower item can't roll what is still to come. */
  readonly level?: number | undefined;
  /** The craft starts with modifiers already fractured, so a listing may hold some. */
  readonly carved?: boolean;
}

export function heldItemSearch(
  trade: GearTrade, data: PatchData, baseId: string, item: HeldItem,
): { readonly search: Omit<TradeSearch, 'league'>; readonly loose: boolean } | undefined {
  const { search, loose, classless } = gearSearch(trade, data, baseId, item.slots, [], undefined, undefined, true);
  if (classless) return undefined;
  const mods = item.slots.map((slot) => slot.flatMap((w) => data.mods.get(w.modId) ?? []));
  // How many slots may hold a modifier of a kind, by any of its alternatives.
  const holding = (is: (m: Mod) => boolean): number => mods.filter((slot) => slot.some(is)).length;
  const most = (ids: readonly string[], n: number) => ids.map((id) => (n > 0 ? { id, value: { min: n + 1 } } : id));
  const limits = limitsOf(data.bases.get(baseId));
  const cap = item.rarity === 'magic' ? magicLimits(limits) : limits;
  const require = (['prefix', 'suffix'] as const).flatMap((side) =>
    emptySlots(side, Math.max(0, cap[`${side}es`] - mods.filter((slot) => slot[0]?.type === side).length)).require);
  const locks = (m: Mod): boolean => m.source === 'bloodforged' || comesFractured(m);
  const without = [
    ...(item.carved ? [] : most([FRACTURED_COUNT], holding(locks))),
    ...most([CRAFTED_COUNT], holding(isEssenceMod)),
    ...most(DESECRATED_COUNTS, holding((m) => m.source === 'desecrated')),
    ...addedLines(trade, data, baseId, item.slots.flat().map((w) => w.modId)),
  ];
  return {
    search: { ...search, rarity: item.rarity, craftable: true, ...(item.level !== undefined ? { minItemLevel: item.level } : {}), ...(require.length ? { require } : {}), without },
    loose: loose || shareLine(trade, item.slots.map((slot) => slot[0]!.modId)),
  };
}
