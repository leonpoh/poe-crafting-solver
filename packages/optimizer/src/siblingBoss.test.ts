import { describe, expect, it } from 'vitest';
import { whiteItem } from '../../engine/src/index.ts';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { auditCraft } from './audit/auditCraft.ts';
import { PROJECT_RULES } from './audit/gameEmulator.ts';
import { loadFrozenPrices } from './frozenPrices.ts';

// A wanted mod of two families can have a mod in the way on the other side (an obstacle) and one beside it on its own
// side that only blocks it. With the first on the item, the wanted mod can't land anyway, so the second is plain junk,
// as every other draw reads it. A boss omen's draw still landed it as the wanted mod blocked, a state no item can be in:
// the solve stopped on "not in the lattice", and the craft got no plan at all (2026-12-29).
describe('a boss omen draws a mod beside one that already keeps the wanted mod off', () => {
  const data = loadShippedPatch('data/patches/0.5.0');
  const prices = loadFrozenPrices();
  for (const base of ['Bows', 'Spears']) {
    it(`${base}: Attack Speed, and more with a Companion, has a plan the game agrees with`, () => {
      const a = auditCraft(data, prices, whiteItem(data.bases.get(base)!, 82), [{ modId: `${base}/Desecrated_CompanionDamage_2` }], {
        runs: 2000, seed: 7, minSamples: 300, rules: PROJECT_RULES, solve: { restartCost: 100, spare: { prefixes: 2, suffixes: 2 } },
      });
      expect(a.result.reason).toBeUndefined();
      expect(a.bound).toBe('exact');
      expect(a.refused).toBeUndefined();
      expect(a.odds.flatMap((o) => o.impossible.map((x) => `${o.state} ${o.action} → ${x.to}`))).toEqual([]);
      expect(Math.abs(a.z)).toBeLessThan(4);
    }, 120_000);
  }
});
