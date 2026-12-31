// The mod browser: every mod the base can have on tabs (prefixes, suffixes, desecrated), likeliest first, with the
// game's tags; kind chips narrow it; a click adds the mod.
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listBases, listDesecrated, listMods } from '../lib/engine.ts';
import { I18nProvider } from './I18n.tsx';
import { ModBrowser, browseList } from './ModBrowser.tsx';
import { modChance, type ModChance } from './rarity.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const baseId = listBases(data).find((b) => b.id === 'Wands')?.id ?? 'Wands';
const m = listMods(data, baseId);
const all = [...m.prefixes, ...m.suffixes, ...listDesecrated(data, baseId)];
const chances = new Map<string, ModChance>(all.map((x) => [x.id, modChance(data, baseId, 82, [], x)]));
const p = (id: string): number => { const c = chances.get(id); return c?.kind === 'chance' ? c.p : -1; };

describe('the mod browser', () => {
  it('puts each mod on its tab once, likeliest first', () => {
    const pre = browseList(all, 'prefix', [], () => [], (x) => chances.get(x.id));
    expect(pre.every((x) => x.type === 'prefix' && x.source !== 'desecrated')).toBe(true);
    const odds = pre.map((x) => p(x.id)).filter((x) => x >= 0);
    expect(odds).toEqual([...odds].sort((a, b) => b - a));
    const des = browseList(all, 'desecrated', [], () => [], (x) => chances.get(x.id));
    expect(des.every((x) => x.source === 'desecrated')).toBe(true);
  });

  it('narrows to a kind of mod and adds the one clicked', () => {
    const onAdd = vi.fn();
    render(<I18nProvider initial="en" loaders={{}}><ModBrowser data={data} mods={all} chances={chances} wanted={new Set()} onAdd={onAdd} /></I18nProvider>);
    const list = screen.getByRole('tabpanel', { name: 'Prefixes' });
    const before = within(list).getAllByRole('button').length;
    fireEvent.click(within(screen.getByRole('group', { name: 'Kind of mod' })).getByRole('button', { name: 'Mana' }));
    const rows = within(list).getAllByRole('button');
    expect(rows.length).toBeLessThan(before);
    expect(rows.every((r) => r.textContent?.includes('Mana'))).toBe(true);
    fireEvent.click(rows[0]!);
    expect(onAdd).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('tab', { name: /Suffixes/ }));
    expect(screen.getByRole('tabpanel', { name: 'Suffixes' })).toBeTruthy();
  });
});
