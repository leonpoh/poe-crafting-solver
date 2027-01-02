// Held items and the craft form's settings on a real solve, once browser tests (e2e/scenarios.spec.ts S07, S08, S15,
// S16, and the ring and amulet finishes S36, S37, S37b), now drawn in jsdom.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import {
  shippedEngine, openSimple, want, holdItem, findIt, answered, settled, results, pageErrors, HELD_RING,
} from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const T = 400_000;
const figures = (): HTMLElement[] => [...results().querySelectorAll<HTMLElement>('figure')];

/** A held Breach Ring with Fire quality, as the game copies it. */
const HELD_BREACH_RING = `Item Class: Rings
Rarity: Rare
Grim Coil
Breach Ring
--------
Quality (Fire Modifiers): +20% (augmented)
--------
Item Level: 82
--------
+105 to maximum Life`;

/** The same ring with the Essence of the Breach's "+20% to Maximum Quality": 40 + 20 = 60%. */
const HELD_BREACH_RING_ESSENCE = HELD_BREACH_RING.replace('+105 to maximum Life', '+20% to Maximum Quality\n+105 to maximum Life');

const HELD_ABSENT_AMULET = `Item Class: Amulets
Rarity: Rare
Grim Coil
Absent Amulet
--------
Item Level: 82
--------
+105 to maximum Life`;

describe('a held item on a real solve', () => {
  it('S07 — a held item: paste it, ask for one more mod, and get a plan with a cost', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await holdItem(user, HELD_RING);
    await want(user, 'cold resistance');
    await findIt(user);
    await answered();
    await settled();
    // The held desecrated mod is on the starting item.
    expect(figures()[0]).toHaveTextContent(/Cold and Chaos Resistances/);
    expect(errors).toEqual([]);
  }, T);

  it('S15 — a desecrated-only mod: the plan reaches it with a bone, and its step card names the Desecration', async () => {
    const errors = pageErrors();
    const user = await openSimple({ oneStep: true });
    await holdItem(user, HELD_RING.replace('\n+15% to Cold and Chaos Resistances (desecrated)', ''));
    await want(user, 'cold and chaos');
    await findIt(user);
    await answered();
    await settled();
    await user.click(within(results()).getAllByRole('button', { name: 'Show the whole plan' })[0]!);
    // A bone (Jawbone, Rib or Collarbone) is a move of the plan, and the Desecration's step is on screen.
    await waitFor(() => expect(results().textContent).toMatch(/Jawbone|Rib|Collarbone/));
    expect(results().textContent).toMatch(/Desecrat/);
    expect(errors).toEqual([]);
  }, T);

  it('S16 — a held item with a fractured mod: the mod is read as fractured, kept, and the craft answers', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await holdItem(user, `Item Class: Rings
Rarity: Rare
Doom Loop
Sapphire Ring
--------
Item Level: 82
--------
+105 to maximum Life (fractured)
+42% to Fire Resistance`);
    await want(user, 'cold resistance');
    await findIt(user);
    await answered();
    await settled();
    // The starting item draws the life mod as fractured.
    expect(figures()[0]).toHaveTextContent(/maximum Life/);
    expect(figures()[0]!.querySelector('[class*="fractured"]')).not.toBeNull();
    expect(errors).toEqual([]);
  }, T);

  it('S36 — a ring: the plan names the Flux that can finish its resistance and the quality to finish it at', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await holdItem(user, HELD_BREACH_RING);
    // The plain Fire Resistance, not the desecrated "Fire and Chaos Resistances" the search also offers.
    await want(user, 'fire resistance', /to Fire Resistance/);
    await findIt(user);
    await answered();
    await settled();
    const r = within(results());
    expect(r.getByTestId('flux-finish')).toHaveTextContent(/Blazing Flux/);
    // A Breach Ring's quality goes to 40%, and Fire quality raises the wanted Fire Resistance.
    const quality = r.getByTestId('quality-fill');
    expect(quality).toHaveTextContent(/Raise the quality from 20% to 40%/);
    // The ring already holds 20% Fire quality: fewer catalysts than the about 24 a ring with none takes to 40% at
    // item level 82 (qualityPlan.ts `held`).
    const uses = Number(/Buy about (\d+) × Xoph's Catalyst/.exec(quality.textContent ?? '')?.[1]);
    expect(uses).toBeGreaterThan(0);
    expect(uses).toBeLessThan(24);
    expect(errors).toEqual([]);
  }, T);

  it('S37b — a Breach Ring holding the Essence of the Breach mod fills quality to 60%', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await holdItem(user, HELD_BREACH_RING_ESSENCE);
    await want(user, 'fire resistance', /to Fire Resistance/);
    await findIt(user);
    await answered();
    await settled();
    expect(within(results()).getByTestId('quality-fill')).toHaveTextContent(/raise the quality from 20% to 60%/i);
    expect(errors).toEqual([]);
  }, T);

  it('S37 — an Absent Amulet: the base step names its skill, and the finish the Perfect Flux that raises it to level 20', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await holdItem(user, HELD_ABSENT_AMULET);
    await want(user, 'mana', /to maximum Mana/);
    await findIt(user);
    await answered();
    await settled();
    // The base step names the skill; the Perfect Flux waits for the finish, after the mods.
    expect(within(results()).getByTestId('base-step')).toHaveTextContent(/level 12/);
    expect(within(results()).getByTestId('quality-finish')).toHaveTextContent(/Perfect Flux raises it to level 20/);
    expect(errors).toEqual([]);
  }, T);
});

describe('the craft form\'s settings', () => {
  it('S08 — "Must stay empty", a rune, a budget, a base price with a comma, and each order: the craft still answers', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await want(user, 'movement speed');
    await user.click(screen.getByRole('radio', { name: 'Must stay empty' }));
    await user.click(screen.getAllByRole('checkbox')[0]!);
    const base = screen.getByRole('textbox', { name: 'A new base costs' });
    await user.clear(base);
    await user.type(base, '0,5');
    await user.type(screen.getByRole('textbox', { name: /My budget/ }), '20');
    for (const order of ['Prefixes first, then suffixes', 'Suffixes first, then prefixes', 'Try both orders, keep the cheaper']) {
      await user.selectOptions(screen.getByRole('combobox', { name: 'Order' }), order);
      await findIt(user);
      await answered();
      await settled();
    }
    expect(errors).toEqual([]);
  }, 600_000);
});
