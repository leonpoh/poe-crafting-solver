// What a step card says of the item the player really holds, beyond what the solver's states track (2026-12-29): its own
// fractured mod, a mod an essence made in step 1, a start over that needs a new base, and a roll that is another mod.
import { beforeAll, afterEach, describe, it, expect } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { levelsOf, walkthrough, LADDER_CARDS } from './words.ts';
import { START_OVER } from '../lib/stateWords.ts';
import { LevelLadder } from './LevelLadder.tsx';
import { StartWhite, WholeKept, keptFlag } from './ladderContext.ts';
import { PLAN_GOTO } from '../overlay/overlayEvents.ts';
import { PART_ENTER, type PartEnter } from './partEnter.ts';
import { cardOf, type ItemLook } from './StateStrip.tsx';
import { asMade, essenceMods, stillHolding } from './essenceCarried.ts';
import type { MiniLine } from './MiniCard.tsx';

beforeAll(() => { Element.prototype.scrollIntoView = () => {}; });
afterEach(cleanup);

const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare',
  isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const edge = (from: string, to: string, prob: number): EnginePolicyEdge => ({ from, to, prob, action: 'x', regress: false });
const life = { text: '+# to maximum Life', tier: 1, type: 'prefix' } as never;
const speed = { text: '#% increased Movement Speed', type: 'prefix' } as never;
const plan = (nodes: EnginePolicyNode[], edges: EnginePolicyEdge[]) =>
  ({ applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes, edges }) as unknown as EngineMarkovResult;
const ladder = (m: EngineMarkovResult, look: Partial<ItemLook> = {}, o: { stage?: number; redo?: string } = {}) => (
  <LevelLadder levels={levelsOf(m)} steps={walkthrough(m, (n) => n.key, LADDER_CARDS)} goal={m.nodes.find((n) => n.isGoal)}
    caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t], ...look }}
    icons={() => null} money={(x) => `${x} ex`} estimate={false} {...o} />
);

/** A held Rare whose Exalt lands the mod, a low roll of it, or an item the plan gives up on for a new white base. */
const start = node('H', { isStart: true, action: 'Exalted Orb', actionCost: 1 });
const goal = node('G', { isGoal: true, present: [life] });
const white = plan([start, node('L', { blocked: [life], action: 'Orb of Annulment', actionCost: 1 }), node('W', { isRestart: true, rarity: 'normal' }), goal],
  [edge('H', 'G', 0.4), edge('H', 'L', 0.3), edge('H', 'W', 0.3), edge('L', 'H', 1)]);

describe('an owned item\'s fractured mod you did not ask for', () => {
  const locked: MiniLine[] = [{ t: '+(28–30) to Strength', k: 'junk', side: 'suffix', tier: 2, fractured: true, locked: true }];
  it('is on the card and on every result, gold, and counted', () => {
    render(ladder(white, { locked }));
    const cards = [document.querySelector('.fl-from')!, ...document.querySelectorAll('li.fl-out:not(.fl-restart)')].filter((c) => /Rare/.test(c.querySelector('.mc-head')?.textContent ?? ''));
    expect(cards.length).toBeGreaterThan(2);
    for (const c of cards) {
      expect(c.querySelector('li.mc-fractured')).toHaveTextContent('+(28–30) to Strength');
      expect(c).toHaveTextContent('Suffixes 1 of 3');
    }
  });
  it('is on the finished item and takes its slot, and is not on a new white base', () => {
    const look = { base: 'Ruby Ring', wanted: (t: string) => [t], locked };
    const done = cardOf(goal, { prefixes: 3, suffixes: 3 }, look);
    expect(done.lines.find((l) => l.fractured)?.lines).toEqual(['+(28–30) to Strength']);
    expect(JSON.stringify(done)).toContain('2 suffixes');
    expect(cardOf(node('W', { rarity: 'normal' }), { prefixes: 3, suffixes: 3 }, look).lines).toEqual([]);
  });
});

describe('a start over on a new base', () => {
  it('has a button on an owned item that opens the plan from a white base', () => {
    let opened = 0;
    render(<StartWhite.Provider value={() => { opened++; }}>{ladder(white)}</StartWhite.Provider>);
    expect(document.querySelector('.fl-over')).toHaveTextContent('Starting over is cheaper than fixing this item. Take a new white Ruby Ring. The button opens the plan for it, in place of this one.');
    fireEvent.click(screen.getByRole('button', { name: /Start over on a new base/ }));
    expect(opened).toBe(1);
  });
  // The plan gives up an item with the wrong mod locked by rule, and never works out what going on would cost: "cheaper" was not known (2026-12-30).
  it('after a Fracturing Orb that locked the wrong mod, says that, not that a new base is cheaper', () => {
    const over = (lock: Partial<EnginePolicyNode>, held: Partial<EnginePolicyNode> = {}) => plan([
      node('H', { isStart: true, action: 'Fracturing Orb', actionCost: 1, junkSuffixes: 3, present: [life], ...held }),
      node('X', { action: START_OVER, junkSuffixes: 3, present: [life], ...lock }), node('W', { isRestart: true, rarity: 'normal' }), goal,
    ], [edge('H', 'G', 0.25), edge('H', 'X', 0.75), edge('X', 'W', 1)]);
    const why = (m: EngineMarkovResult): string => {
      const { unmount } = render(<StartWhite.Provider value={() => undefined}>{ladder(m)}</StartWhite.Provider>);
      const said = document.querySelector('.fl-over-why')!.textContent;
      unmount();
      return said;
    };
    const elsewhere = 'Another mod got locked. The plan starts over from here. Take a new white Ruby Ring. The button opens the plan for it, in place of this one.';
    expect(why(over({ fracturedJunk: 'suffix' }))).toBe(elsewhere);
    // A low roll of a wanted mod: it can't be made better once locked.
    const low = '#% increased Movement Speed';
    expect(why(over({ blocked: [speed], fracturedTarget: low }))).toBe(elsewhere);
    // The right mod, or a lock the item had before the plan: a new base is only cheaper.
    expect(why(over({ fracturedTarget: '+# to maximum Life' }))).toMatch(/^Starting over is cheaper than fixing this item\./);
    expect(why(over({ fracturedJunk: 'suffix' }, { fracturedJunk: 'suffix' }))).toMatch(/^Starting over is cheaper than fixing this item\./);
  });
  it('says where the plan is in plain words with no such button on the page', () => {
    render(ladder(white));
    expect(screen.queryByRole('button', { name: /Start over/ })).toBeNull();
    expect(document.body).toHaveTextContent('For its plan, choose A plain white base at the top of the page.');
  });
  it.each<[string, Partial<EnginePolicyNode>]>([
    ['the item step 1 makes', { isRestart: true }], ['an item the plan throws away', { junkPrefixes: 3, action: START_OVER }],
  ])('in a later step goes to the plan\'s first card, from %s', (_, o) => {
    const again = plan([start, node('R', o), goal], [edge('H', 'G', 0.4), edge('H', 'R', 0.6)]);
    let restarted = 0;
    const on = () => { restarted++; };
    window.addEventListener('plan:restart', on);
    render(ladder(again, {}, { stage: 1, redo: 'make step 1’s item again' }));
    fireEvent.click(screen.getByRole('button', { name: /Start over at 1\.1/ }));
    expect(restarted).toBe(1);
    expect(screen.queryByRole('button', { name: /back to the start/i })).toBeNull();
    window.removeEventListener('plan:restart', on);
  });
});

describe('a roll that blocks a mod with one tier only', () => {
  it('is another mod, not one below your tier', () => {
    render(ladder(white, { anyTier: () => true }));
    expect(document.body).toHaveTextContent('Junk: a different mod that blocks');
    expect(document.body).not.toHaveTextContent(/below your tier|Junk: low/);
  });
  it('is still a low roll where the mod has lower tiers', () => {
    render(ladder(white, { anyTier: () => false }));
    expect(document.body).not.toHaveTextContent('a different mod that blocks');
  });
});

describe('a low roll of a mod the item already has', () => {
  // An Essence's Life can sit beside a rolled low one: "Junk: low maximum Life (blocks yours)" was said under the Life asked for (2026-12-29).
  const made = { text: '+# to maximum Life', type: 'prefix', essence: true } as never;
  const both = plan([node('H', { isStart: true, present: [made], blocked: [life], action: 'Exalted Orb', actionCost: 1 }), node('G', { isGoal: true, present: [made, speed] })], [edge('H', 'G', 1)]);
  const drawn = (lacks: string[]) => {
    render(<LevelLadder levels={levelsOf(both)} steps={walkthrough(both, (n) => n.key, LADDER_CARDS)} goal={both.nodes[1]} caps={{ prefixes: 3, suffixes: 3 }}
      look={{ base: 'Ruby Ring', wanted: () => ['+(80–99) to maximum Life'] }} icons={() => null} money={(x) => `${x} ex`} estimate={false}
      finishOf={Object.assign(() => undefined, { slots: () => [lacks.map((text) => ({ text, type: 'prefix' as const }))] }) as never} />);
    return document.querySelector('.fl-from')!;
  };
  it('blocks nothing', () => {
    const card = drawn(['#% increased Movement Speed']);
    expect(card).toHaveTextContent('Junk: low maximum Life');
    expect(card).not.toHaveTextContent('blocks yours');
  });
  it('still does where a second one was asked for', () => {
    expect(drawn(['+# to maximum Life'])).toHaveTextContent('Junk: low maximum Life (blocks yours)');
  });
});

describe('Show the whole plan', () => {
  it('stays on when the step is drawn again for another item', () => {
    const kept = keptFlag();
    const draw = (key: string) => <WholeKept.Provider value={kept}><div key={key}>{ladder(white)}</div></WholeKept.Provider>;
    const { rerender } = render(draw('a'));
    expect(document.querySelectorAll('.fl-step')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /whole plan/i }));
    expect(document.querySelectorAll('.fl-step').length).toBeGreaterThan(1);
    rerender(draw('b'));
    expect(document.querySelectorAll('.fl-step').length).toBeGreaterThan(1);
  });
});

describe('a mod step 1\'s essence made, on step 2\'s cards', () => {
  const made: MiniLine = { t: '30% increased Movement Speed (essence)', mark: ' (essence)' as const, k: 'want', side: 'prefix', tier: 'essence' };
  const wanted = (t: string) => [t.replace('X%', '20%').replace('#%', '20%')];
  // Step 2 holds the rolled mod (20%); the first result keeps it, the next loses it and rolls it again.
  const s2 = plan([
    node('A', { isStart: true, present: [speed], action: 'Exalted Orb', actionCost: 1 }),
    node('B', { present: [speed], junkSuffixes: 1, action: 'Orb of Annulment', actionCost: 1 }),
    node('C', { junkSuffixes: 1, action: 'Chaos Orb', actionCost: 1 }),
    node('D', { present: [speed], junkSuffixes: 2, action: 'Orb of Annulment', actionCost: 1 }),
    node('G', { isGoal: true, present: [speed, life] }),
  ], [edge('A', 'B', 0.6), edge('A', 'G', 0.4), edge('B', 'A', 0.5), edge('B', 'C', 0.5), edge('C', 'D', 1), edge('D', 'B', 1)]);

  it('reads as the essence\'s mod on the opened card, its results and the finished item', () => {
    render(ladder(s2, { wanted }, { stage: 1 }));
    expect(document.querySelector('.fl-from')).toHaveTextContent('20% increased Movement Speed');
    const detail: PartEnter = { from: 0, level: 2, rarity: 'rare', lines: [made] };
    const e = new CustomEvent(PART_ENTER, { detail, cancelable: true });
    fireEvent(window, e);
    expect(e.defaultPrevented).toBe(true);
    const speeds = [...document.querySelectorAll('.lv-one .mc-want')].map((l) => l.textContent).filter((t) => /Movement/.test(t ?? ''));
    expect(speeds.length).toBeGreaterThan(2);
    for (const t of speeds) expect(t).toContain('30% increased Movement Speed');
  });

  it('is not on an item to buy: "Start from this item" opened its card with the essence\'s mod (2026-12-30)', () => {
    render(ladder(s2, { wanted }, { stage: 1 }));
    const detail: PartEnter = { from: 0, level: 2, rarity: 'rare', lines: [made] };
    fireEvent(window, new CustomEvent(PART_ENTER, { detail, cancelable: true }));
    const holds = () => document.querySelector('.fl-from')!.textContent;
    const go = (key: string, look?: true) => fireEvent(window, new CustomEvent(PLAN_GOTO, { detail: { stage: 1, plan: 0, key, goal: false, ...(look ? { look } : {}) } }));
    go('B', true);
    expect(holds()).toContain('30% increased Movement Speed');
    go('B');
    expect(holds()).toContain('20% increased Movement Speed');
    // Back on the item in hand, the essence's mod is there again.
    fireEvent.click(screen.getAllByRole('button', { name: /Back/ })[0]!);
    expect(holds()).toContain('30% increased Movement Speed');
  });

  it('goes back to the rolled mod once the item could only have rolled it', () => {
    const steps = walkthrough(s2, (n) => n.key, LADDER_CARDS);
    const lines = (n: EnginePolicyNode): MiniLine[] => n.present.map((x) => ({ t: wanted(x.text)[0]!, k: 'want' as const, side: x.type as 'prefix' }));
    expect([...stillHolding(steps, made, lines)].sort()).toEqual(['A', 'B', 'G']);
  });

  it('takes only an essence\'s mod, and never one with its rolled twin beside it', () => {
    const rolled: MiniLine = { t: '20% increased Movement Speed', k: 'want', side: 'prefix', tier: 3 };
    expect(essenceMods([made, { t: '+80 to maximum Life', k: 'want', side: 'prefix', tier: 2 }]).map((l) => l.t)).toEqual([made.t]);
    expect(essenceMods([made, rolled])).toEqual([]);
    expect(asMade([rolled], [made])[0]).toMatchObject({ t: made.t, tier: 'essence' });
    expect(asMade([rolled], [])).toEqual([rolled]);
  });
});
