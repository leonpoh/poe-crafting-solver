// The second polish pass (2026-12-05): the menu's My crafts page, the planner's jump strip, rune sockets on the item
// box and the site's own Reduce motion switch.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider } from './I18n.tsx';
import { SiteNav, fitMenu } from './SiteNav.tsx';
import { JumpStrip } from './JumpStrip.tsx';
import { ItemCard, type CardItem } from './ItemCard.tsx';
import { CalmSwitch } from './Calm.tsx';

const wrap = (ui: ReactNode) => render(<I18nProvider initial="en" loaders={{}}>{ui}</I18nProvider>);

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  try { localStorage.clear(); } catch { /* none */ }
  document.documentElement.classList.remove('s-calm');
});

describe('the menu', () => {
  it('names the pages as tasks, has My crafts, and My crafts opens the library\'s saved view (#my-crafts)', async () => {
    wrap(<SiteNav page="planner" onTour={() => undefined} />);
    const top = screen.getAllByRole('navigation', { name: 'Pages' })[0]!;
    const names = [...top.querySelectorAll('a')].map((a) => a.textContent);
    expect(names).toEqual(['Plan a craft', 'Craft library', 'Mod weights', 'Profit crafts ↗', 'My crafts', 'Atlas crafting', 'Tools', 'Crafting tips', 'Simulator']);
    expect(top.querySelector('a[href="/simulator/"]')).not.toBeNull();
    expect(top.querySelector('a[href="/mods/"]')?.textContent).toBe('Mod weights');
    // The phone bar keeps six: the tips page is reached there from the footer.
    const bar = screen.getAllByRole('navigation', { name: 'Pages' })[1]!;
    expect([...bar.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Plan', 'Library', 'Weights', 'My crafts', 'Atlas', 'Tools']);
    fireEvent.click(top.querySelector('a[href="#my-crafts"]')!);
    await waitFor(() => expect(window.location.hash).toBe('#my-crafts'));
  });

  it('the phone bar uses short names, each link\'s accessible name holding its visible word', () => {
    wrap(<SiteNav page="library" />);
    const bar = screen.getAllByRole('navigation', { name: 'Pages' })[1]!;
    const plan = bar.querySelector('a[href="#"]')!;
    expect(plan.textContent).toBe('Plan');
    expect(plan.getAttribute('aria-label')).toBe('Plan: Plan a craft');
    expect(bar.querySelector('[aria-current="page"]')!.textContent).toBe('Library');
  });

  it('"How it works" is a button with its words, and the language picker keeps its "Language" name', () => {
    const tour = vi.fn();
    wrap(<SiteNav page="planner" onTour={tour} />);
    fireEvent.click(screen.getByRole('button', { name: 'How it works' }));
    expect(tour).toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Language' })).toBeInTheDocument();
  });

  it('carries no Discord button: the planner\'s banner and the footer\'s Report a bug button link the server instead', () => {
    wrap(<SiteNav page="planner" />);
    expect(screen.queryByRole('link', { name: /Discord/ })).toBeNull();
  });
});

describe('the planner\'s jump strip', () => {
  it('lists the four parts in order, "Your plan" waits until there is one, and a part scrolls into view', () => {
    const scroll = vi.fn();
    const target = document.createElement('section');
    target.id = 'plan-want';
    target.scrollIntoView = scroll;
    document.body.appendChild(target);
    try {
      const { rerender } = wrap(<JumpStrip hasPlan={false} shown state={{ base: 'Bladed Shoes', mods: 0 }} />);
      const links = screen.getAllByRole('link');
      expect(links.map((a) => a.querySelector('.jump-name')?.textContent)).toEqual(['Where you start', 'The item you want', 'Prices', 'Your plan']);
      expect(links[3]).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(links[1]!);
      expect(scroll).toHaveBeenCalled();
      expect(links[1]).toHaveAttribute('aria-current', 'step');
      expect(window.location.hash).toBe('');
      rerender(<I18nProvider initial="en" loaders={{}}><JumpStrip hasPlan shown state={{ base: 'Bladed Shoes', mods: 2 }} /></I18nProvider>);
      expect(screen.getAllByRole('link')[3]).not.toHaveAttribute('aria-disabled');
    } finally { target.remove(); }
  });

  // A player's report (2026-12-05): on a wide screen the parts sit side by side, so a click scrolled nothing and only
  // the pill changed. The part must light up, and each pill must say where its part stands.
  it('lights the part it goes to, says what each part needs, and a click on the waiting plan says how to get one', () => {
    const target = document.createElement('section');
    target.id = 'plan-want';
    target.scrollIntoView = vi.fn();
    document.body.appendChild(target);
    try {
      wrap(<JumpStrip hasPlan={false} shown state={{ base: 'Bladed Shoes', mods: 0 }} />);
      const links = screen.getAllByRole('link');
      expect(links[0]!.textContent).toContain('Bladed Shoes');
      expect(links[1]!.textContent).toContain('No mods yet');
      fireEvent.click(links[1]!);
      expect(target).toHaveClass('jump-lit');
      expect(screen.getByRole('status')).toHaveTextContent('');
      fireEvent.click(links[3]!);
      expect(screen.getByRole('status')).toHaveTextContent('First add a mod you want');
    } finally { target.remove(); }
  });
});

describe('the jump strip on the mods asked for', () => {
  it.each([
    [{ mods: 2 }, 'Mods asked for: 2'],
    [{ mods: 1, okay: true }, 'Mods: 1, plus any okay mods'],
    [{ mods: 0, okay: true }, 'Any okay mods'],
  ])('%o reads "%s", and the waiting plan then asks for no mod', (state, said) => {
    wrap(<JumpStrip hasPlan={false} shown state={state} />);
    const links = screen.getAllByRole('link');
    expect(links[1]!.querySelector('.jump-sub')).toHaveTextContent(said);
    expect(links[1]!.querySelector('.need')).toBeNull();
    fireEvent.click(links[3]!);
    expect(screen.getByRole('status')).not.toHaveTextContent('First add a mod');
  });
});

describe('rune sockets on the item box', () => {
  const ring = (runes: string[]): CardItem => ({
    rarity: 'rare', base: 'Sapphire Ring', art: 'https://example.test/ring.png',
    lines: [...runes.map((r) => ({ lines: [`Socketed: ${r}`], kind: 'rune' as const, art: `https://example.test/${r}.png` })),
      { lines: ['+38 to maximum Life'], side: 'prefix' as const, tier: 1 }],
  });
  const socks = () => [...document.querySelectorAll('.ic-sock')];

  it('draws one socket per rune with the rune seated, and no effect on the first draw', () => {
    wrap(<ItemCard item={ring(['Serle', 'Astrid'])} />);
    expect(socks()).toHaveLength(2);
    expect(socks()[0]!.querySelector('img')).toHaveAttribute('src', 'https://example.test/Serle.png');
    expect(document.querySelectorAll('.fx-new')).toHaveLength(0);
  });

  it('a rune added later seats with the effect, on its socket and its line only', async () => {
    const { rerender } = wrap(<ItemCard item={ring(['Serle'])} />);
    rerender(<I18nProvider initial="en" loaders={{}}><ItemCard item={ring(['Serle', 'Astrid'])} /></I18nProvider>);
    await waitFor(() => expect(document.querySelectorAll('.ic-sock.fx-new')).toHaveLength(1));
    expect(socks()[1]).toHaveClass('fx-new');
    expect(screen.getByText('Socketed: Astrid').closest('li')).toHaveClass('fx-new');
    expect(screen.getByText('Socketed: Serle').closest('li')).not.toHaveClass('fx-new');
  });
});

describe('Reduce motion', () => {
  it('stops the page\'s effects and is kept in this browser', () => {
    wrap(<CalmSwitch />);
    const b = screen.getByRole('button', { name: 'Reduce motion: off' });
    fireEvent.click(b);
    expect(document.documentElement).toHaveClass('s-calm');
    expect(screen.getByRole('button', { name: 'Reduce motion: on' })).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('simple-calm')).toBe('1');
  });
});

describe('the library\'s Compact / Detailed switch', () => {
  it('opens Compact, and Detailed is kept in this browser', async () => {
    const { RecipeLibrary, CARDS_KEY } = await import('./RecipeLibrary.tsx');
    const { loadShippedPatch } = await import('../../packages/engine/src/loadPatch.ts');
    const data = loadShippedPatch('data/patches/0.5.0');
    wrap(<RecipeLibrary data={data} open busy={false} suggestUrl="https://example.test/s" onOpenCraft={() => undefined} onOpenShare={() => undefined}
      loadCosts={() => Promise.resolve(null)} loadLibrary={() => Promise.resolve(null)} />);
    const sw = screen.getByRole('group', { name: 'Show crafts' });
    expect(screen.getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelectorAll('.lib-card.lib-compact').length).toBeGreaterThan(0);
    expect(screen.queryAllByRole('button', { name: 'Cost this week and similar crafts' })).toHaveLength(0);
    fireEvent.click(sw.querySelector('button:last-child')!);
    expect(localStorage.getItem(CARDS_KEY)).toBe('detailed');
    expect(document.querySelectorAll('.lib-card.lib-compact')).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: 'Cost this week and similar crafts' }).length).toBeGreaterThan(0);
  });
});

describe('the menu in a language with longer names', () => {
  // jsdom lays nothing out: each link's row is read from the shortening `fitMenu` has set so far.
  const menu = (fitsAt: number): HTMLElement => {
    const nav = document.createElement('nav');
    for (let i = 0; i < 9; i++) {
      const a = document.createElement('a');
      a.className = 'nav-link';
      Object.defineProperty(a, 'offsetTop', { get: () => (i === 8 && Number(nav.dataset['fit']) < fitsAt ? 48 : 4) });
      nav.append(a);
    }
    return nav;
  };

  it('is shortened only as far as one row needs, and goes back to full names when there is room again', () => {
    for (const need of [0, 1, 2, 3]) {
      const nav = menu(need);
      nav.dataset['fit'] = '3';
      fitMenu(nav);
      expect(nav.dataset['fit']).toBe(String(need));
    }
  });

  it('gives each long name its short one to switch to', () => {
    wrap(<SiteNav page="planner" />);
    const top = screen.getAllByRole('navigation', { name: 'Pages' })[0]!;
    expect([...top.querySelectorAll<HTMLElement>('[data-short]')].map((x) => x.dataset['short'])).toEqual(['Plan', 'Library', 'Weights', 'Atlas']);
  });
});
