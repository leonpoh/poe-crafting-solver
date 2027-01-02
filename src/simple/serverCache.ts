// The simple page's caches: crafts solved in this tab (memo.ts), and the solve server's shared one
// (server/solveServer.mjs), spoken to in its own JSON (server/json.mjs).
import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import { MEMO_MS, solveMemo } from './memo.ts';
import { seedable, seedOf } from '../lib/planSeed.ts';
import { idbShelf, solveDisk } from './solveDisk.ts';
import { pack, unpack } from '../lib/pack.ts';
import { routeOnly } from './routeOnly.ts';
import type { CheckedAnswer } from '../lib/checkAnswer.ts';
import { checkInWorker, createSolver } from '../lib/engineClient.ts';
import { reportError } from '../lib/sentry.ts';
import { endingsOnce, nextTask } from './carry.ts';
import { overOnce } from './trueRestart.ts';
import { noteParts, sentNote } from './planNote.ts';
import { openResult, stillPacked, withFields } from '../lib/leanPlan.ts';

/** Did the solve leave this stage unfinished? */
export const unfinished = (r: SolveResult): boolean => r.markov.bound !== 'exact' || r.markov.stoppedEarly === true;

const INF = '__Infinity__';
const toServer = (v: unknown): string => JSON.stringify(v, (_k: string, x: unknown): unknown => (typeof x === 'number' && !Number.isFinite(x) ? (Number.isNaN(x) ? null : x > 0 ? INF : `-${INF}`) : x));
/** A tagged typed array from the server back to the array the route table holds. */
function typedFrom(tag: unknown, values: readonly unknown[]): Float64Array | Int32Array | Uint8Array | undefined {
  const nums = values.map((y) => (typeof y === 'number' ? y : NaN));
  if (tag === 'Float64Array') return Float64Array.from(nums);
  if (tag === 'Int32Array') return Int32Array.from(nums);
  if (tag === 'Uint8Array') return Uint8Array.from(nums);
  return undefined;
}
export const fromServer = (t: string): unknown => JSON.parse(t, (_k: string, x: unknown): unknown => {
  if (x === INF) return Infinity;
  if (x === `-${INF}`) return -Infinity;
  if (x !== null && typeof x === 'object' && '__typed' in x && 'v' in x && Array.isArray(x.v)) return typedFrom(x.__typed, x.v) ?? x;
  return x;
});

/** A whole answer for the server, route tables included: typed arrays tagged as server/json.mjs writes them. */
export const toServerWhole = (v: unknown): string => JSON.stringify(v, (_k: string, x: unknown): unknown => {
  if (typeof x === 'number' && !Number.isFinite(x)) return Number.isNaN(x) ? null : x > 0 ? INF : `-${INF}`;
  if (x instanceof Float64Array || x instanceof Int32Array || x instanceof Uint8Array) {
    return { __typed: x.constructor.name, v: Array.from(x, (y) => (Number.isFinite(y) ? y : Number.isNaN(y) ? null : y > 0 ? INF : `-${INF}`)) };
  }
  return x;
});

export interface ServerStatus {
  key: string; status: 'done' | 'running' | 'busy' | 'error' | 'unknown'; message?: string;
  /** With 'done': where the answer is (GET, packed and gzipped: src/lib/pack.ts), and what it is. */
  answer?: string; bound?: string; bytes?: number;
  /** A big plan the server keeps as its player's browser sent it: checked here before it is shown. */
  unchecked?: boolean;
  /**
   * A big plan solved at older prices (server/solveServer.mjs `bigPlans`): re-costed here at today's prices before
   * it is shown, as an upper bound (`recostAnswer`, checkAnswer.ts).
   */
  reprice?: boolean;
  /** The prices the server answers at (`PRICE_SHEET`): another sheet than this page's since a refresh it was open through. */
  prices?: string;
}

/**
 * A plan with at least this many states goes up whole, the plan's route and its costs, and is kept unchecked for
 * the next player's browser to check (src/lib/checkAnswer.ts); smaller ones would go up as their moves only, for the
 * server to check. Every plan since 2026-12-16 (0, the maintainer's call): the server checks none
 * (server/solveServer.mjs `MAX_JOBS`) and runs no solver.
 */
export const UNCHECKED_MIN_STATES = 0;

/**
 * The most states a plan solved at older prices is RE-PRICED here from (`repriceHere`). Past it, re-pricing from
 * the old plan was measured slower than solving afresh (a white Quarterstaff's step 2, 2026-11-30: fresh 44 min,
 * from its plan unfinished at 96 min: docs/engineering-notes.md), so such a plan stays re-costed ("at most").
 */
export const REPRICE_MAX_STATES = 150_000;
/** Crafts this tab is re-pricing, by request: one each. */
const repricing = new Set<string>();
/** Re-prices run one after another: a library page can look up several old plans at once. */
let repriceLine: Promise<unknown> = Promise.resolve();
/** How a re-price runs: a worker of its own (tests swap it). */
let repricer: () => { solve: (req: SolveRequest) => { promise: Promise<SolveResult> }; dispose: () => void } = createSolver;
/** Tests only: a re-pricer of their own, and when the re-prices started so far have ended. */
export const useRepricerForTests = (r: typeof repricer): void => { repricer = r; };
export const repricesSettled = (): Promise<unknown> => repriceLine;

/**
 * A plan another player solved at older prices, re-costed here (`serverLookup`), is RE-PRICED here too, in the
 * background (since 2026-12-16: the server re-prices nothing, `MAX_JOBS`): the solver starts from the plan's own
 * moves and improves any that today's prices make dearer until none is (policy iteration, exact: never dearer than
 * a fresh solve, and a fraction of a second on most crafts). The exact answer is kept in this browser and sent up,
 * so the next player is handed it at today's prices. What is on screen stays the re-costed plan. Best effort.
 */
export function repriceHere(req: SolveRequest, recostedAnswer: SolveResult, states = Infinity): Promise<SolveResult | null> {
  const routes = recostedAnswer.markov.routes;
  const id = toServer(req);
  // `states`: the whole craft's, which the re-price builds (its route-only cut holds fewer). Unknown is too many.
  if (!routes || !(states < REPRICE_MAX_STATES) || !seedable(req) || repricing.has(id)) return Promise.resolve(null);
  repricing.add(id);
  let s: ReturnType<typeof repricer> | null = null;
  const run = repriceLine.then(async (): Promise<SolveResult | null> => {
    try {
      s = repricer();
      const r = await s.solve({ ...req, seed: seedOf(routes), checkOnly: true, reprice: true }).promise;
      if (!r.markov.feasible || unfinished(r)) return null;
      await remember(req, r);
      await sendPlan(req, r);
      return r;
    } catch { return null; } finally {
      s?.dispose();
      repricing.delete(id);
    }
  });
  repriceLine = run.catch(() => undefined);
  return run;
}

/** How an answer from the server is checked here (src/lib/checkAnswer.ts, in a worker of its own). */
let checker: (req: SolveRequest, answer: SolveResult, recost?: boolean) => Promise<CheckedAnswer> = checkInWorker;
/** Tests only: a checker of their own. */
export const useCheckerForTests = (c: typeof checker): void => { checker = c; };

/**
 * Is this answer worth keeping in this browser? A finished one always. A bound ("at most X") too, when the
 * solve ran with no clock (`timed` false, the default: VITE_SOLVE_SECONDS unset): it is then what the same
 * craft solves to every time, so solving it again only costs the wait. Never one that stopped early, or a
 * bound reached against a clock, which a second try may finish.
 */
export const keptHere = (r: SolveResult, timed = SOLVE_TIMED): boolean =>
  r.markov.stoppedEarly !== true && (r.markov.bound === 'exact' || !timed);
const SOLVE_SECONDS = Number(import.meta.env.VITE_SOLVE_SECONDS);
const SOLVE_TIMED = Number.isFinite(SOLVE_SECONDS) && SOLVE_SECONDS > 0;

/** The answers in this tab that are a server's big plan re-costed here at today's prices (`serverLookup`). */
const recosted = new WeakSet<SolveResult>();

/**
 * Crafts solved in this tab, kept an hour (memo.ts), and no more than `MEMO_MOST_STATES` states between them: a step
 * of a twelve-mod amulet holds 228,000 (2026-12-16), each some hundreds of bytes on the wire and more on the heap.
 */
export const MEMO_MOST_STATES = 1_000_000;
// (Read loosely: an answer from the server or the disk is whatever was stored, and a malformed one weighs nothing.)
const statesOf = (r: SolveResult): number =>
  r.markov.routes?.keys.length ?? (r.markov.nodes as readonly unknown[] | undefined)?.length ?? 0;
const memo = solveMemo<SolveRequest, SolveResult>(toServer, (r) => keptHere(r), Date.now, MEMO_MS, statesOf, MEMO_MOST_STATES);
export const memoGet = (req: SolveRequest): SolveResult | null => memo.get(req);
export const memoSet = (req: SolveRequest, result: SolveResult): void => memo.set(req, result);

/** Crafts solved in this browser, kept on its disk across reloads and tabs (solveDisk.ts). */
let disk = solveDisk<SolveRequest, SolveResult>(idbShelf(), toServer, (r) => keptHere(r));
/** Tests only: a shelf of their own (a reload is a fresh tab memory over the same shelf). */
export const useShelfForTests = (d: typeof disk): void => { disk = d; };

/**
 * Big plans from older prices re-costed here (`serverLookup`), kept on this browser's disk too, apart from its own
 * answers: a reload or a new tab takes the re-costed plan back instead of fetching and re-costing it again (a minute
 * or more on a white Quarterstaff's step 2, 2026-12-18). Keyed like the answers (`SOLVE_VERSION`), so the next price
 * refresh clears them. With the craft's state count, to carry on re-pricing it (`repriceHere`).
 */
let recostShelf = solveDisk<SolveRequest, { result: SolveResult; states: number }>(idbShelf('poe2-recosted'), toServer, () => true);
/** Tests only: a shelf of their own for re-costed plans. */
export const useRecostShelfForTests = (d: typeof recostShelf): void => { recostShelf = d; };

/** A plan re-costed in this browser at today's prices (`recostShelf`), back in the tab as one; null when none. */
async function recostedHere(req: SolveRequest): Promise<SolveResult | null> {
  const kept = await recostShelf.get(req);
  const stored = kept?.result;
  if (!stored || typeof stored !== 'object' || !stored.markov || typeof stored.markov !== 'object') return null;
  const result = openResult(stored);
  recosted.add(result);
  memoSet(req, result);
  // The tab that re-costed it may have closed before its re-price ended: started again (once per tab).
  void repriceHere(req, result, typeof kept.states === 'number' ? kept.states : Infinity);
  return result;
}

/** An answer this tab or this browser already worked out, or null. */
export async function recall(req: SolveRequest): Promise<SolveResult | null> {
  const mine = memoGet(req);
  if (mine) return mine;
  const stored = await disk.get(req);
  const kept = stored && openResult(stored);
  if (kept) memoSet(req, kept);
  return kept;
}

/** Keep an answer solved here, in the tab and on this browser's disk. */
export async function remember(req: SolveRequest, result: SolveResult): Promise<void> {
  memoSet(req, result);
  await disk.set(req, stillPacked(result));
}

/**
 * The answer to a step without solving it: this browser's own first; the server's checked one when this
 * browser has none, or holds only a bound for a craft the server can prove exactly. `here` says whose it is.
 */
export async function lookUp(req: SolveRequest, wait = WAIT_MS): Promise<{ result: SolveResult; here: boolean } | null> {
  const mine = await recall(req);
  // A big plan re-costed here at today's prices is an "at most" too, but asking again only fetches the same plan
  // and re-costs it again (a minute or more on a white Quarterstaff's step 2): the tab's copy is the server's answer.
  if (mine && recosted.has(mine)) return { result: mine, here: false };
  if (mine && (!unfinished(mine) || !seedable(req))) return { result: mine, here: true };
  const again = await recostedHere(req);
  if (again) return { result: again, here: false };
  const theirs = await serverLookup(req, wait);
  if (theirs) return { result: theirs, here: false };
  return mine ? { result: mine, here: true } : null;
}

/**
 * The price sheet this page solves at, named as the server names its own (vite.config.ts). Said with every plan sent: a tab
 * opened before a price refresh sends plans at the old prices, and kept as today's they were called wrong and dropped (2027-01-01).
 */
const PRICE_SHEET = import.meta.env.VITE_PRICE_SHEET;

/**
 * A plan this tab solved goes up to the server (POST /api/solve/seed) for the next player. Every craft is solved in
 * the player's browser. Since 2026-12-16 the server checks no plan (server/solveServer.mjs `MAX_JOBS`): every plan
 * (`UNCHECKED_MIN_STATES`) is kept as sent, marked unchecked, and the next player's browser checks it before
 * showing it (`serverLookup`): nothing this tab sends is shown to anyone unchecked. Best effort: a failure is ignored.
 */
export async function sendPlan(req: SolveRequest, result: SolveResult, max = PLAN_BODY_MAX, uncheckedMin = UNCHECKED_MIN_STATES, prices = PRICE_SHEET): Promise<boolean> {
  const routes = result.markov.routes;
  // Every step the server can check one plan of, held steps included (`seedable`); only a finished answer, never
  // a bound, whose plan a check (which never improves a sent plan) would refuse.
  if (!routes || unfinished(result) || !seedable(req)) return false;
  try {
    // Packed and gzipped (src/lib/pack.ts): the moves as raw bytes, the state list in chunks. As JSON a held
    // Quarterstaff's step 2 (507,613 states, 2026-11-24) was ~15 MB and a bigger plan past the old 24 MB limit;
    // packed and gzipped it is a few megabytes.
    const { keys, act, actions, positions } = routes;
    const sentReq = JSON.parse(toServer(req)) as unknown;
    // Too big for the server to check: the whole plan goes up, cut to its route, without the drawn plan, which
    // the browser that checks it draws again from the route itself (checkAnswer.ts). The server keeps it for good,
    // and after a price change the next player re-costs it at that day's prices (`serverLookup`).
    // Since 2026-12-16 every plan goes up this way (`UNCHECKED_MIN_STATES` 0), with what only the whole answer here
    // can tell: how many states the craft has (`states`, which says whether a later re-price is worth it,
    // `repriceHere`) and the note the server keeps for the recipe library's costs (planNote.ts).
    // Each part in a turn of its own, and step 1's endings in many: all at once they froze the page for as long as
    // they took, while the player was clicking and scrolling (5 s on a white Greatsword's step 1, 2026-12-27).
    let sent: unknown = { req: sentReq, seed: { keys, act: Int32Array.from(act), actions, positions } };
    if (keys.length >= uncheckedMin) {
      const parts = noteParts(req);
      if (parts.endings) await endingsOnce(routes, () => true);
      if (parts.values) await overOnce(routes, () => true, nextTask);
      await nextTask();
      const answer = forChecking(result);
      await nextTask();
      const note = sentNote(req, result.markov);
      await nextTask();
      sent = { req: sentReq, answer, states: keys.length, note, ...(prices ? { prices } : {}) };
    }
    const body = await gzipped(pack(sent));
    // Past the server's limit (solveServer.mjs SOLVE_PLAN_MAX) it would be refused unread: not sent, not kept.
    if (!body || body.byteLength > max) return false;
    const res = await fetch('/api/solve/seed', { method: 'POST', headers: { 'content-type': PLAN_TYPE }, body });
    return res.ok;
  } catch { return false; }
}
/** An answer as it goes up unchecked: the route-only cut (routeOnly.ts), with no drawn plan. */
export function forChecking(result: SolveResult): SolveResult {
  const r = routeOnly(result);
  return { ...r, markov: withFields(r.markov, { nodes: [], edges: [] }) };
}

/** The biggest plan the server reads, in bytes, gzipped (solveServer.mjs `MAX_PLAN_BODY`, its default). */
export const PLAN_BODY_MAX = 256 * 1024 * 1024;
/** How the server knows a packed, gzipped plan (solveServer.mjs `PLAN_TYPE`). */
const PLAN_TYPE = 'application/x-poe2-plan+gzip';

/** Bytes gzipped by the browser itself (CompressionStream); null where it has none, and nothing is sent. */
async function gzipped(b: Uint8Array): Promise<ArrayBuffer | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const src = new Response(b as BodyInit).body;
  if (!src) return null;
  const out = src.pipeThrough(new CompressionStream('gzip'));
  return new Response(out).arrayBuffer();
}

/**
 * The server's checked answer for this craft, if another player's browser already solved it (POST
 * /api/solve/peek: a look-up, which never starts a solve from nothing, though it may re-price a plan the server
 * proved at older prices, which this waits for). null when there is none, or the server cannot be
 * reached within a few seconds: the craft is then solved in this browser.
 */
export async function serverLookup(req: SolveRequest, wait = WAIT_MS, prices = PRICE_SHEET): Promise<SolveResult | null> {
  try {
    const res = await fetchText('/api/solve/peek', { method: 'POST', headers: { 'content-type': 'application/json' }, body: toServer(req) });
    if (!res.ok) return null;
    let s = fromServer(res.text) as ServerStatus;
    // Being checked or re-priced (server/library.mjs: an answer from before the last price refresh, costed at
    // today's prices from its own plan): a fraction of a second as a rule, so it is worth a short wait.
    const until = Date.now() + wait;
    while (s.status === 'running' && Date.now() < until) {
      await new Promise((ok) => setTimeout(ok, POLL_MS));
      const again = await fetchText(`/api/solve/${encodeURIComponent(s.key)}`);
      if (!again.ok) return null;
      s = fromServer(again.text) as ServerStatus;
    }
    if (s.status !== 'done' || typeof s.answer !== 'string' || !s.answer.startsWith('/api/solve/')) return null;
    const got = await fetchAnswer(s.answer, answerWait(s.bytes));
    if (!got || unfinished(got.result)) return null;
    let result = got.result;
    // A big plan no server checked: checked here, and shown only as the check rebuilds it. A wrong one is
    // dropped from the server for everyone, and this step is solved here.
    // One solved at older prices is RE-COSTED here instead (the maintainer's call, 2026-11-30): its moves and odds
    // checked the same way, its costs worked out again at today's prices, and shown as an upper bound ("at most"),
    // since a cheaper plan may exist at these prices. A plan that will not re-cost is solved here, never dropped:
    // it was right on its day.
    if (got.unchecked || s.unchecked === true) {
      // …or at other prices than this page's: the server's were refreshed while this tab was open, and the plan, right at
      // those, is no reason to drop it for everyone.
      const recost = s.reprice === true || (prices !== undefined && s.prices !== undefined && s.prices !== prices);
      const c = await checker(req, result, recost).catch((): null => null);
      if (!c) return null;
      // A refused shared plan is a bug somewhere (the solve that sent it, or this check): reported, so it is seen.
      if (!c.ok && c.inconclusive !== true) reportError(new Error(`shared plan refused (${recost ? 're-cost' : 'check'}): ${c.reason}`), { tags: { origin: recost ? 'shared-plan-recost' : 'shared-plan-check' } });
      if (!c.ok && recost) return null;
      // A check that could not finish here (out of time on a slow device, a checker that crashed or never loaded)
      // found nothing wrong: solved here, and kept on the server for the next browser to check.
      if (!c.ok && c.inconclusive === true) return null;
      if (!c.ok) {
        void fetch(`/api/solve/${encodeURIComponent(s.key)}/drop`, { method: 'POST' }).catch(() => undefined);
        return null;
      }
      result = c.answer;
      if (recost) {
        recosted.add(result);
        void recostShelf.set(req, { result: stillPacked(result), states: got.states });
        void repriceHere(req, result, got.states);
      }
    }
    memoSet(req, result);
    return result;
  } catch { return null; }
}

/**
 * The answer itself: packed and gzipped by the server (the browser unzips it, Content-Encoding: gzip) and read
 * here (src/lib/pack.ts). null on anything that is not a solve's answer.
 */
async function fetchAnswer(url: string, ms: number): Promise<{ result: SolveResult; unchecked: boolean; states: number } | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) return null;
    const got = unpack(new Uint8Array(await res.arrayBuffer())) as { req?: unknown; answer?: SolveResult; markov?: unknown; states?: unknown } | null;
    if (!got || typeof got !== 'object') return null;
    // An unchecked plan is kept as it was sent: `{ req, answer }`.
    const unchecked = 'answer' in got && 'req' in got;
    const r = (unchecked ? got.answer : got) as SolveResult | null | undefined;
    if (!r || typeof r !== 'object' || !r.markov || typeof r.markov !== 'object') return null;
    // How many states the whole craft has: sent with the plan since 2026-12-16 (`sendPlan`). An answer the server
    // checked itself is whole, its table its size; an unchecked plan sent before then was a big one, cut to its route.
    const states = typeof got.states === 'number' && got.states >= 0 ? got.states : unchecked ? Infinity : r.markov.routes?.keys.length ?? Infinity;
    return { result: r, unchecked, states };
  } catch { return null; } finally { clearTimeout(t); }
}

/**
 * How long fetching an answer of `bytes` (gzipped) may take: the look-up's few seconds, plus a second for every
 * 250 KB — a slow connection's pace — so a big step comes down rather than being given up on and solved again
 * for an hour. Capped at ten minutes.
 */
export const answerWait = (bytes: number | undefined): number =>
  Math.min(10 * 60_000, FETCH_MS + (typeof bytes === 'number' && bytes > 0 ? Math.ceil(bytes / 250_000) * 1000 : 0));

/**
 * One request and its whole body, given up on after `ms`. The clock covers the body as well as the headers: it
 * used to be cleared once the headers were in, and each poll had none, so a server that stalled mid-answer held a
 * look-up, and with it the whole run and its share button, for good.
 */
async function fetchText(url: string, init: RequestInit = {}, ms = FETCH_MS): Promise<{ ok: boolean; text: string }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal });
    return res.ok ? { ok: true, text: await res.text() } : { ok: false, text: '' };
  } finally { clearTimeout(t); }
}

/** How long one request to the solve server may take, body included. */
const FETCH_MS = 5_000;
/** How long a page waits on a check or re-price already running on the server before solving it itself. */
const WAIT_MS = 15_000;
const POLL_MS = 400;
