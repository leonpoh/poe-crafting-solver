// A Magic base bought to be fractured first (boughtPlans.ts `first`), on the page: what "How to lock it in" says and what its cards do.
// Only that way is compared: worked out whole, the same base is nearly always cheaper, so a page test never saw this plan's cards.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { shippedEngine, openSimple, want, findIt, answered, settled, results, pageErrors } from '../test/simplePage.tsx';

const frozen = loadFrozenPrices();
const engine = { ...shippedEngine(), prices: { ...frozen, currency: { ...frozen.currency, fracturing: 2, annul: 1 } } };
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
vi.mock('./boughtBases.ts', async (orig) => ({ ...(await orig<typeof import('./boughtBases.ts')>()), shapesOf: () => ['first'] }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('a bought base, fractured first', () => {
  // The cards took off the mod the Regal Orb had just added, and the list said three Exalted Orbs on a Magic item (2026-12-31).
  it('is made Rare and filled to four mods, with nothing taken off before the Fracturing Orb', async () => {
    const errors = pageErrors();
    const user = await openSimple({ oneStep: true });
    await want(user, 'movement speed');
    await want(user, 'fire resistance');
    await findIt(user);
    await answered();
    await settled();
    const card = (): HTMLElement => screen.getByRole('region', { name: 'Start from a bought base?' });
    await user.click(within(card()).getByRole('button', { name: 'Find bases to fracture' }));
    await user.type(within(card()).getByLabelText(/^Price with .*Movement Speed/), '0');
    await user.click(within(card()).getByRole('button', { name: 'Compare 1 base' }));
    await within(card()).findByText('Everything we compared', {}, { timeout: 200_000 });
    // The answer stands beside a picture of the Magic item, and a Fracturing Orb takes only a Rare with four mods.
    expect(within(card()).getByText(/First make it Rare with 4 mods, then fracture it\.$/)).toBeInTheDocument();
    await user.click(within(card()).getByRole('button', { name: 'Use this plan' }));
    await waitFor(() => expect(screen.getByText(/Includes the first base you buy/)).toBeInTheDocument());
    expect(document.querySelector('.s-zero-steps')!).toHaveTextContent('Add mods until it has 4: Regal Orb, then 2 Exalted Orbs.');
    const first = document.querySelector<HTMLElement>('ol.lv')!;
    expect(first.querySelector('.lv-one .fl-orb')).toHaveTextContent(/^\+Regal Orb/);
    // Every result of it goes on to the lock-in: one card to press through to the orb.
    const moves: string[] = [];
    for (let i = 0; i < 4; i++) {
      moves.push(first.querySelector('.lv-one .fl-orb b')!.textContent);
      const next = [...first.querySelectorAll<HTMLElement>('.lv-one .fl-next button')].find((b) => !/↺|part 1/.test(b.textContent));
      if (!next) break;
      await user.click(next);
    }
    expect(moves).toEqual(['Regal Orb', '2 Exalted Orbs', 'Fracturing Orb', '3 Orbs of Annulment']);
    expect(results()).not.toHaveTextContent('New white base');
    expect(errors).toEqual([]);
  }, 300_000);
});
