import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listAltered, listBases, listBloodforged, listDesecrated, listMods, listPerfectEssences } from '../lib/engine.ts';
import { runeFor, whereMods } from './whereMods.ts';

const data = loadShippedPatch('data/patches/0.5.0');

describe('where a searched modifier can go', () => {
  it('names the kinds, and nothing for a word no item has', () => {
    expect(whereMods(data, 'movement speed')?.kinds).toEqual(['Boots', 'Jewels']);
    expect(whereMods(data, 'qwertyuiop')).toBeUndefined();
  });

  it('knows every modifier the search box lists on every base, so no item is told it cannot have one it can', () => {
    for (const { id } of listBases(data)) {
      const base = data.bases.get(id)!;
      const own = listMods(data, id);
      const listed = [...own.prefixes, ...own.suffixes, ...listDesecrated(data, id), ...listPerfectEssences(data, id), ...listAltered(data, id), ...listBloodforged(data, id)];
      for (const text of new Set(listed.map((m) => data.mods.get(m.id)!.text!))) {
        // Its own wording always finds it, and the shortest match is a wording at most as long.
        const where = whereMods(data, text.replace(/[^A-Za-z ]+/g, ' ').replace(/ +/g, ' ').trim());
        expect(where, `${id}: ${text}`).toBeDefined();
        if (where!.text === text) expect(where!.kinds, `${id}: ${text}`).toContain(base.category);
      }
    }
  }, 120_000);

  it('names the rune when only a rune brings the modifier', () => {
    const base = [...data.bases.values()].find((b) => b.pools.rune)!;
    const [rune, pool] = Object.entries(base.pools.rune!)[0]!;
    const text = data.mods.get([...pool.prefixes, ...pool.suffixes][0]!)!.text!;
    expect(runeFor(base, data, text)).toBe(rune);
    expect(runeFor(data.bases.get('Rings'), data, text)).toBeUndefined();
  });
});
