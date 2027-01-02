// The simple page's backend. It SOLVES NOTHING: every craft is solved in the player's browser (the
// maintainer's call, 2026-11-17). It keeps the plan a browser sends for a step — from a white base, or since
// 2026-11-24 a held one, a split craft's step 2 — for every other player who asks the same craft
// (`seedableCraft`, library.mjs). Since 2026-12-16 (the maintainer's call: its checkers ran the 4 GB machine out of
// memory) it CHECKS none of them either (`MAX_JOBS` 0): each plan is kept as sent, marked unchecked, and the next
// player's browser checks it before showing it; after a price refresh that browser re-costs it and re-prices it from
// its own moves, and sends the answer up (src/simple/serverCache.ts). With MAX_JOBS set, the checkers below run as
// they did before.
//
//   node server/solveServer.mjs            (port 8787; the dev server proxies /api/solve here)
//
//   POST /api/solve/peek   body: a SolveRequest     → { key, status: 'done' | 'running' | 'unknown', ... }: a
//                                                     look-up. 'running' is a plan being checked. 'done' carries
//                                                     the answer's `bound`, `expectedCost`, `bytes` and `answer`,
//                                                     where to fetch it (since 2026-11-25: a big answer is tens
//                                                     of megabytes, too big to go inside a look-up).
//   GET  /api/solve/<key>/answer                    → the checked answer, packed (src/lib/pack.ts) and gzipped:
//                                                     the route table cut to the plan's route (routeOnly.ts).
//                                                     With `unchecked` on its status: a big plan as its player
//                                                     sent it, packed as { req, answer }, which the browser
//                                                     checks before showing (src/lib/checkAnswer.ts).
//   POST /api/solve/<key>/drop                      → { dropped }: that unchecked plan proved wrong; never a
//                                                     checked answer.
//   POST /api/solve        body: a SolveRequest     → the same, with 'busy' for 'unknown': what a tab opened before
//                                                     2026-11-17 reads as "solve it yourself and send the plan".
//   GET  /api/solve/<key>                           → the same as peek, for polling
//   POST /api/share        body: a shared plan       → { id }: a craft a player shared with its plan, kept for
//                                                     good (server/shares.mjs), so the link always opens it.
//   GET  /api/share/<id>                            → that plan, exactly as it was shared.
//   POST /api/sellprice    body: { spec }            → { summary }: what that finished craft sells for, from players'
//                                                     price checks (server/sellPrices.mjs), or null.
//   POST /api/sellprice/report body: { spec, price } → { summary }: a player's price check, kept one per player.
//   POST /api/sellprice/many body: { specs }         → { summaries }: the library's look-up, one per spec (null: none).
//   GET  /api/profit                                → { crafts }: the Profit crafts page, crafts players priced
//                                                     that cost less to make than they sell for (profitListings.mjs).
//   POST /api/profit/price body: { spec, price, tiers? | three, share? } → { summary, listed }: a trade price a player typed, kept
//                                                     as a price check; with the plan's share id, the craft is
//                                                     listed on Profit crafts when the plan costs less than it.
//   GET  /api/recipes                               → { v, prices, grades: { "<recipe>/<grade>": { cost, bound,
//                                                     pricesOf, divine } } }: the recipe library's costs, at
//                                                     today's prices where this server holds every step of a
//                                                     grade's saved plan, else that plan's own (recipePrices.mjs).
//                                                     Worked out in the background; never waits on a solve.
//   GET  /api/library                               → { v, patch, resetAt, prices, crafts, recipes }: the crafts
//                                                     players worked out from a white base that 2 or more of them
//                                                     opened or solved in 30 days, each priced from answers this
//                                                     server proved, with its opens and its costs this week; and
//                                                     each recipe grade's opens and costs (server/craftIndex.mjs).
//   POST /api/seen         body: { id }             → 204: this browser opened the site today (returningVisitors.mjs).
//   POST /api/steps        body: a visit's steps    → 204: how far this visit got (visitSteps.mjs).
//   POST /api/failed       body: words not read       → 204: a search or pasted line that failed (failedText.mjs).
//   POST /api/errors       body: { m, w }             → 204: an error a visitor's page hit (siteErrors.mjs).
//   POST /api/stats        body: { key, id }        → the owner's returning-visitors report, for STATS_KEY only;
//                                                     the asking browser is left out of it from then on;
//                                                     404 for any other key (the page is hidden).
//   POST /api/library/seen body: { craft, reqs }    → { status }: a player opened or solved a craft from a white
//                                                     base (its link's code and its steps' requests). Counted once a
//                                                     player a day; nothing about the player is kept.
//   POST /api/solve/seed   body: { req, seed }      → { key, used }: a plan a player's browser solved, to CHECK:
//                                                     packed and gzipped (content-type PLAN_TYPE), or as JSON
//                                                     from a tab opened before 2026-11-25.
//                                                     The check costs that plan with this server's own solver,
//                                                     from the plan (`MarkovOptions.seedFrom`), and policy
//                                                     iteration confirms no move improves it — a fraction of a
//                                                     second when it is right. Only an exact answer the check
//                                                     reaches is stored, never what was sent; a check is capped
//                                                     at SOLVE_SEED_MAX_MILLIS, so a faked plan costs seconds,
//                                                     never an answer.
//                                    body: { req, answer } → a plan too big to check here (UNCHECKED_MIN_STATES
//                                                     states or more): kept as sent, marked unchecked.
//
// LIBRARY (server/library.mjs): every answer proved here is also kept on disk for good, keyed by the craft and
// the game data but not the prices. When the fast cache below misses (a craft never asked, or asked before the
// last price refresh), the library is read: an answer at today's prices is served at once; one at older prices
// is RE-PRICED from its own plan (policy iteration from it, to a proof at today's prices), and the page waits
// the fraction of a second that takes instead of solving.
//
// BIG PLANS (`bigPlans`, since 2026-11-30): a plan too big to check here is kept for good too, apart from the proved
// library. After a price refresh the next player's browser re-costs it at today's prices (`reprice` on the look-up)
// and shows it as "at most" that cost.
//
// ANSWERS (server/answers.mjs): files on this machine's disk (SOLVE_ANSWERS), gzipped and packed, kept
// SOLVE_TTL_MS (default 12 hours: the price sheet refreshes every 12). The key includes the game data and price
// sheet the answer was solved on, so a price refresh never serves an answer priced on yesterday's sheet.
// STORE (server/store.mjs): who is checking what, how far along, and failures — Redis when REDIS_URL is set,
// else a folder per craft on this machine (SOLVE_CACHE).
//
// WORKERS: MAX_JOBS warm checker processes (solveJob.mjs) per machine, each running one check at a time in a
// scratch folder (SOLVE_WORK). Checks wait in a short, bounded line (SOLVE_CHECK_QUEUE).
import { createServer } from 'node:http';
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGunzip, gzip as gzipCb } from 'node:zlib';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { tmpdir, hostname } from 'node:os';
import { execFile, fork } from 'node:child_process';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { bodyOf, plainBody } from './body.mjs';
import { decode } from './json.mjs';
import { keyOf } from './cacheKey.mjs';
import { diskStore, redisStore } from './store.mjs';
import { answerStore } from './answers.mjs';
import { answerOfNote, goalsOf, noteOf } from './goals.mjs';
import { pack, packHead } from '../src/lib/pack.ts';
import { SHARE_ID, isSharedPlan, shareStore } from './shares.mjs';
import { dataHash, libraryKey, libraryStore, priceHash, seedableCraft, seedOfResult } from './library.mjs';
import { keptPlan, planKeys } from './keptPlan.mjs';
import { recipeGrades, recipePricer } from './recipePrices.mjs';
import { sharePages } from './sharePreview.mjs';
import { creatorIds, visitCounter } from './creatorVisits.mjs';
import { returningVisitors } from './returningVisitors.mjs';
import { visitSteps } from './visitSteps.mjs';
import { failedText } from './failedText.mjs';
import { siteErrors } from './siteErrors.mjs';
import { craftIndex, startOver, twinKeys } from './craftIndex.mjs';
import { cheapestWay, planCost } from '../tools/recipes/fillCore.mjs';
import { readCheck, readMany, sellPriceList } from './sellPrices.mjs';
import { cleanSpec } from '../src/lib/sellPrice.ts';
import { profitListings, readListing, tierFloors } from './profitListings.mjs';
import { weeklyPoster } from './weeklyPost.mjs';

const PORT = Number(process.env.PORT ?? 8787);
/**
 * Plan checkers on this machine. None since 2026-12-16 (the maintainer's call): every plan is kept as its player's
 * browser sent it and checked in the next player's browser (`UNCHECKED_MIN_STATES`), so the server runs no solver at
 * all; its checkers had run the 4 GB machine out of memory. Set MAX_JOBS to bring them back.
 */
const MAX_JOBS = Number(process.env.MAX_JOBS ?? 0);
/** How long an answer is served before it is solved again. */
// Long on purpose: a price refresh changes every key anyway (cacheKey.mjs), so an answer is never served on
// an older sheet; the lifetime only bounds how long an unasked answer takes up room.
const TTL = Number(process.env.SOLVE_TTL_MS ?? 12 * 60 * 60_000);
/** A check's own limit (solveJob.mjs), plus slack: how long a claim on a craft can stand. */
const JOB_TTL = Number(process.env.SOLVE_SEED_MAX_MILLIS ?? 60_000) + 5 * 60_000;
const WORK = process.env.SOLVE_WORK ?? join(tmpdir(), `poe2solve-work-${PORT}`);
const ME = `${hostname()}:${PORT}:${randomUUID().slice(0, 8)}`;
mkdirSync(WORK, { recursive: true });

// ── A new game patch starts every saved solve over (server/craftIndex.mjs `startOver`) ─────────────────────────
const LIBRARY_DIR = process.env.SOLVE_LIBRARY ?? join('server', '.library');
const ANSWERS_DIR = process.env.SOLVE_ANSWERS ?? join(process.env.SOLVE_CACHE ?? join('server', '.cache'), 'answers');
const CACHE_DIR = process.env.SOLVE_CACHE ?? join('server', '.cache');
mkdirSync(LIBRARY_DIR, { recursive: true });
const INDEX_FILE = join(LIBRARY_DIR, 'craft-index.json');
/** The craft library's records: opens, costs by day, the patch (craftIndex.mjs). */
/** A mod's words (craftIndex.mjs `twinKeys`), so a step aiming for a wanted mod's essence twin counts for its craft. */
const twinKeyOf = (() => {
  try { return twinKeys(JSON.parse(readFileSync(join('data', 'patches', '0.5.0', 'mods.json'), 'utf8'))); } catch { return () => undefined; }
})();
const index = craftIndex(INDEX_FILE, { isStep: (r) => seedableCraft(r), twinKey: twinKeyOf });
/** The lowest number a mod gives at a tier (profitListings.mjs `tierFloors`): a Profit crafts plan's essence twin is held to it. */
const tierFloorOf = (() => {
  try { return tierFloors(JSON.parse(readFileSync(join('data', 'patches', '0.5.0', 'mods.json'), 'utf8'))); } catch { return () => undefined; }
})();
/** The game patch the shipped game data is for (mods.json `patch`), which a data refresh for a new patch changes. */
function patchOf() {
  try { return String(JSON.parse(readFileSync(join('data', 'patches', '0.5.0', 'mods.json'), 'utf8')).patch ?? ''); } catch { return ''; }
}
const PATCH = patchOf();
if (PATCH && index.patch === null) index.adopt(PATCH);
else if (PATCH && index.patch !== PATCH) {
  // Before any store opens and counts what is on disk: the plan library, the big plans in it, the checked answers,
  // and (without Redis) the disk store's records. Shared links are kept (SHARE_DIR is not among these).
  await startOver([LIBRARY_DIR, ANSWERS_DIR, ...(process.env.REDIS_URL ? [] : [CACHE_DIR])], [INDEX_FILE]);
  console.log(`new game patch ${PATCH} (was ${index.patch}): saved solves started over`);
  index.reset(PATCH);
  await index.flush();
}

async function openStore() {
  if (!process.env.REDIS_URL) return diskStore(CACHE_DIR, { ttl: TTL });
  const { default: Redis } = await import('ioredis');
  const client = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 2 });
  await client.ping();
  return redisStore(client, { ttl: TTL, jobTtl: JOB_TTL });
}
const store = await openStore();
/** The checked answers, as files (answers.mjs). */
const answers = answerStore(ANSWERS_DIR, { ttl: TTL });
const gzip = promisify(gzipCb);
/** A library answer kept as JSON before 2026-11-25, in the packed form (library.mjs `legacy`). */
const legacy = async (text) => gzip(pack(decode(text)));
/** Every answer proved here, kept for good (SOLVE_LIBRARY), and what today's game data and prices are. */
const library = libraryStore(LIBRARY_DIR, { maxTotal: Number(process.env.SOLVE_LIBRARY_MAX ?? 16 * 1024 ** 3), legacy });
/**
 * BIG PLANS, kept for good too (2026-11-30, the maintainer's call): a plan too big to check here
 * (`UNCHECKED_MIN_STATES`) as its player's browser sent it (its route), at the prices it was solved at. Never mixed
 * with the library above, whose every answer this server proved. At the same prices it is served unchecked, as the
 * fast cache serves it; at older prices with `reprice` on its status: the next player's browser RE-COSTS it at
 * today's prices (src/lib/checkAnswer.ts `recostAnswer`) and shows that plan's cost as an upper bound ("at most").
 */
const bigPlans = libraryStore(join(LIBRARY_DIR, 'unchecked'), { maxTotal: Number(process.env.SOLVE_BIG_PLANS_MAX ?? 8 * 1024 ** 3) });
const DATA_HASH = dataHash();
const PRICE_HASH = priceHash();
/** Shared plans, kept for good on this machine's disk (deploy: a volume), up to SHARE_MAX_TOTAL bytes gzipped. */
/** The built home page (Caddy sends a shared plan's link here for its preview, server/sharePreview.mjs). */
const PAGE_FILE = process.env.PAGE_FILE ?? join('dist', 'simple.html');
let pageText = null;
const homePage = () => {
  try { pageText ??= readFileSync(PAGE_FILE, 'utf8'); } catch { /* no build here: the preview needs one */ }
  return pageText;
};
const shares = shareStore(process.env.SHARE_DIR ?? join('server', '.shares'), { maxTotal: Number(process.env.SHARE_MAX_TOTAL ?? 2 * 1024 ** 3) });
/** A shared plan is every step's answer with its route table: megabytes on a big craft. */
const MAX_SHARE_BODY = Number(process.env.SHARE_MAX_BODY ?? 64 * 1024 * 1024);
/**
 * The browser gzips a plan (sharePlan.ts `savePlan`): MAX_SHARE_BODY is what it may send, this what that may
 * unzip to. A 3-mod belt's plan was about 121 MB of JSON (2026-11-25), refused at 32 MB sent plain, so its
 * link fell back to the craft alone. MAX_SHARE_BODY was 32 MB until 2026-12-21: a 5-mod sceptre's plan zipped to
 * 33.4 MB (364 MB of JSON, inside this cap). Neither is ever held whole: a plan is checked and stored as it arrives
 * (`putStream`), and read back piece by piece, one at a time (`readPlan`).
 */
const MAX_SHARE_PLAIN = Number(process.env.SHARE_MAX_PLAIN ?? 384 * 1024 * 1024);
let shareLine = Promise.resolve();
/** Run `job` after every plan before it is read: one big plan in memory at a time. */
const oneAtATime = (job) => { const run = shareLine.then(job, job); shareLine = run.catch(() => {}); return run; };
/** `use(plan)` for a saved plan (null: none), with no other one in memory until it has answered. */
const withPlan = (id, use) => oneAtATime(async () => use(await shares.getPlan(id)));

const running = new Map();   // key -> the worker checking it (this machine)
/**
 * PLAN CHECKS wait their turn for a worker. A check takes a fraction of a second when the plan is right and is
 * capped at SOLVE_SEED_MAX_MILLIS when it is not, so this line cannot stall: it is bounded (SOLVE_CHECK_QUEUE),
 * and a check waits at most CHECK_WAIT_MS. A plan let go is no loss to its player, who has their answer.
 */
const checks = [];
const CHECK_QUEUE_MAX = Number(process.env.SOLVE_CHECK_QUEUE ?? 20);
const CHECK_WAIT_MS = Number(process.env.SOLVE_CHECK_WAIT_MS ?? 10 * 60_000);
const checkSince = new Map();
const workDir = (key) => join(WORK, key);

/**
 * STALE CLAIMS. A running job's progress is written to the store every second with the time (`at`). A claim
 * with no progress written for STALE_MS has nobody checking it — its server restarted, or died — and is
 * cleared, so the next plan sent for that craft is checked instead of turned away for the claim's lifetime.
 */
const STALE_MS = Number(process.env.SOLVE_STALE_MS ?? 30_000);

/** A finished (or failed) job: its answer goes to the store, its scratch folder away, its claim released. */
async function finish(key) {
  const dir = workDir(key);
  try {
    const repricing = existsSync(join(dir, 'reprice.json'));
    // A re-price that did not settle is remembered as a failure (for the fast cache's lifetime), so the next
    // ask doesn't start it again: the page solves it, and the plan its browser sends is checked as usual.
    if (existsSync(join(dir, 'skip.json'))) {
      // Not kept, and said so: a plan that did not prove out inside the check's limits (SOLVE_SEED_MAX_MILLIS).
      console.log(`${repricing ? 're-price' : 'check'} of ${key} did not prove out: not kept`);
      if (repricing) await store.putError(key, { message: 'the re-priced plan did not settle' });
    }
    else if (existsSync(join(dir, 'note.json'))) {
      const note = JSON.parse(readFileSync(join(dir, 'note.json'), 'utf8'));
      await answers.put(key, join(dir, 'answer.pack.gz'), note);
      try { await library.put(libraryKey(decode(readFileSync(join(dir, 'request.json'), 'utf8')), DATA_HASH), PRICE_HASH, join(dir, 'full.pack.gz'), note.carry && { ...note.carry, bases: note.bases }); }
      catch { /* the answers have it; the library is best effort */ }
    }
    else if (existsSync(join(dir, 'error.json'))) await store.putError(key, JSON.parse(readFileSync(join(dir, 'error.json'), 'utf8')));
    else await store.putError(key, { message: 'the solver stopped (out of memory?)' });
  } finally {
    await store.release(key);
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * MAX_JOBS warm workers (solveJob.mjs), each loading the solver once and then taking checks one at a time. A
 * worker that dies (a crash, or a check that ran out of memory) drops its check and is replaced.
 */
const workers = [];
let shuttingDown = false;
function spawnWorker() {
  const w = { child: fork(join('server', 'solveJob.mjs'), [], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }), ready: false, key: null };
  w.child.on('message', (m) => {
    if (m?.ready) { w.ready = true; startNext(); return; }
    if (m?.done && w.key) {
      const key = w.key;
      w.key = null;
      void finish(key).finally(() => { running.delete(key); startNext(); });
    }
  });
  w.child.on('exit', () => {
    if (w.key) { const key = w.key; void finish(key).finally(() => running.delete(key)); }
    workers.splice(workers.indexOf(w), 1);
    if (!shuttingDown) spawnWorker();
    startNext();
  });
  workers.push(w);
}
for (let i = 0; i < MAX_JOBS; i++) spawnWorker();
process.on('SIGTERM', () => { shuttingDown = true; for (const w of workers) w.child.kill(); sellPrices.flush(); profit.flush(); visits.flush(); returning.flush(); steps.flush(); failed.flush(); errors.flush(); void index.flush().finally(() => process.exit(0)); });
process.on('exit', () => { shuttingDown = true; for (const w of workers) w.child.kill(); });

function startNext() {
  for (const w of workers) {
    if (!w.ready || w.key || checks.length === 0) continue;
    const key = checks.shift();
    checkSince.delete(key);
    w.key = key;
    running.set(key, w);
    w.child.send({ dir: workDir(key) });
  }
}

/** Drop the checks that waited too long for a worker (CHECK_WAIT_MS). */
async function dropStale(now = Date.now()) {
  for (const key of checks.filter((k) => now - (checkSince.get(k) ?? now) > CHECK_WAIT_MS)) {
    checks.splice(checks.indexOf(key), 1);
    checkSince.delete(key);
    rmSync(workDir(key), { recursive: true, force: true });
    await store.release(key);
  }
}
setInterval(() => { void dropStale(); }, 5_000).unref();

/** Every second, what this machine's solves have got to, and when — so a player polling any machine sees it,
 *  and a claim whose server went away is seen to be stale (STALE_MS). */
const beat = (key, p = { fraction: 0, seconds: 0 }) => store.putProgress(key, { ...p, at: Date.now() });
setInterval(() => {
  for (const key of [...running.keys(), ...checks]) {
    const p = join(workDir(key), 'progress.json');
    let now;
    if (existsSync(p)) { try { now = JSON.parse(readFileSync(p, 'utf8')); } catch { /* mid-write */ } }
    void beat(key, now);
  }
}, 1_000).unref();

/** A finished craft's status: what the answer is, and where to fetch it. */
const doneOf = (key, note) => ({
  key, status: 'done', bound: note.bound, expectedCost: note.expectedCost ?? Infinity, bytes: note.bytes, answer: `/api/solve/${key}/answer`,
  ...(note.unchecked === true ? { unchecked: true } : {}),
  ...(note.reprice === true ? { reprice: true } : {}),
  // The prices this server answers at: a tab opened before a refresh still has the sheet of its day, and costs the
  // answer again at it rather than calling it wrong (src/simple/serverCache.ts).
  prices: PRICE_HASH,
});

async function statusOf(key) {
  await store.evict(key);
  await answers.evict(key);
  const kept = await answers.get(key);
  if (kept) return doneOf(key, kept.note);
  const err = await store.getError(key);
  if (err) return { key, status: 'error', ...err };
  if (checks.includes(key)) return { key, status: 'running', fraction: 0 };
  if (running.has(key) || await store.claimedBy(key)) {
    const p = await store.getProgress(key);
    if (!running.has(key) && (!p || typeof p.at !== 'number' || Date.now() - p.at > STALE_MS)) {
      await store.release(key);   // nobody is solving it (see STALE_MS)
      return { key, status: 'unknown' };
    }
    const { at: _at, ...shown } = p ?? { fraction: 0, seconds: 0 };
    void _at;
    return { key, status: 'running', ...shown };
  }
  return { key, status: 'unknown' };
}

/** JSON with Infinity kept, as the tag server/json.mjs writes. */
const tagged = (v) => JSON.stringify(v, (_k, x) => (typeof x === 'number' && !Number.isFinite(x) ? (Number.isNaN(x) ? null : x > 0 ? '__Infinity__' : '-__Infinity__') : x));

/** Send a status. */
function send(res, code, status) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(tagged(status));
}

/** A plan sent as JSON (a tab opened before 2026-11-25) is the whole solved policy, one entry per state. */
const MAX_SEED_BODY = Number(process.env.SOLVE_SEED_MAX ?? 24 * 1024 * 1024);
/**
 * A plan sent packed and gzipped (src/simple/serverCache.ts `sendPlan`): a held Quarterstaff's 507,613-state
 * plan is a few megabytes, so this takes plans far past what JSON could. Streamed to disk as it arrives, never
 * held in memory; only the checker unpacks it.
 */
const MAX_PLAN_BODY = Number(process.env.SOLVE_PLAN_MAX ?? 256 * 1024 * 1024);
const PLAN_TYPE = 'application/x-poe2-plan+gzip';
/**
 * A plan with at least this many states is kept UNCHECKED, as its player's browser sent it (the maintainer's call,
 * 2026-11-25): this server's check rebuilds the whole craft, and a held Quarterstaff's step 2 (554,131 states)
 * took it 8 minutes and 1.2 GB before refusing a plan solved in pieces (docs/validation.md). The next player's
 * browser checks it instead before showing it (src/lib/checkAnswer.ts), and asks for it to be dropped when it is
 * wrong. Counted in the packed plan's chunks of state keys (pack.ts CHUNK, 20,000 each).
 */
// Since 2026-12-16 every plan, whatever its size (0): no plan is checked here (`MAX_JOBS`).
const UNCHECKED_MIN_STATES = Number(process.env.SOLVE_UNCHECKED_MIN_STATES ?? (MAX_JOBS > 0 ? 150_000 : 0));
const PACK_CHUNK = 20_000;
/** How many states a packed answer's route table holds, read from its head (a bound: whole chunks), else 0. */
const statesOf = (answer) => {
  const keys = answer?.markov?.routes?.keys;
  if (Array.isArray(keys)) return keys.length;
  return Array.isArray(keys?.__chunks) ? keys.__chunks.length * PACK_CHUNK : 0;
};

/** A request's body, streamed to `file`; refused past `max` bytes. */
async function bodyToFile(req, file, max) {
  let size = 0;
  await pipeline(req, async function* (src) {
    for await (const c of src) {
      size += c.length;
      if (size > max) throw new Error('too big');
      yield c;
    }
  }, createWriteStream(file));
}

/** The head of a gzipped packed file (pack.ts `packHead`): unzipped only as far as it reaches. */
async function headOf(file) {
  const chunks = [];
  let have = 0;
  let need = Infinity;
  const src = createReadStream(file).pipe(createGunzip());
  try {
    for await (const c of src) {
      chunks.push(c);
      have += c.length;
      if (need === Infinity && have >= 12) {
        const b = Buffer.concat(chunks);
        const n = b.readUInt32LE(4);
        if (n < 1 || n > 50_000_000) throw new Error('bad plan');
        if (have >= 8 + 4 * n) need = ((8 + 4 * n + 7) & ~7) + b.readUInt32LE(8);
      }
      if (have >= need) break;
      if (have > 64 * 1024 * 1024) throw new Error('bad plan');
    }
  } finally { src.destroy(); }
  const b = Buffer.concat(chunks);
  return packHead(new Uint8Array(b.buffer, b.byteOffset, b.byteLength));
}
/**
 * Queue a check of a plan for this craft (or a re-price of one, `reprice`): false when the line is full or
 * another server already has the craft. `req` and `seed` as the job reads them (solveJob.mjs).
 */
/**
 * `plan` is where the plan is: { json } (a plan sent as JSON), { file } (one sent packed: copied into the job's
 * folder) or { kept } (the library's answer: copied, and re-priced from its own plan).
 */
async function startCheck(key, reqText, plan, reprice = false) {
  // No checkers on this machine (`MAX_JOBS`): nothing is checked or re-priced here.
  if (MAX_JOBS <= 0) return false;
  if (checks.includes(key) || checks.length >= CHECK_QUEUE_MAX) return false;
  if (!await store.claim(key, ME)) return false;
  await store.clearError(key);
  await beat(key);
  mkdirSync(workDir(key), { recursive: true });
  writeFileSync(join(workDir(key), 'request.json'), reqText);
  if (plan.json !== undefined) writeFileSync(join(workDir(key), 'seed.json'), plan.json);
  if (plan.file !== undefined) copyFileSync(plan.file, join(workDir(key), 'plan.pack.gz'));
  if (plan.kept !== undefined) copyFileSync(plan.kept, join(workDir(key), 'kept.pack.gz'));
  if (reprice) writeFileSync(join(workDir(key), 'reprice.json'), '{}');
  checks.push(key);
  checkSince.set(key, Date.now());
  startNext();
  return true;
}

/**
 * The fast cache missed: the library's answer for this craft. At today's prices it goes into the fast cache
 * and is served; at older prices its plan is re-priced (`startCheck` with `reprice`), and the craft reads as
 * running until that lands.
 */
async function fromLibrary(key, solveReq) {
  if (!seedableReq(solveReq)) return null;
  const kept = await library.get(libraryKey(solveReq, DATA_HASH));
  if (!kept) return fromBigPlans(key, solveReq);
  // With no checker here (`MAX_JOBS`), a plan a browser sent since (`bigPlans`) is newer than this proved one, which is
  // then at older prices: the newer plan is handed out, and re-priced from, instead.
  if (kept.prices !== PRICE_HASH && MAX_JOBS <= 0) {
    const newer = await fromBigPlans(key, solveReq);
    if (newer) return newer;
  }
  if (kept.prices === PRICE_HASH) {
    // The library's copy is the whole answer (its whole route table): served as it is, a superset of the route.
    const note = await libraryNote(kept.file, kept.carry);
    if (!note) return null;
    await answers.put(key, kept.file, note);
    const now = await answers.get(key);
    return now ? doneOf(key, now.note) : null;
  }
  if (await startCheck(key, JSON.stringify(craftOf(solveReq)), { kept: kept.file }, true)) return { key, status: 'running', fraction: 0 };
  // No checker here (`MAX_JOBS`): handed out as a plan at older prices, which the browser re-costs before showing
  // it and then re-prices from its own plan, sending the result up for the next player (serverCache.ts).
  if (MAX_JOBS > 0) return null;
  return servedToReprice(key, kept.file);
}

/** A kept plan at older prices, served unchecked with `reprice`: the browser re-costs it at today's prices. */
async function servedToReprice(key, file) {
  const note = await libraryNote(file, null);
  if (!note || typeof note.expectedCost !== 'number') return null;
  await answers.put(key, file, { bound: 'exact', expectedCost: note.expectedCost, unchecked: true, reprice: true });
  const now = await answers.get(key);
  return now ? doneOf(key, now.note) : null;
}

/**
 * A big plan kept for good (`bigPlans`): at today's prices, served unchecked (the browser checks it before showing
 * it); at older prices, served to be re-costed (`reprice`), which the browser shows as an upper bound.
 */
async function fromBigPlans(key, solveReq) {
  const found = await keptPlan(solveReq, bigPlans, headOf, DATA_HASH, PRICE_HASH);
  if (!found) return null;
  const { kept, m, today } = found;
  // The note its sender worked out (`noteOf`), kept beside it as its carry: worth reading only at the same prices.
  const { goals, bases, ...carry } = kept.carry ?? {};
  const sent = today && Array.isArray(goals) ? noteOf({ goals, carry, bases }) : null;
  await answers.put(key, kept.file, { bound: 'exact', expectedCost: m.expectedCost, unchecked: true, ...(today ? sent ?? {} : { reprice: true }) });
  const now = await answers.get(key);
  return now ? doneOf(key, now.note) : null;
}

/**
 * What a library answer is ({ bound, expectedCost }), read off its head: the cost sits in the head's JSON. Its carry
 * note (goals.mjs `carryNote`) is kept beside it (library.mjs), where the answer was kept since 2026-12-05.
 */
async function libraryNote(file, carry) {
  try {
    const m = (await headOf(file))?.markov;
    if (!m || typeof m !== 'object') return null;
    const { bases, ...own } = carry ?? {};
    return { bound: m.bound, expectedCost: typeof m.expectedCost === 'number' && Number.isFinite(m.expectedCost) ? m.expectedCost : null, goals: goalsOf(m), ...(carry ? { carry: own } : {}), ...(bases ? { bases } : {}) };
  } catch { return null; }
}

/** A request without what only paces, seeds or checks its solve: what a re-price is asked. */
function craftOf(solveReq) {
  const { effort: _e, playOut: _p, seed: _s, checkOnly: _c, reprice: _r, ...craft } = solveReq;
  void _e; void _p; void _s; void _c; void _r;
  return craft;
}

// ── The recipe library's costs (recipePrices.mjs) ────────────────────────────────────────────────────────────
const RECIPES_FILE = process.env.RECIPES_FILE ?? join('data', 'simple', 'recipes.json');
const PRICES_FILE = join('data', 'patches', '0.5.0', 'prices.json');
/** Today's sheet: its date (as the page shows it, engine.ts `priceBasis`) and its divine rate. */
function sheetToday() {
  try {
    const p = JSON.parse(readFileSync(PRICES_FILE, 'utf8'));
    const date = String(p.updated ?? p.generated ?? '').slice(0, 10);
    return { pricesOf: date, divine: Number(p.prices?.divine), currency: p.prices ?? {} };
  } catch { return { pricesOf: '', divine: NaN, currency: {} }; }
}
/** This server's answer to a step at today's prices, cut to what a cost needs; nothing is started. Checked ones are
 * remembered (`answered`). */
const answered = new Map();
async function todayAnswer(solveReq) {
  const key = keyOf(solveReq);
  if (answered.has(key)) return answered.get(key);
  // Only the answer's note (its bound and cost), never the answer itself: a big one is tens of megabytes.
  let note = (await answers.get(key))?.note ?? null;
  if (note === null) {
    const kept = await library.get(libraryKey(solveReq, DATA_HASH));
    if (kept && kept.prices === PRICE_HASH) note = await libraryNote(kept.file, kept.carry);
  }
  // An unchecked plan's cost is its sender's word (`UNCHECKED_MIN_STATES`): a recipe's price only where this server
  // checks no plan at all (`MAX_JOBS`, since 2026-12-16, the maintainer's call), and never one from older prices.
  if (note === null || (note.unchecked === true && MAX_JOBS > 0) || note.reprice === true || note.bound !== 'exact' || typeof note.expectedCost !== 'number') return null;
  // A note from before 2026-12-05 has nothing to carry step 1 into step 2 from (goals.mjs `carryNote`): it can't add
  // the plan up as the page does, so the grade keeps its saved plan's cost until the next re-price writes a new note.
  if (!note.carry || typeof note.carry !== 'object') return null;
  // Only a proved answer is kept, and a proved answer is a feasible one (solveJob.mjs `keep`). Its finished states
  // too, which fracture first's step 0 is priced from (goals.mjs).
  const slim = answerOfNote(note);
  // Only a checked answer is remembered: an unchecked one can still be dropped (a browser found it wrong, POST
  // /api/solve/<key>/drop) and another sent in its place, so it is read again each round.
  if (note.unchecked !== true) answered.set(key, slim);
  return slim;
}
/** Get a step an answer (from the library, or re-priced from the saved plan's own), and wait for it to land. */
async function ensureAnswer(solveReq, saved) {
  const key = keyOf(solveReq);
  let st = await statusOf(key);
  if (st.status === 'unknown') st = (await fromLibrary(key, solveReq)) ?? st;
  if (st.status === 'unknown' && seedableCraft(solveReq)) {
    const seed = seedOfResult(saved);
    if (seed && await startCheck(key, JSON.stringify(craftOf(solveReq)), { json: JSON.stringify(seed) }, true)) st = { status: 'running' };
  }
  for (const until = Date.now() + JOB_TTL; st.status === 'running' && Date.now() < until;) {
    await new Promise((ok) => setTimeout(ok, 1000));
    st = await statusOf(key);
  }
}
const sharePage = sharePages({ page: () => homePage() ?? '', sizeOf: async (id) => (await shares.zippedFile(id))?.size ?? null, withPlan, sheet: () => sheetToday().currency });
/** Visits from creators' links (server/creatorVisits.mjs), kept beside the shared plans so they last. */
// CREATORS_FILE stands in for data/simple/creators.json (a test's own list): the page reads only the shipped one.
const visits = visitCounter({
  file: process.env.REF_FILE ?? join('server', '.creator-visits.json'),
  ...(process.env.CREATORS_FILE ? { ids: creatorIds(JSON.parse(readFileSync(process.env.CREATORS_FILE, 'utf8'))) } : {}),
});
/** Returning visitors (server/returningVisitors.mjs): a random id per browser and the days it came, for the owner's
 * page. STATS_KEY is the owner's key to read it; with none set, /api/stats answers 404. */
const returning = returningVisitors({ file: process.env.RETURNING_FILE ?? join('server', '.returning-visitors.json') });
/** How far each visit got (server/visitSteps.mjs), for the same page. */
const steps = visitSteps({ file: process.env.STEPS_FILE ?? join('server', '.visit-steps.json') });
/** The searches and pasted lines the page could not read (server/failedText.mjs), for the same page. */
const failed = failedText({ file: process.env.FAILED_FILE ?? join('server', '.failed-text.json') });
/** The errors visitors' pages hit (server/siteErrors.mjs), for the same page. */
const errors = siteErrors({ file: process.env.ERRORS_FILE ?? join('server', '.site-errors.json') });
const STATS_KEY = process.env.STATS_KEY ?? '';
/** Whether a key is the owner's, compared in constant time. */
function isOwnerKey(key) {
  if (STATS_KEY.length < 16 || typeof key !== 'string') return false;
  const a = Buffer.from(key), b = Buffer.from(STATS_KEY);
  return a.length === b.length && timingSafeEqual(a, b);
}
/** What finished crafts sell for, from players' price checks (server/sellPrices.mjs): wiped when the game data changes. */
const sellPrices = sellPriceList({ file: process.env.SELL_FILE ?? join('server', '.sell-prices.json'), dataHash: DATA_HASH });
setInterval(() => { sellPrices.sweep(); }, 60 * 60_000).unref();
/** Profit crafts, from players' typed trade prices (server/profitListings.mjs): wiped when the game data changes. */
const profit = profitListings({
  file: process.env.PROFIT_LIST_FILE ?? join('server', '.profit-listings.json'), dataHash: DATA_HASH,
  // A shared plan's cost with its finish (the runes it sockets, a Perfect Flux, quality) at today's prices: the
  // Profit crafts row is what the player pays, and the plan's own steps leave those out.
  planCost: (plan) => planCost(plan, sheetToday().currency),
  withPlan,
  // A mod's words, so a plan asking a wanted mod with its essence twin still makes the item priced.
  twinKey: twinKeyOf,
  // And held to the number the price's tier asks: a plan asking the twin lower is a plan for an easier item.
  floorAt: tierFloorOf,
});
let recipeFile = null;
try { recipeFile = JSON.parse(readFileSync(RECIPES_FILE, 'utf8')); } catch { console.log(`no recipes file at ${RECIPES_FILE}`); }
/**
 * The most a library plan may unzip to and still be read for its price: bigger ones are priced from recipes.json's
 * record. The Best items pages' 5-mod plans run 90 to 310 MB, and reading every one at each start (parsed twice)
 * crash-looped the server out of memory (2026-12-21).
 */
const RECIPE_PLAN_MAX = Number(process.env.RECIPE_PLAN_MAX ?? 64 * 1024 * 1024);
const recipes = recipePricer({
  grades: recipeGrades(recipeFile), readShare: (id) => (SHARE_ID.test(id) ? shares.get(id, { maxLength: RECIPE_PLAN_MAX }) : Promise.resolve(null)),
  lookup: todayAnswer, ensure: ensureAnswer, today: sheetToday,
});
/** After a start (a price refresh restarts the server, deploy/update.sh) and then every RECIPES_EVERY_MS. */
const RECIPES_EVERY_MS = Number(process.env.RECIPES_EVERY_MS ?? 10 * 60_000);
let recipesBusy = false;
async function recipeRound() {
  if (recipesBusy) return;
  recipesBusy = true;
  try {
    await recipes.refresh();
    await recipes.warm();
    await recipes.refresh();
    for (const [g, cost] of Object.entries(recipes.table ?? {})) index.pricedRecipe(g, cost);
  } catch (e) { console.log(`recipe prices: ${e instanceof Error ? e.message : e}`); }
  try { await pricePlayers(); } catch (e) { console.log(`player crafts: ${e instanceof Error ? e.message : e}`); }
  finally { recipesBusy = false; }
}

/** How many steps one round gets this server answers to (re-priced from the library): the rest wait for the next. */
const WARM_STEPS = Number(process.env.LIBRARY_WARM_STEPS ?? 20);
/**
 * The crafts players worked out that 2 or more of them opened (craftIndex.mjs `listed`), each priced as a recipe
 * grade is (recipePrices.mjs): from this server's checked answers to every one of its steps at today's prices, the
 * way the page adds a plan up (fillCore.mjs `cheapestWay`). A craft with a step this server has no answer to today
 * gets one re-priced from the library, a few a round; one it can't price has no cost today and keeps its last.
 */
async function pricePlayers() {
  const { pricesOf, divine, currency } = sheetToday();
  if (!pricesOf || !(divine > 0)) return;
  let warmed = 0;
  for (const c of index.listed()) {
    const now = await Promise.all(c.reqs.map((req) => todayAnswer(req).catch(() => null)));
    if (now.every(Boolean)) {
      try { index.priced(c.id, { ...cheapestWay(c.reqs.map((req) => ({ req })), (_st, i) => now[i], { sheet: currency ?? {}, quality: c.quality }), pricesOf, divine }); }
      catch { /* no way finishes at today's prices: no cost today */ }
      continue;
    }
    for (let i = 0; i < c.reqs.length && warmed < WARM_STEPS; i++) {
      if (now[i]) continue;
      warmed++;
      await ensureAnswer(c.reqs[i], undefined).catch(() => undefined);
    }
  }
}

/** Each recipe grade's craft code (recipes.json), so its opens count under the recipe (craftIndex.mjs `view`). */
const recipeCrafts = Object.fromEntries((recipeFile?.recipes ?? []).flatMap((r) => Object.entries(r?.grades ?? {})
  .filter(([, rec]) => typeof rec?.craft === 'string').map(([g, rec]) => [`${r.id}/${g}`, rec.craft])));

/** Where a request came from, as the front door saw it: Caddy puts the player's address last in X-Forwarded-For. */
const addressOf = (req) => String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean).at(-1) ?? req.socket.remoteAddress ?? '';

/** Which crafts' plans are checked and kept: src/lib/planSeed.ts `seedable`, which explains it (library.mjs). */
const seedableReq = (r) => seedableCraft(r);

const solveRequestOf = (body) => {
  let r;
  try { r = decode(body); } catch { return null; }
  return r && (r.kind === 'lab' || r.kind === 'item') ? r : null;
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const answer = req.method === 'GET' ? /^\/api\/solve\/([0-9a-f]{32})\/answer$/.exec(url.pathname) : null;
    if (answer) {
      const kept = await answers.get(answer[1]);
      if (!kept) { send(res, 404, { status: 'error', message: 'no such answer' }); return; }
      // As it is stored, gzipped: one file read, and the browser unzips it. A client that won't take gzip gets
      // it unzipped on the way. The key carries the prices and data, so an answer never changes under it.
      const head = { 'content-type': 'application/octet-stream', 'cache-control': 'private, max-age=3600', vary: 'accept-encoding' };
      const zipped = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
      res.writeHead(200, zipped ? { ...head, 'content-encoding': 'gzip', 'content-length': String(kept.note.bytes) } : head);
      await pipeline(createReadStream(kept.file), ...(zipped ? [] : [createGunzip()]), res).catch(() => undefined);
      return;
    }
    const drop = req.method === 'POST' ? /^\/api\/solve\/([0-9a-f]{32})\/drop$/.exec(url.pathname) : null;
    if (drop) {
      // A browser found this unchecked plan wrong (src/lib/checkAnswer.ts): nobody else is handed it. A checked
      // answer stays whatever is asked. Anyone may ask, so at worst a good unchecked plan is solved again.
      // Gone from the big plans too, read off the plan's own request before it goes (the fast cache's key is the
      // craft at today's prices; the big plans' is the craft alone).
      const was = await answers.get(drop[1]);
      const sentFor = was?.note?.unchecked === true ? await headOf(was.file).then((h) => solveRequestOf(tagged(h?.req ?? null)), () => null) : null;
      const dropped = await answers.dropUnchecked(drop[1]);
      if (dropped && sentFor) {
        const [own, ...others] = planKeys(sentFor, DATA_HASH);
        for (const k of new Set([own, others.at(-1) ?? own])) await bigPlans.remove(k);
      }
      if (dropped) console.log(`dropped unchecked: ${drop[1]}`);
      send(res, 200, { key: drop[1], dropped });
      return;
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/solve/')) {
      const key = url.pathname.slice('/api/solve/'.length);
      if (!/^[0-9a-f]{32}$/.test(key)) { send(res, 400, { status: 'error', message: 'bad key' }); return; }
      const st = await statusOf(key);
      send(res, st.status === 'unknown' ? 404 : 200, st.status === 'error' ? { key, status: 'unknown' } : st);
      return;
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/share/')) {
      const id = url.pathname.slice('/api/share/'.length);
      const at = await shares.zippedFile(id);
      if (!at) { send(res, 404, { status: 'error', message: 'no such plan' }); return; }
      // A plan never changes once shared: any cache may keep it. It goes out as it is stored, gzipped, straight from the
      // disk; only a client that won't take gzip gets it unpacked, on the way. Never held here: one can be 30 MB, 310 unzipped.
      const head = { 'content-type': 'application/json', 'cache-control': 'public, max-age=31536000, immutable', vary: 'accept-encoding' };
      const zipped = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
      res.writeHead(200, zipped ? { ...head, 'content-encoding': 'gzip', 'content-length': String(at.size) } : head);
      await pipeline(createReadStream(at.path), ...(zipped ? [] : [createGunzip()]), res).catch(() => undefined);
      return;
    }
    if ((req.method === 'GET' || req.method === 'HEAD') && (url.pathname === '/' || url.pathname === '/simple.html')) {
      // A shared plan's link (Caddy sends only those here): the page, its head naming the craft and its cost.
      const page = homePage();
      if (page === null) { send(res, 503, { status: 'error', message: 'no page built' }); return; }
      const id = url.searchParams.get('p') ?? '';
      const html = SHARE_ID.test(id) ? await sharePage(id) : page;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate' });
      res.end(req.method === 'HEAD' ? undefined : html);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/profit') {
      // The Profit crafts page (src/simple/profitShared.ts): the crafts players priced that pay, with their plans.
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(profit.list()));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/profit/price') {
      // A trade price a player typed on a plan's "Sell it?" card (src/simple/PriceCheck.tsx): kept on the shared price
      // list as their check, and with the plan's id the craft is listed when its plan costs less (read off the plan).
      let text = '';
      try { text = await bodyOf(req, 8192); } catch { send(res, 413, { status: 'error', message: 'too big' }); return; }
      const got = readListing(text, cleanSpec, SHARE_ID);
      if (!got) { send(res, 400, { status: 'error', message: 'not a price' }); return; }
      const address = addressOf(req);
      const summary = sellPrices.report(got.spec, got.price, { address, three: got.three ?? null, tiers: got.tiers ?? null });
      const r = got.share ? await profit.add(got.spec, got.price, got.share, { address }) : { ok: true, listed: false };
      send(res, 200, { summary, listed: r.ok && r.listed === true, ...(r.ok ? {} : { why: r.why }) });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/sellprice/many') {
      // The library's "Best profit" (src/simple/libraryProfit.ts): { specs: [...] } → { summaries: [...] }, one per
      // spec in its order, null where the list has no price (or the spec isn't one). A look-up only: nothing is kept.
      let text = '';
      try { text = await bodyOf(req, 1024 * 1024); } catch { send(res, 413, { status: 'error', message: 'too big' }); return; }
      const specs = readMany(text);
      if (!specs) { send(res, 400, { status: 'error', message: 'not a list of crafts' }); return; }
      send(res, 200, { summaries: specs.map((s) => (s ? sellPrices.look(s) : null)) });
      return;
    }
    if (req.method === 'POST' && (url.pathname === '/api/sellprice' || url.pathname === '/api/sellprice/report')) {
      // The shared price list (server/sellPrices.mjs). A look-up: { spec } → { summary }. A price check: { spec, price }
      // → { summary } after it. Who checked is a hash that changes daily, never kept as an address.
      const reporting = url.pathname.endsWith('/report');
      let text = '';
      try { text = await bodyOf(req, 8192); } catch { send(res, 413, { status: 'error', message: 'too big' }); return; }
      const check = readCheck(text, { withPrice: reporting });
      if (!check) { send(res, 400, { status: 'error', message: 'not a price check' }); return; }
      // The address Caddy saw (`addressOf`: the LAST entry). The first is whatever the browser sent, so reading it let
      // one player post as many "players" as they liked and set a craft's price past the outlier check (2026-12-02).
      // The User-Agent is the browser's word too, so it is not part of who checked (2026-12-03).
      const address = addressOf(req);
      const summary = reporting
        ? sellPrices.report(check.spec, check.price, { address })
        : sellPrices.look(check.spec);
      send(res, 200, { summary });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/ref') {
      // A creator's link was opened (src/simple/creatorRef.ts): counted if the ref is listed. Always 204, so the
      // answer says nothing about which refs are.
      let text = '';
      try { text = await bodyOf(req, 512); } catch { /* too big: not counted */ }
      // The address and User-Agent only feed the day's salted hash and the bot check (creatorVisits.mjs); neither is kept.
      visits.add(text, { address: addressOf(req), userAgent: String(req.headers['user-agent'] ?? '') });
      res.writeHead(204, { 'cache-control': 'no-store' });
      res.end();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/seen') {
      // A browser opened the site today (src/simple/visitId.ts). Always 204: the answer says nothing.
      let text = '';
      try { text = await bodyOf(req, 256); } catch { /* too big: not counted */ }
      // The address only feeds the day's salted cap on new ids and the User-Agent the bot check; neither is kept.
      returning.add(text, { address: addressOf(req), userAgent: String(req.headers['user-agent'] ?? '') });
      res.writeHead(204, { 'cache-control': 'no-store' });
      res.end();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/steps') {
      // How far a visit got (src/simple/visitSteps.ts). Always 204: the answer says nothing.
      let text = '';
      try { text = await bodyOf(req, 1024); } catch { /* too big: not counted */ }
      steps.add(text, { address: addressOf(req), userAgent: String(req.headers['user-agent'] ?? '') });
      res.writeHead(204, { 'cache-control': 'no-store' });
      res.end();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/failed') {
      // Words the page could not read (src/simple/failedText.ts). Always 204: the answer says nothing.
      let text = '';
      try { text = await bodyOf(req, 2048); } catch { /* too big: not kept */ }
      failed.add(text, { address: addressOf(req), userAgent: String(req.headers['user-agent'] ?? '') });
      res.writeHead(204, { 'cache-control': 'no-store' });
      res.end();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/errors') {
      // An error a visitor's page hit (src/lib/siteErrors.ts). Always 204: the answer says nothing.
      let text = '';
      try { text = await bodyOf(req, 1024); } catch { /* too big: not kept */ }
      errors.add(text, { address: addressOf(req), userAgent: String(req.headers['user-agent'] ?? '') });
      res.writeHead(204, { 'cache-control': 'no-store' });
      res.end();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/stats') {
      // The owner's page (stats.html): the report, for the right key only; the browser that asks is left out of it.
      // No key set, or the wrong one: the same plain 404 as any unknown address, so nobody can tell this is here.
      let o = null;
      try { o = JSON.parse(await bodyOf(req, 1024)); } catch { o = null; }
      if (!isOwnerKey(o?.key)) { send(res, 404, { status: 'error', message: 'not found' }); return; }
      returning.owner(o?.id);
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ ...returning.report(), steps: steps.report(returning.seen, returning.owners), failed: failed.report(), failedSince: failed.since(), errors: errors.report() }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/library') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ v: 1, prices: sheetToday().pricesOf, ...index.view(recipeCrafts) }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/library/seen') {
      let sent;
      try { sent = decode(await bodyOf(req, 2 * 1024 * 1024)); } catch { send(res, 400, { status: 'error', message: 'not a craft' }); return; }
      const status = index.seen(sent?.craft, sent?.reqs, { address: addressOf(req) });
      send(res, status === 'counted' || status === 'again' ? 200 : 400, { status });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/recipes') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ v: 1, prices: sheetToday().pricesOf, grades: recipes.table ?? {} }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/share') {
      let id;
      try {
        id = await shares.putStream(plainBody(req, MAX_SHARE_BODY), {
          maxPlain: MAX_SHARE_PLAIN,
          isPlan: (p) => isSharedPlan(p, (r) => !!r && typeof r === 'object' && (r.kind === 'lab' || r.kind === 'item')),
        });
      } catch (e) {
        const big = e?.message === 'too big';
        if (big) console.log(`shared plan refused: over ${MAX_SHARE_BODY} bytes sent or ${MAX_SHARE_PLAIN} unzipped`);
        // What is left of the body is not read: the connection ends with the answer.
        res.setHeader('connection', 'close');
        send(res, big ? 413 : 400, { status: 'error', message: big ? 'too big' : 'not a plan' });
        return;
      }
      if (!id) { send(res, 507, { status: 'error', message: 'the store of shared plans is full' }); return; }
      send(res, 200, { id });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/solve/seed' && String(req.headers['content-type'] ?? '').startsWith(PLAN_TYPE)) {
      // Packed and gzipped: to disk as it arrives, its head read for the craft, the plan itself left to the checker.
      mkdirSync(join(WORK, 'uploads'), { recursive: true });
      const file = join(WORK, 'uploads', `${randomUUID()}.pack.gz`);
      try {
        try { await bodyToFile(req, file, MAX_PLAN_BODY); } catch { console.log(`plan refused: over ${MAX_PLAN_BODY} bytes, or cut off`); send(res, 413, { status: 'error', message: 'too big' }); return; }
        let head;
        try { head = await headOf(file); } catch { head = null; }
        const reqText = head && typeof head === 'object' ? tagged(head.req ?? null) : 'null';
        const solveReq = solveRequestOf(reqText);
        const whole = head && typeof head.answer === 'object' && head.answer !== null ? head.answer : null;
        if (!solveReq || (!whole && (!head.seed || typeof head.seed !== 'object'))) { send(res, 400, { status: 'error', message: 'not a plan' }); return; }
        if (!seedableReq(solveReq)) { send(res, 400, { status: 'error', message: 'this craft is not solved from a plan' }); return; }
        const key = keyOf(solveReq);
        if (whole) {
          // A big plan, kept unchecked (`UNCHECKED_MIN_STATES`); anything smaller is checked here, from its moves.
          const m = whole.markov;
          if (statesOf(whole) < UNCHECKED_MIN_STATES) { send(res, 400, { status: 'error', message: 'a plan this size is checked here: send its moves' }); return; }
          if (!m || m.bound !== 'exact' || m.feasible !== true || typeof m.expectedCost !== 'number' || !(m.expectedCost >= 0)) { send(res, 400, { status: 'error', message: 'not a finished plan' }); return; }
          // The prices it was solved at, as its page says (the sheet it was built with): a tab opened before a refresh solves
          // at the old ones. Kept as today's, its plan was called wrong by the next browser and dropped (2027-01-01).
          // One that doesn't say (a page from before then) is kept as an older one, which is always safe.
          const sheet = typeof head.prices === 'string' && /^[0-9a-f]{16}$/.test(head.prices) ? head.prices : 'unknown';
          const today = sheet === PRICE_HASH;
          const st = await statusOf(key);
          // A plan from older prices (`reprice`) gives way to one solved at today's.
          if ((st.status === 'done' && st.reprice !== true) || st.status === 'running' || checks.includes(key)) { send(res, 200, { key, used: false }); return; }
          const [own] = planKeys(solveReq, DATA_HASH);
          if (!today && (await bigPlans.get(own))?.prices === PRICE_HASH) { send(res, 200, { key, used: false }); return; }
          // What the sender's browser worked out from the whole answer (src/simple/planNote.ts): the recipe library's
          // costs read it (`todayAnswer`). Its word, as the cost is (the maintainer's call, 2026-12-16).
          const sentNote = noteOf(head.note);
          await answers.put(key, file, { bound: 'exact', expectedCost: m.expectedCost, unchecked: true, ...(today ? sentNote ?? {} : { reprice: true }) });
          // Kept for good too, to be re-costed or re-priced at later prices in the next player's browser (`bigPlans`).
          try { await bigPlans.put(own, sheet, file, sentNote ? { ...sentNote.carry, goals: sentNote.goals, bases: sentNote.bases } : undefined); } catch { /* the fast cache has it */ }
          console.log(`kept unchecked: ${key} (${statesOf(whole)} states or so)`);
          send(res, 202, { key, used: true, unchecked: true });
          return;
        }
        if (checks.includes(key)) { send(res, 200, { key, used: false }); return; }
        const st = await statusOf(key);
        if (st.status === 'done' || st.status === 'running') { send(res, 200, { key, used: false }); return; }
        const used = await startCheck(key, reqText, { file });
        send(res, used ? 202 : 200, { key, used });
      } finally { rmSync(file, { force: true }); }
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/solve/seed') {
      let sent;
      let text;
      // Too big to check is not kept: said in the log, so the maintainer sees which crafts the server can't take.
      try { text = await bodyOf(req, MAX_SEED_BODY); } catch { console.log(`plan refused: over ${MAX_SEED_BODY} bytes`); send(res, 413, { status: 'error', message: 'too big' }); return; }
      try { sent = JSON.parse(text); } catch { send(res, 400, { status: 'error', message: 'not a plan' }); return; }
      const solveReq = sent && typeof sent === 'object' ? solveRequestOf(JSON.stringify(sent.req ?? null)) : null;
      if (!solveReq || !sent.seed || typeof sent.seed !== 'object') { send(res, 400, { status: 'error', message: 'not a plan' }); return; }
      if (!seedableReq(solveReq)) { send(res, 400, { status: 'error', message: 'this craft is not solved from a plan' }); return; }
      const key = keyOf(solveReq);
      const seed = JSON.stringify(sent.seed);
      if (checks.includes(key)) { send(res, 200, { key, used: false }); return; }
      const st = await statusOf(key);
      if (st.status === 'done' || st.status === 'running') { send(res, 200, { key, used: false }); return; }
      // The line of checks is full, or another server has it: let go (the player who sent it has their answer).
      const used = await startCheck(key, JSON.stringify(sent.req), { json: seed });
      send(res, used ? 202 : 200, { key, used });
      return;
    }
    if (req.method === 'POST' && (url.pathname === '/api/solve' || url.pathname === '/api/solve/peek')) {
      const body = await bodyOf(req);
      const solveReq = solveRequestOf(body);
      if (!solveReq) { send(res, 400, { status: 'error', message: 'not a solve request' }); return; }
      const key = keyOf(solveReq);
      let st = await statusOf(key);
      // Not in the fast cache: the library's answer, served or re-priced (`fromLibrary`).
      if (st.status === 'unknown') st = (await fromLibrary(key, solveReq)) ?? st;
      // Never solved here. A failed check is no answer either: the browser solves it.
      const known = st.status === 'done' || st.status === 'running';
      send(res, 200, known ? st : { key, status: url.pathname === '/api/solve' ? 'busy' : 'unknown' });
      return;
    }
    send(res, 404, { status: 'error', message: 'not found' });
  } catch (e) {
    if (!res.headersSent) send(res, 500, { status: 'error', message: e instanceof Error ? e.message : String(e) });
  }
}).listen(PORT, () => console.log(`solve server on http://localhost:${PORT} (answers kept ${Math.round(TTL / 60_000)} min, in ${store.kind === 'redis' ? 'Redis' : 'files'})`));
store.sweep();
answers.sweep();
setInterval(() => { store.sweep(); answers.sweep(); }, Math.min(TTL, 10 * 60_000)).unref();
void recipeRound();
setInterval(() => { void recipeRound(); }, RECIPES_EVERY_MS).unref();

// The weekly Discord post of the library's top profit crafts (weeklyPost.mjs): only when the channel's webhook is set.
// The post is worked out by its own script, in its own process, against this server's own address.
if (process.env.DISCORD_PROFIT_WEBHOOK) {
  const WEEKLY_FILE = process.env.WEEKLY_POST_FILE ?? join(process.env.SHARE_DIR ?? join('server', '.shares'), 'weekly-post.json');
  const runWeekly = () => new Promise((resolve) => {
    execFile(process.execPath, [join('tools', 'discord', 'weeklyProfit.mjs')], {
      env: { ...process.env, API: `http://127.0.0.1:${PORT}` }, timeout: 10 * 60_000, maxBuffer: 4 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      // What the script says on the side (the message Discord made) goes to the log too.
      if (String(stderr ?? '').trim()) console.log(`weekly Discord post: ${String(stderr).trim().slice(0, 2000)}`);
      const last = String(stdout ?? '').trim().split('\n').pop() ?? '';
      resolve(err ? `failed: ${last || err.message}` : last);
    });
  });
  weeklyPoster({ file: WEEKLY_FILE, run: runWeekly, log: (m) => console.log(m) }).start();
}
