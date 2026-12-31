import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from './loadPatch.ts';
import { limitsOf, magicLimits, whiteItem } from './item.ts';
import { addNormalAffixProbability, annulProbability, chaosProbability, perfectEssenceProbability, type ChaosOmen } from './probability.ts';
import { stepProbability } from './plan.ts';
import { familiesOf } from './pool.ts';
import { boneLandings, desecrationCandidates, doubleExaltChances, moveCheck, moveOutcomes, offerChances, rollBone, rollMove, rollOffers, takeOffer, type EmuMove } from './emulate.ts';
import type { ItemState, PlacedMod } from './types.ts';

// The emulator's odds must be the engine's odds, not a second copy of the rules: every number here is
// checked against the probability function the solver itself uses for that move.
const data = loadShippedPatch('data/patches/0.5.0');
const base = data.bases.get('Quarterstaves')!;
const top = (modId: string): PlacedMod => {
  const m = data.mods.get(modId)!;
  return { modId, tierName: m.tiers[m.tiers.length - 1]!.name };
};
const low = (modId: string): PlacedMod => ({ modId, tierName: data.mods.get(modId)!.tiers[0]!.name });

const rare: ItemState = {
  ...whiteItem(base, 82), rarity: 'rare',
  prefixes: [{ ...top('Quarterstaves/LocalColdDamage'), fractured: true }, top('Quarterstaves/LocalPhysicalDamage')],
  suffixes: [low(base.pools.normal.suffixes[0]!)],
};
const magic: ItemState = { ...whiteItem(base, 82), rarity: 'magic', prefixes: [top('Quarterstaves/LocalFireDamage')], suffixes: [] };
const white = whiteItem(base, 82);
const pool = [...base.pools.normal.prefixes, ...base.pools.normal.suffixes];

/** The chance an add lands `modId` (any tier at or above `fromTier`), summed over the move's outcomes. */
const landed = (item: ItemState, move: EmuMove, modId: string, fromTier = 0): number => {
  const tiers = data.mods.get(modId)!.tiers;
  return moveOutcomes(data, item, move)
    .filter((o) => o.added?.modId === modId && tiers.findIndex((t) => t.name === o.added?.tierName) >= fromTier)
    .reduce((s, o) => s + o.p, 0);
};
const total = (item: ItemState, move: EmuMove): number => moveOutcomes(data, item, move).reduce((s, o) => s + o.p, 0);

describe('emulator adds match the engine’s own odds', () => {
  const cases: [string, ItemState, EmuMove][] = [
    ['transmute on white', white, { kind: 'transmute' }],
    ['greater transmute on white', white, { kind: 'transmute', tier: 'greater' }],
    ['augment on magic', magic, { kind: 'augment' }],
    ['regal on magic', magic, { kind: 'regal' }],
    ['exalt on rare', rare, { kind: 'exalt' }],
    ['perfect exalt on rare', rare, { kind: 'exalt', tier: 'perfect' }],
    ['exalt + sinistral', rare, { kind: 'exalt', omen: 'sinistral' }],
    ['exalt + dextral', rare, { kind: 'exalt', omen: 'dextral' }],
  ];
  for (const [name, item, move] of cases) {
    it(`${name}: every mod's chance equals addNormalAffixProbability, and they sum to 1`, () => {
      const kind = move.kind as 'transmute' | 'augment' | 'regal' | 'exalt';
      const opts = {
        ...(('tier' in move && move.tier) ? { currencyTier: move.tier } : {}),
        ...(('omen' in move && move.omen) ? { constrainTo: move.omen === 'sinistral' ? 'prefix' as const : 'suffix' as const } : {}),
      };
      for (const id of pool) {
        expect(landed(item, move, id)).toBeCloseTo(addNormalAffixProbability(data, item, kind, id, opts), 12);
      }
      expect(total(item, move)).toBeCloseTo(1, 12);
    });
  }

  it('a tier and better adds up to the engine’s minTierIndex odds', () => {
    const id = 'Quarterstaves/LocalFireDamage';
    const n = data.mods.get(id)!.tiers.length;
    for (let k = 0; k < n; k++) {
      expect(landed(rare, { kind: 'exalt' }, id, k)).toBeCloseTo(addNormalAffixProbability(data, rare, 'exalt', id, { minTierIndex: k }), 12);
    }
  });

  it('never rolls a family already on the item, and never above the item level', () => {
    const onItem = new Set([...rare.prefixes, ...rare.suffixes].flatMap((p) => familiesOf(data.mods.get(p.modId)!)));
    for (const o of moveOutcomes(data, rare, { kind: 'exalt' })) {
      const m = data.mods.get(o.added!.modId)!;
      expect(familiesOf(m).some((f) => onItem.has(f))).toBe(false);
      expect(m.tiers.find((t) => t.name === o.added!.tierName)!.ilvl).toBeLessThanOrEqual(82);
    }
  });

  it('a low item level shuts out the tiers above it, as the engine does', () => {
    const young: ItemState = { ...rare, level: 20 };
    for (const o of moveOutcomes(data, young, { kind: 'exalt' })) {
      expect(data.mods.get(o.added!.modId)!.tiers.find((t) => t.name === o.added!.tierName)!.ilvl).toBeLessThanOrEqual(20);
    }
    for (const id of pool) {
      expect(landed(young, { kind: 'exalt' }, id)).toBeCloseTo(addNormalAffixProbability(data, young, 'exalt', id), 12);
    }
  });

  it('leaves the item at the right rarity with the mod placed on its side', () => {
    for (const o of moveOutcomes(data, white, { kind: 'transmute' })) expect(o.item.rarity).toBe('magic');
    for (const o of moveOutcomes(data, magic, { kind: 'regal' })) expect(o.item.rarity).toBe('rare');
    for (const o of moveOutcomes(data, magic, { kind: 'augment' })) {
      expect(o.added!.side).toBe('suffix'); // the magic item's one prefix is taken
      expect(o.item.suffixes).toHaveLength(1);
      expect(o.item.prefixes).toEqual(magic.prefixes);
    }
  });
});

describe('emulator removals', () => {
  for (const omen of ['none', 'sinistral', 'dextral'] as const) {
    it(`annul (${omen}) removes each mod with annulProbability, never the fractured one`, () => {
      const outs = moveOutcomes(data, rare, { kind: 'annul', omen });
      for (const p of [...rare.prefixes, ...rare.suffixes]) {
        const got = outs.filter((o) => o.removed?.modId === p.modId).reduce((s, o) => s + o.p, 0);
        expect(got).toBeCloseTo(annulProbability(data, rare, p.modId, { omen }), 12);
      }
      expect(outs.some((o) => o.removed?.fractured)).toBe(false);
      expect(outs.reduce((s, o) => s + o.p, 0)).toBeCloseTo(1, 12);
    });
  }

  for (const omen of ['none', 'whittling', 'sinistral', 'dextral'] as ChaosOmen[]) {
    it(`chaos (${omen}): each remove-then-add pair matches chaosProbability`, () => {
      const outs = moveOutcomes(data, rare, { kind: 'chaos', omen });
      expect(outs.reduce((s, o) => s + o.p, 0)).toBeCloseTo(1, 12);
      for (const r of [...rare.prefixes, ...rare.suffixes]) {
        for (const a of pool) {
          const got = outs.filter((o) => o.removed?.modId === r.modId && o.added?.modId === a).reduce((s, o) => s + o.p, 0);
          expect(got).toBeCloseTo(chaosProbability(data, rare, r.modId, a, { omen }), 12);
        }
      }
    });
  }

  it('Whittling takes the lowest-level mod: here the tier-1 suffix, every time', () => {
    const outs = moveOutcomes(data, rare, { kind: 'chaos', omen: 'whittling' });
    expect(new Set(outs.map((o) => o.removed!.modId))).toEqual(new Set([rare.suffixes[0]!.modId]));
  });
});

describe('moveCheck says why a move can’t be used', () => {
  it('refuses the wrong rarity with a reason, and offers no outcomes', () => {
    expect(moveCheck(data, magic, { kind: 'exalt' })).toEqual({ ok: false, reason: 'Exalted Orbs work on Rare items only.' });
    expect(moveCheck(data, rare, { kind: 'transmute' })).toEqual({ ok: false, reason: 'Orbs of Transmutation work on Normal (white) items only.' });
    expect(moveOutcomes(data, magic, { kind: 'exalt' })).toEqual([]);
    expect(moveCheck(data, rare, { kind: 'exalt' })).toEqual({ ok: true });
  });
  it('refuses an add when every slot it could fill is full', () => {
    const full: ItemState = { ...magic, prefixes: magic.prefixes, suffixes: [low(base.pools.normal.suffixes[0]!)] };
    expect(moveCheck(data, full, { kind: 'augment' }).ok).toBe(false);
    const prefixFull: ItemState = { ...rare, prefixes: [...rare.prefixes, top('Quarterstaves/LocalFireDamage')] };
    expect(moveCheck(data, prefixFull, { kind: 'exalt', omen: 'sinistral' })).toEqual({ ok: false, reason: 'The item has no free prefix slot.' });
  });
  it('names the item level, not a full slot, when the orb’s own floor is above it', () => {
    const young = (i: ItemState): ItemState => ({ ...i, level: 45 });
    const open: ItemState = { ...rare, prefixes: [], suffixes: [] };
    expect(moveCheck(data, young(white), { kind: 'transmute', tier: 'perfect' })).toEqual({ ok: false, reason: 'This orb works on items of level 70 or higher (this one is 45).' });
    expect(moveCheck(data, young(open), { kind: 'exalt', tier: 'perfect', omen: 'sinistral' })).toEqual({ ok: false, reason: 'This orb works on items of level 50 or higher (this one is 45).' });
    expect(moveCheck(data, { ...open, level: 30 }, { kind: 'desecrate', grade: 'ancient' })).toEqual({ ok: false, reason: 'This bone works on items of level 40 or higher (this one is 30).' });
  });
  // A Perfect Chaos Orb on a level 45 item took a modifier off and added none (2026-12-29).
  it('refuses a Chaos Orb whose own floor leaves nothing to add, exactly where chaosProbability is 0', () => {
    for (const tier of ['base', 'greater', 'perfect'] as const) {
      for (const level of [34, 35, 45, 49, 50, 82]) {
        const item: ItemState = { ...rare, level };
        for (const omen of ['none', 'whittling', 'sinistral', 'dextral'] as ChaosOmen[]) {
          const adds = [...rare.prefixes, ...rare.suffixes].some((r) => pool.some((a) => chaosProbability(data, item, r.modId, a, { omen, currencyTier: tier }) > 0));
          const move: EmuMove = { kind: 'chaos', tier, omen };
          expect(moveCheck(data, item, move).ok, `${tier} ${level} ${omen}`).toBe(adds);
          expect(moveOutcomes(data, item, move).length > 0, `${tier} ${level} ${omen}`).toBe(adds);
        }
      }
    }
    expect(moveCheck(data, { ...rare, level: 45 }, { kind: 'chaos', tier: 'perfect' })).toEqual({ ok: false, reason: 'This orb works on items of level 50 or higher (this one is 45).' });
    expect(moveCheck(data, { ...rare, level: 30 }, { kind: 'chaos', tier: 'greater', omen: 'whittling' })).toEqual({ ok: false, reason: 'This orb works on items of level 35 or higher (this one is 30).' });
  });
  it('names the item level a boss omen’s modifiers need', () => {
    const open: ItemState = { ...rare, prefixes: [], suffixes: [], level: 60 };
    expect(moveCheck(data, open, { kind: 'desecrate', boss: 'liege' })).toEqual({ ok: false, reason: 'The modifiers this omen offers need item level 65 or higher, and the item is level 60.' });
  });
  it('says a slot is full only when one is, on every base, level, orb strength and bone', () => {
    const all: EmuMove[] = [];
    for (const tier of ['base', 'greater', 'perfect'] as const) {
      for (const kind of ['transmute', 'augment', 'regal', 'exalt'] as const) all.push({ kind, tier });
      all.push({ kind: 'exalt', tier, omen: 'sinistral' }, { kind: 'exalt', tier, omen: 'dextral' });
    }
    for (const grade of ['preserved', 'ancient', 'gnawed'] as const) for (const boss of [undefined, 'blackblooded', 'liege', 'sovereign'] as const) {
      for (const side of [undefined, 'prefix', 'suffix'] as const) all.push({ kind: 'desecrate', grade, ...(side ? { side } : {}), ...(boss ? { boss } : {}) });
    }
    let refused = 0;
    const wrong = new Set<string>();
    for (const b of data.bases.values()) for (const level of [1, 30, 45, 60, 82]) for (const rarity of ['normal', 'magic', 'rare'] as const) {
      // Nothing on it: every slot is open and no modifier is taken.
      const bare: ItemState = { ...whiteItem(b, level), rarity };
      for (const move of all) {
        const c = moveCheck(data, bare, move);
        if (c.ok) continue;
        refused++;
        // A base that moves its slots can hold none on a side while Magic (a Dusk Amulet's suffixes): that is a full side.
        const none = rarity === 'magic' || move.kind === 'transmute' ? magicLimits(limitsOf(b)) : undefined;
        if (none && (none.prefixes === 0 || none.suffixes === 0)) continue;
        if (/slot|already/.test(c.reason)) wrong.add(`${move.kind}: ${c.reason}`);
      }
    }
    expect(refused).toBeGreaterThan(0);
    expect([...wrong]).toEqual([]);
  });
  it('refuses a removal when only fractured mods are left', () => {
    const onlyFrac: ItemState = { ...rare, prefixes: [rare.prefixes[0]!], suffixes: [] };
    expect(moveCheck(data, onlyFrac, { kind: 'annul' })).toEqual({ ok: false, reason: 'Nothing on the item can be removed: fractured mods stay.' });
  });
});

describe('rollMove', () => {
  it('returns one of the outcomes, at their odds', () => {
    let seed = 7;
    const rng = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const outs = moveOutcomes(data, rare, { kind: 'annul' });
    const counts = new Map<string, number>();
    const runs = 6000;
    for (let i = 0; i < runs; i++) {
      const o = rollMove(data, rare, { kind: 'annul' }, rng)!;
      expect(outs).toContainEqual(o);
      counts.set(o.removed!.modId, (counts.get(o.removed!.modId) ?? 0) + 1);
    }
    for (const o of outs) expect(Math.abs(counts.get(o.removed!.modId)! / runs - o.p)).toBeLessThan(0.03);
  });
  it('returns undefined for a move that can’t be used', () => {
    expect(rollMove(data, magic, { kind: 'exalt' }, () => 0.5)).toBeUndefined();
  });
});

describe('the simulator’s other moves', () => {
  const rng = (seed: number) => (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  it('a Greater Chaos Orb adds as a Greater Exalted Orb: chaosProbability with its strength', () => {
    const outs = moveOutcomes(data, rare, { kind: 'chaos', tier: 'greater' });
    expect(outs.reduce((s, o) => s + o.p, 0)).toBeCloseTo(1, 12);
    for (const r of [...rare.prefixes, ...rare.suffixes].filter((p) => !p.fractured)) {
      for (const a of pool.slice(0, 20)) {
        const got = outs.filter((o) => o.removed?.modId === r.modId && o.added?.modId === a).reduce((s, o) => s + o.p, 0);
        expect(got).toBeCloseTo(chaosProbability(data, rare, r.modId, a, { currencyTier: 'greater' }), 12);
      }
    }
  });

  it('an Orb of Alchemy makes a white item Rare with four mods, no family twice, none over the item level', () => {
    const r = rng(3);
    for (let i = 0; i < 200; i++) {
      const o = rollMove(data, white, { kind: 'alchemy' }, r)!;
      expect(o.item.rarity).toBe('rare');
      const mods = [...o.item.prefixes, ...o.item.suffixes];
      expect(mods).toHaveLength(4);
      const fams = mods.flatMap((p) => familiesOf(data.mods.get(p.modId)!));
      expect(new Set(fams).size).toBe(fams.length);
      expect(o.item.prefixes.length).toBeLessThanOrEqual(3);
      for (const p of mods) expect(data.mods.get(p.modId)!.tiers.find((t) => t.name === p.tierName)!.ilvl).toBeLessThanOrEqual(82);
    }
  });

  // "Upgrades a Normal or Magic item to a Rare item …"; "Current modifiers are not retained."
  it('an Orb of Alchemy works on a Magic item and keeps none of its mods; a Rare item is refused', () => {
    expect(moveCheck(data, magic, { kind: 'alchemy' }).ok).toBe(true);
    const roll = (item: ItemState): unknown => {
      const r = rng(5);
      return Array.from({ length: 200 }, () => {
        const o = rollMove(data, item, { kind: 'alchemy' }, r)!;
        return [o.item.rarity, ...o.item.prefixes, ...o.item.suffixes];
      });
    };
    // The same dice give the same items: nothing of the Magic item is left to change a draw.
    expect(roll(magic)).toEqual(roll(white));
    const rare = rollMove(data, white, { kind: 'alchemy' }, rng(3))!.item;
    expect(moveCheck(data, rare, { kind: 'alchemy' }).ok).toBe(false);
  });

  it('the Omen of Greater Exaltation adds two mods to a Rare', () => {
    const o = rollMove(data, rare, { kind: 'exalt', double: true }, rng(5))!;
    expect(o.item.prefixes.length + o.item.suffixes.length).toBe(5);
    expect(o.alsoAdded).toHaveLength(1);
  });

  const four: ItemState = {
    ...rare, prefixes: [top('Quarterstaves/LocalPhysicalDamage'), top('Quarterstaves/LocalFireDamage')],
    suffixes: [low(base.pools.normal.suffixes[0]!), low(base.pools.normal.suffixes[1]!)],
  };

  it('doubleExaltChances matches a long roll of the Omen of Greater Exaltation, and adds up to the mods it adds', () => {
    const wanted = new Set(['Quarterstaves/LocalFireDamage', base.pools.normal.suffixes[1]!, base.pools.normal.suffixes[2]!]);
    const RUNS = 20000;
    for (const [item, move, n] of [
      [rare, { kind: 'exalt', double: true }, 2],
      [rare, { kind: 'exalt', double: true, tier: 'greater' }, 2],
      [{ ...rare, prefixes: [...rare.prefixes, top('Quarterstaves/LocalFireDamage')], suffixes: [...rare.suffixes, low(base.pools.normal.suffixes[1]!)] }, { kind: 'exalt', double: true }, 1],
    ] as const) {
      const { adds, any } = doubleExaltChances(data, item, move, (id) => wanted.has(id));
      expect(adds.reduce((s, d) => s + d.p, 0)).toBeCloseTo(n, 9);
      const r = rng(31), seen = new Map<string, number>();
      let hits = 0;
      for (let i = 0; i < RUNS; i++) {
        const o = rollMove(data, item, move, r)!;
        const got = [o.added!, ...(o.alsoAdded ?? [])];
        for (const a of got) seen.set(a.modId, (seen.get(a.modId) ?? 0) + 1);
        if (got.some((a) => wanted.has(a.modId))) hits += 1;
      }
      expect(Math.abs(hits / RUNS - any)).toBeLessThan(0.015);
      for (const id of pool) expect(Math.abs((seen.get(id) ?? 0) / RUNS - adds.filter((d) => d.mod.id === id).reduce((s, d) => s + d.p, 0)), id).toBeLessThan(0.015);
    }
  });
  it('a Fracturing Orb locks one of four mods, each a quarter, and needs four', () => {
    const outs = moveOutcomes(data, four, { kind: 'fracture' });
    expect(outs).toHaveLength(4);
    for (const o of outs) {
      expect(o.p).toBeCloseTo(0.25, 12);
      expect([...o.item.prefixes, ...o.item.suffixes].filter((p) => p.fractured)).toHaveLength(1);
    }
    expect(moveCheck(data, { ...four, suffixes: four.suffixes.slice(1) }, { kind: 'fracture' }))
      .toEqual({ ok: false, reason: 'This item has 3 modifiers; a Fracturing Orb needs 4.' });
    expect(moveCheck(data, outs[0]!.item, { kind: 'fracture' }).ok).toBe(false);
  });

  const essences = [...base.pools.essence.prefixes, ...base.pools.essence.suffixes].map((id) => data.mods.get(id)!);
  const regular = essences.find((m) => m.source === 'essence' && m.type === 'suffix' && m.tiers[0]!.ilvl <= 82)!;
  const perfect = essences.find((m) => m.source === 'perfect_essence' && m.type === 'suffix' && m.tiers[0]!.ilvl <= 82)!;

  it('a regular Essence turns a Magic item Rare with its mod, at the level bought', () => {
    const outs = moveOutcomes(data, magic, { kind: 'essence', modId: regular.id, tierIndex: 0 });
    expect(outs).toHaveLength(1);
    expect(outs[0]!.item.rarity).toBe('rare');
    expect(outs[0]!.item.suffixes).toEqual([{ modId: regular.id, tierName: regular.tiers[0]!.name }]);
    expect(moveCheck(data, rare, { kind: 'essence', modId: regular.id, tierIndex: 0 }).ok).toBe(false);
  });

  it('a Perfect Essence removes each mod at perfectEssenceProbability and adds its own', () => {
    // Two suffixes held, room for a third: every removal leaves room, so no outcome is dropped.
    for (const omen of ['none', 'sinistral', 'dextral'] as const) {
      const outs = moveOutcomes(data, four, { kind: 'perfect-essence', modId: perfect.id, omen });
      expect(outs.reduce((s, o) => s + o.p, 0)).toBeCloseTo(1, 12);
      for (const p of [...four.prefixes, ...four.suffixes]) {
        const got = outs.filter((o) => o.removed?.modId === p.modId).reduce((s, o) => s + o.p, 0);
        expect(got).toBeCloseTo(perfectEssenceProbability(data, four, 'suffix', p.modId, { omen }), 12);
      }
      for (const o of outs) expect(o.item.suffixes.some((p) => p.modId === perfect.id)).toBe(true);
    }
  });

  it('on a full side a Perfect Essence takes one of that side, and the other side\'s omen is refused', () => {
    // Tried in game 2026-12-31: a full side makes its own room though the other side holds a modifier.
    const third = base.pools.normal.suffixes.map((id) => data.mods.get(id)!).find((m) => !four.suffixes.some((p) => data.mods.get(p.modId)!.family === m.family) && m.family !== perfect.family)!;
    const full: ItemState = { ...four, suffixes: [...four.suffixes, { modId: third.id, tierName: third.tiers[0]!.name }] };
    const outs = moveOutcomes(data, full, { kind: 'perfect-essence', modId: perfect.id });
    expect(outs.map((o) => o.removed!.modId).sort()).toEqual(full.suffixes.map((p) => p.modId).sort());
    for (const o of outs) { expect(o.p).toBeCloseTo(1 / 3, 12); expect(o.item.prefixes).toEqual(full.prefixes); }
    expect(moveCheck(data, full, { kind: 'perfect-essence', modId: perfect.id, omen: 'sinistral' })).toMatchObject({ ok: false, reason: expect.stringContaining('no free suffix slot') });
  });

  it('on a Rare with nothing on it a Perfect Essence just adds its own, as the plans count it', () => {
    // An Annulment never lowers the rarity, so a cleared item is an empty Rare (the maintainer, 2026-07-05: 0 to 6 modifiers).
    const empty: ItemState = { ...white, rarity: 'rare' };
    for (const omen of ['none', 'sinistral', 'dextral'] as const) {
      const move = { kind: 'perfect-essence', modId: perfect.id, omen } as const;
      expect(moveCheck(data, empty, move), omen).toEqual({ ok: true });
      const outs = moveOutcomes(data, empty, move);
      expect(outs.map((o) => o.p), omen).toEqual([stepProbability(data, empty, { currency: 'perfect-essence', add: perfect.id, remove: 'NONE', omen })]);
      expect(outs[0]!.removed).toBeUndefined();
      expect([...outs[0]!.item.prefixes, ...outs[0]!.item.suffixes].map((p) => p.modId)).toEqual([perfect.id]);
      expect(rollMove(data, empty, move, () => 0.5)?.added?.modId).toBe(perfect.id);
    }
    // Still refused: too low an item level, only fractured modifiers, and an omen whose side holds nothing.
    const poor: ItemState = { ...empty, level: perfect.tiers[0]!.ilvl - 1 };
    expect(moveCheck(data, poor, { kind: 'perfect-essence', modId: perfect.id }).ok).toBe(false);
    expect(moveOutcomes(data, poor, { kind: 'perfect-essence', modId: perfect.id })).toEqual([]);
    const locked: ItemState = { ...empty, prefixes: [{ ...top('Quarterstaves/LocalColdDamage'), fractured: true }] };
    expect(moveCheck(data, locked, { kind: 'perfect-essence', modId: perfect.id })).toEqual({ ok: false, reason: 'Nothing on the item can be removed for it: fractured mods stay.' });
    const onlyPrefix: ItemState = { ...empty, prefixes: [top('Quarterstaves/LocalColdDamage')] };
    expect(moveCheck(data, onlyPrefix, { kind: 'perfect-essence', modId: perfect.id, omen: 'dextral' })).toEqual({ ok: false, reason: 'This omen has nothing on the item to remove.' });
  });

  it('one essence mod per item: a second essence is refused', () => {
    const withEssence: ItemState = { ...four, suffixes: [...four.suffixes.slice(0, 1), { modId: regular.id, tierName: regular.tiers[0]!.name }] };
    // Refused though the omen leaves it nothing but the crafted modifier to take off (the maintainer, 2026-12-31).
    const only: ItemState = { ...withEssence, suffixes: withEssence.suffixes.slice(-1) };
    for (const item of [withEssence, only]) {
      const move = { kind: 'perfect-essence', modId: perfect.id, omen: 'dextral' } as const;
      expect(moveCheck(data, item, move)).toEqual({ ok: false, reason: 'The item already holds an essence modifier: one per item.' });
      expect(moveOutcomes(data, item, move)).toEqual([]);
    }
  });
});

describe('Desecration offers', () => {
  const rare3: ItemState = { ...rare, prefixes: [top('Quarterstaves/LocalPhysicalDamage')] };
  const move = { kind: 'desecrate' as const };

  it('offer chances add up to three and match a long roll', () => {
    const cands = desecrationCandidates(data, rare3, move);
    expect(cands.length).toBeGreaterThan(3);
    const chance = offerChances(cands);
    expect([...chance.values()].reduce((s, p) => s + p, 0)).toBeCloseTo(3, 9);
    let seed = 11;
    const rng = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const runs = 20000;
    const seen = new Map<string, number>();
    for (let i = 0; i < runs; i++) {
      const offers = rollOffers(data, rare3, move, rng);
      expect(new Set(offers.map((o) => o.modId)).size).toBe(3);
      for (const o of offers) seen.set(o.modId, (seen.get(o.modId) ?? 0) + 1);
    }
    const top5 = [...chance.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    for (const [id, p] of top5) expect(Math.abs((seen.get(id) ?? 0) / runs - p)).toBeLessThan(0.02);
  });

  it('the kept offer is marked as the bone’s, and a second bone is refused', () => {
    const offer = rollOffers(data, rare3, move, () => 0.4)[0]!;
    const after = takeOffer(data, rare3, offer);
    expect(after.desecrated).toBe(true);
    expect(moveCheck(data, after, move)).toEqual({ ok: false, reason: 'The item already holds a desecrated modifier: one per item.' });
    // The Omen of Light then takes exactly that mod.
    const light = moveOutcomes(data, after, { kind: 'annul', omen: 'light' });
    expect(light).toHaveLength(1);
    expect(light[0]!.removed!.modId).toBe(offer.modId);
    expect(light[0]!.item.desecrated).toBeUndefined();
  });

  it('a Necromancy omen keeps every offer on its side; a boss omen draws only that boss’s mods', () => {
    for (const c of desecrationCandidates(data, rare3, { kind: 'desecrate', side: 'suffix' })) expect(c.side).toBe('suffix');
    const boss = desecrationCandidates(data, rare3, { kind: 'desecrate', boss: 'sovereign' });
    expect(boss.length).toBeGreaterThan(0);
    for (const c of boss) expect(c.mod.tags).toContain('ulaman_mod');
  });

  it('a Gnawed bone refuses an item over level 64; an Ancient bone draws no tier under 40 but a mod’s best', () => {
    expect(moveCheck(data, rare3, { kind: 'desecrate', grade: 'gnawed' }).ok).toBe(false);
    // … of a mod that has a better one: a mod whose best tier is under 40 keeps that tier (Minimum Modifier Level).
    let kept = 0;
    for (const c of desecrationCandidates(data, rare3, { kind: 'desecrate', grade: 'ancient' })) {
      const best = Math.max(...c.mod.tiers.filter((x) => x.weight > 0 && x.ilvl <= rare3.level).map((x) => x.ilvl));
      for (const t of c.tiers) expect(c.mod.tiers.find((x) => x.name === t.name)!.ilvl).toBeGreaterThanOrEqual(Math.min(40, best));
      if (best < 40) { kept++; expect(c.tiers.length).toBe(1); }
    }
    expect(kept).toBeGreaterThan(0);
  });
  it('a full item loses a random mod first; with a Necromancy omen one of its side, and only that side need be full', () => {
    const side = (x: 'prefixes' | 'suffixes', n: number): ItemState['prefixes'] => {
      const fams = new Set<string>();
      return rare.base.pools.normal[x].map((id) => data.mods.get(id)!).filter((m) => !fams.has(m.family) && fams.add(m.family)).slice(0, n).map((m) => top(m.id));
    };
    const full: ItemState = { ...rare, prefixes: side('prefixes', 3), suffixes: side('suffixes', 3) };
    const any = boneLandings(data, full, move);
    expect(any.map((l) => l.p)).toEqual(Array.from({ length: 6 }, () => 1 / 6));
    const pre = boneLandings(data, full, { ...move, side: 'prefix' });
    expect(pre).toHaveLength(3);
    for (const l of pre) { expect(l.removed!.side).toBe('prefix'); expect(l.item.prefixes).toHaveLength(2); expect(l.item.suffixes).toHaveLength(3); }
    // Prefixes full, a suffix free: nothing comes off without the omen, a prefix does with it.
    const half: ItemState = { ...full, suffixes: full.suffixes.slice(0, 2) };
    expect(boneLandings(data, half, move)).toEqual([{ p: 1, item: half }]);
    expect(boneLandings(data, half, { ...move, side: 'prefix' }).every((l) => l.removed?.side === 'prefix')).toBe(true);
    // A fractured mod never comes off: with all three prefixes' side locked down to one, the other two share it.
    const locked: ItemState = { ...full, prefixes: full.prefixes.map((p, i) => (i === 0 ? { ...p, fractured: true } : p)) };
    expect(boneLandings(data, locked, { ...move, side: 'prefix' }).map((l) => l.removed!.modId)).toEqual(full.prefixes.slice(1).map((p) => p.modId));
    // One click: three offers on the side that made room, and the kept one fills it.
    const one = rollBone(data, full, { ...move, side: 'prefix' }, () => 0.5)!;
    expect(one.offers).toHaveLength(3);
    const after = takeOffer(data, one.item, one.offers[0]!);
    expect([after.prefixes.length, after.suffixes.length]).toEqual([3, 3]);
    // A mod a bone placed already: still refused, full or not.
    expect(moveCheck(data, { ...full, prefixes: full.prefixes.map((p, i) => (i === 0 ? { ...p, desecrated: true } : p)) }, move).ok).toBe(false);
  });
});
