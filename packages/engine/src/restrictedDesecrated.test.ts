import { describe, it, expect } from 'vitest';
import { loadPatch } from './loadPatch.ts';

// Desecrated mods the game limits by armour attribute (RePoE spawn lists such as `str_armour:0,
// int_armour:0, str_int_armour:0, helmet:1`). Missing from every base until 2026-11-16, because the pool
// builder read poe2db's exclusion tags as inclusions (apply_pools.mjs, keepDesecratedForBase). Checked
// against RePoE and poe2db on all 28 armour/shield/buckler groups: 22 mods, 27 by item class.
const data = loadPatch('data/patches/0.5.0');
const carved = (base: string) => {
  const p = data.bases.get(base)!.pools.desecrated;
  return new Set([...p.prefixes, ...p.suffixes].map((id) => data.mods.get(id)!.text));
};

describe('attribute-restricted desecrated mods', () => {
  const cases: [string, string[], string[]][] = [
    ['#% increased Critical Damage Bonus', ['Helmets_dex', 'Helmets_dex_int', 'Helmets_str_dex'], ['Helmets_str', 'Helmets_int', 'Helmets_str_int']],
    ['#% increased Glory generation', ['Helmets_str', 'Helmets_str_dex', 'Helmets_str_int'], ['Helmets_dex', 'Helmets_int', 'Helmets_dex_int']],
    // 1.0 (2026-12-12) removed the gloves' desecrated Incision mod: it rolls on no gloves now.
    ['#% chance for Attack Hits to apply Incision', [], ['Gloves_int', 'Gloves_dex_int', 'Gloves_str_int', 'Gloves_str', 'Gloves_dex', 'Gloves_str_dex']],
    ['Prevent +#% of Damage from Deflected Hits', ['Body_Armours_dex', 'Body_Armours_dex_int', 'Body_Armours_str_dex'], ['Body_Armours_str', 'Body_Armours_int', 'Body_Armours_str_int']],
    ['#% increased Parried Debuff Magnitude', ['Bucklers', 'Shields_str_dex'], ['Shields_str', 'Shields_str_int']],
    ['#% increased Energy Shield Recharge Rate if you\'ve Blocked Recently', ['Shields_str_int'], ['Shields_str', 'Shields_str_dex', 'Bucklers']],
  ];
  for (const [text, on, off] of cases) {
    it(on.length ? `"${text}" rolls on ${on.join(', ')} and nowhere else` : `"${text}" rolls nowhere`, () => {
      for (const b of on) expect(carved(b).has(text), b).toBe(true);
      for (const b of off) expect(carved(b).has(text), b).toBe(false);
    });
  }

  it('rolls on all six helmets where only shield attributes are excluded', () => {
    for (const b of ['Helmets_str', 'Helmets_dex', 'Helmets_int', 'Helmets_str_dex', 'Helmets_str_int', 'Helmets_dex_int']) {
      expect(carved(b).has('#% of Elemental Damage taken Recouped as Energy Shield'), b).toBe(true);
    }
  });
});
