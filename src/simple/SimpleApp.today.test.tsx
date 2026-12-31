// A saved plan the recipe library opens (`&today=1`, sharePlan.ts TODAY_PARAM): every step is asked of the server
// first, and when it answers them all the plan is shown at today's prices with nothing solved in this browser; when
// it answers only some, the saved plan is shown exactly as it was, with its date. The maintainer's call, 2026-11-24.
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
import { pack } from '../lib/pack.ts';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
// This tab keeps nothing it solves (so the second render can only be answered by the server or the saved plan).
vi.mock('./serverCache.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./serverCache.ts')>()),
  remember: () => Promise.resolve(),
}));

/** Every solve this browser starts, with its answer. A step 2 able to start over (round two) is answered infeasible. */
const solved: { req: SolveRequest; result: SolveResult }[] = [];
function fakeSolve(req: SolveRequest, onProgress?: (p: SolveProgress) => void) {
  const promise = new Promise<SolveResult>((ok, no) => {
    setTimeout(() => {
      try {
        if (req.kind === 'lab' && req.rebuyable) {
          const r = runSolve(engine, { ...req, rebuyable: false });
          ok({ ...r, markov: { ...r.markov, feasible: false, expectedCost: Infinity } });
          return;
        }
        const result = runSolve(engine, req, onProgress);
        solved.push({ req, result });
        ok(result);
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

describe('a recipe grade opened from the library', () => {
  it('shows every step at today\'s prices from the server, solving nothing; or the saved plan when a step is missing', async () => {
    localStorage.clear();
    Element.prototype.scrollIntoView = () => undefined;
    const firstFetch = vi.fn((_url: string, _init?: RequestInit) => Promise.reject(new TypeError('offline')));
    vi.stubGlobal('fetch', firstFetch);
    // A first player works the craft out (the Wand example), and saves it.
    const first = render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
    // "Try an example" picks one at random; the caster wand is the first (EXAMPLES[0]).
    vi.spyOn(Math, 'random').mockReturnValueOnce(0);
    const wand = screen.getByRole('button', { name: EN['head.example'] });
    await userEvent.setup().click(wand);
    await waitFor(() => expect(first.container.querySelector('.s-progress')).toBeNull(), { timeout: 240_000 });
    expect(first.container.querySelector('.s-results')).not.toBeNull();
    const craft = localStorage.getItem(CRAFT_KEY)!;
    // Worked out from a white base: the craft library is told, with its steps (libraryData.ts reportSeen).
    const seen = firstFetch.mock.calls.filter(([url]) => url === '/api/library/seen');
    expect(seen).toHaveLength(1);
    const told = JSON.parse(seen[0]![1]!.body as string) as { craft: string; reqs: SolveRequest[] };
    expect(told.craft).toBe(craft);
    expect(told.reqs.length).toBeGreaterThan(1);
    // The plan's own steps: from the white base, or from a Rare holding only wanted mods. The page's other solves on
    // a plan shown (the "Fracture here?" checks, a fractured lock; solves from an item a step can end on, junk
    // included) are not steps of it, and run whether the plan came from the server or not.
    const wanted = (req: SolveRequest): boolean => req.kind === 'lab' ? !('item' in req.from)
      : [...req.item.prefixes, ...req.item.suffixes].every((m) => !m.fractured && req.targets.some((t) => t.modId === m.modId));
    const steps = new Set(solved.filter((s) => wanted(s.req)).map((s) => stageKey(s.req)));
    expect(steps.size).toBeGreaterThan(1);
    const stepsSolved = (): number => solved.filter((s) => steps.has(stageKey(s.req))).length;
    const plan = toServerWhole({ v: 1, craft, asOf: '2026-11-01', rates: { divine: 300 }, stages: solved.map((s) => ({ req: s.req, result: s.result })) });
    cleanup();

    /** Open the grade as the library does; the server answers the steps `served` names. */
    const open = async (served: (req: SolveRequest) => boolean, shared = plan) => {
      solved.length = 0;
      localStorage.clear();
      window.history.replaceState(null, '', `/?c=${craft}&p=${ID}&today=1`);
      const answers = new Map<string, unknown>();
      vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
        if (url === `/api/share/${ID}`) return json(shared);
        if (url === '/api/solve/peek') {
          const req = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as SolveRequest;
          const step = JSON.parse(plan).stages.find((s: { req: SolveRequest }) => stageKey(s.req) === stageKey(req));
          if (step && served(req)) {
            answers.set('/api/solve/k/answer', step.result);
            return json(`{"key":"k","status":"done","bound":"exact","bytes":1000,"answer":"/api/solve/k/answer"}`);
          }
          return json('{"key":"k","status":"unknown"}');
        }
        // The answer a look-up points at, packed as the server sends it (src/lib/pack.ts).
        if (answers.has(url)) return Promise.resolve(new Response(pack(fromServer(JSON.stringify(answers.get(url)))) as BlobPart, { status: 200 }));
        return Promise.reject(new TypeError('offline'));
      }));
      const view = render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
      await waitFor(() => expect(view.container.querySelector('.s-results')).not.toBeNull(), { timeout: 60_000 });
      await waitFor(() => expect(view.container.querySelector('.s-progress')).toBeNull(), { timeout: 60_000 });
      return view;
    };

    // One step not served (first: what the server serves is then kept in this tab): the saved plan exactly as saved, with its date, and still nothing solved here.
    await open((req) => req.kind !== 'item');
    expect(stepsSolved()).toBe(0);
    expect(document.body.textContent).toContain('This is a shared plan, exactly as a player’s browser worked it out with prices from 2026-11-01.');
    cleanup();

    // Every step served: today's answers, nothing solved here, and no "shared plan, prices from …" note.
    // A plan of today's patch: no old-patch note.
    await open(() => true, JSON.stringify({ ...JSON.parse(plan), patch: '1.0' }));
    expect(stepsSolved()).toBe(0);
    expect(document.body.textContent).toContain(EN['source.cached']);
    expect(document.body.textContent).not.toContain('This is a shared plan');
    expect(document.body.textContent).not.toContain('worked out on game patch');
    cleanup();

    // A plan kept from an older game patch is shown, and says so: one with no patch is of 0.5.0, from before plans
    // carried one.
    await open((req) => req.kind !== 'item', JSON.stringify({ ...JSON.parse(plan), patch: '0.4.0' }));
    expect(document.body.textContent).toContain(EN['open.oldPatch']!.replace('{patch}', '0.4.0').replace('{now}', '1.0'));
    cleanup();
    await open((req) => req.kind !== 'item');
    expect(document.body.textContent).toContain(EN['open.oldPatch']!.replace('{patch}', '0.5.0').replace('{now}', '1.0'));
  }, 300_000);
});
