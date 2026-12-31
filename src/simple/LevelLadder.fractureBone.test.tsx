// The Fracturing Orb never locks a desecrated mod, so a card for an item holding one shows odds of the other mods. It said
// "Locks one random mod … (each mod assumed equally likely)" over five mods and odds of 50%, 25%, 25% (a Winged Spear, 2026-12-30).
import { beforeAll, afterEach, describe, it, expect } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { levelsOf, walkthrough, LADDER_CARDS } from './words.ts';
import { LevelLadder } from './LevelLadder.tsx';

beforeAll(() => { Element.prototype.scrollIntoView = () => {}; });
afterEach(cleanup);

const skills = { text: '+# to Level of all Projectile Skills', tier: 1, type: 'suffix' } as never;
const speed = { text: '#% increased Attack Speed', tier: 4, type: 'suffix' } as never;
const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [skills, speed], blocked: [], junkPrefixes: 3, junkSuffixes: 0, rarity: 'rare',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const effect = (bone: Partial<EnginePolicyNode>): string | null => {
  const edges: EnginePolicyEdge[] = [{ from: 'a', to: 'z', prob: 1, action: 'Fracturing Orb', regress: false }];
  const m = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', edges,
    nodes: [node('a', { isStart: true, action: 'Fracturing Orb', actionCost: 1, ...bone }), node('z', { ...bone, isGoal: true, depth: 1, expectedCost: 0 })] } as unknown as EngineMarkovResult;
  const { container } = render(<LevelLadder levels={levelsOf(m)} steps={walkthrough(m, (n) => n.key, LADDER_CARDS)} goal={m.nodes[1]}
    caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Winged Spear', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
  return container.querySelector('.fl-effect')!.textContent;
};

describe('what the Fracturing Orb card says it can lock', () => {
  it('leaves out the desecrated mod when the item holds one', () => {
    expect(effect({ desecratedJunk: 'prefix' } as never)).toBe('Locks one random mod on the item for good, but never the desecrated one (the others assumed equally likely)');
  });
  it('stays as it was on an item without one', () => {
    expect(effect({})).toBe('Locks one random mod on the item for good (each mod assumed equally likely)');
  });
});
