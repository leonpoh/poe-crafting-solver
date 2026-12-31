// An Essence of the Infinite's three modifiers have a name each (attributeWords.ts). The data gives all three one text, so on
// a card, in the mod list and to the overlay the wrong attribute read as the wanted one.
import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from './loadPatch.ts';
import { essenceRivals } from './probability.ts';
import { fromTheInfinite } from './attributeWords.ts';

const data = loadShippedPatch('data/patches/0.5.0');

describe('an Essence of the Infinite\'s modifiers', () => {
  it('are each named for the attribute they give, with no list left anywhere', () => {
    const all = [...data.mods.values()].filter(fromTheInfinite);
    expect(all.length).toBeGreaterThan(40);
    for (const m of all) expect([m.id, m.text]).toEqual([m.id, expect.stringMatching(/^(\+# to|#% increased) (Strength|Dexterity|Intelligence)$/)]);
    for (const m of all) expect(m.id.endsWith(m.text!.split(' ').at(-1)!)).toBe(true);
    expect([...data.mods.values()].filter((m) => m.text?.includes('Dexterity or Intelligence'))).toEqual([]);
  });

  it('never share a name with another the same essence gives', () => {
    for (const base of data.bases.values()) {
      const pool = base.pools.essence;
      for (const id of [...pool.prefixes, ...pool.suffixes]) {
        const mod = data.mods.get(id)!;
        for (const other of essenceRivals(data, pool, mod)) expect(other.text).not.toBe(mod.text);
      }
    }
  });
});
