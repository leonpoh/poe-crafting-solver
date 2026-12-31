// Does a Greater or Perfect Chaos Orb ever pay for itself? The MDP models Chaos at base strength only
// (docs/engineering-notes.md, "The MDP models Chaos at BASE STRENGTH ONLY"), because a stronger orb
// costs more times the price than it gives in odds. That is a PRICE argument, so it is re-checked here
// against the shipped sheet: for every base, every normal mod and every tier, on an empty Rare at item
// level 82 and 100, the most a stronger orb multiplies the chance that its added mod is that mod at that
// tier or better — against what it multiplies the price by.
//
//   npx tsx scripts/chaos-strength-odds.mts
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { exaltProbability } from '../packages/engine/src/probability.ts';
import { whiteItem } from '../packages/engine/src/item.ts';
import { CURRENCY_FLOOR } from '../packages/engine/src/types.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadPrices('data/patches/0.5.0').currency;
const best = { greater: { gain: 0, at: '' }, perfect: { gain: 0, at: '' } };
for (const level of [82, 100]) {
  for (const [id, base] of data.bases) {
    const item = { ...whiteItem(base, level), rarity: 'rare' as const };
    for (const modId of [...base.pools.normal.prefixes, ...base.pools.normal.suffixes]) {
      const mod = data.mods.get(modId);
      if (!mod) continue;
      for (let t = 0; t < mod.tiers.length; t++) {
        const plain = exaltProbability(data, item, modId, { minTierIndex: t });
        if (!(plain > 0)) continue;
        for (const tier of ['greater', 'perfect'] as const) {
          const gain = exaltProbability(data, item, modId, { minTierIndex: t, currencyTier: tier }) / plain;
          if (gain > best[tier].gain) best[tier] = { gain, at: `${id}, ${modId}, tier index ${t}, ilvl ${level}` };
        }
      }
    }
  }
}
const chaos = prices['chaos'];
// A Chaos Orb adds through `exaltProbability` (`chaosProbability`), so it reads the Exalted Orb floors.
console.log(`Floors (ilvl): ${JSON.stringify(CURRENCY_FLOOR.exalt)}`);
for (const tier of ['greater', 'perfect'] as const) {
  const p = prices[`chaos_${tier}`];
  const ratio = chaos && p ? p / chaos : NaN;
  console.log(`${tier}: price ${ratio.toFixed(2)}x a Chaos Orb, odds at most ${best[tier].gain.toFixed(2)}x (${best[tier].at})`);
}
