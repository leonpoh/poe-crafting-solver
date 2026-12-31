// The page's side of the price add-on (extension/): a browser extension the player installs, which runs one trade
// search per press of "Fill in the price" (FillPrice.tsx) from the player's own browser and hands back the cheapest listings. The page never talks to
// the trade site; it talks to the helper's content script through window messages on its own window.
//
//   page   → { source: 'poecs-page', type: 'hello' }                        is the helper there?
//   helper → { source: 'poecs-helper', type: 'ready', version }              (also sent when it loads)
//   page   → { source: 'poecs-page', type: 'check', id, league, query }      one search (tradeLink.ts `tradeQuery`)
//   page   → { source: 'poecs-page', type: 'cancel', id }
//   helper → { source: 'poecs-helper', type: 'result', id, ok: true, listings, total, searchId }
//          | { source: 'poecs-helper', type: 'result', id, ok: false, error, retryAfter? }
//
// Everything the helper sends is read as untrusted: `readResult` keeps only well-formed fields.
import type { Listing } from './listingPrice.ts';
import type { TradeQueryBody } from './tradeLink.ts';

export type HelperError = 'rate' | 'blocked' | 'failed' | 'busy' | 'cancelled' | 'timeout';

export type HelperResult =
  | { readonly ok: true; readonly listings: readonly Listing[]; readonly total: number; readonly searchId?: string }
  | { readonly ok: false; readonly error: HelperError; readonly retryAfter?: number };

const ERRORS: readonly HelperError[] = ['rate', 'blocked', 'failed', 'busy', 'cancelled', 'timeout'];
const MAX_LISTINGS = 20;
/** A search and its listings take two requests; past this the page stops waiting. */
const TIMEOUT_MS = 45_000;

/** A helper's answer, read strictly. Null when it isn't one. */
export function readResult(x: unknown): (HelperResult & { readonly id: string }) | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (o.source !== 'poecs-helper' || o.type !== 'result' || typeof o.id !== 'string') return null;
  if (o.ok === true) {
    if (!Array.isArray(o.listings)) return null;
    const listings: Listing[] = [];
    for (const l of (o.listings as unknown[]).slice(0, MAX_LISTINGS)) {
      const r = l as Record<string, unknown> | null;
      if (r && typeof r.amount === 'number' && Number.isFinite(r.amount) && typeof r.currency === 'string' && r.currency.length <= 40) {
        listings.push({ amount: r.amount, currency: r.currency });
      }
    }
    const total = typeof o.total === 'number' && Number.isFinite(o.total) && o.total >= 0 ? o.total : listings.length;
    const searchId = typeof o.searchId === 'string' && /^[A-Za-z0-9]{1,40}$/.test(o.searchId) ? o.searchId : undefined;
    return { id: o.id, ok: true, listings, total, ...(searchId ? { searchId } : {}) };
  }
  const error = ERRORS.includes(o.error as HelperError) ? (o.error as HelperError) : 'failed';
  const retryAfter = typeof o.retryAfter === 'number' && Number.isFinite(o.retryAfter) && o.retryAfter > 0
    ? Math.min(3600, Math.ceil(o.retryAfter)) : undefined;
  return { id: o.id, ok: false, error, ...(retryAfter ? { retryAfter } : {}) };
}

let present = false;
const listeners = new Set<(on: boolean) => void>();
const waiting = new Map<string, (r: HelperResult) => void>();
let listening = false;

function listen(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('message', (e: MessageEvent) => {
    // Only the helper's content script, which posts on this very window.
    if (e.source !== window) return;
    const d = e.data as Record<string, unknown> | null;
    if (!d || d.source !== 'poecs-helper') return;
    if (d.type === 'ready') {
      if (!present) { present = true; for (const l of listeners) l(true); }
      return;
    }
    const r = readResult(d);
    if (!r) return;
    const done = waiting.get(r.id);
    if (done) { waiting.delete(r.id); done(r); }
  });
}

const post = (msg: Record<string, unknown>): void => { window.postMessage({ source: 'poecs-page', ...msg }, window.location.origin); };

/** Whether the helper is installed, as far as the page has heard; `onChange` hears when it says hello. */
export function watchHelper(onChange: (on: boolean) => void): () => void {
  listen();
  listeners.add(onChange);
  if (present) onChange(true);
  else if (typeof window !== 'undefined') post({ type: 'hello' });
  return () => { listeners.delete(onChange); };
}

let seq = 0;

/** One price check through the helper. Resolves, never rejects. */
export function checkWithHelper(league: string, query: TradeQueryBody, signal?: AbortSignal): Promise<HelperResult> {
  listen();
  const id = `c${Date.now().toString(36)}${(seq++).toString(36)}`;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (r: HelperResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      waiting.delete(id);
      resolve(r);
    };
    const timer = setTimeout(() => { post({ type: 'cancel', id }); finish({ ok: false, error: 'timeout' }); }, TIMEOUT_MS);
    waiting.set(id, finish);
    signal?.addEventListener('abort', () => { post({ type: 'cancel', id }); finish({ ok: false, error: 'cancelled' }); });
    post({ type: 'check', id, league, query });
  });
}

/** For tests: forget that the helper said hello. */
export function resetHelperForTests(): void {
  present = false;
  listeners.clear();
  waiting.clear();
}
