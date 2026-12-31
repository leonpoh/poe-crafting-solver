// The Reforging Bench's Forgemarks (1.0): what each mark currency is used on and what its result can be.
// Every number is in `data/reforge/forgemarks.json` with its source (tools/refresh/apply_forgemarks.mjs);
// this file only reads it.
//
// A Forgemark is put on in place of one modifier of the player's choice; reforging turns it into a new
// FRACTURED modifier from the item's normal pool, at or above the mark's minimum modifier level, as a
// prefix or a suffix wherever the item has room (the game's text, and the maintainer's ruling 2026-12-12).

import file from '../../../data/reforge/forgemarks.json' with { type: 'json' };
import type { ItemBase } from './types.ts';

export type ForgemarkStrength = 'base' | 'greater' | 'perfect';

export interface Forgemark {
  /** Its key on the price sheet (`forgemark:iron_perfect`). */
  readonly key: string;
  /** iron (weapons, quivers), hide (armour, belts), gold (jewellery, belts), bloodstone (jewels). */
  readonly group: string;
  readonly strength: ForgemarkStrength;
  readonly name: string;
  /** Its picture under RePoE's art host. */
  readonly art: string;
  /** poe.ninja's id, a guess from its name. */
  readonly ninja: string;
  readonly categories: readonly string[];
  /** The lowest modifier level its result can have. */
  readonly minModLevel: number;
  /** The highest item level it can be used on; absent: no cap. */
  readonly maxItemLevel?: number;
}

export const FORGEMARKS: readonly Forgemark[] = file.forgemarks as readonly Forgemark[];

/**
 * The price key a planner charges a Forgemark of `strength` under, once the sheet is resolved for a base
 * (`pricesForBase`): `forgemark`, `forgemark_greater`, `forgemark_perfect`.
 */
export const forgemarkKey = (strength: ForgemarkStrength): string => (strength === 'base' ? 'forgemark' : `forgemark_${strength}`);

/**
 * The marks that can go on an item of this base and item level, by strength. A belt takes both a Hide and
 * a Gold: both are listed, and the sheet keeps the cheaper.
 */
export function forgemarksFor(base: Pick<ItemBase, 'category'>, itemLevel: number | undefined): readonly Forgemark[] {
  return FORGEMARKS.filter((m) => m.categories.includes(base.category)
    && (m.maxItemLevel === undefined || (itemLevel !== undefined && itemLevel <= m.maxItemLevel)));
}

/**
 * The mark of `strength` a player puts on this item: of those that fit (`forgemarksFor`), the one the sheet
 * prices cheapest, else the first. Its name is what a step card prints and pictures (a belt: Hide or Gold).
 */
export function forgemarkFor(
  base: Pick<ItemBase, 'category'>, itemLevel: number | undefined, strength: ForgemarkStrength,
  prices?: Readonly<Record<string, number>>,
): Forgemark | undefined {
  const fits = forgemarksFor(base, itemLevel).filter((m) => m.strength === strength);
  const priced = prices ? fits.filter((m) => prices[m.key] !== undefined) : [];
  return priced.sort((a, b) => (prices?.[a.key] ?? 0) - (prices?.[b.key] ?? 0))[0] ?? fits[0];
}

/** The lowest modifier level a Forgemark of this strength rolls (`minModLevel`, the same for every group). */
export function forgemarkFloor(strength: ForgemarkStrength): number {
  const m = FORGEMARKS.find((x) => x.strength === strength);
  if (!m) throw new Error(`no Forgemark of strength ${strength}`);
  return m.minModLevel;
}

/**
 * A Bloodvial (a Bloodmark): put on in place of a suffix, it reforges into one of its faction's Bloodforged
 * suffixes (`pools.bloodforged[faction]`, apply_bloodforged.mjs), FRACTURED like a Forgemark's result, each as likely
 * as the next (an assumption: the game data says only which can roll). One per item, never with a Forgemark.
 */
export interface Bloodmark {
  /** Its key on the price sheet (`bloodmark:komaki`). */
  readonly key: string;
  /** komaki (weapons), eldra (armour), rithva (rings, amulets), sevira (belts, amulets). */
  readonly faction: string;
  /** The game tag its Bloodforged mods carry. */
  readonly tag: string;
  readonly name: string;
  readonly art: string;
  readonly ninja: string;
  readonly categories: readonly string[];
  /** The modifier level of every Bloodforged mod: an item below it cannot hold one. */
  readonly minModLevel: number;
}

export const BLOODMARKS: readonly Bloodmark[] = file.bloodmarks;

/**
 * The Bloodvials that can go on an item of this base and item level: its category takes them, the base has
 * Bloodforged mods of that faction, and the item level reaches theirs (65). An amulet takes two.
 */
export function bloodmarksFor(base: Pick<ItemBase, 'category' | 'pools'>, itemLevel: number | undefined): readonly Bloodmark[] {
  return BLOODMARKS.filter((m) => m.categories.includes(base.category)
    && (base.pools.bloodforged?.[m.faction]?.suffixes.length ?? 0) > 0
    && itemLevel !== undefined && itemLevel >= m.minModLevel);
}

/** The Bloodvial whose reforge makes `modId` on this base, if it is a Bloodforged mod there. */
export function bloodmarkOf(base: Pick<ItemBase, 'pools'>, modId: string): Bloodmark | undefined {
  return BLOODMARKS.find((m) => base.pools.bloodforged?.[m.faction]?.suffixes.includes(modId));
}
