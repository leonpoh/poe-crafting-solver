// An item pasted in another language than the page's: its game words are loaded when such a text appears, and the paste
// boxes read again once they are in (2026-12-25: a Russian copy on the English page was "not read").
import { useEffect, useState } from 'react';
import { hasReader, keepReader, languagesOf, makeItemReader, type PasteLang } from '../lib/itemTextLang.ts';
import { makeTextTranslator } from '../lib/gameText.ts';
import { GAME_LOADERS } from './GameTextLayer.tsx';
import { keepWords } from './searchLang.ts';

const loading = new Map<PasteLang, Promise<void>>();
function load(lang: PasteLang): Promise<void> {
  const going = loading.get(lang) ?? (GAME_LOADERS[lang]?.() ?? Promise.reject(new Error(lang)))
    .then((m) => { keepReader(lang, makeItemReader(m.default)); keepWords(lang, makeTextTranslator(m.default, undefined).mod); })
    // Offline, or a site update moved the file: the text stays unread, and the next paste tries again.
    .catch(() => { loading.delete(lang); });
  loading.set(lang, going);
  return going;
}

const missing = (text: string): PasteLang[] => languagesOf(text).filter((l) => !hasReader(l));

/** Loads the words the pasted texts need. The number returned changes when some have arrived: read the texts again. */
export function usePasteLanguages(...texts: readonly string[]): number {
  const [arrived, setArrived] = useState(0);
  const need = [...new Set(texts.flatMap(missing))].join(' ');
  useEffect(() => {
    if (!need) return undefined;
    let live = true;
    void Promise.all(need.split(' ').map((l) => load(l as PasteLang))).then(() => { if (live) setArrived((n) => n + 1); });
    return () => { live = false; };
  }, [need]);
  return arrived;
}

/** Whether the words `text` needs are here already. */
export const readableNow = (text: string): boolean => missing(text).length === 0;

/** Runs `read` now, or once the words `text` needs have loaded. */
export function whenReadable(text: string, read: () => void): void {
  const need = missing(text);
  if (need.length === 0) read(); else void Promise.all(need.map(load)).then(read);
}
