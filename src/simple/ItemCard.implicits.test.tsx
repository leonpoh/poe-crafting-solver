// Every item box shows its base's implicit lines, as the game's tooltip does (2026-12-07): step cards, outcomes, the
// goal, the library's and Profit crafts' cards, not only the white base and the target.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider } from './I18n.tsx';
import { ItemCard, ImplicitRows, withImplicits, type CardItem } from './ItemCard.tsx';

const wrap = (ui: ReactNode) => render(<I18nProvider initial="en" loaders={{}}>{ui}</I18nProvider>);
const RUBY = '+(20-30)% to Fire Resistance';

describe('base implicits on item boxes', () => {
  it('a step card with only modifiers gets its base implicit above them', () => {
    const item: CardItem = { rarity: 'magic', base: 'Ruby Ring', lines: [{ lines: ['+45 to maximum Life'], side: 'prefix', tier: 1 }] };
    const { container } = wrap(<ItemCard item={item} />);
    const implicit = container.querySelector('.ic-implicit');
    expect(implicit?.textContent).toBe(RUBY);
    // Above the modifiers, in its own block.
    const all = [...container.querySelectorAll('.ic-mod')].map((li) => li.textContent);
    expect(all.indexOf(RUBY)).toBeLessThan(all.findIndex((t) => t?.includes('maximum Life')));
  });

  it('an item that read its own implicit (a paste) keeps it and gets no second copy', () => {
    const item: CardItem = { rarity: 'rare', base: 'Ruby Ring', lines: [{ lines: ['+27% to Fire Resistance'], kind: 'implicit' }] };
    expect(withImplicits(item)).toEqual(item.lines);
    const { container } = wrap(<ItemCard item={item} />);
    expect(container.querySelectorAll('.ic-implicit')).toHaveLength(1);
  });

  it('a base with no implicit, or a family name, draws none', () => {
    expect(withImplicits({ rarity: 'rare', base: 'Bladed Shoes', lines: [] })).toEqual([]);
    expect(withImplicits({ rarity: 'rare', base: 'Boots · Dex + Int', lines: [] })).toEqual([]);
  });

  it('a white base shows its implicit, a line, then its open slots', () => {
    const item: CardItem = { rarity: 'normal', base: 'Ruby Ring', lines: [], slots: { prefixes: 0, maxPrefixes: 3, suffixes: 0, maxSuffixes: 3 } };
    const { container } = wrap(<ItemCard item={item} />);
    const lists = container.querySelectorAll('.ic-mods');
    expect(lists).toHaveLength(2);
    expect(lists[0]!.textContent).toBe(RUBY);
    expect(lists[1]!.querySelectorAll('.ic-open')).toHaveLength(6);
  });

  it('the library and Profit crafts cards list the base implicit', () => {
    wrap(<ImplicitRows base="Ruby Ring" />);
    expect(screen.getByTestId('lib-implicits').textContent).toBe(RUBY);
  });
});

describe('base implicits on the step cards (MiniCard)', () => {
  it('a step card item and a new white base both show the base implicit above the mods', async () => {
    const { MiniCard } = await import('./LevelLadder.tsx');
    const { container, rerender } = render(<MiniCard rarity="magic" base="Ruby Ring" lines={[{ t: 'Junk suffix', k: 'junk', side: 'suffix' }]} />);
    expect(container.querySelector('.mc-implicit')?.textContent).toBe(RUBY);
    rerender(<MiniCard rarity="normal" base="New white Ruby Ring" lines={[]} />);
    expect(container.querySelector('.mc-implicit')?.textContent).toBe(RUBY);
    rerender(<MiniCard rarity="normal" base="Bladed Shoes" lines={[]} />);
    expect(container.querySelector('.mc-implicit')).toBeNull();
  });
});
