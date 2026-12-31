import { describe, it, expect, vi, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { runSolve, type SolveRequest, type SolveResult } from '../lib/solve.ts';
// @ts-expect-error -- plain .mjs server modules, no type declarations
import { encode } from '../../server/json.mjs';
// @ts-expect-error -- plain .mjs server modules, no type declarations
import { keyOf } from '../../server/cacheKey.mjs';
// @ts-expect-error -- plain .mjs server modules, no type declarations
import { shareStore } from '../../server/shares.mjs';

/**
 * A DROPPED PLAN STOPS PRICING THE RECIPE LIBRARY (2026-12-16). Since the server checks no plan (solveServer.mjs
 * `MAX_JOBS` 0), a plan a browser sends is kept unchecked and its cost prices the recipe library (`todayAnswer`).
 * When the next player's browser finds that plan wrong it is dropped for everyone (POST /api/solve/<key>/drop),
 * and the grade must stop showing its cost: it falls back to its saved plan's own (recipePrices.mjs `priceOne`).
 * Until this test, `todayAnswer` remembered the dropped plan's cost for as long as the server ran, so the library
 * card kept the wrong number, and a right plan sent after it was never read either.
 */
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 }] };

const port = 25000 + Math.floor(Math.random() * 1000);
let server: ChildProcess | null = null;
afterAll(() => { server?.kill(); vi.unstubAllGlobals(); });

describe('a plan the next browser finds wrong', () => {
  it('stops pricing its recipe once it is dropped, and the right plan sent after it prices it instead', async () => {
    const solved = runSolve(eng, step1);
    expect(solved.markov).toMatchObject({ feasible: true, bound: 'exact' });
    const right = solved.markov.expectedCost;
    // The saved plan, from older prices: its own cost is what the grade shows when the server has no answer.
    const saved = right * 3;
    const shareDir = mkdtempSync(join(tmpdir(), 'solve-shares-'));
    const share: string = await shareStore(shareDir).put(encode({
      v: 1, craft: 'eyJ2IjoxfQ', asOf: '2026-11-01T06:00:00Z', rates: { divine: 300 },
      stages: [{ req: step1, result: { ...solved, markov: { ...solved.markov, expectedCost: saved } } }],
    }));
    const recipes = join(mkdtempSync(join(tmpdir(), 'recipes-')), 'recipes.json');
    writeFileSync(recipes, JSON.stringify({ recipes: [{ id: 'wand', grades: { t1: { share } } }] }));
    server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, PORT: String(port), MAX_JOBS: '0', SHARE_DIR: shareDir, RECIPES_FILE: recipes, RECIPES_EVERY_MS: '500',
        SOLVE_LIBRARY: mkdtempSync(join(tmpdir(), 'solve-library-')), SOLVE_CACHE: mkdtempSync(join(tmpdir(), 'solve-cache-')),
        SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')) },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    await new Promise((ok) => server!.stdout!.once('data', ok));
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => real(new URL(url, `http://localhost:${port}`), init));
    const { sendPlan } = await import('./serverCache.ts');
    const gradeCost = async (): Promise<number | undefined> =>
      ((await (await real(`http://localhost:${port}/api/recipes`)).json()) as { grades: Record<string, { cost: number }> }).grades['wand/t1']?.cost;
    const until = async (want: number): Promise<number | undefined> => {
      let got = await gradeCost();
      for (let i = 0; i < 60 && !(got !== undefined && Math.abs(got / want - 1) < 1e-9); i++) {
        await new Promise((ok) => setTimeout(ok, 250));
        got = await gradeCost();
      }
      return got;
    };
    const withCost = (cost: number): SolveResult => ({ ...solved, markov: { ...solved.markov, expectedCost: cost } });

    // A wrong plan (its cost halved) is sent and, unchecked, prices the grade.
    const wrong = right / 2;
    expect(await sendPlan(step1, withCost(wrong))).toBe(true);
    expect(await until(wrong)).toBeCloseTo(wrong, 6);

    // The next browser finds it wrong: dropped for everyone. The grade falls back to its saved plan's cost.
    const drop = await (await real(`http://localhost:${port}/api/solve/${keyOf(step1)}/drop`, { method: 'POST' })).json();
    expect(drop).toMatchObject({ dropped: true });
    expect(await until(saved)).toBeCloseTo(saved, 6);

    // The right plan, sent after it: kept, and now the grade's cost.
    expect(await sendPlan(step1, solved)).toBe(true);
    expect(await until(right)).toBeCloseTo(right, 6);
  }, 120_000);
});
