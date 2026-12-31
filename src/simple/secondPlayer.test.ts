import { describe, it, expect, vi, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';

/**
 * THE SECOND PLAYER (2026-11-24). One player's browser solves a split craft — step 1 from a white base, step 2
 * from the Rare step 1 made, a HELD step — and sends both plans up (`sendPlan`). A second player opens the same
 * craft in a fresh browser: nothing in the tab's memory, nothing on its disk. Every step, step 2 included, must
 * come from the server (`lookUp` answers `here: false`), so the page starts no solve of its own: SimpleApp.tsx
 * solves only the steps `lookUp` left empty.
 *
 * Driven at the level of the page's own cache code (serverCache.ts) against the real solve server
 * (server/solveServer.mjs, as it ships since 2026-12-16: no checker, every plan checked by the next browser), with no browser: fetch's relative URLs are pointed at it.
 * Until 2026-11-24 step 2 was never sent nor kept (`seedable` false for a held step), and this fails.
 */
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const effort = { maxMillis: 120_000, maxNodes: 100, maxSweeps: 10_000_000 };
const prefix = { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 8 };
const suffix = { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 8 };
// As SimpleApp `buildStages` builds a Prefixes-first split: step 1 the prefix from white, step 2 the rest from
// a Rare holding it.
const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [prefix], runes: [], playOut: true, effort, spare: { prefixes: 2, suffixes: 3 } };
const step2: SolveRequest = {
  kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [prefix], suffixes: [] },
  targets: [prefix, suffix], runes: [], playOut: true, effort,
};

const port = 22000 + Math.floor(Math.random() * 1000);
let server: ChildProcess | null = null;
afterAll(() => { server?.kill(); vi.unstubAllGlobals(); });

describe('a second player opens a split craft another player solved', () => {
  it('gets every step from the server, step 2 included, with nothing solved in their browser', async () => {
    server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, PORT: String(port), MAX_JOBS: '0', SOLVE_UNCHECKED_MIN_STATES: '0',
        SOLVE_LIBRARY: mkdtempSync(join(tmpdir(), 'solve-library-')), SOLVE_CACHE: mkdtempSync(join(tmpdir(), 'solve-cache-')),
        SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')) },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    await new Promise((ok) => server!.stdout!.once('data', ok));
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => real(new URL(url, `http://localhost:${port}`), init));

    // The first player: solved in their browser, both plans sent up.
    const first = await import('./serverCache.ts');
    const solved = [runSolve(eng, step1), runSolve(eng, step2)];
    for (const r of solved) expect(r.markov).toMatchObject({ feasible: true, bound: 'exact' });
    expect(await first.sendPlan(step1, solved[0]!)).toBe(true);
    expect(await first.sendPlan(step2, solved[1]!)).toBe(true);

    // The second player: a fresh tab (a new module, so an empty memory) in a browser with no disk shelf.
    vi.resetModules();
    const second = await import('./serverCache.ts');
    second.useShelfForTests((await import('./solveDisk.ts')).solveDisk(null, JSON.stringify, () => true));
    // Since 2026-12-16 no server checks a plan: the second player's browser does (checkAnswer.ts).
    const { checkAnswer } = await import('../lib/checkAnswer.ts');
    second.useCheckerForTests((r, a) => Promise.resolve(checkAnswer(eng, r, a)));
    for (const [i, req] of [step1, step2].entries()) {
      expect(await second.recall(req)).toBeNull();
      // The checks take the warm worker's start-up and a fraction of a second each: a look-up waits for one
      // running, and is asked again until the plan sent above has landed.
      let found = await second.lookUp(req, 30_000);
      for (let n = 0; n < 60 && !found; n++) { await new Promise((ok) => setTimeout(ok, 1000)); found = await second.lookUp(req, 30_000); }
      expect(found?.here).toBe(false);
      expect(found!.result.markov).toMatchObject({ feasible: true, bound: 'exact' });
      expect(Math.abs(found!.result.markov.expectedCost / solved[i]!.markov.expectedCost - 1)).toBeLessThan(1e-3);
    }
  }, 300_000);
});

/**
 * A BIG step (2026-11-25): a plan too big for the server to check is kept as its player sent it, marked
 * unchecked, and the second player's browser checks it (src/lib/checkAnswer.ts) before showing it: a right one
 * is shown as the check draws it again, a wrong one is dropped from the server and solved here. Both sides'
 * "big" are lowered to every plan, so a small craft takes the big path.
 */
describe('a second player opens a big step another player solved, which no server checked', () => {
  it('checks it in their browser: a right plan is shown, a wrong one dropped for everyone', async () => {
    const bigPort = port + 1000;
    const bigLibrary = mkdtempSync(join(tmpdir(), 'solve-library-'));
    const bigCache = mkdtempSync(join(tmpdir(), 'solve-cache-'));
    const big = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, PORT: String(bigPort), MAX_JOBS: '1', SOLVE_UNCHECKED_MIN_STATES: '1',
        SOLVE_LIBRARY: bigLibrary, SOLVE_CACHE: bigCache,
        SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')) },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await new Promise((ok) => big.stdout.once('data', ok));
      const real = globalThis.fetch;
      const seen: string[] = [];
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) => { seen.push(`${init?.method ?? 'GET'} ${url}`); return real(new URL(url, `http://localhost:${bigPort}`), init); });
      const { checkAnswer } = await import('../lib/checkAnswer.ts');
      const solved = runSolve(eng, step2);
      expect(solved.markov).toMatchObject({ feasible: true, bound: 'exact' });

      // A wrong plan first (every cost halved, which still adds up): refused, dropped, and the step left to solve here.
      const t = solved.markov.routes!;
      const halved = { ...solved, markov: { ...solved.markov, expectedCost: solved.markov.expectedCost / 2,
        routes: { ...t, value: t.value.map((v) => v / 2), actCost: t.actCost.map((v) => v / 2) } } };
      // Another craft: two junk prefixes allowed on the finished item, so it finishes on other items.
      const otherReq: SolveRequest = { ...step2, spare: { prefixes: 2, suffixes: 0 } };
      // The same plan sent for a craft it is not: also refused by the check.
      for (const [req, sent] of [[step2, halved], [otherReq, solved]] as const) {
        vi.resetModules();
        const liar = await import('./serverCache.ts');
        const lieReq = req;
        expect(await liar.sendPlan(lieReq, sent, undefined, 1)).toBe(true);
        vi.resetModules();
        const victim = await import('./serverCache.ts');
        victim.useShelfForTests((await import('./solveDisk.ts')).solveDisk(null, JSON.stringify, () => true));
        victim.useCheckerForTests((r, a) => Promise.resolve(checkAnswer(eng, r, a)));
        expect(await victim.lookUp(lieReq, 5_000)).toBeNull();
        await new Promise((ok) => setTimeout(ok, 200));
        expect(seen.some((s) => s.startsWith('POST') && s.endsWith('/drop'))).toBe(true);
        seen.length = 0;
        // Dropped for everyone: the next look-up finds nothing to check.
        expect(await victim.serverLookup(lieReq, 1_000)).toBeNull();
      }
      // Then a right plan, in the place the wrong one was dropped from: kept unchecked, checked by the second player, and shown as the check draws it.
      vi.resetModules();
      const first = await import('./serverCache.ts');
      expect(await first.sendPlan(step2, solved, undefined, 1)).toBe(true);
      vi.resetModules();
      const second = await import('./serverCache.ts');
      second.useShelfForTests((await import('./solveDisk.ts')).solveDisk(null, JSON.stringify, () => true));
      let checked = 0;
      second.useCheckerForTests((req, answer) => { checked++; return Promise.resolve(checkAnswer(eng, req, answer)); });
      const found = await second.lookUp(step2, 5_000);
      expect(found?.here).toBe(false);
      expect(checked).toBe(1);
      expect(seen.some((s) => s.endsWith('/drop'))).toBe(false);
      expect(found!.result.markov.expectedCost).toBe(solved.markov.expectedCost);
      // Sent without its drawn plan, drawn again from the checked route: the same steps the solve drew.
      expect(found!.result.markov.nodes.map((n) => n.key)).toEqual(solved.markov.nodes.map((n) => n.key));
      expect(found!.result.markov.edges.length).toBe(solved.markov.edges.length);

      // KEPT FOR GOOD (2026-11-30): the fast cache forgets it (a price refresh moves every craft to a new key) and
      // the prices change. The big plan is still on the server's disk, at the prices it was solved at, so a third
      // player RE-COSTS it at today's prices (checkAnswer.ts `recostAnswer`) and is shown it as "at most" that.
      for (const f of readdirSync(join(bigCache, 'answers'))) rmSync(join(bigCache, 'answers', f), { force: true });
      const sheets = readdirSync(join(bigLibrary, 'unchecked')).filter((f) => f.endsWith('.prices'));
      expect(sheets.length).toBe(1);
      writeFileSync(join(bigLibrary, 'unchecked', sheets[0]!), 'an older sheet');
      vi.resetModules();
      const third = await import('./serverCache.ts');
      third.useShelfForTests((await import('./solveDisk.ts')).solveDisk(null, JSON.stringify, () => true));
      const asked: boolean[] = [];
      const { recostAnswer } = await import('../lib/checkAnswer.ts');
      third.useCheckerForTests((req, answer, recost) => { asked.push(recost === true); return Promise.resolve((recost ? recostAnswer : checkAnswer)(eng, req, answer)); });
      const recosted = await third.lookUp(step2, 5_000);
      expect(asked).toEqual([true]);
      expect(recosted?.here).toBe(false);
      expect(recosted!.result.markov.bound).toBe('upper');
      // Today's sheet here is the one it was solved at, so the plan costs what it did, to the solve's tolerance.
      expect(Math.abs(recosted!.result.markov.expectedCost / solved.markov.expectedCost - 1)).toBeLessThan(4e-3);
      expect(recosted!.result.markov.nodes.length).toBeGreaterThan(0);
      expect(seen.some((s) => s.endsWith('/drop'))).toBe(false);

    } finally { big.kill(); }
  }, 300_000);
});
