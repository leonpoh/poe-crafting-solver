import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from './index.ts';
import {
  addNormalAffixProbability, essenceForcedProbability, familiesOf, familyAvailable, itemFamilies,
} from './index.ts';

// A CRAFTED modifier (Essence, Perfect Essence, Alloy) keeps to its family like any other. The game's own glossary, "Crafted
// Modifiers" (RePoE keywords.json, client 1.0.1): "An item can only have one Crafted Modifier, but they otherwise behave
// identically to other Modifiers." Until 2026-12-31 they had groups of their own here (`crafted:FireResistance`), read off
// three items of 2026-09-15 that held a crafted and a rolled resistance. All three pairs were resistances, which a Perfect
// Flux turns into one another after the craft, so they said nothing about the essence.
const mk = (id: string, source: Mod['source'], family = 'FireResistance'): Mod => ({
  id, source, type: 'suffix', family, tags: [], text: id,
  tiers: [{ name: 't1', ilvl: 1, weight: 100, ranges: [] }],
});
const ROLLED = mk('ROLLED', 'normal');
const TWIN = mk('TWIN', 'normal'); // ROLLED's own family, for the rule that did NOT change
const FILLER = mk('FILLER', 'normal', 'ColdResistance'); // another family, so it never blocks ROLLED
const ESSENCE = mk('ESSENCE', 'essence');
const PERFECT = mk('PERFECT', 'perfect_essence'); // an Alloy is this source too — see `alloy`
const CARVED = mk('CARVED', 'desecrated');
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: {
    normal: { prefixes: [], suffixes: ['ROLLED', 'TWIN', 'FILLER'] },
    desecrated: { prefixes: [], suffixes: ['CARVED'] },
    essence: { prefixes: [], suffixes: ['ESSENCE', 'PERFECT'] },
  },
};
const data: PatchData = {
  patch: 't',
  mods: new Map([ROLLED, TWIN, FILLER, ESSENCE, PERFECT, CARVED].map((m) => [m.id, m])),
  bases: new Map([['B', base]]),
};
const holding = (rarity: ItemState['rarity'], ...ids: string[]): ItemState => ({
  base, level: 100, rarity, prefixes: [], suffixes: ids.map((modId) => ({ modId, tierName: 't1' })),
});

describe('a crafted modifier keeps to its family', () => {
  it('has the plain group, as a rolled and a desecrated one have', () => {
    for (const m of [ESSENCE, PERFECT, ROLLED, CARVED]) expect(familiesOf(m)).toEqual(['FireResistance']);
    expect([...itemFamilies(data, holding('rare', 'ESSENCE', 'FILLER'))].sort()).toEqual(['ColdResistance', 'FireResistance']);
  });

  it('collides with a rolled, a desecrated and another crafted one, either way round', () => {
    for (const [on, next] of [['ROLLED', ESSENCE], ['PERFECT', ROLLED], ['ESSENCE', PERFECT], ['CARVED', ESSENCE], ['CARVED', ROLLED], ['ROLLED', CARVED]] as const) {
      expect(familyAvailable(data, holding('rare', on), next), `${next.id} beside ${on}`).toBe(false);
    }
    expect(familyAvailable(data, holding('rare', 'FILLER'), ESSENCE)).toBe(true);
  });
});

// The half that matters: a rule the probability math does not read is a rule the app does not have.
describe('the rule reaches the numbers', () => {
  it('keeps an Exalt off the family a crafted modifier holds', () => {
    expect(addNormalAffixProbability(data, holding('rare', 'PERFECT'), 'exalt', 'ROLLED')).toBe(0);
    expect(addNormalAffixProbability(data, holding('rare', 'PERFECT'), 'exalt', 'FILLER')).toBe(1);
  });

  it('keeps an Essence off an item that holds its family rolled', () => {
    expect(essenceForcedProbability(data, holding('magic', 'ROLLED'), 'ESSENCE')).toBe(0);
    expect(essenceForcedProbability(data, holding('magic', 'FILLER'), 'ESSENCE')).toBe(1);
  });
});
