import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { modAtTierOrBetter } from './libraryRanges.ts';

const data = loadShippedPatch('data/patches/0.5.0');

describe('modAtTierOrBetter: the numbers a library card prints', () => {
  it('spans the asked tier up to tier 1, from the game data', () => {
    // Amulet life (1.0): tier 1 rolls 140–159, tier 2 120–139, tier 3 100–119 (tiers kept worst first in the data).
    expect(modAtTierOrBetter(data, 'Amulets/IncreasedLife', 1)).toBe('+(140–159) to maximum Life');
    expect(modAtTierOrBetter(data, 'Amulets/IncreasedLife', 2)).toBe('+(120–159) to maximum Life');
    expect(modAtTierOrBetter(data, 'Amulets/IncreasedLife', 3)).toBe('+(100–159) to maximum Life');
  });
  it('clamps a tier past the worst, and says nothing for a mod the data lacks', () => {
    const worst = data.mods.get('Amulets/IncreasedLife')!.tiers.length;
    expect(modAtTierOrBetter(data, 'Amulets/IncreasedLife', 99)).toBe(modAtTierOrBetter(data, 'Amulets/IncreasedLife', worst));
    expect(modAtTierOrBetter(data, 'No/SuchMod', 1)).toBeNull();
  });
});

describe('modAtTierOrBetter at an item level', () => {
  it('stops at the best tier the level rolls: a level-80 staff never prints Tier 1\'s 170-179%', () => {
    const pct = 'Quarterstaves/LocalPhysicalDamagePercent'; // tier 3 135-154% (60), tier 2 155-169% (75), tier 1 170-179% (82)
    expect(modAtTierOrBetter(data, pct, 3, 80)).toBe('(135–169)% increased Physical Damage');
    expect(modAtTierOrBetter(data, pct, 3, 82)).toBe('(135–179)% increased Physical Damage');
    expect(modAtTierOrBetter(data, pct, 3)).toBe('(135–179)% increased Physical Damage');
  });
});
