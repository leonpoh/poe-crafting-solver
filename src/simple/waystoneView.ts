// Whether the Atlas crafting page is showing, kept in the address like the library (libraryView.ts), so Back and
// Forward move between it and the gear planner, and a link can open it. The planner stays mounted.
//
// The page replaced the Waystones page (the maintainer's call, 2026-12-07) and holds two parts: the waystone guide
// and the Precursor Tablet planner. `#atlas/waystones` and `#atlas/tablets` open a part; a bare `#atlas` opens the
// part last shown in this browser. `#waystones`, the old page's address, still opens the waystone guide: links to it
// were shared and are in search results.
import { useSyncExternalStore } from 'react';

export const ATLAS_HASH = 'atlas';
/** The menu's link: the page itself, which opens on the part last shown. */
export const WAYSTONES_HASH = ATLAS_HASH;
const CHANGED = 'simple-waystones-view';
const PART_KEY = 'poe2htc.simple.atlas.part';

export type AtlasPart = 'waystones' | 'tablets';
export const ATLAS_PARTS: readonly AtlasPart[] = ['waystones', 'tablets'];

const OPEN = new Set([`#${ATLAS_HASH}`, `#${ATLAS_HASH}/waystones`, `#${ATLAS_HASH}/tablets`, '#waystones']);
const isOpen = (): boolean => OPEN.has(window.location.hash);

function remembered(): AtlasPart {
  try { return localStorage.getItem(PART_KEY) === 'tablets' ? 'tablets' : 'waystones'; } catch { return 'waystones'; }
}

/** The part the address asks for: its own, the old Waystones page's, or the one last shown here. */
function partNow(): AtlasPart {
  const h = window.location.hash;
  if (h === `#${ATLAS_HASH}/tablets`) return 'tablets';
  if (h === `#${ATLAS_HASH}/waystones` || h === '#waystones') return 'waystones';
  return remembered();
}

function subscribe(on: () => void): () => void {
  window.addEventListener('hashchange', on);
  window.addEventListener('popstate', on);
  window.addEventListener(CHANGED, on);
  return () => {
    window.removeEventListener('hashchange', on);
    window.removeEventListener('popstate', on);
    window.removeEventListener(CHANGED, on);
  };
}
const changed = (): void => { window.dispatchEvent(new Event(CHANGED)); };
const here = (): string => `${window.location.pathname}${window.location.search}`;

export function useWaystonesOpen(): boolean {
  return useSyncExternalStore(subscribe, isOpen, () => false);
}

/** Which part of the page shows. */
export function useAtlasPart(): AtlasPart {
  return useSyncExternalStore(subscribe, partNow, () => 'waystones');
}

/** Show the other part: the same history entry, its address changed, and remembered in this browser. */
export function showAtlasPart(part: AtlasPart): void {
  try { localStorage.setItem(PART_KEY, part); } catch { /* private mode: not remembered */ }
  try { window.history.replaceState(window.history.state, '', `${here()}#${ATLAS_HASH}/${part}`); } catch { window.location.hash = `${ATLAS_HASH}/${part}`; }
  changed();
}

/** Show the Atlas crafting page: a history entry of its own. */
export function openWaystones(): void {
  if (isOpen()) return;
  try { window.history.pushState({ waystones: true }, '', `${here()}#${ATLAS_HASH}`); } catch { window.location.hash = ATLAS_HASH; }
  changed();
}

/** Back to the gear planner: a step back in history when the page was opened from this page, else the hash dropped. */
export function leaveWaystones(): void {
  const state = window.history.state as { waystones?: boolean } | null;
  if (state?.waystones) { window.history.back(); return; }
  try { window.history.replaceState(null, '', here()); } catch { window.location.hash = ''; }
  changed();
}
