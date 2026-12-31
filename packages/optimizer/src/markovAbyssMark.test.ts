import { describe, it, expect } from 'vitest';
import type { ItemBase, ItemState, Mod, PatchData } from '../../engine/src/index.ts';
import { abyssMarkFloor } from '../../engine/src/probability.ts';
import { moveCheck, moveOutcomes } from '../../engine/src/emulate.ts';
import { markovFromItem } from './markovFromItem.ts';
import { reachableFloors } from './markovActions.ts';
import type { Prices } from './cost.ts';
import { decodeState, FLAG_NONE, type StateKey } from './markovState.ts';
import { GameEmulator } from './audit/gameEmulator.ts';
import { FROZEN_PATCH_DIR, loadPatch } from '../../engine/src/index.ts';
// Every real-data case here is an anchor captured on 0.5.5's data, which guards the solver's code: it reads that
// data (FROZEN_PATCH_DIR), not the shipped file, so a game patch does not move it.
import { loadFrozenPrices } from './frozenPrices.ts';

// Essence of the Abyss, then a bone. The essence removes a random modifier (one side only under a
// Crystallisation omen) and puts "Mark of the Abyssal Lord" on. A Desecration on a marked item always
// removes the Mark and puts the desecrated modifier on in its place, drawn as a bone draws on the item
// without the Mark: either side with room (the maintainer, tested in game 2026-11-24), with no Necromancy omen
// (the game refuses it: the maintainer, 2026-12-23). The modifier comes out at a higher level (the game's own keyword text); how much
// higher the game does not say; player tests put it at 40% of the item level (the wiki), so the solver reads that as
// a minimum modifier level (`abyssMarkFloor`), an estimate.
//
// Base: a 1 + 1 wand, so an item holding a prefix and a suffix is FULL and a bone cannot land at all
// until something comes off. No Annulment, Chaos or Exalt on the sheet, so the essence is the only way to
// open a slot, and every expected cost below is a sum of prices.
const mk = (id: string, type: 'prefix' | 'suffix', family: string, source: Mod['source'],
  tiers: Mod['tiers'] = [{ name: 't1', ilvl: 1, weight: 100, ranges: [] }], tags: string[] = []): Mod => ({
  id, source, type, family, tags, text: id, tiers,
});

const base: ItemBase = {
  id: 'W', name: 'W', category: 'Wands', limits: { prefixes: 1, suffixes: 1, crafted: 1 },
  pools: {
    normal: { prefixes: ['JP', 'NP1'], suffixes: ['NS1'] },
    desecrated: { prefixes: ['DP1'], suffixes: [] },
    essence: { prefixes: ['W/Mark'], suffixes: [] },
  },
};
const data: PatchData = {
  patch: 't',
  mods: new Map([
    // Junk at level 1, and a target whose wanted tier is level 40 — the Mark's floor (40 on this item level 100 wand) lets only that one of its tiers in.
    ['JP', mk('JP', 'prefix', 'Fj', 'normal')],
    ['NP1', mk('NP1', 'prefix', 'Fp1', 'normal', [
      { name: 'low', ilvl: 1, weight: 100, ranges: [] }, { name: 'high', ilvl: 40, weight: 100, ranges: [] },
    ])],
    ['NS1', mk('NS1', 'suffix', 'Fs1', 'normal')],
    ['DP1', mk('DP1', 'prefix', 'Fd', 'desecrated', [{ name: 't1', ilvl: 65, weight: 1, ranges: [] }], ['kurgal_mod'])],
    ['W/Mark', mk('W/Mark', 'prefix', 'EssenceAbyss', 'perfect_essence', [{ name: 'Perfect Essence of the Abyss', ilvl: 1, weight: 0, ranges: [] }])],
  ]),
  bases: new Map([['W', base]]),
};
const EXACT = { tolerance: 1e-12 } as const;
// [JP | NS1]: full. The wanted prefix needs JP gone first.
const start: ItemState = {
  base, level: 100, rarity: 'rare',
  prefixes: [{ modId: 'JP', tierName: 't1' }], suffixes: [{ modId: 'NS1', tierName: 't1' }],
};
const sheet = (extra: Record<string, number> = {}, omens: Record<string, number> = {}): Prices => ({
  currency: { desecrate: 1, 'essence:perfect:W/Mark': 2, ...extra },
  omens: { OmenofSinistralCrystallisation: 0.5, OmenoftheBlackblooded: 1, ...omens },
});

describe('Essence of the Abyss, then a bone (hand-computed)', () => {
  it('the floor is the documented estimate, and one the interchangeability check compares at', () => {
    // The wiki's own example: an item level 80 item reveals nothing under level 32. Never under 40%, so it rounds up.
    expect([1, 45, 65, 79, 80, 81, 82, 83, 100].map(abyssMarkFloor)).toEqual([1, 18, 26, 32, 32, 33, 33, 34, 40]);
    // Positions alike at every other floor but apart at this one would be merged, and a bone on the Mark would then
    // draw them wrong (a 2-mod amulet's step 2 read 0.03 ex dearer with a restart than without, 2026-11-24).
    for (const level of [45, 82]) expect(reachableFloors(level)).toContain(abyssMarkFloor(level));
  });

  it('is never used on an item holding a crafted modifier, even one the omen is sure to take', () => {
    // The game refuses any essence there (the maintainer, 2026-12-31). The same craft with JP rolled is the next test's.
    const made = new Map(data.mods).set('JP', { ...data.mods.get('JP')!, source: 'essence' });
    const r = markovFromItem({ ...data, mods: made }, sheet(), start, [{ modId: 'DP1' }], EXACT);
    expect(r.feasible).toBe(false);
  });

  it('marks the junk prefix and desecrates over it: E = essence 2 + omen 0.5 + bone 1', () => {
    // Sinistral Crystallisation: the essence takes JP (the only prefix), P = 1. One of a bone's three offers is a
    // desecrated modifier for certain (engine/src/bone.ts), and DP1 is the only one, so no boss omen is needed.
    const r = markovFromItem(data, sheet(), start, [{ modId: 'NS1' }, { modId: 'DP1' }], EXACT);
    expect(r.feasible).toBe(true);
    expect(r.expectedCost).toBeCloseTo(3.5, 9);
    const s0 = r.nodes.find((nd) => nd.isStart)!;
    expect(s0.action).toEqual({ currency: 'perfect-essence', target: 'W/Mark', side: 'prefix' });
    // The next state is the marked one, and from it the bone is played on the Mark.
    const marked = r.edges.find((e) => e.from === s0.key)!.to as StateKey;
    expect(decodeState(marked).mark).toBe(true);
    const m = r.nodes.find((nd) => nd.key === marked)!;
    expect(m.action).toEqual({ currency: 'desecrate', mark: true });
  });

  it('cannot reach the craft at all without the essence on the sheet', () => {
    const prices = sheet();
    const { ['essence:perfect:W/Mark']: _gone, ...rest } = prices.currency;
    const r = markovFromItem(data, { ...prices, currency: rest }, start, [{ modId: 'NS1' }, { modId: 'DP1' }], EXACT);
    expect(r.feasible).toBe(false);
  });

  it('draws the replacement at the floor: only the level-40 tier can land (E = 2 + 0.5 + 1)', () => {
    // A base with no carved pool, so a plain bone draws the normal prefix pool by weight: NP1-low 100, NP1-high 100.
    // At the Mark's floor of 40, NP1-low (level 1) is out, so every draw is NP1-high and E is exactly the three
    // prices. Without the floor, a draw of NP1-low would leave a bone-placed mod nothing on this sheet can take off. (JP is left out of the pool: its only tier is its best, which no floor cuts.)
    const plainBase: ItemBase = { ...base, pools: { ...base.pools, normal: { prefixes: ['NP1'], suffixes: ['NS1'] }, desecrated: { prefixes: [], suffixes: [] } } };
    const plainData: PatchData = { ...data, bases: new Map([['W', plainBase]]) };
    const r = markovFromItem(plainData, sheet(), { ...start, base: plainBase },
      [{ modId: 'NS1' }, { modId: 'NP1', minTierIndex: 1 }], EXACT);
    expect(r.feasible).toBe(true);
    expect(r.expectedCost).toBeCloseTo(3.5, 9);
  });

  it('follows the item level: at 60 a level-24 tier can land, at 61 it cannot', () => {
    // As above, with the tier NOT wanted at level 24: exactly 40% of 60, and just under 40% of 61 (24.4, so 25). At 60
    // it can land, on a mod nothing takes off, so the craft can't be finished; at 61 only the wanted tier can.
    const at24 = mk('NP1', 'prefix', 'Fp1', 'normal', [
      { name: 'low', ilvl: 24, weight: 100, ranges: [] }, { name: 'high', ilvl: 30, weight: 100, ranges: [] },
    ]);
    const plainBase: ItemBase = { ...base, pools: { ...base.pools, normal: { prefixes: ['NP1'], suffixes: ['NS1'] }, desecrated: { prefixes: [], suffixes: [] } } };
    const plainData: PatchData = { ...data, mods: new Map([...data.mods, ['NP1', at24]]), bases: new Map([['W', plainBase]]) };
    const at = (level: number) => markovFromItem(plainData, sheet(), { ...start, base: plainBase, level },
      [{ modId: 'NS1' }, { modId: 'NP1', minTierIndex: 1 }], { ...EXACT, replay: { runs: 200, seed: 3 } });
    const r = at(61);
    expect(r.expectedCost).toBeCloseTo(3.5, 9);
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(r.replay.meanCost).toBeCloseTo(3.5, 9);
    expect(at(60).feasible).toBe(false);
  });

  it('plays out on real items at exactly the solved cost', () => {
    // The replay puts the Mark on the real item and the bone takes it off again, so every run is the same
    // three moves: a mean of 3.5 with no spread.
    const r = markovFromItem(data, sheet(), start, [{ modId: 'NS1' }, { modId: 'DP1' }], { ...EXACT, replay: { runs: 200, seed: 3 } });
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(r.replay.meanCost).toBeCloseTo(3.5, 9);
  });

  it('keeps the bone on the Mark when an Omen of Abyssal Echoes is on the sheet', () => {
    // The omen is offered with every draw and published away where it never rerolls (every offer here is
    // DP1): the published bone must still say it goes on the Mark, or a sent plan and the replay lose it.
    const r = markovFromItem(data, sheet({}, { OmenofAbyssalEchoes: 5 }), start, [{ modId: 'NS1' }, { modId: 'DP1' }],
      { ...EXACT, replay: { runs: 200, seed: 3 } });
    expect(r.expectedCost).toBeCloseTo(3.5, 9);
    const marked = [...r.policy].find(([k]) => { const s = decodeState(k as StateKey); return s.mark && s.pend === undefined; })!;
    expect(marked[1]).toEqual({ currency: 'desecrate', mark: true });
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(r.replay.meanCost).toBeCloseTo(3.5, 9);
  });

  it('never names a side on the bone that replaces the Mark: the game refuses the omen', () => {
    // From a white wand to a prefix only a bone places, with the essence and both Necromancy omens nearly free: off a
    // Mark the plan names the prefix side, and on one it would too if the solver offered it (it did until
    // 2026-12-23, when the maintainer reported a Mark on a suffix refusing Omen of Sinistral Necromancy).
    const real = loadPatch(FROZEN_PATCH_DIR);
    const shipped = loadFrozenPrices();
    const prices: Prices = {
      ...shipped,
      currency: { ...shipped.currency, 'essence:perfect:Wands/PerfectEssence_EssenceAbyss': 2 },
      omens: { ...shipped.omens, OmenofSinistralNecromancy: 0.001, OmenofDextralNecromancy: 0.001 },
    };
    const white: ItemState = { base: real.bases.get('Wands')!, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
    const r = markovFromItem(real, prices, white, [{ modId: 'Wands/IncreasedCastSpeed' }, { modId: 'Wands/Desecrated_WeaponDamageTypePrefix' }],
      { restartCost: 0, solver: 'policy' });
    const bones = [...r.policy.entries()].flatMap(([k, a]) => (a.currency === 'desecrate' && a.pend === undefined ? [{ marked: decodeState(k as StateKey).mark === true, side: a.side }] : []));
    // (`pend`: the second half of a bone on a full item, which holds no Mark: markovFullBone.test.ts.)
    expect(bones.some((b) => b.marked)).toBe(true);
    expect(bones.filter((b) => b.marked && b.side !== undefined)).toEqual([]);
    // Off the Mark the omen is still played.
    expect(bones.some((b) => !b.marked && b.side !== undefined)).toBe(true);
  }, 300_000);

  it('is never played on an item holding a desecrated modifier, even one it is sure to take off', () => {
    // [DP1 (a bone placed it) | NS1], and NP1 wanted where DP1 sits. A Sinistral omen would make the essence take DP1, but
    // the game refuses the essence on such an item (the maintainer, 2026-12-31): an Annulment has to take DP1 off first.
    const held: ItemState = { ...start, prefixes: [{ modId: 'DP1', tierName: 't1', desecrated: true }] };
    const plainBase: ItemBase = { ...base, pools: { ...base.pools, normal: { prefixes: ['NP1'], suffixes: ['NS1'] }, desecrated: { prefixes: [], suffixes: [] } } };
    const plain: PatchData = { ...data, bases: new Map([['W', plainBase]]) };
    const solve = (prices: Prices) => markovFromItem(plain, prices, { ...held, base: plainBase }, [{ modId: 'NS1' }, { modId: 'NP1' }],
      { ...EXACT, replay: { runs: 200, seed: 3, emulator: new GameEmulator(plain).emulate } });
    expect(solve(sheet()).feasible).toBe(false);
    // With an Annulment and its omen for sale the plan takes DP1 off with those, then puts a bone on the empty side.
    const r = solve(sheet({ annul: 1 }, { OmenofSinistralAnnulment: 1 }));
    expect(r.feasible).toBe(true);
    for (const nd of r.nodes) if (decodeState(nd.key as StateKey).flagged !== FLAG_NONE) expect(nd.action?.currency).not.toBe('perfect-essence');
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(r.replay.meanCost).toBeCloseTo(r.expectedCost, 9);
  });

  it('nor when the Mark itself is asked for', () => {
    // [DP1 (desecrated) | NS1], the Mark wanted: only the same essence gives it.
    const held: ItemState = { ...start, prefixes: [{ modId: 'DP1', tierName: 't1', desecrated: true }] };
    const solve = (prices: Prices) => markovFromItem(data, prices, held, [{ modId: 'NS1' }, { modId: 'W/Mark' }], EXACT);
    expect(solve(sheet()).feasible).toBe(false);
    // With DP1 taken off first, the essence takes NS1 and an Exalt puts it back.
    const r = solve(sheet({ annul: 1, exalt: 1 }, { OmenofSinistralAnnulment: 1 }));
    expect(r.feasible).toBe(true);
    expect(r.nodes.some((nd) => nd.action?.currency === 'perfect-essence')).toBe(true);
    for (const [k, a] of r.policy) if (decodeState(k as StateKey).flagged !== FLAG_NONE) expect(a.currency).not.toBe('perfect-essence');
  });

  it('is refused by the game emulator and the simulator on such an item', () => {
    const held: ItemState = { ...start, prefixes: [{ modId: 'DP1', tierName: 't1', desecrated: true }] };
    const action = { currency: 'perfect-essence', target: 'W/Mark', side: 'prefix' } as const;
    const emu = new GameEmulator(data);
    const env = { rng: () => 0.5, worth: () => 0, start, abyssMark: 'W/Mark' };
    expect(emu.play(action, held, env)).toHaveProperty('illegal');
    expect(emu.play(action, start, env)).toHaveProperty('item');
    const move = { kind: 'perfect-essence', modId: 'W/Mark', omen: 'sinistral' } as const;
    expect(moveCheck(data, held, move)).toEqual({ ok: false, reason: "An Essence of the Abyss can't be used on an item with a desecrated modifier." });
    expect(moveOutcomes(data, held, move)).toEqual([]);
    expect(moveCheck(data, start, move).ok).toBe(true);
  });
});

// A player can stop between the essence and the bone, or paste an item someone else left so.
describe('an item that already bears the Mark (hand-computed)', () => {
  const marked: ItemState = { ...start, prefixes: [{ modId: 'W/Mark', tierName: 'Perfect Essence of the Abyss' }] };
  const solve = (held: ItemState, prices: Prices, targets = [{ modId: 'NS1' }, { modId: 'DP1' }]) =>
    markovFromItem(data, prices, held, targets, { ...EXACT, replay: { runs: 200, seed: 3, emulator: new GameEmulator(data).emulate } });

  it('the bone replaces the Mark, though the item is full: E = bone 1', () => {
    // Until 2026-12-27 the Mark was one more unwanted mod: a bone on the full item took one of the two off at random.
    const r = solve(marked, sheet());
    expect(r.expectedCost).toBeCloseTo(1, 9);
    expect(r.nodes.find((nd) => nd.isStart)!.action).toEqual({ currency: 'desecrate', mark: true });
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(r.replay.meanCost).toBeCloseTo(1, 9);
  });

  it('names no side on it, however cheap the Necromancy omens are', () => {
    // [Mark | NS1] and an extra open suffix: off a Mark a sided bone keeps to the prefix, on one the game refuses the omen.
    const wide: ItemBase = { ...base, limits: { prefixes: 2, suffixes: 2, crafted: 1 } };
    const r = markovFromItem({ ...data, bases: new Map([['W', wide]]) }, sheet({ annul: 1 }, { OmenofSinistralNecromancy: 0.001 }), { ...marked, base: wide },
      [{ modId: 'NS1' }, { modId: 'DP1' }], EXACT);
    const bones = [...r.policy].filter(([k, a]) => a.currency === 'desecrate' && a.pend === undefined && (decodeState(k as StateKey).present & 4) !== 0);
    expect(bones.length).toBeGreaterThan(0);
    for (const [, a] of bones) expect(a).toMatchObject({ mark: true });
    expect(bones.some(([, a]) => a.currency === 'desecrate' && a.side !== undefined)).toBe(false);
  });

  it('leaves every other move on the table: with no bone wanted an Annulment still takes the Mark off', () => {
    // [Mark | NS1], only NS1 wanted. A bone would leave a mod nothing here takes off; an omened Annulment costs 1 + 1.
    // The bone is dear: at 1, a plain Annulment that leaves the Mark alone and a bone that then lands NS1 is cheaper.
    const r = solve(marked, sheet({ annul: 1, desecrate: 5 }, { OmenofSinistralAnnulment: 1 }), [{ modId: 'NS1' }]);
    expect(r.expectedCost).toBeCloseTo(2, 9);
  });
});

// The picker lists the Mark like any Perfect Essence's modifier, so a player can ask to keep it (2026-12-29).
describe('an item whose Mark the player asked to keep (hand-computed)', () => {
  const wide: ItemBase = { ...base, limits: { prefixes: 2, suffixes: 2, crafted: 1 }, pools: { ...base.pools, normal: { prefixes: ['NP1'], suffixes: ['NS1'] }, desecrated: { prefixes: [], suffixes: [] } } };
  const wideData: PatchData = { ...data, bases: new Map([['W', wide]]) };
  const mark = { modId: 'W/Mark', tierName: 'Perfect Essence of the Abyss' };
  // [Mark, NP1 | ]: the suffix is still to come.
  const at: ItemState = { base: wide, level: 100, rarity: 'rare', prefixes: [mark, { modId: 'NP1', tierName: 'high' }], suffixes: [] };

  it('never lands a bone beside it: the suffix takes the Exalt, E = 10', () => {
    // Full on prefixes, so the Exalt can only add NS1. A bone would take the Mark off, and putting it back takes one of
    // the other two off. Until 2026-12-29 the plan read the bone as landing NS1 beside the Mark, for 1.
    const r = markovFromItem(wideData, sheet({ exalt: 10 }, { OmenofDextralNecromancy: 0.001 }), at,
      [{ modId: 'W/Mark' }, { modId: 'NP1' }, { modId: 'NS1' }], { ...EXACT, replay: { runs: 200, seed: 3, emulator: new GameEmulator(wideData).emulate } });
    expect(r.expectedCost).toBeCloseTo(10, 9);
    expect(r.nodes.find((nd) => nd.isStart)!.action).toMatchObject({ currency: 'exalt' });
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(r.replay.meanCost).toBeCloseTo(10, 9);
  });

  it('no bone is played while it is on, however cheap: the Mark could not go back beside what the bone lands', () => {
    const r = markovFromItem(wideData, sheet({ exalt: 10, annul: 1 }, { OmenofDextralNecromancy: 0.001, OmenofLight: 1 }), at,
      [{ modId: 'NS1' }, { modId: 'W/Mark' }], { ...EXACT, spare: { prefixes: 1, suffixes: 1 } });
    expect(r.feasible).toBe(true);
    // Position 1 is the Mark. Until 2026-12-31 the plan let a bone replace it, then put it back over the bone's mod.
    const bones = [...r.policy].flatMap(([k, a]) => (a.currency === 'desecrate' && (decodeState(k as StateKey).present & 2) !== 0 ? [a] : []));
    expect(bones).toEqual([]);
  });
});

describe('Essence of the Abyss on a real Wand (frozen sheet)', () => {
  // Cast Speed, and a fire-damage prefix from either pool: the bone-placed member wants a bone on a clean
  // slot. Marking one is cheaper than waiting for a slot to open where the essence is cheap: 59.40 → 43.77 with it
  // at 10. (At the sheet's 27.3 it saved a little, 59.40 → 56.46, only while the solver named the bone's side on a
  // Mark, which the game refuses: 2026-12-23. It is not worth playing there now.)
  const real = loadPatch(FROZEN_PATCH_DIR);
  const white: ItemState = { base: real.bases.get('Wands')!, level: 82, rarity: 'normal', prefixes: [], suffixes: [] };
  const targets = [{ modId: 'Wands/IncreasedCastSpeed', slot: 0 }, { modId: 'Wands/FireDamageWeaponPrefix', slot: 1 },
    { modId: 'Wands/Desecrated_WeaponDamageTypePrefix', slot: 1 }];
  const ABYSS = 'essence:perfect:Wands/PerfectEssence_EssenceAbyss';

  it('marks a slot for the bone, and the plan costs what playing it costs', () => {
    const sheet = loadFrozenPrices();
    const r = markovFromItem(real, { ...sheet, currency: { ...sheet.currency, [ABYSS]: 10 } }, white, targets, { restartCost: 0, solver: 'policy', replay: { runs: 20_000, seed: 2 } });
    const without = markovFromItem(real, loadFrozenPrices(), white, targets,
      { restartCost: 0, solver: 'policy', policy: { excluded: new Set([ABYSS]) } });
    expect(r.bound).toBe('exact');
    // 59.3967 until 2026-12-30, when a modifier's best tier began to land under a stronger orb's floor.
    expect(without.expectedCost).toBeCloseTo(60.71250490278234, 9);
    expect(r.expectedCost).toBeLessThan(without.expectedCost * 0.97);
    expect([...r.policy.values()].some((a) => a.currency === 'desecrate' && a.mark === true)).toBe(true);
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(Math.abs(r.replay.meanCost - r.expectedCost) / r.replay.stdErr).toBeLessThan(3);
  }, 300_000);
});
