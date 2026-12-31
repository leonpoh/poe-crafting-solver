import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from './loadPatch.ts';
import { limitsOf, magicLimits, sideCap, whiteItem } from './item.ts';
import { CURRENCY_FLOOR, type ItemState, type Mod } from './types.ts';
import { addNormalAffixProbability } from './probability.ts';
import { floorFor, modTierWeight } from './pool.ts';
import { moveCheck, moveOutcomes } from './emulate.ts';
import { withRunes } from './runes.ts';

// Two rules read from the game's own glossary (client 1.0.1, 2026-12-30):
//
//   MINIMUM MODIFIER LEVEL: "… will always keep the highest tier": a stronger orb or an Ancient bone rules out a
//   modifier's low tiers, never the modifier. Until then a modifier whose best tier sat under the floor (Light Radius
//   on a Perfect Exalt) was read as unable to land, so everything else read as likelier than it is.
//
//   CHANGES TO ALLOWED MODIFIER COUNT: "+1 Prefix / -1 Suffix Modifier allowed" holds on a Magic item too: a Dusk Amulet
//   takes two prefixes and no suffix while Magic, an Absent Amulet nothing.

const data = loadShippedPatch('data/patches/0.5.0');
const tier = (name: string, ilvl: number, weight = 100) => ({ name, ilvl, weight, ranges: [] });
const mod = (tiers: Mod['tiers']): Mod => ({ id: 'M', source: 'normal', type: 'prefix', family: 'M', tags: [], text: 'M', tiers });

describe('a stronger orb keeps every modifier’s best tier', () => {
  it('reads the floor per modifier', () => {
    const low = mod([tier('a', 1), tier('b', 20), tier('c', 30, 0)]);
    const both = mod([tier('a', 1), tier('b', 60)]);
    expect(floorFor(low, 50, 82)).toBe(20); // the best tier that can roll; one of no weight never does
    expect(floorFor(both, 50, 82)).toBe(50);
    expect(floorFor(both, 50, 55)).toBe(1); // at item level 55 the level 60 tier can't roll, so 1 is the best
    expect(floorFor(both, 0, 82)).toBe(0);
    expect(floorFor(both, 50, 40)).toBe(Infinity); // the floor is over the item's level: nothing rolls
    expect(modTierWeight(low, 50, 82)).toBe(100);
    expect(modTierWeight(both, 0, 82)).toBe(200);
    // A Whittling line under the best tier counts it only where that tier is under the line.
    expect(modTierWeight(low, 50, 82, 0, 21)).toBe(100);
    expect(modTierWeight(low, 50, 82, 0, 20)).toBe(0);
  });

  it('on every base, a Greater or Perfect Exalt can land every modifier a plain one can', () => {
    let kept = 0;
    for (const b of data.bases.values()) {
      if (b.category === 'Tablets' || b.category === 'Jewels') continue;
      const it: ItemState = { ...whiteItem(b, 82), rarity: 'rare' };
      const lands = (t: 'base' | 'greater' | 'perfect') => {
        const outs = moveOutcomes(data, it, { kind: 'exalt', tier: t });
        expect(outs.reduce((a, o) => a + o.p, 0)).toBeCloseTo(1, 9);
        return new Set(outs.map((o) => o.added!.modId));
      };
      const plain = lands('base');
      for (const t of ['greater', 'perfect'] as const) expect([b.id, t, [...plain].filter((m) => !lands(t).has(m))]).toEqual([b.id, t, []]);
      for (const m of plain) if (Math.max(...data.mods.get(m)!.tiers.filter((x) => x.ilvl <= 82).map((x) => x.ilvl)) < CURRENCY_FLOOR.exalt.perfect) kept++;
    }
    expect(kept).toBeGreaterThan(50);
  });

  it('the odds of a wanted tier count those modifiers: Light Radius beside a Perfect Exalt', () => {
    const ring = { ...whiteItem(data.bases.get('Rings')!, 82), rarity: 'rare' as const };
    const p = addNormalAffixProbability(data, ring, 'exalt', 'Rings/FireResistance', { currencyTier: 'perfect' });
    let all = 0;
    for (const id of [...ring.base.pools.normal.prefixes, ...ring.base.pools.normal.suffixes]) {
      const ts = data.mods.get(id)!.tiers.filter((t) => t.weight > 0 && t.ilvl <= 82);
      const over = ts.filter((t) => t.ilvl >= 50);
      all += (over.length ? over : ts.slice(-1)).reduce((a, t) => a + t.weight, 0);
    }
    const fire = data.mods.get('Rings/FireResistance')!.tiers.filter((t) => t.ilvl >= 50 && t.ilvl <= 82).reduce((a, t) => a + t.weight, 0);
    expect(p).toBeCloseTo(fire / all, 12);
  });
});

describe('a base that moves its slots moves them while Magic too', () => {
  const WANT: Record<string, [number, number]> = {
    Amulets: [1, 1], Amulets_4p2s: [2, 0], Amulets_2p4s: [0, 2], Amulets_5p1s: [3, 0], Amulets_1p5s: [0, 3], Amulets_2p3s: [0, 1], Amulets_3p2s: [1, 0],
    Amulets_2p2s: [0, 0], Rings_4p2s: [2, 0], Rings_2p4s: [0, 2], Rings_5p1s: [3, 0], Rings_1p5s: [0, 3],
  };
  it('each row holds what the game says', () => {
    for (const [id, [p, s]] of Object.entries(WANT)) {
      const b = data.bases.get(id)!;
      expect([id, magicLimits(limitsOf(b))]).toEqual([id, { prefixes: p, suffixes: s }]);
      expect(sideCap(b, 'magic', 'prefix')).toBe(p);
      expect(sideCap(b, 'normal', 'prefix')).toBe(0);
    }
  });

  const use = (item: ItemState, kind: 'transmute' | 'augment') => moveOutcomes(data, item, { kind, tier: 'base' });
  it('a Dusk Amulet takes a prefix from a Transmute, a second from an Augment, then no more', () => {
    const white = whiteItem(data.bases.get('Amulets_4p2s')!, 82);
    const one = use(white, 'transmute');
    expect(one.every((o) => o.item.prefixes.length === 1 && o.item.suffixes.length === 0)).toBe(true);
    const two = use(one[0]!.item, 'augment');
    expect(two.length).toBeGreaterThan(10);
    expect(two.every((o) => o.item.prefixes.length === 2 && o.item.suffixes.length === 0)).toBe(true);
    expect(moveCheck(data, two[0]!.item, { kind: 'augment', tier: 'base' }).ok).toBe(false);
  });
  it('an Absent Amulet takes no Transmute', () => {
    expect(moveCheck(data, whiteItem(data.bases.get('Amulets_2p2s')!, 82), { kind: 'transmute', tier: 'base' }).ok).toBe(false);
  });
  it('a rune that allows one more suffix allows it while Magic too', () => {
    const b = withRunes(data.bases.get('Body_Armours_str')!, ['serles-triumph']);
    expect(magicLimits(limitsOf(b))).toEqual({ prefixes: 1, suffixes: 2 });
  });
});
