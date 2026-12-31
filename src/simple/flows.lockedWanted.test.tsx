// A pasted item's fractured mod is among the mods the player wants (lockedWanted.ts): left out, the plan counted it as junk and
// could set the item aside. A bow bought for its fractured Physical Damage was, and the form said nothing (2026-12-31).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { shippedEngine, openSimple, holdItem, want } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const bow = (mods: string): string => ['Item Class: Bows', 'Rarity: Rare', 'Rift Breeze', 'Warmonger Bow', '--------', 'Quality: +21% (augmented)', '--------', 'Item Level: 82', '--------', mods].join('\n');
const LOCKED = '{ Fractured Prefix Modifier "Tyrannical" (Tier: 2) — Damage, Physical, Attack }\n169(155-169)% increased Physical Damage\n--------\nFractured Item';
const rows = (): string[] => [...document.querySelectorAll('.s-targets tr')].map((r) => r.textContent ?? '');
const missing = (): HTMLElement | null => screen.queryByTestId('locked-missing');

describe('a fractured mod on the item the player starts from', () => {
  it('is wanted once the item is pasted, at its tier, and the form says why', async () => {
    const user = await openSimple();
    await holdItem(user, bow(LOCKED));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toMatch(/increased Physical Damage/);
    expect(within(document.querySelector<HTMLElement>('.s-targets')!).getByRole('combobox')).toHaveValue('2');
    expect(screen.getByTestId('locked-wanted')).toHaveTextContent('Fractured on your item. Added for you, because it can’t be removed.');
    expect(missing()).toBeNull();
  });

  it('taken out, is named with a button that puts it back', async () => {
    const user = await openSimple();
    await holdItem(user, bow(LOCKED));
    await user.click(await screen.findByRole('button', { name: /^Remove .*increased Physical Damage/ }));
    expect(rows()).toHaveLength(0);
    expect(missing()).toHaveTextContent(/169\(?.*% increased Physical Damage/);
    await user.click(within(missing()!).getByRole('button', { name: 'Add it to the mods I want' }));
    expect(rows()).toHaveLength(1);
    expect(missing()).toBeNull();
  });

  it('goes with its item when another is pasted, and the player’s own mods stay', async () => {
    const user = await openSimple();
    await holdItem(user, bow(LOCKED));
    await want(user, 'attack speed', /^\+? ?X% increased Attack Speed/);
    await waitFor(() => expect(rows()).toHaveLength(2));
    await holdItem(user, bow('+20 to Dexterity'));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toMatch(/Attack Speed/);
    expect(missing()).toBeNull();
  });

  it('a craft saved without it opens as it was, with the warning', async () => {
    const craft = { v: 1, m: 'p', b: 'Bows', lv: 82, st: bow(LOCKED), t: [['Bows/LocalPhysicalDamage', 1]], sp: 1, o: 'a', fr: 0, wh: 0, bd: '10' };
    await openSimple({ url: `/simple.html?c=${Buffer.from(JSON.stringify(craft)).toString('base64url')}` });
    await waitFor(() => expect(missing()).not.toBeNull());
    expect(rows()).toHaveLength(1);
  });

  it('a pasted target without it still has it', async () => {
    const user = await openSimple();
    await holdItem(user, bow(LOCKED));
    const box = document.querySelector<HTMLElement>('#plan-want textarea')!;
    await user.click(box); await user.paste(bow('Adds 30 to 50 Physical Damage'));
    await user.click(document.querySelector<HTMLElement>('#plan-want textarea ~ .s-row button')!);
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(missing()).toBeNull();
  });
});
