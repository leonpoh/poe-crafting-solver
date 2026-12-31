// Errors on the page, sent to our own server for the owner's page (server/siteErrors.mjs): the message and what the visitor
// was doing, never the craft or the browser's random id. Addresses, modifier ids and quoted words are taken out of
// the message first, since those are the parts a visitor's own text or craft can be in. On only where a page installs it.
export type Doing = 'solve' | 'plan' | 'form' | 'library' | 'simulator' | 'other';

export interface ErrorEnv {
  readonly send: (url: string, body: string) => boolean;
  readonly doing: () => Doing;
  readonly origin: string;
}

const PER_PAGE = 10;
const MAX_LENGTH = 200;
/** Not this site's to fix, or no failure: a stopped solve, a request left behind, a browser's own notice, a script of another site.
 *  (An iPhone browser's own scripts are left out by the server: BROWSERS_OWN, server/siteErrors.mjs.) */
const NOT_OURS = /^(?:SolveCancelled|AbortError)\b|ResizeObserver loop|^(?:Error: )?Script error\.?$/;

export function errorText(e: unknown): string {
  const said = e instanceof Error ? (e.message.startsWith(e.name) ? e.message : `${e.name}: ${e.message}`) : typeof e === 'string' ? e : 'Unknown error';
  return said.replace(/(?:https?|blob|file):\S+/g, '(file)').replace(/"[^"]*"?|“[^”]*”?/g, '(text)').replace(/\b[A-Z]\w*\/\w+/g, '(mod)')
    .replace(/\d{7,}/g, '(number)').replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);
}

let env: ErrorEnv | null = null;
let sent = new Set<string>();

/** Note an error once a page: `doing` where the caller knows better than the page. Does nothing until installed. */
export function noteError(e: unknown, doing?: Doing): void {
  if (!env) return;
  try {
    const m = errorText(e);
    if (NOT_OURS.test(m) || sent.has(m) || sent.size >= PER_PAGE) return;
    sent.add(m);
    env.send('/api/errors', JSON.stringify({ m, w: doing ?? env.doing() }));
  } catch { /* never an error of its own */ }
}

/** Where a tab notes that it is open and in view, in `sessionStorage`: that outlives a crash of the tab, and no other tab reads it. */
const OPEN_KEY = 'poe2htc.tab-open';
const BEAT_MS = 5_000;

/**
 * A tab the browser ends (out of memory, "Aw, Snap!") runs no code and sends no report. So an open tab in view keeps a
 * note of what it is doing, taken away when it is left, hidden or closed: one still there when the tab loads again
 * means it was ended while in use. A hidden tab is not counted, since phones drop those as a matter of course.
 */
function watchForDeath(e: ErrorEnv, w: Window): () => void {
  const store = (): Storage | null => { try { return w.sessionStorage; } catch { return null; } };
  const lift = (): void => { try { store()?.removeItem(OPEN_KEY); } catch { /* storage refused */ } };
  const beat = (): void => { try { if (w.document.visibilityState === 'visible') store()?.setItem(OPEN_KEY, e.doing()); else lift(); } catch { /* storage full or refused */ } };
  try {
    const was = store()?.getItem(OPEN_KEY);
    if (was) noteError('The browser ended this tab while it was in use', was as Doing);
  } catch { /* storage refused */ }
  beat();
  const timer = w.setInterval(beat, BEAT_MS);
  w.document.addEventListener('visibilitychange', beat);
  w.addEventListener('pagehide', lift);
  w.addEventListener('pageshow', beat);
  return () => {
    w.clearInterval(timer);
    w.document.removeEventListener('visibilitychange', beat);
    w.removeEventListener('pagehide', lift);
    w.removeEventListener('pageshow', beat);
    lift();
  };
}

/** Listen for the page's uncaught errors. Those of a browser extension or another site's script are not ours. Returns its undo. */
export function installSiteErrors(over: Pick<ErrorEnv, 'doing'> & Partial<ErrorEnv>, w: Window = window): () => void {
  const e: ErrorEnv = { send: (u, b) => navigator.sendBeacon(u, b), origin: w.location.origin, ...over };
  env = e;
  sent = new Set();
  const ours = (stack: string): boolean => stack.includes(e.origin) && !/\b[\w-]*extension:\/\//.test(stack);
  const onError = (ev: ErrorEvent): void => { if (ev.filename.startsWith(e.origin)) noteError(ev.error ?? ev.message); };
  const onRejection = (ev: PromiseRejectionEvent): void => {
    if (ev.reason instanceof Error && ours(ev.reason.stack ?? '')) noteError(ev.reason);
  };
  w.addEventListener('error', onError);
  w.addEventListener('unhandledrejection', onRejection);
  const unwatch = watchForDeath(e, w);
  return () => { unwatch(); env = null; w.removeEventListener('error', onError); w.removeEventListener('unhandledrejection', onRejection); };
}
