import { describe, expect, it } from 'vitest';
import { FROZEN_PATCH_DIR, loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest, type SolveResult } from '../lib/solve.ts';
import { assemble, cheaperStage, redoCost, restartable, splitStepTwos, weighsRestarts } from './restartStep.ts';
import { ordersToTry } from './orders.ts';

/** A solved step as the page holds it, with a route table of `states` states. */
const solved = (expectedCost: number, states: number, bound: 'exact' | 'lower' | 'upper' = 'exact'): SolveResult =>
  ({ kind: 'item', markov: { feasible: true, applicable: true, bound, expectedCost, routes: { keys: new Array<string>(states).fill('k') } } }) as unknown as SolveResult;

describe('letting a split craft\'s step 2 start over', () => {
  it('runs on every white-base split, however big its step 2 and however it came out', () => {
    // The 4-mod boots' step 2 (108,610 states) was once past a 50,000-state cap and skipped: no cap now.
    expect(weighsRestarts(true, [solved(1, 10), solved(1, 108_610)])).toBe(true);
    expect(weighsRestarts(true, [solved(1, 5_000_000)])).toBe(true);
    expect(weighsRestarts(true, [solved(1, 10, 'upper')])).toBe(true);
    // Not from a held item (its plan already weighs a new base), nor before a split's step 2 is back.
    expect(weighsRestarts(false, [solved(1, 10)])).toBe(false);
    expect(weighsRestarts(true, [solved(1, 10), undefined])).toBe(false);
    expect(weighsRestarts(true, [])).toBe(false);
  });

  it('still runs when a split was stopped because it could no longer be the cheapest plan', () => {
    // A white 7-mod Quarterstaff with Serle's Triumph (2026-12-05): suffixes first's step 1 alone cost more than the
    // rune socketed last's whole plan, so its step 2 was stopped (planSkip.ts) and came back with no answer. That
    // step is settled, not still to come: the round must run for the plans still in the running.
    const jobs = [
      { order: 'prefixes', i: 0, spec: {} }, { order: 'prefixes', i: 1, spec: {} },
      { order: 'suffixes', i: 0, spec: {} }, { order: 'suffixes', i: 1, spec: {} },
      { order: 'runeLastSuffixes', i: 0, spec: {} }, { order: 'runeLastSuffixes', i: 1, spec: {} }, { order: 'runeLastSuffixes', i: 2, spec: {} },
    ];
    const shapes = ['prefixes', 'suffixes', 'runeLastSuffixes'];
    const r = solved(1, 10);
    const results = [r, r, solved(20_000, 10), undefined, r, r, r];
    expect(weighsRestarts(true, splitStepTwos(shapes, jobs, results, new Set([3])))).toBe(true);
    // Both splits stopped: the rune socketed last still weighs starting over.
    const both = [r, undefined, r, undefined, r, r, r];
    expect(weighsRestarts(true, splitStepTwos(shapes, jobs, both, new Set([1, 3])))).toBe(true);
    // A split's step 2 that is merely not back yet still holds the round.
    expect(weighsRestarts(true, splitStepTwos(shapes, jobs, results, new Set()))).toBe(false);
    // No split among the shapes: nothing to weigh, as before.
    expect(weighsRestarts(true, splitStepTwos(['runeLastSuffixes'], jobs, results, new Set()))).toBe(false);
  });

  it('turns step 2 into a step that can start over, at the price of redoing what came before it', () => {
    const item = { baseId: 'Wands', level: 82, rarity: 'rare' as const, prefixes: [{ modId: 'Wands/WeaponSpellDamage', tierDisplay: 1 }], suffixes: [] };
    const held: SolveRequest = { kind: 'item', item, targets: [{ modId: 'Wands/WeaponSpellDamage', tierDisplay: 1 }], spare: { prefixes: 2, suffixes: 2 } };
    expect(restartable(held, 500)).toEqual({ kind: 'lab', from: { item }, targets: held.targets, spare: { prefixes: 2, suffixes: 2 }, rebuyable: true, baseCost: 500 });
    expect(restartable(held, Infinity)).toBeNull();
    expect(restartable({ kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [] }, 5)).toBeNull();
    // Step 1's own cost, and a new base to start it on (step 0 already counts its base).
    expect(redoCost([solved(100, 1)], 7)).toBe(107);
    expect(redoCost([solved(100, 1), solved(Infinity, 1)], 7)).toBe(Infinity);
  });

  it('keeps the cheaper of the two step 2s, and only an exact one', () => {
    const held = solved(100, 1);
    expect(cheaperStage(held, solved(80, 1))).toBe('alt');
    expect(cheaperStage(held, solved(120, 1))).toBe('primary');
    expect(cheaperStage(held, solved(80, 1, 'lower'))).toBe('primary');
    // A kept plan costed again at today's prices can be followed at that cost; any other ceiling is not taken.
    const again = solved(80, 1, 'upper');
    expect(cheaperStage(held, again)).toBe('primary');
    expect(cheaperStage(held, { ...again, markov: { ...again.markov, recosted: true } })).toBe('alt');
    expect(cheaperStage(held, undefined)).toBe('primary');
    // A negative cost is a solver fault, never a cheaper craft (a white Shrine Sceptre's step 2, 2026-12-03).
    expect(cheaperStage(held, solved(-4.7e18, 1))).toBe('primary');
  });

  it('puts a plan together from its steps, the cheaper step 2 kept and the other set aside', () => {
    const jobs = [
      { order: 'prefixes', i: 0, spec: 'one' }, { order: 'prefixes', i: 1, spec: 'two' },
      { order: 'suffixes', i: 0, spec: 'other' }, { order: 'prefixes', i: 1, spec: 'two again', alt: true as const },
    ];
    const r = [solved(10, 1), solved(100, 1), solved(50, 1), solved(60, 1)];
    expect(assemble('prefixes', jobs, r, [true, true, true, true])).toEqual({
      stages: [{ spec: 'one', result: r[0] }, { spec: 'two again', result: r[3] }], superseded: [{ spec: 'two', result: r[1] }] });
    // Until the step that can start over is final, the plan is the one already on screen.
    expect(assemble('prefixes', jobs, r, [true, true, true, false])!.stages[1]!.spec).toBe('two');
    // One that failed or was stopped (final, no answer) or is not exact is dropped without a word.
    expect(assemble('prefixes', jobs, [r[0], r[1], r[2], undefined], [true, true, true, true])!.stages[1]!.spec).toBe('two');
    expect(assemble('prefixes', jobs, [r[0], r[1], r[2], solved(60, 1, 'upper')], [true, true, true, true])!.stages[1]!.spec).toBe('two');
    // A step 2 still missing: no plan yet.
    expect(assemble('prefixes', jobs, [r[0], undefined, r[2], r[3]], [true, false, true, true])).toBeNull();
    expect(assemble('whole', jobs, r, [true, true, true, true])).toBeNull();
  });
});

// The Acrid Wand that started this (2026-11-20): T1 Spell Damage and T1 Cast Speed. Its step 2 could not start
// over, so a lost step-1 mod was rebuilt on the same item: 723 div for prefixes first on the frozen sheet, 610 once
// step 2 can start over. Every solve below is small on the frozen sheet (under 500 states).
// Costs pinned on 0.5.5's data, which guard the code: read on that data (FROZEN_PATCH_DIR), not the shipped file.
const eng = { data: loadShippedPatch(FROZEN_PATCH_DIR), prices: loadFrozenPrices() };
const div = eng.prices.currency.divine!;
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };
const BONES = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'];

/**
 * Each split as SimpleApp builds it from a white base: step 1 from white, step 2 from a Rare holding step 1's
 * mods, and — in the second round — that step 2 able to start over by redoing step 1 on a new base.
 */
function offered(base: string, pre: string[], suf: string[], tier: number, caps = { prefixes: 3, suffixes: 3 }, without: string[] = []) {
  const t = (id: string) => ({ modId: `${base}/${id}`, tierDisplay: tier });
  const P = pre.map(t), S = suf.map(t), all = [...P, ...S];
  const spare = { prefixes: caps.prefixes - P.length, suffixes: caps.suffixes - S.length };
  const orders = ordersToTry(pre, suf, undefined, 'auto');
  const splits = orders.filter((o) => o !== 'whole' && o !== 'fracture').map((first) => {
    const firstT = first === 'prefixes' ? P : S;
    const step1 = runSolve(eng, { kind: 'lab', from: { baseId: base, level: 82 }, targets: firstT, effort, excluded: BONES, baseCost: div,
      spare: first === 'prefixes' ? { prefixes: spare.prefixes, suffixes: caps.suffixes } : { prefixes: caps.prefixes, suffixes: spare.suffixes } });
    const item = { baseId: base, level: 82, rarity: 'rare' as const, prefixes: first === 'prefixes' ? P : [], suffixes: first === 'suffixes' ? S : [] };
    const step2: SolveRequest = { kind: 'item', item, targets: all, effort, spare, ...(without.length ? { excluded: without } : {}) };
    return { step1, step2, held: runSolve(eng, step2) };
  });
  const runs = weighsRestarts(true, splits.map((s) => s.held));
  return { orders, runs, splits: splits.map((s) => {
    const alt = runs ? restartable(s.step2, redoCost([s.step1], div)) : null;
    const again = alt ? runSolve(eng, alt) : undefined;
    const two = cheaperStage(s.held, again) === 'alt' ? again! : s.held;
    return { total: s.step1.markov.expectedCost + two.markov.expectedCost, held: s.held.markov.expectedCost, again: again?.markov };
  }) };
}

describe('the plan offered from a white base', () => {
  it.each([
    ['the Acrid Wand', 'Wands', ['WeaponSpellDamage'], ['IncreasedCastSpeed'], 1],
    ['a 2-mod amulet', 'Amulets', ['IncreasedLife'], ['FireResistance'], 3],
    ['3-mod boots', 'Boots_dex_int', ['MovementVelocity', 'IncreasedLife'], ['FireResistance'], 4],
  ])('keeps to the splits, each with a step 2 able to start over that is never dearer: %s', (_name, base, pre, suf, tier) => {
    const o = offered(base, pre, suf, tier);
    expect(o.orders).toEqual(['prefixes', 'suffixes']);
    expect(o.runs).toBe(true);
    for (const x of o.splits) {
      expect(x.again?.bound).toBe('exact');
      // `held` (no start over) is read by phase A's sweeps, which stop a hair low; where starting over
      // never pays the two are the same plan and the sweeps' shortfall shows (2-mod amulet: 2,524.161 by
      // sweeps against 2,524.191 solved exactly by both, 2026-11-24).
      expect(x.again!.expectedCost).toBeLessThanOrEqual(x.held * (1 + 1e-4));
    }
  }, 300_000);

  it('prices the Acrid Wand\'s step 2 able to start over below the one that cannot', () => {
    // Without Essence of the Abyss (2026-11-24): with it, marking a slot for a bone makes both step 2s cheaper
    // still (131,109.7 and 142,585.8) and starting over stops paying on this craft at all, which leaves
    // nothing here to compare.
    const o = offered('Wands', ['WeaponSpellDamage'], ['IncreasedCastSpeed'], 1, undefined, ['essence:perfect:Wands/PerfectEssence_EssenceAbyss']);
    const [pre, suf] = o.splits;
    // 206,848.6 and 180,566.2 until 2026-11-25, when a weighted Desecration's three offers began to be read
    // distinct (the suffixes-first step 2 0.6% dearer, its bone offers' class reading), and junk held began to be
    // weighed at the floor that rolled it (dearer for tier 1 targets, closer to their play-out; docs/validation.md).
    // 217,312.5 and 207,577.8 until 2026-11-27, when a weighted Desecration's offers began to be worked out
    // mod by mod (the suffixes-first step 2 0.8% cheaper).
    // 216,964.1 and 206,012.4 until 2026-12-03, when the frozen sheet began to price the Fracturing Orb, the Omen
    // of Whittling and the other moves it lacked: a start over that can fracture and whittle is far cheaper (held:
    // 182,294.7 and 208,639.0).
    // 73,276.0 and 68,209.4 until 2026-12-08, when the 1.0 rule came in that a Fracturing Orb never locks the
    // bone's mod nor counts it toward the four (0.16% and 0.22% dearer: both start overs fracture after a bone).
    // The first was 73,390.2 until 2026-12-26, when an Orb of Alchemy began to be played on a Magic item too (0.05%
    // cheaper; the second did not move).
    // 73,355.0 and 68,360.2 until later that day, when a bone began to be played on a full item (7% and 17% cheaper;
    // with that move left out both are as before).
    // 68,134.9 and 56,995.2 until 2026-12-28, when several junk mods began to be drawn one after another, and a held one to
    // take its whole family out of a bone's offer (0.3% dearer and 2.7% cheaper; docs/validation.md).
    // 68,370.6 and 55,445.4 until 2026-12-30, when the odds beside junk began to be averaged as odds, over the families the junk
    // really shuts out (2.1% and 1.1% cheaper; docs/validation.md has seventeen other plans played out).
    // 66,901.5 and 54,845.8 until later that day, when a Greater or Perfect orb began to leave every mod its best tier
    // (`floorFor`, the game's rule: 0.8% and 6.8% dearer; with that line switched off both are as before).
    // 67,434.1 and 58,557.8 until 2026-12-31, when a bone began to settle its side first and to offer one desecrated mod for
    // certain (bone.ts), and an Essence's mod to keep to its family.
    expect(pre!.again!.expectedCost).toBeCloseTo(68_549.9, 0);
    expect(suf!.again!.expectedCost).toBeCloseTo(58_524.3, 0);
    expect(pre!.again!.expectedCost).toBeLessThan(pre!.held);
    expect(suf!.again!.expectedCost).toBeLessThan(suf!.held);
  }, 300_000);
});
