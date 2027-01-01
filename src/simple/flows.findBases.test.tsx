// "Start from a bought base?" (FindBases.tsx) on real solves, drawn in jsdom: priced bases are compared with the plan
// from a white one, the winner goes on the page and comes off again, and its step cards can be followed.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { shippedEngine, openSimple, want, findIt, answered, settled, results, pageErrors, openPage, type User } from '../test/simplePage.tsx';
import { encodeCraft } from './share.ts';

const frozen = loadFrozenPrices();
const engine = { ...shippedEngine(), prices: frozen };
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { engine.prices = frozen; cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const T = 300_000;
const card = (): HTMLElement => screen.getByRole('region', { name: 'Start from a bought base?' });
const headline = (): string => screen.getByText('This craft costs').closest('section')!.querySelector('.s-headline-cost')!.textContent ?? '';
const startCard = (): string => document.querySelector('.s-stop')?.textContent ?? '';

async function opened(): Promise<User> {
  const user = await openSimple({ oneStep: true, routes: [[/\/api\/share$/, () => new Response(JSON.stringify({ id: 'AbCdEfGhIjKlMnOpQrStUv' }))]] });
  await want(user, 'movement speed');
  await want(user, 'fire resistance');
  await findIt(user);
  await answered();
  await settled();
  await user.click(within(card()).getByRole('button', { name: 'Find bases to fracture' }));
  return user;
}
async function compare(user: User, n: number): Promise<void> {
  await user.click(within(card()).getByRole('button', { name: `Compare ${n} base${n > 1 ? 's' : ''}` }));
  await within(card()).findByText('Everything we compared', {}, { timeout: 200_000 });
}

describe('starting from a bought base', () => {
  it('compares a cheap base each way, puts the winner on the page, and goes back', async () => {
    const errors = pageErrors();
    const user = await opened();
    const c = within(card());
    expect(c.getByRole('button', { name: 'Add a price to compare' })).toBeDisabled();
    // A row a mod, each with what rolling it costs and its own exact search.
    await waitFor(() => expect(c.getAllByText(/Rolling it yourself: about/)).toHaveLength(2), { timeout: 60_000 });
    const links = await c.findAllByRole('link', { name: /Search trade/ });
    expect(links).toHaveLength(2);
    expect(decodeURIComponent(links[0]!.getAttribute('href')!)).toMatch(/"rarity":\{"option":"magic"\}/);

    const box = c.getByLabelText(/^Price with .*Movement Speed/);
    await user.type(box, 'abc');
    expect(c.getByRole('button', { name: 'Add a price to compare' })).toBeDisabled();
    await user.clear(box);
    await user.type(box, '0');
    const white = headline();
    await compare(user, 1);
    expect(headline()).toBe(white);
    // Both ways of using it, and the plan from white, are listed.
    const list = c.getAllByRole('listitem').map((l) => l.textContent ?? '');
    expect(list.some((l) => l.includes('make it Rare with 4 mods, fracture it first'))).toBe(true);
    expect(list.some((l) => l.includes('From a white base'))).toBe(true);
    expect(c.getByText(/Not compared, because they had no price: .*Fire Resistance/)).toBeInTheDocument();

    await user.click(c.getByRole('button', { name: 'Use this plan' }));
    await waitFor(() => expect(screen.getByText(/^(The base|Bases) you buy/)).toBeInTheDocument());
    expect(headline()).not.toBe(white);
    expect(startCard()).toMatch(/Movement Speed/);
    expect(within(results()).queryByText('New white base')).toBeNull();
    // The link holds the plan from a white base, so the button never says it opens this one (2026-12-30).
    await user.click(within(results()).getByRole('button', { name: /^Share this craft$/ }));
    await within(results()).findByRole('button', { name: 'Link copied: it opens the plan from a white base' }, { timeout: 20_000 });
    await user.click(within(card()).getByRole('button', { name: 'Go back to the plan from a white base' }));
    await waitFor(() => expect(headline()).toBe(white));
    expect(startCard()).not.toMatch(/Movement Speed/);
    expect(errors).toEqual([]);
  }, T);

  it('keeps the plan when every base costs more than it saves', async () => {
    const user = await opened();
    const c = within(card());
    await user.type(c.getByLabelText(/^Price with .*Movement Speed/), '5000');
    await user.type(c.getByLabelText(/^Price with .*Fire Resistance/), '5000');
    await compare(user, 2);
    expect(c.getByText('Keep your plan. None of these bases beats it.')).toBeInTheDocument();
    expect(c.queryByRole('button', { name: 'Use this plan' })).toBeNull();
    expect(c.getAllByText(/^more than /)).toHaveLength(4);
  }, T);

  // It was hidden there: an item bought for such a craft could only go on with the plan from a white base, which never fractured it first (2027-01-01).
  it('is there for a craft by the mods the player does not want, and its plan takes any other mods before the Fracturing Orb', async () => {
    const errors = pageErrors();
    const no = [...engine.data.mods.values()].filter((m) => m.type === 'suffix' && m.id.startsWith('Boots_dex/') && !/Resistance/.test(m.id)).map((m) => m.id);
    const c0 = encodeCraft({ startMode: 'white', baseId: 'Boots_dex', level: 82, startText: '', runes: [], baseDiv: '0.1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false,
      targets: [{ modId: 'Boots_dex/MovementVelocity', tierDisplay: 3 }], avoid: { tier: 0, no, also: [], own: {} } });
    const user = await openPage(`/simple.html?c=${c0}`, { oneStep: true });
    await answered();
    await settled();
    const white = headline();
    await user.click(within(card()).getByRole('button', { name: 'Find bases to fracture' }));
    const c = within(card());
    await user.type(c.getByLabelText(/^Price with .*Movement Speed/), '0');
    await compare(user, 1);
    const ways = c.getAllByRole('listitem').map((l) => l.textContent ?? '');
    const first = ways.find((l) => l.includes('make it Rare with 4 mods, fracture it first'));
    expect(first).toMatch(/[\d.,]+ (ex|div)/);
    await user.click(c.getByRole('button', { name: 'Use this plan' }));
    await waitFor(() => expect(headline()).not.toBe(white));
    expect(startCard()).toMatch(/Movement Speed/);
    expect(results().textContent).toMatch(/Any okay suffix/);
    await user.click(within(card()).getByRole('button', { name: 'Go back to the plan from a white base' }));
    await waitFor(() => expect(headline()).toBe(white));
    expect(errors).toEqual([]);
  }, T);
});
