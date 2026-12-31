// A saved plan whose cheapest way is fracture first opens on that way (savedFracture.ts): its step 0 recipe and its
// steps, at the plan's prices, with nothing solved. Until 2026-11-24 the page worked the lock out only in a fresh
// run, so the link opened on a dearer split, and the recipe card priced the split too (fillCore.mjs `cheapestWay`).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { runSolve, type SolveRequest, type SolveResult, type SolveProgress } from '../lib/solve.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { CRAFT_KEY } from './share.ts';
import { stageKey } from './sharePlan.ts';
import { fromServer, toServerWhole } from './serverCache.ts';
import { cheapestWay } from '../../tools/recipes/fillCore.mjs';
import { gunzipSync } from 'node:zlib';
import { pack } from '../lib/pack.ts';

const patch = 'data/patches/0.5.0';
const shipped = loadPrices(patch);
// The orbs fracture first spends, priced low; its solves' answers cut and the splits' raised (`cheap`): fracture first is then the
// cheapest way on the Wand example, as it is on crafts too slow for a test.
const engine = { data: loadShippedPatch(patch), prices: { ...shipped, currency: { ...shipped.currency, fracturing: 0.01, annul: 0.01 } } };
const lockOnly = (req: SolveRequest): boolean => req.kind === 'lab' && 'item' in req.from && [...req.from.item.prefixes, ...req.from.item.suffixes].length === 1
  && [...req.from.item.prefixes, ...req.from.item.suffixes][0]!.fractured === true;
const isRoll = (req: SolveRequest): boolean => req.kind === 'lab' && !('item' in req.from) && req.effort?.fractureOrb === false;
// Its table's values too: a split's step 2 is priced carried from step 1's endings (carry.ts), read off those.
const cheap = (req: SolveRequest, r: SolveResult): SolveResult => {
  const k = lockOnly(req) || isRoll(req) ? 0.01 : 20;
  const routes = r.markov.routes ? { ...r.markov.routes, value: r.markov.routes.value.map((v) => v * k) } : undefined;
  return { ...r, markov: { ...r.markov, expectedCost: r.markov.expectedCost * k, ...(routes ? { routes } : {}) } };
};
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
vi.mock('./serverCache.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./serverCache.ts')>()),
  remember: () => Promise.resolve(),
}));

/** Every solve this browser starts. A step 2 able to start over (round two) is answered infeasible, to be quick. */
const solved: SolveRequest[] = [];
/** Every answer this browser worked out, by step: what the server serves at "today's" prices below. */
const answers = new Map<string, SolveResult>();
function fakeSolve(req: SolveRequest, onProgress?: (p: SolveProgress) => void) {
  const promise = new Promise<SolveResult>((ok, no) => {
    setTimeout(() => {
      try {
        solved.push(req);
        if (req.kind === 'lab' && req.rebuyable && !lockOnly(req)) {
          const r = runSolve(engine, { ...req, rebuyable: false });
          ok({ ...r, markov: { ...r.markov, feasible: false, expectedCost: Infinity } });
          return;
        }
        const r = cheap(req, runSolve(engine, req, onProgress));
        answers.set(stageKey(req), r);
        ok(r);
      } catch (e) { no(e instanceof Error ? e : new Error(String(e))); }
    }, 0);
  });
  return { promise, cancel: () => undefined };
}
vi.mock('../lib/engineClient.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engineClient.ts')>()),
  solve: (req: SolveRequest, p?: (p: SolveProgress) => void) => fakeSolve(req, p),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

const ID = 'AbCdEfGhIjKlMnOpQrStUv';
const json = (text: string) => Promise.resolve(new Response(text, { status: 200 }));
const compare = (): string => document.querySelector('.s-compare')?.textContent ?? '';

describe('a saved plan whose cheapest way is fracture first', () => {
  it('opens on fracture first, step 0 and all, solving nothing; the recipe card prices that way', async () => {
    localStorage.clear();
    Element.prototype.scrollIntoView = () => undefined;
    let saved = '';
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      // The page sends a plan gzipped (sharePlan.ts `savePlan`).
      if (url === '/api/share') { saved = typeof init?.body === 'string' ? init.body : init?.body instanceof ArrayBuffer ? gunzipSync(Buffer.from(init.body)).toString('utf8') : ''; return json(`{"id":"${ID}"}`); }
      return Promise.reject(new TypeError('offline'));
    }));
    vi.stubGlobal('prompt', vi.fn());
    const first = render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
    const user = userEvent.setup();
    // "Try an example" picks one at random; the caster wand is the first (EXAMPLES[0]).
    vi.spyOn(Math, 'random').mockReturnValueOnce(0);
    const wand = screen.getByRole('button', { name: EN['head.example'] });
    await user.click(wand);
    await waitFor(() => expect(first.container.querySelector('.s-progress')).toBeNull(), { timeout: 240_000 });
    const shown = compare();
    expect(document.querySelector('.s-compare .win')?.textContent).toContain(EN['order.fracture']);
    expect(document.querySelector('.s-zero')).not.toBeNull();
    await user.click(first.container.querySelector<HTMLButtonElement>('.s-share button')!);
    await waitFor(() => expect(saved).not.toBe(''));
    const craft = localStorage.getItem(CRAFT_KEY)!;
    cleanup();

    // The recipe card's cost is the way the page shows: fracture first, its step 0 included.
    const plan = fromServer(saved) as { stages: { req: SolveRequest; result: SolveResult; zero?: unknown }[] };
    expect(plan.stages[plan.stages.length - 2]?.zero ?? plan.stages.find((s) => s.zero)?.zero).toBeTruthy();
    const card = cheapestWay(plan.stages);
    expect(shown).toContain(EN['order.fracture']);

    // Opened from its link: the same ways, fracture first the one shown with its step 0, nothing solved here.
    solved.length = 0;
    localStorage.clear();
    window.history.replaceState(null, '', `/?c=${craft}&p=${ID}`);
    vi.stubGlobal('fetch', vi.fn((url: string) => (url === `/api/share/${ID}` ? json(saved) : Promise.reject(new TypeError('offline')))));
    const view = render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await waitFor(() => expect(view.container.querySelector('.s-results')).not.toBeNull(), { timeout: 60_000 });
    await waitFor(() => expect(view.container.querySelector('.s-progress')).toBeNull(), { timeout: 60_000 });
    expect(compare()).toBe(shown);
    expect(document.querySelector('.s-compare .win')?.textContent).toContain(EN['order.fracture']);
    expect(document.querySelector('.s-zero')).not.toBeNull();
    const keys = new Set(plan.stages.map((s) => stageKey(s.req)));
    expect(solved.filter((r) => keys.has(stageKey(r)))).toEqual([]);
    expect(document.body.textContent).not.toContain(EN['open.planGone']);
    // The card's cost is the fracture-first way's (the cheapest), not a split's.
    const fractureStages = plan.stages.slice(plan.stages.findIndex((s) => s.zero));
    expect(card.cost).toBeLessThan(cheapestWay(plan.stages.slice(0, plan.stages.findIndex((s) => s.zero))).cost);
    expect(fractureStages.length).toBeGreaterThanOrEqual(2);
    cleanup();

    // Opened from the library (`&today=1`), every step served at today's prices: fracture first still the way shown,
    // its step 0 priced from the roll served today, and the server's card prices the same way.
    solved.length = 0;
    localStorage.clear();
    window.history.replaceState(null, '', `/?c=${craft}&p=${ID}&today=1`);
    const byUrl = new Map<string, SolveResult>();
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (url === `/api/share/${ID}`) return json(saved);
      if (url === '/api/solve/peek') {
        const req = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as SolveRequest;
        const r = answers.get(stageKey(req));
        if (!r) return json('{"key":"k","status":"unknown"}');
        const at = `/api/solve/${encodeURIComponent(stageKey(req))}/answer`;
        byUrl.set(at, r);
        return json(`{"key":"k","status":"done","bound":"exact","bytes":1000,"answer":"${at}"}`);
      }
      // The answer a look-up points at, packed as the server sends it (src/lib/pack.ts).
      const r = byUrl.get(url);
      if (r) return Promise.resolve(new Response(pack(fromServer(toServerWhole(r))) as BlobPart, { status: 200 }));
      return Promise.reject(new TypeError('offline'));
    }));
    const lib = render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await waitFor(() => expect(lib.container.querySelector('.s-results')).not.toBeNull(), { timeout: 60_000 });
    await waitFor(() => expect(lib.container.querySelector('.s-progress')).toBeNull(), { timeout: 60_000 });
    expect(document.body.textContent).not.toContain('This is a shared plan');
    expect(document.querySelector('.s-compare .win')?.textContent).toContain(EN['order.fracture']);
    expect(document.querySelector('.s-zero')).not.toBeNull();
    expect(solved.filter((r) => keys.has(stageKey(r)))).toEqual([]);
    const served = plan.stages.map((s) => answers.get(stageKey(s.req)));
    const todayCard = cheapestWay(plan.stages.map((s) => ({ req: s.req })), (_st: unknown, i: number) => served[i], { sheet: engine.prices.currency });
    const k0 = plan.stages.findIndex((s) => s.zero);
    expect(todayCard.cost).toBeLessThan(cheapestWay(plan.stages.slice(0, k0).map((s) => ({ req: s.req })), (_st: unknown, i: number) => served[i], { sheet: engine.prices.currency }).cost);
  }, 300_000);

  // A player's report, 2026-12-10: step 0's roll ended "Step done! Go on to goal 2" and goal 2 drew the mod fractured,
  // with no Fracturing Orb on any card. The lock-in now has cards of its own, and nothing on step 0 is "for step 2".
  it('draws step 0\'s lock-in as cards between the roll and the next goal, and keeps none of its mods "for step 2"', async () => {
    localStorage.clear();
    Element.prototype.scrollIntoView = () => undefined;
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    const page = render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
    const user = userEvent.setup();
    vi.spyOn(Math, 'random').mockReturnValueOnce(0);
    await user.click(screen.getByRole('button', { name: EN['head.example'] }));
    await waitFor(() => expect(page.container.querySelector('.s-progress')).toBeNull(), { timeout: 240_000 });
    expect(document.querySelector('.s-compare .win')?.textContent).toContain(EN['order.fracture']);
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
