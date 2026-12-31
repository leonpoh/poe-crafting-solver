import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';

// The in-game overlay draws a Hinekora's Lock card's results under the same two headings as the page. The card reads
// `?overlay=1` once, as it loads, so this file loads it after the address is set.
beforeAll(() => { window.history.replaceState(null, '', '/?overlay=1'); vi.resetModules(); });
afterAll(() => window.history.replaceState(null, '', '/'));

it('in the overlay the results stand under the two headings, the Lock\'s own first', async () => {
  const { LevelLadder } = await import('./LevelLadder.tsx');
  const { LADDER_CARDS, levelsOf, walkthrough } = await import('./words.ts');
  const life = { text: '+# to maximum Life', type: 'prefix' as const };
  const node = (key: string, extra: object) => ({ key, rarity: 'rare', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 1, desecratedTarget: null, desecratedJunk: null, isStart: false, isGoal: false, depth: 0, expectedCost: 8, action: null, actionCost: 1, ...extra });
  const nodes = [node('S', { isStart: true, action: "Chaos + Hinekora's Lock", lockUses: ['G'], lockElse: 'Exalt' }), node('B', { junkSuffixes: 2, action: 'Annul' }), node('G', { isGoal: true, present: [life], expectedCost: 0 })];
  // The likelier result is the other orb's: sorted by chance alone it would come first.
  const plan = { applicable: true, feasible: true, expectedCost: 9, bound: 'exact', nodes, edges: [{ from: 'S', to: 'B', prob: 0.7, action: 'x', regress: false }, { from: 'S', to: 'G', prob: 0.3, action: 'x', regress: false }] } as unknown as EngineMarkovResult;
  render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={plan.nodes[2]} caps={{ prefixes: 3, suffixes: 3 }}
    look={{ base: 'Bladed Shoes', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
  const list = document.querySelector('.ov-group')?.parentElement;
  expect([...(list?.children ?? [])].map((li) => (li.className.includes('ov-group') ? li.textContent : /\d+%/.exec(li.textContent)?.[0])))
    .toEqual(['The Lock shows one of these: use the Chaos Orb', '30%', 'It shows anything else: use the Exalted Orb instead', '70%']);
});
