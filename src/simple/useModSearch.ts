// The mod search of the form: the wanted mods' (part 2) and the starting item's (StartPicker.tsx).
import { useMemo } from 'react';
import type { EngineMod } from '../lib/engineTypes.ts';
import { currentText } from '../lib/gameText.ts';
import { hiddenTwin } from './essenceTwins.ts';
import { searchTexts } from './looseMatch.ts';
import { plainFirst } from './modPick.ts';
import { usePasteLanguages } from './pasteLang.ts';
import { rarestFirst, type ModChance } from './rarity.ts';
import { searchAnyLanguage } from './searchLang.ts';

/** How many results a search shows. */
const SHOWN = 12;

/** Every mod of `mods` as a list offers it: one line each, an essence mod's rolled twin being that line too. */
export const pickable = (mods: readonly EngineMod[]): EngineMod[] => mods.filter((m) => !hiddenTwin(m, mods));

/** The mods the typed words find, the plain ones first, or the rarest. */
export function useModSearch(mods: readonly EngineMod[], search: string, chances: ReadonlyMap<string, ModChance>, rarest: boolean): readonly EngineMod[] {
  // A search in another language than the page's: its words load, then it is read again (searchLang.ts).
  const notHere = useMemo(() => {
    const q = search.trim();
    return q !== '' && searchTexts(mods.map((m) => m.text), q, (t) => currentText().mod(t)).size === 0;
  }, [mods, search]);
  const searchLangs = usePasteLanguages(notHere ? search : '');
  return useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    // The mod's line in the page's language matches too (gameText: the game's own wording), beside the English.
    const local = currentText();
    // A player's own words count too: hp, ms, all res, a slip of the keyboard (looseMatch.ts).
    const shown = pickable(mods);
    const found = searchAnyLanguage(shown.map((m) => m.text), q, (t) => local.mod(t));
    const hits = shown.filter((m) => found.has(m.text));
    return (rarest ? rarestFirst(hits, (m) => chances.get(m.id)) : plainFirst(hits)).slice(0, SHOWN);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `searchLangs`: the search reads the languages loaded so far
  }, [mods, search, rarest, chances, searchLangs]);
}
