import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { RECIPES, recipeView, type GradeRecord, type Recipe } from './recipes.ts';
import { pickEntry, NO_FILTERS } from './libraryBrowse.ts';
import { sellKey, type Sells } from './libraryProfit.ts';
import { ProfitSummary } from './ProfitList.tsx';

// The Profit crafts summary's "Best profit" is a bound whenever the craft's cost is one: a cost of "at most 4,000"
// selling for 5,000 pays AT LEAST 1,000, and the row below says "≥ +10 div". The summary must say so too, never a bare
// "+10 div" that reads as exact (CLAUDE.md: a number the app can't know exactly says so on screen).

const data = loadShippedPatch('data/patches/0.5.0');
const NOW = Date.parse('2026-12-01T12:00:00Z');
const cost = (exalts: number, bound: 'exact' | 'upper' | 'lower'): GradeRecord => ({ cost: exalts, bound, divine: 100, pricesOf: '2026-11-20' });
const boots = (grades: Recipe['grades']) => {
  const r = RECIPES.find((x) => x.id === 'speed-boots')!;
  return pickEntry(data, recipeView(data, { ...r, grades }));
};
const sell = (price: number) => ({ price, at: NOW - 3_600_000, players: 2 });
const bestText = (): string => screen.getByText('Best profit').parentElement!.querySelector('b')!.textContent ?? '';

describe('Profit crafts summary: the best profit keeps its bound', () => {
  it('an "at most" cost selling above it reads "at least" the difference', () => {
    const e = boots({ t12: cost(4_000, 'upper') });
    const sells: Sells = new Map([[sellKey(e, 't12'), sell(5_000)]]);
    render(<ProfitSummary entries={[e]} filters={NO_FILTERS} sells={sells} />);
    expect(bestText()).toBe('≥ +10 div');
  });

  it('an "at least" cost selling below it reads "at most" the loss', () => {
    const e = boots({ t14: cost(600, 'lower') });
    const sells: Sells = new Map([[sellKey(e, 't14'), sell(500)]]);
    render(<ProfitSummary entries={[e]} filters={NO_FILTERS} sells={sells} />);
    expect(bestText()).toBe('≤ −1 div');
  });

  it('an exact cost reads a plain number', () => {
    const e = boots({ t1: cost(20_000, 'exact') });
    const sells: Sells = new Map([[sellKey(e, 't1'), sell(26_000)]]);
    render(<ProfitSummary entries={[e]} filters={NO_FILTERS} sells={sells} />);
    expect(bestText()).toBe('+60 div');
  });
});
