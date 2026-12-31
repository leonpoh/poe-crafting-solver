import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { CARDS_KEY, RecipeLibrary } from './RecipeLibrary.tsx';
import { RECIPES, type Recipe } from './recipes.ts';
import { encodeCraft } from './share.ts';
import { readLibrary, reportSeen, type LibraryData } from './libraryData.ts';
import { SAVED_KEY } from './libraryBrowse.ts';

// THE CRAFT LIBRARY'S PLAYERS' CRAFTS, SAVED CRAFTS AND PATCH NOTICE (RecipeLibrary.tsx, LibraryCard.tsx).

const data = loadShippedPatch('data/patches/0.5.0');
// Each with a cost: the library lists no hand-picked craft without one.
const costed: Recipe[] = RECIPES.map((r) => ({ ...r, grades: { t1: { cost: 90_000, bound: 'exact', divine: 100, pricesOf: '2026-12-01' } } }));
const NOW = Date.parse('2026-12-01T12:00:00Z');
const gemWand = encodeCraft({
  startMode: 'white', baseId: 'Wands', baseName: 'Acrid Wand', level: 82, startText: '', runes: [], baseDiv: '', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: true,
  targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 }, { modId: 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon', tierDisplay: 2 }],
});
const day = (date: string, cost: number) => ({ date, cost, divine: 100 });
const lib = (over: Record<string, unknown> = {}): LibraryData => readLibrary({
  patch: '0.5.0', resetAt: null,
  crafts: [{ id: 'gemwand', craft: gemWand, cost: { cost: 8000, bound: 'exact', pricesOf: '2026-12-01', divine: 100 }, opens: 12, first: '2026-11-28',
    history: [day('2026-11-24', 10_000), day('2026-11-28', 9000), day('2026-12-01', 8000)] }],
  recipes: { 'caster-wand/t1': { opens: 3, history: [] } },
  ...over,
});

function setup(over: Partial<Parameters<typeof RecipeLibrary>[0]> = {}) {
  const props = {
    data, open: true, busy: false, recipes: costed, suggestUrl: 'https://example.test/suggest', onOpenCraft: vi.fn(),
    onOpenShare: vi.fn(), loadCosts: () => Promise.resolve(null), loadLibrary: () => Promise.resolve(lib()), now: () => NOW, ...over,
  };
  const view = render(<RecipeLibrary {...props} />);
  return { props, view, user: userEvent.setup() };
}
const player = (): Promise<HTMLElement> => screen.findByRole('article', { name: 'Acrid Wand' });

// These read the Detailed card (the library opens Compact): its small print, details and sell line.
beforeEach(() => { try { sessionStorage.clear(); localStorage.clear(); localStorage.setItem(CARDS_KEY, 'detailed'); } catch { /* none */ } });

describe('players\' crafts in the library', () => {
  it('shows a player\'s craft with its badge, tiers, cost, opens and the week\'s trend', async () => {
    setup();
    const c = await player();
    expect(within(c).getByText('Worked out by players')).toBeInTheDocument();
    expect(within(c).getByText(/tier 2 or better/)).toBeInTheDocument();
    expect(within(c).getByRole('button', { name: /Open it.*about 80 div/ })).toBeInTheDocument();
    expect(within(c).getByText('Opened 12 times in 30 days')).toBeInTheDocument();
    expect(within(c).getByText('▼ 20% cheaper than on 2026-11-24')).toBeInTheDocument();
  });

  it('says "any 1 of these" on a compact card too, and counts it as one mod', async () => {
    localStorage.setItem(CARDS_KEY, 'compact');
    const T2 = (id: string, slot?: number) => ({ modId: `Rings/${id}`, tierDisplay: 2, ...(slot ? { slot, need: 1 } : {}) });
    const ring = encodeCraft({ startMode: 'white', baseId: 'Rings', baseName: 'Topaz Ring', level: 82, startText: '', runes: [], baseDiv: '', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: true,
      targets: [T2('IncreasedMana'), T2('IncreasedLife'), T2('IncreasedChaosDamage'), T2('FireResistance', 1), T2('ColdResistance', 1), T2('LightningResistance', 1)] });
    setup({ loadLibrary: () => Promise.resolve(lib({ crafts: [{ id: 'ring', craft: ring, cost: { cost: 1, bound: 'exact', pricesOf: '2026-12-01', divine: 100 }, opens: 9, first: '2026-11-28', history: [] }] })) });
    const c = await screen.findByRole('article', { name: 'Topaz Ring' });
    expect(within(c).getByText('Any 1 of these 3')).toBeInTheDocument();
    expect(within(c).getByText('4 mods')).toBeInTheDocument();
    expect(within(c).getByText('+2 more mods')).toBeInTheDocument();
  });

  it('two total resistances are two lines, each naming the shared mod at its own tier', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const total = (el: 'Fire' | 'Cold', slot: number, all: number) => [['AllResistances', all], [`${el}Resistance`, 2]]
      .map(([id, tierDisplay]) => ({ modId: `Rings/${id}`, tierDisplay: Number(tierDisplay), slot, need: 1, pseudo: { el, min: 10 } }));
    const ring = encodeCraft({ startMode: 'white', baseId: 'Rings', baseName: 'Topaz Ring', level: 82, startText: '', runes: [], baseDiv: '', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: true,
      targets: [...total('Fire', 1, 1), ...total('Cold', 2, 3)] });
    setup({ loadLibrary: () => Promise.resolve(lib({ crafts: [{ id: 'ring', craft: ring, cost: { cost: 1, bound: 'exact', pricesOf: '2026-12-01', divine: 100 }, opens: 9, first: '2026-11-28', history: [] }] })) });
    const c = await screen.findByRole('article', { name: 'Topaz Ring' });
    expect(within(c).getAllByText('Any 1 of these 2')).toHaveLength(2);
    const [best, third] = within(c).getAllByText(/to all Elemental Resistances/);
    expect(best!.textContent).toMatch(/tier 1$/i);
    expect(third!.textContent).toMatch(/tier 3 or better$/);
    // Each line's own numbers, not the last one's on both.
    expect(best!.textContent.split(' · ')[0]).not.toBe(third!.textContent.split(' · ')[0]);
    expect(errors.mock.calls.filter((x) => String(x[0]).includes('same key'))).toEqual([]);
    errors.mockRestore();
  });

  it('a compact card says which day its cost is from, unless that is today', async () => {
    localStorage.setItem(CARDS_KEY, 'compact');
    const { view, props } = setup({ today: '2026-12-02' });
    expect(within(await player()).getByText('Prices of 2026-12-01.')).toBeInTheDocument();
    view.rerender(<RecipeLibrary {...props} today="2026-12-01" />);
    expect(within(await player()).queryByText(/Prices of/)).not.toBeInTheDocument();
  });

  it('a cost more than double says what it was, not a huge percent; tier 1 is not "or better"', async () => {
    setup({ loadLibrary: () => Promise.resolve(lib({ crafts: [{ ...lib().crafts[0]!, history: [day('2026-11-24', 200), day('2026-12-01', 8000)] }] })) });
    const c = await player();
    expect(within(c).getByText('▲ Was 2 div on 2026-11-24')).toBeInTheDocument();
    expect(c.textContent).not.toMatch(/tier 1 or better|Numbers for Open it/);
    expect(c.textContent).toMatch(/· tier 1/);
  });

  it('counts the crafts listed, and with a filter how many of them show', async () => {
    const { user } = setup();
    await player();
    const n = RECIPES.length + 1;
    expect(screen.getByText(`${n} crafts`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Worked out by players' }));
    await waitFor(() => expect(screen.getByText(`1 of ${n} crafts`)).toBeInTheDocument());
  });

  it('opens it by its link, so its steps are asked of the server first', async () => {
    const { user, props } = setup();
    await user.click(within(await player()).getByRole('button', { name: /Open it/ }));
    await waitFor(() => expect(props.onOpenShare).toHaveBeenCalledTimes(1));
    expect(vi.mocked(props.onOpenShare).mock.calls[0]![0]).toMatch(new RegExp(`\\?c=${gemWand}&from=library$`));
  });

  it('filters to players\' crafts only, and sorts the most opened first', async () => {
    const { user } = setup();
    await player();
    await user.click(screen.getByRole('button', { name: 'Worked out by players' }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'All crafts' }));
    await user.selectOptions(screen.getByLabelText('Sort'), 'popular');
    await waitFor(() => expect(screen.getAllByRole('article')[0]).toHaveAccessibleName('Acrid Wand'));
  });

  it('details show the week\'s bars and a similar craft, which opens', async () => {
    const { user, props } = setup();
    const c = await player();
    await user.click(within(c).getByRole('button', { name: 'Cost this week and similar crafts' }));
    expect(within(c).getAllByRole('listitem').length).toBeGreaterThan(3);
    const similar = within(c).getAllByRole('button', { name: /Cast Speed.*instead of/ })[0]!;
    await user.click(similar);
    await waitFor(() => expect(props.onOpenCraft).toHaveBeenCalledTimes(1));
  });

  it('with no server, the hand-picked crafts still show', async () => {
    setup({ loadLibrary: () => Promise.resolve(null) });
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(RECIPES.length));
  });
});

describe('saved crafts', () => {
  it('Save keeps a craft in this browser and lists it under My crafts', async () => {
    const { user, view, props } = setup();
    const save = within(await player()).getByRole('button', { name: /Save: Acrid Wand/ });
    expect(save).toHaveAttribute('title', 'Saved crafts are listed under My crafts in the menu');
    await user.click(save);
    await waitFor(() => expect(JSON.parse(localStorage.getItem(SAVED_KEY)!)).toEqual([expect.objectContaining({ key: 'player:gemwand', patch: '1.0', craft: gemWand })]));
    view.rerender(<RecipeLibrary {...props} savedView />);
    expect(screen.getByRole('heading', { level: 1, name: 'My crafts' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
    expect(within(screen.getByRole('article')).getByRole('button', { name: /Saved: Acrid Wand/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a craft saved off a saved plan opens that plan, and one worked out here its craft (2026-12-30)', async () => {
    const plan = 'AbCdEfGhIjKlMnOpQrStUv';
    const mine = { base: 'Acrid Wand', patch: '1.0', at: '2026-12-30', craft: gemWand };
    localStorage.setItem(SAVED_KEY, JSON.stringify([{ ...mine, key: 'mine:a', title: 'With its plan', plan }, { ...mine, key: 'mine:b', title: 'On its own' }]));
    const { user, props } = setup({ savedView: true });
    const open = async (title: string): Promise<void> => user.click(within((await screen.findByText(title)).closest('li')!).getByRole('button', { name: 'Open' }));
    await open('With its plan');
    expect(props.onOpenShare).toHaveBeenLastCalledWith(expect.stringMatching(new RegExp(`\\?c=${gemWand}&p=${plan}&today=1&from=mine$`)));
    await open('On its own');
    expect(props.onOpenShare).toHaveBeenLastCalledWith(expect.stringMatching(new RegExp(`\\?c=${gemWand}&from=mine$`)));
  });

  it('a saved craft from an old patch shows no cost and offers to work it out again', async () => {
    localStorage.setItem(SAVED_KEY, JSON.stringify([{ key: 'player:oldone', title: 'Bladed Shoes', base: 'Bladed Shoes', patch: '0.4.0', at: '2026-10-01', craft: gemWand }]));
    const { user, props } = setup({ savedView: true });
    const row = (await screen.findByText('Bladed Shoes')).closest('li')!;
    expect(row).toHaveTextContent('from patch 0.4.0');
    expect(row.textContent).not.toMatch(/div/);
    await user.click(within(row).getByRole('button', { name: 'Work it out again' }));
    await waitFor(() => expect(props.onOpenShare).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`\\?c=${gemWand}&from=library$`))));
  });
});

describe('saved crafts while the library has not answered', () => {
  const kept = [{ key: 'player:gemwand', title: 'Acrid Wand', base: 'Acrid Wand', patch: '1.0', at: '2026-11-30', craft: gemWand }];
  it('are listed without being called gone, whether it is slow or can\'t be reached', async () => {
    localStorage.setItem(SAVED_KEY, JSON.stringify(kept));
    let answer: (l: LibraryData | null) => void = () => undefined;
    const { user, props } = setup({ savedView: true, loadLibrary: () => new Promise((ok) => { answer = ok; }) });
    const row = (await screen.findByText('Acrid Wand')).closest('li')!;
    expect(row).not.toHaveTextContent('not listed now');
    expect(screen.queryByText('Saved crafts the library no longer lists')).not.toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Open' }));
    expect(props.onOpenShare).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`\\?c=${gemWand}&from=library$`)));
    await act(async () => { answer(null); await Promise.resolve(); });
    expect(await screen.findByText(/The craft library can’t be reached right now/)).toBeInTheDocument();
    expect(screen.queryByText('Saved crafts the library no longer lists')).not.toBeInTheDocument();
  });
  it('are called gone once the library answers without them', async () => {
    localStorage.setItem(SAVED_KEY, JSON.stringify([{ ...kept[0], key: 'player:other' }]));
    setup({ savedView: true });
    expect(await screen.findByText('Saved crafts the library no longer lists')).toBeInTheDocument();
  });
});

describe('Back from a craft', () => {
  // jsdom lays nothing out: each card is given a place of its own on a page the test scrolls.
  let scrolled = 0;
  // A hand-picked craft players open more comes first, so the player's craft sits further down.
  const listed = (): LibraryData => lib({ recipes: { 'caster-wand/t1': { opens: 99, history: [] } } });
  beforeEach(() => {
    scrolled = 0;
    window.history.replaceState({ library: true }, '');
    vi.spyOn(window, 'scrollBy').mockImplementation(((o: ScrollToOptions) => { scrolled += o.top ?? 0; }) as typeof window.scrollBy);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const at = [...document.querySelectorAll('article')].findIndex((a) => a.contains(this));
      return new DOMRect(0, at * 500 - scrolled, 300, 40);
    });
  });
  afterEach(() => { vi.restoreAllMocks(); window.history.replaceState(null, ''); });

  it('puts its card back where it sat, once the players\' crafts are in', async () => {
    const { user, view } = setup({ loadLibrary: () => Promise.resolve(listed()) });
    const top = (): number => screen.getByRole('heading', { name: 'Acrid Wand' }).getBoundingClientRect().top;
    const card = await player();
    scrolled = [...document.querySelectorAll('article')].indexOf(card) * 500 - 120;
    const before = top();
    expect(before).toBe(120);
    await user.click(within(await player()).getByRole('button', { name: /Open it/ }));
    // The craft loads the page again; Back loads the library again, at the top, with only the hand-picked crafts yet.
    view.unmount();
    scrolled = 0;
    let answer: (l: LibraryData) => void = () => undefined;
    setup({ loadLibrary: () => new Promise((ok) => { answer = ok; }) });
    await act(async () => { await Promise.resolve(); });
    expect(scrolled).toBe(0);
    await act(async () => { answer(listed()); await Promise.resolve(); });
    await waitFor(() => expect(top()).toBe(before));
    expect(window.history.state).toEqual({ library: true });
  });
  it('leaves a player who has scrolled on alone', async () => {
    window.history.replaceState({ library: true, place: { key: 'player:gemwand', top: 40 } }, '');
    let answer: (l: LibraryData) => void = () => undefined;
    setup({ loadLibrary: () => new Promise((ok) => { answer = ok; }) });
    window.dispatchEvent(new Event('wheel'));
    await act(async () => { answer(listed()); await Promise.resolve(); });
    await player();
    expect(scrolled).toBe(0);
  });
});

describe('the phone\'s Sort & filter sheet', () => {
  it('closes with Escape and with a tap on the page behind it', async () => {
    const { user } = setup();
    const open = screen.getByRole('button', { name: 'Sort & filter' });
    await user.click(open);
    expect(open).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Escape}');
    expect(open).toHaveAttribute('aria-expanded', 'false');
    expect(open).toHaveFocus();
    await user.click(open);
    await user.click(screen.getByTestId('lib-sheet-veil'));
    expect(open).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('a new game patch', () => {
  it('says the library started over, for two weeks after', async () => {
    setup({ loadLibrary: () => Promise.resolve(lib({ patch: '0.6.0', resetAt: '2026-11-25', crafts: [] })) });
    expect(await screen.findByText('New game patch: the library started over.')).toBeInTheDocument();
  });
  it('and no longer after that', async () => {
    setup({ loadLibrary: () => Promise.resolve(lib({ resetAt: '2026-11-01' })) });
    await player();
    expect(screen.queryByText('New game patch: the library started over.')).not.toBeInTheDocument();
  });
});

describe('libraryData', () => {
  it('reads the server strictly: a malformed craft or recipe is left out, never thrown', () => {
    const l = readLibrary({
      patch: '0.5.0', resetAt: 'yesterday',
      crafts: [
        { id: 'ok', craft: gemWand, cost: { cost: 1, bound: 'exact', pricesOf: '2026-12-01', divine: 100 }, opens: 2.7 },
        { id: 'bad bound', craft: gemWand, cost: { cost: 1, bound: 'maybe', pricesOf: '2026-12-01', divine: 100 }, opens: 2 },
        { id: 'no-cost', craft: gemWand, opens: 2 }, 'x', null,
      ],
      recipes: { 'a/b': { opens: 1, history: [{ date: 'nope', cost: 1, divine: 1 }, { date: '2026-12-01', cost: 1, divine: 1 }] }, 'c/d': { opens: -1 } },
    });
    expect(l.resetAt).toBeNull();
    expect(l.crafts.map((c) => [c.id, c.opens])).toEqual([['ok', 2]]);
    expect([...l.recipes.keys()]).toEqual(['a/b']);
    expect(l.recipes.get('a/b')!.history).toHaveLength(1);
    expect(readLibrary(42)).toEqual({ patch: null, resetAt: null, crafts: [], recipes: new Map() });
  });
  it('reportSeen posts the craft and its steps, and never throws', async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError('offline')));
    vi.stubGlobal('fetch', fetch);
    try {
      expect(() => reportSeen(gemWand, [])).not.toThrow();
      expect(fetch).toHaveBeenCalledWith('/api/library/seen', expect.objectContaining({ method: 'POST', body: JSON.stringify({ craft: gemWand, reqs: [] }) }));
      await Promise.resolve();
    } finally { vi.unstubAllGlobals(); }
  });
});
