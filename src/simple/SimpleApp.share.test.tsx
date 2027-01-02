// The plan while the search still runs, here its second round (restartStep.ts): its steps are held back (HeldPlan.tsx,
// the maintainer's call 2026-12-11), sharing waits, and Stop shows the best plan so far, said to be not final. On a big
// craft the second round runs for a long time (a white Quarterstaff with seven T1 mods, 2026-11-21).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { runSolve, type SolveRequest, type SolveResult, type SolveProgress } from '../lib/solve.ts';
import { SolveCancelled } from '../lib/engineClient.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));

/** Steps from a white base show a preview, then never finish (as while the Fracturing Orb is still weighed). */
let previewsHang = false;
let previewsShown = 0;
/** The first round is solved for real; a step 2 able to start over (the second round) never finishes. */
function fakeSolve(req: SolveRequest, onProgress?: (p: SolveProgress) => void, onPreview?: (r: SolveResult) => void) {
  let cancel = (): void => undefined;
  const promise = new Promise<SolveResult>((ok, no) => {
    cancel = () => no(new SolveCancelled());
    if (req.kind === 'lab' && req.rebuyable) { onProgress?.({ phase: 'solve', fraction: 0.996 }); return; }
    // After the steps with no preview: once one shows, it runs alone (parallel.ts), and here it never ends.
    if (previewsHang && onPreview && req.kind === 'lab') {
      setTimeout(() => { previewsShown++; onPreview?.({ ...runSolve(engine, req), preview: true }); onProgress?.({ phase: 'solve', fraction: 0.5 }); }, 5_000);
      return;
    }
    setTimeout(() => { try { ok(runSolve(engine, req, onProgress, onPreview)); } catch (e) { no(e instanceof Error ? e : new Error(String(e))); } }, 0);
  });
  return { promise, cancel: () => cancel() };
}
vi.mock('../lib/engineClient.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engineClient.ts')>()),
  solve: (req: SolveRequest, p?: (p: SolveProgress) => void, v?: (r: SolveResult) => void) => fakeSolve(req, p, v),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); previewsHang = false; });

describe('the plan while the search still runs (the second round here)', () => {
  // First: the tab keeps every finished step (serverCache.ts `remember`), so after the next test this one would
  // find its steps already solved and never see a preview.
  it('Stop while a step shows only its preview keeps that plan, steps and all', async () => {
    localStorage.clear();
    previewsHang = true;
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    Element.prototype.scrollIntoView = () => undefined;
    const view = render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
    const user = userEvent.setup();
    vi.spyOn(Math, 'random').mockReturnValueOnce(0);
    await user.click(screen.getByRole('button', { name: EN['head.example'] }));
    await waitFor(() => expect(document.body.textContent).toContain(EN['total.labelSoFar']), { timeout: 240_000 });
    expect(view.container.querySelector('.s-journey')).toBeNull();
    // A step on screen is only a preview (not one this tab or the server already had).
    expect(previewsShown).toBeGreaterThan(0);
    await user.click(screen.getAllByRole('button', { name: EN['held.stop'] })[0]!);
    await waitFor(() => expect(view.container.querySelector('.s-progress')).toBeNull(), { timeout: 60_000 });
    // The plan the player stopped on is still there, with its steps to follow.
    expect(view.container.querySelector('.s-journey')).not.toBeNull();
    expect(document.body.textContent).toContain(EN['total.stopped']);
  }, 300_000);
  it('holds the steps back, waits to share, and Stop shows the best plan so far as not final', async () => {
    localStorage.clear();
    // The server: nothing cached, and a plan it will not keep (as when it refused one over its step cap).
    vi.stubGlobal('fetch', vi.fn((url: string) => (url === '/api/share'
      ? Promise.resolve(new Response('{"status":"error"}', { status: 400 }))
      : Promise.reject(new TypeError('offline')))));
    vi.stubGlobal('prompt', vi.fn());
    Element.prototype.scrollIntoView = () => undefined; // jsdom has none
    const view = render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
    const user = userEvent.setup();
    // "Try an example" picks one at random; the caster wand is the first (EXAMPLES[0]).
    vi.spyOn(Math, 'random').mockReturnValueOnce(0);
    const wand = screen.getByRole('button', { name: EN['head.example'] });
    await user.click(wand);
    // Round one is back; round two runs on (its steps at 99.6% of their bars).
    await waitFor(() => expect(document.body.textContent).toContain(EN['res.checkRestart']), { timeout: 240_000 });
    // The price shows as the best so far; the steps are held back, and nothing lets the player start on them.
    expect(document.body.textContent).toContain(EN['total.labelSoFar']);
    expect(screen.getByRole('heading', { name: EN['held.calc'] })).toBeTruthy();
    expect(document.body.textContent).toContain(EN['held.title']);
    expect(document.body.textContent).toContain(EN['held.keepTitle']);
    expect(view.container.querySelector('.s-journey')).toBeNull();
    expect(screen.queryByRole('button', { name: EN['total.start'] })).toBeNull();
    expect(screen.getByRole('button', { name: EN['total.startWait'] })).toHaveProperty('disabled', true);
    const share = view.container.querySelector<HTMLButtonElement>('.s-share button')!;
    expect(share.disabled).toBe(true);
    expect(share.textContent).toBe(EN['share.wait']);
    // Stop takes the plan as it stands: the steps show, the price says it is the best found before the stop.
    await user.click(screen.getAllByRole('button', { name: EN['held.stop'] })[0]!);
    await waitFor(() => expect(view.container.querySelector('.s-journey')).not.toBeNull());
    expect(screen.queryByRole('heading', { name: EN['held.calc'] })).toBeNull();
    expect(document.body.textContent).not.toContain(EN['held.keepTitle']);
    expect(document.body.textContent).toContain(EN['total.stopped']);
    expect(document.body.textContent).not.toContain(EN['total.labelSoFar']);
    expect(screen.getByRole('button', { name: EN['total.start'] })).toBeTruthy();
    // Its link carries the craft, not this plan as if it were the final one.
    await user.click(view.container.querySelector<HTMLButtonElement>('.s-share button')!);
    await waitFor(() => expect(view.container.querySelector('.s-share button')?.textContent).toBe(EN['share.craft']));
  }, 300_000);
});
