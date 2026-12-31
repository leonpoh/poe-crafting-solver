import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { stepProbability } from '../../engine/src/index.ts';
import type { ItemState, PlacedMod } from '../../engine/src/types.ts';
import { currencyKey, pricesForBase, type Prices } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import { optimizeFromItem } from './fromItem.ts';

// THE ALTERED COLLARBONE, PLANNED. Its otherworldly mods (pools.altered) are drawn only by it, at an ASSUMED
// weight (ALTERED_ASSUMED_WEIGHT, apply_altered.mjs: 1,700, about one bone in four offering one on a ring),
// and it is priced as its own bone (`collarbone_altered` → `desecrate_altered`).

const data = loadShippedPatch('data/patches/0.5.0');
const frozen = loadFrozenPrices();
const WANTED = 'Rings/Altered_RingMinionCooldownRecovery';

function placed(id: string): PlacedMod {
  const t = data.mods.get(id)!.tiers;
  return { modId: id, tierName: t[t.length - 1]!.name };
}
const ring = (): ItemState => ({
  base: data.bases.get('Rings')!, level: 82, rarity: 'rare',
  prefixes: [placed('Rings/IncreasedLife')], suffixes: [placed('Rings/FireResistance')],
});
const targets = [{ modId: 'Rings/IncreasedLife' }, { modId: 'Rings/FireResistance' }, { modId: WANTED }];
const withAltered = (price: number | undefined): Prices => {
  const { collarbone_altered: _drop, ...bones } = frozen.bones ?? {};
  return { ...frozen, bones: price === undefined ? bones : { ...bones, collarbone_altered: price } };
};

describe('the Altered Collarbone', () => {
  it('carries its otherworldly mods at the assumed weight', () => {
    for (const id of [...data.bases.get('Rings')!.pools.altered!.prefixes, ...data.bases.get('Rings')!.pools.altered!.suffixes]) {
      expect(data.mods.get(id)!.tiers.map((t) => t.weight)).toEqual([1700]);
    }
  });

  it('is priced as its own bone, and only on an amulet, ring or belt', () => {
    expect(currencyKey({ currency: 'desecrate', altered: true })).toBe('desecrate_altered');
    const p = withAltered(2888);
    expect(pricesForBase(p, data.bases.get('Rings')!, 82).currency.desecrate_altered).toBe(2888);
    expect(pricesForBase(p, data.bases.get('Belts')!, 82).currency.desecrate_altered).toBe(2888);
    expect(pricesForBase(p, data.bases.get('Wands')!, 82).currency.desecrate_altered).toBeUndefined();
    expect(pricesForBase(withAltered(undefined), data.bases.get('Rings')!, 82).currency.desecrate_altered).toBeUndefined();
  });

  it('is the only bone whose step lands an otherworldly mod', () => {
    const item = ring();
    const altered = stepProbability(data, item, { currency: 'desecrate', add: WANTED, altered: true });
    // One mod among the ring's suffix draw, three offers: a percent or two at the assumed weight.
    expect(altered).toBeGreaterThan(0.002);
    expect(altered).toBeLessThan(0.05);
    expect(stepProbability(data, item, { currency: 'desecrate', add: WANTED })).toBe(0);
    // An ordinary desecrated mod comes as often as by a Preserved bone: the otherworldly ones are among the other offers.
    const carved = 'Rings/Desecrated_CooldownRecovery';
    const plain = stepProbability(data, item, { currency: 'desecrate', add: carved });
    const viaAltered = stepProbability(data, item, { currency: 'desecrate', add: carved, altered: true });
    expect(viaAltered).toBeGreaterThan(0);
    expect(viaAltered).toBeCloseTo(plain, 12);
    // Not on a base it cannot desecrate.
    const wand: ItemState = { base: data.bases.get('Wands')!, level: 82, rarity: 'rare', prefixes: [], suffixes: [] };
    expect(stepProbability(data, wand, { currency: 'desecrate', add: 'Wands/IncreasedCastSpeed', altered: true })).toBe(0);
  });

  it('is planned by the true-cost solve for an otherworldly target, and only then', () => {
    const r = markovFromItem(data, withAltered(2888), ring(), targets);
    expect(r.feasible).toBe(true);
    expect([...r.policy.values()].some((a) => a.currency === 'desecrate' && a.altered === true)).toBe(true);
    // Without the bone priced, nothing can draw the mod.
    expect(markovFromItem(data, withAltered(undefined), ring(), targets).feasible).toBe(false);
    // An ordinary carved target never spends it: a Preserved bone draws that without the dilution, cheaper.
    const carved = markovFromItem(data, withAltered(0.01), ring(),
      [{ modId: 'Rings/IncreasedLife' }, { modId: 'Rings/FireResistance' }, { modId: 'Rings/Desecrated_CooldownRecovery' }]);
    expect([...carved.policy.values()].some((a) => a.currency === 'desecrate' && a.altered === true)).toBe(false);
  });

  it('is the bone the step routes name for an otherworldly target', () => {
    const r = optimizeFromItem(data, withAltered(2888), ring(), targets);
    const steps = r.frontier.flatMap((p) => p.steps);
    expect(steps.some((s) => s.currency === 'desecrate' && s.add === WANTED && s.altered === true)).toBe(true);
  });
});
