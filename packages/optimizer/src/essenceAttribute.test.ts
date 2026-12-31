import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { stepProbability } from '../../engine/src/index.ts';
import { essenceRivals } from '../../engine/src/probability.ts';
import type { ItemState, PlacedMod } from '../../engine/src/types.ts';
import { GameEmulator } from './audit/gameEmulator.ts';
import type { Prices } from './cost.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { markovFromItem } from './markovFromItem.ts';

// The Essence of the Infinite gives "Strength, Dexterity or Intelligence": one the base can roll, at random. Until
// 2026-12-31 the plan counted the one asked for as certain (POE2_HTC's fix of 2026-12-22, checked against the item's text).
const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const put = (modId: string, k = 0): PlacedMod => ({ modId, tierName: data.mods.get(modId)!.tiers[k]!.name });
const item = (base: string, rarity: 'magic' | 'rare', prefixes: PlacedMod[], suffixes: PlacedMod[]): ItemState =>
  ({ base: data.bases.get(base)!, level: 82, rarity, prefixes, suffixes });
const pct = (a: string): string => `Amulets/PerfectEssence_Percentage${a}`;

describe('the Essence of the Infinite picks an attribute', () => {
  it.each([
    ['Boots_int', 'Intelligence', 1], ['Boots_dex_int', 'Intelligence', 1 / 2], ['Boots_dex_int', 'Dexterity', 1 / 2],
    ['Body_Armours_str_dex_int', 'Strength', 1 / 3],
  ])('%s, %s: %s', (base, attr, want) => {
    expect(stepProbability(data, item(base, 'magic', [put(`${base}/IncreasedLife`)], []), { currency: 'essence', add: `${base}/Essence_${attr}` })).toBeCloseTo(want, 12);
  });

  it('a Perfect one on an amulet: a third of the removal\'s odds, and never one the item holds already', () => {
    const held = item('Amulets', 'rare', [put('Amulets/IncreasedLife')], [put('Amulets/FireResistance')]);
    expect(stepProbability(data, held, { currency: 'perfect-essence', add: pct('Dexterity'), remove: 'Amulets/FireResistance' })).toBeCloseTo(1 / 6, 12);
  });

  it('names one modifier everywhere else', () => {
    for (const b of data.bases.values()) {
      for (const id of [...b.pools.essence.prefixes, ...b.pools.essence.suffixes]) {
        const m = data.mods.get(id)!;
        if (!m.tiers[0]!.name.endsWith('of the Infinite')) expect(essenceRivals(data, b.pools.essence, m), id).toEqual([]);
      }
    }
  });

  // Three wanted prefixes and one junk suffix: the omen takes the suffix, a third of the essences land Intelligence, and
  // a wrong attribute is the only suffix the next one takes. Three tries on average.
  const ONLY: Prices = { currency: { [`essence:perfect:${pct('Intelligence')}`]: 10 }, omens: { OmenofDextralCrystallisation: 1 } };
  const full = item('Amulets', 'rare', ['IncreasedLife', 'IncreasedMana', 'BaseSpirit'].map((x) => put(`Amulets/${x}`)), [put('Amulets/FireResistance')]);
  it('is tried again over its own wrong attribute: three tries at 11 each', () => {
    const r = markovFromItem(data, ONLY, full, [...full.prefixes.map((p) => ({ modId: p.modId })), { modId: pct('Intelligence') }],
      { tolerance: 1e-12, replay: { runs: 20_000, seed: 4, emulator: new GameEmulator(data).emulate } });
    expect(r.expectedCost).toBeCloseTo(33, 6);
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(Math.abs(r.replay.meanCost - 33) / r.replay.stdErr).toBeLessThan(4);
  });

  it.each([true, false])('a two-attribute armour from white plays out at its stated cost (game emulator: %s)', (emulated) => {
    const base = 'Gloves_dex_int';
    const white: ItemState = { base: data.bases.get(base)!, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
    const r = markovFromItem(data, { ...prices, currency: { ...prices.currency } }, white,
      [{ modId: `${base}/IncreasedLife`, minTierIndex: 6 }, { modId: `${base}/Essence_Intelligence`, minTierIndex: 2 }],
      { restartCost: 5, replay: { runs: 10_000, seed: 9, ...(emulated ? { emulator: new GameEmulator(data).emulate } : {}) } });
    expect(r.bound).toBe('exact');
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(Math.abs(r.replay.meanCost - r.expectedCost) / r.replay.stdErr, `${r.expectedCost} played ${r.replay.meanCost}`).toBeLessThan(4);
  }, 120_000);
});
