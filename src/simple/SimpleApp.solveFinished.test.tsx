// Players couldn't tell when the solve had finished (2026-12-09): the bar by the button vanished and nothing said so.
// A run that takes 5 s or more now ends with a chime (doneSound.ts), once its final plan is on screen; a quick one
// (a saved plan, a cached step) and a stopped one stay quiet.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { runSolve, type SolveRequest, type SolveResult, type SolveProgress } from '../lib/solve.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { encodeCraft, SHARE_PARAM, type SharedCraft } from './share.ts';
import { fakeAudio } from '../test/fakeAudio.ts';
import { clock } from './doneSound.ts';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
function fakeSolve(req: SolveRequest, onProgress?: (p: SolveProgress) => void) {
  const promise = new Promise<SolveResult>((ok, no) => {
    setTimeout(() => {
      try { ok(runSolve(engine, req, onProgress)); } catch (e) { no(e instanceof Error ? e : new Error(String(e))); }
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
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const craft: SharedCraft = {
  startMode: 'white', baseId: 'Gloves_dex', level: 82, startText: '', targets: [{ modId: 'Gloves_dex/IncreasedLife', tierDisplay: 2 }], runes: [],
  baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: true,
};

async function solveOnce(times: number[]): Promise<void> {
  localStorage.clear();
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
  // The run's start, then its end, read off the run's clock.
  let call = 0;
  vi.spyOn(clock, 'now').mockImplementation(() => times[Math.min(call++, times.length - 1)]!);
  window.history.replaceState(null, '', `/?${SHARE_PARAM}=${encodeCraft(craft)}`);
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
  await userEvent.setup().click(await screen.findByRole('button', { name: EN['run.go'] }));
  await screen.findByText(EN['total.label']!, undefined, { timeout: 120_000 });
  await waitFor(() => expect(screen.getByRole('button', { name: EN['run.go'] })).toBeInTheDocument(), { timeout: 120_000 });
}

describe('a sound when the craft is worked out', () => {
  it('chimes once a long run is over, with its final plan on screen', async () => {
    const heard = fakeAudio();
    await solveOnce([0, 60_000]);
    await waitFor(() => expect(heard.notes).toHaveLength(2));
  }, 300_000);

  it('stays quiet after a quick run', async () => {
    const heard = fakeAudio();
    await solveOnce([0, 1_000]);
    await new Promise((r) => setTimeout(r, 200));
    expect(heard.notes).toHaveLength(0);
  }, 300_000);
});
