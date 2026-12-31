// The step cards count an item's slots against what the item in THAT step can hold (2026-12-09). A plan that sockets
// Serle's Triumph last (runeLast.ts) runs steps 1 and 2 on the base without the rune, but the cards read the page's
// runes, so those steps drew "Suffixes 3 of 4" on an item that holds three, and the step card's own count of a Chaos
// roll's overfilled side never fired there (it compares against the same caps).
import { describe, expect, it } from 'vitest';
import { ALLOWED_SUFFIX_MOD } from '../../packages/engine/src/comesFractured.ts';
import type { ItemModInput } from '../lib/engineTypes.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import type { SolveRequest } from '../lib/solve.ts';
import { stageCaps, suffixesWithout } from './stageCaps.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const jewel = [...data.bases.values()].find((b) => b.category === 'Jewels')!;
const white = (baseId: string, runes: string[]): SolveRequest =>
  ({ kind: 'lab', from: { baseId, level: 82 }, targets: [], ...(runes.length ? { runes } : {}) });

describe('the slots a step\'s item can hold', () => {
  it('reads the runes socketed in that step, not the ones the craft sockets by its end', () => {
    // Steps 1 and 2 of "Serle's Triumph last": no rune yet, three suffixes.
    expect(stageCaps(data, white('Gloves_dex', []))).toEqual({ prefixes: 3, suffixes: 3 });
    // Step 3 sockets it: a fourth suffix, and a second one while the item is Magic.
    const held: SolveRequest = { kind: 'item', item: { baseId: 'Gloves_dex', level: 82, rarity: 'rare', prefixes: [], suffixes: [], runes: ['serles-triumph'] },
      targets: [], runes: ['serles-triumph'] };
    expect(stageCaps(data, held)).toEqual({ prefixes: 3, suffixes: 4, magic: { prefixes: 1, suffixes: 2 } });
  });

  it('says how many suffixes a step’s item holds without the rune that allows one more', () => {
    expect(suffixesWithout(data, white('Gloves_dex', []), 'serles-triumph')).toBe(3);
    expect(suffixesWithout(data, white('Gloves_dex', ['serles-triumph']), 'serles-triumph')).toBe(3);
    expect(suffixesWithout(data, white(jewel.id, []), 'serles-triumph')).toBe(2);
  });

  it('reads the base the step works on: a jewel holds two and two', () => {
    expect(stageCaps(data, white(jewel.id, []))).toEqual({ prefixes: 2, suffixes: 2 });
    expect(stageCaps(data, { kind: 'lab', from: { item: { baseId: jewel.id, level: 82, rarity: 'rare', prefixes: [], suffixes: [] } }, targets: [] }))
      .toEqual({ prefixes: 2, suffixes: 2 });
  });

  // Each state of the plan says it holds the mod, and the card adds its slot from there: added here too, a jewel holding
  // three suffixes read "Suffixes 2 of 4" on every card (2026-12-31).
  it('leaves the slot a held "+1 Suffix Modifier allowed" opens to the cards', () => {
    const held = (prefixes: ItemModInput[]): SolveRequest => ({ kind: 'item', item: { baseId: jewel.id, level: 82, rarity: 'rare', prefixes, suffixes: [] }, targets: [] });
    expect(stageCaps(data, held([{ modId: ALLOWED_SUFFIX_MOD, tierDisplay: 1, fractured: true }]))).toEqual({ prefixes: 2, suffixes: 2 });
  });

  it('falls back to three and three on a base it does not know', () => {
    expect(stageCaps(data, white('No_such_base', []))).toEqual({ prefixes: 3, suffixes: 3 });
  });
});
