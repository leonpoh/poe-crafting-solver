import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { RECIPES, recipeView, type GradeRecord, type Recipe } from './recipes.ts';
import { pickEntry, NO_FILTERS } from './libraryBrowse.ts';
import { sellKey, type Sells } from './libraryProfit.ts';
import { ProfitList } from './ProfitList.tsx';
import { LibraryCard } from './LibraryCard.tsx';

// A profit read through a cost that is only a bound can have a sign nobody knows: a cost of "at least 400" selling for
// 500 pays AT MOST +1 div, which may be a loss; a cost of "at most 600" selling for 500 loses AT MOST 1 div, which may
// be a profit. The number keeps its "≤"/"≥", but the Profit crafts row coloured it green or red and captioned it
// "per craft" / "loss per craft", and the library card's grade line coloured it the same way: a sign claimed in colour
// and words that the bound cannot tell (`signKnown`, libraryProfit.ts; the library's sell line has said so since
// 2026-12-11).

const data = loadShippedPatch('data/patches/0.5.0');
const NOW = Date.parse('2026-12-01T12:00:00Z');
const cost = (exalts: number, bound: 'exact' | 'upper' | 'lower'): GradeRecord => ({ cost: exalts, bound, divine: 100, pricesOf: '2026-11-20' });
const boots = (grades: Recipe['grades']) => {
  const r = RECIPES.find((x) => x.id === 'speed-boots')!;
  return pickEntry(data, recipeView(data, { ...r, grades }));
};
const sell = (price: number) => ({ price, at: NOW - 3_600_000, players: 2 });

const profitCell = (): HTMLElement => screen.getAllByText('Expected profit')
  .map((x) => x.parentElement!).find((x) => x.classList.contains('pf-cell'))!;
const row = (grade: string, c: GradeRecord, price: number): HTMLElement => {
  const e = boots({ [grade]: c });
  const sells: Sells = new Map([[sellKey(e, grade), sell(price)]]);
  render(<ProfitList entries={[e]} data={data} filters={NO_FILTERS} sells={sells} now={NOW} divine={100} onOpen={() => undefined} />);
  return profitCell();
};
const coloured = (el: Element): string | null =>
  el.classList.contains('lib-gain') ? 'gain' : el.classList.contains('lib-loss') ? 'loss' : null;

describe('Profit crafts row: a profit whose sign its bound cannot tell is neither green nor red', () => {
  it('a cost of "at least" under the price: "≤ +1 div", no colour, no "per craft"', () => {
    const cell = row('t14', cost(400, 'lower'), 500);
    expect(cell.textContent).toContain('≤ +1 div');
    expect(coloured(cell)).toBeNull();
    expect(cell.textContent).not.toMatch(/per craft/);
    expect(cell.textContent).toContain("can't tell yet");
  });

  it('a cost of "at most" over the price: "≥ −1 div", no colour, no "loss per craft"', () => {
    const cell = row('t14', cost(600, 'upper'), 500);
    expect(cell.textContent).toContain('≥ −1 div');
    expect(coloured(cell)).toBeNull();
    expect(cell.textContent).not.toMatch(/per craft/);
  });

  it('a bound that does tell keeps its colour and words', () => {
    const cell = row('t14', cost(400, 'upper'), 500);
    expect(cell.textContent).toContain('≥ +1 div');
    expect(coloured(cell)).toBe('gain');
    expect(cell.textContent).toContain('per craft');
  });

  it('a known loss and an exact profit keep theirs', () => {
    const lossCell = row('t14', cost(600, 'lower'), 500);
    expect(coloured(lossCell)).toBe('loss');
    expect(lossCell.textContent).toContain('loss per craft');
  });

  it('an exact profit stays green', () => {
    const cell = row('t1', cost(400, 'exact'), 500);
    expect(coloured(cell)).toBe('gain');
  });
});

describe('library card grade line: the same rule', () => {
  const card = (c: GradeRecord, price: number): HTMLElement => {
    const e = boots({ t14: c });
    const sells: Sells = new Map([[sellKey(e, 't14'), sell(price)]]);
    const { container } = render(<LibraryCard e={e} all={[e]} data={data} filters={NO_FILTERS} budget={undefined} today={undefined}
      saved={false} onSave={() => undefined} onOpen={() => undefined} sells={sells} now={NOW} />);
    return container.querySelector('.lib-sell')!;
  };

  it('"≤ +1 div" off a cost of "at least" is not coloured a gain', () => {
    const s = card(cost(400, 'lower'), 500);
    expect(s.textContent).toContain('≤ +1 div');
    expect(coloured(s)).toBeNull();
  });

  it('"≥ −1 div" off a cost of "at most" is not coloured a loss', () => {
    const s = card(cost(600, 'upper'), 500);
    expect(s.textContent).toContain('≥ −1 div');
    expect(coloured(s)).toBeNull();
  });

  it('a sign the bound tells keeps its colour', () => {
    expect(coloured(card(cost(400, 'upper'), 500))).toBe('gain');
  });
});
