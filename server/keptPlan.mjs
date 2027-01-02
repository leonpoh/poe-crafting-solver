import { libraryKey } from './library.mjs';

// Which plan a player's browser sent is a craft's own, or near enough to be costed again for it (`bigPlans`, solveServer.mjs).

/**
 * How far apart two prices of a new base may be for one's plan to be costed at the other's. Costed at the other, a plan
 * is at most that ratio dearer than the cheapest there, all else equal: a plan's cost is a straight line in the base's
 * price, so the cheapest plan's only rises with it, and never faster than the price itself.
 */
const NEAR_BASE = 1.25;
/**
 * …and only for a craft this big. A smaller one is solved afresh in the browser in about the time re-pricing it takes (an
 * amulet's part 1, 25,719 states: 13 s, 2027-01-02), and its answer is then exact, which the parts after it start from.
 */
const NEAR_BASE_MIN_STATES = 150_000;
/** Two prices of a base the same up to rounding. */
const sameBase = (a, b) => (a ?? 0) === (b ?? 0) || Math.abs((a ?? 0) - (b ?? 0)) <= 1e-9 * Math.max(Math.abs(a ?? 0), Math.abs(b ?? 0));
/** How far apart two prices of a base are, as a ratio of at least 1 (Infinity against a free one). */
const baseApart = (a, b) => (sameBase(a, b) ? 1 : a > 0 && b > 0 ? Math.max(a / b, b / a) : Infinity);

/**
 * Where a plan a browser sent is kept (`[0]`), and where else one as good may be (the rest), by craft. A new base's
 * price (`baseCost`) is in exalts, and moves with the divine (a price typed in divines) or with every price (a part 2
 * that starts over by redoing part 1): in the key as it is, a kept plan was never found again after a price refresh
 * (2027-01-01: 6 of an amulet's 9 parts). So it is keyed by its band, each `NEAR_BASE` wide; one within
 * that ratio is in the next band at the furthest. The last is the key such a plan had before.
 */
export function planKeys(req, data) {
  const cost = req?.baseCost;
  if (!(typeof cost === 'number' && Number.isFinite(cost) && cost > 0)) return [libraryKey(req, data)];
  const { baseCost: _b, ...craft } = req;
  void _b;
  const band = Math.floor(Math.log(cost) / Math.log(NEAR_BASE));
  return [...[band, band - 1, band + 1].map((baseBand) => libraryKey({ ...craft, baseBand }, data)), libraryKey(req, data)];
}

/**
 * The plan kept for this craft (`planKeys`): one at today's prices and this base's own price first (`today`), else the
 * one whose base cost nearest to it, which the browser costs again. Null when there is none near enough (`NEAR_BASE`).
 * `plans`: the store; `headOf(file)`: a kept plan's head; `data`, `prices`: the hashes of today's.
 */
export async function keptPlan(solveReq, plans, headOf, data, prices) {
  let best = null;
  for (const k of planKeys(solveReq, data)) {
    const kept = await plans.get(k);
    if (!kept) continue;
    let head;
    try { head = await headOf(kept.file); } catch { continue; }
    const m = head?.answer?.markov;
    if (!m || typeof m.expectedCost !== 'number' || !Number.isFinite(m.expectedCost)) continue;
    const apart = baseApart(head.req?.baseCost, solveReq.baseCost);
    // (A plan sent before plans said how many states their craft has was a big one.)
    if (apart > NEAR_BASE || (apart !== 1 && typeof head.states === 'number' && head.states < NEAR_BASE_MIN_STATES)) continue;
    const today = kept.prices === prices && apart === 1;
    if (!best || (today && !best.today) || (today === best.today && apart < best.apart)) best = { kept, m, today, apart };
    if (best.today) break;
  }
  return best;
}
