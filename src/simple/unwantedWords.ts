// The step cards' word for a mod to get rid of. A craft lists the mods it wants, so any other is "junk"; where the player
// listed the mods they DON'T want instead (avoidMods.ts), a step card says "Unwanted suffix": a mod crossed out, or below
// the tier they set. A side with nothing crossed out takes any mod, so what is on it is "junk" there as in any craft (2026-12-30). Said where the line is drawn (MiniCard, LevelLadder's key): the cards' own logic reads "Junk …".
import { createContext } from 'react';

/** The sides with something crossed out. */
export interface CrossedOut { readonly prefix: boolean; readonly suffix: boolean }
export const NONE_CROSSED: CrossedOut = { prefix: false, suffix: false };
export const UnwantedWords = createContext<CrossedOut>(NONE_CROSSED);

/** Whether a line is said in those words: by its side, or where either side has something crossed out for one with none. */
export const saysUnwanted = (crossed: CrossedOut, side: 'prefix' | 'suffix' | undefined): boolean => (side ? crossed[side] : crossed.prefix || crossed.suffix);

/** A mini card's line in those words: "Junk suffix" → "Unwanted suffix", "Junk: low X" → "Unwanted: low X". */
export const unwantedLine = (line: string): string =>
  line.replace(/^Junk (prefix|suffix)/, 'Unwanted $1').replace(/^Junk: (low|second) /, 'Unwanted: $1 ').replace(/^Junk: /, 'Unwanted: ');
