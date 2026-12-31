import { describe, it, expect } from 'vitest';
import { visitsOf, walkthrough } from './words.ts';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';

// How often a finished craft passes through each state: the numbers the steps and loops are ordered by.

const node = (key: string, extra: Partial<EnginePolicyNode> = {}) => ({ key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0,
  rarity: 'rare', isStart: false, isGoal: false, depth: 0, expectedCost: 1, visitRate: 0, ...extra }) as unknown as EnginePolicyNode;
const edge = (from: string, to: string, prob: number) => ({ from, to, prob, action: { currency: 'exalt', strength: 'base' }, regress: false }) as unknown as EnginePolicyEdge;

describe('visits per finished craft', () => {
  it('counts a start over as a fresh try, and settles on the exact numbers', () => {
    // Start → A half the time, else a dead end that starts over; A → done a quarter of the time, else back to A.
    const nodes = [node('s', { isStart: true, action: { currency: 'transmute', strength: 'base' } as never }),
      node('a', { action: { currency: 'exalt', strength: 'base' } as never }), node('dead', { isRestart: true } as never), node('g', { isGoal: true })];
    const edges = [edge('s', 'a', 0.5), edge('s', 'dead', 0.5), edge('a', 'g', 0.25), edge('a', 'a', 0.75)];
    const m = { nodes, edges } as unknown as EngineMarkovResult;
    const out = new Map<string, EnginePolicyEdge[]>();
    for (const e of edges) (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
    const v = visitsOf(m, nodes[0]!, new Map(nodes.map((n) => [n.key, n])), out);
    expect(v.get('s')).toBeCloseTo(2, 6); // two tries on average
    expect(v.get('a')).toBeCloseTo(4, 6); // four rolls at A for its 1-in-4
    expect(v.get('g')).toBeCloseTo(1, 6);
    // The same result asked again is the same answer, not a second walk.
    expect(visitsOf(m, nodes[0]!, new Map(), new Map())).toBe(v);
  });
});

describe('a craft of a thousand tries', () => {
  it('counts them all', () => {
    // One finish in a thousand, by way of a second item half the time: it stopped after 600 moves and said 452 (2026-12-29).
    const nodes = [node('s', { isStart: true }), node('a'), node('g', { isGoal: true })];
    const edges = [edge('s', 'g', 0.001), edge('s', 'a', 0.5), edge('s', 's', 0.499), edge('a', 's', 1)];
    const out = new Map([['s', edges.slice(0, 3)], ['a', edges.slice(3)]]);
    const v = visitsOf({ nodes, edges } as unknown as EngineMarkovResult, nodes[0]!, new Map(), out);
    expect(v.get('s')).toBeCloseTo(1000, 2);
    expect(v.get('a')).toBeCloseTo(500, 2);
    expect(v.get('g')).toBeCloseTo(1, 5);
  });
});

describe('a craft that goes round two moves', () => {
  it('counts the tries it takes, not the sweeps of the count', () => {
    // An Exalt, then an Annulment, one finish in 500 rounds: each sweep swings from one to the other, and the count jumped to
    // a billion (2026-12-29: a ring's step read "about 21681 tries" where it takes about 420).
    const nodes = [node('s', { isStart: true }), node('a'), node('g', { isGoal: true })];
    const edges = [edge('s', 'a', 1), edge('a', 's', 0.998), edge('a', 'g', 0.002)];
    const out = new Map([['s', edges.slice(0, 1)], ['a', edges.slice(1)]]);
    const v = visitsOf({ nodes, edges } as unknown as EngineMarkovResult, nodes[0]!, new Map(), out);
    expect(v.get('s')).toBeCloseTo(500, 2);
    expect(v.get('a')).toBeCloseTo(500, 2);
    expect(v.get('g')).toBeCloseTo(1, 5);
  });
});

describe('a very big plan', () => {
  it('numbers its steps without overflowing the stack', () => {
    // A 7-mod Quarterstaff's plan reaches hundreds of thousands of states; taking the busiest by spreading
    // every visit count into Math.max threw "Maximum call stack size exceeded" and blanked the page.
    const K = 300_000;
    const nodes = [node('s', { isStart: true, action: 'Exalt' })];
    const edges: EnginePolicyEdge[] = [];
    for (let i = 0; i < K; i++) {
      nodes.push(node(`n${i}`, { action: 'Exalt' }));
      edges.push(edge('s', `n${i}`, 1 / K), edge(`n${i}`, 'g', 1));
    }
    nodes.push(node('g', { isGoal: true }));
    const m = { nodes, edges, expectedCost: 1 } as unknown as EngineMarkovResult;
    expect(() => walkthrough(m, (n) => n.key)).not.toThrow();
  });
});
