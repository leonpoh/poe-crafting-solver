import { describe, expect, it } from 'vitest';
import type { ItemState } from '../../engine/src/index.ts';
import { loadPatch } from '../../engine/src/index.ts';
import { markovFromItem } from './markovFromItem.ts';
import { loadFrozenPrices } from './frozenPrices.ts';

/**
 * The lattice is limited by the POSITIONS it tracks, never by how many mods the player names (2026-12-16, a
 * player's amulet: twelve named mods in "any 1 of 3" and "any 2 of 5" groups was refused with "target names
 * more than 9 candidate mods"). Mods of one family in one "any 1 of" group merge into a single position, so
 * naming more of them costs the lattice nothing, and refusing them on their count refused crafts that fit.
 */
describe('how many mods a craft may name', () => {
  const real = loadPatch('data/patches/0.5.0');
  const prices = loadFrozenPrices();
  const amulets = real.bases.get('Amulets')!;
  const white: ItemState = { base: amulets, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
  const A = (id: string, extra: { slot?: number } = {}) => ({ modId: `Amulets/${id}`, ...extra });

  it('solves ten named mods that make six positions, which the old count of nine refused', () => {
    // The five skill-level suffixes share a family: any one of them is one position.
    const skills = ['Melee', 'MinionSpell', 'Projectile', 'Spell', 'Trap'].map((k) => A(`GlobalIncrease${k}SkillGemLevel`, { slot: 1 }));
    const targets = [...skills, A('IncreasedLife', { slot: 2 }), A('EnergyShield', { slot: 2 }),
      A('GlobalEnergyShieldPercent', { slot: 2 }), A('FireResistance'), A('ColdResistance')];
    expect(targets.length).toBe(10);
    const r = markovFromItem(real, prices, white, targets, { solver: 'policy', restartCost: 0 });
    expect(r.reason).toBeUndefined();
    expect(r.feasible).toBe(true);
    expect(Number.isFinite(r.expectedCost)).toBe(true);
    // ~8 s alone; the real-data MDP tests' allowance under a parallel suite.
  }, 120_000);
});
