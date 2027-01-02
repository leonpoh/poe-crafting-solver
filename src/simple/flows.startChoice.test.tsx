// "Which base should you start with?" (StartChoice.tsx) on real solves, drawn in jsdom: with the Fracturing Orb weighed, the page says what every
// base with a wanted mod is worth, asks for a price, and then shows the whole craft from each, any of them one press away.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { shippedEngine, openPage, openSimple, want, findIt, answered, settled, results, pageErrors, type User } from '../test/simplePage.tsx';
import { encodeCraft } from './share.ts';

const engine = { ...shippedEngine(), prices: loadFrozenPrices() };
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const T = 300_000;
const TITLE = 'Which base should you start with?';
const card = (): HTMLElement => screen.getByRole('region', { name: TITLE });
const answer = (): string => card().querySelector('.sb-answer')?.textContent ?? '';
const total = (): string => card().querySelector('.sb-total .s-headline-cost')?.textContent ?? '';
const rows = (): HTMLElement[] => [...card().querySelectorAll<HTMLElement>('.sb-row')];
const rowOf = (mod: RegExp, kind: string): HTMLElement => rows().find((r) => mod.test(r.textContent ?? '') && r.querySelector('h4')?.textContent === kind)!;
const plays = (): string => results().textContent ?? '';

async function weigh(user: User): Promise<void> {
  const group = screen.getByRole('radiogroup', { name: /Fracturing Orb and Forgemarks/ });
  await user.click(within(group).getByRole('radio', { name: 'Weigh them' }));
}

describe('which base to start with', () => {
  it('asks for a price first, then shows the cheapest whole craft, and any other on a press', async () => {
    const errors = pageErrors();
    const user = await openSimple({ oneStep: true });
    await want(user, 'movement speed');
    await want(user, 'fire resistance');
    await weigh(user);
    expect(screen.queryByRole('region', { name: TITLE })).toBeNull();
    await findIt(user);
    await screen.findByRole('region', { name: TITLE }, { timeout: 200_000 });
    await settled();
    const c = within(card());
    // The card alone: no plan, and none of the sections it stands in for.
    expect(screen.queryByText('This craft costs')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start crafting' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Start from a bought base?' })).toBeNull();
    expect(c.getByRole('button', { name: 'Show my plan' })).toBeDisabled();
    // White first, never fractured; then three ways to have each mod.
    expect(rows().map((r) => r.querySelector('h3, h4')!.textContent)).toEqual(['White base', 'Magic', 'Rare with 3 other mods', 'Already fractured', 'Magic', 'Rare with 3 other mods', 'Already fractured']);
    expect(within(rows()[0]!).getAllByRole('radio').map((r) => r.textContent)).toEqual([expect.stringMatching(/^Don't fracture.*\d/)]);
    await waitFor(() => expect(card().textContent).not.toContain("Working out what it's worth"), { timeout: 200_000 });
    const worth = (): string[] => [...card().querySelectorAll('.sb-worth')].map((x) => x.textContent);
    expect(worth()).toHaveLength(6);
    for (const w of worth()) expect(w).toMatch(/^(Worth it under [\d.,]+ (ex|div)|Not worth buying)$/);
    // A white base at 1 div is most of this craft: a Magic one with the mod is worth about as much.
    expect(rowOf(/Movement Speed/, 'Magic').textContent).toMatch(/Worth it under/);
    // And so is a Rare kept as it is, on a craft no Fracturing Orb pays for: it read "Not worth buying" beside a cost far under the white one's (2027-01-01).
    expect(rowOf(/Fire Resistance/, 'Rare with 3 other mods').textContent).toMatch(/Worth it under/);

    await user.type(within(rowOf(/Movement Speed/, 'Magic')).getByLabelText(/^Price with /), '0,01');
    await user.type(within(rowOf(/Movement Speed/, 'Already fractured')).getByLabelText(/^Price with /), '9');
    await user.click(c.getByRole('button', { name: 'Show my plan' }));
    await waitFor(() => expect(answer()).toMatch(/^Your plan:/), { timeout: 200_000 });
    await answered();
    // The cheapest is picked, its cost said as its row says it, and the old total is gone.
    expect(answer()).toContain('This is the cheapest start');
    const on = card().querySelector('[aria-checked="true"]')!;
    expect(on.textContent).toContain('Cheapest');
    expect(total()).toContain(/[\d.,]+ (ex|div)/.exec(on.querySelector('b')!.textContent)![0]);
    expect(screen.queryByText('This craft costs')).toBeNull();
    // Both ways of a Magic one, one of a fractured one.
    expect(within(rowOf(/Movement Speed/, 'Magic')).getAllByRole('radio')).toHaveLength(2);
    expect(within(rowOf(/Movement Speed/, 'Already fractured')).getAllByRole('radio').map((r) => r.textContent)).toEqual([expect.stringMatching(/^Already locked/)]);

    // Every other start, one press away, its own plan below.
    const first = total();
    await user.click(within(rowOf(/Movement Speed/, 'Magic')).getByRole('radio', { name: /^Fracture it/ }));
    await waitFor(() => expect(answer()).toMatch(/and fracture it/));
    expect(answer()).toMatch(/more than the cheapest\. The orb locks the right mod 1 time in 4/);
    expect(plays()).toMatch(/Lock in .*Movement Speed/);
    await user.click(within(rows()[0]!).getByRole('radio'));
    await waitFor(() => expect(answer()).toMatch(/start from a white base/));
    expect(plays()).not.toMatch(/Lock in .*Movement Speed/);
    await user.click(within(rowOf(/Movement Speed/, 'Magic')).getByRole('radio', { name: /^Don't fracture/ }));
    await waitFor(() => expect(answer()).toMatch(/don't fracture it/));
    expect(first).not.toBe('');
    expect(errors).toEqual([]);
  }, T);

  it('lets the player go on from the white base with no price typed', async () => {
    const user = await openSimple({ oneStep: true });
    await want(user, 'movement speed');
    await want(user, 'fire resistance');
    await weigh(user);
    await findIt(user);
    await screen.findByRole('region', { name: TITLE }, { timeout: 200_000 });
    await settled();
    await user.click(within(rows()[0]!).getByRole('radio'));
    await answered();
    expect(answer()).toMatch(/start from a white base/);
    expect(screen.getByRole('button', { name: 'Start crafting' })).toBeEnabled();
    // Nothing in it fractures a base dropped white.
    expect(plays()).not.toMatch(/Part 0 · Lock in/);
  }, T);

  it('is not there with the orb left out: the page is as it was', async () => {
    const user = await openSimple({ oneStep: true });
    await want(user, 'movement speed');
    await want(user, 'fire resistance');
    await findIt(user);
    await answered();
    await settled();
    expect(screen.queryByRole('region', { name: TITLE })).toBeNull();
    expect(screen.getByText('This craft costs')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Start from a bought base?' })).toBeInTheDocument();
  }, T);

  it('stands beside a pasted item, which is the first row and the plan until another is picked', async () => {
    const errors = pageErrors();
    const text = ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Ruby Ring', '--------', 'Item Level: 82', '--------', '+25% to Fire Resistance (implicit)', '--------',
      '{ Prefix Modifier "Rotund" (Tier: 3) — Life }', '+105(100-119) to maximum Life'].join('\n');
    const c0 = encodeCraft({ startMode: 'paste', baseId: 'Rings', level: 82, startText: text, runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: false,
      targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 3 }, { modId: 'Rings/ColdResistance', tierDisplay: 4 }] });
    const user = await openPage(`/simple.html?c=${c0}`, { oneStep: true });
    await screen.findByRole('region', { name: TITLE }, { timeout: 200_000 });
    await settled();
    expect(rows()[0]!.textContent).toMatch(/^.*Your item/);
    await user.click(within(rows()[0]!).getByRole('radio'));
    await answered();
    expect(answer()).toMatch(/use your item/);
    expect(errors).toEqual([]);
  }, T);
});
