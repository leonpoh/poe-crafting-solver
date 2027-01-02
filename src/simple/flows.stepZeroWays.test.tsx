// Step 0's three ways (StepZeroWays.tsx) on the page, drawn in jsdom: a fracture-first plan offers rolling its item,
// buying one to fracture, and buying one already fractured; the cheapest goes in the plan, its cards start at the orb
// or at step 1, and it comes off again. The plan is a saved one (`savedFracturePlan`): no new plan fractures from a white base.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { shippedEngine, openPage, savedFracturePlan, answered, settled, results, pageErrors, type User } from '../test/simplePage.tsx';

const frozen = loadFrozenPrices();
// The prices the plan was saved at.
const engine = { ...shippedEngine(), prices: { ...frozen, currency: { ...frozen.currency, fracturing: 2, annul: 1 } } };
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const ways = (): HTMLElement => screen.getByRole('region', { name: 'Three ways to get it' });
const headline = (): string => document.querySelector('.s-headline-cost')?.textContent ?? '';
const orbCards = (): string => document.querySelector('.lv-lock')?.textContent ?? '';
const priced = async (user: User, way: string, price: string): Promise<void> => {
  const box = within(ways()).getByLabelText(new RegExp(`^Price with .*${way}`));
  await user.clear(box);
  await user.type(box, price);
};

describe('step 0, rolled or bought', () => {
  it('offers three ways, puts the cheapest in the plan, and goes back', async () => {
    const errors = pageErrors();
    const old = savedFracturePlan();
    const user = await openPage(old.url, { oneStep: true, routes: old.routes });
    await answered();
    await settled();
    const white = headline();
    // Its map gives the part's cost as the part does: it left the first white base out (275 ex under a heading of 308, 2026-12-29).
    await user.click(within(results()).getAllByRole('button', { name: 'Map of this part' })[0]!);
    const map = await screen.findByRole('dialog', { name: 'Map of this part' });
    const costs = map.querySelector('.pm-cost dd')!.textContent;
    // An estimate on both, as the part's own heading says (it read "worked out exactly" beside "≈308 ex").
    expect(costs).toMatch(/^≈/);
    expect(map).toHaveTextContent('An estimate: a Fracturing Orb is taken to lock each of the item’s mods equally often.');
    await user.click(screen.getByRole('button', { name: 'Close the map' }));
    const said = [...results().querySelectorAll('.s-best > .s-big b, .s-big b')].map((b) => b.textContent.replace('≈', '').trim());
    expect(said[0]).toBe(costs.replace('≈', '').trim());
    // A roll that leaves other mods needs fewer Exalted Orbs than the three a lone mod takes: "How to lock it in" says the
    // average (2026-12-29).
    const recipe = document.querySelector('.s-zero-steps')!;
    const orbs = Number(/about ([\d.]+) Exalted Orbs on average/.exec(recipe.textContent)?.[1]);
    expect(orbs).toBeGreaterThan(0);
    expect(orbs).toBeLessThan(3);
    // The quality goes on the finished item, after every part (2027-01-02), and what this older plan's start overs paid for it comes off.
    const qualityLast = (): void => {
      const quality = within(results()).getByTestId('quality-fill');
      expect(quality).toHaveTextContent('Raise the quality from 0% to 20%');
      for (const part of results().querySelectorAll('.s-best')) expect(quality.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    };
    qualityLast();
    // The offer is on step 0 only: the cost card points to it, and the other card waits to be asked for.
    expect(screen.getByRole('button', { name: 'See the choices on Part 0' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Start from a bought base?' })).toBeNull();
    expect(within(ways()).getAllByRole('listitem')).toHaveLength(3);
    expect(ways().textContent).toMatch(/Worth it under [\d.,]+ div each/);
    const links = await within(ways()).findAllByRole('link', { name: /Search trade/ });
    const urls = links.map((l) => decodeURIComponent(l.getAttribute('href')!));
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain('"rarity":{"option":"rare"}');
    expect(urls[0]).not.toContain('fractured.');
    expect(urls[1]).toContain('fractured.');

    // What to buy names the orbs that roll the mod, not only the ones after it (2026-12-29).
    expect(document.querySelector('.s-shop')?.textContent).toMatch(/Transmutation|Alchemy|Chaos Orb/);
    // Part 0's list holds the first base, and its line in the cost card is the cost its own card says.
    const zero = document.querySelector('.pc-list')!;
    expect(zero.querySelector('h3')).toHaveTextContent('What part 0 costs (average amounts)');
    expect(zero).toHaveTextContent(/White bases, the first one too/);
    expect(zero).toHaveTextContent(/Fracturing Orb/);
    const rows = [...document.querySelectorAll('[data-testid="cost-rows"] li')];
    expect(rows[0]).toHaveTextContent(/^Part 0/);
    expect(rows[0]!.querySelector('.pc-cost')!.textContent).toBe(zero.querySelector('.pc-sum')!.lastElementChild!.textContent);

    // Too dear: rolling stays the cheapest, and nothing is offered to put in the plan.
    await priced(user, 'and fracture it', '900000');
    expect(within(ways()).getByText('Rolling it yourself is the cheapest.')).toBeInTheDocument();
    expect(within(ways()).queryByRole('button', { name: 'Use this for Part 0' })).toBeNull();

    await priced(user, 'and fracture it', '0.001');
    await user.click(within(ways()).getByRole('button', { name: 'Use this for Part 0' }));
    await waitFor(() => expect(headline()).toMatch(/^at most/));
    expect(within(ways()).getByText('Your plan buys one with this mod and fractures it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'See the choices on Part 0' })).toBeNull();
    // Its cards open on the orb, with nothing to roll, and a bad lock buys another.
    expect(orbCards()).toContain('Fracturing Orb');
    expect(orbCards()).toContain('Buy another');
    // The search can find a base with three mods, which the orb doesn't work on (2026-12-30).
    expect(orbCards()).toContain('If yours has fewer than four mods, use Exalted Orbs until it has four.');
    qualityLast();
    expect(within(results()).queryByText('New white base')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start crafting' })).toBeEnabled();

    // Already fractured for less: no step 0 of its own, the choices still there.
    await priced(user, 'already fractured', '0.0001');
    await user.click(within(ways()).getByRole('button', { name: 'Use this for Part 0' }));
    await waitFor(() => expect(within(ways()).getByText('Your plan buys one already fractured.')).toBeInTheDocument());
    // Its other mods come off first (ClearBought.tsx), and there is no orb to play.
    expect(orbCards()).not.toContain('Fracturing Orb');
    expect(screen.getByTestId('clear-first')).toHaveTextContent('3 Orbs of Annulment');

    await user.click(within(ways()).getByRole('button', { name: 'Go back to rolling it' }));
    await waitFor(() => expect(headline()).toBe(white));
    // Comparing other bases is for a craft worked out here, not an opened plan.
    expect(screen.queryByRole('button', { name: 'Compare buying a base with a different mod' })).toBeNull();
    expect(errors).toEqual([]);
  }, 300_000);
});
