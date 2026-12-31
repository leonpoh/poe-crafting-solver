import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { gameTier } from './gameTier.ts';

const data = loadShippedPatch('data/patches/0.5.0');

describe('gameTier', () => {
  it('reads a Greater Essence mod as the ordinary tier it grants, not as essence level 1', () => {
    // Greater Essence of Thawing grants 31–35% Cold Resistance: the Polar Bear tier, 3rd best of 8 on an amulet.
    expect(gameTier(data, 'Amulets/Essence_ColdResistance', 1)).toBe(3);
    // Lesser Essence of Thawing (11–15%, the Penguin tier) is the 7th best.
    expect(gameTier(data, 'Amulets/Essence_ColdResistance', 3)).toBe(7);
  });

  it('matches on item level where the essence states its roll in another unit', () => {
    // Greater Essence of Seeking: 3.11–3.8% crit, the ilvl 44 tier (311–380 in hundredths), 3rd of 6.
    expect(gameTier(data, 'Bows/Essence_CriticalStrikeChanceIncrease', 1)).toBe(3);
  });

  it('looks in the parent group when an attribute-split group has no ordinary rows', () => {
    expect(gameTier(data, 'Staves_chaos/Essence_IncreasedCastSpeed', 1)).toEqual(expect.any(Number));
  });

  it('calls a Perfect Essence mod essence-only', () => {
    expect(gameTier(data, 'Amulets/PerfectEssence_AllDefences', 1)).toBe('essence');
  });

  it('leaves an ordinary mod at the tier asked', () => {
    expect(gameTier(data, 'Amulets/ColdResistance', 2)).toBe(2);
  });

  it('gives every regular essence level in the shipped data a number', () => {
    const misses: string[] = [];
    for (const m of data.mods.values()) {
      if (m.source !== 'essence') continue;
      for (let d = 1; d <= m.tiers.length; d++) if (gameTier(data, m.id, d) === 'essence') misses.push(`${m.id} @${d}`);
    }
    // Foci cannot roll life at all, so its Lesser Essence of the Body mod has no ordinary tier.
    expect(misses).toEqual(['Foci/Essence_IncreasedLife @1']);
  });
});
