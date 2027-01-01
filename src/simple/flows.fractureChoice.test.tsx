// "Which mod should be fractured?" (FractureChoice.tsx) on real solves, drawn in jsdom: each wanted mod fractured by the player or
// bought fractured is worked out whole, against the plan on screen, from a white base and beside a pasted item.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { shippedEngine, openPage, openSimple, want, findIt, answered, settled, results, pageErrors, type User } from '../test/simplePage.tsx';
import { perStart } from './FractureChoice.tsx';
import type { BaseResult } from './compareBases.ts';
import { encodeCraft } from './share.ts';

const frozen = loadFrozenPrices();
const engine = { ...shippedEngine(), prices: frozen };
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { engine.prices = frozen; cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const T = 300_000;
const TITLE = 'Which mod should be fractured?';
const card = (): HTMLElement => screen.getByRole('region', { name: TITLE });
const headline = (): string => screen.getByText('This craft costs').closest('section')!.querySelector('.s-headline-cost')!.textContent ?? '';
const startCard = (): string => document.querySelector('.s-stop')?.textContent ?? '';
const lines = (): string[] => within(card()).getAllByRole('listitem').map((l) => l.textContent ?? '');

async function opened(): Promise<User> {
  const user = await openSimple({ oneStep: true });
  await want(user, 'movement speed');
  await want(user, 'fire resistance');
  expect(screen.queryByRole('region', { name: TITLE })).toBeNull();
  await findIt(user);
  await answered();
  await settled();
  return user;
}
async function compare(user: User, n: number): Promise<void> {
  await user.click(within(card()).getByRole('button', { name: `Compare ${n} way${n > 1 ? 's' : ''}` }));
  await within(card()).findByText('What each way costs', {}, { timeout: 200_000 });
}

it('says each start once, by the cheaper of its two ways', () => {
  const r = (modId: string, kind: 'self' | 'fractured', state: BaseResult<null>['state'], cost?: number): BaseResult<null> =>
    ({ base: { modId, tierDisplay: 1, kind, price: 0 }, shape: 'whole', way: 'first', first: 0, state, ...(cost === undefined ? {} : { cost }) });
  // `over`: dropped for the other way of the same start, never shown as its cost.
  expect(perStart([r('a', 'self', 'over', 3), r('a', 'self', 'done', 5), r('a', 'fractured', 'done', 4), r('b', 'self', 'waiting'), r('b', 'self', 'waiting')]).map((x) => [x.base.modId, x.base.kind, x.cost]))
    .toEqual([['a', 'self', 5], ['a', 'fractured', 4], ['b', 'self', undefined]]);
});

describe('which mod should be fractured', () => {
  it('compares each mod both ways, puts any of them on the page, and goes back', async () => {
    const errors = pageErrors();
    const user = await opened();
    const c = within(card());
    // Beside Start crafting too, so it is found; and each box has its own search for the mod fractured.
    expect(screen.getByRole('button', { name: 'Compare fractured mods' })).toBeInTheDocument();
    const links = await c.findAllByRole('link', { name: /Search trade/ });
    expect(links.map((l) => /"id":"fractured\./.test(decodeURIComponent(l.getAttribute('href')!)))).toEqual([true, true]);
    expect(c.getAllByRole('checkbox')).toHaveLength(2);
    await user.type(c.getByLabelText(/^Price with .*Movement Speed/), '0,5');
    const white = headline();
    await compare(user, 3);
    expect(headline()).toBe(white);
    // Every way with its whole cost, dearer ones too, and the plan on screen.
    expect(lines()).toHaveLength(4);
    expect(lines().filter((l) => /Fracture it yourself/.test(l))).toHaveLength(2);
    expect(lines().some((l) => /Movement Speed.*Buy it fractured at 0,5 div/.test(l))).toBe(true);
    expect(lines().some((l) => /Nothing fractured first.*your plan now/.test(l))).toBe(true);
    for (const l of lines()) { expect(l).toMatch(/\d (ex|div)/); expect(l).not.toMatch(/more than|not worked out|couldn't/); }

    await user.click(c.getByRole('button', { name: /^Use: .*Movement Speed, Fracture it yourself/ }));
    await waitFor(() => expect(headline()).not.toBe(white));
    // The row says what the page then says.
    const row = lines().find((l) => /Movement Speed.*Fracture it yourself/.test(l))!;
    expect(row).toContain(/[\d.,]+ (ex|div)/.exec(headline())![0]);
    expect(row).toContain('In use');
    // A white base still: nothing on it, and nothing bought.
    expect(startCard()).not.toMatch(/Movement Speed/);
    expect(within(results()).queryByText(/The base you buy/)).toBeNull();
    expect(screen.getAllByText(/Part 0 · Lock in .*Movement Speed/).length).toBeGreaterThan(0);
    await user.click(within(results()).getAllByRole('button', { name: 'Go back to the plan you had' })[0]!);
    await waitFor(() => expect(headline()).toBe(white));
    expect(errors).toEqual([]);
  }, T);

  // It was hidden: a player who crossed mods out saw the whole fracture section go (2027-01-01).
  it('is there for a craft by the mods the player does not want, and stays while its plans are used', async () => {
    const errors = pageErrors();
    const no = engine.data.bases.get('Boots_dex')!;
    const suffixes = [...engine.data.mods.values()].filter((m) => m.type === 'suffix' && m.id.startsWith(`${no.id}/`));
    const c0 = encodeCraft({ startMode: 'white', baseId: 'Boots_dex', level: 82, startText: '', runes: [], baseDiv: '0.1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false,
      targets: [{ modId: 'Boots_dex/MovementVelocity', tierDisplay: 3 }], avoid: { tier: 0, no: suffixes.filter((m) => !/Resistance/.test(m.id)).map((m) => m.id), also: [], own: {} } });
    const user = await openPage(`/simple.html?c=${c0}`, { oneStep: true });
    await answered();
    await settled();
    expect(results().textContent).toMatch(/Any okay suffix/);
    const c = within(card());
    const white = headline();
    await user.type(c.getByLabelText(/^Price with .*Movement Speed/), '0,5');
    await compare(user, 2);
    for (const way of [/Fracture it yourself/, /Buy it fractured at/]) {
      const row = (): HTMLElement => c.getAllByRole('listitem').find((l) => way.test(l.textContent ?? ''))!;
      await user.click(within(row()).getByRole('button', { name: /^Use/ }));
      await waitFor(() => expect(row()).toHaveTextContent('In use'));
      expect(row().textContent).toContain(/[\d.,]+ (ex|div)/.exec(headline())![0]);
      expect(screen.getByRole('button', { name: 'Compare fractured mods' })).toBeInTheDocument();
      expect(results().textContent).toMatch(/Any okay suffix/);
    }
    await user.click(within(results()).getAllByRole('button', { name: /^Go back to the plan/ })[0]!);
    await waitFor(() => expect(headline()).toBe(white));
    expect(errors).toEqual([]);
  }, T);

  it('works from a pasted item, which the other plans set aside', async () => {
    const errors = pageErrors();
    const text = ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Ruby Ring', '--------', 'Item Level: 82', '--------', '+25% to Fire Resistance (implicit)', '--------',
      '{ Fractured Prefix Modifier "Rotund" (Tier: 3) — Life }', '+105(100-119) to maximum Life', '--------', 'Fractured Item'].join('\n');
    const c0 = encodeCraft({ startMode: 'paste', baseId: 'Rings', level: 82, startText: text, runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false,
      targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 3 }, { modId: 'Rings/ColdResistance', tierDisplay: 4 }] });
    const user = await openPage(`/simple.html?c=${c0}`, { oneStep: true });
    await answered();
    await settled();
    const c = within(card());
    expect(c.getByText('On your item now')).toBeInTheDocument();
    expect(c.getAllByRole('checkbox')).toHaveLength(1);
    const mine = headline();
    await compare(user, 1);
    expect(lines().some((l) => /Life.*Your item, your plan now/.test(l))).toBe(true);
    await user.click(c.getByRole('button', { name: /^Use: .*Cold Resistance, Fracture it yourself/ }));
    await waitFor(() => expect(screen.getAllByText(/Part 0 · Lock in .*Cold Resistance/).length).toBeGreaterThan(0));
    expect(lines().find((l) => /Cold Resistance/.test(l))).toContain(/[\d.,]+ (ex|div)/.exec(headline())![0]);
    // From a new white base: the pasted ring is not what it starts on.
    expect(startCard()).not.toMatch(/105 to maximum Life/);
    await user.click(within(results()).getAllByRole('button', { name: 'Go back to the plan you had' })[0]!);
    await waitFor(() => expect(headline()).toBe(mine));
    expect(errors).toEqual([]);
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
    const c = within(card());
    // Alone, with nothing to tick: it is made fractured, and nothing else can be fractured beside it.
    expect(c.queryByRole('checkbox')).toBeNull();
    expect(c.getByText('It always comes fractured.')).toBeInTheDocument();
    expect(c.getAllByLabelText(/^Price with /)).toHaveLength(1);
    const box = c.getByLabelText(/^Price with .*Engulf In Darkness/);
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
    await user.click(screen.getByRole('button', { name: 'Find bases to fracture' }));
    const plain = within(screen.getByRole('region', { name: 'Start from a bought base?' }));
    expect(plain.getAllByLabelText(/^Price with /)).toHaveLength(2);
    expect(plain.queryByLabelText(/^Price with .*Engulf In Darkness/)).toBeNull();
    expect(plain.getByText(/only comes fractured: price it under “Which mod should be fractured\?”/)).toBeInTheDocument();
    await compare(user, 1);
    // Worked out two ways, said once.
    expect(c.getAllByRole('listitem').filter((l) => /Buy it fractured at 1 div/.test(l.textContent ?? ''))).toHaveLength(1);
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
    for (const box of c.getAllByRole('checkbox')) await user.click(box);
    expect(c.getByRole('button', { name: 'Choose one to compare' })).toBeDisabled();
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
    // The three that clear the first base are paid with it.
    expect(screen.getByTestId('cost-rows')).toHaveTextContent(/The base you buy, its other mods taken off/);
    expect(parseInt(orbs.textContent, 10)).toBeGreaterThanOrEqual(8);
    expect(errors).toEqual([]);
  }, T);
});
