// "One line fits two modifiers": a pasted line the text can't settle says so under the box, and its button takes the other
// modifier (the maintainer's call, 2027-01-01).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, screen, within } from '@testing-library/react';
import { shippedEngine, openSimple, pickBase, type User } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const item = (itemClass: string, base: string, lines: readonly string[]): string =>
  `Item Class: ${itemClass}\nRarity: Rare\nDoom Loop\n${base}\n--------\nItem Level: 81\n--------\n${lines.join('\n')}`;
const TIARA = ['36% increased Energy Shield', '+114 to maximum Life', '+107 to maximum Mana', '+2 to Level of all Minion Skills', '+34% to Fire Resistance', '+40% to Cold Resistance'];

const rows = (): string[] => [...document.querySelectorAll<HTMLTableRowElement>('.s-targets tr')].map((r) => r.cells[0]!.textContent ?? '');
const notes = (): HTMLElement[] => screen.queryAllByTestId('two-ways');

async function read(base: string, text: string): Promise<User> {
  const user = await openSimple();
  await pickBase(user, base);
  await act(async () => { await user.click([...document.querySelectorAll('textarea')].at(-1)!); await user.paste(text); });
  await user.click(screen.getByRole('button', { name: 'Read these mods' }));
  return user;
}

describe('a pasted line that fits two modifiers', () => {
  it('says so, and its button swaps one for the other and back', async () => {
    const user = await read('Ancestral Tiara', item('Helmets', 'Ancestral Tiara', TIARA));
    const hybrid = (stat: string): number => rows().filter((r) => r.includes('increased Energy Shield') && r.includes(`maximum ${stat}`)).length;
    expect(notes()).toHaveLength(1);
    expect(notes()[0]!.textContent).toMatch(/One line fits two modifiers: 36% increased Energy Shield\. We read it as .*maximum Mana”\. It could also be .*maximum Life”/);
    expect([hybrid('Mana'), hybrid('Life'), rows().length]).toEqual([1, 0, 6]);
    await user.click(within(notes()[0]!).getByRole('button', { name: /maximum Life/ }));
    expect([hybrid('Mana'), hybrid('Life'), rows().length]).toEqual([0, 1, 6]);
    await user.click(within(notes()[0]!).getByRole('button', { name: /maximum Mana/ }));
    expect([hybrid('Mana'), hybrid('Life'), rows().length]).toEqual([1, 0, 6]);
  });

  it('goes once the player takes the modifier off the list', async () => {
    const user = await read('Ancestral Tiara', item('Helmets', 'Ancestral Tiara', TIARA));
    await user.click(screen.getByRole('button', { name: /^Remove .*increased Energy Shield/ }));
    expect(notes()).toHaveLength(0);
  });

  it('asks which side a line is on that reads the same as a prefix and a suffix, only where both have room', async () => {
    const user = await read('Sapphire Ring', item('Rings', 'Sapphire Ring', ['+90 to maximum Life', '11% increased Rarity of Items found']));
    expect(notes()[0]!.textContent).toMatch(/We read it as a prefix\. It could also be a suffix/);
    await user.click(within(notes()[0]!).getByRole('button', { name: 'Use the suffix instead' }));
    expect(notes()[0]!.textContent).toMatch(/We read it as a suffix\. It could also be a prefix/);
    expect(rows()).toHaveLength(2);
    cleanup();
    await read('Sapphire Ring', item('Rings', 'Sapphire Ring', ['+90 to maximum Life', '+42% to Fire Resistance', '+42% to Cold Resistance', '+42% to Lightning Resistance', '11% increased Rarity of Items found']));
    expect(notes()).toHaveLength(0);
  });

  it('says nothing where one reading is far likelier', async () => {
    await read('Ancestral Tiara', item('Helmets', 'Ancestral Tiara', ['90% increased Energy Shield', '+114 to maximum Life', '+34% to Fire Resistance']));
    expect(notes()).toHaveLength(0);
  });
});
