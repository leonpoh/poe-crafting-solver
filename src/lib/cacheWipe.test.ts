import { describe, it, expect, beforeEach } from 'vitest';
import { wipeStaleCache, CACHE_VERSION, VERSION_KEY } from './cacheWipe';
import { PREFS_PREFIX } from './currencyPrefs';
import { VIEW_KEY } from '../simple/RecipeLayout';
import { CARDS_KEY } from '../simple/RecipeLibrary';

const blocked = (): Storage => { throw new DOMException('The operation is insecure.', 'SecurityError'); };

describe('wipeStaleCache — the upgrade wipe before the full app draws', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

  // A browser that blocks site storage throws on the very read of `localStorage`. Unguarded at the top of
  // main.tsx, that stopped the module before React mounted: a blank page instead of the app.
  it('does not throw when the browser blocks storage', () => {
    expect(() => wipeStaleCache(blocked, blocked)).not.toThrow();
  });

  it('does not throw when a write fails (storage full)', () => {
    localStorage.setItem(VERSION_KEY, 'old');
    const full = Object.create(localStorage) as Storage;
    Object.defineProperty(full, 'setItem', { value: () => { throw new DOMException('full', 'QuotaExceededError'); } });
    expect(() => wipeStaleCache(() => full, () => sessionStorage)).not.toThrow();
  });

  it('keeps saved settings and clears the rest on a new version', () => {
    localStorage.setItem(`${PREFS_PREFIX}x`, '1');
    localStorage.setItem('stale', 'y');
    sessionStorage.setItem('s', 'z');
    wipeStaleCache();
    expect(localStorage.getItem(`${PREFS_PREFIX}x`)).toBe('1');
    expect(localStorage.getItem('stale')).toBeNull();
    expect(sessionStorage.getItem('s')).toBeNull();
    expect(localStorage.getItem(VERSION_KEY)).toBe(CACHE_VERSION);
  });

  // A sessionStorage blocked on its own must not cost the player their settings.
  it('puts settings back even when sessionStorage is blocked', () => {
    localStorage.setItem(`${PREFS_PREFIX}x`, '1');
    wipeStaleCache(() => localStorage, blocked);
    expect(localStorage.getItem(`${PREFS_PREFIX}x`)).toBe('1');
  });

  it('leaves storage alone when the version already matches', () => {
    localStorage.setItem(VERSION_KEY, CACHE_VERSION);
    localStorage.setItem('kept', 'y');
    sessionStorage.setItem('s', 'z');
    wipeStaleCache();
    expect(localStorage.getItem('kept')).toBe('y');
    expect(sessionStorage.getItem('s')).toBe('z');
  });

  // The simple page (simple.html, at /) and the full planner (/planner) share one origin, so one localStorage. Only
  // the planner runs this wipe, and a first visit there has no VERSION_KEY yet: it wiped the simple page's own
  // keys, which sit outside PREFS_PREFIX. A player half way through a craft lost the steps they had ticked off.
  it("keeps the simple page's ticked steps and view choices when the planner opens", () => {
    const simple = {
      'simple-plan-ticks:abc123': '["0|1.1|Regal Orb"]',
      [VIEW_KEY]: 'cards',
      [CARDS_KEY]: 'detailed',
      'poecs.whyTip.v1': '1',
    };
    for (const [k, v] of Object.entries(simple)) localStorage.setItem(k, v);
    localStorage.setItem('stale', 'y');
    wipeStaleCache();
    for (const [k, v] of Object.entries(simple)) expect(localStorage.getItem(k)).toBe(v);
    expect(localStorage.getItem('stale')).toBeNull();
  });

  // The same goes for the tab's sessionStorage: the simple page keeps its craft library filters there (RecipeLibrary)
  // and the note that this tab already counted a creator's link (creatorRef). The footer's "/planner" link opens in
  // the same tab, so coming back lost the player's filters and counted the creator's visit a second time.
  it("keeps the simple page's session keys when the planner opens", () => {
    const session = { 'poe2htc.simple.library.v2': '{"text":"ring"}', 'poe2htc.simple.refSent.v1': 'someone' };
    for (const [k, v] of Object.entries(session)) sessionStorage.setItem(k, v);
    sessionStorage.setItem('stale', 'z');
    wipeStaleCache();
    for (const [k, v] of Object.entries(session)) expect(sessionStorage.getItem(k)).toBe(v);
    expect(sessionStorage.getItem('stale')).toBeNull();
  });
});
