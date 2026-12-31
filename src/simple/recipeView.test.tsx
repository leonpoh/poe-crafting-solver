// The recipe view says what the one-step view draws, and marks one place (the scan of the recipe view, 2026-12-29).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { makeT, type Catalog } from '../lib/i18n.ts';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { I18nContext } from './I18n.tsx';
import { jumpTo } from './jump.ts';
import { LevelLadder } from './LevelLadder.tsx';
import { RecipeLayout } from './RecipeLayout.tsx';
import type { ItemLook } from './StateStrip.tsx';
import { UnwantedWords } from './unwantedWords.ts';
import { levelsOf, walkthrough, LADDER_CARDS } from './words.ts';

const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const life = { text: '+# to maximum Life', type: 'prefix' } as never;
const fire = { text: '+30% to Fire Resistance', type: 'suffix' } as never;
const made = { text: '+30% to Fire Resistance', type: 'suffix', essence: true } as never;
const plan = (nodes: EnginePolicyNode[], edges: [string, string, number][]): EngineMarkovResult => ({
  applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes, edges: edges.map(([from, to, prob]): EnginePolicyEdge => ({ from, to, prob, action: 'x', regress: false })),
} as unknown as EngineMarkovResult);
const ladder = (m: EngineMarkovResult, o: { stage?: number; more?: boolean; look?: Partial<ItemLook> } = {}) => (
  <LevelLadder levels={levelsOf(m)} steps={walkthrough(m, (n) => n.key, LADDER_CARDS)} goal={m.nodes.find((n) => n.isGoal)} idPrefix="lv-5" stage={o.stage ?? 0} more={o.more ?? false}
    caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t], ...o.look }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />
);
const words = () => [...document.querySelectorAll('.fl-step')[0]!.querySelectorAll('.fl-what')].map((x) => x.textContent);

beforeAll(() => { Element.prototype.scrollIntoView = () => {}; });
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the recipe view', () => {
  const goal = node('G', { isGoal: true, present: [life, fire], expectedCost: 0 });
  const chaos = plan([
    node('S', { isStart: true, present: [fire], junkPrefixes: 1, junkSuffixes: 1, action: 'Chaos', actionCost: 1 }),
    node('L', { junkPrefixes: 2, junkSuffixes: 1, action: 'Exalt', actionCost: 1 }),
    node('T', { present: [fire, made], junkPrefixes: 1, action: 'Exalt', actionCost: 1 }),
    goal,
  ], [['S', 'L', 0.5], ['S', 'T', 0.3], ['S', 'G', 0.2], ['L', 'G', 1], ['T', 'G', 1]]);

  it('names the wanted mod a roll took off, and never says "nothing you need" over a mod that landed', () => {
    render(<RecipeLayout on plan="a" parts={['Part 1']} base="Ruby Ring">{ladder(chaos)}</RecipeLayout>);
    const said = words();
    expect(said.some((w) => /unwanted prefix lands/i.test(w) && /\+30% to Fire Resistance removed/.test(w))).toBe(true);
    // A second copy of the one asked for is junk (lowRoll.ts `isSpare`), and the card names it.
    expect(said).toContain('Unwanted suffix lands (+30% to Fire Resistance), unwanted suffix removed');
    cleanup();
    const second = plan([
      node('S', { isStart: true, present: [made], action: 'Exalt', actionCost: 1 }), node('T', { present: [made, fire], action: 'Exalt', actionCost: 1 }), node('J', { present: [made], junkPrefixes: 1, action: 'Exalt', actionCost: 1 }), goal,
    ], [['S', 'T', 0.3], ['S', 'J', 0.5], ['S', 'G', 0.2], ['T', 'G', 1], ['J', 'G', 1]]);
    render(<RecipeLayout on plan="b" parts={['Part 1']} base="Ruby Ring">{ladder(second)}</RecipeLayout>);
    // The rolled one lands beside an Essence's: it is the mod asked for, and the Essence's copy turns to junk.
    expect(words()).toContain('Unwanted suffix lands (+30% to Fire Resistance)');
    expect(words()).not.toContain('Nothing you need');
  });

  // "Adds 1 to 2 Fire Damage lands, adds 1 to 2 Fire Damage lands": its capital was lost, and the words not found (2026-12-30).
  it('says a mod whose words open with a capital once', () => {
    const adds = { text: 'Adds 1 to 2 Fire Damage', type: 'prefix' } as never;
    const m = plan([node('S', { isStart: true, junkSuffixes: 1, action: 'Chaos', actionCost: 1 }), node('A', { present: [adds], action: 'Chaos', actionCost: 1 }), node('B', { junkPrefixes: 1, action: 'Chaos', actionCost: 1 }), node('G', { isGoal: true, present: [adds, fire] })],
      [['S', 'A', 0.5], ['S', 'B', 0.5], ['A', 'B', 0.5], ['A', 'G', 0.5], ['B', 'G', 1]]);
    render(<RecipeLayout on plan="a" parts={['Part 1']} base="Ruby Ring">{ladder(m)}</RecipeLayout>);
    const said = [...document.querySelectorAll('.fl-what')].map((x) => x.textContent);
    expect(said).toContain('Adds 1 to 2 Fire Damage lands, unwanted suffix removed');
    expect(said).toContain('Adds 1 to 2 Fire Damage removed, unwanted prefix lands');
    expect(said.filter((w) => (w.match(/adds 1 to 2/gi)?.length ?? 0) > 1)).toEqual([]);
  });

  it('says the fold of the other cards in the page\'s language, as its step list does', () => {
    const cat = (l: string) => JSON.parse(readFileSync(`data/i18n/${l}.json`, 'utf8')) as Catalog;
    const t = makeT('de', cat('de'), cat('en'));
    render(<I18nContext.Provider value={{ ...t, setLang: () => undefined, asked: 'de', failed: undefined }}>
      <RecipeLayout on plan="a" parts={['Teil 1']} base="Ruby Ring">{ladder(chaos)}</RecipeLayout></I18nContext.Provider>);
    expect(document.querySelector('.fl-fixes summary')?.textContent).toBe('Wenn ein Wurf anders ausgeht (2 Karten)');
  });

  it('calls a mod on the side left for part 2 that, as its item does', () => {
    const m = plan([node('S', { isStart: true, action: 'Exalt', actionCost: 1 }), node('A', { junkPrefixes: 1, action: 'Exalt', actionCost: 1 }), node('G', { isGoal: true, present: [fire] })],
      [['S', 'A', 0.6], ['S', 'G', 0.4], ['A', 'G', 1]]);
    render(<RecipeLayout on plan="a" parts={['Part 1']} base="Ruby Ring">{ladder(m, { more: true, look: { later: 'prefix' } })}</RecipeLayout>);
    expect(words()).toContain('Prefix, for part 2 lands');
  });

  it('says "Unwanted" on a craft of mods to avoid, on its cards and on the item beside them', () => {
    render(<UnwantedWords.Provider value={{ prefix: true, suffix: true }}><RecipeLayout on plan="a" parts={['Part 1']} base="Ruby Ring">{ladder(chaos)}</RecipeLayout></UnwantedWords.Provider>);
    expect(document.querySelector('.fl-on')!.textContent).toContain('Unwanted prefix');
    expect(document.querySelector('.rc-item')!.textContent).toContain('Unwanted prefix');
    expect(document.querySelector('.rc')!.textContent).not.toContain('Junk prefix');
  });

  it('never calls an item lost where starting over is only cheaper', () => {
    const m = plan([node('S', { isStart: true, rarity: 'normal', action: 'Alch', actionCost: 1 }), node('A', { present: [fire], action: 'Exalt', actionCost: 1 }), goal],
      [['S', 'A', 1], ['A', 'G', 0.4], ['A', 'S', 0.6]]);
    render(<RecipeLayout on plan="a" parts={['Part 1']} base="Ruby Ring">{ladder(m)}</RecipeLayout>);
    expect(document.body.textContent).not.toContain('Item lost');
    expect(document.body.textContent).toContain('Starting over is cheaper than fixing this item. Start over on a new base');
  });

  const one = plan([node('S', { isStart: true, action: 'Exalt', actionCost: 1 }), node('A', { junkSuffixes: 1, action: 'Annul', actionCost: 1 }), node('G', { isGoal: true, present: [fire] })],
    [['S', 'A', 0.6], ['S', 'G', 0.4], ['A', 'S', 1]]);
  const two = plan([node('S2', { isStart: true, present: [fire], action: 'Exalt', actionCost: 1 }), node('B', { present: [fire], junkSuffixes: 1, action: 'Annul', actionCost: 1 }), goal],
    [['S2', 'B', 0.6], ['S2', 'G', 0.4], ['B', 'S2', 1]]);
  const both = () => render(<RecipeLayout on plan="a" parts={['First half', 'Second half']} base="Ruby Ring">{ladder(one, { more: true })}{ladder(two, { stage: 1 })}</RecipeLayout>);

  it('lists the steps of both parts when they cost the same', () => {
    both();
    expect([...document.querySelectorAll('.rc-part h4')].map((x) => x.textContent)).toEqual(['First half', 'Second half']);
    expect(document.querySelectorAll('.rc-step')).toHaveLength(document.querySelectorAll('[data-recipe-row]').length);
  });

  it('says "you are here" on one card, the one in the part last moved in', async () => {
    both();
    const press = (i: number) => fireEvent.click([...document.querySelectorAll('ol.lv')[i]!.querySelectorAll('.fl-next button')].find((b) => /^\d+\.\d+$/.test(b.textContent))!);
    const here = () => [...document.querySelectorAll('.fl-here')].map((c) => c.id);
    press(0);
    await waitFor(() => expect(here()).toEqual(['lv-5-1-2']));
    press(1);
    await waitFor(() => expect(here()).toEqual(['lv-5-2-2']));
    // Back in part 1, on the card it was left on.
    press(0);
    await waitFor(() => expect(here()).toEqual(['lv-5-1-2']));
  });

  // 2026-12-29: a look at the recipe and back put a player on step 1.1 again, the path behind Back gone.
  it('keeps the card you are on when you look at the recipe and come back', async () => {
    const page = (on: boolean) => <RecipeLayout on={on} plan="a" parts={['First half', 'Second half']} base="Ruby Ring">{ladder(one, { more: true })}{ladder(two, { stage: 1 })}</RecipeLayout>;
    const { rerender } = render(page(false));
    const num = (i: number) => document.querySelectorAll('ol.lv')[i]!.querySelector('.lv-one .lv-stepno')?.textContent;
    const press = (i: number, name: RegExp) => fireEvent.click([...document.querySelectorAll('ol.lv')[i]!.querySelectorAll('.lv-one button')].find((b) => name.test(b.textContent))!);
    press(1, /^2\.2$/);
    press(0, /^1\.2$/);
    await waitFor(() => expect([num(0), num(1)].map((x) => x?.replace('Step ', ''))).toEqual(['1.2', '2.2']));
    rerender(page(true));
    // One "you are here", in the part last moved in.
    expect([...document.querySelectorAll('.fl-here')].map((c) => c.id)).toEqual(['lv-5-1-2']);
    rerender(page(false));
    expect([num(0), num(1)].map((x) => x?.replace('Step ', ''))).toEqual(['1.2', '2.2']);
    // Back moves in part 2, so part 1 no longer says you are there.
    press(1, /Back/);
    await waitFor(() => expect(num(1)?.replace('Step ', '')).toBe('2.1'));
    rerender(page(true));
    expect([...document.querySelectorAll('.fl-here')].map((c) => c.id)).toEqual([]);
  });

  it('scrolls the step list to the step being read', () => {
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(2000);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(700);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const [top, height] = this.classList.contains('rc-now') ? [1500, 20] : this.classList.contains('rc-side') ? [150, 700] : [0, 10];
      return { top, height, bottom: top + height } as DOMRect;
    });
    both();
    expect(document.querySelector('.rc-side')!.scrollTop).toBe(1010);
  });
});

describe('a jump to a card', () => {
  const jump = (height: number) => {
    const el = document.body.appendChild(document.createElement('div'));
    // Until every row is laid out, a card never yet on screen measures its 280 px guess.
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => ({ top: 0, height: document.documentElement.classList.contains('jump-measure') ? 280 : height } as DOMRect));
    const real = getComputedStyle;
    vi.stubGlobal('getComputedStyle', (x: Element) => (x === el ? { scrollMarginTop: el.style.scrollMarginTop ? '64px' : '0px' } : real(x)));
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    const to: unknown[] = [];
    el.scrollIntoView = (o) => { to.push((o as ScrollIntoViewOptions).block); };
    jumpTo(el);
    frames.shift()!(0); frames.shift()!(0);
    el.remove();
    return [to[0], el.style.scrollMarginTop];
  };
  it('goes to the top of one too tall for the middle, below the bars that stick there; a short one to the middle', () => {
    expect(jump(1138)).toEqual(['start', 'var(--jump-clear, 12px)']);
    // It fits the window, but its top would sit under the bars.
    expect(jump(window.innerHeight - 60)).toEqual(['start', 'var(--jump-clear, 12px)']);
    expect(jump(300)).toEqual(['center', '']);
  });
});
