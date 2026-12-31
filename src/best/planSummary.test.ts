// A saved plan read for the Best items pages (planSummary.ts): a small plan made by hand, two parts, so the walk's
// numbers, the spend per step, the bad-luck figure and the bases used can be worked out on paper.
import { describe, expect, it } from 'vitest';
import { summarize } from './planSummary.ts';

const pct = (top: number): number[] => Array.from({ length: 101 }, (_, i) => (top * i) / 100);
const node = (key: string, over: Record<string, unknown>) => ({
  key, rarity: 'rare', present: [], blocked: [], obstacles: [], junkPrefixes: 0, junkSuffixes: 0, visitRate: 0,
  expectedCost: 0, isStart: false, isGoal: false, ...over,
});
const want = (text: string) => ({ modId: text, text, tier: 1, side: 'prefix' });

/** One part: from its start, a move costing `cost` that lands the goal with chance `p` and otherwise leaves the item as it was. */
function part(action: string, cost: number, p: number, restart = 0) {
  const tries = 1 / p;
  return {
    applicable: true, feasible: true, converged: true, bound: 'exact', assumedOdds: false, expectedCost: cost * tries,
    nodes: [
      node('s', { isStart: true, action, actionCost: cost, visitRate: tries, expectedCost: cost * tries }),
      node('g', { isGoal: true, present: [want('Life')], visitRate: 1 }),
    ],
    edges: [{ from: 's', to: 'g', prob: p }, { from: 's', to: 's', prob: 1 - p }],
    replay: {
      runs: 1000, seen: [], meanCost: cost * tries, stdErr: 0, costPercentiles: pct(cost * tries * 2), movesPerCraft: {},
      spendByMove: [{ label: action, count: tries, spent: cost * tries }, ...(restart ? [{ label: 'restart', count: restart, spent: 0 }] : [])],
    },
  };
}

const plan = {
  v: 1, craft: 'x', asOf: '2026-12-21', rates: { divine: 100 },
  stages: [
    { req: { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [] }, result: { markov: part('Chaos', 2, 0.25) } },
    { req: { kind: 'item', item: { prefixes: [], suffixes: [] } }, result: { markov: part('Exalt', 10, 0.5, 0.5) } },
  ],
};

describe('a saved plan, read for the Best items pages', () => {
  const s = summarize(plan);

  it('costs what the library card says: the parts added up, the base left out', () => {
    expect(s.cost).toBeCloseTo(8 + 20);
    expect(s.bound).toBe('exact');
    expect(s.parts.map((p) => p.cost)).toEqual([8, 20]);
  });

  it('numbers the steps across the parts, and each step spends what a finished craft plays of it', () => {
    expect(s.parts.flatMap((p) => p.steps.map((st) => st.n))).toEqual([1, 2]);
    const [a, b] = s.parts.map((p) => p.steps[0]!);
    expect(a!.orb).toBe('Chaos Orb');
    expect(a!.chance).toBeCloseTo(0.25);
    expect(a!.spent).toBeCloseTo(8);
    expect(b!.orb).toBe('Exalted Orb');
    expect(b!.spent).toBeCloseTo(20);
  });

  it('reads bad luck off the parts played out together, and counts every white base the craft uses', () => {
    // Each part's played-out cost runs evenly from 0 to twice its average: nine in ten of the sum stay under ~41.
    expect(s.nineInTen).toBeGreaterThan(28);
    expect(s.nineInTen).toBeLessThan(56);
    expect(s.bases).toBeCloseTo(1.5);
    expect(s.buy.find((x) => x.name === 'Chaos Orb')?.count).toBeCloseTo(4);
    expect(s.estimate).toBe(false);
  });

  it('refuses a plan whose steps carry no graph to walk', () => {
    const bare = { ...plan, stages: plan.stages.map((st) => ({ ...st, result: { markov: { ...st.result.markov, nodes: [], edges: [] } } })) };
    expect(() => summarize(bare)).toThrow();
  });

  // Step 2 able to start over (restartStep.ts `restartable`): its start over buys step 1's result again, so it
  // redoes step 1 from a new white base. Part 1 here starts over half the time per finished pass; part 2, once.
  describe('when a later part starts over', () => {
    const START_OVER = 'Start over with a new base';
    const redoing = {
      ...plan.stages[1]!.result.markov, expectedCost: 10 * 2 + 1 * 8,
      nodes: [
        node('s', { isStart: true, action: 'Exalt', actionCost: 10, visitRate: 2, expectedCost: 28 }),
        node('g', { isGoal: true, present: [want('Life')], visitRate: 1 }),
        node('r', { action: START_OVER, actionCost: 8 }),
      ],
      edges: [{ from: 's', to: 'g', prob: 0.5 }, { from: 's', to: 'r', prob: 0.5 }],
      replay: { ...plan.stages[1]!.result.markov.replay, spendByMove: [{ label: 'Exalt', count: 2, spent: 20 }, { label: START_OVER, count: 1, spent: 8 }] },
    };
    const first = { ...plan.stages[0]!.result.markov, replay: { ...plan.stages[0]!.result.markov.replay, spendByMove: [{ label: 'Chaos', count: 4, spent: 8 }, { label: 'restart', count: 0.5, spent: 0 }] } };
    const s2 = summarize({ ...plan, stages: [
      { ...plan.stages[0]!, result: { markov: first } },
      { req: { kind: 'lab', from: { item: { prefixes: [], suffixes: [] } }, targets: [], rebuyable: true, baseCost: 8 }, result: { markov: redoing } },
    ] });

    it('sends the player back to the craft\'s first step, not to the first step of that part', () => {
      const step = s2.parts[1]!.steps[0]!;
      expect(step.n).toBe(2);
      expect(step.otherwise.map((o) => o.then)).toEqual(['start over from step 1 with a new base']);
    });

    it('counts the earlier part again for every start over: its orbs and its white bases', () => {
      // One start over a finished craft: part 1 is played twice, each pass 4 Chaos and 1.5 bases.
      expect(s2.buy.find((x) => x.name === 'Chaos Orb')?.count).toBeCloseTo(8);
      expect(s2.bases).toBeCloseTo(3);
      expect(s2.buy.find((x) => x.name === 'Exalted Orb')?.count).toBeCloseTo(2);
    });

    it('counts them from where part 1 really ends, where the plan says so (trueRestart.ts)', () => {
      // From the junk part 1 leaves, 3 tries in 4 start over: 3 start overs a craft, where the clean item's played-out crafts had 1.
      const from = { ...first, carry: { endings: [{ prob: 1, present: ['A'], jp: 0, js: 1, flag: 'none', frac: 'none' }], values: null } };
      const to = { ...redoing, carry: { endings: null, values: [['A/0/1/none/none', 30]], over: { clean: 28, chance: [0.75] } } };
      const s3 = summarize({ ...plan, stages: [
        { ...plan.stages[0]!, result: { markov: from } },
        { req: { kind: 'lab', from: { item: { prefixes: [], suffixes: [] } }, targets: [], rebuyable: true, baseCost: 8 }, result: { markov: to } },
      ] });
      expect(s3.cost).toBeCloseTo(8 + 28 + (30 - 28) / 0.25);
      expect(s3.buy.find((x) => x.name === 'Chaos Orb')?.count).toBeCloseTo(4 * 4);
      expect(s3.bases).toBeCloseTo(1 + 3 + 4 * 0.5);
    });
  });
});
