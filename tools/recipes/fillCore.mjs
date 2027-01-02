// The recipe library's costs (data/simple/recipes.json), filled by the maintainer from plans saved on the server.
// A grade's cost is the plan a player's browser worked out and shared: the page shows it exactly when the grade
// is opened (a share link), so the card's cost is that plan's, at the prices of the day it was saved. Pure: the
// fetch and the file write are fill.mjs's. Tested with saved fixtures, never the live site (fill.test.mjs).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode } from '../../server/json.mjs';
import { fromWhite, waysOf } from '../../src/simple/savedWays.ts';
import { carriedStep, endingsOf, spreadFrom, startsOf } from '../../src/simple/carry.ts';
import { askedQuality, finishItems, finishPrice } from '../../src/lib/finishItems.ts';
import { startOverCost } from '../../src/lib/newBase.ts';
import { basesOf } from '../../src/lib/qualityPlan.ts';
import { cheaperStage } from '../../src/simple/restartStep.ts';

/**
 * The game data the finish reads (finishItems.ts): each base's category and each mod's tags, read once from the
 * shipped patch when first asked.
 */
let finishData = null;
export function finishLookups() {
  if (!finishData) {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '../../data/patches/0.5.0');
    const bases = new Map(JSON.parse(readFileSync(join(dir, 'base_items.json'), 'utf8')).items.map((b) => [b.id, b.category]));
    const mods = JSON.parse(readFileSync(join(dir, 'mods.json'), 'utf8')).mods;
    const tags = new Map(mods.map((m) => [m.id, m.tags]));
    const words = new Map(mods.map((m) => [m.id, `${m.type}|${String(m.text ?? '').replace(/\d+(?:\.\d+)?/g, '#')}`]));
    const made = new Set(mods.filter((m) => m.source === 'essence' || m.source === 'perfect_essence').map((m) => m.id));
    finishData = {
      category: (id) => bases.get(id),
      tags: (id) => tags.get(id),
      words: (id) => words.get(id),
      essence: (id) => made.has(id),
    };
  }
  return finishData;
}

/**
 * The mods a way's item is wanted for, as the page's own list names them: a step also asks for a wanted mod's Essence copy
 * (essenceTwins.ts), and in "Anything except mods I don't want" for every mod left okay. Counted too, they chose another
 * catalyst than the page: a Life ring's quality read 0.3 div for 0.8 (2026-12-30).
 */
function wantedOf(reqs) {
  const look = finishLookups();
  const ids = [...new Set(reqs.flatMap((r) => (Array.isArray(r?.targets) ? r.targets.filter((t) => t?.okay !== true).map((t) => t?.modId).filter((id) => typeof id === 'string') : [])))];
  const rolled = new Set(ids.filter((id) => !look.essence(id)).map(look.words));
  return ids.filter((id) => !look.essence(id) || !rolled.has(look.words(id)));
}

/** The quality each start over of a way's steps already paid for (solve.ts `perBase`); a saved plan is anyone's text. */
function perBaseOf(reqs) {
  const p = reqs.find((r) => r?.kind === 'lab' && r.perBase)?.perBase;
  return p && typeof p.key === 'string' && num(p.n) && p.n > 0 ? { key: p.key, n: p.n } : undefined;
}

/**
 * What a way's item costs besides its mods at a sheet's prices (finishItems.ts: the runes it sockets, a Perfect Flux on a base that
 * grants a skill, its quality on every white base the plan uses): read off its first step from a white base, every step's targets.
 * `steps`: the way's solved steps, for the bases it starts over on; `locked`: the first is fracture first's step 0.
 * `quality`: the one the player typed, where it is not the usual one (finishItems.ts `askedQuality`).
 * Zero where nothing applies, or the way starts from a held item.
 */
export function finishOf(reqs, sheet, steps = [], locked = false, quality = undefined) {
  const first = reqs.find((r) => fromWhite(r));
  if (!first) return 0;
  const targets = wantedOf(reqs);
  // Every rune any step sockets (a rune socketed last is in a later step's request only): the first item's. A start over's own are in its step's cost (newBase.ts).
  const runes = [...new Set(reqs.flatMap((r) => (Array.isArray(r?.runes) ? r.runes.filter((id) => typeof id === 'string') : [])))];
  const items = finishItems({ baseId: first.from.baseId, level: first.from.level, maxQuality: num(first.maxQuality) ? first.maxQuality : undefined, targets, runes, steps, locked, quality,
    perBase: perBaseOf(reqs) },
    finishLookups(), sheet ?? {});
  return finishPrice(items, sheet ?? {});
}

/**
 * The quality a craft's code (src/simple/share.ts `encodeCraft`) asks for, where it is not the usual one (finishItems.ts
 * `askedQuality`). Undefined for one that names none, or that can't be read.
 */
export function typedQuality(code) {
  try {
    const w = JSON.parse(Buffer.from(String(code), 'base64url').toString('utf8'));
    if (!w || typeof w.q !== 'number' || typeof w.b !== 'string' || !Array.isArray(w.t)) return undefined;
    const targets = [...new Set(w.t.filter(Array.isArray).map((t) => t[0]).filter((m) => typeof m === 'string'))];
    return askedQuality({ baseId: w.b, baseName: typeof w.n === 'string' ? w.n : undefined, targets, typed: w.q }, finishLookups());
  } catch { return undefined; }
}

/** A saved plan's id (server/shares.mjs SHARE_ID). */
const SHARE_ID = /^[A-Za-z0-9_-]{22}$/;

/**
 * The plan a share link names (its `p` parameter) and the site to fetch it from; a bare id needs `site`.
 * Null when there is no plan id in it.
 */
export function shareOf(link, site) {
  const text = String(link ?? '').trim();
  if (SHARE_ID.test(text)) {
    if (!site) return null;
    try { return { origin: new URL(site).origin, id: text }; } catch { return null; }
  }
  let url;
  try { url = new URL(text); } catch { return null; }
  const id = url.searchParams.get('p');
  return id && SHARE_ID.test(id) ? { origin: url.origin, id } : null;
}

/**
 * The cheapest way a saved plan shows, added up as the page adds a way (SimpleApp `planTotal`): every step's
 * expected cost, the white base left out. The page saves its ways flattened, one after another (`waysOf`). A way is a floor
 * when a step is (bound 'lower'), a ceiling when a step is ('upper'); one that is both is no bound at all, and
 * is refused rather than written.
 *
 * Step 2 is carried from where step 1 really leaves the item (carry.ts `carriedStep`), as the page draws it
 * (SimpleApp `carryOver`), so this is the total the opened plan shows. `saved`: the plan's text, or the plan already read.
 */
export function planCost(saved, finishSheet = undefined) {
  const plan = typeof saved === 'string' ? decode(saved) : saved;
  if (!plan || plan.v !== 1 || !Array.isArray(plan.stages) || typeof plan.craft !== 'string') throw new Error('That is not a saved plan.');
  const divine = plan.rates?.divine;
  if (!(typeof divine === 'number' && divine > 0)) throw new Error('The plan has no divine rate to show its cost in.');
  const best = cheapestWay(plan.stages, undefined, undefined, finishSheet, typedQuality(plan.craft));
  return { ...best, pricesOf: typeof plan.asOf === 'string' ? plan.asOf.slice(0, 10) : '', divine, craft: plan.craft };
}

export { waysOf };
const itemOf = (req) => (req?.kind === 'item' ? req.item : req?.kind === 'lab' && req.from && 'item' in req.from ? req.from.item : undefined);
const modsOf = (item) => [...(item?.prefixes ?? []), ...(item?.suffixes ?? [])];
const fractured = (item) => modsOf(item).some((m) => m?.fractured === true);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Step 0 of fracture first at a price sheet's prices, as the page prices it (src/simple/fractureFirst.ts
 * `stepZeroPrices` + `stepZeroCost`, which a test holds this to): from the roll of the mod alone (`m`, exact, with
 * its table, or the server's note of where it ends: `carry.endings`), the first base, and the orbs. Its cost, first base included; null when it can't be priced.
 */
export function stepZeroCost(m, baseCost, sheet) {
  const price = (k) => (num(sheet?.[k]) && sheet[k] >= 0 ? sheet[k] : undefined);
  const p = { fracturing: price('fracturing'), annul: price('annul'), augment: price('augment'), regal: price('regal'), exalt: price('exalt') };
  if (Object.values(p).some((v) => v === undefined)) return null;
  if (!m?.feasible || m.bound !== 'exact' || !num(m.expectedCost) || !Array.isArray(m.nodes)) return null;
  const mods = (n) => (n.present?.length ?? 0) + (n.blocked?.length ?? 0) + (n.obstacles?.length ?? 0) + (n.junkPrefixes ?? 0) + (n.junkSuffixes ?? 0);
  const fill = (rarity, k0) => {
    let k = k0, c = 0;
    if (rarity === 'magic') { if (k < 2) { c += p.augment; k++; } c += p.regal; k++; }
    while (k < 4) { c += p.exalt; k++; }
    return c;
  };
  const goals = m.nodes.filter((n) => n.isGoal && (n.visitRate ?? 0) > 0);
  const total = goals.reduce((a, n) => a + (n.visitRate ?? 0), 0);
  // Every item the roll ends on; the drawn plan folds them into one that shows the mod alone (fractureFirst.ts `rollEnds`).
  const read = (m.routes ? endingsOf(m.routes) : m.carry?.endings) ?? [];
  const ends = read.length > 0 ? read.map((e) => ({ rarity: 'rare', k0: e.present.length + e.jp + e.js, w: e.prob }))
    : (total > 0 ? goals.map((n) => ({ n, w: (n.visitRate ?? 0) / total })) : m.nodes.filter((n) => n.isStart && n.isGoal).map((n) => ({ n, w: 1 })))
      .map(({ n, w }) => ({ rarity: n.rarity, k0: mods(n), w }));
  if (ends.length === 0) return null;
  let f = 0, success = 0, annulsOnSuccess = 0;
  for (const { rarity, k0, w } of ends) {
    const k = Math.max(4, k0);
    f += w * fill(rarity, k0);
    success += w / k;
    annulsOnSuccess += (w / k) * (k - 1);
  }
  const perAttempt = baseCost + m.expectedCost + f + p.fracturing;
  return perAttempt / success + (annulsOnSuccess / success) * p.annul;
}

/**
 * A saved plan's steps as the page shows them once opened: its ways, the cheapest one's cost and bound. Each
 * step's answer is `resultOf(stage, i)` (default the saved one; the server passes today's). Throws when no way
 * finishes, or the cheapest mixes a floor and a ceiling.
 *
 * The rules the page applies when it opens a saved plan (SimpleApp `run` with a preset), so the card's cost is
 * the one opening shows:
 *  - A step 2 able to start over (a rebuyable Lab step from the same item as a step 2 of its way) replaces that
 *    step 2 only where it is cheaper, and exact or a kept plan costed again (`cheaperStage`); the plan saves the replaced one too, after it.
 *  - Step 2 is carried from step 1's endings (carry.ts `carriedStep`, SimpleApp `carryOver`): from the answers'
 *    route tables where they have them, from the server's notes of them (`carry`) where it has only those.
 *  - Fracture first (a way from a white base holding a fractured mod later) counts its step 0 as the page does:
 *    the whole step, first base left out. As saved, that is step 0's saved answer, and only where the plan kept
 *    step 0's pricing (`zero`, savedFracture.ts: without it the page cannot show the way at the plan's prices).
 *    At today's prices (`today.sheet`, the price sheet's currency prices), step 0's answer is the roll of the mod
 *    alone, priced into the whole step here (`stepZeroCost`); one that can't be priced throws, as the page then
 *    shows the plan as saved.
 */
export function cheapestWay(stages, resultOf = (st) => st?.result, today = undefined, finishSheet = undefined, quality = undefined) {
  const { cost, bound } = cheapestShown(stages, resultOf, today, finishSheet, quality);
  return { cost, bound };
}

/**
 * The same choice as `cheapestWay`, with the answers that way shows, in order (`shown`: each step's answer as the
 * page draws it, step 2 carried), for a page that lists the plan's steps (src/best/planSummary.ts).
 */
export function cheapestShown(stages, resultOf = (st) => st?.result, today = undefined, finishSheet = undefined, quality = today?.quality) {
  let best = null;
  // Each way twice where its step 2 can start over: that choice is made on the solved costs alone, and with each start over at
  // what it really costs (trueRestart.ts) and every new base's quality counted, the one that never starts over can cost less
  // (restartStep.ts `withoutStartOver`), as the page weighs it.
  const fin = today?.sheet ?? finishSheet;
  for (const [way, stay] of waysOf(stages).flatMap((w) => (w.some(({ st }) => st?.req?.kind === 'item') && w.some(({ st }) => st?.req?.rebuyable === true) ? [[w, false], [w, true]] : [[w, false]]))) {
    const zero = fromWhite(way[0]?.st?.req) && way.slice(1).some(({ st }) => fractured(itemOf(st?.req))) ? way[0] : undefined;
    if (zero && !today && !zero.st?.zero) continue;
    const key = (item) => JSON.stringify(item);
    const held = new Set(way.filter(({ st }) => st?.req?.kind === 'item').map(({ st }) => key(st.req.item)));
    const alts = way.filter(({ st }) => st?.req?.kind === 'lab' && st.req.rebuyable === true && held.has(key(itemOf(st.req))));
    const shown = [];
    let zeroAt = -1;
    for (const x of way) {
      if (alts.includes(x)) continue;
      let r = resultOf(x.st, x.i);
      if (x === zero && today) {
        // The first base and its runes, as each one after it needs its own (src/lib/newBase.ts).
        const base = startOverCost(x.st.req, today.sheet);
        const cost = stepZeroCost(r?.markov, base, today.sheet);
        if (cost === null) throw new Error('Fracture first\'s step 0 has no price today.');
        r = { markov: { ...r.markov, expectedCost: cost - base } };
      }
      const alt = x.st?.req?.kind === 'item' ? alts.find((a) => key(itemOf(a.st.req)) === key(x.st.req.item)) : undefined;
      const a = alt ? resultOf(alt.st, alt.i) : undefined;
      // The page's own choice (restartStep.ts): a copy of it here missed the kept plans costed again, which the page takes since 2027-01-02.
      const takeAlt = !stay && !!a?.markov && cheaperStage(r?.markov ? r : { markov: { expectedCost: Infinity } }, a) === 'alt';
      if (x === zero) zeroAt = shown.length;
      shown.push(takeAlt ? a : r);
    }
    // Each step but the first carried, as the page draws them (SimpleApp `carryOver`): never from fracture first's step 0 (step 1
    // starts from the fractured Rare, not from where the roll ends). A rune socketed last has two such steps, the last one
    // starting where the middle one ends from where the first really leaves the item.
    let side = shown[0]?.markov;
    for (let i = 1; i < shown.length; i++) {
      const m1 = side;
      const m2 = shown[i]?.markov;
      side = m2;
      if (zeroAt === i - 1) continue;
      const carried = m1 && m2 && m2.applicable && m2.feasible ? carriedStep(m1, m2) : null;
      if (!carried) continue;
      // The bases it starts over on, counted from there too (`finishOf`), as the page's played-out crafts are (wholeBuys.ts `replayFrom`).
      const bases = carried.restart && { ...(m2.bases ?? basesOf(m2)), again: carried.restart.again };
      // How its cost spreads, as the page draws it: from there too, where both tables are at hand (a Best items page).
      const spread = carried.restart && m2.replay && m1.routes && m2.routes ? spreadFrom(m1, m2) : undefined;
      shown[i] = { ...shown[i], markov: { ...m2, expectedCost: carried.cost, ...(bases ? { bases } : {}), ...(spread ? { replay: { ...m2.replay, costPercentiles: spread } } : {}) } };
      if (i + 1 < shown.length) {
        const starts = m1.routes && m2.routes ? startsOf(m1.routes, m2.routes) : null;
        side = { bound: m2.bound, recosted: m2.recosted, routes: m2.routes, carry: m2.carry, flux: m2.flux, more: carried.cost - m2.expectedCost, ...(starts ? { starts } : {}) };
      }
    }
    let cost = 0;
    const bounds = new Set();
    for (const res of shown) {
      const m = res?.markov;
      if (!m || !m.applicable || !m.feasible || typeof m.expectedCost !== 'number' || !Number.isFinite(m.expectedCost)) { cost = Infinity; break; }
      cost += m.expectedCost;
      if (m.bound !== 'exact') bounds.add(m.bound);
    }
    if (!Number.isFinite(cost)) continue;
    // The runes, a Perfect Flux and the quality of every base used, at today's prices: as the page's total adds them.
    // `finishSheet` adds it to a plan read at its own prices (Profit crafts, server/solveServer.mjs: a row's cost is
    // what the player pays, Perfect Flux and Kolr's Hunt included).
    if (fin) cost += finishOf(way.map(({ st }) => st?.req), fin, shown.map((r) => r.markov), !!zero, quality);
    if (bounds.size > 1) throw new Error('A way in this plan has both a floor and a ceiling: its cost is no bound.');
    if (!best || cost < best.cost) best = { cost, bound: bounds.size ? [...bounds][0] : 'exact', shown };
  }
  if (!best) throw new Error('The plan has no way that finishes.');
  return best;
}

/** The recipes file with one recipe's grade set to `entry`; the input is left as it was. */
export function applyFill(file, recipeId, grade, entry) {
  if (!file.grades.some((g) => g.id === grade)) throw new Error(`No grade "${grade}": one of ${file.grades.map((g) => g.id).join(', ')}.`);
  if (!file.recipes.some((r) => r.id === recipeId)) throw new Error(`No recipe "${recipeId}".`);
  return {
    ...file,
    recipes: file.recipes.map((r) => (r.id === recipeId ? { ...r, grades: { ...r.grades, [grade]: { ...entry } } } : r)),
  };
}
