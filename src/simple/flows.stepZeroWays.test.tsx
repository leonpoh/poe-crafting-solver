// Step 0's three ways (StepZeroWays.tsx) on the page, drawn in jsdom: a fracture-first plan offers rolling its item,
// buying one to fracture, and buying one already fractured; the cheapest goes in the plan, its cards start at the orb
// or at step 1, and it comes off again. Every solve is real; the splits' answers are raised so fracture first is shown
// (as SimpleApp.fracture.test.tsx does: crafts where it wins by itself are too slow for a test).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { EN } from '../lib/i18n.ts';
import { runSolve, type SolveProgress, type SolveRequest, type SolveResult } from '../lib/solve.ts';
import { shippedEngine, openSimple, want, findIt, answered, settled, results, pageErrors, type User } from '../test/simplePage.tsx';

const frozen = loadFrozenPrices();
// Orbs cheap enough that fracture first is always worked out.
const engine = { ...shippedEngine(), prices: { ...frozen, currency: { ...frozen.currency, fracturing: 2, annul: 1 } } };
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
const mods = (req: SolveRequest) => (req.kind === 'lab' && 'item' in req.from ? [...req.from.item.prefixes, ...req.from.item.suffixes] : []);
const isRoll = (req: SolveRequest): boolean => req.kind === 'lab' && !('item' in req.from) && req.effort?.fractureOrb === false;
const isLocked = (req: SolveRequest): boolean => isRoll(req) || mods(req).some((m) => m.fractured) || (req.kind === 'item' && [...req.item.prefixes, ...req.item.suffixes].some((m) => m.fractured));
const answer = (req: SolveRequest, onProgress?: (p: SolveProgress) => void): SolveResult => {
  const r = runSolve(engine, req, onProgress);
  if (isLocked(req)) return r;
  const routes = r.markov.routes ? { ...r.markov.routes, value: r.markov.routes.value.map((v) => v * 1000) } : undefined;
  return { ...r, markov: { ...r.markov, expectedCost: r.markov.expectedCost * 1000, ...(routes ? { routes } : {}) } };
};
const fakeSolve = (req: SolveRequest, onProgress?: (p: SolveProgress) => void) => ({
  promise: new Promise<SolveResult>((ok, no) => { setTimeout(() => { try { ok(answer(req, onProgress)); } catch (e) { no(e instanceof Error ? e : new Error(String(e))); } }, 0); }),
  cancel: () => undefined,
});
vi.mock('../lib/engineClient.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engineClient.ts')>()),
  solve: (req: SolveRequest, p?: (p: SolveProgress) => void) => fakeSolve(req, p),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const ways = (): HTMLElement => screen.getByRole('region', { name: 'Three ways to get it' });
const headline = (): string => document.querySelector('.s-headline-cost')?.textContent ?? '';
const orbCards = (): string => document.querySelector('.lv-lock')?.textContent ?? '';
const priced = async (user: User, way: string, price: string): Promise<void> => {
  const box = within(ways()).getByLabelText(new RegExp(`^Price with .*${way}`));
  await user.clear(box);
  await user.type(box, price);
};

describe('step 0, rolled or bought', () => {
  it('offers three ways, puts the cheapest in the plan, and goes back', async () => {
    const errors = pageErrors();
    const user = await openSimple({ oneStep: true });
    await want(user, 'movement speed');
    await want(user, 'fire resistance');
    // Fracture first plays the orb, which a new craft leaves out.
    await user.click(within(screen.getByRole('radiogroup', { name: EN['s3.fracture'] })).getByRole('radio', { name: EN['s3.weighThem'] }));
    await findIt(user);
    await answered();
    await settled();
    const white = headline();
    // Its map gives the part's cost as the part does: it left the first white base out (275 ex under a heading of 308, 2026-12-29).
    await user.click(within(results()).getAllByRole('button', { name: 'Map of this part' })[0]!);
    const map = await screen.findByRole('dialog', { name: 'Map of this part' });
    const costs = map.querySelector('.pm-cost dd')!.textContent;
    // An estimate on both, as the part's own heading says (it read "worked out exactly" beside "≈308 ex").
    expect(costs).toMatch(/^≈/);
    expect(map).toHaveTextContent('An estimate: a Fracturing Orb is taken to lock each of the item’s mods equally often.');
    await user.click(screen.getByRole('button', { name: 'Close the map' }));
    const said = [...results().querySelectorAll('.s-best > .s-big b, .s-big b')].map((b) => b.textContent.replace('≈', '').trim());
    expect(said[0]).toBe(costs.replace('≈', '').trim());
    // A roll that leaves other mods needs fewer Exalted Orbs than the three a lone mod takes: "How to lock it in" says the
    // average (2026-12-29).
    const recipe = document.querySelector('.s-zero-steps')!;
    const orbs = Number(/about ([\d.]+) Exalted Orbs on average/.exec(recipe.textContent)?.[1]);
    expect(orbs).toBeGreaterThan(0);
    expect(orbs).toBeLessThan(3);
    // The quality goes on the Rare step 0 made: its card drew a white base with "No modifiers yet" (2026-12-30).
    const quality = (): HTMLElement => within(results()).getByTestId('quality-first');
    const onLocked = (): void => {
      expect(within(quality()).getByRole('heading', { name: 'Then: raise it to 20% quality' })).toBeInTheDocument();
      expect(quality()).not.toHaveTextContent('No modifiers yet');
      expect(quality().querySelectorAll('.ic-fractured')).toHaveLength(2);
    };
    onLocked();
    // The offer is on step 0 only: the cost card points to it, and the other card waits to be asked for.
    expect(screen.getByRole('button', { name: 'See the choices on Part 0' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Start from a bought base?' })).toBeNull();
    expect(within(ways()).getAllByRole('listitem')).toHaveLength(3);
    expect(ways().textContent).toMatch(/Worth it under [\d.,]+ div each/);
    const links = await within(ways()).findAllByRole('link', { name: /Search trade/ });
    const urls = links.map((l) => decodeURIComponent(l.getAttribute('href')!));
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain('"rarity":{"option":"rare"}');
    expect(urls[0]).not.toContain('fractured.');
    expect(urls[1]).toContain('fractured.');

    // What to buy names the orbs that roll the mod, not only the ones after it (2026-12-29).
    expect(document.querySelector('.s-shop')?.textContent).toMatch(/Transmutation|Alchemy|Chaos Orb/);
    // Part 0's list holds the first base, and its line in the cost card is the cost its own card says.
    const zero = document.querySelector('.pc-list')!;
    expect(zero.querySelector('h3')).toHaveTextContent('What part 0 costs (average amounts)');
    expect(zero).toHaveTextContent(/White bases, the first one too/);
    expect(zero).toHaveTextContent(/Fracturing Orb/);
    const rows = [...document.querySelectorAll('[data-testid="cost-rows"] li')];
    expect(rows[0]).toHaveTextContent(/^Part 0/);
    expect(rows[0]!.querySelector('.pc-cost')!.textContent).toBe(zero.querySelector('.pc-sum')!.lastElementChild!.textContent);

    // Too dear: rolling stays the cheapest, and nothing is offered to put in the plan.
    await priced(user, 'and fracture it', '900000');
    expect(within(ways()).getByText('Rolling it yourself is the cheapest.')).toBeInTheDocument();
    expect(within(ways()).queryByRole('button', { name: 'Use this for Part 0' })).toBeNull();

    await priced(user, 'and fracture it', '0.001');
    await user.click(within(ways()).getByRole('button', { name: 'Use this for Part 0' }));
    await waitFor(() => expect(headline()).toMatch(/^at most/));
    expect(within(ways()).getByText('Your plan buys one with this mod and fractures it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'See the choices on Part 0' })).toBeNull();
    // Its cards open on the orb, with nothing to roll, and a bad lock buys another.
    expect(orbCards()).toContain('Fracturing Orb');
    expect(orbCards()).toContain('Buy another');
    // The search can find a base with three mods, which the orb doesn't work on (2026-12-30).
    expect(orbCards()).toContain('If yours has fewer than four mods, use Exalted Orbs until it has four.');
    onLocked();
    expect(within(results()).queryByText('New white base')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start crafting' })).toBeEnabled();

    // Already fractured for less: no step 0 of its own, the choices still there.
    await priced(user, 'already fractured', '0.0001');
    await user.click(within(ways()).getByRole('button', { name: 'Use this for Part 0' }));
    await waitFor(() => expect(within(ways()).getByText('Your plan buys one already fractured.')).toBeInTheDocument());
    // Its other mods come off first (ClearBought.tsx), and there is no orb to play.
    expect(orbCards()).not.toContain('Fracturing Orb');
    expect(screen.getByTestId('clear-first')).toHaveTextContent('3 Orbs of Annulment');

    await user.click(within(ways()).getByRole('button', { name: 'Go back to rolling it' }));
    await waitFor(() => expect(headline()).toBe(white));
    await user.click(within(ways()).getByRole('button', { name: 'Compare buying a base with a different mod' }));
    expect(await screen.findByRole('region', { name: 'Start from a bought base?' })).toBeInTheDocument();
    expect(errors).toEqual([]);
  }, 300_000);
});
