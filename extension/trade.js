// The price check extension's one job: run ONE trade search for the page that asked, from the player's own browser,
// and hand back the cheapest listings' prices. Kept free of the browser's extension APIs so the tests can run it
// (src/lib/priceExtension.test.ts); background.js wires it up.
//
// Two requests per check, as the trade site's own page makes them: the search (its id and the ids of the cheapest
// listings) and the first LISTINGS of those. The trade site says in every answer how close the caller is to its
// limits (X-Rate-Limit-<rule> and -State headers); past one, and after a 429 for its Retry-After, this waits rather
// than asks. One check at a time, and at least MIN_GAP_MS between checks.
/* global self, setTimeout, clearTimeout */
(function (root) {
  const HOST = 'https://www.pathofexile.com';
  const LISTINGS = 10;
  const MIN_GAP_MS = 4000;
  const MAX_QUERY = 20000;
  /** The longest the extension waits by itself (its own gap, or a limit one hit from full) before searching anyway. */
  const MAX_SELF_WAIT_MS = 20000;

  /** Seconds to wait before asking again, from the trade site's rate limit headers (0: go ahead). */
  function waitFromHeaders(get) {
    const rules = String(get('x-rate-limit-rules') || '').split(',').map((r) => r.trim()).filter(Boolean);
    let wait = 0;
    for (const rule of rules) {
      const limits = String(get(`x-rate-limit-${rule.toLowerCase()}`) || '').split(',');
      const states = String(get(`x-rate-limit-${rule.toLowerCase()}-state`) || '').split(',');
      limits.forEach((l, i) => {
        const [max, period] = l.split(':').map(Number);
        const [hits, , restricted] = String(states[i] || '').split(':').map(Number);
        if (restricted > 0) wait = Math.max(wait, restricted);
        // One hit short of a limit: wait its period out, so the next check never trips the penalty.
        else if (max > 0 && hits >= max - 1 && period > 0) wait = Math.max(wait, period);
      });
    }
    return wait;
  }

  /** Seconds of a penalty the trade site says is in force (a rule's restricted time), 0 when none. */
  function restrictedFromHeaders(get) {
    const rules = String(get('x-rate-limit-rules') || '').split(',').map((r) => r.trim()).filter(Boolean);
    let wait = 0;
    for (const rule of rules) {
      for (const s of String(get(`x-rate-limit-${rule.toLowerCase()}-state`) || '').split(',')) {
        const restricted = Number(String(s).split(':')[2]);
        if (restricted > 0) wait = Math.max(wait, restricted);
      }
    }
    return wait;
  }

  /** The prices of a fetch answer's listings, cheapest first as the search sorted them. */
  function listingsOf(json) {
    const out = [];
    for (const r of (json && Array.isArray(json.result) ? json.result : [])) {
      const p = r && r.listing && r.listing.price;
      if (p && typeof p.amount === 'number' && typeof p.currency === 'string') out.push({ amount: p.amount, currency: p.currency });
    }
    return out;
  }

  /** A search the page sent, read strictly: a trade query object of a sane size, cheapest first. */
  function readQuery(league, query) {
    if (typeof league !== 'string' || league.length === 0 || league.length > 60) return null;
    if (!query || typeof query !== 'object' || !query.query || typeof query.query !== 'object') return null;
    const text = JSON.stringify({ query: query.query, sort: { price: 'asc' } });
    return text.length > MAX_QUERY ? null : text;
  }

  /**
   * A checker: `check(league, query, signal)` resolves to `{ ok: true, listings, total, searchId }` or
   * `{ ok: false, error, retryAfter? }` with error 'rate' | 'blocked' | 'failed' | 'busy' | 'cancelled'.
   *
   * 'rate' means the trade site itself asked to slow down: a 429, or a penalty its headers say is in force. The
   * extension's own caution (MIN_GAP_MS between checks, and a limit one hit from full) it waits out by itself, up to
   * MAX_SELF_WAIT_MS, and then searches: before 2026-12-04 it answered 'rate' at once, and the page told a player who
   * opened two crafts within 4 s that trade had asked to slow down when it hadn't (found against the live site).
   */
  function makeChecker({ fetchFn, now = () => Date.now(), sleep = sleepFor, saved = null, onState = null }) {
    // What it knows about the trade site's limits outlives the background: Chrome stops an idle extension's service
    // worker after about 30 s, and a fresh one that forgot a 60 s penalty would ask again too early. background.js
    // keeps these in the extension's storage (`onState`) and hands them back (`saved`).
    const num = (x, d) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
    let restrictedUntil = num(saved && saved.restrictedUntil, 0);
    let cautionUntil = num(saved && saved.cautionUntil, 0);
    let lastAt = num(saved && saved.lastAt, -Infinity);
    let running = false;
    const keep = () => { if (onState) onState({ restrictedUntil, cautionUntil, lastAt: Number.isFinite(lastAt) ? lastAt : 0 }); };
    const note = (res) => {
      const get = (h) => res.headers.get(h);
      const r = restrictedFromHeaders(get);
      if (r > 0) restrictedUntil = Math.max(restrictedUntil, now() + r * 1000);
      const w = waitFromHeaders(get);
      if (w > 0) cautionUntil = Math.max(cautionUntil, now() + w * 1000);
      keep();
    };
    const problem = (res) => {
      if (res.status === 429) {
        const after = Number(res.headers.get('retry-after')) || 60;
        restrictedUntil = Math.max(restrictedUntil, now() + after * 1000);
        keep();
        return { ok: false, error: 'rate', retryAfter: after };
      }
      // A human check or a sign-in page comes back as HTML, not the API's JSON.
      const type = String(res.headers.get('content-type') || '');
      if (res.status === 401 || res.status === 403 || !type.includes('json')) return { ok: false, error: 'blocked' };
      return { ok: false, error: 'failed' };
    };
    async function check(league, query, signal) {
      const body = readQuery(league, query);
      if (!body) return { ok: false, error: 'failed' };
      if (running) return { ok: false, error: 'busy' };
      let t = now();
      if (t < restrictedUntil) return { ok: false, error: 'rate', retryAfter: Math.ceil((restrictedUntil - t) / 1000) };
      const gate = Math.max(cautionUntil, lastAt + MIN_GAP_MS);
      if (t < gate && gate - t > MAX_SELF_WAIT_MS) return { ok: false, error: 'rate', retryAfter: Math.ceil((gate - t) / 1000) };
      running = true;
      try {
        if (t < gate) {
          if (!(await sleep(gate - t, signal))) return { ok: false, error: 'cancelled' };
          t = now();
        }
        lastAt = t;
        keep();
        const base = `${HOST}/api/trade2`;
        const lg = encodeURIComponent(league);
        const res = await fetchFn(`${base}/search/poe2/${lg}`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body, credentials: 'include', signal,
        });
        note(res);
        if (!res.ok || !String(res.headers.get('content-type') || '').includes('json')) return problem(res);
        const found = await res.json();
        const ids = Array.isArray(found.result) ? found.result.filter((x) => typeof x === 'string').slice(0, LISTINGS) : [];
        const searchId = typeof found.id === 'string' ? found.id : undefined;
        const total = typeof found.total === 'number' ? found.total : ids.length;
        if (ids.length === 0) return { ok: true, listings: [], total: 0, searchId };
        const res2 = await fetchFn(`${base}/fetch/${ids.map(encodeURIComponent).join(',')}?query=${encodeURIComponent(searchId || '')}`, {
          credentials: 'include', signal,
        });
        note(res2);
        if (!res2.ok || !String(res2.headers.get('content-type') || '').includes('json')) return problem(res2);
        return { ok: true, listings: listingsOf(await res2.json()), total, searchId };
      } catch (e) {
        return { ok: false, error: e && e.name === 'AbortError' ? 'cancelled' : 'failed' };
      } finally {
        running = false;
      }
    }
    return { check };
  }

  /** Resolves true after `ms`, or false at once when `signal` aborts. */
  function sleepFor(ms, signal) {
    return new Promise((done) => {
      if (signal && signal.aborted) { done(false); return; }
      const id = setTimeout(() => done(true), ms);
      if (signal) signal.addEventListener('abort', () => { clearTimeout(id); done(false); }, { once: true });
    });
  }

  root.PoecsTrade = { waitFromHeaders, restrictedFromHeaders, listingsOf, readQuery, makeChecker, LISTINGS, MIN_GAP_MS, MAX_SELF_WAIT_MS };
})(typeof globalThis !== 'undefined' ? globalThis : self);
