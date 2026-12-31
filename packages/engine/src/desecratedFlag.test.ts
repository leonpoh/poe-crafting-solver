import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData, PlanStep } from './index.ts';
import { evaluatePlanFrom, planStates, withAffix } from './index.ts';

// `ItemState.desecrated` is what lets an Omen of Light annul a desecrated mod (`annulProbability`). Every
// add went through `withAffix`, which rebuilt the item without the flag, so the first Exalt or Chaos after
// a Desecration (or on a pasted item holding one) wiped it, and a later Light annul of that same mod
// scored 0: a legal route was priced as impossible.
describe('the desecrated flag survives later adds', () => {
  const mod = (id: string, source: Mod['source'], type: 'prefix' | 'suffix', family: string): Mod =>
    ({ id, source, type, family, tags: [], text: null, tiers: [{ name: 't1', ilvl: 1, weight: 100, ranges: [] }] });
  const base: ItemBase = {
    id: 'S', name: 'S', category: 'C',
    pools: {
      normal: { prefixes: ['NP1', 'NP2'], suffixes: ['NS1'] },
      desecrated: { prefixes: [], suffixes: ['DS1'] },
      essence: { prefixes: [], suffixes: [] },
    },
  };
  const data: PatchData = {
    patch: 't',
    mods: new Map([
      ['NP1', mod('NP1', 'normal', 'prefix', 'Fp1')], ['NP2', mod('NP2', 'normal', 'prefix', 'Fp2')],
      ['NS1', mod('NS1', 'normal', 'suffix', 'Fs1')], ['DS1', mod('DS1', 'desecrated', 'suffix', 'Fd1')],
    ]),
    bases: new Map([['S', base]]),
  };
  const rare: ItemState = {
    base, level: 100, rarity: 'rare',
    prefixes: [{ modId: 'NP1', tierName: 't1' }], suffixes: [{ modId: 'DS1', tierName: 't1' }], desecrated: true,
  };

  it('withAffix keeps the flag', () => {
    expect(withAffix(rare, 'prefix', { modId: 'NP2', tierName: 't1' }).desecrated).toBe(true);
  });

  it('withAffix leaves an unflagged item unflagged', () => {
    const { desecrated: _dropped, ...plain } = rare;
    expect('desecrated' in withAffix(plain, 'prefix', { modId: 'NP2', tierName: 't1' })).toBe(false);
  });

  it('a pasted desecrated item: Exalt, then an Omen of Light annul of the desecrated mod is certain', () => {
    const steps: PlanStep[] = [
      { currency: 'exalt', add: 'NP2' },
      { currency: 'annul', remove: 'DS1', omen: 'light' },
    ];
    expect(planStates(data, rare, steps)[1]?.desecrated).toBe(true);
    const r = evaluatePlanFrom(data, rare, steps);
    expect(r.steps[1]?.prob).toBeCloseTo(1, 12);
  });
});
