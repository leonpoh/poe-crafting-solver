// The words the page could not read, sent so they can be fixed (the maintainer's call, 2026-12-24): a modifier search
// that found nothing and a pasted line no modifier matched. Never what
// was read, the item, or the browser's random id: the server counts texts, not players (server/failedText.mjs). A
// text holding a link, an email address, a handle or a long number is no modifier and is not sent; nor is a paste that
// is not an item at all, which may be anything the clipboard held.
import { useEffect } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { FILLER, MEANS, queryWords } from './looseMatch.ts';
import { notAMod } from './looseLines.ts';
import { visitSteps } from './visitSteps.ts';
import { whereMods } from './whereMods.ts';

export type FailedKind = 'search' | 'elsewhere' | 'line';
/** Kept in step with server/failedText.mjs `FIXED`, which says when to change it. */
export const FIXED = '2027-01-01b';
const MAX_LENGTH = 120;
const PER_PAGE = 20;
/** Kept in step with server/failedText.mjs `isPrivate`. */
const PRIVATE = /https?:|www\.|\S@\S|@\w|\d{7,}|\d[\d -]{9,}\d/i;

export interface FailedEnv { readonly send: (url: string, body: string) => boolean; readonly on: () => boolean }

export function failedRecorder(over: Partial<FailedEnv> = {}) {
  // Only where the visit is counted at all: the real site, and not a scripted browser (visitSteps.ts).
  const e: FailedEnv = { send: (u, b) => navigator.sendBeacon(u, b), on: () => visitSteps.recording(), ...over };
  const sent = new Set<string>();
  return (kind: FailedKind, texts: readonly string[], fits?: string): void => {
    if (!e.on()) return;
    const fresh: (readonly string[])[] = [];
    for (const raw of texts) {
      const t = raw.replace(/\s+/g, ' ').trim();
      const key = `${kind} ${t.toLowerCase()}`;
      if (t.length < 2 || t.length > MAX_LENGTH || PRIVATE.test(t) || sent.has(key) || sent.size >= PER_PAGE) continue;
      sent.add(key);
      fresh.push(fits ? [kind, t, fits] : [kind, t]);
      if (fresh.length === 5) break;
    }
    if (fresh.length === 0) return;
    try { e.send('/api/failed', JSON.stringify({ f: FIXED, t: fresh })); } catch { /* no beacon: not sent */ }
  };
}

/** The page's own. */
export const reportFailed = failedRecorder();

const textsOf = (data: PatchData): string[] => [...new Set([...data.mods.values()].flatMap((m) => (m.text === null ? [] : [m.text])))];
const words = new WeakMap<PatchData, ReadonlySet<string>>();
function gameWords(data: PatchData): ReadonlySet<string> {
  let w = words.get(data);
  if (!w) {
    w = new Set([...textsOf(data).flatMap(queryWords), ...Object.keys(MEANS)].filter((x) => !FILLER.has(x) && /^[a-z]{2,}$/.test(x)));
    words.set(data, w);
  }
  return w;
}

/** The lines that read like a modifier: at least half their words are the game's or a player's short form of one. */
export function modLike(data: PatchData, lines: readonly string[]): string[] {
  const known = gameWords(data);
  return lines.filter((l) => {
    if (notAMod(l)) return false;
    const said = queryWords(l).filter((w) => !FILLER.has(w) && /[a-z]/.test(w));
    return said.length > 0 && 2 * said.filter((w) => known.has(w)).length >= said.length;
  });
}

/** The kinds of item that can have the modifier `search` means (whereMods.ts), three at most, or undefined where no item can. */
export function itemsWith(data: PatchData, search: string): string | undefined {
  const names = (whereMods(data, search)?.kinds ?? []).map((k) => k.replace(/_/g, ' '));
  return names.length === 0 ? undefined : names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
}

/** Past a word still being typed. */
const WAIT_MS = 1500;

/** Send a search that found nothing and the pasted lines not read, once each has stood for a moment. */
export function useFailedText(data: PatchData, search: string, lines: string, send = reportFailed): void {
  useEffect(() => {
    if (!search) return undefined;
    const t = setTimeout(() => {
      const on = itemsWith(data, search);
      send(on ? 'elsewhere' : 'search', [search], on);
    }, WAIT_MS);
    return () => clearTimeout(t);
  }, [data, search, send]);
  useEffect(() => {
    if (!lines) return undefined;
    const t = setTimeout(() => send('line', modLike(data, lines.split('\n'))), WAIT_MS);
    return () => clearTimeout(t);
  }, [data, lines, send]);
}
