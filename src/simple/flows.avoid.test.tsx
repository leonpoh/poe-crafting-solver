// "Anything except mods I don't want" (section 2's third choice), as a player uses it: the list is crossed out, the
// craft is worked out, the plan says "Unwanted" for what was crossed out, and a reload keeps the list.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { answered, findButton, findIt, openSimple, pickBase, results, settled, shippedEngine } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); window.history.replaceState(null, '', '/'); });

const choice = (): HTMLElement => screen.getByRole('radio', { name: 'Anything except mods I don’t want' });
const tab = (name: RegExp): HTMLElement => screen.getByRole('tab', { name });
const mod = (name: RegExp): HTMLElement => within(document.querySelector<HTMLElement>('.av-list')!).getAllByRole('button', { name })[0]!;

/** Leaves only fire, cold and lightning resistance and life regeneration okay among the suffixes. */
async function keepFour(user: Awaited<ReturnType<typeof openSimple>>): Promise<void> {
  await user.click(tab(/^Suffixes/));
  await user.click(screen.getByRole('button', { name: 'Cross out all' }));
  for (const m of [/Fire Resistance/, /Cold Resistance/, /Lightning Resistance/, /Life Regeneration/]) await user.click(mod(m));
}

describe('a craft by the mods a player does not want', () => {
  it('needs something crossed out, and as many mods left as the item has slots', async () => {
    const user = await openSimple();
    await pickBase(user, 'Bladed Shoes');
    await user.click(choice());
    expect(choice()).toHaveAttribute('aria-checked', 'true');
    // Nothing crossed out and nothing asked for: there is nothing to work out.
    expect(findButton()).toBeDisabled();
    expect(screen.getByText('Cross out at least one mod, or add a mod the item must have.')).toBeInTheDocument();
    await user.click(tab(/^Suffixes/));
    await user.click(screen.getByRole('button', { name: 'Cross out all' }));
    expect(screen.getByRole('alert')).toHaveTextContent('leave at least 3 different suffixes okay');
    expect(findButton()).toBeDisabled();
    const strip = (): string => document.querySelector('.jump a[href="#plan-want"] .jump-sub')!.textContent;
    for (const m of [/Fire Resistance/, /Cold Resistance/, /Lightning Resistance/]) await user.click(mod(m));
    // The strip counts the mods the player named, never the okay ones (it read "Mods asked for: 3" here).
    expect(strip()).toBe('Any okay mods');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(findButton()).toBeEnabled();
    // Back to one of the other choices: the list is gone, and no mod is asked for.
    await user.click(screen.getByRole('radio', { name: 'Anything is fine' }));
    expect(document.querySelector('.av')).toBeNull();
    expect(findButton()).toBeDisabled();
    expect(strip()).toBe('No mods yet: add one');
  }, 120_000);

  it('works the craft out, says "Unwanted" for the rest, and lists the okay mods; a reload keeps the list', async () => {
    const user = await openSimple({ oneStep: true });
    await pickBase(user, 'Bladed Shoes');
    await user.click(choice());
    await keepFour(user);
    await findIt(user);
    await answered();
    await settled();
    expect(results().textContent).toMatch(/Unwanted suffix/);
    expect(results().textContent).not.toMatch(/Junk suffix/);
    // No prefix is crossed out, so none on the item is unwanted: it is junk, as in any craft (2026-12-30).
    expect(results().textContent).toMatch(/Junk prefix/);
    expect(results().textContent).not.toMatch(/Unwanted prefix/);
    expect(document.querySelector('.mc-key')).toHaveTextContent('Unwanted = crossed out, or below your tier');
    expect(document.querySelector('.mc-key')).toHaveTextContent('Junk = a mod you didn’t ask for');
    expect(results().textContent).toContain('Any okay suffix');
    const check = screen.getByRole('heading', { name: 'Is the mod you got okay?' }).closest('section')!;
    expect(within(check).getAllByRole('listitem')).toHaveLength(4);
    // "Anything else is unwanted" was all it said: of the prefixes too, though none is crossed out (2026-12-30).
    expect(check).toHaveTextContent('No prefix is crossed out, so the other prefix slots can hold anything or stay empty.');
    // It ends as many different items, so it can't be sold at one price.
    expect(screen.queryByText('Sell it?')).toBeNull();
    cleanup();
    await openSimple({ keepStorage: true });
    await waitFor(() => expect(choice()).toHaveAttribute('aria-checked', 'true'));
    expect(tab(/^Suffixes/)).toHaveTextContent('4 of');
  }, 300_000);
});
