// Picking the mods of the item a craft starts from (StartPicker.tsx, the maintainer's design of 2027-01-02), and what that item
// costs to buy. Drawn in jsdom, on real solves.
import { it, expect, vi, afterEach } from 'vitest';
import { screen, cleanup, waitFor, within } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { shippedEngine, openSimple, want, findIt, findButton, answered, settled, pickBase, holdItem, results, HELD_RING, pageErrors, type User } from '../test/simplePage.tsx';

const engine = { ...shippedEngine(), prices: loadFrozenPrices() };
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const part1 = () => within(document.querySelector<HTMLElement>('#plan-start')!);
const rows = (): string[] => [...document.querySelectorAll('.sp-list .sp-top > span')].map((x) => x.textContent);
const wanted = (): string[] => [...document.querySelectorAll('.s-targets td:first-child')].map((x) => x.textContent);
const openTab = (user: User) => user.click(screen.getByRole('tab', { name: 'An item with mods' }));
/** Adds a mod to the starting item. */
async function has(user: User, typed: string, row: RegExp, tier?: number): Promise<void> {
  const box = part1().getByPlaceholderText('Search for a mod to add');
  await user.clear(box);
  await user.type(box, typed);
  await user.click((await part1().findAllByRole('button', { name: row }))[0]!);
  if (tier !== undefined) await user.selectOptions([...document.querySelectorAll<HTMLSelectElement>('.sp-list select')].at(-1)!, String(tier));
}

it('a sword picked by its mods: tiers, Fractured, Magic and Rare, and kept over a reload', async () => {
  const errors = pageErrors();
  const user = await openSimple();
  await openTab(user);
  await pickBase(user, 'Greatsword', /^Greatsword/);
  await want(user, 'attack speed');
  expect(findButton()).toBeDisabled();
  expect(findButton()).toHaveAccessibleDescription('Add the mods on your item in part 1, or paste it.');
  // The Sockets choice is there too.
  expect(part1().getByRole('radiogroup', { name: 'Sockets on the base' })).toBeInTheDocument();

  await has(user, 'physical damage', /^\+ X% increased Physical Damage \(prefix\)/, 1);
  expect(rows()).toEqual(['X% increased Physical Damage prefix']);
  expect(findButton()).toBeEnabled();
  expect(part1().getByRole('radio', { name: 'Magic' })).toBeChecked();
  // Its tier's range, never the number the item's text is written with.
  expect(document.querySelector('#plan-start .ic')!.textContent).toMatch(/\(\d+–179\)% increased Physical Damage/);
  expect(document.querySelector('#plan-start .ic')!.textContent).toContain('empty');
  expect(part1().getByText('Not in the item you want, so the plan may replace it.')).toBeInTheDocument();

  await user.click(part1().getByRole('checkbox', { name: 'Fractured: X% increased Physical Damage' }));
  expect(part1().getByRole('radio', { name: 'Rare' })).toBeChecked();
  expect(part1().getByRole('radio', { name: 'Magic' })).toBeDisabled();
  expect(part1().getByText('Only Rare items can be fractured.')).toBeInTheDocument();
  expect(part1().getByText('Your item')).toBeInTheDocument();
  expect(wanted()[0]).toMatch(/^X% increased Physical Damage.*Fractured on your item\./);
  expect(part1().queryByText(/Not in the item you want/)).toBeNull();
  // Another tier of it: what the page put in the list follows.
  const tier = part1().getByRole('combobox', { name: 'Tier of X% increased Physical Damage' });
  const asked = (): string => document.querySelector<HTMLSelectElement>('.s-targets select')!.value;
  expect(asked()).toBe('1');
  await user.selectOptions(tier, '4');
  expect(asked()).toBe('4');
  await user.selectOptions(tier, '1');
  expect(asked()).toBe('1');

  await has(user, 'strength', /^\+ \+X to Strength \(suffix\)/, 5);
  expect(rows()).toHaveLength(2);
  // A half-typed item level loses nothing.
  const level = part1().getByRole('textbox', { name: 'Item level' });
  await user.clear(level);
  await user.type(level, '79');
  expect(rows()).toHaveLength(2);
  expect(part1().getByText('This tier needs item level 82 or higher. This item is level 79.')).toBeInTheDocument();
  await user.clear(level);
  await user.type(level, '83');
  expect(part1().queryByText(/^This tier needs item level/)).toBeNull();

  await waitFor(() => expect(localStorage.length).toBeGreaterThan(0));
  cleanup();
  const again = await openSimple({ keepStorage: true });
  expect(rows()).toEqual(['X% increased Physical Damage prefix', '+X to Strength suffix']);
  expect(part1().getByPlaceholderText(/^Paste it from the game/)).toHaveValue('');
  expect(part1().getByRole('combobox', { name: /Base, by its in-game name/ })).toHaveValue('Greatsword');
  expect(part1().getByRole('textbox', { name: 'Item level' })).toHaveValue('83');

  // Fractured on the other mod: the first is no longer the page's to ask for.
  await again.click(part1().getByRole('checkbox', { name: 'Fractured: +X to Strength' }));
  expect(part1().getByRole('checkbox', { name: 'Fractured: X% increased Physical Damage' })).not.toBeChecked();
  expect(wanted().some((w) => /^\+X to Strength.*Fractured on your item/.test(w))).toBe(true);

  // Another base keeps what it can have; a pasted item takes the picked one's place, and emptying the box gives it back empty.
  await pickBase(again, 'Attuned Wand', /^Attuned Wand/);
  expect(rows().length).toBeLessThan(2);
  expect(part1().getByText(/^This base doesn’t have them at that tier/)).toBeInTheDocument();
  await holdItem(again, HELD_RING);
  expect(rows()).toEqual([]);
  expect(part1().queryByPlaceholderText('Search for a mod to add')).toBeNull();
  await again.clear(part1().getByPlaceholderText(/^Paste it from the game/));
  expect(part1().getByPlaceholderText('Search for a mod to add')).toBeInTheDocument();
  expect(errors).toEqual([]);
}, 120_000);

it('a mod there is no room for is refused with its reason', async () => {
  const user = await openSimple();
  await openTab(user);
  await pickBase(user, 'Ruby Ring', /^Ruby Ring/);
  await has(user, 'maximum life', /maximum Life \(prefix\)/);
  await has(user, 'maximum mana', /maximum Mana \(prefix\)/);
  expect(part1().getByText('A Magic item can’t hold all of these.')).toBeInTheDocument();
  await has(user, 'evasion', /Evasion Rating \(prefix\)/);
  await has(user, 'accuracy', /Accuracy Rating \(prefix\)/);
  expect(part1().getByRole('alert')).toHaveTextContent(/^This item already has 3 prefixes, the most it can hold\. Remove one to add \+X to Accuracy Rating\.$/);
  expect(rows()).toHaveLength(3);
}, 60_000);

const cost = (): number => {
  const text = document.querySelector('.s-headline-cost')!.textContent;
  const m = /([\d,.]+)\s*(ex|div)/.exec(text)!;
  return Number(m[1]!.replace(/,/g, '')) * (m[2] === 'div' ? engine.prices.currency.divine! : 1);
};
const price = async (user: User, name: string, ex: string): Promise<void> => {
  const box = screen.getByRole('textbox', { name });
  await user.selectOptions(box.parentElement!.querySelector('select')!, 'exalt');
  await user.clear(box);
  if (ex) await user.type(box, ex);
};
const lines = (): string[] => [...document.querySelectorAll('[data-testid="cost-rows"] li')].map((x) => x.textContent);

it('its price is in what the craft costs, and a dear item is left for a new white base', async () => {
  const user = await openSimple();
  await openTab(user);
  await has(user, 'movement speed', /Movement Speed \(prefix\)/, 3);
  await want(user, 'movement speed');
  await want(user, 'fire resistance');
  await price(user, 'A new base costs', '20');
  await findIt(user);
  await answered();
  await settled();
  const owned = cost();
  expect(results().textContent).toContain('Starting from your own item.');

  await price(user, 'This item costs', '7');
  await findIt(user);
  await answered();
  await settled();
  expect(Math.abs(cost() - owned - 7)).toBeLessThan(1);
  expect(lines()[0]).toMatch(/^The item you start from7/);
  expect(results().textContent).not.toContain('Starting from your own item.');

  // Dearer than starting from a white base: nobody has to buy it.
  await price(user, 'This item costs', '90000');
  await findIt(user);
  await answered();
  await settled();
  expect(cost()).toBeLessThan(90000);
  expect(lines().some((l) => l.startsWith('The item you start from'))).toBe(false);
}, 280_000);
