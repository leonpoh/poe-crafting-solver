#!/usr/bin/env node
// Craft of Exile's weight for a tier whose weight is still an ASSUMPTION. Idempotent.
//
// WHY (2026-12-21). apply_weights.mjs fills a tier poe2db lists only as a placeholder from Craft of Exile first, then
// from assumptions (a carried 0.5.5 weight, a sibling base, another class, the nearest tier, 1000) and marks which in
// `weightSource`. When 1.0 landed, Craft of Exile had no 1.0 rows yet, so every modifier 1.0 added took an assumption:
// the amulet's "+# to Level of all Trap Skills" took 1000 per tier where Craft of Exile now has 500 / 250 / 100, which
// made it ~3.5x too common in every plan. Once Craft of Exile publishes a tier, its number replaces the assumption.
//
// WHAT. Every NORMAL tier whose `weightSource` is an assumption ('previous-patch', 'other-weapon', 'other-class',
// 'neighbour-tier', 'default') takes Craft of Exile's weight for the same base, side, wording and
// item level where it has a real one (> 1), and is marked 'craftofexile' (real data, so the app no longer labels a
// plan aiming for it an estimate). Published poe2db weights (no `weightSource`) are never touched; nor are the
// Str/Dex/Int armour, jewels, tablets, Genesis Tree rings, Bloodforged or desecrated tiers, which carry their own
// disclosed assumptions. Craft of Exile has no row for a sword, dagger or trap yet: those keep theirs. A 'sibling'
// tier keeps the published poe2db number of another base of its class: Craft of Exile's 1.0 rows for the one such
// mod it has (Critical Hit Chance on gloves) disagree from one glove kind to the next, with a higher tier more
// common than a lower one on Strength gloves, so the poe2db number is the better of the two.
//
// Usage: node tools/refresh/apply_coe_weights.mjs [poecData=tools/refresh/cache/poec_data.json]
// Reads/writes: data/patches/0.5.0/mods.json ; reads base_items.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coeIndex } from './coe.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The weight sources apply_weights.mjs marks as assumptions; Craft of Exile's real number replaces any of them. */
export const ASSUMED_SOURCES = new Set(['previous-patch', 'other-weapon', 'other-class', 'neighbour-tier', 'default']);

/**
 * Replace assumed normal-tier weights with Craft of Exile's, in place. Returns one line per changed tier
 * (`modId ilvl old(source) -> new`).
 */
export function applyCoeWeights(mods, bases, coe) {
  const weightOf = coeIndex(coe);
  const byId = new Map(mods.mods.map((m) => [m.id, m]));
  const changed = [];
  for (const base of bases.items) {
    if (base.genesis || base.category === 'Jewels' || base.category === 'Tablets') continue;
    for (const id of [...base.pools.normal.prefixes, ...base.pools.normal.suffixes]) {
      const mod = byId.get(id);
      if (!mod || mod.source !== 'normal' || !id.startsWith(`${base.id}/`)) continue;
      for (const tier of mod.tiers) {
        if (!ASSUMED_SOURCES.has(tier.weightSource)) continue;
        const w = weightOf(base, mod, tier);
        if (w === undefined) continue;
        changed.push(`${id} ilvl ${tier.ilvl}: ${tier.weight} (${tier.weightSource}) -> ${w}`);
        tier.weight = w; tier.weightSource = 'craftofexile';
      }
    }
  }
  return changed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const PATCH = join(ROOT, 'data/patches/0.5.0');
  const coePath = process.argv[2] || join(ROOT, 'tools/refresh/cache/poec_data.json');
  const coe = JSON.parse(readFileSync(coePath, 'utf8').replace(/^\s*poecd=/, '').replace(/;\s*$/, ''));
  const mods = JSON.parse(readFileSync(join(PATCH, 'mods.json'), 'utf8'));
  const bases = JSON.parse(readFileSync(join(PATCH, 'base_items.json'), 'utf8'));
  const changed = applyCoeWeights(mods, bases, coe);
  writeFileSync(join(PATCH, 'mods.json'), JSON.stringify(mods, null, 2) + '\n');
  console.log(`assumed weights replaced by Craft of Exile's: ${changed.length}`);
  for (const line of changed) console.log(`  ${line}`);
}
