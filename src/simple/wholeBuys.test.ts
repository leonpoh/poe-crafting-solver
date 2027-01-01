// "What to buy for the whole craft": a step a later one starts over is bought for again (2026-12-29: a ring's step 1 orbs
// were listed as 1 of each beside "start over: redo step 1" about 7 times in step 2).
import { describe, it, expect } from 'vitest';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import { recostAnswer } from '../lib/checkAnswer.ts';
import { newBases } from '../lib/qualityPlan.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { redoCost, restartable } from './restartStep.ts';
import { stepZeroCost, stepZeroPrices } from './fractureFirst.ts';
import { carriedStep, endingsOf, indexEndings, landedEndings } from './carry.ts';
import { billOf, replayFrom, wholeBuys } from './wholeBuys.ts';
import { partCosts } from './partCosts.ts';
import { movesOf, shoppingList } from './words.ts';

const played = (spend: Record<string, number>, restart: number, white = false): EngineMarkovResult => ({
  nodes: white ? [{ isRestart: true, rarity: 'normal' }] : [],
  replay: { spendByMove: Object.entries(spend).map(([label, count]) => ({ label, count, spent: 0 })), movesPerCraft: { restart } },
}) as unknown as EngineMarkovResult;
const of = (b: ReturnType<typeof wholeBuys>, name: string) => b!.list.find((x) => x.name === name)?.count ?? 0;

describe('what the steps of a craft buy together', () => {
  const one = { markov: played({ 'Regal Orb': 1, 'Orb of Transmutation': 3, 'New white base': 2 }, 2, true) };
  it('a step made again by a later one is bought for each time', () => {
    const b = wholeBuys([one, { markov: played({ 'Exalted Orb': 5, 'New white base': 4 }, 4) }]);
    expect(b!.first).toBeCloseTo(5, 9);
    expect(of(b, 'Regal Orb')).toBeCloseTo(5, 9);
    expect(of(b, 'Orb of Transmutation')).toBeCloseTo(15, 9);
    expect(of(b, 'Exalted Orb')).toBeCloseTo(5, 9);
    // 2 new bases inside each of 5 tries, and one for each of the 4 start overs.
    expect(of(b, 'New white base')).toBeCloseTo(14, 9);
  });
  it('a step that starts over on a white base does nothing before it again', () => {
    const b = wholeBuys([one, { markov: played({ 'Exalted Orb': 5, 'New white base': 4 }, 4, true) }]);
    expect(b!.first).toBe(1);
    expect(of(b, 'Regal Orb')).toBeCloseTo(1, 9);
    expect(of(b, 'New white base')).toBeCloseTo(6, 9);
  });
  // One was listed for every bone, though it is spent only when the offer is thrown back (2026-12-30): a helmet's list named
  // 820 ex of them where the craft pays for 120.
  it('lists an Omen of Abyssal Echoes only as often as it is used up, in every part made again', () => {
    const label = 'Preserved Rib + Omen of Abyssal Echoes';
    expect(shoppingList([{ label, count: 0.8, rerolls: 0.12 }]).map((x) => [x.name, x.count])).toEqual([['Preserved Rib', 0.8], ['Omen of Abyssal Echoes', 0.12]]);
    // A plan saved before the count was kept lists it as before.
    expect(shoppingList([{ label, count: 0.8 }]).every((x) => x.count === 0.8)).toBe(true);
    const bone = played({ 'Regal Orb': 1 }, 0);
    (bone.replay as unknown as { spendByMove: object[] }).spendByMove.push({ label, count: 1, spent: 0, rerolls: 0.2 });
    const b = wholeBuys([{ markov: bone }, { markov: played({ 'New white base': 4 }, 4) }]);
    expect(of(b, 'Preserved Rib')).toBeCloseTo(5, 9);
    expect(of(b, 'Omen of Abyssal Echoes')).toBeCloseTo(1, 9);
  });
  it('says nothing for one step, or where a step was not played out', () => {
    expect(wholeBuys([one])).toBeUndefined();
    expect(wholeBuys([one, { markov: { nodes: [] } as unknown as EngineMarkovResult }])).toBeUndefined();
  });

  it('counts a fracture-first roll, which is not played out: the orbs that roll the mod are on the list, and cost what it costs', () => {
    const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
    const roll = runSolve(eng, { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 4 }], runes: [], effort: { maxMillis: 60_000, maxNodes: 200, fractureOrb: false }, excluded: ['desecrate', 'desecrate_ancient', 'desecrate_gnawed', 'desecrate_altered'], baseCost: 1 }).markov;
    expect(roll.replay).toBeUndefined();
    // Every move at its price adds up to what the roll costs on average.
    const each = new Map(roll.nodes.flatMap((n) => (n.action ? [[n.action, n.actionCost ?? 0] as const] : [])));
    expect(movesOf(roll).reduce((a, x) => a + x.count * (each.get(x.label) ?? 1), 0) / roll.expectedCost).toBeCloseTo(1, 4);
    const zero = stepZeroCost(roll, 1, stepZeroPrices(eng.prices.currency)!)!;
    const b = wholeBuys([{ markov: roll, zero }, one]);
    const first = shoppingList([{ label: roll.nodes.find((n) => n.isStart)!.action!, count: 1 }])[0]!.name;
    // The roll's first orb, at least once for each of about 4 tries.
    expect(of(b, first)).toBeGreaterThanOrEqual(1 / zero.success - 1e-6);
    expect(of(b, 'Fracturing Orb')).toBeCloseTo(1 / zero.success, 6);
  });

  it('lists the Flux a fracture-first roll finishes with, though it is no move: the list costs what the roll costs', () => {
    const frozen = loadFrozenPrices();
    const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: { ...frozen, currency: { ...frozen.currency, 'flux:fire': 64.86 } } };
    const roll = runSolve(eng, { kind: 'lab', from: { baseId: 'Boots_dex', level: 82 }, targets: [{ modId: 'Boots_dex/FireResistance', tierDisplay: 4 }], runes: [], effort: { maxMillis: 60_000, maxNodes: 200, fractureOrb: false }, excluded: ['desecrate', 'desecrate_ancient', 'desecrate_gnawed', 'desecrate_altered'], baseCost: 66 }).markov;
    expect(roll.replay).toBeUndefined();
    const flux = roll.flux!;
    const each = new Map(roll.nodes.flatMap((n) => (n.action ? [[n.action, n.actionCost ?? 0] as const] : [])));
    const moves = movesOf(roll);
    expect(moves.find((x) => x.label === flux.name)?.count).toBeGreaterThan(0.1);
    expect(moves.reduce((a, x) => a + x.count * (x.label === flux.name ? flux.price : each.get(x.label) ?? 66), 0) / roll.expectedCost).toBeCloseTo(1, 4);
    const zero = stepZeroCost(roll, 66, stepZeroPrices(eng.prices.currency)!)!;
    expect(of(wholeBuys([{ markov: roll, zero }, one]), flux.name)).toBeGreaterThan(0.1);
  });

  it('on a real two-step ring: the bases the quality is counted on, and all of it costs what the craft costs', () => {
    const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
    const life = { modId: 'Rings/IncreasedLife', tierDisplay: 4 };
    const fire = { modId: 'Rings/FireResistance', tierDisplay: 4 };
    const s1 = runSolve(eng, { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [fire], runes: [], playOut: true, spare: { prefixes: 3, suffixes: 0 } });
    const held: SolveRequest = { kind: 'item', item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [], suffixes: [fire] }, targets: [fire, life], runes: [], playOut: true };
    const s2 = runSolve(eng, restartable(held, redoCost([s1], 0))!);
    const steps = [s1.markov, s2.markov];
    const b = wholeBuys(steps.map((markov) => ({ markov })));
    expect(b!.first).toBeGreaterThan(1.05);
    expect(of(b, 'New white base')).toBeCloseTo(newBases(steps), 1);
    // What each step's moves cost once, the first counted as often as the list says and start overs left to it.
    const orbs = (m: EngineMarkovResult) => m.replay!.spendByMove.filter((x) => x.label !== 'Start over with a new base').reduce((a, x) => a + x.spent, 0);
    const total = s1.markov.expectedCost + s2.markov.expectedCost;
    expect((orbs(s1.markov) * b!.first + orbs(s2.markov)) / total).toBeCloseTo(1, 1);
  });

  // An amulet's list added up to 41 ex of an 89 ex craft (2026-12-29): the Flux that turns the Fire it landed on into the Cold
  // asked for is what a finish costs, no move, and was on no list.
  it('lists the Flux a plan finishes with, as often as it is used', () => {
    const frozen = loadFrozenPrices();
    const flux = 20;
    const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: { ...frozen, currency: { ...frozen.currency, 'flux:fire': flux, 'flux:cold': flux, 'flux:lightning': flux } } };
    const life = { modId: 'Rings/IncreasedLife', tierDisplay: 4 };
    const fire = { modId: 'Rings/FireResistance', tierDisplay: 3 };
    const s1 = runSolve(eng, { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [fire], runes: [], playOut: true, baseCost: 5, spare: { prefixes: 3, suffixes: 2 } }).markov;
    const held: SolveRequest = { kind: 'item', item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [life], suffixes: [] }, targets: [life, fire], runes: [], playOut: true, spare: { prefixes: 2, suffixes: 2 } };
    const s2 = runSolve(eng, restartable(held, 20)!).markov;
    const spent = (m: Pick<EngineMarkovResult, 'replay' | 'flux'>) => billOf(m)!.reduce((a, x) => a + x.spent, 0);
    for (const m of [s1, s2]) {
      expect(m.flux?.name).toBe('Blazing Flux');
      expect(shoppingList(billOf(m)!).find((x) => x.name === 'Blazing Flux')!.count).toBeGreaterThan(0.1);
      expect(spent(m) / m.expectedCost).toBeCloseTo(1, 1);
    }

    // Counted from step 1's real endings, its junk read as the mods it may be, as the page counts them: every move at its price and the Fluxes come to the carried cost.
    const start = runSolve(eng, { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [life], runes: [], playOut: true, baseCost: 5, spare: { prefixes: 2, suffixes: 3 } }).markov;
    const ends = landedEndings(endingsOf(start.routes!), s2.routes!);
    const at = indexEndings(s2.routes!, ends)!;
    // Each start over leads back to those endings, as the carried cost has it (trueRestart.ts).
    const carried = carriedStep(start, s2)!;
    const shifted = { ...s2, replay: replayFrom(eng.data, s2, s2.routes!, ends, at, undefined, carried.cost, carried.restart)! };
    const each = new Map(s2.nodes.flatMap((n) => (n.action ? [[n.action, n.actionCost ?? 0] as const] : [])));
    const priced = billOf(shifted)!.reduce((a, x) => a + x.count * (x.label === 'Blazing Flux' ? flux : x.label === 'Start over with a new base' ? 20 : each.get(x.label) ?? 0), 0);
    expect(Math.abs(priced / carried.cost - 1)).toBeLessThan(0.02);
    // As many new bases as its runes and quality are bought for, to the last digit (2026-12-30).
    expect(billOf(shifted)!.find((x) => x.label === 'Start over with a new base')!.count).toBeCloseTo(carried.restart!.again, 9);
    // What nine crafts in ten stay under moves with the average: "about 168 div", yet "to be 9 in 10 sure, bring about 142 div" (2026-12-30).
    const dear = s2.expectedCost + 1000;
    const moved = replayFrom(eng.data, s2, s2.routes!, ends, at, undefined, dear)!.costPercentiles;
    expect(moved[90]! - s2.replay!.costPercentiles[90]!).toBeCloseTo(1000, 6);
    expect(Math.min(...replayFrom(eng.data, s2, s2.routes!, ends, at, undefined, 0)!.costPercentiles)).toBeGreaterThanOrEqual(0);
    // Said once however often it is asked.
    expect(billOf(shifted)!.filter((x) => x.label === 'Blazing Flux')).toHaveLength(1);
  });

  // Every Perfect Essence is "Perfect Essence" in a plan's moves, so a staff wanting two had two lines of one name: part 2 kept the
  // last alone (1.2 of them, where it uses 2.5), and a plan costed again priced both as one of the two (2027-01-01).
  it('lists both Perfect Essences of a craft that wants two, and costs each at its own price', () => {
    const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
    const staff = (id: string, tierDisplay = 1) => ({ modId: `Quarterstaves/${id}`, tierDisplay });
    const place = { baseId: 'Quarterstaves', level: 82 };
    const [runes, excluded] = [['astrids-creativity'], ['desecrate']];
    const phys = staff('LocalPhysicalDamagePercent', 6);
    const s1 = runSolve(eng, { kind: 'lab', from: place, targets: [phys], runes, playOut: true, baseCost: 20, excluded, spare: { prefixes: 2, suffixes: 3 } });
    const held: SolveRequest = { kind: 'item', item: { ...place, rarity: 'rare', prefixes: [phys], suffixes: [], runes }, targets: [phys, staff('PerfectEssence_IncreaseSocketedGemLevel'), staff('PerfectEssence_Onslaught')], runes, playOut: true, excluded, spare: { prefixes: 2, suffixes: 1 } };
    const req = restartable(held, redoCost([s1], 20))!;
    const answer = runSolve(eng, req);
    const s2 = answer.markov;
    const essences = (m: EngineMarkovResult) => billOf(m)!.filter((x) => x.label === 'Perfect Essence');
    expect(essences(s2)).toHaveLength(2);
    const list = (m: EngineMarkovResult, cost: number) => partCosts({ m, cost, prices: eng.prices }).find((x) => x.name === 'Perfect Essence')!;
    const fresh = list(s2, s2.expectedCost);

    const ends = landedEndings(endingsOf(s1.markov.routes!), s2.routes!);
    const carried = carriedStep(s1.markov, s2)!;
    const shifted = { ...s2, replay: replayFrom(eng.data, s2, s2.routes!, ends, indexEndings(s2.routes!, ends)!, undefined, carried.cost, carried.restart)! };
    expect(essences(shifted).reduce((a, x) => a + x.count, 0)).toBeGreaterThan(2);
    expect(billOf(shifted)!.reduce((a, x) => a + x.spent, 0) / carried.cost).toBeCloseTo(1, 1);

    // Costed again at the same prices, its list is the fresh plan's.
    const again = recostAnswer(eng, req, answer);
    if (!again.ok) throw new Error(again.reason);
    const same = list(again.answer.markov, again.answer.markov.expectedCost);
    expect(same.count / fresh.count).toBeCloseTo(1, 2);
    expect(same.cost! / fresh.cost!).toBeCloseTo(1, 2);
  });

  // A body armour that made part 1 over six times listed 5 Fluxes, 18% past its cost: part 2 goes on with the resistance part 1
  // landed on, and only the finished item takes a Flux (2026-12-30).
  it('lists no Flux for a part 1 that part 2 throws away', () => {
    const frozen = loadFrozenPrices();
    const flux = 37;
    const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: { ...frozen, currency: { ...frozen.currency, 'flux:fire': flux, 'flux:cold': flux, 'flux:lightning': flux, chaos: 27 } } };
    const [life, armour, fire, chaos] = [['IncreasedLife', 5], ['LocalPhysicalDamageReductionRatingPercent', 4], ['FireResistance', 4], ['ChaosResistance', 4]]
      .map(([id, tierDisplay]) => ({ modId: `Body_Armours_str/${id}`, tierDisplay: Number(tierDisplay) }));
    const place = { baseId: 'Body_Armours_str', level: 65 };
    const s1 = runSolve(eng, { kind: 'lab', from: place, targets: [fire!, chaos!], runes: [], playOut: true, baseCost: 18, excluded: ['desecrate'], spare: { prefixes: 3, suffixes: 1 } });
    const held: SolveRequest = { kind: 'item', item: { ...place, rarity: 'rare', prefixes: [], suffixes: [fire!, chaos!] }, targets: [life!, armour!, fire!, chaos!], runes: [], playOut: true, spare: { prefixes: 1, suffixes: 1 } };
    const s2 = runSolve(eng, restartable(held, redoCost([s1], 18))!).markov;
    const ends = landedEndings(endingsOf(s1.markov.routes!), s2.routes!);
    const at = indexEndings(s2.routes!, ends)!;
    const carried = carriedStep(s1.markov, s2)!;
    const shifted = { ...s2, replay: replayFrom(eng.data, s2, s2.routes!, ends, at, s1.markov.flux, carried.cost, carried.restart)! };
    const b = wholeBuys([s1.markov, shifted].map((markov) => ({ markov })))!;
    expect(b.first).toBeGreaterThan(2);
    const fluxes = of(b, 'Blazing Flux');
    expect(fluxes).toBeLessThan(1);
    // Every other move once per time its part is made, the bases and those Fluxes: the whole craft's cost.
    const orbs = (m: EngineMarkovResult) => billOf(m)!.filter((x) => !/Flux|Start over/.test(x.label)).reduce((a, x) => a + x.spent, 0);
    const spent = orbs(s1.markov) * b.first + orbs(shifted) + of(b, 'New white base') * 18 + fluxes * flux;
    expect(Math.abs(spent / (s1.markov.expectedCost + carried.cost) - 1)).toBeLessThan(0.03);
    // Part 2's own list takes the Flux part 1 paid for off again: without that line every other one is scaled to hide it.
    const lines = partCosts({ m: shifted, cost: carried.cost, prices: eng.prices });
    expect(lines.find((x) => x.back)?.cost).toBeLessThan(0);
    expect(lines.reduce((a, x) => a + (x.cost ?? 0), 0) / carried.cost).toBeCloseTo(1, 1);
    const over = (billOf(shifted)!.reduce((a, x) => a + x.spent, 0) + lines.find((x) => x.back)!.cost!) / carried.cost;
    expect(Math.abs(over - 1)).toBeLessThan(0.05);
  });
});
