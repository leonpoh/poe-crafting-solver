import { describe, it, expect } from 'vitest';
import { START_OVER } from '../lib/stateWords.ts';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { walkthrough, withCleanItem } from './words.ts';

// PART 2, DRAWN FROM AN ITEM WITH JUNK ON IT, ONCE THE JUNK IS OFF: that is the item part 1 makes, which a start over leads to as
// well. An amulet's Annulment that took the last junk off said "take a new white Azure Amulet" (2026-12-29).
const node = (key: string, extra: Partial<EnginePolicyNode> = {}) => ({ key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0,
  rarity: 'rare', isStart: false, isGoal: false, depth: 0, expectedCost: 1, visitRate: 0, ...extra }) as unknown as EnginePolicyNode;
const edge = (from: string, to: string, prob: number) => ({ from, to, prob, action: 'x', regress: false }) as unknown as EnginePolicyEdge;
const plan = (nodes: EnginePolicyNode[], edges: EnginePolicyEdge[]) => ({ nodes, edges }) as unknown as EngineMarkovResult;

const junky = node('junky', { isStart: true, action: 'Annul', junkSuffixes: 1 });
const stuck = node('stuck', { action: START_OVER, junkPrefixes: 3 });
const goal = node('goal', { isGoal: true });
const m = plan([junky, node('clean', { isRestart: true }), stuck, goal], [edge('junky', 'clean', 0.5), edge('junky', 'stuck', 0.5), edge('stuck', 'clean', 1)]);
const clean = plan([node('clean', { isStart: true, action: 'Exalt' }), node('mid', { action: 'Annul', junkPrefixes: 1 }), goal],
  [edge('clean', 'goal', 0.2), edge('clean', 'mid', 0.8), edge('mid', 'clean', 1)]);

describe('withCleanItem', () => {
  it('goes on from the clean item a move leaves, and still starts over where the plan does', () => {
    const steps = walkthrough(withCleanItem(m, clean), (n) => n.key, 50);
    const first = steps.find((s) => s.node.key === 'junky')!;
    const then = [{ to: first.nextNode, say: first.next }, ...first.otherwise.map((o) => ({ to: o.node, say: o.then }))];
    expect(then.find((x) => x.to?.key === 'clean')?.say).toMatch(/^(then )?go to step \d+/);
    expect(then.find((x) => x.to?.key === 'stuck')?.say).toMatch(/start over/);
    expect(steps.map((s) => s.node.key).sort()).toEqual(['clean', 'junky', 'mid']);
  });

  it('leaves a plan alone where only a start over leads there, or where that is a new white base', () => {
    const only = plan(m.nodes as EnginePolicyNode[], [edge('junky', 'stuck', 1), edge('stuck', 'clean', 1)]);
    expect(withCleanItem(only, clean)).toBe(only);
    const white = plan(m.nodes.map((n) => (n.key === 'clean' ? { ...n, rarity: 'normal' as const } : n)), m.edges as EnginePolicyEdge[]);
    expect(withCleanItem(white, clean)).toBe(white);
    expect(withCleanItem(m, undefined)).toBe(m);
  });
});
