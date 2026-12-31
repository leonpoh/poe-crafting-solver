import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { runesInText } from './pastedRunes.ts';

const data = loadShippedPatch('data/patches/0.5.0');

describe('runesInText', () => {
  it('reads a Serle’s Triumph off its "+1 Suffix Modifier allowed" line on gear', () => {
    expect(runesInText('+1 Suffix Modifier allowed', data.bases.get('Wands'))).toEqual(['serles-triumph']);
  });

  it('reads a jewel’s Potent Liquid Contempt line as the jewel’s own mod, never as a socketed rune', () => {
    // The jewel's crafted prefix prints the same words as the rune (mods.json
    // `Jewels/CraftedJewelAdditionalSuffixAllowed`); taken as a rune it lifted the jewel's suffix cap a
    // second time, on top of the Contempt mod the solve already counts.
    const ruby = data.bases.get('Jewels_ruby')!;
    expect(ruby.contempt).toBeDefined();
    expect(data.mods.get('Jewels/CraftedJewelAdditionalSuffixAllowed')?.text).toBe('+1 Suffix Modifier allowed');
    expect(runesInText('+1 Suffix Modifier allowed\n+12% increased Fire Damage', ruby)).toEqual([]);
  });

  it('reads nothing for an unknown base', () => {
    expect(runesInText('+1 Suffix Modifier allowed', undefined)).toEqual([]);
  });
});
