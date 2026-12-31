// Profit crafts, from typed trade prices (the maintainer's call, 2026-12-18): a player works a craft out in the
// planner, looks it up on the trade site and types the cheapest price into the plan's "Sell it?" card
// (src/simple/PriceCheck.tsx). The price goes on the shared price list (sellPrices.mjs) like any check, and when the
// craft costs less to make than that price it is listed here, with its saved plan, for every player
// (src/simple/profitShared.ts, the Profit crafts page).
//
// The cost is never the player's word: it is read off the saved plan (fillCore.mjs `planCost`), and the plan must
// make the item the price is for (`planMakes`): from a white base of the spec's base, every mod of the spec aimed for
// at its tier or better. A plan that aims lower would cost less, and list the item as cheaper to make than it is.
//
// What is kept, per craft (the spec's one spelling, sellPrice.ts `specText`): the spec, the plan's id and craft code,
// its cost (the white base the link pays for included, `baseDivOf`) with its bound and price day, when it was listed.
// No player is kept. Each address may list LISTS_PER_DAY times a day (a daily-salted hash, as sellPrices.mjs, never
// the address). Wiped when the game data changes (a new patch). A craft that stops paying stays listed, its loss shown (the maintainer's call, 2026-12-07:
// never hide a row's loss); the page sorts it down.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { decode } from './json.mjs';
import { averagePrice, cleanThree, cleanTiers, specText } from '../src/lib/sellPrice.ts';
import { parsePrice } from '../src/lib/startingItem.ts';

export const LISTS_PER_DAY = 30;
export const MAX_LISTED = 2000;
/** A price sheet's day as the page writes it (`2026-12-07`). */
const PRICE_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Does this saved plan make the item `spec` prices? Its first step starts from a white base of the spec's base, and
 * every mod of the spec is aimed for, each time a step names it, at the spec's tier or better (display numbering,
 * 1 = best). And its last step, the one that finishes the item, is held to the spec's groups (`groupsKept`): a mod
 * the price is for on its own may not be "any 1 of" there, and a group ("any 2 of fire, cold, lightning") may not
 * need fewer. Either would let a plan for an easier, cheaper item list the dearer one as cheap to make.
 * `twinKey(modId)` names a mod by its words (craftIndex.mjs `twinKeys`), so a mod asked with its essence twin
 * (essenceTwins.ts) is still the one mod. That twin is held to the number the spec's tier asks (`floorAt`, `tierFloors`):
 * the page asks it only at a level that reaches it (`twinTier`), and a plan asking it lower is a plan for an easier item.
 */
export function planMakes(saved, spec, twinKey = () => undefined, floorAt = () => undefined) {
  try {
    const plan = typeof saved === 'string' ? decode(saved) : saved;
    const reqs = (plan?.stages ?? []).map((s) => s?.req).filter(Boolean);
    const first = reqs[0];
    if (!first || first.kind !== 'lab' || first.from?.baseId !== spec.base || 'item' in (first.from ?? {})) return false;
    const targets = reqs.flatMap((r) => (Array.isArray(r.targets) ? r.targets : []));
    const tiersFit = spec.mods.every(([modId, tier]) => {
      const asked = targets.filter((t) => t?.modId === modId).map((t) => t.tierDisplay);
      if (!(asked.length > 0 && asked.every((d) => Number.isInteger(d) && d >= 1 && d <= tier))) return false;
      // Its twin, wherever a step asks it: a number at least the one the spec's tier gives. Unreadable: refused.
      const words = twinKey(modId);
      const need = floorAt(modId, tier);
      return words === undefined || targets.every((t) => typeof t?.modId !== 'string' || t.modId === modId || twinKey(t.modId) !== words
        || (need !== undefined && (floorAt(t.modId, t.tierDisplay) ?? -Infinity) >= need));
    });
    const last = reqs[reqs.length - 1];
    return tiersFit && Array.isArray(last.targets) && groupsKept(last.targets, spec, (id) => twinKey(id) ?? id);
  } catch { return false; }
}

/**
 * `planMakes`'s floorAt from the game data's mods (data/patches/<patch>/mods.json): the lowest number a mod gives at a
 * tier, numbered as the page numbers them (src/lib/engineMap.ts `toEngineMod`: 1 = best, the data's last tier) and read
 * as essenceTwins.ts `twinTier` reads it (the low end of its first range; a Perfect Essence's or Alloy's fixed number
 * from its words). Undefined where there is none.
 */
export function tierFloors(modsFile) {
  const byId = new Map((Array.isArray(modsFile?.mods) ? modsFile.mods : []).filter((m) => typeof m?.id === 'string').map((m) => [m.id, m]));
  return (modId, display) => {
    const m = byId.get(modId);
    const tiers = Array.isArray(m?.tiers) ? m.tiers : [];
    if (!Number.isInteger(display) || display < 1 || display > tiers.length) return undefined;
    const r = tiers[tiers.length - display]?.ranges?.[0];
    if (Array.isArray(r) && r.length >= 2 && Number.isFinite(r[0]) && Number.isFinite(r[1])) return Math.min(Math.abs(r[0]), Math.abs(r[1]));
    if (m.source !== 'perfect_essence' || typeof m.text !== 'string' || m.text.includes('#')) return undefined;
    const fixed = /-?\d+(?:\.\d+)?/.exec(m.text);
    return fixed ? Number(fixed[0]) : undefined;
  };
}

/** A list of targets as groups of mods by their words: a target on its own is a group of one that needs it. */
function groupsOf(list, slotOf, needOf, key) {
  const groups = [];
  const bySlot = new Map();
  for (const t of list) {
    const slot = slotOf(t);
    let g = slot === undefined ? undefined : bySlot.get(slot);
    if (!g) {
      g = { keys: new Set(), need: 1 };
      groups.push(g);
      if (slot !== undefined) bySlot.set(slot, g);
    }
    g.keys.add(key(t));
    // A slot needs the most any of its mods says (optimizer slots.ts).
    g.need = Math.max(g.need, needOf(t));
  }
  // More than a group holds can't be had: it holds that many at most.
  for (const g of groups) g.need = Math.min(g.need, g.keys.size);
  return groups;
}

/**
 * Does a step's finished item hold what the spec asks, group by group? Each group of the spec (a mod on its own is
 * a group of one) is made sure of only by the step's groups that ask nothing outside it, each counted for what it
 * needs, never two that share a mod. Strict on purpose: a plan this can't read as the item is not listed, and the
 * page asks exactly the spec's groups.
 */
function groupsKept(stepTargets, spec, key) {
  const asked = groupsOf(stepTargets.filter((t) => t && typeof t.modId === 'string'),
    (t) => (Number.isInteger(t.slot) ? t.slot : undefined), (t) => (Number.isInteger(t.need) ? t.need : 1), (t) => key(t.modId));
  const wanted = groupsOf(spec.mods, ([, , slot]) => (slot === 0 ? undefined : slot), ([, , , need]) => need, ([modId]) => key(modId));
  return wanted.every((w) => {
    const used = new Set();
    let sure = 0;
    for (const g of asked) {
      if (![...g.keys].every((k) => w.keys.has(k)) || [...g.keys].some((k) => used.has(k))) continue;
      for (const k of g.keys) used.add(k);
      sure += g.need;
    }
    return sure >= w.need;
  });
}

/**
 * What the craft's link pays for its white base, in divine orbs (share.ts: the craft code is base64url JSON, its `bd`
 * the price box's text), and whether it is a craft from a white base of `baseId`. The plan's own cost leaves the first
 * base out (fillCore.mjs `cheapestWay`; the page adds it, SimpleApp `craftTotal`), and a link with no base price costs
 * it as free: every "profit" found that way on 2026-12-16 was a loss once the base was paid for. So no base price, no
 * listing. Null when it isn't such a craft.
 */
export function baseDivOf(code, baseId) {
  try {
    const w = JSON.parse(Buffer.from(String(code), 'base64url').toString('utf8'));
    if (!w || w.m !== 'w' || w.b !== baseId || typeof w.bd !== 'string' || w.bd.length > 40) return null;
    const div = parsePrice(w.bd);
    return div !== undefined && div > 0 && Number.isFinite(div) ? div : null;
  } catch { return null; }
}

/**
 * Does a new listing of a craft replace the one kept? A newer price day replaces an older; on the same day a plan that
 * says what the craft costs beats a floor ("at least"), and otherwise the cheaper plan stays (the same reasons
 * the earlier player-read list used, removed 2026-12-18).
 */
export function replaces(rec, old) {
  if (!old) return true;
  if (rec.pricesOf !== old.pricesOf) return rec.pricesOf > old.pricesOf;
  const floor = rec.bound === 'lower';
  if (floor !== (old.bound === 'lower')) return !floor;
  if (floor) return rec.cost > old.cost;
  return rec.cost < old.cost || (old.bound === 'upper' && rec.bound === 'exact' && rec.cost <= old.cost);
}

/**
 * Read a body `{ spec, price, tiers?, share? }`, `tiers` the ones the price was read at where they beat the spec's (the page
 * sends them only for a result at least half of the crafts reach), or `{ spec, three, share? }` from a page opened before
 * 2026-12-27, whose average is then the price (worked out here): the spec as `cleanSpec` reads it (passed in, so this file needs no TypeScript
 * beyond `specText`), a price in exalted orbs above zero, and the plan's share id when the page has one. Null otherwise.
 */
export function readListing(text, cleanSpec, shareId) {
  try {
    if (typeof text !== 'string' || text.length > 8192) return null;
    const o = JSON.parse(text);
    const spec = cleanSpec(o?.spec);
    if (!spec) return null;
    const three = o.three === undefined ? null : cleanThree(o.three, 1e12);
    if (o.three !== undefined && !three) return null;
    const price = three ? averagePrice(three) : o.price;
    if (typeof price !== 'number' || !Number.isFinite(price) || !(price > 0) || price > 1e12) return null;
    const tiers = o.tiers === undefined ? null : cleanTiers(o.tiers, spec);
    if (o.tiers !== undefined && (!tiers || three)) return null;
    if (o.share !== undefined && (typeof o.share !== 'string' || !shareId.test(o.share))) return null;
    return { spec, price, ...(three ? { three } : {}), ...(tiers ? { tiers } : {}), ...(o.share ? { share: o.share } : {}) };
  } catch { return null; }
}

export function profitListings({ file, dataHash, planCost, withPlan, twinKey = () => undefined, floorAt = () => undefined, now = () => Date.now(), delayMs = 5000 }) {
  /** spec key → { spec, share, craft, cost, bound, pricesOf, divine, at } */
  let listed = new Map();
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (saved?.data === dataHash && saved.listed && typeof saved.listed === 'object') listed = new Map(Object.entries(saved.listed));
    } catch { /* a fresh list */ }
  }
  const salts = new Map();
  const uses = new Map();
  let timer = null;
  const save = () => {
    timer = null;
    if (!file) return;
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify({ data: dataHash, listed: Object.fromEntries(listed) }));
      renameSync(`${file}.tmp`, file);
    } catch (e) { console.log(`profit listings not saved: ${e?.message ?? e}`); }
  };
  const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
  const keyOf = (spec) => createHash('sha256').update(specText(spec)).digest('base64url').slice(0, 22);
  /** One listing from this address today, or false past LISTS_PER_DAY. */
  const spend = (address) => {
    const day = dayOf(now());
    for (const d of salts.keys()) if (d !== day) salts.delete(d);
    if (!salts.has(day)) salts.set(day, randomBytes(16).toString('hex'));
    const who = createHash('sha256').update(`${salts.get(day)}|${address}`).digest('base64url').slice(0, 16);
    const k = `${day}|${who}`;
    for (const key of uses.keys()) if (!key.startsWith(day)) uses.delete(key);
    const n = uses.get(k) ?? 0;
    if (n >= LISTS_PER_DAY) return false;
    uses.set(k, n + 1);
    return true;
  };
  return {
    /**
     * A player typed a trade price for the craft their plan `share` makes. Listed when the plan makes that item and
     * costs less than the price (an "at least" cost can't say so). `{ ok, listed }`, or `{ ok: false, why }`.
     */
    async add(spec, price, share, { address = '' } = {}) {
      // A plan is costed at the item's usual quality (finishItems.ts): another one's cost isn't known here.
      if (spec.quality !== undefined) return { ok: false, why: 'quality' };
      const read = await withPlan(share, (plan) => {
        if (!plan) return { why: 'no plan' };
        if (!planMakes(plan, spec, twinKey, floorAt)) return { why: 'not this craft' };
        try { return { cost: planCost(plan) }; } catch { return { why: 'not a plan' }; }
      });
      const { cost } = read;
      if (!cost) return { ok: false, why: read.why };
      if (!(typeof cost.cost === 'number' && Number.isFinite(cost.cost) && cost.cost >= 0) || !cost.bound) return { ok: false, why: 'not a plan' };
      if (!PRICE_DAY.test(cost.pricesOf ?? '') || cost.pricesOf > dayOf(now())) return { ok: false, why: 'no price day' };
      const baseDiv = baseDivOf(cost.craft, spec.base);
      if (baseDiv === null || !(cost.divine > 0)) return { ok: false, why: 'no base price' };
      // The whole craft, as the page's cost card shows it: the plan with its finish, and the first white base.
      const whole = cost.cost + baseDiv * cost.divine;
      if (cost.bound === 'lower' || !(price > whole)) return { ok: true, listed: false };
      if (!spend(address)) return { ok: false, why: 'limit' };
      const key = keyOf(spec);
      const rec = { spec, share, craft: cost.craft, cost: whole, baseDiv, bound: cost.bound, pricesOf: cost.pricesOf, divine: cost.divine, at: now() };
      const old = listed.get(key);
      if (replaces(rec, old)) {
        listed.delete(key);
        if (listed.size >= MAX_LISTED) {
          let oldest = null; let oldestAt = Infinity;
          for (const [k, r] of listed) if (r.at < oldestAt) { oldestAt = r.at; oldest = k; }
          if (oldest !== null) listed.delete(oldest);
        }
        listed.set(key, rec);
        timer ??= setTimeout(save, delayMs);
      }
      return { ok: true, listed: true };
    },
    /** What the Profit crafts page lists, newest first. */
    list() {
      const crafts = [...listed.entries()].sort((a, b) => b[1].at - a[1].at).map(([id, r]) => ({
        id, spec: r.spec, share: r.share, craft: r.craft, at: r.at, baseDiv: r.baseDiv,
        cost: { cost: r.cost, bound: r.bound, pricesOf: r.pricesOf, divine: r.divine },
      }));
      return { crafts };
    },
    get size() { return listed.size; },
    flush() { if (timer) { clearTimeout(timer); save(); } },
  };
}
