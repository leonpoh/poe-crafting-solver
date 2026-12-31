import { describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { createActionSpace } from './markovActions.ts';
import type { MarkovResult, ReplayReport, ReplayResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import { withGatedMoves } from './markovGate.ts';
import type { Dist, McState, McTarget, StateKey } from './markovState.ts';
import {
  FLAG_JUNK_PREFIX, FLAG_NONE, FRAC_FLAGGED_JUNK, bumpLow, flagLowOf, isLowVariant, withBlockedLow, withFlagLow, withFrac, classifyStart, decodeState, encodeState, has, lowAt, lowPrefixes, lowSuffixes, lowVariants, packLow,
  sideIndexOf,
} from './markovState.ts';
import { whittleFloorOf } from './markovWhittle.ts';

/**
 * The Omen of Whittling in the true cost (2026-11-18), on a Chaos Orb of every strength. The omen takes
 * "the lowest level modifier" (poe2db); the lattice knows only how many junk mods per side sit below every
 * target's accepted level (`lo`), and reads the rest cautiously.
 */

// Targets roll at one tier, level 60. Junk rolls at level 1 or 40 — always under every target, so here
// the lattice's `lo` is the whole truth and the replay must land on V. A Perfect Chaos (floor 50) can roll
// no junk at all; a Greater one (floor 35) only the level-40 tier.
const tier = (name: string, ilvl: number, weight: number) => ({ name, ilvl, weight, ranges: [] });
const target = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id, tiers: [tier('t', 60, 1)],
});
const junk = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id, tiers: [tier('low', 1, 6), tier('mid', 40, 2)],
});
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: {
    normal: { prefixes: ['A', 'B', 'J1'], suffixes: ['C', 'J2', 'J3'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
const mods = [target('A', 'prefix'), target('B', 'prefix'), junk('J1', 'prefix'), target('C', 'suffix'), junk('J2', 'suffix'), junk('J3', 'suffix')];
const data: PatchData = { patch: 't', mods: new Map(mods.map((m) => [m.id, m])), bases: new Map([[base.id, base]]) };
const targets = ['A', 'B', 'C'].map((modId) => ({ modId }));
const sheet = (whittling?: number): Prices => ({
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, chaos_greater: 6, chaos_perfect: 9 },
  omens: whittling === undefined ? {} : { OmenofWhittling: whittling },
});
function played(r: ReplayReport | undefined): ReplayResult {
  if (!r?.ok) throw new Error(`no replay: ${r ? r.reason : 'absent'}`);
  return r;
}

const list: McTarget[] = ['A', 'B', 'C'].map((id) => {
  const mod = data.mods.get(id)!;
  return { mods: [{ mod, minIndex: 0 }], type: mod.type, fractured: false };
});
const space = (prices: Prices = sheet(20)) => createActionSpace({
  data, prices, level: 100, pools: base.pools, list, side: sideIndexOf(list), desecratable: false, bossTargetable: true,
  whittle: whittleFloorOf(list),
});
const st = (present: number, jp: number, js: number, lo = 0, flagged = FLAG_NONE): McState =>
  decodeState(encodeState(present, 0, jp, js, flagged, 'rare', 0, lo));
const whittled = (s: McState, strength?: 'greater' | 'perfect'): Dist | undefined =>
  space().actionsOf(s).find((a) => a.action.currency === 'chaos' && a.action.whittle === true
    && (a.action.strength ?? undefined) === strength)?.dist;
// Junk's best tier (40) lies under both the Greater and the Perfect floor, so it keeps that tier at either (the game's
// Minimum Modifier Level): the two strengths draw alike and only the cheaper, the Greater, is a move. With A and C on,
// B (1) and the three junk mods (2 each) are the draw.
const B_LANDS = 1 / 7;
const total = (d: Dist): number => [...d.values()].reduce((a, b) => a + b, 0);

describe('the level line and the low-junk axis', () => {
  it('is the lowest accepted level of any target', () => {
    expect(whittleFloorOf(list)).toEqual({ below: 60, levels: [60, 60, 60], lines: [60] });
  });

  it('a held item reads its junk under the line onto the axis, and the mod a bone placed into its own bucket', () => {
    const item = {
      ...whiteItem(base, 100), rarity: 'rare' as const,
      prefixes: [{ modId: 'A', tierName: 't' }, { modId: 'J1', tierName: 'mid' }],
      suffixes: [{ modId: 'J2', tierName: 'low' }, { modId: 'J3', tierName: 'low', desecrated: true }],
    };
    const idx = new Map([['A', 0], ['B', 1], ['C', 2]]);
    const s = classifyStart(data, item, list, idx, new Map(), false, 60);
    expect([s.jp, s.js, lowPrefixes(s), lowSuffixes(s)]).toEqual([1, 2, 1, 1]);
    // J3 is the bone's (level 1): not a count, but its own bucket, under the line.
    expect(flagLowOf(s.lo, 1)).toBe(0);
    // Without the line nothing is low, and the key is spelt exactly as before.
    expect(classifyStart(data, item, list, idx).lo).toBeUndefined();
  });

  it('spells every split of the plain junk, each with the flagged mod under the line or not', () => {
    const k = encodeState(0b001, 0, 2, 1, FLAG_JUNK_PREFIX, 'rare');
    const v = lowVariants(k).map((x) => decodeState(x));
    expect(v.map((s) => [lowPrefixes(s), lowSuffixes(s), flagLowOf(s.lo, 1)])).toEqual([
      [0, 0, 0], [0, 1, -1], [0, 1, 0], [1, 0, -1], [1, 0, 0], [1, 1, -1], [1, 1, 0],
    ]);
    // …and none for it once the craft's Fracturing Orb has locked it: nothing removes it then.
    expect(lowVariants(withFrac(k, FRAC_FLAGGED_JUNK)).map((x) => flagLowOf(decodeState(x).lo, 1))).toEqual([-1, -1, -1]);
    expect(lowVariants(encodeState(0b001, 0, 0, 0, FLAG_NONE, 'rare'))).toEqual([]);
  });
});

describe('the Whittled Chaos as a move', () => {
  it('takes a low junk mod for certain, and a Greater Chaos then draws the target beside the junk\'s best tier', () => {
    // A and C on, one low junk prefix: the omen takes it, so every result holds A, C and one new modifier.
    const d = whittled(st(0b101, 1, 0, packLow(1, 0)), 'greater')!;
    expect(total(d)).toBeCloseTo(1, 12);
    expect(d.get(encodeState(0b111, 0, 0, 0, FLAG_NONE, 'rare'))).toBeCloseTo(B_LANDS, 12);
    for (const k of d.keys()) expect(decodeState(k).present & 0b101).toBe(0b101);
  });

  it('splits a plain Chaos roll\'s junk by level: under the line it is low', () => {
    const d = whittled(st(0b101, 1, 0, packLow(1, 0)))!;
    // Base strength: B, or junk J1 (prefix), or junk J2/J3 (suffix) — every junk tier is under 60.
    for (const [k, p] of d) {
      const s = decodeState(k);
      if (s.jp + s.js > 0) {
        expect(lowPrefixes(s)).toBe(s.jp);
        expect(lowSuffixes(s)).toBe(s.js);
      }
      expect(p).toBeGreaterThan(0);
    }
  });

  it('with no low junk, assumes the worst: a target goes', () => {
    // One junk suffix, NOT known to be low: the cautious reading takes a target (A or C, tied at 60).
    const d = whittled(st(0b101, 0, 1, 0), 'greater')!;
    for (const k of d.keys()) expect(decodeState(k).js).toBeGreaterThanOrEqual(1);
  });

  it('a plain Annulment that takes a low junk mod lowers the count', () => {
    const annul = space().actionsOf(st(0b001, 2, 0, packLow(1, 0)))
      .find((a) => a.action.currency === 'annul' && !('side' in a.action) && !('light' in a.action))!.dist;
    // Three mods: the target, the low junk, the other junk — a third each.
    expect(annul.get(encodeState(0b001, 0, 1, 0, FLAG_NONE, 'rare', 0, 0))).toBeCloseTo(1 / 3, 12);
    expect(annul.get(encodeState(0b001, 0, 1, 0, FLAG_NONE, 'rare', 0, packLow(1, 0)))).toBeCloseTo(1 / 3, 12);
  });

  it('is not offered where the plan without it already finishes for less than the move costs', () => {
    const at = (worth: number) => createActionSpace({
      data, prices: sheet(20), level: 100, pools: base.pools, list, side: sideIndexOf(list), desecratable: false,
      bossTargetable: true, whittle: { ...whittleFloorOf(list), worth: () => worth },
    }).actionsOf(st(0b101, 1, 0, packLow(1, 0))).filter((a) => a.action.currency === 'chaos' && a.action.whittle === true);
    expect(at(1e9).length).toBe(2);
    // 25 buys a plain whittle (5 + 20) and nothing dearer; at 26 the plain one is offered, not the Greater (26).
    expect(at(25).length).toBe(0);
    expect(at(26).map((a) => a.action.currency === 'chaos' ? a.action.strength : 'x')).toEqual([undefined]);
  });

  it('takes the mod a bone placed when its level is the lowest, and frees the item to desecrate again', () => {
    // A and C on, one junk prefix — the bone's, under the line: the omen takes it, and the flag goes.
    const d = whittled(st(0b101, 1, 0, withFlagLow(0, 1, 0), FLAG_JUNK_PREFIX), 'greater')!;
    expect(total(d)).toBeCloseTo(1, 12);
    expect(d.get(encodeState(0b111, 0, 0, 0, FLAG_NONE, 'rare'))).toBeCloseTo(B_LANDS, 12);
    for (const k of d.keys()) expect(decodeState(k).flagged).toBe(FLAG_NONE);
  });

  it('splits the lowest bucket evenly between plain junk and the bone\'s mod', () => {
    const d = whittled(st(0b101, 2, 0, withFlagLow(packLow(1, 0), 1, 0), FLAG_JUNK_PREFIX), 'greater')!;
    expect(total(d)).toBeCloseTo(1, 12);
    expect(d.get(encodeState(0b111, 0, 1, 0, FLAG_NONE, 'rare', 0, packLow(1, 0)))).toBeCloseTo(0.5 * B_LANDS, 12);
    expect(d.get(encodeState(0b111, 0, 1, 0, FLAG_JUNK_PREFIX, 'rare', 0, withFlagLow(0, 1, 0)))).toBeCloseTo(0.5 * B_LANDS, 12);
  });

  it('reads the bone\'s mod above the line as any junk there: a target is assumed to go', () => {
    const d = whittled(st(0b101, 1, 0, 0, FLAG_JUNK_PREFIX), 'greater')!;
    for (const k of d.keys()) expect(decodeState(k).flagged).toBe(FLAG_JUNK_PREFIX);
  });

  it('takes an off-tier mod whose level is the lowest, freeing its family to roll again', () => {
    // A on, C off tier under the line, one junk prefix NOT known to be low: the omen takes C's roll.
    const s = decodeState(encodeState(0b001, 0b100, 1, 0, FLAG_NONE, 'rare', 0, withBlockedLow(0, 1, 2, 0)));
    const d = whittled(s, 'greater')!;
    expect(total(d)).toBeCloseTo(1, 12);
    for (const k of d.keys()) { expect(decodeState(k).blocked).toBe(0); expect(decodeState(k).jp).toBeGreaterThanOrEqual(1); }
  });

  it('reads an off-tier mod above every line as not provably lowest: a target is assumed to go', () => {
    const d = whittled(decodeState(encodeState(0b001, 0b100, 1, 0, FLAG_NONE, 'rare')), 'greater')!;
    for (const k of d.keys()) expect(decodeState(k).blocked).toBe(0b100);
  });

  it('is not offered without the omen\'s price', () => {
    const acts = space(sheet()).actionsOf(st(0b101, 1, 0, packLow(1, 0)));
    expect(acts.some((a) => a.action.currency === 'chaos' && a.action.whittle === true)).toBe(false);
  });
});

describe('the Omen of Whittling in a solve', () => {
  const opts = { restartCost: 30, tolerance: 1e-12, replay: { runs: 20_000, seed: 5 } } as const;

  it('pays on a craft that can afford it, and the replay agrees with V', () => {
    const without = markovFromItem(data, sheet(), whiteItem(base, 100), targets, opts);
    const withOmen = markovFromItem(data, sheet(2), whiteItem(base, 100), targets, opts);
    expect(withOmen.bound).toBe('exact');
    expect(withOmen.expectedCost).toBeLessThan(without.expectedCost);
    expect([...withOmen.policy.values()].some((a) => a.currency === 'chaos' && a.whittle === true)).toBe(true);
    expect(withOmen.whittled).toBe(true);
    expect('whittleCeiling' in withOmen).toBe(false);
    const r = played(withOmen.replay);
    expect(Math.abs(r.meanCost - withOmen.expectedCost)).toBeLessThan(3 * r.stdErr);
  });

  it('leaves a craft the omen cannot pay on exactly as it was (the gate)', () => {
    const plain = { restartCost: 30, tolerance: 1e-12 } as const;
    const a = markovFromItem(data, sheet(), whiteItem(base, 100), targets, plain);
    const b = markovFromItem(data, sheet(1e9), whiteItem(base, 100), targets, plain);
    expect(b.expectedCost).toBe(a.expectedCost);
    expect(b.nodes.length).toBe(a.nodes.length);
    expect(b.whittled).toBeUndefined();
  });

  it('reaches the same answer to the last digit when no move is held and every one is rebuilt on read', () => {
    const held = markovFromItem(data, sheet(2), whiteItem(base, 100), targets, { restartCost: 30, tolerance: 1e-12 });
    const rebuilt = markovFromItem(data, sheet(2), whiteItem(base, 100), targets, { restartCost: 30, tolerance: 1e-12, moveByteBudget: 0 });
    expect(rebuilt.expectedCost).toBe(held.expectedCost);
    expect([...rebuilt.policy]).toEqual([...held.policy]);
  });

  it('carries through a solve that also weighs the Fracturing Orb, and the replay still agrees', () => {
    const both = { ...sheet(2), currency: { ...sheet(2).currency, fracturing: 3 } };
    const r = markovFromItem(data, both, whiteItem(base, 100), targets, { ...opts, fractureOrb: true });
    expect(r.bound).toBe('exact');
    const alone = markovFromItem(data, sheet(2), whiteItem(base, 100), targets, opts);
    expect(r.expectedCost).toBeLessThanOrEqual(alone.expectedCost + 1e-9);
    const rp = played(r.replay);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
  });

  it('is off when the caller says so', () => {
    const r = markovFromItem(data, sheet(2), whiteItem(base, 100), targets, { restartCost: 30, tolerance: 1e-12, whittling: false });
    expect([...r.policy.values()].some((a) => a.currency === 'chaos' && a.whittle === true)).toBe(false);
  });
});

describe('the Omen of Whittling beside a bone', () => {
  // The same craft on a Wand (a base a bone desecrates), with a desecrated pool: an abyss-like prefix at
  // level 1 — under the line, so the omen can take it — and a carved suffix at 65, above it.
  const wand: ItemBase = {
    ...base, id: 'W', category: 'Wands',
    pools: { ...base.pools, desecrated: { prefixes: ['DP'], suffixes: ['DS'] } },
  };
  const carved = (id: string, type: 'prefix' | 'suffix', ilvl: number): Mod => ({
    id, source: 'desecrated', type, family: id, tags: [], text: id, tiers: [tier('d', ilvl, 2500)],
  });
  const wandData: PatchData = {
    patch: 't', bases: new Map([[wand.id, wand]]),
    mods: new Map([...data.mods, ['DP', carved('DP', 'prefix', 1)], ['DS', carved('DS', 'suffix', 65)]]),
  };
  const boneSheet = (whittling?: number): Prices => ({ ...sheet(whittling), currency: { ...sheet(whittling).currency, desecrate: 1 } });
  const opts = { restartCost: 30, tolerance: 1e-12, replay: { runs: 20_000, seed: 11 } } as const;

  it('whittles with a bone\'s mod on the item, and the replay agrees with V', () => {
    const r = markovFromItem(wandData, boneSheet(2), whiteItem(wand, 100), targets, opts);
    expect(r.bound).toBe('exact');
    expect(r.whittled).toBe(true);
    const boned = [...r.policy].filter(([k, a]) => decodeState(k as StateKey).flagged !== FLAG_NONE && a.currency === 'chaos' && a.whittle === true);
    expect(boned.length).toBeGreaterThan(0);
    const rp = played(r.replay);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
  });
});

describe('the Omen of Whittling beside an off-tier mod', () => {
  // Every target has a low tier (level 10, three times as likely) under the one wanted (60), so rolls land
  // off tier often, and an off-tier roll is the lowest mod on the item.
  const tiered = (id: string, type: 'prefix' | 'suffix'): Mod => ({
    id, source: 'normal', type, family: id, tags: [], text: id, tiers: [tier('lo', 10, 3), tier('t', 60, 1)],
  });
  const offData: PatchData = {
    patch: 't', bases: data.bases,
    mods: new Map([...data.mods, ...(['A', 'B'] as const).map((id) => [id, tiered(id, 'prefix')] as const), ['C', tiered('C', 'suffix')]]),
  };
  const wanted = ['A', 'B', 'C'].map((modId) => ({ modId, minTierIndex: 1 }));
  const opts = { restartCost: 30, tolerance: 1e-12, replay: { runs: 20_000, seed: 13 } } as const;

  it('whittles with an off-tier mod on the item, and the replay agrees with V', () => {
    const r = markovFromItem(offData, sheet(2), whiteItem(base, 100), wanted, opts);
    expect(r.bound).toBe('exact');
    const off = [...r.policy].filter(([k, a]) => decodeState(k as StateKey).blocked !== 0 && a.currency === 'chaos' && a.whittle === true);
    expect(off.length).toBeGreaterThan(0);
    const rp = played(r.replay);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
    // An item whose only other mod is a low roll names the lines too: its key says which one the roll sits under, and the cards say it.
    const bare = r.nodes.filter((n) => !n.isGoal && n.blocked.length > 0 && n.junkPrefixes + n.junkSuffixes === 0);
    expect(bare.length).toBeGreaterThan(0);
    for (const n of bare) expect(n.lowJunk).toMatchObject({ under: [], lines: [60] });
  }, 300_000);

  it('solves a craft whose tracked moves outgrow the budget without the off-tier levels, and says so', () => {
    const r = markovFromItem(offData, sheet(2), whiteItem(base, 100), wanted, { restartCost: 30, tolerance: 1e-12, moveByteBudget: 2_000 });
    expect(r.offTierUntracked).toBe(true);
    expect(r.bound).toBe('exact');
    expect([...r.policy].filter(([k, a]) => decodeState(k as StateKey).blocked !== 0 && a.currency === 'chaos' && a.whittle === true)).toEqual([]);
  }, 300_000);

  it('solves it again only once the build that outgrew the budget has returned, so its moves can go first', () => {
    // Called from inside that build, the retry ran beside its whole lattice and up to MOVE_BYTE_BUDGET (1.5 GB) of its
    // moves (2026-12-19). Every progress report of the retry is read for how many solves are on the stack.
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 200;
    let deepest = 0;
    try {
      const onProgress = (): void => {
        const frames = (new Error().stack ?? '').split('\n').filter((l) => /\bsolveFromItem\b/.test(l)).length;
        deepest = Math.max(deepest, frames);
      };
      const r = markovFromItem(offData, sheet(2), whiteItem(base, 100), wanted, { restartCost: 30, tolerance: 1e-12, moveByteBudget: 2_000, onProgress });
      expect(r.offTierUntracked).toBe(true);
    } finally {
      Error.stackTraceLimit = limit;
    }
    expect(deepest).toBe(1);
  }, 300_000);

  it('keeps the plan without the omen when the solve with it reaches too many states, and says so', () => {
    const plain = markovFromItem(offData, sheet(2), whiteItem(base, 100), wanted, { restartCost: 30, tolerance: 1e-12, whittling: false });
    const r = markovFromItem(offData, sheet(2), whiteItem(base, 100), wanted, { restartCost: 30, tolerance: 1e-12, reachedStateCap: 10 });
    expect(r.gatedTooBig).toBe(true);
    expect(r.bound).toBe('exact');
    expect(r.expectedCost).toBe(plain.expectedCost);
    expect([...r.policy].filter(([, a]) => a.currency === 'chaos' && a.whittle === true)).toEqual([]);
  }, 300_000);
});

describe('the gate over two moves', () => {
  const stub = (calls: (readonly boolean[])[]) => (on: readonly boolean[]): MarkovResult => {
    calls.push(on);
    return { feasible: true, bound: 'exact', expectedCost: on.some(Boolean) ? 1 : 2, fractureCeiling: 100, whittleCeiling: 50 } as unknown as MarkovResult;
  };
  it('solves again with only the moves whose ceiling beats their price', () => {
    const calls: (readonly boolean[])[] = [];
    const r = withGatedMoves(stub(calls), [
      { price: 10, ceiling: (x) => x.fractureCeiling, name: 'f' }, { price: 60, ceiling: (x) => x.whittleCeiling, name: 'w' },
    ], {});
    expect(calls).toEqual([[false, false], [true, false]]);
    expect(r.expectedCost).toBe(1);
    expect('whittleCeiling' in r || 'fractureCeiling' in r).toBe(false);
  });
  it('a check refuses a plan the omen makes cheaper, reading it again only as a check', () => {
    const calls: (readonly boolean[])[] = [];
    const moves = [{ price: undefined, ceiling: () => undefined, name: 'f' }, { price: 40, ceiling: (x: MarkovResult) => x.whittleCeiling, name: 'the Omen of Whittling' }];
    const refused = withGatedMoves(stub(calls), moves, { seedOnly: true });
    expect(refused.feasible).toBe(false);
    expect(refused.reason).toContain('the Omen of Whittling');
    const certified = withGatedMoves(stub(calls), [moves[0]!, { ...moves[1]!, price: 60 }], { seedOnly: true });
    expect(certified.feasible).toBe(true);
    expect('whittleCeiling' in certified).toBe(false);
    // The refused plan is read once more on the omen's lattice, as a check (`seedOnly`), never as a solve.
    expect(calls).toEqual([[false, false], [false, true], [false, false]]);
  });
  it('a check certifies a plan the omen does not make cheaper', () => {
    const same = (on: readonly boolean[]): MarkovResult =>
      ({ feasible: true, bound: 'exact', expectedCost: 2, whittleCeiling: 50, ...(on[1] ? { whittled: true } : {}) }) as unknown as MarkovResult;
    const moves = [{ price: undefined, ceiling: () => undefined, name: 'f' }, { price: 40, ceiling: (x: MarkovResult) => x.whittleCeiling, name: 'w' }];
    const r = withGatedMoves(same, moves, { seedOnly: true });
    expect(r).toMatchObject({ feasible: true, expectedCost: 2, whittled: true });
  });
  it('shows the first answer while the second solve runs, and only then', () => {
    const calls: (readonly boolean[])[] = [];
    const seen: { cost: number; calls: number }[] = [];
    const moves = [{ price: 10, ceiling: (x: MarkovResult) => x.fractureCeiling, name: 'f' }, { price: undefined, ceiling: () => undefined, name: 'w' }];
    const r = withGatedMoves(stub(calls), moves, { onPreview: (p) => seen.push({ cost: p.expectedCost, calls: calls.length }) });
    expect(seen).toEqual([{ cost: 2, calls: 1 }]);
    expect(r.expectedCost).toBe(1);
    seen.length = 0;
    withGatedMoves(stub([]), [{ ...moves[0]!, price: 200 }, moves[1]!], { onPreview: (p) => seen.push({ cost: p.expectedCost, calls: 0 }) });
    withGatedMoves(stub([]), moves, { seedOnly: true, onPreview: (p) => seen.push({ cost: p.expectedCost, calls: 0 }) });
    expect(seen).toEqual([]);
  });
  it('keeps the first answer, flagged, when the second solve is too big', () => {
    const r = withGatedMoves((on) => (on.some(Boolean)
      ? { feasible: false, tooBig: true, expectedCost: Infinity, bound: 'exact' }
      : { feasible: true, bound: 'exact', expectedCost: 2, fractureCeiling: 100 }) as unknown as MarkovResult,
    [{ price: 10, ceiling: (x) => x.fractureCeiling, name: 'f' }], {});
    expect(r.feasible).toBe(true);
    expect(r.expectedCost).toBe(2);
    expect(r.gatedTooBig).toBe(true);
  });
  it('never solves twice when neither pays', () => {
    const calls: (readonly boolean[])[] = [];
    withGatedMoves(stub(calls), [{ price: 200, ceiling: (x) => x.fractureCeiling, name: 'f' }, { price: undefined, ceiling: () => 1e9, name: 'w' }], {});
    expect(calls).toEqual([[false, false]]);
  });
});

describe('more than one level line', () => {
  // A wants level 40, C level 60; junk rolls at 1 (under both lines) or 45 (between them), never at a
  // Perfect Chaos's floor of 50.
  const tA = { ...target('A', 'prefix'), tiers: [tier('t', 40, 1)] };
  const jx = (id: string, type: 'prefix' | 'suffix'): Mod => ({ ...junk(id, type), tiers: [tier('low', 1, 1), tier('mid', 45, 1)] });
  const mods2 = [tA, target('B', 'prefix'), jx('J1', 'prefix'), target('C', 'suffix'), jx('J2', 'suffix'), jx('J3', 'suffix')];
  const data2: PatchData = { patch: 't', mods: new Map(mods2.map((m) => [m.id, m])), bases: new Map([[base.id, base]]) };
  const list2: McTarget[] = ['A', 'B', 'C'].map((id) => {
    const mod = data2.mods.get(id)!;
    return { mods: [{ mod, minIndex: 0 }], type: mod.type, fractured: false };
  });
  const floor = whittleFloorOf(list2, Infinity);
  const acts = (s: McState) => createActionSpace({
    data: data2, prices: sheet(20), level: 100, pools: base.pools, list: list2, side: sideIndexOf(list2), desecratable: false,
    bossTargetable: true, whittle: floor,
  }).actionsOf(s).find((a) => a.action.currency === 'chaos' && a.action.whittle === true && a.action.strength === 'greater')!.dist;
  // Two lines: digit (side·2 + bucket). One junk suffix in bucket 1 (between 40 and 60).
  const between = bumpLow(0, 2, 'suffix', 1, 1);
  const k = 2;

  it('draws a line at every distinct accepted level', () => {
    expect(floor.lines).toEqual([40, 60]);
  });

  it('junk between the lines is lower than C alone, so the omen takes it', () => {
    // C on (60) and one junk suffix at 45: the junk goes and C stays, and the roll that follows can land A or B.
    const d = acts(st(0b100, 0, 1, between));
    for (const key of d.keys()) {
      const s = decodeState(key);
      expect(has(s.present, 2)).toBe(true);
    }
    expect([...d.keys()].some((key) => decodeState(key).js === 0)).toBe(true);
    expect(total(d)).toBeCloseTo(1, 12);
  });

  it('but not lower than A, so with A on the cautious reading takes A', () => {
    const d = acts(st(0b101, 0, 1, between));
    for (const key of d.keys()) {
      const s = decodeState(key);
      // The junk stays. A can come back in the roll, at its only tier (40), which every floor keeps.
      expect(lowAt(s.lo, k, 'suffix', 1)).toBeGreaterThanOrEqual(1);
    }
  });

  it('a held item sorts its junk into the buckets by real level', () => {
    const item = {
      ...whiteItem(base, 100), rarity: 'rare' as const,
      prefixes: [{ modId: 'J1', tierName: 'low' }],
      suffixes: [{ modId: 'C', tierName: 't' }, { modId: 'J2', tierName: 'mid' }],
    };
    const s = classifyStart(data2, item, list2, new Map([['A', 0], ['B', 1], ['C', 2]]), new Map(), false, floor.lines);
    expect([lowAt(s.lo, k, 'prefix', 0), lowAt(s.lo, k, 'suffix', 0), lowAt(s.lo, k, 'suffix', 1)]).toEqual([1, 0, 1]);
  });

  it('tells a spelling of the lattice from one outside it exactly as `lowVariants` lists them', () => {
    // Every code up to the craft's last digit, against the list: one line with the blocked digits, two
    // lines without them (the codes run to 8^(2k + 1 + n), so that keeps the sweep small).
    const one = { prefix: [true], suffix: [true], flagged: { prefix: [true], suffix: [false] }, blocked: [[true], [false], [true]] };
    const two = { prefix: [true, false], suffix: [true, true], flagged: { prefix: [false, true], suffix: [true, false] } };
    for (const [lines, live] of [[1, one], [2, two]] as const) {
      for (const base of [
        encodeState(0b001, 0b100, 2, 1, FLAG_JUNK_PREFIX, 'rare'),
        encodeState(0b000, 0b101, 1, 2, FLAG_NONE, 'rare'),
        withFrac(encodeState(0b001, 0b100, 2, 1, FLAG_JUNK_PREFIX, 'rare'), FRAC_FLAGGED_JUNK),
      ]) {
        const listed = new Set(lowVariants(base, lines, live));
        const bar = base.indexOf('|');
        const head = bar < 0 ? base : base.slice(0, bar);
        const tail = bar < 0 ? '' : base.slice(bar);
        const found = new Set<string>();
        for (let lo = 1; lo < 8 ** (2 * lines + 1 + ('blocked' in live ? 3 : 0)) * 8; lo++) {
          const k = `${head}~${lo}${tail}` as StateKey;
          if (isLowVariant(k, lines, 3, live)) found.add(k);
        }
        expect(found).toEqual(listed);
        expect(listed.size).toBeGreaterThan(0);
      }
    }
  });

  it('spells every split over the live buckets only', () => {
    const key = encodeState(0b100, 0, 0, 1, FLAG_NONE, 'rare');
    expect(lowVariants(key, 2).length).toBe(2);
    expect(lowVariants(key, 2, { prefix: [true, true], suffix: [false, true], flagged: { prefix: [false, false], suffix: [false, false] } }).map((x) => decodeState(x).lo)).toEqual([between]);
  });

  it('solves, and the replay agrees with V', () => {
    const r = markovFromItem(data2, sheet(2), whiteItem(base, 100), targets, { restartCost: 30, tolerance: 1e-12, replay: { runs: 20_000, seed: 7 } });
    expect(r.bound).toBe('exact');
    const rp = played(r.replay);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
  });
});
