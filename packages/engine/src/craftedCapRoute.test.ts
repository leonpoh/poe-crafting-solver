import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from './loadPatch.ts';
import { stepProbability } from './plan.ts';
import { withRunes } from './runes.ts';
import type { ItemBase, ItemState } from './types.ts';

// A Perfect Essence on an item that already holds its crafted modifier.
//
// An item holds one crafted modifier at a time (item.ts DEFAULT_LIMITS, 0.5.0: Essences, Perfect Essences and
// Alloys counted together), two with Astrid's Creativity socketed. A Perfect Essence removes one modifier and
// adds its own, and the game refuses it while the item is at that cap. The step routes scored it on removing ANY modifier, so an "I have an
// item" route or a step card could plan an item holding two crafted modifiers, which the game never makes
// (found 2026-12-01 by playing Perfect Essences in the route-vs-emulator audit, planVsEmulator.test.ts).

const data = loadShippedPatch('data/patches/0.5.0');
const wand = data.bases.get('Wands')!;

const item = (base: ItemBase): ItemState => ({
  base, level: 82, rarity: 'rare',
  prefixes: [{ modId: 'Wands/PerfectEssence_FireDamage', tierName: data.mods.get('Wands/PerfectEssence_FireDamage')!.tiers[0]!.name }],
  suffixes: [{ modId: 'Wands/Intelligence', tierName: data.mods.get('Wands/Intelligence')!.tiers[0]!.name }],
});

describe('a Perfect Essence on an item holding its crafted modifier', () => {
  it('scores 0 when the removal leaves the held crafted modifier on the item', () => {
    expect(stepProbability(data, item(wand), {
      currency: 'perfect-essence', add: 'Wands/PerfectEssence_IncreasedCastSpeed', remove: 'Wands/Intelligence',
    })).toBe(0);
  });

  // Until 2026-12-31 this scored: the game refuses the essence outright, whatever it would take off (the maintainer).
  it('scores 0 when it would remove the held crafted modifier itself', () => {
    expect(stepProbability(data, item(wand), {
      currency: 'perfect-essence', add: 'Wands/PerfectEssence_IncreasedCastSpeed', remove: 'Wands/PerfectEssence_FireDamage',
    })).toBe(0);
  });

  it('lands beside it with Astrid’s Creativity socketed (two crafted modifiers allowed)', () => {
    expect(stepProbability(data, item(withRunes(wand, ['astrids-creativity'])), {
      currency: 'perfect-essence', add: 'Wands/PerfectEssence_IncreasedCastSpeed', remove: 'Wands/Intelligence',
    })).toBeCloseTo(1 / 2, 12);
  });
});
