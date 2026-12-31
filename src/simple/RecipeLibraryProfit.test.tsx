import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { CARDS_KEY, RecipeLibrary } from './RecipeLibrary.tsx';
import { RECIPES, craftTargets, recipeCraft, recipeView, type GradeRecord, type Recipe } from './recipes.ts';
import type { ListedCraft } from './profitShared.ts';
import { encodeCraft } from './share.ts';
import { pickEntry, NO_FILTERS, filterEntries, sortEntries } from './libraryBrowse.ts';
import { gradeSpec, profitOf, sellKey, surelyPays, sortByProfit, sortBySell, sortWithSells, specsOf, type Sells } from './libraryProfit.ts';
import { specOf, type SellSpec, type SellSummary } from '../lib/sellPrice.ts';

// THE LIBRARY'S "BEST PROFIT": each grade's cost against the price players checked for the same craft (looked up under
// the spec its opened Price check card uses), read through the cost's bound, sorted most profit first, and a craft
// nobody checked saying so instead of a number.

const data = loadShippedPatch('data/patches/0.5.0');
const LEAGUE = 'Fate of the Vaal';
const NOW = Date.parse('2026-12-01T12:00:00Z');

const unfilled: Recipe[] = RECIPES.filter((r) => !r.worn).map((r) => ({ ...r, grades: {} }));
const cost = (exalts: number, bound: 'exact' | 'upper' | 'lower' = 'exact'): GradeRecord => ({ cost: exalts, bound, divine: 100, pricesOf: '2026-11-20' });
const priced: Recipe[] = unfilled.map((r): Recipe => (r.id === 'speed-boots' ? { ...r, grades: { t1: cost(20_000), t12: cost(4_000, 'upper'), t14: cost(600, 'lower') } }
  : r.id === 'caster-wand' ? { ...r, grades: { t1: cost(9_000) } } : r));

const entry = (id: string) => pickEntry(data, recipeView(data, priced.find((r) => r.id === id)!));
const sell = (price: number, players = 2): SellSummary => ({ price, at: NOW - 3 * 3600_000, players });

// These read the Detailed card (the library opens Compact): its small print, details and sell line.
beforeEach(() => { try { sessionStorage.clear(); localStorage.clear(); localStorage.setItem(CARDS_KEY, 'detailed'); } catch { /* none */ } });

describe('the library\'s sell prices', () => {
  it('looks a grade up under the spec its opened Price check card asks about', () => {
    const r = priced.find((x) => x.id === 'speed-boots')!;
    const opened = recipeCraft(data, r, 't12');
    // The opened plan knows its one base (the recipe's), and its card searches that base only.
    expect(gradeSpec(data, entry('speed-boots'), 't12', LEAGUE)).toEqual(specOf(opened.baseId, LEAGUE, opened.targets, opened.baseName));
    // Each grade is its own craft on trade.
    const specs = specsOf(data, [entry('speed-boots')], LEAGUE);
    expect(new Set(specs.map((s) => JSON.stringify(s.spec))).size).toBe(3);
  });

  it('reads profit through the cost\'s bound, as the Price check card does', () => {
    const e = entry('speed-boots');
    const g = (id: string) => e.grades.find((x) => x.id === id)!;
    const sells: Sells = new Map([[sellKey(e, 't1'), sell(26_000)], [sellKey(e, 't12'), sell(3_000)], [sellKey(e, 't14'), sell(500)]]);
    expect(profitOf(e, g('t1'), sells)).toMatchObject({ profit: 6_000, bound: 'exact' });
    // "At most 4,000" selling for 3,000: shown as a loss of at most 1,000 ("≥ −1,000"), never hidden.
    expect(profitOf(e, g('t12'), sells)).toMatchObject({ profit: -1_000, bound: 'lower' });
    expect(surelyPays(profitOf(e, g('t12'), sells)!)).toBe(false);
    // "At least 600" selling for 500: loses at least 100.
    expect(profitOf(e, g('t14'), sells)).toMatchObject({ profit: -100, bound: 'upper' });
    // Above an "at most": pays at least the difference.
    expect(profitOf(e, g('t12'), new Map([[sellKey(e, 't12'), sell(5_000)]]))).toMatchObject({ profit: 1_000, bound: 'lower' });
    // Below an "at least" sells for more: "≤ +100", which may still lose, so it isn't counted as paying.
    const up = profitOf(e, g('t14'), new Map([[sellKey(e, 't14'), sell(700)]]))!;
    expect(up).toMatchObject({ profit: 100, bound: 'upper' });
    expect(surelyPays(up)).toBe(false);
  });

  it('sorts most profit first, then the crafts nobody checked, cheapest first', () => {
    const boots = entry('speed-boots');
    const wand = entry('caster-wand');
    const others = unfilled.filter((r) => r.id !== 'speed-boots' && r.id !== 'caster-wand').slice(0, 2).map((r) => pickEntry(data, recipeView(data, r)));
    const sells: Sells = new Map([[sellKey(boots, 't1'), sell(21_000)], [sellKey(wand, 't1'), sell(15_000)]]);
    const order = sortByProfit([...others, boots, wand], { ...NO_FILTERS, sort: 'profit' }, sells).map((e) => e.key);
    expect(order.slice(0, 2)).toEqual([wand.key, boots.key]);
    expect(order).toHaveLength(4);
  });

  it('"Highest sell price" puts the dearest checked sale first, then the rest cheapest first', () => {
    const boots = entry('speed-boots');
    const wand = entry('caster-wand');
    const others = unfilled.filter((r) => r.id !== 'speed-boots' && r.id !== 'caster-wand').slice(0, 2).map((r) => pickEntry(data, recipeView(data, r)));
    // The boots' best grade sells for more than the wand, though the wand's profit is bigger.
    const sells: Sells = new Map([[sellKey(boots, 't1'), sell(21_000)], [sellKey(boots, 't14'), sell(700)], [sellKey(wand, 't1'), sell(15_000)]]);
    const f = { ...NO_FILTERS, sort: 'sells' as const };
    expect(sortBySell([...others, wand, boots], f, sells).map((e) => e.key).slice(0, 2)).toEqual([boots.key, wand.key]);
    expect(sortWithSells([...others, wand, boots], f, sells).map((e) => e.key).slice(0, 2)).toEqual([boots.key, wand.key]);
  });
});

describe('Profit crafts: the recipes popular builds wear', () => {
  const worn = (id: string, by: number) => pickEntry(data, recipeView(data, { ...priced.find((r) => r.id === id)!, worn: { by, of: 1000, read: '2026-12-06' } }));
  it('the section keeps only recipes with a ladder count, and "Most worn" sorts by it', () => {
    const plain = entry('caster-wand');
    const ring = worn('resistance-ring', 120);
    const boots = worn('speed-boots', 540);
    const kept = filterEntries([plain, ring, boots], { ...NO_FILTERS, source: 'worn' });
    expect(kept.map((e) => e.key)).toEqual([ring.key, boots.key]);
    expect(sortEntries([plain, ring, boots], { ...NO_FILTERS, sort: 'worn' }).map((e) => e.key)).toEqual([boots.key, ring.key, plain.key]);
  });
});

describe('RecipeLibrary with sell prices', () => {
  function setup(sells: (specs: readonly { key: string; spec: SellSpec }[]) => Map<string, SellSummary>) {
    const loadSells = vi.fn((specs: readonly { key: string; spec: SellSpec }[]) => Promise.resolve(sells(specs)));
    render(<RecipeLibrary data={data} open busy={false} recipes={priced} suggestUrl="https://example.test" league={LEAGUE}
      onOpenCraft={vi.fn()} onOpenShare={vi.fn()} loadCosts={() => Promise.resolve(null)} loadLibrary={() => Promise.resolve(null)}
      now={() => NOW} loadSells={loadSells} />);
    return { loadSells, user: userEvent.setup() };
  }
  const byKey = (want: Record<string, number>) => (specs: readonly { key: string }[]) =>
    new Map(specs.filter((s) => want[s.key] !== undefined).map((s) => [s.key, sell(want[s.key]!)]));

  it('shows a grade\'s sell price and profit in words and sign, and a craft nobody checked says so', async () => {
    setup(byKey({ 'pick:speed-boots|t1': 26_000 }));
    const boots = screen.getByRole('article', { name: 'Speed boots' });
    await waitFor(() => expect(boots.textContent).toContain('All tier 1: Sells for about 260 div on trade (checked by 2 players, 3 h ago): about 60 div more than it costs to craft.'));
    expect(within(boots).getByRole('button', { name: /All tier 1.*sells ~260 div · \+60 div/ })).toBeInTheDocument();
    const wand = screen.getByRole('article', { name: 'Caster wand' });
    // Nobody checked it: the card keeps quiet until its details open.
    expect(within(wand).queryByText(/No sell price yet/)).toBeNull();
    fireEvent.click(within(wand).getByRole('button', { name: 'Cost this week and similar crafts' }));
    expect(within(wand).getByText(/No sell price yet/)).toBeInTheDocument();
  });

  // A bound read the wrong way round (until 2026-12-11): a cost of "at least 6 div" selling for 7 div said "at least
  // 1 div more than it costs", and one of "at most 40 div" selling for 30 div "at least 10 div less". Neither is known.
  it('says a craft\'s profit can\'t be told where its cost is a bound on the wrong side of the price', async () => {
    setup(byKey({ 'pick:speed-boots|t14': 700 }));
    const boots = screen.getByRole('article', { name: 'Speed boots' });
    await waitFor(() => expect(boots.textContent).toContain('Sells for about 7 div on trade (checked 3 h ago). Its craft cost isn\'t known closely enough to tell if that pays.'));
    expect(boots.textContent).not.toContain('more than it costs to craft');
  });

  it('says a craft\'s loss can\'t be told where its cost is only "at most"', async () => {
    setup(byKey({ 'pick:speed-boots|t12': 3_000 }));
    const boots = screen.getByRole('article', { name: 'Speed boots' });
    await waitFor(() => expect(boots.textContent).toContain('Sells for about 30 div on trade (checked 3 h ago). Its craft cost isn\'t known closely enough to tell if that pays.'));
    expect(boots.textContent).not.toContain('less than it costs to craft');
  });

  it('still says a bound that keeps its sign: above an "at most" pays at least the difference, below an "at least" loses at least it', async () => {
    setup(byKey({ 'pick:speed-boots|t12': 5_000 }));
    const boots = screen.getByRole('article', { name: 'Speed boots' });
    await waitFor(() => expect(boots.textContent).toContain('at least 10 div more than it costs to craft'));
  });

  it('says the profit it can tell rather than a bigger one it can\'t', async () => {
    // t14 ("at least 6 div") at 20 div reads "at most +14 div"; t1 (exactly 200 div) at 210 div pays about 10 div.
    setup(byKey({ 'pick:speed-boots|t14': 2_000, 'pick:speed-boots|t1': 21_000 }));
    const boots = screen.getByRole('article', { name: 'Speed boots' });
    await waitFor(() => expect(boots.textContent).toContain('All tier 1: Sells for about 210 div on trade (checked by 2 players, 3 h ago): about 10 div more than it costs to craft.'));
  });

  it('"Best profit first" puts the most profitable craft first', async () => {
    const { user, loadSells } = setup(byKey({ 'pick:speed-boots|t1': 21_000, 'pick:caster-wand|t1': 15_000 }));
    await waitFor(() => expect(loadSells).toHaveBeenCalled());
    await user.selectOptions(screen.getByRole('combobox', { name: /Sort/ }), 'Best profit first');
    await waitFor(() => expect(screen.getAllByRole('article')[0]).toHaveAccessibleName('Caster wand'));
    expect(screen.getAllByRole('article')[1]).toHaveAccessibleName('Speed boots');
    expect(screen.getByText(/Best profit uses the trade prices players typed/)).toBeInTheDocument();
  });

  it('the library itself offers no "Profit crafts" chip or "Most worn" sort: those crafts have their own page', () => {
    setup(byKey({}));
    expect(screen.queryByRole('button', { name: 'Profit crafts' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Most worn by top players first' })).toBeNull();
  });

  // A craft a player priced on trade and listed (server/profitListings.mjs): its plan's craft code, its whole cost (the
  // white base included) and the spec its price was typed under.
  const listing = (id: string, recipeId: string, costEx: number, league = LEAGUE): ListedCraft => {
    const r = priced.find((x) => x.id === recipeId)!;
    const c = recipeCraft(data, r, 't1');
    const targets = craftTargets(c);
    const craft = encodeCraft({ startMode: 'white', baseId: c.baseId, baseName: c.baseName, level: c.level, startText: '', targets, runes: [...c.runes],
      baseDiv: '1', budgetDiv: '', spare: false, split: 'auto', fracture: false, whittle: false });
    return { id, spec: specOf(c.baseId, league, targets, c.baseName), share: 'A'.repeat(21) + id.slice(-1), craft, at: NOW - 3600_000, baseDiv: 1,
      cost: { cost: costEx, bound: 'exact', pricesOf: '2026-11-30', divine: 100 } };
  };
  const profitPage = (listed: ListedCraft[], sells: (specs: readonly { key: string; spec: SellSpec }[]) => Sells, onOpenShare = vi.fn()) => {
    const loadSells = vi.fn((specs: readonly { key: string; spec: SellSpec }[]) => Promise.resolve(sells(specs)));
    render(<RecipeLibrary data={data} open busy={false} profitView recipes={priced} suggestUrl="https://example.test" league={LEAGUE}
      onOpenCraft={vi.fn()} onOpenShare={onOpenShare} loadCosts={() => Promise.resolve(null)} loadLibrary={() => Promise.resolve(null)}
      now={() => NOW} loadSells={loadSells} loadListed={() => Promise.resolve(listed)} rates={{ divine: 100 }} />);
    return { user: userEvent.setup(), loadSells };
  };
  /** Prices by the listed spec: what the player typed on that craft's plan. */
  const bySpec = (want: readonly [ListedCraft, number][]) => (specs: readonly { key: string; spec: SellSpec }[]) =>
    new Map(specs.flatMap((s) => { const hit = want.find(([l]) => JSON.stringify(l.spec) === JSON.stringify(s.spec)); return hit ? [[s.key, sell(hit[1])] as const] : []; }));

  it('the Profit crafts page lists the crafts players priced, best profit first, each with its cost, typed price and profit', async () => {
    const wand = listing('wand1', 'caster-wand', 9_000);
    const boots = listing('boot2', 'speed-boots', 20_000);
    const onOpenShare = vi.fn();
    const { loadSells } = profitPage([boots, wand], bySpec([[wand, 15_000], [boots, 21_000]]), onOpenShare);
    expect(screen.getByRole('heading', { level: 1, name: 'Profit crafts' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Sort/ })).toHaveValue('profit');
    // Caster wand: 150 - 90 = +60 div; speed boots: 210 - 200 = +10 div (100 ex a div).
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2));
    await waitFor(() => expect(screen.getAllByRole('article')[0]!.textContent).toContain('+60 div'));
    const [first, second] = screen.getAllByRole('article');
    expect(first!.textContent).toContain('~150 div');
    expect(second!.textContent).toContain('+10 div');
    // Looked up under the spec the price was typed under, never one worked out again from the craft.
    expect(loadSells.mock.calls.at(-1)![0].map((x) => x.spec)).toEqual(expect.arrayContaining([wand.spec, boots.spec]));
    // Nothing about poe.ninja or an extension: who wears it is not this page's question any more.
    expect(screen.queryByText(/of the top/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Look for profit crafts' })).toBeNull();
    expect(document.querySelector('.pf-summary')!.textContent).toContain('Make a profit2 of 2');
    fireEvent.click(within(first!).getByRole('button', { name: 'Open the plan' }));
    await waitFor(() => expect(onOpenShare).toHaveBeenCalledTimes(1));
    expect(onOpenShare.mock.calls[0]![0]).toContain(wand.craft);
  });

  it('leaves out a craft priced in another league, and says how to add one when none is listed', async () => {
    profitPage([listing('old1', 'caster-wand', 9_000, 'Some Old League')], () => new Map());
    await waitFor(() => expect(screen.getByText(/No crafts yet/)).toBeInTheDocument());
    expect(screen.queryAllByRole('article')).toHaveLength(0);
  });

  it('a price typed on a row is saved for the craft\'s spec and shown at once', async () => {
    const wand = listing('wand1', 'caster-wand', 9_000);
    const posted: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/profit/price') { posted.push(JSON.parse(init?.body as string)); return Promise.resolve(new Response(JSON.stringify({ summary: { price: 8_000, at: NOW, players: 2 }, listed: false }))); }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    try {
      const { user } = profitPage([wand], bySpec([[wand, 15_000]]));
      await waitFor(() => expect(screen.getAllByRole('article')[0]!.textContent).toContain('+60 div'));
      const row = screen.getAllByRole('article')[0]!;
      await user.type(within(row).getByRole('textbox', { name: /Cheapest on trade now/ }), '80');
      await user.click(within(row).getByRole('button', { name: 'Save price' }));
      await waitFor(() => expect(row.textContent).toContain('−10 div'));
      expect(posted).toEqual([{ spec: wand.spec, price: 8_000 }]);
    } finally { vi.unstubAllGlobals(); }
  });
});
