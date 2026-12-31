// Whether the Crafting tips page is showing (TipsView.tsx), kept in the address (`#tips`) like the Tools page
// (extensionView.ts), so Back returns to the planner and a link can open the page. The planner stays mounted.
import { useSyncExternalStore } from 'react';

export const TIPS_HASH = 'tips';
const CHANGED = 'simple-tips-view';

const isOpen = (): boolean => window.location.hash === `#${TIPS_HASH}`;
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

export function useTipsOpen(): boolean {
  return useSyncExternalStore(subscribe, isOpen, () => false);
}

/** Show the tips page: a history entry of its own. */
export function openTips(): void {
  if (isOpen()) return;
  try { window.history.pushState({ tips: true }, '', `${here()}#${TIPS_HASH}`); } catch { window.location.hash = TIPS_HASH; }
  changed();
}

/** Back to the planner: a step back in history when the page was opened from this page, else the hash dropped. */
export function leaveTips(): void {
  const state = window.history.state as { tips?: boolean } | null;
  if (state?.tips) { window.history.back(); return; }
  try { window.history.replaceState(null, '', here()); } catch { window.location.hash = ''; }
  changed();
}
