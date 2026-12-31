import { describe, it, expect } from 'vitest';
import { loadPatch } from './loadPatch.ts';
import { desecrationBoneFor } from './probability.ts';

// Bases added 2026-11-16 through the data pipeline (tools/refresh/refresh.mjs EXTRA_BASES).
const data = loadPatch('data/patches/0.5.0');
const base = (id: string) => {
  const b = data.bases.get(id);
  if (!b) throw new Error(`no base ${id}`);
  return b;
};
const carvedTexts = (id: string) => {
  const p = base(id).pools.desecrated;
  return new Set([...p.prefixes, ...p.suffixes].map((m) => data.mods.get(m)!.text));
};

describe('Str/Dex/Int armour', () => {
  it('has one row per slot, answering to the Grand bases', () => {
    expect(base('Body_Armours_str_dex_int').bases).toEqual(expect.arrayContaining(['Grand Regalia', 'Grasping Mail', 'Sacrificial Regalia', 'Garment']));
    expect(base('Boots_str_dex_int').bases).toContain('Grand Cuisses');
    expect(base('Gloves_str_dex_int').bases).toContain('Grand Manchettes');
    expect(base('Helmets_str_dex_int').bases).toContain('Grand Visage');
  });

  /** poe2db publishes no weights for this pool (apply_weights.mjs), so every plan on it is an estimate. */
  it('is flagged as carrying assumed weights, and has no weight left at the placeholder 1', () => {
    for (const id of ['Body_Armours_str_dex_int', 'Boots_str_dex_int', 'Gloves_str_dex_int', 'Helmets_str_dex_int']) {
      expect(base(id).assumedWeights, id).toBe(true);
      for (const m of [...base(id).pools.normal.prefixes, ...base(id).pools.normal.suffixes]) {
        for (const t of data.mods.get(m)!.tiers) expect(t.weight, m).toBeGreaterThan(1);
      }
    }
  });

  /** Its carved pool is built from the six sibling pages; RePoE's spawn lists allow these on it. */
  it('rolls the carved mods no attribute rules out, restricted ones included', () => {
    const helm = carvedTexts('Helmets_str_dex_int');
    expect(helm.has('#% increased Critical Damage Bonus')).toBe(true);
    expect(helm.has('#% increased Glory generation')).toBe(true);
    expect(carvedTexts('Gloves_str_dex_int').size).toBe(13); // 17 before 1.0 removed Daze, Bleeding, Poison and Incision
    expect(carvedTexts('Boots_str_dex_int').size).toBe(15);
    expect(desecrationBoneFor(base('Helmets_str_dex_int').category)).toBe('rib');
  });
});

describe('the Trarthan Cannon', () => {
  it('is its own row, with the cannon-only grenade suffixes the plain crossbow lacks', () => {
    expect(base('Crossbows_cannon').bases).toEqual(['Trarthan Cannon']);
    expect(base('Crossbows_cannon').pools.normal.suffixes).toContain('Crossbows_cannon/GrenadeProjectiles');
    expect(base('Crossbows').pools.normal.suffixes.some((id) => id.endsWith('/GrenadeProjectiles'))).toBe(false);
    expect(desecrationBoneFor(base('Crossbows_cannon').category)).toBe('jawbone');
  });
});
