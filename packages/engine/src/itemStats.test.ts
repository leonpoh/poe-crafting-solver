import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { itemStats, itemStatsRange, type BaseStats, type StatRoll, type StatSlots } from './itemStats.ts';

/**
 * Items the GAME printed, against what this module works out from the shipped base numbers and the shipped mod
 * mapping (data/simple/item_stats.json). Sources:
 *   - a player's Warmonger Bow (Ctrl+C, 2026-11-18) and Sinister Quarterstaff (Ctrl+Alt+C, 2026-11-19), both already
 *     fixtures of src/lib/pasteItem.test.ts;
 *   - Exiled Exchange 2's parser fixtures (github.com/Kvan7/Exiled-Exchange-2, renderer/specs/Parser/items.ts, MIT)
 *     and the trade-site listings saved beside them (renderer/specs/docs/fetchResponses.json), copied by players
 *     across several leagues.
 * A base whose numbers changed in a later patch is not asserted on the number that changed: the item was copied
 * before the change, and this data is today's. Each such case says which number and why.
 *
 * Every item here was copied on 0.5 or earlier, so these read the 0.5.5 numbers as they shipped
 * (data/patches/frozen-0.5.5/item_stats.json): 1.0 moved weapon base damage and turned the flat local crit
 * modifier into an increased one. What 1.0 changed is checked on the shipped file at the end.
 */
interface Data { bases: Record<string, BaseStats>; ambiguous: string[]; mods: Record<string, StatSlots | { byTier: StatSlots[] }> }
const data = JSON.parse(readFileSync('data/patches/frozen-0.5.5/item_stats.json', 'utf8')) as Data;
const shipped = JSON.parse(readFileSync('data/simple/item_stats.json', 'utf8')) as Data;
const base = (name: string): BaseStats => {
  const b = data.bases[name];
  if (!b) throw new Error(`no base numbers for ${name}`);
  return b;
};
/** A modifier by its id, with the values the item shows. */
const mod = (id: string, ...values: number[]): StatRoll => {
  const s = data.mods[id];
  if (!s || 'byTier' in s) throw new Error(`no single slot list for ${id}`);
  return { slots: s, values };
};
/** A line this app has no modifier id for (a socketed rune's), placed by hand. */
const rune = (key: 'physInc', v: number): StatRoll => ({ slots: [[key]], values: [v] });

describe('weapons, against the numbers the game printed', () => {
  it('Warmonger Bow, +30% quality: 471-763, 10.00%, 1.20', () => {
    const s = itemStats(base('Warmonger Bow'), [
      rune('physInc', 40), // 40% increased Physical Damage (rune)
      mod('Bows/LocalBaseCriticalStrikeChance', 5),
      // "254% increased Physical Damage" is the hybrid's and the plain prefix's values summed by the game: one total.
      { slots: [['physInc']], values: [254] },
      mod('Bows/LocalPhysicalDamage', 36, 65), // desecrated
    ], 30);
    expect(s.damage.phys).toEqual([471, 763]);
    expect(s.crit).toBe(10);
    expect(s.attacksPerSecond).toBe(1.2);
  });

  it('Sinister Quarterstaff (Sanctified), +30% quality: 632-1,051, 17.00%, 1.83', () => {
    const s = itemStats(base('Sinister Quarterstaff'), [
      rune('physInc', 40),
      mod('Quarterstaves/LocalPhysicalDamagePercent', 206),
      mod('Quarterstaves/LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 73, 177),
      mod('Quarterstaves/LocalPhysicalDamage', 61, 102),
      mod('Quarterstaves/LocalBaseCriticalStrikeChance', 5),
      mod('Quarterstaves/LocalIncreasedAttackSpeed', 31),
    ], 30);
    expect(s.damage.phys).toEqual([632, 1051]);
    expect(s.crit).toBe(17);
    expect(s.attacksPerSecond).toBe(1.83);
  });

  it('Gemini Crossbow, +20% quality: 74-231 Physical, 10-273 Lightning, 5.00%, 1.89', () => {
    const s = itemStats(base('Gemini Crossbow'), [
      rune('physInc', 18),
      mod('Crossbows/LocalLightningDamage', 10, 273),
      mod('Crossbows/LocalPhysicalDamage', 24, 51),
      mod('Crossbows/LocalIncreasedAttackSpeed', 18),
    ], 20);
    expect(s.damage.phys).toEqual([74, 231]);
    expect(s.damage.lightning).toEqual([10, 273]);
    expect(s.crit).toBe(5);
    expect(s.attacksPerSecond).toBe(1.89);
    // The trade site's own DPS for this listing (EE2's weaponPHYSICAL 152.5 and weaponLIGHTNING 141.5, × 1.89).
    expect(s.physDps).toBeCloseTo(152.5 * 1.89, 6);
    expect(s.eleDps).toBeCloseTo(141.5 * 1.89, 6);
  });

  it('Obliterator Bow, +20% quality: 288-534, 47-92 Fire, 8.45%, 1.27', () => {
    const s = itemStats(base('Obliterator Bow'), [
      rune('physInc', 38),
      mod('Bows/LocalPhysicalDamagePercent', 151),
      mod('Bows/LocalPhysicalDamage', 21, 39), // desecrated
      mod('Bows/LocalFireDamage', 47, 92),
      mod('Bows/LocalIncreasedAttackSpeed', 15),
      mod('Bows/LocalBaseCriticalStrikeChance', 3.45),
    ], 20);
    expect(s.damage.phys).toEqual([288, 534]);
    expect(s.damage.fire).toEqual([47, 92]);
    expect(s.crit).toBe(8.45);
    expect(s.attacksPerSecond).toBe(1.27);
  });

  it('an older Obliterator Bow, +23% quality: 375-693 and 9.40% (its 1.15 attacks per second is the base before a patch moved it to 1.10)', () => {
    const s = itemStats(base('Obliterator Bow'), [
      rune('physInc', 36),
      mod('Bows/LocalPhysicalDamage', 32, 59), // fractured
      { slots: [['physInc']], values: [188] }, // 134 + 54, summed by the game
      mod('Bows/LocalBaseCriticalStrikeChance', 4.4), // desecrated
    ], 23);
    expect(s.damage.phys).toEqual([375, 693]);
    expect(s.crit).toBe(9.4);
    // The same bow at +25%: 381-705.
    expect(itemStats(base('Obliterator Bow'), [rune('physInc', 36), mod('Bows/LocalPhysicalDamage', 32, 59), { slots: [['physInc']], values: [188] }], 25).damage.phys).toEqual([381, 705]);
  });

  it('Siege Crossbow, +29% quality: 414-1,043 (its attack speed is from an older base)', () => {
    const s = itemStats(base('Siege Crossbow'), [
      rune('physInc', 36),
      mod('Crossbows/LocalPhysicalDamagePercent', 173),
      mod('Crossbows/LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 78, 175),
      mod('Crossbows/LocalPhysicalDamage', 54, 94),
      mod('Crossbows/LocalIncreasedAttackSpeed', 25),
    ], 29);
    expect(s.damage.phys).toEqual([414, 1043]);
  });

  it('trade listings: Crumbling Maul, Twin Crossbow, Cannonade Crossbow, Heavy Greathammer, Smooth Quarterstaff, Pointed Maul', () => {
    const maul = itemStats(base('Crumbling Maul'), [{ slots: [['coldMin'], ['coldMax']], values: [30, 45] }]);
    expect([maul.damage.phys, maul.damage.cold, maul.crit, maul.attacksPerSecond]).toEqual([[62, 75], [30, 45], 8, 1.1]);
    const twin = itemStats(base('Twin Crossbow'), [mod('Crossbows/LocalPhysicalDamage', 8, 20), mod('Crossbows/LocalColdDamage', 41, 63), mod('Crossbows/LocalIncreasedAttackSpeed', 16)]);
    expect([twin.damage.phys, twin.damage.cold, twin.attacksPerSecond]).toEqual([[28, 102], [41, 63], 1.86]);
    const cannonade = itemStats(base('Cannonade Crossbow'), [mod('Crossbows/LocalFireDamage', 12, 20), mod('Crossbows/LocalColdDamage', 2, 5)]);
    expect([cannonade.damage.phys, cannonade.damage.fire, cannonade.damage.cold, cannonade.attacksPerSecond]).toEqual([[23, 90], [12, 20], [2, 5], 1.65]);
    const hammer = itemStats(base('Heavy Greathammer'), [{ slots: [['physMin'], ['physMax']], values: [21, 33] }, { slots: [['speedInc']], values: [5] }]);
    expect([hammer.damage.phys, hammer.crit, hammer.attacksPerSecond]).toEqual([[115, 160], 5, 1.16]);
    const staff = itemStats(base('Smooth Quarterstaff'), [mod('Quarterstaves/LocalPhysicalDamagePercent', 22)]);
    expect([staff.damage.phys, staff.crit, staff.attacksPerSecond]).toEqual([[72, 96], 0, 1.5]);
    const pointed = itemStats(base('Pointed Maul'), [{ slots: [['physInc']], values: [20] }, { slots: [['speedInc']], values: [13] }]);
    expect([pointed.damage.phys, pointed.crit, pointed.attacksPerSecond]).toEqual([[82, 122], 6.5, 1.24]);
  });

  it('a white base prints its own numbers', () => {
    const s = itemStats(base('Temple Maul'), []);
    expect([s.damage.phys, s.crit, s.attacksPerSecond]).toEqual([[35, 72], 5, 1.2]);
    expect(itemStats(base('Rider Bow'), []).damage.phys).toEqual([36, 61]);
  });
});

describe('defences', () => {
  it('Divine Crown, normal, +9% quality: 60 Energy Shield (55 × 1.09; its Armour was 160 before a patch made it 197)', () => {
    expect(itemStats(base('Divine Crown'), [], 9).es).toBe(60);
  });

  it('flat and increased add up before quality multiplies, a hybrid counting toward both defences', () => {
    // Path of Building's Item.lua: (base + flat) × (1 + inc) × (1 + quality).
    const s = itemStats({ armour: 100, es: 30 }, [
      { slots: [['armour'], ['es']], values: [20, 10] },
      { slots: [['armourInc', 'esInc']], values: [50] },
    ], 20);
    expect(s.armour).toBe(Math.round(120 * 1.5 * 1.2));
    expect(s.es).toBe(Math.round(40 * 1.5 * 1.2));
  });

  it('a shield\'s block rounds down', () => {
    expect(itemStats({ armour: 10, block: 25 }, [{ slots: [['blockInc']], values: [19] }]).block).toBe(29);
  });
});

describe('the range a plan can land in', () => {
  it('low takes every roll at its bottom, high at its top', () => {
    const r = itemStatsRange(base('Striking Quarterstaff'), [
      { slots: data.mods['Quarterstaves/LocalPhysicalDamagePercent'] as StatSlots, ranges: [[170, 179]] },
      { slots: data.mods['Quarterstaves/LocalIncreasedAttackSpeed'] as StatSlots, ranges: [[26, 28]] },
    ], 20);
    expect(r.low.damage.phys).toEqual([Math.round(53 * 2.7 * 1.2), Math.round(111 * 2.7 * 1.2)]);
    expect(r.high.damage.phys).toEqual([Math.round(53 * 2.79 * 1.2), Math.round(111 * 2.79 * 1.2)]);
    expect(r.low.attacksPerSecond).toBe(1.76);
    expect(r.high.attacksPerSecond).toBe(1.79);
    expect(r.high.physDps!).toBeGreaterThan(r.low.physDps!);
  });
});

describe('the data', () => {
  it('a base the data lists twice with different numbers is left out, never guessed', () => {
    for (const n of data.ambiguous) expect(data.bases[n], n).toBeUndefined();
    expect(data.ambiguous).toContain('Ascetic Garb');
  });

  it('a hidden implicit folds into the base: a Smithing Hammer\'s damage is half Fire, a Crackling Quarterstaff adds 1-35 Lightning', () => {
    expect(base('Smithing Hammer')).toMatchObject({ phys: [5, 9], fire: [5, 9] });
    expect(base('Crackling Quarterstaff')).toMatchObject({ phys: [5, 22], lightning: [1, 35] });
  });

  it('a global modifier is not a local one: gloves\' "Adds # to # Fire damage to Attacks" moves no number', () => {
    const ids = Object.keys(data.mods);
    expect(ids.some((id) => id.startsWith('Gloves') && /Fire/.test(id) && /Damage/.test(id))).toBe(false);
  });
});

describe('1.0: the local crit modifier is an increase of the base crit, not an addition', () => {
  it('ships Bows/LocalCriticalStrikeChance as critInc, and multiplies the base crit by it', () => {
    const slots = shipped.mods['Bows/LocalCriticalStrikeChance'];
    expect(slots).toEqual([['critInc']]);
    const bow: BaseStats = { crit: 5, attackTime: 909, phys: [10, 20] };
    const s = itemStats(bow, [{ slots: slots as StatSlots, values: [30] }], 0);
    expect(s.crit).toBe(6.5); // 5% * (1 + 30%)
  });
});
