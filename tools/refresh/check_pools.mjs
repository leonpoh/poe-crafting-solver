#!/usr/bin/env node
// Check every shipped base's NORMAL and DESECRATED pools against the game's own spawn rules (RePoE), so a patch
// that moves a tag (1.0 tagged traps `weapon`) shows up the day the data is refreshed, not when a player finds it.
//
// THE RULE. A mod rolls on a base when the FIRST entry of its `spawn_weights` whose tag the base carries has a
// weight above 0 (the rule refresh.mjs builds the normal pool with). The normal pool is compared tier for tier; the
// desecrated pool (built from poe2db by apply_pools.mjs) mod for mod, by side, family and boss. The boss is read the
// way the shipped data reads it: the boss tag in the mod's spawn list (a handful of mace, talisman, wand and dagger
// mods name another boss in their own name; the spawn tag is the one the data and the omens follow).
//
// Rows left out: tablets (their own pipeline), the Genesis Tree rings (the tree's mods on top of Rings, on purpose),
// jewels' desecrated pools (one family per mod, matched by count). Unique, Abyss-jewel, map and Altered Collarbone
// (`breach_desecration`) mods are not part of a base's pool.
//
// Usage: node tools/refresh/check_pools.mjs [repoeDir=tools/refresh/cache]   — prints one line per mismatch and
// exits 1 when there is any (run.sh runs it last, without failing the refresh on it).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = (p) => JSON.parse(readFileSync(p, 'utf8'));

/** Whether a mod's spawn list lets it roll on a base with these tags (first matching tag decides). */
export function spawnsOn(mod, tags) {
  for (const s of mod.spawn_weights || []) if (tags.includes(s.tag)) return s.weight > 0;
  return false;
}

const BOSS = /^(ulaman|amanamu|kurgal)_mod$/;
const NOT_A_POOL = /^(map|breach_desecration|heart_unique_jewel_(prefix|suffix)|watcher_abyss_suffix|kulemak_abyss_(special_)?prefix|historic_abyss_jewel_\d)$/;

export function checkPools(repoeMods, repoeBases, mods, bases) {
  const byId = new Map(mods.map((m) => [m.id, m]));
  const byName = new Map();
  for (const b of Object.values(repoeBases)) {
    if (b.domain !== 'item' && b.domain !== 'misc') continue;
    if (!byName.has(b.name)) byName.set(b.name, []);
    byName.get(b.name).push(b);
  }
  const rollable = Object.entries(repoeMods).filter(([, m]) => m.generation_type === 'prefix' || m.generation_type === 'suffix');
  const problems = [];
  for (const base of bases) {
    if (base.category === 'Tablets' || base.genesis) continue;
    const found = base.bases.flatMap((n) => byName.get(n) || []);
    const lost = base.bases.filter((n) => !byName.has(n));
    if (lost.length) problems.push(`${base.id}: bases not in the game data: ${lost.join(', ')}`);
    if (!found.length) continue;
    const tagSets = [...new Set(found.map((b) => JSON.stringify(b.tags.filter((t) => !t.endsWith('_basetype')).sort())))];
    const ours = (pool) => [...(base.pools[pool]?.prefixes || []), ...(base.pools[pool]?.suffixes || [])].map((id) => byId.get(id)).filter(Boolean);
    const normalTiers = ours('normal').reduce((n, m) => n + m.tiers.length, 0);
    for (const ts of tagSets) {
      const tags = JSON.parse(ts);
      const game = rollable.filter(([id, m]) => (m.domain === 'item' || m.domain === 'misc') && spawnsOn(m, tags)
        && !/^(Abyss|Unique|Conquerors|Crafted)/.test(id)).length;
      if (game !== normalTiers) problems.push(`${base.id} ${ts}: normal pool has ${normalTiers} tiers, the game data ${game}`);
    }
    const tags = JSON.parse(tagSets[0]);
    const gameDes = rollable.filter(([, m]) => m.domain === 'desecrated' && spawnsOn(m, tags)
      && !m.spawn_weights.some((s) => s.weight > 0 && NOT_A_POOL.test(s.tag)));
    const ourDes = ours('desecrated');
    if (base.category === 'Jewels') {
      if (gameDes.length !== ourDes.length) problems.push(`${base.id}: desecrated pool has ${ourDes.length} mods, the game data ${gameDes.length}`);
      continue;
    }
    const bossOf = (m) => [...m.spawn_weights.filter((s) => s.weight > 0).map((s) => s.tag), ...(m.implicit_tags || [])].find((t) => BOSS.test(t)) || '';
    const want = new Map(gameDes.map(([id, m]) => [`${m.generation_type} ${m.groups?.[0] ?? id} ${bossOf(m)}`, id]));
    const have = new Set(ourDes.map((m) => `${m.type} ${m.family} ${m.tags.find((t) => BOSS.test(t)) || ''}`));
    const missing = [...want].filter(([k]) => !have.has(k)).map(([, id]) => id);
    // A mod the game files give no group (one dagger suffix) is matched by count instead of by family.
    const ungrouped = gameDes.filter(([, m]) => !m.groups?.length).length;
    const extra = [...have].filter((k) => ![...want.keys()].includes(k));
    if (missing.length > ungrouped || extra.length > ungrouped) {
      problems.push(`${base.id}: desecrated pool ${ourDes.length} mods, the game data ${gameDes.length}`
        + (missing.length ? `; missing ${missing.join(', ')}` : '') + (extra.length ? `; not in the game data: ${extra.join(', ')}` : ''));
    }
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const repoe = process.argv[2] || join(ROOT, 'tools/refresh/cache');
  const problems = checkPools(
    load(join(repoe, 'repoe_mods.json')), load(join(repoe, 'repoe_base_items.json')),
    load(join(ROOT, 'data/patches/0.5.0/mods.json')).mods, load(join(ROOT, 'data/patches/0.5.0/base_items.json')).items,
  );
  for (const p of problems) console.log(`  ${p}`);
  console.log(problems.length ? `check_pools: ${problems.length} base(s) differ from the game data` : 'check_pools: every base matches the game data');
  process.exit(problems.length ? 1 : 0);
}
