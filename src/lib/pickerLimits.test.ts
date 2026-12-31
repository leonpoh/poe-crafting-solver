import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { limitsOf } from '../../packages/engine/src/item.ts';
import { listBases } from './engine';
import { pickerLimits } from './pickerLimits';

const data = loadShippedPatch('data/patches/0.5.0');
const bases = listBases(data);
const base = (id: string) => bases.find((b) => b.id === id);

/**
 * Both gear tabs' pickers decide how many prefixes and suffixes a player may add. They read
 * `limitsWithRunes(category, runes)` with no base limits, so every base was three and three: a
 * Tenebrous Ring (one prefix, five suffixes) refused its fourth suffix and offered a second and
 * third prefix the game never allows, and a jewel (two and two) took a third on each side. The
 * planners read `limitsOf(base)`, so the picker and the solve disagreed.
 */
describe('pickerLimits — what the gear tabs let a player add', () => {
  it('matches limitsOf for every base the picker lists', () => {
    for (const b of bases) {
      const want = limitsOf(data.bases.get(b.id));
      expect(pickerLimits(b, []), b.id).toEqual(want);
    }
  });

  it('reads the base’s own slots: Tenebrous Ring 1 + 5, Ruby jewel 2 + 2', () => {
    expect(pickerLimits(base('Rings_1p5s'), [])).toMatchObject({ prefixes: 1, suffixes: 5 });
    expect(pickerLimits(base('Jewels_ruby'), [])).toMatchObject({ prefixes: 2, suffixes: 2 });
    expect(pickerLimits(base('Amulets_4p2s'), [])).toMatchObject({ prefixes: 4, suffixes: 2 });
  });

  it('adds a socketed rune on top of the base’s slots', () => {
    expect(pickerLimits(base('Rings_1p5s'), ['serles-triumph'])).toMatchObject({ prefixes: 1, suffixes: 6 });
  });

  it('is the game’s three and three when no base is chosen yet', () => {
    expect(pickerLimits(undefined, [])).toMatchObject({ prefixes: 3, suffixes: 3 });
  });
});
