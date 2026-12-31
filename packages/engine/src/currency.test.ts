import { describe, it, expect } from 'vitest';
import type { ItemState, PlacedMod, Rarity } from './index.ts';
import {
  loadPatch, addAffixProbability, addNormalAffixProbability, itemFamilies,
  augmentationProbability, regalProbability, exaltProbability,
} from './index.ts';

// Legality gating for the add-affix currencies. The probability MATH is covered exhaustively by the
// add-affix differential vs Java; here we check that each currency is only legal on the right rarity,
// respects family exclusion and slot fullness, and otherwise returns the shared math.
//
// NOTE: the Java engine (and therefore this port, for differential parity) treats every rarity as
// 3 prefix + 3 suffix slots — it does not enforce the magic 1+1 limit. That mechanic gap is left for
// the Phase-3 external-validation pass.

const data = loadPatch('data/patches/0.5');
const wands = data.bases.get('Wands')!;
const placed = (id: string): PlacedMod => ({ modId: id, tierName: data.mods.get(id)!.tiers[0]!.name });
const item = (rarity: Rarity, prefixes: PlacedMod[], suffixes: PlacedMod[]): ItemState =>
  ({ base: wands, level: 100, rarity, prefixes, suffixes });

const MANA = 'Wands/MAXIMUM_MANA';          // prefix, family IncreasedMana
const INT = 'Wands/INTELLIGENCE';           // suffix, family Intelligence
const SPELL = 'Wands/INCREASED_SPELL_DAMAGE'; // prefix
const COLD = 'Wands/INCREASED_COLD_SPELL_DAMAGE'; // prefix, shares WeaponCasterDamagePrefix with SPELL

describe('augmentation (magic only)', () => {
  const magic1p = item('magic', [placed(MANA)], []);

  it('legal add returns the shared add-affix math (family exclusion D6 + magic 1-slot D2)', () => {
    // magic item with 1 prefix → augment can only add a suffix (D2), from the family-excluded pool (D6)
    const p = augmentationProbability(data, magic1p, INT);
    expect(p).toBeGreaterThan(0);
    expect(p).toBeCloseTo(addAffixProbability(data, magic1p, INT, { occupiedFamilies: itemFamilies(data, magic1p), slotLimits: { prefixes: 1, suffixes: 1 } }), 12);
  });

  it('augment cannot add a second prefix to a magic item (D2)', () => {
    expect(augmentationProbability(data, magic1p, SPELL)).toBe(0); // SPELL is a prefix; magic prefix slot is full
  });

  it("family already present → 0 (can't re-add IncreasedMana)", () => {
    expect(augmentationProbability(data, magic1p, MANA)).toBe(0);
  });

  it('a different mod of a present family → 0', () => {
    const magicCaster = item('magic', [placed(SPELL)], []);
    expect(augmentationProbability(data, magicCaster, COLD)).toBe(0); // shares WeaponCasterDamagePrefix
  });

  it('wrong rarity (normal / rare) → 0', () => {
    expect(augmentationProbability(data, item('normal', [], []), INT)).toBe(0);
    expect(augmentationProbability(data, item('rare', [], []), INT)).toBe(0);
  });
});

describe('regal (magic only)', () => {
  it('works on magic, 0 on rare', () => {
    expect(regalProbability(data, item('magic', [placed(MANA)], []), INT)).toBeGreaterThan(0);
    expect(regalProbability(data, item('rare', [], []), INT)).toBe(0);
  });
});

describe('exalt (rare only) + slot fullness', () => {
  it('0 on magic', () => {
    expect(exaltProbability(data, item('magic', [], []), INT)).toBe(0);
  });

  it('prefixes full → prefix candidate 0, suffix candidate > 0 (suffix-only branch)', () => {
    const rare3p = item('rare', [placed(MANA), placed(SPELL), placed('Wands/DAMAGE_AS_EXTRA_FIRE_DAMAGE')], []);
    expect(exaltProbability(data, rare3p, COLD)).toBe(0);   // prefix, no slot
    expect(exaltProbability(data, rare3p, INT)).toBeGreaterThan(0); // suffix, open
  });
});

/**
 * poe2db, checked 2026-12-18: "Minimum Modifier Level: 44" on the Greater Orb of Transmutation and of
 * Augmentation, 70 on both Perfect ones. (55 for Greater, from a verbal report on 2026-09-10, was wrong.)
 * One table used to give every orb the Exalt's ladder — Greater 35, Perfect 50.
 */
describe('Transmutation and Augmentation roll at modifier level 44 (Greater) and 70 (Perfect)', () => {
  const shipped = loadPatch('data/patches/0.5.0');
  const rings = shipped.bases.get('Rings')!;
  const RARITY = 'Rings/ItemFoundRarityIncrease'; // best tier ilvl 40 — under both floors
  const LIFE = 'Rings/IncreasedLife'; // best tier ilvl 54 — between them, which the old floor of 55 wrongly put out of reach
  const RES = 'Rings/AllResistances'; // best tier ilvl 68 — between them
  const at = (rarity: Rarity): ItemState => ({ base: rings, level: 82, rarity, prefixes: [], suffixes: [] });
  const p = (currency: 'transmute' | 'augment' | 'regal', id: string, tier: 'greater' | 'perfect'): number =>
    addNormalAffixProbability(shipped, at(currency === 'transmute' ? 'normal' : 'magic'), currency, id, { currencyTier: tier });

  it('reads the best tiers these tests lean on', () => {
    const best = (id: string) => Math.max(...shipped.mods.get(id)!.tiers.map((t) => t.ilvl));
    expect(best(RARITY)).toBe(40);
    expect(best(LIFE)).toBe(54);
    expect(best(RES)).toBe(68);
  });

  /** The weight of `id`'s tiers at `floor` or above, or of its best one where it has none that high. */
  const rolls = (id: string, floor: number): number => {
    const open = shipped.mods.get(id)!.tiers.filter((t) => t.weight > 0 && t.ilvl <= 82);
    const high = open.filter((t) => t.ilvl >= floor);
    return (high.length > 0 ? high : open.slice(-1)).reduce((a, t) => a + t.weight, 0);
  };
  const all = (floor: number): number =>
    [...rings.pools.normal.prefixes, ...rings.pools.normal.suffixes].reduce((a, id) => a + rolls(id, floor), 0);

  // The minimum never rules a mod out (the game's glossary, `floorFor`): until 2026-12-30 these read "cannot land".
  it('a Perfect one lands a mod whose best tier is under 70 at that tier alone; a Greater one at its tiers from 44', () => {
    for (const c of ['transmute', 'augment'] as const) {
      for (const id of [RES, LIFE]) {
        expect(p(c, id, 'perfect'), `${c} ${id}`).toBeCloseTo(shipped.mods.get(id)!.tiers.at(-1)!.weight / all(70), 12);
        expect(p(c, id, 'greater'), `${c} ${id}`).toBeCloseTo(rolls(id, 44) / all(44), 12);
      }
    }
  });

  it('each orb reads its own ladder for a mod whose best tier is 40', () => {
    for (const c of ['transmute', 'augment'] as const) expect(p(c, RARITY, 'greater'), c).toBeCloseTo(rolls(RARITY, 44) / all(44), 12);
    expect(p('regal', RARITY, 'greater')).toBeCloseTo(rolls(RARITY, 35) / all(35), 12); // the Regal's Greater floor: 35
    expect(p('regal', RARITY, 'perfect')).toBeCloseTo(rolls(RARITY, 50) / all(50), 12); // and its Perfect: 50
  });
});
