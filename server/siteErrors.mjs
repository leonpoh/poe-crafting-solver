// The errors visitors' browsers hit, for the owner's page (the maintainer's call, 2026-12-24: our own list, no outside
// service). The page sends an error's message and what the visitor was doing (src/lib/siteErrors.ts); the browser's name
// and whether it is a phone come from the request. The same message is one row: how many times it came on which
// day, for KEEP_DAYS. Not the address, the full browser line, the browser's random id, nor the craft. Read only by the site's
// owner, through /api/stats (solveServer.mjs). Bots are left out, and one address adds at most PER_ADDRESS a day.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { isBot } from './creatorVisits.mjs';
import { dayOf } from './returningVisitors.mjs';
import { isPrivate } from './failedText.mjs';

export const KEEP_DAYS = 45;
export const PER_ADDRESS = 30;
export const MAX_ERRORS = 2000;
export const MAX_LENGTH = 200;
export const SHOWN = 40;
/** Scripts an iPhone or iPad browser (Firefox, Brave) or a dark mode add-on (Dark Reader) runs inside every page: they carry the page's own address,
 *  so the page can't tell them from its own. They break without touching the page. Left out here, not in the page, so that
 *  rows already saved go too. */
const BROWSERS_OWN = /__firefox__|\bDarkReader\b/;
/** What the visitor was doing (src/visitors/FailedView.tsx names them). */
export const DOING = ['solve', 'plan', 'form', 'library', 'simulator', 'other'];

/** A browser line as a name: "Chrome, computer". */
export function whereOf(ua) {
  const name = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other browser';
  return `${name}, ${/Mobi|Android|iPhone|iPad/.test(ua) ? 'phone' : 'computer'}`;
}

/** A body read strictly, `{ m: message, w: doing }`, or null. */
export function errorOf(body) {
  try {
    if (typeof body !== 'string' || body.length > 1000) return null;
    const o = JSON.parse(body);
    if (typeof o?.m !== 'string' || !DOING.includes(o.w)) return null;
    // eslint-disable-next-line no-control-regex -- control characters are what is taken out
    const m = o.m.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);
    return m.length < 2 || isPrivate(m) || BROWSERS_OWN.test(m) ? null : { m, w: o.w };
  } catch { return null; }
}

const most = (counts) => Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';

export function siteErrors({ file, now = () => new Date(), delayMs = 30_000 } = {}) {
  /** message → { days: { day: times }, last: ms, doing: { …: times }, where: { …: times } }. A Map: messages are typed by strangers. */
  let errors = new Map();
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (Array.isArray(saved?.errors)) errors = new Map(saved.errors.filter(([m]) => !BROWSERS_OWN.test(m)));
    } catch { /* no file yet */ }
  }
  let timer = null;
  let day = -1;
  let salt = Buffer.alloc(0);
  let sent = new Map();
  const save = () => {
    timer = null;
    if (!file) return;
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify({ v: 1, errors: [...errors] }));
      renameSync(`${file}.tmp`, file);
    } catch (e) { console.log(`site errors not saved: ${e?.message ?? e}`); }
  };
  const later = () => { timer ??= setTimeout(save, delayMs); };
  const turn = (today) => {
    if (today === day) return;
    day = today;
    salt = randomBytes(32);
    sent = new Map();
    for (const [m, e] of errors) {
      for (const d of Object.keys(e.days)) if (!(Number(d) > today - KEEP_DAYS)) delete e.days[d];
      if (Object.keys(e.days).length === 0) errors.delete(m);
    }
    later();
  };
  return {
    /** Note the error of a body; whether it was kept. */
    add(body, { address = '', userAgent = '' } = {}) {
      if (isBot(userAgent)) return false;
      const got = errorOf(body);
      if (!got) return false;
      const at = now();
      const today = dayOf(at);
      turn(today);
      const h = createHash('sha256').update(salt).update(address).digest('base64url').slice(0, 22);
      const n = sent.get(h) ?? 0;
      if (n >= PER_ADDRESS || (!errors.has(got.m) && errors.size >= MAX_ERRORS)) return false;
      sent.set(h, n + 1);
      const e = errors.get(got.m) ?? { days: {}, last: 0, doing: {}, where: {} };
      const where = whereOf(userAgent);
      e.days[today] = (e.days[today] ?? 0) + 1;
      e.last = at.getTime();
      e.doing[got.w] = (e.doing[got.w] ?? 0) + 1;
      e.where[where] = (e.where[where] ?? 0) + 1;
      errors.set(got.m, e);
      later();
      return true;
    },
    /** The last 7 days' errors, the most frequent first: where and while doing what each came most. `first` is a UTC day, `last` a time. */
    report() {
      const today = dayOf(now());
      turn(today);
      return [...errors].map(([message, e]) => ({
        message, doing: most(e.doing), where: most(e.where),
        first: new Date(Math.min(...Object.keys(e.days).map(Number)) * 86_400_000).toISOString().slice(0, 10), last: e.last,
        times: Object.entries(e.days).reduce((a, [d, n]) => a + (Number(d) > today - 7 ? n : 0), 0),
      })).filter((r) => r.times > 0).sort((a, b) => b.times - a.times || b.last - a.last).slice(0, SHOWN);
    },
    flush() { if (timer) { clearTimeout(timer); save(); } },
  };
}
