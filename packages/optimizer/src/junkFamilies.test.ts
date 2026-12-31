import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { createActionSpace } from './markovActions.ts';
import { FLAG_JUNK_PREFIX, FLAG_NONE, decodeState, encodeState, sideIndexOf } from './markovState.ts';
import type { McTarget } from './markovState.ts';

/**
 * TODO 23: a junk mod's family, taken out of the next roll's pool on average (`junkFamilies`).
 *
 * One target prefix T (weight 100) and two junk families, A (300) and B (100). A junk mod that landed
 * took A three times in four, so with one junk prefix on the item T lands 0.75·(100/200) + 0.25·(100/400)
 * = 0.4375 of the time — against 0.2 with the family left in, and 0.4 with the average family (250) taken
 * out, as until 2026-12-30. With two, both families are out and T is certain.
 */
const mk = (id: string, family: string, weight: number): Mod => ({
  id, source: 'normal', type: 'prefix', family, tags: [], text: id,
  tiers: [{ name: 't1', ilvl: 1, weight, ranges: [] }],
});
const base: ItemBase = {
  id: 'S', name: 'S', category: 'Wands',
  pools: {
    normal: { prefixes: ['T', 'A', 'B'], suffixes: [] },
    desecrated: { prefixes: [], suffixes: [] },
    essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't',
  mods: new Map([['T', mk('T', 'FT', 100)], ['A', mk('A', 'FA', 300)], ['B', mk('B', 'FB', 100)]]),
  bases: new Map([['S', base]]),
};
const prices: Prices = { currency: { exalt: 1 }, omens: {} };
const list: McTarget[] = [{ mods: [{ mod: data.mods.get('T')!, minIndex: 0 }], type: 'prefix', fractured: false }];

/** An Exalt's outcomes from a Rare holding `jp` junk prefixes, by state key. */
const exalt = (jp: number, junkFamilies: boolean): Map<string, number> => {
  const { actionsOf } = createActionSpace({
    data, prices, level: 82, pools: base.pools, list, side: sideIndexOf(list), desecratable: false,
    bossTargetable: false, ...(junkFamilies ? { junkFamilies: true } : {}),
  });
  const s = decodeState(encodeState(0, 0, jp, 0, FLAG_NONE, 'rare'));
  const a = actionsOf(s).find((x) => x.action.currency === 'exalt' && x.action.strength === 'base' && !x.action.side)!;
  return a.dist;
};
const landsT = (d: Map<string, number>, jp: number) => d.get(encodeState(1, 0, jp, 0, FLAG_NONE, 'rare')) ?? 0;
const sum = (d: Map<string, number>) => [...d.values()].reduce((x, p) => x + p, 0);

describe('a junk mod’s family, out of the next roll', () => {
  it('leaves the family in when off — every roll with junk priced worse than the game', () => {
    expect(landsT(exalt(1, false), 1)).toBeCloseTo(0.2, 12);
  });

  it('lands the target as often as the game, over each family the junk mod can hold', () => {
    const d = exalt(1, true);
    expect(landsT(d, 1)).toBeCloseTo(0.4375, 12);
    expect(d.get(encodeState(0, 0, 2, 0, FLAG_NONE, 'rare'))).toBeCloseTo(0.5625, 12);
    expect(sum(d)).toBeCloseTo(1, 12);
  });

  it('changes nothing with no junk on the item, and gets two junk mods exactly', () => {
    expect(landsT(exalt(0, true), 0)).toBeCloseTo(0.2, 12);
    expect(landsT(exalt(2, true), 2)).toBeCloseTo(1, 12);
  });
});

/**
 * The Omen of Catalysing Exaltation raises the catalyst's modifiers for its own roll only. The junk already on the item landed at
 * their plain weights: read as rolled at the raised ones it was mostly those, out of the pool now, and the wanted mod came too
 * often (2026-12-30). Checked against every one or two modifiers the junk can be, one after another: all rolled by plain orbs, or
 * all by earlier catalysing Exalts. The plan does not record which, and sits halfway.
 */
describe('a catalysing Exalt beside junk', () => {
  it.each([1, 2])('lands the wanted mod as often as between junk of plain orbs and of catalysing ones, with %i junk prefixes', async (held) => {
    const { FROZEN_PATCH_DIR, loadShippedPatch } = await import('../../engine/src/loadPatch.ts');
    const { catalystFills } = await import('./markovCatalyst.ts');
    const { CATALYSING_OMEN, CATALYST_BY_ID, catalystPriceKey } = await import('../../engine/src/quality.ts');
    const { addDraws } = await import('../../engine/src/emulate.ts');
    const real = loadShippedPatch(FROZEN_PATCH_DIR);
    const amulet = real.bases.get('Amulets')!;
    const armour = real.mods.get('Amulets/GlobalPhysicalDamageReductionRatingPercent')!;
    const minIndex = armour.tiers.length - 4;
    const tl: McTarget[] = [{ mods: [{ mod: armour, minIndex }], type: 'prefix', fractured: false }];
    const fill = catalystFills(tl, 82, 20).find((f) => f.id === 'carapace')!;
    const { actionsOf } = createActionSpace({
      data: real, prices: { currency: { exalt: 1, [catalystPriceKey('carapace')]: 1 }, omens: { [CATALYSING_OMEN]: 1, OmenofSinistralExaltation: 1 } },
      level: 82, pools: amulet.pools, list: tl, side: sideIndexOf(tl), desecratable: false, bossTargetable: false, junkFamilies: true, catalysts: [fill],
    });
    const a = actionsOf(decodeState(encodeState(0, 0, held, 0, FLAG_NONE, 'rare')))
      .find((x) => x.action.currency === 'exalt' && x.action.catalyst && x.action.side === 'prefix')!;
    const tag = CATALYST_BY_ID.get('carapace')!.tag;
    const lands = (prefixes: readonly { modId: string; tierName: string }[], raised: boolean): number => {
      const draws = addDraws(real, { base: amulet, level: 82, rarity: 'rare', prefixes, suffixes: [] }, 0, 'rare', 'prefix');
      const w = (d: (typeof draws)[number]): number => d.w * (d.mod.tags.includes(tag) ? fill.mult : 1);
      if (prefixes.length < held) {
        const junk = draws.filter((d) => d.mod.family !== armour.family).map((d) => ({ d, by: raised ? w(d) : d.w }));
        const all = junk.reduce((x, j) => x + j.by, 0);
        return junk.reduce((x, { d, by }) => x + by / all * lands([...prefixes, { modId: d.mod.id, tierName: d.tierName }], raised), 0);
      }
      const good = new Set(armour.tiers.slice(minIndex).map((t) => t.name));
      return draws.filter((d) => d.mod.id === armour.id && good.has(d.tierName)).reduce((x, d) => x + w(d), 0) / draws.reduce((x, d) => x + w(d), 0);
    };
    const drawn = landsT(a.dist, held);
    const exact = (lands([], false) + lands([], true)) / 2;
    expect(drawn / exact).toBeGreaterThan(0.96);
    expect(drawn / exact).toBeLessThan(1.01);
  }, 120_000);
});

/**
 * The yardstick, on a real craft (docs/validation.md, 2026-09-24): a white Wand, two prefixes and a
 * suffix at their second tier, 30 ex a base — frozen sheet. The replay plays the solved plan on real
 * items, where a junk mod's family IS out of the next roll. Without the correction the solver sat 7.8%
 * above it (z −13.9 at 20,000 crafts); with it, within the dice.
 */
describe('a real craft agrees with its own replay only with junk families out', () => {
  it('lands the solver on the replayed cost, which the old model overstates', async () => {
    const { FROZEN_PATCH_DIR, loadShippedPatch } = await import('../../engine/src/loadPatch.ts');
    const { loadFrozenPrices } = await import('./frozenPrices.ts');
    const { markovFromItem } = await import('./markovFromItem.ts');
    // On the data it was measured on (0.5.5). Re-measured on 1.0's data (2026-12-12, seed 1): z −1.8 with junk
    // families out, −7.8 without, the same picture.
    const real = loadShippedPatch(FROZEN_PATCH_DIR);
    const wands = real.bases.get('Wands')!;
    const targets = [wands.pools.normal.prefixes[0]!, wands.pools.normal.prefixes[1]!, wands.pools.normal.suffixes[0]!]
      .map((modId) => ({ modId, minTierIndex: real.mods.get(modId)!.tiers.length - 2 }));
    const white = { base: wands, level: 82, rarity: 'normal' as const, prefixes: [], suffixes: [] };
    const gapInSe = (junkFamilies: boolean): number => {
      const r = markovFromItem(real, loadFrozenPrices(), white, targets, {
        // Without Essence of the Abyss (2026-11-24), as measured: with it both models land lower and the
        // old one's overstatement shrinks to about 4% (z −2.8 and −4.1 on seeds 1 and 2), while the corrected
        // one still sits within the dice (z +0.7, +1.0).
        // Without bones either (2026-11-25): since a weighted Desecration's offers are read distinct, the
        // plan leans on bones whose draws carry their own junk reading, and the old model's overstatement
        // shrank to z −0.4; this measures the Exalt's junk families alone.
        policy: { excluded: new Set(['essence:perfect:Wands/PerfectEssence_EssenceAbyss', 'desecrate', 'desecrate_ancient', 'desecrate_gnawed']) },
        restartCost: 30, solver: 'policy', junkFamilies, replay: { runs: 10_000, seed: 1, watch: [], maxMillis: 300_000 },
      });
      if (!r.replay?.ok) throw new Error('no replay');
      return (r.replay.meanCost - r.expectedCost) / r.replay.stdErr;
    };
    expect(Math.abs(gapInSe(true))).toBeLessThan(3);
    expect(gapInSe(false)).toBeLessThan(-3);
  }, 300_000);
});

/**
 * …at the floor it was ROLLED at (2026-11-25). Target T rolls only at item level 40 (weight 100); junk A
 * only at 1 (300); junk B at 1 and at 40 (100 each). A junk prefix an Exalt (no floor) landed is A three
 * times in five. A Greater Exalt (floor 35) then draws from T, B's level 40 tier and A, whose only tier is its best
 * and so stays (Minimum Modifier Level): T lands half the time with A held and one time in four with B,
 * 0.6·0.5 + 0.4·0.25 = 0.4 in the game. Read as drawn at the Greater Exalt's own floor, the junk held A three
 * times in four and T landed 0.4375 of the time; before the best tier was kept, an item level 45 pair of Gloves priced
 * its Greater Exalts at 0.52 against 0.33 played. Read as drawn at no floor, or at this orb's own where that takes less out, T lands as
 * often as in the game and never more.
 */
describe('a junk mod’s family, weighed at the floor that rolled it', () => {
  const mods = new Map<string, Mod>([
    ['T', { ...mk('T', 'FT', 100), tiers: [{ name: 't1', ilvl: 40, weight: 100, ranges: [] }] }],
    ['A', mk('A', 'FA', 300)],
    ['B', { ...mk('B', 'FB', 100), tiers: [{ name: 't2', ilvl: 1, weight: 100, ranges: [] }, { name: 't1', ilvl: 40, weight: 100, ranges: [] }] }],
  ]);
  const floored: PatchData = { ...data, mods };
  const fl: McTarget[] = [{ mods: [{ mod: mods.get('T')!, minIndex: 0 }], type: 'prefix', fractured: false }];
  it('never prices a Greater Exalt above the game after a no-floor roll left junk', () => {
    const { actionsOf } = createActionSpace({
      data: floored, prices: { currency: { exalt: 1, exalt_greater: 1 }, omens: {} }, level: 82, pools: base.pools, list: fl,
      side: sideIndexOf(fl), desecratable: false, bossTargetable: false, junkFamilies: true,
    });
    const s = decodeState(encodeState(0, 0, 1, 0, FLAG_NONE, 'rare'));
    const a = actionsOf(s).find((x) => x.action.currency === 'exalt' && x.action.strength === 'greater' && !x.action.side)!;
    expect(landsT(a.dist, 1)).toBeCloseTo(0.4, 12);
    expect(landsT(a.dist, 1)).toBeLessThanOrEqual(0.4 + 1e-12);
    expect(sum(a.dist)).toBeCloseTo(1, 12);
  });
});

/**
 * …and never the same family twice (2026-12-28). One prefix family that is most of a pool, as the six base-defence
 * prefixes of an all-attribute body armour are: A (800), B and C (50 each), and the target T (100). Two junk prefixes
 * are two of the three, so the third is always left. The first one's average (717) taken twice came to more than all of
 * them (900), so no third junk prefix was given any chance and T read as certain.
 */
describe('two junk mods, two families', () => {
  const mods = new Map<string, Mod>([['T', mk('T', 'FT', 100)], ['A', mk('A', 'FA', 800)], ['B', mk('B', 'FB', 50)], ['C', mk('C', 'FC', 50)]]);
  const pools = { ...base.pools, normal: { prefixes: ['T', 'A', 'B', 'C'], suffixes: [] } };
  const skewed: PatchData = { patch: 't', mods, bases: new Map([['S', { ...base, pools }]]) };
  const tl: McTarget[] = [{ mods: [{ mod: mods.get('T')!, minIndex: 0 }], type: 'prefix', fractured: false }];
  it('leaves the family neither holds in the pool', () => {
    const { actionsOf } = createActionSpace({
      data: skewed, prices, level: 82, pools, list: tl, side: sideIndexOf(tl), desecratable: false, bossTargetable: false, junkFamilies: true,
      limits: { prefixes: 4, suffixes: 3 },
    });
    const a = actionsOf(decodeState(encodeState(0, 0, 2, 0, FLAG_NONE, 'rare'))).find((x) => x.action.currency === 'exalt' && !x.action.side)!;
    // The two held, drawn one after the other: A first (8 in 9) then B or C; B or C first, then A (16 in 17) or the other.
    const withA = 8 / 9 + (1 / 9) * (16 / 17);
    expect(landsT(a.dist, 2)).toBeCloseTo(withA * (100 / 150) + (1 - withA) * (100 / 900), 12);
    expect(a.dist.get(encodeState(0, 0, 3, 0, FLAG_NONE, 'rare'))).toBeGreaterThan(0.3);
    expect(sum(a.dist)).toBeCloseTo(1, 12);
  });

  // A bone's offer: a junk mod held takes every mod of its family out, not only itself.
  it('takes the whole family of a held junk mod out of a bone’s offer', () => {
    const many = new Map<string, Mod>([
      ['T', mk('T', 'FT', 100)], ...['A1', 'A2', 'A3', 'A4'].map((id) => [id, mk(id, 'FA', 200)] as const), ['B', mk('B', 'FB', 200)],
      ['D', { ...mk('D', 'FA', 200), source: 'desecrated' as const }], ['E', { ...mk('E', 'FE', 200), source: 'desecrated' as const }],
    ]);
    const p = { ...base.pools, normal: { prefixes: ['T', 'A1', 'A2', 'A3', 'A4', 'B'], suffixes: [] }, desecrated: { prefixes: ['D', 'E'], suffixes: [] } };
    const list1: McTarget[] = [{ mods: [{ mod: many.get('T')!, minIndex: 0 }], type: 'prefix', fractured: false }];
    const { actionsOf } = createActionSpace({
      data: { patch: 't', mods: many, bases: new Map([['S', { ...base, pools: p }]]) }, prices: { currency: { exalt: 1, desecrate: 1 }, omens: {} },
      level: 82, pools: p, list: list1, side: sideIndexOf(list1), desecratable: true, bossTargetable: false, junkFamilies: true,
    });
    const a = actionsOf(decodeState(encodeState(0, 0, 1, 0, FLAG_NONE, 'rare'))).find((x) => x.action.currency === 'desecrate')!;
    // Atoms in pool order: T, A1 to A4, B, D (A's family, desecrated), E. Held: A (800 of 1,000) or B.
    expect(a.atoms!.scenarios.map((x) => ({ p: Number(x.p.toFixed(12)), drop: x.drop }))).toEqual([{ p: 0.8, drop: [1, 2, 3, 4, 6] }, { p: 0.2, drop: [5] }]);
  });
});

/**
 * A bone's junk is often a desecrated mod, which takes nothing out of an orb's pool. Until 2026-12-30 it was read as an ordinary
 * one, and the next Exalt landed the wanted mod too often. T (100), A (300) and B (100) roll; D (400) only a bone gives.
 */
describe('a junk mod a bone placed', () => {
  it('takes its family out of the next Exalt only as often as it is an ordinary mod', () => {
    const mods = new Map<string, Mod>([...data.mods, ['D', { ...mk('D', 'FD', 400), source: 'desecrated' as const }]]);
    const pools = { ...base.pools, desecrated: { prefixes: ['D'], suffixes: [] } };
    const { actionsOf } = createActionSpace({
      data: { patch: 't', mods, bases: new Map([['S', { ...base, pools }]]) }, prices, level: 82, pools, list, side: sideIndexOf(list),
      desecratable: true, bossTargetable: false, junkFamilies: true,
    });
    const a = actionsOf(decodeState(encodeState(0, 0, 1, 0, FLAG_JUNK_PREFIX, 'rare'))).find((x) => x.action.currency === 'exalt' && !x.action.side)!;
    const lands = a.dist.get(encodeState(1, 0, 1, 0, FLAG_JUNK_PREFIX, 'rare'));
    expect(lands).toBeCloseTo((3 / 8) * (100 / 200) + (1 / 8) * (100 / 400) + (4 / 8) * (100 / 500), 12);
  });
});

/**
 * A bone's offer on real boots, two junk suffixes held, against every pair they can be gone through one by one. The pairs were
 * averaged into one pool until 2026-12-30, and a held Intelligence left the desecrated Strength and Intelligence on offer, which
 * the game does not: Dodge was offered 8.6% of the time against 9.0%, and the plan for it read 495 ex against 473 played.
 */
describe('a bone’s offer beside two junk suffixes', () => {
  it('shows the wanted mod as often as over every pair the junk can be', async () => {
    const { FROZEN_PATCH_DIR, loadShippedPatch } = await import('../../engine/src/loadPatch.ts');
    const { desecrationCandidates, offerChances } = await import('../../engine/src/emulate.ts');
    const { familiesOf, modTierWeight } = await import('../../engine/src/pool.ts');
    const { atomBlock, exactKeep } = await import('./markovOffer.ts');
    const real = loadShippedPatch(FROZEN_PATCH_DIR);
    const boots = real.bases.get('Boots_int')!;
    const dodge = real.mods.get('Boots_int/Desecrated_DodgeRoll')!;
    const tl: McTarget[] = [{ mods: [{ mod: dodge, minIndex: 0 }], type: 'suffix', fractured: false }];
    const { actionsOf } = createActionSpace({
      data: real, prices: { currency: { desecrate: 1 }, omens: { OmenofDextralNecromancy: 1 } }, level: 82, pools: boots.pools, list: tl,
      side: sideIndexOf(tl), desecratable: true, bossTargetable: false, junkFamilies: true,
    });
    const a = actionsOf(decodeState(encodeState(0, 0, 0, 2, FLAG_NONE, 'rare'))).find((x) => x.action.currency === 'desecrate' && x.action.side === 'suffix')!;
    const keys = [...a.dist.keys()];
    const hit = keys.findIndex((k) => decodeState(k).present === 1);
    const block = atomBlock(a.atoms!.atoms.map((x) => ({ m: x.m, outs: x.outs.map(([k, f]) => [keys.indexOf(k), f] as const) })), a.atoms!.scenarios);
    const w = keys.map(() => 0);
    exactKeep(block, 0, keys.length, 3, (r) => (r === 0 ? hit : keys.map((_, i) => i).filter((i) => i !== hit)[r - 1]!), w);
    // One junk mod drawn by weight, then another of what its family leaves.
    const at = (m: Mod) => ({ modId: m.id, tierName: m.tiers[0]!.name });
    const junk = (held: readonly Mod[]) => boots.pools.normal.suffixes.map((id) => real.mods.get(id)!)
      .filter((m) => !familiesOf(m).some((f) => [dodge, ...held].some((h) => familiesOf(h).includes(f)))).map((m) => ({ m, w: modTierWeight(m, 0, 82) })).filter((x) => x.w > 0);
    let truth = 0;
    for (const x of junk([])) for (const y of junk([x.m])) {
      const p = x.w / junk([]).reduce((t, j) => t + j.w, 0) * y.w / junk([x.m]).reduce((t, j) => t + j.w, 0);
      const item = { base: boots, level: 82, rarity: 'rare' as const, prefixes: [], suffixes: [at(x.m), at(y.m)] };
      truth += p * offerChances(desecrationCandidates(real, item, { kind: 'desecrate', side: 'suffix', grade: 'preserved' })).get(dodge.id)!;
    }
    expect(w[hit]! / truth).toBeGreaterThan(0.995);
    expect(w[hit]! / truth).toBeLessThan(1.005);
  });
});

/**
 * The craft it was found on, played on the game emulator: an all-attribute body armour wanting Spirit and Cold
 * Resistance. Stated 9,537 ex for a plan that takes about 12,250 to play (a quarter cheap); now 11,069 against the same.
 * What is left is the average itself: the state counts junk, not which junk it is.
 */
describe('an all-attribute body armour is not priced a quarter cheap', () => {
  it('states about what the plan costs to play', async () => {
    const { FROZEN_PATCH_DIR, loadShippedPatch } = await import('../../engine/src/loadPatch.ts');
    const { loadFrozenPrices } = await import('./frozenPrices.ts');
    const { auditCraft } = await import('./audit/auditCraft.ts');
    const real = loadShippedPatch(FROZEN_PATCH_DIR);
    const B = 'Body_Armours_str_dex_int';
    const want = (id: string, best: number) => ({ modId: `${B}/${id}`, minTierIndex: real.mods.get(`${B}/${id}`)!.tiers.length - best });
    const white = { base: real.bases.get(B)!, level: 82, rarity: 'normal' as const, prefixes: [], suffixes: [] };
    const a = auditCraft(real, loadFrozenPrices(), white, [want('BaseSpirit', 3), want('ColdResistance', 4)], { runs: 3000, seed: 7, solve: { restartCost: 1000 } });
    expect(a.refused).toBeUndefined();
    expect(a.odds.flatMap((o) => o.impossible)).toEqual([]);
    expect(a.V / a.mean).toBeGreaterThan(0.85);
    expect(a.V / a.mean).toBeLessThan(1.1);
  }, 300_000);
});
