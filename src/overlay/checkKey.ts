// The overlay's check key (Alt+S unless the player changed it), as the page tells players to press it.
//
// From version 0.3.0 the overlay app presses the game's copy key for the player when they press its check key
// (overlay-app/copy.cjs), and its preload hands the page `overlayApp.checkKey()`: the key as a player reads it, or ''
// when the app couldn't load its key library (then the player presses Ctrl+Alt+C as before). Older versions have no
// such call, and the page keeps telling those players to press Ctrl+Alt+C.
import { isNewer } from './OldOverlayNote.tsx';

/** The first overlay version with a check key: the Tools page names Alt+S once this version is the download. */
export const CHECK_KEY_VERSION = '0.3.0';

/** The check key of the overlay this page runs in, or null outside the app, on an older app, or without the key. */
export function overlayCheckKey(w: unknown = typeof window === 'undefined' ? undefined : window): string | null {
  const app = (w as { overlayApp?: { checkKey?: unknown } } | undefined)?.overlayApp;
  if (!app || typeof app !== 'object' || typeof app.checkKey !== 'function') return null;
  try {
    const key = (app.checkKey as () => unknown)();
    return typeof key === 'string' && /^[\w+]{1,40}$/.test(key) ? key : null;
  } catch {
    return null;
  }
}

/** Does this installer version have the check key? */
export function hasCheckKey(version: string): boolean {
  return version === CHECK_KEY_VERSION || isNewer(version, CHECK_KEY_VERSION);
}
