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
const lists = (part: HTMLElement): string[] => [...part.querySelectorAll('.pc-list > h3')].map((x) => x.textContent);
const BOTH = [['What part 1 costs (average amounts)'], ['What part 2 costs (average amounts)']];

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
    expect(parts().map(lists)).toEqual(BOTH);
    await buy(user, /Magic item/);
    expect(parts().map(lists)).toEqual(BOTH);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(parts().map(lists)).toEqual(BOTH));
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

  it('keeps the quality of the finished item, and counts none for the bases or the items thrown away', async () => {
    const ring: SharedCraft = { ...BOOTS, baseId: 'Rings', baseName: 'Ruby Ring', baseDiv: '0.001', split: 'auto', targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 1 }] };
    const user = await openSimple({ oneStep: true, url: `/?${SHARE_PARAM}=${encodeCraft(ring)}` });
    await findIt(user);
    await answered();
    await settled();
    const div = (s: string | null | undefined): number => { const m = /([\d.,]+)\s*(div|ex)/.exec(s ?? '')!; return Number(m[1]!.replace(/,/g, '')) / (m[2] === 'div' ? 1 : engine.prices.currency.divine!); };
    // No part buys catalysts for the bases it throws away (2027-01-02): only the finished ring takes them.
    expect([...document.querySelectorAll('.pc-items li')].filter((x) => /Catalyst/.test(x.textContent))).toEqual([]);
    const fill = (): string => screen.getByTestId('quality-fill').querySelector('.s-quality-use')!.textContent;
    const [before, whole] = [fill(), div(headline())];
    expect(before).toMatch(/Flesh Catalyst · [\d.,]+ (div|ex)/);
    await buy(user, /Magic item/);
    // A ring with three mods said "About 8 items (0.01 div) and about 340 div of crafting", 338 of it quality for bases nobody used.
    expect(fill()).toBe(before);
    expect(div(headline())).toBeLessThanOrEqual(whole);
    expect(div(headline())).toBeGreaterThanOrEqual(div(before.split(' · ')[1]) * 0.98);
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
