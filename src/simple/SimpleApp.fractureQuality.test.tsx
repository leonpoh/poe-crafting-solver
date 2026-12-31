// A fracture-first plan (fractureFirst.ts) on a Breach Ring: step 0 rolls the mod to lock under the base's own quality
// cap (40%, engine quality.ts `maxQualityOf`), as every other step does. Until 2026-12-24 step 0 was asked without it,
// so its catalysts stopped at 20% and the whole plan read dearer than it is.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { waitFor, cleanup } from '@testing-library/react';
import type * as EngineModule from '../lib/engine.ts';
import type * as ClientModule from '../lib/engineClient.ts';
import type * as CacheModule from './serverCache.ts';
import { runSolve, type SolveRequest, type SolveResult, type SolveProgress } from '../lib/solve.ts';
import { openPage, withPrices } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

// The orbs fracture first spends, priced low, so the way is always worth working out.
const engine = withPrices({ fracturing: 0.01, annul: 0.01 });
const solved: SolveRequest[] = [];
/** Step 0's rolls: from a white base, with the Fracturing Orb kept out of the roll itself. */
const isRoll = (r: SolveRequest): boolean => r.kind === 'lab' && !('item' in r.from) && r.effort?.fractureOrb === false;
function fakeSolve(req: SolveRequest, onProgress?: (p: SolveProgress) => void) {
  const promise = new Promise<SolveResult>((ok, no) => {
    setTimeout(() => {
      solved.push(req);
      // Step 0's rolls come first and are the ones read here: the plan's other steps are left unanswered (a minute's work).
      if (!isRoll(req)) return;
      try { ok(runSolve(engine, req, onProgress)); } catch (e) { no(e instanceof Error ? e : new Error(String(e))); }
    }, 0);
  });
  return { promise, cancel: () => undefined };
}
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof EngineModule>()), loadEngine: () => Promise.resolve(engine) }));
vi.mock('../lib/engineClient.ts', async (orig) => ({
  ...(await orig<typeof ClientModule>()),
  solve: (req: SolveRequest, p?: (p: SolveProgress) => void) => fakeSolve(req, p),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));
// Nothing kept from one test to the next: every roll is solved, and seen here.
vi.mock('./serverCache.ts', async (orig) => ({ ...(await orig<typeof CacheModule>()), remember: () => Promise.resolve() }));
afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); });

/** What the page asks for a Tier 5 Life and Fire Resistance ring on this base, up to the first step after step 0. */
async function requestsFor(baseName: string): Promise<SolveRequest[]> {
  solved.length = 0;
  const code = encodeCraft({
    startMode: 'white', baseId: 'Rings', baseName, level: 82, startText: '',
    targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 5 }, { modId: 'Rings/FireResistance', tierDisplay: 5 }], runes: [],
    baseDiv: '0.001', budgetDiv: '', spare: false, split: 'auto', fracture: true, whittle: false,
  });
  await openPage(`/?${SHARE_PARAM}=${code}`);
  await waitFor(() => expect(solved.some((r) => !isRoll(r))).toBe(true), { timeout: 60_000 });
  return [...solved];
}

describe('fracture first on a base with its own quality cap', () => {
  it('rolls step 0 at a Breach Ring\'s 40%, like every other step', async () => {
    const reqs = await requestsFor('Breach Ring');
    // The two mods alone, then the dearer one, ending beside any three others (one roll since 2026-12-30, where each split of the three was its own).
    expect(reqs.filter(isRoll)).toHaveLength(3);
    expect(reqs.map((r) => r.maxQuality)).toEqual(reqs.map(() => 40));
  }, 120_000);

  it('asks an ordinary ring\'s step 0 as before, with no cap named', async () => {
    const reqs = await requestsFor('Ruby Ring');
    expect(reqs.filter(isRoll)).toHaveLength(3);
    for (const r of reqs) expect(r).not.toHaveProperty('maxQuality');
  }, 120_000);
});
