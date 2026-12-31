// The rings and belts the Breach Genesis Tree grows, as rows of their own: "Rings · Genesis Tree caster",
// "Rings · Genesis Tree minion", and the same two for Belts. Idempotent: every row this script made, and every mod it added, is rebuilt.
//
// WHAT THE GAME SAYS. A ring grown on the Genesis Tree (a Signet Wombgift) with the caster nodes allocated
// ("Birthed Items can roll additional Caster-related Modifiers", poe2db The_Genesis_Tree, read 2026-12-17)
// can carry ordinary prefixes and suffixes that no other ring rolls: % increased Spell Damage, increased
// effect of Arcane Surge, Mana Cost Efficiency of Spells, spell critical chance and damage, spell area of
// effect... In the game's own files (RePoE, the 1.0 export) these are `item`-domain mods whose spawn list
// gives weight only to the tag `genesis_tree_caster` (or `genesis_tree_minion` for the minion set), a tag
// no base carries: the tree adds it to the item it grows. A player-run trade search shows them on rings as
// plain P1/S1 tiers (2026-12-17). Plain "% increased Spell Damage" otherwise rolls on amulets only.
//
// So a row here is the plain Rings row (same names, same pools) with the mods that spawn once the tree's
// tag is added (first spawn-list entry whose tag the item carries, the game's rule) and not without it.
//
// WHAT IS NOT KNOWN. (1) Their weights: RePoE and poe2db list 1 for every one of them, a placeholder. Each
// tier is set to GENESIS_ASSUMED_WEIGHT, 1,000, the weight this pipeline gives every new 1.0 tier nobody
// has published (apply_weights.mjs `default`), marked `weightSource: 'default'`, and the row is
// `assumedWeights`, so every plan on it says its odds are an estimate. (2) Whether a currency used after
// the tree keeps rolling the tree's mods: the plan ASSUMES the tree's tag stays on the item, as a tag the
// game adds to an item does. The page says both on screen (`genesis.*` in data/i18n/en.json).
//
// Usage: node tools/refresh/apply_genesis.mjs [repoeDir=tools/refresh/cache]
// Reads:  data/patches/0.5.0/{mods,base_items}.json, <repoeDir>/repoe_{mods,base_items}.json
// Writes: data/patches/0.5.0/{mods,base_items}.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shownRange } from './displayUnits.mjs';
import { cleanText } from './variants.mjs';
import { templateFixedRoll } from './modText.mjs';
import { weightOn } from './apply_altered.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPOE = process.argv[2] || join(ROOT, 'tools/refresh/cache');
const PATCH = join(ROOT, 'data/patches/0.5.0');
const load = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** The tree's themes this script makes a ring row for, and the tag each adds to the item it grows. */
export const GENESIS_THEMES = { caster: 'genesis_tree_caster', minion: 'genesis_tree_minion' };
/** The tier weight every Genesis Tree mod is drawn at: ASSUMED (see the header), not data. */
export const GENESIS_ASSUMED_WEIGHT = 1000;
/** The rows the tree grows items of, and a theme's row id: `Rings_genesis_caster`. Belts since 2026-12-18:
 *  top minion players wear tree-grown belts (+# to Level of all Minion Skills, minion life), the same tags. */
export const GENESIS_PARENTS = ['Rings', 'Belts'];
export const genesisRowId = (theme, parent = 'Rings') => `${parent}_genesis_${theme}`;
const OWNED = /^(?:Rings|Belts)_genesis_[a-z]+$/;

/**
 * The mods the tree's tag adds to an item with these tags: item-domain prefixes and suffixes that spawn
 * with the tag and not without it, grouped into one entry per mod type with its tiers by level.
 * Also returns any mod the tag would TAKE AWAY (spawns without it, not with it): the row assumes none.
 */
export function genesisFor(repoeMods, baseTags, tag) {
  const withTag = new Set([...baseTags, tag]);
  const groups = new Map();
  const removed = [];
  for (const [rid, rm] of Object.entries(repoeMods)) {
    if (rm.domain !== 'item' || (rm.generation_type !== 'prefix' && rm.generation_type !== 'suffix')) continue;
    const before = weightOn(rm, baseTags) > 0;
    const after = weightOn(rm, withTag) > 0;
    if (before && !after) removed.push(rid);
    if (!after || before) continue;
    const key = `${rm.generation_type}:${rm.type}`;
    groups.set(key, [...(groups.get(key) ?? []), [rid, rm]]);
  }
  return { groups: [...groups.values()], removed };
}

function modFrom(rowId, tiersOf) {
  tiersOf.sort(([, a], [, b]) => (a.required_level ?? 0) - (b.required_level ?? 0));
  const tiers = tiersOf.map(([rid, rm]) => {
    const stats = (rm.stats || []).filter((s) => !(s.min === 0 && s.max === 0));
    return {
      name: rm.name || rid,
      ilvl: rm.required_level ?? 0,
      weight: GENESIS_ASSUMED_WEIGHT, // assumed — see the header
      weightSource: 'default',
      ranges: stats.map((s) => shownRange(s.id, [s.min, s.max])),
      stats: stats.map((s) => s.id),
    };
  });
  const rep = tiersOf[0][1];
  return {
    id: `${rowId}/${rep.type}`,
    group: rep.type, field: rep.type, source: 'normal',
    type: rep.generation_type,
    categories: tiers[0].stats,
    family: rep.groups?.[0] ?? rep.type,
    ...(rep.groups && rep.groups.length > 1 ? { families: rep.groups } : {}),
    tags: rep.implicit_tags || [],
    text: templateFixedRoll(cleanText(rep.text), tiers),
    tiers,
  };
}

/** The rebuilt base list and mod list: earlier rows and mods dropped, one row per theme after each parent. */
export function applyGenesis(items, mods, repoeMods, repoeBaseItems, warn = () => {}) {
  const outItems = items.filter((b) => !OWNED.test(b.id));
  const outMods = mods.filter((m) => !OWNED.test(m.id.split('/')[0]));
  for (const parentId of GENESIS_PARENTS) {
    const parent = outItems.find((b) => b.id === parentId);
    if (!parent?.pools) { warn(`no ${parentId} row`); continue; }
    growOn(parent, outItems, outMods, repoeMods, repoeBaseItems, warn);
  }
  return { items: outItems, mods: outMods };
}

function growOn(parent, outItems, outMods, repoeMods, repoeBaseItems, warn) {
  const tags = new Set();
  for (const b of Object.values(repoeBaseItems)) {
    if (b.release_state === 'unreleased' || !(parent.bases ?? []).includes(b.name)) continue;
    for (const t of b.tags ?? []) tags.add(t);
  }
  const rows = [];
  for (const [theme, tag] of Object.entries(GENESIS_THEMES)) {
    const { groups, removed } = genesisFor(repoeMods, tags, tag);
    if (removed.length) warn(`${tag} takes away ${removed.join(', ')}: not modelled`);
    if (groups.length === 0) { warn(`${tag}: no mods`); continue; }
    const id = genesisRowId(theme, parent.id);
    const added = groups.map((g) => modFrom(id, g));
    outMods.push(...added);
    const normal = parent.pools.normal;
    rows.push({
      ...parent,
      id,
      name: `${parent.id} (Genesis Tree ${theme})`,
      genesis: theme,
      assumedWeights: true,
      pools: {
        ...parent.pools,
        normal: {
          prefixes: [...normal.prefixes, ...added.filter((m) => m.type === 'prefix').map((m) => m.id)],
          suffixes: [...normal.suffixes, ...added.filter((m) => m.type === 'suffix').map((m) => m.id)],
        },
      },
    });
  }
  const at = outItems.indexOf(parent) + 1;
  outItems.splice(at, 0, ...rows);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const modsFile = load(join(PATCH, 'mods.json'));
  const basesFile = load(join(PATCH, 'base_items.json'));
  const warnings = [];
  const { items, mods } = applyGenesis(basesFile.items, modsFile.mods,
    load(join(REPOE, 'repoe_mods.json')), load(join(REPOE, 'repoe_base_items.json')), (w) => warnings.push(w));
  modsFile.mods = mods;
  modsFile.count = mods.length;
  basesFile.items = items;
  if ('count' in basesFile) basesFile.count = items.length;
  writeFileSync(join(PATCH, 'mods.json'), `${JSON.stringify(modsFile, null, 2)}\n`);
  writeFileSync(join(PATCH, 'base_items.json'), `${JSON.stringify(basesFile, null, 2)}\n`);
  for (const b of items.filter((x) => OWNED.test(x.id))) {
    console.log(`${b.id}: +${b.pools.normal.prefixes.filter((m) => m.startsWith(b.id)).length}p/+${b.pools.normal.suffixes.filter((m) => m.startsWith(b.id)).length}s`);
  }
  for (const w of warnings) console.log(`  warning: ${w}`);
}
