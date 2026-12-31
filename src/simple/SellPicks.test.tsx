import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listMods } from '../lib/engine.ts';
import type { Finish, Finishes } from '../lib/finishes.ts';
import SellPicks, { type SellPicksProps } from './SellPicks.tsx';
import { LikelyResult } from './LikelyResult.tsx';
import { ProfitList } from './ProfitList.tsx';
import { RECIPES, recipeView } from './recipes.ts';
import { pickEntry, NO_FILTERS } from './libraryBrowse.ts';
import { sellKey } from './libraryProfit.ts';

// WHAT A CRAFT IS SOLD AS (the maintainer's call, 2026-12-27): the player picks a tier for each mod, the card says how many
// crafts are at least that good, and only a result at least half of them reach can call the craft worth it.

const data = loadShippedPatch('data/patches/0.5.0');
const { prefixes, suffixes } = listMods(data, 'Wands');
const mods = new Map([...prefixes, ...suffixes].map((m) => [m.id, m]));
const id = 'Wands/WandMoreSpellDamage';
const at = (tier: number): Finish => [{ modId: id, tier }];
// 60% at tier 3, 35% at tier 2, 5% at tier 1.
const finishes: Finishes = { runs: 4000, better: 0.4, typical: at(3), landed: [{ finish: at(3), n: 2400 }, { finish: at(2), n: 1400 }, { finish: at(1), n: 200 }],
  odds: [{ modId: id, share: 1, tiers: [{ tier: 3, share: 0.6 }, { tier: 2, share: 0.35 }, { tier: 1, share: 0.05 }] }] };
const mostly2: Finishes = { ...finishes, better: 0.8, typical: at(2), landed: [{ finish: at(3), n: 800 }, { finish: at(2), n: 2800 }, { finish: at(1), n: 400 }],
  odds: [{ modId: id, share: 1, tiers: [{ tier: 3, share: 0.2 }, { tier: 2, share: 0.7 }, { tier: 1, share: 0.1 }] }] };
const targets = [{ modId: id, tierDisplay: 3 }];
const base: SellPicksProps = {
  data, baseId: 'Wands', targets, league: 'Fate of the Vaal', rates: { divine: 1000 }, money: (ex) => `${Math.round(ex)} ex`,
  cost: 150, bound: 'exact', owned: false, finishes, mods,
};
let posts: { url: string; body: { spec: { mods: unknown }; price?: number; tiers?: unknown; share?: string } }[] = [];
/** The shared list: `summary` for the craft as asked, nothing for any other item; a typed price is taken as given. */
const serve = (summary: unknown): void => {
  posts = [];
  vi.stubGlobal('fetch', vi.fn((url: string, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? '{}') as (typeof posts)[number]['body'];
    posts.push({ url, body });
    const mine = JSON.stringify(body.spec.mods) === JSON.stringify([[id, 3, 0, 0]]);
    return Promise.resolve({ ok: true, json: () => Promise.resolve(url === '/api/profit/price'
      ? { summary: { price: body.price, ...(body.tiers ? { tiers: body.tiers } : {}), at: Date.now(), players: 1 }, listed: body.share !== undefined }
      : { summary: mine ? summary : null }) });
  }));
};
afterEach(() => { vi.unstubAllGlobals(); });
const text = (): string => (document.body.textContent ?? '').replace(/\s/g, ' ');
const box = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: /Cheapest one on trade/ });
const picker = (): HTMLSelectElement => screen.getByRole<HTMLSelectElement>('combobox');
const saved = () => posts.find((p) => p.url === '/api/profit/price')?.body;

describe('the Sell it? card on a picked result', () => {
  it('starts at the tier the mod lands on most, and offers the craft to Discord at it', async () => {
    serve(null);
    const user = userEvent.setup();
    render(<SellPicks {...base} finishes={mostly2} onShare={() => Promise.resolve('A'.repeat(22))} describe={(_, tiers) => ({ what: `tier ${tiers?.get(id)}`, link: 'https://x' })} />);
    expect(picker().value).toBe('2');
    expect(text()).toContain('About 8 in 10 crafts come out at least this good. The rest may sell for less.');
    expect(text()).toContain('Would this sell for a profit?');
    await user.type(box(), '210');
    expect(text()).toContain('Worth crafting to sell');
    expect(text()).toContain('about 60 ex');
    await user.click(screen.getByRole('button', { name: 'Save price' }));
    await waitFor(() => expect(saved()).toMatchObject({ price: 210, tiers: [[id, 2]], share: 'A'.repeat(22), spec: { mods: [[id, 3, 0, 0]] } }));
    // The message names the result that was priced, and how often a craft is that good.
    await user.click(await screen.findByRole('link', { name: 'Share it in #profit-crafts' }));
    await waitFor(async () => expect(await navigator.clipboard.readText()).toBe(['tier 2', 'Costs about 150 ex to craft', 'Sells for about 210 ex (cheapest on trade)', 'Profit: about 60 ex', 'About 8 in 10 crafts come out at least this good', 'Plan: https://x'].join('\n')));
    expect(box().value).toBe('210');
  });

  it('never calls the craft worth it on a result few crafts reach, nor lists it, nor saves it as the craft\'s price', async () => {
    serve(null);
    const user = userEvent.setup();
    const onShare = vi.fn(() => Promise.resolve('A'.repeat(22)));
    render(<SellPicks {...base} onShare={onShare} />);
    await user.selectOptions(picker(), '1');
    expect(text()).toContain('Only about 1 in 20 crafts comes out this good.');
    await user.type(box(), '900');
    expect(text()).toContain('Only if you get lucky');
    expect(text()).not.toContain('Worth crafting to sell');
    await user.click(screen.getByRole('button', { name: 'Save price' }));
    expect(await screen.findByText(/Fewer than half of the crafts/)).toBeInTheDocument();
    expect(onShare).not.toHaveBeenCalled();
    expect(saved()).toEqual({ spec: expect.objectContaining({ mods: [[id, 1, 0, 0]] }) as unknown, price: 900 });
  });

  it('opens on the result last priced, and empties the price for another one', async () => {
    serve({ price: 300, tiers: [[id, 2]], at: Date.now(), players: 1 });
    const user = userEvent.setup();
    render(<SellPicks {...base} finishes={mostly2} />);
    await waitFor(() => expect(box().value).toBe('300'));
    expect(picker().value).toBe('2');
    await user.selectOptions(picker(), '3');
    expect(box().value).toBe('');
    await user.selectOptions(picker(), '2');
    expect(box().value).toBe('300');
  });

  it('reads a price saved without tiers as the lowest ones asked for, never as a better result\'s', async () => {
    serve({ price: 100, at: Date.now(), players: 1 });
    render(<SellPicks {...base} finishes={mostly2} />);
    await waitFor(() => expect(box().value).toBe('100'));
    expect(picker().value).toBe('3');
    expect(text()).toContain('Nearly every craft comes out at least this good.');
  });

  it('keeps an average of three typed before, and says what it is', async () => {
    serve({ price: 600, three: [300, 600, 900], at: Date.now(), players: 1 });
    render(<SellPicks {...base} />);
    await waitFor(() => expect(box().value).toBe('600'));
    expect(text()).toContain('The average of three prices typed just now');
  });

  it('calls a loss only when the cost is known', async () => {
    serve(null);
    const user = userEvent.setup();
    const { unmount } = render(<SellPicks {...base} />);
    await user.type(box(), '100');
    expect(text()).toContain('Not worth crafting to sell');
    expect(text()).toContain('This result sells for less than you spent.');
    unmount();
    render(<SellPicks {...base} bound="upper" />);
    await user.type(box(), '100');
    expect(text()).toContain("Can't tell yet if it pays");
    expect(text()).not.toContain('You lose');
  });

  it('searches trade at the picked tiers', async () => {
    serve(null);
    const user = userEvent.setup();
    const P = 'Quarterstaves/LocalPhysicalDamagePercent';
    const staffs = new Map(listMods(data, 'Quarterstaves').prefixes.map((m) => [m.id, m]));
    const of = (tier: number, n: number) => ({ finish: [{ modId: P, tier }], n });
    render(<SellPicks {...base} baseId="Quarterstaves" targets={[{ modId: P, tierDisplay: 3 }]} mods={staffs}
      finishes={{ ...finishes, landed: [of(3, 2400), of(2, 1400), of(1, 200)], odds: [{ ...finishes.odds[0]!, modId: P }] }} />);
    const href = async () => decodeURIComponent((await screen.findByRole('link', { name: /Search trade for these mods/ })).getAttribute('href')!);
    expect(await href()).toContain('"min":135');
    await user.selectOptions(picker(), '1');
    expect(await href()).toContain('"min":170');
  });
});

describe("the You'll probably get something better card", () => {
  const odds: Finishes['odds'] = [{ modId: id, share: 1, tiers: [{ tier: 3, share: 0.6 }, { tier: 2, share: 0.38 }, { tier: 1, share: 0.02 }] }];
  const asked = { base: 'Wand', rarity: 'rare', lines: [] } as never;
  const card = (better: number, estimate = false) => render(<LikelyResult finishes={{ ...finishes, better, odds }} asked={asked} targets={targets} mods={mods} estimate={estimate} />);

  it('says how many in ten come out better', () => {
    card(0.8);
    expect(text()).toContain("You'll probably get something better");
    expect(text()).toContain('About 8 in 10 crafts land higher');
    expect(text()).toContain("2 don't");
    expect(text()).toContain('from 4,000 simulated crafts');
    expect(text()).not.toContain('These odds are an estimate');
  });

  // A tier under 14% was a slice with no words on it (a player's report, 2026-12-27).
  it('writes every tier\'s chance and range, however small', () => {
    card(0.8);
    const cells = [...document.querySelectorAll('.s-lk-tiers tbody td')].map((c) => c.textContent);
    expect(cells).toHaveLength(3);
    expect(cells[2]).toMatch(/^2%\d/);
    expect([...document.querySelectorAll('.s-lk-tiers thead th')].map((h) => h.textContent)).toEqual(['Tier 3', 'Tier 2', 'Tier 1']);
  });

  it('promises less when less than half do, and says when the odds are an estimate', () => {
    card(0.3, true);
    expect(text()).toContain('You might get something better');
    expect(text()).toContain('These odds are an estimate');
  });
});

describe('a Profit crafts row', () => {
  const STAFF = 'Quarterstaves/LocalPhysicalDamagePercent';
  const r = RECIPES.find((x) => x.id === 'speed-boots')!;
  const e = pickEntry(data, recipeView(data, { ...r, grades: { t14: { cost: 4000, bound: 'exact', divine: 100, pricesOf: '2026-12-20' } } }));
  const row = (more: object, spec: object = { base: 'Boots', league: 'X', mods: [['Boots/Life', 1, 0, 0]] }) => render(<ProfitList entries={[e]} data={data} filters={NO_FILTERS} specs={new Map([[sellKey(e, 't14'), spec]]) as never} sells={new Map([[sellKey(e, 't14'), { price: 6400, ...more, at: Date.now(), players: 1 } as never]])}
    now={Date.now()} divine={100} onOpen={() => undefined} onPriced={() => undefined} />);

  it('shows the average per craft with the spread behind it', () => {
    row({ three: [3800, 5800, 9600] });
    expect(text()).toContain('Sells for, per craft');
    expect(text()).toContain('~64 div');
    expect(text()).toContain('38 to 96 div, depending on luck');
  });

  it('takes one new price, in place of the average of three', async () => {
    serve(null);
    const user = userEvent.setup();
    row({ three: [3800, 5800, 9600] });
    await user.click(screen.getByText(/Price changed\?/));
    await user.type(screen.getByRole('textbox'), '70');
    await user.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(posts.at(-1)!.body).toMatchObject({ price: 7000 }));
    expect(posts.at(-1)!.body.tiers).toBeUndefined();
  });

  it('keeps the tiers a price was read at: searched, said, and saved with a newer one', async () => {
    serve(null);
    const user = userEvent.setup();
    row({ tiers: [[STAFF, 1]] }, { base: 'Quarterstaves', league: 'X', mods: [[STAFF, 4, 0, 0]] });
    expect(text()).toContain('for a result at least half of the crafts reach');
    expect(decodeURIComponent((await screen.findByRole('link', { name: /Check on trade/ })).getAttribute('href')!)).toContain('"min":170');
    await user.click(screen.getByText(/Price changed\?/));
    await user.type(screen.getByRole('textbox'), '70');
    await user.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(posts.at(-1)!.body.tiers).toEqual([[STAFF, 1]]));
  });
});
