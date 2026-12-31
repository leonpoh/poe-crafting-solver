// Whether the recipe library is showing, kept in the address (`#library`) so the browser's Back and Forward move
// between the library and the planner, and a link can open the library. The planner stays mounted underneath,
// so going back to it keeps its craft and results.
import { useSyncExternalStore } from 'react';

export const LIBRARY_HASH = 'library';
/** "My crafts": the crafts this browser saved, drawn by the same library page (RecipeLibrary's saved view). */
export const SAVED_HASH = 'my-crafts';
/** "Profit crafts": crafts a player priced above their cost (server/profitListings.mjs), drawn by the same library page (its profit view). */
export const PROFIT_HASH = 'profit-crafts';
const CHANGED = 'simple-library-view';

const isOpen = (): boolean => [LIBRARY_HASH, SAVED_HASH, PROFIT_HASH].some((h) => window.location.hash === `#${h}`);
const isSaved = (): boolean => window.location.hash === `#${SAVED_HASH}`;
const isProfit = (): boolean => window.location.hash === `#${PROFIT_HASH}`;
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

export function useLibraryOpen(): boolean {
  return useSyncExternalStore(subscribe, isOpen, () => false);
}

/** Whether the library page shows the player's saved crafts ("My crafts") rather than every craft. */
export function useSavedView(): boolean {
  return useSyncExternalStore(subscribe, isSaved, () => false);
}

/** Whether the library page shows the Profit crafts page rather than every craft. */
export function useProfitView(): boolean {
  return useSyncExternalStore(subscribe, isProfit, () => false);
}

/** Show the library, or with `saved` the player's saved crafts, or with 'profit' the Profit crafts page: a history
 *  entry of its own. */
export function openLibrary(saved: boolean | 'profit' = false): void {
  const hash = saved === 'profit' ? PROFIT_HASH : saved ? SAVED_HASH : LIBRARY_HASH;
  if (isOpen()) {
    // Already on one of the library's pages (the footer's link): switch in place, the planner still one Back away.
    if (window.location.hash === `#${hash}`) return;
    try { window.history.replaceState(window.history.state, '', `${here()}#${hash}`); } catch { window.location.hash = hash; }
    changed();
    return;
  }
  try { window.history.pushState({ library: true }, '', `${here()}#${hash}`); } catch { window.location.hash = hash; }
  changed();
}

/**
 * Show the planner. 'back': the library's own Back link, which steps back in history when the library was opened
 * from this page (so Back and the link agree), else drops the hash. 'push': a recipe was opened, a new entry, so
 * the browser's Back returns to the library.
 */
export function leaveLibrary(how: 'back' | 'push'): void {
  const state = window.history.state as { library?: boolean } | null;
  if (how === 'back' && state?.library) { window.history.back(); return; }
  try {
    if (how === 'push') window.history.pushState(null, '', here()); else window.history.replaceState(null, '', here());
  } catch { window.location.hash = ''; }
  changed();
}
