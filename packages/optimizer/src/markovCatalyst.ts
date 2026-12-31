// The Omen of Catalysing Exaltation, as an MDP move (markovActions.ts).
//
// A ring or amulet raised to some catalyst quality, then Exalted under the omen: the omen spends the
// quality and makes the modifiers of the quality's type more likely, by `omenMultiplier(quality)` (an
// ESTIMATE from a measured x5 at 20% and x7.5 at 40%, `data/quality/quality.json`). So the move is an
// Exalt (any strength, any side omen, or Greater Exaltation) drawn from a pool whose tagged modifiers
// weigh that many times more, priced at the Exalt, the omen, and the catalysts it takes to put the
// quality back from nothing (`catalystsToReach`; the omen spends it all).
//
// Built by handing the ordinary action space a copy of the data with the tagged modifiers' tier weights
// multiplied: every rule an Exalt follows there (family exclusion, side caps, siblings, the junk
// correction, the level lines) then holds for the catalysing one with no second copy of the arithmetic.

import type { McTarget } from './markovState.ts';
import type { Mod, PatchData } from '../../engine/src/types.ts';
import {
  CATALYST_BY_ID, CATALYSTS, catalystsToReach, fillLevels, omenMultiplier, type Catalyst,
} from '../../engine/src/quality.ts';

/** One catalysing Exalt the solve may offer: which catalyst, filled to what, and how many that takes. */
export interface CatalystFill {
  readonly id: string;
  /** The quality the item is raised to before the omened Exalt, in percent. */
  readonly quality: number;
  /** Expected catalysts to raise it there from 0 (`catalystsToReach`). */
  readonly uses: number;
  /** The weight multiplier on the tagged modifiers at that quality (`omenMultiplier`). */
  readonly mult: number;
}

/** The catalysts that act on at least one of the positions the player named: no other one can help. */
export function catalystsForTargets(list: readonly McTarget[]): readonly Catalyst[] {
  const tags = new Set<string>();
  for (const t of list) {
    if (t.obstacle || t.fractured) continue;
    for (const c of t.mods) for (const tag of c.mod.tags) tags.add(tag);
  }
  return CATALYSTS.filter((c) => tags.has(c.tag));
}

/** Every catalysing Exalt worth offering on an item of this level and quality cap, for these positions. */
export function catalystFills(list: readonly McTarget[], level: number, maxQuality: number): readonly CatalystFill[] {
  const out: CatalystFill[] = [];
  for (const c of catalystsForTargets(list)) {
    for (const quality of fillLevels(maxQuality)) {
      out.push({ id: c.id, quality, uses: catalystsToReach(level, 0, quality), mult: omenMultiplier(quality) });
    }
  }
  return out;
}

/** A modifier with every tier's weight multiplied, when it carries the tag; the same object otherwise. */
const boostMod = (mod: Mod, tag: string, mult: number): Mod =>
  (mod.tags.includes(tag) ? { ...mod, tiers: mod.tiers.map((t) => ({ ...t, weight: t.weight * mult })) } : mod);

/** What the action space reads weights from, with the catalyst's modifiers weighed `mult` times. */
export interface Boosted {
  readonly data: PatchData;
  readonly list: readonly McTarget[];
  readonly sameSide: readonly (readonly Mod[])[];
}

/** The data, positions and siblings an omened Exalt draws from: tagged tiers weigh `mult` times more. */
export function boostedFor(
  data: PatchData, list: readonly McTarget[], sameSide: readonly (readonly Mod[])[], catalystId: string, mult: number,
): Boosted {
  const tag = CATALYST_BY_ID.get(catalystId)?.tag;
  if (tag === undefined) throw new Error(`unknown catalyst ${catalystId}`);
  const mods = new Map<string, Mod>();
  for (const [id, m] of data.mods) mods.set(id, boostMod(m, tag, mult));
  const swap = (m: Mod): Mod => mods.get(m.id) ?? m;
  return {
    data: { ...data, mods },
    list: list.map((t) => ({ ...t, mods: t.mods.map((c) => ({ ...c, mod: swap(c.mod) })) })),
    sameSide: sameSide.map((ms) => ms.map(swap)),
  };
}
