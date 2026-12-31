// Add the Altered Collarbone's "otherworldly" modifiers (the Breach Genesis Tree desecrated mods) to the
// amulet, ring and belt bases, as DATA ONLY. Idempotent: every mod with `bone: 'altered'` is replaced.
//
// WHAT THE GAME SAYS. poe2db, Altered Collarbone (read 2026-11-16): "Desecrates a Rare Amulet, Ring or
// Belt with a chance for otherworldly modifiers", listing 4 amulet, 16 ring and 16 belt modifiers. In
// RePoE they are the `desecrated`-domain mods whose spawn list needs the `breach_desecration` tag — a tag
// no base carries, so only that bone can draw them — and the class each one fits is read the game's way:
// the first spawn-list entry whose tag the base carries, with `breach_desecration` added, decides.
//
// WHAT IS NOT KNOWN, and the weight we suggest instead. Neither poe2db nor any source found states the
// CHANCE that an Altered Collarbone's offer holds an otherworldly modifier, nor whether one replaces an
// ordinary offer or comes beside it. So the model is the plainest one the item text allows: an Altered
// Collarbone draws exactly as a Preserved Collarbone does (the base's normal and desecrated pools, three
// offers) with these mods ADDED to the draw, each at ALTERED_ASSUMED_WEIGHT, set so about ONE BONE IN FOUR
// offers any otherworldly mod on a ring: 1,700 each (1,350 until 2026-12-31, when a bone began to offer one desecrated
// modifier for certain, bone.ts: 1,350 would then give 21%). It is a JUDGEMENT, not data: the maintainer's call
// (2026-12-01) was to suggest a weight, and after trying 2,500 (an ordinary desecrated mod's
// DESECRATED_ASSUMED_WEIGHT, apply_pools.mjs: 40% on a ring, too high), 25% on a ring was chosen; not labelled on
// screen. What it gives at item level 82, per bone of three offers: any otherworldly mod ~25% on a ring, ~32%
// on a belt, ~7% on an amulet (4 mods only); one given mod ~1.7% on a ring, ~2.1% on a belt, ~1.6% on an
// amulet. Replace it once anyone measures the bone in game.
// Only the Altered Collarbone reaches these mods (`pools.altered`, which no other bone reads).
//
// Usage: node tools/refresh/apply_altered.mjs [repoeDir=tools/refresh/cache]
// Reads:  data/patches/0.5.0/{mods,base_items}.json, <repoeDir>/repoe_{mods,base_items}.json
// Writes: data/patches/0.5.0/{mods,base_items}.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shownRange } from './displayUnits.mjs';
import { cleanText } from './variants.mjs';
import { templateFixedRoll } from './modText.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPOE = process.argv[2] || join(ROOT, 'tools/refresh/cache');
const PATCH = join(ROOT, 'data/patches/0.5.0');
const load = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** The tag an Altered Collarbone's draw carries: no base has it, so only that bone reaches these mods. */
export const ALTERED_TAG = 'breach_desecration';
/** Our categories an Altered Collarbone desecrates ("a Rare Amulet, Ring or Belt"). */
/**
 * The tier weight each otherworldly mod is drawn at: ASSUMED, set so about one Altered Collarbone in four offers
 * one on a ring. See the header for why, and what it gives. Not data — replace it with a measurement when one exists.
 */
export const ALTERED_ASSUMED_WEIGHT = 1700;
export const ALTERED_CATEGORIES = new Set(['Amulets', 'Rings', 'Belts']);

/** The spawn weight a base gives a mod: the first entry whose tag the base carries (the game's rule). */
export const weightOn = (m, tags) => {
  for (const w of m.spawn_weights ?? []) if (tags.has(w.tag)) return w.weight;
  return 0;
};

/**
 * The otherworldly mods one base can take: `desecrated`-domain prefixes/suffixes that spawn once the
 * bone's tag is added and do NOT spawn without it.
 */
export function alteredFor(repoeMods, baseTags) {
  const withBone = new Set([...baseTags, ALTERED_TAG]);
  const out = [];
  for (const [rid, rm] of Object.entries(repoeMods)) {
    if (rm.domain !== 'desecrated' || (rm.generation_type !== 'prefix' && rm.generation_type !== 'suffix')) continue;
    if (weightOn(rm, withBone) <= 0 || weightOn(rm, baseTags) > 0) continue;
    out.push([rid, rm]);
  }
  return out;
}

function modFrom(baseId, rid, rm) {
  const stats = (rm.stats || []).filter((s) => !(s.min === 0 && s.max === 0));
  const tiers = [{
    name: rm.name || rid,
    ilvl: rm.required_level ?? 0,
    weight: ALTERED_ASSUMED_WEIGHT, // assumed — see the header
    ranges: stats.map((s) => shownRange(s.id, [s.min, s.max])),
    stats: stats.map((s) => s.id),
  }];
  return {
    id: `${baseId}/Altered_${rid.replace(/^GenesisTree/, '')}`,
    group: `Altered_${rm.type}`, field: `Altered_${rm.type}`, source: 'desecrated', bone: 'altered',
    type: rm.generation_type,
    categories: stats.map((s) => s.id),
    family: rm.groups?.[0] ?? rm.type,
    ...(rm.groups && rm.groups.length > 1 ? { families: rm.groups } : {}),
    tags: rm.implicit_tags || [],
    text: templateFixedRoll(cleanText(rm.text), tiers),
    tiers,
  };
}

export function build(repoeMods, repoeBaseItems, bases) {
  const tagsByName = new Map();
  for (const b of Object.values(repoeBaseItems)) {
    if (b.release_state === 'unreleased') continue;
    const t = tagsByName.get(b.name) ?? new Set();
    for (const tag of b.tags ?? []) t.add(tag);
    tagsByName.set(b.name, t);
  }
  const mods = [];
  const pools = new Map();
  for (const base of bases) {
    if (!ALTERED_CATEGORIES.has(base.category)) continue;
    const tags = new Set();
    for (const n of base.bases ?? []) for (const t of tagsByName.get(n) ?? []) tags.add(t);
    const pool = { prefixes: [], suffixes: [] };
    for (const [rid, rm] of alteredFor(repoeMods, tags)) {
      const mod = modFrom(base.id, rid, rm);
      mods.push(mod);
      (mod.type === 'prefix' ? pool.prefixes : pool.suffixes).push(mod.id);
    }
    pools.set(base.id, pool);
  }
  return { mods, pools };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const modsFile = load(join(PATCH, 'mods.json'));
  const basesFile = load(join(PATCH, 'base_items.json'));
  const { mods, pools } = build(load(join(REPOE, 'repoe_mods.json')), load(join(REPOE, 'repoe_base_items.json')), basesFile.items);
  modsFile.mods = [...modsFile.mods.filter((m) => m.bone !== 'altered'), ...mods];
  modsFile.count = modsFile.mods.length;
  basesFile.items = basesFile.items.map((b) => {
    const rest = { ...b.pools };
    delete rest.altered;
    const pool = pools.get(b.id);
    return { ...b, pools: pool && (pool.prefixes.length || pool.suffixes.length) ? { ...rest, altered: pool } : rest };
  });
  writeFileSync(join(PATCH, 'mods.json'), `${JSON.stringify(modsFile, null, 2)}\n`);
  writeFileSync(join(PATCH, 'base_items.json'), `${JSON.stringify(basesFile, null, 2)}\n`);
  console.log(`altered collarbone: ${mods.length} otherworldly mods`);
  for (const [id, p] of pools) console.log(`  ${id} ${p.prefixes.length}p/${p.suffixes.length}s`);
}
