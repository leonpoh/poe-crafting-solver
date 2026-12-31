import { beforeAll, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { levelsOf, walkthrough, LADDER_CARDS } from './words.ts';
import { describeItem } from '../lib/stateWords.ts';
import { leftEnglish } from '../test/leftEnglish.ts';
import { PlanMap } from './PlanMap.tsx';
import { makeTextTranslator } from '../lib/gameText.ts';
import de from '../../data/i18n/game/de.json';
import dePhrases from '../../data/i18n/phrases/de.json';

const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'magic',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const edge = (from: string, to: string, prob: number, action = 'x'): EnginePolicyEdge => ({ from, to, prob, action, regress: false });
const life = { text: '+# to maximum Life', tier: 1, type: 'prefix' } as never;
const nodes = [
  node('S', { isStart: true, rarity: 'normal', action: 'Orb of Transmutation', actionCost: 1 }),
  node('A', { junkSuffixes: 1, action: 'Orb of Augmentation', actionCost: 1 }),
  node('B', { junkSuffixes: 1, junkPrefixes: 1, action: 'Regal Orb', actionCost: 1 }),
  node('G', { isGoal: true, rarity: 'rare', present: [life] }),
];
const edges = [edge('S', 'A', 0.7), edge('S', 'G', 0.3), edge('A', 'B', 0.6), edge('A', 'G', 0.4), edge('B', 'G', 0.5), edge('B', 'S', 0.5)];
const m = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes, edges } as unknown as EngineMarkovResult;

function draw(cost: { avg: number; half?: number; ninety?: number; runs?: number }, estimate = false, of: { part?: boolean; more?: boolean; lockIn?: boolean } = {}, say: (n: EnginePolicyNode) => string = (n) => n.key) {
  const onOpen = vi.fn<(key: string) => void>();
  const onClose = vi.fn<() => void>();
  render(
    <PlanMap {...of} m={m} levels={levelsOf(m)} steps={walkthrough(m, say, LADDER_CARDS)} caps={{ prefixes: 3, suffixes: 3 }}
      look={{ base: 'Bladed Shoes', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={estimate}
      cost={cost} onOpen={onOpen} onClose={onClose} />,
  );
  return { onOpen, onClose };
}

beforeAll(() => { Element.prototype.scrollTo = () => {}; });

describe('the map of the whole plan', () => {
  it('says the average, and what half and 9 in 10 crafts cost under, as estimates', () => {
    draw({ avg: 5, half: 3, ninety: 11, runs: 20000 });
    const costs = screen.getByLabelText('What this craft costs');
    expect(within(costs).getByText('5 ex')).toBeInTheDocument();
    expect(within(costs).getByText('under ≈ 3 ex')).toBeInTheDocument();
    expect(within(costs).getByText('under ≈ 11 ex')).toBeInTheDocument();
    expect(screen.getByText(/20,000 crafts played out by the plan, so they are estimates/)).toBeInTheDocument();
    // The average is far above half of crafts: the page says why.
    expect(screen.getByText(/a few very unlucky ones cost far more/)).toBeInTheDocument();
  });

  it('of fracture first’s step 0 never says its cost is exact: the orb is taken to lock each mod equally often (2026-12-29)', () => {
    draw({ avg: 308 }, false, { part: true, more: true, lockIn: true });
    expect(within(screen.getByLabelText('What this part costs')).getByText('≈ 308 ex')).toBeInTheDocument();
    expect(screen.getByText(/^An estimate: a Fracturing Orb is taken to lock/)).toBeInTheDocument();
    expect(screen.queryByText(/worked out exactly/)).toBeNull();
    // It holds the roll alone: the orb's own steps come after, so nothing here says the part is done.
    expect(screen.queryByText('Part done')).toBeNull();
    expect(screen.getByText('Roll done').parentElement).toHaveTextContent('then: the Fracturing Orb');
    expect(screen.getByText(/^Every move of the roll\. The Fracturing Orb’s steps come after it, in the plan\./)).toBeInTheDocument();
    const missing: string[] = [], tr = makeTextTranslator(de, dePhrases, (x) => missing.push(x));
    for (const e of document.querySelectorAll('.pm-sub, .pm-done span')) tr.say(e.textContent);
    expect(missing).toEqual([]);
  });

  it('of a craft in several steps is the map of one: its costs, and its last card is this step done', async () => {
    draw({ avg: 5 }, false, { part: true, more: true });
    expect(screen.getByRole('dialog', { name: 'Map of this part' })).toBeInTheDocument();
    expect(screen.getByLabelText('What this part costs')).toBeInTheDocument();
    expect(screen.getByText('Part done')).toBeInTheDocument();
    expect(screen.queryByText('Finished')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Step 1\.1:/ }));
    expect((await screen.findByText('Every result')).parentElement!.textContent).toContain('→ part done');
    // "step done" matched the phrase of "step 1.2": a German map said "Schritt done" (2026-12-30).
    expect(makeTextTranslator(de, dePhrases).say('part done')).toBe('Teil fertig');
  });

  it('of the last step still ends on the finished item', () => {
    draw({ avg: 5 }, false, { part: true });
    expect(screen.getByRole('dialog', { name: 'Map of this part' })).toBeInTheDocument();
    expect(screen.getByText('Finished')).toBeInTheDocument();
  });

  // 2026-12-29: about forty of the map's own words were in no phrases file, so a German map was half English.
  it('every word it draws is one the other languages have', async () => {
    const missing: string[] = [];
    const tr = makeTextTranslator(de, dePhrases, (x) => missing.push(x));
    const read = (): void => {
      const root = screen.getByRole('dialog');
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) tr.say(n.nodeValue ?? '');
      for (const e of [root, ...root.querySelectorAll('*')]) for (const a of ['title', 'aria-label']) if (e.getAttribute(a)) tr.say(e.getAttribute(a)!);
    };
    draw({ avg: 5, half: 3, ninety: 11, runs: 20000 }, false, { part: true, more: true }, (n) => describeItem(n, 'A plain white base').replace(/#/g, 'X'));
    read();
    for (const b of screen.getAllByRole('button', { name: /^Step 1\.\d:/ })) { fireEvent.click(b); await screen.findByText('Every result'); read(); fireEvent.click(b); }
    expect([...new Set(missing)].filter((x) => !/^\d+ ex$/.test(x))).toEqual([]);
  });

  it('says one cost when all three are the same', () => {
    draw({ avg: 5, half: 5, ninety: 5, runs: 20000 });
    expect(screen.getByText('nearly every craft costs this')).toBeInTheDocument();
    expect(screen.queryByText(/the other two/)).toBeNull();
    expect(screen.queryByText('Average')).toBeNull();
  });

  it('lists every result of a step clicked, links on to the step it leads to, and opens a step in the plan', async () => {
    const { onOpen, onClose } = draw({ avg: 5 });
    fireEvent.click(screen.getByRole('button', { name: /^Step 1\.1:/ }));
    const side = await screen.findByText('Every result');
    const list = side.parentElement!;
    expect(within(list).getByText('70%')).toBeInTheDocument();
    expect(within(list).getByText('30%')).toBeInTheDocument();
    fireEvent.click(within(list).getByRole('button', { name: '→ step 1.2' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Step 1\.2:/ })).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(screen.getByRole('button', { name: /^Step 1\.2:/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Step 1\.3:/ }));
    // The Regal's miss: start over on a new base.
    await waitFor(() => expect(screen.getByText('→ start over on a new base')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Open step 1.3 in the plan' }));
    expect(onOpen).toHaveBeenCalledWith('B');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('fills the numbers asked for into every wanted mod a result names, not only the ones this goal aims for (2026-12-30)', async () => {
    const [L, F, C] = ([['+X to maximum Life', 'prefix'], ['+X% to Fire Resistance', 'suffix'], ['+X% to Cold Resistance', 'suffix']] as const).map(([text, type]) => ({ text: text.replace('X', '#'), tier: 1, type }) as never);
    const two = {
      ...m, nodes: [
        node('S', { isStart: true, rarity: 'rare', present: [L!], action: 'Chaos Orb', actionCost: 1 }), node('A', { rarity: 'rare', present: [L!, F!], action: 'Chaos Orb', actionCost: 1 }),
        node('B', { rarity: 'rare', present: [L!, C!], action: 'Chaos Orb', actionCost: 1 }), node('D', { rarity: 'rare', blocked: [C!], action: 'Chaos Orb', actionCost: 1 }), node('G', { isGoal: true, rarity: 'rare', present: [L!, F!, C!] }),
      ],
      edges: [edge('S', 'A', 0.6), edge('S', 'B', 0.3), edge('S', 'D', 0.1), edge('A', 'G', 1), edge('B', 'G', 1), edge('D', 'S', 1)],
    } as EngineMarkovResult;
    render(<PlanMap m={two} levels={levelsOf(two)} steps={walkthrough(two, (n) => describeItem(n, 'A plain white base').replace(/#/g, 'X'), LADDER_CARDS)} caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t.replace('X', '(36–40)')] }}
      icons={() => null} money={(x) => `${x} ex`} estimate={false} cost={{ avg: 5 }} onOpen={() => undefined} onClose={() => undefined} />);
    for (const b of screen.getAllByRole('button', { name: /^Step \d\.\d:/ })) {
      expect(b.getAttribute('aria-label')).not.toMatch(/X/);
      fireEvent.click(b);
      const said = [...(await screen.findByText('Every result')).parentElement!.querySelectorAll('.pm-r-what')].map((x) => x.textContent);
      said.push(document.querySelector('.pm-d-have')!.textContent);
      expect(said.filter((x) => /X/.test(x))).toEqual([]);
      const missing: string[] = [], tr = makeTextTranslator(de, dePhrases, (x) => missing.push(x));
      for (const root of document.querySelectorAll('.pm-d-have, .pm-r-what')) for (const x of root.childNodes) tr.say(x.textContent ?? '');
      expect(missing).toEqual([]);
      fireEvent.click(b);
    }
  });

  it('says when more moves lie between a result and its step, in words the other languages have (2026-12-30)', async () => {
    const past = { ...m, nodes: [...m.nodes.slice(0, 2), node('B', { junkSuffixes: 1, junkPrefixes: 1, action: 'Regal' }), node('C', { rarity: 'rare', junkSuffixes: 2, action: 'Chaos' }), m.nodes[3]!], edges: [edge('S', 'A', 0.7), edge('S', 'B', 0.3), edge('A', 'S', 0.5), edge('A', 'G', 0.5), edge('B', 'C', 1), edge('C', 'A', 1)] } as EngineMarkovResult;
    render(<PlanMap m={past} levels={levelsOf(past)} steps={walkthrough(past, (n) => n.key, 2)} caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
      icons={() => null} money={(x) => `${x} ex`} estimate={false} cost={{ avg: 5 }} onOpen={() => undefined} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /^Step 1\.1:/ }));
    const link = await screen.findByRole('button', { name: '→ Regal Orb, then more moves, then step 1.2' });
    expect(makeTextTranslator(de, dePhrases).say(link.lastChild!.nodeValue!)).toMatch(/Hoheitliche Sphäre, dann weitere Züge, dann Schritt 1\.2/);
  });

  // Joined by hand, a move that holds " on " itself was read by words up to the wrong one, and half of the label stayed English (2026-12-31).
  it('says a step\'s label whole in the other languages where its move is a bone on the Mark', () => {
    const bone = 'Desecrate (on the Mark)', marked = { ...m, nodes: [nodes[0]!, node('A', { rarity: 'rare', junkSuffixes: 1, abyssMark: true, action: bone, actionCost: 1 }), ...nodes.slice(2)] };
    render(<PlanMap m={marked} levels={levelsOf(marked)} steps={walkthrough(marked, (n) => n.key, LADDER_CARDS)} caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
      icons={() => null} money={(x) => `${x} ex`} estimate={false} cost={{ avg: 5 }} onOpen={() => {}} onClose={() => {}} />);
    const label = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? '').find((x) => x.includes('Desecrate'));
    expect(label).toMatch(/^Step \d+\.\d+: Desecrate with a Preserved bone on the Mark of the Abyssal Lord on Rare · Mark of the Abyssal Lord, and one suffix/);
    expect(leftEnglish([label!])).toEqual([]);
  });

  it('zooms with its buttons', async () => {
    draw({ avg: 5 });
    const before = Number(document.querySelector('.pm-zv')!.textContent.replace('%', ''));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(Number(document.querySelector('.pm-zv')!.textContent.replace('%', ''))).toBeGreaterThan(before));
  });
});
