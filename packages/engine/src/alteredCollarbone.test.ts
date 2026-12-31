import { describe, it, expect } from 'vitest';
import { loadPatch, loadShippedPatch } from './loadPatch.ts';
import { resolveMods } from './resolveMods.ts';
import { desecrationProbability } from './probability.ts';
import type { ItemState } from './types.ts';

// The Altered Collarbone's otherworldly (Breach Genesis Tree) mods: read from a real item, and drawn by that bone alone.
// poe2db, Altered Collarbone (read 2026-11-16): 4 amulet, 16 ring and 16 belt modifiers.
const data = loadPatch('data/patches/0.5.0');
const shipped = loadShippedPatch('data/patches/0.5.0');
const altered = (id: string) => {
  const p = data.bases.get(id)!.pools.altered;
  return p ? [...p.prefixes, ...p.suffixes] : [];
};

describe('the Altered Collarbone pools', () => {
  it('hold the counts poe2db lists, on jewellery only', () => {
    expect(altered('Amulets')).toHaveLength(4);
    expect(altered('Rings')).toHaveLength(16);
    expect(altered('Belts')).toHaveLength(16);
    for (const b of data.bases.values()) {
      if (!['Amulets', 'Rings', 'Belts'].includes(b.category)) expect(b.pools.altered).toBeUndefined();
    }
  });

  it('are desecrated mods marked as the Altered Collarbone\'s, in what the browser downloads too', () => {
    for (const id of altered('Rings')) {
      expect(data.mods.get(id)).toMatchObject({ source: 'desecrated', bone: 'altered' });
      expect(shipped.mods.get(id)?.bone).toBe('altered');
    }
  });

  it('never enter an ordinary bone\'s draw', () => {
    const amulets = data.bases.get('Amulets')!;
    const state: ItemState = { base: amulets, level: 82, rarity: 'rare', prefixes: [], suffixes: [] };
    for (const id of altered('Amulets')) {
      expect(amulets.pools.desecrated.prefixes.includes(id) || amulets.pools.desecrated.suffixes.includes(id)).toBe(false);
      expect(desecrationProbability(data, state, id)).toBe(0);
      expect(desecrationProbability(data, state, id, { altered: true })).toBeGreaterThan(0);
    }
  });
});

describe('reading a pasted item that holds one', () => {
  it('resolves the line to its otherworldly mod', () => {
    const r = resolveMods(shipped, shipped.bases.get('Amulets')!, ['Gain 15% of Physical Damage as Extra Cold Damage'], { level: 82 });
    expect(r.unresolved).toEqual([]);
    expect(r.resolved[0]!.modId).toBe('Amulets/Altered_AmuletColdDamageAsPortionOfDamage');
  });

  /** A ring's ordinary carved Exposure Effect (10-15%) and the otherworldly one (25-35%) print alike. */
  it('tells a ring’s two Exposure Effect mods apart by the roll', () => {
    const ring = (line: string) => resolveMods(shipped, shipped.bases.get('Rings')!, [line], { level: 82 }).resolved[0]?.modId;
    expect(ring('12% increased Exposure Effect')).toBe('Rings/Desecrated_ExposureEffect');
    expect(ring('30% increased Exposure Effect')).toBe('Rings/Altered_RingExposureEffect');
  });
});
