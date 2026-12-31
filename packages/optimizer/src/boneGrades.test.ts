import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../engine/src/loadPatch.ts';
import { ANCIENT_BONE_FLOOR, desecrationOmenForMod } from '../../engine/src/probability.ts';
import type { ItemState, Mod } from '../../engine/src/types.ts';
import { loadFrozenPrices, withoutPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import { pricesForBase, type Prices } from './cost.ts';
import { createActionSpace, reachableFloors, type ActionDef } from './markovActions.ts';
import { FLAG_NONE, decodeState, encodeState, sideIndexOf, type McTarget } from './markovState.ts';

// Ancient bones and the orb floors in the MDP. The Echoes omen is hand-computed beside the other offer
// cases in markovEssenceDesecrate.test.ts.
const data = loadPatch('data/patches/0.5.0');
// FROZEN, as for every assertion computed from prices, without its Ancient bones (each test states the Ancient
// price it needs) and without the Omen of Abyssal Echoes (with it priced every draw is offered with the omen;
// its offers are tested in markovEssenceDesecrate.test.ts).
const frozen = withoutPrices(loadFrozenPrices(), 'desecrate_ancient', 'OmenofAbyssalEchoes');
const wands = data.bases.get('Wands')!;
// Three Wand mods at their TOP tier, where a floor matters most.
const TOP = ['Wands/IncreasedMana', 'Wands/WandMoreSpellDamage', 'Wands/Intelligence'];
const top = (id: string): number => data.mods.get(id)!.tiers.length - 1;
const listOf = (ids: readonly string[]): McTarget[] => ids.map((id) => {
  const mod = data.mods.get(id)!;
  return { mods: [{ mod, minIndex: top(id) }], type: mod.type, fractured: false };
});
const withAncient = (price: number): Prices => ({ ...frozen, bones: { ...frozen.bones, jawbone_ancient: price } });
const wandSpace = (prices: Prices) => {
  const list = listOf(TOP);
  return createActionSpace({
    data, prices: pricesForBase(prices, wands), level: 82, pools: wands.pools, list,
    side: sideIndexOf(list), desecratable: true, bossTargetable: true,
  });
};
const emptyRare = decodeState(encodeState(0, 0, 0, 0, FLAG_NONE, 'rare'));
/** P(one draw lands any target). */
const hit = (a: ActionDef): number => {
  let p = 0;
  for (const [k, q] of a.dist) if (decodeState(k).present !== 0) p += q;
  return p;
};
const isBone = (a: ActionDef, grade: 'preserved' | 'ancient'): boolean =>
  a.action.currency === 'desecrate' && !a.action.boss && !a.action.side && !a.action.echoes
  && (grade === 'ancient') === (a.action.ancient === true);

describe('an Ancient bone: "Minimum Modifier Level: 40"', () => {
  it('draws at modifier level 40, so a top tier turns up more often than from a Preserved bone', () => {
    const acts = wandSpace(withAncient(5)).actionsOf(emptyRare);
    const preserved = acts.find((a) => isBone(a, 'preserved'))!;
    const ancient = acts.find((a) => isBone(a, 'ancient'))!;
    // Measured 1.35% → 2.56% per draw on these three.
    expect(hit(ancient)).toBeGreaterThan(hit(preserved) * 1.5);
  });

  it('is never offered where the sheet does not price it — an absent price is not a free bone', () => {
    const acts = wandSpace(frozen).actionsOf(emptyRare);
    expect(acts.some((a) => a.action.currency === 'desecrate' && a.action.ancient === true)).toBe(false);
  });

  /** Positions that agree at every OTHER floor could otherwise pass as interchangeable and behave apart
   *  under an Ancient bone or a Perfect Transmute. */
  it('is one of the floors the interchangeability check compares at, beside a Transmute’s 44 and 70', () => {
    expect(reachableFloors(82)).toEqual(expect.arrayContaining([0, 35, ANCIENT_BONE_FLOOR, 44, 50, 70]));
  });

  it('is played where it pays: three top tiers on a Wand cost ~16% less with it, even at 20ex', () => {
    const start: ItemState = { base: wands, level: 82, rarity: 'rare', prefixes: [], suffixes: [] };
    const targets = TOP.map((modId) => ({ modId, minTierIndex: top(modId) }));
    const prices = withAncient(20); // a hundred times this sheet's Preserved jawbone
    // Without Essence of the Abyss on both sides (2026-11-24): its Mark lifts a bone's floor to 33, close to
    // an Ancient bone's 40, so with it the two levers share the saving this measures.
    const abyss = 'essence:perfect:Wands/PerfectEssence_EssenceAbyss';
    const withIt = markovFromItem(data, prices, start, targets, { policy: { excluded: new Set([abyss]) } });
    const without = markovFromItem(data, prices, start, targets, { policy: { excluded: new Set(['desecrate_ancient', abyss]) } });
    expect(withIt.converged && without.converged).toBe(true);
    expect([...withIt.policy.values()].some((a) => a.currency === 'desecrate' && a.ancient === true)).toBe(true);
    // Measured 164,365.3ex → 137,725.4ex.
    expect(withIt.expectedCost).toBeLessThan(without.expectedCost * 0.9);
    // ~2 s before 2026-12-03, ~35 s since: the frozen sheet now prices the Omen of Whittling and the Erasure omens.
  }, 300_000);
});

describe('the MDP’s Perfect Transmute rolls at modifier level 70 too', () => {
  // The glossary's exception (`floorFor`): a mod with no tier at 70 still rolls, at its best tier. Below that nothing does,
  // so the Perfect orb draws from each mod's best tiers alone. (Until 2026-12-30 this read "cannot land".)
  it('still lands a mod whose best tier is below 70, at that tier and no lower', () => {
    const rings = data.bases.get('Rings')!;
    const res = data.mods.get('Rings/AllResistances')!; // best tier ilvl 68
    const best = res.tiers.at(-1)!;
    expect(best.ilvl).toBeLessThan(70);
    const list: McTarget[] = [{ mods: [{ mod: res, minIndex: 0 }], type: res.type, fractured: false }];
    const space = createActionSpace({
      data, prices: pricesForBase(frozen, rings), level: 82, pools: rings.pools, list,
      side: sideIndexOf(list), desecratable: false, bossTargetable: true,
    });
    const acts = space.actionsOf(decodeState(encodeState(0, 0, 0, 0, FLAG_NONE, 'normal')));
    const transmute = (strength: string) =>
      acts.find((a) => a.action.currency === 'transmute' && a.action.strength === strength);
    expect(hit(transmute('greater')!)).toBeGreaterThan(0);
    const perfect = transmute('perfect');
    expect(perfect).toBeDefined(); // the frozen sheet prices it, so the action exists…
    const { prefixes, suffixes } = rings.pools.normal;
    const rolls = (m: Mod): number => {
      const open = m.tiers.filter((t) => t.weight > 0 && t.ilvl <= 82);
      const high = open.filter((t) => t.ilvl >= 70);
      return (high.length > 0 ? high : open.slice(-1)).reduce((a, t) => a + t.weight, 0);
    };
    const all = [...prefixes, ...suffixes].reduce((a, id) => a + rolls(data.mods.get(id)!), 0);
    expect(hit(perfect!)).toBeCloseTo(best.weight / all, 12);
  });
});

/**
 * A boss omen only confines the draw to its boss's carved pool, so a boss none of whose mods the craft
 * wants can only add flagged junk. Those draws are not built — a pruning that was measured, not proved
 * (see `bossesWanted`), and on a weapon it is most of the Desecration actions.
 */
describe('boss draws are built only for a boss whose carved mods the craft wants', () => {
  it('builds none on a weapon craft that wants no carved mod — but still the untargeted draw', () => {
    const acts = wandSpace(withAncient(5)).actionsOf(emptyRare);
    expect(acts.some((a) => a.action.currency === 'desecrate' && a.action.boss !== undefined)).toBe(false);
    expect(acts.some((a) => isBone(a, 'preserved'))).toBe(true);
  });

  it('builds exactly the wanted boss’s draws when a carved mod is a target', () => {
    const carved = data.mods.get(wands.pools.desecrated.suffixes[0]!)!;
    const list: McTarget[] = [...listOf(TOP.slice(0, 2)), { mods: [{ mod: carved, minIndex: 0 }], type: carved.type, fractured: false }];
    const space = createActionSpace({
      data, prices: pricesForBase(frozen, wands), level: 82, pools: wands.pools, list,
      side: sideIndexOf(list), desecratable: true, bossTargetable: true,
    });
    const bosses = new Set(space.actionsOf(emptyRare).flatMap((a) =>
      (a.action.currency === 'desecrate' && a.action.boss ? [a.action.boss] : [])));
    expect([...bosses]).toEqual([desecrationOmenForMod(carved)]);
  });
});
