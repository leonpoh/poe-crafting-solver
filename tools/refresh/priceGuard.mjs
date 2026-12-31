// What a price refresh starts from, and which of today's quotes it does not take yet.
//
// Kept apart from prices.mjs, which fetches on import, so it can be tested. The rules for a thin quote and for a jump are
// POE2_HTC's (its tools/refresh/priceDepth.mjs), fitted to a site that rebuilds every twelve hours.

/** Where deploy/update.sh leaves the sheet the live site is running on, before it builds the next one. */
export const LAST_SHEET = 'deploy/last-prices.json';

/** A live sheet older than this many days says nothing about today: the site has not been rebuilt for that long. */
const LAST_SHEET_DAYS = 14;

/**
 * The sheet this refresh falls back to where the feed states no price: the live site's last one, else the repo's. Never one
 * from another league. Its prices are another economy's (on 2026-12-31 the repo's sheet was seven weeks and a league old,
 * and every line the feed did not list kept its price), so then nothing is carried over: a line not listed is unavailable.
 *
 * `last` says whether it is the live site's own sheet, the only one recent enough to measure a jump against.
 */
export function startFrom(repo, live, league, now = Date.now()) {
  const recent = live && typeof live.prices === 'object' && live.league === league
    && now - Date.parse(live.updated) < LAST_SHEET_DAYS * 86_400_000;
  if (recent) return { sheet: live, last: true };
  if (repo.league === league) return { sheet: repo, last: false };
  return { sheet: { ...repo, prices: {}, bones: {}, omens: {}, omenQuotes: undefined, pendingJumps: undefined }, last: false };
}

/**
 * Today's quotes, except that a key in `thin` keeps its previous price: a line hardly anyone trades that moved a lot is one
 * person's listing. With no previous price the thin quote is taken, for a missing one would switch the currency off.
 */
export function keepPreviousIfThin(fresh, before, thin) {
  const kept = [];
  const prices = { ...fresh };
  for (const key of Object.keys(fresh)) {
    if (!thin.has(key) || !(before?.[key] > 0)) continue;
    prices[key] = before[key];
    kept.push(key);
  }
  return { prices, kept };
}

/** A price that moves by more than this factor between two refreshes waits for the next one to say the same. */
export const JUMP_FACTOR = 10;

/**
 * Hold a price that jumped over ×10 (or under ÷10) since the last sheet, until a second refresh confirms it. One bad quote
 * would stay on the site until the next refresh; a real move of that size is rare, and only reaches the site one refresh late.
 *
 * `sections` and `before` are the sheet's price maps by name (`prices`, `bones`, `omens`); `pending` is the last sheet's
 * `pendingJumps`, where a held price waits as `section.key`. Confirmed means the new quote is still over the factor, the
 * same way: how far is not compared, since a real jump keeps moving. A key with no previous price has nothing to jump from.
 */
export function holdJumps(sections, before, pending = {}, factor = JUMP_FACTOR) {
  const out = {};
  const waiting = {};
  const confirmed = [];
  for (const [name, now] of Object.entries(sections)) {
    out[name] = { ...now };
    for (const [key, value] of Object.entries(now)) {
      const was = before[name]?.[key];
      if (!(was > 0) || !(value > 0)) continue;
      const jumped = (x) => (x / was > factor ? 1 : x / was < 1 / factor ? -1 : 0);
      if (jumped(value) === 0) continue;
      const id = `${name}.${key}`;
      if (pending[id] !== undefined && jumped(pending[id]) === jumped(value)) { confirmed.push(id); continue; }
      out[name][key] = was;
      waiting[id] = value;
    }
  }
  return { sections: out, pending: waiting, confirmed };
}
