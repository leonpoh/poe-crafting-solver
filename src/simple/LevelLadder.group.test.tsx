// "Any 1 of Critical Hit Chance and Critical Damage" beside Life: part 1 can finish holding both, which is still one of the two
// wanted mods. Part 2 then opened on card 3.1, over "1 of 2 wanted mods": the numbers counted every mod held (2026-12-29).
import { beforeAll, describe, it, expect } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import type { ItemLook } from './StateStrip.tsx';
import { wantedCount } from './cardWords.tsx';
import { levelsOf, walkthrough, LADDER_CARDS } from './words.ts';
import { planMap } from './planMap.ts';
import { planView } from './planView.ts';
import { LevelLadder } from './LevelLadder.tsx';
import { PART_ENTER, type PartEnter } from './partEnter.ts';

beforeAll(() => { Element.prototype.scrollIntoView = () => {}; });
const CRITS = ['increased Critical Hit Chance', 'increased Critical Damage Bonus'];
const mod = (text: string, type: 'prefix' | 'suffix') => ({ text, tier: 1, type }) as never;
const both = CRITS.map((t) => mod(t, 'suffix'));
const node = (key: string, o: Partial<EnginePolicyNode>): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const nodes = [
  node('S', { isStart: true, present: both, action: 'Exalted Orb', actionCost: 1 }),
  node('G', { isGoal: true, present: [...both, mod('+# to maximum Life', 'prefix')] }),
];
const edges: EnginePolicyEdge[] = [
  { from: 'S', to: 'G', prob: 0.3, action: 'Exalted Orb', regress: false },
  { from: 'S', to: 'S', prob: 0.7, action: 'Exalted Orb', regress: false },
];
const m = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes, edges } as unknown as EngineMarkovResult;
const look: ItemLook = { base: 'Jade Amulet', wanted: (t) => [t], slotOf: (t) => (CRITS.includes(t) ? { slot: 1, need: 1, of: CRITS } : undefined) };

describe('a card is numbered by the wanted mods it says the item holds', () => {
  const levels = levelsOf(m, undefined, (p) => wantedCount(p, look));
  const steps = walkthrough(m, (n) => n.key, LADDER_CARDS);

  it('an item holding both mods of "any 1 of" is on card 2.1, over 1 of 2 wanted mods', () => {
    render(
      <LevelLadder levels={levels} steps={steps} goal={nodes[1]} caps={{ prefixes: 3, suffixes: 3 }} look={look}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    expect([...document.querySelectorAll('.fl-step')].map((x) => /(\d+-\d+)$/.exec(x.id)?.[1])).toEqual(['2-1']);
    expect([...document.querySelectorAll('.lv-meta > span')].map((s) => s.textContent)).toContain('1 of 2 wanted mods');
  });

  it('and on the map', () => {
    expect(JSON.stringify(planMap(m, planView({ levels, steps, goal: nodes[1], finishOf: undefined, look, caps: { prefixes: 3, suffixes: 3 } })))).toMatch(/"2\.1"/);
  });
});

// "Go on with it: Critical Damage Bonus" on an item that then has every wanted mod opened a finished item with Critical Hit Chance on
// it: the plan's own finish, which holds the other mod of the group (2026-12-30).
describe('a later part that starts on a finished item', () => {
  it('draws the mods the item has, not the other choice of the group', () => {
    const life = mod('+# to maximum Life', 'prefix');
    const part = { ...m, nodes: [node('S', { isStart: true, present: [life], action: 'Exalted Orb', actionCost: 1 }), node('H', { present: [CRITS.map((t) => mod(t, 'suffix'))[1]!], action: 'Chaos Orb', actionCost: 1 }), node('G', { isGoal: true, present: [life, both[0]!] })],
      edges: [{ from: 'S', to: 'G', prob: 0.5, action: 'Exalted Orb', regress: false }, { from: 'S', to: 'H', prob: 0.5, action: 'Exalted Orb', regress: false }, { from: 'H', to: 'S', prob: 1, action: 'Chaos Orb', regress: false }] } as unknown as EngineMarkovResult;
    render(
      <LevelLadder levels={levelsOf(part, undefined, (p) => wantedCount(p, look))} steps={walkthrough(part, (n) => n.key, LADDER_CARDS)} goal={part.nodes[2]} caps={{ prefixes: 3, suffixes: 3 }} look={look}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} stage={1} />,
    );
    const detail: PartEnter = { from: 0, level: 3, rarity: 'rare', lines: [
      { t: '+# to maximum Life', k: 'want', side: 'prefix', tier: 1 }, { t: 'Prefix, for part 2', k: 'junk', side: 'prefix', later: true }, { t: CRITS[1]!, k: 'want', side: 'suffix' }] };
    const e = new CustomEvent(PART_ENTER, { detail, cancelable: true });
    fireEvent(window, e);
    expect(e.defaultPrevented).toBe(true);
    const done = document.querySelector('.lv-done')!;
    expect(done).toHaveTextContent('increased Critical Damage Bonus');
    expect(done).not.toHaveTextContent('Critical Hit Chance');
    expect(done).toHaveTextContent('A prefix you didn’t ask for');
    expect(done).toHaveTextContent('Free slots: 1 prefix, 2 suffixes');
  });
});
