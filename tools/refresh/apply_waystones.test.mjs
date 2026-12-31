import { describe, it, expect } from 'vitest';
import { buildWaystones, lootOf, shownLines, tierArt, BRACKET_TAGS } from './apply_waystones.mjs';

const mod = (side, group, text) => ({ domain: 'area', generation_type: side, groups: [group], text });
const fakeMods = {
  Fire1: mod('prefix', 'Fire', 'Monsters deal (5-9)% of Damage as Extra Fire\nMonsters have 16% more [Effectiveness|Effectiveness]\n15% more [Waystone|Waystones] found in Area'),
  Fire4: mod('prefix', 'Fire', 'Monsters deal (20-24)% of Damage as Extra Fire\nMonsters have 16% more Effectiveness\n15% more Waystones found in Area'),
  Burn1: mod('suffix', 'Ground', 'Area has patches of Ignited Ground\n14% more [Rarity|Rarity] of Items found in this Area\n15% more Waystones found in Area'),
  Chill1: mod('suffix', 'Ground', 'Area has patches of Chilled Ground\n7% more Pack size\n15% more Waystones found in Area'),
};
const group = (pre, suf) => ({ mods: { prefix: pre, suffix: suf, unique: { Ignored: { Nope: 1 } } } });
const fakeByBase = {
  Waystones: Object.fromEntries(BRACKET_TAGS.map(([tag]) => [`${tag},map,default`,
    tag === 'map_key_highest' ? group({ MapFire: { Fire4: 1 } }, { Burn: { Burn1: 1 }, Chill: { Chill1: 1 } })
      : group({ MapFire: { Fire1: 1 } }, { Burn: { Burn1: 1 } })])),
};

describe('apply_waystones', () => {
  it('reads the game wording: markup to the shown word, ranges kept, one line each', () => {
    expect(shownLines('Monsters deal (5-9)% of Damage\n15% more [Waystone|Waystones] found')).toEqual(['Monsters deal (5–9)% of Damage', '15% more Waystones found']);
    expect(shownLines('-(10-8)% maximum Player Resistances')).toEqual(['-(10–8)% maximum Player Resistances']);
  });

  it('reads the one loot kind a modifier adds, and refuses one with none or two', () => {
    expect(lootOf('x', ['A', '14% more Rarity of Items found in this Area', '15% more Waystones found in Area'])).toEqual({ kind: 'rarity', value: 14, waystones: 15 });
    expect(lootOf('x', ['A', '25% more Magic and Rare Monsters', '10% increased Waystones found in Area'])).toEqual({ kind: 'monsters', value: 25, waystones: 10 });
    expect(() => lootOf('x', ['A', '15% more Waystones found in Area'])).toThrow(/0 loot kinds/);
    expect(() => lootOf('x', ['8% more Pack size', '14% more Rarity of Items found in this Area'])).toThrow(/2 loot kinds/);
  });

  it('builds one bracket per tier tag, with its own tier of each modifier, and never a unique modifier', () => {
    const { brackets, mods } = buildWaystones(fakeMods, fakeByBase);
    expect(brackets.map((b) => b.id)).toEqual(['map_key_low', 'map_key_medium', 'map_key_high', 'map_key_highest']);
    expect(brackets[0].prefixes).toEqual(['Fire1']);
    expect(brackets[3]).toMatchObject({ tiers: [16], prefixes: ['Fire4'], suffixes: ['Burn1', 'Chill1'] });
    expect(mods.Burn1.family).toBe(mods.Chill1.family);
    expect(mods.Fire1.loot).toEqual({ kind: 'effectiveness', value: 16, waystones: 15 });
    expect(mods.Nope).toBeUndefined();
  });

  it('refuses a tag whose groups roll different modifiers', () => {
    const split = { Waystones: { ...fakeByBase.Waystones, 'map_key_low,extra,map,default': group({ MapFire: { Fire4: 1 } }, {}) } };
    expect(() => buildWaystones(fakeMods, split)).toThrow(/must be split/);
  });

  it('finds the picture of each tier', () => {
    expect(tierArt({ 'Metadata/Items/Maps/MapKeyTier7': { visual_identity: { dds_file: 'Art/2DItems/Maps/EndgameMaps/EndgameMap7.dds' } } }))
      .toEqual({ 7: 'Art/2DItems/Maps/EndgameMaps/EndgameMap7.png' });
  });
});
