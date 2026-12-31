// The recipe library's costs at today's prices (GET /api/recipes; the maintainer's call, 2026-11-24: the library
// opens already solved, each card with a cost to sort by, re-priced after every price refresh).
//
// A grade's plan is the one saved for it (data/simple/recipes.json `share`, a plan in server/shares.mjs). Its steps'
// requests are exactly the ones the page asks when the grade is opened, so this server's checked answers for them
// (the fast cache, or the plan library at today's prices) are the answers the page would be served. A grade whose
// every step has one is priced from them, the way the page adds up a plan (tools/recipes/fillCore.mjs
// `cheapestWay`), at today's sheet. One that has not falls back to its saved plan's own cost and date; one with no
// saved plan, to the cost recorded in recipes.json, if any. Never a number this server did not prove or a player's
// saved plan did not show.
//
// WARMING: a step this server has no answer to yet is re-priced from the saved plan's own route table (a check
// with `reprice`, the same policy iteration that re-prices the library: never dearer than solving afresh). One at a
// time, in the background, so a player's check never waits behind more than one of them.
import { decode } from './json.mjs';
import { cheapestWay, planCost } from '../tools/recipes/fillCore.mjs';

/** Every grade of every recipe: its id ("recipe/grade"), its saved plan's id if any, and what the file records. */
export function recipeGrades(file) {
  const out = [];
  for (const r of Array.isArray(file?.recipes) ? file.recipes : []) {
    if (typeof r?.id !== 'string' || !r.grades || typeof r.grades !== 'object') continue;
    for (const [grade, rec] of Object.entries(r.grades)) {
      out.push({ id: `${r.id}/${grade}`, share: typeof rec?.share === 'string' ? rec.share : null, rec: rec ?? {} });
    }
  }
  return out;
}

/** A cost recorded in recipes.json (fill.mjs), or null unless it has all four fields. */
export function recordCost(rec) {
  const { cost, bound, pricesOf, divine } = rec ?? {};
  if (typeof cost !== 'number' || !Number.isFinite(cost) || !['exact', 'lower', 'upper'].includes(bound)) return null;
  if (typeof pricesOf !== 'string' || !(typeof divine === 'number' && divine > 0)) return null;
  return { cost, bound, pricesOf, divine };
}

/**
 * The pricer. `readShare(id)` is a saved plan's text or null; `lookup(req)` this server's checked answer at today's
 * prices (decoded) or null, with no side effect; `ensure(req, saved)` gets one, from the library or from `saved` (the
 * step's answer in the saved plan), and resolves when that has landed or failed; `today()` is the sheet's
 * `{ pricesOf, divine, currency }` (`currency`: the sheet's prices, which price fracture first's step 0). An
 * answer keeps the finished states of its plan (`nodes`, goals only) for that step 0 (fillCore.mjs `stepZeroCost`).
 */
export function recipePricer({ grades, readShare, lookup, ensure, today }) {
  /** A grade's saved plan, read once: its steps' requests and its own cost; null when it can't be read. */
  const saved = new Map();
  async function savedOf(g) {
    if (!g.share) return null;
    if (saved.has(g.id)) return saved.get(g.id);
    let entry = null;
    try {
      const text = await readShare(g.share);
      if (text) {
        const plan = decode(text);
        // With the item's runes, quality and Perfect Flux at today's prices, as the page adds them.
        const { craft: _c, ...cost } = planCost(text, today().currency);
        void _c;
        entry = { reqs: plan.stages.map((st) => st.req), cost };
      }
    } catch (e) {
      // A plan past what this server parses (`readShare` throws "too big") stays too big: priced from its record,
      // never read again. Parsing a few hundred MB of plan, twice, ran the server out of memory (2026-12-21).
      if (e instanceof Error && e.message === 'too big') { saved.set(g.id, null); return null; }
      entry = null;
    }
    // A plan that can't be read now may be readable later (a share saved after this server started).
    if (entry) saved.set(g.id, entry);
    return entry;
  }

  async function priceOne(g) {
    const s = await savedOf(g);
    if (!s) return recordCost(g.rec);
    const now = await Promise.all(s.reqs.map((req) => lookup(req).catch(() => null)));
    if (now.every(Boolean)) {
      try {
        const { pricesOf, divine, currency } = today();
        // Fracture first's step 0 is priced from the roll's answer with today's orbs, as the page does (`cheapestWay`).
        if (pricesOf && divine > 0) return { ...cheapestWay(s.reqs.map((req) => ({ req })), (_st, i) => now[i], { sheet: currency ?? {} }), pricesOf, divine };
      } catch { /* no finishing way at today's prices: the saved plan's cost stands */ }
    }
    return s.cost;
  }

  let table = null;
  let busy = false;
  return {
    /** The last table worked out: grade id → { cost, bound, pricesOf, divine }; null before the first. */
    get table() { return table; },
    /** Work every grade's cost out again from what this server holds now. */
    async refresh() {
      const next = {};
      for (const g of grades) {
        const c = await priceOne(g);
        if (c) next[g.id] = c;
      }
      table = next;
      return table;
    },
    /** Get this server an answer to every saved plan's step it has none to, one at a time. */
    async warm() {
      if (busy) return;
      busy = true;
      try {
        for (const g of grades) {
          const s = await savedOf(g);
          if (!s) continue;
          for (let i = 0; i < s.reqs.length; i++) {
            if (await lookup(s.reqs[i]).catch(() => null)) continue;
            // The saved answer's route table seeds the re-price; read again rather than held (megabytes a plan).
            let result;
            try { result = decode(await readShare(g.share)).stages[i]?.result; } catch { result = undefined; }
            await ensure(s.reqs[i], result).catch(() => undefined);
          }
        }
      } finally { busy = false; }
    },
  };
}
