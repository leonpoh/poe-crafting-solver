// A target's "any N of" groups (the craft form's "Group ticked") are drawn together, one framed block per group under
// an "Any 1 of these 3" head, wherever the player listed the members (2026-12-16, a player's amulet with three groups
// read as twelve scattered lines each noted "any 2 of 5").
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider } from './I18n.tsx';
import { ItemCard, rowsOf, withOpen, type CardItem, type CardLine } from './ItemCard.tsx';

const wrap = (ui: ReactNode) => render(<I18nProvider initial="en" loaders={{}}>{ui}</I18nProvider>);
const g = (key: number, need: number, count: number) => ({ group: { key, need, count } });
const LINES: CardLine[] = [
  { lines: ['Life'], side: 'prefix', tier: 3, ...g(1, 1, 2) },
  { lines: ['Spirit'], side: 'prefix', tier: 2 },
  { lines: ['ES'], side: 'prefix', tier: 2, ...g(1, 1, 2) },
  { lines: ['Melee'], side: 'suffix', tier: 1, ...g(2, 1, 2) },
  { lines: ['Fire'], side: 'suffix', tier: 4, ...g(3, 2, 3) },
  { lines: ['Cold'], side: 'suffix', tier: 4, ...g(3, 2, 3) },
  { lines: ['Spell'], side: 'suffix', tier: 1, ...g(2, 1, 2) },
  { lines: ['Chaos'], side: 'suffix', tier: 4, ...g(3, 2, 3) },
];

describe('grouped mods on an item box', () => {
  it('gathers each group at its first member', () => {
    const rows = rowsOf(LINES).map((r) => ('line' in r ? r.line.lines[0] : `[${r.members.map((m) => m.lines[0]).join(' ')}]`));
    expect(rows).toEqual(['[Life ES]', 'Spirit', '[Melee Spell]', '[Fire Cold Chaos]']);
  });

  it('draws one framed block per group, headed with how many it needs', () => {
    const item: CardItem = { rarity: 'rare', base: 'Bladed Shoes', lines: LINES, slots: { prefixes: 2, maxPrefixes: 3, suffixes: 3, maxSuffixes: 3 } };
    const { container } = wrap(<ItemCard item={item} />);
    const blocks = [...container.querySelectorAll('.ic-group')];
    expect(blocks.map((b) => b.querySelector('.ic-group-head')?.textContent)).toEqual(['Any 1 of these 2', 'Any 1 of these 2', 'Any 2 of these 3']);
    expect(blocks[2]!.querySelectorAll('.ic-mod')).toHaveLength(3);
    expect(blocks[1]!.textContent).toContain('Melee');
    expect(blocks[1]!.textContent).toContain('Spell');
  });

  it('puts an open prefix slot after the prefixes, an open suffix slot at the end', () => {
    const rows = withOpen(rowsOf(LINES), ['prefix', 'suffix']).map((r) => ('open' in r ? `open ${r.open}` : 'line' in r ? r.line.lines[0] : 'group'));
    expect(rows).toEqual(['group', 'Spirit', 'open prefix', 'group', 'group', 'open suffix']);
    expect(withOpen([], ['prefix', 'suffix'])).toEqual([{ open: 'prefix' }, { open: 'suffix' }]);
    const sufOnly = rowsOf([{ lines: ['Fire'], side: 'suffix' }]);
    expect(withOpen(sufOnly, ['prefix']).map((r) => ('open' in r ? 'open' : 'line'))).toEqual(['open', 'line']);
  });
});
