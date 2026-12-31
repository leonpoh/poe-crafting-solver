// "Buy this item instead" on the craft that asked for it (2026-12-27): a Greatsword with +5 melee skills and Sand Disks, whose
// rare with +5 and a junk suffix takes a Bloodvial that lands 1 time in 4 and ruins it otherwise. The whole page, in jsdom.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import { withPrices, openSimple, pickBase, want, findIt, answered, settled, results, pageErrors } from '../test/simplePage.tsx';

const engine = withPrices({ 'bloodmark:komaki': 246.2 });
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const headline = (): string => screen.getByText('This craft costs').closest('section')!.querySelector('.s-headline-cost')!.textContent;
const T = 300_000;

describe('buying an item partway, whose next move can ruin it', () => {
  it('is offered with about 4 of them, and once bought a miss buys another', async () => {
    const errors = pageErrors();
    const user = await openSimple({ oneStep: true });
    await pickBase(user, 'Greatsword');
    await want(user, 'level of all melee');
    await want(user, 'sand disks are vampiric');
    await findIt(user);
    await answered();
    await settled();
    const box = await within(results()).findByRole('group', { name: 'Or skip the start: buy one of these' }, { timeout: 30_000 });
    const offer = [...box.querySelectorAll<HTMLElement>('.bi-offer')].find((o) => /Rare item/.test(o.textContent))!;
    expect(offer).toHaveTextContent(/You’ll need about 4\. Bloodvial of Komaki works about 1 time in 4\./);
    // One other suffix for the vial, any prefixes; the search says the same.
    expect(offer).toHaveTextContent(/Other prefixes: any\. Other suffixes: 1\./);
    const q = decodeURIComponent(within(offer).getByRole('link', { name: /Search trade/ }).getAttribute('href')!);
    expect(q).not.toMatch(/pseudo_number_of_empty_prefix_mods/); // any number: "at least 0" finds nothing on the trade site
    expect(q).toMatch(/"id":"pseudo\.pseudo_number_of_empty_suffix_mods","value":\{"min":1,"max":1\}/);

    // Its card, from the cost card; the price typed there is on the card too.
    await user.selectOptions(within(offer).getByRole('combobox'), 'exalt');
    await user.type(within(offer).getByRole('textbox'), '100');
    await user.click(within(offer).getByRole('button', { name: 'See the step it starts at' }));
    const panel = await waitFor(() => { const p = document.querySelector<HTMLElement>('.hb'); expect(p).not.toBeNull(); return p!; });
    expect(panel).toHaveTextContent(/About 4 items/);
    expect(within(panel).getByRole<HTMLInputElement>('textbox').value).toBe('100');
    expect(screen.getByRole('button', { name: /Start over/ })).toBeInTheDocument();
    const before = headline();

    await user.click(within(panel).getByRole('button', { name: 'Start from this item' }));
    await waitFor(() => expect(screen.getByText('You buy this item and start here')).toBeInTheDocument());
    expect(headline()).not.toBe(before);
    expect(results()).toHaveTextContent(/With about 4 of this item bought at/);
    // A miss buys another, back on this card.
    const again = screen.getByRole('button', { name: /Buy another/ });
    await user.click(again);
    expect(screen.getByText('You buy this item and start here')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Start over/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Go back to crafting it' }));
    await waitFor(() => expect(headline()).toBe(before));
    expect(screen.getByRole('button', { name: /Start over/ })).toBeInTheDocument();
    expect(errors).toEqual([]);
  }, T);
});
