import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listMods } from '../lib/engine.ts';
import { essenceFirst, ordersToTry, placesOf } from './orders';

const P = ['fire', 'cold', 'lightning'];
const S = ['crit', 'critDmg', 'melee', 'speed'];

describe('ordersToTry', () => {
  it('splits a white-base craft both ways', () => {
    expect(ordersToTry(P, S, undefined, 'auto')).toEqual(['prefixes', 'suffixes']);
    expect(ordersToTry(P, S, undefined, 'suffixes')).toEqual(['suffixes']);
  });

  it('never splits away the wanted prefixes a held item already has', () => {
    // A player's Quarterstaff with its three T1 prefixes: "suffixes first" would rebuild them in step 2.
    expect(ordersToTry(P, S, ['fire', 'cold', 'lightning'], 'auto')).toEqual(['whole']);
    expect(ordersToTry(P, S, ['fire', 'cold', 'lightning'], 'suffixes')).toEqual(['whole']);
  });

  it('keeps a split whose first side holds the mods already there', () => {
    expect(ordersToTry(P, S, ['crit'], 'auto')).toEqual(['suffixes', 'whole']);
    expect(ordersToTry(P, S, ['junk'], 'auto')).toEqual(['prefixes', 'suffixes', 'whole']);
    expect(ordersToTry(P, S, ['junk'], 'prefixes')).toEqual(['prefixes', 'whole']);
  });

  it('weighs a held item all at once too, the plan that can set it aside for a new base', () => {
    expect(ordersToTry(P, S, [], 'auto')).toEqual(['prefixes', 'suffixes', 'whole']);
    expect(ordersToTry(P, S, undefined, 'auto')).not.toContain('whole');
  });

  it('keeps a white-base craft to the splits, whatever the order asked', () => {
    for (const split of ['auto', 'prefixes', 'suffixes'] as const) expect(ordersToTry(P, S, undefined, split)).not.toContain('whole');
  });

  it('solves one side only as a whole', () => {
    expect(ordersToTry(P, [], ['fire'], 'auto')).toEqual(['whole']);
  });
});

// Until 2026-12-30 only the rolled mod's id was looked for, and a group counted as unmade until every one of its mods was on the
// item: a belt with a crafted Cold Resistance, and a ring with one of "any 1 of Fire or Cold", were split at a side already done.
// Part 2 was then priced and drawn from an item with that mod and nothing else on it.
describe('a held item with a side already done another way', () => {
  const life = [{ modId: 'life', tierDisplay: 4, slot: 2 }, { modId: 'Essence_life', tierDisplay: 2, slot: 2 }];
  const cold = [{ modId: 'cold', tierDisplay: 4, slot: 1 }, { modId: 'Essence_cold', tierDisplay: 2, slot: 1 }];
  const asked = new Set(['life', 'cold', 'fire']);
  const orders = (suffixes: Parameters<typeof placesOf>[0], held: readonly { modId: string; tierDisplay: number }[]) =>
    ordersToTry(placesOf(life, asked, held), placesOf(suffixes, asked, held), held.map((h) => h.modId), 'auto');

  it('solves an item with the Essence copy of its one suffix all at once', () => {
    expect(orders(cold, [{ modId: 'Essence_cold', tierDisplay: 1 }])).toEqual(['whole']);
    // One too low to be the mod asked for is not that mod.
    expect(orders(cold, [{ modId: 'Essence_cold', tierDisplay: 3 }])).toEqual(['prefixes', 'suffixes', 'whole']);
  });

  it('solves an item with enough of a group all at once, and still splits one with less', () => {
    const any = (need: number) => [{ modId: 'fire', tierDisplay: 4, slot: 1, need }, { modId: 'cold', tierDisplay: 4, slot: 1, need }];
    expect(orders(any(1), [{ modId: 'fire', tierDisplay: 3 }])).toEqual(['whole']);
    expect(orders(any(1), [{ modId: 'fire', tierDisplay: 6 }])).toEqual(['suffixes', 'whole']);
    expect(orders(any(2), [{ modId: 'fire', tierDisplay: 3 }])).toEqual(['suffixes', 'whole']);
    // Two copies of one mod are one of the group.
    const copies = [...any(2), { modId: 'Essence_fire', tierDisplay: 2, slot: 1, need: 2, copyOf: 'fire' }];
    expect(orders(copies, [{ modId: 'fire', tierDisplay: 3 }, { modId: 'Essence_fire', tierDisplay: 1 }])).toEqual(['suffixes', 'whole']);
  });
});

// A wand's "% more Spell Damage" comes from a regular Essence alone, and part 2 starts from a Rare, which takes none. With "Suffixes
// first" picked, part 1 was priced and ended on "Go on to part 2", and part 2 had no plan (2026-12-31).
describe('a side only a regular Essence can finish', () => {
  const data = loadShippedPatch('data/patches/0.5.0');
  const { prefixes, suffixes } = listMods(data, 'Wands_fire');
  const all = [...prefixes, ...suffixes];
  const essence = { modId: 'Wands_fire/Essence_WeaponCasterDamagePrefix', tierDisplay: 1 };
  const mana = { modId: 'Wands/IncreasedMana', tierDisplay: 3 };

  it('knows such a side, and not one another mod can finish', () => {
    expect(essenceFirst([mana, essence], all)).toBe(true);
    expect(essenceFirst([mana], all)).toBe(false);
    expect(essenceFirst([{ ...mana, slot: 1 }, { ...essence, slot: 1 }], all)).toBe(false);
    expect(essenceFirst([{ ...mana, slot: 1, need: 2 }, { ...essence, slot: 1, need: 2 }], all)).toBe(true);
  });

  it('makes that side first, whichever order was picked', () => {
    expect(ordersToTry(P, S, undefined, 'suffixes', 'prefixes')).toEqual(['prefixes']);
    expect(ordersToTry(P, S, undefined, 'prefixes', 'prefixes')).toEqual(['prefixes']);
    expect(ordersToTry(P, S, undefined, 'auto', 'prefixes')).toEqual(['prefixes', 'suffixes']);
  });
});
