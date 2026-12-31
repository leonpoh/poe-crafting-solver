// The goal line ("≈ 33 tries · about 60 ex") and "What to buy" against the step's own cost (2026-12-29: a wand's step 2
// read "about 22 div" under "≈79 div on average", and a ring's 28 tries beside 33 Exalted Orbs to buy).
import { describe, it, expect } from 'vitest';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { routeFor } from '../lib/engine.ts';
import { actionLabel } from '../lib/engineMap.ts';
import { START_OVER } from '../lib/stateWords.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { ECHOES_OMEN } from '../../packages/optimizer/src/cost.ts';
import { endingsOf, indexEndings, landedEndings, playsShift, shiftFrom } from './carry.ts';
import { restartable } from './restartStep.ts';
import type { TrueRestart } from './trueRestart.ts';
import { echoesPriceOf, replayFrom } from './wholeBuys.ts';
import { levelsOf } from './words.ts';

const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const edge = (from: string, to: string, prob: number): EnginePolicyEdge => ({ from, to, prob, action: 'x', regress: false });
const life = { text: '+# to maximum Life', tier: 1, type: 'prefix' } as never;
const plan = (nodes: EnginePolicyNode[], edges: EnginePolicyEdge[]) => ({ nodes, edges }) as unknown as EngineMarkovResult;
const sum = (m: EngineMarkovResult, clean?: EngineMarkovResult) => {
  const L = levelsOf(m, clean);
  return { spend: L.reduce((a, l) => a + l.spend, 0), tries: L.reduce((a, l) => a + l.moves.reduce((x, y) => x + y.times, 0), 0) };
};
const bin = (key: string, cost: number) => node(key, { action: START_OVER, actionCost: cost, expectedCost: 0 });
const goal = node('G', { isGoal: true, present: [life], expectedCost: 0 });

describe('the goal line counts what its step costs', () => {
  it('starting over is paid for', () => {
    // A quarter of the tries finish, the rest take a new base at 10: 4 tries at 1, and 3 bases.
    const m = plan([node('S', { isStart: true, rarity: 'normal', action: 'Orb of Transmutation', actionCost: 1 }), bin('B', 10), goal],
      [edge('S', 'G', 0.25), edge('S', 'B', 0.75), edge('B', 'S', 1)]);
    expect(sum(m).tries).toBeCloseTo(4, 4);
    expect(sum(m).spend).toBeCloseTo(4 + 30, 3);
  });

  it('a step drawn from where the step before usually ends: a start over leads back there, not to the clean item (2026-12-30)', () => {
    // From the drawn item a try finishes 1 in 10; from the clean one, half the time. Step 1 made again leaves the same junk: until
    // 2026-12-30 every later try was counted from the clean item, 2.8 tries for 20.8.
    const clean = plan([node('C', { isStart: true, action: 'Exalted Orb', actionCost: 1 }), bin('B', 10), goal],
      [edge('C', 'G', 0.5), edge('C', 'B', 0.5), edge('B', 'C', 1)]);
    const drawn = plan([node('D', { isStart: true, junkSuffixes: 1, action: 'Exalted Orb', actionCost: 1 }), bin('B', 10), node('C', { isRestart: true }), goal],
      [edge('D', 'G', 0.1), edge('D', 'B', 0.9), edge('B', 'C', 1)]);
    expect(sum(drawn, clean).tries).toBeCloseTo(10, 4);
    expect(sum(drawn, clean).spend).toBeCloseTo(10 + 9 * 10, 3);
  });

  it('where step 1 leaves other items too, a later try counts as what those cost to finish', () => {
    // From the drawn item 55, from where step 1 ends on average 50: 1 + 0.9 x (10 + 50). The levels add up to the drawn item's own cost.
    const clean = plan([node('C', { isStart: true, action: 'Exalted Orb', actionCost: 1 }), bin('B', 10), goal],
      [edge('C', 'G', 0.5), edge('C', 'B', 0.5), edge('B', 'C', 1)]);
    const drawn = plan([node('D', { isStart: true, junkSuffixes: 1, action: 'Exalted Orb', actionCost: 1, expectedCost: 55 }), { ...bin('B', 10), expectedCost: 60 }, node('C', { isRestart: true }), goal],
      [edge('D', 'G', 0.1), edge('D', 'B', 0.9), edge('B', 'C', 1)]);
    expect(sum(drawn, clean).spend).toBeCloseTo(55, 3);
    expect(sum(drawn, clean).tries).toBeCloseTo(5.5, 4);
  });

  it('where a move leaves the clean item itself, the plan goes on from it', () => {
    const clean = plan([node('C', { isStart: true, action: 'Exalted Orb', actionCost: 1 }), bin('B', 10), goal],
      [edge('C', 'G', 0.5), edge('C', 'B', 0.5), edge('B', 'C', 1)]);
    const drawn = plan([node('D', { isStart: true, junkSuffixes: 1, action: 'Orb of Annulment', actionCost: 2 }), bin('B', 10), node('C', { isRestart: true }), goal],
      [edge('D', 'C', 0.8), edge('D', 'B', 0.2), edge('B', 'C', 1)]);
    // From D: 0.8 onto C, then half of those finish. 0.4 a try: 2.5 tries, 2 of them reach C, 1.5 start over.
    expect(sum(drawn, clean).tries).toBeCloseTo(2.5 + 2, 4);
    expect(sum(drawn, clean).spend).toBeCloseTo(2.5 * 2 + 2 + 1.5 * 10, 3);
  });

  it('an item you own, set aside for a new white base: the craft from that base is in it', () => {
    const m = plan([node('H', { isStart: true, action: 'Exalted Orb', actionCost: 1 }), bin('B', 10), node('W', { isRestart: true, rarity: 'normal', expectedCost: 50 }), goal],
      [edge('H', 'G', 0.5), edge('H', 'B', 0.5), edge('B', 'W', 1)]);
    expect(sum(m).tries).toBeCloseTo(1, 6);
    expect(sum(m).spend).toBeCloseTo(1 + 0.5 * 60, 6);
  });
});

describe('a real two-step ring (Life + Fire Resistance)', () => {
  const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
  const life3 = { modId: 'Rings/IncreasedLife', tierDisplay: 4 };
  const fire = { modId: 'Rings/FireResistance', tierDisplay: 4 };
  const step1 = runSolve(eng, { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [fire], runes: [], playOut: true, spare: { prefixes: 3, suffixes: 0 } }).markov;
  const held: SolveRequest = { kind: 'item', item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [], suffixes: [fire] }, targets: [fire, life3], runes: [], playOut: true };
  // Dear enough to start over that step 1's junk is worked on, not thrown away at once.
  const step2 = runSolve(eng, restartable(held, 3000)!).markov;
  const t = step2.routes!;
  const ends = endingsOf(step1.routes!);
  const at = indexEndings(t, ends)!;

  it('the clean start and every ending of step 1 add up to their own cost', () => {
    expect(ends.length).toBeGreaterThan(0);
    let checked = 0;
    for (const i of new Set([t.restartIdx, ...at])) {
      const m = i === t.restartIdx ? step2 : routeFor(eng, step2, t.keys[i]!)!;
      const start = m.nodes.find((n) => n.isStart)!;
      if (start.action === START_OVER) continue;
      expect(sum(m, step2).spend / t.value[i]!).toBeCloseTo(1, 2);
      checked++;
    }
    expect(checked).toBeGreaterThan(1);
  });

  // The second: a walk past the page's limit is finished from the pace it leaves at. It was given up until 2026-12-30, and the list left as it was.
  it.each([['walked to its end', undefined], ['cut short', 1]])('what "What to buy" is off by, from those endings, costs what the step’s cost is off by: %s', (_, most) => {
    const shift = playsShift(t, ends, at, 0, most)!;
    // The middle one of a move's costs over the items it is played on: a bone on the Mark costs 25 to 26 ex on ten items and 44 on
    // one, where nearly every offer is thrown back (2026-12-31).
    const costs = new Map<string, number[]>();
    for (let i = 0; i < t.keys.length; i++) if (t.act[i]! >= 0) { const l = actionLabel(eng.data, t.actions[t.act[i]!]!); costs.set(l, [...(costs.get(l) ?? []), t.actCost[i]!]); }
    const costOf = (l: string): number => { const c = [...costs.get(l)!].sort((x, y) => x - y); return c[c.length >> 1]!; };
    const spent = shift.reduce((a, x) => a + x.count * costOf(actionLabel(eng.data, x.action)), 0);
    const off = ends.reduce((a, e, k) => a + e.prob * t.value[at[k]!]!, 0) - t.value[t.restartIdx]!;
    expect(Math.abs(off)).toBeGreaterThan(0.01);
    // A move's own cost differs a little between items (an offer thrown back more or less often).
    expect(Math.abs(spent / off - 1)).toBeLessThan(0.01);
  });
});

describe('a jewel whose part 2 uses Omens of Abyssal Echoes', () => {
  // A jewel's list named 10.9 of them where the craft uses 8.6, and came to 8% more than its cost (2026-12-30): how often an
  // offer is thrown back differs from item to item, and was read off the clean start's crafts alone.
  it('"What to buy" is off by the omens those endings use', () => {
    const frozen = loadFrozenPrices();
    const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: { ...frozen, bones: { ...frozen.bones, cranium: 130 },
      omens: { ...frozen.omens, [ECHOES_OMEN]: 1050, OmenofSinistralNecromancy: 115 }, currency: { ...frozen.currency, annul: 190, chaos: 27, alchemy: 1.3, 'emotion:Concentrated Liquid Fear': 164 } } };
    const [buff, damage, speed] = ['AbyssModJewelPrefixWarcryBuffEffectAndDamage', 'JewelWarcryDamage', 'JewelWarcrySpeed'].map((id) => ({ modId: `Jewels/${id}`, tierDisplay: 1 }));
    const place = { baseId: 'Jewels_ruby', level: 82 };
    const excluded = ['fracturing', 'forgemark', 'forgemark_greater', 'forgemark_perfect', 'OmenofWhittling'];
    const step1 = runSolve(eng, { kind: 'lab', from: place, targets: [speed!], runes: [], playOut: true, baseCost: 7, excluded: [...excluded, 'desecrate'], spare: { prefixes: 2, suffixes: 1 } }).markov;
    const step2 = runSolve(eng, { kind: 'lab', from: { item: { ...place, rarity: 'rare', prefixes: [], suffixes: [{ ...speed!, crafted: true }] } }, targets: [buff!, damage!, speed!], runes: [], playOut: true, spare: { prefixes: 0, suffixes: 1 }, rebuyable: true, baseCost: 73, excluded }).markov;
    const t = step2.routes!;
    const ends = landedEndings(endingsOf(step1.routes!), t);
    const at = indexEndings(t, ends)!;
    const echoes = echoesPriceOf(eng.prices, eng.data, place)!;
    const shift = shiftFrom(t, ends, at, 0, undefined, echoes.plain)!;
    const spent = shift.moves.reduce((a, x) => a + x.count * echoes.plain(x.action) + (x.echoes ?? 0), shift.finish);
    const off = ends.reduce((a, e, k) => a + e.prob * t.value[at[k]!]!, 0) - t.value[t.restartIdx]!;
    expect(off).toBeGreaterThan(10);
    expect(Math.abs(spent / off - 1)).toBeLessThan(0.005);
    // The bill has them too: each line its bones and the omens they used, whatever share of the bones that is.
    const bill = replayFrom(eng.data, step2, t, ends, at, undefined, undefined, { chance: 0.99, cost: step2.expectedCost, more: 0, again: 99 } satisfies TrueRestart, echoes)!.spendByMove;
    // Since an emotion takes one of its own full side (2026-12-31) only those endings use a bone on full prefixes: a clean
    // start's bones nearly always throw their offer back, and these about half the time.
    const line = (xs: typeof bill, words: string) => xs.find((x) => x.label.endsWith(words));
    const was = line(step2.replay!.spendByMove, '(Sinistral, Omen of Abyssal Echoes)')!;
    expect(was.rerolls! / was.count).toBeGreaterThan(0.85);
    expect(line(step2.replay!.spendByMove, 'Echoes, on full prefixes)')).toBeUndefined();
    const now = line(bill, 'Echoes, on full prefixes)')!;
    expect(now.count).toBeGreaterThan(2);
    expect(now.rerolls! / now.count).toBeLessThan(0.7);
    expect(now.spent).toBeCloseTo(now.count * (130 + 115) + now.rerolls! * 1050, 3);
  });
});
