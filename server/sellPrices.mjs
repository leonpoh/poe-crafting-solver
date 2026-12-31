// The shared price list: what finished crafts sell for, from players' price checks (the maintainer's call, 2026-12-01).
//
// A player opens a craft's trade search from the plan's "Sell it?" card (src/simple/PriceCheck.tsx) and types the
// cheapest price (since 2026-12-18; before, a price check extension read it); the page sends it here
// (POST /api/profit/price). Every other player who opens the same craft then sees that price and when it was typed, and
// can type a newer one.
//
// A craft that can land better than asked is priced as one of its results (since 2026-12-27): the tiers that price was read at
// are kept beside it. A check typed 2026-12-22 to 27 holds three prices instead, its price their average, until a newer one.
//
// What is kept, per craft (the base, each wanted mod at its tier, the league): one check per player, each its price
// in exalted orbs, its time, and a hash of the player that changes every day (the address Caddy saw, with a salt
// that is never written down). Not the browser's name: the User-Agent is whatever the browser sends, so with it in
// the hash one machine could post as many "players" as names it made up. Each day's salt is held in memory while that
// day's checks are kept, so a player's check on a later day replaces their earlier one and one player counts once.
// No account, no name, no address, no listing.
// Checks older than KEEP_DAYS stop counting (players, the outlier rule), but a craft's newest check is kept whatever its
// age, so the library and the card always show the last searched price with how long ago (the maintainer's call,
// 2026-12-04). The whole list is dropped when the game data changes (a new patch).
//
// A price far from the rest (more than OUTLIER times above or below the middle of the craft's checks) is kept but not
// shown while three or more players have checked: a single troll can't set it, and a real move shows once a
// second player sees it too.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { cleanSpec, specText, KEEP_DAYS } from '../src/lib/sellPrice.ts';

const DAY = 24 * 3600 * 1000;
const OUTLIER = 3;
/** Two players' checks within this share of each other confirm a price. */
export const CONFIRM = 0.25;
const MAX_CRAFTS = 50_000;
const MAX_PRICE = 1e12;

/** Read a body `{ spec }` or `{ spec, price }`: null when it isn't one. */
export function readCheck(text, { withPrice = false } = {}) {
  try {
    if (typeof text !== 'string' || text.length > 8192) return null;
    const o = JSON.parse(text);
    const spec = cleanSpec(o?.spec);
    if (!spec) return null;
    if (!withPrice) return { spec };
    if (typeof o.price !== 'number' || !Number.isFinite(o.price) || !(o.price > 0) || o.price > MAX_PRICE) return null;
    return { spec, price: o.price };
  } catch { return null; }
}

/** The most crafts one look-up of many may ask about (the library asks for every grade it lists at once). */
export const MAX_MANY = 1000;

/** Read a body `{ specs: [...] }`: each spec read as `cleanSpec` reads it, a bad one null in its place. Null when the
 *  body isn't one. */
export function readMany(text) {
  try {
    if (typeof text !== 'string' || text.length > 1024 * 1024) return null;
    const o = JSON.parse(text);
    if (!Array.isArray(o?.specs) || o.specs.length > MAX_MANY) return null;
    return o.specs.map((s) => cleanSpec(s));
  } catch { return null; }
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};

/** What a check's price is for: the tiers it was read at, or the three prices it is the average of. */
const forOf = (c) => ({ ...(c.three ? { three: c.three } : {}), ...(c.tiers ? { tiers: c.tiers } : {}) });

/** Which of the craft's results a check priced: the same tiers in any order, the lowest asked for, or an average of three. */
const resultOf = (c) => (c.three ? 'three' : c.tiers ? c.tiers.map(([id, tier]) => `${id}:${tier}`).sort().join('|') : '');

/** What to show for one craft's checks (newest first wins), or null. With none in the last KEEP_DAYS, the newest of
 *  any age, as one player's. */
export function summaryOf(checks, now) {
  const live = checks.filter((c) => now - c.at <= KEEP_DAYS * DAY);
  if (live.length === 0) {
    if (checks.length === 0) return null;
    const last = checks.reduce((a, b) => (b.at > a.at ? b : a));
    return { price: last.price, ...forOf(last), at: last.at, players: 1 };
  }
  const byTime = [...live].sort((a, b) => b.at - a.at);
  let shown = byTime[0];
  if (live.length >= 3) {
    const mid = median(live.map((c) => c.price));
    shown = byTime.find((c) => c.price <= mid * OUTLIER && c.price >= mid / OUTLIER) ?? byTime[0];
  }
  // Confirmed (Profit crafts, 2026-12-07): another player's check within CONFIRM of the price shown, so one player
  // alone can't set a craft's profit. Only a check of the same result agrees or counts as a player: one at other tiers is
  // another item's price, however near (2026-12-27).
  const same = live.filter((c) => resultOf(c) === resultOf(shown));
  const confirmed = same.some((c) => c !== shown && c.who !== shown.who && Math.abs(c.price - shown.price) <= CONFIRM * shown.price);
  return { price: shown.price, ...forOf(shown), at: shown.at, players: same.length, ...(confirmed ? { confirmed: true } : {}) };
}

export function sellPriceList({ file, dataHash, now = () => Date.now(), delayMs = 5000 }) {
  /** key → { spec, checks: [{ who, price, three?, tiers?, at }] } */
  let crafts = new Map();
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      // Made from other game data (an earlier patch): every price is for items that may no longer exist as they were.
      if (saved?.data === dataHash && saved.crafts && typeof saved.crafts === 'object') crafts = new Map(Object.entries(saved.crafts));
    } catch { crafts = new Map(); }
  }
  /** day (YYYY-MM-DD) → that day's salt, for the days a check is kept: never written down, gone on a restart. */
  const salts = new Map();
  let timer = null;
  const save = () => {
    timer = null;
    if (!file) return;
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify({ data: dataHash, crafts: Object.fromEntries(crafts) }));
      renameSync(`${file}.tmp`, file);
    } catch (e) { console.log(`price list not saved: ${e?.message ?? e}`); }
  };
  const keyOf = (spec) => createHash('sha256').update(specText(spec)).digest('base64url').slice(0, 22);
  const hashWith = (bytes, address) => createHash('sha256').update(`${bytes}|${address}`).digest('base64url').slice(0, 16);
  /** The player as today's salt hashes them, and as each earlier kept day's did: their checks from those days are
   *  theirs too, so a check on a later day replaces them and one player counts once over KEEP_DAYS. */
  const whoOf = (address) => {
    const t = now();
    const day = new Date(t).toISOString().slice(0, 10);
    if (!salts.has(day)) salts.set(day, randomBytes(16).toString('hex'));
    const oldest = new Date(t - (KEEP_DAYS + 1) * DAY).toISOString().slice(0, 10);
    for (const d of salts.keys()) if (d < oldest) salts.delete(d);
    return { who: hashWith(salts.get(day), address), was: new Set([...salts.values()].map((b) => hashWith(b, address))) };
  };
  /** Drop checks past KEEP_DAYS, but never the craft's newest: the last searched price stays, with its time. */
  const prune = (entry, t) => {
    if (entry.checks.length === 0) return;
    const newest = entry.checks.reduce((a, b) => (b.at > a.at ? b : a));
    entry.checks = entry.checks.filter((c) => c === newest || t - c.at <= KEEP_DAYS * DAY);
  };
  return {
    /** The craft's summary, or null. */
    look(spec) {
      const entry = crafts.get(keyOf(spec));
      return entry ? summaryOf(entry.checks, now()) : null;
    },
    /** A player's check: replaces their own earlier one for the craft. The craft's summary after it. */
    report(spec, price, { address = '', three = null, tiers = null } = {}) {
      const t = now();
      const key = keyOf(spec);
      let entry = crafts.get(key);
      if (!entry) {
        if (crafts.size >= MAX_CRAFTS) {
          // Full: the craft checked longest ago makes room.
          let oldest = null; let oldestAt = Infinity;
          for (const [k, e] of crafts) {
            const last = Math.max(0, ...e.checks.map((c) => c.at));
            if (last < oldestAt) { oldestAt = last; oldest = k; }
          }
          if (oldest !== null) crafts.delete(oldest);
        }
        entry = { spec: JSON.parse(specText(spec)), checks: [] };
        crafts.set(key, entry);
      }
      const { who, was } = whoOf(address);
      prune(entry, t);
      entry.checks = [...entry.checks.filter((c) => !was.has(c.who)), { who, price, ...(three ? { three } : {}), ...(tiers ? { tiers } : {}), at: t }];
      timer ??= setTimeout(save, delayMs);
      return summaryOf(entry.checks, t);
    },
    /** Drop every craft with no check left. */
    sweep() {
      const t = now();
      for (const [k, e] of crafts) { prune(e, t); if (e.checks.length === 0) crafts.delete(k); }
    },
    get size() { return crafts.size; },
    flush() { if (timer) { clearTimeout(timer); save(); } },
  };
}
