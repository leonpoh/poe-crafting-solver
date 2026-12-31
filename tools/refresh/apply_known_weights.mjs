// Weights the other sources leave to a guess: known_weights.json, each group with where it comes from. A tier takes one
// only while it is still marked as an assumption, so the day poe2db or Craft of Exile publishes a number, that one wins.
//
// Usage: node tools/refresh/apply_known_weights.mjs   (after apply_tablets.mjs: a later step would set the guess again)
// Reads/writes: data/patches/0.5.0/mods.json
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Put `known`'s weights on `mods` in place. Returns one line per changed tier; throws on a modifier or tier that is not there. */
export function applyKnownWeights(mods, known) {
  const byId = new Map(mods.mods.map((m) => [m.id, m]));
  const changed = [];
  for (const group of known.groups) {
    for (const [id, tiers] of Object.entries(group.weights)) {
      for (const [ilvl, weight] of Object.entries(tiers)) {
        const tier = byId.get(id)?.tiers.find((t) => t.ilvl === Number(ilvl));
        if (!tier) throw new Error(`known_weights.json names ${id} at item level ${ilvl}, which the data does not have`);
        if (tier.weightSource === undefined || tier.weightSource === 'craftofexile' || tier.weightSource === 'patch-notes') continue;
        if (tier.weight === weight && tier.weightSource === group.weightSource) continue;
        changed.push(`${id} ilvl ${ilvl}: ${tier.weight} (${tier.weightSource}) -> ${weight} (${group.weightSource})`);
        tier.weight = weight;
        tier.weightSource = group.weightSource;
      }
    }
  }
  return changed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = join(HERE, '../../data/patches/0.5.0/mods.json');
  const mods = JSON.parse(readFileSync(path, 'utf8'));
  const changed = applyKnownWeights(mods, JSON.parse(readFileSync(join(HERE, 'known_weights.json'), 'utf8')));
  writeFileSync(path, JSON.stringify(mods, null, 2) + '\n');
  console.log(`weights from known_weights.json: ${changed.length}`);
  for (const line of changed) console.log(`  ${line}`);
}
