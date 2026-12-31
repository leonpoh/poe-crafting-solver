#!/usr/bin/env node
// The Bloodforged modifiers a Bloodvial reforges a suffix into (1.0's Reforging Bench), as data.
// Idempotent: every mod with `blood` set is replaced, and every base's `pools.bloodforged`.
//
// WHERE THEY COME FROM. The game's Mods table (client 1.0.0.2.3, PyPoE export beside the 1.0 data,
// `mods_reforge.json`; since 2026-12-17 RePoE's public 1.0.0.5.2 `mods.json`, which carries them): the `Conquerors*` suffixes (70 at launch, 7 more found 2026-12-26), all named "of Blood", required level 65. Each carries
// its faction's tag (`conquerors_karui_mod` …), the same tag the Bloodvial's ConquerorsCurrencyTypes row names
// (data/reforge/forgemarks.json `bloodmarks[].tag`). Which base a mod fits is read the game's way: the first
// spawn-list entry whose tag the base carries decides (`weightOn`, apply_altered.mjs). Four mods spawn on
// nothing (every weight 0) and are left out.
//
// WHAT IS NOT KNOWN. Every spawn weight is 0 or 1, and RePoE/game spawn weights only say whether a mod CAN
// roll, never how often. So the planner draws them EVENLY, one in N: the maintainer's reading (2026-12-12:
// Bloodforged mods have one tier each and are equally likely), an ASSUMPTION, and each tier is marked
// `weightSource: 'default'` so a plan aiming for one says its odds are an estimate.
//
// Usage: node tools/refresh/apply_bloodforged.mjs [export dir|-] [repoeDir=tools/refresh/cache]
//        (the export dir holds mods_reforge.json; without one the mods come from <repoeDir>/repoe_mods.json)
// Reads:  data/patches/0.5.0/{mods,base_items}.json, data/reforge/forgemarks.json, <repoeDir>/repoe_base_items.json
// Writes: data/patches/0.5.0/{mods,base_items}.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shownRange } from './displayUnits.mjs';
import { cleanText } from './variants.mjs';
import { templateFixedRoll } from './modText.mjs';
import { weightOn } from './apply_altered.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PATCH = join(ROOT, 'data/patches/0.5.0');
const load = (path) => JSON.parse(readFileSync(path, 'utf8'));
/** The game's words for stats RePoE words wrongly, by stat id (data/reforge/words.json, from Exiled Exchange 2). */
const WORDS = load(join(ROOT, 'data/reforge/words.json')).words;

/** The tier weight every Bloodforged mod is drawn at: all equal, so the draw is even. ASSUMED (see the header). */
export const BLOODFORGED_WEIGHT = 1;

function modFrom(category, faction, rid, rm) {
  const stats = (rm.stats || []).filter((s) => !(s.min === 0 && s.max === 0));
  const tiers = [{
    name: rm.name || rid,
    ilvl: rm.required_level ?? 0,
    weight: BLOODFORGED_WEIGHT,
    weightSource: 'default', // even pick: assumed
    ranges: stats.map((s) => shownRange(s.id, [s.min, s.max])),
    stats: stats.map((s) => s.id),
  }];
  return {
    // Keyed by CATEGORY, not base: a mod is the same on every base of one category (the slot-moving amulets and
    // rings, every armour attribute row), so those bases share it and their pools stay equal.
    id: `${category}/Blood_${rid.replace(/^Conquerors/, '')}`,
    group: `Blood_${rm.type}`, field: `Blood_${rm.type}`, source: 'bloodforged', blood: faction,
    type: 'suffix',
    categories: stats.map((s) => s.id),
    family: rm.groups?.[0] ?? rm.type,
    ...(rm.groups && rm.groups.length > 1 ? { families: rm.groups } : {}),
    tags: rm.implicit_tags || [],
    // RePoE prints "Legacy of Legacy of &lt;Utility Flask&gt;" for the belt's Mageblood legacy: a one-stat mod whose
    // stat has the game's words in data/reforge/words.json takes those.
    text: (tiers[0].stats.length === 1 ? WORDS[tiers[0].stats[0]] : undefined) ?? templateFixedRoll(cleanText(rm.text), tiers),
    tiers,
  };
}

/**
 * Every base's Bloodforged pools, by faction: the suffixes carrying a Bloodvial's tag that the base can take, for each
 * Bloodvial its category takes (an amulet takes two: Rithva's and Sevira's).
 */
export function build(reforgeMods, repoeBaseItems, bases, bloodmarks) {
  const tagsByName = new Map();
  for (const b of Object.values(repoeBaseItems)) {
    if (b.release_state === 'unreleased') continue;
    const t = tagsByName.get(b.name) ?? new Set();
    for (const tag of b.tags ?? []) t.add(tag);
    tagsByName.set(b.name, t);
  }
  // "Energy Blade" is both a one-hand and a two-hand sword, so its name holds both kinds' tags: a name two categories
  // share says nothing of either while the row has others (the two-hand swords' own suffix was barred by it, 2026-12-26).
  const kindsOf = new Map();
  for (const b of bases) for (const n of b.bases ?? []) kindsOf.set(n, (kindsOf.get(n) ?? new Set()).add(b.category));
  const mods = [];
  const made = new Set();
  const pools = new Map();
  for (const base of bases) {
    const marks = bloodmarks.filter((m) => m.categories.includes(base.category));
    if (marks.length === 0) continue;
    const tags = new Set();
    const named = base.bases ?? [];
    const own = named.filter((n) => kindsOf.get(n).size === 1);
    for (const n of own.length ? own : named) for (const t of tagsByName.get(n) ?? []) tags.add(t);
    const byFaction = {};
    for (const mark of marks) {
      const suffixes = [];
      for (const [rid, rm] of Object.entries(reforgeMods)) {
        if (!(rm.implicit_tags ?? []).includes(mark.tag) || rm.generation_type !== 'suffix') continue;
        if (weightOn(rm, tags) <= 0) continue;
        // Two amulet mods carry both Rithva's and Sevira's tag: either vial makes them. One mod, in both pools,
        // its `blood` the first faction that makes it.
        const mod = modFrom(base.category, mark.faction, rid, rm);
        if (!made.has(mod.id)) { made.add(mod.id); mods.push(mod); }
        suffixes.push(mod.id);
      }
      if (suffixes.length) byFaction[mark.faction] = { prefixes: [], suffixes };
    }
    if (Object.keys(byFaction).length) pools.set(base.id, byFaction);
  }
  return { mods, pools };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = process.argv[2];
  const REPOE = process.argv[3] || join(ROOT, 'tools/refresh/cache');
  // Hosted RePoE carries the Conquerors mods itself since client 1.0.0.5.2 (domain `conquerors`), identical to the
  // PC export's; with no export dir (or '-') they are read from there.
  const reforge = dir && dir !== '-'
    ? Object.fromEntries(Object.entries(load(join(dir, 'mods_reforge.json')).mods)
      .filter(([id]) => id.startsWith('Conquerors')).map(([id, v]) => [id, v.repoe]))
    : Object.fromEntries(Object.entries(load(join(REPOE, 'repoe_mods.json')))
      .filter(([id]) => id.startsWith('Conquerors')));
  const modsFile = load(join(PATCH, 'mods.json'));
  const basesFile = load(join(PATCH, 'base_items.json'));
  const { bloodmarks } = load(join(ROOT, 'data/reforge/forgemarks.json'));
  const { mods, pools } = build(reforge, load(join(REPOE, 'repoe_base_items.json')), basesFile.items, bloodmarks);
  // One already there keeps its place, so a re-run changes only what is new.
  const fresh = new Map(mods.map((m) => [m.id, m]));
  const kept = modsFile.mods.flatMap((m) => {
    if (m.blood === undefined) return [m];
    const now = fresh.get(m.id);
    fresh.delete(m.id);
    return now ? [now] : [];
  });
  modsFile.mods = [...kept, ...fresh.values()];
  modsFile.count = modsFile.mods.length;
  basesFile.items = basesFile.items.map((b) => {
    const rest = { ...b.pools };
    delete rest.bloodforged;
    const pool = pools.get(b.id);
    return { ...b, pools: pool ? { ...rest, bloodforged: pool } : rest };
  });
  writeFileSync(join(PATCH, 'mods.json'), `${JSON.stringify(modsFile, null, 2)}\n`);
  writeFileSync(join(PATCH, 'base_items.json'), `${JSON.stringify(basesFile, null, 2)}\n`);
  console.log(`bloodforged: ${mods.length} mods`);
  for (const [id, p] of pools) console.log(`  ${id} ${Object.entries(p).map(([f, q]) => `${f} ${q.suffixes.length}`).join(', ')}`);
}
