// The step cards of a jewel holding Potent Liquid Contempt's mod ("+1 Prefix Modifier allowed"), found by reading the
// cards of an Emerald on the live site (2026-12-29).
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { LevelLadder } from './LevelLadder.tsx';
import { cardOf, cardOfLines } from './StateStrip.tsx';
import { START_OVER } from '../lib/stateWords.ts';
import { followStep, levelsOf, walkthrough, LADDER_CARDS } from './words.ts';

const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const edge = (from: string, to: string, prob: number, action = 'x'): EnginePolicyEdge => ({ from, to, prob, action, regress: false });
const damage = { text: '#% increased Attack Damage', tier: 1, type: 'prefix' } as never;

const CONTEMPT = 'Potent Liquid Contempt';
const start = node('S', { isStart: true, rarity: 'normal', action: 'Orb of Alchemy', actionCost: 1 });
const full = node('A', { junkPrefixes: 2, junkSuffixes: 1, action: CONTEMPT, actionCost: 1 });
/** "+1 Suffix Modifier allowed" landed: the plan gives it up. */
const wrong = node('W', { junkPrefixes: 1, junkSuffixes: 1, allowedMod: 'prefix', action: START_OVER, actionCost: 1 });
const right = node('R', { junkPrefixes: 1, junkSuffixes: 1, allowedMod: 'suffix', action: 'Chaos Orb', actionCost: 1 });
const both = node('B', { junkPrefixes: 2, junkSuffixes: 0, allowedMod: 'suffix', action: 'Chaos Orb', actionCost: 1 });
const three = node('T', { junkPrefixes: 2, junkSuffixes: 0, allowedMod: 'suffix', action: 'Orb of Annulment', actionCost: 1 });
const goal = node('G', { isGoal: true, present: [damage] });
const third = 1 / 3;
const plan = {
  applicable: true, feasible: true, expectedCost: 5, bound: 'exact',
  nodes: [start, full, wrong, right, both, three, goal],
  edges: [
    edge('S', 'A', 1),
    // As the solver lists them: the ones that start over first, so they were the ones drawn.
    edge('A', 'W', third, CONTEMPT), edge('A', 'R', third, CONTEMPT), edge('A', 'B', third, CONTEMPT),
    // A Chaos Orb that takes the plain suffix off and adds a prefix.
    edge('R', 'T', 0.6), edge('R', 'G', 0.4), edge('B', 'G', 1), edge('T', 'G', 1), edge('W', 'S', 1),
  ],
} as unknown as EngineMarkovResult;

beforeAll(() => { Element.prototype.scrollIntoView = () => {}; });
afterEach(cleanup);

/** Every card, by the orb it plays: its results. */
function cards(): { use: string; outs: Element[] }[] {
  render(
    <LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={goal}
      caps={{ prefixes: 2, suffixes: 2 }} look={{ base: 'Emerald', wanted: (t) => [t] }}
      icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Show the whole plan' }));
  return [...document.querySelectorAll('.fl-step')].map((c) => ({ use: c.querySelector('.fl-orb b')?.textContent ?? '', outs: [...c.querySelectorAll('.fl-out')] }));
}

describe('a jewel with a "+1 allowed" mod on the step cards', () => {
  it('Contempt’s two mods are results of their own: the good one is never counted as a start over', () => {
    const card = cards().find((c) => c.use.includes('Contempt'))!;
    expect(card.outs).toHaveLength(3);
    const over = card.outs.filter((o) => /Start over|Set this item aside|new base/i.test(o.textContent));
    expect(over).toHaveLength(1);
    expect(over[0]!.textContent).toContain('33%');
    expect(over[0]!.textContent).toContain('+1 Suffix Modifier allowed');
    for (const o of card.outs) if (o !== over[0]) expect(o.textContent).toContain('+1 Prefix Modifier allowed');
    // The advanced planner's "Craft along" reads the same results.
    expect(followStep(plan, 'A')!.outcomes.map((o) => o.kind).sort()).toEqual(['restart', 'state', 'state']);
  });

  it('a Chaos Orb never draws it as taken off, and it reads as locked', () => {
    const card = cards().find((c) => c.use === 'Chaos Orb')!;
    const lost = card.outs.find((o) => o.querySelector('.mc-removed.mc-suffix'))!;
    expect(lost.querySelector('.mc-removed')!.textContent).toContain('Junk suffix');
    for (const o of card.outs) {
      const line = [...o.querySelectorAll('li')].filter((l) => /\+1 Prefix Modifier allowed/.test(l.textContent));
      for (const l of line) { expect(l).not.toHaveClass('mc-removed'); expect(l).toHaveClass('mc-fractured'); }
    }
  });

  // The finished item said nothing of the mod that made room for its third suffix, and counted no slot for it (2026-12-31).
  describe('the finished item', () => {
    const caps = { prefixes: 2, suffixes: 2 }, look = { base: 'Ruby', wanted: (t: string) => [t] };
    const mod = (text: string, type: 'prefix' | 'suffix') => ({ text, tier: 1, type }) as never;
    const three = node('G', { isGoal: true, present: [mod('Warcry Speed', 'suffix'), mod('Life Cost', 'suffix'), mod('Duration', 'suffix')] });
    const drawn = (n: EnginePolicyNode) => { const c = cardOf(n, caps, look); return [...c.lines.map((l) => `${l.side}: ${l.lines[0]}${l.fractured ? ' (locked)' : ''}`), c.properties?.[0]]; };
    const whole = ['prefix: +1 Suffix Modifier allowed (crafted) (locked)', 'suffix: Warcry Speed', 'suffix: Life Cost', 'suffix: Duration', 'Free slots: 1 prefix, 0 suffixes'];

    it('draws the mod that made room for a third suffix, whether the finish says so or not', () => {
      expect(drawn({ ...three, allowedMod: 'prefix' })).toEqual(whole);
      expect(drawn(three)).toEqual(whole);
      // One that fits the base as it is holds no such mod, as far as the plan says.
      expect(drawn({ ...three, present: three.present.slice(0, 2) })).toEqual(['suffix: Warcry Speed', 'suffix: Life Cost', 'Free slots: 2 prefixes, 0 suffixes']);
    });

    it('and where it is drawn from the lines the item had', () => {
      const lines = [{ t: '+1 Suffix Modifier allowed (crafted)', mark: ' (crafted)' as const, k: 'junk' as const, side: 'prefix' as const, crafted: true, fractured: true },
        ...three.present.map((x) => ({ t: x.text, k: 'want' as const, side: 'suffix' as const }))];
      const c = cardOfLines(three, lines, caps, look);
      expect([...c.lines.map((l) => `${l.side}: ${l.lines[0]}${l.fractured ? ' (locked)' : ''}`), c.properties?.[0]]).toEqual(whole);
    });
  });
});
