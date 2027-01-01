// What each part of a craft costs, line by line (partCosts.ts): a list adds up to its part, in a solved plan and a priced one.
import { describe, it, expect } from 'vitest';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { recostAnswer } from '../lib/checkAnswer.ts';
import { startOverCost } from '../lib/newBase.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { ZERO_ORB_NAMES, stepZeroCost, stepZeroPrices } from './fractureFirst.ts';
import { setBoneKind, usesOf } from './words.ts';
import { NEW_BASE, partCosts, unitPrice, type CostLine } from './partCosts.ts';

const prices = loadFrozenPrices();
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices };
const sum = (lines: readonly CostLine[]): number => lines.reduce((a, x) => a + (x.cost ?? 0), 0);
const named = (lines: readonly CostLine[], name: string): CostLine => lines.find((x) => x.name === name)!;
const plan = (spendByMove: readonly { label: string; count: number; spent: number; rerolls?: number }[], more: object = {}): EngineMarkovResult =>
  ({ nodes: [], edges: [], replay: { spendByMove, movesPerCraft: {}, meanCost: 0 }, ...more }) as unknown as EngineMarkovResult;
const ring = (more: Partial<SolveRequest>): SolveRequest => ({ kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 2 }, { modId: 'Rings/FireResistance', tierDisplay: 3 }], runes: [],
  effort: { maxMillis: 60_000, maxNodes: 200, fractureOrb: false }, baseCost: 2, ...more }) as SolveRequest;

describe('what a part costs, line by line', () => {
  it('adds up to the part, dearest first, its amounts at today’s prices', () => {
    const m = runSolve(eng, ring({ playOut: true })).markov;
    const lines = partCosts({ m, cost: m.expectedCost, prices });
    expect(lines.length).toBeGreaterThan(3);
    expect(Math.abs(sum(lines) / m.expectedCost - 1)).toBeLessThan(0.03);
    expect(lines.map((x) => x.cost ?? 0)).toEqual(lines.map((x) => x.cost ?? 0).sort((a, b) => b - a));
    for (const x of lines) { const each = unitPrice(x.name, prices); if (each) expect(x.cost! / x.count / each).toBeCloseTo(1, 1); }
  });

  it('shares a move between its orb and its omen', () => {
    const omen = prices.omens['OmenofSinistralExaltation']!, orb = prices.currency['exalt_greater']!;
    const lines = partCosts({ m: plan([{ label: 'Exalt (Sinistral, Greater)', count: 4, spent: 4 * (omen + orb) }]), cost: 4 * (omen + orb), prices });
    expect(named(lines, 'Omen of Sinistral Exaltation').cost).toBeCloseTo(4 * omen, 9);
    expect(named(lines, 'Greater Exalted Orb').cost).toBeCloseTo(4 * orb, 9);
  });

  it('scales the played-out amounts to the cost, and leaves how often it starts over', () => {
    const lines = partCosts({ m: plan([{ label: 'Chaos', count: 100, spent: 1000 }, { label: 'New white base', count: 3, spent: 300 }]), cost: 1400, prices });
    expect(named(lines, 'Chaos Orb')).toEqual({ name: 'Chaos Orb', count: 110, cost: 1100 });
    expect(named(lines, NEW_BASE)).toEqual({ name: NEW_BASE, count: 3, cost: 300 });
  });

  it('a new base’s rune and quality are lines of their own, out of what the base cost', () => {
    const m = plan([{ label: 'Chaos', count: 10, spent: 100 }, { label: 'New white base', count: 4, spent: 4 * (5 + 20 + 12) }]);
    const lines = partCosts({ m, cost: 248, prices, withBase: [{ name: 'Iron Rune', n: 1, each: 20 }, { name: "Blacksmith's Whetstone", n: 12, each: 1 }] });
    expect(named(lines, 'Iron Rune')).toEqual({ name: 'Iron Rune', count: 4, cost: 80 });
    expect(named(lines, "Blacksmith's Whetstone")).toEqual({ name: "Blacksmith's Whetstone", count: 48, cost: 48 });
    expect(named(lines, NEW_BASE).cost).toBeCloseTo(20, 9);
    expect(sum(lines)).toBeCloseTo(248, 9);
  });

  it('a base counted as free has no cost, never 0', () => {
    expect(named(partCosts({ m: plan([{ label: 'Chaos', count: 10, spent: 100 }, { label: 'New white base', count: 4, spent: 0 }]), cost: 100, prices }), NEW_BASE)).toEqual({ name: NEW_BASE, count: 4 });
  });

  it('takes off a Flux the part before paid for', () => {
    const m = plan([{ label: 'Chaos', count: 10, spent: 100 }, { label: 'Blazing Flux', count: 0, spent: 0, paidBefore: 0.5 } as never], { flux: { name: 'Blazing Flux', price: 40, wanted: '', members: [] } });
    const lines = partCosts({ m, cost: 80, prices });
    expect(named(lines, 'Chaos Orb').cost).toBeCloseTo(100, 9);
    expect(lines.at(-1)).toEqual({ name: 'Blazing Flux', count: -0.5, cost: -20, back: true });
  });

  it('a plan costed again shows each move at the price it has now', () => {
    const m = plan([{ label: 'Chaos', count: 10, spent: 100 }, { label: 'Annul', count: 1, spent: 100 }], { recosted: true, nodes: [{ action: 'Chaos', actionCost: 30 }, { action: 'Annul', actionCost: 100 }] });
    expect(partCosts({ m, cost: 400, prices }).map((x) => x.cost)).toEqual([300, 100]);
  });

  // One item's share of rerolls stood for every item's: a boots plan listed 41 Ribs at 17.8 ex where they cost 12.6.
  it('a plan costed again pays for the Omens of Abyssal Echoes its bones used up, and the bones their own price', () => {
    setBoneKind('rib');
    const req = { ...ring({ playOut: true, baseCost: 200 }), from: { baseId: 'Boots_dex', level: 82 }, targets: [{ modId: 'Boots_dex/Desecrated_ColdAndChaosDamageResistance', tierDisplay: 1 }, { modId: 'Boots_dex/IncreasedLife', tierDisplay: 3 }] } as SolveRequest;
    const answer = runSolve(eng, req);
    for (const echoes of [1, 3]) {
      const today = { ...prices, omens: { ...prices.omens, OmenofAbyssalEchoes: prices.omens['OmenofAbyssalEchoes']! * echoes } };
      const got = recostAnswer({ ...eng, prices: today }, req, answer);
      if (!got.ok) throw new Error(got.reason);
      const m = got.answer.markov;
      expect(m.recosted).toBe(true);
      const lines = partCosts({ m, cost: m.expectedCost, prices: today });
      // Every line is scaled to the part's cost by the same.
      const scale = (name: string): number => named(lines, name).cost! / m.replay!.spendByMove.reduce((a, x) => a + usesOf(x).reduce((b, u) => b + (u.name === name ? u.count : 0), 0), 0) / unitPrice(name, today)!;
      expect(scale('Omen of Abyssal Echoes')).toBeCloseTo(scale('Chaos Orb'), 6);
      expect(scale('Preserved Rib')).toBeCloseTo(scale('Chaos Orb'), 6);
    }
  });

  it('a plan costed again shows a Lock, and what is played when its preview is bad, at today’s prices', () => {
    const today: typeof prices = { ...prices, currency: { ...prices.currency, hinekora_lock: 3000 } };
    const annul = today.currency['annul']!;
    const m = plan([{ label: "Hinekora's Lock", count: 2, spent: 2000 }, { label: 'Chaos', count: 1, spent: 30 }, { label: 'Annul', count: 1, spent: 1 }],
      { recosted: true, nodes: [{ action: "Chaos + Hinekora's Lock", actionCost: 3030 }] });
    const chaos = today.currency['chaos']!;
    const lines = partCosts({ m, cost: 6000 + chaos + annul, prices: today });
    expect(named(lines, "Hinekora's Lock").cost).toBeCloseTo(6000, 6);
    expect(named(lines, 'Orb of Annulment').cost).toBeCloseTo(annul, 6);
  });

  it('a move counted only from part 1’s real endings has its price too', () => {
    const omen = prices.omens['OmenofDextralNecromancy']!, bone = prices.bones!['rib']!;
    setBoneKind('rib');
    const lines = partCosts({ m: plan([{ label: 'Chaos', count: 10, spent: 100 }, { label: 'Desecrate (Dextral)', count: 2, spent: 0 }]), cost: 100 + 2 * (omen + bone), prices });
    expect(named(lines, 'Omen of Dextral Necromancy').cost).toBeCloseTo(2 * omen, 9);
    expect(named(lines, 'Preserved Rib').cost).toBeCloseTo(2 * bone, 9);
  });

  it('fracture first’s step 0, never played out, lists its roll, orbs and bases, the first too', () => {
    const req = ring({ targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 4 }], excluded: ['desecrate', 'desecrate_ancient', 'desecrate_gnawed', 'desecrate_altered'] });
    const m = runSolve(eng, req).markov;
    const zero = stepZeroCost(m, 2, stepZeroPrices(prices.currency)!)!;
    const lines = partCosts({ m, cost: zero.cost, prices, zero, base: startOverCost(req, prices.currency) });
    expect(Math.abs(sum(lines) / zero.cost - 1)).toBeLessThan(0.01);
    // Exact before any scaling: each orb costs its price.
    expect(named(lines, 'Fracturing Orb').cost! / (prices.currency['fracturing']! / zero.success)).toBeCloseTo(1, 2);
    expect(named(lines, NEW_BASE).count).toBeGreaterThanOrEqual(1 / zero.success - 0.01);
    expect(lines.some((x) => Object.values(ZERO_ORB_NAMES).includes(x.name))).toBe(true);
  });
});
