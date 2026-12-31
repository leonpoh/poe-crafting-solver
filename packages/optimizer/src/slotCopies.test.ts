import { describe, it, expect } from 'vitest';
import { loadPatch, whiteItem } from '../../engine/src/index.ts';
import type { ItemState, PlacedMod } from '../../engine/src/types.ts';
import { GameEmulator } from './audit/gameEmulator.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';
import { routeFrom } from './markovRoute.ts';
import { decodeState } from './markovState.ts';
import { expandSlots, expansionCount, needOf } from './slots.ts';
import type { TierTarget } from './optimize.ts';

// "ANY 2 OF FIRE, COLD AND LIGHTNING RESISTANCE", EACH ROLLED OR FROM AN ESSENCE (2026-12-29). An item can hold a rolled
// Fire Resistance and an Essence's beside it, and the solver counted those as two of the group: part 1 of a two-part
// craft finished there, and part 2 opened at one of two. They are one of the mods asked for (`TierTarget.copyOf`), and the
// second copy is a mod nobody asked for.
const data = loadPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const ELEMENTS = ['Fire', 'Cold', 'Lightning'];
const len = (id: string): number => data.mods.get(id)!.tiers.length;
const at = (id: string, display: number): number => Math.max(0, len(id) - display);
/** The group as the page asks it: each at `tier` or better, and the Essence's copy of each. */
const group = (base: string, tier: number, need: number, tell = true): TierTarget[] => ELEMENTS.flatMap((e): TierTarget[] => {
  const rolled = `${base}/${e}Resistance`;
  const slot = { slot: 1, ...(need > 1 ? { slotNeed: need } : {}) };
  return [{ modId: rolled, minTierIndex: at(rolled, tier), ...slot },
    { modId: `${base}/Essence_${e}Resistance`, minTierIndex: at(`${base}/Essence_${e}Resistance`, 1), ...slot, ...(tell ? { copyOf: rolled } : {}) }];
});
const put = (id: string, display: number): PlacedMod => ({ modId: id, tierName: data.mods.get(id)!.tiers[len(id) - display]!.name });
const rare = (suffixes: PlacedMod[]): ItemState => ({ base: data.bases.get('Rings')!, level: 82, rarity: 'rare', prefixes: [], suffixes });
const FIRE = 'Rings/FireResistance', FIRE2 = 'Rings/Essence_FireResistance', COLD = 'Rings/ColdResistance', COLD2 = 'Rings/Essence_ColdResistance';

describe('a group that needs two different mods, each with two copies', () => {
  const two = group('Rings', 4, 2);
  const cost = (suffixes: PlacedMod[], spare = 1): number =>
    markovFromItem(data, prices, rare(suffixes), two, { spare: { prefixes: 3, suffixes: spare } }).expectedCost;

  it('is finished by two of them, never by one twice', () => {
    expect(cost([put(FIRE, 2), put(COLD, 3)])).toBe(0);
    expect(cost([put(FIRE, 2), put(COLD2, 1)])).toBe(0);
    expect(cost([put(FIRE, 2), put(FIRE2, 1)])).toBeGreaterThan(0);
  }, 120_000);

  it('counts the second copy as a mod nobody asked for: it takes a free slot', () => {
    const three = [put(FIRE, 2), put(FIRE2, 1), put(COLD, 3)];
    expect(cost(three)).toBe(0);
    expect(cost(three, 0)).toBeGreaterThan(0);
  }, 120_000);

  it('expands, for the step planners, into pairs of different mods', () => {
    const pairs = expandSlots(two).map((c) => c.map((t) => t.modId.replace('Rings/', '').replace('Resistance', '')));
    expect(pairs).toHaveLength(12);
    expect(expansionCount(two)).toBe(12);
    expect(pairs.filter((p) => new Set(p.map((x) => x.replace('Essence_', ''))).size < 2)).toEqual([]);
    expect(expandSlots(two).flat().every((t) => t.copyOf === undefined && t.slotNeed === undefined)).toBe(true);
    // Six ways to fill it, three mods: it can never need more than three.
    expect(needOf(group('Rings', 4, 5), [0, 1, 2, 3, 4, 5])).toBe(3);
  });

  it('leaves a group that needs one exactly as it was', () => {
    const solve = (t: TierTarget[]) => markovFromItem(data, prices, whiteItem(data.bases.get('Rings')!, 82), t, { restartCost: 5, keepRoutes: true, spare: { prefixes: 3, suffixes: 2 } });
    const told = solve(ELEMENTS.flatMap((_, i) => group('Rings', 4, 1).slice(2 * i, 2 * i + 2)));
    const plain = solve(group('Rings', 4, 1, false));
    expect(told.expectedCost).toBe(plain.expectedCost);
    expect(told.routes!.keys).toEqual(plain.routes!.keys);
    expect(told.routes!.copies).toBeUndefined();
  }, 120_000);

  it('draws the second copy as in the way, never as a wanted mod', () => {
    // Only an item that starts with both holds them (a Flux makes such a pair): an essence can't add one beside the other.
    const held = whiteItem(data.bases.get('Rings')!, 82);
    const last = (id: string): { modId: string; tierName: string } => ({ modId: id, tierName: data.mods.get(id)!.tiers.at(-1)!.name });
    const r = markovFromItem(data, prices, { ...held, rarity: 'rare', suffixes: [last(FIRE), last(FIRE2)] }, two, { restartCost: 5, keepRoutes: true, spare: { prefixes: 3, suffixes: 1 } });
    const t = r.routes!;
    // The table's own positions: 0 the rolled Fire Resistance, 1 its Essence's copy.
    expect(t.positions.slice(0, 2)).toEqual([[FIRE], [FIRE2]]);
    const both = t.keys.findIndex((k) => { const s = decodeState(k); return s.present === 0b11 && s.rarity === 'rare' && s.blocked === 0 && s.jp === 0 && s.js === 0 && s.flagged === 0; });
    expect(both).toBeGreaterThanOrEqual(0);
    expect(t.goal[both]).toBe(0);
    const node = routeFrom(t, both).nodes.find((n) => n.isStart)!;
    expect(node.present).toEqual([[FIRE]]);
    expect(node.obstacles).toEqual([[FIRE2]]);
  }, 120_000);

  for (const [base, tier, also] of [['Rings', 4, []], ['Boots_dex', 3, []],
    ['Boots_dex', 5, [{ modId: 'Boots_dex/MovementVelocity', minTierIndex: at('Boots_dex/MovementVelocity', 3) }]]] as const) {
    it(`plays out at its stated cost in the game emulator, on two different resistances every time: ${base}${also.length ? ' with Movement Speed' : ''}`, () => {
      const targets = [...also, ...group(base, tier, 2)];
      const ends: ItemState[] = [];
      const r = markovFromItem(data, prices, whiteItem(data.bases.get(base)!, 82), targets, {
        restartCost: 5, spare: { prefixes: 3 - also.length, suffixes: 1 }, whittling: false, catalysts: false,
        replay: { runs: also.length ? 4_000 : 20_000, seed: 7, emulator: new GameEmulator(data).emulate, onStart: () => { ends.length = 0; }, onMove: (_f, _a, _t, goal, item) => { if (goal) ends.push(item); } },
      });
      expect(r.bound).toBe('exact');
      const rp = r.replay!;
      if (!rp.ok) throw new Error(rp.reason);
      expect(ends).toHaveLength(also.length ? 4_000 : 20_000);
      // Read off the item by hand, never by the solver's own rule.
      const wanted = (item: ItemState): number => ELEMENTS.filter((e) => item.suffixes.some((p) =>
        p.modId === `${base}/Essence_${e}Resistance` ? p.tierName === data.mods.get(p.modId)!.tiers.at(-1)!.name
          : p.modId === `${base}/${e}Resistance` && data.mods.get(p.modId)!.tiers.findIndex((x) => x.name === p.tierName) >= at(p.modId, tier))).length;
      expect(ends.filter((e) => wanted(e) < 2 || also.some((t) => !e.prefixes.some((p) => p.modId === t.modId)))).toEqual([]);
      expect(Math.abs(rp.meanCost - r.expectedCost) / rp.stdErr, `stated ${r.expectedCost}, played ${rp.meanCost}`).toBeLessThan(4);
    }, 300_000);
  }
});
