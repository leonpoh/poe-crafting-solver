// WHAT AN ESSENCE OF THE INFINITE'S MODIFIER IS CALLED. The data words all three of them "Strength, Dexterity or
// Intelligence", the list of what the essence can give; each is a modifier of its own (`Essence_Strength`, family
// Strength), and the item prints that attribute alone, "+26 to Strength" (the trade site's stats list no other wording).
// While the essence was thought to give the one asked for, the list did no harm. It gives one at random (2026-12-31), so
// a wrong one had the name of the one wanted: on a step card, in the mod list and to the overlay.
import type { Mod } from './types.ts';

/** The words the data prints for all three. */
export const ANY_ATTRIBUTE = 'Strength, Dexterity or Intelligence';

/** The attribute one of the three gives, by its family (`Strength`, `PercentageStrength`). */
export const attributeOf = (mod: Mod): string | undefined => /(Strength|Dexterity|Intelligence)$/.exec(mod.family)?.[1];

/** A modifier under the words an item prints for it. */
export function namedForItsAttribute(mod: Mod): Mod {
  if (!mod.text?.includes(ANY_ATTRIBUTE)) return mod;
  const own = attributeOf(mod);
  return own ? { ...mod, text: mod.text.replace(ANY_ATTRIBUTE, own) } : mod;
}

/** Whether a modifier, named for its attribute, is one of the three: a line in the data's own words is still read as it. */
export const fromTheInfinite = (mod: Mod): boolean =>
  attributeOf(mod) !== undefined && mod.tiers.some((t) => t.name.endsWith('Essence of the Infinite'));
