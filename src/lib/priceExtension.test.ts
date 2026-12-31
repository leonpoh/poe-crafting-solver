import { describe, it, expect } from 'vitest';
import '../../extension/trade.js';

// THE PRICE CHECK EXTENSION'S SEARCH: two requests, the cheapest listings' prices back, and it waits whenever the
// trade site says it is close to its limits, after a 429, or before MIN_GAP_MS has passed since the last check.

interface Res { ok: boolean; status: number; headers: { get: (h: string) => string | null }; json: () => Promise<unknown> }
type Fetch = (url: string, init?: Record<string, unknown>) => Promise<Res>;
const T = (globalThis as unknown as { PoecsTrade: {
  waitFromHeaders: (get: (h: string) => string | null) => number;
  listingsOf: (j: unknown) => { amount: number; currency: string }[];
  makeChecker: (o: { fetchFn: Fetch; now?: () => number; sleep?: (ms: number, signal?: AbortSignal) => Promise<boolean>; saved?: unknown; onState?: (s: unknown) => void }) => { check: (league: string, query: unknown, signal?: AbortSignal) => Promise<Record<string, unknown>> };
  MIN_GAP_MS: number;
  MAX_SELF_WAIT_MS: number;
} }).PoecsTrade;

const res = (status: number, body: unknown, headers: Record<string, string> = {}): Res => {
  const h: Record<string, string> = { 'content-type': 'application/json', ...headers };
  return { ok: status >= 200 && status < 300, status, headers: { get: (k) => h[k.toLowerCase()] ?? null }, json: () => Promise.resolve(body) };
};
const query = { query: { status: { option: 'securable' }, stats: [] }, sort: { price: 'asc' } };

describe('the rate limits the trade site reports', () => {
  it('waits out a limit one hit from full, and a penalty in force', () => {
    const h = (m: Record<string, string>) => (k: string) => m[k] ?? null;
    expect(T.waitFromHeaders(h({ 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': '8:10:60,15:60:120', 'x-rate-limit-ip-state': '1:10:0,2:60:0' }))).toBe(0);
    expect(T.waitFromHeaders(h({ 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': '8:10:60,15:60:120', 'x-rate-limit-ip-state': '7:10:0,2:60:0' }))).toBe(10);
    expect(T.waitFromHeaders(h({ 'x-rate-limit-rules': 'Ip,Account', 'x-rate-limit-ip': '8:10:60', 'x-rate-limit-ip-state': '1:10:0',
      'x-rate-limit-account': '3:5:60', 'x-rate-limit-account-state': '3:5:45' }))).toBe(45);
    expect(T.waitFromHeaders(() => null)).toBe(0);
  });
});

describe('one check', () => {
  it('searches, then reads the cheapest listings', async () => {
    const urls: string[] = [];
    const fetchFn: Fetch = (url) => {
      urls.push(url);
      return Promise.resolve(url.includes('/search/')
        ? res(200, { id: 'Abc123', result: ['l1', 'l2'], total: 37 })
        : res(200, { result: [{ listing: { price: { amount: 400, currency: 'divine' } } }, { listing: { price: { amount: 3, currency: 'exalted' } } }, { listing: {} }] }));
    };
    const r = await T.makeChecker({ fetchFn }).check('Fate of the Vaal', query);
    expect(r).toEqual({ ok: true, listings: [{ amount: 400, currency: 'divine' }, { amount: 3, currency: 'exalted' }], total: 37, searchId: 'Abc123' });
    expect(urls[0]).toBe('https://www.pathofexile.com/api/trade2/search/poe2/Fate%20of%20the%20Vaal');
    expect(urls[1]).toBe('https://www.pathofexile.com/api/trade2/fetch/l1,l2?query=Abc123');
  });

  it('says there are no listings without a second request', async () => {
    let n = 0;
    const r = await T.makeChecker({ fetchFn: () => { n++; return Promise.resolve(res(200, { id: 'x', result: [], total: 0 })); } }).check('L', query);
    expect(r).toMatchObject({ ok: true, listings: [], total: 0 });
    expect(n).toBe(1);
  });

  it('stops on a 429 for as long as it says, and asks nothing meanwhile', async () => {
    let t = 0;
    let n = 0;
    const c = T.makeChecker({ now: () => t, fetchFn: () => { n++; return Promise.resolve(res(429, {}, { 'retry-after': '30' })); } });
    expect(await c.check('L', query)).toEqual({ ok: false, error: 'rate', retryAfter: 30 });
    t += 10_000;
    expect(await c.check('L', query)).toMatchObject({ ok: false, error: 'rate', retryAfter: 20 });
    expect(n).toBe(1);
  });

  it('keeps checks apart by waiting itself, never saying trade asked to slow down when it did not', async () => {
    // Found against the live trade site (2026-12-04): a second craft opened within MIN_GAP_MS was told "Trade asked to
    // slow down" while trade's own state was 2 of 5 searches. The gap is the extension's own: it waits it out and searches.
    let t = 0;
    const slept: number[] = [];
    const sleep = (ms: number) => { slept.push(ms); t += ms; return Promise.resolve(true); };
    let n = 0;
    const c = T.makeChecker({ now: () => t, sleep, fetchFn: () => { n++; return Promise.resolve(res(200, { id: 'x', result: [], total: 0 },
      { 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': '5:10:60,15:60:300', 'x-rate-limit-ip-state': '2:10:0,3:60:0' })); } });
    expect(await c.check('L', query)).toMatchObject({ ok: true });
    t += 1000;
    expect(await c.check('L', query)).toMatchObject({ ok: true });
    expect(slept).toEqual([T.MIN_GAP_MS - 1000]);
    expect(n).toBe(2);
  });

  it('says slow down only when trade says a penalty is in force, or its own wait would be long', async () => {
    let t = 0;
    const sleep = (ms: number) => { t += ms; return Promise.resolve(true); };
    const c = T.makeChecker({ now: () => t, sleep, fetchFn: () => Promise.resolve(res(200, { id: 'x', result: [], total: 0 },
      { 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': '5:10:60', 'x-rate-limit-ip-state': '6:10:60' })) });
    await c.check('L', query);
    expect(await c.check('L', query)).toMatchObject({ ok: false, error: 'rate', retryAfter: 60 });
    // A limit one hit from full whose period is longer than the extension waits by itself: said as a wait.
    let u = 0;
    const d = T.makeChecker({ now: () => u, sleep: (ms) => { u += ms; return Promise.resolve(true); }, fetchFn: () => Promise.resolve(res(200, { id: 'x', result: [] },
      { 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': '30:300:1800', 'x-rate-limit-ip-state': '29:300:0' })) });
    await d.check('L', query);
    expect(await d.check('L', query)).toMatchObject({ ok: false, error: 'rate', retryAfter: 300 });
    expect(T.MAX_SELF_WAIT_MS).toBeLessThan(300_000);
  });

  it('says a human check or sign-in page is in the way, and a wait cancelled is cancelled', async () => {
    let t = 0;
    const c = T.makeChecker({ now: () => t, sleep: () => Promise.resolve(false), fetchFn: () => Promise.resolve(res(403, '<html>', { 'content-type': 'text/html' })) });
    expect(await c.check('L', query)).toEqual({ ok: false, error: 'blocked' });
    t += 1000;
    expect(await c.check('L', query)).toEqual({ ok: false, error: 'cancelled' });
  });

  it('runs one check at a time, and refuses a search that is not one', async () => {
    let t = 0;
    let release: () => void = () => undefined;
    const c = T.makeChecker({ now: () => t, fetchFn: () => new Promise((ok) => { release = () => ok(res(200, { id: 'x', result: [] })); }) });
    const first = c.check('L', query);
    t += 60_000;
    expect(await c.check('L', query)).toEqual({ ok: false, error: 'busy' });
    release();
    await first;
    expect(await c.check('L', { nope: 1 })).toEqual({ ok: false, error: 'failed' });
    expect(await c.check('', query)).toEqual({ ok: false, error: 'failed' });
  });
});

// A trade site that enforces its limits the way the live one does (rules and windows as it reported them, 2026-12-04):
// each endpoint keeps its own hits, a request past any window is refused with a 429 and a penalty, and every answer
// carries the X-Rate-Limit headers.
const LIVE = {
  search: [[5, 10, 60], [15, 60, 300], [30, 300, 1800], [600, 21600, 7200]],
  fetch: [[12, 4, 10], [16, 12, 60], [50, 300, 600], [1000, 21600, 3600]],
} as const;
function tradeSite(clock: () => number) {
  const hits: Record<'search' | 'fetch', number[]> = { search: [], fetch: [] };
  const until: Record<'search' | 'fetch', number> = { search: 0, fetch: 0 };
  const log = { requests: 0, refused: 0, early: 0 };
  const answer = (kind: 'search' | 'fetch', body: unknown): Res => {
    const t = clock();
    log.requests++;
    const rules = LIVE[kind];
    const left = Math.max(0, Math.ceil((until[kind] - t) / 1000));
    if (left > 0) log.early++;
    if (left === 0) {
      hits[kind].push(t);
      for (const [max, period, penalty] of rules) {
        if (hits[kind].filter((h) => h > t - period * 1000).length > max) until[kind] = Math.max(until[kind], t + penalty * 1000);
      }
    }
    const restricted = Math.max(0, Math.ceil((until[kind] - t) / 1000));
    const headers = {
      'x-rate-limit-rules': 'Ip',
      'x-rate-limit-ip': rules.map(([m, p, r]) => `${m}:${p}:${r}`).join(','),
      'x-rate-limit-ip-state': rules.map(([, p]) => `${hits[kind].filter((h) => h > t - p * 1000).length}:${p}:${restricted}`).join(','),
    };
    if (restricted > 0) { log.refused++; return res(429, {}, { ...headers, 'retry-after': String(restricted) }); }
    return res(200, body, headers);
  };
  const fetchFn: Fetch = (url) => Promise.resolve(url.includes('/search/')
    ? answer('search', { id: 's', result: ['a', 'b'], total: 2 })
    : answer('fetch', { result: [{ listing: { price: { amount: 1, currency: 'divine' } } }] }));
  return { fetchFn, log, hits, penalise: (kind: 'search' | 'fetch', s: number) => { until[kind] = clock() + s * 1000; } };
}

describe('against a trade site that enforces every window', () => {
  it('never goes past any limit, however fast and long a player opens crafts', async () => {
    let t = 1_000_000;
    const site = tradeSite(() => t);
    const c = T.makeChecker({ now: () => t, sleep: (ms) => { t += ms; return Promise.resolve(true); }, fetchFn: site.fetchFn });
    let done = 0;
    let rate = 0;
    // Eight hours of a player opening a craft every half second, and opening another the moment "slow down" lifts.
    const end = t + 8 * 3600_000;
    while (t < end) {
      const r = await c.check('L', query);
      if (r.ok) done++;
      else if (r.error === 'rate') { rate++; t += Number(r.retryAfter) * 1000; continue; }
      t += 500;
    }
    expect(site.log.refused).toBe(0);
    expect(site.log.early).toBe(0);
    // It still checks: the six-hour search limit (600) is the one that ends up holding it back.
    expect(done).toBeGreaterThan(590);
    expect(rate).toBeGreaterThan(0);
    // Every window, checked against every search and fetch the site counted.
    for (const kind of ['search', 'fetch'] as const) {
      for (const [max, period] of LIVE[kind]) {
        const h = site.hits[kind];
        for (let i = 0; i < h.length; i++) expect(h.filter((x) => x > h[i]! - period * 1000 && x <= h[i]!).length).toBeLessThanOrEqual(max);
      }
    }
  });

  it('asks nothing while a penalty is in force, not one request early', async () => {
    let t = 1_000_000;
    const site = tradeSite(() => t);
    const c = T.makeChecker({ now: () => t, sleep: (ms) => { t += ms; return Promise.resolve(true); }, fetchFn: site.fetchFn });
    // Something else on the player's address used the search up: a 30-minute penalty, which the first answer reports.
    site.penalise('search', 1800);
    expect(await c.check('L', query)).toMatchObject({ ok: false, error: 'rate', retryAfter: 1800 });
    for (let k = 0; k < 1799; k++) {
      t += 1000;
      expect(await c.check('L', query)).toMatchObject({ ok: false, error: 'rate' });
    }
    expect(site.log.requests).toBe(1);
    t += 1000;
    expect(await c.check('L', query)).toMatchObject({ ok: true });
    expect(site.log.early).toBe(1);
  });

  it('remembers a penalty when the browser stops the extension and starts it again', async () => {
    let t = 1_000_000;
    const site = tradeSite(() => t);
    let stored: unknown = null;
    const make = () => T.makeChecker({ now: () => t, sleep: (ms) => { t += ms; return Promise.resolve(true); }, fetchFn: site.fetchFn,
      saved: stored, onState: (s) => { stored = JSON.parse(JSON.stringify(s)); } });
    site.penalise('search', 120);
    expect(await make().check('L', query)).toMatchObject({ ok: false, error: 'rate', retryAfter: 120 });
    // Chrome stopped the idle background 30 s later; a new one starts from what was kept.
    t += 30_000;
    expect(await make().check('L', query)).toMatchObject({ ok: false, error: 'rate', retryAfter: 90 });
    expect(site.log.requests).toBe(1);
    t += 90_000;
    const fresh = make();
    expect(await fresh.check('L', query)).toMatchObject({ ok: true });
    // And the gap between checks too: a restart right after a check still waits its MIN_GAP_MS.
    const before = t;
    expect(await make().check('L', query)).toMatchObject({ ok: true });
    expect(t - before).toBeGreaterThanOrEqual(T.MIN_GAP_MS);
    expect(site.log.refused).toBe(1);
  });
});
