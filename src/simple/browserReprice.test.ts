import { describe, it, expect, vi, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { runSolve, type SolveRequest, type SolveResult } from '../lib/solve.ts';
import { checkAnswer, recostAnswer } from '../lib/checkAnswer.ts';

/**
 * NO PLAN CHECKS ON THE SERVER (2026-12-16, the maintainer's call: its checkers ran the 4 GB machine out of memory).
 * The solve server runs as it ships (MAX_JOBS unset: no checker), so every plan a browser sends is kept as sent and
 * the next browser checks it. After a price refresh the next browser RE-COSTS the old plan ("at most", shown at once)
 * and RE-PRICES it in the background from its own moves (serverCache.ts `repriceHere`): the answer must be today's
 * optimum, the same cost a fresh solve at today's prices reaches, and it goes up so the player after gets it exact.
 * Driven at the level of the page's cache code against the real solve server, as secondPlayer.test.ts is.
 */
const today = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const older = {
  ...today,
  prices: { ...today.prices, currency: Object.fromEntries(Object.entries(today.prices.currency).map(([k, v], i) => [k, typeof v === 'number' ? v * (0.3 + (i % 7) * 0.5) : v])) },
};
const effort = { maxMillis: 120_000, maxNodes: 100, maxSweeps: 10_000_000 };
const prefix = { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 8 };
const suffix = { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 8 };
const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [prefix], runes: [], playOut: true, effort, spare: { prefixes: 2, suffixes: 3 } };
const step2: SolveRequest = {
  kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [prefix], suffixes: [] },
  targets: [prefix, suffix], runes: [], playOut: true, effort,
};

const port = 24000 + Math.floor(Math.random() * 1000);
const library = mkdtempSync(join(tmpdir(), 'solve-library-'));
const cache = mkdtempSync(join(tmpdir(), 'solve-cache-'));
let server: ChildProcess | null = null;
afterAll(() => { server?.kill(); vi.unstubAllGlobals(); });

const fresh = async (): Promise<typeof import('./serverCache.ts')> => {
  vi.resetModules();
  const tab = await import('./serverCache.ts');
  tab.useShelfForTests((await import('./solveDisk.ts')).solveDisk(null, JSON.stringify, () => true));
  return tab;
};

describe('a plan solved at older prices, opened after a price refresh, with no checker on the server', () => {
  it('is shown re-costed at once, re-priced to today\'s optimum in the background, and sent up for the next player', async () => {
    const env: Record<string, string | undefined> = { ...process.env, PORT: String(port), SOLVE_LIBRARY: library, SOLVE_CACHE: cache, SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')) };
    delete env.MAX_JOBS;
    delete env.SOLVE_UNCHECKED_MIN_STATES;
    const started = spawn(process.execPath, ['server/solveServer.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
    server = started;
    await new Promise((ok) => started.stdout.once('data', ok));
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => real(new URL(url, `http://localhost:${port}`), init));

    const notes: { carry?: { endings?: unknown[]; values?: unknown[] }; goals?: unknown[] }[] = [];
    for (const req of [step1, step2]) {
      // The first player, before the refresh: solved at the older prices and sent up, kept unchecked whatever its size.
      const then = runSolve(older, req);
      // Today's optimum, proved: the policy solver, which the re-price is (the page's default value iteration settles
      // within its tolerance of it, a little above: 8.4847 against 8.4799 on step 1, 2026-12-16).
      const now = runSolve(today, { ...req, effort: { ...effort, solver: 'policy' } });
      const page = runSolve(today, req);
      expect(then.markov).toMatchObject({ feasible: true, bound: 'exact' });
      expect(Math.abs(then.markov.expectedCost / now.markov.expectedCost - 1)).toBeGreaterThan(1e-3);
      const first = await fresh();
      expect(await first.sendPlan(req, then)).toBe(true);
      // The price refresh: the fast cache forgets it, and the kept plan is at an older sheet.
      for (const f of readdirSync(join(cache, 'answers'))) rmSync(join(cache, 'answers', f), { force: true });
      for (const f of readdirSync(join(library, 'unchecked')).filter((x) => x.endsWith('.prices'))) writeFileSync(join(library, 'unchecked', f), 'an older sheet');

      // The second player: re-costs it at today's prices and is shown that, an upper bound, at once.
      const second = await fresh();
      const asked: boolean[] = [];
      second.useCheckerForTests((r, a, recost) => { asked.push(recost === true); return Promise.resolve((recost ? recostAnswer : checkAnswer)(today, r, a)); });
      const repriced: SolveResult[] = [];
      second.useRepricerForTests(() => ({
        solve: (r: SolveRequest) => ({ promise: Promise.resolve(runSolve(today, r)).then((x) => { repriced.push(x); return x; }) }),
        dispose: () => undefined,
      }));
      const shown = await second.lookUp(req, 5_000);
      expect(asked).toEqual([true]);
      expect(shown?.result.markov.bound).toBe('upper');
      // Meanwhile, re-priced from the old plan's own moves: today's optimum, exact (to the policy solver's own
      // tolerance: 1312.2465 against 1312.2428 on step 2, 2026-12-16, the same re-price the server ran until then),
      // and never dearer than the page's own solve would be.
      await second.repricesSettled();
      expect(repriced).toHaveLength(1);
      expect(repriced[0]!.markov).toMatchObject({ feasible: true, bound: 'exact' });
      expect(Math.abs(repriced[0]!.markov.expectedCost / now.markov.expectedCost - 1)).toBeLessThan(1e-5);
      expect(repriced[0]!.markov.expectedCost).toBeLessThanOrEqual(page.markov.expectedCost * (1 + 1e-5));
      // Kept in this browser: the next look-up here is the exact answer.
      expect((await second.lookUp(req, 5_000))?.result.markov.bound).toBe('exact');

      // The third player: handed the re-priced plan at today's prices, checked (not re-costed), exact.
      const third = await fresh();
      const asked3: boolean[] = [];
      third.useCheckerForTests((r, a, recost) => { asked3.push(recost === true); return Promise.resolve((recost ? recostAnswer : checkAnswer)(today, r, a)); });
      const got = await third.lookUp(req, 5_000);
      expect(asked3).toEqual([false]);
      expect(got?.here).toBe(false);
      expect(got!.result.markov.bound).toBe('exact');
      expect(got!.result.markov.expectedCost).toBe(repriced[0]!.markov.expectedCost);
      const kept = readdirSync(join(cache, 'answers')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(cache, 'answers', f), 'utf8')));
      expect(kept).toHaveLength(1);
      expect(kept[0]).toMatchObject({ unchecked: true, bound: 'exact' });
      expect(kept[0].reprice).toBeUndefined();
      notes.push(kept[0]);
    }
    // The note the browsers sent beside each plan, which the recipe library's costs read: a step 1 from a white base
    // carries its endings, a step 2 from an item its values.
    expect(notes.some((n) => Array.isArray(n.carry?.endings) && n.carry.endings.length > 0)).toBe(true);
    expect(notes.some((n) => Array.isArray(n.carry?.values) && n.carry.values.length > 0)).toBe(true);
    expect(notes.every((n) => Array.isArray(n.goals) && n.goals.length > 0)).toBe(true);
  }, 600_000);
});
