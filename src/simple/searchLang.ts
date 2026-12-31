// A modifier search typed in another language than the page's ("degats de froid", "全部法術技能等級" on the English page,
// 2026-12-30). The same game words that read a paste in that language (pasteLang.ts loads and keeps them here).
import { languagesOf, type PasteLang } from '../lib/itemTextLang.ts';
import { searchTexts } from './looseMatch.ts';

type Said = (text: string) => string | undefined;
const kept = new Map<PasteLang, Said>();
/** `mod`: a modifier's English line as the language says it. */
export const keepWords = (lang: PasteLang, mod: Said): void => { kept.set(lang, mod); };

/** `searchTexts` in English and the page's language (`also`), then, where that finds nothing, in each loaded language the search may be in. */
export function searchAnyLanguage(texts: readonly string[], query: string, also?: Said): ReadonlySet<string> {
  const found = searchTexts(texts, query, also);
  if (found.size > 0) return found;
  for (const lang of languagesOf(query)) {
    const said = kept.get(lang);
    const there = said && searchTexts(texts, query, said);
    if (there && there.size > 0) return there;
  }
  return found;
}
