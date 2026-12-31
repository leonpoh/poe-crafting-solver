import { useState } from 'react';
import { beforeAll, describe, it, expect, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import type { ItemLook } from './StateStrip.tsx';
import { levelsOf, walkOf, walkthrough, LADDER_CARDS } from './words.ts';
import { START_OVER } from '../lib/stateWords.ts';
import { LevelLadder } from './LevelLadder.tsx';
import { ClearFirst, WholeKept } from './ladderContext.ts';
import { gotoCard } from '../overlay/overlayEvents.ts';
import { NONE_CROSSED, UnwantedWords, type CrossedOut } from './unwantedWords.ts';
import { FLAG_JUNK_SUFFIX, FLAG_NONE, encodeState, withBlockedLow, withFlagLow } from '../../packages/optimizer/src/markovState.ts';
import type { FinishOf } from './realFinish.ts';
import { RecipeLayout } from './RecipeLayout.tsx';
import { forgetAll, sayPage } from './GameTextLayer.tsx';
import { makeTextTranslator } from '../lib/gameText.ts';
import de from '../../data/i18n/game/de.json';
import dePhrases from '../../data/i18n/phrases/de.json';

/** What a start over does on an item bought for the part (BuyInstead.tsx): null, as there is none, unless a test says so. */
const buyAgain = vi.hoisted(() => vi.fn<() => (() => void) | null>(() => null));
vi.mock('./BuyInstead.tsx', async (orig) => ({ ...(await orig<typeof import('./BuyInstead.tsx')>()), useBuyAgain: buyAgain }));

const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'magic',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const edge = (from: string, to: string, prob: number, action = 'x'): EnginePolicyEdge =>
  ({ from, to, prob, action, regress: false });

// A white base aiming for one mod: a Transmute that mostly lands junk (card 1.2), an Augment after it that
// mostly lands a second junk (card 1.3), then a Regal. Three cards in one level, each leading to the next.
const life = { text: '+# to maximum Life', tier: 1, type: 'prefix' } as never;
const nodes = [
  node('S', { isStart: true, rarity: 'normal', action: 'Orb of Transmutation', actionCost: 1 }),
  node('A', { junkSuffixes: 1, action: 'Orb of Augmentation', actionCost: 1 }),
  node('B', { junkSuffixes: 1, junkPrefixes: 1, action: 'Regal Orb', actionCost: 1 }),
  node('G', { isGoal: true, rarity: 'rare', present: [life] }),
];
const edges = [
  edge('S', 'A', 0.7), edge('S', 'G', 0.3),
  edge('A', 'B', 0.6), edge('A', 'G', 0.4),
  edge('B', 'G', 0.5), edge('B', 'S', 0.5),
];
const m = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes, edges } as unknown as EngineMarkovResult;

function draw() {
  const describe = (n: EnginePolicyNode) => n.key;
  return render(
    <LevelLadder levels={levelsOf(m)} steps={walkthrough(m, describe, LADDER_CARDS)} goal={nodes[3]}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
      icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
  );
}

/** The cards on the page, by their numbers: read off the card's id, as one card at a time the number is only in its heading. */
const shown = () => [...document.querySelectorAll('.fl-step')].map((x) => /(\d+-\d+)$/.exec(x.id)?.[1]?.replace('-', '.'));
const back = () => screen.getAllByRole('button', { name: '← Back' })[0]!;
const forward = () => screen.getAllByRole('button', { name: 'Forward →' })[0]!;

// jsdom lays nothing out and has no scrollIntoView; the jump to a card only needs it to exist.
beforeAll(() => { Element.prototype.scrollIntoView = () => {}; });

describe('the plan, one step card at a time', () => {
  it('draws only the card you are on, and Back and Forward walk the cards you visited', async () => {
    draw();
    expect(shown()).toEqual(['1.1']);
    expect(back()).toBeDisabled();
    expect(forward()).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '1.2' }));
    await waitFor(() => expect(shown()).toEqual(['1.2']));
    fireEvent.click(screen.getByRole('button', { name: '1.3' }));
    await waitFor(() => expect(shown()).toEqual(['1.3']));
    expect(forward()).toBeDisabled();

    fireEvent.click(back());
    await waitFor(() => expect(shown()).toEqual(['1.2']));
    expect(forward()).toBeEnabled();
    fireEvent.click(forward());
    await waitFor(() => expect(shown()).toEqual(['1.3']));

    // The path lists every card visited; a card in it goes straight back there.
    const path = screen.getByRole('list', { name: 'Your path' });
    fireEvent.click(path.querySelectorAll('button')[0]!);
    await waitFor(() => expect(shown()).toEqual(['1.1']));
  });

  it('a step 2 that starts over has a button back to the plan’s first card, and never says the item is lost for good (2026-12-29)', () => {
    // Step 2 drawn from where step 1 ended: its start over lands on the item step 1 makes (`isRestart`), not on a base.
    const held = [
      node('H', { isStart: true, rarity: 'rare', junkSuffixes: 1, action: 'Exalted Orb', actionCost: 1 }),
      node('R', { isRestart: true, rarity: 'rare' }),
      nodes[3]!,
    ];
    const two = { ...m, nodes: held, edges: [edge('H', 'G', 0.4), edge('H', 'R', 0.6)] } as unknown as EngineMarkovResult;
    const ladder = (redo?: string) => render(
      <LevelLadder levels={levelsOf(two)} steps={walkthrough(two, (n) => n.key, LADDER_CARDS)} goal={nodes[3]} stage={1}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t] }} redo={redo}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    const { unmount } = ladder('redo part 1 on a new base');
    const card = document.querySelector('.fl-over-card')!;
    expect(card).toHaveTextContent('Starting over is cheaper than fixing this item. Take a new white Ruby Ring.');
    expect(card).not.toHaveTextContent(/can’t reach|A plain white base/);
    let restarted = 0;
    const on = () => { restarted++; };
    window.addEventListener('plan:restart', on);
    fireEvent.click(within(card as HTMLElement).getByRole('button', { name: /Start over at 1\.1/ }));
    expect(restarted).toBe(1);
    window.removeEventListener('plan:restart', on);
    unmount();
    // Anything but a white base is said as what it is.
    const again = ladder('buy another base and redo part 1');
    expect(document.querySelector('.fl-over-card')).toHaveTextContent('Buy another base and redo part 1.');
    expect(document.querySelector('.fl-over-card')).not.toHaveTextContent(/white|1\.1/);
    again.unmount();
    // A pasted item has no first part on the page: its new base is a craft of its own, picked in the form.
    ladder();
    expect(document.body).toHaveTextContent('Start over on a new white base. For its plan, choose A plain white base at the top of the page.');
  });

  it('a result that takes one more orb before a start over shows what landed and names that orb (2026-12-30)', () => {
    // A bone's rarest result: a low Attack Speed on an item the plan still tries a Chaos Orb on. Its item has no card, past the cap.
    const crit = { text: '+#% to Critical Damage Bonus', tier: 1, type: 'suffix' } as never, speed = { text: '#% increased Attack Speed', tier: 5, type: 'suffix' } as never;
    const goal = node('G', { isGoal: true, rarity: 'rare', present: [life, crit] });
    const held = [
      node('H', { isStart: true, rarity: 'rare', present: [crit], action: 'Exalted Orb', actionCost: 1 }),
      node('C', { rarity: 'rare', present: [crit], blocked: [speed], action: 'Chaos Orb', actionCost: 1 }),
      node('R', { isRestart: true, rarity: 'rare' }), goal,
    ];
    const two = { ...m, nodes: held, edges: [edge('H', 'G', 0.9), edge('H', 'C', 0.1), edge('C', 'R', 0.6), edge('C', 'H', 0.4)] } as unknown as EngineMarkovResult;
    render(<LevelLadder levels={levelsOf(two)} steps={walkthrough(two, (n) => n.key, 1)} goal={goal} stage={1}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t] }} redo="redo part 1 on a new base"
      icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    const out = [...document.querySelectorAll<HTMLElement>('.fl-out')].find((x) => /Chaos Orb/.test(x.textContent ?? ''))!;
    expect(out).toHaveTextContent('Next, use Chaos Orb, then start over on a new base');
    expect(out).toHaveTextContent('Attack Speed');
    expect(out.querySelector('.mc-new')).not.toBeNull();
    // From an item bought for this part, a start over buys another: the orb still comes first (2026-12-30).
    cleanup();
    buyAgain.mockReturnValue(() => undefined);
    try {
      render(<LevelLadder levels={levelsOf(two)} steps={walkthrough(two, (n) => n.key, 1)} goal={goal} stage={1}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t] }} redo="redo part 1 on a new base"
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
      expect([...document.querySelectorAll('.fl-next')].map((x) => x.textContent)).toContain('Next, use Chaos Orb, then buy another');
    } finally { buyAgain.mockReturnValue(null); }
  });

  it('gives every result of the card on screen a card of its own past the cap, never the card several moves on (2026-12-30)', () => {
    // A bone on the Mark leaves a desecrated junk prefix, which the Omen of Light then takes off: "Next, use Desecrate, then go to"
    // the card after that one drew the item without it, and no card said what took it off (a player's report).
    const goal = node('G', { isGoal: true, rarity: 'rare', present: [life] });
    const plan = { ...m, nodes: [
      node('S', { isStart: true, rarity: 'rare', junkPrefixes: 2, action: 'Essence of the Abyss', actionCost: 1 }),
      node('M', { rarity: 'rare', junkPrefixes: 1, abyssMark: true as const, action: 'Desecrate (Preserved Rib)', actionCost: 1 } as never),
      node('D', { rarity: 'rare', junkPrefixes: 2, desecratedJunk: 'prefix', action: 'Annul + Omen of Light', actionCost: 1 } as never),
      node('E', { rarity: 'rare', junkPrefixes: 1, action: 'Exalted Orb', actionCost: 1 }), goal,
    ], edges: [edge('S', 'M', 1), edge('M', 'D', 1), edge('D', 'E', 1), edge('E', 'G', 0.5), edge('E', 'S', 0.5)] } as unknown as EngineMarkovResult;
    const Page = () => {
      const [walk] = useState(() => walkOf(plan, (n) => n.key, 1));
      const [, again] = useState(0);
      return <LevelLadder levels={levelsOf(plan)} steps={walk.steps()} onNeed={(keys) => { if (walk.add(keys)) again((n) => n + 1); }} goal={goal}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ancestral Tiara', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />;
    };
    render(<Page />);
    const go = (no: string) => fireEvent.click(within(document.querySelector<HTMLElement>('.fl-out')!).getByRole('button', { name: no }));
    const next = () => document.querySelector('.fl-next')!.textContent;
    expect(shown()).toEqual(['1.1']);
    expect(next()).toMatch(/^Next: Desecrate.* 1\.2$/);
    go('1.2');
    expect(shown()).toEqual(['1.2']);
    expect(document.querySelector('.fl-from')).toHaveTextContent('Mark of the Abyssal Lord');
    expect(document.querySelector('.fl-out .mc-desecrated')).not.toBeNull();
    go('1.3');
    // The card that takes the desecrated mod off, with it still on.
    expect(document.querySelector('.fl-from .mc-desecrated')).not.toBeNull();
    expect(document.querySelector('.fl-orb')).toHaveTextContent('Omen of Light');
    go('1.4');
    expect(document.querySelector('.fl-from .mc-desecrated')).toBeNull();
    // The path walked stays: Back goes through every one of them.
    fireEvent.click(back());
    expect(shown()).toEqual(['1.3']);
    // Every card at once, past the cap: the moves no card shows are said.
    cleanup();
    render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, 1)} goal={goal}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ancestral Tiara', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    expect(next()).toMatch(/^Next, use Desecrate.*, then more moves, then done!/);
  });

  it('names the card, never "the same orb", after another orb in between (2026-12-30)', () => {
    // Every card at once, past the cap: "Remove a mod with an Orb of Annulment, then use the same orb again", of a card that plays an Exalted Orb.
    const plan = { ...m, nodes: [
      node('S', { isStart: true, rarity: 'rare', action: 'Exalted Orb', actionCost: 1 }),
      node('M', { rarity: 'rare', junkPrefixes: 1, action: 'Orb of Annulment', actionCost: 1 }), node('G', { isGoal: true, rarity: 'rare', present: [life] }),
    ], edges: [edge('S', 'M', 0.7), edge('S', 'G', 0.3), edge('M', 'S', 1)] } as unknown as EngineMarkovResult;
    render(<WholeKept.Provider value={{ get: () => true, set: () => undefined }}><LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, 1)}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ancestral Tiara', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} /></WholeKept.Provider>);
    expect([...document.querySelectorAll('.fl-next')].map((x) => x.textContent)).toContain('Remove a mod with an Orb of Annulment, then go to 1.1');
  });

  it('makes the card of an item past the cap that the overlay read (2026-12-30)', () => {
    // The strip said "Your item is on this card" over the card before, which draws another item and another orb.
    const plan = { ...m, nodes: [
      node('S', { isStart: true, rarity: 'rare', junkPrefixes: 2, action: 'Orb of Annulment', actionCost: 1 }),
      node('M', { rarity: 'rare', junkPrefixes: 1, action: 'Exalted Orb', actionCost: 1 }),
      node('D', { rarity: 'rare', junkSuffixes: 3, action: 'Chaos Orb', actionCost: 1 }), node('G', { isGoal: true, rarity: 'rare', present: [life] }),
    ], edges: [edge('S', 'M', 1), edge('M', 'D', 0.5), edge('M', 'G', 0.5), edge('D', 'S', 1)] } as unknown as EngineMarkovResult;
    const Page = () => {
      const [walk] = useState(() => walkOf(plan, (n) => n.key, 1));
      const [, again] = useState(0);
      return <LevelLadder levels={levelsOf(plan)} steps={walk.steps()} onNeed={(keys) => { if (walk.add(keys)) again((n) => n + 1); }}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ancestral Tiara', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />;
    };
    render(<Page />);
    act(() => gotoCard({ stage: 0, plan: 0, key: 'D', goal: false }));
    expect(document.querySelector('.fl-orb')).toHaveTextContent('Chaos Orb');
    expect(document.querySelectorAll('.fl-from .mc-junk')).toHaveLength(3);
    // The cards numbered before keep their numbers, and Back goes to the one the player was on.
    fireEvent.click(back());
    expect(shown()).toEqual(['1.1']);
    expect(document.querySelector('.fl-orb')).toHaveTextContent('Orb of Annulment');
  });

  it('reads a start over after an orb used with an omen (2026-12-30)', () => {
    // Past the cap of cards. It read "Use the same orb again", for a comma in the omen's words.
    const crit = { text: '+#% to Critical Damage Bonus', tier: 1, type: 'suffix' } as never;
    const goal = node('G', { isGoal: true, rarity: 'rare', present: [life, crit] });
    const held = [
      node('H', { isStart: true, rarity: 'rare', present: [crit], action: 'Chaos Orb', actionCost: 1 }),
      node('C', { rarity: 'rare', present: [crit], junkSuffixes: 1, action: 'Exalt (Sinistral)', actionCost: 1 }),
      node('R', { isRestart: true, rarity: 'rare' }), goal,
    ];
    const two = { ...m, nodes: held, edges: [edge('H', 'G', 0.9), edge('H', 'C', 0.1), edge('C', 'R', 0.6), edge('C', 'H', 0.4)] } as unknown as EngineMarkovResult;
    render(<LevelLadder levels={levelsOf(two)} steps={walkthrough(two, (n) => n.key, 1)} goal={goal} stage={1}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t] }} redo="redo part 1 on a new base"
      icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    const says = [...document.querySelectorAll<HTMLElement>('.fl-next')].map((x) => x.textContent).join(' ');
    expect(says).toContain('Next, use Exalted Orb + Omen of Sinistral Exaltation, then start over on a new base');
    expect(says).not.toMatch(/same orb again/i);
  });

  it('links an item past the cap of cards to the card that draws it (2026-12-30)', () => {
    // It read "Next, use Chaos Orb, then ..." beside a card holding that very item: only how low the junk sits, which no card draws, differs.
    const crit = { text: '+#% to Critical Damage Bonus', tier: 1, type: 'suffix' } as never;
    const goal = node('G', { isGoal: true, rarity: 'rare', present: [life, crit] });
    const held = [
      node('H', { isStart: true, rarity: 'rare', present: [crit], action: 'Exalted Orb', actionCost: 1 }),
      node('A', { rarity: 'rare', present: [crit], junkPrefixes: 1, action: 'Chaos Orb', actionCost: 1 }),
      node('B', { rarity: 'rare', present: [crit], junkPrefixes: 1, lowJunk: { lines: [70], under: [{ level: 70, prefixes: 1, suffixes: 0 }] } as never, action: 'Chaos Orb', actionCost: 1 }), goal,
    ];
    const two = { ...m, nodes: held, edges: [edge('H', 'G', 0.3), edge('H', 'A', 0.5), edge('H', 'B', 0.2), edge('A', 'G', 0.2), edge('A', 'H', 0.8), edge('B', 'H', 1)] } as unknown as EngineMarkovResult;
    const steps = walkthrough(two, (n) => n.key, 2);
    expect(steps).toHaveLength(2);
    expect([...steps[0]!.otherwise.map((o) => o.then), steps[0]!.next].join(' ')).toMatch(/Chaos Orb, then/);
    render(<LevelLadder levels={levelsOf(two)} steps={steps} goal={goal} stage={1}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t] }}
      icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    const says = [...document.querySelectorAll<HTMLElement>('.fl-next')].map((x) => x.textContent).join(' ');
    expect(says).not.toMatch(/Next, use Chaos Orb/);
    expect(says).toMatch(/Next: Chaos Orb 2\.2/);
  });

  it('a first part on a base bought already fractured starts over at the card that clears it, not at its own first step (2026-12-29)', () => {
    const held = [node('H', { isStart: true, rarity: 'rare', junkSuffixes: 1, action: 'Exalted Orb', actionCost: 1 }), node('R', { rarity: 'rare', junkPrefixes: 3, action: START_OVER }), nodes[3]!];
    const one = { ...m, nodes: held, edges: [edge('H', 'G', 0.4), edge('H', 'R', 0.6)] } as unknown as EngineMarkovResult;
    const ladder = (clears: number) => render(
      <ClearFirst.Provider value={clears}>
        <LevelLadder levels={levelsOf(one)} steps={walkthrough(one, (n) => n.key, LADDER_CARDS)} goal={nodes[3]} stage={0}
          caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t] }} redo="buy another base"
          icons={() => null} money={(x) => `${x} ex`} estimate={false} />
      </ClearFirst.Provider>,
    );
    let restarted = 0;
    const on = () => { restarted++; };
    window.addEventListener('plan:restart', on);
    const { unmount } = ladder(3);
    const card = document.querySelector<HTMLElement>('.fl-over-card')!;
    expect(card).toHaveTextContent('Buy another base.');
    fireEvent.click(within(card).getByRole('button', { name: /Start over on a new base/ }));
    expect(restarted).toBe(1);
    window.removeEventListener('plan:restart', on);
    unmount();
    // Nothing to clear: that part's own first step is where a new base starts.
    ladder(0);
    expect(document.querySelector('.fl-over-card')).toHaveTextContent('Back to the start');
  });

  /** One Rare whose only move finishes the item, drawn with what the solved table says of that finish (or without). */
  const last = (o: Partial<EnginePolicyNode>, finish?: Partial<EnginePolicyNode>, flux?: string, ends?: Partial<EnginePolicyNode>) => {
    const from = node('H', { isStart: true, rarity: 'rare', actionCost: 1, ...o });
    const plan = { ...m, nodes: [from, nodes[3]!], edges: [edge('H', 'G', 1, o.action)] } as unknown as EngineMarkovResult;
    const real = finish && node('F', { isGoal: true, rarity: 'rare', ...finish });
    render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={nodes[3]}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false}
      finishOf={() => (real ? [{ share: 1, key: 'F', node: real, finished: ends ? { ...real, ...ends } : real, ...(flux ? { flux } : {}) }] : [])} />);
    return [...document.querySelector('li.fl-out')!.querySelectorAll('.mc-mods > li')].filter((l) => /mc-(want|junk|low)\b/.test(l.className))
      .map((l) => `${l.classList.contains('mc-added') ? '+' : l.classList.contains('mc-removed') ? '-' : '='}${l.textContent?.replace(/new$|removed$/, '')}`);
  };
  it('the move that ends a part draws a low roll and other junk as one result, for both draw as "Junk suffix" (2026-12-29)', () => {
    const from = node('H', { isStart: true, rarity: 'rare', actionCost: 1, action: 'Regal' });
    const plan = { ...m, nodes: [from, nodes[3]!], edges: [edge('H', 'G', 1, 'Regal')] } as unknown as EngineMarkovResult;
    const fin = (key: string, share: number, o: Partial<EnginePolicyNode>) => { const n = node(key, { isGoal: true, rarity: 'rare', ...o }); return { share, key, node: n, finished: n }; };
    render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={nodes[3]} more
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false}
      finishOf={() => [fin('A', 0.6, { junkSuffixes: 1 }), fin('B', 0.25, { blocked: [{ text: '+#% to Cold Resistance', type: 'suffix' } as never] }), fin('C', 0.15, { junkPrefixes: 1 })]} />);
    expect([...document.querySelectorAll('li.fl-out')].map((o) => [/^[\d.]+%/.exec(o.querySelector('.fl-pct')?.textContent ?? '')?.[0], o.querySelector('.mc-junk')?.textContent?.replace(/new$/, '')]))
      .toEqual([['85%', 'SJunk suffix'], ['15%', 'PJunk prefix']]);
  });

  it('part 0 draws the prefix and the suffix an Annulment can take off as two results, and one roll as one (2026-12-30)', () => {
    const draw0 = (o: Partial<EnginePolicyNode>) => {
      const from = node('H', { isStart: true, actionCost: 1, ...o });
      const plan = { ...m, nodes: [from, nodes[3]!], edges: [edge('H', 'G', 1, o.action)] } as unknown as EngineMarkovResult;
      const fin = (key: string, share: number, jp: number, js: number) => { const n = node(key, { isGoal: true, rarity: 'rare', present: [life], junkPrefixes: jp, junkSuffixes: js }); return { share, key, wanted: 1, node: n, finished: n }; };
      const { unmount } = render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={nodes[3]} more
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t], lockIn: { mod: '+X to maximum Life', success: 0.25 } }} icons={() => null} money={(x) => `${x} ex`} estimate={false}
        finishOf={() => [fin('A', 0.6, 1, 2), fin('B', 0.4, 0, 3)]} />);
      const got = [...document.querySelectorAll('li.fl-out')].filter((x) => /Roll done/.test(x.textContent ?? ''))
        .map((x) => [/^[\d.]+%/.exec(x.querySelector('.fl-pct')?.textContent ?? '')?.[0], x.querySelector('.mc-removed')?.textContent?.replace(/removed$/, '')]);
      unmount();
      return got;
    };
    expect(draw0({ rarity: 'rare', action: 'Annul', present: [life], junkPrefixes: 1, junkSuffixes: 3 })).toEqual([['60%', 'SJunk suffix'], ['40%', 'PJunk prefix']]);
    // What an Alchemy leaves beside the mod changes nothing.
    expect(draw0({ rarity: 'normal', action: 'Alchemy' }).map((x) => x[0])).toEqual(['100%']);
  });

  // Step 0 takes an item with any three other mods since 2026-12-30: most rolls then end on a full one, and the whole plan and the
  // recipe went from the roll to the Fracturing Orb with no word of the Exalted Orbs the other rolls need first.
  it('part 0 lists the top-up where only some of the rolls need it', () => {
    const plan = { ...m, nodes: [node('H', { isStart: true, actionCost: 1, rarity: 'normal', action: 'Alchemy' }), nodes[3]!], edges: [edge('H', 'G', 1, 'Alchemy')] } as unknown as EngineMarkovResult;
    const fin = (key: string, share: number, jp: number, js: number) => { const n = node(key, { isGoal: true, rarity: 'rare', present: [life], junkPrefixes: jp, junkSuffixes: js }); return { share, key, wanted: 1, node: n, finished: n }; };
    const drawn = (fins: ReturnType<typeof fin>[]) => {
      const { unmount } = render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={nodes[3]} more
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t], lockIn: { mod: '+X to maximum Life', success: 0.25 } }} icons={() => null} money={(x) => `${x} ex`} estimate={false} finishOf={() => fins} />);
      fireEvent.click(screen.getByRole('button', { name: 'Show the whole plan' }));
      const got = [...document.querySelectorAll('.lv-lock .fl-orb b')].map((x) => x.textContent);
      fireEvent.click(screen.getByRole('button', { name: 'Show one step at a time' }));
      unmount();
      return got;
    };
    expect(drawn([fin('A', 0.6, 1, 2), fin('B', 0.4, 0, 1)])).toEqual(['Exalted Orbs until it has 4 mods (0–2)', 'Fracturing Orb', '3 Orbs of Annulment']);
    expect(drawn([fin('A', 1, 1, 2)])).toEqual(['Fracturing Orb', '3 Orbs of Annulment']);
  });

  const cold = { text: '+#% to Cold Resistance', type: 'suffix' } as never;
  const fire = { text: '+#% to Fire Resistance', type: 'suffix' } as never;

  it('a finish that needs a Flux draws the item as it is and says to use it; the finished item holds the rest of its mods (2026-12-29)', () => {
    const drawn = last({ action: 'Annul', present: [life, cold], junkPrefixes: 2 }, { present: [life, cold], junkPrefixes: 1 }, 'Blazing Flux', { present: [life, fire] });
    expect(drawn.filter((l) => l.startsWith('+'))).toEqual([]);
    expect(drawn.filter((l) => l.startsWith('-'))).toEqual(['-PJunk prefix']);
    expect(document.querySelector('.fl-next')).toHaveTextContent('Next, use Blazing Flux, then done!');
    fireEvent.click(screen.getByRole('button', { name: 'See your finished item' }));
    expect(document.querySelector('.lv-done')).toHaveTextContent('Fire Resistance');
    expect(document.querySelector('.lv-done')).toHaveTextContent('Free slots: 1 prefix, 2 suffixes');
  });

  it('an Orb of Alchemy takes every old mod off and adds four (2026-12-29)', () => {
    const drawn = last({ rarity: 'magic', action: 'Alchemy', junkSuffixes: 1 }, { present: [life], junkPrefixes: 1, junkSuffixes: 2 });
    expect(drawn.filter((l) => l.startsWith('+'))).toHaveLength(4);
    expect(drawn.filter((l) => l.startsWith('-'))).toEqual(['-SJunk suffix']);
    expect(drawn.filter((l) => l.startsWith('='))).toEqual([]);
  });

  it('a mod in the way that a Fracturing Orb locked is drawn fractured, and so is a low roll (2026-12-29)', () => {
    last({ action: 'Exalt', present: [], obstacles: [cold], junkSuffixes: 1, fracturedTarget: '+#% to Cold Resistance' });
    const from = [...document.querySelectorAll('.fl-from .mc-mods > li.mc-junk')];
    expect(from.map((l) => l.classList.contains('mc-fractured'))).toEqual([true, false]);
    cleanup();
    last({ action: 'Exalt', blocked: [fire], junkSuffixes: 1, fracturedTarget: '+#% to Fire Resistance' });
    expect(document.querySelector('.fl-from .mc-low')).toHaveClass('mc-fractured');
  });

  it('a result that leads to a card you were on goes back to it on the path, not to a copy at the end (2026-12-27)', () => {
    // 1.1, then 1.2, whose miss leads to 1.3, whose miss leads to 1.2 again.
    const loop = { ...m, edges: [...edges.filter((e) => !(e.from === 'B' && e.to === 'S')), edge('B', 'A', 0.3), edge('B', 'S', 0.2)] } as unknown as EngineMarkovResult;
    render(
      <LevelLadder levels={levelsOf(loop)} steps={walkthrough(loop, (n) => n.key, LADDER_CARDS)} goal={nodes[3]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    const path = () => [...screen.getByRole('list', { name: 'Your path' }).querySelectorAll('button')].map((b) => `${b.textContent}${b.getAttribute('aria-current') ? '*' : ''}`);
    const link = (to: string) => fireEvent.click([...document.querySelectorAll('.fl-out button.sc-link')].find((b) => b.textContent === to)!);
    link('1.2'); link('1.3');
    expect(path()).toEqual(['1.1', '1.2', '1.3*']);
    link('1.2');
    expect(shown()).toEqual(['1.2']);
    expect(path()).toEqual(['1.1', '1.2*', '1.3']);
    link('1.3'); link('1.2');
    expect(path()).toEqual(['1.1', '1.2*', '1.3']);
    fireEvent.click(back());
    expect(shown()).toEqual(['1.1']);
    // A start over goes back to the first card the same way.
    link('1.2'); link('1.3');
    fireEvent.click(screen.getByRole('button', { name: /Start over at 1\.1/ }));
    expect(path()[0]).toBe('1.1*');
    expect(path().filter((p) => p.startsWith('1.1'))).toHaveLength(1);
  });

  it('keeps every outcome of the card on screen, and the finished item only once you reach it', async () => {
    draw();
    expect(document.querySelectorAll('.fl-step .fl-out:not(.fl-rest)')).toHaveLength(2);
    expect(document.querySelector('.lv-done')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See your finished item' }));
    await waitFor(() => expect(document.querySelector('.lv-done')).not.toBeNull());
    expect(shown()).toEqual([]);
    fireEvent.click(back());
    await waitFor(() => expect(shown()).toEqual(['1.1']));
  });

  it('draws every card behind "Show the whole plan"', async () => {
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole plan' }));
    await waitFor(() => expect(shown()).toEqual(['1.1', '1.2', '1.3']));
    expect(document.querySelector('.lv-done')).not.toBeNull();
  });
});

const speed = { text: '#% increased Movement Speed', tier: 1, type: 'prefix' } as never;
// Two goals: a white base (1.1) whose Transmute mostly lands junk (1.2), and a Magic item with the wanted mod
// whose Regal can lose it (a stand-in for an Annulment taking a wanted mod off). That loss leaves the junk item
// of card 1.2, not the white base of 1.1: the link must land on 1.2.
const nodes2 = [
  node('S', { isStart: true, rarity: 'normal', action: 'Orb of Transmutation', actionCost: 1 }),
  node('J', { junkSuffixes: 1, action: 'Orb of Augmentation', actionCost: 1 }),
  node('W', { present: [life], action: 'Regal Orb', actionCost: 1 }),
  node('G', { isGoal: true, rarity: 'rare', present: [life, speed] }),
];
const edges2 = [
  edge('S', 'J', 0.6), edge('S', 'W', 0.4),
  edge('J', 'W', 0.5), edge('J', 'S', 0.5),
  edge('W', 'G', 0.5), edge('W', 'J', 0.5),
];
const m2 = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: nodes2, edges: edges2 } as unknown as EngineMarkovResult;

describe('a result that leads into another goal', () => {
  it('links to the card holding that item, not the goal’s first card', async () => {
    render(
      <LevelLadder levels={levelsOf(m2)} steps={walkthrough(m2, (n) => n.key, LADDER_CARDS)} goal={nodes2[3]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    // 1.1, then on to card 2.1 (the Magic item with the mod).
    fireEvent.click(screen.getByRole('button', { name: '2.1' }));
    await waitFor(() => expect(shown()).toEqual(['2.1']));
    // Losing the mod takes every wanted mod off: the item in hand is card 1.2's, and the line says so.
    const back = screen.getByRole('button', { name: '1.2' });
    expect(back.closest('.fl-next')?.textContent).toBe('Start over with this item: go to 1.2');
    // That result's item shows the mod the roll took off, struck through; the item in hand tags it with its tier.
    expect(back.closest('.fl-out')?.querySelector('.mc-removed')?.textContent).toBe('P1+X to maximum Liferemoved');
    expect(document.querySelector('.fl-from .mc-want .mc-tag')?.textContent).toBe('P1');
    fireEvent.click(back);
    await waitFor(() => expect(shown()).toEqual(['1.2']));
  });
});

// A Rare holding a low Life among two junk prefixes: the Chaos Orb finishes it, or takes the low Life off and lands a
// third junk prefix, which the plan gives up on. That result names Life, and Life did not land.
const lowNodes = [
  node('S', { isStart: true, rarity: 'rare', blocked: [life], junkPrefixes: 2, action: 'Chaos Orb', actionCost: 1 }),
  node('J', { rarity: 'rare', junkPrefixes: 3, action: START_OVER }),
  node('G', { isGoal: true, rarity: 'rare', present: [life] }),
];
const lowM = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: lowNodes, edges: [edge('S', 'G', 0.4), edge('S', 'J', 0.6)] } as unknown as EngineMarkovResult;

describe('a result that takes a wanted mod\'s low roll off', () => {
  it('is not read as that mod landing, nor as the roll that filled the side', () => {
    render(
      <LevelLadder levels={levelsOf(lowM)} steps={walkthrough(lowM, (n) => n.key, LADDER_CARDS)} goal={lowNodes[2]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    const over = document.querySelector('.fl-over-why')!;
    // The prefixes were as full before it, so "no slot left" is not what this roll did (2026-12-29).
    expect(over.textContent).toBe('Set this item aside and take a new white Bladed Shoes.');
    expect(over.closest('.fl-out')!.querySelectorAll('.mc-prefix')).toHaveLength(3 + 1); // three junk, and the low Life struck out
  });
});

describe('a split craft\'s first step', () => {
  it('calls the other side\'s mods "for part 2", never junk', () => {
    render(
      <LevelLadder levels={levelsOf(m)} steps={walkthrough(m, (n) => n.key, LADDER_CARDS)} goal={nodes[3]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t], later: 'suffix' }}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    // The words of each line, without the NEW mark a line the roll just added carries.
    const words = [...document.querySelectorAll('.fl-out .mc-suffix')].map((x) => (x.textContent ?? '').replace(/new$/, ''));
    expect(words.length).toBeGreaterThan(0);
    expect(words.every((t) => t === 'SSuffix, for part 2')).toBe(true);
  });
});

// Step 2 of a split craft, for the item step 1 (`m`, life first) can finish: the clean Rare (T), the one with step 1's
// junk on it (U: what card 1.3's Regal leaves), and the one with a fire resistance of yours on it as well (F).
const fire = { text: '+#% to Fire Resistance', tier: 1, type: 'suffix' } as never;
const nodes3 = [
  node('T', { isStart: true, rarity: 'rare', present: [life], action: 'Exalted Orb', actionCost: 1 }),
  node('U', { rarity: 'rare', present: [life], junkPrefixes: 1, junkSuffixes: 1, action: 'Orb of Annulment', actionCost: 1 }),
  node('F', { rarity: 'rare', present: [life, fire], junkPrefixes: 1, action: 'Exalted Orb', actionCost: 1 }),
  node('G2', { isGoal: true, rarity: 'rare', present: [life, fire, life] }),
];
const edges3 = [
  edge('T', 'U', 0.5), edge('T', 'F', 0.5),
  edge('U', 'F', 1),
  edge('F', 'G2', 1),
];
/** A card line's words and tag, without the "new" a result's added mod carries (MiniCard `mc-new`). */
const lineText = (x: Element): string => [...x.childNodes].filter((n) => !(n instanceof Element && n.classList.contains('mc-new'))).map((n) => n.textContent).join('');
const m3 = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: nodes3, edges: edges3 } as unknown as EngineMarkovResult;

describe('a craft by unwanted mods, with one of its okay mods desecrated', () => {
  it('draws one of the mods that read alike as desecrated, not both', () => {
    const okay = { text: 'Any okay suffix', type: 'suffix', okay: true };
    const held = [{ ...okay }, { ...okay }] as unknown as EnginePolicyNode['present'];
    const mo = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: [
      node('O', { isStart: true, rarity: 'rare', present: held, desecratedTarget: 'Any okay suffix', action: 'Exalted Orb', actionCost: 1 }),
      node('GO', { isGoal: true, rarity: 'rare', present: [...held, { ...okay }] as unknown as EnginePolicyNode['present'], desecratedTarget: 'Any okay suffix' }),
    ], edges: [edge('O', 'GO', 1)] } as unknown as EngineMarkovResult;
    render(<LevelLadder levels={levelsOf(mo)} steps={walkthrough(mo, (n) => n.key, LADDER_CARDS)} goal={mo.nodes[1]}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
      icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    expect(document.querySelectorAll('.fl-from .mc-want')).toHaveLength(2);
    expect(document.querySelectorAll('.fl-from .mc-want.mc-desecrated')).toHaveLength(1);
  });

  it('still aims for an okay mod when the item already holds one that reads the same', () => {
    const okay = { text: 'Any okay suffix', type: 'suffix', okay: true };
    const mo = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: [
      node('O', { isStart: true, rarity: 'rare', present: [okay] as never, action: 'Desecrate', actionCost: 1 }),
      node('GO', { isGoal: true, rarity: 'rare', present: [{ ...okay }, { ...okay }] as never }),
    ], edges: [edge('O', 'GO', 1)] } as unknown as EngineMarkovResult;
    render(<LevelLadder levels={levelsOf(mo)} steps={walkthrough(mo, (n) => n.key, LADDER_CARDS)} goal={mo.nodes[1]}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
      icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    expect(document.body.textContent).toContain('Aims for Any okay suffix');
    // The one the bone added is the desecrated one, though the finished item no longer says so.
    expect(document.querySelectorAll('.fl-out .mc-want')).toHaveLength(2);
    expect(document.querySelectorAll('.fl-out .mc-want.mc-desecrated')).toHaveLength(1);
  });
});

describe('the end of step 1 leads into step 2', () => {
  function both() {
    const props = { caps: { prefixes: 3, suffixes: 3 }, icons: () => null, money: (x: number) => `${x} ex`, estimate: false } as const;
    return render(
      <>
        <LevelLadder {...props} stage={0} more levels={levelsOf(m)} steps={walkthrough(m, (n) => n.key, LADDER_CARDS)} goal={nodes[3]}
          look={{ base: 'Bladed Shoes', wanted: (t) => [t], later: 'suffix', laterMods: [{ text: '+X% to Fire Resistance', side: 'suffix' }] }} />
        <LevelLadder {...props} stage={1} idPrefix="two" levels={levelsOf(m3)} steps={walkthrough(m3, (n) => n.key, LADDER_CARDS)} goal={nodes3[3]}
          look={{ base: 'Bladed Shoes', wanted: (t) => [t] }} />
      </>,
    );
  }
  const stepTwo = () => document.querySelectorAll('ol.lv')[1]!.querySelector('.lv-one .fl-from')!;
  const wantedOn = (el: Element) => [...el.querySelectorAll('.mc-want')].map((x) => x.textContent).sort();
  const otherOn = (el: Element) => [...el.querySelectorAll('.mc-junk')].map((x) => x.textContent);

  it('opens the step 2 card for the item step 1 finished, junk and all, not step 2\'s first card', async () => {
    both();
    fireEvent.click(screen.getByRole('button', { name: '1.2' }));
    fireEvent.click(await screen.findByRole('button', { name: '1.3' }));
    // Card 1.3 holds a junk prefix and a suffix for step 2: its Regal finishes step 1 with both still on.
    const on = await screen.findByRole('button', { name: 'Go on to part 2' });
    fireEvent.click(on);
    await waitFor(() => expect(otherOn(stepTwo())).toEqual(['PJunk prefix', 'SJunk suffix']));
    expect(wantedOn(stepTwo())).toEqual(['P1+X to maximum Life']);
  });

  it('goes on with a mod of yours that landed "for part 2": the card holding it, not a junk one', async () => {
    both();
    fireEvent.click(screen.getByRole('button', { name: '1.2' }));
    fireEvent.click(await screen.findByRole('button', { name: '1.3' }));
    const yours = await screen.findByRole('button', { name: '+X% to Fire Resistance' });
    expect(yours.closest('.fl-yours')?.textContent).toMatch(/If the suffix marked “for part 2” is one you want/);
    fireEvent.click(yours);
    await waitFor(() => expect(wantedOn(stepTwo())).toEqual(['P1+X to maximum Life', 'S1+X% to Fire Resistance']));
    expect(otherOn(stepTwo())).toEqual(['PJunk prefix']);
  });

  // The button was two text nodes ("Go on to part " and "2"), so the translated page never matched the phrase and
  // left it in English (splitPhrases.test.ts, 2026-12-21).
  it('says "Go on to part 2" in the page\'s language', async () => {
    both();
    fireEvent.click(screen.getByRole('button', { name: '1.2' }));
    fireEvent.click(await screen.findByRole('button', { name: '1.3' }));
    const on = await screen.findByRole('button', { name: 'Go on to part 2' });
    const stop = sayPage(document.body, makeTextTranslator(de, dePhrases));
    try {
      expect(on.textContent).toBe('Weiter zu Teil 2');
    } finally {
      stop();
      forgetAll();
    }
  });
});

// Step 2 drawn from the item step 1 finished with a mod of yours (SimpleApp `fromEnding`, carry.ts `taking`): its
// start IS that item, though step 2 names the mod by its group ("+X% to Fire Resistance or …"), not by the words step
// 1's link used, so no card matches by words and the link opens the first card of the goal the item reaches.
const group = { text: '+#% to Fire Resistance or +#% to Cold Resistance', tier: 1, type: 'suffix' } as never;
const nodes5 = [
  node('V', { rarity: 'rare', present: [life], junkPrefixes: 1, junkSuffixes: 1, action: 'Orb of Annulment', actionCost: 1 }),
  node('S', { isStart: true, rarity: 'rare', present: [life, group], junkPrefixes: 1, action: 'Exalted Orb', actionCost: 1 }),
  node('G5', { isGoal: true, rarity: 'rare', present: [life, group, life] }),
];
const m5b = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: nodes5,
  edges: [edge('S', 'V', 0.5), edge('S', 'G5', 0.5), edge('V', 'S', 1)] } as unknown as EngineMarkovResult;

describe('going on with a mod of yours into a step 2 drawn from that item', () => {
  it('opens step 2\'s first card, the item itself, whatever words step 2 gives the mod (2026-12-17)', async () => {
    const props = { caps: { prefixes: 3, suffixes: 3 }, icons: () => null, money: (x: number) => `${x} ex`, estimate: false } as const;
    render(
      <>
        <LevelLadder {...props} stage={0} more levels={levelsOf(m)} steps={walkthrough(m, (n) => n.key, LADDER_CARDS)} goal={nodes[3]}
          look={{ base: 'Bladed Shoes', wanted: (t) => [t], later: 'suffix', laterMods: [{ text: '+X% to Fire Resistance', side: 'suffix' }] }} />
        <LevelLadder {...props} stage={1} idPrefix="two" levels={levelsOf(m5b)} steps={walkthrough(m5b, (n) => n.key, LADDER_CARDS)} goal={nodes5[2]}
          look={{ base: 'Bladed Shoes', wanted: (t) => [t] }} />
      </>,
    );
    const stepTwo = () => document.querySelectorAll('ol.lv')[1]!.querySelector('.lv-one')!;
    // Leave step 2 on another card first (3.2, a junk suffix more): the link must move it back to the item.
    fireEvent.click(within(document.querySelectorAll('ol.lv')[1] as HTMLElement).getByRole('button', { name: '3.2' }));
    await waitFor(() => expect(stepTwo().querySelectorAll('.fl-from .mc-junk').length).toBe(2));
    fireEvent.click(screen.getByRole('button', { name: '1.2' }));
    fireEvent.click(await screen.findByRole('button', { name: '1.3' }));
    fireEvent.click(await screen.findByRole('button', { name: '+X% to Fire Resistance' }));
    await waitFor(() => expect(stepTwo().querySelectorAll('.fl-from .mc-junk').length).toBe(1));
    expect(stepTwo().querySelector('.fl-from')!.textContent).toMatch(/Fire Resistance or/);
  });
});

describe('a finish a Flux completes', () => {
  it('draws the item with the resistance it holds, not that one and the one the Flux makes of it', () => {
    // The plan finishes on Cold Resistance and pays a Flux to make it Fire: the finished state names Fire.
    const cold = { text: '+#% to Cold Resistance', type: 'suffix' } as never;
    const ms = { text: '#% increased Movement Speed', tier: 1, type: 'prefix' } as never;
    const n4 = [
      node('C', { isStart: true, rarity: 'rare', present: [cold], action: 'Exalted Orb', actionCost: 1 }),
      node('G4', { isGoal: true, rarity: 'rare', present: [ms, fire] }),
    ];
    const m4 = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: n4, edges: [edge('C', 'G4', 1)] } as unknown as EngineMarkovResult;
    render(
      <LevelLadder levels={levelsOf(m4)} steps={walkthrough(m4, (n) => n.key, LADDER_CARDS)} goal={n4[1]} finishOf={() => [{ share: 1, key: 'F', node: { ...n4[1]!, present: [ms, cold] }, finished: n4[1]!, flux: 'Blazing Flux' }]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    const done = screen.getByRole('button', { name: 'See your finished item' }).closest('.fl-out')!;
    expect([...done.querySelectorAll('.mc-want')].map(lineText)).toEqual(['P1X% increased Movement Speed', 'S+X% to Cold Resistance']);
  });
});

describe('a rolled mod and an essence\'s copy of it on one item', () => {
  // Fire, a rolled Cold (tier 3) and a Greater Essence's Cold: the game lets a crafted mod sit beside a rolled one of its family.
  const fire3 = { text: '+#% to Fire Resistance', tier: 3, type: 'suffix' } as never;
  const cold3 = { text: '+#% to Cold Resistance', tier: 3, type: 'suffix' } as never;
  const coldE = { text: '+#% to Cold Resistance', tier: 1, type: 'suffix', essence: true } as never;
  const light3 = { text: '+#% to Lightning Resistance', tier: 3, type: 'suffix' } as never;
  const n5 = [
    node('H', { isStart: true, rarity: 'rare', present: [fire3, cold3, coldE], junkPrefixes: 1, action: 'Chaos Orb', actionCost: 1 }),
    node('G5', { isGoal: true, rarity: 'rare', present: [fire3, cold3, light3] }),
  ];
  const m5 = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: n5, edges: [edge('H', 'G5', 0.5), edge('H', 'H', 0.5)] } as unknown as EngineMarkovResult;
  const draw5 = () => render(
    <LevelLadder levels={levelsOf(m5)} steps={walkthrough(m5, (n) => n.key, LADDER_CARDS)} goal={n5[1]}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
      icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
  );

  it('counts the rolled one as the mod asked for and the essence\'s copy as junk, as the next part does (2026-12-29)', () => {
    draw5();
    const lines = (k: string) => [...document.querySelectorAll(`.fl-from .mc-${k}`)].map((x) => x.textContent);
    expect(lines('want')).toEqual(['S3+X% to Fire Resistance', 'S3+X% to Cold Resistance']);
    // Named: beside plain junk it read as the item of another card, one that an Annulment can leave without the mod.
    expect(lines('junk')).toEqual(['PJunk prefix', 'SJunk: second +X% to Cold Resistance']);
  });

  it('a Chaos Orb that finishes by swapping the spare copy for Lightning draws three suffixes, the spare struck through', () => {
    draw5();
    const done = screen.getByRole('button', { name: 'See your finished item' }).closest('.fl-out')!;
    const kept = [...done.querySelectorAll('.mc-suffix:not(.mc-removed)')].map(lineText);
    expect(kept).toHaveLength(3);
    expect(kept).toContain('S+X% to Lightning Resistance');
    expect(done.querySelector('.mc-removed')?.textContent).toMatch(/^SJunk: second \+X% to Cold Resistanceremoved/);
    // The prefix the step leaves alone is still there.
    expect(done.querySelectorAll('.mc-prefix:not(.mc-removed)')).toHaveLength(1);
  });

  it('a Chaos finish from an essence\'s Cold names it plainly in the goal, and swaps the junk suffix, not a fourth', () => {
    // The finished state spells the essence's Cold as the plain Cold: only Lightning is new.
    const n7 = [
      node('E', { isStart: true, rarity: 'rare', present: [fire3, coldE], junkSuffixes: 1, action: 'Chaos Orb', actionCost: 1 }),
      node('G7', { isGoal: true, rarity: 'rare', present: [fire3, cold3, light3] }),
    ];
    const m7 = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: n7, edges: [edge('E', 'G7', 0.5), edge('E', 'E', 0.5)] } as unknown as EngineMarkovResult;
    render(
      <LevelLadder levels={levelsOf(m7)} steps={walkthrough(m7, (n) => n.key, LADDER_CARDS)} goal={n7[1]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    const done = screen.getByRole('button', { name: 'See your finished item' }).closest('.fl-out')!;
    const kept = [...done.querySelectorAll('.mc-suffix:not(.mc-removed)')].map(lineText);
    expect(kept).toHaveLength(3);
    expect(kept).toContain('S+X% to Lightning Resistance');
    expect(kept).toContain('S+X% to Cold Resistance (essence)');
  });
});

describe('a move that adds two mods', () => {
  it('finishing from a level short of the last says Done, not "on to" the last level', () => {
    // A: one of three mods. Perfect Exalt + Omen of Greater Exaltation: half the time two land and the item is done.
    const ms = { text: '#% increased Movement Speed', tier: 1, type: 'prefix' } as never;
    const n6 = [
      node('A', { isStart: true, rarity: 'rare', present: [life], action: 'Perfect Exalted Orb', actionCost: 1 }),
      node('B', { rarity: 'rare', present: [life, fire], action: 'Exalted Orb', actionCost: 1 }),
      node('G6', { isGoal: true, rarity: 'rare', present: [life, fire, ms] }),
    ];
    const m6 = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: n6, edges: [edge('A', 'B', 0.5), edge('A', 'G6', 0.5), edge('B', 'G6', 1)] } as unknown as EngineMarkovResult;
    render(
      <LevelLadder levels={levelsOf(m6)} steps={walkthrough(m6, (n) => n.key, LADDER_CARDS)} goal={n6[2]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    const outs = [...document.querySelectorAll('.lv-one .fl-out .fl-next')].map((x) => x.textContent);
    expect(outs).toContain('Done! See your finished item');
    expect(outs.some((t) => /on to goal 4/.test(t ?? ''))).toBe(false);
  });

  it('finishing step 1 from a level short of its last goes on to step 2\'s first goal, not to this step\'s last', () => {
    // The same item as step 1 of a split craft: its three mods are goals 1 to 3, so step 2 starts at goal 4 (the
    // number its own ladder gives). It read "Go on to goal 3" (2026-12-10); a part has one number since 2026-12-29.
    const ms = { text: '#% increased Movement Speed', tier: 1, type: 'prefix' } as never;
    const n6 = [
      node('A', { isStart: true, rarity: 'rare', present: [life], action: 'Perfect Exalted Orb', actionCost: 1 }),
      node('B', { rarity: 'rare', present: [life, fire], action: 'Exalted Orb', actionCost: 1 }),
      node('G6', { isGoal: true, rarity: 'rare', present: [life, fire, ms] }),
    ];
    const m6 = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: n6, edges: [edge('A', 'B', 0.5), edge('A', 'G6', 0.5), edge('B', 'G6', 1)] } as unknown as EngineMarkovResult;
    render(
      <LevelLadder more levels={levelsOf(m6)} steps={walkthrough(m6, (n) => n.key, LADDER_CARDS)} goal={n6[2]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    const outs = [...document.querySelectorAll('.lv-one .fl-out .fl-next')].map((x) => x.textContent);
    expect(outs).toContain('Part 1 done! Go on to part 2');
    expect(outs.some((t) => /goal|part 3/.test(t ?? ''))).toBe(false);
  });
});

// A player's report (2026-12-10): an Exalted Orb's likeliest result on a Rare ended in a start over, and its card
// drew "New white Daggerfoot Shoes, No mods" instead of the item the orb left. The Exalt here lands a third junk
// prefix 60% of the time, and the plan sets that item aside.
describe('a result that starts over', () => {
  const dead = node('D', { rarity: 'rare', junkPrefixes: 3, junkSuffixes: 1, action: 'Start over with a new base' });
  const ns = [
    node('S', { isStart: true, rarity: 'normal', action: 'Orb of Transmutation', actionCost: 1 }),
    node('R', { rarity: 'rare', junkPrefixes: 2, junkSuffixes: 1, action: 'Exalted Orb', actionCost: 1 }),
    dead,
    node('G', { isGoal: true, rarity: 'rare', present: [life] }),
  ];
  const es = [edge('S', 'R', 1), edge('R', 'D', 0.6), edge('R', 'G', 0.4), edge('D', 'S', 1)];
  const mm = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: ns, edges: es } as unknown as EngineMarkovResult;

  it('draws the item the roll leaves, marks what it added, and says start over on its own card', async () => {
    render(
      <LevelLadder levels={levelsOf(mm)} steps={walkthrough(mm, (n) => n.key, LADDER_CARDS)} goal={ns[3]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '1.2' }));
    await waitFor(() => expect(document.querySelector('.fl-over-card')).not.toBeNull());
    const card = document.querySelector('.fl-over-card')!;
    // The rolled Rare, not a white base: three junk prefixes, the new one marked.
    expect(card.querySelector('.mc-head')?.textContent).toBe('Rare Bladed Shoes');
    expect(card.querySelectorAll('.mc-prefix')).toHaveLength(3);
    expect(card.querySelectorAll('.mc-added.mc-prefix')).toHaveLength(1);
    expect(card.querySelector('.fl-over-tag')?.textContent).toBe('Start over');
    // Its button goes back to the first card.
    fireEvent.click(screen.getByRole('button', { name: /Start over at 1\.1/ }));
    await waitFor(() => expect(shown()).toEqual(['1.1']));
  });
});

// A player's report, 2026-12-10: fracture first's step 0 ended "Step done! Go on to goal 2", and goal 2's card held the
// mod fractured with no card spending a Fracturing Orb. The roll now goes on to the lock-in's own cards.
describe('fracture first\'s step 0', () => {
  const props = { caps: { prefixes: 3, suffixes: 3 }, icons: () => null, money: (x: number) => `${x} ex`, estimate: false } as const;
  const draw = () => render(
    <>
      <LevelLadder {...props} stage={0} more levels={levelsOf(m)} steps={walkthrough(m, (n) => n.key, LADDER_CARDS)} goal={nodes[3]}
        look={{ base: 'Bladed Shoes', wanted: (t) => [t], lockIn: { mod: '+X to maximum Life', success: 0.25 } }} />
      <LevelLadder {...props} stage={1} idPrefix="two" levels={levelsOf(m3)} steps={walkthrough(m3, (n) => n.key, LADDER_CARDS)} goal={nodes3[3]}
        look={{ base: 'Bladed Shoes', wanted: (t) => [t], fractured: (t) => t === '+X to maximum Life' }} />
    </>,
  );
  const one = () => document.querySelectorAll('ol.lv')[0]!;
  const card = () => one().querySelector('.lv-one')!;
  const lines = (el: Element) => [...el.querySelectorAll('.mc-mods > li[class*="mc-"]')].filter((x) => /mc-(prefix|suffix|junk|want)/.test(x.className))
    .map((x) => `${x.classList.contains('mc-fractured') ? 'gold ' : ''}${x.classList.contains('mc-removed') ? 'gone ' : ''}${lineText(x).replace(/^[PS]\d?/, '')}`);

  it('ends the roll with "continue to" the lock-in, never "Part 0 done!" nor "Go on to part"', () => {
    draw();
    const ends = [...one().querySelectorAll('.fl-out')].filter((x) => /Roll done/.test(x.textContent ?? ''));
    expect(ends.length).toBeGreaterThan(0);
    for (const end of ends) {
      expect(end.textContent).not.toMatch(/Part \d done|Go on to part/);
      expect(end.textContent).toMatch(/Now lock it in: continue to 1\.4/);
    }
    expect(one().querySelector('.mc-later, .fl-yours')).toBeNull();
  });

  it('draws the top-up, the Fracturing Orb (with its start over) and the Annulments as cards, then goal 2 on the fractured mod', async () => {
    draw();
    // Card 1.1: a Transmute that can land the life mod alone (30%): the item is Magic with one mod.
    const end = [...card().querySelectorAll('.fl-out')].find((x) => /Roll done/.test(x.textContent ?? ''))!;
    fireEvent.click(within(end as HTMLElement).getByRole('button', { name: '1.4' }));
    await waitFor(() => expect(card().querySelector('.lv-stepno')?.textContent).toBe('Step 1.4'));
    expect(card().querySelector('.fl-orb b')?.textContent).toBe('Orb of Augmentation, then Regal Orb, then Exalted Orb');
    expect(lines(card().querySelector('.fl-from')!)).toEqual(['+X to maximum Life']);
    // The orbs that fill it add to either side: four mods on it, and it read "Prefixes 1 of 3 · Suffixes 0 of 3" (2026-12-30).
    expect(card().querySelector('.fl-from')).toHaveTextContent('Prefixes 1 of 1');
    expect(card().querySelector('.fl-out')).not.toHaveTextContent(/of \d/);
    fireEvent.click(within(card() as HTMLElement).getByRole('button', { name: '1.5' }));
    await waitFor(() => expect(card().querySelector('.lv-stepno')?.textContent).toBe('Step 1.5'));
    expect(card().querySelector('.fl-from')).not.toHaveTextContent(/of \d/);
    expect(card().querySelector('.fl-orb b')?.textContent).toBe('Fracturing Orb');
    const [hit, miss] = [...card().querySelectorAll('.fl-out')];
    expect(hit!.querySelector('.fl-pct')?.textContent).toMatch(/^≈25%/);
    expect(lines(hit!)).toContain('gold +X to maximum Life');
    expect(miss!.querySelector('.fl-pct')?.textContent).toMatch(/^≈75%/);
    expect(miss!.textContent).toMatch(/Another mod got locked/);
    // What to take for it, as every other start over of this part says (2026-12-29).
    expect(miss!.textContent).toMatch(/Set this item aside and take a new white Bladed Shoes\./);
    expect(within(miss as HTMLElement).getByRole('button', { name: 'Start over at 1.1' })).toBeTruthy();
    fireEvent.click(within(hit as HTMLElement).getByRole('button', { name: '1.6' }));
    await waitFor(() => expect(card().querySelector('.lv-stepno')?.textContent).toBe('Step 1.6'));
    expect(card().querySelector('.fl-orb b')?.textContent).toBe('3 Orbs of Annulment');
    const done = card().querySelector('.fl-out')!;
    expect(lines(done).filter((x) => !x.startsWith('gone'))).toEqual(['gold +X to maximum Life']);
    // Goal 2 opens on the Rare with only the mod, fractured.
    fireEvent.click(within(done as HTMLElement).getByRole('button', { name: 'Go on to part 2' }));
    const two = document.querySelectorAll('ol.lv')[1]!;
    await waitFor(() => expect(two.querySelector('.lv-one .fl-from .mc-fractured')?.textContent).toMatch(/maximum Life/));
    expect(two.querySelectorAll('.lv-one .fl-from .mc-junk')).toHaveLength(0);
  });
  // A player's report, 2026-12-19: as a recipe, step 0's step list stopped at the roll (1.1 to 1.3 here), so the
  // Fracturing Orb never showed in it, though its card was on the page. Every card on the page has its line.
  it('as a recipe, lists every card in the step list, the lock-in\'s top-up, Fracturing Orb and Annulments included', async () => {
    localStorage.clear();
    render(
      <RecipeLayout on plan="t" parts={['Part 0 · Lock in +X to maximum Life']} base="Bladed Shoes">
        <LevelLadder {...props} stage={0} more levels={levelsOf(m)} steps={walkthrough(m, (n) => n.key, LADDER_CARDS)} goal={nodes[3]}
          look={{ base: 'Bladed Shoes', wanted: (t) => [t], lockIn: { mod: '+X to maximum Life', success: 0.25 } }} />
      </RecipeLayout>,
    );
    await waitFor(() => expect(document.querySelectorAll('.fl-lock').length).toBe(3));
    const steps = screen.getByRole('navigation', { name: 'Steps' });
    const listed = new Set([...steps.querySelectorAll('.rc-num')].map((x) => x.textContent));
    const cards = [...document.querySelectorAll('[data-recipe-row]')].map((x) => x.getAttribute('data-recipe-row'));
    expect(cards.length).toBeGreaterThan(3);
    for (const c of cards) expect(listed.has(c ?? '')).toBe(true);
    expect(within(steps).getByText('Then lock it in')).toBeTruthy();
    expect(within(steps).getByRole('button', { name: /: Fracturing Orb$/ })).toBeTruthy();
    // Its tick box counts on the bar like any other move.
    const bar = screen.getByRole('group', { name: 'Your progress' });
    const before = (bar.textContent ?? '').match(/(\d+) of (\d+) moves ticked/)!;
    fireEvent.click(within(document.querySelectorAll('.fl-lock')[1] as HTMLElement).getByRole('button', { name: /^Move .*Done\?/ }));
    await waitFor(() => expect(bar.textContent).toContain(`${Number(before[1]) + 1} of ${before[2]} moves ticked`));
  });
});

// The step-at-a-time page was the Lock's only reader after its step-by-step guide (Follow.tsx) was removed on
// 2026-12-07: its card said "use the orb only on a result the plan marks, otherwise use the plan's other move", and
// no card marked a result or named that other move, so a player holding a Lock could not follow the plan.
describe("a move behind Hinekora's Lock", () => {
  const ns = [
    node('S', { isStart: true, rarity: 'rare', present: [speed], junkSuffixes: 1, action: "Chaos + Hinekora's Lock", actionCost: 3,
      lockElse: 'Exalt', lockUses: ['G'] }),
    node('B', { rarity: 'rare', present: [speed], junkSuffixes: 2, action: 'Annul', actionCost: 1 }),
    node('G', { isGoal: true, rarity: 'rare', present: [speed, life] }),
  ];
  const es = [edge('S', 'G', 0.3), edge('S', 'B', 0.7), edge('B', 'S', 1)];
  const mm = { applicable: true, feasible: true, expectedCost: 9, bound: 'exact', nodes: ns, edges: es } as unknown as EngineMarkovResult;

  const drawLock = (plan: EngineMarkovResult, finishOf?: FinishOf, recipe = false) => {
    const ladder = <LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={plan.nodes.find((n) => n.isGoal)} finishOf={finishOf}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t.replace('X', '(80–99)').replace('+#', '+(80–99)')] }}
      icons={() => null} money={(x) => `${x} ex`} estimate={false} />;
    return render(recipe ? <RecipeLayout on plan="lock" parts={['Part 1']} base="Bladed Shoes">{ladder}</RecipeLayout> : ladder);
  };
  /** Each group's heading, and per result its chance and the lines the roll changed. */
  const groups = () => [...document.querySelectorAll('.fl-step')[0]!.querySelectorAll('.fl-peek')].map((g) => ({
    head: g.querySelector('h4')!.textContent,
    outs: [...g.querySelectorAll('li.fl-out')].map((o) => `${/[\d.]+%/.exec(o.querySelector('.fl-pct')!.textContent)![0]} ${[...o.querySelectorAll('.mc-added, .mc-removed')].map((l) => l.textContent).join(', ')}`),
    text: g.textContent ?? '',
  }));

  // "Adaptive Alloy" over "before you use the Perfect Essence", with "Next best: Perfect Essence" for the same Alloy (2026-12-29).
  it("names this craft's own essence in what the Lock does and in the next best move", () => {
    const alloy = { ...mm, nodes: [{ ...ns[0]!, action: "Perfect Essence + Hinekora's Lock", nextBest: { action: 'Perfect Essence', expectedCost: 12 } }, ns[1]!, ns[2]!] } as unknown as EngineMarkovResult;
    render(<LevelLadder levels={levelsOf(alloy)} steps={walkthrough(alloy, (n) => n.key, LADDER_CARDS)} goal={alloy.nodes[2]} caps={{ prefixes: 3, suffixes: 3 }}
      look={{ base: 'Bladed Shoes', wanted: (t) => [t], essence: () => 'Adaptive Alloy' }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    const card = document.querySelector('.fl-step')!;
    expect(card.querySelector('.fl-effect')).toHaveTextContent('before you use the Adaptive Alloy: it shows what the Adaptive Alloy would do');
    expect(card).toHaveTextContent('Next best: Adaptive Alloy');
    expect(card).not.toHaveTextContent('Perfect Essence');
  });

  it('draws the results of each orb under its own heading, with the mods by their numbers', () => {
    drawLock(mm);
    expect(document.querySelector('.fl-step .fl-effect')).toHaveTextContent("Put Hinekora's Lock on the item before you use the Chaos Orb: it shows what the Chaos Orb would do. Any change to the item ends the Lock");
    const [shown, other, ...rest] = groups();
    expect(rest).toEqual([]);
    expect(shown!.head).toBe('The Lock shows one of these: use the Chaos Orb');
    expect(shown!.outs).toHaveLength(1);
    expect(shown!.outs[0]).toMatch(/^30% .*\+\(80–99\) to maximum Life/);
    expect(other!.head).toBe('It shows anything else: use the Exalted Orb instead');
    expect(other!.outs).toHaveLength(1);
    expect(other!.outs[0]).toMatch(/^70% .*Junk suffix/);
    expect(document.body).not.toHaveTextContent(/Nothing that helps|counts the same|\bX to maximum/);
  });

  it('splits a finish both orbs can make, by the plan\'s own table, and says each group\'s chance', () => {
    const fin = (key: string, junkSuffixes: number) => ({ share: 1, key, node: node(key, { isGoal: true, rarity: 'rare', present: [speed, life], junkSuffixes, expectedCost: 0 }), finished: ns[2]! });
    const finishOf: FinishOf = Object.assign(() => [], { lock: () => ({ shown: { p: 0.1, fins: [fin('G1', 0)] }, other: { p: 0.2, fins: [fin('G2', 1)] } }) });
    drawLock(mm, finishOf);
    const [shown, other] = groups();
    expect(shown!.outs.map((x) => x.split(' ')[0])).toEqual(['10%']);
    expect(other!.outs.map((x) => x.split(' ')[0])).toEqual(['70%', '20%']);
    expect(shown!.text).toContain('Chance: 10% each time you use the Lock here.');
    expect(other!.text).toContain('Chance: 90% each time you use the Lock here.');
    cleanup();
    // Without the table that finish is one chance for both orbs, and the card says so.
    drawLock(mm);
    expect(groups().map((g) => /Chance:/.test(g.text))).toEqual([false, false]);
    expect(groups()[1]!.text).toContain('This can also give a result of the first list. The chance there counts both.');
  });

  it('says to put on a new Lock where a result repeats the step, and to turn off an omen the other orb would use up', () => {
    const again = { ...mm, nodes: [{ ...ns[0]!, action: "Exalt (Greater) + Omen of Greater Exaltation + Hinekora's Lock" }, ...ns.slice(1)],
      edges: [edge('S', 'G', 0.3), edge('S', 'B', 0.5), edge('S', 'S', 0.2)] } as unknown as EngineMarkovResult;
    drawLock(again);
    const other = groups()[1]!.text;
    expect(other).toContain('Turn off Omen of Greater Exaltation first.');
    expect(other).toContain('Do this step again with a new Lock');
    expect(other).not.toContain('Use the same orb again');
  });

  it('a bone used instead keeps its own list of what to pick', () => {
    const plan = { ...mm, nodes: [{ ...ns[0]!, lockElse: 'Desecrate (Sinistral) + Omen of Abyssal Echoes' },
      node('L', { rarity: 'rare', present: [speed, life], junkSuffixes: 1, desecratedTarget: '+# to maximum Life', expectedCost: 4, action: 'Annul', actionCost: 1 }),
      node('J', { rarity: 'rare', present: [speed], junkPrefixes: 1, junkSuffixes: 1, desecratedJunk: 'prefix', expectedCost: 8, action: 'Annul', actionCost: 1 }), ns[2]!],
      edges: [edge('S', 'G', 0.3), edge('S', 'L', 0.5), edge('S', 'J', 0.2)] } as unknown as EngineMarkovResult;
    drawLock(plan);
    const [shown, other] = groups();
    expect(shown!.text).not.toContain('Pick the first one');
    expect(other!.head).toMatch(/^It shows anything else\. Do this instead: Desecrate/);
    expect(other!.text).toMatch(/1\. \+\(80–99\) to maximum Life 2\. Any other prefix/);
  });

  it('the recipe view says the Lock\'s rule too', () => {
    drawLock(mm, undefined, true);
    expect(document.querySelector('.fl-step .fl-effect')).toHaveTextContent(/before you use the Chaos Orb/);
    expect(groups().map((g) => g.head)).toEqual(['The Lock shows one of these: use the Chaos Orb', 'It shows anything else: use the Exalted Orb instead']);
    // Any other move stays short there.
    expect([...document.querySelectorAll('.fl-step')].slice(1).every((c) => !c.querySelector('.fl-effect'))).toBe(true);
  });
});

describe('the Omen of Abyssal Echoes', () => {
  const bone = (rerollAbove: number | undefined, recosted = false) => {
    const plan = { applicable: true, feasible: true, expectedCost: 9, bound: 'exact', nodes: [
      node('H', { isStart: true, rarity: 'rare', present: [speed], action: 'Desecrate (Sinistral) + Omen of Abyssal Echoes', actionCost: 1, keepsOne: true, ...(rerollAbove === undefined ? {} : { rerollAbove }) }),
      node('L', { rarity: 'rare', present: [speed], blocked: [life], expectedCost: 6, action: 'Annul', actionCost: 1 }),
      node('J', { rarity: 'rare', present: [speed], junkPrefixes: 1, desecratedJunk: 'prefix', expectedCost: 8, action: 'Annul', actionCost: 1 }),
      node('G', { isGoal: true, rarity: 'rare', present: [speed, life], expectedCost: 0 })],
    edges: [edge('H', 'G', 0.5), edge('H', 'L', 0.2), edge('H', 'J', 0.3)] } as unknown as EngineMarkovResult;
    cleanup();
    render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={plan.nodes[3]} finishOf={Object.assign(() => [], { recosted })}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    return document.querySelector('.fl-keep')!.textContent;
  };
  const cut = (said: string) => { const [take, rest] = said.split('None of these on offer?'); return [take!, rest ?? ''].map((x) => [...x.matchAll(/(\d)\. /g)].map((g) => g[1]).join('')); };

  it('says where the reroll comes in: after the last offer that costs no more than the plan\'s line', () => {
    expect(cut(bone(5))).toEqual(['1', '23']);
    // At the line itself the plan keeps it (`v > bar`, markovFromItem.ts keepWeights).
    expect(cut(bone(6))).toEqual(['12', '3']);
    expect(bone(6)).toContain('Reroll all three once with the Omen of Abyssal Echoes, then go down this list again from the top.');
    expect(bone(6).match(/The odds below/g)).toHaveLength(1);
  });

  it('says nothing of a reroll it can\'t place: no line in the plan, or costs of another day', () => {
    expect(cut(bone(undefined))).toEqual(['123', '']);
    expect(cut(bone(5, true))).toEqual(['123', '']);
  });
});

describe('look-alike items on the main route', () => {
  // Two rare items the solver tells apart only by how low their junk sits (`lowJunk`), both played with a Chaos Orb and
  // both on the route: each had a card of its own, so the plan listed the same item and orb twice in a row (2026-12-17).
  const low = (level: number) => ({ prefixes: 1, suffixes: 1, below: 2, under: [{ level, prefixes: 1, suffixes: 1 }], lines: [37, 81] });
  const nodes3 = [
    node('W', { isStart: true, rarity: 'normal', action: 'Orb of Transmutation', actionCost: 1 }),
    node('A', { rarity: 'rare', junkPrefixes: 1, junkSuffixes: 1, lowJunk: low(37), action: 'Chaos Orb', actionCost: 1 }),
    node('B', { rarity: 'rare', junkPrefixes: 1, junkSuffixes: 1, lowJunk: low(81), action: 'Chaos Orb', actionCost: 1 }),
    node('G', { isGoal: true, rarity: 'rare', present: [life] }),
  ];
  const edges3 = [
    edge('W', 'A', 1, 'Orb of Transmutation'),
    edge('A', 'A', 0.3, 'Chaos Orb'), edge('A', 'B', 0.6, 'Chaos Orb'), edge('A', 'G', 0.1, 'Chaos Orb'),
    edge('B', 'G', 0.2, 'Chaos Orb'), edge('B', 'A', 0.8, 'Chaos Orb'),
  ];
  const m3 = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: nodes3, edges: edges3 } as unknown as EngineMarkovResult;
  const steps3 = walkthrough(m3, (n) => n.key, LADDER_CARDS);

  it('the route really walks through both look-alikes', () => {
    expect(steps3.filter((s) => s.onRoute).map((s) => s.node.key)).toEqual(['W', 'A', 'B']);
  });

  it('share one card, and a roll onto the look-alike reads "again", not a card ahead', async () => {
    render(
      <LevelLadder levels={levelsOf(m3)} steps={steps3} goal={nodes3[3]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole plan' }));
    await waitFor(() => expect(shown()).toEqual(['1.1', '1.2']));
    const card = document.querySelectorAll('.fl-step')[1]!;
    expect(card.textContent).not.toMatch(/1\.3/);
    expect(card.textContent).toMatch(/again/i);
    // A roll that changes nothing and a junk swap the player can't tell from it are one result, not two alike boxes.
    expect(card.textContent?.match(/use the same orb again/gi)).toHaveLength(1);
    expect(card.textContent).toMatch(/≈90%/);
  });

  it('a roll that leaves the same item answers a click: the card comes in again, the path as it was (2026-12-27)', () => {
    render(
      <LevelLadder levels={levelsOf(m3)} steps={steps3} goal={nodes3[3]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
        icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '1.2' }));
    const ladder = document.querySelector('ol.lv')!;
    ladder.classList.remove('fx-fwd');
    const again = [...document.querySelectorAll('.fl-out')].find((x) => /use the same orb again/i.test(x.textContent ?? ''))!;
    fireEvent.click(again);
    expect(shown()).toEqual(['1.2']);
    expect(ladder.classList.contains('fx-fwd')).toBe(true);
    expect(screen.getByRole('list', { name: 'Your path' }).querySelectorAll('button')).toHaveLength(2);
  });

  it('as a recipe, the roll never names an item level: how low junk sits changes only a Whittling move', async () => {
    render(
      <RecipeLayout on plan="t" parts={['Part 1']} base="Bladed Shoes">
        <LevelLadder levels={levelsOf(m3)} steps={steps3} goal={nodes3[3]}
          caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }}
          icons={() => null} money={(x) => `${x} ex`} estimate={false} />
      </RecipeLayout>,
    );
    await waitFor(() => expect(document.querySelectorAll('.fl-what').length).toBeGreaterThan(0));
    const rolls = [...document.querySelectorAll('.fl-what')].map((x) => x.textContent ?? '').join(' / ');
    expect(rolls).not.toMatch(/item level/);
    expect(rolls).toMatch(/swapped for another unwanted/);
    expect(rolls).not.toMatch(/nothing you need/);
  });
});

describe('a reforge that finishes the item', () => {
  // A player's screenshot, 2026-12-27: +5 melee skills and a junk suffix, a Bloodvial on the junk suffix. The finished
  // item kept the junk suffix beside the new one, and the new one was not drawn as fractured.
  const melee = { text: '+5 to Level of all Melee Skills', tier: 1, type: 'suffix' } as never;
  const sand = { text: 'Your Sand Disks are Vampiric', tier: 1, type: 'suffix' } as never;
  it.each([
    ['on a junk suffix', { junkSuffixes: 1 }],
    ['on a mod below its tier', { blocked: [sand] }],
  ])('takes the mod it was put %s off, and draws the one it made fractured', (place, held) => {
    const label = `Bloodvial of Komaki (${place})`;
    const ns = [
      node('S', { isStart: true, rarity: 'rare', present: [melee], junkPrefixes: 2, ...held, action: label, actionCost: 1 }),
      node('G', { isGoal: true, rarity: 'rare', present: [melee, sand] }),
    ];
    const plan = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: ns, edges: [edge('S', 'G', 1, label)] } as unknown as EngineMarkovResult;
    render(
      <LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={ns[1]}
        finishOf={() => [{ share: 1, key: 'F', node: { ...ns[1]!, junkPrefixes: 2, fracturedTarget: 'Your Sand Disks are Vampiric' }, finished: ns[1]! }]}
        caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Greatsword', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />,
    );
    const on = (side: string) => document.querySelectorAll(`.fl-out .mc-${side}:not(.mc-removed)`);
    expect(on('suffix')).toHaveLength(2);
    expect(on('prefix')).toHaveLength(2);
    expect([...document.querySelectorAll('.fl-out .mc-fractured')].map((x) => x.textContent)).toEqual([expect.stringContaining('Sand Disks')]);
  });
});

describe('each result is the item it leaves (the second scan of every card, 2026-12-29)', () => {
  const at = (key: string, o: Partial<EnginePolicyNode>) => node(key, { rarity: 'rare', actionCost: 1, ...o });
  const fire = { text: '+#% to Fire Resistance', type: 'suffix' } as never;
  const cold = { text: '+#% to Cold Resistance', type: 'suffix' } as never;
  const lightning = { text: '+#% to Lightning Resistance', type: 'suffix' } as never;
  const speed = { text: '#% increased Movement Speed', type: 'prefix' } as never;
  const goalOf = (...present: never[]) => at('G', { isGoal: true, present, action: undefined, expectedCost: 0 });
  /** The first card of a plan from `from`, and what each of its results draws and says. */
  function card(from: EnginePolicyNode, outs: readonly [EnginePolicyNode, number][], goal: EnginePolicyNode, finishOf?: FinishOf, later?: 'prefix' | 'suffix', slotOf?: ItemLook['slotOf'], more: Partial<ItemLook> = {}, crossed: CrossedOut = NONE_CROSSED) {
    const all = [from, ...outs.map(([n]) => n), ...(outs.some(([n]) => n === goal) ? [] : [goal])];
    const edges2 = [...outs.map(([n, p]) => edge(from.key, n.key, p, from.action)), ...outs.filter(([n]) => n !== goal && n.key !== from.key).map(([n]) => edge(n.key, 'G', 1, n.action))];
    const plan = { ...m, nodes: all.filter((n, i) => all.findIndex((x) => x.key === n.key) === i), edges: edges2 } as unknown as EngineMarkovResult;
    render(<UnwantedWords.Provider value={crossed}><LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={goal} finishOf={finishOf}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t.replace(/X/g, '30')], level: () => 60, ...(later ? { later } : {}), ...(slotOf ? { slotOf } : {}), ...more }} icons={() => null} money={(x) => `${x} ex`} estimate={false} /></UnwantedWords.Provider>);
    return [...document.querySelectorAll('li.fl-out')].map((li) => ({
      pct: li.querySelector('.fl-pct')!.textContent, next: li.querySelector('.fl-next')!.textContent,
      lines: [...li.querySelectorAll('.mc-mods > li')].filter((l) => /mc-(want|junk|low)\b/.test(l.className))
        .map((l) => `${l.classList.contains('mc-added') ? '+' : l.classList.contains('mc-removed') ? '-' : '='}${l.classList.contains('mc-desecrated') ? 'D' : ''}${l.classList.contains('mc-fractured') ? 'F' : ''}${l.textContent?.replace(/new$|removed$/, '')}`),
    }));
  }

  it('an Annulment that takes the desecrated mod off and one that takes plain junk off are two results, each to its own card', () => {
    const outs = card(at('H', { isStart: true, present: [life], junkSuffixes: 2, desecratedJunk: 'suffix', action: 'Annul' }), [
      [at('plain', { present: [life], junkSuffixes: 1, action: 'Desecrate', expectedCost: 5 }), 0.5],
      [at('green', { present: [life], junkSuffixes: 1, desecratedJunk: 'suffix', action: 'Annul + Omen of Light', expectedCost: 9 }), 0.5],
    ], goalOf(life, fire));
    expect(outs.map((o) => o.pct.slice(0, 3))).toEqual(['50%', '50%']);
    const of = (line: string) => outs.find((o) => o.lines.includes(line))!;
    expect(of('-DSJunk suffix').lines).toContain('=SJunk suffix');
    expect(of('-SJunk suffix').lines).toContain('=DSJunk suffix');
    expect(of('-DSJunk suffix').next).not.toBe(of('-SJunk suffix').next);
  });

  // A wand's part 1, 2026-12-30: Crimson Iron locked a junk mod on 55% of its tries, and the card only said to set the item aside.
  it('says why an item is set aside in the first level, where a Forgemark locks a mod you did not ask for', async () => {
    const done = goalOf(life);
    const mark = 'Crimson Iron (on a junk prefix)';
    const ns = [at('S', { isStart: true, rarity: 'normal', action: 'Alchemy' }), at('F', { junkPrefixes: 1, action: mark }),
      at('locked', { junkPrefixes: 1, fracturedJunk: 'prefix', action: START_OVER }), done];
    const plan = { ...m, nodes: ns, edges: [edge('S', 'F', 1, 'Alchemy'), edge('F', 'G', 0.45, mark), edge('F', 'locked', 0.55, mark), edge('locked', 'S', 1, START_OVER)] } as unknown as EngineMarkovResult;
    render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={done} caps={{ prefixes: 3, suffixes: 3 }}
      look={{ base: 'Ruby Ring', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    fireEvent.click(document.querySelector('li.fl-out .fl-next button')!);
    await waitFor(() => expect(document.querySelector('.fl-orb b')?.textContent).toMatch(/^Crimson Iron/));
    const miss = [...document.querySelectorAll('li.fl-out')].find((x) => /^≈?55%/.test(x.querySelector('.fl-pct')!.textContent))!;
    expect(miss.textContent).toContain('Another mod got locked. The plan starts over from here. Set this item aside and take a new white Ruby Ring.');
  });

  // "Any 2 of Fire, Cold, Lightning" on gloves: the Fire comes off, and what is left is the low Lightning that was there. The solver
  // calls it a low Fire, and 44 results said "Fire or Lightning landed below your tier" over a junk suffix (2026-12-29).
  it('says no mod landed low when the low roll was there before, under the other name of two mods kept as one', () => {
    const all = ['Fire', 'Lightning'].map((x) => `+X% to ${x} Resistance`);
    const outs = card(at('H', { isStart: true, present: [fire], blocked: [lightning], action: 'Chaos' }), [
      [at('R', { blocked: [fire], junkSuffixes: 1, action: START_OVER, expectedCost: 9 }), 0.5],
      [at('ok', { present: [fire, cold], blocked: [lightning], action: 'Annul', expectedCost: 1 }), 0.5],
    ], goalOf(fire, cold), Object.assign(() => [], { twins: new Map(all.map((x) => [x, all])) }));
    const lost = outs.find((o) => o.lines.includes('+SJunk suffix'))!;
    expect(lost.next).toMatch(/Start/);
    expect(lost.next).not.toMatch(/landed below your tier/);
  });

  it('tells a low flat damage from a low increased one', () => {
    const phys = (text: string) => ({ text, type: 'prefix' as const });
    const low = (x: ReturnType<typeof phys>): string[] => {
      card(at('H', { isStart: true, blocked: [x], action: 'Chaos' }), [[at('b', { action: 'Annul' }), 1]], goalOf(fire));
      const out = [...document.querySelectorAll('.fl-from .mc-low')].map((l) => l.textContent);
      cleanup();
      return out;
    };
    expect(low(phys('Adds # to # Physical Damage'))[0]).toContain('low added Physical Damage');
    expect(low(phys('#% increased Physical Damage'))[0]).toContain('low Physical Damage');
  });

  it('two mods kept as one, both on and one of them green: named by both, as the solver does not know which is green', () => {
    const all = ['Fire', 'Lightning'].map((x) => `+X% to ${x} Resistance`);
    const finishOf: FinishOf = Object.assign(() => [], { twins: new Map(all.map((x) => [x, all])) });
    const from = () => [...document.querySelectorAll('.fl-from .mc-want')].map((x) => x.textContent);
    card(at('H', { isStart: true, present: [fire, lightning], action: 'Chaos' }), [[at('b', { present: [fire], action: 'Annul' }), 1]], goalOf(fire, lightning, cold), finishOf);
    expect(from()).toEqual(['S+30% to Fire Resistance', 'S+30% to Lightning Resistance']);
    cleanup();
    card(at('H', { isStart: true, present: [fire, lightning], desecratedTarget: '+#% to Lightning Resistance', action: 'Chaos' }), [[at('b', { present: [fire], action: 'Annul' }), 1]], goalOf(fire, lightning, cold), finishOf);
    expect(from()).toEqual(['S+30% to Fire Resistance or +30% to Lightning Resistance', 'S+30% to Fire Resistance or +30% to Lightning Resistance']);
  });

  // A low Fire no longer in the way of anything lost its "(blocks yours)", and every orb on a boots craft was drawn taking it off
  // and landing it again (745 of 10,802 results, 2026-12-29).
  it('a low roll that stops blocking once the other mod lands is the same mod: the orb is not drawn swapping it for itself', () => {
    const outs = card(at('H', { isStart: true, present: [life], blocked: [fire], action: 'Exalt' }), [
      [at('C', { present: [life, cold], blocked: [fire], action: 'Annul', expectedCost: 2 }), 1],
    ], goalOf(life, cold, speed), Object.assign(() => [], { blocks: (key: string) => key === 'H' }));
    expect(outs[0]!.lines.slice(1)).toEqual(['+S+30% to Cold Resistance', '=SJunk: low Fire Resistance']);
  });

  it('a low roll left beside the mod you asked for is junk once the item is finished, in its result and in the finished item\'s box (2026-12-29)', () => {
    const goal = goalOf(life, fire);
    const held = at('H', { isStart: true, present: [life], blocked: [lightning], action: 'Exalt' });
    const done = at('f', { isGoal: true, present: [life, fire], blocked: [lightning] });
    const missed = at('J', { present: [life], blocked: [lightning], junkSuffixes: 1, action: 'Annul', expectedCost: 9 });
    const outs = card(held, [[goal, 0.4], [missed, 0.6]], goal, (k) => (k === 'H' ? [{ share: 1, key: 'f', node: done, finished: done }] : []));
    // Only Fire Resistance is missing, and a Lightning Resistance is no mod of its family: it blocks nothing asked for.
    const low = '=SJunk: low Lightning Resistance';
    const fin = outs.find((o) => /Done!/.test(o.next))!;
    expect(fin.lines).toContain('=SJunk suffix');
    expect(fin.lines).not.toContain(low);
    // Fire Resistance still missing: the low roll keeps its name.
    expect(outs.find((o) => o !== fin)!.lines).toContain(low);
    fireEvent.click(screen.getByRole('button', { name: 'See your finished item' }));
    expect(document.querySelector('.lv-goal')).toHaveTextContent('A suffix you didn’t ask for');
    expect(document.querySelector('.lv-goal')).not.toHaveTextContent('below the tier you want');
  });

  it.each([
    ['Adds X to X Physical Damage to Attacks', 'Physical Damage to Attacks'],
    ['Gain X% of Damage as Extra Fire Damage', 'Damage as Extra Fire Damage'],
    ['X% increased chance to Shock', 'chance to Shock'],
    ['+X to maximum Life', 'maximum Life'],
  ])('a low roll of "%s" is named by what the mod does (2026-12-29)', (text, name) => {
    const low = { text, type: 'prefix' } as never;
    const outs = card(at('H', { isStart: true, blocked: [low], action: 'Annul' }), [[at('J', { action: 'Exalt' }), 1]], goalOf(low));
    expect(outs[0]!.lines).toContain(`-PJunk: low ${name} (blocks yours)`);
  });

  it('a move that can finish on the resistance asked or on one a Flux turns draws each, the asked one first', () => {
    const goal = goalOf(life, cold);
    const held = at('H', { isStart: true, present: [life], junkSuffixes: 1, action: 'Desecrate', keepsOne: true });
    const node2 = (x: never) => at('f', { isGoal: true, present: [life, x], junkSuffixes: 1 });
    const finishOf: FinishOf = () => [
      { share: 0.25, key: 'c', node: node2(cold), finished: node2(cold) },
      { share: 0.75, key: 'f', node: node2(fire), finished: node2(cold), flux: 'Chilling Flux' },
    ];
    const outs = card(held, [[goal, 0.4], [at('J', { present: [life], junkSuffixes: 2, desecratedJunk: 'suffix', action: 'Annul', expectedCost: 9 }), 0.6]], goal, finishOf);
    const cards = outs.map((o) => [o.pct.slice(0, 3), o.lines.find((l) => l.startsWith('+'))!.replace(/^\+D?/, ''), o.next.split('done')[0]]);
    expect(cards).toContainEqual(['10%', 'S+30% to Cold Resistance', 'Done! See your finished item']);
    expect(cards).toContainEqual(['30%', 'S+30% to Fire Resistance', 'Next, use Chilling Flux, then ']);
    expect(document.querySelector('.fl-keep')).toHaveTextContent('1. +30% to Cold Resistance 2. +30% to Fire Resistance 3. Any other suffix');
  });

  it('two resistances the plan keeps as one are both named, so one Chaos Orb never adds two mods and takes two off', () => {
    const both = ['+X% to Fire Resistance', '+X% to Lightning Resistance'] as const;
    const finishOf: FinishOf = Object.assign(() => [], { twins: new Map(both.map((x) => [x, both] as const)) });
    const outs = card(at('H', { isStart: true, present: [speed], blocked: [fire], junkSuffixes: 1, action: 'Chaos' }), [
      [at('A', { present: [speed, fire], blocked: [lightning], action: 'Annul' }), 1],
    ], goalOf(speed, fire, cold), finishOf);
    expect(outs[0]!.lines.filter((l) => l.startsWith('+'))).toEqual(['+S+30% to Fire Resistance or +30% to Lightning Resistance']);
    expect(outs[0]!.lines.filter((l) => l.startsWith('-'))).toEqual(['-SJunk suffix']);
  });

  it('an orb that only adds to the side with nothing left to land says it fills it, never that it aims for a mod of the other (2026-12-30)', () => {
    const goal = goalOf(life, cold);
    const title = () => document.querySelector('.lv-title')?.textContent?.replace(/^(Step )?[\d. ]*/, '');
    const { junkSuffixes: _j, ...held } = at('H', { isStart: true, present: [cold], action: 'Exalt (Dextral)' });
    card({ ...held, junkSuffixes: 0 }, [[at('A', { present: [cold], junkSuffixes: 1, action: 'Exalt' }), 1]], goal);
    expect(title()).toBe('Fill suffix slots');
    cleanup();
    // It can still land the Life: that is what it aims for, however rarely.
    card({ ...held, junkSuffixes: 0, action: 'Exalt' }, [[at('A', { present: [cold], junkSuffixes: 1, action: 'Exalt' }), 0.9], [at('B', { present: [cold], junkSuffixes: 0, junkPrefixes: 1, action: 'Annul' }), 0.09], [at('L', { present: [life, cold], junkSuffixes: 0, action: 'Annul' }), 0.01]], goal);
    expect(title()).toBe('Aims for +30 to maximum Life');
    cleanup();
    // A mod asked for on that side that no result lands is one this orb can't give, as the Strength only a bone puts on a jewel.
    card({ ...held, present: [life], junkSuffixes: 0, action: 'Exalt' }, [[at('A', { present: [life], junkSuffixes: 1, action: 'Desecrate' }), 1]], goal);
    expect(title()).toBe('Fill suffix slots');
    cleanup();
    card({ ...held, present: [life], junkSuffixes: 0, action: 'Exalt' }, [[at('A', { present: [life], junkSuffixes: 1, action: 'Desecrate' }), 0.6], [at('B', { present: [life], junkSuffixes: 0, junkPrefixes: 1, action: 'Desecrate' }), 0.4]], goal);
    expect(title()).toBe('Adds a random mod');
    cleanup();
    // A low Cold Resistance keeps the Cold off, so an Exalted Orb can't land it: a Fire Resistance that counts for nothing there is no mod won.
    const stuck = { ...held, present: [], blocked: [cold], junkPrefixes: 1, junkSuffixes: 0, action: 'Exalt' }, low = { present: [], blocked: [cold], junkPrefixes: 1, junkSuffixes: 0, action: 'Chaos' };
    card(stuck, [[at('A', { ...low, junkSuffixes: 1 }), 0.6], [at('B', { ...low, junkPrefixes: 2 }), 0.3], [at('C', { ...low, present: [{ ...(fire as object), extra: true }] as never }), 0.1]], goalOf(cold));
    expect(title()).toBe('Adds a random mod');
    cleanup();
    // "Fire or Cold" has its Fire: the Cold it can still land is no mod it lacks, and a low Life keeps the Life off.
    const either = (words: string) => (/Life/.test(words) ? undefined : { slot: 1, need: 1 });
    const full = { ...held, present: [fire], blocked: [life], junkSuffixes: 0, action: 'Exalt' }, on = { present: [fire], blocked: [life], junkSuffixes: 0, action: 'Annul' };
    card(full, [[at('A', { ...on, junkSuffixes: 1 }), 0.5], [at('B', { ...on, junkPrefixes: 1 }), 0.4], [at('C', { ...on, present: [fire, cold] }), 0.1]], goalOf(fire, life), undefined, undefined, either);
    expect(title()).toBe('Adds a random mod');
    cleanup();
    // A bone on the Mark replaces the Mark alone, so the low Life still keeps the Life off.
    const marked = { ...held, present: [cold], blocked: [life], junkSuffixes: 0, abyssMark: true as const, action: 'Desecrate' }, bone = { present: [cold], blocked: [life], junkSuffixes: 0, action: 'Annul' };
    card(marked, [[at('A', { ...bone, junkSuffixes: 1 }), 1]], goal);
    expect(title()).toBe('Fill suffix slots');
    cleanup();
    card(marked, [[at('A', { ...bone, junkSuffixes: 1 }), 0.8], [at('B', { ...bone, junkPrefixes: 1 }), 0.2]], goal);
    expect(title()).toBe('Adds a random mod');
    cleanup();
    // A Chaos Orb that can land none of what is missing takes a mod off, as before a bone's mod on a Time-Lost jewel; one that can land it aims for it.
    const swaps = (land: number): void => {
      card({ ...held, present: [life], junkPrefixes: 1, junkSuffixes: 0, action: 'Chaos' }, [[at('A', { present: [life], junkSuffixes: 1, action: 'Desecrate' }), 0.6], [at('B', { junkPrefixes: 1, junkSuffixes: 1, action: 'Annul' }), 0.4 - land], ...(land ? [[goal, land] as [typeof goal, number]] : [])], goal);
    };
    swaps(0);
    expect(title()).toBe('Swaps a random mod for a random one');
    cleanup();
    swaps(0.01);
    expect(title()).toBe('Aims for +30% to Cold Resistance');
    cleanup();
    // A base that holds no suffix while Magic (a Portent Amulet): its Orb of Transmutation adds a prefix, whatever is asked for.
    const white = { ...held, rarity: 'normal' as const, present: [], junkSuffixes: 0, action: 'Transmute (Greater)' };
    const landed = (id: string, over: object) => at(id, { rarity: 'magic', junkSuffixes: 0, action: 'Regal', ...over });
    card(white, [[landed('A', { junkPrefixes: 1 }), 1]], goalOf(cold));
    expect(title()).toBe('Fill prefix slots');
    cleanup();
    card(white, [[landed('A', { junkPrefixes: 1 }), 0.9], [landed('B', { present: [cold] }), 0.1]], goalOf(cold, life));
    expect(title()).toBe('Aims for +30% to Cold Resistance');
    cleanup();
    // An Annulment makes room for it.
    card({ ...held, junkPrefixes: 1, junkSuffixes: 0, action: 'Annul' }, [[at('C', { present: [cold], action: 'Exalt' }), 1]], goal);
    expect(title()).toBe('Aims for +30 to maximum Life');
  });

  it('the heading is about the item on the card: what it still lacks, never a mod it holds', () => {
    const goal = goalOf(life, fire, cold);
    card(at('H', { isStart: true, present: [life, cold], junkSuffixes: 1, action: 'Chaos' }), [
      [at('A', { present: [life, fire], junkSuffixes: 1, action: 'Exalt' }), 0.6], [goal, 0.4],
    ], goal);
    expect(document.querySelector('.lv-title')).toHaveTextContent('Aims for +30% to Fire Resistance');
    fireEvent.click(document.querySelector('li.fl-out button.sc-link')!);
    expect(document.querySelector('.lv-title')).toHaveTextContent('Aims for +30% to Cold Resistance');
    expect(document.querySelector('.lv-meta')).toHaveTextContent('2 of 3 wanted mods');
  });

  // Gloves asking for Life and two resistances: the Life came off, the suffixes were full, and the Exalted Orb's card still said
  // "Aims for Cold or Fire or Lightning Resistance", while the Life was the one wanted mod it could add (2026-12-29).
  it('the heading names the mod its orb can add when the ones its level aims for have no slot to land in', () => {
    const goal = goalOf(life, fire, cold);
    const full = at('F', { present: [cold], junkSuffixes: 2, action: 'Exalt', expectedCost: 5 });
    const back = at('B', { present: [life, cold], junkSuffixes: 2, action: 'Annul', expectedCost: 3 });
    const next = at('A', { present: [life, cold], junkSuffixes: 1, action: 'Exalt', expectedCost: 2 });
    const from = at('H', { isStart: true, present: [life], junkSuffixes: 2, action: 'Chaos' });
    const other = at('A2', { present: [life, fire], junkSuffixes: 1, action: 'Exalt', expectedCost: 2 });
    const all = [from, full, back, next, other, goal];
    const plan = { ...m, nodes: all, edges: [edge('H', 'F', 0.1, 'Chaos'), edge('H', 'A', 0.45, 'Chaos'), edge('H', 'A2', 0.45, 'Chaos'), edge('A2', 'G', 1, 'Exalt'), edge('F', 'B', 1, 'Exalt'), edge('B', 'A', 1, 'Annul'), edge('A', 'G', 1, 'Exalt')] } as unknown as EngineMarkovResult;
    render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={goal}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t.replace(/X/g, '30')], level: () => 60 }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    expect(document.querySelector('.lv-title')).toHaveTextContent('Aims for +30% to Cold Resistance or +30% to Fire Resistance');
    const lost = [...document.querySelectorAll('li.fl-out')].find((li) => li.querySelector('.mc-removed')?.textContent?.includes('Life'))!;
    fireEvent.click(lost.querySelector('button.sc-link')!);
    expect(document.querySelector('.fl-from')).not.toHaveTextContent('maximum Life');
    expect(document.querySelector('.lv-title')?.textContent).toMatch(/^(Step )?[\d. ]*Aims for \+30 to maximum Life$/);
  });

  // "Anything except mods I don't want" on boots: an Exalted Orb that lands an okay prefix 60% of the time and Movement Speed 17%
  // said it aims for Movement Speed, the mod most other cards of its level still wait for (2026-12-29).
  it('the heading never leaves out the wanted mod its orb is likeliest to land', () => {
    const okay = { text: 'Any okay prefix', type: 'prefix', okay: true } as never;
    const goal = goalOf(speed, okay, okay);
    const from = at('H', { isStart: true, present: [okay], junkPrefixes: 2, action: 'Chaos' });
    const roomy = at('E', { present: [okay], junkPrefixes: 1, action: 'Exalt', expectedCost: 5 });
    const two = at('O', { present: [okay, okay], junkPrefixes: 1, action: 'Chaos', expectedCost: 3 });
    const fast = at('F', { present: [speed, okay], junkPrefixes: 1, action: 'Chaos', expectedCost: 2 });
    const plan = { ...m, nodes: [from, roomy, two, fast, goal], edges: [edge('H', 'F', 0.95, 'Chaos'), edge('H', 'E', 0.05, 'Chaos'), edge('E', 'O', 0.8, 'Exalt'), edge('E', 'F', 0.2, 'Exalt'), edge('O', 'G', 1, 'Chaos'), edge('F', 'G', 1, 'Chaos')] } as unknown as EngineMarkovResult;
    render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={goal}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t.replace(/X/g, '30')], level: () => 60 }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    expect(document.querySelector('.lv-title')).toHaveTextContent(/Aims for 30% increased Movement Speed$/);
    fireEvent.click([...document.querySelectorAll('li.fl-out')].find((li) => !li.querySelector('.mc-mods')?.textContent?.includes('Movement Speed'))!.querySelector('button.sc-link')!);
    expect(document.querySelector('.lv-title')).toHaveTextContent(/Aims for Any okay prefix or 30% increased Movement Speed$/);
  });

  const why = (i: number) => document.querySelectorAll('li.fl-out')[i]!.querySelector('.fl-pct')!.textContent;
  it('says a side has no slot left only when this roll filled it, and counts the slots', () => {
    const goal = goalOf(life, fire);
    // The suffixes were full before the Chaos Orb, and are after it.
    const full = card(at('H', { isStart: true, present: [life], junkSuffixes: 3, action: 'Chaos' }), [
      [at('A', { present: [], junkPrefixes: 1, junkSuffixes: 3, action: START_OVER }), 0.5], [at('B', { present: [life], junkSuffixes: 2, junkPrefixes: 1, action: 'Exalt' }), 0.5],
    ], goal);
    expect(full.map((o) => o.next).join()).not.toContain('slot left');
    cleanup();
    const last = card(at('H', { isStart: true, present: [life], junkSuffixes: 2, action: 'Exalt' }), [[at('A', { present: [life], junkSuffixes: 3, action: 'Annul' }), 1]], goal);
    expect(last).toHaveLength(1);
    expect(why(0)).toContain('No suffix slot left for +30% to Fire Resistance.');
    cleanup();
    card(at('H', { isStart: true, present: [life], junkSuffixes: 1, action: 'Exalt' }), [[at('A', { present: [life], junkSuffixes: 2, action: 'Annul' }), 1]], goalOf(life, fire, cold));
    expect(why(0)).toContain('Only one suffix slot left for two mods.');
    cleanup();
    // Two missing and no slot: it named the first alone (2026-12-30).
    card(at('H', { isStart: true, present: [life], junkSuffixes: 2, action: 'Exalt' }), [[at('A', { present: [life], junkSuffixes: 3, action: 'Annul' }), 1]], goalOf(life, fire, cold));
    expect(why(0)).toContain('No suffix slot left for two mods.');
  });

  it('the keep note names what each offer adds, and says a tie is one', () => {
    card(at('H', { isStart: true, present: [fire], action: 'Desecrate', keepsOne: true }), [
      [at('A', { present: [fire, life], desecratedTarget: '+# to maximum Life', action: 'Exalt', expectedCost: 5 }), 0.2],
      [at('B', { present: [fire], junkPrefixes: 1, desecratedJunk: 'prefix', action: 'Annul', expectedCost: 9 }), 0.4],
      [at('C', { present: [fire], junkSuffixes: 1, desecratedJunk: 'suffix', action: 'Annul', expectedCost: 9.000000001 }), 0.4],
    ], goalOf(life, fire, cold));
    expect(document.querySelector('.fl-keep')).toHaveTextContent('1. +30 to maximum Life 2. Anything else, it costs the same');
    expect(document.body.textContent).toContain('Keep +30 to maximum Life, to finish');
    expect(document.body.textContent).not.toContain('+X');
  });

  // A Talisman's bone on the Mark: every wanted mod it can offer comes off again, so the card drew "100% Junk prefix" alone under "Aims for
  // Cold Damage", and nothing said what a Cold Damage among the three is worth (2026-12-31).
  it('a bone whose one result is junk says what a wanted mod among the three is worth', () => {
    const wants = goalOf(life, fire, cold), mark = at('H', { isStart: true, present: [life], action: 'Desecrate', abyssMark: true, keepsOne: true });
    const bone = (x: object) => ({ present: [life], action: 'Annul (Omen of Light)', expectedCost: 9, ...x });
    const junk = at('J', bone({ junkSuffixes: 1, desecratedJunk: 'suffix' }));
    card(mark, [[junk, 0.6], [at('C', bone({ present: [life, cold], desecratedTarget: '+#% to Cold Resistance' })), 0.4]], wants);
    expect(document.querySelectorAll('.fl-out')).toHaveLength(1);
    expect(document.querySelector('.fl-keep')).toHaveTextContent(/Keep any of them: it costs the same\.\s*Here \+\S+% to Cold Resistance counts as junk/);
    expect(document.querySelector('.lv-title')).toHaveTextContent(/Fill suffix slots$/);
  });

  it('the keep note names the wanted mod where the bone always shows it (2026-12-30)', () => {
    // A quiver's boss omen with three mods in its pool: "100%, done!" and not a word on which of the three to keep.
    card(at('H', { isStart: true, present: [fire], action: 'Desecrate', keepsOne: true }), [
      [at('A', { present: [fire, life], desecratedTarget: '+# to maximum Life', action: 'Exalt', expectedCost: 5 }), 1],
    ], goalOf(life, fire, cold));
    expect(document.querySelector('.fl-keep')).toHaveTextContent('It shows three mods and you keep one. Pick the first one you’re offered:1. +30 to maximum Life');
    cleanup();
    // Junk for certain asks nothing.
    card(at('H', { isStart: true, present: [fire], action: 'Desecrate', keepsOne: true }), [
      [at('B', { present: [fire], junkPrefixes: 1, desecratedJunk: 'prefix', action: 'Annul', expectedCost: 9 }), 1],
    ], goalOf(life, fire, cold));
    expect(document.querySelector('.fl-keep')).toBeNull();
  });

  it('a chance of a bone on a full item is weighed against the other offers after the same mod came off, each by its name (2026-12-29)', () => {
    card(at('H', { isStart: true, present: [fire, life], junkPrefixes: 2, junkSuffixes: 2, action: 'Desecrate (on a full item) + Omen of Dextral Necromancy', keepsOne: true }), [
      [at('A', { present: [life], junkPrefixes: 2, junkSuffixes: 3, desecratedJunk: 'suffix', action: 'Annul', expectedCost: 9 }), 0.3],
      [at('B', { present: [life, cold], junkPrefixes: 2, junkSuffixes: 2, desecratedTarget: '+#% to Cold Resistance', action: 'Exalt', expectedCost: 7 }), 0.1],
      [at('C', { present: [fire, life], junkPrefixes: 2, junkSuffixes: 2, desecratedJunk: 'suffix', action: 'Annul', expectedCost: 5 }), 0.6],
    ], goalOf(life, fire, cold));
    const keeps = [...(document.body.textContent ?? '').matchAll(/Keep ([^,]*), to finish/g)].map((x) => x[1]);
    expect(keeps.sort()).toEqual(['+30% to Cold Resistance', 'any other suffix']);
    expect(document.body.textContent).not.toMatch(/Keep (nothing you need|[^,]* removed)/);
  });

  // "Anything except mods I don't want": over half of a glove's bone tries swap one okay suffix for another, and started over with no
  // reason; the pick list called "Junk: low Fire Resistance" what the card draws as "Unwanted: low Fire Resistance" (2026-12-30).
  it('on a craft of mods to avoid, a bone that swaps one okay mod for another says why it starts over, and lists a low roll as the card draws it', () => {
    const okay = { text: 'Any okay suffix', type: 'suffix', okay: true } as never;
    const outs = card(at('H', { isStart: true, present: [life, okay, okay], junkSuffixes: 1, action: 'Desecrate (on a full item) + Omen of Dextral Necromancy', keepsOne: true }), [
      [at('A', { present: [life, okay, okay], junkSuffixes: 1, desecratedTarget: 'Any okay suffix', action: START_OVER, expectedCost: 9 }), 0.5],
      [at('B', { present: [life, okay], blocked: [fire], junkSuffixes: 1, desecratedTarget: '+#% to Fire Resistance', action: 'Annul', expectedCost: 4 }), 0.2],
      [at('D', { present: [life, okay], junkSuffixes: 2, desecratedJunk: 'suffix', action: 'Annul', expectedCost: 3 }), 0.1],
      [at('C', { present: [life, okay, okay], junkSuffixes: 0, desecratedTarget: 'Any okay suffix', action: 'Exalt', expectedCost: 2 }), 0.2],
    ], goalOf(life, okay, okay, fire), undefined, undefined, undefined, {}, { prefix: false, suffix: true });
    expect(outs.find((o) => /tart over/.test(o.next))!.next).toMatch(/^No suffix slot left for \+30% to Fire Resistance\./);
    expect(outs.some((o) => o.lines.some((l) => l.includes('Unwanted: low Fire Resistance')))).toBe(true);
    expect(document.querySelector('.fl-keep')).toHaveTextContent('Unwanted: low Fire Resistance');
    expect(document.querySelector('.fl-keep')).not.toHaveTextContent('Junk');
  });

  it('a Whittling card draws two rolls that lead to one card as one, and says how low the desecrated mod sits', () => {
    // The state's own key says it: `lowJunk` counts every junk mod but the bone's.
    const H = encodeState(1, 0, 0, 2, FLAG_JUNK_SUFFIX, 'rare', 0, withFlagLow(0, 1, 0));
    const lo = (under: { level: number; prefixes: number; suffixes: number }[]) => ({ prefixes: 0, suffixes: 0, below: 38, under, lines: [38] });
    const outs = card(at(H, { isStart: true, present: [life], junkSuffixes: 2, desecratedJunk: 'suffix', lowJunk: lo([]), action: 'Chaos + Omen of Whittling' }), [
      [at('A', { present: [life], junkSuffixes: 1, junkPrefixes: 1, lowJunk: lo([{ level: 38, prefixes: 1, suffixes: 0 }]), action: 'Annul' }), 0.5],
      [at('B', { present: [life], junkSuffixes: 1, junkPrefixes: 1, lowJunk: lo([]), action: 'Annul' }), 0.5],
    ], goalOf(life, fire));
    expect(outs).toHaveLength(1);
    expect(outs[0]!.pct).toMatch(/^≈?100%/);
    const from = [...document.querySelectorAll('.fl-from .mc-mods > li.mc-junk')].map((l) => l.textContent);
    expect(from[0]).toContain('modifier level 38+');
    expect(from[1]).toMatch(/^SJunk suffix \(under modifier level 38/);
  });

  it('landing or losing the second of two mods it can’t tell apart is one change, not three (2026-12-29)', () => {
    const [F, L] = ['+X% to Fire Resistance', '+X% to Lightning Resistance'];
    const twins: FinishOf = Object.assign(() => [], { twins: new Map([[F, [F, L]], [L, [F, L]]]) });
    const changes = () => [...document.querySelectorAll('li.fl-out')].map((o) => [...o.querySelectorAll('.mc-added, .mc-removed')].map((l) => `${l.classList.contains('mc-added') ? '+' : '-'}${/Fire.*Lightning|Fire|Lightning|Junk/.exec(l.textContent ?? '')?.[0].replace(/ Resistance.* to /, '/')}`).sort().join());
    card(at('H', { isStart: true, present: [fire], junkSuffixes: 1, action: 'Chaos' }), [
      [at('A', { present: [fire, lightning], action: 'Exalt', expectedCost: 5 }), 0.5], [at('B', { present: [fire], junkPrefixes: 1, action: 'Exalt', expectedCost: 5 }), 0.5],
    ], goalOf(life, fire), twins);
    expect(changes().sort()).toEqual(['+Fire/Lightning,-Junk', '+Junk,-Junk']);
    cleanup();
    card(at('H', { isStart: true, present: [fire, lightning], action: 'Annul' }), [[at('A', { present: [fire], action: 'Exalt', expectedCost: 5 }), 1]], goalOf(life, fire), twins);
    expect(changes()).toEqual(['-Fire/Lightning']);
  });

  // A bow's bone on full prefixes: the plan wants low junk for the Omen of Whittling to take, and the heading named a Physical Damage
  // that comes up 1 time in 21,934 (2026-12-31).
  it.each([[5, 'Aims for a low-level junk suffix, for Whittling to remove'], [1, 'Aims for +30% to Fire Resistance']])(
    'a bone played for low junk says so, unless the wanted mod it can show is the cheaper way on (%i ex)', (wanted, heading) => {
      const junk = (b: number, action: string, expectedCost: number) => at(encodeState(1, 0, 0, 1, FLAG_JUNK_SUFFIX, 'rare', 0, withFlagLow(0, 1, b)),
        { present: [life], junkSuffixes: 1, desecratedJunk: 'suffix', lowJunk: { prefixes: 0, suffixes: 0, below: 38, under: [], lines: [38] }, action, expectedCost });
      card(at('H', { isStart: true, present: [life], action: 'Desecrate', expectedCost: 9 }), [
        [junk(0, 'Chaos + Omen of Whittling', 4), 0.7], [junk(-1, 'Annul', 6), 0.29],
        [at('W', { present: [life, fire], desecratedTarget: '+#% to Fire Resistance', action: 'Annul', expectedCost: wanted }), 0.01],
      ], goalOf(life, fire, cold));
      expect(document.querySelector('.lv-one .lv-title, .lv-title')).toHaveTextContent(heading);
    });

  // A focus with two junk prefixes and two junk suffixes: 63 in 100 read "One suffix you don't need was swapped for another", the
  // rolls that swapped a prefix counted in it (2026-12-31).
  it.each([[2, 2, 'One mod was swapped for another, and nothing you still need landed.'], [0, 2, 'One suffix you don’t need was swapped for another.']])(
    'a Chaos Orb on %i junk prefixes and %i junk suffixes names a side only where every roll it counts swapped that one', (junkPrefixes, junkSuffixes, said) => {
      const lo = (p: number, s: number) => ({ junkPrefixes, junkSuffixes, lowJunk: { prefixes: p, suffixes: s, below: 38, under: p + s ? [{ level: 38, prefixes: p, suffixes: s }] : [], lines: [38] } });
      const same = [at('H', { isStart: true, present: [life], ...lo(0, 0), action: 'Chaos' }), at('S', { present: [life], ...lo(0, 1), action: 'Chaos' }),
        ...(junkPrefixes ? [at('P', { present: [life], ...lo(1, 0), action: 'Chaos' })] : [])];
      const next = at('A', { present: [life, fire], ...lo(0, 0), action: 'Annul', expectedCost: 2 }), goal = goalOf(life, fire);
      const plan = { ...m, nodes: [...same, next, goal], edges: [...same.flatMap((n) => [...same.map((to) => edge(n.key, to.key, 0.6 / same.length, 'Chaos')), edge(n.key, 'A', 0.4, 'Chaos')]), edge('A', 'G', 1, 'Annul')] } as unknown as EngineMarkovResult;
      render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={goal} caps={{ prefixes: 3, suffixes: 3 }}
        look={{ base: 'Ruby Ring', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
      expect([...document.querySelectorAll('li.fl-out')].map((o) => o.textContent).filter((t) => t?.includes('swapped')).map((t) => /One .*?another[^.]*\./.exec(t)![0])).toEqual([said]);
    });

  it.each([undefined, 'suffix'] as const)('a Whittling roll that swaps a junk mod for one at another level marks both (part 2 side: %s, 2026-12-29)', (later) => {
    const lo = (n: number) => ({ prefixes: 0, suffixes: n, below: 38, under: n ? [{ level: 38, prefixes: 0, suffixes: n }] : [], lines: [38] });
    const W = 'Chaos + Omen of Whittling';
    card(at('H', { isStart: true, junkSuffixes: 3, lowJunk: lo(3), action: W }), [
      [at('A', { junkSuffixes: 3, lowJunk: lo(2), action: W, expectedCost: 5 }), 1],
    ], goalOf(life), undefined, later);
    const marked = (c: string) => [...document.querySelectorAll(`li.fl-out .mc-${c}`)].map((l) => l.textContent);
    expect(marked('added')).toEqual([expect.stringContaining('modifier level 38+')]);
    expect(marked('removed')).toHaveLength(1);
  });

  it('says how low a mod left for part 2 sits too: two rolls to two cards were drawn alike (2026-12-29)', () => {
    const lo = (n: number) => ({ prefixes: 0, suffixes: n, below: 38, under: n ? [{ level: 38, prefixes: 0, suffixes: n }] : [], lines: [38] });
    const W = 'Chaos + Omen of Whittling';
    card(at('H', { isStart: true, junkSuffixes: 3, lowJunk: lo(3), action: W }), [
      [at('A', { junkSuffixes: 3, lowJunk: lo(1), action: W, expectedCost: 5 }), 0.5], [at('B', { junkSuffixes: 3, lowJunk: lo(0), action: W, expectedCost: 4 }), 0.5],
    ], goalOf(life), undefined, 'suffix');
    const drawn = [...document.querySelectorAll('li.fl-out')].map((o) => [...o.querySelectorAll('.mc-mods > li.mc-suffix:not(.mc-removed)')].map((l) => /under|38\+/.exec(l.textContent ?? '')?.[0]).join());
    expect(drawn.sort()).toEqual(['38+,38+,38+', 'under,38+,38+']);
    expect(document.querySelector('.fl-from')).toHaveTextContent('Suffix, for part 2 (under modifier level 38');
  });

  it('two cards that draw the same item with another move each say how low its junk sits, in every level (2026-12-29)', () => {
    const lo = (n: number) => ({ junkSuffixes: 2, lowJunk: { prefixes: 0, suffixes: n, below: 38, under: n ? [{ level: 38, prefixes: 0, suffixes: n }] : [], lines: [38] } });
    const items = () => [...document.querySelectorAll('li.fl-out')].map((o) => `${[...o.querySelectorAll('.mc-mods > li.mc-junk')].map((l) => `${l.classList.contains('mc-added') ? '+' : l.classList.contains('mc-removed') ? '-' : ''}${/under|38\+/.exec(l.textContent ?? '')?.[0] ?? ''}`).join()} ${/Next: (\w+)/.exec(o.textContent ?? '')?.[1]}`);
    // The same level: a Chaos Orb that swaps one junk suffix for one at another level leads to the look-alike, and marks both.
    card(at('H', { isStart: true, ...lo(2), action: 'Chaos' }), [
      [at('A', { ...lo(1), action: 'Exalt', expectedCost: 5 }), 0.6], [at('B', { ...lo(0), action: 'Exalt', expectedCost: 5 }), 0.4],
    ], goalOf(life));
    expect(items().sort()).toEqual(['38+,38+ Greater', 'under,+38+,- Greater'].map((x) => x.replace('Greater', 'Exalted')).sort());
    expect(document.querySelector('.fl-from')).toHaveTextContent('under modifier level 38');
    cleanup();
    // The next level: Life lands beside junk at two levels, and each goes to its own card.
    card(at('H', { isStart: true, junkSuffixes: 1, action: 'Chaos' }), [
      [at('A', { present: [life], ...lo(1), action: 'Exalt', expectedCost: 5 }), 0.6], [at('B', { present: [life], ...lo(0), action: 'Annul', expectedCost: 5 }), 0.4],
    ], goalOf(life, fire));
    expect(items().map((x) => x.replace(/\+|-/g, ''))).toEqual(['under,38 Exalted', '38,38 Orb']);
  });

  // "Any 2 of" the resistances: the solver keeps the copy as a mod in the way. Drawn as "Junk suffix" the item read as another card's.
  it('the second copy of a mod of an "any 2 of" group is named too (2026-12-29)', () => {
    card(at('H', { isStart: true, present: [fire], obstacles: [{ ...(fire as object), essence: true } as never], junkSuffixes: 1, action: 'Chaos' }), [
      [at('A', { present: [fire], junkSuffixes: 2, action: 'Annul' }), 1],
    ], goalOf(fire, cold));
    expect([...document.querySelectorAll('.fl-from .mc-junk')].map((x) => x.textContent)).toEqual(['SJunk: second Fire Resistance', 'SJunk suffix']);
    expect(document.querySelector('li.fl-out .mc-removed')).toHaveTextContent('Junk: second Fire Resistance');
  });

  it('and keeps that name on the finished item: the orb did not touch it (2026-12-30)', () => {
    const copy = { ...(fire as object), essence: true } as never;
    const [out] = card(at('H', { isStart: true, present: [fire], obstacles: [copy], action: 'Exalt' }), [
      [at('G', { present: [fire, life], obstacles: [copy], isGoal: true }), 1],
    ], goalOf(fire, life));
    expect(out!.lines).toContain('=SJunk: second Fire Resistance');
  });

  // A ring's Chaos Orb: 13% drew the item unchanged with "Starting over is cheaper", 37% the same item with "use the same orb again".
  it('a roll that sets the item aside for how low its new junk sits says so, on both items (2026-12-29)', () => {
    const lo = (n: number) => ({ junkSuffixes: 2, lowJunk: { prefixes: 0, suffixes: n, below: 38, under: n ? [{ level: 38, prefixes: 0, suffixes: n }] : [], lines: [38] } });
    card(at('H', { isStart: true, ...lo(1), action: 'Chaos' }), [[at('A', { ...lo(0), action: START_OVER }), 0.5], [at('B', { present: [life], action: 'Annul' }), 0.5]], goalOf(life, fire));
    expect(document.querySelector('.fl-from')).toHaveTextContent('under modifier level 38');
    const out = [...document.querySelectorAll('li.fl-out')].find((o) => /tart(ing)? over/.test(o.textContent ?? ''))!;
    expect(out.querySelector('.mc-added')).toHaveTextContent('modifier level 38+');
    expect(out.querySelector('.mc-removed')).not.toBeNull();
  });

  it('a bone\'s junk that lands under the Whittling line and one that lands above it are two results, each with its level and its next card', () => {
    const lo = { prefixes: 0, suffixes: 0, below: 38, under: [], lines: [38] };
    const landed = (b: number, action: string) => at(encodeState(1, 0, 0, 1, FLAG_JUNK_SUFFIX, 'rare', 0, withFlagLow(0, 1, b)),
      { present: [life], junkSuffixes: 1, desecratedJunk: 'suffix', lowJunk: lo, action });
    // A low roll of a wanted mod: under the line it says so, and above it too, as the plan keeps where they sit (`keepsLowRolls`).
    const low = (b: number, action: string) => at(encodeState(1, 2, 0, 0, FLAG_NONE, 'rare', 0, withBlockedLow(0, 1, 1, b)),
      { present: [life], blocked: [fire], lowJunk: lo, action });
    card(at('H', { isStart: true, present: [life], action: 'Desecrate', keepsOne: true }), [
      [landed(0, 'Chaos + Omen of Whittling'), 0.5], [landed(-1, 'Annul'), 0.2], [low(0, 'Chaos + Omen of Whittling'), 0.2], [low(-1, 'Annul'), 0.1],
    ], goalOf(life, fire));
    const outs = [...document.querySelectorAll('li.fl-out')].filter((o) => o.querySelector('.mc-added')).map((o) => `${/\d+%/.exec(o.querySelector('.fl-pct')!.textContent)![0]} ${o.querySelector('.mc-added .mc-t')!.textContent}`);
    expect(outs.sort()).toEqual([
      expect.stringMatching(/^10% Junk: low Fire Resistance \(blocks yours\) \(modifier level 38\+/),
      expect.stringMatching(/^20% Junk suffix \(modifier level 38\+/),
      expect.stringMatching(/^20% Junk: low Fire Resistance \(blocks yours\) \(under modifier level 38/),
      expect.stringMatching(/^50% Junk suffix \(under modifier level 38/),
    ]);
  });

  it('a reforge that misses marks the fractured mod it made as new, and the one it took as gone', () => {
    const from = at('H', { isStart: true, junkSuffixes: 3, action: 'Eternal Gold (on a junk suffix)' });
    const outs = card(from, [[at('A', { junkSuffixes: 3, fracturedJunk: 'suffix', action: 'Annul' }), 1]], goalOf(fire));
    expect(outs[0]!.lines.sort()).toEqual(['+FSJunk suffix', '-SJunk suffix', '=SJunk suffix', '=SJunk suffix']);
  });

  it('a card with every wanted mod on finishes its part, where another part follows (2026-12-29)', () => {
    const steps = [at('H', { isStart: true, rarity: 'magic', present: [fire], action: 'Regal' }), at('G', { isGoal: true, present: [fire], action: undefined, expectedCost: 0 })];
    const one = { ...m, nodes: steps, edges: [edge('H', 'G', 1)] } as unknown as EngineMarkovResult;
    const title = (more: boolean, lock = false) => {
      render(<LevelLadder more={more} stage={0} levels={levelsOf(one)} steps={walkthrough(one, (n) => n.key, LADDER_CARDS)} goal={steps[1]} caps={{ prefixes: 3, suffixes: 3 }}
        look={{ base: 'Ruby Ring', wanted: (w) => [w], ...(lock ? { lockIn: { mod: '+X% to Fire Resistance', success: 0.25 } } : {}) }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
      const said = document.querySelector('.lv-title')!.textContent;
      cleanup();
      return said;
    };
    expect(title(true)).toBe('Finish part 1');
    expect(title(false)).toBe('Finish the item');
    // Fracture first's part 0 only rolls the mod to lock: every other mod is still to come (2026-12-30).
    expect(title(true, true)).toBe('Finish the roll');
  });

  it('a title says which Rarity of Items found it aims for, where a prefix and a suffix of it are asked for (2026-12-29)', () => {
    const rarity = (type: 'prefix' | 'suffix') => ({ text: '#% increased Rarity of Items found', type }) as never;
    const said = { prefix: '(12–15)% increased Rarity of Items found', suffix: '(11–14)% increased Rarity of Items found' };
    const steps = [at('H', { isStart: true, present: [rarity('suffix')], action: 'Exalt' }), at('G', { isGoal: true, present: [rarity('prefix'), rarity('suffix')], action: undefined, expectedCost: 0 })];
    const two = { ...m, nodes: steps, edges: [edge('H', 'G', 1)] } as unknown as EngineMarkovResult;
    render(<LevelLadder levels={levelsOf(two)} steps={walkthrough(two, (n) => n.key, LADDER_CARDS)} goal={steps[1]} caps={{ prefixes: 3, suffixes: 3 }}
      look={{ base: 'Ruby Ring', bothSides: () => true, wanted: (_, side) => [said[side ?? 'suffix']] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    expect(document.querySelector('.lv-title')).toHaveTextContent(/^Aims for \(12–15\)% increased Rarity of Items found \(prefix\)$/);
    // The whole plan's heading too: it read "Finish the item".
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole plan' }));
    expect(document.querySelector('.lv-title')).toHaveTextContent(/^Aims for \(12–15\)% increased Rarity of Items found \(prefix\)$/);
    fireEvent.click(screen.getByRole('button', { name: 'Show one step at a time' }));
    cleanup();
    // The words of a miss name that side's numbers too: its places are full, or it landed too low.
    const more = (to: Partial<EnginePolicyNode>) => {
      const with2 = [{ ...steps[0]!, junkPrefixes: 2, junkSuffixes: 1 }, at('A', { present: [rarity('suffix')], junkPrefixes: 2, junkSuffixes: 1, ...to }), steps[1]!];
      const plan = { ...m, nodes: with2, edges: [edge('H', 'A', 1), edge('A', 'G', 1)] } as unknown as EngineMarkovResult;
      render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={steps[1]} caps={{ prefixes: 3, suffixes: 3 }}
        look={{ base: 'Ruby Ring', bothSides: () => true, wanted: (_, side) => [said[side ?? 'suffix']] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
      const words = document.body.textContent;
      cleanup();
      return words;
    };
    expect(more({ junkPrefixes: 3, action: 'Annul' })).toContain('No prefix slot left for (12–15)% increased Rarity of Items found.');
    expect(more({ blocked: [rarity('prefix')], action: START_OVER })).toContain('(12–15)% increased Rarity of Items found landed below your tier.');
  });

  it('an Orb of Alchemy that lands a low roll again says so: it keeps none of the item\'s mods (2026-12-29)', () => {
    const low = (o: Partial<EnginePolicyNode>) => ({ blocked: [life], junkSuffixes: 2, action: START_OVER, ...o });
    const next = (from: Partial<EnginePolicyNode>, to: Partial<EnginePolicyNode>) => { const o = card(at('H', { isStart: true, rarity: 'magic', action: 'Alchemy', ...from }), [[at('A', to), 1]], goalOf(life))[0]!.next; cleanup(); return o; };
    for (const from of [{ junkPrefixes: 1 }, { blocked: [life] }]) {
      expect(next(from, low({ junkPrefixes: 1 }))).toContain('maximum Life landed below your tier.');
      // Its own low roll is the reason, not the places the others took.
      expect(next(from, low({ junkPrefixes: 2, junkSuffixes: 1 }))).toContain('maximum Life landed below your tier.');
    }
  });

  it('an Orb of Alchemy that fills a side again says so, though it was full before (2026-12-30)', () => {
    const next = (action: string) => {
      const o = card(at('H', { isStart: true, rarity: 'magic', junkPrefixes: 3, action }), [[at('A', { junkPrefixes: 3, junkSuffixes: 1, action: START_OVER }), 1]], goalOf(life))[0]!.next;
      cleanup();
      return o;
    };
    expect(next('Alchemy')).toContain('No prefix slot left for +30 to maximum Life.');
    // Another orb found it full and did not do it.
    expect(next('Regal')).not.toContain('slot left');
  });

  it('a bone on a full item that swaps a low roll for another low one says so (2026-12-30)', () => {
    const from = at('H', { isStart: true, blocked: [life], junkPrefixes: 2, action: 'Desecrate (Sinistral, on full prefixes)', keepsOne: true });
    const o = card(from, [[at('A', { blocked: [life], junkPrefixes: 2, desecratedTarget: '+# to maximum Life', action: START_OVER }), 0.5],
      [at('B', { blocked: [life], junkPrefixes: 2, desecratedJunk: 'prefix', action: START_OVER }), 0.5]], goalOf(life));
    const next = (low: boolean): string => o.find((x) => x.lines.some((l) => /^.DPJunk: low/.test(l)) === low)!.next;
    expect(next(true)).toContain('maximum Life landed below your tier.');
    // The low roll the bone left alone is no news.
    expect(next(false)).not.toContain('landed below your tier');
  });

  it('a second copy of a mod landing beside the essence\'s is one mod added, not two for one (2026-12-29)', () => {
    const essence = { ...(life as unknown as object), essence: true } as never;
    const outs = card(at('H', { isStart: true, present: [essence], junkPrefixes: 1, action: 'Exalt' }), [[at('A', { present: [life, essence], junkPrefixes: 1, action: 'Annul' }), 1]], goalOf(life, fire));
    expect(outs[0]!.lines.filter((l) => !l.startsWith('='))).toEqual(['+PJunk: second maximum Life']);
  });

  it('the rolled Lightning Damage landing beside the Essence\'s takes nothing off (2026-12-30)', () => {
    // The two print their numbers differently, so the solver keeps the Essence's as a mod in the way.
    const mod = (text: string, o = {}) => ({ text, type: 'prefix', ...o }) as never;
    const rolled = mod('Adds 1 to # Lightning Damage'), essence = 'Adds # to # Lightning Damage';
    const outs = card(at('H', { isStart: true, present: [mod(essence, { essence: true })], junkPrefixes: 1, action: 'Exalt' }),
      [[at('A', { present: [rolled], obstacles: [mod(essence)], junkPrefixes: 1, action: 'Annul' }), 1]], goalOf(rolled, fire));
    const l = outs[0]!.lines;
    expect(l.filter((x) => x.startsWith('-'))).toEqual([]);
    expect(l.filter((x) => x.startsWith('+'))).toHaveLength(1);
    expect(l.join()).toMatch(/Junk: second .*Lightning Damage/);
    expect(l).toContain('=PJunk prefix');
  });

  it('the essence\'s mod beside a rolled "Fire or Lightning" is no second one: the other may have landed (2026-12-30)', () => {
    const [F, L] = ['+X% to Fire Resistance', '+X% to Lightning Resistance'];
    const twins: FinishOf = Object.assign(() => [], { twins: new Map([[F, [F, L]], [L, [F, L]]]) });
    const essence = { ...(fire as unknown as object), essence: true } as never;
    const held = at('H', { isStart: true, present: [essence], action: 'Exalt' });
    const one = card(held, [[at('A', { present: [fire, essence], action: 'Annul' }), 1]], goalOf(life, fire), twins);
    expect(one[0]!.lines.filter((l) => /Junk/.test(l)).map((l) => l.replace(/^[=+]S/, ''))).toEqual(['Junk: Fire Resistance']);
    cleanup();
    // Both rolled ones there: the item does hold Fire twice.
    const both = card(held, [[at('A', { present: [fire, lightning, essence], action: 'Annul' }), 1]], goalOf(life, fire), twins);
    expect(both[0]!.lines.filter((l) => /Junk/.test(l)).map((l) => l.replace(/^[=+]S/, ''))).toEqual(['Junk: second Fire Resistance']);
  });

  it('a bone\'s copy of the essence\'s mod is the green one: it is NEW when it lands, and struck out when it comes off (2026-12-29)', () => {
    const essence = { ...(life as unknown as object), essence: true } as never;
    const one = at('H', { isStart: true, present: [essence], junkPrefixes: 1, action: 'Desecrate with a Preserved Rib' });
    const two = { present: [life, essence], junkPrefixes: 1, desecratedTarget: (life as unknown as { text: string }).text };
    const landed = card(one, [[at('A', { ...two, action: 'Annul' }), 1]], goalOf(life, fire));
    expect(landed[0]!.lines.filter((l) => l.startsWith('+'))).toEqual(['+DP1+30 to maximum Life']);
    expect(landed[0]!.lines).toContain('=PJunk: second maximum Life');
    expect(landed[0]!.lines.some((l) => l.startsWith('-'))).toBe(false);
    cleanup();
    const off = card(at('H', { isStart: true, ...two, action: 'Annul' }), [[at('B', { present: [essence], junkPrefixes: 1, action: 'Exalt' }), 1]], goalOf(life, fire));
    expect(off[0]!.lines.filter((l) => l.startsWith('-'))).toHaveLength(1);
    expect(off[0]!.lines.find((l) => l.startsWith('-'))).not.toContain('second');
    expect(off[0]!.lines.some((l) => l.startsWith('+'))).toBe(false);
  });

  it('calls an Alloy\'s mod crafted, not an essence\'s (2026-12-29)', () => {
    const made = { ...(life as unknown as object), essence: true } as never;
    const outs = card(at('H', { isStart: true, junkSuffixes: 1, action: 'Perfect Essence' }), [[at('A', { present: [made], junkSuffixes: 1, action: 'Annul' }), 1]], goalOf(life, fire), undefined, undefined, undefined, { notEssence: () => true });
    expect(outs[0]!.lines).toContain('+P+30 to maximum Life (crafted)');
    expect(document.querySelector('.fl-outs .mc-tag')).toHaveAttribute('title', 'Prefix');
  });

  it('counts the tries of its own cards, a start over leading back to them (2026-12-29)', () => {
    // The part opens with a junk mod to mark, 1 try in 8. The Rare the part asks for has none, so an Exalted Orb lands one first.
    const goal = goalOf(life, fire);
    const anew = at('T', { present: [life], isRestart: true });
    const held = at('H', { isStart: true, present: [life], junkSuffixes: 1, action: 'Chaos' });
    const clean = { ...m, nodes: [at('T', { present: [life], isStart: true, action: 'Exalt' }), { ...held, isStart: false }, { ...anew, key: 'Z' }, goal],
      edges: [edge('T', 'H', 1), edge('H', 'G', 0.125), edge('H', 'T', 0.875)] } as unknown as EngineMarkovResult;
    const said = (part: EngineMarkovResult): string | null | undefined => {
      cleanup();
      render(<LevelLadder levels={levelsOf(part, clean)} steps={walkthrough(part, (n) => n.key, LADDER_CARDS)} goal={goal} caps={{ prefixes: 3, suffixes: 3 }}
        look={{ base: 'Ruby Ring', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate />);
      return document.querySelector('.lv-cost')?.textContent;
    };
    // The Chaos Orb leaves the clean item itself, which has a card then (`withCleanItem`): 8 of them, and 7 Exalted Orbs.
    expect(said({ ...m, nodes: [held, anew, goal], edges: [edge('H', 'G', 0.125), edge('H', 'T', 0.875)] }))
      .toMatch(/^This step: ≈15 tries, about [^,]*$/);
    // A start over makes part 1 again, which leaves the same junk (trueRestart.ts): every try is a Chaos Orb. Until
    // 2026-12-30 it led to the clean item, and 7 Exalted Orbs with no card were added.
    expect(said({ ...m, nodes: [held, at('R', { present: [life], junkSuffixes: 2, action: START_OVER }), anew, goal], edges: [edge('H', 'G', 0.125), edge('H', 'R', 0.875), edge('R', 'T', 1)] }))
      .toMatch(/^This step: ≈8 tries, about [^,]*$/);
  });

  it('adds a part 2 drawn from the clean item up to what the part costs, its start overs paid at what they lead to (2026-12-30)', () => {
    // Half the Exalted Orbs (5 ex) finish it; the rest start over for 10 ex and part 2 again, 40 ex from the items part 1 makes.
    const goal = goalOf(life, fire);
    const part = { ...m, nodes: [at('T', { isStart: true, present: [life], action: 'Exalt', actionCost: 5, expectedCost: 30 }),
      at('R', { present: [life], junkSuffixes: 2, action: START_OVER, actionCost: 10, expectedCost: 50 }), { ...goal, expectedCost: 0 }],
      edges: [edge('T', 'G', 0.5), edge('T', 'R', 0.5), edge('R', 'T', 1)] } as unknown as EngineMarkovResult;
    expect(levelsOf(part, part).reduce((a, l) => a + l.spend, 0)).toBeCloseTo(30, 6);
    // Without a part before it, a start over leads to its own first card: 2 orbs and 1 start over.
    expect(levelsOf(part).reduce((a, l) => a + l.spend, 0)).toBeCloseTo(20, 4);
  });

  it('says which junk mod is the second copy: a Chaos Orb that takes it and one that takes the other lead to two moves (2026-12-29)', () => {
    const essence = { ...(fire as unknown as object), essence: true } as never;
    const held = at('H', { isStart: true, present: [fire], obstacles: [essence], junkSuffixes: 1, action: 'Chaos' });
    const outs = card(held, [
      [at('A', { present: [fire], junkPrefixes: 1, junkSuffixes: 1, action: 'Exalt', expectedCost: 5 }), 0.5],
      [at('B', { present: [fire], obstacles: [essence], junkPrefixes: 1, action: 'Annul', expectedCost: 6 }), 0.5],
    ], goalOf(fire, cold));
    const kept = outs.map((o) => o.lines.filter((l) => l.startsWith('=S') && /Junk/.test(l)));
    expect(kept.sort()).toEqual([['=SJunk suffix'], ['=SJunk: second Fire Resistance']]);
  });

  it('aims for every mod its move can finish on, not the one the plan draws as finished (2026-12-29)', () => {
    const goal = goalOf(life, fire);
    const held = at('H', { isStart: true, present: [life], action: 'Exalt' });
    const fin = (key: string, share: number, mod: never) => { const node = at(key, { isGoal: true, present: [life, mod] }); return { share, key, node, finished: node }; };
    const finishOf: FinishOf = Object.assign((k: string) => (k === 'H' ? [fin('a', 0.5, fire), fin('b', 0.5, lightning)] : []), { slots: () => [[fire, lightning, cold]] });
    card(held, [[goal, 0.4], [at('J', { present: [life], junkSuffixes: 1, action: 'Annul', expectedCost: 9 }), 0.6]], goal, finishOf, undefined, () => ({ slot: 1, need: 1, of: ['Fire', 'Lightning', 'Cold'].map((x) => `+X% to ${x} Resistance`) }));
    expect(document.querySelector('.lv-title')?.textContent).toMatch(/Fire Resistance or .*Lightning Resistance$/);
    expect(document.querySelector('.lv-title')?.textContent).not.toContain('Cold');
  });

  it('finishes that leave the same item, one of them with a low roll of a mod already on it, are one result (2026-12-29)', () => {
    const goal = goalOf(life, fire);
    const held = at('H', { isStart: true, present: [life], action: 'Regal' });
    const fin = (key: string, share: number, x: object) => { const node = at(key, { isGoal: true, present: [life, fire], ...x }); return { share, key, node, finished: node }; };
    const outs = card(held, [[goal, 1]], goal, (k) => (k === 'H' ? [fin('a', 0.7, { junkSuffixes: 1 }), fin('b', 0.2, { blocked: [lightning] }), fin('c', 0.1, { junkPrefixes: 1 })] : []));
    expect(outs).toHaveLength(2);
    expect(document.querySelector('.fl-outs .fl-pct')).toHaveTextContent(/^90%/);
  });

  it('a low roll blocks yours only while a mod of its family is missing (2026-12-29)', () => {
    const cold = { text: '+#% to Cold Resistance', type: 'suffix' } as never;
    const on = (present: never[], blocked: never[], goal: EnginePolicyNode): string[] => {
      const outs = card(at('H', { isStart: true, action: 'Exalt' }), [[at('A', { present, blocked, action: 'Annul' }), 1]], goal);
      cleanup();
      return outs[0]!.lines.filter((l) => /low/.test(l)).map((l) => l.replace(/^.S/, ''));
    };
    // The mod itself is missing: blocked. Another resistance: not, whether the one asked for is on the item or not.
    expect(on([], [fire], goalOf(fire))).toEqual(['Junk: low Fire Resistance (blocks yours)']);
    expect(on([fire], [cold], goalOf(fire))).toEqual(['Junk: low Cold Resistance']);
    expect(on([], [cold], goalOf(fire))).toEqual(['Junk: low Cold Resistance']);
    // Both asked for, one on the item: the other one's low roll still blocks.
    expect(on([fire], [cold], goalOf(fire, cold))).toEqual(['Junk: low Cold Resistance (blocks yours)']);
  });

  it('a bone\'s low roll beside an essence\'s copy of the mod: only the low roll is green', () => {
    const essLife = { text: '+# to maximum Life', type: 'prefix', essence: true } as never;
    const outs = card(at('H', { isStart: true, present: [essLife], action: 'Desecrate', keepsOne: true }), [
      [at('A', { present: [essLife], blocked: [{ text: '+# to maximum Life', type: 'prefix' } as never], desecratedTarget: '+# to maximum Life', action: 'Annul' }), 1],
    ], goalOf(speed, essLife));
    expect(outs[0]!.lines.filter((l) => /^.D/.test(l))).toEqual(['+DPJunk: low maximum Life']);
  });

  it('reads what an item lacks off the plan\'s own slots: both mods of an "any 1 of" pair fill one', () => {
    const finishOf: FinishOf = Object.assign(() => [], { slots: () => [[cold]] });
    card(at('H', { isStart: true, present: [life, fire, lightning], action: 'Annul' }), [[at('A', { present: [life, fire], action: 'Exalt' }), 1]], goalOf(life, fire, cold), finishOf);
    expect(document.querySelector('.lv-title')).toHaveTextContent('Aims for +30% to Cold Resistance');
    expect(document.querySelector('.lv-meta')).toHaveTextContent('2 of 3 wanted mods');
  });

  it('names a slot\'s mod once when the game has it twice', () => {
    const finishOf: FinishOf = Object.assign(() => [], { slots: () => [[life, { text: '+30 to maximum Life', type: 'prefix' } as never]] });
    card(at('H', { isStart: true, present: [fire], junkPrefixes: 2, action: 'Exalt' }), [[at('A', { present: [fire], junkPrefixes: 3, action: 'Annul' }), 1]], goalOf(life, fire), finishOf);
    expect(why(0)).toContain('No prefix slot left for +30 to maximum Life.');
  });

  it('a low roll that takes the last slot is said as the low roll, not as a full side', () => {
    const goal = goalOf(life, fire);
    card(at('H', { isStart: true, present: [], junkPrefixes: 2, action: 'Exalt' }), [[at('A', { present: [], junkPrefixes: 2, blocked: [life], action: START_OVER }), 0.5], [at('B', { present: [life], junkPrefixes: 2, action: 'Annul' }), 0.5]], goal);
    expect(document.body.textContent).toContain('+30 to maximum Life landed below your tier.');
    expect(document.body.textContent).not.toContain('slot left');
  });

  it('names the mod that landed too low, not the one the bone took off, and says that one is lost', () => {
    const outs = card(at('H', { isStart: true, present: [fire], junkSuffixes: 2, action: 'Desecrate (Dextral, on full suffixes)', keepsOne: true }), [
      [at('A', { present: [], junkSuffixes: 2, blocked: [cold], action: START_OVER }), 0.5], [at('B', { present: [fire, cold], junkSuffixes: 1, action: 'Exalt' }), 0.5],
    ], goalOf(life, fire, cold));
    expect(outs).toHaveLength(2);
    expect(document.body.textContent).toContain('You lost +30% to Fire Resistance. +30% to Cold Resistance landed below your tier.');
    expect(document.body.textContent).not.toMatch(/Fire Resistance landed|blocks \+30% to Fire/);
  });

  it('does not blame a low roll of a mod the item still holds from its essence', () => {
    const made = { ...(fire as object), essence: true } as never;
    card(at('H', { isStart: true, present: [made, cold], junkSuffixes: 1, action: 'Chaos' }), [
      [at('A', { present: [made], junkSuffixes: 1, blocked: [fire], action: START_OVER }), 0.5], [at('B', { present: [made, cold], junkSuffixes: 0, action: 'Exalt' }), 0.5],
    ], goalOf(life, fire, cold));
    expect(document.querySelector('.fl-over-why')).toHaveTextContent(/cheaper|new white/);
    expect(document.body.textContent).not.toContain('landed below your tier');
  });

  // A helmet with both: "You lost Fire" under a drawing that took "Fire or Lightning" off (2026-12-29).
  it('a bone that took off one of two mods kept as one says both names, as the drawing does', () => {
    const all = ['Fire', 'Lightning'].map((x) => `+X% to ${x} Resistance`);
    const finishOf: FinishOf = Object.assign(() => [], { twins: new Map(all.map((x) => [x, all])) });
    card(at('H', { isStart: true, present: [fire, lightning], junkSuffixes: 1, action: 'Desecrate (Dextral, on full suffixes)', keepsOne: true }), [
      [at('A', { present: [fire], junkSuffixes: 2, desecratedJunk: 'suffix', action: START_OVER }), 0.5], [at('B', { present: [fire, cold], junkSuffixes: 1, desecratedTarget: '+#% to Cold Resistance', action: 'Exalt' }), 0.5],
    ], goalOf(life, fire, cold), finishOf);
    expect(document.body.textContent).toContain('You lost +30% to Fire Resistance or +30% to Lightning Resistance.');
  });

  // The list let the player take a low Life as "any other prefix", up to 16% dearer to go on from than the rest (2026-12-30).
  it('a bone\'s pick list ends with the low roll that would block the mod it is for', () => {
    const goal = goalOf(cold), from = at('H', { isStart: true, junkSuffixes: 3, action: 'Desecrate (Dextral, on full suffixes)', keepsOne: true });
    const miss = at('B', { junkSuffixes: 3, desecratedJunk: 'suffix', action: 'Chaos' }), low = at('C', { junkSuffixes: 2, blocked: [cold], action: 'Annul' });
    const plan = { ...m, nodes: [from, miss, low, goal], edges: [edge('H', 'G', 0.3, from.action), edge('H', 'B', 0.7, from.action), edge('B', 'C', 0.2, 'Chaos'), edge('B', 'G', 0.8, 'Chaos'), edge('C', 'G', 1, 'Annul')] } as unknown as EngineMarkovResult;
    render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={goal} caps={{ prefixes: 3, suffixes: 3 }}
      look={{ base: 'Ruby Ring', wanted: (t) => [t.replace(/X/g, '30')] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    expect(document.querySelector('.fl-keep')!.textContent).toMatch(/1\. \+30% to Cold Resistance 2\. Any other suffix 3\. Junk: low Cold Resistance \(blocks yours\) $/);
  });

  // A shield with the Lightning a Flux turns into Cold: a low Cold beside it stops the Flux, and read as "Anything else, it costs the same" (2026-12-30).
  it('a bone\'s pick list ends with the low roll that would stop the Flux', () => {
    const goal = goalOf(cold), from = at('H', { isStart: true, present: [lightning], blocked: [cold], junkSuffixes: 1, action: 'Desecrate (Dextral, on full suffixes)', keepsOne: true });
    const miss = at('B', { present: [lightning], blocked: [cold], junkSuffixes: 1, desecratedJunk: 'suffix', action: 'Chaos' });
    // A low roll of another resistance the Flux could turn stops it too.
    const other = at('C', { present: [lightning], blocked: [fire], junkSuffixes: 1, action: 'Annul' });
    const finishOf: FinishOf = Object.assign((key: string) => (key === 'H' ? [{ share: 1, key: 'F', node: at('F', { present: [lightning], junkSuffixes: 2, desecratedJunk: 'suffix' }), flux: 'Chilling Flux', finished: goal }] : []), { slots: () => [] });
    const plan = { ...m, nodes: [from, miss, other, goal], edges: [edge('H', 'G', 0.3, from.action), edge('H', 'B', 0.7, from.action), edge('B', 'G', 0.8, 'Chaos'), edge('B', 'C', 0.2, 'Chaos'), edge('C', 'G', 1, 'Annul')] } as unknown as EngineMarkovResult;
    render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={goal} finishOf={finishOf} caps={{ prefixes: 3, suffixes: 3 }}
      look={{ base: 'Ruby Ring', wanted: (t) => [t.replace(/X/g, '30')] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
    expect(document.querySelector('.fl-keep')!.textContent).toMatch(/\. Any other suffix \d\. Junk: low Cold Resistance \(blocks yours\) \d\. Junk: low Fire Resistance \(blocks yours\) $/);
  });

  // The bone took the low Lightning off and offered Cold: drawn as if junk came off, and that list had no Cold on it (2026-12-30).
  it('a finish of a bone on a full side says which mod came off, a low roll or junk', () => {
    const goal = goalOf(cold), from = at('H', { isStart: true, blocked: [lightning], junkSuffixes: 2, action: 'Desecrate (Dextral, on full suffixes)', keepsOne: true });
    const fin = (key: string, share: number, o: Partial<EnginePolicyNode>) => { const n = at(key, { present: [cold], desecratedTarget: '+#% to Cold Resistance', ...o }); return { share, key, node: n, finished: n }; };
    const finishOf: FinishOf = Object.assign((key: string) => (key === 'H' ? [fin('F', 0.6, { blocked: [lightning], junkSuffixes: 1 }), fin('E', 0.4, { junkSuffixes: 2 })] : []), { slots: (k: string) => (k === 'G' ? [] : [[cold]]) });
    const outs = card(from, [[goal, 0.5], [at('B', { junkSuffixes: 3, desecratedJunk: 'suffix', action: 'Chaos' }), 0.5]], goal, finishOf);
    const done = outs.filter((o) => /Done/.test(o.next));
    expect(done.map((o) => o.lines.filter((l) => l.startsWith('-')).join())).toEqual([expect.stringContaining('Junk suffix'), expect.stringContaining('low Lightning')]);
  });

  it('aims only for what the card\'s move can land', () => {
    // Life is still missing, and a bone on the suffixes can't add it (Ancient Collarbone on an amulet, 2026-12-29).
    card(at('H', { isStart: true, present: [fire], action: 'Desecrate (Dextral)', keepsOne: true }), [
      [at('A', { present: [fire, cold], action: 'Exalt' }), 0.5], [at('B', { present: [fire], junkSuffixes: 1, action: 'Annul' }), 0.5],
    ], goalOf(life, fire, cold));
    expect(document.querySelector('.lv-title')).toHaveTextContent(/^Aims for \+30% to Cold Resistance$/);
  });

  it('a bone that takes a wanted mod off and puts it back desecrated draws both', () => {
    const outs = card(at('H', { isStart: true, present: [life], junkPrefixes: 2, action: 'Desecrate (Sinistral)', keepsOne: true }), [
      [at('A', { present: [life], junkPrefixes: 2, desecratedTarget: '+# to maximum Life', action: 'Annul' }), 1],
    ], goalOf(life, fire));
    expect(outs[0]!.lines).toEqual(expect.arrayContaining(['+DP1+30 to maximum Life', '-P1+30 to maximum Life']));
  });
});

describe('"Fracture here?" beside the card\'s own move', () => {
  const str = { text: '+# to Strength', tier: 1, type: 'suffix' } as never;
  const four = node('F', { isStart: true, rarity: 'rare', present: [life], junkPrefixes: 1, junkSuffixes: 2, action: 'Orb of Annulment', actionCost: 1 });
  const panel = (junk: number, action: string, more = false) => {
    const mid = node('M', { rarity: 'rare', present: [life], junkPrefixes: 1, junkSuffixes: junk, action: 'Exalted Orb', actionCost: 1 });
    const all = [{ ...four, action }, mid, node('G', { isGoal: true, rarity: 'rare', present: [life, str] })];
    const plan = { applicable: true, feasible: true, expectedCost: 9, bound: 'exact', nodes: all, edges: [edge('F', 'M', 1), edge('M', 'G', 0.5), edge('M', 'M', 0.5)] } as unknown as EngineMarkovResult;
    const slot = { kind: 'junk' as const, side: 'suffix' as const, modId: 'x', text: 'x', tierDisplay: 1 };
    const v = { asIs: 13, withOrb: 11, orb: 2, saves: 2, locked: [slot, slot, slot, slot].map((x) => ({ slot: x, cost: 9 })) };
    return render(<LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={all[2]} more={more} fracture={new Map([['F', v]])}
      caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
  };
  it('says to use it instead of that move, and why not after it where the orb may no longer work', () => {
    panel(3, 'Exalted Orb');
    expect(screen.getByText('Use it instead of the move above.')).toBeInTheDocument();
    cleanup();
    panel(1, 'Orb of Annulment');
    expect(screen.getByText(/^Use it instead of the move above, not after it: that move can leave fewer than four mods/)).toBeInTheDocument();
  });
  it('says its costs finish part 1 where another part follows (2026-12-30)', () => {
    const { container } = panel(3, 'Exalted Orb', true);
    expect(container.querySelector('.fx-sum')).toHaveTextContent(/^Without the orb: about 13 ex to finish part 1\. With it/);
    expect(container.querySelector('.fx-outs')).toHaveTextContent('then about 9 ex to finish part 1');
    const stop = sayPage(container, makeTextTranslator(de, dePhrases));
    expect(container.querySelector('.fx-sum')).toHaveTextContent(/^Ohne die Sphäre: etwa 13 ex, bis Teil 1 fertig ist\./);
    expect(container.querySelector('.fx-outs')).toHaveTextContent('dann etwa 9 ex, bis Teil 1 fertig ist');
    stop(); forgetAll();
  });
  it('is said whole in another language', () => {
    const { container } = panel(1, 'Orb of Annulment');
    const stop = sayPage(container, makeTextTranslator(de, dePhrases));
    expect(container.querySelector('.fx-when')).toHaveTextContent(/^Benutze sie statt des Zugs oben, nicht danach/);
    expect(container.querySelector('.fx-sum')).toHaveTextContent(/^Ohne die Sphäre: etwa 13 ex bis zum Ende\. Mit ihr: etwa 11 ex/);
    stop(); forgetAll();
  });
});

it('the whole plan and the recipe of a long plan draw only the cards near the screen', async () => {
  // A belt's part 2 had 3,426 cards, and drawing them all at once froze the page for over a minute (2026-12-29).
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  try {
    const long = Array.from({ length: 90 }, (_, i) => node(`L${i}`, { ...(i === 0 ? { isStart: true, rarity: 'normal' as const } : {}), action: `Orb ${i}`, actionCost: 1 }));
    const all = [...long, node('G', { isGoal: true, rarity: 'rare', present: [life] })];
    const plan = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: all,
      edges: long.flatMap((n, i) => [edge(n.key, all[i + 1]!.key, 0.6), edge(n.key, 'G', 0.4)]) } as unknown as EngineMarkovResult;
    const page = (on: boolean) => (
      <RecipeLayout on={on} plan="long" parts={['Step 1']} base="Bladed Shoes">
        <LevelLadder levels={levelsOf(plan)} steps={walkthrough(plan, (n) => n.key, LADDER_CARDS)} goal={all.at(-1)}
          caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Bladed Shoes', wanted: (t) => [t] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />
      </RecipeLayout>
    );
    const drawn = () => document.querySelectorAll('.fl-step:not(.fl-late)').length;
    const { unmount } = render(page(false));
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole plan' }));
    await waitFor(() => expect(shown().length).toBe(90));
    expect(drawn()).toBeLessThan(50);
    unmount();
    render(page(true));
    await waitFor(() => expect(shown().length).toBe(90));
    expect(drawn()).toBeLessThan(50);
  } finally { vi.unstubAllGlobals(); }
});
