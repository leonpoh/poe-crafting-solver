import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { cleanSpec, cleanSummary, specOf, specText } from './sellPrice.ts';

// THE CRAFT A PRICE IS KEPT UNDER, AND WHAT THE LIST ANSWERS.

describe('the craft a price is kept under', () => {
  const a = specOf('Wands', 'Fate of the Vaal', [
    { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 },
    { modId: 'Wands/IncreasedMana', tierDisplay: 2, slot: 9, need: 1 },
    { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 1, slot: 9, need: 1 },
  ]);

  it('is the same craft whatever order the mods were picked in and however the groups were numbered', () => {
    const b = specOf('Wands', 'Fate of the Vaal', [
      { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 1, slot: 3, need: 1 },
      { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 },
      { modId: 'Wands/IncreasedMana', tierDisplay: 2, slot: 3, need: 1 },
    ]);
    expect(specText(cleanSpec(a)!)).toBe(specText(cleanSpec(b)!));
  });

  it('is the same craft when two groups share a mod, whichever group was picked first', () => {
    // Two pseudo resistances on a ring ("at least 30% Fire", "at least 30% Cold"): both groups hold
    // "+#% to all Elemental Resistances" at the same tier. Numbered by first appearance, the shared mod came
    // first in both groups and the old numbers decided the order, so Fire-then-Cold and Cold-then-Fire were two
    // crafts with two shared prices.
    const fire = (slot: number) => [
      { modId: 'Rings/AllResistances', tierDisplay: 3, slot, need: 1 },
      { modId: 'Rings/FireResistance', tierDisplay: 4, slot, need: 1 },
    ];
    const cold = (slot: number) => [
      { modId: 'Rings/AllResistances', tierDisplay: 3, slot, need: 1 },
      { modId: 'Rings/ColdResistance', tierDisplay: 4, slot, need: 1 },
    ];
    const fireFirst = specOf('Rings', 'Fate of the Vaal', [...fire(1), ...cold(2)]);
    const coldFirst = specOf('Rings', 'Fate of the Vaal', [...cold(1), ...fire(2)]);
    expect(specText(cleanSpec(fireFirst)!)).toBe(specText(cleanSpec(coldFirst)!));
    // Still a different craft from one that asks for each mod on its own.
    const lone = specOf('Rings', 'Fate of the Vaal', [...fire(1), ...cold(2)].map(({ modId, tierDisplay }) => ({ modId, tierDisplay })));
    expect(specText(cleanSpec(lone)!)).not.toBe(specText(cleanSpec(fireFirst)!));
  });

  it('keeps the key a craft with no shared mod was already saved under', () => {
    // The shared list keys its saved prices by this text: a craft whose groups share no mod keeps its key.
    expect(specText(cleanSpec(a)!)).toBe(JSON.stringify(['Wands', 'Fate of the Vaal', [
      ['Wands/IncreasedCastSpeed', 1, 1, 1], ['Wands/IncreasedMana', 2, 1, 1], ['Wands/WandMoreSpellDamage', 1, 0, 0],
    ]]));
    const two = specOf('Wands', 'L', [
      { modId: 'b', tierDisplay: 1, slot: 7, need: 1 }, { modId: 'd', tierDisplay: 1, slot: 7, need: 1 },
      { modId: 'a', tierDisplay: 1, slot: 8, need: 2 }, { modId: 'c', tierDisplay: 1, slot: 8, need: 2 },
    ]);
    expect(specText(cleanSpec(two)!)).toBe(JSON.stringify(['Wands', 'L', [['a', 1, 1, 2], ['b', 1, 2, 1], ['c', 1, 1, 2], ['d', 1, 2, 1]]]));
  });

  it('takes every mod, base and base name the site ships', () => {
    // A bow's "Additional Arrow" chance has a "%" in its id: its price was refused ("not a price") until 2026-12-30.
    const read = (f: string): unknown => JSON.parse(readFileSync(f, 'utf8'));
    const { mods } = read('data/patches/0.5.0/mods.json') as { mods: { id: string }[] };
    const { items } = read('data/patches/0.5.0/base_items.json') as { items: { id: string }[] };
    const names = Object.keys((read('data/simple/base_art.json') as { art: object }).art);
    const spec = { base: 'Bows', league: 'L', mods: [['Bows/LocalPhysicalDamage', 1, 0, 0]] };
    expect(mods.length).toBeGreaterThan(4000);
    expect(mods.map((m) => m.id).filter((id) => !cleanSpec({ ...spec, mods: [[id, 1, 0, 0]] }))).toEqual([]);
    expect(items.map((b) => b.id).filter((base) => !cleanSpec({ ...spec, base }))).toEqual([]);
    expect(names.filter((name) => !cleanSpec({ ...spec, name }))).toEqual([]);
  });

  it('is another craft with a socket more than usual, and keeps its old key without', () => {
    const plain = specText(cleanSpec(a)!);
    expect(specText(cleanSpec({ ...a, sockets: 2 })!)).not.toBe(plain);
    expect(specText(cleanSpec({ ...a, sockets: undefined })!)).toBe(plain);
    // Never read as a quality of the same number.
    expect(specText(cleanSpec({ ...a, sockets: 3 })!)).not.toBe(specText(cleanSpec({ ...a, quality: 3 })!));
    for (const sockets of [0, 10, 1.5, '2', null]) expect(cleanSpec({ ...a, sockets })).toBeNull();
  });

  it('is another craft at another tier or league', () => {
    const tier = specOf('Wands', 'Fate of the Vaal', [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 2 }]);
    const one = specOf('Wands', 'Fate of the Vaal', [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 }]);
    const league = specOf('Wands', 'Standard', [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 }]);
    expect(new Set([tier, one, league].map((s) => specText(cleanSpec(s)!))).size).toBe(3);
  });

  it('refuses anything that is not one', () => {
    for (const bad of [null, 'x', { base: 'Wands', league: 'L', mods: [] }, { base: 'W ands', league: 'L', mods: [['a', 1, 0, 0]] },
      { base: 'Wands', league: 'L', mods: [['a', 0, 0, 0]] }, { base: 'Wands', league: '', mods: [['a', 1, 0, 0]] },
      { base: 'Wands', league: 'L', mods: Array(17).fill(['a', 1, 0, 0]) }, { base: 'Wands', league: 'L', mods: [['a', 1.5, 0, 0]] }]) {
      expect(cleanSpec(bad)).toBeNull();
    }
  });

  it('reads a summary strictly', () => {
    expect(cleanSummary({ price: 10, at: 5, players: 2 })).toEqual({ price: 10, at: 5, players: 2 });
    expect(cleanSummary({ price: -1, at: 5, players: 2 })).toBeNull();
    expect(cleanSummary({ price: 10, at: 5, players: 0 })).toBeNull();
    expect(cleanSummary(null)).toBeNull();
  });
});
