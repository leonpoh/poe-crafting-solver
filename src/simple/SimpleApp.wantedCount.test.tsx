// The plan's heading counts the mods the finished item is wanted to hold ("2 wanted mods"). It counted the rows of the
// craft form instead, so a group of interchangeable mods counted every member: one prefix and "any 1 of these 3"
// suffixes read "4 wanted mods", while the plan's own step cards (and the item) hold two ("2 of 2 wanted mods").
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { runSolve, type SolveRequest, type SolveResult, type SolveProgress } from '../lib/solve.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { encodeCraft, SHARE_PARAM, type SharedCraft, type SharedTarget } from './share.ts';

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
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

// The lowest tier of each (a share link clamps 99 to the mod's own worst tier): a quick solve.
const craft = (targets: SharedTarget[]): SharedCraft => ({
  startMode: 'white', baseId: 'Rings', level: 82, startText: '', targets, runes: [],
  baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false,
});

/** The plan's heading facts, once the plan is drawn. */
async function headText(c: SharedCraft): Promise<string> {
  localStorage.clear();
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
  window.history.replaceState(null, '', `/?${SHARE_PARAM}=${encodeCraft(c)}`);
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
  await userEvent.setup().click(await screen.findByRole('button', { name: EN['run.go'] }));
  const fact = await screen.findByText(/^\d+ wanted mods?$/, undefined, { timeout: 120_000 });
  return fact.textContent ?? '';
}

describe('the plan heading’s count of wanted mods', () => {
  it('counts a group of interchangeable mods by how many of them the item needs', async () => {
    expect(await headText(craft([
      { modId: 'Rings/IncreasedLife', tierDisplay: 99 },
      { modId: 'Rings/FireResistance', tierDisplay: 99, slot: 1, need: 1 },
      { modId: 'Rings/ColdResistance', tierDisplay: 99, slot: 1, need: 1 },
      { modId: 'Rings/LightningResistance', tierDisplay: 99, slot: 1, need: 1 },
    ]))).toBe('2 wanted mods');
  }, 300_000);

  it('a group needing two of three is two', async () => {
    expect(await headText(craft([
      { modId: 'Rings/FireResistance', tierDisplay: 99, slot: 1, need: 2 },
      { modId: 'Rings/ColdResistance', tierDisplay: 99, slot: 1, need: 2 },
      { modId: 'Rings/LightningResistance', tierDisplay: 99, slot: 1, need: 2 },
    ]))).toBe('2 wanted mods');
  }, 300_000);
});
