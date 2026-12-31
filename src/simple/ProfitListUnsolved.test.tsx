import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { GRADES, RECIPES, recipeView, type Recipe } from './recipes.ts';
import { pickEntry, NO_FILTERS } from './libraryBrowse.ts';
import { sellKey, type Sells } from './libraryProfit.ts';
import { ProfitList, ProfitSummary } from './ProfitList.tsx';

// A craft with no cost on any grade yet (`grades: {}`) can still hold a price on the shared list, priced from its
// grades' specs alone (the earlier player-read Profit crafts did this, until 2026-12-18). Its row
// said "Not checked yet" over a price the shared list held: the row read the Divine Orb rate only off the grade's
// cost, and showed the first grade even when another one was the grade priced.

const data = loadShippedPatch('data/patches/0.5.0');
const NOW = Date.parse('2026-12-01T12:00:00Z');
const unsolved = (): ReturnType<typeof pickEntry> => {
  const r: Recipe = { ...RECIPES.find((x) => x.id === 'speed-boots')!, grades: {} };
  return pickEntry(data, recipeView(data, r));
};
const sell = (price: number) => ({ price, at: NOW - 3_600_000, players: 1 });
const sellsCell = (): HTMLElement => screen.getAllByText('Sells for')
  .map((x) => x.parentElement!).find((x) => x.classList.contains('pf-cell'))!;

describe('Profit crafts: a craft not worked out yet still shows the price someone checked', () => {
  it('the first grade priced: its price, in divine at the page\'s rate', () => {
    const e = unsolved();
    expect(e.grades.every((g) => g.cost === null)).toBe(true);
    const sells: Sells = new Map([[sellKey(e, e.grades[0]!.id), sell(5_000)]]);
    render(<ProfitList entries={[e]} data={data} filters={NO_FILTERS} sells={sells} now={NOW} divine={100} onOpen={() => undefined} />);
    const cell = sellsCell();
    expect(within(cell).queryByText('Not checked yet')).toBeNull();
    expect(cell.textContent).toContain('~50 div');
  });

  it('another grade priced: the row shows that grade and its price', () => {
    const e = unsolved();
    const other = GRADES[GRADES.length - 1]!.id;
    expect(e.grades[0]!.id).not.toBe(other);
    const sells: Sells = new Map([[sellKey(e, other), sell(5_000)]]);
    render(<ProfitList entries={[e]} data={data} filters={NO_FILTERS} sells={sells} now={NOW} divine={100} onOpen={() => undefined} />);
    expect(sellsCell().textContent).toContain('~50 div');
  });

  it('the summary counts it as having a trade price', () => {
    const e = unsolved();
    const sells: Sells = new Map([[sellKey(e, GRADES[GRADES.length - 1]!.id), sell(5_000)]]);
    render(<ProfitSummary entries={[e]} filters={NO_FILTERS} sells={sells} />);
    expect(screen.getByText('Have a trade price').parentElement!.querySelector('b')!.textContent).toBe('1 of 1');
  });
});
