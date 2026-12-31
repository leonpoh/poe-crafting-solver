// A wanted mod's numbers in a sentence of the plan's own words, which have an X there: the plan map and "Show every outcome".
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { modWords, namesIn } from './words.ts';

/**
 * Fills the numbers asked for into every mod these items hold: "X% increased Movement Speed lands" is "25% increased …". All of them
 * in one pass, the longest first: with one goal's own alone, a list said "(11–14)% increased Rarity of Items found lands" and, under it,
 * "X% increased Energy Shield lands" (2026-12-30). `also`: more mods by their words.
 */
export function withNumbers(items: Iterable<Pick<EnginePolicyNode, 'present' | 'blocked'>>, wanted: (words: string) => readonly string[], also: readonly string[] = []): (sentence: string) => string {
  // Said by the plan or by the page's own names for it (`namesIn`).
  const known = new Map<string, string>();
  const put = (w: string): void => { if (!known.has(w)) for (const said of [w, namesIn(w)]) known.set(said, w); };
  also.forEach(put);
  for (const n of items) for (const x of [...n.present, ...n.blocked]) put(modWords(x.text));
  const any = new RegExp([...known.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') || '(?!)', 'g');
  return (t) => t.replace(any, (k) => wanted(known.get(k)!).join(', ') || k);
}
