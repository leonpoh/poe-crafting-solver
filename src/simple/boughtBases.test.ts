import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve } from '../lib/solve.ts';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import { loadGearTrade } from '../lib/gearTrade.ts';
import { plansFor, type BoughtDeps } from './boughtPlans.ts';
import type { StageSpec } from './stageSpec.ts';
import { baseSearch, bestUnit, buyableMods, fracturesPerCraft, kindsOf, readPrice, shapesOf, wantsForged, wayOf } from './boughtBases.ts';

const node = (o: Record<string, unknown>) => ({ visitRate: 1, isGoal: false, ...o });
const plan = (nodes: unknown[]): EngineMarkovResult => ({ nodes, edges: [] }) as unknown as EngineMarkovResult;

describe('bases to buy', () => {
  it('offers only the mods asked for one by one that roll normally', () => {
    const targets = [{ modId: 'a', tierDisplay: 1 }, { modId: 'b', tierDisplay: 1, slot: 1 }, { modId: 'c', tierDisplay: 1 }, { modId: 'd', tierDisplay: 1, pseudo: {} }];
    expect(buyableMods(targets, (id) => (id === 'c' ? 'desecrated' : 'normal')).map((t) => t.modId)).toEqual(['a']);
  });

  // A player's dagger wanted Engulf In Darkness, and no base with it was offered (2026-12-30).
  it('offers a Bloodforged mod, already fractured only, and no other mod fractured beside it', () => {
    const src = (id: string) => (id.startsWith('blood') ? 'bloodforged' : 'normal');
    const targets = [{ modId: 'speed', tierDisplay: 1 }, { modId: 'blood', tierDisplay: 1 }];
    expect(buyableMods(targets, src).map((t) => t.modId)).toEqual(['speed', 'blood']);
    expect(wantsForged(targets, src)).toBe(true);
    expect(kindsOf('bloodforged', true)).toEqual(['fractured']);
    expect(kindsOf('normal', true)).toEqual(['plain']);
    expect(kindsOf('normal', false)).toEqual(['plain', 'fractured']);
    expect(shapesOf('plain', true)).toEqual(['whole']);
    // One of several mods to choose from: the craft can do without it.
    const group = [{ modId: 'blood', tierDisplay: 1, slot: 1 }, { modId: 'speed', tierDisplay: 1, slot: 1 }];
    expect(wantsForged(group, src)).toBe(false);
    expect(wantsForged([group[0]!, { modId: 'blood2', tierDisplay: 1, slot: 1 }], src)).toBe(true);
  });

  it('works a base bought fractured out whole too, its other mods cleared at each buy', () => {
    const want = { modId: 'blood', tierDisplay: 1 };
    const whole = { title: { k: 'stage.whole' }, req: { kind: 'lab', from: { baseId: 'Daggers', level: 82 }, targets: [want] } } as unknown as StageSpec;
    const deps: BoughtDeps<typeof want> = { baseId: 'Daggers', level: 82, runes: [], runeCost: 0, sideOf: () => 'suffix', textOf: () => 'Engulf', forged: true, limits: { prefixes: 3, suffixes: 3 }, rollOut: [],
      sheet: { augment: 1, regal: 1, exalt: 1, annul: 10, fracturing: 100 }, options: { fracture: false, whittle: false }, rollAlone: () => whole.req, whole: () => whole, fracture: () => [] };
    const plan = plansFor({ ...want, kind: 'fractured', price: 50 }, want, deps).find((p) => p.shape === 'whole')!;
    expect(plan.first).toBe(80);
    expect(plan.next([])!.req).toMatchObject({ from: { item: { rarity: 'rare', suffixes: [{ modId: 'blood', fractured: true }] } }, rebuyable: true, baseCost: 80 });
    expect(plansFor({ ...want, kind: 'plain', price: 50 }, want, deps).map((p) => p.shape)).toEqual(['whole']);
  });

  // It asked for a Rare with the mod and nothing else: a Regal Orb added a mod, an Orb of Annulment took it off, and three Exalted Orbs
  // then filled the item for the Fracturing Orb (2026-12-31).
  it('fractures a bought Magic base with the mods its Regal Orb and Exalted Orbs add, none taken off before the orb', () => {
    const engine = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
    const want = { modId: 'Boots_dex/MovementVelocity', tierDisplay: 2 };
    const whole = { title: { k: 'stage.whole' }, req: { kind: 'lab', from: { baseId: 'Boots_dex', level: 82 }, targets: [want] } } as unknown as StageSpec;
    const deps: BoughtDeps<typeof want> = { baseId: 'Boots_dex', level: 82, runes: [], runeCost: 0, sideOf: () => 'prefix', textOf: () => 'Speed', rollOut: [], limits: { prefixes: 3, suffixes: 3 },
      sheet: engine.prices.currency, options: { fracture: false, whittle: false }, rollAlone: () => whole.req, whole: () => whole, fracture: () => [] };
    const step = plansFor({ ...want, kind: 'plain', price: 50 }, want, deps).find((p) => p.shape === 'first')!.next([])!;
    const { markov } = runSolve(engine, step.req);
    expect(markov.nodes.filter((n) => (n.visitRate ?? 0) > 0 && n.action).map((n) => n.action)).toEqual(['Regal']);
    expect(markov.expectedCost).toBeCloseTo(engine.prices.currency.regal!, 6);
  });

  it('makes one the player fractures from a white base: part 0 priced whole, then the rest at once from the locked item', () => {
    const want = { modId: 'speed', tierDisplay: 1 };
    const whole = { title: { k: 'stage.whole' }, req: { kind: 'lab', from: { baseId: 'Boots', level: 82 }, targets: [want, { modId: 'life', tierDisplay: 1 }], orFresh: true } } as unknown as StageSpec;
    const deps: BoughtDeps<typeof want> = { baseId: 'Boots', level: 82, runes: [], runeCost: 0, sideOf: () => 'prefix', textOf: () => 'Speed', limits: { prefixes: 3, suffixes: 3 }, rollOut: [],
      sheet: { augment: 1, regal: 1, exalt: 1, annul: 10, fracturing: 100 }, options: { fracture: false, whittle: false }, rollAlone: () => ({ ...whole.req, targets: [want] }), whole: () => whole,
      fracture: (_t, zero, roll) => [{ title: { k: 'stage.step0' }, req: roll, zero: { ...zero, text: 'Speed', side: 'prefix' } }] };
    const plans = plansFor({ ...want, kind: 'self', price: 5 }, want, deps);
    expect(plans.map((p) => p.shape)).toEqual(['first', 'whole']);
    const p = plans[1]!;
    const roll = p.next([])!;
    expect(roll.req).toMatchObject({ from: { baseId: 'Boots' }, targets: [want], spare: { total: 3 } });
    // Rolled for 40 with four mods on it: 5 + 40 + 100 a try, one in four locks it, three mods annulled after.
    const markov = { feasible: true, bound: 'exact', expectedCost: 40, nodes: [], carry: { endings: [{ present: ['speed'], jp: 1, js: 2, prob: 1 }] } };
    const zero = p.priced!({ spec: roll, result: { markov } as never })!;
    expect(zero.result.markov.expectedCost).toBe(4 * 145 + 30 - 5);
    expect(zero.spec.bought).toBeUndefined();
    const rest = p.next([zero])!;
    expect(rest.req).toMatchObject({ from: { item: { rarity: 'rare', prefixes: [{ modId: 'speed', fractured: true }], suffixes: [] } }, rebuyable: true, baseCost: 610 });
    expect(rest.req).not.toHaveProperty('orFresh');
    expect(rest.redo).toBe('step0');
    expect(p.next([zero, zero])).toBeNull();
  });

  it('searches a Bloodforged mod in its fractured form', async () => {
    const found = baseSearch(await loadGearTrade(), loadShippedPatch('data/patches/0.5.0'), 'Daggers', { modId: 'Daggers/Blood_DaggerEngulfInDarknessChaosSkills1', tierDisplay: 1 }, 'fractured', 82)!;
    expect(found.search.stats.flatMap((s) => s.ids)).toEqual(['fractured.stat_4097332380']);
  });

  it('says what the plan does with the Fracturing Orb, from how often it is used', () => {
    const used = (rate: number) => plan([node({ visitRate: 3, action: 'Exalted Orb' }), node({ visitRate: rate, action: 'Fracturing Orb' }), node({ isGoal: true, visitRate: 2 })]);
    expect(fracturesPerCraft(used(1))).toBe(0.5);
    expect(wayOf('whole', used(1))).toBe('later');
    expect(wayOf('whole', used(0))).toBe('none');
    expect(wayOf('whole', used(0.001))).toBe('none');
    expect(wayOf('first', used(0))).toBe('first');
    expect(wayOf('already', used(1))).toBe('already');
    expect(wayOf('whole', used(0), 'fractured')).toBe('already');
  });

  it('reads a price in its unit, and an unreadable or unpriced one as no price', () => {
    const per = { exalt: 1, chaos: 10, divine: undefined };
    expect(readPrice({ text: '0,5', unit: 'chaos' }, per)).toBe(5);
    expect(readPrice({ text: '0', unit: 'exalt' }, per)).toBe(0);
    expect(readPrice({ text: ' ', unit: 'exalt' }, per)).toBeUndefined();
    expect(readPrice(undefined, per)).toBeUndefined();
    for (const text of ['abc', '-1', '1e12']) expect(readPrice({ text, unit: 'exalt' }, per)).toBeNull();
    // Never taken as free or as exalts while the unit has no rate.
    expect(readPrice({ text: '3', unit: 'divine' }, per)).toBeNull();
    expect(bestUnit(9, per)).toBe('exalt');
    expect(bestUnit(10, per)).toBe('chaos');
    expect(bestUnit(500, { ...per, divine: 400 })).toBe('divine');
  });

  it('searches Magic with nothing else on it, or Rare with the mod in its fractured form only', async () => {
    const trade = await loadGearTrade();
    const data = loadShippedPatch('data/patches/0.5.0');
    const want = { modId: 'Boots_dex/MovementVelocity', tierDisplay: 2 };
    const plain = baseSearch(trade, data, 'Boots_dex', want, 'plain', 70)!.search;
    expect([plain.rarity, plain.minItemLevel, plain.craftable]).toEqual(['magic', 70, true]);
    expect(plain.require).toEqual([
      { id: 'pseudo.pseudo_number_of_empty_suffix_mods', value: { min: 1 }, disabled: false }]);
    expect(plain.stats[0]!.ids.some((id) => id.startsWith('explicit.'))).toBe(true);
    const locked = baseSearch(trade, data, 'Boots_dex', want, 'fractured', 70)!.search;
    expect(locked.rarity).toBe('rare');
    // Its own fractured mod and no second one, which would hold a slot for good.
    expect(locked.require).toEqual([{ id: 'pseudo.pseudo_number_of_fractured_mods', value: { max: 1 }, disabled: false }]);
    expect(plain.without).toContain('pseudo.pseudo_number_of_fractured_mods');
    const ids = locked.stats.flatMap((s) => s.ids);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => id.startsWith('fractured.'))).toBe(true);
  });
});
