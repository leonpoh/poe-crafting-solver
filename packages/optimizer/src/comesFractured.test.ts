import { describe, it, expect } from 'vitest';
import { evaluatePlanFrom, planStates, whiteItem, type PlanStep } from '../../engine/src/index.ts';
import { moveOutcomes } from '../../engine/src/emulate.ts';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import type { ItemState, PlacedMod } from '../../engine/src/types.ts';
import { auditCraft } from './audit/auditCraft.ts';
import { loadFrozenPrices, withoutPrices } from './frozenPrices.ts';
import { markovFromItem, type MarkovResult } from './markovFromItem.ts';
import { ALLOWED_SUFFIX_MOD } from './markovState.ts';

// Since 1.0 two crafted mods arrive FRACTURED, so nothing takes them off again (1.0.0 patch notes): "Essence of the
// Breach now applies +20% to Maximum Quality as a Fractured Modifier", and a jewel's "+1 Prefix Modifiers Allowed and
// +1 Suffix Modifier Allowed", from Potent Liquid Contempt and its Ancient one, "are now considered Fractured Modifiers".
// Plans still annulled and chaosed them off: a Contempt that landed on the wrong side was read as a miss to try again.

const data = loadShippedPatch('data/patches/0.5.0');
const frozen = loadFrozenPrices();
const noEmotions = withoutPrices(frozen, 'cranium', ...Object.keys(frozen.currency).filter((k) => k.startsWith('emotion:')));
const contemptPrices = { ...noEmotions, currency: { ...noEmotions.currency, 'emotion:Potent Liquid Contempt': 1_800 } };
const ruby = data.bases.get('Jewels_ruby')!;
const three = [{ modId: 'Jewels/JewelIncreasedDuration' }, { modId: 'Jewels/JewelKnockback' }, { modId: 'Jewels/JewelLifeRegeneration' }];
const BREACH = 'Rings/PerfectEssence_LocalMaximumQuality';
const breachPrices = { ...frozen, currency: { ...frozen.currency, [`essence:perfect:${BREACH}`]: 5 } };
const at = (modId: string, flags: Partial<PlacedMod> = {}): PlacedMod => ({ modId, tierName: data.mods.get(modId)!.tiers[0]!.name, ...flags });
const top = (modId: string): PlacedMod => ({ modId, tierName: data.mods.get(modId)!.tiers.at(-1)!.name });

/** The moves of a plan that take a mod `holds` finds off the item: from a state holding it to one that doesn't. */
function takenOff(r: MarkovResult, holds: (n: MarkovResult['nodes'][number]) => unknown): string[] {
  const nodes = new Map(r.nodes.map((n) => [n.key, n]));
  return r.edges.filter((e) => {
    const from = nodes.get(e.from)!;
    const to = nodes.get(e.to)!;
    return from.action?.currency !== 'restart' && holds(from) && !holds(to) && !to.isGoal && !to.isRestart;
  }).map((e) => `${nodes.get(e.from)!.action!.currency}: ${e.from} -> ${e.to}`);
}

describe('a jewel’s "+1 allowed" mod (Potent Liquid Contempt)', () => {
  it('never comes off again in a plan, and the plan costs what playing it does', () => {
    const r = markovFromItem(data, contemptPrices, whiteItem(ruby, 82), three,
      { restartCost: 0, spare: { prefixes: 1, suffixes: 0 }, maxMillis: 240_000, replay: { runs: 4_000, seed: 3 } });
    expect(r.feasible && r.bound === 'exact').toBe(true);
    expect(r.nodes.some((n) => n.allowedMod === 'prefix')).toBe(true);
    expect(takenOff(r, (n) => n.allowedMod)).toEqual([]);
    // The suffix one takes a suffix slot for good, so three wanted suffixes can't fit: only starting over is left.
    const wrongSide = r.nodes.filter((n) => n.allowedMod === 'suffix');
    expect(wrongSide.length).toBeGreaterThan(0);
    for (const n of wrongSide) expect(n.action?.currency).toBe('restart');
    if (!r.replay?.ok) throw new Error(`no replay: ${r.replay ? r.replay.reason : 'absent'}`);
    expect(Math.abs(r.replay.meanCost - r.expectedCost)).toBeLessThan(4 * r.replay.stdErr + 1e-9);
  }, 300_000);

  it('is read the same on a held jewel whether or not the copy marks it fractured', () => {
    const jewel = (flags: Partial<PlacedMod>): ItemState => ({
      base: ruby, level: 82, rarity: 'rare', prefixes: [at(ALLOWED_SUFFIX_MOD, { crafted: true, ...flags })],
      suffixes: [at(three[0]!.modId), at(three[1]!.modId)],
    });
    const opts = { spare: { prefixes: 2, suffixes: 0 }, maxMillis: 120_000 };
    const marked = markovFromItem(data, contemptPrices, jewel({ fractured: true }), three, opts);
    const plain = markovFromItem(data, contemptPrices, jewel({}), three, opts);
    expect(marked.feasible && marked.bound === 'exact').toBe(true);
    expect(marked.expectedCost).toBe(plain.expectedCost);
    expect(takenOff(plain, (n) => n.allowedMod)).toEqual([]);
  }, 300_000);

  it('keeps its slot for good: a held jewel with the prefix one has room for one wanted prefix, not two', () => {
    const [a, b] = ruby.pools.normal.prefixes;
    const held: ItemState = { base: ruby, level: 82, rarity: 'rare', prefixes: [at(ALLOWED_SUFFIX_MOD, { crafted: true })], suffixes: [] };
    const r = markovFromItem(data, noEmotions, held, [{ modId: a! }, { modId: b! }], { spare: { prefixes: 0, suffixes: 2 }, maxMillis: 120_000 });
    expect(r.feasible).toBe(false);
  }, 300_000);
});

describe('"+20% to Maximum Quality" (Essence of the Breach)', () => {
  const ring = data.bases.get('Rings')!;
  const life = 'Rings/IncreasedLife';
  const fire = 'Rings/FireResistance';
  const wanted = (id: string, n: number) => ({ modId: id, minTierIndex: data.mods.get(id)!.tiers.length - n });

  it('never comes off a ring holding it: the plan is the one of the same mod marked fractured, played at its cost', () => {
    const junk = ring.pools.normal.prefixes.find((id) => /Mana$/.test(id))!;
    const held = (flags: Partial<PlacedMod>): ItemState => ({
      base: ring, level: 82, rarity: 'rare', prefixes: [at(BREACH, flags), at(junk)], suffixes: [top(fire)],
    });
    const opts = { spare: { prefixes: 1, suffixes: 2 }, maxMillis: 240_000 };
    const targets = [{ modId: BREACH }, wanted(life, 4), wanted(fire, 4)];
    const r = markovFromItem(data, breachPrices, held({}), targets, opts);
    expect(r.feasible && r.bound === 'exact').toBe(true);
    // Marked in the copy or not, it is the same mod.
    expect(r.expectedCost).toBe(markovFromItem(data, breachPrices, held({ fractured: true }), targets, opts).expectedCost);
    // It is on the item from the start, so nothing ever has to put it back.
    expect(r.nodes.some((n) => n.action?.currency === 'perfect-essence')).toBe(false);
    const a = auditCraft(data, breachPrices, held({}), targets, { solve: opts, runs: 4_000, seed: 5 });
    expect(a.refused).toBeUndefined();
    expect(Math.abs(a.z)).toBeLessThan(4);
  }, 300_000);

  it('is not planned beside a Fracturing Orb, which refuses an item holding a fractured mod', () => {
    const white = whiteItem(ring, 82);
    const targets = [{ modId: BREACH }, wanted(life, 1), wanted(fire, 1)];
    const cheapOrb = { ...breachPrices, currency: { ...breachPrices.currency, fracturing: 0.01 } };
    const opts = { restartCost: 0, spare: { prefixes: 1, suffixes: 2 }, maxMillis: 240_000 };
    const r = markovFromItem(data, cheapOrb, white, targets, { ...opts, fractureOrb: true });
    expect(r.feasible).toBe(true);
    expect(r.nodes.some((n) => n.action?.currency === 'fracture')).toBe(false);
  }, 300_000);

  it('is locked on the simulator’s item, and on a step route’s', () => {
    const held: ItemState = { base: ring, level: 82, rarity: 'rare', prefixes: [], suffixes: [top(fire)] };
    const [landed] = moveOutcomes(data, held, { kind: 'perfect-essence', modId: BREACH });
    expect(landed!.item.prefixes).toEqual([expect.objectContaining({ modId: BREACH, fractured: true })]);
    const steps: PlanStep[] = [
      { currency: 'perfect-essence', add: BREACH, remove: fire }, { currency: 'exalt', add: life }, { currency: 'annul', remove: life },
    ];
    expect(planStates(data, held, steps).at(-1)!.prefixes[0]).toMatchObject({ modId: BREACH, fractured: true });
    // Two mods on the item, one of them locked: the Annulment takes the other for certain.
    expect(evaluatePlanFrom(data, held, steps).steps[2]!.prob).toBe(1);
  });
});
