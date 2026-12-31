// The plan as a recipe: the step list, the tick boxes and the Start-to-Finish bar read the cards the ladders report,
// and the ticks are kept per plan in this browser.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useEffect } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { I18nProvider } from './I18n.tsx';
import { RecipeLayout } from './RecipeLayout.tsx';
import { tickKey, useRecipe, type RecipeLevel } from './recipeContext.ts';

const LEVEL: RecipeLevel = {
  part: 0, level: 0, title: 'Aims for 35% increased Movement Speed',
  rows: [
    { id: 'c-1-1', num: '1.1', move: 'Perfect Orb of Transmutation', main: true, item: { rarity: 'normal', lines: [] } },
    { id: 'c-1-2', num: '1.2', move: 'Regal Orb', main: true, item: { rarity: 'magic', lines: [{ t: '35% increased Movement Speed', k: 'want', side: 'prefix' }] } },
    { id: 'c-1-3', num: '1.3', move: 'Orb of Annulment', main: false, item: { rarity: 'magic', lines: [{ t: 'Junk prefix', k: 'junk', side: 'prefix' }] } },
  ],
};

let draws = 0;
/** Stands in for a ladder: reports its level, and draws a tick box per card like LevelLadder does. */
function Ladder() {
  draws++; // how often a ladder is drawn again
  const recipe = useRecipe();
  const { report } = recipe;
  useEffect(() => { report('l0', LEVEL); return () => report('l0', null); }, [report]);
  return <ol>{LEVEL.rows.map((r) => {
    const k = tickKey(0, r);
    const on = recipe.ticked.has(k);
    return <li key={r.id} id={r.id} data-recipe-row={r.num}><button aria-pressed={on} onClick={() => recipe.tick(k, !on)}>tick {r.num}</button></li>;
  })}</ol>;
}

const draw = (plan = 'p1') => render(<I18nProvider initial="en" loaders={{}}>
  <RecipeLayout on plan={plan} parts={['Part 1 · Get the prefixes']} base="Bladed Shoes"><Ladder /></RecipeLayout>
</I18nProvider>);

describe('the plan as a recipe', () => {
  beforeEach(() => localStorage.clear());

  it('lists the likeliest steps, folds the cards for a roll that goes wrong, and counts ticks on the bar', () => {
    draw();
    const steps = screen.getByRole('navigation', { name: 'Steps' });
    expect(within(steps).getByRole('button', { name: /^Go to step 1\.1: Perfect Orb of Transmutation$/ })).toBeTruthy();
    expect(within(steps).getByText('If a roll goes another way (1 card)')).toBeTruthy();
    const bar = screen.getByRole('group', { name: 'Your progress' });
    // Two steps on the likeliest way through, so two segments; the fold's card is not one of them.
    expect(within(bar).getAllByRole('button', { name: /^Go to step/ })).toHaveLength(2);
    expect(bar.textContent).toContain('0 of 2 moves ticked');
    fireEvent.click(screen.getByRole('button', { name: 'tick 1.1' }));
    expect(bar.textContent).toContain('1 of 2 moves ticked');
    expect(within(steps).getByRole('button', { name: /^Go to step 1\.1: Perfect Orb of Transmutation, done$/ })).toBeTruthy();
  });

  // 2026-12-30: every card of a plan was drawn again each time the card being read changed.
  it('scrolling on to another card moves the step list, and draws no card of the plan again', async () => {
    draw('p6');
    const top: Record<string, number> = { 'c-1-1': 0, 'c-1-2': 5000, 'c-1-3': 9000 };
    for (const [id, y] of Object.entries(top)) {
      const el = document.getElementById(id)!;
      Object.defineProperty(el, 'offsetParent', { get: () => document.body });
      el.getBoundingClientRect = () => ({ top: y - (top.by ?? 0), bottom: y - (top.by ?? 0) + 400 }) as DOMRect;
    }
    const now = () => screen.getByRole('navigation', { name: 'Steps' }).querySelector('.rc-now')?.textContent ?? '';
    await waitFor(() => expect(now()).toContain('1.1'));
    const was = draws;
    top.by = 5000;
    fireEvent.scroll(window);
    await waitFor(() => expect(now()).toContain('1.2'));
    expect(draws).toBe(was);
  });

  // 2026-12-29: only the likeliest way through counted, so a craft that finished another way left the bar where it was.
  it('a ticked card from the fold joins the bar, and Finish fills it whichever way the craft went', () => {
    draw('p5');
    const bar = screen.getByRole('group', { name: 'Your progress' });
    const filled = () => bar.querySelectorAll('.rc-seg-on').length;
    fireEvent.click(screen.getByRole('button', { name: 'tick 1.3' }));
    expect(within(bar).getAllByRole('button', { name: /^Go to step/ })).toHaveLength(3);
    expect(bar.textContent).toContain('1 of 3 moves ticked');
    expect(filled()).toBe(1);
    const finish = within(bar).getByRole('button', { name: 'Finish' });
    expect(finish.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(finish);
    expect(filled()).toBe(3);
    expect(bar.textContent).toContain('Item finished');
    fireEvent.click(finish);
    expect(filled()).toBe(1);
    fireEvent.click(finish);
    fireEvent.click(within(bar).getByRole('button', { name: 'Clear ticks' }));
    expect(filled()).toBe(0);
    expect(within(bar).getAllByRole('button', { name: /^Go to step/ })).toHaveLength(2);
  });

  it('keeps the ticks for this plan only, and clears them', () => {
    const a = draw('p1');
    fireEvent.click(screen.getByRole('button', { name: 'tick 1.2' }));
    a.unmount();
    const b = draw('p1');
    expect(screen.getByRole('button', { name: 'tick 1.2' }).getAttribute('aria-pressed')).toBe('true');
    b.unmount();
    const c = draw('p2');
    expect(screen.getByRole('button', { name: 'tick 1.2' }).getAttribute('aria-pressed')).toBe('false');
    c.unmount();
    draw('p1');
    fireEvent.click(screen.getByRole('button', { name: 'Clear ticks' }));
    expect(screen.getByRole('button', { name: 'tick 1.2' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the item at the step you are reading', () => {
    draw();
    expect(screen.getByRole('complementary', { name: 'Your item at the step you are reading' }).textContent).toContain('Your item at step 1.1');
  });

  // 2026-12-19: Chrome lays out a closed <details>'s cards, so step 0's folded card (top below the line) stopped the
  // walk and the panel stayed on step 0 while the player read step 2. A card in a closed fold is never the one read.
  it('skips the cards in a closed fold when finding the one you are reading', () => {
    const TWO: RecipeLevel = { part: 1, level: 0, title: 'Aims for Life', rows: [
      { id: 'c-2-1', num: '2.1', move: 'Exalted Orb', main: true, item: { rarity: 'rare', lines: [{ t: '+X to maximum Life', k: 'want', side: 'prefix' }] } }] };
    function Ladders() {
      const { report } = useRecipe();
      useEffect(() => { report('l0', LEVEL); report('l1', TWO); return () => { report('l0', null); report('l1', null); }; }, [report]);
      return <>
        <ol><li id="c-1-1" data-recipe-row="1.1" /><li><details><summary>fold</summary><ol><li id="c-1-3" data-recipe-row="1.3" /></ol></details></li></ol>
        <ol><li id="c-2-1" data-recipe-row="2.1" /></ol>
      </>;
    }
    const tops: Record<string, number> = { 'c-1-1': -500, 'c-1-3': 900, 'c-2-1': 100 };
    const parent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    const rect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return document.body; } });
    Object.defineProperty(Element.prototype, 'getBoundingClientRect', { configurable: true, value(this: Element) { return { top: tops[this.id] ?? 0 } as DOMRect; } });
    try {
      render(<I18nProvider initial="en" loaders={{}}>
        <RecipeLayout on plan="p3" parts={['Part 1', 'Part 2']} base="Bladed Shoes"><Ladders /></RecipeLayout>
      </I18nProvider>);
      expect(screen.getByRole('complementary', { name: 'Your item at the step you are reading' }).textContent).toContain('Your item at step 2.1');
    } finally {
      if (parent) Object.defineProperty(HTMLElement.prototype, 'offsetParent', parent);
      if (rect) Object.defineProperty(Element.prototype, 'getBoundingClientRect', rect);
    }
  });

  // 2026-12-29: a jump puts its card in the middle of the window, so a short one starts below the reading line and the
  // list and the item stayed on the card before it.
  it('marks the card you jumped to, and lets go of it once you scroll on', () => {
    const at: Record<string, [number, number]> = { 'c-1-1': [100, 300], 'c-1-2': [310, 460], 'c-1-3': [470, 700] };
    const parent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    const rect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return document.body; } });
    Object.defineProperty(Element.prototype, 'getBoundingClientRect', { configurable: true, value(this: Element) { const [top, bottom] = at[this.id] ?? [0, 0]; return { top, bottom } as DOMRect; } });
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => { f(0); return 0; });
    try {
      draw('p4');
      const item = screen.getByRole('complementary', { name: 'Your item at the step you are reading' });
      expect(item.textContent).toContain('Your item at step 1.1');
      document.getElementById('c-1-2')!.classList.add('sc-flash');
      fireEvent.scroll(window);
      expect(item.textContent).toContain('Your item at step 1.2');
      Object.assign(at, { 'c-1-1': [-400, -200], 'c-1-2': [-190, -40], 'c-1-3': [-30, 200] });
      fireEvent.scroll(window);
      expect(item.textContent).toContain('Your item at step 1.3');
    } finally {
      vi.unstubAllGlobals();
      if (parent) Object.defineProperty(HTMLElement.prototype, 'offsetParent', parent);
      if (rect) Object.defineProperty(Element.prototype, 'getBoundingClientRect', rect);
    }
  });
});
