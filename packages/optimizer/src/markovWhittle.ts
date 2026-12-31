// The Omen of Whittling in the true cost — with a Chaos Orb of every strength.
//
// The omen makes the next Chaos Orb "remove the lowest level modifier" (poe2db, internal id
// `OmenOnChaosLowestLevelMod`). That needs levels, and the lattice keeps none (TODO 12b), so the state
// carries a coarse fact when this move is in play: the LEVEL LINES are the lowest of the levels the targets
// accept (`WHITTLE_LINES` of them), and per side the state counts how many junk mods sit in each bucket between two lines (`lo`,
// markovState.ts). A target on the item sits at or above its own accepted tier, so junk under the lowest
// present target's line is lower than every target and the omen is sure to take junk. That is the case
// the omen is bought for (slam, whittle the junk, slam again), and the one where a Greater or Perfect
// Chaos Orb can be worth its price: its higher floor puts more of its rolls on a target at its tier.
//
// A mod a bone placed is tracked too: a target as any target is, and junk by the bucket its own level falls
// in (`flagLowOf`, markovState.ts). It was once read as never the lowest, which the replay measured wrong.
//
// What the model does NOT know it reads cautiously (`whittleRemoval`, markovActions.ts): with no junk under
// the lowest present target's line, the target with the lowest accepted level is assumed to be the one taken. And a target is assumed to sit
// at its accepted tier's level, the lowest it can. Both can only make the omen look worse than it is, so a
// policy that plays it is not flattered by the model — and the app says the cost is cautious there.
//
// Carrying `lo` multiplies the lattice, so it is GATED like the Fracturing Orb (markovGate.ts): a Whittled
// Chaos costs at least the omen plus a Chaos Orb, so it can only pay on a craft where some finish from a
// Rare costs more than that — the high end (9,558 ex for the omen on the shipped sheet, 2026-11-18).

import { TABLET_CATEGORY, type ItemBase, type ItemState, type PatchData } from '../../engine/src/types.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import { pricesForBase, stepAvailable, stepCost } from './cost.ts';
import type { LiveBuckets, McTarget } from './markovState.ts';
import { tracksBlocked } from './markovState.ts';

/**
 * How many level lines the state tracks junk against: the lowest target levels, this many of them (the maintainer's
 * call, 2026-12-20: ONE, for speed). Junk above the last line is never known to sit under a target, so where none sits
 * under the lowest present target's line the omen is read as taking a target (`whittleRemoval`): the cautious reading,
 * which the app already discloses ("the cost may be a little high"). One line against every distinct level, on a held
 * pair of 4-mod Boots able to start over with the omen at 300 ex: 54,143 states, 10.8 s, 0.49 GB, 14,531 ex, against
 * 311,369 states, 55.5 s, 1.46 GB, 13,084 ex (two lines: 142,522 states, 22.5 s, 13,380 ex).
 */
export const WHITTLE_LINES = 1;

/**
 * Each position's lowest accepted level, and the lowest of them all (`below`): junk under `below` is junk
 * the omen takes before any target. An obstacle (a mod nobody asked for) and a fractured target are
 * `Infinity`: neither is a target the omen could cost. With no real target at all, `below` is Infinity —
 * everything on the item is unwanted, so every junk mod is "low".
 */
export function whittleFloorOf(list: readonly McTarget[], maxLines = WHITTLE_LINES): { readonly below: number; readonly levels: number[]; readonly lines: number[] } {
  const levels = list.map((t) => {
    if (t.obstacle || t.fractured) return Infinity;
    // A tier the data cannot place reads as level 0: nothing is below it, the cautious reading.
    return Math.min(...t.mods.map((m) => m.mod.tiers[m.minIndex]?.ilvl ?? 0));
  });
  const finite = [...new Set(levels.filter((l) => Number.isFinite(l)))].sort((a, b) => a - b);
  return { below: Math.min(Infinity, ...levels), levels, lines: finite.length > 0 ? finite.slice(0, maxLines) : [Infinity] };
}

/**
 * Which level buckets junk can ever sit in, per side (markovState.ts, `LowCode`): bucket b of `lines` is
 * live when some tier a junk mod of the side's pool rolls at this item level, or one the held item carries, falls
 * in [lines[b−1], lines[b]). A dead bucket stays empty in every state, so the lattice leaves it out —
 * exactly, since no move can put junk there. The bone's junk mod (`flagged`) is read the same way over what
 * a bone can place: the normal pool and the desecrated one (bone floors only take tiers away).
 */
export function liveBuckets(
  data: PatchData, pools: ItemBase['pools'], level: number, lines: readonly number[], held: ItemState,
  /** Mods that never land as junk: a target's own (off tier it lands `blocked`) and its siblings. */
  notJunk: ReadonlySet<string> = new Set(),
  /**
   * The positions, and each same-side sibling's position (markovSiblings.ts): with them, where each blocked
   * position's mod can sit — an off-tier roll of a member (under its wanted tier) or any tier of a sibling.
   */
  blocking?: { readonly list: readonly McTarget[]; readonly blocks: ReadonlyMap<string, number> },
): LiveBuckets {
  const none = (): boolean[] => lines.map(() => false);
  const plain = { prefix: none(), suffix: none() };
  const flagged = { prefix: none(), suffix: none() };
  const mark = (to: Record<'prefix' | 'suffix', boolean[]>, side: 'prefix' | 'suffix', ilvl: number): void => {
    const b = lines.filter((l) => l <= ilvl).length;
    if (b < lines.length) to[side][b] = true;
  };
  for (const side of ['prefix', 'suffix'] as const) {
    const normal = side === 'prefix' ? pools.normal.prefixes : pools.normal.suffixes;
    const desecrated = side === 'prefix' ? pools.desecrated.prefixes : pools.desecrated.suffixes;
    for (const id of normal) {
      if (notJunk.has(id)) continue;
      for (const t of data.mods.get(id)?.tiers ?? []) if (t.ilvl <= level) { mark(plain, side, t.ilvl); mark(flagged, side, t.ilvl); }
    }
    for (const id of desecrated) {
      if (notJunk.has(id)) continue;
      for (const t of data.mods.get(id)?.tiers ?? []) if (t.ilvl <= level) mark(flagged, side, t.ilvl);
    }
    for (const p of side === 'prefix' ? held.prefixes : held.suffixes) {
      if (notJunk.has(p.modId)) continue;
      const ilvl = data.mods.get(p.modId)?.tiers.find((t) => t.name === p.tierName)?.ilvl;
      if (ilvl === undefined) continue;
      mark(plain, side, ilvl);
      mark(flagged, side, ilvl);
    }
  }
  if (!blocking || !tracksBlocked(lines.length, blocking.list.length)) return { ...plain, flagged };
  const at = (ilvl: number): number => lines.filter((l) => l <= ilvl).length;
  const blocked = blocking.list.map(() => lines.map(() => false));
  blocking.list.forEach((t, i) => {
    for (const m of t.mods) {
      m.mod.tiers.forEach((tier, k) => {
        if (k < m.minIndex && tier.ilvl <= level && at(tier.ilvl) < lines.length) blocked[i]![at(tier.ilvl)] = true;
      });
    }
  });
  for (const [id, i] of blocking.blocks) {
    for (const tier of data.mods.get(id)?.tiers ?? []) if (tier.ilvl <= level && at(tier.ilvl) < lines.length) blocked[i]![at(tier.ilvl)] = true;
  }
  // …and whatever the held item carries there.
  for (const p of [...held.prefixes, ...held.suffixes]) {
    const i = blocking.blocks.get(p.modId) ?? blocking.list.findIndex((t) => t.mods.some((m) => m.mod.id === p.modId));
    const ilvl = data.mods.get(p.modId)?.tiers.find((tt) => tt.name === p.tierName)?.ilvl;
    if (i >= 0 && ilvl !== undefined && at(ilvl) < lines.length) blocked[i]![at(ilvl)] = true;
  }
  return { ...plain, flagged, blocked };
}

/**
 * The cheapest Whittled Chaos on this craft — the omen and a Chaos Orb — or `undefined` where it is not a
 * move: either unpriced or excluded (an unpriced omen is UNAVAILABLE, never free), or a Precursor Tablet
 * (a tablet is run with four modifiers and a removal is never part of its plan).
 */
export function whittleOffered(rawPrices: Prices, start: ItemState, policy?: CurrencyPolicy): number | undefined {
  if (start.base.category === TABLET_CATEGORY) return undefined;
  const prices = pricesForBase(rawPrices, start.base, start.level);
  const step = { currency: 'chaos', omen: 'whittling' } as const;
  return stepAvailable(prices, policy, step) ? stepCost(prices, step) : undefined;
}
