// The crafted modifiers that arrive FRACTURED: locked on the item from the moment they land, so nothing takes them off.
//
// Two since 1.0 (the 1.0.0 patch notes, and the currencies' own text, "a new guaranteed Fractured Crafted modifier"):
//   - "Essence of the Breach now applies +20% to Maximum Quality as a Fractured Modifier";
//   - a jewel's "+1 Prefix Modifiers Allowed and +1 Suffix Modifier Allowed", from Potent Liquid Contempt and its Ancient
//     one, "are now considered Fractured Modifiers".
// "Now considered" covers the ones already on items, so the rule reads the MOD and never whether a copy marks it.
import type { ItemState, Mod, PatchData, PlacedMod } from './types.ts';

/** Potent Liquid Contempt's two mods, as tools/refresh/apply_jewels.mjs ships them: a prefix and a suffix. */
export const ALLOWED_SUFFIX_MOD = 'Jewels/CraftedJewelAdditionalSuffixAllowed';
export const ALLOWED_PREFIX_MOD = 'Jewels/CraftedJewelAdditionalPrefixAllowed';

/**
 * `caps` as an item holding these mods has them: Contempt's prefix makes room for one more suffix, its suffix for one
 * more prefix. The mod itself fills a slot of its own side like any other.
 */
export function roomierBy<C extends { readonly prefixes: number; readonly suffixes: number }>(caps: C, modIds: readonly string[]): C {
  const suffix = modIds.includes(ALLOWED_SUFFIX_MOD) ? 1 : 0;
  const prefix = modIds.includes(ALLOWED_PREFIX_MOD) ? 1 : 0;
  return prefix + suffix === 0 ? caps : { ...caps, prefixes: caps.prefixes + prefix, suffixes: caps.suffixes + suffix };
}

/** The family of the Essence of the Breach's "+20% to Maximum Quality", on every base it works on. */
const BREACH_FAMILY = 'LocalMaximumQuality';

export function comesFractured(mod: Mod): boolean {
  return mod.id === ALLOWED_SUFFIX_MOD || mod.id === ALLOWED_PREFIX_MOD
    || (mod.source === 'perfect_essence' && mod.family === BREACH_FAMILY);
}

/** `item` with every modifier that comes fractured marked so; the same item when there is none to mark. */
export function markFractured(data: PatchData, item: ItemState): ItemState {
  const loose = (p: PlacedMod): boolean => {
    const mod = p.fractured === true ? undefined : data.mods.get(p.modId);
    return mod !== undefined && comesFractured(mod);
  };
  if (![...item.prefixes, ...item.suffixes].some(loose)) return item;
  const mark = (arr: readonly PlacedMod[]): PlacedMod[] => arr.map((p) => (loose(p) ? { ...p, fractured: true } : p));
  return { ...item, prefixes: mark(item.prefixes), suffixes: mark(item.suffixes) };
}
