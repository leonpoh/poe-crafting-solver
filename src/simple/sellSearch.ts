// The trade search for a finished craft (a SellSpec, sellPrice.ts): what the plan's "Sell it?" card and each Profit
// crafts row link to, for the player to read the cheapest listing and type its price. The page never asks the trade
// site anything itself (GGG ToS §7): it only builds the link the player opens.
import type { PatchData } from '../../packages/engine/src/types.ts';
import { gearSearch, slotsWithNeeds, type GearTrade } from '../lib/gearTrade.ts';
import { tradeUrl } from '../lib/tradeLink.ts';
import type { SellSpec } from '../lib/sellPrice.ts';
import type { Raise } from './raised.ts';
import { raiseOf, raisedLow } from './sellQuality.ts';

/** The spec's mods as the page's targets: `[modId, tier, slot, need]`, slot 0 for a mod of its own. */
export const specTargets = (spec: SellSpec): { modId: string; tierDisplay: number; slot?: number; need?: number }[] =>
  spec.mods.map(([modId, tierDisplay, slot, need]) => (slot > 0 ? { modId, tierDisplay, slot, need } : { modId, tierDisplay }));

/**
 * The search's address, and whether some mods matched loosely; null when the search would show every class's items
 * (no category and no base name: a trap planned from white). Every one of the item's mods is asked for, so it finds
 * finished items; there is no empty-slot filter (the trade site's pseudo filters found none of the finished items
 * listed, 2026-12-07).
 * `raise`: the item's quality, by which its mods are looked up as they read; the spec's own when not given.
 */
export function sellSearch(trade: GearTrade, data: PatchData, spec: SellSpec, raise: Raise | undefined = raiseOf(data, spec)): { url: string; loose: boolean } | null {
  const { slots, needs } = slotsWithNeeds(specTargets(spec));
  const { search, loose, classless } = gearSearch(trade, data, spec.base, slots, needs, spec.name, raise && raisedLow(raise));
  if (classless) return null;
  return { url: tradeUrl({ league: spec.league, ...search, rarity: 'nonunique', minSockets: spec.sockets }), loose };
}
