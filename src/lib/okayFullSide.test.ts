// "Anything except mods I don't want" on a bow: its part 2 had no plan at all, only "internal: desecrate from … leads to …, which is not
// in the lattice" (2026-12-30). A full side's junk was taken out of an empty pool, a rounding residue was left, and a bone
// landed a fourth prefix 1.5e-16 of the time. Both kernels build the bone's odds, so both are asked.

import { afterAll, describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { DEFAULT_KERNEL, chooseKernel } from '../../packages/optimizer/src/linearKernel.ts';
import { FRACTURE_KEYS } from '../simple/orbOptions.ts';
import { WHITTLING_OMEN } from '../../packages/optimizer/src/cost.ts';
import { runSolve, type SolveRequest } from './solve.ts';

const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
const mod = (id: string, tierDisplay: number) => ({ modId: `Bows/${id}`, tierDisplay });
const held = [mod('LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 4), mod('LocalLightningDamage', 9), mod('LocalPhysicalDamage', 9)];
const okay = (slot: number, need: number, mods: ReturnType<typeof mod>[]) => mods.map((t) => ({ ...t, okay: true, slot, need }));
const part2: SolveRequest = {
  kind: 'item',
  item: { baseId: 'Bows', level: 82, rarity: 'rare', prefixes: held, suffixes: [] },
  targets: [
    held[0]!,
    ...okay(1, 2, [held[1]!, held[2]!, mod('LocalFireDamage', 9), mod('LocalColdDamage', 9), mod('LocalAccuracyRating', 9), mod('LocalPhysicalDamagePercent', 8), mod('IncreasedWeaponElementalDamagePercent', 6)]),
    ...okay(2, 3, [mod('LocalAttributeRequirements', 5), mod('LifeLeechLocalPermyriad', 4), mod('GlobalIncreaseProjectileSkillGemLevelWeapon', 4), mod('AdditionalArrowChanceCanExceed100%', 4)]),
  ],
  spare: { prefixes: 0, suffixes: 0 },
  excluded: [...FRACTURE_KEYS, WHITTLING_OMEN],
  effort: { maxMillis: Infinity, maxNodes: 200, maxSweeps: 1e7, solver: 'policy', fractureOrb: true, stepRoutes: false },
};

afterAll(() => { chooseKernel(DEFAULT_KERNEL); });

describe('a bone on an item whose junk fills a side', () => {
  const solved = (k: 'ts' | 'rust') => {
    expect(chooseKernel(k)).toBe(k);
    const r = runSolve(eng, part2);
    return 'markov' in r ? r.markov : r;
  };
  for (const k of ['ts', 'rust'] as const) {
    it(`never lands a fourth mod there, so the craft has a plan (${k})`, () => {
      expect(solved(k)).toMatchObject({ bound: 'exact', feasible: true });
    }, 300_000);
  }
});
