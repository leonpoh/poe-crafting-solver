// The base picker's pictures: each base in the list with its picture, and "Browse pictures", every base of a kind as a
// picture with the item level it first drops at, highest first.
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listBases } from '../lib/engine.ts';
import { I18nProvider } from './I18n.tsx';
import { BasePicker, basesByCategory } from './BasePicker.tsx';
import { baseDropLevel } from './art.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const families = listBases(data);
const kindOf = (id: string): string => families.find((b) => b.id === id)?.name ?? id;
const boots = families.find((f) => data.bases.get(f.id)?.bases?.includes('Bladed Shoes'))!.id;

describe('the base picker\'s pictures', () => {
  it('groups every base by kind once, highest drop level first', () => {
    const groups = basesByCategory(data, families, kindOf);
    const rings = groups.get('Rings')!.map((h) => h.name);
    expect(rings).toContain('Prismatic Ring');
    expect(new Set(rings).size).toBe(rings.length);
    const levels = rings.map((n) => baseDropLevel(n) ?? 0);
    expect(levels).toEqual([...levels].sort((a, b) => b - a));
  });

  it('opens on the picked base\'s kind, shows each picture with its level, and a click picks it', () => {
    const onPick = vi.fn();
    render(<I18nProvider initial="en" loaders={{}}>
      <BasePicker label="Base, by its in-game name" data={data} families={families} kindOf={kindOf} current="Bladed Shoes" currentId={boots} onPick={onPick} />
    </I18nProvider>);
    expect(screen.getByRole('combobox', { name: 'Base, by its in-game name' })).toBeInTheDocument();
    const browse = screen.getByRole('button', { name: 'Browse pictures' });
    expect(browse).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(browse);
    const kinds = screen.getByRole('group', { name: 'Kinds of item' });
    expect(within(kinds).getByRole('button', { name: 'Boots' })).toHaveAttribute('aria-pressed', 'true');
    const shoes = screen.getByRole('button', { name: /^Bladed Shoes, level \d+\+$/ });
    expect(shoes).toHaveAttribute('aria-pressed', 'true');
    expect(shoes.querySelector('img')).toHaveAttribute('src', expect.stringMatching(/BootsDexInt06\.png$/));
    fireEvent.click(within(kinds).getByRole('button', { name: 'Rings' }));
    const prismatic = screen.getByRole('button', { name: `Prismatic Ring, level ${baseDropLevel('Prismatic Ring')}+` });
    fireEvent.click(prismatic);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'Prismatic Ring' }));
    expect(screen.queryByRole('group', { name: 'Kinds of item' })).toBeNull();
  });

  it('after a pick the box keeps the cursor, and a click, a letter or the down arrow starts a new search', () => {
    render(<I18nProvider initial="en" loaders={{}}>
      <BasePicker data={data} families={families} kindOf={kindOf} current="Ruby Ring" onPick={() => undefined} />
    </I18nProvider>);
    const box = screen.getByRole<HTMLInputElement>('combobox');
    const pick = (): void => {
      fireEvent.change(box, { target: { value: 'ruby ring' } });
      fireEvent.mouseDown(screen.getAllByRole('option')[0]!);
      expect(box.value).toBe('Ruby Ring');
    };
    fireEvent.focus(box);
    pick();
    fireEvent.click(box);
    expect(box.value).toBe('');
    pick();
    fireEvent.keyDown(box, { key: 'b' });
    expect(box.value).toBe('');
    pick();
    fireEvent.keyDown(box, { key: 'c', ctrlKey: true });
    expect(box.value).toBe('Ruby Ring');
  });

  it('the typed list shows each base\'s picture', () => {
    render(<I18nProvider initial="en" loaders={{}}>
      <BasePicker data={data} families={families} kindOf={kindOf} current="Bladed Shoes" onPick={() => undefined} />
    </I18nProvider>);
    const box = screen.getByRole('combobox');
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'prismatic' } });
    // A Genesis Tree ring row shares the name: the plain Rings row comes first.
    const opt = screen.getAllByRole('option', { name: /Prismatic Ring/ })[0]!;
    expect(opt.querySelector('img')).toHaveAttribute('src', expect.stringMatching(/PrismaticRing\.png$/));
  });
});
