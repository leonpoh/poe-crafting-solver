// Crafts that take a real solve of some size, once browser tests (e2e/scenarios.spec.ts S47, S50, S56, S57, S60,
// S62, S65, S66), now drawn in jsdom. A browser test changed a price by rewriting the sheet the page fetched; here the
// engine the page loads is given that sheet (`withPrices`).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import {
  shippedEngine, withPrices, openSimple, want, pickBase, findIt, answered, settled, results, pageErrors, tryExample, COST,
} from '../test/simplePage.tsx';
import type { Engine } from '../lib/engine.ts';
import { EXAMPLES } from './examples.ts';

/** The engine the page loads: each test may set its own sheet before it opens the page. */
const box: { engine: Engine } = { engine: shippedEngine() };
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(box.engine),
}));
const T = 600_000;
// Taking a big plan's page down takes seconds by itself (S57 opens hundreds of cards): over the 10 s a hook is given.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); box.engine = shippedEngine(); }, T);

const EXAMPLE_IDS = EXAMPLES.map((e) => e.id);
const text = (): string => results().textContent ?? '';
/** Opens every part's whole plan. */
async function wholePlans(user: Awaited<ReturnType<typeof openSimple>>): Promise<void> {
  for (const b of within(results()).queryAllByRole('button', { name: 'Show the whole plan' })) await user.click(b);
}
describe('crafts that take a real solve', () => {
  it('S47 — a Broadsword (new in 1.0) is planned, its odds marked as estimates', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await pickBase(user, 'Broadsword');
    await waitFor(() => expect(document.querySelector('.s-cardwrap .ic')).toHaveTextContent('Broadsword'));
    await want(user, 'increased Physical Damage');
    await findIt(user);
    await answered();
    await settled();
    // Nobody publishes a sword's roll weights yet: the cost is shown as an estimate.
    expect(results().querySelector('.s-approx')).not.toBeNull();
    expect(errors).toEqual([]);
  }, T);

  it('S50 — the map of the whole plan: costs above it, every result of a step, zoom, folded rare steps, and a step opened in the plan', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await tryExample(user, 'speed-boots', EXAMPLE_IDS);
    await answered(T);
    await settled(T);
    // The shopping list's new white base wears the base's picture, like the orbs beside it (it had none, 2026-12-07).
    const baseRow = [...results().querySelectorAll('.s-shop li')].find((li) => /new (white )?base/i.test(li.textContent ?? ''))!;
    expect(baseRow.querySelector('img')!.getAttribute('src')).toMatch(/Art\/2DItems/);
    // Step 2 of the boots has over a hundred step cards: the map opens on its main steps.
    const opens = within(results()).getAllByRole('button', { name: 'Map of this part' });
    await user.click(opens[opens.length - 1]!);
    const map = await screen.findByRole('dialog', { name: 'Map of this part' });
    const costs = within(map).getByLabelText('What this part costs');
    expect(costs.textContent).toMatch(COST);
    expect(costs.textContent).toMatch(/Average|Cost/);
    const cards = () => map.querySelectorAll<HTMLElement>('.pm-card[data-card]:not(.pm-fold)');
    const shown = cards().length;
    expect(shown).toBeGreaterThan(1);
    expect(map.querySelector('.pm-done')).not.toBeNull();
    // Every step, then back to the main ones.
    const every = within(map).queryByRole('button', { name: /^Show every step \(\d+\)$/ });
    if (every) {
      await user.click(every);
      await waitFor(() => expect(cards().length).toBeGreaterThan(shown));
      const all = cards().length;
      await user.click(within(map).getByRole('button', { name: 'Main steps only' }));
      await waitFor(() => expect(cards().length).toBeLessThan(all));
    }
    // Zoom in, then fit.
    const z0 = map.querySelector('.pm-zv')!.textContent;
    await user.click(within(map).getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(map.querySelector('.pm-zv')!.textContent).not.toBe(z0));
    await user.click(within(map).getByRole('button', { name: 'Fit' }));
    // A step clicked lists every result, each with its chance and where it leads; one opens the next step.
    const first = cards()[0]!;
    await user.click(first);
    expect(await within(map).findByText('Every result')).toBeInTheDocument();
    expect(map.querySelector('.pm-r')).toHaveTextContent('%');
    const name = first.getAttribute('data-card')!.replace('-', '.');
    await user.click(within(map).getByRole('button', { name: `Open step ${name} in the plan` }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Map of this part' })).toBeNull());
    expect(results().querySelector('.lv-one, .lv-here, .lv-box')).not.toBeNull();
    expect(errors).toEqual([]);
  }, T);

  it('S56 — a start-over result shows the item the roll leaves, then a "Start over" button', async () => {
    // A player's report (2026-12-10): a result that ends in a start over drew a white base instead of the item the orb
    // left. Boots aiming for top-tier Movement Speed: an Exalt can fill the last prefix slot with junk.
    const errors = pageErrors();
    const craft = Buffer.from(JSON.stringify({ v: 1, m: 'w', b: 'Boots_dex_int', n: 'Daggerfoot Shoes', lv: 82,
      t: [['Boots_dex_int/MovementVelocity', 1]], bd: '1', sp: 1, o: 'a' })).toString('base64url');
    const user = await openSimple({ url: `/simple.html?c=${craft}`, oneStep: true });
    await screen.findByRole('button', { name: /^Remove .*Movement Speed/ }, { timeout: 60_000 });
    // A link's craft starts by itself: a press on Find could land once it reads Stop, and end the search.
    await answered();
    await settled();
    await user.click(within(results()).getAllByRole('button', { name: 'Show the whole plan' })[0]!);
    const over = await waitFor(() => { const o = results().querySelector<HTMLElement>('.fl-over-card'); expect(o).not.toBeNull(); return o!; });
    // The item as rolled, never the white base, with what the roll added marked.
    expect(over.querySelector('.mc-head')!.textContent).not.toMatch(/^New white/);
    expect(over.querySelector('.mc-added')).not.toBeNull();
    // Its button takes you back to the first card.
    await user.click(within(over).getByRole('button', { name: 'Start over at 1.1' }));
    await waitFor(() => expect(results().querySelector('.fl-step[data-level-start]')).not.toBeNull());
    expect(errors).toEqual([]);
  }, T);

  it('S57 — every result on a step card leads to a card of its own, however rare: none is left as "Next, use …" text', async () => {
    // The maintainer's call, 2026-12-10: a 0.03% Desecration result read "Next, use Chaos Orb, then go to 3.117", its item
    // with no card. A two-mod ring since 2026-12-29 (the three-mod Daggerfoot Shoes had grown to thousands of cards, past
    // this thread's memory): its step 2 draws over 500, and 12 of its results read so with that change undone
    // (`grow(0)` in `walkthrough`, words.ts).
    const errors = pageErrors();
    const user = await openSimple({ oneStep: true });
    await pickBase(user, 'Gold Ring');
    for (const q of ['maximum life', 'cold resistance']) await want(user, q);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Order' }), 'Prefixes first, then suffixes');
    await findIt(user);
    await answered(T);
    await settled(T);
    const step2 = results().querySelectorAll<HTMLElement>('.s-result')[1]!;
    await user.click(within(step2).getByRole('button', { name: 'Show the whole plan' }));
    await waitFor(() => expect(within(step2).getAllByText(/^Every step of the plan/).length).toBeGreaterThan(0));
    expect(step2.querySelectorAll('li.fl-step').length).toBeGreaterThan(100);
    const followUps = [...step2.querySelectorAll('li.fl-out')].filter((e) => /Next, use (?!\w+ Flux, then)|Remove a mod with an Orb|Not good enough/.test(e.textContent ?? ''));
    expect(followUps).toHaveLength(0);
    expect(errors).toEqual([]);
  }, T);

  it('S60 — Forgemarks: a cheap mark on the sheet is weighed, and a step card names it with its picture', async () => {
    // The Reforging Bench (1.0, markovForgemark.ts). The shipped sheet may not price the marks yet, so the boots' marks
    // are priced near nothing: marking a junk mod then rerolls it into a locked random mod for almost free.
    const errors = pageErrors();
    box.engine = withPrices({ 'forgemark:hide_greater': 0.001, 'forgemark:hide_perfect': 0.001 });
    const user = await openSimple();
    await want(user, 'movement speed');
    await want(user, 'maximum life');
    for (const tier of document.querySelectorAll<HTMLSelectElement>('table.s-targets select')) await user.selectOptions(tier, '1');
    // The Fracturing Orb with the Forgemarks is an option, left out for a new craft (orbOptions.ts, 2026-12-16).
    const row = within(screen.getByRole('radiogroup', { name: /Fracturing Orb/ }));
    await user.click(row.getByRole('radio', { name: 'Weigh them' }));
    expect(row.getByRole('radio', { name: 'Weigh them' })).toHaveAttribute('aria-checked', 'true');
    await findIt(user);
    // With the orb weighed the plan waits for a start to be picked (StartChoice.tsx): the white base here.
    await user.click(within(await screen.findByRole('radiogroup', { name: 'White base' }, { timeout: T })).getByRole('radio'));
    await answered(T);
    await waitFor(() => expect(text()).toMatch(/(Incurable|Undying) Hide/), { timeout: T });
    await settled(T);
    await wholePlans(user);
    await waitFor(() => expect([...results().querySelectorAll('img')].some((i) => /ConquerorsofWraeclast/.test(i.getAttribute('src') ?? ''))).toBe(true));
    expect(errors).toEqual([]);
  }, T + 60_000);

  it('S62 — Bloodvials: a Bloodforged mod is offered under its vial, and the plan reforges a suffix with that vial', async () => {
    // The Reforging Bench (1.0, markovForgemark.ts `bloodmarkOutcomes`): only a Bloodvial makes a Bloodforged mod. The
    // shipped sheet may not price the vials yet, so Rithva's is priced here.
    const errors = pageErrors();
    box.engine = withPrices({ 'bloodmark:rithva': 20 });
    const user = await openSimple();
    await pickBase(user, 'Gold Ring');
    await user.type(screen.getByPlaceholderText(/search for a mod to add/), 'Wind Skill Gems');
    const row = await waitFor(() => { const r = document.querySelector<HTMLElement>('.s-pickrow'); expect(r).not.toBeNull(); return r!; });
    expect(row).toHaveTextContent('Bloodvial of Rithva');
    await user.click(row);
    await findIt(user);
    await answered(T);
    await waitFor(() => expect(text()).toMatch(/Bloodvial of Rithva/), { timeout: 60_000 });
    await settled(T);
    await wholePlans(user);
    await waitFor(() => expect([...results().querySelectorAll('img')].some((i) => /MarakethBossBloodVial/.test(i.getAttribute('src') ?? ''))).toBe(true));
    expect(errors).toEqual([]);
  }, T);

  it("S65 — Hinekora's Lock: a step card behind the Lock says which results to use the orb on, and what to use instead", async () => {
    // markovLock.ts: the Lock is weighed only on an item worth more than it, so it is priced near nothing here and the
    // plan plays it. Until 2026-12-16 its card said "use the orb only on a result the plan marks" and named no other move.
    const errors = pageErrors();
    box.engine = withPrices({ hinekora_lock: 1 });
    const user = await openSimple();
    // Two tier 1 mods, so the item goes Rare: the Lock is weighed on a Rare only. A cheap base (0.05 div).
    await want(user, 'movement speed');
    await want(user, 'maximum life');
    const base = screen.getByRole('textbox', { name: 'A new base costs' });
    await user.clear(base);
    await user.type(base, '0.05');
    for (const tier of document.querySelectorAll<HTMLSelectElement>('table.s-targets select')) await user.selectOptions(tier, '1');
    await findIt(user);
    await answered(T);
    await settled(T);
    await wholePlans(user);
    const locked = await waitFor(() => {
      const l = [...results().querySelectorAll('.fl-step .fl-effect')].filter((e) => /Put Hinekora's Lock on the item/.test(e.textContent ?? ''));
      expect(l.length).toBeGreaterThan(0);
      return l;
    }, { timeout: 60_000 });
    // Since 2026-12-29 the two are headings, each over its own results.
    const heads = [...locked[0]!.closest('.fl-step')!.querySelectorAll('.fl-peek-h')].map((h) => h.textContent ?? '');
    expect(heads).toHaveLength(2);
    expect(heads[0]).toMatch(/^The Lock shows one of these: use the .+/);
    expect(heads[1]).toMatch(/^It shows anything else(: use the .+ instead|\. Do this instead: .+)$/);
    expect(errors).toEqual([]);
  }, T);

  it('S66 — grouped mods: ticked suffixes grouped as "any 2 of 3" get a priced plan, the heading counts the mods the item holds, and the target box draws the group as one block', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await pickBase(user, 'Daggerfoot Shoes');
    for (const q of ['movement speed', 'fire resistance', 'cold resistance', 'lightning resistance']) await want(user, q);
    for (const el of ['Fire', 'Cold', 'Lightning']) {
      await user.click(screen.getByRole('checkbox', { name: new RegExp(`Tick .*${el} Resistance.* to group it`) }));
    }
    await user.click(screen.getByRole('button', { name: 'Group the 3 ticked mods' }));
    const need = screen.getByRole('combobox', { name: 'How many of these the item needs' });
    expect(need).toHaveValue('1');
    await user.selectOptions(need, '2');
    await findIt(user);
    await answered(T);
    await settled(T);
    // The plan's heading counts the mods the item holds: the movement speed and two of the three (positions.ts).
    expect(within(results()).getByText('3 wanted mods', { exact: true })).toBeInTheDocument();
    // The target item box: the three resistances under one head, the movement speed on its own.
    expect([...document.querySelectorAll('.ic-group-head')].some((h) => /Any 2 of these 3/.test(h.textContent ?? ''))).toBe(true);
    expect(errors).toEqual([]);
  }, T);
});
