// The craft form's extra options (orbOptions.ts, the maintainer's call 2026-12-16): the Fracturing Orb with the
// Forgemarks, and the Omen of Whittling, each weighed only when the player turns it on. Off for a new craft; a craft
// saved before the options existed opens with both on, as it was solved. Left out, they travel as excluded
// currencies on every step's request (part of the answer's key, so a plan without them is never served for one
// with them), and fracture first, which plays a Fracturing Orb, is not tried.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { CRAFT_KEY, encodeCraft, type SharedCraft } from './share.ts';
import { FRACTURE_KEYS } from './orbOptions.ts';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
/** Every solve the page starts; none ever answers (only the requests are read). */
const asked: SolveRequest[] = [];
function fakeSolve(req: SolveRequest) {
  asked.push(req);
  return { promise: new Promise<SolveResult>(() => undefined), cancel: () => undefined };
}
vi.mock('../lib/engineClient.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engineClient.ts')>()),
  solve: (req: SolveRequest) => fakeSolve(req),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); window.history.replaceState(null, '', '/'); });

// A prefix and a suffix, so "Try both orders" would also weigh fracture first.
const craft = (o: Partial<SharedCraft>): SharedCraft => ({
  startMode: 'white', baseId: 'Boots_dex_int', level: 82, startText: '', runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto',
  targets: [{ modId: 'Boots_dex_int/MovementVelocity', tierDisplay: 2 }, { modId: 'Boots_dex_int/FireResistance', tierDisplay: 2 }],
  fracture: false, whittle: false, ...o,
});
/** A craft as saved before 2026-12-16: no options in it. */
const legacy = (): string => {
  const wire = JSON.parse(Buffer.from(encodeCraft(craft({})), 'base64url').toString()) as Record<string, unknown>;
  delete wire.fr; delete wire.wh;
  return Buffer.from(JSON.stringify(wire)).toString('base64url');
};

async function open(stored: string | null): Promise<void> {
  asked.length = 0;
  localStorage.clear();
  if (stored) localStorage.setItem(CRAFT_KEY, stored);
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
}
const radio = (group: 's3.fracture' | 's3.whittle', name: string): HTMLElement =>
  within(screen.getByRole('radiogroup', { name: EN[group] })).getByRole('radio', { name });
async function run(): Promise<void> {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: EN['run.go'] }));
  const start = screen.queryByRole('button', { name: EN['run.bigStart'] });
  if (start) await user.click(start);
  await waitFor(() => expect(asked.length).toBeGreaterThan(0), { timeout: 30_000 });
}
const excludes = (req: SolveRequest, key: string): boolean => (req.excluded ?? []).includes(key);

describe('the Fracturing Orb, Forgemarks and Omen of Whittling as options', () => {
  it('starts with both left out on a first visit', async () => {
    await open(null);
    expect(radio('s3.fracture', EN['s3.leaveOut']!).getAttribute('aria-checked')).toBe('true');
    expect(radio('s3.whittle', EN['s3.leaveOut']!).getAttribute('aria-checked')).toBe('true');
  }, 60_000);

  it('left out, every step excludes them and fracture first is not tried', async () => {
    await open(encodeCraft(craft({})));
    await run();
    await new Promise((r) => setTimeout(r, 200));
    for (const req of asked) {
      for (const k of FRACTURE_KEYS) expect(excludes(req, k)).toBe(true);
      expect(excludes(req, 'OmenofWhittling')).toBe(true);
      // Fracture first's roll is the one lab solve without the orb's effort: never started.
      expect(req.effort?.fractureOrb === false && req.kind === 'lab' && !('item' in req.from)).toBe(false);
    }
  }, 60_000);

  it('turned on, every step weighs the Forgemarks and the omen, and none from a white base the Fracturing Orb', async () => {
    await open(encodeCraft(craft({})));
    const user = userEvent.setup();
    await user.click(radio('s3.fracture', EN['s3.weighThem']!));
    await user.click(radio('s3.whittle', EN['s3.weighIt']!));
    await run();
    const [orb, ...marks] = FRACTURE_KEYS;
    for (const req of asked) {
      for (const k of marks) expect(excludes(req, k)).toBe(false);
      // An item with the mod drops or is bought: a white base is never the one to fracture (StartChoice.tsx).
      expect(excludes(req, orb)).toBe(true);
      expect(excludes(req, 'OmenofWhittling')).toBe(false);
    }
  }, 60_000);

  it('a craft saved before the options existed opens with both weighed, as it was solved', async () => {
    await open(legacy());
    expect(radio('s3.fracture', EN['s3.weighThem']!).getAttribute('aria-checked')).toBe('true');
    expect(radio('s3.whittle', EN['s3.weighIt']!).getAttribute('aria-checked')).toBe('true');
  }, 60_000);
});
