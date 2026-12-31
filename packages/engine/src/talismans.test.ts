import { describe, it, expect } from 'vitest';
import { loadPatch } from './loadPatch.ts';
import { bossOmenAllowed, desecrationBoneFor } from './probability.ts';

// Talismans, the Druid's weapon, live in 0.5 (added 2026-11-16 through refresh.mjs EXTRA_BASES).
const data = loadPatch('data/patches/0.5.0');

describe('Talismans', () => {
  const t = data.bases.get('Talismans')!;
  it('are one row answering to every released talisman, with a weighted pool', () => {
    expect((t.bases ?? []).length).toBeGreaterThan(20);
    expect(t.bases).toContain('Changeling Talisman');
    const ids = [...t.pools.normal.prefixes, ...t.pools.normal.suffixes];
    expect(ids.length).toBeGreaterThan(20);
    for (const id of ids) for (const tier of data.mods.get(id)!.tiers) expect(tier.weight, id).toBeGreaterThan(0);
    expect(t.assumedWeights).toBeUndefined();
  });

  /** A Jawbone "Desecrates a Rare Weapon or Quiver"; the boss omens work on a "Weapon or Jewellery". */
  it('are desecrated with a Jawbone, and take the boss omens', () => {
    expect(desecrationBoneFor('Talismans')).toBe('jawbone');
    expect(bossOmenAllowed('Talismans')).toBe(true);
    expect(t.pools.desecrated.prefixes.length + t.pools.desecrated.suffixes.length).toBe(18);
  });
});
