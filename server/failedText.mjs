// The words the planner could not read (the maintainer's call, 2026-12-24): a modifier search that found nothing, and a
// pasted line no modifier matched. The page sends only those
// (src/simple/failedText.ts), never what it read. Kept here: each text once, how many times it came on which day, for
// KEEP_DAYS. Not the browser's random id, not the address, not which item. Read only by the site's owner, through
// /api/stats (solveServer.mjs).
//
// Text with a link, an email address or a long number in it is dropped, here as on the page: it is no modifier. Bots are left
// out, and one address adds at most PER_ADDRESS texts a day, by a salted hash that lives in memory only and changes daily.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { isBot } from './creatorVisits.mjs';
import { dayOf } from './returningVisitors.mjs';

/** The day of the last change to what the page can read or find, with a letter after it for a second one that day. Change it
 *  here and in src/simple/failedText.ts with every such fix: the lists then start empty, so what they show is new. */
export const FIXED = '2026-12-30c';
export const KEEP_DAYS = 45;
export const PER_ADDRESS = 40;
export const MAX_TEXTS = 20_000;
export const MAX_LENGTH = 120;
/** `search`: found on no item; `elsewhere`: a search that only another kind of item answers; `line`: a pasted line. */
export const KINDS = ['search', 'elsewhere', 'line'];
/** How many texts of each kind the owner's page lists. */
export const SHOWN = 60;

/** Whether a text could be a person's own: a link, an address, a handle or a long number. Kept in step with the page's. */
export const isPrivate = (t) => /https?:|www\.|\S@\S|@\w|\d{7,}|\d[\d -]{9,}\d/i.test(t);

/** A body's texts, read strictly: `{ f: FIXED, t: [[kind, text], …] }`, five at most, or null: also from a tab opened before
 *  the last fix, which still fails at what is fixed. */
export function failedOf(body, fixed = FIXED) {
  try {
    if (typeof body !== 'string' || body.length > 2000) return null;
    const o = JSON.parse(body);
    if (o?.f !== fixed || !Array.isArray(o.t) || o.t.length === 0 || o.t.length > 5) return null;
    const out = [];
    for (const x of o.t) {
      // A search another kind of item answers also says which kinds: names of ours, never the visitor's words.
      if (!Array.isArray(x) || (x.length !== 2 && !(x.length === 3 && x[0] === 'elsewhere' && typeof x[2] === 'string' && /^[A-Za-z0-9 ,]{1,80}$/.test(x[2]))) || !KINDS.includes(x[0]) || typeof x[1] !== 'string') return null;
      // eslint-disable-next-line no-control-regex -- control characters are what is taken out
      const t = x[1].replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      if (t.length < 2 || t.length > MAX_LENGTH || isPrivate(t)) continue;
      out.push(x.length === 3 ? [x[0], t, x[2]] : [x[0], t]);
    }
    return out;
  } catch { return null; }
}

export function failedText({ file, now = () => new Date(), delayMs = 30_000, fixed = FIXED } = {}) {
  /** `kind text` → { day: times }. */
  let texts = {};
  /** The kinds of item a search of kind `elsewhere` fits, by its text. */
  let fits = {};
  /** The day this list was started. */
  let since = now().toISOString().slice(0, 10);
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      // Saved before the last fix: the maintainer wants it gone (2026-12-25), and what still fails comes back by itself.
      if (saved?.fixed === fixed) {
        if (typeof saved.texts === 'object' && saved.texts) texts = saved.texts;
        if (typeof saved.fits === 'object' && saved.fits) fits = saved.fits;
        if (typeof saved.since === 'string') since = saved.since;
      }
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
      writeFileSync(`${file}.tmp`, JSON.stringify({ v: 1, fixed, since, texts, fits }));
      renameSync(`${file}.tmp`, file);
    } catch (e) { console.log(`failed text not saved: ${e?.message ?? e}`); }
  };
  const later = () => { timer ??= setTimeout(save, delayMs); };
  const turn = (today) => {
    if (today === day) return;
    day = today;
    salt = randomBytes(32);
    sent = new Map();
    for (const [k, days] of Object.entries(texts)) {
      for (const d of Object.keys(days)) if (!(Number(d) > today - KEEP_DAYS)) delete days[d];
      if (Object.keys(days).length === 0) delete texts[k];
    }
    for (const t of Object.keys(fits)) if (!Object.hasOwn(texts, `elsewhere ${t}`)) delete fits[t];
    later();
  };
  return {
    /** Note the texts of a body sent from `address` with `userAgent`; how many were kept. */
    add(body, { address = '', userAgent = '' } = {}) {
      if (isBot(userAgent)) return 0;
      const got = failedOf(body, fixed);
      if (!got) return 0;
      const today = dayOf(now());
      turn(today);
      const h = createHash('sha256').update(salt).update(address).digest('base64url').slice(0, 22);
      let kept = 0;
      for (const [kind, t, on] of got) {
        const n = sent.get(h) ?? 0;
        if (n >= PER_ADDRESS) break;
        const key = `${kind} ${t}`;
        if (!Object.hasOwn(texts, key)) {
          if (Object.keys(texts).length >= MAX_TEXTS) continue;
          texts[key] = {};
        }
        if (on) fits[t] = on;
        texts[key][today] = (texts[key][today] ?? 0) + 1;
        sent.set(h, n + 1);
        kept++;
      }
      if (kept > 0) later();
      return kept;
    },
    /** The last 7 days' texts, by kind, the most frequent first. */
    report() {
      const today = dayOf(now());
      turn(today);
      const rows = Object.entries(texts).map(([k, days]) => {
        const at = k.indexOf(' ');
        const times = Object.entries(days).reduce((a, [d, n]) => a + (Number(d) > today - 7 ? n : 0), 0);
        return { kind: k.slice(0, at), text: k.slice(at + 1), times };
      }).filter((r) => r.times > 0).sort((a, b) => b.times - a.times || (a.text < b.text ? -1 : 1));
      return KINDS.map((kind) => {
        const mine = rows.filter((r) => r.kind === kind);
        return { kind, texts: mine.length, top: mine.slice(0, SHOWN).map(({ text, times }) => ({ text, times, ...(kind === 'elsewhere' && Object.hasOwn(fits, text) ? { fits: fits[text] } : {}) })) };
      });
    },
    since: () => since,
    flush() { if (timer) { clearTimeout(timer); save(); } },
  };
}
