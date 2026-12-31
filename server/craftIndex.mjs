// The craft library's own records (GET /api/library, POST /api/library/seen): which crafts from a white base players
// worked out, how many different players opened or solved each in the last 30 days, and what each cost day by day.
// The maintainer's calls, 2026-11-30 and 2026-12-01:
//
//  - A craft players worked out is listed once 2 or more DIFFERENT players opened or solved it in the last 30 days
//    (`MIN_PLAYERS`), and only where this server prices it from answers it proved (solveServer.mjs `pricePlayers`):
//    a one-off test never shows, and no cost is a browser's word. Never a held item: that one is the player's own.
//  - There are no accounts and nothing about a player is kept. A visit is told apart by a hash of the address it
//    came from, mixed with a secret that changes every day and is never written (`visitorOf`). Not the browser's
//    name: the User-Agent is whatever the browser sends, so with it in one machine could list its own craft by
//    sending two (2026-12-04, as the sell-price list since 2026-12-03). Only the counts per day are kept. So the count is close, not exact: a household on one connection counts once, a
//    player who changes address the same day counts twice, and a server restart starts the day's matching anew.
//  - A craft is the same craft whatever its price boxes say (`craftId`): base, item level, wanted mods and tiers,
//    runes, "anything is fine", the order asked, (since 2026-12-16) which costly orbs it leaves out, (since
//    2026-12-24) a base name whose catalyst quality goes past 20%, and (since 2026-12-30) a typed quality that is not
//    the item's usual one, which its cost counts. Its groups ("any 1 of") count by what is in them,
//    not by when each was made. Its last report's link and steps are what opening it uses.
//
// One JSON file on the library's volume, rewritten a few seconds after a change. Bounded: a craft nobody opened in
// 30 days is let go, and past MAX_CRAFTS the least opened go first.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { DEFAULT_MAX_QUALITY, maxQualityOf } from '../packages/engine/src/quality.ts';
import { typedQuality } from '../tools/recipes/fillCore.mjs';

/** Different players a craft needs in the window before it is listed. */
export const MIN_PLAYERS = 2;
/** The window opens and costs are read over, in days. */
export const WINDOW_DAYS = 30;
/** How many days of costs a craft keeps: a week back and today. */
export const HISTORY_DAYS = 8;
const MAX_CRAFTS = 5_000;
/** The most steps a report may hold: server/shares.mjs MAX_STAGES. */
const MAX_STAGES = 16;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const daysBefore = (date, n) => dayOf(Date.parse(`${date}T00:00:00Z`) - n * 86_400_000);

function fromBase64Url(s) {
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

/**
 * A link's wanted mods as text, in one order whatever order they were asked in. A group's number (row[2]: "any 1 of", a
 * total resistance) says only when the player made it, so the groups are numbered again by what is in them: two players
 * who made the same two groups in another order were two crafts until 2026-12-30, each short of the players it needs to
 * be listed, or two cards alike. A craft with one group, or none, keeps the id it had.
 */
function wantedText(rows) {
  const grouped = (r) => typeof r[2] === 'number' && r[2] > 0;
  const groups = new Map();
  for (const r of rows.filter(grouped)) groups.set(r[2], [...(groups.get(r[2]) ?? []), JSON.stringify([...r.slice(0, 2), ...r.slice(3)])]);
  const held = [...groups].map(([n, mods]) => ({ n, text: mods.sort().join() })).sort((a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : 0));
  const numbered = new Map(held.map(({ n }, i) => [n, i + 1]));
  return rows.map((r) => JSON.stringify(grouped(r) ? [r[0], r[1], numbered.get(r[2]), ...r.slice(3)] : r)).sort();
}

/**
 * A craft link's code (src/simple/share.ts `encodeCraft`) as the craft it is, the price and budget boxes left out:
 * `{ id, white }`, or null when it is not a craft. `id` is the same for every link to the same craft. `quality`: the one
 * typed, where it is not the usual one (finishItems.ts `askedQuality`), for its price.
 */
export function craftId(code) {
  if (typeof code !== 'string' || code.length === 0 || code.length > 20_000 || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
  let w;
  try { w = JSON.parse(fromBase64Url(code)); } catch { return null; }
  if (!w || typeof w !== 'object' || typeof w.b !== 'string' || !Array.isArray(w.t) || w.t.length === 0) return null;
  const targets = wantedText(w.t.filter(Array.isArray));
  const runes = Array.isArray(w.ru) ? w.ru.filter((r) => typeof r === 'string').sort() : [];
  // The craft form's options (src/simple/orbOptions.ts): leaving the Fracturing Orb or the Omen of Whittling out changes
  // the plan and can raise its cost, so it is another craft. Read as the page reads them (share.ts: anything but 0 is
  // weighed), and named only when one is left out: a link from before the options, solved with both weighed, keeps
  // the id it was listed under.
  const left = { ...(w.fr === 0 ? { fr: 0 } : {}), ...(w.wh === 0 ? { wh: 0 } : {}) };
  // The base's name (`n`) only where the plan reads it: a Breach Ring takes more catalyst quality than the other rings
  // (SimpleApp `qualityReq`), so its plan and cost are its own. Any other name keeps the id its kind had without one.
  const quality = typeof w.n === 'string' ? maxQualityOf(w.n) : DEFAULT_MAX_QUALITY;
  const raised = quality > DEFAULT_MAX_QUALITY ? { q: quality } : {};
  const mods = new Set(w.t.filter(Array.isArray).map((t) => t[0]).filter((m) => typeof m === 'string'));
  const asked = typedQuality(code);
  const same = { b: w.b, lv: w.lv, t: targets, ru: runes, sp: w.sp === 1 ? 1 : 0, o: w.o === 'p' || w.o === 's' ? w.o : 'a', ...left, ...raised, ...(asked ? { want: asked.want } : {}) };
  return { id: createHash('sha256').update(JSON.stringify(same)).digest('base64url').slice(0, 22), white: w.m === 'w', base: w.b, mods, ...(asked ? { quality: asked } : {}) };
}

/**
 * Do these steps belong to this craft? Every step from a white base starts from the craft's base, and every mod a
 * step aims for is one the craft wants, or the essence twin of one it wants (`twinKey`): so a report can't hang
 * another craft's steps (and cost) on a craft's card.
 *
 * The twin: the page asks for a wanted mod OR the essence mod that prints the same words (src/simple/essenceTwins.ts
 * `withTwins`), so a wand that wants "#% increased Spell Damage" sends steps aiming for the essence's mod too. Until
 * 2026-12-02 that read as another craft's steps, and every craft with such a mod (the Caster wand example among them)
 * was never counted in the library. `twinKey(modId)` names a mod by its words (solveServer.mjs `twinKeyOf`); without
 * one only the craft's own mods fit.
 */
export function stepsFit(c, reqs, twinKey = () => undefined) {
  const wantedKeys = new Set([...c.mods].map((m) => twinKey(m)).filter((k) => k !== undefined));
  const fits = (id) => c.mods.has(id) || (typeof id === 'string' && wantedKeys.has(twinKey(id)));
  return reqs.every((r) => (!fromWhite(r) || r.from.baseId === c.base)
    && (Array.isArray(r.targets) ? r.targets : []).every((t) => t && fits(t.modId)));
}

/**
 * `stepsFit`'s twinKey from the game data's mods (data/patches/<patch>/mods.json): a rolled or essence mod named by
 * its side and its words, as src/simple/essenceTwins.ts `twinOf` pairs them, and a Perfect Essence or Alloy mod that
 * prints like a rolled one by that rolled mod's key (`perfectTwinsOf`). Any other mod has none.
 */
export function twinKeys(modsFile) {
  const list = (Array.isArray(modsFile?.mods) ? modsFile.mods : []).filter((m) => typeof m?.id === 'string' && typeof m.text === 'string');
  // By side and words alone, not the id's base: a typed wand or staff ("Wands_fire") lists its rolled mods under the
  // shared pool's id ("Wands/WandMoreSpellDamage") and its essence mods under its own ("Wands_fire/Essence_…"), and a
  // craft's steps all aim at mods of the craft's one base anyway.
  // Numbers a mod fills in don't count: a bow rolls "Adds 1 to # Lightning Damage" and its Essence adds "Adds # to # Lightning
  // Damage", asked as one (2026-12-30: such a craft matched none of its own steps). No base rolls two mods this makes one.
  // The data words an Essence of the Infinite's three mods alike; the page names each for its attribute (attributeWords.ts).
  const words = (m) => m.text.replace('Strength, Dexterity or Intelligence', (all) => /(Strength|Dexterity|Intelligence)$/.exec(m.id)?.[1] ?? all);
  const keyOf = (m) => `${m.type}|${words(m).replace(/\d+(?:\.\d+)?/g, '#')}`;
  const keys = new Map();
  for (const m of list) if (m.source === 'normal' || m.source === 'essence') keys.set(m.id, keyOf(m));
  // A Perfect Essence's or an Alloy's mod (both `perfect_essence` here) that prints like a rolled mod, the
  // same words or the same words with its numbers filled in ("+2 to Level of all Spell Skills"), as essenceTwins.ts
  // `perfectTwinsOf` pairs them: the page asks either since 2026-12-20. Only when such a rolled mod exists, so a
  // Perfect Essence mod that prints like no rolled mod keeps no key.
  const rolled = new Set(list.filter((m) => m.source === 'normal').map(keyOf));
  for (const m of list) {
    if (m.source !== 'perfect_essence') continue;
    if (rolled.has(keyOf(m))) keys.set(m.id, keyOf(m));
  }
  return (id) => keys.get(id);
}

/** A step request starting from a white base (a Lab step whose `from` names a base, not an item). */
export const fromWhite = (req) => req?.kind === 'lab' && !!req.from && typeof req.from === 'object' && typeof req.from.baseId === 'string' && !('item' in req.from);

/**
 * Who asked, as a code that matches the same player within one day and nothing else: the address Caddy saw, mixed
 * with today's secret. The secret lives in memory only and is replaced each day, so a code can't be traced back.
 */
export function visitorOf(address, secret) {
  return createHash('sha256').update(secret).update('\n').update(String(address ?? '')).digest('base64url').slice(0, 22);
}

/**
 * The index. `file` is where it is kept (null: memory only, for tests); `now()` the clock; `isStep(req)` whether a
 * request is a step this server checks (library.mjs `seedableCraft`); `twinKey(modId)` a mod's words, so a wanted
 * mod's essence twin fits its craft (`stepsFit`).
 */
export function craftIndex(file, { now = () => Date.now(), isStep = () => true, twinKey = () => undefined, saveAfterMs = 5_000 } = {}) {
  let state = { v: 1, patch: null, resetAt: null, crafts: {}, recipes: {} };
  if (file && existsSync(file)) {
    try {
      const read = JSON.parse(readFileSync(file, 'utf8'));
      if (read && read.v === 1 && read.crafts && typeof read.crafts === 'object') state = { ...state, ...read, recipes: read.recipes ?? {} };
    } catch { /* unreadable: start empty */ }
    // A craft kept under an id its link no longer has (`craftId` told fewer crafts apart then) moves to today's,
    // or it would sit in the list twice; of two that are now one craft, the one opened more stays, as it is.
    const opened = (c) => Object.values(c?.days ?? {}).reduce((a, n) => a + n, 0);
    for (const [id, c] of Object.entries(state.crafts)) {
      const at = craftId(c?.code);
      if (!at || at.id === id) continue;
      delete state.crafts[id];
      // A typed quality's costs until 2026-12-30 were the usual quality's: it has none until it is priced again.
      const there = state.crafts[at.id];
      if (!there || opened(c) > opened(there)) state.crafts[at.id] = at.quality ? { ...c, costs: {} } : c;
    }
  }

  // Today's secret and the visits already counted today, in memory only.
  let day = dayOf(now());
  let secret = randomBytes(32);
  let counted = new Set();
  const rollDay = () => {
    const d = dayOf(now());
    if (d !== day) { day = d; secret = randomBytes(32); counted = new Set(); }
    return d;
  };

  let timer = null;
  let writing = Promise.resolve();
  function save() {
    if (!file || timer) return;
    timer = setTimeout(() => {
      timer = null;
      const text = JSON.stringify(state);
      const tmp = `${file}.${process.pid}.tmp`;
      writing = writing.then(() => writeFile(tmp, text)).then(() => rename(tmp, file)).catch(() => undefined);
    }, saveAfterMs);
    timer.unref?.();
  }

  /** Opens in the window ending today. */
  const opensOf = (days, today) => {
    const from = daysBefore(today, WINDOW_DAYS - 1);
    let n = 0;
    for (const [d, c] of Object.entries(days ?? {})) if (d >= from && d <= today) n += c;
    return n;
  };

  /** Let go of what the window no longer counts, and past MAX_CRAFTS, the least opened. */
  function trim(today) {
    const from = daysBefore(today, WINDOW_DAYS - 1);
    const keepCosts = daysBefore(today, HISTORY_DAYS + 7);
    for (const [id, c] of Object.entries(state.crafts)) {
      for (const d of Object.keys(c.days)) if (d < from) delete c.days[d];
      // Its newest cost is kept however old: the price sheet's day can lag (a refresh that failed), and a craft with
      // no cost at all would drop off the library (`view`).
      const newest = Object.keys(c.costs ?? {}).sort().at(-1);
      for (const d of Object.keys(c.costs ?? {})) if (d < keepCosts && d !== newest) delete c.costs[d];
      if (Object.keys(c.days).length === 0) delete state.crafts[id];
    }
    for (const r of Object.values(state.recipes)) for (const d of Object.keys(r)) if (d < keepCosts) delete r[d];
    const ids = Object.keys(state.crafts);
    if (ids.length > MAX_CRAFTS) {
      ids.sort((a, b) => opensOf(state.crafts[a].days, today) - opensOf(state.crafts[b].days, today));
      for (const id of ids.slice(0, ids.length - MAX_CRAFTS)) delete state.crafts[id];
    }
  }

  /** The last HISTORY_DAYS costs, oldest first. */
  const historyOf = (costs, today) => {
    const from = daysBefore(today, HISTORY_DAYS - 1);
    return Object.entries(costs ?? {}).filter(([d]) => d >= from && d <= today).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, c]) => ({ date, cost: c.cost, divine: c.divine }));
  };

  return {
    /**
     * A player opened or solved a craft. `code` is its link's craft code, `reqs` its steps' requests as the page asked
     * them; `from` where the request came from ({ address }), which only today's code is made of
     * (`visitorOf`). Returns why it was not counted, or 'counted' / 'again' (this player already counted today).
     */
    seen(code, reqs, from = {}) {
      const c = craftId(code);
      if (!c) return 'not a craft';
      if (!c.white) return 'not from a white base';
      if (!Array.isArray(reqs) || reqs.length === 0 || reqs.length > MAX_STAGES) return 'no steps';
      if (!reqs.some(fromWhite) || !reqs.every((r) => r && typeof r === 'object' && isStep(r))) return 'not a craft from a white base';
      if (!stepsFit(c, reqs, twinKey)) return 'steps of another craft';
      const today = rollDay();
      const mark = `${c.id}:${visitorOf(from.address, secret)}`;
      const entry = state.crafts[c.id] ?? { first: today, days: {}, costs: {} };
      // The latest link and steps: what opening it from the library uses, and what the server prices.
      entry.code = code;
      entry.reqs = reqs;
      state.crafts[c.id] = entry;
      if (counted.has(mark)) { save(); return 'again'; }
      counted.add(mark);
      entry.days[today] = (entry.days[today] ?? 0) + 1;
      trim(today);
      save();
      return 'counted';
    },
    /** A craft's cost on a price sheet's day (`cost`: { cost, bound, pricesOf, divine }), for its history. */
    priced(id, cost) {
      const c = state.crafts[id];
      if (!c || !cost || !DATE.test(cost.pricesOf ?? '')) return;
      c.costs[cost.pricesOf] = { cost: cost.cost, bound: cost.bound, pricesOf: cost.pricesOf, divine: cost.divine };
      save();
    },
    /** A recipe grade's cost on its day ("recipe/grade" → cost), for its history. */
    pricedRecipe(gradeId, cost) {
      if (!cost || !DATE.test(cost.pricesOf ?? '')) return;
      (state.recipes[gradeId] ??= {})[cost.pricesOf] = { cost: cost.cost, bound: cost.bound, pricesOf: cost.pricesOf, divine: cost.divine };
      save();
    },
    /** The crafts with enough different players to be listed: { id, code, reqs, quality } (`craftId`'s, for its price). */
    listed() {
      const today = rollDay();
      return Object.entries(state.crafts).filter(([, c]) => opensOf(c.days, today) >= MIN_PLAYERS && c.code && Array.isArray(c.reqs))
        .map(([id, c]) => ({ id, code: c.code, reqs: c.reqs, quality: craftId(c.code)?.quality }));
    },
    /**
     * What the page is sent. `recipeCrafts` maps a recipe grade's id to its craft code (recipes.json), so its opens
     * are counted under the recipe and the craft is not listed twice. A player craft is listed with its latest cost
     * (it has none until priced), its opens in the window, the day it was first seen, and its costs this week.
     */
    view(recipeCrafts = {}) {
      const today = rollDay();
      const recipeIds = new Map();
      for (const [g, code] of Object.entries(recipeCrafts)) { const c = craftId(code); if (c) recipeIds.set(g, c.id); }
      const isRecipe = new Set(recipeIds.values());
      const crafts = [];
      for (const [id, c] of Object.entries(state.crafts)) {
        if (isRecipe.has(id)) continue;
        const opens = opensOf(c.days, today);
        const history = historyOf(c.costs, today);
        // Listed with its last cost even when that is older than the week the trend shows (an empty history): until
        // 2026-12-02 a price sheet more than a week old (the server's refresh failing, or a test on the repo's sheet)
        // emptied the whole players' list while the recipes kept showing their saved costs.
        const last = Object.values(c.costs ?? {}).sort((a, b) => (a.pricesOf < b.pricesOf ? -1 : 1)).at(-1);
        if (opens < MIN_PLAYERS || !last || !c.code) continue;
        crafts.push({ id, craft: c.code, cost: last, opens, first: c.first, history });
      }
      crafts.sort((a, b) => b.opens - a.opens);
      const recipes = {};
      for (const [g, id] of recipeIds) {
        recipes[g] = { opens: opensOf(state.crafts[id]?.days, today), history: historyOf(state.recipes[g], today) };
      }
      return { patch: state.patch, resetAt: state.resetAt, crafts: crafts.slice(0, 2_000), recipes };
    },
    /** The game patch this index belongs to, and when it last started over. */
    get patch() { return state.patch; },
    get resetAt() { return state.resetAt; },
    /** Start over for a new game patch: every craft and count let go, the day kept (`resetAt`). */
    reset(patch, at = dayOf(now())) {
      state = { v: 1, patch, resetAt: at, crafts: {}, recipes: {} };
      counted = new Set();
      save();
    },
    /** First start: remember the patch without starting over. */
    adopt(patch) { state.patch = patch; save(); },
    /** Write now (tests, shutdown). */
    async flush() {
      if (timer) { clearTimeout(timer); timer = null; }
      if (!file) return;
      const tmp = `${file}.${process.pid}.tmp`;
      await writing;
      await writeFile(tmp, JSON.stringify(state));
      await rename(tmp, file);
    },
  };
}

/**
 * A new game patch: every saved solve let go (the maintainer's call, 2026-12-01: old plans may no longer be right).
 * Empties each folder in `dirs` but the files named in `keep`. Shared links are not among them: they still open,
 * marked as from the old patch (the maintainer's call, the same day).
 */
export async function startOver(dirs, keep = []) {
  const { readdir, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  for (const dir of dirs) {
    let names;
    try { names = await readdir(dir); } catch { continue; }
    for (const n of names) if (!keep.includes(join(dir, n))) await rm(join(dir, n), { recursive: true, force: true });
  }
}
