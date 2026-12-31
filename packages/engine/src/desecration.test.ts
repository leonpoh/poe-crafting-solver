import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ItemBase, ItemState, Mod, PatchData, PlacedMod } from './index.ts';
import {
  desecrationBossAnySideProbability, desecrationBossProbability, desecrationOfferChance, desecrationOffered,
  desecrationProbability, loadPatch,
} from './index.ts';

const data: PatchData = loadPatch('data/patches/0.5');
const rare = (baseId: string): ItemState =>
  ({ base: data.bases.get(baseId)!, level: 100, rarity: 'rare', prefixes: [], suffixes: [] });

// --- hand-computed on the 0.5 baseline (Amulets has all three boss pools on both slots) ---------
describe('desecration boss omen — hand-computed', () => {
  const amulet = rare('Amulets');

  it('a boss omen picks uniformly among that boss\'s desecrated mods of the slot', () => {
    // Amulets amanamu prefixes = 4 → 1/4; amanamu suffixes = 6 → 1/6 (from the pool tag counts).
    const amanamuPrefix = 'Amulets/DESECRATED_GLOBAL_DEFENCES';       // amanamu-tagged prefix
    const amanamuSuffix = 'Amulets/DESECRATED_INCREASED_MINION_DAMAGE_IF_YOU_HIT_ENEMY'; // amanamu suffix
    expect(desecrationBossProbability(data, amulet, amanamuPrefix, { omen: 'liege' })).toBeCloseTo(1 / 4, 12);
    expect(desecrationBossProbability(data, amulet, amanamuSuffix, { omen: 'liege' })).toBeCloseTo(1 / 6, 12);
  });

  it('0 when the mod does not carry the omen\'s boss tag', () => {
    // An amanamu mod queried under the Kurgal (blackblooded) / Ulaman (sovereign) omens → 0.
    const amanamuPrefix = 'Amulets/DESECRATED_GLOBAL_DEFENCES';
    expect(desecrationBossProbability(data, amulet, amanamuPrefix, { omen: 'blackblooded' })).toBe(0);
    expect(desecrationBossProbability(data, amulet, amanamuPrefix, { omen: 'sovereign' })).toBe(0);
  });

  it('0 for an unknown mod id', () => {
    expect(desecrationBossProbability(data, amulet, 'NOPE', { omen: 'liege' })).toBe(0);
  });
});

// --- D8: WITHOUT a Necromancy side omen the boss draw spans BOTH sides ---------------------------
// The per-slot 1/N above is what a Desecration yields once a Sinistral/Dextral Necromancy omen has
// locked it to one side. Unconstrained, every one of that boss's mods is a candidate regardless of
// side, so the denominator is the whole boss pool. Amulets/amanamu = 4 prefixes + 6 suffixes, which
// makes the two models plainly distinguishable (1/4 or 1/6 constrained vs 1/10 unconstrained).
describe('desecration boss omen, unconstrained (D8) — hand-computed', () => {
  const amulet = rare('Amulets');
  const amanamuPrefix = 'Amulets/DESECRATED_GLOBAL_DEFENCES';                              // family AllDefences
  const amanamuSuffix = 'Amulets/DESECRATED_INCREASED_MINION_DAMAGE_IF_YOU_HIT_ENEMY';
  const otherAmanamuPrefix = 'Amulets/DESECRATED_REMNANT_EFFECT';                          // family RemnantEffect

  it('draws 1-of-10 across both sides, where the side-locked draw would be 1/4 or 1/6', () => {
    expect(desecrationBossAnySideProbability(data, amulet, amanamuPrefix, { omen: 'liege' })).toBeCloseTo(1 / 10, 12);
    expect(desecrationBossAnySideProbability(data, amulet, amanamuSuffix, { omen: 'liege' })).toBeCloseTo(1 / 10, 12);
    // …and the constrained figures it replaces, for contrast.
    expect(desecrationBossProbability(data, amulet, amanamuPrefix, { omen: 'liege' })).toBeCloseTo(1 / 4, 12);
    expect(desecrationBossProbability(data, amulet, amanamuSuffix, { omen: 'liege' })).toBeCloseTo(1 / 6, 12);
  });

  it('an occupied family shrinks the denominator (that candidate can no longer be drawn)', () => {
    // Put one amanamu prefix on the item: its family is taken, so it drops out of the pool and the
    // remaining 9 candidates each get 1/9 rather than 1/10.
    const withOne: ItemState = {
      ...amulet, prefixes: [{ modId: otherAmanamuPrefix, tierName: data.mods.get(otherAmanamuPrefix)!.tiers[0]!.name }],
    };
    expect(desecrationBossAnySideProbability(data, withOne, amanamuPrefix, { omen: 'liege' })).toBeCloseTo(1 / 9, 12);
    // The mod already on the item can't be drawn again at all.
    expect(desecrationBossAnySideProbability(data, withOne, otherAmanamuPrefix, { omen: 'liege' })).toBe(0);
  });

  it('0 when the mod lacks the boss tag, and 0 once its own side is full', () => {
    expect(desecrationBossAnySideProbability(data, amulet, amanamuPrefix, { omen: 'blackblooded' })).toBe(0);
    const p = (id: string): PlacedMod => ({ modId: id, tierName: data.mods.get(id)!.tiers[0]!.name });
    const fullPrefixes: ItemState = {
      ...amulet,
      prefixes: [p('Amulets/DESECRATED_REMNANT_EFFECT'), p('Amulets/DESECRATED_BODY_ARMOUR_FROM_BODY_ARMOUR'),
                 p('Amulets/DESECRATED_INCREASED_MINION_DAMAGE_IF_YOU_HIT_ENEMY')],
    };
    expect(desecrationBossAnySideProbability(data, fullPrefixes, amanamuPrefix, { omen: 'liege' })).toBe(0);
  });
});

// --- default (no-boss-omen) desecration: combined normal ∪ desecrated pool, by weight -----------
// Synthetic base: prefix pool = N1(w10, normal) + D1(w30, desecrated); suffix pool = N2(w60, normal).
describe('desecration default (combined pool) — hand-computed', () => {
  const mod = (id: string, type: 'prefix' | 'suffix', source: 'normal' | 'desecrated', family: string, weight: number): Mod =>
    ({ id, source, type, family, tags: [], text: null,
       tiers: [{ name: 't1', ilvl: 1, weight, ranges: [] }] });
  const N1 = mod('N1', 'prefix', 'normal', 'Fn1', 10);
  const D1 = mod('D1', 'prefix', 'desecrated', 'Fd1', 30);
  const N2 = mod('N2', 'suffix', 'normal', 'Fn2', 60);
  const base: ItemBase = {
    id: 'B', name: 'B', category: 'C',
    pools: {
      normal: { prefixes: ['N1'], suffixes: ['N2'] },
      desecrated: { prefixes: ['D1'], suffixes: [] },
      essence: { prefixes: [], suffixes: [] },
    },
  };
  const data: PatchData = { patch: 't', mods: new Map([['N1', N1], ['D1', D1], ['N2', N2]]), bases: new Map([['B', base]]) };
  const placed = (id: string, tier = 't1'): PlacedMod => ({ modId: id, tierName: tier });
  const item = (prefixes: PlacedMod[] = [], suffixes: PlacedMod[] = []): ItemState =>
    ({ base, level: 100, rarity: 'rare', prefixes, suffixes });

  it('both slots open → weight / (combined prefix total + combined suffix total)', () => {
    // prefix total = 10+30 = 40, suffix total = 60 → denom 100
    expect(desecrationProbability(data, item(), 'D1')).toBeCloseTo(30 / 100, 12); // desecrated mod
    expect(desecrationProbability(data, item(), 'N1')).toBeCloseTo(10 / 100, 12); // normal mod also reachable
    expect(desecrationProbability(data, item(), 'N2')).toBeCloseTo(60 / 100, 12);
  });

  it('Sinistral/Dextral Necromancy (constrainTo) restricts the denominator to one side', () => {
    expect(desecrationProbability(data, item(), 'D1', { constrainTo: 'prefix' })).toBeCloseTo(30 / 40, 12);
    expect(desecrationProbability(data, item(), 'D1', { constrainTo: 'suffix' })).toBe(0); // D1 is a prefix
    expect(desecrationProbability(data, item(), 'N2', { constrainTo: 'suffix' })).toBeCloseTo(60 / 60, 12);
  });

  it('0 for illegal adds: family already present, side full, or mod not in the base pool', () => {
    expect(desecrationProbability(data, item([placed('N1')]), 'N1')).toBe(0); // family present
    const threePrefix = item([placed('N1'), placed('D1'), placed('N1')]); // 3 prefixes → side full
    expect(desecrationProbability(data, threePrefix, 'N1')).toBe(0);
    expect(desecrationProbability(data, item(), 'NOPE')).toBe(0); // unknown
  });
});

// --- one Desecration's three offers are three DIFFERENT mods ---------------------------------------
// The game never shows one mod twice in an offer (a player's report, 2026-11-17), so each offer is a
// weighted pick from what is left of the draw. The chance the offer holds a mod is worked out here by
// listing every ordered three-mod offer, independently of the engine's closed form.
describe('desecration offer: three different mods (successive weighted picks)', () => {
  const mod = (id: string, type: 'prefix' | 'suffix', source: 'normal' | 'desecrated', tiers: [number, number][]): Mod =>
    ({ id, source, type, family: `F${id}`, tags: [], text: null,
       tiers: tiers.map(([ilvl, weight], i) => ({ name: `t${i}`, ilvl, weight, ranges: [] })) });
  // D1 has two tiers: weight 6 at ilvl 1 and weight 4 at ilvl 60 (the better one).
  const mods = [
    mod('N1', 'prefix', 'normal', [[1, 10]]), mod('D1', 'prefix', 'desecrated', [[1, 6], [60, 4]]),
    mod('N2', 'suffix', 'normal', [[1, 20]]), mod('N3', 'suffix', 'normal', [[1, 25]]), mod('D2', 'suffix', 'desecrated', [[1, 35]]),
  ];
  const base: ItemBase = {
    id: 'B', name: 'B', category: 'C',
    pools: {
      normal: { prefixes: ['N1'], suffixes: ['N2', 'N3'] },
      desecrated: { prefixes: ['D1'], suffixes: ['D2'] },
      essence: { prefixes: [], suffixes: [] },
    },
  };
  const data: PatchData = { patch: 't', mods: new Map(mods.map((m) => [m.id, m])), bases: new Map([['B', base]]) };
  const item = (prefixes: PlacedMod[] = []): ItemState => ({ base, level: 100, rarity: 'rare', prefixes, suffixes: [] });

  /** P(the mod is among three different mods picked by weight, one after another), by listing every offer. */
  const listed = (weights: Record<string, number>, target: string): number => {
    const ids = Object.keys(weights);
    if (ids.length <= 3) return ids.includes(target) ? 1 : 0;
    let p = 0;
    const pick = (left: string[], shown: string[], q: number): void => {
      if (shown.length === 3) { if (shown.includes(target)) p += q; return; }
      const total = left.reduce((s, id) => s + weights[id]!, 0);
      for (const id of left) pick(left.filter((x) => x !== id), [...shown, id], q * weights[id]! / total);
    };
    pick(ids, [], 1);
    return p;
  };
  const all = { N1: 10, D1: 10, N2: 20, N3: 25, D2: 35 };

  it('reads the offer as three different mods, not three independent draws', () => {
    for (const id of Object.keys(all)) {
      expect(desecrationOfferChance(data, item(), id)).toBeCloseTo(listed(all, id), 12);
    }
    // The independent reading it replaces is lower: repeats waste offers. D2: 0.837 against 0.725.
    expect(desecrationOfferChance(data, item(), 'D2')).toBeCloseTo(0.8369, 4);
    expect(desecrationOffered(desecrationProbability(data, item(), 'D2'))).toBeCloseTo(0.7254, 4);
  });

  it('a tier asked for counts only when the shown mod rolls it', () => {
    // D1 is shown as often as before; it rolls its better tier 4 times in 10.
    expect(desecrationOfferChance(data, item(), 'D1', { minTierIndex: 1 })).toBeCloseTo(listed(all, 'D1') * 0.4, 12);
  });

  it('draws only from what can land: a family on the item, a full side, a Necromancy omen', () => {
    // N1 on the item: its family is out of the draw.
    const { N1: _n1, ...noN1 } = all;
    expect(desecrationOfferChance(data, item([{ modId: 'N1', tierName: 't0' }]), 'D2')).toBeCloseTo(listed(noN1, 'D2'), 12);
    // Sinistral Necromancy: prefixes only, two of them, so the offer shows both.
    expect(desecrationOfferChance(data, item(), 'D1', { constrainTo: 'prefix' })).toBe(1);
    // Prefixes full: only the suffixes are drawn, three of them, shown whole.
    const full = item([{ modId: 'N1', tierName: 't0' }, { modId: 'D1', tierName: 't0' }, { modId: 'N1', tierName: 't0' }]);
    expect(desecrationOfferChance(data, full, 'N2')).toBe(1);
    expect(desecrationOfferChance(data, full, 'D1')).toBe(0);
    expect(desecrationOfferChance(data, item(), 'NOPE')).toBe(0);
  });
});

// --- differential vs Java (DesecrationProbe) — the only desecration path Java models --------------
type BossVals = { blackblooded: number; liege: number; sovereign: number };
interface Fixture { patch: string; bases: Record<string, Record<string, BossVals>>; }
const fixture = JSON.parse(
  readFileSync('packages/engine/src/__fixtures__/desecration-java.json', 'utf8'),
) as Fixture;

describe('desecration boss omen — TS vs Java differential', () => {
  for (const [baseId, mods] of Object.entries(fixture.bases)) {
    describe(baseId, () => {
      const item = rare(baseId);
      for (const [modId, v] of Object.entries(mods)) {
        it(`add ${modId} (blackblooded/liege/sovereign)`, () => {
          expect(desecrationBossProbability(data, item, modId, { omen: 'blackblooded' })).toBeCloseTo(v.blackblooded, 12);
          expect(desecrationBossProbability(data, item, modId, { omen: 'liege' })).toBeCloseTo(v.liege, 12);
          expect(desecrationBossProbability(data, item, modId, { omen: 'sovereign' })).toBeCloseTo(v.sovereign, 12);
        });
      }
    });
  }
});
