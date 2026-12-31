// The full planner (index.html, App → EngineLab), once browser tests (e2e/smoke.spec.ts 2b, 2c, 3, 4, 4b and
// e2e/scenarios.spec.ts F01–F05), now drawn in jsdom on real solves through the app's own solve client (the in-process
// Worker of src/test/setup.ts). What stays in the browser: the cold load with its CSP, the real Worker and WebAssembly,
// cross-origin isolation, the phone layout, and streamer gear served as its own hashed file (smoke 1, 2, 5–9b).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { shippedEngine, pageErrors, COST, HELD_RING } from './test/simplePage.tsx';
import App from './App';
import { loadFrozenPrices } from '../packages/optimizer/src/frozenPrices.ts';

const shipped = shippedEngine();
let engine = shipped;
vi.mock('./lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('./lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { engine = shipped; cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); window.location.hash = ''; });

const T = 300_000;

async function openFull(url = '/'): Promise<ReturnType<typeof userEvent.setup>> {
  try { localStorage.clear(); sessionStorage.clear(); } catch { /* none */ }
  window.scrollTo = vi.fn() as never;
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
  window.history.replaceState(null, '', url);
  const user = userEvent.setup();
  render(<App />);
  await waitFor(() => expect(screen.getAllByRole('combobox', { name: /base/i })[0]).toBeEnabled(), { timeout: 60_000 });
  return user;
}

async function pasteHeld(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'I have an item' }));
  await user.click(screen.getByRole('button', { name: /Paste your item/ }));
  const box = screen.getByRole('textbox', { name: 'Paste your item’s text from the game' });
  await user.click(box);
  await user.paste(HELD_RING);
  await user.click(screen.getByRole('button', { name: 'Use this item' }));
}

describe('the full planner', () => {
  it('F01 — a broken share link opens the planner, not a blank page', async () => {
    const errors = pageErrors();
    await openFull('/?s=not-a-real-link!!');
    expect(errors).toEqual([]);
  }, T);

  it('2b — craft along: the plan is followed one move at a time from the result', async () => {
    const user = await openFull();
    await user.click(screen.getAllByRole('button', { name: /^Add / })[0]!);
    await user.click(screen.getByRole('button', { name: 'Find plans' }));
    // A one-mod craft settles exactly, so the result carries the plan for every state.
    const along = await screen.findByRole('button', { name: /Craft along/ }, { timeout: T });
    await user.click(along);
    const panel = screen.getByRole('region', { name: 'Craft along' });
    expect(within(panel).getByText(/over 0 moves/)).toBeInTheDocument();
    // Pick the first outcome offered: the move is counted and the panel moves on to the next one.
    await user.click(within(panel).getAllByRole('button').filter((b) => !/^(Undo|Start again|Hide)$/.test(b.textContent ?? ''))[0]!);
    await waitFor(() => expect(within(panel).getByText(/over 1 move\b/)).toBeInTheDocument());
  }, T);

  it('2c — an example craft on the empty Plan tab loads and solves in one click', async () => {
    const user = await openFull();
    await user.click(screen.getByRole('button', { name: /A caster Wand/ }));
    // Its targets fill the card, and the true cost answers — exactly, with no bound marker.
    expect(await screen.findByText(/Target item \(3 mods\)/)).toBeInTheDocument();
    const cost = await waitFor(() => {
      const label = screen.getByText('True expected cost');
      const c = label.nextElementSibling;
      expect(c?.tagName).toBe('SPAN');
      return c!;
    }, { timeout: T });
    expect(cost.textContent).not.toMatch(/[≤≥]/);
  }, T);

  it('3 — item compute: the from-item planner answers on a held item', async () => {
    const user = await openFull();
    await user.click(screen.getByRole('button', { name: 'I have an item' }));
    await user.click(await screen.findByRole('button', { name: 'Full plan to a target' }));
    const picker = screen.getByRole<HTMLSelectElement>('combobox', { name: /add a target mod/i });
    // The list opens with the two free-slot options ("Any prefix / Any suffix"): positions, not mods. A craft of
    // nothing but free slots has nothing to aim at, and Compute stays disabled.
    const compute = screen.getByRole('button', { name: 'Compute plan' });
    await user.selectOptions(picker, 'any:suffix');
    const free = await screen.findByRole('button', { name: /Stop leaving a suffix free/i });
    expect(compute).toBeDisabled();
    await user.click(free);
    const first = [...picker.options].find((o) => !o.disabled && o.value !== '' && !o.value.startsWith('any:'));
    expect(first, 'at least one target mod is selectable').toBeTruthy();
    await user.selectOptions(picker, first!.value);
    await waitFor(() => expect(compute).toBeEnabled());
    await user.click(compute);
    await waitFor(() => expect(screen.getAllByText(/True expected cost|checked [\d,]+ plans?|Step-by-step routes/).length).toBeGreaterThan(0), { timeout: T });
  }, T);

  it('4, 4b — share link: a workspace survives a round trip through the URL, on a base other than the default too', async () => {
    // 4b pins the Lab clearing the craft from an effect watching `baseId`: applying a link whose base differed from the
    // one on screen wiped every target it carried.
    for (const base of [null, 'Bows']) {
      const user = await openFull();
      if (base) await user.selectOptions(screen.getByRole('combobox', { name: /^Base$/ }), base);
      await user.click(screen.getAllByRole('button', { name: /^Add / })[0]!);
      const target = (await screen.findAllByRole('button', { name: /^Remove / }))[0]!.getAttribute('aria-label');
      expect(target, 'a target was actually added').toBeTruthy();
      const copied: string[] = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => { copied.push(t); return Promise.resolve(); } } });
      await user.click(screen.getByRole('button', { name: 'Copy link' }));
      await waitFor(() => expect(copied[0]).toContain('?s='));
      // A fresh visit: nothing saved in this browser, so only the link can carry the craft.
      cleanup();
      const url = new URL(copied[0]!);
      await openFull(url.pathname + url.search);
      expect(await screen.findByRole('button', { name: target! }, { timeout: 30_000 })).toBeInTheDocument();
      cleanup();
    }
  }, T);

  it('F02 — the Tablets tab opens and plans a tablet', async () => {
    const errors = pageErrors();
    const user = await openFull();
    await user.click(screen.getByRole('button', { name: /^Tablets/ }));
    const ask = await screen.findByRole('button', { name: 'What does it cost?' }, { timeout: 30_000 });
    expect(ask).toBeDisabled();
    await user.click(screen.getAllByRole('button', { name: /^Add .*Rarity of Items found in Map/ })[0]!);
    await user.click(ask);
    expect((await screen.findAllByText(/Crafting it costs/, undefined, { timeout: T })).length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: 'Why this plan' })).toBeInTheDocument();
    expect(errors).toEqual([]);
  }, T);

  it('F03 — a pasted held item is read on the Item tab', async () => {
    const errors = pageErrors();
    const user = await openFull();
    await pasteHeld(user);
    await waitFor(() => expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Base' }).selectedOptions[0]?.textContent).toMatch(/Ring/));
    expect(screen.getAllByText(/Fire Resistance/).length).toBeGreaterThan(0);
    expect(screen.queryAllByText('0/3')).toHaveLength(0);
    expect(errors).toEqual([]);
  }, T);

  it("F04 — the Item tab's quick currency check shows each orb's odds", async () => {
    const errors = pageErrors();
    const user = await openFull();
    await pasteHeld(user);
    const add = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Mod to add' });
    await user.selectOptions(add, add.options[1]!.value);
    await waitFor(() => expect(screen.getAllByText(/%/).some((e) => /Exalt|Chaos|Essence/.test(e.textContent ?? ''))).toBe(true));
    expect(errors).toEqual([]);
  }, T);

  it('F05 — "Play it out" plays a solved craft and shows what it can cost', async () => {
    const errors = pageErrors();
    // On the frozen sheet: at the shipped sheet of 2026-12-18 the wand's plan ran to ~111,000 orbs a craft, too long
    // to play out, so the page rightly said so and this test sat out its 5 minutes and failed every run.
    engine = { ...engine, prices: loadFrozenPrices() };
    const user = await openFull();
    await user.click(screen.getByRole('button', { name: /A caster Wand/ }));
    const spread = await screen.findByRole('region', { name: 'What a craft can cost' }, { timeout: T });
    const play = within(spread).queryByRole('button', { name: 'Play it out' });
    if (play) await user.click(play);
    await waitFor(() => expect(within(spread).getAllByText(COST).length).toBeGreaterThan(0), { timeout: T });
    expect(errors).toEqual([]);
  }, T);
});
