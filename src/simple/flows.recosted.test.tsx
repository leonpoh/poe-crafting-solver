// A plan worked out before a price refresh, opened after it: the browser costs its moves again at today's prices and
// shows it as "at most" that (serverCache.ts, checkAnswer.ts `recostAnswer`). Its steps were left out until 2026-12-27,
// under words that said the step had stopped early: a player saw "At most 236 div" and nothing to follow.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, within } from '@testing-library/react';
import { shippedEngine, openSimple, want, findIt, answered, settled, results } from '../test/simplePage.tsx';
import type * as CacheModule from './serverCache.ts';
import { EN } from '../lib/i18n.ts';
import { recostAnswer } from '../lib/checkAnswer.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';

const engine = shippedEngine();
/** Every step looked up. */
const asked: SolveRequest[] = [];
/** The sheet the plan was worked out on: some orbs dearer than today, some cheaper. */
const older = {
  ...engine,
  prices: { ...engine.prices, currency: Object.fromEntries(Object.entries(engine.prices.currency).map(([k, v], i) => [k, typeof v === 'number' ? v * (0.3 + (i % 7) * 0.5) : v])) },
};
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
vi.mock('./serverCache.ts', async (orig) => ({
  ...(await orig<typeof CacheModule>()),
  lookUp: (req: SolveRequest) => {
    asked.push(req);
    const got = recostAnswer(engine, req, runSolve(older, req));
    return Promise.resolve(got.ok ? { result: got.answer, here: false } : null);
  },
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('a plan from earlier prices, costed again at today\'s', () => {
  it('is shown with its steps, as "at most" its cost, and does not say it stopped early', async () => {
    const user = await openSimple({ oneStep: true });
    await want(user, 'movement speed');
    await findIt(user);
    await answered();
    await settled();
    const r = within(results());
    expect(r.getAllByText(/At most/).length).toBeGreaterThan(0);
    expect(r.getAllByText(EN['plan.recostNote']!).length).toBeGreaterThan(0);
    expect(results().textContent).toContain(EN['total.recosted']);
    expect(results().textContent).not.toMatch(/stopped before it finished/);
    // The steps, and what they take.
    expect(r.getAllByText(/Step 1\.1/).length).toBeGreaterThan(0);
    expect(r.getAllByRole('navigation', { name: 'Step navigation' }).length).toBeGreaterThan(0);
    // How its cost spreads was played out at the earlier prices: not said.
    expect(results().textContent).not.toMatch(/9 in 10/);
  }, 300_000);

  it('still weighs starting over in a craft of two steps', async () => {
    // A part costed again was no step to start over from, nor to carry, so a craft opened after a refresh read dearer (2027-01-02).
    asked.length = 0;
    const user = await openSimple();
    await want(user, 'movement speed');
    await want(user, 'cold resistance');
    await findIt(user);
    await answered();
    await settled();
    expect(asked.some((r) => r.kind === 'lab' && r.rebuyable === true)).toBe(true);
    const r = within(results());
    expect(r.getAllByText(/At most/).length).toBeGreaterThan(0);
    expect(r.getAllByText(/Step 2\.1/).length).toBeGreaterThan(0);
  }, 300_000);
});
