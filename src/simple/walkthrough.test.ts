import { describe, it, expect } from 'vitest';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { outcomeWords, START_OVER } from '../lib/stateWords.ts';
import { walkthrough } from './words.ts';

const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const edge = (from: string, to: string, prob: number, action = 'x'): EnginePolicyEdge =>
  ({ from, to, prob, action, regress: false });
const plan = (nodes: EnginePolicyNode[], edges: EnginePolicyEdge[]): EngineMarkovResult =>
  ({ applicable: true, feasible: true, expectedCost: 1, nodes, edges } as unknown as EngineMarkovResult);

// A held Rare (it cannot start over by itself) whose Desecration misses 80% of the time. The miss is
// repaired: an Exalt, then an Annulment that removes the desecrated mod. That Annulment's single likeliest
// result (40%) is a state the plan bins, but 60% of its results go back to the Desecration.
const miss = node('M', { action: 'Exalt', desecratedJunk: 'suffix', present: [{ text: 'A', tier: 1 } as never] });
const nodes = [
  node('S', { isStart: true, action: 'Desecrate', present: [{ text: 'A', tier: 1 } as never] }),
  node('G', { isGoal: true }),
  miss,
  node('M2', { action: 'Annul', desecratedJunk: 'suffix', junkPrefixes: 1, present: [{ text: 'A', tier: 1 } as never] }),
  node('R', { action: START_OVER }),
  node('Z1', { action: 'Exalt', present: [{ text: 'A', tier: 1 } as never] }),
  node('Z2', { action: 'Exalt', present: [{ text: 'A', tier: 1 } as never], junkSuffixes: 1 }),
];
const edges = [
  edge('S', 'G', 0.2), edge('S', 'M', 0.8),
  edge('M', 'M2', 1),
  edge('M2', 'R', 0.4), edge('M2', 'Z1', 0.3), edge('M2', 'Z2', 0.3),
  edge('Z1', 'S', 1), edge('Z2', 'S', 1),
];

describe('what a result leads to, read off the whole plan', () => {
  it('names a repaired miss by where most of it goes, not by its single likeliest roll', () => {
    // One numbered step, so the miss is read by following the plan from it.
    const [step] = walkthrough(plan(nodes, edges), () => '', 1);
    // The miss is the likelier result, so it is the one the step follows.
    expect(step!.chance).toBeCloseTo(0.8);
    expect(step!.next).toBe('Exalted Orb, then more moves, then go to step 1 (40% of the time: a new base)');
    // The ladder and the strip read an instruction that BEGINS with a start over as one: this does not.
    expect(step!.next).not.toMatch(/^(then )?start over|, then start over/);
  });

  it('still says start over where the plan does', () => {
    const sure = edges.filter((e) => e.from !== 'M2').concat(edge('M2', 'R', 1));
    const [step] = walkthrough(plan(nodes, sure), () => '', 1);
    // The Annulment comes between the Exalt and the start over, and is said to (2026-12-30).
    expect(step!.next).toBe('Exalted Orb, then more moves, then start over from step 1');
    const next = [edge('S', 'G', 0.2), edge('S', 'M', 0.8), edge('M', 'R', 1)];
    expect(walkthrough(plan(nodes, next), () => '', 1)[0]!.next).toBe('Exalted Orb, then start over from step 1');
  });

  // The Best items page's Starter sceptre: "Greater Regal Orb, and you are done" on a Magic item with one of its three mods.
  it('says you are done after one move only where that move can finish the item', () => {
    const far = [edge('S', 'G', 0.2), edge('S', 'M', 0.8), edge('M', 'M2', 1), edge('M2', 'G', 1)];
    expect(walkthrough(plan(nodes, far), () => '', 1)[0]!.next).toBe('Exalted Orb, then more moves until you are done');
    const near = [edge('S', 'G', 0.2), edge('S', 'M', 0.8), edge('M', 'G', 0.7), edge('M', 'M', 0.3)];
    expect(walkthrough(plan(nodes, near), () => '', 1)[0]!.next).toBe('Exalted Orb, and you are done');
    // Beside a start over too: "start over (60%; otherwise you are done)" was said of an item still several moves short.
    const either = [edge('S', 'G', 0.2), edge('S', 'M', 0.8), edge('M', 'M2', 1), edge('M2', 'R', 0.6), edge('M2', 'G', 0.4)];
    expect(walkthrough(plan(nodes, either), () => '', 1)[0]!.next).toBe('Exalted Orb, then more moves, then start over from step 1 (60%; otherwise the item is finished)');
    // The start over comes at once and the finish does not: a Fracturing Orb that locks the right mod leaves moves to make.
    const half = [edge('S', 'G', 0.2), edge('S', 'M', 0.8), edge('M', 'R', 0.6), edge('M', 'M2', 0.4), edge('M2', 'G', 1)];
    expect(walkthrough(plan(nodes, half), () => '', 1)[0]!.next).toBe('Exalted Orb, then start over from step 1 (60%; otherwise more moves until you are done)');
    const now = [edge('S', 'G', 0.2), edge('S', 'M', 0.8), edge('M', 'R', 0.6), edge('M', 'G', 0.4)];
    expect(walkthrough(plan(nodes, now), () => '', 1)[0]!.next).toBe('Exalted Orb, then start over from step 1 (60%; otherwise the item is finished)');
  });
});

describe('two results that take different low rolls off', () => {
  it('are two lines, each with its own chance', () => {
    // One Chaos Orb on an item with a low Life and a low Strength: both results read "A prefix you did not ask for
    // lands", so they were one line with the two chances added and one of the two items (2026-12-27).
    const [life, str] = [{ text: 'Life', type: 'prefix' }, { text: 'Strength', type: 'suffix' }] as never[];
    const ns = [
      node('S', { isStart: true, action: 'Chaos', blocked: [life!, str!] }), node('G', { isGoal: true }),
      node('L', { action: 'Annul', blocked: [str!], junkPrefixes: 1 }), node('T', { action: 'Annul', blocked: [life!], junkPrefixes: 1 }),
    ];
    const es = [edge('S', 'G', 0.6), edge('S', 'L', 0.13), edge('S', 'T', 0.27), edge('L', 'S', 1), edge('T', 'S', 1)];
    const [step] = walkthrough(plan(ns, es), () => '', 1);
    expect(step!.otherwise.map((o) => [o.what, o.chance])).toEqual([
      ['The low roll of Strength is removed · a prefix you did not ask for lands', 0.27],
      ['The low roll of Life is removed · a prefix you did not ask for lands', 0.13],
    ]);
  });
});

describe('a Fracturing Orb result', () => {
  const before = node('B', { junkSuffixes: 2, present: [{ text: 'A', tier: 1 } as never] });
  it('says what it locked', () => {
    expect(outcomeWords(before, { ...before, key: 'L', fracturedTarget: 'A' }, edge('B', 'L', 0.3)))
      .toBe('The Fracturing Orb locks A');
    expect(outcomeWords(before, { ...before, key: 'J', fracturedJunk: 'suffix' }, edge('B', 'J', 0.7)))
      .toBe('The Fracturing Orb locks an unwanted suffix');
  });
});

describe('every result gets a card of its own, however rare (2026-12-10)', () => {
  // A Desecration that finishes 99.97% of the time; the 0.03% roll lands a low mod the plan Chaos Orbs off.
  const rare = [
    node('S', { isStart: true, action: 'Desecrate', present: [{ text: 'A', tier: 1 } as never] }),
    node('G', { isGoal: true }),
    node('L', { action: 'Chaos', junkSuffixes: 1, present: [{ text: 'A', tier: 1 } as never] }),
  ];
  const links = [edge('S', 'G', 0.9997), edge('S', 'L', 0.0003), edge('L', 'G', 0.5), edge('L', 'L', 0.5)];

  it('numbers the item a 0.03% roll leaves, so the result links to its card instead of naming its next move', () => {
    const walk = walkthrough(plan(rare, links), () => '', 100);
    const lowCard = walk.find((st) => st.node.key === 'L');
    expect(lowCard).toBeDefined();
    const [first] = walk;
    expect(first!.otherwise.find((o) => o.node?.key === 'L')?.then).toBe(`go to step ${lowCard!.n}`);
  });

  it('gives the rare items only the cards left under the cap', () => {
    expect(walkthrough(plan(rare, links), () => '', 1).map((st) => st.node.key)).toEqual(['S']);
  });
});
