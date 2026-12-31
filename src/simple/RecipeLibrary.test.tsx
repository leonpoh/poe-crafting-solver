import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { CARDS_KEY, RecipeLibrary } from './RecipeLibrary.tsx';
import { RECIPES, type Recipe } from './recipes.ts';
import { SAVED_KEY } from './libraryBrowse.ts';
import { fetchLiveCosts, type LiveCost } from './recipePrices.ts';

const data = loadShippedPatch('data/patches/0.5.0');

// The shipped recipes with no saved plan, so a grade without one is still there to test: the shipped file fills
// more of them as plans are saved (2026-11-25).
const unfilled: Recipe[] = RECIPES.map((r) => ({ ...r, grades: {} }));
const priced: Recipe[] = unfilled.map((r) => (r.id === 'speed-boots' ? {
  ...r, grades: {
    t1: { cost: 20_000, bound: 'exact', divine: 100, pricesOf: '2026-11-20', share: 'AbCdEfGhIjKlMnOpQrStUv', craft: 'eyJ2IjoxfQ' },
    t12: { cost: 4_000, bound: 'upper', divine: 100, pricesOf: '2026-11-20' },
    t14: { cost: 600, bound: 'lower', divine: 100, pricesOf: '2026-11-20' },
  },
} : r));
/** The library lists a hand-picked craft only once it has a cost: here every other one has a bound and no saved plan. */
const listed: Recipe[] = priced.map((r) => (r.id === 'speed-boots' ? r : {
  ...r, grades: Object.fromEntries(['t1', 't12', 't14'].map((g) => [g, { cost: 10_000, bound: 'upper' as const, divine: 100, pricesOf: '2026-11-20' }])),
}));

function setup(over: Partial<Parameters<typeof RecipeLibrary>[0]> = {}) {
  const props = {
    data, open: true, busy: false, recipes: listed, suggestUrl: 'https://example.test/suggest',
    onOpenCraft: vi.fn(), onOpenShare: vi.fn(), loadCosts: () => Promise.resolve(null), loadLibrary: () => Promise.resolve(null),
    now: () => NOW, ...over,
  };
  const view = render(<RecipeLibrary {...props} />);
  return { props, view, user: userEvent.setup() };
}
const card = (title: string): HTMLElement => screen.getByRole('article', { name: title });
/** Opens a card's details, where its small print waits. */
const details = (el: HTMLElement): void => { fireEvent.click(within(el).getByRole('button', { name: 'Cost this week and similar crafts' })); };
const NOW = Date.parse('2026-12-01T12:00:00Z');

// These read the Detailed card (the library opens Compact): its small print, details and sell line.
beforeEach(() => { try { sessionStorage.clear(); localStorage.clear(); localStorage.setItem(CARDS_KEY, 'detailed'); } catch { /* none */ } });

describe('RecipeLibrary', () => {
  it('LIB-5: each card shows the base art named by its base, the mods, the three grades', () => {
    setup();
    const boots = card('Speed boots');
    expect(within(boots).getByRole('img', { name: 'Bladed Shoes' })).toBeInTheDocument();
    expect(within(boots).getByText(/increased Movement Speed/).closest('li')).toHaveClass('mc-prefix');
    expect(within(boots).getByText(/to Fire Resistance/).closest('li')).toHaveClass('mc-suffix');
    for (const g of ['All tier 1', 'Tier 1 to 2', 'Tier 1 to 4']) expect(within(boots).getByRole('button', { name: new RegExp(g) })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(RECIPES.length);
  });

  it('LIB-6, LIB-9: a recorded cost shows through currency.ts with its date; a bound says which way, in the row', () => {
    setup();
    const boots = card('Speed boots');
    expect(within(boots).getByRole('button', { name: /All tier 1.*about 200 div/ })).toBeInTheDocument();
    expect(within(boots).getByRole('button', { name: /Tier 1 to 2.*at most 40 div/ })).toBeInTheDocument();
    expect(within(boots).getByRole('button', { name: /Tier 1 to 4.*at least 6 div/ })).toBeInTheDocument();
    details(boots);
    expect(within(boots).getByText(/Prices of 2026-11-20/)).toBeInTheDocument();
  });

  it('LIB-7: a hand-picked craft with no cost is not listed; one the player saved stays in My crafts and offers to work it out', () => {
    localStorage.setItem(SAVED_KEY, JSON.stringify([{ key: 'pick:caster-wand', title: 'Caster wand', base: 'Acrid Wand', patch: data.patch, at: '2026-11-20' }]));
    const { view, props } = setup({ recipes: priced });
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-labelledby'))).toEqual(['lib-pick-speed-boots']);
    expect(screen.getByText('1 craft')).toBeInTheDocument();
    view.rerender(<RecipeLibrary {...props} savedView />);
    const wand = card('Caster wand');
    const buttons = within(wand).getAllByRole('button', { name: /Work it out \(can take minutes\)/ });
    expect(buttons).toHaveLength(3);
    for (const b of buttons) expect(b.textContent).not.toMatch(/\d+ (div|ex)/);
    details(wand);
    expect(within(wand).getByText(/Not worked out yet/)).toBeInTheDocument();
  });

  it('LIB-2: a card says which mods a grade caps', () => {
    setup();
    details(card('Fire damage ruby'));
    expect(within(card('Fire damage ruby')).getAllByText(/any tier/).length).toBeGreaterThan(0);
  });

  it('LIB-10: item type, budget and text combine; a cost only known as a bound over the budget stays as "cost unknown"; a grade over budget says so', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /^Boots \d/ }));
    await user.click(screen.getByRole('button', { name: /^Gloves \d/ }));
    await user.type(screen.getByLabelText('Budget up to (divine)'), '50');
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Caster wand' })).not.toBeInTheDocument());
    const boots = card('Speed boots');
    expect(within(boots).getByRole('button', { name: /All tier 1.*over budget/ })).toHaveClass('over');
    expect(within(boots).getByRole('button', { name: /Tier 1 to 4/ })).not.toHaveClass('over');
    expect(within(card('Attack gloves')).getByText('cost unknown')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Search'), 'spiked attack');
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
    expect(screen.getByText(/1 of \d+ crafts/)).toBeInTheDocument();
  });

  it('"How good the mods must be": All tier 1 narrows Tier 1 to 4\'s numbers to the best tier\'s', async () => {
    const { user } = setup();
    const mod = () => card('Caster wand').querySelector<HTMLElement>('.lib-mods li')!;
    const grade = within(screen.getByRole('group', { name: 'How good the mods must be' }));
    await user.click(grade.getByRole('button', { name: 'Tier 1 to 4' }));
    await waitFor(() => expect(mod().querySelector('.lib-tag')!.textContent).toMatch(/^[PS]4$/));
    const before = mod().textContent;
    await user.click(grade.getByRole('button', { name: 'All tier 1' }));
    details(card('Caster wand'));
    await waitFor(() => expect(card('Caster wand').querySelector('.lib-tag-note')).toHaveTextContent('Numbers for All tier 1'));
    expect(mod().querySelector('.lib-tag')!.textContent).toMatch(/^[PS]1$/);
    expect(mod().textContent).not.toEqual(before);
  });

  it('LIB-12: filters that match nothing say so and offer Clear filters', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText('Search'), 'no such craft anywhere');
    await waitFor(() => expect(screen.getByText(/No craft matches/)).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(RECIPES.length));
    expect(screen.getByLabelText('Search')).toHaveValue('');
  });

  it('opening a grade with no saved plan loads the craft at that grade’s tiers', async () => {
    const { user, props } = setup();
    await user.click(within(card('Caster wand')).getByRole('button', { name: /Tier 1 to 2/ }));
    await waitFor(() => expect(props.onOpenCraft).toHaveBeenCalledTimes(1));
    expect(props.onOpenCraft).toHaveBeenCalledWith({
      baseId: 'Wands', baseName: 'Acrid Wand', level: 82, runes: [],
      targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 2 }, { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 2 }],
    });
    expect(props.onOpenShare).not.toHaveBeenCalled();
  });

  it('opening a grade with a saved plan opens its share link', async () => {
    const { user, props } = setup();
    await user.click(within(card('Speed boots')).getByRole('button', { name: /All tier 1/ }));
    await waitFor(() => expect(props.onOpenShare).toHaveBeenCalledTimes(1));
    // Asked at today's prices first (SimpleApp `run`, `today`): the saved plan where the server can't serve it.
    expect(vi.mocked(props.onOpenShare).mock.calls[0]![0]).toMatch(/\?c=eyJ2IjoxfQ&p=AbCdEfGhIjKlMnOpQrStUv&today=1&from=library$/);
    expect(props.onOpenCraft).not.toHaveBeenCalled();
  });

  it('LIB-14: while a solve runs, opening a recipe asks first; keeping it opens nothing', async () => {
    const { user, props } = setup({ busy: true });
    await user.click(within(card('Caster wand')).getByRole('button', { name: /All tier 1/ }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: /Keep working it out/ }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(props.onOpenCraft).not.toHaveBeenCalled();
    await user.click(within(card('Caster wand')).getByRole('button', { name: /All tier 1/ }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /Stop it and open/ }));
    await waitFor(() => expect(props.onOpenCraft).toHaveBeenCalledTimes(1));
  });

  it('LIB-14: filters are kept while the library is closed and opened again', async () => {
    const { user, props, view } = setup();
    await user.type(screen.getByLabelText('Search'), 'ring');
    view.rerender(<RecipeLibrary {...props} open={false} />);
    view.rerender(<RecipeLibrary {...props} open />);
    expect(screen.getByLabelText('Search')).toHaveValue('ring');
  });

  it('no Back button of its own (the menu goes back), and Suggest a recipe links to the feedback flow', () => {
    setup();
    expect(screen.queryByRole('button', { name: 'Back to the planner' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Suggest a recipe' })).toHaveAttribute('href', 'https://example.test/suggest');
  });

  it('LIB-15: filters sit behind one Filters button that says whether it is open', async () => {
    const { user } = setup();
    const toggle = screen.getByRole('button', { name: 'Filters' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', 'true'));
  });

  // Today's costs from the solve server (GET /api/recipes, recipePrices.ts), the maintainer's call 2026-11-24.
  const titles = (): string[] => screen.getAllByRole('article').map((a) => a.getAttribute('aria-labelledby')!);
  const live = (entries: [string, LiveCost][]) => () => Promise.resolve(new Map(entries));

  it('sorts cheapest and dearest by the costs the server sends, over the recorded ones', async () => {
    // Recorded: boots from 6 div. The server: boots 300 div, the wand (recorded nothing) 1 div.
    const wandRec: Recipe[] = priced.map((r) => (r.id === 'caster-wand' ? { ...r, grades: { t14: { share: 'BbCdEfGhIjKlMnOpQrStUv', craft: 'eyJ2IjoxfQ' } } } : r));
    const today = '2026-11-24';
    setup({ recipes: wandRec, today, loadCosts: live([
      ['speed-boots/t1', { cost: 30_000, bound: 'exact', pricesOf: today, divine: 100 }],
      ['speed-boots/t12', { cost: 30_000, bound: 'exact', pricesOf: today, divine: 100 }],
      ['speed-boots/t14', { cost: 30_000, bound: 'exact', pricesOf: today, divine: 100 }],
      ['caster-wand/t14', { cost: 100, bound: 'exact', pricesOf: today, divine: 100 }],
    ]) });
    await waitFor(() => expect(within(card('Caster wand')).getByRole('button', { name: /Tier 1 to 4.*about 1 div/ })).toBeInTheDocument());
    // The library opens on the most opened crafts (it took the home page's popular crafts, 2026-12-04).
    expect(screen.getByLabelText('Sort')).toHaveValue('popular');
    await userEvent.setup().selectOptions(screen.getByLabelText('Sort'), 'cheap');
    await waitFor(() => expect(titles().slice(0, 2)).toEqual(['lib-pick-caster-wand', 'lib-pick-speed-boots']));
    expect(within(card('Speed boots')).getByRole('button', { name: /All tier 1.*about 300 div/ })).toBeInTheDocument();
    const user = userEvent.setup();
    // The small print waits behind the card's details button, so the wall stays easy to scan.
    expect(within(card('Speed boots')).queryByText(/Today’s prices\./)).toBeNull();
    await user.click(within(card('Speed boots')).getByRole('button', { name: 'Cost this week and similar crafts' }));
    expect(within(card('Speed boots')).getByText(/Today’s prices\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.selectOptions(screen.getByLabelText('Sort'), 'dear');
    await waitFor(() => expect(titles().slice(0, 2)).toEqual(['lib-pick-speed-boots', 'lib-pick-caster-wand']));
  });

  it('says which grades are at today\'s prices and which at a saved plan\'s day', async () => {
    const { user } = setup({ today: '2026-11-24', loadCosts: live([['speed-boots/t1', { cost: 30_000, bound: 'exact', pricesOf: '2026-11-24', divine: 100 }]]) });
    await user.click(within(card('Speed boots')).getByRole('button', { name: 'Cost this week and similar crafts' }));
    await waitFor(() => expect(within(card('Speed boots')).getByText(/Today’s prices: All tier 1\. Prices of 2026-11-20: Tier 1 to 2, Tier 1 to 4\./)).toBeInTheDocument());
  });

  it('keeps every recorded cost when the server can\'t be reached: no card goes blank', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    try {
      const loadCosts = vi.fn(() => fetchLiveCosts());
      setup({ loadCosts });
      await waitFor(() => expect(loadCosts).toHaveBeenCalled());
      await expect(loadCosts.mock.results[0]!.value).resolves.toBeNull();
      const boots = card('Speed boots');
      expect(within(boots).getByRole('button', { name: /All tier 1.*about 200 div/ })).toBeInTheDocument();
      details(boots);
      expect(within(boots).getByText(/Prices of 2026-11-20/)).toBeInTheDocument();
    } finally { vi.unstubAllGlobals(); }
  });
});
