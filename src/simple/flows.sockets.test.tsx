// "Sockets on the base" (SocketChoice.tsx), the maintainer's report of 2027-01-02: trade searches did not say how many
// sockets, so the price of a base was read off dearer or cheaper ones. Drawn in jsdom, on real solves.
import { it, expect, vi, afterEach } from 'vitest';
import { screen, cleanup, waitFor, within } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { shippedEngine, openSimple, want, findIt, answered, settled, pickBase, holdItem, openPage, savedFracturePlan, HELD_RING, pageErrors } from '../test/simplePage.tsx';
import { searchOfUrl } from '../lib/tradeLink.ts';

const engine = { ...shippedEngine(), prices: loadFrozenPrices() };
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

/** The sockets each trade search on the page asks for. */
const asked = (): (number | undefined)[] => [...document.querySelectorAll<HTMLAnchorElement>('a[href*="/trade2/search/"]')]
  .map((a) => (searchOfUrl(a.href)!.query as { query: { filters?: { equipment_filters?: { filters: { rune_sockets?: { min: number } } } } } }).query.filters?.equipment_filters?.filters.rune_sockets?.min);
const choice = (): HTMLElement | null => screen.queryByRole('radiogroup', { name: 'Sockets on the base' });
const cards = (): HTMLElement[] => screen.getAllByText('Sockets: 3');

it('a two-handed sword: the extra socket is asked for, drawn on both pictures, and the old price is flagged until it changes', async () => {
  const user = await openSimple();
  await pickBase(user, 'Greatsword', /^Greatsword/);
  const c = within(choice()!);
  expect(c.getByRole('radio', { name: 'Usual, up to 2' })).toBeChecked();
  expect(screen.getByText("Fewer is fine: an Artificer's Orb adds one.")).toBeInTheDocument();
  await waitFor(() => expect(asked()).toEqual([undefined]));
  const price = screen.getByRole('textbox', { name: 'A new base costs' });
  await user.clear(price);
  await user.type(price, '2');

  await user.click(c.getByRole('radio', { name: '3 sockets' }));
  expect(asked()).toEqual([3]);
  expect(screen.getByText(/The game calls these bases Exceptional\..*now asks for 3 sockets\./)).toBeInTheDocument();
  expect(screen.getByText(/item level \d+\+, 3 sockets, cheapest first/)).toBeInTheDocument();
  expect(document.querySelectorAll('.ic-sock-empty')).toHaveLength(3 * cards().length);
  const old = 'This price was for a base with up to 2 sockets. Check it again for 3.';
  expect(screen.getByText(old)).toBeInTheDocument();
  expect(price).toHaveValue('2');
  await user.clear(price);
  await user.type(price, '97');
  expect(screen.queryByText(old)).toBeNull();
  await user.click(c.getByRole('radio', { name: 'Usual, up to 2' }));
  expect(screen.getByText('This price was for a base with 3 sockets. Check it again for the usual one.')).toBeInTheDocument();
  expect(asked()).toEqual([undefined]);

  // Kept over a reload, and dropped with the base it was for.
  await user.click(c.getByRole('radio', { name: '3 sockets' }));
  await want(user, 'attack speed');
  expect(cards()).toHaveLength(2);
  await waitFor(() => expect(localStorage.length).toBeGreaterThan(0));
  cleanup();
  const again = await openSimple({ keepStorage: true });
  expect(within(choice()!).getByRole('radio', { name: '3 sockets' })).toBeChecked();
  await pickBase(again, 'Attuned Wand', /^Attuned Wand/);
  expect(within(choice()!).getByRole('radio', { name: 'Usual, 1' })).toBeChecked();
  expect(within(choice()!).getByRole('radio', { name: '2 sockets' })).not.toBeChecked();
}, 120_000);

it('is not offered where there is nothing to choose: jewellery, and an item already held', async () => {
  const user = await openSimple();
  await pickBase(user, 'Ruby Ring', /^Ruby Ring/);
  expect(choice()).toBeNull();
  await pickBase(user, 'Greatsword', /^Greatsword/);
  expect(choice()).not.toBeNull();
  await holdItem(user, HELD_RING);
  expect(choice()).toBeNull();
}, 60_000);

it('every trade search of the finished plan asks for the extra socket', async () => {
  const errors = pageErrors();
  const user = await openSimple({ oneStep: true });
  await want(user, 'movement speed');
  await want(user, 'fire resistance');
  await user.click(within(choice()!).getByRole('radio', { name: '2 sockets' }));
  await findIt(user);
  await answered();
  await settled();
  const bases = screen.getByRole('region', { name: 'Start from a bought base?' });
  await user.click(within(bases).getByRole('button', { name: 'Find bases to fracture' }));
  await within(bases).findAllByRole('link', { name: /Search trade/ });
  // The base, the two bases to buy, and the finished item or the half-made ones.
  await waitFor(() => expect(asked().length).toBeGreaterThan(3));
  expect(asked().filter((n) => n !== 2)).toEqual([]);
  expect(errors).toEqual([]);
}, 300_000);

it('every search of "Which base should you start with?" asks for it too', async () => {
  const user = await openSimple({ oneStep: true });
  await want(user, 'movement speed');
  await want(user, 'fire resistance');
  await user.click(within(choice()!).getByRole('radio', { name: '2 sockets' }));
  await user.click(within(screen.getByRole('radiogroup', { name: /Fracturing Orb and Forgemarks/ })).getByRole('radio', { name: 'Weigh them' }));
  await findIt(user);
  const start = await screen.findByRole('region', { name: 'Which base should you start with?' }, { timeout: 200_000 });
  await settled();
  // The white base, and three ways to have each of the two mods.
  await waitFor(() => expect(start.querySelectorAll('a[href*="/trade2/search/"]').length).toBeGreaterThanOrEqual(6));
  expect(asked().filter((n) => n !== 2)).toEqual([]);
}, 300_000);

it('and so do step 0\'s ways to buy its base, on a plan already on the page', async () => {
  const old = savedFracturePlan();
  const user = await openPage(old.url, { oneStep: true, routes: old.routes });
  await answered();
  await settled();
  await user.click(within(choice()!).getByRole('radio', { name: '2 sockets' }));
  const ways = screen.getByRole('region', { name: 'Three ways to get it' });
  await waitFor(() => expect(ways.querySelectorAll('a[href*="/trade2/search/"]')).toHaveLength(2));
  expect(asked().filter((n) => n !== 2)).toEqual([]);
}, 300_000);
