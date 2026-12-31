// Every new white base needs its own rune (the maintainer's call, 2026-12-30): a plan that throws bases away pays for one
// each time, in the solve itself, so the cheapest plan is the one that wastes fewer.
import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { checkAnswer } from './checkAnswer.ts';
import { perBasePrice, runesPrice, startOverCost } from './newBase.ts';
import { runesUsed } from './runesUsed.ts';
import { runSolve, type SolveRequest } from './solve.ts';

const RUNE = 'kolrs-hunt';
const sheet = { [`rune:${RUNE}`]: 1000, 'rune:serles-triumph': 4000 };
const white: Extract<SolveRequest, { kind: 'lab' }> = { kind: 'lab', from: { baseId: 'Gloves_dex', level: 82 }, targets: [{ modId: 'Gloves_dex/Rune_marksman_IncreaseSocketedGemLevel_projectile_skill_gem_level', tierDisplay: 2 }],
  runes: [RUNE], baseCost: 10, playOut: true, effort: { maxMillis: 60_000, maxNodes: 200, fractureOrb: false }, spare: { prefixes: 3, suffixes: 2 } };

describe('what a new white base costs', () => {
  it('is the base and one of each rune the step has in', () => {
    expect(startOverCost(white, sheet)).toBe(1010);
    expect(startOverCost({ ...white, runes: [] }, sheet)).toBe(10);
    expect(runesPrice([RUNE, RUNE, 'katlas-gloom'], sheet)).toBe(1000);
  });
  it('leaves an item that can be had again at its own whole price', () => {
    const item = { baseId: 'Gloves_dex', level: 82, rarity: 'rare' as const, prefixes: [], suffixes: [] };
    expect(startOverCost({ ...white, from: { item }, rebuyable: true, baseCost: 5010 }, sheet)).toBe(5010);
  });
  it("adds the new item's quality, for one that can be had again too", () => {
    const perBase = { key: 'catalyst:flesh', n: 12 };
    const item = { baseId: 'Rings', level: 82, rarity: 'rare' as const, prefixes: [], suffixes: [] };
    expect(startOverCost({ ...white, perBase }, { ...sheet, 'catalyst:flesh': 30 })).toBe(1370);
    expect(startOverCost({ ...white, from: { item }, rebuyable: true, baseCost: 5010, perBase }, { ...sheet, 'catalyst:flesh': 30 })).toBe(5370);
    expect(perBasePrice({ perBase }, {})).toBe(0);
  });
  it('makes a craft on a cheap base never dearer than on a dear one, its quality counted', () => {
    const data = loadShippedPatch('data/patches/0.5.0');
    const prices = loadPrices('data/patches/0.5.0');
    const eng = { data, prices: { ...prices, currency: { ...prices.currency, 'catalyst:flesh': 30 } } };
    const perBase = { key: 'catalyst:flesh', n: 12 };
    const ring = (baseCost: number, counted: boolean): SolveRequest => ({ kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 2 }],
      runes: [], baseCost, playOut: true, effort: { maxMillis: 60_000, maxNodes: 200, fractureOrb: false }, spare: { prefixes: 2, suffixes: 3 }, ...(counted ? { perBase } : {}) });
    /** The craft with the first base and every base's quality in it. */
    const total = (baseCost: number, counted: boolean): number => {
      const m = runSolve(eng, ring(baseCost, counted)).markov;
      return m.expectedCost + baseCost + 360 * (counted ? 1 : 1 + (m.replay!.movesPerCraft['restart'] ?? 0));
    };
    expect(total(0.1, true)).toBeLessThanOrEqual(total(360, true));
    // Left out of the search, the same base is thrown away for nothing and its catalysts bought again each time.
    expect(total(0.1, false)).toBeGreaterThan(total(0.1, true) * 1.05);
  }, 120_000);
  it('is what a start over costs in the solve, and the check agrees', () => {
    const data = loadShippedPatch('data/patches/0.5.0');
    const prices = loadPrices('data/patches/0.5.0');
    const at = (cost: number) => ({ data, prices: { ...prices, currency: { ...prices.currency, [`rune:${RUNE}`]: cost } } });
    const free = runSolve(at(0), white);
    const dear = runSolve(at(1000), white);
    expect(free.markov.restartCost).toBe(10);
    expect(dear.markov.restartCost).toBe(1010);
    expect(free.markov.replay!.movesPerCraft['restart']!).toBeGreaterThan(1);
    expect(dear.markov.expectedCost).toBeGreaterThan(free.markov.expectedCost);
    // It never costs more than the free rune's plan with a rune for each base it throws away.
    expect(dear.markov.expectedCost).toBeLessThan(free.markov.expectedCost + 1000 * free.markov.replay!.movesPerCraft['restart']! * 1.1);
    expect(checkAnswer(at(1000), white, dear)).toMatchObject({ ok: true });
    expect(checkAnswer(at(1000), white, free)).toMatchObject({ ok: false });
  }, 120_000);
});

describe('how many runes a plan uses', () => {
  const step = (restart: number, runes: string[] = [RUNE]) => ({ runes, markov: { replay: { movesPerCraft: { restart } } } });
  it('counts one for every item, the ones a later step starts over for too', () => {
    expect(runesUsed(RUNE, [step(3)], false)).toBe(4);
    expect(runesUsed(RUNE, [step(3), step(1)], false)).toBe(8);
  });
  it('counts one socketed last only for the items that get that far', () => {
    expect(runesUsed('serles-triumph', [step(9), step(2), step(1, [RUNE, 'serles-triumph'])], false)).toBe(2);
  });
  it('leaves out the one a held item has, and a rune no step has in', () => {
    expect(runesUsed(RUNE, [step(0)], true)).toBe(0);
    expect(runesUsed('serles-triumph', [step(3)], false)).toBe(0);
  });
  it('takes the count of step 0, which is not played out', () => {
    expect(runesUsed(RUNE, [step(0), step(0)], false, 4.5)).toBe(4.5);
  });
});
