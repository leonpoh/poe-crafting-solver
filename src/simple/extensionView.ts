// Whether the Tools page is showing (ToolsView.tsx: the in-game overlay and the price check extension), kept in the
// address (`#tools`) like the Waystones tab (waystoneView.ts), so Back returns to the planner and a link can open the
// page. `#price-check-extension`, the page's address before it held both, still opens it. The planner stays mounted.
import { useSyncExternalStore } from 'react';

export const TOOLS_HASH = 'tools';
/** The address the extension's page had before the Tools page (links already shared still open it). */
export const EXTENSION_HASH = 'price-check-extension';
const CHANGED = 'simple-extension-view';

const isOpen = (): boolean => window.location.hash === `#${TOOLS_HASH}` || window.location.hash === `#${EXTENSION_HASH}`;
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

export function useExtensionOpen(): boolean {
  return useSyncExternalStore(subscribe, isOpen, () => false);
}

/** Show the Tools page: a history entry of its own. */
export function openExtension(): void {
  if (isOpen()) return;
  try { window.history.pushState({ extension: true }, '', `${here()}#${TOOLS_HASH}`); } catch { window.location.hash = TOOLS_HASH; }
  changed();
}

/** Back to the planner: a step back in history when the page was opened from this page, else the hash dropped. */
export function leaveExtension(): void {
  const state = window.history.state as { extension?: boolean } | null;
  if (state?.extension) { window.history.back(); return; }
  try { window.history.replaceState(null, '', here()); } catch { window.location.hash = ''; }
  changed();
}
