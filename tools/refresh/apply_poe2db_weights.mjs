#!/usr/bin/env node
// poe2db's weight for a tier whose weight is still an ASSUMPTION. Idempotent.
//
// WHY (2026-12-30). The 1.0 classes shipped with placeholder weights on poe2db (DropChance 1 on every row), so
// apply_weights.mjs estimated them from the other weapons. poe2db has since published every dagger row, and nothing looked
// again: "+# to Level of all Melee Skills" was planned at twice its real weight and the two best Critical Hit Chance tiers
// at half of theirs, so a dagger's cost could be well off either way. apply_coe_weights.mjs does the same for Craft of Exile.
//
// WHAT. Every NORMAL tier with an assumed `weightSource` takes poe2db's weight for the same page, side, family and
// item level (and name, where several share those) where it has a real one (> 1), and loses the mark. A base whose every
// normal tier then has a published weight loses `assumedWeights`, so its plans are no longer called estimates.
//
// Usage: node tools/refresh/apply_poe2db_weights.mjs Daggers=path/to/Daggers.html [Base=page.html ...]
// Reads/writes: data/patches/0.5.0/{mods,base_items}.json. A full run.sh needs none of this: apply_weights.mjs reads the
// same numbers from freshly fetched pages.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSUMED_SOURCES } from './apply_coe_weights.mjs';
import { parsePoe2dbHtml } from './poe2db.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Replace one base's assumed normal weights with a poe2db page's `rows`, in place. One line per tier read. */
export function applyPoe2dbWeights(mods, bases, baseId, rows) {
  const base = bases.items.find((b) => b.id === baseId);
  if (!base) throw new Error(`no base ${baseId}`);
  const at = new Map();
  for (const r of rows) {
    const k = `${r.type}:${r.family}:${r.ilvl}`;
    at.set(k, [...(at.get(k) ?? []), r]);
  }
  const byId = new Map(mods.mods.map((m) => [m.id, m]));
  const changed = [];
  let left = 0;
  for (const id of [...base.pools.normal.prefixes, ...base.pools.normal.suffixes]) {
    const mod = byId.get(id);
    if (!mod || mod.source !== 'normal') continue;
    for (const tier of mod.tiers) {
      if (!ASSUMED_SOURCES.has(tier.weightSource)) continue;
      const found = at.get(`${mod.type}:${mod.family}:${tier.ilvl}`) ?? [];
      const row = found.length === 1 ? found[0] : found.find((r) => r.name === tier.name);
      if (!row || !(row.weight > 1)) { left++; continue; }
      changed.push(`${id} ilvl ${tier.ilvl}: ${tier.weight} (${tier.weightSource}) -> ${row.weight}`);
      tier.weight = row.weight;
      delete tier.weightSource;
    }
  }
  if (left === 0) delete base.assumedWeights;
  return { changed, left };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const PATCH = join(ROOT, 'data/patches/0.5.0');
  const mods = JSON.parse(readFileSync(join(PATCH, 'mods.json'), 'utf8'));
  const bases = JSON.parse(readFileSync(join(PATCH, 'base_items.json'), 'utf8'));
  for (const arg of process.argv.slice(2)) {
    const [id, page] = [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)];
    const { changed, left } = applyPoe2dbWeights(mods, bases, id, parsePoe2dbHtml(readFileSync(page, 'utf8')).normal ?? []);
    console.log(`${id}: ${changed.length} assumed weights replaced by poe2db's, ${left} still assumed`);
    for (const line of changed) console.log(`  ${line}`);
  }
  writeFileSync(join(PATCH, 'mods.json'), JSON.stringify(mods, null, 2) + '\n');
  writeFileSync(join(PATCH, 'base_items.json'), JSON.stringify(bases, null, 2) + '\n');
}
