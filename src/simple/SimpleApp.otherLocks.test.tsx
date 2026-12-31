// Fracture first tries the rarest mod first, then every other one it could lock, in the second round (otherLocks.ts,
// 2026-12-27): another lock's plan takes its place only where it is cheaper, and the page keeps, draws and saves one.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { perBasePrice } from '../lib/newBase.ts';
import { runSolve, type SolveRequest, type SolveResult, type SolveProgress } from '../lib/solve.ts';
import type { ItemModInput } from '../lib/engineTypes.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { fromServer } from './serverCache.ts';
import { gunzipSync } from 'node:zlib';

const patch = 'data/patches/0.5.0';
const shipped = loadPrices(patch);
const engine = { data: loadShippedPatch(patch), prices: { ...shipped, currency: { ...shipped.currency, fracturing: 0.01, annul: 0.01, etcher: 5 } } };
const modsOf = (req: SolveRequest): readonly ItemModInput[] => {
  const item = req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : undefined;
  return item ? [...item.prefixes, ...item.suffixes] : [];
};
const lockOf = (req: SolveRequest): string | undefined => modsOf(req).find((m) => m.fractured)?.modId;
/** The mods locked, in the order the page asked them: the rarest is the first. */
const locks: string[] = [];
/** What the steps of a lock after the first cost, against its own answer. */
let others = 1;
/** New white bases the steps of a lock after the first go through; undefined: as solved. */
let otherBases: number | undefined;
/** Every answer cut or raised: the splits dear, the first lock's steps as they are, the others' by `others`. */
const priced = (req: SolveRequest, r: SolveResult): SolveResult => {
  const lock = lockOf(req);
  if (lock && !locks.includes(lock)) locks.push(lock);
  const roll = req.kind === 'lab' && !('item' in req.from) && req.effort?.fractureOrb === false;
  const k = roll ? 0.01 : !lock ? 20 : lock === locks[0] ? 0.1 : others;
  const routes = r.markov.routes ? { ...r.markov.routes, value: r.markov.routes.value.map((v) => v * k) } : undefined;
  const bases = lock && lock !== locks[0] && otherBases !== undefined && r.markov.replay
    ? { replay: { ...r.markov.replay, movesPerCraft: { ...r.markov.replay.movesPerCraft, restart: otherBases } } } : {};
  // Its start overs pay each new base's quality, as a solved step's do (newBase.ts).
  const paid = 'replay' in bases ? otherBases! * perBasePrice(req, engine.prices.currency) : 0;
  return { ...r, markov: { ...r.markov, expectedCost: r.markov.expectedCost * k + paid, ...(routes ? { routes } : {}), ...bases } };
};
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
vi.mock('./serverCache.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./serverCache.ts')>()),
  remember: () => Promise.resolve(),
}));
function fakeSolve(req: SolveRequest, onProgress?: (p: SolveProgress) => void) {
  const promise = new Promise<SolveResult>((ok, no) => {
    setTimeout(() => {
      try {
        // A step 2 able to start over is answered infeasible, to be quick.
        const again = req.kind === 'lab' && req.rebuyable === true && modsOf(req).length > 1;
        const r = priced(req, runSolve(engine, again ? { ...req, rebuyable: false } : req, onProgress));
        ok(again ? { ...r, markov: { ...r.markov, feasible: false, expectedCost: Infinity } } : r);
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

/** The caster wand example worked out to its end, then shared: the mods locked in the plan it saves. */
async function sharedLocks(): Promise<{ zeros: number; locked: Set<string | undefined> }> {
  locks.length = 0;
  localStorage.clear();
  Element.prototype.scrollIntoView = () => undefined;
  let saved = '';
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (url !== '/api/share') return Promise.reject(new TypeError('offline'));
    saved = typeof init?.body === 'string' ? init.body : init?.body instanceof ArrayBuffer ? gunzipSync(Buffer.from(init.body)).toString('utf8') : '';
    return Promise.resolve(new Response('{"id":"AbCdEfGhIjKlMnOpQrStUv"}', { status: 200 }));
  }));
  vi.stubGlobal('prompt', vi.fn());
  const page = render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
  const user = userEvent.setup();
  vi.spyOn(Math, 'random').mockReturnValueOnce(0);
  await user.click(screen.getByRole('button', { name: EN['head.example'] }));
  await waitFor(() => expect(page.container.querySelector('.s-progress')).toBeNull(), { timeout: 240_000 });
  expect(document.querySelector('.s-compare .win')?.textContent).toContain(EN['order.fracture']);
  expect(document.body.textContent).not.toContain(EN['res.checkLocks']);
  await user.click(page.container.querySelector<HTMLButtonElement>('.s-share button')!);
  await waitFor(() => expect(saved).not.toBe(''));
  const { stages } = fromServer(saved) as { stages: { req: SolveRequest; zero?: unknown }[] };
  return { zeros: stages.filter((s) => s.zero).length, locked: new Set(stages.map((s) => lockOf(s.req)).filter(Boolean)) };
}

describe('fracture first, every mod it could lock', () => {
  it('shows and saves another mod\'s lock where its plan is cheaper than the rarest mod\'s', async () => {
    others = 0.001;
    const { zeros, locked } = await sharedLocks();
    expect(locks.length).toBeGreaterThan(1);
    expect(zeros).toBe(1);
    expect(locked.size).toBe(1);
    expect(locked.has(locks[0])).toBe(false);
  }, 300_000);

  it('keeps the rarest mod\'s where every other lock is dearer', async () => {
    others = 5;
    const { zeros, locked } = await sharedLocks();
    expect(locks.length).toBeGreaterThan(1);
    expect(zeros).toBe(1);
    expect([...locked]).toEqual([locks[0]]);
  }, 300_000);

  // The two were compared by their moves alone: the lock kept could go through so many bases that raising them all to 20%
  // quality made it the dearer (2026-12-30).
  it('keeps the rarest mod\'s where the others are cheaper only until their bases\' quality is counted', async () => {
    others = 0.001;
    otherBases = 100_000;
    const { locked } = await sharedLocks();
    otherBases = undefined;
    expect(locks.length).toBeGreaterThan(1);
    expect([...locked]).toEqual([locks[0]]);
  }, 300_000);
});
