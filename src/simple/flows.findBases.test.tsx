// "Start from a bought base?" (FindBases.tsx) on real solves, drawn in jsdom: priced bases are compared with the plan
// from a white one, the winner goes on the page and comes off again, and its step cards can be followed.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { shippedEngine, openPage, openSimple, want, findIt, answered, settled, results, pageErrors, type User } from '../test/simplePage.tsx';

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
    expect(list.some((l) => l.includes('fracture it first'))).toBe(true);
    expect(list.some((l) => l.includes('From a white base'))).toBe(true);
    expect(c.getByText(/Not compared, because they had no price: .*Fire Resistance/)).toBeInTheDocument();

    await user.click(c.getByRole('button', { name: 'Use this plan' }));
    await waitFor(() => expect(screen.getByText(/Includes the first base you buy/)).toBeInTheDocument());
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
    await user.click(c.getByRole('tab', { name: 'Already fractured' }));
    await user.type(c.getByLabelText(/^Price with .*Movement Speed/), '5000');
    await compare(user, 2);
    expect(c.getByText('Keep your plan. None of these bases beats it.')).toBeInTheDocument();
    expect(c.queryByRole('button', { name: 'Use this plan' })).toBeNull();
    expect(c.getAllByText(/^more than /)).toHaveLength(3);
  }, T);

  // A player's dagger wanted Engulf In Darkness, and no base with it was offered (2026-12-30).
  it('offers a Bloodvial\'s mod as a base already fractured, and works the whole craft out from it', async () => {
    const errors = pageErrors();
    engine.prices = { ...engine.prices, currency: { ...engine.prices.currency, 'bloodmark:komaki': engine.prices.currency.divine! } };
    const c0 = encodeCraft({ startMode: 'white', baseId: 'Daggers', baseName: 'Ornate Knife', level: 80, startText: '', runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: false,
      targets: [{ modId: 'Daggers/LocalPhysicalDamagePercent', tierDisplay: 5 }, { modId: 'Daggers/LocalIncreasedAttackSpeed', tierDisplay: 4 }, { modId: 'Daggers/Blood_DaggerEngulfInDarknessChaosSkills1', tierDisplay: 1 }] });
    const user = await openPage(`/simple.html?c=${c0}`, { oneStep: true });
    await answered();
    await settled();
    await user.click(within(card()).getByRole('button', { name: 'Find bases to fracture' }));
    const c = within(card());
    // It opens on the tab that has it, alone: nothing else can be fractured beside it.
    expect(c.getByRole('tab', { name: 'Already fractured' })).toHaveAttribute('aria-selected', 'true');
    expect(c.getAllByLabelText(/^Price with /)).toHaveLength(1);
    const box = c.getByLabelText(/^Price with .*Engulf In Darkness/);
    await waitFor(() => expect(c.getByText(/Rolling it yourself: about/)).toBeInTheDocument(), { timeout: 60_000 });
    expect(decodeURIComponent((await c.findByRole('link', { name: /Search trade/ })).getAttribute('href')!)).toContain('fractured.stat_4097332380');
    // Every link to buy a base or an item asks for the item level typed in the form (80, not the form's own 82).
    const levels = (): number[] => [...document.querySelectorAll<HTMLAnchorElement>('a[href*="/trade2/search/"]')].flatMap((a) => {
      const q = JSON.parse(new URL(a.href).searchParams.get('q')!) as { query: { filters: { type_filters: { filters: { rarity?: { option: string }; ilvl?: { min: number } } } } } };
      // The finished item, to price it for sale: its own item level changes nothing about it.
      return q.query.filters.type_filters.filters.rarity?.option === 'nonunique' ? [] : [q.query.filters.type_filters.filters.ilvl?.min ?? 0];
    });
    expect(levels().length).toBeGreaterThanOrEqual(2);
    expect(new Set(levels())).toEqual(new Set([80]));
    await user.type(box, '1');
    await user.click(c.getByRole('tab', { name: 'Not fractured yet' }));
    expect(c.getAllByLabelText(/^Price with /)).toHaveLength(2);
    expect(c.queryByLabelText(/^Price with .*Engulf In Darkness/)).toBeNull();
    expect(c.getByText(/only comes fractured: price it under “Already fractured”/)).toBeInTheDocument();
    await compare(user, 1);
    // Worked out two ways, said once.
    expect(c.getAllByRole('listitem').filter((l) => /already fractured/.test(l.textContent ?? ''))).toHaveLength(1);
    await user.click(c.getByRole('button', { name: 'Use this plan' }));
    expect(await screen.findByTestId('clear-first')).toHaveTextContent('3 Orbs of Annulment');
    expect(startCard()).toMatch(/Engulf In Darkness/);
    expect(errors).toEqual([]);
  }, T);

  it('a base bought already fractured opens on a card that takes its other mods off, the orbs on the shopping list', async () => {
    const errors = pageErrors();
    // At cheap Annulment Orbs, so that the fractured base wins.
    const { currency } = engine.prices;
    engine.prices = { ...engine.prices, currency: { ...currency, annul: currency.annul! * 0.0001 } };
    const user = await opened();
    const c = within(card());
    await user.click(c.getByRole('tab', { name: 'Already fractured' }));
    await user.type(c.getByLabelText(/^Price with .*Movement Speed/), '0');
    await compare(user, 1);
    expect(screen.queryByTestId('clear-first')).toBeNull();
    await user.click(c.getByRole('button', { name: 'Use this plan' }));
    const first = await screen.findByTestId('clear-first');
    expect(first).toHaveTextContent('3 Orbs of Annulment');
    // The first card on the page, before the quality and the first part: Start crafting and every "buy another" go to it.
    expect(document.querySelector('.s-results ol.lv .fl-step')!.closest('[data-testid]')).toBe(first);
    expect(screen.getByRole('heading', { name: 'Then: raise it to 20% quality' })).toBeInTheDocument();
    const orbs = [...document.querySelectorAll('.s-shop li')].find((li) => /Orb of Annulment/.test(li.textContent))!;
    expect(orbs).toHaveTextContent(/\(3 to clear each base you buy\)/);
    // The steps themselves use about 11: the three that clear the base are on top.
    expect(parseInt(orbs.textContent, 10)).toBeGreaterThanOrEqual(13);
    expect(errors).toEqual([]);
  }, T);
});
