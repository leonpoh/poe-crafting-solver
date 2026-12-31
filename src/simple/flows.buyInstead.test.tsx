// "Or skip the start: buy one of these" (BuyInstead.tsx) on a real solve, drawn in jsdom: Movement Speed and Fire
// Resistance on the default boots, whose Magic item with Movement Speed is worth buying for far less than crafting it.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import { shippedEngine, openSimple, want, findIt, answered, settled, results, pageErrors, type User } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

async function craft(): Promise<User> {
  const user = await openSimple({ oneStep: true });
  await want(user, 'movement speed');
  await want(user, 'fire resistance');
  await findIt(user);
  await answered();
  await settled();
  return user;
}
const T = 300_000;
const amount = (text: string | null): number => Number((/about\s*([\d,.]+)/.exec(text ?? '')?.[1] ?? 'NaN').replace(/,/g, ''));

describe('buying part of the craft instead', () => {
  it('offers the items worth buying in the cost card, each with an exact trade search; a typed price says buy or craft', async () => {
    const errors = pageErrors();
    const user = await craft();
    const r = within(results());
    const box = await r.findByRole('group', { name: 'Or skip the start: buy one of these' }, { timeout: 30_000 });
    const searches = within(box).getAllByRole('link', { name: /Search trade/ });
    expect(searches.length).toBeGreaterThan(0);
    expect(searches.length).toBeLessThanOrEqual(2);
    // The search is for exactly the item: on the official trade site, Magic or Rare, with its empty slots asked for.
    const q = decodeURIComponent(searches[0]!.getAttribute('href')!);
    expect(q).toMatch(/^https:\/\/www\.pathofexile\.com\/trade2\/search\/poe2\//);
    expect(q).toMatch(/pseudo_number_of_empty_suffix_mods/);
    expect(q).toMatch(/"rarity":\{"option":"(magic|rare)"\}/);
    expect(q).toMatch(/"corrupted":\{"option":"false"\}/);

    // A typed price says what each way costs, and which to do.
    const offer = searches[0]!.closest('.bi-offer') as HTMLElement;
    const worth = amount('about ' + (/under\s*([\d,.]+)/.exec(offer.querySelector('.bi-math')!.textContent ?? '')?.[1] ?? ''));
    expect(worth).toBeGreaterThan(0);
    const price = within(offer).getByRole('textbox', { name: /^Price with/ });
    await user.selectOptions(within(offer).getByRole('combobox'), 'exalt');
    await user.type(price, '0.01');
    await waitFor(() => expect(within(offer).getByText(/^Buy it\. You save about/)).toBeInTheDocument());
    expect(within(offer).getByText('Craft it from a white base')).toBeInTheDocument();
    // Over the item's worth: crafting is cheaper.
    await user.clear(price);
    await user.type(price, String(Math.ceil(worth * 1000)));
    await waitFor(() => expect(within(offer).getByText(/^Keep crafting\./)).toBeInTheDocument());
    expect(within(offer).queryByRole('button', { name: 'Start from this item' })).toBeNull();

    // Back under it, and bought: the cost card counts the item at the typed price, and Undo puts the craft back.
    const before = screen.getByText('This craft costs').closest('section')!.querySelector('.s-headline-cost')!.textContent;
    await user.clear(price);
    await user.type(price, '0.01');
    await user.click(await within(offer).findByRole('button', { name: 'Start from this item' }));
    await waitFor(() => expect(screen.getByText(/\(your price\)/)).toBeInTheDocument());
    const after = screen.getByText('This craft costs').closest('section')!.querySelector('.s-headline-cost')!.textContent;
    expect(amount(after)).toBeLessThan(amount(before));
    expect(screen.queryByRole('group', { name: 'Or skip the start: buy one of these' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getByRole('group', { name: 'Or skip the start: buy one of these' })).toBeInTheDocument());
    expect(errors).toEqual([]);
  }, T);

  it('puts the same choice on the step card that holds the item', async () => {
    const user = await craft();
    const r = within(results());
    await r.findByRole('group', { name: 'Or skip the start: buy one of these' }, { timeout: 30_000 });
    // Walk the cards until one carries it (each "continue to" opens the next card).
    for (let i = 0; i < 8 && !document.querySelector('.hb'); i++) {
      const go = [...document.querySelectorAll<HTMLButtonElement>('.fl-next .sc-link')].pop();
      if (!go) break;
      await user.click(go);
    }
    const panel = document.querySelector<HTMLElement>('.hb');
    expect(panel).not.toBeNull();
    expect(within(panel!).getByText('Buy this item and start from here?')).toBeInTheDocument();
    expect(within(panel!).getByRole('link', { name: /Search trade/ })).toBeInTheDocument();
    // The button under the item goes to it.
    await user.click(screen.getByRole('button', { name: /Buy this item instead/ }));
    expect(document.activeElement).toBe(panel);
  }, T);

  it('once an item is bought, the page starts from it: no white base, and the parts it skips are folded', async () => {
    const errors = pageErrors();
    const user = await craft();
    const box = await within(results()).findByRole('group', { name: 'Or skip the start: buy one of these' }, { timeout: 30_000 });
    expect(results()).toHaveTextContent('Starts from a white base');
    // The one further along: a Rare, on part 2.
    const offer = [...box.querySelectorAll<HTMLElement>('.bi-offer')].find((o) => /Rare item/.test(o.textContent))!;
    await user.selectOptions(within(offer).getByRole('combobox'), 'exalt');
    await user.type(within(offer).getByRole('textbox', { name: /^Price with/ }), '0.01');
    await user.click(await within(offer).findByRole('button', { name: 'Start from this item' }));
    await waitFor(() => expect(results()).toHaveTextContent('Starts from an item you buy'));
    expect(results()).not.toHaveTextContent(/Starts from a white base|Do this on the white base/);
    expect(document.querySelector('.s-stop')).toHaveTextContent(/Movement Speed|Fire Resistance/);
    const fold = document.querySelector<HTMLDetailsElement>('.s-skip details')!;
    expect(fold.closest('.s-skip')).toHaveTextContent('You skip this part: the item you buy goes straight into part 2.');
    expect(fold.open).toBe(false);
    expect(results()).toHaveTextContent('You start this part with the item you buy.');
    expect(results()).not.toHaveTextContent(/most likely way part 1 ends/);
    // Start crafting opens the item's own card, also with the skipped part's steps open above it.
    await user.click(within(fold).getByText('Show this part’s steps'));
    await waitFor(() => expect(fold.querySelector('.lv-one')).not.toBeNull());
    for (const lit of document.querySelectorAll('.sc-flash')) lit.classList.remove('sc-flash');
    await user.click(screen.getByRole('button', { name: 'Start crafting' }));
    await waitFor(() => expect(document.querySelector('.sc-flash')).toHaveTextContent('You buy this item and start here'));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(results()).toHaveTextContent('Starts from a white base'));
    expect(document.querySelector('.s-skip')).toBeNull();
    expect(errors).toEqual([]);
  }, T);
});
