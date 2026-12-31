// The site's pages and menu, once browser tests (e2e/scenarios.spec.ts S30–S33b, S36, S38, S43, S45, S61, S63),
// now drawn in jsdom: the craft library, Atlas crafting (waystones and tablets), Tools, My crafts and the Discord links.
// What stays in the browser: the phone layout (S33's and S37's sideways scroll, the bar's place and size), S43's card
// heights, and S09 (every library craft opened: ~1 s each in a browser, ~7 s each here, past 15 minutes in all).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within, act } from '@testing-library/react';
import { shippedEngine, openSimple, openPage, searchBox, pageErrors, type User } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const menu = (): HTMLElement => document.querySelector<HTMLElement>('.nav-links')!;
const articles = (): HTMLElement[] => screen.queryAllByRole('article');
async function libraryShown(): Promise<void> {
  await waitFor(() => expect(articles().length).toBeGreaterThan(0), { timeout: 60_000 });
}
/** The library's filters sit behind one button on a narrow screen; jsdom's are always shown, but open them if not. */
async function filters(user: User): Promise<void> {
  const b = screen.queryByRole('button', { name: 'Filters' });
  if (b && !screen.queryByLabelText('Budget up to (divine)')) await user.click(b);
}
const T = 300_000;

describe('the craft library', () => {
  it('S30 — library: search narrows, nothing matching says so, Clear filters brings them back', async () => {
    const user = await openPage('/simple.html#library');
    await libraryShown();
    const all = articles().length;
    await filters(user);
    const box = screen.getByLabelText('Search');
    await user.type(box, 'wand');
    await waitFor(() => expect(articles().length).toBeLessThan(all));
    await user.clear(box);
    await user.type(box, 'zzzz nothing');
    expect(await screen.findByText('No craft matches these filters.')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]!);
    await waitFor(() => expect(articles()).toHaveLength(all));
  }, T);

  it('S31 — library: a budget that is not a number says how to type it; each sort order works', async () => {
    const user = await openPage('/simple.html#library');
    await libraryShown();
    await filters(user);
    const budget = screen.getByLabelText('Budget up to (divine)');
    await user.type(budget, 'lots');
    expect(await screen.findByText(/Type the budget as a number of divine/)).toBeInTheDocument();
    await user.clear(budget);
    const sort = screen.getByRole('combobox', { name: 'Sort' });
    for (const label of ['Most expensive first', 'Best profit first', 'Most opened first', 'Newest first', 'Highest DPS first', 'Most armour, evasion and energy shield first', 'A to Z', 'Cheapest first']) {
      await user.selectOptions(sort, label);
      await waitFor(() => expect(articles().length, label).toBeGreaterThan(0));
    }
  }, T);

  it('S38 — the library opens on the most opened crafts, each drawn as an item box with its real numbers', async () => {
    await openPage('/simple.html#library');
    await libraryShown();
    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveValue('popular');
    // Every hand-picked craft listed has a cost (one without is left out, RecipeLibrary.test.tsx LIB-7).
    for (const a of articles()) expect(a.textContent, a.getAttribute('aria-labelledby')!).not.toMatch(/Work it out/);
    const first = articles()[0]!;
    expect(first.querySelector('.lib-art')).not.toBeNull();
    // The mods carry the numbers they roll at the grade shown, never a bare X.
    const mod = first.querySelector<HTMLElement>('.lib-mods li')!;
    expect(mod.textContent).toMatch(/\d/);
    expect(mod.textContent).not.toMatch(/\bX\b/);
    expect(mod.querySelector('.lib-tag')!.textContent).toMatch(/^[PS]\d$/);
  }, T);

  it("S45 — library cards show the finished item's DPS or defences; sorting by them, or clicking the line, puts the highest first", async () => {
    const errors = pageErrors();
    const user = await openPage('/simple.html#library');
    await libraryShown();
    const lib = within(document.querySelector<HTMLElement>('section.lib')!);
    const sort = lib.getByRole('combobox', { name: 'Sort' });
    await user.selectOptions(sort, 'Highest DPS first');
    expect(await lib.findByText(/^DPS and defences are worked out at 20% quality/)).toBeInTheDocument();
    // The first card is a weapon: its line reads its DPS, and is pressed as the sort in use.
    const first = () => articles()[0]!.querySelector<HTMLElement>('.lib-stat')!;
    await waitFor(() => expect(first().textContent).toMatch(/^DPS \d/));
    expect(first()).toHaveAttribute('aria-pressed', 'true');
    // A defence line on any card sorts by defence when clicked.
    await user.selectOptions(sort, 'A to Z');
    const armour = [...document.querySelectorAll<HTMLElement>('.lib-stat')].find((s) => /Armour|Evasion Rating|Energy Shield/.test(s.textContent ?? ''))!;
    await user.click(armour);
    await waitFor(() => expect(sort).toHaveValue('defence'));
    expect(first().textContent).toMatch(/Armour|Evasion Rating|Energy Shield/);
    expect(errors).toEqual([]);
  }, T);
});

describe('the menu and the planner around it', () => {
  it('S36 — the menu reaches every page and marks the one shown; the brand goes home', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    const m = () => within(menu());
    expect(m().getByRole('link', { name: 'Plan a craft' })).toHaveAttribute('aria-current', 'page');
    await user.click(m().getByRole('link', { name: 'Craft library' }));
    await waitFor(() => expect(window.location.hash).toBe('#library'));
    expect(await screen.findByRole('heading', { name: 'Craft library', level: 1 })).toBeInTheDocument();
    expect(m().getByRole('link', { name: 'Craft library' })).toHaveAttribute('aria-current', 'page');
    await user.click(m().getByRole('link', { name: 'Atlas crafting' }));
    expect(await screen.findByRole('heading', { name: 'Atlas crafting', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Craft library', level: 1 })).toBeNull();
    await user.click(m().getByRole('link', { name: 'Tools' }));
    await waitFor(() => expect(window.location.hash).toBe('#tools'));
    expect(await screen.findByRole('heading', { name: 'Tools', level: 1 })).toBeInTheDocument();
    expect(m().getByRole('link', { name: 'Tools' })).toHaveAttribute('aria-current', 'page');
    await user.click(within(screen.getByRole('banner')).getByRole('link', { name: 'PoE Crafting Solver' }));
    await waitFor(() => expect(searchBox()).not.toBeNull());
    expect(m().getByRole('link', { name: 'Plan a craft' })).toHaveAttribute('aria-current', 'page');
    // My crafts: the crafts this browser saved, the library's saved view at its own address.
    await user.click(m().getByRole('link', { name: 'My crafts' }));
    await waitFor(() => expect(window.location.hash).toBe('#my-crafts'));
    expect(await screen.findByRole('heading', { name: 'My crafts', level: 1 })).toBeInTheDocument();
    expect(m().getByRole('link', { name: 'My crafts' })).toHaveAttribute('aria-current', 'page');
    // No second ways in: the planner's head and the footer no longer repeat the menu.
    await user.click(m().getByRole('link', { name: 'Plan a craft' }));
    await waitFor(() => expect(searchBox()).not.toBeNull());
    expect(screen.queryByRole('link', { name: 'Browse popular crafts in the Craft library' })).toBeNull();
    expect(errors).toEqual([]);
  }, T);

  it('S43 — the base can be picked from pictures (its implicit shows on the item), every mod can be browsed, and the library opens Compact, Detailed kept', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await user.click(screen.getByRole('button', { name: 'Browse pictures' }));
    const kinds = within(screen.getByRole('group', { name: 'Kinds of item' }));
    expect(kinds.getByRole('button', { name: 'Boots' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(kinds.getByRole('button', { name: 'Rings' }));
    await user.click(screen.getByRole('button', { name: /^Prismatic Ring, level \d+\+$/ }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Kinds of item' })).toBeNull());
    expect(screen.getByRole('combobox', { name: /Base, by its in-game name/ })).toHaveValue('Prismatic Ring');
    const white = document.querySelector('.s-cardwrap .ic')!;
    expect(white).toHaveTextContent('Prismatic Ring');
    // The white base shows its own implicit, as in game.
    expect(white.querySelector('.ic-implicit')).toHaveTextContent('to all Elemental Resistances');
    // Every mod the base can have, on tabs, likeliest first: a click adds it to the item you want.
    await user.click(screen.getByRole('button', { name: 'Browse every mod' }));
    const prefixes = screen.getByRole('tabpanel', { name: 'Prefixes' });
    const first = within(prefixes).getAllByRole('button')[0]!;
    const words = (first.querySelector('.mb-text')?.textContent ?? '').replace(/^\+ /, '').trim();
    await user.click(first);
    await waitFor(() => expect(within(prefixes).getAllByRole('button')[0]).toBeDisabled());
    expect(document.querySelector('.s-targetgrid')).toHaveTextContent(words.split(' ').slice(-2).join(' '));
    // The library: Compact by default, Detailed one click away and kept.
    await user.click(within(menu()).getByRole('link', { name: 'Craft library' }));
    await libraryShown();
    const show = () => within(screen.getByRole('group', { name: 'Show crafts' }));
    expect(show().getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'true');
    // Kind of mod chips narrow the list; every card names its difficulty; the patch is today's.
    expect(within(screen.getByRole('group', { name: 'Kind of mod' })).getAllByRole('button').length).toBeGreaterThan(0);
    expect(articles()[0]!.querySelector('.lib-diff')!.textContent).toMatch(/^(Easy|Medium|Hard|Expert)$/);
    expect(screen.getByText(/Game patch 1\.0\./)).toBeInTheDocument();
    await user.click(show().getByRole('button', { name: 'Detailed' }));
    await waitFor(() => expect(show().getByRole('button', { name: 'Detailed' })).toHaveAttribute('aria-pressed', 'true'));
    // A fresh load keeps Detailed.
    cleanup();
    await openPage('/simple.html#library', { keepStorage: true });
    await libraryShown();
    expect(show().getByRole('button', { name: 'Detailed' })).toHaveAttribute('aria-pressed', 'true');
    expect(errors).toEqual([]);
  }, T);

  it("S63 — the site's Discord: a big banner under the heading and the footer's Report a bug button link the server, in a new tab; × hides the banner for good", async () => {
    const user = await openSimple();
    const banner = screen.getByRole('region', { name: /Discord/ });
    expect(within(document.querySelector<HTMLElement>('.nav-bar')!).queryByRole('link', { name: /Discord/ })).toBeNull();
    const links = [within(banner).getByRole('link', { name: 'Join the Discord' }), within(document.querySelector<HTMLElement>('footer')!).getByRole('link', { name: 'Report a bug' })];
    for (const link of links) {
      expect(link.getAttribute('href')).toMatch(/^https:\/\/discord\.gg\/\w+$/);
      expect(link).toHaveAttribute('target', '_blank');
    }
    expect(within(document.querySelector<HTMLElement>('footer')!).getByRole('link', { name: 'Report a bug' })).toBeInTheDocument();
    await user.click(within(banner).getByRole('button', { name: 'Hide the Discord banner' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: /Discord/ })).toBeNull());
    // A fresh load: still hidden, the footer's button still there.
    cleanup();
    await openSimple({ keepStorage: true });
    expect(within(document.querySelector<HTMLElement>('footer')!).getByRole('link', { name: 'Report a bug' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Discord/ })).toBeNull();
  }, T);
});

const waySteps = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.s-way-step')];
// Each step shows its price, or says it has none yet; the total likewise (the shipped sheet may lack an omen).
const PRICE_OR_NONE = /\d[\d,.]*\s*(ex|div)\b|no price yet/;

describe('Atlas crafting', () => {
  it('S32 — Waystones: Atlas crafting opens from the planner on the guide, each goal and tier draws its steps, Back returns', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await user.click(within(screen.getAllByRole('navigation', { name: 'Pages' })[0]!).getByRole('link', { name: 'Atlas crafting' }));
    await waitFor(() => expect(window.location.hash).toBe('#atlas'));
    expect(await screen.findByRole('heading', { name: 'Atlas crafting', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'How to roll a waystone for loot' })).toBeInTheDocument();
    expect(searchBox()).toBeNull();
    for (const goal of ['Item Rarity', 'Pack Size', 'Magic and Rare Monsters', 'Waystones found']) {
      const button = screen.getByRole('button', { name: new RegExp(`^${goal}`) });
      await user.click(button);
      await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
      const n = waySteps().length;
      expect(n, `${goal}: steps`).toBeGreaterThanOrEqual(2);
      for (const s of waySteps()) expect(s.querySelector('.s-way-price')!.textContent).toMatch(PRICE_OR_NONE);
      expect(document.querySelector('.s-way-total')!.textContent).toMatch(/Currency for one waystone: \d|no price on today/);
      // 1.0: without a price for every Chaotic omen the reroll goes, the guide ends at six modifiers and says why.
      const note = screen.queryByText(/The Chaotic omens stopped dropping in 1\.0/);
      const reroll = waySteps().filter((s) => /Chaotic/.test(s.textContent ?? '')).length;
      if (reroll === 0) { expect(n, `${goal}: steps without omens`).toBe(2); expect(note).not.toBeNull(); } else expect(note).toBeNull();
    }
    // Every tier draws its guide.
    const tier = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Tier' });
    for (const o of [...tier.options].map((x) => x.textContent ?? '')) {
      await user.selectOptions(tier, o);
      expect(waySteps().length, o).toBeGreaterThan(0);
    }
    // Back to the gear planner, which kept its place.
    await act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 50)); });
    await waitFor(() => expect(window.location.hash).not.toBe('#atlas'));
    await waitFor(() => expect(searchBox()).not.toBeNull());
    expect(screen.queryByRole('heading', { name: 'How to roll a waystone for loot' })).toBeNull();
    expect(errors).toEqual([]);
  }, T);

  it("S33 — Waystones: the old #waystones link opens Atlas crafting on the guide, and the menu's Planner returns", async () => {
    const errors = pageErrors();
    const user = await openPage('/simple.html#waystones');
    expect(await screen.findByRole('heading', { name: 'How to roll a waystone for loot' }, { timeout: 60_000 })).toBeInTheDocument();
    expect(waySteps().length).toBeGreaterThan(0);
    // Opened from a link, there is no planner entry to go back to: the menu's Planner drops the hash instead.
    await user.click(within(document.querySelector<HTMLElement>('.nav-tabbar')!).getByRole('link', { name: /^Plan/ }));
    await waitFor(() => expect(window.location.hash).not.toMatch(/#(waystones|atlas)/));
    await waitFor(() => expect(searchBox()).toBeEnabled(), { timeout: 60_000 });
    expect(errors).toEqual([]);
  }, T);

  it('S33b — Precursor Tablets on Atlas crafting: pick a tablet and modifiers, the real solve prices it, and the guide keeps it', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await user.click(within(screen.getAllByRole('navigation', { name: 'Pages' })[0]!).getByRole('link', { name: 'Atlas crafting' }));
    await user.click(await screen.findByRole('button', { name: /Precursor Tablets/ }));
    await waitFor(() => expect(window.location.hash).toBe('#atlas/tablets'));
    await user.click(await screen.findByRole('button', { name: 'Overseer Tablet' }, { timeout: 30_000 }));
    expect(screen.getByRole('button', { name: 'Overseer Tablet' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: /Add .*increased Rarity of Items found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Add .*increased Experience gain in Map/ }));
    expect(document.querySelector('.s-tab-card')).toHaveTextContent('increased Experience gain in Map');
    await user.click(screen.getByRole('button', { name: 'What does it cost?' }));
    const result = () => screen.getByRole('region', { name: 'Your tablet plan' });
    await waitFor(() => expect(result()).toHaveTextContent(/THIS CRAFT COSTS/i), { timeout: 240_000 });
    expect(result().querySelector('.s-big')!.textContent).toMatch(/\d[\d,.]*\s*(ex|chaos|div)/);
    expect(within(result()).getByRole('heading', { name: 'Your steps' })).toBeInTheDocument();
    expect(within(result()).getByRole('heading', { name: 'Worth selling if it lands' })).toBeInTheDocument();
    // Back to the guide and back again: the planner kept its answer.
    await user.click(screen.getByRole('button', { name: /^Waystones/ }));
    expect(await screen.findByRole('heading', { name: 'How to roll a waystone for loot' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Precursor Tablets/ }));
    await waitFor(() => expect(result()).toHaveTextContent(/THIS CRAFT COSTS/i));
    expect(errors).toEqual([]);
  }, T);

  it('S61 — a tablet new in 1.0 (Breach): its never-counted modifiers say their odds are assumed, and it still gets a priced plan', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await user.click(within(screen.getAllByRole('navigation', { name: 'Pages' })[0]!).getByRole('link', { name: 'Atlas crafting' }));
    await user.click(await screen.findByRole('button', { name: /Precursor Tablets/ }));
    await user.click(await screen.findByRole('button', { name: 'Breach Tablet' }, { timeout: 30_000 }));
    expect(screen.getByRole('button', { name: 'Breach Tablet' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText(/never counted, so its odds are assumed/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: /Add .*increased Quantity of Wombgifts found in Map/ }));
    await user.click(screen.getByRole('button', { name: /Add .*increased Quantity of Hiveblood found in Map/ }));
    await user.click(screen.getByRole('button', { name: 'What does it cost?' }));
    const result = () => screen.getByRole('region', { name: 'Your tablet plan' });
    await waitFor(() => expect(result()).toHaveTextContent(/THIS CRAFT COSTS/i), { timeout: 240_000 });
    expect(result().querySelector('.s-big')!.textContent).toMatch(/\d[\d,.]*\s*(ex|chaos|div)/);
    expect(errors).toEqual([]);
  }, T);
});

