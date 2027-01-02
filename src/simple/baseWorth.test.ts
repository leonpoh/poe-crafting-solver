import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import { basesBought, breakEven, worthKept, worthOf, type PricePoint, type Worth } from './baseWorth.ts';
import { cheapestStart, choicesOf, costOf, standIns } from './startChoice.ts';
import type { BaseResult } from './compareBases.ts';

/** The cheapest of two plans: one buys many bases and little else, the other few. */
const cost = (price: number): PricePoint => [{ cost: 20 + 5 * price, bases: 5 }, { cost: 60 + 2 * price, bases: 2 }].sort((a, b) => a.cost - b.cost)[0]!;
const at = (asked: number[]) => (price: number) => { asked.push(price); return Promise.resolve(cost(price)); };

describe('what a base is worth', () => {
  it('is the price at which the craft costs what the white one does, found in a few solves', async () => {
    for (const guess of [1, 5, 40, 100]) {
      const asked: number[] = [];
      expect(await breakEven(100, guess, at(asked))).toBeCloseTo(20, 6);
      expect(asked.length).toBeLessThanOrEqual(3);
    }
    // Where the plan that buys many is the cheaper one.
    expect(await breakEven(40, 2, at([]))).toBeCloseTo(4, 6);
  });
  it('never says more than it is worth, and nothing where the craft is dearer even for a free one', async () => {
    for (const guess of [0.5, 3, 15, 200]) {
      const w = (await breakEven(70, guess, at([])))!;
      expect(cost(w).cost).toBeLessThanOrEqual(70 + 1e-9);
    }
    expect(await breakEven(10, 5, at([]))).toBe(0);
    expect(await breakEven(10, 5, () => Promise.resolve(null))).toBeNull();
  });
  it('counts the bases of every part: a later part\'s start over makes the ones before it again, a lock takes one in four', () => {
    const step = (restart: number, success?: number) => ({ spec: success ? { zero: { success } } : {}, result: { markov: { replay: { movesPerCraft: { restart } } } } }) as never;
    expect(basesBought([step(2)])).toBe(3);
    expect(basesBought([step(2), step(1)])).toBe(6);
    expect(basesBought([step(0, 0.25), step(1)])).toBe(8);
  });
  it('sizes a Rare from the fractured one it becomes, and a Magic one from locking its mod in', async () => {
    const said: Worth[] = [];
    await worthOf({ white: 200, runes: 0, orbs: { fracturing: 10, annul: 1, augment: 1, regal: 1, exalt: 1 }, update: (w) => said.push(w), stopped: () => false,
      fractured: (p) => Promise.resolve({ cost: 50 + p, bases: 1 }), lockIn: (p) => Promise.resolve({ cost: 4 * (p + 12) + 3, bases: 4 }) });
    const w = said[said.length - 1]!;
    expect(w.fractured).toBeCloseTo(150, 6);
    // Four Rares and four orbs, then three Annulments, for what a fractured one and its three Annulments cost.
    expect(4 * (w.rare! + 10) + 3).toBeCloseTo(153, 6);
    expect(w.plain).toBeCloseTo((153 - 3) / 4 - 12, 6);
    expect(said[0]).not.toHaveProperty('plain');
    // Never fractured, it may be worth more, or less.
    expect(await worthKept(200, (p) => Promise.resolve({ cost: 100 + 4 * p, bases: 4 }))).toBeCloseTo(25, 6);
  });
  it('does not call a Rare worthless because it is not worth fracturing: kept as it is, it may be', async () => {
    const said: Worth[] = [];
    await worthOf({ white: 200, runes: 0, orbs: { fracturing: 900, annul: 1, augment: 1, regal: 1, exalt: 1 }, update: (w) => said.push(w), stopped: () => false,
      fractured: (p) => Promise.resolve({ cost: 50 + p, bases: 1 }) });
    expect(said[said.length - 1]!.fractured).toBeCloseTo(150, 6);
    for (const w of said) expect(w).not.toHaveProperty('rare');
    // Nor where one already fractured is not worth buying.
    said.length = 0;
    await worthOf({ white: 20, runes: 0, orbs: { fracturing: 900, annul: 1, augment: 1, regal: 1, exalt: 1 }, update: (w) => said.push(w), stopped: () => false,
      fractured: (p) => Promise.resolve({ cost: 50 + p, bases: 1 }) });
    expect(said[said.length - 1]).toEqual({ fractured: 0 });
  });
  it('asks once whether a Rare kept as it is beats fracturing it, and goes on only if it does', async () => {
    const asked: number[] = [];
    const kept = (rest: number) => (p: number) => { asked.push(p); return Promise.resolve({ cost: rest + 2 * p, bases: 2 }); };
    expect(await worthKept(200, kept(180), 34)).toBe(34);
    expect(asked).toEqual([34]);
    expect(await worthKept(200, kept(100), 34)).toBeCloseTo(50, 6);
  });
});

describe('the starts\' costs', () => {
  const r = (kind: 'plain' | 'fractured', shape: BaseResult<string>['shape'], way: BaseResult<string>['way'], cost: number, state: BaseResult<string>['state'] = 'done'): BaseResult<string> =>
    ({ base: { modId: 'a', tierDisplay: 1, kind, price: 1 }, shape, way, first: 1, state, cost, plan: shape });
  it('says "fracture it" only of a plan that does, and one dropped for another has no cost of its own', () => {
    const all = [r('plain', 'keep', 'none', 90), r('plain', 'whole', 'none', 80), r('plain', 'first', 'first', 120), r('plain', 'whole', 'later', 70, 'over'), r('fractured', 'already', 'already', 95)];
    expect(costOf(all, 'a', 'plain', 'keep').best?.cost).toBe(90);
    expect(costOf(all, 'a', 'plain', 'orb').best?.cost).toBe(120);
    expect(costOf(all, 'a', 'fractured', 'locked').best?.cost).toBe(95);
    expect(choicesOf('fractured', true)).toEqual(['locked']);
    expect(choicesOf('plain', false)).toEqual(['keep']);
    expect(cheapestStart(all, 200)?.cost).toBe(90);
    // The white base's own plan, where nothing bought costs less.
    expect(cheapestStart(all, 90)).toBeUndefined();
  });
  it('says fracturing costs more where it was dropped for that, and not that it could not be worked out', () => {
    const keep = r('plain', 'keep', 'none', 90);
    expect(costOf([keep, r('plain', 'whole', 'none', 90), r('plain', 'first', 'first', 120, 'over')], 'a', 'plain', 'orb')).toEqual({ busy: false, dearer: true });
    expect(costOf([keep, r('plain', 'whole', 'none', 90)], 'a', 'plain', 'orb').dearer).toBe(true);
    expect(costOf([keep, r('plain', 'whole', 'none', 90, 'failed'), r('plain', 'first', 'first', 0, 'failed')], 'a', 'plain', 'orb').dearer).toBeUndefined();
    expect(costOf([r('plain', 'keep', 'none', 0, 'failed')], 'a', 'plain', 'keep').dearer).toBeUndefined();
  });
  it('fills a bought Rare with mods nobody asked for, from different families', () => {
    const data = loadShippedPatch('data/patches/0.5.0');
    const wanted = ['Amulets/IncreasedLife', 'Amulets/GlobalIncreaseMeleeSkillGemLevel'];
    const got = standIns(data, 'Amulets', 82, wanted, { prefixes: 2, suffixes: 1 });
    expect([got.prefixes.length, got.suffixes.length]).toEqual([2, 1]);
    const ids = [...got.prefixes, ...got.suffixes].map((m) => m.modId);
    expect(ids.some((id) => wanted.includes(id))).toBe(false);
    const families = [...wanted, ...ids].flatMap((id) => [...familiesOf(data.mods.get(id)!)]);
    expect(new Set(families).size).toBe(families.length);
  });
});
