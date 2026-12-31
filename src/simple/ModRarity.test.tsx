import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, renderHook, waitFor } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listDesecrated, listMods } from '../lib/engine.ts';
import type { EngineMod } from '../lib/engineTypes.ts';
import { ModPickRow, RarestToggle, RarityLine, RarityNote, useModChances } from './ModRarity.tsx';
import { chanceText, modChance } from './rarity.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const boots = (runes: readonly string[] = []) => { const m = listMods(data, 'Boots_dex_int', runes); return [...m.prefixes, ...m.suffixes]; };
const ms = boots().find((m) => m.source === 'normal' && /Movement Speed/.test(m.text))!;

describe('search rows (RAR-1, RAR-11)', () => {
  it('a normal mod\'s row shows its any-tier chance, labelled, and the chance is in the button\'s name', () => {
    const c = modChance(data, 'Boots_dex_int', 82, [], ms);
    const p = c.kind === 'chance' ? c.p : NaN;
    render(<ul><ModPickRow mod={ms} tag="" chance={c} onAdd={() => {}} /></ul>);
    const btn = screen.getByRole('button');
    expect(btn).toHaveTextContent(`Any tier: ${chanceText(p)}`);
    expect(btn).toHaveAccessibleName(expect.stringContaining(`(${ms.type}) Any tier: ${chanceText(p)}`));
    expect(btn).toHaveAccessibleName(expect.stringContaining(`Any tier: ${chanceText(p)}`));
    expect(btn).toHaveAccessibleName(expect.stringContaining('Movement Speed'));
  });

  it('adds the mod on a click', async () => {
    const onAdd = vi.fn();
    render(<ul><ModPickRow mod={ms} tag="" chance={modChance(data, 'Boots_dex_int', 82, [], ms)} onAdd={onAdd} /></ul>);
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith(ms));
  });

  it('a desecrated row carries ≈ and the word estimate on screen, not only in a tooltip (RAR-6)', () => {
    const des = listDesecrated(data, 'Body_Armours_str')[0]!;
    render(<ul><ModPickRow mod={des} tag=", desecrated" chance={modChance(data, 'Body_Armours_str', 82, [], des)} onAdd={() => {}} /></ul>);
    const btn = screen.getByRole('button');
    expect(btn).toHaveTextContent(/≈ 1 in [\d,]+ \([\d.]+%\) per Desecration \(estimate\)|under 0\.1% per Desecration \(estimate\)/);
  });

  it('an essence-only row says how you get it and shows no percentage (RAR-8)', () => {
    const ess = boots().find((m) => m.source === 'essence')!;
    render(<ul><ModPickRow mod={ess} tag="" chance={modChance(data, 'Boots_dex_int', 82, [], ess)} onAdd={() => {}} /></ul>);
    const btn = screen.getByRole('button');
    expect(btn).toHaveTextContent('From an essence only, never rolled');
    expect(btn.querySelector('.s-rarity')!.textContent).toBe('From an essence only, never rolled');
  });

  it('a jewel row is marked ≈ … (estimate) the same way (RAR-7)', () => {
    const j = [...listMods(data, 'Jewels_ruby').prefixes][0]!;
    render(<ul><ModPickRow mod={j} tag="" chance={modChance(data, 'Jewels_ruby', 82, [], j)} onAdd={() => {}} /></ul>);
    expect(screen.getByRole('button')).toHaveTextContent(/Any tier: ≈ 1 in [\d,]+ \([\d.]+%\) \(estimate\)/);
  });
});

describe('the wanted-mods table (RAR-2, RAR-5)', () => {
  it('counts the asked tier or better, labelled with it, and changes with the tier', () => {
    const n = ms.tiers.length;
    const { rerender } = render(<RarityLine data={data} baseId="Boots_dex_int" level={82} runes={[]} mod={ms} tierDisplay={1} />);
    const t1 = modChance(data, 'Boots_dex_int', 82, [], ms, 1);
    expect(screen.getByText('At tier 1:')).toBeInTheDocument();
    expect(screen.getByText(chanceText(t1.kind === 'chance' ? t1.p : NaN))).toBeInTheDocument();
    rerender(<RarityLine data={data} baseId="Boots_dex_int" level={82} runes={[]} mod={ms} tierDisplay={n} />);
    const any = modChance(data, 'Boots_dex_int', 82, [], ms);
    expect(screen.getByText('Any tier:')).toBeInTheDocument();
    expect(screen.getByText(chanceText(any.kind === 'chance' ? any.p : NaN))).toBeInTheDocument();
    expect(chanceText(any.kind === 'chance' ? any.p : NaN)).not.toBe(chanceText(t1.kind === 'chance' ? t1.p : NaN));
  });

  it('a tier the item level gates out says so instead of a chance', () => {
    const best = data.mods.get(ms.id)!.tiers.at(-1)!;
    render(<RarityLine data={data} baseId="Boots_dex_int" level={best.ilvl - 1} runes={[]} mod={ms} tierDisplay={1} />);
    expect(screen.getByText(`Can't roll at item level ${best.ilvl - 1} (needs ${best.ilvl})`)).toBeInTheDocument();
    expect(screen.queryByText(/1 in/)).toBeNull();
  });
});

describe('the note under the list (RAR-9, RAR-6)', () => {
  it('says it is one new mod on a clean item and that real odds depend on the item', () => {
    render(<RarityNote level={82} desecrated={false} estimate={false} />);
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent(/one new mod on a clean item/i);
    expect(note).toHaveTextContent(/item level 82/);
    expect(note).toHaveTextContent(/already on the item/);
    expect(note).not.toHaveTextContent(/Desecration/);
  });
  it('explains Desecration rows and estimates when they are shown', () => {
    render(<RarityNote level={82} desecrated estimate />);
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent(/per Desecration/);
    expect(note).toHaveTextContent(/three/);
    expect(note).toHaveTextContent(/\(estimate\)/);
    expect(note).toHaveTextContent(/assumed/);
  });
});

describe('recomputes when the item changes (RAR-10)', () => {
  it('a new item level or a socketed pool rune moves every chance, and the rune lowers the others', () => {
    const { result, rerender } = renderHook((p: { level: number; runes: string[]; mods: EngineMod[] }) =>
      useModChances(data, 'Boots_dex_int', p.level, p.runes, p.mods), { initialProps: { level: 82, runes: [] as string[], mods: boots() } });
    const plain = result.current.get(ms.id)!;
    rerender({ level: 40, runes: [], mods: boots() });
    const low = result.current.get(ms.id)!;
    rerender({ level: 82, runes: ['uhtreds-sidereus'], mods: boots(['uhtreds-sidereus']) });
    const runed = result.current.get(ms.id)!;
    expect(plain.kind === 'chance' && low.kind === 'chance' && plain.p !== low.p).toBe(true);
    expect(plain.kind === 'chance' && runed.kind === 'chance' && runed.p < plain.p && runed.estimate).toBe(true);
  });
  it('a new base is worked out on that base', () => {
    const rings = [...listMods(data, 'Rings').prefixes];
    const { result } = renderHook(() => useModChances(data, 'Rings', 82, [], rings));
    expect(result.current.get(rings[0]!.id)).toEqual(modChance(data, 'Rings', 82, [], rings[0]!));
  });
});

describe('Rarest first (RAR-13)', () => {
  it('is a real button with aria-pressed that toggles', async () => {
    const onToggle = vi.fn();
    const { rerender } = render(<RarestToggle on={false} onToggle={onToggle} />);
    const b = screen.getByRole('button', { name: 'Rarest first' });
    expect(b).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(b);
    await waitFor(() => expect(onToggle).toHaveBeenCalledWith(true));
    rerender(<RarestToggle on onToggle={onToggle} />);
    expect(screen.getByRole('button', { name: 'Rarest first' })).toHaveAttribute('aria-pressed', 'true');
  });
});
