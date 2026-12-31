// How far each visit gets (the maintainer's call, 2026-12-23): where players leave before they craft, and what those who
// come back had done on their first day. The page (src/simple/visitSteps.ts) sends a visit's furthest step, its time
// there, its searches (seconds and how each ended), what went wrong, where it came from (one of a few names) and phone
// or computer, under the browser's random id (visitId.ts). Kept here: exactly that and the day, for KEEP_DAYS. Never the
// craft, an address or a User-Agent. Read only by the site's owner, through /api/stats (solveServer.mjs), with the
// owner's browsers left out.
//
// Bots and made-up visits are held off as in returningVisitors.mjs: `isBot`, and at most NEW_PER_ADDRESS new visits a day
// from one address, by a salted hash that lives in memory only and changes daily.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { isBot } from './creatorVisits.mjs';
import { dayOf } from './returningVisitors.mjs';

/** Long enough for five weeks of first days and the 7 days after each. */
export const KEEP_DAYS = 45;
export const NEW_PER_ADDRESS = 60;
export const MAX_VISITS = 200_000;
export const STEPS = 6;
const PLAN = 4;
const ID = /^[A-Za-z0-9_-]{16,40}$/;
const LANDINGS = ['planner', 'link', 'other'];
const ENDS = ['open', 'plan', 'stopped', 'failed'];
export const PROBLEMS = ['nomod', 'unread', 'refused', 'stop', 'failed'];
export const SOURCES = ['google', 'direct', 'reddit', 'youtube', 'discord', 'own', 'other'];
const DEVICES = ['computer', 'phone'];
/** A search's length in seconds, by the row it counts in. */
export const WAITS = [10, 60, 300, Infinity];

const whole = (x, max) => Number.isInteger(x) && x >= 0 && x <= max;

/** A beacon's body, read strictly, or null. */
export function stepsOf(text) {
  try {
    if (typeof text !== 'string' || text.length > 1000) return null;
    const o = JSON.parse(text);
    if (!o || typeof o.id !== 'string' || !ID.test(o.id) || typeof o.v !== 'string' || !ID.test(o.v)) return null;
    if (!whole(o.q, 1e6) || !whole(o.s, STEPS - 1) || !whole(o.t, 1e7)) return null;
    if (!LANDINGS.includes(o.k) || !SOURCES.includes(o.r) || !DEVICES.includes(o.d)) return null;
    if (!Array.isArray(o.w) || o.w.length > 10 || !o.w.every((x) => Array.isArray(x) && x.length === 2 && whole(x[0], 1e7) && ENDS.includes(x[1]))) return null;
    if (!Array.isArray(o.p) || !o.p.every((x) => PROBLEMS.includes(x))) return null;
    return { v: o.v, visit: { id: o.id, q: o.q, k: o.k, s: o.s, t: o.t, w: o.w.map(([n, e]) => [n, e]), p: [...new Set(o.p)], r: o.r, d: o.d } };
  } catch { return null; }
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** The numbers compared week on week: visits from the planner that reached each step, and every search's end. */
function totals(visits) {
  const mine = visits.filter((x) => x.k === 'planner');
  const searches = visits.flatMap((x) => x.w);
  return {
    reached: Array.from({ length: STEPS }, (_, s) => mine.filter((x) => x.s >= s).length),
    searches: searches.length, leftWaiting: searches.filter(([, end]) => end === 'open').length,
  };
}

/**
 * The owner's view of `visits`: the last 7 days (today included) and the 7 before, plus what each new browser did on its
 * first day against whether it came back within 7 (`seen`: returningVisitors.mjs's days per id). A first day counts only
 * once its 7 days are over, and only if its visit was noted: browsers first seen before these numbers began are left out.
 */
export function stepsReport(visits, seen, owners, today) {
  const all = Object.values(visits).filter((x) => !owners.has(x.id));
  const now = all.filter((x) => x.day > today - 7);
  const mine = now.filter((x) => x.k === 'planner');
  const searches = now.flatMap((x) => x.w);
  const group = (keys, of) => keys.map((key) => {
    const got = mine.filter((x) => of(x) === key);
    return { key, visits: got.length, plans: got.filter((x) => x.s >= PLAN).length };
  });
  const furthest = new Map();
  for (const x of all) if (seen[x.id]?.[0] === x.day) furthest.set(x.id, Math.max(furthest.get(x.id) ?? 0, x.s));
  const back = Array.from({ length: 4 }, () => ({ browsers: 0, back: 0 }));
  for (const [id, s] of furthest) {
    const first = seen[id][0];
    if (first + 7 >= today) continue;
    // Only looked; filled in the form, no plan; saw a plan; followed the steps.
    const row = back[s === 0 ? 0 : s < PLAN ? 1 : s === PLAN ? 2 : 3];
    row.browsers++;
    if (seen[id].some((d) => d > first && d <= first + 7)) row.back++;
  }
  return {
    ...totals(now),
    before: totals(all.filter((x) => x.day <= today - 7 && x.day > today - 14)),
    // How long those who went no further had been at each step, the middle one of them.
    leftAfter: Array.from({ length: STEPS - 1 }, (_, s) => median(mine.filter((x) => x.s === s).map((x) => x.t))),
    waits: WAITS.map((to, i) => {
      const got = searches.filter(([n]) => n < to && n >= (WAITS[i - 1] ?? 0));
      return { searches: got.length, left: got.filter(([, end]) => end === 'open').length };
    }),
    problems: PROBLEMS.map((key) => {
      const got = now.filter((x) => x.p.includes(key));
      return { key, visits: got.length, left: got.filter((x) => x.s < PLAN).length };
    }),
    back,
    sources: group(SOURCES, (x) => x.r).filter((x) => x.visits > 0).sort((a, b) => b.visits - a.visits),
    devices: group(DEVICES, (x) => x.d),
  };
}

export function visitSteps({ file, now = () => new Date(), delayMs = 30_000 }) {
  let visits = {};
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (saved && typeof saved.visits === 'object' && saved.visits) visits = saved.visits;
    } catch { /* no file yet */ }
  }
  let count = Object.keys(visits).length;
  let timer = null;
  let day = -1;
  let salt = Buffer.alloc(0);
  let started = new Map();
  const save = () => {
    timer = null;
    if (!file) return;
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify({ v: 1, visits }));
      renameSync(`${file}.tmp`, file);
    } catch (e) { console.log(`visit steps not saved: ${e?.message ?? e}`); }
  };
  const later = () => { timer ??= setTimeout(save, delayMs); };
  const turn = (today) => {
    if (today === day) return;
    day = today;
    salt = randomBytes(32);
    started = new Map();
    for (const [v, x] of Object.entries(visits)) if (!(x?.day > today - KEEP_DAYS)) { delete visits[v]; count--; }
    later();
  };
  return {
    /** Note a visit's steps, sent from `address` with `userAgent`; whether they were kept. */
    add(text, { address = '', userAgent = '' } = {}) {
      if (isBot(userAgent)) return false;
      const got = stepsOf(text);
      if (!got) return false;
      const today = dayOf(now());
      turn(today);
      const { v, visit } = got;
      const had = Object.hasOwn(visits, v) ? visits[v] : null;
      if (had) {
        // Sent again as the visit goes on: the newest stands. One that arrives late, or for another browser, changes nothing.
        if (had.id !== visit.id || visit.q <= had.q) return false;
        visits[v] = { ...visit, k: had.k, r: had.r, d: had.d, day: had.day };
        later();
        return true;
      }
      if (count >= MAX_VISITS) return false;
      const h = createHash('sha256').update(salt).update(address).digest('base64url').slice(0, 22);
      const n = started.get(h) ?? 0;
      if (n >= NEW_PER_ADDRESS) return false;
      started.set(h, n + 1);
      visits[v] = { ...visit, day: today };
      count++;
      later();
      return true;
    },
    report(seen, owners) { const today = dayOf(now()); turn(today); return stepsReport(visits, seen, owners, today); },
    get visits() { return visits; },
    flush() { if (timer) { clearTimeout(timer); save(); } },
  };
}
