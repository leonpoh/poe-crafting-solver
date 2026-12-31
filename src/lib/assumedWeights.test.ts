import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { optimizeItemMarkov } from './engine.ts';

// A tier poe2db publishes only a placeholder weight for (1) gets Craft of Exile's weight, else an ASSUMED
// one, in the pipeline (apply_weights.mjs), marked per tier; a plan aiming for an assumed one is labelled an
// estimate, one using Craft of Exile's is not.
const data = loadShippedPatch('data/patches/0.5.0');
const eng = { data, prices: loadPrices('data/patches/0.5.0') };

describe('unpublished normal weights', () => {
  it('are never left at the placeholder 1 in a rollable pool', () => {
    const bad: string[] = [];
    for (const b of data.bases.values()) {
      if (b.category === 'Jewels' || b.category === 'Tablets') continue;
      for (const id of [...b.pools.normal.prefixes, ...b.pools.normal.suffixes]) {
        for (const t of data.mods.get(id)!.tiers) if (!(t.weight > 1)) bad.push(`${id} ${t.name}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('say where the number came from, in what the browser downloads', () => {
    expect(data.mods.get('Crossbows_cannon/GrenadeProjectiles')!.tiers.every((t) => t.weightSource === 'default')).toBe(true);
    // Craft of Exile's number, where poe2db had only the placeholder (1.0: poe2db now publishes the crossbow
    // leech this used to check).
    expect(data.mods.get('Rings/IncreasedCastSpeed')!.tiers.every((t) => t.weightSource === 'craftofexile')).toBe(true);
    // Craft of Exile's own numbers (800), where poe2db has only the placeholder, with 1.0.1's "25% more often" applied.
    expect(data.mods.get('Amulets/IncreasedCastSpeed')!.tiers.map((t) => t.weight)).toEqual([1000, 1000, 1000, 1000, 1000, 1000]);
    // 1.0 reworded the wand's Spell Damage and Mana hybrid: its 0.5.5 numbers carry over, labelled as such.
    expect(data.mods.get('Wands/WandMoreSpellDamageManaHybrid')!.tiers.every((t) => t.weightSource === 'previous-patch')).toBe(true);
    // ...until Craft of Exile publishes the 1.0 tier (apply_coe_weights.mjs, 2026-12-21): the quiver's reworded arrow mod.
    expect(data.mods.get('Quivers/AdditionalArrowChanceCanExceed100%')!.tiers.map((t) => [t.weight, t.weightSource]))
      .toEqual([[500, 'craftofexile'], [250, 'craftofexile']]);
    // "Roughly 50% more often" in the notes is not a number, so it is said to be an estimate.
    expect(data.mods.get('Rings/FireDamagePercentage')!.tiers.every((t) => t.weightSource === 'patch-notes')).toBe(true);
    expect(data.mods.get('Body_Armours_str_int/EnergyShieldRegeneration')!.tiers[0]!.weight).toBe(500);
    // A tier poe2db does publish is untouched.
    expect(data.mods.get('Crossbows/LocalPhysicalDamagePercent')!.tiers.some((t) => t.weightSource)).toBe(false);
  });

  it('label a plan aiming for an assumed weight as an estimate, and leave others exact', () => {
    // Bones excluded: an unomened Desecration leans on the assumed desecrated weight, its own disclosure.
    const noBones = { policy: { excluded: new Set(['desecrate', 'desecrate_ancient', 'desecrate_gnawed']) } };
    const item = { baseId: 'Crossbows_cannon', level: 82, rarity: 'rare' as const, prefixes: [], suffixes: [] };
    const grenade = optimizeItemMarkov(eng, item, [{ modId: 'Crossbows_cannon/GrenadeProjectiles', tierDisplay: 2 }], noBones);
    expect(grenade.assumedOdds).toBe(true);
    const plain = optimizeItemMarkov(eng, { ...item, baseId: 'Crossbows' }, [{ modId: 'Crossbows/LocalPhysicalDamagePercent', tierDisplay: 8 }], noBones);
    expect(plain.assumedOdds).toBe(false);
    // Craft of Exile's weight is data, not an assumption: no estimate label.
    const leech = optimizeItemMarkov(eng, { ...item, baseId: 'Crossbows' }, [{ modId: 'Crossbows/LifeLeechLocalPermyriad', tierDisplay: 4 }], noBones);
    expect(leech.assumedOdds).toBe(false);
  }, 300_000);
});
