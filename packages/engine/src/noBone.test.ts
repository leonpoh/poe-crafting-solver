import { describe, it, expect } from 'vitest';
import { desecrationBoneFor, desecrationOfferChance, desecrationProbability, stepProbability } from './index.ts';
import { loadShippedPatch } from './loadPatch.ts';
import type { ItemState } from './types.ts';

// A base no bone desecrates (`NO_BONE`, probability.ts: the Precursor Tablets) gives a Desecration no chance at all.
// The plain bone draws from the base's NORMAL pool too, so its draw was never empty there: every ordinary mod scored
// above 0 as a Desecration's offer while the game emulator refuses the move (planVsEmulator.test.ts, 2026-12-17).
// Only the missing bone price kept it out of plans. A Trap takes the Jawbone since 2026-12-17 (1.0's `weapon` tag).

const data = loadShippedPatch('data/patches/0.5.0');
const boneless = [...data.bases.values()].filter((b) => desecrationBoneFor(b.category) === undefined);
const rare = (baseId: string): ItemState => ({ base: data.bases.get(baseId)!, level: 82, rarity: 'rare', prefixes: [], suffixes: [] });

describe('a base no bone desecrates', () => {
  it('is every Precursor Tablet in the shipped data, and nothing else', () => {
    expect(boneless).not.toHaveLength(0);
    expect(boneless.filter((b) => !b.id.startsWith('Tablets_'))).toEqual([]);
  });

  for (const base of boneless) {
    it(`${base.id}: no mod comes from a Desecration`, () => {
      const item = rare(base.id);
      const pool = [...base.pools.normal.prefixes, ...base.pools.normal.suffixes, ...base.pools.desecrated.prefixes, ...base.pools.desecrated.suffixes];
      expect(pool.length).toBeGreaterThan(0);
      const scored = pool.filter((id) => desecrationProbability(data, item, id) > 0
        || desecrationOfferChance(data, item, id) > 0
        || stepProbability(data, item, { currency: 'desecrate', add: id }) > 0);
      expect(scored).toEqual([]);
    });
  }

  it('a base with a bone still desecrates (the guard is by category, not a blanket 0)', () => {
    const boots = rare('Boots_dex_int');
    const id = boots.base.pools.normal.prefixes[0]!;
    expect(desecrationProbability(data, boots, id)).toBeGreaterThan(0);
    expect(stepProbability(data, boots, { currency: 'desecrate', add: id })).toBeGreaterThan(0);
  });

  // 1.0's trap bases carry `weapon` and a desecrated pool of their own: a Jawbone, which offers those mods.
  it('a Trap takes the Jawbone and can be offered its own desecrated mods', () => {
    expect(desecrationBoneFor('Traps')).toBe('jawbone');
    const trap = rare('Traps');
    const carved = [...trap.base.pools.desecrated.prefixes, ...trap.base.pools.desecrated.suffixes];
    expect(carved.length).toBeGreaterThan(0);
    for (const id of carved) expect(stepProbability(data, trap, { currency: 'desecrate', add: id })).toBeGreaterThan(0);
  });
});
