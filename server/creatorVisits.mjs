// Visits from creators' links (src/simple/creatorRef.ts), counted per month so the maintainer can tell a sponsored
// creator what their video sent (the maintainer's call, 2026-12-01). Only refs listed in data/simple/creators.json
// are counted, so the file can't be filled with made-up names; nothing about the visitor is kept, not even when
// they came: `{ "2026-12": { "<id>": { "visits": n, "visitors": n, "crafts": n } } }`. `visits` counts every tab a
// link opened, `visitors` each browser once a month (the page says `first`; the maintainer asked for unique visitors,
// 2026-12-09). Bots are dropped by User-Agent (`isBot`), and a browser that says `first` again the same day (a private
// window, cleared storage) is caught by a hash of its address, User-Agent and the ref, salted with a random value that
// lives in memory only and is replaced every day (as Plausible does): the hashes can't be traced back or joined across
// days, and none is ever written down. Written to REF_FILE a few seconds after a
// change and when the server stops (its SIGTERM handler, solveServer.mjs: a deploy restarts it), and read back on start.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import creatorsFile from '../data/simple/creators.json' with { type: 'json' };

/** The ids counted: data/simple/creators.json, read as src/simple/creatorRef.ts `readCreators` reads it (its own
 * copy: the browser module imports the file without Node's JSON import attribute). */
export function creatorIds(file) {
  const list = Array.isArray(file?.creators) ? file.creators : [];
  return new Set(list.filter((c) => typeof c?.id === 'string' && /^[a-z0-9-]{1,32}$/.test(c.id)
    && typeof c.name === 'string' && c.name.trim() !== '' && c.name.length <= 60).map((c) => c.id));
}
export const CREATOR_IDS = creatorIds(creatorsFile);

/** A beacon's body, read strictly: `{ ref, craft, first }` with a listed ref, or null. */
export function visitOf(text, ids = CREATOR_IDS) {
  try {
    if (typeof text !== 'string' || text.length > 200) return null;
    const v = JSON.parse(text);
    if (!v || typeof v.ref !== 'string' || !ids.has(v.ref)) return null;
    return { ref: v.ref, craft: v.craft === true, first: v.first === true };
  } catch { return null; }
}

/** Crawlers, link previews, monitors, headless and scripted browsers, by their own User-Agent. An empty one is a bot
 * too: every browser sends one. (A bot that lies about it gets past this; the page's few seconds on screen and its
 * once-a-month mark still hold it to one visitor a browser.) */
const BOT = /bot|crawl|spider|slurp|archiver|preview|fetch|scan|monitor|uptime|pingdom|lighthouse|pagespeed|headless|phantom|selenium|puppeteer|playwright|curl|undici|^node\b|wget|python|httpclient|okhttp|axios|go-http|java\/|ruby|perl|php|libwww|facebookexternalhit|embedly|whatsapp|telegram|discord|skype|slack|vkshare|quora link|bitly|google-inspectiontool|apis-google|mediapartners/i;
export function isBot(userAgent) {
  return typeof userAgent !== 'string' || userAgent.trim() === '' || BOT.test(userAgent);
}

export function visitCounter({ file, ids = CREATOR_IDS, now = () => new Date(), delayMs = 5000 }) {
  let counts = {};
  if (file) { try { counts = JSON.parse(readFileSync(file, 'utf8')) ?? {}; } catch { counts = {}; } }
  let timer = null;
  // Today's salt and the hashes seen under it: memory only, dropped when the day turns (or the server restarts).
  let day = '';
  let salt = Buffer.alloc(0);
  let seen = new Set();
  const newToday = (today, who) => {
    if (today !== day) { day = today; salt = randomBytes(32); seen = new Set(); }
    const h = createHash('sha256').update(salt).update(who).digest('base64url').slice(0, 22);
    if (seen.has(h)) return false;
    seen.add(h);
    return true;
  };
  const save = () => {
    timer = null;
    if (!file) return;
    try { writeFileSync(`${file}.tmp`, JSON.stringify(counts, null, 1)); renameSync(`${file}.tmp`, file); } catch (e) { console.log(`creator visits not saved: ${e?.message ?? e}`); }
  };
  return {
    /** Count a beacon's body, sent from `address` with `userAgent`; whether it was counted. */
    add(text, { address = '', userAgent = '' } = {}) {
      if (isBot(userAgent)) return false;
      const v = visitOf(text, ids);
      if (!v) return false;
      const iso = now().toISOString();
      const month = iso.slice(0, 7);
      const m = (counts[month] ??= {});
      const c = (m[v.ref] ??= { visits: 0, visitors: 0, crafts: 0 });
      c.visitors ??= 0; // a month counted before visitors were
      c.visits++;
      if (v.craft) c.crafts++;
      if (v.first && newToday(iso.slice(0, 10), `${address}\n${userAgent}\n${v.ref}`)) c.visitors++;
      timer ??= setTimeout(save, delayMs);
      return true;
    },
    get counts() { return counts; },
    flush() { if (timer) { clearTimeout(timer); save(); } },
  };
}
