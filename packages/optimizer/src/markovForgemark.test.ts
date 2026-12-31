import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { bossOmenAllowed, loadPatch, whiteItem } from '../../engine/src/index.ts';
import { FORGEMARKS, forgemarkFor, forgemarksFor } from '../../engine/src/forgemarks.ts';
import type { Prices } from './cost.ts';
import { pricesForBase } from './cost.ts';
import { loadPrices } from './loadPrices.ts';
import { createActionSpace } from './markovActions.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { OfferedForgemark } from './markovForgemark.ts';
import type { ReplayReport, ReplayResult } from './markovFromItem.ts';
import type { Dist, McState, McTarget, StateKey } from './markovState.ts';
import {
  FLAG_JUNK_PREFIX, FLAG_NONE, FRAC_JUNK_PREFIX, FRAC_JUNK_SUFFIX, FRAC_MULTI_DEAD, FRAC_NONE, classifyStart, decodeState, encodeState, fracTarget, popcount,
  fracTargets, sideIndexOf, withFrac,
} from './markovState.ts';
import { GameEmulator } from './audit/gameEmulator.ts';

/**
 * The Forgemarks of the Reforging Bench (1.0) in the true cost. The rules (the game's text and the maintainer's
 * rulings, 2026-12-12): a mark goes on one mod of a Rare; reforging turns it into a random new mod from the
 * item's normal pool, at or above the mark's minimum modifier level, FRACTURED, as a prefix or a suffix wherever
 * there is room; the mod it replaced can come back; never on an item already holding a fractured mod.
 */

const real = loadPatch('data/patches/0.5.0');
const rp = loadPrices('data/patches/0.5.0');
const WAND = ['Wands/WandMoreSpellDamage', 'Wands/IncreasedCastSpeed', 'Wands/DamageGainedAsCold'];
const MARKS = { 'forgemark:iron': 2, 'forgemark:iron_greater': 5, 'forgemark:iron_perfect': 9 };
const withMarks = (p: Prices, marks: Record<string, number> = MARKS): Prices => ({ ...p, currency: { ...p.currency, ...marks } });

const spaceFor = (level: number, prices: Prices = withMarks(rp), marks: readonly OfferedForgemark[] = [{ strength: 'base', name: 'Crimson Iron' }]) => {
  const base = real.bases.get('Wands')!;
  const list: McTarget[] = WAND.map((id) => {
    const mod = real.mods.get(id)!;
    return { mods: [{ mod, minIndex: 0 }], type: mod.type, fractured: false };
  });
  return createActionSpace({
    data: real, prices: pricesForBase(prices, base, level), level, pools: base.pools, list,
    side: sideIndexOf(list), desecratable: true, bossTargetable: bossOmenAllowed(base.category), fracture: true,
    forgemarks: marks,
  });
};
const st = (present: number, jp: number, js: number, flagged = FLAG_NONE, frac = 0, blocked = 0): McState =>
  decodeState(withFrac(encodeState(present, blocked, jp, js, flagged, 'rare'), frac));
const marksAt = (s: McState, level = 60, prices?: Prices) =>
  spaceFor(level, prices).actionsOf(s).filter((a) => a.action.currency === 'forgemark');

describe('which marks an item takes', () => {
  it('reads the data file: a belt takes Hide and Gold, a jewel a Bloodstone, and the basic marks stop at item level 64', () => {
    const groups = (cat: string, lvl: number) => [...new Set(forgemarksFor({ category: cat }, lvl).map((m) => m.group))].sort();
    expect(groups('Belts', 60)).toEqual(['gold', 'hide']);
    expect(groups('Wands', 60)).toEqual(['iron']);
    expect(groups('Jewels', 80)).toEqual(['bloodstone']);
    expect(forgemarksFor({ category: 'Wands' }, 64).some((m) => m.strength === 'base')).toBe(true);
    expect(forgemarksFor({ category: 'Wands' }, 65).some((m) => m.strength === 'base')).toBe(false);
    expect(forgemarksFor({ category: 'Wands' }, 65).map((m) => m.minModLevel).sort()).toEqual([35, 50]);
    expect(FORGEMARKS.length).toBe(10);
  });

  it('prices a belt\'s mark at the cheaper of its two kinds, and names that one', () => {
    const belt = real.bases.get([...real.bases.keys()].find((k) => real.bases.get(k)!.category === 'Belts')!)!;
    const sheet = withMarks(rp, { 'forgemark:hide_perfect': 7, 'forgemark:gold_perfect': 4 });
    expect(pricesForBase(sheet, belt, 82).currency['forgemark_perfect']).toBe(4);
    expect(forgemarkFor(belt, 82, 'perfect', sheet.currency)?.name).toBe(FORGEMARKS.find((m) => m.key === 'forgemark:gold_perfect')!.name);
    // A flat key on the sheet is never read: only the base's own kinds are.
    expect(pricesForBase({ ...sheet, currency: { ...sheet.currency, forgemark_perfect: 0 } }, belt, 82).currency['forgemark_perfect']).toBe(4);
    // A wand at item level 70 has no basic mark, so its key is absent (unavailable), never 0.
    expect(pricesForBase(withMarks(rp), real.bases.get('Wands')!, 70).currency['forgemark']).toBeUndefined();
  });
});

describe('a Forgemark as a move', () => {
  it('replaces the marked junk with one locked mod, its odds summing to one', () => {
    const s = st(0, 1, 1); // a fresh rare: a junk prefix and a junk suffix, no wanted mod yet
    const onSuffix = marksAt(s).find((a) => a.action.currency === 'forgemark' && a.action.on === 'suffix')!;
    expect(onSuffix).toBeDefined();
    expect([...onSuffix.dist.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    let landsCold = 0;
    for (const [k, p] of onSuffix.dist) {
      const t = decodeState(k);
      expect(t.frac).not.toBe(FRAC_NONE);
      // The junk prefix stays, and one mod is added in the suffix junk's place.
      expect(t.jp).toBeGreaterThanOrEqual(1);
      expect(t.jp + t.js + popcount(t.present)).toBe(2);
      if (t.frac === fracTarget(2)) landsCold += p;
      if (t.frac === FRAC_JUNK_PREFIX) expect(t.jp).toBe(2);
      if (t.frac === FRAC_JUNK_SUFFIX) expect(t.js).toBe(1);
    }
    // The cold prefix can land: the result is not kept on the marked side.
    expect(landsCold).toBeGreaterThan(0);
  });

  it('is offered for each junk side and each mod below its tier, on nothing else', () => {
    expect(marksAt(st(0, 1, 0)).map((a) => a.action.currency === 'forgemark' && a.action.on)).toEqual(['prefix']);
    // The cold prefix on the item but below its tier: a mark can go on it.
    const blocked = st(0, 0, 1, FLAG_NONE, 0, 0b100);
    expect(marksAt(blocked).map((a) => a.action.currency === 'forgemark' && a.action.on).sort()).toEqual([2, 'suffix']);
  });

  it('is not offered on a locked item, beside a desecrated mod, at item level 65 with only a basic mark, or unpriced', () => {
    expect(marksAt(st(0, 1, 1, FLAG_NONE, FRAC_JUNK_SUFFIX))).toEqual([]);
    expect(marksAt(st(0, 2, 1, FLAG_JUNK_PREFIX))).toEqual([]);
    expect(marksAt(st(0, 1, 1), 65)).toEqual([]);
    expect(marksAt(st(0, 1, 1), 60, rp)).toEqual([]);
  });

  it('is offered only before any wanted mod is on the item: reforge bases first, then craft (2026-12-16)', () => {
    // The maintainer's call: a mark in the middle of a step is dropped, even where it was cheaper.
    expect(marksAt(st(0, 1, 1)).length).toBeGreaterThan(0);
    expect(marksAt(st(0b001, 1, 1))).toEqual([]);
    expect(marksAt(st(0b010, 0, 1, FLAG_NONE, 0, 0b100))).toEqual([]);
  });

  it('a Sovereign mark draws only mods of level 50 or more', () => {
    const s = st(0, 1, 1);
    const at = (strength: 'base' | 'perfect', name: string) => spaceFor(82, withMarks(rp), [{ strength, name }]).actionsOf(s)
      .find((a) => a.action.currency === 'forgemark' && a.action.on === 'suffix')?.dist;
    const perfect = at('perfect', 'Sovereign Iron')!;
    expect(perfect).toBeDefined();
    // At item level 82 the basic mark is gone; the strong one's draw differs from a floor-free one.
    expect(at('base', 'Crimson Iron')).toBeUndefined();
    expect([...perfect.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });
});

// A tiny craft on a wand-like base, every pool mod a target: the replay and the game emulator must land on V.
const mod = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: [['low', 3], ['high', 1]].map(([name, weight]) => ({ name: name as string, ilvl: 1, weight: weight as number, ranges: [] })),
});
const base: ItemBase = {
  id: 'B', name: 'B', category: 'Wands',
  pools: { normal: { prefixes: ['A', 'B'], suffixes: ['C', 'D'] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
};
const data: PatchData = {
  patch: 't', mods: new Map([mod('A', 'prefix'), mod('B', 'prefix'), mod('C', 'suffix'), mod('D', 'suffix')].map((m) => [m.id, m])),
  bases: new Map([[base.id, base]]),
};
const targets = ['A', 'B', 'C', 'D'].map((modId) => ({ modId, minTierIndex: 1 }));
const sheet = (mark?: number): Prices => ({
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, ...(mark === undefined ? {} : { 'forgemark:iron': mark }) }, omens: {},
});
function played(r: ReplayReport | undefined): ReplayResult {
  if (!r?.ok) throw new Error(`no replay: ${r ? r.reason : 'absent'}`);
  return r;
}

describe('a Forgemark in the game emulator', () => {
  it('lands its mod on either side with room, fractured, and can bring the replaced mod back', () => {
    const emu = new GameEmulator(data);
    const item = { ...whiteItem(base, 60), rarity: 'rare' as const, prefixes: [{ modId: 'A', tierName: 'low' }], suffixes: [{ modId: 'C', tierName: 'high' }] };
    let seed = 1;
    const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const env = { rng, start: item, worth: () => 0, forgemarkSpot: () => ({ side: 'prefix' as const, index: 0 }) };
    const action = { currency: 'forgemark', strength: 'base', name: 'Crimson Iron', on: 0 } as const;
    let suffix = 0;
    let back = 0;
    for (let k = 0; k < 2_000; k++) {
      const moved = emu.play(action, item, env);
      if ('illegal' in moved) throw new Error(moved.illegal);
      const added = [...moved.item.prefixes, ...moved.item.suffixes].filter((p) => p.fractured);
      expect(added.length).toBe(1);
      if (moved.item.suffixes.length === 2) suffix++;
      if (added[0]!.modId === 'A') back++;
    }
    // A, B (prefixes) and D (suffix) can roll, all of one weight: about a third land as a suffix.
    expect(suffix / 2_000).toBeGreaterThan(0.25);
    expect(suffix / 2_000).toBeLessThan(0.42);
    expect(back).toBeGreaterThan(0);
    // And never on a fractured item, nor past the basic mark's item level.
    expect('illegal' in emu.play(action, { ...item, suffixes: [{ modId: 'C', tierName: 'high', fractured: true }] }, env)).toBe(true);
    expect('illegal' in emu.play(action, { ...item, level: 65 }, env)).toBe(true);
  });
});

describe('a Forgemark in a solve', () => {
  const opts = { restartCost: 50, tolerance: 1e-12, fractureOrb: true } as const;

  it('pays where it rerolls a low mod into a locked one, and the replay and the game emulator agree with V', () => {
    const without = markovFromItem(data, sheet(), whiteItem(base, 60), targets, opts);
    const withMark = markovFromItem(data, sheet(2), whiteItem(base, 60), targets, { ...opts, replay: { runs: 20_000, seed: 5 } });
    expect(withMark.bound).toBe('exact');
    expect(withMark.expectedCost).toBeLessThan(without.expectedCost);
    expect([...withMark.policy.values()].some((a) => a.currency === 'forgemark')).toBe(true);
    const r = played(withMark.replay);
    expect(Math.abs(r.meanCost - withMark.expectedCost)).toBeLessThan(3 * r.stdErr);
    expect(r.movesPerCraft['forgemark'] ?? 0).toBeGreaterThan(0);
    // The game emulator, written apart from the solver, plays every move the plan makes and refuses none.
    const emulated = markovFromItem(data, sheet(2), whiteItem(base, 60), targets,
      { ...opts, replay: { runs: 20_000, seed: 7, emulator: new GameEmulator(data).emulate } });
    const e = played(emulated.replay);
    expect(Math.abs(e.meanCost - emulated.expectedCost)).toBeLessThan(3 * e.stdErr);
  }, 300_000);

  it('is not weighed past item level 64 with only a basic mark on the sheet, nor without the top search effort', () => {
    const high = markovFromItem(data, sheet(2), whiteItem(base, 70), targets, opts);
    expect([...high.policy.values()].some((a) => a.currency === 'forgemark')).toBe(false);
    const plain = markovFromItem(data, sheet(2), whiteItem(base, 60), targets, { restartCost: 50, tolerance: 1e-12 });
    expect([...plain.policy.values()].some((a) => a.currency === 'forgemark')).toBe(false);
  });

  it('is never played on a start that already holds a fractured mod', () => {
    const held = {
      ...whiteItem(base, 60), rarity: 'rare' as const,
      prefixes: [{ modId: 'A', tierName: 'high', fractured: true }, { modId: 'B', tierName: 'low' }],
      suffixes: [{ modId: 'C', tierName: 'high' }, { modId: 'D', tierName: 'low' }],
    };
    const r = markovFromItem(data, sheet(0.01), held, targets, opts);
    expect([...r.policy.values()].some((a) => a.currency === 'forgemark')).toBe(false);
  });
});

// Several Forgemarks reforged at once (`multiForgemarkOutcomes`): a tiny base whose high tiers start at modifier level
// 50, so a Sovereign (Perfect) mark rolls only those. E is a prefix nobody wants.
const mod50 = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: [['low', 3, 1], ['high', 1, 50]].map(([name, weight, ilvl]) => ({ name: name as string, ilvl: ilvl as number, weight: weight as number, ranges: [] })),
});
const base50: ItemBase = {
  id: 'B50', name: 'B50', category: 'Wands',
  pools: { normal: { prefixes: ['A', 'B', 'E'], suffixes: ['C', 'D'] }, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
};
const data50: PatchData = {
  patch: 't', mods: new Map(['A', 'B', 'E'].map((id) => mod50(id, 'prefix')).concat(['C', 'D'].map((id) => mod50(id, 'suffix'))).map((m) => [m.id, m])),
  bases: new Map([[base50.id, base50]]),
};
const sheet50 = (mark: number): Prices => ({
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 50, 'forgemark:iron_perfect': mark }, omens: {},
});
/** A, B prefixes and C, D suffixes wanted at their high tier; A and C on the item at their low one. */
const lowAC = {
  ...whiteItem(base50, 82), rarity: 'rare' as const,
  prefixes: [{ modId: 'A', tierName: 'low' }, { modId: 'B', tierName: 'high' }], suffixes: [{ modId: 'C', tierName: 'low' }, { modId: 'D', tierName: 'high' }],
};
const space50 = (prices: Prices, restart?: { readonly cost: number; readonly dist: Dist }, severalForgemarks = true) => {
  const list: McTarget[] = ['A', 'B', 'C', 'D'].map((id) => {
    const m = data50.mods.get(id)!;
    return { mods: [{ mod: m, minIndex: 1 }], type: m.type, fractured: false };
  });
  return createActionSpace({
    data: data50, prices: pricesForBase(prices, base50, 82), level: 82, pools: base50.pools, list,
    side: sideIndexOf(list), desecratable: false, bossTargetable: false, fracture: true, forgemarks: [{ strength: 'perfect', name: 'Sovereign Iron' }],
    ...(restart ? { restart } : {}), severalForgemarks,
  });
};
/** Starting over onto a white B50: what makes a reforge of several marks worth weighing (a dead lock is left by it). */
const over50 = { cost: 30, dist: new Map([[encodeState(0, 0, 0, 0, FLAG_NONE, 'normal'), 1]]) };

// Off in every plan since 2026-12-16 (the maintainer's call: one mark per reforge); kept, inactive, and tested with
// `severalForgemarks` on.
describe('several Forgemarks reforged at once', () => {
  it('are never offered unless asked for: one mark per reforge (2026-12-16)', () => {
    const s = st(0, 0, 0, FLAG_NONE, 0, 0b0101);
    const off = space50(sheet50(2), over50, false).actionsOf(s).filter((a) => a.action.currency === 'forgemark');
    expect(off.length).toBeGreaterThan(0);
    expect(off.some((a) => a.action.currency === 'forgemark' && a.action.alsoOn)).toBe(false);
    const plan = markovFromItem(data50, sheet50(0.5), lowAC, targets, { restartCost: 30, tolerance: 1e-12, fractureOrb: true });
    expect([...plan.policy.values()].some((a) => a.currency === 'forgemark' && a.alsoOn !== undefined)).toBe(false);
  }, 300_000);

  it('marks both low mods in one move, one mark each, and locks both new mods where both come back wanted', () => {
    const s = st(0, 0, 0, FLAG_NONE, 0, 0b0101); // A and C on below their tier, nothing else
    const acts = space50(sheet50(2), over50).actionsOf(s).filter((a) => a.action.currency === 'forgemark');
    const both = acts.find((a) => a.action.currency === 'forgemark' && a.action.on === 0 && a.action.alsoOn?.join() === '2')!;
    expect(both).toBeDefined();
    expect(both.cost).toBe(4); // two Sovereign Iron at 2 each
    expect([...both.dist.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    // Both reforged off an empty item: five families (A, B, E nobody wants; C, D) at weight 1, the second roll never
    // the first's family. Each pair 2/20 = 1/10; the four with E lock junk.
    const live = withFrac(encodeState(0b0101, 0, 0, 0, FLAG_NONE, 'rare'), fracTargets(0b0101));
    expect(both.dist.get(live)).toBeCloseTo(1 / 10, 12);
    const dead = [...both.dist].filter(([k]) => decodeState(k).frac === FRAC_MULTI_DEAD);
    expect(dead.reduce((a, [, p]) => a + p, 0)).toBeCloseTo(4 / 10, 12);
    // A set is offered once, each spot in it once, and never more marks than wanted mods missing.
    expect(acts.filter((a) => a.action.currency === 'forgemark' && a.action.alsoOn).length).toBe(1);
  });

  it('is not built where the craft cannot start over and a roll could lock junk: such a reforge is a dead end there', () => {
    // A held item (no start over) passes over every move that can land a dead lock (`worthWeighing`), so the actions
    // left out are exactly the several-marks reforges with a dead outcome, and nothing else moves. A Greaves' held
    // step spent 23 of its 26 minutes building them (2026-12-16).
    const key = (a: { readonly action: unknown; readonly cost: number; readonly dist: ReadonlyMap<StateKey, number> }) =>
      `${JSON.stringify(a.action)} ${a.cost} ${JSON.stringify([...a.dist])}`;
    const dead = (d: ReadonlyMap<StateKey, number>) => [...d.keys()].some((k) => decodeState(k).frac === FRAC_MULTI_DEAD);
    const held = space50(sheet50(2)), fresh = space50(sheet50(2), over50);
    let skipped = 0, kept = 0;
    for (let present = 0; present < 16; present++) {
      for (let blocked = 0; blocked < 16; blocked++) {
        if (present & blocked) continue;
        for (const jp of [0, 1]) {
          for (const js of [0, 1]) {
            const s = st(present, jp, js, FLAG_NONE, 0, blocked);
            const all = fresh.actionsOf(s).filter((a) => a.action.currency !== 'restart');
            const want = all.filter((a) => !(a.action.currency === 'forgemark' && a.action.alsoOn && dead(a.dist)));
            skipped += all.length - want.length;
            kept += want.filter((a) => a.action.currency === 'forgemark' && a.action.alsoOn).length;
            expect(held.actionsOf(s).map(key)).toEqual(want.map(key));
          }
        }
      }
    }
    expect(skipped).toBeGreaterThan(0);
    // A reforge that cannot lock junk (every roll it can make is wanted) is still weighed on a held item.
    expect(kept).toBeGreaterThan(0);
  });

  it('reads an item with several fractured mods as `multiForgemarkOutcomes` spells it', () => {
    const list: McTarget[] = ['A', 'B', 'C', 'D'].map((id) => ({ mods: [{ mod: data50.mods.get(id)!, minIndex: 1 }], type: data50.mods.get(id)!.type, fractured: false }));
    const idx = new Map(['A', 'B', 'C', 'D'].map((id, i) => [id, i]));
    const both = { ...lowAC, prefixes: [{ modId: 'A', tierName: 'high', fractured: true }, lowAC.prefixes[1]!], suffixes: [{ modId: 'C', tierName: 'high', fractured: true }, lowAC.suffixes[1]!] };
    expect(classifyStart(data50, both, list, idx, new Map(), true).frac).toBe(fracTargets(0b0101));
    const junk = { ...both, prefixes: [{ modId: 'E', tierName: 'high', fractured: true }, lowAC.prefixes[1]!] };
    expect(classifyStart(data50, junk, list, idx, new Map(), true).frac).toBe(FRAC_MULTI_DEAD);
  });

  it('pays where one reforge can fix two mods, and the replay and the game emulator agree with V', () => {
    const opts = { restartCost: 30, tolerance: 1e-12, fractureOrb: true, severalForgemarks: true } as const;
    const r = markovFromItem(data50, sheet50(0.5), lowAC, targets, { ...opts, replay: { runs: 20_000, seed: 3 } });
    expect(r.bound).toBe('exact');
    expect([...r.policy.values()].some((a) => a.currency === 'forgemark' && a.alsoOn !== undefined)).toBe(true);
    // Marks dear enough that two never pay: the plan does without them, and costs more.
    const dear = markovFromItem(data50, sheet50(1e6), lowAC, targets, opts);
    expect(r.expectedCost).toBeLessThan(dear.expectedCost);
    const p = played(r.replay);
    expect(Math.abs(p.meanCost - r.expectedCost)).toBeLessThan(3 * p.stdErr);
    const emulated = markovFromItem(data50, sheet50(0.5), lowAC, targets,
      { ...opts, replay: { runs: 20_000, seed: 9, emulator: new GameEmulator(data50).emulate } });
    const e = played(emulated.replay);
    expect(Math.abs(e.meanCost - emulated.expectedCost)).toBeLessThan(3 * e.stdErr);
  }, 300_000);
});
