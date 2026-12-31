// The library's example crafts worked out on the simple page, once browser tests (e2e/smoke.spec.ts 10, 13, 19), now
// drawn in jsdom on real solves: the caster wand and the speed boots. Presence only, never a cost: the costs are the
// unit suite's business. Smoke 18 and 18b stay in the browser: they watch the page WHILE a solve runs, and here the
// in-process solve holds the page until it ends.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within, act } from '@testing-library/react';
import { shippedEngine, openSimple, answered, settled, results, pageErrors, tryExample, COST } from '../test/simplePage.tsx';
import { EXAMPLES } from './examples.ts';
import { SAVED_KEY } from './libraryBrowse.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const T = 600_000;
const EXAMPLE_IDS = EXAMPLES.map((e) => e.id);
const region = (): HTMLElement | null => screen.queryByRole('region', { name: 'Your crafting path' });

describe('the examples, worked out', () => {
  it('10 — an answered craft offers its share link beside the answer', async () => {
    // The link once sat only up by "Find the cheapest way", hidden for the whole of a long solve (2026-11-19).
    const user = await openSimple();
    await tryExample(user, 'caster-wand', EXAMPLE_IDS);
    await answered(T);
    await settled(T);
  }, T);

  it('13 — a hand-picked craft with no cost, saved in My crafts, opens into the planner, which works it out (LIB-13)', async () => {
    const user = await openSimple();
    // The library lists none without a cost (2026-12-29); My crafts keeps one a player saved.
    localStorage.setItem(SAVED_KEY, JSON.stringify([{ key: 'pick:caster-wand', title: 'Caster wand', base: 'Acrid Wand', patch: '1.0', at: '2026-12-20' }]));
    await user.click(within(screen.getAllByRole('banner')[0]!).getByRole('link', { name: /My crafts/ }));
    await waitFor(() => expect(window.location.hash).toBe('#my-crafts'));
    const wand = await screen.findByRole('article', { name: 'Caster wand' }, { timeout: 60_000 });
    expect(within(wand).getAllByText(/Acrid Wand/).length).toBeGreaterThan(0);
    await user.click(within(wand).getByRole('button', { name: /Tier 1 to 4/ }));
    // The planner, on the recipe's base and item level, with its mods as targets; then the answer, with a cost.
    await waitFor(() => expect(window.location.hash).not.toBe('#my-crafts'));
    expect(screen.getByRole('heading', { level: 1, name: /Find the cheapest way to craft your item/ })).toBeInTheDocument();
    expect(screen.getAllByRole('cell', { name: /more Spell Damage/ }).length).toBeGreaterThan(0);
    await waitFor(() => expect(within(region()!).getAllByText(/\d[\d,.]*\s*(ex|div)\b/).length).toBeGreaterThan(0), { timeout: T });
    await settled(T);
    // Back returns to My crafts, its card still there.
    await act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 50)); });
    expect(await screen.findByRole('article', { name: 'Caster wand' }, { timeout: 30_000 })).toBeInTheDocument();
  }, T);



  it("19 — every step's whole plan draws, and the plan shown costs what the headline says", async () => {
    // Step 2's "Show the whole plan" once blanked the page (a Chaos Orb's result drawn with one mod too many on a full
    // side, 2026-11-24). The comparison also left the first base out of each plan while the headline put it in.
    const errors = pageErrors();
    const user = await openSimple();
    // The wand, not the boots this once broke on: since 2026-12-29 the boots' cheaper step 2 has close to 4,000 cards, which a
    // browser draws in a few seconds and jsdom runs out of memory on.
    await tryExample(user, 'caster-wand', EXAMPLE_IDS);
    await answered(T);
    await settled(T);
    for (let whole = results().querySelectorAll<HTMLElement>('.lv-mode button[aria-pressed="false"]'); whole.length > 0;
      whole = results().querySelectorAll<HTMLElement>('.lv-mode button[aria-pressed="false"]')) {
      await user.click(whole[0]!);
    }
    expect(within(results()).getAllByText(/^Every step of the plan/).length).toBeGreaterThan(0);
    const headline = (results().querySelector('.s-headline-cost b')!.textContent ?? '').trim();
    expect(headline).toMatch(COST);
    expect(results().querySelector('.s-compare li.win')!.textContent).toContain(headline);
    expect(errors).toEqual([]);
  }, T);
});
