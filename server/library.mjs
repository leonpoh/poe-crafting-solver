// The plan library: every answer this server has proved, kept on disk for good (SOLVE_LIBRARY, a volume), behind
// the fast cache (store.mjs). The fast cache keys an answer by the craft AND the price sheet, so each price
// refresh starts it empty; the library keys it by the craft and the game data only, and remembers which prices
// the answer was proved at.
//
// So when a craft is asked after a price refresh, the server neither waits for a browser nor solves from
// nothing: it RE-PRICES the plan it already has (solveJob.mjs, `reprice`). The plan's moves are costed at
// today's prices and policy iteration asks whether any move now does better; when none does, the old plan is
// proved optimal at the new prices, and when one does, iteration carries on from the plan until none does.
// Either way the answer carries the same certificate as a solve from nothing: a craft never costs more than
// it would solved afresh.
//
// One packed, gzipped file per craft (src/lib/pack.ts), whole route table included. Reading one touches it, and when the library outgrows SOLVE_LIBRARY_MAX the
// files read longest ago go first.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { copyFile, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip as gunzipCb } from 'node:zlib';

// zlib's async calls run on libuv's thread pool: unpacking a kept plan never holds up other players' look-ups.
const gunzip = promisify(gunzipCb);

const DATA = ['data/patches/0.5.0/mods.json', 'data/patches/0.5.0/base_items.json'];
const PRICES = 'data/patches/0.5.0/prices.json';

/** A hash of files' CONTENTS (a rebuild that rewrites a file unchanged changes nothing). */
export function contentHash(files) {
  const h = createHash('sha256');
  for (const f of files) { try { h.update(readFileSync(f)); } catch { h.update('-'); } }
  return h.digest('hex').slice(0, 16);
}
/**
 * A data change that left every kept answer, sell price and listing as good as it was: its hash → the one they are kept
 * under, so they don't start over. Only for a change that adds what nothing kept could ask for; the next change to the
 * data has a hash of its own and starts them over as ever.
 *  - 2026-12-26: 7 Bloodforged suffixes (checkAnswer.test.ts has the sword). A vial is only offered for a wanted Bloodforged modifier, and shields, foci and
 *    sceptres had none. A two-hand sword's Bloodvial goes from 3 results to 4: a plan kept for one plays odds the
 *    receiving browser's check finds wrong, and is dropped and solved again (src/lib/checkAnswer.ts).
 *  - 2026-12-27: the wording of 18 Time-Lost jewel modifiers (apply_radius_leads.mjs). No odds, tier or id moved.
 *  - 2026-12-30: the daggers' published weights (apply_poe2db_weights.mjs). Only a dagger's odds moved: its answers alone
 *    start over (`MOVED`).
 *  - 2026-12-30, patch 1.0.1 (apply_patch_notes.mjs): ring and amulet weights, the sceptres' new suffix, and the slots the
 *    slot-moving bases hold while Magic, so those start over (`MOVED`). The rest is names, tier values and two Essences nothing
 *    kept asked for. The orbs' best-tier rule came with it (`floorFor`): it only makes a stronger orb worse, so a kept plan is
 *    either still the cheapest or plays odds the browser's check finds wrong, and is dropped and solved again.
 *  - 2026-12-30: a belt's flask charge tiers in hundredths (displayUnits.mjs). Ranges only: no odds, tier or id moved.
 *  - 2026-12-31: weights found by POE2_HTC (known_weights.json, rune_weights.json, the Altered Collarbone's). Gloves, Crossbows
 *    and swords start over (`MOVED`); a rune's or an Altered Collarbone's odds move only plans that play one. The rules of a
 *    bone and of three essences changed with it: a plan that plays one has odds the browser's check finds wrong, and is
 *    dropped and solved again; one that plays none (a first step never plays a bone) still costs what it says.
 */
export const KEPT_AS = { 'f47949e71abd7f89': '397d280b11ac4851', 'b26a2b6b9e2c5426': '397d280b11ac4851', '2639376afaac11ea': '397d280b11ac4851', '872d8d71ed2fe743': '397d280b11ac4851', '15fae6ba5ab6903c': '397d280b11ac4851', 'b4ca334de16750d9': '397d280b11ac4851' };
/** The bases whose odds changed under a kept hash (`KEPT_AS`), and when: their crafts are keyed apart from the ones kept before. */
const JEWELLERY = [
  'Amulets', 'Amulets_1p5s', 'Amulets_2p2s', 'Amulets_2p3s', 'Amulets_2p4s', 'Amulets_3p2s', 'Amulets_4p2s', 'Amulets_5p1s',
  'Rings', 'Rings_1p5s', 'Rings_2p4s', 'Rings_4p2s', 'Rings_5p1s', 'Rings_genesis_caster', 'Rings_genesis_minion',
];
const REWEIGHED = ['Crossbows', 'Gloves_dex_int', 'Gloves_dex', 'Gloves_int', 'Gloves_str_dex', 'Gloves_str_int', 'Gloves_str', 'OneHand_Swords', 'TwoHand_Swords'];
const MOVED = { Daggers: '2026-12-30', ...Object.fromEntries(REWEIGHED.map((id) => [id, '2026-12-31'])), ...Object.fromEntries([...JEWELLERY, 'Sceptres'].map((id) => [id, '1.0.1'])) };
export const keptAs = (hash) => (Object.hasOwn(KEPT_AS, hash) ? KEPT_AS[hash] : hash);
export const dataHash = () => keptAs(contentHash(DATA));
export const priceHash = () => contentHash([PRICES]);

/** A craft's key in the library: the request without what only paces or seeds the solve, and the game data. */
export function libraryKey(req, data) {
  const craft = { ...req };
  for (const k of ['effort', 'playOut', 'seed', 'checkOnly', 'reprice']) delete craft[k];
  const base = req?.item?.baseId ?? req?.from?.item?.baseId ?? req?.from?.baseId;
  const moved = typeof base === 'string' && Object.hasOwn(MOVED, base) ? MOVED[base] : '';
  return createHash('sha256').update(JSON.stringify(craft)).update(data).update(moved).digest('hex').slice(0, 32);
}

/**
 * Which crafts the server checks, keeps and re-prices: src/lib/planSeed.ts `seedable`, the same rule
 * (cache.test.mjs holds them equal). Every white-base craft, rebuyable item and held step; not a held item
 * priced against starting fresh (`orFresh`), whose answer is the cheaper of two solves.
 */
export function seedableCraft(r) {
  if (!r || typeof r !== 'object') return false;
  if (r.kind === 'item') return true;
  if (r.kind !== 'lab') return false;
  if (r.rebuyable === true || !(r.from && typeof r.from === 'object' && 'item' in r.from)) return true;
  return r.orFresh !== true;
}

/**
 * The plan in a stored answer, as a seed for re-pricing it (planSeed.ts `SeedWire`): null when the answer kept
 * no route table or is not an exact plan. Read by the checker (solveJob.mjs), which unpacks the answer.
 */
export function seedOfResult(result) {
  const m = result?.markov;
  const t = m?.routes;
  if (!m || m.bound !== 'exact' || !t || !Array.isArray(t.keys) || !t.act || !Array.isArray(t.actions) || !Array.isArray(t.positions)) return null;
  return { keys: t.keys, act: Array.from(t.act), actions: t.actions, positions: t.positions };
}

/**
 * The library on disk: per craft, `<key>.pack.gz` (the whole answer, its whole route table included, packed and
 * gzipped: src/lib/pack.ts) and `<key>.prices` (the price sheet it was proved at). A library written before
 * 2026-11-25 holds `<key>.json.gz` (the prices, a line break, then the answer as server/json.mjs wrote it):
 * read once and rewritten in the new form (`legacy`).
 */
export function libraryStore(dir, { maxTotal = 4 * 1024 ** 3, legacy } = {}) {
  mkdirSync(dir, { recursive: true });
  const pack = (key) => join(dir, `${key}.pack.gz`);
  const prices = (key) => join(dir, `${key}.prices`);
  /** What carrying the answer needs (goals.mjs `carryNote`): its table is in the pack, too big to read for it. */
  const carryFile = (key) => join(dir, `${key}.carry.json`);
  const old = (key) => join(dir, `${key}.json.gz`);
  const KEY = /^[0-9a-f]{32}$/;
  const counted = (f) => f.endsWith('.pack.gz') || f.endsWith('.json.gz');
  let total = 0;
  for (const f of readdirSync(dir)) if (counted(f)) total += statSync(join(dir, f)).size;
  const tmp = (file) => `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  const sizeOf = (file) => { try { return statSync(file).size; } catch { return 0; } };

  /** Let the plans read longest ago go until the library fits again. */
  async function trim() {
    if (total <= maxTotal) return;
    const files = readdirSync(dir).filter(counted)
      .map((f) => { const s = statSync(join(dir, f)); return { f, at: s.mtimeMs, size: s.size }; })
      .sort((a, b) => a.at - b.at);
    for (const x of files) {
      if (total <= maxTotal) break;
      await rm(join(dir, x.f), { force: true });
      if (x.f.endsWith('.pack.gz')) {
        await rm(join(dir, x.f.replace(/\.pack\.gz$/, '.prices')), { force: true });
        await rm(join(dir, x.f.replace(/\.pack\.gz$/, '.carry.json')), { force: true });
      }
      total -= x.size;
    }
  }

  /** Keep a packed, gzipped answer file (copied), at the prices it was proved at, with its carry note if given. */
  async function put(key, sheet, from, carry) {
    if (!KEY.test(key) || /\n/.test(sheet)) return;
    const before = sizeOf(pack(key));
    const t = tmp(pack(key));
    await copyFile(from, t);
    await rename(t, pack(key));
    const p = tmp(prices(key));
    await writeFile(p, sheet);
    await rename(p, prices(key));
    if (carry && typeof carry === 'object') {
      const c = tmp(carryFile(key));
      await writeFile(c, JSON.stringify(carry));
      await rename(c, carryFile(key));
    } else await rm(carryFile(key), { force: true });
    total += sizeOf(pack(key)) - before;
    await trim();
  }

  return {
    /** The answer kept for a craft: the prices it was proved at, its file and its carry note; null when there is none. */
    async get(key) {
      if (!KEY.test(key)) return null;
      if (!existsSync(pack(key)) && existsSync(old(key)) && legacy) {
        // The old form, once: rewritten as a packed file and the old one let go.
        try {
          const text = (await gunzip(await readFile(old(key)))).toString('utf8');
          const nl = text.indexOf('\n');
          if (nl > 0) {
            const t = tmp(pack(key));
            await writeFile(t, await legacy(text.slice(nl + 1)));
            await put(key, text.slice(0, nl), t);
            await rm(t, { force: true });
          }
        } catch { /* unreadable: as good as none */ }
        total -= sizeOf(old(key));
        await rm(old(key), { force: true });
      }
      let sheet;
      try { sheet = await readFile(prices(key), 'utf8'); } catch { return null; }
      if (!existsSync(pack(key))) return null;
      const now = new Date();
      void utimes(pack(key), now, now).catch(() => undefined);
      let carry;
      try { carry = JSON.parse(await readFile(carryFile(key), 'utf8')); } catch { carry = undefined; }
      return { prices: sheet, file: pack(key), ...(carry && typeof carry === 'object' ? { carry } : {}) };
    },
    put,
    /** Let one craft's answer go (a big plan a player's browser found wrong: solveServer.mjs). */
    async remove(key) {
      if (!KEY.test(key)) return;
      total -= sizeOf(pack(key));
      await rm(pack(key), { force: true });
      await rm(prices(key), { force: true });
      await rm(carryFile(key), { force: true });
    },
    get total() { return total; },
  };
}
