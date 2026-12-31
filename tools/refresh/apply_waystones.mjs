#!/usr/bin/env node
// Build the WAYSTONE data the Waystones guide draws from: which modifiers a waystone of each tier can roll,
// their side, exclusion family, in-game wording and the loot each one adds, plus each tier's picture.
// Written to its own file, data/waystones/waystones.json, so a waystone change never touches
// data/patches/0.5.0 (whose version keys every saved gear answer).
//
// STRUCTURE comes from RePoE (game version 0.5.5.10 on 2026-12-02), exactly as refresh.mjs reads gear:
// `mods_by_base.Waystones` groups the sixteen waystone tiers by their tags (map_key_low = tiers 1-5,
// map_key_medium = 6-10, map_key_high = 11-15, map_key_highest = 16), and each group lists the prefixes
// and suffixes it rolls, one tier each. Groups that roll the very same modifiers are merged into one
// BRACKET (tier 1 lacks `high_level_map` but rolls what tiers 2-5 roll). Only the `prefix` and `suffix`
// lists are read: the group's `unique`, `expedition_logbook` and other lists are not rolled by currency.
//
// LOOT is read off each modifier's own text: every waystone modifier grants "N% more Waystones found in
// Area" and exactly one of Item Rarity, Pack Size, Magic and Rare Monsters or Monster Effectiveness (checked
// here: a modifier granting none or two of those stops the build).
//
// No spawn weights are written: RePoE gives every waystone modifier 1 and poe2db publishes none, and the
// guide only counts modifiers, never weighs them.
//
// Usage: node tools/refresh/apply_waystones.mjs [repoeDir=tools/refresh/cache]
// Reads:  <repoeDir>/repoe_{mods,mods_by_base,base_items}.json
// Writes: data/waystones/waystones.json

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The tag that decides which modifiers a waystone tier rolls, and the tiers that carry it. */
export const BRACKET_TAGS = [
  ['map_key_low', [1, 2, 3, 4, 5]],
  ['map_key_medium', [6, 7, 8, 9, 10]],
  ['map_key_high', [11, 12, 13, 14, 15]],
  ['map_key_highest', [16]],
];

/** The loot kinds a waystone modifier grants, and the wording that names each. */
export const LOOT = [
  ['rarity', /^(\d+)% more Rarity of Items found in this Area$/],
  ['pack', /^(\d+)% more Pack size$/],
  ['monsters', /^(\d+)% more Magic and Rare Monsters$/],
  ['effectiveness', /^Monsters have (\d+)% more Effectiveness$/],
];
const WAYSTONES_FOUND = /^(\d+)% (?:more|increased) Waystones found in Area$/;

/**
 * A modifier's text as the game prints it: RePoE's `[Key|Shown]` markup reduced to the shown word, a range
 * kept as "(5–9)", one string per line.
 */
export function shownLines(text) {
  if (!text) return [];
  return text
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, '($1–$2)')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

/** The loot a modifier adds: its one kind and amount, and its Waystones found. */
export function lootOf(id, lines) {
  const kinds = [];
  let waystones = 0;
  for (const l of lines) {
    const w = WAYSTONES_FOUND.exec(l);
    if (w) { waystones = Number(w[1]); continue; }
    for (const [kind, re] of LOOT) {
      const m = re.exec(l);
      if (m) kinds.push({ kind, value: Number(m[1]) });
    }
  }
  if (kinds.length !== 1) throw new Error(`${id} grants ${kinds.length} loot kinds (${lines.join(' / ')}); expected exactly one`);
  return { ...kinds[0], waystones };
}

/** The waystone brackets and modifiers from RePoE's `mods_by_base.Waystones` and `mods`. */
export function buildWaystones(repoeMods, repoeByBase) {
  const groups = repoeByBase.Waystones;
  if (!groups) throw new Error('RePoE mods_by_base has no Waystones class: is the cache stale?');
  const mods = {};
  const brackets = [];
  for (const [tag, tiers] of BRACKET_TAGS) {
    const rows = Object.entries(groups).filter(([key]) => key.split(',').includes(tag));
    if (rows.length === 0) throw new Error(`no Waystones group carries ${tag}`);
    let pools = null;
    for (const [key, group] of rows) {
      const p = { prefixes: [], suffixes: [] };
      for (const side of ['prefix', 'suffix']) {
        for (const [type, tierMap] of Object.entries(group.mods?.[side] ?? {})) {
          const ids = Object.keys(tierMap);
          if (ids.length !== 1) throw new Error(`${type} has ${ids.length} tiers in ${key}; every waystone modifier has one`);
          const id = ids[0];
          const rm = repoeMods[id];
          if (!rm) throw new Error(`${id} is in mods_by_base but not in mods`);
          if (rm.domain !== 'area' || rm.generation_type !== side) throw new Error(`${id} is ${rm.domain}/${rm.generation_type}, not area/${side}`);
          (side === 'prefix' ? p.prefixes : p.suffixes).push(id);
          if (!mods[id]) {
            const lines = shownLines(rm.text);
            // A modifier's exclusion family is its RePoE group: the three ground modifiers share one.
            mods[id] = { id, type, side, family: rm.groups[0], lines, loot: lootOf(id, lines) };
          }
        }
      }
      p.prefixes.sort(); p.suffixes.sort();
      if (pools && JSON.stringify(pools) !== JSON.stringify(p)) {
        throw new Error(`the ${tag} groups roll different modifiers (${key}): the bracket must be split`);
      }
      pools = p;
    }
    brackets.push({ id: tag, tiers, prefixes: pools.prefixes, suffixes: pools.suffixes });
  }
  return { brackets, mods };
}

/** Each tier's picture, RePoE's own art path (`visual_identity.dds_file` as a .png). */
export function tierArt(repoeBases) {
  const art = {};
  for (const [meta, b] of Object.entries(repoeBases)) {
    const m = /^Metadata\/Items\/Maps\/MapKeyTier(\d+)$/.exec(meta);
    if (m && b.visual_identity?.dds_file) art[m[1]] = b.visual_identity.dds_file.replace(/\.dds$/, '.png');
  }
  return art;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const REPOE = process.argv[2] || join(ROOT, 'tools/refresh/cache');
  const load = (f) => JSON.parse(readFileSync(join(REPOE, f), 'utf8'));
  const { brackets, mods } = buildWaystones(load('repoe_mods.json'), load('repoe_mods_by_base.json'));
  const art = tierArt(load('repoe_base_items.json'));
  for (const b of brackets) for (const t of b.tiers) if (!art[t]) throw new Error(`no picture for waystone tier ${t}`);
  const out = {
    generated: '2026-12-02',
    source: 'RePoE-fork PoE2 dump, game version 0.5.5.10 (mods_by_base.Waystones, mods, base_items), read by tools/refresh/apply_waystones.mjs',
    limits: { prefixes: 3, suffixes: 3 },
    art,
    brackets,
    mods: Object.fromEntries(Object.entries(mods).sort(([a], [b]) => a.localeCompare(b))),
  };
  mkdirSync(join(ROOT, 'data/waystones'), { recursive: true });
  writeFileSync(join(ROOT, 'data/waystones/waystones.json'), JSON.stringify(out, null, 2) + '\n');
  for (const b of brackets) console.log(`  ${b.id.padEnd(16)} tiers ${b.tiers[0]}-${b.tiers.at(-1)}: ${b.prefixes.length} prefixes, ${b.suffixes.length} suffixes`);
  console.log(`  ${Object.keys(mods).length} modifiers`);
}
