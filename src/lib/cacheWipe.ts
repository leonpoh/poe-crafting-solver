// The full app's upgrade wipe: when CACHE_VERSION moves, drop what an older build left in this browser's
// storage (local and this tab's session), keeping the player's saved settings (every key under PREFS_PREFIX) and the
// simple page's own keys.
//
// It runs before the app draws, so it must never throw. Reading `localStorage` throws a SecurityError where a
// browser blocks site storage (cookies blocked, some private windows, a sandboxed frame), and a write can throw
// when the storage is full. Unguarded at the top of main.tsx, either one stopped the module before React
// mounted: a blank page. Here a blocked storage just skips the wipe.
import { PREFS_PREFIX } from './currencyPrefs.ts';

export const CACHE_VERSION = '2.1';

/**
 * Keys kept across the wipe besides PREFS_PREFIX: the simple page's own (simple.html, at /). It shares this origin and
 * so this localStorage with the full planner (/planner), but only the planner runs the wipe, and a first visit there
 * has no VERSION_KEY yet. Its plan's ticked steps (`simple-plan-ticks:`, RecipeLayout.tsx), its view choices
 * (`simple-plan-view2`, `simple-library-cards`) and its closed tip (`poecs.whyTip.v1`, LevelLadder.tsx) are the
 * player's progress and choices, not cache.
 */
const SIMPLE_PAGE_PREFIXES = ['simple-', 'poecs.'] as const;
const kept = (k: string): boolean => k.startsWith(PREFS_PREFIX) || SIMPLE_PAGE_PREFIXES.some((p) => k.startsWith(p));
export const VERSION_KEY = 'app_version';

export function wipeStaleCache(
  local: () => Storage = () => localStorage,
  session: () => Storage = () => sessionStorage,
  version = CACHE_VERSION,
): void {
  let stale = false;
  try {
    const ls = local();
    if (ls.getItem(VERSION_KEY) === version) return;
    stale = true;
    // Saved SETTINGS are not cache: carry them across the clear, or the player's "currencies I don't have"
    // list would vanish on every version bump and their plans change for no reason they could see.
    clearAllBut(ls);
    ls.setItem(VERSION_KEY, version);
  } catch { /* storage blocked or full: nothing to wipe, or nothing more we can do */ }
  // On its own, so a blocked sessionStorage never stops the settings above from being put back. The same keys are
  // kept there: the simple page's craft library filters and its "creator's link already counted" note live in this
  // tab's sessionStorage, and the full planner shares this origin (hidden since 2026-12-06, but kept here in case
  // it comes back).
  if (stale) try { clearAllBut(session()); } catch { /* blocked: nothing to clear */ }
}

/** Clear one storage, putting back every key `kept` names. */
function clearAllBut(s: Storage): void {
  const saved = Object.keys(s).filter(kept).map((k) => [k, s.getItem(k)] as const);
  s.clear();
  for (const [k, v] of saved) if (v !== null) s.setItem(k, v);
}
