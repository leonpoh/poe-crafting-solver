// Split out the amulet and ring bases that hold a different number of prefixes and suffixes.
// Idempotent: every row this script made is removed and rebuilt, and its names go back to the parent first.
//
// WHY: a Dusk Amulet reads "+1 Prefix Modifier allowed / -1 Suffix Modifier allowed" — it is a Rare with
// four prefixes and two suffixes. Thirteen released bases carry such an implicit (RePoE base_items.json,
// stats `local_maximum_prefixes_allowed_+` / `local_maximum_suffixes_allowed_+`):
//
//   Amulets: Dusk 4+2, Gloam 2+4, Penumbra 5+1, Tenebrous 1+5, Twisted and Lament 2+3,
//            Distorted and Portent 3+2, Absent 2+2.
//   Rings:   Dusk 4+2, Gloam 2+4, Penumbra 5+1, Tenebrous 1+5.
//
// Their POOL is the plain amulet's or ring's: they carry the same tags (`amulet,default`), and RePoE's
// mods_by_base lists them under that one variant. What differs is only the cap, and the cap changes every
// odd the planner prices (a 4th prefix slot, a side that fills after one mod). Before this step they sat in
// the Amulets and Rings rows, so a pasted Dusk Amulet was read as a 3+3 item.
//
// A row reuses its parent's mod ids and pools (normal, desecrated, essence) as they stand, so this runs
// after every step that builds those pools. Its `limits` is what the engine reads (`limitsOf`, item.ts).
//
// Usage: node tools/refresh/apply_limits.mjs [repoeDir=tools/refresh/cache]
// Reads:  data/patches/0.5.0/base_items.json, <repoeDir>/repoe_{mods,base_items}.json
// Writes: data/patches/0.5.0/base_items.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPOE = process.argv[2] || join(ROOT, 'tools/refresh/cache');
const FILE = join(ROOT, 'data/patches/0.5.0/base_items.json');
const load = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** Our category -> RePoE item class. Only these two classes carry slot-changing implicits (checked 2026-11-17). */
export const LIMIT_CLASSES = { Amulets: 'Amulet', Rings: 'Ring' };
const PREFIX_STAT = 'local_maximum_prefixes_allowed_+';
const SUFFIX_STAT = 'local_maximum_suffixes_allowed_+';
/** A gear Rare's own caps (DEFAULT_LIMITS, packages/engine/src/item.ts). */
const BASE = { prefixes: 3, suffixes: 3, crafted: 1 };

/** The ids this script owns: `Amulets_4p2s`. */
export const limitRowId = (category, limits) => `${category}_${limits.prefixes}p${limits.suffixes}s`;
const OWNED = /^(Amulets|Rings)_\dp\ds$/;

/** How far a base's implicits move each side's cap, or null when the base's entries disagree. */
export function slotShift(entries, repoeMods) {
  let shift = null;
  for (const e of entries) {
    let p = 0; let s = 0;
    for (const id of e.implicits ?? []) {
      for (const st of repoeMods[id]?.stats ?? []) {
        if (st.id === PREFIX_STAT) p += st.min;
        if (st.id === SUFFIX_STAT) s += st.min;
      }
    }
    if (shift && (shift.p !== p || shift.s !== s)) return null;
    shift = { p, s };
  }
  return shift ?? { p: 0, s: 0 };
}

/** The rebuilt base list: parents trimmed, one row per (category, cap) with its bases by drop level. */
export function applyLimits(items, repoeBases, repoeMods, warn = () => {}) {
  const out = items.filter((b) => !OWNED.test(b.id)).map((b) => ({ ...b }));
  // Undo an earlier run: a parent gets back every name its rows took.
  for (const row of items.filter((b) => OWNED.test(b.id))) {
    const parent = out.find((b) => b.id === row.category);
    if (parent) parent.bases = [...new Set([...parent.bases, ...row.bases])].sort();
  }
  for (const [category, cls] of Object.entries(LIMIT_CLASSES)) {
    const parent = out.find((b) => b.id === category);
    if (!parent) { warn(`no ${category} row to split`); continue; }
    const byName = new Map();
    for (const e of Object.values(repoeBases)) {
      if (e.item_class !== cls || e.release_state !== 'released') continue;
      byName.set(e.name, [...(byName.get(e.name) ?? []), e]);
    }
    const groups = new Map();
    const keep = [];
    for (const name of parent.bases) {
      const entries = byName.get(name) ?? [];
      const shift = entries.length ? slotShift(entries, repoeMods) : { p: 0, s: 0 };
      if (shift === null) { warn(`${name}: its RePoE entries give different slot counts — left in ${category}`); keep.push(name); continue; }
      if (shift.p === 0 && shift.s === 0) { keep.push(name); continue; }
      const limits = { prefixes: BASE.prefixes + shift.p, suffixes: BASE.suffixes + shift.s, crafted: BASE.crafted,
        // The same change on a Magic item, never below none (the game's glossary, "Changes to Allowed Modifier Count", client 1.0.1).
        magic: { prefixes: Math.max(0, 1 + shift.p), suffixes: Math.max(0, 1 + shift.s) } };
      const id = limitRowId(category, limits);
      const g = groups.get(id) ?? { limits, names: [] };
      g.names.push({ name, drop: Math.min(...entries.map((e) => e.drop_level ?? 0)) });
      groups.set(id, g);
    }
    parent.bases = keep;
    const rows = [];
    for (const [id, g] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      // Lowest drop level first: the one a player most likely holds, and the one the trade search names.
      const names = g.names.sort((a, b) => a.drop - b.drop || a.name.localeCompare(b.name)).map((n) => n.name);
      rows.push({ ...parent, id, name: names.join(', '), bases: names, limits: g.limits, pools: structuredClone(parent.pools) });
    }
    // Right after the parent, leaving every other row where the earlier steps put it (tablets are in play order).
    out.splice(out.indexOf(parent) + 1, 0, ...rows);
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = load(FILE);
  const warnings = [];
  const items = applyLimits(file.items, load(join(REPOE, 'repoe_base_items.json')), load(join(REPOE, 'repoe_mods.json')),
    (m) => warnings.push(m));
  const rows = items.filter((b) => OWNED.test(b.id));
  writeFileSync(FILE, JSON.stringify({ ...file, count: items.length, items }, null, 2) + '\n');
  console.log(`apply_limits: ${rows.length} rows`);
  for (const r of rows) console.log(`  ${r.id.padEnd(16)} ${r.limits.prefixes}+${r.limits.suffixes}  ${r.bases.join(', ')}`);
  for (const w of warnings) console.log(`  WARNING ${w}`);
}
