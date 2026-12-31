import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../engine/src/index.ts';
import type { ItemState } from '../../engine/src/index.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';

/**
 * Phase B costs each plan loop by loop (`evalByLoops`, 2026-11-18). It must land on the dense exact costing
 * (`exactEvaluation`) — the sweeps it replaced read costs a hair low (docs/validation.md).
 */
describe('a plan costed loop by loop', () => {
  const real = loadPatch('data/patches/0.5.0');
  const rp = loadFrozenPrices();
  const white: ItemState = { base: real.bases.get('Wands')!, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
  // The craft whose cost the sweeps read lowest on the 32-craft table: three T1 Wand prefixes.
  const top = (id: string): number => {
    const tiers = real.mods.get(id)!.tiers;
    let k = tiers.length - 1;
    while (tiers[k]!.ilvl > 82) k--;
    return k;
  };
  const targets = ['Wands/WandMoreSpellDamage', 'Wands/GlobalIncreaseFireSpellSkillGemLevelWeapon', 'Wands/WandMoreSpellDamageManaHybrid']
    .map((modId) => ({ modId, minTierIndex: top(modId) }));
  // Without the Omen of Whittling, Abyssal Echoes and Ancient bones (priced on the frozen sheet since 2026-12-03):
  // with them the plan reaches 5,792 states, past `DIRECT_MAX_STATES`, and the "dense" costing silently falls
  // back to sweeps (8e-6 from the loop-by-loop cost, whose every state's equation holds to 3e-9).
  const policy = { excluded: new Set(['OmenofWhittling', 'OmenofAbyssalEchoes', 'desecrate_ancient']) };
  const solve = (o: { evalByLoops?: boolean; exactEvaluation?: boolean }) =>
    markovFromItem(real, rp, white, targets, { restartCost: 0, solver: 'policy', policy, ...o });

  it('lands on the dense exact cost, where the sweeps stopped short of it', () => {
    const loops = solve({});
    const dense = solve({ evalByLoops: false, exactEvaluation: true });
    const sweeps = solve({ evalByLoops: false });
    expect(loops.bound).toBe('exact');
    expect(dense.bound).toBe('exact');
    // One plan, two exact costings: they differ only by rounding. 1e-12 apart until Essence of the Abyss
    // joined (2026-11-24); its marked states put 4.8e-11 between them, on the very same policy.
    expect(Math.abs(loops.expectedCost - dense.expectedCost) / dense.expectedCost).toBeLessThan(1e-10);
    // …and the sweeps read it low (measured 2026-11-18 on the shipped sheet: 3.2e-4).
    expect(sweeps.expectedCost).toBeLessThan(dense.expectedCost * (1 - 1e-6));
  });
});
