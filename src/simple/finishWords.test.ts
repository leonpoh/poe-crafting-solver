import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listMods } from '../lib/engine.ts';
import { fillValues } from './ItemCard.tsx';
import { landedRange, shortName } from './finishWords.ts';

// THE NUMBERS ALONE, in the "You'll probably get something better" card's table and odds bars: a modifier of two lines
// ("#% increased Armour" and "+# to maximum Life") has a per cent on one number and none on the other.
const data = loadShippedPatch('data/patches/0.5.0');
const modsOf = (baseId: string) => {
  const { prefixes, suffixes } = listMods(data, baseId);
  return new Map([...prefixes, ...suffixes].map((m) => [m.id, m]));
};

describe('shortName', () => {
  it('leaves no number of an added damage line behind', () => {
    // "Adds to 3 Physical Damage to Attacks", "Adds 1 to Cold damage to Attacks": the lowest tier's own number (2026-12-30).
    const mods = modsOf('Gloves_dex_int');
    expect(shortName('Gloves_dex_int/PhysicalDamage', mods, 'en')).toBe('Adds Physical Damage to Attacks');
    expect(shortName('Gloves_dex_int/ColdDamage', mods, 'en')).toBe('Adds Cold damage to Attacks');
    expect(shortName('Daggers/LocalPhysicalDamage', modsOf('Daggers'), 'en')).toBe('Adds Physical Damage');
    expect(shortName('Gloves_dex_int/IncreasedLife', mods, 'en')).toBe('Life');
  });
});

describe('landedRange', () => {
  it('writes a per cent only on the number that is one', () => {
    const mods = modsOf('Body_Armours_str');
    const id = 'Body_Armours_str/LocalIncreasedArmourAndLife';
    const [armour, life] = mods.get(id)!.tiers.find((t) => t.display === 1)!.values;
    expect(landedRange({ modId: id, tier: 1 }, mods)).toBe(`${armour}% / ${life}`);
  });

  it('gives each number of every shipped modifier the sign its own line prints', () => {
    const wrong: string[] = [];
    let mixed = 0;
    for (const baseId of data.bases.keys()) {
      const mods = modsOf(baseId);
      for (const m of mods.values()) {
        for (const tier of m.tiers) {
          if (tier.values.length === 0) continue;
          const line = fillValues(m.text, tier.values).join('\n');
          const parts = landedRange({ modId: m.id, tier: tier.display }, mods).split(' / ');
          // The item's own line, read left to right: each value where it is printed, and whether a % follows it.
          let from = 0;
          const printed = tier.values.map((v) => {
            const shown = /[–-]/.test(v) ? `(${v})` : v;
            const at = line.indexOf(shown, from);
            if (at < 0) return v;
            from = at + shown.length;
            return line[from] === '%' ? `${v}%` : v;
          });
          if (new Set(printed.map((p) => p.endsWith('%'))).size > 1) mixed++;
          if (parts.join() !== printed.join()) wrong.push(`${m.id} ${tier.display}: ${parts.join(' / ')} for ${line}`);
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(mixed).toBeGreaterThan(100);
  });
});
