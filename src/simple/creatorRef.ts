// A creator's link (the maintainer's call, 2026-12-01): `?ref=<id>` on any link to the home page, usually a recipe
// or shared plan's link a creator puts under a video. A ref the site lists (data/simple/creators.json) shows a
// one-line welcome naming them, and the visit is counted on the server (server/creatorVisits.mjs) so the
// maintainer can tell a creator what their video sent. No cookie and nothing about the player is sent: the ref,
// whether the link opened a craft, and whether this browser is new to that creator this month (a month and the ids
// kept in localStorage, never sent). Bots are kept out three ways: the visit is sent by the page's script after it has
// been on screen a few seconds, never by a scripted browser, and the server drops known bots by User-Agent. A ref that is not listed shows nothing and sends nothing, so nobody can
// put a name of their choosing on the page.
import file from '../../data/simple/creators.json';

export interface Creator { readonly id: string; readonly name: string }

export const REF_PARAM = 'ref';
const ID = /^[a-z0-9-]{1,32}$/;

/** The listed creators, read strictly: an entry without a good id and a name is left out. */
export function readCreators(x: unknown): readonly Creator[] {
  const list = x !== null && typeof x === 'object' ? (x as { creators?: unknown }).creators : undefined;
  if (!Array.isArray(list)) return [];
  return list.flatMap((c: unknown): Creator[] => {
    if (c === null || typeof c !== 'object') return [];
    const { id, name } = c as Record<string, unknown>;
    return typeof id === 'string' && ID.test(id) && typeof name === 'string' && name.trim() !== '' && name.length <= 60
      ? [{ id, name: name.trim() }] : [];
  });
}

export const CREATORS: readonly Creator[] = readCreators(file);

/** The listed creator a link names, or null (no ref, a malformed one, or one not listed). */
export function creatorOf(search: string, list: readonly Creator[] = CREATORS): Creator | null {
  let ref: string | null;
  try { ref = new URLSearchParams(search).get(REF_PARAM); } catch { return null; }
  if (!ref) return null;
  const id = ref.trim().toLowerCase();
  return list.find((c) => c.id === id) ?? null;
}

const SENT_KEY = 'poe2htc.simple.refSent.v1';
/** The month this browser was last counted as a visitor of each creator: `{ "<id>": "2026-12" }`. Under `poecs.` so
 * the full planner's upgrade wipe keeps it (cacheWipe.ts). Nothing but creator ids and months. */
const SEEN_KEY = 'poecs.refSeen.v1';
/** How long the page must have been on screen before the visit is sent: a link preview or a tab opened and closed at
 * once is not a visit. */
export const VISIBLE_MS = 3_000;

/** Whether this browser was already counted as a visitor of `id` this month; marks it counted either way. */
function seenThisMonth(id: string, month: string): boolean {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}');
    const seen: Record<string, unknown> = raw !== null && typeof raw === 'object' ? { ...raw as Record<string, unknown> } : {};
    const was = seen[id] === month;
    seen[id] = month;
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
    return was;
  } catch { return false; /* storage blocked: the server's same-day check still catches a repeat */ }
}

export interface VisitEnv {
  readonly send: (url: string, body: string) => boolean;
  /** A browser driven by a script (Playwright, Selenium, Puppeteer) says so here. */
  readonly automated: boolean;
  readonly visible: () => boolean;
  /** Calls `fn` whenever the page is shown or hidden; returns the unsubscribe. */
  readonly onVisibility: (fn: () => void) => () => void;
  readonly now: () => Date;
}

const browserEnv = (): VisitEnv => ({
  send: (u, b) => navigator.sendBeacon(u, b),
  automated: navigator.webdriver === true,
  visible: () => document.visibilityState === 'visible',
  onVisibility: (fn) => { document.addEventListener('visibilitychange', fn); return () => document.removeEventListener('visibilitychange', fn); },
  now: () => new Date(),
});

/**
 * Count this visit once per tab, after the page has been on screen for VISIBLE_MS: the creator's id, whether the link
 * opened a craft, and whether this browser is new to that creator this month (`first`, the unique visitor count).
 * A browser driven by a script sends nothing. Sent as a beacon so it never holds up the page; returns a cancel
 * (the page closed before the visit counted).
 */
export function countVisit(c: Creator, craft: boolean, env: Partial<VisitEnv> = {}): () => void {
  const e = { ...browserEnv(), ...env };
  if (e.automated) return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  let done = false;
  const fire = (): void => {
    if (done) return;
    done = true;
    stop();
    try {
      if (sessionStorage.getItem(SENT_KEY) === c.id) return;
      sessionStorage.setItem(SENT_KEY, c.id);
    } catch { /* storage blocked: still count, at most once per page load */ }
    const first = !seenThisMonth(c.id, e.now().toISOString().slice(0, 7));
    try { e.send('/api/ref', JSON.stringify({ ref: c.id, craft, first })); } catch { /* no beacon: not counted */ }
  };
  const arm = (): void => {
    if (done) return;
    if (e.visible()) timer ??= setTimeout(fire, VISIBLE_MS);
    else if (timer !== null) { clearTimeout(timer); timer = null; }
  };
  const off = e.onVisibility(arm);
  function stop(): void { off(); if (timer !== null) clearTimeout(timer); timer = null; }
  arm();
  return () => { done = true; stop(); };
}
