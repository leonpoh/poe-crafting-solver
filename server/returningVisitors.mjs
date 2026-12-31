// Returning visitors (the maintainer's call, 2026-12-18): do players come back? Each browser keeps a random id of its
// own (src/simple/visitId.ts) and says once a day "this id opened the site today". Kept here: that id and the days it
// was seen, nothing else (no address, no User-Agent, no craft). An id not seen for KEEP_DAYS is deleted. The report
// groups browsers by the week they first came and says what share came back the next day, within 7 and within 30
// days; it is read only by the site's owner, through /api/stats with the server's STATS_KEY (solveServer.mjs), and
// the owner's own browsers are left out of it.
//
// Bots are dropped by User-Agent (creatorVisits.mjs `isBot`). A script could still send made-up ids, so one address
// may start at most NEW_PER_ADDRESS new ids a day, checked against a salted hash of the address that lives in memory
// only and is replaced every day (as creatorVisits.mjs does): nothing that could name a player is written down.
// Written to the file a few seconds after a change and when the server stops (its SIGTERM handler), read back on start.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { isBot } from './creatorVisits.mjs';

export const KEEP_DAYS = 90;
export const NEW_PER_ADDRESS = 5;
export const MAX_IDS = 500_000;
const ID = /^[A-Za-z0-9_-]{16,40}$/;
const DAY_MS = 86_400_000;

/** Whole UTC days since 1970-01-01. */
export const dayOf = (date) => Math.floor(date.getTime() / DAY_MS);
/** The UTC date of a day number, `YYYY-MM-DD`. */
export const isoOf = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10);
/** The Monday that starts a day's week (UTC). 1970-01-01, day 0, was a Thursday. */
export const weekOf = (day) => day - ((day + 3) % 7);

/** A ping's body, read strictly: `{ id }` with a well-formed id, or null. */
export function idOf(text) {
  try {
    if (typeof text !== 'string' || text.length > 200) return null;
    const v = JSON.parse(text);
    return v && typeof v.id === 'string' && ID.test(v.id) ? v.id : null;
  } catch { return null; }
}

/** Every rate a week can have: the share of its browsers seen again within `days` days of their first. */
const WINDOWS = [['nextDay', 1], ['week', 7], ['month', 30]];

/**
 * The owner's view: `cohorts` (the last `weeks` weeks, newest first), `days` (the last 14 days) and `headline`.
 * A week's rate is null until every browser in it has had the whole window (its last day + N is before today).
 */
export function reportOf(seen, owners, today, { weeks = 12 } = {}) {
  const thisWeek = weekOf(today);
  const cohorts = new Map();
  for (let w = 0; w < weeks; w++) cohorts.set(thisWeek - 7 * w, { start: thisWeek - 7 * w, browsers: 0, nextDay: 0, week: 0, month: 0 });
  const daily = new Map();
  for (let d = today - 13; d <= today; d++) daily.set(d, { day: d, visitors: 0, returning: 0 });
  for (const [id, days] of Object.entries(seen)) {
    if (owners.has(id) || !Array.isArray(days) || days.length === 0) continue;
    const first = days[0];
    const c = cohorts.get(weekOf(first));
    if (c) {
      c.browsers++;
      for (const [key, n] of WINDOWS) if (days.some((d) => d > first && d <= first + n)) c[key]++;
    }
    for (const d of days) {
      const row = daily.get(d);
      if (row) { row.visitors++; if (d > first) row.returning++; }
    }
  }
  const rows = [...cohorts.values()].map((c) => {
    const out = { start: isoOf(c.start), browsers: c.browsers };
    for (const [key, n] of WINDOWS) out[key] = c.start + 6 + n < today ? (c.browsers ? c[key] / c.browsers : null) : null;
    return out;
  });
  // The headline rates pool the four newest weeks whose window has ended, so one small week can't swing them.
  const pooled = (key, n) => {
    const done = [...cohorts.values()].filter((c) => c.start + 6 + n < today && c.browsers > 0).slice(0, 4);
    const browsers = done.reduce((s, c) => s + c.browsers, 0);
    return browsers ? { share: done.reduce((s, c) => s + c[key], 0) / browsers, browsers, from: isoOf(done.at(-1).start), to: isoOf(done[0].start) } : null;
  };
  const visitorsWeek = new Set();
  let returningWeek = 0;
  for (const [id, days] of Object.entries(seen)) {
    if (owners.has(id) || !Array.isArray(days)) continue;
    const recent = days.filter((d) => d > today - 7);
    if (recent.length === 0) continue;
    visitorsWeek.add(id);
    if (days[0] < recent.at(-1)) returningWeek++;
  }
  return {
    today: isoOf(today),
    headline: {
      month: pooled('month', 30), week: pooled('week', 7),
      visitorsLast7Days: visitorsWeek.size, returningLast7Days: returningWeek,
    },
    cohorts: rows,
    days: [...daily.values()].map((r) => ({ day: isoOf(r.day), visitors: r.visitors, returning: r.returning })),
    browsersKept: Object.keys(seen).length - [...owners].filter((o) => o in seen).length,
  };
}

export function returningVisitors({ file, now = () => new Date(), delayMs = 5000 }) {
  let seen = {};
  let owners = new Set();
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (saved && typeof saved.seen === 'object') seen = saved.seen;
      if (Array.isArray(saved?.owners)) owners = new Set(saved.owners.filter((o) => typeof o === 'string' && ID.test(o)));
    } catch { /* no file yet */ }
  }
  let timer = null;
  let day = -1;
  let salt = Buffer.alloc(0);
  let started = new Map();
  const save = () => {
    timer = null;
    if (!file) return;
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify({ v: 1, seen, owners: [...owners] }));
      renameSync(`${file}.tmp`, file);
    } catch (e) { console.log(`returning visitors not saved: ${e?.message ?? e}`); }
  };
  const later = () => { timer ??= setTimeout(save, delayMs); };
  /** Today's turn: a new salt, and every id not seen for KEEP_DAYS deleted. */
  const turn = (today) => {
    if (today === day) return;
    day = today;
    salt = randomBytes(32);
    started = new Map();
    for (const [id, days] of Object.entries(seen)) {
      if (!Array.isArray(days) || days.length === 0 || days.at(-1) <= today - KEEP_DAYS) { delete seen[id]; owners.delete(id); }
    }
    later();
  };
  return {
    /** Note a ping's body, sent from `address` with `userAgent`; whether it was counted. */
    add(text, { address = '', userAgent = '' } = {}) {
      if (isBot(userAgent)) return false;
      const id = idOf(text);
      if (!id) return false;
      const today = dayOf(now());
      turn(today);
      const days = seen[id];
      if (days) {
        if (days.at(-1) === today) return true;
        days.push(today);
        later();
        return true;
      }
      if (Object.keys(seen).length >= MAX_IDS) return false;
      const h = createHash('sha256').update(salt).update(address).digest('base64url').slice(0, 22);
      const n = started.get(h) ?? 0;
      if (n >= NEW_PER_ADDRESS) return false;
      started.set(h, n + 1);
      seen[id] = [today];
      later();
      return true;
    },
    /** Leave this browser out of the report from now on: it is the owner's. */
    owner(id) {
      if (typeof id !== 'string' || !ID.test(id) || owners.has(id)) return;
      owners.add(id);
      later();
    },
    report(opts) { const today = dayOf(now()); turn(today); return reportOf(seen, owners, today, opts); },
    get seen() { return seen; },
    /** The owner's own browsers, left out of every report (visitSteps.mjs's too). */
    get owners() { return owners; },
    flush() { if (timer) { clearTimeout(timer); save(); } },
  };
}
