import type { EngineBase } from './engineTypes';
import type { ItemLimits } from '../../packages/engine/src/types.ts';
import { limitsWithRunes } from '../../packages/engine/src/runes.ts';

/**
 * How many prefixes, suffixes and crafted modifiers the gear tabs' pickers let a player add: the
 * base's OWN limits (`limitsOf`, carried on the picker's base as `limits`) plus any socketed rune.
 *
 * Both tabs used to call `limitsWithRunes(category, runes)` with no base limits, which starts from the
 * game's default three and three. Thirteen ring and amulet bases (a Tenebrous Ring holds one prefix and
 * five suffixes, a Dusk Amulet four and two) and every jewel (two and two) hold something else, and
 * every planner reads `limitsOf(base)` — so the picker refused slots the solve would fill and offered
 * slots no item has. Tested against `limitsOf` for every listed base in pickerLimits.test.ts.
 */
export function pickerLimits(base: EngineBase | undefined, runes: readonly string[]): ItemLimits {
  return limitsWithRunes(base?.category ?? '', runes, base?.limits);
}
