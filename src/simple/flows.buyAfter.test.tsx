// What the page says once a half-made item is bought (BuyInstead.tsx, 2026-12-29): every part from that item on lists what
// it buys, "Sell it?" counts the cost the cost card now shows, and a base's own first step draws the item, not a white base.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import { shippedEngine, openSimple, want, pickBase, findIt, answered, settled, results, type User } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM, type SharedCraft } from './share.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

/** Suffixes first: its Magic item with Fire Resistance is in part 1, and part 2 is still to do. */
const BOOTS: SharedCraft = {
  startMode: 'white', baseId: 'Boots_dex', level: 82, startText: '', runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'suffixes', fracture: false, whittle: false,
  targets: [{ modId: 'Boots_dex/MovementVelocity', tierDisplay: 4 }, { modId: 'Boots_dex/FireResistance', tierDisplay: 3 }],
};
const T = 300_000;
const headline = (): string => screen.getByText('This craft costs').closest('section')!.querySelector('.s-headline-cost b')!.textContent;
const parts = (): HTMLElement[] => [...results().querySelectorAll<HTMLElement>('.s-result')];
const lists = (part: HTMLElement): string[] => [...part.querySelectorAll('.s-spend:not(.s-every) > summary')].map((x) => x.textContent);

async function boots(): Promise<User> {
  const user = await openSimple({ oneStep: true, url: `/?${SHARE_PARAM}=${encodeCraft(BOOTS)}` });
  await findIt(user);
  await answered();
  await settled();
  return user;
}

/** Buys the first offer in the cost card whose words match, at a price near nothing. */
async function buy(user: User, which: RegExp): Promise<void> {
  const box = await within(results()).findByRole('group', { name: 'Or skip the start: buy one of these' }, { timeout: 30_000 });
  const offer = [...box.querySelectorAll<HTMLElement>('.bi-offer')].find((o) => which.test(o.textContent))!;
  await user.selectOptions(within(offer).getByRole('combobox'), 'exalt');
  await user.type(within(offer).getByRole('textbox', { name: /^Price with/ }), '1');
  await user.click(await within(offer).findByRole('button', { name: 'Start from this item' }));
  await waitFor(() => expect(screen.getByText(/\(your price\)/)).toBeInTheDocument());
}

describe('after "Start from this item"', () => {
  it('each part lists what it buys', async () => {
    const user = await boots();
    expect(parts().map(lists)).toEqual([['What to buy for the whole craft (average amounts)'], []]);
    // The Magic item is in part 1, so part 2 is still to do: it listed nothing.
    await buy(user, /Magic item/);
    expect(parts().map(lists)).toEqual([['What to buy (average amounts)'], ['What to buy (average amounts)']]);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(parts().map(lists)).toEqual([['What to buy for the whole craft (average amounts)'], []]));
  }, T);

  it('"Sell it?" counts the cost the cost card shows', async () => {
    const user = await boots();
    // Drawn once the craft was played out, in place of the plain price box.
    const sale = await waitFor(() => { const s = document.querySelector<HTMLElement>('.s-sellpicks'); expect(s).not.toBeNull(); return s!; }, { timeout: 60_000 });
    const whole = headline();
    await buy(user, /Magic item/);
    expect(headline()).not.toBe(whole);
    await user.type(within(sale).getByRole('textbox'), '3');
    await waitFor(() => expect(sale).toHaveTextContent(headline()));
    expect(sale).not.toHaveTextContent(whole);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sale).toHaveTextContent(whole));
  }, T);

  it('drops the quality of the white bases nobody uses any more, and keeps that of the items bought', async () => {
    const ring: SharedCraft = { ...BOOTS, baseId: 'Rings', baseName: 'Ruby Ring', baseDiv: '0.001', split: 'auto', targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 1 }] };
    const user = await openSimple({ oneStep: true, url: `/?${SHARE_PARAM}=${encodeCraft(ring)}` });
    await findIt(user);
    await answered();
    await settled();
    const card = screen.getByText('This craft costs').closest('section')!;
    const div = (s: string | null | undefined): number => { const m = /([\d.,]+)\s*(div|ex)/.exec(s ?? '')!; return Number(m[1]!.replace(/,/g, '')) / (m[2] === 'div' ? 1 : engine.prices.currency.divine!); };
    // Nearly all of this craft is catalysts on the bases it throws away.
    const quality = div(/Includes the quality \(([^)]*)\)/.exec(card.textContent)?.[1]);
    const whole = div(headline());
    expect(quality).toBeGreaterThan(whole / 2);
    await buy(user, /Magic item/);
    // A ring with three mods said "About 8 items (0.01 div) and about 340 div of crafting". (Its plan throws no bases away since
    // 2026-12-30, when their quality came to count in choosing it.)
    expect(div(headline())).toBeLessThan(whole / 2);
  }, T);

  it('an Absent Amulet’s base step is the item bought, not a white base to get', async () => {
    const user = await openSimple({ oneStep: true });
    await pickBase(user, 'Absent Amulet');
    await want(user, 'maximum life');
    await want(user, 'cold resistance');
    await findIt(user);
    await answered();
    await settled();
    expect(screen.getByTestId('base-step')).toHaveTextContent('Get an Absent Amulet');
    await buy(user, /./);
    const step = screen.getByTestId('base-step');
    expect(step).toHaveTextContent('Your Absent Amulet');
    expect(step).not.toHaveTextContent('Get a');
    expect(step).toHaveTextContent(/maximum Life|Cold Resistance/);
  }, T);
});
