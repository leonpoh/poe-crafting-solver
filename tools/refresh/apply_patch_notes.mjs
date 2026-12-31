#!/usr/bin/env node
// What a patch's notes change before the weight sources catch up: tier weights, and essences poe2db's class pages
// (the cached ones apply_pools.mjs reads) don't list yet. Idempotent.
//
// WEIGHTS. data/weights/patch-1.0.1.json gives, per modifier, the published number the notes change (`from`) and the
// result (`to`). Only a tier still AT `from` is changed, so a source that later publishes another number wins, and a
// second run does nothing. A change the notes give as "roughly" is marked `weightSource: 'patch-notes'`: the app says
// such odds are an estimate. An exact one ("25% more often") carries no mark: it is the published number times the
// game's own factor.
//
// ESSENCES. "Bloodbound Essence" and "Essence of the Sanguar" work as a Perfect Essence does (remove one modifier at
// random, add the guaranteed one, a Rare only), so they are `perfect_essence` modifiers like the Alloys are, under
// their own names. No Lesser, Greater or Perfect form exists.
//
// Usage: node tools/refresh/apply_patch_notes.mjs [repoeDir=tools/refresh/cache]
// Reads:  data/weights/patch-1.0.1.json, data/patches/0.5.0/*.json, <repoeDir>/repoe_mods.json
// Writes: data/patches/0.5.0/{mods,base_items,essences}.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanText } from './variants.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Apply the notes' weight changes in place; one line per modifier changed. */
export function applyNotedWeights(mods, weights) {
  const byId = new Map(mods.map((m) => [m.id, m]));
  const changed = [];
  for (const w of weights) {
    const mod = byId.get(w.mod);
    if (!mod) throw new Error(`apply_patch_notes: no modifier ${w.mod}`);
    let n = 0;
    for (const tier of mod.tiers) {
      if (tier.weight !== w.from || tier.weightSource === 'patch-notes') continue;
      tier.weight = w.to;
      if (w.roughly) tier.weightSource = 'patch-notes';
      n++;
    }
    if (n) changed.push(`${w.mod}: ${n} tiers ${w.from} -> ${w.to}`);
  }
  return changed;
}

/** Add each noted essence to every base of its categories, in place (an earlier run's copies are replaced). */
export function applyNotedEssences(modsFile, basesFile, essencesFile, noted, repoeMods) {
  const added = [];
  for (const e of noted) {
    const rm = repoeMods[e.code];
    if (!rm) throw new Error(`apply_patch_notes: RePoE has no ${e.code}`);
    const side = rm.generation_type === 'prefix' ? 'prefixes' : 'suffixes';
    const key = `PerfectEssence_${rm.type}`;
    const text = cleanText(rm.text);
    const ids = [];
    for (const base of basesFile.items) {
      if (!e.categories.includes(base.category)) continue;
      const id = `${base.id}/${key}`;
      const mod = {
        id, group: key, field: key, source: 'perfect_essence', type: rm.generation_type, categories: [],
        family: rm.groups[0], ...(rm.groups.length > 1 ? { families: rm.groups } : {}), tags: [], text,
        tiers: [{ name: e.name, ilvl: rm.required_level, weight: 0, ranges: rm.stats.map((s) => [s.min, s.max]), stats: [], codes: [e.code] }],
      };
      const at = modsFile.mods.findIndex((m) => m.id === id);
      if (at >= 0) modsFile.mods[at] = mod; else modsFile.mods.push(mod);
      if (!base.pools.essence[side].includes(id)) base.pools.essence[side].push(id);
      ids.push(id);
    }
    const entry = { name: e.name, tiers: { LESSER: [], NORMAL: [], GREATER: [], PERFECT: ids.sort() } };
    const at = essencesFile.essences.findIndex((x) => x.name === e.name);
    if (at >= 0) essencesFile.essences[at] = entry; else essencesFile.essences.push(entry);
    added.push(`${e.name}: ${ids.length} bases`);
  }
  essencesFile.count = essencesFile.essences.length;
  modsFile.count = modsFile.mods.length;
  return added;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const PATCH = join(ROOT, 'data/patches/0.5.0');
  const REPOE = process.argv[2] || join(ROOT, 'tools/refresh/cache');
  const load = (p) => JSON.parse(readFileSync(p, 'utf8'));
  const notes = load(join(ROOT, 'data/weights/patch-1.0.1.json'));
  const mods = load(join(PATCH, 'mods.json')); const bases = load(join(PATCH, 'base_items.json')); const essences = load(join(PATCH, 'essences.json'));
  const lines = [...applyNotedWeights(mods.mods, notes.weights),
    ...applyNotedEssences(mods, bases, essences, notes.essences, load(join(REPOE, 'repoe_mods.json')))];
  for (const [f, v] of [['mods.json', mods], ['base_items.json', bases], ['essences.json', essences]]) writeFileSync(join(PATCH, f), JSON.stringify(v, null, 2) + '\n');
  console.log(`apply_patch_notes: ${lines.length} changes`);
  for (const l of lines) console.log(`  ${l}`);
}
