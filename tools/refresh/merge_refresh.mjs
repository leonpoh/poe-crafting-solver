#!/usr/bin/env node
// A small game patch, merged into the shipped data without the full rebuild. Idempotent.
//
// WHY. run.sh rebuilds everything, and needs poe2db's class pages, which are cached by hand. A hotfix (1.0.1) changes a
// few rolled ranges, enables a modifier and adds base names, all of which RePoE alone states. So this takes what
// refresh.mjs makes from the new RePoE files, in a scratch directory, and carries over only: a base name the class
// did not list, a tier's rolled range, and a normal modifier the base did not hold (its weights assumed 1000, marked,
// as apply_weights.mjs's last fallback does). Weights already shipped are never touched, and nothing is removed.
//
// Usage: node tools/refresh/merge_refresh.mjs <fresh dir: refresh.mjs's mods.json and base_items.json>
//        then apply_patch_notes.mjs. When an amulet, ring or belt gained a modifier, or a Bloodforged one appeared, also
//        apply_limits, apply_genesis and apply_bloodforged, as run.sh orders them (1.0.1: none did).
// Writes: data/patches/0.5.0/{mods,base_items}.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ASSUMED = 1000;

export function mergeRefresh(mods, bases, freshMods, freshBases) {
  const lines = [];
  const named = new Map();
  for (const b of bases) named.set(b.category, new Set([...(named.get(b.category) ?? []), ...(b.bases ?? [])]));
  const byId = new Map(mods.map((m) => [m.id, m]));
  const baseById = new Map(bases.map((b) => [b.id, b]));
  const freshMod = new Map(freshMods.map((m) => [m.id, m]));
  for (const f of freshBases) {
    const own = baseById.get(f.id);
    if (!own) { lines.push(`NOT MERGED: a new base row ${f.id}`); continue; }
    const names = f.bases.filter((n) => !named.get(own.category).has(n));
    if (names.length) { own.bases = [...own.bases, ...names].sort(); lines.push(`${f.id}: ${names.join(', ')}`); }
    for (const side of ['prefixes', 'suffixes']) for (const id of f.pools.normal[side]) {
      if (byId.has(id)) continue;
      const m = structuredClone(freshMod.get(id));
      for (const t of m.tiers) { t.weight = ASSUMED; t.weightSource = 'default'; }
      mods.push(m); byId.set(id, m);
      // Every row that shares this base's modifiers holds the new one too.
      for (const row of bases) if (row.category === own.category && (row.id === own.id || row.pools.normal[side].some((x) => x.startsWith(`${own.id}/`)))) row.pools.normal[side].push(id);
      lines.push(`${id}: new, weights assumed`);
    }
  }
  for (const f of freshMods) {
    const m = byId.get(f.id);
    if (!m || m.source !== 'normal') continue;
    for (const t of f.tiers) {
      const own = m.tiers.find((x) => x.name === t.name && x.ilvl === t.ilvl);
      if (!own) { lines.push(`NOT MERGED: ${f.id} has a tier ${t.name} (${t.ilvl}) the shipped one lacks`); continue; }
      if (JSON.stringify(own.ranges) === JSON.stringify(t.ranges)) continue;
      lines.push(`${f.id} ${t.name}: ${JSON.stringify(own.ranges)} -> ${JSON.stringify(t.ranges)}`);
      own.ranges = t.ranges;
    }
  }
  return lines;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node tools/refresh/merge_refresh.mjs <fresh dir>'); process.exit(1); }
  const load = (p) => JSON.parse(readFileSync(p, 'utf8'));
  const PATCH = join(ROOT, 'data/patches/0.5.0');
  const mods = load(join(PATCH, 'mods.json')); const bases = load(join(PATCH, 'base_items.json'));
  const lines = mergeRefresh(mods.mods, bases.items, load(join(dir, 'mods.json')).mods, load(join(dir, 'base_items.json')).items);
  mods.count = mods.mods.length;
  writeFileSync(join(PATCH, 'mods.json'), JSON.stringify(mods, null, 2) + '\n');
  writeFileSync(join(PATCH, 'base_items.json'), JSON.stringify(bases, null, 2) + '\n');
  for (const l of lines) console.log(l);
}
