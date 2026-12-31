import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { EN_T } from '../lib/i18n.ts';
import { boxStats, numbersIn, orBetter, statsFor, STAT_QUALITY } from './itemStatLines.ts';

// The browser's copy of the data (no `tiers[].stats`): the box reads only ranges from it, and the slots from
// data/simple/item_stats.json.
const data = loadShippedPatch('data/patches/0.5.0');
const t = EN_T.t;

describe('the item box\'s own numbers', () => {
  it('a white Striking Quarterstaff: its base damage, crit and speed, at 20% quality, exact', () => {
    const s = boxStats(data, t, 'Striking Quarterstaff', [])!;
    // 1.0's base: 51-107 × 1.20 = 61.2-128.4; 1000 / 741 ms = 1.35 attacks a second.
    expect(s.lines).toEqual([
      'Physical Damage: 61–128',
      'Critical Hit Chance: 10.00%',
      'Attacks per Second: 1.35',
      'Physical DPS: 127.6',
    ]);
    expect(s.note).toBe(`Worked out at ${STAT_QUALITY}% quality, without runes.`);
  });

  it('a target of Tier 1 mods: every number runs from the lowest rolls to the highest', () => {
    const s = boxStats(data, t, 'Striking Quarterstaff', [
      { modId: 'Quarterstaves/LocalPhysicalDamagePercent', tierDisplay: 1 }, // 170-179%
      { modId: 'Quarterstaves/LocalPhysicalDamage', tierDisplay: 1 }, // Adds (34-51) to (58-86)
      { modId: 'Quarterstaves/LocalIncreasedAttackSpeed', tierDisplay: 1 }, // 26-28%
    ])!;
    // (51+34) × 2.70 × 1.2 = 275.4 → 275 … (51+51) × 2.79 × 1.2 = 341.5 → 341; (107+58) × 2.70 × 1.2 = 534.6 → 535 …
    // (107+86) × 2.79 × 1.2 = 646.2 → 646. 1.3495 × 1.26 = 1.70 … × 1.28 = 1.73.
    expect(s.lines.slice(0, 3)).toEqual([
      'Physical Damage: (275–341) to (535–646)',
      'Critical Hit Chance: 10.00%',
      'Attacks per Second: 1.70–1.73',
    ]);
    expect(s.lines[3]).toBe(`Physical DPS: ${(((275 + 535) / 2) * 1.70).toFixed(1)}–${(((341 + 646) / 2) * 1.73).toFixed(1)}`);
    expect(s.note).toMatch(/lowest roll to its highest/);
  });

  it('an "or better" target runs from its own tier\'s lowest roll up to Tier 1\'s highest', () => {
    const t3 = statsFor(data, 'Striking Quarterstaff', [{ modId: 'Quarterstaves/LocalIncreasedAttackSpeed', tierDisplay: 3 }])!;
    const t3up = statsFor(data, 'Striking Quarterstaff', [{ modId: 'Quarterstaves/LocalIncreasedAttackSpeed', tierDisplay: 3, upTo: 1 }])!;
    expect(t3up.low).toEqual(t3.low);
    expect(t3up.high.attacksPerSecond).toBe(1.73); // 1.3495 × 1.28, Tier 1's 28%
    expect(t3.high.attacksPerSecond!).toBeLessThan(1.73);
  });

  it('a mod that moves no shown number (Accuracy, a resistance) changes nothing', () => {
    const plain = statsFor(data, 'Striking Quarterstaff', []);
    const more = statsFor(data, 'Striking Quarterstaff', [{ modId: 'Quarterstaves/LocalAccuracyRating', tierDisplay: 1 }]);
    expect(more).toEqual(plain);
  });

  it('a known roll is used as it is: a pasted "Adds 61 to 102" (above its tier, Sanctified) reads 61 and 102', () => {
    const s = statsFor(data, 'Sinister Quarterstaff', [
      { modId: 'Quarterstaves/LocalPhysicalDamage', tierDisplay: 1, values: numbersIn(['Adds 61 to 102 Physical Damage']) },
    ])!;
    // 1.0's base 54-90: (54+61) × 1.2 = 138; (90+102) × 1.2 = 230.4 → 230.
    expect(s.low.damage.phys).toEqual([138, 230]);
    expect(s.high).toEqual(s.low);
  });

  it('armour pieces show their defences; a ring, a belt and an unknown base show nothing', () => {
    const s = boxStats(data, t, 'Vile Robe', [{ modId: 'Body_Armours_int/LocalEnergyShieldPercent', tierDisplay: 1 }]);
    expect(s?.lines[0]).toMatch(/^Energy Shield: \d+–\d+$/);
    expect(boxStats(data, t, 'Gold Ring', [])).toBeUndefined();
    expect(boxStats(data, t, 'Plate Belt', [])).toBeUndefined();
    expect(boxStats(data, t, undefined, [])).toBeUndefined();
    expect(boxStats(data, t, 'Ascetic Garb', [])).toBeUndefined(); // two bases share the name: no guess
  });

  it('a shield shows its block chance, then its defences', () => {
    const s = boxStats(data, t, 'Polished Targe', [])!;
    expect(s.lines).toEqual(['Block chance: 25%', 'Armour: 113', 'Evasion Rating: 102']);
  });

  it('a weapon with two damage types adds a total', () => {
    const s = boxStats(data, t, 'Crackling Quarterstaff', [])!;
    expect(s.lines).toContain('Lightning Damage: 1–35');
    expect(s.lines.some((l) => l.startsWith('Total DPS: '))).toBe(true);
  });

  it('the left-out note names the "any of" mods', () => {
    expect(boxStats(data, t, 'Striking Quarterstaff', [], true)!.note).toMatch(/“any of” mods are not counted/);
  });
});

// A target "or better" can only land on a tier the item level rolls: its numbers stop at the best such tier, never at
// Tier 1's top when Tier 1 needs a higher level (the Quarterstaff's physical % Tier 1, 170-179%, needs level 82).
describe('orBetter: the best tier a target may land at, by item level', () => {
  const pct = 'Quarterstaves/LocalPhysicalDamagePercent'; // tier 3 135-154% (60), tier 2 155-169% (75), tier 1 170-179% (82)
  it('runs up to Tier 1 where the level rolls it, and to the best tier it rolls where not', () => {
    expect(orBetter(data, pct, 3, 82)).toEqual({ modId: pct, tierDisplay: 3, upTo: 1 });
    expect(orBetter(data, pct, 3, 80)).toEqual({ modId: pct, tierDisplay: 3, upTo: 2 });
    expect(orBetter(data, pct, 2, 80)).toEqual({ modId: pct, tierDisplay: 2 });
    expect(orBetter(data, pct, 1, 82)).toEqual({ modId: pct, tierDisplay: 1 });
  });
  it('a level-80 staff asking Tier 3 physical % reads at most 169%, not 179%', () => {
    const at = (level: number) => boxStats(data, t, 'Striking Quarterstaff', [orBetter(data, pct, 3, level)])!.lines[0];
    // 51 × (2.35..2.69) × 1.2 = 143.8..164.6; 107 × (2.35..2.69) × 1.2 = 301.7..345.4. Tier 1 (2.79): 170.7, 358.2.
    expect(at(80)).toBe('Physical Damage: (144–165) to (302–345)');
    expect(at(82)).toBe('Physical Damage: (144–171) to (302–358)');
  });
});
