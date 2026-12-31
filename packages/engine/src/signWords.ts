import type { Mod } from './types.ts';

/**
 * A number whose SIGN the game says in words, on a modifier that rolls it both ways.
 *
 * Nearly every "reduced" modifier rolls only negative numbers, so its stored text already carries the right word and
 * a magnitude is all a reader needs (`within`, `rollLabel`). Two shipped modifiers roll both signs, and one text
 * cannot word both: Katla's Gloom's gloves suffix is "Leech Life #% faster" with 15 to 25 on one tier and -25 to -15
 * on the other, which the game prints "Leech Life #% slower" (Exiled Exchange 2's stats.ndjson lists that wording for
 * the negative roll of `base_life_leech_rate_+%`), and Eldra's Bloodforged helmet suffix rolls -30 to 50 in one range.
 * By magnitude the two gloves tiers were one and the same line.
 */
const OPPOSITE: Readonly<Record<string, string>> = { faster: 'slower', increased: 'reduced' };
const SIGNED = /(#%\s+)(faster|increased)\b/;

const low = (r: readonly number[]): number => Math.min(...r);
const high = (r: readonly number[]): number => Math.max(...r);

/** Does the mod's `i`th number roll above zero and below it? */
export const rollsBothSigns = (mod: Mod, i: number): boolean =>
  mod.tiers.some((t) => t.ranges[i] !== undefined && low(t.ranges[i]) < 0)
  && mod.tiers.some((t) => t.ranges[i] !== undefined && high(t.ranges[i]) > 0);

/** Can `range`, the mod's `i`th number at one tier, hold a value of `v`'s sign? Always, unless the mod rolls both. */
export const sameSign = (mod: Mod, i: number, range: readonly number[], v: number): boolean =>
  !rollsBothSigns(mod, i) || (v < 0 ? low(range) < 0 : high(range) > 0);

/** Apply `f` to each `#` of a text that is followed by a word with an opposite, given the number's place. */
function eachSigned(text: string, f: (i: number, words: string, number: string, word: string) => string): string {
  let i = -1;
  return text.replace(/#(?:%\s+(?:faster|increased)\b)?/g, (words) => {
    i += 1;
    const m = SIGNED.exec(words);
    return m ? f(i, words, m[1]!, m[2]!) : words;
  });
}

/** The mod's text as the game words a roll in `ranges`: "slower" for a tier whose number is below zero. */
export function textFor(mod: Mod, ranges: readonly (readonly number[])[]): string {
  return eachSigned(mod.text ?? mod.id, (i, words, number, word) => {
    const r = ranges[i];
    return r && high(r) < 0 && rollsBothSigns(mod, i) ? number + OPPOSITE[word]! : words;
  });
}

/** The places of the numbers the mod rolls both above and below zero and words by their sign. Most mods have none. */
export function signedPlaces(mod: Mod): readonly number[] {
  const out: number[] = [];
  eachSigned(mod.text ?? '', (i, words) => {
    if (rollsBothSigns(mod, i)) out.push(i);
    return words;
  });
  return out;
}

/** The mod's text with every such number worded as below zero (no shipped mod has more than one). */
export const textBelow = (mod: Mod): string =>
  eachSigned(mod.text ?? '', (i, words, number, word) => (rollsBothSigns(mod, i) ? number + OPPOSITE[word]! : words));
