// A saved plan whose cheapest way is fracture first opens on that way (savedFracture.ts): its step 0 recipe and its
// steps, at the plan's prices, with nothing solved. Until 2026-11-24 the page worked the lock out only in a fresh
// run, so the link opened on a dearer split, and the recipe card priced the split too (fillCore.mjs `cheapestWay`).
// No new plan fractures from a white base since 2027-01-01, so the plan is a recorded one.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { EN } from '../lib/i18n.ts';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import { answered, openPage, savedFracturePlan, settled, shippedEngine } from '../test/simplePage.tsx';
import { stageKey } from './sharePlan.ts';
import { fromServer } from './serverCache.ts';
import { cheapestWay } from '../../tools/recipes/fillCore.mjs';

const frozen = loadFrozenPrices();
const engine = { ...shippedEngine(), prices: { ...frozen, currency: { ...frozen.currency, fracturing: 2, annul: 1 } } };
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
/** Every solve this browser starts: none is needed for the plan's own steps. */
const solved: SolveRequest[] = [];
const fakeSolve = (req: SolveRequest) => { solved.push(req); return { promise: Promise.reject<SolveResult>(new Error('nothing to solve')), cancel: () => undefined }; };
vi.mock('../lib/engineClient.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engineClient.ts')>()),
  solve: (req: SolveRequest) => fakeSolve(req),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('a saved plan whose cheapest way is fracture first', () => {
  it('opens on fracture first, step 0 and all, solving nothing; the recipe card prices that way', async () => {
    const old = savedFracturePlan();
    solved.length = 0;
    await openPage(old.url, { routes: old.routes });
    await answered();
    await settled();
    expect(document.querySelector('.s-compare .win')?.textContent).toContain(EN['order.fracture']);
    expect(document.querySelector('.s-zero')).not.toBeNull();
    const plan = fromServer(old.text) as { stages: { req: SolveRequest; result: SolveResult; zero?: unknown }[] };
    const keys = new Set(plan.stages.map((s) => stageKey(s.req)));
    expect(solved.filter((r) => keys.has(stageKey(r)))).toEqual([]);
    expect(document.body.textContent).not.toContain(EN['open.planGone']);
    // The card's cost is the fracture-first way's (the cheapest), not a split's.
    const k = plan.stages.findIndex((s) => s.zero);
    expect(k).toBeGreaterThan(0);
    expect(cheapestWay(plan.stages).cost).toBeLessThan(cheapestWay(plan.stages.slice(0, k)).cost);
  }, 300_000);

  // A player's report, 2026-12-10: step 0's roll ended "Step done! Go on to goal 2" and goal 2 drew the mod fractured,
  // with no Fracturing Orb on any card. The lock-in now has cards of its own, and nothing on step 0 is "for step 2".
  it('draws step 0\'s lock-in as cards between the roll and the next goal, and keeps none of its mods "for step 2"', async () => {
    const old = savedFracturePlan();
    const user = await openPage(old.url, { routes: old.routes });
    await answered();
    await settled();
    const zero = document.querySelector('.s-zero')!.closest('section')!;
    // Every card of the step, not only the first.
    const whole = [...zero.querySelectorAll('button')].find((b) => b.textContent === 'Show the whole plan');
    if (whole) await user.click(whole);
    // The roll's finishes go on to the lock-in, and its cards (a Fracturing Orb, Annulments) end the step.
    const ends = [...zero.querySelectorAll('.fl-out')].filter((x) => /Roll done/.test(x.textContent ?? ''));
    expect(ends.length).toBeGreaterThan(0);
    for (const end of ends) expect(end.textContent).toMatch(/Now lock it in: continue to/);
    const orbs = [...zero.querySelectorAll('.fl-lock .fl-orb b')].map((b) => b.textContent);
    expect(orbs).toContain('Fracturing Orb');
    expect(orbs.some((o) => /Orbs? of Annulment/.test(o ?? ''))).toBe(true);
    const last = [...zero.querySelectorAll('.fl-out')].filter((x) => /go on to part/i.test(x.textContent ?? ''));
    expect(last).toHaveLength(1);
    expect(last[0]!.closest('.fl-lock')).not.toBeNull();
    expect(last[0]!.querySelector('.mc-fractured')).not.toBeNull();
    for (const end of ends) expect(end.textContent).not.toMatch(/Part \d done/);
    expect(zero.querySelector('.mc-later, .fl-yours')).toBeNull();
  }, 300_000);
});
