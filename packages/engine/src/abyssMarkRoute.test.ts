import { describe, it, expect } from 'vitest';
import { moveCheck } from './emulate.ts';
import { loadShippedPatch } from './loadPatch.ts';
import { stepProbability } from './plan.ts';
import type { ItemState, PlacedMod } from './types.ts';

// The Mark of the Abyssal Lord and a bone's modifier, in the step routes.
//
// The game refuses an Essence of the Abyss on an item holding a desecrated modifier, even one it would take off, and a
// Desecration on an item with the Mark replaces the Mark (the maintainer, 2026-12-31 and 2026-11-24). The solver, the
// simulator and the audit's emulator all keep to it; the step routes scored both moves as if they left the two modifiers
// side by side (found 2026-12-31 by checking every step of random routes against the simulator).

const data = loadShippedPatch('data/patches/0.5.0');
const foci = data.bases.get('Foci')!;
const MARK = 'Foci/PerfectEssence_EssenceAbyss';
const BONE = 'Foci/Desecrated_CurseEffectiveness';
const placed = (modId: string, more: Partial<PlacedMod> = {}): PlacedMod => ({ modId, tierName: data.mods.get(modId)!.tiers[0]!.name, ...more });
const rare = (prefixes: PlacedMod[], suffixes: PlacedMod[]): ItemState => ({ base: foci, level: 82, rarity: 'rare', prefixes, suffixes });
const mana = 'Foci/IncreasedMana';

describe('an Essence of the Abyss in a step route', () => {
  const essence = { currency: 'perfect-essence', add: MARK, remove: mana } as const;

  it('scores 0 beside a desecrated modifier, as the simulator refuses it', () => {
    const item = rare([placed(mana)], [placed(BONE)]);
    expect(moveCheck(data, item, { kind: 'perfect-essence', modId: MARK }).ok).toBe(false);
    expect(stepProbability(data, item, essence)).toBe(0);
  });

  it('scores 0 beside an ordinary modifier a bone placed', () => {
    expect(stepProbability(data, rare([placed(mana)], [placed('Foci/ColdResistance', { desecrated: true })]), essence)).toBe(0);
  });

  it('scores 0 where it would take the desecrated modifier itself off', () => {
    expect(stepProbability(data, rare([], [placed(BONE)]), { ...essence, remove: BONE })).toBe(0);
  });

  it('still lands on an item without one, and other Perfect Essences still land beside one', () => {
    expect(stepProbability(data, rare([placed(mana)], [placed('Foci/ColdResistance')]), essence)).toBeCloseTo(1 / 2, 12);
    const other = foci.pools.essence.suffixes.find((id) => data.mods.get(id)!.source === 'perfect_essence')!;
    expect(stepProbability(data, rare([placed(mana)], [placed(BONE)]), { currency: 'perfect-essence', add: other, remove: mana })).toBeGreaterThan(0);
  });
});

describe('a Desecration on the Mark in a step route', () => {
  const bone = { currency: 'desecrate', add: BONE } as const;

  it('scores 0: the bone replaces the Mark, and a step can only add beside it', () => {
    expect(stepProbability(data, rare([placed(MARK), placed(mana)], []), bone)).toBe(0);
  });

  it('still lands once the Mark is off, or where the Mark is fractured and no bone takes it', () => {
    expect(stepProbability(data, rare([placed(mana)], []), bone)).toBeGreaterThan(0);
    expect(stepProbability(data, rare([placed(MARK, { fractured: true }), placed(mana)], []), bone)).toBeGreaterThan(0);
  });
});
