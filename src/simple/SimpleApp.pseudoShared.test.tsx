// A mod wanted on its own AND as one way to a pseudo resistance (a Ring's "+#% to all Elemental Resistances"
// alone, and inside "at least 12% Fire Resistance"). The two are separate targets with their own tiers: the
// pseudo member's tier is the one whose low end reaches the number (pseudo.ts `tierReaching`). The lone row's
// tier box and Remove button found their target by mod alone, so they changed or removed the pseudo member too:
// "any tier" on the lone row let 3% all-resistance count as "at least 12% Fire Resistance".
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { CRAFT_KEY, decodeCraft, encodeCraft, type SharedCraft, type SharedTarget } from './share.ts';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));

const ALL = 'Rings/AllResistances';
const SEARCH = EN['s2.searchPlaceholder']!;
const fire = { el: 'Fire', min: 12 } as const;
// The pseudo slot as the page builds it for 12%: each member at the worst tier whose low end reaches 12.
const pseudoFire: SharedTarget[] = [
  { modId: 'Rings/FireResistance', tierDisplay: 6, slot: 1, need: 1, pseudo: fire },
  { modId: ALL, tierDisplay: 2, slot: 1, need: 1, pseudo: fire },
  { modId: 'Rings/Desecrated_FireAndChaosDamageResistance', tierDisplay: 1, slot: 1, need: 1, pseudo: fire },
];
const craft: SharedCraft = {
  startMode: 'white', baseId: 'Rings', level: 82, startText: '',
  targets: [{ modId: ALL, tierDisplay: 1 }, ...pseudoFire],
  runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: true,
};

/** The craft the page now holds, as it keeps it on this device. */
const held = (): readonly SharedTarget[] => decodeCraft(localStorage.getItem(CRAFT_KEY) ?? '', engine.data)?.craft.targets ?? [];

async function open(): Promise<HTMLElement> {
  localStorage.setItem(CRAFT_KEY, encodeCraft(craft));
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
  // The lone row: the only row with its own Remove button for the mod (the pseudo slot has one for the slot).
  const remove = await screen.findByRole('button', { name: /^Remove .*all Elemental Resistances/ });
  return remove.closest('tr')!;
}

afterEach(() => { cleanup(); localStorage.clear(); window.history.replaceState(null, '', '/'); });

describe('a mod wanted alone and inside a pseudo resistance', () => {
  it('changing the lone row’s tier leaves the pseudo member’s tier alone', async () => {
    const row = await open();
    fireEvent.change(row.querySelector('select')!, { target: { value: '5' } });
    await waitFor(() => expect(held().find((t) => t.modId === ALL && t.slot === undefined)?.tierDisplay).toBe(5));
    expect(held().filter((t) => t.slot === 1)).toEqual(pseudoFire);
  }, 60_000);

  it('removing the lone row keeps the mod in the pseudo resistance', async () => {
    const row = await open();
    fireEvent.click(row.querySelector('button')!);
    await waitFor(() => expect(held().some((t) => t.modId === ALL && t.slot === undefined)).toBe(false));
    expect(held()).toEqual(pseudoFire);
  }, 60_000);

  it('grouping the ticked lone row leaves the pseudo member in its pseudo resistance', async () => {
    // Group went by mod alone too: ticking the lone all-resistance row and grouping it moved the pseudo
    // member into the new group as well, so "at least 12% Fire Resistance" lost a way to it and the new
    // group held the mod twice, one copy still tagged as Fire Resistance.
    const COLD = 'Rings/ColdResistance';
    localStorage.setItem(CRAFT_KEY, encodeCraft({ ...craft, targets: [{ modId: ALL, tierDisplay: 1 }, { modId: COLD, tierDisplay: 1 }, ...pseudoFire] }));
    render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
    fireEvent.click(await screen.findByRole('checkbox', { name: /^Tick .*all Elemental Resistances/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /^Tick .*Cold Resistance/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Group the 2 ticked/ }));
    await waitFor(() => expect(held().some((t) => t.modId === COLD && t.slot !== undefined)).toBe(true));
    const slot = held().find((t) => t.modId === COLD)!.slot;
    expect(held().filter((t) => t.slot === slot)).toEqual([
      { modId: ALL, tierDisplay: 1, slot, need: 1 },
      { modId: COLD, tierDisplay: 1, slot, need: 1 },
    ]);
    expect(held().filter((t) => t.slot === 1)).toEqual(pseudoFire);
  }, 60_000);

  it('adding the mod alone from the search works when a pseudo resistance already holds it', async () => {
    // The search's add went by mod alone: with "at least 12% Fire Resistance" picked first, clicking
    // "+ #% to all Elemental Resistances" did nothing, while adding it alone first and the pseudo after worked.
    // (Not the Rithva Bloodforged "Enemies in your Storms have …% to all Elemental Resistances", 1.0.)
    localStorage.setItem(CRAFT_KEY, encodeCraft({ ...craft, targets: pseudoFire }));
    render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
    fireEvent.change(screen.getByPlaceholderText(SEARCH), { target: { value: 'all Elemental Resistances' } });
    fireEvent.click(await screen.findByRole('button', { name: /^\+ (?!.*Storm).*all Elemental Resistances/ }));
    await waitFor(() => expect(held().some((t) => t.modId === ALL && t.slot === undefined)).toBe(true));
    expect(held().filter((t) => t.slot === 1)).toEqual(pseudoFire);
  }, 60_000);

  it('the search still adds nothing for a mod already wanted alone or in a group', async () => {
    const COLD = 'Rings/ColdResistance';
    const grouped: SharedTarget[] = [{ modId: ALL, tierDisplay: 1, slot: 2, need: 1 }, { modId: COLD, tierDisplay: 1, slot: 2, need: 1 }];
    localStorage.setItem(CRAFT_KEY, encodeCraft({ ...craft, targets: [...grouped, ...pseudoFire] }));
    render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
    await waitFor(() => expect(held()).toEqual([...grouped, ...pseudoFire]));
    // The raw saved craft, not `held()`: the reader drops a second copy of a mod, so it would hide one.
    const before = localStorage.getItem(CRAFT_KEY);
    fireEvent.change(screen.getByPlaceholderText(SEARCH), { target: { value: 'all Elemental Resistances' } });
    fireEvent.click(await screen.findByRole('button', { name: /^\+ (?!.*Storm).*all Elemental Resistances/ }));
    await waitFor(() => expect(screen.getByPlaceholderText(SEARCH)).toHaveProperty('value', ''));
    expect(localStorage.getItem(CRAFT_KEY)).toBe(before);
  }, 60_000);
});
