import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { FROZEN_PATCH_DIR, loadPatch, whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import { loadFrozenPricesAsRecorded } from './frozenPrices.ts';
import type { MarkovResult, ReplayResult } from './markovFromItem.ts';
import { markovFromItem } from './markovFromItem.ts';
import { resolveSiblings } from './markovSiblings.ts';
import { decodeState, isAccepting } from './markovState.ts';
import { markovFingerprint, markovIdentityCrafts } from './__fixtures__/siblingCrafts.ts';

const data = loadPatch(FROZEN_PATCH_DIR);

describe('family siblings — crafts that have none are untouched', () => {
  // Recorded at 2a4b384, before the solver knew a DIFFERENT mod of a target's family blocks it (the
  // crafts and the fingerprint live in `__fixtures__/siblingCrafts.ts`, so the recording and this
  // check cannot disagree about what was run). Every target here is LONELY — nothing else the base can
  // roll shares its family — so the fix has nothing to act on, and anything it moved would be a leak.
  const recorded = JSON.parse(readFileSync(
    join(import.meta.dirname, '__fixtures__', 'pre-sibling-markov.json'), 'utf8')) as Record<string, unknown>;
  // The held Rare's Perfect Essence entry was re-recorded 2026-12-29: a full side with nothing removable opposite is now
  // offered the essence (`perfectEssenceOutcomes`), which moved the bare item's cost by 5 parts in 100 million.
  // All re-recorded 2026-12-30: a modifier's best tier now lands under a stronger orb's floor (the game's Minimum Modifier
  // Level), which was meant to move them. With that rule alone switched off, every one still matched its old recording.
  // All but the desecrated target's re-recorded 2026-12-31: a bone settles its side first and offers one desecrated
  // modifier for certain (bone.ts), which was meant to move them. With bones left out, every one cost the same before and after.
  // The held Rare's Perfect Essence entry again, 2026-12-31: a full side makes its own room whatever the other side holds
  // (tried in game), which moved the bare item's cost by 2 parts in 100 million.
  // And once more, 2026-12-31: that craft wants the Mark of the Abyssal Lord, whose essence the game refuses on an item with a
  // desecrated modifier, so the bare item's cost went from 273 to 531. With that rule alone switched off it still matched.
  // On the sheet it was recorded on: the frozen sheet without the prices added 2026-12-03.
  const asRecorded = loadFrozenPricesAsRecorded();

  for (const craft of markovIdentityCrafts(data, asRecorded)) {
    it(`${craft.name}: byte-identical to the recording`, () => {
      // On phase A's sweeps, as recorded: the exact phase A (2026-11-17) lands the same costs a few
      // significant digits further on, which this byte comparison would read as a sibling leak.
      expect(markovFingerprint(craft.run({ exactPhaseA: false }))).toEqual(recorded[craft.name]);
    });
  }

  it('the recording covers every identity craft, and nothing else', () => {
    expect(Object.keys(recorded).sort()).toEqual(markovIdentityCrafts(data, asRecorded).map((c) => c.name).sort());
  });
});

// ── The fix itself, on crafts small enough to reason about ─────────────────────────────────────────
//
// Every pool here holds only targets and their siblings — nothing that could be junk — so the lattice
// loses nothing to the one approximation it still makes (a junk mod's family staying in the next roll's
// pool). The solver's number and the replay's (real dice, real exclusion) must then agree to within
// sampling error, and before the fix they could not: the sibling was counted as harmless junk.

const fam = (id: string, type: 'prefix' | 'suffix', families: string[], weight: number): Mod => ({
  id, source: 'normal', type, family: families[0]!, ...(families.length > 1 ? { families } : {}),
  tags: [], text: id, tiers: [{ name: `${id}1`, ilvl: 1, weight, ranges: [] }],
});
const synthetic = (prefixes: Mod[], suffixes: Mod[]): { data: PatchData; base: ItemBase } => {
  const base: ItemBase = {
    id: 'B', name: 'B', category: 'C',
    pools: {
      normal: { prefixes: prefixes.map((m) => m.id), suffixes: suffixes.map((m) => m.id) },
      desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
    },
  };
  return { base, data: { patch: 't', mods: new Map([...prefixes, ...suffixes].map((m) => [m.id, m])), bases: new Map([['B', base]]) } };
};
const orbs: Prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5 }, omens: {} };
function replayed(r: MarkovResult): ReplayResult {
  if (!r.replay?.ok) throw new Error(`no replay: ${r.replay && !r.replay.ok ? r.replay.reason : 'absent'}`);
  return r.replay;
}

describe('family siblings — a different mod of the target’s family blocks it', () => {
  it('same side: it lands the target as BLOCKED, and the solver agrees with real dice', () => {
    // T and S are one family on the prefix side; the craft wants T and B.
    const { data, base } = synthetic([fam('T', 'prefix', ['F'], 1), fam('S', 'prefix', ['F'], 2)], [fam('B', 'suffix', ['G'], 1)]);
    const r = markovFromItem(data, orbs, whiteItem(base, 100), [{ modId: 'T' }, { modId: 'B' }], {
      restartCost: 0.5, tolerance: 1e-12, replay: { runs: 20_000, seed: 3 },
    });
    expect(r.nodes.some((n) => n.blocked.some((ids) => ids.includes('T')))).toBe(true);
    const rp = replayed(r);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
  });

  it('other side: it becomes an OBSTACLE — tracked, never wanted, and the solver agrees with real dice', () => {
    // T (prefix) and U (suffix) share family F: an item holding U can never roll T.
    const { data, base } = synthetic([fam('T', 'prefix', ['F'], 1)], [fam('U', 'suffix', ['F'], 1), fam('B', 'suffix', ['G'], 1)]);
    const r = markovFromItem(data, orbs, whiteItem(base, 100), [{ modId: 'T' }, { modId: 'B' }], {
      restartCost: 0.5, tolerance: 1e-12, replay: { runs: 20_000, seed: 4 },
    });
    const withU = r.nodes.filter((n) => n.obstacles?.some((ids) => ids.includes('U')));
    expect(withU.length).toBeGreaterThan(0);
    for (const n of withU) expect(n.present.flat()).not.toContain('U'); // an obstacle is not a target
    expect(r.nodes.filter((n) => n.isGoal).every((n) => n.obstacles === undefined)).toBe(true);
    // Nobody buys an item for its obstacle: no starting-item row may hold one (U is position 2).
    expect(r.holdings?.length).toBeGreaterThan(0);
    for (const h of r.holdings ?? []) {
      expect(decodeState(h.key).present & 0b100).toBe(0);
      expect(h.present.every((ids) => ids.length > 0 && !ids.includes('U'))).toBe(true);
    }
    const rp = replayed(r);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
  });

  it('an item already holding a sibling starts with the target BLOCKED, not with junk', () => {
    const { data, base } = synthetic([fam('T', 'prefix', ['F'], 1), fam('S', 'prefix', ['F'], 2)], [fam('B', 'suffix', ['G'], 1)]);
    const held: ItemState = { base, level: 100, rarity: 'rare', prefixes: [{ modId: 'S', tierName: 'S1' }], suffixes: [] };
    const r = markovFromItem(data, orbs, held, [{ modId: 'T' }, { modId: 'B' }], { tolerance: 1e-12 });
    const start = r.nodes.find((n) => n.isStart)!;
    expect(start.blocked).toEqual([['T']]);
    expect(start.junkPrefixes).toBe(0);
  });

  it('an item holding two mods that both block one target holds two mods, not one', () => {
    // "+Strength and Intelligence" is one mod of two families, so a Strength mod and an Intelligence mod sit side
    // by side and both keep it off. Read as one `blocked` bit they were one mod in one slot: the plan took one
    // removal where the item needs two, and could name an Exalted Orb for a side with no room.
    const { data, base } = synthetic([fam('B', 'prefix', ['X'], 1)], [
      fam('T', 'suffix', ['F', 'G'], 1), fam('S', 'suffix', ['F'], 2), fam('U', 'suffix', ['G'], 2),
    ]);
    const held: ItemState = {
      base, level: 100, rarity: 'rare', prefixes: [{ modId: 'B', tierName: 'B1' }],
      suffixes: [{ modId: 'S', tierName: 'S1' }, { modId: 'U', tierName: 'U1' }],
    };
    const r = markovFromItem(data, orbs, held, [{ modId: 'T' }, { modId: 'B' }], {
      tolerance: 1e-12, replay: { runs: 20_000, seed: 5 },
    });
    const start = r.nodes.find((n) => n.isStart)!;
    expect(start.obstacles).toEqual([['S'], ['U']]);
    expect(start.blocked).toEqual([]);
    const rp = replayed(r);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
    // Holding only one of them, the craft keeps the smaller lattice.
    const one = markovFromItem(data, orbs, { ...held, suffixes: held.suffixes.slice(0, 1) }, [{ modId: 'T' }, { modId: 'B' }], { tolerance: 1e-12 });
    expect(one.nodes.find((n) => n.isStart)!.blocked).toEqual([['T']]);
  });

  it('an unwanted mod an essence made blocks no rolled one, so the pool stays whole beside it', () => {
    // E is crafted, so its family is its own: beside it the game rolls T, J or K, a third each. Counted as junk it
    // took a rolled family out with it, J's or K's, and T read as one in two (2026-12-26).
    const { data: rolled, base } = synthetic([fam('T', 'prefix', ['F'], 1), fam('J', 'prefix', ['G'], 1), fam('K', 'prefix', ['H'], 1)], []);
    const made: Mod = { ...fam('E', 'prefix', ['X'], 1), source: 'perfect_essence' };
    const data: PatchData = { ...rolled, mods: new Map([...rolled.mods, ['E', made]]) };
    const held: ItemState = { base, level: 100, rarity: 'rare', prefixes: [{ modId: 'E', tierName: 'E1' }], suffixes: [] };
    const exaltOnly: Prices = { currency: { exalt: 3, annul: 40 }, omens: {} };
    const r = markovFromItem(data, exaltOnly, held, [{ modId: 'T' }], { tolerance: 1e-12, spare: { prefixes: 1, suffixes: 0 }, replay: { runs: 20_000, seed: 5 } });
    const start = r.nodes.find((n) => n.isStart)!;
    expect(start.obstacles).toEqual([['E']]);
    expect(start.junkPrefixes).toBe(0);
    const goals = new Set(r.nodes.filter((n) => n.isGoal).map((n) => n.key));
    expect(start.action).toMatchObject({ currency: 'exalt' });
    expect(r.edges.filter((e) => e.from === start.key && goals.has(e.to)).reduce((a, e) => a + e.prob, 0)).toBeCloseTo(1 / 3, 12);
    const rp = replayed(r);
    expect(Math.abs(rp.meanCost - r.expectedCost)).toBeLessThan(3 * rp.stdErr);
  });

  it('a hybrid blocking two targets is an obstacle; one blocking a single target is just blocked', () => {
    // H is one prefix in BOTH target families, so it blocks T and P together — no single `blocked` bit
    // says that. K spans T's family and one no target is in, so it blocks T alone: that other family is
    // untracked exactly as a junk mod's is.
    const { data, base } = synthetic([
      fam('T', 'prefix', ['F'], 1), fam('P', 'prefix', ['G'], 1),
      fam('H', 'prefix', ['F', 'G'], 1), fam('K', 'prefix', ['F', 'X'], 1),
    ], []);
    const list = [{ mod: data.mods.get('T')!, minIndex: 0 }, { mod: data.mods.get('P')!, minIndex: 0 }]
      .map((c) => ({ mods: [c], type: 'prefix' as const, fractured: false }));
    const sib = resolveSiblings(data, base.pools, list, false);
    expect(sib.list.map((t) => t.mods.map((m) => m.mod.id))).toEqual([['T'], ['P'], ['H']]);
    expect(sib.obstacles).toEqual({ prefix: 0b100, suffix: 0 });
    expect([...sib.blocks]).toEqual([['K', 0]]);
  });

  it('with no Desecration in play, a carved sibling is not looked at — nothing could place it', () => {
    const t = fam('T', 'prefix', ['F'], 1);
    const carved: Mod = { ...fam('C', 'suffix', ['F'], 1), source: 'desecrated' };
    const base: ItemBase = {
      id: 'B', name: 'B', category: 'C',
      pools: { normal: { prefixes: ['T'], suffixes: [] }, desecrated: { prefixes: [], suffixes: ['C'] }, essence: { prefixes: [], suffixes: [] } },
    };
    const data: PatchData = { patch: 't', mods: new Map([['T', t], ['C', carved]]), bases: new Map([['B', base]]) };
    const list = [{ mods: [{ mod: t, minIndex: 0 }], type: 'prefix' as const, fractured: false }];
    expect(resolveSiblings(data, base.pools, list, false).list).toHaveLength(1);
    expect(resolveSiblings(data, base.pools, list, true).list).toHaveLength(2);
  });

  it('an obstacle on the finished item counts against the free slots, like any other unwanted mod', () => {
    const obstacles = { prefix: 0, suffix: 0b10 };
    const state = { present: 0b11, blocked: 0, jp: 0, js: 0, flagged: 0, rarity: 'rare' as const };
    expect(isAccepting(state, [0b01], { prefixes: 0, suffixes: 0 }, obstacles)).toBe(false);
    expect(isAccepting(state, [0b01], { prefixes: 0, suffixes: 1 }, obstacles)).toBe(true);
  });
});
