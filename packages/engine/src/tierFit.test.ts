import { describe, it, expect } from 'vitest';
import { within, tierFit } from './tierFit.ts';
import type { Mod } from './types.ts';
import { parseItemText } from './parseItem.ts';

/**
 * One tier check serves two readers that meet a "reduced" mod with opposite signs. Its range is stored
 * negative; pasted text prints the magnitude and a profile API sends the signed value. Until 2026-09-10
 * only the text half read, so every "reduced" line from a streamer's profile came back unplaced —
 * profileItems.test.ts holds the real line that exposed it.
 */
describe('within — a "reduced" range, read from either side', () => {
  it('accepts the printed magnitude and the signed stat value alike', () => {
    expect(within([-35, -35], 35)).toBe(true);
    expect(within([-35, -35], -35)).toBe(true);
    expect(within([-13, -11], 12)).toBe(true);
    expect(within([-13, -11], -12)).toBe(true);
  });

  it('still rejects a roll the tier cannot produce, in either sign', () => {
    expect(within([-35, -35], 30)).toBe(false);
    expect(within([-35, -35], -30)).toBe(false);
    expect(within([-13, -11], 14)).toBe(false);
  });

  /** Magnitude is for negative ranges only: a positive range taking any sign would let a misread fit. */
  it('compares a positive range raw, so a negative value never fits it', () => {
    expect(within([10, 20], 15)).toBe(true);
    expect(within([10, 20], -15)).toBe(false);
  });
});

/**
 * SANCTIFICATION: each modifier's values multiplied by a random 78–122% (poe2db, Sanctified Items). So a
 * sanctified roll can land between two tiers or below the worst, not only above the best.
 */
describe('a sanctified roll, wherever it lands', () => {
  const sprint: Mod = { id: 'X/Sprint', source: 'normal', type: 'prefix', family: 'Sprint', tags: [], text: '#% increased Movement Speed while Sprinting',
    tiers: [{ name: 'low', ilvl: 45, weight: 1, ranges: [[10, 14]] }, { name: 'high', ilvl: 78, weight: 1, ranges: [[17, 23]] }] };

  it('between two tiers: the tier whose range is nearest, flagged', () => {
    // 16% sits between 10–14 and 17–23; it is 1 from the high tier and 2 from the low one.
    expect(tierFit(sprint, [16], 83)).toEqual({ names: ['high'], sanctified: true });
    expect(tierFit(sprint, [15], 83)).toEqual({ names: ['low'], sanctified: true });
  });

  it('on a tie, the LOWER tier, so a target never asks for more than the item shows', () => {
    // 15.5 is 1.5 from both.
    expect(tierFit(sprint, [15.5], 83)).toEqual({ names: ['low'], sanctified: true });
  });

  it('below the worst tier, within 78% of it: that tier', () => {
    expect(tierFit(sprint, [8], 83)).toEqual({ names: ['low'], sanctified: true });
  });

  it('too far from every tier to be Sanctification: not read at all', () => {
    expect(tierFit(sprint, [7], 83)).toEqual({ names: [], sanctified: false });
  });

  it('a roll that fits a tier is left alone', () => {
    expect(tierFit(sprint, [12], 83)).toEqual({ names: ['low'], sanctified: false });
  });

  it('only the tiers the item level allows', () => {
    // At ilvl 60 only the low tier rolls, and 16 is over it: a scaled roll of it, never an ordinary one (2026-12-30: a level 24
    // ring's prefix and suffix Item Rarity, added up in one line, were read as one ordinary roll of the prefix's only tier).
    expect(tierFit(sprint, [16], 60)).toEqual({ names: ['low'], sanctified: true });
  });

  // "Above every tier" is judged against the tiers the item's level can roll, as every other reading here is.
  // Until 2026-12-03 it was judged against the mod's best tier at any level: an item level 60 roll over
  // everything was read as a tier that needs level 78, which the item can never hold.
  const life: Mod = { id: 'X/Life', source: 'normal', type: 'prefix', family: 'Life', tags: [], text: '+# to maximum Life',
    tiers: [
      { name: 'worst', ilvl: 1, weight: 1, ranges: [[10, 14]] },
      { name: 'middle', ilvl: 45, weight: 1, ranges: [[17, 23]] },
      { name: 'best', ilvl: 78, weight: 1, ranges: [[25, 30]] },
    ] };

  it('above every tier the item level allows: the best of THOSE, never one the level cannot roll', () => {
    expect(tierFit(life, [31], 60)).toEqual({ names: ['middle'], sanctified: true });
    // With no level, or one that rolls every tier, the best tier is still the answer.
    expect(tierFit(life, [31])).toEqual({ names: ['best'], sanctified: true });
    expect(tierFit(life, [31], 83)).toEqual({ names: ['best'], sanctified: true });
  });

  it('a level below every tier of the mod: not read as any tier', () => {
    const late: Mod = { ...life, tiers: life.tiers.slice(1) };
    expect(tierFit(late, [31], 30)).toEqual({ names: [], sanctified: false });
  });
});

describe('a Sanctified item in pasted text', () => {
  it('reads the flag, and does not take it for a modifier', () => {
    const p = parseItemText(['Item Class: Boots', 'Rarity: Rare', 'X', 'Daggerfoot Shoes', '--------', 'Item Level: 83',
      '--------', '+41% to Cold Resistance', '--------', 'Sanctified'].join('\n'))!;
    expect(p.sanctified).toBe(true);
    expect(p.mods).toHaveLength(1);
  });
});
